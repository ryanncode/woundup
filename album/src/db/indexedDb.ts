import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import { applyPlaylistOrder } from "../rotation/dragReorder";
import { normalizeSkippedTrackUrls } from "../rotation/skipTracks";
import type { RemoteSyncConfig } from "../sync/remoteSync";
import {
  AlbumRecord,
  AlbumSettings,
  DEFAULT_ALBUM_SETTINGS,
  GenrePlaylist,
  PlaybackEvent,
  SavedTagQuery,
  normalizeSeasonSlot,
} from "../types/schema";

export interface SyncMetadata {
  linkedFileName?: string;
  lastSyncedAt?: string;
  lastFileModifiedMs?: number;
  autoSyncOnSave?: boolean;
}

interface AlbumDbSchema extends DBSchema {
  albums: {
    key: string;
    value: AlbumRecord;
  };
  playlists: {
    key: string;
    value: GenrePlaylist;
  };
  savedQueries: {
    key: string;
    value: SavedTagQuery;
  };
  history: {
    key: string;
    value: PlaybackEvent;
    indexes: {
      "by-albumId": string;
      "by-startedAt": string;
    };
  };
  meta: {
    key: string;
    value: {
      key: string;
      value: unknown;
    };
  };
}

const DB_NAME = "woundup-album-db";
const DB_VERSION = 1;

let dbPromise: Promise<IDBPDatabase<AlbumDbSchema>> | null = null;

function getDb(): Promise<IDBPDatabase<AlbumDbSchema>> {
  if (typeof indexedDB === "undefined") {
    return Promise.reject(new Error("IndexedDB is unavailable in this environment."));
  }
  if (!dbPromise) {
    dbPromise = openDB<AlbumDbSchema>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains("albums")) {
          db.createObjectStore("albums", { keyPath: "id" });
        }
        if (!db.objectStoreNames.contains("playlists")) {
          db.createObjectStore("playlists", { keyPath: "id" });
        }
        if (!db.objectStoreNames.contains("savedQueries")) {
          db.createObjectStore("savedQueries", { keyPath: "id" });
        }
        if (!db.objectStoreNames.contains("history")) {
          const historyStore = db.createObjectStore("history", {
            keyPath: "id",
          });
          historyStore.createIndex("by-albumId", "albumId");
          historyStore.createIndex("by-startedAt", "startedAt");
        }
        if (!db.objectStoreNames.contains("meta")) {
          db.createObjectStore("meta", { keyPath: "key" });
        }
      },
    });
  }
  return dbPromise;
}

export interface PersistedUiState {
  activeView?: "playlist" | "all" | "dusty" | "history";
  selectedPlaylistId?: string | null;
}

export type ShuffleCycleStateMap = Record<string, string[]>;

export interface PersistedAlbumState {
  albums: AlbumRecord[];
  playlists: GenrePlaylist[];
  savedQueries: SavedTagQuery[];
  history: PlaybackEvent[];
  settings: AlbumSettings;
  syncMeta: SyncMetadata;
  remoteSync: RemoteSyncConfig;
  uiState?: PersistedUiState;
  defaultsSeeded?: boolean;
  playlistOrder?: string[];
  shuffleCycles?: ShuffleCycleStateMap;
}

function normalizeShuffleCycles(raw: unknown): ShuffleCycleStateMap {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: ShuffleCycleStateMap = {};
  for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
    if (!key.trim() || !Array.isArray(val)) continue;
    const ids = Array.from(
      new Set(
        val.filter((id): id is string => typeof id === "string" && id.trim().length > 0),
      ),
    );
    if (ids.length > 0) out[key] = ids;
  }
  return out;
}

export async function loadPersistedState(): Promise<PersistedAlbumState> {
  const db = await getDb();
  const [
    albums,
    playlists,
    savedQueries,
    history,
    settingsEntry,
    syncMetaEntry,
    remoteSyncEntry,
    uiStateEntry,
    defaultsSeededEntry,
    playlistOrderEntry,
    shuffleCyclesEntry,
  ] = await Promise.all([
    db.getAll("albums"),
    db.getAll("playlists"),
    db.getAll("savedQueries"),
    db.getAll("history"),
    db.get("meta", "settings"),
    db.get("meta", "syncMeta"),
    db.get("meta", "remoteSyncConfig"),
    db.get("meta", "uiState"),
    db.get("meta", "defaultsSeeded"),
    db.get("meta", "playlistOrder"),
    db.get("meta", "shuffleCycles"),
  ]);

  const rawSettings =
    (settingsEntry?.value as Partial<AlbumSettings> | undefined) ?? {};
  const settings: AlbumSettings = {
    ...DEFAULT_ALBUM_SETTINGS,
    ...rawSettings,
    skippedTrackUrls: normalizeSkippedTrackUrls(rawSettings.skippedTrackUrls),
  };

  const syncMeta: SyncMetadata =
    (syncMetaEntry?.value as SyncMetadata | undefined) ?? {};

  const remoteSync: RemoteSyncConfig =
    (remoteSyncEntry?.value as RemoteSyncConfig | undefined) ?? {};

  const uiState = uiStateEntry?.value as PersistedUiState | undefined;

  const normalizedPlaylists: GenrePlaylist[] = playlists.map((pl) => {
    const rawSeason = pl.season as string | undefined;
    if (!rawSeason) return pl;
    const mapped = normalizeSeasonSlot(rawSeason);
    return mapped === pl.season ? pl : { ...pl, season: mapped };
  });

  const playlistOrder = Array.isArray(playlistOrderEntry?.value)
    ? playlistOrderEntry.value.filter(
        (id): id is string => typeof id === "string" && id.trim().length > 0,
      )
    : undefined;

  return {
    albums,
    playlists: applyPlaylistOrder(normalizedPlaylists, playlistOrder),
    savedQueries,
    history: history.sort(
      (a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt),
    ),
    settings,
    syncMeta,
    remoteSync,
    uiState,
    defaultsSeeded: Boolean(defaultsSeededEntry?.value),
    playlistOrder,
    shuffleCycles: normalizeShuffleCycles(shuffleCyclesEntry?.value),
  };
}

