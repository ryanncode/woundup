import { describe, expect, it } from "vitest";
import {
  buildLibraryDocument,
  mergeLibraries,
  parseLibraryText,
  serializeLibrary,
} from "../sync/codec";
import { buildAiPromptContext } from "../sync/promptContext";
import {
  normalizeTag,
  validateAndNormalizeLibrary,
} from "../types/schema";

describe("schema & sync codec", () => {
  it("normalizes kebab-case vibe tags and preserves unknown keys on round-trip", () => {
    expect(normalizeTag("  Dub Techno! ")).toBe("dub-techno");
    expect(normalizeTag("132_BPM")).toBe("132-bpm");

    const yamlInput = `
version: 1
albums:
  - title: "Selected Ambient Works"
    artist: "Aphex Twin"
    year: 1992
    youtubePlaylistId: "OLAK5uy_example12345"
    tags: ["Ambient Techno", "90s", "ambient_techno"]
    label: "Apollo"
    pressingCountry: "Belgium"
playlists:
  - name: "Late Night"
    description: "Headphone ambient"
    tags: ["Late Night"]
    rotationMode: "dusty-first"
    albumIds: ["yt:OLAK5uy_example12345"]
    curatorNote: "Keep forever"
`;

    const parsed = parseLibraryText(yamlInput);
    expect(parsed.detectedFormat).toBe("yaml");
    expect(parsed.warnings).toEqual([]);
    expect(parsed.document.albums).toHaveLength(1);
    expect(parsed.document.albums[0].id).toBe("yt:OLAK5uy_example12345");
    expect(parsed.document.albums[0].tags).toEqual(["ambient-techno", "90s"]);
    expect(parsed.document.albums[0].label).toBe("Apollo");
    expect(parsed.document.albums[0].extra).toEqual({
      pressingCountry: "Belgium",
    });
    expect(parsed.document.playlists[0].extra).toEqual({
      curatorNote: "Keep forever",
    });

    const roundTripped = serializeLibrary(parsed.document, "yaml");
    expect(roundTripped).toContain("label: Apollo");
    expect(roundTripped).toContain("pressingCountry: Belgium");
    expect(roundTripped).toContain("curatorNote: Keep forever");
  });

  it("strips markdown code fences when pasting AI-generated YAML or JSON", () => {
    const fenced = [
      "```yaml",
      "version: 1",
      "albums:",
      '  - title: "Deep Chord"',
      '    artist: "Rod Modell"',
      '    youtubeVideoId: "dQw4w9WgXcQ"',
      '    tags: ["dub-techno"]',
      "playlists: []",
      "```",
    ].join("\n");

    const parsed = parseLibraryText(fenced);
    expect(parsed.detectedFormat).toBe("yaml");
    expect(parsed.document.albums[0].id).toBe("ytv:dQw4w9WgXcQ");
    expect(parsed.document.albums[0].coverUrl).toBe(
      "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg",
    );
  });

  it("merges incoming playlists by case-insensitive name and preserves history", () => {
    const current = validateAndNormalizeLibrary({
      version: 1,
      albums: [
        {
          id: "yt:OLAK5uy_one",
          title: "Album One",
          artist: "Artist A",
          youtubePlaylistId: "OLAK5uy_one",
          tags: ["dub"],
        },
      ],
      playlists: [
        {
          id: "pl_dub",
          name: "Dub Rotation",
          description: "Warm sub bass",
          tags: ["dub"],
          rotationMode: "sequential",
          albumIds: ["yt:OLAK5uy_one"],
        },
      ],
      playbackHistory: [
        {
          id: "play_1",
          albumId: "yt:OLAK5uy_one",
          startedAt: "2026-10-01T12:00:00.000Z",
          durationPlayedSeconds: 1800,
          completed: true,
        },
      ],
    }).document;

    const incoming = parseLibraryText(`
version: 1
albums:
  - title: "Album Two"
    artist: "Artist B"
    youtubePlaylistId: "OLAK5uy_two"
    tags: ["deep"]
playlists:
  - name: "dub rotation"
    description: "Warm sub bass & delay"
    tags: ["deep"]
    albumIds: ["yt:OLAK5uy_two"]
`).document;

    const merged = mergeLibraries(
      {
        albums: current.albums,
        playlists: current.playlists,
        savedQueries: [],
        history: current.playbackHistory ?? [],
      },
      incoming,
      "merge",
    );

    expect(merged.summary.albumsAdded).toBe(1);
    expect(merged.summary.playlistsUpdated).toBe(1);
    expect(merged.playlists).toHaveLength(1);
    expect(merged.playlists[0].albumIds).toEqual([
      "yt:OLAK5uy_one",
      "yt:OLAK5uy_two",
    ]);
    expect(merged.playlists[0].tags).toEqual(["dub", "deep"]);
    expect(merged.history).toHaveLength(1);
  });

  it("builds concise AI curatorial context markdown", () => {
    const doc = buildLibraryDocument({
      albums: [
        {
          id: "yt:OLAK5uy_one",
          title: "Sub Zero",
          artist: "Artist A",
          youtubePlaylistId: "OLAK5uy_one",
          sourceUrl: "https://music.youtube.com/playlist?list=OLAK5uy_one",
          tags: ["dub-techno", "late-night"],
          addedAt: "2026-12-01T00:00:00.000Z",
        },
      ],
      playlists: [
        {
          id: "pl_1",
          name: "Night Shift",
          description: "Nocturnal listening",
          tags: ["late-night"],
          rotationMode: "dusty-first",
          albumIds: ["yt:OLAK5uy_one"],
          createdAt: "2026-12-01T00:00:00.000Z",
          updatedAt: "2026-12-01T00:00:00.000Z",
        },
      ],
    });

    const md = buildAiPromptContext(doc.albums, doc.playlists);
    expect(md).toContain("Night Shift");
    expect(md).toContain("dub-techno");
    expect(md).toContain("Sub Zero");
    expect(md).toContain("OLAK5uy_");
  });
});
