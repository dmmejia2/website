// Regenerates public/travel/places.json from OurAirports data (public domain).
// Usage: node scripts/build-travel-places.mjs <airports.json> <countries.json>
// Source JSON: the `airports-json` npm package (medium + large airports from OurAirports).
import { readFileSync, writeFileSync } from "node:fs";

const [airportsPath, countriesPath] = process.argv.slice(2);
if (!airportsPath || !countriesPath) {
  console.error("Usage: node scripts/build-travel-places.mjs <airports.json> <countries.json>");
  process.exit(1);
}
const airports = JSON.parse(readFileSync(airportsPath, "utf8"));
const countries = JSON.parse(readFileSync(countriesPath, "utf8"));

const round = (n) => Math.round(Number(n) * 1e4) / 1e4;
// [iata, icao, name, city, countryCode, lat, lon, large(1|0)]
const rows = airports
  .filter((a) => a.iata_code && /^[A-Z]{3}$/.test(a.iata_code))
  .map((a) => [
    a.iata_code,
    a.gps_code || a.ident || "",
    a.name,
    a.municipality || "",
    a.iso_country,
    round(a.latitude_deg),
    round(a.longitude_deg),
    a.type === "large_airport" ? 1 : 0,
  ]);
// country code -> [name, continent]
const countryMap = {};
for (const c of countries) countryMap[c.code] = [c.name, c.continent];

writeFileSync(
  new URL("../public/travel/places.json", import.meta.url),
  JSON.stringify({ source: "OurAirports (public domain)", airports: rows, countries: countryMap })
);
console.log(`Wrote ${rows.length} airports, ${Object.keys(countryMap).length} countries`);
