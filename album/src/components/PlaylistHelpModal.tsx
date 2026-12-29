"use client";

import { useEffect, useState } from "react";
import { Check, Code2, Copy, HelpCircle, X } from "lucide-react";
import {
  PLAYLIST_EXAMPLE_JSON,
  PLAYLIST_EXAMPLE_YAML,
  buildPlaylistGuideMarkdown,
  type GuideExampleFormat,
} from "../sync/playlistGuide";

interface PlaylistHelpModalProps {
  open: boolean;
  onClose: () => void;
}

export function PlaylistHelpModal({ open, onClose }: PlaylistHelpModalProps) {
  const [copied, setCopied] = useState(false);
  const [exampleFormat, setExampleFormat] =
    useState<GuideExampleFormat>("yaml");

  async function handleCopyMarkdown() {
    const text = buildPlaylistGuideMarkdown(exampleFormat);
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      const textarea = document.createElement("textarea");
      textarea.value = text;
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.select();
      try {
        document.execCommand("copy");
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      } finally {
        document.body.removeChild(textarea);
      }
    }
  }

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
        aria-labelledby="playlist-help-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-3xl max-h-[85vh] overflow-y-auto bg-slate-900 border border-slate-700 rounded-lg shadow-2xl font-mono text-slate-200"
      >
        {/* Header */}
        <div className="sticky top-0 z-10 bg-slate-900/95 backdrop-blur px-5 py-4 border-b border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <HelpCircle size={18} className="text-teal-400 shrink-0" />
            <h2
              id="playlist-help-title"
              className="text-sm font-black uppercase tracking-wider text-slate-100"
            >
              Playlist Building Guide
            </h2>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void handleCopyMarkdown()}
              title={`Copy this guide + ${exampleFormat.toUpperCase()} example as Markdown`}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded bg-slate-950 hover:bg-slate-800 border border-slate-700 hover:border-teal-500/60 text-[11px] font-bold uppercase text-teal-300 transition-colors"
            >
              {copied ? <Check size={13} /> : <Copy size={13} />}
              {copied
                ? `Copied (${exampleFormat.toUpperCase()})`
                : `Copy as Markdown (${exampleFormat.toUpperCase()})`}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="p-1.5 rounded bg-slate-950 border border-slate-800 text-slate-400 hover:text-white hover:border-slate-600"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        <div className="p-5 space-y-5 text-xs leading-relaxed">
          {/* Size Estimates */}
          <section className="space-y-2.5">
            <h3 className="text-[11px] font-bold uppercase tracking-widest text-teal-400">
              Sweet-Spot Size &amp; Subsections
            </h3>
            <p className="font-sans text-slate-300 text-sm">
              Assuming roughly <strong className="text-white">45 min per album</strong> (60 min per mix), aim for a pool large enough for interesting orderings without burying albums you want to revisit.
            </p>
            <div className="overflow-x-auto border border-slate-800 rounded">
              <table className="w-full text-left border-collapse">
                <thead className="bg-slate-950 text-[10px] uppercase tracking-wider text-slate-400">
                  <tr>
                    <th className="px-3 py-2 border-b border-slate-800">Playlist Size</th>
                    <th className="px-3 py-2 border-b border-slate-800">Albums</th>
                    <th className="px-3 py-2 border-b border-slate-800">Subsections</th>
                    <th className="px-3 py-2 border-b border-slate-800">Cycle (~2/day)</th>
                    <th className="px-3 py-2 border-b border-slate-800">Best For</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80 text-[11px]">
                  <tr className="bg-slate-900/60">
                    <td className="px-3 py-2 font-bold text-slate-100 whitespace-nowrap">Focused Crate</td>
                    <td className="px-3 py-2 text-teal-300 whitespace-nowrap">12–20</td>
                    <td className="px-3 py-2 whitespace-nowrap">2–3 (5–8 ea)</td>
                    <td className="px-3 py-2 whitespace-nowrap">~1–2 weeks</td>
                    <td className="px-3 py-2 font-sans text-slate-300">Tight mood/scene pools where repeats are welcome.</td>
                  </tr>
                  <tr className="bg-teal-950/20">
                    <td className="px-3 py-2 font-bold text-teal-200 whitespace-nowrap">Core Rotation</td>
                    <td className="px-3 py-2 text-teal-300 font-bold whitespace-nowrap">25–50</td>
                    <td className="px-3 py-2 whitespace-nowrap">4–6 (5–12 ea)</td>
                    <td className="px-3 py-2 whitespace-nowrap">~2–4 weeks</td>
                    <td className="px-3 py-2 font-sans text-slate-200">Best balance for arcs, drift, Weighted A/B, and 3h–9h sessions.</td>
                  </tr>
                  <tr className="bg-slate-900/60">
                    <td className="px-3 py-2 font-bold text-slate-100 whitespace-nowrap">Deep Archive</td>
                    <td className="px-3 py-2 text-teal-300 whitespace-nowrap">60–100</td>
                    <td className="px-3 py-2 whitespace-nowrap">6–8 (8–15 ea)</td>
                    <td className="px-3 py-2 whitespace-nowrap">~1–2 months</td>
                    <td className="px-3 py-2 font-sans text-slate-300">Broad genres; play by subsection or Filter Part to stay focused.</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p className="text-[11px] text-slate-400">
              Past ~100 albums, split into separate mood, tempo, or sub-genre playlists so played records actually come back around. Keep subsections distinct by listening function (e.g., <em>Opener / Warm-Up</em>, <em>Daily Anthems</em>, <em>Storytelling</em>, <em>Late-Night Drift</em>), and leave <strong className="text-slate-200">Back Catalogue</strong> at the end for overflow or unsorted finds.
            </p>
          </section>

          {/* Ordering & Session Settings */}
          <section className="space-y-2.5">
            <h3 className="text-[11px] font-bold uppercase tracking-widest text-teal-400">
              Rotation Modes &amp; Session Length
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="p-3 rounded bg-slate-950/70 border border-slate-800 space-y-1.5">
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-200">
                  Ordered / Arc Modes
                </div>
                <ul className="space-y-1 text-[11px] text-slate-300 font-sans">
                  <li><strong className="text-slate-100">Energy Arc / Ramp:</strong> uses <code>energy</code> (1–5), <code>valence</code> (1–5), and roles (<code>opener</code>, <code>peak</code>, <code>closer</code>). Mix low, mid, and high energy records.</li>
                  <li><strong className="text-slate-100">Sonic Drift:</strong> chains shared <code>textures</code>, <code>moods</code>, <code>pace</code>, <code>label</code>, <code>origin</code>, <code>producers</code>, and <code>influences</code>.</li>
                  <li><strong className="text-slate-100">Chronological:</strong> follows release <code>year</code> (spans eras evenly inside capped sessions).</li>
                  <li><strong className="text-slate-100">Sequential:</strong> honors your exact drag order with no artist reordering.</li>
                </ul>
              </div>
              <div className="p-3 rounded bg-slate-950/70 border border-slate-800 space-y-1.5">
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-200">
                  Discovery / Radio Modes
                </div>
                <ul className="space-y-1 text-[11px] text-slate-300 font-sans">
                  <li><strong className="text-slate-100">Shuffle:</strong> weights away from recent plays and remembers completed albums per playlist across reloads (reset via <code>Cycle X/Y</code>).</li>
                  <li><strong className="text-slate-100">Longest Unplayed / Least Played:</strong> surfaces neglected records first; incomplete skips under 5 min don&apos;t trigger cooldown.</li>
                  <li><strong className="text-slate-100">Weighted A/B:</strong> interleaves tiers — roughly <strong className="text-slate-100">20% Heavy</strong> (anchors), <strong className="text-slate-100">55% Medium</strong>, and <strong className="text-slate-100">25% Deep</strong> cuts.</li>
                </ul>
              </div>
            </div>
            <p className="text-[11px] text-slate-300 font-sans">
              <strong className="text-slate-100">Session Time (1.5h–18h / Full):</strong> shapes only the current listening block (~4 albums at 3h, ~8 at 6h, ~16 at 12h). Short blocks (&le; 3h) transition across energy/eras faster, alert you at the top when finished, and auto-switch to shuffle over the rest of the view.
            </p>
          </section>

          {/* Other Playlist Settings */}
          <section className="space-y-2">
            <h3 className="text-[11px] font-bold uppercase tracking-widest text-teal-400">
              Other Playlist Settings
            </h3>
            <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] text-slate-300 font-sans">
              <li className="p-2.5 rounded bg-slate-950/60 border border-slate-800">
                <strong className="text-slate-100 block font-mono text-[10px] uppercase mb-0.5">Time Slot &amp; Season</strong>
                Optional context labels for sidebar filtering and the <em>Right Now</em> preset. Leave unset for anytime playlists.
              </li>
              <li className="p-2.5 rounded bg-slate-950/60 border border-slate-800">
                <strong className="text-slate-100 block font-mono text-[10px] uppercase mb-0.5">Tags &amp; Description</strong>
                Add concise lowercase tags for fast cross-playlist filtering. Notes render as full-width Markdown beneath the title.
              </li>
              <li className="p-2.5 rounded bg-slate-950/60 border border-slate-800">
                <strong className="text-slate-100 block font-mono text-[10px] uppercase mb-0.5">Artist Variety</strong>
                All non-Sequential queues automatically separate back-to-back albums by the same artist; mixing artists across subsections helps most.
              </li>
              <li className="p-2.5 rounded bg-slate-950/60 border border-slate-800">
                <strong className="text-slate-100 block font-mono text-[10px] uppercase mb-0.5">Single-Playlist YAML / JSON</strong>
                Inside <em>Edit Playlist</em>, use the <code>YAML / JSON</code> tab to export or import just that playlist when batch-enriching metadata with an AI or IDE.
              </li>
              <li className="p-2.5 rounded bg-slate-950/60 border border-slate-800 sm:col-span-2">
                <strong className="text-slate-100 block font-mono text-[10px] uppercase mb-0.5">Incremental Metadata</strong>
                You don&apos;t need every field on day one. Start with playable URLs, <code>year</code>, <code>energy</code>, and tier/role; fill <code>label</code>, <code>origin</code>, <code>producers</code>, <code>influences</code>, and <code>moods</code> over time.
              </li>
            </ul>
          </section>

          {/* Separate Format Example Frame (YAML / JSON tabs) */}
          <section
            aria-label="Playlist Import Format Example"
            className="rounded-lg border border-slate-700 bg-slate-950/90 overflow-hidden"
          >
            <div className="px-4 py-2.5 border-b border-slate-800 bg-slate-950 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Code2 size={14} className="text-teal-400 shrink-0" />
                <h3 className="text-[11px] font-bold uppercase tracking-widest text-teal-300">
                  Complete Import Format Example
                </h3>
              </div>
              <div
                role="tablist"
                aria-label="Format example tabs"
                className="inline-flex rounded border border-slate-700 bg-slate-900 p-0.5"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={exampleFormat === "yaml"}
                  onClick={() => setExampleFormat("yaml")}
                  className={`px-2.5 py-1 rounded text-[10px] font-bold uppercase tracking-wider transition-colors ${
                    exampleFormat === "yaml"
                      ? "bg-teal-700 text-white"
                      : "text-slate-400 hover:text-white"
                  }`}
                >
                  YAML
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={exampleFormat === "json"}
                  onClick={() => setExampleFormat("json")}
                  className={`px-2.5 py-1 rounded text-[10px] font-bold uppercase tracking-wider transition-colors ${
                    exampleFormat === "json"
                      ? "bg-teal-700 text-white"
                      : "text-slate-400 hover:text-white"
                  }`}
                >
                  JSON
                </button>
              </div>
            </div>

            <div className="px-4 py-2.5 border-b border-slate-800/80 bg-slate-900/40 text-[11px] text-slate-400 space-y-1">
              <p className="font-sans text-slate-300">
                Paste into any LLM web chat with <strong className="text-teal-300">Copy as Markdown</strong> above (includes whichever format tab is selected) to generate ready-to-import playlists.
              </p>
              <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[10px] text-slate-400">
                <span>
                  <strong className="text-slate-300">IDs:</strong> <code>yt:</code> / <code>ytv:</code> / <code>sc:</code> / <code>pending:</code>
                </span>
                <span>
                  <strong className="text-slate-300">pace:</strong> <code>slow|mid|driving</code>
                </span>
                <span>
                  <strong className="text-slate-300">vocalStyle:</strong> <code>instrumental|sparse|vocal</code>
                </span>
                <span>
                  <strong className="text-slate-300">tiers:</strong> <code>heavy|medium|deep</code>
                </span>
                <span>
                  <strong className="text-slate-300">roles:</strong> <code>opener|anchor|bridge|peak|contrast|closer</code>
                </span>
                <span>
                  <strong className="text-slate-300">timeSlot:</strong> <code>daybreak|midday|sundown|twilight</code>
                </span>
                <span>
                  <strong className="text-slate-300">season:</strong> <code>clean-slate|thaw|open-road|haze|autumn|hearth</code>
                </span>
              </div>
            </div>

            <pre className="p-4 text-[11px] leading-relaxed text-slate-200 overflow-x-auto max-h-80 overflow-y-auto select-text">
              <code>
                {exampleFormat === "json"
                  ? PLAYLIST_EXAMPLE_JSON
                  : PLAYLIST_EXAMPLE_YAML}
              </code>
            </pre>
          </section>
        </div>

        <div className="px-5 py-3 border-t border-slate-800 bg-slate-950/60 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded bg-teal-700 hover:bg-teal-600 text-white text-xs font-bold uppercase tracking-wider border border-teal-500"
          >
            Got It
          </button>
        </div>
      </div>
    </div>
  );
}
