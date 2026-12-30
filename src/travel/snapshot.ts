/**
 * A Travel Wrap-Up session file.
 *
 * One JSON document holds three things:
 * - readme: a short plain-text note
 * - spreadsheet: a CSV copy of the trips, for Excel
 * - trips, settings, and stats: what the page restores
 *
 * Restoring uses the saved places and recap numbers. It does not look places
 * up again and it does not run computeStats, until someone edits the trips.
 * Nothing in this file is written to the server or to localStorage.
 */
import type { CameraMode, Length } from "./renderer";
import { MODES, type Mode, type Place, type Trip } from "./types";
import type { Ranked, Units, WrapStats } from "./stats";
import { tripsToCsv } from "./workbook";

export const SNAPSHOT_FORMAT = "travel-wrap-up";
export const SNAPSHOT_VERSION = 1;
export const MAX_SNAPSHOT_BYTES = 8_000_000;
export const MAX_TRIPS = 5000;

const LEGACY_STORAGE_KEYS = ["travel-wrapup-c:trips", "travel-wrapup-c:keep", "travel-wrapup-c:prefs"];

const SIZES: [number, number][] = [
  [1080, 1920],
  [1080, 1350],
  [1080, 1080],
];
const PACES = [0.25, 0.5, 0.75, 1, 1.5, 2];
const LENGTHS: Length[] = ["short", "standard", "long"];
const CAMERAS: CameraMode[] = ["route", "follow", "wide"];
const STYLES = ["fusion", "globe", "journal"] as const;
const VIEWS = ["tickets", "table"] as const;
const SORTS = ["date", "date-desc", "distance", "duration", "mode"] as const;
const PAGES = ["a", "b", "c"] as const;

export type SessionPage = (typeof PAGES)[number];
export type SessionStyle = (typeof STYLES)[number];
export type SessionView = (typeof VIEWS)[number];
export type SessionSort = (typeof SORTS)[number];

/** Filters that produced `stats`. A restore skips recomputation when these still match. */
export interface ScoredRef {
  year: string;
  home: string;
  excludedModes: Mode[];
  tripIds: string[];
}

export interface SnapshotSettings {
  page: SessionPage;
  year: string;
  name: string;
  size: [number, number];
  length: Length;
  pace: number;
  camera: CameraMode;
  modeFilter: Mode | "all";
  style?: SessionStyle;
  view?: SessionView;
  sort?: SessionSort;
  receipt?: string[];
  cards?: string[];
  chapters?: Record<string, boolean> | null;
  sections?: Record<string, boolean>;
  modes?: Partial<Record<Mode, boolean>>;
  home?: string;
  units?: Units;
  tagline?: string;
  showPass?: boolean;
  showHeader?: boolean;
  showLogos?: boolean;
  showPhase?: boolean;
  showContrail?: boolean;
  showLabels?: boolean;
  showPastRoutes?: boolean;
  /** Chapter id → 0.7 (shorter), 1 (usual) or 1.5 (longer). */
  chapterHolds?: Record<string, number>;
}

/** Stats with trip bodies replaced by ids, so the file doesn't store every trip twice. */
interface PackedStats {
  label: string;
  legs: number;
  journeys: number;
  miles: number;
  minutes: number;
  byMode: WrapStats["byMode"];
  places: Ranked<Place>[];
  topAirports: Ranked<Place>[];
  cities: string[];
  countries: Ranked<string>[];
  continents: string[];
  topRoute?: { a: Place; b: Place; count: number };
  longestId?: string;
  shortestFlightId?: string;
  carriers: Ranked<string>[];
  vehicles: Ranked<string>[];
  cabins: Ranked<string>[];
  busiestMonth?: { month: number; legs: number; miles: number };
  months: { legs: number; miles: number }[];
  weekday?: { day: number; legs: number };
  travelDays: number;
  home?: Place;
  homeCountry?: string;
  farthestFromHome?: { place: Place; miles: number };
  extremes: { north: Place; south: Place; east: Place; west: Place } | null;
  equatorCrossings: number;
  international: number;
  redEyes: number;
  earlyBirds: number;
  aroundEarth: number;
  toMoonPct: number;
  co2Kg: number;
  flights: number;
  purposes: Ranked<string>[];
  firstTripId?: string;
  lastTripId?: string;
  persona: { title: string; line: string };
  bigDay?: { date: string; miles: number; legs: number };
}

