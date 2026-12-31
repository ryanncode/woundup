import { describe, expect, it } from "vitest";
import {
  applyPlaylistOrder,
  findSectionForAlbum,
  stepLiveCrossSectionReorder,
  stepLiveReorder,
  type DragSectionGroup,
  type RowBox,
} from "../rotation/dragReorder";

describe("stepLiveReorder", () => {
  it("moves an item up or down when crossing neighbor midpoints", () => {
    const rects = new Map<string, RowBox>([
      ["a", { top: 100, bottom: 140, height: 40 }],
      ["b", { top: 144, bottom: 184, height: 40 }],
      ["c", { top: 188, bottom: 228, height: 40 }],
      ["d", { top: 232, bottom: 272, height: 40 }],
    ]);

    // Drag 'a' just past 'b' midpoint (184 - 20 = 164)
    expect(stepLiveReorder(["a", "b", "c", "d"], "a", 170, rects)).toEqual([
      "b",
      "a",
      "c",
      "d",
    ]);

    // Fast drag of 'a' all the way past 'd' (272 - 20 = 252)
    expect(stepLiveReorder(["a", "b", "c", "d"], "a", 260, rects)).toEqual([
      "b",
      "c",
      "d",
      "a",
    ]);

    // Drag 'd' up above 'b' (144 + 20 = 164)
    expect(stepLiveReorder(["a", "b", "c", "d"], "d", 150, rects)).toEqual([
      "a",
      "d",
      "b",
      "c",
    ]);

    // Exact midpoint drop of 'b' onto 'a' center (100 + 20 = 120) swaps before 'a'
    expect(stepLiveReorder(["a", "b", "c", "d"], "b", 120, rects)).toEqual([
      "b",
      "a",
      "c",
      "d",
    ]);
  });

  it("avoids oscillation when swapping a compact row across a tall expanded neighbor", () => {
    // Before swap: tall row 'b' (160px) is at [100..260], compact 'a' (40px) is at [264..304]
    const beforeRects = new Map<string, RowBox>([
      ["b", { top: 100, bottom: 260, height: 160 }],
      ["a", { top: 264, bottom: 304, height: 40 }],
    ]);

    // Threshold moving 'a' up over 'b': min(160 * 0.5, 40 * 0.85) = 34 => top + 34 = 134
    expect(stepLiveReorder(["b", "a"], "a", 150, beforeRects)).toEqual([
      "b",
      "a",
    ]);

    const swapped = stepLiveReorder(["b", "a"], "a", 130, beforeRects);
    expect(swapped).toEqual(["a", "b"]);

    // After re-render: 'a' is now [100..140] and 'b' is [144..304] while cursor stays at y=130
    const afterRects = new Map<string, RowBox>([
      ["a", { top: 100, bottom: 140, height: 40 }],
      ["b", { top: 144, bottom: 304, height: 160 }],
    ]);

    // Must NOT swap back at y=130!
    expect(stepLiveReorder(swapped, "a", 130, afterRects)).toEqual(["a", "b"]);
  });
});

describe("stepLiveCrossSectionReorder", () => {
  it("drags an album across an empty section, through another section, into Back Catalogue, and back up without leaving the first header", () => {
    const initialGroups: DragSectionGroup[] = [
      { key: "Opening", albumIds: ["a1", "a2"] },
      { key: "Empty Mid", albumIds: [] },
      { key: "Peak", albumIds: ["a3"] },
      { key: "__back_catalogue__", albumIds: [] },
    ];

    const sectionRects = new Map<string, RowBox>([
      ["Opening", { top: 0, bottom: 36, height: 36 }],
      ["Empty Mid", { top: 140, bottom: 176, height: 36 }],
      ["Peak", { top: 240, bottom: 276, height: 36 }],
      ["__back_catalogue__", { top: 340, bottom: 376, height: 36 }],
    ]);
    const albumRects = new Map<string, RowBox>([
      ["a1", { top: 44, bottom: 84, height: 40 }],
      ["a2", { top: 92, bottom: 132, height: 40 }],
      ["a3", { top: 284, bottom: 324, height: 40 }],
    ]);

    // Drag a2 down across "Empty Mid" header (176 - 18 = 158)
    const intoEmpty = stepLiveCrossSectionReorder(
      initialGroups,
      "a2",
      165,
      albumRects,
      sectionRects,
    );
    expect(intoEmpty.changed).toBe(true);
    expect(intoEmpty.groups).toEqual([
      { key: "Opening", albumIds: ["a1"] },
      { key: "Empty Mid", albumIds: ["a2"] },
      { key: "Peak", albumIds: ["a3"] },
      { key: "__back_catalogue__", albumIds: [] },
    ]);
    expect(findSectionForAlbum(intoEmpty.groups, "a2")).toBe("Empty Mid");

    // Drag a2 straight through "Peak", past a3, and into Back Catalogue (376 - 18 = 358)
    const intoBackCat = stepLiveCrossSectionReorder(
      initialGroups,
      "a2",
      365,
      albumRects,
      sectionRects,
    );
    expect(intoBackCat.changed).toBe(true);
    expect(intoBackCat.groups).toEqual([
      { key: "Opening", albumIds: ["a1"] },
      { key: "Empty Mid", albumIds: [] },
      { key: "Peak", albumIds: ["a3"] },
      { key: "__back_catalogue__", albumIds: ["a2"] },
    ]);
    expect(findSectionForAlbum(intoBackCat.groups, "a2")).toBe(
      "__back_catalogue__",
    );

    // Drag a2 back up past "Peak" and "Empty Mid" right above "Opening" header -> stays clamped inside Opening
    const clampedTop = stepLiveCrossSectionReorder(
      intoBackCat.groups,
      "a2",
      -50,
      albumRects,
      sectionRects,
    );
    expect(clampedTop.groups).toEqual([
      { key: "Opening", albumIds: ["a2", "a1"] },
      { key: "Empty Mid", albumIds: [] },
      { key: "Peak", albumIds: ["a3"] },
      { key: "__back_catalogue__", albumIds: [] },
    ]);
    expect(findSectionForAlbum(clampedTop.groups, "a2")).toBe("Opening");
  });
});

describe("applyPlaylistOrder", () => {
  it("applies custom order, skips unknown/duplicate IDs, and appends new items", () => {
    const items = [
      { id: "pl_1", name: "One" },
      { id: "pl_2", name: "Two" },
      { id: "pl_3", name: "Three" },
      { id: "pl_4", name: "Four" },
    ];

    expect(
      applyPlaylistOrder(items, ["pl_3", "missing", "pl_1", "pl_3"]).map(
        (p) => p.id,
      ),
    ).toEqual(["pl_3", "pl_1", "pl_2", "pl_4"]);

    expect(applyPlaylistOrder(items, undefined).map((p) => p.id)).toEqual([
      "pl_1",
      "pl_2",
      "pl_3",
      "pl_4",
    ]);
  });
});
