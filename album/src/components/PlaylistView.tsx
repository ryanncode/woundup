"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Check,
  ChevronDown,
  Clock,
  Copy,
  Disc3,
  ExternalLink,
  FileText,
  Info,
  Layers,
  LayoutGrid,
  Link2,
  List,
  ListPlus,
  MoreHorizontal,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Search,
  Shuffle,
  SlidersHorizontal,
  Trash2,
  X,
} from "lucide-react";
import {
  BACK_CATALOGUE_LABEL,
  BACK_CATALOGUE_SECTION,
  EMPTY_PLAYLIST_ALBUM_FILTER,
  collectPlaylistSectionFacets,
  collectTagFacets,
  countActivePlaylistAlbumFilters,
  filterAlbums,
  filterPlaylistAlbums,
  getAlbumPrimarySection,
  getOrderedPlaylistSections,
  getOrphanedAlbums,
  groupPlaylistAlbumsBySection,
  toggleFilterValue,
  type AlbumPlaybackStats,
  type PlaylistAlbumFilterCriteria,
  type PlaylistAlbumPlayability,
} from "../rotation/filter";
import {
  findSectionForAlbum,
  stepLiveCrossSectionReorder,
  stepLiveReorder,
  type DragSectionGroup,
  type RowBox,
} from "../rotation/dragReorder";
import {
  formatSessionDurationLabel,
  pickRandomAlbumId,
} from "../rotation/scheduler";
import type { ActiveView, TagFilterState } from "../store/useAlbumStore";
import {
  SESSION_DURATION_OPTIONS,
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
import { AlbumCard, ExpandedAlbumDetails } from "./AlbumCard";
import { MarkdownProse } from "./MarkdownProse";
import { TagFilterBar } from "./TagFilterBar";
import {
  ARC_ROLE_LABELS,
  AlbumArtwork,
  KIND_LABELS,
  PACE_LABELS,
  ROTATION_MODE_META,
  SEASON_LABELS,
  TIER_META,
  TIME_SLOT_LABELS,
  extractPlainTextPreview,
  formatRelativePlay,
  useDialogFocusTrap,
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
  sessionDurationMinutes: number | null;
  shuffleCyclePlayedCount?: number;
  shuffleCycleTotalCount?: number;
  viewMode: ViewMode;
  tagFilter: TagFilterState;
  currentAlbumId: string | null;
  isPlaying: boolean;
  onChangeViewMode: (mode: ViewMode) => void;
  onChangeSessionDuration: (minutes: number | null) => void;
  onResetShuffleCycle?: (playlistId: string) => void;
  onUpdatePlaylistMode: (playlistId: string, mode: RotationMode) => void;
  onEditPlaylist: (playlist: GenrePlaylist) => void;
  onDeletePlaylist?: (playlist: GenrePlaylist) => void;
  onCleanOrphanedAlbums: () => Promise<number>;
  onStartPlaylistRotation: (
    playlistId: string,
    startAlbumId?: string,
    subsetAlbumIds?: string[],
    poolLabel?: string,
  ) => void;
  onStartCustomRotation: (
    albumIds: string[],
    mode?: RotationMode,
    poolLabel?: string,
  ) => void;
  onPlayAlbum: (
    albumId: string,
    playlistId?: string | null,
    subsetAlbumIds?: string[],
    poolLabel?: string,
  ) => void;
  onQueueNext: (albumId: string) => void;
  onMarkAlbumPlayed?: (albumId: string, playlistId?: string | null) => void;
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
  onSetPlaylistAlbumSection?: (
    playlistId: string,
    albumId: string,
    section: string | null,
  ) => void;
  onSetPlaylistAlbumOrder?: (
    playlistId: string,
    nextAlbumIds: string[],
    sectionUpdate?: { albumId: string; section: string | null },
  ) => void;
  onMovePlaylistSection?: (
    playlistId: string,
    sectionName: string,
    direction: "up" | "down",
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
  onOpenMarkdownImport: () => void;
}

export function PlaylistView({
  activeView,
  playlist,
  albums,
  playlists,
  statsMap,
  dustyThresholdDays,
  sessionDurationMinutes,
  shuffleCyclePlayedCount = 0,
  shuffleCycleTotalCount = 0,
  viewMode,
  tagFilter,
  currentAlbumId,
  isPlaying,
  onChangeViewMode,
  onChangeSessionDuration,
  onResetShuffleCycle,
  onUpdatePlaylistMode,
  onEditPlaylist,
  onDeletePlaylist,
  onCleanOrphanedAlbums,
  onStartPlaylistRotation,
  onStartCustomRotation,
  onPlayAlbum,
  onQueueNext,
  onMarkAlbumPlayed,
  onEditAlbum,
  onLinkYouTubeUrl,
  onSetPlaylistAlbumTier,
  onSetPlaylistAlbumRole,
  onSetPlaylistAlbumSection,
  onSetPlaylistAlbumOrder,
  onMovePlaylistSection,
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
  onOpenMarkdownImport,
}: PlaylistViewProps) {
  const [dragState, setDragState] = useState<{
    scopeKey: string;
    albumId: string;
  } | null>(null);
  const [dragOverSectionKey, setDragOverSectionKey] = useState<string | null>(
    null,
  );
  const [showAddExisting, setShowAddExisting] = useState(false);
  const [onlyUnlinked, setOnlyUnlinked] = useState(false);
  const [playlistFiltersOpen, setPlaylistFiltersOpen] = useState(false);
  const [playlistAlbumFilter, setPlaylistAlbumFilter] =
    useState<PlaylistAlbumFilterCriteria>(EMPTY_PLAYLIST_ALBUM_FILTER);
  const [showRefLinks, setShowRefLinks] = useState(false);
  const [copiedMissing, setCopiedMissing] = useState(false);
  const [descExpanded, setDescExpanded] = useState(false);
  const [sortMenuOpen, setSortMenuOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [isMobileViewport, setIsMobileViewport] = useState(false);
  const [confirmClean, setConfirmClean] = useState(false);
  const [selectedSectionState, setSelectedSectionState] = useState<{
    playlistId: string | null;
    section: string | null;
  }>({ playlistId: null, section: null });
  const [showSectionDividers, setShowSectionDividers] = useState(true);
  const [selectedItemKey, setSelectedItemKey] = useState<string | null>(null);
  const mobileSheetRef = useRef<HTMLDivElement | null>(null);
  const sortMenuRef = useRef<HTMLDivElement | null>(null);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mq = window.matchMedia("(max-width: 639px)");
    const sync = () => setIsMobileViewport(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  useEffect(() => {
    if (!sortMenuOpen && !moreMenuOpen) return;
    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (
        sortMenuOpen &&
        sortMenuRef.current &&
        target &&
        !sortMenuRef.current.contains(target)
      ) {
        setSortMenuOpen(false);
      }
      if (
        moreMenuOpen &&
        moreMenuRef.current &&
        target &&
        !moreMenuRef.current.contains(target)
      ) {
        setMoreMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setSortMenuOpen(false);
        setMoreMenuOpen(false);
      }
    };
    window.addEventListener("pointerdown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [sortMenuOpen, moreMenuOpen]);
  const [dragSession, setDragSession] = useState<
    | {
        mode: "flat";
        playlistId: string;
        scopeKey: string;
        albumId: string;
        startIndex: number;
        orderedIds: string[];
        fullAlbumIds: string[];
      }
    | {
        mode: "grouped";
        playlistId: string;
        albumId: string;
        startSectionKey: string;
        startFlatIds: string[];
        groups: DragSectionGroup[];
      }
    | null
  >(null);

  const rowElementsRef = useRef<Map<string, HTMLDivElement>>(new Map());
  const sectionHeaderElementsRef = useRef<Map<string, HTMLDivElement>>(
    new Map(),
  );
  const dragSessionRef = useRef<typeof dragSession>(null);
  const suppressRowClickRef = useRef(false);
  const suppressTimerRef = useRef<number | null>(null);
  const onSetPlaylistAlbumOrderRef = useRef(onSetPlaylistAlbumOrder);
  const onMovePlaylistAlbumRef = useRef(onMovePlaylistAlbum);

  useEffect(() => {
    onSetPlaylistAlbumOrderRef.current = onSetPlaylistAlbumOrder;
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

      if (session.mode === "grouped") {
        const albumRects = new Map<string, RowBox>();
        const sectionRects = new Map<string, RowBox>();
        for (const group of session.groups) {
          const headerEl = sectionHeaderElementsRef.current.get(group.key);
          if (headerEl) {
            const r = headerEl.getBoundingClientRect();
            sectionRects.set(group.key, {
              top: r.top,
              bottom: r.bottom,
              height: r.height,
            });
          }
          for (const id of group.albumIds) {
            const el = rowElementsRef.current.get(id);
            if (el) {
              const r = el.getBoundingClientRect();
              albumRects.set(id, {
                top: r.top,
                bottom: r.bottom,
                height: r.height,
              });
            }
          }
        }

        const { groups: nextGroups, changed } = stepLiveCrossSectionReorder(
          session.groups,
          session.albumId,
          ev.clientY,
          albumRects,
          sectionRects,
        );
        if (!changed) return;

        const updated = { ...session, groups: nextGroups };
        dragSessionRef.current = updated;
        setDragSession(updated);
        return;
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

      if (session.mode === "grouped") {
        const finalSectionKey = findSectionForAlbum(
          session.groups,
          session.albumId,
        );
        const nextFullIds = session.groups.flatMap((g) => g.albumIds);
        const sectionChanged =
          finalSectionKey !== null &&
          finalSectionKey !== session.startSectionKey;
        const orderChanged =
          nextFullIds.length !== session.startFlatIds.length ||
          nextFullIds.some((id, i) => id !== session.startFlatIds[i]);
        if (!sectionChanged && !orderChanged) return;

        onSetPlaylistAlbumOrderRef.current?.(
          session.playlistId,
          nextFullIds,
          sectionChanged && finalSectionKey
            ? {
                albumId: session.albumId,
                section:
                  finalSectionKey === BACK_CATALOGUE_SECTION
                    ? null
                    : finalSectionKey,
              }
            : undefined,
        );
        return;
      }

      const finalIndex = session.orderedIds.indexOf(session.albumId);
      if (finalIndex === -1 || finalIndex === session.startIndex) return;

      if (onSetPlaylistAlbumOrderRef.current) {
        const subsetSet = new Set(session.orderedIds);
        let cursor = 0;
        const nextFullIds = session.fullAlbumIds.map((id) => {
          if (!subsetSet.has(id)) return id;
          const replacement = session.orderedIds[cursor];
          cursor += 1;
          return replacement ?? id;
        });
        onSetPlaylistAlbumOrderRef.current(session.playlistId, nextFullIds);
      } else {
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
    scopeKey: string,
    albumId: string,
    startIndex: number,
    scopeAlbumIds: string[],
    fullAlbumIds: string[],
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
      mode: "flat" as const,
      playlistId,
      scopeKey,
      albumId,
      startIndex,
      orderedIds: [...scopeAlbumIds],
      fullAlbumIds: [...fullAlbumIds],
    };
    dragSessionRef.current = initialSession;
    setDragSession(initialSession);
  }

  function startGroupedPointerDrag(
    e: React.PointerEvent<HTMLButtonElement>,
    playlistId: string,
    albumId: string,
    startSectionKey: string,
    initialGroups: DragSectionGroup[],
  ) {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    if (suppressTimerRef.current !== null) {
      window.clearTimeout(suppressTimerRef.current);
      suppressTimerRef.current = null;
    }
    suppressRowClickRef.current = true;
    const groupsWithBackCat = initialGroups.some(
      (g) => g.key === BACK_CATALOGUE_SECTION,
    )
      ? initialGroups.map((g) => ({ key: g.key, albumIds: [...g.albumIds] }))
      : [
          ...initialGroups.map((g) => ({
            key: g.key,
            albumIds: [...g.albumIds],
          })),
          { key: BACK_CATALOGUE_SECTION, albumIds: [] },
        ];
    const initialSession = {
      mode: "grouped" as const,
      playlistId,
      albumId,
      startSectionKey,
      startFlatIds: groupsWithBackCat.flatMap((g) => g.albumIds),
      groups: groupsWithBackCat,
    };
    dragSessionRef.current = initialSession;
    setDragSession(initialSession);
  }

  function handleSectionHeaderClick(sectionKey: string) {
    if (dragSessionRef.current || suppressRowClickRef.current) return;
    setPlaylistAlbumFilter((prev) => ({
      ...prev,
      sections: [],
    }));
    setSelectedSection(sectionKey);
  }

  const selectionScope =
    activeView === "playlist" && playlist ? `pl:${playlist.id}` : activeView;
  function toggleSelectedAlbum(albumId: string) {
    if (dragSessionRef.current || suppressRowClickRef.current) {
      return;
    }
    const key = `${selectionScope}::${albumId}`;
    const willOpen = selectedItemKey !== key;

    // Anchor scroll position on desktop List View so collapsing an upper row
    // never snaps the newly expanded row behind the sticky 48px header.
    const rowEl =
      !isMobileViewport && viewMode === "list" && willOpen
        ? rowElementsRef.current.get(albumId)
        : null;
    const prevTop = rowEl ? rowEl.getBoundingClientRect().top : null;

    setSelectedItemKey((prev) => (prev === key ? null : key));

    if (prevTop !== null) {
      window.requestAnimationFrame(() => {
        const nextEl = rowElementsRef.current.get(albumId);
        if (!nextEl) return;
        const nextTop = nextEl.getBoundingClientRect().top;
        const delta = nextTop - prevTop;
        if (Math.abs(delta) > 4) {
          window.scrollBy({ top: delta, behavior: "instant" as ScrollBehavior });
        }
        const finalTop = nextEl.getBoundingClientRect().top;
        if (finalTop < 56) {
          window.scrollBy({ top: finalTop - 60, behavior: "instant" as ScrollBehavior });
        }
      });
    }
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

  const playlistOrderedSections = useMemo(
    () =>
      activeView === "playlist" && playlist
        ? getOrderedPlaylistSections(playlist, albums)
        : [],
    [activeView, playlist, albums],
  );

  const playlistSectionFacets = useMemo(
    () =>
      activeView === "playlist" && playlist
        ? collectPlaylistSectionFacets(playlist, albums)
        : [],
    [activeView, playlist, albums],
  );

  const playlistGroupedAll = useMemo(
    () =>
      activeView === "playlist" && playlist
        ? groupPlaylistAlbumsBySection(playlist, playlistRawAlbums, {
            includeEmptySections: true,
            allPlaylistAlbums: albums,
          })
        : { groups: [], orderedSections: [], backCatalogueCount: 0 },
    [activeView, playlist, playlistRawAlbums, albums],
  );

  const activePlaylistId = activeView === "playlist" ? playlist?.id ?? null : null;
  const selectedSection =
    activePlaylistId && selectedSectionState.playlistId === activePlaylistId
      ? selectedSectionState.section
      : null;

  function setSelectedSection(
    section: string | null | ((prev: string | null) => string | null),
  ) {
    if (!activePlaylistId) return;
    setSelectedSectionState((prev) => {
      const current = prev.playlistId === activePlaylistId ? prev.section : null;
      const next = typeof section === "function" ? section(current) : section;
      return { playlistId: activePlaylistId, section: next };
    });
  }

  function reorderSubsetInFullPlaylist(
    fullIds: string[],
    scopeIds: string[],
    fromLocal: number,
    toLocal: number,
  ): string[] {
    if (toLocal < 0 || toLocal >= scopeIds.length || fromLocal === toLocal) {
      return fullIds;
    }
    const nextScope = [...scopeIds];
    const [moved] = nextScope.splice(fromLocal, 1);
    nextScope.splice(toLocal, 0, moved);
    const subsetSet = new Set(scopeIds);
    let cursor = 0;
    return fullIds.map((id) => {
      if (!subsetSet.has(id)) return id;
      const replacement = nextScope[cursor];
      cursor += 1;
      return replacement ?? id;
    });
  }

  const effectiveSelectedSection =
    activeView === "playlist" &&
    selectedSection &&
    (selectedSection === BACK_CATALOGUE_SECTION ||
      playlistOrderedSections.includes(selectedSection))
      ? selectedSection
      : null;

  const hasAnySectionsOrBackCatalogue =
    playlistOrderedSections.length > 0 ||
    playlistGroupedAll.backCatalogueCount > 0;

  // Filters inside a selected sub section apply strictly to that sub section's albums
  const sectionScopedAlbums = useMemo(() => {
    if (activeView !== "playlist" || !playlist) return [];
    if (!effectiveSelectedSection) return playlistRawAlbums;
    return filterPlaylistAlbums(
      playlist,
      playlistRawAlbums,
      { sections: [effectiveSelectedSection] },
      statsMap,
    );
  }, [activeView, playlist, playlistRawAlbums, effectiveSelectedSection, statsMap]);

  const playlistTagFacets = useMemo(
    () =>
      activeView === "playlist"
        ? collectTagFacets(sectionScopedAlbums, [])
        : [],
    [activeView, sectionScopedAlbums],
  );

  const playlistKinds = useMemo(() => {
    const present = new Set<AlbumKind>();
    for (const alb of sectionScopedAlbums) {
      present.add(alb.kind ?? "album");
    }
    return Array.from(present);
  }, [sectionScopedAlbums]);

  const playlistArcRoles = useMemo(() => {
    if (activeView !== "playlist" || !playlist?.albumRoles) return [];
    const present = new Set<PlaylistArcRole>();
    for (const alb of sectionScopedAlbums) {
      const r = playlist.albumRoles[alb.id];
      if (r) present.add(r);
    }
    return Array.from(present);
  }, [activeView, playlist, sectionScopedAlbums]);

  const playlistPaces = useMemo(() => {
    const present = new Set<TempoPace>();
    for (const alb of sectionScopedAlbums) {
      if (alb.pace) present.add(alb.pace);
    }
    return Array.from(present);
  }, [sectionScopedAlbums]);

  const activeSubFilterCount = countActivePlaylistAlbumFilters({
    ...playlistAlbumFilter,
    sections: effectiveSelectedSection ? [] : playlistAlbumFilter.sections,
  });
  const isSubFiltered = activeView === "playlist" && activeSubFilterCount > 0;
  const isPlaylistFiltered =
    activeView === "playlist" &&
    (effectiveSelectedSection !== null || activeSubFilterCount > 0);

  function resetPlaylistAlbumFilters() {
    setPlaylistAlbumFilter(EMPTY_PLAYLIST_ALBUM_FILTER);
  }

  function returnToFullPlaylist() {
    setSelectedSection(null);
    setPlaylistAlbumFilter(EMPTY_PLAYLIST_ALBUM_FILTER);
  }

  const displayedAlbums = useMemo(() => {
    if (activeView === "playlist" && playlist) {
      return filterPlaylistAlbums(
        playlist,
        sectionScopedAlbums,
        {
          ...playlistAlbumFilter,
          sections: effectiveSelectedSection
            ? [effectiveSelectedSection]
            : playlistAlbumFilter.sections,
        },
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
    sectionScopedAlbums,
    effectiveSelectedSection,
    playlistAlbumFilter,
    onlyUnlinked,
    albums,
    tagFilter,
    statsMap,
  ]);

  const showGroupedSections =
    activeView === "playlist" &&
    Boolean(playlist) &&
    effectiveSelectedSection === null &&
    showSectionDividers &&
    hasAnySectionsOrBackCatalogue;

  const displayedSectionGroups = useMemo(() => {
    if (!showGroupedSections || !playlist) return [];
    return groupPlaylistAlbumsBySection(playlist, displayedAlbums, {
      includeEmptySections:
        !isSubFiltered && playlistAlbumFilter.sections.length === 0,
      allPlaylistAlbums: albums,
    }).groups;
  }, [
    showGroupedSections,
    playlist,
    displayedAlbums,
    isSubFiltered,
    playlistAlbumFilter.sections.length,
    albums,
  ]);

  const displayedIds = useMemo(() => {
    const source = showGroupedSections
      ? displayedSectionGroups.flatMap((g) => g.albums.map((a) => a.id))
      : displayedAlbums.map((a) => a.id);
    return Array.from(new Set(source));
  }, [showGroupedSections, displayedSectionGroups, displayedAlbums]);

  const unlinkedInView = useMemo(() => {
    const source =
      activeView === "playlist" && playlist ? sectionScopedAlbums : albums;
    return source.filter((a) => !isAlbumPlayable(a));
  }, [activeView, playlist, sectionScopedAlbums, albums]);

  const unaddedAlbumsForPlaylist = useMemo(() => {
    if (!playlist) return [];
    const included = new Set(playlist.albumIds);
    return albums.filter((a) => !included.has(a.id));
  }, [playlist, albums]);

  const selectedAlbumForSheet = useMemo(() => {
    if (!isMobileViewport || !selectedItemKey) return null;
    const prefix = `${selectionScope}::`;
    if (!selectedItemKey.startsWith(prefix)) return null;
    const albumId = selectedItemKey.slice(prefix.length);
    return albumMap.get(albumId) ?? null;
  }, [isMobileViewport, selectedItemKey, selectionScope, albumMap]);

  useDialogFocusTrap(
    Boolean(selectedAlbumForSheet),
    mobileSheetRef,
    () => setSelectedItemKey(null),
  );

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
    const isRediscover = activeView === "dusty";
    return (
      <div className="max-w-xl mx-auto my-8 sm:my-14 bg-slate-900 border-2 border-slate-800 rounded p-6 sm:p-8 text-center font-mono space-y-5">
        <div className="flex justify-center text-teal-400/80">
          {isRediscover ? <Clock size={28} /> : <Disc3 size={28} />}
        </div>
        <div>
          <h1 className="text-xl font-black uppercase text-slate-100">
            {isRediscover
              ? "Nothing Ready to Rediscover Yet"
              : "Start Your Album Rotation"}
          </h1>
          <p className="text-xs text-slate-400 mt-2 leading-relaxed max-w-md mx-auto">
            {isRediscover
              ? `Once you add and listen to albums, anything untouched for ${dustyThresholdDays} days will surface here automatically. Adjust that window anytime in Settings.`
              : "Save YouTube and SoundCloud albums with optional Spotify, Apple Music, or Bandcamp links, organize them into mood playlists, and keep track of what to spin next — all stored privately on your device."}
          </p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-w-md mx-auto pt-2">
          <button
            type="button"
            onClick={onOpenQuickAdd}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded bg-teal-700 hover:bg-teal-600 text-white text-xs font-bold uppercase tracking-wider border border-teal-500"
          >
            <Plus size={14} />
            Add Album
          </button>
          <button
            type="button"
            onClick={onOpenNewPlaylist}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-bold uppercase tracking-wider border border-slate-700"
          >
            <Plus size={14} />
            Create Playlist
          </button>
          <button
            type="button"
            onClick={onOpenMarkdownImport}
            title="Import playlists (.md, .yaml, .yml, .json)"
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded bg-slate-950 hover:bg-slate-800 text-teal-300 text-xs font-bold uppercase tracking-wider border border-slate-700"
          >
            <FileText size={14} />
            Import
          </button>
        </div>
      </div>
    );
  }

  const playableCount = displayedIds.filter((id) => {
    const alb = albumMap.get(id);
    return alb ? isAlbumPlayable(alb) : false;
  }).length;
  const displayedSubsetIds =
    activeView === "playlist" ? displayedIds : undefined;
  const selectedSectionLabel =
    effectiveSelectedSection === BACK_CATALOGUE_SECTION
      ? BACK_CATALOGUE_LABEL
      : effectiveSelectedSection;
  const selectedSectionIdx =
    effectiveSelectedSection &&
    effectiveSelectedSection !== BACK_CATALOGUE_SECTION
      ? playlistOrderedSections.indexOf(effectiveSelectedSection)
      : -1;

  function moveItemInScope(
    scopeIds: string[],
    scopeKey: string,
    fromLocal: number,
    toLocal: number,
  ) {
    if (!playlist) return;
    if (toLocal < 0 || toLocal >= scopeIds.length || fromLocal === toLocal) {
      return;
    }
    if (onSetPlaylistAlbumOrder) {
      const nextFullIds = reorderSubsetInFullPlaylist(
        playlist.albumIds,
        scopeIds,
        fromLocal,
        toLocal,
      );
      onSetPlaylistAlbumOrder(playlist.id, nextFullIds);
    } else if (scopeKey === "flat") {
      const fromId = scopeIds[fromLocal];
      const toId = scopeIds[toLocal];
      const fromFull = playlist.albumIds.indexOf(fromId);
      const toFull = playlist.albumIds.indexOf(toId);
      if (fromFull !== -1 && toFull !== -1) {
        onMovePlaylistAlbum(playlist.id, fromFull, toFull);
      }
    }
  }

  function moveItemToScopeEdge(
    scopeIds: string[],
    scopeKey: string,
    albumId: string,
    edge: "top" | "bottom",
  ) {
    if (!playlist) return;
    const fromLocal = scopeIds.indexOf(albumId);
    if (fromLocal === -1) return;
    if (onSetPlaylistAlbumOrder) {
      const toLocal = edge === "top" ? 0 : scopeIds.length - 1;
      const nextFullIds = reorderSubsetInFullPlaylist(
        playlist.albumIds,
        scopeIds,
        fromLocal,
        toLocal,
      );
      onSetPlaylistAlbumOrder(playlist.id, nextFullIds);
    } else if (scopeKey === "flat") {
      onMovePlaylistAlbumEdge(playlist.id, albumId, edge);
    }
  }

  const allowFlatReorder =
    activeView === "playlist" &&
    !isSubFiltered &&
    playlistAlbumFilter.sections.length === 0;

  function dropAlbumIntoSection(
    draggedAlbumId: string,
    sourceSectionKey: string,
    targetSectionKey: string,
    targetAlbumId?: string,
  ) {
    if (!playlist || !allowFlatReorder || !onSetPlaylistAlbumOrder) return;
    if (targetAlbumId === draggedAlbumId) return;

    const workingGroups: DragSectionGroup[] = displayedSectionGroups.map(
      (g) => ({
        key: g.key,
        albumIds: g.albums.map((a) => a.id).filter((id) => id !== draggedAlbumId),
      }),
    );
    if (!workingGroups.some((g) => g.key === targetSectionKey)) {
      workingGroups.push({ key: targetSectionKey, albumIds: [] });
    }
    const targetGroup = workingGroups.find((g) => g.key === targetSectionKey);
    if (!targetGroup) return;

    if (targetAlbumId) {
      const insertAt = targetGroup.albumIds.indexOf(targetAlbumId);
      if (insertAt !== -1) {
        targetGroup.albumIds.splice(insertAt, 0, draggedAlbumId);
      } else {
        targetGroup.albumIds.push(draggedAlbumId);
      }
    } else {
      targetGroup.albumIds.push(draggedAlbumId);
    }

    const nextFullIds = workingGroups.flatMap((g) => g.albumIds);
    const sectionChanged = sourceSectionKey !== targetSectionKey;
    onSetPlaylistAlbumOrder(
      playlist.id,
      nextFullIds,
      sectionChanged
        ? {
            albumId: draggedAlbumId,
            section:
              targetSectionKey === BACK_CATALOGUE_SECTION
                ? null
                : targetSectionKey,
          }
        : undefined,
    );
  }

  const groupMetaByKey = new Map(
    displayedSectionGroups.map((g) => [
      g.key,
      { label: g.label, isBackCatalogue: g.isBackCatalogue },
    ]),
  );

  const isGroupedPointerDrag =
    Boolean(dragSession) &&
    dragSession?.mode === "grouped" &&
    Boolean(playlist) &&
    dragSession.playlistId === playlist?.id &&
    showGroupedSections &&
    allowFlatReorder;

  const sectionsToRender: Array<{
    key: string;
    label: string;
    isBackCatalogue: boolean;
    showHeader: boolean;
    items: AlbumRecord[];
    allowReorder: boolean;
  }> = showGroupedSections
    ? isGroupedPointerDrag && dragSession?.mode === "grouped"
      ? dragSession.groups.map((g) => {
          const meta = groupMetaByKey.get(g.key) ?? {
            label:
              g.key === BACK_CATALOGUE_SECTION ? BACK_CATALOGUE_LABEL : g.key,
            isBackCatalogue: g.key === BACK_CATALOGUE_SECTION,
          };
          return {
            key: g.key,
            label: meta.label,
            isBackCatalogue: meta.isBackCatalogue,
            showHeader: true,
            items: g.albumIds
              .map((id) => albumMap.get(id))
              .filter((a): a is AlbumRecord => Boolean(a)),
            allowReorder: allowFlatReorder,
          };
        })
      : displayedSectionGroups.map((group) => ({
          key: group.key,
          label: group.label,
          isBackCatalogue: group.isBackCatalogue,
          showHeader: true,
          items: group.albums,
          allowReorder: allowFlatReorder,
        }))
    : displayedAlbums.length > 0
      ? [
          {
            key: effectiveSelectedSection ?? "flat",
            label: "",
            isBackCatalogue: false,
            showHeader: false,
            items: displayedAlbums,
            allowReorder: allowFlatReorder,
          },
        ]
      : [];

  const currentScopeLabel =
    activeView === "playlist" && playlist
      ? effectiveSelectedSection !== null
        ? `${playlist.name} (${selectedSectionLabel})`
        : isSubFiltered || playlistAlbumFilter.sections.length > 0
          ? `Filtered ${playlist.name}`
          : playlist.name
      : activeView === "dusty"
        ? "Rediscover"
        : "All Albums";

  const playlistDescPreview =
    activeView === "playlist" && playlist?.description
      ? extractPlainTextPreview(playlist.description)
      : "";

  return (
    <div className="space-y-3.5 font-sans">
      {/* Header Card */}
      {activeView === "playlist" && playlist ? (
        <div className="bg-slate-900/95 border border-slate-800 rounded p-3.5 sm:p-4 space-y-2.5">
          {/* Compact Row 1: Title + Context + Primary Actions */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5">
            <div className="flex items-center gap-2 flex-wrap min-w-0">
              <h1 className="text-xl sm:text-2xl font-bold text-slate-100 tracking-tight">
                {playlist.name}
              </h1>
              <span className="px-2 py-0.5 rounded bg-slate-950 border border-slate-800 font-mono text-[11px] tabular-nums text-slate-400">
                {playlistRawAlbums.length}
              </span>
              {playlist.timeSlot && (
                <span className="hidden sm:inline-block px-2 py-0.5 rounded bg-slate-950 border border-slate-800 font-mono text-[11px] text-slate-300">
                  {TIME_SLOT_LABELS[playlist.timeSlot].split(" (")[0]}
                </span>
              )}
              {playlist.season && (
                <span className="hidden sm:inline-block px-2 py-0.5 rounded bg-slate-950 border border-slate-800 font-mono text-[11px] text-teal-300">
                  {SEASON_LABELS[playlist.season].split(" (")[0]}
                </span>
              )}
              <button
                type="button"
                onClick={() => onEditPlaylist(playlist)}
                className="p-1.5 rounded bg-slate-950 border border-slate-800 text-slate-400 hover:text-white"
                title="Edit playlist details"
                aria-label={`Edit ${playlist.name}`}
              >
                <Pencil size={13} />
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              <button
                type="button"
                disabled={playableCount === 0}
                onClick={() => {
                  onStartPlaylistRotation(
                    playlist.id,
                    undefined,
                    displayedSubsetIds,
                    currentScopeLabel,
                  );
                }}
                title={
                  sessionDurationMinutes && sessionDurationMinutes > 0
                    ? playlist.rotationMode === "shuffle"
                      ? `Shuffles a ${formatSessionDurationLabel(sessionDurationMinutes)} listening block from ${playableCount} playable album${playableCount === 1 ? "" : "s"}, then continues shuffling the remaining pool`
                      : `Orders a ${formatSessionDurationLabel(sessionDurationMinutes)} block with ${ROTATION_MODE_META[playlist.rotationMode].label} from ${playableCount} playable album${playableCount === 1 ? "" : "s"}, then auto-switches to shuffle`
                    : `Applies ${ROTATION_MODE_META[playlist.rotationMode].label} to all ${playableCount} playable album${playableCount === 1 ? "" : "s"} currently displayed`
                }
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded bg-teal-700 hover:bg-teal-600 disabled:opacity-40 text-white text-xs font-semibold border border-teal-400 shadow-sm"
              >
                <Play size={13} fill="currentColor" />
                {effectiveSelectedSection !== null
                  ? `Play Section (${playableCount})`
                  : isSubFiltered || playlistAlbumFilter.sections.length > 0
                    ? `Play Filtered (${playableCount})`
                    : playlist.cursorAlbumId
                      ? `Resume Rotation (${playableCount})`
                      : `Play Rotation (${playableCount})`}
              </button>

              <button
                type="button"
                disabled={playableCount === 0}
                onClick={() => {
                  const playableIds = displayedIds.filter((id) => {
                    const alb = albumMap.get(id);
                    return alb ? isAlbumPlayable(alb) : false;
                  });
                  const picked = pickRandomAlbumId(
                    playableIds,
                    statsMap,
                    currentAlbumId,
                  );
                  if (picked) {
                    onStartPlaylistRotation(
                      playlist.id,
                      picked,
                      displayedSubsetIds,
                      currentScopeLabel,
                    );
                  }
                }}
                title="Pick a random playable album in the current view (weighted away from recent plays)"
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-teal-300 text-xs font-semibold border border-slate-700"
              >
                <Shuffle size={13} />
                Random
              </button>

              {/* Overflow menu for secondary playlist actions */}
              <div ref={moreMenuRef} className="relative">
                <button
                  type="button"
                  onClick={() => setMoreMenuOpen((v) => !v)}
                  aria-expanded={moreMenuOpen}
                  aria-haspopup="menu"
                  aria-label="More playlist actions"
                  title="More playlist actions"
                  className="min-w-9 min-h-9 inline-flex items-center justify-center px-2 py-2 rounded bg-slate-950 hover:bg-slate-800 border border-slate-700 text-slate-300 hover:text-white"
                >
                  <MoreHorizontal size={15} />
                </button>
                {moreMenuOpen && (
                  <div
                    role="menu"
                    className="absolute right-0 mt-1.5 w-48 rounded-md bg-slate-950 border border-slate-700 shadow-2xl py-1 z-30 text-xs"
                  >
                    {unaddedAlbumsForPlaylist.length > 0 && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setShowAddExisting((v) => !v);
                          setMoreMenuOpen(false);
                        }}
                        className="w-full px-3 py-2 text-left flex items-center gap-2 text-slate-200 hover:bg-slate-800"
                      >
                        <Plus size={13} className="text-teal-400" />
                        Add Existing Album
                      </button>
                    )}
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMoreMenuOpen(false);
                        onEditPlaylist(playlist);
                      }}
                      className="w-full px-3 py-2 text-left flex items-center gap-2 text-slate-200 hover:bg-slate-800"
                    >
                      <Pencil size={13} className="text-slate-400" />
                      Edit Playlist &amp; YAML
                    </button>
                    {playlist.referenceLinks &&
                      playlist.referenceLinks.length > 0 && (
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setShowRefLinks((v) => !v);
                            setMoreMenuOpen(false);
                          }}
                          className="w-full px-3 py-2 text-left flex items-center gap-2 text-slate-200 hover:bg-slate-800"
                        >
                          <ExternalLink size={13} className="text-slate-400" />
                          Reference Links ({playlist.referenceLinks.length})
                        </button>
                      )}
                    {onDeletePlaylist && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setMoreMenuOpen(false);
                          onDeletePlaylist(playlist);
                        }}
                        className="w-full px-3 py-2 text-left flex items-center gap-2 text-rose-300 hover:bg-rose-950/60"
                      >
                        <Trash2 size={13} />
                        Delete Playlist
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Compact 1-Line Summary + On-Demand Vibe Notes & Tags Disclosure */}
          {(playlist.description || playlist.tags.length > 0) && (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2 min-w-0">
                <p className="text-xs text-slate-400 truncate min-w-0">
                  {playlistDescPreview ||
                    `${playlist.tags.slice(0, 4).map((t) => `#${t}`).join(" ")}`}
                </p>
                <button
                  type="button"
                  onClick={() => setDescExpanded((v) => !v)}
                  aria-expanded={descExpanded}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-950 hover:bg-slate-800 border border-slate-800 text-[11px] font-medium text-teal-300 shrink-0"
                >
                  <Info size={12} />
                  <span>{descExpanded ? "Hide Notes" : "Notes & Tags"}</span>
                </button>
              </div>

              {descExpanded && (
                <div className="pt-2 border-t border-slate-800/80 space-y-2.5">
                  {playlist.description && (
                    <MarkdownProse content={playlist.description} />
                  )}
                  {playlist.tags.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {playlist.tags.map((tag) => (
                        <span
                          key={tag}
                          className="px-2 py-0.5 rounded bg-slate-950 border border-slate-800 font-mono text-[11px] text-teal-400"
                        >
                          #{tag}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Single-Row Compact Listening Toolbar */}
          <div className="pt-2.5 border-t border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
              <div className="inline-flex items-center gap-1.5">
                <label
                  htmlFor="playlist-rotation-mode"
                  className="text-[11px] text-slate-400 font-medium"
                >
                  Mode
                </label>
                <select
                  id="playlist-rotation-mode"
                  name="playlistRotationMode"
                  value={playlist.rotationMode}
                  onChange={(e) =>
                    onUpdatePlaylistMode(
                      playlist.id,
                      e.target.value as RotationMode,
                    )
                  }
                  className="bg-slate-950 border border-slate-700 rounded px-2 py-1 text-xs text-slate-200 focus:outline-none focus:border-teal-500 max-w-44 sm:max-w-none"
                >
                  {(
                    Object.keys(ROTATION_MODE_META) as Array<RotationMode>
                  ).map((mode) => (
                    <option key={mode} value={mode}>
                      {ROTATION_MODE_META[mode].label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="inline-flex items-center gap-1.5">
                <label
                  htmlFor="playlist-session-duration"
                  className="text-[11px] text-slate-400 font-medium"
                >
                  Session
                </label>
                <select
                  id="playlist-session-duration"
                  name="playlistSessionDuration"
                  value={
                    sessionDurationMinutes === null
                      ? "full"
                      : String(sessionDurationMinutes)
                  }
                  onChange={(e) =>
                    onChangeSessionDuration(
                      e.target.value === "full" ? null : Number(e.target.value),
                    )
                  }
                  title="Target length for the ordered listening block. When it ends, an alert appears at the top and playback switches to shuffle from this view."
                  className="bg-slate-950 border border-slate-700 rounded px-2 py-1 font-mono text-xs text-slate-200 focus:outline-none focus:border-teal-500"
                >
                  {SESSION_DURATION_OPTIONS.map((opt) => (
                    <option
                      key={opt.label}
                      value={opt.minutes === null ? "full" : String(opt.minutes)}
                    >
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              {playlist.rotationMode === "shuffle" &&
                shuffleCyclePlayedCount > 0 &&
                onResetShuffleCycle && (
                  <button
                    type="button"
                    onClick={() => onResetShuffleCycle(playlist.id)}
                    title="Albums already played in the current full-cycle shuffle (persisted across reloads). Click to reset cycle."
                    className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-950 hover:bg-slate-800 border border-slate-700 font-mono text-[11px] text-teal-300"
                  >
                    <RotateCcw size={11} />
                    Cycle {shuffleCyclePlayedCount}
                    {shuffleCycleTotalCount > 0
                      ? `/${shuffleCycleTotalCount}`
                      : ""}
                  </button>
                )}

              <button
                type="button"
                onClick={() => setPlaylistFiltersOpen((v) => !v)}
                aria-expanded={playlistFiltersOpen}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded border text-xs font-medium transition-colors ${
                  playlistFiltersOpen || isSubFiltered
                    ? "bg-slate-800 border-teal-500/60 text-teal-300"
                    : "bg-slate-950 border-slate-700 text-slate-300 hover:text-white"
                }`}
              >
                <SlidersHorizontal size={12} />
                Filter{isSubFiltered ? ` (${activeSubFilterCount})` : ""}
              </button>

              {/* Sort & Save Popover (replaces 7 permanently-exposed mutation buttons & works on all widths) */}
              <div ref={sortMenuRef} className="relative">
                <button
                  type="button"
                  onClick={() => setSortMenuOpen((v) => !v)}
                  aria-expanded={sortMenuOpen}
                  aria-haspopup="menu"
                  title="Permanently reorder and save album order in this playlist"
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-950 hover:bg-slate-800 border border-slate-700 text-xs font-medium text-slate-300 hover:text-white"
                >
                  <ArrowUpDown size={12} />
                  <span>Sort &amp; Save</span>
                  <ChevronDown size={12} className="text-slate-500" />
                </button>
                {sortMenuOpen && (
                  <div
                    role="menu"
                    className="absolute left-0 mt-1.5 w-52 rounded-md bg-slate-950 border border-slate-700 shadow-2xl py-1 z-30 text-xs"
                  >
                    <div className="px-3 py-1.5 text-[11px] text-slate-500 border-b border-slate-800">
                      Saves new order to playlist
                    </div>
                    {(
                      [
                        ["energy-arc", "Energy Arc (Warm-Up → Peak)", true],
                        ["sonic-drift", "Sonic & Lineage Drift", true],
                        ["chronological", "Chronological (Year)", false],
                        ["dusty", "Longest Unplayed First", false],
                        ["least-played", "Least Played First", false],
                        ["alpha", "Alphabetical (A–Z)", false],
                        ["shuffle", "Random Shuffle Order", false],
                      ] as const
                    ).map(([strat, label, accent]) => (
                      <button
                        key={strat}
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          onReorderPlaylist(playlist.id, strat);
                          setSortMenuOpen(false);
                        }}
                        className={`w-full px-3 py-2 text-left hover:bg-slate-800 transition-colors ${
                          accent ? "text-teal-300" : "text-slate-200"
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                )}
              </div>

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
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded border text-xs font-medium ${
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
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-950 hover:bg-slate-800 border border-slate-700 text-xs text-slate-300"
                  title="Copy unlinked artist/album list for AI or IDE"
                >
                  {copiedMissing ? <Check size={12} /> : <Copy size={12} />}
                  {copiedMissing ? "Copied" : "Copy Missing"}
                </button>
              )}
            </div>

            <div className="flex items-center gap-1 bg-slate-950 p-0.5 rounded border border-slate-800 shrink-0">
              <button
                type="button"
                onClick={() => onChangeViewMode("grid")}
                aria-label="Grid view"
                aria-pressed={viewMode === "grid"}
                className={`p-1.5 rounded ${
                  viewMode === "grid"
                    ? "bg-slate-800 text-teal-400"
                    : "text-slate-400 hover:text-white"
                }`}
                title="Grid view"
              >
                <LayoutGrid size={14} />
              </button>
              <button
                type="button"
                onClick={() => onChangeViewMode("list")}
                aria-label="List view"
                aria-pressed={viewMode === "list"}
                className={`p-1.5 rounded ${
                  viewMode === "list"
                    ? "bg-slate-800 text-teal-400"
                    : "text-slate-400 hover:text-white"
                }`}
                title="Ordered list view"
              >
                <List size={14} />
              </button>
            </div>
          </div>

          {playlistFiltersOpen && (
            <div className="p-3.5 rounded bg-slate-950/90 border border-slate-800 space-y-3 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex-1 min-w-52">
                  <label
                    htmlFor="playlist-album-filter-search"
                    className="sr-only"
                  >
                    Filter albums in playlist
                  </label>
                  <Search
                    size={13}
                    className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500 pointer-events-none"
                  />
                  <input
                    id="playlist-album-filter-search"
                    name="playlistAlbumFilterSearch"
                    type="text"
                    value={playlistAlbumFilter.searchText}
                    onChange={(e) =>
                      setPlaylistAlbumFilter((prev) => ({
                        ...prev,
                        searchText: e.target.value,
                      }))
                    }
                    placeholder="Filter albums, artists, or notes..."
                    className="w-full bg-slate-900 border border-slate-800 focus:border-teal-500 rounded pl-8 pr-7 py-1.5 text-xs text-slate-100 placeholder-slate-500 focus:outline-none"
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
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                    >
                      <X size={13} />
                    </button>
                  )}
                </div>

                {isSubFiltered && (
                  <button
                    type="button"
                    onClick={resetPlaylistAlbumFilters}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-teal-500/70 bg-teal-950/70 text-teal-200 text-xs font-semibold hover:bg-teal-900/70"
                  >
                    <RotateCcw size={12} />
                    Clear Filters
                  </button>
                )}
              </div>

              {effectiveSelectedSection !== null && (
                <div className="px-3 py-1.5 rounded bg-slate-900 border border-teal-500/40 flex flex-wrap items-center justify-between gap-2 text-xs text-teal-200">
                  <span>
                    Filtering inside{" "}
                    <strong>
                      {effectiveSelectedSection === BACK_CATALOGUE_SECTION
                        ? BACK_CATALOGUE_LABEL
                        : `§ ${selectedSectionLabel}`}
                    </strong>{" "}
                    ({sectionScopedAlbums.length} album
                    {sectionScopedAlbums.length === 1 ? "" : "s"}).
                  </span>
                  <button
                    type="button"
                    onClick={() => setSelectedSection(null)}
                    className="font-semibold text-teal-300 hover:text-white underline underline-offset-2"
                  >
                    All Sections
                  </button>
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
                    Hide Played Within
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {([null, 7, 30, 60] as const).map((days) => {
                      const active =
                        (playlistAlbumFilter.hidePlayedWithinDays ?? null) ===
                        days;
                      return (
                        <button
                          key={days ?? "off"}
                          type="button"
                          onClick={() =>
                            setPlaylistAlbumFilter((prev) => ({
                              ...prev,
                              hidePlayedWithinDays: days,
                            }))
                          }
                          className={`px-2 py-0.5 rounded border text-[11px] transition-colors ${
                            active
                              ? "bg-teal-950 border-teal-500 text-teal-200 font-bold"
                              : "bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200"
                          }`}
                        >
                          {days === null ? "Off" : `${days}d`}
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

          {(isSubFiltered ||
            (effectiveSelectedSection === null &&
              playlistAlbumFilter.sections.length > 0)) && (
            <div className="px-3.5 py-2 rounded bg-teal-950/35 border border-teal-700/50 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-teal-200">
                Rotation filtered to <strong>{displayedIds.length}</strong> of{" "}
                {effectiveSelectedSection !== null
                  ? sectionScopedAlbums.length
                  : playlistRawAlbums.length}{" "}
                albums
                {effectiveSelectedSection !== null && (
                  <>
                    {" "}
                    in{" "}
                    <strong>
                      {effectiveSelectedSection === BACK_CATALOGUE_SECTION
                        ? BACK_CATALOGUE_LABEL
                        : `§ ${selectedSectionLabel}`}
                    </strong>
                  </>
                )}{" "}
                ({playableCount} playable)
              </span>
              <div className="flex items-center gap-3">
                {effectiveSelectedSection !== null && (
                  <button
                    type="button"
                    onClick={resetPlaylistAlbumFilters}
                    className="inline-flex items-center gap-1 font-bold uppercase text-teal-300 hover:text-white underline underline-offset-2"
                  >
                    Clear Filters
                  </button>
                )}
                <button
                  type="button"
                  onClick={returnToFullPlaylist}
                  className="inline-flex items-center gap-1 font-bold uppercase text-teal-300 hover:text-white underline underline-offset-2"
                >
                  <RotateCcw size={11} />
                  Show Full Playlist
                </button>
              </div>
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
                onClick={() => {
                  const playableIds = displayedAlbums
                    .filter(isAlbumPlayable)
                    .map((a) => a.id);
                  const picked = pickRandomAlbumId(
                    playableIds,
                    statsMap,
                    currentAlbumId,
                  );
                  if (picked) {
                    onPlayAlbum(picked, null, playableIds);
                  }
                }}
                title="Pick a random playable album in this view (weighted away from recent plays)"
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-teal-300 text-xs font-bold uppercase tracking-wider border border-slate-700"
              >
                <Shuffle size={13} />
                Random
              </button>

              <div className="flex items-center gap-1.5">
                <label
                  htmlFor="library-session-duration"
                  className="text-[11px] text-slate-400 font-medium"
                >
                  Session
                </label>
                <select
                  id="library-session-duration"
                  name="librarySessionDuration"
                  value={sessionDurationMinutes === null ? "full" : String(sessionDurationMinutes)}
                  onChange={(e) =>
                    onChangeSessionDuration(
                      e.target.value === "full" ? null : Number(e.target.value),
                    )
                  }
                  title="Target length for the ordered listening block. When it ends, an alert appears at the top and playback switches to shuffle from this view."
                  className="bg-slate-950 border border-slate-700 rounded px-2 py-1.5 font-mono text-xs text-slate-200 focus:outline-none focus:border-teal-500"
                >
                  {SESSION_DURATION_OPTIONS.map((opt) => (
                    <option
                      key={opt.label}
                      value={opt.minutes === null ? "full" : String(opt.minutes)}
                    >
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="button"
                disabled={playableCount === 0}
                onClick={() =>
                  onStartCustomRotation(
                    displayedAlbums.map((a) => a.id),
                    activeView === "dusty" ? "dusty-first" : "shuffle",
                    activeView === "dusty" ? "Rediscover" : "All Albums",
                  )
                }
                title={
                  sessionDurationMinutes && sessionDurationMinutes > 0
                    ? `Orders a ${formatSessionDurationLabel(sessionDurationMinutes)} block from ${playableCount} playable album${playableCount === 1 ? "" : "s"}, then auto-switches to shuffle`
                    : `Rotates all ${playableCount} playable album${playableCount === 1 ? "" : "s"} currently shown`
                }
                className="inline-flex items-center gap-2 px-4 py-2 rounded bg-teal-700 hover:bg-teal-600 disabled:opacity-40 text-white text-xs font-semibold border border-teal-400"
              >
                <Play size={14} fill="currentColor" />
                Rotate Playable ({playableCount})
              </button>

              <div className="flex items-center gap-1 bg-slate-950 p-0.5 rounded border border-slate-800">
                <button
                  type="button"
                  onClick={() => onChangeViewMode("grid")}
                  aria-label="Grid view"
                  aria-pressed={viewMode === "grid"}
                  title="Grid view"
                  className={`p-1.5 rounded ${
                    viewMode === "grid"
                      ? "bg-slate-800 text-teal-400"
                      : "text-slate-400 hover:text-white"
                  }`}
                >
                  <LayoutGrid size={14} />
                </button>
                <button
                  type="button"
                  onClick={() => onChangeViewMode("list")}
                  aria-label="List view"
                  aria-pressed={viewMode === "list"}
                  title="Ordered list view"
                  className={`p-1.5 rounded ${
                    viewMode === "list"
                      ? "bg-slate-800 text-teal-400"
                      : "text-slate-400 hover:text-white"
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

      {/* Single-Row Horizontal Scrollable Sub Section Strip */}
      {activeView === "playlist" &&
        playlist &&
        hasAnySectionsOrBackCatalogue && (
          <div className="space-y-2">
            <div className="bg-slate-900/90 border border-slate-800 rounded px-2.5 py-1.5 flex items-center justify-between gap-2 text-xs">
              <div
                aria-label="Playlist subsections"
                className="flex items-center gap-1.5 overflow-x-auto no-scrollbar whitespace-nowrap min-w-0 flex-1 py-0.5"
              >
                <button
                  type="button"
                  onClick={() => {
                    setSelectedSection(null);
                    setPlaylistAlbumFilter((prev) => ({
                      ...prev,
                      sections: [],
                    }));
                  }}
                  className={`px-2.5 py-1 rounded border text-xs font-semibold shrink-0 transition-colors ${
                    effectiveSelectedSection === null
                      ? "bg-teal-950 border-teal-500 text-teal-200"
                      : "bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-600 hover:text-white"
                  }`}
                >
                  All ({playlistRawAlbums.length})
                </button>

                {playlistSectionFacets.map((sec) => {
                  const active = effectiveSelectedSection === sec.section;
                  return (
                    <button
                      key={sec.section}
                      type="button"
                      onClick={() => {
                        setPlaylistAlbumFilter((prev) => ({
                          ...prev,
                          sections: [],
                        }));
                        setSelectedSection(active ? null : sec.section);
                      }}
                      className={`px-2.5 py-1 rounded border text-xs shrink-0 transition-colors ${
                        active
                          ? "bg-teal-950 border-teal-500 text-teal-200 font-semibold"
                          : "bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-600 hover:text-white"
                      }`}
                    >
                      {sec.section}{" "}
                      <span className="font-mono text-[11px] opacity-75">
                        ({sec.count})
                      </span>
                    </button>
                  );
                })}

                {(playlistGroupedAll.backCatalogueCount > 0 ||
                  effectiveSelectedSection === BACK_CATALOGUE_SECTION) && (
                  <button
                    type="button"
                    onClick={() => {
                      setPlaylistAlbumFilter((prev) => ({
                        ...prev,
                        sections: [],
                      }));
                      setSelectedSection(
                        effectiveSelectedSection === BACK_CATALOGUE_SECTION
                          ? null
                          : BACK_CATALOGUE_SECTION,
                      );
                    }}
                    className={`px-2.5 py-1 rounded border text-xs shrink-0 transition-colors ${
                      effectiveSelectedSection === BACK_CATALOGUE_SECTION
                        ? "bg-amber-950/80 border-amber-500 text-amber-200 font-semibold"
                        : "bg-slate-950 border-slate-800 text-slate-400 hover:border-amber-500/50 hover:text-amber-200"
                    }`}
                  >
                    {BACK_CATALOGUE_LABEL}{" "}
                    <span className="font-mono text-[11px] opacity-75">
                      ({playlistGroupedAll.backCatalogueCount})
                    </span>
                  </button>
                )}
              </div>

              {effectiveSelectedSection === null && (
                <button
                  type="button"
                  onClick={() => setShowSectionDividers((v) => !v)}
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded border text-[11px] font-medium shrink-0 transition-colors ${
                    !showSectionDividers
                      ? "bg-slate-800 border-teal-500/60 text-teal-300"
                      : "bg-slate-950 border-slate-800 text-slate-400 hover:text-white"
                  }`}
                  title={
                    showSectionDividers
                      ? "Show the full playlist as one flat list without sub section dividers"
                      : "Show sub section dividers and Back Catalogue"
                  }
                >
                  <Layers size={12} />
                  <span className="hidden sm:inline">
                    {showSectionDividers ? "Dividers" : "Flat"}
                  </span>
                </button>
              )}
            </div>

            {effectiveSelectedSection !== null && (
              <div className="bg-slate-900 border border-teal-700/50 rounded px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-baseline gap-2 min-w-0">
                  <span
                    className={`text-sm font-bold truncate ${
                      effectiveSelectedSection === BACK_CATALOGUE_SECTION
                        ? "text-amber-200"
                        : "text-teal-200"
                    }`}
                  >
                    {effectiveSelectedSection === BACK_CATALOGUE_SECTION
                      ? BACK_CATALOGUE_LABEL
                      : selectedSectionLabel}
                  </span>
                  <span className="font-mono text-[11px] text-slate-400">
                    {isSubFiltered
                      ? `${displayedIds.length}/${sectionScopedAlbums.length}`
                      : `${sectionScopedAlbums.length} album${sectionScopedAlbums.length === 1 ? "" : "s"}`}{" "}
                    · {playableCount} playable
                  </span>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={playableCount === 0}
                    onClick={() =>
                      onStartPlaylistRotation(
                        playlist.id,
                        undefined,
                        displayedSubsetIds,
                        `${playlist.name} (${selectedSectionLabel})`,
                      )
                    }
                    title={`Play ${playableCount} playable album${playableCount === 1 ? "" : "s"} in ${selectedSectionLabel} (${ROTATION_MODE_META[playlist.rotationMode].label})`}
                    aria-label={`Play ${selectedSectionLabel}`}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-teal-700 hover:bg-teal-600 border border-teal-400 text-xs font-semibold text-white disabled:opacity-35 disabled:cursor-not-allowed"
                  >
                    <Play size={11} fill="currentColor" />
                    Play
                  </button>
                  {selectedSectionIdx >= 0 && onMovePlaylistSection ? (
                    <>
                      <button
                        type="button"
                        disabled={selectedSectionIdx === 0}
                        onClick={() =>
                          onMovePlaylistSection(
                            playlist.id,
                            effectiveSelectedSection,
                            "up",
                          )
                        }
                        title="Move sub section up"
                        aria-label={`Move ${selectedSectionLabel} up`}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-950 hover:bg-slate-800 border border-slate-700 text-xs text-slate-200 disabled:opacity-35 disabled:cursor-not-allowed"
                      >
                        <ArrowUp size={12} />
                        Up
                      </button>
                      <button
                        type="button"
                        disabled={
                          selectedSectionIdx ===
                          playlistOrderedSections.length - 1
                        }
                        onClick={() =>
                          onMovePlaylistSection(
                            playlist.id,
                            effectiveSelectedSection,
                            "down",
                          )
                        }
                        title="Move sub section down"
                        aria-label={`Move ${selectedSectionLabel} down`}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-950 hover:bg-slate-800 border border-slate-700 text-xs text-slate-200 disabled:opacity-35 disabled:cursor-not-allowed"
                      >
                        <ArrowDown size={12} />
                        Down
                      </button>
                    </>
                  ) : (
                    <span className="px-2 py-0.5 rounded bg-slate-950 border border-slate-800 font-mono text-[11px] text-slate-500">
                      Always Last
                    </span>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

      {/* Albums Grid / Ordered List */}
      {sectionsToRender.length === 0 ? (
        <div className="bg-slate-900/60 border border-dashed border-slate-800 rounded p-8 text-center text-xs text-slate-400 space-y-3">
          <p>
            {isSubFiltered
              ? effectiveSelectedSection !== null
                ? `No albums in ${selectedSectionLabel} match the active filters.`
                : "No albums in this playlist match the active filters."
              : effectiveSelectedSection !== null
                ? `No albums in ${selectedSectionLabel} yet.`
                : onlyUnlinked
                  ? "Every album in this view already has a YouTube link."
                  : activeView === "playlist"
                    ? "This playlist has no albums yet. Add albums or pick from your catalog."
                    : "No albums match the current filters."}
          </p>
          {isSubFiltered ? (
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={resetPlaylistAlbumFilters}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded bg-teal-700 hover:bg-teal-600 text-white text-xs font-bold uppercase"
              >
                <RotateCcw size={13} />
                Clear Filters
              </button>
              <button
                type="button"
                onClick={returnToFullPlaylist}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold uppercase border border-slate-700"
              >
                Show Full Playlist ({playlistRawAlbums.length})
              </button>
            </div>
          ) : effectiveSelectedSection !== null ? (
            <button
              type="button"
              onClick={() => setSelectedSection(null)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded bg-teal-700 hover:bg-teal-600 text-white text-xs font-semibold"
            >
              <RotateCcw size={13} />
              Show Full Playlist ({playlistRawAlbums.length})
            </button>
          ) : isPlaylistFiltered ? (
            <button
              type="button"
              onClick={returnToFullPlaylist}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded bg-teal-700 hover:bg-teal-600 text-white text-xs font-bold uppercase"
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
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded bg-teal-700 hover:bg-teal-600 text-white text-xs font-bold uppercase"
              >
                <Plus size={13} />
                Add YouTube Album
              </button>
            )
          )}
        </div>
      ) : (
        <div className={showGroupedSections ? "space-y-5" : ""}>
          {sectionsToRender.map((section) => {
            const namedIdx = section.isBackCatalogue
              ? -1
              : playlistOrderedSections.indexOf(section.key);
            const isActiveFlatScopeDrag =
              Boolean(dragSession) &&
              dragSession?.mode === "flat" &&
              Boolean(playlist) &&
              activeView === "playlist" &&
              dragSession.playlistId === playlist?.id &&
              dragSession.scopeKey === section.key &&
              section.allowReorder;
            const orderedItems =
              isActiveFlatScopeDrag && dragSession?.mode === "flat"
                ? dragSession.orderedIds
                    .map((id) => albumMap.get(id))
                    .filter((a): a is AlbumRecord => Boolean(a))
                : section.items;
            const scopeIds = orderedItems.map((a) => a.id);
            const isPointerTargetSection =
              isGroupedPointerDrag &&
              dragSession?.mode === "grouped" &&
              orderedItems.some((a) => a.id === dragSession.albumId);
            const isHtmlDropTargetSection =
              dragState !== null &&
              showGroupedSections &&
              dragOverSectionKey === section.key;

            return (
              <section
                key={section.key}
                className={section.showHeader ? "space-y-2" : ""}
              >
                {section.showHeader && (
                  <div
                    ref={(el) => {
                      if (el) {
                        sectionHeaderElementsRef.current.set(section.key, el);
                      } else {
                        sectionHeaderElementsRef.current.delete(section.key);
                      }
                    }}
                    onDragOver={(e) => {
                      if (showGroupedSections && section.allowReorder && dragState) {
                        e.preventDefault();
                        if (dragOverSectionKey !== section.key) {
                          setDragOverSectionKey(section.key);
                        }
                      }
                    }}
                    onDragLeave={() => {
                      if (dragOverSectionKey === section.key) {
                        setDragOverSectionKey(null);
                      }
                    }}
                    onDrop={() => {
                      if (
                        showGroupedSections &&
                        section.allowReorder &&
                        dragState
                      ) {
                        dropAlbumIntoSection(
                          dragState.albumId,
                          dragState.scopeKey,
                          section.key,
                        );
                      }
                      setDragState(null);
                      setDragOverSectionKey(null);
                    }}
                    className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded border transition-colors ${
                      section.isBackCatalogue
                        ? isPointerTargetSection || isHtmlDropTargetSection
                          ? "bg-amber-950/40 border-amber-400 ring-1 ring-amber-500/50"
                          : "bg-amber-950/20 border-amber-800/40"
                        : isPointerTargetSection || isHtmlDropTargetSection
                          ? "bg-teal-950/35 border-teal-400 ring-1 ring-teal-500/50"
                          : "bg-slate-900/80 border-slate-800"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => handleSectionHeaderClick(section.key)}
                      title={`Show only ${section.label} in the playlist`}
                      className="flex items-center gap-2 text-left min-w-0 group"
                    >
                      <span
                        className={`text-xs font-black uppercase tracking-wider truncate group-hover:underline underline-offset-2 ${
                          section.isBackCatalogue
                            ? "text-amber-200"
                            : "text-teal-300"
                        }`}
                      >
                        {section.isBackCatalogue
                          ? section.label
                          : `§ ${section.label}`}
                      </span>
                      <span className="px-1.5 py-0.5 rounded bg-slate-950 border border-slate-800 text-[10px] text-slate-400 shrink-0">
                        {section.items.length}
                      </span>
                    </button>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {playlist && (
                        <button
                          type="button"
                          disabled={
                            !section.items.some((a) => isAlbumPlayable(a))
                          }
                          onClick={() =>
                            onStartPlaylistRotation(
                              playlist.id,
                              undefined,
                              scopeIds,
                              `${playlist.name} (${section.label})`,
                            )
                          }
                          title={`Play ${section.items.filter((a) => isAlbumPlayable(a)).length} playable album${section.items.filter((a) => isAlbumPlayable(a)).length === 1 ? "" : "s"} in ${section.label} (${ROTATION_MODE_META[playlist.rotationMode].label})`}
                          aria-label={`Play ${section.label}`}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-teal-700 hover:bg-teal-600 border border-teal-400 text-[10px] font-bold uppercase text-white disabled:opacity-30 disabled:cursor-not-allowed"
                        >
                          <Play size={10} fill="currentColor" />
                          Play
                        </button>
                      )}
                      {!section.isBackCatalogue &&
                      playlist &&
                      onMovePlaylistSection ? (
                        <>
                          <button
                            type="button"
                            disabled={namedIdx <= 0}
                            onClick={() =>
                              onMovePlaylistSection(
                                playlist.id,
                                section.key,
                                "up",
                              )
                            }
                            title="Move sub section up"
                            aria-label={`Move ${section.label} up`}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-950 hover:bg-slate-800 border border-slate-700 text-[10px] text-slate-300 disabled:opacity-30 disabled:cursor-not-allowed"
                          >
                            <ArrowUp size={11} />
                            Up
                          </button>
                          <button
                            type="button"
                            disabled={
                              namedIdx === -1 ||
                              namedIdx >= playlistOrderedSections.length - 1
                            }
                            onClick={() =>
                              onMovePlaylistSection(
                                playlist.id,
                                section.key,
                                "down",
                              )
                            }
                            title="Move sub section down"
                            aria-label={`Move ${section.label} down`}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-950 hover:bg-slate-800 border border-slate-700 text-[10px] text-slate-300 disabled:opacity-30 disabled:cursor-not-allowed"
                          >
                            <ArrowDown size={11} />
                            Down
                          </button>
                        </>
                      ) : (
                        <span className="px-2 py-0.5 rounded bg-slate-950 border border-slate-800 text-[10px] uppercase tracking-wider text-slate-500">
                          Always Last
                        </span>
                      )}
                    </div>
                  </div>
                )}

                {orderedItems.length === 0 ? (
                  <div
                    onDragOver={(e) => {
                      if (showGroupedSections && section.allowReorder && dragState) {
                        e.preventDefault();
                        if (dragOverSectionKey !== section.key) {
                          setDragOverSectionKey(section.key);
                        }
                      }
                    }}
                    onDrop={() => {
                      if (
                        showGroupedSections &&
                        section.allowReorder &&
                        dragState
                      ) {
                        dropAlbumIntoSection(
                          dragState.albumId,
                          dragState.scopeKey,
                          section.key,
                        );
                      }
                      setDragState(null);
                      setDragOverSectionKey(null);
                    }}
                    className={`px-3 py-3 rounded border border-dashed text-[11px] transition-colors ${
                      isHtmlDropTargetSection
                        ? section.isBackCatalogue
                          ? "border-amber-400 bg-amber-950/25 text-amber-200"
                          : "border-teal-400 bg-teal-950/25 text-teal-200"
                        : "border-slate-800 text-slate-500"
                    }`}
                  >
                    {isGroupedPointerDrag
                      ? `Drop here to move into ${section.label}.`
                      : section.isBackCatalogue
                        ? "Drop an album here to move it into Back Catalogue."
                        : "No albums in this sub section yet. Drag an album here or assign it from an expanded row."}
                  </div>
                ) : (
                  <div
                    className={
                      viewMode === "list"
                        ? "space-y-1"
                        : "grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5 gap-3 sm:gap-4 items-start"
                    }
                  >
                    {orderedItems.map((album, idx) => {
                      const currentTier =
                        playlist?.albumTiers?.[album.id] ?? "medium";
                      const itemKey = `${selectionScope}::${album.id}`;
                      const isDraggingRow =
                        viewMode === "list" &&
                        dragSession?.playlistId === playlist?.id &&
                        dragSession?.albumId === album.id;
                      return (
                        <AlbumCard
                          key={album.id}
                          album={album}
                          stats={statsMap.get(album.id)}
                          viewMode={viewMode}
                          isCurrent={currentAlbumId === album.id}
                          isPlaying={isPlaying && currentAlbumId === album.id}
                          isSelected={selectedItemKey === itemKey}
                          inlineExpand={!isMobileViewport}
                          isDragging={isDraggingRow}
                          onToggleSelect={() => toggleSelectedAlbum(album.id)}
                          rowRef={
                            viewMode === "list"
                              ? (el) => {
                                  if (el) {
                                    rowElementsRef.current.set(album.id, el);
                                  } else {
                                    rowElementsRef.current.delete(album.id);
                                  }
                                }
                              : undefined
                          }
                          onDragHandlePointerDown={
                            viewMode === "list" &&
                            section.allowReorder &&
                            playlist
                              ? (e) => {
                                  if (showGroupedSections) {
                                    startGroupedPointerDrag(
                                      e,
                                      playlist.id,
                                      album.id,
                                      section.key,
                                      displayedSectionGroups.map((g) => ({
                                        key: g.key,
                                        albumIds: g.albums.map((a) => a.id),
                                      })),
                                    );
                                  } else {
                                    startPointerDrag(
                                      e,
                                      playlist.id,
                                      section.key,
                                      album.id,
                                      idx,
                                      scopeIds,
                                      playlist.albumIds,
                                    );
                                  }
                                }
                              : undefined
                          }
                          orderIndex={section.allowReorder ? idx : undefined}
                          totalInPlaylist={
                            section.allowReorder ? scopeIds.length : undefined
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
                          availableSections={
                            activeView === "playlist" && playlist
                              ? playlistOrderedSections
                              : undefined
                          }
                          primarySection={
                            activeView === "playlist" && playlist
                              ? getAlbumPrimarySection(
                                  album.id,
                                  playlist,
                                  playlistOrderedSections,
                                )
                              : undefined
                          }
                          onChangeSection={
                            activeView === "playlist" &&
                            playlist &&
                            onSetPlaylistAlbumSection
                              ? (sec) =>
                                  onSetPlaylistAlbumSection(
                                    playlist.id,
                                    album.id,
                                    sec,
                                  )
                              : undefined
                          }
                          showTierControl={
                            activeView === "playlist" &&
                            Boolean(playlist) &&
                            (viewMode === "list" ||
                              playlist?.rotationMode === "weighted-ab")
                          }
                          onPlay={() =>
                            onPlayAlbum(
                              album.id,
                              activeView === "playlist" ? playlist?.id : null,
                              activeView === "playlist"
                                ? displayedSubsetIds
                                : displayedIds,
                              currentScopeLabel,
                            )
                          }
                          onQueueNext={() => onQueueNext(album.id)}
                          onMarkPlayed={
                            onMarkAlbumPlayed
                              ? () =>
                                  onMarkAlbumPlayed(
                                    album.id,
                                    activeView === "playlist"
                                      ? playlist?.id
                                      : null,
                                  )
                              : undefined
                          }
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
                              ? (role) =>
                                  onSetPlaylistAlbumRole(
                                    playlist.id,
                                    album.id,
                                    role,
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
                              ? (sec) => {
                                  setPlaylistAlbumFilter((prev) => ({
                                    ...prev,
                                    sections: [],
                                  }));
                                  setSelectedSection((prev) =>
                                    prev === sec ? null : sec,
                                  );
                                }
                              : undefined
                          }
                          onMoveUp={
                            playlist && section.allowReorder
                              ? () =>
                                  moveItemInScope(
                                    scopeIds,
                                    section.key,
                                    idx,
                                    idx - 1,
                                  )
                              : undefined
                          }
                          onMoveDown={
                            playlist && section.allowReorder
                              ? () =>
                                  moveItemInScope(
                                    scopeIds,
                                    section.key,
                                    idx,
                                    idx + 1,
                                  )
                              : undefined
                          }
                          onMoveTop={
                            playlist && section.allowReorder
                              ? () =>
                                  moveItemToScopeEdge(
                                    scopeIds,
                                    section.key,
                                    album.id,
                                    "top",
                                  )
                              : undefined
                          }
                          onMoveBottom={
                            playlist && section.allowReorder
                              ? () =>
                                  moveItemToScopeEdge(
                                    scopeIds,
                                    section.key,
                                    album.id,
                                    "bottom",
                                  )
                              : undefined
                          }
                          onRemoveFromPlaylist={
                            playlist
                              ? () =>
                                  onRemoveFromPlaylist(playlist.id, album.id)
                              : undefined
                          }
                          draggable={section.allowReorder && Boolean(playlist)}
                          onDragStart={() =>
                            setDragState({
                              scopeKey: section.key,
                              albumId: album.id,
                            })
                          }
                          onDragOver={(e) => {
                            if (section.allowReorder) {
                              e.preventDefault();
                              if (
                                showGroupedSections &&
                                dragOverSectionKey !== section.key
                              ) {
                                setDragOverSectionKey(section.key);
                              }
                            }
                          }}
                          onDrop={() => {
                            if (playlist && section.allowReorder && dragState) {
                              if (showGroupedSections) {
                                dropAlbumIntoSection(
                                  dragState.albumId,
                                  dragState.scopeKey,
                                  section.key,
                                  album.id,
                                );
                              } else if (dragState.scopeKey === section.key) {
                                const fromIdx = scopeIds.indexOf(
                                  dragState.albumId,
                                );
                                if (fromIdx !== -1 && fromIdx !== idx) {
                                  moveItemInScope(
                                    scopeIds,
                                    section.key,
                                    fromIdx,
                                    idx,
                                  );
                                }
                              }
                            }
                            setDragState(null);
                            setDragOverSectionKey(null);
                          }}
                        />
                      );
                    })}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}

      {/* Mobile Bottom Sheet for Album Details (< 640px) */}
      {selectedAlbumForSheet && (() => {
        const sheetAlbum = selectedAlbumForSheet;
        const sheetPlayable = isAlbumPlayable(sheetAlbum);
        const sheetStats = statsMap.get(sheetAlbum.id);
        const sheetPlayLabel = formatRelativePlay(
          sheetStats?.lastPlayedAt,
          sheetStats?.daysSinceLastPlay,
        );
        const sheetSafeUrl = sanitizeHttpUrl(sheetAlbum.sourceUrl);
        const sheetTier = playlist?.albumTiers?.[sheetAlbum.id] ?? "medium";
        const sheetIdx =
          activeView === "playlist" && playlist && allowFlatReorder
            ? displayedIds.indexOf(sheetAlbum.id)
            : -1;
        const sheetInOrder = sheetIdx !== -1;

        return (
          <div
            className="fixed inset-0 z-[58] bg-black/75 flex items-end sm:hidden"
            onClick={() => setSelectedItemKey(null)}
          >
            <div
              ref={mobileSheetRef}
              tabIndex={-1}
              role="dialog"
              aria-modal="true"
              aria-labelledby="mobile-album-sheet-title"
              onClick={(e) => e.stopPropagation()}
              className="w-full max-h-[82dvh] bg-slate-900 border-t-2 border-slate-700 rounded-t-2xl shadow-2xl flex flex-col font-sans pb-[env(safe-area-inset-bottom)] focus:outline-none"
            >
              <div className="w-10 h-1 bg-slate-700 rounded-full mx-auto mt-2.5 shrink-0" />
              <div className="px-4 py-3 border-b border-slate-800 flex items-start justify-between gap-3 shrink-0">
                <div className="flex items-center gap-3 min-w-0">
                  <AlbumArtwork
                    coverUrl={sheetAlbum.coverUrl}
                    title={sheetAlbum.title}
                    artist={sheetAlbum.artist}
                    size="thumb"
                    className="w-12 h-12 rounded shrink-0"
                  />
                  <div className="min-w-0">
                    <h2
                      id="mobile-album-sheet-title"
                      className="text-base font-bold text-slate-100 leading-snug break-words"
                    >
                      {sheetAlbum.title}
                    </h2>
                    <p className="text-xs text-slate-400 truncate mt-0.5">
                      {sheetAlbum.artist}
                      {sheetAlbum.year ? ` · ${sheetAlbum.year}` : ""}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedItemKey(null)}
                  aria-label="Close album details"
                  className="min-w-10 min-h-10 inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 shrink-0"
                >
                  <X size={18} />
                </button>
              </div>

              {sheetPlayable && (
                <div className="px-4 py-2.5 border-b border-slate-800 flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      onPlayAlbum(
                        sheetAlbum.id,
                        activeView === "playlist" ? playlist?.id : null,
                        activeView === "playlist"
                          ? displayedSubsetIds
                          : displayedIds,
                        currentScopeLabel,
                      );
                      setSelectedItemKey(null);
                    }}
                    className="flex-1 inline-flex items-center justify-center gap-2 py-2.5 px-3 rounded bg-teal-700 hover:bg-teal-600 text-white text-xs font-semibold border border-teal-400"
                  >
                    <Play size={14} fill="currentColor" />
                    Play in Rotation
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onQueueNext(sheetAlbum.id);
                      setSelectedItemKey(null);
                    }}
                    className="inline-flex items-center justify-center gap-1.5 py-2.5 px-3.5 rounded bg-slate-800 hover:bg-slate-700 text-teal-300 text-xs font-semibold border border-slate-700"
                  >
                    <ListPlus size={14} />
                    Queue Next
                  </button>
                </div>
              )}

              <div className="px-4 py-3 overflow-y-auto flex-1">
                <ExpandedAlbumDetails
                  album={sheetAlbum}
                  playable={sheetPlayable}
                  playLabel={sheetPlayLabel}
                  stats={sheetStats}
                  sections={
                    activeView === "playlist"
                      ? playlist?.albumSections?.[sheetAlbum.id]
                      : undefined
                  }
                  availableSections={
                    activeView === "playlist" && playlist
                      ? playlistOrderedSections
                      : undefined
                  }
                  primarySection={
                    activeView === "playlist" && playlist
                      ? getAlbumPrimarySection(
                          sheetAlbum.id,
                          playlist,
                          playlistOrderedSections,
                        )
                      : undefined
                  }
                  arcRole={
                    activeView === "playlist"
                      ? playlist?.albumRoles?.[sheetAlbum.id]
                      : undefined
                  }
                  axes={
                    activeView === "playlist"
                      ? playlist?.albumAxes?.[sheetAlbum.id]
                      : undefined
                  }
                  safeSourceUrl={sheetSafeUrl}
                  isPlaylistOrderMode={sheetInOrder}
                  canMoveUp={sheetInOrder && sheetIdx > 0}
                  canMoveDown={
                    sheetInOrder && sheetIdx < displayedIds.length - 1
                  }
                  tier={sheetTier}
                  showTierControl={activeView === "playlist" && Boolean(playlist)}
                  showRowControls
                  onCycleTier={
                    playlist
                      ? () =>
                          onSetPlaylistAlbumTier(
                            playlist.id,
                            sheetAlbum.id,
                            TIER_META[sheetTier].next,
                          )
                      : undefined
                  }
                  onChangeArcRole={
                    playlist && onSetPlaylistAlbumRole
                      ? (role) =>
                          onSetPlaylistAlbumRole(
                            playlist.id,
                            sheetAlbum.id,
                            role,
                          )
                      : undefined
                  }
                  onChangeSection={
                    activeView === "playlist" &&
                    playlist &&
                    onSetPlaylistAlbumSection
                      ? (sec) =>
                          onSetPlaylistAlbumSection(
                            playlist.id,
                            sheetAlbum.id,
                            sec,
                          )
                      : undefined
                  }
                  onSectionClick={
                    activeView === "playlist"
                      ? (sec) => {
                          setPlaylistAlbumFilter((prev) => ({
                            ...prev,
                            sections: [],
                          }));
                          setSelectedSection((prev) =>
                            prev === sec ? null : sec,
                          );
                          setSelectedItemKey(null);
                        }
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
                    setSelectedItemKey(null);
                  }}
                  onMoveUp={
                    playlist && sheetInOrder
                      ? () =>
                          moveItemInScope(
                            displayedIds,
                            effectiveSelectedSection ?? "flat",
                            sheetIdx,
                            sheetIdx - 1,
                          )
                      : undefined
                  }
                  onMoveDown={
                    playlist && sheetInOrder
                      ? () =>
                          moveItemInScope(
                            displayedIds,
                            effectiveSelectedSection ?? "flat",
                            sheetIdx,
                            sheetIdx + 1,
                          )
                      : undefined
                  }
                  onMoveTop={
                    playlist && sheetInOrder
                      ? () =>
                          moveItemToScopeEdge(
                            displayedIds,
                            effectiveSelectedSection ?? "flat",
                            sheetAlbum.id,
                            "top",
                          )
                      : undefined
                  }
                  onMoveBottom={
                    playlist && sheetInOrder
                      ? () =>
                          moveItemToScopeEdge(
                            displayedIds,
                            effectiveSelectedSection ?? "flat",
                            sheetAlbum.id,
                            "bottom",
                          )
                      : undefined
                  }
                  onEdit={() => {
                    setSelectedItemKey(null);
                    onEditAlbum(sheetAlbum);
                  }}
                  onMarkPlayed={
                    onMarkAlbumPlayed
                      ? () =>
                          onMarkAlbumPlayed(
                            sheetAlbum.id,
                            activeView === "playlist" ? playlist?.id : null,
                          )
                      : undefined
                  }
                  onRemoveFromPlaylist={
                    playlist
                      ? () => {
                          onRemoveFromPlaylist(playlist.id, sheetAlbum.id);
                          setSelectedItemKey(null);
                        }
                      : undefined
                  }
                  onLinkYouTubeUrl={onLinkYouTubeUrl}
                />
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
