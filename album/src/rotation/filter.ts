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

/** Minimum played duration (seconds) for an incomplete session to count toward cooldown & freshness. */
export const MIN_SUBSTANTIVE_PLAY_SECONDS = 5 * 60;

/** Returns true when a playback event is completed or long enough to count as a real listen. */
export function isSubstantivePlaybackEvent(event: PlaybackEvent): boolean {
  if (event.completed) return true;
  return (event.durationPlayedSeconds || 0) >= MIN_SUBSTANTIVE_PLAY_SECONDS;
}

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
    let latestSubstantiveMs = -1;
    let latestSubstantiveIso: string | undefined;
    let latestAnyMs = -1;
    let latestAnyEvent: PlaybackEvent | undefined;

    for (const ev of events) {
      totalPlayedSeconds += Math.max(0, ev.durationPlayedSeconds || 0);
      if (ev.completed) completedCount += 1;

      const stamp = ev.endedAt ?? ev.startedAt;
      const parsedMs = Date.parse(stamp);

      if (Number.isFinite(parsedMs) && parsedMs >= latestAnyMs) {
        latestAnyMs = parsedMs;
        latestAnyEvent = ev;
      }

      if (isSubstantivePlaybackEvent(ev)) {
        playCount += 1;
        if (Number.isFinite(parsedMs) && parsedMs >= latestSubstantiveMs) {
          latestSubstantiveMs = parsedMs;
          latestSubstantiveIso = stamp;
        }
      }
    }

    const isNeverPlayed = latestSubstantiveMs < 0;
    const daysSinceLastPlay =
      latestSubstantiveMs >= 0
        ? Math.max(0, Math.floor((nowMs - latestSubstantiveMs) / MS_PER_DAY))
        : undefined;

    const isDusty =
      isNeverPlayed ||
      (daysSinceLastPlay !== undefined && daysSinceLastPlay >= dustyThresholdDays);

    statsMap.set(album.id, {
      albumId: album.id,
      playCount,
      completedCount,
      totalPlayedSeconds,
      lastPlayedAt: latestSubstantiveIso,
      daysSinceLastPlay,
      isNeverPlayed,
      isDusty,
      // Only offer resume bookmark when last session wasn't completed
      resumeTrackIndex:
        latestAnyEvent && !latestAnyEvent.completed
          ? latestAnyEvent.lastTrackIndex
          : undefined,
      resumeTimeSeconds:
        latestAnyEvent && !latestAnyEvent.completed
          ? latestAnyEvent.lastTrackTimeSeconds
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
  hidePlayedWithinDays?: number | null;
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
  hidePlayedWithinDays: null,
};

export const BACK_CATALOGUE_SECTION = "__back_catalogue__";
export const BACK_CATALOGUE_LABEL = "Back Catalogue";

export interface PlaylistSectionFacet {
  section: string;
  count: number;
}

export interface PlaylistSectionGroup {
  key: string;
  label: string;
  isBackCatalogue: boolean;
  albums: AlbumRecord[];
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
    (criteria.playability && criteria.playability !== "all" ? 1 : 0) +
    (criteria.hidePlayedWithinDays && criteria.hidePlayedWithinDays > 0 ? 1 : 0)
  );
}

/**
 * Returns the playlist's ordered sub section names.
 * Explicit `playlist.sectionOrder` comes first (preserving empty user-created sections),
 * followed by any additional section names found on playlist albums in appearance order.
 */
export function getOrderedPlaylistSections(
  playlist: GenrePlaylist,
  albums?: AlbumRecord[],
): string[] {
  const seen = new Set<string>();
  const ordered: string[] = [];

  for (const raw of playlist.sectionOrder ?? []) {
    const sec = raw.trim();
    if (sec && !seen.has(sec)) {
      seen.add(sec);
      ordered.push(sec);
    }
  }

  const sectionsMap = playlist.albumSections;
  if (sectionsMap) {
    const validIds = albums ? new Set(albums.map((a) => a.id)) : null;
    for (const albumId of playlist.albumIds) {
      if (validIds && !validIds.has(albumId)) continue;
      for (const raw of sectionsMap[albumId] ?? []) {
        const sec = raw.trim();
        if (sec && !seen.has(sec)) {
          seen.add(sec);
          ordered.push(sec);
        }
      }
    }
  }

  return ordered;
}

/** Returns an album's primary section name for divider grouping, or null for Back Catalogue. */
export function getAlbumPrimarySection(
  albumId: string,
  playlist: GenrePlaylist,
  orderedSections: readonly string[],
): string | null {
  const rawAssigned = playlist.albumSections?.[albumId] ?? [];
  if (rawAssigned.length === 0) return null;
  const assignedSet = new Set(
    rawAssigned.map((s) => s.trim()).filter(Boolean),
  );
  for (const sec of orderedSections) {
    if (assignedSet.has(sec)) return sec;
  }
  return null;
}

