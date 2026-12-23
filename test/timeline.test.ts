import { describe, expect, it } from "vitest";
import { layoutTimeline } from "../src/timeline.js";
import type { Node } from "../src/types.js";

function node(id: string, created: string): Node {
  return {
    id,
    title: id,
    created: new Date(created),
    updated: new Date(created),
    attributes: {},
    body: "",
  };
}

const opts = { width: 1000, laneThreshold: 40, laneHeight: 30, padding: 50 };

describe("layoutTimeline", () => {
  it("is empty-safe", () => {
    expect(layoutTimeline([], opts).placed).toEqual([]);
  });

  it("sorts by created date and spreads across the width", () => {
    const { placed } = layoutTimeline(
      [node("b", "2024-06-01"), node("a", "2023-01-01")],
      opts,
    );
    expect(placed.map((p) => p.node.id)).toEqual(["a", "b"]);
    expect(placed[0]!.x).toBe(50); // oldest at left padding
    expect(placed[1]!.x).toBe(950); // newest at right padding
    expect(placed.every((p) => p.lane === 0)).toBe(true);
  });

  it("stacks same-date nodes into lanes, deterministic", () => {
    const same = [
      node("a", "2024-01-01"),
      node("b", "2024-01-01"),
      node("c", "2024-01-01"),
    ];
    const first = layoutTimeline(same, opts);
    const second = layoutTimeline([...same].reverse(), opts);
    expect(first.placed.map((p) => [p.node.id, p.lane, p.x])).toEqual(
      second.placed.map((p) => [p.node.id, p.lane, p.x]),
    );
    // all at midpoint (zero span), so three distinct lanes
    expect(first.placed.map((p) => p.lane)).toEqual([0, 1, 2]);
    expect(new Set(first.placed.map((p) => p.x)).size).toBe(1);
  });

  it("produces year ticks for multi-year spans", () => {
    const { ticks } = layoutTimeline(
      [node("a", "2022-03-01"), node("b", "2025-06-01")],
      opts,
    );
    expect(ticks.map((t) => t.label)).toContain("2023");
    expect(ticks.every((t) => t.x >= 0 && t.x <= 1000)).toBe(true);
  });
});
