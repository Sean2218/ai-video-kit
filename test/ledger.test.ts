import { test } from "node:test";
import assert from "node:assert/strict";
import { CreditLedger, HoldStateError, InsufficientCreditsError } from "../src/index.ts";

test("grant, reserve, commit", async () => {
  const ledger = new CreditLedger();
  await ledger.grant("u1", 100, "starter plan");
  const hold = await ledger.reserve("u1", 30, "job:a");
  assert.deepEqual(await ledger.balance("u1"), { available: 70, held: 30 });

  await ledger.commit(hold.id);
  assert.deepEqual(await ledger.balance("u1"), { available: 70, held: 0 });
});

test("release refunds a failed job", async () => {
  const ledger = new CreditLedger();
  await ledger.grant("u1", 50);
  const hold = await ledger.reserve("u1", 40);
  await ledger.release(hold.id);
  assert.deepEqual(await ledger.balance("u1"), { available: 50, held: 0 });
});

test("cannot reserve more than the available balance", async () => {
  const ledger = new CreditLedger();
  await ledger.grant("u1", 10);
  await assert.rejects(ledger.reserve("u1", 11), InsufficientCreditsError);
  assert.deepEqual(await ledger.balance("u1"), { available: 10, held: 0 });
});

test("commit and release are idempotent", async () => {
  const ledger = new CreditLedger();
  await ledger.grant("u1", 10);
  const hold = await ledger.reserve("u1", 10);
  await ledger.commit(hold.id);
  await ledger.commit(hold.id);
  assert.deepEqual(await ledger.balance("u1"), { available: 0, held: 0 });

  const commits = (await ledger.history("u1")).filter((e) => e.kind === "commit");
  assert.equal(commits.length, 1);
});

test("a committed hold cannot be released", async () => {
  const ledger = new CreditLedger();
  await ledger.grant("u1", 10);
  const hold = await ledger.reserve("u1", 5);
  await ledger.commit(hold.id);
  await assert.rejects(ledger.release(hold.id), HoldStateError);
});

test("concurrent reserves cannot overspend", async () => {
  const ledger = new CreditLedger();
  await ledger.grant("u1", 100);
  const attempts = await Promise.allSettled(Array.from({ length: 10 }, () => ledger.reserve("u1", 30)));
  const ok = attempts.filter((a) => a.status === "fulfilled").length;
  assert.equal(ok, 3);
  assert.deepEqual(await ledger.balance("u1"), { available: 10, held: 90 });
});

test("credits must be positive whole numbers", async () => {
  const ledger = new CreditLedger();
  await assert.rejects(ledger.grant("u1", 0), RangeError);
  await assert.rejects(ledger.grant("u1", 1.5), RangeError);
  await assert.rejects(ledger.reserve("u1", -1), RangeError);
});

test("history records every movement in order", async () => {
  const ledger = new CreditLedger();
  await ledger.grant("u1", 20);
  const a = await ledger.reserve("u1", 5);
  const b = await ledger.reserve("u1", 5);
  await ledger.commit(a.id);
  await ledger.release(b.id);
  const kinds = (await ledger.history("u1")).map((e) => e.kind);
  assert.deepEqual(kinds, ["grant", "reserve", "reserve", "commit", "release"]);
});
