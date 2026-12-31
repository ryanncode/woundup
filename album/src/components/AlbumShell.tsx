"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  Disc3,
  Download,
  FileText,
  FolderSync,
  HelpCircle,
  Menu,
  PanelLeftOpen,
  RefreshCw,
  Settings,
  Timer,
  WifiOff,
  X,
} from "lucide-react";
import {
  collectTagFacets,
  computeAlbumPlaybackStats,
} from "../rotation/filter";
import { useAlbumStore } from "../store/useAlbumStore";
import { isAlbumPlayable, type AlbumRecord, type GenrePlaylist } from "../types/schema";
import { AppGuideModal } from "./AppGuideModal";
import { DataSyncModal, type SyncModalTab } from "./DataSyncModal";
import { HistoryView } from "./HistoryView";
import { MarkdownImportModal } from "./MarkdownImportModal";
import { PlayerDock } from "./PlayerDock";
import { PlaylistHelpModal } from "./PlaylistHelpModal";
import { PlaylistModal } from "./PlaylistModal";
import { PlaylistSidebar } from "./PlaylistSidebar";
import { PlaylistView } from "./PlaylistView";
import { QuickAddModal } from "./QuickAddModal";

interface AlbumShellProps {
  installPromptAvailable?: boolean;
  onPromptInstall?: () => void;
  swUpdateReady?: boolean;
  onReloadForSwUpdate?: () => void;
  wakeLockActive?: boolean;
}

