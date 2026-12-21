import { describe, expect, it } from "vitest";
import { computeHistoryBreakdowns } from "../rotation/historyStats";
import type { AlbumRecord, GenrePlaylist, PlaybackEvent } from "../types/schema";

describe("computeHistoryBreakdowns", () => {
  const albums: AlbumRecord[] = [
    {
      id: "yt:a1",
      title: "Album One",
      artist: "Artist A",
      youtubePlaylistId: "OLAK5uy_a1",
      tags: ["hip-hop", "east-coast", "hip-hop"],
      linkStatus: "ok",
      addedAt: "2025-01-01T00:00:00.000Z",
    },
    {
      id: "yt:a2",
      title: "Album Two",
      artist: "Artist B",
      youtubePlaylistId: "OLAK5uy_a2",
      tags: ["dance", "electronic"],
      linkStatus: "ok",
      addedAt: "2025-01-01T00:00:00.000Z",
    },
  ];

  const playlists: GenrePlaylist[] = [
    {
      id: "pl_hip_hop",
      name: "Hip Hop",
      description: "",
      tags: [],
      rotationMode: "sequential",
      albumIds: ["yt:a1"],
      createdAt: "2025-01-01T00:00:00.000Z",
      updatedAt: "2025-01-01T00:00:00.000Z",
    },
    {
      id: "pl_dance",
      name: "Dance",
      description: "",
      tags: [],
      rotationMode: "sequential",
      albumIds: ["yt:a2"],
      createdAt: "2025-01-01T00:00:00.000Z",
      updatedAt: "2025-01-01T00:00:00.000Z",
    },
  ];

  const history: PlaybackEvent[] = [
    {
      id: "e1",
      albumId: "yt:a1",
      playlistId: "pl_hip_hop",
      startedAt: "2026-12-10T15:00:00.000Z",
      durationPlayedSeconds: 2400,
      completed: true,
    },
    {
      id: "e2",
      albumId: "yt:a1",
      playlistId: "pl_hip_hop",
      startedAt: "2026-12-15T15:00:00.000Z",
      durationPlayedSeconds: 1200,
      completed: false,
    },
    {
      id: "e3",
      albumId: "yt:a2",
      playlistId: undefined,
      startedAt: "2026-11-05T15:00:00.000Z",
      durationPlayedSeconds: 3000,
      completed: true,
    },
    {
      id: "e4",
      albumId: "yt:deleted",
      playlistId: "pl_gone",
      startedAt: "2025-06-01T15:00:00.000Z",
      durationPlayedSeconds: 1800,
      completed: true,
    },
    {
      id: "e_bad",
      albumId: "yt:a1",
      startedAt: "not-a-date",
      durationPlayedSeconds: 999,
      completed: false,
    },
  ];

  it("groups monthly summaries newest-first with playlist, artist, and tag breakdowns", () => {
    const monthly = computeHistoryBreakdowns(history, albums, playlists, "monthly");
    expect(monthly.map((m) => m.periodKey)).toEqual([
      "2026-12",
      "2026-11",
      "2025-06",
    ]);

    const dec = monthly[0];
    expect(dec.label).toBe("December 2026");
    expect(dec.sessions).toBe(2);
    expect(dec.completed).toBe(1);
    expect(dec.uniqueAlbums).toBe(1);
    expect(dec.totalSeconds).toBe(3600);
    expect(dec.playlists).toEqual([
      {
        key: "pl_hip_hop",
        label: "Hip Hop",
        sessions: 2,
        completed: 1,
        totalSeconds: 3600,
      },
    ]);
    expect(dec.artists).toEqual([
      {
        key: "artist a",
        label: "Artist A",
        sessions: 2,
        completed: 1,
        totalSeconds: 3600,
      },
    ]);
    // Duplicate tag on the same album is counted once per session
    expect(dec.tags.map((t) => ({ key: t.key, sessions: t.sessions }))).toEqual([
      { key: "east-coast", sessions: 2 },
      { key: "hip-hop", sessions: 2 },
    ]);

    // Direct play & removed playlist labels handled cleanly
    expect(monthly[1].playlists[0].label).toBe("Direct Play (No Playlist)");
    expect(monthly[2].playlists[0].label).toBe("Removed Playlist");
    expect(monthly[2].artists).toEqual([]);
  });

  it("groups yearly summaries newest-first combining months within each year", () => {
    const yearly = computeHistoryBreakdowns(history, albums, playlists, "yearly");
    expect(yearly.map((y) => y.periodKey)).toEqual(["2026", "2025"]);

    const y2026 = yearly[0];
    expect(y2026.label).toBe("2026");
    expect(y2026.sessions).toBe(3);
    expect(y2026.completed).toBe(2);
    expect(y2026.uniqueAlbums).toBe(2);
    expect(y2026.totalSeconds).toBe(6600);
    expect(y2026.playlists.map((p) => p.label)).toEqual([
      "Hip Hop",
      "Direct Play (No Playlist)",
    ]);
    expect(y2026.artists.map((a) => a.label)).toEqual(["Artist A", "Artist B"]);
    expect(y2026.tags.map((t) => t.key)).toEqual([
      "east-coast",
      "hip-hop",
      "dance",
      "electronic",
    ]);
  });
});
