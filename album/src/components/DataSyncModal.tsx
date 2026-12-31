"use client";

import { useRef, useState } from "react";
import {
  AlertTriangle,
  Ban,
  Check,
  Cloud,
  Copy,
  Download,
  ExternalLink,
  FilePlus2,
  FileText,
  FolderOpen,
  FolderSync,
  Plus,
  RefreshCw,
  Server,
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
import {
  DEFAULT_GITHUB_BRANCH,
  DEFAULT_GITHUB_PATH,
  DEFAULT_LOCAL_HELPER_URL,
  type RemoteSyncConfig,
} from "../sync/remoteSync";
import type {
  AlbumRecord,
  AlbumSettings,
  GenrePlaylist,
  LibraryDocument,
  PlaybackEvent,
  SavedTagQuery,
} from "../types/schema";
import { useDialogFocusTrap } from "./shared";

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
  remoteSync: RemoteSyncConfig;
  hasLinkedFile: boolean;
  diskNeedsReconnect: boolean;
  diskModifiedExternally: boolean;
  localHelperModifiedExternally: boolean;
  githubModifiedExternally: boolean;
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
  onConnectLocalHelper: (input: {
    url: string;
    token: string;
    autoSync: boolean;
  }) => Promise<{ summary: MergeSummary | null; createdFile: boolean }>;
  onDisconnectLocalHelper: () => Promise<void>;
  onUpdateLocalHelperOptions: (patch: { autoSync?: boolean }) => Promise<void>;
  onPullFromLocalHelper: (
    mode: "merge" | "replace",
  ) => Promise<MergeSummary | null>;
  onPushToLocalHelper: (options?: { force?: boolean }) => Promise<boolean>;
  onConnectGitHubSync: (input: {
    owner: string;
    repo: string;
    branch: string;
    path: string;
    token: string;
    autoSync: boolean;
  }) => Promise<{ summary: MergeSummary | null; createdFile: boolean }>;
  onDisconnectGitHubSync: () => Promise<void>;
  onUpdateGitHubSyncOptions: (patch: { autoSync?: boolean }) => Promise<void>;
  onPullFromGitHub: (
    mode: "merge" | "replace",
  ) => Promise<MergeSummary | null>;
  onPushToGitHub: (options?: { force?: boolean }) => Promise<boolean>;
  onCleanOrphanedAlbums: () => Promise<number>;
  onClearLibrary: () => Promise<void>;
}

