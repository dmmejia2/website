/** Version B page: "Travel Journal". Same data engine as Version A, different interface and video style. */
import "./journal.css";
import { geoNaturalEarth1, geoPath } from "d3-geo";
import { buildTrip, importFile, withUniqueIds, type TripInput } from "./importer";
import { airportOptions, describePlace, loadPlaces, resolvePlace } from "./places";
import { loadMap, type CameraMode, type Length, type MapData } from "./renderer";
import { INK, J_MODE_COLOR, JournalRenderer, PAPER } from "./renderer-journal";
import { sampleInputs } from "./sample";
import { computeStats, fmtDate, fmtHours, fmtInt, MONTHS, WEEKDAYS, type WrapStats } from "./stats";
import { buildSnapshot, discardStoredTravel, downloadSnapshot, matchesFrozen, parseSettings, readSnapshotFile, scoredKey, type FrozenRecap, type ParsedSnapshot, type SnapshotSettings } from "./snapshot";
import { airlineBadgeHtml, preloadAirlineLogos } from "./airlines";
import { MODE_LABEL, MODES, shortCode, type Mode, type RowIssue, type Trip } from "./types";
import { downloadWorkbook } from "./workbook";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const state = {
  trips: [] as Trip[],
  year: "",
  name: "Daniel",
  size: [1080, 1920] as [number, number],
  length: "standard" as Length,
  pace: 0.5,
  camera: "route" as CameraMode,
  modeFilter: "all" as Mode | "all",
};

let map: MapData | null = null;
let renderer: JournalRenderer | null = null;
let stats: WrapStats | null = null;
let playing = false;
let playhead = 0;
let lastTick = 0;
let exportAbort: AbortController | null = null;
/** Saved recap from a session file. Used instead of computeStats while the view still matches. */
let frozen: FrozenRecap | null = null;
/** The big play button only shows until the first interaction with the preview. */
let touched = false;
function touch() {
  if (touched) return;
  touched = true;
  $("play-overlay").hidden = true;
}

/* ---------------- Toast ---------------- */

let toastTimer = 0;
function toast(html: string, kind: "ok" | "warn" | "error" = "ok", sticky = false) {
  const el = $("toast");
  el.innerHTML = `${html}<button type="button" class="jb-toast-x" aria-label="Dismiss">×</button>`;
  el.className = `jb-toast jb-toast-${kind}`;
  el.hidden = false;
  el.querySelector("button")!.addEventListener("click", () => (el.hidden = true));
  clearTimeout(toastTimer);
  if (!sticky) toastTimer = window.setTimeout(() => (el.hidden = true), 6000);
}

function issuesHtml(issues: RowIssue[]) {
  if (!issues.length) return "";
  return `<details><summary>${issues.length} row${issues.length === 1 ? "" : "s"} skipped</summary><ul>${issues
    .slice(0, 10)
    .map((i) => `<li>Row ${i.row}: ${esc(i.message)}</li>`)
    .join("")}</ul></details>`;
}

/* ---------------- Data ---------------- */

const yearsOf = (trips: Trip[]) => [...new Set(trips.map((t) => t.date.slice(0, 4)))].sort();

function setTrips(trips: Trip[], replace: boolean) {
  state.trips = (replace ? trips : [...state.trips, ...trips]).sort((a, b) =>
    (a.date + (a.departTime ?? "")).localeCompare(b.date + (b.departTime ?? ""))
  );
  const years = yearsOf(state.trips);
  if (state.year !== "all" && !years.includes(state.year)) state.year = years[years.length - 1] ?? "all";
  refresh();
}

function editionSettings(): SnapshotSettings {
  return {
    page: "b",
    year: state.year,
    name: state.name,
    size: state.size,
    length: state.length,
    pace: state.pace,
    camera: state.camera,
    modeFilter: state.modeFilter,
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
}

function syncEdition() {
  const press = (id: string, v: string) =>
    $(id)
      .querySelectorAll<HTMLButtonElement>("button[data-v]")
      .forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.v === v)));
  press("opt-format", state.size.join("x"));
  press("opt-length", state.length);
  press("opt-pace", String(state.pace));
  press("opt-camera", state.camera);
  $<HTMLInputElement>("opt-name").value = state.name;
}