export interface TravelSnapshot {
  format: typeof SNAPSHOT_FORMAT;
  version: typeof SNAPSHOT_VERSION;
  readme: string;
  exportedAt: string;
  spreadsheet: string;
  settings: SnapshotSettings;
  scored: ScoredRef;
  trips: Trip[];
  stats: PackedStats;
}

export interface ParsedSnapshot {
  trips: Trip[];
  settings: SnapshotSettings;
  scored: ScoredRef;
  stats: WrapStats;
}

export interface FrozenRecap {
  key: string;
  stats: WrapStats;
}

export interface SnapshotDraft {
  settings: SnapshotSettings;
  /** Every trip on the page, including ones outside the scored year. */
  trips: Trip[];
  /** The trips computeStats actually ran on, in that order. */
  scoredTrips: Trip[];
  stats: WrapStats;
  home: string;
  excludedModes: Mode[];
}

function fail(message: string): never {
  throw new Error(message);
}

function isObj(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === "object" && !Array.isArray(v);
}

/** Drop keys JSON.parse would use to pollute Object.prototype. */
function revive(_key: string, value: unknown): unknown {
  if (isObj(value)) {
    for (const key of ["__proto__", "constructor", "prototype"]) {
      if (Object.hasOwn(value, key)) delete value[key];
    }
  }
  return value;
}

function cleanText(v: unknown, max: number, label: string): string {
  if (typeof v !== "string") fail(`${label} is missing.`);
  const s = v.replace(/[\u0000-\u001F\u007F]/g, "").trim();
  if (s.length > max) fail(`${label} is too long.`);
  return s;
}

function optText(v: unknown, max: number, label: string): string | undefined {
  if (v == null || v === "") return undefined;
  return cleanText(v, max, label);
}

function cleanNum(v: unknown, min: number, max: number, label: string): number {
  if (typeof v !== "number" || !Number.isFinite(v) || v < min || v > max) fail(`${label} is not a valid number.`);
  return v;
}

function cleanInt(v: unknown, min: number, max: number, label: string): number {
  const n = cleanNum(v, min, max, label);
  if (!Number.isInteger(n)) fail(`${label} is not a whole number.`);
  return n;
}

function oneOf<T extends string>(v: unknown, allowed: readonly T[], label: string): T {
  if (typeof v !== "string" || !(allowed as readonly string[]).includes(v)) fail(`${label} isn't recognized.`);
  return v as T;
}

function validDate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function cleanPlace(v: unknown, label: string): Place {
  if (!isObj(v)) fail(`${label} is missing.`);
  const lat = cleanNum(v.lat, -90, 90, `${label} latitude`);
  const lon = cleanNum(v.lon, -180, 180, `${label} longitude`);
  const place: Place = {
    code: cleanText(v.code, 180, `${label} code`),
    name: cleanText(v.name, 180, `${label} name`),
    city: cleanText(v.city, 180, `${label} city`),
    country: typeof v.country === "string" ? cleanText(v.country, 80, `${label} country`) : "",
    countryCode: typeof v.countryCode === "string" ? cleanText(v.countryCode, 8, `${label} country code`) : "",
    continent: typeof v.continent === "string" ? cleanText(v.continent, 40, `${label} continent`) : "",
    lat,
    lon,
  };
  const iata = optText(v.iata, 8, `${label} airport code`);
  if (iata) place.iata = iata;
  return place;
}