/** Reorders album IDs stably by sectionOrder with Back Catalogue pinned at the end. */
export function reorderPlaylistBySectionOrder(
  albumIds: readonly string[],
  playlist: GenrePlaylist,
  nextSectionOrder: readonly string[],
): string[] {
  const buckets = new Map<string, string[]>();
  for (const sec of nextSectionOrder) {
    buckets.set(sec, []);
  }
  const backCatalogue: string[] = [];

  for (const albumId of albumIds) {
    const primary = getAlbumPrimarySection(albumId, playlist, nextSectionOrder);
    if (primary && buckets.has(primary)) {
      buckets.get(primary)!.push(albumId);
    } else {
      backCatalogue.push(albumId);
    }
  }

  const ordered: string[] = [];
  for (const sec of nextSectionOrder) {
    ordered.push(...(buckets.get(sec) ?? []));
  }
  ordered.push(...backCatalogue);
  return ordered;
}

/** Groups albums into ordered sub section dividers with Back Catalogue appended at the end. */
export function groupPlaylistAlbumsBySection(
  playlist: GenrePlaylist,
  albumsToGroup: AlbumRecord[],
  options?: { includeEmptySections?: boolean; allPlaylistAlbums?: AlbumRecord[] },
): {
  groups: PlaylistSectionGroup[];
  orderedSections: string[];
  backCatalogueCount: number;
} {
  const orderedSections = getOrderedPlaylistSections(
    playlist,
    options?.allPlaylistAlbums ?? albumsToGroup,
  );
  const buckets = new Map<string, AlbumRecord[]>();
  for (const sec of orderedSections) {
    buckets.set(sec, []);
  }
  const backCatalogue: AlbumRecord[] = [];

  for (const album of albumsToGroup) {
    const primary = getAlbumPrimarySection(album.id, playlist, orderedSections);
    if (primary && buckets.has(primary)) {
      buckets.get(primary)!.push(album);
    } else {
      backCatalogue.push(album);
    }
  }

  const includeEmpty = options?.includeEmptySections ?? false;
  const groups: PlaylistSectionGroup[] = [];
  for (const sec of orderedSections) {
    const list = buckets.get(sec) ?? [];
    if (list.length > 0 || includeEmpty) {
      groups.push({
        key: sec,
        label: sec,
        isBackCatalogue: false,
        albums: list,
      });
    }
  }

  if (backCatalogue.length > 0) {
    groups.push({
      key: BACK_CATALOGUE_SECTION,
      label: BACK_CATALOGUE_LABEL,
      isBackCatalogue: true,
      albums: backCatalogue,
    });
  }

  return {
    groups,
    orderedSections,
    backCatalogueCount: backCatalogue.length,
  };
}

/** Collects playlist subsections in display order along with album counts. */
export function collectPlaylistSectionFacets(
  playlist: GenrePlaylist,
  albums: AlbumRecord[],
): PlaylistSectionFacet[] {
  const orderedSections = getOrderedPlaylistSections(playlist, albums);
  const counts = new Map<string, number>();
  for (const sec of orderedSections) {
    counts.set(sec, 0);
  }

  const sectionsMap = playlist.albumSections;
  if (sectionsMap) {
    const validIds = new Set(albums.map((a) => a.id));
    for (const albumId of playlist.albumIds) {
      if (!validIds.has(albumId)) continue;
      for (const rawSection of sectionsMap[albumId] ?? []) {
        const sec = rawSection.trim();
        if (!sec || !counts.has(sec)) continue;
        counts.set(sec, (counts.get(sec) ?? 0) + 1);
      }
    }
  }

  return orderedSections.map((section) => ({
    section,
    count: counts.get(section) ?? 0,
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
  const orderedSections =
    sections.size > 0
      ? getOrderedPlaylistSections(playlist, playlistAlbums)
      : [];
  const tags = (criteria.tags ?? []).map(normalizeTag).filter(Boolean);
  const tagMatchMode = criteria.tagMatchMode ?? "all";
  const tiers = new Set(criteria.tiers ?? []);
  const arcRoles = new Set(criteria.arcRoles ?? []);
  const paces = new Set(criteria.paces ?? []);
  const kinds = new Set(criteria.kinds ?? []);
  const playability = criteria.playability ?? "all";

  return playlistAlbums.filter((album) => {
    const albumSections = playlist.albumSections?.[album.id] ?? [];
    if (sections.size > 0) {
      const wantsBackCatalogue = sections.has(BACK_CATALOGUE_SECTION);
      const isBackCatalogue =
        getAlbumPrimarySection(album.id, playlist, orderedSections) === null;
      const matchesNamedSection = albumSections.some((sec) => sections.has(sec));
      if (!matchesNamedSection && !(wantsBackCatalogue && isBackCatalogue)) {
        return false;
      }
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

    if (
      criteria.hidePlayedWithinDays &&
      criteria.hidePlayedWithinDays > 0 &&
      statsMap
    ) {
      const days = statsMap.get(album.id)?.daysSinceLastPlay;
      if (days !== undefined && days < criteria.hidePlayedWithinDays) {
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
