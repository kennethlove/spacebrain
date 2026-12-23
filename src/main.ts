// WHY: vite — dev server + TS bundling for the SPA; stdlib has neither.
import { buildGraph } from "./build.js";
import { layoutCenter, type Neighbor } from "./center.js";
import { filterNodes, neighborhood, type Filter } from "./query.js";
import { layoutTimeline } from "./timeline.js";
import type { Graph } from "./types.js";

const SVG_NS = "http://www.w3.org/2000/svg";
const LANE_THRESHOLD = 36;
const LANE_HEIGHT = 30;
const AXIS_Y = 70;
const CENTER_X = 800;
const BASE_WIDTH = 1600;
const ANIM_MS = 360;

type Mode = { kind: "timeline" } | { kind: "center"; centerId: string };

interface Dot {
  id: string;
  x: number;
  y: number;
  r: number;
  label: string;
}

interface EdgeDef {
  from: string;
  to: string;
  strength: number;
  maxStrength: number;
}

interface Layout {
  dots: Map<string, Dot>;
  edges: EdgeDef[];
  ticks: { x: number; label: string }[];
  axisWidth: number;
}

const rawFiles = import.meta.glob<string>("/vault/**/*.md", {
  query: "?raw",
  import: "default",
  eager: true,
});

function must<T extends Element>(selector: string): T {
  const found = document.querySelector<T>(selector);
  if (!found) throw new Error(`missing element: ${selector}`);
  return found;
}

const svg = must<SVGSVGElement>("#svg");
const view = must<HTMLDivElement>("#view");
const status = must<HTMLSpanElement>("#status");
const textInput = must<HTMLInputElement>("#filter-text");
const typeSelect = must<HTMLSelectElement>("#filter-type");
const fromInput = must<HTMLInputElement>("#filter-from");
const toInput = must<HTMLInputElement>("#filter-to");
const allButton = must<HTMLButtonElement>("#all-btn");
const detail = must<HTMLElement>("#detail");
const detailTitle = must<HTMLElement>("#detail-title");
const detailMeta = must<HTMLElement>("#detail-meta");
const detailBody = must<HTMLElement>("#detail-body");
const detailBacklinksLabel = must<HTMLElement>("#detail-backlinks-label");
const detailBacklinks = must<HTMLElement>("#detail-backlinks");
const detailClose = must<HTMLButtonElement>("#detail-close");

