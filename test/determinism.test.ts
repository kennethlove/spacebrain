import { describe, expect, it } from "vitest";
import { buildGraph } from "../src/build.js";
import { layoutCenter } from "../src/center.js";
import { filterNodes, neighborhood } from "../src/query.js";
import { layoutTimeline } from "../src/timeline.js";

const ENTRIES = [
  { path: "alpha.md", raw: "---\ntitle: Alpha\ncreated: 2023-01-01T00:00:00Z\n---\nlinks [[Beta]] [[Gamma]]\n", mtime: new Date(0) },
  { path: "beta.md", raw: "---\ntitle: Beta\ncreated: 2023-06-01T00:00:00Z\n---\nlink [[Alpha]]\n", mtime: new Date(0) },
  { path: "gamma.md", raw: "---\ntitle: Gamma\ncreated: 2023-06-01T00:00:00Z\n---\nlink [[Alpha]] [[Beta]]\n", mtime: new Date(0) },
  { path: "delta.md", raw: "---\ntitle: Delta\ncreated: 2023-12-01T00:00:00Z\n---\nlink [[Gamma]]\n", mtime: new Date(0) },
];

const reversed = [...ENTRIES].reverse();

const timelineOpts = { width: 800, laneThreshold: 36, laneHeight: 30, padding: 60 };
const centerOpts = { cx: 800, cy: 70, rMin: 90, rMax: 300, dotMin: 6, dotMax: 16 };

describe("deterministic layout", () => {
  it("timeline gives identical coordinates regardless of file order", () => {
    const a = layoutTimeline(filterNodes(buildGraph(ENTRIES), {}), timelineOpts);
    const b = layoutTimeline(filterNodes(buildGraph(reversed), {}), timelineOpts);
    const coords = (r: typeof a) =>
      r.placed.map((p) => `${p.node.id}@${p.x}:${p.lane}`).join(",");
    expect(coords(b)).toBe(coords(a));
  });

  it("center view gives identical coordinates regardless of file order", () => {
    const build = (entries: typeof ENTRIES) => {
      const graph = buildGraph(entries);
      const neighbors = neighborhood(graph, "alpha.md").map((h) => ({
        id: h.node.id,
        title: h.node.title,
        created: h.node.created,
        strength: h.strength,
        significance: h.significance,
      }));
      return layoutCenter(neighbors, centerOpts).map(
        (p) => `${p.id}@${p.x.toFixed(3)},${p.y.toFixed(3)}:${p.r.toFixed(3)}`,
      );
    };
    expect(build(reversed)).toEqual(build(ENTRIES));
  });
});
