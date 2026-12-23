// WHY: `yaml` — frontmatter parsing that runs in both Node and the browser.
// gray-matter was the first pick but references Buffer and crashes the SPA
// bundle; stdlib has no YAML reader either way.
import { parse as parseYaml } from "yaml";
import { REQUIRED_FIELDS } from "./types.js";

const LINK_RE = /\[\[([^\[\]|#]+)(?:#[^\[\]|]*)?(?:\|([^\[\]]+))?\]\]/g;

export interface ParsedNote {
  id: string;
  title: string;
  created: Date;
  updated: Date;
  attributes: Record<string, unknown>;
  asset?: string;
  body: string;
  /** Raw link targets as written, deduped order-preserving. */
  links: string[];
  missing: string[];
}

function toDate(value: unknown): Date | null {
  if (value instanceof Date) return value;
  if (typeof value === "string" || typeof value === "number") {
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

/** Strip `.md`, normalize to forward slashes. */
export function normalizeId(path: string): string {
  return path.replace(/\\/g, "/").replace(/\.md$/i, "");
}

function splitFrontmatter(raw: string): {
  data: Record<string, unknown>;
  content: string;
} {
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(raw);
  if (!match) return { data: {}, content: raw };
  const parsed = parseYaml(match[1] ?? "");
  const data =
    typeof parsed === "object" && parsed !== null
      ? (parsed as Record<string, unknown>)
      : {};
  return { data, content: raw.slice(match[0].length) };
}

export function parseNote(id: string, raw: string, mtime: Date): ParsedNote {
  const { data, content } = splitFrontmatter(raw);
  const { created, updated, title, asset, ...attrs } = data;
  const missing: string[] = [];

  const createdDate = toDate(created) ?? mtime;
  const updatedDate = toDate(updated) ?? mtime;
  if (!created) missing.push("created");
  if (!updated) missing.push("updated");
  if (!title) missing.push("title");

  const links: string[] = [];
  for (const m of content.matchAll(LINK_RE)) {
    const target = m[1].trim();
    if (target) links.push(target); // every mention counts toward weight
  }

  return {
    id,
    title: typeof title === "string" ? title : (id.split("/").pop() ?? id),
    created: createdDate,
    updated: updatedDate,
    attributes: attrs,
    asset: typeof asset === "string" ? asset : undefined,
    body: content,
    links,
    missing,
  };
}

export function missingRequired(parsed: Pick<ParsedNote, "missing">): string[] {
  return parsed.missing.filter((f) =>
    (REQUIRED_FIELDS as readonly string[]).includes(f),
  );
}
