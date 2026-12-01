import type { Place } from "./types";

type AirportRow = [string, string, string, string, string, number, number, number];
interface PlacesFile {
  airports: AirportRow[];
  countries: Record<string, [string, string]>;
}

export const CONTINENT_NAME: Record<string, string> = {
  NA: "North America",
  SA: "South America",
  EU: "Europe",
  AF: "Africa",
  AS: "Asia",
  OC: "Oceania",
  AN: "Antarctica",
};

/** Country names whose OurAirports name is awkward on a video. */
const COUNTRY_SHORT: Record<string, string> = {
  US: "United States",
  GB: "United Kingdom",
  KR: "South Korea",
  RU: "Russia",
};

let byIata = new Map<string, AirportRow>();
let byIcao = new Map<string, AirportRow>();
let byCity = new Map<string, AirportRow[]>();
let countries: Record<string, [string, string]> = {};
let countryByName = new Map<string, string>();
let loaded: Promise<void> | null = null;

export const norm = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/** English names for cities the airport data lists under their local name. */
const CITY_ALIASES: Record<string, string> = {
  florence: "firenze",
  venice: "venezia",
  milan: "milano",
  naples: "napoli",
  turin: "torino",
  genoa: "genova",
  munich: "munchen",
  cologne: "koln",
  nuremberg: "nurnberg",
  vienna: "wien",
  prague: "praha",
  lisbon: "lisboa",
  athens: "athina",
  copenhagen: "kobenhavn",
  warsaw: "warszawa",
  krakow: "krakow",
  seville: "sevilla",
  geneva: "geneve",
  brussels: "bruxelles",
  "mexico city": "ciudad de mexico",
  "sao paulo": "sao paulo",
};

/** Main airport for multi-airport cities, so "London" means Heathrow rather than whichever comes first. */
const PRIMARY: Record<string, string> = {
  london: "LHR",
  paris: "CDG",
  "new york": "JFK",
  chicago: "ORD",
  washington: "IAD",
  houston: "IAH",
  dallas: "DFW",
  "dallas fort worth": "DFW",
  "los angeles": "LAX",
  "mexico city": "MEX",
  "ciudad de mexico": "MEX",
  "sao paulo": "GRU",
  "buenos aires": "EZE",
  "rio de janeiro": "GIG",
  rome: "FCO",
  milan: "MXP",
  milano: "MXP",
  moscow: "SVO",
  istanbul: "IST",
  tokyo: "HND",
  seoul: "ICN",
  shanghai: "PVG",
  beijing: "PEK",
  bangkok: "BKK",
  berlin: "BER",
  stockholm: "ARN",
  oslo: "OSL",
  toronto: "YYZ",
  montreal: "YUL",
  bogota: "BOG",
  lima: "LIM",
  santiago: "SCL",
  orlando: "MCO",
  miami: "MIA",
  "san francisco": "SFO",
  phoenix: "PHX",
  denver: "DEN",
  "el paso": "ELP",
  atlanta: "ATL",
};

export function loadPlaces(): Promise<void> {
  if (loaded) return loaded;
  loaded = fetch("/travel/places.json")
    .then((r) => {
      if (!r.ok) throw new Error(`Could not load airport data (${r.status})`);
      return r.json() as Promise<PlacesFile>;
    })
    .then((data) => {
      countries = data.countries;
      byIata = new Map();
      byIcao = new Map();
      byCity = new Map();
      countryByName = new Map();
      for (const [code, [name]] of Object.entries(countries)) {
        countryByName.set(norm(name), code);
        countryByName.set(norm(code), code);
      }
      for (const [code, name] of Object.entries(COUNTRY_SHORT)) countryByName.set(norm(name), code);
      countryByName.set("usa", "US");
      countryByName.set("uk", "GB");
      countryByName.set("england", "GB");
      for (const row of data.airports) {
        byIata.set(row[0], row);
        if (row[1]) byIcao.set(row[1], row);
        const keys = new Set<string>();
        if (row[3]) {
          keys.add(norm(row[3]));
          // "Buenos Aires (Ezeiza)" -> "buenos aires"
          keys.add(norm(row[3].replace(/\(.*?\)/g, "")));
          for (const part of row[3].split(/[\/,]/)) keys.add(norm(part));
        }
        keys.add(norm(row[2]));
        for (const k of keys) {
          if (!k) continue;
          const list = byCity.get(k) ?? [];
          list.push(row);
          byCity.set(k, list);
        }
      }
    });
  return loaded;
}

export function countryName(code: string): string {
  return COUNTRY_SHORT[code] ?? countries[code]?.[0] ?? code;
}

function fromRow(row: AirportRow, label?: string): Place {
  const [iata, , name, city, cc, lat, lon] = row;
  return {
    code: label ?? iata,
    name,
    city: city || name,
    country: countryName(cc),
    countryCode: cc,
    continent: countries[cc]?.[1] ?? "",
    lat,
    lon,
    iata,
  };
}

