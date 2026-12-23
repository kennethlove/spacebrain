import { mkdtemp, mkdir, writeFile, utimes } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseNote, missingRequired } from "../src/parse.js";
import { scanVault } from "../src/scan.js";
import { filterNodes, neighborhood } from "../src/query.js";

async function makeVault(files: Record<string, string>): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "spacebrain-"));
  for (const [rel, content] of Object.entries(files)) {
    const path = join(root, rel);
    await mkdir(join(path, ".."), { recursive: true });
    await writeFile(path, content);
  }
  return root;
}

describe("parseNote", () => {
  it("reads required fields, extras, and links", () => {
    const raw = [
      "---",
      "title: Vet appointment",
      "created: 2024-03-01T10:00:00Z",
      "updated: 2024-03-02T10:00:00Z",
      "type: event",
      "tags: [rowan, health]",
      "---",
      "See [[Apartment X]] and [[Vet|the vet]] [[Vet]]",
    ].join("\n");
    const parsed = parseNote("vet", raw, new Date(0));
    expect(parsed.title).toBe("Vet appointment");
    expect(parsed.created.toISOString()).toBe("2024-03-01T10:00:00.000Z");
    expect(parsed.attributes.type).toBe("event");
    expect(parsed.attributes.tags).toEqual(["rowan", "health"]);
    expect(parsed.links).toEqual(["Apartment X", "Vet", "Vet"]); // mentions kept
    expect(missingRequired(parsed)).toEqual([]);
  });

  it("falls back to mtime and reports missing fields", () => {
    const mtime = new Date("2020-01-01T00:00:00Z");
    const parsed = parseNote("bare", "no frontmatter here", mtime);
    expect(parsed.created).toEqual(mtime);
    expect(missingRequired(parsed)).toEqual(["created", "updated", "title"]);
  });
});

describe("scanVault", () => {
  it("builds weighted edges, resolves titles, reports dangling links", async () => {
    const root = await makeVault({
      "a.md": [
        "---",
        "title: Apartment X",
        "created: 2024-01-01T00:00:00Z",
        "updated: 2024-01-01T00:00:00Z",
        "---",
        "Notes about [[Vet appointment]] and [[Vet appointment]] and [[Missing]]",
      ].join("\n"),
      "b.md": [
        "---",
        "title: Vet appointment",
        "created: 2024-02-01T00:00:00Z",
        "updated: 2024-02-01T00:00:00Z",
        "---",
        "Back to [[Apartment X]]",
      ].join("\n"),
    });
    const graph = await scanVault(root);
    expect(graph.nodes.size).toBe(2);
    const a = graph.nodes.get("a")!;
    expect(a.title).toBe("Apartment X");
    // a -> b twice, weight 2; b -> a once, weight 1
    expect(graph.edges.get("a\u0000b")?.weight).toBe(2);
    expect(graph.edges.get("b\u0000a")?.weight).toBe(1);
    expect(graph.dangling).toEqual(["Missing"]);
  });

  it("auto-generates sidecars for orphan media, idempotently", async () => {
    const root = await makeVault({
      "photos/rowan.jpg": "fake image bytes",
    });
    const graph = await scanVault(root);
    const sidecar = graph.nodes.get("photos/rowan.jpg");
    expect(sidecar).toBeDefined();
    expect(sidecar!.title).toBe("rowan");
    expect(sidecar!.asset).toBe("photos/rowan.jpg");

    const mtime = (await import("node:fs/promises")).stat(
      join(root, "photos/rowan.jpg.md"),
    );
    await utimes(join(root, "photos/rowan.jpg.md"), new Date(), new Date());
    const again = await scanVault(root);
    expect(again.nodes.size).toBe(graph.nodes.size);
    expect((await mtime).isFile()).toBe(true);
  });
});

describe("query", () => {
  const vaultFiles = {
    "x.md": [
      "---",
      "title: Apartment X",
      "created: 2024-01-01T00:00:00Z",
      "updated: 2024-01-01T00:00:00Z",
      "type: place",
      "---",
      "[[Vet appointment]] [[Vet appointment]] [[Rowan]]",
    ].join("\n"),
    "vet.md": [
      "---",
      "title: Vet appointment",
      "created: 2024-02-01T00:00:00Z",
      "updated: 2024-02-01T00:00:00Z",
      "type: event",
      "---",
      "[[Apartment X]]",
    ].join("\n"),
    "rowan.md": [
      "---",
      "title: Rowan",
      "created: 2023-06-01T00:00:00Z",
      "updated: 2023-06-01T00:00:00Z",
      "type: person",
      "---",
      "Fluffy.",
    ].join("\n"),
  };

  it("filters by text, type, and date range, sorted by created", async () => {
    const graph = await scanVault(await makeVault(vaultFiles));
    expect(filterNodes(graph, {}).map((n) => n.title)).toEqual([
      "Rowan",
      "Apartment X",
      "Vet appointment",
    ]);
    expect(filterNodes(graph, { type: "event" }).map((n) => n.title)).toEqual([
      "Vet appointment",
    ]);
    expect(filterNodes(graph, { text: "row" }).map((n) => n.title)).toEqual([
      "Rowan",
    ]);
    expect(
      filterNodes(graph, { from: new Date("2024-01-01") }).map((n) => n.title),
    ).toEqual(["Apartment X", "Vet appointment"]);
  });

  it("orders neighborhood by significance with override support", async () => {
    const graph = await scanVault(await makeVault(vaultFiles));
    const hood = neighborhood(graph, "x");
    expect(hood.map((h) => h.node.title)).toEqual([
      "Vet appointment", // 2 mentions + 1 backlink = 3
      "Rowan", // 1
    ]);
    expect(hood[0].strength).toBe(3);

    const overridden = neighborhood(graph, "x", new Map([["rowan", 99]]));
    expect(overridden[0].node.title).toBe("Rowan");
    expect(overridden[0].significance).toBe(99);
  });
});
