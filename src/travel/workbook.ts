import type { TripInput } from "./importer";
import { MODE_LABEL, type Trip } from "./types";

interface Col {
  header: string;
  key: keyof TripInput;
  width: number;
  required?: boolean;
  help: string;
  example: string;
}

export const COLUMNS: Col[] = [
  { header: "Date", key: "date", width: 13, required: true, help: "Day the trip started. Any Excel date, or YYYY-MM-DD.", example: "2026-05-20" },
  { header: "Mode", key: "mode", width: 10, help: "Flight, Bus, Car, Train, Boat or Other. Blank = Flight.", example: "Flight" },
  { header: "From", key: "from", width: 20, required: true, help: "Airport code (ELP), ICAO code (KELP), or city (\"El Paso, TX\", \"Cusco, Peru\").", example: "DFW" },
  { header: "To", key: "to", width: 20, required: true, help: "Same formats as From.", example: "MAD" },
  { header: "Departure Time", key: "departTime", width: 15, help: "Local time, e.g. 17:35 or 5:35 PM.", example: "17:35" },
  { header: "Arrival Time", key: "arriveTime", width: 13, help: "Local time at the destination.", example: "09:20" },
  { header: "Carrier", key: "carrier", width: 20, help: "Airline, bus line, rail operator, rental company…", example: "American Airlines" },
  { header: "Flight / Route #", key: "number", width: 15, help: "Flight number, train number or route.", example: "AA 36" },
  { header: "Aircraft / Vehicle", key: "vehicle", width: 18, help: "Aircraft type or vehicle.", example: "Boeing 787-9" },
  { header: "Seat", key: "seat", width: 8, help: "Seat assignment.", example: "21A" },
  { header: "Class", key: "cabin", width: 16, help: "Economy, Premium Economy, Business, First…", example: "Premium Economy" },
  { header: "Tail", key: "tail", width: 12, help: "Aircraft registration, when you have it.", example: "N12345" },
  { header: "Distance (mi)", key: "distance", width: 13, help: "Optional. Straight-line miles. Calculated from the map when blank (roads add ~25%).", example: "" },
  { header: "Tracked miles", key: "trackedMi", width: 14, help: "Optional. Miles actually flown, when that differs from the straight line.", example: "" },
  { header: "Duration (h:mm)", key: "duration", width: 15, help: "Optional. Gate-to-gate time, e.g. 9:45 or 585 (minutes). Estimated when blank.", example: "" },
  { header: "Airborne (min)", key: "airborneMin", width: 14, help: "Optional. Wheels up to wheels down, in minutes.", example: "" },
  { header: "Taxi-out (min)", key: "taxiOutMin", width: 14, help: "Optional. Minutes from gate to takeoff.", example: "" },
  { header: "Taxi-in (min)", key: "taxiInMin", width: 13, help: "Optional. Minutes from landing to the gate.", example: "" },
  { header: "Dep. delay (min)", key: "depDelayMin", width: 16, help: "Optional. Minutes late leaving the gate. Negative means early.", example: "" },
  { header: "Arr. delay (min)", key: "arrDelayMin", width: 16, help: "Optional. Minutes late at the arrival gate. 15 or more counts as late.", example: "" },
  { header: "Filed altitude (ft)", key: "altitudeFt", width: 16, help: "Optional.", example: "" },
  { header: "Filed speed (mph)", key: "speedMph", width: 15, help: "Optional.", example: "" },
  { header: "Award miles", key: "awardMiles", width: 13, help: "Optional. Redeemable miles credited for the flight.", example: "" },
  { header: "Loyalty points", key: "loyaltyPoints", width: 14, help: "Optional.", example: "" },
  { header: "Million miler miles", key: "millionMiler", width: 18, help: "Optional. Miles that count toward million miler status.", example: "" },
  { header: "Carrier delay (min)", key: "delayCarrierMin", width: 18, help: "Optional. Delay minutes the airline was charged.", example: "" },
  { header: "Weather delay (min)", key: "delayWeatherMin", width: 18, help: "Optional.", example: "" },
  { header: "NAS delay (min)", key: "delayNasMin", width: 16, help: "Optional. Airspace and airport delay minutes.", example: "" },
  { header: "Security delay (min)", key: "delaySecurityMin", width: 18, help: "Optional.", example: "" },
  { header: "Late aircraft (min)", key: "delayLateAircraftMin", width: 18, help: "Optional. Delay minutes from the inbound aircraft.", example: "" },
  { header: "Purpose", key: "purpose", width: 12, help: "Business, Leisure, Family…", example: "Leisure" },
  { header: "Trip Name", key: "tripName", width: 20, help: "Groups legs into one trip, e.g. \"Europe summer\". A column named Attachment is read the same way.", example: "Europe summer" },
  { header: "Notes", key: "notes", width: 28, help: "Anything worth remembering.", example: "Red-eye over the Atlantic" },
  { header: "From Lat", key: "fromLat", width: 10, help: "Optional. Coordinates for places that aren't airports or cities in the list.", example: "" },
  { header: "From Lon", key: "fromLon", width: 10, help: "Optional.", example: "" },
  { header: "To Lat", key: "toLat", width: 10, help: "Optional.", example: "" },
  { header: "To Lon", key: "toLon", width: 10, help: "Optional.", example: "" },
];

