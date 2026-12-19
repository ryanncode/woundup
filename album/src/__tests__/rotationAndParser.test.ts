import { describe, expect, it } from "vitest";
import {
  MIN_SUBSTANTIVE_PLAY_SECONDS,
  computeAlbumPlaybackStats,
  filterAlbums,
  isSubstantivePlaybackEvent,
} from "../rotation/filter";
import {
  buildRotationQueue,
  estimateAlbumDurationSeconds,
  getAdjacentQueueAlbum,
  moveAlbumInList,
  moveAlbumToEdge,
  pickRandomAlbumId,
  separateAdjacentArtists,
} from "../rotation/scheduler";
import type { AlbumRecord, PlaybackEvent } from "../types/schema";
import { parseYouTubeInput } from "../youtube/urlParser";

function makeAlbum(
  id: string,
  title: string,
  tags: string[],
): AlbumRecord {
  return {
    id,
    title,
    artist: "Test Artist",
    youtubePlaylistId: id.replace(/^yt:/, ""),
    sourceUrl: `https://music.youtube.com/playlist?list=${id.replace(/^yt:/, "")}`,
    tags,
    addedAt: "2026-12-01T00:00:00.000Z",
  };
}

describe("youtube url parser", () => {
  it("parses YouTube Music album playlist URLs and bare OLAK5uy_ IDs", () => {
    const res1 = parseYouTubeInput(
      "https://music.youtube.com/playlist?list=OLAK5uy_kL9mN0pQrStUvWxYz",
    );
    expect(res1).toEqual({
      youtubePlaylistId: "OLAK5uy_kL9mN0pQrStUvWxYz",
      youtubeVideoId: undefined,
      sourceUrl:
        "https://music.youtube.com/playlist?list=OLAK5uy_kL9mN0pQrStUvWxYz",
      canonicalId: "yt:OLAK5uy_kL9mN0pQrStUvWxYz",
      kind: "playlist",
    });

    const res2 = parseYouTubeInput("OLAK5uy_barePlaylistId123");
    expect(res2?.youtubePlaylistId).toBe("OLAK5uy_barePlaylistId123");
    expect(res2?.kind).toBe("playlist");
  });

  it("parses hybrid watch+list URLs and youtu.be short links", () => {
    const hybrid = parseYouTubeInput(
      "https://www.youtube.com/watch?v=abcDEF12345&list=PLxyz9876543",
    );
    expect(hybrid?.kind).toBe("hybrid");
    expect(hybrid?.youtubePlaylistId).toBe("PLxyz9876543");
    expect(hybrid?.youtubeVideoId).toBe("abcDEF12345");
    expect(hybrid?.canonicalId).toBe("yt:PLxyz9876543");

    const short = parseYouTubeInput("https://youtu.be/abcDEF12345");
    expect(short?.kind).toBe("video");
    expect(short?.youtubeVideoId).toBe("abcDEF12345");
    expect(short?.canonicalId).toBe("ytv:abcDEF12345");
  });

  it("rejects non-YouTube URLs", () => {
    expect(parseYouTubeInput("https://bandcamp.com/album/test")).toBeNull();
    expect(parseYouTubeInput("not a url")).toBeNull();
  });
});

