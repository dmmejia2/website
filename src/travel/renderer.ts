import { geoGraticule10, geoOrthographic, geoPath, geoRotation, type GeoPermissibleObjects } from "d3-geo";
import { airlineAccent, airlineLogoWidth, drawAirlineLogo } from "./airlines";
import { chapterEnabled, chapterHold, GLOBE_SLIDE_CHAPTER } from "./chapters";
import { DEFAULT_RECEIPT, resolveFacts } from "./facts";
import { angularDeg, greatCircle } from "./geo";
import { dist, fmtDate, fmtHours, fmtInt, MONTHS, unitWords, type WrapStats } from "./stats";
import { MODE_LABEL, shortCode, type Mode, type Trip } from "./types";

/* ------------------------------------------------------------------ */
/* Map data                                                            */
/* ------------------------------------------------------------------ */

export interface MapData {
  land: GeoPermissibleObjects;
  borders: GeoPermissibleObjects;
}

let mapPromise: Promise<MapData> | null = null;
export function loadMap(): Promise<MapData> {
  mapPromise ??= Promise.all([import("topojson-client"), import("world-atlas/countries-50m.json")]).then(([topo, mod]) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const world = (mod as any).default ?? mod;
    return {
      land: topo.feature(world, world.objects.land) as unknown as GeoPermissibleObjects,
      borders: topo.mesh(world, world.objects.countries, (a: unknown, b: unknown) => a !== b) as unknown as GeoPermissibleObjects,
    };
  });
  return mapPromise;
}

/* ------------------------------------------------------------------ */
/* Options & palette                                                   */
/* ------------------------------------------------------------------ */

export type Length = "short" | "standard" | "long";

export interface RenderOptions {
  width: number;
  height: number;
  length: Length;
  /** Shown as "<NAME>'S" on the intro. Empty = "MY". */
  name: string;
  /** Plane speed multiplier: 0.25 (slowest) … 2 (fastest). Lower = longer journey. */
  pace: number;
  /** "route" frames each trip, "follow" zooms in and tracks the vehicle, "wide" never zooms in. */
  camera?: CameraMode;
  /** Intro line under the year (Version C lets people edit it). */
  tagline?: string;
  /** Version C hooks (Version A leaves these unset). "none" draws the globe without A's text overlay. */
  hud?: "full" | "none";
  /** Vertical globe center as a fraction of height. */
  globeY?: number;
  /** Multiplier on the globe's on-screen size. */
  globeScale?: number;
  /** Chapter id → include. Omitted chapters follow the Length preset. */
  chapters?: Record<string, boolean>;
  /** Chapter id → length multiplier. 0.7 is shorter, 1.5 is longer. */
  chapterHolds?: Record<string, number>;
  showHeader?: boolean;
  /** Show the boarding pass during the journey (default on). */
  showPass?: boolean;
  showLogos?: boolean;
  showPhase?: boolean;
  showContrail?: boolean;
  showLabels?: boolean;
  showPastRoutes?: boolean;
  /** Fact ids for the Fast facts slide, in order. */
  facts?: string[];
}

export type CameraMode = "route" | "follow" | "wide";

/** What is happening on the journey at a given moment, for overlays drawn by another renderer. */
export interface JourneyState {
  trip?: Trip;
  legIndex: number;
  legCount: number;
  q: number;
  overview: boolean;
  miles: number;
  countries: number;
}

export const MODE_COLOR: Record<Mode, string> = {
  flight: "#7CF0FF",
  train: "#C29BFF",
  bus: "#FFA45C",
  car: "#FF6B9A",
  boat: "#5CFFB8",
  other: "#E5E7EB",
};

const FONT = "Archivo, 'Plus Jakarta Sans', system-ui, sans-serif";
const BG = "#060A1C";

export const ICONS: Record<Mode, string> = {
  flight:
    "M12 1.5c.9 0 1.6.8 1.6 1.7v5.7l8.4 5v2.2l-8.4-2.6v4.9l2.6 1.9v1.8L12 21l-4.2 1.1v-1.8l2.6-1.9v-4.9L2 16.1v-2.2l8.4-5V3.2c0-.9.7-1.7 1.6-1.7z",
  car: "M5 11l1.6-4.6A2 2 0 0 1 8.5 5h7a2 2 0 0 1 1.9 1.4L19 11h.5A1.5 1.5 0 0 1 21 12.5V17a1 1 0 0 1-1 1h-1v1.5a1.5 1.5 0 0 1-3 0V18H8v1.5a1.5 1.5 0 0 1-3 0V18H4a1 1 0 0 1-1-1v-4.5A1.5 1.5 0 0 1 4.5 11H5zm2.2 0h9.6l-1.2-3.4a1 1 0 0 0-.9-.6H9.3a1 1 0 0 0-.9.6L7.2 11zM6.5 13a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3zm11 0a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3z",
  bus: "M6 2h12a2 2 0 0 1 2 2v13a2 2 0 0 1-1 1.7V20a1 1 0 0 1-1 1h-1a1 1 0 0 1-1-1v-1H8v1a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-1.3A2 2 0 0 1 4 17V4a2 2 0 0 1 2-2zm0 3v6h12V5H6zm1.5 8.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3zm9 0a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3z",
  train:
    "M8 2h8a4 4 0 0 1 4 4v10a3 3 0 0 1-2.2 2.9L19.5 21h-2.2L16 19H8l-1.3 2H4.5l1.7-2.1A3 3 0 0 1 4 16V6a4 4 0 0 1 4-4zM6 7v4h12V7H6zm2 7a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3zm8 0a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3z",
  boat: "M11 2h2l.7 2H17v6l3 1.1-2.4 6.7c-.7.3-1.5.4-2.3.4-1.3 0-2.6-.5-3.3-1.1-.7.6-2 1.1-3.3 1.1-.8 0-1.6-.1-2.3-.4L4 11.1 7 10V4h3.3L11 2zM9 6v3.3l3-1.1 3 1.1V6H9zM2 20.2c1.1.6 2.4.9 3.6.9 1.3 0 2.6-.4 3.3-1 .7.6 1.9 1 3.1 1s2.4-.4 3.1-1c.7.6 2 1 3.3 1 1.2 0 2.5-.3 3.6-.9V22c-1.1.5-2.3.8-3.6.8-1.2 0-2.4-.3-3.3-.8-.9.5-2 .8-3.1.8s-2.2-.3-3.1-.8c-.9.5-2.1.8-3.3.8-1.3 0-2.5-.3-3.6-.8v-1.8z",
  other: "M12 2a7 7 0 0 1 7 7c0 5-7 13-7 13S5 14 5 9a7 7 0 0 1 7-7zm0 4a3 3 0 1 0 0 6 3 3 0 0 0 0-6z",
};
const iconPaths = new Map<Mode, Path2D>();
const icon = (m: Mode) => {
  let p = iconPaths.get(m);
  if (!p) {
    p = new Path2D(ICONS[m]);
    iconPaths.set(m, p);
  }
  return p;
};

/* ------------------------------------------------------------------ */
/* Easing & helpers                                                    */
/* ------------------------------------------------------------------ */

const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const easeOut = (t: number) => 1 - (1 - t) ** 3;
const easeOutBack = (t: number) => {
  const c = 1.5;
  return 1 + (c + 1) * (t - 1) ** 3 + c * (t - 1) ** 2;
};

export type FlightPhase = "taxi" | "climb" | "cruise" | "descent" | "arrival";

export const FLIGHT_PHASE_LABEL: Record<FlightPhase, string> = {
  taxi: "At the gate",
  climb: "Climbing",
  cruise: "Cruising",
  descent: "Descending",
  arrival: "Arriving",
};

/**
 * Turn a leg's clock (0–1) into distance traveled.
 * The plane holds at the gate, accelerates through the climb, cruises at a steady speed, then slows onto the arrival.
 */
/** Smoothstep, then a little more ease so climb and descent feel intentional. */
const flightEase = (t: number) => {
  const x = clamp(t);
  const s = x * x * (3 - 2 * x);
  return s * s * (3 - 2 * s);
};

export function flightAlong(clock: number): number {
  const p = clamp(clock);
  const taxi = 0.09;
  const climbT = 0.16;
  const descentT = 0.16;
  const arrival = 0.07;
  const cruiseT = 1 - taxi - climbT - descentT - arrival;
  if (p <= taxi) return 0;
  if (p >= 1 - arrival) return 1;
  const u = p - taxi;
  const climbDist = 0.12;
  const descentDist = 0.11;
  const cruiseDist = 1 - climbDist - descentDist;
  if (u <= climbT) return climbDist * flightEase(u / climbT);
  if (u <= climbT + cruiseT) return climbDist + cruiseDist * ((u - climbT) / cruiseT);
  return climbDist + cruiseDist + descentDist * flightEase((u - climbT - cruiseT) / descentT);
}

/** 0 on the ground, 1 in cruise. Climb and descent are the curved parts of the flight. */
export function flightLift(q: number): number {
  const edge = 0.18;
  if (q <= 0 || q >= 1) return 0;
  if (q < edge) return flightEase(q / edge);
  if (q > 1 - edge) return flightEase((1 - q) / edge);
  return 1;
}

export function phaseFromProgress(q: number): FlightPhase {
  if (q <= 0.001) return "taxi";
  if (q >= 0.999) return "arrival";
  if (q < 0.13) return "climb";
  if (q > 0.9) return "descent";
  return "cruise";
}

const wrapAngle = (a: number) => {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
};

