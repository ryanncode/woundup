import { buildDefaultLibrary } from "../data/defaultLibrary";
import {
  deleteAlbumRecords,
  deletePlaylistRecord,
  markDefaultsSeeded,
  putAlbum,
  putPlaybackEvent,
  putPlaylist,
  replaceLibraryCollections,
  savePlaylistOrderToDb,
  saveShuffleCyclesToDb,
  type ShuffleCycleStateMap,
} from "../db/indexedDb";
import {
  prunePlaylistAlbumRefs,
  pruneShuffleCycles,
  remapAlbumIdAcrossLibrary,
} from "../lib/libraryMutations";
import { applyPlaylistOrder } from "../rotation/dragReorder";
import {
  getOrderedPlaylistSections,
  getOrphanedAlbums,
  getPlaylistDeletionImpact,
  reorderPlaylistBySectionOrder,
} from "../rotation/filter";
import {
  moveAlbumInList,
  moveAlbumToEdge,
  reorderPlaylistAlbums,
} from "../rotation/scheduler";
import { parseSoundCloudInput } from "../soundcloud/widgetApi";
import { mergeAlbumRecord } from "../sync/codec";
import { broadcastTabChange } from "../sync/tabSync";
import {
  buildSourceUrl,
  canonicalAlbumId,
  generateId,
  isAlbumPlayable,
  isValidYouTubePlaylistId,
  isValidYouTubeVideoId,
  normalizeExternalLinks,
  normalizeScaleRating,
  normalizeStringList,
  normalizeTags,
  sanitizeCoverUrl,
  sanitizeHttpUrl,
  sanitizeSoundCloudUrl,
  type AlbumRecord,
  type GenrePlaylist,
  type PlaylistArcRole,
  type RotationTier,
} from "../types/schema";
import {
  deriveFallbackCoverUrl,
  parseYouTubeInput,
} from "../youtube/urlParser";
import { storeTimers } from "./timers";
import {
  getStatsMapFromState,
  persistUiNavigation,
  sanitizeReferenceLinks,
  scheduleAutoDiskSync,
  type ActiveView,
  type AlbumSliceCreator,
  type AlbumStoreState,
  type LibrarySlice,
} from "./types";

function applyAlbumRemoval(
  state: AlbumStoreState,
  removedIdSet: ReadonlySet<string>,
  candidatePlaylists: GenrePlaylist[],
) {
  const now = new Date().toISOString();
  const touchedPlaylists: GenrePlaylist[] = [];
  const playlists = candidatePlaylists.map((pl) => {
    const res = prunePlaylistAlbumRefs(pl, removedIdSet, now);
    if (res.changed) touchedPlaylists.push(res.playlist);
    return res.playlist;
  });

  const cyclesRes = pruneShuffleCycles(state.shuffleCycles, removedIdSet);

  const currentWasRemoved = Boolean(
    state.currentAlbumId && removedIdSet.has(state.currentAlbumId),
  );
  if (currentWasRemoved) {
    storeTimers.clearAutoSkip();
  }

  return {
    albums: state.albums.filter((a) => !removedIdSet.has(a.id)),
    playlists,
    touchedPlaylists,
    shuffleCycles: cyclesRes.shuffleCycles,
    cyclesChanged: cyclesRes.changed,
    rotationQueue: state.rotationQueue.filter((id) => !removedIdSet.has(id)),
    currentAlbumId: currentWasRemoved ? null : state.currentAlbumId,
    isPlaying: currentWasRemoved ? false : state.isPlaying,
    currentTrackIndex: currentWasRemoved ? 0 : state.currentTrackIndex,
    totalTracks: currentWasRemoved ? 0 : state.totalTracks,
    currentTimeSeconds: currentWasRemoved ? 0 : state.currentTimeSeconds,
    trackDurationSeconds: currentWasRemoved ? 0 : state.trackDurationSeconds,
    activeSessionEventId: currentWasRemoved ? null : state.activeSessionEventId,
    playerError: currentWasRemoved ? null : state.playerError,
    consecutiveErrorSkips: currentWasRemoved ? 0 : state.consecutiveErrorSkips,
    rapidEndStreak: currentWasRemoved ? 0 : state.rapidEndStreak,
  };
}