export function AlbumShell({
  installPromptAvailable,
  onPromptInstall,
  swUpdateReady,
  onReloadForSwUpdate,
  wakeLockActive = false,
}: AlbumShellProps) {
  const store = useAlbumStore();

  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [editingAlbum, setEditingAlbum] = useState<AlbumRecord | null>(null);
  const [playlistModalOpen, setPlaylistModalOpen] = useState(false);
  const [editingPlaylist, setEditingPlaylist] = useState<GenrePlaylist | null>(
    null,
  );
  const [playlistModalConfirmDelete, setPlaylistModalConfirmDelete] =
    useState(false);
  const [syncModalOpen, setSyncModalOpen] = useState(false);
  const [syncInitialTab, setSyncInitialTab] =
    useState<SyncModalTab>("settings");
  const [appGuideOpen, setAppGuideOpen] = useState(false);
  const [helpModalOpen, setHelpModalOpen] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const [currentPlayingTrack, setCurrentPlayingTrack] = useState<{
    url: string;
    label?: string;
  } | null>(null);
  const [markdownModalOpen, setMarkdownModalOpen] = useState(false);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  function showToast(message: string) {
    setToastMessage(message);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastMessage(null);
      toastTimerRef.current = null;
    }, 2600);
  }

  const statsMap = useMemo(
    () =>
      computeAlbumPlaybackStats(
        store.albums,
        store.history,
        store.settings.dustyThresholdDays,
      ),
    [store.albums, store.history, store.settings.dustyThresholdDays],
  );

  const dustyCount = useMemo(() => {
    let count = 0;
    for (const s of statsMap.values()) {
      if (s.isDusty) count += 1;
    }
    return count;
  }, [statsMap]);

  const allTagsList = useMemo(
    () =>
      collectTagFacets(store.albums, store.playlists).map((f) => f.tag),
    [store.albums, store.playlists],
  );

  const selectedPlaylist = useMemo(
    () =>
      store.playlists.find((p) => p.id === store.selectedPlaylistId) ?? null,
    [store.playlists, store.selectedPlaylistId],
  );

  const currentAlbum = useMemo(
    () => store.albums.find((a) => a.id === store.currentAlbumId) ?? null,
    [store.albums, store.currentAlbumId],
  );

  const activeRotationPlaylist = useMemo(
    () =>
      store.playlists.find((p) => p.id === store.rotationPlaylistId) ?? null,
    [store.playlists, store.rotationPlaylistId],
  );

  const currentResumeStats = currentAlbum
    ? statsMap.get(currentAlbum.id)
    : undefined;

  function openNewAlbum() {
    setEditingAlbum(null);
    setQuickAddOpen(true);
  }

  function openEditAlbum(album: AlbumRecord) {
    setEditingAlbum(album);
    setQuickAddOpen(true);
  }

  function openNewPlaylist() {
    setEditingPlaylist(null);
    setPlaylistModalConfirmDelete(false);
    setPlaylistModalOpen(true);
  }

  function openEditPlaylist(pl: GenrePlaylist) {
    setEditingPlaylist(pl);
    setPlaylistModalConfirmDelete(false);
    setPlaylistModalOpen(true);
  }

  function openDeletePlaylist(pl: GenrePlaylist) {
    setEditingPlaylist(pl);
    setPlaylistModalConfirmDelete(true);
    setPlaylistModalOpen(true);
  }

  function openSyncModal(tab: SyncModalTab) {
    setSyncInitialTab(tab);
    setSyncModalOpen(true);
  }

  const hasAnySyncAlert =
    store.diskModifiedExternally ||
    store.localHelperModifiedExternally ||
    store.githubModifiedExternally ||
    store.diskNeedsReconnect;
  const hasAnySyncEnabled = Boolean(
    store.syncMeta.linkedFileName ||
      store.remoteSync.localHelper?.enabled ||
      store.remoteSync.github?.enabled,
  );

  function handleQueueNext(albumId: string) {
    const alb = store.albums.find((a) => a.id === albumId);
    store.queueAlbumNext(albumId);
    if (alb && isAlbumPlayable(alb)) {
      showToast(`Queued next: ${alb.artist} — ${alb.title}`);
    }
  }

  function handleMarkAlbumPlayed(
    albumId: string,
    playlistId?: string | null,
  ) {
    const alb = store.albums.find((a) => a.id === albumId);
    void store.markAlbumPlayed(albumId, playlistId);
    if (alb) {
      showToast(`Marked played: ${alb.title}`);
    }
  }

  if (!store.hydrated) {
    return (
      <div className="flex-1 flex items-center justify-center text-slate-300 font-mono text-xs uppercase tracking-widest py-24">
        Initializing Local Album Store...
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col text-slate-100 font-sans">
      {/* Unified 48px PWA Header (replaces marketing site Navbar on /album) */}
      <header className="sticky top-0 z-30 h-12 bg-slate-950/95 backdrop-blur border-b border-slate-800 px-3 sm:px-4 flex items-center justify-between gap-2 sm:gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => setMobileSidebarOpen(true)}
            className="lg:hidden min-w-9 min-h-9 inline-flex items-center justify-center rounded bg-slate-900 border border-slate-800 text-slate-300 hover:text-white"
            aria-label="Open menu"
          >
            <Menu size={17} />
          </button>

          {store.settings.sidebarCollapsed && (
            <button
              type="button"
              onClick={() =>
                void store.updateSettings({
                  sidebarCollapsed: false,
                })
              }
              className="hidden lg:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded bg-slate-900 hover:bg-slate-800 border border-slate-800 text-xs text-slate-300 hover:text-white"
              title="Show sidebar"
              aria-label="Show sidebar"
            >
              <PanelLeftOpen size={15} />
              <span className="font-semibold">Sidebar</span>
            </button>
          )}

          <a
            href="/"
            title="Back to Wound Up Here"
            className="inline-flex items-center gap-1.5 px-2 py-1 rounded hover:bg-slate-900 text-slate-300 hover:text-white transition-colors shrink-0"
          >
            <ArrowLeft size={14} className="text-slate-400" />
            <span className="w-6 h-6 rounded bg-teal-700 border border-teal-500/80 flex items-center justify-center shrink-0">
              <Disc3 size={13} className="text-white" />
            </span>
            <span className="hidden sm:inline font-bold text-xs tracking-wide text-slate-100 whitespace-nowrap">
              Wound Up
            </span>
          </a>

          <span
            aria-hidden="true"
            className="hidden sm:inline text-slate-700 select-none"
          >
            /
          </span>

          <span className="text-xs sm:text-sm font-semibold text-slate-200 truncate">
            {store.activeView === "playlist" && selectedPlaylist
              ? selectedPlaylist.name
              : store.activeView === "dusty"
                ? "Rediscover"
                : store.activeView === "history"
                  ? "Playback History"
                  : "All Albums"}
          </span>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {swUpdateReady && onReloadForSwUpdate && (
            <button
              type="button"
              onClick={onReloadForSwUpdate}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded bg-teal-950 border border-teal-500 text-xs text-teal-300 font-semibold"
            >
              <RefreshCw size={12} />
              Update
            </button>
          )}

          {installPromptAvailable && onPromptInstall && (
            <button
              type="button"
              onClick={onPromptInstall}
              className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded bg-slate-900 hover:bg-slate-800 border border-teal-500/60 text-xs text-teal-300 font-semibold"
            >
              <Download size={13} />
              Install App
            </button>
          )}

          <button
            type="button"
            onClick={() => setAppGuideOpen(true)}
            aria-label="Open App Guide"
            title="How to use Wound Up Album Rotation"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded bg-slate-900 hover:bg-slate-800 border border-slate-800 text-xs text-slate-300 hover:text-teal-300 font-medium transition-colors"
          >
            <HelpCircle size={14} />
            <span className="hidden md:inline">Guide</span>
          </button>

          <button
            type="button"
            onClick={() => setMarkdownModalOpen(true)}
            aria-label="Import playlists (.md, .yaml, .json)"
            title="Import playlists (.md, .yaml, .json)"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs text-teal-300 font-semibold transition-colors"
          >
            <FileText size={13} />
            <span className="hidden sm:inline">Import</span>
          </button>

          <button
            type="button"
            onClick={() =>
              openSyncModal(hasAnySyncAlert ? "disk" : "settings")
            }
            aria-label={
              store.syncMeta.linkedFileName
                ? `Settings and sync (linked: ${store.syncMeta.linkedFileName})`
                : "Settings and sync"
            }
            title={
              store.syncMeta.linkedFileName
                ? `Linked: ${store.syncMeta.linkedFileName}`
                : "Settings, skip tracks, & sync"
            }
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border text-xs font-semibold transition-colors ${
              hasAnySyncAlert
                ? "bg-amber-950/60 hover:bg-amber-900/60 border-amber-600/80 text-amber-200"
                : "bg-slate-900 hover:bg-slate-800 border-slate-700 text-slate-200"
            }`}
          >
            {store.diskModifiedExternally ||
            store.localHelperModifiedExternally ||
            store.githubModifiedExternally ? (
              <AlertTriangle size={13} className="text-amber-400 shrink-0" />
            ) : hasAnySyncEnabled ? (
              <FolderSync size={13} className="text-teal-400 shrink-0" />
            ) : (
              <Settings size={13} className="text-slate-400 shrink-0" />
            )}
            <span className="hidden sm:inline max-w-44 truncate">
              {store.diskModifiedExternally ||
              store.localHelperModifiedExternally ||
              store.githubModifiedExternally
                ? "Sync Update!"
                : store.diskNeedsReconnect
                  ? "Reconnect File"
                  : store.syncMeta.linkedFileName
                    ? store.syncMeta.linkedFileName
                    : "Settings"}
            </span>
            <span className="sm:hidden text-xs text-slate-200">
              {hasAnySyncAlert ? "Sync" : "Settings"}
            </span>
            {hasAnySyncEnabled && !hasAnySyncAlert && (
              <span className="hidden sm:inline font-mono text-[11px] text-teal-400">
                Sync
              </span>
            )}
          </button>
        </div>
      </header>

      <div className="flex-1 flex min-w-0">
        <PlaylistSidebar
          playlists={store.playlists}
          albums={store.albums}
          savedQueries={store.savedQueries}
          totalAlbumsCount={store.albums.length}
          dustyAlbumsCount={dustyCount}
          historyCount={store.history.length}
          activeView={store.activeView}
          selectedPlaylistId={store.selectedPlaylistId}
          mobileOpen={mobileSidebarOpen}
          collapsed={store.settings.sidebarCollapsed}
          width={store.settings.sidebarWidth}
          onCloseMobile={() => setMobileSidebarOpen(false)}
          onToggleCollapse={() =>
            void store.updateSettings({
              sidebarCollapsed: !store.settings.sidebarCollapsed,
            })
          }
          onResizeWidth={(sidebarWidth) =>
            void store.updateSettings({ sidebarWidth })
          }
          onSelectView={store.setActiveView}
          onQuickPlayPlaylist={(plId) => store.startPlaylistRotation(plId)}
          onApplySavedQuery={store.applySavedTagQuery}
          onDeleteSavedQuery={store.deleteSavedTagQuery}
          onOpenNewPlaylist={openNewPlaylist}
          onOpenQuickAdd={openNewAlbum}
          onOpenHelp={() => setHelpModalOpen(true)}
          onAddDefaultPlaylist={(plId) => void store.addDefaultPlaylist(plId)}
          onReorderPlaylists={(orderedIds) =>
            void store.reorderPlaylists(orderedIds)
          }
          installPromptAvailable={installPromptAvailable}
          onPromptInstall={onPromptInstall}
        />

        <div
          className={`flex-1 min-w-0 flex flex-col ${
            currentAlbum ? "pb-20" : ""
          }`}
        >

        {/* Sync Notices / External Disk Alerts */}
        {(!store.isOnline ||
          store.diskModifiedExternally ||
          store.localHelperModifiedExternally ||
          store.githubModifiedExternally ||
          store.diskNeedsReconnect ||
          store.sessionEndAlert ||
          store.syncNotice) && (
          <div className="px-4 pt-3 space-y-2 font-mono">
            {store.sessionEndAlert && (
              <div
                role="status"
                aria-live="polite"
                className="px-3 py-2.5 rounded bg-amber-950/75 border border-amber-500/80 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-100"
              >
                <span className="flex items-center gap-2">
                  <Timer size={14} className="text-amber-300 shrink-0" />
                  <span>{store.sessionEndAlert}</span>
                </span>
                <div className="flex items-center gap-2 shrink-0">
                  {store.sessionBlock &&
                    store.sessionBlock.poolAlbumIds.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          const block = store.sessionBlock;
                          if (!block) return;
                          if (block.playlistId) {
                            store.startPlaylistRotation(
                              block.playlistId,
                              undefined,
                              block.poolAlbumIds,
                              block.poolLabel,
                            );
                          } else {
                            store.startCustomRotation(
                              block.poolAlbumIds,
                              undefined,
                              "dusty-first",
                              block.poolLabel,
                            );
                          }
                        }}
                        className="px-2.5 py-1 rounded bg-teal-700 hover:bg-teal-600 text-white text-[11px] font-bold uppercase"
                      >
                        New Session
                      </button>
                    )}
                  <button
                    type="button"
                    onClick={() => store.dismissSessionEndAlert()}
                    aria-label="Dismiss session alert"
                    className="text-amber-300 hover:text-white"
                  >
                    <X size={14} />
                  </button>
                </div>
              </div>
            )}
            {!store.isOnline && (
              <div className="px-3 py-2 rounded bg-amber-950/60 border border-amber-700/50 flex items-center gap-2 text-xs text-amber-300">
                <WifiOff size={14} className="shrink-0" />
                <span>Offline — library ready locally, streaming paused</span>
              </div>
            )}
            {store.diskModifiedExternally && (
              <div className="px-3 py-2 rounded bg-amber-950/70 border border-amber-600/80 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-200">
                <span className="flex items-center gap-2">
                  <AlertTriangle size={14} className="shrink-0" />
                  Linked file{" "}
                  <strong>{store.syncMeta.linkedFileName}</strong> changed on
                  disk (IDE / AI edit detected).
                </span>
                <button
                  type="button"
                  onClick={() => void store.syncFromDisk("merge")}
                  className="px-3 py-1 rounded bg-teal-700 hover:bg-teal-600 text-white text-[11px] font-bold uppercase"
                >
                  Load Disk Changes
                </button>
              </div>
            )}

            {store.localHelperModifiedExternally && (
              <div className="px-3 py-2 rounded bg-amber-950/70 border border-amber-600/80 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-200">
                <span className="flex items-center gap-2">
                  <AlertTriangle size={14} className="shrink-0" />
                  Local Helper file{" "}
                  <strong>
                    {store.remoteSync.localHelper?.fileName ?? "library"}
                  </strong>{" "}
                  changed externally (Syncthing / IDE).
                </span>
                <button
                  type="button"
                  onClick={() => void store.pullFromLocalHelper("merge")}
                  className="px-3 py-1 rounded bg-teal-700 hover:bg-teal-600 text-white text-[11px] font-bold uppercase"
                >
                  Pull Local Helper Changes
                </button>
              </div>
            )}

            {store.githubModifiedExternally && (
              <div className="px-3 py-2 rounded bg-amber-950/70 border border-amber-600/80 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-200">
                <span className="flex items-center gap-2">
                  <AlertTriangle size={14} className="shrink-0" />
                  GitHub file{" "}
                  <strong>
                    {store.remoteSync.github?.owner}/
                    {store.remoteSync.github?.repo}:
                    {store.remoteSync.github?.path}
                  </strong>{" "}
                  changed remotely.
                </span>
                <button
                  type="button"
                  onClick={() => void store.pullFromGitHub("merge")}
                  className="px-3 py-1 rounded bg-teal-700 hover:bg-teal-600 text-white text-[11px] font-bold uppercase"
                >
                  Pull GitHub Changes
                </button>
              </div>
            )}

            {store.diskNeedsReconnect && (
              <div className="px-3 py-2 rounded bg-slate-900 border border-amber-700/60 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-200">
                <span>
                  Reconnect permission for linked file{" "}
                  <strong>{store.syncMeta.linkedFileName}</strong>.
                </span>
                <button
                  type="button"
                  onClick={() => void store.reconnectDiskFile()}
                  className="px-3 py-1 rounded bg-amber-600 hover:bg-amber-500 text-white text-[11px] font-bold uppercase"
                >
                  Reconnect
                </button>
              </div>
            )}

            {store.syncNotice && (
              <div className="px-3 py-2 rounded bg-teal-950/50 border border-teal-700/60 flex items-center justify-between gap-2 text-xs text-teal-200">
                <span>{store.syncNotice}</span>
                <button
                  type="button"
                  onClick={() => store.setSyncNotice(null)}
                  aria-label="Dismiss notice"
                  className="text-teal-400 hover:text-white"
                >
                  <X size={14} />
                </button>
              </div>
            )}
          </div>
        )}

        {/* Top Prominent Playback Hero */}
        <PlayerDock
          currentAlbum={currentAlbum}
          activePlaylist={activeRotationPlaylist}
          rotationScopeLabel={store.rotationScopeLabel}
          wakeLockActive={wakeLockActive}
          rotationQueue={store.rotationQueue}
          sessionBlock={store.sessionBlock}
          albums={store.albums}
          isPlaying={store.isPlaying}
          playbackNonce={store.playbackNonce}
          currentTrackIndex={store.currentTrackIndex}
          totalTracks={store.totalTracks}
          currentTimeSeconds={store.currentTimeSeconds}
          trackDurationSeconds={store.trackDurationSeconds}
          resumeTrackIndex={currentResumeStats?.resumeTrackIndex}
          resumeTimeSeconds={currentResumeStats?.resumeTimeSeconds}
          playerError={store.playerError}
          isOnline={store.isOnline}
          skippedTrackUrls={store.settings.skippedTrackUrls}
          onPlayStateChange={store.setPlayingState}
          onPlaybackTick={store.recordPlaybackTick}
          onAlbumEnded={store.handleAlbumEnded}
          onPlayerError={store.setPlayerError}
          onAlbumVerified={(id) => store.markAlbumLinkStatus(id, "ok")}
          onStepRotation={store.stepRotation}
          onSelectQueueAlbum={store.selectQueueAlbum}
          onReorderQueue={store.reorderRotationQueue}
          onMoveQueueAlbum={store.moveRotationQueueAlbum}
          onRemoveFromQueue={store.removeFromRotationQueue}
          onCurrentTrackChange={setCurrentPlayingTrack}
        />

        {/* Main Workspace (Playlists / Albums / History underneath player) */}
        <div className="flex-1 p-3 sm:p-5">
          {store.activeView === "history" ? (
            <HistoryView
              history={store.history}
              albums={store.albums}
              playlists={store.playlists}
              onPlayAlbum={store.playAlbumFromContext}
              onClearHistory={store.clearPlaybackHistory}
            />
          ) : (
            <PlaylistView
              key={
                store.activeView === "playlist"
                  ? `pl:${store.selectedPlaylistId ?? "none"}`
                  : store.activeView
              }
              activeView={store.activeView}
              playlist={selectedPlaylist}
              albums={store.albums}
              playlists={store.playlists}
              statsMap={statsMap}
              dustyThresholdDays={store.settings.dustyThresholdDays}
              sessionDurationMinutes={store.settings.sessionDurationMinutes}
              shuffleCyclePlayedCount={
                selectedPlaylist
                  ? (store.shuffleCycles[selectedPlaylist.id]?.length ?? 0)
                  : 0
              }
              shuffleCycleTotalCount={
                selectedPlaylist
                  ? selectedPlaylist.albumIds.filter((id) => {
                      const alb = store.albums.find((a) => a.id === id);
                      return alb ? isAlbumPlayable(alb) : false;
                    }).length
                  : 0
              }
              viewMode={store.settings.viewMode}
              tagFilter={store.tagFilter}
              currentAlbumId={store.currentAlbumId}
              isPlaying={store.isPlaying}
              onChangeViewMode={(mode) =>
                void store.updateSettings({ viewMode: mode })
              }
              onChangeSessionDuration={(minutes) =>
                void store.updateSettings({ sessionDurationMinutes: minutes })
              }
              onResetShuffleCycle={(plId) =>
                void store.resetPlaylistShuffleCycle(plId)
              }
              onUpdatePlaylistMode={(plId, mode) =>
                void store.updatePlaylist(plId, { rotationMode: mode })
              }
              onEditPlaylist={openEditPlaylist}
              onDeletePlaylist={openDeletePlaylist}
              onCleanOrphanedAlbums={store.cleanOrphanedAlbums}
              onStartPlaylistRotation={store.startPlaylistRotation}
              onStartCustomRotation={(albumIds, mode, poolLabel) =>
                store.startCustomRotation(albumIds, undefined, mode, poolLabel)
              }
              onPlayAlbum={store.playAlbumFromContext}
              onQueueNext={handleQueueNext}
              onMarkAlbumPlayed={handleMarkAlbumPlayed}
              onEditAlbum={openEditAlbum}
              onLinkYouTubeUrl={store.linkAlbumToYouTubeUrl}
              onSetPlaylistAlbumTier={(plId, albId, tier) =>
                void store.setPlaylistAlbumTier(plId, albId, tier)
              }
              onSetPlaylistAlbumRole={(plId, albId, role) =>
                void store.setPlaylistAlbumRole(plId, albId, role)
              }
              onSetPlaylistAlbumSection={(plId, albId, sec) =>
                void store.setPlaylistAlbumSection(plId, albId, sec)
              }
              onSetPlaylistAlbumOrder={(plId, nextIds, sectionUpdate) =>
                void store.setPlaylistAlbumOrder(plId, nextIds, sectionUpdate)
              }
              onMovePlaylistSection={(plId, sec, dir) =>
                void store.movePlaylistSection(plId, sec, dir)
              }
              onAddExistingToPlaylist={(plId, albId) =>
                void store.addAlbumToPlaylist(plId, albId)
              }
              onRemoveFromPlaylist={(plId, albId) =>
                void store.removeAlbumFromPlaylist(plId, albId)
              }
              onMovePlaylistAlbum={(plId, from, to) =>
                void store.movePlaylistAlbum(plId, from, to)
              }
              onMovePlaylistAlbumEdge={(plId, albId, edge) =>
                void store.movePlaylistAlbumEdge(plId, albId, edge)
              }
              onReorderPlaylist={(plId, strat) =>
                void store.reorderPlaylistByStrategy(plId, strat)
              }
              onChangeTagFilter={store.setTagFilter}
              onCycleTag={store.cycleTagFilter}
              onClearTagFilter={store.clearTagFilter}
              onSaveTagQuery={(name) => store.saveCurrentTagQuery(name)}
              onOpenQuickAdd={openNewAlbum}
              onOpenNewPlaylist={openNewPlaylist}
              onOpenMarkdownImport={() => setMarkdownModalOpen(true)}
            />
          )}
        </div>
      </div>

      {/* Lightweight Action Toast (Queue Next / Mark Played feedback when scrolled down) */}
      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed right-4 z-50 flex items-center gap-2 px-3.5 py-2.5 rounded-lg bg-slate-900/95 border border-teal-500/70 shadow-xl text-xs text-teal-100 backdrop-blur max-w-xs sm:max-w-sm ${
            currentAlbum ? "bottom-20" : "bottom-4"
          }`}
        >
          <Check size={14} className="text-teal-400 shrink-0" />
          <span className="truncate">{toastMessage}</span>
        </div>
      )}

      {/* Modals */}
      <AppGuideModal
        open={appGuideOpen}
        onClose={() => setAppGuideOpen(false)}
        onOpenPlaylistHelp={() => setHelpModalOpen(true)}
      />
      <PlaylistHelpModal
        open={helpModalOpen}
        onClose={() => setHelpModalOpen(false)}
      />
      {quickAddOpen && (
        <QuickAddModal
          key={editingAlbum?.id ?? "new-album"}
          open={quickAddOpen}
          editingAlbum={editingAlbum}
          playlists={store.playlists}
          defaultPlaylistId={
            store.activeView === "playlist" ? store.selectedPlaylistId : null
          }
          existingTags={allTagsList}
          onClose={() => setQuickAddOpen(false)}
          onSave={async (payload, assignIds) => {
            let activeId = payload.id;
            if (
              editingAlbum &&
              editingAlbum.linkStatus === "unlinked" &&
              payload.sourceUrl
            ) {
              const linkRes = await store.linkAlbumToYouTubeUrl(
                editingAlbum.id,
                payload.sourceUrl,
              );
              if (linkRes.ok && linkRes.targetAlbumId) {
                activeId = linkRes.targetAlbumId;
              }
            }

            const saved = await store.upsertAlbum(
              { ...payload, id: activeId },
              [],
            );
            if (editingAlbum) {
              for (const pl of store.playlists) {
                const currentlyIn = pl.albumIds.includes(saved.id);
                const shouldBeIn = assignIds.includes(pl.id);
                if (!currentlyIn && shouldBeIn) {
                  await store.addAlbumToPlaylist(pl.id, saved.id);
                } else if (currentlyIn && !shouldBeIn) {
                  await store.removeAlbumFromPlaylist(pl.id, saved.id);
                }
              }
            } else {
              for (const plId of assignIds) {
                await store.addAlbumToPlaylist(plId, saved.id);
              }
            }
          }}
          onDelete={store.deleteAlbum}
        />
      )}

      {playlistModalOpen && (
        <PlaylistModal
          key={`${editingPlaylist?.id ?? "new-playlist"}-${playlistModalConfirmDelete ? "delete" : "edit"}`}
          open={playlistModalOpen}
          editingPlaylist={editingPlaylist}
          playlists={store.playlists}
          albums={store.albums}
          initialConfirmDelete={playlistModalConfirmDelete}
          onClose={() => setPlaylistModalOpen(false)}
          onSave={async (payload) => {
            if (payload.id) {
              await store.updatePlaylist(payload.id, {
                name: payload.name,
                description: payload.description,
                tags: payload.tags,
                rotationMode: payload.rotationMode,
                sectionOrder: payload.sectionOrder,
                sectionRenames: payload.sectionRenames,
                removedSections: payload.removedSections,
                timeSlot: payload.timeSlot,
                season: payload.season,
              });
            } else {
              await store.createPlaylist({
                name: payload.name,
                description: payload.description,
                tags: payload.tags,
                rotationMode: payload.rotationMode,
                sectionOrder: payload.sectionOrder,
                timeSlot: payload.timeSlot,
                season: payload.season,
              });
            }
          }}
          onDelete={store.deletePlaylist}
          onImportPlaylistDocument={store.importSinglePlaylistDocument}
        />
      )}

      {markdownModalOpen && (
        <MarkdownImportModal
          open={markdownModalOpen}
          onClose={() => setMarkdownModalOpen(false)}
          onImportDocument={async (doc, mode, includeHist) => {
            const summary = await store.importLibraryDocument(
              doc,
              mode,
              includeHist,
            );
            store.setSyncNotice(
              `Imported ${doc.playlists.length} playlist(s): +${summary.albumsAdded} new albums, ${summary.albumsUpdated} merged.`,
            );
            return summary;
          }}
        />
      )}

      {syncModalOpen && (
        <DataSyncModal
          key={syncInitialTab}
          open={syncModalOpen}
          initialTab={syncInitialTab}
          albums={store.albums}
          playlists={store.playlists}
          savedQueries={store.savedQueries}
          history={store.history}
          settings={store.settings}
          currentPlayingTrackUrl={currentPlayingTrack?.url ?? null}
          currentPlayingTrackLabel={currentPlayingTrack?.label ?? null}
          syncMeta={store.syncMeta}
          remoteSync={store.remoteSync}
          hasLinkedFile={Boolean(store.linkedFileHandle)}
          diskNeedsReconnect={store.diskNeedsReconnect}
          diskModifiedExternally={store.diskModifiedExternally}
          localHelperModifiedExternally={store.localHelperModifiedExternally}
          githubModifiedExternally={store.githubModifiedExternally}
          onClose={() => setSyncModalOpen(false)}
          onOpenMarkdownImport={() => setMarkdownModalOpen(true)}
          onUpdateSettings={store.updateSettings}
          onImportDocument={store.importLibraryDocument}
          onLinkExistingFile={store.linkExistingDiskFile}
          onLinkNewFile={store.linkNewDiskFile}
          onReconnectFile={store.reconnectDiskFile}
          onUnlinkFile={store.unlinkDiskFile}
          onSyncFromDisk={store.syncFromDisk}
          onSyncToDisk={store.syncToDisk}
          onConnectLocalHelper={store.connectLocalHelper}
          onDisconnectLocalHelper={store.disconnectLocalHelper}
          onUpdateLocalHelperOptions={store.updateLocalHelperOptions}
          onPullFromLocalHelper={store.pullFromLocalHelper}
          onPushToLocalHelper={store.pushToLocalHelper}
          onConnectGitHubSync={store.connectGitHubSync}
          onDisconnectGitHubSync={store.disconnectGitHubSync}
          onUpdateGitHubSyncOptions={store.updateGitHubSyncOptions}
          onPullFromGitHub={store.pullFromGitHub}
          onPushToGitHub={store.pushToGitHub}
          onCleanOrphanedAlbums={store.cleanOrphanedAlbums}
          onClearLibrary={store.clearLibrary}
        />
      )}
      </div>
    </div>
  );
}
