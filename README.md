# Wound Up Here

A static Next.js site (`woundup.org`) paired with a local-first YouTube Album Rotation PWA at `/album` (`album/`), alongside an optional FastAPI + vector search backend skeleton (`discovery-engine/`).

## Project Structure

- `web/`: Next.js (App Router, Tailwind CSS v4) frontend exported statically to `web/out/` (`output: "export"`). Hosts the main platform pages, links to Vici (`dj.woundup.org`), and mounts the Album Rotation app at `/album`.
- `album/`: Self-contained local-first PWA module for YouTube & SoundCloud album playlists, explicit ordering, rotation scheduling, markdown ingestion, and playback tracking. See [album/README.md](album/README.md) for schema and module details.
- `tools/`: Optional local utilities, including `tools/local-sync-helper.mjs` (zero-dependency loopback sync daemon for Firefox / Safari / Syncthing).
- `discovery-engine/`: Optional FastAPI backend skeleton for future GenAI embeddings (`main.py`).
- `docker-compose.yml`: Optional local PostgreSQL and Typesense services for `discovery-engine/`.

## Album Rotation PWA (`/album`)

Runs entirely in the browser with **no server database or YouTube API key required**:

- **Local-First Persistence & Cross-Browser Sync:** Stores albums, playlists, filters, settings, skipped tracks, and playback history in browser IndexedDB (`woundup-album-db`), with three live `.yaml` / `.json` sync options in **Sync & Settings**:
  1. **Local Helper Sync (`127.0.0.1`)** for Firefox, Safari, Chrome, Syncthing, and IDE workflows (`tools/local-sync-helper.mjs`).
  2. **Private GitHub Repo Sync** (fine-grained PAT, no helper app) for desktop and mobile Firefox/Safari/Chrome.
  3. **Direct Browser Disk Sync** via the Chromium File System Access API.
  Personal `.playlist.md` and `woundup-albums.{yaml,yml,json}` files are `.gitignore`d by default.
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

### 2. Cross-Browser Library Sync (Firefox, Safari, Mobile & Syncthing)

Firefox and Safari do not implement Chromium's File System Access API (and you should **never** point Syncthing directly at Firefox's raw IndexedDB SQLite folder). Open **Data, Sync & Settings → Sync** in `/album` to use either option below:

#### Option 1: Local Helper Sync (`127.0.0.1`) — Desktop Firefox / Safari / Chrome + Syncthing / IDE

Run the zero-dependency loopback Node daemon pointed at any `.yaml`, `.yml`, or `.json` file (for example inside a Syncthing folder or local repo):

```bash
node tools/local-sync-helper.mjs --file ~/Sync/woundup-albums.yaml
```

Optional flags (or env vars):
- `--port 47821` (`WOUNDUP_SYNC_PORT`): loopback port (`127.0.0.1` only; never exposed on LAN).
- `--token <secret>` (`WOUNDUP_SYNC_TOKEN`): bearer token. If omitted, a random token is generated once and saved to `~/.config/woundup-sync-token` (`chmod 600`) so restarts keep the same token.
- `--origin <url>` (`WOUNDUP_SYNC_ORIGIN`): extra allowed CORS origin (`https://woundup.org` and `http://localhost:3000` are allowed by default).

Then in `/album`:
1. Open **Data, Sync & Settings → Sync → Option 1 · Local Helper Sync**.
2. Paste the **URL** (`http://127.0.0.1:47821`) and **Sync Token** printed by the terminal.
3. Click **Connect Local Helper**.

Writes are atomic (temp file + rename) so Syncthing never reads a partial file, and SHA-256 `ETag` checks pause saving if Syncthing or your IDE edited the file externally so newer edits aren't overwritten.

#### Option 2: Private GitHub Repo Sync — Desktop & Mobile Firefox / Safari / Chrome (No Helper App)

Works on **both desktop and mobile** with nothing running locally:

1. Create an empty **private** GitHub repository (e.g., `your-username/woundup-library`) with a `main` branch.
2. In GitHub → **Settings → Developer settings → Personal access tokens → Fine-grained tokens**, generate a token scoped **only** to that single repository with **Repository permissions → Contents: Read and write**.
3. Open `/album` → **Data, Sync & Settings → Sync → Option 2 · Private GitHub Repo Sync**.
4. Enter your **Owner**, **Repo**, **Branch** (`main`), **File Path** (`woundup-albums.yaml`), and **Fine-Grained PAT**, then click **Connect GitHub Repo**.

Your token is stored only in your browser's local IndexedDB and is never written into exported YAML/JSON files. GitHub's file SHA conflict check prevents one device from silently overwriting newer edits from another device (pull first if a remote change is detected).

### 3. Deploying via Netlify Drop

Because the frontend exports as pure static assets (with HTTP security headers in `web/public/_headers` and the `/album` service worker in `web/public/album/sw.js`):

```bash
npm --prefix ./web run build
```

Drag and drop the generated **`web/out/`** directory onto Netlify Drop.

### 4. Discovery Engine (Optional Backend Skeleton)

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
