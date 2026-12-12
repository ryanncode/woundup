"use client";

import { useState } from "react";
import { Disc3 } from "lucide-react";
import type { RotationMode } from "../types/schema";

export const ROTATION_MODE_META: Record<
  RotationMode,
  { short: string; label: string; hint: string }
> = {
  sequential: {
    short: "SEQ",
    label: "Sequential Order",
    hint: "Plays albums in your exact curated playlist order.",
  },
  shuffle: {
    short: "SHUF",
    label: "Shuffle",
    hint: "Shuffles all included albums in a non-repeating rotation.",
  },
  "dusty-first": {
    short: "DUSTY",
    label: "Dusty First",
    hint: "Prioritizes unplayed and longest-untouched albums first.",
  },
  "least-played": {
    short: "LEAST",
    label: "Least Played",
    hint: "Prioritizes albums with the fewest completed plays.",
  },
};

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

  if (coverUrl && !failed) {
    return (
      <div
        className={`relative overflow-hidden bg-slate-950 border border-slate-800 ${className}`}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={coverUrl}
          alt={`${artist} — ${title}`}
          loading="lazy"
          onError={() => setFailed(true)}
          className="w-full h-full object-cover"
        />
      </div>
    );
  }

  const initials = `${artist.slice(0, 1)}${title.slice(0, 1)}`.toUpperCase() || "WU";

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
