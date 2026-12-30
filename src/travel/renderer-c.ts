/**
 * Version C video: Version A's look (dark space, neon globe, gradient story cards) with Version B's
 * set pieces restyled to match: boarding passes per leg, an odometer, passport stamps, a split-flap
 * departure board, a receipt of fast facts and a luggage tag.
 */
import { airlineAccent, airlineLogoWidth, drawAirlineLogo } from "./airlines";
import { chapterEnabled, chapterHold, FUSION_CHAPTERS } from "./chapters";
import { drawAirliner, drawCoach, drawTrain, FLIGHT_PHASE_LABEL, ICONS, MODE_COLOR, phaseFromProgress, WrapRenderer, type CameraMode, type Length, type MapData } from "./renderer";
import { DEFAULT_RECEIPT, resolveFacts } from "./facts";
import { dist, fmtDate, fmtHours, fmtInt, MONTHS, unitWords, type WrapStats } from "./stats";
import { MODE_LABEL, shortCode, type Mode, type Place, type Trip } from "./types";

export interface FusionOptions {
  width: number;
  height: number;
  length: Length;
  name: string;
  pace: number;
  camera?: CameraMode;
  /** Chapter id → include. Omitted chapters follow the Length preset. */
  chapters?: Record<string, boolean>;
  /** Chapter id → length multiplier. 0.7 is shorter, 1.5 is longer. */
  chapterHolds?: Record<string, number>;
  /** Fact ids for the video's Fast facts receipt, in order. */
  facts?: string[];
  /** Trips from every loaded year, for facts that compare against earlier travel. */
  allTrips?: Trip[];
  /** Intro line under the year, e.g. "Year in travel". */
  tagline?: string;
  /** Show the boarding pass during the journey (default on). */
  showPass?: boolean;
  /** Show the date / leg / distance header during the journey (default on). */
  showHeader?: boolean;
  showLogos?: boolean;
  showPhase?: boolean;
  showContrail?: boolean;
  showLabels?: boolean;
  showPastRoutes?: boolean;
}

export { FUSION_CHAPTERS };

const FONT = "Archivo, 'Plus Jakarta Sans', system-ui, sans-serif";
const NAVY = "#060A1C";
const CYAN = "#7CF0FF";
const VIOLET = "#C29BFF";
const PINK = "#FF6B9A";
const GOLD = "#FFD166";

const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));

/** Dark airline colors disappear on the navy ticket, so lift them for text. */
function inkOnDark(hex: string): string {
  const n = hex.replace("#", "");
  if (n.length !== 6) return hex;
  const r = parseInt(n.slice(0, 2), 16) / 255;
  const g = parseInt(n.slice(2, 4), 16) / 255;
  const b = parseInt(n.slice(4, 6), 16) / 255;
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return lum < 0.42 ? "#E8F4FF" : hex;
}

function bandInk(accent: string): string {
  const n = accent.replace("#", "");
  if (n.length !== 6) return NAVY;
  const r = parseInt(n.slice(0, 2), 16) / 255;
  const g = parseInt(n.slice(2, 4), 16) / 255;
  const b = parseInt(n.slice(4, 6), 16) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.45 ? "#F4F7FB" : NAVY;
}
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
  weight?: number;
  size: number;
  color?: string;
  align?: CanvasTextAlign;
  maxW?: number;
  alpha?: number;
  spacing?: number;
}

function txt(ctx: CanvasRenderingContext2D, s: string, x: number, y: number, o: TextOpts): number {
  let size = o.size;
  ctx.save();
  if ("letterSpacing" in ctx) (ctx as unknown as { letterSpacing: string }).letterSpacing = `${o.spacing ?? 0}px`;
  ctx.font = `${o.weight ?? 600} ${Math.round(size)}px ${FONT}`;
  if (o.maxW) {
    const w = ctx.measureText(s).width;
    if (w > o.maxW) {
      size = Math.max(10, size * (o.maxW / w));
      ctx.font = `${o.weight ?? 600} ${Math.round(size)}px ${FONT}`;
      // Rounding the size back up can leave the line a little too wide.
      const fitted = ctx.measureText(s).width;
      if (fitted > o.maxW) {
        size = Math.max(10, size * (o.maxW / fitted));
        ctx.font = `${o.weight ?? 600} ${Math.floor(size)}px ${FONT}`;
      }
    }
  }
  ctx.textAlign = o.align ?? "left";
  ctx.globalAlpha *= o.alpha ?? 1;
  ctx.fillStyle = o.color ?? "#fff";
  ctx.fillText(s, x, y);
  ctx.restore();
  return size;
}

const textWidth = (ctx: CanvasRenderingContext2D, s: string, weight: number, size: number) => {
  ctx.save();
  ctx.font = `${weight} ${Math.round(size)}px ${FONT}`;
  const w = ctx.measureText(s).width;
  ctx.restore();
  return w;
};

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

function barcode(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, seed: number, color: string, vertical = false) {
  const rnd = seeded(seed);
  ctx.save();
  ctx.fillStyle = color;
  const len = vertical ? h : w;
  let p = 0;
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

/** Ticket outline with half-circle notches at the perforation. */
function ticketPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, perfX: number, r: number, n: number) {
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

function stamp(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  color: string,
  lines: { top: string; mid: string; bottom: string },
  rot: number,
  appear: number,
  shape: "circle" | "rect"
) {
  if (appear <= 0) return;
  const k = (appear < 1 ? lerp(1.7, 1, easeOut(appear)) : 1) * (shape === "rect" ? 0.8 : 1);
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.scale(k, k);
  ctx.globalAlpha *= clamp(appear * 1.6) * 0.92;
  ctx.strokeStyle = color;
  ctx.lineWidth = r * 0.07;
  if (shape === "circle") {
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.lineWidth = r * 0.025;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.85, 0, Math.PI * 2);
    ctx.stroke();
  } else {
    rrect(ctx, -r * 1.25, -r * 0.8, r * 2.5, r * 1.6, r * 0.14);
    ctx.stroke();
    ctx.lineWidth = r * 0.025;
    rrect(ctx, -r * 1.14, -r * 0.69, r * 2.28, r * 1.38, r * 0.1);
    ctx.stroke();
  }
  const innerW = shape === "circle" ? r * 1.45 : r * 2.1;
  txt(ctx, lines.top, 0, -r * 0.36, { weight: 800, size: r * 0.19, color, align: "center", maxW: innerW * 0.8, spacing: r * 0.03 });
  txt(ctx, lines.mid, 0, r * 0.15, { weight: 900, size: r * 0.42, color, align: "center", maxW: innerW });
  txt(ctx, lines.bottom, 0, r * 0.52, { weight: 700, size: r * 0.17, color, align: "center", maxW: innerW * 0.8 });
  ctx.restore();
}

/* ------------------------------------------------------------------ */

interface Chapter {
  label: string;
  start: number;
  dur: number;
  /** Playback speed inside this chapter. Above 1, the chapter lasts longer and the animation slows. */
  hold: number;
  draw: (ctx: CanvasRenderingContext2D, local: number, dur: number) => void;
}

interface SlideStyle {
  colors: [string, string];
  ink: string;
}

const TRANSITION = 0.45;

export class FusionRenderer {
  readonly W: number;
  readonly H: number;
  readonly duration: number;
  private s: number;
  private tall: boolean;
  private globe: WrapRenderer;
  private chaptersList: Chapter[] = [];
  private passY: number;
  private passH: number;

