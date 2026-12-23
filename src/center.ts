export interface Neighbor {
  id: string;
  title: string;
  created: Date;
  /** Link weight to the center. */
  strength: number;
  /** Elevation score (weight or explicit override). */
  significance: number;
}

export interface PlacedNeighbor {
  id: string;
  title: string;
  x: number;
  y: number;
  /** Node dot radius — grows with significance. */
  r: number;
  strength: number;
  significance: number;
}

export interface CenterOptions {
  cx: number;
  cy: number;
  /** Orbit radius range: strongest ties land at rMin. */
  rMin: number;
  rMax: number;
  /** Node dot radius range by significance. */
  dotMin: number;
  dotMax: number;
}

/**
 * Center layout: chronological sweep for angle (deterministic — same input,
 * same picture), orbit radius inverse to strength, dot size proportional to
 * significance. 2D elevation = dot size; Z stays free for a later 3D view.
 */
export function layoutCenter(
  neighbors: Neighbor[],
  opts: CenterOptions,
): PlacedNeighbor[] {
  const sorted = [...neighbors].sort(
    (a, b) => a.created.getTime() - b.created.getTime() || a.id.localeCompare(b.id),
  );
  const n = sorted.length;
  if (n === 0) return [];

  const maxStrength = Math.max(...sorted.map((s) => s.strength), 1);
  const maxSignificance = Math.max(...sorted.map((s) => s.significance), 1);

  return sorted.map((neighbor, i) => {
    const angle = -Math.PI / 2 + (2 * Math.PI * i) / n;
    const orbit =
      opts.rMax - (opts.rMax - opts.rMin) * (neighbor.strength / maxStrength);
    const r =
      opts.dotMin +
      (opts.dotMax - opts.dotMin) * (neighbor.significance / maxSignificance);
    return {
      id: neighbor.id,
      title: neighbor.title,
      x: opts.cx + orbit * Math.cos(angle),
      y: opts.cy + orbit * Math.sin(angle),
      r,
      strength: neighbor.strength,
      significance: neighbor.significance,
    };
  });
}
