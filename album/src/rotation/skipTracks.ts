import {
  isSoundCloudSetUrl,
  isValidYouTubeVideoId,
  sanitizeSoundCloudUrl,
} from "../types/schema";
import { parseYouTubeInput } from "../youtube/urlParser";

export interface ParsedSkippedTrack {
  provider: "youtube" | "soundcloud";
  key: string;
  canonicalUrl: string;
  videoId?: string;
}

export type ParseSkippedTrackResult =
  | { ok: true; entry: ParsedSkippedTrack }
  | { ok: false; reason: string };

export interface SkippedTrackMatcher {
  readonly youtubeVideoIds: ReadonlySet<string>;
  readonly soundcloudKeys: ReadonlySet<string>;
  readonly hasAny: boolean;
  matchesYouTubeVideoId: (videoId?: string | null) => boolean;
  matchesSoundCloudUrl: (url?: string | null) => boolean;
}

function unwrapTrackInput(raw: string): string {
  let trimmed = raw.trim();
  if (!trimmed) return "";
  // Support pasting markdown links like [Ad Track](https://youtu.be/...)
  const mdLinkMatch = /^\[[^\]]*\]\(([^)]+)\)$/.exec(trimmed);
  if (mdLinkMatch) {
    trimmed = mdLinkMatch[1].trim();
  }
  if (trimmed.startsWith("<") && trimmed.endsWith(">")) {
    trimmed = trimmed.slice(1, -1).trim();
  }
  return trimmed.replace(/^[-*•]\s+/, "").trim();
}

function soundcloudMatchKey(safeUrl: string): string {
  try {
    const u = new URL(safeUrl);
    const normPath = u.pathname.toLowerCase().replace(/\/+$/, "");
    return `${u.origin.toLowerCase()}${normPath}`;
  } catch {
    return safeUrl.toLowerCase().replace(/\/+$/, "");
  }
}

export function parseSkippedTrackInput(raw: string): ParseSkippedTrackResult {
  const cleaned = unwrapTrackInput(raw);
  if (!cleaned) {
    return { ok: false, reason: "Empty entry." };
  }

  const yt = parseYouTubeInput(cleaned);
  if (yt) {
    if (yt.youtubeVideoId && isValidYouTubeVideoId(yt.youtubeVideoId)) {
      const videoId = yt.youtubeVideoId.trim();
      return {
        ok: true,
        entry: {
          provider: "youtube",
          key: `ytv:${videoId}`,
          canonicalUrl: `https://www.youtube.com/watch?v=${videoId}`,
          videoId,
        },
      };
    }
    return {
      ok: false,
      reason:
        "Playlist-only YouTube URL has no track video ID — paste a track URL (watch?v=... or youtu.be/...) or 11-char video ID.",
    };
  }

  const sc = sanitizeSoundCloudUrl(cleaned);
  if (sc) {
    if (isSoundCloudSetUrl(sc)) {
      return {
        ok: false,
        reason:
          "SoundCloud set URLs cannot be skipped as a single track — paste an individual track URL.",
      };
    }
    return {
      ok: true,
      entry: {
        provider: "soundcloud",
        key: `sc:${soundcloudMatchKey(sc)}`,
        canonicalUrl: sc,
      },
    };
  }

  return {
    ok: false,
    reason:
      "Unrecognized track URL — paste a YouTube video/track URL (or 11-char video ID) or a SoundCloud track URL.",
  };
}

export function normalizeSkippedTrackUrls(rawList: unknown): string[] {
  if (!Array.isArray(rawList)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of rawList) {
    if (typeof item !== "string") continue;
    const parsed = parseSkippedTrackInput(item);
    if (!parsed.ok) continue;
    if (seen.has(parsed.entry.key)) continue;
    seen.add(parsed.entry.key);
    out.push(parsed.entry.canonicalUrl);
  }
  return out;
}

