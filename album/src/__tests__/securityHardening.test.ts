import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_ALBUM_SETTINGS,
  sanitizeCoverUrl,
  sanitizeHttpUrl,
  validateAndNormalizeLibrary,
  type AlbumRecord,
} from "../types/schema";

const dbMocks = vi.hoisted(() => ({
  putAlbum: vi.fn(async () => {}),
  putPlaylist: vi.fn(async () => {}),
  putPlaybackEvent: vi.fn(async () => {}),
}));

vi.mock("../db/indexedDb", async () => {
  const actual = await vi.importActual<typeof import("../db/indexedDb")>(
    "../db/indexedDb",
  );
  return {
    ...actual,
    putAlbum: dbMocks.putAlbum,
    putPlaylist: dbMocks.putPlaylist,
    putPlaybackEvent: dbMocks.putPlaybackEvent,
  };
});

import { useAlbumStore } from "../store/useAlbumStore";

function makePlayableAlbum(id: string, title: string): AlbumRecord {
  const rawPlaylistId = id.replace(/^yt:/, "");
  return {
    id,
    title,
    artist: "Artist",
    youtubePlaylistId: rawPlaylistId,
    sourceUrl: `https://music.youtube.com/playlist?list=${rawPlaylistId}`,
    tags: ["ambient"],
    linkStatus: "unverified",
    addedAt: "2026-12-01T00:00:00.000Z",
  };
}

describe("URL, cover, and import security sanitization", () => {
  it("blocks javascript:, data:, file:, and control-char URLs", () => {
    expect(sanitizeHttpUrl("javascript:alert(1)")).toBeUndefined();
    expect(sanitizeHttpUrl("  JaVaScRiPt:alert(1)")).toBeUndefined();
    expect(sanitizeHttpUrl("data:text/html,<script>alert(1)</script>")).toBeUndefined();
    expect(sanitizeHttpUrl("file:///etc/passwd")).toBeUndefined();
    expect(sanitizeHttpUrl("https://evil.com\npath")).toBeUndefined();
    expect(sanitizeHttpUrl("https://music.youtube.com/playlist?list=OLAK5uy_abc12345")).toBe(
      "https://music.youtube.com/playlist?list=OLAK5uy_abc12345",
    );
  });

  it("restricts coverUrl strictly to HTTPS YouTube/Google artwork CDNs", () => {
    expect(sanitizeCoverUrl("http://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg")).toBeUndefined();
    expect(sanitizeCoverUrl("https://127.0.0.1:8080/internal.png")).toBeUndefined();
    expect(sanitizeCoverUrl("https://evil.example/tracker.png")).toBeUndefined();
    expect(sanitizeCoverUrl("https://www.youtube.com/watch?v=dQw4w9WgXcQ")).toBeUndefined();
    expect(sanitizeCoverUrl("https://user:pass@i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg")).toBeUndefined();
    expect(
      sanitizeCoverUrl("https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg"),
    ).toBe("https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg");
    expect(
      sanitizeCoverUrl("https://lh3.googleusercontent.com/cover-art"),
    ).toBe("https://lh3.googleusercontent.com/cover-art");
  });

  it("sanitizes malicious YAML/JSON library inputs on normalize", () => {
    const { document, warnings } = validateAndNormalizeLibrary({
      version: 1,
      albums: [
        {
          title: "Crafted Album",
          artist: "Tester",
          youtubePlaylistId: "OLAK5uy_validList123",
          sourceUrl: "javascript:alert(1)",
          coverUrl: "https://attacker.example/beacon.png",
        },
        {
          title: "Bad ID Album",
          artist: "Tester",
          youtubePlaylistId: "../../etc/passwd",
          youtubeVideoId: "not_eleven",
        },
      ],
      playlists: [
        {
          name: "Crafted Playlist",
          referenceLinks: [
            { label: "XSS", url: "javascript:fetch('https://evil.example')" },
            { label: "Safe Docs", url: "https://en.wikipedia.org/wiki/Ambient_music" },
          ],
          albumIds: ["yt:OLAK5uy_validList123"],
        },
      ],
    });

    expect(document.albums[0].sourceUrl).toBe(
      "https://music.youtube.com/playlist?list=OLAK5uy_validList123",
    );
    expect(document.albums[0].coverUrl).toBeUndefined();
    expect(document.albums[1].youtubePlaylistId).toBeUndefined();
    expect(document.albums[1].youtubeVideoId).toBeUndefined();
    expect(document.albums[1].linkStatus).toBe("unlinked");
    expect(document.playlists[0].referenceLinks).toEqual([
      { label: "Safe Docs", url: "https://en.wikipedia.org/wiki/Ambient_music" },
    ]);
    expect(warnings).toHaveLength(2);
    const joinedWarnings = warnings.join(" ");
    expect(joinedWarnings).toContain("Removed unsafe sourceUrl");
    expect(joinedWarnings).toContain("Removed untrusted coverUrl");
    expect(joinedWarnings).toContain("Ignored invalid youtubePlaylistId");
    expect(joinedWarnings).toContain("Ignored invalid youtubeVideoId");
  });
});

