import { sanitizeCoverUrl } from "../types/schema";
import { ParsedYouTubeInput, deriveFallbackCoverUrl } from "./urlParser";

export interface FetchedYouTubeMetadata {
  title?: string;
  artist?: string;
  coverUrl?: string;
  youtubeVideoId?: string;
  source: "oembed" | "none";
  warning?: string;
}

function cleanChannelArtist(raw?: string): string | undefined {
  if (!raw) return undefined;
  const cleaned = raw.replace(/\s*-\s*Topic$/i, "").trim();
  return cleaned || undefined;
}

export async function fetchYouTubeMetadata(
  parsed: ParsedYouTubeInput,
): Promise<FetchedYouTubeMetadata> {
  const targetUrl = parsed.youtubePlaylistId
    ? `https://www.youtube.com/playlist?list=${encodeURIComponent(parsed.youtubePlaylistId)}`
    : `https://www.youtube.com/watch?v=${encodeURIComponent(parsed.youtubeVideoId ?? "")}`;

  try {
    const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(targetUrl)}&format=json`;
    const resp = await fetch(oembedUrl);
    if (!resp.ok) {
      throw new Error(`oEmbed lookup failed (${resp.status})`);
    }
    const data = (await resp.json()) as {
      title?: string;
      author_name?: string;
      thumbnail_url?: string;
    };
    return {
      title: data.title?.replace(/^Album\s*-\s*/i, "").trim(),
      artist: cleanChannelArtist(data.author_name),
      coverUrl:
        sanitizeCoverUrl(data.thumbnail_url) ??
        deriveFallbackCoverUrl({ youtubeVideoId: parsed.youtubeVideoId }),
      youtubeVideoId: parsed.youtubeVideoId,
      source: "oembed",
    };
  } catch {
    return {
      source: "none",
      coverUrl: deriveFallbackCoverUrl({ youtubeVideoId: parsed.youtubeVideoId }),
      warning:
        "URL linked. Enter title and artist manually if auto-lookup is blocked by browser CORS.",
    };
  }
}
