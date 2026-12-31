import { create } from "zustand";
import {
  DEFAULT_SELECTED_PLAYLIST_ID,
  buildDefaultLibrary,
} from "../data/defaultLibrary";
import {
  clearAllHistoryRecords,
  deleteAlbumRecords,
  deletePlaylistRecord,
  deleteSavedQueryRecord,
  loadFileHandleFromDb,
  loadPersistedState,
  markDefaultsSeeded,
  putAlbum,
  putPlaybackEvent,
  putPlaylist,
  putSavedQuery,
  replaceLibraryCollections,
  saveFileHandleToDb,
  savePlaylistOrderToDb,
  saveRemoteSyncConfigToDb,
  saveSettingsToDb,
  saveShuffleCyclesToDb,
  saveSyncMetaToDb,
  saveUiStateToDb,
  type PersistedUiState,
  type ShuffleCycleStateMap,
  type SyncMetadata,
} from "../db/indexedDb";
import { applyPlaylistOrder } from "../rotation/dragReorder";
import {
  computeAlbumPlaybackStats,
  getOrderedPlaylistSections,
  getOrphanedAlbums,
  getPlaylistDeletionImpact,
  reorderPlaylistBySectionOrder,
  type AlbumPlaybackStats,
} from "../rotation/filter";
import {
  buildRotationQueue,
  estimateQueueDurationSeconds,
  formatSessionDurationLabel,
  getAdjacentQueueAlbum,
  moveAlbumInList,
  moveAlbumToEdge,
  reorderPlaylistAlbums,
} from "../rotation/scheduler";
import { normalizeSkippedTrackUrls } from "../rotation/skipTracks";
import {
  applySinglePlaylistDocument,
  buildLibraryDocument,
  mergeLibraries,
  parseLibraryText,
  serializeLibrary,
  type MergeSummary,
  type SinglePlaylistImportMode,
} from "../sync/codec";
import {
  checkDiskFileModified,
  ensureFilePermission,
  inferFormatFromFileName,
  pickExistingLibraryFile,
  pickNewLibraryFile,
  queryFilePermission,
  readLibraryFile,
  writeLibraryFile,
  type ExtendedFileSystemFileHandle,
} from "../sync/fileAccess";
import {
  checkGitHubModified,
  checkLocalHelperModified,
  fetchGitHubLibrary,
  fetchLocalHelperLibrary,
  pushGitHubLibrary,
  pushLocalHelperLibrary,
  validateGitHubSyncInput,
  validateLocalHelperUrl,
  type GitHubSyncMeta,
  type LocalHelperSyncMeta,
  type RemoteSyncConfig,
} from "../sync/remoteSync";
import {
  DEFAULT_ALBUM_SETTINGS,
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
  type AlbumKind,
  type AlbumLinkStatus,
  type AlbumRecord,
  type AlbumSettings,
  type ExternalPlatformLinks,
  type GenrePlaylist,
  type LibraryDocument,
  type PlaybackEvent,
  type PlaylistArcRole,
  type ReferenceLink,
  type RotationMode,
  type RotationTier,
  type SavedTagQuery,
  type SeasonSlot,
  type TempoPace,
  type TimeSlot,
  type VocalPresence,
} from "../types/schema";
import { parseSoundCloudInput } from "../soundcloud/widgetApi";
import {
  deriveFallbackCoverUrl,
  parseYouTubeInput,
} from "../youtube/urlParser";

export type ActiveView = "playlist" | "all" | "dusty" | "history";

const UI_STATE_STORAGE_KEY = "woundup:album:ui-state";
const VALID_ACTIVE_VIEWS: ReadonlySet<string> = new Set([
  "playlist",
  "all",
  "dusty",
  "history",
]);

function readLocalUiState(): PersistedUiState | undefined {
  if (typeof window === "undefined") return undefined;
  try {
    const raw = window.localStorage.getItem(UI_STATE_STORAGE_KEY);
    if (!raw) return undefined;
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object") return undefined;
    const rec = parsed as Record<string, unknown>;
    return {
      activeView:
        typeof rec.activeView === "string" &&
        VALID_ACTIVE_VIEWS.has(rec.activeView)
          ? (rec.activeView as ActiveView)
          : undefined,
      selectedPlaylistId:
        typeof rec.selectedPlaylistId === "string" ||
        rec.selectedPlaylistId === null
          ? rec.selectedPlaylistId
          : undefined,
    };
  } catch {
    return undefined;
  }
}

function persistUiNavigation(
  activeView: ActiveView,
  selectedPlaylistId: string | null,
): void {
  const payload: PersistedUiState = { activeView, selectedPlaylistId };
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(
        UI_STATE_STORAGE_KEY,
        JSON.stringify(payload),
      );
    } catch {
      // ignore storage quota / private mode failures
    }
  }
  void saveUiStateToDb(payload).catch(() => undefined);
}

/** Restores the last viewed playlist/view when still valid, falling back gracefully if deleted. */
export function resolveRestoredNavigation(
  saved: PersistedUiState | null | undefined,
  playlists: readonly GenrePlaylist[],
): { activeView: ActiveView; selectedPlaylistId: string | null } {
  const firstPlaylistId = playlists[0]?.id ?? null;
  const savedPlaylistId =
    saved?.selectedPlaylistId &&
    playlists.some((p) => p.id === saved.selectedPlaylistId)
      ? saved.selectedPlaylistId
      : null;

  const selectedPlaylistId = savedPlaylistId ?? firstPlaylistId;
  const rawView = saved?.activeView;
  const validView =
    rawView && VALID_ACTIVE_VIEWS.has(rawView)
      ? (rawView as ActiveView)
      : undefined;

  if (validView && validView !== "playlist") {
    return { activeView: validView, selectedPlaylistId };
  }

  return {
    activeView: selectedPlaylistId ? "playlist" : "all",
    selectedPlaylistId,
  };
}

export interface TagFilterState {
  searchText: string;
  includeAll: string[];
  includeAny: string[];
  exclude: string[];
}

const EMPTY_TAG_FILTER: TagFilterState = {
  searchText: "",
  includeAll: [],
  includeAny: [],
  exclude: [],
};

export interface ActiveSessionBlock {
  targetMinutes: number;
  estimatedSeconds: number;
  blockAlbumIds: string[];
  poolAlbumIds: string[];
  poolLabel: string;
  playlistId: string | null;
  startedAtMs: number;
  elapsedPlayedSeconds: number;
  phase: "active" | "ended-shuffle";
}

interface AlbumStoreState {
  hydrated: boolean;
  albums: AlbumRecord[];
  playlists: GenrePlaylist[];
  savedQueries: SavedTagQuery[];
  history: PlaybackEvent[];
  settings: AlbumSettings;
  syncMeta: SyncMetadata;
  remoteSync: RemoteSyncConfig;
  linkedFileHandle: ExtendedFileSystemFileHandle | null;
  diskNeedsReconnect: boolean;
  diskModifiedExternally: boolean;
  localHelperModifiedExternally: boolean;
  githubModifiedExternally: boolean;
  syncNotice: string | null;

  activeView: ActiveView;
  selectedPlaylistId: string | null;
  tagFilter: TagFilterState;

  rotationQueue: string[];
  rotationPlaylistId: string | null;
  rotationScopeLabel: string | null;
  shuffleCycles: ShuffleCycleStateMap;
  sessionBlock: ActiveSessionBlock | null;
  sessionEndAlert: string | null;
  currentAlbumId: string | null;
  isPlaying: boolean;
  currentTrackIndex: number;
  totalTracks: number;
  currentTimeSeconds: number;
  trackDurationSeconds: number;
  activeSessionEventId: string | null;
  playbackNonce: number;
  playerError: string | null;
  consecutiveErrorSkips: number;
  rapidEndStreak: number;
  isOnline: boolean;

