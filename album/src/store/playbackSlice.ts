import {
  clearAllHistoryRecords,
  putPlaybackEvent,
  putPlaylist,
  saveShuffleCyclesToDb,
  type ShuffleCycleStateMap,
} from "../db/indexedDb";
import {
  buildRotationQueue,
  estimateQueueDurationSeconds,
  formatSessionDurationLabel,
  getAdjacentQueueAlbum,
} from "../rotation/scheduler";
import { broadcastTabChange } from "../sync/tabSync";
import {
  generateId,
  isAlbumPlayable,
  type GenrePlaylist,
  type PlaybackEvent,
} from "../types/schema";
import { storeTimers } from "./timers";
import {
  AUTO_SKIP_DELAY_MS,
  MAX_CONSECUTIVE_ERROR_SKIPS,
  MAX_RAPID_END_STREAK,
  MIN_REAL_PLAY_SECONDS,
  findNextHealthyQueueAlbum,
  getStatsMapFromState,
  scheduleAutoDiskSync,
  type ActiveSessionBlock,
  type AlbumSliceCreator,
  type AlbumStoreState,
  type PlaybackSlice,
} from "./types";

async function recordShuffleCyclePlay(
  get: () => AlbumStoreState,
  set: (partial: Partial<AlbumStoreState>) => void,
  playlistId: string | null | undefined,
  albumId: string,
): Promise<void> {
  if (!playlistId) return;
  const state = get();
  const pl = state.playlists.find((p) => p.id === playlistId);
  if (!pl) return;
  const albumMap = new Map(state.albums.map((a) => [a.id, a]));
  const playableIds = pl.albumIds.filter((id) => {
    const alb = albumMap.get(id);
    return alb ? isAlbumPlayable(alb) : false;
  });
  if (playableIds.length === 0) return;

  const existing = new Set(state.shuffleCycles[playlistId] ?? []);
  existing.add(albumId);
  const allPlayed = playableIds.every((id) => existing.has(id));
  const nextCycles: ShuffleCycleStateMap = { ...state.shuffleCycles };
  if (allPlayed) {
    delete nextCycles[playlistId];
  } else {
    nextCycles[playlistId] = Array.from(existing).filter((id) =>
      playableIds.includes(id),
    );
  }
  set({ shuffleCycles: nextCycles });
  await saveShuffleCyclesToDb(nextCycles);
  broadcastTabChange("history");
}

async function beginPlaybackSession(
  get: () => AlbumStoreState,
  set: (partial: Partial<AlbumStoreState>) => void,
  albumId: string,
  playlistId: string | null,
) {
  const state = get();
  const album = state.albums.find((a) => a.id === albumId);
  if (!album || !isAlbumPlayable(album)) {
    set({
      syncNotice: album
        ? `"${album.title}" needs a YouTube URL before playback.`
        : "Album not found.",
    });
    return;
  }

  const stats = getStatsMapFromState(state).get(albumId);
  const now = new Date().toISOString();
  const newEvent: PlaybackEvent = {
    id: generateId("play"),
    albumId,
    playlistId: playlistId ?? undefined,
    startedAt: now,
    durationPlayedSeconds: 0,
    completed: false,
    lastTrackIndex: stats?.resumeTrackIndex ?? 0,
    lastTrackTimeSeconds: stats?.resumeTimeSeconds ?? 0,
  };

  const nextHistory = [newEvent, ...state.history];
  set({
    currentAlbumId: albumId,
    isPlaying: true,
    currentTrackIndex: stats?.resumeTrackIndex ?? 0,
    currentTimeSeconds: stats?.resumeTimeSeconds ?? 0,
    totalTracks: 0,
    trackDurationSeconds: 0,
    activeSessionEventId: newEvent.id,
    playbackNonce: state.playbackNonce + 1,
    playerError: null,
    history: nextHistory,
  });

  if (playlistId) {
    const pl = state.playlists.find((p) => p.id === playlistId);
    if (pl) {
      const updatedPl: GenrePlaylist = {
        ...pl,
        cursorAlbumId: albumId,
        updatedAt: now,
      };
      set({
        playlists: get().playlists.map((p) =>
          p.id === playlistId ? updatedPl : p,
        ),
      });
      await putPlaylist(updatedPl);
    }
  }

  await putPlaybackEvent(newEvent);
  scheduleAutoDiskSync(get, "history");
}

