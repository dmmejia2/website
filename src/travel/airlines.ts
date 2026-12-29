/**
 * Airline marks for the video and tickets.
 * Compact symbols come from Simple Icons (CC0). Wordmarks are public-domain
 * Commons files. They identify the carrier that flew the trip. Trademarks
 * remain with the airlines. Unknown carriers get a generic wing badge.
 */

import { AIRLINE_ICON_PATH, AIRLINE_ICON_VIEWBOX, AIRLINE_WORDMARK } from "./airline-art";

export interface AirlineMark {
  code: string;
  name: string;
  primary: string;
  secondary: string;
  ink: string;
}

const BY_CODE: Record<string, AirlineMark> = {
  AA: { code: "AA", name: "American Airlines", primary: "#C8102E", secondary: "#0033A0", ink: "#ffffff" },
  WN: { code: "WN", name: "Southwest", primary: "#304CB2", secondary: "#F9B612", ink: "#ffffff" },
  DL: { code: "DL", name: "Delta", primary: "#003366", secondary: "#C8102E", ink: "#ffffff" },
  UA: { code: "UA", name: "United", primary: "#002244", secondary: "#0033A0", ink: "#ffffff" },
  AS: { code: "AS", name: "Alaska Airlines", primary: "#01426A", secondary: "#7ECDE6", ink: "#ffffff" },
  B6: { code: "B6", name: "JetBlue", primary: "#003876", secondary: "#68BBE3", ink: "#ffffff" },
  NK: { code: "NK", name: "Spirit", primary: "#FFEC00", secondary: "#000000", ink: "#111111" },
  F9: { code: "F9", name: "Frontier", primary: "#006341", secondary: "#7AC143", ink: "#ffffff" },
  G4: { code: "G4", name: "Allegiant", primary: "#1B3A6B", secondary: "#E31837", ink: "#ffffff" },
  HA: { code: "HA", name: "Hawaiian", primary: "#4B2E83", secondary: "#E31C79", ink: "#ffffff" },
  SY: { code: "SY", name: "Sun Country", primary: "#FFCD00", secondary: "#1B365D", ink: "#1B365D" },
  BA: { code: "BA", name: "British Airways", primary: "#075AAA", secondary: "#EB121C", ink: "#ffffff" },
  IB: { code: "IB", name: "Iberia", primary: "#D7192D", secondary: "#F5B335", ink: "#ffffff" },
  LA: { code: "LA", name: "LATAM", primary: "#1B0088", secondary: "#6C0EB2", ink: "#ffffff" },
  AR: { code: "AR", name: "Aerolineas Argentinas", primary: "#74ACDF", secondary: "#FFFFFF", ink: "#0B1F3A" },
  AM: { code: "AM", name: "Aeromexico", primary: "#000000", secondary: "#E31C23", ink: "#ffffff" },
  AF: { code: "AF", name: "Air France", primary: "#002157", secondary: "#E2011B", ink: "#ffffff" },
  LH: { code: "LH", name: "Lufthansa", primary: "#05164D", secondary: "#F9BA00", ink: "#ffffff" },
  KL: { code: "KL", name: "KLM", primary: "#00A1DE", secondary: "#FFFFFF", ink: "#003d5c" },
  EK: { code: "EK", name: "Emirates", primary: "#D71921", secondary: "#FFFFFF", ink: "#ffffff" },
  QR: { code: "QR", name: "Qatar Airways", primary: "#5C0A27", secondary: "#8A1538", ink: "#ffffff" },
  TK: { code: "TK", name: "Turkish Airlines", primary: "#C8102E", secondary: "#FFFFFF", ink: "#ffffff" },
  AC: { code: "AC", name: "Air Canada", primary: "#F01428", secondary: "#FFFFFF", ink: "#ffffff" },
  WS: { code: "WS", name: "WestJet", primary: "#00ADEF", secondary: "#FFFFFF", ink: "#003a52" },
  Y4: { code: "Y4", name: "Volaris", primary: "#5B2C8B", secondary: "#E31C79", ink: "#ffffff" },
  AV: { code: "AV", name: "Avianca", primary: "#E4002B", secondary: "#FFFFFF", ink: "#ffffff" },
  VY: { code: "VY", name: "Vueling", primary: "#FFD100", secondary: "#EE1C25", ink: "#111111" },
};

