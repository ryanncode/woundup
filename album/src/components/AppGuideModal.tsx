"use client";

import { useRef } from "react";
import {
  BookOpen,
  Disc3,
  FileText,
  FolderSync,
  HelpCircle,
  Keyboard,
  ListMusic,
  Play,
  SlidersHorizontal,
  Smartphone,
  X,
} from "lucide-react";
import { useDialogFocusTrap } from "./shared";

interface AppGuideModalProps {
  open: boolean;
  onClose: () => void;
  onOpenPlaylistHelp?: () => void;
}

export function AppGuideModal({
  open,
  onClose,
  onOpenPlaylistHelp,
}: AppGuideModalProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  useDialogFocusTrap(open, dialogRef, onClose);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[70] bg-black/75 flex items-center justify-center p-4 font-sans"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="app-guide-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-3xl max-h-[85vh] overflow-y-auto bg-slate-900 border border-slate-700 rounded-lg shadow-2xl text-slate-200 focus:outline-none"
      >
        {/* Header */}
        <div className="sticky top-0 z-10 bg-slate-900/95 backdrop-blur px-5 py-4 border-b border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <BookOpen size={18} className="text-teal-400 shrink-0" />
            <div className="min-w-0">
              <h2
                id="app-guide-title"
                className="text-sm font-black uppercase tracking-wider text-slate-100"
              >
                Using Wound Up Album Rotation
              </h2>
              <p className="text-[11px] text-slate-400 truncate">
                Local-first full-album &amp; mix rotation player — everything stays in your browser unless you enable sync.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-1.5 rounded bg-slate-950 border border-slate-800 text-slate-400 hover:text-white hover:border-slate-600 shrink-0"
          >
            <X size={16} />
          </button>
        </div>

        <div className="p-5 space-y-5 text-xs leading-relaxed">
          {/* Quick Start */}
          <section className="space-y-2.5">
            <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-widest text-teal-400">
              <Play size={13} />
              <h3>Quick Start</h3>
            </div>
            <ol className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <li className="p-3 rounded bg-slate-950/70 border border-slate-800 space-y-1">
                <div className="font-mono text-[10px] font-bold uppercase text-teal-300">
                  1. Pick a Playlist
                </div>
                <p className="text-slate-300">
                  Choose a playlist in the sidebar, narrow by subsection pill at the top, or click{" "}
                  <strong className="text-slate-100">Defaults</strong> /{" "}
                  <strong className="text-slate-100">New Playlist</strong> to build your own.
                </p>
              </li>
              <li className="p-3 rounded bg-slate-950/70 border border-slate-800 space-y-1">
                <div className="font-mono text-[10px] font-bold uppercase text-teal-300">
                  2. Set Mode &amp; Session
                </div>
                <p className="text-slate-300">
                  Pick a <strong className="text-slate-100">Rotation Mode</strong> (e.g. Energy Arc, Sonic Drift, Shuffle) and a{" "}
                  <strong className="text-slate-100">Session Time</strong> (<code className="font-mono text-teal-300">1.5h–18h</code> or Full).
                </p>
              </li>
              <li className="p-3 rounded bg-slate-950/70 border border-slate-800 space-y-1">
                <div className="font-mono text-[10px] font-bold uppercase text-teal-300">
                  3. Press Play
                </div>
                <p className="text-slate-300">
                  Hit <strong className="text-slate-100">Play</strong> on the toolbar or any album row to start rotating. When your timed session finishes, rotation alerts you and rolls into shuffle.
                </p>
              </li>
            </ol>
          </section>

          {/* Playback, Queue & Mobile */}
          <section className="space-y-2.5">
            <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-widest text-teal-400">
              <Disc3 size={13} />
              <h3>Player, Queue &amp; Sources</h3>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="p-3 rounded bg-slate-950/60 border border-slate-800 space-y-1.5">
                <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-slate-200">
                  Supported Links &amp; Auto-Fill
                </div>
                <p className="text-slate-300">
                  Embeds <strong className="text-slate-100">YouTube / YT Music playlists</strong> (<code className="font-mono text-[11px] text-teal-300">OLAK5uy_</code>, <code className="font-mono text-[11px] text-teal-300">PL…</code>),{" "}
                  <strong className="text-slate-100">full-album videos</strong>, and{" "}
                  <strong className="text-slate-100">SoundCloud tracks/sets</strong>. In{" "}
                  <strong className="text-slate-100">Add Album</strong>, paste a URL and click{" "}
                  <strong className="text-slate-100">Lookup</strong> to auto-fill title, artist, and cover art.
                </p>
              </div>
              <div className="p-3 rounded bg-slate-950/60 border border-slate-800 space-y-1.5">
                <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-slate-200">
                  Queue, Mini-Player &amp; Skip Tracks
                </div>
                <p className="text-slate-300">
                  Open the <strong className="text-slate-100">Queue</strong> drawer in the player to drag upcoming albums, jump straight to any record, or remove items (<code className="font-mono text-[11px]">X</code>). Scrolling down pops up a fixed mini-player. Use{" "}
                  <strong className="text-slate-100">Settings → Skip Tracks</strong> to globally bypass ads or filler tracks inside unofficial playlists.
                </p>
              </div>
            </div>
            <div className="p-3 rounded bg-slate-950/60 border border-slate-800 flex items-start gap-2.5">
              <Smartphone size={15} className="text-teal-400 shrink-0 mt-0.5" />
              <div className="text-slate-300">
                <strong className="text-slate-100">Mobile &amp; Native Apps:</strong>{" "}
                <strong className="text-slate-100">Screen Awake</strong> keeps browser playback running while your screen stays on. For locked-screen listening, tap an album&apos;s{" "}
                <strong className="text-slate-100">YouTube / SoundCloud / Spotify / Apple Music / Bandcamp</strong> link to open the native app, then click{" "}
                <strong className="text-slate-100">Mark Played</strong> to log it in your rotation history.
              </div>
            </div>
          </section>

          {/* Organizing, Filtering & History */}
          <section className="space-y-2.5">
            <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-widest text-teal-400">
              <ListMusic size={13} />
              <h3>Organizing, Rotation Modes &amp; Filters</h3>
            </div>
            <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-slate-300">
              <li className="p-3 rounded bg-slate-950/60 border border-slate-800">
                <strong className="text-slate-100 block font-mono text-[10px] uppercase mb-1">
                  Drag-to-Reorder &amp; Subsections
                </strong>
                Drag album rows straight across subsection dividers (and{" "}
                <strong className="text-slate-100">Back Catalogue</strong>) to regroup them. Drag playlists up/down in the sidebar to set your own sidebar order.
              </li>
              <li className="p-3 rounded bg-slate-950/60 border border-slate-800">
                <strong className="text-slate-100 block font-mono text-[10px] uppercase mb-1">
                  9 Rotation Modes
                </strong>
                <strong className="text-slate-100">Ordered / Arc:</strong> Sequential, Energy Arc, Energy Ramp, Sonic Drift, Chronological.{" "}
                <strong className="text-slate-100">Discovery:</strong> Shuffle (full-cycle memory across reloads), Longest Unplayed, Least Played, Weighted A/B.
              </li>
              <li className="p-3 rounded bg-slate-950/60 border border-slate-800">
                <strong className="text-slate-100 block font-mono text-[10px] uppercase mb-1">
                  <SlidersHorizontal size={11} className="inline mr-1 -mt-0.5 text-teal-400" />
                  Filters, Tags &amp; Cooldown
                </strong>
                Click <strong className="text-slate-100">Filter</strong> inside a playlist to slice by energy, pace, vocals, or{" "}
                <strong className="text-slate-100">Hide Played Within</strong> (<code className="font-mono text-[11px]">7d/30d/60d</code>). Brief accidental skips under 5 minutes never trigger cooldown or play counts.
              </li>
              <li className="p-3 rounded bg-slate-950/60 border border-slate-800">
                <strong className="text-slate-100 block font-mono text-[10px] uppercase mb-1">
                  Rediscover &amp; Playback History
                </strong>
                <strong className="text-slate-100">Rediscover</strong> surfaces unplayed or neglected records;{" "}
                <strong className="text-slate-100">Playback History</strong> tracks monthly &amp; yearly breakdowns by playlist, artist, and tag plus 90-day coverage.
              </li>
            </ul>
          </section>

          {/* Importing, LLM Curation & Sync */}
          <section className="space-y-2.5">
            <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-widest text-teal-400">
              <FolderSync size={13} />
              <h3>Importing, AI Playlist Building &amp; Sync</h3>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="p-3 rounded bg-slate-950/60 border border-slate-800 space-y-1.5">
                <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-slate-200 flex items-center gap-1.5">
                  <FileText size={12} className="text-teal-400" />
                  Import &amp; LLM Workflow
                </div>
                <p className="text-slate-300">
                  Use the top-right <strong className="text-slate-100">Import</strong> button to paste or upload Markdown lists (<code className="font-mono text-[11px]">.md</code>) or structured{" "}
                  <code className="font-mono text-[11px]">.yaml</code>/<code className="font-mono text-[11px]">.json</code> playlists and backups. You can also edit any single playlist directly under{" "}
                  <strong className="text-slate-100">Edit Playlist → YAML / JSON</strong>.
                </p>
                {onOpenPlaylistHelp && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenPlaylistHelp();
                    }}
                    className="inline-flex items-center gap-1.5 mt-1 px-2.5 py-1 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 hover:border-teal-500/60 text-[11px] font-semibold text-teal-300 transition-colors"
                  >
                    <HelpCircle size={12} />
                    Open Playlist &amp; LLM Schema Help
                  </button>
                )}
              </div>

              <div className="p-3 rounded bg-slate-950/60 border border-slate-800 space-y-1.5">
                <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-slate-200 flex items-center gap-1.5">
                  <FolderSync size={12} className="text-teal-400" />
                  Backup &amp; Cross-Device Sync
                </div>
                <p className="text-slate-300">
                  All data is stored locally in IndexedDB. Open <strong className="text-slate-100">Settings → Sync</strong> to connect:
                </p>
                <ul className="list-disc pl-4 space-y-0.5 text-[11px] text-slate-300">
                  <li>
                    <strong className="text-slate-100">Direct Disk Sync</strong> (desktop Chromium — great for Syncthing / IDE).
                  </li>
                  <li>
                    <strong className="text-slate-100">Private GitHub Repo Sync</strong> (Firefox, Safari, Chrome, desktop &amp; mobile).
                  </li>
                  <li>
                    <strong className="text-slate-100">Local Helper CLI</strong> (<code className="font-mono text-[10px]">127.0.0.1</code> bridge for Firefox/Safari + Syncthing).
                  </li>
                </ul>
              </div>
            </div>
          </section>

          {/* Shortcuts */}
          <section className="space-y-2">
            <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-widest text-teal-400">
              <Keyboard size={13} />
              <h3>Handy Tips &amp; Shortcuts</h3>
            </div>
            <div className="p-3 rounded bg-slate-950/60 border border-slate-800 flex flex-wrap gap-x-5 gap-y-1.5 text-[11px] text-slate-300">
              <span>
                <kbd className="px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 font-mono text-[10px] text-slate-200">
                  Esc
                </kbd>{" "}
                Close modals &amp; drawers
              </span>
              <span>
                <kbd className="px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 font-mono text-[10px] text-slate-200">
                  ↑ / ↓
                </kbd>{" "}
                Reorder focused sidebar playlists
              </span>
              <span>
                <kbd className="px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 font-mono text-[10px] text-slate-200">
                  ← / →
                </kbd>{" "}
                Resize sidebar divider
              </span>
              <span>
                <strong className="text-slate-100">Queue Next</strong> inserts an album right after the current one without interrupting playback.
              </span>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