async function maybeRolloverSessionBlock(
  get: () => AlbumStoreState,
  set: (partial: Partial<AlbumStoreState>) => void,
  nextRapidStreak: number,
  options?: { ignoreAutoAdvanceOff?: boolean },
): Promise<boolean> {
  const latest = get();
  if (latest.sessionBlock?.phase !== "active") return false;

  const curIdx = latest.currentAlbumId
    ? latest.rotationQueue.indexOf(latest.currentAlbumId)
    : -1;
  const atBlockEnd =
    latest.rotationQueue.length > 0 &&
    curIdx >= latest.rotationQueue.length - 1;
  const reachedTargetTime =
    latest.sessionBlock.elapsedPlayedSeconds >=
    latest.sessionBlock.targetMinutes * 60;

  if (!atBlockEnd && !reachedTargetTime) return false;

  const label = formatSessionDurationLabel(latest.sessionBlock.targetMinutes);
  if (!options?.ignoreAutoAdvanceOff && !latest.settings.autoAdvanceOnAlbumEnd) {
    set({
      isPlaying: false,
      rapidEndStreak: nextRapidStreak,
      sessionBlock: { ...latest.sessionBlock, phase: "ended-shuffle" },
      sessionEndAlert: `Listening session complete (${label} block).`,
    });
    return true;
  }

  const albumMap = new Map(latest.albums.map((a) => [a.id, a]));
  const healthyPool = latest.sessionBlock.poolAlbumIds.filter((id) => {
    const alb = albumMap.get(id);
    return alb ? isAlbumPlayable(alb) && alb.linkStatus !== "error" : false;
  });
  const rolloverCandidates = healthyPool.filter(
    (id) => id !== latest.currentAlbumId,
  );

  if (rolloverCandidates.length === 0) {
    set({
      isPlaying: false,
      rapidEndStreak: 0,
      sessionBlock: { ...latest.sessionBlock, phase: "ended-shuffle" },
      sessionEndAlert: `Listening session complete (${label} block). No additional playable albums remain in ${latest.sessionBlock.poolLabel}.`,
    });
    return true;
  }

  const statsMap = getStatsMapFromState(latest);
  const rolloverCycleIds = latest.sessionBlock.playlistId
    ? new Set(latest.shuffleCycles[latest.sessionBlock.playlistId] ?? [])
    : new Set<string>();
  const blockSet = new Set(latest.sessionBlock.blockAlbumIds);
  const unplayedOutsideBlock = healthyPool.filter(
    (id) => !blockSet.has(id) && !rolloverCycleIds.has(id),
  );
  const unplayedInsideBlock = healthyPool.filter(
    (id) => blockSet.has(id) && !rolloverCycleIds.has(id),
  );
  const alreadyPlayedInCycle = healthyPool.filter((id) =>
    rolloverCycleIds.has(id),
  );
  const shuffledQueue = [
    ...buildRotationQueue(unplayedOutsideBlock, "shuffle", statsMap, {
      albumsById: albumMap,
    }),
    ...buildRotationQueue(unplayedInsideBlock, "shuffle", statsMap, {
      albumsById: albumMap,
    }),
    ...buildRotationQueue(alreadyPlayedInCycle, "shuffle", statsMap, {
      albumsById: albumMap,
    }),
  ];

  const nextShuffleId =
    shuffledQueue.find((id) => id !== latest.currentAlbumId) ??
    shuffledQueue[0];

  set({
    rotationQueue: shuffledQueue,
    rapidEndStreak: nextRapidStreak,
    sessionBlock: { ...latest.sessionBlock, phase: "ended-shuffle" },
    sessionEndAlert: `Listening session complete (${label} block) — switched to shuffle from ${latest.sessionBlock.poolLabel}.`,
  });
  await beginPlaybackSession(
    get,
    set,
    nextShuffleId,
    latest.sessionBlock.playlistId,
  );
  return true;
}

