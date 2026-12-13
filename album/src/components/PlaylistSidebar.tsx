"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Bookmark,
  Clock,
  Disc3,
  FileText,
  FolderSync,
  HardDrive,
  History,
  Layers,
  PanelLeftClose,
  Play,
  Plus,
  Sparkles,
  Trash2,
  WifiOff,
  X,
} from "lucide-react";
import { getCurrentContextSlots } from "../rotation/scheduler";
import type { ActiveView } from "../store/useAlbumStore";
import {
  isAlbumPlayable,
  type AlbumRecord,
  type GenrePlaylist,
  type SavedTagQuery,
} from "../types/schema";
import {
  ROTATION_MODE_META,
  SEASON_LABELS,
  TIME_SLOT_LABELS,
} from "./shared";

export const MIN_SIDEBAR_WIDTH = 220;
export const MAX_SIDEBAR_WIDTH = 480;
export const DEFAULT_SIDEBAR_WIDTH = 288;

interface PlaylistSidebarProps {
  playlists: GenrePlaylist[];
  albums: AlbumRecord[];
  savedQueries: SavedTagQuery[];
  totalAlbumsCount: number;
  dustyAlbumsCount: number;
  historyCount: number;
  activeView: ActiveView;
  selectedPlaylistId: string | null;
  linkedFileName?: string;
  diskNeedsReconnect: boolean;
  diskModifiedExternally: boolean;
  isOnline: boolean;
  mobileOpen: boolean;
  collapsed: boolean;
  width: number;
  onCloseMobile: () => void;
  onToggleCollapse: () => void;
  onResizeWidth: (width: number) => void;
  onSelectView: (view: ActiveView, playlistId?: string | null) => void;
  onQuickPlayPlaylist: (playlistId: string) => void;
  onApplySavedQuery: (queryId: string) => void;
  onDeleteSavedQuery: (queryId: string) => void;
  onOpenNewPlaylist: () => void;
  onOpenQuickAdd: () => void;
  onOpenMarkdownImport: () => void;
  onOpenDataSync: () => void;
}

