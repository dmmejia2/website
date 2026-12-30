/** Version C page: Version A's look and globe video, with Version B's ledger, dialog, chapters and recap. */
import "./fusion.css";
import { geoGraticule10, geoNaturalEarth1, geoPath } from "d3-geo";
import { buildTrip, importFile, withUniqueIds, type TripInput } from "./importer";
import { airportOptions, describePlace, loadPlaces, resolvePlace } from "./places";
import { loadMap, MODE_COLOR, WrapRenderer, type CameraMode, type Length, type MapData } from "./renderer";
import { chapterHold } from "./chapters";
import { FusionRenderer, FUSION_CHAPTERS } from "./renderer-c";
import { DEFAULT_CARDS, DEFAULT_RECEIPT, FACT_GROUPS, FACTS, FACTS_BY_ID, resolveFacts } from "./facts";
import { JournalRenderer } from "./renderer-journal";
import { sampleInputs } from "./sample";
import { computeStats, dist, fmtDate, fmtDist, fmtHours, fmtInt, MONTHS, setUnits, unitWords, type Units, type WrapStats } from "./stats";
import { buildSnapshot, discardStoredTravel, downloadSnapshot, matchesFrozen, parseSettings, readSnapshotFile, scoredKey, type FrozenRecap, type ParsedSnapshot, type SnapshotSettings } from "./snapshot";
import { airlineBadgeHtml, preloadAirlineLogos } from "./airlines";
import { MODE_LABEL, MODES, shortCode, type Mode, type RowIssue, type Trip } from "./types";
import { COLUMNS, downloadWorkbook } from "./workbook";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Anything the player can drive: Fusion (A+B), Globe (A) or Journal (B). */
interface VideoRenderer {
  readonly W: number;
  readonly H: number;
  readonly duration: number;
  readonly posterTime: number;
  readonly chapters: { label: string; start: number }[];
  render(ctx: CanvasRenderingContext2D, time: number): void;
  renderReceipt?(ctx: CanvasRenderingContext2D): void;
  legStart(tripId: string): number | null;
}
type Style = "fusion" | "globe" | "journal";

/* ---------------- Customization (this visit only — Save to Excel or a session file keeps it) ---------------- */

const RECAP_SECTIONS: [string, string][] = [
  ["persona", "Travel personality banner"],
  ["figures", "Big numbers"],
  ["highlights", "Highlight cards"],
  ["map", "Route map"],
  ["board", "Departure board"],
  ["months", "Months, calendar & travel mix"],
  ["facts", "Fast facts receipt"],
  ["stamps", "Passport stamps"],
  ["rankings", "Top carriers, routes & vehicles"],
];

type Sort = "date" | "date-desc" | "distance" | "duration" | "mode";

interface Prefs {
  receipt: string[];
  cards: string[];
  /** null = follow the Length preset. */
  chapters: Record<string, boolean> | null;
  /** Chapter id → 0.7 shorter, 1 usual, 1.5 longer. Missing means usual. */
  chapterHolds: Record<string, number>;
  sections: Record<string, boolean>;
  modes: Partial<Record<Mode, boolean>>;
  home: string;
  units: Units;
  tagline: string;
  showPass: boolean;
  showHeader: boolean;
  showLogos: boolean;
  showPhase: boolean;
  showContrail: boolean;
  showLabels: boolean;
  showPastRoutes: boolean;
  sort: Sort;
  // Edition settings, so the page comes back the way you left it.
  name?: string;
  size?: [number, number];
  length?: Length;
  pace?: number;
  camera?: CameraMode;
  style?: Style;
}

const defaultPrefs = (): Prefs => ({
  receipt: [...DEFAULT_RECEIPT],
  cards: [...DEFAULT_CARDS],
  chapters: null,
  chapterHolds: {},
  sections: Object.fromEntries(RECAP_SECTIONS.map(([id]) => [id, true])),
  modes: {},
  home: "",
  units: "mi",
  tagline: "Year in travel",
  showPass: true,
  showHeader: true,
  showLogos: true,
  showPhase: true,
  showContrail: true,
  showLabels: true,
  showPastRoutes: true,
  sort: "date",
});

let prefs: Prefs = defaultPrefs();

/** Reflect state in the Edition chips (after restoring saved settings). */
function syncEditionControls() {
  const press = (id: string, v: string) =>
    $(id)
      .querySelectorAll<HTMLButtonElement>("button[data-v]")
      .forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.v === v)));
  press("opt-format", state.size.join("x"));
  press("opt-length", state.length);
  press("opt-pace", String(state.pace));
  press("opt-camera", state.camera);
  press("opt-style", state.style);
  $<HTMLInputElement>("opt-name").value = state.name;
  $<HTMLSelectElement>("opt-sort").value = prefs.sort;
}

const state = {
  trips: [] as Trip[],
  year: "",
  name: "Daniel",
  size: [1080, 1920] as [number, number],
  length: "standard" as Length,
  pace: 0.5,
  camera: "route" as CameraMode,
  modeFilter: "all" as Mode | "all",
  search: "",
  style: "fusion" as Style,
  view: "tickets" as "tickets" | "table",
};

let map: MapData | null = null;
let renderer: VideoRenderer | null = null;
let stats: WrapStats | null = null;
let playing = false;
let playhead = 0;
let lastTick = 0;
let exportAbort: AbortController | null = null;
let touched = false;
let lastChapter = -1;
const isMobile = () => window.matchMedia("(max-width: 760px)").matches;

/** Edition settings fold away on phones so the preview and Download stay close together. */
function wireEditionToggle() {
  const card = $("edition");
  const btn = $<HTMLButtonElement>("edition-toggle");
  const set = (open: boolean) => {
    card.classList.toggle("is-collapsed", !open);
    btn.setAttribute("aria-expanded", String(open));
    btn.textContent = open ? "Hide settings" : "Show settings";
  };
  set(!isMobile());
  btn.addEventListener("click", () => set(card.classList.contains("is-collapsed")));
}

/** Saved recap from a session file. Used instead of computeStats while the view still matches. */
let frozen: FrozenRecap | null = null;

function excludedModes(): Mode[] {
  return MODES.filter((m) => prefs.modes[m] === false);
}

function editionSettings(): SnapshotSettings {
  return {
    page: "c",
    year: state.year,
    name: state.name,
    size: state.size,
    length: state.length,
    pace: state.pace,
    camera: state.camera,
    modeFilter: state.modeFilter,
    style: state.style,
    view: state.view,
    sort: prefs.sort,
    receipt: [...prefs.receipt],
    cards: [...prefs.cards],
    chapters: prefs.chapters ? { ...prefs.chapters } : null,
    chapterHolds: { ...prefs.chapterHolds },
    sections: { ...prefs.sections },
    modes: { ...prefs.modes },
    home: prefs.home,
    units: prefs.units,
    tagline: prefs.tagline,
    showPass: prefs.showPass,
    showHeader: prefs.showHeader,
    showLogos: prefs.showLogos,
    showPhase: prefs.showPhase,
    showContrail: prefs.showContrail,
    showLabels: prefs.showLabels,
    showPastRoutes: prefs.showPastRoutes,
  };
}

