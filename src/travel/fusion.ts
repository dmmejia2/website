/** Version C page: Version A's look and globe video, with Version B's ledger, dialog, chapters and recap. */
import "./fusion.css";
import { geoGraticule10, geoNaturalEarth1, geoPath } from "d3-geo";
import { buildTrip, importFile, type TripInput } from "./importer";
import { airportOptions, describePlace, loadPlaces, resolvePlace } from "./places";
import { loadMap, MODE_COLOR, WrapRenderer, type CameraMode, type Length, type MapData } from "./renderer";
import { FusionRenderer } from "./renderer-c";
import { JournalRenderer } from "./renderer-journal";
import { sampleInputs } from "./sample";
import { computeStats, fmtDate, fmtHours, fmtInt, MONTHS, WEEKDAYS, type WrapStats } from "./stats";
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
  legStart(tripId: string): number | null;
}
type Style = "fusion" | "globe" | "journal";

const STORE_KEY = "travel-wrapup-c:trips";
const KEEP_KEY = "travel-wrapup-c:keep";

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
  keep: false,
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

/* ---------------- Storage (opt-in) ---------------- */

function persist() {
  try {
    if (state.keep) localStorage.setItem(STORE_KEY, JSON.stringify(state.trips));
  } catch {
    /* storage unavailable: nothing to do */
  }
}

function restore(): Trip[] {
  try {
    state.keep = localStorage.getItem(KEEP_KEY) === "1";
    if (!state.keep) return [];
    const raw = localStorage.getItem(STORE_KEY);
    const trips = raw ? (JSON.parse(raw) as Trip[]) : [];
    return Array.isArray(trips) ? trips.filter((t) => t && t.from && t.to && t.date) : [];
  } catch {
    return [];
  }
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
  persist();
  refresh();
}

async function handleFile(file: File) {
  toast(`Reading <b>${esc(file.name)}</b>…`, "ok", true);
  try {
    await loadPlaces();
    const res = await importFile(file);
    if (!res.trips.length) {
      toast(`No trips found in <b>${esc(file.name)}</b>.${issuesHtml(res.issues)}`, "error", true);
      return;
    }
    const replace = !state.trips.length || confirm(`Replace your ${state.trips.length} trips? Cancel adds these to them.`);
    setTrips(res.trips, replace);
    toast(`Imported <b>${res.trips.length}</b> trips from <b>${esc(file.name)}</b>.${issuesHtml(res.issues)}`, res.issues.length ? "warn" : "ok", !!res.issues.length);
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
      persist();
      refresh();
      return;
    }
    const id = (e.target as HTMLElement).closest<HTMLElement>("[data-id]")?.dataset.id;
    const t = id && renderer ? renderer.legStart(id) : null;
    if (t != null) seek(t);
  });
  for (const id of ["btn-template", "btn-template-2"]) $(id).addEventListener("click", () => void downloadWorkbook(null, "travel-wrap-up-template.xlsx"));
  $("btn-export-trips").addEventListener("click", () => void downloadWorkbook(state.trips, `my-trips-${new Date().toISOString().slice(0, 10)}.xlsx`));
  $("btn-clear").addEventListener("click", () => {
    if (!confirm("Remove all trips from this page?")) return;
    state.trips = [];
    persist();
    refresh();
  });
  const keep = $<HTMLInputElement>("keep");
  keep.checked = state.keep;
  keep.addEventListener("change", () => {
    state.keep = keep.checked;
    try {
      localStorage.setItem(KEEP_KEY, state.keep ? "1" : "0");
      if (state.keep) persist();
      else localStorage.removeItem(STORE_KEY);
    } catch {
      toast("This browser won't let the page store data.", "warn");
    }
    toast(state.keep ? "Trips will be remembered in this browser only." : "Trips won't be remembered after you leave.");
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
      persist();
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
  $("play-overlay").addEventListener("click", () => setPlaying(true));
  $("preview").addEventListener("click", () => setPlaying(!playing));
  $<HTMLInputElement>("scrub").addEventListener("input", (e) => renderer && seek((Number((e.target as HTMLInputElement).value) / 1000) * renderer.duration));
  $("chapters").addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>("button[data-t]");
    if (b) seek(Number(b.dataset.t) + 0.6);
  });
  $("btn-video").addEventListener("click", () => void doExport());
  $("btn-poster").addEventListener("click", doPoster);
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

