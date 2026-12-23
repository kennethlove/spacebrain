import { describe, expect, it } from "vitest";
import { layoutCenter, type Neighbor } from "../src/center.js";

function neighbor(
  id: string,
  created: string,
  strength: number,
  significance: number,
): Neighbor {
  return { id, title: id, created: new Date(created), strength, significance };
}

const opts = { cx: 100, cy: 100, rMin: 50, rMax: 200, dotMin: 5, dotMax: 15 };

describe("layoutCenter", () => {
  it("returns empty for no neighbors", () => {
    expect(layoutCenter([], opts)).toEqual([]);
  });

  it("puts stronger ties closer to the center", () => {
    const placed = layoutCenter(
      [neighbor("weak", "2024-01-01", 1, 1), neighbor("strong", "2024-01-02", 9, 1)],
      opts,
    );
    const dist = (p: { x: number; y: number }) =>
      Math.hypot(p.x - opts.cx, p.y - opts.cy);
    const strong = placed.find((p) => p.id === "strong")!;
    const weak = placed.find((p) => p.id === "weak")!;
    expect(dist(strong)).toBeLessThan(dist(weak));
    expect(dist(strong)).toBeCloseTo(opts.rMin);
    // weakest maps to rMax minus one step (1/maxStrength)
    expect(dist(weak)).toBeCloseTo(opts.rMax - (opts.rMax - opts.rMin) / 9);
  });

  it("elevates higher significance with larger dots", () => {
    const placed = layoutCenter(
      [neighbor("big", "2024-01-01", 1, 10), neighbor("small", "2024-01-02", 1, 1)],
      opts,
    );
    expect(placed.find((p) => p.id === "big")!.r).toBe(opts.dotMax);
    expect(placed.find((p) => p.id === "small")!.r).toBeCloseTo(
      opts.dotMin + (opts.dotMax - opts.dotMin) / 10,
    );
  });

  it("sweeps chronologically around the circle, deterministically", () => {
    const input = [
      neighbor("c", "2024-03-01", 1, 1),
      neighbor("a", "2024-01-01", 1, 1),
      neighbor("b", "2024-02-01", 1, 1),
    ];
    const first = layoutCenter(input, opts);
    const second = layoutCenter([...input].reverse(), opts);
    expect(first.map((p) => p.id)).toEqual(["a", "b", "c"]);
    expect(first.map((p) => [p.x, p.y])).toEqual(second.map((p) => [p.x, p.y]));
    // first neighbor starts at top (-90°); equal strengths all sit at rMin
    expect(first[0]!.x).toBeCloseTo(opts.cx);
    expect(first[0]!.y).toBeCloseTo(opts.cy - opts.rMin);
  });
});
