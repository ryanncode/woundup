"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUpDown,
  Check,
  Clock,
  Copy,
  Disc3,
  ExternalLink,
  FileText,
  LayoutGrid,
  Link2,
  List,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Search,
  Shuffle,
  SlidersHorizontal,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import {
  EMPTY_PLAYLIST_ALBUM_FILTER,
  collectPlaylistSectionFacets,
  collectTagFacets,
  countActivePlaylistAlbumFilters,
  filterAlbums,
  filterPlaylistAlbums,
  getOrphanedAlbums,
  toggleFilterValue,
  type AlbumPlaybackStats,
  type PlaylistAlbumFilterCriteria,
  type PlaylistAlbumPlayability,
} from "../rotation/filter";
import { stepLiveReorder, type RowBox } from "../rotation/dragReorder";
import type { ActiveView, TagFilterState } from "../store/useAlbumStore";
import {
  isAlbumPlayable,
  sanitizeHttpUrl,
  type AlbumKind,
  type AlbumRecord,
  type GenrePlaylist,
  type PlaylistArcRole,
  type RotationMode,
  type RotationTier,
  type TempoPace,
  type ViewMode,
} from "../types/schema";
import { buildMissingUrlsPrompt } from "../sync/promptContext";
import { AlbumCard } from "./AlbumCard";
import { MarkdownProse } from "./MarkdownProse";
import { TagFilterBar } from "./TagFilterBar";
import {
  ARC_ROLE_LABELS,
  KIND_LABELS,
  PACE_LABELS,
  ROTATION_MODE_META,
  SEASON_LABELS,
  TIER_META,
  TIME_SLOT_LABELS,
} from "./shared";

const PLAYLIST_PLAYABILITY_OPTIONS: Array<{
  value: PlaylistAlbumPlayability;
  label: string;
}> = [
  { value: "all", label: "All" },
  { value: "playable", label: "Playable" },
  { value: "unlinked", label: "Needs URL" },
  { value: "idle", label: "Idle" },
  { value: "never-played", label: "Unplayed" },
];

interface PlaylistViewProps {
  activeView: Exclude<ActiveView, "history">;
  playlist: GenrePlaylist | null;
  albums: AlbumRecord[];
  playlists: GenrePlaylist[];
  statsMap: Map<string, AlbumPlaybackStats>;
  dustyThresholdDays: number;
  viewMode: ViewMode;
  tagFilter: TagFilterState;
  currentAlbumId: string | null;
  isPlaying: boolean;
  onChangeViewMode: (mode: ViewMode) => void;
  onUpdatePlaylistMode: (playlistId: string, mode: RotationMode) => void;
  onEditPlaylist: (playlist: GenrePlaylist) => void;
  onDeletePlaylist?: (playlist: GenrePlaylist) => void;
  onCleanOrphanedAlbums: () => Promise<number>;
  onStartPlaylistRotation: (
    playlistId: string,
    startAlbumId?: string,
    subsetAlbumIds?: string[],
  ) => void;
  onStartCustomRotation: (albumIds: string[], mode?: RotationMode) => void;
  onPlayAlbum: (
    albumId: string,
    playlistId?: string | null,
    subsetAlbumIds?: string[],
  ) => void;
  onQueueNext: (albumId: string) => void;
  onEditAlbum: (album: AlbumRecord) => void;
  onLinkYouTubeUrl: (
    albumId: string,
    rawUrl: string,
  ) => Promise<{ ok: boolean; error?: string }>;
  onSetPlaylistAlbumTier: (
    playlistId: string,
    albumId: string,
    tier: RotationTier,
  ) => void;
  onSetPlaylistAlbumRole?: (
    playlistId: string,
    albumId: string,
    role?: PlaylistArcRole,
  ) => void;
  onAddExistingToPlaylist: (playlistId: string, albumId: string) => void;
  onRemoveFromPlaylist: (playlistId: string, albumId: string) => void;
  onMovePlaylistAlbum: (
    playlistId: string,
    fromIndex: number,
    toIndex: number,
  ) => void;
  onMovePlaylistAlbumEdge: (
    playlistId: string,
    albumId: string,
    edge: "top" | "bottom",
  ) => void;
  onReorderPlaylist: (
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
  ) => void;
  onChangeTagFilter: (patch: Partial<TagFilterState>) => void;
  onCycleTag: (
    tag: string,
    target?: "includeAll" | "includeAny" | "exclude",
  ) => void;
  onClearTagFilter: () => void;
  onSaveTagQuery: (name: string) => Promise<void>;
  onOpenQuickAdd: () => void;
  onOpenNewPlaylist: () => void;
  onOpenImport: () => void;
  onOpenMarkdownImport: () => void;
}

