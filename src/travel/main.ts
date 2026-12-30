import "./travel.css";
import { buildTrip, importFile, withUniqueIds, type TripInput } from "./importer";
import { airportOptions, describePlace, loadPlaces, resolvePlace } from "./places";
import { loadMap, MODE_COLOR, WrapRenderer, type CameraMode, type Length, type MapData } from "./renderer";
import { sampleInputs } from "./sample";
import { computeStats, fmtDate, fmtHours, fmtInt, MONTHS, WEEKDAYS, type WrapStats } from "./stats";
import { buildSnapshot, discardStoredTravel, downloadSnapshot, matchesFrozen, parseSettings, readSnapshotFile, scoredKey, type FrozenRecap, type ParsedSnapshot, type SnapshotSettings } from "./snapshot";
import { MODE_LABEL, shortCode, type Mode, type RowIssue, type Trip } from "./types";
import { downloadWorkbook } from "./workbook";
import { preloadAirlineLogos } from "./airlines";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const state = {
  trips: [] as Trip[],
  year: "",
  name: "Daniel",
  size: [1080, 1920] as [number, number],
  length: "standard" as Length,
  pace: 0.5,
  camera: "route" as CameraMode,
};

let map: MapData | null = null;
let renderer: WrapRenderer | null = null;
let stats: WrapStats | null = null;
let playing = false;
let playhead = 0;
let lastTick = 0;
let exportAbort: AbortController | null = null;
/** Saved recap from a session file. Used instead of computeStats while the view still matches. */
let frozen: FrozenRecap | null = null;

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/* ------------------------------------------------------------------ */
/* Data in                                                             */
/* ------------------------------------------------------------------ */

function setStatus(html: string, kind: "ok" | "warn" | "error" = "ok") {
  const el = $("import-status");
  el.hidden = false;
  el.className = `tw-status tw-status-${kind}`;
  el.innerHTML = html;
}

function issuesHtml(issues: RowIssue[]): string {
  if (!issues.length) return "";
  const items = issues
    .slice(0, 12)
    .map((i) => `<li>Row ${i.row}: ${esc(i.message)}</li>`)
    .join("");
  const more = issues.length > 12 ? `<li>…and ${issues.length - 12} more</li>` : "";
  return `<details><summary>${issues.length} row${issues.length === 1 ? "" : "s"} skipped</summary><ul>${items}${more}</ul></details>`;
}

function addTrips(trips: Trip[], replace: boolean) {
  state.trips = replace ? trips : [...state.trips, ...trips];
  state.trips.sort((a, b) => (a.date + (a.departTime ?? "")).localeCompare(b.date + (b.departTime ?? "")));
  const years = yearsOf(state.trips);
  if (!years.includes(state.year) && state.year !== "all") state.year = years[years.length - 1] ?? "all";
  refresh();
}

function yearsOf(trips: Trip[]): string[] {
  return [...new Set(trips.map((t) => t.date.slice(0, 4)))].sort();
}

function editionSettings(): SnapshotSettings {
  return {
    page: "a",
    year: state.year,
    name: state.name,
    size: state.size,
    length: state.length,
    pace: state.pace,
    camera: state.camera,
    modeFilter: "all",
  };
}

function applyEdition(s: SnapshotSettings) {
  state.year = s.year;
  state.name = s.name;
  state.size = s.size;
  state.length = s.length;
  state.pace = s.pace;
  state.camera = s.camera;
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
  addTrips(parsed.trips, true);
  syncEdition();
  return stats === parsed.stats;
}

