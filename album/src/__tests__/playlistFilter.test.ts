import { describe, expect, it, vi } from "vitest";
import {
  EMPTY_PLAYLIST_ALBUM_FILTER,
  EMPTY_PLAYLIST_FILTER,
  collectPlaylistSectionFacets,
  collectPlaylistTagFacets,
  countActivePlaylistAlbumFilters,
  countActivePlaylistFilters,
  filterPlaylistAlbums,
  filterPlaylists,
} from "../rotation/filter";
import {
  parseMarkdownPlaylist,
  parsedMarkdownToRecords,
} from "../sync/markdownIngest";
import type { AlbumRecord, GenrePlaylist } from "../types/schema";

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
    season: "dark-academia",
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
        seasons: ["dark-academia"],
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
      { section: "Intersection", count: 1 },
      { section: "Nordic Noir & Jazz", count: 1 },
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
});