function applyEdition(s: SnapshotSettings) {
  state.year = s.year;
  state.name = s.name;
  state.size = s.size;
  state.length = s.length;
  state.pace = s.pace;
  state.camera = s.camera;
  state.modeFilter = s.modeFilter;
  if (s.style) state.style = s.style;
  if (s.view) state.view = s.view;
  if (s.sort) prefs.sort = s.sort;
  if (s.units) prefs.units = s.units;
  if (s.tagline != null) prefs.tagline = s.tagline;
  if (typeof s.showPass === "boolean") prefs.showPass = s.showPass;
  if (typeof s.showHeader === "boolean") prefs.showHeader = s.showHeader;
  if (typeof s.showLogos === "boolean") prefs.showLogos = s.showLogos;
  if (typeof s.showPhase === "boolean") prefs.showPhase = s.showPhase;
  if (typeof s.showContrail === "boolean") prefs.showContrail = s.showContrail;
  if (typeof s.showLabels === "boolean") prefs.showLabels = s.showLabels;
  if (typeof s.showPastRoutes === "boolean") prefs.showPastRoutes = s.showPastRoutes;
  if (s.home != null) prefs.home = s.home;
  if (s.receipt) prefs.receipt = s.receipt.filter((id) => FACTS_BY_ID.has(id));
  if (s.cards) prefs.cards = s.cards.filter((id) => FACTS_BY_ID.has(id));
  if (s.chapters === null) prefs.chapters = null;
  else if (s.chapters) {
    const chapters: Record<string, boolean> = {};
    for (const chapter of FUSION_CHAPTERS) {
      if (typeof s.chapters[chapter.id] === "boolean") chapters[chapter.id] = s.chapters[chapter.id];
    }
    prefs.chapters = chapters;
  }
  prefs.chapterHolds = {};
  if (s.chapterHolds) {
    for (const chapter of FUSION_CHAPTERS) {
      const hold = chapterHold(chapter.id, s.chapterHolds);
      if (hold !== 1) prefs.chapterHolds[chapter.id] = hold;
    }
  }
  if (s.sections) {
    for (const [id] of RECAP_SECTIONS) {
      if (typeof s.sections[id] === "boolean") prefs.sections[id] = s.sections[id];
    }
  }
  if (s.modes) {
    prefs.modes = {};
    for (const mode of MODES) {
      if (typeof s.modes[mode] === "boolean") prefs.modes[mode] = s.modes[mode];
    }
  }
  setUnits(prefs.units);
}

function restoreSession(parsed: ParsedSnapshot): boolean {
  applyEdition(parsed.settings);
  frozen = { key: scoredKey(parsed.scored), stats: parsed.stats };
  setTrips(parsed.trips, true);
  syncEditionControls();
  return stats === parsed.stats;
}

/* ---------------- Toast ---------------- */

let toastTimer = 0;
function toast(html: string, kind: "ok" | "warn" | "error" = "ok", sticky = false) {
  const el = $("toast");
  el.innerHTML = `<div>${html}</div><button type="button" class="c-toast-x" aria-label="Dismiss">×</button>`;
  el.className = `c-toast c-toast-${kind}`;
  el.hidden = false;
  el.querySelector("button")!.addEventListener("click", () => (el.hidden = true));
  clearTimeout(toastTimer);
  if (!sticky) toastTimer = window.setTimeout(() => (el.hidden = true), 6000);
}

const issuesHtml = (issues: RowIssue[]) =>
  issues.length
    ? `<details><summary>${issues.length} row${issues.length === 1 ? "" : "s"} skipped</summary><ul>${issues
        .slice(0, 10)
        .map((i) => `<li>Row ${i.row}: ${esc(i.message)}</li>`)
        .join("")}</ul></details>`
    : "";

/* ---------------- Data ---------------- */

const yearsOf = (trips: Trip[]) => [...new Set(trips.map((t) => t.date.slice(0, 4)))].sort();

function setTrips(trips: Trip[], replace: boolean) {
  state.trips = (replace ? trips : [...state.trips, ...trips]).sort((a, b) => (a.date + (a.departTime ?? "")).localeCompare(b.date + (b.departTime ?? "")));
  const years = yearsOf(state.trips);
  if (state.year !== "all" && !years.includes(state.year)) state.year = years[years.length - 1] ?? "all";
  refresh();
}

async function handleFile(file: File) {
  toast(`Reading <b>${esc(file.name)}</b>…`, "ok", true);
  try {
    const session = await readSnapshotFile(file);
    if (session) {
      const replace = !state.trips.length || confirm(`Replace your ${state.trips.length} trips? Cancel adds these to them.`);
      if (!replace) {
        frozen = null;
        setTrips(withUniqueIds(state.trips, session.trips), false);
        toast(`Added <b>${session.trips.length}</b> trips from <b>${esc(file.name)}</b>. The recap was recalculated because the lists were merged.`);
      } else {
        const kept = restoreSession(session);
        toast(
          kept
            ? `Restored <b>${session.trips.length}</b> trips from <b>${esc(file.name)}</b>. Places and recap numbers were kept as saved, so nothing was recalculated.`
            : `Restored <b>${session.trips.length}</b> trips from <b>${esc(file.name)}</b>. Places were kept as saved. This view needed a fresh recap.`
        );
      }
      return;
    }
    await loadPlaces();
    const res = await importFile(file);
    if (!res.trips.length) {
      toast(`No trips found in <b>${esc(file.name)}</b>.${issuesHtml(res.issues)}`, "error", true);
      return;
    }
    const replace = !state.trips.length || confirm(`Replace your ${state.trips.length} trips? Cancel adds these to them.`);
    const saved = replace ? parseSettings(res.settings) : null;
    if (saved) {
      frozen = null;
      applyEdition(saved);
    }
    setTrips(res.trips, replace);
    if (saved) syncEditionControls();
    toast(`Imported <b>${res.trips.length}</b> trips from <b>${esc(file.name)}</b>${saved ? " with the saved choices" : ""}.${issuesHtml(res.issues)}`, res.issues.length ? "warn" : "ok", !!res.issues.length);
  } catch (e) {
    toast(esc((e as Error).message || "That file couldn't be read."), "error", true);
  }
}

async function sampleTrips() {
  await loadPlaces();
  const trips: Trip[] = [];
  const issues: RowIssue[] = [];
  sampleInputs().forEach((input, i) => {
    try {
      trips.push(buildTrip(input));
    } catch (e) {
      issues.push({ row: i + 2, message: (e as Error).message });
    }
  });
  return { trips, issues };
}

async function loadSample() {
  const { trips, issues } = await sampleTrips();
  state.year = "";
  setTrips(trips, true);
  toast(`Loaded <b>${trips.length}</b> sample trips (a fictional itinerary).${issuesHtml(issues)}`, issues.length ? "warn" : "ok");
}

/* ---------------- Add dialog ---------------- */

function wireDialog() {
  const dlg = $<HTMLDialogElement>("add-dialog");
  const form = $<HTMLFormElement>("add-form");
  const open = async () => {
    await loadPlaces();
    const dl = $("airport-list");
    if (!dl.childElementCount) dl.innerHTML = airportOptions().map(([c, l]) => `<option value="${c}">${esc(l)}</option>`).join("");
    const date = form.elements.namedItem("date") as HTMLInputElement;
    if (!date.value) date.value = new Date().toISOString().slice(0, 10);
    dlg.showModal();
    (form.elements.namedItem("from") as HTMLInputElement).focus();
  };
  $("btn-add").addEventListener("click", () => void open());
  $("btn-add-empty").addEventListener("click", () => void open());
  $("add-close").addEventListener("click", () => dlg.close());
  const mode = () => (form.querySelector<HTMLInputElement>('input[name="mode"]:checked')?.value ?? "flight") as Mode;
  const hint = (field: "from" | "to") => {
    const el = form.elements.namedItem(field) as HTMLInputElement;
    const out = form.querySelector<HTMLElement>(`[data-resolve="${field}"]`)!;
    if (!el.value.trim()) {
      out.textContent = "";
      return;
    }
    const p = resolvePlace(el.value, undefined, undefined, mode() === "flight");
    out.textContent = p ? `✓ ${describePlace(p)}` : "Not found — try a code or “City, Country”";
    out.className = p ? "ok" : "bad";
  };
  for (const f of ["from", "to"] as const) (form.elements.namedItem(f) as HTMLInputElement).addEventListener("input", () => hint(f));
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    await loadPlaces();
    const data = Object.fromEntries(new FormData(form).entries()) as Record<string, string>;
    try {
      const trip = buildTrip(data as unknown as TripInput);
      setTrips([trip], false);
      $("add-error").textContent = "";
      toast(`Added <b>${esc(shortCode(trip.from))} → ${esc(shortCode(trip.to))}</b> on ${fmtDate(trip.date, { month: "short", day: "numeric", year: "numeric" })}.`);
      if ($<HTMLInputElement>("add-another").checked) {
        for (const k of ["to", "departTime", "arriveTime", "number", "seat", "notes"]) (form.elements.namedItem(k) as HTMLInputElement).value = "";
        (form.elements.namedItem("from") as HTMLInputElement).value = trip.toRaw;
        hint("from");
        hint("to");
        (form.elements.namedItem("to") as HTMLInputElement).focus();
      } else dlg.close();
    } catch (err) {
      $("add-error").textContent = (err as Error).message;
    }
  });
}

