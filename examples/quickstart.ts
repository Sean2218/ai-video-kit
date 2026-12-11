/**
 * Run with: npm run example
 *
 * Simulates a user buying credits and generating two videos (one succeeds,
 * one fails) using the mock provider, then prints the cost and margin math.
 */
import { compareVideoCosts, CreditLedger, marginFor, MockVideoProvider, VideoJobRunner } from "../src/index.ts";

// $9 buys 120 credits, and we charge 3x our API cost.
const policy = { usdPerCredit: 9 / 120, markup: 3 };

console.log("Where can I make a 5s 720p Seedance 2.5 clip, and what does it cost me?");
for (const option of compareVideoCosts({ model: "seedance-2.5", resolution: "720p", seconds: 5 })) {
  console.log(`  ${option.platform.padEnd(11)} $${option.usd.toFixed(3)}  ($${option.usdPerSecond}/s)`);
}

const ledger = new CreditLedger();
const provider = new MockVideoProvider({ platform: "fal", checksUntilDone: 1 });
const runner = new VideoJobRunner({ providers: [provider], ledger, policy });

await ledger.grant("alice", 120, "Lite plan");
console.log("\nAlice buys the Lite plan:", await ledger.balance("alice"));

const request = { model: "wan-3.0", resolution: "720p" as const, seconds: 5, prompt: "a fox reading a newspaper" };
const quote = runner.quote(request);
console.log(`\nQuote for ${request.model} ${request.resolution} ${request.seconds}s: ${quote.credits} credits (our cost $${quote.estimate.usd} on ${quote.estimate.platform})`);

const good = await runner.createJob("alice", request);
const bad = await runner.createJob("alice", { ...request, prompt: "this one will fail" });
provider.setOutcome(bad.providerJobId!, "failed");
console.log("After submitting two jobs:", await ledger.balance("alice"));

await runner.pollActive();
await runner.pollActive();

const goodDone = await runner.getJob(good.id);
const badDone = await runner.getJob(bad.id);
console.log(`\nJob 1: ${goodDone?.status} -> ${goodDone?.videoUrl}`);
console.log(`Job 2: ${badDone?.status} -> ${badDone?.error} (credits refunded)`);
console.log("Final balance:", await ledger.balance("alice"));

const margin = marginFor(quote.estimate.usd, quote.credits, policy.usdPerCredit);
console.log(`\nPer successful video: revenue $${margin.usdRevenue}, cost $${margin.usdCost}, profit $${margin.usdProfit} (${Math.round(margin.grossMargin * 100)}% margin)`);
