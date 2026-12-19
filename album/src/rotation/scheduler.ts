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

function getFreshnessWeight(stats: AlbumPlaybackStats | undefined): number {
  if (!stats || stats.isNeverPlayed) return 1.6;
  const days = stats.daysSinceLastPlay;
  if (days === undefined) return 1.4;
  if (days < 3) return 0.15;
  if (days < 14) return 0.45;
  if (days < 30) return 0.85;
  if (days < 60) return 1.15;
  return 1.5;
}

/**
 * Recency-weighted shuffle (Efraimidis-Spirakis): gently pushes recently played
 * albums toward the back while keeping randomness and preventing new-album starvation.
 */
function buildFreshShuffleQueue(
  uniqueIds: readonly string[],
  statsMap: Map<string, AlbumPlaybackStats>,
  rng = Math.random,
): string[] {
  if (uniqueIds.length <= 1) return [...uniqueIds];
  return uniqueIds
    .map((id) => {
      const weight = getFreshnessWeight(statsMap.get(id));
      const key = Math.log(Math.max(1e-9, rng())) / weight;
      return { id, key };
    })
    .sort((a, b) => b.key - a.key)
    .map((entry) => entry.id);
}

function getNormalizedArtist(album: AlbumRecord | undefined): string {
  const raw = album?.artist?.trim().toLowerCase() ?? "";
  if (!raw || raw === "unknown artist") return "";
  return raw;
}

/**
 * Greedy-repair post-pass separating adjacent identical artists in non-sequential queues
 * without disturbing index 0 (so an explicit startAlbumId always stays pinned first).
 */
export function separateAdjacentArtists(
  orderedIds: readonly string[],
  albumsById: Map<string, AlbumRecord> | undefined,
): string[] {
  if (!albumsById || orderedIds.length <= 2) return [...orderedIds];
  const out = [...orderedIds];

  for (let i = 1; i < out.length; i++) {
    const prevArtist = getNormalizedArtist(albumsById.get(out[i - 1]));
    const curArtist = getNormalizedArtist(albumsById.get(out[i]));
    if (!prevArtist || prevArtist !== curArtist) continue;

    let swapIdx = -1;
    for (let j = i + 1; j < out.length; j++) {
      const candArtist = getNormalizedArtist(albumsById.get(out[j]));
      if (candArtist !== prevArtist) {
        swapIdx = j;
        break;
      }
    }

    if (swapIdx !== -1) {
      const [moved] = out.splice(swapIdx, 1);
      out.splice(i, 0, moved);
    }
  }

  // If the final element still collides with its predecessor, pull it to the earliest valid slot >= 1
  const lastIdx = out.length - 1;
  const lastArtist = getNormalizedArtist(albumsById.get(out[lastIdx]));
  const prevLastArtist = getNormalizedArtist(albumsById.get(out[lastIdx - 1]));
  if (lastArtist && lastArtist === prevLastArtist) {
    for (let k = 1; k < lastIdx; k++) {
      const leftArtist = getNormalizedArtist(albumsById.get(out[k - 1]));
      const rightArtist = getNormalizedArtist(albumsById.get(out[k]));
      if (leftArtist !== lastArtist && rightArtist !== lastArtist) {
        const [moved] = out.splice(lastIdx, 1);
        out.splice(k, 0, moved);
        break;
      }
    }
  }

  return out;
}

