"use client";

import { useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Check,
  Copy,
  Download,
  FileCode2,
  Plus,
  RotateCcw,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import {
  BACK_CATALOGUE_LABEL,
  getOrderedPlaylistSections,
  getPlaylistDeletionImpact,
  reorderPlaylistBySectionOrder,
} from "../rotation/filter";
import {
  buildSinglePlaylistDocument,
  parseSinglePlaylistText,
  serializeLibrary,
  type LibraryFormat,
  type MergeSummary,
  type SinglePlaylistImportMode,
} from "../sync/codec";
import {
  normalizeTags,
  type AlbumRecord,
  type GenrePlaylist,
  type LibraryDocument,
  type RotationMode,
  type SeasonSlot,
  type TimeSlot,
} from "../types/schema";
import {
  ROTATION_MODE_META,
  SEASON_LABELS,
  TIME_SLOT_LABELS,
  useDialogFocusTrap,
} from "./shared";

const ORDERED_ARC_MODES: RotationMode[] = [
  "sequential",
  "energy-arc",
  "energy-ramp",
  "sonic-drift",
  "chronological",
];

const DISCOVERY_RADIO_MODES: RotationMode[] = [
  "shuffle",
  "dusty-first",
  "least-played",
  "weighted-ab",
];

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
  onImportPlaylistDocument?: (
    targetPlaylistId: string,
    doc: LibraryDocument,
    mode: SinglePlaylistImportMode,
  ) => Promise<{ updatedPlaylist: GenrePlaylist; summary: MergeSummary }>;
}

