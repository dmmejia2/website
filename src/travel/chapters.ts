import type { Length } from "./renderer";

/** Every chapter the wrap-up videos can show, with the Length presets that include it by default. */
export const FUSION_CHAPTERS: { id: string; label: string; presets: Length[] }[] = [
  { id: "intro", label: "Intro", presets: ["short", "standard", "long"] },
  { id: "journey", label: "Journey (map)", presets: ["short", "standard", "long"] },
  { id: "distance", label: "Distance odometer", presets: ["short", "standard", "long"] },
  { id: "time", label: "Time in transit", presets: ["standard", "long"] },
  { id: "passport", label: "Passport stamps", presets: ["short", "standard", "long"] },
  { id: "departures", label: "Departure board", presets: ["short", "standard", "long"] },
  { id: "route", label: "Top route", presets: ["standard", "long"] },
  { id: "longest", label: "Longest trip", presets: ["standard", "long"] },
  { id: "calendar", label: "Busiest month", presets: ["standard", "long"] },
  { id: "carriers", label: "Carriers", presets: ["standard", "long"] },
  { id: "compass", label: "Farthest & compass", presets: ["long"] },
  { id: "facts", label: "Fast facts receipt", presets: ["long"] },
  { id: "persona", label: "Travel personality", presets: ["short", "standard", "long"] },
  { id: "summary", label: "Summary card", presets: ["short", "standard", "long"] },
  { id: "passport_page", label: "Passport page", presets: ["standard", "long"] },
];

/** Globe slide ids, mapped onto the shared chapter list. */
export const GLOBE_SLIDE_CHAPTER: Record<string, string> = {
  miles: "distance",
  time: "time",
  places: "passport",
  airport: "departures",
  route: "route",
  longest: "longest",
  month: "calendar",
  farthest: "compass",
  carrier: "carriers",
  facts: "facts",
  persona: "persona",
};

export function chapterEnabled(id: string, length: Length, chapters?: Record<string, boolean> | null): boolean {
  if (chapters && typeof chapters[id] === "boolean") return chapters[id];
  return FUSION_CHAPTERS.find((c) => c.id === id)?.presets.includes(length) ?? true;
}

/** How long a chapter runs compared with its normal length. 1 is the usual timing. */
export const CHAPTER_HOLDS = [0.7, 1, 1.5] as const;
export type ChapterHold = (typeof CHAPTER_HOLDS)[number];

export function chapterHold(id: string, holds?: Record<string, number> | null): number {
  const v = holds?.[id];
  return v === 0.7 || v === 1.5 ? v : 1;
}
