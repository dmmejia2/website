/**
 * Round-trip and rejection checks for the session file. Run with:
 *   npx tsx scripts/check-snapshot.ts
 */
import { buildSnapshot, parseSnapshot, scoredKey } from "../src/travel/snapshot";
import type { Trip } from "../src/travel/types";
import type { WrapStats } from "../src/travel/stats";
import { tripsToCsv } from "../src/travel/workbook";
import { parseMinutes, withUniqueIds } from "../src/travel/importer";

const place = (code: string, city: string, lat: number, lon: number): Trip["from"] => ({
  code,
  name: city,
  city,
  country: "United States",
  countryCode: "US",
  continent: "NA",
  lat,
  lon,
});

const trip = (id: string, date: string, from: string, to: string): Trip => ({
  id,
  mode: "flight",
  date,
  from: place(from, from, 31.8, -106.4),
  to: place(to, to, 32.9, -97.0),
  fromRaw: from,
  toRaw: to,
  notes: "=HYPERLINK(\"http://evil\")",
  distanceMi: 560,
  distanceGiven: true,
  durationMin: 95,
  durationGiven: true,
  arrDelayMin: id === "t1" ? -15 : 0,
  airborneMin: 90,
});

const trips = [trip("t1", "2026-05-20", "ELP", "DFW"), trip("t2", "2026-05-21", "DFW", "ELP")];

const byMode = {
  flight: { legs: 2, miles: 1120, minutes: 190 },
  bus: { legs: 0, miles: 0, minutes: 0 },
  car: { legs: 0, miles: 0, minutes: 0 },
  train: { legs: 0, miles: 0, minutes: 0 },
  boat: { legs: 0, miles: 0, minutes: 0 },
  other: { legs: 0, miles: 0, minutes: 0 },
};

const stats: WrapStats = {
  label: "2026",
  trips,
  legs: 2,
  journeys: 1,
  miles: 1120,
  minutes: 190,
  byMode,
  places: [],
  topAirports: [],
  cities: ["ELP", "DFW"],
  countries: [{ item: "United States", count: 2 }],
  continents: ["North America"],
  carriers: [],
  vehicles: [],
  cabins: [],
  months: Array.from({ length: 12 }, () => ({ legs: 0, miles: 0 })),
  travelDays: 2,
  extremes: null,
  equatorCrossings: 0,
  international: 0,
  redEyes: 0,
  earlyBirds: 0,
  aroundEarth: 1120 / 24901,
  toMoonPct: 0.4,
  co2Kg: 224,
  flights: 2,
  purposes: [],
  persona: { title: "The Explorer", line: "Every trip a new story." },
  firstTrip: trips[0],
  lastTrip: trips[1],
};
stats.months[4] = { legs: 2, miles: 1120 };

const file = buildSnapshot({
  settings: {
    page: "c",
    year: "2026",
    name: "Daniel",
    size: [1080, 1920],
    length: "standard",
    pace: 0.5,
    camera: "route",
    modeFilter: "all",
    style: "fusion",
    units: "mi",
    home: "",
    tagline: "Year in travel",
    showPass: true,
    showHeader: true,
    receipt: ["legs", "not a fact"],
    chapters: null,
  },
  trips,
  scoredTrips: trips,
  stats,
  home: "",
  excludedModes: [],
});

const parsed = parseSnapshot(JSON.stringify(file));
if (parsed.stats.miles !== 1120) throw new Error(`miles changed: ${parsed.stats.miles}`);
if (parsed.stats.persona.title !== "The Explorer") throw new Error("persona dropped");
if (parsed.trips[0].notes !== "=HYPERLINK(\"http://evil\")") throw new Error("notes were rewritten");
if (parsed.trips[0].arrDelayMin !== -15 || parsed.trips[0].airborneMin !== 90) throw new Error("flight details were dropped");
if (parsed.trips[1].arrDelayMin !== 0) throw new Error("a zero delay was dropped");
if (parsed.stats.firstTrip?.id !== "t1" || parsed.stats.lastTrip?.id !== "t2") throw new Error("trip refs were not restored");
if (scoredKey(parsed.scored) !== JSON.stringify(["2026", "", [], ["t1", "t2"]])) throw new Error(`scored key ${scoredKey(parsed.scored)}`);
const csv = file.spreadsheet;
if (!csv.includes("'=HYPERLINK")) throw new Error(`formula was not neutralized:\n${csv}`);
if (!csv.split("\n")[0].includes("Date")) throw new Error("csv header missing");
if (tripsToCsv(trips) !== csv) throw new Error("csv helper drifted");

const bad = [
  ["not json", "{"],
  ["wrong format", JSON.stringify({ format: "other", version: 1 })],
  ["newer version", JSON.stringify({ ...file, version: 99 })],
  ["bad mode", JSON.stringify({ ...file, trips: [{ ...trips[0], mode: "teleport" }] })],
  ["proto key", JSON.stringify({ ...file, trips: [{ ...trips[0], id: "t1", __proto__: { admin: true } }] })],
];

let rejected = 0;
for (const [name, text] of bad) {
  try {
    parseSnapshot(text);
    throw new Error(`accepted ${name}`);
  } catch (e) {
    if ((e as Error).message.startsWith("accepted")) throw e;
    rejected++;
  }
}
if (rejected !== bad.length) throw new Error("not every bad file was rejected");

const longCity = { ...trips[0], number: "N".repeat(60), from: place("Washington Dulles International", "Washington", 38.9, -77.4) };
const longFile = { ...file, trips: [longCity, trips[1]], settings: { ...file.settings, home: longCity.from.code }, scored: { ...file.scored, home: longCity.from.code } };
if (parseSnapshot(JSON.stringify(longFile)).settings.home !== longCity.from.code) throw new Error("a long home base was dropped");

const merged = withUniqueIds(trips, trips);
if (new Set([...trips, ...merged].map((t) => t.id)).size !== 4) throw new Error("merged trips kept duplicate ids");
if (parseMinutes("n/a") !== undefined || parseMinutes("-") !== undefined) throw new Error("text without digits was read as minutes");
if (parseMinutes("-15") !== -15 || parseMinutes("0") !== 0) throw new Error("minutes were misread");

console.log("session file round-trip ok");