function cleanTrip(v: unknown, index: number): Trip {
  if (!isObj(v)) fail(`Trip ${index + 1} is missing.`);
  const label = `Trip ${index + 1}`;
  const date = cleanText(v.date, 10, `${label} date`);
  if (!validDate(date)) fail(`${label} has a date that isn't a real day.`);
  const time = (value: unknown, name: string) => {
    const t = optText(value, 5, `${label} ${name}`);
    if (t && !/^([01]\d|2[0-3]):[0-5]\d$/.test(t)) fail(`${label} has a ${name} that isn't HH:MM.`);
    return t;
  };
  const id = cleanText(v.id, 64, `${label} id`);
  if (!/^[A-Za-z0-9_-]+$/.test(id)) fail(`${label} has an id this page can't use.`);
  const trip: Trip = {
    id,
    mode: oneOf(v.mode, MODES, `${label} mode`),
    date,
    from: cleanPlace(v.from, `${label} origin`),
    to: cleanPlace(v.to, `${label} destination`),
    fromRaw: cleanText(v.fromRaw, 180, `${label} origin text`),
    toRaw: cleanText(v.toRaw, 180, `${label} destination text`),
    distanceMi: cleanNum(v.distanceMi, 0, 100_000, `${label} distance`),
    distanceGiven: v.distanceGiven === true,
    durationMin: cleanNum(v.durationMin, 0, 86_400, `${label} duration`),
    durationGiven: v.durationGiven === true,
  };
  trip.departTime = time(v.departTime, "departure");
  trip.arriveTime = time(v.arriveTime, "arrival");
  trip.carrier = optText(v.carrier, 120, `${label} carrier`);
  trip.number = optText(v.number, 120, `${label} number`);
  trip.vehicle = optText(v.vehicle, 80, `${label} vehicle`);
  trip.tail = optText(v.tail, 16, `${label} tail`);
  trip.seat = optText(v.seat, 16, `${label} seat`);
  trip.cabin = optText(v.cabin, 40, `${label} cabin`);
  trip.purpose = optText(v.purpose, 80, `${label} purpose`);
  trip.tripName = optText(v.tripName, 120, `${label} trip name`);
  trip.notes = optText(v.notes, 500, `${label} notes`);
  const whole = (key: keyof Trip, min: number, max: number, name: string) => {
    const n = v[key];
    if (n == null || n === "") return;
    trip[key] = cleanInt(n, min, max, `${label} ${name}`) as never;
  };
  whole("airborneMin", 0, 10_000, "airborne minutes");
  whole("taxiOutMin", 0, 1_440, "taxi-out minutes");
  whole("taxiInMin", 0, 1_440, "taxi-in minutes");
  whole("depDelayMin", -10_080, 10_080, "departure delay");
  whole("arrDelayMin", -10_080, 10_080, "arrival delay");
  whole("trackedMi", 0, 100_000, "tracked miles");
  whole("altitudeFt", 0, 100_000, "altitude");
  whole("speedMph", 0, 2_000, "speed");
  whole("awardMiles", 0, 10_000_000, "award miles");
  whole("loyaltyPoints", 0, 10_000_000, "loyalty points");
  whole("millionMiler", 0, 10_000_000, "million miler miles");
  whole("delayCarrierMin", 0, 10_080, "carrier delay");
  whole("delayWeatherMin", 0, 10_080, "weather delay");
  whole("delayNasMin", 0, 10_080, "airspace delay");
  whole("delaySecurityMin", 0, 10_080, "security delay");
  whole("delayLateAircraftMin", 0, 10_080, "late aircraft delay");
  return trip;
}

function cleanRankedPlaces(v: unknown, label: string): Ranked<Place>[] {
  if (!Array.isArray(v) || v.length > MAX_TRIPS * 2) fail(`${label} is unreadable.`);
  return v.map((row, i) => {
    if (!isObj(row)) fail(`${label} ${i + 1} is unreadable.`);
    return { item: cleanPlace(row.item, `${label} ${i + 1}`), count: cleanInt(row.count, 0, 1_000_000, `${label} count`) };
  });
}

function cleanRankedStrings(v: unknown, label: string): Ranked<string>[] {
  if (!Array.isArray(v) || v.length > MAX_TRIPS) fail(`${label} is unreadable.`);
  return v.map((row, i) => {
    if (!isObj(row)) fail(`${label} ${i + 1} is unreadable.`);
    return { item: cleanText(row.item, 160, `${label} ${i + 1}`), count: cleanInt(row.count, 0, 1_000_000, `${label} count`) };
  });
}

function cleanByMode(v: unknown): WrapStats["byMode"] {
  if (!isObj(v)) fail("The saved travel mix is unreadable.");
  const out = {} as WrapStats["byMode"];
  for (const mode of MODES) {
    const row = v[mode];
    if (!isObj(row)) fail("The saved travel mix is missing a mode.");
    out[mode] = {
      legs: cleanInt(row.legs, 0, MAX_TRIPS, "legs"),
      miles: cleanNum(row.miles, 0, 1_000_000_000, "miles"),
      minutes: cleanNum(row.minutes, 0, 1_000_000_000, "minutes"),
    };
  }
  return out;
}