const BODY_LINK_RE = /\[\[([^\[\]|#]+)(?:#[^\[\]|]*)?(?:\|([^\[\]]+))?\]\]/g;
let baseStatus = "";

let graph: Graph;
let mode: Mode = { kind: "timeline" };
let selectedId: string | null = null;
const transform = { x: 0, y: Math.round(window.innerHeight * 0.45) - AXIS_Y, k: 1 };

const root = document.createElementNS(SVG_NS, "g");
const axisGroup = document.createElementNS(SVG_NS, "g");
const edgeGroup = document.createElementNS(SVG_NS, "g");
const nodeGroup = document.createElementNS(SVG_NS, "g");
root.append(axisGroup, edgeGroup, nodeGroup);
svg.append(root);

const dotEls = new Map<string, { circle: SVGCircleElement; label: SVGTextElement }>();
let domOrder: string[] = [];
let currentDots = new Map<string, Dot>();
let animation: number | null = null;

function el<K extends keyof SVGElementTagNameMap>(
  name: K,
  attrs: Record<string, string | number>,
  text?: string,
): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG_NS, name);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
  if (text !== undefined) node.textContent = text;
  return node;
}

function currentFilter(): Filter {
  const type = typeSelect.value;
  const from = fromInput.value ? new Date(`${fromInput.value}T00:00:00`) : undefined;
  const to = toInput.value ? new Date(`${toInput.value}T23:59:59`) : undefined;
  return { text: textInput.value || undefined, type: type || undefined, from, to };
}

function setStatus(text: string): void {
  baseStatus = text;
  status.textContent = text;
}

function resolveTarget(param: string): string | null {
  if (graph.nodes.has(param)) return param;
  const lower = param.toLowerCase();
  for (const node of graph.nodes.values()) {
    if (node.title.toLowerCase() === lower) return node.id;
  }
  return null;
}

function renderAttribute(value: unknown): string {
  if (Array.isArray(value)) return value.join(", ");
  if (typeof value === "object" && value !== null) return JSON.stringify(value);
  return String(value);
}

function openDetail(id: string): void {
  const node = graph.nodes.get(id);
  if (!node) return;
  detailTitle.textContent = node.title;

  detailMeta.replaceChildren();
  const dl = document.createElement("dl");
  const addRow = (key: string, value: string): void => {
    const dt = document.createElement("dt");
    dt.textContent = key;
    const dd = document.createElement("dd");
    dd.textContent = value;
    dl.append(dt, dd);
  };
  addRow("created", node.created.toLocaleString());
  addRow("updated", node.updated.toLocaleString());
  for (const [key, value] of Object.entries(node.attributes)) {
    addRow(key, renderAttribute(value));
  }
  detailMeta.append(dl);

  detailBody.replaceChildren();
  detailBody.hidden = node.body.trim() === "";
  let last = 0;
  for (const match of node.body.matchAll(BODY_LINK_RE)) {
    const index = match.index ?? 0;
    detailBody.append(document.createTextNode(node.body.slice(last, index)));
    const target = resolveTarget((match[1] ?? "").trim());
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = match[2] ?? match[1] ?? "";
    if (target) button.addEventListener("click", () => activate(target));
    else button.disabled = true;
    detailBody.append(button);
    last = index + match[0].length;
  }
  detailBody.append(document.createTextNode(node.body.slice(last)));

  const backs = [...graph.edges.values()].filter((edge) => edge.to === id);
  detailBacklinksLabel.hidden = backs.length === 0;
  detailBacklinks.replaceChildren();
  for (const edge of backs) {
    const source = graph.nodes.get(edge.from);
    if (!source) continue;
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = `${source.title} ×${edge.weight}`;
    button.addEventListener("click", () => activate(edge.from));
    detailBacklinks.append(button);
  }

  detail.hidden = false;
}

function hover(id: string | null): void {
  for (const line of edgeGroup.querySelectorAll(".edge.hot")) line.classList.remove("hot");
  status.textContent = baseStatus;
  if (!id || mode.kind !== "center") return;
  if (id === mode.centerId) {
    for (const line of edgeGroup.querySelectorAll(".edge")) line.classList.add("hot");
    return;
  }
  for (const line of edgeGroup.querySelectorAll<SVGLineElement>(".edge")) {
    if (line.dataset.neighbor !== id) continue;
    line.classList.add("hot");
    const neighbor = graph.nodes.get(id);
    if (neighbor) status.textContent = `${baseStatus} · ${neighbor.title} ×${line.dataset.strength}`;
    return;
  }
}

function timelineLayout(): Layout {
  const nodes = filterNodes(graph, currentFilter());
  const width = Math.max(BASE_WIDTH, nodes.length * 40);
  const { placed, ticks, min, max } = layoutTimeline(nodes, {
    width,
    laneThreshold: LANE_THRESHOLD,
    laneHeight: LANE_HEIGHT,
    padding: 60,
  });

  const dots = new Map<string, Dot>();
  for (const { node, x, lane } of placed) {
    dots.set(node.id, {
      id: node.id,
      x,
      y: AXIS_Y + 20 + lane * LANE_HEIGHT,
      r: 7,
      label: node.title,
    });
  }

  const range =
    min.getTime() === max.getTime()
      ? min.toLocaleDateString()
      : `${min.toLocaleDateString()} → ${max.toLocaleDateString()}`;
  setStatus(`${nodes.length} nodes · ${range}${
    graph.dangling.length ? ` · ${graph.dangling.length} dangling links` : ""
  }`);
  return { dots, edges: [], ticks, axisWidth: width };
}

function centerLayout(centerId: string): Layout {
  const center = graph.nodes.get(centerId);
  if (!center) return timelineLayout();

  const visible = new Set(filterNodes(graph, currentFilter()).map((n) => n.id));
  const neighbors: Neighbor[] = neighborhood(graph, centerId)
    .filter((h) => visible.has(h.node.id))
    .map((h) => ({
      id: h.node.id,
      title: h.node.title,
      created: h.node.created,
      strength: h.strength,
      significance: h.significance,
    }));

  const placed = layoutCenter(neighbors, {
    cx: CENTER_X,
    cy: AXIS_Y,
    rMin: 90,
    rMax: 300,
    dotMin: 6,
    dotMax: 16,
  });

  const dots = new Map<string, Dot>();
  dots.set(center.id, {
    id: center.id,
    x: CENTER_X,
    y: AXIS_Y,
    r: 14,
    label: center.title,
  });
  const maxStrength = Math.max(...placed.map((p) => p.strength), 1);
  const edges: EdgeDef[] = [];
  for (const p of placed) {
    dots.set(p.id, { id: p.id, x: p.x, y: p.y, r: p.r, label: p.title });
    edges.push({ from: center.id, to: p.id, strength: p.strength, maxStrength });
  }

  setStatus(`centered on ${center.title} · ${placed.length} related`);
  return { dots, edges, ticks: [], axisWidth: BASE_WIDTH };
}

function computeLayout(): Layout {
  return mode.kind === "timeline" ? timelineLayout() : centerLayout(mode.centerId);
}

function paint(dots: Map<string, Dot>, layout: Layout): void {
  // Axis (timeline mode only).
  axisGroup.replaceChildren();
  if (mode.kind === "timeline") {
    axisGroup.append(
      el("line", { class: "axis", x1: 0, y1: AXIS_Y, x2: layout.axisWidth, y2: AXIS_Y }),
    );
    for (const tick of layout.ticks) {
      axisGroup.append(
        el("line", { class: "tick-line", x1: tick.x, y1: AXIS_Y - 8, x2: tick.x, y2: AXIS_Y }),
        el(
          "text",
          { class: "tick-label", x: tick.x, y: AXIS_Y - 14, "text-anchor": "middle" },
          tick.label,
        ),
      );
    }
  }

  // Edges.
  edgeGroup.replaceChildren();
  for (const edge of layout.edges) {
    const from = dots.get(edge.from);
    const to = dots.get(edge.to);
    if (!from || !to) continue;
    edgeGroup.append(
      el("line", {
        class: "edge",
        "data-neighbor": edge.to,
        "data-strength": edge.strength,
        x1: from.x,
        y1: from.y,
        x2: to.x,
        y2: to.y,
        "stroke-opacity": 0.15 + 0.55 * (edge.strength / edge.maxStrength),
      }),
    );
  }

  // Dots: create/update/remove persistent elements.
  const live = new Set<string>();
  for (const [id, dot] of dots) {
    live.add(id);
    let els = dotEls.get(id);
    if (!els) {
      const circle = el("circle", {
        class: "node",
        tabindex: "0",
        role: "button",
        "data-id": id,
        "aria-label": `${dot.label} — open`,
      });
      circle.addEventListener("click", () => activate(id));
      circle.addEventListener("pointerenter", () => hover(id));
      circle.addEventListener("pointerleave", () => hover(null));
      circle.addEventListener("focus", () => hover(id));
      circle.addEventListener("blur", () => hover(null));
      circle.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          activate(id);
        }
      });
      const label = el("text", { class: "node-label" });
      nodeGroup.append(circle, label);
      els = { circle, label };
      dotEls.set(id, els);
    }
    const tooltip = els.circle.querySelector("title");
    if (tooltip) tooltip.textContent = `${dot.label} — click to center`;
    else els.circle.append(el("title", {}, `${dot.label} — click to center`));
    const isCenter = mode.kind === "center" && id === mode.centerId;
    els.circle.setAttribute("class", id === selectedId || isCenter ? "node selected" : "node");
    els.circle.setAttribute("cx", String(dot.x));
    els.circle.setAttribute("cy", String(dot.y));
    els.circle.setAttribute("r", String(dot.r));
    els.label.setAttribute("x", String(dot.x));
    els.label.setAttribute("y", String(dot.y + dot.r + 14));
    els.label.setAttribute("text-anchor", "middle");
    els.label.setAttribute("font-size", isCenter ? "13" : "10");
    els.label.textContent = dot.label.length > 24 ? `${dot.label.slice(0, 23)}…` : dot.label;
  }
  for (const [id, els] of dotEls) {
    if (!live.has(id)) {
      els.circle.remove();
      els.label.remove();
      dotEls.delete(id);
    }
  }

  // Tab order follows DOM order: keep nodeGroup in layout order (chronological
  // in timeline; center first, then chronological sweep in center view).
  // Reorder only when the order actually changed — not per animation frame.
  syncDomOrder(dots);
}