const NAME_TO_CODE: Record<string, string> = Object.fromEntries(
  Object.values(BY_CODE).flatMap((m) => [
    [m.name.toLowerCase(), m.code],
    [m.code.toLowerCase(), m.code],
  ])
);

const aliases: [string, string][] = [
  ["american", "AA"],
  ["southwest", "WN"],
  ["delta", "DL"],
  ["united", "UA"],
  ["alaska", "AS"],
  ["jetblue", "B6"],
  ["spirit", "NK"],
  ["frontier", "F9"],
  ["allegiant", "G4"],
  ["hawaiian", "HA"],
  ["british", "BA"],
  ["iberia", "IB"],
  ["latam", "LA"],
  ["aerolineas", "AR"],
  ["aeromexico", "AM"],
  ["air france", "AF"],
  ["lufthansa", "LH"],
  ["klm", "KL"],
  ["emirates", "EK"],
  ["qatar", "QR"],
  ["turkish", "TK"],
  ["air canada", "AC"],
  ["westjet", "WS"],
  ["volaris", "Y4"],
  ["avianca", "AV"],
  ["vueling", "VY"],
];
for (const [alias, code] of aliases) NAME_TO_CODE[alias] = code;

export function airlineCode(carrier?: string): string | undefined {
  if (!carrier) return undefined;
  const raw = carrier.trim();
  if (!raw) return undefined;
  const upper = raw.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (BY_CODE[upper]) return upper;
  if (upper.length === 2 && /^[A-Z0-9]{2}$/.test(upper)) return upper;
  const lower = raw.toLowerCase();
  if (Object.hasOwn(NAME_TO_CODE, lower)) return NAME_TO_CODE[lower];
  for (const [alias, code] of aliases) if (lower.includes(alias)) return code;
  return undefined;
}

export function airlineMark(carrier?: string): AirlineMark | undefined {
  const code = airlineCode(carrier);
  return code ? BY_CODE[code] : undefined;
}

export function airlineAccent(carrier?: string, fallback = "#7CF0FF"): string {
  return airlineMark(carrier)?.primary ?? fallback;
}

const wordmarkImages = new Map<string, HTMLImageElement>();
let wordmarkLoad: Promise<void> | null = null;

/** Load wordmark SVGs before the first video frame. Safe to call more than once. */
export function preloadAirlineLogos(): Promise<void> {
  if (typeof Image === "undefined") return Promise.resolve();
  wordmarkLoad ??= Promise.all(
    Object.entries(AIRLINE_WORDMARK).map(
      ([code, art]) =>
        new Promise<void>((resolve) => {
          const img = new Image();
          img.onload = () => {
            wordmarkImages.set(code, img);
            resolve();
          };
          img.onerror = () => resolve();
          img.src = art.src;
        })
    )
  ).then(() => undefined);
  return wordmarkLoad;
}

/** Drawn width of a logo of the given height. Wordmarks are wider than they are tall. */
export function airlineLogoWidth(carrier: string | undefined, height: number): number {
  const code = airlineCode(carrier);
  const mark = code ? AIRLINE_WORDMARK[code] : undefined;
  if (!mark || (code && AIRLINE_ICON_PATH[code])) return height;
  return Math.min(height * mark.aspect, height * 3.4);
}

/** Compact HTML badge for ticket lists. Brand colors when known; slate wing otherwise. */
export function airlineBadgeHtml(carrier: string | undefined, esc: (s: string) => string): string {
  const mark = airlineMark(carrier);
  if (mark) {
    const path = AIRLINE_ICON_PATH[mark.code];
    const word = AIRLINE_WORDMARK[mark.code];
    const style = `--a:${mark.primary};--b:${mark.secondary};--ink:${mark.ink}`;
    if (path) {
      const box = AIRLINE_ICON_VIEWBOX[mark.code] ?? "0 0 24 24";
      return `<span class="c-air" style="${style}" title="${esc(mark.name)}"><svg viewBox="${box}" aria-hidden="true"><path fill="currentColor" d="${path}"/></svg></span>`;
    }
    if (word) {
      return `<span class="c-air c-air-word" style="${style}" title="${esc(mark.name)}"><img src="${word.src}" alt="" /></span>`;
    }
    return `<span class="c-air" style="${style}" title="${esc(mark.name)}">${esc(mark.code)}</span>`;
  }
  const label = carrier?.trim();
  const letters = label
    ? label
        .split(/\s+/)
        .map((w) => w[0])
        .join("")
        .slice(0, 2)
        .toUpperCase()
    : "✈";
  return `<span class="c-air c-air-generic" title="${esc(label || "Carrier")}">${esc(letters)}</span>`;
}

