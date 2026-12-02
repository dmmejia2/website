import { EARTH_CIRCUMFERENCE_MI, MOON_DISTANCE_MI, haversineMi } from "./geo";
import { CONTINENT_NAME } from "./places";
import { MODES, type Mode, type Place, type Trip } from "./types";

export interface Ranked<T> {
  item: T;
  count: number;
}

export interface WrapStats {
  label: string;
  trips: Trip[];
  legs: number;
  journeys: number;
  miles: number;
  minutes: number;
  byMode: Record<Mode, { legs: number; miles: number; minutes: number }>;
  places: Ranked<Place>[];
  topAirports: Ranked<Place>[];
  cities: string[];
  countries: Ranked<string>[];
  continents: string[];
  topRoute?: { a: Place; b: Place; count: number };
  longest?: Trip;
  shortestFlight?: Trip;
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
  firstTrip?: Trip;
  lastTrip?: Trip;
  persona: { title: string; line: string };
  /** Leg with the most "hours in a day" vibe: biggest single day of miles. */
  bigDay?: { date: string; miles: number; legs: number };
}

export const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** Rough per-passenger CO₂ in kg per mile. Single-occupant for car. */
const CO2_PER_MI: Record<Mode, number> = { flight: 0.2, bus: 0.05, car: 0.35, train: 0.06, boat: 0.18, other: 0.2 };

const placeKey = (p: Place) => `${p.code}|${p.lat.toFixed(2)}|${p.lon.toFixed(2)}`;

function rank<T>(items: T[], key: (t: T) => string): Ranked<T>[] {
  const m = new Map<string, Ranked<T>>();
  for (const it of items) {
    const k = key(it);
    if (!k) continue;
    const cur = m.get(k);
    if (cur) cur.count++;
    else m.set(k, { item: it, count: 1 });
  }
  return [...m.values()].sort((a, b) => b.count - a.count);
}

const minutesOf = (t?: string) => (t ? +t.slice(0, 2) * 60 + +t.slice(3, 5) : undefined);

function persona(s: Omit<WrapStats, "persona">): { title: string; line: string } {
  const ground = s.byMode.bus.legs + s.byMode.car.legs + s.byMode.train.legs + s.byMode.boat.legs;
  if (s.continents.length >= 3) return { title: "The Globetrotter", line: `${s.continents.length} continents. The map is your playground.` };
  if (s.flights >= 40) return { title: "The Sky Commuter", line: "Gate agents know you by name." };
  if (s.byMode.train.legs >= 3) return { title: "The Rail Romantic", line: "Window seat, countryside rolling by." };
  if (ground > s.flights) return { title: "The Road Warrior", line: "Highways, bus depots and playlists." };
  if (s.countries.length >= 3) return { title: "The Border Hopper", line: `Passport stamped in ${s.countries.length} countries.` };
  if (s.redEyes >= 2) return { title: "The Night Owl", line: "Red-eyes don't scare you." };
  if (s.topAirports[0] && s.topAirports[0].count >= 8) return { title: "The Hub Loyalist", line: `${s.topAirports[0].item.code} is practically a second home.` };
  return { title: "The Explorer", line: "Every trip a new story." };
}

export interface StatsOptions {
  /** Place code (e.g. "ELP") to treat as home instead of guessing it. */
  home?: string;
}

