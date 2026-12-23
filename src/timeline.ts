import type { Node } from "./types.js";

export interface PlacedNode {
  node: Node;
  x: number;
  lane: number;
}

export interface TimelineOptions {
  /** Total layout width in px. */
  width: number;
  /** Min px gap between node centers before a new lane starts. */
  laneThreshold: number;
  laneHeight: number;
  padding: number;
}

export interface Tick {
  x: number;
  label: string;
}

const UNITS = [
  { ms: 1000 * 60 * 60 * 24 * 365, format: (d: Date) => String(d.getUTCFullYear()) },
  { ms: 1000 * 60 * 60 * 24 * 30, format: (d: Date) => `${d.toLocaleString("en", { month: "short", timeZone: "UTC" })} ${d.getUTCFullYear()}` },
  { ms: 1000 * 60 * 60 * 24, format: (d: Date) => d.toLocaleDateString("en", { month: "short", day: "numeric", timeZone: "UTC" }) },
];

/**
 * Place nodes on a horizontal time axis, oldest left. Nodes closer together
 * than `laneThreshold` stack into lanes so nothing overlaps. Deterministic:
 * input order is creation-date order, output is too.
 */
export function layoutTimeline(
  nodes: Node[],
  opts: TimelineOptions,
): { placed: PlacedNode[]; ticks: Tick[]; min: Date; max: Date } {
  const sorted = [...nodes].sort(
    (a, b) => a.created.getTime() - b.created.getTime() || a.id.localeCompare(b.id),
  );
  const [first, ...rest] = sorted;
  if (!first) {
    return { placed: [], ticks: [], min: new Date(0), max: new Date(0) };
  }

  const min = first.created;
  const max = rest.at(-1)?.created ?? first.created;
  const span = max.getTime() - min.getTime();
  const usable = opts.width - opts.padding * 2;
  const scale = (t: number) =>
    span === 0
      ? opts.width / 2
      : opts.padding + ((t - min.getTime()) / span) * usable;

  const laneLastX: number[] = [];
  const placed: PlacedNode[] = [];
  for (const node of sorted) {
    const x = scale(node.created.getTime());
    let lane = laneLastX.findIndex((last) => x - last >= opts.laneThreshold);
    if (lane === -1) {
      lane = laneLastX.length;
      laneLastX.push(x);
    } else {
      laneLastX[lane] = x;
    }
    placed.push({ node, x, lane });
  }

  // One tick per year if the span covers years, else per month, else per day.
  const unit =
    span > UNITS[0].ms * 2
      ? UNITS[0]
      : span > UNITS[1].ms * 2
        ? UNITS[1]
        : UNITS[2];
  const ticks: Tick[] = [];
  const cursor = new Date(min);
  cursor.setUTCHours(0, 0, 0, 0);
  while (cursor.getTime() <= max.getTime()) {
    if (cursor.getTime() >= min.getTime())
      ticks.push({ x: scale(cursor.getTime()), label: unit.format(cursor) });
    if (unit === UNITS[0]) cursor.setUTCFullYear(cursor.getUTCFullYear() + 1);
    else if (unit === UNITS[1]) cursor.setUTCMonth(cursor.getUTCMonth() + 1);
    else cursor.setUTCDate(cursor.getUTCDate() + 1);
  }

  return { placed, ticks, min, max };
}