function restoreSession(parsed: ParsedSnapshot): boolean {
  applyEdition(parsed.settings);
  frozen = { key: scoredKey(parsed.scored), stats: parsed.stats };
  setTrips(parsed.trips, true);
  syncEdition();
  return stats === parsed.stats;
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
    if (saved) syncEdition();
    toast(`Printed <b>${res.trips.length}</b> tickets from <b>${esc(file.name)}</b>.${issuesHtml(res.issues)}`, res.issues.length ? "warn" : "ok", !!res.issues.length);
  } catch (e) {
    toast(esc((e as Error).message || "That file couldn't be read."), "error", true);
  }
}

async function sampleTrips(): Promise<{ trips: Trip[]; issues: RowIssue[] }> {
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
  toast(`Loaded <b>${trips.length}</b> sample tickets (a fictional itinerary).${issuesHtml(issues)}`, issues.length ? "warn" : "ok");
}

/* ---------------- Add dialog ---------------- */

function wireDialog() {
  const dlg = $<HTMLDialogElement>("add-dialog");
  const form = $<HTMLFormElement>("add-form");
  const open = async () => {
    await loadPlaces();
    const dl = $("airport-list");
    if (!dl.childElementCount)
      dl.innerHTML = airportOptions()
        .map(([c, l]) => `<option value="${c}">${esc(l)}</option>`)
        .join("");
    const date = form.elements.namedItem("date") as HTMLInputElement;
    if (!date.value) date.value = new Date().toISOString().slice(0, 10);
    dlg.showModal();
    (form.elements.namedItem("from") as HTMLInputElement).focus();
  };
  $("btn-add").addEventListener("click", () => void open());
  $("btn-add-empty").addEventListener("click", () => void open());
  $("add-close").addEventListener("click", () => dlg.close());
  const mode = () => (form.querySelector<HTMLInputElement>('input[name="mode"]:checked')?.value ?? "flight") as Mode;
  const resolveHint = (field: "from" | "to") => {
    const el = form.elements.namedItem(field) as HTMLInputElement;
    const out = form.querySelector<HTMLElement>(`[data-resolve="${field}"]`)!;
    if (!el.value.trim()) {
      out.textContent = "";
      return;
    }
    const p = resolvePlace(el.value, undefined, undefined, mode() === "flight");
    out.textContent = p ? describePlace(p) : "Not found — try a code or “City, Country”";
    out.className = p ? "ok" : "bad";
  };
  for (const f of ["from", "to"] as const) (form.elements.namedItem(f) as HTMLInputElement).addEventListener("input", () => resolveHint(f));
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    await loadPlaces();
    const data = Object.fromEntries(new FormData(form).entries()) as Record<string, string>;
    try {
      const trip = buildTrip(data as unknown as TripInput);
      setTrips([trip], false);
      $("add-error").textContent = "";
      toast(`Ticket printed: <b>${esc(shortCode(trip.from))} → ${esc(shortCode(trip.to))}</b>, ${fmtDate(trip.date, { month: "short", day: "numeric", year: "numeric" })}.`);
      if ($<HTMLInputElement>("add-another").checked) {
        // Next leg starts where this one ended.
        for (const k of ["to", "departTime", "arriveTime", "number", "seat", "notes"]) (form.elements.namedItem(k) as HTMLInputElement).value = "";
        (form.elements.namedItem("from") as HTMLInputElement).value = trip.toRaw;
        resolveHint("from");
        resolveHint("to");
        (form.elements.namedItem("to") as HTMLInputElement).focus();
      } else dlg.close();
    } catch (err) {
      $("add-error").textContent = (err as Error).message;
    }
  });
}

/* ---------------- Controls ---------------- */