function idRef(v: unknown, label: string, ids: Set<string>): string | undefined {
  if (v == null || v === "") return undefined;
  const id = cleanText(v, 64, label);
  if (!ids.has(id)) fail(`${label} doesn't match a trip in this file.`);
  return id;
}

function cleanPacked(v: unknown, ids: Set<string>): PackedStats {
  if (!isObj(v)) fail("The saved recap is missing.");
  const monthsRaw = v.months;
  if (!Array.isArray(monthsRaw) || monthsRaw.length !== 12) fail("The saved months are unreadable.");
  const months = monthsRaw.map((row, i) => {
    if (!isObj(row)) fail("The saved months are unreadable.");
    return {
      legs: cleanInt(row.legs, 0, MAX_TRIPS, `month ${i + 1} legs`),
      miles: cleanNum(row.miles, 0, 1_000_000_000, `month ${i + 1} miles`),
    };
  });
  let busiest: PackedStats["busiestMonth"];
  if (v.busiestMonth != null) {
    if (!isObj(v.busiestMonth)) fail("The saved busiest month is unreadable.");
    busiest = {
      month: cleanInt(v.busiestMonth.month, 0, 11, "busiest month"),
      legs: cleanInt(v.busiestMonth.legs, 0, MAX_TRIPS, "busiest month legs"),
      miles: cleanNum(v.busiestMonth.miles, 0, 1_000_000_000, "busiest month miles"),
    };
  }
  let weekday: PackedStats["weekday"];
  if (v.weekday != null) {
    if (!isObj(v.weekday)) fail("The saved weekday is unreadable.");
    weekday = { day: cleanInt(v.weekday.day, 0, 6, "weekday"), legs: cleanInt(v.weekday.legs, 0, MAX_TRIPS, "weekday legs") };
  }
  let bigDay: PackedStats["bigDay"];
  if (v.bigDay != null) {
    if (!isObj(v.bigDay)) fail("The saved big day is unreadable.");
    const date = cleanText(v.bigDay.date, 10, "big day");
    if (!validDate(date)) fail("The saved big day isn't a real date.");
    bigDay = { date, miles: cleanNum(v.bigDay.miles, 0, 1_000_000_000, "big day miles"), legs: cleanInt(v.bigDay.legs, 0, MAX_TRIPS, "big day legs") };
  }
  if (!isObj(v.persona)) fail("The saved travel personality is missing.");
  let extremes: PackedStats["extremes"] = null;
  if (v.extremes != null) {
    if (!isObj(v.extremes)) fail("The saved compass points are unreadable.");
    extremes = {
      north: cleanPlace(v.extremes.north, "northernmost"),
      south: cleanPlace(v.extremes.south, "southernmost"),
      east: cleanPlace(v.extremes.east, "easternmost"),
      west: cleanPlace(v.extremes.west, "westernmost"),
    };
  }
  let topRoute: PackedStats["topRoute"];
  if (v.topRoute != null) {
    if (!isObj(v.topRoute)) fail("The saved top route is unreadable.");
    topRoute = {
      a: cleanPlace(v.topRoute.a, "top route origin"),
      b: cleanPlace(v.topRoute.b, "top route destination"),
      count: cleanInt(v.topRoute.count, 0, MAX_TRIPS, "top route count"),
    };
  }
  let farthest: PackedStats["farthestFromHome"];
  if (v.farthestFromHome != null) {
    if (!isObj(v.farthestFromHome)) fail("The saved farthest place is unreadable.");
    farthest = { place: cleanPlace(v.farthestFromHome.place, "farthest place"), miles: cleanNum(v.farthestFromHome.miles, 0, 20_000, "farthest miles") };
  }
  const cities = v.cities;
  if (!Array.isArray(cities) || cities.length > MAX_TRIPS * 2) fail("The saved cities are unreadable.");
  const continents = v.continents;
  if (!Array.isArray(continents) || continents.length > 20) fail("The saved continents are unreadable.");
  return {
    label: cleanText(v.label, 40, "Recap label"),
    legs: cleanInt(v.legs, 0, MAX_TRIPS, "legs"),
    journeys: cleanInt(v.journeys, 0, MAX_TRIPS, "journeys"),
    miles: cleanNum(v.miles, 0, 1_000_000_000, "miles"),
    minutes: cleanNum(v.minutes, 0, 1_000_000_000, "minutes"),
    byMode: cleanByMode(v.byMode),
    places: cleanRankedPlaces(v.places, "place"),
    topAirports: cleanRankedPlaces(v.topAirports, "airport"),
    cities: cities.map((c, i) => cleanText(c, 180, `city ${i + 1}`)),
    countries: cleanRankedStrings(v.countries, "country"),
    continents: continents.map((c, i) => cleanText(c, 40, `continent ${i + 1}`)),
    topRoute,
    longestId: idRef(v.longestId, "Longest trip", ids),
    shortestFlightId: idRef(v.shortestFlightId, "Shortest flight", ids),
    carriers: cleanRankedStrings(v.carriers, "carrier"),
    vehicles: cleanRankedStrings(v.vehicles, "vehicle"),
    cabins: cleanRankedStrings(v.cabins, "cabin"),
    busiestMonth: busiest,
    months,
    weekday,
    travelDays: cleanInt(v.travelDays, 0, MAX_TRIPS, "travel days"),
    home: v.home == null ? undefined : cleanPlace(v.home, "home"),
    homeCountry: optText(v.homeCountry, 80, "home country"),
    farthestFromHome: farthest,
    extremes,
    equatorCrossings: cleanInt(v.equatorCrossings, 0, MAX_TRIPS, "equator crossings"),
    international: cleanInt(v.international, 0, MAX_TRIPS, "international legs"),
    redEyes: cleanInt(v.redEyes, 0, MAX_TRIPS, "red-eyes"),
    earlyBirds: cleanInt(v.earlyBirds, 0, MAX_TRIPS, "early departures"),
    aroundEarth: cleanNum(v.aroundEarth, 0, 100_000, "around the earth"),
    toMoonPct: cleanNum(v.toMoonPct, 0, 1_000_000, "moon distance"),
    co2Kg: cleanNum(v.co2Kg, 0, 1_000_000_000, "CO₂"),
    flights: cleanInt(v.flights, 0, MAX_TRIPS, "flights"),
    purposes: cleanRankedStrings(v.purposes, "purpose"),
    firstTripId: idRef(v.firstTripId, "First trip", ids),
    lastTripId: idRef(v.lastTripId, "Last trip", ids),
    persona: { title: cleanText(v.persona.title, 80, "personality"), line: cleanText(v.persona.line, 260, "personality line") },
    bigDay,
  };
}

