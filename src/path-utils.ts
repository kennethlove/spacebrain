/** Path helpers that work without node:path (browser bundle). */

export function basename(path: string, ext?: string): string {
  const normalized = path.replace(/\\/g, "/");
  const cut = normalized.lastIndexOf("/");
  const base = cut === -1 ? normalized : normalized.slice(cut + 1);
  if (ext && base.endsWith(ext)) return base.slice(0, -ext.length);
  return base;
}

export function extname(path: string): string {
  const base = basename(path);
  const dot = base.lastIndexOf(".");
  return dot === -1 ? "" : base.slice(dot);
}
