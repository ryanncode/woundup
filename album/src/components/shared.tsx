"use client";

import { useEffect, useState } from "react";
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
  useEffect(() => {
    if (!active) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onEscape();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [active, onEscape]);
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

export function AlbumArtwork({
  coverUrl,
  title,
  artist,
  className = "w-full aspect-square",
}: {
  coverUrl?: string;
  title: string;
  artist: string;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  const safeCoverUrl = sanitizeCoverUrl(coverUrl);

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
          className="w-full h-full object-cover"
        />
      </div>
    );
  }

  const initials =
    `${artist.slice(0, 1)}${title.slice(0, 1)}`.toUpperCase() || "WU";

  return (
    <div
      className={`relative overflow-hidden bg-gradient-to-br from-slate-900 via-slate-950 to-teal-950/50 border border-slate-800 flex flex-col items-center justify-center p-2 text-center select-none ${className}`}
    >
      <Disc3 className="text-teal-500/60 mb-1.5" size={26} />
      <span className="text-[11px] font-bold tracking-widest text-slate-400 uppercase">
        {initials}
      </span>
    </div>
  );
}