/* ---------------- Controls ---------------- */

function chips(id: string, onPick: (v: string) => void) {
  const g = $(id);
  g.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>("button[data-v]");
    if (!b) return;
    g.querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
    onPick(b.dataset.v!);
  });
}

function touch() {
  if (touched) return;
  touched = true;
  $("play-overlay").hidden = true;
}

function seek(t: number) {
  if (!renderer) return;
  playhead = Math.max(0, Math.min(renderer.duration, t));
  touch();
  draw();
}

function wireControls() {
  for (const id of ["file-input", "file-input-2"]) {
    const input = $<HTMLInputElement>(id);
    input.addEventListener("change", () => {
      if (input.files?.[0]) void handleFile(input.files[0]);
      input.value = "";
    });
  }
  const drop = $("drop-zone");
  drop.addEventListener("dragover", (e) => {
    e.preventDefault();
    drop.classList.add("is-over");
  });
  drop.addEventListener("dragleave", () => drop.classList.remove("is-over"));
  // Drop a file anywhere on the page.
  document.addEventListener("dragover", (e) => e.preventDefault());
  document.addEventListener("drop", (e) => {
    e.preventDefault();
    drop.classList.remove("is-over");
    const f = e.dataTransfer?.files?.[0];
    if (f) void handleFile(f);
  });

  $("btn-sample").addEventListener("click", () => void loadSample());
  for (const id of ["btn-sample-xlsx", "btn-sample-xlsx-2"])
    $(id).addEventListener("click", async () => void downloadWorkbook((await sampleTrips()).trips, "travel-wrap-up-sample.xlsx"));
  chips("opt-style", (v) => {
    state.style = v as Style;
    rebuild();
  });
  chips("view-seg", (v) => {
    state.view = v as "tickets" | "table";
    renderLedger();
  });
  $("trip-rows").addEventListener("click", (e) => {
    const del = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-del]")?.dataset.del;
    if (del) {
      state.trips = state.trips.filter((t) => t.id !== del);
      refresh();
      return;
    }
    const id = (e.target as HTMLElement).closest<HTMLElement>("[data-id]")?.dataset.id;
    const t = id && renderer ? renderer.legStart(id) : null;
    if (t != null) seek(t);
  });
  for (const id of ["btn-template", "btn-template-2"]) $(id).addEventListener("click", () => void downloadWorkbook(null, "travel-wrap-up-template.xlsx"));
  $("btn-export-trips").addEventListener("click", () => void saveExcel());
  $("btn-session").addEventListener("click", () => {
    if (!stats) {
      toast("Turn a travel mode back on so the recap has numbers to save.", "warn");
      return;
    }
    downloadSnapshot(
      buildSnapshot({
        settings: editionSettings(),
        trips: state.trips,
        scoredTrips: wrapTrips(),
        stats,
        home: prefs.home,
        excludedModes: excludedModes(),
      })
    );
  });
  $("btn-clear").addEventListener("click", () => {
    if (!confirm("Remove all trips from this page?")) return;
    state.trips = [];
    frozen = null;
    refresh();
  });

  chips("year-seg", (v) => {
    state.year = v;
    renderLedger();
    rebuild();
  });
  chips("opt-format", (v) => {
    state.size = v.split("x").map(Number) as [number, number];
    rebuild();
  });
  chips("opt-length", (v) => {
    state.length = v as Length;
    rebuild();
  });
  chips("opt-pace", (v) => {
    state.pace = Number(v);
    rebuild();
  });
  chips("opt-camera", (v) => {
    state.camera = v as CameraMode;
    rebuild();
  });
  let nameTimer = 0;
  $<HTMLInputElement>("opt-name").addEventListener("input", (e) => {
    state.name = (e.target as HTMLInputElement).value;
    clearTimeout(nameTimer);
    nameTimer = window.setTimeout(rebuild, 250);
  });
  $<HTMLInputElement>("search").addEventListener("input", (e) => {
    state.search = (e.target as HTMLInputElement).value.trim().toLowerCase();
    renderLedger();
  });
  $("mode-filter").addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>("button[data-m]");
    if (!b) return;
    state.modeFilter = b.dataset.m as Mode | "all";
    renderLedger();
  });
  const stubs = $("stubs");
  const jump = (target: HTMLElement) => {
    const id = target.closest<HTMLElement>("[data-id]")?.dataset.id;
    const t = id && renderer ? renderer.legStart(id) : null;
    if (t != null) seek(t);
  };
  stubs.addEventListener("click", (e) => {
    const del = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-del]")?.dataset.del;
    if (del) {
      state.trips = state.trips.filter((t) => t.id !== del);
      refresh();
      return;
    }
    jump(e.target as HTMLElement);
  });
  stubs.addEventListener("keydown", (e) => {
    if ((e.key === "Enter" || e.key === " ") && (e.target as HTMLElement).matches(".c-stub")) {
      e.preventDefault();
      jump(e.target as HTMLElement);
    }
  });

  $("btn-play").addEventListener("click", () => setPlaying(!playing));
  $("custom-play").addEventListener("click", () => setPlaying(!playing));
  $("custom-canvas").addEventListener("click", () => setPlaying(!playing));
  $("play-overlay").addEventListener("click", () => setPlaying(true));
  $("preview").addEventListener("click", () => setPlaying(!playing));
  $<HTMLInputElement>("scrub").addEventListener("input", (e) => renderer && seek((Number((e.target as HTMLInputElement).value) / 1000) * renderer.duration));
  $("chapters").addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>("button[data-t]");
    if (b) seek(Number(b.dataset.t) + 0.6);
  });
  $("btn-make").addEventListener("click", () => void makeVideo());
  $("btn-video").addEventListener("click", () => void doExport());
  $("btn-poster").addEventListener("click", doPoster);
  $("btn-receipt").addEventListener("click", () => void doReceipt());
  $("btn-receipt-export").addEventListener("click", () => void doReceipt());
  $("btn-cancel").addEventListener("click", () => exportAbort?.abort());
  window.addEventListener("resize", () => {
    sizeCanvas();
    if (stats) drawRoutesMap(stats);
  });
  document.addEventListener("keydown", (e) => {
    if (!renderer || (e.target as HTMLElement).closest("input,textarea,select,dialog,button,[contenteditable]")) return;
    if (e.code === "Space") {
      e.preventDefault();
      setPlaying(!playing);
    } else if (e.key === "ArrowRight") seek(playhead + 2);
    else if (e.key === "ArrowLeft") seek(playhead - 2);
  });
}

/* ---------------- Refresh ---------------- */

const filteredTrips = () => (state.year === "all" ? state.trips : state.trips.filter((t) => t.date.startsWith(state.year)));

function refresh() {
  const has = state.trips.length > 0;
  $("cover").hidden = has;
  $("studio").hidden = !has;
  $("recap").hidden = !has;
  $("c-nav").hidden = !has;
  const years = yearsOf(state.trips);
  $("year-seg").innerHTML = [...years, ...(years.length > 1 ? ["all"] : [])]
    .map((y) => `<button type="button" data-v="${y}" aria-pressed="${y === state.year}">${y === "all" ? "All years" : y}</button>`)
    .join("");
  renderLedger();
  rebuild();
}

/** Trips that count toward the wrap-up: the selected year, minus any excluded modes. */
const wrapTrips = () => filteredTrips().filter((t) => prefs.modes[t.mode] !== false);

