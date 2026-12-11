import { test } from "node:test";
import assert from "node:assert/strict";
import {
  compareVideoCosts,
  creditsForCost,
  estimateVideoCost,
  marginFor,
  PriceNotFoundError,
  VIDEO_PRICES,
  type VideoPrice,
} from "../src/index.ts";

test("price ids are unique", () => {
  const ids = VIDEO_PRICES.map((p) => p.id);
  assert.equal(new Set(ids).size, ids.length);
});

test("every price has a source and a valid check date", () => {
  for (const p of VIDEO_PRICES) {
    assert.match(p.source, /^https:\/\//, p.id);
    assert.match(p.verifiedAt, /^\d{4}-\d{2}-\d{2}$/, p.id);
    assert.ok(p.usdPerSecond > 0, p.id);
  }
});

test("estimate picks the cheapest platform", () => {
  const est = estimateVideoCost({ model: "seedance-2.5", resolution: "720p", seconds: 5 });
  assert.equal(est.platform, "atlascloud");
  assert.equal(est.usd, 0.67);
});

test("estimate respects a forced platform", () => {
  const est = estimateVideoCost({ model: "seedance-2.5", resolution: "720p", seconds: 5, platform: "byteplus" });
  assert.equal(est.usd, 1.155);
});

test("compare returns options sorted by price", () => {
  const options = compareVideoCosts({ model: "seedance-2.5", resolution: "720p", seconds: 10 });
  assert.deepEqual(
    options.map((o) => o.platform),
    ["atlascloud", "byteplus", "fal"],
  );
});

test("audio filter separates silent and voiced Kling prices", () => {
  const silent = estimateVideoCost({ model: "kling-3.0", resolution: "720p", seconds: 5, audio: false });
  const voiced = estimateVideoCost({ model: "kling-3.0", resolution: "720p", seconds: 5, audio: true });
  assert.equal(silent.usd, 0.42);
  assert.equal(voiced.usd, 0.63);
});

test("clips outside the model's length limits are rejected", () => {
  assert.throws(() => estimateVideoCost({ model: "kling-3.0", resolution: "720p", seconds: 20 }), PriceNotFoundError);
  assert.throws(() => estimateVideoCost({ model: "wan-3.0", resolution: "720p", seconds: 1 }), PriceNotFoundError);
});

test("unknown model and bad seconds", () => {
  assert.throws(() => estimateVideoCost({ model: "nope", resolution: "720p", seconds: 5 }), /unknown model/);
  assert.throws(() => estimateVideoCost({ model: "wan-3.0", resolution: "720p", seconds: 0 }), RangeError);
});

test("custom price tables override the defaults", () => {
  const table: VideoPrice[] = [
    {
      id: "my-model@acme:720p",
      model: "my-model",
      platform: "acme",
      resolution: "720p",
      audio: false,
      usdPerSecond: 0.02,
      source: "https://example.com/contract",
      verifiedAt: "2026-12-01",
    },
  ];
  assert.equal(estimateVideoCost({ model: "my-model", resolution: "720p", seconds: 10 }, table).usd, 0.2);
});

test("credits round up and respect the minimum", () => {
  const policy = { usdPerCredit: 0.075, markup: 3 };
  assert.equal(creditsForCost(0.5, policy), 20);
  assert.equal(creditsForCost(0.51, policy), 21);
  assert.equal(creditsForCost(0.001, { ...policy, minimumCredits: 5 }), 5);
});

test("credits do not round up on floating point noise", () => {
  // 0.1 * 3 / 0.1 is 3.0000000000000004 in floating point
  assert.equal(creditsForCost(0.1, { usdPerCredit: 0.1, markup: 3 }), 3);
});

test("margin report shows profit and loss", () => {
  const ok = marginFor(0.5, 20, 0.075);
  assert.equal(ok.usdRevenue, 1.5);
  assert.equal(ok.usdProfit, 1);
  assert.equal(ok.grossMargin, 0.6667);

  // Seedance 2.5 at official price, charged 30 credits on a $0.033/credit plan
  const loss = marginFor(1.155, 30, 0.033);
  assert.ok(loss.usdProfit < 0);
});
