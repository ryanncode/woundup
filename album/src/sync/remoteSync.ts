import type { LibraryFormat } from "./codec";
import { inferFormatFromFileName } from "./fileAccess";

export const DEFAULT_LOCAL_HELPER_URL = "http://127.0.0.1:47821";
export const DEFAULT_GITHUB_BRANCH = "main";
export const DEFAULT_GITHUB_PATH = "woundup-albums.yaml";

export interface LocalHelperSyncMeta {
  enabled: boolean;
  url: string;
  token: string;
  autoSync: boolean;
  fileName?: string;
  lastSyncedAt?: string;
  lastEtag?: string;
  lastMtimeMs?: number;
}

export interface GitHubSyncMeta {
  enabled: boolean;
  owner: string;
  repo: string;
  branch: string;
  path: string;
  token: string;
  autoSync: boolean;
  lastSyncedAt?: string;
  lastSha?: string;
}

export interface RemoteSyncConfig {
  localHelper?: LocalHelperSyncMeta;
  github?: GitHubSyncMeta;
}

export interface LocalHelperReadResult {
  exists: boolean;
  text: string;
  etag: string | null;
  mtimeMs: number | null;
  fileName: string;
  format: LibraryFormat;
}

export type LocalHelperWriteResult =
  | {
      conflict: false;
      etag: string;
      mtimeMs: number;
      fileName: string;
      format: LibraryFormat;
    }
  | {
      conflict: true;
      etag: string | null;
      mtimeMs: number | null;
    };

export interface GitHubReadResult {
  exists: boolean;
  text: string;
  sha: string | null;
  path: string;
  format: LibraryFormat;
}

export type GitHubWriteResult =
  | {
      conflict: false;
      sha: string;
      path: string;
      format: LibraryFormat;
    }
  | {
      conflict: true;
    };

const GITHUB_NAME_RE = /^[A-Za-z0-9._-]{1,100}$/;
const GITHUB_BRANCH_RE = /^[A-Za-z0-9._/-]{1,120}$/;

/** Strictly allows only loopback http(s)://127.0.0.1 or localhost URLs so the token is never sent remotely. */
export function validateLocalHelperUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    throw new Error("Local helper URL is required.");
  }
  const withScheme = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : `http://${trimmed}`;
  let parsed: URL;
  try {
    parsed = new URL(withScheme);
  } catch {
    throw new Error("Invalid local helper URL.");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Local helper URL must use http:// or https://.");
  }
  const host = parsed.hostname.toLowerCase();
  if (host !== "127.0.0.1" && host !== "localhost" && host !== "[::1]") {
    throw new Error(
      "Local helper URL must point to 127.0.0.1 or localhost for security.",
    );
  }
  if (parsed.username || parsed.password) {
    throw new Error("Local helper URL must not contain embedded credentials.");
  }
  return `${parsed.protocol}//${parsed.host}`;
}

export function validateGitHubSyncInput(input: {
  owner: string;
  repo: string;
  branch?: string;
  path?: string;
  token: string;
}): {
  owner: string;
  repo: string;
  branch: string;
  path: string;
  token: string;
} {
  const owner = input.owner.trim();
  const repo = input.repo.trim().replace(/\.git$/i, "");
  const branch = (input.branch ?? "").trim() || DEFAULT_GITHUB_BRANCH;
  const rawPath = (input.path ?? "").trim() || DEFAULT_GITHUB_PATH;
  const path = rawPath.replace(/^\/+/, "").replace(/\/+$/, "");
  const token = input.token.trim();

  if (!GITHUB_NAME_RE.test(owner)) {
    throw new Error("Enter a valid GitHub username or organization.");
  }
  if (!GITHUB_NAME_RE.test(repo)) {
    throw new Error("Enter a valid GitHub repository name.");
  }
  if (
    !GITHUB_BRANCH_RE.test(branch) ||
    branch.includes("..") ||
    branch.startsWith("/") ||
    branch.endsWith("/")
  ) {
    throw new Error("Enter a valid Git branch name (e.g. main).");
  }
  if (
    !path ||
    path.includes("..") ||
    !/\.(ya?ml|json)$/i.test(path)
  ) {
    throw new Error(
      "File path must end in .yaml, .yml, or .json (e.g. woundup-albums.yaml).",
    );
  }
  if (token.length < 10) {
    throw new Error("Enter a valid GitHub Personal Access Token.");
  }

  return { owner, repo, branch, path, token };
}

export function encodeUtf8ToBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