describe("YouTube playback loop & error-skip rate protection", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("bounds autoSkipErrorAlbums to healthy albums and stops without looping forever", async () => {
    const albums = Array.from({ length: 7 }, (_, idx) =>
      makePlayableAlbum(`yt:OLAK5uy_album000${idx + 1}`, `Album ${idx + 1}`),
    );
    const queue = albums.map((a) => a.id);

    useAlbumStore.setState({
      hydrated: true,
      albums,
      playlists: [],
      history: [],
      settings: {
        ...DEFAULT_ALBUM_SETTINGS,
        autoSkipErrorAlbums: true,
      },
      rotationQueue: queue,
      rotationPlaylistId: null,
      currentAlbumId: queue[0],
      isPlaying: true,
      consecutiveErrorSkips: 0,
      rapidEndStreak: 0,
      playerError: null,
      syncNotice: null,
    });

    const visited: string[] = [queue[0]];
    for (let step = 0; step < 10; step++) {
      const activeId = useAlbumStore.getState().currentAlbumId;
      if (!useAlbumStore.getState().isPlaying || !activeId) break;
      await useAlbumStore.getState().setPlayerError("Blocked embed", 150);
      await vi.advanceTimersByTimeAsync(1100);
      const nextId = useAlbumStore.getState().currentAlbumId;
      if (nextId && nextId !== activeId) {
        visited.push(nextId);
      }
    }

    // Stopped after MAX_CONSECUTIVE_ERROR_SKIPS (5) hops, visiting at most 6 distinct items, never looping
    expect(useAlbumStore.getState().isPlaying).toBe(false);
    expect(visited).toHaveLength(6);
    expect(new Set(visited).size).toBe(6);
    expect(useAlbumStore.getState().syncNotice).toMatch(/Auto-skip stopped/i);
  });

  it("pauses auto-advance after consecutive instant (<5s) endings", async () => {
    const alb1 = makePlayableAlbum("yt:OLAK5uy_fast0001", "Fast One");
    const alb2 = makePlayableAlbum("yt:OLAK5uy_fast0002", "Fast Two");

    useAlbumStore.setState({
      hydrated: true,
      albums: [alb1, alb2],
      playlists: [],
      history: [
        {
          id: "ev_1",
          albumId: alb1.id,
          startedAt: "2026-12-12T00:00:00.000Z",
          durationPlayedSeconds: 1,
          completed: false,
        },
      ],
      settings: {
        ...DEFAULT_ALBUM_SETTINGS,
        autoAdvanceOnAlbumEnd: true,
      },
      rotationQueue: [alb1.id, alb2.id],
      currentAlbumId: alb1.id,
      activeSessionEventId: "ev_1",
      isPlaying: true,
      rapidEndStreak: 0,
      consecutiveErrorSkips: 0,
    });

    // End 1 (<5s) -> advances to alb2
    await useAlbumStore.getState().handleAlbumEnded();
    expect(useAlbumStore.getState().currentAlbumId).toBe(alb2.id);
    expect(useAlbumStore.getState().rapidEndStreak).toBe(1);

    // End 2 (<5s) -> advances back to alb1
    await useAlbumStore.getState().handleAlbumEnded();
    expect(useAlbumStore.getState().currentAlbumId).toBe(alb1.id);
    expect(useAlbumStore.getState().rapidEndStreak).toBe(2);

    // End 3 (<5s) -> pauses instead of looping forever
    await useAlbumStore.getState().handleAlbumEnded();
    expect(useAlbumStore.getState().isPlaying).toBe(false);
    expect(useAlbumStore.getState().rapidEndStreak).toBe(0);
    expect(useAlbumStore.getState().syncNotice).toMatch(/instant endings/i);
  });
});