export function PlaylistSidebar({
  playlists,
  albums,
  savedQueries,
  totalAlbumsCount,
  dustyAlbumsCount,
  historyCount,
  activeView,
  selectedPlaylistId,
  linkedFileName,
  diskNeedsReconnect,
  diskModifiedExternally,
  isOnline,
  mobileOpen,
  collapsed,
  width,
  onCloseMobile,
  onToggleCollapse,
  onResizeWidth,
  onSelectView,
  onQuickPlayPlaylist,
  onApplySavedQuery,
  onDeleteSavedQuery,
  onOpenNewPlaylist,
  onOpenQuickAdd,
  onOpenMarkdownImport,
  onOpenDataSync,
}: PlaylistSidebarProps) {
  const albumMap = useMemo(
    () => new Map(albums.map((a) => [a.id, a])),
    [albums],
  );
  const currentContext = useMemo(() => getCurrentContextSlots(), []);
  const [dragWidth, setDragWidth] = useState<number | null>(null);
  const dragCleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    return () => {
      dragCleanupRef.current?.();
    };
  }, []);

  const clampedWidth = Math.min(
    MAX_SIDEBAR_WIDTH,
    Math.max(MIN_SIDEBAR_WIDTH, Math.round(dragWidth ?? width)),
  );

  function handleResizeStart(e: React.PointerEvent<HTMLDivElement>) {
    if (e.button !== 0) return;
    e.preventDefault();
    const startX = e.clientX;
    const startWidth = clampedWidth;
    let latestWidth = startWidth;
    setDragWidth(startWidth);

    const prevUserSelect = document.body.style.userSelect;
    document.body.style.userSelect = "none";

    const onPointerMove = (moveEvent: PointerEvent) => {
      const next = Math.min(
        MAX_SIDEBAR_WIDTH,
        Math.max(MIN_SIDEBAR_WIDTH, startWidth + (moveEvent.clientX - startX)),
      );
      latestWidth = Math.round(next);
      setDragWidth(latestWidth);
    };

    const cleanup = () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerUp);
      document.body.style.userSelect = prevUserSelect;
      dragCleanupRef.current = null;
    };

    const onPointerUp = () => {
      cleanup();
      setDragWidth(null);
      onResizeWidth(latestWidth);
    };

    dragCleanupRef.current = cleanup;
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerUp);
  }

  const contextPlaylists = useMemo(
    () =>
      playlists.filter(
        (pl) =>
          pl.timeSlot === currentContext.timeSlot ||
          pl.season === currentContext.season,
      ),
    [playlists, currentContext],
  );

  const navBtnClass = (active: boolean) =>
    `w-full flex items-center justify-between px-3 py-2 rounded text-xs font-medium transition-colors ${
      active
        ? "bg-teal-950/60 text-teal-300 border border-teal-500/40"
        : "text-slate-300 hover:bg-slate-800/80 hover:text-white border border-transparent"
    }`;

  return (
    <>
      {mobileOpen && (
        <div
          className="fixed inset-0 z-[55] bg-black/70 lg:hidden"
          onClick={onCloseMobile}
        />
      )}
      <aside
        style={{ "--sidebar-w": `${clampedWidth}px` } as React.CSSProperties}
        className={`fixed lg:relative inset-y-0 left-0 lg:inset-auto z-[60] lg:z-auto w-72 shrink-0 bg-slate-900/95 border-r-2 border-slate-800 flex flex-col font-mono transition-transform duration-200 ${
          collapsed ? "lg:hidden" : "lg:w-[var(--sidebar-w)]"
        } ${
          mobileOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0"
        }`}
      >
        {/* Header */}
        <div className="p-4 border-b border-slate-800 flex items-center justify-between">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 shrink-0 rounded bg-teal-600 flex items-center justify-center border border-teal-500 shadow-inner">
                <Disc3 className="text-white" size={16} />
              </div>
              <span className="font-black text-sm tracking-wider text-slate-100 uppercase truncate">
                Album <span className="text-teal-400">Rotation</span>
              </span>
            </div>
            <p className="mt-1 text-[10px] text-slate-500 uppercase tracking-widest truncate">
              Local YouTube Library
            </p>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={onToggleCollapse}
              className="hidden lg:inline-flex p-1.5 rounded text-slate-400 hover:text-white hover:bg-slate-800"
              title="Hide sidebar"
              aria-label="Hide sidebar"
            >
              <PanelLeftClose size={16} />
            </button>
            <button
              type="button"
              onClick={onCloseMobile}
              className="lg:hidden p-1.5 text-slate-400 hover:text-white"
              aria-label="Close sidebar"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Primary CTA */}
        <div className="p-3 border-b border-slate-800 space-y-2">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                onOpenQuickAdd();
                onCloseMobile();
              }}
              className="flex items-center justify-center gap-1.5 px-2.5 py-2 rounded text-[11px] font-bold uppercase tracking-wider bg-teal-600 hover:bg-teal-500 text-white border border-teal-400 transition-colors"
            >
              <Plus size={14} />
              Add Album
            </button>
            <button
              type="button"
              onClick={() => {
                onOpenNewPlaylist();
                onCloseMobile();
              }}
              className="flex items-center justify-center gap-1.5 px-2.5 py-2 rounded text-[11px] font-bold uppercase tracking-wider bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition-colors"
            >
              <Plus size={14} />
              Playlist
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              onOpenMarkdownImport();
              onCloseMobile();
            }}
            className="w-full flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded text-[11px] font-bold uppercase tracking-wider bg-slate-950 hover:bg-slate-800 text-teal-300 border border-slate-700 transition-colors"
          >
            <FileText size={13} />
            Import .playlist.md / Folder
          </button>
        </div>

        {/* Scrollable Nav */}
        <div className="flex-1 overflow-y-auto p-3 space-y-6">
          {/* Smart Views */}
          <div>
            <div className="px-2 mb-2 text-[10px] font-bold uppercase tracking-widest text-slate-500">
              Library Views
            </div>
            <div className="space-y-1">
              <button
                type="button"
                onClick={() => {
                  onSelectView("all", null);
                  onCloseMobile();
                }}
                className={navBtnClass(activeView === "all")}
              >
                <span className="flex items-center gap-2">
                  <Layers size={14} className="text-teal-400" />
                  All Albums
                </span>
                <span className="text-[10px] text-slate-400 bg-slate-950 px-1.5 py-0.5 rounded">
                  {totalAlbumsCount}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onSelectView("dusty", null);
                  onCloseMobile();
                }}
                className={navBtnClass(activeView === "dusty")}
              >
                <span className="flex items-center gap-2">
                  <Clock size={14} className="text-amber-400" />
                  Rediscover
                </span>
                <span className="text-[10px] text-amber-300 bg-amber-950/50 border border-amber-800/50 px-1.5 py-0.5 rounded">
                  {dustyAlbumsCount}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onSelectView("history", null);
                  onCloseMobile();
                }}
                className={navBtnClass(activeView === "history")}
              >
                <span className="flex items-center gap-2">
                  <History size={14} className="text-slate-400" />
                  Playback History
                </span>
                <span className="text-[10px] text-slate-400 bg-slate-950 px-1.5 py-0.5 rounded">
                  {historyCount}
                </span>
              </button>
            </div>
          </div>

          {/* Right Now Time/Season Context */}
          {contextPlaylists.length > 0 && (
            <div>
              <div className="px-2 mb-2 flex items-center justify-between">
                <span className="text-[10px] font-bold uppercase tracking-widest text-teal-400 flex items-center gap-1">
                  <Sparkles size={10} />
                  For Right Now
                </span>
                <span className="text-[9px] text-slate-500">
                  {TIME_SLOT_LABELS[currentContext.timeSlot].split(" ")[0]}
                </span>
              </div>
              <div className="space-y-1">
                {contextPlaylists.map((pl) => {
                  const isSelected =
                    activeView === "playlist" && selectedPlaylistId === pl.id;
                  const playable = pl.albumIds.some((id) => {
                    const a = albumMap.get(id);
                    return a ? isAlbumPlayable(a) : false;
                  });
                  return (
                    <div
                      key={`ctx-${pl.id}`}
                      className={`group flex items-center gap-1 rounded border transition-colors ${
                        isSelected
                          ? "bg-teal-950/60 border-teal-500/40 text-teal-200"
                          : "bg-slate-950/40 border-slate-800/80 hover:bg-slate-800/70 text-slate-300"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          onSelectView("playlist", pl.id);
                          onCloseMobile();
                        }}
                        className="flex-1 min-w-0 text-left px-2.5 py-1.5"
                      >
                        <div className="truncate text-xs font-semibold">
                          {pl.name}
                        </div>
                        <div className="text-[9px] text-slate-500 truncate">
                          {pl.season
                            ? SEASON_LABELS[pl.season].split(" (")[0]
                            : ""}
                          {pl.season && pl.timeSlot ? " · " : ""}
                          {pl.timeSlot
                            ? TIME_SLOT_LABELS[pl.timeSlot].split(" (")[0]
                            : ""}
                        </div>
                      </button>
                      {playable && (
                        <button
                          type="button"
                          onClick={() => onQuickPlayPlaylist(pl.id)}
                          className="mr-1.5 p-1 rounded bg-slate-950 text-teal-400 hover:bg-teal-600 hover:text-white"
                        >
                          <Play size={11} fill="currentColor" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Playlists */}
          <div>
            <div className="px-2 mb-2 flex items-center justify-between">
              <span className="text-[10px] font-bold uppercase tracking-widest text-slate-500">
                Playlists
              </span>
              <span className="text-[10px] text-slate-600">
                {playlists.length}
              </span>
            </div>

            {playlists.length === 0 ? (
              <div className="px-3 py-3 rounded border border-dashed border-slate-800 text-[11px] text-slate-500">
                No playlists yet. Create a vibe playlist or import{" "}
                <code>.playlist.md</code> notes.
              </div>
            ) : (
              <div className="space-y-1">
                {playlists.map((pl) => {
                  const isSelected =
                    activeView === "playlist" && selectedPlaylistId === pl.id;
                  const modeMeta = ROTATION_MODE_META[pl.rotationMode];
                  const playableCount = pl.albumIds.filter((id) => {
                    const a = albumMap.get(id);
                    return a ? isAlbumPlayable(a) : false;
                  }).length;
                  return (
                    <div
                      key={pl.id}
                      className={`group flex items-center gap-1 rounded border transition-colors ${
                        isSelected
                          ? "bg-teal-950/60 border-teal-500/40 text-teal-200"
                          : "border-transparent hover:bg-slate-800/70 text-slate-300"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          onSelectView("playlist", pl.id);
                          onCloseMobile();
                        }}
                        className="flex-1 min-w-0 text-left px-3 py-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-xs font-semibold">
                            {pl.name}
                          </span>
                          <span className="shrink-0 text-[10px] text-slate-400">
                            {playableCount}/{pl.albumIds.length}
                          </span>
                        </div>
                        <div className="mt-0.5 flex items-center gap-1.5 text-[10px] text-slate-500">
                          <span className="px-1 py-0.2 bg-slate-950 border border-slate-800 rounded text-[9px] text-teal-400">
                            {modeMeta.short}
                          </span>
                          {pl.tags.length > 0 && (
                            <span className="truncate">
                              {pl.tags.slice(0, 3).join(" · ")}
                            </span>
                          )}
                        </div>
                      </button>
                      {playableCount > 0 && (
                        <button
                          type="button"
                          onClick={() => onQuickPlayPlaylist(pl.id)}
                          title={`Start ${pl.name} rotation`}
                          className="mr-2 p-1.5 rounded bg-slate-950/80 text-teal-400 hover:bg-teal-600 hover:text-white opacity-75 group-hover:opacity-100 transition-all"
                        >
                          <Play size={12} fill="currentColor" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Saved Tag Queries */}
          {savedQueries.length > 0 && (
            <div>
              <div className="px-2 mb-2 text-[10px] font-bold uppercase tracking-widest text-slate-500">
                Saved Filters
              </div>
              <div className="space-y-1">
                {savedQueries.map((q) => (
                  <div
                    key={q.id}
                    className="group flex items-center justify-between rounded px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800/70"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onApplySavedQuery(q.id);
                        onCloseMobile();
                      }}
                      className="flex-1 min-w-0 text-left flex items-center gap-2"
                    >
                      <Bookmark size={12} className="text-teal-400 shrink-0" />
                      <span className="truncate">{q.name}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteSavedQuery(q.id)}
                      className="p-1 text-slate-500 hover:text-rose-400 opacity-0 group-hover:opacity-100 transition-opacity"
                      title="Delete saved filter"
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Footer Status */}
        <div className="p-3 border-t border-slate-800 space-y-2 bg-slate-950/60">
          {!isOnline && (
            <div className="flex items-center gap-2 px-2.5 py-1.5 rounded bg-amber-950/60 border border-amber-700/50 text-[11px] text-amber-300">
              <WifiOff size={13} className="shrink-0" />
              <span>Offline — library ready, YouTube paused</span>
            </div>
          )}

          <button
            type="button"
            onClick={() => {
              onOpenDataSync();
              onCloseMobile();
            }}
            className="w-full flex items-center justify-between px-3 py-2 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs transition-colors"
          >
            <span className="flex items-center gap-2 min-w-0">
              {diskModifiedExternally ? (
                <AlertTriangle
                  size={14}
                  className="text-amber-400 shrink-0"
                />
              ) : linkedFileName ? (
                <FolderSync size={14} className="text-teal-400 shrink-0" />
              ) : (
                <HardDrive size={14} className="text-slate-400 shrink-0" />
              )}
              <span className="truncate text-slate-200">
                {diskModifiedExternally
                  ? "Disk File Updated!"
                  : diskNeedsReconnect
                    ? "Reconnect File"
                    : linkedFileName
                      ? linkedFileName
                      : "Data, Sync & Settings"}
              </span>
            </span>
            <span className="text-[10px] uppercase tracking-wider text-teal-400 shrink-0 ml-2">
              {linkedFileName ? "Sync" : "Local"}
            </span>
          </button>
        </div>

        {/* Desktop Drag-Resize Handle */}
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize sidebar"
          onPointerDown={handleResizeStart}
          onDoubleClick={() => onResizeWidth(DEFAULT_SIDEBAR_WIDTH)}
          title="Drag to resize sidebar (double-click to reset)"
          className="hidden lg:flex absolute top-0 bottom-0 -right-1 w-2.5 cursor-col-resize items-center justify-center group/resize z-20"
        >
          <div
            className={`w-0.5 h-full transition-colors ${
              dragWidth !== null
                ? "bg-teal-400"
                : "bg-transparent group-hover/resize:bg-teal-500/70"
            }`}
          />
        </div>
      </aside>
    </>
  );
}
