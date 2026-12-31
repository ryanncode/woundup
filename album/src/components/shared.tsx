"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import { Disc3 } from "lucide-react";
import {
  sanitizeCoverUrl,
  type AlbumKind,
  type ExternalPlatformKey,
  type PlaylistArcRole,
  type RotationMode,
  type RotationTier,
  type SeasonSlot,
  type TempoPace,
  type TimeSlot,
  type VocalPresence,
} from "../types/schema";

export const ROTATION_MODE_META: Record<
  RotationMode,
  { short: string; label: string; hint: string }
> = {
  sequential: {
    short: "SEQ",
    label: "Sequential Order",
    hint: "Plays albums in your exact curated playlist order.",
  },
  "energy-arc": {
    short: "ARC",
    label: "Energy Arc (Warm-Up → Peak → Cool)",
    hint: "Climbs from openers toward peak energy and winds back down cleanly.",
  },
  "energy-ramp": {
    short: "RAMP",
    label: "Energy & Pace Ramp",
    hint: "Orders from calmest / slowest up to highest intensity.",
  },
  "sonic-drift": {
    short: "DRIFT",
    label: "Sonic & Lineage Drift",
    hint: "Chains neighboring textures, energy, mood, labels, producers, and influences.",
  },
  chronological: {
    short: "YEAR",
    label: "Chronological Lineage",
    hint: "Follows release years from earliest roots to newest releases.",
  },
  shuffle: {
    short: "SHUF",
    label: "Shuffle",
    hint: "Shuffles all included albums in a non-repeating rotation.",
  },
  "dusty-first": {
    short: "IDLE",
    label: "Longest Unplayed",
    hint: "Prioritizes albums you haven't played yet or haven't spun recently.",
  },
  "least-played": {
    short: "LEAST",
    label: "Least Played",
    hint: "Prioritizes albums with the fewest completed plays.",
  },
  "weighted-ab": {
    short: "A/B",
    label: "Weighted A/B Radio",
    hint: "Interleaves Heavy anchors more often alongside Medium & Deep Cut picks.",
  },
};

export const TIER_META: Record<
  RotationTier,
  { short: string; label: string; next: RotationTier }
> = {
  heavy: { short: "HVY", label: "Heavy Rotation", next: "medium" },
  medium: { short: "MED", label: "Medium Rotation", next: "deep" },
  deep: { short: "DEEP", label: "Deep Cut", next: "heavy" },
};

export const TIME_SLOT_LABELS: Record<TimeSlot, string> = {
  daybreak: "Daybreak (AM)",
  midday: "Midday (PM)",
  sundown: "Sundown (Eve)",
  twilight: "Twilight (Night)",
};

export const SEASON_LABELS: Record<SeasonSlot, string> = {
  "clean-slate": "Clean Slate (Jan–Feb)",
  thaw: "Thaw & Bloom (Mar–May)",
  "open-road": "Open Road (May–Jul)",
  haze: "Haze (Aug–Sep)",
  autumn: "Autumn (Sep–Nov)",
  hearth: "The Hearth (Nov–Dec)",
};

export const KIND_LABELS: Record<AlbumKind, string> = {
  album: "Album",
  mix: "DJ Mix",
  track: "Track",
};

export const PACE_LABELS: Record<TempoPace, string> = {
  slow: "Slow",
  mid: "Mid Pace",
  driving: "Driving",
};

export const VOCAL_LABELS: Record<VocalPresence, string> = {
  instrumental: "Instrumental",
  sparse: "Sparse Vocals",
  vocal: "Vocal",
};

export const ARC_ROLE_LABELS: Record<PlaylistArcRole, string> = {
  opener: "Opener",
  anchor: "Anchor",
  bridge: "Bridge",
  peak: "Peak",
  contrast: "Contrast",
  closer: "Closer",
};

export const EXTERNAL_PLATFORM_META: Record<
  ExternalPlatformKey,
  { label: string; short: string; placeholder: string }
> = {
  spotify: {
    label: "Spotify",
    short: "Spotify",
    placeholder: "https://open.spotify.com/album/...",
  },
  appleMusic: {
    label: "Apple Music",
    short: "Apple Music",
    placeholder: "https://music.apple.com/album/...",
  },
  bandcamp: {
    label: "Bandcamp",
    short: "Bandcamp",
    placeholder: "https://artist.bandcamp.com/album/...",
  },
  soundcloud: {
    label: "SoundCloud",
    short: "SoundCloud",
    placeholder: "https://soundcloud.com/artist/sets/album",
  },
};

