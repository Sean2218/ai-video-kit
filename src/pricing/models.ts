/**
 * Per-second list prices for AI video models on the platforms that host them.
 *
 * Prices change often. Every entry records where the number came from and when
 * it was checked, so you can re-verify before relying on it. Treat this table
 * as a starting point and override it with your own negotiated rates.
 */

export type Resolution = "480p" | "720p" | "1080p";

export interface VideoPrice {
  /** Unique id for this price entry, e.g. "wan-3.0@fal:720p". */
  id: string;
  /** Model id, e.g. "seedance-2.5". */
  model: string;
  /** Platform that bills you, e.g. "fal", "byteplus", "kling". */
  platform: string;
  resolution: Resolution;
  /** Whether this price includes generated audio. */
  audio: boolean;
  /** USD per second of generated output video. */
  usdPerSecond: number;
  /** Shortest clip the platform accepts for this model, in seconds. */
  minSeconds?: number;
  /** Longest clip a single request can produce, in seconds. */
  maxSeconds?: number;
  /** Where the price was found. */
  source: string;
  /** Date the price was last checked (YYYY-MM-DD). */
  verifiedAt: string;
  notes?: string;
}

const CHECKED = "2026-12-08";

function entry(
  model: string,
  platform: string,
  resolution: Resolution,
  audio: boolean,
  usdPerSecond: number,
  extra: Pick<VideoPrice, "source"> & Partial<Pick<VideoPrice, "minSeconds" | "maxSeconds" | "notes" | "verifiedAt">>,
): VideoPrice {
  return {
    id: `${model}@${platform}:${resolution}${audio ? "+audio" : ""}`,
    model,
    platform,
    resolution,
    audio,
    usdPerSecond,
    verifiedAt: extra.verifiedAt ?? CHECKED,
    source: extra.source,
    ...(extra.minSeconds !== undefined ? { minSeconds: extra.minSeconds } : {}),
    ...(extra.maxSeconds !== undefined ? { maxSeconds: extra.maxSeconds } : {}),
    ...(extra.notes !== undefined ? { notes: extra.notes } : {}),
  };
}

const SEEDANCE_25_COMPARE = "https://json2video.com/video-models/seedance-2.5/";
const SEEDANCE_25_COMET = "https://www.cometapi.com/en/models/doubao/seedance-2-5";
const SEEDANCE_25_ATLAS = "https://www.atlascloud.ai/blog/tips/seedance-2-5-api-transparent-pricing-no-enterprise-contract";
const SEEDANCE_20_APIFRAME = "https://apiframe.ai/models/seedance-2.0/pricing";
const WAN_30_FAL = "https://llm-stats.com/blog/research/wan-3.0-launch";
const KLING_OFFICIAL = "https://kling.ai/document-api/pricing/base/video";

export const VIDEO_PRICES: readonly VideoPrice[] = [
  // Seedance 2.5 (ByteDance)
  entry("seedance-2.5", "byteplus", "720p", true, 0.231, {
    source: SEEDANCE_25_COMPARE,
    verifiedAt: "2026-11-29",
    maxSeconds: 30,
    notes: "Official BytePlus ModelArk rate, text or image input, audio included. Billed in tokens; per-second figure is derived.",
  }),
  entry("seedance-2.5", "byteplus", "480p", true, 0.103, {
    source: SEEDANCE_25_COMET,
    maxSeconds: 30,
    notes: "Official rate as listed by CometAPI.",
  }),
  entry("seedance-2.5", "fal", "720p", true, 0.473, {
    source: SEEDANCE_25_ATLAS,
    maxSeconds: 30,
    notes: "Derived from fal token pricing; requests with video input are cheaper.",
  }),
  entry("seedance-2.5", "fal", "480p", true, 0.2205, {
    source: SEEDANCE_25_ATLAS,
    maxSeconds: 30,
  }),
  entry("seedance-2.5", "atlascloud", "720p", true, 0.134, {
    source: SEEDANCE_25_ATLAS,
    maxSeconds: 30,
    notes: "Flat rate across text-to-video, image-to-video and reference-to-video.",
  }),

  // Seedance 2.0
  entry("seedance-2.0", "apiframe", "720p", true, 0.19, {
    source: SEEDANCE_20_APIFRAME,
    maxSeconds: 15,
  }),

  // Wan 3.0 (Alibaba) on fal: audio is generated in the same pass by default
  entry("wan-3.0", "fal", "480p", true, 0.05, { source: WAN_30_FAL, minSeconds: 2, maxSeconds: 30 }),
  entry("wan-3.0", "fal", "720p", true, 0.1, { source: WAN_30_FAL, minSeconds: 2, maxSeconds: 30 }),
  entry("wan-3.0", "fal", "1080p", true, 0.2, { source: WAN_30_FAL, minSeconds: 2, maxSeconds: 30 }),
  entry("wan-3.0-prime", "fal", "480p", true, 0.068, { source: WAN_30_FAL, minSeconds: 2, maxSeconds: 30 }),
  entry("wan-3.0-prime", "fal", "720p", true, 0.14, { source: WAN_30_FAL, minSeconds: 2, maxSeconds: 30 }),
  entry("wan-3.0-prime", "fal", "1080p", true, 0.28, { source: WAN_30_FAL, minSeconds: 2, maxSeconds: 30 }),

  // Kling 3.0 (Kuaishou), official API at list price (1 unit = $0.14)
  entry("kling-3.0", "kling", "720p", false, 0.084, { source: KLING_OFFICIAL, minSeconds: 3, maxSeconds: 15 }),
  entry("kling-3.0", "kling", "720p", true, 0.126, { source: KLING_OFFICIAL, minSeconds: 3, maxSeconds: 15 }),
  entry("kling-3.0", "kling", "1080p", false, 0.112, { source: KLING_OFFICIAL, minSeconds: 3, maxSeconds: 15 }),
  entry("kling-3.0", "kling", "1080p", true, 0.168, { source: KLING_OFFICIAL, minSeconds: 3, maxSeconds: 15 }),
  entry("kling-3.0-turbo", "kling", "720p", true, 0.112, { source: KLING_OFFICIAL, maxSeconds: 15 }),
  entry("kling-3.0-turbo", "kling", "1080p", true, 0.14, { source: KLING_OFFICIAL, maxSeconds: 15 }),
];
