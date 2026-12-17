/**
 * The fast-facts catalog. Every fact is optional and returns null when the data can't support it,
 * so a page can let people pick any subset (receipt, highlight cards, video slide).
 */
import { EARTH_CIRCUMFERENCE_MI, MOON_DISTANCE_MI } from "./geo";
import { dist, fmtDate, fmtDist, fmtHours, fmtInt, MONTHS, unitWords, WEEKDAYS, type WrapStats } from "./stats";
import { MODE_LABEL, shortCode, type Mode, type Trip } from "./types";

export type FactGroup = "Distance" | "Time" | "Calendar" | "Places" | "Flying" | "On the ground" | "Fun equivalents";

export const FACT_GROUPS: FactGroup[] = ["Distance", "Time", "Calendar", "Places", "Flying", "On the ground", "Fun equivalents"];

export interface FactValue {
  value: string;
  /** Short supporting line for cards. */
  note?: string;
}

export interface FactDef {
  id: string;
  label: string;
  group: FactGroup;
  get: (d: Derived) => FactValue | null;
}

/** Everything the facts need, computed once per stats object. */
interface Derived {
  s: WrapStats;
  trips: Trip[];
  /** Trips from every year loaded, for "new this year" comparisons. */
  allTrips: Trip[];
  flights: Trip[];
  ground: Trip[];
  days: Map<string, { miles: number; legs: number; minutes: number }>;
  weeks: Map<string, number>;
  months: { legs: number; miles: number; minutes: number }[];
}

const DAY = 86400000;
const toUTC = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
};
const isoOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const route = (t: Trip) => `${shortCode(t.from)} → ${shortCode(t.to)}`;
const minutesOf = (t?: string) => (t ? +t.slice(0, 2) * 60 + +t.slice(3, 5) : undefined);
const pct = (n: number, d: number) => (d ? `${Math.round((n / d) * 100)}%` : "0%");
const plural = (n: number, one: string, many = `${one}s`) => `${fmtInt(n)} ${n === 1 ? one : many}`;

function derive(s: WrapStats, allTrips: Trip[]): Derived {
  const trips = s.trips;
  const days = new Map<string, { miles: number; legs: number; minutes: number }>();
  const weeks = new Map<string, number>();
  const months = Array.from({ length: 12 }, () => ({ legs: 0, miles: 0, minutes: 0 }));
  for (const t of trips) {
    const d = days.get(t.date) ?? { miles: 0, legs: 0, minutes: 0 };
    d.miles += t.distanceMi;
    d.legs++;
    d.minutes += t.durationMin;
    days.set(t.date, d);
    // Weeks start on Monday.
    const ms = toUTC(t.date);
    const dow = (new Date(ms).getUTCDay() + 6) % 7;
    const wk = isoOf(ms - dow * DAY);
    weeks.set(wk, (weeks.get(wk) ?? 0) + t.distanceMi);
    const m = months[Number(t.date.slice(5, 7)) - 1];
    m.legs++;
    m.miles += t.distanceMi;
    m.minutes += t.durationMin;
  }
  return {
    s,
    trips,
    allTrips,
    flights: trips.filter((t) => t.mode === "flight"),
    ground: trips.filter((t) => t.mode !== "flight"),
    days,
    weeks,
    months,
  };
}

/** Months covered by the data's year span (so a single year counts 12). */
function monthsInRange(d: Derived): number {
  const years = new Set(d.trips.map((t) => t.date.slice(0, 4)));
  return Math.max(1, years.size * 12);
}

function journeys(d: Derived): { name: string; start: string; end: string; legs: number }[] {
  const out: { name: string; start: string; end: string; legs: number }[] = [];
  let cur: (typeof out)[number] | null = null;
  for (const t of d.trips) {
    const gap = cur ? (toUTC(t.date) - toUTC(cur.end)) / DAY : Infinity;
    const sameName = cur && t.tripName && cur.name === t.tripName;
    if (cur && (sameName || (!t.tripName && gap <= 1))) {
      cur.end = t.date;
      cur.legs++;
    } else {
      cur = { name: t.tripName ?? `${shortCode(t.from)} → ${shortCode(t.to)}`, start: t.date, end: t.date, legs: 1 };
      out.push(cur);
    }
  }
  return out;
}