async function handleFile(file: File) {
  setStatus(`Reading <b>${esc(file.name)}</b>…`);
  try {
    const session = await readSnapshotFile(file);
    if (session) {
      const replace = !state.trips.length || confirm(`Replace the ${state.trips.length} trips you have now? Choose Cancel to add these to them.`);
      if (!replace) {
        frozen = null;
        addTrips(withUniqueIds(state.trips, session.trips), false);
        setStatus(`Added <b>${session.trips.length}</b> trips from <b>${esc(file.name)}</b>. The recap was recalculated because the lists were merged.`);
      } else {
        const kept = restoreSession(session);
        setStatus(
          kept
            ? `Restored <b>${session.trips.length}</b> trips from <b>${esc(file.name)}</b>. Places and recap numbers were kept as saved, so nothing was recalculated.`
            : `Restored <b>${session.trips.length}</b> trips from <b>${esc(file.name)}</b>. Places were kept as saved. This view needed a fresh recap.`
        );
      }
      $("wrap-panel").scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    await loadPlaces();
    const res = await importFile(file);
    if (!res.trips.length) {
      setStatus(`No trips found in <b>${esc(file.name)}</b>.${issuesHtml(res.issues)}`, "error");
      return;
    }
    const replace = !state.trips.length || confirm(`Replace the ${state.trips.length} trips you have now? Choose Cancel to add these to them.`);
    const saved = replace ? parseSettings(res.settings) : null;
    if (saved) {
      frozen = null;
      applyEdition(saved);
    }
    addTrips(res.trips, replace);
    if (saved) syncEdition();
    setStatus(
      `Imported <b>${res.trips.length}</b> trip${res.trips.length === 1 ? "" : "s"} from <b>${esc(file.name)}</b>${res.sheetName ? ` (sheet “${esc(res.sheetName)}”)` : ""}.${issuesHtml(res.issues)}`,
      res.issues.length ? "warn" : "ok"
    );
    $("wrap-panel").scrollIntoView({ behavior: "smooth", block: "start" });
  } catch (e) {
    setStatus(esc((e as Error).message || "That file couldn't be read."), "error");
  }
}

async function loadSample() {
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
  state.year = "";
  addTrips(trips, true);
  setStatus(`Loaded <b>${trips.length}</b> sample trips across 2025–2026 (fictional itinerary).${issuesHtml(issues)}`, issues.length ? "warn" : "ok");
  $("wrap-panel").scrollIntoView({ behavior: "smooth", block: "start" });
}

function wireInputs() {
  const input = $<HTMLInputElement>("file-input");
  input.addEventListener("change", () => {
    if (input.files?.[0]) void handleFile(input.files[0]);
    input.value = "";
  });
  const drop = $("drop-zone");
  drop.addEventListener("dragover", (e) => {
    e.preventDefault();
    drop.classList.add("is-over");
  });
  drop.addEventListener("dragleave", () => drop.classList.remove("is-over"));
  drop.addEventListener("drop", (e) => {
    e.preventDefault();
    drop.classList.remove("is-over");
    const f = e.dataTransfer?.files?.[0];
    if (f) void handleFile(f);
  });
  $("btn-sample").addEventListener("click", () => void loadSample());
  $("btn-template").addEventListener("click", () => void downloadWorkbook(null, "travel-wrap-up-template.xlsx"));
  $("btn-sample-xlsx").addEventListener("click", async () => {
    await loadPlaces();
    const trips = sampleInputs().flatMap((i) => {
      try {
        return [buildTrip(i)];
      } catch {
        return [];
      }
    });
    await downloadWorkbook(trips, "travel-wrap-up-sample.xlsx");
  });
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
    $("import-status").hidden = true;
    refresh();
  });

  // Manual add.
  const form = $<HTMLFormElement>("add-form");
  $("add-details").addEventListener("toggle", async () => {
    await loadPlaces();
    const dl = $("airport-list");
    if (!dl.childElementCount) {
      dl.innerHTML = airportOptions()
        .map(([code, label]) => `<option value="${code}">${esc(label)}</option>`)
        .join("");
    }
  });
  const showResolve = (field: "from" | "to") => {
    const el = form.elements.namedItem(field) as HTMLInputElement;
    const out = form.querySelector<HTMLElement>(`[data-resolve="${field}"]`)!;
    const mode = (form.elements.namedItem("mode") as HTMLSelectElement).value;
    if (!el.value.trim()) {
      out.textContent = "";
      return;
    }
    const p = resolvePlace(el.value, undefined, undefined, mode === "flight");
    out.textContent = p ? `✓ ${describePlace(p)}` : "Not found — try an airport code or “City, Country”";
    out.className = p ? "ok" : "bad";
  };
  for (const f of ["from", "to"] as const) {
    (form.elements.namedItem(f) as HTMLInputElement).addEventListener("input", () => showResolve(f));
  }
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    await loadPlaces();
    const data = Object.fromEntries(new FormData(form).entries()) as Record<string, string>;
    try {
      const trip = buildTrip(data as unknown as TripInput);
      addTrips([trip], false);
      $("add-error").textContent = "";
      const keepDate = data.date;
      form.reset();
      (form.elements.namedItem("date") as HTMLInputElement).value = keepDate;
      (form.elements.namedItem("mode") as HTMLSelectElement).value = trip.mode;
      (form.elements.namedItem("from") as HTMLInputElement).value = trip.toRaw;
      showResolve("from");
      form.querySelector<HTMLElement>('[data-resolve="to"]')!.textContent = "";
      setStatus(`Added ${esc(trip.from.code)} → ${esc(trip.to.code)} on ${fmtDate(trip.date, { month: "short", day: "numeric", year: "numeric" })}.`);
    } catch (err) {
      $("add-error").textContent = (err as Error).message;
    }
  });
}

