export type GuideExampleFormat = "yaml" | "json";

export const PLAYLIST_EXAMPLE_YAML = `version: 1
albums:
  - id: "yt:OLAK5uy_example12345"
    title: "Discovery"
    artist: "Daft Punk"
    year: 2001
    kind: "album"
    youtubePlaylistId: "OLAK5uy_example12345"
    sourceUrl: "https://music.youtube.com/playlist?list=OLAK5uy_example12345"
    externalLinks:
      spotify: "https://open.spotify.com/album/2noRn2Aes5aoNVsU6iWThc"
      appleMusic: "https://music.apple.com/album/697194953"
      bandcamp: "https://example.bandcamp.com/album/discovery"
      soundcloud: "https://soundcloud.com/daftpunk/sets/discovery"
    tags: ["french-house", "nu-disco"]
    notes: "Crisp sample-house classic with an uplifting late-night pulse."
    energy: 4
    valence: 5
    pace: "driving"
    vocalStyle: "sparse"
    label: "Virgin"
    origin: "Paris, France"
    producers: ["Thomas Bangalter", "Guy-Manuel de Homem-Christo"]
    influences: ["Chic", "Giorgio Moroder"]
    moods: ["euphoric", "nostalgic"]
    textures: ["filtered-samples", "vocoder"]
    themes: ["nightlife", "escape"]
    trackCount: 14
    durationSeconds: 3654
    linkStatus: "unverified"
  - id: "pending:artist-two--nocturne-mix"
    title: "Nocturne Mix"
    artist: "Artist Two"
    year: 2018
    kind: "mix"
    tags: ["ambient", "downtempo"]
    notes: "Leave URL fields out and use pending: + unlinked if no verified URL is known."
    energy: 2
    valence: 3
    pace: "slow"
    vocalStyle: "instrumental"
    linkStatus: "unlinked"
playlists:
  - id: "pl-late-night-drift"
    name: "Late-Night Drift"
    description: "Warm nocturnal records moving from upbeat openers into deep focus."
    tags: ["electronic", "night"]
    rotationMode: "sonic-drift"
    timeSlot: "twilight"
    season: "autumn"
    sectionOrder: ["Warm-Up", "Deep Focus"]
    albumIds:
      - "yt:OLAK5uy_example12345"
      - "pending:artist-two--nocturne-mix"
    albumSections:
      "yt:OLAK5uy_example12345": ["Warm-Up"]
      "pending:artist-two--nocturne-mix": ["Deep Focus"]
    albumTiers:
      "yt:OLAK5uy_example12345": "heavy"
      "pending:artist-two--nocturne-mix": "deep"
    albumRoles:
      "yt:OLAK5uy_example12345": "opener"
      "pending:artist-two--nocturne-mix": "closer"
    albumAxes:
      "yt:OLAK5uy_example12345": ["filtered-house"]
    referenceLinks:
      - label: "Scene Notes"
        url: "https://example.com/notes"`;

