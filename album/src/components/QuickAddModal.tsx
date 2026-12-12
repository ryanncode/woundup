"use client";

import { useMemo, useState } from "react";
import { Loader2, Sparkles, Trash2, X } from "lucide-react";
import type { AlbumRecord, GenrePlaylist } from "../types/schema";
import { normalizeTags } from "../types/schema";
import { fetchYouTubeMetadata } from "../youtube/metadata";
import { parseYouTubeInput } from "../youtube/urlParser";

interface QuickAddModalProps {
  open: boolean;
  editingAlbum: AlbumRecord | null;
  playlists: GenrePlaylist[];
  defaultPlaylistId: string | null;
  existingTags: string[];
  youtubeApiKey?: string;
  onClose: () => void;
  onSave: (
    payload: {
      id?: string;
      title: string;
      artist: string;
      year?: number;
      youtubePlaylistId?: string;
      youtubeVideoId?: string;
      sourceUrl: string;
      coverUrl?: string;
      tags: string[];
      notes?: string;
      trackCount?: number;
      durationSeconds?: number;
    },
    assignPlaylistIds: string[],
  ) => Promise<void>;
  onDelete?: (albumId: string) => Promise<void>;
}

export function QuickAddModal({
  open,
  editingAlbum,
  playlists,
  defaultPlaylistId,
  existingTags,
  youtubeApiKey,
  onClose,
  onSave,
  onDelete,
}: QuickAddModalProps) {
  const initialSelectedPlaylists = useMemo(() => {
    if (editingAlbum) {
      return playlists
        .filter((p) => p.albumIds.includes(editingAlbum.id))
        .map((p) => p.id);
    }
    return defaultPlaylistId ? [defaultPlaylistId] : [];
  }, [editingAlbum, playlists, defaultPlaylistId]);

  const [urlInput, setUrlInput] = useState(editingAlbum?.sourceUrl ?? "");
  const [title, setTitle] = useState(editingAlbum?.title ?? "");
  const [artist, setArtist] = useState(editingAlbum?.artist ?? "");
  const [year, setYear] = useState(
    editingAlbum?.year ? String(editingAlbum.year) : "",
  );
  const [coverUrl, setCoverUrl] = useState(editingAlbum?.coverUrl ?? "");
  const [tagsInput, setTagsInput] = useState(
    editingAlbum?.tags.join(", ") ?? "",
  );
  const [notes, setNotes] = useState(editingAlbum?.notes ?? "");
  const [trackCount, setTrackCount] = useState<number | undefined>(
    editingAlbum?.trackCount,
  );
  const [durationSeconds, setDurationSeconds] = useState<number | undefined>(
    editingAlbum?.durationSeconds,
  );
  const [selectedPlaylists, setSelectedPlaylists] = useState<string[]>(
    initialSelectedPlaylists,
  );
  const [fetching, setFetching] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  if (!open) return null;

  const parsedUrl = parseYouTubeInput(urlInput);

  async function handleFetchMetadata() {
    setErrorMessage(null);
    setStatusMessage(null);
    if (!parsedUrl) {
      setErrorMessage(
        "Paste a valid YouTube / YouTube Music URL or OLAK5uy_ playlist ID first.",
      );
      return;
    }

    setFetching(true);
    try {
      const meta = await fetchYouTubeMetadata(parsedUrl, youtubeApiKey);
      if (meta.title && !title.trim()) setTitle(meta.title);
      else if (meta.title) setTitle(meta.title);
      if (meta.artist) setArtist(meta.artist);
      if (meta.coverUrl) setCoverUrl(meta.coverUrl);
      if (meta.trackCount) setTrackCount(meta.trackCount);
      if (meta.durationSeconds) setDurationSeconds(meta.durationSeconds);

      setStatusMessage(
        meta.warning ??
          `Loaded metadata via ${meta.source === "youtube-data-api" ? "YouTube Data API" : "oEmbed"}.`,
      );
    } finally {
      setFetching(false);
    }
  }

  function toggleSuggestedTag(tag: string) {
    const current = normalizeTags(tagsInput.split(/[,\n]+/));
    const exists = current.includes(tag);
    const next = exists
      ? current.filter((t) => t !== tag)
      : [...current, tag];
    setTagsInput(next.join(", "));
  }

  function togglePlaylist(plId: string) {
    setSelectedPlaylists((prev) =>
      prev.includes(plId) ? prev.filter((id) => id !== plId) : [...prev, plId],
    );
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMessage(null);

    const ytPlaylistId =
      parsedUrl?.youtubePlaylistId ?? editingAlbum?.youtubePlaylistId;
    const ytVideoId = parsedUrl?.youtubeVideoId ?? editingAlbum?.youtubeVideoId;
    const sourceUrl =
      parsedUrl?.sourceUrl ?? editingAlbum?.sourceUrl ?? urlInput.trim();

    if (!ytPlaylistId && !ytVideoId) {
      setErrorMessage(
        "Enter a valid YouTube Music album URL (OLAK5uy_...), playlist URL, or video URL.",
      );
      return;
    }

    if (!title.trim()) {
      setErrorMessage("Album title is required.");
      return;
    }

    const parsedYear = year.trim() ? Number(year.trim()) : undefined;

    await onSave(
      {
        id: editingAlbum?.id,
        title: title.trim(),
        artist: artist.trim() || "Unknown Artist",
        year:
          parsedYear && Number.isFinite(parsedYear) ? parsedYear : undefined,
        youtubePlaylistId: ytPlaylistId,
        youtubeVideoId: ytVideoId,
        sourceUrl,
        coverUrl: coverUrl.trim() || undefined,
        tags: normalizeTags(tagsInput.split(/[,\n]+/)),
        notes: notes.trim() || undefined,
        trackCount,
        durationSeconds,
      },
      selectedPlaylists,
    );
    onClose();
  }

  return (
    <div className="fixed inset-0 z-[60] bg-black/75 flex items-center justify-center p-4 font-mono">
      <div className="w-full max-w-xl bg-slate-900 border-2 border-slate-700 rounded shadow-2xl max-h-[90vh] flex flex-col">
        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
          <h2 className="text-base font-black uppercase tracking-wider text-slate-100">
            {editingAlbum ? "Edit Album" : "Add YouTube Album"}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-slate-400 hover:text-white"
          >
            <X size={18} />
          </button>
        </div>

        <form
          onSubmit={handleSubmit}
          className="p-5 overflow-y-auto space-y-4 text-xs"
        >
          {/* YouTube URL Input */}
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-300 mb-1.5">
              YouTube / YouTube Music Album URL or ID
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder="https://music.youtube.com/playlist?list=OLAK5uy_... or video URL"
                className="flex-1 bg-slate-950 border border-slate-700 focus:border-teal-500 rounded px-3 py-2 text-slate-100 placeholder-slate-600 focus:outline-none"
              />
              <button
                type="button"
                onClick={handleFetchMetadata}
                disabled={fetching || !parsedUrl}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-teal-300 border border-slate-700 font-bold uppercase shrink-0"
              >
                {fetching ? (
                  <Loader2 size={13} className="animate-spin" />
                ) : (
                  <Sparkles size={13} />
                )}
                Fetch Info
              </button>
            </div>
            {parsedUrl && (
              <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[10px] text-teal-400">
                {parsedUrl.youtubePlaylistId && (
                  <span className="px-1.5 py-0.5 rounded bg-teal-950/70 border border-teal-700/50">
                    Playlist: {parsedUrl.youtubePlaylistId}
                  </span>
                )}
                {parsedUrl.youtubeVideoId && (
                  <span className="px-1.5 py-0.5 rounded bg-slate-950 border border-slate-700 text-slate-300">
                    Video: {parsedUrl.youtubeVideoId}
                  </span>
                )}
              </div>
            )}
          </div>

          {statusMessage && (
            <div className="px-3 py-2 rounded bg-slate-950 border border-teal-800/60 text-[11px] text-teal-300">
              {statusMessage}
            </div>
          )}

          {errorMessage && (
            <div className="px-3 py-2 rounded bg-rose-950/60 border border-rose-700 text-[11px] text-rose-200">
              {errorMessage}
            </div>
          )}

          {/* Title & Artist */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-bold uppercase text-slate-300 mb-1">
                Album Title *
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
                placeholder="e.g. Substrata"
                className="w-full bg-slate-950 border border-slate-700 focus:border-teal-500 rounded px-3 py-2 text-slate-100 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase text-slate-300 mb-1">
                Artist
              </label>
              <input
                type="text"
                value={artist}
                onChange={(e) => setArtist(e.target.value)}
                placeholder="e.g. Biosphere"
                className="w-full bg-slate-950 border border-slate-700 focus:border-teal-500 rounded px-3 py-2 text-slate-100 focus:outline-none"
              />
            </div>
          </div>

          {/* Year & Cover URL */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] font-bold uppercase text-slate-300 mb-1">
                Year
              </label>
              <input
                type="number"
                value={year}
                onChange={(e) => setYear(e.target.value)}
                placeholder="1997"
                className="w-full bg-slate-950 border border-slate-700 focus:border-teal-500 rounded px-3 py-2 text-slate-100 focus:outline-none"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-[11px] font-bold uppercase text-slate-300 mb-1">
                Cover Art URL
              </label>
              <input
                type="url"
                value={coverUrl}
                onChange={(e) => setCoverUrl(e.target.value)}
                placeholder="https://i.ytimg.com/..."
                className="w-full bg-slate-950 border border-slate-700 focus:border-teal-500 rounded px-3 py-2 text-slate-100 focus:outline-none"
              />
            </div>
          </div>

          {/* Vibe / Genre Tags */}
          <div>
            <label className="block text-[11px] font-bold uppercase text-slate-300 mb-1">
              Genre &amp; Vibe Tags (comma-separated)
            </label>
            <input
              type="text"
              value={tagsInput}
              onChange={(e) => setTagsInput(e.target.value)}
              placeholder="ambient, arctic, late-night, instrumental"
              className="w-full bg-slate-950 border border-slate-700 focus:border-teal-500 rounded px-3 py-2 text-slate-100 focus:outline-none"
            />
            {existingTags.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1">
                {existingTags.slice(0, 14).map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => toggleSuggestedTag(tag)}
                    className="px-1.5 py-0.5 rounded bg-slate-950 border border-slate-800 hover:border-teal-500/60 text-[10px] text-slate-400 hover:text-teal-300"
                  >
                    + {tag}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Notes */}
          <div>
            <label className="block text-[11px] font-bold uppercase text-slate-300 mb-1">
              Notes
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Listening context, pressing notes, or vibe description..."
              className="w-full bg-slate-950 border border-slate-700 focus:border-teal-500 rounded px-3 py-2 text-slate-100 focus:outline-none resize-none"
            />
          </div>

          {/* Playlists assignment */}
          {playlists.length > 0 && (
            <div>
              <label className="block text-[11px] font-bold uppercase text-slate-300 mb-1.5">
                Include in Playlists
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-32 overflow-y-auto">
                {playlists.map((pl) => {
                  const checked = selectedPlaylists.includes(pl.id);
                  return (
                    <label
                      key={pl.id}
                      className={`flex items-center gap-2 px-2.5 py-1.5 rounded border cursor-pointer ${
                        checked
                          ? "bg-teal-950/50 border-teal-500/60 text-teal-200"
                          : "bg-slate-950 border-slate-800 text-slate-400"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => togglePlaylist(pl.id)}
                        className="accent-teal-500"
                      />
                      <span className="truncate">{pl.name}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          {/* Footer Actions */}
          <div className="pt-3 border-t border-slate-800 flex items-center justify-between gap-3">
            {editingAlbum && onDelete ? (
              confirmDelete ? (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      await onDelete(editingAlbum.id);
                      onClose();
                    }}
                    className="px-3 py-1.5 rounded bg-rose-600 hover:bg-rose-500 text-white font-bold uppercase"
                  >
                    Confirm Delete
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    className="px-2 py-1.5 text-slate-400 hover:text-white"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  className="inline-flex items-center gap-1.5 text-rose-400 hover:text-rose-300"
                >
                  <Trash2 size={13} />
                  Delete Album
                </button>
              )
            ) : (
              <span />
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold uppercase"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-5 py-2 rounded bg-teal-600 hover:bg-teal-500 text-white font-bold uppercase border border-teal-400"
              >
                {editingAlbum ? "Save Changes" : "Add Album"}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
