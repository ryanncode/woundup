import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  normalizeArtistTitleKey,
  prunePlaylistAlbumRefs,
  pruneShuffleCycles,
  remapPlaylistAlbumId,
} from "../lib/libraryMutations";
import {
  applySinglePlaylistDocument,
  mergeAlbumRecord,
  mergeLibraries,
} from "../sync/codec";
import {
  executeSyncPull,
  executeSyncPush,
  type SyncTransport,
} from "../sync/syncCoordinator";
import {
  broadcastTabChange,
  resetTabSyncChannelForTests,
  subscribeToTabChanges,
} from "../sync/tabSync";
import type {
  AlbumRecord,
  GenrePlaylist,
  LibraryDocument,
  PlaybackEvent,
} from "../types/schema";
import { DEFAULT_ALBUM_SETTINGS, LIBRARY_SCHEMA_VERSION } from "../types/schema";

const dbMocks = vi.hoisted(() => ({
  loadPersistedState: vi.fn(),
  putAlbum: vi.fn(async () => {}),
  putPlaylist: vi.fn(async () => {}),
  putPlaybackEvent: vi.fn(async () => {}),
  deleteAlbumRecords: vi.fn(async () => {}),
  deletePlaylistRecord: vi.fn(async () => {}),
  savePlaylistOrderToDb: vi.fn(async () => {}),
  saveShuffleCyclesToDb: vi.fn(async () => {}),
  saveSettingsToDb: vi.fn(async () => {}),
  replaceLibraryCollections: vi.fn(async () => {}),
  markDefaultsSeeded: vi.fn(async () => {}),
}));

vi.mock("../db/indexedDb", async () => {
  const actual = await vi.importActual<typeof import("../db/indexedDb")>(
    "../db/indexedDb",
  );
  return {
    ...actual,
    loadPersistedState: dbMocks.loadPersistedState,
    putAlbum: dbMocks.putAlbum,
    putPlaylist: dbMocks.putPlaylist,
    putPlaybackEvent: dbMocks.putPlaybackEvent,
    deleteAlbumRecords: dbMocks.deleteAlbumRecords,
    deletePlaylistRecord: dbMocks.deletePlaylistRecord,
    savePlaylistOrderToDb: dbMocks.savePlaylistOrderToDb,
    saveShuffleCyclesToDb: dbMocks.saveShuffleCyclesToDb,
    saveSettingsToDb: dbMocks.saveSettingsToDb,
    replaceLibraryCollections: dbMocks.replaceLibraryCollections,
    markDefaultsSeeded: dbMocks.markDefaultsSeeded,
  };
});

import { storeTimers } from "../store/timers";
import { useAlbumStore } from "../store/useAlbumStore";

function makeAlbum(overrides: Partial<AlbumRecord> & { id: string }): AlbumRecord {
  return {
    title: "Test Album",
    artist: "Test Artist",
    tags: ["electronic"],
    addedAt: "2026-12-01T00:00:00.000Z",
    ...overrides,
  };
}

