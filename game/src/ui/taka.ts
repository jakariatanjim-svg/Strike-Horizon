import { CURRENCY_NAME } from '../data/config';

/**
 * TAKA is the in-game currency. The icon is drawn with canvas code and uses no
 * image file, so it stays sharp at any size and needs no asset.
 */

export interface TakaIconOptions {
  /** Height in CSS pixels. Width follows the proportions of the coin. */
  height: number;
  /** Device pixel ratio, so the icon stays sharp on high-density screens. */
  pixelRatio?: number;
}

const GOLD = '#f2c14e';
const GOLD_DARK = '#a8741a';
const INK = '#2b1a05';

/** Draws the TAKA coin, with its name beside it, and returns the canvas. */
export function drawTakaIcon(options: TakaIconOptions): HTMLCanvasElement {
  const ratio = options.pixelRatio ?? 1;
  const height = options.height * ratio;
  const coin = height;
  const labelSize = height * 0.62;
  const gap = height * 0.25;
  const font = `700 ${labelSize}px system-ui, sans-serif`;

  const measure = document.createElement('canvas').getContext('2d');
  if (!measure) throw new Error('2D canvas is not available for the TAKA icon');
  measure.font = font;
  const textWidth = measure.measureText(CURRENCY_NAME).width;

  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(coin + gap + textWidth);
  canvas.height = Math.ceil(height);
  canvas.style.width = `${canvas.width / ratio}px`;
  canvas.style.height = `${options.height}px`;

  const draw = canvas.getContext('2d');
  if (!draw) throw new Error('2D canvas is not available for the TAKA icon');
  drawCoin(draw, coin / 2, height / 2, coin / 2 - 1);
  draw.font = font;
  draw.fillStyle = GOLD;
  draw.textBaseline = 'middle';
  draw.fillText(CURRENCY_NAME, coin + gap, height / 2 + 1);
  return canvas;
}

function drawCoin(context: CanvasRenderingContext2D, cx: number, cy: number, radius: number): void {
  const rim = context.createRadialGradient(cx, cy, radius * 0.4, cx, cy, radius);
  rim.addColorStop(0, GOLD);
  rim.addColorStop(1, GOLD_DARK);
  context.beginPath();
  context.arc(cx, cy, radius, 0, Math.PI * 2);
  context.fillStyle = rim;
  context.fill();

  context.lineWidth = Math.max(1, radius * 0.08);
  context.strokeStyle = GOLD_DARK;
  context.stroke();

  // A ring inside the rim makes the coin read as a coin, not a disc.
  context.beginPath();
  context.arc(cx, cy, radius * 0.78, 0, Math.PI * 2);
  context.lineWidth = Math.max(1, radius * 0.06);
  context.strokeStyle = INK;
  context.globalAlpha = 0.35;
  context.stroke();
  context.globalAlpha = 1;

  // A "T" in the middle, drawn with lines.
  context.strokeStyle = INK;
  context.lineCap = 'round';
  context.lineWidth = radius * 0.22;
  context.beginPath();
  context.moveTo(cx - radius * 0.42, cy - radius * 0.38);
  context.lineTo(cx + radius * 0.42, cy - radius * 0.38);
  context.moveTo(cx, cy - radius * 0.38);
  context.lineTo(cx, cy + radius * 0.46);
  context.stroke();
}

/**
 * Formats a whole TAKA amount with thousands separators, for example 1,500.
 * Written by hand, so the output does not depend on the device locale.
 */
export function formatTaka(amount: number): string {
  if (!Number.isSafeInteger(amount) || amount < 0) {
    throw new RangeError('TAKA amounts must be whole numbers, zero or more');
  }
  return String(amount).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** The full label shown in the HUD, for example "TAKA 1,500". */
export function takaLabel(amount: number): string {
  return `${CURRENCY_NAME} ${formatTaka(amount)}`;
}
