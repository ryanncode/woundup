#!/usr/bin/env node
/**
 * Wound Up Here — Local Sync Helper (Option 1 for Firefox / Safari / Chrome + Syncthing / IDE)
 *
 * Zero-dependency loopback HTTP server that lets https://woundup.org/album (or localhost dev)
 * read and atomically write a real local YAML/JSON library file on disk with ETag conflict checks.
 *
 * Usage:
 *   node tools/local-sync-helper.mjs --file ~/Sync/woundup-albums.yaml
 *
 * Optional flags / env vars:
 *   --file <path>    (or WOUNDUP_SYNC_FILE)   Target .yaml / .yml / .json file path (required)
 *   --port <number>  (or WOUNDUP_SYNC_PORT)   Loopback port (default: 47821)
 *   --token <secret> (or WOUNDUP_SYNC_TOKEN)  Bearer token (default: auto-generated & saved in ~/.config/woundup-sync-token)
 *   --origin <url>   (or WOUNDUP_SYNC_ORIGIN) Additional allowed CORS origin
 */

import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

const DEFAULT_PORT = 47821;
const MAX_BODY_BYTES = 10 * 1024 * 1024; // 10 MB
const ALLOWED_ORIGINS = new Set([
  "https://woundup.org",
  "https://www.woundup.org",
  "http://localhost:3000",
  "http://127.0.0.1:3000",
]);

function expandHome(rawPath) {
  if (!rawPath) return "";
  if (rawPath === "~") return os.homedir();
  if (rawPath.startsWith("~/")) {
    return path.join(os.homedir(), rawPath.slice(2));
  }
  return rawPath;
}

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === "--help" || token === "-h") {
      args.help = true;
    } else if (token.startsWith("--")) {
      const key = token.slice(2);
      const next = argv[i + 1];
      if (next && !next.startsWith("--")) {
        args[key] = next;
        i += 1;
      } else {
        args[key] = true;
      }
    }
  }
  return args;
}

function loadOrCreateToken(explicitToken) {
  if (explicitToken && String(explicitToken).trim().length >= 8) {
    return String(explicitToken).trim();
  }
  const configDir = path.join(os.homedir(), ".config");
  const tokenPath = path.join(configDir, "woundup-sync-token");
  try {
    if (fs.existsSync(tokenPath)) {
      const existing = fs.readFileSync(tokenPath, "utf8").trim();
      if (existing.length >= 16) return existing;
    }
  } catch {
    // fall through to generate a new token
  }
  const generated = crypto.randomBytes(24).toString("hex");
  try {
    fs.mkdirSync(configDir, { recursive: true });
    fs.writeFileSync(tokenPath, `${generated}\n`, { mode: 0o600 });
  } catch {
    // non-fatal if ~/.config is read-only
  }
  return generated;
}

function computeEtag(content) {
  return crypto.createHash("sha256").update(content, "utf8").digest("hex").slice(0, 24);
}

function inferFormat(filePath) {
  return filePath.toLowerCase().endsWith(".json") ? "json" : "yaml";
}

function safeTokenEqual(a, b) {
  const bufA = Buffer.from(String(a || ""), "utf8");
  const bufB = Buffer.from(String(b || ""), "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function readDiskSnapshot(filePath) {
  const fileName = path.basename(filePath);
  const format = inferFormat(filePath);
  if (!fs.existsSync(filePath)) {
    return {
      exists: false,
      text: "",
      etag: null,
      mtimeMs: null,
      fileName,
      format,
    };
  }
  const text = fs.readFileSync(filePath, "utf8");
  const stat = fs.statSync(filePath);
  return {
    exists: true,
    text,
    etag: computeEtag(text),
    mtimeMs: Math.round(stat.mtimeMs),
    fileName,
    format,
  };
}

function writeDiskAtomic(filePath, text) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = path.join(
    dir,
    `.${path.basename(filePath)}.${process.pid}.${Date.now()}.tmp`,
  );
  fs.writeFileSync(tmpPath, text, "utf8");
  fs.renameSync(tmpPath, filePath);
  const stat = fs.statSync(filePath);
  return {
    etag: computeEtag(text),
    mtimeMs: Math.round(stat.mtimeMs),
    fileName: path.basename(filePath),
    format: inferFormat(filePath),
  };
}

function readRequestBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on("data", (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error("Payload too large (max 10 MB)."));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function printUsage() {
  console.log(`Wound Up Here — Local Sync Helper

Usage:
  node tools/local-sync-helper.mjs --file ~/Sync/woundup-albums.yaml

Options:
  --file <path>    Target .yaml, .yml, or .json file (or env WOUNDUP_SYNC_FILE)
  --port <number>  Loopback port (default: ${DEFAULT_PORT}, or env WOUNDUP_SYNC_PORT)
  --token <secret> Bearer auth token (default: saved in ~/.config/woundup-sync-token)
  --origin <url>   Extra allowed CORS origin (e.g. http://localhost:3001)
`);
}

const args = parseArgs(process.argv.slice(2));
if (args.help) {
  printUsage();
  process.exit(0);
}

const rawFile = args.file || process.env.WOUNDUP_SYNC_FILE;
if (!rawFile || typeof rawFile !== "string") {
  console.error("Error: --file <path> (or WOUNDUP_SYNC_FILE) is required.\n");
  printUsage();
  process.exit(1);
}

const targetFile = path.resolve(expandHome(rawFile));
const port = Number(args.port || process.env.WOUNDUP_SYNC_PORT || DEFAULT_PORT);
if (!Number.isInteger(port) || port < 1024 || port > 65535) {
  console.error(`Error: invalid port "${port}". Must be between 1024 and 65535.`);
  process.exit(1);
}

const extraOrigin = args.origin || process.env.WOUNDUP_SYNC_ORIGIN;
if (extraOrigin && typeof extraOrigin === "string") {
  ALLOWED_ORIGINS.add(extraOrigin.trim().replace(/\/+$/, ""));
}

const authToken = loadOrCreateToken(args.token || process.env.WOUNDUP_SYNC_TOKEN);

function setCorsHeaders(req, res) {
  const origin = req.headers.origin;
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
  }
  res.setHeader("Access-Control-Allow-Methods", "GET, PUT, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
  res.setHeader("Access-Control-Max-Age", "600");
  if (req.headers["access-control-request-private-network"] === "true") {
    res.setHeader("Access-Control-Allow-Private-Network", "true");
  }
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(body);
}

const server = http.createServer(async (req, res) => {
  setCorsHeaders(req, res);

  if (req.method === "OPTIONS") {
    res.writeHead(204);
    res.end();
    return;
  }

  const origin = req.headers.origin;
  if (origin && !ALLOWED_ORIGINS.has(origin)) {
    sendJson(res, 403, { error: `Origin "${origin}" is not allowed.` });
    return;
  }

  const authHeader = req.headers.authorization || "";
  const presentedToken = authHeader.startsWith("Bearer ")
    ? authHeader.slice(7).trim()
    : "";
  if (!safeTokenEqual(presentedToken, authToken)) {
    sendJson(res, 401, { error: "Invalid or missing sync token." });
    return;
  }

  const pathname = new URL(req.url || "/", `http://127.0.0.1:${port}`).pathname;

  try {
    if (req.method === "GET" && pathname === "/health") {
      const snap = readDiskSnapshot(targetFile);
      sendJson(res, 200, {
        ok: true,
        exists: snap.exists,
        etag: snap.etag,
        mtimeMs: snap.mtimeMs,
        fileName: snap.fileName,
        format: snap.format,
      });
      return;
    }

    if (req.method === "GET" && pathname === "/library") {
      const snap = readDiskSnapshot(targetFile);
      sendJson(res, 200, snap);
      return;
    }

    if (req.method === "PUT" && pathname === "/library") {
      const rawBody = await readRequestBody(req, MAX_BODY_BYTES);
      let parsed;
      try {
        parsed = JSON.parse(rawBody);
      } catch {
        sendJson(res, 400, { error: "Request body must be valid JSON." });
        return;
      }

      if (!parsed || typeof parsed.text !== "string") {
        sendJson(res, 400, { error: 'Request JSON must include string field "text".' });
        return;
      }

      const current = readDiskSnapshot(targetFile);
      const expectedEtag =
        typeof parsed.expectedEtag === "string" ? parsed.expectedEtag : null;
      const force = Boolean(parsed.force);

      if (
        !force &&
        current.exists &&
        expectedEtag &&
        current.etag &&
        current.etag !== expectedEtag
      ) {
        sendJson(res, 409, {
          error: "Disk file changed externally since last sync.",
          conflict: true,
          etag: current.etag,
          mtimeMs: current.mtimeMs,
          fileName: current.fileName,
          format: current.format,
        });
        return;
      }

      const written = writeDiskAtomic(targetFile, parsed.text);
      sendJson(res, 200, {
        ok: true,
        ...written,
      });
      return;
    }

    sendJson(res, 404, { error: "Not found." });
  } catch (err) {
    sendJson(res, 500, {
      error: err instanceof Error ? err.message : String(err),
    });
  }
});

server.listen(port, "127.0.0.1", () => {
  console.log("");
  console.log("Wound Up Here — Local Sync Helper running (loopback only)");
  console.log(`  URL:   http://127.0.0.1:${port}`);
  console.log(`  File:  ${targetFile}`);
  console.log(`  Token: ${authToken}`);
  console.log("");
  console.log("Paste the URL and Token into Wound Up -> Sync & Settings -> Local Helper Sync.");
  console.log("Press Ctrl+C to stop.");
});
