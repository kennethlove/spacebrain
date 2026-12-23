import { readdir, readFile, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { buildGraph } from "./build.js";
import { basename, extname } from "./path-utils.js";
import type { Graph } from "./types.js";
import { MEDIA_EXTENSIONS } from "./types.js";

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
 * Idempotent: skips when the sidecar already exists.
 */
async function ensureSidecar(
  root: string,
  mediaPath: string,
  files: Set<string>,
): Promise<void> {
  const sidecar = `${mediaPath}.md`;
  if (files.has(sidecar)) return;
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
}

/**
 * Scan a vault on disk: auto-generate sidecars for orphan media, then
 * delegate graph construction to the pure builder.
 */
export async function scanVault(root: string): Promise<Graph> {
  const paths = await walk(root);
  const files = new Set(paths);

  for (const path of paths) {
    if (isMedia(path)) await ensureSidecar(root, path, files);
  }

  const entries = [];
  for (const path of await walk(root)) {
    if (!path.toLowerCase().endsWith(".md")) continue;
    entries.push({
      path: path.slice(root.length + 1),
      raw: await readFile(path, "utf8"),
      mtime: (await stat(path)).mtime,
    });
  }
  return buildGraph(entries);
}
