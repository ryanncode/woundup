import {
  AlbumRecord,
  PlaylistArcRole,
  RotationMode,
  RotationTier,
  SeasonSlot,
  TempoPace,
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

const PACE_RANK: Record<TempoPace, number> = {
  slow: 1,
  mid: 2,
  driving: 3,
};

function getEffectiveEnergy(
  album: AlbumRecord | undefined,
  role: PlaylistArcRole | undefined,
): number {
  if (album?.energy !== undefined) return album.energy;
  if (album?.pace === "slow") return 2;
  if (album?.pace === "driving") return 4.5;
  if (role === "opener" || role === "closer") return 2;
  if (role === "peak") return 5;
  return 3;
}

function getEffectivePaceRank(album: AlbumRecord | undefined): number {
  return album?.pace ? PACE_RANK[album.pace] : 2;
}

function countLowerOverlap(
  aList: readonly string[] | undefined,
  bList: readonly string[] | undefined,
): number {
  if (!aList?.length || !bList?.length) return 0;
  const bSet = new Set(bList.map((s) => s.trim().toLowerCase()).filter(Boolean));
  let hits = 0;
  for (const item of aList) {
    if (bSet.has(item.trim().toLowerCase())) hits += 1;
  }
  return hits;
}

function scoreTransitionAffinity(
  curId: string,
  candId: string,
  albumsById: Map<string, AlbumRecord> | undefined,
  albumRoles: Record<string, PlaylistArcRole> | undefined,
  albumAxes: Record<string, string[]> | undefined,
): number {
  const cur = albumsById?.get(curId);
  const cand = albumsById?.get(candId);
  if (!cur || !cand) return 0;

  let score = 0;

  const curArtist = cur.artist.trim().toLowerCase();
  const candArtist = cand.artist.trim().toLowerCase();
  if (curArtist && candArtist && curArtist === candArtist && curArtist !== "unknown artist") {
    score -= 8;
  }

  const energyDiff = Math.abs(
    getEffectiveEnergy(cur, albumRoles?.[curId]) -
      getEffectiveEnergy(cand, albumRoles?.[candId]),
  );
  score += Math.max(0, 4 - energyDiff * 1.25);

  if (cur.valence !== undefined && cand.valence !== undefined) {
    score += Math.max(0, 3 - Math.abs(cur.valence - cand.valence));
  }

  if (cur.pace && cand.pace) {
    if (cur.pace === cand.pace) score += 2;
    else if (Math.abs(PACE_RANK[cur.pace] - PACE_RANK[cand.pace]) === 2) score -= 1;
  }

  if (cur.vocalStyle && cand.vocalStyle && cur.vocalStyle === cand.vocalStyle) {
    score += 1.5;
  }

  score += countLowerOverlap(cur.textures, cand.textures) * 2;
  score += countLowerOverlap(cur.moods, cand.moods) * 1.5;
  score += countLowerOverlap(cur.themes, cand.themes) * 1.5;
  score += Math.min(3, countLowerOverlap(cur.tags, cand.tags)) * 1;
  score += countLowerOverlap(albumAxes?.[curId], albumAxes?.[candId]) * 2;
  score += countLowerOverlap(cur.producers, cand.producers) * 3;
  score += countLowerOverlap(cur.influences, cand.influences) * 2;

  if (cur.label && cand.label && cur.label.trim().toLowerCase() === cand.label.trim().toLowerCase()) {
    score += 2.5;
  }
  if (cur.origin && cand.origin && cur.origin.trim().toLowerCase() === cand.origin.trim().toLowerCase()) {
    score += 2;
  }

  // Direct artist <-> influence bridge edge
  const curInf = new Set((cur.influences ?? []).map((s) => s.trim().toLowerCase()));
  const candInf = new Set((cand.influences ?? []).map((s) => s.trim().toLowerCase()));
  if ((candArtist && curInf.has(candArtist)) || (curArtist && candInf.has(curArtist))) {
    score += 3.5;
  }

  return score;
}

function buildEnergyRampQueue(
  uniqueIds: readonly string[],
  albumsById: Map<string, AlbumRecord> | undefined,
  albumRoles: Record<string, PlaylistArcRole> | undefined,
  originalIndex: Map<string, number>,
): string[] {
  const roleWeight = (id: string) => {
    const role = albumRoles?.[id];
    if (role === "opener") return -1;
    if (role === "closer") return 1;
    return 0;
  };
  return [...uniqueIds].sort((a, b) => {
    const rDiff = roleWeight(a) - roleWeight(b);
    if (rDiff !== 0) return rDiff;
    const eDiff =
      getEffectiveEnergy(albumsById?.get(a), albumRoles?.[a]) -
      getEffectiveEnergy(albumsById?.get(b), albumRoles?.[b]);
    if (eDiff !== 0) return eDiff;
    const pDiff =
      getEffectivePaceRank(albumsById?.get(a)) -
      getEffectivePaceRank(albumsById?.get(b));
    if (pDiff !== 0) return pDiff;
    return (originalIndex.get(a) ?? 0) - (originalIndex.get(b) ?? 0);
  });
}

function buildEnergyArcQueue(
  uniqueIds: readonly string[],
  albumsById: Map<string, AlbumRecord> | undefined,
  albumRoles: Record<string, PlaylistArcRole> | undefined,
  originalIndex: Map<string, number>,
): string[] {
  const openers: string[] = [];
  const peaks: string[] = [];
  const closers: string[] = [];
  const body: string[] = [];

  for (const id of uniqueIds) {
    const role = albumRoles?.[id];
    if (role === "opener") openers.push(id);
    else if (role === "closer") closers.push(id);
    else if (role === "peak") peaks.push(id);
    else body.push(id);
  }

  const byEnergyAsc = (a: string, b: string) => {
    const diff =
      getEffectiveEnergy(albumsById?.get(a), albumRoles?.[a]) -
      getEffectiveEnergy(albumsById?.get(b), albumRoles?.[b]);
    if (diff !== 0) return diff;
    return (originalIndex.get(a) ?? 0) - (originalIndex.get(b) ?? 0);
  };

  openers.sort(byEnergyAsc);
  closers.sort((a, b) => -byEnergyAsc(a, b));
  body.sort(byEnergyAsc);

  const ascending: string[] = [];
  const descending: string[] = [];
  body.forEach((id, idx) => {
    if (idx % 2 === 0) ascending.push(id);
    else descending.push(id);
  });
  descending.reverse();

  return [...openers, ...ascending, ...peaks, ...descending, ...closers];
}

function buildChronologicalQueue(
  uniqueIds: readonly string[],
  albumsById: Map<string, AlbumRecord> | undefined,
  originalIndex: Map<string, number>,
): string[] {
  return [...uniqueIds].sort((a, b) => {
    const aYear = albumsById?.get(a)?.year ?? Number.MAX_SAFE_INTEGER;
    const bYear = albumsById?.get(b)?.year ?? Number.MAX_SAFE_INTEGER;
    if (aYear !== bYear) return aYear - bYear;
    return (originalIndex.get(a) ?? 0) - (originalIndex.get(b) ?? 0);
  });
}

function buildSonicDriftQueue(
  uniqueIds: readonly string[],
  albumsById: Map<string, AlbumRecord> | undefined,
  albumRoles: Record<string, PlaylistArcRole> | undefined,
  albumAxes: Record<string, string[]> | undefined,
  originalIndex: Map<string, number>,
  startAlbumId?: string,
): string[] {
  if (uniqueIds.length <= 1) return [...uniqueIds];

  const remaining = new Set(uniqueIds);
  let current =
    startAlbumId && remaining.has(startAlbumId)
      ? startAlbumId
      : uniqueIds.find((id) => albumRoles?.[id] === "opener") ??
        uniqueIds.find((id) => albumRoles?.[id] === "anchor") ??
        uniqueIds[0];

  const out: string[] = [current];
  remaining.delete(current);

  while (remaining.size > 0) {
    let bestId: string | null = null;
    let bestScore = -Infinity;

    for (const cand of remaining) {
      let score = scoreTransitionAffinity(
        current,
        cand,
        albumsById,
        albumRoles,
        albumAxes,
      );
      if (albumRoles?.[cand] === "closer" && remaining.size > 1) {
        score -= 2;
      }
      if (
        bestId === null ||
        score > bestScore ||
        (score === bestScore &&
          (originalIndex.get(cand) ?? 0) < (originalIndex.get(bestId) ?? 0))
      ) {
        bestScore = score;
        bestId = cand;
      }
    }

    if (!bestId) break;
    out.push(bestId);
    remaining.delete(bestId);
    current = bestId;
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
    albumRoles?: Record<string, PlaylistArcRole>;
    albumAxes?: Record<string, string[]>;
    albumsById?: Map<string, AlbumRecord>;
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
    case "energy-arc": {
      ordered = buildEnergyArcQueue(
        uniqueIds,
        options?.albumsById,
        options?.albumRoles,
        originalIndex,
      );
      break;
    }
    case "energy-ramp": {
      ordered = buildEnergyRampQueue(
        uniqueIds,
        options?.albumsById,
        options?.albumRoles,
        originalIndex,
      );
      break;
    }
    case "sonic-drift": {
      ordered = buildSonicDriftQueue(
        uniqueIds,
        options?.albumsById,
        options?.albumRoles,
        options?.albumAxes,
        originalIndex,
        options?.startAlbumId,
      );
      break;
    }
    case "chronological": {
      ordered = buildChronologicalQueue(
        uniqueIds,
        options?.albumsById,
        originalIndex,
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
  strategy:
    | "dusty"
    | "least-played"
    | "alpha"
    | "shuffle"
    | "energy-arc"
    | "energy-ramp"
    | "sonic-drift"
    | "chronological",
  albumMap: Map<string, AlbumRecord>,
  statsMap: Map<string, AlbumPlaybackStats>,
  options?: {
    albumRoles?: Record<string, PlaylistArcRole>;
    albumAxes?: Record<string, string[]>;
  },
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
    case "energy-arc":
      return buildEnergyArcQueue(
        albumIds,
        albumMap,
        options?.albumRoles,
        originalIndex,
      );
    case "energy-ramp":
      return buildEnergyRampQueue(
        albumIds,
        albumMap,
        options?.albumRoles,
        originalIndex,
      );
    case "sonic-drift":
      return buildSonicDriftQueue(
        albumIds,
        albumMap,
        options?.albumRoles,
        options?.albumAxes,
        originalIndex,
      );
    case "chronological":
      return buildChronologicalQueue(albumIds, albumMap, originalIndex);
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
