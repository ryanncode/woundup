import { describe, expect, it } from "vitest";
import {
  buildSkippedTrackMatcher,
  findNextPlayableYouTubeIndex,
  findPrevPlayableYouTubeIndex,
  normalizeSkippedTrackUrls,
  parseSkippedTrackBulkInput,
  parseSkippedTrackInput,
} from "../rotation/skipTracks";
import {
  buildLibraryDocument,
  parseLibraryText,
  serializeLibrary,
} from "../sync/codec";

describe("parseSkippedTrackInput", () => {
  it("canonicalizes YouTube track URLs across domains and strips playlist params", () => {
    const variants = [
      "https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PL1234567890&index=4&t=15s",
      "https://music.youtube.com/watch?v=dQw4w9WgXcQ&si=abcdef",
      "https://youtu.be/dQw4w9WgXcQ?si=xyz",
      "https://www.youtube.com/shorts/dQw4w9WgXcQ",
      "dQw4w9WgXcQ",
      "[Inserted Ad](https://youtu.be/dQw4w9WgXcQ)",
    ];

    for (const input of variants) {
      const res = parseSkippedTrackInput(input);
      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.entry.provider).toBe("youtube");
        expect(res.entry.videoId).toBe("dQw4w9WgXcQ");
        expect(res.entry.canonicalUrl).toBe(
          "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
        );
      }
    }
  });

  it("rejects YouTube playlist-only URLs and SoundCloud set URLs", () => {
    const ytPlaylist = parseSkippedTrackInput(
      "https://www.youtube.com/playlist?list=OLAK5uy_lI803fQndcUvj0u0MGTuACIVpA7L4OTAU",
    );
    expect(ytPlaylist.ok).toBe(false);

    const scSet = parseSkippedTrackInput(
      "https://soundcloud.com/artist/sets/full-album",
    );
    expect(scSet.ok).toBe(false);
  });

  it("canonicalizes and matches SoundCloud track URLs regardless of set query params or casing", () => {
    const parsed = parseSkippedTrackInput(
      "https://m.soundcloud.com/PromoUser/Ad-Spot?in=someone/sets/unofficial-album",
    );
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.entry.provider).toBe("soundcloud");
    expect(parsed.entry.canonicalUrl).toBe(
      "https://soundcloud.com/PromoUser/Ad-Spot",
    );

    const matcher = buildSkippedTrackMatcher([parsed.entry.canonicalUrl]);
    expect(
      matcher.matchesSoundCloudUrl("https://soundcloud.com/promouser/ad-spot/"),
    ).toBe(true);
    expect(
      matcher.matchesSoundCloudUrl("https://soundcloud.com/promouser/real-song"),
    ).toBe(false);
  });
});

describe("parseSkippedTrackBulkInput & playlist skipping", () => {
  it("parses multi-line paste, deduplicates against existing, and isolates invalid lines", () => {
    const existing = ["https://www.youtube.com/watch?v=AAAAAAAAAAA"];
    const bulk = [
      "# Ads to block",
      "https://youtu.be/AAAAAAAAAAA",
      "https://www.youtube.com/watch?v=BBBBBBBBBBB&list=PLabc1234567",
      "https://www.youtube.com/watch?v=BBBBBBBBBBB",
      "https://soundcloud.com/spammer/promo-ad",
      "https://www.youtube.com/playlist?list=PLabc1234567",
      "not-a-url",
    ].join("\n");

    const res = parseSkippedTrackBulkInput(bulk, existing);
    expect(res.added.map((e) => e.canonicalUrl)).toEqual([
      "https://www.youtube.com/watch?v=BBBBBBBBBBB",
      "https://soundcloud.com/spammer/promo-ad",
    ]);
    expect(res.duplicates).toEqual([
      "https://www.youtube.com/watch?v=AAAAAAAAAAA",
      "https://www.youtube.com/watch?v=BBBBBBBBBBB",
    ]);
    expect(res.invalid).toHaveLength(2);
    expect(res.nextUrls).toEqual([
      "https://www.youtube.com/watch?v=AAAAAAAAAAA",
      "https://www.youtube.com/watch?v=BBBBBBBBBBB",
      "https://soundcloud.com/spammer/promo-ad",
    ]);
  });

  it("jumps past single, consecutive, leading, and trailing skipped tracks in YouTube playlists", () => {
    const matcher = buildSkippedTrackMatcher([
      "https://youtu.be/AD000000001",
      "https://youtu.be/AD000000002",
      "https://youtu.be/AD000000003",
    ]);

    const playlist = [
      "AD000000001", // 0: leading ad
      "TRACK000001", // 1
      "AD000000002", // 2: consecutive ads
      "AD000000003", // 3
      "TRACK000002", // 4
      "AD000000001", // 5: trailing ad
    ];

    expect(findNextPlayableYouTubeIndex(playlist, 0, matcher)).toBe(1);
    expect(findNextPlayableYouTubeIndex(playlist, 2, matcher)).toBe(4);
    expect(findNextPlayableYouTubeIndex(playlist, 5, matcher)).toBe("end");
    expect(findPrevPlayableYouTubeIndex(playlist, 3, matcher)).toBe(1);
    expect(findPrevPlayableYouTubeIndex(playlist, 0, matcher)).toBe("start");
  });

  it("normalizes and round-trips skippedTrackUrls in YAML backups", () => {
    const doc = buildLibraryDocument({
      albums: [],
      playlists: [],
      skippedTrackUrls: [
        "https://youtu.be/AD000000001?si=123",
        "https://www.youtube.com/watch?v=AD000000001",
        "https://soundcloud.com/spam/ad-track",
      ],
    });
    expect(doc.skippedTrackUrls).toEqual([
      "https://www.youtube.com/watch?v=AD000000001",
      "https://soundcloud.com/spam/ad-track",
    ]);

    const yaml = serializeLibrary(doc, "yaml");
    const parsed = parseLibraryText(yaml, "yaml");
    expect(parsed.document.skippedTrackUrls).toEqual(doc.skippedTrackUrls);
    expect(normalizeSkippedTrackUrls(["bad", "AD000000001"])).toEqual([
      "https://www.youtube.com/watch?v=AD000000001",
    ]);
  });
});