export async function putAlbum(album: AlbumRecord): Promise<void> {
  const db = await getDb();
  await db.put("albums", album);
}

export async function deleteAlbumRecord(albumId: string): Promise<void> {
  await deleteAlbumRecords([albumId]);
}

export async function deleteAlbumRecords(albumIds: string[]): Promise<void> {
  if (albumIds.length === 0) return;
  const db = await getDb();
  const tx = db.transaction("albums", "readwrite");
  const store = tx.objectStore("albums");
  for (const albumId of albumIds) {
    await store.delete(albumId);
  }
  await tx.done;
}

export async function putPlaylist(playlist: GenrePlaylist): Promise<void> {
  const db = await getDb();
  await db.put("playlists", playlist);
}

export async function deletePlaylistRecord(playlistId: string): Promise<void> {
  const db = await getDb();
  await db.delete("playlists", playlistId);
}

export async function putSavedQuery(query: SavedTagQuery): Promise<void> {
  const db = await getDb();
  await db.put("savedQueries", query);
}

export async function deleteSavedQueryRecord(queryId: string): Promise<void> {
  const db = await getDb();
  await db.delete("savedQueries", queryId);
}

export async function putPlaybackEvent(event: PlaybackEvent): Promise<void> {
  const db = await getDb();
  await db.put("history", event);
}

export async function clearAllHistoryRecords(): Promise<void> {
  const db = await getDb();
  await db.clear("history");
}

export async function replaceLibraryCollections(data: {
  albums: AlbumRecord[];
  playlists: GenrePlaylist[];
  savedQueries: SavedTagQuery[];
  history?: PlaybackEvent[];
}): Promise<void> {
  const db = await getDb();
  const stores: Array<"albums" | "playlists" | "savedQueries" | "history"> = [
    "albums",
    "playlists",
    "savedQueries",
  ];
  if (data.history) stores.push("history");

  const tx = db.transaction(stores, "readwrite");
  await tx.objectStore("albums").clear();
  for (const album of data.albums) {
    await tx.objectStore("albums").put(album);
  }
  await tx.objectStore("playlists").clear();
  for (const playlist of data.playlists) {
    await tx.objectStore("playlists").put(playlist);
  }
  await tx.objectStore("savedQueries").clear();
  for (const query of data.savedQueries) {
    await tx.objectStore("savedQueries").put(query);
  }
  if (data.history) {
    await tx.objectStore("history").clear();
    for (const ev of data.history) {
      await tx.objectStore("history").put(ev);
    }
  }
  await tx.done;
}

export async function saveSettingsToDb(settings: AlbumSettings): Promise<void> {
  const db = await getDb();
  await db.put("meta", { key: "settings", value: settings });
}

export async function saveSyncMetaToDb(syncMeta: SyncMetadata): Promise<void> {
  const db = await getDb();
  await db.put("meta", { key: "syncMeta", value: syncMeta });
}

export async function saveRemoteSyncConfigToDb(
  config: RemoteSyncConfig,
): Promise<void> {
  const db = await getDb();
  await db.put("meta", { key: "remoteSyncConfig", value: config });
}

export async function saveUiStateToDb(
  uiState: PersistedUiState,
): Promise<void> {
  const db = await getDb();
  await db.put("meta", { key: "uiState", value: uiState });
}

export async function markDefaultsSeeded(): Promise<void> {
  const db = await getDb();
  await db.put("meta", { key: "defaultsSeeded", value: true });
}

export async function savePlaylistOrderToDb(order: string[]): Promise<void> {
  const db = await getDb();
  await db.put("meta", { key: "playlistOrder", value: order });
}

export async function saveShuffleCyclesToDb(
  cycles: ShuffleCycleStateMap,
): Promise<void> {
  const db = await getDb();
  await db.put("meta", { key: "shuffleCycles", value: cycles });
}

export async function saveFileHandleToDb(
  handle: FileSystemFileHandle | null,
): Promise<void> {
  const db = await getDb();
  if (!handle) {
    await db.delete("meta", "fileHandle");
    return;
  }
  await db.put("meta", { key: "fileHandle", value: handle });
}

export async function loadFileHandleFromDb(): Promise<FileSystemFileHandle | null> {
  const db = await getDb();
  const entry = await db.get("meta", "fileHandle");
  return (entry?.value as FileSystemFileHandle | undefined) ?? null;
}