function rebuild() {
  setUnits(prefs.units);
  const trips = wrapTrips();
  if (!trips.length) {
    renderer = null;
    stats = null;
    setPlaying(false);
    return;
  }
  const years = yearsOf(trips);
  const label = years.length > 1 ? `${years[0]}–${years[years.length - 1]}` : years[0];
  const scored = { year: state.year, home: prefs.home, excludedModes: excludedModes(), tripIds: trips.map((t) => t.id) };
  stats = matchesFrozen(frozen, scored) ? frozen.stats : computeStats(trips, label, { home: prefs.home || undefined });
  renderRecap(stats);
  if (!map) return;
  const opts = {
    width: state.size[0],
    height: state.size[1],
    length: state.length,
    name: state.name,
    pace: state.pace,
    camera: state.camera,
    tagline: prefs.tagline,
    chapters: prefs.chapters ?? undefined,
    chapterHolds: prefs.chapterHolds,
    facts: prefs.receipt,
    allTrips: state.trips,
    showPass: prefs.showPass,
    showHeader: prefs.showHeader,
    showLogos: prefs.showLogos,
    showPhase: prefs.showPhase,
    showContrail: prefs.showContrail,
    showLabels: prefs.showLabels,
    showPastRoutes: prefs.showPastRoutes,
  };
  renderer =
    state.style === "globe" ? new WrapRenderer(stats, map, opts) : state.style === "journal" ? new JournalRenderer(stats, map, opts) : new FusionRenderer(stats, map, opts);
  playhead = playhead > 0 ? Math.min(playhead, renderer.duration) : 1.6;
  forgetVideo();
  renderChapters();
  sizeCanvas();
}

/* ---------------- Ledger ---------------- */

function renderLedger() {
  const inYear = filteredTrips();
  $("trip-count").textContent = state.trips.length ? (state.year === "all" ? `${state.trips.length}` : `${inYear.length} in ${state.year}`) : "";
  const counts = new Map<Mode, number>();
  for (const t of inYear) counts.set(t.mode, (counts.get(t.mode) ?? 0) + 1);
  $("mode-filter").innerHTML = [
    `<button type="button" data-m="all" aria-pressed="${state.modeFilter === "all"}">All</button>`,
    ...MODES.filter((m) => counts.get(m)).map(
      (m) => `<button type="button" data-m="${m}" aria-pressed="${state.modeFilter === m}" style="--c:${MODE_COLOR[m]}"><i></i>${MODE_LABEL[m].split(" ")[0]} <span>${counts.get(m)}</span></button>`
    ),
  ].join("");
  const q = state.search;
  const list = inYear.filter(
    (t) =>
      (state.modeFilter === "all" || t.mode === state.modeFilter) &&
      (!q || [t.from.code, t.to.code, t.from.city, t.to.city, t.carrier, t.number, t.tripName, t.from.country, t.to.country].some((v) => v?.toLowerCase().includes(q)))
  );
  const byDate = (a: Trip, b: Trip) => (a.date + (a.departTime ?? "")).localeCompare(b.date + (b.departTime ?? ""));
  const sorters: Record<Sort, (a: Trip, b: Trip) => number> = {
    date: byDate,
    "date-desc": (a, b) => byDate(b, a),
    distance: (a, b) => b.distanceMi - a.distanceMi,
    duration: (a, b) => b.durationMin - a.durationMin,
    mode: (a, b) => MODES.indexOf(a.mode) - MODES.indexOf(b.mode) || byDate(a, b),
  };
  list.sort(sorters[prefs.sort] ?? byDate);
  const groupByMonth = prefs.sort === "date" || prefs.sort === "date-desc";
  const excluded = (t: Trip) => (prefs.modes[t.mode] === false ? " is-excluded" : "");
  $("studio").classList.toggle("is-table", state.view === "table");
  $("stubs").hidden = state.view !== "tickets";
  $("table-wrap").hidden = state.view !== "table";
  $("trip-rows").innerHTML = list
    .map(
      (t) => `<tr data-id="${esc(t.id)}" class="${excluded(t)}" title="Jump the preview to this leg">
        <td>${fmtDate(t.date, { month: "short", day: "numeric", year: "numeric" })}</td>
        <td><span class="c-mode-pill" style="--c:${MODE_COLOR[t.mode]}">${MODE_LABEL[t.mode]}</span></td>
        <td><b>${esc(shortCode(t.from))}</b> → <b>${esc(shortCode(t.to))}</b><div class="muted">${esc(t.from.city)} → ${esc(t.to.city)}</div></td>
        <td>${esc([t.carrier, t.number].filter(Boolean).join(" · "))}</td>
        <td class="num">${fmtInt(dist(t.distanceMi))}${t.distanceGiven ? "" : "<sup title='Estimated'>*</sup>"}</td>
        <td class="num">${fmtHours(t.durationMin)}${t.durationGiven ? "" : "<sup title='Estimated'>*</sup>"}</td>
        <td><button type="button" class="c-x-sm" data-del="${esc(t.id)}" aria-label="Remove ${esc(t.from.code)} to ${esc(t.to.code)}">×</button></td>
      </tr>`
    )
    .join("");
  let lastMonth = "";
  $("stubs").innerHTML =
    list
      .map((t) => {
        const month = t.date.slice(0, 7);
        const header = groupByMonth && month !== lastMonth ? `<li class="c-month">${MONTHS[Number(t.date.slice(5, 7)) - 1]} ${t.date.slice(0, 4)}</li>` : "";
        lastMonth = month;
        const meta = [t.carrier, t.number].filter(Boolean).join(" · ") || MODE_LABEL[t.mode];
        const air = t.mode === "flight" ? airlineBadgeHtml(t.carrier, esc) : "";
        return `${header}<li class="c-stub${excluded(t)}" data-id="${esc(t.id)}" style="--c:${MODE_COLOR[t.mode]}" tabindex="0" title="Jump the preview to this leg">
          <div class="d"><b>${t.date.slice(8, 10)}</b><span>${fmtDate(t.date, { weekday: "short" })}</span></div>
          <div class="r">
            <div class="codes">${air}<b>${esc(shortCode(t.from))}</b><i aria-hidden="true">→</i><b>${esc(shortCode(t.to))}</b></div>
            <div class="meta">${esc(t.from.city)} → ${esc(t.to.city)}</div>
            <div class="meta">${esc(meta)}</div>
          </div>
          <div class="e"><b>${fmtInt(dist(t.distanceMi))}</b><span>${unitWords().short}${t.distanceGiven ? "" : "*"}</span><span>${fmtHours(t.durationMin)}</span></div>
          <button type="button" class="c-stub-del" data-del="${esc(t.id)}" aria-label="Remove ${esc(t.from.code)} to ${esc(t.to.code)}">×</button>
        </li>`;
      })
      .join("") || `<li class="c-empty">No trips match.</li>`;
}

/* ---------------- Player ---------------- */

function sizeCanvas() {
  if (!renderer) return;
  const phone = $("phone");
  const c = $<HTMLCanvasElement>("preview");
  const aspect = renderer.W / renderer.H;
  // On phones the preview drops its frame and uses the full column width.
  const mobile = isMobile();
  const maxH = Math.min(window.innerHeight * (mobile ? 0.7 : 0.74), 820);
  const maxW = mobile ? phone.parentElement!.clientWidth : Math.min(phone.parentElement!.clientWidth - 24, 470);
  let h = maxH;
  let w = h * aspect;
  if (w > maxW) {
    w = maxW;
    h = w / aspect;
  }
  c.style.width = `${w}px`;
  c.style.height = `${h}px`;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  c.width = Math.round(w * dpr);
  c.height = Math.round(h * dpr);
  phone.classList.toggle("is-square", aspect > 0.9);
  sizeDialogPreview();
  draw();
}

/** The Customize dialog's own preview, so changes are visible while the dialog covers the studio. */
function sizeDialogPreview() {
  if (!renderer) return;
  const c = $<HTMLCanvasElement>("custom-canvas");
  const aspect = renderer.W / renderer.H;
  const portrait = aspect < 0.9;
  const w = portrait ? 190 : aspect > 1.15 ? 340 : 260;
  const h = w / aspect;
  c.style.width = `${w}px`;
  c.style.height = `${h}px`;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  c.width = Math.round(w * dpr);
  c.height = Math.round(h * dpr);
}

function drawDialogPreview() {
  if (!renderer || !$<HTMLDialogElement>("custom-dialog").open) return;
  const c = $<HTMLCanvasElement>("custom-canvas");
  if (!c.width) sizeDialogPreview();
  const ctx = c.getContext("2d")!;
  ctx.setTransform(c.width / renderer.W, 0, 0, c.height / renderer.H, 0, 0);
  renderer.render(ctx, playhead);
  const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
  $("custom-time").textContent = `${fmt(playhead)} / ${fmt(renderer.duration)}`;
  const chs = renderer.chapters;
  let cur = 0;
  chs.forEach((ch, i) => {
    if (playhead >= ch.start) cur = i;
  });
  $("custom-chapter").textContent = chs.length ? `Chapter ${cur + 1} of ${chs.length}: ${chs[cur].label}` : "";
}