  constructor(
    private stats: WrapStats,
    map: MapData,
    private opts: FusionOptions
  ) {
    this.W = opts.width;
    this.H = opts.height;
    this.s = this.W / 1080;
    this.tall = this.H / this.W > 1.45;
    const ratio = this.H / this.W;
    this.globe = new WrapRenderer(stats, map, {
      ...opts,
      hud: "none",
      globeY: this.tall ? 0.44 : ratio > 1.15 ? 0.41 : 0.42,
      globeScale: this.tall ? 0.92 : 0.86,
    });
    this.passH = this.tall ? 440 * this.s : ratio > 1.15 ? 300 * this.s : 250 * this.s;
    this.passY = this.H - this.passH - (this.tall ? 150 : 36) * this.s;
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

  /** Video time at which a trip's leg is under way, or null when it isn't in this edition. */
  legStart(tripId: string): number | null {
    const j = this.chaptersList.find((c) => c.label === "Journey");
    const t = this.globe.legTime(tripId);
    return j && t != null ? j.start + t * j.hold : null;
  }

  private buildChapters(): number {
    const st = this.stats;
    const L = this.opts.length;
    const dur = L === "long" ? 3.3 : 3;
    const on = (id: string) => chapterEnabled(id, L, this.opts.chapters);
    const list: Omit<Chapter, "start">[] = [];
    const add = (id: string, label: string, d: number, ok: boolean, draw: Chapter["draw"]) => {
      if (ok && on(id)) {
        const hold = chapterHold(id, this.opts.chapterHolds);
        list.push({ label, dur: d * hold, hold, draw });
      }
    };
    add("intro", "Intro", this.globe.introLength, true, (c, t) => this.globe.renderIntro(c, t));
    add("journey", "Journey", this.globe.journeyLength, !!this.globe.journeyLength, (c, t) => this.drawJourney(c, t));
    add("distance", "Distance", dur, true, (c, t, d) => this.slideOdometer(c, t, d));
    add("time", "Time", dur, true, (c, t, d) => this.slideTime(c, t, d));
    add("passport", "Passport", dur + 0.4, st.countries.length > 0, (c, t, d) => this.slidePassport(c, t, d));
    add("departures", "Departures", dur + 0.2, !!(st.topAirports.length || st.places.length), (c, t, d) => this.slideBoard(c, t, d));
    add("route", "Route", dur, !!st.topRoute, (c, t, d) => this.slideRoute(c, t, d));
    add("longest", "Longest", dur, !!st.longest, (c, t, d) => this.slideLongest(c, t, d));
    add("calendar", "Calendar", dur, !!st.busiestMonth, (c, t, d) => this.slideCalendar(c, t, d));
    add("carriers", "Carriers", dur, !!st.carriers[0], (c, t, d) => this.slideCarrier(c, t, d));
    add("compass", "Compass", dur, !!(st.extremes && st.home && st.farthestFromHome), (c, t, d) => this.slideCompass(c, t, d));
    add("facts", "Fast facts", dur + 1.2, true, (c, t, d) => this.slideReceipt(c, t, d));
    add("persona", "Persona", dur, true, (c, t, d) => this.slideTag(c, t, d));
    add("summary", "Summary", L === "short" ? 5 : 4.2, true, (c, t) => this.globe.renderOutro(c, t));
    add("passport_page", "Passport page", 5, true, (c, t) => this.drawPassportPage(c, t));
    // Never render an empty video.
    if (!list.length) list.push({ label: "Summary", dur: 5, hold: 1, draw: (c, t) => this.globe.renderOutro(c, t) });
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
    const dur = ch.dur / ch.hold;
    if (i > 0 && t - ch.start < TRANSITION) {
      const prev = this.chaptersList[i - 1];
      prev.draw(ctx, prev.dur / prev.hold - 1e-3, prev.dur / prev.hold);
      const p = easeInOut((t - ch.start) / TRANSITION);
      ctx.save();
      ctx.beginPath();
      ctx.arc(this.W / 2, this.H / 2, p * Math.hypot(this.W, this.H) * 0.55 + 1, 0, Math.PI * 2);
      ctx.clip();
      ch.draw(ctx, local, dur);
      ctx.restore();
    } else ch.draw(ctx, local, dur);
  }

  /* ---------------- Journey: A's globe + boarding pass ---------------- */

  private drawJourney(ctx: CanvasRenderingContext2D, local: number) {
    this.globe.renderJourney(ctx, local);
    const js = this.globe.journeyState(local);
    const s = this.s;
    const { W, H } = this;
    const pad = 64 * s;
    const headH = this.tall ? 420 * s : 220 * s;

    const showHeader = this.opts.showHeader !== false;
    const showPass = this.opts.showPass !== false;
    if (!showHeader && !showPass) return;
    // Legibility gradients.
    const g = ctx.createLinearGradient(0, 0, 0, headH);
    g.addColorStop(0, "rgba(6,10,28,0.95)");
    g.addColorStop(1, "rgba(6,10,28,0)");
    ctx.fillStyle = g;
    if (showHeader) ctx.fillRect(0, 0, W, headH);
    const g2 = ctx.createLinearGradient(0, H, 0, this.passY - 120 * s);
    g2.addColorStop(0, "rgba(6,10,28,0.95)");
    g2.addColorStop(1, "rgba(6,10,28,0)");
    ctx.fillStyle = g2;
    if (showPass) ctx.fillRect(0, this.passY - 120 * s, W, H);
    if (showPass) {
      if (js.overview) this.summaryPass(ctx, easeOut(clamp((local - (this.globe.journeyLength - 2.6)) / 0.6)));
      else if (js.trip) this.boardingPass(ctx, js.trip, js.legIndex, js.legCount, js.q);
    }
    if (!showHeader) return;

    const top = this.tall ? 150 * s : 80 * s;
    const legTxt = js.overview ? `ALL ${js.legCount} LEGS` : `LEG ${String(js.legIndex + 1).padStart(2, "0")} / ${String(js.legCount).padStart(2, "0")}`;
    txt(ctx, `${this.stats.label} IN TRAVEL  ·  ${legTxt}`, pad, top, { size: 28 * s, weight: 700, color: "rgba(255,255,255,0.6)", spacing: 4 * s, maxW: W * 0.62 });
    const multi = this.stats.label.length > 4;
    const title = js.overview
      ? "Every route."
      : fmtDate(js.trip!.date, multi ? { month: "short", day: "numeric", year: "numeric" } : { weekday: "short", month: "long", day: "numeric" });
    txt(ctx, title, pad, top + (this.tall ? 84 : 70) * s, { size: (this.tall ? 66 : 54) * s, weight: 800, maxW: W * 0.6 });
    txt(ctx, fmtInt(dist(js.miles)), W - pad, top + 10 * s, { size: 56 * s, weight: 900, align: "right", color: CYAN });
    txt(ctx, unitWords().upper, W - pad, top + 44 * s, { size: 22 * s, weight: 700, align: "right", color: "rgba(255,255,255,0.6)", spacing: 3 * s });
    txt(ctx, `${js.countries} ${js.countries === 1 ? "COUNTRY" : "COUNTRIES"}`, W - pad, top + (this.tall ? 84 : 72) * s, {
      size: 24 * s,
      weight: 700,
      align: "right",
      spacing: 2 * s,
    });

  }

  private boardingPass(ctx: CanvasRenderingContext2D, t: Trip, idx: number, total: number, q: number) {
    const s = this.s;
    const x = 44 * s;
    const w = this.W - 88 * s;
    const h = this.passH;
    const y = this.passY;
    const perfX = x + w * 0.74;
    const accent = t.mode === "flight" ? airlineAccent(t.carrier, MODE_COLOR.flight) : MODE_COLOR[t.mode];
    const compact = !this.tall;

    ctx.save();
    ticketPath(ctx, x, y, w, h, perfX, 28 * s, 18 * s);
    ctx.fillStyle = "rgba(12,18,52,0.86)";
    ctx.shadowColor = accent;
    ctx.shadowBlur = 22 * s;
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = "rgba(124,240,255,0.35)";
    ctx.lineWidth = 2 * s;
    ctx.stroke();
    ctx.clip();
    const band = h * (compact ? 0.2 : 0.16);
    const bg = ctx.createLinearGradient(x, 0, x + w, 0);
    bg.addColorStop(0, accent);
    bg.addColorStop(1, t.mode === "flight" ? VIOLET : PINK);
    ctx.fillStyle = bg;
    ctx.fillRect(x, y, w, band);
    ctx.restore();

    const kind =
      t.mode === "flight" ? "BOARDING PASS" : t.mode === "train" ? "RAIL TICKET" : t.mode === "bus" ? "BUS TICKET" : t.mode === "car" ? "ROAD TRIP" : t.mode === "boat" ? "FERRY TICKET" : "TRAVEL PASS";
    const bt = band * 0.42;
    const logoSize = band * 0.72;
    const showLogos = this.opts.showLogos !== false;
    const headerInk = bandInk(accent);
    if (t.mode === "flight" && showLogos) {
      const logoW = airlineLogoWidth(t.carrier, logoSize);
      drawAirlineLogo(ctx, t.carrier, x + 18 * s + logoW / 2, y + band / 2, logoSize);
      txt(ctx, kind, x + 28 * s + logoW, y + band / 2 + bt * 0.36, { size: bt, weight: 900, color: headerInk, spacing: 3 * s, maxW: perfX - x - logoW - 80 * s });
    } else if (t.mode === "flight") {
      drawIcon(ctx, t.mode, x + 28 * s + bt * 0.6, y + band / 2, bt * 1.25, headerInk, Math.PI / 2);
      txt(ctx, kind, x + 44 * s + bt * 1.3, y + band / 2 + bt * 0.36, { size: bt, weight: 900, color: headerInk, spacing: 3 * s });
    } else {
      if (t.mode === "bus") drawCoach(ctx, x + 28 * s + bt * 0.6, y + band / 2, 0, bt * 1.8, { color: headerInk });
      else if (t.mode === "train") drawTrain(ctx, x + 28 * s + bt * 0.6, y + band / 2, 0, bt * 2.1, { color: headerInk });
      else drawIcon(ctx, t.mode, x + 28 * s + bt * 0.6, y + band / 2, bt * 1.25, headerInk, 0);
      txt(ctx, kind, x + 44 * s + bt * 1.3, y + band / 2 + bt * 0.36, { size: bt, weight: 900, color: headerInk, spacing: 3 * s });
    }
    txt(ctx, (t.carrier ?? MODE_LABEL[t.mode]).toUpperCase(), perfX - 30 * s, y + band / 2 + bt * 0.34, {
      size: bt * 0.85,
      weight: 800,
      color: headerInk,
      align: "right",
      maxW: (perfX - x) * 0.42,
    });

    const L = x + 34 * s;
    const R = perfX - 34 * s;
    const codeSize = h * (compact ? 0.27 : 0.25);
    const codeY = y + band + h * (compact ? 0.33 : 0.3);
    txt(ctx, shortCode(t.from), L, codeY, { size: codeSize, weight: 900, maxW: (R - L) * 0.33 });
    txt(ctx, shortCode(t.to), R, codeY, { size: codeSize, weight: 900, align: "right", maxW: (R - L) * 0.33 });
    const lx0 = L + (R - L) * 0.41;
    const lx1 = L + (R - L) * 0.59;
    const ly = codeY - codeSize * 0.34;
    ctx.save();
    ctx.strokeStyle = "rgba(255,255,255,0.25)";
    ctx.lineWidth = 3 * s;
    ctx.setLineDash([6 * s, 6 * s]);
    ctx.beginPath();
    ctx.moveTo(lx0, ly);
    ctx.lineTo(lx1, ly);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeStyle = accent;
    ctx.beginPath();
    ctx.moveTo(lx0, ly);
    ctx.lineTo(lerp(lx0, lx1, q), ly);
    ctx.stroke();
    ctx.restore();
    ctx.save();
    if (t.mode === "flight") drawAirliner(ctx, lerp(lx0, lx1, q), ly, Math.PI / 2, 46 * s, { color: accent, lift: q > 0.02 && q < 0.98 ? 1 : 0, pulse: q * 4 });
    else if (t.mode === "bus") drawCoach(ctx, lerp(lx0, lx1, q), ly, Math.PI / 2, 40 * s, { color: accent, pulse: q * 4 });
    else if (t.mode === "train") drawTrain(ctx, lerp(lx0, lx1, q), ly, Math.PI / 2, 52 * s, { color: accent, pulse: q * 4 });
    else drawIcon(ctx, t.mode, lerp(lx0, lx1, q), ly, 42 * s, "#fff");
    ctx.restore();
    if (t.mode === "flight" && this.opts.showPhase !== false) {
      txt(ctx, FLIGHT_PHASE_LABEL[phaseFromProgress(q)].toUpperCase(), (lx0 + lx1) / 2, ly + 34 * s, {
        size: 18 * s,
        weight: 800,
        align: "center",
        color: inkOnDark(accent),
        spacing: 1.5 * s,
      });
    }
    if (!compact || h > 280 * s) {
      const cy = codeY + h * 0.085;
      txt(ctx, t.from.city, L, cy, { size: h * 0.055, weight: 500, color: "rgba(255,255,255,0.7)", maxW: (R - L) * 0.45 });
      txt(ctx, t.to.city, R, cy, { size: h * 0.055, weight: 500, color: "rgba(255,255,255,0.7)", align: "right", maxW: (R - L) * 0.45 });
    }

    const fields: [string, string][] = [["DATE", fmtDate(t.date, { day: "2-digit", month: "short" }).toUpperCase()]];
    if (t.departTime) fields.push(["DEPART", t.departTime]);
    if (t.number) fields.push([t.mode === "flight" ? "FLIGHT" : "ROUTE", t.number]);
    if (t.seat) fields.push(["SEAT", t.seat.length > 6 ? t.seat.split(",").pop()!.trim() : t.seat]);
    if (t.cabin && fields.length < 5) fields.push(["CLASS", t.cabin.split(" ")[0].toUpperCase()]);
    if (fields.length < 4) fields.push(["TIME", fmtHours(t.durationMin)]);
    const fy = y + h - h * (compact ? 0.11 : 0.12);
    const fw = (R - L) / fields.length;
    fields.forEach(([k, v], j) => {
      const fx = L + j * fw;
      txt(ctx, k, fx, fy - h * 0.085, { size: h * 0.04, weight: 700, color: "rgba(255,255,255,0.5)", spacing: 2 * s });
      txt(ctx, v, fx, fy, { size: h * 0.062, weight: 800, maxW: fw - 12 * s });
    });

    ctx.save();
    ctx.strokeStyle = "rgba(255,255,255,0.2)";
    ctx.lineWidth = 2.5 * s;
    ctx.setLineDash([8 * s, 8 * s]);
    ctx.beginPath();
    ctx.moveTo(perfX, y + 24 * s);
    ctx.lineTo(perfX, y + h - 24 * s);
    ctx.stroke();
    ctx.restore();
    const sl = perfX + 26 * s;
    const sw = x + w - 26 * s - sl;
    txt(ctx, "LEG", sl, y + band + h * 0.13, { size: h * 0.045, weight: 700, color: "rgba(255,255,255,0.5)", spacing: 2 * s });
    txt(ctx, `${idx + 1}/${total}`, sl, y + band + h * 0.27, { size: h * 0.13, weight: 900, color: inkOnDark(accent), maxW: sw });
    txt(ctx, `${fmtInt(dist(t.distanceMi))} ${unitWords().upperShort}`, sl, y + band + h * 0.37, { size: h * 0.05, weight: 800, maxW: sw });
    barcode(ctx, sl, y + h - h * 0.38, sw, h * 0.26, hash(t.id + t.date), "rgba(255,255,255,0.85)");
  }

  private summaryPass(ctx: CanvasRenderingContext2D, a: number) {
    const s = this.s;
    const x = 44 * s;
    const w = this.W - 88 * s;
    const h = this.passH;
    const y = this.passY + (1 - a) * 40 * s;
    const perfX = x + w * 0.74;
    ctx.save();
    ctx.globalAlpha = clamp(a * 2);
    ticketPath(ctx, x, y, w, h, perfX, 28 * s, 18 * s);
    const g = ctx.createLinearGradient(x, y, x + w, y + h);
    g.addColorStop(0, "#FF3D7F");
    g.addColorStop(1, "#6D28D9");
    ctx.fillStyle = g;
    ctx.fill();
    ctx.restore();
    const st = this.stats;
    const cells: [string, string][] = [
      [unitWords().upper, fmtInt(dist(st.miles))],
      ["LEGS", fmtInt(st.legs)],
      ["COUNTRIES", fmtInt(st.countries.length)],
    ];
    const cw = (perfX - x - 68 * s) / cells.length;
    cells.forEach(([k, v], j) => {
      const cx = x + 34 * s + j * cw;
      txt(ctx, v, cx, y + h * 0.56, { size: h * 0.22, weight: 900, maxW: cw - 14 * s, alpha: a });
      txt(ctx, k, cx, y + h * 0.72, { size: h * 0.055, weight: 800, color: "rgba(255,255,255,0.75)", spacing: 3 * s, alpha: a });
    });
    txt(ctx, "ADMIT ONE", perfX + 26 * s, y + h * 0.3, { size: h * 0.055, weight: 800, spacing: 2 * s, alpha: a });
    barcode(ctx, perfX + 26 * s, y + h * 0.42, x + w - perfX - 52 * s, h * 0.38, 99, "rgba(255,255,255,0.9)");
  }

  /* ---------------- Slide chrome (A style) ---------------- */

  private slideBg(ctx: CanvasRenderingContext2D, st: SlideStyle, id: string, local: number) {
    const s = this.s;
    const { W, H } = this;
    const g = ctx.createLinearGradient(0, 0, W * 0.4, H);
    g.addColorStop(0, st.colors[0]);
    g.addColorStop(1, st.colors[1]);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    ctx.save();
    const rnd = seeded(hash(id));
    for (let i = 0; i < 4; i++) {
      const bx = rnd() * W;
      const by = rnd() * H;
      const br = (160 + rnd() * 320) * s;
      ctx.globalAlpha = 0.12;
      ctx.strokeStyle = st.ink;
      ctx.lineWidth = (10 + rnd() * 30) * s;
      ctx.beginPath();
      ctx.arc(bx + Math.sin(local * 0.6 + i) * 40 * s, by + Math.cos(local * 0.5 + i) * 40 * s, br, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  private kicker(ctx: CanvasRenderingContext2D, text: string, y: number, local: number, ink: string) {
    const a = easeOut(clamp((local - 0.1) / 0.5));
    txt(ctx, text.toUpperCase(), 80 * this.s, y + (1 - a) * 30 * this.s, { size: 40 * this.s, weight: 800, color: ink, alpha: a * 0.85, spacing: 4 * this.s, maxW: this.W - 160 * this.s });
  }

  private footer(ctx: CanvasRenderingContext2D, ink: string, local: number, dur: number) {
    const s = this.s;
    const pad = 80 * s;
    const { W, H } = this;
    txt(ctx, "TRAVEL WRAP-UP", pad, H - 70 * s, { size: 26 * s, weight: 800, color: ink, alpha: 0.6, spacing: 4 * s });
    ctx.fillStyle = ink === "#fff" ? "rgba(255,255,255,0.3)" : "rgba(0,0,0,0.2)";
    ctx.fillRect(pad, H - 50 * s, W - pad * 2, 5 * s);
    ctx.fillStyle = ink;
    ctx.fillRect(pad, H - 50 * s, (W - pad * 2) * clamp(local / dur), 5 * s);
  }

  private glass(ink: string, strong = false) {
    return ink === "#fff" ? `rgba(255,255,255,${strong ? 0.22 : 0.14})` : `rgba(0,0,0,${strong ? 0.16 : 0.1})`;
  }

  /* ---------------- Slides ---------------- */

  private slideOdometer(ctx: CanvasRenderingContext2D, t: number, d: number) {
    const st = this.stats;
    const sty: SlideStyle = { colors: ["#FF3D7F", "#6D28D9"], ink: "#fff" };
    const s = this.s;
    const { W, H } = this;
    this.slideBg(ctx, sty, "odo", t);
    const cy = H * (this.tall ? 0.42 : 0.44);
    this.kicker(ctx, "You covered", cy - 260 * s, t, sty.ink);
    const pad = 80 * s;
    const digits = String(Math.round(dist(st.miles)));
    const n = Math.max(digits.length, 5);
    const gap = 14 * s;
    const cellW = Math.min(150 * s, (W - pad * 2 - (n - 1) * gap) / n);
    const cellH = cellW * 1.45;
    const prog = easeOut(clamp((t - 0.2) / 1.4));
    const value = dist(st.miles) * prog;
    const shown = String(Math.floor(value)).padStart(n, "0");
    for (let i = 0; i < n; i++) {
      const x = pad + i * (cellW + gap);
      const yTop = cy - cellH * 0.8;
      ctx.save();
      rrect(ctx, x, yTop, cellW, cellH, 18 * s);
      ctx.fillStyle = "rgba(6,10,28,0.55)";
      ctx.fill();
      ctx.strokeStyle = "rgba(255,255,255,0.35)";
      ctx.lineWidth = 2 * s;
      ctx.stroke();
      ctx.clip();
      const roll = i === n - 1 ? value % 1 : 0;
      const dgt = Number(shown[i]);
      txt(ctx, String(dgt), x + cellW / 2, cy + cellH * 0.12 - roll * cellH, { size: cellW * 1.05, weight: 900, align: "center" });
      txt(ctx, String((dgt + 1) % 10), x + cellW / 2, cy + cellH * 1.12 - roll * cellH, { size: cellW * 1.05, weight: 900, align: "center" });
      ctx.fillStyle = "rgba(255,255,255,0.12)";
      ctx.fillRect(x, yTop + cellH / 2 - 1 * s, cellW, 2 * s);
      ctx.restore();
    }
    const a = easeOut(clamp((t - 0.8) / 0.5));
    txt(ctx, unitWords().long, pad, cy + cellH * 0.65 + 40 * s, { size: 64 * s, weight: 800, alpha: a });
    const around = st.aroundEarth >= 1 ? `That's ${st.aroundEarth.toFixed(1)}× around the Earth` : `That's ${Math.round(st.aroundEarth * 100)}% of the way around the Earth`;
    txt(ctx, around, pad, cy + cellH * 0.65 + 110 * s, { size: 38 * s, weight: 500, alpha: a, maxW: W - pad * 2 });
    const rows: [string, string][] = [
      ["Of the way to the Moon", `${st.toMoonPct.toFixed(st.toMoonPct < 10 ? 1 : 0)}%`],
      ["Legs traveled", fmtInt(st.legs)],
      ["Days on the move", fmtInt(st.travelDays)],
    ];
    let y = cy + cellH * 0.65 + 170 * s;
    rows.forEach(([k, v], i) => {
      const al = easeOut(clamp((t - 1.1 - i * 0.12) / 0.5));
      ctx.save();
      ctx.globalAlpha = al;
      rrect(ctx, pad, y, W - pad * 2, 84 * s, 22 * s);
      ctx.fillStyle = this.glass(sty.ink);
      ctx.fill();
      ctx.restore();
      txt(ctx, k, pad + 28 * s, y + 54 * s, { size: 32 * s, weight: 600, alpha: al });
      txt(ctx, v, W - pad - 28 * s, y + 54 * s, { size: 36 * s, weight: 800, align: "right", alpha: al });
      y += 100 * s;
    });
    this.footer(ctx, sty.ink, t, d);
  }

  private slideTime(ctx: CanvasRenderingContext2D, t: number, d: number) {
    const st = this.stats;
    const sty: SlideStyle = { colors: ["#00B894", "#0047FF"], ink: "#fff" };
    const s = this.s;
    const { W, H } = this;
    this.slideBg(ctx, sty, "time", t);
    const pad = 80 * s;
    const top = H * (this.tall ? 0.2 : 0.13);
    this.kicker(ctx, "Time in transit", top, t, sty.ink);
    const hours = (st.minutes / 60) * easeOut(clamp((t - 0.15) / 1.1));
    const pop = easeOutBack(clamp((t - 0.2) / 0.6));
    ctx.save();
    ctx.globalAlpha = clamp(pop);
    txt(ctx, fmtInt(hours), pad, top + 220 * s, { size: 220 * s, weight: 900 });
    ctx.restore();
    const hw = textWidth(ctx, fmtInt(st.minutes / 60), 900, 220 * s);
    txt(ctx, "hours", pad + hw + 24 * s, top + 220 * s, { size: 64 * s, weight: 800, alpha: clamp(pop) });
    txt(ctx, `${(st.minutes / 1440).toFixed(1)} full days on the move`, pad, top + 290 * s, { size: 38 * s, weight: 500, alpha: easeOut(clamp((t - 0.5) / 0.5)) });
    const modes = (Object.keys(st.byMode) as Mode[]).filter((m) => st.byMode[m].legs).sort((a, b) => st.byMode[b].minutes - st.byMode[a].minutes);
    let y = top + 350 * s;
    const th = this.tall ? 150 * s : Math.min(110 * s, (H - y - 120 * s) / Math.max(1, modes.length) - 16 * s);
    const w = W - pad * 2;
    modes.forEach((m, i) => {
      const a = easeOutBack(clamp((t - 0.6 - i * 0.14) / 0.5));
      if (a <= 0) return;
      ctx.save();
      ctx.translate(pad + (1 - a) * W * 0.6, y);
      ticketPath(ctx, 0, 0, w, th, w * 0.76, 20 * s, 12 * s);
      ctx.fillStyle = "rgba(6,10,28,0.45)";
      ctx.fill();
      ctx.strokeStyle = "rgba(255,255,255,0.25)";
      ctx.lineWidth = 2 * s;
      ctx.stroke();
      // Share-of-time fill.
      ctx.clip();
      ctx.fillStyle = MODE_COLOR[m];
      ctx.globalAlpha = 0.25;
      ctx.fillRect(0, 0, w * 0.76 * (st.byMode[m].minutes / st.minutes) * clamp(a), th);
      ctx.globalAlpha = 1;
      ctx.fillRect(0, 0, 10 * s, th);
      ctx.restore();
      drawIcon(ctx, m, pad + (1 - a) * W * 0.6 + 66 * s, y + th / 2, th * 0.42, MODE_COLOR[m], m === "flight" ? Math.PI / 2 : 0);
      const x0 = pad + (1 - a) * W * 0.6;
      txt(ctx, MODE_LABEL[m].toUpperCase(), x0 + 116 * s, y + th * 0.46, { size: th * 0.21, weight: 900, spacing: 2 * s });
      txt(ctx, `${st.byMode[m].legs} legs · ${fmtInt(dist(st.byMode[m].miles))} ${unitWords().short}`, x0 + 116 * s, y + th * 0.76, { size: th * 0.16, weight: 500, color: "rgba(255,255,255,0.75)" });
      txt(ctx, fmtHours(st.byMode[m].minutes), x0 + w * 0.88, y + th * 0.6, { size: th * 0.24, weight: 900, align: "center", maxW: w * 0.21 });
      y += th + 16 * s;
    });
    this.footer(ctx, sty.ink, t, d);
  }

  private slidePassport(ctx: CanvasRenderingContext2D, t: number, d: number) {
    const st = this.stats;
    const sty: SlideStyle = { colors: ["#FFB703", "#FB5607"], ink: "#1a0b00" };
    const s = this.s;
    const { W, H } = this;
    this.slideBg(ctx, sty, "passport", t);
    const pad = 80 * s;
    const top = H * (this.tall ? 0.15 : 0.11);
    this.kicker(ctx, "Passport stamps", top, t, sty.ink);
    const pop = easeOutBack(clamp((t - 0.2) / 0.6));
    ctx.save();
    ctx.globalAlpha = clamp(pop);
    txt(ctx, `${st.countries.length} ${st.countries.length === 1 ? "country" : "countries"}`, pad, top + 140 * s, { size: 130 * s, weight: 900, color: sty.ink, maxW: W - pad * 2 });
    ctx.restore();
    txt(ctx, `${st.cities.length} cities · ${st.continents.join(" · ")}`, pad, top + 200 * s, {
      size: 36 * s,
      weight: 600,
      color: sty.ink,
      alpha: easeOut(clamp((t - 0.4) / 0.5)),
      maxW: W - pad * 2,
    });
    const list = st.countries.slice(0, 9);
    const cols = 3;
    const areaTop = top + 260 * s;
    const areaH = H - areaTop - (this.tall ? 180 : 110) * s;
    const rows = Math.ceil(list.length / cols);
    const cw = (W - pad * 2) / cols;
    const ch = Math.min(areaH / Math.max(rows, 1), cw * 1.05);
    const r = Math.min(cw, ch) * 0.4;
    const inks = ["#1a0b00", "#6D28D9", "#0047FF", "#B91C1C", "#065F46", "#7A0B3D"];
    list.forEach((c, i) => {
      const rnd = seeded(hash(c.item));
      const first = st.trips.find((tr) => tr.to.country === c.item)?.date ?? st.trips.find((tr) => tr.from.country === c.item)?.date ?? "";
      stamp(
        ctx,
        pad + (i % cols) * cw + cw / 2 + (rnd() - 0.5) * 28 * s,
        areaTop + Math.floor(i / cols) * ch + ch / 2 + (rnd() - 0.5) * 28 * s,
        r,
        inks[i % inks.length],
        { top: "ARRIVED", mid: c.item.length > 12 ? c.item.split(" ").map((w) => w[0]).join("") : c.item, bottom: first ? fmtDate(first, { day: "2-digit", month: "short" }).toUpperCase() : "" },
        (rnd() - 0.5) * 0.6,
        clamp((t - 0.6 - i * 0.17) / 0.3),
        i % 3 === 1 ? "rect" : "circle"
      );
    });
    this.footer(ctx, sty.ink, t, d);
  }

  private slideBoard(ctx: CanvasRenderingContext2D, t: number, d: number) {
    const st = this.stats;
    const sty: SlideStyle = { colors: ["#7C3AED", "#120638"], ink: "#fff" };
    const s = this.s;
    const { W, H } = this;
    this.slideBg(ctx, sty, "board", t);
    const pad = 60 * s;
    const top = H * (this.tall ? 0.15 : 0.1);
    this.kicker(ctx, st.topAirports.length ? "Your #1 airport" : "Your #1 place", top, t, sty.ink);
    const first = st.topAirports[0] ?? st.places[0];
    const pop = easeOutBack(clamp((t - 0.2) / 0.6));
    ctx.save();
    ctx.globalAlpha = clamp(pop);
    txt(ctx, shortCode(first.item), pad + 20 * s, top + 190 * s, { size: 190 * s, weight: 900, maxW: W * 0.5 });
    ctx.restore();
    txt(ctx, `${first.item.city} · ${first.count} visits`, pad + 20 * s, top + 250 * s, { size: 40 * s, weight: 700, alpha: easeOut(clamp((t - 0.4) / 0.5)), maxW: W - pad * 2 });
    const rows = (st.topAirports.length ? st.topAirports : st.places).slice(0, 6);
    const bx = pad;
    const by = top + 300 * s;
    const bw = W - pad * 2;
    const rowH = this.tall ? 110 * s : Math.min(80 * s, (H - by - 130 * s) / (rows.length + 1));
    const bh = rowH * (rows.length + 1) + 24 * s;
    rrect(ctx, bx, by, bw, bh, 24 * s);
    ctx.fillStyle = "rgba(6,10,28,0.72)";
    ctx.fill();
    ctx.strokeStyle = "rgba(124,240,255,0.3)";
    ctx.lineWidth = 2 * s;
    ctx.stroke();
    const cols = [0.05, 0.32, 0.84];
    ["DEPARTURES", "CITY", "VISITS"].forEach((h, i) =>
      txt(ctx, h, bx + bw * cols[i], by + rowH * 0.62, { size: rowH * 0.22, weight: 800, color: "rgba(255,255,255,0.5)", spacing: 3 * s })
    );
    const CH = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
    const flap = (text: string, settle: number, seed: number) =>
      [...text].map((c, k) => (t >= settle + k * 0.03 || c === " " ? c : CH[Math.floor((t * 24 + seed * 7 + k * 13) % CH.length)])).join("");
    rows.forEach((r, i) => {
      const y = by + rowH * (i + 1) + 12 * s;
      const settle = 0.5 + i * 0.1;
      const code = shortCode(r.item).slice(0, 4);
      const tileW = rowH * 0.54;
      [...flap(code, settle, i)].forEach((c, k) => {
        const tx = bx + bw * cols[0] + k * (tileW + 6 * s);
        rrect(ctx, tx, y + rowH * 0.12, tileW, rowH * 0.76, 8 * s);
        ctx.fillStyle = "rgba(255,255,255,0.08)";
        ctx.fill();
        ctx.fillStyle = "rgba(6,10,28,0.8)";
        ctx.fillRect(tx, y + rowH * 0.49, tileW, 2 * s);
        txt(ctx, c, tx + tileW / 2, y + rowH * 0.7, { size: rowH * 0.46, weight: 900, color: CYAN, align: "center" });
      });
      txt(ctx, flap(r.item.city.toUpperCase(), settle + 0.15, i + 3), bx + bw * cols[1], y + rowH * 0.64, { size: rowH * 0.3, weight: 700, maxW: bw * 0.48 });
      txt(ctx, flap(String(r.count).padStart(2, "0"), settle + 0.3, i + 9), bx + bw * cols[2], y + rowH * 0.66, { size: rowH * 0.38, weight: 900, color: GOLD });
    });
    this.footer(ctx, sty.ink, t, d);
  }

  private slideRoute(ctx: CanvasRenderingContext2D, t: number, d: number) {
    const r = this.stats.topRoute!;
    const sty: SlideStyle = { colors: ["#0EA5E9", "#0B1E4F"], ink: "#fff" };
    const s = this.s;
    const { W, H } = this;
    this.slideBg(ctx, sty, "route", t);
    const cy = H * 0.46;
    this.kicker(ctx, "Your most traveled route", cy - 340 * s, t, sty.ink);
    const ax = W * 0.24;
    const bx = W * 0.76;
    const prog = easeInOut(clamp((t - 0.4) / 1.2));
    const pos = (f: number): [number, number] => [lerp(ax, bx, f), cy - Math.sin(f * Math.PI) * 220 * s];
    ctx.save();
    ctx.strokeStyle = "rgba(255,255,255,0.3)";
    ctx.lineWidth = 4 * s;
    ctx.setLineDash([14 * s, 12 * s]);
    ctx.beginPath();
    for (let i = 0; i <= 60; i++) {
      const [x, y] = pos(i / 60);
      if (i) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
    }
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeStyle = CYAN;
    ctx.lineWidth = 7 * s;
    ctx.shadowColor = CYAN;
    ctx.shadowBlur = 20 * s;
    ctx.beginPath();
    for (let i = 0; i <= 60 * prog; i++) {
      const [x, y] = pos(i / 60);
      if (i) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
    }
    ctx.stroke();
    ctx.restore();
    const mode = this.stats.trips.find((tr) => (tr.from.code === r.a.code && tr.to.code === r.b.code) || (tr.from.code === r.b.code && tr.to.code === r.a.code))?.mode ?? "flight";
    const [px, py] = pos(prog);
    const [qx, qy] = pos(clamp(prog + 0.01));
    if (mode === "flight") drawIcon(ctx, "flight", px, py, 72 * s, "#fff", Math.atan2(qy - py, qx - px) + Math.PI / 2);
    else {
      ctx.beginPath();
      ctx.arc(px, py, 36 * s, 0, Math.PI * 2);
      ctx.fillStyle = MODE_COLOR[mode];
      ctx.fill();
      drawIcon(ctx, mode, px, py, 44 * s, NAVY);
    }
    const a = easeOut(clamp((t - 0.2) / 0.5));
    for (const [x, p] of [
      [ax, r.a],
      [bx, r.b],
    ] as [number, Place][]) {
      ctx.beginPath();
      ctx.arc(x, cy, 14 * s, 0, Math.PI * 2);
      ctx.fillStyle = "#fff";
      ctx.fill();
      txt(ctx, shortCode(p), x, cy + 120 * s, { size: 120 * s, weight: 900, align: "center", alpha: a, maxW: W * 0.42 });
      txt(ctx, p.city, x, cy + 170 * s, { size: 34 * s, weight: 600, align: "center", alpha: a * 0.85, maxW: W * 0.42 });
    }
    const pop = easeOutBack(clamp((t - 0.9) / 0.6));
    ctx.save();
    ctx.globalAlpha = clamp(pop);
    txt(ctx, `${r.count}×`, W / 2, cy + 370 * s, { size: 200 * s, weight: 900, align: "center", color: CYAN });
    ctx.restore();
    txt(ctx, "back and forth", W / 2, cy + 440 * s, { size: 44 * s, weight: 700, align: "center", alpha: easeOut(clamp((t - 1.1) / 0.5)) });
    this.footer(ctx, sty.ink, t, d);
  }

  private slideLongest(ctx: CanvasRenderingContext2D, t: number, d: number) {
    const lt = this.stats.longest!;
    const sty: SlideStyle = { colors: ["#FF5E3A", "#6B0F3A"], ink: "#fff" };
    const s = this.s;
    const { W, H } = this;
    this.slideBg(ctx, sty, "longest", t);
    const pad = 80 * s;
    const top = H * (this.tall ? 0.2 : 0.12);
    this.kicker(ctx, `Longest ${lt.mode === "flight" ? "flight" : "trip"}`, top, t, sty.ink);
    const pop = easeOutBack(clamp((t - 0.2) / 0.6));
    ctx.save();
    ctx.globalAlpha = clamp(pop);
    txt(ctx, fmtInt(dist(lt.distanceMi) * easeOut(clamp((t - 0.2) / 1.1))), pad, top + 230 * s, { size: 230 * s, weight: 900, maxW: W - pad * 2 });
    ctx.restore();
    txt(ctx, `${unitWords().long} · ${fmtHours(lt.durationMin)}`, pad, top + 300 * s, { size: 56 * s, weight: 800, alpha: easeOut(clamp((t - 0.45) / 0.5)) });
    const a = easeOutBack(clamp((t - 0.6) / 0.6));
    const w = W - pad * 2;
    const h = this.tall ? 400 * s : 280 * s;
    const y = top + 360 * s;
    ctx.save();
    ctx.translate(W / 2, y + h / 2 - (1 - a) * 200 * s);
    ctx.rotate(-0.035 * a);
    ctx.globalAlpha = clamp(a);
    ctx.translate(-w / 2, -h / 2);
    ticketPath(ctx, 0, 0, w, h, w * 0.72, 26 * s, 18 * s);
    ctx.fillStyle = "rgba(6,10,28,0.7)";
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.35)";
    ctx.lineWidth = 2 * s;
    ctx.stroke();
    txt(ctx, shortCode(lt.from), 40 * s, h * 0.48, { size: h * 0.3, weight: 900, maxW: w * 0.28 });
    txt(ctx, shortCode(lt.to), w * 0.68, h * 0.48, { size: h * 0.3, weight: 900, align: "right", maxW: w * 0.28 });
    drawIcon(ctx, lt.mode, w * 0.36, h * 0.37, h * 0.17, MODE_COLOR[lt.mode], lt.mode === "flight" ? Math.PI / 2 : 0);
    txt(ctx, `${lt.from.city} → ${lt.to.city}`, 40 * s, h * 0.68, { size: h * 0.08, weight: 600, color: "rgba(255,255,255,0.75)", maxW: w * 0.64 });
    txt(ctx, [fmtDate(lt.date, { month: "long", day: "numeric" }), lt.carrier, lt.number].filter(Boolean).join(" · "), 40 * s, h * 0.84, { size: h * 0.065, weight: 800, maxW: w * 0.64 });
    barcode(ctx, w * 0.77, h * 0.15, w * 0.18, h * 0.7, hash(lt.id), "rgba(255,255,255,0.85)", true);
    ctx.restore();
    const sf = this.stats.shortestFlight;
    if (sf && sf !== lt) {
      txt(ctx, `Shortest flight: ${sf.from.code} → ${sf.to.code} · ${fmtInt(dist(sf.distanceMi))} ${unitWords().short}`, pad, y + h + 90 * s, {
        size: 34 * s,
        weight: 600,
        alpha: easeOut(clamp((t - 1.2) / 0.5)) * 0.85,
        maxW: W - pad * 2,
      });
    }
    this.footer(ctx, sty.ink, t, d);
  }

  private slideCalendar(ctx: CanvasRenderingContext2D, t: number, d: number) {
    const st = this.stats;
    const sty: SlideStyle = { colors: ["#22C55E", "#053B2B"], ink: "#fff" };
    const s = this.s;
    const { W, H } = this;
    this.slideBg(ctx, sty, "calendar", t);
    const pad = 80 * s;
    const top = H * (this.tall ? 0.15 : 0.1);
    this.kicker(ctx, "Busiest month", top, t, sty.ink);
    const pop = easeOutBack(clamp((t - 0.2) / 0.6));
    ctx.save();
    ctx.globalAlpha = clamp(pop);
    txt(ctx, MONTHS[st.busiestMonth!.month], pad, top + 190 * s, { size: 190 * s, weight: 900, maxW: W - pad * 2 });
    ctx.restore();
    txt(ctx, `${st.busiestMonth!.legs} legs · ${fmtInt(dist(st.busiestMonth!.miles))} ${unitWords().long}`, pad, top + 260 * s, { size: 44 * s, weight: 800, alpha: easeOut(clamp((t - 0.4) / 0.5)) });
    const cols = this.tall ? 3 : 6;
    const rows = 12 / cols;
    const gap = 16 * s;
    const gy = top + 320 * s;
    const cw = (W - pad * 2 - gap * (cols - 1)) / cols;
    const ch = Math.min(cw * 0.9, (H - gy - (this.tall ? 180 : 110) * s - gap * (rows - 1)) / rows);
    const max = Math.max(...st.months.map((m) => m.miles), 1);
    st.months.forEach((m, i) => {
      const a = easeOut(clamp((t - 0.5 - i * 0.05) / 0.4));
      const x = pad + (i % cols) * (cw + gap);
      const y = gy + Math.floor(i / cols) * (ch + gap) + (1 - a) * 20 * s;
      const hot = i === st.busiestMonth!.month;
      ctx.save();
      ctx.globalAlpha = a;
      rrect(ctx, x, y, cw, ch, 18 * s);
      ctx.fillStyle = hot ? "#fff" : `rgba(255,255,255,${0.08 + (m.miles / max) * 0.32})`;
      ctx.fill();
      ctx.restore();
      const ink = hot ? "#053B2B" : "#fff";
      txt(ctx, MONTHS[i].slice(0, 3).toUpperCase(), x + 20 * s, y + 46 * s, { size: 28 * s, weight: 800, color: ink, alpha: a, spacing: 2 * s });
      if (m.legs) {
        txt(ctx, `${m.legs}`, x + 20 * s, y + ch - 22 * s, { size: Math.min(72 * s, ch * 0.45), weight: 900, color: ink, alpha: a });
        txt(ctx, `${fmtInt(dist(m.miles))} ${unitWords().short}`, x + cw - 18 * s, y + ch - 26 * s, { size: 22 * s, weight: 700, color: ink, alpha: a * 0.85, align: "right", maxW: cw * 0.55 });
      }
    });
    this.footer(ctx, sty.ink, t, d);
  }

  private slideCompass(ctx: CanvasRenderingContext2D, t: number, d: number) {
    const st = this.stats;
    const ex = st.extremes!;
    const sty: SlideStyle = { colors: ["#EC4899", "#3B0764"], ink: "#fff" };
    const s = this.s;
    const { W, H } = this;
    this.slideBg(ctx, sty, "compass", t);
    const pad = 80 * s;
    const top = H * (this.tall ? 0.14 : 0.09);
    this.kicker(ctx, "Farthest from home", top, t, sty.ink);
    txt(ctx, st.farthestFromHome!.place.city, pad, top + 140 * s, { size: 130 * s, weight: 900, maxW: W - pad * 2, alpha: clamp(easeOutBack(clamp((t - 0.2) / 0.6))) });
    txt(ctx, `${fmtInt(dist(st.farthestFromHome!.miles))} ${unitWords().long} from ${st.home!.city}`, pad, top + 200 * s, { size: 40 * s, weight: 700, alpha: easeOut(clamp((t - 0.4) / 0.5)), maxW: W - pad * 2 });
    const r = Math.min(W * 0.26, (H - top - 440 * s) * 0.32);
    const cx = W / 2;
    const cy = top + 280 * s + r + 90 * s;
    const spin = (1 - easeOut(clamp((t - 0.2) / 1.2))) * Math.PI * 1.5;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.strokeStyle = "rgba(255,255,255,0.8)";
    ctx.lineWidth = 3 * s;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = "rgba(255,255,255,0.3)";
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.88, 0, Math.PI * 2);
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
      ctx.fillStyle = i === 0 ? CYAN : "#fff";
      ctx.shadowColor = i === 0 ? CYAN : "transparent";
      ctx.shadowBlur = 16 * s;
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
    const lab = (dir: string, p: Place, x: number, y: number, align: CanvasTextAlign, delay: number) => {
      const a = easeOut(clamp((t - delay) / 0.4));
      txt(ctx, dir, x, y, { size: 24 * s, weight: 800, color: CYAN, align, alpha: a, spacing: 3 * s });
      txt(ctx, p.city, x, y + 46 * s, { size: 42 * s, weight: 800, align, alpha: a, maxW: W * 0.36 });
    };
    lab("NORTH", ex.north, cx, cy - r - 90 * s, "center", 1);
    lab("SOUTH", ex.south, cx, cy + r + 50 * s, "center", 1.15);
    lab("WEST", ex.west, pad, cy - 10 * s, "left", 1.3);
    lab("EAST", ex.east, W - pad, cy - 10 * s, "right", 1.45);
    this.footer(ctx, sty.ink, t, d);
  }

  private slideReceipt(ctx: CanvasRenderingContext2D, t: number, d: number) {
    const st = this.stats;
    const sty: SlideStyle = { colors: ["#FACC15", "#C2410C"], ink: "#1c0d00" };
    const s = this.s;
    const { W, H } = this;
    this.slideBg(ctx, sty, "receipt", t);
    // Every chosen fact that the trips can answer, tightened so the slip still fits.
    const rows: [string, string][] = resolveFacts(this.opts.facts ?? DEFAULT_RECEIPT, st, this.opts.allTrips).map((f) => [f.label, f.value]);
    const w = Math.min(W - 120 * s, 860 * s);
    const x = (W - w) / 2;
    const room = H - (this.tall ? 560 : 500) * s;
    const lineH = Math.min(this.tall ? 58 * s : 48 * s, room / Math.max(rows.length, 1));
    const fullH = 230 * s + rows.length * lineH + 220 * s;
    const printed = easeOut(clamp((t - 0.1) / (d * 0.55)));
    const y0 = Math.max(48 * s, Math.min((H - fullH) / 2 - 20 * s, H - fullH - 70 * s));
    const h = fullH * printed;
    ctx.save();
    ctx.shadowColor = "rgba(0,0,0,0.3)";
    ctx.shadowBlur = 30 * s;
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
    ctx.fillStyle = "#FFFDF6";
    ctx.fill();
    ctx.restore();
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y0, w, h);
    ctx.clip();
    const ink = "#1c0d00";
    let y = y0 + 84 * s;
    txt(ctx, "FAST FACTS", x + w / 2, y, { size: 46 * s, weight: 900, color: ink, align: "center", spacing: 6 * s });
    txt(ctx, `TRAVEL WRAP-UP · ${st.label}`, x + w / 2, y + 44 * s, { size: 22 * s, weight: 700, color: "#7a6a55", align: "center", spacing: 3 * s });
    y += 100 * s;
    const dash = (yy: number) => {
      ctx.save();
      ctx.strokeStyle = ink;
      ctx.setLineDash([8 * s, 8 * s]);
      ctx.lineWidth = 2 * s;
      ctx.beginPath();
      ctx.moveTo(x + 40 * s, yy);
      ctx.lineTo(x + w - 40 * s, yy);
      ctx.stroke();
      ctx.restore();
    };
    dash(y - 20 * s);
    const fs = Math.min(32 * s, lineH * 0.55);
    const left = x + 48 * s;
    const right = x + w - 48 * s;
    const inner = right - left;
    const gap = 22 * s;
    for (const [k, v] of rows) {
      y += lineH;
      const baseline = y - lineH * 0.3;
      // Keep the label and the value in their own columns, with room for a dotted leader.
      let size = fs;
      let kw = textWidth(ctx, k, 600, size);
      let vw = textWidth(ctx, v, 800, size);
      while (size > 16 * s && kw + vw + gap > inner) {
        size -= 1;
        kw = textWidth(ctx, k, 600, size);
        vw = textWidth(ctx, v, 800, size);
      }
      const labelMax = Math.max(inner * 0.42, inner - vw - gap);
      const valueMax = Math.max(inner * 0.36, inner - Math.min(kw, labelMax) - gap);
      txt(ctx, k, left, baseline, { size, weight: 600, color: ink, maxW: labelMax });
      txt(ctx, v, right, baseline, { size, weight: 800, color: ink, align: "right", maxW: valueMax });
      const drawnLabel = Math.min(textWidth(ctx, k, 600, size), labelMax);
      const drawnValue = Math.min(textWidth(ctx, v, 800, size), valueMax);
      const dotFrom = left + drawnLabel + 10 * s;
      const dotTo = right - drawnValue - 10 * s;
      if (dotTo - dotFrom > 16 * s) {
        ctx.save();
        ctx.fillStyle = "#c4b39a";
        for (let dx = dotFrom; dx < dotTo; dx += 8 * s) {
          ctx.beginPath();
          ctx.arc(dx, baseline - size * 0.28, 1.6 * s, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
    }
    dash(y + 10 * s);
    y += 70 * s;
    txt(ctx, `TOTAL ${unitWords().upper}`, x + 50 * s, y, { size: 40 * s, weight: 900, color: ink });
    txt(ctx, fmtInt(dist(st.miles)), x + w - 50 * s, y, { size: 40 * s, weight: 900, color: ink, align: "right" });
    barcode(ctx, x + 60 * s, y + 36 * s, w - 120 * s, 76 * s, 2026, ink);
    ctx.restore();
    this.footer(ctx, sty.ink, t, d);
  }

  private slideTag(ctx: CanvasRenderingContext2D, t: number, d: number) {
    const st = this.stats;
    const sty: SlideStyle = { colors: ["#A855F7", "#E11D48"], ink: "#fff" };
    const s = this.s;
    const { W, H } = this;
    this.slideBg(ctx, sty, "tag", t);
    const top = H * (this.tall ? 0.13 : 0.09);
    this.kicker(ctx, "Your travel personality", top, t, sty.ink);
    const w = W - 80 * s * 2.4;
    const h = Math.min(this.tall ? 880 * s : H - top - 230 * s, w * 1.1);
    const swing = Math.sin(t * 3.2) * 0.1 * Math.exp(-t * 0.9) + (1 - easeOut(clamp(t / 0.6))) * 0.35;
    ctx.save();
    ctx.translate(W / 2, top + 60 * s);
    ctx.rotate(swing);
    ctx.strokeStyle = "rgba(255,255,255,0.8)";
    ctx.lineWidth = 5 * s;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(30 * s, 60 * s, 0, 120 * s);
    ctx.stroke();
    ctx.translate(-w / 2, 120 * s);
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
    ctx.fillStyle = "rgba(6,10,28,0.82)";
    ctx.shadowColor = "rgba(0,0,0,0.35)";
    ctx.shadowBlur = 40 * s;
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = "rgba(255,255,255,0.35)";
    ctx.lineWidth = 2 * s;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(w / 2, 52 * s, 22 * s, 0, Math.PI * 2);
    ctx.fillStyle = "#A855F7";
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.7)";
    ctx.lineWidth = 5 * s;
    ctx.stroke();
    const a = easeOut(clamp((t - 0.4) / 0.5));
    const iw = w - 120 * s;
    txt(ctx, "PASSENGER", 60 * s, 160 * s, { size: 24 * s, weight: 800, color: "rgba(255,255,255,0.55)", spacing: 3 * s, alpha: a });
    txt(ctx, (this.opts.name.trim() || "You").toUpperCase(), 60 * s, 210 * s, { size: 44 * s, weight: 900, alpha: a, maxW: iw });
    const words = st.persona.title.split(" ");
    const lines = words.length > 2 ? [words.slice(0, -1).join(" "), words[words.length - 1]] : [words.join(" ")];
    const size = Math.min(120 * s, (h - 420 * s) / (lines.length + 0.8));
    const grad = ctx.createLinearGradient(60 * s, 0, 60 * s + iw, 0);
    grad.addColorStop(0, CYAN);
    grad.addColorStop(0.5, VIOLET);
    grad.addColorStop(1, PINK);
    lines.forEach((ln, i) => txt(ctx, ln, 60 * s, 270 * s + size * (i + 1), { size, weight: 900, color: grad as unknown as string, maxW: iw, alpha: easeOut(clamp((t - 0.6 - i * 0.15) / 0.5)) }));
    txt(ctx, st.persona.line, 60 * s, 270 * s + size * (lines.length + 1) - 10 * s, { size: 38 * s, weight: 600, color: "rgba(255,255,255,0.8)", maxW: iw, alpha: easeOut(clamp((t - 1) / 0.5)) });
    barcode(ctx, 60 * s, h - 140 * s, iw, 64 * s, hash(st.persona.title), "rgba(255,255,255,0.85)");
    ctx.restore();
    this.footer(ctx, sty.ink, t, d);
  }

  /* ---------------- A's carrier slide ---------------- */

  private slideCarrier(ctx: CanvasRenderingContext2D, t: number, d: number) {
    const st = this.stats;
    const sty: SlideStyle = { colors: ["#38BDF8", "#1E3A8A"], ink: "#fff" };
    const s = this.s;
    const { W, H } = this;
    this.slideBg(ctx, sty, "carrier", t);
    const pad = 80 * s;
    const cy = H * (this.tall ? 0.42 : 0.44);
    this.kicker(ctx, "You rode with", cy - 230 * s, t, sty.ink);
    const top = st.carriers[0];
    const pop = easeOutBack(clamp((t - 0.2) / 0.6));
    const logoH = 112 * s;
    const logoW = airlineLogoWidth(top.item, logoH);
    const nameX = pad + logoW + 28 * s;
    ctx.save();
    ctx.globalAlpha = clamp(pop);
    ctx.translate(pad + logoW / 2, cy - 24 * s);
    ctx.scale(0.88 + 0.12 * pop, 0.88 + 0.12 * pop);
    drawAirlineLogo(ctx, top.item, 0, 0, logoH);
    ctx.restore();
    ctx.save();
    ctx.translate(nameX, cy - 8 * s);
    ctx.scale(0.88 + 0.12 * pop, 0.88 + 0.12 * pop);
    ctx.globalAlpha = clamp(pop);
    txt(ctx, top.item, 0, 0, { size: 96 * s, weight: 900, maxW: W - nameX - pad });
    ctx.restore();
    txt(ctx, `${top.count} times`, nameX, cy + 72 * s, { size: 52 * s, weight: 800, alpha: easeOut(clamp((t - 0.45) / 0.5)) });
    if (st.vehicles[0]) txt(ctx, `Favorite ride: ${st.vehicles[0].item}`, pad, cy + 150 * s, { size: 36 * s, weight: 500, alpha: easeOut(clamp((t - 0.6) / 0.5)), maxW: W - pad * 2 });
    let y = cy + 250 * s;
    st.carriers.slice(1, 5).forEach((c, i) => {
      const al = easeOut(clamp((t - 0.8 - i * 0.12) / 0.5));
      const rowY = y + (1 - al) * 30 * s;
      ctx.save();
      ctx.globalAlpha = al;
      rrect(ctx, pad, rowY, W - pad * 2, 84 * s, 22 * s);
      ctx.fillStyle = this.glass(sty.ink);
      ctx.fill();
      ctx.restore();
      const rowLogoH = 52 * s;
      const rowLogoW = airlineLogoWidth(c.item, rowLogoH);
      ctx.save();
      ctx.globalAlpha = al;
      drawAirlineLogo(ctx, c.item, pad + 16 * s + rowLogoW / 2, rowY + 42 * s, rowLogoH);
      ctx.restore();
      txt(ctx, `${i + 2}. ${c.item}`, pad + 28 * s + rowLogoW, rowY + 54 * s, { size: 32 * s, weight: 600, alpha: al, maxW: (W - pad * 2) * 0.55 });
      txt(ctx, `${c.count}`, W - pad - 28 * s, rowY + 54 * s, { size: 36 * s, weight: 800, align: "right", alpha: al });
      y += 100 * s;
    });
    this.footer(ctx, sty.ink, t, d);
  }

  /* ---------------- B's passport page, in A's look ---------------- */

  private drawPassportPage(ctx: CanvasRenderingContext2D, t: number) {
    const s = this.s;
    const { W, H } = this;
    const st = this.stats;
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, "#0A1030");
    g.addColorStop(1, NAVY);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    // Guilloche lines.
    ctx.save();
    ctx.lineWidth = 2 * s;
    for (let i = 0; i < 18; i++) {
      ctx.strokeStyle = i % 2 ? "rgba(124,240,255,0.07)" : "rgba(194,155,255,0.07)";
      ctx.beginPath();
      for (let x = 0; x <= W; x += 20 * s) {
        const y = (H / 18) * i + Math.sin(x / (90 * s) + i + t * 0.4) * 22 * s;
        if (x) ctx.lineTo(x, y);
        else ctx.moveTo(x, y);
      }
      ctx.stroke();
    }
    ctx.restore();
    const pad = 72 * s;
    const top = this.tall ? 180 * s : 90 * s;
    const a = easeOut(clamp(t / 0.6));
    const n = this.opts.name.trim();
    const who = n ? `${n}${/s$/i.test(n) ? "'" : "'s"}` : "My";
    txt(ctx, "PASSPORT · PASSEPORT · PASAPORTE", pad, top, { size: 24 * s, weight: 800, color: CYAN, spacing: 4 * s, alpha: a, maxW: W - pad * 2 });
    txt(ctx, `${who} ${st.label}`, pad, top + 100 * s, { size: 96 * s, weight: 900, alpha: a, maxW: W - pad * 2 });
    const grad = ctx.createLinearGradient(pad, 0, pad + 400 * s, 0);
    grad.addColorStop(0, CYAN);
    grad.addColorStop(0.5, VIOLET);
    grad.addColorStop(1, PINK);
    txt(ctx, "in travel", pad, top + 170 * s, { size: 64 * s, weight: 800, color: grad as unknown as string, alpha: a });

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
      txt(ctx, k, x, y, { size: 22 * s, weight: 800, color: "rgba(255,255,255,0.55)", spacing: 3 * s, alpha: al });
      txt(ctx, v, x, y + 50 * s, { size: 46 * s, weight: 900, alpha: al, maxW: colW - 20 * s });
    });
    const areaTop = gy + rowH * Math.ceil(rows.length / statCols) + 30 * s;
    const areaH = H - areaTop - (this.tall ? 220 : 110) * s;
    const list = st.countries.slice(0, 8);
    const cols = this.tall ? 3 : 4;
    const rowsN = Math.ceil(list.length / cols);
    const cw = (W - pad * 2) / cols;
    const chh = areaH / Math.max(1, rowsN);
    const r = Math.min(cw, chh) * 0.38;
    const colors = [CYAN, VIOLET, PINK, "#FFA45C", "#5CFFB8", GOLD];
    list.forEach((c, i) => {
      const rnd = seeded(hash(c.item) + 3);
      ctx.save();
      ctx.shadowColor = colors[i % colors.length];
      ctx.shadowBlur = 14 * s;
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
      ctx.restore();
    });
    const top1 = st.topAirports[0]?.item ?? st.places[0]?.item;
    const mrz1 = `P<${(n || "TRAVELER").toUpperCase().replace(/[^A-Z]/g, "")}<<${st.label.replace(/\D/g, "")}<<${st.legs}LEGS`.padEnd(44, "<").slice(0, 44);
    const mrz2 = `${Math.round(dist(st.miles))}${unitWords().upperShort}<<${st.countries.length}CTY<<${top1 ? shortCode(top1) : "XXX"}`.padEnd(44, "<").slice(0, 44);
    const my = H - (this.tall ? 130 : 56) * s;
    txt(ctx, mrz1, W / 2, my - 44 * s, { size: 30 * s, weight: 600, align: "center", color: "rgba(255,255,255,0.75)", maxW: W - pad * 2, alpha: a });
    txt(ctx, mrz2, W / 2, my, { size: 30 * s, weight: 600, align: "center", color: "rgba(255,255,255,0.75)", maxW: W - pad * 2, alpha: a });
  }
}