const seatSide = (seat?: string): "window" | "aisle" | "middle" | null => {
  const m = seat?.trim().toUpperCase().match(/^\d+([A-K])$/);
  if (!m) return null;
  if ("AFK".includes(m[1]) || m[1] === "J") return "window";
  if ("CDGH".includes(m[1])) return "aisle";
  return "middle";
};

const modeMiles = (mode: Mode, label: string): FactDef => ({
  id: `${mode}_distance`,
  label,
  group: "On the ground",
  get: ({ s }) => (s.byMode[mode].legs ? { value: fmtDist(s.byMode[mode].miles), note: `${plural(s.byMode[mode].legs, "leg")} · ${fmtHours(s.byMode[mode].minutes)}` } : null),
});

export const FACTS: FactDef[] = [
  /* Distance */
  { id: "total_distance", label: "Total distance", group: "Distance", get: ({ s }) => ({ value: fmtDist(s.miles), note: `${s.aroundEarth.toFixed(1)}× around the Earth` }) },
  { id: "around_earth", label: "Trips around the Earth", group: "Distance", get: ({ s }) => ({ value: `${(s.miles / EARTH_CIRCUMFERENCE_MI).toFixed(2)}×` }) },
  { id: "moon", label: "Of the way to the Moon", group: "Distance", get: ({ s }) => ({ value: `${((s.miles / MOON_DISTANCE_MI) * 100).toFixed(1)}%` }) },
  { id: "avg_leg", label: "Average leg", group: "Distance", get: ({ s }) => (s.legs ? { value: fmtDist(s.miles / s.legs) } : null) },
  { id: "avg_trip", label: "Average trip", group: "Distance", get: ({ s }) => (s.journeys ? { value: fmtDist(s.miles / s.journeys), note: `${plural(s.journeys, "trip")}` } : null) },
  { id: "per_travel_day", label: "Per travel day", group: "Distance", get: ({ s }) => (s.travelDays ? { value: fmtDist(s.miles / s.travelDays) } : null) },
  { id: "monthly_avg", label: "Monthly average", group: "Distance", get: (d) => ({ value: fmtDist(d.s.miles / monthsInRange(d)) }) },
  {
    id: "top_month_distance",
    label: `Most distance in a month`,
    group: "Distance",
    get: ({ months }) => {
      const i = months.reduce((b, m, k) => (m.miles > months[b].miles ? k : b), 0);
      return months[i].miles ? { value: `${MONTHS[i]} · ${fmtDist(months[i].miles)}` } : null;
    },
  },
  {
    id: "top_week_distance",
    label: "Most distance in a week",
    group: "Distance",
    get: ({ weeks }) => {
      const best = [...weeks.entries()].sort((a, b) => b[1] - a[1])[0];
      return best ? { value: `Week of ${fmtDate(best[0])} · ${fmtDist(best[1])}` } : null;
    },
  },
  {
    id: "top_day_distance",
    label: "Most distance in a day",
    group: "Distance",
    get: ({ days }) => {
      const best = [...days.entries()].sort((a, b) => b[1].miles - a[1].miles)[0];
      return best ? { value: `${fmtDate(best[0])} · ${fmtDist(best[1].miles)}` } : null;
    },
  },
  { id: "longest_leg", label: "Longest leg", group: "Distance", get: ({ s }) => (s.longest ? { value: `${route(s.longest)} · ${fmtDist(s.longest.distanceMi)}` } : null) },
  {
    id: "shortest_leg",
    label: "Shortest leg",
    group: "Distance",
    get: ({ trips }) => {
      const t = [...trips].sort((a, b) => a.distanceMi - b.distanceMi)[0];
      return t ? { value: `${route(t)} · ${fmtDist(t.distanceMi)}` } : null;
    },
  },
  {
    id: "extra_miles",
    label: "Extra miles vs. a straight line",
    group: "Distance",
    get: ({ flights }) => {
      const known = flights.filter((t) => t.trackedMi != null);
      if (!known.length) return null;
      const tracked = known.reduce((n, t) => n + (t.trackedMi ?? 0), 0);
      const straight = known.reduce((n, t) => n + t.distanceMi, 0);
      return { value: fmtDist(tracked - straight), note: `${fmtDist(tracked)} tracked` };
    },
  },
  {
    id: "unit_total_km",
    label: "Total in the other unit",
    group: "Distance",
    get: ({ s }) => ({ value: unitWords().short === "mi" ? `${fmtInt(s.miles * 1.609344)} km` : `${fmtInt(s.miles)} mi` }),
  },

  /* Time */
  { id: "total_time", label: "Time in transit", group: "Time", get: ({ s }) => ({ value: fmtHours(s.minutes), note: `${(s.minutes / 1440).toFixed(1)} days` }) },
  { id: "days_in_transit", label: "Days in transit", group: "Time", get: ({ s }) => ({ value: (s.minutes / 1440).toFixed(1) }) },
  { id: "hours_air", label: "Hours in the air", group: "Time", get: ({ s }) => (s.byMode.flight.legs ? { value: fmtHours(s.byMode.flight.minutes) } : null) },
  {
    id: "airborne_time",
    label: "Airborne time",
    group: "Time",
    get: ({ flights }) => {
      const known = flights.filter((t) => t.airborneMin != null);
      if (!known.length) return null;
      const mins = known.reduce((n, t) => n + (t.airborneMin ?? 0), 0);
      return { value: fmtHours(mins), note: "Wheels up to wheels down" };
    },
  },
  {
    id: "taxi_time",
    label: "Taxi time",
    group: "Time",
    get: ({ flights }) => {
      const known = flights.filter((t) => t.taxiOutMin != null || t.taxiInMin != null);
      if (!known.length) return null;
      const out = known.reduce((n, t) => n + (t.taxiOutMin ?? 0), 0);
      const inn = known.reduce((n, t) => n + (t.taxiInMin ?? 0), 0);
      return { value: fmtHours(out + inn), note: `${fmtHours(out)} out · ${fmtHours(inn)} in` };
    },
  },
  { id: "avg_leg_time", label: "Average leg time", group: "Time", get: ({ s }) => (s.legs ? { value: fmtHours(s.minutes / s.legs) } : null) },
  {
    id: "longest_time",
    label: "Longest time in transit",
    group: "Time",
    get: ({ trips }) => {
      const t = [...trips].sort((a, b) => b.durationMin - a.durationMin)[0];
      return t ? { value: `${route(t)} · ${fmtHours(t.durationMin)}` } : null;
    },
  },
  {
    id: "top_month_time",
    label: "Most hours in a month",
    group: "Time",
    get: ({ months }) => {
      const i = months.reduce((b, m, k) => (m.minutes > months[b].minutes ? k : b), 0);
      return months[i].minutes ? { value: `${MONTHS[i]} · ${fmtHours(months[i].minutes)}` } : null;
    },
  },
  {
    id: "top_day_time",
    label: "Most hours in a day",
    group: "Time",
    get: ({ days }) => {
      const best = [...days.entries()].sort((a, b) => b[1].minutes - a[1].minutes)[0];
      return best ? { value: `${fmtDate(best[0])} · ${fmtHours(best[1].minutes)}` } : null;
    },
  },
  {
    id: "time_zones",
    label: "Time zones crossed",
    group: "Time",
    get: ({ trips }) => ({ value: fmtInt(trips.reduce((n, t) => n + Math.round(Math.abs(((t.to.lon - t.from.lon + 540) % 360) - 180) / 15), 0)) }),
  },
  { id: "avg_speed", label: "Average speed", group: "Time", get: ({ s }) => (s.minutes ? { value: `${fmtInt(dist(s.miles) / (s.minutes / 60))} ${unitWords().short}/h` } : null) },

  /* Calendar */
  { id: "legs", label: "Legs", group: "Calendar", get: ({ s }) => ({ value: fmtInt(s.legs), note: `${plural(s.journeys, "trip")}` }) },
  { id: "trips", label: "Trips", group: "Calendar", get: ({ s }) => ({ value: fmtInt(s.journeys) }) },
  { id: "travel_days", label: "Travel days", group: "Calendar", get: (d) => ({ value: fmtInt(d.s.travelDays), note: `${pct(d.s.travelDays, monthsInRange(d) * 30.44)} of the year` }) },
  {
    id: "busiest_month",
    label: "Busiest month",
    group: "Calendar",
    get: ({ s }) => (s.busiestMonth ? { value: `${MONTHS[s.busiestMonth.month]} · ${plural(s.busiestMonth.legs, "leg")}` } : null),
  },
  {
    id: "quietest_month",
    label: "Quietest month",
    group: "Calendar",
    get: ({ months }) => {
      const i = months.reduce((b, m, k) => (m.legs < months[b].legs ? k : b), 0);
      return { value: `${MONTHS[i]} · ${plural(months[i].legs, "leg")}` };
    },
  },
  { id: "months_traveled", label: "Months with travel", group: "Calendar", get: (d) => ({ value: `${d.months.filter((m) => m.legs).length} of 12` }) },
  { id: "fav_day", label: "Favorite day", group: "Calendar", get: ({ s }) => (s.weekday ? { value: WEEKDAYS[s.weekday.day], note: `${plural(s.weekday.legs, "departure")}` } : null) },
  {
    id: "weekend_share",
    label: "Weekend departures",
    group: "Calendar",
    get: ({ trips }) => {
      const n = trips.filter((t) => [0, 6].includes(new Date(toUTC(t.date)).getUTCDay())).length;
      return trips.length ? { value: pct(n, trips.length), note: `${plural(n, "leg")}` } : null;
    },
  },
  {
    id: "most_legs_day",
    label: "Most legs in a day",
    group: "Calendar",
    get: ({ days }) => {
      const best = [...days.entries()].sort((a, b) => b[1].legs - a[1].legs)[0];
      return best ? { value: `${fmtDate(best[0])} · ${plural(best[1].legs, "leg")}` } : null;
    },
  },
  {
    id: "longest_streak",
    label: "Longest travel streak",
    group: "Calendar",
    get: ({ days }) => {
      const ds = [...days.keys()].map(toUTC).sort((a, b) => a - b);
      let best = 0;
      let run = 0;
      ds.forEach((d, i) => {
        run = i && d - ds[i - 1] === DAY ? run + 1 : 1;
        best = Math.max(best, run);
      });
      return best ? { value: `${plural(best, "day")} in a row` } : null;
    },
  },
  {
    id: "longest_gap",
    label: "Longest stretch at home",
    group: "Calendar",
    get: ({ days }) => {
      const ds = [...days.keys()].map(toUTC).sort((a, b) => a - b);
      let best: [number, number] | null = null;
      for (let i = 1; i < ds.length; i++) if (!best || ds[i] - ds[i - 1] > best[1] - best[0]) best = [ds[i - 1], ds[i]];
      if (!best) return null;
      const n = Math.round((best[1] - best[0]) / DAY) - 1;
      return { value: `${plural(n, "day")}`, note: `${fmtDate(isoOf(best[0] + DAY))} – ${fmtDate(isoOf(best[1] - DAY))}` };
    },
  },
  {
    id: "longest_journey",
    label: "Longest trip",
    group: "Calendar",
    get: (d) => {
      const j = journeys(d).sort((a, b) => toUTC(b.end) - toUTC(b.start) - (toUTC(a.end) - toUTC(a.start)))[0];
      return j ? { value: `${plural(Math.round((toUTC(j.end) - toUTC(j.start)) / DAY) + 1, "day")}`, note: j.name } : null;
    },
  },
  { id: "first_trip", label: "First trip", group: "Calendar", get: ({ s }) => (s.firstTrip ? { value: `${fmtDate(s.firstTrip.date)} · ${route(s.firstTrip)}` } : null) },
  { id: "last_trip", label: "Last trip", group: "Calendar", get: ({ s }) => (s.lastTrip ? { value: `${fmtDate(s.lastTrip.date)} · ${route(s.lastTrip)}` } : null) },

  /* Places */
  { id: "countries", label: "Countries", group: "Places", get: ({ s }) => ({ value: fmtInt(s.countries.length), note: s.continents.join(", ") }) },
  { id: "continents", label: "Continents", group: "Places", get: ({ s }) => ({ value: fmtInt(s.continents.length), note: s.continents.join(", ") }) },
  { id: "cities", label: "Cities", group: "Places", get: ({ s }) => ({ value: fmtInt(s.cities.length) }) },
  { id: "airports", label: "Airports", group: "Places", get: ({ s }) => (s.topAirports.length ? { value: fmtInt(s.topAirports.length) } : null) },
  {
    id: "top_airport",
    label: "Top airport",
    group: "Places",
    get: ({ s }) => {
      const t = s.topAirports[0] ?? s.places[0];
      return t ? { value: `${shortCode(t.item)} · ${plural(t.count, "visit")}`, note: t.item.city } : null;
    },
  },
  { id: "top_route", label: "Top route", group: "Places", get: ({ s }) => (s.topRoute ? { value: `${shortCode(s.topRoute.a)} ⇄ ${shortCode(s.topRoute.b)} ×${s.topRoute.count}` } : null) },
  {
    id: "unique_routes",
    label: "Different routes",
    group: "Places",
    get: ({ trips }) => ({ value: fmtInt(new Set(trips.map((t) => [shortCode(t.from), shortCode(t.to)].sort().join("~"))).size) }),
  },
  { id: "home", label: "Home base", group: "Places", get: ({ s }) => (s.home ? { value: `${shortCode(s.home)} · ${s.home.city}` } : null) },
  {
    id: "top_country_abroad",
    label: "Favorite country abroad",
    group: "Places",
    get: ({ s }) => {
      const c = s.countries.find((x) => x.item !== s.homeCountry);
      return c ? { value: c.item, note: `${plural(c.count, "visit")}` } : null;
    },
  },
  {
    id: "farthest",
    label: "Farthest from home",
    group: "Places",
    get: ({ s }) => (s.farthestFromHome && s.home ? { value: `${s.farthestFromHome.place.city} · ${fmtDist(s.farthestFromHome.miles)}`, note: `from ${s.home.city}` } : null),
  },
  { id: "northernmost", label: "Northernmost", group: "Places", get: ({ s }) => (s.extremes ? { value: s.extremes.north.city } : null) },
  { id: "southernmost", label: "Southernmost", group: "Places", get: ({ s }) => (s.extremes ? { value: s.extremes.south.city } : null) },
  { id: "easternmost", label: "Easternmost", group: "Places", get: ({ s }) => (s.extremes ? { value: s.extremes.east.city } : null) },
  { id: "westernmost", label: "Westernmost", group: "Places", get: ({ s }) => (s.extremes ? { value: s.extremes.west.city } : null) },
  { id: "equator", label: "Equator crossings", group: "Places", get: ({ s }) => ({ value: fmtInt(s.equatorCrossings) }) },
  {
    id: "southern_hemisphere",
    label: "Legs in the Southern Hemisphere",
    group: "Places",
    get: ({ trips }) => ({ value: fmtInt(trips.filter((t) => t.from.lat < 0 || t.to.lat < 0).length) }),
  },
  { id: "intl_legs", label: "International legs", group: "Places", get: ({ s }) => ({ value: fmtInt(s.international), note: pct(s.international, s.legs) }) },
  { id: "domestic_legs", label: "Domestic legs", group: "Places", get: ({ s }) => ({ value: fmtInt(s.legs - s.international) }) },
  {
    id: "new_places",
    label: "New places this year",
    group: "Places",
    get: ({ trips, allTrips }) => {
      const first = trips[0]?.date;
      if (!first) return null;
      const before = new Set(allTrips.filter((t) => t.date < first).flatMap((t) => [t.from.city, t.to.city]));
      if (!before.size) return null;
      const fresh = new Set(trips.flatMap((t) => [t.from.city, t.to.city]).filter((c) => !before.has(c)));
      return { value: fmtInt(fresh.size), note: [...fresh].slice(0, 3).join(", ") };
    },
  },

  /* Flying */
  { id: "flights", label: "Flights", group: "Flying", get: ({ s }) => (s.flights ? { value: fmtInt(s.flights), note: fmtDist(s.byMode.flight.miles) } : null) },
  { id: "avg_flight", label: "Average flight", group: "Flying", get: ({ s }) => (s.flights ? { value: fmtDist(s.byMode.flight.miles / s.flights) } : null) },
  { id: "shortest_flight", label: "Shortest flight", group: "Flying", get: ({ s }) => (s.shortestFlight ? { value: `${route(s.shortestFlight)} · ${fmtDist(s.shortestFlight.distanceMi)}` } : null) },
  {
    id: "longest_flight",
    label: "Longest flight",
    group: "Flying",
    get: ({ flights }) => {
      const t = [...flights].sort((a, b) => b.distanceMi - a.distanceMi)[0];
      return t ? { value: `${route(t)} · ${fmtDist(t.distanceMi)}` } : null;
    },
  },
  {
    id: "airlines_count",
    label: "Airlines flown",
    group: "Flying",
    get: ({ flights }) => {
      const n = new Set(flights.map((t) => t.carrier).filter(Boolean)).size;
      return n ? { value: fmtInt(n) } : null;
    },
  },
  {
    id: "top_airline",
    label: "Top airline",
    group: "Flying",
    get: ({ flights }) => {
      const m = new Map<string, number>();
      for (const t of flights) if (t.carrier) m.set(t.carrier, (m.get(t.carrier) ?? 0) + 1);
      const top = [...m.entries()].sort((a, b) => b[1] - a[1])[0];
      return top ? { value: `${top[0]} · ${top[1]}` } : null;
    },
  },
  { id: "top_carrier", label: "Top carrier (any mode)", group: "Flying", get: ({ s }) => (s.carriers[0] ? { value: `${s.carriers[0].item} · ${s.carriers[0].count}` } : null) },
  {
    id: "top_aircraft",
    label: "Favorite aircraft",
    group: "Flying",
    get: ({ flights }) => {
      const m = new Map<string, number>();
      for (const t of flights) if (t.vehicle) m.set(t.vehicle, (m.get(t.vehicle) ?? 0) + 1);
      const top = [...m.entries()].sort((a, b) => b[1] - a[1])[0];
      return top ? { value: `${top[0]} · ${top[1]}`, note: `${m.size} types` } : null;
    },
  },
  {
    id: "top_cabin",
    label: "Most-flown class",
    group: "Flying",
    get: ({ flights }) => {
      const m = new Map<string, number>();
      for (const t of flights) if (t.cabin) m.set(t.cabin, (m.get(t.cabin) ?? 0) + 1);
      const top = [...m.entries()].sort((a, b) => b[1] - a[1])[0];
      return top ? { value: `${top[0]} · ${top[1]}` } : null;
    },
  },
  {
    id: "window_aisle",
    label: "Window vs. aisle",
    group: "Flying",
    get: ({ flights }) => {
      const c = { window: 0, aisle: 0, middle: 0 };
      for (const t of flights) {
        const side = seatSide(t.seat);
        if (side) c[side]++;
      }
      return c.window + c.aisle + c.middle ? { value: `${c.window} window · ${c.aisle} aisle${c.middle ? ` · ${c.middle} middle` : ""}` } : null;
    },
  },
  { id: "red_eyes", label: "Red-eyes", group: "Flying", get: ({ s }) => ({ value: fmtInt(s.redEyes) }) },
  { id: "early_birds", label: "Departures before 7am", group: "Flying", get: ({ s }) => ({ value: fmtInt(s.earlyBirds) }) },
  {
    id: "late_arrivals",
    label: "Arrivals after 10pm",
    group: "Flying",
    get: ({ trips }) => ({ value: fmtInt(trips.filter((t) => (minutesOf(t.arriveTime) ?? 0) >= 22 * 60).length) }),
  },
  {
    id: "on_time",
    label: "On-time arrivals",
    group: "Flying",
    get: ({ flights }) => {
      const known = flights.filter((t) => t.arrDelayMin != null);
      if (!known.length) return null;
      const onTime = known.filter((t) => (t.arrDelayMin ?? 0) < 15).length;
      return { value: `${onTime} of ${known.length}`, note: `${pct(onTime, known.length)} under 15 min late` };
    },
  },
  {
    id: "longest_delay",
    label: "Longest arrival delay",
    group: "Flying",
    get: ({ flights }) => {
      const worst = flights.filter((t) => (t.arrDelayMin ?? 0) > 0).sort((a, b) => (b.arrDelayMin ?? 0) - (a.arrDelayMin ?? 0))[0];
      return worst ? { value: `${fmtInt(worst.arrDelayMin ?? 0)} min`, note: route(worst) } : null;
    },
  },
  {
    id: "highest_altitude",
    label: "Highest filed altitude",
    group: "Flying",
    get: ({ flights }) => {
      const top = flights.filter((t) => t.altitudeFt).sort((a, b) => (b.altitudeFt ?? 0) - (a.altitudeFt ?? 0))[0];
      return top ? { value: `${fmtInt(top.altitudeFt ?? 0)} ft`, note: `${route(top)}${top.vehicle ? ` · ${top.vehicle}` : ""}` } : null;
    },
  },
  {
    id: "delay_cause",
    label: "Biggest delay cause",
    group: "Flying",
    get: ({ flights }) => {
      const causes: [string, number][] = [
        ["Late aircraft", flights.reduce((n, t) => n + (t.delayLateAircraftMin ?? 0), 0)],
        ["Airline", flights.reduce((n, t) => n + (t.delayCarrierMin ?? 0), 0)],
        ["Airspace", flights.reduce((n, t) => n + (t.delayNasMin ?? 0), 0)],
        ["Weather", flights.reduce((n, t) => n + (t.delayWeatherMin ?? 0), 0)],
        ["Security", flights.reduce((n, t) => n + (t.delaySecurityMin ?? 0), 0)],
      ];
      const known = flights.some((t) => [t.delayCarrierMin, t.delayWeatherMin, t.delayNasMin, t.delaySecurityMin, t.delayLateAircraftMin].some((n) => n != null));
      const top = causes.sort((a, b) => b[1] - a[1])[0];
      return known && top[1] > 0 ? { value: top[0], note: fmtHours(top[1]) } : null;
    },
  },
  {
    id: "award_miles",
    label: "Award miles",
    group: "Flying",
    get: ({ flights }) => {
      const known = flights.filter((t) => t.awardMiles != null);
      if (!known.length) return null;
      return { value: fmtInt(known.reduce((n, t) => n + (t.awardMiles ?? 0), 0)), note: `${known.length} of ${flights.length} flights` };
    },
  },
  {
    id: "loyalty_points",
    label: "Loyalty points",
    group: "Flying",
    get: ({ flights }) => {
      const known = flights.filter((t) => t.loyaltyPoints != null);
      if (!known.length) return null;
      return { value: fmtInt(known.reduce((n, t) => n + (t.loyaltyPoints ?? 0), 0)) };
    },
  },
  {
    id: "million_miler",
    label: "Million miler miles",
    group: "Flying",
    get: ({ flights }) => {
      const known = flights.filter((t) => t.millionMiler != null);
      if (!known.length) return null;
      return { value: fmtInt(known.reduce((n, t) => n + (t.millionMiler ?? 0), 0)) };
    },
  },

  /* On the ground */
  { id: "ground_legs", label: "Ground legs", group: "On the ground", get: ({ ground }) => (ground.length ? { value: fmtInt(ground.length), note: fmtDist(ground.reduce((n, t) => n + t.distanceMi, 0)) } : null) },
  modeMiles("car", "By car"),
  modeMiles("bus", "By bus"),
  modeMiles("train", "By train"),
  modeMiles("boat", "By boat"),
  {
    id: "longest_ground",
    label: "Longest ground trip",
    group: "On the ground",
    get: ({ ground }) => {
      const t = [...ground].sort((a, b) => b.distanceMi - a.distanceMi)[0];
      return t ? { value: `${route(t)} · ${fmtDist(t.distanceMi)}`, note: MODE_LABEL[t.mode] } : null;
    },
  },
  {
    id: "mode_mix",
    label: "Travel mix",
    group: "On the ground",
    get: ({ s }) => ({
      value: (Object.keys(s.byMode) as Mode[])
        .filter((m) => s.byMode[m].legs)
        .map((m) => `${MODE_LABEL[m].split(" ")[0]} ${pct(s.byMode[m].legs, s.legs)}`)
        .join(" · "),
    }),
  },

  /* Fun equivalents */
  { id: "co2", label: "Est. CO₂ (per passenger)", group: "Fun equivalents", get: ({ s }) => ({ value: `${(s.co2Kg / 1000).toFixed(1)} t` }) },
  { id: "trees", label: "Trees to offset that CO₂ (1 year)", group: "Fun equivalents", get: ({ s }) => ({ value: fmtInt(s.co2Kg / 21) }) },
  { id: "movies", label: "Movies you could have watched", group: "Fun equivalents", get: ({ s }) => ({ value: fmtInt(s.minutes / 120) }) },
  { id: "marathons", label: "Marathons of distance", group: "Fun equivalents", get: ({ s }) => ({ value: fmtInt(s.miles / 26.2) }) },
  { id: "coast_to_coast", label: "Times across the U.S.", group: "Fun equivalents", get: ({ s }) => ({ value: `${(s.miles / 2800).toFixed(1)}×` }) },
  { id: "persona", label: "Travel personality", group: "Fun equivalents", get: ({ s }) => ({ value: s.persona.title, note: s.persona.line }) },
];

