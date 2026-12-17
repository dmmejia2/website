import { haversineMi } from "./geo";
import { resolvePlace } from "./places";
import type { Mode, RowIssue, Trip } from "./types";

type Field =
  | "date"
  | "mode"
  | "from"
  | "to"
  | "departTime"
  | "arriveTime"
  | "carrier"
  | "number"
  | "vehicle"
  | "seat"
  | "cabin"
  | "distance"
  | "duration"
  | "purpose"
  | "tripName"
  | "notes"
  | "fromLat"
  | "fromLon"
  | "toLat"
  | "toLon";

/** Header patterns, checked in order against the normalized header text. */
const HEADER_PATTERNS: [Field, RegExp][] = [
  ["fromLat", /^(from|origin|source|start|departure) (lat|latitude)$/],
  ["fromLon", /^(from|origin|source|start|departure) (lon|lng|long|longitude)$/],
  ["toLat", /^(to|destination|dest|end|arrival) (lat|latitude)$/],
  ["toLon", /^(to|destination|dest|end|arrival) (lon|lng|long|longitude)$/],
  ["departTime", /^(departure|depart|dep|start|leave|leaves) time\b|^takeoff$/],
  ["arriveTime", /^(arrival|arrive|arr|end|land|landing) time\b|^landing$/],
  ["date", /^(travel |trip |flight |departure )?date|^day$|^when$/],
  ["mode", /^(mode|type|travel mode|transport|transportation|travel type)/],
  ["from", /^(from|origin|source|depart|departure|start|leaving)\b/],
  ["to", /^(to|destination|dest|arrival|arrive|end|going)\b/],
  ["carrier", /^(carrier|airline|company|operator)/],
  ["number", /^(flight|route|train|bus)( number| no| num| route|$)|number$/],
  ["vehicle", /^(aircraft|plane|vehicle|equipment|tail)/],
  ["seat", /^seat/],
  ["cabin", /^(class|cabin|fare)/],
  ["distance", /^(distance|miles|mileage|km|kilometers)/],
  ["duration", /^(duration|time in transit|elapsed|travel time|hours|flight time)/],
  ["purpose", /^(purpose|reason|why|business|category)/],
  ["tripName", /^(trip name|trip|journey|event)/],
  ["notes", /^(notes?|comments?|memo|description)/],
];

