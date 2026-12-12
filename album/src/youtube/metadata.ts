import { ParsedYouTubeInput, deriveFallbackCoverUrl } from "./urlParser";

export interface FetchedYouTubeMetadata {
  title?: string;
  artist?: string;
  coverUrl?: string;
  trackCount?: number;
  durationSeconds?: number;
  youtubeVideoId?: string;
  source: "youtube-data-api" | "oembed" | "none";
  warning?: string;
}

function cleanChannelArtist(raw?: string): string | undefined {
  if (!raw) return undefined;
  const cleaned = raw.replace(/\s*-\s*Topic$/i, "").trim();
  return cleaned || undefined;
}

function parseIsoDurationSeconds(iso: string): number {
  const match = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/i.exec(iso);
  if (!match) return 0;
  const hours = Number(match[1] ?? 0);
  const mins = Number(match[2] ?? 0);
  const secs = Number(match[3] ?? 0);
  return hours * 3600 + mins * 60 + secs;
}

function pickBestThumbnail(
  thumbs?: Record<string, { url?: string }>,
): string | undefined {
  if (!thumbs) return undefined;
  return (
    thumbs.maxres?.url ??
    thumbs.standard?.url ??
    thumbs.high?.url ??
    thumbs.medium?.url ??
    thumbs.default?.url
  );
}

async function fetchViaDataApi(
  parsed: ParsedYouTubeInput,
  apiKey: string,
): Promise<FetchedYouTubeMetadata> {
  if (parsed.youtubePlaylistId) {
    const plUrl = new URL("https://www.googleapis.com/youtube/v3/playlists");
    plUrl.searchParams.set("part", "snippet,contentDetails");
    plUrl.searchParams.set("id", parsed.youtubePlaylistId);
    plUrl.searchParams.set("key", apiKey);

    const plResp = await fetch(plUrl.toString());
    if (!plResp.ok) {
      throw new Error(`YouTube Data API playlists error (${plResp.status})`);
    }
    const plData = (await plResp.json()) as {
      items?: Array<{
        snippet?: {
          title?: string;
          channelTitle?: string;
          thumbnails?: Record<string, { url?: string }>;
        };
        contentDetails?: { itemCount?: number };
      }>;
    };

    const item = plData.items?.[0];
    if (!item) {
      return {
        source: "youtube-data-api",
        warning: "Playlist not found or is private in YouTube Data API.",
      };
    }

    const title = item.snippet?.title?.replace(/^Album\s*-\s*/i, "").trim();
    const artist = cleanChannelArtist(item.snippet?.channelTitle);
    const coverUrl = pickBestThumbnail(item.snippet?.thumbnails);
    const trackCount = item.contentDetails?.itemCount;
    let durationSeconds: number | undefined;
    let firstVideoId = parsed.youtubeVideoId;

    // Fetch playlist items to capture total duration & fallback video ID if needed
    try {
      const itemsUrl = new URL(
        "https://www.googleapis.com/youtube/v3/playlistItems",
      );
      itemsUrl.searchParams.set("part", "contentDetails,snippet");
      itemsUrl.searchParams.set("maxResults", "50");
      itemsUrl.searchParams.set("playlistId", parsed.youtubePlaylistId);
      itemsUrl.searchParams.set("key", apiKey);

      const itemsResp = await fetch(itemsUrl.toString());
      if (itemsResp.ok) {
        const itemsJson = (await itemsResp.json()) as {
          items?: Array<{
            contentDetails?: { videoId?: string };
            snippet?: { videoOwnerChannelTitle?: string };
          }>;
        };
        const videoIds = (itemsJson.items ?? [])
          .map((it) => it.contentDetails?.videoId)
          .filter((v): v is string => Boolean(v));
        if (!firstVideoId && videoIds.length > 0) {
          firstVideoId = videoIds[0];
        }
        const inferredArtist = cleanChannelArtist(
          itemsJson.items?.[0]?.snippet?.videoOwnerChannelTitle,
        );

        if (videoIds.length > 0) {
          const vidUrl = new URL("https://www.googleapis.com/youtube/v3/videos");
          vidUrl.searchParams.set("part", "contentDetails");
          vidUrl.searchParams.set("id", videoIds.join(","));
          vidUrl.searchParams.set("key", apiKey);
          const vidResp = await fetch(vidUrl.toString());
          if (vidResp.ok) {
            const vidJson = (await vidResp.json()) as {
              items?: Array<{ contentDetails?: { duration?: string } }>;
            };
            const total = (vidJson.items ?? []).reduce(
              (acc, v) =>
                acc +
                (v.contentDetails?.duration
                  ? parseIsoDurationSeconds(v.contentDetails.duration)
                  : 0),
              0,
            );
            if (total > 0) durationSeconds = total;
          }
        }

        return {
          title,
          artist: artist && artist !== "YouTube Music" ? artist : inferredArtist ?? artist,
          coverUrl: coverUrl ?? deriveFallbackCoverUrl({ youtubeVideoId: firstVideoId }),
          trackCount,
          durationSeconds,
          youtubeVideoId: firstVideoId,
          source: "youtube-data-api",
        };
      }
    } catch {
      // Non-fatal; return playlist-level snippet metadata
    }

    return {
      title,
      artist,
      coverUrl,
      trackCount,
      youtubeVideoId: firstVideoId,
      source: "youtube-data-api",
    };
  }

  if (parsed.youtubeVideoId) {
    const vidUrl = new URL("https://www.googleapis.com/youtube/v3/videos");
    vidUrl.searchParams.set("part", "snippet,contentDetails");
    vidUrl.searchParams.set("id", parsed.youtubeVideoId);
    vidUrl.searchParams.set("key", apiKey);

    const resp = await fetch(vidUrl.toString());
    if (!resp.ok) {
      throw new Error(`YouTube Data API video error (${resp.status})`);
    }
    const json = (await resp.json()) as {
      items?: Array<{
        snippet?: {
          title?: string;
          channelTitle?: string;
          thumbnails?: Record<string, { url?: string }>;
        };
        contentDetails?: { duration?: string };
      }>;
    };
    const item = json.items?.[0];
    if (!item) {
      return {
        source: "youtube-data-api",
        warning: "Video not found in YouTube Data API.",
      };
    }
    return {
      title: item.snippet?.title?.trim(),
      artist: cleanChannelArtist(item.snippet?.channelTitle),
      coverUrl:
        pickBestThumbnail(item.snippet?.thumbnails) ??
        deriveFallbackCoverUrl({ youtubeVideoId: parsed.youtubeVideoId }),
      durationSeconds: item.contentDetails?.duration
        ? parseIsoDurationSeconds(item.contentDetails.duration)
        : undefined,
      youtubeVideoId: parsed.youtubeVideoId,
      source: "youtube-data-api",
    };
  }

  return { source: "none" };
}