/* ------------------------------------------------------------------ */
/* Wrap-up                                                             */
/* ------------------------------------------------------------------ */

function chipGroup(id: string, onPick: (v: string) => void) {
  const group = $(id);
  group.addEventListener("click", (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>("button[data-v]");
    if (!btn) return;
    group.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(b === btn)));
    onPick(btn.dataset.v!);
  });
}

function wireControls() {
  chipGroup("year-chips", (v) => {
    state.year = v;
    rebuild();
  });
  chipGroup("opt-format", (v) => {
    state.size = v.split("x").map(Number) as [number, number];
    rebuild();
  });
  chipGroup("opt-length", (v) => {
    state.length = v as Length;
    rebuild();
  });
  chipGroup("opt-pace", (v) => {
    state.pace = Number(v);
    rebuild();
  });
  chipGroup("opt-camera", (v) => {
    state.camera = v as CameraMode;
    rebuild();
  });
  let nameTimer = 0;
  $<HTMLInputElement>("opt-name").addEventListener("input", (e) => {
    state.name = (e.target as HTMLInputElement).value;
    clearTimeout(nameTimer);
    nameTimer = window.setTimeout(rebuild, 250);
  });

  $("btn-play").addEventListener("click", () => setPlaying(!playing));
  const scrub = $<HTMLInputElement>("scrub");
  scrub.addEventListener("input", () => {
    if (!renderer) return;
    playhead = (Number(scrub.value) / 1000) * renderer.duration;
    draw();
  });
  $("canvas-wrap").addEventListener("click", () => setPlaying(!playing));
  $("btn-video").addEventListener("click", () => void doExport());
  $("btn-poster").addEventListener("click", () => void doPoster());
  $("btn-cancel").addEventListener("click", () => exportAbort?.abort());
  window.addEventListener("resize", sizeCanvas);
}

function filteredTrips(): Trip[] {
  return state.year === "all" ? state.trips : state.trips.filter((t) => t.date.startsWith(state.year));
}

function refresh() {
  const has = state.trips.length > 0;
  $("wrap-panel").hidden = !has;
  $("trips-panel").hidden = !has;
  const years = yearsOf(state.trips);
  $("year-chips").innerHTML = [...years, ...(years.length > 1 ? ["all"] : [])]
    .map((y) => `<button type="button" data-v="${y}" aria-pressed="${y === state.year}">${y === "all" ? "All years" : y}</button>`)
    .join("");
  renderTable();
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
  renderInsights(stats);
  if (!map) return;
  renderer = new WrapRenderer(stats, map, {
    width: state.size[0],
    height: state.size[1],
    length: state.length,
    name: state.name,
    pace: state.pace,
    camera: state.camera,
  });
  // Start on a frame with the title showing rather than a blank first frame.
  playhead = playhead > 0 ? Math.min(playhead, renderer.duration) : 1.6;
  sizeCanvas();
}

/* ---------------- Player ---------------- */

const canvas = () => $<HTMLCanvasElement>("preview");

function sizeCanvas() {
  if (!renderer) return;
  const wrap = $("canvas-wrap");
  const aspect = renderer.W / renderer.H;
  // Fit inside the wrap, max 78vh tall.
  const maxH = Math.min(window.innerHeight * 0.78, 900);
  let w = wrap.clientWidth;
  let h = w / aspect;
  if (h > maxH) {
    h = maxH;
    w = h * aspect;
  }
  const c = canvas();
  c.style.width = `${w}px`;
  c.style.height = `${h}px`;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  c.width = Math.round(w * dpr);
  c.height = Math.round(h * dpr);
  draw();
}