/** Chapter labels differ between video styles; each customize control maps to the labels it affects. */
const PREVIEW_LABELS: Record<string, string[]> = {
  intro: ["Intro", "Cover"],
  journey: ["Journey"],
  distance: ["Distance"],
  time: ["Time"],
  passport: ["Passport", "Places"],
  departures: ["Departures", "Top airport"],
  route: ["Route"],
  longest: ["Longest"],
  calendar: ["Calendar", "Busiest month"],
  carriers: ["Carriers"],
  compass: ["Compass", "Farthest"],
  facts: ["Fast facts", "Receipt"],
  persona: ["Persona"],
  summary: ["Summary", "Passport page"],
  passport_page: ["Passport page"],
};

/** Jumps the preview to the part of the video a customize change affects. */
function showInPreview(id: string) {
  if (!renderer) return;
  setPlaying(false);
  const labels = PREVIEW_LABELS[id] ?? [];
  const chs = renderer.chapters;
  const i = chs.findIndex((c) => labels.includes(c.label));
  if (i < 0) {
    // The change removed this chapter (or this video style has no such chapter).
    seek(Math.min(playhead, renderer.duration));
    if (!chs.some((c) => labels.includes(c.label))) $("custom-chapter").textContent = `${$("custom-chapter").textContent} · that chapter isn't in this video`;
    return;
  }
  const end = chs[i + 1]?.start ?? renderer.duration;
  const span = end - chs[i].start;
  // Journey changes show on a flight in progress; slides show once their entrance has finished.
  const at = id === "journey" ? Math.min(span * 0.2, 6) : Math.min(1.6, span * 0.6);
  seek(chs[i].start + at);
}

function draw() {
  if (!renderer) return;
  const c = $<HTMLCanvasElement>("preview");
  const ctx = c.getContext("2d")!;
  ctx.setTransform(c.width / renderer.W, 0, 0, c.height / renderer.H, 0, 0);
  renderer.render(ctx, playhead);
  drawDialogPreview();
  const f = playhead / renderer.duration;
  $<HTMLInputElement>("scrub").value = String(Math.round(f * 1000));
  $("track-fill").style.width = `${f * 100}%`;
  const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
  $("time").textContent = `${fmt(playhead)} / ${fmt(renderer.duration)}`;
  let cur = 0;
  renderer.chapters.forEach((ch, i) => {
    if (playhead >= ch.start) cur = i;
  });
  const box = $("chapters");
  const buttons = box.querySelectorAll<HTMLButtonElement>("button");
  buttons.forEach((b, i) => b.classList.toggle("is-current", i === cur));
  // On phones the chapters are one swipeable row: keep the current one in view.
  if (cur !== lastChapter && box.scrollWidth > box.clientWidth + 4 && buttons[cur]) {
    const b = buttons[cur];
    box.scrollTo({ left: b.offsetLeft - box.clientWidth / 2 + b.offsetWidth / 2, behavior: playing ? "smooth" : "auto" });
  }
  lastChapter = cur;
}

function renderChapters() {
  if (!renderer) return;
  const d = renderer.duration;
  $("chapters").innerHTML = renderer.chapters.map((c, i) => `<button type="button" data-t="${c.start}"><span>${String(i + 1).padStart(2, "0")}</span>${esc(c.label)}</button>`).join("");
  $("track-marks").innerHTML = renderer.chapters
    .slice(1)
    .map((c) => `<i style="left:${(c.start / d) * 100}%"></i>`)
    .join("");
}

function setPlaying(on: boolean) {
  playing = on && !!renderer;
  for (const id of ["btn-play", "custom-play"]) {
    $(id).classList.toggle("is-playing", playing);
    $(id).setAttribute("aria-label", playing ? "Pause" : "Play");
  }
  if (playing) {
    touch();
    if (renderer && playhead >= renderer.duration - 0.05) playhead = 0;
    lastTick = performance.now();
    requestAnimationFrame(tick);
  }
}

function tick(now: number) {
  if (!playing || !renderer) return;
  playhead += (now - lastTick) / 1000;
  lastTick = now;
  if (playhead >= renderer.duration) {
    playhead = renderer.duration;
    draw();
    setPlaying(false);
    return;
  }
  draw();
  requestAnimationFrame(tick);
}

/* ---------------- Export ---------------- */

function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

const fileStem = () => `travel-wrap-up-${stats?.label.replace(/[^0-9]+/g, "-") ?? "year"}-${state.size.join("x")}`;

async function saveExcel() {
  if (!state.trips.length) return;
  await downloadWorkbook(state.trips, `my-trips-${new Date().toISOString().slice(0, 10)}.xlsx`, editionSettings());
  toast("Saved the trips and every choice to Excel. Import that file later to get this exact setup back.");
}

/** Save settings: close Customize and show the updated video on the main preview. */
function saveSettings() {
  rebuild();
  if (!renderer) return;
  seek(0);
  $("studio").scrollIntoView({ behavior: "smooth", block: "start" });
  setPlaying(true);
  toast("Settings saved. The preview is showing this video.");
}

let readyVideo: { blob: Blob; ext: string; key: string } | null = null;

const videoKey = () =>
  JSON.stringify({
    settings: editionSettings(),
    trips: state.trips.map((t) => t.id),
  });

function forgetVideo() {
  if (readyVideo && readyVideo.key !== videoKey()) readyVideo = null;
}

/** Make now: render the current preview into a video file and keep it until Download. */
async function makeVideo() {
  if (!renderer || exportAbort) return;
  setPlaying(false);
  const { exportVideo } = await import("./exporter");
  exportAbort = new AbortController();
  $("export-progress").hidden = false;
  $<HTMLButtonElement>("btn-video").disabled = true;
  $<HTMLButtonElement>("btn-make").disabled = true;
  const key = videoKey();
  try {
    const res = await exportVideo(
      renderer,
      (f) => {
        $("export-bar").style.width = `${Math.round(f * 100)}%`;
        $("export-label").textContent = `Making the video… ${Math.round(f * 100)}%`;
      },
      exportAbort.signal
    );
    readyVideo = { blob: res.blob, ext: res.ext, key };
    $("export-note").textContent = res.note ?? `Video ready · ${(res.blob.size / 1e6).toFixed(1)} MB ${res.ext.toUpperCase()}. Download video saves the file.`;
    toast("The video is ready. Download video saves the file.");
  } catch (e) {
    if ((e as Error).name !== "AbortError") $("export-note").textContent = `Couldn't make the video: ${(e as Error).message}`;
  } finally {
    exportAbort = null;
    $("export-progress").hidden = true;
    $<HTMLButtonElement>("btn-video").disabled = false;
    $<HTMLButtonElement>("btn-make").disabled = false;
    draw();
  }
}

async function doExport() {
  forgetVideo();
  if (!readyVideo || readyVideo.key !== videoKey()) await makeVideo();
  if (!readyVideo || readyVideo.key !== videoKey()) return;
  saveBlob(readyVideo.blob, `${fileStem()}.${readyVideo.ext}`);
  $("export-note").textContent = `Saved a ${(readyVideo.blob.size / 1e6).toFixed(1)} MB ${readyVideo.ext.toUpperCase()}.`;
}

function doPoster() {
  if (!renderer) return;
  const c = document.createElement("canvas");
  c.width = renderer.W;
  c.height = renderer.H;
  renderer.render(c.getContext("2d")!, renderer.posterTime);
  c.toBlob((b) => b && saveBlob(b, `${fileStem()}.png`), "image/png");
}

async function doReceipt() {
  if (!stats || !map) return;
  await document.fonts.ready;
  const c = document.createElement("canvas");
  c.width = state.size[0];
  c.height = state.size[1];
  const ctx = c.getContext("2d")!;
  if (state.style === "journal" && renderer?.renderReceipt) renderer.renderReceipt(ctx);
  else {
    const receipt = new FusionRenderer(stats, map, {
      width: state.size[0],
      height: state.size[1],
      length: state.length,
      name: state.name,
      pace: state.pace,
      facts: prefs.receipt,
      allTrips: state.trips,
    });
    receipt.renderReceipt(ctx);
  }
  c.toBlob((b) => b && saveBlob(b, `${fileStem()}-receipt.png`), "image/png");
}

