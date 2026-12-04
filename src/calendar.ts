import { generateXpm2, type RectangleElement } from "@busy-app/busy-lib";
import type { Life } from "./life";

/** An XPM2 bitmap and its size, ready for an `xpmbitmap` element. */
export interface Bitmap {
  data: string;
  width: number;
  height: number;
}

/** Years per column of the front calendar: one column is a decade. */
const DECADE = 10;

/**
 * Colours of a life, from birth to the expected end: green, yellow at the halfway point, red at the end. Spent time
 * shows them at full strength, time ahead at DIM, so the whole gradient is always there.
 */
const START = [0x30, 0xd1, 0x58];
const MIDDLE = [0xff, 0xd6, 0x0a];
const END = [0xff, 0x45, 0x3a];
const DIM = 0.3;
const NOW = "#FFFFFF";

/** Shades per half of the calendar gradient: an XPM2 image takes at most 32 colours. */
const STEPS = 7;

const hex = (n: number) => Math.round(n).toString(16).padStart(2, "0").toUpperCase();

/** Colour at `t` (0 at birth, 1 at the expected end) as #RRGGBB, at full strength or dimmed. */
export function lifeColor(t: number, dim = false): string {
  const u = Math.min(1, Math.max(0, t));
  const [a, b, k] = u < 0.5 ? [START, MIDDLE, u * 2] : [MIDDLE, END, (u - 0.5) * 2];
  const f = dim ? DIM : 1;
  return `#${hex((a[0] + (b[0] - a[0]) * k) * f)}${hex((a[1] + (b[1] - a[1]) * k) * f)}${hex((a[2] + (b[2] - a[2]) * k) * f)}`;
}

/** Share of the expected life lived, 0–1. */
export function lifeFraction(life: Life): number {
  return Math.min(1, life.daysLived / life.totalDays);
}

/**
 * Front, calendar style: one LED per year, one column per decade, read top to bottom. Each year takes its colour from
 * the life gradient: full for the years spent, dim for the years ahead, white for the current year.
 */
export function yearsCalendar(life: Life): Bitmap {
  const cols = Math.ceil(life.lifespan / DECADE);
  const rows = Math.min(DECADE, life.lifespan);

  // Symbols A.. for spent shades, a.. for dim ones; the gradient is cut into 2 × STEPS shades.
  const palette: Record<string, string> = { " ": "none", o: NOW };
  const shades = STEPS * 2;
  for (let s = 0; s < shades; s++) {
    palette[String.fromCharCode(65 + s)] = lifeColor(s / (shades - 1));
    palette[String.fromCharCode(97 + s)] = lifeColor(s / (shades - 1), true);
  }

  const grid: string[] = [];
  for (let r = 0; r < rows; r++) {
    let line = "";
    for (let c = 0; c < cols; c++) {
      if (c > 0) line += " ";
      const year = c * DECADE + r;
      const shade = Math.round((year / Math.max(1, life.lifespan - 1)) * (shades - 1));
      if (year >= life.lifespan) line += " ";
      else if (year === life.age) line += "o";
      else line += String.fromCharCode((year < life.age ? 65 : 97) + shade);
    }
    grid.push(line);
  }

  return { data: generateXpm2({ palette, grid }), width: cols * 2 - 1, height: rows };
}

/**
 * Front, progress bar style: the life gradient drawn with the display's own horizontal gradients, at full strength
 * up to today, dim after it, and a white pixel for today. Each half of the gradient is its own rectangle, as one
 * rectangle blends only two colours.
 */
export function barElements(life: Life, x: number, y: number, width: number, height: number): RectangleElement[] {
  // Today's pixel; past the expected lifespan the whole bar is spent and there is no today.
  const now = life.daysLeft < 0 ? width : Math.min(width - 1, Math.floor(lifeFraction(life) * width));
  const half = Math.round(width / 2);
  const at = (px: number, dim: boolean) => `${lifeColor(px / (width - 1), dim)}FF`;

  // A part with no pixels this day goes off screen, so the one drawn on a previous day does not linger.
  const rect = (id: string, from: number, to: number, dim: boolean, colors?: string[]): RectangleElement =>
    to > from
      ? {
          type: "rectangle",
          id,
          x: x + from,
          y,
          width: to - from,
          height,
          fill: to - from > 1 && !colors ? "gradient_h" : "solid",
          fill_colors: colors ?? (to - from > 1 ? [at(from, dim), at(to - 1, dim)] : [at(from, dim)]),
          border_width: 0,
        }
      : { type: "rectangle", id, x: -100, y: 0, width: 1, height: 1, fill: "none", border_width: 0 };

  return [
    rect("bar_s0", 0, Math.min(now, half), false),
    rect("bar_s1", half, Math.max(half, now), false),
    rect("bar_a0", Math.min(now + 1, half), half, true),
    rect("bar_a1", Math.max(now + 1, half), width, true),
    rect("bar_now", now, Math.min(now + 1, width), false, [`${NOW}FF`]),
  ];
}
