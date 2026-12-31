import type { StateCreator } from "zustand";
import {
  saveUiStateToDb,
  type PersistedUiState,
  type ShuffleCycleStateMap,
  type SyncMetadata,
} from "../db/indexedDb";
import {
  computeAlbumPlaybackStats,
  type AlbumPlaybackStats,
} from "../rotation/filter";
import type { MergeSummary, SinglePlaylistImportMode } from "../sync/codec";
import type { ExtendedFileSystemFileHandle } from "../sync/fileAccess";
import type { RemoteSyncConfig } from "../sync/remoteSync";
import { broadcastTabChange, type TabSyncScope } from "../sync/tabSync";
import {
  isAlbumPlayable,
  sanitizeHttpUrl,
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
import { storeTimers } from "./timers";

export type ActiveView = "playlist" | "all" | "dusty" | "history";

const UI_STATE_STORAGE_KEY = "woundup:album:ui-state";
const VALID_ACTIVE_VIEWS: ReadonlySet<string> = new Set([
  "playlist",
  "all",
  "dusty",
  "history",
]);

export const MAX_CONSECUTIVE_ERROR_SKIPS = 5;
export const MAX_RAPID_END_STREAK = 3;
export const AUTO_SKIP_DELAY_MS = 1000;
export const MIN_REAL_PLAY_SECONDS = 5;

export interface TagFilterState {
  searchText: string;
  includeAll: string[];
  includeAny: string[];
  exclude: string[];
}

export const EMPTY_TAG_FILTER: TagFilterState = {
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

export interface UiSlice {
  hydrated: boolean;
  settings: AlbumSettings;
  syncNotice: string | null;
  activeView: ActiveView;
  selectedPlaylistId: string | null;
  tagFilter: TagFilterState;
  isOnline: boolean;

  hydrate: () => Promise<void>;
  syncFromOtherTab: (scope?: TabSyncScope) => Promise<void>;
  setActiveView: (view: ActiveView, playlistId?: string | null) => void;
  setSyncNotice: (msg: string | null) => void;
  setOnlineStatus: (online: boolean) => void;
  setTagFilter: (patch: Partial<TagFilterState>) => void;
  cycleTagFilter: (
    tag: string,
    target?: "includeAll" | "includeAny" | "exclude",
  ) => void;
  clearTagFilter: () => void;
  saveCurrentTagQuery: (name: string, description?: string) => Promise<void>;
  applySavedTagQuery: (queryId: string) => void;
  deleteSavedTagQuery: (queryId: string) => Promise<void>;
  updateSettings: (patch: Partial<AlbumSettings>) => Promise<void>;
}

export interface LibrarySlice {
  albums: AlbumRecord[];
  playlists: GenrePlaylist[];
  savedQueries: SavedTagQuery[];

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
}

export interface PlaybackSlice {
  history: PlaybackEvent[];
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

  dismissSessionEndAlert: () => void;
  resetPlaylistShuffleCycle: (playlistId: string) => Promise<void>;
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
  markAlbumPlayed: (albumId: string, playlistId?: string | null) => Promise<void>;
  clearPlaybackHistory: () => Promise<void>;
}

export interface SyncSlice {
  syncMeta: SyncMetadata;
  remoteSync: RemoteSyncConfig;
  linkedFileHandle: ExtendedFileSystemFileHandle | null;
  diskNeedsReconnect: boolean;
  diskModifiedExternally: boolean;
  localHelperModifiedExternally: boolean;
  githubModifiedExternally: boolean;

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

export type AlbumStoreState = UiSlice &
  LibrarySlice &
  PlaybackSlice &
  SyncSlice;

export type AlbumSliceCreator<TSlice> = StateCreator<
  AlbumStoreState,
  [],
  [],
  TSlice
>;

export function readLocalUiState(): PersistedUiState | undefined {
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

export function persistUiNavigation(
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

export function getStatsMapFromState(
  state: Pick<AlbumStoreState, "albums" | "history" | "settings">,
): Map<string, AlbumPlaybackStats> {
  return computeAlbumPlaybackStats(
    state.albums,
    state.history,
    state.settings.dustyThresholdDays,
  );
}

export function sanitizeReferenceLinks(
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

export function findNextHealthyQueueAlbum(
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

export function scheduleAutoDiskSync(
  get: () => AlbumStoreState,
  reason: "library" | "history",
  options?: { skipTabBroadcast?: boolean },
): void {
  if (!options?.skipTabBroadcast) {
    broadcastTabChange(reason);
  }

  const state = get();
  if (reason === "history" && !state.settings.includeHistoryInSyncFile) return;

  if (
    state.linkedFileHandle &&
    !state.diskNeedsReconnect &&
    !state.diskModifiedExternally &&
    state.syncMeta.autoSyncOnSave
  ) {
    storeTimers.scheduleAutoSync("disk", 600, () => {
      void get().syncToDisk().catch(() => {
        // Surfaced via syncNotice if permission lapses
      });
    });
  }

  const helper = state.remoteSync?.localHelper;
  if (
    helper?.enabled &&
    helper.autoSync &&
    !state.localHelperModifiedExternally
  ) {
    storeTimers.scheduleAutoSync("localHelper", 600, () => {
      void get().pushToLocalHelper().catch(() => {
        // Local helper may be offline; user can push manually later
      });
    });
  }

  const gh = state.remoteSync?.github;
  if (gh?.enabled && gh.autoSync && !state.githubModifiedExternally) {
    storeTimers.scheduleAutoSync("github", 2500, () => {
      void get().pushToGitHub().catch(() => {
        // Surfaced on manual push if offline or token expired
      });
    });
  }
}
