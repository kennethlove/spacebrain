# Spacebrain

A personal knowledge graph with a chronological default view. Markdown files
with `[[links]]` become a graph; instead of a force-directed dandelion, the
app shows everything on a timeline first, then re-centers on whatever node you
pick.

## Run locally

```sh
pnpm install
pnpm approve-builds --all   # esbuild needs its install script
pnpm dev                    # prints the local URL (default :5173)
```

Add notes as `.md` files under `vault/` and restart the dev server — the
`import.meta.glob` bundle is fixed at startup, new files are not picked up
live. The repo ships a small sample vault (Rowan, Apartment X, Vet
appointment…).

## Build & test

```sh
pnpm typecheck   # tsc --noEmit
pnpm test        # vitest — parser, filters, layouts, determinism
pnpm build       # vite build → dist/ (static — serve dist/ with any server)
```

Performance check on a big vault: open the app with `?perf=1` — init and
single-paint times land in the page title. Measured: 1k nodes ≈ 58ms init,
10k ≈ 312ms — SVG holds, no canvas renderer needed yet.

## Vault format

One graph node = one Markdown file:

```markdown
---
title: Apartment X
created: 2023-09-15T00:00:00Z
updated: 2024-06-01T00:00:00Z
type: place
tags: [home, move]
---

We moved into apartment X in September 2023. See [[Rowan]] and the
[[Vet appointment]] that came right after.
```

- **Required frontmatter:** `title`, `created`, `updated`. Missing values
  fall back to file mtime and are reported in the parse result.
- **Everything else** in frontmatter is a freeform attribute — filterable
  (`type`, `tags`, date range, title search).
- **Non-markdown assets** (photos, audio) get a sidecar file:
  `photo.jpg.md` with `asset: photo.jpg` in frontmatter. The asset is a node
  exactly like any note; `src/scan.ts` writes missing sidecars from the
  filesystem (ready for the Tauri shell, not wired into the SPA yet).

## How connections work

**Links → edges.** Every `[[Target]]` in a note body is an edge. `Target`
resolves against titles case-insensitively, then against file basenames
(`rowan.md` matches `[[rowan]]`). `[[Target|Label]]` aliases and
`[[Target#heading]]` anchors are accepted; the label/heading is ignored for
resolution. Unresolved targets are counted as dangling and shown in the
status bar.

**Weight = mention count.** Each mention adds 1 — links are not deduplicated.
`[[Vet appointment]]` twice in one note = weight 2. The graph stores directed
edges (`from → to`), so a mutual link is two edges.

**Strength vs. significance** (per selected center, `src/query.ts`):

- **strength** — total mentions between the center and a neighbor, summed
  both directions. Drives **proximity**: stronger tie → smaller orbit radius
  → closer to the center.
- **significance** — score of the neighbor at this center. Defaults to
  strength; an override map (`neighborhood(graph, center, overrides)`) can
  pin explicit values. Drives **elevation**: bigger dot → more important.
  (Override UI is not built yet; the data path supports it.)

**Layout** (`src/center.ts`) is deterministic: neighbors sweep clockwise in
creation-date order around the circle, radius from strength, dot size from
significance. Same data → same picture, no physics simulation. `z` is
reserved in the data model for a future 3D renderer.

## Using the app

- **Timeline (default):** every node on a chronological axis; same-date
  nodes stack into lanes. Filter by title, type, and date range in the
  header. Wheel zooms, drag pans.
- **Center view:** click a node — the view re-centers on it; neighbors
  reposition by strength/significance. Click a neighbor to re-center again,
  or `← all nodes` to return to the full timeline.
- **Detail panel:** click opens content, attributes, and backlinks
  ("Links to here" with weights — click to jump). `[[links]]` in the body
  are clickable.
- **Hover/focus a node:** matching edge highlights and the status bar shows
  the link strength.
- **Keyboard:** nodes are tabbable in layout order; Enter/Space selects,
  visible focus ring. `prefers-reduced-motion` skips the transition
  animation.
- **Deep links:** `?center=<id-or-title>` opens centered on a node (with
  detail panel); `?perf=1` as above.

## Layout

```text
vault/            sample notes (your graph lives here)
src/
  parse.ts        frontmatter + [[link]] extraction
  build.ts        pure graph construction (weighted edges, dangling list)
  query.ts        filters, neighborhood, strength/significance
  timeline.ts     chronological layout (lanes, axis ticks)
  center.ts       center-view layout (sweep, orbit, dot size)
  main.ts         SPA: views, interaction, panel, zoom/pan
  scan.ts         fs-side vault scan + sidecar writer (for the Tauri shell)
test/             vitest suites incl. determinism checks
BRIEF.md          project brief, decisions, task list
```

Not built yet: Tauri executable shell, significance-override UI, 3D view.
