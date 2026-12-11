import { CreditLedger } from "../credits/ledger.ts";
import { VIDEO_PRICES, type VideoPrice } from "../pricing/models.ts";
import { compareVideoCosts, creditsForCost, PriceNotFoundError, type CostEstimate, type CreditPolicy } from "../pricing/estimate.ts";
import {
  isTerminal,
  MemoryJobStore,
  type JobStore,
  type ProviderJobUpdate,
  type VideoJob,
  type VideoProvider,
  type VideoRequest,
} from "./types.ts";

export interface VideoJobRunnerOptions {
  providers: VideoProvider[];
  ledger: CreditLedger;
  policy: CreditPolicy;
  store?: JobStore;
  priceTable?: readonly VideoPrice[];
  newId?: () => string;
  now?: () => Date;
}

export interface Quote {
  estimate: CostEstimate;
  credits: number;
}

export interface PollResult {
  checked: number;
  updated: number;
  errors: { jobId: string; error: string }[];
}

export class UnknownJobError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UnknownJobError";
  }
}

/**
 * Runs the full lifecycle of a paid video generation:
 *
 *   quote -> reserve credits -> submit to provider -> (webhook or poll)
 *     -> succeeded: commit credits
 *     -> failed / canceled: refund credits
 */
export class VideoJobRunner {
  readonly store: JobStore;
  private readonly providers: Map<string, VideoProvider>;
  private readonly ledger: CreditLedger;
  private readonly policy: CreditPolicy;
  private readonly priceTable: readonly VideoPrice[];
  private readonly newId: () => string;
  private readonly now: () => Date;

  constructor(options: VideoJobRunnerOptions) {
    this.providers = new Map(options.providers.map((p) => [p.platform, p]));
    this.ledger = options.ledger;
    this.policy = options.policy;
    this.store = options.store ?? new MemoryJobStore();
    this.priceTable = options.priceTable ?? VIDEO_PRICES;
    this.newId = options.newId ?? (() => globalThis.crypto.randomUUID());
    this.now = options.now ?? (() => new Date());
  }

  /** Price a request on the cheapest platform you have a provider for. Show this to the user before they generate. */
  quote(request: VideoRequest): Quote {
    const spec = {
      model: request.model,
      resolution: request.resolution,
      seconds: request.seconds,
      ...(request.audio !== undefined ? { audio: request.audio } : {}),
      ...(request.platform !== undefined ? { platform: request.platform } : {}),
    };
    const options = compareVideoCosts(spec, this.priceTable).filter((o) => this.providers.has(o.platform));
    const estimate = options[0];
    if (!estimate) throw new PriceNotFoundError(spec, "no priced platform with a registered provider");
    return { estimate, credits: creditsForCost(estimate.usd, this.policy) };
  }

  /**
   * Reserve credits and submit the job. If the provider rejects the submission,
   * the credits are refunded and the job is returned with status "failed".
   * Throws InsufficientCreditsError before anything is submitted if the user can't afford it.
   */
  async createJob(userId: string, request: VideoRequest): Promise<VideoJob> {
    const { estimate, credits } = this.quote(request);
    const provider = this.providers.get(estimate.platform);
    if (!provider) throw new PriceNotFoundError({ ...request }, "provider disappeared");

    const jobId = this.newId();
    const hold = await this.ledger.reserve(userId, credits, `job:${jobId}`);
    const stamp = this.now().toISOString();
    const job: VideoJob = {
      id: jobId,
      userId,
      request,
      platform: estimate.platform,
      status: "submitted",
      credits,
      holdId: hold.id,
      estimatedUsd: estimate.usd,
      createdAt: stamp,
      updatedAt: stamp,
    };

    try {
      const { providerJobId } = await provider.submit(request);
      job.providerJobId = providerJobId;
      await this.store.save(job);
      return job;
    } catch (err) {
      await this.ledger.release(hold.id);
      job.status = "failed";
      job.error = `submit failed: ${err instanceof Error ? err.message : String(err)}`;
      job.updatedAt = this.now().toISOString();
      await this.store.save(job);
      return job;
    }
  }

  getJob(jobId: string): Promise<VideoJob | undefined> {
    return this.store.get(jobId);
  }

  /** Apply a status update. Updates to finished jobs are ignored, so duplicate webhooks are harmless. */
  async applyUpdate(jobId: string, update: ProviderJobUpdate): Promise<VideoJob> {
    const job = await this.store.get(jobId);
    if (!job) throw new UnknownJobError(`Job ${jobId} not found`);
    if (isTerminal(job.status)) return job;

    if (update.status === "succeeded") {
      await this.ledger.commit(job.holdId);
      job.status = "succeeded";
      if (update.videoUrl !== undefined) job.videoUrl = update.videoUrl;
    } else if (update.status === "failed") {
      await this.ledger.release(job.holdId);
      job.status = "failed";
      job.error = update.error ?? "generation failed";
    } else {
      job.status = "processing";
    }
    job.updatedAt = this.now().toISOString();
    await this.store.save(job);
    return job;
  }

  /** Call this from your webhook route once you've verified the request came from the platform. */
  async handleWebhook(platform: string, providerJobId: string, update: ProviderJobUpdate): Promise<VideoJob> {
    const job = await this.store.findByProviderJobId(platform, providerJobId);
    if (!job) throw new UnknownJobError(`No job for ${platform} job ${providerJobId}`);
    return this.applyUpdate(job.id, update);
  }

  /** Check every unfinished job with its provider. Run on a timer as a fallback for missed webhooks. */
  async pollActive(): Promise<PollResult> {
    const active = await this.store.listByStatus(["submitted", "processing"]);
    const result: PollResult = { checked: 0, updated: 0, errors: [] };
    for (const job of active) {
      const provider = this.providers.get(job.platform);
      if (!provider || job.providerJobId === undefined) continue;
      result.checked++;
      try {
        const update = await provider.getStatus(job.providerJobId);
        const before = job.status;
        const after = await this.applyUpdate(job.id, update);
        if (after.status !== before) result.updated++;
      } catch (err) {
        result.errors.push({ jobId: job.id, error: err instanceof Error ? err.message : String(err) });
      }
    }
    return result;
  }

  /**
   * Refund and mark a job canceled. This does not stop the job on the platform;
   * if your platform supports cancellation, call it before this.
   */
  async cancel(jobId: string): Promise<VideoJob> {
    const job = await this.store.get(jobId);
    if (!job) throw new UnknownJobError(`Job ${jobId} not found`);
    if (isTerminal(job.status)) return job;
    await this.ledger.release(job.holdId);
    job.status = "canceled";
    job.updatedAt = this.now().toISOString();
    await this.store.save(job);
    return job;
  }
}
