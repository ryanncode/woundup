import {
  DEFAULT_SELECTED_PLAYLIST_ID,
  buildDefaultLibrary,
} from "../data/defaultLibrary";
import {
  deleteSavedQueryRecord,
  loadFileHandleFromDb,
  loadPersistedState,
  markDefaultsSeeded,
  putSavedQuery,
  replaceLibraryCollections,
  saveSettingsToDb,
  type PersistedUiState,
} from "../db/indexedDb";
import { normalizeSkippedTrackUrls } from "../rotation/skipTracks";
import {
  checkDiskFileModified,
  queryFilePermission,
  type ExtendedFileSystemFileHandle,
} from "../sync/fileAccess";
import { broadcastTabChange } from "../sync/tabSync";
import {
  DEFAULT_ALBUM_SETTINGS,
  generateId,
  type AlbumSettings,
  type SavedTagQuery,
} from "../types/schema";
import { storeTimers } from "./timers";
import {
  EMPTY_TAG_FILTER,
  persistUiNavigation,
  readLocalUiState,
  resolveRestoredNavigation,
  scheduleAutoDiskSync,
  type AlbumSliceCreator,
  type UiSlice,
} from "./types";

export const createUiSlice: AlbumSliceCreator<UiSlice> = (set, get) => ({
  hydrated: false,
  settings: DEFAULT_ALBUM_SETTINGS,
  syncNotice: null,
  activeView: "playlist",
  selectedPlaylistId: null,
  tagFilter: EMPTY_TAG_FILTER,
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

  syncFromOtherTab: async () => {
    if (!get().hydrated) return;
    // Cancel any pending debounced autosync in this tab so a stale snapshot
    // cannot overwrite newer changes committed by the sibling tab.
    storeTimers.clearAutoSync();
    try {
      const persisted = await loadPersistedState();
      const current = get();
      const validAlbumIds = new Set(persisted.albums.map((a) => a.id));
      const nextSelectedPlaylistId =
        current.selectedPlaylistId &&
        persisted.playlists.some((p) => p.id === current.selectedPlaylistId)
          ? current.selectedPlaylistId
          : (persisted.playlists[0]?.id ?? null);
      const nextActiveView =
        current.activeView === "playlist" && !nextSelectedPlaylistId
          ? "all"
          : current.activeView;
      const currentStillExists = Boolean(
        current.currentAlbumId && validAlbumIds.has(current.currentAlbumId),
      );

      set({
        albums: persisted.albums,
        playlists: persisted.playlists,
        savedQueries: persisted.savedQueries,
        history: persisted.history,
        settings: persisted.settings,
        syncMeta: persisted.syncMeta,
        remoteSync: persisted.remoteSync ?? {},
        shuffleCycles: persisted.shuffleCycles ?? {},
        selectedPlaylistId: nextSelectedPlaylistId,
        activeView: nextActiveView,
        rotationQueue: current.rotationQueue.filter((id) =>
          validAlbumIds.has(id),
        ),
        currentAlbumId: currentStillExists ? current.currentAlbumId : null,
        isPlaying: currentStillExists ? current.isPlaying : false,
      });
    } catch {
      // Ignore transient IndexedDB read errors from background tab refresh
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

  setOnlineStatus: (online) => set({ isOnline: online }),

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
    } else {
      broadcastTabChange("settings");
    }
  },
});