const iconPaths = new Map<string, Path2D>();

function iconPath(code: string): Path2D | undefined {
  const d = AIRLINE_ICON_PATH[code];
  if (!d || typeof Path2D === "undefined") return undefined;
  let path = iconPaths.get(code);
  if (!path) {
    path = new Path2D(d);
    iconPaths.set(code, path);
  }
  return path;
}

/** Rounded badge with the airline mark, or a generic wing when the carrier is unknown. `size` is the height. */
export function drawAirlineLogo(
  ctx: CanvasRenderingContext2D,
  carrier: string | undefined,
  x: number,
  y: number,
  size: number,
  opts: { rounded?: boolean; frame?: boolean } = {}
) {
  const mark = airlineMark(carrier);
  const code = mark?.code;
  const width = airlineLogoWidth(carrier, size);
  const r = size / 2;
  ctx.save();
  ctx.translate(x, y);

  if (mark) {
    const wordOnly = !!(code && AIRLINE_WORDMARK[code] && !AIRLINE_ICON_PATH[code]);
    ctx.beginPath();
    if (opts.rounded === false) ctx.rect(-width / 2, -r, width, size);
    else ctx.roundRect(-width / 2, -r, width, size, Math.min(r * 0.28, size * 0.22));
    if (wordOnly) {
      ctx.fillStyle = "#f4f7fb";
      ctx.fill();
    } else {
      const g = ctx.createLinearGradient(-width / 2, -r, width / 2, r);
      g.addColorStop(0, mark.primary);
      g.addColorStop(1, mark.secondary);
      ctx.fillStyle = g;
      ctx.fill();
    }
    if (opts.frame !== false) {
      ctx.strokeStyle = "rgba(255,255,255,0.28)";
      ctx.lineWidth = Math.max(1, size * 0.04);
      ctx.stroke();
    }
    const path = code ? iconPath(code) : undefined;
    const word = code ? wordmarkImages.get(code) : undefined;
    if (path) {
      const pad = size * 0.18;
      const box = (code && AIRLINE_ICON_VIEWBOX[code] ? AIRLINE_ICON_VIEWBOX[code] : "0 0 24 24").split(" ").map(Number);
      const scale = (size - pad * 2) / Math.max(box[2], box[3]);
      ctx.save();
      ctx.beginPath();
      ctx.rect(-width / 2, -r, width, size);
      ctx.clip();
      ctx.translate(-(box[0] + box[2] / 2) * scale, -(box[1] + box[3] / 2) * scale);
      ctx.scale(scale, scale);
      ctx.fillStyle = mark.ink;
      ctx.fill(path);
      ctx.restore();
    } else if (word && word.complete && word.naturalWidth) {
      const pad = size * 0.12;
      const maxW = width - pad * 2;
      const maxH = size - pad * 2;
      const scale = Math.min(maxW / word.naturalWidth, maxH / word.naturalHeight);
      const dw = word.naturalWidth * scale;
      const dh = word.naturalHeight * scale;
      ctx.drawImage(word, -dw / 2, -dh / 2, dw, dh);
    } else {
      ctx.fillStyle = mark.ink;
      ctx.font = `800 ${Math.round(size * 0.38)}px Archivo, 'Plus Jakarta Sans', system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(mark.code, 0, 1);
    }
  } else {
    // Generic carrier badge: a calm wing on a slate disc.
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    const g = ctx.createLinearGradient(-r, -r, r, r);
    g.addColorStop(0, "#1a2744");
    g.addColorStop(1, "#0d1528");
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = "rgba(180,210,240,0.45)";
    ctx.lineWidth = Math.max(1, size * 0.05);
    ctx.stroke();
    ctx.fillStyle = "rgba(230,240,255,0.92)";
    ctx.beginPath();
    ctx.moveTo(-r * 0.55, 0.08 * r);
    ctx.quadraticCurveTo(0, -0.55 * r, r * 0.6, -0.12 * r);
    ctx.quadraticCurveTo(0.1 * r, 0.05 * r, -r * 0.15, 0.28 * r);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-0.05 * r, -0.05 * r);
    ctx.lineTo(0.08 * r, -0.42 * r);
    ctx.lineTo(0.18 * r, -0.05 * r);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}