function seg(id: string, onPick: (v: string) => void) {
  const g = $(id);
  g.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>("button[data-v]");
    if (!b) return;
    g.querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
    onPick(b.dataset.v!);
  });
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
  const over = (on: boolean) => (e: DragEvent) => {
    e.preventDefault();
    drop.classList.toggle("is-over", on);
  };
  drop.addEventListener("dragover", over(true));
  drop.addEventListener("dragleave", over(false));
  drop.addEventListener("drop", (e) => {
    over(false)(e);
    const f = e.dataTransfer?.files?.[0];
    if (f) void handleFile(f);
  });
  // Dropping anywhere on the workspace also imports.
  document.addEventListener("dragover", (e) => e.preventDefault());
  document.addEventListener("drop", (e) => {
    if ((e.target as HTMLElement).closest("#drop-zone")) return;
    e.preventDefault();
    const f = e.dataTransfer?.files?.[0];
    if (f) void handleFile(f);
  });

  $("btn-sample").addEventListener("click", () => void loadSample());
  $("btn-template").addEventListener("click", () => void downloadWorkbook(null, "travel-wrap-up-template.xlsx"));
  $("btn-sample-xlsx").addEventListener("click", async () => void downloadWorkbook((await sampleTrips()).trips, "travel-wrap-up-sample.xlsx"));
  $("btn-export-trips").addEventListener("click", () => void downloadWorkbook(state.trips, `my-trips-${new Date().toISOString().slice(0, 10)}.xlsx`, editionSettings()));
  $("btn-session").addEventListener("click", () => {
    if (!stats) return;
    downloadSnapshot(
      buildSnapshot({
        settings: editionSettings(),
        trips: state.trips,
        scoredTrips: filteredTrips(),
        stats,
        home: "",
        excludedModes: [],
      })
    );
  });
  $("btn-clear").addEventListener("click", () => {
    if (!confirm("Remove all trips from this page?")) return;
    state.trips = [];
    frozen = null;
    refresh();
  });

  seg("year-seg", (v) => {
    state.year = v;
    renderLedger();
    rebuild();
  });
  seg("opt-format", (v) => {
    state.size = v.split("x").map(Number) as [number, number];
    rebuild();
  });
  seg("opt-length", (v) => {
    state.length = v as Length;
    rebuild();
  });
  seg("opt-pace", (v) => {
    state.pace = Number(v);
    rebuild();
  });
  seg("opt-camera", (v) => {
    state.camera = v as CameraMode;
    rebuild();
  });
  let nameTimer = 0;
  $<HTMLInputElement>("opt-name").addEventListener("input", (e) => {
    state.name = (e.target as HTMLInputElement).value;
    clearTimeout(nameTimer);
    nameTimer = window.setTimeout(rebuild, 250);
  });

  $("mode-filter").addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>("button[data-m]");
    if (!b) return;
    state.modeFilter = b.dataset.m as Mode | "all";
    renderLedger();
  });
  $("stubs").addEventListener("click", (e) => {
    const del = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-del]")?.dataset.del;
    if (del) {
      state.trips = state.trips.filter((t) => t.id !== del);
      refresh();
      return;
    }
    // Clicking a stub jumps the preview to that leg.
    const id = (e.target as HTMLElement).closest<HTMLElement>("[data-id]")?.dataset.id;
    if (id && renderer) {
      const t = renderer.legStart(id);
      if (t != null) {
        playhead = t;
        touch();
        draw();
      }
    }
  });

  $("btn-play").addEventListener("click", () => setPlaying(!playing));
  $("play-overlay").addEventListener("click", () => setPlaying(true));
  $("preview").addEventListener("click", () => setPlaying(!playing));
  $<HTMLInputElement>("scrub").addEventListener("input", (e) => {
    if (!renderer) return;
    playhead = (Number((e.target as HTMLInputElement).value) / 1000) * renderer.duration;
    touch();
    draw();
  });
  $("chapters").addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>("button[data-t]");
    if (!b || !renderer) return;
    playhead = Number(b.dataset.t) + 0.6;
    touch();
    draw();
  });
  $("btn-video").addEventListener("click", () => void doExport());
  $("btn-poster").addEventListener("click", () => void doPoster());
  $("btn-receipt").addEventListener("click", () => void doReceipt());
  $("btn-receipt-print").addEventListener("click", () => void doReceipt());
  $("btn-cancel").addEventListener("click", () => exportAbort?.abort());
  window.addEventListener("resize", () => {
    sizeCanvas();
    if (stats) drawRoutesMap(stats);
  });
  document.addEventListener("keydown", (e) => {
    if (e.code === "Space" && renderer && !(e.target as HTMLElement).closest("input,textarea,button,dialog")) {
      e.preventDefault();
      setPlaying(!playing);
    }
  });
}

/* ---------------- Refresh ---------------- */

function filteredTrips() {
  return state.year === "all" ? state.trips : state.trips.filter((t) => t.date.startsWith(state.year));
}

function refresh() {
  const has = state.trips.length > 0;
  $("cover").hidden = has;
  $("work").hidden = !has;
  $("recap").hidden = !has;
  const years = yearsOf(state.trips);
  $("year-seg").innerHTML = [...years, ...(years.length > 1 ? ["all"] : [])]
    .map((y) => `<button type="button" data-v="${y}" aria-pressed="${y === state.year}">${y === "all" ? "All" : y}</button>`)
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
  const scored = { year: state.year, home: "", excludedModes: [] as Mode[], tripIds: trips.map((t) => t.id) };
  stats = matchesFrozen(frozen, scored) ? frozen.stats : computeStats(trips, label);
  renderRecap(stats);
  if (!map) return;
  renderer = new JournalRenderer(stats, map, { width: state.size[0], height: state.size[1], length: state.length, name: state.name, pace: state.pace, camera: state.camera, allTrips: state.trips });
  playhead = playhead > 0 ? Math.min(playhead, renderer.duration) : 1.8;
  renderChapters();
  sizeCanvas();
}

