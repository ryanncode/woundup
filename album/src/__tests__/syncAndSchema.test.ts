import { describe, expect, it } from "vitest";
import {
  applySinglePlaylistDocument,
  buildLibraryDocument,
  buildSinglePlaylistDocument,
  mergeLibraries,
  parseLibraryText,
  parseSinglePlaylistText,
  serializeLibrary,
} from "../sync/codec";
import { buildAiPromptContext } from "../sync/promptContext";
import {
  PLAYLIST_EXAMPLE_JSON,
  PLAYLIST_EXAMPLE_YAML,
  buildPlaylistGuideMarkdown,
} from "../sync/playlistGuide";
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

  it("exports and imports a single playlist in YAML/JSON without touching other playlists", () => {
    const alb1 = {
      id: "yt:OLAK5uy_target1",
      title: "First",
      artist: "Artist One",
      youtubePlaylistId: "OLAK5uy_target1",
      tags: ["ambient"],
      linkStatus: "ok" as const,
      addedAt: "2026-12-01T00:00:00.000Z",
    };
    const alb2 = {
      id: "yt:OLAK5uy_target2",
      title: "Second",
      artist: "Artist Two",
      youtubePlaylistId: "OLAK5uy_target2",
      tags: ["piano"],
      linkStatus: "ok" as const,
      addedAt: "2026-12-01T00:00:00.000Z",
    };
    const otherAlb = {
      id: "yt:OLAK5uy_other1",
      title: "Keep Me",
      artist: "Other Artist",
      youtubePlaylistId: "OLAK5uy_other1",
      tags: ["jazz"],
      linkStatus: "ok" as const,
      addedAt: "2026-12-01T00:00:00.000Z",
    };
    const targetPl = {
      id: "pl_target",
      name: "Winter Midday",
      description: "Cold clarity",
      tags: ["winter"],
      rotationMode: "sequential" as const,
      albumIds: [alb1.id, alb2.id],
      sectionOrder: ["Opening", "Peak"],
      albumSections: {
        [alb1.id]: ["Opening"],
        [alb2.id]: ["Peak"],
      },
      cursorAlbumId: alb1.id,
      createdAt: "2026-12-01T00:00:00.000Z",
      updatedAt: "2026-12-01T00:00:00.000Z",
    };
    const otherPl = {
      id: "pl_other",
      name: "Late Night Jazz",
      description: "Do not touch",
      tags: ["jazz"],
      rotationMode: "shuffle" as const,
      albumIds: [otherAlb.id],
      createdAt: "2026-12-01T00:00:00.000Z",
      updatedAt: "2026-12-01T00:00:00.000Z",
    };

    const exportedDoc = buildSinglePlaylistDocument(targetPl, [
      otherAlb,
      alb1,
      alb2,
    ]);
    expect(exportedDoc.playlists).toHaveLength(1);
    expect(exportedDoc.albums.map((a) => a.id)).toEqual([alb1.id, alb2.id]);

    const yamlText = serializeLibrary(exportedDoc, "yaml");
    expect(yamlText).toContain("Winter Midday");
    expect(yamlText).not.toContain("Late Night Jazz");

    // Reject 0 or >1 playlists
    expect(() =>
      parseSinglePlaylistText("version: 1\nalbums: []\nplaylists: []"),
    ).toThrow(/No playlist found/i);
    expect(() =>
      parseSinglePlaylistText(
        serializeLibrary(
          buildLibraryDocument({
            albums: [alb1, otherAlb],
            playlists: [targetPl, otherPl],
          }),
          "json",
        ),
      ),
    ).toThrow(/Expected a single playlist/i);

    // Replace mode adopts AI reorder, section moves, metadata updates, and removals while keeping other playlists intact
    const aiReply = [
      "```yaml",
      "version: 1",
      "albums:",
      `  - id: "${alb2.id}"`,
      '    title: "Second"',
      '    artist: "Artist Two"',
      '    youtubePlaylistId: "OLAK5uy_target2"',
      '    tags: ["solo-piano"]',
      "    energy: 4",
      '    moods: ["stark"]',
      `  - id: "yt:OLAK5uy_target3"`,
      '    title: "Third"',
      '    artist: "Artist Three"',
      '    youtubePlaylistId: "OLAK5uy_target3"',
      '    tags: ["drone"]',
      "playlists:",
      '  - id: "pl_target_renamed"',
      '    name: "Winter Midday (AI Revised)"',
      '    description: "Tightened progression"',
      '    tags: ["winter", "minimal"]',
      '    rotationMode: "energy-arc"',
      '    sectionOrder: ["Main Arc"]',
      "    albumIds:",
      `      - "${alb2.id}"`,
      '      - "yt:OLAK5uy_target3"',
      "    albumSections:",
      `      "${alb2.id}": ["Main Arc"]`,
      '      "yt:OLAK5uy_target3": ["Main Arc"]',
      "```",
    ].join("\n");

    const parsedAi = parseSinglePlaylistText(aiReply);
    expect(parsedAi.detectedFormat).toBe("yaml");

    const replaced = applySinglePlaylistDocument(
      {
        albums: [alb1, alb2, otherAlb],
        playlists: [targetPl, otherPl],
      },
      parsedAi.document,
      targetPl.id,
      "replace-playlist",
    );

    expect(replaced.summary.albumsAdded).toBe(1);
    expect(replaced.summary.albumsUpdated).toBe(1);
    expect(replaced.playlists).toHaveLength(2);
    expect(replaced.playlists[1]).toEqual(otherPl);
    expect(replaced.updatedPlaylist.id).toBe(targetPl.id);
    expect(replaced.updatedPlaylist.name).toBe("Winter Midday (AI Revised)");
    expect(replaced.updatedPlaylist.rotationMode).toBe("energy-arc");
    expect(replaced.updatedPlaylist.sectionOrder).toEqual(["Main Arc"]);
    expect(replaced.updatedPlaylist.albumIds).toEqual([
      alb2.id,
      "yt:OLAK5uy_target3",
    ]);
    expect(replaced.updatedPlaylist.cursorAlbumId).toBeUndefined();
    const updatedAlb2 = replaced.albums.find((a) => a.id === alb2.id)!;
    expect(updatedAlb2.tags).toEqual(["solo-piano"]);
    expect(updatedAlb2.energy).toBe(4);
    expect(updatedAlb2.moods).toEqual(["stark"]);
    expect(updatedAlb2.linkStatus).toBe("ok");

    // Merge mode keeps existing albumIds & sections while appending incoming ones
    const merged = applySinglePlaylistDocument(
      {
        albums: [alb1, alb2, otherAlb],
        playlists: [targetPl, otherPl],
      },
      parsedAi.document,
      targetPl.id,
      "merge-playlist",
    );
    expect(merged.updatedPlaylist.albumIds).toEqual([
      alb1.id,
      alb2.id,
      "yt:OLAK5uy_target3",
    ]);
    expect(merged.updatedPlaylist.sectionOrder).toEqual([
      "Opening",
      "Peak",
      "Main Arc",
    ]);
    expect(merged.playlists[1]).toEqual(otherPl);
  });

  it("aliases legacy season key dark-academia to autumn on normalize", () => {
    const { document, warnings } = validateAndNormalizeLibrary({
      version: 1,
      albums: [],
      playlists: [
        {
          name: "Legacy Autumn",
          season: "dark-academia",
          albumIds: [],
        },
      ],
    });
    expect(warnings).toEqual([]);
    expect(document.playlists[0].season).toBe("autumn");
  });

  it("merges duplicate playback history IDs by keeping the more complete/longer session", () => {
    const merged = mergeLibraries(
      {
        albums: [],
        playlists: [],
        savedQueries: [],
        history: [
          {
            id: "ev_shared_1",
            albumId: "yt:a1",
            startedAt: "2026-12-20T12:00:00.000Z",
            durationPlayedSeconds: 600,
            completed: false,
          },
          {
            id: "ev_shared_2",
            albumId: "yt:a2",
            startedAt: "2026-12-20T13:00:00.000Z",
            durationPlayedSeconds: 1800,
            completed: true,
          },
        ],
      },
      {
        version: 1,
        updatedAt: "2026-12-20T14:00:00.000Z",
        albums: [],
        playlists: [],
        playbackHistory: [
          {
            id: "ev_shared_1",
            albumId: "yt:a1",
            startedAt: "2026-12-20T12:00:00.000Z",
            durationPlayedSeconds: 2400,
            completed: true,
          },
          {
            id: "ev_shared_2",
            albumId: "yt:a2",
            startedAt: "2026-12-20T13:00:00.000Z",
            durationPlayedSeconds: 300,
            completed: false,
          },
          {
            id: "ev_new",
            albumId: "yt:a3",
            startedAt: "2026-12-20T14:00:00.000Z",
            durationPlayedSeconds: 900,
            completed: false,
          },
        ],
      },
      "merge",
      { includeIncomingHistory: true },
    );

    expect(merged.summary.historyAdded).toBe(1);
    expect(merged.history).toHaveLength(3);
    expect(merged.history.find((h) => h.id === "ev_shared_1")?.completed).toBe(true);
    expect(merged.history.find((h) => h.id === "ev_shared_2")?.completed).toBe(true);
    expect(
      merged.history.find((h) => h.id === "ev_shared_2")?.durationPlayedSeconds,
    ).toBe(1800);
  });

  it("ships schema-valid YAML and JSON guide examples and matches selected format in copied Markdown", () => {
    const parsedYaml = parseLibraryText(PLAYLIST_EXAMPLE_YAML, "yaml");
    expect(parsedYaml.warnings).toEqual([]);
    expect(parsedYaml.document.albums).toHaveLength(2);
    expect(parsedYaml.document.playlists).toHaveLength(1);

    const parsedJson = parseLibraryText(PLAYLIST_EXAMPLE_JSON, "json");
    expect(parsedJson.warnings).toEqual([]);
    expect(parsedJson.document.albums).toHaveLength(2);
    expect(parsedJson.document.playlists).toHaveLength(1);

    const mdYaml = buildPlaylistGuideMarkdown("yaml");
    expect(mdYaml).toContain("```yaml\n");
    expect(mdYaml).not.toContain("```json\n");
    expect(mdYaml).toContain(PLAYLIST_EXAMPLE_YAML);

    const mdJson = buildPlaylistGuideMarkdown("json");
    expect(mdJson).toContain("```json\n");
    expect(mdJson).not.toContain("```yaml\n");
    expect(mdJson).toContain(PLAYLIST_EXAMPLE_JSON);
  });
});
