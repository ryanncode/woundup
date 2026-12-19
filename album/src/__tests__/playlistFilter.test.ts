import { describe, expect, it, vi } from "vitest";
import {
  BACK_CATALOGUE_LABEL,
  BACK_CATALOGUE_SECTION,
  EMPTY_PLAYLIST_ALBUM_FILTER,
  EMPTY_PLAYLIST_FILTER,
  collectPlaylistSectionFacets,
  collectPlaylistTagFacets,
  computeAlbumPlaybackStats,
  countActivePlaylistAlbumFilters,
  countActivePlaylistFilters,
  filterPlaylistAlbums,
  filterPlaylists,
  groupPlaylistAlbumsBySection,
  reorderPlaylistBySectionOrder,
} from "../rotation/filter";
import {
  parseMarkdownPlaylist,
  parsedMarkdownToRecords,
} from "../sync/markdownIngest";
import type { AlbumRecord, GenrePlaylist, PlaybackEvent } from "../types/schema";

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

import { useAlbumStore } from "../store/useAlbumStore";

const albums: AlbumRecord[] = [
  {
    id: "yt:OLAK5uy_playable1",
    title: "Esja",
    artist: "Hania Rani",
    youtubePlaylistId: "OLAK5uy_playable1",
    tags: ["piano"],
    linkStatus: "ok",
    addedAt: "2026-12-01T00:00:00.000Z",
  },
  {
    id: "pending:gast--unlinked",
    title: "Needs Link",
    artist: "Artist",
    tags: ["folk"],
    linkStatus: "unlinked",
    addedAt: "2026-12-01T00:00:00.000Z",
  },
];

const playlists: GenrePlaylist[] = [
  {
    id: "pl_winter",
    name: "Winter Midday",
    description: "Crisp acoustic piano and quiet jazz",
    tags: ["piano", "winter", "instrumental"],
    rotationMode: "sequential",
    albumIds: ["yt:OLAK5uy_playable1"],
    timeSlot: "midday",
    season: "clean-slate",
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
  },
  {
    id: "pl_night",
    name: "Nocturnal Dub",
    description: "Late night sub bass",
    tags: ["dub-techno", "instrumental"],
    rotationMode: "dusty-first",
    albumIds: ["pending:gast--unlinked"],
    timeSlot: "twilight",
    season: "autumn",
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
  },
  {
    id: "pl_empty",
    name: "Empty Crate",
    description: "",
    tags: ["draft"],
    rotationMode: "shuffle",
    albumIds: [],
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
  },
];

describe("sidebar playlist dynamic filtering", () => {
  it("returns the full list when no filters are active", () => {
    expect(countActivePlaylistFilters(EMPTY_PLAYLIST_FILTER)).toBe(0);
    expect(filterPlaylists(playlists, albums, EMPTY_PLAYLIST_FILTER)).toHaveLength(
      3,
    );
  });

  it("filters dynamically by time slot, season, rotation mode, playable status, tags, and search", () => {
    expect(
      filterPlaylists(playlists, albums, {
        timeSlots: ["midday", "twilight"],
      }).map((p) => p.id),
    ).toEqual(["pl_winter", "pl_night"]);

    expect(
      filterPlaylists(playlists, albums, {
        seasons: ["autumn"],
      }).map((p) => p.id),
    ).toEqual(["pl_night"]);

    expect(
      filterPlaylists(playlists, albums, {
        rotationModes: ["shuffle"],
      }).map((p) => p.id),
    ).toEqual(["pl_empty"]);

    expect(
      filterPlaylists(playlists, albums, { playableStatus: "has-playable" }).map(
        (p) => p.id,
      ),
    ).toEqual(["pl_winter"]);

    expect(
      filterPlaylists(playlists, albums, { playableStatus: "needs-urls" }).map(
        (p) => p.id,
      ),
    ).toEqual(["pl_night"]);

    expect(
      filterPlaylists(playlists, albums, { playableStatus: "empty" }).map(
        (p) => p.id,
      ),
    ).toEqual(["pl_empty"]);

    expect(
      filterPlaylists(playlists, albums, {
        tags: ["piano", "dub-techno"],
        tagMatchMode: "any",
      }).map((p) => p.id),
    ).toEqual(["pl_winter", "pl_night"]);

    expect(
      filterPlaylists(playlists, albums, {
        tags: ["piano", "instrumental"],
        tagMatchMode: "all",
      }).map((p) => p.id),
    ).toEqual(["pl_winter"]);

    expect(
      filterPlaylists(playlists, albums, { searchText: "sub bass" }).map(
        (p) => p.id,
      ),
    ).toEqual(["pl_night"]);
  });

  it("collects playlist tag facets and counts active filters accurately", () => {
    const facets = collectPlaylistTagFacets(playlists);
    expect(facets[0]).toEqual({ tag: "instrumental", count: 2 });

    expect(
      countActivePlaylistFilters({
        searchText: "dub",
        timeSlots: ["twilight"],
        tags: ["instrumental", "dub-techno"],
        playableStatus: "needs-urls",
      }),
    ).toBe(5);
  });
});

