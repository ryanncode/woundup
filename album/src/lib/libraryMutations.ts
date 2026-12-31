import type { ShuffleCycleStateMap } from "../db/indexedDb";
import {
  normalizeStringList,
  type AlbumRecord,
  type GenrePlaylist,
  type PlaybackEvent,
  type PlaylistArcRole,
  type RotationTier,
} from "../types/schema";

/**
 * Normalizes an (artist, title) pair for conservative pending-album upgrade
 * matching during YAML/JSON imports. Returns null if either part is missing
 * or artist is the placeholder "Unknown Artist".
 */
export function normalizeArtistTitleKey(
  artist: string | undefined,
  title: string | undefined,
): string | null {
  const norm = (val: string | undefined) =>
    (val ?? "")
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .trim();

  const cleanArtist = norm(artist);
  const cleanTitle = norm(title);
  if (!cleanArtist || !cleanTitle || cleanArtist === "unknown artist") {
    return null;
  }
  return `${cleanArtist}::${cleanTitle}`;
}

/**
 * Removes all references to `removedIds` from a playlist, including all
 * parallel per-album maps (`albumTiers`, `albumSections`, `albumRoles`,
 * `albumAxes`) and `cursorAlbumId`.
 */
export function prunePlaylistAlbumRefs(
  playlist: GenrePlaylist,
  removedIds: ReadonlySet<string>,
  now = new Date().toISOString(),
): { playlist: GenrePlaylist; changed: boolean } {
  if (removedIds.size === 0) {
    return { playlist, changed: false };
  }

  let changed = false;

  const nextAlbumIds = playlist.albumIds.filter((id) => {
    if (removedIds.has(id)) {
      changed = true;
      return false;
    }
    return true;
  });

  const pruneMap = <T,>(
    map: Record<string, T> | undefined,
  ): Record<string, T> | undefined => {
    if (!map) return undefined;
    let mapChanged = false;
    const copy: Record<string, T> = {};
    for (const [k, v] of Object.entries(map)) {
      if (removedIds.has(k)) {
        mapChanged = true;
      } else {
        copy[k] = v;
      }
    }
    if (!mapChanged) return map;
    changed = true;
    return Object.keys(copy).length > 0 ? copy : undefined;
  };

  const nextTiers = pruneMap(playlist.albumTiers);
  const nextSections = pruneMap(playlist.albumSections);
  const nextRoles = pruneMap(playlist.albumRoles);
  const nextAxes = pruneMap(playlist.albumAxes);

  let nextCursor = playlist.cursorAlbumId;
  if (nextCursor && removedIds.has(nextCursor)) {
    nextCursor = undefined;
    changed = true;
  }

  if (!changed) {
    return { playlist, changed: false };
  }

  return {
    changed: true,
    playlist: {
      ...playlist,
      albumIds: nextAlbumIds,
      albumTiers: nextTiers,
      albumSections: nextSections,
      albumRoles: nextRoles,
      albumAxes: nextAxes,
      cursorAlbumId: nextCursor,
      updatedAt: now,
    },
  };
}

/**
 * Removes `removedIds` from shuffle cycle tracking (either for one playlist or
 * across all playlists when `playlistId` is omitted).
 */
export function pruneShuffleCycles(
  cycles: ShuffleCycleStateMap,
  removedIds: ReadonlySet<string>,
  playlistId?: string,
): { shuffleCycles: ShuffleCycleStateMap; changed: boolean } {
  if (removedIds.size === 0) {
    return { shuffleCycles: cycles, changed: false };
  }

  let changed = false;
  const next: ShuffleCycleStateMap = { ...cycles };
  const targetKeys =
    playlistId !== undefined
      ? playlistId in cycles
        ? [playlistId]
        : []
      : Object.keys(cycles);

  for (const key of targetKeys) {
    const ids = cycles[key];
    if (!ids) continue;
    const filtered = ids.filter((id) => !removedIds.has(id));
    if (filtered.length !== ids.length) {
      changed = true;
      if (filtered.length > 0) {
        next[key] = filtered;
      } else {
        delete next[key];
      }
    }
  }

  return {
    shuffleCycles: changed ? next : cycles,
    changed,
  };
}

/**
 * Remaps `oldId` -> `newId` across every album-keyed field on a playlist
 * (`albumIds`, `albumTiers`, `albumSections`, `albumRoles`, `albumAxes`, and
 * `cursorAlbumId`), preserving order and deduplicating safely.
 */
