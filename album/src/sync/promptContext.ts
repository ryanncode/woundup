import { AlbumRecord, GenrePlaylist } from "../types/schema";
import { collectTagFacets } from "../rotation/filter";

export function buildAiPromptContext(
  albums: AlbumRecord[],
  playlists: GenrePlaylist[],
): string {
  const tagFacets = collectTagFacets(albums, playlists);
  const tagLine =
    tagFacets.length > 0
      ? tagFacets
          .slice(0, 50)
          .map((f) => `${f.tag} (${f.count})`)
          .join(", ")
      : "(none yet — propose concise lowercase-kebab-case vibe/genre tags)";

  const playlistLines =
    playlists.length > 0
      ? playlists
          .map((pl) => {
            const tags = pl.tags.length > 0 ? ` [${pl.tags.join(", ")}]` : "";
            const desc = pl.description ? ` — ${pl.description}` : "";
            return `- **${pl.name}** (${pl.albumIds.length} albums)${tags}${desc} (id: \`${pl.id}\`)`;
          })
          .join("\n")
      : "- (no playlists yet — create 1+ genre/vibe playlists)";

  const recentAlbums = [...albums]
    .sort((a, b) => Date.parse(b.addedAt) - Date.parse(a.addedAt))
    .slice(0, 20);

  const albumLines =
    recentAlbums.length > 0
      ? recentAlbums
          .map(
            (a) =>
              `- ${a.artist} — ${a.title}${a.year ? ` (${a.year})` : ""} [${a.tags.join(", ")}]`,
          )
          .join("\n")
      : "- (library currently empty)";

  return `# Wound Up Album Rotation — Curatorial Context

Use my existing playlists, vibe descriptions, and tag taxonomy below when recommending albums.
Return recommendations as valid YAML (or JSON) matching the schema at the bottom so I can paste or sync directly into Wound Up.

## Active Genre / Vibe Playlists
${playlistLines}

## Active Tag Vocabulary
${tagLine}

## Recent Albums Already in Library (Avoid Duplicates)
${albumLines}

## Expected Import Schema (YAML)
Include as much encyclopedic and curatorial progression metadata per album as you can verify or confidently infer (especially \`energy\`, \`valence\`, \`pace\`, \`vocalStyle\`, \`label\`, \`origin\`, \`producers\`, \`influences\`, \`moods\`, \`textures\`, \`themes\`, and per-playlist \`albumRoles\` / \`albumAxes\`) so the scheduler can build energy arcs and sonic/lineage progressions:
\`\`\`yaml
version: 1
albums:
  - title: "Album Title"
    artist: "Artist Name"
    year: 2024
    youtubePlaylistId: "OLAK5uy_..." # Official YouTube Music album playlist ID (preferred)
    # youtubeVideoId: "..."         # Optional fallback if full album is a single video
    energy: 3                       # 1 (ambient) to 5 (driving/climactic)
    valence: 2                      # 1 (bleak/dark) to 5 (bright/uplifting)
    pace: "mid"                     # slow | mid | driving
    vocalStyle: "vocal"             # instrumental | sparse | vocal
    label: "Record Label"
    origin: "City or Scene"
    producers:
      - "Producer Name"
    influences:
      - "Related or Influence Artist"
    moods:
      - brooding
      - wistful
    textures:
      - room-mic
      - pedal-steel
    themes:
      - late-night-road
    tags:
      - dub-techno
      - late-night
    notes: "Optional listening notes or vibe description"
playlists:
  - name: "Existing or New Vibe Playlist"
    description: "Mood, energy arc, and listening context"
    tags:
      - dub-techno
    rotationMode: "sonic-drift" # sequential | shuffle | dusty-first | least-played | weighted-ab | energy-arc | energy-ramp | sonic-drift | chronological
    albumIds:
      - "yt:OLAK5uy_..." # Canonical ID: "yt:<youtubePlaylistId>" or "ytv:<youtubeVideoId>"
    albumRoles:
      "yt:OLAK5uy_...": "anchor" # opener | anchor | bridge | peak | contrast | closer
    albumAxes:
      "yt:OLAK5uy_...":
        - "Pillar Artist A"
\`\`\`
`;
}

export function buildMissingUrlsPrompt(
  unlinkedAlbums: AlbumRecord[],
  playlistName?: string,
): string {
  const header = playlistName
    ? `Missing YouTube album playlist URLs (\`OLAK5uy_...\`) for "${playlistName}":`
    : "Missing YouTube album playlist URLs (`OLAK5uy_...`):";

  const list = unlinkedAlbums
    .map(
      (a, idx) =>
        `${idx + 1}. ${a.artist} — ${a.title}${a.year ? ` (${a.year})` : ""} (id: \`${a.id}\`)`,
    )
    .join("\n");

  return `${header}

Find the official YouTube Music album playlist ID (\`OLAK5uy_...\`) or full-album YouTube URL for each record below and return YAML matching this structure:

${list}

\`\`\`yaml
version: 1
albums:
  - title: "Album Title"
    artist: "Artist Name"
    youtubePlaylistId: "OLAK5uy_..."
\`\`\`
`;
}