/* ---------------- Ledger ---------------- */

function renderLedger() {
  $("trip-count").textContent = state.trips.length ? (state.year === "all" ? String(state.trips.length) : `${filteredTrips().length} in ${state.year}`) : "";
  const inYear = filteredTrips();
  const counts = new Map<Mode, number>();
  for (const t of inYear) counts.set(t.mode, (counts.get(t.mode) ?? 0) + 1);
  $("mode-filter").innerHTML = [
    `<button type="button" data-m="all" aria-pressed="${state.modeFilter === "all"}">All</button>`,
    ...MODES.filter((m) => counts.get(m)).map(
      (m) => `<button type="button" data-m="${m}" aria-pressed="${state.modeFilter === m}" style="--c:${J_MODE_COLOR[m]}">${MODE_LABEL[m].split(" ")[0]} <span>${counts.get(m)}</span></button>`
    ),
  ].join("");
  const list = inYear.filter((t) => state.modeFilter === "all" || t.mode === state.modeFilter);
  let lastMonth = "";
  $("stubs").innerHTML = list
    .map((t) => {
      const month = t.date.slice(0, 7);
      const header =
        month !== lastMonth
          ? `<li class="jb-month">${MONTHS[Number(t.date.slice(5, 7)) - 1]} ${t.date.slice(0, 4)}</li>`
          : "";
      lastMonth = month;
      const meta = [t.carrier, t.number].filter(Boolean).join(" · ") || MODE_LABEL[t.mode];
      const air = t.mode === "flight" ? airlineBadgeHtml(t.carrier, esc) : "";
      return `${header}<li class="jb-stub" data-id="${esc(t.id)}" style="--c:${J_MODE_COLOR[t.mode]}" tabindex="0" title="Jump the preview to this leg">
        <div class="jb-stub-date"><b>${t.date.slice(8, 10)}</b><span>${fmtDate(t.date, { weekday: "short" })}</span></div>
        <div class="jb-stub-route">
          <div class="codes">${air}<b>${esc(shortCode(t.from))}</b><i aria-hidden="true">→</i><b>${esc(shortCode(t.to))}</b></div>
          <div class="meta">${esc(t.from.city)} → ${esc(t.to.city)}</div>
          <div class="meta">${esc(meta)}</div>
        </div>
        <div class="jb-stub-end"><b>${fmtInt(t.distanceMi)}</b><span>mi${t.distanceGiven ? "" : "*"}</span><span>${fmtHours(t.durationMin)}</span></div>
        <button type="button" class="jb-stub-del" data-del="${esc(t.id)}" aria-label="Remove ${esc(t.from.code)} to ${esc(t.to.code)}">×</button>
      </li>`;
    })
    .join("");
}

/* ---------------- Player ---------------- */

function sizeCanvas() {
  if (!renderer) return;
  const phone = $("phone");
  const c = $<HTMLCanvasElement>("preview");
  const aspect = renderer.W / renderer.H;
  const maxH = Math.min(window.innerHeight * 0.74, 820);
  const maxW = Math.min(phone.parentElement!.clientWidth, 460);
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
  const chs = renderer.chapters;
  let cur = 0;
  chs.forEach((ch, i) => {
    if (playhead >= ch.start) cur = i;
  });
  $("chapters")
    .querySelectorAll("button")
    .forEach((b, i) => b.classList.toggle("is-current", i === cur));
}

function renderChapters() {
  if (!renderer) return;
  const d = renderer.duration;
  $("chapters").innerHTML = renderer.chapters
    .map((c, i) => `<button type="button" data-t="${c.start}"><span>${String(i + 1).padStart(2, "0")}</span>${esc(c.label)}</button>`)
    .join("");
  $("track-marks").innerHTML = renderer.chapters
    .slice(1)
    .map((c) => `<i style="left:${(c.start / d) * 100}%"></i>`)
    .join("");
}

