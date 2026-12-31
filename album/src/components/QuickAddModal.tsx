"use client";

import { useMemo, useRef, useState } from "react";
import { ExternalLink, Loader2, Sparkles, Trash2, X } from "lucide-react";
import {
  EXTERNAL_PLATFORM_KEYS,
  normalizeExternalLinks,
  normalizeScaleRating,
  normalizeStringList,
  normalizeTags,
  sanitizeCoverUrl,
  sanitizeHttpUrl,
  sanitizeSoundCloudUrl,
  type AlbumKind,
  type AlbumRecord,
  type ExternalPlatformKey,
  type ExternalPlatformLinks,
  type GenrePlaylist,
  type TempoPace,
  type VocalPresence,
} from "../types/schema";
import { fetchSoundCloudMetadata } from "../soundcloud/metadata";
import { parseSoundCloudInput } from "../soundcloud/widgetApi";
import { fetchYouTubeMetadata } from "../youtube/metadata";
import {
  buildYouTubeSearchUrls,
  parseYouTubeInput,
} from "../youtube/urlParser";
import { EXTERNAL_PLATFORM_META, useDialogFocusTrap } from "./shared";

interface QuickAddModalProps {
  open: boolean;
  editingAlbum: AlbumRecord | null;
  playlists: GenrePlaylist[];
  defaultPlaylistId: string | null;
  existingTags: string[];
  onClose: () => void;
  onSave: (
    payload: {
      id?: string;
      title: string;
      artist: string;
      year?: number;
      kind?: AlbumKind;
      youtubePlaylistId?: string;
      youtubeVideoId?: string;
      soundcloudUrl?: string;
      externalLinks?: ExternalPlatformLinks;
      sourceUrl?: string;
      coverUrl?: string;
      tags: string[];
      notes?: string;
      energy?: number;
      valence?: number;
      pace?: TempoPace;
      vocalStyle?: VocalPresence;
      label?: string;
      origin?: string;
      producers?: string[];
      influences?: string[];
      moods?: string[];
      textures?: string[];
      themes?: string[];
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

  const [urlInput, setUrlInput] = useState(
    editingAlbum?.sourceUrl ?? editingAlbum?.soundcloudUrl ?? "",
  );
  const [extLinks, setExtLinks] = useState<Record<ExternalPlatformKey, string>>(
    () => ({
      spotify: editingAlbum?.externalLinks?.spotify ?? "",
      appleMusic: editingAlbum?.externalLinks?.appleMusic ?? "",
      bandcamp: editingAlbum?.externalLinks?.bandcamp ?? "",
      soundcloud: editingAlbum?.externalLinks?.soundcloud ?? "",
    }),
  );
  const [title, setTitle] = useState(editingAlbum?.title ?? "");
  const [artist, setArtist] = useState(editingAlbum?.artist ?? "");
  const [year, setYear] = useState(
    editingAlbum?.year ? String(editingAlbum.year) : "",
  );
  const [kind, setKind] = useState<AlbumKind>(editingAlbum?.kind ?? "album");
  const [coverUrl, setCoverUrl] = useState(editingAlbum?.coverUrl ?? "");
  const [tagsInput, setTagsInput] = useState(
    editingAlbum?.tags.join(", ") ?? "",
  );
  const [notes, setNotes] = useState(editingAlbum?.notes ?? "");
  const [energy, setEnergy] = useState(
    editingAlbum?.energy ? String(editingAlbum.energy) : "",
  );
  const [valence, setValence] = useState(
    editingAlbum?.valence ? String(editingAlbum.valence) : "",
  );
  const [pace, setPace] = useState<TempoPace | "">(editingAlbum?.pace ?? "");
  const [vocalStyle, setVocalStyle] = useState<VocalPresence | "">(
    editingAlbum?.vocalStyle ?? "",
  );
  const [label, setLabel] = useState(editingAlbum?.label ?? "");
  const [origin, setOrigin] = useState(editingAlbum?.origin ?? "");
  const [producersInput, setProducersInput] = useState(
    editingAlbum?.producers?.join(", ") ?? "",
  );
  const [influencesInput, setInfluencesInput] = useState(
    editingAlbum?.influences?.join(", ") ?? "",
  );
  const [moodsInput, setMoodsInput] = useState(
    editingAlbum?.moods?.join(", ") ?? "",
  );
  const [texturesInput, setTexturesInput] = useState(
    editingAlbum?.textures?.join(", ") ?? "",
  );
  const [themesInput, setThemesInput] = useState(
    editingAlbum?.themes?.join(", ") ?? "",
  );
  const [selectedPlaylists, setSelectedPlaylists] = useState<string[]>(
    initialSelectedPlaylists,
  );
  const [fetching, setFetching] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const dialogRef = useRef<HTMLDivElement | null>(null);

  useDialogFocusTrap(open, dialogRef, onClose);

  if (!open) return null;

  const parsedUrl = parseYouTubeInput(urlInput);
  const parsedSc = !parsedUrl ? parseSoundCloudInput(urlInput) : null;
  const filledExtLinksCount = EXTERNAL_PLATFORM_KEYS.filter((k) =>
    extLinks[k].trim(),
  ).length;
  const hasAnyExtLinks = filledExtLinksCount > 0;
  const filledProgressionCount = [
    energy,
    valence,
    pace,
    vocalStyle,
    label.trim(),
    origin.trim(),
    producersInput.trim(),
    influencesInput.trim(),
    moodsInput.trim(),
    texturesInput.trim(),
    themesInput.trim(),
  ].filter(Boolean).length;
  const currentTagSet = new Set(normalizeTags(tagsInput.split(/[,\n]+/)));
  const unselectedSuggestedTags = existingTags
    .filter((t) => !currentTagSet.has(t))
    .slice(0, 14);
  const searchLinks = buildYouTubeSearchUrls(
    artist.trim(),
    title.trim() || "album",
  );

  async function handleFetchMetadata() {
    setErrorMessage(null);
    setStatusMessage(null);
    if (!parsedUrl && !parsedSc) {
      setErrorMessage(
        "Paste a valid YouTube / YT Music URL, OLAK5uy_ ID, or SoundCloud track/set URL first.",
      );
      return;
    }

    setFetching(true);
    try {
      if (parsedUrl) {
        const meta = await fetchYouTubeMetadata(parsedUrl);
        if (meta.title) setTitle(meta.title);
        if (meta.artist) setArtist(meta.artist);
        if (meta.coverUrl) setCoverUrl(meta.coverUrl);

        setStatusMessage(
          meta.warning ?? "Loaded metadata via YouTube oEmbed.",
        );
      } else if (parsedSc) {
        const meta = await fetchSoundCloudMetadata(parsedSc);
        if (meta.title) setTitle(meta.title);
        if (meta.artist) setArtist(meta.artist);
        if (meta.coverUrl) setCoverUrl(meta.coverUrl);

        setStatusMessage(
          meta.warning ?? "Loaded metadata via SoundCloud oEmbed.",
        );
      }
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

    if (!title.trim()) {
      setErrorMessage("Album title is required.");
      return;
    }

    const ytPlaylistId = parsedUrl?.youtubePlaylistId;
    const ytVideoId = parsedUrl?.youtubeVideoId;
    const scUrl = parsedSc?.soundcloudUrl;
    const sourceUrl = parsedUrl?.sourceUrl ?? parsedSc?.sourceUrl;

    if (urlInput.trim() && !parsedUrl && !parsedSc) {
      setErrorMessage(
        "That YouTube or SoundCloud URL/ID was not recognized. Clear it to save as unlinked, or paste a valid OLAK5uy_, YouTube, or SoundCloud track/set URL.",
      );
      return;
    }

    const cleanedExtDraft: ExternalPlatformLinks = {};
    for (const key of EXTERNAL_PLATFORM_KEYS) {
      const raw = extLinks[key].trim();
      if (!raw) continue;
      const safe =
        key === "soundcloud"
          ? (sanitizeSoundCloudUrl(raw) ?? sanitizeHttpUrl(raw))
          : sanitizeHttpUrl(raw);
      if (!safe) {
        setErrorMessage(
          `${EXTERNAL_PLATFORM_META[key].label} link must be a valid http(s) URL.`,
        );
        return;
      }
      cleanedExtDraft[key] = safe;
    }
    const normalizedExternalLinks = normalizeExternalLinks(cleanedExtDraft);

    const parsedYear = year.trim() ? Number(year.trim()) : undefined;
    const rawCover = coverUrl.trim();
    const safeCover = rawCover ? sanitizeCoverUrl(rawCover) : undefined;
    if (rawCover && !safeCover) {
      setErrorMessage(
        "Cover Art URL must be an HTTPS URL on a YouTube or SoundCloud artwork host (e.g. i.ytimg.com, lh3.googleusercontent.com, or i1.sndcdn.com).",
      );
      return;
    }

    await onSave(
      {
        id: editingAlbum?.id,
        title: title.trim(),
        artist: artist.trim() || "Unknown Artist",
        year:
          parsedYear && Number.isFinite(parsedYear) ? parsedYear : undefined,
        kind,
        youtubePlaylistId: ytPlaylistId,
        youtubeVideoId: ytVideoId,
        soundcloudUrl: scUrl,
        externalLinks: normalizedExternalLinks,
        sourceUrl,
        coverUrl: safeCover,
        tags: normalizeTags(tagsInput.split(/[,\n]+/)),
        notes: notes.trim() || undefined,
        energy: energy ? normalizeScaleRating(Number(energy)) : undefined,
        valence: valence ? normalizeScaleRating(Number(valence)) : undefined,
        pace: pace || undefined,
        vocalStyle: vocalStyle || undefined,
        label: label.trim() || undefined,
        origin: origin.trim() || undefined,
        producers: normalizeStringList(producersInput),
        influences: normalizeStringList(influencesInput),
        moods: normalizeTags(moodsInput.split(/[,\n]+/)),
        textures: normalizeTags(texturesInput.split(/[,\n]+/)),
        themes: normalizeTags(themesInput.split(/[,\n]+/)),
      },
      selectedPlaylists,
    );
    onClose();
  }

  return (
    <div
      className="fixed inset-0 z-[60] bg-black/75 flex items-center justify-center p-4 font-sans"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="quick-add-modal-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl bg-slate-900 border-2 border-slate-700 rounded shadow-2xl max-h-[90vh] flex flex-col focus:outline-none"
      >
        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between shrink-0">
          <h2
            id="quick-add-modal-title"
            className="text-base font-bold text-slate-100"
          >
            {editingAlbum ? "Edit Album" : "Add Album"}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-1.5 rounded text-slate-400 hover:text-white hover:bg-slate-800"
          >
            <X size={18} />
          </button>
        </div>

        <form
          id="quick-add-form"
          onSubmit={handleSubmit}
          className="p-5 overflow-y-auto space-y-4 text-xs flex-1"
        >
          {/* URL-First: YouTube / SoundCloud URL + Auto-Lookup */}
          <div className="p-3 rounded bg-slate-950/70 border border-slate-800 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor="qa-stream-url"
                className="text-xs font-semibold text-slate-200"
              >
                Stream URL (YouTube / SoundCloud, optional)
              </label>
              <div className="flex items-center gap-1.5 text-[11px]">
                <a
                  href={searchLinks.ytMusicSearchUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 text-teal-300"
                >
                  Search YT Music <ExternalLink size={10} />
                </a>
                <a
                  href={searchLinks.youtubeAlbumSearchUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300"
                >
                  Search YouTube <ExternalLink size={10} />
                </a>
              </div>
            </div>

            <div className="flex gap-2">
              <input
                id="qa-stream-url"
                name="streamUrl"
                type="text"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder="Paste YouTube, YT Music, or SoundCloud URL..."
                className="flex-1 bg-slate-950 border border-slate-700 focus:border-teal-500 rounded px-3 py-2 font-mono text-xs text-slate-100 placeholder-slate-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={handleFetchMetadata}
                disabled={fetching || (!parsedUrl && !parsedSc)}
                title="Try keyless YouTube or SoundCloud oEmbed lookup"
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-teal-300 border border-slate-700 font-semibold shrink-0"
              >
                {fetching ? (
                  <Loader2 size={13} className="animate-spin" />
                ) : (
                  <Sparkles size={13} />
                )}
                Lookup
              </button>
            </div>
            {(parsedUrl || parsedSc) && (
              <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-teal-400">
                {parsedUrl?.youtubePlaylistId && (
                  <span className="px-1.5 py-0.5 rounded bg-teal-950/70 border border-teal-700/50">
                    Playlist: {parsedUrl.youtubePlaylistId}
                  </span>
                )}
                {parsedUrl?.youtubeVideoId && (
                  <span className="px-1.5 py-0.5 rounded bg-slate-950 border border-slate-700 text-slate-300">
                    Video: {parsedUrl.youtubeVideoId}
                  </span>
                )}
                {parsedSc && (
                  <span className="px-1.5 py-0.5 rounded bg-emerald-950/70 border border-emerald-700/60 text-emerald-300">
                    {parsedSc.isSet ? "SoundCloud Set" : "SoundCloud Track"}
                  </span>
                )}
              </div>
            )}
          </div>

          {/* Title & Artist */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="qa-title"
                className="block text-xs font-semibold text-slate-200 mb-1"
              >
                Album / Mix Title *
              </label>
              <input
                id="qa-title"
                name="albumTitle"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
                placeholder="e.g. Substrata"
                className="w-full bg-slate-950 border border-slate-700 focus:border-teal-500 rounded px-3 py-2 text-slate-100 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="qa-artist"
                className="block text-xs font-semibold text-slate-200 mb-1"
              >
                Artist
              </label>
              <input
                id="qa-artist"
                name="albumArtist"
                type="text"
                value={artist}
                onChange={(e) => setArtist(e.target.value)}
                placeholder="e.g. Biosphere"
                className="w-full bg-slate-950 border border-slate-700 focus:border-teal-500 rounded px-3 py-2 text-slate-100 focus:outline-none"
              />
            </div>
          </div>

          {/* Alternate Mobile App Links (collapsible for cleaner default form) */}
          <details
            open={hasAnyExtLinks}
            className="p-3 rounded bg-slate-950/50 border border-slate-800"
          >
            <summary className="cursor-pointer text-xs font-semibold text-slate-200 select-none flex items-center justify-between gap-2">
              <span>Alternate App Links (optional)</span>
              {filledExtLinksCount > 0 && (
                <span className="px-1.5 py-0.5 rounded bg-teal-950 border border-teal-700/60 font-mono text-[11px] text-teal-300">
                  {filledExtLinksCount} set
                </span>
              )}
            </summary>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-2.5">
              {EXTERNAL_PLATFORM_KEYS.map((key) => {
                const meta = EXTERNAL_PLATFORM_META[key];
                const inputId = `qa-ext-${key}`;
                return (
                  <div key={key}>
                    <label
                      htmlFor={inputId}
                      className="block text-[11px] text-slate-400 mb-1"
                    >
                      {meta.label}
                    </label>
                    <input
                      id={inputId}
                      name={`ext_${key}`}
                      type="url"
                      value={extLinks[key]}
                      onChange={(e) =>
                        setExtLinks((prev) => ({
                          ...prev,
                          [key]: e.target.value,
                        }))
                      }
                      placeholder={`Paste ${meta.label} URL...`}
                      className="w-full bg-slate-950 border border-slate-700 focus:border-teal-500 rounded px-2.5 py-1.5 font-mono text-xs text-slate-100 placeholder-slate-500 focus:outline-none"
                    />
                  </div>
                );
              })}
            </div>
          </details>

          {statusMessage && (
            <div className="px-3 py-2 rounded bg-slate-950 border border-teal-800/60 text-xs text-teal-300">
              {statusMessage}
            </div>
          )}

          {errorMessage && (
            <div className="px-3 py-2 rounded bg-rose-950/60 border border-rose-700 text-xs text-rose-200">
              {errorMessage}
            </div>
          )}

          {/* Year, Kind & Cover URL */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label
                htmlFor="qa-year"
                className="block text-xs font-semibold text-slate-200 mb-1"
              >
                Year
              </label>
              <input
                id="qa-year"
                name="albumYear"
                type="number"
                value={year}
                onChange={(e) => setYear(e.target.value)}
                placeholder="1997"
                className="w-full bg-slate-950 border border-slate-700 focus:border-teal-500 rounded px-3 py-2 font-mono text-slate-100 focus:outline-none"
              />
            </div>
            <div>
              <label
                htmlFor="qa-kind"
                className="block text-xs font-semibold text-slate-200 mb-1"
              >
                Type
              </label>
              <select
                id="qa-kind"
                name="albumKind"
                value={kind}
                onChange={(e) => setKind(e.target.value as AlbumKind)}
                className="w-full bg-slate-950 border border-slate-700 focus:border-teal-500 rounded px-2.5 py-2 text-slate-100 focus:outline-none"
              >
                <option value="album">Album</option>
                <option value="mix">DJ Mix</option>
                <option value="track">Track</option>
              </select>
            </div>
            <div className="col-span-2">
              <label
                htmlFor="qa-cover-url"
                className="block text-xs font-semibold text-slate-200 mb-1"
              >
                Cover Art URL
              </label>
              <input
                id="qa-cover-url"
                name="albumCoverUrl"
                type="url"
                value={coverUrl}
                onChange={(e) => setCoverUrl(e.target.value)}
                placeholder="https://i.ytimg.com/..."
                className="w-full bg-slate-950 border border-slate-700 focus:border-teal-500 rounded px-3 py-2 font-mono text-xs text-slate-100 focus:outline-none"
              />
            </div>
          </div>

          {/* Vibe / Genre Tags */}
          <div>
            <label
              htmlFor="qa-tags"
              className="block text-xs font-semibold text-slate-200 mb-1"
            >
              Genre &amp; Vibe Tags (comma-separated)
            </label>
            <input
              id="qa-tags"
              name="albumTags"
              type="text"
              value={tagsInput}
              onChange={(e) => setTagsInput(e.target.value)}
              placeholder="ambient, arctic, late-night, instrumental"
              className="w-full bg-slate-950 border border-slate-700 focus:border-teal-500 rounded px-3 py-2 font-mono text-xs text-slate-100 focus:outline-none"
            />
            {unselectedSuggestedTags.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1">
                {unselectedSuggestedTags.map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => toggleSuggestedTag(tag)}
                    className="px-2 py-0.5 rounded bg-slate-950 border border-slate-800 hover:border-teal-500/60 font-mono text-[11px] text-slate-400 hover:text-teal-300"
                  >
                    + {tag}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Notes */}
          <div>
            <label
              htmlFor="qa-notes"
              className="block text-xs font-semibold text-slate-200 mb-1"
            >
              Album Description / Notes
            </label>
            <textarea
              id="qa-notes"
              name="albumNotes"
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Listening context, pressing notes, or vibe description..."
              className="w-full bg-slate-950 border border-slate-700 focus:border-teal-500 rounded px-3 py-2 text-slate-100 focus:outline-none resize-none"
            />
          </div>

          {/* Progression & Lineage Metadata */}
          <details className="rounded border border-slate-800 bg-slate-950/60 p-3">
            <summary className="cursor-pointer text-xs font-semibold text-teal-300 select-none flex items-center justify-between gap-2">
              <span>Progression &amp; Lineage Metadata (Optional)</span>
              {filledProgressionCount > 0 && (
                <span className="px-1.5 py-0.5 rounded bg-teal-950 border border-teal-700/60 font-mono text-[11px] text-teal-200">
                  {filledProgressionCount} filled
                </span>
              )}
            </summary>
            <div className="mt-3 space-y-3">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <div>
                  <label
                    htmlFor="qa-energy"
                    className="block text-[11px] text-slate-400 mb-1"
                  >
                    Energy (1–5)
                  </label>
                  <select
                    id="qa-energy"
                    name="albumEnergy"
                    value={energy}
                    onChange={(e) => setEnergy(e.target.value)}
                    className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1.5 text-slate-100"
                  >
                    <option value="">Unset</option>
                    <option value="1">1 · Ambient</option>
                    <option value="2">2 · Low</option>
                    <option value="3">3 · Mid</option>
                    <option value="4">4 · High</option>
                    <option value="5">5 · Peak</option>
                  </select>
                </div>
                <div>
                  <label
                    htmlFor="qa-valence"
                    className="block text-[11px] text-slate-400 mb-1"
                  >
                    Mood Tone (1–5)
                  </label>
                  <select
                    id="qa-valence"
                    name="albumValence"
                    value={valence}
                    onChange={(e) => setValence(e.target.value)}
                    className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1.5 text-slate-100"
                  >
                    <option value="">Unset</option>
                    <option value="1">1 · Bleak</option>
                    <option value="2">2 · Dark</option>
                    <option value="3">3 · Wistful</option>
                    <option value="4">4 · Warm</option>
                    <option value="5">5 · Bright</option>
                  </select>
                </div>
                <div>
                  <label
                    htmlFor="qa-pace"
                    className="block text-[11px] text-slate-400 mb-1"
                  >
                    Pace
                  </label>
                  <select
                    id="qa-pace"
                    name="albumPace"
                    value={pace}
                    onChange={(e) => setPace(e.target.value as TempoPace | "")}
                    className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1.5 text-slate-100"
                  >
                    <option value="">Unset</option>
                    <option value="slow">Slow</option>
                    <option value="mid">Mid</option>
                    <option value="driving">Driving</option>
                  </select>
                </div>
                <div>
                  <label
                    htmlFor="qa-vocals"
                    className="block text-[11px] text-slate-400 mb-1"
                  >
                    Vocals
                  </label>
                  <select
                    id="qa-vocals"
                    name="albumVocals"
                    value={vocalStyle}
                    onChange={(e) =>
                      setVocalStyle(e.target.value as VocalPresence | "")
                    }
                    className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1.5 text-slate-100"
                  >
                    <option value="">Unset</option>
                    <option value="instrumental">Instrumental</option>
                    <option value="sparse">Sparse</option>
                    <option value="vocal">Vocal</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div>
                  <label
                    htmlFor="qa-label"
                    className="block text-[11px] text-slate-400 mb-1"
                  >
                    Record Label
                  </label>
                  <input
                    id="qa-label"
                    name="albumLabel"
                    type="text"
                    value={label}
                    onChange={(e) => setLabel(e.target.value)}
                    placeholder="e.g. Matador, ECM"
                    className="w-full bg-slate-900 border border-slate-700 rounded px-2.5 py-1.5 text-slate-100"
                  />
                </div>
                <div>
                  <label
                    htmlFor="qa-origin"
                    className="block text-[11px] text-slate-400 mb-1"
                  >
                    Origin / Scene
                  </label>
                  <input
                    id="qa-origin"
                    name="albumOrigin"
                    type="text"
                    value={origin}
                    onChange={(e) => setOrigin(e.target.value)}
                    placeholder="e.g. Austin, TX / Pacific NW"
                    className="w-full bg-slate-900 border border-slate-700 rounded px-2.5 py-1.5 text-slate-100"
                  />
                </div>
                <div>
                  <label
                    htmlFor="qa-producers"
                    className="block text-[11px] text-slate-400 mb-1"
                  >
                    Producers (comma-separated)
                  </label>
                  <input
                    id="qa-producers"
                    name="albumProducers"
                    type="text"
                    value={producersInput}
                    onChange={(e) => setProducersInput(e.target.value)}
                    placeholder="e.g. Steve Albini, Isaac Brock"
                    className="w-full bg-slate-900 border border-slate-700 rounded px-2.5 py-1.5 text-slate-100"
                  />
                </div>
                <div>
                  <label
                    htmlFor="qa-influences"
                    className="block text-[11px] text-slate-400 mb-1"
                  >
                    Influences / Lineage Artists
                  </label>
                  <input
                    id="qa-influences"
                    name="albumInfluences"
                    type="text"
                    value={influencesInput}
                    onChange={(e) => setInfluencesInput(e.target.value)}
                    placeholder="e.g. Townes Van Zandt, Modest Mouse"
                    className="w-full bg-slate-900 border border-slate-700 rounded px-2.5 py-1.5 text-slate-100"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <div>
                  <label
                    htmlFor="qa-moods"
                    className="block text-[11px] text-slate-400 mb-1"
                  >
                    Moods
                  </label>
                  <input
                    id="qa-moods"
                    name="albumMoods"
                    type="text"
                    value={moodsInput}
                    onChange={(e) => setMoodsInput(e.target.value)}
                    placeholder="brooding, wistful"
                    className="w-full bg-slate-900 border border-slate-700 rounded px-2.5 py-1.5 text-slate-100"
                  />
                </div>
                <div>
                  <label
                    htmlFor="qa-textures"
                    className="block text-[11px] text-slate-400 mb-1"
                  >
                    Textures
                  </label>
                  <input
                    id="qa-textures"
                    name="albumTextures"
                    type="text"
                    value={texturesInput}
                    onChange={(e) => setTexturesInput(e.target.value)}
                    placeholder="room-mic, pedal-steel"
                    className="w-full bg-slate-900 border border-slate-700 rounded px-2.5 py-1.5 text-slate-100"
                  />
                </div>
                <div>
                  <label
                    htmlFor="qa-themes"
                    className="block text-[11px] text-slate-400 mb-1"
                  >
                    Themes
                  </label>
                  <input
                    id="qa-themes"
                    name="albumThemes"
                    type="text"
                    value={themesInput}
                    onChange={(e) => setThemesInput(e.target.value)}
                    placeholder="winter-solitude, highway"
                    className="w-full bg-slate-900 border border-slate-700 rounded px-2.5 py-1.5 text-slate-100"
                  />
                </div>
              </div>
            </div>
          </details>

          {/* Playlists assignment */}
          {playlists.length > 0 && (
            <fieldset>
              <legend className="block text-xs font-semibold text-slate-200 mb-1.5">
                Include in Playlists
              </legend>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-32 overflow-y-auto">
                {playlists.map((pl) => {
                  const checked = selectedPlaylists.includes(pl.id);
                  const cbId = `qa-pl-${pl.id}`;
                  return (
                    <label
                      key={pl.id}
                      htmlFor={cbId}
                      className={`flex items-center gap-2 px-2.5 py-1.5 rounded border cursor-pointer ${
                        checked
                          ? "bg-teal-950/50 border-teal-500/60 text-teal-200"
                          : "bg-slate-950 border-slate-800 text-slate-400"
                      }`}
                    >
                      <input
                        id={cbId}
                        name="assignPlaylists"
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
            </fieldset>
          )}

        </form>

        {/* Sticky Footer Actions */}
        <div className="px-5 py-3.5 border-t border-slate-800 bg-slate-900 shrink-0 rounded-b flex items-center justify-between gap-3 text-xs">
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
              className="px-4 py-2 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold uppercase"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="quick-add-form"
              className="px-5 py-2 rounded bg-teal-700 hover:bg-teal-600 text-white font-bold uppercase border border-teal-500"
            >
              {editingAlbum ? "Save Changes" : "Add Album"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
