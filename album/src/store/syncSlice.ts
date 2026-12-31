import {
  deleteAlbumRecords,
  putAlbum,
  putPlaybackEvent,
  putPlaylist,
  replaceLibraryCollections,
  saveFileHandleToDb,
  savePlaylistOrderToDb,
  saveRemoteSyncConfigToDb,
  saveSettingsToDb,
  saveShuffleCyclesToDb,
  saveSyncMetaToDb,
  type ShuffleCycleStateMap,
  type SyncMetadata,
} from "../db/indexedDb";
import {
  remapHistoryAlbumId,
  remapIdList,
  remapShuffleCyclesAlbumId,
} from "../lib/libraryMutations";
import { normalizeSkippedTrackUrls } from "../rotation/skipTracks";
import {
  applySinglePlaylistDocument,
  mergeLibraries,
  type MergeSummary,
} from "../sync/codec";
import {
  checkDiskFileModified,
  ensureFilePermission,
  inferFormatFromFileName,
  pickExistingLibraryFile,
  pickNewLibraryFile,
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
  buildSerializedLibrary,
  executeSyncPull,
  executeSyncPush,
  formatPullNotice,
  importRemoteLibraryText,
  type SyncLibrarySnapshot,
  type SyncTransport,
} from "../sync/syncCoordinator";
import { broadcastTabChange } from "../sync/tabSync";
import { isAlbumPlayable, type PlaybackEvent } from "../types/schema";
import { storeTimers } from "./timers";
import {
  persistUiNavigation,
  scheduleAutoDiskSync,
  type ActiveView,
  type AlbumSliceCreator,
  type AlbumStoreState,
  type SyncSlice,
} from "./types";

function getSyncSnapshot(state: AlbumStoreState): SyncLibrarySnapshot {
  return {
    albums: state.albums,
    playlists: state.playlists,
    savedQueries: state.savedQueries,
    history: state.history,
    settings: state.settings,
  };
}

function createDiskTransport(
  handle: ExtendedFileSystemFileHandle,
  lastFileModifiedMs?: number,
): SyncTransport<{ lastModified: number }> {
  const format = inferFormatFromFileName(handle.name);
  return {
    id: "disk",
    label: "Disk",
    fileName: handle.name,
    format,
    read: async () => {
      const res = await readLibraryFile(handle);
      return {
        exists: true,
        text: res.text,
        format: res.format,
        fileName: res.name,
        meta: { lastModified: res.lastModified },
      };
    },
    write: async (content, options) => {
      if (!options?.force && lastFileModifiedMs !== undefined) {
        const check = await checkDiskFileModified(handle, lastFileModifiedMs);
        if (check.modified) {
          return { conflict: true, fileName: handle.name };
        }
      }
      const res = await writeLibraryFile(handle, content);
      return {
        conflict: false,
        fileName: handle.name,
        meta: { lastModified: res.lastModified },
      };
    },
  };
}

function createLocalHelperTransport(
  helper: LocalHelperSyncMeta,
): SyncTransport<{ etag?: string; mtimeMs?: number }> {
  const fileName = helper.fileName ?? "woundup-albums.yaml";
  return {
    id: "localHelper",
    label: "Local Helper",
    fileName,
    format: inferFormatFromFileName(fileName),
    read: async () => {
      const remote = await fetchLocalHelperLibrary(helper);
      return {
        exists: remote.exists,
        text: remote.text,
        format: remote.format,
        fileName: remote.fileName,
        meta: {
          etag: remote.etag ?? helper.lastEtag,
          mtimeMs: remote.mtimeMs ?? helper.lastMtimeMs,
        },
      };
    },
    write: async (content, options) => {
      const res = await pushLocalHelperLibrary(helper, content, {
        expectedEtag: options?.force ? undefined : helper.lastEtag,
        force: options?.force,
      });
      if (res.conflict) {
        return { conflict: true, fileName };
      }
      return {
        conflict: false,
        fileName: res.fileName,
        meta: { etag: res.etag, mtimeMs: res.mtimeMs },
      };
    },
  };
}

