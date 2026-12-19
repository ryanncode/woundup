"use client";

import { useState } from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronUp,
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
  EXTERNAL_PLATFORM_KEYS,
  isAlbumPlayable,
  sanitizeHttpUrl,
  type AlbumRecord,
  type PlaylistArcRole,
  type RotationTier,
  type ViewMode,
} from "../types/schema";
import { buildYouTubeSearchUrls } from "../youtube/urlParser";
import { MarkdownProse } from "./MarkdownProse";
import {
  ARC_ROLE_LABELS,
  AlbumArtwork,
  EXTERNAL_PLATFORM_META,
  KIND_LABELS,
  PACE_LABELS,
  TIER_META,
  VOCAL_LABELS,
  formatDuration,
  formatRelativePlay,
} from "./shared";

interface AlbumCardProps {
  album: AlbumRecord;
  stats?: AlbumPlaybackStats;
  viewMode: ViewMode;
  isCurrent: boolean;
  isPlaying: boolean;
  isSelected?: boolean;
  isDragging?: boolean;
  onToggleSelect?: () => void;
  onDragHandlePointerDown?: (e: React.PointerEvent<HTMLButtonElement>) => void;
  rowRef?: (el: HTMLDivElement | null) => void;
  orderIndex?: number;
  totalInPlaylist?: number;
  tier?: RotationTier;
  arcRole?: PlaylistArcRole;
  axes?: string[];
  sections?: string[];
  availableSections?: string[];
  primarySection?: string | null;
  showTierControl?: boolean;
  onPlay: () => void;
  onQueueNext: () => void;
  onMarkPlayed?: () => void;
  onEdit: () => void;
  onLinkYouTubeUrl?: (
    albumId: string,
    rawUrl: string,
  ) => Promise<{ ok: boolean; error?: string }>;
  onCycleTier?: () => void;
  onChangeArcRole?: (role?: PlaylistArcRole) => void;
  onChangeSection?: (section: string | null) => void;
  onTagClick?: (tag: string) => void;
  onSectionClick?: (section: string) => void;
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
            compact
              ? "Paste YT / SoundCloud URL..."
              : "Paste OLAK5uy_ / YouTube / SoundCloud URL..."
          }
          className="flex-1 min-w-0 bg-slate-950 border border-slate-700 focus:border-teal-500 rounded px-2 py-1 text-[11px] text-slate-100 placeholder-slate-600 focus:outline-none"
        />
        <button
          type="submit"
          disabled={!urlDraft.trim() || saving}
          title="Attach YouTube or SoundCloud URL"
          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-teal-700 hover:bg-teal-600 disabled:opacity-40 text-white text-[10px] font-bold uppercase shrink-0"
        >
          <Check size={11} />
          Link
        </button>
      </form>
      {err && <p className="text-[10px] text-rose-300">{err}</p>}
    </div>
  );
}

function shouldToggleCardSelection(
  target: EventTarget | null,
  container: HTMLElement,
): boolean {
  if (typeof window !== "undefined" && window.getSelection()?.toString()) {
    return false;
  }
  if (!(target instanceof Element)) return false;
  const interactive = target.closest(
    "button, a, input, select, textarea, label, form",
  );
  return !interactive || interactive === container;
}