export function useEscapeKey(active: boolean, onEscape: () => void) {
  const onEscapeRef = useRef(onEscape);
  useEffect(() => {
    onEscapeRef.current = onEscape;
  });

  useEffect(() => {
    if (!active) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onEscapeRef.current();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [active]);
}

const FOCUSABLE_SELECTOR = [
  'a[href]:not([tabindex="-1"])',
  'button:not([disabled]):not([tabindex="-1"])',
  'input:not([disabled]):not([type="hidden"]):not([tabindex="-1"])',
  'select:not([disabled]):not([tabindex="-1"])',
  'textarea:not([disabled]):not([tabindex="-1"])',
  'summary:not([tabindex="-1"])',
  '[tabindex]:not([tabindex="-1"])',
].join(",");

function getVisibleFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (el) => {
      if (el.hasAttribute("disabled")) return false;
      if (el.getAttribute("aria-hidden") === "true") return false;
      const style = window.getComputedStyle(el);
      if (style.display === "none" || style.visibility === "hidden") return false;
      return el.offsetParent !== null || style.position === "fixed";
    },
  );
}

/**
 * Shared WCAG 2.1 dialog focus trap:
 * - Captures previously focused element and restores focus on close
 * - Moves initial focus inside the dialog container
 * - Traps Tab / Shift+Tab within visible focusable descendants
 * - Closes on Escape
 */
export function useDialogFocusTrap(
  active: boolean,
  containerRef: RefObject<HTMLElement | null>,
  onClose: () => void,
) {
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    if (!active) return;
    const container = containerRef.current;
    if (!container) return;

    const previouslyFocused =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;

    const focusInitial = () => {
      if (!container.contains(document.activeElement)) {
        const autoEl = container.querySelector<HTMLElement>("[autofocus]");
        const focusables = getVisibleFocusableElements(container);
        const target = autoEl ?? focusables[0] ?? container;
        target.focus({ preventScroll: true });
      }
    };

    const raf = window.requestAnimationFrame(focusInitial);

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (e.key !== "Tab") return;

      const focusables = getVisibleFocusableElements(container);
      if (focusables.length === 0) {
        e.preventDefault();
        container.focus();
        return;
      }

      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const activeEl = document.activeElement as HTMLElement | null;

      if (e.shiftKey) {
        if (!activeEl || !container.contains(activeEl) || activeEl === first) {
          e.preventDefault();
          last.focus();
        }
      } else {
        if (!activeEl || !container.contains(activeEl) || activeEl === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown, true);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener("keydown", handleKeyDown, true);
      if (previouslyFocused && previouslyFocused.isConnected) {
        previouslyFocused.focus({ preventScroll: true });
      }
    };
  }, [active, containerRef]);
}

