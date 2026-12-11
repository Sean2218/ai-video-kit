/**
 * A credit ledger built around holds:
 *
 *   reserve  -> credits move from "available" to "held" before a job starts
 *   commit   -> the job succeeded; held credits are spent
 *   release  -> the job failed or was canceled; held credits go back
 *
 * Users never pay for failed generations, and they can't start more jobs
 * than their balance covers. commit and release are idempotent, so retried
 * webhooks are safe.
 */

export interface Balance {
  available: number;
  held: number;
}

export type HoldStatus = "held" | "committed" | "released";

export interface Hold {
  id: string;
  userId: string;
  credits: number;
  status: HoldStatus;
  reference?: string;
  createdAt: string;
  settledAt?: string;
}

export type EntryKind = "grant" | "reserve" | "commit" | "release";

export interface LedgerEntry {
  id: string;
  userId: string;
  kind: EntryKind;
  credits: number;
  holdId?: string;
  note?: string;
  at: string;
}

/**
 * Storage for the ledger. The in-memory store is fine for tests and demos.
 * In production, back this with your database and run each ledger operation
 * inside a transaction so two servers can't spend the same credits.
 */
export interface LedgerStore {
  getBalance(userId: string): Promise<Balance>;
  setBalance(userId: string, balance: Balance): Promise<void>;
  getHold(holdId: string): Promise<Hold | undefined>;
  saveHold(hold: Hold): Promise<void>;
  appendEntry(entry: LedgerEntry): Promise<void>;
  listEntries(userId: string): Promise<LedgerEntry[]>;
}

export class MemoryLedgerStore implements LedgerStore {
  private balances = new Map<string, Balance>();
  private holds = new Map<string, Hold>();
  private entries: LedgerEntry[] = [];

  async getBalance(userId: string): Promise<Balance> {
    const b = this.balances.get(userId);
    return b ? { ...b } : { available: 0, held: 0 };
  }
  async setBalance(userId: string, balance: Balance): Promise<void> {
    this.balances.set(userId, { ...balance });
  }
  async getHold(holdId: string): Promise<Hold | undefined> {
    const h = this.holds.get(holdId);
    return h ? { ...h } : undefined;
  }
  async saveHold(hold: Hold): Promise<void> {
    this.holds.set(hold.id, { ...hold });
  }
  async appendEntry(entry: LedgerEntry): Promise<void> {
    this.entries.push({ ...entry });
  }
  async listEntries(userId: string): Promise<LedgerEntry[]> {
    return this.entries.filter((e) => e.userId === userId).map((e) => ({ ...e }));
  }
}

export class InsufficientCreditsError extends Error {
  readonly userId: string;
  readonly requested: number;
  readonly available: number;
  constructor(userId: string, requested: number, available: number) {
    super(`User ${userId} needs ${requested} credits but has ${available} available`);
    this.name = "InsufficientCreditsError";
    this.userId = userId;
    this.requested = requested;
    this.available = available;
  }
}

export class HoldStateError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "HoldStateError";
  }
}

export interface LedgerOptions {
  store?: LedgerStore;
  newId?: () => string;
  now?: () => Date;
}

function assertWholePositive(credits: number): void {
  if (!Number.isInteger(credits) || credits <= 0) {
    throw new RangeError(`credits must be a positive whole number, got ${credits}`);
  }
}

export class CreditLedger {
  readonly store: LedgerStore;
  private readonly newId: () => string;
  private readonly now: () => Date;
  private locks = new Map<string, Promise<unknown>>();

  constructor(options: LedgerOptions = {}) {
    this.store = options.store ?? new MemoryLedgerStore();
    this.newId = options.newId ?? (() => globalThis.crypto.randomUUID());
    this.now = options.now ?? (() => new Date());
  }

  /** Serialize operations per user within this process. */
  private async withLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const previous = this.locks.get(key) ?? Promise.resolve();
    const run = previous.catch(() => undefined).then(fn);
    this.locks.set(key, run);
    try {
      return await run;
    } finally {
      if (this.locks.get(key) === run) this.locks.delete(key);
    }
  }

  balance(userId: string): Promise<Balance> {
    return this.store.getBalance(userId);
  }

  history(userId: string): Promise<LedgerEntry[]> {
    return this.store.listEntries(userId);
  }

  /** Add credits, e.g. after a purchase or a monthly plan renewal. */
  async grant(userId: string, credits: number, note?: string): Promise<Balance> {
    assertWholePositive(credits);
    return this.withLock(userId, async () => {
      const b = await this.store.getBalance(userId);
      const next = { available: b.available + credits, held: b.held };
      await this.store.setBalance(userId, next);
      await this.record(userId, "grant", credits, undefined, note);
      return next;
    });
  }

  /** Set credits aside for a job. Throws InsufficientCreditsError if the balance is too low. */
  async reserve(userId: string, credits: number, reference?: string): Promise<Hold> {
    assertWholePositive(credits);
    return this.withLock(userId, async () => {
      const b = await this.store.getBalance(userId);
      if (b.available < credits) throw new InsufficientCreditsError(userId, credits, b.available);
      const hold: Hold = {
        id: this.newId(),
        userId,
        credits,
        status: "held",
        createdAt: this.now().toISOString(),
        ...(reference !== undefined ? { reference } : {}),
      };
      await this.store.setBalance(userId, { available: b.available - credits, held: b.held + credits });
      await this.store.saveHold(hold);
      await this.record(userId, "reserve", credits, hold.id, reference);
      return hold;
    });
  }

  /** Spend a hold. Safe to call more than once. */
  commit(holdId: string): Promise<Hold> {
    return this.settle(holdId, "committed");
  }

  /** Return a hold to the user's available balance. Safe to call more than once. */
  release(holdId: string): Promise<Hold> {
    return this.settle(holdId, "released");
  }

  private async settle(holdId: string, target: "committed" | "released"): Promise<Hold> {
    const first = await this.store.getHold(holdId);
    if (!first) throw new HoldStateError(`Hold ${holdId} not found`);
    return this.withLock(first.userId, async () => {
      const hold = await this.store.getHold(holdId);
      if (!hold) throw new HoldStateError(`Hold ${holdId} not found`);
      if (hold.status === target) return hold;
      if (hold.status !== "held") {
        throw new HoldStateError(`Hold ${holdId} is already ${hold.status}; cannot mark it ${target}`);
      }
      const b = await this.store.getBalance(hold.userId);
      const next: Balance =
        target === "committed"
          ? { available: b.available, held: b.held - hold.credits }
          : { available: b.available + hold.credits, held: b.held - hold.credits };
      const settled: Hold = { ...hold, status: target, settledAt: this.now().toISOString() };
      await this.store.setBalance(hold.userId, next);
      await this.store.saveHold(settled);
      await this.record(hold.userId, target === "committed" ? "commit" : "release", hold.credits, hold.id);
      return settled;
    });
  }

  private async record(userId: string, kind: EntryKind, credits: number, holdId?: string, note?: string): Promise<void> {
    await this.store.appendEntry({
      id: this.newId(),
      userId,
      kind,
      credits,
      at: this.now().toISOString(),
      ...(holdId !== undefined ? { holdId } : {}),
      ...(note !== undefined ? { note } : {}),
    });
  }
}