export function decodeBase64ToUtf8(base64: string): string {
  const cleaned = base64.replace(/\s+/g, "");
  const binary = atob(cleaned);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

function encodeGitHubPath(filePath: string): string {
  return filePath
    .split("/")
    .filter(Boolean)
    .map((segment) => encodeURIComponent(segment))
    .join("/");
}

async function parseErrorMessage(
  res: Response,
  fallback: string,
): Promise<string> {
  try {
    const data = (await res.json()) as { error?: string; message?: string };
    if (typeof data.error === "string" && data.error.trim()) return data.error;
    if (typeof data.message === "string" && data.message.trim()) {
      return data.message;
    }
  } catch {
    // ignore non-JSON body
  }
  return `${fallback} (HTTP ${res.status})`;
}

// ---------- Option 1: Local Sync Helper (127.0.0.1) ----------

export async function fetchLocalHelperLibrary(
  config: Pick<LocalHelperSyncMeta, "url" | "token">,
): Promise<LocalHelperReadResult> {
  const baseUrl = validateLocalHelperUrl(config.url);
  const token = config.token.trim();
  if (!token) throw new Error("Local helper token is required.");

  let res: Response;
  try {
    res = await fetch(`${baseUrl}/library`, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${token}`,
      },
      cache: "no-store",
    });
  } catch {
    throw new Error(
      `Could not reach local helper at ${baseUrl}. Make sure tools/local-sync-helper.mjs is running.`,
    );
  }

  if (!res.ok) {
    throw new Error(
      await parseErrorMessage(res, "Failed to read library from local helper"),
    );
  }

  const data = (await res.json()) as Partial<LocalHelperReadResult>;
  const fileName =
    typeof data.fileName === "string" && data.fileName.trim()
      ? data.fileName
      : "woundup-albums.yaml";
  return {
    exists: Boolean(data.exists),
    text: typeof data.text === "string" ? data.text : "",
    etag: typeof data.etag === "string" ? data.etag : null,
    mtimeMs: typeof data.mtimeMs === "number" ? data.mtimeMs : null,
    fileName,
    format:
      data.format === "json" || data.format === "yaml"
        ? data.format
        : inferFormatFromFileName(fileName),
  };
}

export async function pushLocalHelperLibrary(
  config: Pick<LocalHelperSyncMeta, "url" | "token">,
  text: string,
  options?: { expectedEtag?: string | null; force?: boolean },
): Promise<LocalHelperWriteResult> {
  const baseUrl = validateLocalHelperUrl(config.url);
  const token = config.token.trim();
  if (!token) throw new Error("Local helper token is required.");

  let res: Response;
  try {
    res = await fetch(`${baseUrl}/library`, {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        text,
        ...(options?.expectedEtag ? { expectedEtag: options.expectedEtag } : {}),
        ...(options?.force ? { force: true } : {}),
      }),
    });
  } catch {
    throw new Error(
      `Could not reach local helper at ${baseUrl}. Make sure tools/local-sync-helper.mjs is running.`,
    );
  }

  if (res.status === 409) {
    const data = (await res.json().catch(() => ({}))) as {
      etag?: string;
      mtimeMs?: number;
    };
    return {
      conflict: true,
      etag: typeof data.etag === "string" ? data.etag : null,
      mtimeMs: typeof data.mtimeMs === "number" ? data.mtimeMs : null,
    };
  }

  if (!res.ok) {
    throw new Error(
      await parseErrorMessage(res, "Failed to save library to local helper"),
    );
  }

  const data = (await res.json()) as {
    etag?: string;
    mtimeMs?: number;
    fileName?: string;
    format?: LibraryFormat;
  };
  const fileName = data.fileName || "woundup-albums.yaml";
  return {
    conflict: false,
    etag: data.etag ?? "",
    mtimeMs: typeof data.mtimeMs === "number" ? data.mtimeMs : Date.now(),
    fileName,
    format:
      data.format === "json" || data.format === "yaml"
        ? data.format
        : inferFormatFromFileName(fileName),
  };
}

export async function checkLocalHelperModified(
  config: Pick<LocalHelperSyncMeta, "url" | "token">,
  lastKnownEtag?: string,
): Promise<{ modified: boolean; currentEtag: string | null }> {
  const baseUrl = validateLocalHelperUrl(config.url);
  const token = config.token.trim();
  if (!token) return { modified: false, currentEtag: null };

  const res = await fetch(`${baseUrl}/health`, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${token}`,
    },
    cache: "no-store",
  });
  if (!res.ok) {
    return { modified: false, currentEtag: null };
  }
  const data = (await res.json()) as { etag?: string | null; exists?: boolean };
  const currentEtag = typeof data.etag === "string" ? data.etag : null;
  if (!lastKnownEtag || !currentEtag) {
    return { modified: false, currentEtag };
  }
  return {
    modified: currentEtag !== lastKnownEtag,
    currentEtag,
  };
}