function cleanIdList(v: unknown, ids: Set<string>): string[] {
  if (!Array.isArray(v) || v.length > MAX_TRIPS) fail("The saved recap doesn't list its trips.");
  const out: string[] = [];
  const seen = new Set<string>();
  for (const id of v) {
    if (typeof id !== "string" || !ids.has(id) || seen.has(id)) fail("The saved recap points at a trip that isn't in the file.");
    seen.add(id);
    out.push(id);
  }
  if (!out.length) fail("The saved recap doesn't list its trips.");
  return out;
}

function cleanSettings(v: unknown): SnapshotSettings {
  if (!isObj(v)) fail("The saved settings are missing.");
  const year = typeof v.year === "string" ? v.year : "";
  if (year !== "" && year !== "all" && !/^\d{4}$/.test(year)) fail("The saved year isn't valid.");
  const sizeRaw = v.size;
  if (!Array.isArray(sizeRaw) || sizeRaw.length !== 2) fail("The saved video size isn't valid.");
  const size: [number, number] = [cleanInt(sizeRaw[0], 100, 4096, "width"), cleanInt(sizeRaw[1], 100, 4096, "height")];
  if (!SIZES.some(([w, h]) => w === size[0] && h === size[1])) fail("The saved video size isn't one this page offers.");
  const pace = cleanNum(v.pace, 0.25, 2, "plane speed");
  if (!PACES.includes(pace)) fail("The saved plane speed isn't one this page offers.");
  const settings: SnapshotSettings = {
    page: oneOf(v.page, PAGES, "Page"),
    year,
    name: cleanText(typeof v.name === "string" ? v.name : "Daniel", 24, "Name"),
    size,
    length: oneOf(v.length, LENGTHS, "Length"),
    pace,
    camera: oneOf(v.camera, CAMERAS, "Camera"),
    modeFilter: v.modeFilter == null || v.modeFilter === "all" ? "all" : oneOf(v.modeFilter, MODES, "Mode filter"),
  };
  if (v.style != null) settings.style = oneOf(v.style, STYLES, "Video style");
  if (v.view != null) settings.view = oneOf(v.view, VIEWS, "Trip view");
  if (v.sort != null) settings.sort = oneOf(v.sort, SORTS, "Sort");
  if (v.units != null) settings.units = oneOf(v.units, ["mi", "km"] as const, "Units");
  if (typeof v.tagline === "string") settings.tagline = cleanText(v.tagline, 80, "Tagline");
  if (typeof v.showPass === "boolean") settings.showPass = v.showPass;
  if (typeof v.showHeader === "boolean") settings.showHeader = v.showHeader;
  if (typeof v.showLogos === "boolean") settings.showLogos = v.showLogos;
  if (typeof v.showPhase === "boolean") settings.showPhase = v.showPhase;
  if (typeof v.showContrail === "boolean") settings.showContrail = v.showContrail;
  if (typeof v.showLabels === "boolean") settings.showLabels = v.showLabels;
  if (typeof v.showPastRoutes === "boolean") settings.showPastRoutes = v.showPastRoutes;
  if (typeof v.home === "string") settings.home = cleanText(v.home, 180, "Home");
  settings.receipt = idNames(v.receipt, "receipt");
  settings.cards = idNames(v.cards, "cards");
  settings.chapters = chapterMap(v.chapters);
  settings.sections = flagMap(v.sections, "sections");
  settings.modes = modeMap(v.modes);
  settings.chapterHolds = holdMap(v.chapterHolds);
  return settings;
}