/** Picks a freshness-weighted random playable album, avoiding currentAlbumId when alternatives exist. */
export function pickRandomAlbumId(
  candidateIds: readonly string[],
  statsMap: Map<string, AlbumPlaybackStats>,
  currentAlbumId?: string | null,
  rng = Math.random,
): string | null {
  const unique = Array.from(new Set(candidateIds));
  if (unique.length === 0) return null;
  const pool =
    unique.length > 1 && currentAlbumId
      ? unique.filter((id) => id !== currentAlbumId)
      : unique;
  if (pool.length === 1) return pool[0];

  let totalWeight = 0;
  const weights = pool.map((id) => {
    const w = getFreshnessWeight(statsMap.get(id));
    totalWeight += w;
    return w;
  });

  let pick = rng() * totalWeight;
  for (let i = 0; i < pool.length; i++) {
    pick -= weights[i];
    if (pick <= 0) return pool[i];
  }
  return pool[pool.length - 1];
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

const DEFAULT_ALBUM_DURATION_SECONDS = 45 * 60;
const DEFAULT_MIX_DURATION_SECONDS = 60 * 60;
const DEFAULT_TRACK_DURATION_SECONDS = 4 * 60;
const SHORT_SESSION_SECONDS_THRESHOLD = 180 * 60;

/** Estimates playback duration for an album or mix when explicit durationSeconds is missing. */
export function estimateAlbumDurationSeconds(
  album: AlbumRecord | undefined,
): number {
  if (album?.durationSeconds && album.durationSeconds > 0) {
    return album.durationSeconds;
  }
  if (album?.kind === "mix") return DEFAULT_MIX_DURATION_SECONDS;
  if (album?.kind === "track") return DEFAULT_TRACK_DURATION_SECONDS;
  return DEFAULT_ALBUM_DURATION_SECONDS;
}

export function estimateQueueDurationSeconds(
  ids: readonly string[],
  albumsById: Map<string, AlbumRecord> | undefined,
): number {
  let total = 0;
  for (const id of ids) {
    total += estimateAlbumDurationSeconds(albumsById?.get(id));
  }
  return total;
}

export function formatSessionDurationLabel(minutes: number | null): string {
  if (!minutes || minutes <= 0) return "Full";
  if (minutes % 60 === 0) return `${minutes / 60}h`;
  return `${Number((minutes / 60).toFixed(1))}h`;
}

function estimateTargetAlbumCount(
  ids: readonly string[],
  targetSeconds: number,
  albumsById: Map<string, AlbumRecord> | undefined,
): number {
  if (ids.length <= 1) return ids.length;
  const totalSeconds = estimateQueueDurationSeconds(ids, albumsById);
  const avgSeconds = totalSeconds / ids.length;
  if (avgSeconds <= 0) return ids.length;
  return Math.max(1, Math.min(ids.length, Math.round(targetSeconds / avgSeconds)));
}

/**
 * Greedily packs ordered candidate IDs into a session time budget, always keeping
 * the first item and allowing a slight overshoot when closer to the target duration.
 */
function fillToDurationBudget(
  candidates: readonly string[],
  targetSeconds: number,
  albumsById: Map<string, AlbumRecord> | undefined,
): string[] {
  if (candidates.length === 0) return [];
  const out: string[] = [];
  let totalSeconds = 0;

  for (const id of candidates) {
    const dur = estimateAlbumDurationSeconds(albumsById?.get(id));
    if (out.length === 0) {
      out.push(id);
      totalSeconds += dur;
      continue;
    }
    if (totalSeconds >= targetSeconds) break;
    const underGap = targetSeconds - totalSeconds;
    const overGap = totalSeconds + dur - targetSeconds;
    if (overGap <= underGap) {
      out.push(id);
      totalSeconds += dur;
      if (totalSeconds >= targetSeconds) break;
    } else {
      break;
    }
  }

  return out;
}

function sampleQuantileBands(
  sortedIds: readonly string[],
  targetCount: number,
  statsMap: Map<string, AlbumPlaybackStats>,
  albumsById: Map<string, AlbumRecord> | undefined,
  options?: {
    startAlbumId?: string;
    roleForIndex?: (id: string, bandIdx: number, bandCount: number) => number;
    originalIndex?: Map<string, number>;
  },
): string[] {
  const n = sortedIds.length;
  if (n <= targetCount) return [...sortedIds];

  const picked: string[] = [];
  const usedIds = new Set<string>();
  const usedArtists = new Set<string>();
  let skippedBand = -1;

  const markPicked = (id: string) => {
    picked.push(id);
    usedIds.add(id);
    const artist = getNormalizedArtist(albumsById?.get(id));
    if (artist) usedArtists.add(artist);
  };

  if (options?.startAlbumId) {
    const startPos = sortedIds.indexOf(options.startAlbumId);
    if (startPos !== -1) {
      markPicked(options.startAlbumId);
      skippedBand = Math.min(
        targetCount - 1,
        Math.floor((startPos * targetCount) / n),
      );
    }
  }

  for (let band = 0; band < targetCount && picked.length < targetCount; band++) {
    if (band === skippedBand) continue;
    const start = Math.floor((band * n) / targetCount);
    const end = Math.max(start + 1, Math.floor(((band + 1) * n) / targetCount));
    const center =
      targetCount > 1
        ? (band * (n - 1)) / (targetCount - 1)
        : (start + end - 1) / 2;

    let bestId: string | null = null;
    let bestScore = -Infinity;

    for (let idx = start; idx < Math.min(end, n); idx++) {
      const id = sortedIds[idx];
      if (usedIds.has(id)) continue;
      const artist = getNormalizedArtist(albumsById?.get(id));
      const distinctBonus = !artist || !usedArtists.has(artist) ? 10 : 0;
      const roleBonus = options?.roleForIndex?.(id, band, targetCount) ?? 0;
      const freshness = getFreshnessWeight(statsMap.get(id));
      const centerBonus = -Math.abs(idx - center) * 0.05;
      const score = distinctBonus + roleBonus + freshness + centerBonus;
      if (
        bestId === null ||
        score > bestScore ||
        (score === bestScore &&
          (options?.originalIndex?.get(id) ?? 0) <
            (options?.originalIndex?.get(bestId) ?? 0))
      ) {
        bestScore = score;
        bestId = id;
      }
    }

    if (bestId) markPicked(bestId);
  }

  // Fill any remaining slots if a skipped band or duplicates left gaps
  if (picked.length < targetCount) {
    for (const id of sortedIds) {
      if (picked.length >= targetCount) break;
      if (!usedIds.has(id)) markPicked(id);
    }
  }

  return picked;
}

/**
 * Selects a representative subset sized to `targetMinutes` before applying the
 * playlist's ordering mode, so short sessions (1.5h / 3h / 6h) still cover the
 * full dynamic/era range with faster transitions instead of slicing only the start.
 */
export function selectSessionBlockIds(
  uniqueIds: readonly string[],
  mode: RotationMode,
  statsMap: Map<string, AlbumPlaybackStats>,
  targetMinutes: number,
  options?: {
    startAlbumId?: string;
    albumTiers?: Record<string, RotationTier>;
    albumRoles?: Record<string, PlaylistArcRole>;
    albumAxes?: Record<string, string[]>;
    albumsById?: Map<string, AlbumRecord>;
    rng?: () => number;
    playedInCycleIds?: ReadonlySet<string>;
  },
): string[] {
  const targetSeconds = targetMinutes * 60;
  if (targetSeconds <= 0 || uniqueIds.length <= 1) return [...uniqueIds];
  if (estimateQueueDurationSeconds(uniqueIds, options?.albumsById) <= targetSeconds) {
    return [...uniqueIds];
  }

  const originalIndex = new Map<string, number>();
  uniqueIds.forEach((id, idx) => originalIndex.set(id, idx));
  const albumsById = options?.albumsById;
  const startAlbumId =
    options?.startAlbumId && uniqueIds.includes(options.startAlbumId)
      ? options.startAlbumId
      : undefined;

  const targetCount = estimateTargetAlbumCount(uniqueIds, targetSeconds, albumsById);

  if (mode === "sequential") {
    const startIdx = startAlbumId ? uniqueIds.indexOf(startAlbumId) : 0;
    const rotated =
      startIdx > 0
        ? [...uniqueIds.slice(startIdx), ...uniqueIds.slice(0, startIdx)]
        : [...uniqueIds];
    return fillToDurationBudget(rotated, targetSeconds, albumsById);
  }

  if (mode === "energy-arc" || mode === "energy-ramp") {
    const energySorted = [...uniqueIds].sort((a, b) => {
      const aAlb = albumsById?.get(a);
      const bAlb = albumsById?.get(b);
      const eDiff =
        getEffectiveEnergy(aAlb, options?.albumRoles?.[a]) -
        getEffectiveEnergy(bAlb, options?.albumRoles?.[b]);
      if (eDiff !== 0) return eDiff;
      const vDiff = (aAlb?.valence ?? 3) - (bAlb?.valence ?? 3);
      if (vDiff !== 0) return vDiff;
      return (originalIndex.get(a) ?? 0) - (originalIndex.get(b) ?? 0);
    });

    const sampled = sampleQuantileBands(
      energySorted,
      targetCount,
      statsMap,
      albumsById,
      {
        startAlbumId,
        originalIndex,
        roleForIndex: (id, band, total) => {
          const role = options?.albumRoles?.[id];
          if (band === 0 && (role === "opener" || (mode === "energy-arc" && role === "closer"))) {
            return 2;
          }
          if (band === total - 1 && role === "peak") return 2;
          return 0;
        },
      },
    );

    const packed = fillToDurationBudget(sampled, targetSeconds, albumsById);
    if (startAlbumId && !packed.includes(startAlbumId)) {
      packed[0] = startAlbumId;
    }
    return packed;
  }

  if (mode === "chronological") {
    const yearSorted = buildChronologicalQueue(
      uniqueIds,
      albumsById,
      originalIndex,
    );
    const sampled = sampleQuantileBands(
      yearSorted,
      targetCount,
      statsMap,
      albumsById,
      {
        startAlbumId,
        originalIndex,
      },
    );
    const packed = fillToDurationBudget(sampled, targetSeconds, albumsById);
    if (startAlbumId && !packed.includes(startAlbumId)) {
      packed[0] = startAlbumId;
    }
    return packed;
  }

  if (mode === "sonic-drift") {
    const walked = buildSonicDriftQueue(
      uniqueIds,
      albumsById,
      options?.albumRoles,
      options?.albumAxes,
      originalIndex,
      startAlbumId,
      targetSeconds <= SHORT_SESSION_SECONDS_THRESHOLD,
    );
    return fillToDurationBudget(walked, targetSeconds, albumsById);
  }

  // shuffle, dusty-first, least-played, weighted-ab: order first, pin startAlbumId, separate artists, pack to duration
  const fullOrdered = buildRotationQueue(uniqueIds, mode, statsMap, {
    startAlbumId,
    albumTiers: options?.albumTiers,
    albumRoles: options?.albumRoles,
    albumAxes: options?.albumAxes,
    albumsById,
    rng: options?.rng,
  });
  return fillToDurationBudget(fullOrdered, targetSeconds, albumsById);
}

function scoreTransitionAffinity(
  curId: string,
  candId: string,
  albumsById: Map<string, AlbumRecord> | undefined,
  albumRoles: Record<string, PlaylistArcRole> | undefined,
  albumAxes: Record<string, string[]> | undefined,
  rapidTransitions = false,
): number {
  const cur = albumsById?.get(curId);
  const cand = albumsById?.get(candId);
  if (!cur || !cand) return 0;

  let score = 0;

  const curArtist = cur.artist.trim().toLowerCase();
  const candArtist = cand.artist.trim().toLowerCase();
  if (curArtist && candArtist && curArtist === candArtist && curArtist !== "unknown artist") {
    score -= rapidTransitions ? 12 : 8;
  }

  const energyDiff = Math.abs(
    getEffectiveEnergy(cur, albumRoles?.[curId]) -
      getEffectiveEnergy(cand, albumRoles?.[candId]),
  );
  if (rapidTransitions) {
    // On short listening blocks (<= 3h), prefer evolving 1-2 energy steps over stalling flat
    score += Math.max(0, 4 - Math.abs(energyDiff - 1.5) * 1.25);
    if (energyDiff === 0 && cur.pace && cand.pace && cur.pace === cand.pace) {
      score -= 2;
    }
  } else {
    score += Math.max(0, 4 - energyDiff * 1.25);
  }

  if (cur.valence !== undefined && cand.valence !== undefined) {
    score += Math.max(0, 3 - Math.abs(cur.valence - cand.valence));
  }

  if (cur.pace && cand.pace) {
    const paceDiff = Math.abs(PACE_RANK[cur.pace] - PACE_RANK[cand.pace]);
    if (rapidTransitions) {
      if (paceDiff === 1) score += 1.5;
      else if (paceDiff === 2) score -= 1;
      else score += 2;
    } else if (paceDiff === 0) {
      score += 2;
    } else if (paceDiff === 2) {
      score -= 1;
    }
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

  const byEnergyAndValenceAsc = (a: string, b: string) => {
    const aAlb = albumsById?.get(a);
    const bAlb = albumsById?.get(b);
    const diff =
      getEffectiveEnergy(aAlb, albumRoles?.[a]) -
      getEffectiveEnergy(bAlb, albumRoles?.[b]);
    if (diff !== 0) return diff;
    const vDiff = (aAlb?.valence ?? 3) - (bAlb?.valence ?? 3);
    if (vDiff !== 0) return vDiff;
    return (originalIndex.get(a) ?? 0) - (originalIndex.get(b) ?? 0);
  };

  openers.sort(byEnergyAndValenceAsc);
  closers.sort((a, b) => -byEnergyAndValenceAsc(a, b));
  body.sort(byEnergyAndValenceAsc);
  peaks.sort(byEnergyAndValenceAsc);

  const ascending: string[] = [];
  const descending: string[] = [];
  body.forEach((id, idx) => {
    if (idx % 2 === 0) ascending.push(id);
    else descending.push(id);
  });
  descending.reverse();

  // Shape peaks into a gentle crest instead of a flat plateau
  const peakRise: string[] = [];
  const peakFall: string[] = [];
  peaks.forEach((id, idx) => {
    if (idx % 2 === 0) peakRise.push(id);
    else peakFall.push(id);
  });
  peakFall.reverse();

  return [
    ...openers,
    ...ascending,
    ...peakRise,
    ...peakFall,
    ...descending,
    ...closers,
  ];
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
  rapidTransitions = false,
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
        rapidTransitions,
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
    sessionDurationMinutes?: number | null;
    playedInCycleIds?: ReadonlySet<string>;
  },
): string[] {
  const rawUniqueIds = Array.from(new Set(albumIds));
  if (rawUniqueIds.length === 0) return [];

  // In full-cycle shuffle mode, prioritize albums not yet played in the current cycle
  // while keeping an explicitly requested startAlbumId pinned first.
  const uniqueIds = (() => {
    if (
      mode !== "shuffle" ||
      !options?.playedInCycleIds ||
      options.playedInCycleIds.size === 0
    ) {
      return rawUniqueIds;
    }
    const unplayed = rawUniqueIds.filter(
      (id) => !options.playedInCycleIds!.has(id),
    );
    if (unplayed.length === 0) return rawUniqueIds;
    if (
      options.startAlbumId &&
      rawUniqueIds.includes(options.startAlbumId) &&
      !unplayed.includes(options.startAlbumId)
    ) {
      return [options.startAlbumId, ...unplayed];
    }
    return unplayed;
  })();

  const targetMinutes = options?.sessionDurationMinutes;
  const rapidTransitions = Boolean(
    targetMinutes && targetMinutes > 0 && targetMinutes * 60 <= SHORT_SESSION_SECONDS_THRESHOLD,
  );
  const workingIds =
    targetMinutes && targetMinutes > 0
      ? selectSessionBlockIds(uniqueIds, mode, statsMap, targetMinutes, {
          ...options,
          playedInCycleIds: undefined,
        })
      : uniqueIds;

  const originalIndex = new Map<string, number>();
  workingIds.forEach((id, idx) => originalIndex.set(id, idx));

  let ordered: string[];
  switch (mode) {
    case "shuffle": {
      ordered = buildFreshShuffleQueue(workingIds, statsMap, options?.rng);
      break;
    }
    case "dusty-first": {
      ordered = [...workingIds].sort((a, b) =>
        compareByDustiness(a, b, statsMap, originalIndex),
      );
      break;
    }
    case "least-played": {
      ordered = [...workingIds].sort((a, b) =>
        compareByLeastPlayed(a, b, statsMap, originalIndex),
      );
      break;
    }
    case "weighted-ab": {
      ordered = buildWeightedAbQueue(
        workingIds,
        statsMap,
        originalIndex,
        options?.albumTiers,
      );
      break;
    }
    case "energy-arc": {
      ordered = buildEnergyArcQueue(
        workingIds,
        options?.albumsById,
        options?.albumRoles,
        originalIndex,
      );
      break;
    }
    case "energy-ramp": {
      ordered = buildEnergyRampQueue(
        workingIds,
        options?.albumsById,
        options?.albumRoles,
        originalIndex,
      );
      break;
    }
    case "sonic-drift": {
      ordered = buildSonicDriftQueue(
        workingIds,
        options?.albumsById,
        options?.albumRoles,
        options?.albumAxes,
        originalIndex,
        options?.startAlbumId,
        rapidTransitions,
      );
      break;
    }
    case "chronological": {
      ordered = buildChronologicalQueue(
        workingIds,
        options?.albumsById,
        originalIndex,
      );
      break;
    }
    case "sequential":
    default: {
      ordered = [...workingIds];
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

  if (mode !== "sequential") {
    ordered = separateAdjacentArtists(ordered, options?.albumsById);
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
    season = "autumn";
  } else {
    season = "hearth";
  }

  return { timeSlot, season };
}
