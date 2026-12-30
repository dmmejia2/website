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
  | "gateDepart"
  | "gateArrive"
  | "schedDepart"
  | "schedArrive"
  | "takeoff"
  | "landing"
  | "carrier"
  | "number"
  | "vehicle"
  | "tail"
  | "seat"
  | "cabin"
  | "distance"
  | "trackedMi"
  | "duration"
  | "airborneMin"
  | "taxiOutMin"
  | "taxiInMin"
  | "depDelayMin"
  | "arrDelayMin"
  | "delayCarrierMin"
  | "delayWeatherMin"
  | "delayNasMin"
  | "delaySecurityMin"
  | "delayLateAircraftMin"
  | "altitudeFt"
  | "speedMph"
  | "awardMiles"
  | "loyaltyPoints"
  | "millionMiler"
  | "purpose"
  | "tripName"
  | "notes"
  | "sourceId"
  | "fromLat"
  | "fromLon"
  | "toLat"
  | "toLon";

/**
 * Header patterns, checked in order against the normalized header text.
 * Specific columns come first so "Gate dep." is not read as a generic departure
 * and "Carrier min" is not read as the airline.
 */
const HEADER_PATTERNS: [Field, RegExp][] = [
  ["fromLat", /^(from|origin|source|start|departure) (lat|latitude)$/],
  ["fromLon", /^(from|origin|source|start|departure) (lon|lng|long|longitude)$/],
  ["toLat", /^(to|destination|dest|end|arrival) (lat|latitude)$/],
  ["toLon", /^(to|destination|dest|end|arrival) (lon|lng|long|longitude)$/],
  ["sourceId", /^(id|flight id|leg id|record id)$/],
  ["gateDepart", /^gate dep/],
  ["schedDepart", /^sched(uled)? dep/],
  ["takeoff", /^take ?off$|^wheels off$/],
  ["gateArrive", /^gate arr/],
  ["schedArrive", /^sched(uled)? arr/],
  ["landing", /^landing$|^touch ?down$/],
  ["departTime", /^(departure|depart|dep|start|leave|leaves) time\b/],
  ["arriveTime", /^(arrival|arrive|arr|end) time\b/],
  ["airborneMin", /^airborne\b|^wheels up\b/],
  ["taxiOutMin", /^taxi out\b/],
  ["taxiInMin", /^taxi in\b/],
  ["depDelayMin", /^(dep|departure|depart) delay\b/],
  ["arrDelayMin", /^(arr|arrival|arrive) delay\b/],
  ["delayCarrierMin", /^carrier (delay|min)\b/],
  ["delayWeatherMin", /^weather (delay|min)\b/],
  ["delayNasMin", /^(nas|airspace|atc) (delay|min)\b/],
  ["delaySecurityMin", /^security (delay|min)\b/],
  ["delayLateAircraftMin", /^late aircraft\b/],
  ["trackedMi", /^tracked\b|^actual miles\b/],
  ["altitudeFt", /^(filed )?altitude\b/],
  ["speedMph", /^(filed |cruise )?speed\b/],
  ["awardMiles", /^award miles\b|^redeemable miles\b/],
  ["loyaltyPoints", /^loyalty points\b|^loyalty\b|^lp$/],
  ["millionMiler", /^million miler\b/],
  ["date", /^(travel |trip |flight |departure )?date|^day$|^when$/],
  ["mode", /^(mode|type|travel mode|transport|transportation|travel type)/],
  ["from", /^(from|origin|source|depart|departure|start|leaving)\b/],
  ["to", /^(to|destination|dest|arrival|arrive|end|going)\b/],
  ["carrier", /^(carrier|airline|company|operator)(?! (delay|min|cause))/],
  ["number", /^(flight|route|train|bus)( number| no| num| route|$)|number$/],
  ["tail", /^(tail|registration|reg number|n number)\b/],
  ["vehicle", /^(aircraft|plane|vehicle|equipment)\b/],
  ["seat", /^seat/],
  ["cabin", /^(class|cabin|fare)/],
  ["distance", /^(distance|miles|mileage|km|kilometers|great circle)\b/],
  ["duration", /^(duration|time in transit|elapsed|travel time|hours|flight time|gate to gate|block time)\b/],
  ["purpose", /^(purpose|reason|why|business|category)/],
  ["tripName", /^(trip name|trip|journey|event|attachment)\b/],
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
  kmColumns.clear();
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

/**
 * Whole minutes, including zero and negative (early). Excel time fractions under a day
 * are converted; larger numbers are already minutes.
 */
export function parseMinutes(v: unknown): number | undefined {
  if (v instanceof Date && !Number.isNaN(v.getTime())) {
    const base = Date.UTC(1899, 11, 30);
    return Math.round((v.getTime() - base) / 60000);
  }
  if (typeof v === "number" && Number.isFinite(v)) {
    if (v > 0 && v < 1) return Math.round(v * 1440);
    return Math.round(v);
  }
  const s = String(v ?? "").trim().toLowerCase();
  if (!s) return undefined;
  const hm = s.match(/^(-?)(\d+):(\d{2})$/);
  if (hm) return (hm[1] === "-" ? -1 : 1) * (+hm[2] * 60 + +hm[3]);
  const digits = s.replace(/[^0-9.\-]/g, "");
  if (!/\d/.test(digits)) return undefined;
  const n = Number(digits);
  return Number.isFinite(n) ? Math.round(n) : undefined;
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
  if (typeof v === "number") return Number.isFinite(v) ? v : undefined;
  const digits = String(v).replace(/[^0-9.\-]/g, "");
  if (!/\d/.test(digits)) return undefined;
  const n = Number(digits);
  return Number.isFinite(n) ? n : undefined;
};

let idCounter = 0;
export const newId = () => `t${Date.now().toString(36)}${(idCounter++).toString(36)}`;

/** Gives incoming trips fresh ids when they collide with trips already on the page. */
export function withUniqueIds(existing: Trip[], incoming: Trip[]): Trip[] {
  const taken = new Set(existing.map((t) => t.id));
  return incoming.map((t) => {
    let id = t.id;
    while (taken.has(id)) id = newId();
    taken.add(id);
    return id === t.id ? t : { ...t, id };
  });
}

const MAX_DISTANCE_MI = 100_000;
const MAX_DURATION_MIN = 86_400;

function realDay(date: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const [y, m, d] = date.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export interface TripInput {
  date: unknown;
  mode?: unknown;
  from: unknown;
  to: unknown;
  departTime?: unknown;
  arriveTime?: unknown;
  gateDepart?: unknown;
  gateArrive?: unknown;
  schedDepart?: unknown;
  schedArrive?: unknown;
  takeoff?: unknown;
  landing?: unknown;
  carrier?: unknown;
  number?: unknown;
  vehicle?: unknown;
  tail?: unknown;
  seat?: unknown;
  cabin?: unknown;
  distance?: unknown;
  distanceKm?: boolean;
  trackedMi?: unknown;
  duration?: unknown;
  airborneMin?: unknown;
  taxiOutMin?: unknown;
  taxiInMin?: unknown;
  depDelayMin?: unknown;
  arrDelayMin?: unknown;
  delayCarrierMin?: unknown;
  delayWeatherMin?: unknown;
  delayNasMin?: unknown;
  delaySecurityMin?: unknown;
  delayLateAircraftMin?: unknown;
  altitudeFt?: unknown;
  speedMph?: unknown;
  awardMiles?: unknown;
  loyaltyPoints?: unknown;
  millionMiler?: unknown;
  purpose?: unknown;
  tripName?: unknown;
  notes?: unknown;
  fromLat?: unknown;
  fromLon?: unknown;
  toLat?: unknown;
  toLon?: unknown;
}

/** Two-letter airline codes expanded when a sheet stores the code instead of the name. */
const AIRLINE_NAMES: Record<string, string> = {
  AA: "American Airlines",
  WN: "Southwest",
  DL: "Delta",
  UA: "United",
  AS: "Alaska Airlines",
  B6: "JetBlue",
  NK: "Spirit",
  F9: "Frontier",
  G4: "Allegiant",
  HA: "Hawaiian",
  SY: "Sun Country",
  BA: "British Airways",
  IB: "Iberia",
  LA: "LATAM",
  AR: "Aerolineas Argentinas",
  AM: "Aeromexico",
  AF: "Air France",
  LH: "Lufthansa",
  KL: "KLM",
  EK: "Emirates",
  QR: "Qatar Airways",
  TK: "Turkish Airlines",
  AC: "Air Canada",
  WS: "WestJet",
  Y4: "Volaris",
  AV: "Avianca",
  VY: "Vueling",
};

function tidyCarrier(carrier?: string): string | undefined {
  if (!carrier) return undefined;
  const code = carrier.trim().toUpperCase();
  return AIRLINE_NAMES[code] ?? carrier;
}

/** "WN3121" beside carrier WN becomes "3121". Full names like "American Airlines" are left alone. */
function tidyNumber(carrier: string | undefined, number: string | undefined): string | undefined {
  if (!carrier || !number) return number;
  const code = carrier.replace(/\s+/g, "").toUpperCase();
  if (code.length < 2 || code.length > 3) return number;
  const compact = number.replace(/\s+/g, "").toUpperCase();
  if (!compact.startsWith(code) || compact.length === code.length) return number;
  const at = number.toUpperCase().indexOf(code);
  const rest = number.slice(at + code.length).replace(/^[\s-]+/, "");
  return rest || number;
}

/** Build a Trip from loosely typed input. Throws an Error with a readable message on failure. */
export function buildTrip(input: TripInput): Trip {
  const date = parseDate(input.date);
  if (!date || !realDay(date)) throw new Error(`missing or unreadable date "${cellText(input.date)}"`);
  const mode = parseMode(input.mode);
  const fromRaw = clip(input.from, 180);
  const toRaw = clip(input.to, 180);
  if (!fromRaw && input.fromLat == null) throw new Error("missing origin (From)");
  if (!toRaw && input.toLat == null) throw new Error("missing destination (To)");
  const from = resolvePlace(fromRaw, num(input.fromLat), num(input.fromLon), mode === "flight");
  if (!from) throw new Error(`couldn't find "${fromRaw}" — use an airport code, a city name, or add From Lat/Lon`);
  const to = resolvePlace(toRaw, num(input.toLat), num(input.toLon), mode === "flight");
  if (!to) throw new Error(`couldn't find "${toRaw}" — use an airport code, a city name, or add To Lat/Lon`);

  for (const p of [from, to]) {
    if (Math.abs(p.lat) > 90 || Math.abs(p.lon) > 180) throw new Error(`coordinates for "${p.code}" are out of range`);
  }
  const gc = haversineMi(from.lat, from.lon, to.lat, to.lon);
  let distanceMi = num(input.distance);
  const distanceGiven = distanceMi != null && distanceMi > 0;
  if (distanceGiven && input.distanceKm) distanceMi = distanceMi! * 0.621371;
  if (!distanceGiven) distanceMi = estimateDistance(mode, gc);
  if (distanceMi! > MAX_DISTANCE_MI) throw new Error(`distance ${Math.round(distanceMi!)} mi is too large`);

  const departTime = parseTime(input.gateDepart) ?? parseTime(input.schedDepart) ?? parseTime(input.takeoff) ?? parseTime(input.departTime);
  const arriveTime = parseTime(input.gateArrive) ?? parseTime(input.schedArrive) ?? parseTime(input.landing) ?? parseTime(input.arriveTime);
  const estimate = estimateDuration(mode, distanceMi!);
  let durationMin = parseDuration(input.duration);
  const durationGiven = durationMin != null;
  if (!durationGiven && departTime && arriveTime) {
    durationMin = durationFromTimes(departTime, arriveTime, from.lon, to.lon, estimate);
  }
  durationMin ??= estimate;
  if (durationMin > MAX_DURATION_MIN) throw new Error(`duration of ${durationMin} minutes is too long`);

  const opt = (v: unknown, max = 120) => clip(v, max) || undefined;
  const carrier = tidyCarrier(opt(input.carrier));
  const trip: Trip = {
    id: newId(),
    mode,
    date,
    departTime,
    arriveTime,
    from,
    to,
    fromRaw: fromRaw || from.code,
    toRaw: toRaw || to.code,
    carrier,
    number: tidyNumber(opt(input.carrier), opt(input.number)),
    vehicle: opt(input.vehicle, 80),
    seat: opt(input.seat, 16),
    cabin: opt(input.cabin, 40),
    purpose: opt(input.purpose, 80),
    tripName: opt(input.tripName),
    notes: opt(input.notes, 500),
    distanceMi: Math.round(distanceMi!),
    distanceGiven,
    durationMin,
    durationGiven,
  };
  applyOps(trip, readOps(input as unknown as Record<string, unknown>));
  return trip;
}

const MINUTE_FIELDS = [
  "airborneMin",
  "taxiOutMin",
  "taxiInMin",
  "depDelayMin",
  "arrDelayMin",
  "delayCarrierMin",
  "delayWeatherMin",
  "delayNasMin",
  "delaySecurityMin",
  "delayLateAircraftMin",
] as const;

/** Same bounds the session file accepts, so every imported trip can be saved and restored. */
const MINUTE_RANGE: Record<(typeof MINUTE_FIELDS)[number], [number, number]> = {
  airborneMin: [0, 10_000],
  taxiOutMin: [0, 1_440],
  taxiInMin: [0, 1_440],
  depDelayMin: [-10_080, 10_080],
  arrDelayMin: [-10_080, 10_080],
  delayCarrierMin: [0, 10_080],
  delayWeatherMin: [0, 10_080],
  delayNasMin: [0, 10_080],
  delaySecurityMin: [0, 10_080],
  delayLateAircraftMin: [0, 10_080],
};

interface Ops {
  vehicle?: string;
  tail?: string;
  tripName?: string;
  distanceMi?: number;
  durationMin?: number;
  trackedMi?: number;
  altitudeFt?: number;
  speedMph?: number;
  awardMiles?: number;
  loyaltyPoints?: number;
  millionMiler?: number;
  airborneMin?: number;
  taxiOutMin?: number;
  taxiInMin?: number;
  depDelayMin?: number;
  arrDelayMin?: number;
  delayCarrierMin?: number;
  delayWeatherMin?: number;
  delayNasMin?: number;
  delaySecurityMin?: number;
  delayLateAircraftMin?: number;
}

function positive(v: unknown, max: number): number | undefined {
  const n = num(v);
  if (n == null || n <= 0 || n > max) return undefined;
  return Math.round(n);
}

function readOps(input: Record<string, unknown>): Ops {
  const opt = (v: unknown, max = 120) => clip(v, max) || undefined;
  const ops: Ops = {
    vehicle: opt(input.vehicle, 80),
    tail: opt(input.tail, 16),
    tripName: opt(input.tripName),
    trackedMi: positive(input.trackedMi, 100_000),
    altitudeFt: positive(input.altitudeFt, 100_000),
    speedMph: positive(input.speedMph, 2_000),
    awardMiles: positive(input.awardMiles, 10_000_000),
    loyaltyPoints: positive(input.loyaltyPoints, 10_000_000),
    millionMiler: positive(input.millionMiler, 10_000_000),
  };
  const distance = num(input.distance);
  if (distance != null && distance > 0) {
    const miles = Math.round(input.distanceKm ? distance * 0.621371 : distance);
    if (miles <= MAX_DISTANCE_MI) ops.distanceMi = miles;
  }
  const duration = parseDuration(input.duration);
  if (duration != null && duration <= MAX_DURATION_MIN) ops.durationMin = duration;
  for (const field of MINUTE_FIELDS) {
    const n = parseMinutes(input[field]);
    const [min, max] = MINUTE_RANGE[field];
    if (n != null && n >= min && n <= max) ops[field] = n;
  }
  return ops;
}

/** Fill blanks. An explicit distance or duration replaces an estimate. */
function applyOps(trip: Trip, ops: Ops): void {
  if (ops.vehicle && !trip.vehicle) trip.vehicle = ops.vehicle;
  if (ops.tail && !trip.tail) trip.tail = ops.tail;
  if (ops.tripName && !trip.tripName) trip.tripName = ops.tripName;
  if (ops.distanceMi && !trip.distanceGiven) {
    trip.distanceMi = ops.distanceMi;
    trip.distanceGiven = true;
  }
  if (ops.durationMin && !trip.durationGiven) {
    trip.durationMin = ops.durationMin;
    trip.durationGiven = true;
  }
  const nums = ["trackedMi", "altitudeFt", "speedMph", "awardMiles", "loyaltyPoints", "millionMiler", ...MINUTE_FIELDS] as const;
  for (const key of nums) {
    const value = ops[key];
    if (typeof value === "number" && trip[key] == null) trip[key] = value;
  }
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
  /** Parallel to trips. Used to join aircraft and delay sheets onto the same leg. */
  keys: string[][];
  /** Settings saved by "Save to Excel", as stored. The page validates them before use. */
  settings?: unknown;
}

/** Turns a grid (first row = headers) into trips. */
export function gridToTrips(grid: unknown[][]): ImportResult {
  const trips: Trip[] = [];
  const issues: RowIssue[] = [];
  const keys: string[][] = [];
  if (grid.length > MAX_GRID_ROWS) {
    issues.push({ row: 1, message: `This sheet has too many rows (limit ${MAX_GRID_ROWS - 1}). Split it and import the pieces.` });
    return { trips, issues, keys };
  }
  grid = grid.map((row) => (row ?? []).slice(0, MAX_COLS));
  // Find the header row: the first row in the top 10 that maps date, from and to.
  let headerIdx = -1;
  let map = new Map<number, Field>();
  kmColumns.clear();
  for (let i = 0; i < Math.min(grid.length, 20); i++) {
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
    return { trips, issues, keys };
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
      keys.push(joinKeys(input));
    } catch (e) {
      issues.push({ row: r + 1, message: (e as Error).message });
    }
  }
  return { trips, issues, keys };
}

function joinKeys(input: Record<string, unknown>): string[] {
  const keys: string[] = [];
  const id = clip(input.sourceId, 40).toUpperCase();
  if (id) keys.push(`id:${id}`);
  const date = parseDate(input.date);
  const number = clip(input.number, 40).replace(/\s+/g, "").toUpperCase();
  if (date && number) keys.push(`fn:${date}|${number}`);
  return keys;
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

interface SheetGrid {
  name: string;
  rows: unknown[][];
}

export async function importFile(file: File): Promise<ImportResult> {
  if (file.size > MAX_IMPORT_BYTES) throw new Error("That file is too large to import (limit 12 MB).");
  const name = file.name.toLowerCase();
  if (name.endsWith(".csv") || name.endsWith(".txt") || file.type === "text/csv") {
    return gridToTrips(parseCsv(await file.text()));
  }
  if (name.endsWith(".xls")) {
    throw new Error("Old .xls files aren't supported. In Excel, use File → Save As → .xlsx (or CSV) and try again.");
  }
  const sheets = await readSheets(await file.arrayBuffer());
  return importSheets(sheets);
}

/** First sheet with trips wins. Later sheets fill aircraft, distance, and delay columns matched by id or flight number. */
function importSheets(sheets: SheetGrid[]): ImportResult {
  let primary: ImportResult | null = null;
  let best: ImportResult | null = null;
  const extras: unknown[][][] = [];
  let settings: unknown;
  for (const sheet of sheets) {
    if (sheet.name.trim().toLowerCase() === "settings") {
      settings ??= readSettingsSheet(sheet.rows);
      continue;
    }
    const res = gridToTrips(sheet.rows);
    if (!primary && res.trips.length) {
      primary = res;
      primary.sheetName = sheet.name;
    } else {
      extras.push(sheet.rows);
      best ??= res;
    }
  }
  if (!primary) {
    const none = best ?? { trips: [], issues: [{ row: 1, message: "The workbook has no sheets." }], keys: [] };
    return { ...none, settings };
  }
  mergeSheets(primary.trips, primary.keys, extras);
  return { ...primary, settings };
}

/** The Settings sheet holds one JSON document in its first cell. */
function readSettingsSheet(rows: unknown[][]): unknown {
  for (const row of rows.slice(0, 5)) {
    for (const cell of row ?? []) {
      const text = typeof cell === "string" ? cell.trim() : "";
      if (!text.startsWith("{") || text.length > 100_000) continue;
      try {
        return JSON.parse(text);
      } catch {
        return undefined;
      }
    }
  }
  return undefined;
}

function mergeSheets(trips: Trip[], keys: string[][], grids: unknown[][][]): void {
  const byKey = new Map<string, Trip>();
  trips.forEach((trip, i) => {
    for (const key of keys[i] ?? []) if (!byKey.has(key)) byKey.set(key, trip);
  });
  for (const grid of grids) {
    if (grid.length > MAX_GRID_ROWS) continue;
    const found = findHeader(grid);
    if (!found) continue;
    const fields = new Set(found.map.values());
    if (!fields.has("sourceId") && !(fields.has("date") && fields.has("number"))) continue;
    for (let r = found.idx + 1; r < grid.length; r++) {
      const input: Record<string, unknown> = {};
      let any = false;
      for (const [col, field] of found.map) {
        const v = plain(grid[r]?.[col]);
        if (v != null && v !== "") any = true;
        input[field] = v;
        if (field === "distance" && kmColumns.has(col)) input.distanceKm = true;
      }
      if (!any) continue;
      const trip = joinKeys(input).map((key) => byKey.get(key)).find((item) => item != null);
      if (trip) applyOps(trip, readOps(input));
    }
  }
}

function findHeader(grid: unknown[][]): { idx: number; map: Map<number, Field> } | null {
  const rows = grid.map((row) => (row ?? []).slice(0, MAX_COLS));
  for (let i = 0; i < Math.min(rows.length, 20); i++) {
    const map = mapHeaders((rows[i] ?? []).map((c) => cellText(plain(c))));
    if (map.size >= 3) return { idx: i, map };
  }
  return null;
}

async function readSheets(buf: ArrayBuffer): Promise<SheetGrid[]> {
  try {
    const ExcelJS = (await import("exceljs")).default;
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf);
    return wb.worksheets.map((ws) => {
      const rows: unknown[][] = [];
      ws.eachRow({ includeEmpty: true }, (row, rowNumber) => {
        // One row past the limit is enough for gridToTrips to report an oversized sheet.
        if (rowNumber > MAX_GRID_ROWS + 1) {
          rows[MAX_GRID_ROWS] ??= [];
          return;
        }
        const vals = row.values as unknown[];
        rows[rowNumber - 1] = vals.slice(1, MAX_COLS + 1);
      });
      for (let i = 0; i < rows.length; i++) rows[i] ??= [];
      return { name: ws.name, rows };
    });
  } catch {
    return readSheetsXml(buf);
  }
}

function xmlText(value: string): string {
  return value
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

function tagAttrs(source: string): Record<string, string> {
  const out: Record<string, string> = {};
  const re = /([A-Za-z0-9_.:-]+)="([^"]*)"/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(source))) {
    const raw = match[1];
    const key = raw.includes(":") ? raw.slice(raw.indexOf(":") + 1) : raw;
    out[key] = xmlText(match[2]);
  }
  return out;
}

