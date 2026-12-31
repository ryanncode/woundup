"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Bookmark,
  Clock,
  Download,
  GripVertical,
  HelpCircle,
  History,
  Layers,
  Library,
  PanelLeftClose,
  Play,
  Plus,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import {
  stepLiveReorder,
  type RowBox,
} from "../rotation/dragReorder";
import {
  EMPTY_PLAYLIST_FILTER,
  collectPlaylistTagFacets,
  countActivePlaylistFilters,
  filterPlaylists,
  toggleFilterValue,
  type PlaylistFilterCriteria,
  type PlaylistPlayableStatus,
} from "../rotation/filter";
import { getCurrentContextSlots } from "../rotation/scheduler";
import type { ActiveView } from "../store/useAlbumStore";
import { DefaultPlaylistsModal } from "./DefaultPlaylistsModal";
import {
  isAlbumPlayable,
  type AlbumRecord,
  type GenrePlaylist,
  type RotationMode,
  type SavedTagQuery,
  type SeasonSlot,
  type TimeSlot,
} from "../types/schema";
import {
  ROTATION_MODE_META,
  SEASON_LABELS,
  TIME_SLOT_LABELS,
  useDialogFocusTrap,
} from "./shared";

export const MIN_SIDEBAR_WIDTH = 220;
export const MAX_SIDEBAR_WIDTH = 480;
export const DEFAULT_SIDEBAR_WIDTH = 288;

const PLAYABLE_STATUS_OPTIONS: Array<{
  value: PlaylistPlayableStatus;
  label: string;
}> = [
  { value: "all", label: "All" },
  { value: "has-playable", label: "Playable" },
  { value: "needs-urls", label: "Needs URLs" },
  { value: "empty", label: "Empty" },
];

