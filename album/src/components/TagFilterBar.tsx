"use client";

import { useState } from "react";
import { BookmarkPlus, Search, SlidersHorizontal, X } from "lucide-react";
import type { TagFacet } from "../rotation/filter";
import type { TagFilterState } from "../store/useAlbumStore";

interface TagFilterBarProps {
  filter: TagFilterState;
  facets: TagFacet[];
  onChangeFilter: (patch: Partial<TagFilterState>) => void;
  onCycleTag: (
    tag: string,
    target?: "includeAll" | "includeAny" | "exclude",
  ) => void;
  onClear: () => void;
  onSaveQuery: (name: string) => Promise<void>;
}

export function TagFilterBar({
  filter,
  facets,
  onChangeFilter,
  onCycleTag,
  onClear,
  onSaveQuery,
}: TagFilterBarProps) {
  const [matrixOpen, setMatrixOpen] = useState(true);
  const [saving, setSaving] = useState(false);
  const [queryName, setQueryName] = useState("");

  const hasActiveTags =
    filter.includeAll.length > 0 ||
    filter.includeAny.length > 0 ||
    filter.exclude.length > 0;
  const hasAnyFilter = hasActiveTags || filter.searchText.trim().length > 0;

  async function handleSaveQuery(e: React.FormEvent) {
    e.preventDefault();
    if (!queryName.trim() || !hasActiveTags) return;
    await onSaveQuery(queryName);
    setQueryName("");
    setSaving(false);
  }

  return (
    <div className="bg-slate-900/90 border border-slate-800 rounded p-3 space-y-3 font-sans">
      {/* Search + Matrix Toggle */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-52">
          <label htmlFor="library-tag-search" className="sr-only">
            Search albums by title, artist, year, tags, notes, or URL
          </label>
          <Search
            size={14}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 pointer-events-none"
          />
          <input
            id="library-tag-search"
            name="libraryTagSearch"
            type="text"
            value={filter.searchText}
            onChange={(e) => onChangeFilter({ searchText: e.target.value })}
            placeholder="Search title, artist, year, tags, notes, or URL..."
            className="w-full bg-slate-950 border border-slate-800 focus:border-teal-500 rounded pl-9 pr-8 py-1.5 text-xs text-slate-100 placeholder-slate-500 focus:outline-none"
          />
          {filter.searchText && (
            <button
              type="button"
              onClick={() => onChangeFilter({ searchText: "" })}
              aria-label="Clear search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
            >
              <X size={13} />
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={() => setMatrixOpen((v) => !v)}
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-bold uppercase tracking-wider border transition-colors ${
            matrixOpen
              ? "bg-slate-800 border-teal-500/50 text-teal-300"
              : "bg-slate-950 border-slate-800 text-slate-400 hover:text-white"
          }`}
        >
          <SlidersHorizontal size={13} />
          Filter Tags ({facets.length})
        </button>

        {hasActiveTags && (
          <button
            type="button"
            onClick={() => setSaving((v) => !v)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-bold uppercase tracking-wider bg-slate-950 hover:bg-slate-800 border border-slate-700 text-slate-300"
          >
            <BookmarkPlus size={13} />
            Save Filter
          </button>
        )}

        {hasAnyFilter && (
          <button
            type="button"
            onClick={onClear}
            className="px-2.5 py-1.5 rounded text-xs text-slate-400 hover:text-white hover:bg-slate-800"
          >
            Clear
          </button>
        )}
      </div>

      {/* Save Autoplaylist inline form */}
      {saving && hasActiveTags && (
        <form
          onSubmit={handleSaveQuery}
          className="flex items-center gap-2 pt-1 border-t border-slate-800"
        >
          <label htmlFor="save-tag-query-name" className="sr-only">
            Saved filter name
          </label>
          <input
            id="save-tag-query-name"
            name="savedQueryName"
            type="text"
            value={queryName}
            onChange={(e) => setQueryName(e.target.value)}
            placeholder="Saved filter name (e.g. Dub Night No Vocal)"
            className="flex-1 bg-slate-950 border border-slate-700 focus:border-teal-500 rounded px-3 py-1.5 text-xs text-white focus:outline-none"
            autoFocus
          />
          <button
            type="submit"
            className="px-3 py-1.5 rounded bg-teal-700 hover:bg-teal-600 text-white text-xs font-bold uppercase"
          >
            Save
          </button>
          <button
            type="button"
            onClick={() => setSaving(false)}
            className="px-2 py-1.5 text-xs text-slate-400 hover:text-white"
          >
            Cancel
          </button>
        </form>
      )}

      {/* Active Boolean Pills */}
      {hasActiveTags && (
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          {filter.includeAll.map((tag) => (
            <button
              key={`and-${tag}`}
              type="button"
              onClick={() => onCycleTag(tag, "includeAll")}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-teal-950 border border-teal-500/60 text-teal-300"
            >
              <span className="font-bold text-[9px] text-teal-400">AND</span>
              {tag}
              <X size={11} />
            </button>
          ))}
          {filter.includeAny.map((tag) => (
            <button
              key={`or-${tag}`}
              type="button"
              onClick={() => onCycleTag(tag, "includeAny")}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-950/60 border border-amber-500/60 text-amber-300"
            >
              <span className="font-bold text-[9px] text-amber-400">OR</span>
              {tag}
              <X size={11} />
            </button>
          ))}
          {filter.exclude.map((tag) => (
            <button
              key={`not-${tag}`}
              type="button"
              onClick={() => onCycleTag(tag, "exclude")}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-950/60 border border-rose-500/60 text-rose-300"
            >
              <span className="font-bold text-[9px] text-rose-400">NOT</span>
              {tag}
              <X size={11} />
            </button>
          ))}
        </div>
      )}

      {/* Tag Matrix */}
      {matrixOpen && facets.length > 0 && (
        <div className="pt-2 border-t border-slate-800 space-y-2">
          <div className="flex items-center justify-between text-[10px] text-slate-500 uppercase tracking-wider">
            <span>Click tag to cycle: AND → OR → NOT → Off</span>
          </div>
          <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto pr-1">
            {facets.map(({ tag, count }) => {
              const isAnd = filter.includeAll.includes(tag);
              const isOr = filter.includeAny.includes(tag);
              const isNot = filter.exclude.includes(tag);

              let cls =
                "bg-slate-950 border-slate-800 text-slate-400 hover:border-slate-600 hover:text-slate-200";
              let prefix = "";
              if (isAnd) {
                cls = "bg-teal-950/80 border-teal-500 text-teal-300";
                prefix = "+ ";
              } else if (isOr) {
                cls = "bg-amber-950/70 border-amber-500 text-amber-300";
                prefix = "~ ";
              } else if (isNot) {
                cls =
                  "bg-rose-950/70 border-rose-500 text-rose-300 line-through";
                prefix = "- ";
              }

              return (
                <button
                  key={tag}
                  type="button"
                  onClick={() => onCycleTag(tag)}
                  className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded border text-[11px] transition-colors ${cls}`}
                >
                  <span>
                    {prefix}
                    {tag}
                  </span>
                  <span className="text-[9px] opacity-60">{count}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
