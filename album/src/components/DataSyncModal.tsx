"use client";

import { useState } from "react";
import {
  AlertTriangle,
  Ban,
  Check,
  Copy,
  Download,
  ExternalLink,
  FilePlus2,
  FileText,
  FolderOpen,
  FolderSync,
  Plus,
  RefreshCw,
  Settings,
  Trash2,
  Unlink,
  Upload,
  X,
} from "lucide-react";
import type { SyncMetadata } from "../db/indexedDb";
import { getOrphanedAlbums } from "../rotation/filter";
import {
  parseSkippedTrackBulkInput,
  parseSkippedTrackInput,
} from "../rotation/skipTracks";
import {
  buildLibraryDocument,
  parseLibraryText,
  serializeLibrary,
  type LibraryFormat,
  type MergeSummary,
} from "../sync/codec";
import { isFileSystemAccessSupported } from "../sync/fileAccess";
import { buildAiPromptContext } from "../sync/promptContext";
import type {
  AlbumRecord,
  AlbumSettings,
  GenrePlaylist,
  LibraryDocument,
  PlaybackEvent,
  SavedTagQuery,
} from "../types/schema";
import { useEscapeKey } from "./shared";

export type SyncModalTab =
  | "disk"
  | "import"
  | "export"
  | "settings"
  | "skip-tracks";

interface DataSyncModalProps {
  open: boolean;
  initialTab?: SyncModalTab;
  albums: AlbumRecord[];
  playlists: GenrePlaylist[];
  savedQueries: SavedTagQuery[];
  history: PlaybackEvent[];
  settings: AlbumSettings;
  currentPlayingTrackUrl?: string | null;
  currentPlayingTrackLabel?: string | null;
  syncMeta: SyncMetadata;
  hasLinkedFile: boolean;
  diskNeedsReconnect: boolean;
  diskModifiedExternally: boolean;
  onClose: () => void;
  onOpenMarkdownImport: () => void;
  onUpdateSettings: (patch: Partial<AlbumSettings>) => Promise<void>;
  onImportDocument: (
    doc: LibraryDocument,
    mode: "merge" | "replace",
    includeHistory: boolean,
  ) => Promise<MergeSummary>;
  onLinkExistingFile: () => Promise<MergeSummary | null>;
  onLinkNewFile: () => Promise<void>;
  onReconnectFile: () => Promise<void>;
  onUnlinkFile: () => Promise<void>;
  onSyncFromDisk: (mode: "merge" | "replace") => Promise<MergeSummary | null>;
  onSyncToDisk: () => Promise<boolean>;
  onCleanOrphanedAlbums: () => Promise<number>;
  onClearLibrary: () => Promise<void>;
}

