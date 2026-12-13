# Wound Up Here

A static Next.js site (`woundup.org`) paired with a local-first YouTube Album Rotation PWA at `/album` (`album/`), alongside an optional FastAPI + vector search backend skeleton (`discovery-engine/`).

## Project Structure

- `web/`: Next.js (App Router, Tailwind CSS v4) frontend exported statically to `web/out/` (`output: "export"`). Hosts the main platform pages, links to Vici (`dj.woundup.org`), and mounts the Album Rotation app at `/album`.
- `album/`: Self-contained local-first PWA module for YouTube album playlists, explicit ordering, rotation scheduling, markdown ingestion, and playback tracking. See [album/README.md](album/README.md) for schema and module details.
- `discovery-engine/`: Optional FastAPI backend skeleton for future GenAI embeddings (`main.py`).
- `docker-compose.yml`: Optional local PostgreSQL and Typesense services for `discovery-engine/`.

## Album Rotation PWA (`/album`)

Runs entirely in the browser with **no server database or YouTube API key required**:

- **Local-First Persistence & Sync:** Stores albums, playlists, filters, settings, and playback history in browser IndexedDB (`woundup-album-db`), with optional Chromium File System Access `.yaml` / `.json` disk sync and JSON/YAML import/export. Personal `.playlist.md` and `woundup-albums.{yaml,yml,json}` files are `.gitignore`d by default.
- **Top Playback Stage & Rotation:** Prominent `16:9` YouTube IFrame embed player above the playlist with an expandable Theater view, collapsible/resizable left sidebar, queue drawer, and Sequential, Shuffle, Longest Unplayed, Least Played, and Weighted A/B rotation modes.
- **Playlists, Filtering & Cleanup:** Includes `Playlists`, `All Albums` with boolean tag filtering, `Rediscover` (unplayed/older albums), `Playback History`, `.playlist.md` file/folder import with one-click YouTube/YT Music search links, optional removal of unshared albums when deleting a playlist, and a `Clean Library` action for unplaylisted albums.
- **Client-Side Abuse Protections:** Sanitizes imported URLs/cover art hosts and bounds auto-skip error retries and instant-end loops.

## Prerequisites

- [Node.js](https://nodejs.org/) & npm (required for `web/` and `album/`)
- [Python 3.x](https://www.python.org/) & [Docker](https://www.docker.com/) (only needed if running the optional `discovery-engine/`)

## Getting Started

### 1. Web App & `/album` PWA (Static Frontend)

From the repository root or `web/`:

```bash
cd web
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) (or [http://localhost:3000/album](http://localhost:3000/album)).

Useful scripts inside `web/`:

```bash
npm test      # Run Vitest unit tests (album/src/__tests__)
npm run lint  # Run ESLint
npm run build # Build static export into web/out/
```

### 2. Deploying via Netlify Drop

Because the frontend exports as pure static assets (with HTTP security headers in `web/public/_headers` and the `/album` service worker in `web/public/album/sw.js`):

```bash
npm --prefix ./web run build
```

Drag and drop the generated **`web/out/`** directory onto Netlify Drop.

### 3. Discovery Engine (Optional Backend Skeleton)

Only needed if working on the separate Python backend:

```bash
cp .env.example .env
cp discovery-engine/.env.example discovery-engine/.env
```

Set `POSTGRES_PASSWORD` and `TYPESENSE_API_KEY` in `.env`, and `GEMINI_API_KEY` / `TYPESENSE_API_KEY` in `discovery-engine/.env`, then start services:

```bash
docker-compose up -d
cd discovery-engine
python -m venv venv
source venv/bin/activate
pip install fastapi "uvicorn[standard]" python-dotenv google-genai
fastapi dev main.py
```

## License

Licensed under the GNU Affero General Public License v3.0 — see [LICENSE](LICENSE).