export const FACTS_BY_ID = new Map(FACTS.map((f) => [f.id, f]));

/** Defaults: the receipt that people liked, plus the new month/week/day bests. */
export const DEFAULT_RECEIPT = [
  "top_route",
  "farthest",
  "busiest_month",
  "top_month_distance",
  "top_week_distance",
  "top_day_distance",
  "fav_day",
  "longest_streak",
  "longest_gap",
  "shortest_flight",
  "northernmost",
  "southernmost",
  "window_aisle",
  "on_time",
  "longest_delay",
  "taxi_time",
  "highest_altitude",
  "delay_cause",
  "award_miles",
  "red_eyes",
  "early_birds",
  "time_zones",
  "equator",
  "intl_legs",
  "moon",
  "co2",
];

export const DEFAULT_CARDS = [
  "total_distance",
  "total_time",
  "airborne_time",
  "extra_miles",
  "on_time",
  "longest_delay",
  "legs",
  "countries",
  "cities",
  "top_airport",
  "top_route",
  "longest_leg",
  "farthest",
  "busiest_month",
  "top_month_distance",
  "fav_day",
  "top_airline",
  "top_aircraft",
  "co2",
  "red_eyes",
  "early_birds",
  "equator",
  "intl_legs",
];

const cache = new WeakMap<WrapStats, Derived>();

export interface ResolvedFact {
  id: string;
  label: string;
  value: string;
  note?: string;
}

/** Resolve a list of fact ids against stats, skipping facts the data can't support. */
export function resolveFacts(ids: string[], s: WrapStats, allTrips: Trip[] = s.trips): ResolvedFact[] {
  let d = cache.get(s);
  if (!d) {
    d = derive(s, allTrips);
    cache.set(s, d);
  }
  const out: ResolvedFact[] = [];
  for (const id of ids) {
    const f = FACTS_BY_ID.get(id);
    if (!f) continue;
    const v = f.get(d);
    if (v && v.value) out.push({ id, label: f.label, value: v.value, note: v.note });
  }
  return out;
}
