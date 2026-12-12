import {
  AlbumRecord,
  GenrePlaylist,
  PlaybackEvent,
  normalizeTag,
} from "../types/schema";

export interface AlbumPlaybackStats {
  albumId: string;
  playCount: number;
  completedCount: number;
  totalPlayedSeconds: number;
  lastPlayedAt?: string;
  daysSinceLastPlay?: number;
  isNeverPlayed: boolean;
  isDusty: boolean;
  resumeTrackIndex?: number;
  resumeTimeSeconds?: number;
}

export interface TagFilterCriteria {
  searchText?: string;
  includeAll?: string[];
  includeAny?: string[];
  exclude?: string[];
  onlyDusty?: boolean;
  onlyNeverPlayed?: boolean;
  onlyErrors?: boolean;
  onlyUnlinked?: boolean;
}

export interface TagFacet {
  tag: string;
  count: number;
}

const MS_PER_DAY = 86_400_000;

export function computeAlbumPlaybackStats(
  albums: AlbumRecord[],
  history: PlaybackEvent[],
  dustyThresholdDays = 60,
  nowMs = Date.now(),
): Map<string, AlbumPlaybackStats> {
  const grouped = new Map<string, PlaybackEvent[]>();
  for (const event of history) {
    const list = grouped.get(event.albumId);
    if (list) {
      list.push(event);
    } else {
      grouped.set(event.albumId, [event]);
    }
  }

  const statsMap = new Map<string, AlbumPlaybackStats>();
  for (const album of albums) {
    const events = grouped.get(album.id) ?? [];
    let playCount = 0;
    let completedCount = 0;
    let totalPlayedSeconds = 0;
    let latestMs = -1;
    let latestIso: string | undefined;
    let latestEvent: PlaybackEvent | undefined;

    for (const ev of events) {
      playCount += 1;
      if (ev.completed) completedCount += 1;
      totalPlayedSeconds += Math.max(0, ev.durationPlayedSeconds || 0);

      const stamp = ev.endedAt ?? ev.startedAt;
      const parsedMs = Date.parse(stamp);
      if (Number.isFinite(parsedMs) && parsedMs >= latestMs) {
        latestMs = parsedMs;
        latestIso = stamp;
        latestEvent = ev;
      }
    }

    const isNeverPlayed = latestMs < 0;
    const daysSinceLastPlay =
      latestMs >= 0 ? Math.max(0, Math.floor((nowMs - latestMs) / MS_PER_DAY)) : undefined;

    const isDusty =
      isNeverPlayed ||
      (daysSinceLastPlay !== undefined && daysSinceLastPlay >= dustyThresholdDays);

    statsMap.set(album.id, {
      albumId: album.id,
      playCount,
      completedCount,
      totalPlayedSeconds,
      lastPlayedAt: latestIso,
      daysSinceLastPlay,
      isNeverPlayed,
      isDusty,
      // Only offer resume bookmark when last session wasn't completed
      resumeTrackIndex:
        latestEvent && !latestEvent.completed
          ? latestEvent.lastTrackIndex
          : undefined,
      resumeTimeSeconds:
        latestEvent && !latestEvent.completed
          ? latestEvent.lastTrackTimeSeconds
          : undefined,
    });
  }

  return statsMap;
}

