import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_ALBUM_SETTINGS,
  type AlbumRecord,
  type GenrePlaylist,
} from "../types/schema";

const dbMocks = vi.hoisted(() => ({
  putPlaylist: vi.fn(async () => {}),
  putPlaybackEvent: vi.fn(async () => {}),
}));

vi.mock("../db/indexedDb", async () => {
  const actual = await vi.importActual<typeof import("../db/indexedDb")>(
    "../db/indexedDb",
  );
  return {
    ...actual,
    putPlaylist: dbMocks.putPlaylist,
    putPlaybackEvent: dbMocks.putPlaybackEvent,
  };
});

import {
  resolveRestoredNavigation,
  useAlbumStore,
} from "../store/useAlbumStore";

function makeAlbum(id: string, title: string): AlbumRecord {
  const raw = id.replace(/^yt:/, "");
  return {
    id,
    title,
    artist: "Artist",
    youtubePlaylistId: raw,
    sourceUrl: `https://music.youtube.com/playlist?list=${raw}`,
    tags: ["ambient"],
    linkStatus: "ok",
    addedAt: "2026-12-01T00:00:00.000Z",
  };
}

function makePlaylist(
  id: string,
  name: string,
  albumIds: string[],
  cursorAlbumId?: string,
): GenrePlaylist {
  return {
    id,
    name,
    description: "",
    tags: [],
    rotationMode: "sequential",
    albumIds,
    cursorAlbumId,
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
  };
}

describe("playback session switching & playbackNonce", () => {
  const alb1 = makeAlbum("yt:OLAK5uy_first0001", "First Album");
  const alb2 = makeAlbum("yt:OLAK5uy_second002", "Second Album");
  const alb3 = makeAlbum("yt:OLAK5uy_third0003", "Third Album");

  beforeEach(() => {
    vi.clearAllMocks();
    useAlbumStore.setState({
      hydrated: true,
      albums: [alb1, alb2, alb3],
      playlists: [
        makePlaylist("pl_1", "Playlist One", [alb1.id, alb2.id], alb1.id),
        makePlaylist("pl_2", "Playlist Two", [alb2.id, alb3.id]),
      ],
      history: [],
      activeView: "playlist",
      selectedPlaylistId: "pl_1",
      rotationQueue: [alb1.id, alb2.id],
      rotationPlaylistId: "pl_1",
      currentAlbumId: alb1.id,
      isPlaying: true,
      playbackNonce: 1,
      activeSessionEventId: "play_init",
      playerError: null,
      consecutiveErrorSkips: 0,
      rapidEndStreak: 0,
    });
  });

  it("immediately switches currentAlbumId and increments playbackNonce when starting a different playlist", () => {
    useAlbumStore.getState().startPlaylistRotation("pl_2");

    const next = useAlbumStore.getState();
    expect(next.rotationPlaylistId).toBe("pl_2");
    expect(next.currentAlbumId).toBe(alb2.id);
    expect(next.rotationQueue).toEqual([alb2.id, alb3.id]);
    expect(next.playbackNonce).toBe(2);
    expect(next.isPlaying).toBe(true);
  });

  it("never lags behind when clicking sequentially across multiple albums or restarting the same album", () => {
    useAlbumStore.getState().playAlbumFromContext(alb3.id, "pl_2");
    expect(useAlbumStore.getState().currentAlbumId).toBe(alb3.id);
    expect(useAlbumStore.getState().playbackNonce).toBe(2);

    useAlbumStore.getState().playAlbumFromContext(alb2.id, "pl_1");
    expect(useAlbumStore.getState().currentAlbumId).toBe(alb2.id);
    expect(useAlbumStore.getState().playbackNonce).toBe(3);

    useAlbumStore.getState().playAlbumFromContext(alb1.id, null);
    expect(useAlbumStore.getState().currentAlbumId).toBe(alb1.id);
    expect(useAlbumStore.getState().playbackNonce).toBe(4);

    // Re-selecting the active album still bumps playbackNonce to restart cleanly
    useAlbumStore.getState().playAlbumFromContext(alb1.id, "pl_1");
    expect(useAlbumStore.getState().currentAlbumId).toBe(alb1.id);
    expect(useAlbumStore.getState().playbackNonce).toBe(5);
  });

  it("restores the last viewed playlist and view across reloads with safe fallback", () => {
    const pls = [
      makePlaylist("pl_1", "Playlist One", [alb1.id]),
      makePlaylist("pl_2", "Playlist Two", [alb2.id]),
    ];

    expect(
      resolveRestoredNavigation(
        { activeView: "playlist", selectedPlaylistId: "pl_2" },
        pls,
      ),
    ).toEqual({
      activeView: "playlist",
      selectedPlaylistId: "pl_2",
    });

    expect(
      resolveRestoredNavigation(
        { activeView: "dusty", selectedPlaylistId: "pl_2" },
        pls,
      ),
    ).toEqual({
      activeView: "dusty",
      selectedPlaylistId: "pl_2",
    });

    expect(
      resolveRestoredNavigation(
        { activeView: "playlist", selectedPlaylistId: "pl_deleted" },
        pls,
      ),
    ).toEqual({
      activeView: "playlist",
      selectedPlaylistId: "pl_1",
    });

    expect(
      resolveRestoredNavigation(
        { activeView: "playlist", selectedPlaylistId: "pl_2" },
        [],
      ),
    ).toEqual({
      activeView: "all",
      selectedPlaylistId: null,
    });
  });

  it("enables keepScreenAwake by default and records manual markAlbumPlayed events without disturbing playback", async () => {
    expect(DEFAULT_ALBUM_SETTINGS.keepScreenAwake).toBe(true);

    const beforeAlbumId = useAlbumStore.getState().currentAlbumId;
    const beforeNonce = useAlbumStore.getState().playbackNonce;

    await useAlbumStore.getState().markAlbumPlayed(alb3.id, "pl_2");

    const next = useAlbumStore.getState();
    expect(next.currentAlbumId).toBe(beforeAlbumId);
    expect(next.playbackNonce).toBe(beforeNonce);
    expect(next.history).toHaveLength(1);
    expect(next.history[0].albumId).toBe(alb3.id);
    expect(next.history[0].playlistId).toBe("pl_2");
    expect(next.history[0].completed).toBe(true);
    expect(next.syncNotice).toContain(alb3.title);
    expect(dbMocks.putPlaybackEvent).toHaveBeenCalledTimes(1);
  });
});