/** Nearest known airport, used to attach a country/continent to raw coordinates. */
function nearest(lat: number, lon: number): AirportRow | undefined {
  let best: AirportRow | undefined;
  let bestD = Infinity;
  for (const row of byIata.values()) {
    const d = (row[5] - lat) ** 2 + ((row[6] - lon) * Math.cos((lat * Math.PI) / 180)) ** 2;
    if (d < bestD) {
      bestD = d;
      best = row;
    }
  }
  return best;
}

function pickBest(rows: AirportRow[], countryHint?: string): AirportRow | null {
  let pool = rows;
  if (countryHint) {
    const inCountry = rows.filter((r) => r[4] === countryHint);
    // A city with the right name in the wrong country is worse than no match.
    if (!inCountry.length) return null;
    pool = inCountry;
  }
  const intl = (r: AirportRow) => (/international/i.test(r[2]) ? 1 : 0);
  const military = (r: AirportRow) => (/army|air force|naval|military|\bAAF\b|\bAFB\b/i.test(r[2]) ? 1 : 0);
  return [...pool].sort((a, b) => b[7] - a[7] || military(a) - military(b) || intl(b) - intl(a))[0];
}

const US_STATES = new Set(
  "al ak az ar ca co ct de fl ga hi id il in ia ks ky la me md ma mi mn ms mo mt ne nv nh nj nm ny nc nd oh ok or pa ri sc sd tn tx ut vt va wa wv wi wy dc".split(
    " "
  )
);

/**
 * Resolve free text to a Place. Accepts IATA ("ELP"), ICAO ("KELP"), a city ("Cusco"),
 * "City, Country" / "City, ST", or explicit coordinates.
 */
export function resolvePlace(text: string, lat?: number, lon?: number, asAirport = false): Place | null {
  const raw = (text ?? "").toString().trim();
  if (lat != null && lon != null && Number.isFinite(lat) && Number.isFinite(lon)) {
    const near = nearest(lat, lon);
    const label = raw || `${lat.toFixed(2)}, ${lon.toFixed(2)}`;
    const cc = near?.[4] ?? "";
    return {
      code: label.length <= 14 ? label : label.split(",")[0],
      name: label,
      city: label.split(",")[0],
      country: cc ? countryName(cc) : "",
      countryCode: cc,
      continent: countries[cc]?.[1] ?? "",
      lat,
      lon,
      iata: near?.[0],
    };
  }
  if (!raw) return null;

  const upper = raw.toUpperCase();
  // "ELP", "ELP - El Paso", "El Paso (ELP)"
  const codeMatch = upper.match(/^([A-Z]{3})(?:\b|$)/) ?? upper.match(/\(([A-Z]{3,4})\)/);
  if (codeMatch && byIata.has(codeMatch[1])) return fromRow(byIata.get(codeMatch[1])!);
  if (/^[A-Z]{4}$/.test(upper) && byIcao.has(upper)) return fromRow(byIcao.get(upper)!);
  if (codeMatch && byIcao.has(codeMatch[1])) return fromRow(byIcao.get(codeMatch[1])!);

  const parts = raw.split(",").map((p) => p.trim()).filter(Boolean);
  const cityKey = norm(parts[0]);
  let countryHint: string | undefined;
  if (parts.length > 1) {
    const last = norm(parts[parts.length - 1]);
    if (US_STATES.has(last)) countryHint = "US";
    else countryHint = countryByName.get(last);
  }
  const alias = CITY_ALIASES[cityKey];
  const candidates = [
    ...(byCity.get(cityKey) ?? []),
    ...(alias ? (byCity.get(alias) ?? []) : []),
    ...(parts.length === 1 ? [] : (byCity.get(norm(raw)) ?? [])),
  ];
  const primary = byIata.get(PRIMARY[cityKey] ?? PRIMARY[alias ?? ""] ?? "");
  const row =
    primary && (!countryHint || primary[4] === countryHint)
      ? primary
      : candidates.length
        ? pickBest(candidates, countryHint)
        : null;
  if (row) {
    if (asAirport) return fromRow(row);
    // Ground trips to a city keep the city name as their label rather than an airport code.
    return { ...fromRow(row, parts[0]), city: parts[0] };
  }
  return null;
}

/** A short display string for a resolved place, e.g. "El Paso, United States". */
export function describePlace(p: Place): string {
  return [p.code !== p.city ? `${p.code} · ${p.city}` : p.city, p.country].filter(Boolean).join(", ");
}

/** Airports for autocomplete: [code, label]. Large airports first. */
export function airportOptions(): [string, string][] {
  return [...byIata.values()]
    .sort((a, b) => b[7] - a[7] || a[0].localeCompare(b[0]))
    .map((r) => [r[0], `${r[3] || r[2]} · ${r[2]}`]);
}
