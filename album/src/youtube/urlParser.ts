import {
  buildSourceUrl,
  canonicalAlbumId,
  isValidYouTubePlaylistId,
  isValidYouTubeVideoId,
  sanitizeCoverUrl,
} from "../types/schema";

export interface ParsedYouTubeInput {
  youtubePlaylistId?: string;
  youtubeVideoId?: string;
  sourceUrl: string;
  canonicalId: string;
  kind: "playlist" | "video" | "hybrid";
}

const PLAYLIST_ID_RE =
  /^(OLAK5uy_[A-Za-z0-9_-]+|PL[A-Za-z0-9_-]+|RDCLAK[A-Za-z0-9_-]+|UU[A-Za-z0-9_-]+|LL[A-Za-z0-9_-]+)$/;
const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;

function cleanId(value: string | null | undefined): string | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export function unwrapGoogleSearchUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
    if (host === "google.com" && parsed.pathname === "/search") {
      const q = parsed.searchParams.get("q");
      if (q && /^https?:\/\//i.test(q.trim())) {
        return q.trim();
      }
    }
  } catch {
    // ignore malformed URL
  }
  return trimmed;
}

export function parseYouTubeInput(rawInput: string): ParsedYouTubeInput | null {
  const trimmed = unwrapGoogleSearchUrl(rawInput.trim());
  if (!trimmed) return null;

  // Bare playlist ID pasted directly (e.g. OLAK5uy_...)
  if (PLAYLIST_ID_RE.test(trimmed)) {
    const sourceUrl = buildSourceUrl({ youtubePlaylistId: trimmed })!;
    return {
      youtubePlaylistId: trimmed,
      sourceUrl,
      canonicalId: canonicalAlbumId({ youtubePlaylistId: trimmed }),
      kind: "playlist",
    };
  }

  // Bare 11-char video ID pasted directly
  if (VIDEO_ID_RE.test(trimmed)) {
    const sourceUrl = buildSourceUrl({ youtubeVideoId: trimmed })!;
    return {
      youtubeVideoId: trimmed,
      sourceUrl,
      canonicalId: canonicalAlbumId({ youtubeVideoId: trimmed }),
      kind: "video",
    };
  }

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

  // Ignore YouTube channel pages (e.g. /@Artist/videos, /channel/..., /c/...)
  const parts = url.pathname.split("/").filter(Boolean);
  if (
    parts.length > 0 &&
    (parts[0].startsWith("@") ||
      parts[0] === "channel" ||
      parts[0] === "c" ||
      parts[0] === "user") &&
    !url.searchParams.get("list") &&
    !url.searchParams.get("v")
  ) {
    return null;
  }

  let youtubePlaylistId = cleanId(url.searchParams.get("list"));
  let youtubeVideoId = cleanId(url.searchParams.get("v"));

  if (hostname === "youtu.be") {
    const seg = cleanId(parts[0]);
    if (seg && VIDEO_ID_RE.test(seg)) {
      youtubeVideoId = seg;
    }
  } else if (
    parts.length >= 2 &&
    (parts[0] === "embed" || parts[0] === "live" || parts[0] === "shorts") &&
    VIDEO_ID_RE.test(parts[1])
  ) {
    youtubeVideoId = parts[1];
  }

  if (youtubePlaylistId && !isValidYouTubePlaylistId(youtubePlaylistId)) {
    youtubePlaylistId = undefined;
  }
  if (youtubeVideoId && !isValidYouTubeVideoId(youtubeVideoId)) {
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

  const sourceUrl = buildSourceUrl({ youtubePlaylistId, youtubeVideoId })!;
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
  const safeCover = sanitizeCoverUrl(input.coverUrl);
  if (safeCover) return safeCover;
  if (input.youtubeVideoId && isValidYouTubeVideoId(input.youtubeVideoId)) {
    return `https://i.ytimg.com/vi/${encodeURIComponent(input.youtubeVideoId.trim())}/hqdefault.jpg`;
  }
  return undefined;
}

export function buildYouTubeSearchUrls(artist: string, title: string): {
  ytMusicSearchUrl: string;
  youtubeAlbumSearchUrl: string;
} {
  const cleanArtist =
    artist && artist !== "Unknown Artist" ? artist.trim() : "";
  const queryBase = [cleanArtist, title.trim()].filter(Boolean).join(" ");
  const albumQuery = `${queryBase} full album`.trim();

  return {
    ytMusicSearchUrl: `https://music.youtube.com/search?q=${encodeURIComponent(queryBase)}`,
    youtubeAlbumSearchUrl: `https://www.youtube.com/results?search_query=${encodeURIComponent(albumQuery)}`,
  };
}