describe("tag filtering & dusty rotation scheduler", () => {
  const albums = [
    makeAlbum("yt:a1", "Rainy Dub", ["dub-techno", "late-night", "instrumental"]),
    makeAlbum("yt:a2", "Vocal House", ["deep-house", "late-night", "vocal"]),
    makeAlbum("yt:a3", "Sunny Jazz", ["spiritual-jazz", "morning"]),
  ];

  const nowMs = Date.parse("2026-12-12T00:00:00.000Z");
  const history: PlaybackEvent[] = [
    {
      id: "p1",
      albumId: "yt:a1",
      startedAt: "2026-09-01T00:00:00.000Z", // > 100 days ago -> Dusty
      endedAt: "2026-09-01T01:00:00.000Z",
      durationPlayedSeconds: 3600,
      completed: true,
    },
    {
      id: "p2",
      albumId: "yt:a2",
      startedAt: "2026-12-10T00:00:00.000Z", // 2 days ago -> Fresh
      endedAt: "2026-12-10T01:00:00.000Z",
      durationPlayedSeconds: 3600,
      completed: true,
    },
    {
      id: "p3",
      albumId: "yt:a2",
      startedAt: "2026-12-11T00:00:00.000Z",
      endedAt: "2026-12-11T00:45:00.000Z",
      durationPlayedSeconds: 2700,
      completed: true,
    },
  ];

  it("computes dusty status and boolean AND/OR/NOT filters accurately", () => {
    const stats = computeAlbumPlaybackStats(albums, history, 60, nowMs);
    expect(stats.get("yt:a1")?.isDusty).toBe(true);
    expect(stats.get("yt:a1")?.daysSinceLastPlay).toBe(101);
    expect(stats.get("yt:a2")?.isDusty).toBe(false);
    expect(stats.get("yt:a2")?.completedCount).toBe(2);
    expect(stats.get("yt:a3")?.isNeverPlayed).toBe(true);
    expect(stats.get("yt:a3")?.isDusty).toBe(true);

    const lateNightNoVocal = filterAlbums(
      albums,
      {
        includeAll: ["late-night"],
        exclude: ["vocal"],
      },
      stats,
    );
    expect(lateNightNoVocal.map((a) => a.id)).toEqual(["yt:a1"]);

    const dustyOnly = filterAlbums(albums, { onlyDusty: true }, stats);
    expect(dustyOnly.map((a) => a.id)).toEqual(["yt:a1", "yt:a3"]);
  });

  it("orders rotation queues by mode and rotates cleanly", () => {
    const stats = computeAlbumPlaybackStats(albums, history, 60, nowMs);
    const ids = albums.map((a) => a.id);

    expect(buildRotationQueue(ids, "sequential", stats)).toEqual([
      "yt:a1",
      "yt:a2",
      "yt:a3",
    ]);

    // Dusty-first puts never-played (yt:a3) first, then oldest play (yt:a1), then recent (yt:a2)
    expect(buildRotationQueue(ids, "dusty-first", stats)).toEqual([
      "yt:a3",
      "yt:a1",
      "yt:a2",
    ]);

    // Least-played puts 0-play (yt:a3) first, then 1-play (yt:a1), then 2-play (yt:a2)
    expect(buildRotationQueue(ids, "least-played", stats)).toEqual([
      "yt:a3",
      "yt:a1",
      "yt:a2",
    ]);

    expect(getAdjacentQueueAlbum(ids, "yt:a3", "next")).toBe("yt:a1");
    expect(getAdjacentQueueAlbum(ids, "yt:a1", "prev")).toBe("yt:a3");

    const weighted = buildRotationQueue(ids, "weighted-ab", stats, {
      albumTiers: {
        "yt:a1": "heavy",
        "yt:a2": "medium",
        "yt:a3": "deep",
      },
    });
    expect(weighted[0]).toBe("yt:a1");
    expect(weighted).toHaveLength(3);
  });

  it("supports explicit list reordering and edge moves", () => {
    const ids = ["a", "b", "c", "d"];
    expect(moveAlbumInList(ids, 0, 2)).toEqual(["b", "c", "a", "d"]);
    expect(moveAlbumToEdge(ids, "c", "top")).toEqual(["c", "a", "b", "d"]);
    expect(moveAlbumToEdge(ids, "a", "bottom")).toEqual(["b", "c", "d", "a"]);
  });

  it("separates adjacent identical artists while pinning index 0 and preserving sequential", () => {
    const byId = new Map<string, AlbumRecord>([
      ["a1", { ...makeAlbum("a1", "Alpha 1", []), artist: "Artist A" }],
      ["a2", { ...makeAlbum("a2", "Alpha 2", []), artist: "artist a " }],
      ["b1", { ...makeAlbum("b1", "Beta 1", []), artist: "Artist B" }],
      ["c1", { ...makeAlbum("c1", "Gamma 1", []), artist: "Artist C" }],
    ]);

    expect(separateAdjacentArtists(["a1", "a2", "b1", "c1"], byId)).toEqual([
      "a1",
      "b1",
      "a2",
      "c1",
    ]);

    // Trailing duplicate pulled earlier without moving index 0
    expect(separateAdjacentArtists(["b1", "c1", "a1", "a2"], byId)).toEqual([
      "b1",
      "a2",
      "c1",
      "a1",
    ]);

    // Sequential mode must preserve exact playlist order
    const stats = computeAlbumPlaybackStats(Array.from(byId.values()), [], 60, nowMs);
    expect(
      buildRotationQueue(["a1", "a2", "b1", "c1"], "sequential", stats, {
        albumsById: byId,
      }),
    ).toEqual(["a1", "a2", "b1", "c1"]);

    // Non-sequential modes separate adjacent artists while honoring startAlbumId
    const dustyQueue = buildRotationQueue(
      ["a1", "a2", "b1", "c1"],
      "dusty-first",
      stats,
      {
        albumsById: byId,
        startAlbumId: "a1",
      },
    );
    expect(dustyQueue[0]).toBe("a1");
    for (let i = 1; i < dustyQueue.length; i++) {
      expect(byId.get(dustyQueue[i])?.artist.trim().toLowerCase()).not.toBe(
        byId.get(dustyQueue[i - 1])?.artist.trim().toLowerCase(),
      );
    }
  });

  it("weights shuffle toward fresh and never-played albums and picks random safely", () => {
    const stats = computeAlbumPlaybackStats(albums, history, 60, nowMs);
    const ids = albums.map((a) => a.id);

    // Constant RNG isolates freshness weight ordering: never-played (a3) > dusty (a1) > <3d (a2)
    const weightedShuffle = buildRotationQueue(ids, "shuffle", stats, {
      rng: () => 0.5,
    });
    expect(weightedShuffle).toEqual(["yt:a3", "yt:a1", "yt:a2"]);

    // pickRandomAlbumId avoids currentAlbumId when alternatives exist
    expect(pickRandomAlbumId([], stats)).toBeNull();
    expect(pickRandomAlbumId(["yt:a1"], stats, "yt:a1")).toBe("yt:a1");
    expect(pickRandomAlbumId(["yt:a1", "yt:a2"], stats, "yt:a1", () => 0.01)).toBe(
      "yt:a2",
    );
    // Higher-weight never-played album (yt:a3) dominates draw over fresh album (yt:a2)
    expect(pickRandomAlbumId(["yt:a2", "yt:a3"], stats, null, () => 0.5)).toBe(
      "yt:a3",
    );
  });

  it("shapes energy-arc peaks with valence tie-breaking and artist separation", () => {
    const arcAlbums: AlbumRecord[] = [
      { ...makeAlbum("op", "Opener", []), artist: "Op", energy: 1, valence: 2 },
      { ...makeAlbum("b_low_dark", "Low Dark", []), artist: "B1", energy: 2, valence: 1 },
      { ...makeAlbum("b_low_bright", "Low Bright", []), artist: "B2", energy: 2, valence: 4 },
      { ...makeAlbum("p1", "Peak 1", []), artist: "P1", energy: 4, valence: 3 },
      { ...makeAlbum("p2", "Peak 2", []), artist: "P2", energy: 5, valence: 5 },
      { ...makeAlbum("p3", "Peak 3", []), artist: "P3", energy: 4, valence: 5 },
      { ...makeAlbum("cl", "Closer", []), artist: "Cl", energy: 1, valence: 3 },
    ];
    const byId = new Map(arcAlbums.map((a) => [a.id, a]));
    const stats = computeAlbumPlaybackStats(arcAlbums, [], 60, nowMs);

    const queue = buildRotationQueue(
      arcAlbums.map((a) => a.id),
      "energy-arc",
      stats,
      {
        albumsById: byId,
        albumRoles: {
          op: "opener",
          p1: "peak",
          p2: "peak",
          p3: "peak",
          cl: "closer",
        },
      },
    );

    expect(queue[0]).toBe("op");
    expect(queue[queue.length - 1]).toBe("cl");
    // Body splits by energy then valence: b_low_dark (asc) before b_low_bright (desc)
    expect(queue[1]).toBe("b_low_dark");
    expect(queue[queue.length - 2]).toBe("b_low_bright");
    // Peaks crest at highest energy (p2) in the middle instead of staying flat
    expect(queue.slice(2, 5)).toEqual(["p1", "p2", "p3"]);
  });

  it("caps ordering to the listening session duration with rapid transitions across full range", () => {
    expect(estimateAlbumDurationSeconds({ ...makeAlbum("x", "X", []), durationSeconds: 1800 })).toBe(1800);
    expect(estimateAlbumDurationSeconds({ ...makeAlbum("m", "M", []), kind: "mix" })).toBe(3600);
    expect(estimateAlbumDurationSeconds({ ...makeAlbum("t", "T", []), kind: "track" })).toBe(240);
    expect(estimateAlbumDurationSeconds(makeAlbum("a", "A", []))).toBe(2700);

    // 10 albums (45m default each = 7.5h total) spanning energy 1..5 and years 1986..2022
    const pool: AlbumRecord[] = [1, 1, 2, 2, 3, 3, 4, 4, 5, 5].map((e, i) => ({
      ...makeAlbum(`s${i}`, `Album ${i}`, []),
      artist: `Artist ${i}`,
      energy: e,
      valence: (i % 5) + 1,
      pace: e <= 2 ? "slow" : e === 3 ? "mid" : "driving",
      year: 1986 + i * 4,
    }));
    const byId = new Map(pool.map((a) => [a.id, a]));
    const stats = computeAlbumPlaybackStats(pool, [], 60, nowMs);
    const ids = pool.map((a) => a.id);

    // 3h (180m) energy-arc selects 4 albums spanning low energy through peak (not just first 4 low albums)
    const arc3h = buildRotationQueue(ids, "energy-arc", stats, {
      albumsById: byId,
      sessionDurationMinutes: 180,
    });
    expect(arc3h).toHaveLength(4);
    const arcEnergies = arc3h.map((id) => byId.get(id)!.energy!);
    expect(Math.min(...arcEnergies)).toBeLessThanOrEqual(2);
    expect(Math.max(...arcEnergies)).toBeGreaterThanOrEqual(4);

    // 1.5h (90m) energy-ramp selects 2 albums with a rapid jump from low to high energy
    const ramp90 = buildRotationQueue(ids, "energy-ramp", stats, {
      albumsById: byId,
      sessionDurationMinutes: 90,
    });
    expect(ramp90).toHaveLength(2);
    expect(byId.get(ramp90[1])!.energy! - byId.get(ramp90[0])!.energy!).toBeGreaterThanOrEqual(3);

    // 3h chronological samples across decades instead of only 1986-1998
    const chrono3h = buildRotationQueue(ids, "chronological", stats, {
      albumsById: byId,
      sessionDurationMinutes: 180,
    });
    expect(chrono3h).toHaveLength(4);
    const years = chrono3h.map((id) => byId.get(id)!.year!);
    expect(years).toEqual([...years].sort((a, b) => a - b));
    expect(years[years.length - 1] - years[0]).toBeGreaterThanOrEqual(24);

    // Sequential wraps cleanly within 3h starting from s8
    const seq3h = buildRotationQueue(ids, "sequential", stats, {
      albumsById: byId,
      startAlbumId: "s8",
      sessionDurationMinutes: 180,
    });
    expect(seq3h).toEqual(["s8", "s9", "s0", "s1"]);

    // Short sonic-drift respects duration cap and prefers shifting energy over staying flat
    const driftPool: AlbumRecord[] = [
      { ...makeAlbum("d0", "Start", []), artist: "A0", energy: 2, pace: "slow", textures: ["warm"] },
      { ...makeAlbum("d1", "Same", []), artist: "A1", energy: 2, pace: "slow", textures: ["warm"] },
      { ...makeAlbum("d2", "Shift", []), artist: "A2", energy: 3, pace: "mid", textures: ["warm"] },
      { ...makeAlbum("d3", "Extra", []), artist: "A3", energy: 4, pace: "driving", textures: ["warm"] },
    ];
    const driftById = new Map(driftPool.map((a) => [a.id, a]));
    const driftStats = computeAlbumPlaybackStats(driftPool, [], 60, nowMs);
    const drift90 = buildRotationQueue(
      driftPool.map((a) => a.id),
      "sonic-drift",
      driftStats,
      {
        albumsById: driftById,
        startAlbumId: "d0",
        sessionDurationMinutes: 90,
      },
    );
    expect(drift90).toEqual(["d0", "d2"]);
  });

  it("ignores brief incomplete skips for cooldown and freshness while keeping resume bookmarks", () => {
    const briefAlbum = makeAlbum("yt:brief", "Brief Skip", []);
    const realAlbum = makeAlbum("yt:real", "Substantive Listen", []);
    const markedAlbum = makeAlbum("yt:marked", "Marked Complete", []);

    const briefEvent: PlaybackEvent = {
      id: "ev_brief",
      albumId: briefAlbum.id,
      startedAt: "2026-12-11T23:00:00.000Z",
      endedAt: "2026-12-11T23:01:00.000Z",
      durationPlayedSeconds: 60, // < 5m and incomplete
      completed: false,
      lastTrackIndex: 1,
      lastTrackTimeSeconds: 42,
    };
    const realEvent: PlaybackEvent = {
      id: "ev_real",
      albumId: realAlbum.id,
      startedAt: "2026-12-11T12:00:00.000Z",
      endedAt: "2026-12-11T12:10:00.000Z",
      durationPlayedSeconds: MIN_SUBSTANTIVE_PLAY_SECONDS,
      completed: false,
    };
    const markedEvent: PlaybackEvent = {
      id: "ev_marked",
      albumId: markedAlbum.id,
      startedAt: "2026-12-11T08:00:00.000Z",
      endedAt: "2026-12-11T08:00:00.000Z",
      durationPlayedSeconds: 0,
      completed: true,
    };

    expect(isSubstantivePlaybackEvent(briefEvent)).toBe(false);
    expect(isSubstantivePlaybackEvent(realEvent)).toBe(true);
    expect(isSubstantivePlaybackEvent(markedEvent)).toBe(true);

    const stats = computeAlbumPlaybackStats(
      [briefAlbum, realAlbum, markedAlbum],
      [briefEvent, realEvent, markedEvent],
      60,
      nowMs,
    );

    const briefStats = stats.get(briefAlbum.id)!;
    expect(briefStats.isNeverPlayed).toBe(true);
    expect(briefStats.isDusty).toBe(true);
    expect(briefStats.daysSinceLastPlay).toBeUndefined();
    expect(briefStats.playCount).toBe(0);
    expect(briefStats.totalPlayedSeconds).toBe(60);
    // Resume position is still preserved for brief incomplete sessions
    expect(briefStats.resumeTrackIndex).toBe(1);
    expect(briefStats.resumeTimeSeconds).toBe(42);

    expect(stats.get(realAlbum.id)?.isNeverPlayed).toBe(false);
    expect(stats.get(realAlbum.id)?.playCount).toBe(1);
    expect(stats.get(markedAlbum.id)?.isNeverPlayed).toBe(false);
    expect(stats.get(markedAlbum.id)?.completedCount).toBe(1);
  });

  it("skips albums already played in the shuffle cycle while pinning explicit startAlbumId", () => {
    const ids = ["yt:a1", "yt:a2", "yt:a3"];
    const stats = computeAlbumPlaybackStats(albums, [], 60, nowMs);

    const remaining = buildRotationQueue(ids, "shuffle", stats, {
      playedInCycleIds: new Set(["yt:a1"]),
      rng: () => 0.5,
    });
    expect(remaining).toHaveLength(2);
    expect(remaining).not.toContain("yt:a1");

    // Explicitly clicking an already-played album keeps it first, followed by unplayed items
    const explicit = buildRotationQueue(ids, "shuffle", stats, {
      playedInCycleIds: new Set(["yt:a1"]),
      startAlbumId: "yt:a1",
      rng: () => 0.5,
    });
    expect(explicit[0]).toBe("yt:a1");
    expect(explicit).toHaveLength(3);

    // Exhausted cycle resets over the full pool
    const reset = buildRotationQueue(ids, "shuffle", stats, {
      playedInCycleIds: new Set(ids),
      rng: () => 0.5,
    });
    expect(reset).toHaveLength(3);
  });
});
