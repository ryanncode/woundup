import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildDefaultLibrary } from "../data/defaultLibrary";
import {
  DEFAULT_ALBUM_SETTINGS,
  LIBRARY_SCHEMA_VERSION,
  isAlbumPlayable,
  validateAndNormalizeLibrary,
} from "../types/schema";

const dbMocks = vi.hoisted(() => ({
  loadPersistedState: vi.fn(),
  loadFileHandleFromDb: vi.fn(async () => null),
  replaceLibraryCollections: vi.fn(async () => {}),
  markDefaultsSeeded: vi.fn(async () => {}),
  putAlbum: vi.fn(async () => {}),
  putPlaylist: vi.fn(async () => {}),
  savePlaylistOrderToDb: vi.fn(async () => {}),
}));

vi.mock("../db/indexedDb", async () => {
  const actual = await vi.importActual<typeof import("../db/indexedDb")>(
    "../db/indexedDb",
  );
  return {
    ...actual,
    loadPersistedState: dbMocks.loadPersistedState,
    loadFileHandleFromDb: dbMocks.loadFileHandleFromDb,
    replaceLibraryCollections: dbMocks.replaceLibraryCollections,
    markDefaultsSeeded: dbMocks.markDefaultsSeeded,
    putAlbum: dbMocks.putAlbum,
    putPlaylist: dbMocks.putPlaylist,
    savePlaylistOrderToDb: dbMocks.savePlaylistOrderToDb,
  };
});

import { useAlbumStore } from "../store/useAlbumStore";

describe("defaultLibrary starter playlists", () => {
  it("normalizes cleanly with zero schema warnings and valid references", () => {
    const raw = buildDefaultLibrary();
    expect(raw.playlists.map((p) => p.name)).toEqual([
      "Hip Hop",
      "Indie Rock",
      "Dance",
    ]);
    expect(raw.playlists.map((p) => p.albumIds.length)).toEqual([44, 48, 16]);
    expect(raw.playlists.map((p) => p.sectionOrder?.length)).toEqual([5, 6, 4]);
    // 44 + 48 + 16 = 108 placements, with Sound of Silver shared between Indie Rock & Dance
    expect(raw.albums).toHaveLength(107);

    const { document, warnings } = validateAndNormalizeLibrary({
      version: LIBRARY_SCHEMA_VERSION,
      albums: raw.albums,
      playlists: raw.playlists,
    });
    expect(warnings).toEqual([]);
    expect(document.albums).toHaveLength(107);

    const albumIds = new Set(document.albums.map((a) => a.id));
    for (const alb of document.albums) {
      expect(isAlbumPlayable(alb)).toBe(true);
      expect(alb.sourceUrl?.startsWith("https://")).toBe(true);
      expect(alb.coverUrl?.startsWith("https://i.ytimg.com/")).toBe(true);
      expect(alb.year).toBeGreaterThanOrEqual(1977);
      expect(alb.energy).toBeGreaterThanOrEqual(1);
      expect(alb.energy).toBeLessThanOrEqual(5);
      expect(alb.valence).toBeGreaterThanOrEqual(1);
      expect(alb.valence).toBeLessThanOrEqual(5);
    }

    for (const pl of document.playlists) {
      const presentSections = new Set<string>();
      for (const id of pl.albumIds) {
        expect(albumIds.has(id)).toBe(true);
        expect(pl.albumTiers?.[id]).toBeTruthy();
        expect(pl.albumRoles?.[id]).toBeTruthy();
        expect(pl.albumAxes?.[id]?.length).toBeGreaterThan(0);
        for (const sec of pl.albumSections?.[id] ?? []) {
          presentSections.add(sec);
        }
      }
      for (const sec of pl.sectionOrder ?? []) {
        expect(presentSections.has(sec)).toBe(true);
      }
    }

    const soundOfSilver = document.albums.find(
      (a) => a.artist === "LCD Soundsystem" && a.title === "Sound of Silver",
    );
    expect(soundOfSilver).toBeTruthy();
    expect(soundOfSilver?.youtubePlaylistId).toBe(
      "OLAK5uy_m0Xrn_nSfUq_xtf4HJpXxCybp-AKTJ7AM",
    );
    expect(document.playlists[1].albumIds).toContain(soundOfSilver!.id);
    expect(document.playlists[2].albumIds).toContain(soundOfSilver!.id);

    const tracksOnly = document.albums.filter((a) => a.kind === "track");
    expect(tracksOnly).toHaveLength(0);
  });

  it("excludes backroom vetting notes, citations, and divisive generation buckets", () => {
    const { albums, playlists } = buildDefaultLibrary();
    const allText = [
      ...playlists.map((p) => `${p.name}\n${p.description}\n${(p.sectionOrder ?? []).join("\n")}`),
      ...albums.map((a) => a.notes ?? ""),
    ].join("\n");

    const forbidden = [
      /right-wing/i,
      /sexual assault/i,
      /grooming/i,
      /screening rules/i,
      /vetting bar/i,
      /cornball/i,
      /julian koster/i,
      /ezra koenig/i,
      /neutral milk hotel/i,
      /vampire weekend/i,
      /reddit/i,
      /wikipedia/i,
      /onestowatch/i,
      /filtering notes/i,
      /dr\.?\s*luke/i,
      /sexyy red/i,
      /boosie/i,
      /\bdiddy\b/i,
      /playboi carti/i,
      /\bgen x\b/i,
      /\bmillennials?\b/i,
      /\bgen z\b/i,
      /\bcross-generational\b/i,
    ];
    for (const pattern of forbidden) {
      expect(allText).not.toMatch(pattern);
    }
  });
});