function draw() {
  if (!renderer) return;
  const c = canvas();
  const ctx = c.getContext("2d")!;
  ctx.setTransform(c.width / renderer.W, 0, 0, c.height / renderer.H, 0, 0);
  renderer.render(ctx, playhead);
  const scrub = $<HTMLInputElement>("scrub");
  scrub.value = String(Math.round((playhead / renderer.duration) * 1000));
  const f = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
  $("time").textContent = `${f(playhead)} / ${f(renderer.duration)}`;
}

function setPlaying(on: boolean) {
  playing = on && !!renderer;
  $("btn-play").classList.toggle("is-playing", playing);
  $("btn-play").setAttribute("aria-label", playing ? "Pause" : "Play");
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

const fileStem = () => `travel-wrap-up-${stats?.label.replace(/[^0-9]+/g, "-") ?? "year"}-${state.size.join("x")}`;

async function doExport() {
  if (!renderer || exportAbort) return;
  setPlaying(false);
  const { exportVideo } = await import("./exporter");
  exportAbort = new AbortController();
  const bar = $("export-bar");
  $("export-progress").hidden = false;
  $<HTMLButtonElement>("btn-video").disabled = true;
  $("export-note").textContent = "";
  try {
    const res = await exportVideo(
      renderer,
      (f) => {
        bar.style.width = `${Math.round(f * 100)}%`;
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

async function doPoster() {
  if (!renderer) return;
  const c = document.createElement("canvas");
  c.width = renderer.W;
  c.height = renderer.H;
  renderer.render(c.getContext("2d")!, renderer.posterTime);
  c.toBlob((b) => b && saveBlob(b, `${fileStem()}.png`), "image/png");
}

/* ---------------- Insights ---------------- */

function renderInsights(s: WrapStats) {
  const top = s.topAirports[0] ?? s.places[0];
  const modes = (Object.keys(s.byMode) as Mode[]).filter((m) => s.byMode[m].legs);
  const card = (k: string, v: string, sub = "") =>
    `<div class="tw-card"><span class="k">${esc(k)}</span><strong>${esc(v)}</strong>${sub ? `<span class="sub">${esc(sub)}</span>` : ""}</div>`;
  const list = (title: string, rows: [string, string][]) =>
    rows.length
      ? `<div class="tw-list"><h3>${esc(title)}</h3><ol>${rows.map(([a, b]) => `<li><span>${esc(a)}</span><b>${esc(b)}</b></li>`).join("")}</ol></div>`
      : "";
  const maxMonth = Math.max(...s.months.map((m) => m.miles), 1);
  $("insights").innerHTML = `
    <p class="tw-persona"><span>Your travel personality</span><strong>${esc(s.persona.title)}</strong><em>${esc(s.persona.line)}</em></p>
    <div class="tw-cards">
      ${card("Miles", fmtInt(s.miles), s.aroundEarth >= 1 ? `${s.aroundEarth.toFixed(1)}× around Earth` : `${Math.round(s.aroundEarth * 100)}% around Earth`)}
      ${card("In transit", fmtHours(s.minutes), `${(s.minutes / 1440).toFixed(1)} days`)}
      ${card("Legs", fmtInt(s.legs), `${s.journeys} trips · ${s.travelDays} travel days`)}
      ${card("Countries", String(s.countries.length), s.continents.join(", "))}
      ${card("Cities", String(s.cities.length))}
      ${card("Top spot", top ? top.item.code : "—", top ? `${top.item.city} · ${top.count} visits` : "")}
      ${s.topRoute ? card("Top route", `${shortCode(s.topRoute.a)} ⇄ ${shortCode(s.topRoute.b)}`, `${s.topRoute.count} times`) : ""}
      ${s.longest ? card("Longest", `${fmtInt(s.longest.distanceMi)} mi`, `${s.longest.from.code} → ${s.longest.to.code}`) : ""}
      ${s.farthestFromHome && s.home ? card("Farthest from home", s.farthestFromHome.place.city, `${fmtInt(s.farthestFromHome.miles)} mi from ${s.home.city}`) : ""}
      ${s.busiestMonth ? card("Busiest month", MONTHS[s.busiestMonth.month], `${s.busiestMonth.legs} legs`) : ""}
      ${s.weekday ? card("Favorite day", WEEKDAYS[s.weekday.day], `${s.weekday.legs} departures`) : ""}
      ${card("Est. CO₂", `${(s.co2Kg / 1000).toFixed(1)} t`, "rough per-passenger estimate")}
      ${s.redEyes ? card("Red-eyes", String(s.redEyes)) : ""}
      ${s.earlyBirds ? card("Before 7am", String(s.earlyBirds), "early departures") : ""}
      ${s.equatorCrossings ? card("Equator crossings", String(s.equatorCrossings)) : ""}
      ${s.international ? card("International legs", String(s.international)) : ""}
    </div>
    <div class="tw-modes">
      ${modes
        .map(
          (m) =>
            `<div class="tw-mode"><span class="dot" style="background:${MODE_COLOR[m]}"></span><span>${MODE_LABEL[m]}</span><b>${s.byMode[m].legs}</b><span class="muted">${fmtInt(s.byMode[m].miles)} mi · ${fmtHours(s.byMode[m].minutes)}</span></div>`
        )
        .join("")}
    </div>
    <div class="tw-months" aria-label="Miles by month">
      ${s.months
        .map(
          (m, i) =>
            `<div class="bar${s.busiestMonth?.month === i ? " hot" : ""}" title="${MONTHS[i]}: ${fmtInt(m.miles)} mi, ${m.legs} legs"><span style="height:${Math.max(2, (m.miles / maxMonth) * 100)}%"></span><em>${MONTHS[i][0]}</em></div>`
        )
        .join("")}
    </div>
    <div class="tw-lists">
      ${list("Top airports & places", (s.topAirports.length ? s.topAirports : s.places).slice(0, 5).map((p) => [`${p.item.code} · ${p.item.city}`, String(p.count)]))}
      ${list("Countries", s.countries.slice(0, 8).map((c) => [c.item, String(c.count)]))}
      ${list("Carriers", s.carriers.slice(0, 5).map((c) => [c.item, String(c.count)]))}
    </div>`;
}

/* ---------------- Table ---------------- */

function renderTable() {
  $("trip-count").textContent = state.trips.length ? `(${state.trips.length})` : "";
  $("trip-rows").innerHTML = state.trips
    .map(
      (t) => `<tr>
        <td>${fmtDate(t.date, { month: "short", day: "numeric", year: "numeric" })}</td>
        <td><span class="tw-mode-pill" style="--c:${MODE_COLOR[t.mode]}">${MODE_LABEL[t.mode]}</span></td>
        <td><b>${esc(t.from.code)}</b> → <b>${esc(t.to.code)}</b><span class="muted"> ${esc(t.from.city)} → ${esc(t.to.city)}</span></td>
        <td>${esc([t.carrier, t.number].filter(Boolean).join(" · "))}</td>
        <td class="num">${fmtInt(t.distanceMi)}${t.distanceGiven ? "" : "<sup title='Estimated'>*</sup>"}</td>
        <td class="num">${fmtHours(t.durationMin)}${t.durationGiven ? "" : "<sup title='Estimated'>*</sup>"}</td>
        <td><button type="button" class="tw-x" data-del="${esc(t.id)}" aria-label="Remove ${esc(t.from.code)} to ${esc(t.to.code)}">×</button></td>
      </tr>`
    )
    .join("");
}

function wireTable() {
  $("trip-rows").addEventListener("click", (e) => {
    const id = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-del]")?.dataset.del;
    if (!id) return;
    state.trips = state.trips.filter((t) => t.id !== id);
    refresh();
  });
}

/* ------------------------------------------------------------------ */

async function init() {
  discardStoredTravel();
  wireInputs();
  wireControls();
  wireTable();
  void loadPlaces().catch((e) => setStatus(esc((e as Error).message), "error"));
  const fontsReady = Promise.all(
    [500, 600, 700, 800, 900].map((w) => document.fonts.load(`${w} 40px Archivo`).catch(() => undefined))
  );
  const [m] = await Promise.all([loadMap(), fontsReady, preloadAirlineLogos()]);
  map = m;
  $("preview-loading").hidden = true;
  rebuild();
  // Handy for testing: /travel/?sample loads the sample right away.
  if (new URLSearchParams(location.search).has("sample")) await loadSample();
}

void init();