  // Actions
  hydrate: () => Promise<void>;
  setActiveView: (view: ActiveView, playlistId?: string | null) => void;
  setSyncNotice: (msg: string | null) => void;
  dismissSessionEndAlert: () => void;
  resetPlaylistShuffleCycle: (playlistId: string) => Promise<void>;
  setOnlineStatus: (online: boolean) => void;

  // Playlists
  createPlaylist: (input: {
    name: string;
    description: string;
    tags: string[];
    rotationMode: RotationMode;
    albumIds?: string[];
    sectionOrder?: string[];
    timeSlot?: TimeSlot;
    season?: SeasonSlot;
    referenceLinks?: ReferenceLink[];
  }) => Promise<GenrePlaylist>;
  updatePlaylist: (
    id: string,
    patch: Partial<
      Pick<
        GenrePlaylist,
        | "name"
        | "description"
        | "tags"
        | "rotationMode"
        | "sectionOrder"
        | "timeSlot"
        | "season"
        | "referenceLinks"
      >
    > & {
      sectionRenames?: Record<string, string>;
      removedSections?: string[];
    },
  ) => Promise<void>;
  deletePlaylist: (
    id: string,
    options?: { removeOrphanedAlbums?: boolean },
  ) => Promise<void>;
  addDefaultPlaylist: (playlistId: string) => Promise<boolean>;
  reorderPlaylists: (orderedIds: string[]) => Promise<void>;
  addAlbumToPlaylist: (
    playlistId: string,
    albumId: string,
    position?: "top" | "bottom",
  ) => Promise<void>;
  removeAlbumFromPlaylist: (
    playlistId: string,
    albumId: string,
  ) => Promise<void>;
  movePlaylistAlbum: (
    playlistId: string,
    fromIndex: number,
    toIndex: number,
  ) => Promise<void>;
  movePlaylistAlbumEdge: (
    playlistId: string,
    albumId: string,
    edge: "top" | "bottom",
  ) => Promise<void>;
  reorderPlaylistByStrategy: (
    playlistId: string,
    strategy:
      | "dusty"
      | "least-played"
      | "alpha"
      | "shuffle"
      | "energy-arc"
      | "energy-ramp"
      | "sonic-drift"
      | "chronological",
  ) => Promise<void>;
  setPlaylistAlbumTier: (
    playlistId: string,
    albumId: string,
    tier: RotationTier,
  ) => Promise<void>;
  setPlaylistAlbumRole: (
    playlistId: string,
    albumId: string,
    role?: PlaylistArcRole,
  ) => Promise<void>;
  setPlaylistAlbumSection: (
    playlistId: string,
    albumId: string,
    section: string | null,
  ) => Promise<void>;
  setPlaylistAlbumOrder: (
    playlistId: string,
    nextAlbumIds: string[],
    sectionUpdate?: { albumId: string; section: string | null },
  ) => Promise<void>;
  movePlaylistSection: (
    playlistId: string,
    sectionName: string,
    direction: "up" | "down",
  ) => Promise<void>;

  // Albums
  upsertAlbum: (
    input: {
      id?: string;
      title: string;
      artist: string;
      year?: number;
      kind?: AlbumKind;
      youtubePlaylistId?: string;
      youtubeVideoId?: string;
      soundcloudUrl?: string;
      externalLinks?: ExternalPlatformLinks;
      sourceUrl?: string;
      coverUrl?: string;
      tags: string[];
      notes?: string;
      energy?: number;
      valence?: number;
      pace?: TempoPace;
      vocalStyle?: VocalPresence;
      label?: string;
      origin?: string;
      producers?: string[];
      influences?: string[];
      moods?: string[];
      textures?: string[];
      themes?: string[];
      trackCount?: number;
      durationSeconds?: number;
    },
    assignToPlaylistIds?: string[],
  ) => Promise<AlbumRecord>;
  linkAlbumToYouTubeUrl: (
    albumId: string,
    rawUrlOrId: string,
  ) => Promise<{ ok: boolean; error?: string; targetAlbumId?: string }>;
  deleteAlbum: (albumId: string) => Promise<void>;
  cleanOrphanedAlbums: () => Promise<number>;
  clearLibrary: () => Promise<void>;
  markAlbumLinkStatus: (
    albumId: string,
    status: AlbumLinkStatus,
    errorCode?: number,
  ) => Promise<void>;
  markAlbumPlayed: (albumId: string, playlistId?: string | null) => Promise<void>;

  // Tag Filters & Saved Queries
  setTagFilter: (patch: Partial<TagFilterState>) => void;
  cycleTagFilter: (
    tag: string,
    target?: "includeAll" | "includeAny" | "exclude",
  ) => void;
  clearTagFilter: () => void;
  saveCurrentTagQuery: (name: string, description?: string) => Promise<void>;
  applySavedTagQuery: (queryId: string) => void;
  deleteSavedTagQuery: (queryId: string) => Promise<void>;

  // Rotation & Player
  startPlaylistRotation: (
    playlistId: string,
    startAlbumId?: string,
    subsetAlbumIds?: string[],
    poolLabel?: string,
  ) => void;
  startCustomRotation: (
    albumIds: string[],
    startAlbumId?: string,
    mode?: RotationMode,
    poolLabel?: string,
  ) => void;
  playAlbumFromContext: (
    albumId: string,
    playlistId?: string | null,
    subsetAlbumIds?: string[],
    poolLabel?: string,
  ) => void;
  selectQueueAlbum: (albumId: string) => void;
  queueAlbumNext: (albumId: string) => void;
  reorderRotationQueue: (orderedAlbumIds: string[]) => void;
  moveRotationQueueAlbum: (albumId: string, direction: "up" | "down") => void;
  removeFromRotationQueue: (albumId: string) => void;
  stepRotation: (
    direction: "next" | "prev",
    markCurrentCompleted?: boolean,
  ) => Promise<void>;
  recordPlaybackTick: (payload: {
    secondsDelta: number;
    trackIndex: number;
    trackTimeSeconds: number;
    totalTracks: number;
    trackDurationSeconds: number;
  }) => Promise<void>;
  handleAlbumEnded: () => Promise<void>;
  setPlayingState: (isPlaying: boolean) => void;
  setPlayerError: (message: string | null, errorCode?: number) => Promise<void>;
  clearPlaybackHistory: () => Promise<void>;

  // Settings & Sync
  updateSettings: (patch: Partial<AlbumSettings>) => Promise<void>;
  importLibraryDocument: (
    doc: LibraryDocument,
    mode: "merge" | "replace",
    includeIncomingHistory?: boolean,
    skipAutoSync?: boolean,
  ) => Promise<MergeSummary>;
  importSinglePlaylistDocument: (
    targetPlaylistId: string,
    doc: LibraryDocument,
    mode?: SinglePlaylistImportMode,
  ) => Promise<{ updatedPlaylist: GenrePlaylist; summary: MergeSummary }>;
  linkExistingDiskFile: () => Promise<MergeSummary | null>;
  linkNewDiskFile: () => Promise<void>;
  reconnectDiskFile: () => Promise<void>;
  unlinkDiskFile: () => Promise<void>;
  syncFromDisk: (mode?: "merge" | "replace") => Promise<MergeSummary | null>;
  syncToDisk: (options?: { force?: boolean }) => Promise<boolean>;
  connectLocalHelper: (input: {
    url: string;
    token: string;
    autoSync: boolean;
  }) => Promise<{ summary: MergeSummary | null; createdFile: boolean }>;
  disconnectLocalHelper: () => Promise<void>;
  updateLocalHelperOptions: (patch: { autoSync?: boolean }) => Promise<void>;
  pullFromLocalHelper: (
    mode?: "merge" | "replace",
  ) => Promise<MergeSummary | null>;
  pushToLocalHelper: (options?: { force?: boolean }) => Promise<boolean>;
  connectGitHubSync: (input: {
    owner: string;
    repo: string;
    branch: string;
    path: string;
    token: string;
    autoSync: boolean;
  }) => Promise<{ summary: MergeSummary | null; createdFile: boolean }>;
  disconnectGitHubSync: () => Promise<void>;
  updateGitHubSyncOptions: (patch: { autoSync?: boolean }) => Promise<void>;
  pullFromGitHub: (mode?: "merge" | "replace") => Promise<MergeSummary | null>;
  pushToGitHub: (options?: { force?: boolean }) => Promise<boolean>;
  checkDiskForExternalChanges: () => Promise<boolean>;
}

