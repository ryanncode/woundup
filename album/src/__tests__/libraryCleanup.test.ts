import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  getOrphanedAlbums,
  getPlaylistDeletionImpact,
} from "../rotation/filter";
import type { AlbumRecord, GenrePlaylist } from "../types/schema";

const dbMocks = vi.hoisted(() => ({
  deletePlaylistRecord: vi.fn(async () => {}),
  deleteAlbumRecords: vi.fn(async () => {}),
  deleteAlbumRecord: vi.fn(async () => {}),
  putPlaylist: vi.fn(async () => {}),
  savePlaylistOrderToDb: vi.fn(async () => {}),
  saveShuffleCyclesToDb: vi.fn(async () => {}),
  replaceLibraryCollections: vi.fn(async () => {}),
  markDefaultsSeeded: vi.fn(async () => {}),
}));

vi.mock("../db/indexedDb", async () => {
  const actual = await vi.importActual<typeof import("../db/indexedDb")>(
    "../db/indexedDb",
  );
  return {
    ...actual,
    deletePlaylistRecord: dbMocks.deletePlaylistRecord,
    deleteAlbumRecords: dbMocks.deleteAlbumRecords,
    deleteAlbumRecord: dbMocks.deleteAlbumRecord,
    putPlaylist: dbMocks.putPlaylist,
    savePlaylistOrderToDb: dbMocks.savePlaylistOrderToDb,
    saveShuffleCyclesToDb: dbMocks.saveShuffleCyclesToDb,
    replaceLibraryCollections: dbMocks.replaceLibraryCollections,
    markDefaultsSeeded: dbMocks.markDefaultsSeeded,
  };
});

import { useAlbumStore } from "../store/useAlbumStore";

function makeAlbum(id: string, title: string): AlbumRecord {
  return {
    id,
    title,
    artist: "Artist",
    youtubePlaylistId: id.replace(/^yt:/, ""),
    sourceUrl: `https://music.youtube.com/playlist?list=${id.replace(/^yt:/, "")}`,
    tags: ["ambient"],
    addedAt: "2026-12-01T00:00:00.000Z",
  };
}

function makePlaylist(
  id: string,
  name: string,
  albumIds: string[],
): GenrePlaylist {
  return {
    id,
    name,
    description: "",
    tags: [],
    rotationMode: "sequential",
    albumIds,
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
  };
}