const normHeader = (h: string) =>
  h
    .toLowerCase()
    .replace(/[*()#/]/g, " ")
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const kmColumns = new Set<number>();

export function mapHeaders(headers: string[]): Map<number, Field> {
  const map = new Map<number, Field>();
  const used = new Set<Field>();
  headers.forEach((h, i) => {
    const n = normHeader(h ?? "");
    if (!n) return;
    for (const [field, re] of HEADER_PATTERNS) {
      if (!used.has(field) && re.test(n)) {
        map.set(i, field);
        used.add(field);
        if (field === "distance" && /\bkm\b|kilomet/.test(n)) kmColumns.add(i);
        break;
      }
    }
  });
  return map;
}

export function parseMode(v: unknown): Mode {
  const s = String(v ?? "").toLowerCase();
  if (!s.trim()) return "flight";
  if (/fl(y|ight)|plane|air/.test(s)) return "flight";
  if (/bus|coach/.test(s)) return "bus";
  if (/train|rail|metro|subway/.test(s)) return "train";
  if (/boat|ferry|cruise|ship/.test(s)) return "boat";
  if (/car|drive|road|uber|lyft|taxi|rental|auto/.test(s)) return "car";
  return "other";
}

const pad = (n: number) => String(n).padStart(2, "0");

/** Excel serial day -> YYYY-MM-DD. */
function serialToDate(n: number): string {
  const d = new Date(Math.round((n - 25569) * 86400 * 1000));
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

export function parseDate(v: unknown): string | null {
  if (v instanceof Date && !Number.isNaN(v.getTime())) {
    return `${v.getUTCFullYear()}-${pad(v.getUTCMonth() + 1)}-${pad(v.getUTCDate())}`;
  }
  if (typeof v === "number" && v > 20000 && v < 80000) return serialToDate(v);
  const s = String(v ?? "").trim();
  if (!s) return null;
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (m) return `${m[1]}-${pad(+m[2])}-${pad(+m[3])}`;
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/);
  if (m) {
    let a = +m[1];
    let b = +m[2];
    let y = +m[3];
    if (y < 100) y += 2000;
    // Default to US month/day; swap when the first number can only be a day.
    if (a > 12 && b <= 12) [a, b] = [b, a];
    if (a < 1 || a > 12 || b < 1 || b > 31) return null;
    return `${y}-${pad(a)}-${pad(b)}`;
  }
  const t = Date.parse(s);
  if (!Number.isNaN(t)) {
    const d = new Date(t);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }
  return null;
}

/** Returns HH:MM (24h) or undefined. */
export function parseTime(v: unknown): string | undefined {
  if (v instanceof Date && !Number.isNaN(v.getTime())) return `${pad(v.getUTCHours())}:${pad(v.getUTCMinutes())}`;
  if (typeof v === "number" && v >= 0 && v < 1) {
    const mins = Math.round(v * 1440);
    return `${pad(Math.floor(mins / 60) % 24)}:${pad(mins % 60)}`;
  }
  const s = String(v ?? "").trim().toLowerCase();
  if (!s) return undefined;
  const m = s.match(/(\d{1,2})(?::(\d{2}))?\s*(a|p)?\.?m?\.?/);
  if (!m) return undefined;
  let h = +m[1];
  const min = m[2] ? +m[2] : 0;
  if (m[3] === "p" && h < 12) h += 12;
  if (m[3] === "a" && h === 12) h = 0;
  if (h > 23 || min > 59) return undefined;
  if (!m[2] && !m[3]) return undefined;
  return `${pad(h)}:${pad(min)}`;
}

/** Returns minutes. Accepts "2:35", "155", "2h 35m", "2.5h", or an Excel time value. */
export function parseDuration(v: unknown): number | undefined {
  if (v instanceof Date && !Number.isNaN(v.getTime())) {
    // Excel durations come through as dates on 1899-12-30 (+ days for >24h).
    const base = Date.UTC(1899, 11, 30);
    const mins = Math.round((v.getTime() - base) / 60000);
    return mins > 0 ? mins : undefined;
  }
  if (typeof v === "number") return v > 0 && v < 1 ? Math.round(v * 1440) : v > 0 ? Math.round(v) : undefined;
  const s = String(v ?? "").trim().toLowerCase();
  if (!s) return undefined;
  let m = s.match(/^(\d+):(\d{2})/);
  if (m) return +m[1] * 60 + +m[2];
  m = s.match(/^(?:(\d+(?:\.\d+)?)\s*h[a-z]*)?\s*(?:(\d+)\s*m[a-z]*)?$/);
  if (m && (m[1] || m[2])) return Math.round((m[1] ? +m[1] * 60 : 0) + (m[2] ? +m[2] : 0));
  const n = Number(s.replace(/[^0-9.]/g, ""));
  return Number.isFinite(n) && n > 0 ? Math.round(n) : undefined;
}

const toMinutes = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
};

/** Typical door-to-door speeds in mph and fixed overheads, for estimating missing durations. */
const SPEED: Record<Mode, { mph: number; overhead: number; roadFactor: number }> = {
  flight: { mph: 500, overhead: 30, roadFactor: 1 },
  bus: { mph: 50, overhead: 10, roadFactor: 1.25 },
  car: { mph: 60, overhead: 0, roadFactor: 1.25 },
  train: { mph: 65, overhead: 5, roadFactor: 1.15 },
  boat: { mph: 20, overhead: 15, roadFactor: 1.1 },
  other: { mph: 40, overhead: 0, roadFactor: 1.2 },
};

export function estimateDistance(mode: Mode, gcMi: number): number {
  return Math.round(gcMi * SPEED[mode].roadFactor);
}

export function estimateDuration(mode: Mode, distanceMi: number): number {
  const s = SPEED[mode];
  return Math.round(s.overhead + (distanceMi / s.mph) * 60);
}

/** Duration from local depart/arrive times, correcting roughly for time zones using longitude. */
function durationFromTimes(dep: string, arr: string, lonFrom: number, lonTo: number, estimate: number): number | undefined {
  let diff = toMinutes(arr) - toMinutes(dep);
  const tz = Math.round((lonTo - lonFrom) / 15) * 60;
  diff -= tz;
  while (diff <= 0) diff += 1440;
  // Only trust it if it's within a plausible range of the estimate (time zones aren't exact).
  return diff > estimate * 0.5 && diff < estimate * 2 + 120 ? diff : undefined;
}

const cellText = (v: unknown) => (v == null ? "" : String(v).replace(/[\u0000-\u001F\u007F]/g, "").trim());
const clip = (v: unknown, max: number) => {
  const s = cellText(v);
  return s.length > max ? s.slice(0, max) : s;
};
const num = (v: unknown) => {
  if (v == null || v === "") return undefined;
  const n = typeof v === "number" ? v : Number(String(v).replace(/[^0-9.\-]/g, ""));
  return Number.isFinite(n) ? n : undefined;
};

let idCounter = 0;
export const newId = () => `t${Date.now().toString(36)}${(idCounter++).toString(36)}`;

export interface TripInput {
  date: unknown;
  mode?: unknown;
  from: unknown;
  to: unknown;
  departTime?: unknown;
  arriveTime?: unknown;
  carrier?: unknown;
  number?: unknown;
  vehicle?: unknown;
  seat?: unknown;
  cabin?: unknown;
  distance?: unknown;
  distanceKm?: boolean;
  duration?: unknown;
  purpose?: unknown;
  tripName?: unknown;
  notes?: unknown;
  fromLat?: unknown;
  fromLon?: unknown;
  toLat?: unknown;
  toLon?: unknown;
}

/** Build a Trip from loosely typed input. Throws an Error with a readable message on failure. */
export function buildTrip(input: TripInput): Trip {
  const date = parseDate(input.date);
  if (!date) throw new Error(`missing or unreadable date "${cellText(input.date)}"`);
  const mode = parseMode(input.mode);
  const fromRaw = clip(input.from, 180);
  const toRaw = clip(input.to, 180);
  if (!fromRaw && input.fromLat == null) throw new Error("missing origin (From)");
  if (!toRaw && input.toLat == null) throw new Error("missing destination (To)");
  const from = resolvePlace(fromRaw, num(input.fromLat), num(input.fromLon), mode === "flight");
  if (!from) throw new Error(`couldn't find "${fromRaw}" — use an airport code, a city name, or add From Lat/Lon`);
  const to = resolvePlace(toRaw, num(input.toLat), num(input.toLon), mode === "flight");
  if (!to) throw new Error(`couldn't find "${toRaw}" — use an airport code, a city name, or add To Lat/Lon`);

  const gc = haversineMi(from.lat, from.lon, to.lat, to.lon);
  let distanceMi = num(input.distance);
  const distanceGiven = distanceMi != null && distanceMi > 0;
  if (distanceGiven && input.distanceKm) distanceMi = distanceMi! * 0.621371;
  if (!distanceGiven) distanceMi = estimateDistance(mode, gc);

  const departTime = parseTime(input.departTime);
  const arriveTime = parseTime(input.arriveTime);
  const estimate = estimateDuration(mode, distanceMi!);
  let durationMin = parseDuration(input.duration);
  const durationGiven = durationMin != null;
  if (!durationGiven && departTime && arriveTime) {
    durationMin = durationFromTimes(departTime, arriveTime, from.lon, to.lon, estimate);
  }
  durationMin ??= estimate;

  const opt = (v: unknown, max = 120) => clip(v, max) || undefined;
  return {
    id: newId(),
    mode,
    date,
    departTime,
    arriveTime,
    from,
    to,
    fromRaw: fromRaw || from.code,
    toRaw: toRaw || to.code,
    carrier: opt(input.carrier),
    number: opt(input.number),
    vehicle: opt(input.vehicle),
    seat: opt(input.seat),
    cabin: opt(input.cabin),
    purpose: opt(input.purpose),
    tripName: opt(input.tripName),
    notes: opt(input.notes, 500),
    distanceMi: Math.round(distanceMi!),
    distanceGiven,
    durationMin,
    durationGiven,
  };
}

/** Unwrap ExcelJS cell values (rich text, formulas, hyperlinks) into plain values. */
function plain(v: unknown): unknown {
  if (v == null) return v;
  if (typeof v === "object" && !(v instanceof Date)) {
    const o = v as Record<string, unknown>;
    if ("result" in o) return plain(o.result);
    if ("richText" in o && Array.isArray(o.richText)) return (o.richText as { text: string }[]).map((r) => r.text).join("");
    if ("text" in o) return o.text;
    if ("error" in o) return undefined;
  }
  return v;
}

export interface ImportResult {
  trips: Trip[];
  issues: RowIssue[];
  sheetName?: string;
}

/** Turns a grid (first row = headers) into trips. */
export function gridToTrips(grid: unknown[][]): ImportResult {
  const trips: Trip[] = [];
  const issues: RowIssue[] = [];
  if (grid.length > MAX_GRID_ROWS) {
    issues.push({ row: 1, message: `This sheet has too many rows (limit ${MAX_GRID_ROWS - 1}). Split it and import the pieces.` });
    return { trips, issues };
  }
  grid = grid.map((row) => (row ?? []).slice(0, MAX_COLS));
  // Find the header row: the first row in the top 10 that maps date, from and to.
  let headerIdx = -1;
  let map = new Map<number, Field>();
  kmColumns.clear();
  for (let i = 0; i < Math.min(grid.length, 10); i++) {
    const m = mapHeaders((grid[i] ?? []).map((c) => cellText(plain(c))));
    const fields = new Set(m.values());
    if (fields.has("date") && (fields.has("from") || fields.has("fromLat")) && (fields.has("to") || fields.has("toLat"))) {
      headerIdx = i;
      map = m;
      break;
    }
  }
  if (headerIdx < 0) {
    issues.push({
      row: 1,
      message: "Couldn't find header columns for Date, From and To. Download the template to see the expected layout.",
    });
    return { trips, issues };
  }
  for (let r = headerIdx + 1; r < grid.length; r++) {
    const row = grid[r] ?? [];
    const input: Record<string, unknown> = {};
    let any = false;
    for (const [col, field] of map) {
      const v = plain(row[col]);
      if (v != null && v !== "") any = true;
      input[field] = v;
      if (field === "distance" && kmColumns.has(col)) input.distanceKm = true;
    }
    if (!any) continue;
    try {
      trips.push(buildTrip(input as unknown as TripInput));
    } catch (e) {
      issues.push({ row: r + 1, message: (e as Error).message });
    }
  }
  return { trips, issues };
}

/** Minimal RFC 4180 CSV parser. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let q = false;
  const s = text.replace(/^﻿/, "");
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"') {
        if (s[i + 1] === '"') {
          field += '"';
          i++;
        } else q = false;
      } else field += c;
    } else if (c === '"') q = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && s[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

const MAX_IMPORT_BYTES = 12 * 1024 * 1024;
const MAX_GRID_ROWS = 5001;
const MAX_COLS = 64;

export async function importFile(file: File): Promise<ImportResult> {
  if (file.size > MAX_IMPORT_BYTES) throw new Error("That file is too large to import (limit 12 MB).");
  const name = file.name.toLowerCase();
  if (name.endsWith(".csv") || name.endsWith(".txt") || file.type === "text/csv") {
    return gridToTrips(parseCsv(await file.text()));
  }
  if (name.endsWith(".xls")) {
    throw new Error("Old .xls files aren't supported. In Excel, use File → Save As → .xlsx (or CSV) and try again.");
  }
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await file.arrayBuffer());
  // Use the first sheet that looks like trip data (skips an "Instructions" sheet).
  let best: ImportResult | null = null;
  for (const ws of wb.worksheets) {
    const grid: unknown[][] = [];
    ws.eachRow({ includeEmpty: true }, (row, rowNumber) => {
      const vals = row.values as unknown[];
      grid[rowNumber - 1] = vals.slice(1);
    });
    for (let i = 0; i < grid.length; i++) grid[i] ??= [];
    const res = gridToTrips(grid);
    res.sheetName = ws.name;
    if (res.trips.length) return res;
    best ??= res;
  }
  return best ?? { trips: [], issues: [{ row: 1, message: "The workbook has no sheets." }] };
}