/* ---------------- Recap ---------------- */

function drawRoutesMap(s: WrapStats) {
  if (!map) return;
  const c = $<HTMLCanvasElement>("routes-map");
  const w = c.clientWidth;
  if (!w) return;
  const h = Math.round(Math.min(560, Math.max(260, w * 0.46)));
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  c.style.height = `${h}px`;
  c.width = Math.round(w * dpr);
  c.height = Math.round(h * dpr);
  const ctx = c.getContext("2d")!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const proj = geoNaturalEarth1().fitExtent(
    [
      [28, 28],
      [w - 28, h - 28],
    ],
    { type: "MultiLineString", coordinates: s.trips.map((t) => [[t.from.lon, t.from.lat], [t.to.lon, t.to.lat]]) }
  );
  if (proj.scale() > w * 2.2) proj.scale(w * 2.2);
  const path = geoPath(proj, ctx);
  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, "#0b1438");
  bg.addColorStop(1, "#070c24");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);
  ctx.beginPath();
  path(geoGraticule10());
  ctx.strokeStyle = "rgba(140,180,255,0.07)";
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.beginPath();
  path(map.land);
  ctx.fillStyle = "#1f2f62";
  ctx.fill();
  ctx.strokeStyle = "rgba(160,200,255,0.3)";
  ctx.lineWidth = 0.8;
  ctx.stroke();
  ctx.beginPath();
  path(map.borders);
  ctx.strokeStyle = "rgba(160,200,255,0.14)";
  ctx.stroke();
  for (const t of s.trips) {
    ctx.save();
    ctx.beginPath();
    path({ type: "LineString", coordinates: [[t.from.lon, t.from.lat], [t.to.lon, t.to.lat]] });
    ctx.strokeStyle = MODE_COLOR[t.mode];
    ctx.lineWidth = 2;
    ctx.shadowColor = MODE_COLOR[t.mode];
    ctx.shadowBlur = 8;
    ctx.setLineDash(t.mode === "flight" ? [] : [5, 4]);
    ctx.globalAlpha = 0.85;
    ctx.stroke();
    ctx.restore();
  }
  const boxes: [number, number, number, number][] = [];
  ctx.font = "700 11px Archivo, system-ui, sans-serif";
  for (const p of s.places) {
    const xy = proj([p.item.lon, p.item.lat]);
    if (!xy) continue;
    ctx.beginPath();
    ctx.arc(xy[0], xy[1], 2.5 + Math.min(4, p.count / 3), 0, Math.PI * 2);
    ctx.fillStyle = "#fff";
    ctx.fill();
    const code = shortCode(p.item);
    const box: [number, number, number, number] = [xy[0] + 6, xy[1] - 8, ctx.measureText(code).width + 2, 13];
    if (boxes.some((b) => box[0] < b[0] + b[2] && box[0] + box[2] > b[0] && box[1] < b[1] + b[3] && box[1] + box[3] > b[1])) continue;
    boxes.push(box);
    ctx.fillStyle = "rgba(255,255,255,0.85)";
    ctx.fillText(code, xy[0] + 7, xy[1] + 4);
  }
}

function renderRecap(s: WrapStats) {
  $("recap-kicker").innerHTML = `<span class="c-dot"></span> The recap · ${esc(s.label)}`;
  const top = s.topAirports[0] ?? s.places[0];
  $("recap-h").innerHTML = `In ${esc(s.label)} you covered <span class="c-grad">${fmtInt(dist(s.miles))} ${unitWords().long}</span> across ${s.countries.length} ${
    s.countries.length === 1 ? "country" : "countries"
  } and ${s.continents.length} ${s.continents.length === 1 ? "continent" : "continents"}, mostly out of ${esc(top ? shortCode(top.item) : "home")}.`;
  $("persona").innerHTML = `<span>Your travel personality</span><strong>${esc(s.persona.title)}</strong><em>${esc(s.persona.line)}</em>`;
  const fig = (n: string, label: string, note = "") => `<figure><b>${esc(n)}</b><figcaption>${esc(label)}${note ? `<span>${esc(note)}</span>` : ""}</figcaption></figure>`;
  $("figures").innerHTML = [
    fig(fmtInt(dist(s.miles)), unitWords().title, s.aroundEarth >= 1 ? `${s.aroundEarth.toFixed(1)}× around the Earth` : `${Math.round(s.aroundEarth * 100)}% around the Earth`),
    fig(fmtInt(s.minutes / 60), "Hours in transit", `${(s.minutes / 1440).toFixed(1)} days`),
    fig(fmtInt(s.legs), "Legs", `${s.journeys} trips · ${s.travelDays} travel days`),
    fig(String(s.countries.length), "Countries", s.continents.join(" · ")),
    fig(String(s.cities.length), "Cities", top ? `Top: ${top.item.city}` : ""),
    fig(s.longest ? `${fmtInt(dist(s.longest.distanceMi))}` : "—", `Longest leg (${unitWords().short})`, s.longest ? `${shortCode(s.longest.from)} → ${shortCode(s.longest.to)}` : ""),
  ].join("");
  $("legend").innerHTML = MODES.filter((m) => s.byMode[m].legs)
    .map((m) => `<span><i style="--c:${MODE_COLOR[m]}" class="${m === "flight" ? "" : "dash"}"></i>${MODE_LABEL[m]} · ${s.byMode[m].legs}</span>`)
    .join("");
  const rows = (s.topAirports.length ? s.topAirports : s.places).slice(0, 7);
  $("board").innerHTML = `<thead><tr><th>Code</th><th>City</th><th>Visits</th></tr></thead><tbody>${rows
    .map((r) => `<tr><td>${[...shortCode(r.item)].map((ch) => `<span>${esc(ch)}</span>`).join("")}</td><td>${esc(r.item.city)}</td><td>${String(r.count).padStart(2, "0")}</td></tr>`)
    .join("")}</tbody>`;
  const max = Math.max(...s.months.map((m) => m.miles), 1);
  $("cal").innerHTML = s.months
    .map(
      (m, i) =>
        `<div class="${s.busiestMonth?.month === i ? "hot" : ""}" title="${MONTHS[i]}: ${m.legs} legs, ${fmtDist(m.miles)}"><span class="bar"><span style="height:${Math.max(3, (m.miles / max) * 100)}%"></span></span><em>${MONTHS[i][0]}</em></div>`
    )
    .join("");
  $("tiles").innerHTML = s.months
    .map(
      (m, i) =>
        `<div class="${s.busiestMonth?.month === i ? "hot" : ""}" style="--v:${m.miles / max}" title="${MONTHS[i]}: ${m.legs} legs, ${fmtDist(m.miles)}"><span>${MONTHS[i].slice(0, 3)}</span><b>${m.legs || ""}</b></div>`
    )
    .join("");
  const card = (k: string, v: string, sub = "") => `<div class="card"><span class="k">${esc(k)}</span><strong>${esc(v)}</strong>${sub ? `<span class="sub">${esc(sub)}</span>` : ""}</div>`;
  $("highlights").innerHTML =
    resolveFacts(prefs.cards, s, state.trips)
      .map((f) => card(f.label, f.value, f.note))
      .join("") || `<p class="c-empty">No highlight cards selected. Use Customize to pick some.</p>`;
  $("facts-total").textContent = fmtInt(dist(s.miles));
  $("facts-total-label").textContent = `Total ${unitWords().long}`;
  $("months-h").textContent = `${unitWords().title} by month`;
  const modes = MODES.filter((m) => s.byMode[m].legs);
  $("modes").innerHTML = modes
    .map(
      (m) =>
        `<div class="c-mode-row" style="--c:${MODE_COLOR[m]}"><span class="lbl"><i></i>${MODE_LABEL[m]}</span><span class="track"><span style="width:${(s.byMode[m].minutes / s.minutes) * 100}%"></span></span><span class="val">${s.byMode[m].legs} · ${fmtHours(s.byMode[m].minutes)}</span></div>`
    )
    .join("");
  const facts: [string, string][] = resolveFacts(prefs.receipt, s, state.trips).map((f) => [f.label, f.value]);
  $("facts").innerHTML = facts.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join("") || `<p class="c-empty">No facts selected.</p>`;
  document.querySelectorAll<HTMLElement>("[data-section]").forEach((el) => (el.hidden = prefs.sections[el.dataset.section!] === false));
  if ($<HTMLDialogElement>("custom-dialog").open) renderCustomize();
  const colors = ["#7CF0FF", "#C29BFF", "#FF6B9A", "#FFA45C", "#5CFFB8", "#FFD166"];
  $("stamps").innerHTML = s.countries
    .map((c, i) => {
      const first = s.trips.find((t) => t.to.country === c.item)?.date ?? s.trips.find((t) => t.from.country === c.item)?.date;
      return `<span style="--c:${colors[i % colors.length]};--r:${((i * 37) % 15) - 7}deg" class="${i % 3 === 1 ? "rect" : ""}"><small>Arrived</small>${esc(c.item)}<small>${first ? fmtDate(first) : ""} · ${c.count}</small></span>`;
    })
    .join("");
  const rank = (id: string, rows: [string, number][]) =>
    ($(id).innerHTML = rows.length
      ? rows
          .slice(0, 5)
          .map(([k, n], i) => `<li><span>${i + 1}</span><b>${esc(k)}</b><em>${n}</em></li>`)
          .join("")
      : `<li class="c-empty">Add carriers or vehicles to see this.</li>`);
  rank("rank-carriers", s.carriers.map((c) => [c.item, c.count]));
  rank("rank-vehicles", s.vehicles.map((c) => [c.item, c.count]));
  const routes = new Map<string, number>();
  for (const t of s.trips) {
    const k = [shortCode(t.from), shortCode(t.to)].sort().join(" ⇄ ");
    routes.set(k, (routes.get(k) ?? 0) + 1);
  }
  rank("rank-routes", [...routes.entries()].sort((a, b) => b[1] - a[1]));
  requestAnimationFrame(() => drawRoutesMap(s));
}