function slugifyFilePart(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || "playlist";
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
  onImportPlaylistDocument,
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
  const [activeTab, setActiveTab] = useState<"details" | "data">("details");
  const [dataFormat, setDataFormat] = useState<LibraryFormat>("yaml");
  const [dataText, setDataText] = useState("");
  const [dataDirty, setDataDirty] = useState(false);
  const [importMode, setImportMode] =
    useState<SinglePlaylistImportMode>("replace-playlist");
  const [dataError, setDataError] = useState<string | null>(null);
  const [dataWarnings, setDataWarnings] = useState<string[]>([]);
  const [copiedData, setCopiedData] = useState(false);
  const [applyingImport, setApplyingImport] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);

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

  useDialogFocusTrap(open, dialogRef, onClose);

  if (!open) return null;

  function buildDraftPlaylistSnapshot(): GenrePlaylist | null {
    if (!editingPlaylist) return null;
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

    const removedSet = new Set(
      initialSections.filter((orig) => !survivingOriginals.has(orig)),
    );
    let nextAlbumSections = editingPlaylist.albumSections;
    if (
      editingPlaylist.albumSections &&
      (Object.keys(sectionRenames).length > 0 || removedSet.size > 0)
    ) {
      const rewritten: Record<string, string[]> = {};
      for (const [albumId, secs] of Object.entries(
        editingPlaylist.albumSections,
      )) {
        const mapped = Array.from(
          new Set(
            secs
              .filter((s) => !removedSet.has(s))
              .map((s) => (sectionRenames[s] ?? s).trim())
              .filter(Boolean),
          ),
        );
        if (mapped.length > 0) rewritten[albumId] = mapped;
      }
      nextAlbumSections =
        Object.keys(rewritten).length > 0 ? rewritten : undefined;
    }

    const baseDraft: GenrePlaylist = {
      ...editingPlaylist,
      name: name.trim() || editingPlaylist.name,
      description: description.trim(),
      tags: normalizeTags(tagsInput.split(/[,\n]+/)),
      rotationMode,
      sectionOrder: sectionOrder.length > 0 ? sectionOrder : undefined,
      albumSections: nextAlbumSections,
      timeSlot: timeSlot || undefined,
      season: season || undefined,
    };

    return {
      ...baseDraft,
      albumIds: reorderPlaylistBySectionOrder(
        editingPlaylist.albumIds,
        baseDraft,
        sectionOrder,
      ),
    };
  }

  function exportCurrentDraft(format: LibraryFormat): string {
    const draft = buildDraftPlaylistSnapshot();
    if (!draft) return "";
    return serializeLibrary(buildSinglePlaylistDocument(draft, albums), format);
  }

  function handleOpenDataTab() {
    setActiveTab("data");
    setDataError(null);
    setDataWarnings([]);
    if (!dataDirty) {
      setDataText(exportCurrentDraft(dataFormat));
    }
  }

  function handleFormatChange(nextFormat: LibraryFormat) {
    setDataFormat(nextFormat);
    setDataError(null);
    setDataWarnings([]);
    if (!dataDirty) {
      setDataText(exportCurrentDraft(nextFormat));
      return;
    }
    try {
      const parsed = parseSinglePlaylistText(dataText, "auto");
      setDataText(serializeLibrary(parsed.document, nextFormat));
      setDataWarnings(parsed.warnings);
    } catch {
      // Keep user's pasted text intact if it is mid-edit or temporarily invalid
    }
  }

  function handleResetDataText() {
    setDataText(exportCurrentDraft(dataFormat));
    setDataDirty(false);
    setDataError(null);
    setDataWarnings([]);
  }

  async function handleCopyData() {
    const text = dataText || exportCurrentDraft(dataFormat);
    if (!text) return;
    await navigator.clipboard.writeText(text);
    setCopiedData(true);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => {
      setCopiedData(false);
      copyTimerRef.current = null;
    }, 1800);
  }

  function handleDownloadData() {
    const text = dataText || exportCurrentDraft(dataFormat);
    if (!text || !editingPlaylist) return;
    const ext = dataFormat === "json" ? "json" : "yaml";
    const mime = dataFormat === "json" ? "application/json" : "text/yaml";
    const blob = new Blob([text], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${slugifyFilePart(name || editingPlaylist.name)}.playlist.${ext}`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleLoadFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const text = await file.text();
    const isJson = file.name.toLowerCase().endsWith(".json");
    if (isJson) setDataFormat("json");
    else if (/\.ya?ml$/i.test(file.name)) setDataFormat("yaml");
    setDataText(text);
    setDataDirty(true);
    setDataError(null);
    setDataWarnings([]);
    try {
      const parsed = parseSinglePlaylistText(text, "auto");
      setDataFormat(parsed.detectedFormat);
      setDataWarnings(parsed.warnings);
    } catch (err) {
      setDataError(err instanceof Error ? err.message : String(err));
    }
  }

  async function handleApplyImport() {
    if (!editingPlaylist || !onImportPlaylistDocument) return;
    setDataError(null);
    setDataWarnings([]);
    let parsed;
    try {
      parsed = parseSinglePlaylistText(dataText, "auto");
    } catch (err) {
      setDataError(err instanceof Error ? err.message : String(err));
      return;
    }

    setApplyingImport(true);
    try {
      await onImportPlaylistDocument(
        editingPlaylist.id,
        parsed.document,
        importMode,
      );
      onClose();
    } catch (err) {
      setDataError(err instanceof Error ? err.message : String(err));
    } finally {
      setApplyingImport(false);
    }
  }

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
    <div
      className="fixed inset-0 z-[60] bg-black/75 flex items-center justify-center p-3 sm:p-4 font-sans"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="playlist-modal-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-5xl bg-slate-900 border-2 border-slate-700 rounded shadow-2xl max-h-[90vh] flex flex-col focus:outline-none"
      >
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-800 space-y-2.5 sm:space-y-0 sm:flex sm:items-center sm:justify-between gap-3 shrink-0">
          <div className="flex items-center justify-between gap-2 min-w-0 sm:flex-1">
            <div className="flex items-center gap-3 min-w-0">
              <h2
                id="playlist-modal-title"
                className="text-base font-bold text-slate-100 truncate"
              >
                {editingPlaylist ? "Edit Playlist" : "New Playlist"}
              </h2>
              {editingPlaylist && onImportPlaylistDocument && (
                <div
                  role="tablist"
                  aria-label="Playlist editor tabs"
                  className="hidden sm:inline-flex items-center gap-0.5 p-0.5 rounded bg-slate-950 border border-slate-800 text-xs shrink-0"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === "details"}
                    onClick={() => setActiveTab("details")}
                    className={`px-2.5 py-1 rounded font-semibold transition-colors ${
                      activeTab === "details"
                        ? "bg-slate-800 text-teal-300"
                        : "text-slate-400 hover:text-white"
                    }`}
                  >
                    Details
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === "data"}
                    onClick={handleOpenDataTab}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded font-semibold transition-colors ${
                      activeTab === "data"
                        ? "bg-slate-800 text-teal-300"
                        : "text-slate-400 hover:text-white"
                    }`}
                  >
                    <FileCode2 size={13} />
                    YAML / JSON
                  </button>
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="p-1.5 rounded text-slate-400 hover:text-white hover:bg-slate-800 shrink-0"
            >
              <X size={18} />
            </button>
          </div>
          {editingPlaylist && onImportPlaylistDocument && (
            <div
              role="tablist"
              aria-label="Playlist editor tabs"
              className="flex sm:hidden items-center gap-1 p-0.5 rounded bg-slate-950 border border-slate-800 text-xs"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "details"}
                onClick={() => setActiveTab("details")}
                className={`flex-1 px-2.5 py-1.5 rounded font-semibold transition-colors ${
                  activeTab === "details"
                    ? "bg-slate-800 text-teal-300"
                    : "text-slate-400 hover:text-white"
                }`}
              >
                Details
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "data"}
                onClick={handleOpenDataTab}
                className={`flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded font-semibold transition-colors ${
                  activeTab === "data"
                    ? "bg-slate-800 text-teal-300"
                    : "text-slate-400 hover:text-white"
                }`}
              >
                <FileCode2 size={13} />
                YAML / JSON
              </button>
            </div>
          )}
        </div>

        {activeTab === "data" && editingPlaylist && onImportPlaylistDocument ? (
          <div className="flex flex-col flex-1 min-h-0 text-xs">
            <div className="p-5 overflow-y-auto space-y-3 flex-1 min-h-0 flex flex-col">
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="inline-flex items-center gap-0.5 p-0.5 rounded bg-slate-950 border border-slate-800">
                    {(["yaml", "json"] as const).map((fmt) => (
                      <button
                        key={fmt}
                        type="button"
                        onClick={() => handleFormatChange(fmt)}
                        className={`px-2.5 py-1 rounded text-[11px] font-bold uppercase ${
                          dataFormat === fmt
                            ? "bg-teal-950 text-teal-200 border border-teal-500/60"
                            : "text-slate-400 hover:text-white border border-transparent"
                        }`}
                      >
                        {fmt}
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={() => void handleCopyData()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-slate-950 hover:bg-slate-800 border border-slate-700 text-slate-200 text-[11px] font-bold uppercase"
                  >
                    {copiedData ? (
                      <Check size={12} className="text-teal-400" />
                    ) : (
                      <Copy size={12} />
                    )}
                    {copiedData
                      ? "Copied"
                      : `Copy ${dataFormat.toUpperCase()}`}
                  </button>

                  <button
                    type="button"
                    onClick={handleDownloadData}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-slate-950 hover:bg-slate-800 border border-slate-700 text-slate-200 text-[11px] font-bold uppercase"
                  >
                    <Download size={12} />
                    Export
                  </button>

                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-slate-950 hover:bg-slate-800 border border-slate-700 text-slate-200 text-[11px] font-bold uppercase"
                  >
                    <Upload size={12} />
                    LOAD FILE
                  </button>
                  <input
                    ref={fileInputRef}
                    id="pm-data-load-file"
                    name="playlistDataFile"
                    type="file"
                    accept=".yaml,.yml,.json,application/json,text/yaml,text/plain"
                    className="hidden"
                    onChange={(e) => void handleLoadFile(e)}
                  />

                  <button
                    type="button"
                    onClick={handleResetDataText}
                    title="Reset editor back to current playlist export"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-400 hover:text-white text-[11px]"
                  >
                    <RotateCcw size={12} />
                    Reset
                  </button>
                </div>

                <div className="flex items-center gap-1.5 text-[11px]">
                  <span className="text-slate-500 uppercase text-[10px] font-bold">
                    On Import:
                  </span>
                  <button
                    type="button"
                    onClick={() => setImportMode("replace-playlist")}
                    className={`px-2 py-1 rounded border text-[10px] font-bold uppercase ${
                      importMode === "replace-playlist"
                        ? "bg-teal-950 border-teal-500 text-teal-200"
                        : "bg-slate-950 border-slate-800 text-slate-400 hover:text-white"
                    }`}
                  >
                    Replace Playlist
                  </button>
                  <button
                    type="button"
                    onClick={() => setImportMode("merge-playlist")}
                    className={`px-2 py-1 rounded border text-[10px] font-bold uppercase ${
                      importMode === "merge-playlist"
                        ? "bg-teal-950 border-teal-500 text-teal-200"
                        : "bg-slate-950 border-slate-800 text-slate-400 hover:text-white"
                    }`}
                  >
                    Merge
                  </button>
                </div>
              </div>

              <p className="text-[11px] text-slate-400">
                Contains only <strong>{name || editingPlaylist.name}</strong>{" "}
                and its {editingPlaylist.albumIds.length} album
                {editingPlaylist.albumIds.length === 1 ? "" : "s"}. Copy to your
                AI chat, then paste the updated {dataFormat.toUpperCase()} back
                here (markdown code fences are stripped automatically). Other
                playlists are never modified.
              </p>

              <textarea
                id="pm-single-playlist-data"
                name="singlePlaylistData"
                value={dataText}
                onChange={(e) => {
                  setDataText(e.target.value);
                  setDataDirty(true);
                  if (dataError) setDataError(null);
                  if (dataWarnings.length > 0) setDataWarnings([]);
                }}
                spellCheck={false}
                aria-label="Single playlist YAML or JSON"
                className="w-full flex-1 min-h-[300px] bg-slate-950 border border-slate-700 focus:border-teal-500 rounded px-3 py-2.5 text-[11px] leading-relaxed text-slate-100 font-mono focus:outline-none resize-y"
              />

              {dataError && (
                <div className="px-3 py-2 rounded bg-rose-950/40 border border-rose-700/60 text-[11px] text-rose-200">
                  {dataError}
                </div>
              )}

              {dataWarnings.length > 0 && (
                <div className="px-3 py-2 rounded bg-amber-950/35 border border-amber-700/50 text-[11px] text-amber-200 space-y-0.5">
                  {dataWarnings.slice(0, 4).map((w, i) => (
                    <div key={i}>• {w}</div>
                  ))}
                  {dataWarnings.length > 4 && (
                    <div>• +{dataWarnings.length - 4} more warning(s)</div>
                  )}
                </div>
              )}
            </div>

            <div className="px-5 py-3.5 border-t border-slate-800 bg-slate-900 shrink-0 rounded-b flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setActiveTab("details")}
                className="text-[11px] text-slate-400 hover:text-white underline underline-offset-2"
              >
                Back to Details
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold uppercase"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={!dataText.trim() || applyingImport}
                  onClick={() => void handleApplyImport()}
                  className="px-5 py-2 rounded bg-teal-700 hover:bg-teal-600 disabled:opacity-40 text-white font-bold uppercase border border-teal-400"
                >
                  {applyingImport
                    ? "Applying..."
                    : importMode === "replace-playlist"
                      ? "Apply & Replace Playlist"
                      : "Apply & Merge Playlist"}
                </button>
              </div>
            </div>
          </div>
        ) : (
        <form
          onSubmit={handleSubmit}
          className="flex flex-col flex-1 min-h-0 text-xs"
        >
          <div className="p-5 overflow-y-auto space-y-4 flex-1 min-h-0">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
              {/* Left Column: Core Metadata */}
              <div className="space-y-3.5">
                <div>
                  <label
                    htmlFor="pm-playlist-name"
                    className="block text-xs font-semibold text-slate-200 mb-1"
                  >
                    Playlist Name *
                  </label>
                  <input
                    id="pm-playlist-name"
                    name="playlistName"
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
                  <label
                    htmlFor="pm-playlist-desc"
                    className="block text-xs font-semibold text-slate-200 mb-1"
                  >
                    Description &amp; Vibe Notes
                  </label>
                  <textarea
                    id="pm-playlist-desc"
                    name="playlistDescription"
                    rows={5}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Describe the sonic mood, pacing, or setting for this rotation..."
                    className="w-full bg-slate-950 border border-slate-700 focus:border-teal-500 rounded px-3 py-2 text-slate-100 focus:outline-none resize-y"
                  />
                </div>

                <div>
                  <label
                    htmlFor="pm-playlist-tags"
                    className="block text-xs font-semibold text-slate-200 mb-1"
                  >
                    Playlist Tags (comma-separated)
                  </label>
                  <input
                    id="pm-playlist-tags"
                    name="playlistTags"
                    type="text"
                    value={tagsInput}
                    onChange={(e) => setTagsInput(e.target.value)}
                    placeholder="dub-techno, nocturnal, deep, 128bpm"
                    className="w-full bg-slate-950 border border-slate-700 focus:border-teal-500 rounded px-3 py-2 font-mono text-xs text-slate-100 focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="pm-time-slot"
                      className="block text-xs font-semibold text-slate-200 mb-1"
                    >
                      Time of Day Slot
                    </label>
                    <select
                      id="pm-time-slot"
                      name="playlistTimeSlot"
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
                    <label
                      htmlFor="pm-season-slot"
                      className="block text-xs font-semibold text-slate-200 mb-1"
                    >
                      Season Slot
                    </label>
                    <select
                      id="pm-season-slot"
                      name="playlistSeasonSlot"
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
                  <label
                    htmlFor="pm-new-section"
                    className="text-xs font-semibold text-slate-200"
                  >
                    Sub Sections ({sectionDrafts.length})
                  </label>
                  <span className="text-[11px] text-slate-500">
                    Added at the top
                  </span>
                </div>

                <div className="flex items-center gap-1.5">
                  <input
                    id="pm-new-section"
                    name="newSectionName"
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
                    className="flex-1 min-w-0 bg-slate-900 border border-slate-700 focus:border-teal-500 rounded px-2.5 py-1.5 text-slate-100 placeholder-slate-500 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleAddSection}
                    disabled={!newSectionInput.trim()}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-teal-700 hover:bg-teal-600 disabled:opacity-40 text-white font-semibold text-xs border border-teal-400 shrink-0"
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
                          id={`pm-sec-${draft.id}`}
                          name={`sectionName_${idx}`}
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
                  <p className="py-3 px-3 text-center text-xs text-slate-500 border border-dashed border-slate-800 rounded">
                    Optional — add sub sections like <em>Warm-Up</em>, <em>Daily Rotation</em>, or <em>Late Night</em> to group albums.
                  </p>
                )}

                <div className="pt-2 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                  <span>{BACK_CATALOGUE_LABEL} (always last)</span>
                  <span>
                    {removedOriginalCount > 0
                      ? `${removedOriginalCount} removed → moves albums to ${BACK_CATALOGUE_LABEL}`
                      : "Unassigned albums appear here"}
                  </span>
                </div>
              </div>
            </div>

            {/* Rotation Mode grouped by intent (Ordered & Arc vs Discovery & Radio) */}
            <fieldset className="space-y-3">
              <legend className="block text-xs font-semibold text-slate-200">
                Rotation Mode
              </legend>

              <div className="space-y-1.5">
                <div className="text-[11px] font-mono uppercase tracking-wider text-teal-400">
                  Ordered &amp; Arc
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {ORDERED_ARC_MODES.map((m) => {
                    const meta = ROTATION_MODE_META[m];
                    const active = rotationMode === m;
                    return (
                      <button
                        key={m}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setRotationMode(m)}
                        className={`text-left p-2.5 rounded border transition-colors ${
                          active
                            ? "bg-teal-950/60 border-teal-500 text-teal-200"
                            : "bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-600"
                        }`}
                      >
                        <div className="font-semibold text-xs leading-tight">
                          {meta.label}
                        </div>
                        <div className="text-[11px] text-slate-400 mt-0.5 leading-snug">
                          {meta.hint}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="text-[11px] font-mono uppercase tracking-wider text-amber-300">
                  Discovery &amp; Radio
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                  {DISCOVERY_RADIO_MODES.map((m) => {
                    const meta = ROTATION_MODE_META[m];
                    const active = rotationMode === m;
                    return (
                      <button
                        key={m}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setRotationMode(m)}
                        className={`text-left p-2.5 rounded border transition-colors ${
                          active
                            ? "bg-teal-950/60 border-teal-500 text-teal-200"
                            : "bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-600"
                        }`}
                      >
                        <div className="font-semibold text-xs leading-tight">
                          {meta.label}
                        </div>
                        <div className="text-[11px] text-slate-400 mt-0.5 leading-snug">
                          {meta.hint}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </fieldset>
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
                    <label
                      htmlFor="pm-remove-orphans"
                      className="flex items-start gap-2 cursor-pointer text-slate-200"
                    >
                      <input
                        id="pm-remove-orphans"
                        name="removeOrphanedAlbums"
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
                    className="px-5 py-2 rounded bg-teal-700 hover:bg-teal-600 text-white font-bold uppercase border border-teal-400"
                  >
                    {editingPlaylist ? "Save Playlist" : "Create Playlist"}
                  </button>
                </div>
              </div>
            )}
          </div>
        </form>
        )}
      </div>
    </div>
  );
}
