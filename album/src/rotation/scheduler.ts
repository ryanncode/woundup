import {
  AlbumRecord,
  RotationMode,
  RotationTier,
  SeasonSlot,
  TimeSlot,
} from "../types/schema";
import { AlbumPlaybackStats } from "./filter";

function compareByDustiness(
  aId: string,
  bId: string,
  statsMap: Map<string, AlbumPlaybackStats>,
  originalIndex: Map<string, number>,
): number {
  const aStats = statsMap.get(aId);
  const bStats = statsMap.get(bId);
  const aNever = aStats?.isNeverPlayed ?? true;
  const bNever = bStats?.isNeverPlayed ?? true;

  if (aNever !== bNever) {
    return aNever ? -1 : 1;
  }

  if (!aNever && !bNever && aStats?.lastPlayedAt && bStats?.lastPlayedAt) {
    const aMs = Date.parse(aStats.lastPlayedAt);
    const bMs = Date.parse(bStats.lastPlayedAt);
    if (aMs !== bMs) return aMs - bMs;
  }

  return (originalIndex.get(aId) ?? 0) - (originalIndex.get(bId) ?? 0);
}

function compareByLeastPlayed(
  aId: string,
  bId: string,
  statsMap: Map<string, AlbumPlaybackStats>,
  originalIndex: Map<string, number>,
): number {
  const aStats = statsMap.get(aId);
  const bStats = statsMap.get(bId);
  const aPlays = aStats?.completedCount ?? 0;
  const bPlays = bStats?.completedCount ?? 0;
  if (aPlays !== bPlays) return aPlays - bPlays;

  const aTotalPlays = aStats?.playCount ?? 0;
  const bTotalPlays = bStats?.playCount ?? 0;
  if (aTotalPlays !== bTotalPlays) return aTotalPlays - bTotalPlays;

  return compareByDustiness(aId, bId, statsMap, originalIndex);
}

export function shuffleArray<T>(items: readonly T[], rng = Math.random): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/**
 * Interleaves Heavy / Medium / Deep Cut albums using a radio A/B rotation cadence:
 * heavy anchors appear more frequently upfront/interleaved, while medium & deep cuts
 * provide variety ordered dustiest-first within each tier.
 */
function buildWeightedAbQueue(
  uniqueIds: string[],
  statsMap: Map<string, AlbumPlaybackStats>,
  originalIndex: Map<string, number>,
  albumTiers?: Record<string, RotationTier>,
): string[] {
  const heavy: string[] = [];
  const medium: string[] = [];
  const deep: string[] = [];

  for (const id of uniqueIds) {
    const tier = albumTiers?.[id] ?? "medium";
    if (tier === "heavy") heavy.push(id);
    else if (tier === "deep") deep.push(id);
    else medium.push(id);
  }

  const byDust = (a: string, b: string) =>
    compareByDustiness(a, b, statsMap, originalIndex);
  heavy.sort(byDust);
  medium.sort(byDust);
  deep.sort(byDust);

  // Pattern cycle: Heavy -> Medium -> Medium -> Heavy -> Medium -> Deep
  const pattern: RotationTier[] = [
    "heavy",
    "medium",
    "medium",
    "heavy",
    "medium",
    "deep",
  ];
  const pools: Record<RotationTier, string[]> = {
    heavy: [...heavy],
    medium: [...medium],
    deep: [...deep],
  };

  const out: string[] = [];
  let cursor = 0;
  let guard = 0;
  const maxSteps = uniqueIds.length * 4;

  while (
    (pools.heavy.length > 0 ||
      pools.medium.length > 0 ||
      pools.deep.length > 0) &&
    guard < maxSteps
  ) {
    guard += 1;
    const tier = pattern[cursor % pattern.length];
    cursor += 1;
    const pool = pools[tier];
    if (pool.length > 0) {
      out.push(pool.shift()!);
    }
  }

  return out;
}