const fmtDuration = (m: number) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`;

/** Stops a cell that starts with =, +, -, or @ from being treated as a formula in Excel or CSV. */
export function excelSafe(value: unknown): unknown {
  if (typeof value !== "string") return value;
  return /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
}

function tripToRow(t: Trip): Record<string, unknown> {
  const isCoord = (raw: string, p: Trip["from"]) => raw === p.name && raw === p.code && !/^[A-Z]{3,4}$/.test(raw);
  const row: Record<string, unknown> = {
    date: t.date,
    mode: MODE_LABEL[t.mode].split(" ")[0],
    from: t.fromRaw,
    to: t.toRaw,
    departTime: t.departTime ?? "",
    arriveTime: t.arriveTime ?? "",
    carrier: t.carrier ?? "",
    number: t.number ?? "",
    vehicle: t.vehicle ?? "",
    tail: t.tail ?? "",
    seat: t.seat ?? "",
    cabin: t.cabin ?? "",
    distance: t.distanceGiven ? t.distanceMi : "",
    trackedMi: t.trackedMi ?? "",
    duration: t.durationGiven ? fmtDuration(t.durationMin) : "",
    airborneMin: t.airborneMin ?? "",
    taxiOutMin: t.taxiOutMin ?? "",
    taxiInMin: t.taxiInMin ?? "",
    depDelayMin: t.depDelayMin ?? "",
    arrDelayMin: t.arrDelayMin ?? "",
    altitudeFt: t.altitudeFt ?? "",
    speedMph: t.speedMph ?? "",
    awardMiles: t.awardMiles ?? "",
    loyaltyPoints: t.loyaltyPoints ?? "",
    millionMiler: t.millionMiler ?? "",
    delayCarrierMin: t.delayCarrierMin ?? "",
    delayWeatherMin: t.delayWeatherMin ?? "",
    delayNasMin: t.delayNasMin ?? "",
    delaySecurityMin: t.delaySecurityMin ?? "",
    delayLateAircraftMin: t.delayLateAircraftMin ?? "",
    purpose: t.purpose ?? "",
    tripName: t.tripName ?? "",
    notes: t.notes ?? "",
    // Keep coordinates for places that were only resolvable by lat/lon.
    fromLat: isCoord(t.fromRaw, t.from) ? t.from.lat : "",
    fromLon: isCoord(t.fromRaw, t.from) ? t.from.lon : "",
    toLat: isCoord(t.toRaw, t.to) ? t.to.lat : "",
    toLon: isCoord(t.toRaw, t.to) ? t.to.lon : "",
  };
  for (const key of Object.keys(row)) row[key] = excelSafe(row[key]);
  return row;
}

function csvCell(value: unknown): string {
  const s = value == null ? "" : String(value);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** CSV of the trip sheet, using the same columns as the Excel template. */
export function tripsToCsv(trips: Trip[]): string {
  const header = COLUMNS.map((c) => csvCell(c.header)).join(",");
  const lines = trips.map((t) => {
    const row = tripToRow(t);
    return COLUMNS.map((c) => csvCell(row[c.key])).join(",");
  });
  return [header, ...lines].join("\r\n");
}

function download(buf: ArrayBuffer, filename: string): void {
  const blob = new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/**
 * Builds a workbook with a "Trips" sheet (header + rows, Mode dropdown) and an "Instructions" sheet.
 * With no trips it writes three greyed example rows, which is the downloadable template.
 */
export async function downloadWorkbook(trips: Trip[] | null, filename: string, settings?: unknown): Promise<void> {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = "Travel Wrap-Up";
  const ws = wb.addWorksheet("Trips", { views: [{ state: "frozen", ySplit: 1 }] });
  ws.columns = COLUMNS.map((c) => ({ header: c.required ? `${c.header} *` : c.header, key: c.key, width: c.width }));
  const header = ws.getRow(1);
  header.font = { bold: true, color: { argb: "FFFFFFFF" } };
  header.height = 22;
  header.alignment = { vertical: "middle" };
  COLUMNS.forEach((c, i) => {
    header.getCell(i + 1).fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: c.required ? "FFE8590C" : "FF1B3A6E" },
    };
    header.getCell(i + 1).note = c.help;
  });

  const rows: Record<string, unknown>[] = trips
    ? trips.map(tripToRow)
    : [
        Object.fromEntries(COLUMNS.map((c) => [c.key, c.example])),
        { date: "2026-05-24", mode: "Train", from: "Madrid, Spain", to: "Barcelona, Spain", departTime: "10:00", arriveTime: "12:30", carrier: "Renfe", tripName: "Europe summer" },
        { date: "2026-07-16", mode: "Bus", from: "Cusco, Peru", to: "Puno", toLat: -15.8402, toLon: -70.0219, carrier: "Inka Express", tripName: "Peru" },
      ];
  for (const r of rows) {
    const row = ws.addRow(r);
    if (!trips) row.font = { italic: true, color: { argb: "FF888888" } };
  }
  // Mode dropdown for plenty of rows.
  const modeCol = COLUMNS.findIndex((c) => c.key === "mode") + 1;
  const last = Math.max(rows.length + 1, 500);
  for (let r = 2; r <= last; r++) {
    ws.getCell(r, modeCol).dataValidation = {
      type: "list",
      allowBlank: true,
      formulae: ['"Flight,Bus,Car,Train,Boat,Other"'],
    };
  }

  const info = wb.addWorksheet("Instructions");
  info.columns = [
    { header: "Column", key: "col", width: 20 },
    { header: "Required?", key: "req", width: 11 },
    { header: "What to put here", key: "help", width: 90 },
  ];
  info.getRow(1).font = { bold: true };
  for (const c of COLUMNS) info.addRow({ col: c.header, req: c.required ? "Yes" : "", help: c.help });
  info.addRow({});
  info.addRow({ col: "Tips", help: "One row per leg. A connection (ELP → DFW → MAD) is two rows." });
  info.addRow({ help: trips ? "" : "The grey rows on the Trips sheet are examples — delete them before you import." });
  info.addRow({ help: "Only Date, From and To are required. Everything else makes the wrap-up richer." });
  info.addRow({ help: "You can also import a CSV with the same column headers." });

  if (trips && settings) {
    // One JSON cell restores every choice; the rows under it are there for people reading the sheet.
    const ws2 = wb.addWorksheet("Settings");
    ws2.columns = [{ width: 22 }, { width: 60 }];
    ws2.addRow([JSON.stringify(settings)]);
    ws2.getRow(1).hidden = true;
    ws2.addRow(["Setting", "Value"]).font = { bold: true };
    for (const [k, v] of Object.entries(settings as Record<string, unknown>)) {
      if (v == null) continue;
      ws2.addRow([k, excelSafe(typeof v === "object" ? JSON.stringify(v) : String(v)) as string]);
    }
    ws2.addRow([]);
    ws2.addRow(["", "Import this workbook to bring back these trips with the same choices."]);
  }

  const buf = await wb.xlsx.writeBuffer();
  download(buf as ArrayBuffer, filename);
}
