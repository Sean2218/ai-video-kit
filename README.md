# ai-video-kit

Building blocks for apps that sell AI video generation.

If you're building a product on top of video models like Seedance, Kling or Wan, you end up writing the same three things every time:

1. **A price table**: what each model costs per second on each platform, so you can pick the cheapest one and know your margin.
2. **A credit system**: users pay in credits, credits are held while a video renders, spent if it succeeds, and refunded if it fails.
3. **An async job pipeline**: video takes minutes, so you submit, then wait for a webhook or poll, then settle the credits.

`ai-video-kit` gives you all three as small, typed, dependency-free TypeScript modules. Bring your own database and your own provider adapters.

```
quote ──> reserve credits ──> submit to provider ──> webhook / poll
                                                       ├─ succeeded ──> commit credits
                                                       └─ failed ─────> refund credits
```

## Install

```bash
npm install ai-video-kit
```

Requires Node.js 22.18 or later. No runtime dependencies.

## Quick start

```ts
import { CreditLedger, MockVideoProvider, VideoJobRunner } from "ai-video-kit";

// $9 buys 120 credits, and you charge 3x your API cost
const policy = { usdPerCredit: 9 / 120, markup: 3 };

const ledger = new CreditLedger();
const runner = new VideoJobRunner({
  providers: [new MockVideoProvider({ platform: "fal" })], // swap in a real adapter
  ledger,
  policy,
});

await ledger.grant("alice", 120, "Lite plan");

const request = { model: "wan-3.0", resolution: "720p" as const, seconds: 5, prompt: "a fox reading a newspaper" };

runner.quote(request);
// { estimate: { platform: "fal", usd: 0.5, ... }, credits: 20 }

const job = await runner.createJob("alice", request); // 20 credits held
await runner.pollActive();                           // or call runner.handleWebhook(...) from your webhook route
```

Run the full demo locally:

```bash
npm install
npm run example
```

## Compare what a clip costs you

```ts
import { compareVideoCosts } from "ai-video-kit";

compareVideoCosts({ model: "seedance-2.5", resolution: "720p", seconds: 5 });
// atlascloud  $0.670
// byteplus    $1.155
// fal         $2.365
```

Every entry in the built-in table records its `source` URL and the date it was checked (`verifiedAt`). Prices change often, so treat the table as a starting point: pass your own table to any function to use negotiated rates.

| Model | Platforms in the table | Resolutions |
|---|---|---|
| `seedance-2.5` | byteplus, fal, atlascloud | 480p, 720p |
| `seedance-2.0` | apiframe | 720p |
| `wan-3.0`, `wan-3.0-prime` | fal | 480p, 720p, 1080p |
| `kling-3.0`, `kling-3.0-turbo` | kling | 720p, 1080p |

See [`src/pricing/models.ts`](src/pricing/models.ts) for every rate and its source. Pull requests that add or update prices are very welcome (see [CONTRIBUTING.md](CONTRIBUTING.md)).

## Check your margins before you set prices

```ts
import { creditsForCost, marginFor } from "ai-video-kit";

const credits = creditsForCost(1.155, { usdPerCredit: 0.033, markup: 1 }); // 35
marginFor(1.155, 30, 0.033);
// { usdRevenue: 0.99, usdProfit: -0.165, grossMargin: -0.1667 }  <- losing money
```

Large plans with cheap credits can quietly lose money on expensive models. Run your plan prices through `marginFor` for each model you offer.

## The credit ledger

```ts
const ledger = new CreditLedger();
await ledger.grant("u1", 100);
const hold = await ledger.reserve("u1", 30); // { available: 70, held: 30 }
await ledger.commit(hold.id);                // spent:    { available: 70, held: 0 }
// or
await ledger.release(hold.id);               // refunded: { available: 100, held: 0 }
```

- `reserve` throws `InsufficientCreditsError` instead of letting a balance go negative.
- `commit` and `release` are idempotent, so retried webhooks can't double-charge or double-refund.
- Every movement is written to `history(userId)` for support and audits.

The default `MemoryLedgerStore` is for tests and demos. In production, implement `LedgerStore` on your database (Postgres, Supabase, ...) and run each operation in a transaction.

## Jobs and providers

`VideoJobRunner` handles:

- **Quoting** on the cheapest platform you have a provider for
- **Refunding** automatically when a submission is rejected or a render fails
- **Webhooks** via `handleWebhook(platform, providerJobId, update)`; duplicates are ignored
- **Polling** via `pollActive()` as a fallback for missed webhooks; errors are collected, not thrown
- **Canceling** via `cancel(jobId)`

To connect a real platform, implement the two-method `VideoProvider` interface. See [docs/writing-a-provider.md](docs/writing-a-provider.md).

## Development

```bash
npm install
npm test           # node:test, no extra test framework
npm run typecheck
npm run build      # outputs dist/
```

## Roadmap

- [ ] Reference provider adapters (fal, BytePlus, Kling)
- [ ] Postgres / Supabase `LedgerStore` and `JobStore` examples
- [ ] Image model prices (Nano Banana, GPT Image)
- [ ] Per-user rate limits and daily spend caps
- [ ] Storage retention helpers (expire old videos by plan)

## License

[MIT](LICENSE)