function colIndex(letters: string): number {
  let n = 0;
  for (const ch of letters.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

function sharedStrings(xml: string): string[] {
  const out: string[] = [];
  const re = /<(?:[A-Za-z0-9]+:)?si\b[^>]*>([\s\S]*?)<\/(?:[A-Za-z0-9]+:)?si>/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(xml))) {
    const texts = [...match[1].matchAll(/<(?:[A-Za-z0-9]+:)?t\b[^>]*>([\s\S]*?)<\/(?:[A-Za-z0-9]+:)?t>/g)].map((m) => xmlText(m[1]));
    out.push(texts.join(""));
  }
  return out;
}

function parseSheetXml(xml: string, shared: string[]): unknown[][] {
  const rows: unknown[][] = [];
  const rowRe = /<(?:[A-Za-z0-9]+:)?row\b([^>]*)>([\s\S]*?)<\/(?:[A-Za-z0-9]+:)?row>/g;
  let rowMatch: RegExpExecArray | null;
  let seq = 0;
  while ((rowMatch = rowRe.exec(xml))) {
    const rAttr = /(?:^|\s)r="(\d+)"/.exec(rowMatch[1]);
    const rIdx = rAttr ? Number(rAttr[1]) - 1 : seq;
    seq = rIdx + 1;
    if (rIdx < 0 || rIdx >= MAX_GRID_ROWS) continue;
    const line: unknown[] = [];
    const cellRe = /<(?:[A-Za-z0-9]+:)?c\b([^>]*)(?:\/>|>([\s\S]*?)<\/(?:[A-Za-z0-9]+:)?c>)/g;
    let cellMatch: RegExpExecArray | null;
    let colSeq = 0;
    while ((cellMatch = cellRe.exec(rowMatch[2]))) {
      const attrs = tagAttrs(cellMatch[1]);
      const ref = /^([A-Za-z]+)/.exec(attrs.r ?? "");
      const col = ref ? colIndex(ref[1]) : colSeq;
      colSeq = col + 1;
      if (col < 0 || col >= MAX_COLS) continue;
      const type = attrs.t ?? "n";
      const inner = cellMatch[2] ?? "";
      let value: unknown;
      if (type === "inlineStr") {
        value = xmlText(inner.match(/<(?:[A-Za-z0-9]+:)?t\b[^>]*>([\s\S]*?)<\/(?:[A-Za-z0-9]+:)?t>/)?.[1] ?? "");
      } else {
        const raw = inner.match(/<(?:[A-Za-z0-9]+:)?v\b[^>]*>([\s\S]*?)<\/(?:[A-Za-z0-9]+:)?v>/)?.[1];
        if (raw == null) continue;
        const text = xmlText(raw);
        if (type === "s") value = shared[Number(text)] ?? "";
        else if (type === "str" || type === "d") value = text;
        else if (type === "b") value = text === "1";
        else {
          const n = Number(text);
          value = Number.isFinite(n) ? n : text;
        }
      }
      if (value !== undefined && value !== "") line[col] = value;
    }
    rows[rIdx] = line;
  }
  for (let i = 0; i < rows.length; i++) rows[i] ??= [];
  return rows;
}