function holdMap(v: unknown): Record<string, number> | undefined {
  if (v == null) return undefined;
  if (!isObj(v)) fail("The saved chapter lengths are unreadable.");
  const out: Record<string, number> = {};
  const keys = Object.keys(v);
  if (keys.length > 40) fail("The saved chapter lengths are unreadable.");
  for (const key of keys) {
    if (!/^[a-z0-9_]+$/.test(key)) continue;
    if (v[key] === 0.7 || v[key] === 1 || v[key] === 1.5) out[key] = v[key] as number;
  }
  return out;
}

function idNames(v: unknown, label: string): string[] | undefined {
  if (v == null) return undefined;
  if (!Array.isArray(v) || v.length > 200) fail(`The saved ${label} list is unreadable.`);
  const out: string[] = [];
  for (const id of v) {
    const name = cleanText(id, 40, label);
    if (!/^[a-z0-9_]+$/.test(name) || out.includes(name)) continue;
    out.push(name);
  }
  return out;
}

function chapterMap(v: unknown): Record<string, boolean> | null | undefined {
  if (v == null) return v === null ? null : undefined;
  if (!isObj(v)) fail("The saved chapters are unreadable.");
  const out: Record<string, boolean> = {};
  const keys = Object.keys(v);
  if (keys.length > 40) fail("The saved chapters are unreadable.");
  for (const key of keys) {
    if (!/^[a-z0-9_]+$/.test(key)) continue;
    if (typeof v[key] === "boolean") out[key] = v[key] as boolean;
  }
  return out;
}

function flagMap(v: unknown, label: string): Record<string, boolean> | undefined {
  if (v == null) return undefined;
  if (!isObj(v)) fail(`The saved ${label} are unreadable.`);
  const out: Record<string, boolean> = {};
  const keys = Object.keys(v);
  if (keys.length > 40) fail(`The saved ${label} are unreadable.`);
  for (const key of keys) {
    if (!/^[a-z0-9_]+$/.test(key)) continue;
    if (typeof v[key] === "boolean") out[key] = v[key] as boolean;
  }
  return out;
}

function modeMap(v: unknown): Partial<Record<Mode, boolean>> | undefined {
  if (v == null) return undefined;
  if (!isObj(v)) fail("The saved modes are unreadable.");
  const out: Partial<Record<Mode, boolean>> = {};
  for (const mode of MODES) {
    if (typeof v[mode] === "boolean") out[mode] = v[mode] as boolean;
  }
  return out;
}

function cleanScored(v: unknown, ids: Set<string>): ScoredRef {
  if (!isObj(v)) fail("The saved recap doesn't say which trips it used.");
  const year = typeof v.year === "string" ? v.year : "";
  if (year !== "" && year !== "all" && !/^\d{4}$/.test(year)) fail("The saved recap year isn't valid.");
  let excluded: Mode[] = [];
  if (v.excludedModes != null) {
    if (!Array.isArray(v.excludedModes) || v.excludedModes.length > MODES.length) fail("The saved modes are unreadable.");
    excluded = v.excludedModes.map((m) => oneOf(m, MODES, "Excluded mode"));
  }
  return {
    year,
    home: typeof v.home === "string" ? cleanText(v.home, 180, "Home") : "",
    excludedModes: excluded,
    tripIds: cleanIdList(v.tripIds, ids),
  };
}