export function buildRotationQueue(
  albumIds: readonly string[],
  mode: RotationMode,
  statsMap: Map<string, AlbumPlaybackStats>,
  options?: {
    startAlbumId?: string;
    albumTiers?: Record<string, RotationTier>;
    rng?: () => number;
  },
): string[] {
  const uniqueIds = Array.from(new Set(albumIds));
  if (uniqueIds.length === 0) return [];

  const originalIndex = new Map<string, number>();
  uniqueIds.forEach((id, idx) => originalIndex.set(id, idx));

  let ordered: string[];
  switch (mode) {
    case "shuffle": {
      ordered = shuffleArray(uniqueIds, options?.rng);
      break;
    }
    case "dusty-first": {
      ordered = [...uniqueIds].sort((a, b) =>
        compareByDustiness(a, b, statsMap, originalIndex),
      );
      break;
    }
    case "least-played": {
      ordered = [...uniqueIds].sort((a, b) =>
        compareByLeastPlayed(a, b, statsMap, originalIndex),
      );
      break;
    }
    case "weighted-ab": {
      ordered = buildWeightedAbQueue(
        uniqueIds,
        statsMap,
        originalIndex,
        options?.albumTiers,
      );
      break;
    }
    case "sequential":
    default: {
      ordered = [...uniqueIds];
      break;
    }
  }

  if (options?.startAlbumId) {
    const startIdx = ordered.indexOf(options.startAlbumId);
    if (startIdx > 0) {
      ordered = [
        ...ordered.slice(startIdx),
        ...ordered.slice(0, startIdx),
      ];
    }
  }

  return ordered;
}

export function getAdjacentQueueAlbum(
  queue: readonly string[],
  currentAlbumId: string | null,
  direction: "next" | "prev",
): string | null {
  if (queue.length === 0) return null;
  if (!currentAlbumId) return queue[0];
  const idx = queue.indexOf(currentAlbumId);
  if (idx === -1) return queue[0];
  if (direction === "next") {
    return queue[(idx + 1) % queue.length];
  }
  return queue[(idx - 1 + queue.length) % queue.length];
}

export function moveAlbumInList(
  albumIds: readonly string[],
  fromIndex: number,
  toIndex: number,
): string[] {
  if (
    fromIndex < 0 ||
    fromIndex >= albumIds.length ||
    toIndex < 0 ||
    toIndex >= albumIds.length ||
    fromIndex === toIndex
  ) {
    return [...albumIds];
  }
  const copy = [...albumIds];
  const [moved] = copy.splice(fromIndex, 1);
  copy.splice(toIndex, 0, moved);
  return copy;
}

export function moveAlbumToEdge(
  albumIds: readonly string[],
  albumId: string,
  edge: "top" | "bottom",
): string[] {
  const idx = albumIds.indexOf(albumId);
  if (idx === -1) return [...albumIds];
  const rest = albumIds.filter((id) => id !== albumId);
  return edge === "top" ? [albumId, ...rest] : [...rest, albumId];
}

export function reorderPlaylistAlbums(
  albumIds: readonly string[],
  strategy: "dusty" | "least-played" | "alpha" | "shuffle",
  albumMap: Map<string, AlbumRecord>,
  statsMap: Map<string, AlbumPlaybackStats>,
): string[] {
  const originalIndex = new Map<string, number>();
  albumIds.forEach((id, idx) => originalIndex.set(id, idx));

  switch (strategy) {
    case "dusty":
      return [...albumIds].sort((a, b) =>
        compareByDustiness(a, b, statsMap, originalIndex),
      );
    case "least-played":
      return [...albumIds].sort((a, b) =>
        compareByLeastPlayed(a, b, statsMap, originalIndex),
      );
    case "alpha":
      return [...albumIds].sort((a, b) => {
        const aTitle = albumMap.get(a)?.title ?? a;
        const bTitle = albumMap.get(b)?.title ?? b;
        return aTitle.localeCompare(bTitle);
      });
    case "shuffle":
      return shuffleArray(albumIds);
  }
}

export function getCurrentContextSlots(now = new Date()): {
  timeSlot: TimeSlot;
  season: SeasonSlot;
} {
  const hour = now.getHours();
  let timeSlot: TimeSlot;
  if (hour >= 5 && hour < 11) timeSlot = "daybreak";
  else if (hour >= 11 && hour < 16) timeSlot = "midday";
  else if (hour >= 16 && hour < 20) timeSlot = "sundown";
  else timeSlot = "twilight";

  const month = now.getMonth() + 1; // 1-12
  const day = now.getDate();
  let season: SeasonSlot;
  if (month === 1 || month === 2) {
    season = "clean-slate";
  } else if (month === 3 || month === 4 || (month === 5 && day <= 15)) {
    season = "thaw";
  } else if (month === 5 || month === 6 || month === 7) {
    season = "open-road";
  } else if (month === 8 || (month === 9 && day <= 15)) {
    season = "haze";
  } else if (month === 9 || month === 10 || (month === 11 && day <= 15)) {
    season = "dark-academia";
  } else {
    season = "hearth";
  }

  return { timeSlot, season };
}
