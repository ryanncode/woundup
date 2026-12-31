import type {
  AlbumRecord,
  AlbumSettings,
  GenrePlaylist,
  LibraryDocument,
  PlaybackEvent,
  SavedTagQuery,
} from "../types/schema";
import {
  buildLibraryDocument,
  parseLibraryText,
  serializeLibrary,
  type LibraryFormat,
  type MergeSummary,
} from "./codec";

export interface SyncLibrarySnapshot {
  albums: AlbumRecord[];
  playlists: GenrePlaylist[];
  savedQueries: SavedTagQuery[];
  history: PlaybackEvent[];
  settings: AlbumSettings;
}

export interface SyncReadResult<TMeta> {
  exists: boolean;
  text: string;
  format: LibraryFormat;
  fileName: string;
  meta: TMeta;
}

export interface SyncWriteResult<TMeta> {
  conflict: boolean;
  fileName: string;
  meta?: TMeta;
}

/**
 * Unified transport contract shared by Chromium File System Access, Local Sync
 * Helper, and GitHub Contents API backends.
 */
export interface SyncTransport<TMeta> {
  readonly id: "disk" | "localHelper" | "github";
  readonly label: string;
  readonly fileName: string;
  readonly format: LibraryFormat;
  read: () => Promise<SyncReadResult<TMeta>>;
  write: (
    content: string,
    options?: { force?: boolean },
  ) => Promise<SyncWriteResult<TMeta>>;
  checkExternalChanges?: () => Promise<boolean>;
}

/**
 * Builds and serializes the current in-memory library snapshot using a single
 * canonical assembly path across all sync backends and file creation flows.
 */
export function buildSerializedLibrary(
  snapshot: SyncLibrarySnapshot,
  format: LibraryFormat,
): string {
  const doc = buildLibraryDocument({
    albums: snapshot.albums,
    playlists: snapshot.playlists,
    savedQueries: snapshot.savedQueries,
    playbackHistory: snapshot.history,
    skippedTrackUrls: snapshot.settings.skippedTrackUrls,
    includeHistory: snapshot.settings.includeHistoryInSyncFile,
  });
  return serializeLibrary(doc, format);
}

/**
 * Parses a raw synced YAML/JSON file and imports it into the store using
 * consistent history-preservation semantics.
 */
export async function importRemoteLibraryText(params: {
  text: string;
  format: LibraryFormat;
  mode: "merge" | "replace";
  includeHistoryInSyncFile: boolean;
  requireNonEmpty?: boolean;
  emptyErrorMessage?: string;
  /** When true on replace mode, only include incoming history if `includeHistoryInSyncFile` is enabled (matching Disk sync behavior). */
  strictReplaceHistory?: boolean;
  importDocument: (
    doc: LibraryDocument,
    mode: "merge" | "replace",
    includeIncomingHistory: boolean,
    skipAutoSync: boolean,
  ) => Promise<MergeSummary>;
}): Promise<MergeSummary | null> {
  const trimmed = params.text.trim();
  if (!trimmed) {
    if (params.requireNonEmpty) {
      throw new Error(params.emptyErrorMessage ?? "Synced library file is empty.");
    }
    return null;
  }

  const parsed = parseLibraryText(trimmed, params.format);
  const hasIncomingHistory = Boolean(parsed.document.playbackHistory?.length);
  const shouldIncludeHistory = params.strictReplaceHistory
    ? hasIncomingHistory &&
      (params.mode === "replace" ? params.includeHistoryInSyncFile : true)
    : params.includeHistoryInSyncFile || hasIncomingHistory;

  return params.importDocument(
    parsed.document,
    params.mode,
    shouldIncludeHistory,
    true,
  );
}

export function formatPullNotice(
  verb: string,
  sourceName: string,
  summary: MergeSummary,
  sourceSuffix?: string,
): string {
  const historySuffix =
    summary.historyAdded > 0 ? `, +${summary.historyAdded} history` : "";
  const suffix = sourceSuffix ? ` ${sourceSuffix}` : "";
  return `${verb} "${sourceName}"${suffix} (+${summary.albumsAdded} albums, ${summary.albumsUpdated} updated${historySuffix}).`;
}

/**
 * Runs a standardized pull through any `SyncTransport`, updating backend
 * metadata and returning the merge summary.
 */
export async function executeSyncPull<TMeta>(params: {
  transport: SyncTransport<TMeta>;
  mode: "merge" | "replace";
  includeHistoryInSyncFile: boolean;
  requireNonEmpty?: boolean;
  emptyErrorMessage?: string;
  strictReplaceHistory?: boolean;
  importDocument: (
    doc: LibraryDocument,
    mode: "merge" | "replace",
    includeIncomingHistory: boolean,
    skipAutoSync: boolean,
  ) => Promise<MergeSummary>;
  onPulled: (result: {
    fileName: string;
    meta: TMeta;
    summary: MergeSummary;
  }) => Promise<void>;
}): Promise<MergeSummary | null> {
  const remote = await params.transport.read();
  if (!remote.exists || !remote.text.trim()) {
    if (params.requireNonEmpty) {
      throw new Error(
        params.emptyErrorMessage ??
          `Synced file "${remote.fileName}" does not exist or is empty.`,
      );
    }
    return null;
  }

  const summary = await importRemoteLibraryText({
    text: remote.text,
    format: remote.format,
    mode: params.mode,
    includeHistoryInSyncFile: params.includeHistoryInSyncFile,
    requireNonEmpty: params.requireNonEmpty,
    emptyErrorMessage: params.emptyErrorMessage,
    strictReplaceHistory: params.strictReplaceHistory,
    importDocument: params.importDocument,
  });

  if (!summary) return null;

  await params.onPulled({
    fileName: remote.fileName,
    meta: remote.meta,
    summary,
  });
  return summary;
}

/**
 * Runs a standardized push through any `SyncTransport`, handling conflict
 * pausing vs. metadata persistence uniformly across all 3 sync backends.
 */
export async function executeSyncPush<TMeta>(params: {
  transport: SyncTransport<TMeta>;
  snapshot: SyncLibrarySnapshot;
  force?: boolean;
  onConflict: (fileName: string) => void;
  onSuccess: (result: { fileName: string; meta: TMeta }) => Promise<void>;
}): Promise<boolean> {
  const content = buildSerializedLibrary(
    params.snapshot,
    params.transport.format,
  );
  const res = await params.transport.write(content, { force: params.force });
  if (res.conflict) {
    params.onConflict(res.fileName);
    return false;
  }
  if (res.meta !== undefined) {
    await params.onSuccess({ fileName: res.fileName, meta: res.meta });
  }
  return true;
}