export function computeStats(trips: Trip[], label: string, opts: StatsOptions = {}): WrapStats {
  const sorted = [...trips].sort((a, b) => (a.date + (a.departTime ?? "")).localeCompare(b.date + (b.departTime ?? "")));
  const byMode = Object.fromEntries(MODES.map((m) => [m, { legs: 0, miles: 0, minutes: 0 }])) as WrapStats["byMode"];
  let miles = 0;
  let minutes = 0;
  let co2 = 0;
  const months = Array.from({ length: 12 }, () => ({ legs: 0, miles: 0 }));
  const weekdays = Array(7).fill(0) as number[];
  const days = new Map<string, { miles: number; legs: number }>();
  let redEyes = 0;
  let earlyBirds = 0;
  let equatorCrossings = 0;

  for (const t of sorted) {
    miles += t.distanceMi;
    minutes += t.durationMin;
    co2 += t.distanceMi * CO2_PER_MI[t.mode];
    const bm = byMode[t.mode];
    bm.legs++;
    bm.miles += t.distanceMi;
    bm.minutes += t.durationMin;
    const [y, mo, d] = t.date.split("-").map(Number);
    months[mo - 1].legs++;
    months[mo - 1].miles += t.distanceMi;
    weekdays[new Date(Date.UTC(y, mo - 1, d)).getUTCDay()]++;
    const day = days.get(t.date) ?? { miles: 0, legs: 0 };
    day.miles += t.distanceMi;
    day.legs++;
    days.set(t.date, day);
    const dep = minutesOf(t.departTime);
    if (dep != null) {
      if (t.mode === "flight" && (dep >= 21 * 60 || dep < 2 * 60 || (dep >= 17 * 60 && t.durationMin >= 360 && (minutesOf(t.arriveTime) ?? 0) < 12 * 60))) redEyes++;
      if (dep < 7 * 60) earlyBirds++;
    }
    if (Math.sign(t.from.lat) !== Math.sign(t.to.lat)) equatorCrossings++;
  }

  // Journeys: legs grouped by trip name, otherwise by consecutive days.
  const journeyKeys = new Set<string>();
  let lastDate = "";
  let auto = 0;
  for (const t of sorted) {
    if (t.tripName) journeyKeys.add(`n:${t.tripName}`);
    else {
      if (!lastDate || (Date.parse(t.date) - Date.parse(lastDate)) / 86400000 > 1) auto++;
      journeyKeys.add(`a:${auto}`);
    }
    lastDate = t.date;
  }

  const allPlaces = sorted.flatMap((t) => [t.from, t.to]);
  const places = rank(allPlaces, placeKey);
  const topAirports = rank(
    sorted.filter((t) => t.mode === "flight").flatMap((t) => [t.from, t.to]),
    placeKey
  );
  const countries = rank(allPlaces.map((p) => p.country).filter(Boolean), (c) => c);
  const continents = [...new Set(allPlaces.map((p) => p.continent).filter(Boolean))].map((c) => CONTINENT_NAME[c] ?? c);
  const cities = [...new Set(allPlaces.map((p) => p.city))];

  // Routes are direction-agnostic.
  const routes = new Map<string, { a: Place; b: Place; count: number }>();
  for (const t of sorted) {
    const [a, b] = [t.from, t.to].sort((x, y) => x.code.localeCompare(y.code));
    const k = `${placeKey(a)}~${placeKey(b)}`;
    const cur = routes.get(k);
    if (cur) cur.count++;
    else routes.set(k, { a, b, count: 1 });
  }
  const topRoute = [...routes.values()].sort((a, b) => b.count - a.count)[0];

  const longest = [...sorted].sort((a, b) => b.distanceMi - a.distanceMi)[0];
  const shortestFlight = sorted.filter((t) => t.mode === "flight").sort((a, b) => a.distanceMi - b.distanceMi)[0];

  // Home: the most common origin of the first leg of each journey, falling back to the most visited place.
  const homeCandidates = rank(
    sorted.filter((t, i) => i === 0 || t.date !== sorted[i - 1].date).map((t) => t.from),
    (p) => p.city
  );
  const chosenHome = opts.home ? places.find((p) => p.item.code === opts.home)?.item : undefined;
  const home = chosenHome ?? homeCandidates[0]?.item ?? places[0]?.item;
  let farthestFromHome: WrapStats["farthestFromHome"];
  if (home) {
    for (const p of places) {
      const d = haversineMi(home.lat, home.lon, p.item.lat, p.item.lon);
      if (!farthestFromHome || d > farthestFromHome.miles) farthestFromHome = { place: p.item, miles: Math.round(d) };
    }
  }
  const international = home ? sorted.filter((t) => t.from.country !== home.country || t.to.country !== home.country).length : 0;

  const ps = places.map((p) => p.item);
  const extremes = ps.length
    ? {
        north: ps.reduce((a, b) => (b.lat > a.lat ? b : a)),
        south: ps.reduce((a, b) => (b.lat < a.lat ? b : a)),
        east: ps.reduce((a, b) => (b.lon > a.lon ? b : a)),
        west: ps.reduce((a, b) => (b.lon < a.lon ? b : a)),
      }
    : null;

  const busiestIdx = months.reduce((best, m, i) => (m.miles > months[best].miles ? i : best), 0);
  const wdIdx = weekdays.reduce((best, v, i) => (v > weekdays[best] ? i : best), 0);
  const bigDayEntry = [...days.entries()].sort((a, b) => b[1].miles - a[1].miles)[0];

  const base: Omit<WrapStats, "persona"> = {
    label,
    trips: sorted,
    legs: sorted.length,
    journeys: journeyKeys.size,
    miles,
    minutes,
    byMode,
    places,
    topAirports,
    cities,
    countries,
    continents,
    topRoute: topRoute && topRoute.count > 1 ? topRoute : undefined,
    longest,
    shortestFlight,
    carriers: rank(sorted.map((t) => t.carrier ?? ""), (c) => c),
    vehicles: rank(sorted.map((t) => t.vehicle ?? ""), (c) => c),
    cabins: rank(sorted.map((t) => t.cabin ?? ""), (c) => c),
    busiestMonth: sorted.length ? { month: busiestIdx, ...months[busiestIdx] } : undefined,
    months,
    weekday: sorted.length ? { day: wdIdx, legs: weekdays[wdIdx] } : undefined,
    travelDays: days.size,
    home,
    homeCountry: home?.country,
    farthestFromHome,
    extremes,
    equatorCrossings,
    international,
    redEyes,
    earlyBirds,
    aroundEarth: miles / EARTH_CIRCUMFERENCE_MI,
    toMoonPct: (miles / MOON_DISTANCE_MI) * 100,
    co2Kg: co2,
    flights: byMode.flight.legs,
    purposes: rank(sorted.map((t) => t.purpose ?? ""), (c) => c),
    firstTrip: sorted[0],
    lastTrip: sorted[sorted.length - 1],
    bigDay: bigDayEntry ? { date: bigDayEntry[0], ...bigDayEntry[1] } : undefined,
  };
  return { ...base, persona: persona(base) };
}

