"use client";

import { useState } from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Check,
  ExternalLink,
  GripVertical,
  Link2,
  ListPlus,
  Pencil,
  Play,
  Trash2,
} from "lucide-react";
import type { AlbumPlaybackStats } from "../rotation/filter";
import {
  isAlbumPlayable,
  sanitizeHttpUrl,
  type AlbumRecord,
  type RotationTier,
  type ViewMode,
} from "../types/schema";
import { buildYouTubeSearchUrls } from "../youtube/urlParser";
import {
  AlbumArtwork,
  KIND_LABELS,
  TIER_META,
  formatDuration,
  formatRelativePlay,
} from "./shared";

interface AlbumCardProps {
  album: AlbumRecord;
  stats?: AlbumPlaybackStats;
  viewMode: ViewMode;
  isCurrent: boolean;
  isPlaying: boolean;
  orderIndex?: number;
  totalInPlaylist?: number;
  tier?: RotationTier;
  showTierControl?: boolean;
  onPlay: () => void;
  onQueueNext: () => void;
  onEdit: () => void;
  onLinkYouTubeUrl?: (
    albumId: string,
    rawUrl: string,
  ) => Promise<{ ok: boolean; error?: string }>;
  onCycleTier?: () => void;
  onTagClick?: (tag: string) => void;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
  onMoveTop?: () => void;
  onMoveBottom?: () => void;
  onRemoveFromPlaylist?: () => void;
  draggable?: boolean;
  onDragStart?: () => void;
  onDragOver?: (e: React.DragEvent) => void;
  onDrop?: () => void;
}