describe("first-run default seeding in useAlbumStore.hydrate", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAlbumStore.setState({
      hydrated: false,
      albums: [],
      playlists: [],
      savedQueries: [],
      history: [],
      settings: { ...DEFAULT_ALBUM_SETTINGS },
      syncMeta: {},
      activeView: "playlist",
      selectedPlaylistId: null,
    });
  });

  it("seeds starter playlists on a fresh empty library", async () => {
    dbMocks.loadPersistedState.mockResolvedValue({
      albums: [],
      playlists: [],
      savedQueries: [],
      history: [],
      settings: { ...DEFAULT_ALBUM_SETTINGS },
      syncMeta: {},
      defaultsSeeded: false,
    });

    await useAlbumStore.getState().hydrate();

    const state = useAlbumStore.getState();
    expect(state.hydrated).toBe(true);
    expect(state.playlists).toHaveLength(3);
    expect(state.albums).toHaveLength(107);
    expect(state.activeView).toBe("playlist");
    expect(state.selectedPlaylistId).toBe("pl_default_01_hip_hop");
    expect(dbMocks.replaceLibraryCollections).toHaveBeenCalledTimes(1);
    expect(dbMocks.markDefaultsSeeded).toHaveBeenCalledTimes(1);
  });

  it("does not re-seed when defaultsSeeded is already true", async () => {
    dbMocks.loadPersistedState.mockResolvedValue({
      albums: [],
      playlists: [],
      savedQueries: [],
      history: [],
      settings: { ...DEFAULT_ALBUM_SETTINGS },
      syncMeta: {},
      defaultsSeeded: true,
    });

    await useAlbumStore.getState().hydrate();

    const state = useAlbumStore.getState();
    expect(state.playlists).toEqual([]);
    expect(state.albums).toEqual([]);
    expect(dbMocks.replaceLibraryCollections).not.toHaveBeenCalled();
    expect(dbMocks.markDefaultsSeeded).not.toHaveBeenCalled();
  });

  it("leaves an existing user library untouched and marks defaultsSeeded", async () => {
    dbMocks.loadPersistedState.mockResolvedValue({
      albums: [
        {
          id: "yt:OLAK5uy_existing123",
          title: "Existing Album",
          artist: "User Artist",
          youtubePlaylistId: "OLAK5uy_existing123",
          sourceUrl:
            "https://music.youtube.com/playlist?list=OLAK5uy_existing123",
          tags: ["ambient"],
          linkStatus: "ok",
          addedAt: "2026-12-01T00:00:00.000Z",
        },
      ],
      playlists: [],
      savedQueries: [],
      history: [],
      settings: { ...DEFAULT_ALBUM_SETTINGS },
      syncMeta: {},
      defaultsSeeded: false,
    });

    await useAlbumStore.getState().hydrate();

    const state = useAlbumStore.getState();
    expect(state.albums).toHaveLength(1);
    expect(state.albums[0].title).toBe("Existing Album");
    expect(dbMocks.replaceLibraryCollections).not.toHaveBeenCalled();
    expect(dbMocks.markDefaultsSeeded).toHaveBeenCalledTimes(1);
  });

  it("re-adds a missing default playlist while preserving edits to shared albums", async () => {
    const defaults = buildDefaultLibrary();
    const soundOfSilver = defaults.albums.find(
      (a) => a.artist === "LCD Soundsystem" && a.title === "Sound of Silver",
    )!;
    const editedShared = {
      ...soundOfSilver,
      notes: "Custom user note kept intact",
    };

    useAlbumStore.setState({
      hydrated: true,
      albums: [editedShared],
      playlists: [],
      savedQueries: [],
      history: [],
      settings: { ...DEFAULT_ALBUM_SETTINGS },
      activeView: "all",
      selectedPlaylistId: null,
    });

    const added = await useAlbumStore
      .getState()
      .addDefaultPlaylist("pl_default_03_dance");
    expect(added).toBe(true);

    const state = useAlbumStore.getState();
    expect(state.playlists.map((p) => p.id)).toEqual(["pl_default_03_dance"]);
    expect(state.selectedPlaylistId).toBe("pl_default_03_dance");
    expect(state.activeView).toBe("playlist");
    expect(state.albums).toHaveLength(16);
    expect(state.albums.find((a) => a.id === soundOfSilver.id)?.notes).toBe(
      "Custom user note kept intact",
    );
    expect(dbMocks.putPlaylist).toHaveBeenCalledTimes(1);
    expect(dbMocks.putAlbum).toHaveBeenCalledTimes(15);

    // Duplicate re-add is skipped cleanly
    const addedAgain = await useAlbumStore
      .getState()
      .addDefaultPlaylist("pl_default_03_dance");
    expect(addedAgain).toBe(false);
    expect(useAlbumStore.getState().playlists).toHaveLength(1);
  });
});