describe("playlist deletion impact & orphaned library cleanup", () => {
  const albA = makeAlbum("yt:a", "Exclusive One");
  const albB = makeAlbum("yt:b", "Shared Album");
  const albC = makeAlbum("yt:c", "Other Playlist Only");
  const albD = makeAlbum("yt:d", "Orphaned Album");

  beforeEach(() => {
    vi.clearAllMocks();
    const pl1 = makePlaylist("pl_1", "Playlist One", [
      "yt:a",
      "yt:b",
      "yt:a",
      "yt:missing",
    ]);
    const pl2 = makePlaylist("pl_2", "Playlist Two", ["yt:b", "yt:c"]);

    useAlbumStore.setState({
      hydrated: true,
      albums: [albA, albB, albC, albD],
      playlists: [pl1, pl2],
      savedQueries: [],
      history: [],
      activeView: "playlist",
      selectedPlaylistId: "pl_1",
      rotationQueue: ["yt:a", "yt:b", "yt:d"],
      rotationPlaylistId: "pl_1",
      currentAlbumId: "yt:a",
      isPlaying: true,
      currentTrackIndex: 2,
      totalTracks: 8,
      currentTimeSeconds: 45,
      trackDurationSeconds: 200,
      activeSessionEventId: "play_1",
      playerError: null,
      syncNotice: null,
    });
  });

  it("identifies exclusive vs shared playlist albums and orphaned library albums", () => {
    const state = useAlbumStore.getState();
    const impact = getPlaylistDeletionImpact(
      state.playlists[0],
      state.playlists,
      state.albums,
    );

    expect(impact.exclusiveAlbums.map((a) => a.id)).toEqual(["yt:a"]);
    expect(impact.sharedAlbums.map((a) => a.id)).toEqual(["yt:b"]);

    const orphans = getOrphanedAlbums(state.albums, state.playlists);
    expect(orphans.map((a) => a.id)).toEqual(["yt:d"]);
  });

  it("keeps unshared albums in the library when deleting a playlist with option disabled", async () => {
    await useAlbumStore
      .getState()
      .deletePlaylist("pl_1", { removeOrphanedAlbums: false });

    const next = useAlbumStore.getState();
    expect(next.playlists.map((p) => p.id)).toEqual(["pl_2"]);
    expect(next.albums.map((a) => a.id)).toEqual([
      "yt:a",
      "yt:b",
      "yt:c",
      "yt:d",
    ]);
    expect(next.selectedPlaylistId).toBe("pl_2");
    expect(next.rotationPlaylistId).toBeNull();
    expect(next.currentAlbumId).toBe("yt:a");
    expect(dbMocks.deletePlaylistRecord).toHaveBeenCalledWith("pl_1");
    expect(dbMocks.deleteAlbumRecords).not.toHaveBeenCalled();

    // yt:a is now orphaned alongside yt:d
    expect(
      getOrphanedAlbums(next.albums, next.playlists).map((a) => a.id),
    ).toEqual(["yt:a", "yt:d"]);
  });

  it("removes only playlist-exclusive albums when deleting a playlist with removeOrphanedAlbums", async () => {
    await useAlbumStore
      .getState()
      .deletePlaylist("pl_1", { removeOrphanedAlbums: true });

    const next = useAlbumStore.getState();
    expect(next.playlists.map((p) => p.id)).toEqual(["pl_2"]);
    // Shared yt:b and unrelated standalone yt:d remain intact; exclusive yt:a is removed
    expect(next.albums.map((a) => a.id)).toEqual(["yt:b", "yt:c", "yt:d"]);
    expect(next.rotationQueue).toEqual(["yt:b", "yt:d"]);
    expect(next.currentAlbumId).toBeNull();
    expect(next.isPlaying).toBe(false);
    expect(next.activeSessionEventId).toBeNull();
    expect(next.rotationPlaylistId).toBeNull();
    expect(dbMocks.deletePlaylistRecord).toHaveBeenCalledWith("pl_1");
    expect(dbMocks.deleteAlbumRecords).toHaveBeenCalledWith(["yt:a"]);
  });

  it("cleans all albums not in any active playlist and switches player off removed orphan", async () => {
    useAlbumStore.setState({ currentAlbumId: "yt:d", isPlaying: true });

    const removed = await useAlbumStore.getState().cleanOrphanedAlbums();
    expect(removed).toBe(1);

    const next = useAlbumStore.getState();
    expect(next.albums.map((a) => a.id)).toEqual(["yt:a", "yt:b", "yt:c"]);
    expect(next.rotationQueue).toEqual(["yt:a", "yt:b"]);
    expect(next.currentAlbumId).toBeNull();
    expect(next.isPlaying).toBe(false);
    expect(dbMocks.deleteAlbumRecords).toHaveBeenCalledWith(["yt:d"]);

    const secondPass = await useAlbumStore.getState().cleanOrphanedAlbums();
    expect(secondPass).toBe(0);
    expect(dbMocks.deleteAlbumRecords).toHaveBeenCalledTimes(1);
  });

  it("clears the entire library, stops playback, clears playlist order, and keeps defaultsSeeded", async () => {
    useAlbumStore.setState({
      currentAlbumId: "yt:a",
      isPlaying: true,
      selectedPlaylistId: "pl_1",
      activeView: "playlist",
      history: [
        {
          id: "ev_1",
          albumId: "yt:a",
          startedAt: "2026-12-18T00:00:00.000Z",
          durationPlayedSeconds: 60,
          completed: false,
        },
      ],
      savedQueries: [
        {
          id: "sq_1",
          name: "Ambient",
          includeAll: ["ambient"],
          includeAny: [],
          exclude: [],
          createdAt: "2026-12-18T00:00:00.000Z",
        },
      ],
    });

    await useAlbumStore.getState().clearLibrary();

    const next = useAlbumStore.getState();
    expect(next.albums).toEqual([]);
    expect(next.playlists).toEqual([]);
    expect(next.savedQueries).toEqual([]);
    expect(next.history).toEqual([]);
    expect(next.rotationQueue).toEqual([]);
    expect(next.currentAlbumId).toBeNull();
    expect(next.selectedPlaylistId).toBeNull();
    expect(next.activeView).toBe("all");
    expect(next.isPlaying).toBe(false);
    expect(dbMocks.replaceLibraryCollections).toHaveBeenCalledWith({
      albums: [],
      playlists: [],
      savedQueries: [],
      history: [],
    });
    expect(dbMocks.savePlaylistOrderToDb).toHaveBeenCalledWith([]);
    expect(dbMocks.saveShuffleCyclesToDb).toHaveBeenCalledWith({});
    expect(dbMocks.markDefaultsSeeded).toHaveBeenCalledTimes(1);
  });
});
