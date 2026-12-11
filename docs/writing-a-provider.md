# Writing a provider adapter

A provider connects `VideoJobRunner` to one video platform. It has one property and two methods:

```ts
interface VideoProvider {
  readonly platform: string; // must match `platform` in the price table, e.g. "fal"
  submit(request: VideoRequest): Promise<{ providerJobId: string }>;
  getStatus(providerJobId: string): Promise<ProviderJobUpdate>;
}
```

## Skeleton

The shape below fits most platforms that queue jobs and return a request id. **The URLs, headers and field names are placeholders**: check your platform's API docs and fill in the real ones.

```ts
import type { ProviderJobUpdate, VideoProvider, VideoRequest } from "ai-video-kit";

export class MyPlatformProvider implements VideoProvider {
  readonly platform = "my-platform";

  constructor(private apiKey: string, private webhookUrl?: string) {}

  async submit(request: VideoRequest) {
    const res = await fetch("https://api.my-platform.example/v1/videos", {
      method: "POST",
      headers: { Authorization: `Bearer ${this.apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: request.model,      // map to the platform's model id if it differs
        prompt: request.prompt,
        duration: request.seconds,
        resolution: request.resolution,
        image_urls: request.imageUrls,
        webhook_url: this.webhookUrl,
      }),
    });
    if (!res.ok) throw new Error(`submit failed: ${res.status} ${await res.text()}`);
    const body = await res.json();
    return { providerJobId: body.id };
  }

  async getStatus(providerJobId: string): Promise<ProviderJobUpdate> {
    const res = await fetch(`https://api.my-platform.example/v1/videos/${providerJobId}`, {
      headers: { Authorization: `Bearer ${this.apiKey}` },
    });
    if (!res.ok) throw new Error(`status failed: ${res.status}`);
    const body = await res.json();

    switch (body.status) {
      case "completed":
        return { status: "succeeded", videoUrl: body.video.url };
      case "failed":
        return { status: "failed", error: body.error ?? "generation failed" };
      default:
        return { status: "processing" };
    }
  }
}
```

## Rules of thumb

- **Throw from `submit` if the platform rejects the request.** The runner catches it, refunds the credits, and marks the job failed.
- **Throw from `getStatus` on network errors.** `pollActive()` records the error and retries on the next poll; the job stays open.
- **Only report `failed` when the platform says the render failed.** A timeout on your side isn't a failure.
- **Verify webhooks before calling `handleWebhook`.** Most platforms sign their webhook requests; check the signature so nobody can mark jobs as finished for free.
- **Copy finished videos to your own storage.** Platform URLs often expire after a few hours or days.
- **Never commit API keys.** Read them from environment variables.

## Registering it

```ts
const runner = new VideoJobRunner({
  providers: [new MyPlatformProvider(process.env.MY_PLATFORM_KEY!, "https://yourapp.com/api/webhooks/my-platform")],
  ledger,
  policy,
  priceTable: [...VIDEO_PRICES, myPlatformPrices], // add prices for the new platform
});
```
