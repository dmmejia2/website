import type { TripInput } from "./importer";

/**
 * Fictional sample itinerary for trying the page out: domestic hops, a Europe trip with trains,
 * a South America trip with buses (one stop given by coordinates), road trips and a Mexico run.
 * Columns: date, mode, from, to, depart, arrive, carrier, number, vehicle, seat, cabin, purpose, tripName, notes
 */
type Row = [string, string, string, string, string?, string?, string?, string?, string?, string?, string?, string?, string?, string?];

const ROWS: Row[] = [
  // 2025
  ["2025-03-06", "Flight", "ELP", "LAS", "07:10", "07:35", "Southwest", "WN 1882", "Boeing 737-800", "12C", "Economy", "Leisure", "Vegas weekend"],
  ["2025-03-09", "Flight", "LAS", "ELP", "16:20", "18:40", "Southwest", "WN 2210", "Boeing 737 MAX 8", "8A", "Economy", "Leisure", "Vegas weekend"],
  ["2025-07-02", "Flight", "ELP", "DFW", "06:00", "08:55", "American Airlines", "AA 2311", "Airbus A321", "22F", "Economy", "Leisure", "Cancún"],
  ["2025-07-02", "Flight", "DFW", "CUN", "10:30", "14:05", "American Airlines", "AA 1457", "Boeing 737-800", "17A", "Economy", "Leisure", "Cancún"],
  ["2025-07-09", "Flight", "CUN", "DFW", "15:20", "18:10", "American Airlines", "AA 1458", "Boeing 737-800", "9D", "Economy", "Leisure", "Cancún"],
  ["2025-07-09", "Flight", "DFW", "ELP", "20:15", "21:05", "American Airlines", "AA 2620", "Airbus A321", "14C", "Economy", "Leisure", "Cancún"],
  ["2025-11-26", "Car", "El Paso, TX", "Albuquerque, NM", "08:00", "12:30", "", "", "Personal car", "", "", "Family", "Thanksgiving"],
  ["2025-11-30", "Car", "Albuquerque, NM", "El Paso, TX", "13:00", "17:30", "", "", "Personal car", "", "", "Family", "Thanksgiving"],

  // 2026
  ["2026-01-09", "Car", "El Paso, TX", "Albuquerque, NM", "07:30", "12:00", "", "", "Personal car", "", "", "Family", "New Year visit"],
  ["2026-01-11", "Car", "Albuquerque, NM", "El Paso, TX", "14:00", "18:20", "", "", "Personal car", "", "", "Family", "New Year visit"],
  ["2026-02-18", "Flight", "ELP", "DFW", "06:00", "08:55", "American Airlines", "AA 2311", "Airbus A321", "10C", "Economy", "Business", "Spring conference"],
  ["2026-02-18", "Flight", "DFW", "STL", "10:05", "11:55", "American Airlines", "AA 1690", "Boeing 737-800", "15A", "Economy", "Business", "Spring conference"],
  ["2026-02-22", "Flight", "STL", "DFW", "13:15", "15:20", "American Airlines", "AA 1691", "Boeing 737-800", "12F", "Economy", "Business", "Spring conference"],
  ["2026-02-22", "Flight", "DFW", "ELP", "17:40", "18:35", "American Airlines", "AA 2620", "Airbus A321", "8D", "Economy", "Business", "Spring conference"],
  ["2026-03-14", "Flight", "ELP", "PHX", "06:45", "07:15", "Southwest", "WN 512", "Boeing 737-700", "4A", "Economy", "Leisure", "San Diego spring break"],
  ["2026-03-14", "Flight", "PHX", "SAN", "08:30", "09:40", "Southwest", "WN 1204", "Boeing 737 MAX 8", "6F", "Economy", "Leisure", "San Diego spring break"],
  ["2026-03-18", "Flight", "SAN", "ELP", "15:10", "18:25", "Southwest", "WN 3310", "Boeing 737-800", "11C", "Economy", "Leisure", "San Diego spring break"],
  ["2026-04-02", "Flight", "ELP", "AUS", "11:20", "14:05", "Southwest", "WN 908", "Boeing 737-700", "3C", "Economy", "Business", "Austin workshop"],
  ["2026-04-05", "Flight", "AUS", "ELP", "19:05", "19:55", "Southwest", "WN 909", "Boeing 737-700", "7A", "Economy", "Business", "Austin workshop"],
  ["2026-05-20", "Flight", "ELP", "DFW", "11:30", "14:20", "American Airlines", "AA 2402", "Airbus A321", "6A", "Economy", "Leisure", "Europe summer"],
  ["2026-05-20", "Flight", "DFW", "MAD", "17:35", "09:20", "American Airlines", "AA 36", "Boeing 787-9", "21A", "Premium Economy", "Leisure", "Europe summer", "Red-eye over the Atlantic"],
  ["2026-05-24", "Train", "Madrid, Spain", "Barcelona, Spain", "10:00", "12:30", "Renfe", "AVE 3101", "AVE S-103", "Coach 4, 7B", "Standard", "Leisure", "Europe summer"],
  ["2026-05-27", "Flight", "BCN", "FCO", "09:15", "11:00", "Vueling", "VY 6104", "Airbus A320", "18F", "Economy", "Leisure", "Europe summer"],
  ["2026-05-30", "Train", "Rome, Italy", "Florence, Italy", "08:40", "10:15", "Trenitalia", "FR 9515", "Frecciarossa 1000", "Coach 6, 9D", "Standard", "Leisure", "Europe summer"],
  ["2026-06-01", "Train", "Florence, Italy", "Rome, Italy", "17:10", "18:45", "Trenitalia", "FR 9544", "Frecciarossa 1000", "Coach 3, 2A", "Standard", "Leisure", "Europe summer"],
  ["2026-06-02", "Flight", "FCO", "CDG", "07:05", "09:15", "Air France", "AF 1105", "Airbus A320", "24A", "Economy", "Leisure", "Europe summer"],
  ["2026-06-05", "Flight", "CDG", "DFW", "10:25", "14:05", "American Airlines", "AA 47", "Boeing 777-200", "30H", "Economy", "Leisure", "Europe summer"],
  ["2026-06-05", "Flight", "DFW", "ELP", "17:40", "18:35", "American Airlines", "AA 2620", "Airbus A321", "9F", "Economy", "Leisure", "Europe summer"],
  ["2026-06-20", "Bus", "El Paso, TX", "Chihuahua, Mexico", "08:00", "13:30", "Omnibus de México", "", "Coach bus", "14", "", "Family", "Chihuahua visit"],
  ["2026-06-23", "Bus", "Chihuahua, Mexico", "El Paso, TX", "09:00", "14:45", "Omnibus de México", "", "Coach bus", "22", "", "Family", "Chihuahua visit"],
  ["2026-07-10", "Flight", "ELP", "IAH", "06:10", "09:15", "United", "UA 1529", "Boeing 737-900", "19A", "Economy", "Leisure", "Peru & Colombia"],
  ["2026-07-10", "Flight", "IAH", "LIM", "10:45", "18:40", "United", "UA 854", "Boeing 767-300", "34K", "Economy", "Leisure", "Peru & Colombia"],
  ["2026-07-13", "Flight", "LIM", "CUZ", "06:30", "07:55", "LATAM", "LA 2021", "Airbus A320", "12A", "Economy", "Leisure", "Peru & Colombia"],
  ["2026-07-16", "Bus", "Cusco, Peru", "Puno", "07:00", "17:00", "Inka Express", "", "Coach bus", "5", "", "Leisure", "Peru & Colombia", "Scenic route via La Raya pass"],
  ["2026-07-18", "Bus", "Puno", "Arequipa, Peru", "08:00", "14:00", "Cruz del Sur", "", "Coach bus", "9", "", "Leisure", "Peru & Colombia"],
  ["2026-07-20", "Flight", "AQP", "LIM", "09:10", "10:40", "LATAM", "LA 2112", "Airbus A320", "7C", "Economy", "Leisure", "Peru & Colombia"],
  ["2026-07-20", "Flight", "LIM", "BOG", "13:20", "16:30", "Avianca", "AV 46", "Airbus A320neo", "15F", "Economy", "Leisure", "Peru & Colombia"],
  ["2026-07-24", "Flight", "BOG", "IAH", "07:25", "12:40", "United", "UA 1007", "Boeing 737 MAX 9", "26D", "Economy", "Leisure", "Peru & Colombia"],
  ["2026-07-24", "Flight", "IAH", "ELP", "15:05", "16:15", "United", "UA 2160", "Boeing 737-800", "11A", "Economy", "Leisure", "Peru & Colombia"],
  ["2026-08-08", "Car", "El Paso, TX", "Santa Fe, NM", "07:00", "12:15", "", "", "Personal car", "", "", "Leisure", "Santa Fe weekend"],
  ["2026-08-10", "Car", "Santa Fe, NM", "El Paso, TX", "15:00", "20:10", "", "", "Personal car", "", "", "Leisure", "Santa Fe weekend"],
  ["2026-09-17", "Flight", "ELP", "DEN", "07:00", "08:40", "United", "UA 389", "Airbus A320", "10A", "Economy", "Business", "Seattle summit"],
  ["2026-09-17", "Flight", "DEN", "SEA", "10:05", "11:55", "United", "UA 1186", "Boeing 737-900", "20F", "Economy", "Business", "Seattle summit"],
  ["2026-09-20", "Flight", "SEA", "PHX", "12:30", "16:25", "Alaska Airlines", "AS 602", "Boeing 737-900", "16C", "Economy", "Business", "Seattle summit"],
  ["2026-09-20", "Flight", "PHX", "ELP", "17:40", "20:10", "Southwest", "WN 2714", "Boeing 737-700", "5D", "Economy", "Business", "Seattle summit"],
  ["2026-10-08", "Car", "El Paso, TX", "Ciudad Juárez, Mexico", "08:00", "08:45", "", "", "Rideshare", "", "", "Leisure", "Mexico City"],
  ["2026-10-08", "Flight", "CJS", "MEX", "11:10", "13:20", "Volaris", "Y4 841", "Airbus A320neo", "3F", "Economy", "Leisure", "Mexico City"],
  ["2026-10-12", "Flight", "MEX", "CJS", "18:00", "20:15", "Volaris", "Y4 842", "Airbus A320neo", "12A", "Economy", "Leisure", "Mexico City"],
  ["2026-10-12", "Car", "Ciudad Juárez, Mexico", "El Paso, TX", "20:45", "21:40", "", "", "Rideshare", "", "", "Leisure", "Mexico City"],
  ["2026-11-04", "Flight", "ELP", "ATL", "12:15", "17:35", "Delta", "DL 1530", "Boeing 737-900", "24C", "Economy", "Business", "Orlando meeting"],
  ["2026-11-04", "Flight", "ATL", "MCO", "19:00", "20:35", "Delta", "DL 2216", "Airbus A321", "18A", "Economy", "Business", "Orlando meeting"],
  ["2026-11-08", "Flight", "MCO", "ATL", "10:00", "11:40", "Delta", "DL 1101", "Airbus A321", "21C", "Economy", "Business", "Orlando meeting"],
  ["2026-11-08", "Flight", "ATL", "ELP", "13:05", "14:45", "Delta", "DL 1531", "Boeing 737-900", "8F", "Comfort+", "Business", "Orlando meeting"],
  ["2026-11-25", "Car", "El Paso, TX", "Albuquerque, NM", "08:00", "12:25", "", "", "Personal car", "", "", "Family", "Thanksgiving"],
  ["2026-11-29", "Car", "Albuquerque, NM", "El Paso, TX", "12:00", "16:30", "", "", "Personal car", "", "", "Family", "Thanksgiving"],
];

/** Puno has no airport with that city name in the dataset, so it shows off the Lat/Lon columns. */
const COORDS: Record<string, [number, number]> = { Puno: [-15.8402, -70.0219] };

export function sampleInputs(): TripInput[] {
  return ROWS.map(([date, mode, from, to, departTime, arriveTime, carrier, number, vehicle, seat, cabin, purpose, tripName, notes]) => ({
    date,
    mode,
    from,
    to,
    departTime,
    arriveTime,
    carrier,
    number,
    vehicle,
    seat,
    cabin,
    purpose,
    tripName,
    notes,
    fromLat: COORDS[from]?.[0],
    fromLon: COORDS[from]?.[1],
    toLat: COORDS[to]?.[0],
    toLon: COORDS[to]?.[1],
  }));
}
