# Spacebrain — Chronological-First Node Graph

## What

A personal knowledge graph in the spirit of Obsidian's backlinks, but with a
different default view. Not the dandelion force layout. Two views:

1. **Timeline view (default).** Every node on a chronological axis, sorted by
   creation date. Filterable by attribute (type, tag, date range, person,
   location, etc.). This is the "everything" view.
2. **Center view (on selection).** Pick a node — a person, tag, location,
   event — and the visualization re-centers on it. Nodes reposition by
   relationship to the center:
   - **Proximity** = relationship strength to the selected node. Stronger
     ties render closer.
   - **Elevation (Y axis)** = significance to the selected node, computed
     from connection count or explicitly assigned. More connections to the
     center = higher.

The mental model: *center of gravity moves.* User story from the audience:
looking for "Rowan's vet appointment shortly after we moved to apartment X" —
select apartment X, the appointment sits near the center, go to it, read the
date. People start from THE THING, not the date.

2D first. Keep the data model and layout math 3D-ready so a later 3D view is a
render-layer swap, not a rewrite.

## Non-goals (v1)

- Real-time collaboration, sync, sharing.
- Full Obsidian-compatible vault import (design for it, build later).
- 3D rendering (2D only; preserve Z in the layout model).
- Automatic NLP link extraction — links come from explicit interlinking.

## Core concepts

- **Node**: a record — note, person, place, event, document. Has creation
  date, type, tags, attributes.
- **Edge**: an interlink between two nodes, with a strength (weight).
- **Center**: the currently selected node. Everything in center view is
  positioned relative to it.
- **Significance**: per-center score. Default = weighted degree toward the
  center; overridable per (center, node) pair by explicit assignment.
- **Filter**: predicate over node attributes, applies in both views.

## Layout model (2D now, 3D later)

Per center, compute for every connected node:

```text
angle  = deterministic placement (hash of node id, or time-ordered sweep)
radius = f(strength)        // stronger -> smaller radius -> closer to center
z      = f(significance)    // reserved for 3D; in 2D maps to visual elevation
                            // (size / vertical offset / opacity ladder)
x, y   = polar → cartesian, y biased by significance in 2D
```

- Unconnected-but-visible nodes stay on the chronological baseline at the
  edges, so the timeline never disappears entirely.
- Deterministic layout: same center + same data = same picture. No live
  physics simulation for correctness — force relaxation only as optional
  polish, seeded, never required.

## Tasks

### 0. Decisions
- [x] Data format: Markdown files with frontmatter, `[[node]]` interlinks.
- [x] App shell: SPA, delivered as a Tauri executable.
- [x] Vocabulary: freeform. Settings define which fields are required;
      anything beyond them is optional extra. Minimum required fields:
      `created` (datetime), `updated` (datetime), `title`.
- [x] Non-markdown assets: sidecar (`photo.jpg.md`) + on-scan auto-generate.
  Every graph node is one Markdown file. Scan step writes missing sidecars
  (`created` from EXIF/mtime, `title` from filename); existing sidecars
  skipped. Attached media inside notes stays media, never a node.

### Non-markdown assets

Two behaviors needed:

1. **Attached media** — a photo inside a note (`![](photo.jpg)` or
   `assets:` frontmatter). Stays media of that note: shown in the detail
   panel, never a graph node itself. This covers the common case.
2. **Standalone asset as a node** — a photograph or audio clip that belongs
   to the graph on its own. Option A: sidecar file `photo.jpg.md` with
   frontmatter (`created`, `updated`, `title`, `asset: photo.jpg`); the
   asset becomes a node exactly like any note. Option B: first-class asset
   type parsed from the file itself (EXIF date, audio duration) — richer
   defaults but a second schema and a second parser path.

**Recommendation: Option A (sidecar).** One rule holds the whole system:
*every graph node is one Markdown file.* Assets need no new parser, no new
schema; metadata comes from the sidecar like any other note. Missing
required fields fall back to file mtime / EXIF where available. Option B can
layer on later if sidecar writing proves annoying.

### 1. Data layer
- [x] Node/edge schema: id, title, type, created date, tags, attributes,
      outgoing links with weights.
- [x] Parser: ingest source files, extract `[[links]]`, resolve to edges.
- [x] Query API: list nodes, filter by predicate, get neighborhood of a node
      with strengths, compute significance scores.

### 2. Timeline view
- [x] Chronological axis, nodes placed by creation date.
- [x] Collision handling for same-date nodes (stack / jitter lanes).
- [x] Filter panel: type, tag, date range, free-text. Filters update in place.
- [x] Zoom + pan along the timeline.

### 3. Center view
- [x] Select node → transition timeline layout into center layout.
- [x] Strength-to-radius mapping + significance-to-elevation mapping.
- [x] Transition animation between views (node positions interpolate, no
      teleport).
- [x] Breadcrumb / "return to full timeline" control.
- [ ] Explicit significance override UI (per center, per node).
      Deferred: `neighborhood()` accepts an override map; UI lands with
      detail-panel controls in a later pass.

### 4. Node interaction
- [x] Click node → detail panel (content, backlinks, dates, attributes).
- [x] Re-center on any node from detail panel.
- [x] Hover: highlight edges + strength readout.

### 5. Polish & verification
- [x] Performance pass: 1k/10k nodes, canvas/WebGL renderer if SVG chokes.
      Measured, SVG holds: 1,005 nodes init 57.6ms / paint 1.7ms;
      10,005 nodes init 311.9ms / paint 17.7ms (`?perf=1`). No canvas
      needed; label culling is the lever if animation janks later.
- [x] Deterministic layout tests (same input = same coordinates).
      `test/determinism.test.ts`: reversed file order → identical timeline
      and center coordinates (id tie-breaks added to sorts).
- [x] Reduced-motion fallback for view transitions.
- [x] Accessibility: keyboard navigation of nodes, focus states, contrast
      audit. (ux_audit passes; `role=button` + aria-label on nodes,
      aria-live status, `:focus-visible` on nodes.)

## Suggested build order

Decisions → data layer → timeline view → center view → interaction →
polish. Timeline first: it is the default screen and exercises the full
schema. Center view depends on the neighborhood/strength queries from the
data layer, nothing else.
