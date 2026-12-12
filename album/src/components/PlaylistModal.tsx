"use client";

import { useState } from "react";
import { Trash2, X } from "lucide-react";
import {
  normalizeTags,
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
  onDelete?: (playlistId: string) => Promise<void>;
}

export function PlaylistModal({
  open,
  editingPlaylist,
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
  const [confirmDelete, setConfirmDelete] = useState(false);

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

          <div className="pt-3 border-t border-slate-800 flex items-center justify-between gap-3">
            {editingPlaylist && onDelete ? (
              confirmDelete ? (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      await onDelete(editingPlaylist.id);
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
                  Delete Playlist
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
                {editingPlaylist ? "Save Playlist" : "Create Playlist"}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