let autoSyncTimer: ReturnType<typeof setTimeout> | null = null;
let autoLocalHelperTimer: ReturnType<typeof setTimeout> | null = null;
let autoGitHubSyncTimer: ReturnType<typeof setTimeout> | null = null;
let lastGitHubCheckMs = 0;
let autoSkipTimer: ReturnType<typeof setTimeout> | null = null;
let lastHistoryWriteMs = 0;

const MAX_CONSECUTIVE_ERROR_SKIPS = 5;
const MAX_RAPID_END_STREAK = 3;
const AUTO_SKIP_DELAY_MS = 1000;
const MIN_REAL_PLAY_SECONDS = 5;

function clearAutoSkipTimer() {
  if (autoSkipTimer) {
    clearTimeout(autoSkipTimer);
    autoSkipTimer = null;
  }
}

function findNextHealthyQueueAlbum(
  state: Pick<AlbumStoreState, "rotationQueue" | "currentAlbumId" | "albums">,
): string | null {
  const { rotationQueue, currentAlbumId, albums } = state;
  if (rotationQueue.length <= 1) return null;
  const albumMap = new Map(albums.map((a) => [a.id, a]));
  const startIdx = currentAlbumId ? rotationQueue.indexOf(currentAlbumId) : -1;
  const baseIdx = startIdx === -1 ? 0 : startIdx;

  for (let offset = 1; offset < rotationQueue.length; offset++) {
    const candidateId =
      rotationQueue[(baseIdx + offset) % rotationQueue.length];
    if (candidateId === currentAlbumId) continue;
    const alb = albumMap.get(candidateId);
    if (alb && isAlbumPlayable(alb) && alb.linkStatus !== "error") {
      return candidateId;
    }
  }
  return null;
}

function sanitizeReferenceLinks(
  links?: ReferenceLink[],
): ReferenceLink[] | undefined {
  if (!links || links.length === 0) return undefined;
  const clean: ReferenceLink[] = [];
  for (const link of links) {
    const safeUrl = sanitizeHttpUrl(link.url);
    if (!safeUrl) continue;
    clean.push({
      label: link.label?.trim() || safeUrl,
      url: safeUrl,
    });
  }
  return clean.length > 0 ? clean : undefined;
}

function scheduleAutoDiskSync(
  get: () => AlbumStoreState,
  reason: "library" | "history",
) {
  const state = get();
  if (reason === "history" && !state.settings.includeHistoryInSyncFile) return;

  if (
    state.linkedFileHandle &&
    !state.diskNeedsReconnect &&
    !state.diskModifiedExternally &&
    state.syncMeta.autoSyncOnSave
  ) {
    if (autoSyncTimer) clearTimeout(autoSyncTimer);
    autoSyncTimer = setTimeout(() => {
      void get().syncToDisk().catch(() => {
        // Surfaced via syncNotice if permission lapses
      });
    }, 600);
  }

  const helper = state.remoteSync?.localHelper;
  if (
    helper?.enabled &&
    helper.autoSync &&
    !state.localHelperModifiedExternally
  ) {
    if (autoLocalHelperTimer) clearTimeout(autoLocalHelperTimer);
    autoLocalHelperTimer = setTimeout(() => {
      void get().pushToLocalHelper().catch(() => {
        // Local helper may be offline; user can push manually later
      });
    }, 600);
  }

  const gh = state.remoteSync?.github;
  if (gh?.enabled && gh.autoSync && !state.githubModifiedExternally) {
    if (autoGitHubSyncTimer) clearTimeout(autoGitHubSyncTimer);
    autoGitHubSyncTimer = setTimeout(() => {
      void get().pushToGitHub().catch(() => {
        // Surfaced on manual push if offline or token expired
      });
    }, 2500);
  }
}

function getStatsMapFromState(
  state: Pick<AlbumStoreState, "albums" | "history" | "settings">,
): Map<string, AlbumPlaybackStats> {
  return computeAlbumPlaybackStats(
    state.albums,
    state.history,
    state.settings.dustyThresholdDays,
  );
}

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

