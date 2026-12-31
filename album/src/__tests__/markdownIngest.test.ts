import { describe, expect, it } from "vitest";
import { parseMarkdownBlocks } from "../components/MarkdownProse";
import {
  parseMarkdownPlaylist,
  parsedMarkdownToRecords,
  transformPlaylistMetadataSlots,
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

  it("parses slacker-rock-indie-country numbered anthologies, URL sub-bullets, intersecting axes, and Stage III tables", () => {
    const md = `# Slacker Rock / Indie Country - Playlist

Intro paragraph describing the 35-album progression.

## Stage I: The Five Core Pillars and Single-Axis Analogues

Stage I prose overview.

1. **Treaty Oak Revival — *All Albums & Talco Tapes Anthology***
* **YouTube Link:** [https://music.youtube.com/playlist?list=PLSeKCO3H2IO0](https://music.youtube.com/playlist?list=PLSeKCO3H2IO0)
* **Sonic Role:** Baseline Texas Red Dirt post-grunge template.

6. **Vincent Neil Emerson — *Self-Titled & Essential Tracks Anthology***
* **YouTube Link:** [https://music.youtube.com/playlist?list=PLV-bxJl3LKWGqBrrHc2O6dB0bLRltaRO](https://music.youtube.com/playlist?list=PLV-bxJl3LKWGqBrrHc2O6dB0bLRltaRO)_
* **Sonic Role:** Unhurried outlaw folk-country pillar.

7. **Townes Van Zandt — *Delta Momma Blues* (1970)**
* **YouTube Link:** [https://music.youtube.com/browse/MPREb_J7zj4YDinIA](https://music.youtube.com/browse/MPREb_J7zj4YDinIA)
* **Sonic Role:** Minor-key country-blues progressions.

## Stage II: Multi-Axis Intersections and Cross-Pollination Hybrids

18. **Songs: Ohia / Magnolia Electric Co. — *Jason Molina Anthology***
* **YouTube Link:** [https://music.youtube.com/playlist?list=PLclYSDMII3TfvDR2fxIe_6JWXgoKNsjYv](https://music.youtube.com/playlist?list=PLclYSDMII3TfvDR2fxIe_6JWXgoKNsjYv)
* **Intersecting Axes:** Vincent Neil Emerson, Treaty Oak Revival, and The Velvet Underground.
* **Sonic Role:** Fuses steel-guitar outlaw country with distortion-drenched electric jams.

## Stage III: Emo Vocal Twang and Edge-of-Breakup Country Blues

| Order | Artist & Release | Vocal Twang & Emo Cadence | Country-Blues Guitar Tone | Active YouTube Link |
| --- | --- | --- | --- | --- |
| **26** | **The Good Life** — *Album of the Year* (2004) | Quivering, emotionally exposed Midwestern twang | Warm, slightly overdriven country-blues guitar licks | [https://music.youtube.com/playlist?list=PLS-tK4oRUDpEpTOWVucM1jS0XZUmm2z5z](https://music.youtube.com/playlist?list=PLS-tK4oRUDpEpTOWVucM1jS0XZUmm2z5z) |
| **30** | **Wednesday** — *Rat Saw God* (2023) | Cracked Southern-emo vocal ache | Lap steel and twin electric guitars | [https://www.youtube.com/watch?v=XMPs8XWAfkk](https://www.youtube.com/watch?v=XMPs8XWAfkk) |
`;

    const parsed = parseMarkdownPlaylist(
      "slacker-rock-indie-country.playlist.md",
      md,
    );
    expect(parsed.playlistName).toBe("Slacker Rock / Indie Country");
    expect(parsed.description).not.toContain("YouTube Link:");
    expect(parsed.items).toHaveLength(6);

    const treaty = parsed.items[0];
    expect(treaty.artist).toBe("Treaty Oak Revival");
    expect(treaty.title).toBe("All Albums & Talco Tapes Anthology");
    expect(treaty.kind).toBe("album");
    expect(treaty.youtubePlaylistId).toBe("PLSeKCO3H2IO0");
    expect(treaty.notes).toContain("Sonic Role: Baseline Texas Red Dirt");
    expect(treaty.sections).toEqual([
      "Stage I: The Five Core Pillars and Single-Axis Analogues",
    ]);

    const vne = parsed.items[1];
    expect(vne.youtubePlaylistId).toBe("PLV-bxJl3LKWGqBrrHc2O6dB0bLRltaRO");

    const townes = parsed.items[2];
    expect(townes.artist).toBe("Townes Van Zandt");
    expect(townes.title).toBe("Delta Momma Blues");
    expect(townes.year).toBe(1970);
    expect(townes.youtubePlaylistId).toBeUndefined();
    expect(townes.sourceUrl).toBe(
      "https://music.youtube.com/browse/MPREb_J7zj4YDinIA",
    );
    expect(townes.notes).toContain("Sonic Role: Minor-key country-blues");

    const molina = parsed.items[3];
    expect(molina.artist).toBe("Songs: Ohia / Magnolia Electric Co.");
    expect(molina.title).toBe("Jason Molina Anthology");
    expect(molina.notes).toContain("Intersecting Axes:");
    expect(molina.notes).toContain("Sonic Role: Fuses steel-guitar");

    const goodLife = parsed.items[4];
    expect(goodLife.artist).toBe("The Good Life");
    expect(goodLife.title).toBe("Album of the Year");
    expect(goodLife.year).toBe(2004);
    expect(goodLife.youtubePlaylistId).toBe(
      "PLS-tK4oRUDpEpTOWVucM1jS0XZUmm2z5z",
    );
    expect(goodLife.notes).toContain("Quivering");
    expect(goodLife.notes).toContain("country-blues guitar licks");
    expect(goodLife.sections).toEqual([
      "Stage III: Emo Vocal Twang and Edge-of-Breakup Country Blues",
    ]);

    const wednesday = parsed.items[5];
    expect(wednesday.artist).toBe("Wednesday");
    expect(wednesday.title).toBe("Rat Saw God");
    expect(wednesday.year).toBe(2023);
    expect(wednesday.youtubeVideoId).toBe("XMPs8XWAfkk");
  });

  it("extracts YouTube links from artist/title/url markdown tables", () => {
    const md = `# Winter Midday - Playlist

| Album Artist | Album Title | YouTube URL |
| --- | --- | --- |
| Hania Rani | *Esja* | [https://www.youtube.com/watch?v=q7ucSisSMnM](https://www.youtube.com/watch?v=q7ucSisSMnM) |
| Ryuichi Sakamoto | *12* | [https://music.youtube.com/playlist?list=OLAK5uy_lPEUI9obEoGMUWCSI8wkOzpXm5bcA37iM](https://music.youtube.com/playlist?list=OLAK5uy_lPEUI9obEoGMUWCSI8wkOzpXm5bcA37iM) |
`;
    const parsed = parseMarkdownPlaylist("winter-midday.playlist.md", md);
    expect(parsed.items).toHaveLength(2);
    expect(parsed.items[0].youtubeVideoId).toBe("q7ucSisSMnM");
    expect(parsed.items[1].youtubePlaylistId).toBe(
      "OLAK5uy_lPEUI9obEoGMUWCSI8wkOzpXm5bcA37iM",
    );
  });

  it("rotates and swaps artist/album/year slots losslessly across parsed items", () => {
    const md = `# Test Flipped

1. **Rubberneck — Toadies (1994)**
2. **White Blood Cells — The White Stripes (2001)**
`;
    const parsed = parseMarkdownPlaylist("flipped.playlist.md", md);
    expect(parsed.items[0].artist).toBe("Rubberneck");
    expect(parsed.items[0].title).toBe("Toadies");
    expect(parsed.items[0].year).toBe(1994);

    // Swap Artist <-> Album across all items
    const swapped = transformPlaylistMetadataSlots(
      parsed.items,
      "swap-artist-album",
    );
    expect(swapped[0].artist).toBe("Toadies");
    expect(swapped[0].title).toBe("Rubberneck");
    expect(swapped[0].year).toBe(1994);
    expect(swapped[1].artist).toBe("The White Stripes");
    expect(swapped[1].title).toBe("White Blood Cells");

    // Rotate forward 3 times returns exact original slots losslessly
    const r1 = transformPlaylistMetadataSlots(swapped, "rotate-forward");
    expect(r1[0].artist).toBe("1994");
    expect(r1[0].title).toBe("Toadies");
    expect(r1[0].year).toBeUndefined();
    expect(r1[0].yearInput).toBe("Rubberneck");

    const r2 = transformPlaylistMetadataSlots(r1, "rotate-forward");
    expect(r2[0].artist).toBe("Rubberneck");
    expect(r2[0].title).toBe("1994");
    expect(r2[0].yearInput).toBe("Toadies");

    const r3 = transformPlaylistMetadataSlots(r2, "rotate-forward");
    expect(r3[0].artist).toBe("Toadies");
    expect(r3[0].title).toBe("Rubberneck");
    expect(r3[0].year).toBe(1994);

    // Swap Album <-> Year and reverse via rotate-backward
    const swapAY = transformPlaylistMetadataSlots(swapped, "swap-album-year");
    expect(swapAY[0].title).toBe("1994");
    expect(swapAY[0].yearInput).toBe("Rubberneck");

    const records = parsedMarkdownToRecords({ ...parsed, items: r3 });
    expect(records.albums[0].artist).toBe("Toadies");
    expect(records.albums[0].title).toBe("Rubberneck");
    expect(records.albums[0].year).toBe(1994);
  });

  it("parses markdown headings, blockquotes, lists, and paragraphs for readable notes display", () => {
    const blocks = parseMarkdownBlocks(`## Stage I

Intro paragraph line one.
Intro paragraph line two.

> Unifying structural note.

* Bullet one
* Bullet two`);

    expect(blocks).toEqual([
      { type: "heading", level: 2, text: "Stage I" },
      {
        type: "paragraph",
        text: "Intro paragraph line one. Intro paragraph line two.",
      },
      { type: "blockquote", lines: ["Unifying structural note."] },
      { type: "list", ordered: false, items: ["Bullet one", "Bullet two"] },
    ]);
  });

  it("uses ## headings as subsections when only ## exist, and ### when both ## and ### exist", () => {
    const h2OnlyMd = `# H2 Only Playlist

## Alpha Section
* **Artist A – *Album A***
  https://www.youtube.com/watch?v=aaaaaaaaaaa

## Beta Section
* **Artist B – *Album B***
  https://www.youtube.com/watch?v=bbbbbbbbbbb
`;
    const parsedH2 = parseMarkdownPlaylist("h2-only.playlist.md", h2OnlyMd);
    expect(parsedH2.sectionOrder).toEqual(["Alpha Section", "Beta Section"]);
    expect(parsedH2.items[0].sections).toEqual(["Alpha Section"]);
    expect(parsedH2.items[1].sections).toEqual(["Beta Section"]);

    const h2Records = parsedMarkdownToRecords(parsedH2);
    expect(h2Records.playlist.sectionOrder).toEqual([
      "Alpha Section",
      "Beta Section",
    ]);

    const h2AndH3Md = `# Nested Playlist

## Parent Group One
* **Root Artist – *Root Album***
  https://www.youtube.com/watch?v=rrrrrrrrrrr

### First Child
* **Child One – *Album One***
  https://www.youtube.com/watch?v=11111111111

### Second Child
* **Child Two – *Album Two***
  https://www.youtube.com/watch?v=22222222222

## Parent Group Two
* **Orphan Artist – *Back Cat Album***
  https://www.youtube.com/watch?v=ooooooooooo

### Third Child
* **Child Three – *Album Three***
  https://www.youtube.com/watch?v=33333333333
`;
    const parsedH3 = parseMarkdownPlaylist("nested.playlist.md", h2AndH3Md);
    expect(parsedH3.sectionOrder).toEqual([
      "First Child",
      "Second Child",
      "Third Child",
    ]);
    const byTitle = new Map(parsedH3.items.map((i) => [i.title, i.sections]));
    expect(byTitle.get("Root Album")).toBeUndefined();
    expect(byTitle.get("Album One")).toEqual(["First Child"]);
    expect(byTitle.get("Album Two")).toEqual(["Second Child"]);
    expect(byTitle.get("Back Cat Album")).toBeUndefined();
    expect(byTitle.get("Album Three")).toEqual(["Third Child"]);

    const h3Records = parsedMarkdownToRecords(parsedH3);
    expect(h3Records.playlist.sectionOrder).toEqual([
      "First Child",
      "Second Child",
      "Third Child",
    ]);
  });

  it("omits ## and ### headings from playlist notes when they have no prose description", () => {
    const md = `# Mixed Notes Playlist

Opening mood note.

## Albums Only Group
* **Artist A – *Album A***
  https://www.youtube.com/watch?v=aaaaaaaaaaa

## Parent With Prose Child

### Empty Child
* **Artist B – *Album B***
  https://www.youtube.com/watch?v=bbbbbbbbbbb

### Described Child

Soft tape saturation anchors this closing stretch.

* **Artist C – *Album C***
  https://www.youtube.com/watch?v=ccccccccccc

## Empty Parent

### Also Empty
* **Artist D – *Album D***
  https://www.youtube.com/watch?v=ddddddddddd
`;

    const parsed = parseMarkdownPlaylist("mixed-notes.playlist.md", md);
    expect(parsed.description).toContain("Opening mood note.");
    expect(parsed.description).not.toContain("## Albums Only Group");
    expect(parsed.description).not.toContain("### Empty Child");
    expect(parsed.description).not.toContain("## Empty Parent");
    expect(parsed.description).not.toContain("### Also Empty");
    expect(parsed.description).toContain("## Parent With Prose Child");
    expect(parsed.description).toContain("### Described Child");
    expect(parsed.description).toContain(
      "Soft tape saturation anchors this closing stretch.",
    );
    // Album subsections are still preserved even when their headings have no prose
    expect(parsed.sectionOrder).toEqual([
      "Empty Child",
      "Described Child",
      "Also Empty",
    ]);
  });

  it("extracts plain unformatted bullet/numbered lists into subsections and omits pasted-playlist junk tag", () => {
    const md = `# Late Night Listening

## Warm Up
- Boards of Canada - Music Has the Right to Children (1998)
1. Burial — Untrue (2007)

## Deep Focus
- Biosphere - Substrata (1997)
`;

    const parsed = parseMarkdownPlaylist("pasted-playlist.md", md);
    expect(parsed.playlistName).toBe("Late Night Listening");
    expect(parsed.tags).not.toContain("pasted-playlist");
    expect(parsed.sectionOrder).toEqual(["Warm Up", "Deep Focus"]);
    expect(parsed.items).toHaveLength(3);
    expect(parsed.items[0]).toMatchObject({
      artist: "Boards of Canada",
      title: "Music Has the Right to Children",
      year: 1998,
      sections: ["Warm Up"],
    });
    expect(parsed.items[1]).toMatchObject({
      artist: "Burial",
      title: "Untrue",
      year: 2007,
      sections: ["Warm Up"],
    });
    expect(parsed.items[2]).toMatchObject({
      artist: "Biosphere",
      title: "Substrata",
      year: 1997,
      sections: ["Deep Focus"],
    });
  });
});