async function fetchViaOEmbed(
  parsed: ParsedYouTubeInput,
): Promise<FetchedYouTubeMetadata> {
  // www.youtube.com resolves oEmbed more consistently than music.youtube.com
  const targetUrl = parsed.youtubePlaylistId
    ? `https://www.youtube.com/playlist?list=${encodeURIComponent(parsed.youtubePlaylistId)}`
    : `https://www.youtube.com/watch?v=${encodeURIComponent(parsed.youtubeVideoId ?? "")}`;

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
      data.thumbnail_url ??
      deriveFallbackCoverUrl({ youtubeVideoId: parsed.youtubeVideoId }),
    youtubeVideoId: parsed.youtubeVideoId,
    source: "oembed",
  };
}

export async function fetchYouTubeMetadata(
  parsed: ParsedYouTubeInput,
  youtubeApiKey?: string,
): Promise<FetchedYouTubeMetadata> {
  const apiKey = youtubeApiKey?.trim();
  if (apiKey) {
    try {
      const apiResult = await fetchViaDataApi(parsed, apiKey);
      if (apiResult.title || apiResult.coverUrl) {
        return apiResult;
      }
    } catch (err) {
      // Fall back to keyless oEmbed before returning warning
      try {
        const oembed = await fetchViaOEmbed(parsed);
        return {
          ...oembed,
          warning:
            err instanceof Error
              ? `${err.message}; fell back to oEmbed.`
              : "YouTube API failed; fell back to oEmbed.",
        };
      } catch {
        return {
          source: "none",
          coverUrl: deriveFallbackCoverUrl({ youtubeVideoId: parsed.youtubeVideoId }),
          warning:
            err instanceof Error
              ? err.message
              : "Could not fetch metadata from YouTube.",
        };
      }
    }
  }

  try {
    return await fetchViaOEmbed(parsed);
  } catch {
    return {
      source: "none",
      coverUrl: deriveFallbackCoverUrl({ youtubeVideoId: parsed.youtubeVideoId }),
      warning:
        "Keyless oEmbed metadata unavailable for this URL. Enter title/artist manually or add a YouTube Data API key in Data & Sync.",
    };
  }
}