function syncDomOrder(dots: Map<string, Dot>): void {
  const order = [...dots.keys()];
  let same = order.length === domOrder.length;
  if (same) {
    for (let i = 0; i < order.length; i++) {
      if (order[i] !== domOrder[i]) {
        same = false;
        break;
      }
    }
  }
  if (!same) {
    for (const id of order) {
      const els = dotEls.get(id);
      if (els) nodeGroup.append(els.circle, els.label);
    }
    domOrder = order;
  }
}

function animateTo(layout: Layout): void {
  if (animation !== null) cancelAnimationFrame(animation);
  const target = layout.dots;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const start = new Map(currentDots);

  if (reduced || start.size === 0) {
    currentDots = new Map(target);
    paint(currentDots, layout);
    return;
  }

  const t0 = performance.now();
  const step = (now: number): void => {
    const t = Math.min(1, (now - t0) / ANIM_MS);
    const ease = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
    const frame = new Map<string, Dot>();
    for (const [id, to] of target) {
      const from = start.get(id) ?? to;
      frame.set(id, {
        id,
        x: from.x + (to.x - from.x) * ease,
        y: from.y + (to.y - from.y) * ease,
        r: from.r + (to.r - from.r) * ease,
        label: to.label,
      });
    }
    currentDots = frame;
    paint(frame, layout);
    if (t < 1) animation = requestAnimationFrame(step);
    else animation = null;
  };
  animation = requestAnimationFrame(step);
}