function applyAlbumRemoval(
  state: AlbumStoreState,
  removedIdSet: ReadonlySet<string>,
  candidatePlaylists: GenrePlaylist[],
) {
  const touchedPlaylists: GenrePlaylist[] = [];
  const playlists = candidatePlaylists.map((pl) => {
    if (!pl.albumIds.some((id) => removedIdSet.has(id))) return pl;
    const nextTiers = pl.albumTiers ? { ...pl.albumTiers } : undefined;
    const nextSections = pl.albumSections ? { ...pl.albumSections } : undefined;
    for (const removedId of removedIdSet) {
      if (nextTiers) delete nextTiers[removedId];
      if (nextSections) delete nextSections[removedId];
    }
    const updated: GenrePlaylist = {
      ...pl,
      albumIds: pl.albumIds.filter((id) => !removedIdSet.has(id)),
      albumTiers:
        nextTiers && Object.keys(nextTiers).length > 0 ? nextTiers : undefined,
      albumSections:
        nextSections && Object.keys(nextSections).length > 0
          ? nextSections
          : undefined,
      cursorAlbumId:
        pl.cursorAlbumId && removedIdSet.has(pl.cursorAlbumId)
          ? undefined
          : pl.cursorAlbumId,
      updatedAt: new Date().toISOString(),
    };
    touchedPlaylists.push(updated);
    return updated;
  });

  const currentWasRemoved = Boolean(
    state.currentAlbumId && removedIdSet.has(state.currentAlbumId),
  );
  if (currentWasRemoved) {
    clearAutoSkipTimer();
  }

  return {
    albums: state.albums.filter((a) => !removedIdSet.has(a.id)),
    playlists,
    touchedPlaylists,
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

export const useAlbumStore = create<AlbumStoreState>((set, get) => ({
  hydrated: false,
  albums: [],
  playlists: [],
  savedQueries: [],
  history: [],
  settings: DEFAULT_ALBUM_SETTINGS,
  syncMeta: {},
  remoteSync: {},
  linkedFileHandle: null,
  diskNeedsReconnect: false,
  diskModifiedExternally: false,
  localHelperModifiedExternally: false,
  githubModifiedExternally: false,
  syncNotice: null,

  activeView: "playlist",
  selectedPlaylistId: null,
  tagFilter: EMPTY_TAG_FILTER,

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
  isOnline: typeof navigator !== "undefined" ? navigator.onLine : true,

  hydrate: async () => {
    if (get().hydrated) return;
    try {
      const [persisted, fileHandle] = await Promise.all([
        loadPersistedState(),
        loadFileHandleFromDb().catch(() => null),
      ]);

      const extHandle = fileHandle as ExtendedFileSystemFileHandle | null;
      let diskNeedsReconnect = false;
      let diskModifiedExternally = false;

      if (extHandle) {
        const perm = await queryFilePermission(extHandle, "readwrite");
        if (perm !== "granted") {
          diskNeedsReconnect = true;
        } else {
          try {
            const check = await checkDiskFileModified(
              extHandle,
              persisted.syncMeta.lastFileModifiedMs,
            );
            diskModifiedExternally = check.modified;
          } catch {
            diskNeedsReconnect = true;
          }
        }
      }

      let albums = persisted.albums;
      let playlists = persisted.playlists;
      const isFreshEmptyLibrary =
        !persisted.defaultsSeeded &&
        albums.length === 0 &&
        playlists.length === 0 &&
        persisted.history.length === 0 &&
        !persisted.syncMeta.linkedFileName;

      if (isFreshEmptyLibrary) {
        const defaults = buildDefaultLibrary();
        albums = defaults.albums;
        playlists = defaults.playlists;
        await replaceLibraryCollections({
          albums,
          playlists,
          savedQueries: persisted.savedQueries,
        });
        await markDefaultsSeeded();
      } else if (!persisted.defaultsSeeded) {
        await markDefaultsSeeded();
      }

      const localUi = readLocalUiState();
      const candidateUi: PersistedUiState = isFreshEmptyLibrary
        ? {
            activeView: "playlist",
            selectedPlaylistId: DEFAULT_SELECTED_PLAYLIST_ID,
          }
        : {
            activeView: localUi?.activeView ?? persisted.uiState?.activeView,
            selectedPlaylistId:
              localUi?.selectedPlaylistId !== undefined
                ? localUi.selectedPlaylistId
                : persisted.uiState?.selectedPlaylistId,
          };
      const restoredNav = resolveRestoredNavigation(candidateUi, playlists);
      if (isFreshEmptyLibrary) {
        persistUiNavigation(
          restoredNav.activeView,
          restoredNav.selectedPlaylistId,
        );
      }

      set({
        hydrated: true,
        albums,
        playlists,
        savedQueries: persisted.savedQueries,
        history: persisted.history,
        settings: persisted.settings,
        syncMeta: persisted.syncMeta,
        remoteSync: persisted.remoteSync ?? {},
        shuffleCycles: persisted.shuffleCycles ?? {},
        linkedFileHandle: extHandle,
        diskNeedsReconnect,
        diskModifiedExternally,
        selectedPlaylistId: restoredNav.selectedPlaylistId,
        activeView: restoredNav.activeView,
      });
    } catch {
      set({ hydrated: true });
    }
  },

  setActiveView: (view, playlistId) => {
    const state = get();
    const nextPlaylistId =
      playlistId !== undefined ? playlistId : state.selectedPlaylistId;
    set({
      activeView: view,
      selectedPlaylistId: nextPlaylistId,
    });
    persistUiNavigation(view, nextPlaylistId);
  },

  setSyncNotice: (msg) => set({ syncNotice: msg }),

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
  },

  setOnlineStatus: (online) => set({ isOnline: online }),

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

    const { sectionRenames, removedSections, sectionOrder: patchSectionOrder, ...restPatch } =
      patch;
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
      name: restPatch.name !== undefined ? restPatch.name.trim() : existing.name,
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
      state.selectedPlaylistId === id && !nextSelected ? "all" : state.activeView;

    const nextCycles: ShuffleCycleStateMap = { ...state.shuffleCycles };
    let cycleChanged = false;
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
    const pl = get().playlists.find((p) => p.id === playlistId);
    if (!pl) return;
    const nextTiers = pl.albumTiers ? { ...pl.albumTiers } : undefined;
    if (nextTiers) delete nextTiers[albumId];
    const nextSections = pl.albumSections ? { ...pl.albumSections } : undefined;
    if (nextSections) delete nextSections[albumId];
    const updated: GenrePlaylist = {
      ...pl,
      albumIds: pl.albumIds.filter((id) => id !== albumId),
      albumTiers:
        nextTiers && Object.keys(nextTiers).length > 0 ? nextTiers : undefined,
      albumSections:
        nextSections && Object.keys(nextSections).length > 0
          ? nextSections
          : undefined,
      cursorAlbumId:
        pl.cursorAlbumId === albumId ? undefined : pl.cursorAlbumId,
      updatedAt: new Date().toISOString(),
    };
    set((state) => ({
      playlists: state.playlists.map((p) => (p.id === playlistId ? updated : p)),
    }));
    await putPlaylist(updated);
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
        state.rotationPlaylistId === playlistId && pl.rotationMode === "sequential"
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
        state.rotationPlaylistId === playlistId && pl.rotationMode === "sequential"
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
      label: "label" in input ? input.label?.trim() || undefined : existing?.label,
      origin:
        "origin" in input ? input.origin?.trim() || undefined : existing?.origin,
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

    const mergedExternalLinks = normalizeExternalLinks({
      ...sourceAlbum.externalLinks,
      ...existingTarget?.externalLinks,
    });

    const mergedAlbum: AlbumRecord = {
      ...(existingTarget ?? sourceAlbum),
      id: targetId,
      title: existingTarget?.title || sourceAlbum.title,
      artist:
        existingTarget && existingTarget.artist !== "Unknown Artist"
          ? existingTarget.artist
          : sourceAlbum.artist,
      year: existingTarget?.year ?? sourceAlbum.year,
      kind: existingTarget?.kind ?? sourceAlbum.kind,
      youtubePlaylistId: parsedYt?.youtubePlaylistId,
      youtubeVideoId: parsedYt?.youtubeVideoId,
      soundcloudUrl: parsedSc?.soundcloudUrl,
      externalLinks: mergedExternalLinks,
      sourceUrl: parsedYt ? parsedYt.sourceUrl : parsedSc!.sourceUrl,
      coverUrl: parsedYt
        ? deriveFallbackCoverUrl({
            coverUrl: existingTarget?.coverUrl ?? sourceAlbum.coverUrl,
            youtubeVideoId: parsedYt.youtubeVideoId,
          })
        : (existingTarget?.coverUrl ?? sourceAlbum.coverUrl),
      tags: normalizeTags([
        ...(existingTarget?.tags ?? []),
        ...sourceAlbum.tags,
      ]),
      notes: existingTarget?.notes ?? sourceAlbum.notes,
      linkStatus: "unverified",
      linkErrorCode: undefined,
    };

    const nextAlbums =
      targetId === albumId
        ? state.albums.map((a) => (a.id === albumId ? mergedAlbum : a))
        : existingTarget
          ? state.albums
              .filter((a) => a.id !== albumId)
              .map((a) => (a.id === targetId ? mergedAlbum : a))
          : state.albums.map((a) => (a.id === albumId ? mergedAlbum : a));

    const touchedPlaylists: GenrePlaylist[] = [];
    const nextPlaylists = state.playlists.map((pl) => {
      if (!pl.albumIds.includes(albumId)) return pl;
      const seen = new Set<string>();
      const remappedIds: string[] = [];
      for (const id of pl.albumIds) {
        const mapped = id === albumId ? targetId : id;
        if (!seen.has(mapped)) {
          seen.add(mapped);
          remappedIds.push(mapped);
        }
      }
      let nextTiers = pl.albumTiers ? { ...pl.albumTiers } : undefined;
      if (nextTiers && nextTiers[albumId]) {
        const tier = nextTiers[albumId];
        delete nextTiers[albumId];
        nextTiers[targetId] = nextTiers[targetId] ?? tier;
      }
      if (nextTiers && Object.keys(nextTiers).length === 0) {
        nextTiers = undefined;
      }
      let nextSections = pl.albumSections ? { ...pl.albumSections } : undefined;
      if (nextSections && nextSections[albumId]) {
        const secs = nextSections[albumId];
        delete nextSections[albumId];
        nextSections[targetId] = Array.from(
          new Set([...(nextSections[targetId] ?? []), ...secs]),
        );
      }
      if (nextSections && Object.keys(nextSections).length === 0) {
        nextSections = undefined;
      }
      const updatedPl: GenrePlaylist = {
        ...pl,
        albumIds: remappedIds,
        albumTiers: nextTiers,
        albumSections: nextSections,
        cursorAlbumId:
          pl.cursorAlbumId === albumId ? targetId : pl.cursorAlbumId,
        updatedAt: new Date().toISOString(),
      };
      touchedPlaylists.push(updatedPl);
      return updatedPl;
    });

    const touchedHistory: PlaybackEvent[] = [];
    const nextHistory = state.history.map((ev) => {
      if (ev.albumId !== albumId) return ev;
      const updatedEv = { ...ev, albumId: targetId };
      touchedHistory.push(updatedEv);
      return updatedEv;
    });

    set({
      albums: nextAlbums,
      playlists: nextPlaylists,
      history: nextHistory,
      rotationQueue: state.rotationQueue.map((id) =>
        id === albumId ? targetId : id,
      ),
      currentAlbumId:
        state.currentAlbumId === albumId ? targetId : state.currentAlbumId,
      syncNotice: `Linked "${mergedAlbum.title}" to ${parsedSc ? "SoundCloud" : "YouTube"}.`,
    });

    await putAlbum(mergedAlbum);
    if (targetId !== albumId) {
      await deleteAlbumRecords([albumId]);
    }
    for (const pl of touchedPlaylists) await putPlaylist(pl);
    for (const ev of touchedHistory) await putPlaybackEvent(ev);
    scheduleAutoDiskSync(get, "library");

    return { ok: true, targetAlbumId: targetId };
  },

  deleteAlbum: async (albumId) => {
    const state = get();
    const patch = applyAlbumRemoval(state, new Set([albumId]), state.playlists);

    set({
      albums: patch.albums,
      playlists: patch.playlists,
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
    scheduleAutoDiskSync(get, "library");
    return removedIds.length;
  },

  clearLibrary: async () => {
    clearAutoSkipTimer();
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
  },

  setTagFilter: (patch) =>
    set((state) => ({
      tagFilter: { ...state.tagFilter, ...patch },
    })),

  cycleTagFilter: (tag, target) =>
    set((state) => {
      const f = state.tagFilter;
      const inAll = f.includeAll.includes(tag);
      const inAny = f.includeAny.includes(tag);
      const inExc = f.exclude.includes(tag);

      const withoutTag = {
        ...f,
        includeAll: f.includeAll.filter((t) => t !== tag),
        includeAny: f.includeAny.filter((t) => t !== tag),
        exclude: f.exclude.filter((t) => t !== tag),
      };

      if (target) {
        const alreadyInTarget =
          (target === "includeAll" && inAll) ||
          (target === "includeAny" && inAny) ||
          (target === "exclude" && inExc);
        if (alreadyInTarget) return { tagFilter: withoutTag };
        return {
          tagFilter: {
            ...withoutTag,
            [target]: [...withoutTag[target], tag],
          },
        };
      }

      if (!inAll && !inAny && !inExc) {
        return {
          tagFilter: {
            ...withoutTag,
            includeAll: [...withoutTag.includeAll, tag],
          },
        };
      }
      if (inAll) {
        return {
          tagFilter: {
            ...withoutTag,
            includeAny: [...withoutTag.includeAny, tag],
          },
        };
      }
      if (inAny) {
        return {
          tagFilter: { ...withoutTag, exclude: [...withoutTag.exclude, tag] },
        };
      }
      return { tagFilter: withoutTag };
    }),

  clearTagFilter: () => set({ tagFilter: EMPTY_TAG_FILTER }),

  saveCurrentTagQuery: async (name, description) => {
    const f = get().tagFilter;
    const query: SavedTagQuery = {
      id: generateId("qry"),
      name: name.trim(),
      description: description?.trim() || undefined,
      includeAll: f.includeAll,
      includeAny: f.includeAny,
      exclude: f.exclude,
      createdAt: new Date().toISOString(),
    };
    set((state) => ({ savedQueries: [...state.savedQueries, query] }));
    await putSavedQuery(query);
    scheduleAutoDiskSync(get, "library");
  },

  applySavedTagQuery: (queryId) => {
    const q = get().savedQueries.find((item) => item.id === queryId);
    if (!q) return;
    set({
      activeView: "all",
      tagFilter: {
        searchText: "",
        includeAll: q.includeAll,
        includeAny: q.includeAny,
        exclude: q.exclude,
      },
    });
    persistUiNavigation("all", get().selectedPlaylistId);
  },

  deleteSavedTagQuery: async (queryId) => {
    set((state) => ({
      savedQueries: state.savedQueries.filter((q) => q.id !== queryId),
    }));
    await deleteSavedQueryRecord(queryId);
    scheduleAutoDiskSync(get, "library");
  },

  startPlaylistRotation: (playlistId, startAlbumId, subsetAlbumIds, poolLabel) => {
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

    clearAutoSkipTimer();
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

    clearAutoSkipTimer();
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

    // Play from that album within the playlist's rotation queue
    if (playlistId) {
      const pl = state.playlists.find((p) => p.id === playlistId);
      if (pl && pl.albumIds.includes(albumId)) {
        get().startPlaylistRotation(playlistId, albumId, subsetAlbumIds, poolLabel);
        return;
      }
    }

    if (subsetAlbumIds && subsetAlbumIds.includes(albumId) && subsetAlbumIds.length > 1) {
      get().startCustomRotation(
        subsetAlbumIds,
        albumId,
        state.activeView === "dusty" ? "dusty-first" : "sequential",
        poolLabel ?? (state.activeView === "dusty" ? "Rediscover" : "All Albums"),
      );
      return;
    }

    clearAutoSkipTimer();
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
    clearAutoSkipTimer();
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
        syncNotice: "Link a YouTube or SoundCloud URL to queue this album for playback.",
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
    clearAutoSkipTimer();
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

    const nowMs = Date.now();
    if (nowMs - lastHistoryWriteMs >= 10_000) {
      lastHistoryWriteMs = nowMs;
      await putPlaybackEvent(updated);
      scheduleAutoDiskSync(get, "history");
    }
  },

  handleAlbumEnded: async () => {
    clearAutoSkipTimer();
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
      playedSeconds >= MIN_REAL_PLAY_SECONDS ? 0 : latestAfterEnd.rapidEndStreak + 1;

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
        syncNotice:
          "Auto-advance paused after consecutive instant endings.",
      });
      return;
    }

    // Handle time-bounded listening session completion -> alert + auto-switch to shuffle
    const rolledOver = await maybeRolloverSessionBlock(
      get,
      set,
      nextRapidStreak,
    );
    if (rolledOver) return;

    if (!latest.settings.autoAdvanceOnAlbumEnd || latest.rotationQueue.length <= 1) {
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
      clearAutoSkipTimer();
    }
    set((state) => ({
      isPlaying,
      consecutiveErrorSkips: isPlaying ? 0 : state.consecutiveErrorSkips,
    }));
  },

  setPlayerError: async (message, errorCode) => {
    clearAutoSkipTimer();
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

    if (!latest.settings.autoSkipErrorAlbums || latest.rotationQueue.length <= 1) {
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
        syncNotice:
          "Auto-skip stopped after consecutive playback errors.",
      });
      return;
    }

    set({ consecutiveErrorSkips: nextStreak });
    autoSkipTimer = setTimeout(() => {
      autoSkipTimer = null;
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
          syncNotice:
            "Auto-skip stopped after consecutive playback errors.",
        });
        return;
      }
      void beginPlaybackSession(
        get,
        set,
        targetId,
        current.rotationPlaylistId,
      );
    }, AUTO_SKIP_DELAY_MS);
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

  updateSettings: async (patch) => {
    const normalizedPatch: Partial<AlbumSettings> =
      patch.skippedTrackUrls !== undefined
        ? {
            ...patch,
            skippedTrackUrls: normalizeSkippedTrackUrls(patch.skippedTrackUrls),
          }
        : patch;
    const next: AlbumSettings = { ...get().settings, ...normalizedPatch };
    set({ settings: next });
    await saveSettingsToDb(next);
    if (patch.skippedTrackUrls !== undefined) {
      scheduleAutoDiskSync(get, "library");
    }
  },

  importLibraryDocument: async (
    doc,
    mode,
    includeIncomingHistory = false,
    skipAutoSync = false,
  ) => {
    const state = get();
    const merged = mergeLibraries(
      {
        albums: state.albums,
        playlists: state.playlists,
        savedQueries: state.savedQueries,
        history: state.history,
      },
      doc,
      mode,
      { includeIncomingHistory },
    );

    const nextSelectedPlaylistId =
      state.selectedPlaylistId &&
      merged.playlists.some((p) => p.id === state.selectedPlaylistId)
        ? state.selectedPlaylistId
        : (merged.playlists[0]?.id ?? null);

    const nextActiveView: ActiveView =
      state.activeView === "playlist" && !nextSelectedPlaylistId
        ? "all"
        : state.activeView;

    const incomingSkipped = doc.skippedTrackUrls
      ? normalizeSkippedTrackUrls(doc.skippedTrackUrls)
      : undefined;
    let nextSettings = state.settings;
    let settingsChanged = false;
    if (mode === "replace" && incomingSkipped !== undefined) {
      nextSettings = { ...state.settings, skippedTrackUrls: incomingSkipped };
      settingsChanged = true;
    } else if (incomingSkipped && incomingSkipped.length > 0) {
      const mergedSkipped = normalizeSkippedTrackUrls([
        ...state.settings.skippedTrackUrls,
        ...incomingSkipped,
      ]);
      if (
        mergedSkipped.length !== state.settings.skippedTrackUrls.length ||
        mergedSkipped.some((u, i) => u !== state.settings.skippedTrackUrls[i])
      ) {
        nextSettings = { ...state.settings, skippedTrackUrls: mergedSkipped };
        settingsChanged = true;
      }
    }

    set({
      albums: merged.albums,
      playlists: merged.playlists,
      savedQueries: merged.savedQueries,
      history: merged.history,
      settings: nextSettings,
      selectedPlaylistId: nextSelectedPlaylistId,
      activeView: nextActiveView,
    });
    persistUiNavigation(nextActiveView, nextSelectedPlaylistId);

    await replaceLibraryCollections({
      albums: merged.albums,
      playlists: merged.playlists,
      savedQueries: merged.savedQueries,
      history: includeIncomingHistory ? merged.history : undefined,
    });
    if (settingsChanged) {
      await saveSettingsToDb(nextSettings);
    }
    await savePlaylistOrderToDb(merged.playlists.map((p) => p.id));

    if (!skipAutoSync) {
      scheduleAutoDiskSync(get, "library");
    }
    return merged.summary;
  },

  importSinglePlaylistDocument: async (
    targetPlaylistId,
    doc,
    mode = "replace-playlist",
  ) => {
    const state = get();
    const applied = applySinglePlaylistDocument(
      {
        albums: state.albums,
        playlists: state.playlists,
      },
      doc,
      targetPlaylistId,
      mode,
    );

    const nextRotationQueue =
      state.rotationPlaylistId === targetPlaylistId &&
      applied.updatedPlaylist.rotationMode === "sequential"
        ? applied.updatedPlaylist.albumIds.filter((id) => {
            const alb = applied.albums.find((a) => a.id === id);
            return alb ? isAlbumPlayable(alb) : false;
          })
        : state.rotationQueue;

    set({
      albums: applied.albums,
      playlists: applied.playlists,
      rotationQueue: nextRotationQueue,
      syncNotice: `Updated "${applied.updatedPlaylist.name}" from ${mode === "replace-playlist" ? "YAML/JSON replace" : "YAML/JSON merge"} (${applied.summary.albumsAdded} added, ${applied.summary.albumsUpdated} updated).`,
    });

    for (const album of applied.touchedAlbums) {
      await putAlbum(album);
    }
    await putPlaylist(applied.updatedPlaylist);
    scheduleAutoDiskSync(get, "library");

    return {
      updatedPlaylist: applied.updatedPlaylist,
      summary: applied.summary,
    };
  },

  linkExistingDiskFile: async () => {
    const handle = await pickExistingLibraryFile();
    const granted = await ensureFilePermission(handle, "readwrite");
    if (!granted) {
      throw new Error("Permission was not granted for the selected file.");
    }
    const { text, lastModified, format, name } = await readLibraryFile(handle);
    const trimmed = text.trim();
    let summary: MergeSummary | null = null;

    if (trimmed) {
      const parsed = parseLibraryText(trimmed, format);
      const hasIncomingHistory = Boolean(
        parsed.document.playbackHistory?.length,
      );
      summary = await get().importLibraryDocument(
        parsed.document,
        "merge",
        hasIncomingHistory,
        true,
      );
    }

    const syncMeta: SyncMetadata = {
      linkedFileName: name,
      lastSyncedAt: new Date().toISOString(),
      lastFileModifiedMs: lastModified,
      autoSyncOnSave: true,
    };

    set({
      linkedFileHandle: handle,
      diskNeedsReconnect: false,
      diskModifiedExternally: false,
      syncMeta,
      syncNotice: `Linked local file "${name}".`,
    });

    await Promise.all([
      saveFileHandleToDb(handle),
      saveSyncMetaToDb(syncMeta),
    ]);

    return summary;
  },

  linkNewDiskFile: async () => {
    const handle = await pickNewLibraryFile("woundup-albums.yaml");
    const granted = await ensureFilePermission(handle, "readwrite");
    if (!granted) {
      throw new Error("Write permission was not granted.");
    }

    const state = get();
    const doc = buildLibraryDocument({
      albums: state.albums,
      playlists: state.playlists,
      savedQueries: state.savedQueries,
      playbackHistory: state.history,
      skippedTrackUrls: state.settings.skippedTrackUrls,
      includeHistory: state.settings.includeHistoryInSyncFile,
    });
    const format = inferFormatFromFileName(handle.name);
    const serialized = serializeLibrary(doc, format);
    const { lastModified } = await writeLibraryFile(handle, serialized);

    const syncMeta: SyncMetadata = {
      linkedFileName: handle.name,
      lastSyncedAt: new Date().toISOString(),
      lastFileModifiedMs: lastModified,
      autoSyncOnSave: true,
    };

    set({
      linkedFileHandle: handle,
      diskNeedsReconnect: false,
      diskModifiedExternally: false,
      syncMeta,
      syncNotice: `Created & linked "${handle.name}".`,
    });

    await Promise.all([
      saveFileHandleToDb(handle),
      saveSyncMetaToDb(syncMeta),
    ]);
  },

  reconnectDiskFile: async () => {
    const handle = get().linkedFileHandle;
    if (!handle) return;
    const granted = await ensureFilePermission(handle, "readwrite");
    if (!granted) {
      set({ syncNotice: "Permission denied when reconnecting local file." });
      return;
    }
    const check = await checkDiskFileModified(
      handle,
      get().syncMeta.lastFileModifiedMs,
    );
    set({
      diskNeedsReconnect: false,
      diskModifiedExternally: check.modified,
      syncNotice: check.modified
        ? "Reconnected. Disk file has newer external edits ready to load."
        : `Reconnected "${handle.name}".`,
    });
  },

  unlinkDiskFile: async () => {
    if (autoSyncTimer) {
      clearTimeout(autoSyncTimer);
      autoSyncTimer = null;
    }
    set({
      linkedFileHandle: null,
      diskNeedsReconnect: false,
      diskModifiedExternally: false,
      syncMeta: {},
      syncNotice: "Unlinked local disk file.",
    });
    await Promise.all([saveFileHandleToDb(null), saveSyncMetaToDb({})]);
  },

  syncFromDisk: async (mode = "merge") => {
    if (autoSyncTimer) {
      clearTimeout(autoSyncTimer);
      autoSyncTimer = null;
    }
    const handle = get().linkedFileHandle;
    if (!handle) return null;
    const granted = await ensureFilePermission(handle, "readwrite");
    if (!granted) {
      set({ diskNeedsReconnect: true });
      return null;
    }
    const { text, lastModified, format, name } = await readLibraryFile(handle);
    const parsed = parseLibraryText(text, format);
    const hasIncomingHistory = Boolean(
      parsed.document.playbackHistory?.length,
    );
    const shouldIncludeHistory =
      hasIncomingHistory &&
      (mode === "replace" ? get().settings.includeHistoryInSyncFile : true);

    const summary = await get().importLibraryDocument(
      parsed.document,
      mode,
      shouldIncludeHistory,
      true,
    );

    const nextMeta: SyncMetadata = {
      ...get().syncMeta,
      linkedFileName: name,
      lastSyncedAt: new Date().toISOString(),
      lastFileModifiedMs: lastModified,
    };
    const historySuffix =
      summary.historyAdded > 0 ? `, +${summary.historyAdded} history` : "";
    set({
      syncMeta: nextMeta,
      diskModifiedExternally: false,
      syncNotice: `Loaded disk changes from "${name}" (+${summary.albumsAdded} albums, ${summary.albumsUpdated} updated${historySuffix}).`,
    });
    await saveSyncMetaToDb(nextMeta);
    return summary;
  },

  syncToDisk: async (options) => {
    const state = get();
    const handle = state.linkedFileHandle;
    if (!handle) return false;

    // Guard against overwriting newer external edits (e.g. from Syncthing or IDE)
    if (!options?.force && state.syncMeta.lastFileModifiedMs !== undefined) {
      const check = await checkDiskFileModified(
        handle,
        state.syncMeta.lastFileModifiedMs,
      );
      if (check.modified) {
        if (autoSyncTimer) {
          clearTimeout(autoSyncTimer);
          autoSyncTimer = null;
        }
        set({
          diskModifiedExternally: true,
          syncNotice: `Paused disk save: "${handle.name}" changed externally. Click "Load Disk Changes" first to avoid overwriting newer edits.`,
        });
        return false;
      }
    }

    const doc = buildLibraryDocument({
      albums: state.albums,
      playlists: state.playlists,
      savedQueries: state.savedQueries,
      playbackHistory: state.history,
      skippedTrackUrls: state.settings.skippedTrackUrls,
      includeHistory: state.settings.includeHistoryInSyncFile,
    });
    const format = inferFormatFromFileName(handle.name);
    const content = serializeLibrary(doc, format);
    const { lastModified } = await writeLibraryFile(handle, content);
    const nextMeta: SyncMetadata = {
      ...state.syncMeta,
      linkedFileName: handle.name,
      lastSyncedAt: new Date().toISOString(),
      lastFileModifiedMs: lastModified,
    };
    set({
      syncMeta: nextMeta,
      diskModifiedExternally: false,
    });
    await saveSyncMetaToDb(nextMeta);
    return true;
  },

  connectLocalHelper: async (input) => {
    const cleanUrl = validateLocalHelperUrl(input.url);
    const cleanToken = input.token.trim();
    if (!cleanToken) {
      throw new Error("Enter the sync token printed by local-sync-helper.mjs.");
    }

    const remote = await fetchLocalHelperLibrary({
      url: cleanUrl,
      token: cleanToken,
    });

    let summary: MergeSummary | null = null;
    let createdFile = false;
    let lastEtag = remote.etag ?? undefined;
    let lastMtimeMs = remote.mtimeMs ?? undefined;
    let fileName = remote.fileName;

    if (remote.exists && remote.text.trim()) {
      const parsed = parseLibraryText(remote.text, remote.format);
      const hasIncomingHistory = Boolean(
        parsed.document.playbackHistory?.length,
      );
      summary = await get().importLibraryDocument(
        parsed.document,
        "merge",
        hasIncomingHistory,
        true,
      );
    } else {
      const latest = get();
      const doc = buildLibraryDocument({
        albums: latest.albums,
        playlists: latest.playlists,
        savedQueries: latest.savedQueries,
        playbackHistory: latest.history,
        skippedTrackUrls: latest.settings.skippedTrackUrls,
        includeHistory: latest.settings.includeHistoryInSyncFile,
      });
      const content = serializeLibrary(doc, remote.format);
      const writeRes = await pushLocalHelperLibrary(
        { url: cleanUrl, token: cleanToken },
        content,
        { force: true },
      );
      if (!writeRes.conflict) {
        lastEtag = writeRes.etag;
        lastMtimeMs = writeRes.mtimeMs;
        fileName = writeRes.fileName;
        createdFile = true;
      }
    }

    const nextHelper: LocalHelperSyncMeta = {
      enabled: true,
      url: cleanUrl,
      token: cleanToken,
      autoSync: input.autoSync,
      fileName,
      lastSyncedAt: new Date().toISOString(),
      lastEtag,
      lastMtimeMs,
    };
    const nextRemote: RemoteSyncConfig = {
      ...get().remoteSync,
      localHelper: nextHelper,
    };
    set({
      remoteSync: nextRemote,
      localHelperModifiedExternally: false,
      syncNotice: createdFile
        ? `Connected Local Helper and created "${fileName}".`
        : `Connected Local Helper ("${fileName}").`,
    });
    await saveRemoteSyncConfigToDb(nextRemote);
    return { summary, createdFile };
  },

  disconnectLocalHelper: async () => {
    if (autoLocalHelperTimer) {
      clearTimeout(autoLocalHelperTimer);
      autoLocalHelperTimer = null;
    }
    const nextRemote: RemoteSyncConfig = { ...get().remoteSync };
    delete nextRemote.localHelper;
    set({
      remoteSync: nextRemote,
      localHelperModifiedExternally: false,
      syncNotice: "Disconnected Local Sync Helper.",
    });
    await saveRemoteSyncConfigToDb(nextRemote);
  },

  updateLocalHelperOptions: async (patch) => {
    const current = get().remoteSync.localHelper;
    if (!current) return;
    const nextRemote: RemoteSyncConfig = {
      ...get().remoteSync,
      localHelper: { ...current, ...patch },
    };
    set({ remoteSync: nextRemote });
    await saveRemoteSyncConfigToDb(nextRemote);
  },

  pullFromLocalHelper: async (mode = "merge") => {
    const helper = get().remoteSync.localHelper;
    if (!helper?.enabled) return null;
    const remote = await fetchLocalHelperLibrary(helper);
    if (!remote.exists || !remote.text.trim()) {
      throw new Error(`Local helper file "${remote.fileName}" is empty.`);
    }
    const parsed = parseLibraryText(remote.text, remote.format);
    const shouldIncludeHistory =
      get().settings.includeHistoryInSyncFile ||
      Boolean(parsed.document.playbackHistory?.length);
    const summary = await get().importLibraryDocument(
      parsed.document,
      mode,
      shouldIncludeHistory,
      true,
    );
    const nextRemote: RemoteSyncConfig = {
      ...get().remoteSync,
      localHelper: {
        ...helper,
        fileName: remote.fileName,
        lastSyncedAt: new Date().toISOString(),
        lastEtag: remote.etag ?? helper.lastEtag,
        lastMtimeMs: remote.mtimeMs ?? helper.lastMtimeMs,
      },
    };
    const historySuffix =
      summary.historyAdded > 0 ? `, +${summary.historyAdded} history` : "";
    set({
      remoteSync: nextRemote,
      localHelperModifiedExternally: false,
      syncNotice: `Pulled "${remote.fileName}" from Local Helper (+${summary.albumsAdded} albums, ${summary.albumsUpdated} updated${historySuffix}).`,
    });
    await saveRemoteSyncConfigToDb(nextRemote);
    return summary;
  },

  pushToLocalHelper: async (options) => {
    const state = get();
    const helper = state.remoteSync.localHelper;
    if (!helper?.enabled) return false;

    const format = inferFormatFromFileName(
      helper.fileName ?? "woundup-albums.yaml",
    );
    const doc = buildLibraryDocument({
      albums: state.albums,
      playlists: state.playlists,
      savedQueries: state.savedQueries,
      playbackHistory: state.history,
      skippedTrackUrls: state.settings.skippedTrackUrls,
      includeHistory: state.settings.includeHistoryInSyncFile,
    });
    const content = serializeLibrary(doc, format);
    const writeRes = await pushLocalHelperLibrary(helper, content, {
      expectedEtag: options?.force ? undefined : helper.lastEtag,
      force: options?.force,
    });

    if (writeRes.conflict) {
      if (autoLocalHelperTimer) {
        clearTimeout(autoLocalHelperTimer);
        autoLocalHelperTimer = null;
      }
      set({
        localHelperModifiedExternally: true,
        syncNotice: `Paused Local Helper save: "${helper.fileName ?? "library"}" changed externally. Pull first to avoid overwriting newer edits.`,
      });
      return false;
    }

    const nextRemote: RemoteSyncConfig = {
      ...get().remoteSync,
      localHelper: {
        ...helper,
        fileName: writeRes.fileName,
        lastSyncedAt: new Date().toISOString(),
        lastEtag: writeRes.etag,
        lastMtimeMs: writeRes.mtimeMs,
      },
    };
    set({
      remoteSync: nextRemote,
      localHelperModifiedExternally: false,
    });
    await saveRemoteSyncConfigToDb(nextRemote);
    return true;
  },

  connectGitHubSync: async (input) => {
    const validated = validateGitHubSyncInput(input);
    const remote = await fetchGitHubLibrary(validated);

    let summary: MergeSummary | null = null;
    let createdFile = false;
    let lastSha = remote.sha ?? undefined;

    if (remote.exists && remote.text.trim()) {
      const parsed = parseLibraryText(remote.text, remote.format);
      const hasIncomingHistory = Boolean(
        parsed.document.playbackHistory?.length,
      );
      summary = await get().importLibraryDocument(
        parsed.document,
        "merge",
        hasIncomingHistory,
        true,
      );
    } else {
      const latest = get();
      const doc = buildLibraryDocument({
        albums: latest.albums,
        playlists: latest.playlists,
        savedQueries: latest.savedQueries,
        playbackHistory: latest.history,
        skippedTrackUrls: latest.settings.skippedTrackUrls,
        includeHistory: latest.settings.includeHistoryInSyncFile,
      });
      const content = serializeLibrary(doc, remote.format);
      const writeRes = await pushGitHubLibrary(validated, content, {
        expectedSha: remote.sha,
        message: "chore(woundup): initialize album library",
      });
      if (writeRes.conflict) {
        throw new Error(
          "GitHub file changed while connecting. Retry connecting to pull the latest version.",
        );
      }
      lastSha = writeRes.sha;
      createdFile = true;
    }

    const nextGh: GitHubSyncMeta = {
      enabled: true,
      ...validated,
      autoSync: input.autoSync,
      lastSyncedAt: new Date().toISOString(),
      lastSha,
    };
    const nextRemote: RemoteSyncConfig = {
      ...get().remoteSync,
      github: nextGh,
    };
    set({
      remoteSync: nextRemote,
      githubModifiedExternally: false,
      syncNotice: createdFile
        ? `Connected GitHub (${validated.owner}/${validated.repo}) and created "${validated.path}".`
        : `Connected GitHub (${validated.owner}/${validated.repo}:${validated.path}).`,
    });
    await saveRemoteSyncConfigToDb(nextRemote);
    return { summary, createdFile };
  },

  disconnectGitHubSync: async () => {
    if (autoGitHubSyncTimer) {
      clearTimeout(autoGitHubSyncTimer);
      autoGitHubSyncTimer = null;
    }
    const nextRemote: RemoteSyncConfig = { ...get().remoteSync };
    delete nextRemote.github;
    set({
      remoteSync: nextRemote,
      githubModifiedExternally: false,
      syncNotice: "Disconnected GitHub Repo Sync.",
    });
    await saveRemoteSyncConfigToDb(nextRemote);
  },

  updateGitHubSyncOptions: async (patch) => {
    const current = get().remoteSync.github;
    if (!current) return;
    const nextRemote: RemoteSyncConfig = {
      ...get().remoteSync,
      github: { ...current, ...patch },
    };
    set({ remoteSync: nextRemote });
    await saveRemoteSyncConfigToDb(nextRemote);
  },

  pullFromGitHub: async (mode = "merge") => {
    const gh = get().remoteSync.github;
    if (!gh?.enabled) return null;
    const remote = await fetchGitHubLibrary(gh);
    if (!remote.exists || !remote.text.trim()) {
      throw new Error(
        `GitHub file "${gh.owner}/${gh.repo}:${gh.path}" does not exist or is empty.`,
      );
    }
    const parsed = parseLibraryText(remote.text, remote.format);
    const shouldIncludeHistory =
      get().settings.includeHistoryInSyncFile ||
      Boolean(parsed.document.playbackHistory?.length);
    const summary = await get().importLibraryDocument(
      parsed.document,
      mode,
      shouldIncludeHistory,
      true,
    );
    const nextRemote: RemoteSyncConfig = {
      ...get().remoteSync,
      github: {
        ...gh,
        lastSyncedAt: new Date().toISOString(),
        lastSha: remote.sha ?? gh.lastSha,
      },
    };
    const historySuffix =
      summary.historyAdded > 0 ? `, +${summary.historyAdded} history` : "";
    set({
      remoteSync: nextRemote,
      githubModifiedExternally: false,
      syncNotice: `Pulled "${gh.path}" from GitHub (+${summary.albumsAdded} albums, ${summary.albumsUpdated} updated${historySuffix}).`,
    });
    await saveRemoteSyncConfigToDb(nextRemote);
    return summary;
  },

  pushToGitHub: async (options) => {
    const state = get();
    const gh = state.remoteSync.github;
    if (!gh?.enabled) return false;

    const format = inferFormatFromFileName(gh.path);
    const doc = buildLibraryDocument({
      albums: state.albums,
      playlists: state.playlists,
      savedQueries: state.savedQueries,
      playbackHistory: state.history,
      skippedTrackUrls: state.settings.skippedTrackUrls,
      includeHistory: state.settings.includeHistoryInSyncFile,
    });
    const content = serializeLibrary(doc, format);

    let shaToUse = gh.lastSha ?? null;
    if (options?.force) {
      const latest = await fetchGitHubLibrary(gh);
      shaToUse = latest.sha;
    }

    const writeRes = await pushGitHubLibrary(gh, content, {
      expectedSha: shaToUse,
    });

    if (writeRes.conflict) {
      if (autoGitHubSyncTimer) {
        clearTimeout(autoGitHubSyncTimer);
        autoGitHubSyncTimer = null;
      }
      set({
        githubModifiedExternally: true,
        syncNotice: `Paused GitHub push: "${gh.path}" was updated on another device. Pull from GitHub first to avoid overwriting newer changes.`,
      });
      return false;
    }

    const nextRemote: RemoteSyncConfig = {
      ...get().remoteSync,
      github: {
        ...gh,
        lastSyncedAt: new Date().toISOString(),
        lastSha: writeRes.sha,
      },
    };
    set({
      remoteSync: nextRemote,
      githubModifiedExternally: false,
    });
    await saveRemoteSyncConfigToDb(nextRemote);
    return true;
  },

  checkDiskForExternalChanges: async () => {
    const state = get();
    let anyModified = false;

    if (state.linkedFileHandle && !state.diskNeedsReconnect) {
      try {
        const check = await checkDiskFileModified(
          state.linkedFileHandle,
          state.syncMeta.lastFileModifiedMs,
        );
        if (check.modified !== state.diskModifiedExternally) {
          set({ diskModifiedExternally: check.modified });
        }
        if (check.modified) anyModified = true;
      } catch {
        // ignore transient permission errors
      }
    }

    const helper = state.remoteSync?.localHelper;
    if (helper?.enabled && helper.lastEtag) {
      try {
        const check = await checkLocalHelperModified(helper, helper.lastEtag);
        if (check.modified !== state.localHelperModifiedExternally) {
          set({ localHelperModifiedExternally: check.modified });
        }
        if (check.modified) anyModified = true;
      } catch {
        // helper may not be running right now
      }
    }

    const gh = state.remoteSync?.github;
    const now = Date.now();
    if (
      gh?.enabled &&
      gh.lastSha &&
      state.isOnline &&
      now - lastGitHubCheckMs >= 30_000
    ) {
      lastGitHubCheckMs = now;
      try {
        const check = await checkGitHubModified(gh, gh.lastSha);
        if (check.modified !== state.githubModifiedExternally) {
          set({ githubModifiedExternally: check.modified });
        }
        if (check.modified) anyModified = true;
      } catch {
        // ignore transient network errors
      }
    }

    return anyModified;
  },
}));
