import { afterEach, describe, expect, it, vi } from "vitest";
import {
  checkGitHubModified,
  checkLocalHelperModified,
  decodeBase64ToUtf8,
  encodeUtf8ToBase64,
  fetchGitHubLibrary,
  fetchLocalHelperLibrary,
  pushGitHubLibrary,
  pushLocalHelperLibrary,
  validateGitHubSyncInput,
  validateLocalHelperUrl,
} from "../sync/remoteSync";

describe("remoteSync validation & encoding", () => {
  it("restricts local helper URLs strictly to loopback hosts", () => {
    expect(validateLocalHelperUrl("127.0.0.1:47821/")).toBe(
      "http://127.0.0.1:47821",
    );
    expect(validateLocalHelperUrl("http://localhost:47821/library")).toBe(
      "http://localhost:47821",
    );
    expect(() => validateLocalHelperUrl("https://evil.example.com")).toThrow(
      /127\.0\.0\.1 or localhost/i,
    );
    expect(() =>
      validateLocalHelperUrl("http://user:pass@127.0.0.1:47821"),
    ).toThrow(/credentials/i);
  });

  it("validates and normalizes GitHub repo sync settings", () => {
    const clean = validateGitHubSyncInput({
      owner: "  demo-user ",
      repo: "my-library.git",
      branch: "",
      path: "/music/woundup-albums.yaml/",
      token: "github_pat_1234567890abcdef",
    });
    expect(clean).toEqual({
      owner: "demo-user",
      repo: "my-library",
      branch: "main",
      path: "music/woundup-albums.yaml",
      token: "github_pat_1234567890abcdef",
    });

    expect(() =>
      validateGitHubSyncInput({
        owner: "demo",
        repo: "lib",
        path: "../secret.yaml",
        token: "github_pat_1234567890abcdef",
      }),
    ).toThrow(/path/i);

    expect(() =>
      validateGitHubSyncInput({
        owner: "demo",
        repo: "lib",
        path: "notes.txt",
        token: "github_pat_1234567890abcdef",
      }),
    ).toThrow(/\.yaml/i);
  });

  it("round-trips UTF-8 strings with accents and unicode via Base64", () => {
    const sample =
      "artist: RÜFÜS DU SOL\ntitle: Kitsuné Maison — 東京 🎧\nversion: 1\n";
    const b64 = encodeUtf8ToBase64(sample);
    expect(decodeBase64ToUtf8(b64)).toBe(sample);
  });
});

describe("remoteSync HTTP adapters", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("reads, detects conflicts on write, and checks ETag changes on Local Helper", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            exists: true,
            text: "version: 1\nalbums: []\nplaylists: []\n",
            etag: "etag-1",
            mtimeMs: 1700000000000,
            fileName: "woundup-albums.yaml",
            format: "yaml",
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            conflict: true,
            etag: "etag-2",
            mtimeMs: 1700000005000,
          }),
          { status: 409 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ ok: true, exists: true, etag: "etag-2" }),
          { status: 200 },
        ),
      );

    const cfg = { url: "http://127.0.0.1:47821", token: "secret-token-123" };
    const read = await fetchLocalHelperLibrary(cfg);
    expect(read.exists).toBe(true);
    expect(read.etag).toBe("etag-1");
    expect(read.format).toBe("yaml");

    const write = await pushLocalHelperLibrary(cfg, "version: 1\n", {
      expectedEtag: "etag-1",
    });
    expect(write.conflict).toBe(true);

    const mod = await checkLocalHelperModified(cfg, "etag-1");
    expect(mod.modified).toBe(true);
    expect(mod.currentEtag).toBe("etag-2");
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("handles GitHub 404 (new file), 200 base64 read, SHA push, and 409 conflict", async () => {
    const yaml = "version: 1\nalbums: []\nplaylists: []\n";
    const cfg = {
      owner: "octo",
      repo: "library",
      branch: "main",
      path: "woundup-albums.yaml",
      token: "github_pat_1234567890abcdef",
    };

    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response("{}", { status: 404 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            type: "file",
            encoding: "base64",
            content: encodeUtf8ToBase64(yaml),
            sha: "sha-abc",
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ content: { sha: "sha-def", path: cfg.path } }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(new Response("{}", { status: 409 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            type: "file",
            encoding: "base64",
            content: encodeUtf8ToBase64(yaml),
            sha: "sha-xyz",
          }),
          { status: 200 },
        ),
      );

    const missing = await fetchGitHubLibrary(cfg);
    expect(missing.exists).toBe(false);
    expect(missing.sha).toBeNull();

    const loaded = await fetchGitHubLibrary(cfg);
    expect(loaded.exists).toBe(true);
    expect(loaded.text).toBe(yaml);
    expect(loaded.sha).toBe("sha-abc");

    const pushed = await pushGitHubLibrary(cfg, yaml, {
      expectedSha: "sha-abc",
    });
    expect(pushed.conflict).toBe(false);
    if (!pushed.conflict) {
      expect(pushed.sha).toBe("sha-def");
    }

    const conflicted = await pushGitHubLibrary(cfg, yaml, {
      expectedSha: "sha-old",
    });
    expect(conflicted.conflict).toBe(true);

    const mod = await checkGitHubModified(cfg, "sha-def");
    expect(mod.modified).toBe(true);
    expect(mod.currentSha).toBe("sha-xyz");
  });
});