// ---------- Option 2: Private GitHub Repo Sync (Contents API) ----------

function buildGitHubContentsUrl(
  config: Pick<GitHubSyncMeta, "owner" | "repo" | "path" | "branch">,
  includeRefQuery: boolean,
): string {
  const encodedPath = encodeGitHubPath(config.path);
  const base = `https://api.github.com/repos/${encodeURIComponent(config.owner)}/${encodeURIComponent(config.repo)}/contents/${encodedPath}`;
  return includeRefQuery
    ? `${base}?ref=${encodeURIComponent(config.branch)}`
    : base;
}

function githubHeaders(token: string): Record<string, string> {
  return {
    Authorization: `Bearer ${token}`,
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
  };
}

export async function fetchGitHubLibrary(
  rawConfig: Pick<GitHubSyncMeta, "owner" | "repo" | "branch" | "path" | "token">,
): Promise<GitHubReadResult> {
  const config = validateGitHubSyncInput(rawConfig);
  const url = buildGitHubContentsUrl(config, true);

  let res: Response;
  try {
    res = await fetch(url, {
      method: "GET",
      headers: githubHeaders(config.token),
      cache: "no-store",
    });
  } catch {
    throw new Error("Network error contacting api.github.com.");
  }

  if (res.status === 404) {
    return {
      exists: false,
      text: "",
      sha: null,
      path: config.path,
      format: inferFormatFromFileName(config.path),
    };
  }

  if (res.status === 401 || res.status === 403) {
    throw new Error(
      "GitHub rejected the token. Confirm it is a valid fine-grained PAT with Contents: Read and write access on this repository.",
    );
  }

  if (!res.ok) {
    throw new Error(
      await parseErrorMessage(res, "Failed to read file from GitHub"),
    );
  }

  const data = (await res.json()) as {
    type?: string;
    content?: string;
    encoding?: string;
    sha?: string;
    download_url?: string;
  };

  if (data.type && data.type !== "file") {
    throw new Error(`GitHub path "${config.path}" is not a file.`);
  }

  let text = "";
  if (typeof data.content === "string" && data.encoding === "base64") {
    text = decodeBase64ToUtf8(data.content);
  } else if (typeof data.content === "string") {
    text = data.content;
  }

  return {
    exists: true,
    text,
    sha: typeof data.sha === "string" ? data.sha : null,
    path: config.path,
    format: inferFormatFromFileName(config.path),
  };
}

export async function pushGitHubLibrary(
  rawConfig: Pick<GitHubSyncMeta, "owner" | "repo" | "branch" | "path" | "token">,
  text: string,
  options?: { expectedSha?: string | null; message?: string },
): Promise<GitHubWriteResult> {
  const config = validateGitHubSyncInput(rawConfig);
  const url = buildGitHubContentsUrl(config, false);

  const payload: Record<string, string> = {
    message:
      options?.message ??
      `chore(woundup): sync album library (${new Date().toISOString().slice(0, 16)}Z)`,
    content: encodeUtf8ToBase64(text),
    branch: config.branch,
  };
  if (options?.expectedSha) {
    payload.sha = options.expectedSha;
  }

  let res: Response;
  try {
    res = await fetch(url, {
      method: "PUT",
      headers: {
        ...githubHeaders(config.token),
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });
  } catch {
    throw new Error("Network error contacting api.github.com.");
  }

  if (res.status === 409 || res.status === 422) {
    // 409 = SHA mismatch (remote file changed externally); 422 when file now exists without sha
    return { conflict: true };
  }

  if (res.status === 401 || res.status === 403) {
    throw new Error(
      "GitHub denied write access. Ensure your fine-grained PAT has Contents: Read and write permission for this repo.",
    );
  }

  if (!res.ok) {
    throw new Error(
      await parseErrorMessage(res, "Failed to save file to GitHub"),
    );
  }

  const data = (await res.json()) as {
    content?: { sha?: string; path?: string };
  };
  return {
    conflict: false,
    sha: data.content?.sha ?? "",
    path: data.content?.path ?? config.path,
    format: inferFormatFromFileName(config.path),
  };
}

export async function checkGitHubModified(
  rawConfig: Pick<GitHubSyncMeta, "owner" | "repo" | "branch" | "path" | "token">,
  lastKnownSha?: string,
): Promise<{ modified: boolean; currentSha: string | null }> {
  if (!lastKnownSha) return { modified: false, currentSha: null };
  const result = await fetchGitHubLibrary(rawConfig);
  if (!result.exists || !result.sha) {
    return { modified: false, currentSha: result.sha };
  }
  return {
    modified: result.sha !== lastKnownSha,
    currentSha: result.sha,
  };
}
