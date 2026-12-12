import { describe, expect, it } from "vitest";
import {
  computeAlbumPlaybackStats,
  filterAlbums,
} from "../rotation/filter";
import {
  buildRotationQueue,
  getAdjacentQueueAlbum,
  moveAlbumInList,
  moveAlbumToEdge,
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
});