export const PLAYLIST_EXAMPLE_JSON = `{
  "version": 1,
  "albums": [
    {
      "id": "yt:OLAK5uy_example12345",
      "title": "Discovery",
      "artist": "Daft Punk",
      "year": 2001,
      "kind": "album",
      "youtubePlaylistId": "OLAK5uy_example12345",
      "sourceUrl": "https://music.youtube.com/playlist?list=OLAK5uy_example12345",
      "externalLinks": {
        "spotify": "https://open.spotify.com/album/2noRn2Aes5aoNVsU6iWThc",
        "appleMusic": "https://music.apple.com/album/697194953",
        "bandcamp": "https://example.bandcamp.com/album/discovery",
        "soundcloud": "https://soundcloud.com/daftpunk/sets/discovery"
      },
      "tags": ["french-house", "nu-disco"],
      "notes": "Crisp sample-house classic with an uplifting late-night pulse.",
      "energy": 4,
      "valence": 5,
      "pace": "driving",
      "vocalStyle": "sparse",
      "label": "Virgin",
      "origin": "Paris, France",
      "producers": ["Thomas Bangalter", "Guy-Manuel de Homem-Christo"],
      "influences": ["Chic", "Giorgio Moroder"],
      "moods": ["euphoric", "nostalgic"],
      "textures": ["filtered-samples", "vocoder"],
      "themes": ["nightlife", "escape"],
      "trackCount": 14,
      "durationSeconds": 3654,
      "linkStatus": "unverified"
    },
    {
      "id": "pending:artist-two--nocturne-mix",
      "title": "Nocturne Mix",
      "artist": "Artist Two",
      "year": 2018,
      "kind": "mix",
      "tags": ["ambient", "downtempo"],
      "notes": "Leave URL fields out and use pending: + unlinked if no verified URL is known.",
      "energy": 2,
      "valence": 3,
      "pace": "slow",
      "vocalStyle": "instrumental",
      "linkStatus": "unlinked"
    }
  ],
  "playlists": [
    {
      "id": "pl-late-night-drift",
      "name": "Late-Night Drift",
      "description": "Warm nocturnal records moving from upbeat openers into deep focus.",
      "tags": ["electronic", "night"],
      "rotationMode": "sonic-drift",
      "timeSlot": "twilight",
      "season": "autumn",
      "sectionOrder": ["Warm-Up", "Deep Focus"],
      "albumIds": [
        "yt:OLAK5uy_example12345",
        "pending:artist-two--nocturne-mix"
      ],
      "albumSections": {
        "yt:OLAK5uy_example12345": ["Warm-Up"],
        "pending:artist-two--nocturne-mix": ["Deep Focus"]
      },
      "albumTiers": {
        "yt:OLAK5uy_example12345": "heavy",
        "pending:artist-two--nocturne-mix": "deep"
      },
      "albumRoles": {
        "yt:OLAK5uy_example12345": "opener",
        "pending:artist-two--nocturne-mix": "closer"
      },
      "albumAxes": {
        "yt:OLAK5uy_example12345": ["filtered-house"]
      },
      "referenceLinks": [
        { "label": "Scene Notes", "url": "https://example.com/notes" }
      ]
    }
  ]
}`;

export const PLAYLIST_SCHEMA_QUICK_REF_MARKDOWN = `## Playlist Import Format & Schema Reference

- **IDs & Sources:** Use \`yt:<youtubePlaylistId>\` (with \`youtubePlaylistId\`), \`ytv:<youtubeVideoId>\` (with \`youtubeVideoId\`), \`sc:<slug>\` (with \`soundcloudUrl\`), or \`pending:<artist--title>\` + \`linkStatus: "unlinked"\` when no verified URL is known. Never invent unverified YouTube IDs.
- **Album Enums:** \`kind\`: \`album\` | \`mix\` | \`track\` · \`energy\`/\`valence\`: \`1\`–\`5\` · \`pace\`: \`slow\` | \`mid\` | \`driving\` · \`vocalStyle\`: \`instrumental\` | \`sparse\` | \`vocal\` · \`linkStatus\`: \`ok\` | \`unverified\` | \`error\` | \`unlinked\`
- **Playlist Enums:** \`rotationMode\`: \`sequential\` | \`shuffle\` | \`dusty-first\` | \`least-played\` | \`weighted-ab\` | \`energy-arc\` | \`energy-ramp\` | \`sonic-drift\` | \`chronological\` · \`timeSlot\`: \`daybreak\` | \`midday\` | \`sundown\` | \`twilight\` · \`season\`: \`clean-slate\` | \`thaw\` | \`open-road\` | \`haze\` | \`autumn\` | \`hearth\`
- **Per-Album Maps:** \`albumTiers\`: \`heavy\` | \`medium\` | \`deep\` · \`albumRoles\`: \`opener\` | \`anchor\` | \`bridge\` | \`peak\` | \`contrast\` | \`closer\` · Omit an album from \`albumSections\` to place it in **Back Catalogue**.`;