function rehydrate(packed: PackedStats, scored: ScoredRef, byId: Map<string, Trip>): WrapStats {
  const trip = (id?: string) => (id ? byId.get(id) : undefined);
  return {
    label: packed.label,
    trips: scored.tripIds.map((id) => byId.get(id)!),
    legs: packed.legs,
    journeys: packed.journeys,
    miles: packed.miles,
    minutes: packed.minutes,
    byMode: packed.byMode,
    places: packed.places,
    topAirports: packed.topAirports,
    cities: packed.cities,
    countries: packed.countries,
    continents: packed.continents,
    topRoute: packed.topRoute,
    longest: trip(packed.longestId),
    shortestFlight: trip(packed.shortestFlightId),
    carriers: packed.carriers,
    vehicles: packed.vehicles,
    cabins: packed.cabins,
    busiestMonth: packed.busiestMonth,
    months: packed.months,
    weekday: packed.weekday,
    travelDays: packed.travelDays,
    home: packed.home,
    homeCountry: packed.homeCountry,
    farthestFromHome: packed.farthestFromHome,
    extremes: packed.extremes,
    equatorCrossings: packed.equatorCrossings,
    international: packed.international,
    redEyes: packed.redEyes,
    earlyBirds: packed.earlyBirds,
    aroundEarth: packed.aroundEarth,
    toMoonPct: packed.toMoonPct,
    co2Kg: packed.co2Kg,
    flights: packed.flights,
    purposes: packed.purposes,
    firstTrip: trip(packed.firstTripId),
    lastTrip: trip(packed.lastTripId),
    persona: packed.persona,
    bigDay: packed.bigDay,
  };
}

export function scoredKey(scored: ScoredRef): string {
  return JSON.stringify([scored.year, scored.home, scored.excludedModes, scored.tripIds]);
}

export function matchesFrozen(frozen: FrozenRecap | null, scored: ScoredRef): frozen is FrozenRecap {
  return !!frozen && frozen.key === scoredKey(scored);
}

function packStats(stats: WrapStats): PackedStats {
  return {
    label: stats.label,
    legs: stats.legs,
    journeys: stats.journeys,
    miles: stats.miles,
    minutes: stats.minutes,
    byMode: stats.byMode,
    places: stats.places,
    topAirports: stats.topAirports,
    cities: stats.cities,
    countries: stats.countries,
    continents: stats.continents,
    topRoute: stats.topRoute,
    longestId: stats.longest?.id,
    shortestFlightId: stats.shortestFlight?.id,
    carriers: stats.carriers,
    vehicles: stats.vehicles,
    cabins: stats.cabins,
    busiestMonth: stats.busiestMonth,
    months: stats.months,
    weekday: stats.weekday,
    travelDays: stats.travelDays,
    home: stats.home,
    homeCountry: stats.homeCountry,
    farthestFromHome: stats.farthestFromHome,
    extremes: stats.extremes,
    equatorCrossings: stats.equatorCrossings,
    international: stats.international,
    redEyes: stats.redEyes,
    earlyBirds: stats.earlyBirds,
    aroundEarth: stats.aroundEarth,
    toMoonPct: stats.toMoonPct,
    co2Kg: stats.co2Kg,
    flights: stats.flights,
    purposes: stats.purposes,
    firstTripId: stats.firstTrip?.id,
    lastTripId: stats.lastTrip?.id,
    persona: stats.persona,
    bigDay: stats.bigDay,
  };
}

function readmeFor(stats: WrapStats, count: number, when: string): string {
  return [
    "Travel Wrap-Up session",
    "This file stays on your computer. The website does not keep a copy.",
    "Drop it onto a Travel Wrap-Up page to restore these trips, settings, and recap numbers without resolving places or recalculating.",
    "",
    `${count} trips · ${stats.label} · ${Math.round(stats.miles).toLocaleString("en-US")} mi · ${stats.countries.length} countries · ${stats.persona.title}`,
    `Exported ${when}`,
    "",
    "trips, settings, and stats are what the page restores.",
    "spreadsheet is a CSV copy of the same trips, if you want them in Excel.",
  ].join("\n");
}