function InlineUrlLinker({
  album,
  onLink,
  compact = false,
}: {
  album: AlbumRecord;
  onLink: (
    albumId: string,
    rawUrl: string,
  ) => Promise<{ ok: boolean; error?: string }>;
  compact?: boolean;
}) {
  const [urlDraft, setUrlDraft] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const searchUrls = buildYouTubeSearchUrls(album.artist, album.title);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!urlDraft.trim()) return;
    setErr(null);
    setSaving(true);
    try {
      const res = await onLink(album.id, urlDraft.trim());
      if (!res.ok) {
        setErr(res.error ?? "Invalid URL");
      } else {
        setUrlDraft("");
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-1.5 pt-2 border-t border-slate-800/80">
      <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
        <a
          href={searchUrls.ytMusicSearchUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-950 hover:bg-slate-800 border border-slate-700 text-teal-300"
        >
          YT Music
          <ExternalLink size={10} />
        </a>
        <a
          href={searchUrls.youtubeAlbumSearchUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-950 hover:bg-slate-800 border border-slate-700 text-slate-300"
        >
          YouTube
          <ExternalLink size={10} />
        </a>
      </div>

      <form onSubmit={submit} className="flex items-center gap-1">
        <input
          type="text"
          value={urlDraft}
          onChange={(e) => {
            setUrlDraft(e.target.value);
            if (err) setErr(null);
          }}
          placeholder={
            compact ? "Paste album URL..." : "Paste OLAK5uy_ / YouTube URL..."
          }
          className="flex-1 min-w-0 bg-slate-950 border border-slate-700 focus:border-teal-500 rounded px-2 py-1 text-[11px] text-slate-100 placeholder-slate-600 focus:outline-none"
        />
        <button
          type="submit"
          disabled={!urlDraft.trim() || saving}
          title="Attach YouTube URL"
          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-teal-600 hover:bg-teal-500 disabled:opacity-40 text-white text-[10px] font-bold uppercase shrink-0"
        >
          <Check size={11} />
          Link
        </button>
      </form>
      {err && <p className="text-[10px] text-rose-300">{err}</p>}
    </div>
  );
}

export function AlbumCard({
  album,
  stats,
  viewMode,
  isCurrent,
  isPlaying,
  orderIndex,
  totalInPlaylist,
  tier = "medium",
  showTierControl = false,
  onPlay,
  onQueueNext,
  onEdit,
  onLinkYouTubeUrl,
  onCycleTier,
  onTagClick,
  onMoveUp,
  onMoveDown,
  onMoveTop,
  onMoveBottom,
  onRemoveFromPlaylist,
  draggable,
  onDragStart,
  onDragOver,
  onDrop,
}: AlbumCardProps) {
  const playable = isAlbumPlayable(album);
  const safeSourceUrl = sanitizeHttpUrl(album.sourceUrl);
  const isPlaylistOrderMode = orderIndex !== undefined;
  const playLabel = formatRelativePlay(
    stats?.lastPlayedAt,
    stats?.daysSinceLastPlay,
  );
  const canMoveUp = isPlaylistOrderMode && orderIndex > 0;
  const canMoveDown =
    isPlaylistOrderMode &&
    totalInPlaylist !== undefined &&
    orderIndex < totalInPlaylist - 1;

  const tierMeta = TIER_META[tier];

  if (viewMode === "list") {
    return (
      <div
        draggable={draggable}
        onDragStart={onDragStart}
        onDragOver={onDragOver}
        onDrop={onDrop}
        className={`group flex flex-col gap-2.5 p-3 rounded border transition-colors font-mono ${
          isCurrent
            ? "bg-teal-950/35 border-teal-500 shadow-[0_0_15px_rgba(20,184,166,0.12)]"
            : !playable
              ? "bg-slate-900/75 border-slate-800/90 hover:border-amber-600/50"
              : "bg-slate-900/90 border-slate-800 hover:border-slate-600"
        }`}
      >
        <div className="flex flex-col sm:flex-row sm:items-center gap-3">
          <div className="flex items-center gap-3 flex-1 min-w-0">
            {isPlaylistOrderMode && (
              <div className="flex items-center gap-1.5 shrink-0 text-slate-500">
                {draggable && (
                  <GripVertical
                    size={15}
                    className="cursor-grab active:cursor-grabbing text-slate-600 hover:text-slate-300"
                  />
                )}
                <span className="w-6 text-right text-[11px] font-bold text-slate-500">
                  {String(orderIndex + 1).padStart(2, "0")}
                </span>
              </div>
            )}

            <button
              type="button"
              onClick={playable ? onPlay : onEdit}
              className="relative w-14 h-14 shrink-0 rounded overflow-hidden group/art"
              title={playable ? "Play album" : "Edit / link album"}
            >
              <AlbumArtwork
                coverUrl={album.coverUrl}
                title={album.title}
                artist={album.artist}
                className="w-14 h-14 rounded"
              />
              {playable ? (
                <span className="absolute inset-0 bg-black/50 opacity-0 group-hover/art:opacity-100 flex items-center justify-center transition-opacity">
                  <Play size={18} className="text-white" fill="currentColor" />
                </span>
              ) : (
                <span className="absolute inset-0 bg-amber-950/70 flex items-center justify-center">
                  <Link2 size={15} className="text-amber-300" />
                </span>
              )}
            </button>

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={playable ? onPlay : onEdit}
                  className="text-left font-bold text-sm text-slate-100 hover:text-teal-300 truncate"
                >
                  {album.title}
                </button>
                {album.kind && album.kind !== "album" && (
                  <span className="px-1.5 py-0.5 rounded bg-slate-950 border border-slate-700 text-[9px] text-slate-300 uppercase">
                    {KIND_LABELS[album.kind]}
                  </span>
                )}
                {isCurrent && (
                  <span className="px-1.5 py-0.5 rounded bg-teal-600 text-[9px] font-bold uppercase tracking-wider text-white">
                    {isPlaying ? "Playing" : "Loaded"}
                  </span>
                )}
                {!playable ? (
                  <span className="px-1.5 py-0.5 rounded bg-amber-950/70 border border-amber-700/70 text-[9px] text-amber-300 uppercase">
                    Unlinked
                  </span>
                ) : album.linkStatus === "error" ? (
                  <span
                    title="Embed error reported by YouTube"
                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-rose-950 border border-rose-700 text-[9px] text-rose-300 uppercase"
                  >
                    <AlertTriangle size={10} />
                    Link Issue
                  </span>
                ) : stats?.isNeverPlayed ? (
                  <span className="px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700 text-[9px] text-teal-400 uppercase">
                    New
                  </span>
                ) : (
                  stats?.isDusty && (
                    <span
                      title="Unplayed or untouched recently"
                      className="px-1.5 py-0.5 rounded bg-amber-950/70 border border-amber-700/60 text-[9px] text-amber-300 uppercase"
                    >
                      Idle
                    </span>
                  )
                )}

                {showTierControl && onCycleTier && (
                  <button
                    type="button"
                    onClick={onCycleTier}
                    title={`Rotation tier: ${tierMeta.label} (click to cycle)`}
                    className={`px-1.5 py-0.5 rounded border text-[9px] font-bold uppercase ${
                      tier === "heavy"
                        ? "bg-teal-950 border-teal-500/70 text-teal-300"
                        : tier === "deep"
                          ? "bg-slate-950 border-slate-700 text-slate-400"
                          : "bg-slate-900 border-slate-600 text-slate-300"
                    }`}
                  >
                    {tierMeta.short}
                  </button>
                )}
              </div>

              <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-400">
                <span className="truncate">{album.artist}</span>
                {album.year && <span>· {album.year}</span>}
                {album.trackCount && <span>· {album.trackCount} tracks</span>}
                {album.durationSeconds && (
                  <span>· {formatDuration(album.durationSeconds)}</span>
                )}
                {playable && (
                  <span className="text-slate-500">
                    · {stats?.completedCount ?? 0} plays ({playLabel})
                  </span>
                )}
              </div>

              {album.notes && (
                <p className="mt-1 text-[11px] text-slate-400 line-clamp-2">
                  {album.notes}
                </p>
              )}

              {album.tags.length > 0 && (
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {album.tags.map((tag) => (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => onTagClick?.(tag)}
                      className="px-1.5 py-0.5 rounded bg-slate-950 border border-slate-800 hover:border-teal-500/60 text-[10px] text-slate-400 hover:text-teal-300 transition-colors"
                    >
                      #{tag}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Actions */}
          <div className="flex items-center gap-1 shrink-0 justify-end">
            {isPlaylistOrderMode && (
              <>
                <button
                  type="button"
                  onClick={onMoveUp}
                  disabled={!canMoveUp}
                  title="Move up"
                  className="p-1.5 rounded bg-slate-950 border border-slate-800 text-slate-400 hover:text-white disabled:opacity-30"
                >
                  <ArrowUp size={13} />
                </button>
                <button
                  type="button"
                  onClick={onMoveDown}
                  disabled={!canMoveDown}
                  title="Move down"
                  className="p-1.5 rounded bg-slate-950 border border-slate-800 text-slate-400 hover:text-white disabled:opacity-30"
                >
                  <ArrowDown size={13} />
                </button>
                {onMoveTop && (
                  <button
                    type="button"
                    onClick={onMoveTop}
                    disabled={!canMoveUp}
                    title="Move to top"
                    className="px-1.5 py-1 rounded bg-slate-950 border border-slate-800 text-[10px] text-slate-400 hover:text-white disabled:opacity-30"
                  >
                    Top
                  </button>
                )}
                {onMoveBottom && (
                  <button
                    type="button"
                    onClick={onMoveBottom}
                    disabled={!canMoveDown}
                    title="Move to bottom"
                    className="px-1.5 py-1 rounded bg-slate-950 border border-slate-800 text-[10px] text-slate-400 hover:text-white disabled:opacity-30"
                  >
                    End
                  </button>
                )}
              </>
            )}

            {playable && (
              <button
                type="button"
                onClick={onQueueNext}
                title="Queue next in rotation"
                className="p-1.5 rounded bg-slate-950 border border-slate-800 text-slate-400 hover:text-teal-300"
              >
                <ListPlus size={14} />
              </button>
            )}

            <button
              type="button"
              onClick={onEdit}
              title="Edit album metadata & playlists"
              className="p-1.5 rounded bg-slate-950 border border-slate-800 text-slate-400 hover:text-white"
            >
              <Pencil size={13} />
            </button>

            {safeSourceUrl && (
              <a
                href={safeSourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                title="Open on YouTube"
                className="p-1.5 rounded bg-slate-950 border border-slate-800 text-slate-400 hover:text-white"
              >
                <ExternalLink size={13} />
              </a>
            )}

            {onRemoveFromPlaylist && (
              <button
                type="button"
                onClick={onRemoveFromPlaylist}
                title="Remove from this playlist"
                className="p-1.5 rounded bg-slate-950 border border-slate-800 text-slate-400 hover:text-rose-400"
              >
                <Trash2 size={13} />
              </button>
            )}
          </div>
        </div>

        {!playable && onLinkYouTubeUrl && (
          <InlineUrlLinker album={album} onLink={onLinkYouTubeUrl} />
        )}
      </div>
    );
  }

  // Grid Card
  return (
    <div
      draggable={draggable}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDrop={onDrop}
      className={`group flex flex-col rounded border overflow-hidden transition-all font-mono ${
        isCurrent
          ? "bg-slate-900 border-teal-500 shadow-[0_0_20px_rgba(20,184,166,0.18)]"
          : !playable
            ? "bg-slate-900/75 border-slate-800/90 hover:border-amber-600/50"
            : "bg-slate-900/90 border-slate-800 hover:border-slate-600"
      }`}
    >
      <div className="relative">
        <AlbumArtwork
          coverUrl={album.coverUrl}
          title={album.title}
          artist={album.artist}
          className="w-full aspect-square border-0"
        />

        {/* Overlay Badges */}
        <div className="absolute top-2 left-2 flex flex-wrap items-center gap-1 pr-2">
          {isPlaylistOrderMode && (
            <span className="px-1.5 py-0.5 rounded bg-slate-950/90 border border-slate-700 text-[10px] font-bold text-slate-200">
              #{orderIndex + 1}
            </span>
          )}
          {!playable ? (
            <span className="px-1.5 py-0.5 rounded bg-amber-950/95 border border-amber-500/70 text-[9px] font-bold text-amber-200 uppercase">
              Unlinked
            </span>
          ) : stats?.isNeverPlayed ? (
            <span className="px-1.5 py-0.5 rounded bg-slate-950/90 border border-teal-500/60 text-[9px] font-bold text-teal-300 uppercase">
              New
            </span>
          ) : (
            stats?.isDusty && (
              <span
                title="Unplayed or untouched recently"
                className="px-1.5 py-0.5 rounded bg-amber-950/90 border border-amber-500/60 text-[9px] font-bold text-amber-300 uppercase"
              >
                Idle
              </span>
            )
          )}
          {album.kind && album.kind !== "album" && (
            <span className="px-1.5 py-0.5 rounded bg-slate-950/90 border border-slate-700 text-[9px] text-slate-300 uppercase">
              {KIND_LABELS[album.kind]}
            </span>
          )}
          {album.linkStatus === "error" && (
            <span className="px-1.5 py-0.5 rounded bg-rose-950/90 border border-rose-500/70 text-[9px] font-bold text-rose-200 uppercase">
              Error
            </span>
          )}
        </div>

        {/* Tier Badge */}
        {showTierControl && onCycleTier && (
          <button
            type="button"
            onClick={onCycleTier}
            title={`Rotation tier: ${tierMeta.label} (click to cycle)`}
            className={`absolute top-2 right-2 px-1.5 py-0.5 rounded border text-[9px] font-bold uppercase ${
              tier === "heavy"
                ? "bg-teal-950/95 border-teal-400 text-teal-200"
                : tier === "deep"
                  ? "bg-slate-950/90 border-slate-700 text-slate-400"
                  : "bg-slate-900/90 border-slate-600 text-slate-200"
            }`}
          >
            {tierMeta.short}
          </button>
        )}

        {/* Play Button Overlay */}
        {playable && (
          <button
            type="button"
            onClick={onPlay}
            className={`absolute bottom-2 right-2 w-10 h-10 rounded-full flex items-center justify-center border shadow-lg transition-all ${
              isCurrent
                ? "bg-teal-500 border-teal-300 text-slate-950 opacity-100"
                : "bg-teal-600/95 border-teal-400 text-white opacity-90 group-hover:opacity-100 group-hover:scale-105"
            }`}
            title={`Play ${album.title}`}
          >
            <Play size={16} fill="currentColor" className="ml-0.5" />
          </button>
        )}
      </div>

      <div className="p-3 flex-1 flex flex-col justify-between gap-2">
        <div>
          <button
            type="button"
            onClick={playable ? onPlay : onEdit}
            className="text-left font-bold text-sm text-slate-100 hover:text-teal-300 line-clamp-1"
            title={album.title}
          >
            {album.title}
          </button>
          <p className="text-xs text-slate-400 truncate mt-0.5">
            {album.artist}
            {album.year ? ` · ${album.year}` : ""}
          </p>
          {album.notes && (
            <p className="text-[11px] text-slate-500 line-clamp-2 mt-1">
              {album.notes}
            </p>
          )}
        </div>

        {album.tags.length > 0 && (
          <div className="flex flex-wrap gap-1">
            {album.tags.slice(0, 5).map((tag) => (
              <button
                key={tag}
                type="button"
                onClick={() => onTagClick?.(tag)}
                className="px-1.5 py-0.5 rounded bg-slate-950 border border-slate-800 hover:border-teal-500/60 text-[10px] text-slate-400 hover:text-teal-300"
              >
                #{tag}
              </button>
            ))}
            {album.tags.length > 5 && (
              <span className="text-[10px] text-slate-600 px-1">
                +{album.tags.length - 5}
              </span>
            )}
          </div>
        )}

        {!playable && onLinkYouTubeUrl && (
          <InlineUrlLinker
            album={album}
            onLink={onLinkYouTubeUrl}
            compact
          />
        )}

        <div className="pt-2 border-t border-slate-800/80 flex items-center justify-between gap-1 text-[10px] text-slate-500">
          <span className="truncate">
            {playable
              ? `${stats?.completedCount ?? 0} plays · ${playLabel}`
              : "Awaiting URL"}
          </span>
          <div className="flex items-center gap-1">
            {isPlaylistOrderMode && (
              <>
                <button
                  type="button"
                  onClick={onMoveUp}
                  disabled={!canMoveUp}
                  title="Move earlier"
                  className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-white disabled:opacity-25"
                >
                  <ArrowUp size={12} />
                </button>
                <button
                  type="button"
                  onClick={onMoveDown}
                  disabled={!canMoveDown}
                  title="Move later"
                  className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-white disabled:opacity-25"
                >
                  <ArrowDown size={12} />
                </button>
              </>
            )}
            {playable && (
              <button
                type="button"
                onClick={onQueueNext}
                title="Queue next"
                className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-teal-300"
              >
                <ListPlus size={12} />
              </button>
            )}
            <button
              type="button"
              onClick={onEdit}
              title="Edit album"
              className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-white"
            >
              <Pencil size={12} />
            </button>
            {onRemoveFromPlaylist && (
              <button
                type="button"
                onClick={onRemoveFromPlaylist}
                title="Remove from playlist"
                className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-rose-400"
              >
                <Trash2 size={12} />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