/** Strips markdown headings/formatting and extracts clean lead prose for 1-line previews. */
export function extractPlainTextPreview(raw: string): string {
  const lines = raw.replace(/\r\n/g, "\n").split("\n");
  const proseParts: string[] = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (/^#{1,6}\s+/.test(trimmed)) {
      if (proseParts.length > 0) break;
      continue;
    }
    const cleaned = trimmed
      .replace(/^>\s*/, "")
      .replace(/^[-*]\s+/, "")
      .replace(/\*\*([^*]+)\*\*/g, "$1")
      .replace(/\*([^*]+)\*/g, "$1")
      .replace(/`([^`]+)`/g, "$1")
      .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
      .replace(/\s+/g, " ")
      .trim();
    if (cleaned) {
      proseParts.push(cleaned);
      if (proseParts.join(" ").length >= 180) break;
    }
  }
  return proseParts.join(" ").trim();
}

export function formatPlayCount(count: number): string {
  return `${count} ${count === 1 ? "play" : "plays"}`;
}

export function formatDuration(seconds?: number): string {
  if (!seconds || !Number.isFinite(seconds) || seconds <= 0) return "--:--";
  const total = Math.floor(seconds);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hrs > 0) {
    return `${hrs}h ${String(mins).padStart(2, "0")}m`;
  }
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

export function formatRelativePlay(
  lastPlayedAt?: string,
  daysSinceLastPlay?: number,
): string {
  if (!lastPlayedAt || daysSinceLastPlay === undefined) return "Never played";
  if (daysSinceLastPlay === 0) return "Played today";
  if (daysSinceLastPlay === 1) return "1d ago";
  return `${daysSinceLastPlay}d ago`;
}

const SLEEVE_PALETTES = [
  {
    bg: "from-slate-900 via-teal-950/80 to-slate-950",
    accent: "text-teal-400/75",
    ring: "border-teal-500/20",
  },
  {
    bg: "from-slate-900 via-indigo-950/80 to-slate-950",
    accent: "text-indigo-300/75",
    ring: "border-indigo-400/20",
  },
  {
    bg: "from-slate-900 via-amber-950/70 to-slate-950",
    accent: "text-amber-300/75",
    ring: "border-amber-400/20",
  },
  {
    bg: "from-slate-900 via-rose-950/70 to-slate-950",
    accent: "text-rose-300/75",
    ring: "border-rose-400/20",
  },
  {
    bg: "from-slate-900 via-emerald-950/75 to-slate-950",
    accent: "text-emerald-300/75",
    ring: "border-emerald-400/20",
  },
  {
    bg: "from-slate-900 via-sky-950/75 to-slate-950",
    accent: "text-sky-300/75",
    ring: "border-sky-400/20",
  },
  {
    bg: "from-slate-900 via-purple-950/75 to-slate-950",
    accent: "text-purple-300/75",
    ring: "border-purple-400/20",
  },
];

function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

const YOUTUBE_LETTERBOX_THUMB_RE =
  /^https:\/\/(?:i\d?\.ytimg\.com|img\.youtube\.com)\/vi\/[^/]+\/(?:hq|sd)?default\.jpg(?:$|\?)/i;

export function AlbumArtwork({
  coverUrl,
  title,
  artist,
  year,
  size = "card",
  className = "w-full aspect-square",
}: {
  coverUrl?: string;
  title: string;
  artist: string;
  year?: number;
  size?: "thumb" | "card";
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  const safeCoverUrl = sanitizeCoverUrl(coverUrl);
  const needsLetterboxCrop = Boolean(
    safeCoverUrl && YOUTUBE_LETTERBOX_THUMB_RE.test(safeCoverUrl),
  );

  if (safeCoverUrl && !failed) {
    return (
      <div
        className={`relative overflow-hidden bg-slate-950 border border-slate-800 ${className}`}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={safeCoverUrl}
          alt={`${artist} — ${title}`}
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className={`w-full h-full object-cover ${
            needsLetterboxCrop ? "scale-[1.35]" : ""
          }`}
        />
      </div>
    );
  }

  const palette =
    SLEEVE_PALETTES[
      hashSeed(`${artist.toLowerCase()}::${title.toLowerCase()}`) %
        SLEEVE_PALETTES.length
    ];
  const initials =
    `${artist.slice(0, 1)}${title.slice(0, 1)}`.toUpperCase() || "WU";

  if (size === "thumb") {
    return (
      <div
        className={`relative overflow-hidden bg-gradient-to-br ${palette.bg} border border-slate-800 flex items-center justify-center select-none ${className}`}
      >
        <span
          className={`font-mono text-[11px] font-bold tracking-wider uppercase ${palette.accent}`}
        >
          {initials}
        </span>
      </div>
    );
  }

  return (
    <div
      className={`relative overflow-hidden bg-gradient-to-br ${palette.bg} border border-slate-800 flex flex-col justify-between p-3 select-none ${className}`}
    >
      <div
        aria-hidden="true"
        className={`absolute -right-5 -bottom-5 w-24 h-24 rounded-full border-4 ${palette.ring} opacity-50 flex items-center justify-center pointer-events-none`}
      >
        <Disc3 className={palette.accent} size={40} />
      </div>
      <div className="relative z-10 flex items-center justify-between gap-1">
        <span className="text-[11px] font-sans font-semibold text-slate-300/90 truncate">
          {artist}
        </span>
        {year && (
          <span className="text-[11px] font-mono tabular-nums text-slate-400/80 shrink-0">
            {year}
          </span>
        )}
      </div>
      <div className="relative z-10 mt-auto pt-4">
        <div className="text-sm font-sans font-bold text-slate-100 leading-snug line-clamp-3">
          {title}
        </div>
      </div>
    </div>
  );
}
