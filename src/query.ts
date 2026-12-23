import type { Graph, Node } from "./types.js";

export interface Filter {
  /** Case-insensitive substring match on title. */
  text?: string;
  /** Node type attribute equality. */
  type?: string;
  /** Every tag in `tags` attribute must be present. */
  tags?: string[];
  from?: Date;
  to?: Date;
}

export function filterNodes(graph: Graph, filter: Filter): Node[] {
  const out: Node[] = [];
  for (const node of graph.nodes.values()) {
    if (filter.text && !node.title.toLowerCase().includes(filter.text.toLowerCase()))
      continue;
    if (filter.type && node.attributes.type !== filter.type) continue;
    if (filter.tags) {
      const tags = Array.isArray(node.attributes.tags)
        ? node.attributes.tags.map(String)
        : [];
      if (!filter.tags.every((t) => tags.includes(t))) continue;
    }
    if (filter.from && node.created < filter.from) continue;
    if (filter.to && node.created > filter.to) continue;
    out.push(node);
  }
  return out.sort(
    (a, b) =>
      a.created.getTime() - b.created.getTime() || a.id.localeCompare(b.id),
  );
}

function edgesOf(graph: Graph, id: string): Array<{ other: string; weight: number }> {
  const byOther = new Map<string, number>();
  for (const edge of graph.edges.values()) {
    if (edge.from === id)
      byOther.set(edge.to, (byOther.get(edge.to) ?? 0) + edge.weight);
    else if (edge.to === id)
      byOther.set(edge.from, (byOther.get(edge.from) ?? 0) + edge.weight);
  }
  return [...byOther].map(([other, weight]) => ({ other, weight }));
}

/**
 * Neighborhood of `centerId` sorted by significance (sum of link weights
 * to the center), descending. Ties break by created date for stability.
 */
export function neighborhood(
  graph: Graph,
  centerId: string,
  overrides: Map<string, number> = new Map(),
): Array<{ node: Node; strength: number; significance: number }> {
  const out: Array<{ node: Node; strength: number; significance: number }> = [];
  for (const { other, weight } of edgesOf(graph, centerId)) {
    const node = graph.nodes.get(other);
    if (!node) continue;
    out.push({
      node,
      strength: weight,
      significance: overrides.get(other) ?? weight,
    });
  }
  return out.sort(
    (a, b) =>
      b.significance - a.significance ||
      a.node.created.getTime() - b.node.created.getTime() ||
      a.node.id.localeCompare(b.node.id),
  );
}