export function DataSyncModal({
  open,
  initialTab = "disk",
  albums,
  playlists,
  savedQueries,
  history,
  settings,
  currentPlayingTrackUrl,
  currentPlayingTrackLabel,
  syncMeta,
  hasLinkedFile,
  diskNeedsReconnect,
  diskModifiedExternally,
  onClose,
  onOpenMarkdownImport,
  onUpdateSettings,
  onImportDocument,
  onLinkExistingFile,
  onLinkNewFile,
  onReconnectFile,
  onUnlinkFile,
  onSyncFromDisk,
  onSyncToDisk,
  onCleanOrphanedAlbums,
  onClearLibrary,
}: DataSyncModalProps) {
  const [tab, setTab] = useState<SyncModalTab>(initialTab);
  const [importText, setImportText] = useState("");
  const [importMode, setImportMode] = useState<"merge" | "replace">("merge");
  const [importHistory, setImportHistory] = useState(false);
  const [exportIncludeHistory, setExportIncludeHistory] = useState(true);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedAi, setCopiedAi] = useState(false);
  const [copiedSkipList, setCopiedSkipList] = useState(false);
  const [skipInput, setSkipInput] = useState("");
  const [confirmClearSkips, setConfirmClearSkips] = useState(false);
  const [dustyDraft, setDustyDraft] = useState(
    String(settings.dustyThresholdDays),
  );
  const [confirmClean, setConfirmClean] = useState(false);
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const orphanedAlbums = getOrphanedAlbums(albums, playlists);
  const skippedTrackUrls = settings.skippedTrackUrls ?? [];

  useEscapeKey(open, onClose);

  if (!open) return null;

  const fsSupported = isFileSystemAccessSupported();

  async function runAction(fn: () => Promise<void>) {
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      await fn();
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") return;
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  }

  function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    file.text().then((text) => {
      setImportText(text);
      setStatusMsg(`Loaded "${file.name}" into editor below — review and apply.`);
    });
  }

  async function handleApplyImport() {
    await runAction(async () => {
      const parsed = parseLibraryText(importText, "auto");
      const summary = await onImportDocument(
        parsed.document,
        importMode,
        importHistory,
      );
      const warnSuffix =
        parsed.warnings.length > 0
          ? ` (${parsed.warnings.length} warning(s): ${parsed.warnings[0]})`
          : "";
      setStatusMsg(
        `Imported ${parsed.detectedFormat.toUpperCase()}: +${summary.albumsAdded} albums, ${summary.albumsUpdated} updated, +${summary.playlistsAdded} playlists, ${summary.playlistsUpdated} updated.${warnSuffix}`,
      );
      setImportText("");
    });
  }

  function downloadExport(format: LibraryFormat) {
    const doc = buildLibraryDocument({
      albums,
      playlists,
      savedQueries,
      playbackHistory: history,
      skippedTrackUrls,
      includeHistory: exportIncludeHistory,
    });
    const text = serializeLibrary(doc, format);
    const blob = new Blob([text], {
      type: format === "json" ? "application/json" : "text/yaml",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `woundup-albums.${format}`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleCopyAiContext() {
    const md = buildAiPromptContext(albums, playlists);
    await navigator.clipboard.writeText(md);
    setCopiedAi(true);
    setTimeout(() => setCopiedAi(false), 2000);
  }

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    const parsedDays = Math.max(1, Number(dustyDraft) || 60);
    await onUpdateSettings({
      dustyThresholdDays: parsedDays,
    });
    setStatusMsg("Settings saved locally in IndexedDB.");
  }

  async function handleAddSkippedTracks(e?: React.FormEvent) {
    e?.preventDefault();
    await runAction(async () => {
      const result = parseSkippedTrackBulkInput(skipInput, skippedTrackUrls);
      if (result.added.length > 0) {
        await onUpdateSettings({ skippedTrackUrls: result.nextUrls });
      }

      if (result.invalid.length > 0) {
        setSkipInput(result.invalid.map((item) => item.input).join("\n"));
        const firstErr = result.invalid[0];
        setErrorMsg(
          `${result.invalid.length} line${result.invalid.length === 1 ? "" : "s"} skipped: ${firstErr.reason}`,
        );
      } else {
        setSkipInput("");
      }

      if (result.added.length > 0) {
        const dupNote =
          result.duplicates.length > 0
            ? ` (${result.duplicates.length} already in list)`
            : "";
        setStatusMsg(
          `Added ${result.added.length} track URL${result.added.length === 1 ? "" : "s"} to global skip list${dupNote}.`,
        );
      } else if (result.duplicates.length > 0 && result.invalid.length === 0) {
        setStatusMsg("All pasted track URL(s) are already in the skip list.");
      }
    });
  }

  async function handleRemoveSkippedTrack(urlToRemove: string) {
    await runAction(async () => {
      const next = skippedTrackUrls.filter((u) => u !== urlToRemove);
      await onUpdateSettings({ skippedTrackUrls: next });
      setStatusMsg("Removed track URL from global skip list.");
    });
  }

  async function handleBlockCurrentTrack() {
    if (!currentPlayingTrackUrl) return;
    await runAction(async () => {
      const result = parseSkippedTrackBulkInput(
        currentPlayingTrackUrl,
        skippedTrackUrls,
      );
      if (result.added.length > 0) {
        await onUpdateSettings({ skippedTrackUrls: result.nextUrls });
        setStatusMsg(
          `Added current track${currentPlayingTrackLabel ? ` ("${currentPlayingTrackLabel}")` : ""} to global skip list — skipping now.`,
        );
      } else if (result.duplicates.length > 0) {
        setStatusMsg("Current track is already in the skip list.");
      }
    });
  }

  async function handleCopySkipList() {
    if (skippedTrackUrls.length === 0) return;
    await navigator.clipboard.writeText(skippedTrackUrls.join("\n"));
    setCopiedSkipList(true);
    setTimeout(() => setCopiedSkipList(false), 2000);
  }

  const parsedCurrentTrack = currentPlayingTrackUrl
    ? parseSkippedTrackInput(currentPlayingTrackUrl)
    : null;
  const currentTrackAlreadySkipped = Boolean(
    parsedCurrentTrack?.ok &&
      skippedTrackUrls.includes(parsedCurrentTrack.entry.canonicalUrl),
  );

  const tabBtn = (id: SyncModalTab, label: string) => (
    <button
      type="button"
      onClick={() => {
        setTab(id);
        setErrorMsg(null);
        setStatusMsg(null);
        setConfirmClean(false);
        setConfirmClearAll(false);
        setConfirmClearSkips(false);
      }}
      className={`px-3 py-2 text-xs font-bold uppercase tracking-wider border-b-2 transition-colors ${
        tab === id
          ? "border-teal-500 text-teal-300"
          : "border-transparent text-slate-400 hover:text-white"
      }`}
    >
      {label}
    </button>
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="data-sync-modal-title"
      className="fixed inset-0 z-[60] bg-black/75 flex items-center justify-center p-4 font-mono"
    >
      <div className="w-full max-w-2xl bg-slate-900 border-2 border-slate-700 rounded shadow-2xl max-h-[90vh] flex flex-col">
        <div className="px-5 pt-4 border-b border-slate-800">
          <div className="flex items-center justify-between mb-3">
            <h2
              id="data-sync-modal-title"
              className="text-base font-black uppercase tracking-wider text-slate-100"
            >
              Local Data, Sync &amp; Settings
            </h2>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="p-1 text-slate-400 hover:text-white"
            >
              <X size={18} />
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            {tabBtn("disk", "Disk Sync")}
            {tabBtn("import", "Import YAML/JSON")}
            {tabBtn("export", "Export & AI Context")}
            {tabBtn("settings", "Settings")}
            {tabBtn(
              "skip-tracks",
              skippedTrackUrls.length > 0
                ? `Skip Tracks (${skippedTrackUrls.length})`
                : "Skip Tracks",
            )}
          </div>
        </div>

        <div className="p-5 overflow-y-auto space-y-4 text-xs">
          {statusMsg && (
            <div className="px-3 py-2 rounded bg-teal-950/60 border border-teal-700 text-teal-200">
              {statusMsg}
            </div>
          )}
          {errorMsg && (
            <div className="px-3 py-2 rounded bg-rose-950/60 border border-rose-700 text-rose-200">
              {errorMsg}
            </div>
          )}

          {tab === "disk" && (
            <div className="space-y-4">
              <p className="text-slate-400 leading-relaxed">
                Your playlists, descriptions, album ordering, and playback
                history always live offline in browser IndexedDB. On Chromium
                desktop browsers, you can also link a local{" "}
                <code className="text-teal-400">.yaml</code> or{" "}
                <code className="text-teal-400">.json</code> file so your IDE or
                AI agent can edit it directly on disk.
              </p>

              {!fsSupported ? (
                <div className="p-4 rounded bg-slate-950 border border-slate-800 text-slate-400">
                  Direct File System Access linking is unavailable in this
                  browser (e.g. Safari/Firefox/iOS). Use the{" "}
                  <strong className="text-slate-200">Import</strong> and{" "}
                  <strong className="text-slate-200">Export</strong> tabs to
                  sync YAML/JSON files manually.
                </div>
              ) : hasLinkedFile ? (
                <div className="p-4 rounded bg-slate-950 border border-slate-700 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-slate-100 font-bold">
                      <FolderSync size={16} className="text-teal-400" />
                      <span>{syncMeta.linkedFileName ?? "Linked File"}</span>
                    </div>
                    {syncMeta.lastSyncedAt && (
                      <span className="text-[10px] text-slate-500">
                        Synced{" "}
                        {new Date(syncMeta.lastSyncedAt).toLocaleTimeString()}
                      </span>
                    )}
                  </div>

                  {diskNeedsReconnect && (
                    <div className="p-2.5 rounded bg-amber-950/50 border border-amber-700/60 flex items-center justify-between gap-2 text-amber-200">
                      <span>
                        Browser needs permission re-granted after reload.
                      </span>
                      <button
                        type="button"
                        onClick={() => runAction(onReconnectFile)}
                        className="px-3 py-1 rounded bg-amber-600 hover:bg-amber-500 text-white font-bold uppercase"
                      >
                        Reconnect
                      </button>
                    </div>
                  )}

                  {diskModifiedExternally && (
                    <div className="p-2.5 rounded bg-amber-950/60 border border-amber-600 flex items-center justify-between gap-2 text-amber-200">
                      <span className="flex items-center gap-1.5">
                        <AlertTriangle size={14} />
                        Disk file changed externally (e.g. in IDE).
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          runAction(async () => {
                            const summary = await onSyncFromDisk("merge");
                            setStatusMsg(
                              summary && summary.historyAdded > 0
                                ? `Loaded external edits (+${summary.albumsAdded} albums, +${summary.historyAdded} history).`
                                : "Loaded external edits from disk.",
                            );
                          })
                        }
                        className="px-3 py-1 rounded bg-teal-700 hover:bg-teal-600 text-white font-bold uppercase shrink-0"
                      >
                        Load Disk Edits
                      </button>
                    </div>
                  )}

                  <div className="flex flex-wrap gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() =>
                        runAction(async () => {
                          const summary = await onSyncFromDisk("merge");
                          setStatusMsg(
                            summary && summary.historyAdded > 0
                              ? `Merged disk file into IndexedDB (+${summary.historyAdded} history).`
                              : "Merged disk file into IndexedDB.",
                          );
                        })
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700"
                    >
                      <RefreshCw size={13} />
                      Reload From Disk (Merge)
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        runAction(async () => {
                          const saved = await onSyncToDisk();
                          setStatusMsg(
                            saved
                              ? "Saved current library to disk file."
                              : "Save paused: disk file changed externally. Reload from disk first to avoid overwriting newer edits.",
                          );
                        })
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded bg-teal-700 hover:bg-teal-600 text-white font-bold border border-teal-400"
                    >
                      Save to Disk Now
                    </button>
                    <button
                      type="button"
                      onClick={() => runAction(onUnlinkFile)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded bg-slate-900 hover:bg-slate-800 text-rose-300 border border-slate-800"
                    >
                      <Unlink size={13} />
                      Unlink
                    </button>
                  </div>

                  <label className="flex items-center gap-2 pt-2 border-t border-slate-800 text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={settings.includeHistoryInSyncFile}
                      onChange={(e) =>
                        onUpdateSettings({
                          includeHistoryInSyncFile: e.target.checked,
                        })
                      }
                      className="accent-teal-500"
                    />
                    <span>
                      Include playback history in disk sync file (disable for
                      cleaner Git diffs)
                    </span>
                  </label>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() =>
                      runAction(async () => {
                        const summary = await onLinkExistingFile();
                        setStatusMsg(
                          summary
                            ? `Linked & merged (+${summary.albumsAdded} albums, +${summary.playlistsAdded} playlists${summary.historyAdded > 0 ? `, +${summary.historyAdded} history` : ""}).`
                            : "Linked existing file.",
                        );
                      })
                    }
                    className="p-4 rounded bg-slate-950 hover:bg-slate-800 border border-slate-700 text-left space-y-1.5 transition-colors"
                  >
                    <div className="flex items-center gap-2 font-bold text-teal-400 uppercase">
                      <FolderOpen size={15} />
                      Link Existing File
                    </div>
                    <p className="text-[11px] text-slate-400">
                      Pick an existing <code>albums.yaml</code> or{" "}
                      <code>.json</code> file in your repo.
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      runAction(async () => {
                        await onLinkNewFile();
                        setStatusMsg("Created and linked new file on disk.");
                      })
                    }
                    className="p-4 rounded bg-slate-950 hover:bg-slate-800 border border-slate-700 text-left space-y-1.5 transition-colors"
                  >
                    <div className="flex items-center gap-2 font-bold text-slate-200 uppercase">
                      <FilePlus2 size={15} />
                      Create New Sync File
                    </div>
                    <p className="text-[11px] text-slate-400">
                      Save your current IndexedDB library to a new linked disk
                      file.
                    </p>
                  </button>
                </div>
              )}
            </div>
          )}

          {tab === "import" && (
            <div className="space-y-4">
              <div className="p-3 rounded bg-slate-950 border border-slate-800 flex flex-wrap items-center justify-between gap-2">
                <span className="text-slate-300">
                  Have unstructured <code>.playlist.md</code> notes or a
                  playlist folder?
                </span>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenMarkdownImport();
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-teal-700 hover:bg-teal-600 text-white font-bold uppercase border border-teal-400"
                >
                  <FileText size={13} />
                  Open .md Importer
                </button>
              </div>

              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-slate-400">
                    Or paste structured YAML / JSON (including AI-chat{" "}
                    <code>```yaml</code> blocks):
                  </p>
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 cursor-pointer">
                    <Upload size={13} />
                    LOAD FILE
                    <input
                      type="file"
                      accept=".yaml,.yml,.json"
                      onChange={handleFileUpload}
                      className="hidden"
                    />
                  </label>
                </div>

                <textarea
                  rows={8}
                  value={importText}
                  onChange={(e) => setImportText(e.target.value)}
                  placeholder={`version: 1\nalbums:\n  - title: "Selected Ambient Works"\n    artist: "Aphex Twin"\n    youtubePlaylistId: "OLAK5uy_..."\n    tags: ["ambient-techno", "90s"]`}
                  className="w-full bg-slate-950 border border-slate-700 focus:border-teal-500 rounded p-3 text-slate-100 placeholder-slate-700 focus:outline-none"
                />

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-4">
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="radio"
                        name="importMode"
                        checked={importMode === "merge"}
                        onChange={() => setImportMode("merge")}
                        className="accent-teal-500"
                      />
                      <span>Merge (upsert &amp; keep existing)</span>
                    </label>
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="radio"
                        name="importMode"
                        checked={importMode === "replace"}
                        onChange={() => setImportMode("replace")}
                        className="accent-teal-500"
                      />
                      <span className="text-amber-300">Replace library</span>
                    </label>
                    <label className="flex items-center gap-1.5 cursor-pointer text-slate-400">
                      <input
                        type="checkbox"
                        checked={importHistory}
                        onChange={(e) => setImportHistory(e.target.checked)}
                        className="accent-teal-500"
                      />
                      <span>Import history</span>
                    </label>
                  </div>

                  <button
                    type="button"
                    disabled={!importText.trim()}
                    onClick={handleApplyImport}
                    className="px-4 py-2 rounded bg-teal-700 hover:bg-teal-600 disabled:opacity-40 text-white font-bold uppercase border border-teal-400"
                  >
                    Apply Import
                  </button>
                </div>
              </div>
            </div>
          )}

          {tab === "export" && (
            <div className="space-y-4">
              <div className="p-4 rounded bg-slate-950 border border-slate-800 space-y-2.5">
                <div className="font-bold text-slate-100 uppercase">
                  Copy Context for AI Chat / IDE
                </div>
                <p className="text-[11px] text-slate-400 leading-relaxed">
                  Copies your active playlist names, vibe descriptions, tag
                  vocabulary, recent albums, and import schema to clipboard so an
                  external AI chat outputs schema-ready YAML without inventing
                  duplicate tags.
                </p>
                <button
                  type="button"
                  onClick={() => runAction(handleCopyAiContext)}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded bg-teal-700 hover:bg-teal-600 text-white font-bold uppercase border border-teal-400"
                >
                  {copiedAi ? <Check size={14} /> : <Copy size={14} />}
                  {copiedAi ? "Copied Markdown Context!" : "Copy AI Context"}
                </button>
              </div>

              <div className="p-4 rounded bg-slate-950 border border-slate-800 space-y-3">
                <div className="font-bold text-slate-100 uppercase">
                  Download Local Backup
                </div>
                <label className="flex items-center gap-2 text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={exportIncludeHistory}
                    onChange={(e) => setExportIncludeHistory(e.target.checked)}
                    className="accent-teal-500"
                  />
                  <span>Include playback history ({history.length} events)</span>
                </label>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => downloadExport("yaml")}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700 font-bold uppercase"
                  >
                    <Download size={13} />
                    Download .YAML
                  </button>
                  <button
                    type="button"
                    onClick={() => downloadExport("json")}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700 font-bold uppercase"
                  >
                    <Download size={13} />
                    Download .JSON
                  </button>
                </div>
              </div>
            </div>
          )}

          {tab === "settings" && (
            <div className="space-y-6">
              <form onSubmit={handleSaveSettings} className="space-y-4">
                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-300 mb-1">
                    Rediscover Threshold (Days Untouched)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={3650}
                    value={dustyDraft}
                    onChange={(e) => setDustyDraft(e.target.value)}
                    className="w-32 bg-slate-950 border border-slate-700 focus:border-teal-500 rounded px-3 py-2 text-slate-100 focus:outline-none"
                  />
                </div>

                <label className="flex items-center gap-2 text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={settings.autoAdvanceOnAlbumEnd}
                    onChange={(e) =>
                      onUpdateSettings({
                        autoAdvanceOnAlbumEnd: e.target.checked,
                      })
                    }
                    className="accent-teal-500"
                  />
                  <span>
                    Auto-advance to next album in rotation when an album finishes
                  </span>
                </label>

                <label className="flex items-center gap-2 text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={settings.autoSkipErrorAlbums}
                    onChange={(e) =>
                      onUpdateSettings({ autoSkipErrorAlbums: e.target.checked })
                    }
                    className="accent-teal-500"
                  />
                  <span>
                    Auto-skip albums when YouTube reports an unavailable/disabled
                    embed
                  </span>
                </label>

                <label className="flex items-center gap-2 text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={settings.keepScreenAwake}
                    onChange={(e) =>
                      onUpdateSettings({ keepScreenAwake: e.target.checked })
                    }
                    className="accent-teal-500"
                  />
                  <span>
                    Keep screen awake while playing (prevents auto-lock on
                    supported browsers)
                  </span>
                </label>

                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded bg-teal-700 hover:bg-teal-600 text-white font-bold uppercase border border-teal-400"
                >
                  <Settings size={13} />
                  Save Settings
                </button>
              </form>

              <div className="pt-4 border-t border-slate-800 space-y-2.5">
                <div className="font-bold text-slate-100 uppercase">
                  Library Maintenance
                </div>
                <p className="text-[11px] text-slate-400 leading-relaxed">
                  {albums.length === 0
                    ? "No albums in your library yet."
                    : orphanedAlbums.length > 0
                      ? `${orphanedAlbums.length} album${orphanedAlbums.length === 1 ? "" : "s"} in your catalog ${orphanedAlbums.length === 1 ? "is" : "are"} not included in any active playlist.`
                      : "All albums in your library belong to at least one active playlist."}
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  {confirmClean && orphanedAlbums.length > 0 ? (
                    <div className="w-full p-3 rounded bg-rose-950/35 border border-rose-700/60 flex flex-wrap items-center justify-between gap-2">
                      <span className="text-rose-200 font-bold">
                        Remove {orphanedAlbums.length} unplaylisted album
                        {orphanedAlbums.length === 1 ? "" : "s"}?
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            runAction(async () => {
                              const removed = await onCleanOrphanedAlbums();
                              setConfirmClean(false);
                              setStatusMsg(
                                `Removed ${removed} unplaylisted album${removed === 1 ? "" : "s"} from library.`,
                              );
                            })
                          }
                          className="px-3 py-1.5 rounded bg-rose-600 hover:bg-rose-500 text-white font-bold uppercase"
                        >
                          Confirm Remove ({orphanedAlbums.length})
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmClean(false)}
                          className="px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold uppercase"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={orphanedAlbums.length === 0}
                      onClick={() => {
                        setConfirmClearAll(false);
                        setConfirmClean(true);
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded bg-slate-950 hover:bg-rose-950/60 border border-rose-700/60 hover:border-rose-500 text-rose-300 font-bold uppercase disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      <Trash2 size={13} />
                      Clean Library ({orphanedAlbums.length})
                    </button>
                  )}

                  {confirmClearAll &&
                  (albums.length > 0 ||
                    playlists.length > 0 ||
                    savedQueries.length > 0 ||
                    history.length > 0) ? (
                    <div className="w-full p-3 rounded bg-rose-950/50 border border-rose-600 flex flex-wrap items-center justify-between gap-2">
                      <span className="text-rose-100 font-bold">
                        Clear all {playlists.length} playlist
                        {playlists.length === 1 ? "" : "s"}, {albums.length}{" "}
                        album{albums.length === 1 ? "" : "s"}, saved filters &amp;
                        history?
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            runAction(async () => {
                              await onClearLibrary();
                              setConfirmClearAll(false);
                              setStatusMsg(
                                "Library cleared. Starter playlists will not re-appear on reload.",
                              );
                            })
                          }
                          className="px-3 py-1.5 rounded bg-rose-600 hover:bg-rose-500 text-white font-bold uppercase"
                        >
                          Confirm Clear All
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmClearAll(false)}
                          className="px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold uppercase"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={
                        albums.length === 0 &&
                        playlists.length === 0 &&
                        savedQueries.length === 0 &&
                        history.length === 0
                      }
                      onClick={() => {
                        setConfirmClean(false);
                        setConfirmClearAll(true);
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded bg-slate-950 hover:bg-rose-950/70 border border-rose-700/80 hover:border-rose-500 text-rose-200 font-bold uppercase disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      <Trash2 size={13} />
                      Clear Library
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          {tab === "skip-tracks" && (
            <div className="space-y-4">
              <p className="text-slate-400 leading-relaxed">
                Track URLs listed here are automatically skipped whenever they
                appear inside any YouTube album playlist or SoundCloud set
                (useful for ads or promo videos inserted into unofficial
                playlists). Playlist parameters like{" "}
                <code className="text-teal-400">&amp;list=</code> and{" "}
                <code className="text-teal-400">&amp;index=</code> are stripped
                automatically, and this list is saved locally and included in
                YAML/JSON backups.
              </p>

              {parsedCurrentTrack?.ok && (
                <div className="p-3 rounded bg-slate-950 border border-slate-700 flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      Currently Playing Playlist Track
                    </div>
                    <div className="text-xs text-slate-200 truncate">
                      {currentPlayingTrackLabel ||
                        parsedCurrentTrack.entry.canonicalUrl}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={currentTrackAlreadySkipped}
                    onClick={handleBlockCurrentTrack}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-rose-900/70 hover:bg-rose-800 border border-rose-500/70 text-rose-100 font-bold uppercase text-[11px] disabled:opacity-40 disabled:cursor-not-allowed shrink-0"
                  >
                    <Ban size={12} />
                    {currentTrackAlreadySkipped
                      ? "Already Skipped"
                      : "Always Skip Current Track"}
                  </button>
                </div>
              )}

              <form onSubmit={handleAddSkippedTracks} className="space-y-2.5">
                <label
                  htmlFor="skip-tracks-input"
                  className="block text-[11px] font-bold uppercase text-slate-300"
                >
                  Add Track URL(s) (one per line)
                </label>
                <textarea
                  id="skip-tracks-input"
                  rows={4}
                  value={skipInput}
                  onChange={(e) => setSkipInput(e.target.value)}
                  onKeyDown={(e) => {
                    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                      void handleAddSkippedTracks();
                    }
                  }}
                  placeholder={`https://www.youtube.com/watch?v=VIDEO_ID_HERE\nhttps://youtu.be/ANOTHER_ID\nhttps://soundcloud.com/artist/ad-track`}
                  className="w-full bg-slate-950 border border-slate-700 focus:border-teal-500 rounded p-3 text-slate-100 placeholder-slate-700 focus:outline-none"
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] text-slate-500">
                    Accepts YouTube track URLs, <code>youtu.be</code> links,
                    11-char video IDs, or SoundCloud track URLs.
                  </span>
                  <button
                    type="submit"
                    disabled={!skipInput.trim()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded bg-teal-700 hover:bg-teal-600 disabled:opacity-40 text-white font-bold uppercase border border-teal-400"
                  >
                    <Plus size={13} />
                    Add to Skip List
                  </button>
                </div>
              </form>

              <div className="pt-3 border-t border-slate-800 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-bold text-slate-100 uppercase">
                    Global Skip List ({skippedTrackUrls.length})
                  </div>
                  {skippedTrackUrls.length > 0 && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => runAction(handleCopySkipList)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-bold uppercase text-[10px]"
                      >
                        {copiedSkipList ? (
                          <Check size={11} />
                        ) : (
                          <Copy size={11} />
                        )}
                        {copiedSkipList ? "Copied" : "Copy List"}
                      </button>
                      {confirmClearSkips ? (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              runAction(async () => {
                                await onUpdateSettings({
                                  skippedTrackUrls: [],
                                });
                                setConfirmClearSkips(false);
                                setStatusMsg("Cleared global skip list.");
                              })
                            }
                            className="px-2.5 py-1 rounded bg-rose-600 hover:bg-rose-500 text-white font-bold uppercase text-[10px]"
                          >
                            Confirm Clear
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmClearSkips(false)}
                            className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold uppercase text-[10px]"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmClearSkips(true)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-950 hover:bg-rose-950/60 border border-rose-700/60 text-rose-300 font-bold uppercase text-[10px]"
                        >
                          <Trash2 size={11} />
                          Clear All
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {skippedTrackUrls.length === 0 ? (
                  <div className="p-4 rounded bg-slate-950 border border-slate-800 text-slate-500 text-center">
                    No skipped tracks yet. Paste ad or unwanted track URLs above
                    to always skip them across all album playlists.
                  </div>
                ) : (
                  <ul className="space-y-1.5 max-h-60 overflow-y-auto pr-1">
                    {skippedTrackUrls.map((url) => {
                      const parsed = parseSkippedTrackInput(url);
                      const isSc =
                        parsed.ok && parsed.entry.provider === "soundcloud";
                      return (
                        <li
                          key={url}
                          className="flex items-center justify-between gap-2 px-3 py-2 rounded bg-slate-950 border border-slate-800"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase border shrink-0 ${
                                isSc
                                  ? "bg-amber-950/60 border-amber-700/70 text-amber-300"
                                  : "bg-rose-950/60 border-rose-700/70 text-rose-300"
                              }`}
                            >
                              {isSc ? "SC" : "YT"}
                            </span>
                            <a
                              href={url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-slate-200 hover:text-teal-300 truncate inline-flex items-center gap-1"
                              title={url}
                            >
                              <span className="truncate">{url}</span>
                              <ExternalLink
                                size={10}
                                className="shrink-0 text-slate-500"
                              />
                            </a>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleRemoveSkippedTrack(url)}
                            aria-label={`Remove ${url} from skip list`}
                            title="Remove from skip list"
                            className="p-1 text-slate-400 hover:text-rose-400 shrink-0"
                          >
                            <Trash2 size={13} />
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
