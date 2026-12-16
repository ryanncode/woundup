import { describe, expect, it } from "vitest";
import { stepLiveReorder, type RowBox } from "../rotation/dragReorder";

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