export function DataSyncModal({
  open,
  initialTab = "settings",
  albums,
  playlists,
  savedQueries,
  history,
  settings,
  currentPlayingTrackUrl,
  currentPlayingTrackLabel,
  syncMeta,
  remoteSync,
  hasLinkedFile,
  diskNeedsReconnect,
  diskModifiedExternally,
  localHelperModifiedExternally,
  githubModifiedExternally,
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
  onConnectLocalHelper,
  onDisconnectLocalHelper,
  onUpdateLocalHelperOptions,
  onPullFromLocalHelper,
  onPushToLocalHelper,
  onConnectGitHubSync,
  onDisconnectGitHubSync,
  onUpdateGitHubSyncOptions,
  onPullFromGitHub,
  onPushToGitHub,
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
  const [copiedHelperCmd, setCopiedHelperCmd] = useState(false);
  const [skipInput, setSkipInput] = useState("");
  const [confirmClearSkips, setConfirmClearSkips] = useState(false);
  const [helperUrlDraft, setHelperUrlDraft] = useState(
    remoteSync.localHelper?.url ?? DEFAULT_LOCAL_HELPER_URL,
  );
  const [helperTokenDraft, setHelperTokenDraft] = useState(
    remoteSync.localHelper?.token ?? "",
  );
  const [helperAutoSyncDraft, setHelperAutoSyncDraft] = useState(
    remoteSync.localHelper?.autoSync ?? true,
  );
  const [ghOwnerDraft, setGhOwnerDraft] = useState(
    remoteSync.github?.owner ?? "",
  );
  const [ghRepoDraft, setGhRepoDraft] = useState(remoteSync.github?.repo ?? "");
  const [ghBranchDraft, setGhBranchDraft] = useState(
    remoteSync.github?.branch ?? DEFAULT_GITHUB_BRANCH,
  );
  const [ghPathDraft, setGhPathDraft] = useState(
    remoteSync.github?.path ?? DEFAULT_GITHUB_PATH,
  );
  const [ghTokenDraft, setGhTokenDraft] = useState(
    remoteSync.github?.token ?? "",
  );
  const [ghAutoSyncDraft, setGhAutoSyncDraft] = useState(
    remoteSync.github?.autoSync ?? false,
  );
  const [busyAction, setBusyAction] = useState(false);
  const [dustyDraft, setDustyDraft] = useState(
    String(settings.dustyThresholdDays),
  );
  const [toggleSavedFlash, setToggleSavedFlash] = useState(false);
  const [confirmClean, setConfirmClean] = useState(false);
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const importFileInputRef = useRef<HTMLInputElement | null>(null);
  const orphanedAlbums = getOrphanedAlbums(albums, playlists);
  const skippedTrackUrls = settings.skippedTrackUrls ?? [];
  const localHelper = remoteSync.localHelper;
  const githubSync = remoteSync.github;
  const localHelperCmd =
    "node tools/local-sync-helper.mjs --file ~/Sync/woundup-albums.yaml";

  useDialogFocusTrap(open, dialogRef, onClose);

  if (!open) return null;

  const fsSupported = isFileSystemAccessSupported();
  const isCoarseMobile =
    typeof window !== "undefined" &&
    Boolean(window.matchMedia?.("(max-width: 639px)").matches);

  function flashToggleSaved() {
    setToggleSavedFlash(true);
    window.setTimeout(() => setToggleSavedFlash(false), 1600);
  }

  async function runAction(fn: () => Promise<void>) {
    setErrorMsg(null);
    setStatusMsg(null);
    setBusyAction(true);
    try {
      await fn();
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") return;
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyAction(false);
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
      key={id}
      type="button"
      role="tab"
      aria-selected={tab === id}
      onClick={() => {
        setTab(id);
        setErrorMsg(null);
        setStatusMsg(null);
        setConfirmClean(false);
        setConfirmClearAll(false);
        setConfirmClearSkips(false);
      }}
      className={`px-3 py-2 text-xs font-semibold whitespace-nowrap shrink-0 border-b-2 transition-colors ${
        tab === id
          ? "border-teal-500 text-teal-300"
          : "border-transparent text-slate-400 hover:text-white"
      }`}
    >
      {label}
    </button>
  );

  // Platform-aware Sync cards: active connected backends first; otherwise recommend the best option for this browser/device
  const renderLocalHelperCard = () => {
    const inner = localHelper?.enabled ? (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="text-slate-300">
                        Connected to{" "}
                        <code className="font-mono text-teal-300">{localHelper.url}</code>
                        {localHelper.fileName ? (
                          <>
                            {" "}
                            ·{" "}
                            <strong className="text-slate-100">
                              {localHelper.fileName}
                            </strong>
                          </>
                        ) : null}
                      </span>
                      {localHelper.lastSyncedAt && (
                        <span className="font-mono text-[11px] text-slate-500">
                          Synced{" "}
                          {new Date(
                            localHelper.lastSyncedAt,
                          ).toLocaleTimeString()}
                        </span>
                      )}
                    </div>

                    {localHelperModifiedExternally && (
                      <div className="p-2.5 rounded bg-amber-950/60 border border-amber-600 flex flex-wrap items-center justify-between gap-2 text-amber-200">
                        <span className="flex items-center gap-1.5">
                          <AlertTriangle size={14} className="shrink-0" />
                          Disk file changed externally (Syncthing / IDE).
                        </span>
                        <button
                          type="button"
                          disabled={busyAction}
                          onClick={() =>
                            runAction(async () => {
                              const summary =
                                await onPullFromLocalHelper("merge");
                              setStatusMsg(
                                summary && summary.historyAdded > 0
                                  ? `Loaded helper edits (+${summary.albumsAdded} albums, +${summary.historyAdded} history).`
                                  : "Loaded external edits from Local Helper.",
                              );
                            })
                          }
                          className="px-3 py-1 rounded bg-teal-700 hover:bg-teal-600 text-white font-semibold shrink-0"
                        >
                          Pull Changes
                        </button>
                      </div>
                    )}

                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={busyAction}
                        onClick={() =>
                          runAction(async () => {
                            const summary =
                              await onPullFromLocalHelper("merge");
                            setStatusMsg(
                              summary && summary.historyAdded > 0
                                ? `Merged Local Helper file (+${summary.albumsAdded} albums, +${summary.historyAdded} history).`
                                : "Merged Local Helper file into IndexedDB.",
                            );
                          })
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700"
                      >
                        <RefreshCw size={12} />
                        Pull (Merge)
                      </button>
                      <button
                        type="button"
                        disabled={busyAction}
                        onClick={() =>
                          runAction(async () => {
                            const saved = await onPushToLocalHelper();
                            setStatusMsg(
                              saved
                                ? "Saved current library via Local Helper."
                                : "Push paused: file changed externally. Pull first to avoid overwriting newer edits.",
                            );
                          })
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-teal-700 hover:bg-teal-600 text-white font-semibold border border-teal-400"
                      >
                        Push Now
                      </button>
                      <button
                        type="button"
                        disabled={busyAction}
                        onClick={() => runAction(onDisconnectLocalHelper)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-slate-900 hover:bg-slate-800 text-rose-300 border border-slate-800"
                      >
                        <Unlink size={12} />
                        Disconnect
                      </button>
                    </div>

                    <label
                      htmlFor="sync-helper-autosync-connected"
                      className="flex items-center gap-2 pt-2 border-t border-slate-800 text-slate-300 cursor-pointer"
                    >
                      <input
                        id="sync-helper-autosync-connected"
                        name="localHelperAutoSync"
                        type="checkbox"
                        checked={localHelper.autoSync}
                        onChange={(e) =>
                          void onUpdateLocalHelperOptions({
                            autoSync: e.target.checked,
                          })
                        }
                        className="accent-teal-500"
                      />
                      <span>Auto-push library changes to Local Helper</span>
                    </label>
                  </div>
                ) : (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void runAction(async () => {
                        const res = await onConnectLocalHelper({
                          url: helperUrlDraft,
                          token: helperTokenDraft,
                          autoSync: helperAutoSyncDraft,
                        });
                        setStatusMsg(
                          res.createdFile
                            ? "Connected Local Helper and created your sync file."
                            : res.summary
                              ? `Connected Local Helper & merged (+${res.summary.albumsAdded} albums, +${res.summary.playlistsAdded} playlists).`
                              : "Connected Local Helper.",
                        );
                      });
                    }}
                    className="space-y-3"
                  >
                    <p className="text-xs text-slate-400 leading-relaxed">
                      Run the zero-dependency Node helper on your desktop so
                      Firefox, Safari, or Chrome can atomically read/write a
                      real YAML/JSON file (ideal for Syncthing or IDE editing).
                    </p>
                    <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded bg-slate-900 border border-slate-800 font-mono text-[11px] text-teal-300">
                      <code className="truncate">{localHelperCmd}</code>
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard
                            .writeText(localHelperCmd)
                            .then(() => {
                              setCopiedHelperCmd(true);
                              setTimeout(() => setCopiedHelperCmd(false), 1800);
                            });
                        }}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-sans font-semibold shrink-0"
                      >
                        {copiedHelperCmd ? (
                          <Check size={11} />
                        ) : (
                          <Copy size={11} />
                        )}
                        {copiedHelperCmd ? "Copied" : "Copy"}
                      </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label
                          htmlFor="sync-helper-url"
                          className="block text-[11px] font-medium text-slate-300 mb-1"
                        >
                          Helper URL (loopback only)
                        </label>
                        <input
                          id="sync-helper-url"
                          name="helperUrl"
                          type="text"
                          value={helperUrlDraft}
                          onChange={(e) => setHelperUrlDraft(e.target.value)}
                          placeholder="http://127.0.0.1:47821"
                          className="w-full bg-slate-900 border border-slate-700 focus:border-teal-500 rounded px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="sync-helper-token"
                          className="block text-[11px] font-medium text-slate-300 mb-1"
                        >
                          Sync Token
                        </label>
                        <input
                          id="sync-helper-token"
                          name="helperToken"
                          type="password"
                          autoComplete="off"
                          value={helperTokenDraft}
                          onChange={(e) => setHelperTokenDraft(e.target.value)}
                          placeholder="Paste token from terminal"
                          className="w-full bg-slate-900 border border-slate-700 focus:border-teal-500 rounded px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:outline-none"
                        />
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label
                        htmlFor="sync-helper-autosync"
                        className="flex items-center gap-2 text-slate-300 cursor-pointer"
                      >
                        <input
                          id="sync-helper-autosync"
                          name="helperAutoSync"
                          type="checkbox"
                          checked={helperAutoSyncDraft}
                          onChange={(e) =>
                            setHelperAutoSyncDraft(e.target.checked)
                          }
                          className="accent-teal-500"
                        />
                        <span>Auto-push changes</span>
                      </label>
                      <button
                        type="submit"
                        disabled={
                          busyAction ||
                          !helperUrlDraft.trim() ||
                          !helperTokenDraft.trim()
                        }
                        className="px-3.5 py-1.5 rounded bg-teal-700 hover:bg-teal-600 disabled:opacity-40 text-white font-semibold border border-teal-400"
                      >
                        Connect Local Helper
                      </button>
                    </div>
                  </form>
                );

    if (!localHelper?.enabled && (isCoarseMobile || fsSupported)) {
      return (
        <details
          key="sync-local-helper"
          className="p-4 rounded bg-slate-950 border border-slate-800 space-y-3"
        >
          <summary className="cursor-pointer list-none flex flex-wrap items-center justify-between gap-2 select-none">
            <div className="flex items-center gap-2 text-slate-200 font-semibold">
              <Server size={15} className="text-slate-400 shrink-0" />
              <span>Advanced: Local Helper Daemon (127.0.0.1 / Syncthing)</span>
            </div>
            <span className="font-mono text-[11px] text-slate-400">
              Desktop CLI · Expand
            </span>
          </summary>
          <div className="pt-2">{inner}</div>
        </details>
      );
    }

    return (
      <div
        key="sync-local-helper"
        className="p-4 rounded bg-slate-950 border border-slate-700 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-slate-100 font-semibold">
            <Server size={15} className="text-teal-400 shrink-0" />
            <span>Local Helper Sync (127.0.0.1)</span>
          </div>
          <span className="font-mono text-[11px] text-teal-400">
            Desktop Firefox / Safari · Syncthing
          </span>
        </div>
        {inner}
      </div>
    );
  };

  const renderGitHubCard = () => (
    <div
      key="sync-github"
      className="p-4 rounded bg-slate-950 border border-slate-700 space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-slate-100 font-semibold">
          <Cloud size={15} className="text-teal-400 shrink-0" />
          <span>Private GitHub Repo Sync</span>
        </div>
        <span className="font-mono text-[11px] text-teal-400">
          {!fsSupported ? "Recommended · Desktop + Mobile" : "Desktop + Mobile"}
        </span>
      </div>

      {githubSync?.enabled ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-slate-300">
              Linked to{" "}
              <code className="font-mono text-teal-300">
                {githubSync.owner}/{githubSync.repo}@{githubSync.branch}:
                {githubSync.path}
              </code>
            </span>
            {githubSync.lastSyncedAt && (
              <span className="font-mono text-[11px] text-slate-500">
                Synced{" "}
                {new Date(githubSync.lastSyncedAt).toLocaleTimeString()}
              </span>
            )}
          </div>

          {githubModifiedExternally && (
            <div className="p-2.5 rounded bg-amber-950/60 border border-amber-600 flex flex-wrap items-center justify-between gap-2 text-amber-200">
              <span className="flex items-center gap-1.5">
                <AlertTriangle size={14} className="shrink-0" />
                Remote GitHub file was updated on another device.
              </span>
              <button
                type="button"
                disabled={busyAction}
                onClick={() =>
                  runAction(async () => {
                    const summary = await onPullFromGitHub("merge");
                    setStatusMsg(
                      summary && summary.historyAdded > 0
                        ? `Pulled GitHub updates (+${summary.albumsAdded} albums, +${summary.historyAdded} history).`
                        : "Pulled external updates from GitHub.",
                    );
                  })
                }
                className="px-3 py-1 rounded bg-teal-700 hover:bg-teal-600 text-white font-semibold shrink-0"
              >
                Pull Changes
              </button>
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busyAction}
              onClick={() =>
                runAction(async () => {
                  const summary = await onPullFromGitHub("merge");
                  setStatusMsg(
                    summary && summary.historyAdded > 0
                      ? `Merged GitHub file (+${summary.albumsAdded} albums, +${summary.historyAdded} history).`
                      : "Merged GitHub file into IndexedDB.",
                  );
                })
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700"
            >
              <RefreshCw size={12} />
              Pull (Merge)
            </button>
            <button
              type="button"
              disabled={busyAction}
              onClick={() =>
                runAction(async () => {
                  const saved = await onPushToGitHub();
                  setStatusMsg(
                    saved
                      ? "Pushed current library commit to GitHub."
                      : "Push paused: remote GitHub file changed on another device. Pull first to avoid overwriting newer edits.",
                  );
                })
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-teal-700 hover:bg-teal-600 text-white font-semibold border border-teal-400"
            >
              Push to GitHub
            </button>
            <button
              type="button"
              disabled={busyAction}
              onClick={() => runAction(onDisconnectGitHubSync)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-slate-900 hover:bg-slate-800 text-rose-300 border border-slate-800"
            >
              <Unlink size={12} />
              Disconnect
            </button>
          </div>

          <label
            htmlFor="sync-gh-autosync-connected"
            className="flex items-center gap-2 pt-2 border-t border-slate-800 text-slate-300 cursor-pointer"
          >
            <input
              id="sync-gh-autosync-connected"
              name="githubAutoSyncConnected"
              type="checkbox"
              checked={githubSync.autoSync}
              onChange={(e) =>
                void onUpdateGitHubSyncOptions({
                  autoSync: e.target.checked,
                })
              }
              className="accent-teal-500"
            />
            <span>Auto-commit library changes to GitHub (debounced)</span>
          </label>
        </div>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void runAction(async () => {
              const res = await onConnectGitHubSync({
                owner: ghOwnerDraft,
                repo: ghRepoDraft,
                branch: ghBranchDraft,
                path: ghPathDraft,
                token: ghTokenDraft,
                autoSync: ghAutoSyncDraft,
              });
              setStatusMsg(
                res.createdFile
                  ? "Connected GitHub and created your library file."
                  : res.summary
                    ? `Connected GitHub & merged (+${res.summary.albumsAdded} albums, +${res.summary.playlistsAdded} playlists).`
                    : "Connected GitHub Repo Sync.",
              );
            });
          }}
          className="space-y-3"
        >
          <p className="text-xs text-slate-400 leading-relaxed">
            Sync directly with a single private GitHub repo using a fine-grained
            Personal Access Token scoped to{" "}
            <strong className="text-slate-200">Contents: Read and write</strong>
            . Your token stays only in local browser IndexedDB and is never
            exported.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label
                htmlFor="sync-gh-owner"
                className="block text-[11px] font-medium text-slate-300 mb-1"
              >
                GitHub Owner / Username
              </label>
              <input
                id="sync-gh-owner"
                name="githubOwner"
                type="text"
                value={ghOwnerDraft}
                onChange={(e) => setGhOwnerDraft(e.target.value)}
                placeholder="your-username"
                className="w-full bg-slate-900 border border-slate-700 focus:border-teal-500 rounded px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none"
              />
            </div>
            <div>
              <label
                htmlFor="sync-gh-repo"
                className="block text-[11px] font-medium text-slate-300 mb-1"
              >
                Private Repo Name
              </label>
              <input
                id="sync-gh-repo"
                name="githubRepo"
                type="text"
                value={ghRepoDraft}
                onChange={(e) => setGhRepoDraft(e.target.value)}
                placeholder="woundup-library"
                className="w-full bg-slate-900 border border-slate-700 focus:border-teal-500 rounded px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none"
              />
            </div>
            <div>
              <label
                htmlFor="sync-gh-branch"
                className="block text-[11px] font-medium text-slate-300 mb-1"
              >
                Branch
              </label>
              <input
                id="sync-gh-branch"
                name="githubBranch"
                type="text"
                value={ghBranchDraft}
                onChange={(e) => setGhBranchDraft(e.target.value)}
                placeholder="main"
                className="w-full bg-slate-900 border border-slate-700 focus:border-teal-500 rounded px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:outline-none"
              />
            </div>
            <div>
              <label
                htmlFor="sync-gh-path"
                className="block text-[11px] font-medium text-slate-300 mb-1"
              >
                File Path (.yaml / .json)
              </label>
              <input
                id="sync-gh-path"
                name="githubPath"
                type="text"
                value={ghPathDraft}
                onChange={(e) => setGhPathDraft(e.target.value)}
                placeholder="woundup-albums.yaml"
                className="w-full bg-slate-900 border border-slate-700 focus:border-teal-500 rounded px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:outline-none"
              />
            </div>
          </div>
          <div>
            <label
              htmlFor="sync-gh-token"
              className="block text-[11px] font-medium text-slate-300 mb-1"
            >
              Fine-Grained Personal Access Token
            </label>
            <input
              id="sync-gh-token"
              name="githubToken"
              type="password"
              autoComplete="off"
              value={ghTokenDraft}
              onChange={(e) => setGhTokenDraft(e.target.value)}
              placeholder="github_pat_..."
              className="w-full bg-slate-900 border border-slate-700 focus:border-teal-500 rounded px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:outline-none"
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor="sync-gh-autosync"
              className="flex items-center gap-2 text-slate-300 cursor-pointer"
            >
              <input
                id="sync-gh-autosync"
                name="githubAutoSync"
                type="checkbox"
                checked={ghAutoSyncDraft}
                onChange={(e) => setGhAutoSyncDraft(e.target.checked)}
                className="accent-teal-500"
              />
              <span>Auto-commit changes</span>
            </label>
            <button
              type="submit"
              disabled={
                busyAction ||
                !ghOwnerDraft.trim() ||
                !ghRepoDraft.trim() ||
                !ghTokenDraft.trim()
              }
              className="px-3.5 py-1.5 rounded bg-teal-700 hover:bg-teal-600 disabled:opacity-40 text-white font-semibold border border-teal-400"
            >
              Connect GitHub Repo
            </button>
          </div>
        </form>
      )}
    </div>
  );

  const renderBrowserDiskCard = () => (
    <div
      key="sync-browser-disk"
      className={`p-4 rounded bg-slate-950 border space-y-3 ${
        fsSupported ? "border-slate-700" : "border-slate-800"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-slate-100 font-semibold">
          <FolderSync
            size={15}
            className={fsSupported ? "text-teal-400 shrink-0" : "text-slate-400 shrink-0"}
          />
          <span>Direct Browser Disk Sync (Chromium)</span>
        </div>
        <span className="font-mono text-[11px] text-teal-400">
          {fsSupported ? "Recommended · 1-Click" : "Chrome / Brave / Edge Only"}
        </span>
      </div>

      {!fsSupported ? (
        <p className="text-xs text-slate-400">
          Direct File System Access linking is unavailable in this browser
          (Firefox/Safari/iOS). Use{" "}
          <strong className="text-slate-200">Private GitHub Repo Sync</strong>{" "}
          or <strong className="text-slate-200">Local Helper Sync</strong>{" "}
          above instead.
        </p>
      ) : hasLinkedFile ? (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-slate-200 font-semibold">
              {syncMeta.linkedFileName ?? "Linked File"}
            </span>
            {syncMeta.lastSyncedAt && (
              <span className="font-mono text-[11px] text-slate-500">
                Synced {new Date(syncMeta.lastSyncedAt).toLocaleTimeString()}
              </span>
            )}
          </div>

          {diskNeedsReconnect && (
            <div className="p-2.5 rounded bg-amber-950/50 border border-amber-700/60 flex items-center justify-between gap-2 text-amber-200">
              <span>Browser needs permission re-granted after reload.</span>
              <button
                type="button"
                onClick={() => runAction(onReconnectFile)}
                className="px-3 py-1 rounded bg-amber-600 hover:bg-amber-500 text-white font-semibold"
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
                className="px-3 py-1 rounded bg-teal-700 hover:bg-teal-600 text-white font-semibold shrink-0"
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
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700"
            >
              <RefreshCw size={12} />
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
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-teal-700 hover:bg-teal-600 text-white font-semibold border border-teal-400"
            >
              Save to Disk Now
            </button>
            <button
              type="button"
              onClick={() => runAction(onUnlinkFile)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-slate-900 hover:bg-slate-800 text-rose-300 border border-slate-800"
            >
              <Unlink size={12} />
              Unlink
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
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
            className="p-3 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 text-left space-y-1 transition-colors"
          >
            <div className="flex items-center gap-2 font-semibold text-teal-400 text-xs">
              <FolderOpen size={14} />
              Link Existing File
            </div>
            <p className="text-xs text-slate-400">
              Pick an existing <code className="font-mono">albums.yaml</code> or{" "}
              <code className="font-mono">.json</code> file directly.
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
            className="p-3 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 text-left space-y-1 transition-colors"
          >
            <div className="flex items-center gap-2 font-semibold text-slate-200 text-xs">
              <FilePlus2 size={14} />
              Create New Sync File
            </div>
            <p className="text-xs text-slate-400">
              Save your current library to a new linked disk file.
            </p>
          </button>
        </div>
      )}
    </div>
  );

  const orderedSyncCards = (() => {
    const entries: Array<{ active: boolean; priority: number; render: () => React.ReactNode }> = [
      {
        active: hasLinkedFile,
        priority: fsSupported ? 1 : 3,
        render: renderBrowserDiskCard,
      },
      {
        active: Boolean(githubSync?.enabled),
        priority: fsSupported ? 2 : 1,
        render: renderGitHubCard,
      },
      {
        active: Boolean(localHelper?.enabled),
        priority: fsSupported ? 3 : 2,
        render: renderLocalHelperCard,
      },
    ];
    return entries
      .sort((a, b) => {
        if (a.active !== b.active) return a.active ? -1 : 1;
        return a.priority - b.priority;
      })
      .map((e) => e.render());
  })();

  return (
    <div
      className="fixed inset-0 z-[60] bg-black/75 flex items-center justify-center p-3 sm:p-4 font-sans"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="data-sync-modal-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl bg-slate-900 border-2 border-slate-700 rounded shadow-2xl max-h-[90vh] flex flex-col focus:outline-none"
      >
        <div className="px-5 pt-4 border-b border-slate-800 shrink-0">
          <div className="flex items-center justify-between gap-2 mb-3">
            <h2
              id="data-sync-modal-title"
              className="text-base font-bold text-slate-100 truncate"
            >
              Settings, Sync &amp; Local Data
            </h2>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="p-1.5 rounded text-slate-400 hover:text-white hover:bg-slate-800 shrink-0"
            >
              <X size={18} />
            </button>
          </div>
          <div
            role="tablist"
            aria-label="Settings and data sections"
            className="flex flex-nowrap items-center gap-1 overflow-x-auto no-scrollbar -mx-5 px-5"
          >
            {tabBtn("settings", "Settings")}
            {tabBtn(
              "skip-tracks",
              skippedTrackUrls.length > 0
                ? `Skip Tracks (${skippedTrackUrls.length})`
                : "Skip Tracks",
            )}
            {tabBtn("disk", "Sync")}
            {tabBtn("import", "Import")}
            {tabBtn("export", "Export & AI")}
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
                Your library always lives offline in browser IndexedDB. Connect
                any sync option below to share a{" "}
                <code className="font-mono text-teal-400">.yaml</code> or{" "}
                <code className="font-mono text-teal-400">.json</code> file
                across browsers, devices, Syncthing, or your IDE.
              </p>

              {orderedSyncCards}

              <label
                htmlFor="sync-include-history"
                className="flex items-center gap-2 px-3 py-2.5 rounded bg-slate-950/70 border border-slate-800 text-slate-300 cursor-pointer"
              >
                <input
                  id="sync-include-history"
                  name="includeHistoryInSyncFile"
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
                  Include playback history in sync files (disable for cleaner
                  Git diffs)
                </span>
              </label>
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
                  <label
                    htmlFor="sync-import-yaml-text"
                    className="text-slate-400"
                  >
                    Or paste structured YAML / JSON (including AI-chat{" "}
                    <code className="font-mono">```yaml</code> blocks):
                  </label>
                  <button
                    type="button"
                    onClick={() => importFileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 font-semibold"
                  >
                    <Upload size={13} />
                    Load File
                  </button>
                  <input
                    ref={importFileInputRef}
                    id="sync-import-file"
                    name="syncImportFile"
                    type="file"
                    accept=".yaml,.yml,.json"
                    onChange={(e) => {
                      handleFileUpload(e);
                      e.target.value = "";
                    }}
                    className="hidden"
                  />
                </div>

                <textarea
                  id="sync-import-yaml-text"
                  name="syncImportYamlText"
                  rows={8}
                  value={importText}
                  onChange={(e) => setImportText(e.target.value)}
                  placeholder={`version: 1\nalbums:\n  - title: "Selected Ambient Works"\n    artist: "Aphex Twin"\n    youtubePlaylistId: "OLAK5uy_..."\n    tags: ["ambient-techno", "90s"]`}
                  className="w-full bg-slate-950 border border-slate-700 focus:border-teal-500 rounded p-3 font-mono text-xs text-slate-100 placeholder-slate-600 focus:outline-none"
                />

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-4">
                    <label
                      htmlFor="sync-import-mode-merge"
                      className="flex items-center gap-1.5 cursor-pointer"
                    >
                      <input
                        id="sync-import-mode-merge"
                        type="radio"
                        name="importMode"
                        checked={importMode === "merge"}
                        onChange={() => setImportMode("merge")}
                        className="accent-teal-500"
                      />
                      <span>Merge (upsert &amp; keep existing)</span>
                    </label>
                    <label
                      htmlFor="sync-import-mode-replace"
                      className="flex items-center gap-1.5 cursor-pointer"
                    >
                      <input
                        id="sync-import-mode-replace"
                        type="radio"
                        name="importMode"
                        checked={importMode === "replace"}
                        onChange={() => setImportMode("replace")}
                        className="accent-teal-500"
                      />
                      <span className="text-amber-300">Replace library</span>
                    </label>
                    <label
                      htmlFor="sync-import-include-history"
                      className="flex items-center gap-1.5 cursor-pointer text-slate-400"
                    >
                      <input
                        id="sync-import-include-history"
                        name="importHistory"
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
                    className="px-4 py-2 rounded bg-teal-700 hover:bg-teal-600 disabled:opacity-40 text-white font-semibold border border-teal-400"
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
                <div className="font-semibold text-slate-100">
                  Download Local Backup
                </div>
                <label
                  htmlFor="export-include-history"
                  className="flex items-center gap-2 text-slate-300 cursor-pointer"
                >
                  <input
                    id="export-include-history"
                    name="exportIncludeHistory"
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
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="font-semibold text-slate-100">
                    Playback Preferences
                  </div>
                  {toggleSavedFlash && (
                    <span
                      role="status"
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-teal-950 border border-teal-600/60 text-[11px] text-teal-300 font-medium"
                    >
                      <Check size={11} />
                      Saved
                    </span>
                  )}
                </div>

                <div className="space-y-2.5">
                  <label
                    htmlFor="setting-auto-advance"
                    className="flex items-center gap-2.5 text-slate-200 cursor-pointer"
                  >
                    <input
                      id="setting-auto-advance"
                      name="autoAdvanceOnAlbumEnd"
                      type="checkbox"
                      checked={settings.autoAdvanceOnAlbumEnd}
                      onChange={(e) => {
                        void onUpdateSettings({
                          autoAdvanceOnAlbumEnd: e.target.checked,
                        });
                        flashToggleSaved();
                      }}
                      className="accent-teal-500"
                    />
                    <span>
                      Auto-advance to next album in rotation when an album finishes
                    </span>
                  </label>

                  <label
                    htmlFor="setting-auto-skip-errors"
                    className="flex items-center gap-2.5 text-slate-200 cursor-pointer"
                  >
                    <input
                      id="setting-auto-skip-errors"
                      name="autoSkipErrorAlbums"
                      type="checkbox"
                      checked={settings.autoSkipErrorAlbums}
                      onChange={(e) => {
                        void onUpdateSettings({
                          autoSkipErrorAlbums: e.target.checked,
                        });
                        flashToggleSaved();
                      }}
                      className="accent-teal-500"
                    />
                    <span>
                      Auto-skip albums when YouTube reports an unavailable/disabled
                      embed
                    </span>
                  </label>

                  <label
                    htmlFor="setting-keep-screen-awake"
                    className="flex items-center gap-2.5 text-slate-200 cursor-pointer"
                  >
                    <input
                      id="setting-keep-screen-awake"
                      name="keepScreenAwake"
                      type="checkbox"
                      checked={settings.keepScreenAwake}
                      onChange={(e) => {
                        void onUpdateSettings({
                          keepScreenAwake: e.target.checked,
                        });
                        flashToggleSaved();
                      }}
                      className="accent-teal-500"
                    />
                    <span>
                      Keep screen awake while playing (prevents auto-lock on
                      supported browsers)
                    </span>
                  </label>
                </div>

                <form
                  onSubmit={handleSaveSettings}
                  className="pt-3 border-t border-slate-800/80 flex flex-wrap items-end gap-2.5"
                >
                  <div>
                    <label
                      htmlFor="setting-dusty-threshold"
                      className="block text-xs font-medium text-slate-300 mb-1"
                    >
                      Rediscover Threshold (days untouched)
                    </label>
                    <input
                      id="setting-dusty-threshold"
                      name="dustyThresholdDays"
                      type="number"
                      min={1}
                      max={3650}
                      value={dustyDraft}
                      onChange={(e) => setDustyDraft(e.target.value)}
                      className="w-32 bg-slate-950 border border-slate-700 focus:border-teal-500 rounded px-3 py-1.5 font-mono text-slate-100 focus:outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded bg-teal-700 hover:bg-teal-600 text-white font-semibold border border-teal-400"
                  >
                    <Settings size={13} />
                    Apply
                  </button>
                </form>
              </div>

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
