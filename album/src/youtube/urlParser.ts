import { buildSourceUrl, canonicalAlbumId } from "../types/schema";

export interface ParsedYouTubeInput {
  youtubePlaylistId?: string;
  youtubeVideoId?: string;
  sourceUrl: string;
  canonicalId: string;
  kind: "playlist" | "video" | "hybrid";
}

const PLAYLIST_ID_RE = /^(OLAK5uy_[A-Za-z0-9_-]+|PL[A-Za-z0-9_-]+|RDCLAK[A-Za-z0-9_-]+|UU[A-Za-z0-9_-]+|LL[A-Za-z0-9_-]+)$/;
const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;

function cleanId(value: string | null | undefined): string | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export function parseYouTubeInput(rawInput: string): ParsedYouTubeInput | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  // Bare playlist ID pasted directly (e.g. OLAK5uy_...)
  if (PLAYLIST_ID_RE.test(trimmed)) {
    const sourceUrl = buildSourceUrl({ youtubePlaylistId: trimmed });
    return {
      youtubePlaylistId: trimmed,
      sourceUrl,
      canonicalId: canonicalAlbumId({ youtubePlaylistId: trimmed }),
      kind: "playlist",
    };
  }

  // Bare 11-char video ID pasted directly
  if (VIDEO_ID_RE.test(trimmed)) {
    const sourceUrl = buildSourceUrl({ youtubeVideoId: trimmed });
    return {
      youtubeVideoId: trimmed,
      sourceUrl,
      canonicalId: canonicalAlbumId({ youtubeVideoId: trimmed }),
      kind: "video",
    };
  }

  // Try URL parsing (prepend https:// if user omitted scheme like music.youtube.com/...)
  let url: URL;
  try {
    const withScheme = /^https?:\/\//i.test(trimmed)
      ? trimmed
      : `https://${trimmed}`;
    url = new URL(withScheme);
  } catch {
    return null;
  }

  const hostname = url.hostname.toLowerCase().replace(/^www\./, "");
  const isYouTubeHost =
    hostname === "youtube.com" ||
    hostname === "m.youtube.com" ||
    hostname === "music.youtube.com" ||
    hostname === "youtube-nocookie.com" ||
    hostname === "youtu.be";

  if (!isYouTubeHost) {
    return null;
  }

  let youtubePlaylistId = cleanId(url.searchParams.get("list"));
  let youtubeVideoId = cleanId(url.searchParams.get("v"));

  if (hostname === "youtu.be") {
    const seg = cleanId(url.pathname.split("/").filter(Boolean)[0]);
    if (seg && VIDEO_ID_RE.test(seg)) {
      youtubeVideoId = seg;
    }
  } else {
    const parts = url.pathname.split("/").filter(Boolean);
    if (
      parts.length >= 2 &&
      (parts[0] === "embed" || parts[0] === "live" || parts[0] === "shorts") &&
      VIDEO_ID_RE.test(parts[1])
    ) {
      youtubeVideoId = parts[1];
    }
  }

  // Discard clearly invalid list values like empty or whitespace
  if (youtubePlaylistId && !/^[A-Za-z0-9_-]{8,}$/.test(youtubePlaylistId)) {
    youtubePlaylistId = undefined;
  }
  if (youtubeVideoId && !VIDEO_ID_RE.test(youtubeVideoId)) {
    youtubeVideoId = undefined;
  }

  if (!youtubePlaylistId && !youtubeVideoId) {
    return null;
  }

  const kind: ParsedYouTubeInput["kind"] =
    youtubePlaylistId && youtubeVideoId
      ? "hybrid"
      : youtubePlaylistId
        ? "playlist"
        : "video";

  const sourceUrl = buildSourceUrl({ youtubePlaylistId, youtubeVideoId });
  const canonicalId = canonicalAlbumId({ youtubePlaylistId, youtubeVideoId });

  return {
    youtubePlaylistId,
    youtubeVideoId,
    sourceUrl,
    canonicalId,
    kind,
  };
}

export function deriveFallbackCoverUrl(input: {
  coverUrl?: string;
  youtubeVideoId?: string;
}): string | undefined {
  if (input.coverUrl && input.coverUrl.trim()) return input.coverUrl.trim();
  if (input.youtubeVideoId && input.youtubeVideoId.trim()) {
    return `https://i.ytimg.com/vi/${encodeURIComponent(input.youtubeVideoId.trim())}/hqdefault.jpg`;
  }
  return undefined;
}
