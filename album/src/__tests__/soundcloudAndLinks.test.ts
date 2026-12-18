import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_ALBUM_SETTINGS,
  buildSoundCloudAlbumId,
  isAlbumPlayable,
  isSoundCloudSetUrl,
  normalizeExternalLinks,
  sanitizeCoverUrl,
  sanitizeSoundCloudUrl,
  validateAndNormalizeLibrary,
  type AlbumRecord,
  type GenrePlaylist,
} from "../types/schema";
import {
  buildSoundCloudEmbedUrl,
  parseSoundCloudInput,
} from "../soundcloud/widgetApi";
import { fetchSoundCloudMetadata } from "../soundcloud/metadata";
import {
  applySinglePlaylistDocument,
  buildSinglePlaylistDocument,
} from "../sync/codec";

const dbMocks = vi.hoisted(() => ({
  putAlbum: vi.fn(async () => {}),
  putPlaylist: vi.fn(async () => {}),
  putPlaybackEvent: vi.fn(async () => {}),
  deleteAlbumRecords: vi.fn(async () => {}),
}));

vi.mock("../db/indexedDb", async () => {
  const actual = await vi.importActual<typeof import("../db/indexedDb")>(
    "../db/indexedDb",
  );
  return {
    ...actual,
    putAlbum: dbMocks.putAlbum,
    putPlaylist: dbMocks.putPlaylist,
    putPlaybackEvent: dbMocks.putPlaybackEvent,
    deleteAlbumRecords: dbMocks.deleteAlbumRecords,
  };
});

import { useAlbumStore } from "../store/useAlbumStore";

describe("SoundCloud URL sanitization and Widget helpers", () => {
  it("normalizes valid track and set URLs and strips tracking params", () => {
    expect(
      sanitizeSoundCloudUrl(
        "http://m.soundcloud.com/burial-official/sets/untrue?utm_source=test&si=abc",
      ),
    ).toBe("https://soundcloud.com/burial-official/sets/untrue");

    expect(
      sanitizeSoundCloudUrl(
        "https://www.soundcloud.com/artist-name/track-name?secret_token=s-AbC123&utm_medium=share",
      ),
    ).toBe(
      "https://soundcloud.com/artist-name/track-name?secret_token=s-AbC123",
    );

    expect(
      sanitizeSoundCloudUrl("soundcloud.com/artist/track?secret_token=bad!"),
    ).toBe("https://soundcloud.com/artist/track");
  });

  it("rejects reserved paths, user pages, credentials, and non-SoundCloud hosts", () => {
    expect(sanitizeSoundCloudUrl("https://soundcloud.com/artist-only")).toBeUndefined();
    expect(sanitizeSoundCloudUrl("https://soundcloud.com/discover/sets/top")).toBeUndefined();
    expect(sanitizeSoundCloudUrl("https://soundcloud.com/artist/sets")).toBeUndefined();
    expect(sanitizeSoundCloudUrl("javascript:alert(1)")).toBeUndefined();
    expect(sanitizeSoundCloudUrl("https://user:pass@soundcloud.com/a/b")).toBeUndefined();
    expect(sanitizeSoundCloudUrl("https://evil.example/a/b")).toBeUndefined();
    expect(sanitizeSoundCloudUrl("https://soundcloud.com/a\nb")).toBeUndefined();
  });

  it("distinguishes sets from tracks and builds deterministic IDs and embed URLs", () => {
    const setUrl = "https://soundcloud.com/artist/sets/ambient-lp";
    const trackUrl = "https://soundcloud.com/artist/single-mix";

    expect(isSoundCloudSetUrl(setUrl)).toBe(true);
    expect(isSoundCloudSetUrl(trackUrl)).toBe(false);

    expect(buildSoundCloudAlbumId(setUrl)).toBe("sc:artist--sets--ambient-lp");
    expect(parseSoundCloudInput(setUrl)).toEqual({
      soundcloudUrl: setUrl,
      sourceUrl: setUrl,
      canonicalId: "sc:artist--sets--ambient-lp",
      isSet: true,
    });

    const embedUrl = buildSoundCloudEmbedUrl(setUrl, { autoPlay: true });
    expect(embedUrl).toContain("https://w.soundcloud.com/player/?");
    const parsed = new URL(embedUrl);
    expect(parsed.searchParams.get("url")).toBe(setUrl);
    expect(parsed.searchParams.get("auto_play")).toBe("true");
    expect(parsed.searchParams.get("hide_related")).toBe("true");
    expect(buildSoundCloudEmbedUrl("https://evil.example/x/y")).toBe("");
  });

  it("marks SoundCloud-only albums playable unless linkStatus is unlinked", () => {
    expect(
      isAlbumPlayable({
        soundcloudUrl: "https://soundcloud.com/artist/sets/lp",
        linkStatus: "unverified",
      }),
    ).toBe(true);
    expect(
      isAlbumPlayable({
        soundcloudUrl: "https://soundcloud.com/artist/sets/lp",
        linkStatus: "unlinked",
      }),
    ).toBe(false);
    expect(isAlbumPlayable({ linkStatus: "unlinked" })).toBe(false);
  });
});

