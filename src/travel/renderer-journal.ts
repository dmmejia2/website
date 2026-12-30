/**
 * Version B video style: a paper travel journal. Flat vintage map, a boarding pass per leg,
 * passport stamps, a split-flap departure board, a receipt of fast facts and a luggage tag.
 */
import { geoGraticule10, geoNaturalEarth1, geoPath, type GeoProjection } from "d3-geo";
import { airlineAccent, airlineLogoWidth, drawAirlineLogo } from "./airlines";
import { chapterEnabled, chapterHold } from "./chapters";
import { drawAirliner, drawCoach, drawTrain, flightAlong, flightLift, FLIGHT_PHASE_LABEL, ICONS, phaseFromProgress, type CameraMode, type Length, type MapData } from "./renderer";
import { DEFAULT_RECEIPT, resolveFacts } from "./facts";
import { dist, fmtDate, fmtHours, fmtInt, MONTHS, unitWords, type WrapStats } from "./stats";
import { MODE_LABEL, shortCode, type Mode, type Place, type Trip } from "./types";

export interface JournalOptions {
  width: number;
  height: number;
  length: Length;
  name: string;
  pace: number;
  camera?: CameraMode;
  chapters?: Record<string, boolean>;
  /** Chapter id → length multiplier. 0.7 is shorter, 1.5 is longer. */
  chapterHolds?: Record<string, number>;
  showPass?: boolean;
  showHeader?: boolean;
  showLogos?: boolean;
  showPhase?: boolean;
  showLabels?: boolean;
  showPastRoutes?: boolean;
  tagline?: string;
  /** Fact ids for the receipt slide, in order. */
  facts?: string[];
  /** Trips from every loaded year, for facts that compare against earlier travel. */
  allTrips?: Trip[];
}

export const PAPER = "#F2EADA";
const PAPER_2 = "#E6D9BE";
const CARD = "#FFFBF2";
export const INK = "#1B2340";
const MUTED = "#6E6A72";
const RED = "#E4572E";
const MUSTARD = "#E9A23B";
const TEAL = "#2A9D8F";
const SKY = "#3A6EA5";
const PLUM = "#8E5572";

export const J_MODE_COLOR: Record<Mode, string> = {
  flight: RED,
  train: TEAL,
  bus: MUSTARD,
  car: SKY,
  boat: PLUM,
  other: MUTED,
};

const SERIF = "Fraunces, Georgia, 'Times New Roman', serif";
const MONO = "'DM Mono', ui-monospace, Menlo, monospace";
const SANS = "'DM Sans', system-ui, sans-serif";

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const easeOut = (t: number) => 1 - (1 - t) ** 3;
const easeOutBack = (t: number) => 1 + 2.5 * (t - 1) ** 3 + 1.5 * (t - 1) ** 2;

function seeded(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}
const hash = (str: string) => [...str].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);

interface TextOpts {
  family?: string;
  weight?: number;
  size: number;
  color?: string;
  align?: CanvasTextAlign;
  maxW?: number;
  alpha?: number;
  spacing?: number;
  italic?: boolean;
  halo?: string;
}

function setFont(ctx: CanvasRenderingContext2D, o: TextOpts, size: number) {
  ctx.font = `${o.italic ? "italic " : ""}${o.weight ?? 500} ${Math.round(size)}px ${o.family ?? SANS}`;
}

function txt(ctx: CanvasRenderingContext2D, s: string, x: number, y: number, o: TextOpts): number {
  let size = o.size;
  ctx.save();
  if ("letterSpacing" in ctx) (ctx as unknown as { letterSpacing: string }).letterSpacing = `${o.spacing ?? 0}px`;
  setFont(ctx, o, size);
  if (o.maxW) {
    const w = ctx.measureText(s).width;
    if (w > o.maxW) {
      size = Math.max(10, size * (o.maxW / w));
      setFont(ctx, o, size);
    }
  }
  ctx.textAlign = o.align ?? "left";
  ctx.textBaseline = "alphabetic";
  ctx.globalAlpha *= o.alpha ?? 1;
  if (o.halo) {
    ctx.strokeStyle = o.halo;
    ctx.lineWidth = size * 0.28;
    ctx.lineJoin = "round";
    ctx.strokeText(s, x, y);
  }
  ctx.fillStyle = o.color ?? INK;
  ctx.fillText(s, x, y);
  ctx.restore();
  return size;
}

function rrect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

const iconCache = new Map<Mode, Path2D>();
function drawIcon(ctx: CanvasRenderingContext2D, mode: Mode, x: number, y: number, size: number, color: string, rot = 0) {
  let p = iconCache.get(mode);
  if (!p) {
    p = new Path2D(ICONS[mode]);
    iconCache.set(mode, p);
  }
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.scale(size / 24, size / 24);
  ctx.translate(-12, -12);
  ctx.fillStyle = color;
  ctx.fill(p, "evenodd");
  ctx.restore();
}

function barcode(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, seed: number, color = INK, vertical = false) {
  const rnd = seeded(seed);
  ctx.save();
  ctx.fillStyle = color;
  let p = 0;
  const len = vertical ? h : w;
  while (p < len) {
    const bw = (1 + Math.floor(rnd() * 4)) * (len / 120);
    if (rnd() > 0.35) {
      if (vertical) ctx.fillRect(x, y + p, w, bw);
      else ctx.fillRect(x + p, y, bw, h);
    }
    p += bw + len / 160;
  }
  ctx.restore();
}

/** A rubber passport stamp: double ring, a big middle word and small top/bottom lines. */
function stamp(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  color: string,
  lines: { top: string; mid: string; bottom: string },
  rot: number,
  appear: number,
  shape: "circle" | "rect" = "circle"
) {
  if (appear <= 0) return;
  const k = (appear < 1 ? lerp(1.7, 1, easeOut(appear)) : 1) * (shape === "rect" ? 0.8 : 1);
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.scale(k, k);
  ctx.globalAlpha *= clamp(appear * 1.6) * 0.88;
  ctx.strokeStyle = color;
  ctx.lineWidth = r * 0.06;
  if (shape === "circle") {
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.lineWidth = r * 0.025;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.86, 0, Math.PI * 2);
    ctx.stroke();
  } else {
    rrect(ctx, -r * 1.25, -r * 0.8, r * 2.5, r * 1.6, r * 0.12);
    ctx.stroke();
    ctx.lineWidth = r * 0.025;
    rrect(ctx, -r * 1.15, -r * 0.7, r * 2.3, r * 1.4, r * 0.08);
    ctx.stroke();
  }
  const innerW = shape === "circle" ? r * 1.45 : r * 2.1;
  txt(ctx, lines.top, 0, -r * 0.36, { family: MONO, weight: 500, size: r * 0.2, color, align: "center", maxW: innerW * 0.8, spacing: r * 0.02 });
  txt(ctx, lines.mid, 0, r * 0.14, { family: SERIF, weight: 900, size: r * 0.42, color, align: "center", maxW: innerW });
  txt(ctx, lines.bottom, 0, r * 0.5, { family: MONO, weight: 500, size: r * 0.18, color, align: "center", maxW: innerW * 0.8 });
  ctx.restore();
}

/* ------------------------------------------------------------------ */
/* Flat base map, built once as Path2D in 1000×520 "base units"        */
/* ------------------------------------------------------------------ */

interface BaseMap {
  proj: GeoProjection;
  land: Path2D;
  borders: Path2D;
  grat: Path2D;
  sphere: Path2D;
}
let baseCache: { map: MapData; base: BaseMap } | null = null;
function baseMap(map: MapData): BaseMap {
  if (baseCache?.map === map) return baseCache.base;
  const proj = geoNaturalEarth1().fitExtent(
    [
      [0, 0],
      [1000, 520],
    ],
    { type: "Sphere" }
  );
  const p = geoPath(proj);
  const base = {
    proj,
    land: new Path2D(p(map.land) ?? ""),
    borders: new Path2D(p(map.borders) ?? ""),
    grat: new Path2D(p(geoGraticule10()) ?? ""),
    sphere: new Path2D(p({ type: "Sphere" }) ?? ""),
  };
  baseCache = { map, base };
  return base;
}

/* ------------------------------------------------------------------ */

interface Cam {
  x: number;
  y: number;
  logK: number;
}

interface Leg {
  trip: Trip;
  start: number;
  dur: number;
  p0: [number, number];
  p1: [number, number];
  p2: [number, number];
  cam: Cam;
  milesBefore: number;
  countriesBefore: number;
}

interface Chapter {
  label: string;
  start: number;
  dur: number;
  hold: number;
  draw: (ctx: CanvasRenderingContext2D, local: number, dur: number) => void;
}

export class JournalRenderer {
  readonly W: number;
  readonly H: number;
  readonly duration: number;
  private s: number;
  private tall: boolean;
  private chaptersList: Chapter[] = [];
  private legs: Leg[] = [];
  private legTime = 0;
  private overviewDur = 2.4;
  private base: BaseMap;
  // Journey layout.
  private headerH: number;
  private passY: number;
  private passH: number;
  private view: { cx: number; cy: number; w: number; h: number };

  constructor(
    private stats: WrapStats,
    map: MapData,
    private opts: JournalOptions
  ) {
    this.W = opts.width;
    this.H = opts.height;
    this.s = this.W / 1080;
    this.tall = this.H / this.W > 1.45;
    this.base = baseMap(map);
    const s = this.s;
    const ratio = this.H / this.W;
    this.headerH = this.tall ? 300 * s : 170 * s;
    this.passH = this.tall ? 470 * s : ratio > 1.15 ? 330 * s : 270 * s;
    this.passY = this.H - this.passH - (this.tall ? 150 * s : 36 * s);
    this.view = {
      cx: this.W / 2,
      cy: (this.headerH + this.passY) / 2,
      w: this.W - 140 * s,
      h: this.passY - this.headerH - 60 * s,
    };
    this.buildLegs();
    this.duration = this.buildChapters();
  }

  get chapters(): { label: string; start: number }[] {
    return this.chaptersList.map((c) => ({ label: c.label, start: c.start }));
  }

  get posterTime(): number {
    return this.duration - 0.05;
  }

  /** Draw the Fast facts receipt fully printed, even when that chapter is off. */
  renderReceipt(ctx: CanvasRenderingContext2D): void {
    this.slideReceipt(ctx, 4, 4);
  }

  /** Video time at which a given trip's leg is mid-way, or null when it isn't in this edition. */
  legStart(tripId: string): number | null {
    const leg = this.legs.find((l) => l.trip.id === tripId);
    const journey = this.chaptersList.find((c) => c.label === "Journey");
    return leg && journey ? journey.start + leg.start + leg.dur * 0.55 : null;
  }

  /* ---------------- Geometry ---------------- */

  private pt(p: Place): [number, number] {
    return this.base.proj([p.lon, p.lat]) as [number, number];
  }