function zipPath(target: string): string {
  const clean = target.split("?")[0].replace(/\\/g, "/");
  if (clean.startsWith("/")) return clean.slice(1);
  if (clean.startsWith("xl/")) return clean;
  return `xl/${clean.replace(/^\.\//, "")}`;
}

/** Reads worksheets ExcelJS cannot open, including prefixed-namespace workbooks and chart sheets. */
async function readSheetsXml(buf: ArrayBuffer): Promise<SheetGrid[]> {
  const JSZip = (await import("jszip")).default;
  const zip = await JSZip.loadAsync(buf);
  const workbook = await zip.file("xl/workbook.xml")?.async("string");
  const rels = await zip.file("xl/_rels/workbook.xml.rels")?.async("string");
  if (!workbook || !rels) throw new Error("That spreadsheet couldn't be read. Save it again as .xlsx, or export a CSV.");
  const shared = sharedStrings((await zip.file("xl/sharedStrings.xml")?.async("string")) ?? "");
  const targets = new Map<string, string>();
  for (const match of rels.matchAll(/<Relationship\b([^>]*)\/?>/g)) {
    const attrs = tagAttrs(match[1]);
    if (attrs.Id && attrs.Target) targets.set(attrs.Id, zipPath(attrs.Target));
  }
  const sheets: SheetGrid[] = [];
  for (const match of workbook.matchAll(/<(?:[A-Za-z0-9]+:)?sheet\b([^>]*)\/?>/g)) {
    const attrs = tagAttrs(match[1]);
    const path = attrs.id ? targets.get(attrs.id) : undefined;
    if (!path || !path.includes("worksheets/")) continue;
    const xml = await zip.file(path)?.async("string");
    if (!xml) continue;
    sheets.push({ name: attrs.name || `Sheet ${sheets.length + 1}`, rows: parseSheetXml(xml, shared) });
  }
  if (!sheets.length) throw new Error("That spreadsheet couldn't be read. Save it again as .xlsx, or export a CSV.");
  return sheets;
}
