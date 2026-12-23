// WHY: vite — dev server + TS bundling for the SPA; stdlib has neither.
import { buildGraph } from "./build.js";
import { filterNodes, type Filter } from "./query.js";
import { layoutTimeline } from "./timeline.js";
import type { Graph } from "./types.js";

const SVG_NS = "http://www.w3.org/2000/svg";
const LANE_THRESHOLD = 36;
const LANE_HEIGHT = 30;
const AXIS_Y = 70;
const BASE_WIDTH = 1600;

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

let selectedId: string | null = null;
// Axis at ~45% viewport height: content centered, no dead zone at the bottom.
let transform = { x: 0, y: Math.round(window.innerHeight * 0.45) - AXIS_Y, k: 1 };

async function loadGraph(): Promise<Graph> {
  const entries = Object.entries(rawFiles).map(([path, raw]) => ({
    path: path.replace(/^\/vault\//, ""),
    raw,
    mtime: new Date(0),
  }));
  return buildGraph(entries);
}

function currentFilter(): Filter {
  const type = typeSelect.value;
  const from = fromInput.value ? new Date(`${fromInput.value}T00:00:00`) : undefined;
  const to = toInput.value ? new Date(`${toInput.value}T23:59:59`) : undefined;
  return { text: textInput.value || undefined, type: type || undefined, from, to };
}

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

function render(graph: Graph): void {
  const nodes = filterNodes(graph, currentFilter());
  const width = Math.max(BASE_WIDTH, nodes.length * 40);
  const { placed, ticks, min, max } = layoutTimeline(nodes, {
    width,
    laneThreshold: LANE_THRESHOLD,
    laneHeight: LANE_HEIGHT,
    padding: 60,
  });

  svg.replaceChildren();
  const root = el("g", {
    transform: `translate(${transform.x} ${transform.y}) scale(${transform.k})`,
  });

  root.append(
    el("line", { class: "axis", x1: 0, y1: AXIS_Y, x2: width, y2: AXIS_Y }),
  );
  for (const tick of ticks) {
    root.append(
      el("line", { class: "tick-line", x1: tick.x, y1: AXIS_Y - 8, x2: tick.x, y2: AXIS_Y }),
      el(
        "text",
        { class: "tick-label", x: tick.x, y: AXIS_Y - 14, "text-anchor": "middle" },
        tick.label,
      ),
    );
  }

  for (const { node, x, lane } of placed) {
    const y = AXIS_Y + 20 + lane * LANE_HEIGHT;
    const circle = el("circle", {
      class: node.id === selectedId ? "node selected" : "node",
      cx: x,
      cy: y,
      r: 7,
      tabindex: "0",
      "data-id": node.id,
    });
    circle.append(el("title", {}, `${node.title} — ${node.created.toLocaleDateString()}`));
    const label = el(
      "text",
      { class: "node-label", x, y: y + 20, "text-anchor": "middle" },
      node.title.length > 22 ? `${node.title.slice(0, 21)}…` : node.title,
    );
    circle.addEventListener("click", () => {
      selectedId = node.id;
      render(graph);
      status.textContent = `${nodes.length} nodes · selected: ${node.title}`;
    });
    root.append(circle, label);
  }

  svg.append(root);
  const range =
    min.getTime() === max.getTime()
      ? min.toLocaleDateString()
      : `${min.toLocaleDateString()} → ${max.toLocaleDateString()}`;
  status.textContent = `${nodes.length} nodes · ${range}${
    graph.dangling.length ? ` · ${graph.dangling.length} dangling links` : ""
  }`;
}

function applyTransform(): void {
  const root = svg.querySelector("g");
  root?.setAttribute(
    "transform",
    `translate(${transform.x} ${transform.y}) scale(${transform.k})`,
  );
}

function wireInteraction(graph: Graph): void {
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
    input.addEventListener("input", () => render(graph));
  }
}

async function main(): Promise<void> {
  const graph = await loadGraph();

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

  wireInteraction(graph);
  render(graph);
}

void main();