interface PlaylistSidebarProps {
  playlists: GenrePlaylist[];
  albums: AlbumRecord[];
  savedQueries: SavedTagQuery[];
  totalAlbumsCount: number;
  dustyAlbumsCount: number;
  historyCount: number;
  activeView: ActiveView;
  selectedPlaylistId: string | null;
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
  onOpenHelp: () => void;
  onAddDefaultPlaylist?: (playlistId: string) => void;
  onReorderPlaylists?: (orderedIds: string[]) => void;
  installPromptAvailable?: boolean;
  onPromptInstall?: () => void;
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
  onOpenHelp,
  onAddDefaultPlaylist,
  onReorderPlaylists,
  installPromptAvailable,
  onPromptInstall,
}: PlaylistSidebarProps) {
  const albumMap = useMemo(
    () => new Map(albums.map((a) => [a.id, a])),
    [albums],
  );
  const currentContext = useMemo(() => getCurrentContextSlots(), []);
  const [playlistFilter, setPlaylistFilter] = useState<PlaylistFilterCriteria>(
    EMPTY_PLAYLIST_FILTER,
  );
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [defaultsOpen, setDefaultsOpen] = useState(false);
  const asideRef = useRef<HTMLElement | null>(null);
  const existingPlaylistIds = useMemo(
    () => new Set(playlists.map((p) => p.id)),
    [playlists],
  );
  useDialogFocusTrap(mobileOpen, asideRef, onCloseMobile);
  const [dragWidth, setDragWidth] = useState<number | null>(null);
  const dragCleanupRef = useRef<(() => void) | null>(null);
  const [playlistDrag, setPlaylistDrag] = useState<{
    draggedId: string;
    liveIds: string[];
  } | null>(null);
  const playlistRowRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const playlistDragIdsRef = useRef<{
    startIds: string[];
    latestIds: string[];
  } | null>(null);
  const onReorderPlaylistsRef = useRef(onReorderPlaylists);

  useEffect(() => {
    onReorderPlaylistsRef.current = onReorderPlaylists;
  });

  useEffect(() => {
    return () => {
      dragCleanupRef.current?.();
    };
  }, []);

  const activeDraggedPlaylistId = playlistDrag?.draggedId ?? null;

  useEffect(() => {
    if (!activeDraggedPlaylistId) return;

    const prevUserSelect = document.body.style.userSelect;
    const prevWebkitUserSelect = (
      document.body.style as CSSStyleDeclaration & { webkitUserSelect?: string }
    ).webkitUserSelect;
    document.body.style.userSelect = "none";
    (
      document.body.style as CSSStyleDeclaration & { webkitUserSelect?: string }
    ).webkitUserSelect = "none";

    const measureRects = (ids: string[]) => {
      const rects = new Map<string, RowBox>();
      for (const id of ids) {
        const el = playlistRowRefs.current.get(id);
        if (!el) continue;
        const r = el.getBoundingClientRect();
        rects.set(id, { top: r.top, bottom: r.bottom, height: r.height });
      }
      return rects;
    };

    const onPointerMove = (moveEvent: PointerEvent) => {
      const refState = playlistDragIdsRef.current;
      if (!refState) return;
      const nextIds = stepLiveReorder(
        refState.latestIds,
        activeDraggedPlaylistId,
        moveEvent.clientY,
        measureRects(refState.latestIds),
      );
      const changed = nextIds.some((id, idx) => id !== refState.latestIds[idx]);
      if (changed) {
        refState.latestIds = nextIds;
        setPlaylistDrag({ draggedId: activeDraggedPlaylistId, liveIds: nextIds });
      }
    };

    const onPointerUp = () => {
      const refState = playlistDragIdsRef.current;
      playlistDragIdsRef.current = null;
      setPlaylistDrag(null);
      if (
        refState &&
        refState.latestIds.some((id, idx) => id !== refState.startIds[idx])
      ) {
        onReorderPlaylistsRef.current?.(refState.latestIds);
      }
    };

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerUp);
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerUp);
      document.body.style.userSelect = prevUserSelect;
      (
        document.body.style as CSSStyleDeclaration & {
          webkitUserSelect?: string;
        }
      ).webkitUserSelect = prevWebkitUserSelect ?? "";
    };
  }, [activeDraggedPlaylistId]);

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
    const prevWebkitUserSelect = (
      document.body.style as CSSStyleDeclaration & { webkitUserSelect?: string }
    ).webkitUserSelect;
    document.body.style.userSelect = "none";
    (
      document.body.style as CSSStyleDeclaration & { webkitUserSelect?: string }
    ).webkitUserSelect = "none";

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
      (
        document.body.style as CSSStyleDeclaration & {
          webkitUserSelect?: string;
        }
      ).webkitUserSelect = prevWebkitUserSelect ?? "";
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

  const playlistTagFacets = useMemo(
    () => collectPlaylistTagFacets(playlists),
    [playlists],
  );

  const filteredPlaylists = useMemo(
    () => filterPlaylists(playlists, albums, playlistFilter),
    [playlists, albums, playlistFilter],
  );

  const activeFilterCount = countActivePlaylistFilters(playlistFilter);
  const canDragPlaylists =
    Boolean(onReorderPlaylists) &&
    activeFilterCount === 0 &&
    playlists.length > 1;

  const displayedPlaylists = useMemo(() => {
    if (!playlistDrag || !canDragPlaylists) return filteredPlaylists;
    const byId = new Map(filteredPlaylists.map((p) => [p.id, p]));
    const ordered: GenrePlaylist[] = [];
    for (const id of playlistDrag.liveIds) {
      const pl = byId.get(id);
      if (pl) ordered.push(pl);
    }
    for (const pl of filteredPlaylists) {
      if (!playlistDrag.liveIds.includes(pl.id)) ordered.push(pl);
    }
    return ordered;
  }, [filteredPlaylists, playlistDrag, canDragPlaylists]);

  function handlePlaylistDragStart(
    e: React.PointerEvent<HTMLButtonElement>,
    draggedId: string,
  ) {
    if (!canDragPlaylists || !onReorderPlaylists || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    window.getSelection()?.removeAllRanges();

    const startIds = playlists.map((p) => p.id);
    playlistDragIdsRef.current = { startIds, latestIds: startIds };
    setPlaylistDrag({ draggedId, liveIds: startIds });
  }

  function handlePlaylistReorderKeyDown(
    e: React.KeyboardEvent<HTMLButtonElement>,
    plId: string,
  ) {
    if (!canDragPlaylists || !onReorderPlaylists) return;
    if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
    e.preventDefault();
    const ids = playlists.map((p) => p.id);
    const idx = ids.indexOf(plId);
    if (idx === -1) return;
    const targetIdx = e.key === "ArrowUp" ? idx - 1 : idx + 1;
    if (targetIdx < 0 || targetIdx >= ids.length) return;
    const next = [...ids];
    [next[idx], next[targetIdx]] = [next[targetIdx], next[idx]];
    onReorderPlaylists(next);
  }
  const isRightNowPresetActive =
    playlistFilter.timeSlots.length === 1 &&
    playlistFilter.timeSlots[0] === currentContext.timeSlot &&
    playlistFilter.seasons.length === 1 &&
    playlistFilter.seasons[0] === currentContext.season;

  function resetPlaylistFilters() {
    setPlaylistFilter(EMPTY_PLAYLIST_FILTER);
  }

  function toggleRightNowPreset() {
    if (isRightNowPresetActive) {
      setPlaylistFilter((prev) => ({
        ...prev,
        timeSlots: [],
        seasons: [],
      }));
      return;
    }
    setPlaylistFilter((prev) => ({
      ...prev,
      timeSlots: [currentContext.timeSlot],
      seasons: [currentContext.season],
    }));
  }

  const navBtnClass = (active: boolean) =>
    `w-full flex items-center justify-between px-3 py-2 rounded text-[13px] font-medium transition-colors ${
      active
        ? "bg-teal-950/60 text-teal-300 border border-teal-500/40"
        : "text-slate-300 hover:bg-slate-800/80 hover:text-white border border-transparent"
    }`;

  return (
    <>
      {mobileOpen && (
        <div
          className="fixed inset-0 z-[55] bg-black/80 lg:hidden"
          onClick={onCloseMobile}
          aria-hidden="true"
        />
      )}
      <aside
        ref={asideRef}
        tabIndex={-1}
        role={mobileOpen ? "dialog" : undefined}
        aria-modal={mobileOpen ? true : undefined}
        aria-label="Library navigation"
        style={{ "--sidebar-w": `${clampedWidth}px` } as React.CSSProperties}
        className={`fixed lg:sticky lg:top-12 inset-y-0 left-0 lg:inset-auto lg:h-[calc(100dvh-3rem)] z-[60] lg:z-20 w-72 shrink-0 bg-slate-950 lg:bg-slate-900/95 border-r-2 border-slate-800 flex flex-col font-sans transition-[transform,visibility] duration-200 focus:outline-none ${
          collapsed ? "lg:hidden" : "lg:w-[var(--sidebar-w)]"
        } ${
          mobileOpen
            ? "translate-x-0 visible pointer-events-auto"
            : "-translate-x-full invisible pointer-events-none lg:translate-x-0 lg:visible lg:pointer-events-auto"
        }`}
      >
        {/* Header */}
        <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between">
          <div className="min-w-0">
            <span className="font-bold text-sm tracking-tight text-slate-100 truncate block">
              Album <span className="text-teal-400">Rotation</span>
            </span>
            <p className="mt-0.5 text-[11px] text-slate-400 truncate">
              Local Library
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
              className="lg:hidden min-w-10 min-h-10 inline-flex items-center justify-center rounded text-slate-300 hover:text-white hover:bg-slate-800"
              aria-label="Close sidebar"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Primary CTA */}
        <div className="p-3 border-b border-slate-800">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                onOpenQuickAdd();
                onCloseMobile();
              }}
              className="flex items-center justify-center gap-1.5 px-2.5 py-2 rounded text-xs font-semibold bg-teal-700 hover:bg-teal-600 text-white border border-teal-500 transition-colors"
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
              className="flex items-center justify-center gap-1.5 px-2.5 py-2 rounded text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition-colors"
            >
              <Plus size={14} />
              Playlist
            </button>
          </div>
        </div>

        {/* Scrollable Nav */}
        <div className="flex-1 overflow-y-auto p-3 space-y-5">
          {/* Smart Views */}
          <div>
            <div className="px-2 mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Library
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
                  <Layers size={15} className="text-teal-400" />
                  All Albums
                </span>
                <span className="font-mono text-[11px] tabular-nums text-slate-400 bg-slate-950 px-1.5 py-0.5 rounded">
                  {totalAlbumsCount}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onSelectView("dusty", null);
                  onCloseMobile();
                }}
                title={
                  historyCount === 0
                    ? "Albums not yet played substantively (5m+ listens)"
                    : "Albums unplayed or untouched recently (based on completed / 5m+ listens)"
                }
                className={navBtnClass(activeView === "dusty")}
              >
                <span className="flex items-center gap-2">
                  <Clock
                    size={15}
                    className={
                      historyCount > 0 ? "text-amber-400" : "text-slate-400"
                    }
                  />
                  Rediscover
                </span>
                <span
                  className={`font-mono text-[11px] tabular-nums px-1.5 py-0.5 rounded border ${
                    dustyAlbumsCount > 0 && historyCount > 0
                      ? "text-amber-300 bg-amber-950/50 border-amber-800/50"
                      : "text-slate-400 bg-slate-950 border-slate-800"
                  }`}
                >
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
                  <History size={15} className="text-slate-400" />
                  Playback History
                </span>
                <span className="font-mono text-[11px] tabular-nums text-slate-400 bg-slate-950 px-1.5 py-0.5 rounded">
                  {historyCount}
                </span>
              </button>
            </div>
          </div>

          {/* Single Unified Playlists Section + Dynamic Filters */}
          <div className="space-y-2">
            <div className="px-1 space-y-1.5">
              <div className="flex items-center justify-between gap-1.5">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    Playlists
                  </span>
                  <span className="font-mono text-[11px] tabular-nums text-slate-400">
                    {activeFilterCount > 0
                      ? `${filteredPlaylists.length}/${playlists.length}`
                      : playlists.length}
                  </span>
                </div>

                {playlists.length > 0 && activeFilterCount > 0 && (
                  <button
                    type="button"
                    onClick={resetPlaylistFilters}
                    title="Show full playlist list"
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-teal-950 hover:bg-teal-900 border border-teal-500/70 text-[11px] font-semibold text-teal-200 transition-colors shrink-0"
                  >
                    <RotateCcw size={11} />
                    All ({playlists.length})
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {playlists.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setFiltersOpen((v) => !v)}
                    aria-expanded={filtersOpen}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded border text-[11px] font-semibold transition-colors ${
                      filtersOpen || activeFilterCount > 0
                        ? "bg-slate-800 border-teal-500/60 text-teal-300"
                        : "bg-slate-950 border-slate-800 text-slate-300 hover:text-white"
                    }`}
                  >
                    <SlidersHorizontal size={11} />
                    Filters{activeFilterCount > 0 ? ` (${activeFilterCount})` : ""}
                  </button>
                )}
                {onAddDefaultPlaylist && (
                  <button
                    type="button"
                    onClick={() => setDefaultsOpen(true)}
                    title="Browse and re-add built-in default playlists"
                    className="inline-flex items-center gap-1 px-2 py-1 rounded border text-[11px] font-semibold bg-slate-950 border-slate-800 text-slate-300 hover:text-teal-300 hover:border-teal-500/60 transition-colors"
                  >
                    <Library size={11} />
                    Defaults
                  </button>
                )}
                <button
                  type="button"
                  onClick={onOpenHelp}
                  title="Guide to playlist size, subsections, and rotation settings"
                  className="inline-flex items-center gap-1 px-2 py-1 rounded border text-[11px] font-semibold bg-slate-950 border-slate-800 text-slate-300 hover:text-teal-300 hover:border-teal-500/60 transition-colors"
                >
                  <HelpCircle size={11} />
                  Help
                </button>
              </div>
            </div>

            {playlists.length > 0 && (
              <div className="relative">
                <label htmlFor="sidebar-playlist-search" className="sr-only">
                  Search playlists
                </label>
                <Search
                  size={13}
                  className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500 pointer-events-none"
                />
                <input
                  id="sidebar-playlist-search"
                  name="sidebarPlaylistSearch"
                  type="text"
                  value={playlistFilter.searchText}
                  onChange={(e) =>
                    setPlaylistFilter((prev) => ({
                      ...prev,
                      searchText: e.target.value,
                    }))
                  }
                  placeholder="Search playlists, notes, tags..."
                  className="w-full bg-slate-950 border border-slate-800 focus:border-teal-500 rounded pl-8 pr-7 py-1.5 text-xs text-slate-100 placeholder-slate-500 focus:outline-none"
                />
                {playlistFilter.searchText && (
                  <button
                    type="button"
                    onClick={() =>
                      setPlaylistFilter((prev) => ({ ...prev, searchText: "" }))
                    }
                    aria-label="Clear playlist search"
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                  >
                    <X size={13} />
                  </button>
                )}
              </div>
            )}

            {/* Compact Scrollable Filter Drawer (capped height so playlists stay visible below) */}
            {filtersOpen && playlists.length > 0 && (
              <div className="p-2.5 rounded bg-slate-950/95 border border-slate-800 space-y-2.5 text-[11px] max-h-64 overflow-y-auto">
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={resetPlaylistFilters}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded border font-bold uppercase transition-colors ${
                      activeFilterCount === 0
                        ? "bg-teal-950/80 border-teal-500 text-teal-200"
                        : "bg-slate-900 border-slate-700 text-slate-300 hover:border-teal-500/60"
                    }`}
                  >
                    <RotateCcw size={10} />
                    Full List ({playlists.length})
                  </button>
                  <button
                    type="button"
                    onClick={toggleRightNowPreset}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded border font-bold uppercase transition-colors ${
                      isRightNowPresetActive
                        ? "bg-teal-950/80 border-teal-500 text-teal-200"
                        : "bg-slate-900 border-slate-700 text-slate-300 hover:border-teal-500/60"
                    }`}
                  >
                    <Sparkles size={10} />
                    Right Now
                  </button>
                </div>

                <div className="space-y-1">
                  <div className="uppercase tracking-wider text-slate-500 font-bold">
                    Time of Day
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {(Object.keys(TIME_SLOT_LABELS) as TimeSlot[]).map((ts) => {
                      const active = playlistFilter.timeSlots.includes(ts);
                      return (
                        <button
                          key={ts}
                          type="button"
                          onClick={() =>
                            setPlaylistFilter((prev) => ({
                              ...prev,
                              timeSlots: toggleFilterValue(prev.timeSlots, ts),
                            }))
                          }
                          className={`px-2 py-0.5 rounded border transition-colors ${
                            active
                              ? "bg-teal-950 border-teal-500 text-teal-200 font-bold"
                              : "bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200"
                          }`}
                        >
                          {TIME_SLOT_LABELS[ts].split(" (")[0]}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-1">
                  <div className="uppercase tracking-wider text-slate-500 font-bold">
                    Season
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {(Object.keys(SEASON_LABELS) as SeasonSlot[]).map((ss) => {
                      const active = playlistFilter.seasons.includes(ss);
                      return (
                        <button
                          key={ss}
                          type="button"
                          onClick={() =>
                            setPlaylistFilter((prev) => ({
                              ...prev,
                              seasons: toggleFilterValue(prev.seasons, ss),
                            }))
                          }
                          className={`px-2 py-0.5 rounded border transition-colors ${
                            active
                              ? "bg-teal-950 border-teal-500 text-teal-200 font-bold"
                              : "bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200"
                          }`}
                        >
                          {SEASON_LABELS[ss].split(" (")[0]}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-1">
                  <div className="uppercase tracking-wider text-slate-500 font-bold">
                    Playability
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {PLAYABLE_STATUS_OPTIONS.map((opt) => {
                      const active = playlistFilter.playableStatus === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() =>
                            setPlaylistFilter((prev) => ({
                              ...prev,
                              playableStatus: opt.value,
                            }))
                          }
                          className={`px-2 py-0.5 rounded border transition-colors ${
                            active
                              ? "bg-teal-950 border-teal-500 text-teal-200 font-bold"
                              : "bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200"
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-1">
                  <div className="uppercase tracking-wider text-slate-500 font-bold">
                    Rotation Mode
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {(Object.keys(ROTATION_MODE_META) as RotationMode[]).map(
                      (mode) => {
                        const active =
                          playlistFilter.rotationModes.includes(mode);
                        return (
                          <button
                            key={mode}
                            type="button"
                            title={ROTATION_MODE_META[mode].label}
                            onClick={() =>
                              setPlaylistFilter((prev) => ({
                                ...prev,
                                rotationModes: toggleFilterValue(
                                  prev.rotationModes,
                                  mode,
                                ),
                              }))
                            }
                            className={`px-2 py-0.5 rounded border transition-colors ${
                              active
                                ? "bg-teal-950 border-teal-500 text-teal-200 font-bold"
                                : "bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200"
                            }`}
                          >
                            {ROTATION_MODE_META[mode].short}
                          </button>
                        );
                      },
                    )}
                  </div>
                </div>

                {playlistTagFacets.length > 0 && (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="uppercase tracking-wider text-slate-500 font-bold">
                        Playlist Tags
                      </span>
                      {playlistFilter.tags.length >= 2 && (
                        <button
                          type="button"
                          onClick={() =>
                            setPlaylistFilter((prev) => ({
                              ...prev,
                              tagMatchMode:
                                prev.tagMatchMode === "all" ? "any" : "all",
                            }))
                          }
                          className="text-[9px] px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 text-teal-300 uppercase font-bold"
                        >
                          Match: {playlistFilter.tagMatchMode}
                        </button>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-1 max-h-28 overflow-y-auto">
                      {playlistTagFacets.map((f) => {
                        const active = playlistFilter.tags.includes(f.tag);
                        return (
                          <button
                            key={f.tag}
                            type="button"
                            onClick={() =>
                              setPlaylistFilter((prev) => ({
                                ...prev,
                                tags: toggleFilterValue(prev.tags, f.tag),
                              }))
                            }
                            className={`px-1.5 py-0.5 rounded border transition-colors ${
                              active
                                ? "bg-teal-950 border-teal-500 text-teal-200 font-bold"
                                : "bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200"
                            }`}
                          >
                            #{f.tag} ({f.count})
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Obvious Active Filter Strip -> Back to Full List */}
            {activeFilterCount > 0 && (
              <div className="px-2.5 py-1.5 rounded bg-teal-950/35 border border-teal-700/50 flex items-center justify-between gap-2 text-[10px]">
                <span className="text-teal-200 truncate">
                  Showing {filteredPlaylists.length} of {playlists.length}
                </span>
                <button
                  type="button"
                  onClick={resetPlaylistFilters}
                  className="shrink-0 font-bold uppercase text-teal-300 hover:text-white underline underline-offset-2"
                >
                  Show Full List
                </button>
              </div>
            )}

            {playlists.length === 0 ? (
              <div className="px-3 py-3 rounded border border-dashed border-slate-800 text-[11px] text-slate-400">
                No playlists yet. Create one above or import Markdown notes.
              </div>
            ) : filteredPlaylists.length === 0 ? (
              <div className="px-3 py-4 rounded border border-dashed border-slate-800 text-center space-y-2 text-[11px] text-slate-400">
                <p>No playlists match the current filters.</p>
                <button
                  type="button"
                  onClick={resetPlaylistFilters}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-teal-700 hover:bg-teal-600 text-white text-[10px] font-bold uppercase"
                >
                  <RotateCcw size={10} />
                  Show Full List ({playlists.length})
                </button>
              </div>
            ) : (
              <div className="space-y-1">
                {displayedPlaylists.map((pl) => {
                  const isSelected =
                    activeView === "playlist" && selectedPlaylistId === pl.id;
                  const isDragging = playlistDrag?.draggedId === pl.id;
                  const modeMeta = ROTATION_MODE_META[pl.rotationMode];
                  const playableCount = pl.albumIds.filter((id) => {
                    const a = albumMap.get(id);
                    return a ? isAlbumPlayable(a) : false;
                  }).length;
                  return (
                    <div
                      key={pl.id}
                      ref={(el) => {
                        if (el) {
                          playlistRowRefs.current.set(pl.id, el);
                        } else {
                          playlistRowRefs.current.delete(pl.id);
                        }
                      }}
                      className={`group flex items-center gap-0.5 rounded border transition-colors ${
                        activeDraggedPlaylistId ? "select-none" : ""
                      } ${
                        isDragging
                          ? "bg-teal-950/80 border-teal-400 ring-1 ring-teal-400/50 shadow-lg relative z-10 text-teal-100"
                          : isSelected
                            ? "bg-teal-950/60 border-teal-500/40 text-teal-200"
                            : "border-transparent hover:bg-slate-800/70 text-slate-300"
                      }`}
                    >
                      {canDragPlaylists && (
                        <button
                          type="button"
                          onPointerDown={(e) =>
                            handlePlaylistDragStart(e, pl.id)
                          }
                          onKeyDown={(e) =>
                            handlePlaylistReorderKeyDown(e, pl.id)
                          }
                          title="Drag or press Up/Down arrows to reorder playlist"
                          aria-label={`Reorder ${pl.name} (drag or use Up/Down arrow keys)`}
                          className={`pl-1.5 pr-0.5 py-2 shrink-0 touch-none select-none transition-colors ${
                            isDragging
                              ? "cursor-grabbing text-teal-300"
                              : "cursor-grab text-slate-500 hover:text-teal-300"
                          }`}
                        >
                          <GripVertical size={13} />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          onSelectView("playlist", pl.id);
                          onCloseMobile();
                        }}
                        className={`flex-1 min-w-0 text-left py-2 ${
                          canDragPlaylists ? "px-2" : "px-3"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-[13px] font-semibold">
                            {pl.name}
                          </span>
                          <span className="shrink-0 font-mono text-[11px] tabular-nums text-slate-400">
                            {playableCount}/{pl.albumIds.length}
                          </span>
                        </div>
                        <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-slate-400">
                          <span className="px-1 py-px bg-slate-950 border border-slate-800 rounded font-mono text-[10px] text-teal-400 shrink-0">
                            {modeMeta.short}
                          </span>
                          {(pl.timeSlot || pl.season) && (
                            <span className="text-[11px] text-slate-400 truncate">
                              {pl.timeSlot
                                ? TIME_SLOT_LABELS[pl.timeSlot].split(" (")[0]
                                : ""}
                              {pl.timeSlot && pl.season ? " · " : ""}
                              {pl.season
                                ? SEASON_LABELS[pl.season].split(" (")[0]
                                : ""}
                            </span>
                          )}
                        </div>
                      </button>
                      {playableCount > 0 && (
                        <button
                          type="button"
                          onClick={() => onQuickPlayPlaylist(pl.id)}
                          title={`Start ${pl.name} rotation`}
                          aria-label={`Start ${pl.name} rotation`}
                          className="mr-2 p-2 rounded bg-slate-950/80 text-teal-400 hover:bg-teal-700 hover:text-white opacity-80 group-hover:opacity-100 transition-all"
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
              <div className="px-2 mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Saved Filters
              </div>
              <div className="space-y-1">
                {savedQueries.map((q) => (
                  <div
                    key={q.id}
                    className="group flex items-center justify-between rounded px-2.5 py-1.5 text-xs text-slate-300 hover:bg-slate-800/70"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onApplySavedQuery(q.id);
                        onCloseMobile();
                      }}
                      className="flex-1 min-w-0 text-left flex items-center gap-2 py-0.5"
                    >
                      <Bookmark size={13} className="text-teal-400 shrink-0" />
                      <span className="truncate">{q.name}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteSavedQuery(q.id)}
                      aria-label={`Delete saved filter ${q.name}`}
                      className="p-1.5 text-slate-400 hover:text-rose-400 opacity-75 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100 transition-opacity"
                      title="Delete saved filter"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {installPromptAvailable && onPromptInstall && (
          <div className="sm:hidden p-3 border-t border-slate-800">
            <button
              type="button"
              onClick={() => {
                onPromptInstall();
                onCloseMobile();
              }}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded bg-slate-950 hover:bg-slate-800 border border-teal-500/60 text-xs text-teal-300 font-semibold"
            >
              <Download size={14} />
              Install App
            </button>
          </div>
        )}

        {/* Desktop Drag-Resize Handle */}
        <div
          role="separator"
          tabIndex={0}
          aria-orientation="vertical"
          aria-label="Resize sidebar"
          aria-valuemin={MIN_SIDEBAR_WIDTH}
          aria-valuemax={MAX_SIDEBAR_WIDTH}
          aria-valuenow={clampedWidth}
          onPointerDown={handleResizeStart}
          onDoubleClick={() => onResizeWidth(DEFAULT_SIDEBAR_WIDTH)}
          onKeyDown={(e) => {
            if (e.key === "ArrowLeft") {
              e.preventDefault();
              onResizeWidth(Math.max(MIN_SIDEBAR_WIDTH, clampedWidth - 16));
            } else if (e.key === "ArrowRight") {
              e.preventDefault();
              onResizeWidth(Math.min(MAX_SIDEBAR_WIDTH, clampedWidth + 16));
            } else if (e.key === "Home") {
              e.preventDefault();
              onResizeWidth(DEFAULT_SIDEBAR_WIDTH);
            }
          }}
          title="Drag or use Left/Right arrows to resize sidebar (double-click to reset)"
          className="hidden lg:flex absolute top-0 bottom-0 -right-1 w-2.5 cursor-col-resize items-center justify-center group/resize z-20 focus:outline-none focus-visible:bg-teal-500/30"
        >
          <div
            className={`w-0.5 h-full transition-colors flex items-center justify-center ${
              dragWidth !== null
                ? "bg-teal-400"
                : "bg-transparent group-hover/resize:bg-teal-500/70"
            }`}
          >
            <span
              aria-hidden="true"
              className={`w-1 h-8 rounded-full transition-colors ${
                dragWidth !== null
                  ? "bg-teal-300"
                  : "bg-slate-700/70 group-hover/resize:bg-teal-400"
              }`}
            />
          </div>
        </div>
      </aside>
      {onAddDefaultPlaylist && (
        <DefaultPlaylistsModal
          open={defaultsOpen}
          existingPlaylistIds={existingPlaylistIds}
          onAddDefaultPlaylist={onAddDefaultPlaylist}
          onClose={() => setDefaultsOpen(false)}
        />
      )}
    </>
  );
}
