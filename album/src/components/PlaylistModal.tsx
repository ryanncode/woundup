"use client";

import { useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2, X } from "lucide-react";
import {
  BACK_CATALOGUE_LABEL,
  getOrderedPlaylistSections,
  getPlaylistDeletionImpact,
} from "../rotation/filter";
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
    sectionOrder?: string[];
    sectionRenames?: Record<string, string>;
    removedSections?: string[];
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
  const initialSections = useMemo(
    () =>
      editingPlaylist
        ? getOrderedPlaylistSections(editingPlaylist, albums)
        : [],
    [editingPlaylist, albums],
  );
  const [sectionDrafts, setSectionDrafts] = useState<
    Array<{ id: string; originalName: string | null; name: string }>
  >(() =>
    initialSections.map((sec, idx) => ({
      id: `orig-${idx}-${sec}`,
      originalName: sec,
      name: sec,
    })),
  );
  const [newSectionInput, setNewSectionInput] = useState("");
  const [sectionError, setSectionError] = useState<string | null>(null);
  const nextDraftSeqRef = useRef(0);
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

  const removedOriginalCount = useMemo(() => {
    if (!editingPlaylist) return 0;
    const keptOrig = new Set(
      sectionDrafts
        .map((d) => d.originalName)
        .filter((n): n is string => Boolean(n)),
    );
    return initialSections.filter((s) => !keptOrig.has(s)).length;
  }, [editingPlaylist, initialSections, sectionDrafts]);

  if (!open) return null;

  function handleAddSection() {
    const trimmed = newSectionInput.trim();
    if (!trimmed) return;
    if (
      sectionDrafts.some(
        (d) => d.name.trim().toLowerCase() === trimmed.toLowerCase(),
      )
    ) {
      setSectionError(`Sub section "${trimmed}" already exists.`);
      return;
    }
    setSectionError(null);
    nextDraftSeqRef.current += 1;
    const id = `new-${nextDraftSeqRef.current}`;
    // Prepend new sub sections at the top so they are easy to find during creation
    setSectionDrafts((prev) => [
      { id, originalName: null, name: trimmed },
      ...prev,
    ]);
    setNewSectionInput("");
  }

  function handleMoveSectionDraft(index: number, direction: "up" | "down") {
    const target = direction === "up" ? index - 1 : index + 1;
    if (target < 0 || target >= sectionDrafts.length) return;
    setSectionDrafts((prev) => {
      const next = [...prev];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;

    const sectionOrder: string[] = [];
    const seenNames = new Set<string>();
    const sectionRenames: Record<string, string> = {};
    const survivingOriginals = new Set<string>();

    for (const draft of sectionDrafts) {
      const cleaned = draft.name.trim();
      if (!cleaned) continue;
      if (!seenNames.has(cleaned)) {
        seenNames.add(cleaned);
        sectionOrder.push(cleaned);
      }
      if (draft.originalName) {
        survivingOriginals.add(draft.originalName);
        if (cleaned !== draft.originalName) {
          sectionRenames[draft.originalName] = cleaned;
        }
      }
    }

    const removedSections = initialSections.filter(
      (orig) => !survivingOriginals.has(orig),
    );

    await onSave({
      id: editingPlaylist?.id,
      name: name.trim(),
      description: description.trim(),
      tags: normalizeTags(tagsInput.split(/[,\n]+/)),
      rotationMode,
      sectionOrder,
      ...(Object.keys(sectionRenames).length > 0 ? { sectionRenames } : {}),
      ...(removedSections.length > 0 ? { removedSections } : {}),
      timeSlot: timeSlot || undefined,
      season: season || undefined,
    });
    onClose();
  }

  return (
    <div className="fixed inset-0 z-[60] bg-black/75 flex items-center justify-center p-4 font-mono">
      <div className="w-full max-w-5xl bg-slate-900 border-2 border-slate-700 rounded shadow-2xl max-h-[90vh] flex flex-col">
        <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between shrink-0">
          <h2 className="text-base font-black uppercase tracking-wider text-slate-100">
            {editingPlaylist ? "Edit Playlist" : "New Playlist"}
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
          className="flex flex-col flex-1 min-h-0 text-xs"
        >
          <div className="p-5 overflow-y-auto space-y-4 flex-1 min-h-0">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
              {/* Left Column: Core Metadata */}
              <div className="space-y-3.5">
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
                    Description &amp; Vibe Notes
                  </label>
                  <textarea
                    rows={6}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Describe the sonic mood, pacing, or setting for this rotation..."
                    className="w-full bg-slate-950 border border-slate-700 focus:border-teal-500 rounded px-3 py-2 text-slate-100 focus:outline-none resize-y"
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
                      onChange={(e) =>
                        setTimeSlot(e.target.value as TimeSlot | "")
                      }
                      className="w-full bg-slate-950 border border-slate-700 rounded px-2.5 py-2 text-slate-200 focus:outline-none focus:border-teal-500"
                    >
                      <option value="">Any time</option>
                      {(Object.keys(TIME_SLOT_LABELS) as TimeSlot[]).map(
                        (ts) => (
                          <option key={ts} value={ts}>
                            {TIME_SLOT_LABELS[ts]}
                          </option>
                        ),
                      )}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold uppercase text-slate-300 mb-1">
                      Season Slot
                    </label>
                    <select
                      value={season}
                      onChange={(e) =>
                        setSeason(e.target.value as SeasonSlot | "")
                      }
                      className="w-full bg-slate-950 border border-slate-700 rounded px-2.5 py-2 text-slate-200 focus:outline-none focus:border-teal-500"
                    >
                      <option value="">Any season</option>
                      {(Object.keys(SEASON_LABELS) as SeasonSlot[]).map(
                        (ss) => (
                          <option key={ss} value={ss}>
                            {SEASON_LABELS[ss]}
                          </option>
                        ),
                      )}
                    </select>
                  </div>
                </div>
              </div>

              {/* Right Column: Sub Sections Manager */}
              <div className="p-3.5 rounded bg-slate-950/70 border border-slate-800 space-y-2.5 flex flex-col">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-[11px] font-bold uppercase text-slate-300">
                    Sub Sections ({sectionDrafts.length})
                  </label>
                  <span className="text-[10px] text-slate-500">
                    New sub sections are added at the top
                  </span>
                </div>

                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={newSectionInput}
                    onChange={(e) => {
                      setNewSectionInput(e.target.value);
                      if (sectionError) setSectionError(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        handleAddSection();
                      }
                    }}
                    placeholder="New sub section name..."
                    className="flex-1 min-w-0 bg-slate-900 border border-slate-700 focus:border-teal-500 rounded px-2.5 py-1.5 text-slate-100 placeholder-slate-600 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleAddSection}
                    disabled={!newSectionInput.trim()}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-teal-600 hover:bg-teal-500 disabled:opacity-40 text-white font-bold uppercase text-[10px] border border-teal-400 shrink-0"
                  >
                    <Plus size={12} />
                    Add
                  </button>
                </div>

                {sectionError && (
                  <p className="text-[10px] text-rose-300">{sectionError}</p>
                )}

                {sectionDrafts.length > 0 ? (
                  <div className="space-y-1.5 max-h-60 overflow-y-auto pr-0.5">
                    {sectionDrafts.map((draft, idx) => (
                      <div key={draft.id} className="flex items-center gap-1">
                        <input
                          type="text"
                          value={draft.name}
                          onChange={(e) => {
                            const nextVal = e.target.value;
                            setSectionDrafts((prev) =>
                              prev.map((d) =>
                                d.id === draft.id ? { ...d, name: nextVal } : d,
                              ),
                            );
                            if (sectionError) setSectionError(null);
                          }}
                          aria-label={`Sub section ${idx + 1} name`}
                          className="flex-1 min-w-0 bg-slate-900 border border-slate-800 focus:border-teal-500 rounded px-2 py-1 text-[11px] text-slate-100 focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => handleMoveSectionDraft(idx, "up")}
                          disabled={idx === 0}
                          title="Move sub section up"
                          aria-label={`Move ${draft.name} up`}
                          className="p-1 rounded bg-slate-900 border border-slate-800 text-slate-400 hover:text-white disabled:opacity-30 shrink-0"
                        >
                          <ArrowUp size={12} />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleMoveSectionDraft(idx, "down")}
                          disabled={idx === sectionDrafts.length - 1}
                          title="Move sub section down"
                          aria-label={`Move ${draft.name} down`}
                          className="p-1 rounded bg-slate-900 border border-slate-800 text-slate-400 hover:text-white disabled:opacity-30 shrink-0"
                        >
                          <ArrowDown size={12} />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setSectionDrafts((prev) =>
                              prev.filter((d) => d.id !== draft.id),
                            )
                          }
                          title="Remove sub section"
                          aria-label={`Remove ${draft.name}`}
                          className="p-1 rounded bg-slate-900 border border-slate-800 text-slate-400 hover:text-rose-400 shrink-0"
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="py-6 text-center text-[11px] text-slate-500 border border-dashed border-slate-800 rounded">
                    No sub sections yet. Add one above to group albums.
                  </p>
                )}

                <div className="pt-2 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-500">
                  <span>{BACK_CATALOGUE_LABEL} (always last)</span>
                  <span>
                    {removedOriginalCount > 0
                      ? `${removedOriginalCount} removed -> moves albums to ${BACK_CATALOGUE_LABEL}`
                      : "Unassigned albums appear here"}
                  </span>
                </div>
              </div>
            </div>

            {/* Rotation Mode (3x3 grid across full width) */}
            <div>
              <label className="block text-[11px] font-bold uppercase text-slate-300 mb-1.5">
                Rotation Mode
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {(Object.keys(ROTATION_MODE_META) as RotationMode[]).map(
                  (m) => {
                    const meta = ROTATION_MODE_META[m];
                    const active = rotationMode === m;
                    return (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setRotationMode(m)}
                        className={`text-left p-2 rounded border transition-colors ${
                          active
                            ? "bg-teal-950/60 border-teal-500 text-teal-200"
                            : "bg-slate-950 border-slate-800 text-slate-400 hover:border-slate-600"
                        }`}
                      >
                        <div className="font-bold text-[11px] uppercase leading-tight">
                          {meta.label}
                        </div>
                        <div className="text-[10px] opacity-75 mt-0.5 leading-snug">
                          {meta.hint}
                        </div>
                      </button>
                    );
                  },
                )}
              </div>
            </div>
          </div>

          <div className="px-5 py-3.5 border-t border-slate-800 bg-slate-900 shrink-0 rounded-b">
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