export function PlaylistView({
  activeView,
  playlist,
  albums,
  playlists,
  statsMap,
  dustyThresholdDays,
  viewMode,
  tagFilter,
  currentAlbumId,
  isPlaying,
  onChangeViewMode,
  onUpdatePlaylistMode,
  onEditPlaylist,
  onDeletePlaylist,
  onCleanOrphanedAlbums,
  onStartPlaylistRotation,
  onStartCustomRotation,
  onPlayAlbum,
  onQueueNext,
  onEditAlbum,
  onLinkYouTubeUrl,
  onSetPlaylistAlbumTier,
  onSetPlaylistAlbumRole,
  onAddExistingToPlaylist,
  onRemoveFromPlaylist,
  onMovePlaylistAlbum,
  onMovePlaylistAlbumEdge,
  onReorderPlaylist,
  onChangeTagFilter,
  onCycleTag,
  onClearTagFilter,
  onSaveTagQuery,
  onOpenQuickAdd,
  onOpenNewPlaylist,
  onOpenImport,
  onOpenMarkdownImport,
}: PlaylistViewProps) {
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [showAddExisting, setShowAddExisting] = useState(false);
  const [onlyUnlinked, setOnlyUnlinked] = useState(false);
  const [playlistFiltersOpen, setPlaylistFiltersOpen] = useState(false);
  const [playlistAlbumFilter, setPlaylistAlbumFilter] =
    useState<PlaylistAlbumFilterCriteria>(EMPTY_PLAYLIST_ALBUM_FILTER);
  const [showRefLinks, setShowRefLinks] = useState(false);
  const [copiedMissing, setCopiedMissing] = useState(false);
  const [descExpanded, setDescExpanded] = useState(false);
  const [confirmClean, setConfirmClean] = useState(false);
  const [selectedItemKey, setSelectedItemKey] = useState<string | null>(null);
  const [dragSession, setDragSession] = useState<{
    playlistId: string;
    albumId: string;
    startIndex: number;
    orderedIds: string[];
  } | null>(null);

  const rowElementsRef = useRef<Map<string, HTMLDivElement>>(new Map());
  const dragSessionRef = useRef<typeof dragSession>(null);
  const suppressRowClickRef = useRef(false);
  const suppressTimerRef = useRef<number | null>(null);
  const onMovePlaylistAlbumRef = useRef(onMovePlaylistAlbum);

  useEffect(() => {
    onMovePlaylistAlbumRef.current = onMovePlaylistAlbum;
  });

  useEffect(() => {
    return () => {
      if (suppressTimerRef.current !== null) {
        window.clearTimeout(suppressTimerRef.current);
      }
    };
  }, []);

  const isPointerDragging = dragSession !== null;
  useEffect(() => {
    if (!isPointerDragging) return;

    const handlePointerMove = (ev: PointerEvent) => {
      const session = dragSessionRef.current;
      if (!session) return;

      if (ev.clientY < 64) {
        window.scrollBy(0, -14);
      } else if (ev.clientY > window.innerHeight - 64) {
        window.scrollBy(0, 14);
      }

      const rectsById = new Map<string, RowBox>();
      for (const id of session.orderedIds) {
        const el = rowElementsRef.current.get(id);
        if (el) {
          const r = el.getBoundingClientRect();
          rectsById.set(id, { top: r.top, bottom: r.bottom, height: r.height });
        }
      }

      const nextOrderedIds = stepLiveReorder(
        session.orderedIds,
        session.albumId,
        ev.clientY,
        rectsById,
      );
      const changed = nextOrderedIds.some(
        (id, i) => id !== session.orderedIds[i],
      );
      if (!changed) return;

      const updated = { ...session, orderedIds: nextOrderedIds };
      dragSessionRef.current = updated;
      setDragSession(updated);
    };

    const scheduleClearClickSuppression = () => {
      suppressRowClickRef.current = true;
      if (suppressTimerRef.current !== null) {
        window.clearTimeout(suppressTimerRef.current);
      }
      suppressTimerRef.current = window.setTimeout(() => {
        suppressRowClickRef.current = false;
        suppressTimerRef.current = null;
      }, 180);
    };

    const handlePointerUp = () => {
      const session = dragSessionRef.current;
      dragSessionRef.current = null;
      scheduleClearClickSuppression();
      setDragSession(null);
      if (!session) return;
      const finalIndex = session.orderedIds.indexOf(session.albumId);
      if (finalIndex !== -1 && finalIndex !== session.startIndex) {
        onMovePlaylistAlbumRef.current(
          session.playlistId,
          session.startIndex,
          finalIndex,
        );
      }
    };

    const handleCancel = () => {
      dragSessionRef.current = null;
      scheduleClearClickSuppression();
      setDragSession(null);
    };

    const handleKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") {
        handleCancel();
      }
    };

    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerUp);
    window.addEventListener("pointercancel", handleCancel);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
      window.removeEventListener("pointercancel", handleCancel);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isPointerDragging]);

  function startPointerDrag(
    e: React.PointerEvent<HTMLButtonElement>,
    playlistId: string,
    albumId: string,
    startIndex: number,
    albumIds: string[],
  ) {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    if (suppressTimerRef.current !== null) {
      window.clearTimeout(suppressTimerRef.current);
      suppressTimerRef.current = null;
    }
    suppressRowClickRef.current = true;
    const initialSession = {
      playlistId,
      albumId,
      startIndex,
      orderedIds: [...albumIds],
    };
    dragSessionRef.current = initialSession;
    setDragSession(initialSession);
  }

  const selectionScope =
    activeView === "playlist" && playlist ? `pl:${playlist.id}` : activeView;
  function toggleSelectedAlbum(albumId: string) {
    if (dragSessionRef.current || suppressRowClickRef.current) {
      return;
    }
    const key = `${selectionScope}::${albumId}`;
    setSelectedItemKey((prev) => (prev === key ? null : key));
  }

  const orphanedAlbums = useMemo(
    () => getOrphanedAlbums(albums, playlists),
    [albums, playlists],
  );

  const albumMap = useMemo(
    () => new Map(albums.map((a) => [a.id, a])),
    [albums],
  );

  const facets = useMemo(
    () => collectTagFacets(albums, playlists),
    [albums, playlists],
  );

  const playlistRawAlbums = useMemo(() => {
    if (activeView !== "playlist" || !playlist) return [];
    return playlist.albumIds
      .map((id) => albumMap.get(id))
      .filter((a): a is AlbumRecord => Boolean(a));
  }, [activeView, playlist, albumMap]);

  const playlistSectionFacets = useMemo(
    () =>
      activeView === "playlist" && playlist
        ? collectPlaylistSectionFacets(playlist, albums)
        : [],
    [activeView, playlist, albums],
  );

  const playlistTagFacets = useMemo(
    () =>
      activeView === "playlist" ? collectTagFacets(playlistRawAlbums, []) : [],
    [activeView, playlistRawAlbums],
  );

  const playlistKinds = useMemo(() => {
    const present = new Set<AlbumKind>();
    for (const alb of playlistRawAlbums) {
      present.add(alb.kind ?? "album");
    }
    return Array.from(present);
  }, [playlistRawAlbums]);

  const playlistArcRoles = useMemo(() => {
    if (activeView !== "playlist" || !playlist?.albumRoles) return [];
    const present = new Set<PlaylistArcRole>();
    for (const alb of playlistRawAlbums) {
      const r = playlist.albumRoles[alb.id];
      if (r) present.add(r);
    }
    return Array.from(present);
  }, [activeView, playlist, playlistRawAlbums]);

  const playlistPaces = useMemo(() => {
    const present = new Set<TempoPace>();
    for (const alb of playlistRawAlbums) {
      if (alb.pace) present.add(alb.pace);
    }
    return Array.from(present);
  }, [playlistRawAlbums]);

  const activePlaylistFilterCount =
    countActivePlaylistAlbumFilters(playlistAlbumFilter);
  const isPlaylistFiltered =
    activeView === "playlist" && activePlaylistFilterCount > 0;

  function resetPlaylistAlbumFilters() {
    setPlaylistAlbumFilter(EMPTY_PLAYLIST_ALBUM_FILTER);
  }

  const displayedAlbums = useMemo(() => {
    if (activeView === "playlist" && playlist) {
      return filterPlaylistAlbums(
        playlist,
        playlistRawAlbums,
        playlistAlbumFilter,
        statsMap,
      );
    }

    const filtered = filterAlbums(
      albums,
      {
        searchText: tagFilter.searchText,
        includeAll: tagFilter.includeAll,
        includeAny: tagFilter.includeAny,
        exclude: tagFilter.exclude,
        onlyDusty: activeView === "dusty",
        onlyUnlinked,
      },
      statsMap,
    );

    if (activeView === "dusty") {
      return [...filtered].sort((a, b) => {
        const aS = statsMap.get(a.id);
        const bS = statsMap.get(b.id);
        if ((aS?.isNeverPlayed ?? true) !== (bS?.isNeverPlayed ?? true)) {
          return aS?.isNeverPlayed ?? true ? -1 : 1;
        }
        return (bS?.daysSinceLastPlay ?? 0) - (aS?.daysSinceLastPlay ?? 0);
      });
    }

    return filtered;
  }, [
    activeView,
    playlist,
    playlistRawAlbums,
    playlistAlbumFilter,
    onlyUnlinked,
    albums,
    tagFilter,
    statsMap,
  ]);

  const unlinkedInView = useMemo(() => {
    const source =
      activeView === "playlist" && playlist ? playlistRawAlbums : albums;
    return source.filter((a) => !isAlbumPlayable(a));
  }, [activeView, playlist, playlistRawAlbums, albums]);

  const unaddedAlbumsForPlaylist = useMemo(() => {
    if (!playlist) return [];
    const included = new Set(playlist.albumIds);
    return albums.filter((a) => !included.has(a.id));
  }, [playlist, albums]);

  async function handleCopyMissingUrls() {
    if (unlinkedInView.length === 0) return;
    const text = buildMissingUrlsPrompt(
      unlinkedInView,
      activeView === "playlist" && playlist ? playlist.name : undefined,
    );
    await navigator.clipboard.writeText(text);
    setCopiedMissing(true);
    setTimeout(() => setCopiedMissing(false), 2000);
  }

  // Empty Library Onboarding
  if (albums.length === 0 && activeView !== "playlist") {
    return (
      <div className="max-w-2xl mx-auto my-12 bg-slate-900 border-2 border-slate-800 rounded p-8 text-center font-mono space-y-5">
        <div className="w-12 h-12 mx-auto rounded bg-teal-950 border border-teal-500/60 flex items-center justify-center text-teal-400">
          <Disc3 size={24} />
        </div>
        <div>
          <h2 className="text-xl font-black uppercase text-slate-100">
            Your Local Album Library Is Empty
          </h2>
          <p className="text-xs text-slate-400 mt-2 leading-relaxed">
            Import your existing <code>.playlist.md</code> notes directly,
            create playlists, or paste YouTube Music{" "}
            <code className="text-teal-400">OLAK5uy_</code> album links.
            Everything stays local in IndexedDB with optional YAML/JSON disk
            sync.
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
          <button
            type="button"
            onClick={onOpenMarkdownImport}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold uppercase tracking-wider border border-teal-400"
          >
            <FileText size={14} />
            Import .md Playlists
          </button>
          <button
            type="button"
            onClick={onOpenQuickAdd}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-bold uppercase tracking-wider border border-slate-700"
          >
            <Plus size={14} />
            Add YouTube Album
          </button>
          <button
            type="button"
            onClick={onOpenNewPlaylist}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold uppercase tracking-wider border border-slate-700"
          >
            <Plus size={14} />
            Create Playlist
          </button>
          <button
            type="button"
            onClick={onOpenImport}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded bg-slate-950 hover:bg-slate-800 text-teal-300 text-xs font-bold uppercase tracking-wider border border-slate-700"
          >
            <Upload size={14} />
            Import YAML / JSON
          </button>
        </div>
      </div>
    );
  }

  const playableCount = displayedAlbums.filter(isAlbumPlayable).length;
  const filteredSubsetIds = isPlaylistFiltered
    ? displayedAlbums.map((a) => a.id)
    : undefined;

  return (
    <div className="space-y-5 font-mono">
      {/* Header Card */}
      {activeView === "playlist" && playlist ? (
        <div className="bg-slate-900/95 border border-slate-800 rounded p-5 space-y-4">
          <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
            <div className="space-y-2 min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-2xl font-black text-slate-100 uppercase tracking-tight">
                  {playlist.name}
                </h1>
                {playlist.timeSlot && (
                  <span className="px-2 py-0.5 rounded bg-slate-950 border border-slate-700 text-[10px] text-slate-300 uppercase">
                    {TIME_SLOT_LABELS[playlist.timeSlot]}
                  </span>
                )}
                {playlist.season && (
                  <span className="px-2 py-0.5 rounded bg-slate-950 border border-slate-700 text-[10px] text-teal-300 uppercase">
                    {SEASON_LABELS[playlist.season]}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => onEditPlaylist(playlist)}
                  className="p-1.5 rounded bg-slate-950 border border-slate-800 text-slate-400 hover:text-white"
                  title="Edit playlist details"
                >
                  <Pencil size={13} />
                </button>
                {onDeletePlaylist && (
                  <button
                    type="button"
                    onClick={() => onDeletePlaylist(playlist)}
                    className="p-1.5 rounded bg-slate-950 border border-slate-800 text-slate-400 hover:text-rose-400 hover:border-rose-700/60"
                    title="Delete playlist"
                  >
                    <Trash2 size={13} />
                  </button>
                )}
              </div>

              {playlist.description ? (
                <div className="max-w-3xl">
                  <div
                    className={
                      descExpanded
                        ? ""
                        : "max-h-28 overflow-hidden relative after:pointer-events-none after:absolute after:inset-x-0 after:bottom-0 after:h-6 after:bg-gradient-to-t after:from-slate-900/95 after:to-transparent"
                    }
                  >
                    <MarkdownProse content={playlist.description} />
                  </div>
                  {(playlist.description.length > 220 ||
                    playlist.description.split("\n").length > 4) && (
                    <button
                      type="button"
                      onClick={() => setDescExpanded((v) => !v)}
                      className="mt-1.5 text-xs font-mono text-teal-400 hover:underline"
                    >
                      {descExpanded ? "Show less" : "Read full vibe notes"}
                    </button>
                  )}
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => onEditPlaylist(playlist)}
                  className="text-[11px] text-slate-500 hover:text-teal-400 underline underline-offset-4"
                >
                  + Add description
                </button>
              )}

              {playlist.tags.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {playlist.tags.map((tag) => (
                    <span
                      key={tag}
                      className="px-2 py-0.5 rounded bg-slate-950 border border-slate-800 text-[10px] text-teal-400"
                    >
                      #{tag}
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={playableCount === 0}
                onClick={() =>
                  onStartPlaylistRotation(
                    playlist.id,
                    undefined,
                    filteredSubsetIds,
                  )
                }
                className="inline-flex items-center gap-2 px-4 py-2 rounded bg-teal-600 hover:bg-teal-500 disabled:opacity-40 text-white text-xs font-bold uppercase tracking-wider border border-teal-400 shadow-sm"
              >
                <Play size={14} fill="currentColor" />
                {isPlaylistFiltered
                  ? `Rotate Filtered (${playableCount})`
                  : playlist.cursorAlbumId
                    ? "Resume Rotation"
                    : "Start Rotation"}
              </button>

              {unaddedAlbumsForPlaylist.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowAddExisting((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold uppercase tracking-wider border border-slate-700"
                >
                  <Plus size={13} />
                  Add Existing
                </button>
              )}
            </div>
          </div>

          {/* Playlist Toolbar */}
          <div className="pt-3 border-t border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <label className="text-[11px] text-slate-500 uppercase">
                Rotation:
              </label>
              <select
                value={playlist.rotationMode}
                onChange={(e) =>
                  onUpdatePlaylistMode(
                    playlist.id,
                    e.target.value as RotationMode,
                  )
                }
                className="bg-slate-950 border border-slate-700 rounded px-2.5 py-1 text-xs text-slate-200 focus:outline-none focus:border-teal-500"
              >
                {(
                  Object.keys(ROTATION_MODE_META) as Array<RotationMode>
                ).map((mode) => (
                  <option key={mode} value={mode}>
                    {ROTATION_MODE_META[mode].label}
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={() => setPlaylistFiltersOpen((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded border text-[11px] font-bold uppercase transition-colors ${
                  playlistFiltersOpen || isPlaylistFiltered
                    ? "bg-slate-800 border-teal-500/60 text-teal-300"
                    : "bg-slate-950 border-slate-700 text-slate-300 hover:text-white"
                }`}
              >
                <SlidersHorizontal size={12} />
                Filter Part
                {isPlaylistFiltered ? ` (${activePlaylistFilterCount})` : ""}
              </button>

              {isPlaylistFiltered && (
                <button
                  type="button"
                  onClick={resetPlaylistAlbumFilters}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-teal-950 hover:bg-teal-900 border border-teal-500/70 text-[11px] font-bold uppercase text-teal-200"
                >
                  <RotateCcw size={11} />
                  Full Playlist ({playlistRawAlbums.length})
                </button>
              )}

              {unlinkedInView.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    setPlaylistAlbumFilter((prev) => ({
                      ...prev,
                      playability:
                        prev.playability === "unlinked" ? "all" : "unlinked",
                    }))
                  }
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded border text-[11px] font-bold uppercase ${
                    playlistAlbumFilter.playability === "unlinked"
                      ? "bg-amber-950 border-amber-500 text-amber-200"
                      : "bg-slate-950 border-slate-700 text-amber-300 hover:border-amber-500/60"
                  }`}
                >
                  <Link2 size={12} />
                  Needs URL ({unlinkedInView.length})
                </button>
              )}

              {unlinkedInView.length > 0 && (
                <button
                  type="button"
                  onClick={handleCopyMissingUrls}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-950 hover:bg-slate-800 border border-slate-700 text-[11px] text-slate-300"
                  title="Copy unlinked artist/album list for AI or IDE"
                >
                  {copiedMissing ? <Check size={12} /> : <Copy size={12} />}
                  {copiedMissing ? "Copied List" : "Copy Missing"}
                </button>
              )}

              {playlist.referenceLinks && playlist.referenceLinks.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowRefLinks((v) => !v)}
                  className="px-2.5 py-1 rounded bg-slate-950 hover:bg-slate-800 border border-slate-800 text-[11px] text-slate-400"
                >
                  Refs ({playlist.referenceLinks.length})
                </button>
              )}

              <div className="hidden xl:flex items-center gap-1 ml-2 text-[11px] text-slate-500">
                <ArrowUpDown size={12} />
                <span>Sort &amp; Save:</span>
                <button
                  type="button"
                  onClick={() => onReorderPlaylist(playlist.id, "energy-arc")}
                  className="px-2 py-0.5 rounded bg-slate-950 border border-slate-800 hover:border-teal-500/60 text-teal-300"
                  title="Warm-up -> Peak -> Cool-down by energy & arc roles"
                >
                  Arc
                </button>
                <button
                  type="button"
                  onClick={() => onReorderPlaylist(playlist.id, "sonic-drift")}
                  className="px-2 py-0.5 rounded bg-slate-950 border border-slate-800 hover:border-teal-500/60 text-teal-300"
                  title="Chain neighboring textures, energy, labels, producers & influences"
                >
                  Drift
                </button>
                <button
                  type="button"
                  onClick={() => onReorderPlaylist(playlist.id, "chronological")}
                  className="px-2 py-0.5 rounded bg-slate-950 border border-slate-800 hover:border-slate-600 text-slate-300"
                  title="Sort chronologically by release year"
                >
                  Year
                </button>
                <button
                  type="button"
                  onClick={() => onReorderPlaylist(playlist.id, "dusty")}
                  className="px-2 py-0.5 rounded bg-slate-950 border border-slate-800 hover:border-slate-600 text-slate-300"
                >
                  Unplayed
                </button>
                <button
                  type="button"
                  onClick={() => onReorderPlaylist(playlist.id, "least-played")}
                  className="px-2 py-0.5 rounded bg-slate-950 border border-slate-800 hover:border-slate-600 text-slate-300"
                >
                  Least Played
                </button>
                <button
                  type="button"
                  onClick={() => onReorderPlaylist(playlist.id, "alpha")}
                  className="px-2 py-0.5 rounded bg-slate-950 border border-slate-800 hover:border-slate-600 text-slate-300"
                >
                  A–Z
                </button>
                <button
                  type="button"
                  onClick={() => onReorderPlaylist(playlist.id, "shuffle")}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-950 border border-slate-800 hover:border-slate-600 text-slate-300"
                >
                  <Shuffle size={10} />
                  Mix
                </button>
              </div>
            </div>

            <div className="flex items-center gap-1 bg-slate-950 p-0.5 rounded border border-slate-800">
              <button
                type="button"
                onClick={() => onChangeViewMode("grid")}
                className={`p-1.5 rounded ${
                  viewMode === "grid"
                    ? "bg-slate-800 text-teal-400"
                    : "text-slate-500 hover:text-white"
                }`}
                title="Grid view"
              >
                <LayoutGrid size={14} />
              </button>
              <button
                type="button"
                onClick={() => onChangeViewMode("list")}
                className={`p-1.5 rounded ${
                  viewMode === "list"
                    ? "bg-slate-800 text-teal-400"
                    : "text-slate-500 hover:text-white"
                }`}
                title="Ordered list view"
              >
                <List size={14} />
              </button>
            </div>
          </div>

          {playlistFiltersOpen && (
            <div className="p-4 rounded bg-slate-950/90 border border-slate-800 space-y-3 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex-1 min-w-52">
                  <Search
                    size={13}
                    className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500"
                  />
                  <input
                    type="text"
                    value={playlistAlbumFilter.searchText}
                    onChange={(e) =>
                      setPlaylistAlbumFilter((prev) => ({
                        ...prev,
                        searchText: e.target.value,
                      }))
                    }
                    placeholder="Filter albums, artists, notes, or subsections..."
                    className="w-full bg-slate-900 border border-slate-800 focus:border-teal-500 rounded pl-8 pr-7 py-1.5 text-xs text-slate-100 placeholder-slate-600 focus:outline-none"
                  />
                  {playlistAlbumFilter.searchText && (
                    <button
                      type="button"
                      onClick={() =>
                        setPlaylistAlbumFilter((prev) => ({
                          ...prev,
                          searchText: "",
                        }))
                      }
                      aria-label="Clear album search"
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-500 hover:text-white"
                    >
                      <X size={12} />
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={resetPlaylistAlbumFilters}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded border text-[11px] font-bold uppercase transition-colors ${
                    !isPlaylistFiltered
                      ? "bg-teal-950/80 border-teal-500 text-teal-200"
                      : "bg-slate-900 border-slate-700 text-slate-300 hover:border-teal-500/60"
                  }`}
                >
                  <RotateCcw size={11} />
                  Full Playlist ({playlistRawAlbums.length})
                </button>
              </div>

              {playlistSectionFacets.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[10px] uppercase tracking-wider text-slate-500 font-bold">
                    Subsections ({playlistSectionFacets.length})
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {playlistSectionFacets.map((sec) => {
                      const active = playlistAlbumFilter.sections.includes(
                        sec.section,
                      );
                      return (
                        <button
                          key={sec.section}
                          type="button"
                          onClick={() =>
                            setPlaylistAlbumFilter((prev) => ({
                              ...prev,
                              sections: toggleFilterValue(
                                prev.sections,
                                sec.section,
                              ),
                            }))
                          }
                          className={`px-2.5 py-1 rounded border text-[11px] transition-colors ${
                            active
                              ? "bg-teal-950 border-teal-500 text-teal-200 font-bold"
                              : "bg-slate-900 border-slate-800 text-slate-300 hover:border-slate-600"
                          }`}
                        >
                          § {sec.section} ({sec.count})
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="flex flex-wrap gap-4">
                <div className="space-y-1.5">
                  <div className="text-[10px] uppercase tracking-wider text-slate-500 font-bold">
                    Status
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {PLAYLIST_PLAYABILITY_OPTIONS.map((opt) => {
                      const active =
                        playlistAlbumFilter.playability === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() =>
                            setPlaylistAlbumFilter((prev) => ({
                              ...prev,
                              playability: opt.value,
                            }))
                          }
                          className={`px-2 py-0.5 rounded border text-[11px] transition-colors ${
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

                <div className="space-y-1.5">
                  <div className="text-[10px] uppercase tracking-wider text-slate-500 font-bold">
                    Rotation Tier
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {(Object.keys(TIER_META) as RotationTier[]).map((tier) => {
                      const active = playlistAlbumFilter.tiers.includes(tier);
                      return (
                        <button
                          key={tier}
                          type="button"
                          onClick={() =>
                            setPlaylistAlbumFilter((prev) => ({
                              ...prev,
                              tiers: toggleFilterValue(prev.tiers, tier),
                            }))
                          }
                          className={`px-2 py-0.5 rounded border text-[11px] transition-colors ${
                            active
                              ? "bg-teal-950 border-teal-500 text-teal-200 font-bold"
                              : "bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200"
                          }`}
                        >
                          {TIER_META[tier].label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {playlistArcRoles.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-[10px] uppercase tracking-wider text-slate-500 font-bold">
                      Arc Role
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {playlistArcRoles.map((role) => {
                        const active =
                          playlistAlbumFilter.arcRoles.includes(role);
                        return (
                          <button
                            key={role}
                            type="button"
                            onClick={() =>
                              setPlaylistAlbumFilter((prev) => ({
                                ...prev,
                                arcRoles: toggleFilterValue(
                                  prev.arcRoles,
                                  role,
                                ),
                              }))
                            }
                            className={`px-2 py-0.5 rounded border text-[11px] transition-colors ${
                              active
                                ? "bg-teal-950 border-teal-500 text-teal-200 font-bold"
                                : "bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200"
                            }`}
                          >
                            {ARC_ROLE_LABELS[role]}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {playlistPaces.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-[10px] uppercase tracking-wider text-slate-500 font-bold">
                      Pace
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {playlistPaces.map((pace) => {
                        const active = playlistAlbumFilter.paces.includes(pace);
                        return (
                          <button
                            key={pace}
                            type="button"
                            onClick={() =>
                              setPlaylistAlbumFilter((prev) => ({
                                ...prev,
                                paces: toggleFilterValue(prev.paces, pace),
                              }))
                            }
                            className={`px-2 py-0.5 rounded border text-[11px] transition-colors ${
                              active
                                ? "bg-teal-950 border-teal-500 text-teal-200 font-bold"
                                : "bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200"
                            }`}
                          >
                            {PACE_LABELS[pace]}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {playlistKinds.length > 1 && (
                  <div className="space-y-1.5">
                    <div className="text-[10px] uppercase tracking-wider text-slate-500 font-bold">
                      Type
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {playlistKinds.map((kind) => {
                        const active = playlistAlbumFilter.kinds.includes(kind);
                        return (
                          <button
                            key={kind}
                            type="button"
                            onClick={() =>
                              setPlaylistAlbumFilter((prev) => ({
                                ...prev,
                                kinds: toggleFilterValue(prev.kinds, kind),
                              }))
                            }
                            className={`px-2 py-0.5 rounded border text-[11px] transition-colors ${
                              active
                                ? "bg-teal-950 border-teal-500 text-teal-200 font-bold"
                                : "bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200"
                            }`}
                          >
                            {KIND_LABELS[kind]}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {playlistTagFacets.length > 0 && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] uppercase tracking-wider text-slate-500 font-bold">
                      Tags ({playlistTagFacets.length})
                    </span>
                    {playlistAlbumFilter.tags.length >= 2 && (
                      <button
                        type="button"
                        onClick={() =>
                          setPlaylistAlbumFilter((prev) => ({
                            ...prev,
                            tagMatchMode:
                              prev.tagMatchMode === "all" ? "any" : "all",
                          }))
                        }
                        className="text-[10px] px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-teal-300 uppercase font-bold"
                      >
                        Match: {playlistAlbumFilter.tagMatchMode}
                      </button>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-1 max-h-28 overflow-y-auto">
                    {playlistTagFacets.map((f) => {
                      const active = playlistAlbumFilter.tags.includes(f.tag);
                      return (
                        <button
                          key={f.tag}
                          type="button"
                          onClick={() =>
                            setPlaylistAlbumFilter((prev) => ({
                              ...prev,
                              tags: toggleFilterValue(prev.tags, f.tag),
                            }))
                          }
                          className={`px-2 py-0.5 rounded border text-[11px] transition-colors ${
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

          {isPlaylistFiltered && (
            <div className="px-3.5 py-2 rounded bg-teal-950/35 border border-teal-700/50 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-teal-200">
                Rotation filtered to <strong>{displayedAlbums.length}</strong>{" "}
                of {playlistRawAlbums.length} albums ({playableCount} playable)
              </span>
              <button
                type="button"
                onClick={resetPlaylistAlbumFilters}
                className="inline-flex items-center gap-1 font-bold uppercase text-teal-300 hover:text-white underline underline-offset-2"
              >
                <RotateCcw size={11} />
                Show Full Playlist
              </button>
            </div>
          )}

          {showRefLinks &&
            playlist.referenceLinks &&
            playlist.referenceLinks.length > 0 && (
              <div className="pt-3 border-t border-slate-800 space-y-1.5">
                <div className="text-[10px] uppercase tracking-wider text-slate-500">
                  Reference Links from Markdown
                </div>
                <div className="flex flex-wrap gap-2">
                  {playlist.referenceLinks.map((ref, idx) => {
                    const safeRefUrl = sanitizeHttpUrl(ref.url);
                    if (!safeRefUrl) return null;
                    return (
                      <a
                        key={idx}
                        href={safeRefUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-950 hover:bg-slate-800 border border-slate-800 text-[11px] text-slate-300"
                      >
                        {ref.label}
                        <ExternalLink size={10} />
                      </a>
                    );
                  })}
                </div>
              </div>
            )}

          {showAddExisting && unaddedAlbumsForPlaylist.length > 0 && (
            <div className="pt-3 border-t border-slate-800 space-y-2">
              <div className="text-[11px] uppercase tracking-wider text-slate-400">
                Add album from catalog to &ldquo;{playlist.name}&rdquo;:
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-48 overflow-y-auto">
                {unaddedAlbumsForPlaylist.map((alb) => (
                  <button
                    key={alb.id}
                    type="button"
                    onClick={() =>
                      onAddExistingToPlaylist(playlist.id, alb.id)
                    }
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded bg-slate-950 hover:bg-slate-800 border border-slate-800 text-left text-xs"
                  >
                    <span className="truncate text-slate-200">
                      {alb.artist} — {alb.title}
                    </span>
                    <Plus size={13} className="text-teal-400 shrink-0" />
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <div className="bg-slate-900/95 border border-slate-800 rounded p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h1 className="text-2xl font-black text-slate-100 uppercase tracking-tight flex items-center gap-2">
                {activeView === "dusty" && (
                  <Clock size={22} className="text-amber-400" />
                )}
                {activeView === "dusty"
                  ? "Rediscover"
                  : "All Albums"}
              </h1>
              <p className="text-xs text-slate-400 mt-1">
                {activeView === "dusty"
                  ? `Albums unplayed or untouched for ${dustyThresholdDays}+ days (${displayedAlbums.length} shown).`
                  : `Browse ${displayedAlbums.length} of ${albums.length} cataloged albums with tag filters.`}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {unlinkedInView.length > 0 && (
                <button
                  type="button"
                  onClick={() => setOnlyUnlinked((v) => !v)}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 rounded border text-xs font-bold uppercase ${
                    onlyUnlinked
                      ? "bg-amber-950 border-amber-500 text-amber-200"
                      : "bg-slate-950 border-slate-700 text-amber-300 hover:border-amber-500/60"
                  }`}
                >
                  <Link2 size={13} />
                  Needs URL ({unlinkedInView.length})
                </button>
              )}

              {activeView === "all" && (
                <button
                  type="button"
                  disabled={orphanedAlbums.length === 0}
                  onClick={() => setConfirmClean((v) => !v)}
                  title={
                    orphanedAlbums.length > 0
                      ? `Remove ${orphanedAlbums.length} album(s) not in any active playlist`
                      : "Every album belongs to an active playlist"
                  }
                  className={`inline-flex items-center gap-1.5 px-3 py-2 rounded border text-xs font-bold uppercase transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                    confirmClean && orphanedAlbums.length > 0
                      ? "bg-rose-950 border-rose-500 text-rose-200"
                      : orphanedAlbums.length > 0
                        ? "bg-slate-950 border-rose-700/60 text-rose-300 hover:bg-rose-950/60 hover:border-rose-500"
                        : "bg-slate-950 border-slate-800 text-slate-500"
                  }`}
                >
                  <Trash2 size={13} />
                  Clean Library ({orphanedAlbums.length})
                </button>
              )}

              <button
                type="button"
                disabled={playableCount === 0}
                onClick={() =>
                  onStartCustomRotation(
                    displayedAlbums.map((a) => a.id),
                    activeView === "dusty" ? "dusty-first" : "shuffle",
                  )
                }
                className="inline-flex items-center gap-2 px-4 py-2 rounded bg-teal-600 hover:bg-teal-500 disabled:opacity-40 text-white text-xs font-bold uppercase tracking-wider border border-teal-400"
              >
                <Play size={14} fill="currentColor" />
                Rotate Playable ({playableCount})
              </button>

              <div className="flex items-center gap-1 bg-slate-950 p-0.5 rounded border border-slate-800">
                <button
                  type="button"
                  onClick={() => onChangeViewMode("grid")}
                  className={`p-1.5 rounded ${
                    viewMode === "grid"
                      ? "bg-slate-800 text-teal-400"
                      : "text-slate-500 hover:text-white"
                  }`}
                >
                  <LayoutGrid size={14} />
                </button>
                <button
                  type="button"
                  onClick={() => onChangeViewMode("list")}
                  className={`p-1.5 rounded ${
                    viewMode === "list"
                      ? "bg-slate-800 text-teal-400"
                      : "text-slate-500 hover:text-white"
                  }`}
                >
                  <List size={14} />
                </button>
              </div>
            </div>
          </div>

          {activeView === "all" && confirmClean && orphanedAlbums.length > 0 && (
            <div className="bg-rose-950/35 border border-rose-700/60 rounded p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
              <div className="space-y-1 min-w-0">
                <div className="font-bold text-rose-200 uppercase">
                  Remove {orphanedAlbums.length} album
                  {orphanedAlbums.length === 1 ? "" : "s"} not in any active
                  playlist?
                </div>
                <p className="text-[11px] text-slate-300 truncate">
                  {orphanedAlbums
                    .slice(0, 4)
                    .map((a) => `${a.artist} — ${a.title}`)
                    .join(" · ")}
                  {orphanedAlbums.length > 4
                    ? ` · +${orphanedAlbums.length - 4} more`
                    : ""}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={async () => {
                    await onCleanOrphanedAlbums();
                    setConfirmClean(false);
                  }}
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
          )}

          <TagFilterBar
            filter={tagFilter}
            facets={facets}
            onChangeFilter={onChangeTagFilter}
            onCycleTag={onCycleTag}
            onClear={onClearTagFilter}
            onSaveQuery={onSaveTagQuery}
          />
        </div>
      )}

      {/* Albums Grid / Ordered List */}
      {displayedAlbums.length === 0 ? (
        <div className="bg-slate-900/60 border border-dashed border-slate-800 rounded p-8 text-center text-xs text-slate-400 space-y-3">
          <p>
            {isPlaylistFiltered
              ? "No albums in this playlist match the active filters."
              : onlyUnlinked
                ? "Every album in this view already has a YouTube link."
                : activeView === "playlist"
                  ? "This playlist has no albums yet. Add albums or pick from your catalog."
                  : "No albums match the current filters."}
          </p>
          {isPlaylistFiltered ? (
            <button
              type="button"
              onClick={resetPlaylistAlbumFilters}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold uppercase"
            >
              <RotateCcw size={13} />
              Show Full Playlist ({playlistRawAlbums.length})
            </button>
          ) : (
            activeView === "playlist" &&
            !onlyUnlinked && (
              <button
                type="button"
                onClick={onOpenQuickAdd}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold uppercase"
              >
                <Plus size={13} />
                Add YouTube Album
              </button>
            )
          )}
        </div>
      ) : viewMode === "list" ? (
        <div className="space-y-1">
          {(dragSession &&
          playlist &&
          activeView === "playlist" &&
          dragSession.playlistId === playlist.id &&
          !isPlaylistFiltered
            ? dragSession.orderedIds
                .map((id) => albumMap.get(id))
                .filter((a): a is AlbumRecord => Boolean(a))
            : displayedAlbums
          ).map((album, idx) => {
            const actualIndex =
              playlist && activeView === "playlist"
                ? dragSession && dragSession.playlistId === playlist.id
                  ? idx
                  : playlist.albumIds.indexOf(album.id)
                : idx;
            const currentTier =
              playlist?.albumTiers?.[album.id] ?? "medium";
            const allowReorder =
              activeView === "playlist" && !isPlaylistFiltered;
            const itemKey = `${selectionScope}::${album.id}`;
            const isDraggingRow =
              dragSession?.playlistId === playlist?.id &&
              dragSession?.albumId === album.id;
            return (
              <AlbumCard
                key={album.id}
                album={album}
                stats={statsMap.get(album.id)}
                viewMode="list"
                isCurrent={currentAlbumId === album.id}
                isPlaying={isPlaying && currentAlbumId === album.id}
                isSelected={selectedItemKey === itemKey}
                isDragging={isDraggingRow}
                onToggleSelect={() => toggleSelectedAlbum(album.id)}
                rowRef={(el) => {
                  if (el) {
                    rowElementsRef.current.set(album.id, el);
                  } else {
                    rowElementsRef.current.delete(album.id);
                  }
                }}
                onDragHandlePointerDown={
                  allowReorder && playlist
                    ? (e) =>
                        startPointerDrag(
                          e,
                          playlist.id,
                          album.id,
                          playlist.albumIds.indexOf(album.id),
                          playlist.albumIds,
                        )
                    : undefined
                }
                orderIndex={allowReorder ? actualIndex : undefined}
                totalInPlaylist={
                  allowReorder ? playlist?.albumIds.length : undefined
                }
                tier={currentTier}
                arcRole={
                  activeView === "playlist"
                    ? playlist?.albumRoles?.[album.id]
                    : undefined
                }
                axes={
                  activeView === "playlist"
                    ? playlist?.albumAxes?.[album.id]
                    : undefined
                }
                sections={
                  activeView === "playlist"
                    ? playlist?.albumSections?.[album.id]
                    : undefined
                }
                showTierControl={activeView === "playlist" && Boolean(playlist)}
                onPlay={() =>
                  onPlayAlbum(
                    album.id,
                    activeView === "playlist" ? playlist?.id : null,
                    filteredSubsetIds,
                  )
                }
                onQueueNext={() => onQueueNext(album.id)}
                onEdit={() => onEditAlbum(album)}
                onLinkYouTubeUrl={onLinkYouTubeUrl}
                onCycleTier={
                  playlist
                    ? () =>
                        onSetPlaylistAlbumTier(
                          playlist.id,
                          album.id,
                          TIER_META[currentTier].next,
                        )
                    : undefined
                }
                onChangeArcRole={
                  playlist && onSetPlaylistAlbumRole
                    ? (role) => onSetPlaylistAlbumRole(playlist.id, album.id, role)
                    : undefined
                }
                onTagClick={(tag) => {
                  if (activeView === "playlist") {
                    setPlaylistAlbumFilter((prev) => ({
                      ...prev,
                      tags: toggleFilterValue(prev.tags, tag),
                    }));
                  } else {
                    onCycleTag(tag, "includeAll");
                  }
                }}
                onSectionClick={
                  activeView === "playlist"
                    ? (sec) =>
                        setPlaylistAlbumFilter((prev) => ({
                          ...prev,
                          sections: toggleFilterValue(prev.sections, sec),
                        }))
                    : undefined
                }
                onMoveUp={
                  playlist && allowReorder
                    ? () =>
                        onMovePlaylistAlbum(
                          playlist.id,
                          actualIndex,
                          actualIndex - 1,
                        )
                    : undefined
                }
                onMoveDown={
                  playlist && allowReorder
                    ? () =>
                        onMovePlaylistAlbum(
                          playlist.id,
                          actualIndex,
                          actualIndex + 1,
                        )
                    : undefined
                }
                onMoveTop={
                  playlist && allowReorder
                    ? () =>
                        onMovePlaylistAlbumEdge(playlist.id, album.id, "top")
                    : undefined
                }
                onMoveBottom={
                  playlist && allowReorder
                    ? () =>
                        onMovePlaylistAlbumEdge(
                          playlist.id,
                          album.id,
                          "bottom",
                        )
                    : undefined
                }
                onRemoveFromPlaylist={
                  playlist
                    ? () => onRemoveFromPlaylist(playlist.id, album.id)
                    : undefined
                }
                draggable={allowReorder && Boolean(playlist)}
                onDragStart={() => setDragIndex(actualIndex)}
                onDragOver={(e) => {
                  if (allowReorder) {
                    e.preventDefault();
                  }
                }}
                onDrop={() => {
                  if (
                    playlist &&
                    allowReorder &&
                    dragIndex !== null &&
                    dragIndex !== actualIndex
                  ) {
                    onMovePlaylistAlbum(playlist.id, dragIndex, actualIndex);
                  }
                  setDragIndex(null);
                }}
              />
            );
          })}
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5 gap-4">
          {displayedAlbums.map((album, idx) => {
            const actualIndex =
              playlist && activeView === "playlist"
                ? playlist.albumIds.indexOf(album.id)
                : idx;
            const currentTier =
              playlist?.albumTiers?.[album.id] ?? "medium";
            const allowReorder =
              activeView === "playlist" && !isPlaylistFiltered;
            const itemKey = `${selectionScope}::${album.id}`;
            return (
              <AlbumCard
                key={album.id}
                album={album}
                stats={statsMap.get(album.id)}
                viewMode="grid"
                isCurrent={currentAlbumId === album.id}
                isPlaying={isPlaying && currentAlbumId === album.id}
                isSelected={selectedItemKey === itemKey}
                onToggleSelect={() => toggleSelectedAlbum(album.id)}
                orderIndex={allowReorder ? actualIndex : undefined}
                totalInPlaylist={
                  allowReorder ? playlist?.albumIds.length : undefined
                }
                tier={currentTier}
                arcRole={
                  activeView === "playlist"
                    ? playlist?.albumRoles?.[album.id]
                    : undefined
                }
                axes={
                  activeView === "playlist"
                    ? playlist?.albumAxes?.[album.id]
                    : undefined
                }
                sections={
                  activeView === "playlist"
                    ? playlist?.albumSections?.[album.id]
                    : undefined
                }
                showTierControl={
                  activeView === "playlist" &&
                  playlist?.rotationMode === "weighted-ab"
                }
                onPlay={() =>
                  onPlayAlbum(
                    album.id,
                    activeView === "playlist" ? playlist?.id : null,
                    filteredSubsetIds,
                  )
                }
                onQueueNext={() => onQueueNext(album.id)}
                onEdit={() => onEditAlbum(album)}
                onLinkYouTubeUrl={onLinkYouTubeUrl}
                onCycleTier={
                  playlist
                    ? () =>
                        onSetPlaylistAlbumTier(
                          playlist.id,
                          album.id,
                          TIER_META[currentTier].next,
                        )
                    : undefined
                }
                onTagClick={(tag) => {
                  if (activeView === "playlist") {
                    setPlaylistAlbumFilter((prev) => ({
                      ...prev,
                      tags: toggleFilterValue(prev.tags, tag),
                    }));
                  } else {
                    onCycleTag(tag, "includeAll");
                  }
                }}
                onSectionClick={
                  activeView === "playlist"
                    ? (sec) =>
                        setPlaylistAlbumFilter((prev) => ({
                          ...prev,
                          sections: toggleFilterValue(prev.sections, sec),
                        }))
                    : undefined
                }
                onMoveUp={
                  playlist && allowReorder
                    ? () =>
                        onMovePlaylistAlbum(
                          playlist.id,
                          actualIndex,
                          actualIndex - 1,
                        )
                    : undefined
                }
                onMoveDown={
                  playlist && allowReorder
                    ? () =>
                        onMovePlaylistAlbum(
                          playlist.id,
                          actualIndex,
                          actualIndex + 1,
                        )
                    : undefined
                }
                onRemoveFromPlaylist={
                  playlist
                    ? () => onRemoveFromPlaylist(playlist.id, album.id)
                    : undefined
                }
                draggable={allowReorder && Boolean(playlist)}
                onDragStart={() => setDragIndex(actualIndex)}
                onDragOver={(e) => {
                  if (allowReorder) {
                    e.preventDefault();
                  }
                }}
                onDrop={() => {
                  if (
                    playlist &&
                    allowReorder &&
                    dragIndex !== null &&
                    dragIndex !== actualIndex
                  ) {
                    onMovePlaylistAlbum(playlist.id, dragIndex, actualIndex);
                  }
                  setDragIndex(null);
                }}
              />
            );
          })}
        </div>
      )}
    </div>
  );
}
