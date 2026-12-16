import {
  AlbumKind,
  AlbumRecord,
  GenrePlaylist,
  PlaybackEvent,
  PlaylistArcRole,
  RotationMode,
  RotationTier,
  SeasonSlot,
  TempoPace,
  TimeSlot,
  isAlbumPlayable,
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
        album.label ?? "",
        album.origin ?? "",
        album.producers?.join(" ") ?? "",
        album.influences?.join(" ") ?? "",
        album.moods?.join(" ") ?? "",
        album.textures?.join(" ") ?? "",
        album.themes?.join(" ") ?? "",
        album.pace ?? "",
        album.vocalStyle ?? "",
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

export type PlaylistPlayableStatus =
  | "all"
  | "has-playable"
  | "needs-urls"
  | "empty";

export interface PlaylistFilterCriteria {
  searchText: string;
  timeSlots: TimeSlot[];
  seasons: SeasonSlot[];
  rotationModes: RotationMode[];
  tags: string[];
  tagMatchMode: "all" | "any";
  playableStatus: PlaylistPlayableStatus;
}

export const EMPTY_PLAYLIST_FILTER: PlaylistFilterCriteria = {
  searchText: "",
  timeSlots: [],
  seasons: [],
  rotationModes: [],
  tags: [],
  tagMatchMode: "all",
  playableStatus: "all",
};

export function countActivePlaylistFilters(
  criteria: Partial<PlaylistFilterCriteria>,
): number {
  return (
    (criteria.searchText?.trim() ? 1 : 0) +
    (criteria.timeSlots?.length ?? 0) +
    (criteria.seasons?.length ?? 0) +
    (criteria.rotationModes?.length ?? 0) +
    (criteria.tags?.length ?? 0) +
    (criteria.playableStatus && criteria.playableStatus !== "all" ? 1 : 0)
  );
}

export function collectPlaylistTagFacets(
  playlists: GenrePlaylist[],
): TagFacet[] {
  const counts = new Map<string, number>();
  for (const pl of playlists) {
    const seenInPlaylist = new Set<string>();
    for (const rawTag of pl.tags) {
      const tag = normalizeTag(rawTag);
      if (!tag || seenInPlaylist.has(tag)) continue;
      seenInPlaylist.add(tag);
      counts.set(tag, (counts.get(tag) ?? 0) + 1);
    }
  }
  return Array.from(counts.entries())
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
}

export function filterPlaylists(
  playlists: GenrePlaylist[],
  albums: AlbumRecord[],
  criteria: Partial<PlaylistFilterCriteria>,
): GenrePlaylist[] {
  const albumMap = new Map(albums.map((a) => [a.id, a]));
  const search = (criteria.searchText ?? "").trim().toLowerCase();
  const timeSlots = new Set(criteria.timeSlots ?? []);
  const seasons = new Set(criteria.seasons ?? []);
  const rotationModes = new Set(criteria.rotationModes ?? []);
  const tags = (criteria.tags ?? []).map(normalizeTag).filter(Boolean);
  const tagMatchMode = criteria.tagMatchMode ?? "all";
  const playableStatus = criteria.playableStatus ?? "all";

  return playlists.filter((pl) => {
    if (timeSlots.size > 0 && (!pl.timeSlot || !timeSlots.has(pl.timeSlot))) {
      return false;
    }

    if (seasons.size > 0 && (!pl.season || !seasons.has(pl.season))) {
      return false;
    }

    if (rotationModes.size > 0 && !rotationModes.has(pl.rotationMode)) {
      return false;
    }

    if (tags.length > 0) {
      const plTags = new Set(pl.tags.map(normalizeTag));
      const matched =
        tagMatchMode === "any"
          ? tags.some((t) => plTags.has(t))
          : tags.every((t) => plTags.has(t));
      if (!matched) return false;
    }

    if (playableStatus !== "all") {
      if (playableStatus === "empty" && pl.albumIds.length !== 0) {
        return false;
      }
      if (playableStatus === "has-playable") {
        const hasPlayable = pl.albumIds.some((id) => {
          const alb = albumMap.get(id);
          return alb ? isAlbumPlayable(alb) : false;
        });
        if (!hasPlayable) return false;
      }
      if (playableStatus === "needs-urls") {
        const hasUnlinked = pl.albumIds.some((id) => {
          const alb = albumMap.get(id);
          return alb ? !isAlbumPlayable(alb) : false;
        });
        if (!hasUnlinked) return false;
      }
    }

    if (search) {
      const haystack = [
        pl.name,
        pl.description,
        pl.tags.join(" "),
        pl.timeSlot ?? "",
        pl.season ?? "",
      ]
        .join(" ")
        .toLowerCase();
      if (!haystack.includes(search)) return false;
    }

    return true;
  });
}

export type PlaylistAlbumPlayability =
  | "all"
  | "playable"
  | "unlinked"
  | "idle"
  | "never-played";

export interface PlaylistAlbumFilterCriteria {
  searchText: string;
  sections: string[];
  tags: string[];
  tagMatchMode: "all" | "any";
  tiers: RotationTier[];
  arcRoles: PlaylistArcRole[];
  paces: TempoPace[];
  kinds: AlbumKind[];
  playability: PlaylistAlbumPlayability;
}

export const EMPTY_PLAYLIST_ALBUM_FILTER: PlaylistAlbumFilterCriteria = {
  searchText: "",
  sections: [],
  tags: [],
  tagMatchMode: "all",
  tiers: [],
  arcRoles: [],
  paces: [],
  kinds: [],
  playability: "all",
};

export interface PlaylistSectionFacet {
  section: string;
  count: number;
}

export function toggleFilterValue<T>(list: readonly T[], item: T): T[] {
  return list.includes(item)
    ? list.filter((x) => x !== item)
    : [...list, item];
}

export function countActivePlaylistAlbumFilters(
  criteria: Partial<PlaylistAlbumFilterCriteria>,
): number {
  return (
    (criteria.searchText?.trim() ? 1 : 0) +
    (criteria.sections?.length ?? 0) +
    (criteria.tags?.length ?? 0) +
    (criteria.tiers?.length ?? 0) +
    (criteria.arcRoles?.length ?? 0) +
    (criteria.paces?.length ?? 0) +
    (criteria.kinds?.length ?? 0) +
    (criteria.playability && criteria.playability !== "all" ? 1 : 0)
  );
}

/** Collects playlist subsections in order of appearance along with album counts. */
export function collectPlaylistSectionFacets(
  playlist: GenrePlaylist,
  albums: AlbumRecord[],
): PlaylistSectionFacet[] {
  const sectionsMap = playlist.albumSections;
  if (!sectionsMap) return [];
  const validIds = new Set(albums.map((a) => a.id));
  const counts = new Map<string, number>();

  for (const albumId of playlist.albumIds) {
    if (!validIds.has(albumId)) continue;
    for (const rawSection of sectionsMap[albumId] ?? []) {
      const sec = rawSection.trim();
      if (!sec) continue;
      counts.set(sec, (counts.get(sec) ?? 0) + 1);
    }
  }

  return Array.from(counts.entries()).map(([section, count]) => ({
    section,
    count,
  }));
}

export function filterPlaylistAlbums(
  playlist: GenrePlaylist,
  playlistAlbums: AlbumRecord[],
  criteria: Partial<PlaylistAlbumFilterCriteria>,
  statsMap?: Map<string, AlbumPlaybackStats>,
): AlbumRecord[] {
  const search = (criteria.searchText ?? "").trim().toLowerCase();
  const sections = new Set(criteria.sections ?? []);
  const tags = (criteria.tags ?? []).map(normalizeTag).filter(Boolean);
  const tagMatchMode = criteria.tagMatchMode ?? "all";
  const tiers = new Set(criteria.tiers ?? []);
  const arcRoles = new Set(criteria.arcRoles ?? []);
  const paces = new Set(criteria.paces ?? []);
  const kinds = new Set(criteria.kinds ?? []);
  const playability = criteria.playability ?? "all";

  return playlistAlbums.filter((album) => {
    const albumSections = playlist.albumSections?.[album.id] ?? [];
    if (
      sections.size > 0 &&
      !albumSections.some((sec) => sections.has(sec))
    ) {
      return false;
    }

    if (tags.length > 0) {
      const albumTags = new Set([
        ...album.tags.map(normalizeTag),
        ...(album.moods ?? []).map(normalizeTag),
        ...(album.textures ?? []).map(normalizeTag),
        ...(album.themes ?? []).map(normalizeTag),
      ]);
      const matched =
        tagMatchMode === "any"
          ? tags.some((t) => albumTags.has(t))
          : tags.every((t) => albumTags.has(t));
      if (!matched) return false;
    }

    if (tiers.size > 0) {
      const tier = playlist.albumTiers?.[album.id] ?? "medium";
      if (!tiers.has(tier)) return false;
    }

    if (arcRoles.size > 0) {
      const role = playlist.albumRoles?.[album.id];
      if (!role || !arcRoles.has(role)) return false;
    }

    if (paces.size > 0) {
      if (!album.pace || !paces.has(album.pace)) return false;
    }

    if (kinds.size > 0) {
      const kind: AlbumKind = album.kind ?? "album";
      if (!kinds.has(kind)) return false;
    }

    if (playability !== "all") {
      const playable = isAlbumPlayable(album);
      if (playability === "playable" && !playable) return false;
      if (playability === "unlinked" && playable) return false;
      if (playability === "idle" && !(statsMap?.get(album.id)?.isDusty ?? true)) {
        return false;
      }
      if (
        playability === "never-played" &&
        !(statsMap?.get(album.id)?.isNeverPlayed ?? true)
      ) {
        return false;
      }
    }

    if (search) {
      const albumAxes = playlist.albumAxes?.[album.id] ?? [];
      const arcRole = playlist.albumRoles?.[album.id] ?? "";
      const haystack = [
        album.title,
        album.artist,
        album.notes ?? "",
        album.label ?? "",
        album.origin ?? "",
        album.producers?.join(" ") ?? "",
        album.influences?.join(" ") ?? "",
        album.moods?.join(" ") ?? "",
        album.textures?.join(" ") ?? "",
        album.themes?.join(" ") ?? "",
        album.pace ?? "",
        album.vocalStyle ?? "",
        arcRole,
        albumAxes.join(" "),
        album.year ? String(album.year) : "",
        album.tags.join(" "),
        albumSections.join(" "),
      ]
        .join(" ")
        .toLowerCase();
      if (!haystack.includes(search)) return false;
    }

    return true;
  });
}
