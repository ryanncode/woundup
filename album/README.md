# Wound Up — Album Rotation (`woundup.org/album`)

Local-first Progressive Web App for curating YouTube album playlists, explicit album ordering, tag exploration, Rediscover surfacing, and local playback history.

## Folder Structure

- `src/types/schema.ts`: Canonical `AlbumRecord`, `GenrePlaylist`, `SavedTagQuery`, `PlaybackEvent`, and `LibraryDocument` types + validation.
- `src/db/indexedDb.ts`: Client-side IndexedDB persistence (`woundup-album-db`).
- `src/sync/`: JSON/YAML serialization preserving unknown keys, File System Access API disk linking, Local Helper (`127.0.0.1`) & Private GitHub Repo sync (`remoteSync.ts`), Help modal YAML/JSON templates (`playlistGuide.ts`), and "Copy AI Context" prompt export.
- `src/youtube/`: YouTube/YT Music URL parser (`OLAK5uy_`, `PL`, `v=`, `youtu.be`), keyless oEmbed metadata helper, and YouTube IFrame Player API loader.
- `src/rotation/`: Tag filter engine (`AND`/`OR`/`NOT`), playback stats / Rediscover calculation, and playlist queue scheduler (`sequential`, `shuffle`, `dusty-first`, `least-played`).
- `src/store/useAlbumStore.ts`: Zustand store orchestrating local state, rotation, playback history, and disk sync.
- `src/components/`: Dark slate/teal PWA UI shell mounted inside the shared site frame at `web/src/app/album/`.

## Library YAML / JSON Schema (`version: 1`)

```yaml
version: 1
updatedAt: "2026-12-12T00:00:00.000Z"
albums:
  - id: "yt:OLAK5uy_..."
    title: "Album Title"
    artist: "Artist Name"
    year: 2024
    youtubePlaylistId: "OLAK5uy_..."
    sourceUrl: "https://music.youtube.com/playlist?list=OLAK5uy_..."
    tags:
      - dub-techno
      - late-night
    notes: "Optional listening notes"
playlists:
  - id: "pl_night"
    name: "Late Night Dub"
    description: "Deep nocturnal headphone albums"
    tags:
      - dub-techno
      - late-night
    rotationMode: "dusty-first"
    albumIds:
      - "yt:OLAK5uy_..."
```

## Development & Verification

All commands run from `web/` (using `@album/*` alias configured in `web/tsconfig.json` and `web/vitest.config.mts`):

```bash
cd web
npm test        # Unit tests for schema, codec, URL parser, filters, and rotation
npm run lint    # ESLint checks
npm run build   # Static export build into web/out/ (includes /album/index.html)
```