export function parseSkippedTrackBulkInput(
  rawText: string,
  existingUrls: readonly string[],
): {
  nextUrls: string[];
  added: ParsedSkippedTrack[];
  duplicates: string[];
  invalid: Array<{ input: string; reason: string }>;
} {
  const existingKeys = new Set<string>();
  const nextUrls: string[] = [];

  for (const url of existingUrls) {
    const parsed = parseSkippedTrackInput(url);
    if (!parsed.ok) continue;
    if (existingKeys.has(parsed.entry.key)) continue;
    existingKeys.add(parsed.entry.key);
    nextUrls.push(parsed.entry.canonicalUrl);
  }

  const added: ParsedSkippedTrack[] = [];
  const duplicates: string[] = [];
  const invalid: Array<{ input: string; reason: string }> = [];

  const lines = rawText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith("#"));

  for (const line of lines) {
    const parsed = parseSkippedTrackInput(line);
    if (!parsed.ok) {
      invalid.push({ input: line, reason: parsed.reason });
      continue;
    }
    if (existingKeys.has(parsed.entry.key)) {
      duplicates.push(parsed.entry.canonicalUrl);
      continue;
    }
    existingKeys.add(parsed.entry.key);
    nextUrls.push(parsed.entry.canonicalUrl);
    added.push(parsed.entry);
  }

  return { nextUrls, added, duplicates, invalid };
}

export function buildSkippedTrackMatcher(
  urls: readonly string[],
): SkippedTrackMatcher {
  const youtubeVideoIds = new Set<string>();
  const soundcloudKeys = new Set<string>();

  for (const raw of urls) {
    const parsed = parseSkippedTrackInput(raw);
    if (!parsed.ok) continue;
    if (parsed.entry.provider === "youtube" && parsed.entry.videoId) {
      youtubeVideoIds.add(parsed.entry.videoId);
    } else if (parsed.entry.provider === "soundcloud") {
      soundcloudKeys.add(parsed.entry.key.slice(3));
    }
  }

  const hasAny = youtubeVideoIds.size > 0 || soundcloudKeys.size > 0;

  return {
    youtubeVideoIds,
    soundcloudKeys,
    hasAny,
    matchesYouTubeVideoId(videoId?: string | null): boolean {
      if (!hasAny || !videoId) return false;
      return youtubeVideoIds.has(videoId.trim());
    },
    matchesSoundCloudUrl(url?: string | null): boolean {
      if (!hasAny || !url) return false;
      const safe = sanitizeSoundCloudUrl(url);
      if (!safe) return false;
      return soundcloudKeys.has(soundcloudMatchKey(safe));
    },
  };
}

/**
 * Finds the first playlist index >= fromIndex whose video ID is not in the skip list.
 * Returns "end" when all remaining tracks through the end of the playlist are skipped.
 */
export function findNextPlayableYouTubeIndex(
  playlistVideoIds: readonly string[],
  fromIndex: number,
  matcher: SkippedTrackMatcher,
): number | "end" {
  const start = Math.max(0, Math.floor(fromIndex));
  for (let i = start; i < playlistVideoIds.length; i += 1) {
    if (!matcher.matchesYouTubeVideoId(playlistVideoIds[i])) {
      return i;
    }
  }
  return "end";
}

/**
 * Finds the closest playlist index <= fromIndex whose video ID is not in the skip list.
 * Returns "start" when all tracks from fromIndex back to 0 are skipped.
 */
export function findPrevPlayableYouTubeIndex(
  playlistVideoIds: readonly string[],
  fromIndex: number,
  matcher: SkippedTrackMatcher,
): number | "start" {
  const start = Math.min(playlistVideoIds.length - 1, Math.floor(fromIndex));
  for (let i = start; i >= 0; i -= 1) {
    if (!matcher.matchesYouTubeVideoId(playlistVideoIds[i])) {
      return i;
    }
  }
  return "start";
}