export const fmtInt = (n: number) => Math.round(n).toLocaleString("en-US");

/* ---------------- Display units (Version C sets these; A and B stay in miles) ---------------- */

export type Units = "mi" | "km";
let units: Units = "mi";
export const setUnits = (u: Units) => void (units = u);
export const getUnits = () => units;
/** Converts a distance stored in miles to the display unit. */
export const dist = (mi: number) => (units === "km" ? mi * 1.609344 : mi);
/** "1,234 mi" / "1,986 km". */
export const fmtDist = (mi: number) => `${fmtInt(dist(mi))} ${units}`;
/** Unit words for labels: short "mi", long "miles", upper "MILES", title "Miles". */
export const unitWords = () =>
  units === "km"
    ? { short: "km", long: "kilometers", upper: "KILOMETERS", upperShort: "KM", title: "Kilometers" }
    : { short: "mi", long: "miles", upper: "MILES", upperShort: "MI", title: "Miles" };
export const fmtHours = (min: number) => {
  const h = Math.floor(min / 60);
  const m = Math.round(min % 60);
  return m ? `${h}h ${m}m` : `${h}h`;
};
export function fmtDate(iso: string, opts: Intl.DateTimeFormatOptions = { month: "short", day: "numeric" }): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", { ...opts, timeZone: "UTC" });
}