export function buildSnapshot(draft: SnapshotDraft): TravelSnapshot {
  const when = new Date().toISOString();
  const scored: ScoredRef = {
    year: draft.settings.year,
    home: draft.home,
    excludedModes: draft.excludedModes,
    tripIds: draft.scoredTrips.map((t) => t.id),
  };
  return {
    format: SNAPSHOT_FORMAT,
    version: SNAPSHOT_VERSION,
    readme: readmeFor(draft.stats, draft.trips.length, when),
    exportedAt: when,
    spreadsheet: tripsToCsv(draft.trips),
    settings: draft.settings,
    scored,
    trips: draft.trips,
    stats: packStats(draft.stats),
  };
}

/** Validates settings read back from a saved workbook, or returns null when they can't be used. */
export function parseSettings(v: unknown): SnapshotSettings | null {
  try {
    return v == null ? null : cleanSettings(v);
  } catch {
    return null;
  }
}

export function parseSnapshot(text: string): ParsedSnapshot {
  if (text.length > MAX_SNAPSHOT_BYTES) fail("That session file is too large (limit 8 MB).");
  let raw: unknown;
  try {
    raw = JSON.parse(text, revive);
  } catch {
    fail("That file isn't a Travel Wrap-Up session.");
  }
  if (!isObj(raw) || raw.format !== SNAPSHOT_FORMAT) fail("That file isn't a Travel Wrap-Up session.");
  if (raw.version !== SNAPSHOT_VERSION) fail("This session file is from a different version of Travel Wrap-Up.");
  if (!Array.isArray(raw.trips) || raw.trips.length > MAX_TRIPS) fail("This session file doesn't contain a usable trip list.");
  if (!raw.trips.length) fail("This session file has no trips.");
  const trips = raw.trips.map((row, i) => cleanTrip(row, i));
  const ids = new Set<string>();
  for (const trip of trips) {
    if (ids.has(trip.id)) fail("This session file repeats a trip id.");
    ids.add(trip.id);
  }
  trips.sort((a, b) => (a.date + (a.departTime ?? "")).localeCompare(b.date + (b.departTime ?? "")));
  const settings = cleanSettings(raw.settings);
  const scored = cleanScored(raw.scored, ids);
  const packed = cleanPacked(raw.stats, ids);
  const byId = new Map(trips.map((t) => [t.id, t]));
  return { trips, settings, scored, stats: rehydrate(packed, scored, byId) };
}

/** Returns a session, or null when the file is a spreadsheet instead. */
export async function readSnapshotFile(file: File): Promise<ParsedSnapshot | null> {
  const name = file.name.toLowerCase();
  const jsonish = name.endsWith(".json") || file.type === "application/json";
  const textish = jsonish || name.endsWith(".txt") || file.type === "text/plain";
  if (!textish) return null;
  if (file.size > MAX_SNAPSHOT_BYTES) {
    if (jsonish) fail("That session file is too large (limit 8 MB).");
    return null;
  }
  const text = (await file.text()).replace(/^\uFEFF/, "");
  const trimmed = text.trimStart();
  if (!trimmed.startsWith("{")) {
    if (jsonish) fail("That file isn't a Travel Wrap-Up session.");
    return null;
  }
  if (!jsonish && !trimmed.includes(`"${SNAPSHOT_FORMAT}"`)) return null;
  return parseSnapshot(trimmed);
}

export function sessionFilename(when = new Date()): string {
  const date = when.toISOString().slice(0, 10);
  const hh = String(when.getHours()).padStart(2, "0");
  const mm = String(when.getMinutes()).padStart(2, "0");
  return `travel-wrap-up-session-${date}-${hh}${mm}.json`;
}

export function downloadSnapshot(snapshot: TravelSnapshot): void {
  const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = sessionFilename();
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/** Deletes trip data older versions of this page left in the browser. Returns true if any was there. */
export function discardStoredTravel(): boolean {
  try {
    const found = LEGACY_STORAGE_KEYS.some((key) => localStorage.getItem(key) != null);
    for (const key of LEGACY_STORAGE_KEYS) localStorage.removeItem(key);
    return found;
  } catch {
    return false;
  }
}
