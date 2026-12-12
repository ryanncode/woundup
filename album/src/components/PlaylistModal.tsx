"use client";

import { useMemo, useState } from "react";
import { Trash2, X } from "lucide-react";
import { getPlaylistDeletionImpact } from "../rotation/filter";
import {
  normalizeTags,
  type AlbumRecord,
  type GenrePlaylist,
  type RotationMode,
  type SeasonSlot,
  type TimeSlot,
} from "../types/schema";
import {
  ROTATION_MODE_META,
  SEASON_LABELS,
  TIME_SLOT_LABELS,
} from "./shared";

interface PlaylistModalProps {
  open: boolean;
  editingPlaylist: GenrePlaylist | null;
  playlists?: GenrePlaylist[];
  albums?: AlbumRecord[];
  initialConfirmDelete?: boolean;
  onClose: () => void;
  onSave: (payload: {
    id?: string;
    name: string;
    description: string;
    tags: string[];
    rotationMode: RotationMode;
    timeSlot?: TimeSlot;
    season?: SeasonSlot;
  }) => Promise<void>;
  onDelete?: (
    playlistId: string,
    options?: { removeOrphanedAlbums?: boolean },
  ) => Promise<void>;
}

export function PlaylistModal({
  open,
  editingPlaylist,
  playlists = [],
  albums = [],
  initialConfirmDelete = false,
  onClose,
  onSave,
  onDelete,
}: PlaylistModalProps) {
  const [name, setName] = useState(editingPlaylist?.name ?? "");
  const [description, setDescription] = useState(
    editingPlaylist?.description ?? "",
  );
  const [tagsInput, setTagsInput] = useState(
    editingPlaylist?.tags.join(", ") ?? "",
  );
  const [rotationMode, setRotationMode] = useState<RotationMode>(
    editingPlaylist?.rotationMode ?? "sequential",
  );
  const [timeSlot, setTimeSlot] = useState<TimeSlot | "">(
    editingPlaylist?.timeSlot ?? "",
  );
  const [season, setSeason] = useState<SeasonSlot | "">(
    editingPlaylist?.season ?? "",
  );
  const [confirmDelete, setConfirmDelete] = useState(
    Boolean(initialConfirmDelete),
  );
  const [removeOrphanedAlbums, setRemoveOrphanedAlbums] = useState(false);

  const deletionImpact = useMemo(() => {
    if (!editingPlaylist) {
      return { exclusiveAlbums: [], sharedAlbums: [] };
    }
    return getPlaylistDeletionImpact(editingPlaylist, playlists, albums);
  }, [editingPlaylist, playlists, albums]);

  if (!open) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    await onSave({
      id: editingPlaylist?.id,
      name: name.trim(),
      description: description.trim(),
      tags: normalizeTags(tagsInput.split(/[,\n]+/)),
      rotationMode,
      timeSlot: timeSlot || undefined,
      season: season || undefined,
    });
    onClose();
  }

  return (
    <div className="fixed inset-0 z-[60] bg-black/75 flex items-center justify-center p-4 font-mono">
      <div className="w-full max-w-lg bg-slate-900 border-2 border-slate-700 rounded shadow-2xl max-h-[90vh] flex flex-col">
        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
          <h2 className="text-base font-black uppercase tracking-wider text-slate-100">
            {editingPlaylist ? "Edit Vibe Playlist" : "New Genre / Vibe Playlist"}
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
          <div>
            <label className="block text-[11px] font-bold uppercase text-slate-300 mb-1">
              Playlist Name *
            </label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Rainy Night Dub Techno"
              className="w-full bg-slate-950 border border-slate-700 focus:border-teal-500 rounded px-3 py-2 text-slate-100 focus:outline-none"
              autoFocus
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold uppercase text-slate-300 mb-1">
              Genre / Vibe Description
            </label>
            <textarea
              rows={4}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Describe the sonic mood, pacing, or setting for this rotation..."
              className="w-full bg-slate-950 border border-slate-700 focus:border-teal-500 rounded px-3 py-2 text-slate-100 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold uppercase text-slate-300 mb-1">
              Playlist Tags (comma-separated)
            </label>
            <input
              type="text"
              value={tagsInput}
              onChange={(e) => setTagsInput(e.target.value)}
              placeholder="dub-techno, nocturnal, deep, 128bpm"
              className="w-full bg-slate-950 border border-slate-700 focus:border-teal-500 rounded px-3 py-2 text-slate-100 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-bold uppercase text-slate-300 mb-1">
                Time of Day Slot
              </label>
              <select
                value={timeSlot}
                onChange={(e) => setTimeSlot(e.target.value as TimeSlot | "")}
                className="w-full bg-slate-950 border border-slate-700 rounded px-2.5 py-2 text-slate-200 focus:outline-none focus:border-teal-500"
              >
                <option value="">Any time</option>
                {(Object.keys(TIME_SLOT_LABELS) as TimeSlot[]).map((ts) => (
                  <option key={ts} value={ts}>
                    {TIME_SLOT_LABELS[ts]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-bold uppercase text-slate-300 mb-1">
                Season Slot
              </label>
              <select
                value={season}
                onChange={(e) => setSeason(e.target.value as SeasonSlot | "")}
                className="w-full bg-slate-950 border border-slate-700 rounded px-2.5 py-2 text-slate-200 focus:outline-none focus:border-teal-500"
              >
                <option value="">Any season</option>
                {(Object.keys(SEASON_LABELS) as SeasonSlot[]).map((ss) => (
                  <option key={ss} value={ss}>
                    {SEASON_LABELS[ss]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-bold uppercase text-slate-300 mb-1.5">
              Rotation Mode
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {(Object.keys(ROTATION_MODE_META) as RotationMode[]).map((m) => {
                const meta = ROTATION_MODE_META[m];
                const active = rotationMode === m;
                return (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setRotationMode(m)}
                    className={`text-left p-2.5 rounded border transition-colors ${
                      active
                        ? "bg-teal-950/60 border-teal-500 text-teal-200"
                        : "bg-slate-950 border-slate-800 text-slate-400 hover:border-slate-600"
                    }`}
                  >
                    <div className="font-bold text-[11px] uppercase">
                      {meta.label}
                    </div>
                    <div className="text-[10px] opacity-75 mt-0.5">
                      {meta.hint}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="pt-3 border-t border-slate-800">
            {editingPlaylist && onDelete && confirmDelete ? (
              <div className="p-3.5 rounded bg-rose-950/35 border border-rose-700/60 space-y-3">
                <div className="space-y-1">
                  <div className="font-bold text-rose-200 uppercase">
                    Delete playlist &ldquo;{editingPlaylist.name}&rdquo;?
                  </div>
                  {deletionImpact.exclusiveAlbums.length > 0 ? (
                    <p className="text-[11px] text-slate-300">
                      {deletionImpact.exclusiveAlbums.length} album
                      {deletionImpact.exclusiveAlbums.length === 1 ? "" : "s"}{" "}
                      {deletionImpact.exclusiveAlbums.length === 1 ? "is" : "are"}{" "}
                      only in this playlist
                      {deletionImpact.sharedAlbums.length > 0
                        ? ` (${deletionImpact.sharedAlbums.length} shared with other playlists will remain)`
                        : ""}
                      .
                    </p>
                  ) : deletionImpact.sharedAlbums.length > 0 ? (
                    <p className="text-[11px] text-slate-300">
                      All {deletionImpact.sharedAlbums.length} album
                      {deletionImpact.sharedAlbums.length === 1 ? "" : "s"} in
                      this playlist also belong to other playlists and will stay
                      in your library.
                    </p>
                  ) : (
                    <p className="text-[11px] text-slate-400">
                      This playlist currently has no albums.
                    </p>
                  )}
                </div>

                {deletionImpact.exclusiveAlbums.length > 0 && (
                  <div className="space-y-1.5">
                    <label className="flex items-start gap-2 cursor-pointer text-slate-200">
                      <input
                        type="checkbox"
                        checked={removeOrphanedAlbums}
                        onChange={(e) =>
                          setRemoveOrphanedAlbums(e.target.checked)
                        }
                        className="mt-0.5 accent-rose-500"
                      />
                      <span>
                        Also remove {deletionImpact.exclusiveAlbums.length}{" "}
                        album
                        {deletionImpact.exclusiveAlbums.length === 1
                          ? ""
                          : "s"}{" "}
                        from library not in any other playlists
                      </span>
                    </label>
                    <p className="text-[10px] text-slate-400 pl-5 truncate">
                      {deletionImpact.exclusiveAlbums
                        .slice(0, 3)
                        .map((a) => `${a.artist} — ${a.title}`)
                        .join(" · ")}
                      {deletionImpact.exclusiveAlbums.length > 3
                        ? ` · +${deletionImpact.exclusiveAlbums.length - 3} more`
                        : ""}
                    </p>
                  </div>
                )}

                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    className="px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold uppercase"
                  >
                    Keep Playlist
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await onDelete(editingPlaylist.id, {
                        removeOrphanedAlbums,
                      });
                      onClose();
                    }}
                    className="px-3.5 py-1.5 rounded bg-rose-600 hover:bg-rose-500 text-white font-bold uppercase"
                  >
                    Confirm Delete
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-3">
                {editingPlaylist && onDelete ? (
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(true)}
                    className="inline-flex items-center gap-1.5 text-rose-400 hover:text-rose-300"
                  >
                    <Trash2 size={13} />
                    Delete Playlist
                  </button>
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
                    {editingPlaylist ? "Save Playlist" : "Create Playlist"}
                  </button>
                </div>
              </div>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