function makePlaylist(
  overrides: Partial<GenrePlaylist> & { id: string; name: string },
): GenrePlaylist {
  return {
    description: "",
    tags: [],
    rotationMode: "energy-arc",
    albumIds: [],
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("libraryMutations pure helpers", () => {
  it("prunePlaylistAlbumRefs cleans albumIds, tiers, sections, roles, axes, and cursor", () => {
    const pl = makePlaylist({
      id: "pl_1",
      name: "Late Night",
      albumIds: ["yt:a", "yt:b"],
      albumTiers: { "yt:a": "heavy", "yt:b": "deep" },
      albumSections: { "yt:a": ["Opener"], "yt:b": ["Closer"] },
      albumRoles: { "yt:a": "opener", "yt:b": "closer" },
      albumAxes: { "yt:a": ["warmth"], "yt:b": ["groove"] },
      cursorAlbumId: "yt:a",
    });

    const res = prunePlaylistAlbumRefs(pl, new Set(["yt:a"]), "2026-12-31T00:00:00.000Z");
    expect(res.changed).toBe(true);
    expect(res.playlist.albumIds).toEqual(["yt:b"]);
    expect(res.playlist.albumTiers).toEqual({ "yt:b": "deep" });
    expect(res.playlist.albumSections).toEqual({ "yt:b": ["Closer"] });
    expect(res.playlist.albumRoles).toEqual({ "yt:b": "closer" });
    expect(res.playlist.albumAxes).toEqual({ "yt:b": ["groove"] });
    expect(res.playlist.cursorAlbumId).toBeUndefined();

    // Removing last album turns all optional maps into undefined
    const res2 = prunePlaylistAlbumRefs(res.playlist, new Set(["yt:b"]));
    expect(res2.playlist.albumTiers).toBeUndefined();
    expect(res2.playlist.albumSections).toBeUndefined();
    expect(res2.playlist.albumRoles).toBeUndefined();
    expect(res2.playlist.albumAxes).toBeUndefined();
  });

  it("pruneShuffleCycles removes targeted album IDs globally or per-playlist", () => {
    const cycles = {
      pl_1: ["yt:a", "yt:b"],
      pl_2: ["yt:a"],
    };

    const scoped = pruneShuffleCycles(cycles, new Set(["yt:a"]), "pl_1");
    expect(scoped.changed).toBe(true);
    expect(scoped.shuffleCycles).toEqual({
      pl_1: ["yt:b"],
      pl_2: ["yt:a"],
    });

    const global = pruneShuffleCycles(cycles, new Set(["yt:a"]));
    expect(global.changed).toBe(true);
    expect(global.shuffleCycles).toEqual({
      pl_1: ["yt:b"],
    });
  });

  it("remapPlaylistAlbumId migrates all 5 per-album fields and deduplicates", () => {
    const pl = makePlaylist({
      id: "pl_1",
      name: "Mix",
      albumIds: ["pending:daft-punk--discovery", "yt:other", "yt:OLAK5uy_target"],
      albumTiers: { "pending:daft-punk--discovery": "heavy" },
      albumSections: {
        "pending:daft-punk--discovery": ["Peak"],
        "yt:OLAK5uy_target": ["Opener"],
      },
      albumRoles: { "pending:daft-punk--discovery": "peak" },
      albumAxes: {
        "pending:daft-punk--discovery": ["french-touch"],
        "yt:OLAK5uy_target": ["house"],
      },
      cursorAlbumId: "pending:daft-punk--discovery",
    });

    const res = remapPlaylistAlbumId(
      pl,
      "pending:daft-punk--discovery",
      "yt:OLAK5uy_target",
    );
    expect(res.changed).toBe(true);
    expect(res.playlist.albumIds).toEqual(["yt:OLAK5uy_target", "yt:other"]);
    expect(res.playlist.albumTiers).toEqual({ "yt:OLAK5uy_target": "heavy" });
    expect(res.playlist.albumSections).toEqual({
      "yt:OLAK5uy_target": ["Opener", "Peak"],
    });
    expect(res.playlist.albumRoles).toEqual({ "yt:OLAK5uy_target": "peak" });
    expect(res.playlist.albumAxes).toEqual({
      "yt:OLAK5uy_target": ["house", "french-touch"],
    });
    expect(res.playlist.cursorAlbumId).toBe("yt:OLAK5uy_target");
  });

  it("normalizeArtistTitleKey normalizes accents/punctuation and rejects unknown artist", () => {
    expect(normalizeArtistTitleKey("RÜFÜS DU SOL", "Bloom!")).toBe(
      "rufus du sol::bloom",
    );
    expect(normalizeArtistTitleKey("Unknown Artist", "Mystery")).toBeNull();
    expect(normalizeArtistTitleKey("", "Title")).toBeNull();
  });
});

describe("mergeAlbumRecord & pending: upgrade continuity in codec", () => {
  it("mergeAlbumRecord preserves full metadata across merge and prefer-incoming", () => {
    const existing = makeAlbum({
      id: "pending:boards--geogaddi",
      artist: "Boards of Canada",
      title: "Geogaddi",
      year: 2002,
      energy: 2,
      valence: 2,
      pace: "slow",
      vocalStyle: "instrumental",
      label: "Warp",
      origin: "Scotland",
      producers: ["Marcus Eoin"],
      influences: ["Autechre"],
      moods: ["hypnotic"],
      textures: ["analog"],
      themes: ["nostalgia"],
      tags: ["idm"],
      externalLinks: { bandcamp: "https://boardsofcanada.bandcamp.com" },
      extra: { customKey: "keep-me" },
      linkStatus: "unlinked",
    });

    const incoming = makeAlbum({
      id: "yt:OLAK5uy_geogaddi",
      artist: "Boards of Canada",
      title: "Geogaddi",
      youtubePlaylistId: "OLAK5uy_geogaddi",
      sourceUrl: "https://music.youtube.com/playlist?list=OLAK5uy_geogaddi",
      producers: ["Mike Sandison"],
      moods: ["eerie"],
      tags: ["ambient"],
      externalLinks: { spotify: "https://open.spotify.com/album/abc" },
      linkStatus: "unverified",
    });

    const merged = mergeAlbumRecord(existing, incoming, "merge");
    expect(merged.id).toBe("yt:OLAK5uy_geogaddi");
    expect(merged.year).toBe(2002);
    expect(merged.energy).toBe(2);
    expect(merged.label).toBe("Warp");
    expect(merged.origin).toBe("Scotland");
    expect(merged.producers).toEqual(["Marcus Eoin", "Mike Sandison"]);
    expect(merged.moods).toEqual(["hypnotic", "eerie"]);
    expect(merged.tags).toEqual(["idm", "ambient"]);
    expect(merged.externalLinks).toEqual({
      bandcamp: "https://boardsofcanada.bandcamp.com",
      spotify: "https://open.spotify.com/album/abc",
    });
    expect(merged.extra).toEqual({ customKey: "keep-me" });
    expect(merged.linkStatus).toBe("unverified");

    const preferred = mergeAlbumRecord(existing, incoming, "prefer-incoming");
    expect(preferred.tags).toEqual(["ambient"]);
    expect(preferred.label).toBe("Warp");
    expect(preferred.producers).toEqual(["Mike Sandison"]);
  });

  it("mergeLibraries upgrades matching pending: albums by normalized (artist, title) across playlists and history", () => {
    const pendingAlbum = makeAlbum({
      id: "pending:daft-punk--discovery",
      artist: "Daft Punk",
      title: "Discovery",
      year: 2001,
      label: "Virgin",
      energy: 4,
      tags: ["french-house"],
      linkStatus: "unlinked",
    });
    const pl1 = makePlaylist({
      id: "pl_dance",
      name: "Dance",
      albumIds: [pendingAlbum.id],
      albumRoles: { [pendingAlbum.id]: "peak" },
      albumAxes: { [pendingAlbum.id]: ["synth"] },
      albumSections: { [pendingAlbum.id]: ["Peak Hour"] },
      cursorAlbumId: pendingAlbum.id,
    });
    const pl2 = makePlaylist({
      id: "pl_other",
      name: "Other",
      albumIds: [pendingAlbum.id],
      albumTiers: { [pendingAlbum.id]: "heavy" },
    });
    const hist: PlaybackEvent[] = [
      {
        id: "ev_1",
        albumId: pendingAlbum.id,
        playlistId: "pl_dance",
        startedAt: "2026-12-20T00:00:00.000Z",
        durationPlayedSeconds: 2400,
        completed: true,
      },
    ];

    const incomingDoc: LibraryDocument = {
      version: LIBRARY_SCHEMA_VERSION,
      updatedAt: "2026-12-31T00:00:00.000Z",
      albums: [
        makeAlbum({
          id: "yt:OLAK5uy_discovery123",
          artist: "Daft Punk",
          title: "Discovery!",
          youtubePlaylistId: "OLAK5uy_discovery123",
          sourceUrl: "https://music.youtube.com/playlist?list=OLAK5uy_discovery123",
          tags: ["classic"],
          linkStatus: "unverified",
        }),
      ],
      playlists: [
        makePlaylist({
          id: "pl_dance",
          name: "Dance",
          albumIds: ["yt:OLAK5uy_discovery123"],
        }),
      ],
    };

    const merged = mergeLibraries(
      { albums: [pendingAlbum], playlists: [pl1, pl2], savedQueries: [], history: hist },
      incomingDoc,
      "merge",
    );

    expect(merged.remappedAlbumIds).toEqual({
      "pending:daft-punk--discovery": "yt:OLAK5uy_discovery123",
    });
    expect(merged.albums).toHaveLength(1);
    expect(merged.albums[0].id).toBe("yt:OLAK5uy_discovery123");
    expect(merged.albums[0].label).toBe("Virgin");
    expect(merged.albums[0].tags).toEqual(["french-house", "classic"]);

    const updatedDance = merged.playlists.find((p) => p.id === "pl_dance")!;
    expect(updatedDance.albumIds).toEqual(["yt:OLAK5uy_discovery123"]);
    expect(updatedDance.albumRoles).toEqual({ "yt:OLAK5uy_discovery123": "peak" });
    expect(updatedDance.albumAxes).toEqual({ "yt:OLAK5uy_discovery123": ["synth"] });
    expect(updatedDance.cursorAlbumId).toBe("yt:OLAK5uy_discovery123");

    const updatedOther = merged.playlists.find((p) => p.id === "pl_other")!;
    expect(updatedOther.albumIds).toEqual(["yt:OLAK5uy_discovery123"]);
    expect(updatedOther.albumTiers).toEqual({ "yt:OLAK5uy_discovery123": "heavy" });
    expect(merged.history[0].albumId).toBe("yt:OLAK5uy_discovery123");
  });

  it("applySinglePlaylistDocument upgrades pending: album and updates sibling playlists", () => {
    const pendingAlbum = makeAlbum({
      id: "pending:justice--cross",
      artist: "Justice",
      title: "Cross",
      label: "Ed Banger",
      linkStatus: "unlinked",
    });
    const pl1 = makePlaylist({
      id: "pl_1",
      name: "Electro",
      albumIds: [pendingAlbum.id],
      cursorAlbumId: pendingAlbum.id,
    });
    const pl2 = makePlaylist({
      id: "pl_2",
      name: "Gym",
      albumIds: [pendingAlbum.id],
      albumRoles: { [pendingAlbum.id]: "peak" },
    });

    const incomingDoc: LibraryDocument = {
      version: LIBRARY_SCHEMA_VERSION,
      updatedAt: "2026-12-31T00:00:00.000Z",
      albums: [
        makeAlbum({
          id: "yt:OLAK5uy_cross999",
          artist: "Justice",
          title: "Cross",
          youtubePlaylistId: "OLAK5uy_cross999",
          sourceUrl: "https://music.youtube.com/playlist?list=OLAK5uy_cross999",
          tags: ["electro"],
        }),
      ],
      playlists: [
        makePlaylist({
          id: "pl_1",
          name: "Electro",
          albumIds: ["yt:OLAK5uy_cross999"],
        }),
      ],
    };

    const applied = applySinglePlaylistDocument(
      { albums: [pendingAlbum], playlists: [pl1, pl2] },
      incomingDoc,
      "pl_1",
      "replace-playlist",
    );

    expect(applied.remappedAlbumIds).toEqual({
      "pending:justice--cross": "yt:OLAK5uy_cross999",
    });
    expect(applied.albums).toHaveLength(1);
    expect(applied.albums[0].label).toBe("Ed Banger");
    expect(applied.updatedPlaylist.cursorAlbumId).toBe("yt:OLAK5uy_cross999");
    expect(applied.touchedPlaylists.map((p) => p.id)).toEqual(["pl_1", "pl_2"]);
    const gym = applied.playlists.find((p) => p.id === "pl_2")!;
    expect(gym.albumIds).toEqual(["yt:OLAK5uy_cross999"]);
    expect(gym.albumRoles).toEqual({ "yt:OLAK5uy_cross999": "peak" });
  });
});

describe("store slice invariants & multi-tab sync", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    storeTimers.resetAll();
  });

  afterEach(() => {
    storeTimers.resetAll();
    resetTabSyncChannelForTests();
    vi.unstubAllGlobals();
  });

  it("removeAlbumFromPlaylist and deleteAlbum clean up albumRoles, albumAxes, and shuffleCycles", async () => {
    const albA = makeAlbum({
      id: "yt:a",
      title: "Album A",
      youtubePlaylistId: "a",
    });
    const albB = makeAlbum({
      id: "yt:b",
      title: "Album B",
      youtubePlaylistId: "b",
    });
    const pl = makePlaylist({
      id: "pl_1",
      name: "Crate",
      albumIds: ["yt:a", "yt:b"],
      albumRoles: { "yt:a": "opener", "yt:b": "closer" },
      albumAxes: { "yt:a": ["warm"], "yt:b": ["bright"] },
      albumTiers: { "yt:a": "heavy", "yt:b": "medium" },
      albumSections: { "yt:a": ["Start"], "yt:b": ["End"] },
    });

    useAlbumStore.setState({
      hydrated: true,
      albums: [albA, albB],
      playlists: [pl],
      shuffleCycles: { pl_1: ["yt:a", "yt:b"] },
      history: [],
      settings: DEFAULT_ALBUM_SETTINGS,
    });

    await useAlbumStore.getState().removeAlbumFromPlaylist("pl_1", "yt:a");
    let state = useAlbumStore.getState();
    expect(state.playlists[0].albumRoles).toEqual({ "yt:b": "closer" });
    expect(state.playlists[0].albumAxes).toEqual({ "yt:b": ["bright"] });
    expect(state.shuffleCycles).toEqual({ pl_1: ["yt:b"] });
    expect(dbMocks.saveShuffleCyclesToDb).toHaveBeenCalledWith({ pl_1: ["yt:b"] });

    await useAlbumStore.getState().deleteAlbum("yt:b");
    state = useAlbumStore.getState();
    expect(state.playlists[0].albumRoles).toBeUndefined();
    expect(state.playlists[0].albumAxes).toBeUndefined();
    expect(state.shuffleCycles).toEqual({});
  });

  it("linkAlbumToYouTubeUrl preserves rich metadata and remaps roles, axes, shuffleCycles, and sessionBlock", async () => {
    const pending = makeAlbum({
      id: "pending:burial--untrue",
      artist: "Burial",
      title: "Untrue",
      year: 2007,
      energy: 2,
      valence: 2,
      pace: "mid",
      label: "Hyperdub",
      origin: "London",
      producers: ["William Bevan"],
      moods: ["nocturnal"],
      tags: ["uk-garage"],
      extra: { catalog: "HDBCD002" },
      linkStatus: "unlinked",
    });
    const pl = makePlaylist({
      id: "pl_night",
      name: "Night Bus",
      albumIds: [pending.id],
      albumRoles: { [pending.id]: "closer" },
      albumAxes: { [pending.id]: ["rainy"] },
      cursorAlbumId: pending.id,
    });
    const ev: PlaybackEvent = {
      id: "ev_1",
      albumId: pending.id,
      playlistId: "pl_night",
      startedAt: "2026-12-20T00:00:00.000Z",
      durationPlayedSeconds: 1800,
      completed: true,
    };

    useAlbumStore.setState({
      hydrated: true,
      albums: [pending],
      playlists: [pl],
      history: [ev],
      shuffleCycles: { pl_night: [pending.id] },
      rotationQueue: [pending.id],
      currentAlbumId: pending.id,
      sessionBlock: {
        targetMinutes: 180,
        estimatedSeconds: 3000,
        blockAlbumIds: [pending.id],
        poolAlbumIds: [pending.id],
        poolLabel: "Night Bus",
        playlistId: "pl_night",
        startedAtMs: Date.now(),
        elapsedPlayedSeconds: 0,
        phase: "active",
      },
      settings: DEFAULT_ALBUM_SETTINGS,
    });

    const ytId = "OLAK5uy_nlo-N1m-0vdu0JkRznrF6G9H_WCERZ6Yg";
    const res = await useAlbumStore
      .getState()
      .linkAlbumToYouTubeUrl(
        pending.id,
        `https://music.youtube.com/playlist?list=${ytId}`,
      );

    expect(res.ok).toBe(true);
    expect(res.targetAlbumId).toBe(`yt:${ytId}`);

    const state = useAlbumStore.getState();
    const linked = state.albums[0];
    expect(linked.id).toBe(`yt:${ytId}`);
    expect(linked.label).toBe("Hyperdub");
    expect(linked.producers).toEqual(["William Bevan"]);
    expect(linked.moods).toEqual(["nocturnal"]);
    expect(linked.extra).toEqual({ catalog: "HDBCD002" });
    expect(state.playlists[0].albumRoles).toEqual({ [`yt:${ytId}`]: "closer" });
    expect(state.playlists[0].albumAxes).toEqual({ [`yt:${ytId}`]: ["rainy"] });
    expect(state.shuffleCycles).toEqual({ pl_night: [`yt:${ytId}`] });
    expect(state.history[0].albumId).toBe(`yt:${ytId}`);
    expect(state.rotationQueue).toEqual([`yt:${ytId}`]);
    expect(state.currentAlbumId).toBe(`yt:${ytId}`);
    expect(state.sessionBlock?.blockAlbumIds).toEqual([`yt:${ytId}`]);
  });

  it("BroadcastChannel tabSync delivers cross-tab messages and syncFromOtherTab refreshes state while cancelling autosync", async () => {
    const listeners = new Set<(ev: MessageEvent) => void>();
    class FakeBroadcastChannel {
      name: string;
      private localListeners = new Set<(ev: MessageEvent) => void>();
      constructor(name: string) {
        this.name = name;
      }
      addEventListener(_type: string, fn: (ev: MessageEvent) => void) {
        this.localListeners.add(fn);
        listeners.add(fn);
      }
      removeEventListener(_type: string, fn: (ev: MessageEvent) => void) {
        this.localListeners.delete(fn);
        listeners.delete(fn);
      }
      postMessage(data: unknown) {
        for (const fn of listeners) {
          if (!this.localListeners.has(fn)) {
            fn({ data } as MessageEvent);
          }
        }
      }
      close() {
        for (const fn of this.localListeners) listeners.delete(fn);
        this.localListeners.clear();
      }
    }

    vi.stubGlobal("BroadcastChannel", FakeBroadcastChannel);
    resetTabSyncChannelForTests();

    const received: string[] = [];
    const unsubscribe = subscribeToTabChanges((msg) => {
      received.push(`${msg.senderId}:${msg.scope}`);
    });

    // Self broadcasts are ignored
    broadcastTabChange("library");
    expect(received).toEqual([]);

    // Simulated message from another tab triggers callback
    const foreign = new FakeBroadcastChannel("woundup-album-sync");
    foreign.postMessage({
      senderId: "other-tab-id",
      scope: "library",
      timestamp: Date.now(),
    });
    expect(received).toEqual(["other-tab-id:library"]);
    unsubscribe();
    foreign.close();

    // syncFromOtherTab cancels pending autosync and hydrates fresh DB snapshot
    const pendingSyncTask = vi.fn();
    storeTimers.scheduleAutoSync("disk", 5000, pendingSyncTask);
    const freshAlbum = makeAlbum({
      id: "yt:fresh",
      title: "Fresh From Tab A",
      youtubePlaylistId: "fresh",
    });
    dbMocks.loadPersistedState.mockResolvedValueOnce({
      albums: [freshAlbum],
      playlists: [makePlaylist({ id: "pl_fresh", name: "Fresh", albumIds: ["yt:fresh"] })],
      savedQueries: [],
      history: [],
      settings: DEFAULT_ALBUM_SETTINGS,
      syncMeta: {},
      remoteSync: {},
      shuffleCycles: { pl_fresh: ["yt:fresh"] },
      defaultsSeeded: true,
    });

    useAlbumStore.setState({
      hydrated: true,
      albums: [],
      playlists: [],
      selectedPlaylistId: "pl_deleted",
      activeView: "playlist",
    });

    await useAlbumStore.getState().syncFromOtherTab("library");
    const next = useAlbumStore.getState();
    expect(next.albums.map((a) => a.id)).toEqual(["yt:fresh"]);
    expect(next.selectedPlaylistId).toBe("pl_fresh");
    expect(next.shuffleCycles).toEqual({ pl_fresh: ["yt:fresh"] });
  });
});

