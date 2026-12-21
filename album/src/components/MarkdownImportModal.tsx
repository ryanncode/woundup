"use client";

import { useMemo, useState } from "react";
import {
  ArrowLeftRight,
  Check,
  ExternalLink,
  FileText,
  FolderOpen,
  Link2,
  RotateCcw,
  RotateCw,
  Upload,
  X,
} from "lucide-react";
import {
  getItemYearInput,
  parseMarkdownPlaylist,
  parsedMarkdownToRecords,
  parseYearSlotValue,
  transformItemMetadataSlots,
  transformPlaylistMetadataSlots,
  type MetadataSlotTransform,
  type ParsedMarkdownAlbumItem,
  type ParsedMarkdownPlaylist,
} from "../sync/markdownIngest";
import {
  LIBRARY_SCHEMA_VERSION,
  normalizeTags,
  type AlbumKind,
  type AlbumRecord,
  type GenrePlaylist,
  type LibraryDocument,
  type SeasonSlot,
  type TimeSlot,
} from "../types/schema";
import { parseLibraryText, type MergeSummary } from "../sync/codec";
import {
  buildYouTubeSearchUrls,
  parseYouTubeInput,
} from "../youtube/urlParser";
import { SEASON_LABELS, TIME_SLOT_LABELS, useEscapeKey } from "./shared";

interface MarkdownImportModalProps {
  open: boolean;
  onClose: () => void;
  onImportDocument: (
    doc: LibraryDocument,
    mode: "merge" | "replace",
    includeHistory: boolean,
  ) => Promise<MergeSummary>;
}

function looksLikeStructuredLibrary(
  rawText: string,
  fileName?: string,
): boolean {
  if (fileName && /\.(?:ya?ml|json)$/i.test(fileName.trim())) return true;
  const trimmed = rawText.trim();
  const fenceMatch = /^```(?:yaml|yml|json)?\s*\n([\s\S]*?)\n```$/i.exec(
    trimmed,
  );
  const body = (fenceMatch ? fenceMatch[1] : trimmed).trim();
  if (!body) return false;
  if (
    body.startsWith("{") &&
    /"(?:albums|playlists)"\s*:/.test(body)
  ) {
    return true;
  }
  return /^version\s*:\s*\d+/m.test(body) && /^(?:albums|playlists)\s*:/m.test(body);
}

