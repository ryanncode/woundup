import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_ALBUM_SETTINGS,
  type AlbumRecord,
  type GenrePlaylist,
} from "../types/schema";

const dbMocks = vi.hoisted(() => ({
  putPlaylist: vi.fn(async () => {}),
  putPlaybackEvent: vi.fn(async () => {}),
  saveShuffleCyclesToDb: vi.fn(async () => {}),
}));

vi.mock("../db/indexedDb", async () => {
  const actual = await vi.importActual<typeof import("../db/indexedDb")>(
    "../db/indexedDb",
  );
  return {
    ...actual,
    putPlaylist: dbMocks.putPlaylist,
    putPlaybackEvent: dbMocks.putPlaybackEvent,
    saveShuffleCyclesToDb: dbMocks.saveShuffleCyclesToDb,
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
      shuffleCycles: {},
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

  it("alerts at session block end and auto-switches to shuffle from the launched view pool", async () => {
    const six = [1, 2, 3, 4, 5, 6].map((n) => ({
      ...makeAlbum(`yt:OLAK5uy_sess000${n}`, `Session Album ${n}`),
      artist: `Artist ${n}`,
    }));
    const pl: GenrePlaylist = {
      ...makePlaylist("pl_session", "Long Crate", six.map((a) => a.id)),
      rotationMode: "sequential",
    };

    useAlbumStore.setState({
      hydrated: true,
      albums: six,
      playlists: [pl],
      history: [],
      settings: {
        ...DEFAULT_ALBUM_SETTINGS,
        sessionDurationMinutes: 90, // 2 x 45m albums
        autoAdvanceOnAlbumEnd: true,
      },
      rotationQueue: [],
      rotationPlaylistId: null,
      sessionBlock: null,
      sessionEndAlert: null,
      currentAlbumId: null,
      activeSessionEventId: null,
      rapidEndStreak: 0,
    });

    useAlbumStore.getState().startPlaylistRotation(pl.id, undefined, pl.albumIds, pl.name);
    let state = useAlbumStore.getState();
    expect(state.rotationQueue).toEqual([six[0].id, six[1].id]);
    expect(state.sessionBlock?.phase).toBe("active");
    expect(state.sessionBlock?.poolAlbumIds).toHaveLength(6);

    // Finish album #1 -> advances to album #2 without alerting yet
    await useAlbumStore.getState().recordPlaybackTick({
      secondsDelta: 120,
      trackIndex: 0,
      trackTimeSeconds: 120,
      totalTracks: 8,
      trackDurationSeconds: 240,
    });
    await useAlbumStore.getState().handleAlbumEnded();
    state = useAlbumStore.getState();
    expect(state.currentAlbumId).toBe(six[1].id);
    expect(state.sessionEndAlert).toBeNull();
    expect(state.sessionBlock?.phase).toBe("active");

    // Finish album #2 (end of 1.5h block) -> alerts at top and auto-switches to shuffle over all 6
    await useAlbumStore.getState().recordPlaybackTick({
      secondsDelta: 120,
      trackIndex: 0,
      trackTimeSeconds: 120,
      totalTracks: 8,
      trackDurationSeconds: 240,
    });
    await useAlbumStore.getState().handleAlbumEnded();
    state = useAlbumStore.getState();
    expect(state.sessionBlock?.phase).toBe("ended-shuffle");
    expect(state.sessionEndAlert).toContain("1.5h block");
    expect(state.sessionEndAlert).toContain("Long Crate");
    expect(state.rotationQueue).toHaveLength(6);
    // Immediately picks a fresh album outside the completed 2-album block
    expect([six[0].id, six[1].id]).not.toContain(state.currentAlbumId);
    expect(state.isPlaying).toBe(true);
  });

  it("rolls over to shuffle when elapsed real playback reaches the session target mid-block", async () => {
    const four = [1, 2, 3, 4].map((n) => ({
      ...makeAlbum(`yt:OLAK5uy_time000${n}`, `Mix ${n}`),
      artist: `DJ ${n}`,
    }));
    const pl = makePlaylist("pl_time", "Mixes", four.map((a) => a.id));

    useAlbumStore.setState({
      hydrated: true,
      albums: four,
      playlists: [pl],
      history: [],
      settings: {
        ...DEFAULT_ALBUM_SETTINGS,
        sessionDurationMinutes: 90,
        autoAdvanceOnAlbumEnd: true,
      },
      sessionBlock: null,
      sessionEndAlert: null,
      rapidEndStreak: 0,
    });

    useAlbumStore.getState().startPlaylistRotation(pl.id, undefined, pl.albumIds, pl.name);
    expect(useAlbumStore.getState().rotationQueue).toHaveLength(2);

    // Simulate playing a full 90-minute stream inside the very first entry
    await useAlbumStore.getState().recordPlaybackTick({
      secondsDelta: 90 * 60,
      trackIndex: 0,
      trackTimeSeconds: 90 * 60,
      totalTracks: 1,
      trackDurationSeconds: 90 * 60,
    });
    await useAlbumStore.getState().handleAlbumEnded();

    const state = useAlbumStore.getState();
    expect(state.sessionBlock?.phase).toBe("ended-shuffle");
    expect(state.sessionEndAlert).toContain("1.5h block");
    expect(state.rotationQueue).toHaveLength(4);
    expect(state.currentAlbumId).not.toBe(four[0].id);
  });

  it("persists per-playlist shuffle cycle state across runs and resets cleanly after full pool completion", async () => {
    const three = [1, 2, 3].map((n) => ({
      ...makeAlbum(`yt:OLAK5uy_cyc0000${n}`, `Cycle Album ${n}`),
      artist: `Artist ${n}`,
    }));
    const pl: GenrePlaylist = {
      ...makePlaylist("pl_cycle", "Cycle Crate", three.map((a) => a.id)),
      rotationMode: "shuffle",
    };

    useAlbumStore.setState({
      hydrated: true,
      albums: three,
      playlists: [pl],
      history: [],
      shuffleCycles: { [pl.id]: [three[0].id] },
      settings: {
        ...DEFAULT_ALBUM_SETTINGS,
        sessionDurationMinutes: null,
        autoAdvanceOnAlbumEnd: true,
      },
      sessionBlock: null,
      sessionEndAlert: null,
      rapidEndStreak: 0,
    });

    // Only remaining unplayed albums [1, 2] enter the shuffle queue
    useAlbumStore.getState().startPlaylistRotation(pl.id);
    let state = useAlbumStore.getState();
    expect(state.rotationQueue).toHaveLength(2);
    expect(state.rotationQueue).not.toContain(three[0].id);

    // Rapid ending (< 5s) does NOT mark album played in the shuffle cycle
    await useAlbumStore.getState().handleAlbumEnded();
    expect(useAlbumStore.getState().shuffleCycles[pl.id]).toEqual([three[0].id]);

    // Substantive listen marks the album played and persists to IndexedDB
    await useAlbumStore.getState().recordPlaybackTick({
      secondsDelta: 60,
      trackIndex: 0,
      trackTimeSeconds: 60,
      totalTracks: 8,
      trackDurationSeconds: 240,
    });
    const finishedFirst = useAlbumStore.getState().currentAlbumId!;
    await useAlbumStore.getState().handleAlbumEnded();
    state = useAlbumStore.getState();
    expect(state.shuffleCycles[pl.id]).toContain(three[0].id);
    expect(state.shuffleCycles[pl.id]).toContain(finishedFirst);
    expect(dbMocks.saveShuffleCyclesToDb).toHaveBeenCalled();

    // Completing the final remaining album resets the cycle cleanly
    const lastRemaining = three.find(
      (a) => a.id !== three[0].id && a.id !== finishedFirst,
    )!;
    await useAlbumStore.getState().markAlbumPlayed(lastRemaining.id, pl.id);
    expect(useAlbumStore.getState().shuffleCycles[pl.id]).toBeUndefined();

    // Manual reset clears an in-progress cycle
    useAlbumStore.setState({ shuffleCycles: { [pl.id]: [three[0].id] } });
    await useAlbumStore.getState().resetPlaylistShuffleCycle(pl.id);
    expect(useAlbumStore.getState().shuffleCycles[pl.id]).toBeUndefined();
  });

  it("plays from the clicked album within the playlist rotation queue when clicking Play on a row", () => {
    // Clicking Play on alb3 inside pl_2 queues pl_2 starting at alb3
    useAlbumStore
      .getState()
      .playAlbumFromContext(alb3.id, "pl_2", [alb2.id, alb3.id], "Playlist Two");
    let state = useAlbumStore.getState();
    expect(state.currentAlbumId).toBe(alb3.id);
    expect(state.rotationPlaylistId).toBe("pl_2");
    expect(state.rotationQueue).toEqual([alb3.id, alb2.id]);
    expect(state.rotationScopeLabel).toBe("Playlist Two");

    // Queue Next inserts cleanly right after the current album
    useAlbumStore.getState().queueAlbumNext(alb1.id);
    state = useAlbumStore.getState();
    expect(state.rotationQueue).toEqual([alb3.id, alb1.id, alb2.id]);

    // Playing an album standalone without playlist/subset creates a 1-item queue
    useAlbumStore.getState().playAlbumFromContext(alb1.id, null);
    state = useAlbumStore.getState();
    expect(state.currentAlbumId).toBe(alb1.id);
    expect(state.rotationQueue).toEqual([alb1.id]);
    expect(state.sessionBlock).toBeNull();
  });

  it("triggers session-end alert and unplayed shuffle rollover when clicking Played & Next on the last album of a 1.5h Shuffle session", async () => {
    const six = [1, 2, 3, 4, 5, 6].map((n) => ({
      ...makeAlbum(`yt:OLAK5uy_shuf000${n}`, `Shuffle Album ${n}`),
      artist: `Artist ${n}`,
    }));
    const pl: GenrePlaylist = {
      ...makePlaylist("pl_shuf_sess", "Dance", six.map((a) => a.id)),
      rotationMode: "shuffle",
    };

    useAlbumStore.setState({
      hydrated: true,
      albums: six,
      playlists: [pl],
      history: [],
      shuffleCycles: {},
      settings: {
        ...DEFAULT_ALBUM_SETTINGS,
        sessionDurationMinutes: 90, // 2 x 45m albums
        autoAdvanceOnAlbumEnd: true,
      },
      rotationQueue: [],
      rotationPlaylistId: null,
      sessionBlock: null,
      sessionEndAlert: null,
      currentAlbumId: null,
      activeSessionEventId: null,
      rapidEndStreak: 0,
    });

    useAlbumStore.getState().startPlaylistRotation(pl.id, undefined, pl.albumIds, pl.name);
    let state = useAlbumStore.getState();
    const blockIds = [...state.rotationQueue];
    expect(blockIds).toHaveLength(2);
    expect(state.sessionBlock?.phase).toBe("active");

    // Mark Album 1 of 2 Played & Next -> advances to Album 2 of 2 without ending session yet
    await useAlbumStore.getState().stepRotation("next", true);
    state = useAlbumStore.getState();
    expect(state.currentAlbumId).toBe(blockIds[1]);
    expect(state.sessionEndAlert).toBeNull();
    expect(state.sessionBlock?.phase).toBe("active");

    // Mark Album 2 of 2 Played & Next -> fires session-end alert and rolls over outside completed block
    await useAlbumStore.getState().stepRotation("next", true);
    state = useAlbumStore.getState();
    expect(state.sessionBlock?.phase).toBe("ended-shuffle");
    expect(state.sessionEndAlert).toContain("1.5h block");
    expect(state.sessionEndAlert).toContain("Dance");
    expect(state.rotationQueue).toHaveLength(6);
    expect(blockIds).not.toContain(state.currentAlbumId);
  });

  it("reorders, moves up/down, selects, and removes items in the playback queue", () => {
    useAlbumStore.setState({
      rotationQueue: [alb1.id, alb2.id, alb3.id],
      rotationPlaylistId: "pl_2",
      currentAlbumId: alb1.id,
      playbackNonce: 1,
    });

    // Drag reorder
    useAlbumStore
      .getState()
      .reorderRotationQueue([alb3.id, alb1.id, alb2.id, "unknown"]);
    expect(useAlbumStore.getState().rotationQueue).toEqual([
      alb3.id,
      alb1.id,
      alb2.id,
    ]);

    // Mobile Up / Down buttons (with edge-clamp checks)
    useAlbumStore.getState().moveRotationQueueAlbum(alb3.id, "up");
    expect(useAlbumStore.getState().rotationQueue).toEqual([
      alb3.id,
      alb1.id,
      alb2.id,
    ]);
    useAlbumStore.getState().moveRotationQueueAlbum(alb2.id, "up");
    expect(useAlbumStore.getState().rotationQueue).toEqual([
      alb3.id,
      alb2.id,
      alb1.id,
    ]);
    useAlbumStore.getState().moveRotationQueueAlbum(alb3.id, "down");
    expect(useAlbumStore.getState().rotationQueue).toEqual([
      alb2.id,
      alb3.id,
      alb1.id,
    ]);

    // Selecting an album inside the queue preserves the queue
    useAlbumStore.getState().selectQueueAlbum(alb3.id);
    expect(useAlbumStore.getState().currentAlbumId).toBe(alb3.id);
    expect(useAlbumStore.getState().rotationQueue).toEqual([
      alb2.id,
      alb3.id,
      alb1.id,
    ]);

    // Removing an item via X button prunes only that item
    useAlbumStore.getState().removeFromRotationQueue(alb2.id);
    expect(useAlbumStore.getState().rotationQueue).toEqual([alb3.id, alb1.id]);
    expect(useAlbumStore.getState().currentAlbumId).toBe(alb3.id);
  });
});