describe("External platform links and schema normalization", () => {
  it("keeps safe http(s) alternate platform links and strips unsafe entries", () => {
    expect(
      normalizeExternalLinks({
        spotify: "https://open.spotify.com/album/123",
        appleMusic: "javascript:alert(1)",
        bandcamp: "https://artist.bandcamp.com/album/record",
        soundcloud: "http://www.soundcloud.com/artist/sets/record?utm_source=x",
      }),
    ).toEqual({
      spotify: "https://open.spotify.com/album/123",
      bandcamp: "https://artist.bandcamp.com/album/record",
      soundcloud: "https://soundcloud.com/artist/sets/record",
    });

    expect(
      normalizeExternalLinks({
        spotify: "data:text/html,xss",
        appleMusic: "   ",
      }),
    ).toBeUndefined();
  });

  it("allows SoundCloud artwork hosts and preserves SoundCloud metadata on normalize", () => {
    expect(
      sanitizeCoverUrl("https://i1.sndcdn.com/artworks-abc123-t500x500.jpg"),
    ).toBe("https://i1.sndcdn.com/artworks-abc123-t500x500.jpg");

    const { document, warnings } = validateAndNormalizeLibrary({
      version: 1,
      albums: [
        {
          title: "Cloud LP",
          artist: "Producer",
          soundcloudUrl: "http://m.soundcloud.com/producer/sets/cloud-lp?si=1",
          coverUrl: "https://i1.sndcdn.com/artworks-abc123-t500x500.jpg",
          externalLinks: {
            spotify: "https://open.spotify.com/album/cloud",
            appleMusic: "javascript:alert(1)",
            bandcamp: "https://producer.bandcamp.com/album/cloud-lp",
          },
        },
        {
          title: "Bad Cloud",
          artist: "Tester",
          soundcloudUrl: "https://soundcloud.com/only-user",
        },
      ],
      playlists: [],
    });

    expect(document.albums[0].id).toBe("sc:producer--sets--cloud-lp");
    expect(document.albums[0].soundcloudUrl).toBe(
      "https://soundcloud.com/producer/sets/cloud-lp",
    );
    expect(document.albums[0].sourceUrl).toBe(
      "https://soundcloud.com/producer/sets/cloud-lp",
    );
    expect(document.albums[0].coverUrl).toBe(
      "https://i1.sndcdn.com/artworks-abc123-t500x500.jpg",
    );
    expect(document.albums[0].externalLinks).toEqual({
      spotify: "https://open.spotify.com/album/cloud",
      bandcamp: "https://producer.bandcamp.com/album/cloud-lp",
    });
    expect(document.albums[0].linkStatus).toBe("unverified");

    expect(document.albums[1].soundcloudUrl).toBeUndefined();
    expect(document.albums[1].linkStatus).toBe("unlinked");
    expect(warnings.join(" ")).toContain("Ignored invalid soundcloudUrl");
  });

  it("round-trips soundcloudUrl and externalLinks through single-playlist export/import", () => {
    const scAlbum: AlbumRecord = {
      id: "sc:artist--sets--tape",
      title: "Tape",
      artist: "Artist",
      soundcloudUrl: "https://soundcloud.com/artist/sets/tape",
      sourceUrl: "https://soundcloud.com/artist/sets/tape",
      externalLinks: {
        spotify: "https://open.spotify.com/album/tape",
        bandcamp: "https://artist.bandcamp.com/album/tape",
      },
      tags: ["ambient"],
      linkStatus: "unverified",
      addedAt: "2026-12-18T00:00:00.000Z",
    };
    const pl: GenrePlaylist = {
      id: "pl_sc",
      name: "Cloud Picks",
      description: "SoundCloud set",
      tags: ["ambient"],
      rotationMode: "sequential",
      albumIds: [scAlbum.id],
      createdAt: "2026-12-18T00:00:00.000Z",
      updatedAt: "2026-12-18T00:00:00.000Z",
    };

    const exported = buildSinglePlaylistDocument(pl, [scAlbum]);
    const applied = applySinglePlaylistDocument(
      { albums: [], playlists: [pl] },
      exported,
      pl.id,
      "replace-playlist",
    );

    expect(applied.albums).toHaveLength(1);
    expect(applied.albums[0].soundcloudUrl).toBe(scAlbum.soundcloudUrl);
    expect(applied.albums[0].externalLinks).toEqual(scAlbum.externalLinks);
  });
});

