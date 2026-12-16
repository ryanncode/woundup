import { describe, expect, it } from "vitest";
import { computeAlbumPlaybackStats, filterPlaylistAlbums } from "../rotation/filter";
import { buildRotationQueue } from "../rotation/scheduler";
import { mergeLibraries, parseLibraryText } from "../sync/codec";
import { parseMarkdownPlaylist, parsedMarkdownToRecords } from "../sync/markdownIngest";
import type { AlbumRecord, GenrePlaylist } from "../types/schema";

function makeAlbum(partial: Partial<AlbumRecord> & { id: string; title: string; artist: string }): AlbumRecord {
  return {
    youtubePlaylistId: `OLAK5uy_${partial.id}`,
    tags: [],
    linkStatus: "ok",
    addedAt: "2026-01-01T00:00:00.000Z",
    ...partial,
  };
}

describe("progression metadata & queue builders", () => {
  it("normalizes and merges encyclopedic + inferred progression fields via YAML codec", () => {
    const yaml = `version: 1
albums:
  - id: "yt:OLAK5uy_a1"
    title: "American Water"
    artist: "Silver Jews"
    year: 1998
    youtubePlaylistId: "OLAK5uy_a1"
    energy: 3
    valence: 2
    pace: "mid"
    vocalStyle: "vocal"
    label: "Drag City"
    origin: "Louisville / New York"
    producers:
      - "Nicolas Vernhes"
    influences:
      - "Pavement"
      - "Townes Van Zandt"
    moods:
      - "wry"
      - "wistful"
    textures:
      - "jagged-guitar"
    themes:
      - "americana-surrealism"
playlists:
  - id: "pl_slacker"
    name: "Slacker Country"
    description: "Stage progression"
    rotationMode: "sonic-drift"
    albumIds:
      - "yt:OLAK5uy_a1"
    albumRoles:
      "yt:OLAK5uy_a1": "bridge"
    albumAxes:
      "yt:OLAK5uy_a1":
        - "Vincent Neil Emerson"
        - "Modest Mouse"
`;
    const parsed = parseLibraryText(yaml, "yaml");
    expect(parsed.warnings).toHaveLength(0);
    const alb = parsed.document.albums[0];
    expect(alb.energy).toBe(3);
    expect(alb.valence).toBe(2);
    expect(alb.pace).toBe("mid");
    expect(alb.vocalStyle).toBe("vocal");
    expect(alb.label).toBe("Drag City");
    expect(alb.origin).toBe("Louisville / New York");
    expect(alb.producers).toEqual(["Nicolas Vernhes"]);
    expect(alb.influences).toEqual(["Pavement", "Townes Van Zandt"]);
    expect(alb.textures).toEqual(["jagged-guitar"]);

    const pl = parsed.document.playlists[0];
    expect(pl.rotationMode).toBe("sonic-drift");
    expect(pl.albumRoles?.["yt:OLAK5uy_a1"]).toBe("bridge");
    expect(pl.albumAxes?.["yt:OLAK5uy_a1"]).toEqual([
      "Vincent Neil Emerson",
      "Modest Mouse",
    ]);

    const merged = mergeLibraries(
      {
        albums: [
          makeAlbum({
            id: "yt:OLAK5uy_a1",
            title: "American Water",
            artist: "Silver Jews",
            moods: ["deadpan"],
          }),
        ],
        playlists: [],
        savedQueries: [],
        history: [],
      },
      parsed.document,
      "merge",
    );
    expect(merged.albums[0].moods).toEqual(["deadpan", "wry", "wistful"]);
    expect(merged.albums[0].label).toBe("Drag City");
  });

  it("extracts rich progression metadata from markdown bullets and tables", () => {
    const md = `# Desert Crossroads

1. **Pavement — *Crooked Rain, Crooked Rain* (1994)**
* **YouTube Link:** https://music.youtube.com/playlist?list=OLAK5uy_pav94
* **Label:** Matador
* **Origin:** Stockton, CA
* **Producers:** Pavement
* **Energy:** 4/5
* **Valence:** 3/5
* **Pace:** Mid-tempo
* **Vocals:** Vocal
* **Moods:** wry, restless
* **Textures:** lo-fi, tape-hiss
* **Themes:** california-drift
* **Arc Role:** Anchor
* **Intersecting Axes:** Modest Mouse, and The Velvet Underground.

| Artist & Release | Label | Origin | Energy | Pace | Arc Role | Active YouTube Link |
| --- | --- | --- | --- | --- | --- | --- |
| **Silver Jews** — *American Water* (1998) | Drag City | Nashville / NYC | 3 | Slow | Bridge | https://music.youtube.com/playlist?list=OLAK5uy_sj98 |
`;
    const parsed = parseMarkdownPlaylist("desert.playlist.md", md);
    expect(parsed.items).toHaveLength(2);

    const { albums, playlist } = parsedMarkdownToRecords(parsed);
    expect(albums[0].label).toBe("Matador");
    expect(albums[0].origin).toBe("Stockton, CA");
    expect(albums[0].energy).toBe(4);
    expect(albums[0].valence).toBe(3);
    expect(albums[0].pace).toBe("mid");
    expect(albums[0].vocalStyle).toBe("vocal");
    expect(albums[0].textures).toEqual(["lo-fi", "tape-hiss"]);
    expect(albums[0].influences).toEqual([
      "Modest Mouse",
      "The Velvet Underground",
    ]);
    expect(playlist.albumRoles?.[albums[0].id]).toBe("anchor");
    expect(playlist.albumAxes?.[albums[0].id]).toEqual([
      "Modest Mouse",
      "The Velvet Underground",
    ]);

    expect(albums[1].label).toBe("Drag City");
    expect(albums[1].energy).toBe(3);
    expect(albums[1].pace).toBe("slow");
    expect(playlist.albumRoles?.[albums[1].id]).toBe("bridge");
  });

  it("sequences energy-arc, energy-ramp, sonic-drift, and chronological progressions", () => {
    const a = makeAlbum({
      id: "a",
      title: "Calm Opener",
      artist: "Artist A",
      year: 2010,
      energy: 1,
      pace: "slow",
      label: "ECM",
      textures: ["piano-solo"],
    });
    const b = makeAlbum({
      id: "b",
      title: "Mid Bridge",
      artist: "Artist B",
      year: 1998,
      energy: 3,
      pace: "mid",
      label: "Drag City",
      influences: ["Artist A"],
      textures: ["piano-solo", "pedal-steel"],
    });
    const c = makeAlbum({
      id: "c",
      title: "Peak Climax",
      artist: "Artist C",
      year: 1994,
      energy: 5,
      pace: "driving",
      label: "Matador",
      producers: ["Steve Albini"],
    });
    const d = makeAlbum({
      id: "d",
      title: "Calm Closer",
      artist: "Artist D",
      year: 2022,
      energy: 2,
      pace: "slow",
      label: "Drag City",
      producers: ["Steve Albini"],
    });

    const all = [a, b, c, d];
    const albumsById = new Map(all.map((x) => [x.id, x]));
    const stats = computeAlbumPlaybackStats(all, []);
    const roles = { a: "opener" as const, c: "peak" as const, d: "closer" as const };

    const ramp = buildRotationQueue(["c", "a", "d", "b"], "energy-ramp", stats, {
      albumsById,
      albumRoles: roles,
    });
    expect(ramp).toEqual(["a", "b", "c", "d"]);

    const arc = buildRotationQueue(["c", "a", "d", "b"], "energy-arc", stats, {
      albumsById,
      albumRoles: roles,
    });
    expect(arc[0]).toBe("a");
    expect(arc[arc.length - 1]).toBe("d");
    expect(arc.indexOf("c")).toBeGreaterThan(0);

    const chrono = buildRotationQueue(["a", "b", "c", "d"], "chronological", stats, {
      albumsById,
    });
    expect(chrono).toEqual(["c", "b", "a", "d"]);

    // Sonic drift starts at opener 'a', bridges to 'b' (influences Artist A + piano-solo), then 'd' (Drag City + slow/2 vs c driving/5)
    const drift = buildRotationQueue(["a", "b", "c", "d"], "sonic-drift", stats, {
      albumsById,
      albumRoles: roles,
    });
    expect(drift[0]).toBe("a");
    expect(drift[1]).toBe("b");
  });

  it("filters playlist albums by arcRole, pace, and relational search fields", () => {
    const a = makeAlbum({
      id: "a",
      title: "One",
      artist: "Townes Van Zandt",
      label: "Poppy",
      origin: "Austin, TX",
      pace: "slow",
    });
    const b = makeAlbum({
      id: "b",
      title: "Two",
      artist: "Parquet Courts",
      label: "Rough Trade",
      origin: "Brooklyn, NY",
      pace: "driving",
    });
    const playlist: GenrePlaylist = {
      id: "pl1",
      name: "Test",
      description: "",
      tags: [],
      rotationMode: "sequential",
      albumIds: ["a", "b"],
      albumRoles: { a: "anchor", b: "peak" },
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    };

    expect(
      filterPlaylistAlbums(playlist, [a, b], { arcRoles: ["peak"] }).map((x) => x.id),
    ).toEqual(["b"]);

    expect(
      filterPlaylistAlbums(playlist, [a, b], { paces: ["slow"] }).map((x) => x.id),
    ).toEqual(["a"]);

    expect(
      filterPlaylistAlbums(playlist, [a, b], { searchText: "austin" }).map((x) => x.id),
    ).toEqual(["a"]);
  });
});
