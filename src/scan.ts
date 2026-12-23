import { readdir, readFile, stat, writeFile } from "node:fs/promises";
import { join, extname, basename } from "node:path";
import { parseNote, normalizeId } from "./parse.js";
import type { Graph, Node, Edge } from "./types.js";
import { MEDIA_EXTENSIONS } from "./types.js";

function edgeKey(from: string, to: string): string {
  return `${from}\u0000${to}`;
}

async function walk(dir: string, out: string[] = []): Promise<string[]> {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) await walk(path, out);
    else out.push(path);
  }
  return out;
}

function isMedia(path: string): boolean {
  return MEDIA_EXTENSIONS.includes(extname(path).slice(1).toLowerCase());
}

/**
 * Write a sidecar `<asset>.md` for a media file that has none.
 * created/updated fall back to file mtime (EXIF left for later).
 * Idempotent: returns null when the sidecar already exists.
 */
async function ensureSidecar(
  root: string,
  mediaPath: string,
  files: Set<string>,
): Promise<string | null> {
  const sidecar = `${mediaPath}.md`;
  if (files.has(sidecar)) return null;
  const mtime = (await stat(mediaPath)).mtime;
  const title = basename(mediaPath, extname(mediaPath));
  const relMedia = mediaPath.slice(root.length + 1).replace(/\\/g, "/");
  const body = [
    "---",
    `title: ${JSON.stringify(title)}`,
    `created: ${mtime.toISOString()}`,
    `updated: ${mtime.toISOString()}`,
    `asset: ${JSON.stringify(relMedia)}`,
    "---",
    "",
  ].join("\n");
  await writeFile(sidecar, body, { flag: "wx" });
  return sidecar;
}

/**
 * Scan a vault: parse every `.md`, auto-generate sidecars for orphan media,
 * resolve `[[links]]` into weighted edges.
 */
export async function scanVault(root: string): Promise<Graph> {
  const paths = await walk(root);
  const files = new Set(paths);

  for (const path of paths) {
    if (isMedia(path) && !files.has(`${path}.md`)) {
      await ensureSidecar(root, path, files);
    }
  }

  const mdPaths = (await walk(root)).filter((p) => p.toLowerCase().endsWith(".md"));
  const nodes = new Map<string, Node>();
  const byTitle = new Map<string, string>();
  const parsedAll: Array<{ id: string; links: string[] }> = [];

  for (const path of mdPaths) {
    const raw = await readFile(path, "utf8");
    const mtime = (await stat(path)).mtime;
    const id = normalizeId(path.slice(root.length + 1));
    const parsed = parseNote(id, raw, mtime);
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