function setPlaying(on: boolean) {
  playing = on && !!renderer;
  $("btn-play").classList.toggle("is-playing", playing);
  $("btn-play").setAttribute("aria-label", playing ? "Pause" : "Play");
  if (playing) touch();
  if (playing) {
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

const fileStem = () => `travel-journal-${stats?.label.replace(/[^0-9]+/g, "-") ?? "year"}-${state.size.join("x")}`;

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
        $("export-label").textContent = `Printing frames… ${Math.round(f * 100)}%`;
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
  c.toBlob((b) => b && saveBlob(b, `${fileStem()}-passport.png`), "image/png");
}

async function doReceipt() {
  if (!renderer) return;
  await document.fonts.ready;
  const c = document.createElement("canvas");
  c.width = renderer.W;
  c.height = renderer.H;
  renderer.renderReceipt(c.getContext("2d")!);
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
  // Fit to the great-circle routes themselves so arcs that bulge north stay in frame.
  const proj = geoNaturalEarth1().fitExtent(
    [
      [28, 28],
      [w - 28, h - 28],
    ],
    { type: "MultiLineString", coordinates: s.trips.map((t) => [[t.from.lon, t.from.lat], [t.to.lon, t.to.lat]]) }
  );
  // Don't zoom in past a regional view for very local years.
  if (proj.scale() > w * 2.2) proj.scale(w * 2.2);
  const path = geoPath(proj, ctx);
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, w, h);
  ctx.beginPath();
  path(map.land);
  ctx.fillStyle = "#E6D9BE";
  ctx.fill();
  ctx.strokeStyle = "rgba(27,35,64,0.5)";
  ctx.lineWidth = 0.8;
  ctx.stroke();
  ctx.beginPath();
  path(map.borders);
  ctx.setLineDash([3, 3]);
  ctx.strokeStyle = "rgba(27,35,64,0.25)";
  ctx.stroke();
  ctx.setLineDash([]);
  for (const t of s.trips) {
    ctx.beginPath();
    path({ type: "LineString", coordinates: [[t.from.lon, t.from.lat], [t.to.lon, t.to.lat]] });
    ctx.strokeStyle = J_MODE_COLOR[t.mode];
    ctx.lineWidth = 2.2;
    ctx.setLineDash(t.mode === "flight" ? [] : [5, 4]);
    ctx.globalAlpha = 0.85;
    ctx.stroke();
  }
  ctx.setLineDash([]);
  ctx.globalAlpha = 1;
  const labelled = new Set<string>();
  const boxes: [number, number, number, number][] = [];
  ctx.font = "500 11px 'DM Mono', monospace";
  for (const p of s.places) {
    const xy = proj([p.item.lon, p.item.lat]);
    if (!xy) continue;
    ctx.beginPath();
    ctx.arc(xy[0], xy[1], 3 + Math.min(4, p.count / 3), 0, Math.PI * 2);
    ctx.fillStyle = "#FFFBF2";
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    const code = shortCode(p.item);
    const tw = ctx.measureText(code).width;
    const box: [number, number, number, number] = [xy[0] + 6, xy[1] - 8, tw + 2, 13];
    const hit = boxes.some((b) => box[0] < b[0] + b[2] && box[0] + box[2] > b[0] && box[1] < b[1] + b[3] && box[1] + box[3] > b[1]);
    if (labelled.size < 28 && !labelled.has(code) && !hit) {
      labelled.add(code);
      boxes.push(box);
      ctx.lineWidth = 3;
      ctx.strokeStyle = PAPER;
      ctx.strokeText(code, xy[0] + 7, xy[1] + 4);
      ctx.fillStyle = INK;
      ctx.fillText(code, xy[0] + 7, xy[1] + 4);
    }
  }
}