function createGitHubTransport(
  gh: GitHubSyncMeta,
): SyncTransport<{ sha?: string }> {
  return {
    id: "github",
    label: "GitHub",
    fileName: gh.path,
    format: inferFormatFromFileName(gh.path),
    read: async () => {
      const remote = await fetchGitHubLibrary(gh);
      return {
        exists: remote.exists,
        text: remote.text,
        format: remote.format,
        fileName: gh.path,
        meta: { sha: remote.sha ?? gh.lastSha },
      };
    },
    write: async (content, options) => {
      let shaToUse = gh.lastSha ?? null;
      if (options?.force) {
        const latest = await fetchGitHubLibrary(gh);
        shaToUse = latest.sha;
      }
      const res = await pushGitHubLibrary(gh, content, {
        expectedSha: shaToUse,
      });
      if (res.conflict) {
        return { conflict: true, fileName: gh.path };
      }
      return {
        conflict: false,
        fileName: gh.path,
        meta: { sha: res.sha },
      };
    },
  };
}

function applyRemapsToPlaybackState(
  state: AlbumStoreState,
  remappedAlbumIds: Record<string, string>,
): {
  shuffleCycles: ShuffleCycleStateMap;
  cyclesChanged: boolean;
  rotationQueue: string[];
  currentAlbumId: string | null;
  sessionBlock: AlbumStoreState["sessionBlock"];
} {
  const entries = Object.entries(remappedAlbumIds);
  if (entries.length === 0) {
    return {
      shuffleCycles: state.shuffleCycles,
      cyclesChanged: false,
      rotationQueue: state.rotationQueue,
      currentAlbumId: state.currentAlbumId,
      sessionBlock: state.sessionBlock,
    };
  }

  let shuffleCycles = state.shuffleCycles;
  let cyclesChanged = false;
  for (const [oldId, newId] of entries) {
    const res = remapShuffleCyclesAlbumId(shuffleCycles, oldId, newId);
    if (res.changed) {
      shuffleCycles = res.shuffleCycles;
      cyclesChanged = true;
    }
  }

  const remapMap = new Map(entries);
  const queueRes = remapIdList(state.rotationQueue, remapMap);
  let sessionBlock = state.sessionBlock;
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

  const currentAlbumId =
    state.currentAlbumId && remapMap.has(state.currentAlbumId)
      ? remapMap.get(state.currentAlbumId)!
      : state.currentAlbumId;

  return {
    shuffleCycles,
    cyclesChanged,
    rotationQueue: queueRes.ids,
    currentAlbumId,
    sessionBlock,
  };
}