/* ---------------- Init ---------------- */

async function init() {
  $("guide-rows").innerHTML = COLUMNS.map(
    (c) => `<tr><td><b>${esc(c.header)}</b>${c.required ? ' <em>required</em>' : ""}</td><td>${esc(c.example || "—")}</td><td>${esc(c.help)}</td></tr>`
  ).join("");
  const forgot = discardStoredTravel();
  wireControls();
  wireDialog();
  wireCustomize();
  wireEditionToggle();
  syncEditionControls();
  void loadPlaces().catch((e) => toast(esc((e as Error).message), "error", true));
  const fonts = Promise.all(
    [
      ...[500, 600, 700, 800, 900].map((w) => `${w} 40px Archivo`),
      // Journal (B) style fonts.
      "900 40px Fraunces",
      "800 40px Fraunces",
      "500 40px Fraunces",
      "italic 500 40px Fraunces",
      "500 40px 'DM Mono'",
      "500 40px 'DM Sans'",
      "600 40px 'DM Sans'",
    ].map((f) => document.fonts.load(f).catch(() => undefined))
  );
  if (forgot) {
    toast("Removed trips that had been saved in this browser. Download a session file when you want to keep a recap. Nothing stays on this site.", "warn", true);
  }
  const [m] = await Promise.all([loadMap(), fonts, preloadAirlineLogos()]);
  map = m;
  $("preview-loading").hidden = true;
  rebuild();
  if (new URLSearchParams(location.search).has("sample")) await loadSample();
}

void init();


/* ---------------- Customize dialog ---------------- */

let customTab = "facts";
let factQuery = "";

function chapterOn(id: string): boolean {
  return prefs.chapters?.[id] ?? FUSION_CHAPTERS.find((c) => c.id === id)!.presets.includes(state.length);
}

function renderCustomize() {
  // Tabs.
  document.querySelectorAll<HTMLButtonElement>("#custom-dialog [data-tab]").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.tab === customTab)));
  document.querySelectorAll<HTMLElement>("#custom-dialog [data-panel]").forEach((p) => (p.hidden = p.dataset.panel !== customTab));

  // Facts: grouped list with live values.
  const values = new Map(stats ? resolveFacts(FACTS.map((f) => f.id), stats, state.trips).map((f) => [f.id, f.value]) : []);
  const q = factQuery.toLowerCase();
  $("fact-list").innerHTML = FACT_GROUPS.map((g) => {
    const rows = FACTS.filter((f) => f.group === g && (!q || f.label.toLowerCase().includes(q)));
    if (!rows.length) return "";
    return `<div class="c-fact-group"><h4>${esc(g)}</h4>${rows
      .map((f) => {
        const v = values.get(f.id);
        return `<div class="c-fact-row${v ? "" : " is-na"}">
          <span class="lbl">${esc(f.label)}<small>${v ? esc(v) : "Not enough data"}</small></span>
          <label class="c-pill-check"><input type="checkbox" data-fact="${f.id}" data-list="receipt" ${prefs.receipt.includes(f.id) ? "checked" : ""} /> Receipt</label>
          <label class="c-pill-check"><input type="checkbox" data-fact="${f.id}" data-list="cards" ${prefs.cards.includes(f.id) ? "checked" : ""} /> Card</label>
        </div>`;
      })
      .join("")}</div>`;
  }).join("") || `<p class="c-empty">No facts match.</p>`;
  const label = (id: string) => FACTS.find((f) => f.id === id)?.label ?? id;
  $("receipt-order").innerHTML = prefs.receipt
    .map(
      (id, i) => `<li${values.get(id) ? "" : ' class="is-na"'}><span>${esc(label(id))}</span>
        <button type="button" data-move="${i}" data-dir="-1" aria-label="Move ${esc(label(id))} up" ${i === 0 ? "disabled" : ""}>↑</button>
        <button type="button" data-move="${i}" data-dir="1" aria-label="Move ${esc(label(id))} down" ${i === prefs.receipt.length - 1 ? "disabled" : ""}>↓</button></li>`
    )
    .join("") || `<li class="c-empty">Nothing selected.</li>`;

  // Video.
  $("chapter-list").innerHTML = FUSION_CHAPTERS.map((c) => {
    const hold = chapterHold(c.id, prefs.chapterHolds);
    const len = (v: number, label: string) =>
      `<button type="button" data-hold="${c.id}" data-v="${v}" aria-pressed="${hold === v}">${label}</button>`;
    return `<div class="c-chapter-row">
      <label class="c-check"><input type="checkbox" data-chapter="${c.id}" ${chapterOn(c.id) ? "checked" : ""} /> ${esc(c.label)}</label>
      <span class="c-hold" role="group" aria-label="Length of ${esc(c.label)}">${len(0.7, "Shorter")}${len(1, "Normal")}${len(1.5, "Longer")}</span>
    </div>`;
  }).join("");
  $("chapter-note").textContent = prefs.chapters
    ? "Custom chapter list. Choose “Follow Length setting” to go back to the presets."
    : `Following the Length setting (${state.length}). Ticking a box switches to a custom list.`;
  $<HTMLInputElement>("opt-tagline").value = prefs.tagline;
  $<HTMLInputElement>("opt-showpass").checked = prefs.showPass;
  $<HTMLInputElement>("opt-showheader").checked = prefs.showHeader;
  $<HTMLInputElement>("opt-showlogos").checked = prefs.showLogos;
  $<HTMLInputElement>("opt-showphase").checked = prefs.showPhase;
  $<HTMLInputElement>("opt-showcontrail").checked = prefs.showContrail;
  $<HTMLInputElement>("opt-showlabels").checked = prefs.showLabels;
  $<HTMLInputElement>("opt-showpast").checked = prefs.showPastRoutes;

  // Trips.
  const present = new Set(state.trips.map((t) => t.mode));
  $("mode-include").innerHTML = MODES.filter((m) => present.has(m))
    .map(
      (m) =>
        `<label class="c-check"><input type="checkbox" data-mode="${m}" ${prefs.modes[m] !== false ? "checked" : ""} /> <i class="c-swatch" style="--c:${MODE_COLOR[m]}"></i>${MODE_LABEL[m]}</label>`
    )
    .join("");
  const places = new Map<string, { label: string; n: number }>();
  for (const t of filteredTrips())
    for (const p of [t.from, t.to]) {
      const e = places.get(p.code) ?? { label: `${shortCode(p)} · ${p.city}`, n: 0 };
      e.n++;
      places.set(p.code, e);
    }
  const auto = stats?.home && !prefs.home ? ` (${shortCode(stats.home)})` : "";
  $("opt-home").innerHTML =
    `<option value="">Automatic${esc(auto)}</option>` +
    [...places.entries()]
      .sort((a, b) => b[1].n - a[1].n)
      .map(([code, p]) => `<option value="${esc(code)}" ${prefs.home === code ? "selected" : ""}>${esc(p.label)}</option>`)
      .join("");
  document.querySelectorAll<HTMLInputElement>('#custom-dialog input[name="units"]').forEach((r) => (r.checked = r.value === prefs.units));

  // Recap sections.
  $("section-list").innerHTML = RECAP_SECTIONS.map(
    ([id, l]) => `<label class="c-check"><input type="checkbox" data-sect="${id}" ${prefs.sections[id] !== false ? "checked" : ""} /> ${esc(l)}</label>`
  ).join("");
}