export const createPlaybackSlice: AlbumSliceCreator<PlaybackSlice> = (
  set,
  get,
) => ({
  history: [],
  rotationQueue: [],
  rotationPlaylistId: null,
  rotationScopeLabel: null,
  shuffleCycles: {},
  sessionBlock: null,
  sessionEndAlert: null,
  currentAlbumId: null,
  isPlaying: false,
  currentTrackIndex: 0,
  totalTracks: 0,
  currentTimeSeconds: 0,
  trackDurationSeconds: 0,
  activeSessionEventId: null,
  playbackNonce: 0,
  playerError: null,
  consecutiveErrorSkips: 0,
  rapidEndStreak: 0,

  dismissSessionEndAlert: () => set({ sessionEndAlert: null }),

  resetPlaylistShuffleCycle: async (playlistId) => {
    const nextCycles: ShuffleCycleStateMap = { ...get().shuffleCycles };
    if (!(playlistId in nextCycles)) return;
    delete nextCycles[playlistId];
    set({
      shuffleCycles: nextCycles,
      syncNotice: "Shuffle cycle reset for this playlist.",
    });
    await saveShuffleCyclesToDb(nextCycles);
    broadcastTabChange("history");
  },

  startPlaylistRotation: (
    playlistId,
    startAlbumId,
    subsetAlbumIds,
    poolLabel,
  ) => {
    const state = get();
    const pl = state.playlists.find((p) => p.id === playlistId);
    if (!pl || pl.albumIds.length === 0) return;
    const albumMap = new Map(state.albums.map((a) => [a.id, a]));
    const sourceIds = subsetAlbumIds
      ? (() => {
          const playlistIdSet = new Set(pl.albumIds);
          const seenSubset = new Set<string>();
          const orderedSubset: string[] = [];
          for (const id of subsetAlbumIds) {
            if (playlistIdSet.has(id) && !seenSubset.has(id)) {
              seenSubset.add(id);
              orderedSubset.push(id);
            }
          }
          return orderedSubset;
        })()
      : pl.albumIds;
    const playableIds = sourceIds.filter((id) => {
      const alb = albumMap.get(id);
      return alb ? isAlbumPlayable(alb) : false;
    });

    if (playableIds.length === 0) {
      set({
        syncNotice: subsetAlbumIds
          ? `No linked YouTube albums in the currently displayed view of "${pl.name}".`
          : `No linked YouTube albums in "${pl.name}" yet. Paste URLs on any card to start playing.`,
      });
      return;
    }

    const statsMap = getStatsMapFromState(state);
    const chosenStart =
      startAlbumId && playableIds.includes(startAlbumId)
        ? startAlbumId
        : pl.cursorAlbumId && playableIds.includes(pl.cursorAlbumId)
          ? pl.cursorAlbumId
          : undefined;

    const targetMinutes = state.settings.sessionDurationMinutes;
    const playedInCycleIds =
      pl.rotationMode === "shuffle"
        ? new Set(state.shuffleCycles[playlistId] ?? [])
        : undefined;
    const queue = buildRotationQueue(playableIds, pl.rotationMode, statsMap, {
      startAlbumId: chosenStart,
      albumTiers: pl.albumTiers,
      albumRoles: pl.albumRoles,
      albumAxes: pl.albumAxes,
      albumsById: albumMap,
      sessionDurationMinutes: targetMinutes,
      playedInCycleIds,
    });
    if (queue.length === 0) return;

    const sessionBlock: ActiveSessionBlock | null =
      targetMinutes && targetMinutes > 0
        ? {
            targetMinutes,
            estimatedSeconds: estimateQueueDurationSeconds(queue, albumMap),
            blockAlbumIds: [...queue],
            poolAlbumIds: [...playableIds],
            poolLabel: poolLabel?.trim() || pl.name,
            playlistId,
            startedAtMs: Date.now(),
            elapsedPlayedSeconds: 0,
            phase: "active",
          }
        : null;

    storeTimers.clearAutoSkip();
    set({
      rotationQueue: queue,
      rotationPlaylistId: playlistId,
      rotationScopeLabel: poolLabel?.trim() || pl.name,
      sessionBlock,
      sessionEndAlert: null,
      consecutiveErrorSkips: 0,
      rapidEndStreak: 0,
    });
    void beginPlaybackSession(get, set, queue[0], playlistId);
  },

  startCustomRotation: (
    albumIds,
    startAlbumId,
    mode = "dusty-first",
    poolLabel = "Current view",
  ) => {
    const state = get();
    const albumMap = new Map(state.albums.map((a) => [a.id, a]));
    const playableIds = Array.from(
      new Set(
        albumIds.filter((id) => {
          const alb = albumMap.get(id);
          return alb ? isAlbumPlayable(alb) : false;
        }),
      ),
    );
    if (playableIds.length === 0) {
      set({
        syncNotice: "No linked YouTube albums in the filtered view yet.",
      });
      return;
    }

    const statsMap = getStatsMapFromState(state);
    const targetMinutes = state.settings.sessionDurationMinutes;
    const queue = buildRotationQueue(playableIds, mode, statsMap, {
      startAlbumId,
      albumsById: albumMap,
      sessionDurationMinutes: targetMinutes,
    });
    if (queue.length === 0) return;

    const sessionBlock: ActiveSessionBlock | null =
      targetMinutes && targetMinutes > 0
        ? {
            targetMinutes,
            estimatedSeconds: estimateQueueDurationSeconds(queue, albumMap),
            blockAlbumIds: [...queue],
            poolAlbumIds: [...playableIds],
            poolLabel: poolLabel.trim() || "Current view",
            playlistId: null,
            startedAtMs: Date.now(),
            elapsedPlayedSeconds: 0,
            phase: "active",
          }
        : null;

    storeTimers.clearAutoSkip();
    set({
      rotationQueue: queue,
      rotationPlaylistId: null,
      rotationScopeLabel: poolLabel.trim() || "Current view",
      sessionBlock,
      sessionEndAlert: null,
      consecutiveErrorSkips: 0,
      rapidEndStreak: 0,
    });
    void beginPlaybackSession(get, set, queue[0], null);
  },

  playAlbumFromContext: (albumId, playlistId, subsetAlbumIds, poolLabel) => {
    const state = get();
    const album = state.albums.find((a) => a.id === albumId);
    if (!album || !isAlbumPlayable(album)) {
      set({
        syncNotice: album
          ? `"${album.title}" needs a YouTube or SoundCloud URL before playback.`
          : "Album not found.",
      });
      return;
    }

    if (playlistId) {
      const pl = state.playlists.find((p) => p.id === playlistId);
      if (pl && pl.albumIds.includes(albumId)) {
        get().startPlaylistRotation(
          playlistId,
          albumId,
          subsetAlbumIds,
          poolLabel,
        );
        return;
      }
    }

    if (
      subsetAlbumIds &&
      subsetAlbumIds.includes(albumId) &&
      subsetAlbumIds.length > 1
    ) {
      get().startCustomRotation(
        subsetAlbumIds,
        albumId,
        state.activeView === "dusty" ? "dusty-first" : "sequential",
        poolLabel ??
          (state.activeView === "dusty" ? "Rediscover" : "All Albums"),
      );
      return;
    }

    storeTimers.clearAutoSkip();
    const targetPlaylistId = playlistId ?? null;
    set({
      rotationQueue: [albumId],
      rotationPlaylistId: targetPlaylistId,
      rotationScopeLabel: poolLabel?.trim() || null,
      sessionBlock: null,
      sessionEndAlert: null,
      consecutiveErrorSkips: 0,
      rapidEndStreak: 0,
    });
    void beginPlaybackSession(get, set, albumId, targetPlaylistId);
  },

  selectQueueAlbum: (albumId) => {
    const state = get();
    const album = state.albums.find((a) => a.id === albumId);
    if (!album || !isAlbumPlayable(album)) {
      set({
        syncNotice: album
          ? `"${album.title}" needs a YouTube or SoundCloud URL before playback.`
          : "Album not found.",
      });
      return;
    }
    storeTimers.clearAutoSkip();
    set({
      consecutiveErrorSkips: 0,
      rapidEndStreak: 0,
    });
    void beginPlaybackSession(get, set, albumId, state.rotationPlaylistId);
  },

  queueAlbumNext: (albumId) => {
    const album = get().albums.find((a) => a.id === albumId);
    if (!album || !isAlbumPlayable(album)) {
      set({
        syncNotice:
          "Link a YouTube or SoundCloud URL to queue this album for playback.",
      });
      return;
    }
    set((state) => {
      if (!state.currentAlbumId) {
        return { rotationQueue: [albumId] };
      }
      const filtered = state.rotationQueue.filter((id) => id !== albumId);
      const currentIdx = filtered.indexOf(state.currentAlbumId);
      if (currentIdx === -1) {
        return { rotationQueue: [state.currentAlbumId, albumId, ...filtered] };
      }
      const next = [
        ...filtered.slice(0, currentIdx + 1),
        albumId,
        ...filtered.slice(currentIdx + 1),
      ];
      return { rotationQueue: next };
    });
  },

  reorderRotationQueue: (orderedAlbumIds) => {
    set((state) => {
      const existingSet = new Set(state.rotationQueue);
      const next: string[] = [];
      const seen = new Set<string>();
      for (const id of orderedAlbumIds) {
        if (!existingSet.has(id) || seen.has(id)) continue;
        seen.add(id);
        next.push(id);
      }
      for (const id of state.rotationQueue) {
        if (!seen.has(id)) {
          seen.add(id);
          next.push(id);
        }
      }
      return { rotationQueue: next };
    });
  },

  moveRotationQueueAlbum: (albumId, direction) => {
    set((state) => {
      const idx = state.rotationQueue.indexOf(albumId);
      if (idx === -1) return {};
      const targetIdx = direction === "up" ? idx - 1 : idx + 1;
      if (targetIdx < 0 || targetIdx >= state.rotationQueue.length) return {};
      const next = [...state.rotationQueue];
      [next[idx], next[targetIdx]] = [next[targetIdx], next[idx]];
      return { rotationQueue: next };
    });
  },

  removeFromRotationQueue: (albumId) => {
    set((state) => {
      if (!state.rotationQueue.includes(albumId)) return {};
      const nextQueue = state.rotationQueue.filter((id) => id !== albumId);
      const nextSessionBlock = state.sessionBlock
        ? {
            ...state.sessionBlock,
            blockAlbumIds: state.sessionBlock.blockAlbumIds.filter(
              (id) => id !== albumId,
            ),
          }
        : null;
      return {
        rotationQueue: nextQueue,
        sessionBlock: nextSessionBlock,
      };
    });
  },

  stepRotation: async (direction, markCurrentCompleted = false) => {
    storeTimers.clearAutoSkip();
    const state = get();
    set({ consecutiveErrorSkips: 0, rapidEndStreak: 0 });
    if (markCurrentCompleted && state.activeSessionEventId) {
      const currentEv = state.history.find(
        (h) => h.id === state.activeSessionEventId,
      );
      if (currentEv) {
        const finished: PlaybackEvent = {
          ...currentEv,
          endedAt: new Date().toISOString(),
          completed: true,
        };
        set((s) => ({
          history: s.history.map((h) => (h.id === finished.id ? finished : h)),
        }));
        await putPlaybackEvent(finished);
        await recordShuffleCyclePlay(
          get,
          set,
          state.rotationPlaylistId,
          finished.albumId,
        );
      }
    }

    if (direction === "next" && markCurrentCompleted) {
      const rolledOver = await maybeRolloverSessionBlock(get, set, 0, {
        ignoreAutoAdvanceOff: true,
      });
      if (rolledOver) return;
    }

    const latest = get();
    const nextId = getAdjacentQueueAlbum(
      latest.rotationQueue,
      latest.currentAlbumId,
      direction,
    );
    if (!nextId) return;
    await beginPlaybackSession(get, set, nextId, latest.rotationPlaylistId);
  },

  recordPlaybackTick: async ({
    secondsDelta,
    trackIndex,
    trackTimeSeconds,
    totalTracks,
    trackDurationSeconds,
  }) => {
    const state = get();
    set({
      currentTrackIndex: trackIndex,
      currentTimeSeconds: trackTimeSeconds,
      totalTracks,
      trackDurationSeconds,
    });

    const evId = state.activeSessionEventId;
    if (!evId) return;

    const currentEv = state.history.find((h) => h.id === evId);
    if (!currentEv) return;

    const updated: PlaybackEvent = {
      ...currentEv,
      durationPlayedSeconds:
        currentEv.durationPlayedSeconds + Math.max(0, secondsDelta),
      lastTrackIndex: trackIndex,
      lastTrackTimeSeconds: Math.floor(trackTimeSeconds),
      endedAt: new Date().toISOString(),
    };

    set((s) => ({
      history: s.history.map((h) => (h.id === evId ? updated : h)),
      ...(s.sessionBlock?.phase === "active" && secondsDelta > 0
        ? {
            sessionBlock: {
              ...s.sessionBlock,
              elapsedPlayedSeconds:
                s.sessionBlock.elapsedPlayedSeconds + secondsDelta,
            },
          }
        : {}),
      ...(updated.durationPlayedSeconds >= MIN_REAL_PLAY_SECONDS &&
      s.rapidEndStreak > 0
        ? { rapidEndStreak: 0 }
        : {}),
    }));

    if (storeTimers.shouldWriteHistory(10_000)) {
      await putPlaybackEvent(updated);
      scheduleAutoDiskSync(get, "history");
    }
  },

  handleAlbumEnded: async () => {
    storeTimers.clearAutoSkip();
    const state = get();
    let playedSeconds = 0;
    if (state.activeSessionEventId) {
      const currentEv = state.history.find(
        (h) => h.id === state.activeSessionEventId,
      );
      if (currentEv) {
        playedSeconds = currentEv.durationPlayedSeconds || 0;
        const completedEv: PlaybackEvent = {
          ...currentEv,
          endedAt: new Date().toISOString(),
          completed: true,
        };
        set((s) => ({
          history: s.history.map((h) =>
            h.id === completedEv.id ? completedEv : h,
          ),
        }));
        await putPlaybackEvent(completedEv);
        scheduleAutoDiskSync(get, "history");
      }
    }

    const latestAfterEnd = get();
    const nextRapidStreak =
      playedSeconds >= MIN_REAL_PLAY_SECONDS
        ? 0
        : latestAfterEnd.rapidEndStreak + 1;

    if (
      playedSeconds >= MIN_REAL_PLAY_SECONDS &&
      latestAfterEnd.currentAlbumId &&
      latestAfterEnd.rotationPlaylistId
    ) {
      await recordShuffleCyclePlay(
        get,
        set,
        latestAfterEnd.rotationPlaylistId,
        latestAfterEnd.currentAlbumId,
      );
    }

    const latest = get();

    if (nextRapidStreak >= MAX_RAPID_END_STREAK) {
      set({
        isPlaying: false,
        rapidEndStreak: 0,
        syncNotice: "Auto-advance paused after consecutive instant endings.",
      });
      return;
    }

    const rolledOver = await maybeRolloverSessionBlock(
      get,
      set,
      nextRapidStreak,
    );
    if (rolledOver) return;

    if (
      !latest.settings.autoAdvanceOnAlbumEnd ||
      latest.rotationQueue.length <= 1
    ) {
      set({ isPlaying: false, rapidEndStreak: nextRapidStreak });
      return;
    }

    const nextHealthyId = findNextHealthyQueueAlbum(latest);
    if (!nextHealthyId) {
      set({
        isPlaying: false,
        rapidEndStreak: 0,
        syncNotice:
          "Auto-advance paused: no healthy playable albums remain in queue.",
      });
      return;
    }

    set({ rapidEndStreak: nextRapidStreak });
    await beginPlaybackSession(
      get,
      set,
      nextHealthyId,
      latest.rotationPlaylistId,
    );
  },

  setPlayingState: (isPlaying) => {
    if (!isPlaying) {
      storeTimers.clearAutoSkip();
    }
    set((state) => ({
      isPlaying,
      consecutiveErrorSkips: isPlaying ? 0 : state.consecutiveErrorSkips,
    }));
  },

  setPlayerError: async (message, errorCode) => {
    storeTimers.clearAutoSkip();
    const state = get();
    if (!message) {
      set({ playerError: null, consecutiveErrorSkips: 0 });
      return;
    }

    set({ playerError: message });
    const failedAlbumId = state.currentAlbumId;
    if (!failedAlbumId) return;

    await get().markAlbumLinkStatus(failedAlbumId, "error", errorCode);
    const latest = get();
    if (latest.currentAlbumId !== failedAlbumId) return;

    if (
      !latest.settings.autoSkipErrorAlbums ||
      latest.rotationQueue.length <= 1
    ) {
      set({ isPlaying: false });
      return;
    }

    const nextStreak = latest.consecutiveErrorSkips + 1;
    const maxSkips = Math.min(
      MAX_CONSECUTIVE_ERROR_SKIPS,
      latest.rotationQueue.length - 1,
    );
    const nextHealthyId = findNextHealthyQueueAlbum(latest);

    if (!nextHealthyId || nextStreak > maxSkips) {
      set({
        isPlaying: false,
        consecutiveErrorSkips: 0,
        syncNotice: "Auto-skip stopped after consecutive playback errors.",
      });
      return;
    }

    set({ consecutiveErrorSkips: nextStreak });
    storeTimers.scheduleAutoSkip(AUTO_SKIP_DELAY_MS, () => {
      const current = get();
      if (
        current.currentAlbumId !== failedAlbumId ||
        !current.settings.autoSkipErrorAlbums
      ) {
        return;
      }
      const targetId = findNextHealthyQueueAlbum(current);
      if (!targetId) {
        set({
          isPlaying: false,
          consecutiveErrorSkips: 0,
          syncNotice: "Auto-skip stopped after consecutive playback errors.",
        });
        return;
      }
      void beginPlaybackSession(
        get,
        set,
        targetId,
        current.rotationPlaylistId,
      );
    });
  },

  markAlbumPlayed: async (albumId, playlistId) => {
    const album = get().albums.find((a) => a.id === albumId);
    if (!album) return;
    const now = new Date().toISOString();
    const event: PlaybackEvent = {
      id: generateId("play"),
      albumId,
      ...(playlistId ? { playlistId } : {}),
      startedAt: now,
      endedAt: now,
      durationPlayedSeconds: album.durationSeconds ?? 0,
      completed: true,
    };
    set((state) => ({
      history: [event, ...state.history],
      syncNotice: `Marked "${album.title}" as played.`,
    }));
    await putPlaybackEvent(event);
    await recordShuffleCyclePlay(get, set, playlistId, albumId);
    scheduleAutoDiskSync(get, "history");
  },

  clearPlaybackHistory: async () => {
    set({ history: [], activeSessionEventId: null });
    await clearAllHistoryRecords();
    scheduleAutoDiskSync(get, "history");
  },
});