describe("syncCoordinator unified SyncTransport helpers", () => {
  it("executeSyncPush invokes onConflict on conflict and onSuccess on clean write", async () => {
    const onConflict = vi.fn();
    const onSuccess = vi.fn(async () => {});
    const snapshot = {
      albums: [makeAlbum({ id: "yt:a", youtubePlaylistId: "a" })],
      playlists: [],
      savedQueries: [],
      history: [],
      settings: DEFAULT_ALBUM_SETTINGS,
    };

    const conflictTransport: SyncTransport<{ rev: string }> = {
      id: "github",
      label: "GitHub",
      fileName: "library.yaml",
      format: "yaml",
      read: async () => ({
        exists: true,
        text: "",
        format: "yaml",
        fileName: "library.yaml",
        meta: { rev: "1" },
      }),
      write: async () => ({ conflict: true, fileName: "library.yaml" }),
    };

    const conflictResult = await executeSyncPush({
      transport: conflictTransport,
      snapshot,
      onConflict,
      onSuccess,
    });
    expect(conflictResult).toBe(false);
    expect(onConflict).toHaveBeenCalledWith("library.yaml");
    expect(onSuccess).not.toHaveBeenCalled();

    const okTransport: SyncTransport<{ rev: string }> = {
      ...conflictTransport,
      write: async (content) => {
        expect(content).toContain("yt:a");
        return { conflict: false, fileName: "library.yaml", meta: { rev: "2" } };
      },
    };
    const okResult = await executeSyncPush({
      transport: okTransport,
      snapshot,
      onConflict,
      onSuccess,
    });
    expect(okResult).toBe(true);
    expect(onSuccess).toHaveBeenCalledWith({
      fileName: "library.yaml",
      meta: { rev: "2" },
    });
  });

  it("executeSyncPull parses remote text and calls importDocument + onPulled", async () => {
    const onPulled = vi.fn(async () => {});
    const importDocument = vi.fn(async () => ({
      albumsAdded: 1,
      albumsUpdated: 0,
      playlistsAdded: 0,
      playlistsUpdated: 0,
      queriesAdded: 0,
      historyAdded: 0,
      warnings: [],
    }));

    const transport: SyncTransport<{ etag: string }> = {
      id: "localHelper",
      label: "Local Helper",
      fileName: "library.json",
      format: "json",
      read: async () => ({
        exists: true,
        text: JSON.stringify({
          version: 1,
          updatedAt: "2026-12-31T00:00:00.000Z",
          albums: [
            {
              id: "yt:OLAK5uy_test123",
              title: "Pulled Album",
              artist: "Pulled Artist",
              youtubePlaylistId: "OLAK5uy_test123",
              tags: ["ambient"],
            },
          ],
          playlists: [],
        }),
        format: "json",
        fileName: "library.json",
        meta: { etag: "abc" },
      }),
      write: async () => ({ conflict: false, fileName: "library.json" }),
    };

    const summary = await executeSyncPull({
      transport,
      mode: "merge",
      includeHistoryInSyncFile: true,
      importDocument,
      onPulled,
    });

    expect(summary?.albumsAdded).toBe(1);
    expect(importDocument).toHaveBeenCalledTimes(1);
    expect(onPulled).toHaveBeenCalledTimes(1);
  });
});