export function MarkdownImportModal({
  open,
  onClose,
  onImportDocument,
}: MarkdownImportModalProps) {
  const [stagedPlaylists, setStagedPlaylists] = useState<
    ParsedMarkdownPlaylist[]
  >([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [pasteMode, setPasteMode] = useState(false);
  const [pasteName, setPasteName] = useState("pasted-playlist.md");
  const [pasteText, setPasteText] = useState("");
  const [slotScope, setSlotScope] = useState<"all" | "selected">("all");
  const [importing, setImporting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [structuredRedirect, setStructuredRedirect] = useState<{
    fileName: string;
    document: LibraryDocument;
    format: "yaml" | "json";
  } | null>(null);

  const activeStaged = stagedPlaylists[activeIndex] ?? null;

  const totals = useMemo(() => {
    let selectedItems = 0;
    let linkedItems = 0;
    for (const pl of stagedPlaylists) {
      for (const item of pl.items) {
        if (!item.selected) continue;
        selectedItems += 1;
        if (item.youtubePlaylistId || item.youtubeVideoId) linkedItems += 1;
      }
    }
    return {
      playlists: stagedPlaylists.length,
      selectedItems,
      linkedItems,
      unlinkedItems: selectedItems - linkedItems,
    };
  }, [stagedPlaylists]);

  useEscapeKey(open, onClose);

  if (!open) return null;

  async function ingestFiles(fileList: FileList | null) {
    if (!fileList || fileList.length === 0) return;
    setErrorMsg(null);
    setStructuredRedirect(null);

    const files = Array.from(fileList);
    const structuredFile = files.find((f) => /\.(?:ya?ml|json)$/i.test(f.name));
    const mdFiles = files.filter((f) => /\.(?:md|markdown|txt)$/i.test(f.name));
    if (mdFiles.length === 0 && structuredFile) {
      try {
        const text = await structuredFile.text();
        const parsed = parseLibraryText(text, "auto");
        setStructuredRedirect({
          fileName: structuredFile.name,
          document: parsed.document,
          format: parsed.detectedFormat,
        });
        setPasteMode(false);
      } catch (err) {
        setErrorMsg(
          `Detected YAML/JSON file "${structuredFile.name}", but parsing failed: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
      return;
    }
    if (mdFiles.length === 0) {
      setErrorMsg("No .md / .playlist.md files found in selection.");
      return;
    }

    const parsed: ParsedMarkdownPlaylist[] = [];
    for (const file of mdFiles.sort((a, b) => a.name.localeCompare(b.name))) {
      const content = await file.text();
      if (looksLikeStructuredLibrary(content, file.name)) {
        try {
          const lib = parseLibraryText(content, "auto");
          setStructuredRedirect({
            fileName: file.name,
            document: lib.document,
            format: lib.detectedFormat,
          });
          setStagedPlaylists([]);
          setPasteMode(false);
          return;
        } catch {
          // Fall through to error rather than dumping structured YAML/JSON into notes
          setErrorMsg(
            `"${file.name}" looks like structured YAML/JSON rather than Markdown notes. Use Data, Sync & Settings → Import.`,
          );
          return;
        }
      }
      parsed.push(parseMarkdownPlaylist(file.name, content));
    }

    setStagedPlaylists(parsed);
    setActiveIndex(0);
    setPasteMode(false);
  }

  function handleParsePasted() {
    if (!pasteText.trim()) return;
    setErrorMsg(null);
    setStructuredRedirect(null);
    const label = pasteName.trim() || "pasted-playlist.md";
    if (looksLikeStructuredLibrary(pasteText, label)) {
      try {
        const lib = parseLibraryText(pasteText, "auto");
        setStructuredRedirect({
          fileName: label,
          document: lib.document,
          format: lib.detectedFormat,
        });
        setStagedPlaylists([]);
        setPasteMode(false);
      } catch (err) {
        setErrorMsg(
          `This looks like structured YAML/JSON rather than Markdown notes, and parsing failed: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
      return;
    }
    const parsed = parseMarkdownPlaylist(label, pasteText);
    setStagedPlaylists([parsed]);
    setActiveIndex(0);
    setPasteMode(false);
    setPasteText("");
  }

  async function handleImportStructuredRedirect() {
    if (!structuredRedirect) return;
    setImporting(true);
    setErrorMsg(null);
    try {
      await onImportDocument(
        structuredRedirect.document,
        "merge",
        Boolean(structuredRedirect.document.playbackHistory?.length),
      );
      setStructuredRedirect(null);
      setPasteText("");
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setImporting(false);
    }
  }

  function updateActivePlaylist(
    updater: (pl: ParsedMarkdownPlaylist) => ParsedMarkdownPlaylist,
  ) {
    setStagedPlaylists((prev) =>
      prev.map((pl, idx) => (idx === activeIndex ? updater(pl) : pl)),
    );
  }

  function updateItem(
    tempId: string,
    patch: Partial<ParsedMarkdownAlbumItem>,
  ) {
    updateActivePlaylist((pl) => ({
      ...pl,
      items: pl.items.map((it) =>
        it.tempId === tempId ? { ...it, ...patch } : it,
      ),
    }));
  }

  function handleBulkSlotTransform(transform: MetadataSlotTransform) {
    updateActivePlaylist((pl) => ({
      ...pl,
      items: transformPlaylistMetadataSlots(
        pl.items,
        transform,
        slotScope === "selected",
      ),
    }));
  }

  function handleItemSlotTransform(
    tempId: string,
    transform: MetadataSlotTransform,
  ) {
    updateActivePlaylist((pl) => ({
      ...pl,
      items: pl.items.map((it) =>
        it.tempId === tempId ? transformItemMetadataSlots(it, transform) : it,
      ),
    }));
  }

  function handlePasteItemUrl(tempId: string, rawUrl: string) {
    const parsed = parseYouTubeInput(rawUrl);
    if (!parsed) {
      updateItem(tempId, {
        sourceUrl: rawUrl.trim() || undefined,
        youtubePlaylistId: undefined,
        youtubeVideoId: undefined,
      });
      return;
    }
    updateItem(tempId, {
      youtubePlaylistId: parsed.youtubePlaylistId,
      youtubeVideoId: parsed.youtubeVideoId,
      sourceUrl: parsed.sourceUrl,
      confidence: "high",
      selected: true,
    });
  }

  async function handleCommitImport() {
    if (stagedPlaylists.length === 0) return;
    setImporting(true);
    setErrorMsg(null);
    try {
      const albumMap = new Map<string, AlbumRecord>();
      const playlists: GenrePlaylist[] = [];

      for (const staged of stagedPlaylists) {
        const converted = parsedMarkdownToRecords(staged);
        for (const alb of converted.albums) {
          const existing = albumMap.get(alb.id);
          if (!existing) {
            albumMap.set(alb.id, alb);
          } else {
            albumMap.set(alb.id, {
              ...existing,
              tags: normalizeTags([...existing.tags, ...alb.tags]),
              notes: existing.notes ?? alb.notes,
              year: existing.year ?? alb.year,
            });
          }
        }
        playlists.push(converted.playlist);
      }

      const doc: LibraryDocument = {
        version: LIBRARY_SCHEMA_VERSION,
        updatedAt: new Date().toISOString(),
        albums: Array.from(albumMap.values()),
        playlists,
      };

      await onImportDocument(doc, "merge", false);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setImporting(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="markdown-import-modal-title"
      className="fixed inset-0 z-[60] bg-black/80 flex items-center justify-center p-3 sm:p-5 font-mono"
    >
      <div className="w-full max-w-5xl bg-slate-900 border-2 border-slate-700 rounded shadow-2xl max-h-[92vh] flex flex-col">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2
              id="markdown-import-modal-title"
              className="text-base font-black uppercase tracking-wider text-slate-100"
            >
              Import Playlists (.md, .yaml, .json)
            </h2>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Imports structured YAML/JSON playlist &amp; library files directly,
              or parses unstructured Markdown notes into albums, links, and descriptions.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-1 text-slate-400 hover:text-white"
          >
            <X size={18} />
          </button>
        </div>

        {/* Input Source Toolbar */}
        <div className="px-5 py-3 border-b border-slate-800 bg-slate-950/60 flex flex-wrap items-center gap-2 text-xs">
          <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-teal-700 hover:bg-teal-600 text-white font-bold uppercase border border-teal-400 cursor-pointer">
            <Upload size={13} />
            Select Files
            <input
              type="file"
              multiple
              accept=".md,.markdown,.txt,.yaml,.yml,.json,application/json,text/yaml,text/plain"
              onChange={(e) => void ingestFiles(e.target.files)}
              className="hidden"
            />
          </label>

          <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold uppercase border border-slate-700 cursor-pointer">
            <FolderOpen size={13} />
            Select Playlist Folder
            <input
              type="file"
              // @ts-expect-error webkitdirectory is non-standard but supported in Chromium/Safari/Firefox
              webkitdirectory=""
              multiple
              onChange={(e) => void ingestFiles(e.target.files)}
              className="hidden"
            />
          </label>

          <button
            type="button"
            onClick={() => setPasteMode((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-700 font-bold uppercase"
          >
            <FileText size={13} />
            {pasteMode ? "Back to Staging" : "Paste Text"}
          </button>

          {stagedPlaylists.length > 0 && (
            <div className="ml-auto flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
              <span>{totals.playlists} playlist(s)</span>
              <span>·</span>
              <span className="text-teal-400">
                {totals.linkedItems} linked
              </span>
              <span>·</span>
              <span className="text-amber-300">
                {totals.unlinkedItems} awaiting URL
              </span>
            </div>
          )}
        </div>

        {errorMsg && (
          <div className="mx-5 mt-3 px-3 py-2 rounded bg-rose-950/70 border border-rose-700 text-xs text-rose-200">
            {errorMsg}
          </div>
        )}

        {structuredRedirect && (
          <div className="mx-5 mt-3 px-4 py-3 rounded bg-teal-950/60 border border-teal-500/70 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-100">
            <div className="space-y-0.5 min-w-0">
              <div className="font-bold uppercase tracking-wider text-teal-300">
                Ready to Import {structuredRedirect.format.toUpperCase()}
              </div>
              <p className="font-sans text-slate-200">
                <strong>{structuredRedirect.fileName}</strong> —{" "}
                {structuredRedirect.document.playlists.length} playlist
                {structuredRedirect.document.playlists.length === 1 ? "" : "s"},{" "}
                {structuredRedirect.document.albums.length} album
                {structuredRedirect.document.albums.length === 1 ? "" : "s"}
                {structuredRedirect.document.playbackHistory?.length
                  ? `, ${structuredRedirect.document.playbackHistory.length} history`
                  : ""}
                . Merges safely without overwriting other playlists.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={importing}
                onClick={() => void handleImportStructuredRedirect()}
                className="px-3 py-1.5 rounded bg-teal-700 hover:bg-teal-600 disabled:opacity-50 border border-teal-400 text-white font-bold uppercase text-[11px]"
              >
                {importing
                  ? "Importing..."
                  : `Import ${structuredRedirect.format.toUpperCase()}`}
              </button>
              <button
                type="button"
                onClick={() => setStructuredRedirect(null)}
                className="px-2.5 py-1.5 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 text-[11px]"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-hidden flex flex-col lg:flex-row">
          {pasteMode || stagedPlaylists.length === 0 ? (
            <div className="flex-1 p-5 overflow-y-auto space-y-3 text-xs">
              {!pasteMode && stagedPlaylists.length === 0 ? (
                <div className="border-2 border-dashed border-slate-700 rounded p-8 text-center space-y-3">
                  <p className="text-slate-300 font-bold uppercase">
                    Select one or more <code>.playlist.md</code> files, or the
                    entire playlist folder
                  </p>
                  <p className="text-slate-500 max-w-xl mx-auto leading-relaxed">
                    All parsing happens locally in your browser. Albums without
                    YouTube links yet are imported as{" "}
                    <span className="text-amber-300">Unlinked</span> with
                    one-click YT Music / YouTube search buttons so you can paste
                    the actual album URLs anytime.
                  </p>
                </div>
              ) : (
                <>
                  <div className="flex items-center gap-2">
                    <label className="text-[11px] text-slate-400 uppercase">
                      Filename / Hint:
                    </label>
                    <input
                      type="text"
                      value={pasteName}
                      onChange={(e) => setPasteName(e.target.value)}
                      className="bg-slate-950 border border-slate-700 rounded px-2.5 py-1 text-slate-100 focus:outline-none focus:border-teal-500"
                    />
                  </div>
                  <textarea
                    rows={12}
                    value={pasteText}
                    onChange={(e) => setPasteText(e.target.value)}
                    placeholder="Paste your .playlist.md contents here..."
                    className="w-full bg-slate-950 border border-slate-700 focus:border-teal-500 rounded p-3 text-slate-100 placeholder-slate-700 focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={!pasteText.trim()}
                    onClick={handleParsePasted}
                    className="px-4 py-2 rounded bg-teal-700 hover:bg-teal-600 disabled:opacity-40 text-white font-bold uppercase border border-teal-400"
                  >
                    Parse Markdown
                  </button>
                </>
              )}
            </div>
          ) : (
            <>
              {/* Staged File Switcher (when multi-file) */}
              {stagedPlaylists.length > 1 && (
                <div className="lg:w-64 shrink-0 border-b lg:border-b-0 lg:border-r border-slate-800 bg-slate-950/40 overflow-y-auto p-2 space-y-1 max-h-40 lg:max-h-none">
                  {stagedPlaylists.map((pl, idx) => {
                    const selCount = pl.items.filter((i) => i.selected).length;
                    const linkedCount = pl.items.filter(
                      (i) =>
                        i.selected &&
                        (i.youtubePlaylistId || i.youtubeVideoId),
                    ).length;
                    return (
                      <button
                        key={`${pl.fileName}-${idx}`}
                        type="button"
                        onClick={() => setActiveIndex(idx)}
                        className={`w-full text-left px-3 py-2 rounded border text-xs transition-colors ${
                          idx === activeIndex
                            ? "bg-teal-950/60 border-teal-500/50 text-teal-200"
                            : "bg-slate-900/60 border-transparent hover:bg-slate-800 text-slate-300"
                        }`}
                      >
                        <div className="font-bold truncate">
                          {pl.playlistName}
                        </div>
                        <div className="text-[10px] text-slate-500 mt-0.5 flex items-center justify-between">
                          <span className="truncate">{pl.fileName}</span>
                          <span className="shrink-0 ml-1">
                            {linkedCount}/{selCount}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Active Staged Playlist Editor */}
              {activeStaged && (
                <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4 text-xs">
                  {/* Playlist Metadata */}
                  <div className="bg-slate-950/60 border border-slate-800 rounded p-3.5 space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div className="sm:col-span-2">
                        <label className="block text-[10px] uppercase text-slate-400 mb-1">
                          Playlist Name
                        </label>
                        <input
                          type="text"
                          value={activeStaged.playlistName}
                          onChange={(e) =>
                            updateActivePlaylist((pl) => ({
                              ...pl,
                              playlistName: e.target.value,
                            }))
                          }
                          className="w-full bg-slate-900 border border-slate-700 rounded px-2.5 py-1.5 text-slate-100 focus:outline-none focus:border-teal-500"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] uppercase text-slate-400 mb-1">
                          Tags
                        </label>
                        <input
                          type="text"
                          value={activeStaged.tags.join(", ")}
                          onChange={(e) =>
                            updateActivePlaylist((pl) => ({
                              ...pl,
                              tags: normalizeTags(e.target.value.split(",")),
                            }))
                          }
                          className="w-full bg-slate-900 border border-slate-700 rounded px-2.5 py-1.5 text-slate-100 focus:outline-none focus:border-teal-500"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[10px] uppercase text-slate-400 mb-1">
                          Time of Day Slot
                        </label>
                        <select
                          value={activeStaged.timeSlot ?? ""}
                          onChange={(e) =>
                            updateActivePlaylist((pl) => ({
                              ...pl,
                              timeSlot:
                                (e.target.value as TimeSlot) || undefined,
                            }))
                          }
                          className="w-full bg-slate-900 border border-slate-700 rounded px-2.5 py-1.5 text-slate-200"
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
                        <label className="block text-[10px] uppercase text-slate-400 mb-1">
                          Season Slot
                        </label>
                        <select
                          value={activeStaged.season ?? ""}
                          onChange={(e) =>
                            updateActivePlaylist((pl) => ({
                              ...pl,
                              season:
                                (e.target.value as SeasonSlot) || undefined,
                            }))
                          }
                          className="w-full bg-slate-900 border border-slate-700 rounded px-2.5 py-1.5 text-slate-200"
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

                    <div>
                      <label className="block text-[10px] uppercase text-slate-400 mb-1">
                        Combined Prose Description (
                        {activeStaged.description.length} chars)
                      </label>
                      <textarea
                        rows={4}
                        value={activeStaged.description}
                        onChange={(e) =>
                          updateActivePlaylist((pl) => ({
                            ...pl,
                            description: e.target.value,
                          }))
                        }
                        className="w-full bg-slate-900 border border-slate-700 focus:border-teal-500 rounded p-2.5 text-slate-200 text-[11px] leading-relaxed focus:outline-none"
                      />
                    </div>
                  </div>

                  {/* Extracted Items Review */}
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-slate-300">
                        Extracted Items ({activeStaged.items.length})
                      </span>
                      <div className="flex items-center gap-2 text-[11px]">
                        <button
                          type="button"
                          onClick={() =>
                            updateActivePlaylist((pl) => ({
                              ...pl,
                              items: pl.items.map((it) => ({
                                ...it,
                                selected: true,
                              })),
                            }))
                          }
                          className="text-teal-400 hover:underline"
                        >
                          Select All
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            updateActivePlaylist((pl) => ({
                              ...pl,
                              items: pl.items.map((it) => ({
                                ...it,
                                selected: false,
                              })),
                            }))
                          }
                          className="text-slate-400 hover:underline"
                        >
                          Select None
                        </button>
                      </div>
                    </div>

                    {activeStaged.items.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5 px-2.5 py-2 rounded bg-slate-950/60 border border-slate-800 text-[11px]">
                        <span className="text-[10px] uppercase tracking-wider text-slate-400 font-bold mr-1">
                          Fix Flipped Slots
                        </span>
                        <select
                          value={slotScope}
                          onChange={(e) =>
                            setSlotScope(e.target.value as "all" | "selected")
                          }
                          aria-label="Slot rotation scope"
                          className="bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-[10px] text-slate-300"
                        >
                          <option value="all">
                            All ({activeStaged.items.length})
                          </option>
                          <option value="selected">
                            Selected (
                            {activeStaged.items.filter((i) => i.selected).length}
                            )
                          </option>
                        </select>
                        <button
                          type="button"
                          onClick={() =>
                            handleBulkSlotTransform("swap-artist-album")
                          }
                          title="Swap Artist and Album Title across items"
                          className="px-2 py-0.5 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 hover:text-white text-[10px]"
                        >
                          Artist ↔ Album
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            handleBulkSlotTransform("swap-album-year")
                          }
                          title="Swap Album Title and Year across items"
                          className="px-2 py-0.5 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 hover:text-white text-[10px]"
                        >
                          Album ↔ Year
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            handleBulkSlotTransform("swap-artist-year")
                          }
                          title="Swap Artist and Year across items"
                          className="px-2 py-0.5 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 hover:text-white text-[10px]"
                        >
                          Artist ↔ Year
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            handleBulkSlotTransform("rotate-forward")
                          }
                          title="Shift right across slots: Artist → Album → Year → Artist"
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 text-teal-300 hover:text-white text-[10px]"
                        >
                          <RotateCw size={10} />
                          Shift →
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            handleBulkSlotTransform("rotate-backward")
                          }
                          title="Shift left across slots: Artist ← Album ← Year ← Artist"
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 text-teal-300 hover:text-white text-[10px]"
                        >
                          <RotateCcw size={10} />
                          Shift ←
                        </button>
                      </div>
                    )}

                    {activeStaged.warnings.map((w, i) => (
                      <div
                        key={i}
                        className="px-3 py-2 rounded bg-amber-950/50 border border-amber-800/60 text-[11px] text-amber-200"
                      >
                        {w}
                      </div>
                    ))}

                    <div className="space-y-2">
                      {activeStaged.items.map((item) => {
                        const isLinked = Boolean(
                          item.youtubePlaylistId || item.youtubeVideoId,
                        );
                        const searchLinks = buildYouTubeSearchUrls(
                          item.artist,
                          item.title,
                        );
                        return (
                          <div
                            key={item.tempId}
                            className={`p-3 rounded border space-y-2 ${
                              item.selected
                                ? "bg-slate-950/70 border-slate-700"
                                : "bg-slate-950/30 border-slate-800/60 opacity-60"
                            }`}
                          >
                            <div className="flex flex-wrap items-center gap-2">
                              <input
                                type="checkbox"
                                checked={item.selected}
                                onChange={(e) =>
                                  updateItem(item.tempId, {
                                    selected: e.target.checked,
                                  })
                                }
                                className="accent-teal-500"
                              />

                              <input
                                type="text"
                                value={item.artist}
                                onChange={(e) =>
                                  updateItem(item.tempId, {
                                    artist: e.target.value,
                                  })
                                }
                                placeholder="Artist"
                                className="flex-1 min-w-32 bg-slate-900 border border-slate-800 focus:border-teal-500 rounded px-2 py-1 text-slate-200"
                              />

                              <button
                                type="button"
                                onClick={() =>
                                  handleItemSlotTransform(
                                    item.tempId,
                                    "swap-artist-album",
                                  )
                                }
                                title="Swap Artist & Album"
                                className="p-1 rounded bg-slate-900 border border-slate-800 text-slate-400 hover:text-white"
                              >
                                <ArrowLeftRight size={12} />
                              </button>

                              <input
                                type="text"
                                value={item.title}
                                onChange={(e) =>
                                  updateItem(item.tempId, {
                                    title: e.target.value,
                                  })
                                }
                                placeholder="Album / Mix Title"
                                className="flex-1 min-w-40 bg-slate-900 border border-slate-800 focus:border-teal-500 rounded px-2 py-1 text-white font-semibold"
                              />

                              <input
                                type="text"
                                inputMode="numeric"
                                value={getItemYearInput(item)}
                                onChange={(e) => {
                                  const raw = e.target.value;
                                  updateItem(item.tempId, {
                                    yearInput: raw,
                                    year: parseYearSlotValue(raw),
                                  });
                                }}
                                placeholder="Year"
                                aria-label="Release year"
                                title={
                                  getItemYearInput(item).trim() &&
                                  parseYearSlotValue(getItemYearInput(item)) ===
                                    undefined
                                    ? "Not a 4-digit year yet (rotate or edit)"
                                    : "Release year"
                                }
                                className={`w-20 bg-slate-900 border rounded px-2 py-1 text-[11px] focus:outline-none ${
                                  getItemYearInput(item).trim() &&
                                  parseYearSlotValue(getItemYearInput(item)) ===
                                    undefined
                                    ? "border-amber-600/70 text-amber-200 focus:border-amber-400"
                                    : "border-slate-800 text-slate-300 focus:border-teal-500"
                                }`}
                              />

                              <button
                                type="button"
                                onClick={() =>
                                  handleItemSlotTransform(
                                    item.tempId,
                                    "rotate-forward",
                                  )
                                }
                                title="Rotate row slots: Artist → Album → Year → Artist"
                                className="p-1 rounded bg-slate-900 border border-slate-800 text-slate-400 hover:text-teal-300"
                              >
                                <RotateCw size={12} />
                              </button>

                              <select
                                value={item.kind}
                                onChange={(e) =>
                                  updateItem(item.tempId, {
                                    kind: e.target.value as AlbumKind,
                                  })
                                }
                                className="bg-slate-900 border border-slate-800 rounded px-2 py-1 text-[11px] text-slate-300"
                              >
                                <option value="album">Album</option>
                                <option value="mix">DJ Mix</option>
                                <option value="track">Track</option>
                              </select>

                              {isLinked ? (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-teal-950 border border-teal-600/60 text-[10px] text-teal-300">
                                  <Check size={10} />
                                  Linked
                                </span>
                              ) : (
                                <span className="px-1.5 py-0.5 rounded bg-amber-950/60 border border-amber-700/60 text-[10px] text-amber-300">
                                  Needs URL
                                </span>
                              )}
                            </div>

                            {item.notes !== undefined && (
                              <input
                                type="text"
                                value={item.notes}
                                onChange={(e) =>
                                  updateItem(item.tempId, {
                                    notes: e.target.value,
                                  })
                                }
                                placeholder="Album description / vibe notes"
                                className="w-full bg-slate-900/70 border border-slate-800 rounded px-2.5 py-1 text-[11px] text-slate-400 focus:text-slate-200 focus:outline-none"
                              />
                            )}

                            {/* Quick Search + Paste URL */}
                            <div className="flex flex-wrap items-center gap-1.5">
                              <a
                                href={searchLinks.ytMusicSearchUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 text-[10px] text-teal-300"
                              >
                                Search YT Music
                                <ExternalLink size={10} />
                              </a>
                              <a
                                href={searchLinks.youtubeAlbumSearchUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 text-[10px] text-slate-300"
                              >
                                Search YouTube
                                <ExternalLink size={10} />
                              </a>
                              <div className="flex items-center gap-1 flex-1 min-w-48">
                                <Link2
                                  size={12}
                                  className="text-slate-500 shrink-0"
                                />
                                <input
                                  type="text"
                                  value={item.sourceUrl ?? ""}
                                  onChange={(e) =>
                                    handlePasteItemUrl(
                                      item.tempId,
                                      e.target.value,
                                    )
                                  }
                                  placeholder="Paste OLAK5uy_ / YouTube URL..."
                                  className="w-full bg-slate-900 border border-slate-800 focus:border-teal-500 rounded px-2 py-1 text-[11px] text-slate-200 placeholder-slate-600 focus:outline-none"
                                />
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-slate-800 flex items-center justify-between gap-3 text-xs">
          <span className="text-slate-500 text-[11px]">
            Duplicate artists/albums across files merge into one canonical entry.
          </span>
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
              disabled={stagedPlaylists.length === 0 || importing}
              onClick={handleCommitImport}
              className="px-5 py-2 rounded bg-teal-700 hover:bg-teal-600 disabled:opacity-40 text-white font-bold uppercase border border-teal-400"
            >
              {importing
                ? "Importing..."
                : `Import ${stagedPlaylists.length} Playlist(s)`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