describe("playlist subsection extraction & filtered rotation", () => {
  it("captures subsections per album from markdown headings including multi-section appearances", () => {
    const md = `# Winter Midday

## Neoclassical & Solo Piano
* **Hania Rani – *Esja***
    https://www.youtube.com/watch?v=q7ucSisSMnM

## Nordic Noir & Jazz
* **Tord Gustavsen Trio – *The Ground***
    https://www.youtube.com/watch?v=LogKceqUHtk

## Intersection
* **Hania Rani – *Esja***
    https://www.youtube.com/watch?v=q7ucSisSMnM
`;

    const parsed = parseMarkdownPlaylist("winter-midday.playlist.md", md);
    const { albums: mdAlbums, playlist: mdPlaylist } =
      parsedMarkdownToRecords(parsed);

    expect(mdAlbums).toHaveLength(2);
    expect(mdPlaylist.albumSections).toEqual({
      "ytv:q7ucSisSMnM": ["Neoclassical & Solo Piano", "Intersection"],
      "ytv:LogKceqUHtk": ["Nordic Noir & Jazz"],
    });

    const secFacets = collectPlaylistSectionFacets(mdPlaylist, mdAlbums);
    expect(secFacets).toEqual([
      { section: "Neoclassical & Solo Piano", count: 1 },
      { section: "Nordic Noir & Jazz", count: 1 },
      { section: "Intersection", count: 1 },
    ]);

    expect(
      filterPlaylistAlbums(mdPlaylist, mdAlbums, {
        sections: ["Nordic Noir & Jazz"],
      }).map((a) => a.title),
    ).toEqual(["The Ground"]);

    expect(
      filterPlaylistAlbums(mdPlaylist, mdAlbums, {
        sections: ["Intersection"],
      }).map((a) => a.title),
    ).toEqual(["Esja"]);

    expect(countActivePlaylistAlbumFilters(EMPTY_PLAYLIST_ALBUM_FILTER)).toBe(0);
  });

  it("filters playlist items by tier, tags, search, and selects rotation from filtered subset", () => {
    const alb1: AlbumRecord = {
      id: "yt:OLAK5uy_sec10001",
      title: "Esja",
      artist: "Hania Rani",
      youtubePlaylistId: "OLAK5uy_sec10001",
      tags: ["piano", "neoclassical"],
      linkStatus: "ok",
      addedAt: "2026-12-01T00:00:00.000Z",
    };
    const alb2: AlbumRecord = {
      id: "yt:OLAK5uy_sec20002",
      title: "The Ground",
      artist: "Tord Gustavsen Trio",
      youtubePlaylistId: "OLAK5uy_sec20002",
      tags: ["jazz", "nordic"],
      linkStatus: "ok",
      addedAt: "2026-12-01T00:00:00.000Z",
    };
    const alb3: AlbumRecord = {
      id: "pending:unlinked--test",
      title: "Unlinked Gem",
      artist: "Artist",
      tags: ["nordic"],
      linkStatus: "unlinked",
      addedAt: "2026-12-01T00:00:00.000Z",
    };

    const pl: GenrePlaylist = {
      id: "pl_winter",
      name: "Winter Midday",
      description: "",
      tags: ["winter"],
      rotationMode: "sequential",
      albumIds: [alb1.id, alb2.id, alb3.id],
      albumTiers: {
        [alb1.id]: "heavy",
        [alb2.id]: "deep",
      },
      albumSections: {
        [alb1.id]: ["Solo Piano"],
        [alb2.id]: ["Nordic Jazz"],
        [alb3.id]: ["Nordic Jazz"],
      },
      cursorAlbumId: alb1.id,
      createdAt: "2026-12-01T00:00:00.000Z",
      updatedAt: "2026-12-01T00:00:00.000Z",
    };

    const playlistAlbums = [alb1, alb2, alb3];

    expect(
      filterPlaylistAlbums(pl, playlistAlbums, {
        sections: ["Nordic Jazz"],
        playability: "playable",
      }).map((a) => a.id),
    ).toEqual([alb2.id]);

    expect(
      filterPlaylistAlbums(pl, playlistAlbums, {
        tiers: ["heavy"],
      }).map((a) => a.id),
    ).toEqual([alb1.id]);

    // Store startPlaylistRotation respects subsetAlbumIds even when cursorAlbumId is outside subset
    useAlbumStore.setState({
      hydrated: true,
      albums: playlistAlbums,
      playlists: [pl],
      history: [],
      rotationQueue: [],
      rotationPlaylistId: null,
      currentAlbumId: null,
      playbackNonce: 0,
    });

    useAlbumStore.getState().startPlaylistRotation(pl.id, undefined, [alb2.id, alb3.id]);
    const state = useAlbumStore.getState();
    expect(state.rotationPlaylistId).toBe(pl.id);
    expect(state.rotationQueue).toEqual([alb2.id]);
    expect(state.currentAlbumId).toBe(alb2.id);
  });

  it("groups sections with empty sectionOrder entries and Back Catalogue last, supports section reorder/rename/remove, and preserves displayed rotation order", async () => {
    const mkAlb = (id: string, title: string, tags: string[]): AlbumRecord => ({
      id,
      title,
      artist: `Artist ${id}`,
      youtubePlaylistId: `OLAK5uy_${id}`,
      tags,
      linkStatus: "ok",
      addedAt: "2026-12-01T00:00:00.000Z",
    });

    const a1 = mkAlb("a1", "One", ["warm"]);
    const a2 = mkAlb("a2", "Two", ["cool"]);
    const a3 = mkAlb("a3", "Three", ["cool"]);
    const a4 = mkAlb("a4", "Back One", ["warm"]);
    const all = [a1, a2, a3, a4];

    const pl: GenrePlaylist = {
      id: "pl_sections",
      name: "Sectioned",
      description: "",
      tags: [],
      rotationMode: "sequential",
      albumIds: [a1.id, a4.id, a2.id, a3.id],
      sectionOrder: ["Opening", "Empty Draft", "Peak"],
      albumSections: {
        [a1.id]: ["Opening"],
        [a2.id]: ["Peak"],
        [a3.id]: ["Peak"],
      },
      createdAt: "2026-12-01T00:00:00.000Z",
      updatedAt: "2026-12-01T00:00:00.000Z",
    };

    const grouped = groupPlaylistAlbumsBySection(pl, all, {
      includeEmptySections: true,
    });
    expect(grouped.groups.map((g) => g.key)).toEqual([
      "Opening",
      "Empty Draft",
      "Peak",
      BACK_CATALOGUE_SECTION,
    ]);
    expect(grouped.groups[1].albums).toEqual([]);
    expect(grouped.groups[3].label).toBe(BACK_CATALOGUE_LABEL);
    expect(grouped.groups[3].albums.map((a) => a.id)).toEqual([a4.id]);
    expect(grouped.backCatalogueCount).toBe(1);

    // Filter strictly to Back Catalogue and combine with secondary tag filter
    expect(
      filterPlaylistAlbums(pl, all, {
        sections: [BACK_CATALOGUE_SECTION],
      }).map((a) => a.id),
    ).toEqual([a4.id]);
    expect(
      filterPlaylistAlbums(pl, all, {
        sections: [BACK_CATALOGUE_SECTION],
        tags: ["cool"],
      }),
    ).toEqual([]);

    // Reorder playlist albumIds stably by sectionOrder with Back Catalogue pinned last
    expect(
      reorderPlaylistBySectionOrder(pl.albumIds, pl, ["Peak", "Opening"]),
    ).toEqual([a2.id, a3.id, a1.id, a4.id]);

    useAlbumStore.setState({
      hydrated: true,
      albums: all,
      playlists: [pl],
      history: [],
      rotationQueue: [],
      rotationPlaylistId: null,
      currentAlbumId: null,
      playbackNonce: 0,
    });

    // Move "Peak" up past "Empty Draft" then past "Opening"
    await useAlbumStore.getState().movePlaylistSection(pl.id, "Peak", "up");
    await useAlbumStore.getState().movePlaylistSection(pl.id, "Peak", "up");
    let updated = useAlbumStore.getState().playlists.find((p) => p.id === pl.id)!;
    expect(updated.sectionOrder).toEqual(["Peak", "Opening", "Empty Draft"]);
    expect(updated.albumIds).toEqual([a2.id, a3.id, a1.id, a4.id]);

    // Displayed rotation order matches subsetAlbumIds order strictly
    useAlbumStore
      .getState()
      .startPlaylistRotation(pl.id, undefined, [a3.id, a1.id, a4.id]);
    expect(useAlbumStore.getState().rotationQueue).toEqual([
      a3.id,
      a1.id,
      a4.id,
    ]);

    // Assign a Back Catalogue album into a named section, then move another back to Back Catalogue
    await useAlbumStore
      .getState()
      .setPlaylistAlbumSection(pl.id, a4.id, "Opening");
    updated = useAlbumStore.getState().playlists.find((p) => p.id === pl.id)!;
    expect(updated.albumSections?.[a4.id]).toEqual(["Opening"]);

    await useAlbumStore.getState().setPlaylistAlbumSection(pl.id, a1.id, null);
    updated = useAlbumStore.getState().playlists.find((p) => p.id === pl.id)!;
    expect(updated.albumSections?.[a1.id]).toBeUndefined();

    // Rename "Peak" -> "Climax" and remove "Opening" (its album falls into Back Catalogue, not deleted)
    await useAlbumStore.getState().updatePlaylist(pl.id, {
      sectionOrder: ["Climax", "Empty Draft"],
      sectionRenames: { Peak: "Climax" },
      removedSections: ["Opening"],
    });
    updated = useAlbumStore.getState().playlists.find((p) => p.id === pl.id)!;
    expect(updated.sectionOrder).toEqual(["Climax", "Empty Draft"]);
    expect(updated.albumSections?.[a2.id]).toEqual(["Climax"]);
    expect(updated.albumSections?.[a4.id]).toBeUndefined();
    expect(updated.albumIds).toHaveLength(4);
    expect(updated.albumIds.slice(0, 2)).toEqual([a2.id, a3.id]);

    // Atomic cross-section drop updates order and section in one step (including moving to Back Catalogue)
    await useAlbumStore
      .getState()
      .setPlaylistAlbumOrder(pl.id, [a3.id, a2.id, a1.id, a4.id], {
        albumId: a2.id,
        section: "Empty Draft",
      });
    updated = useAlbumStore.getState().playlists.find((p) => p.id === pl.id)!;
    expect(updated.albumIds).toEqual([a3.id, a2.id, a1.id, a4.id]);
    expect(updated.albumSections?.[a2.id]).toEqual(["Empty Draft"]);

    await useAlbumStore
      .getState()
      .setPlaylistAlbumOrder(pl.id, [a3.id, a1.id, a4.id, a2.id], {
        albumId: a2.id,
        section: null,
      });
    updated = useAlbumStore.getState().playlists.find((p) => p.id === pl.id)!;
    expect(updated.albumIds).toEqual([a3.id, a1.id, a4.id, a2.id]);
    expect(updated.albumSections?.[a2.id]).toBeUndefined();
  });

  it("filters out recently played albums with hidePlayedWithinDays while keeping never-played albums", () => {
    const nowMs = Date.parse("2026-12-18T00:00:00.000Z");
    const aRecent: AlbumRecord = {
      id: "yt:OLAK5uy_recent",
      title: "Recent",
      artist: "A",
      youtubePlaylistId: "OLAK5uy_recent",
      tags: [],
      linkStatus: "ok",
      addedAt: "2026-12-01T00:00:00.000Z",
    };
    const aMid: AlbumRecord = {
      id: "yt:OLAK5uy_mid",
      title: "Mid",
      artist: "B",
      youtubePlaylistId: "OLAK5uy_mid",
      tags: [],
      linkStatus: "ok",
      addedAt: "2026-12-01T00:00:00.000Z",
    };
    const aOld: AlbumRecord = {
      id: "yt:OLAK5uy_old",
      title: "Old",
      artist: "C",
      youtubePlaylistId: "OLAK5uy_old",
      tags: [],
      linkStatus: "ok",
      addedAt: "2026-12-01T00:00:00.000Z",
    };
    const aNever: AlbumRecord = {
      id: "yt:OLAK5uy_never",
      title: "Never",
      artist: "D",
      youtubePlaylistId: "OLAK5uy_never",
      tags: [],
      linkStatus: "ok",
      addedAt: "2026-12-01T00:00:00.000Z",
    };

    const all = [aRecent, aMid, aOld, aNever];
    const pl: GenrePlaylist = {
      id: "pl_cooldown",
      name: "Cooldown",
      description: "",
      tags: [],
      rotationMode: "sequential",
      albumIds: all.map((a) => a.id),
      createdAt: "2026-12-01T00:00:00.000Z",
      updatedAt: "2026-12-01T00:00:00.000Z",
    };

    const history: PlaybackEvent[] = [
      {
        id: "ev1",
        albumId: aRecent.id,
        startedAt: "2026-12-15T00:00:00.000Z", // 3d ago
        endedAt: "2026-12-15T01:00:00.000Z",
        durationPlayedSeconds: 3600,
        completed: true,
      },
      {
        id: "ev2",
        albumId: aMid.id,
        startedAt: "2026-11-28T00:00:00.000Z", // 20d ago
        endedAt: "2026-11-28T01:00:00.000Z",
        durationPlayedSeconds: 3600,
        completed: true,
      },
      {
        id: "ev3",
        albumId: aOld.id,
        startedAt: "2026-11-01T00:00:00.000Z", // 47d ago
        endedAt: "2026-11-01T01:00:00.000Z",
        durationPlayedSeconds: 3600,
        completed: true,
      },
    ];

    const stats = computeAlbumPlaybackStats(all, history, 60, nowMs);

    expect(
      countActivePlaylistAlbumFilters({
        ...EMPTY_PLAYLIST_ALBUM_FILTER,
        hidePlayedWithinDays: 30,
      }),
    ).toBe(1);
    expect(
      countActivePlaylistAlbumFilters({
        ...EMPTY_PLAYLIST_ALBUM_FILTER,
        hidePlayedWithinDays: null,
      }),
    ).toBe(0);

    expect(
      filterPlaylistAlbums(pl, all, { hidePlayedWithinDays: 7 }, stats).map(
        (a) => a.id,
      ),
    ).toEqual([aMid.id, aOld.id, aNever.id]);

    expect(
      filterPlaylistAlbums(pl, all, { hidePlayedWithinDays: 30 }, stats).map(
        (a) => a.id,
      ),
    ).toEqual([aOld.id, aNever.id]);

    expect(
      filterPlaylistAlbums(pl, all, { hidePlayedWithinDays: 60 }, stats).map(
        (a) => a.id,
      ),
    ).toEqual([aNever.id]);
  });
});