export function remapPlaylistAlbumId(
  playlist: GenrePlaylist,
  oldId: string,
  newId: string,
  now = new Date().toISOString(),
): { playlist: GenrePlaylist; changed: boolean } {
  if (oldId === newId) {
    return { playlist, changed: false };
  }

  const hasInIds = playlist.albumIds.includes(oldId);
  const hasInTiers = Boolean(playlist.albumTiers && oldId in playlist.albumTiers);
  const hasInSections = Boolean(
    playlist.albumSections && oldId in playlist.albumSections,
  );
  const hasInRoles = Boolean(playlist.albumRoles && oldId in playlist.albumRoles);
  const hasInAxes = Boolean(playlist.albumAxes && oldId in playlist.albumAxes);
  const hasInCursor = playlist.cursorAlbumId === oldId;

  if (
    !hasInIds &&
    !hasInTiers &&
    !hasInSections &&
    !hasInRoles &&
    !hasInAxes &&
    !hasInCursor
  ) {
    return { playlist, changed: false };
  }

  let remappedIds = playlist.albumIds;
  if (hasInIds) {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const id of playlist.albumIds) {
      const mapped = id === oldId ? newId : id;
      if (!seen.has(mapped)) {
        seen.add(mapped);
        out.push(mapped);
      }
    }
    remappedIds = out;
  }

  let nextTiers: Record<string, RotationTier> | undefined = playlist.albumTiers;
  if (hasInTiers && playlist.albumTiers) {
    const copy = { ...playlist.albumTiers };
    const oldTier = copy[oldId];
    delete copy[oldId];
    copy[newId] = copy[newId] ?? oldTier;
    nextTiers = Object.keys(copy).length > 0 ? copy : undefined;
  }

  let nextSections: Record<string, string[]> | undefined =
    playlist.albumSections;
  if (hasInSections && playlist.albumSections) {
    const copy = { ...playlist.albumSections };
    const oldSecs = copy[oldId];
    delete copy[oldId];
    copy[newId] = Array.from(new Set([...(copy[newId] ?? []), ...oldSecs]));
    nextSections = Object.keys(copy).length > 0 ? copy : undefined;
  }

  let nextRoles: Record<string, PlaylistArcRole> | undefined =
    playlist.albumRoles;
  if (hasInRoles && playlist.albumRoles) {
    const copy = { ...playlist.albumRoles };
    const oldRole = copy[oldId];
    delete copy[oldId];
    copy[newId] = copy[newId] ?? oldRole;
    nextRoles = Object.keys(copy).length > 0 ? copy : undefined;
  }

  let nextAxes: Record<string, string[]> | undefined = playlist.albumAxes;
  if (hasInAxes && playlist.albumAxes) {
    const copy = { ...playlist.albumAxes };
    const oldAxes = copy[oldId];
    delete copy[oldId];
    const mergedAxes = normalizeStringList([...(copy[newId] ?? []), ...oldAxes]);
    if (mergedAxes && mergedAxes.length > 0) {
      copy[newId] = mergedAxes;
    }
    nextAxes = Object.keys(copy).length > 0 ? copy : undefined;
  }

  return {
    changed: true,
    playlist: {
      ...playlist,
      albumIds: remappedIds,
      albumTiers: nextTiers,
      albumSections: nextSections,
      albumRoles: nextRoles,
      albumAxes: nextAxes,
      cursorAlbumId: hasInCursor ? newId : playlist.cursorAlbumId,
      updatedAt: now,
    },
  };
}

/**
 * Remaps `oldId` -> `newId` across all shuffle cycle entries, deduplicating
 * per playlist.
 */
export function remapShuffleCyclesAlbumId(
  cycles: ShuffleCycleStateMap,
  oldId: string,
  newId: string,
): { shuffleCycles: ShuffleCycleStateMap; changed: boolean } {
  if (oldId === newId) {
    return { shuffleCycles: cycles, changed: false };
  }

  let changed = false;
  const next: ShuffleCycleStateMap = { ...cycles };
  for (const [plId, ids] of Object.entries(cycles)) {
    if (!ids.includes(oldId)) continue;
    changed = true;
    next[plId] = Array.from(
      new Set(ids.map((id) => (id === oldId ? newId : id))),
    );
  }
  return {
    shuffleCycles: changed ? next : cycles,
    changed,
  };
}

/**
 * Remaps `oldId` -> `newId` on playback history events.
 */