function renderRecap(s: WrapStats) {
  $("recap-kicker").textContent = `The recap · ${s.label}`;
  const top = s.topAirports[0] ?? s.places[0];
  $("recap-h").innerHTML = `In ${esc(s.label)} you covered <em>${fmtInt(s.miles)} miles</em> across ${s.countries.length} ${
    s.countries.length === 1 ? "country" : "countries"
  }, mostly out of ${esc(top ? shortCode(top.item) : "home")}.`;
  const modes = MODES.filter((m) => s.byMode[m].legs);
  $("legend").innerHTML = modes
    .map((m) => `<span><i style="--c:${J_MODE_COLOR[m]}" class="${m === "flight" ? "" : "dash"}"></i>${MODE_LABEL[m]} · ${s.byMode[m].legs}</span>`)
    .join("");
  const fig = (n: string, label: string, note = "") => `<figure><b${/^[\d,.]+$/.test(n) ? "" : ' class="is-word"'}>${esc(n)}</b><figcaption>${esc(label)}${note ? `<span>${esc(note)}</span>` : ""}</figcaption></figure>`;
  $("figures").innerHTML = [
    fig(fmtInt(s.miles), "miles", s.aroundEarth >= 1 ? `${s.aroundEarth.toFixed(1)}× around the Earth` : `${Math.round(s.aroundEarth * 100)}% of the way around`),
    fig(fmtInt(s.minutes / 60), "hours in transit", `${(s.minutes / 1440).toFixed(1)} days`),
    fig(fmtInt(s.legs), "legs", `${s.journeys} trips · ${s.travelDays} travel days`),
    fig(String(s.cities.length), "cities", s.continents.join(" · ")),
    fig(s.persona.title.replace(/^The /, ""), "travel type", s.persona.line),
  ].join("");
  const rows = (s.topAirports.length ? s.topAirports : s.places).slice(0, 7);
  $("board").innerHTML = `<thead><tr><th>Code</th><th>City</th><th>Visits</th></tr></thead><tbody>${rows
    .map(
      (r) =>
        `<tr><td>${[...shortCode(r.item)].map((ch) => `<span>${esc(ch)}</span>`).join("")}</td><td>${esc(r.item.city)}</td><td>${String(r.count).padStart(2, "0")}</td></tr>`
    )
    .join("")}</tbody>`;
  const max = Math.max(...s.months.map((m) => m.miles), 1);
  $("cal").innerHTML = s.months
    .map(
      (m, i) =>
        `<div class="${s.busiestMonth?.month === i ? "hot" : ""}" style="--v:${m.miles / max}" title="${MONTHS[i]}: ${m.legs} legs, ${fmtInt(m.miles)} mi"><span>${MONTHS[i].slice(0, 3)}</span><b>${m.legs || ""}</b></div>`
    )
    .join("");
  const colors = ["#E4572E", "#2A9D8F", "#3A6EA5", "#8E5572", "#E9A23B", "#1B2340"];
  $("stamps").innerHTML = s.countries
    .map((c, i) => `<span style="--c:${colors[i % colors.length]};--r:${((i * 37) % 17) - 8}deg">${esc(c.item)}<small>${c.count}</small></span>`)
    .join("");
  const facts: [string, string][] = [
    ["Longest leg", s.longest ? `${shortCode(s.longest.from)}→${shortCode(s.longest.to)} ${fmtInt(s.longest.distanceMi)} mi` : "—"],
    ["Top route", s.topRoute ? `${shortCode(s.topRoute.a)}⇄${shortCode(s.topRoute.b)} ×${s.topRoute.count}` : "—"],
    ["Farthest from home", s.farthestFromHome ? `${s.farthestFromHome.place.city}` : "—"],
    ["Busiest month", s.busiestMonth ? MONTHS[s.busiestMonth.month] : "—"],
    ["Favorite day", s.weekday ? WEEKDAYS[s.weekday.day] : "—"],
    ["Top carrier", s.carriers[0]?.item ?? "—"],
    ["Red-eyes", String(s.redEyes)],
    ["Before 7am", String(s.earlyBirds)],
    ["Equator crossings", String(s.equatorCrossings)],
    ["International legs", String(s.international)],
    ["Est. CO₂", `${(s.co2Kg / 1000).toFixed(1)} t`],
  ];
  $("receipt").innerHTML = `<h3>Fast facts</h3><dl>${facts.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join("")}</dl><p class="total"><span>Total miles</span><b>${fmtInt(s.miles)}</b></p>`;
  requestAnimationFrame(() => drawRoutesMap(s));
}

/* ---------------- Init ---------------- */

async function init() {
  discardStoredTravel();
  wireControls();
  wireDialog();
  void loadPlaces().catch((e) => toast(esc((e as Error).message), "error", true));
  const fonts = Promise.all(
    ["900 40px Fraunces", "800 40px Fraunces", "500 40px Fraunces", "italic 500 40px Fraunces", "500 40px 'DM Mono'", "500 40px 'DM Sans'", "600 40px 'DM Sans'"].map((f) =>
      document.fonts.load(f).catch(() => undefined)
    )
  );
  const [m] = await Promise.all([loadMap(), fonts, preloadAirlineLogos()]);
  map = m;
  $("preview-loading").hidden = true;
  rebuild();
  if (new URLSearchParams(location.search).has("sample")) await loadSample();
}

void init();