export const createLibrarySlice: AlbumSliceCreator<LibrarySlice> = (
  set,
  get,
) => ({
  albums: [],
  playlists: [],
  savedQueries: [],

  createPlaylist: async (input) => {
    const now = new Date().toISOString();
    const cleanedSectionOrder = input.sectionOrder
      ? Array.from(
          new Set(input.sectionOrder.map((s) => s.trim()).filter(Boolean)),
        )
      : [];
    const playlist: GenrePlaylist = {
      id: generateId("pl"),
      name: input.name.trim(),
      description: input.description.trim(),
      tags: normalizeTags(input.tags),
      rotationMode: input.rotationMode,
      albumIds: Array.from(new Set(input.albumIds ?? [])),
      ...(cleanedSectionOrder.length > 0
        ? { sectionOrder: cleanedSectionOrder }
        : {}),
      timeSlot: input.timeSlot,
      season: input.season,
      referenceLinks: sanitizeReferenceLinks(input.referenceLinks),
      createdAt: now,
      updatedAt: now,
    };
    const nextPlaylists = [...get().playlists, playlist];
    set({
      playlists: nextPlaylists,
      selectedPlaylistId: playlist.id,
      activeView: "playlist",
    });
    persistUiNavigation("playlist", playlist.id);
    await putPlaylist(playlist);
    await savePlaylistOrderToDb(nextPlaylists.map((p) => p.id));
    scheduleAutoDiskSync(get, "library");
    return playlist;
  },

  updatePlaylist: async (id, patch) => {
    const existing = get().playlists.find((p) => p.id === id);
    if (!existing) return;

    const {
      sectionRenames,
      removedSections,
      sectionOrder: patchSectionOrder,
      ...restPatch
    } = patch;
    let nextAlbumSections = existing.albumSections;
    if (
      existing.albumSections &&
      ((sectionRenames && Object.keys(sectionRenames).length > 0) ||
        (removedSections && removedSections.length > 0))
    ) {
      const removedSet = new Set(removedSections ?? []);
      const rewritten: Record<string, string[]> = {};
      for (const [albumId, secs] of Object.entries(existing.albumSections)) {
        const mapped = Array.from(
          new Set(
            secs
              .filter((s) => !removedSet.has(s))
              .map((s) => (sectionRenames?.[s] ?? s).trim())
              .filter(Boolean),
          ),
        );
        if (mapped.length > 0) rewritten[albumId] = mapped;
      }
      nextAlbumSections =
        Object.keys(rewritten).length > 0 ? rewritten : undefined;
    }

    const nextSectionOrder =
      patchSectionOrder !== undefined
        ? (() => {
            const cleaned = Array.from(
              new Set(patchSectionOrder.map((s) => s.trim()).filter(Boolean)),
            );
            return cleaned.length > 0 ? cleaned : undefined;
          })()
        : existing.sectionOrder;

    const tempPlaylist: GenrePlaylist = {
      ...existing,
      albumSections: nextAlbumSections,
      sectionOrder: nextSectionOrder,
    };
    const nextAlbumIds =
      patchSectionOrder !== undefined
        ? reorderPlaylistBySectionOrder(
            existing.albumIds,
            tempPlaylist,
            nextSectionOrder ?? [],
          )
        : existing.albumIds;

    const updated: GenrePlaylist = {
      ...existing,
      ...restPatch,
      name:
        restPatch.name !== undefined ? restPatch.name.trim() : existing.name,
      description:
        restPatch.description !== undefined
          ? restPatch.description.trim()
          : existing.description,
      tags:
        restPatch.tags !== undefined
          ? normalizeTags(restPatch.tags)
          : existing.tags,
      referenceLinks:
        restPatch.referenceLinks !== undefined
          ? sanitizeReferenceLinks(restPatch.referenceLinks)
          : existing.referenceLinks,
      albumSections: nextAlbumSections,
      sectionOrder: nextSectionOrder,
      albumIds: nextAlbumIds,
      updatedAt: new Date().toISOString(),
    };
    set((state) => ({
      playlists: state.playlists.map((p) => (p.id === id ? updated : p)),
    }));
    await putPlaylist(updated);
    scheduleAutoDiskSync(get, "library");
  },

  deletePlaylist: async (id, options) => {
    const state = get();
    const target = state.playlists.find((p) => p.id === id);
    if (!target) return;

    const remainingPlaylists = state.playlists.filter((p) => p.id !== id);
    const removedAlbumIds = options?.removeOrphanedAlbums
      ? getPlaylistDeletionImpact(
          target,
          state.playlists,
          state.albums,
        ).exclusiveAlbums.map((a) => a.id)
      : [];
    const removedIdSet = new Set(removedAlbumIds);
    const albumPatch =
      removedIdSet.size > 0
        ? applyAlbumRemoval(state, removedIdSet, remainingPlaylists)
        : null;

    const nextSelected =
      state.selectedPlaylistId === id
        ? (remainingPlaylists[0]?.id ?? null)
        : state.selectedPlaylistId;

    const notice =
      removedAlbumIds.length > 0
        ? `Deleted playlist "${target.name}" and removed ${removedAlbumIds.length} unshared album${removedAlbumIds.length === 1 ? "" : "s"} from library.`
        : `Deleted playlist "${target.name}".`;

    const nextView: ActiveView =
      state.selectedPlaylistId === id && !nextSelected
        ? "all"
        : state.activeView;

    const baseCycles = albumPatch
      ? albumPatch.shuffleCycles
      : state.shuffleCycles;
    const nextCycles: ShuffleCycleStateMap = { ...baseCycles };
    let cycleChanged = albumPatch?.cyclesChanged ?? false;
    if (id in nextCycles) {
      delete nextCycles[id];
      cycleChanged = true;
    }

    set({
      playlists: albumPatch ? albumPatch.playlists : remainingPlaylists,
      ...(cycleChanged ? { shuffleCycles: nextCycles } : {}),
      ...(albumPatch
        ? {
            albums: albumPatch.albums,
            rotationQueue: albumPatch.rotationQueue,
            currentAlbumId: albumPatch.currentAlbumId,
            isPlaying: albumPatch.isPlaying,
            currentTrackIndex: albumPatch.currentTrackIndex,
            totalTracks: albumPatch.totalTracks,
            currentTimeSeconds: albumPatch.currentTimeSeconds,
            trackDurationSeconds: albumPatch.trackDurationSeconds,
            activeSessionEventId: albumPatch.activeSessionEventId,
            playerError: albumPatch.playerError,
            consecutiveErrorSkips: albumPatch.consecutiveErrorSkips,
            rapidEndStreak: albumPatch.rapidEndStreak,
          }
        : {}),
      selectedPlaylistId: nextSelected,
      activeView: nextView,
      rotationPlaylistId:
        state.rotationPlaylistId === id ? null : state.rotationPlaylistId,
      syncNotice: notice,
    });
    persistUiNavigation(nextView, nextSelected);

    await deletePlaylistRecord(id);
    await savePlaylistOrderToDb(remainingPlaylists.map((p) => p.id));
    if (cycleChanged) {
      await saveShuffleCyclesToDb(nextCycles);
    }
    if (albumPatch) {
      for (const pl of albumPatch.touchedPlaylists) {
        await putPlaylist(pl);
      }
    }
    if (removedAlbumIds.length > 0) {
      await deleteAlbumRecords(removedAlbumIds);
    }
    scheduleAutoDiskSync(get, "library");
  },

  addDefaultPlaylist: async (playlistId) => {
    const defaults = buildDefaultLibrary();
    const target = defaults.playlists.find((p) => p.id === playlistId);
    if (!target) return false;

    const state = get();
    if (state.playlists.some((p) => p.id === playlistId)) {
      set({
        syncNotice: `"${target.name}" is already in your library.`,
      });
      return false;
    }

    const existingAlbumIds = new Set(state.albums.map((a) => a.id));
    const targetAlbumIdSet = new Set(target.albumIds);
    const missingAlbums = defaults.albums.filter(
      (a) => targetAlbumIdSet.has(a.id) && !existingAlbumIds.has(a.id),
    );

    const nextAlbums = [...state.albums, ...missingAlbums];
    const nextPlaylists = [...state.playlists, target];

    set({
      albums: nextAlbums,
      playlists: nextPlaylists,
      selectedPlaylistId: target.id,
      activeView: "playlist",
      syncNotice: `Added default playlist "${target.name}" (${target.albumIds.length} albums).`,
    });
    persistUiNavigation("playlist", target.id);

    await Promise.all([
      ...missingAlbums.map((alb) => putAlbum(alb)),
      putPlaylist(target),
      savePlaylistOrderToDb(nextPlaylists.map((p) => p.id)),
    ]);
    scheduleAutoDiskSync(get, "library");
    return true;
  },

  reorderPlaylists: async (orderedIds) => {
    const current = get().playlists;
    const nextPlaylists = applyPlaylistOrder(current, orderedIds);
    const changed = nextPlaylists.some((pl, idx) => pl.id !== current[idx]?.id);
    if (!changed) return;
    set({ playlists: nextPlaylists });
    await savePlaylistOrderToDb(nextPlaylists.map((p) => p.id));
    broadcastTabChange("library");
  },

  addAlbumToPlaylist: async (playlistId, albumId, position = "bottom") => {
    const pl = get().playlists.find((p) => p.id === playlistId);
    if (!pl) return;
    if (pl.albumIds.includes(albumId)) return;
    const albumIds =
      position === "top"
        ? [albumId, ...pl.albumIds]
        : [...pl.albumIds, albumId];
    const updated: GenrePlaylist = {
      ...pl,
      albumIds,
      updatedAt: new Date().toISOString(),
    };
    set((state) => ({
      playlists: state.playlists.map((p) => (p.id === playlistId ? updated : p)),
    }));
    await putPlaylist(updated);
    scheduleAutoDiskSync(get, "library");
  },

  removeAlbumFromPlaylist: async (playlistId, albumId) => {
    const state = get();
    const pl = state.playlists.find((p) => p.id === playlistId);
    if (!pl) return;
    const removedSet = new Set([albumId]);
    const pruned = prunePlaylistAlbumRefs(pl, removedSet);
    const cyclesRes = pruneShuffleCycles(
      state.shuffleCycles,
      removedSet,
      playlistId,
    );
    if (!pruned.changed && !cyclesRes.changed) return;

    set((s) => ({
      playlists: pruned.changed
        ? s.playlists.map((p) => (p.id === playlistId ? pruned.playlist : p))
        : s.playlists,
      ...(cyclesRes.changed ? { shuffleCycles: cyclesRes.shuffleCycles } : {}),
    }));
    if (pruned.changed) {
      await putPlaylist(pruned.playlist);
    }
    if (cyclesRes.changed) {
      await saveShuffleCyclesToDb(cyclesRes.shuffleCycles);
    }
    scheduleAutoDiskSync(get, "library");
  },

  movePlaylistAlbum: async (playlistId, fromIndex, toIndex) => {
    const pl = get().playlists.find((p) => p.id === playlistId);
    if (!pl) return;
    const nextIds = moveAlbumInList(pl.albumIds, fromIndex, toIndex);
    const updated: GenrePlaylist = {
      ...pl,
      albumIds: nextIds,
      updatedAt: new Date().toISOString(),
    };
    set((state) => ({
      playlists: state.playlists.map((p) => (p.id === playlistId ? updated : p)),
      rotationQueue:
        state.rotationPlaylistId === playlistId &&
        pl.rotationMode === "sequential"
          ? nextIds.filter((id) => {
              const alb = state.albums.find((a) => a.id === id);
              return alb ? isAlbumPlayable(alb) : false;
            })
          : state.rotationQueue,
    }));
    await putPlaylist(updated);
    scheduleAutoDiskSync(get, "library");
  },

  movePlaylistAlbumEdge: async (playlistId, albumId, edge) => {
    const pl = get().playlists.find((p) => p.id === playlistId);
    if (!pl) return;
    const nextIds = moveAlbumToEdge(pl.albumIds, albumId, edge);
    const updated: GenrePlaylist = {
      ...pl,
      albumIds: nextIds,
      updatedAt: new Date().toISOString(),
    };
    set((state) => ({
      playlists: state.playlists.map((p) => (p.id === playlistId ? updated : p)),
    }));
    await putPlaylist(updated);
    scheduleAutoDiskSync(get, "library");
  },

  reorderPlaylistByStrategy: async (playlistId, strategy) => {
    const state = get();
    const pl = state.playlists.find((p) => p.id === playlistId);
    if (!pl) return;
    const albumMap = new Map(state.albums.map((a) => [a.id, a]));
    const statsMap = getStatsMapFromState(state);
    const nextIds = reorderPlaylistAlbums(
      pl.albumIds,
      strategy,
      albumMap,
      statsMap,
      {
        albumRoles: pl.albumRoles,
        albumAxes: pl.albumAxes,
      },
    );
    const updated: GenrePlaylist = {
      ...pl,
      albumIds: nextIds,
      updatedAt: new Date().toISOString(),
    };
    set((s) => ({
      playlists: s.playlists.map((p) => (p.id === playlistId ? updated : p)),
    }));
    await putPlaylist(updated);
    scheduleAutoDiskSync(get, "library");
  },

  setPlaylistAlbumTier: async (playlistId, albumId, tier) => {
    const pl = get().playlists.find((p) => p.id === playlistId);
    if (!pl) return;
    const nextTiers: Record<string, RotationTier> = {
      ...(pl.albumTiers ?? {}),
      [albumId]: tier,
    };
    const updated: GenrePlaylist = {
      ...pl,
      albumTiers: nextTiers,
      updatedAt: new Date().toISOString(),
    };
    set((state) => ({
      playlists: state.playlists.map((p) => (p.id === playlistId ? updated : p)),
    }));
    await putPlaylist(updated);
    scheduleAutoDiskSync(get, "library");
  },

  setPlaylistAlbumRole: async (playlistId, albumId, role) => {
    const pl = get().playlists.find((p) => p.id === playlistId);
    if (!pl) return;
    const nextRoles: Record<string, PlaylistArcRole> = {
      ...(pl.albumRoles ?? {}),
    };
    if (role) {
      nextRoles[albumId] = role;
    } else {
      delete nextRoles[albumId];
    }
    const updated: GenrePlaylist = {
      ...pl,
      albumRoles: Object.keys(nextRoles).length > 0 ? nextRoles : undefined,
      updatedAt: new Date().toISOString(),
    };
    set((state) => ({
      playlists: state.playlists.map((p) => (p.id === playlistId ? updated : p)),
    }));
    await putPlaylist(updated);
    scheduleAutoDiskSync(get, "library");
  },

  setPlaylistAlbumSection: async (playlistId, albumId, section) => {
    const state = get();
    const pl = state.playlists.find((p) => p.id === playlistId);
    if (!pl) return;
    const nextSections: Record<string, string[]> = {
      ...(pl.albumSections ?? {}),
    };
    const existingOrder = getOrderedPlaylistSections(pl, state.albums);
    const cleanedSection = section ? section.trim() : "";

    let nextSectionOrder = existingOrder;
    if (cleanedSection) {
      nextSections[albumId] = [cleanedSection];
      if (!existingOrder.includes(cleanedSection)) {
        nextSectionOrder = [cleanedSection, ...existingOrder];
      }
    } else {
      delete nextSections[albumId];
    }

    const tempPl: GenrePlaylist = {
      ...pl,
      albumSections:
        Object.keys(nextSections).length > 0 ? nextSections : undefined,
      sectionOrder:
        nextSectionOrder.length > 0 ? nextSectionOrder : undefined,
    };
    const nextAlbumIds = reorderPlaylistBySectionOrder(
      pl.albumIds,
      tempPl,
      nextSectionOrder,
    );
    const updated: GenrePlaylist = {
      ...tempPl,
      albumIds: nextAlbumIds,
      updatedAt: new Date().toISOString(),
    };
    set((s) => ({
      playlists: s.playlists.map((p) => (p.id === playlistId ? updated : p)),
    }));
    await putPlaylist(updated);
    scheduleAutoDiskSync(get, "library");
  },

  setPlaylistAlbumOrder: async (playlistId, nextAlbumIds, sectionUpdate) => {
    const stateSnapshot = get();
    const pl = stateSnapshot.playlists.find((p) => p.id === playlistId);
    if (!pl) return;
    const existingSet = new Set(pl.albumIds);
    const seen = new Set<string>();
    const ordered: string[] = [];
    for (const id of nextAlbumIds) {
      if (existingSet.has(id) && !seen.has(id)) {
        seen.add(id);
        ordered.push(id);
      }
    }
    for (const id of pl.albumIds) {
      if (!seen.has(id)) {
        seen.add(id);
        ordered.push(id);
      }
    }

    let nextAlbumSections = pl.albumSections;
    let nextSectionOrder = pl.sectionOrder;
    if (sectionUpdate && existingSet.has(sectionUpdate.albumId)) {
      const sectionsCopy: Record<string, string[]> = {
        ...(pl.albumSections ?? {}),
      };
      const cleanedSection = sectionUpdate.section
        ? sectionUpdate.section.trim()
        : "";
      const existingOrder = getOrderedPlaylistSections(pl, stateSnapshot.albums);
      if (cleanedSection) {
        sectionsCopy[sectionUpdate.albumId] = [cleanedSection];
        if (!existingOrder.includes(cleanedSection)) {
          nextSectionOrder = [cleanedSection, ...existingOrder];
        }
      } else {
        delete sectionsCopy[sectionUpdate.albumId];
      }
      nextAlbumSections =
        Object.keys(sectionsCopy).length > 0 ? sectionsCopy : undefined;
    }

    const updated: GenrePlaylist = {
      ...pl,
      albumIds: ordered,
      albumSections: nextAlbumSections,
      ...(nextSectionOrder !== pl.sectionOrder
        ? {
            sectionOrder:
              nextSectionOrder && nextSectionOrder.length > 0
                ? nextSectionOrder
                : undefined,
          }
        : {}),
      updatedAt: new Date().toISOString(),
    };
    set((state) => ({
      playlists: state.playlists.map((p) => (p.id === playlistId ? updated : p)),
      rotationQueue:
        state.rotationPlaylistId === playlistId &&
        pl.rotationMode === "sequential"
          ? ordered.filter((id) => {
              const alb = state.albums.find((a) => a.id === id);
              return alb ? isAlbumPlayable(alb) : false;
            })
          : state.rotationQueue,
    }));
    await putPlaylist(updated);
    scheduleAutoDiskSync(get, "library");
  },

  movePlaylistSection: async (playlistId, sectionName, direction) => {
    const state = get();
    const pl = state.playlists.find((p) => p.id === playlistId);
    if (!pl) return;
    const ordered = getOrderedPlaylistSections(pl, state.albums);
    const idx = ordered.indexOf(sectionName);
    if (idx === -1) return;
    const targetIdx = direction === "up" ? idx - 1 : idx + 1;
    if (targetIdx < 0 || targetIdx >= ordered.length) return;
    const nextOrder = [...ordered];
    [nextOrder[idx], nextOrder[targetIdx]] = [
      nextOrder[targetIdx],
      nextOrder[idx],
    ];
    const nextAlbumIds = reorderPlaylistBySectionOrder(
      pl.albumIds,
      pl,
      nextOrder,
    );
    const updated: GenrePlaylist = {
      ...pl,
      sectionOrder: nextOrder,
      albumIds: nextAlbumIds,
      updatedAt: new Date().toISOString(),
    };
    set((s) => ({
      playlists: s.playlists.map((p) => (p.id === playlistId ? updated : p)),
    }));
    await putPlaylist(updated);
    scheduleAutoDiskSync(get, "library");
  },

  upsertAlbum: async (input, assignToPlaylistIds = []) => {
    const now = new Date().toISOString();
    const youtubePlaylistId = isValidYouTubePlaylistId(input.youtubePlaylistId)
      ? input.youtubePlaylistId!.trim()
      : undefined;
    const youtubeVideoId = isValidYouTubeVideoId(input.youtubeVideoId)
      ? input.youtubeVideoId!.trim()
      : undefined;
    const soundcloudUrl = sanitizeSoundCloudUrl(input.soundcloudUrl);
    const id = canonicalAlbumId({
      id: input.id,
      youtubePlaylistId,
      youtubeVideoId,
      soundcloudUrl,
      artist: input.artist,
      title: input.title,
    });
    const existing = get().albums.find((a) => a.id === id);
    const hasPlayable = Boolean(
      youtubePlaylistId || youtubeVideoId || soundcloudUrl,
    );
    const safeSourceUrl = hasPlayable
      ? sanitizeHttpUrl(input.sourceUrl) ??
        buildSourceUrl({ youtubePlaylistId, youtubeVideoId, soundcloudUrl })
      : undefined;

    const record: AlbumRecord = {
      ...existing,
      id,
      title: input.title.trim(),
      artist: input.artist.trim() || "Unknown Artist",
      year: input.year,
      kind: input.kind ?? existing?.kind,
      youtubePlaylistId,
      youtubeVideoId,
      soundcloudUrl,
      externalLinks:
        "externalLinks" in input
          ? normalizeExternalLinks(input.externalLinks)
          : existing?.externalLinks,
      sourceUrl: safeSourceUrl,
      coverUrl: deriveFallbackCoverUrl({
        coverUrl: sanitizeCoverUrl(input.coverUrl ?? existing?.coverUrl),
        youtubeVideoId:
          youtubeVideoId ??
          (soundcloudUrl ? undefined : existing?.youtubeVideoId),
      }),
      tags: normalizeTags(input.tags),
      notes: input.notes?.trim() || undefined,
      energy:
        input.energy !== undefined
          ? normalizeScaleRating(input.energy)
          : existing?.energy,
      valence:
        input.valence !== undefined
          ? normalizeScaleRating(input.valence)
          : existing?.valence,
      pace: "pace" in input ? input.pace : existing?.pace,
      vocalStyle:
        "vocalStyle" in input ? input.vocalStyle : existing?.vocalStyle,
      label:
        "label" in input ? input.label?.trim() || undefined : existing?.label,
      origin:
        "origin" in input
          ? input.origin?.trim() || undefined
          : existing?.origin,
      producers:
        "producers" in input
          ? normalizeStringList(input.producers)
          : existing?.producers,
      influences:
        "influences" in input
          ? normalizeStringList(input.influences)
          : existing?.influences,
      moods:
        "moods" in input
          ? (() => {
              const m = normalizeTags(input.moods ?? []);
              return m.length > 0 ? m : undefined;
            })()
          : existing?.moods,
      textures:
        "textures" in input
          ? (() => {
              const t = normalizeTags(input.textures ?? []);
              return t.length > 0 ? t : undefined;
            })()
          : existing?.textures,
      themes:
        "themes" in input
          ? (() => {
              const th = normalizeTags(input.themes ?? []);
              return th.length > 0 ? th : undefined;
            })()
          : existing?.themes,
      trackCount: input.trackCount ?? existing?.trackCount,
      durationSeconds: input.durationSeconds ?? existing?.durationSeconds,
      linkStatus: hasPlayable
        ? existing?.linkStatus === "unlinked" || !existing?.linkStatus
          ? "unverified"
          : existing.linkStatus
        : "unlinked",
      addedAt: existing?.addedAt ?? now,
    };

    set((state) => ({
      albums: existing
        ? state.albums.map((a) => (a.id === id ? record : a))
        : [record, ...state.albums],
    }));
    await putAlbum(record);

    for (const plId of assignToPlaylistIds) {
      await get().addAlbumToPlaylist(plId, record.id, "bottom");
    }

    scheduleAutoDiskSync(get, "library");
    return record;
  },

  linkAlbumToYouTubeUrl: async (albumId, rawUrlOrId) => {
    const parsedYt = parseYouTubeInput(rawUrlOrId);
    const parsedSc = !parsedYt ? parseSoundCloudInput(rawUrlOrId) : null;
    if (!parsedYt && !parsedSc) {
      return {
        ok: false,
        error:
          "Enter a valid YouTube / YT Music URL, OLAK5uy_ ID, or SoundCloud track/set URL.",
      };
    }

    const state = get();
    const sourceAlbum = state.albums.find((a) => a.id === albumId);
    if (!sourceAlbum) {
      return { ok: false, error: "Album not found." };
    }

    const targetId = parsedYt ? parsedYt.canonicalId : parsedSc!.canonicalId;
    const existingTarget =
      targetId !== albumId
        ? state.albums.find((a) => a.id === targetId)
        : undefined;

    const mergedBase = existingTarget
      ? mergeAlbumRecord(sourceAlbum, existingTarget, "merge")
      : sourceAlbum;

    const mergedAlbum: AlbumRecord = {
      ...mergedBase,
      id: targetId,
      youtubePlaylistId: parsedYt?.youtubePlaylistId,
      youtubeVideoId: parsedYt?.youtubeVideoId,
      soundcloudUrl: parsedSc?.soundcloudUrl,
      sourceUrl: parsedYt ? parsedYt.sourceUrl : parsedSc!.sourceUrl,
      coverUrl: parsedYt
        ? deriveFallbackCoverUrl({
            coverUrl: mergedBase.coverUrl,
            youtubeVideoId: parsedYt.youtubeVideoId,
          })
        : mergedBase.coverUrl,
      linkStatus: "unverified",
      linkErrorCode: undefined,
    };

    const remapped = remapAlbumIdAcrossLibrary(
      {
        albums: state.albums,
        playlists: state.playlists,
        history: state.history,
        shuffleCycles: state.shuffleCycles,
        rotationQueue: state.rotationQueue,
        currentAlbumId: state.currentAlbumId,
        sessionBlock: state.sessionBlock,
      },
      albumId,
      targetId,
      mergedAlbum,
    );

    set({
      albums: remapped.albums,
      playlists: remapped.playlists,
      history: remapped.history,
      shuffleCycles: remapped.shuffleCycles,
      rotationQueue: remapped.rotationQueue,
      currentAlbumId: remapped.currentAlbumId,
      sessionBlock: remapped.sessionBlock,
      syncNotice: `Linked "${mergedAlbum.title}" to ${parsedSc ? "SoundCloud" : "YouTube"}.`,
    });

    await putAlbum(mergedAlbum);
    if (targetId !== albumId) {
      await deleteAlbumRecords([albumId]);
    }
    for (const pl of remapped.touchedPlaylists) await putPlaylist(pl);
    for (const ev of remapped.touchedHistory) await putPlaybackEvent(ev);
    if (remapped.cyclesChanged) {
      await saveShuffleCyclesToDb(remapped.shuffleCycles);
    }
    scheduleAutoDiskSync(get, "library");

    return { ok: true, targetAlbumId: targetId };
  },

  deleteAlbum: async (albumId) => {
    const state = get();
    const patch = applyAlbumRemoval(state, new Set([albumId]), state.playlists);

    set({
      albums: patch.albums,
      playlists: patch.playlists,
      ...(patch.cyclesChanged ? { shuffleCycles: patch.shuffleCycles } : {}),
      rotationQueue: patch.rotationQueue,
      currentAlbumId: patch.currentAlbumId,
      isPlaying: patch.isPlaying,
      currentTrackIndex: patch.currentTrackIndex,
      totalTracks: patch.totalTracks,
      currentTimeSeconds: patch.currentTimeSeconds,
      trackDurationSeconds: patch.trackDurationSeconds,
      activeSessionEventId: patch.activeSessionEventId,
      playerError: patch.playerError,
      consecutiveErrorSkips: patch.consecutiveErrorSkips,
      rapidEndStreak: patch.rapidEndStreak,
    });

    await deleteAlbumRecords([albumId]);
    for (const pl of patch.touchedPlaylists) {
      await putPlaylist(pl);
    }
    if (patch.cyclesChanged) {
      await saveShuffleCyclesToDb(patch.shuffleCycles);
    }
    scheduleAutoDiskSync(get, "library");
  },

  cleanOrphanedAlbums: async () => {
    const state = get();
    const orphaned = getOrphanedAlbums(state.albums, state.playlists);
    if (orphaned.length === 0) {
      set({
        syncNotice:
          "Library is already clean — every album belongs to an active playlist.",
      });
      return 0;
    }

    const removedIds = orphaned.map((a) => a.id);
    const patch = applyAlbumRemoval(
      state,
      new Set(removedIds),
      state.playlists,
    );

    set({
      albums: patch.albums,
      playlists: patch.playlists,
      ...(patch.cyclesChanged ? { shuffleCycles: patch.shuffleCycles } : {}),
      rotationQueue: patch.rotationQueue,
      currentAlbumId: patch.currentAlbumId,
      isPlaying: patch.isPlaying,
      currentTrackIndex: patch.currentTrackIndex,
      totalTracks: patch.totalTracks,
      currentTimeSeconds: patch.currentTimeSeconds,
      trackDurationSeconds: patch.trackDurationSeconds,
      activeSessionEventId: patch.activeSessionEventId,
      playerError: patch.playerError,
      consecutiveErrorSkips: patch.consecutiveErrorSkips,
      rapidEndStreak: patch.rapidEndStreak,
      syncNotice: `Removed ${removedIds.length} album${removedIds.length === 1 ? "" : "s"} not in any active playlist.`,
    });

    await deleteAlbumRecords(removedIds);
    for (const pl of patch.touchedPlaylists) {
      await putPlaylist(pl);
    }
    if (patch.cyclesChanged) {
      await saveShuffleCyclesToDb(patch.shuffleCycles);
    }
    scheduleAutoDiskSync(get, "library");
    return removedIds.length;
  },

  clearLibrary: async () => {
    storeTimers.clearAutoSkip();
    set({
      albums: [],
      playlists: [],
      savedQueries: [],
      history: [],
      rotationQueue: [],
      rotationPlaylistId: null,
      rotationScopeLabel: null,
      shuffleCycles: {},
      sessionBlock: null,
      sessionEndAlert: null,
      currentAlbumId: null,
      selectedPlaylistId: null,
      activeView: "all",
      isPlaying: false,
      currentTrackIndex: 0,
      totalTracks: 0,
      currentTimeSeconds: 0,
      trackDurationSeconds: 0,
      activeSessionEventId: null,
      playerError: null,
      consecutiveErrorSkips: 0,
      rapidEndStreak: 0,
      syncNotice:
        "Cleared library. Add an album, create a playlist, or import your own files to start fresh.",
    });
    persistUiNavigation("all", null);
    await Promise.all([
      replaceLibraryCollections({
        albums: [],
        playlists: [],
        savedQueries: [],
        history: [],
      }),
      savePlaylistOrderToDb([]),
      saveShuffleCyclesToDb({}),
      markDefaultsSeeded(),
    ]);
    scheduleAutoDiskSync(get, "library");
  },

  markAlbumLinkStatus: async (albumId, status, errorCode) => {
    const album = get().albums.find((a) => a.id === albumId);
    if (!album) return;
    if (album.linkStatus === status && album.linkErrorCode === errorCode) return;
    const updated: AlbumRecord = {
      ...album,
      linkStatus: status,
      linkErrorCode: errorCode,
    };
    set((state) => ({
      albums: state.albums.map((a) => (a.id === albumId ? updated : a)),
    }));
    await putAlbum(updated);
    broadcastTabChange("library");
  },
});