export function filterAlbums(
  albums: AlbumRecord[],
  criteria: TagFilterCriteria,
  statsMap?: Map<string, AlbumPlaybackStats>,
): AlbumRecord[] {
  const search = (criteria.searchText ?? "").trim().toLowerCase();
  const includeAll = (criteria.includeAll ?? []).map(normalizeTag).filter(Boolean);
  const includeAny = (criteria.includeAny ?? []).map(normalizeTag).filter(Boolean);
  const exclude = (criteria.exclude ?? []).map(normalizeTag).filter(Boolean);

  return albums.filter((album) => {
    const tagSet = new Set(album.tags.map(normalizeTag));

    for (const tag of includeAll) {
      if (!tagSet.has(tag)) return false;
    }

    if (includeAny.length > 0) {
      const hasAny = includeAny.some((tag) => tagSet.has(tag));
      if (!hasAny) return false;
    }

    for (const tag of exclude) {
      if (tagSet.has(tag)) return false;
    }

    if (criteria.onlyErrors && album.linkStatus !== "error") {
      return false;
    }

    if (
      criteria.onlyUnlinked &&
      album.linkStatus !== "unlinked" &&
      Boolean(album.youtubePlaylistId || album.youtubeVideoId)
    ) {
      return false;
    }

    if (criteria.onlyDusty || criteria.onlyNeverPlayed) {
      const stats = statsMap?.get(album.id);
      if (criteria.onlyNeverPlayed && !(stats?.isNeverPlayed ?? true)) {
        return false;
      }
      if (criteria.onlyDusty && !(stats?.isDusty ?? true)) {
        return false;
      }
    }

    if (search) {
      const haystack = [
        album.title,
        album.artist,
        album.notes ?? "",
        album.year ? String(album.year) : "",
        album.youtubePlaylistId ?? "",
        album.youtubeVideoId ?? "",
        album.tags.join(" "),
      ]
        .join(" ")
        .toLowerCase();
      if (!haystack.includes(search)) return false;
    }

    return true;
  });
}

export function collectTagFacets(
  albums: AlbumRecord[],
  playlists: GenrePlaylist[] = [],
): TagFacet[] {
  const counts = new Map<string, number>();

  for (const album of albums) {
    for (const rawTag of album.tags) {
      const tag = normalizeTag(rawTag);
      if (!tag) continue;
      counts.set(tag, (counts.get(tag) ?? 0) + 1);
    }
  }

  for (const playlist of playlists) {
    for (const rawTag of playlist.tags) {
      const tag = normalizeTag(rawTag);
      if (!tag) continue;
      if (!counts.has(tag)) counts.set(tag, 0);
    }
  }

  return Array.from(counts.entries())
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
}

export interface PlaylistDeletionImpact {
  exclusiveAlbums: AlbumRecord[];
  sharedAlbums: AlbumRecord[];
}

/** Collects album IDs referenced by any active playlist, optionally excluding one playlist. */
export function getAlbumsInAnyPlaylistIds(
  playlists: GenrePlaylist[],
  excludePlaylistId?: string,
): Set<string> {
  const included = new Set<string>();
  for (const pl of playlists) {
    if (excludePlaylistId && pl.id === excludePlaylistId) continue;
    for (const albumId of pl.albumIds) {
      included.add(albumId);
    }
  }
  return included;
}

/** Returns catalog albums that are not included in any active playlist. */
export function getOrphanedAlbums(
  albums: AlbumRecord[],
  playlists: GenrePlaylist[],
): AlbumRecord[] {
  const includedIds = getAlbumsInAnyPlaylistIds(playlists);
  return albums.filter((album) => !includedIds.has(album.id));
}

/** Partitions a playlist's albums into exclusive (would be orphaned) vs shared across other playlists. */
export function getPlaylistDeletionImpact(
  targetPlaylist: GenrePlaylist,
  playlists: GenrePlaylist[],
  albums: AlbumRecord[],
): PlaylistDeletionImpact {
  const otherPlaylistIds = getAlbumsInAnyPlaylistIds(playlists, targetPlaylist.id);
  const albumMap = new Map(albums.map((album) => [album.id, album]));
  const seen = new Set<string>();
  const exclusiveAlbums: AlbumRecord[] = [];
  const sharedAlbums: AlbumRecord[] = [];

  for (const albumId of targetPlaylist.albumIds) {
    if (seen.has(albumId)) continue;
    seen.add(albumId);
    const album = albumMap.get(albumId);
    if (!album) continue;
    if (otherPlaylistIds.has(albumId)) {
      sharedAlbums.push(album);
    } else {
      exclusiveAlbums.push(album);
    }
  }

  return { exclusiveAlbums, sharedAlbums };
}
