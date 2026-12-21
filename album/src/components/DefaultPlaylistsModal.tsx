"use client";

import { useEffect, useMemo } from "react";
import { Check, Library, Plus, X } from "lucide-react";
import { buildDefaultLibrary } from "../data/defaultLibrary";
import { SEASON_LABELS, TIME_SLOT_LABELS } from "./shared";

interface DefaultPlaylistsModalProps {
  open: boolean;
  existingPlaylistIds: Set<string>;
  onAddDefaultPlaylist: (playlistId: string) => void;
  onClose: () => void;
}

export function DefaultPlaylistsModal({
  open,
  existingPlaylistIds,
  onAddDefaultPlaylist,
  onClose,
}: DefaultPlaylistsModalProps) {
  const defaultCatalog = useMemo(() => buildDefaultLibrary(), []);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[70] bg-black/75 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="default-playlists-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl max-h-[85vh] overflow-y-auto bg-slate-900 border border-slate-700 rounded-lg shadow-2xl font-mono text-slate-200"
      >
        <div className="sticky top-0 z-10 bg-slate-900/95 backdrop-blur px-5 py-4 border-b border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <Library size={18} className="text-teal-400 shrink-0" />
            <h2
              id="default-playlists-title"
              className="text-sm font-black uppercase tracking-wider text-slate-100"
            >
              Default Playlists ({defaultCatalog.playlists.length})
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-1.5 rounded bg-slate-950 border border-slate-800 text-slate-400 hover:text-white hover:border-slate-600"
          >
            <X size={16} />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <p className="text-xs font-sans text-slate-300 leading-relaxed">
            Add or restore any built-in starter playlist. Albums already in your
            library are reused so your existing edits stay intact.
          </p>

          <div className="space-y-3">
            {defaultCatalog.playlists.map((pl) => {
              const alreadyAdded = existingPlaylistIds.has(pl.id);
              const sectionCount = pl.sectionOrder?.length ?? 0;

              return (
                <div
                  key={pl.id}
                  className={`p-4 rounded border flex items-start justify-between gap-4 ${
                    alreadyAdded
                      ? "bg-slate-950/60 border-slate-800"
                      : "bg-slate-950/90 border-slate-700 hover:border-teal-500/60"
                  }`}
                >
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-slate-100">
                        {pl.name}
                      </span>
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-900 border border-slate-800 text-teal-300">
                        {pl.albumIds.length} albums
                      </span>
                      {sectionCount > 0 && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-900 border border-slate-800 text-slate-400">
                          {sectionCount} sections
                        </span>
                      )}
                      {pl.timeSlot && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-900 border border-slate-800 text-slate-400 uppercase">
                          {TIME_SLOT_LABELS[pl.timeSlot]}
                        </span>
                      )}
                      {pl.season && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-900 border border-slate-800 text-teal-300/90 uppercase">
                          {SEASON_LABELS[pl.season]}
                        </span>
                      )}
                    </div>

                    {pl.description && (
                      <p className="text-xs font-sans text-slate-400 leading-relaxed line-clamp-2">
                        {pl.description}
                      </p>
                    )}

                    {pl.tags.length > 0 && (
                      <div className="flex flex-wrap gap-1 pt-0.5">
                        {pl.tags.slice(0, 6).map((tag) => (
                          <span
                            key={tag}
                            className="text-[10px] px-1.5 py-0.5 rounded bg-slate-900 border border-slate-800 text-teal-400/90"
                          >
                            #{tag}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="shrink-0 pt-0.5">
                    {alreadyAdded ? (
                      <span
                        title="Already in your library"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-slate-900 border border-slate-700 text-[10px] font-bold uppercase text-slate-400"
                      >
                        <Check size={12} className="text-teal-400" />
                        Added
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onAddDefaultPlaylist(pl.id)}
                        aria-label={`Add ${pl.name} default playlist`}
                        title={`Add ${pl.name} to your playlists`}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-teal-700 hover:bg-teal-600 border border-teal-400 text-[11px] font-bold uppercase text-white transition-colors"
                      >
                        <Plus size={13} />
                        Add
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="px-5 py-3 border-t border-slate-800 bg-slate-950/60 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold uppercase tracking-wider border border-slate-700"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