/** Top-down airliner. Nose points up before `heading` is applied. `heading` is a canvas rotation. */
/** A coach seen from above, nose toward the top of the drawing before rotation. */
export function drawCoach(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  heading: number,
  size: number,
  opts: { color: string; pulse?: number }
) {
  const pulse = opts.pulse ?? 0;
  const bob = Math.sin(pulse * 9) * size * 0.012;
  ctx.save();
  ctx.translate(x, y + bob);
  ctx.rotate(heading);
  const u = size / 100;
  ctx.scale(u, u);
  ctx.lineJoin = "round";
  ctx.lineCap = "round";

  ctx.save();
  ctx.globalAlpha = 0.28;
  ctx.fillStyle = "#020617";
  ctx.beginPath();
  ctx.ellipse(3, 8, 22, 46, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Wheels sit outside the body so the silhouette reads as a bus, not a badge.
  ctx.fillStyle = "#121826";
  for (const wy of [-28, 26]) {
    ctx.beginPath();
    ctx.roundRect(-24, wy, 8, 16, 2);
    ctx.roundRect(16, wy, 8, 16, 2);
    ctx.fill();
  }

  ctx.beginPath();
  ctx.roundRect(-18, -48, 36, 96, 10);
  const body = ctx.createLinearGradient(-18, 0, 18, 0);
  body.addColorStop(0, "#d7dee8");
  body.addColorStop(0.35, "#ffffff");
  body.addColorStop(0.7, opts.color);
  body.addColorStop(1, "#c5ced8");
  ctx.fillStyle = body;
  ctx.fill();
  ctx.strokeStyle = "rgba(15, 23, 42, 0.45)";
  ctx.lineWidth = 1.4;
  ctx.stroke();

  // Windshield, destination band, and a row of side windows.
  ctx.fillStyle = "#1c3148";
  ctx.beginPath();
  ctx.roundRect(-13, -44, 26, 12, 3);
  ctx.fill();
  ctx.fillStyle = opts.color;
  ctx.fillRect(-18, -30, 36, 7);
  ctx.fillStyle = "#d7ecf8";
  for (const wy of [-18, -6, 6, 18]) {
    ctx.fillRect(-14, wy, 10, 8);
    ctx.fillRect(4, wy, 10, 8);
  }
  ctx.fillStyle = "#1c3148";
  ctx.beginPath();
  ctx.roundRect(-12, 32, 24, 10, 3);
  ctx.fill();

  // Headlights and a small roof hatch.
  ctx.fillStyle = "#fff6d8";
  ctx.beginPath();
  ctx.ellipse(-11, -46, 3.2, 2.2, 0, 0, Math.PI * 2);
  ctx.ellipse(11, -46, 3.2, 2.2, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "rgba(255,255,255,0.7)";
  ctx.fillRect(-6, 2, 12, 8);
  ctx.restore();
}

/** A passenger train seen from above, nose toward the top of the drawing before rotation. */
export function drawTrain(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  heading: number,
  size: number,
  opts: { color: string; pulse?: number }
) {
  const pulse = opts.pulse ?? 0;
  const bob = Math.sin(pulse * 7) * size * 0.008;
  ctx.save();
  ctx.translate(x, y + bob);
  ctx.rotate(heading);
  const u = size / 120;
  ctx.scale(u, u);
  ctx.lineJoin = "round";
  ctx.lineCap = "round";

  ctx.save();
  ctx.globalAlpha = 0.28;
  ctx.fillStyle = "#020617";
  ctx.beginPath();
  ctx.ellipse(2, 8, 16, 58, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Rails under the cars, so the silhouette reads as a train even when it is small.
  ctx.strokeStyle = "rgba(226, 232, 240, 0.55)";
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(-7, -62);
  ctx.lineTo(-7, 60);
  ctx.moveTo(7, -62);
  ctx.lineTo(7, 60);
  ctx.stroke();

  const car = (top: number, h: number, nose: boolean) => {
    ctx.beginPath();
    if (nose) {
      ctx.moveTo(0, top);
      ctx.quadraticCurveTo(13, top + 8, 13, top + 22);
      ctx.lineTo(13, top + h);
      ctx.lineTo(-13, top + h);
      ctx.lineTo(-13, top + 22);
      ctx.quadraticCurveTo(-13, top + 8, 0, top);
    } else {
      ctx.roundRect(-13, top, 26, h, 6);
    }
    ctx.closePath();
    const body = ctx.createLinearGradient(-13, 0, 13, 0);
    body.addColorStop(0, "#d5dde8");
    body.addColorStop(0.4, "#ffffff");
    body.addColorStop(0.75, opts.color);
    body.addColorStop(1, "#c3ccd8");
    ctx.fillStyle = body;
    ctx.fill();
    ctx.strokeStyle = "rgba(15, 23, 42, 0.5)";
    ctx.lineWidth = 1.3;
    ctx.stroke();
  };

  // Bogies sit outside the bodies.
  ctx.fillStyle = "#121826";
  for (const wy of [-36, -16, 16, 40]) {
    ctx.beginPath();
    ctx.roundRect(-17, wy, 6, 12, 2);
    ctx.roundRect(11, wy, 6, 12, 2);
    ctx.fill();
  }

  car(-58, 52, true);
  car(2, 54, false);

  // Coupler between the locomotive and the coach.
  ctx.fillStyle = "#334155";
  ctx.fillRect(-3, -8, 6, 12);

  ctx.fillStyle = "#1c3148";
  ctx.beginPath();
  ctx.moveTo(0, -52);
  ctx.quadraticCurveTo(8, -46, 8, -38);
  ctx.lineTo(-8, -38);
  ctx.quadraticCurveTo(-8, -46, 0, -52);
  ctx.fill();

  ctx.fillStyle = opts.color;
  ctx.fillRect(-13, -28, 26, 5);
  ctx.fillRect(-13, 10, 26, 5);

  ctx.fillStyle = "#d7ecf8";
  for (const wy of [-20, -10, 0]) {
    ctx.fillRect(-9, wy, 7, 6);
    ctx.fillRect(2, wy, 7, 6);
  }
  for (const wy of [20, 30, 40]) {
    ctx.fillRect(-9, wy, 7, 6);
    ctx.fillRect(2, wy, 7, 6);
  }

  // Pantograph on the locomotive roof.
  ctx.strokeStyle = "#e2e8f0";
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(-6, -34);
  ctx.lineTo(0, -40);
  ctx.lineTo(6, -34);
  ctx.stroke();

  ctx.fillStyle = "#fff6d8";
  ctx.beginPath();
  ctx.ellipse(-6, -54, 2.4, 1.8, 0, 0, Math.PI * 2);
  ctx.ellipse(6, -54, 2.4, 1.8, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

export function drawAirliner(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  heading: number,
  size: number,
  opts: { color: string; bank?: number; lift?: number; pulse?: number; pitch?: number }
) {
  const bank = clamp(opts.bank ?? 0, -0.7, 0.7);
  const lift = clamp(opts.lift ?? 1, 0, 1);
  const pitch = clamp(opts.pitch ?? 0, -0.35, 0.35);
  const pulse = opts.pulse ?? 0;
  const blink = 0.2 + 0.8 * (0.5 + 0.5 * Math.sin(pulse * 8.2));
  const haze = 0.7 + 0.3 * (0.5 + 0.5 * Math.sin(pulse * 1.8));

  ctx.save();
  ctx.translate(x, y);

  // Quiet atmospheric haze — readable against land/ocean without neon bloom.
  ctx.save();
  ctx.globalAlpha = 0.08 + lift * 0.1 * haze;
  const bloom = ctx.createRadialGradient(0, 0, size * 0.05, 0, 0, size * 0.7);
  bloom.addColorStop(0, "rgba(220, 230, 240, 0.55)");
  bloom.addColorStop(0.5, `${opts.color}33`);
  bloom.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = bloom;
  ctx.beginPath();
  ctx.arc(0, 0, size * 0.7, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Soft ground shadow, longer while the plane is up.
  ctx.save();
  ctx.translate(size * (0.04 + bank * 0.06), size * (0.08 + lift * 0.18));
  ctx.rotate(heading);
  ctx.scale(1, 0.34);
  ctx.globalAlpha = 0.08 + lift * 0.1;
  ctx.fillStyle = "#020617";
  ctx.beginPath();
  ctx.ellipse(0, 0, size * 0.4, size * 0.4, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.rotate(heading);
  // Pitch stretches the silhouette a little on climb and descent.
  ctx.scale(Math.cos(bank), 1 + pitch * 0.18);
  const u = size / 100;
  ctx.scale(u, u);
  ctx.lineJoin = "round";
  ctx.lineCap = "round";

  // Swept wings first, so the fuselage sits on top.
  ctx.beginPath();
  ctx.moveTo(-7, -10);
  ctx.lineTo(-48, 14);
  ctx.quadraticCurveTo(-51, 22, -44, 25);
  ctx.lineTo(-7, 10);
  ctx.lineTo(7, 10);
  ctx.lineTo(44, 25);
  ctx.quadraticCurveTo(51, 22, 48, 14);
  ctx.lineTo(7, -10);
  ctx.closePath();
  const wing = ctx.createLinearGradient(0, -14, 0, 28);
  wing.addColorStop(0, "#e8eef4");
  wing.addColorStop(0.45, "#c5d0dc");
  wing.addColorStop(1, "#8a9aab");
  ctx.fillStyle = wing;
  ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.28)";
  ctx.lineWidth = 0.9;
  ctx.stroke();
  // Leading-edge highlight.
  ctx.beginPath();
  ctx.moveTo(-7, -9);
  ctx.lineTo(-46, 14);
  ctx.moveTo(7, -9);
  ctx.lineTo(46, 14);
  ctx.strokeStyle = "rgba(255,255,255,0.4)";
  ctx.lineWidth = 1.1;
  ctx.stroke();

  // Engines — cool metallic nacelles with a restrained core glow.
  const boost = lift > 0.12 && lift < 0.98 ? 0.22 + lift * 0.28 : 0.08;
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.ellipse(side * 27, 10, 5.2, 12, 0, 0, Math.PI * 2);
    const nacelle = ctx.createLinearGradient(side * 27 - 5, 0, side * 27 + 5, 0);
    nacelle.addColorStop(0, "#1a2433");
    nacelle.addColorStop(0.45, "#3d4e63");
    nacelle.addColorStop(1, "#151d2a");
    ctx.fillStyle = nacelle;
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(side * 27, 17, 2.8, 4.2, 0, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(180, 210, 240, ${boost})`;
    ctx.shadowColor = "rgba(160, 200, 255, 0.5)";
    ctx.shadowBlur = 8 * boost;
    ctx.fill();
    ctx.shadowBlur = 0;
  }

  // Horizontal stabilizer.
  ctx.beginPath();
  ctx.moveTo(-5, 28);
  ctx.lineTo(-20, 40);
  ctx.quadraticCurveTo(-21, 44, -16, 45);
  ctx.lineTo(-4, 36);
  ctx.lineTo(4, 36);
  ctx.lineTo(16, 45);
  ctx.quadraticCurveTo(21, 44, 20, 40);
  ctx.lineTo(5, 28);
  ctx.closePath();
  ctx.fillStyle = "#d2dbe6";
  ctx.fill();

  // Fuselage — brushed silver with a soft specular edge.
  ctx.beginPath();
  ctx.moveTo(0, -54);
  ctx.bezierCurveTo(8.2, -52, 8, -30, 6.8, -8);
  ctx.lineTo(6, 28);
  ctx.bezierCurveTo(5.6, 42, 3.2, 50, 0, 53);
  ctx.bezierCurveTo(-3.2, 50, -5.6, 42, -6, 28);
  ctx.lineTo(-6.8, -8);
  ctx.bezierCurveTo(-8, -30, -8.2, -52, 0, -54);
  ctx.closePath();
  const body = ctx.createLinearGradient(-9, 0, 9, 0);
  body.addColorStop(0, "#9aa8b8");
  body.addColorStop(0.28, "#f2f5f8");
  body.addColorStop(0.55, "#ffffff");
  body.addColorStop(0.82, "#d4dde7");
  body.addColorStop(1, "#7d8c9c");
  ctx.fillStyle = body;
  ctx.fill();

  // Airline / mode accent stripe down the spine.
  ctx.beginPath();
  ctx.moveTo(0, -42);
  ctx.lineTo(0, 34);
  ctx.strokeStyle = opts.color;
  ctx.globalAlpha = 0.85;
  ctx.lineWidth = 1.6;
  ctx.stroke();
  ctx.globalAlpha = 1;
  // Thin chevron near the nose.
  ctx.beginPath();
  ctx.moveTo(-3.2, -28);
  ctx.lineTo(0, -34);
  ctx.lineTo(3.2, -28);
  ctx.strokeStyle = opts.color;
  ctx.lineWidth = 1.2;
  ctx.stroke();

  // Cabin windows — small, even, no toy glow.
  ctx.fillStyle = "rgba(18, 28, 42, 0.72)";
  for (let i = 0; i < 9; i++) {
    const wy = -26 + i * 5.8;
    ctx.beginPath();
    ctx.roundRect(-1.8, wy, 3.6, 2.1, 0.6);
    ctx.fill();
  }

  // Vertical stabilizer with accent livery.
  ctx.beginPath();
  ctx.moveTo(0, 14);
  ctx.lineTo(7.5, 44);
  ctx.lineTo(-1.6, 44);
  ctx.closePath();
  ctx.fillStyle = opts.color;
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(1, 20);
  ctx.lineTo(5.2, 40);
  ctx.lineTo(2, 40);
  ctx.closePath();
  ctx.fillStyle = "rgba(255,255,255,0.35)";
  ctx.fill();

  // Nose cone highlight.
  ctx.beginPath();
  ctx.arc(0, -50, 2.1, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(255,255,255,0.9)";
  ctx.fill();

  // Nav lights — small and restrained. Left red, right green, tail strobe.
  ctx.globalAlpha = 0.85;
  ctx.fillStyle = "#c45a5a";
  ctx.beginPath();
  ctx.arc(-47, 18, 1.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#4aad78";
  ctx.beginPath();
  ctx.arc(47, 18, 1.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = blink * 0.9;
  ctx.fillStyle = "#f4f7fb";
  ctx.beginPath();
  ctx.arc(0, 48, 1.7, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}
const font = (weight: number, size: number) => `${weight} ${Math.round(size)}px ${FONT}`;

function seeded(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function fitFont(ctx: CanvasRenderingContext2D, text: string, weight: number, size: number, maxW: number): number {
  ctx.font = font(weight, size);
  const w = ctx.measureText(text).width;
  return w > maxW ? Math.max(10, size * (maxW / w)) : size;
}

function drawText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  opts: { weight?: number; size: number; color?: string; align?: CanvasTextAlign; maxW?: number; alpha?: number; spacing?: number }
) {
  const weight = opts.weight ?? 600;
  const size = opts.maxW ? fitFont(ctx, text, weight, opts.size, opts.maxW) : opts.size;
  ctx.save();
  ctx.font = font(weight, size);
  ctx.fillStyle = opts.color ?? "#fff";
  ctx.textAlign = opts.align ?? "left";
  ctx.textBaseline = "alphabetic";
  ctx.globalAlpha *= opts.alpha ?? 1;
  if (opts.spacing && "letterSpacing" in ctx) (ctx as unknown as { letterSpacing: string }).letterSpacing = `${opts.spacing}px`;
  ctx.fillText(text, x, y);
  ctx.restore();
  return size;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/* ------------------------------------------------------------------ */
/* Timeline                                                            */
/* ------------------------------------------------------------------ */

interface Cam {
  center: [number, number];
  logR: number;
}

interface LegAnim {
  trip: Trip;
  start: number;
  dur: number;
  arc: (t: number) => [number, number];
  ang: number;
  cam: Cam;
  camEnd: Cam;
  milesBefore: number;
  countriesAfter: number;
  placesAfter: number;
}

interface Slide {
  id: string;
  colors: [string, string];
  ink: string;
  kicker: string;
  big: string;
  count?: { value: number; fmt: (n: number) => string };
  sub: string;
  sub2?: string;
  list?: { label: string; value: string; frac?: number; color?: string }[];
  bars?: { label: string; value: number; highlight?: boolean }[];
  chips?: string[];
}

type Section =
  | { kind: "intro"; start: number; dur: number; hold: number }
  | { kind: "journey"; start: number; dur: number; hold: number }
  | { kind: "slide"; start: number; dur: number; hold: number; slide: Slide }
  | { kind: "outro"; start: number; dur: number; hold: number };

const TRANSITION = 0.45;

export class WrapRenderer {
  readonly W: number;
  readonly H: number;
  readonly duration: number;
  private sections: Section[] = [];
  private legs: LegAnim[] = [];
  private journeyLegTime = 0;
  private overviewDur = 2.6;
  private introCam: Cam;
  private stars: { x: number; y: number; r: number; a: number }[] = [];
  private tall: boolean;
  private viewR: number;
  private globeC: [number, number];
  private finalCountries: number;
  /** Soft heading and bank so the aircraft never snaps between frames. */
  private pose = { heading: 0, bank: 0, primed: false, legIdx: -1 };
  private followCam: Cam | null = null;
  private followLegIdx = -1;

  constructor(
    private stats: WrapStats,
    private map: MapData,
    private opts: RenderOptions
  ) {
    this.W = opts.width;
    this.H = opts.height;
    this.tall = this.H / this.W > 1.45;
    this.viewR = (this.tall ? 0.42 * this.W : this.H / this.W > 1.15 ? 0.36 * this.W : 0.3 * this.W) * (opts.globeScale ?? 1);
    this.globeC = [this.W / 2, opts.globeY != null ? this.H * opts.globeY : this.tall ? this.H * 0.53 : this.H * 0.55];
    const rnd = seeded(7);
    for (let i = 0; i < 180; i++) this.stars.push({ x: rnd() * this.W, y: rnd() * this.H, r: 0.6 + rnd() * 1.8, a: 0.2 + rnd() * 0.6 });
    const first = stats.trips[0];
    this.introCam = { center: first ? [first.from.lon, first.from.lat] : [-40, 20], logR: Math.log(this.viewR * 1.05) };
    this.finalCountries = stats.countries.length;
    this.buildLegs();
    this.duration = this.buildSections();
  }

  private camForLeg(t: Trip, arc: (t: number) => [number, number], ang: number): Cam {
    const half = Math.min(ang / 2 + Math.max(1.4, ang * 0.18), 89);
    const R = (this.viewR * 0.92) / Math.sin((half * Math.PI) / 180);
    void t;
    return { center: arc(0.5), logR: Math.log(clamp(R, this.viewR * 1.05, this.viewR * 60)) };
  }

  private buildLegs() {
    const { trips } = this.stats;
    const target = { short: 12, standard: 24, long: 40 }[this.opts.length] / this.opts.pace;
    const weights = trips.map((t) => 0.6 + Math.sqrt(t.distanceMi / 700));
    const sum = weights.reduce((a, b) => a + b, 0) || 1;
    // Cap each leg so a handful of trips doesn't crawl.
    const maxLeg = 4.2 / this.opts.pace;
    let durs = weights.map((w) => (w / sum) * target);
    if (durs.some((d) => d > maxLeg)) durs = durs.map((d) => Math.min(d, maxLeg));
    let clock = 0.7;
    let miles = 0;
    const countries = new Set<string>();
    const places = new Set<string>();
    this.legs = trips.map((trip, i) => {
      const a: [number, number] = [trip.from.lon, trip.from.lat];
      const b: [number, number] = [trip.to.lon, trip.to.lat];
      const arc = greatCircle(a, b);
      const ang = angularDeg(a, b);
      const cam = this.camForLeg(trip, arc, ang);
      const camEnd = { center: greatCircle(cam.center, b)(0.18), logR: cam.logR };
      countries.add(trip.from.country);
      countries.add(trip.to.country);
      places.add(trip.from.code);
      places.add(trip.to.code);
      const leg: LegAnim = {
        trip,
        start: clock,
        dur: durs[i],
        arc,
        ang,
        cam,
        camEnd,
        milesBefore: miles,
        countriesAfter: countries.size,
        placesAfter: places.size,
      };
      clock += durs[i];
      miles += trip.distanceMi;
      return leg;
    });
    this.journeyLegTime = clock;
  }

  private buildSlides(): Slide[] {
    const s = this.stats;
    const slides: Slide[] = [];

    slides.push({
      id: "miles",
      colors: ["#FF3D7F", "#6D28D9"],
      ink: "#fff",
      kicker: "You covered",
      big: `${fmtInt(dist(s.miles))}`,
      count: { value: dist(s.miles), fmt: fmtInt },
      sub: unitWords().long,
      sub2:
        s.aroundEarth >= 1
          ? `That's ${s.aroundEarth.toFixed(1)}× around the Earth`
          : `That's ${Math.round(s.aroundEarth * 100)}% of the way around the Earth`,
      list: [
        { label: "Of the way to the Moon", value: `${s.toMoonPct.toFixed(s.toMoonPct < 10 ? 1 : 0)}%` },
        { label: "Legs traveled", value: fmtInt(s.legs) },
        { label: "Days on the move", value: fmtInt(s.travelDays) },
      ],
    });

    const modeRows = (Object.keys(s.byMode) as Mode[])
      .filter((m) => s.byMode[m].legs)
      .sort((a, b) => s.byMode[b].minutes - s.byMode[a].minutes)
      .map((m) => ({
        label: `${MODE_LABEL[m]} · ${s.byMode[m].legs}`,
        value: fmtHours(s.byMode[m].minutes),
        frac: s.byMode[m].minutes / s.minutes,
        color: MODE_COLOR[m],
      }));
    slides.push({
      id: "time",
      colors: ["#00B894", "#0047FF"],
      ink: "#fff",
      kicker: "Time in transit",
      big: fmtInt(s.minutes / 60),
      count: { value: s.minutes / 60, fmt: fmtInt },
      sub: "hours",
      sub2: s.minutes / 1440 >= 1 ? `${(s.minutes / 1440).toFixed(1)} full days on the move` : "and every minute counted",
      list: modeRows,
    });

    slides.push({
      id: "places",
      colors: ["#FFB703", "#FB5607"],
      ink: "#1a0b00",
      kicker: "You explored",
      big: `${s.cities.length}`,
      count: { value: s.cities.length, fmt: fmtInt },
      sub: s.cities.length === 1 ? "city" : "cities",
      sub2: `in ${s.countries.length} ${s.countries.length === 1 ? "country" : "countries"} across ${s.continents.length} ${s.continents.length === 1 ? "continent" : "continents"}`,
      chips: s.countries.map((c) => c.item),
    });

    const ap = s.topAirports[0] ?? s.places[0];
    if (ap) {
      slides.push({
        id: "airport",
        colors: ["#7C3AED", "#120638"],
        ink: "#fff",
        kicker: s.topAirports[0] ? "Your #1 airport" : "Your #1 place",
        big: ap.item.code,
        sub: ap.item.city,
        sub2: `${ap.count} visits`,
        list: (s.topAirports.length ? s.topAirports : s.places).slice(1, 5).map((p, i) => ({
          label: `${i + 2}. ${p.item.code} · ${p.item.city}`,
          value: `${p.count}`,
        })),
      });
    }

    if (s.topRoute) {
      slides.push({
        id: "route",
        colors: ["#0EA5E9", "#0B1E4F"],
        ink: "#fff",
        kicker: "Your most traveled route",
        big: `${shortCode(s.topRoute.a)} ⇄ ${shortCode(s.topRoute.b)}`,
        sub: `${s.topRoute.count} times`,
        sub2: `${s.topRoute.a.city} and ${s.topRoute.b.city}`,
      });
    }

    if (s.longest) {
      const t = s.longest;
      slides.push({
        id: "longest",
        colors: ["#FF5E3A", "#6B0F3A"],
        ink: "#fff",
        kicker: `Longest ${t.mode === "flight" ? "flight" : "trip"}`,
        big: fmtInt(dist(t.distanceMi)),
        count: { value: dist(t.distanceMi), fmt: fmtInt },
        sub: unitWords().long,
        sub2: `${t.from.code} → ${t.to.code} · ${fmtDate(t.date, { month: "long", day: "numeric" })} · ${fmtHours(t.durationMin)}`,
        list: s.shortestFlight && s.shortestFlight !== t
          ? [{ label: `Shortest flight: ${s.shortestFlight.from.code} → ${s.shortestFlight.to.code}`, value: `${fmtInt(dist(s.shortestFlight.distanceMi))} ${unitWords().short}` }]
          : undefined,
      });
    }

    if (s.busiestMonth) {
      slides.push({
        id: "month",
        colors: ["#22C55E", "#053B2B"],
        ink: "#fff",
        kicker: "Busiest month",
        big: MONTHS[s.busiestMonth.month],
        sub: `${s.busiestMonth.legs} legs · ${fmtInt(dist(s.busiestMonth.miles))} ${unitWords().long}`,
        bars: s.months.map((m, i) => ({ label: MONTHS[i][0], value: m.miles, highlight: i === s.busiestMonth!.month })),
      });
    }

    if (s.farthestFromHome && s.home && s.farthestFromHome.miles > 50 && s.extremes) {
      const ex = s.extremes!;
      slides.push({
        id: "farthest",
        colors: ["#EC4899", "#3B0764"],
        ink: "#fff",
        kicker: "Farthest from home",
        big: s.farthestFromHome.place.city,
        sub: `${fmtInt(dist(s.farthestFromHome.miles))} ${unitWords().long} from ${s.home.city}`,
        list: [
          { label: "Northernmost", value: ex.north.city },
          { label: "Southernmost", value: ex.south.city },
          { label: "Easternmost", value: ex.east.city },
          { label: "Westernmost", value: ex.west.city },
        ],
      });
    }

    if (s.carriers[0]) {
      slides.push({
        id: "carrier",
        colors: ["#38BDF8", "#1E3A8A"],
        ink: "#fff",
        kicker: "You rode with",
        big: s.carriers[0].item,
        sub: `${s.carriers[0].count} times`,
        list: s.carriers.slice(1, 4).map((c) => ({ label: c.item, value: `${c.count}` })),
        sub2: s.vehicles[0] ? `Favorite ride: ${s.vehicles[0].item}` : undefined,
      });
    }

    const chosen = resolveFacts(this.opts.facts ?? DEFAULT_RECEIPT, s).slice(0, 6);
    if (chosen.length) {
      slides.push({
        id: "facts",
        colors: ["#FACC15", "#C2410C"],
        ink: "#1c0d00",
        kicker: "Fast facts",
        big: `${s.journeys}`,
        count: { value: s.journeys, fmt: fmtInt },
        sub: s.journeys === 1 ? "trip" : "trips",
        list: chosen.map((f) => ({ label: f.label, value: f.value })),
      });
    }

    slides.push({
      id: "persona",
      colors: ["#A855F7", "#E11D48"],
      ink: "#fff",
      kicker: "Your travel personality",
      big: s.persona.title,
      sub: s.persona.line,
    });
    return slides;
  }

  private buildSections(): number {
    const sections: Section[] = [];
    let t = 0;
    const push = (sec: Section) => {
      sections.push(sec);
      t += sec.dur;
    };
    const L = this.opts.length;
    const on = (id: string) => chapterEnabled(id, L, this.opts.chapters);
    const hold = (id: string) => chapterHold(id, this.opts.chapterHolds);
    if (on("intro")) push({ kind: "intro", start: t, dur: 3 * hold("intro"), hold: hold("intro") });
    if (this.legs.length && on("journey")) {
      const h = hold("journey");
      push({ kind: "journey", start: t, dur: (this.journeyLegTime + this.overviewDur) * h, hold: h });
    }
    const slideDur = L === "long" ? 3.2 : 2.9;
    for (const slide of this.buildSlides()) {
      const id = GLOBE_SLIDE_CHAPTER[slide.id];
      if (!id || on(id)) {
        const h = id ? hold(id) : 1;
        push({ kind: "slide", start: t, dur: slideDur * h, hold: h, slide });
      }
    }
    if (on("summary")) push({ kind: "outro", start: t, dur: 5 * hold("summary"), hold: hold("summary") });
    if (!sections.length) push({ kind: "outro", start: t, dur: 5, hold: 1 });
    this.sections = sections;
    return t;
  }

  /* ---------------------------------------------------------------- */
  /* Frame                                                             */
  /* ---------------------------------------------------------------- */

  render(ctx: CanvasRenderingContext2D, time: number): void {
    const t = clamp(time, 0, this.duration - 1e-6);
    const idx = this.sections.findIndex((s) => t >= s.start && t < s.start + s.dur);
    const i = idx < 0 ? this.sections.length - 1 : idx;
    const sec = this.sections[i];
    const local = (t - sec.start) / sec.hold;
    if (i > 0 && t - sec.start < TRANSITION) {
      const prev = this.sections[i - 1];
      this.drawSection(ctx, prev, prev.dur / prev.hold - 1e-3);
      const p = easeInOut((t - sec.start) / TRANSITION);
      ctx.save();
      ctx.beginPath();
      ctx.arc(this.W / 2, this.H / 2, p * Math.hypot(this.W, this.H) * 0.55 + 1, 0, Math.PI * 2);
      ctx.clip();
      this.drawSection(ctx, sec, local);
      ctx.restore();
    } else {
      this.drawSection(ctx, sec, local);
    }
  }

  private drawSection(ctx: CanvasRenderingContext2D, sec: Section, local: number) {
    switch (sec.kind) {
      case "intro":
        return this.drawIntro(ctx, local, sec.dur / sec.hold);
      case "journey":
        return this.drawJourney(ctx, local);
      case "slide":
        return this.drawSlide(ctx, sec.slide, local, sec.dur / sec.hold);
      case "outro":
        return this.drawOutro(ctx, local);
    }
  }

  private space(ctx: CanvasRenderingContext2D, time: number) {
    const g = ctx.createLinearGradient(0, 0, this.W * 0.15, this.H);
    g.addColorStop(0, "#0c1538");
    g.addColorStop(0.55, "#080e24");
    g.addColorStop(1, BG);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, this.W, this.H);
    ctx.save();
    for (const [i, s] of this.stars.entries()) {
      const twinkle = 0.55 + 0.45 * Math.sin(time * 2.1 + i * 1.7);
      ctx.globalAlpha = s.a * twinkle;
      ctx.fillStyle = i % 11 === 0 ? "#c9ecff" : "#ffffff";
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r * (i % 17 === 0 ? 1.35 : 1), 0, Math.PI * 2);
      ctx.fill();
      if (i % 23 === 0) {
        ctx.globalAlpha = s.a * twinkle * 0.35;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r * 3.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  /* ---------------- Globe ---------------- */

  private projection(cam: Cam) {
    return geoOrthographic()
      .rotate([-cam.center[0], -cam.center[1]])
      .translate(this.globeC)
      .scale(Math.exp(cam.logR))
      .clipAngle(90)
      .clipExtent([
        [-20, -20],
        [this.W + 20, this.H + 20],
      ])
      .precision(0.6);
  }

  /** Projects a point lifted above the surface by `alt` (fraction of radius). Returns null when hidden. */
  private project(cam: Cam, rot: (p: [number, number]) => [number, number], p: [number, number], alt = 0): [number, number, number] | null {
    const [lon, lat] = rot(p);
    const la = (lat * Math.PI) / 180;
    const lo = (lon * Math.PI) / 180;
    const k = 1 + alt;
    const x = Math.cos(la) * Math.sin(lo) * k;
    const y = Math.sin(la) * k;
    const z = Math.cos(la) * Math.cos(lo);
    if (z < 0 && Math.hypot(x, y) < 1) return null;
    const R = Math.exp(cam.logR);
    return [this.globeC[0] + x * R, this.globeC[1] - y * R, z];
  }

  private drawGlobe(ctx: CanvasRenderingContext2D, cam: Cam) {
    const proj = this.projection(cam);
    const path = geoPath(proj, ctx);
    const R = Math.exp(cam.logR);
    const [cx, cy] = this.globeC;

    // Atmosphere glow.
    if (R < this.W * 2) {
      const glow = ctx.createRadialGradient(cx, cy, R * 0.9, cx, cy, R * 1.24);
      glow.addColorStop(0, "rgba(110,190,255,0.55)");
      glow.addColorStop(0.55, "rgba(90,170,255,0.18)");
      glow.addColorStop(1, "rgba(90,170,255,0)");
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(cx, cy, R * 1.24, 0, Math.PI * 2);
      ctx.fill();
    }
    // Ocean.
    const ocean = ctx.createRadialGradient(cx - R * 0.3, cy - R * 0.35, R * 0.1, cx, cy, R);
    ocean.addColorStop(0, "#16306E");
    ocean.addColorStop(1, "#0A1440");
    ctx.beginPath();
    path({ type: "Sphere" });
    ctx.fillStyle = ocean;
    ctx.fill();

    ctx.beginPath();
    path(geoGraticule10());
    ctx.strokeStyle = "rgba(140,180,255,0.08)";
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.beginPath();
    path(this.map.land);
    ctx.fillStyle = "#26386F";
    ctx.fill();
    ctx.strokeStyle = "rgba(160,200,255,0.35)";
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.beginPath();
    path(this.map.borders);
    ctx.strokeStyle = "rgba(160,200,255,0.18)";
    ctx.lineWidth = 1;
    ctx.stroke();

    // Rim light.
    if (R < this.W * 2) {
      ctx.beginPath();
      ctx.arc(cx, cy, R, 0, Math.PI * 2);
      ctx.strokeStyle = "rgba(150,210,255,0.5)";
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }

  private arcAlt(leg: LegAnim) {
    return leg.trip.mode === "flight" ? Math.min(0.14, 0.018 + leg.ang / 180) : 0;
  }

  /** How far this point sits off the globe. Flights climb, cruise, then descend. */
  private liftOf(leg: LegAnim, f: number) {
    return this.arcAlt(leg) * (leg.trip.mode === "flight" ? flightLift(f) : 0);
  }

  private drawArc(
    ctx: CanvasRenderingContext2D,
    cam: Cam,
    rot: (p: [number, number]) => [number, number],
    leg: LegAnim,
    upto: number,
    style: { color: string; width: number; alpha: number; glow?: boolean }
  ) {
    const n = Math.max(8, Math.min(160, Math.ceil(leg.ang * 2.4)));
    const dashed = leg.trip.mode !== "flight";
    ctx.save();
    ctx.globalAlpha = style.alpha;
    ctx.strokeStyle = style.color;
    ctx.lineWidth = style.width;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    if (dashed) ctx.setLineDash([style.width * 2.2, style.width * 1.8]);
    if (style.glow) {
      ctx.shadowColor = style.color;
      ctx.shadowBlur = style.width * 2.2;
    }
    ctx.beginPath();
    let pen = false;
    const steps = Math.max(1, Math.ceil(n * upto));
    for (let i = 0; i <= steps; i++) {
      const f = Math.min(upto, i / n);
      const pt = this.project(cam, rot, leg.arc(f), this.liftOf(leg, f));
      if (!pt) {
        pen = false;
        continue;
      }
      if (pen) ctx.lineTo(pt[0], pt[1]);
      else ctx.moveTo(pt[0], pt[1]);
      pen = true;
    }
    ctx.stroke();
    ctx.restore();
  }

  private spot(cam: Cam, rot: (p: [number, number]) => [number, number], leg: LegAnim, q: number) {
    const alt = this.liftOf(leg, q);
    return {
      air: this.project(cam, rot, leg.arc(q), alt),
      ground: this.project(cam, rot, leg.arc(q), 0),
      lift: leg.trip.mode === "flight" ? flightLift(q) : 0,
    };
  }

  /** Soft contrail wake — brighter near the aircraft, fading behind. */
  private drawContrail(ctx: CanvasRenderingContext2D, cam: Cam, rot: (p: [number, number]) => [number, number], leg: LegAnim, q: number) {
    const span = Math.min(0.26, 0.06 + 0.05 * this.opts.pace);
    const from = Math.max(0, q - span);
    if (q - from < 0.004) return;
    const s = this.W / 1080;
    const n = 26;
    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    // Soft silver ribbon with a quieter core — elegant, not neon.
    for (const layer of [
      { alpha: 0.14, width: 11, color: "200, 214, 228" },
      { alpha: 0.55, width: 3.8, color: "236, 242, 248" },
    ]) {
      for (let i = 0; i < n; i++) {
        const f0 = from + ((q - from) * i) / n;
        const f1 = from + ((q - from) * (i + 1)) / n;
        const a = this.project(cam, rot, leg.arc(f0), this.liftOf(leg, f0));
        const b = this.project(cam, rot, leg.arc(f1), this.liftOf(leg, f1));
        if (!a || !b) continue;
        const t = (i + 1) / n;
        const fade = t * t;
        ctx.beginPath();
        ctx.moveTo(a[0], a[1]);
        ctx.lineTo(b[0], b[1]);
        ctx.strokeStyle = `rgba(${layer.color}, ${layer.alpha * fade})`;
        ctx.lineWidth = (1 + fade * layer.width) * s;
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  private smoothPose(legIdx: number, heading: number, bank: number) {
    if (!this.pose.primed || this.pose.legIdx !== legIdx) {
      this.pose = { heading, bank, primed: true, legIdx };
      return this.pose;
    }
    const dh = wrapAngle(heading - this.pose.heading);
    this.pose.heading = this.pose.heading + dh * 0.28;
    this.pose.bank = this.pose.bank + (bank - this.pose.bank) * 0.22;
    return this.pose;
  }

  private drawVehicle(ctx: CanvasRenderingContext2D, cam: Cam, rot: (p: [number, number]) => [number, number], leg: LegAnim, q: number, legIdx = 0) {
    const here = this.spot(cam, rot, leg, q);
    const p = here.air;
    if (!p) return;
    const mode = leg.trip.mode;
    const color = mode === "flight" ? airlineAccent(leg.trip.carrier, MODE_COLOR.flight) : MODE_COLOR[mode];
    const s = this.W / 1080;
    if (mode === "flight") {
      const probe = (dq: number) => this.spot(cam, rot, leg, clamp(q + dq)).air;
      const ahead = probe(0.014);
      const behind = probe(-0.014);
      const further = probe(0.05);
      const rawHeading = ahead && behind ? Math.atan2(ahead[1] - behind[1], ahead[0] - behind[0]) + Math.PI / 2 : this.pose.heading;
      let rawBank = 0;
      if (ahead && further && q > 0.02 && q < 0.98) {
        const now = Math.atan2(ahead[1] - (behind ? behind[1] : p[1]), ahead[0] - (behind ? behind[0] : p[0]));
        const next = Math.atan2(further[1] - ahead[1], further[0] - ahead[0]);
        const step = Math.hypot(further[0] - ahead[0], further[1] - ahead[1]);
        if (step > 3 * s) rawBank = clamp(wrapAngle(next - now) * (2.8 + this.opts.pace * 0.35), -0.58, 0.58);
      }
      const pose = this.smoothPose(legIdx, rawHeading, rawBank);
      const zoom = Math.exp(cam.logR) / this.viewR;
      // Closer cameras get a bigger aircraft so Follow plane feels intimate.
      const size = clamp(96 * Math.pow(Math.max(1, zoom), 0.32), 88, 200) * s * (0.92 + here.lift * 0.16);
      const pitch = q < 0.18 ? 0.22 * (1 - q / 0.18) : q > 0.86 ? -0.18 * ((q - 0.86) / 0.14) : 0;
      if (here.ground && here.lift > 0.04) {
        ctx.save();
        ctx.translate(here.ground[0], here.ground[1]);
        ctx.globalAlpha = 0.16 * here.lift;
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.ellipse(0, 0, 12 * s, 6 * s, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      drawAirliner(ctx, p[0], p[1], pose.heading, size, {
        color,
        bank: pose.bank,
        lift: here.lift,
        pitch,
        pulse: leg.start + q * leg.dur,
      });
      return;
    }
    if (mode === "bus") {
      const probe = (dq: number) => this.spot(cam, rot, leg, clamp(q + dq)).air;
      const ahead = probe(0.02);
      const behind = probe(-0.02);
      const heading = ahead && behind ? Math.atan2(ahead[1] - behind[1], ahead[0] - behind[0]) + Math.PI / 2 : 0;
      drawCoach(ctx, p[0], p[1], heading, 108 * s, { color, pulse: leg.start + q * leg.dur });
      return;
    }
    if (mode === "train") {
      const probe = (dq: number) => this.spot(cam, rot, leg, clamp(q + dq)).air;
      const ahead = probe(0.02);
      const behind = probe(-0.02);
      const heading = ahead && behind ? Math.atan2(ahead[1] - behind[1], ahead[0] - behind[0]) + Math.PI / 2 : 0;
      drawTrain(ctx, p[0], p[1], heading, 124 * s, { color, pulse: leg.start + q * leg.dur });
      return;
    }
    ctx.save();
    ctx.translate(p[0], p[1]);
    {
      const r = 30 * s;
      ctx.shadowColor = color;
      ctx.shadowBlur = 20;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
      ctx.shadowBlur = 0;
      const size = r * 1.25;
      ctx.scale(size / 24, size / 24);
      ctx.translate(-12, -12);
      ctx.fillStyle = "#0A1030";
      ctx.fill(icon(mode), "evenodd");
    }
    ctx.restore();
  }

  /** Where the camera wants to be for leg i with the vehicle at progress q, per camera mode. */
  private legTarget(i: number, q: number): Cam {
    const leg = this.legs[i];
    const mode = this.opts.camera ?? "route";
    if (mode === "follow") {
      // Close enough to see the aircraft, looking a little ahead of the nose.
      const half = clamp(leg.ang * 0.1 + 1.1, 1.8, 9);
      const R = (this.viewR * 0.92) / Math.sin((half * Math.PI) / 180);
      const lead = (0.06 + 0.04 * Math.min(this.opts.pace, 2)) * (1 - q);
      return { center: leg.arc(clamp(q + lead)), logR: Math.log(clamp(R, this.viewR * 1.2, this.viewR * 55)) };
    }
    if (mode === "wide") return { center: leg.arc(q), logR: Math.log(this.viewR * 1.05) };
    return q >= 1 ? leg.camEnd : leg.cam;
  }

  private camAt(local: number): { cam: Cam; leg?: LegAnim; q: number; legIdx: number } {
    const legs = this.legs;
    const mode = this.opts.camera ?? "route";
    if (local < legs[0].start) {
      const p = easeInOut(local / legs[0].start);
      return { cam: flyTo(this.introCam, this.legTarget(0, 0), p, this.viewR), leg: legs[0], q: 0, legIdx: 0 };
    }
    if (local >= this.journeyLegTime) {
      // Overview: zoom out and spin with every route visible.
      const p = clamp((local - this.journeyLegTime) / this.overviewDur);
      const last = this.legTarget(legs.length - 1, 1);
      const all = this.overviewCam();
      const e = easeInOut(clamp(p / 0.45));
      const cam = flyTo(last, all, e, this.viewR);
      cam.center = [cam.center[0] + easeInOut(p) * 25, cam.center[1]];
      return { cam, q: 1, legIdx: legs.length };
    }
    let i = legs.findIndex((l) => local >= l.start && local < l.start + l.dur);
    if (i < 0) i = legs.length - 1;
    const leg = legs[i];
    const p = (local - leg.start) / leg.dur;
    const q = leg.trip.mode === "flight" ? flightAlong(p) : easeInOut(clamp((p - 0.16) / 0.78));
    let cam: Cam;
    if (mode === "route") {
      const prevCam = i === 0 ? leg.cam : legs[i - 1].camEnd;
      if (p < 0.3) cam = flyTo(prevCam, leg.cam, easeInOut(p / 0.3), this.viewR);
      else {
        const d = easeInOut((p - 0.3) / 0.7);
        const framed = greatCircle(leg.cam.center, leg.camEnd.center)(d);
        const pull = (leg.trip.mode === "flight" ? 0.28 : 0.12) * easeInOut(clamp((p - 0.3) / 0.25));
        cam = { center: greatCircle(framed, leg.arc(q))(pull), logR: leg.cam.logR };
      }
    } else {
      // Follow / wide: glide from where the last leg ended onto the vehicle, then ride along with it.
      const target = this.legTarget(i, q);
      const prev = i === 0 ? this.legTarget(0, 0) : this.legTarget(i - 1, 1);
      cam = p < 0.2 ? flyTo(prev, target, easeInOut(p / 0.2), this.viewR) : target;
      if (mode === "follow" && p >= 0.2) {
        if (!this.followCam || this.followLegIdx !== i) {
          this.followCam = { center: [cam.center[0], cam.center[1]], logR: cam.logR };
          this.followLegIdx = i;
        } else {
          const t = 0.18;
          this.followCam = {
            center: greatCircle(this.followCam.center, cam.center)(t),
            logR: this.followCam.logR + (cam.logR - this.followCam.logR) * t,
          };
        }
        cam = this.followCam;
      }
    }
    return { cam, leg, q, legIdx: i };
  }

  private overviewCam(): Cam {
    // Center on the mean of all visited points, zoomed to a full globe.
    let x = 0;
    let y = 0;
    let z = 0;
    for (const l of this.legs) {
      for (const p of [l.trip.from, l.trip.to]) {
        const la = (p.lat * Math.PI) / 180;
        const lo = (p.lon * Math.PI) / 180;
        x += Math.cos(la) * Math.cos(lo);
        y += Math.cos(la) * Math.sin(lo);
        z += Math.sin(la);
      }
    }
    const lon = (Math.atan2(y, x) * 180) / Math.PI;
    const lat = (Math.atan2(z, Math.hypot(x, y)) * 180) / Math.PI;
    return { center: [lon - 12, clamp(lat, -30, 35)], logR: Math.log(this.viewR * 1.02) };
  }

  private drawPlaces(ctx: CanvasRenderingContext2D, cam: Cam, rot: (p: [number, number]) => [number, number], upto: number, current?: LegAnim, q = 0) {
    const s = this.W / 1080;
    const seen = new Map<string, { p: Trip["from"]; hits: number }>();
    for (let i = 0; i < upto && i < this.legs.length; i++) {
      for (const p of [this.legs[i].trip.from, this.legs[i].trip.to]) {
        const k = p.code;
        const e = seen.get(k);
        if (e) e.hits++;
        else seen.set(k, { p, hits: 1 });
      }
    }
    if (current) {
      if (!seen.has(current.trip.from.code)) seen.set(current.trip.from.code, { p: current.trip.from, hits: 1 });
      if (q > 0.97 && !seen.has(current.trip.to.code)) seen.set(current.trip.to.code, { p: current.trip.to, hits: 1 });
    }
    const R = Math.exp(cam.logR);
    const labels: [number, number, number, number][] = [];
    const showAllLabels = R > this.viewR * 1.6;
    const items = [...seen.values()].sort((a, b) => b.hits - a.hits);
    // Current endpoints get labels first.
    const isCurrent = (code: string) => current && (code === current.trip.from.code || code === current.trip.to.code);
    items.sort((a, b) => Number(isCurrent(b.p.code)) - Number(isCurrent(a.p.code)));
    for (const { p, hits } of items) {
      const pt = this.project(cam, rot, [p.lon, p.lat]);
      if (!pt || pt[2] < 0) continue;
      const r = (5 + Math.min(6, hits)) * s;
      ctx.save();
      ctx.beginPath();
      ctx.arc(pt[0], pt[1], r * 1.9, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(255,255,255,0.12)";
      ctx.fill();
      ctx.beginPath();
      ctx.arc(pt[0], pt[1], r, 0, Math.PI * 2);
      ctx.fillStyle = "#fff";
      ctx.fill();
      ctx.restore();
      const cur = isCurrent(p.code);
      if (this.opts.showLabels === false) continue;
      if (!cur && !showAllLabels) continue;
      // Keep airport codes out of the bottom airline row and counters.
      if (this.opts.hud !== "none" && this.opts.showHeader !== false) {
        const floor = this.H - (this.tall ? 340 : this.H / this.W > 1.15 ? 250 : 210) * (this.W / 1080);
        if (pt[1] > floor) continue;
      }
      const size = (cur ? 34 : 24) * s;
      ctx.font = font(cur ? 800 : 600, size);
      const w = ctx.measureText(p.code).width;
      const planeOnDot = !!current && ((q < 0.28 && p.code === current.trip.from.code) || (q > 0.74 && p.code === current.trip.to.code));
      const liftLabel = planeOnDot ? size * 2.1 : 0;
      const box: [number, number, number, number] = [pt[0] + r + 8 * s, pt[1] - size * 0.8 - liftLabel, w, size];
      if (labels.some((b) => box[0] < b[0] + b[2] && box[0] + box[2] > b[0] && box[1] < b[1] + b[3] && box[1] + box[3] > b[1])) continue;
      labels.push(box);
      ctx.save();
      ctx.shadowColor = "rgba(0,0,0,0.8)";
      ctx.shadowBlur = 8;
      drawText(ctx, p.code, box[0], pt[1] + size * 0.35 - liftLabel, { size, weight: cur ? 800 : 600, color: cur ? "#fff" : "rgba(255,255,255,0.8)" });
      ctx.restore();
    }
  }

  private drawJourney(ctx: CanvasRenderingContext2D, local: number) {
    this.space(ctx, local);
    const { cam, leg, q, legIdx } = this.camAt(local);
    this.drawGlobe(ctx, cam);
    const rot = geoRotation([-cam.center[0], -cam.center[1]]) as unknown as (p: [number, number]) => [number, number];
    const s = this.W / 1080;

    // Past legs.
    if (this.opts.showPastRoutes !== false) {
      for (let i = 0; i < legIdx; i++) {
        const l = this.legs[i];
        this.drawArc(ctx, cam, rot, l, 1, { color: MODE_COLOR[l.trip.mode], width: 3 * s, alpha: 0.55 });
      }
    }
    if (leg && local < this.journeyLegTime) {
      const c = MODE_COLOR[leg.trip.mode];
      this.drawArc(ctx, cam, rot, leg, 1, { color: c, width: 2 * s, alpha: 0.18 });
      if (q > 0) {
        this.drawArc(ctx, cam, rot, leg, q, { color: c, width: 7 * s, alpha: 0.22, glow: true });
        this.drawArc(ctx, cam, rot, leg, q, { color: c, width: 4.4 * s, alpha: 0.96, glow: true });
      }
      if (this.opts.showContrail !== false && leg.trip.mode === "flight" && q > 0 && q < 1) this.drawContrail(ctx, cam, rot, leg, q);
    }
    this.drawPlaces(ctx, cam, rot, legIdx, local < this.journeyLegTime ? leg : undefined, q);
    if (leg && local < this.journeyLegTime && local >= this.legs[0].start) this.drawVehicle(ctx, cam, rot, leg, q, legIdx);

    if (this.opts.hud !== "none" && this.opts.showHeader !== false) this.drawJourneyHud(ctx, local, leg, q, legIdx);
  }

  /* ---------------- Public hooks used by Version C ---------------- */

  private static readonly SLIDE_LABEL: Record<string, string> = {
    miles: "Distance",
    time: "Time",
    places: "Places",
    airport: "Top airport",
    route: "Route",
    longest: "Longest",
    month: "Busiest month",
    farthest: "Farthest",
    carrier: "Carriers",
    facts: "Fast facts",
    persona: "Persona",
  };

  get chapters(): { label: string; start: number }[] {
    return this.sections.map((sec) => ({
      label:
        sec.kind === "intro" ? "Intro" : sec.kind === "journey" ? "Journey" : sec.kind === "outro" ? "Summary" : (WrapRenderer.SLIDE_LABEL[sec.slide.id] ?? sec.slide.id),
      start: sec.start,
    }));
  }

  /** Video time at which a trip's leg is under way, or null. */
  legStart(tripId: string): number | null {
    const j = this.sections.find((sec) => sec.kind === "journey");
    const t = this.legTime(tripId);
    return j && t != null ? j.start + t * j.hold : null;
  }

  get introLength(): number {
    return 3;
  }

  get journeyLength(): number {
    return this.legs.length ? this.journeyLegTime + this.overviewDur : 0;
  }

  renderIntro(ctx: CanvasRenderingContext2D, local: number): void {
    this.drawIntro(ctx, local, 3);
  }

  renderJourney(ctx: CanvasRenderingContext2D, local: number): void {
    this.drawJourney(ctx, local);
  }

  renderOutro(ctx: CanvasRenderingContext2D, local: number): void {
    this.drawOutro(ctx, local);
  }

  journeyState(local: number): JourneyState {
    const n = this.legs.length;
    if (!n) return { legIndex: 0, legCount: 0, q: 0, overview: true, miles: 0, countries: 0 };
    const { leg, q, legIdx } = this.camAt(local);
    const overview = local >= this.journeyLegTime;
    return {
      trip: overview ? undefined : leg?.trip,
      legIndex: legIdx,
      legCount: n,
      q,
      overview,
      miles: overview ? this.stats.miles : (leg?.milesBefore ?? 0) + (leg ? leg.trip.distanceMi * q : 0),
      countries: overview ? this.finalCountries : Math.max(1, legIdx > 0 ? this.legs[legIdx - 1].countriesAfter : 1),
    };
  }

  /** Journey-local time at which a trip's leg is under way, or null. */
  legTime(tripId: string): number | null {
    const l = this.legs.find((x) => x.trip.id === tripId);
    return l ? l.start + l.dur * 0.55 : null;
  }

  /** A small globe with every route, slowly turning. */
  renderMiniGlobe(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, local: number, alpha = 1): void {
    const saved = this.globeC;
    this.globeC = [cx, cy];
    const base = this.overviewCam();
    const cam: Cam = { center: [base.center[0] + local * 8, base.center[1]], logR: Math.log(r) };
    ctx.save();
    ctx.globalAlpha = alpha;
    this.drawGlobe(ctx, cam);
    const rot = geoRotation([-cam.center[0], -cam.center[1]]) as unknown as (p: [number, number]) => [number, number];
    for (const l of this.legs) this.drawArc(ctx, cam, rot, l, 1, { color: MODE_COLOR[l.trip.mode], width: (2.5 * this.W) / 1080, alpha: 0.9 });
    ctx.restore();
    this.globeC = saved;
  }

  private drawJourneyHud(ctx: CanvasRenderingContext2D, local: number, leg: LegAnim | undefined, q: number, legIdx: number) {
    const s = this.W / 1080;
    const W = this.W;
    const pad = 64 * s;
    const inOverview = local >= this.journeyLegTime;
    const multiYear = this.stats.label.length > 4;
    const showLogos = this.opts.showLogos !== false;
    const airline = !inOverview && leg?.trip.mode === "flight" ? leg.trip.carrier?.trim() : "";
    const showAirline = !!airline;

    // Top gradient for legibility.
    const g = ctx.createLinearGradient(0, 0, 0, this.H * (this.tall ? 0.3 : 0.38));
    g.addColorStop(0, "rgba(6,10,28,0.95)");
    g.addColorStop(1, "rgba(6,10,28,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, this.H * (this.tall ? 0.3 : 0.38));
    const g2 = ctx.createLinearGradient(0, this.H, 0, this.H * (this.tall ? 0.7 : 0.62));
    g2.addColorStop(0, "rgba(6,10,28,0.96)");
    g2.addColorStop(1, "rgba(6,10,28,0)");
    ctx.fillStyle = g2;
    ctx.fillRect(0, this.H * (this.tall ? 0.7 : 0.62), W, this.H);

    const top = this.tall ? 150 * s : 90 * s;
    drawText(ctx, `${this.stats.label} IN TRAVEL`, pad, top, { size: 30 * s, weight: 700, color: "rgba(255,255,255,0.6)", spacing: 4 * s });

    if (inOverview) {
      const a = easeOut(clamp((local - this.journeyLegTime) / 0.6));
      drawText(ctx, "Every route,", pad, top + 90 * s, { size: 76 * s, weight: 800, alpha: a });
      drawText(ctx, "one year.", pad, top + 170 * s, { size: 76 * s, weight: 800, color: "#7CF0FF", alpha: a });
    } else if (leg) {
      const t = leg.trip;
      const dateStr = fmtDate(t.date, multiYear ? { month: "short", day: "numeric", year: "numeric" } : { month: "long", day: "numeric" });
      drawText(ctx, dateStr, pad, top + 78 * s, { size: 64 * s, weight: 800, maxW: W - pad * 2 });
      const route = `${t.from.code} → ${t.to.code}`;
      drawText(ctx, route, pad, top + 160 * s, { size: 72 * s, weight: 900, color: MODE_COLOR[t.mode], maxW: W - pad * 2 });
      const cities = `${t.from.city} to ${t.to.city}`;
      drawText(ctx, cities, pad, top + 214 * s, { size: 34 * s, weight: 500, color: "rgba(255,255,255,0.85)", maxW: W - pad * 2 });
      const phase = t.mode === "flight" && this.opts.showPhase !== false ? FLIGHT_PHASE_LABEL[phaseFromProgress(q)] : "";
      const detail = [MODE_LABEL[t.mode], t.number ?? t.carrier, phase, `${fmtInt(dist(t.distanceMi))} ${unitWords().short}`].filter(Boolean).join("  ·  ");
      ctx.font = font(700, 28 * s);
      const cw = Math.min(W - pad * 2, ctx.measureText(detail).width + 40 * s);
      ctx.save();
      roundRect(ctx, pad, top + 240 * s, cw, 52 * s, 26 * s);
      ctx.fillStyle = "rgba(255,255,255,0.12)";
      ctx.fill();
      ctx.restore();
      drawText(ctx, detail, pad + 20 * s, top + 276 * s, { size: 28 * s, weight: 700, maxW: cw - 40 * s });
    }

    const legsDone = inOverview ? this.legs.length : legIdx + (q >= 0.999 ? 1 : 0);
    const miles = inOverview ? this.stats.miles : (leg?.milesBefore ?? 0) + (leg ? leg.trip.distanceMi * q : 0);
    const countries = inOverview ? this.finalCountries : legIdx > 0 ? this.legs[legIdx - 1].countriesAfter : 1;
    const cols = [
      { label: unitWords().upper, value: fmtInt(dist(miles)) },
      { label: "LEGS", value: fmtInt(legsDone) },
      { label: "COUNTRIES", value: fmtInt(Math.max(1, countries)) },
    ];
    const feed = this.H / this.W > 1.15;
    const y = this.H - (this.tall ? 210 : feed ? 136 : 124) * s;
    if (showAirline && airline) {
      const logoSize = (this.tall ? 72 : 48) * s;
      const logoW = showLogos ? airlineLogoWidth(airline, logoSize) : 0;
      const rowY = y - (this.tall ? 112 : 108) * s;
      if (logoW) drawAirlineLogo(ctx, airline, pad + logoW / 2, rowY, logoSize);
      drawText(ctx, airline, pad + (logoW ? logoW + 18 * s : 0), rowY + 10 * s, {
        size: (this.tall ? 36 : 28) * s,
        weight: 800,
        maxW: W - pad * 2 - (logoW ? logoW + 18 * s : 0),
      });
    }
    const colW = (W - pad * 2) / 3;
    const valueSize = (this.tall ? 64 : 48) * s;
    cols.forEach((c, i) => {
      const x = pad + colW * i;
      drawText(ctx, c.value, x, y, { size: valueSize, weight: 900, maxW: colW - 16 * s });
      drawText(ctx, c.label, x, y + 40 * s, { size: 24 * s, weight: 700, color: "rgba(255,255,255,0.6)", spacing: 3 * s });
    });
    const prog = clamp(local / (this.journeyLegTime + this.overviewDur));
    ctx.fillStyle = "rgba(255,255,255,0.15)";
    ctx.fillRect(pad, y + 70 * s, W - pad * 2, 6 * s);
    ctx.fillStyle = "#7CF0FF";
    ctx.fillRect(pad, y + 70 * s, (W - pad * 2) * prog, 6 * s);
  }

  /* ---------------- Intro ---------------- */

  private drawIntro(ctx: CanvasRenderingContext2D, local: number, dur: number) {
    this.space(ctx, local);
    const s = this.W / 1080;
    // Slowly turning globe in the background.
    const cam: Cam = { center: [this.introCam.center[0] - 40 + local * 12, 15], logR: Math.log(this.viewR * 1.05) };
    ctx.save();
    ctx.globalAlpha = 0.55;
    this.drawGlobe(ctx, cam);
    ctx.restore();
    const shade = ctx.createLinearGradient(0, 0, 0, this.H);
    shade.addColorStop(0, "rgba(6,10,28,0.85)");
    shade.addColorStop(0.5, "rgba(6,10,28,0.35)");
    shade.addColorStop(1, "rgba(6,10,28,0.9)");
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, this.W, this.H);

    const cx = this.W / 2;
    const cy = this.H / 2;
    const name = this.opts.name.trim();
    const who = name ? `${name.toUpperCase()}${/s$/i.test(name) ? "'" : "'S"}` : "MY";
    const a1 = easeOut(clamp(local / 0.6));
    const a2 = easeOutBack(clamp((local - 0.3) / 0.7));
    const a3 = easeOut(clamp((local - 0.8) / 0.6));
    drawText(ctx, who, cx, cy - 190 * s + (1 - a1) * 30 * s, { size: 54 * s, weight: 800, align: "center", alpha: a1, spacing: 8 * s, color: "#7CF0FF", maxW: this.W - 120 * s });
    ctx.save();
    const big = this.stats.label;
    const size = fitFont(ctx, big, 900, 300 * s, this.W - 120 * s);
    ctx.translate(cx, cy + 40 * s);
    ctx.scale(0.6 + 0.4 * a2, 0.6 + 0.4 * a2);
    ctx.globalAlpha = clamp(a2);
    const grad = ctx.createLinearGradient(-300 * s, 0, 300 * s, 0);
    grad.addColorStop(0, "#7CF0FF");
    grad.addColorStop(0.5, "#C29BFF");
    grad.addColorStop(1, "#FF6B9A");
    ctx.font = font(900, size);
    ctx.textAlign = "center";
    ctx.fillStyle = grad;
    ctx.fillText(big, 0, 0);
    ctx.restore();
    drawText(ctx, (this.opts.tagline || "Year in travel").toUpperCase(), cx, cy + 140 * s + (1 - a3) * 30 * s, { size: 64 * s, weight: 800, align: "center", alpha: a3, spacing: 6 * s, maxW: this.W - 120 * s });

    // A plane sweeps across.
    const pp = clamp((local - 0.2) / (dur - 0.2));
    const px = lerp(-120 * s, this.W + 120 * s, easeInOut(pp));
    const py = cy + 360 * s - Math.sin(pp * Math.PI) * 120 * s;
    ctx.save();
    ctx.strokeStyle = "rgba(124,240,255,0.6)";
    ctx.lineWidth = 4 * s;
    ctx.setLineDash([10 * s, 14 * s]);
    ctx.beginPath();
    for (let k = 0; k <= 40; k++) {
      const f = (pp * k) / 40;
      const x = lerp(-120 * s, this.W + 120 * s, easeInOut(f));
      const y = cy + 360 * s - Math.sin(f * Math.PI) * 120 * s;
      if (k === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.restore();
    const ahead = clamp(pp + 0.01);
    const ang = Math.atan2(
      cy + 360 * s - Math.sin(ahead * Math.PI) * 120 * s - py,
      lerp(-120 * s, this.W + 120 * s, easeInOut(ahead)) - px
    );
    drawAirliner(ctx, px, py, ang + Math.PI / 2, 84 * s, {
      color: "#7CF0FF",
      bank: -0.35 * Math.sin(pp * Math.PI),
      lift: Math.sin(pp * Math.PI),
      pulse: local,
    });
  }

  /* ---------------- Slides ---------------- */

  private drawSlide(ctx: CanvasRenderingContext2D, sl: Slide, local: number, dur: number) {
    const s = this.W / 1080;
    const { W, H } = this;
    const accent = sl.colors[0];
    const ink = "#F7FBFF";

    const bg = ctx.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, "#10182E");
    bg.addColorStop(0.55, "#080D1C");
    bg.addColorStop(1, "#060A16");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    const glow = ctx.createRadialGradient(W * 0.18, H * 0.16, 40 * s, W * 0.22, H * 0.2, W * 0.85);
    glow.addColorStop(0, accent);
    glow.addColorStop(1, "rgba(6,10,22,0)");
    ctx.save();
    ctx.globalAlpha = 0.42;
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
    const glow2 = ctx.createRadialGradient(W * 0.92, H * 0.88, 20 * s, W * 0.86, H * 0.82, W * 0.7);
    glow2.addColorStop(0, sl.colors[1]);
    glow2.addColorStop(1, "rgba(6,10,22,0)");
    ctx.save();
    ctx.globalAlpha = 0.38;
    ctx.fillStyle = glow2;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();

    // Quiet orbit rings, kept behind the type.
    ctx.save();
    const rnd = seeded(sl.id.length * 97 + sl.id.charCodeAt(0));
    for (let i = 0; i < 3; i++) {
      const bx = W * (0.62 + rnd() * 0.3);
      const by = H * (0.18 + rnd() * 0.28);
      const br = (180 + rnd() * 220) * s;
      ctx.globalAlpha = 0.16;
      ctx.strokeStyle = accent;
      ctx.lineWidth = 2 * s;
      ctx.beginPath();
      ctx.arc(bx + Math.sin(local * 0.35 + i) * 16 * s, by + Math.cos(local * 0.28 + i) * 16 * s, br, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();

    const pad = 80 * s;
    const maxW = W - pad * 2;
    const a = (delay: number) => easeOut(clamp((local - delay) / 0.5));
    const rise = (delay: number) => (1 - a(delay)) * 40 * s;
    const centerY = this.tall ? H * 0.4 : H * 0.42;

    ctx.save();
    ctx.globalAlpha = a(0.08);
    ctx.fillStyle = accent;
    ctx.fillRect(pad, centerY - 268 * s + rise(0.08), 72 * s, 6 * s);
    ctx.restore();
    drawText(ctx, sl.kicker.toUpperCase(), pad, centerY - 220 * s + rise(0.1), {
      size: 34 * s,
      weight: 800,
      color: accent,
      alpha: a(0.1),
      spacing: 4 * s,
      maxW,
    });

    let bigText = sl.big;
    if (sl.count) bigText = sl.count.fmt(sl.count.value * easeOut(clamp((local - 0.2) / 1.1)));
    const carrierLogo = sl.id === "carrier" && this.opts.showLogos !== false;
    const logoH = 112 * s;
    const logoW = carrierLogo ? airlineLogoWidth(sl.big, logoH) : 0;
    const nameX = carrierLogo ? pad + logoW + 28 * s : pad;
    const bigSize = fitFont(ctx, sl.big, 900, (sl.big.length <= 6 ? 240 : carrierLogo ? 92 : 168) * s, W - nameX - pad);
    const pop = easeOutBack(clamp((local - 0.2) / 0.6));
    if (carrierLogo) {
      ctx.save();
      ctx.globalAlpha = clamp(pop);
      ctx.translate(pad + logoW / 2, centerY - 24 * s);
      ctx.scale(0.88 + 0.12 * pop, 0.88 + 0.12 * pop);
      drawAirlineLogo(ctx, sl.big, 0, 0, logoH);
      ctx.restore();
    }
    ctx.save();
    ctx.translate(nameX, centerY);
    ctx.scale(0.85 + 0.15 * pop, 0.85 + 0.15 * pop);
    ctx.globalAlpha = clamp(pop);
    ctx.shadowColor = accent;
    ctx.shadowBlur = 28 * s;
    drawText(ctx, bigText, 0, 0, { size: bigSize, weight: 900, color: ink });
    ctx.restore();

    drawText(ctx, sl.sub, carrierLogo ? nameX : pad, centerY + 86 * s + rise(0.45), { size: carrierLogo ? 48 * s : 56 * s, weight: 800, color: ink, alpha: a(0.45), maxW: W - (carrierLogo ? nameX : pad) - pad });
    if (sl.sub2) drawText(ctx, sl.sub2, carrierLogo ? nameX : pad, centerY + 148 * s + rise(0.6), { size: 34 * s, weight: 500, color: "rgba(247,251,255,0.78)", alpha: a(0.6), maxW: W - (carrierLogo ? nameX : pad) - pad });

    let y = centerY + (sl.sub2 ? 230 : 180) * s;
    if (sl.list?.length) {
      sl.list.forEach((row, i) => {
        const d = 0.8 + i * 0.12;
        const al = a(d);
        const rowY = y + rise(d);
        ctx.save();
        ctx.globalAlpha = al;
        roundRect(ctx, pad, rowY, maxW, 88 * s, 22 * s);
        ctx.fillStyle = "rgba(255,255,255,0.07)";
        ctx.fill();
        ctx.strokeStyle = "rgba(255,255,255,0.12)";
        ctx.lineWidth = 1.5 * s;
        ctx.stroke();
        if (row.frac != null) {
          roundRect(ctx, pad, rowY, Math.max(44 * s, maxW * row.frac * easeOut(clamp((local - d) / 0.8))), 88 * s, 22 * s);
          ctx.fillStyle = row.color ?? accent;
          ctx.globalAlpha = al * 0.28;
          ctx.fill();
        }
        ctx.restore();
        ctx.save();
        ctx.globalAlpha = al;
        roundRect(ctx, pad, rowY + 18 * s, 6 * s, 52 * s, 3 * s);
        ctx.fillStyle = row.color ?? accent;
        ctx.fill();
        ctx.restore();
        const rowLogo = sl.id === "carrier" && this.opts.showLogos !== false;
        const rowLogoH = 48 * s;
        const rowLogoW = rowLogo ? airlineLogoWidth(row.label, rowLogoH) : 0;
        if (rowLogo) {
          ctx.save();
          ctx.globalAlpha = al;
          drawAirlineLogo(ctx, row.label, pad + 28 * s + rowLogoW / 2, rowY + 44 * s, rowLogoH);
          ctx.restore();
        }
        const labelX = pad + 28 * s + rowLogoW + (rowLogoW ? 16 * s : 0);
        drawText(ctx, row.label, labelX, rowY + 56 * s, { size: 32 * s, weight: 600, color: ink, alpha: al, maxW: maxW * 0.66 - rowLogoW });
        drawText(ctx, row.value, pad + maxW - 28 * s, rowY + 56 * s, { size: 36 * s, weight: 800, color: ink, alpha: al, align: "right", maxW: maxW * 0.3 });
        y += 104 * s;
      });
    }
    if (sl.chips?.length) {
      let x = pad;
      let row = 0;
      sl.chips.slice(0, 14).forEach((c, i) => {
        const d = 0.8 + i * 0.08;
        ctx.font = font(700, 30 * s);
        const w = ctx.measureText(c).width + 44 * s;
        if (x + w > pad + maxW) {
          x = pad;
          row++;
        }
        const cy = y + row * 74 * s + rise(d);
        ctx.save();
        ctx.globalAlpha = a(d);
        roundRect(ctx, x, cy, w, 58 * s, 29 * s);
        ctx.fillStyle = "rgba(255,255,255,0.08)";
        ctx.fill();
        ctx.strokeStyle = "rgba(255,255,255,0.16)";
        ctx.lineWidth = 1.5 * s;
        ctx.stroke();
        ctx.restore();
        drawText(ctx, c, x + 22 * s, cy + 40 * s, { size: 30 * s, weight: 700, color: ink, alpha: a(d) });
        x += w + 14 * s;
      });
    }
    if (sl.bars?.length) {
      const max = Math.max(...sl.bars.map((b) => b.value), 1);
      const bh = (this.tall ? 340 : 210) * s;
      const gap = 12 * s;
      const bw = (maxW - gap * (sl.bars.length - 1)) / sl.bars.length;
      // Baseline so the quiet months still read as a chart.
      ctx.fillStyle = "rgba(255,255,255,0.12)";
      ctx.fillRect(pad, y + bh, maxW, 2 * s);
      sl.bars.forEach((b, i) => {
        const grow = easeOut(clamp((local - 0.7 - i * 0.05) / 0.7));
        const h = Math.max(8 * s, (b.value / max) * bh * grow);
        const x = pad + i * (bw + gap);
        ctx.save();
        roundRect(ctx, x, y + bh - h, bw, h, Math.min(10 * s, bw / 2));
        ctx.fillStyle = b.highlight ? accent : "rgba(255,255,255,0.22)";
        ctx.fill();
        ctx.restore();
        drawText(ctx, b.label, x + bw / 2, y + bh + 42 * s, { size: 26 * s, weight: 700, color: ink, align: "center", alpha: 0.8 });
      });
    }

    drawText(ctx, "TRAVEL WRAP-UP", pad, H - 70 * s, { size: 24 * s, weight: 800, color: "rgba(247,251,255,0.55)", spacing: 4 * s });
    ctx.fillStyle = "rgba(255,255,255,0.16)";
    ctx.fillRect(pad, H - 50 * s, maxW, 4 * s);
    ctx.fillStyle = accent;
    ctx.fillRect(pad, H - 50 * s, maxW * clamp(local / dur), 4 * s);
  }

  /* ---------------- Outro ---------------- */

  private drawOutro(ctx: CanvasRenderingContext2D, local: number) {
    const s = this.W / 1080;
    const { W, H } = this;
    this.space(ctx, local + 10);
    const st = this.stats;
    const pad = 64 * s;

    // Mini globe with every route.
    const globeR = this.tall ? 250 * s : Math.min(170 * s, H * 0.16);
    const saved = { c: this.globeC, v: this.viewR };
    const outroC: [number, number] = [W / 2, this.tall ? 250 * s + globeR : 50 * s + globeR];
    this.globeC = outroC;
    const base = this.overviewCam();
    const cam: Cam = { center: [base.center[0] + local * 8, base.center[1]], logR: Math.log(globeR) };
    const intro = easeOut(clamp(local / 0.8));
    ctx.save();
    ctx.globalAlpha = intro;
    this.drawGlobe(ctx, cam);
    const rot = geoRotation([-cam.center[0], -cam.center[1]]) as unknown as (p: [number, number]) => [number, number];
    for (const l of this.legs) this.drawArc(ctx, cam, rot, l, 1, { color: MODE_COLOR[l.trip.mode], width: 2.5 * s, alpha: 0.9 });
    ctx.restore();
    this.globeC = saved.c;
    this.viewR = saved.v;

    const y = outroC[1] + globeR + (this.tall ? 130 : 90) * s;
    const name = this.opts.name.trim();
    const title = `${name ? `${name}${/s$/i.test(name) ? "'" : "'s"}` : "My"} ${st.label} in Travel`;
    drawText(ctx, title, W / 2, y, { size: 60 * s, weight: 900, align: "center", maxW: W - pad * 2, alpha: intro });
    drawText(ctx, st.persona.title, W / 2, y + 56 * s, { size: 36 * s, weight: 700, align: "center", color: "#7CF0FF", alpha: intro, maxW: W - pad * 2 });

    const top = st.topAirports[0] ?? st.places[0];
    const cells = [
      { k: unitWords().title, v: fmtInt(dist(st.miles)) },
      { k: "Hours", v: fmtInt(st.minutes / 60) },
      { k: "Legs", v: fmtInt(st.legs) },
      { k: "Countries", v: fmtInt(st.countries.length) },
      { k: "Cities", v: fmtInt(st.cities.length) },
      { k: "Continents", v: fmtInt(st.continents.length) },
      { k: "Top spot", v: top ? shortCode(top.item) : "—" },
      {
        k: st.topRoute ? "Top route" : "Longest",
        v: st.topRoute
          ? `${shortCode(st.topRoute.a)}⇄${shortCode(st.topRoute.b)}`
          : st.longest
            ? `${shortCode(st.longest.from)}→${shortCode(st.longest.to)}`
            : "—",
      },
      { k: st.flights ? "Flights" : "Trips", v: fmtInt(st.flights || st.journeys) },
    ];
    const gy = y + 100 * s;
    const cols = 3;
    const gap = 18 * s;
    const cw = (W - pad * 2 - gap * (cols - 1)) / cols;
    const ch = Math.min(this.tall ? 180 * s : 150 * s, (H - gy - 110 * s - gap * 2) / 3);
    cells.forEach((c, i) => {
      const d = 0.4 + i * 0.07;
      const al = easeOut(clamp((local - d) / 0.5));
      const x = pad + (i % cols) * (cw + gap);
      const cy = gy + Math.floor(i / cols) * (ch + gap) + (1 - al) * 30 * s;
      ctx.save();
      ctx.globalAlpha = al;
      roundRect(ctx, x, cy, cw, ch, 26 * s);
      ctx.fillStyle = "rgba(255,255,255,0.07)";
      ctx.fill();
      ctx.strokeStyle = "rgba(124,240,255,0.22)";
      ctx.lineWidth = 2 * s;
      ctx.stroke();
      ctx.fillStyle = "#7CF0FF";
      ctx.fillRect(x + 22 * s, cy, cw - 44 * s, 3 * s);
      ctx.restore();
      drawText(ctx, c.v, x + cw / 2, cy + ch * 0.55, { size: Math.min(58 * s, ch * 0.38), weight: 900, align: "center", maxW: cw - 30 * s, alpha: al });
      drawText(ctx, c.k.toUpperCase(), x + cw / 2, cy + ch * 0.55 + 46 * s, { size: 22 * s, weight: 700, align: "center", color: "rgba(255,255,255,0.6)", alpha: al, spacing: 3 * s });
    });
    drawText(ctx, "TRAVEL WRAP-UP", W / 2, H - 60 * s, { size: 26 * s, weight: 800, align: "center", color: "rgba(255,255,255,0.5)", spacing: 6 * s });
  }

  /** Time of a still that works as a summary poster. */
  get posterTime(): number {
    return this.duration - 0.05;
  }
}

/** Interpolate between cameras, zooming out mid-way when they are far apart (like a map "fly to"). */
function flyTo(a: Cam, b: Cam, t: number, viewR: number): Cam {
  const between = angularDeg(a.center, b.center);
  const half = Math.min(between / 2 + 4, 89);
  const Rboth = Math.log(clamp((viewR * 0.95) / Math.sin((half * Math.PI) / 180), viewR * 1.05, viewR * 60));
  const dip = Math.max(0, Math.min(a.logR, b.logR) - Rboth);
  return {
    center: greatCircle(a.center, b.center)(t),
    logR: lerp(a.logR, b.logR, t) - dip * Math.sin(Math.PI * t),
  };
}