  private K(cam: Cam) {
    return Math.exp(cam.logK);
  }

  private toScreen(cam: Cam, p: [number, number]): [number, number] {
    const k = this.K(cam);
    return [this.view.cx + (p[0] - cam.x) * k, this.view.cy + (p[1] - cam.y) * k];
  }

  private camFit(points: [number, number][], padFrac = 0.18): Cam {
    let x0 = Infinity,
      y0 = Infinity,
      x1 = -Infinity,
      y1 = -Infinity;
    for (const [x, y] of points) {
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
    }
    const bw = Math.max(x1 - x0, 1.5);
    const bh = Math.max(y1 - y0, 1.5);
    const kWorld = this.view.w / 1000;
    const k = Math.min((this.view.w * (1 - padFrac)) / bw, (this.view.h * (1 - padFrac)) / bh);
    return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, logK: Math.log(clamp(k, kWorld * 0.95, kWorld * 16)) };
  }

  private flyTo(a: Cam, b: Cam, t: number): Cam {
    const dx = Math.abs(b.x - a.x);
    const dy = Math.abs(b.y - a.y);
    const kBoth = Math.min((this.view.w * 0.85) / (dx + 2), (this.view.h * 0.85) / (dy + 2));
    const dip = Math.max(0, Math.min(a.logK, b.logK) - Math.log(kBoth));
    return { x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), logK: lerp(a.logK, b.logK, t) - dip * Math.sin(Math.PI * t) };
  }

  private bez(l: Leg, t: number): [number, number] {
    const u = 1 - t;
    return [u * u * l.p0[0] + 2 * u * t * l.p1[0] + t * t * l.p2[0], u * u * l.p0[1] + 2 * u * t * l.p1[1] + t * t * l.p2[1]];
  }

  private buildLegs() {
    const trips = this.stats.trips;
    const target = { short: 11, standard: 20, long: 34 }[this.opts.length] / this.opts.pace;
    const weights = trips.map((t) => 0.6 + Math.sqrt(t.distanceMi / 800));
    const sum = weights.reduce((a, b) => a + b, 0) || 1;
    const maxLeg = 3.4 / this.opts.pace;
    const durs = weights.map((w) => Math.min(maxLeg, (w / sum) * target));
    let clock = 0.8;
    let miles = 0;
    const countries = new Set<string>();
    this.legs = trips.map((trip, i) => {
      const p0 = this.pt(trip.from);
      const p2 = this.pt(trip.to);
      const dx = p2[0] - p0[0];
      const dy = p2[1] - p0[1];
      const len = Math.hypot(dx, dy);
      // Bow the curve "up" (north) like a classic route map.
      let nx = -dy / (len || 1);
      let ny = dx / (len || 1);
      if (ny > 0) {
        nx = -nx;
        ny = -ny;
      }
      const bow = trip.mode === "flight" ? 0.22 : 0.07;
      const p1: [number, number] = [(p0[0] + p2[0]) / 2 + nx * len * bow, (p0[1] + p2[1]) / 2 + ny * len * bow];
      const countriesBefore = countries.size;
      countries.add(trip.from.country);
      countries.add(trip.to.country);
      const leg: Leg = { trip, start: clock, dur: durs[i], p0, p1, p2, cam: this.camFit([p0, p1, p2], 0.3), milesBefore: miles, countriesBefore };
      clock += durs[i];
      miles += trip.distanceMi;
      return leg;
    });
    this.legTime = clock;
  }

  /* ---------------- Chapters ---------------- */

  private buildChapters(): number {
    const st = this.stats;
    const L = this.opts.length;
    const slideDur = L === "long" ? 3.4 : 3.1;
    const list: Omit<Chapter, "start">[] = [];
    const on = (id: string) => chapterEnabled(id, L, this.opts.chapters);
    const add = (id: string, label: string, dur: number, draw: Chapter["draw"]) => {
      const hold = chapterHold(id, this.opts.chapterHolds);
      list.push({ label, dur: dur * hold, hold, draw });
    };
    if (on("intro")) add("intro", "Cover", 3, (c, t, d) => this.drawCover(c, t, d));
    if (this.legs.length && on("journey")) add("journey", "Journey", this.legTime + this.overviewDur, (c, t) => this.drawJourney(c, t));
    if (on("distance")) add("distance", "Distance", slideDur, (c, t, d) => this.slideOdometer(c, t, d));
    if (on("time")) add("time", "Time", slideDur, (c, t, d) => this.slideTickets(c, t, d));
    if (on("passport")) add("passport", "Passport", slideDur + 0.4, (c, t, d) => this.slidePassport(c, t, d));
    if (on("departures") && (st.topAirports.length || st.places.length)) add("departures", "Departures", slideDur + 0.3, (c, t, d) => this.slideBoard(c, t, d));
    if (on("route") && st.topRoute) add("route", "Route", slideDur, (c, t, d) => this.slideRoute(c, t, d));
    if (on("longest") && st.longest) add("longest", "Longest", slideDur, (c, t, d) => this.slideLongest(c, t, d));
    if (on("calendar") && st.busiestMonth) add("calendar", "Calendar", slideDur, (c, t, d) => this.slideCalendar(c, t, d));
    if (on("compass") && st.extremes && st.home) add("compass", "Compass", slideDur, (c, t, d) => this.slideCompass(c, t, d));
    if (on("facts")) add("facts", "Receipt", slideDur + 0.8, (c, t, d) => this.slideReceipt(c, t, d));
    if (on("persona")) add("persona", "Persona", slideDur, (c, t, d) => this.slideTag(c, t, d));
    if (on("passport_page") || on("summary")) add(on("passport_page") ? "passport_page" : "summary", "Passport page", 5, (c, t) => this.drawOutro(c, t));
    if (!list.length) add("summary", "Passport page", 5, (c, t) => this.drawOutro(c, t));

    let t = 0;
    this.chaptersList = list.map((c) => {
      const ch = { ...c, start: t };
      t += c.dur;
      return ch;
    });
    return t;
  }

  render(ctx: CanvasRenderingContext2D, time: number): void {
    const t = clamp(time, 0, this.duration - 1e-6);
    let i = this.chaptersList.findIndex((c) => t >= c.start && t < c.start + c.dur);
    if (i < 0) i = this.chaptersList.length - 1;
    const ch = this.chaptersList[i];
    const local = (t - ch.start) / ch.hold;
    const TR = 0.5;
    if (i > 0 && t - ch.start < TR) {
      // Page-turn: the new chapter slides in from the right over the old one, with a soft shadow edge.
      const prev = this.chaptersList[i - 1];
      prev.draw(ctx, prev.dur / prev.hold - 1e-3, prev.dur / prev.hold);
      const p = easeInOut((t - ch.start) / TR);
      const x = (1 - p) * this.W;
      ctx.save();
      ctx.beginPath();
      ctx.rect(x, 0, this.W, this.H);
      ctx.clip();
      ctx.translate(x * 0.3, 0);
      ch.draw(ctx, local, ch.dur / ch.hold);
      ctx.restore();
      const g = ctx.createLinearGradient(x - 40 * this.s, 0, x, 0);
      g.addColorStop(0, "rgba(27,35,64,0)");
      g.addColorStop(1, "rgba(27,35,64,0.25)");
      ctx.fillStyle = g;
      ctx.fillRect(x - 40 * this.s, 0, 40 * this.s, this.H);
    } else ch.draw(ctx, local, ch.dur / ch.hold);
  }

  /* ---------------- Paper ---------------- */

  private paper(ctx: CanvasRenderingContext2D, color = PAPER) {
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, this.W, this.H);
    // Speckle texture, deterministic.
    const rnd = seeded(42);
    ctx.save();
    ctx.fillStyle = INK;
    for (let i = 0; i < 260; i++) {
      ctx.globalAlpha = 0.03 + rnd() * 0.05;
      ctx.fillRect(rnd() * this.W, rnd() * this.H, 1.5 * this.s, 1.5 * this.s);
    }
    ctx.restore();
    const v = ctx.createRadialGradient(this.W / 2, this.H / 2, Math.min(this.W, this.H) * 0.4, this.W / 2, this.H / 2, Math.hypot(this.W, this.H) * 0.6);
    v.addColorStop(0, "rgba(120,90,40,0)");
    v.addColorStop(1, "rgba(120,90,40,0.16)");
    ctx.fillStyle = v;
    ctx.fillRect(0, 0, this.W, this.H);
  }

  private footer(ctx: CanvasRenderingContext2D, label: string, local: number, dur: number) {
    const s = this.s;
    const pad = 72 * s;
    const y = this.H - (this.tall ? 90 : 46) * s;
    txt(ctx, `TRAVEL JOURNAL · ${this.stats.label}`, pad, y, { family: MONO, weight: 500, size: 22 * s, color: MUTED, spacing: 3 * s });
    txt(ctx, label.toUpperCase(), this.W - pad, y, { family: MONO, weight: 500, size: 22 * s, color: MUTED, align: "right", spacing: 3 * s });
    ctx.save();
    ctx.strokeStyle = MUTED;
    ctx.setLineDash([6 * s, 6 * s]);
    ctx.lineWidth = 2 * s;
    ctx.beginPath();
    ctx.moveTo(pad, y - 40 * s);
    ctx.lineTo(this.W - pad, y - 40 * s);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeStyle = RED;
    ctx.lineWidth = 4 * s;
    ctx.beginPath();
    ctx.moveTo(pad, y - 40 * s);
    ctx.lineTo(pad + (this.W - pad * 2) * clamp(local / dur), y - 40 * s);
    ctx.stroke();
    ctx.restore();
  }

  private kicker(ctx: CanvasRenderingContext2D, text: string, y: number, a: number, color = RED) {
    const s = this.s;
    txt(ctx, text.toUpperCase(), 72 * s, y + (1 - a) * 20 * s, { family: MONO, weight: 500, size: 30 * s, color, spacing: 5 * s, alpha: a });
  }

  private who(): string {
    const n = this.opts.name.trim();
    return n ? `${n}${/s$/i.test(n) ? "'" : "'s"}` : "My";
  }

  /* ---------------- Cover ---------------- */

  private drawCover(ctx: CanvasRenderingContext2D, local: number, dur: number) {
    const s = this.s;
    const { W, H } = this;
    this.paper(ctx);
    // Faint world map in the background.
    ctx.save();
    const k = (W * 1.3) / 1000;
    ctx.globalAlpha = 0.5;
    ctx.translate(W / 2 - 500 * k + Math.sin(local * 0.4) * 10 * s, H * 0.55 - 260 * k);
    ctx.scale(k, k);
    ctx.fillStyle = PAPER_2;
    ctx.fill(this.base.land);
    ctx.strokeStyle = "rgba(27,35,64,0.25)";
    ctx.lineWidth = 1 / k;
    ctx.stroke(this.base.land);
    ctx.restore();

    const a1 = easeOut(clamp(local / 0.6));
    const a2 = easeOutBack(clamp((local - 0.25) / 0.7));
    const a3 = easeOut(clamp((local - 0.7) / 0.6));
    const cy = H * 0.44;
    txt(ctx, this.opts.tagline?.trim() || `${this.who()} year in travel`, W / 2, cy - 230 * s + (1 - a1) * 20 * s, {
      family: SERIF,
      weight: 500,
      italic: true,
      size: 64 * s,
      align: "center",
      alpha: a1,
      maxW: W - 160 * s,
    });
    ctx.save();
    ctx.translate(W / 2, cy + 60 * s);
    const sc = 0.7 + 0.3 * a2;
    ctx.scale(sc, sc);
    ctx.globalAlpha = clamp(a2);
    txt(ctx, this.stats.label, 0, 0, { family: SERIF, weight: 900, size: 330 * s, align: "center", color: INK, maxW: W - 140 * s });
    ctx.restore();
    txt(ctx, `${fmtInt(this.stats.legs)} LEGS · ${fmtInt(this.stats.countries.length)} COUNTRIES · ${fmtInt(dist(this.stats.miles))} ${unitWords().upper}`, W / 2, cy + 160 * s, {
      family: MONO,
      weight: 500,
      size: 30 * s,
      align: "center",
      alpha: a3,
      spacing: 3 * s,
      maxW: W - 140 * s,
    });
    // Dashed flight path drawing across with a plane.
    const p = clamp((local - 0.3) / (dur - 0.5));
    const x0 = -60 * s;
    const x1 = W + 60 * s;
    const by = cy + 380 * s;
    const pos = (f: number): [number, number] => [lerp(x0, x1, f), by - Math.sin(f * Math.PI) * 170 * s];
    ctx.save();
    ctx.strokeStyle = RED;
    ctx.lineWidth = 5 * s;
    ctx.setLineDash([14 * s, 12 * s]);
    ctx.beginPath();
    for (let i = 0; i <= 50; i++) {
      const [x, y] = pos((p * i) / 50);
      if (i) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
    }
    ctx.stroke();
    ctx.restore();
    const [px, py] = pos(p);
    const [qx, qy] = pos(clamp(p + 0.01));
    drawIcon(ctx, "flight", px, py, 70 * s, INK, Math.atan2(qy - py, qx - px) + Math.PI / 2);
    stamp(
      ctx,
      W - 210 * s,
      cy - 420 * s,
      110 * s,
      RED,
      { top: "ADMITTED", mid: this.stats.label, bottom: this.stats.home ? shortCode(this.stats.home) : "WORLD" },
      -0.2,
      clamp((local - 1.2) / 0.35)
    );
  }

  /* ---------------- Journey ---------------- */

  private allCamCache: Cam | null = null;
  private allCam(): Cam {
    this.allCamCache ??= this.camFit(
      this.legs.flatMap((l) => [l.p0, l.p1, l.p2]),
      0.15
    );
    return this.allCamCache;
  }

  /** Where the camera wants to be for leg i with the vehicle at progress q, per camera mode. */
  private legTarget(i: number, q: number): Cam {
    const leg = this.legs[i];
    const mode = this.opts.camera ?? "route";
    if (mode === "wide") return this.allCam();
    if (mode === "follow") {
      const [x, y] = this.bez(leg, q);
      const kMax = Math.log((this.view.w / 1000) * 16);
      return { x, y, logK: Math.min(kMax, leg.cam.logK + Math.log(2.8)) };
    }
    return leg.cam;
  }

  private camAt(local: number): { cam: Cam; i: number; q: number; overview: boolean } {
    const legs = this.legs;
    const mode = this.opts.camera ?? "route";
    if (local < legs[0].start) {
      const world = this.camFit([[0, 0], [1000, 520]], 0.02);
      return { cam: this.flyTo(world, this.legTarget(0, 0), easeInOut(local / legs[0].start)), i: 0, q: 0, overview: false };
    }
    if (local >= this.legTime) {
      const p = clamp((local - this.legTime) / (this.overviewDur * 0.5));
      return { cam: this.flyTo(this.legTarget(legs.length - 1, 1), this.allCam(), easeInOut(p)), i: legs.length, q: 1, overview: true };
    }
    let i = legs.findIndex((l) => local >= l.start && local < l.start + l.dur);
    if (i < 0) i = legs.length - 1;
    const leg = legs[i];
    const p = (local - leg.start) / leg.dur;
    const q = leg.trip.mode === "flight" ? flightAlong(p) : easeInOut(clamp((p - 0.18) / 0.76));
    if (mode === "wide") return { cam: this.allCam(), i, q, overview: false };
    if (mode === "follow") {
      const target = this.legTarget(i, q);
      const prev = i ? this.legTarget(i - 1, 1) : this.legTarget(0, 0);
      return { cam: p < 0.2 ? this.flyTo(prev, target, easeInOut(p / 0.2)) : target, i, q, overview: false };
    }
    const prev = i ? legs[i - 1].cam : leg.cam;
    const cam = p < 0.3 ? this.flyTo(prev, leg.cam, easeInOut(p / 0.3)) : leg.cam;
    return { cam, i, q, overview: false };
  }

  private strokeLeg(ctx: CanvasRenderingContext2D, cam: Cam, l: Leg, upto: number, color: string, widthPx: number, alpha: number, dashed: boolean, from = 0) {
    const k = this.K(cam);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = color;
    ctx.lineWidth = widthPx / k;
    ctx.lineCap = "round";
    if (dashed) ctx.setLineDash([(widthPx * 2.2) / k, (widthPx * 1.6) / k]);
    ctx.beginPath();
    const n = 64;
    let pen = false;
    for (let j = Math.floor(n * from); j <= Math.ceil(n * upto); j++) {
      const [x, y] = this.bez(l, clamp(j / n, from, upto));
      if (pen) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
      pen = true;
    }
    ctx.stroke();
    ctx.restore();
  }

  private drawJourney(ctx: CanvasRenderingContext2D, local: number) {
    const s = this.s;
    const { cam, i, q, overview } = this.camAt(local);
    this.paper(ctx);
    const k = this.K(cam);

    // Map in base units under the camera transform.
    ctx.save();
    ctx.translate(this.view.cx, this.view.cy);
    ctx.scale(k, k);
    ctx.translate(-cam.x, -cam.y);
    ctx.strokeStyle = "rgba(27,35,64,0.08)";
    ctx.lineWidth = 1 / k;
    ctx.stroke(this.base.grat);
    ctx.fillStyle = PAPER_2;
    ctx.fill(this.base.land);
    ctx.strokeStyle = "rgba(27,35,64,0.6)";
    ctx.lineWidth = (1.4 * s) / k;
    ctx.stroke(this.base.land);
    ctx.save();
    ctx.setLineDash([(4 * s) / k, (4 * s) / k]);
    ctx.strokeStyle = "rgba(27,35,64,0.3)";
    ctx.lineWidth = (1 * s) / k;
    ctx.stroke(this.base.borders);
    ctx.restore();
    ctx.strokeStyle = "rgba(27,35,64,0.35)";
    ctx.lineWidth = (1.5 * s) / k;
    ctx.stroke(this.base.sphere);

    if (this.opts.showPastRoutes !== false) {
      for (let j = 0; j < Math.min(i, this.legs.length); j++) {
        const l = this.legs[j];
        this.strokeLeg(ctx, cam, l, 1, J_MODE_COLOR[l.trip.mode], 3.5 * s, overview ? 0.9 : 0.6, l.trip.mode !== "flight");
      }
    }
    const leg = !overview ? this.legs[i] : undefined;
    if (leg) {
      const c = J_MODE_COLOR[leg.trip.mode];
      this.strokeLeg(ctx, cam, leg, 1, INK, 2 * s, 0.25, true);
      if (q > 0) {
        this.strokeLeg(ctx, cam, leg, q, CARD, 12 * s, 1, false);
        this.strokeLeg(ctx, cam, leg, q, c, 7 * s, 1, leg.trip.mode !== "flight");
        if (leg.trip.mode === "flight") this.strokeLeg(ctx, cam, leg, q, "#fff", 5 * s, 0.9, false, Math.max(0, q - 0.08));
      }
    }
    ctx.restore();

    // Places (screen space).
    const seen = new Map<string, { p: Place; hits: number }>();
    for (let j = 0; j < Math.min(i, this.legs.length); j++) {
      for (const p of [this.legs[j].trip.from, this.legs[j].trip.to]) {
        const e = seen.get(p.code);
        if (e) e.hits++;
        else seen.set(p.code, { p, hits: 1 });
      }
    }
    if (leg) {
      seen.set(leg.trip.from.code, seen.get(leg.trip.from.code) ?? { p: leg.trip.from, hits: 1 });
      if (q > 0.97) seen.set(leg.trip.to.code, seen.get(leg.trip.to.code) ?? { p: leg.trip.to, hits: 1 });
    }
    const boxes: number[][] = [];
    const cur = (code: string) => !!leg && (code === leg.trip.from.code || code === leg.trip.to.code);
    const items = [...seen.values()].sort((a, b) => Number(cur(b.p.code)) - Number(cur(a.p.code)) || b.hits - a.hits);
    const showAll = k > (this.view.w / 1000) * 2.2 || overview;
    for (const { p, hits } of items) {
      const [x, y] = this.toScreen(cam, this.pt(p));
      if (x < -50 || x > this.W + 50 || y < -50 || y > this.H + 50) continue;
      const r = (6 + Math.min(5, hits)) * s;
      const isCur = cur(p.code);
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = isCur ? RED : CARD;
      ctx.fill();
      ctx.lineWidth = 3 * s;
      ctx.strokeStyle = INK;
      ctx.stroke();
      if (this.opts.showLabels === false) continue;
      if (!isCur && !showAll) continue;
      const label = shortCode(p);
      const size = (isCur ? 34 : 24) * s;
      ctx.font = `500 ${size}px ${MONO}`;
      const w = ctx.measureText(label).width;
      const box = [x + r + 8 * s, y - size * 0.8, w, size];
      if (boxes.some((b) => box[0] < b[0] + b[2] && box[0] + box[2] > b[0] && box[1] < b[1] + b[3] && box[1] + box[3] > b[1])) continue;
      boxes.push(box);
      txt(ctx, label, box[0], y + size * 0.35, { family: MONO, weight: 500, size, color: INK, halo: PAPER });
    }

    // Vehicle.
    if (leg && local >= this.legs[0].start) {
      const [x, y] = this.toScreen(cam, this.bez(leg, q));
      const [ax, ay] = this.toScreen(cam, this.bez(leg, clamp(q + 0.01)));
      const [bx, by] = this.toScreen(cam, this.bez(leg, clamp(q - 0.01)));
      const ang = Math.atan2(ay - by, ax - bx);
      if (leg.trip.mode === "flight") {
        const later = this.toScreen(cam, this.bez(leg, clamp(q + 0.04)));
        let turn = Math.atan2(later[1] - y, later[0] - x) - Math.atan2(ay - by, ax - bx);
        if (turn > Math.PI) turn -= Math.PI * 2;
        if (turn < -Math.PI) turn += Math.PI * 2;
        const bank = q > 0.02 && q < 0.98 ? Math.max(-0.55, Math.min(0.55, turn * 2.2)) : 0;
        const pitch = q < 0.18 ? 0.2 * (1 - q / 0.18) : q > 0.86 ? -0.16 * ((q - 0.86) / 0.14) : 0;
        drawAirliner(ctx, x, y, ang + Math.PI / 2, 86 * s, {
          color: airlineAccent(leg.trip.carrier, J_MODE_COLOR.flight),
          bank,
          lift: flightLift(q),
          pitch,
          pulse: local,
        });
      } else if (leg.trip.mode === "bus") {
        drawCoach(ctx, x, y, ang + Math.PI / 2, 96 * s, { color: J_MODE_COLOR.bus, pulse: local });
      } else if (leg.trip.mode === "train") {
        drawTrain(ctx, x, y, ang + Math.PI / 2, 112 * s, { color: J_MODE_COLOR.train, pulse: local });
      } else {
        ctx.beginPath();
        ctx.arc(x, y, 32 * s, 0, Math.PI * 2);
        ctx.fillStyle = J_MODE_COLOR[leg.trip.mode];
        ctx.fill();
        ctx.lineWidth = 4 * s;
        ctx.strokeStyle = INK;
        ctx.stroke();
        drawIcon(ctx, leg.trip.mode, x, y, 38 * s, CARD);
      }
    }

    if (this.opts.showHeader !== false) this.journeyHeader(ctx, local, leg, q, overview);
    if (this.opts.showPass !== false) {
      if (overview) this.summaryTicket(ctx, clamp((local - this.legTime) / 0.6));
      else if (leg) this.boardingPass(ctx, leg, q, local - leg.start);
    }
  }

  private journeyHeader(ctx: CanvasRenderingContext2D, local: number, leg: Leg | undefined, q: number, overview: boolean) {
    const s = this.s;
    const { W } = this;
    const pad = 72 * s;
    const g = ctx.createLinearGradient(0, 0, 0, this.headerH + 40 * s);
    g.addColorStop(0, PAPER);
    g.addColorStop(0.75, "rgba(242,234,218,0.92)");
    g.addColorStop(1, "rgba(242,234,218,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, this.headerH + 40 * s);
    const top = this.tall ? 140 * s : 70 * s;
    const n = this.legs.length;
    const idx = overview ? n : this.legs.indexOf(leg!) + 1;
    txt(ctx, overview ? `ALL ${n} LEGS` : `LEG ${String(idx).padStart(2, "0")} / ${String(n).padStart(2, "0")}`, pad, top, {
      family: MONO,
      weight: 500,
      size: 28 * s,
      color: RED,
      spacing: 4 * s,
    });
    const multi = this.stats.label.length > 4;
    const title = overview
      ? "The whole year"
      : fmtDate(leg!.trip.date, multi ? { month: "short", day: "numeric", year: "numeric" } : { weekday: "short", month: "long", day: "numeric" });
    txt(ctx, title, pad, top + (this.tall ? 92 : 74) * s, { family: SERIF, weight: 800, size: (this.tall ? 80 : 62) * s, maxW: W * 0.58 });
    // Odometer, right aligned.
    const miles = overview ? this.stats.miles : leg!.milesBefore + leg!.trip.distanceMi * q;
    const countries = overview ? this.stats.countries.length : Math.max(1, leg!.countriesBefore + (q > 0.97 ? 0 : 0));
    void local;
    txt(ctx, fmtInt(dist(miles)), W - pad, top + 12 * s, { family: MONO, weight: 500, size: 52 * s, align: "right" });
    txt(ctx, `${unitWords().upper} SO FAR`, W - pad, top + 46 * s, { family: MONO, weight: 500, size: 20 * s, align: "right", color: MUTED, spacing: 3 * s });
    txt(ctx, `${countries} ${countries === 1 ? "COUNTRY" : "COUNTRIES"}`, W - pad, top + (this.tall ? 92 : 80) * s, {
      family: MONO,
      weight: 500,
      size: 24 * s,
      align: "right",
      color: INK,
      spacing: 2 * s,
    });
  }

  private ticketShape(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, perfX: number) {
    const s = this.s;
    const r = 26 * s;
    const n = 18 * s;
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(perfX - n, y);
    ctx.arc(perfX, y, n, Math.PI, 0, true);
    ctx.lineTo(x + w - r, y);
    ctx.arcTo(x + w, y, x + w, y + r, r);
    ctx.lineTo(x + w, y + h - r);
    ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
    ctx.lineTo(perfX + n, y + h);
    ctx.arc(perfX, y + h, n, 0, Math.PI, true);
    ctx.lineTo(x + r, y + h);
    ctx.arcTo(x, y + h, x, y + h - r, r);
    ctx.lineTo(x, y + r);
    ctx.arcTo(x, y, x + r, y, r);
    ctx.closePath();
  }

  private boardingPass(ctx: CanvasRenderingContext2D, leg: Leg, q: number, legLocal: number) {
    const s = this.s;
    const t = leg.trip;
    const x = 48 * s;
    const w = this.W - 96 * s;
    const h = this.passH;
    const rise = (1 - easeOut(clamp(legLocal / 0.25))) * 30 * s;
    const y = this.passY + rise;
    const perfX = x + w * 0.74;
    const accent = t.mode === "flight" ? airlineAccent(t.carrier, J_MODE_COLOR.flight) : J_MODE_COLOR[t.mode];
    const compact = !this.tall;

    ctx.save();
    ctx.shadowColor = "rgba(60,40,10,0.25)";
    ctx.shadowBlur = 30 * s;
    ctx.shadowOffsetY = 12 * s;
    this.ticketShape(ctx, x, y, w, h, perfX);
    ctx.fillStyle = CARD;
    ctx.fill();
    ctx.restore();
    ctx.save();
    this.ticketShape(ctx, x, y, w, h, perfX);
    ctx.clip();
    const band = h * (compact ? 0.2 : 0.17);
    ctx.fillStyle = accent;
    ctx.fillRect(x, y, w, band);
    ctx.restore();

    const kind =
      t.mode === "flight" ? "BOARDING PASS" : t.mode === "train" ? "RAIL TICKET" : t.mode === "bus" ? "BUS TICKET" : t.mode === "car" ? "ROAD TRIP" : t.mode === "boat" ? "FERRY TICKET" : "TRAVEL PASS";
    const bandText = band * 0.62;
    const logoSize = band * 0.7;
    if (t.mode === "flight" && this.opts.showLogos !== false) {
      const logoW = airlineLogoWidth(t.carrier, logoSize);
      drawAirlineLogo(ctx, t.carrier, x + 18 * s + logoW / 2, y + band / 2, logoSize);
      txt(ctx, kind, x + 28 * s + logoW, y + band * 0.66, { family: MONO, weight: 500, size: bandText * 0.62, color: CARD, spacing: 4 * s, maxW: perfX - x - logoW - 90 * s });
    } else if (t.mode === "flight") {
      drawIcon(ctx, t.mode, x + 30 * s + bandText * 0.5, y + band / 2, bandText * 1.05, CARD, Math.PI / 2);
      txt(ctx, kind, x + 50 * s + bandText, y + band * 0.66, { family: MONO, weight: 500, size: bandText * 0.62, color: CARD, spacing: 4 * s });
    } else {
      if (t.mode === "train") drawTrain(ctx, x + 30 * s + bandText * 0.5, y + band / 2, 0, bandText * 1.7, { color: CARD });
      else drawIcon(ctx, t.mode, x + 30 * s + bandText * 0.5, y + band / 2, bandText * 1.05, CARD, 0);
      txt(ctx, kind, x + 50 * s + bandText, y + band * 0.66, { family: MONO, weight: 500, size: bandText * 0.62, color: CARD, spacing: 4 * s });
    }
    txt(ctx, (t.carrier ?? MODE_LABEL[t.mode]).toUpperCase(), perfX - 30 * s, y + band * 0.66, {
      family: MONO,
      weight: 500,
      size: bandText * 0.55,
      color: CARD,
      align: "right",
      maxW: (perfX - x) * 0.45,
    });

    // From → To.
    const mainL = x + 36 * s;
    const mainR = perfX - 36 * s;
    const codeY = y + band + h * (compact ? 0.33 : 0.3);
    const codeSize = h * (compact ? 0.26 : 0.24);
    const fromCode = shortCode(t.from);
    const toCode = shortCode(t.to);
    txt(ctx, fromCode, mainL, codeY, { family: SERIF, weight: 900, size: codeSize, maxW: (mainR - mainL) * 0.36 });
    txt(ctx, toCode, mainR, codeY, { family: SERIF, weight: 900, size: codeSize, align: "right", maxW: (mainR - mainL) * 0.36 });
    // Mini progress line between the codes.
    const lx0 = mainL + (mainR - mainL) * 0.38;
    const lx1 = mainL + (mainR - mainL) * 0.62;
    const ly = codeY - codeSize * 0.32;
    ctx.save();
    ctx.strokeStyle = MUTED;
    ctx.lineWidth = 3 * s;
    ctx.setLineDash([6 * s, 6 * s]);
    ctx.beginPath();
    ctx.moveTo(lx0, ly);
    ctx.lineTo(lx1, ly);
    ctx.stroke();
    ctx.restore();
    if (t.mode === "bus") drawCoach(ctx, lerp(lx0, lx1, q), ly, Math.PI / 2, 36 * s, { color: accent, pulse: q * 4 });
    else if (t.mode === "train") drawTrain(ctx, lerp(lx0, lx1, q), ly, Math.PI / 2, 48 * s, { color: accent, pulse: q * 4 });
    else drawIcon(ctx, t.mode, lerp(lx0, lx1, q), ly, 40 * s, accent, t.mode === "flight" ? Math.PI / 2 : 0);
    if (t.mode === "flight" && this.opts.showPhase !== false) {
      txt(ctx, FLIGHT_PHASE_LABEL[phaseFromProgress(q)].toUpperCase(), (mainL + mainR) / 2, ly + 28 * s, {
        family: MONO,
        weight: 500,
        size: 16 * s,
        align: "center",
        color: accent,
      });
    }
    if (!compact || h > 300 * s) {
      const cityY = codeY + h * 0.09;
      txt(ctx, t.from.city, mainL, cityY, { family: SANS, weight: 500, size: h * 0.055, color: MUTED, maxW: (mainR - mainL) * 0.45 });
      txt(ctx, t.to.city, mainR, cityY, { family: SANS, weight: 500, size: h * 0.055, color: MUTED, align: "right", maxW: (mainR - mainL) * 0.45 });
    }

    // Fields.
    const fields: [string, string][] = [["DATE", fmtDate(t.date, { day: "2-digit", month: "short" }).toUpperCase()]];
    if (t.departTime) fields.push(["DEPART", t.departTime]);
    if (t.number) fields.push([t.mode === "flight" ? "FLIGHT" : "ROUTE", t.number]);
    if (t.seat) fields.push(["SEAT", t.seat.length > 6 ? t.seat.split(",").pop()!.trim() : t.seat]);
    if (t.cabin && fields.length < 5) fields.push(["CLASS", t.cabin.split(" ")[0].toUpperCase()]);
    if (fields.length < 4) fields.push(["TIME", fmtHours(t.durationMin)]);
    const fy = y + h - h * (compact ? 0.12 : 0.13);
    const fw = (mainR - mainL) / fields.length;
    fields.forEach(([k, v], j) => {
      const fx = mainL + j * fw;
      txt(ctx, k, fx, fy - h * 0.085, { family: MONO, weight: 500, size: h * 0.04, color: MUTED, spacing: 2 * s });
      txt(ctx, v, fx, fy, { family: MONO, weight: 500, size: h * 0.062, maxW: fw - 12 * s });
    });

    // Perforation + stub.
    ctx.save();
    ctx.strokeStyle = "rgba(27,35,64,0.3)";
    ctx.lineWidth = 2.5 * s;
    ctx.setLineDash([8 * s, 8 * s]);
    ctx.beginPath();
    ctx.moveTo(perfX, y + 22 * s);
    ctx.lineTo(perfX, y + h - 22 * s);
    ctx.stroke();
    ctx.restore();
    const stubL = perfX + 26 * s;
    const stubW = x + w - 26 * s - stubL;
    const idx = this.legs.indexOf(leg) + 1;
    txt(ctx, "LEG", stubL, y + band + h * 0.14, { family: MONO, weight: 500, size: h * 0.045, color: MUTED, spacing: 2 * s });
    txt(ctx, `${idx}/${this.legs.length}`, stubL, y + band + h * 0.27, { family: SERIF, weight: 900, size: h * 0.12, maxW: stubW });
    txt(ctx, `${fmtInt(dist(t.distanceMi))} ${unitWords().upperShort}`, stubL, y + band + h * 0.37, { family: MONO, weight: 500, size: h * 0.05, maxW: stubW });
    barcode(ctx, stubL, y + h - h * 0.38, stubW, h * 0.26, hash(t.id + t.date));
  }

  private summaryTicket(ctx: CanvasRenderingContext2D, a: number) {
    const s = this.s;
    const x = 48 * s;
    const w = this.W - 96 * s;
    const h = this.passH;
    const y = this.passY + (1 - easeOut(a)) * 40 * s;
    const perfX = x + w * 0.74;
    ctx.save();
    ctx.globalAlpha = clamp(a * 2);
    ctx.shadowColor = "rgba(60,40,10,0.25)";
    ctx.shadowBlur = 30 * s;
    ctx.shadowOffsetY = 12 * s;
    this.ticketShape(ctx, x, y, w, h, perfX);
    ctx.fillStyle = INK;
    ctx.fill();
    ctx.restore();
    const st = this.stats;
    const cells: [string, string][] = [
      [unitWords().upper, fmtInt(dist(st.miles))],
      ["LEGS", fmtInt(st.legs)],
      ["COUNTRIES", fmtInt(st.countries.length)],
    ];
    const cw = (perfX - x - 72 * s) / cells.length;
    cells.forEach(([k, v], j) => {
      const cx = x + 36 * s + j * cw;
      txt(ctx, v, cx, y + h * 0.55, { family: SERIF, weight: 900, size: h * 0.22, color: CARD, maxW: cw - 16 * s, alpha: a });
      txt(ctx, k, cx, y + h * 0.72, { family: MONO, weight: 500, size: h * 0.055, color: MUSTARD, spacing: 3 * s, alpha: a });
    });
    txt(ctx, "ADMIT ONE", perfX + 26 * s, y + h * 0.3, { family: MONO, weight: 500, size: h * 0.055, color: MUSTARD, spacing: 2 * s, alpha: a });
    barcode(ctx, perfX + 26 * s, y + h * 0.42, x + w - perfX - 52 * s, h * 0.38, 99, CARD);
  }

  /* ---------------- Slides ---------------- */

  private slideOdometer(ctx: CanvasRenderingContext2D, t: number, d: number) {
    const s = this.s;
    const { W, H } = this;
    const st = this.stats;
    this.paper(ctx);
    const cy = H * (this.tall ? 0.4 : 0.42);
    this.kicker(ctx, "Distance traveled", cy - 260 * s, easeOut(clamp(t / 0.5)));
    // Odometer wheels.
    const digits = fmtInt(dist(st.miles)).replace(/,/g, "");
    const n = Math.max(digits.length, 5);
    const pad = 72 * s;
    const cellW = Math.min(150 * s, (W - pad * 2 - (n - 1) * 12 * s) / n);
    const cellH = cellW * 1.45;
    const x0 = pad;
    const prog = easeOut(clamp((t - 0.2) / 1.4));
    const value = dist(st.miles) * prog;
    const shown = String(Math.floor(value)).padStart(n, "0");
    for (let i = 0; i < n; i++) {
      const x = x0 + i * (cellW + 12 * s);
      rrect(ctx, x, cy - cellH * 0.8, cellW, cellH, 14 * s);
      ctx.fillStyle = INK;
      ctx.fill();
      // Rolling: the current digit slides up as the next arrives.
      const place = 10 ** (n - 1 - i);
      const frac = (value / place) % 1;
      const roll = i === n - 1 ? frac : 0;
      ctx.save();
      rrect(ctx, x, cy - cellH * 0.8, cellW, cellH, 14 * s);
      ctx.clip();
      const dgt = Number(shown[i]);
      txt(ctx, String(dgt), x + cellW / 2, cy + cellH * 0.1 - roll * cellH, { family: MONO, weight: 500, size: cellW * 1.1, color: CARD, align: "center" });
      txt(ctx, String((dgt + 1) % 10), x + cellW / 2, cy + cellH * 1.1 - roll * cellH, { family: MONO, weight: 500, size: cellW * 1.1, color: CARD, align: "center" });
      const sh = ctx.createLinearGradient(0, cy - cellH * 0.8, 0, cy + cellH * 0.65);
      sh.addColorStop(0, "rgba(0,0,0,0.45)");
      sh.addColorStop(0.3, "rgba(0,0,0,0)");
      sh.addColorStop(0.7, "rgba(0,0,0,0)");
      sh.addColorStop(1, "rgba(0,0,0,0.45)");
      ctx.fillStyle = sh;
      ctx.fillRect(x, cy - cellH * 0.8, cellW, cellH);
      ctx.restore();
    }
    const a = easeOut(clamp((t - 0.9) / 0.5));
    txt(ctx, unitWords().long, pad, cy + cellH * 0.65 + 20 * s, { family: SERIF, weight: 500, italic: true, size: 80 * s, alpha: a });
    const around = st.aroundEarth >= 1 ? `${st.aroundEarth.toFixed(1)} trips around the Earth` : `${Math.round(st.aroundEarth * 100)}% of the way around the Earth`;
    txt(ctx, around, pad, cy + cellH * 0.65 + 100 * s, { family: SANS, weight: 600, size: 44 * s, alpha: a, maxW: W - pad * 2 });
    txt(ctx, `…or ${st.toMoonPct.toFixed(st.toMoonPct < 10 ? 1 : 0)}% of the way to the Moon.`, pad, cy + cellH * 0.65 + 160 * s, {
      family: SANS,
      weight: 500,
      size: 36 * s,
      color: MUTED,
      alpha: easeOut(clamp((t - 1.3) / 0.5)),
      maxW: W - pad * 2,
    });
    this.footer(ctx, "Distance", t, d);
  }

  private slideTickets(ctx: CanvasRenderingContext2D, t: number, d: number) {
    const s = this.s;
    const { W, H } = this;
    const st = this.stats;
    this.paper(ctx);
    const pad = 72 * s;
    const top = H * (this.tall ? 0.2 : 0.13);
    this.kicker(ctx, "Time in transit", top, easeOut(clamp(t / 0.5)));
    const hours = Math.round((st.minutes / 60) * easeOut(clamp((t - 0.15) / 1.1)));
    txt(ctx, `${fmtInt(hours)}`, pad, top + 230 * s, { family: SERIF, weight: 900, size: 240 * s });
    ctx.font = `900 ${240 * s}px ${SERIF}`;
    const hw = ctx.measureText(fmtInt(st.minutes / 60)).width;
    txt(ctx, "hours", pad + hw + 24 * s, top + 230 * s, { family: SERIF, weight: 500, italic: true, size: 80 * s });
    txt(ctx, `That's ${(st.minutes / 1440).toFixed(1)} days on the move.`, pad, top + 300 * s, { family: SANS, weight: 500, size: 40 * s, color: MUTED });
    const modes = (Object.keys(st.byMode) as Mode[]).filter((m) => st.byMode[m].legs).sort((a, b) => st.byMode[b].minutes - st.byMode[a].minutes);
    let y = top + 370 * s;
    const th = this.tall ? 150 * s : Math.min(110 * s, (H - y - 120 * s) / Math.max(1, modes.length) - 16 * s);
    modes.forEach((m, i) => {
      const a = easeOutBack(clamp((t - 0.6 - i * 0.15) / 0.5));
      if (a <= 0) return;
      const x = pad + (1 - a) * W * 0.6;
      const w = W - pad * 2;
      const rot = ((i % 2 ? 1 : -1) * 0.012);
      ctx.save();
      ctx.translate(x + w / 2, y + th / 2);
      ctx.rotate(rot);
      ctx.translate(-w / 2, -th / 2);
      ctx.shadowColor = "rgba(60,40,10,0.2)";
      ctx.shadowBlur = 16 * s;
      ctx.shadowOffsetY = 6 * s;
      this.ticketShape(ctx, 0, 0, w, th, w * 0.78);
      ctx.fillStyle = CARD;
      ctx.fill();
      ctx.shadowColor = "transparent";
      ctx.fillStyle = J_MODE_COLOR[m];
      ctx.fillRect(0, 0, 18 * s, th);
      drawIcon(ctx, m, 70 * s, th / 2, th * 0.42, J_MODE_COLOR[m], m === "flight" ? Math.PI / 2 : 0);
      txt(ctx, MODE_LABEL[m].toUpperCase(), 120 * s, th * 0.45, { family: MONO, weight: 500, size: th * 0.2, spacing: 3 * s });
      txt(ctx, `${st.byMode[m].legs} legs · ${fmtInt(dist(st.byMode[m].miles))} ${unitWords().short}`, 120 * s, th * 0.75, { family: SANS, weight: 500, size: th * 0.17, color: MUTED });
      txt(ctx, fmtHours(st.byMode[m].minutes), w * 0.89, th * 0.62, { family: SERIF, weight: 800, size: th * 0.26, align: "center", maxW: w * 0.2 });
      ctx.restore();
      y += th + 18 * s;
    });
    this.footer(ctx, "Time", t, d);
  }

  private slidePassport(ctx: CanvasRenderingContext2D, t: number, d: number) {
    const s = this.s;
    const { W, H } = this;
    const st = this.stats;
    this.paper(ctx, "#EADFC8");
    const pad = 72 * s;
    const top = H * (this.tall ? 0.16 : 0.12);
    this.kicker(ctx, "Passport", top, easeOut(clamp(t / 0.5)));
    const a = easeOut(clamp((t - 0.15) / 0.5));
    txt(ctx, `${st.countries.length} ${st.countries.length === 1 ? "country" : "countries"}`, pad, top + 130 * s, {
      family: SERIF,
      weight: 900,
      size: 130 * s,
      alpha: a,
      maxW: W - pad * 2,
    });
    txt(ctx, `${st.cities.length} cities across ${st.continents.join(", ")}`, pad, top + 195 * s, {
      family: SANS,
      weight: 500,
      size: 36 * s,
      color: MUTED,
      alpha: a,
      maxW: W - pad * 2,
    });
    const list = st.countries.slice(0, 9);
    const cols = 3;
    const areaTop = top + 260 * s;
    const areaH = H - areaTop - (this.tall ? 200 : 100) * s;
    const rows = Math.ceil(list.length / cols);
    const cellW = (W - pad * 2) / cols;
    const cellH = Math.min(areaH / Math.max(rows, 1), cellW * 1.05);
    const r = Math.min(cellW, cellH) * 0.4;
    const colors = [RED, TEAL, SKY, PLUM, MUSTARD, INK];
    list.forEach((c, i) => {
      const rnd = seeded(hash(c.item));
      const x = pad + (i % cols) * cellW + cellW / 2 + (rnd() - 0.5) * 30 * s;
      const y = areaTop + Math.floor(i / cols) * cellH + cellH / 2 + (rnd() - 0.5) * 30 * s;
      const visits = st.trips.filter((tr) => tr.to.country === c.item);
      const first = visits[0]?.date ?? st.trips.find((tr) => tr.from.country === c.item)?.date ?? "";
      stamp(
        ctx,
        x,
        y,
        r,
        colors[i % colors.length],
        { top: "ARRIVED", mid: c.item.length > 12 ? c.item.split(" ").map((w) => w[0]).join("") : c.item, bottom: first ? fmtDate(first, { day: "2-digit", month: "short" }).toUpperCase() : "" },
        (rnd() - 0.5) * 0.6,
        clamp((t - 0.6 - i * 0.18) / 0.3),
        i % 3 === 1 ? "rect" : "circle"
      );
    });
    this.footer(ctx, "Passport", t, d);
  }

  private slideBoard(ctx: CanvasRenderingContext2D, t: number, d: number) {
    const s = this.s;
    const { W, H } = this;
    const st = this.stats;
    this.paper(ctx);
    const pad = 56 * s;
    const top = H * (this.tall ? 0.16 : 0.1);
    this.kicker(ctx, st.topAirports.length ? "Your departure board" : "Most visited", top, easeOut(clamp(t / 0.5)));
    const top1 = st.topAirports[0] ?? st.places[0];
    txt(ctx, `${shortCode(top1.item)} was home base.`, pad + 16 * s, top + 100 * s, {
      family: SERIF,
      weight: 800,
      size: 76 * s,
      maxW: W - pad * 2,
      alpha: easeOut(clamp((t - 0.1) / 0.5)),
    });
    const rows = (st.topAirports.length ? st.topAirports : st.places).slice(0, 6);
    const bx = pad;
    const by = top + 160 * s;
    const bw = W - pad * 2;
    const rowH = this.tall ? 120 * s : Math.min(96 * s, (H - by - 140 * s) / (rows.length + 1));
    const bh = rowH * (rows.length + 1) + 30 * s;
    rrect(ctx, bx, by, bw, bh, 22 * s);
    ctx.fillStyle = "#15171C";
    ctx.fill();
    const cols = [0.05, 0.3, 0.83];
    const head = ["CODE", "CITY", "VISITS"];
    head.forEach((h, i) =>
      txt(ctx, h, bx + bw * cols[i], by + rowH * 0.62, { family: MONO, weight: 500, size: rowH * 0.24, color: "#8B8F99", spacing: 3 * s })
    );
    const CH = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
    const flap = (text: string, settle: number, seed: number) =>
      [...text]
        .map((ch, k) => {
          if (t >= settle + k * 0.03 || ch === " ") return ch;
          return CH[Math.floor((t * 24 + seed * 7 + k * 13) % CH.length)];
        })
        .join("");
    rows.forEach((r, i) => {
      const y = by + rowH * (i + 1) + 15 * s;
      const settle = 0.35 + i * 0.1;
      const cellPad = 6 * s;
      // Split-flap tiles for the code.
      const code = shortCode(r.item).padEnd(3, " ").slice(0, 4);
      const tileW = rowH * 0.56;
      [...flap(code, settle, i)].forEach((ch, k) => {
        const tx = bx + bw * cols[0] + k * (tileW + cellPad);
        rrect(ctx, tx, y + rowH * 0.12, tileW, rowH * 0.76, 6 * s);
        ctx.fillStyle = "#24272F";
        ctx.fill();
        ctx.fillStyle = "#0E0F13";
        ctx.fillRect(tx, y + rowH * 0.49, tileW, 2 * s);
        txt(ctx, ch, tx + tileW / 2, y + rowH * 0.72, { family: MONO, weight: 500, size: rowH * 0.5, color: "#FFD25C", align: "center" });
      });
      txt(ctx, flap(r.item.city.toUpperCase(), settle + 0.2, i + 3), bx + bw * cols[1], y + rowH * 0.66, {
        family: MONO,
        weight: 500,
        size: rowH * 0.32,
        color: "#F2F2F2",
        maxW: bw * 0.48,
      });
      txt(ctx, flap(String(r.count).padStart(2, "0"), settle + 0.4, i + 9), bx + bw * cols[2], y + rowH * 0.66, {
        family: MONO,
        weight: 500,
        size: rowH * 0.38,
        color: "#FFD25C",
      });
      if (i < rows.length - 1) {
        ctx.fillStyle = "#24272F";
        ctx.fillRect(bx + 20 * s, y + rowH, bw - 40 * s, 2 * s);
      }
    });
    this.footer(ctx, "Departures", t, d);
  }

  private slideRoute(ctx: CanvasRenderingContext2D, t: number, d: number) {
    const s = this.s;
    const { W, H } = this;
    const r = this.stats.topRoute!;
    this.paper(ctx);
    const cy = H * 0.45;
    this.kicker(ctx, "Your regular route", cy - 330 * s, easeOut(clamp(t / 0.5)));
    const a = easeOut(clamp((t - 0.2) / 0.5));
    const ax = W * 0.24;
    const bxp = W * 0.76;
    const ay = cy;
    // Arc.
    const prog = easeInOut(clamp((t - 0.4) / 1.2));
    ctx.save();
    ctx.strokeStyle = RED;
    ctx.lineWidth = 6 * s;
    ctx.setLineDash([16 * s, 12 * s]);
    ctx.beginPath();
    for (let i = 0; i <= 60 * prog; i++) {
      const f = i / 60;
      const x = lerp(ax, bxp, f);
      const y = ay - Math.sin(f * Math.PI) * 220 * s;
      if (i) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
    }
    ctx.stroke();
    ctx.restore();
    const f = prog;
    const px = lerp(ax, bxp, f);
    const py = ay - Math.sin(f * Math.PI) * 220 * s;
    const ang = Math.atan2(Math.cos(f * Math.PI) * -220 * s * Math.PI, bxp - ax);
    // Use the vehicle this route was usually traveled by.
    const onRoute = this.stats.trips.filter(
      (tr) => (tr.from.code === r.a.code && tr.to.code === r.b.code) || (tr.from.code === r.b.code && tr.to.code === r.a.code)
    );
    const mode = onRoute[0]?.mode ?? "flight";
    if (mode === "flight") drawIcon(ctx, "flight", px, py, 70 * s, INK, ang + Math.PI / 2);
    else {
      ctx.beginPath();
      ctx.arc(px, py, 36 * s, 0, Math.PI * 2);
      ctx.fillStyle = J_MODE_COLOR[mode];
      ctx.fill();
      ctx.lineWidth = 4 * s;
      ctx.strokeStyle = INK;
      ctx.stroke();
      drawIcon(ctx, mode, px, py, 42 * s, CARD);
    }
    for (const [x, p] of [
      [ax, r.a],
      [bxp, r.b],
    ] as [number, Place][]) {
      ctx.beginPath();
      ctx.arc(x, ay, 16 * s, 0, Math.PI * 2);
      ctx.fillStyle = RED;
      ctx.fill();
      ctx.lineWidth = 4 * s;
      ctx.strokeStyle = INK;
      ctx.stroke();
      txt(ctx, shortCode(p), x, ay + 110 * s, { family: SERIF, weight: 900, size: 110 * s, align: "center", alpha: a, maxW: W * 0.4 });
      txt(ctx, p.city, x, ay + 160 * s, { family: SANS, weight: 500, size: 34 * s, align: "center", color: MUTED, alpha: a, maxW: W * 0.4 });
    }
    txt(ctx, `${r.count}×`, W / 2, ay + 330 * s, { family: SERIF, weight: 900, size: 180 * s, align: "center", color: RED, alpha: easeOut(clamp((t - 1) / 0.5)) });
    txt(ctx, "back and forth this year", W / 2, ay + 400 * s, { family: SERIF, weight: 500, italic: true, size: 48 * s, align: "center", alpha: easeOut(clamp((t - 1.2) / 0.5)) });
    this.footer(ctx, "Route", t, d);
  }

  private slideLongest(ctx: CanvasRenderingContext2D, t: number, d: number) {
    const s = this.s;
    const { W, H } = this;
    const lt = this.stats.longest!;
    this.paper(ctx);
    const pad = 72 * s;
    const top = H * (this.tall ? 0.2 : 0.12);
    this.kicker(ctx, `Longest ${lt.mode === "flight" ? "flight" : "haul"}`, top, easeOut(clamp(t / 0.5)));
    const miles = fmtInt(dist(lt.distanceMi) * easeOut(clamp((t - 0.15) / 1)));
    txt(ctx, miles, pad, top + 220 * s, { family: SERIF, weight: 900, size: 230 * s, maxW: W - pad * 2 });
    txt(ctx, `${unitWords().long} · ${fmtHours(lt.durationMin)}`, pad, top + 290 * s, { family: SERIF, weight: 500, italic: true, size: 60 * s });
    // A big ticket stub, rotated, dropping in.
    const a = easeOutBack(clamp((t - 0.6) / 0.6));
    const w = W - pad * 2;
    const h = this.tall ? 420 * s : 300 * s;
    const y = top + 360 * s;
    ctx.save();
    ctx.translate(W / 2, y + h / 2 - (1 - a) * 200 * s);
    ctx.rotate(-0.04 * a);
    ctx.globalAlpha = clamp(a);
    ctx.translate(-w / 2, -h / 2);
    ctx.shadowColor = "rgba(60,40,10,0.25)";
    ctx.shadowBlur = 24 * s;
    ctx.shadowOffsetY = 10 * s;
    this.ticketShape(ctx, 0, 0, w, h, w * 0.72);
    ctx.fillStyle = CARD;
    ctx.fill();
    ctx.shadowColor = "transparent";
    txt(ctx, shortCode(lt.from), 40 * s, h * 0.48, { family: SERIF, weight: 900, size: h * 0.3, maxW: w * 0.3 });
    txt(ctx, shortCode(lt.to), w * 0.68, h * 0.48, { family: SERIF, weight: 900, size: h * 0.3, align: "right", maxW: w * 0.3 });
    drawIcon(ctx, lt.mode, w * 0.36, h * 0.38, h * 0.18, J_MODE_COLOR[lt.mode], lt.mode === "flight" ? Math.PI / 2 : 0);
    txt(ctx, `${lt.from.city} → ${lt.to.city}`, 40 * s, h * 0.68, { family: SANS, weight: 500, size: h * 0.08, color: MUTED, maxW: w * 0.64 });
    txt(ctx, [fmtDate(lt.date, { month: "long", day: "numeric" }), lt.carrier, lt.number].filter(Boolean).join(" · "), 40 * s, h * 0.84, {
      family: MONO,
      weight: 500,
      size: h * 0.065,
      maxW: w * 0.64,
    });
    barcode(ctx, w * 0.77, h * 0.15, w * 0.18, h * 0.7, hash(lt.id), INK, true);
    ctx.restore();
    if (this.stats.shortestFlight && this.stats.shortestFlight !== lt) {
      const sf = this.stats.shortestFlight;
      txt(ctx, `Shortest flight: ${sf.from.code} → ${sf.to.code}, ${fmtInt(dist(sf.distanceMi))} ${unitWords().short}`, pad, y + h + 90 * s, {
        family: SANS,
        weight: 500,
        size: 36 * s,
        color: MUTED,
        alpha: easeOut(clamp((t - 1.2) / 0.5)),
        maxW: W - pad * 2,
      });
    }
    this.footer(ctx, "Longest", t, d);
  }

  private slideCalendar(ctx: CanvasRenderingContext2D, t: number, d: number) {
    const s = this.s;
    const { W, H } = this;
    const st = this.stats;
    this.paper(ctx);
    const pad = 72 * s;
    const top = H * (this.tall ? 0.16 : 0.1);
    this.kicker(ctx, "Busiest month", top, easeOut(clamp(t / 0.5)));
    txt(ctx, MONTHS[st.busiestMonth!.month], pad, top + 170 * s, { family: SERIF, weight: 900, size: 180 * s, alpha: easeOut(clamp((t - 0.1) / 0.5)), maxW: W - pad * 2 });
    txt(ctx, `${st.busiestMonth!.legs} legs · ${fmtInt(dist(st.busiestMonth!.miles))} ${unitWords().long}`, pad, top + 240 * s, { family: SANS, weight: 600, size: 44 * s, alpha: easeOut(clamp((t - 0.3) / 0.5)) });
    const cols = this.tall ? 3 : 6;
    const rows = 12 / cols;
    const gap = 16 * s;
    const gy = top + 300 * s;
    const cw = (W - pad * 2 - gap * (cols - 1)) / cols;
    const ch = Math.min(cw * 0.9, (H - gy - (this.tall ? 220 : 110) * s - gap * (rows - 1)) / rows);
    const max = Math.max(...st.months.map((m) => m.miles), 1);
    st.months.forEach((m, i) => {
      const a = easeOut(clamp((t - 0.5 - i * 0.05) / 0.4));
      const x = pad + (i % cols) * (cw + gap);
      const y = gy + Math.floor(i / cols) * (ch + gap) + (1 - a) * 20 * s;
      const hot = i === st.busiestMonth!.month;
      const shade = m.miles / max;
      ctx.save();
      ctx.globalAlpha = a;
      rrect(ctx, x, y, cw, ch, 16 * s);
      ctx.fillStyle = hot ? RED : m.legs ? `rgba(42,157,143,${0.15 + shade * 0.75})` : CARD;
      ctx.fill();
      ctx.lineWidth = 2 * s;
      ctx.strokeStyle = "rgba(27,35,64,0.15)";
      ctx.stroke();
      ctx.restore();
      const ink = hot || shade > 0.55 ? CARD : INK;
      txt(ctx, MONTHS[i].slice(0, 3).toUpperCase(), x + 20 * s, y + 46 * s, { family: MONO, weight: 500, size: 28 * s, color: ink, alpha: a, spacing: 2 * s });
      if (m.legs) {
        txt(ctx, `${m.legs}`, x + 20 * s, y + ch - 22 * s, { family: SERIF, weight: 900, size: Math.min(70 * s, ch * 0.45), color: ink, alpha: a });
        txt(ctx, `${fmtInt(dist(m.miles))} ${unitWords().short}`, x + cw - 18 * s, y + ch - 26 * s, { family: MONO, weight: 500, size: 22 * s, color: ink, alpha: a, align: "right", maxW: cw * 0.55 });
      }
    });
    this.footer(ctx, "Calendar", t, d);
  }

  private slideCompass(ctx: CanvasRenderingContext2D, t: number, d: number) {
    const s = this.s;
    const { W, H } = this;
    const st = this.stats;
    const ex = st.extremes!;
    this.paper(ctx);
    const pad = 72 * s;
    const top = H * (this.tall ? 0.14 : 0.09);
    this.kicker(ctx, "Farthest from home", top, easeOut(clamp(t / 0.5)));
    if (st.farthestFromHome) {
      txt(ctx, st.farthestFromHome.place.city, pad, top + 130 * s, { family: SERIF, weight: 900, size: 120 * s, maxW: W - pad * 2 });
      txt(ctx, `${fmtInt(dist(st.farthestFromHome.miles))} ${unitWords().long} from ${st.home!.city}`, pad, top + 190 * s, { family: SANS, weight: 500, size: 40 * s, color: MUTED, maxW: W - pad * 2 });
    }
    const cx = W / 2;
    const r = Math.min(W * 0.27, (H - top - 420 * s) * 0.34);
    const cy = top + 260 * s + r + 90 * s;
    const spin = (1 - easeOut(clamp((t - 0.2) / 1.2))) * Math.PI * 1.5;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3 * s;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.lineWidth = 1.5 * s;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.9, 0, Math.PI * 2);
    ctx.stroke();
    ctx.rotate(spin);
    for (let i = 0; i < 4; i++) {
      ctx.save();
      ctx.rotate((i * Math.PI) / 2);
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.85);
      ctx.lineTo(r * 0.12, 0);
      ctx.lineTo(-r * 0.12, 0);
      ctx.closePath();
      ctx.fillStyle = i === 0 ? RED : INK;
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
    const lab = (dir: string, p: Place, x: number, y: number, align: CanvasTextAlign, delay: number) => {
      const a = easeOut(clamp((t - delay) / 0.4));
      txt(ctx, dir, x, y, { family: MONO, weight: 500, size: 24 * s, color: RED, align, alpha: a, spacing: 3 * s });
      txt(ctx, p.city, x, y + 44 * s, { family: SERIF, weight: 800, size: 40 * s, align, alpha: a, maxW: W * 0.36 });
    };
    lab("NORTH", ex.north, cx, cy - r - 90 * s, "center", 1);
    lab("SOUTH", ex.south, cx, cy + r + 50 * s, "center", 1.15);
    lab("WEST", ex.west, pad, cy - 10 * s, "left", 1.3);
    lab("EAST", ex.east, W - pad, cy - 10 * s, "right", 1.45);
    this.footer(ctx, "Compass", t, d);
  }

  private slideReceipt(ctx: CanvasRenderingContext2D, t: number, d: number) {
    const s = this.s;
    const { W, H } = this;
    const st = this.stats;
    this.paper(ctx, PAPER_2);
    const rows: [string, string][] = resolveFacts(this.opts.facts ?? DEFAULT_RECEIPT, st, this.opts.allTrips).map((f) => [f.label.toUpperCase(), f.value]);
    const w = Math.min(W - 160 * s, 760 * s);
    const x = (W - w) / 2;
    const lineH = Math.min(this.tall ? 56 * s : 46 * s, (H - 560 * s) / Math.max(rows.length, 1));
    const fullH = 260 * s + rows.length * lineH + 230 * s;
    const printed = easeOut(clamp((t - 0.1) / (d * 0.6)));
    const y0 = Math.max(40 * s, Math.min((H - fullH) / 2 - 16 * s, H - fullH - 64 * s));
    const h = fullH * printed;
    // Receipt strip with a zigzag bottom.
    ctx.save();
    ctx.shadowColor = "rgba(60,40,10,0.25)";
    ctx.shadowBlur = 24 * s;
    ctx.beginPath();
    ctx.moveTo(x, y0);
    ctx.lineTo(x + w, y0);
    ctx.lineTo(x + w, y0 + h);
    const zz = 18 * s;
    for (let zx = x + w; zx > x; zx -= zz * 2) {
      ctx.lineTo(zx - zz, y0 + h + zz);
      ctx.lineTo(Math.max(x, zx - zz * 2), y0 + h);
    }
    ctx.closePath();
    ctx.fillStyle = "#FFFEFA";
    ctx.fill();
    ctx.restore();
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y0, w, h);
    ctx.clip();
    let y = y0 + 90 * s;
    txt(ctx, "TRAVEL JOURNAL", x + w / 2, y, { family: MONO, weight: 500, size: 40 * s, align: "center", spacing: 6 * s });
    txt(ctx, `FAST FACTS · ${this.stats.label}`, x + w / 2, y + 48 * s, { family: MONO, weight: 500, size: 24 * s, align: "center", color: MUTED, spacing: 3 * s });
    y += 110 * s;
    const dash = (yy: number) => {
      ctx.save();
      ctx.strokeStyle = INK;
      ctx.setLineDash([8 * s, 8 * s]);
      ctx.lineWidth = 2 * s;
      ctx.beginPath();
      ctx.moveTo(x + 40 * s, yy);
      ctx.lineTo(x + w - 40 * s, yy);
      ctx.stroke();
      ctx.restore();
    };
    dash(y - 30 * s);
    const fs = Math.min(30 * s, lineH * 0.55);
    const left = x + 48 * s;
    const right = x + w - 48 * s;
    const inner = right - left;
    for (const [k, v] of rows) {
      let size = fs;
      ctx.font = `500 ${Math.round(size)}px ${MONO}`;
      let kw = ctx.measureText(k).width;
      let vw = ctx.measureText(v).width;
      while (size > 16 * s && kw + vw + 28 * s > inner) {
        size -= 1;
        ctx.font = `500 ${Math.round(size)}px ${MONO}`;
        kw = ctx.measureText(k).width;
        vw = ctx.measureText(v).width;
      }
      const labelMax = Math.max(inner * 0.42, inner - vw - 28 * s);
      const valueMax = Math.max(inner * 0.36, inner - Math.min(kw, labelMax) - 28 * s);
      txt(ctx, k, left, y + size * 0.4, { family: MONO, weight: 500, size, maxW: labelMax });
      ctx.font = `500 ${Math.round(size)}px ${MONO}`;
      const drawnLabel = Math.min(ctx.measureText(k).width, labelMax);
      const drawnValue = Math.min(ctx.measureText(v).width, valueMax);
      txt(ctx, ".".repeat(60), left + drawnLabel + 10 * s, y + size * 0.4, { family: MONO, weight: 500, size, color: MUTED, maxW: Math.max(0, inner - drawnLabel - drawnValue - 20 * s) });
      txt(ctx, v, right, y + size * 0.4, { family: MONO, weight: 500, size, align: "right", maxW: valueMax });
      y += lineH;
    }
    dash(y - 10 * s);
    y += 50 * s;
    txt(ctx, `TOTAL ${unitWords().upper}`, x + 50 * s, y, { family: MONO, weight: 500, size: 40 * s });
    txt(ctx, fmtInt(dist(st.miles)), x + w - 50 * s, y, { family: MONO, weight: 500, size: 40 * s, align: "right" });
    barcode(ctx, x + 60 * s, y + 40 * s, w - 120 * s, 80 * s, 2026);
    ctx.restore();
    this.footer(ctx, "Receipt", t, d);
  }

  private slideTag(ctx: CanvasRenderingContext2D, t: number, d: number) {
    const s = this.s;
    const { W, H } = this;
    const st = this.stats;
    this.paper(ctx);
    const pad = 72 * s;
    const top = H * (this.tall ? 0.14 : 0.09);
    this.kicker(ctx, "Your travel personality", top, easeOut(clamp(t / 0.5)));
    // Luggage tag swinging on a string.
    const w = W - pad * 2.4;
    const h = Math.min(this.tall ? 900 * s : H - top - 240 * s, w * 1.1);
    const pivotX = W / 2;
    const pivotY = top + 60 * s;
    const swing = Math.sin(t * 3.2) * 0.1 * Math.exp(-t * 0.9) + (1 - easeOut(clamp(t / 0.6))) * 0.35;
    ctx.save();
    ctx.translate(pivotX, pivotY);
    ctx.rotate(swing);
    ctx.strokeStyle = MUSTARD;
    ctx.lineWidth = 5 * s;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(30 * s, 60 * s, 0, 120 * s);
    ctx.stroke();
    ctx.translate(-w / 2, 120 * s);
    ctx.shadowColor = "rgba(60,40,10,0.3)";
    ctx.shadowBlur = 30 * s;
    ctx.shadowOffsetY = 14 * s;
    const c = 90 * s;
    ctx.beginPath();
    ctx.moveTo(c, 0);
    ctx.lineTo(w - c, 0);
    ctx.lineTo(w, c);
    ctx.lineTo(w, h - 26 * s);
    ctx.arcTo(w, h, w - 26 * s, h, 26 * s);
    ctx.lineTo(26 * s, h);
    ctx.arcTo(0, h, 0, h - 26 * s, 26 * s);
    ctx.lineTo(0, c);
    ctx.closePath();
    ctx.fillStyle = RED;
    ctx.fill();
    ctx.shadowColor = "transparent";
    ctx.beginPath();
    ctx.arc(w / 2, 50 * s, 22 * s, 0, Math.PI * 2);
    ctx.fillStyle = PAPER;
    ctx.fill();
    ctx.lineWidth = 6 * s;
    ctx.strokeStyle = "#B8432A";
    ctx.stroke();
    // Inner card.
    rrect(ctx, 40 * s, 120 * s, w - 80 * s, h - 160 * s, 18 * s);
    ctx.fillStyle = CARD;
    ctx.fill();
    const iw = w - 80 * s;
    const a = easeOut(clamp((t - 0.4) / 0.5));
    txt(ctx, "PASSENGER", 80 * s, 200 * s, { family: MONO, weight: 500, size: 26 * s, color: MUTED, spacing: 3 * s, alpha: a });
    txt(ctx, (this.opts.name.trim() || "You").toUpperCase(), 80 * s, 250 * s, { family: MONO, weight: 500, size: 40 * s, alpha: a, maxW: iw - 80 * s });
    // Persona title, wrapped onto two lines if needed.
    const words = st.persona.title.split(" ");
    const lines = words.length > 2 ? [words.slice(0, -1).join(" "), words[words.length - 1]] : [words.join(" ")];
    const titleSize = Math.min(120 * s, (h - 420 * s) / (lines.length + 0.8));
    lines.forEach((ln, i) =>
      txt(ctx, ln, 80 * s, 300 * s + titleSize * (i + 1), { family: SERIF, weight: 900, size: titleSize, maxW: iw - 80 * s, alpha: easeOut(clamp((t - 0.6 - i * 0.15) / 0.5)) })
    );
    txt(ctx, st.persona.line, 80 * s, 300 * s + titleSize * (lines.length + 1) - 10 * s, {
      family: SERIF,
      weight: 500,
      italic: true,
      size: 40 * s,
      color: MUTED,
      maxW: iw - 80 * s,
      alpha: easeOut(clamp((t - 1) / 0.5)),
    });
    barcode(ctx, 80 * s, h - 150 * s, iw - 80 * s, 70 * s, hash(st.persona.title));
    ctx.restore();
    this.footer(ctx, "Persona", t, d);
  }

  /* ---------------- Outro: a passport page ---------------- */

  private drawOutro(ctx: CanvasRenderingContext2D, t: number) {
    const s = this.s;
    const { W, H } = this;
    const st = this.stats;
    this.paper(ctx, "#E9DDC4");
    // Guilloche-ish background lines.
    ctx.save();
    ctx.strokeStyle = "rgba(42,157,143,0.12)";
    ctx.lineWidth = 2 * s;
    for (let i = 0; i < 18; i++) {
      ctx.beginPath();
      for (let x = 0; x <= W; x += 20 * s) {
        const y = (H / 18) * i + Math.sin(x / (90 * s) + i) * 22 * s;
        if (x) ctx.lineTo(x, y);
        else ctx.moveTo(x, y);
      }
      ctx.stroke();
    }
    ctx.restore();
    const pad = 72 * s;
    const top = this.tall ? 180 * s : 90 * s;
    const a = easeOut(clamp(t / 0.6));
    txt(ctx, "PASSPORT · PASSEPORT · PASAPORTE", pad, top, { family: MONO, weight: 500, size: 24 * s, color: TEAL, spacing: 3 * s, alpha: a, maxW: W - pad * 2 });
    txt(ctx, `${this.who()} ${st.label}`, pad, top + 100 * s, { family: SERIF, weight: 900, size: 96 * s, alpha: a, maxW: W - pad * 2 });
    txt(ctx, "in travel", pad, top + 170 * s, { family: SERIF, weight: 500, italic: true, size: 64 * s, alpha: a });

    const rows: [string, string][] = [
      [unitWords().upper, fmtInt(dist(st.miles))],
      ["HOURS", fmtInt(st.minutes / 60)],
      ["LEGS", fmtInt(st.legs)],
      ["COUNTRIES", fmtInt(st.countries.length)],
      ["CITIES", fmtInt(st.cities.length)],
      ["TYPE", st.persona.title.replace(/^The /, "").toUpperCase()],
    ];
    const gy = top + 250 * s;
    const statCols = this.tall ? 2 : 3;
    const colW = (W - pad * 2) / statCols;
    const rowH = this.tall ? 96 * s : 88 * s;
    rows.forEach(([k, v], i) => {
      const al = easeOut(clamp((t - 0.3 - i * 0.08) / 0.4));
      const x = pad + (i % statCols) * colW;
      const y = gy + Math.floor(i / statCols) * rowH;
      txt(ctx, k, x, y, { family: MONO, weight: 500, size: 22 * s, color: MUTED, spacing: 3 * s, alpha: al });
      txt(ctx, v, x, y + 50 * s, { family: MONO, weight: 500, size: 44 * s, alpha: al, maxW: colW - 20 * s });
    });
    // Stamps.
    const areaTop = gy + rowH * Math.ceil(rows.length / statCols) + 30 * s;
    const areaH = H - areaTop - (this.tall ? 220 : 110) * s;
    const list = st.countries.slice(0, 8);
    const cols = this.tall ? 3 : 4;
    const rowsN = Math.ceil(list.length / cols);
    const cw = (W - pad * 2) / cols;
    const chh = areaH / Math.max(1, rowsN);
    const r = Math.min(cw, chh) * 0.38;
    const colors = [RED, TEAL, SKY, PLUM, MUSTARD, INK];
    list.forEach((c, i) => {
      const rnd = seeded(hash(c.item) + 3);
      stamp(
        ctx,
        pad + (i % cols) * cw + cw / 2 + (rnd() - 0.5) * 24 * s,
        areaTop + Math.floor(i / cols) * chh + chh / 2,
        r,
        colors[i % colors.length],
        { top: "VISITED", mid: c.item.length > 12 ? c.item.split(" ").map((w) => w[0]).join("") : c.item, bottom: st.label },
        (rnd() - 0.5) * 0.7,
        clamp((t - 0.9 - i * 0.15) / 0.3),
        i % 3 === 2 ? "rect" : "circle"
      );
    });
    // Machine-readable zone.
    const mrz1 = `P<${(this.opts.name.trim() || "TRAVELER").toUpperCase().replace(/[^A-Z]/g, "")}<<${st.label.replace(/\D/g, "")}<<${st.legs}LEGS`.padEnd(44, "<").slice(0, 44);
    const mrz2 = `${fmtInt(dist(st.miles)).replace(/,/g, "")}${unitWords().upperShort}<<${st.countries.length}CTY<<${shortCode(st.topAirports[0]?.item ?? st.places[0].item)}`.padEnd(44, "<").slice(0, 44);
    const my = H - (this.tall ? 130 : 60) * s;
    txt(ctx, mrz1, W / 2, my - 44 * s, { family: MONO, weight: 500, size: 30 * s, align: "center", maxW: W - pad * 2, alpha: a });
    txt(ctx, mrz2, W / 2, my, { family: MONO, weight: 500, size: 30 * s, align: "center", maxW: W - pad * 2, alpha: a });
  }
}