function rebuild() {
  const trips = filteredTrips();
  if (!trips.length) {
    renderer = null;
    setPlaying(false);
    return;
  }
  const years = yearsOf(trips);
  const label = years.length > 1 ? `${years[0]}–${years[years.length - 1]}` : years[0];
  stats = computeStats(trips, label);
  renderRecap(stats);
  if (!map) return;
  const opts = { width: state.size[0], height: state.size[1], length: state.length, name: state.name, pace: state.pace, camera: state.camera };
  renderer =
    state.style === "globe" ? new WrapRenderer(stats, map, opts) : state.style === "journal" ? new JournalRenderer(stats, map, opts) : new FusionRenderer(stats, map, opts);
  playhead = playhead > 0 ? Math.min(playhead, renderer.duration) : 1.6;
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
  $("studio").classList.toggle("is-table", state.view === "table");
  $("stubs").hidden = state.view !== "tickets";
  $("table-wrap").hidden = state.view !== "table";
  $("trip-rows").innerHTML = list
    .map(
      (t) => `<tr data-id="${t.id}" title="Jump the preview to this leg">
        <td>${fmtDate(t.date, { month: "short", day: "numeric", year: "numeric" })}</td>
        <td><span class="c-mode-pill" style="--c:${MODE_COLOR[t.mode]}">${MODE_LABEL[t.mode]}</span></td>
        <td><b>${esc(shortCode(t.from))}</b> → <b>${esc(shortCode(t.to))}</b><div class="muted">${esc(t.from.city)} → ${esc(t.to.city)}</div></td>
        <td>${esc([t.carrier, t.number].filter(Boolean).join(" · "))}</td>
        <td class="num">${fmtInt(t.distanceMi)}${t.distanceGiven ? "" : "<sup title='Estimated'>*</sup>"}</td>
        <td class="num">${fmtHours(t.durationMin)}${t.durationGiven ? "" : "<sup title='Estimated'>*</sup>"}</td>
        <td><button type="button" class="c-x-sm" data-del="${t.id}" aria-label="Remove ${esc(t.from.code)} to ${esc(t.to.code)}">×</button></td>
      </tr>`
    )
    .join("");
  let lastMonth = "";
  $("stubs").innerHTML =
    list
      .map((t) => {
        const month = t.date.slice(0, 7);
        const header = month !== lastMonth ? `<li class="c-month">${MONTHS[Number(t.date.slice(5, 7)) - 1]} ${t.date.slice(0, 4)}</li>` : "";
        lastMonth = month;
        const meta = [t.carrier, t.number].filter(Boolean).join(" · ") || MODE_LABEL[t.mode];
        return `${header}<li class="c-stub" data-id="${t.id}" style="--c:${MODE_COLOR[t.mode]}" tabindex="0" title="Jump the preview to this leg">
          <div class="d"><b>${t.date.slice(8, 10)}</b><span>${fmtDate(t.date, { weekday: "short" })}</span></div>
          <div class="r">
            <div class="codes"><b>${esc(shortCode(t.from))}</b><i aria-hidden="true">→</i><b>${esc(shortCode(t.to))}</b></div>
            <div class="meta">${esc(t.from.city)} → ${esc(t.to.city)}</div>
            <div class="meta">${esc(meta)}</div>
          </div>
          <div class="e"><b>${fmtInt(t.distanceMi)}</b><span>mi${t.distanceGiven ? "" : "*"}</span><span>${fmtHours(t.durationMin)}</span></div>
          <button type="button" class="c-stub-del" data-del="${t.id}" aria-label="Remove ${esc(t.from.code)} to ${esc(t.to.code)}">×</button>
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
  const maxH = Math.min(window.innerHeight * 0.74, 820);
  const maxW = Math.min(phone.parentElement!.clientWidth - 24, 470);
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
  draw();
}

function draw() {
  if (!renderer) return;
  const c = $<HTMLCanvasElement>("preview");
  const ctx = c.getContext("2d")!;
  ctx.setTransform(c.width / renderer.W, 0, 0, c.height / renderer.H, 0, 0);
  renderer.render(ctx, playhead);
  const f = playhead / renderer.duration;
  $<HTMLInputElement>("scrub").value = String(Math.round(f * 1000));
  $("track-fill").style.width = `${f * 100}%`;
  const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
  $("time").textContent = `${fmt(playhead)} / ${fmt(renderer.duration)}`;
  let cur = 0;
  renderer.chapters.forEach((ch, i) => {
    if (playhead >= ch.start) cur = i;
  });
  $("chapters")
    .querySelectorAll("button")
    .forEach((b, i) => b.classList.toggle("is-current", i === cur));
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
  $("btn-play").classList.toggle("is-playing", playing);
  $("btn-play").setAttribute("aria-label", playing ? "Pause" : "Play");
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

async function doExport() {
  if (!renderer || exportAbort) return;
  setPlaying(false);
  const { exportVideo } = await import("./exporter");
  exportAbort = new AbortController();
  $("export-progress").hidden = false;
  $<HTMLButtonElement>("btn-video").disabled = true;
  try {
    const res = await exportVideo(
      renderer,
      (f) => {
        $("export-bar").style.width = `${Math.round(f * 100)}%`;
        $("export-label").textContent = `Rendering… ${Math.round(f * 100)}%`;
      },
      exportAbort.signal
    );
    saveBlob(res.blob, `${fileStem()}.${res.ext}`);
    $("export-note").textContent = res.note ?? `Saved a ${(res.blob.size / 1e6).toFixed(1)} MB ${res.ext.toUpperCase()}.`;
  } catch (e) {
    if ((e as Error).name !== "AbortError") $("export-note").textContent = `Export failed: ${(e as Error).message}`;
  } finally {
    exportAbort = null;
    $("export-progress").hidden = true;
    $<HTMLButtonElement>("btn-video").disabled = false;
    draw();
  }
}

function doPoster() {
  if (!renderer) return;
  const c = document.createElement("canvas");
  c.width = renderer.W;
  c.height = renderer.H;
  renderer.render(c.getContext("2d")!, renderer.posterTime);
  c.toBlob((b) => b && saveBlob(b, `${fileStem()}.png`), "image/png");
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
  $("recap-h").innerHTML = `In ${esc(s.label)} you covered <span class="c-grad">${fmtInt(s.miles)} miles</span> across ${s.countries.length} ${
    s.countries.length === 1 ? "country" : "countries"
  } and ${s.continents.length} ${s.continents.length === 1 ? "continent" : "continents"}, mostly out of ${esc(top ? shortCode(top.item) : "home")}.`;
  $("persona").innerHTML = `<span>Your travel personality</span><strong>${esc(s.persona.title)}</strong><em>${esc(s.persona.line)}</em>`;
  const fig = (n: string, label: string, note = "") => `<figure><b>${esc(n)}</b><figcaption>${esc(label)}${note ? `<span>${esc(note)}</span>` : ""}</figcaption></figure>`;
  $("figures").innerHTML = [
    fig(fmtInt(s.miles), "Miles", s.aroundEarth >= 1 ? `${s.aroundEarth.toFixed(1)}× around the Earth` : `${Math.round(s.aroundEarth * 100)}% around the Earth`),
    fig(fmtInt(s.minutes / 60), "Hours in transit", `${(s.minutes / 1440).toFixed(1)} days`),
    fig(fmtInt(s.legs), "Legs", `${s.journeys} trips · ${s.travelDays} travel days`),
    fig(String(s.countries.length), "Countries", s.continents.join(" · ")),
    fig(String(s.cities.length), "Cities", top ? `Top: ${top.item.city}` : ""),
    fig(s.longest ? `${fmtInt(s.longest.distanceMi)}` : "—", "Longest leg (mi)", s.longest ? `${shortCode(s.longest.from)} → ${shortCode(s.longest.to)}` : ""),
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
        `<div class="${s.busiestMonth?.month === i ? "hot" : ""}" title="${MONTHS[i]}: ${m.legs} legs, ${fmtInt(m.miles)} mi"><span class="bar"><span style="height:${Math.max(3, (m.miles / max) * 100)}%"></span></span><em>${MONTHS[i][0]}</em></div>`
    )
    .join("");
  $("tiles").innerHTML = s.months
    .map(
      (m, i) =>
        `<div class="${s.busiestMonth?.month === i ? "hot" : ""}" style="--v:${m.miles / max}" title="${MONTHS[i]}: ${m.legs} legs, ${fmtInt(m.miles)} mi"><span>${MONTHS[i].slice(0, 3)}</span><b>${m.legs || ""}</b></div>`
    )
    .join("");
  const card = (k: string, v: string, sub = "") => `<div class="card"><span class="k">${esc(k)}</span><strong>${esc(v)}</strong>${sub ? `<span class="sub">${esc(sub)}</span>` : ""}</div>`;
  $("highlights").innerHTML = [
    card("Miles", fmtInt(s.miles), s.aroundEarth >= 1 ? `${s.aroundEarth.toFixed(1)}× around Earth` : `${Math.round(s.aroundEarth * 100)}% around Earth`),
    card("In transit", fmtHours(s.minutes), `${(s.minutes / 1440).toFixed(1)} days`),
    card("Legs", fmtInt(s.legs), `${s.journeys} trips · ${s.travelDays} travel days`),
    card("Countries", String(s.countries.length), s.continents.join(", ")),
    card("Cities", String(s.cities.length)),
    top ? card("Top spot", shortCode(top.item), `${top.item.city} · ${top.count} visits`) : "",
    s.topRoute ? card("Top route", `${shortCode(s.topRoute.a)} ⇄ ${shortCode(s.topRoute.b)}`, `${s.topRoute.count} times`) : "",
    s.longest ? card("Longest", `${fmtInt(s.longest.distanceMi)} mi`, `${shortCode(s.longest.from)} → ${shortCode(s.longest.to)}`) : "",
    s.farthestFromHome && s.home ? card("Farthest from home", s.farthestFromHome.place.city, `${fmtInt(s.farthestFromHome.miles)} mi from ${s.home.city}`) : "",
    s.busiestMonth ? card("Busiest month", MONTHS[s.busiestMonth.month], `${s.busiestMonth.legs} legs`) : "",
    s.weekday ? card("Favorite day", WEEKDAYS[s.weekday.day], `${s.weekday.legs} departures`) : "",
    s.carriers[0] ? card("Top carrier", s.carriers[0].item, `${s.carriers[0].count} legs`) : "",
    card("Est. CO₂", `${(s.co2Kg / 1000).toFixed(1)} t`, "rough per-passenger estimate"),
    s.redEyes ? card("Red-eyes", String(s.redEyes)) : "",
    s.earlyBirds ? card("Before 7am", String(s.earlyBirds), "early departures") : "",
    s.equatorCrossings ? card("Equator crossings", String(s.equatorCrossings)) : "",
    s.international ? card("International legs", String(s.international)) : "",
  ].join("");
  $("facts-total").textContent = fmtInt(s.miles);
  const modes = MODES.filter((m) => s.byMode[m].legs);
  $("modes").innerHTML = modes
    .map(
      (m) =>
        `<div class="c-mode-row" style="--c:${MODE_COLOR[m]}"><span class="lbl"><i></i>${MODE_LABEL[m]}</span><span class="track"><span style="width:${(s.byMode[m].minutes / s.minutes) * 100}%"></span></span><span class="val">${s.byMode[m].legs} · ${fmtHours(s.byMode[m].minutes)}</span></div>`
    )
    .join("");
  const facts: [string, string][] = [
    ["Top route", s.topRoute ? `${shortCode(s.topRoute.a)} ⇄ ${shortCode(s.topRoute.b)} ×${s.topRoute.count}` : "—"],
    ["Farthest from home", s.farthestFromHome ? `${s.farthestFromHome.place.city} · ${fmtInt(s.farthestFromHome.miles)} mi` : "—"],
    ["Busiest month", s.busiestMonth ? `${MONTHS[s.busiestMonth.month]} · ${s.busiestMonth.legs} legs` : "—"],
    ["Favorite day", s.weekday ? WEEKDAYS[s.weekday.day] : "—"],
    ["Biggest day", s.bigDay ? `${fmtDate(s.bigDay.date)} · ${fmtInt(s.bigDay.miles)} mi` : "—"],
    ["Shortest flight", s.shortestFlight ? `${s.shortestFlight.from.code} → ${s.shortestFlight.to.code} · ${fmtInt(s.shortestFlight.distanceMi)} mi` : "—"],
    ["Northernmost", s.extremes?.north.city ?? "—"],
    ["Southernmost", s.extremes?.south.city ?? "—"],
    ["Red-eyes", String(s.redEyes)],
    ["Departures before 7am", String(s.earlyBirds)],
    ["Equator crossings", String(s.equatorCrossings)],
    ["International legs", String(s.international)],
    ["Of the way to the Moon", `${s.toMoonPct.toFixed(1)}%`],
    ["Est. CO₂ (per passenger)", `${(s.co2Kg / 1000).toFixed(1)} t`],
  ];
  $("facts").innerHTML = facts.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join("");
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
  const saved = restore();
  wireControls();
  wireDialog();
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
  if (saved.length) {
    setTrips(saved, true);
    toast(`Welcome back — restored <b>${saved.length}</b> trips saved in this browser.`);
  }
  const [m] = await Promise.all([loadMap(), fonts]);
  map = m;
  $("preview-loading").hidden = true;
  rebuild();
  if (new URLSearchParams(location.search).has("sample")) await loadSample();
}

void init();