describe("useAlbumStore SoundCloud & externalLinks actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAlbumStore.setState({
      hydrated: true,
      albums: [],
      playlists: [],
      history: [],
      savedQueries: [],
      settings: { ...DEFAULT_ALBUM_SETTINGS },
      rotationQueue: [],
      currentAlbumId: null,
      isPlaying: false,
      syncNotice: null,
    });
  });

  it("upserts SoundCloud albums with externalLinks and clears externalLinks when passed undefined", async () => {
    const saved = await useAlbumStore.getState().upsertAlbum({
      title: "Midnight Mix",
      artist: "Selector",
      soundcloudUrl: "https://soundcloud.com/selector/midnight-mix?utm_source=x",
      externalLinks: {
        spotify: "https://open.spotify.com/album/abc",
        appleMusic: "https://music.apple.com/album/abc",
      },
      tags: ["dub"],
    });

    expect(saved.id).toBe("sc:selector--midnight-mix");
    expect(saved.soundcloudUrl).toBe(
      "https://soundcloud.com/selector/midnight-mix",
    );
    expect(saved.sourceUrl).toBe(
      "https://soundcloud.com/selector/midnight-mix",
    );
    expect(saved.externalLinks).toEqual({
      spotify: "https://open.spotify.com/album/abc",
      appleMusic: "https://music.apple.com/album/abc",
    });
    expect(saved.linkStatus).toBe("unverified");

    const cleared = await useAlbumStore.getState().upsertAlbum({
      id: saved.id,
      title: "Midnight Mix",
      artist: "Selector",
      soundcloudUrl: saved.soundcloudUrl,
      externalLinks: undefined,
      tags: ["dub"],
    });
    expect(cleared.externalLinks).toBeUndefined();
  });

  it("links a pending album to SoundCloud while preserving externalLinks and remapping playlists", async () => {
    const pending: AlbumRecord = {
      id: "pending:artist--demo-tape",
      title: "Demo Tape",
      artist: "Artist",
      externalLinks: {
        bandcamp: "https://artist.bandcamp.com/album/demo-tape",
      },
      tags: ["indie"],
      linkStatus: "unlinked",
      addedAt: "2026-12-18T00:00:00.000Z",
    };
    const pl: GenrePlaylist = {
      id: "pl_1",
      name: "Picks",
      description: "",
      tags: [],
      rotationMode: "sequential",
      albumIds: [pending.id],
      createdAt: "2026-12-18T00:00:00.000Z",
      updatedAt: "2026-12-18T00:00:00.000Z",
    };

    useAlbumStore.setState({
      albums: [pending],
      playlists: [pl],
      rotationQueue: [pending.id],
      currentAlbumId: pending.id,
    });

    const res = await useAlbumStore
      .getState()
      .linkAlbumToYouTubeUrl(
        pending.id,
        "https://soundcloud.com/artist/sets/demo-tape",
      );

    expect(res).toEqual({
      ok: true,
      targetAlbumId: "sc:artist--sets--demo-tape",
    });

    const state = useAlbumStore.getState();
    expect(state.albums[0].id).toBe("sc:artist--sets--demo-tape");
    expect(state.albums[0].soundcloudUrl).toBe(
      "https://soundcloud.com/artist/sets/demo-tape",
    );
    expect(state.albums[0].youtubePlaylistId).toBeUndefined();
    expect(state.albums[0].youtubeVideoId).toBeUndefined();
    expect(state.albums[0].externalLinks).toEqual({
      bandcamp: "https://artist.bandcamp.com/album/demo-tape",
    });
    expect(state.playlists[0].albumIds).toEqual(["sc:artist--sets--demo-tape"]);
    expect(state.currentAlbumId).toBe("sc:artist--sets--demo-tape");
    expect(state.syncNotice).toContain("SoundCloud");
  });
});

describe("SoundCloud oEmbed metadata lookup", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("extracts title, artist, and trusted SoundCloud artwork from oEmbed", async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        title: "Ambient LP by Some Artist",
        author_name: "Some Artist",
        thumbnail_url: "https://i1.sndcdn.com/artworks-xyz-t500x500.jpg",
      }),
    }));
    vi.stubGlobal("fetch", fetchMock);

    const parsed = parseSoundCloudInput(
      "https://soundcloud.com/some-artist/sets/ambient-lp",
    )!;
    const meta = await fetchSoundCloudMetadata(parsed);

    expect(fetchMock).toHaveBeenCalledWith(
      "https://soundcloud.com/oembed?format=json&url=https%3A%2F%2Fsoundcloud.com%2Fsome-artist%2Fsets%2Fambient-lp",
    );
    expect(meta).toEqual({
      title: "Ambient LP",
      artist: "Some Artist",
      coverUrl: "https://i1.sndcdn.com/artworks-xyz-t500x500.jpg",
      source: "oembed",
    });
  });

  it("drops untrusted artwork URLs and falls back cleanly on lookup errors", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        json: async () => ({
          title: "Track Name",
          author_name: "Creator",
          thumbnail_url: "https://evil.example/tracker.png",
        }),
      })),
    );
    const parsed = parseSoundCloudInput("https://soundcloud.com/creator/track")!;
    const meta = await fetchSoundCloudMetadata(parsed);
    expect(meta.coverUrl).toBeUndefined();
    expect(meta.title).toBe("Track Name");

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: false, status: 404 })),
    );
    const failed = await fetchSoundCloudMetadata(parsed);
    expect(failed.source).toBe("none");
    expect(failed.warning).toMatch(/manually/i);
  });
});
