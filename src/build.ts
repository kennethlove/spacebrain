import { basename } from "./path-utils.js";
import { parseNote, normalizeId } from "./parse.js";
import type { Graph, Node, Edge } from "./types.js";

export interface VaultEntry {
  /** Vault-relative path, `.md` included or not. */
  path: string;
  raw: string;
  mtime: Date;
}

function edgeKey(from: string, to: string): string {
  return `${from}\u0000${to}`;
}

/**
 * Pure graph construction: parse entries, resolve `[[links]]` into weighted
 * edges (weight = total mention count, both directions), report dangling
 * targets. No filesystem access — fs scan and browser loader both feed it.
 */
export function buildGraph(entries: VaultEntry[]): Graph {
  const nodes = new Map<string, Node>();
  const byTitle = new Map<string, string>();
  const parsedAll: Array<{ id: string; links: string[] }> = [];

  for (const entry of entries) {
    const id = normalizeId(entry.path);
    const parsed = parseNote(id, entry.raw, entry.mtime);
    parsedAll.push({ id, links: parsed.links });
    const node: Node = {
      id,
      title: parsed.title,
      created: parsed.created,
      updated: parsed.updated,
      attributes: parsed.attributes,
      asset: parsed.asset,
      body: parsed.body,
    };
    nodes.set(id, node);
    byTitle.set(parsed.title.toLowerCase(), id);
    byTitle.set(basename(id).toLowerCase(), id);
  }

  const edges = new Map<string, Edge>();
  const dangling: string[] = [];

  for (const { id: from, links } of parsedAll) {
    for (const target of links) {
      const to =
        byTitle.get(target.toLowerCase()) ??
        byTitle.get(basename(target).toLowerCase());
      if (!to) {
        if (!dangling.includes(target)) dangling.push(target);
        continue;
      }
      const key = edgeKey(from, to);
      const edge = edges.get(key);
      if (edge) edge.weight += 1;
      else edges.set(key, { from, to, weight: 1 });
    }
  }

  return { nodes, edges, dangling };
}