function refresh(): void {
  animateTo(computeLayout());
}

function activate(id: string): void {
  selectedId = id;
  if (mode.kind === "timeline") {
    mode = { kind: "center", centerId: id };
  } else if (id !== mode.centerId) {
    mode = { kind: "center", centerId: id };
  }
  syncBreadcrumb();
  openDetail(id);
  refresh();
}

function toTimeline(): void {
  mode = { kind: "timeline" };
  syncBreadcrumb();
  refresh();
}

function syncBreadcrumb(): void {
  allButton.hidden = mode.kind === "timeline";
  allButton.disabled = mode.kind === "timeline";
}

function applyTransform(): void {
  root.setAttribute(
    "transform",
    `translate(${transform.x} ${transform.y}) scale(${transform.k})`,
  );
}

function wireInteraction(): void {
  view.addEventListener(
    "wheel",
    (event) => {
      event.preventDefault();
      const factor = Math.pow(1.0015, -event.deltaY);
      const k = Math.min(8, Math.max(0.1, transform.k * factor));
      const rect = view.getBoundingClientRect();
      const cx = event.clientX - rect.left;
      const cy = event.clientY - rect.top;
      transform.x = cx - ((cx - transform.x) * k) / transform.k;
      transform.y = cy - ((cy - transform.y) * k) / transform.k;
      transform.k = k;
      applyTransform();
    },
    { passive: false },
  );

  let drag: { startX: number; startY: number; origX: number; origY: number } | null = null;
  view.addEventListener("pointerdown", (event) => {
    if ((event.target as Element).closest(".node")) return;
    drag = {
      startX: event.clientX,
      startY: event.clientY,
      origX: transform.x,
      origY: transform.y,
    };
    view.classList.add("dragging");
    view.setPointerCapture(event.pointerId);
  });
  view.addEventListener("pointermove", (event) => {
    if (!drag) return;
    transform.x = drag.origX + (event.clientX - drag.startX);
    transform.y = drag.origY + (event.clientY - drag.startY);
    applyTransform();
  });
  view.addEventListener("pointerup", () => {
    drag = null;
    view.classList.remove("dragging");
  });

  for (const input of [textInput, typeSelect, fromInput, toInput]) {
    input.addEventListener("input", refresh);
  }
  allButton.addEventListener("click", toTimeline);
  detailClose.addEventListener("click", () => {
    detail.hidden = true;
  });
}

async function loadGraph(): Promise<Graph> {
  const entries = Object.entries(rawFiles).map(([path, raw]) => ({
    path: path.replace(/^\/vault\//, ""),
    raw,
    mtime: new Date(0),
  }));
  return buildGraph(entries);
}

async function main(): Promise<void> {
  const perf = new URLSearchParams(window.location.search).has("perf");
  const t0 = performance.now();
  graph = await loadGraph();

  const types = new Set<string>();
  for (const node of graph.nodes.values()) {
    const type = node.attributes.type;
    if (typeof type === "string") types.add(type);
  }
  for (const type of [...types].sort((a, b) => a.localeCompare(b))) {
    const option = document.createElement("option");
    option.value = type;
    option.textContent = type;
    typeSelect.append(option);
  }

  const deepLink = new URLSearchParams(window.location.search).get("center");
  if (deepLink) {
    const resolved = resolveTarget(deepLink);
    if (resolved) {
      mode = { kind: "center", centerId: resolved };
      openDetail(resolved);
    }
  }
  syncBreadcrumb();
  wireInteraction();
  applyTransform();
  refresh();
  if (perf) {
    // WHY: opt-in (?perf=1) measurement hook for the brief's 1k/10k pass;
    // silent unless requested. Title mirrors the log so headless
    // `--dump-dom` can read it when console capture is unavailable.
    const layout0 = computeLayout();
    const tPaint = performance.now();
    paint(layout0.dots, layout0);
    const line = `perf init=${(performance.now() - t0).toFixed(1)}ms paint=${(
      performance.now() - tPaint
    ).toFixed(1)}ms nodes=${graph.nodes.size} dots=${layout0.dots.size}`;
    console.log(line);
    document.title = line;
  }
}

void main();
