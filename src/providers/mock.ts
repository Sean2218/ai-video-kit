import type { ProviderJobUpdate, ProviderSubmitResult, VideoProvider, VideoRequest } from "../jobs/types.ts";

export interface MockProviderOptions {
  /** Pretend to be this platform so price-table lookups work. Defaults to "mock". */
  platform?: string;
  /** How many status checks report "processing" before the job finishes. */
  checksUntilDone?: number;
  /** Final result for every job unless overridden with setOutcome. */
  outcome?: "succeeded" | "failed";
  /** Make submit() throw, to test refunds on rejected submissions. */
  rejectSubmit?: boolean;
}

interface MockJob {
  request: VideoRequest;
  checks: number;
  outcome: "succeeded" | "failed";
}

/** A fake provider for tests, demos and local development. No network calls. */
export class MockVideoProvider implements VideoProvider {
  readonly platform: string;
  private readonly checksUntilDone: number;
  private readonly defaultOutcome: "succeeded" | "failed";
  private readonly rejectSubmit: boolean;
  private jobs = new Map<string, MockJob>();
  private counter = 0;

  constructor(options: MockProviderOptions = {}) {
    this.platform = options.platform ?? "mock";
    this.checksUntilDone = options.checksUntilDone ?? 1;
    this.defaultOutcome = options.outcome ?? "succeeded";
    this.rejectSubmit = options.rejectSubmit ?? false;
  }

  async submit(request: VideoRequest): Promise<ProviderSubmitResult> {
    if (this.rejectSubmit) throw new Error("mock provider rejected the request");
    const providerJobId = `${this.platform}-job-${++this.counter}`;
    this.jobs.set(providerJobId, { request, checks: 0, outcome: this.defaultOutcome });
    return { providerJobId };
  }

  async getStatus(providerJobId: string): Promise<ProviderJobUpdate> {
    const job = this.jobs.get(providerJobId);
    if (!job) throw new Error(`mock provider has no job ${providerJobId}`);
    job.checks++;
    if (job.checks <= this.checksUntilDone) return { status: "processing" };
    return job.outcome === "succeeded"
      ? { status: "succeeded", videoUrl: `https://example.com/videos/${providerJobId}.mp4` }
      : { status: "failed", error: "mock generation failed" };
  }

  /** Force a specific job to succeed or fail. */
  setOutcome(providerJobId: string, outcome: "succeeded" | "failed"): void {
    const job = this.jobs.get(providerJobId);
    if (!job) throw new Error(`mock provider has no job ${providerJobId}`);
    job.outcome = outcome;
  }
}
