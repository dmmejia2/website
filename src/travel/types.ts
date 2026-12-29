export type Mode = "flight" | "bus" | "car" | "train" | "boat" | "other";

export const MODES: Mode[] = ["flight", "bus", "car", "train", "boat", "other"];

export const MODE_LABEL: Record<Mode, string> = {
  flight: "Flight",
  bus: "Bus",
  car: "Car",
  train: "Train",
  boat: "Boat / Ferry",
  other: "Other",
};

export interface Place {
  /** Short label used on the map, e.g. "ELP" or "Cusco". */
  code: string;
  name: string;
  city: string;
  country: string;
  countryCode: string;
  continent: string;
  lat: number;
  lon: number;
  /** Nearest airport code, used as a compact label for city/coordinate places. */
  iata?: string;
}

/** Compact label: the place code when it's short, otherwise its nearest airport code. */
export const shortCode = (p: Place) => (p.code.length <= 4 ? p.code : (p.iata ?? p.code.slice(0, 3).toUpperCase()));

export interface Trip {
  id: string;
  mode: Mode;
  /** Local calendar date, YYYY-MM-DD. */
  date: string;
  departTime?: string;
  arriveTime?: string;
  from: Place;
  to: Place;
  /** Raw text as entered, for export round-trips. */
  fromRaw: string;
  toRaw: string;
  carrier?: string;
  number?: string;
  vehicle?: string;
  seat?: string;
  cabin?: string;
  purpose?: string;
  tripName?: string;
  notes?: string;
  distanceMi: number;
  distanceGiven: boolean;
  durationMin: number;
  durationGiven: boolean;
  /** Registration, when the sheet has one. */
  tail?: string;
  /** Wheels-up to wheels-down, minutes. */
  airborneMin?: number;
  taxiOutMin?: number;
  taxiInMin?: number;
  /** Minutes late at the gate. Negative means early. */
  depDelayMin?: number;
  arrDelayMin?: number;
  /** Miles actually flown, when the sheet separates them from the straight-line distance. */
  trackedMi?: number;
  altitudeFt?: number;
  speedMph?: number;
  awardMiles?: number;
  loyaltyPoints?: number;
  millionMiler?: number;
  delayCarrierMin?: number;
  delayWeatherMin?: number;
  delayNasMin?: number;
  delaySecurityMin?: number;
  delayLateAircraftMin?: number;
}

export interface RowIssue {
  row: number;
  message: string;
}
