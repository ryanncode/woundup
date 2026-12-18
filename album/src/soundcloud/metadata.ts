import { sanitizeCoverUrl, sanitizeSoundCloudUrl } from "../types/schema";
import type { ParsedSoundCloudInput } from "./widgetApi";

export interface FetchedSoundCloudMetadata {
  title?: string;
  artist?: string;
  coverUrl?: string;
  source: "oembed" | "none";
  warning?: string;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function cleanSoundCloudTitle(
  rawTitle?: string,
  rawAuthor?: string,
): string | undefined {
  if (!rawTitle) return undefined;
  const trimmed = rawTitle.trim();
  if (!trimmed) return undefined;
  const author = rawAuthor?.trim();
  if (!author) return trimmed;
  const suffixRe = new RegExp(`\\s+by\\s+${escapeRegExp(author)}$`, "i");
  const stripped = trimmed.replace(suffixRe, "").trim();
  return stripped || trimmed;
}

export async function fetchSoundCloudMetadata(
  parsed: ParsedSoundCloudInput,
): Promise<FetchedSoundCloudMetadata> {
  const safeUrl = sanitizeSoundCloudUrl(parsed.soundcloudUrl);
  if (!safeUrl) {
    return {
      source: "none",
      warning: "Invalid SoundCloud URL. Enter title and artist manually.",
    };
  }

  try {
    const oembedUrl = `https://soundcloud.com/oembed?format=json&url=${encodeURIComponent(safeUrl)}`;
    const resp = await fetch(oembedUrl);
    if (!resp.ok) {
      throw new Error(`SoundCloud oEmbed lookup failed (${resp.status})`);
    }
    const data = (await resp.json()) as {
      title?: string;
      author_name?: string;
      thumbnail_url?: string;
    };
    const artist = data.author_name?.trim() || undefined;
    const title = cleanSoundCloudTitle(data.title, artist);
    return {
      title,
      artist,
      coverUrl: sanitizeCoverUrl(data.thumbnail_url),
      source: "oembed",
    };
  } catch {
    return {
      source: "none",
      warning:
        "URL linked. Enter title and artist manually if SoundCloud auto-lookup fails or is blocked.",
    };
  }
}
