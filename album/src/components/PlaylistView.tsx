"use client";

import { useMemo, useState } from "react";
import {
  ArrowUpDown,
  Clock,
  Disc3,
  LayoutGrid,
  List,
  Pencil,
  Play,
  Plus,
  Shuffle,
  Upload,
} from "lucide-react";
import {
  collectTagFacets,
  filterAlbums,
  type AlbumPlaybackStats,
} from "../rotation/filter";
import type { ActiveView, TagFilterState } from "../store/useAlbumStore";
import type {
  AlbumRecord,
  GenrePlaylist,
  RotationMode,
  ViewMode,
} from "../types/schema";
import { AlbumCard } from "./AlbumCard";
import { TagFilterBar } from "./TagFilterBar";
import { ROTATION_MODE_META } from "./shared";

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
  onStartPlaylistRotation: (playlistId: string, startAlbumId?: string) => void;
  onStartCustomRotation: (albumIds: string[], mode?: RotationMode) => void;
  onPlayAlbum: (albumId: string, playlistId?: string | null) => void;
  onQueueNext: (albumId: string) => void;
  onEditAlbum: (album: AlbumRecord) => void;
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
    strategy: "dusty" | "least-played" | "alpha" | "shuffle",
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
  onStartPlaylistRotation,
  onStartCustomRotation,
  onPlayAlbum,
  onQueueNext,
  onEditAlbum,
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
}: PlaylistViewProps) {
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [showAddExisting, setShowAddExisting] = useState(false);

  const albumMap = useMemo(
    () => new Map(albums.map((a) => [a.id, a])),
    [albums],
  );

  const facets = useMemo(
    () => collectTagFacets(albums, playlists),
    [albums, playlists],
  );

  const displayedAlbums = useMemo(() => {
    if (activeView === "playlist" && playlist) {
      return playlist.albumIds
        .map((id) => albumMap.get(id))
        .filter((a): a is AlbumRecord => Boolean(a));
    }

    const filtered = filterAlbums(
      albums,
      {
        searchText: tagFilter.searchText,
        includeAll: tagFilter.includeAll,
        includeAny: tagFilter.includeAny,
        exclude: tagFilter.exclude,
        onlyDusty: activeView === "dusty",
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
        return (
          (bS?.daysSinceLastPlay ?? 0) - (aS?.daysSinceLastPlay ?? 0)
        );
      });
    }

    return filtered;
  }, [activeView, playlist, albumMap, albums, tagFilter, statsMap]);

  const unaddedAlbumsForPlaylist = useMemo(() => {
    if (!playlist) return [];
    const included = new Set(playlist.albumIds);
    return albums.filter((a) => !included.has(a.id));
  }, [playlist, albums]);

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
            Build genre &amp; vibe playlists around official YouTube Music{" "}
            <code className="text-teal-400">OLAK5uy_</code> album IDs or
            full-album links. All playlists, descriptions, ordering, and
            playback history stay local in IndexedDB and sync optionally with a
            YAML/JSON file on disk.
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
          <button
            type="button"
            onClick={onOpenQuickAdd}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold uppercase tracking-wider border border-teal-400"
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

  return (
    <div className="space-y-5 font-mono">
      {/* Header Card */}
      {activeView === "playlist" && playlist ? (
        <div className="bg-slate-900/95 border border-slate-800 rounded p-5 space-y-4">
          <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
            <div className="space-y-2 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-2xl font-black text-slate-100 uppercase tracking-tight">
                  {playlist.name}
                </h1>
                <button
                  type="button"
                  onClick={() => onEditPlaylist(playlist)}
                  className="p-1.5 rounded bg-slate-950 border border-slate-800 text-slate-400 hover:text-white"
                  title="Edit playlist details"
                >
                  <Pencil size={13} />
                </button>
              </div>

              {playlist.description ? (
                <p className="text-xs text-slate-300 leading-relaxed max-w-2xl">
                  {playlist.description}
                </p>
              ) : (
                <button
                  type="button"
                  onClick={() => onEditPlaylist(playlist)}
                  className="text-[11px] text-slate-500 hover:text-teal-400 underline underline-offset-4"
                >
                  + Add genre/vibe description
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
                disabled={displayedAlbums.length === 0}
                onClick={() => onStartPlaylistRotation(playlist.id)}
                className="inline-flex items-center gap-2 px-4 py-2 rounded bg-teal-600 hover:bg-teal-500 disabled:opacity-40 text-white text-xs font-bold uppercase tracking-wider border border-teal-400 shadow-sm"
              >
                <Play size={14} fill="currentColor" />
                {playlist.cursorAlbumId ? "Resume Rotation" : "Start Rotation"}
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

              <div className="hidden sm:flex items-center gap-1 ml-2 text-[11px] text-slate-500">
                <ArrowUpDown size={12} />
                <span>Save Order:</span>
                <button
                  type="button"
                  onClick={() => onReorderPlaylist(playlist.id, "dusty")}
                  className="px-2 py-0.5 rounded bg-slate-950 border border-slate-800 hover:border-slate-600 text-slate-300"
                >
                  Dusty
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

          {/* Add Existing Album Picker */}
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
                  ? "Dusty Rotation"
                  : "All Albums & Tag Matrix"}
              </h1>
              <p className="text-xs text-slate-400 mt-1">
                {activeView === "dusty"
                  ? `Albums unplayed or untouched for ${dustyThresholdDays}+ days (${displayedAlbums.length} ready).`
                  : `Browse ${displayedAlbums.length} of ${albums.length} cataloged albums with boolean tag filters.`}
              </p>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={displayedAlbums.length === 0}
                onClick={() =>
                  onStartCustomRotation(
                    displayedAlbums.map((a) => a.id),
                    activeView === "dusty" ? "dusty-first" : "shuffle",
                  )
                }
                className="inline-flex items-center gap-2 px-4 py-2 rounded bg-teal-600 hover:bg-teal-500 disabled:opacity-40 text-white text-xs font-bold uppercase tracking-wider border border-teal-400"
              >
                <Play size={14} fill="currentColor" />
                Rotate Filtered ({displayedAlbums.length})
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
            {activeView === "playlist"
              ? "This playlist has no albums yet. Add albums or pick from your catalog."
              : "No albums match the current filters."}
          </p>
          {activeView === "playlist" && (
            <button
              type="button"
              onClick={onOpenQuickAdd}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold uppercase"
            >
              <Plus size={13} />
              Add YouTube Album
            </button>
          )}
        </div>
      ) : viewMode === "list" ? (
        <div className="space-y-2">
          {displayedAlbums.map((album, idx) => (
            <AlbumCard
              key={album.id}
              album={album}
              stats={statsMap.get(album.id)}
              viewMode="list"
              isCurrent={currentAlbumId === album.id}
              isPlaying={isPlaying && currentAlbumId === album.id}
              orderIndex={activeView === "playlist" ? idx : undefined}
              totalInPlaylist={
                activeView === "playlist" ? displayedAlbums.length : undefined
              }
              playlistContextId={playlist?.id}
              onPlay={() =>
                onPlayAlbum(
                  album.id,
                  activeView === "playlist" ? playlist?.id : null,
                )
              }
              onQueueNext={() => onQueueNext(album.id)}
              onEdit={() => onEditAlbum(album)}
              onTagClick={(tag) => onCycleTag(tag, "includeAll")}
              onMoveUp={
                playlist
                  ? () => onMovePlaylistAlbum(playlist.id, idx, idx - 1)
                  : undefined
              }
              onMoveDown={
                playlist
                  ? () => onMovePlaylistAlbum(playlist.id, idx, idx + 1)
                  : undefined
              }
              onMoveTop={
                playlist
                  ? () => onMovePlaylistAlbumEdge(playlist.id, album.id, "top")
                  : undefined
              }
              onMoveBottom={
                playlist
                  ? () =>
                      onMovePlaylistAlbumEdge(playlist.id, album.id, "bottom")
                  : undefined
              }
              onRemoveFromPlaylist={
                playlist
                  ? () => onRemoveFromPlaylist(playlist.id, album.id)
                  : undefined
              }
              draggable={activeView === "playlist" && Boolean(playlist)}
              onDragStart={() => setDragIndex(idx)}
              onDragOver={(e) => {
                if (activeView === "playlist") e.preventDefault();
              }}
              onDrop={() => {
                if (
                  playlist &&
                  dragIndex !== null &&
                  dragIndex !== idx
                ) {
                  onMovePlaylistAlbum(playlist.id, dragIndex, idx);
                }
                setDragIndex(null);
              }}
            />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5 gap-4">
          {displayedAlbums.map((album, idx) => (
            <AlbumCard
              key={album.id}
              album={album}
              stats={statsMap.get(album.id)}
              viewMode="grid"
              isCurrent={currentAlbumId === album.id}
              isPlaying={isPlaying && currentAlbumId === album.id}
              orderIndex={activeView === "playlist" ? idx : undefined}
              totalInPlaylist={
                activeView === "playlist" ? displayedAlbums.length : undefined
              }
              playlistContextId={playlist?.id}
              onPlay={() =>
                onPlayAlbum(
                  album.id,
                  activeView === "playlist" ? playlist?.id : null,
                )
              }
              onQueueNext={() => onQueueNext(album.id)}
              onEdit={() => onEditAlbum(album)}
              onTagClick={(tag) => onCycleTag(tag, "includeAll")}
              onMoveUp={
                playlist
                  ? () => onMovePlaylistAlbum(playlist.id, idx, idx - 1)
                  : undefined
              }
              onMoveDown={
                playlist
                  ? () => onMovePlaylistAlbum(playlist.id, idx, idx + 1)
                  : undefined
              }
              onRemoveFromPlaylist={
                playlist
                  ? () => onRemoveFromPlaylist(playlist.id, album.id)
                  : undefined
              }
              draggable={activeView === "playlist" && Boolean(playlist)}
              onDragStart={() => setDragIndex(idx)}
              onDragOver={(e) => {
                if (activeView === "playlist") e.preventDefault();
              }}
              onDrop={() => {
                if (
                  playlist &&
                  dragIndex !== null &&
                  dragIndex !== idx
                ) {
                  onMovePlaylistAlbum(playlist.id, dragIndex, idx);
                }
                setDragIndex(null);
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
}
