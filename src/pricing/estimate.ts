import { VIDEO_PRICES, type Resolution, type VideoPrice } from "./models.ts";

export interface VideoSpec {
  model: string;
  resolution: Resolution;
  /** Length of the output clip in seconds. */
  seconds: number;
  /** true = must include audio, false = must be silent, undefined = either. */
  audio?: boolean;
  /** Restrict the estimate to one platform. */
  platform?: string;
}

export interface CostEstimate {
  priceId: string;
  model: string;
  platform: string;
  resolution: Resolution;
  audio: boolean;
  seconds: number;
  usdPerSecond: number;
  /** Estimated USD cost of one successful generation. */
  usd: number;
}

export class PriceNotFoundError extends Error {
  readonly spec: VideoSpec;
  constructor(spec: VideoSpec, reason: string) {
    super(`No price for ${spec.model} ${spec.resolution} ${spec.seconds}s${spec.platform ? ` on ${spec.platform}` : ""}: ${reason}`);
    this.name = "PriceNotFoundError";
    this.spec = spec;
  }
}

export function roundUsd(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

/** All price entries that can serve this spec, cheapest first. */
export function compareVideoCosts(spec: VideoSpec, table: readonly VideoPrice[] = VIDEO_PRICES): CostEstimate[] {
  if (!Number.isFinite(spec.seconds) || spec.seconds <= 0) {
    throw new RangeError(`seconds must be a positive number, got ${spec.seconds}`);
  }
  return table
    .filter((p) => p.model === spec.model)
    .filter((p) => p.resolution === spec.resolution)
    .filter((p) => spec.audio === undefined || p.audio === spec.audio)
    .filter((p) => spec.platform === undefined || p.platform === spec.platform)
    .filter((p) => (p.minSeconds === undefined || spec.seconds >= p.minSeconds) && (p.maxSeconds === undefined || spec.seconds <= p.maxSeconds))
    .map((p) => ({
      priceId: p.id,
      model: p.model,
      platform: p.platform,
      resolution: p.resolution,
      audio: p.audio,
      seconds: spec.seconds,
      usdPerSecond: p.usdPerSecond,
      usd: roundUsd(p.usdPerSecond * spec.seconds),
    }))
    .sort((a, b) => a.usd - b.usd);
}

/** The cheapest way to produce this clip. Throws PriceNotFoundError if nothing matches. */
export function estimateVideoCost(spec: VideoSpec, table: readonly VideoPrice[] = VIDEO_PRICES): CostEstimate {
  const options = compareVideoCosts(spec, table);
  const best = options[0];
  if (!best) {
    const modelKnown = table.some((p) => p.model === spec.model);
    throw new PriceNotFoundError(spec, modelKnown ? "no entry matches this resolution, audio setting, platform or length" : "unknown model");
  }
  return best;
}

export interface CreditPolicy {
  /** What one credit sells for, in USD (e.g. $9 for 120 credits = 0.075). */
  usdPerCredit: number;
  /** Multiplier on provider cost. 3 means you charge 3x what the API costs you. */
  markup: number;
  /** Floor for any single generation. */
  minimumCredits?: number;
}

/** Whole credits to charge for a provider cost, after markup. Always rounds up. */
export function creditsForCost(usdCost: number, policy: CreditPolicy): number {
  if (policy.usdPerCredit <= 0) throw new RangeError("usdPerCredit must be positive");
  if (policy.markup <= 0) throw new RangeError("markup must be positive");
  const raw = (usdCost * policy.markup) / policy.usdPerCredit;
  // Subtract a tiny epsilon so 46.000000000001 does not round up to 47.
  const credits = Math.ceil(raw - 1e-9);
  return Math.max(policy.minimumCredits ?? 1, credits);
}

export interface MarginReport {
  usdCost: number;
  credits: number;
  usdRevenue: number;
  usdProfit: number;
  /** Profit as a share of revenue, 0..1. Negative means you lose money. */
  grossMargin: number;
}

/** What you actually earn when a user spends `credits` on a job that costs you `usdCost`. */
export function marginFor(usdCost: number, credits: number, usdPerCredit: number): MarginReport {
  const usdRevenue = roundUsd(credits * usdPerCredit);
  const usdProfit = roundUsd(usdRevenue - usdCost);
  return {
    usdCost,
    credits,
    usdRevenue,
    usdProfit,
    grossMargin: usdRevenue === 0 ? 0 : roundUsd(usdProfit / usdRevenue),
  };
}
