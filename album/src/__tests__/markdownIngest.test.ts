import { describe, expect, it } from "vitest";
import {
  parseMarkdownPlaylist,
  parsedMarkdownToRecords,
} from "../sync/markdownIngest";
import {
  buildYouTubeSearchUrls,
  parseYouTubeInput,
  unwrapGoogleSearchUrl,
} from "../youtube/urlParser";

describe("markdown playlist ingestor", () => {
  it("parses two-line, inline, google-wrapped, and reference links", () => {
    const md = `# Post-Disco - Playlists

Intro mood paragraph about warm analog grooves.

- AIR - Moon Safari (Full Album - Official Audio) - YouTube
https://www.youtube.com/watch?v=3XTV6pkQne0

- vampire weekend - father of the bridge https://www.youtube.com/watch?v=1egwdCGi_dA&list=PLHwvDXmNUa92SCHJdy6VA9vyJKY8NCbtf

- Dylan Gossett - YouTube
https://www.youtube.com/@DylanGossettMusic/videos

- Jesse Welles - Wikipedia
https://en.wikipedia.org/wiki/Jesse_Welles

* [https://www.youtube.com/watch?v=9g7tH4uP2pw](https://www.google.com/search?q=https://www.youtube.com/watch%3Fv%3D9g7tH4uP2pw)
`;

    const parsed = parseMarkdownPlaylist("post-disco.playlist.md", md);
    expect(parsed.playlistName).toBe("Post-Disco");
    expect(parsed.description).toContain("warm analog grooves");
    expect(parsed.referenceLinks).toHaveLength(2);

    const titles = parsed.items.map((i) => `${i.artist} :: ${i.title}`);
    expect(titles).toContain("AIR :: Moon Safari");
    expect(titles).toContain("vampire weekend :: father of the bridge");
    expect(parsed.items.some((i) => i.youtubeVideoId === "9g7tH4uP2pw")).toBe(
      true,
    );
  });

  it("extracts URL-less albums, sub-bullets, tables, and prose descriptions cleanly", () => {
    const md = `# Holiday Midday, Cozy, The Hearth - Playlist

This list focuses on balanced afternoon listening.

## The "Coffee Shop" Jazz Vibe

*Perfect for: Reading or watching the snow fall.*

* **Vince Guaraldi Trio – *A Charlie Brown Christmas***
    * **The Vibe:** Melancholy yet hopeful piano jazz.
    * **Key Track:** "Skating."

* **Bill Withers – *Still Bill* (1972)**

* **The Vibe:** Earthy, funk-folk that feels like a warm blanket.

**Album:** *Charles Brown's Cool Christmas Blues* (1994)
**Artist:** Charles Brown
* **Why it fits:** West Coast blues piano.

| Album & Artist | Year | Genre Intersection | Golden Hour Role |
| --- | --- | --- | --- |
| ***What Color Is Love*** — Terry Callier | 1972 | Chicago R&B, acoustic folk | Early afternoon prep |
`;

    const parsed = parseMarkdownPlaylist("holiday-midday.playlist.md", md);
    expect(parsed.playlistName).toBe("Holiday Midday, Cozy, The Hearth");
    expect(parsed.timeSlot).toBe("midday");
    expect(parsed.season).toBe("hearth");
    expect(parsed.description).toContain("balanced afternoon listening");
    expect(parsed.description).toContain("Perfect for: Reading");

    expect(parsed.items).toHaveLength(4);
    expect(parsed.items[0].artist).toBe("Vince Guaraldi Trio");
    expect(parsed.items[0].title).toBe("A Charlie Brown Christmas");
    expect(parsed.items[0].notes).toContain("Melancholy yet hopeful");
    expect(parsed.items[0].notes).toContain('Key Track: "Skating."');

    expect(parsed.items[1].artist).toBe("Bill Withers");
    expect(parsed.items[1].title).toBe("Still Bill");
    expect(parsed.items[1].year).toBe(1972);
    expect(parsed.items[1].notes).toContain("warm blanket");

    expect(parsed.items[2].artist).toBe("Charles Brown");
    expect(parsed.items[2].year).toBe(1994);

    expect(parsed.items[3].artist).toBe("Terry Callier");
    expect(parsed.items[3].title).toBe("What Color Is Love");
    expect(parsed.items[3].notes).toContain("Early afternoon prep");

    const records = parsedMarkdownToRecords(parsed);
    expect(records.albums[0].linkStatus).toBe("unlinked");
    expect(records.albums[0].id).toBe(
      "pending:vince-guaraldi-trio--a-charlie-brown-christmas",
    );
  });

  it("pairs separated numbered track lists with YouTube URLs and deduplicates repeated albums", () => {
    const md = `# Easter Dinner - Playlist

- vampire weekend - father of the bridge https://www.youtube.com/watch?v=1egwdCGi_dA&list=PLHwvDXmNUa92SCHJdy6VA9vyJKY8NCbtf

### Indie Rock

* **Father of the Bride** by Vampire Weekend: Sun-drenched acoustic guitars.

## Ethereal List

1. **Mazzy Star - Fade Into You:** Gentle slide guitar.
2. **Beach House - Space Song:** Swirling melody.

**YouTube URLs:**

* https://www.youtube.com/watch?v=9g7tH4uP2pw
* https://www.youtube.com/watch?v=R2LQdh42neg
`;

    const parsed = parseMarkdownPlaylist("easter-dinner.playlist.md", md);
    expect(parsed.season).toBe("thaw");

    const vw = parsed.items.find((i) =>
      i.title.toLowerCase().includes("father of the bridge") ||
      i.title.toLowerCase().includes("father of the bride"),
    );
    expect(vw).toBeDefined();
    expect(vw?.youtubePlaylistId).toBe(
      "PLHwvDXmNUa92SCHJdy6VA9vyJKY8NCbtf",
    );

    const mazzy = parsed.items.find((i) => i.artist === "Mazzy Star");
    expect(mazzy?.youtubeVideoId).toBe("9g7tH4uP2pw");
    expect(mazzy?.kind).toBe("track");

    const bh = parsed.items.find((i) => i.artist === "Beach House");
    expect(bh?.youtubeVideoId).toBe("R2LQdh42neg");
  });

  it("unwraps google search links, rejects channel URLs, and builds search links", () => {
    expect(
      unwrapGoogleSearchUrl(
        "https://www.google.com/search?q=https://www.youtube.com/watch%3Fv%3DR2LQdh42neg",
      ),
    ).toBe("https://www.youtube.com/watch?v=R2LQdh42neg");

    expect(
      parseYouTubeInput("https://www.youtube.com/@DylanGossettMusic/videos"),
    ).toBeNull();

    const search = buildYouTubeSearchUrls("Biosphere", "Substrata");
    expect(search.ytMusicSearchUrl).toContain("music.youtube.com/search?q=");
    expect(search.youtubeAlbumSearchUrl).toContain("full%20album");
  });
});