export const PLAYLIST_GUIDE_CORE_MARKDOWN = `# Playlist Building Guide

## Sweet-Spot Size & Subsections

Assuming roughly **45 min per album** (60 min per mix), aim for a pool large enough for interesting orderings without burying albums you want to revisit.

| Playlist Size | Albums | Subsections | Cycle (~2/day) | Best For |
| --- | --- | --- | --- | --- |
| Focused Crate | 12–20 | 2–3 (5–8 ea) | ~1–2 weeks | Tight mood/scene pools where repeats are welcome. |
| Core Rotation | 25–50 | 4–6 (5–12 ea) | ~2–4 weeks | Best balance for arcs, drift, Weighted A/B, and 3h–9h sessions. |
| Deep Archive | 60–100 | 6–8 (8–15 ea) | ~1–2 months | Broad genres; play by subsection or Filter Part to stay focused. |

Past ~100 albums, split into separate mood, tempo, or sub-genre playlists so played records actually come back around. Keep subsections distinct by listening function (e.g., *Opener / Warm-Up*, *Daily Anthems*, *Storytelling*, *Late-Night Drift*), and leave **Back Catalogue** at the end for overflow or unsorted finds.

## Rotation Modes & Session Length

### Ordered / Arc Modes
- **Energy Arc / Ramp:** uses \`energy\` (1–5), \`valence\` (1–5), and roles (\`opener\`, \`peak\`, \`closer\`). Mix low, mid, and high energy records.
- **Sonic Drift:** chains shared \`textures\`, \`moods\`, \`pace\`, \`label\`, \`origin\`, \`producers\`, and \`influences\`.
- **Chronological:** follows release \`year\` (spans eras evenly inside capped sessions).
- **Sequential:** honors your exact drag order with no artist reordering.

### Discovery / Radio Modes
- **Shuffle:** weights away from recent plays and remembers completed albums per playlist across reloads (reset via \`Cycle X/Y\`).
- **Longest Unplayed / Least Played:** surfaces neglected records first; incomplete skips under 5 min don't trigger cooldown.
- **Weighted A/B:** interleaves tiers — roughly **20% Heavy** (anchors), **55% Medium**, and **25% Deep** cuts.

**Session Time (1.5h–18h / Full):** shapes only the current listening block (~4 albums at 3h, ~8 at 6h, ~16 at 12h). Short blocks (<= 3h) transition across energy/eras faster, alert you at the top when finished, and auto-switch to shuffle over the rest of the view.

## Other Playlist Settings

- **Time Slot & Season:** Optional context labels for sidebar filtering and the *Right Now* preset. Leave unset for anytime playlists.
- **Tags & Description:** Add concise lowercase tags for fast cross-playlist filtering. Notes render as full-width Markdown beneath the title.
- **Artist Variety:** All non-Sequential queues automatically separate back-to-back albums by the same artist; mixing artists across subsections helps most.
- **Single-Playlist YAML / JSON:** Inside *Edit Playlist*, use the \`YAML / JSON\` tab to export or import just that playlist when batch-enriching metadata with an AI or IDE.
- **Incremental Metadata:** You don't need every field on day one. Start with playable URLs, \`year\`, \`energy\`, and tier/role; fill \`label\`, \`origin\`, \`producers\`, \`influences\`, and \`moods\` over time.`;

export function buildPlaylistGuideMarkdown(format: GuideExampleFormat): string {
  const example =
    format === "json" ? PLAYLIST_EXAMPLE_JSON : PLAYLIST_EXAMPLE_YAML;
  const label = format.toUpperCase();
  return `${PLAYLIST_GUIDE_CORE_MARKDOWN}

${PLAYLIST_SCHEMA_QUICK_REF_MARKDOWN}

### Complete Example (${label})

\`\`\`${format}
${example}
\`\`\`
`;
}