function ExpandedAlbumDetails({
  album,
  playable,
  playLabel,
  stats,
  sections,
  availableSections,
  primarySection = null,
  arcRole,
  axes,
  safeSourceUrl,
  isPlaylistOrderMode,
  canMoveUp,
  canMoveDown,
  tier = "medium",
  showTierControl = false,
  showRowControls = false,
  onCycleTier,
  onChangeArcRole,
  onChangeSection,
  onSectionClick,
  onTagClick,
  onMoveUp,
  onMoveDown,
  onMoveTop,
  onMoveBottom,
  onEdit,
  onMarkPlayed,
  onRemoveFromPlaylist,
  onLinkYouTubeUrl,
  compactLinker = false,
}: {
  album: AlbumRecord;
  playable: boolean;
  playLabel: string;
  stats?: AlbumPlaybackStats;
  sections?: string[];
  availableSections?: string[];
  primarySection?: string | null;
  arcRole?: PlaylistArcRole;
  axes?: string[];
  safeSourceUrl?: string;
  isPlaylistOrderMode: boolean;
  canMoveUp: boolean;
  canMoveDown: boolean;
  tier?: RotationTier;
  showTierControl?: boolean;
  showRowControls?: boolean;
  onCycleTier?: () => void;
  onChangeArcRole?: (role?: PlaylistArcRole) => void;
  onChangeSection?: (section: string | null) => void;
  onSectionClick?: (section: string) => void;
  onTagClick?: (tag: string) => void;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
  onMoveTop?: () => void;
  onMoveBottom?: () => void;
  onEdit?: () => void;
  onMarkPlayed?: () => void;
  onRemoveFromPlaylist?: () => void;
  onLinkYouTubeUrl?: (
    albumId: string,
    rawUrl: string,
  ) => Promise<{ ok: boolean; error?: string }>;
  compactLinker?: boolean;
}) {
  const [justMarkedPlayed, setJustMarkedPlayed] = useState(false);
  const tierMeta = TIER_META[tier];
  const hasProgressionSignals = Boolean(
    album.energy !== undefined ||
      album.valence !== undefined ||
      album.pace ||
      album.vocalStyle ||
      arcRole ||
      album.label ||
      album.origin,
  );
  const hasLineageSignals = Boolean(
    album.producers?.length ||
      album.influences?.length ||
      axes?.length ||
      album.moods?.length ||
      album.textures?.length ||
      album.themes?.length,
  );
  const extraExternalLinks = EXTERNAL_PLATFORM_KEYS.flatMap((key) => {
    const safe = sanitizeHttpUrl(album.externalLinks?.[key]);
    if (!safe || safe === safeSourceUrl) return [];
    return [{ key, url: safe, label: EXTERNAL_PLATFORM_META[key].short }];
  });
  const hasActionRow =
    (showRowControls &&
      ((showTierControl && onCycleTier) ||
        onChangeArcRole ||
        isPlaylistOrderMode ||
        onEdit ||
        onRemoveFromPlaylist)) ||
    Boolean(onChangeSection && availableSections && availableSections.length > 0) ||
    (isPlaylistOrderMode && (onMoveTop || onMoveBottom)) ||
    Boolean(onMarkPlayed) ||
    Boolean(safeSourceUrl) ||
    extraExternalLinks.length > 0;

  return (
    <div className="pt-2 border-t border-slate-800/80 space-y-2 text-xs">
      {album.notes ? (
        <MarkdownProse content={album.notes} compact />
      ) : (
        <p className="text-xs font-sans text-slate-500 italic">
          No description notes yet.
        </p>
      )}

      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-400">
        <span className="truncate">{album.artist}</span>
        {album.year && <span>· {album.year}</span>}
        {album.trackCount && <span>· {album.trackCount} tracks</span>}
        {album.durationSeconds && (
          <span>· {formatDuration(album.durationSeconds)}</span>
        )}
        {playable ? (
          <span className="text-slate-500">
            · {stats?.completedCount ?? 0} plays ({playLabel})
          </span>
        ) : (
          <span className="text-amber-400/90">· Awaiting URL</span>
        )}
      </div>

      {hasProgressionSignals && (
        <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
          {arcRole && (
            <span className="px-1.5 py-0.5 rounded bg-teal-950/70 border border-teal-500/50 text-teal-200 font-bold uppercase">
              Role: {ARC_ROLE_LABELS[arcRole]}
            </span>
          )}
          {album.energy !== undefined && (
            <span className="px-1.5 py-0.5 rounded bg-slate-950 border border-slate-700 text-amber-300">
              Energy {album.energy}/5
            </span>
          )}
          {album.valence !== undefined && (
            <span className="px-1.5 py-0.5 rounded bg-slate-950 border border-slate-700 text-sky-300">
              Mood Tone {album.valence}/5
            </span>
          )}
          {album.pace && (
            <span className="px-1.5 py-0.5 rounded bg-slate-950 border border-slate-700 text-slate-300">
              {PACE_LABELS[album.pace]}
            </span>
          )}
          {album.vocalStyle && (
            <span className="px-1.5 py-0.5 rounded bg-slate-950 border border-slate-700 text-slate-300">
              {VOCAL_LABELS[album.vocalStyle]}
            </span>
          )}
          {album.label && (
            <span className="px-1.5 py-0.5 rounded bg-slate-950 border border-slate-800 text-slate-300">
              Label: {album.label}
            </span>
          )}
          {album.origin && (
            <span className="px-1.5 py-0.5 rounded bg-slate-950 border border-slate-800 text-slate-300">
              Origin: {album.origin}
            </span>
          )}
        </div>
      )}

      {hasLineageSignals && (
        <div className="space-y-1 text-[11px] text-slate-400">
          {album.producers && album.producers.length > 0 && (
            <div>
              <span className="text-slate-500 uppercase text-[10px]">
                Producers:{" "}
              </span>
              <span className="text-slate-300">
                {album.producers.join(", ")}
              </span>
            </div>
          )}
          {album.influences && album.influences.length > 0 && (
            <div>
              <span className="text-slate-500 uppercase text-[10px]">
                Lineage / Influences:{" "}
              </span>
              <span className="text-slate-300">
                {album.influences.join(", ")}
              </span>
            </div>
          )}
          {axes && axes.length > 0 && (
            <div>
              <span className="text-slate-500 uppercase text-[10px]">
                Axes:{" "}
              </span>
              <span className="text-teal-300">{axes.join(", ")}</span>
            </div>
          )}
          {(album.moods?.length ||
            album.textures?.length ||
            album.themes?.length) && (
            <div className="flex flex-wrap gap-1 pt-0.5">
              {(album.moods ?? []).map((m) => (
                <span
                  key={`m-${m}`}
                  className="px-1.5 py-0.5 rounded bg-slate-950 border border-slate-800 text-[10px] text-sky-300"
                >
                  mood:{m}
                </span>
              ))}
              {(album.textures ?? []).map((tx) => (
                <span
                  key={`t-${tx}`}
                  className="px-1.5 py-0.5 rounded bg-slate-950 border border-slate-800 text-[10px] text-amber-300"
                >
                  tex:{tx}
                </span>
              ))}
              {(album.themes ?? []).map((th) => (
                <span
                  key={`th-${th}`}
                  className="px-1.5 py-0.5 rounded bg-slate-950 border border-slate-800 text-[10px] text-purple-300"
                >
                  theme:{th}
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {sections && sections.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {sections.map((sec) => (
            <button
              key={sec}
              type="button"
              onClick={() => onSectionClick?.(sec)}
              title={`Filter playlist to "${sec}"`}
              className="px-1.5 py-0.5 rounded bg-teal-950/50 border border-teal-800/60 hover:border-teal-500 text-[10px] text-teal-300 transition-colors"
            >
              § {sec}
            </button>
          ))}
        </div>
      )}

      {album.tags.length > 0 && (
        <div className="flex flex-wrap gap-1">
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

      {hasActionRow && (
        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
          {showRowControls && showTierControl && onCycleTier && (
            <button
              type="button"
              onClick={onCycleTier}
              title={`Rotation tier: ${tierMeta.label} (click to cycle)`}
              className={`px-2 py-0.5 rounded border text-[10px] font-bold uppercase ${
                tier === "heavy"
                  ? "bg-teal-950 border-teal-500/70 text-teal-300"
                  : tier === "deep"
                    ? "bg-slate-950 border-slate-700 text-slate-400"
                    : "bg-slate-900 border-slate-600 text-slate-300"
              }`}
            >
              Tier: {tierMeta.short}
            </button>
          )}
          {showRowControls && onChangeArcRole && (
            <select
              value={arcRole ?? ""}
              onChange={(e) =>
                onChangeArcRole(
                  (e.target.value as PlaylistArcRole) || undefined,
                )
              }
              aria-label="Sequence arc role"
              className="bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 text-[10px] text-slate-300"
            >
              <option value="">Role: Auto</option>
              {(Object.keys(ARC_ROLE_LABELS) as PlaylistArcRole[]).map((r) => (
                <option key={r} value={r}>
                  Role: {ARC_ROLE_LABELS[r]}
                </option>
              ))}
            </select>
          )}
          {onChangeSection &&
            availableSections &&
            availableSections.length > 0 && (
              <select
                value={primarySection ?? ""}
                onChange={(e) => onChangeSection(e.target.value || null)}
                aria-label="Sub section"
                className="bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 text-[10px] text-teal-300 max-w-48"
              >
                <option value="">Section: Back Catalogue</option>
                {availableSections.map((sec) => (
                  <option key={sec} value={sec}>
                    § {sec}
                  </option>
                ))}
              </select>
            )}
          {showRowControls && isPlaylistOrderMode && (
            <>
              <button
                type="button"
                onClick={onMoveUp}
                disabled={!canMoveUp}
                title="Move up"
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-950 border border-slate-800 text-[10px] text-slate-400 hover:text-white disabled:opacity-30"
              >
                <ArrowUp size={11} />
                Up
              </button>
              <button
                type="button"
                onClick={onMoveDown}
                disabled={!canMoveDown}
                title="Move down"
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-950 border border-slate-800 text-[10px] text-slate-400 hover:text-white disabled:opacity-30"
              >
                <ArrowDown size={11} />
                Down
              </button>
            </>
          )}
          {isPlaylistOrderMode && onMoveTop && (
            <button
              type="button"
              onClick={onMoveTop}
              disabled={!canMoveUp}
              title="Move to top"
              className="px-2 py-0.5 rounded bg-slate-950 border border-slate-800 text-[10px] text-slate-400 hover:text-white disabled:opacity-30"
            >
              Top
            </button>
          )}
          {isPlaylistOrderMode && onMoveBottom && (
            <button
              type="button"
              onClick={onMoveBottom}
              disabled={!canMoveDown}
              title="Move to bottom"
              className="px-2 py-0.5 rounded bg-slate-950 border border-slate-800 text-[10px] text-slate-400 hover:text-white disabled:opacity-30"
            >
              End
            </button>
          )}
          {showRowControls && onEdit && (
            <button
              type="button"
              onClick={onEdit}
              title="Edit album metadata & playlists"
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-950 border border-slate-800 text-[10px] text-slate-300 hover:text-white"
            >
              <Pencil size={11} />
              Edit
            </button>
          )}
          {safeSourceUrl && (
            <a
              href={safeSourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-950 border border-slate-800 text-[10px] text-slate-300 hover:text-white"
            >
              <ExternalLink size={10} />
              Open Link
            </a>
          )}
          {extraExternalLinks.map((ext) => (
            <a
              key={ext.key}
              href={ext.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-950 border border-slate-800 hover:border-teal-500/60 text-[10px] text-slate-300 hover:text-teal-200"
            >
              <ExternalLink size={10} />
              {ext.label}
            </a>
          ))}
          {onMarkPlayed && (
            <button
              type="button"
              onClick={() => {
                onMarkPlayed();
                setJustMarkedPlayed(true);
                window.setTimeout(() => setJustMarkedPlayed(false), 1600);
              }}
              title="Record a completed play (e.g. after listening in native YouTube)"
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] transition-colors ${
                justMarkedPlayed
                  ? "bg-teal-950 border-teal-500 text-teal-200 font-bold"
                  : "bg-slate-950 border-slate-800 text-slate-300 hover:border-teal-500/60 hover:text-teal-200"
              }`}
            >
              <Check size={11} />
              {justMarkedPlayed ? "Played!" : "Mark Played"}
            </button>
          )}
          {showRowControls && onRemoveFromPlaylist && (
            <button
              type="button"
              onClick={onRemoveFromPlaylist}
              title="Remove from this playlist"
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-950 border border-slate-800 text-[10px] text-slate-400 hover:text-rose-400"
            >
              <Trash2 size={11} />
              Remove
            </button>
          )}
        </div>
      )}

      {!playable && onLinkYouTubeUrl && (
        <InlineUrlLinker
          album={album}
          onLink={onLinkYouTubeUrl}
          compact={compactLinker}
        />
      )}
    </div>
  );
}

export function AlbumCard({
  album,
  stats,
  viewMode,
  isCurrent,
  isPlaying,
  isSelected = false,
  isDragging = false,
  onToggleSelect,
  onDragHandlePointerDown,
  rowRef,
  orderIndex,
  totalInPlaylist,
  tier = "medium",
  arcRole,
  axes,
  sections,
  availableSections,
  primarySection = null,
  showTierControl = false,
  onPlay,
  onQueueNext,
  onMarkPlayed,
  onEdit,
  onLinkYouTubeUrl,
  onCycleTier,
  onChangeArcRole,
  onChangeSection,
  onTagClick,
  onSectionClick,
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

  function handleSurfaceClick(e: React.MouseEvent<HTMLDivElement>) {
    if (!onToggleSelect) return;
    if (!shouldToggleCardSelection(e.target, e.currentTarget)) return;
    onToggleSelect();
  }

  const cardSurfaceClass = isDragging
    ? "bg-teal-950/60 border-teal-400 ring-2 ring-teal-400/50 shadow-xl relative z-10"
    : isCurrent
      ? "bg-teal-950/35 border-teal-500 shadow-[0_0_15px_rgba(20,184,166,0.12)]"
      : isSelected
        ? "bg-slate-800/80 border-teal-500/70 ring-1 ring-teal-500/25"
        : !playable
          ? "bg-slate-900/75 border-slate-800/90 hover:border-amber-600/50"
          : "bg-slate-900/90 border-slate-800 hover:border-slate-600";

  if (viewMode === "list") {
    return (
      <div
        ref={rowRef}
        draggable={onDragHandlePointerDown ? false : draggable}
        onDragStart={onDragHandlePointerDown ? undefined : onDragStart}
        onDragOver={onDragHandlePointerDown ? undefined : onDragOver}
        onDrop={onDragHandlePointerDown ? undefined : onDrop}
        onClick={handleSurfaceClick}
        aria-expanded={isSelected}
        className={`group flex flex-col px-2.5 py-1.5 rounded border transition-colors font-mono ${
          onToggleSelect ? "cursor-pointer" : ""
        } ${cardSurfaceClass}`}
      >
        <div className="flex items-center justify-between gap-2 min-w-0">
          <div className="flex items-center gap-2 flex-1 min-w-0">
            {isPlaylistOrderMode && (
              <div className="flex items-center gap-1 shrink-0 text-slate-500">
                {onDragHandlePointerDown ? (
                  <button
                    type="button"
                    onPointerDown={onDragHandlePointerDown}
                    title="Drag to reorder"
                    aria-label={`Drag to reorder ${album.title}`}
                    className={`p-1 -ml-1 rounded touch-none select-none transition-colors ${
                      isDragging
                        ? "cursor-grabbing text-teal-300 bg-teal-900/60"
                        : "cursor-grab text-slate-500 hover:text-teal-300 hover:bg-slate-800/80"
                    }`}
                  >
                    <GripVertical size={14} />
                  </button>
                ) : draggable ? (
                  <GripVertical
                    size={13}
                    className="cursor-grab active:cursor-grabbing text-slate-600 hover:text-slate-300"
                  />
                ) : null}
                <span className="w-5 text-right text-[10px] font-bold text-slate-500">
                  {String(orderIndex + 1).padStart(2, "0")}
                </span>
              </div>
            )}

            <button
              type="button"
              onClick={playable ? onPlay : onEdit}
              className="relative w-8 h-8 shrink-0 rounded overflow-hidden group/art"
              title={playable ? "Play album" : "Edit / link album"}
            >
              <AlbumArtwork
                coverUrl={album.coverUrl}
                title={album.title}
                artist={album.artist}
                className="w-8 h-8 rounded"
              />
              {playable ? (
                <span className="absolute inset-0 bg-black/50 opacity-0 group-hover/art:opacity-100 flex items-center justify-center transition-opacity">
                  <Play size={13} className="text-white" fill="currentColor" />
                </span>
              ) : (
                <span className="absolute inset-0 bg-amber-950/70 flex items-center justify-center">
                  <Link2 size={12} className="text-amber-300" />
                </span>
              )}
            </button>

            <div className="min-w-0 flex-1 flex items-center gap-1.5">
              <span className="text-xs text-slate-300 truncate select-text">
                {album.artist} -{" "}
                <span className="font-bold text-slate-100">{album.title}</span>
                {album.year ? ` (${album.year})` : ""}
              </span>
              {album.kind && album.kind !== "album" && (
                <span className="px-1 py-px rounded bg-slate-950 border border-slate-700 text-[9px] text-slate-300 uppercase shrink-0">
                  {KIND_LABELS[album.kind]}
                </span>
              )}
              {playable &&
                album.soundcloudUrl &&
                !album.youtubePlaylistId &&
                !album.youtubeVideoId && (
                  <span
                    title="Plays via SoundCloud embed"
                    className="px-1 py-px rounded bg-orange-950/80 border border-orange-600/60 text-[9px] text-orange-300 font-bold uppercase shrink-0"
                  >
                    SC
                  </span>
                )}
              {isCurrent && (
                <span className="px-1.5 py-px rounded bg-teal-700 text-[9px] font-bold uppercase tracking-wider text-white shrink-0">
                  {isPlaying ? "Playing" : "Loaded"}
                </span>
              )}
              {!playable ? (
                <span className="px-1 py-px rounded bg-amber-950/70 border border-amber-700/70 text-[9px] text-amber-300 uppercase shrink-0">
                  Unlinked
                </span>
              ) : album.linkStatus === "error" ? (
                <span
                  title="Embed error reported by YouTube"
                  className="inline-flex items-center gap-0.5 px-1 py-px rounded bg-rose-950 border border-rose-700 text-[9px] text-rose-300 uppercase shrink-0"
                >
                  <AlertTriangle size={9} />
                  Err
                </span>
              ) : stats?.isNeverPlayed ? (
                <span className="px-1 py-px rounded bg-slate-800 border border-slate-700 text-[9px] text-teal-400 uppercase shrink-0">
                  New
                </span>
              ) : (
                stats?.isDusty && (
                  <span
                    title="Unplayed or untouched recently"
                    className="px-1 py-px rounded bg-amber-950/70 border border-amber-700/60 text-[9px] text-amber-300 uppercase shrink-0"
                  >
                    Idle
                  </span>
                )
              )}
            </div>
          </div>

          {/* Clean Row Actions */}
          <div className="flex items-center gap-0.5 shrink-0">
            {playable && (
              <button
                type="button"
                onClick={onPlay}
                title="Play album"
                className="p-1 rounded bg-slate-950/80 border border-slate-800 text-teal-400 hover:text-teal-300 hover:border-teal-600/60"
              >
                <Play size={12} fill="currentColor" />
              </button>
            )}

            {playable && (
              <button
                type="button"
                onClick={onQueueNext}
                title="Queue next in rotation"
                className="p-1 rounded bg-slate-950/80 border border-slate-800 text-slate-400 hover:text-teal-300"
              >
                <ListPlus size={12} />
              </button>
            )}

            {onToggleSelect && (
              <span
                className="pl-1 text-slate-600 group-hover:text-slate-400"
                aria-hidden="true"
              >
                {isSelected ? (
                  <ChevronUp size={13} />
                ) : (
                  <ChevronDown size={13} />
                )}
              </span>
            )}
          </div>
        </div>

        {isSelected && (
          <div className="mt-2">
            <ExpandedAlbumDetails
              album={album}
              playable={playable}
              playLabel={playLabel}
              stats={stats}
              sections={sections}
              safeSourceUrl={safeSourceUrl}
              isPlaylistOrderMode={isPlaylistOrderMode}
              canMoveUp={canMoveUp}
              canMoveDown={canMoveDown}
              tier={tier}
              arcRole={arcRole}
              axes={axes}
              availableSections={availableSections}
              primarySection={primarySection}
              showTierControl={showTierControl}
              showRowControls
              onCycleTier={onCycleTier}
              onChangeArcRole={onChangeArcRole}
              onChangeSection={onChangeSection}
              onSectionClick={onSectionClick}
              onTagClick={onTagClick}
              onMoveUp={onMoveUp}
              onMoveDown={onMoveDown}
              onMoveTop={onMoveTop}
              onMoveBottom={onMoveBottom}
              onEdit={onEdit}
              onMarkPlayed={onMarkPlayed}
              onRemoveFromPlaylist={onRemoveFromPlaylist}
              onLinkYouTubeUrl={onLinkYouTubeUrl}
            />
          </div>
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
      onClick={handleSurfaceClick}
      aria-expanded={isSelected}
      className={`group flex flex-col rounded border overflow-hidden transition-all font-mono ${
        onToggleSelect ? "cursor-pointer" : ""
      } ${cardSurfaceClass}`}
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
          {playable &&
            album.soundcloudUrl &&
            !album.youtubePlaylistId &&
            !album.youtubeVideoId && (
              <span
                title="Plays via SoundCloud embed"
                className="px-1.5 py-0.5 rounded bg-orange-950/90 border border-orange-500/60 text-[9px] font-bold text-orange-200 uppercase"
              >
                SC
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
                : "bg-teal-700/95 border-teal-400 text-white opacity-90 group-hover:opacity-100 group-hover:scale-105"
            }`}
            title={`Play ${album.title}`}
          >
            <Play size={16} fill="currentColor" className="ml-0.5" />
          </button>
        )}
      </div>

      <div className="p-2.5 flex-1 flex flex-col justify-between gap-2">
        <div>
          <div
            className="font-bold text-xs text-slate-100 line-clamp-1"
            title={album.title}
          >
            {album.title}
          </div>
          <p className="text-[11px] text-slate-400 truncate mt-0.5">
            {album.artist}
            {album.year ? ` · ${album.year}` : ""}
          </p>
        </div>

        {isSelected && (
          <ExpandedAlbumDetails
            album={album}
            playable={playable}
            playLabel={playLabel}
            stats={stats}
            sections={sections}
            availableSections={availableSections}
            primarySection={primarySection}
            arcRole={arcRole}
            axes={axes}
            safeSourceUrl={safeSourceUrl}
            isPlaylistOrderMode={isPlaylistOrderMode}
            canMoveUp={canMoveUp}
            canMoveDown={canMoveDown}
            onSectionClick={onSectionClick}
            onTagClick={onTagClick}
            onMoveTop={onMoveTop}
            onMoveBottom={onMoveBottom}
            onChangeSection={onChangeSection}
            onMarkPlayed={onMarkPlayed}
            onLinkYouTubeUrl={onLinkYouTubeUrl}
            compactLinker
          />
        )}

        <div className="pt-1.5 border-t border-slate-800/80 flex items-center justify-between gap-1 text-[10px] text-slate-500">
          <span className="truncate">
            {playable
              ? `${stats?.completedCount ?? 0} plays · ${playLabel}`
              : "Awaiting URL"}
          </span>
          <div className="flex items-center gap-1 shrink-0">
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