export const createSyncSlice: AlbumSliceCreator<SyncSlice> = (set, get) => ({
  syncMeta: {},
  remoteSync: {},
  linkedFileHandle: null,
  diskNeedsReconnect: false,
  diskModifiedExternally: false,
  localHelperModifiedExternally: false,
  githubModifiedExternally: false,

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

    const hasRemaps = Object.keys(merged.remappedAlbumIds).length > 0;
    const playbackRemap = applyRemapsToPlaybackState(
      state,
      merged.remappedAlbumIds,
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
      ...(hasRemaps
        ? {
            shuffleCycles: playbackRemap.shuffleCycles,
            rotationQueue: playbackRemap.rotationQueue,
            currentAlbumId: playbackRemap.currentAlbumId,
            sessionBlock: playbackRemap.sessionBlock,
          }
        : {}),
    });
    persistUiNavigation(nextActiveView, nextSelectedPlaylistId);

    await replaceLibraryCollections({
      albums: merged.albums,
      playlists: merged.playlists,
      savedQueries: merged.savedQueries,
      history: includeIncomingHistory || hasRemaps ? merged.history : undefined,
    });
    if (playbackRemap.cyclesChanged) {
      await saveShuffleCyclesToDb(playbackRemap.shuffleCycles);
    }
    if (settingsChanged) {
      await saveSettingsToDb(nextSettings);
    }
    await savePlaylistOrderToDb(merged.playlists.map((p) => p.id));

    if (!skipAutoSync) {
      scheduleAutoDiskSync(get, "library");
    } else {
      broadcastTabChange("full");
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

    const remapEntries = Object.entries(applied.remappedAlbumIds);
    const hasRemaps = remapEntries.length > 0;
    const playbackRemap = applyRemapsToPlaybackState(
      state,
      applied.remappedAlbumIds,
    );

    let nextHistory = state.history;
    const touchedHistoryMap = new Map<string, PlaybackEvent>();
    for (const [oldId, newId] of remapEntries) {
      const res = remapHistoryAlbumId(nextHistory, oldId, newId);
      if (res.changed) {
        nextHistory = res.history;
        for (const ev of res.touchedHistory) {
          touchedHistoryMap.set(ev.id, ev);
        }
      }
    }

    const nextRotationQueue =
      state.rotationPlaylistId === targetPlaylistId &&
      applied.updatedPlaylist.rotationMode === "sequential"
        ? applied.updatedPlaylist.albumIds.filter((id) => {
            const alb = applied.albums.find((a) => a.id === id);
            return alb ? isAlbumPlayable(alb) : false;
          })
        : playbackRemap.rotationQueue;

    set({
      albums: applied.albums,
      playlists: applied.playlists,
      history: nextHistory,
      rotationQueue: nextRotationQueue,
      ...(hasRemaps
        ? {
            shuffleCycles: playbackRemap.shuffleCycles,
            currentAlbumId: playbackRemap.currentAlbumId,
            sessionBlock: playbackRemap.sessionBlock,
          }
        : {}),
      syncNotice: `Updated "${applied.updatedPlaylist.name}" from ${mode === "replace-playlist" ? "YAML/JSON replace" : "YAML/JSON merge"} (${applied.summary.albumsAdded} added, ${applied.summary.albumsUpdated} updated).`,
    });

    for (const album of applied.touchedAlbums) {
      await putAlbum(album);
    }
    if (hasRemaps) {
      await deleteAlbumRecords(Object.keys(applied.remappedAlbumIds));
    }
    for (const pl of applied.touchedPlaylists) {
      await putPlaylist(pl);
    }
    for (const ev of touchedHistoryMap.values()) {
      await putPlaybackEvent(ev);
    }
    if (playbackRemap.cyclesChanged) {
      await saveShuffleCyclesToDb(playbackRemap.shuffleCycles);
    }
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
    const summary = await importRemoteLibraryText({
      text,
      format,
      mode: "merge",
      includeHistoryInSyncFile: false,
      strictReplaceHistory: true,
      importDocument: get().importLibraryDocument,
    });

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
    broadcastTabChange("settings");

    return summary;
  },

  linkNewDiskFile: async () => {
    const handle = await pickNewLibraryFile("woundup-albums.yaml");
    const granted = await ensureFilePermission(handle, "readwrite");
    if (!granted) {
      throw new Error("Write permission was not granted.");
    }

    const format = inferFormatFromFileName(handle.name);
    const serialized = buildSerializedLibrary(getSyncSnapshot(get()), format);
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
    broadcastTabChange("settings");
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
    storeTimers.clearAutoSync("disk");
    set({
      linkedFileHandle: null,
      diskNeedsReconnect: false,
      diskModifiedExternally: false,
      syncMeta: {},
      syncNotice: "Unlinked local disk file.",
    });
    await Promise.all([saveFileHandleToDb(null), saveSyncMetaToDb({})]);
    broadcastTabChange("settings");
  },

  syncFromDisk: async (mode = "merge") => {
    storeTimers.clearAutoSync("disk");
    const handle = get().linkedFileHandle;
    if (!handle) return null;
    const granted = await ensureFilePermission(handle, "readwrite");
    if (!granted) {
      set({ diskNeedsReconnect: true });
      return null;
    }
    const transport = createDiskTransport(
      handle,
      get().syncMeta.lastFileModifiedMs,
    );
    return executeSyncPull({
      transport,
      mode,
      includeHistoryInSyncFile: get().settings.includeHistoryInSyncFile,
      strictReplaceHistory: true,
      importDocument: get().importLibraryDocument,
      onPulled: async ({ fileName, meta, summary }) => {
        const nextMeta: SyncMetadata = {
          ...get().syncMeta,
          linkedFileName: fileName,
          lastSyncedAt: new Date().toISOString(),
          lastFileModifiedMs: meta.lastModified,
        };
        set({
          syncMeta: nextMeta,
          diskModifiedExternally: false,
          syncNotice: formatPullNotice(
            "Loaded disk changes from",
            fileName,
            summary,
          ),
        });
        await saveSyncMetaToDb(nextMeta);
      },
    });
  },

  syncToDisk: async (options) => {
    const state = get();
    const handle = state.linkedFileHandle;
    if (!handle) return false;
    const transport = createDiskTransport(
      handle,
      state.syncMeta.lastFileModifiedMs,
    );

    return executeSyncPush({
      transport,
      snapshot: getSyncSnapshot(state),
      force: options?.force,
      onConflict: (fileName) => {
        storeTimers.clearAutoSync("disk");
        set({
          diskModifiedExternally: true,
          syncNotice: `Paused disk save: "${fileName}" changed externally. Click "Load Disk Changes" first to avoid overwriting newer edits.`,
        });
      },
      onSuccess: async ({ fileName, meta }) => {
        const nextMeta: SyncMetadata = {
          ...get().syncMeta,
          linkedFileName: fileName,
          lastSyncedAt: new Date().toISOString(),
          lastFileModifiedMs: meta.lastModified,
        };
        set({
          syncMeta: nextMeta,
          diskModifiedExternally: false,
        });
        await saveSyncMetaToDb(nextMeta);
      },
    });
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
      summary = await importRemoteLibraryText({
        text: remote.text,
        format: remote.format,
        mode: "merge",
        includeHistoryInSyncFile: false,
        strictReplaceHistory: true,
        importDocument: get().importLibraryDocument,
      });
    } else {
      const content = buildSerializedLibrary(
        getSyncSnapshot(get()),
        remote.format,
      );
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
    broadcastTabChange("settings");
    return { summary, createdFile };
  },

  disconnectLocalHelper: async () => {
    storeTimers.clearAutoSync("localHelper");
    const nextRemote: RemoteSyncConfig = { ...get().remoteSync };
    delete nextRemote.localHelper;
    set({
      remoteSync: nextRemote,
      localHelperModifiedExternally: false,
      syncNotice: "Disconnected Local Sync Helper.",
    });
    await saveRemoteSyncConfigToDb(nextRemote);
    broadcastTabChange("settings");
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
    broadcastTabChange("settings");
  },

  pullFromLocalHelper: async (mode = "merge") => {
    const helper = get().remoteSync.localHelper;
    if (!helper?.enabled) return null;
    const transport = createLocalHelperTransport(helper);
    return executeSyncPull({
      transport,
      mode,
      includeHistoryInSyncFile: get().settings.includeHistoryInSyncFile,
      requireNonEmpty: true,
      emptyErrorMessage: `Local helper file "${transport.fileName}" is empty.`,
      importDocument: get().importLibraryDocument,
      onPulled: async ({ fileName, meta, summary }) => {
        const nextRemote: RemoteSyncConfig = {
          ...get().remoteSync,
          localHelper: {
            ...helper,
            fileName,
            lastSyncedAt: new Date().toISOString(),
            lastEtag: meta.etag ?? helper.lastEtag,
            lastMtimeMs: meta.mtimeMs ?? helper.lastMtimeMs,
          },
        };
        set({
          remoteSync: nextRemote,
          localHelperModifiedExternally: false,
          syncNotice: formatPullNotice(
            "Pulled",
            fileName,
            summary,
            "from Local Helper",
          ),
        });
        await saveRemoteSyncConfigToDb(nextRemote);
      },
    });
  },

  pushToLocalHelper: async (options) => {
    const state = get();
    const helper = state.remoteSync.localHelper;
    if (!helper?.enabled) return false;
    const transport = createLocalHelperTransport(helper);

    return executeSyncPush({
      transport,
      snapshot: getSyncSnapshot(state),
      force: options?.force,
      onConflict: (fileName) => {
        storeTimers.clearAutoSync("localHelper");
        set({
          localHelperModifiedExternally: true,
          syncNotice: `Paused Local Helper save: "${fileName}" changed externally. Pull first to avoid overwriting newer edits.`,
        });
      },
      onSuccess: async ({ fileName, meta }) => {
        const nextRemote: RemoteSyncConfig = {
          ...get().remoteSync,
          localHelper: {
            ...helper,
            fileName,
            lastSyncedAt: new Date().toISOString(),
            lastEtag: meta.etag,
            lastMtimeMs: meta.mtimeMs,
          },
        };
        set({
          remoteSync: nextRemote,
          localHelperModifiedExternally: false,
        });
        await saveRemoteSyncConfigToDb(nextRemote);
      },
    });
  },

  connectGitHubSync: async (input) => {
    const validated = validateGitHubSyncInput(input);
    const remote = await fetchGitHubLibrary(validated);

    let summary: MergeSummary | null = null;
    let createdFile = false;
    let lastSha = remote.sha ?? undefined;

    if (remote.exists && remote.text.trim()) {
      summary = await importRemoteLibraryText({
        text: remote.text,
        format: remote.format,
        mode: "merge",
        includeHistoryInSyncFile: false,
        strictReplaceHistory: true,
        importDocument: get().importLibraryDocument,
      });
    } else {
      const content = buildSerializedLibrary(
        getSyncSnapshot(get()),
        remote.format,
      );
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
    broadcastTabChange("settings");
    return { summary, createdFile };
  },

  disconnectGitHubSync: async () => {
    storeTimers.clearAutoSync("github");
    const nextRemote: RemoteSyncConfig = { ...get().remoteSync };
    delete nextRemote.github;
    set({
      remoteSync: nextRemote,
      githubModifiedExternally: false,
      syncNotice: "Disconnected GitHub Repo Sync.",
    });
    await saveRemoteSyncConfigToDb(nextRemote);
    broadcastTabChange("settings");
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
    broadcastTabChange("settings");
  },

  pullFromGitHub: async (mode = "merge") => {
    const gh = get().remoteSync.github;
    if (!gh?.enabled) return null;
    const transport = createGitHubTransport(gh);
    return executeSyncPull({
      transport,
      mode,
      includeHistoryInSyncFile: get().settings.includeHistoryInSyncFile,
      requireNonEmpty: true,
      emptyErrorMessage: `GitHub file "${gh.owner}/${gh.repo}:${gh.path}" does not exist or is empty.`,
      importDocument: get().importLibraryDocument,
      onPulled: async ({ fileName, meta, summary }) => {
        const nextRemote: RemoteSyncConfig = {
          ...get().remoteSync,
          github: {
            ...gh,
            lastSyncedAt: new Date().toISOString(),
            lastSha: meta.sha ?? gh.lastSha,
          },
        };
        set({
          remoteSync: nextRemote,
          githubModifiedExternally: false,
          syncNotice: formatPullNotice(
            "Pulled",
            fileName,
            summary,
            "from GitHub",
          ),
        });
        await saveRemoteSyncConfigToDb(nextRemote);
      },
    });
  },

  pushToGitHub: async (options) => {
    const state = get();
    const gh = state.remoteSync.github;
    if (!gh?.enabled) return false;
    const transport = createGitHubTransport(gh);

    return executeSyncPush({
      transport,
      snapshot: getSyncSnapshot(state),
      force: options?.force,
      onConflict: (fileName) => {
        storeTimers.clearAutoSync("github");
        set({
          githubModifiedExternally: true,
          syncNotice: `Paused GitHub push: "${fileName}" was updated on another device. Pull from GitHub first to avoid overwriting newer changes.`,
        });
      },
      onSuccess: async ({ meta }) => {
        const nextRemote: RemoteSyncConfig = {
          ...get().remoteSync,
          github: {
            ...gh,
            lastSyncedAt: new Date().toISOString(),
            lastSha: meta.sha,
          },
        };
        set({
          remoteSync: nextRemote,
          githubModifiedExternally: false,
        });
        await saveRemoteSyncConfigToDb(nextRemote);
      },
    });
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
    if (
      gh?.enabled &&
      gh.lastSha &&
      state.isOnline &&
      storeTimers.shouldCheckGitHub(30_000)
    ) {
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
});
