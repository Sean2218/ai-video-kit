import type { Resolution } from "../pricing/models.ts";

export type JobStatus = "submitted" | "processing" | "succeeded" | "failed" | "canceled";

export const TERMINAL_STATUSES: readonly JobStatus[] = ["succeeded", "failed", "canceled"];

export function isTerminal(status: JobStatus): boolean {
  return TERMINAL_STATUSES.includes(status);
}

export interface VideoRequest {
  model: string;
  resolution: Resolution;
  seconds: number;
  prompt: string;
  audio?: boolean;
  /** Reference or first-frame images. */
  imageUrls?: string[];
  /** Force a platform instead of picking the cheapest one you have a provider for. */
  platform?: string;
}

export interface ProviderSubmitResult {
  /** The id the platform uses for this job; used to match webhooks and polls. */
  providerJobId: string;
}

export interface ProviderJobUpdate {
  status: "processing" | "succeeded" | "failed";
  videoUrl?: string;
  error?: string;
}

/**
 * Adapter for one video platform (fal, BytePlus, Kling, Replicate, ...).
 * Implement submit and getStatus with that platform's API.
 * See docs/writing-a-provider.md.
 */
export interface VideoProvider {
  /** Must match the `platform` field in the price table. */
  readonly platform: string;
  submit(request: VideoRequest): Promise<ProviderSubmitResult>;
  getStatus(providerJobId: string): Promise<ProviderJobUpdate>;
}

export interface VideoJob {
  id: string;
  userId: string;
  request: VideoRequest;
  platform: string;
  status: JobStatus;
  credits: number;
  holdId: string;
  estimatedUsd: number;
  providerJobId?: string;
  videoUrl?: string;
  error?: string;
  createdAt: string;
  updatedAt: string;
}

export interface JobStore {
  save(job: VideoJob): Promise<void>;
  get(jobId: string): Promise<VideoJob | undefined>;
  findByProviderJobId(platform: string, providerJobId: string): Promise<VideoJob | undefined>;
  listByStatus(statuses: readonly JobStatus[]): Promise<VideoJob[]>;
}

export class MemoryJobStore implements JobStore {
  private jobs = new Map<string, VideoJob>();

  async save(job: VideoJob): Promise<void> {
    this.jobs.set(job.id, structuredClone(job));
  }
  async get(jobId: string): Promise<VideoJob | undefined> {
    const job = this.jobs.get(jobId);
    return job ? structuredClone(job) : undefined;
  }
  async findByProviderJobId(platform: string, providerJobId: string): Promise<VideoJob | undefined> {
    for (const job of this.jobs.values()) {
      if (job.platform === platform && job.providerJobId === providerJobId) return structuredClone(job);
    }
    return undefined;
  }
  async listByStatus(statuses: readonly JobStatus[]): Promise<VideoJob[]> {
    return [...this.jobs.values()].filter((j) => statuses.includes(j.status)).map((j) => structuredClone(j));
  }
}