function openCustomize(tab = "facts") {
  customTab = tab;
  renderCustomize();
  const dlg = $<HTMLDialogElement>("custom-dialog");
  if (!dlg.open) dlg.showModal();
  sizeDialogPreview();
  draw();
}

/** Apply a preference change everywhere. */
function applyPrefs() {
  renderLedger();
  rebuild();
  renderCustomize();
}

function wireCustomize() {
  const dlg = $<HTMLDialogElement>("custom-dialog");
  document.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>("[data-customize]");
    if (b) openCustomize(b.dataset.customize);
  });
  $("custom-close").addEventListener("click", () => dlg.close());
  $("custom-done").addEventListener("click", () => {
    dlg.dataset.keepPlaying = "1";
    dlg.close();
    saveSettings();
  });
  $("custom-make").addEventListener("click", () => {
    dlg.close();
    void makeVideo();
  });
  $("custom-save").addEventListener("click", () => void saveExcel());
  $("custom-reset").addEventListener("click", () => {
    if (!confirm("Reset facts, chapters, sections, units and other customizations to their defaults?")) return;
    const keep = { name: state.name, size: state.size, length: state.length, pace: state.pace, camera: state.camera, style: state.style };
    prefs = { ...defaultPrefs(), ...keep };
    syncEditionControls();
    applyPrefs();
  });
  dlg.addEventListener("click", (e) => {
    const t = e.target as HTMLElement;
    const tab = t.closest<HTMLElement>("[data-tab]")?.dataset.tab;
    if (tab) {
      customTab = tab;
      renderCustomize();
      return;
    }
    const act = t.closest<HTMLElement>("[data-act]")?.dataset.act;
    if (act) {
      const all = FACTS.map((f) => f.id);
      if (act === "r-all") prefs.receipt = [...prefs.receipt, ...all.filter((id) => !prefs.receipt.includes(id))];
      if (act === "r-none") prefs.receipt = [];
      if (act === "r-def") prefs.receipt = [...DEFAULT_RECEIPT];
      if (act === "c-all") prefs.cards = [...prefs.cards, ...all.filter((id) => !prefs.cards.includes(id))];
      if (act === "c-none") prefs.cards = [];
      if (act === "c-def") prefs.cards = [...DEFAULT_CARDS];
      applyPrefs();
      if (act.startsWith("r-")) showInPreview("facts");
      return;
    }
    const mv = t.closest<HTMLButtonElement>("[data-move]");
    if (mv) {
      const i = Number(mv.dataset.move);
      const j = i + Number(mv.dataset.dir);
      if (j >= 0 && j < prefs.receipt.length) {
        [prefs.receipt[i], prefs.receipt[j]] = [prefs.receipt[j], prefs.receipt[i]];
        applyPrefs();
        showInPreview("facts");
        $("receipt-order").querySelectorAll<HTMLButtonElement>(`[data-move="${j}"][data-dir="${mv.dataset.dir}"]`)[0]?.focus();
      }
      return;
    }
    const holdBtn = t.closest<HTMLButtonElement>("[data-hold]");
    if (holdBtn?.dataset.hold && holdBtn.dataset.v) {
      const id = holdBtn.dataset.hold;
      const v = Number(holdBtn.dataset.v);
      if (v === 1) delete prefs.chapterHolds[id];
      else prefs.chapterHolds[id] = v;
      applyPrefs();
      showInPreview(id);
      return;
    }
    const preset = t.closest<HTMLElement>("[data-preset]")?.dataset.preset;
    if (preset) {
      if (preset === "follow") prefs.chapters = null;
      else
        prefs.chapters = Object.fromEntries(
          FUSION_CHAPTERS.map((c) => [c.id, preset === "all" ? true : c.presets.includes(preset as Length)])
        );
      applyPrefs();
    }
  });
  dlg.addEventListener("close", () => {
    if (dlg.dataset.keepPlaying) {
      delete dlg.dataset.keepPlaying;
      return;
    }
    setPlaying(false);
  });
  dlg.addEventListener("change", (e) => {
    const t = e.target as HTMLInputElement;
    // Which part of the video this control changes, so the live preview can jump there.
    let preview = "";
    if (t.dataset.fact) {
      const key = t.dataset.list === "cards" ? "cards" : "receipt";
      prefs[key] = t.checked ? [...prefs[key].filter((id) => id !== t.dataset.fact), t.dataset.fact] : prefs[key].filter((id) => id !== t.dataset.fact);
      if (key === "receipt") preview = "facts";
    } else if (t.dataset.chapter) {
      prefs.chapters = Object.fromEntries(FUSION_CHAPTERS.map((c) => [c.id, chapterOn(c.id)]));
      prefs.chapters[t.dataset.chapter] = t.checked;
      preview = t.dataset.chapter;
    } else if (t.dataset.mode) {
      prefs.modes[t.dataset.mode as Mode] = t.checked;
    } else if (t.dataset.sect) {
      prefs.sections[t.dataset.sect] = t.checked;
    } else if (t.name === "units") {
      prefs.units = t.value as Units;
    } else if (t.id === "opt-showpass") {
      prefs.showPass = t.checked;
    } else if (t.id === "opt-showheader") {
      prefs.showHeader = t.checked;
    } else if (t.id === "opt-showlogos") {
      prefs.showLogos = t.checked;
    } else if (t.id === "opt-showphase") {
      prefs.showPhase = t.checked;
    } else if (t.id === "opt-showcontrail") {
      prefs.showContrail = t.checked;
    } else if (t.id === "opt-showlabels") {
      prefs.showLabels = t.checked;
    } else if (t.id === "opt-showpast") {
      prefs.showPastRoutes = t.checked;
    } else if (t.id === "opt-home") {
      prefs.home = (t as unknown as HTMLSelectElement).value;
    } else return;
    if (t.id.startsWith("opt-show")) preview = "journey";
    // Re-rendering replaces the inputs; put focus back on the one just changed.
    const sel = ["fact", "list", "chapter", "mode", "sect"]
      .filter((k) => t.dataset[k])
      .map((k) => `[data-${k}="${t.dataset[k]}"]`)
      .join("");
    applyPrefs();
    if (sel) dlg.querySelector<HTMLElement>(sel)?.focus();
    if (preview) showInPreview(preview);
  });
  let tagTimer = 0;
  $<HTMLInputElement>("opt-tagline").addEventListener("input", (e) => {
    prefs.tagline = (e.target as HTMLInputElement).value;
    clearTimeout(tagTimer);
    tagTimer = window.setTimeout(() => {
      rebuild();
      showInPreview("intro");
    }, 300);
  });
  $<HTMLInputElement>("fact-search").addEventListener("input", (e) => {
    factQuery = (e.target as HTMLInputElement).value.trim();
    renderCustomize();
  });
  $<HTMLSelectElement>("opt-sort").addEventListener("change", (e) => {
    prefs.sort = (e.target as HTMLSelectElement).value as Sort;
    renderLedger();
  });
}
