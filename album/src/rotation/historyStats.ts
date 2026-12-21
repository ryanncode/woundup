import {
  normalizeTag,
  type AlbumRecord,
  type GenrePlaylist,
  type PlaybackEvent,
} from "../types/schema";

export type HistoryBreakdownPeriod = "monthly" | "yearly";

export interface BreakdownCountItem {
  key: string;
  label: string;
  sessions: number;
  completed: number;
  totalSeconds: number;
}

export interface HistoryPeriodSummary {
  periodKey: string;
  label: string;
  sessions: number;
  completed: number;
  uniqueAlbums: number;
  totalSeconds: number;
  playlists: BreakdownCountItem[];
  tags: BreakdownCountItem[];
  artists: BreakdownCountItem[];
}

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

function bumpBucket(
  map: Map<string, BreakdownCountItem>,
  key: string,
  label: string,
  completed: boolean,
  durationSeconds: number,
) {
  const existing = map.get(key);
  if (existing) {
    existing.sessions += 1;
    if (completed) existing.completed += 1;
    existing.totalSeconds += durationSeconds;
    return;
  }
  map.set(key, {
    key,
    label,
    sessions: 1,
    completed: completed ? 1 : 0,
    totalSeconds: durationSeconds,
  });
}

function sortBreakdownItems(
  map: Map<string, BreakdownCountItem>,
): BreakdownCountItem[] {
  return Array.from(map.values()).sort(
    (a, b) =>
      b.sessions - a.sessions ||
      b.totalSeconds - a.totalSeconds ||
      a.label.localeCompare(b.label),
  );
}

/**
 * Aggregates playback history into monthly or yearly summaries (newest first),
 * tracking which playlists, artists, and tags were listened to in each period.
 */
export function computeHistoryBreakdowns(
  history: PlaybackEvent[],
  albums: AlbumRecord[],
  playlists: GenrePlaylist[],
  period: HistoryBreakdownPeriod,
): HistoryPeriodSummary[] {
  const albumMap = new Map(albums.map((a) => [a.id, a]));
  const playlistMap = new Map(playlists.map((p) => [p.id, p]));

  const buckets = new Map<
    string,
    {
      periodKey: string;
      label: string;
      sessions: number;
      completed: number;
      uniqueAlbumIds: Set<string>;
      totalSeconds: number;
      playlists: Map<string, BreakdownCountItem>;
      tags: Map<string, BreakdownCountItem>;
      artists: Map<string, BreakdownCountItem>;
    }
  >();

  for (const ev of history) {
    const parsedMs = Date.parse(ev.startedAt);
    if (!Number.isFinite(parsedMs)) continue;
    const d = new Date(parsedMs);
    const year = d.getFullYear();
    const monthIdx = d.getMonth();
    const periodKey =
      period === "yearly"
        ? String(year)
        : `${year}-${String(monthIdx + 1).padStart(2, "0")}`;
    const label =
      period === "yearly"
        ? String(year)
        : `${MONTH_NAMES[monthIdx]} ${year}`;

    let bucket = buckets.get(periodKey);
    if (!bucket) {
      bucket = {
        periodKey,
        label,
        sessions: 0,
        completed: 0,
        uniqueAlbumIds: new Set<string>(),
        totalSeconds: 0,
        playlists: new Map(),
        tags: new Map(),
        artists: new Map(),
      };
      buckets.set(periodKey, bucket);
    }

    const durationSeconds = Math.max(0, ev.durationPlayedSeconds || 0);
    bucket.sessions += 1;
    if (ev.completed) bucket.completed += 1;
    bucket.uniqueAlbumIds.add(ev.albumId);
    bucket.totalSeconds += durationSeconds;

    // Playlist attribution
    if (ev.playlistId) {
      const pl = playlistMap.get(ev.playlistId);
      bumpBucket(
        bucket.playlists,
        ev.playlistId,
        pl ? pl.name : "Removed Playlist",
        ev.completed,
        durationSeconds,
      );
    } else {
      bumpBucket(
        bucket.playlists,
        "__direct__",
        "Direct Play (No Playlist)",
        ev.completed,
        durationSeconds,
      );
    }

    // Artist & tag attribution (from catalog record when still present)
    const album = albumMap.get(ev.albumId);
    if (album) {
      const artistLabel = album.artist.trim() || "Unknown Artist";
      bumpBucket(
        bucket.artists,
        artistLabel.toLowerCase(),
        artistLabel,
        ev.completed,
        durationSeconds,
      );

      const seenTags = new Set<string>();
      for (const rawTag of album.tags) {
        const tag = normalizeTag(rawTag);
        if (!tag || seenTags.has(tag)) continue;
        seenTags.add(tag);
        bumpBucket(
          bucket.tags,
          tag,
          tag,
          ev.completed,
          durationSeconds,
        );
      }
    }
  }

  return Array.from(buckets.values())
    .sort((a, b) => b.periodKey.localeCompare(a.periodKey))
    .map((b) => ({
      periodKey: b.periodKey,
      label: b.label,
      sessions: b.sessions,
      completed: b.completed,
      uniqueAlbums: b.uniqueAlbumIds.size,
      totalSeconds: b.totalSeconds,
      playlists: sortBreakdownItems(b.playlists),
      tags: sortBreakdownItems(b.tags),
      artists: sortBreakdownItems(b.artists),
    }));
}