export function remapHistoryAlbumId(
  history: PlaybackEvent[],
  oldId: string,
  newId: string,
): {
  history: PlaybackEvent[];
  touchedHistory: PlaybackEvent[];
  changed: boolean;
} {
  if (oldId === newId) {
    return { history, touchedHistory: [], changed: false };
  }

  const touchedHistory: PlaybackEvent[] = [];
  const nextHistory = history.map((ev) => {
    if (ev.albumId !== oldId) return ev;
    const updated = { ...ev, albumId: newId };
    touchedHistory.push(updated);
    return updated;
  });

  return {
    history: touchedHistory.length > 0 ? nextHistory : history,
    touchedHistory,
    changed: touchedHistory.length > 0,
  };
}

/**
 * Applies a batch of ID remaps (`oldId -> newId`) to a list of IDs while
 * preserving order and deduplicating.
 */
export function remapIdList(
  ids: string[],
  remapMap: ReadonlyMap<string, string>,
): { ids: string[]; changed: boolean } {
  if (remapMap.size === 0) return { ids, changed: false };
  let changed = false;
  const seen = new Set<string>();
  const out: string[] = [];
  for (const id of ids) {
    const mapped = remapMap.get(id) ?? id;
    if (mapped !== id) changed = true;
    if (!seen.has(mapped)) {
      seen.add(mapped);
      out.push(mapped);
    }
  }
  return { ids: changed ? out : ids, changed };
}

/**
 * Atomically remaps an album ID across albums, playlists, playback history,
 * shuffle cycles, and active playback queue/session state.
 */
export function remapAlbumIdAcrossLibrary<
  TSession extends { blockAlbumIds: string[]; poolAlbumIds: string[] },
>(
  input: {
    albums: AlbumRecord[];
    playlists: GenrePlaylist[];
    history: PlaybackEvent[];
    shuffleCycles: ShuffleCycleStateMap;
    rotationQueue: string[];
    currentAlbumId: string | null;
    sessionBlock: TSession | null;
  },
  oldId: string,
  newId: string,
  mergedAlbum: AlbumRecord,
  now = new Date().toISOString(),
): {
  albums: AlbumRecord[];
  playlists: GenrePlaylist[];
  touchedPlaylists: GenrePlaylist[];
  history: PlaybackEvent[];
  touchedHistory: PlaybackEvent[];
  shuffleCycles: ShuffleCycleStateMap;
  cyclesChanged: boolean;
  rotationQueue: string[];
  currentAlbumId: string | null;
  sessionBlock: TSession | null;
} {
  const existingTarget =
    newId !== oldId ? input.albums.find((a) => a.id === newId) : undefined;

  const albums =
    newId === oldId
      ? input.albums.map((a) => (a.id === oldId ? mergedAlbum : a))
      : existingTarget
        ? input.albums
            .filter((a) => a.id !== oldId)
            .map((a) => (a.id === newId ? mergedAlbum : a))
        : input.albums.map((a) => (a.id === oldId ? mergedAlbum : a));

  const touchedPlaylists: GenrePlaylist[] = [];
  const playlists = input.playlists.map((pl) => {
    const res = remapPlaylistAlbumId(pl, oldId, newId, now);
    if (res.changed) touchedPlaylists.push(res.playlist);
    return res.playlist;
  });

  const historyRes = remapHistoryAlbumId(input.history, oldId, newId);
  const cyclesRes = remapShuffleCyclesAlbumId(
    input.shuffleCycles,
    oldId,
    newId,
  );
  const remapMap = new Map([[oldId, newId]]);
  const queueRes = remapIdList(input.rotationQueue, remapMap);

  let sessionBlock = input.sessionBlock;
  if (sessionBlock) {
    const blockRes = remapIdList(sessionBlock.blockAlbumIds, remapMap);
    const poolRes = remapIdList(sessionBlock.poolAlbumIds, remapMap);
    if (blockRes.changed || poolRes.changed) {
      sessionBlock = {
        ...sessionBlock,
        blockAlbumIds: blockRes.ids,
        poolAlbumIds: poolRes.ids,
      };
    }
  }

  return {
    albums,
    playlists,
    touchedPlaylists,
    history: historyRes.history,
    touchedHistory: historyRes.touchedHistory,
    shuffleCycles: cyclesRes.shuffleCycles,
    cyclesChanged: cyclesRes.changed,
    rotationQueue: queueRes.ids,
    currentAlbumId:
      input.currentAlbumId === oldId ? newId : input.currentAlbumId,
    sessionBlock,
  };
}
