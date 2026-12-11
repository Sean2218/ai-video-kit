import { test } from "node:test";
import assert from "node:assert/strict";
import { CreditLedger, InsufficientCreditsError, MockVideoProvider, PriceNotFoundError, VideoJobRunner } from "../src/index.ts";

const policy = { usdPerCredit: 0.075, markup: 3 };
const request = { model: "wan-3.0", resolution: "720p" as const, seconds: 5, prompt: "a cat surfing" };

async function setup(providerOptions: ConstructorParameters<typeof MockVideoProvider>[0] = {}) {
  const ledger = new CreditLedger();
  await ledger.grant("u1", 100);
  const provider = new MockVideoProvider({ platform: "fal", ...providerOptions });
  const runner = new VideoJobRunner({ providers: [provider], ledger, policy });
  return { ledger, provider, runner };
}

test("quote uses the cheapest platform with a registered provider", async () => {
  const { runner } = await setup();
  const q = runner.quote(request);
  assert.equal(q.estimate.platform, "fal");
  assert.equal(q.estimate.usd, 0.5);
  assert.equal(q.credits, 20);
});

test("quote fails when no provider serves the model", async () => {
  const { runner } = await setup();
  assert.throws(() => runner.quote({ ...request, model: "kling-3.0" }), PriceNotFoundError);
});

test("successful job: reserve, then commit on completion", async () => {
  const { ledger, runner } = await setup();
  const job = await runner.createJob("u1", request);
  assert.equal(job.status, "submitted");
  assert.deepEqual(await ledger.balance("u1"), { available: 80, held: 20 });

  await runner.pollActive(); // processing
  assert.equal((await runner.getJob(job.id))?.status, "processing");

  await runner.pollActive(); // done
  const done = await runner.getJob(job.id);
  assert.equal(done?.status, "succeeded");
  assert.match(done?.videoUrl ?? "", /\.mp4$/);
  assert.deepEqual(await ledger.balance("u1"), { available: 80, held: 0 });
});

test("failed job refunds the user", async () => {
  const { ledger, runner } = await setup({ outcome: "failed", checksUntilDone: 0 });
  const job = await runner.createJob("u1", request);
  await runner.pollActive();
  const done = await runner.getJob(job.id);
  assert.equal(done?.status, "failed");
  assert.deepEqual(await ledger.balance("u1"), { available: 100, held: 0 });
});

test("rejected submission refunds immediately", async () => {
  const { ledger, runner } = await setup({ rejectSubmit: true });
  const job = await runner.createJob("u1", request);
  assert.equal(job.status, "failed");
  assert.match(job.error ?? "", /submit failed/);
  assert.deepEqual(await ledger.balance("u1"), { available: 100, held: 0 });
});

test("users without enough credits are stopped before submission", async () => {
  const { runner } = await setup();
  const longRequest = { ...request, resolution: "1080p" as const, seconds: 30 }; // $6.00 -> 240 credits
  await assert.rejects(runner.createJob("u1", longRequest), InsufficientCreditsError);
  assert.equal((await runner.store.listByStatus(["submitted"])).length, 0);
});

test("webhooks complete jobs and duplicates are ignored", async () => {
  const { ledger, runner } = await setup();
  const job = await runner.createJob("u1", request);
  const pid = job.providerJobId!;

  await runner.handleWebhook("fal", pid, { status: "succeeded", videoUrl: "https://cdn/x.mp4" });
  await runner.handleWebhook("fal", pid, { status: "succeeded", videoUrl: "https://cdn/x.mp4" });
  await runner.handleWebhook("fal", pid, { status: "failed", error: "late duplicate" });

  const done = await runner.getJob(job.id);
  assert.equal(done?.status, "succeeded");
  assert.deepEqual(await ledger.balance("u1"), { available: 80, held: 0 });
});

test("cancel refunds an unfinished job", async () => {
  const { ledger, runner } = await setup();
  const job = await runner.createJob("u1", request);
  await runner.cancel(job.id);
  assert.equal((await runner.getJob(job.id))?.status, "canceled");
  assert.deepEqual(await ledger.balance("u1"), { available: 100, held: 0 });
});

test("poll errors are reported, not thrown", async () => {
  const { runner, provider } = await setup();
  const job = await runner.createJob("u1", request);
  provider.getStatus = async () => {
    throw new Error("network down");
  };
  const result = await runner.pollActive();
  assert.equal(result.errors.length, 1);
  assert.equal(result.errors[0]?.jobId, job.id);
});
