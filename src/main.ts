import { device } from "@shared/device";
import { loadValues, type SettingsValues } from "@shared/settings";
import { column, render, row, textWidth, type DeviceFont, type DisplayDrawParams, type Node } from "@busy-app/busy-lib";
import manifest from "./appmeta/manifest.json";
import { barElements, lifeColor, lifeFraction, yearsCalendar, type Bitmap } from "./calendar";
import { dayNumber, formatInt, lifeOn, parseLocalTimestamp, type CalendarDate, type Life } from "./life";
import { MAX_QUOTE_LINES, QUOTES, wrapQuote, type WrappedQuote } from "./quotes";

/** The name the app draws under; the device clears elements by this id. */
const APP = manifest.id;

/** Defaults from settings.json. A birth date equal to them means the user has not set theirs yet. */
const DEFAULT_BIRTH: CalendarDate = { year: 2000, month: 1, day: 1 };
const DEFAULT_LIFESPAN = 73;

/** Layout options from the settings' Layout group. */
const FRONT_STYLES = ["bar", "calendar"] as const;
type FrontStyle = (typeof FRONT_STYLES)[number];
const BACK_SCREENS = ["quotes", "mirror"] as const;
type BackScreen = (typeof BACK_SCREENS)[number];
/** The effect that takes the day away; "daily" picks a different one each day. */
const EFFECT_CHOICES = ["daily", "fire", "sand", "wind", "water"] as const;
type EffectChoice = (typeof EFFECT_CHOICES)[number];
type Effect = Exclude<EffectChoice, "daily">;
const EFFECTS: readonly Effect[] = ["fire", "sand", "wind", "water"];
/** The demo (see demoNext): until the birth date is set, always (a showcase: only Back works), or never. */
const DEMO_CHOICES = ["auto", "on", "off"] as const;
/** How the new digits appear: fading in once the effect has cleared, or put in under it while it covers them. */
const TRANSITIONS = ["fade", "seamless"] as const;
type Transition = (typeof TRANSITIONS)[number];
/**
 * Decimal places of the share of life lived. At eight the last digit is about a quarter second; ten, about 2.5 ms, is
 * as fine as the clock goes.
 */
const LIVED_DECIMALS = ["8", "3", "4", "5", "6", "7", "9", "10"] as const;
/** The share of life lived is redrawn as often as its last digit moves, but no more than this often, nor less than once a second. */
const LIVED_TICK_MIN_MS = 250;
/** Decimals of the share of life lived in the big font; any more are small. */
const BIG_DECIMALS = 3;

/** What the big number shows; the wheel steps through them. */
const VIEWS = ["days", "weeks", "years", "lived", "age", "day"] as const;
type View = (typeof VIEWS)[number];

/** localStorage key for the last view, so the app reopens where the user left it. */
const VIEW_KEY = "view";
/** Wait this long after the last view change before writing it to flash. */
const SAVE_DELAY_MS = 5000;

/** How long the "set your birth date" hint shows on the front at launch, while the birth date is the default. */
const HINT_MS = 4000;
/**
 * The demo's timing: how long a day's effect idles before it sweeps, how long the new count then stays before it
 * glides into the days left, and how long the days left and the share of life lived show.
 */
const DEMO_WAIT_MS = 2500;
const DEMO_SETTLED_MS = 1800;
const DEMO_DAYS_MS = 3000;
const DEMO_LIVED_MS = 3500;

/** localStorage key for the last day spent, as a day number. Named "torn" by an earlier version; kept so its state carries over. */
const SPENT_KEY = "torn";
/**
 * Every effect's sweep section: 96 frames at 25 fps. Nothing shows through from 1200 to 1920 ms (frames 30–48), so
 * the numbers take today's place then, under cover; the effect has cleared by the end.
 */
const SWAP_MS = 1550;
/** After a draw fails (an app of a higher priority has the screen, say), the screen is sent again this often. */
const DRAW_RETRY_MS = 2000;
/**
 * How long the whole count stays over the debris as the effect starts (see waitingElements): long enough for the bar
 * to open the debris's files, short of the first debris to move (fire's, 360 ms in).
 */
const SWEEP_HOLD_MS = 250;
/**
 * The sweep plays its 3840 ms from when its draw reaches the bar, a little after the press; taken away any sooner, the
 * last of wind's dust would vanish at once rather than thin out. Its last frame is empty, and the bar holds it.
 */
const SWEEP_END_MS = 4300;
/**
 * Once acknowledged, the new count glides into the days-left view in ARRIVE_MS, redrawn every ARRIVE_TICK_MS or as
 * fast as the bar takes a frame, whichever is slower; the glide goes by the clock, so slow frames do not stretch it.
 */
const ARRIVE_MS = 450;
const ARRIVE_TICK_MS = 30;
/** Once the sweep has cleared, the new digits fade in from black over this many steps of FADE_STEP_MS. */
const FADE_STEPS = 8;
const FADE_STEP_MS = 80;
/** Where each glyph's debris animation draws the glyph: the units digit of a five-digit count, centred, as in the generator. */
const DEBRIS_X = 48;
const GLYPH_NAMES: Record<string, string> = { ",": "comma", "+": "plus" };
/** Where else sand's debris is drawn (tools/make-anims.mjs SAND_DEBRIS_X): every place a changing digit can be. */
const SAND_DEBRIS_X = [17, 20, 22, 24, 25, 27, 29, 30, 31, 32, 34, 36, 37, 39, 41, 43, 44, 51];

/** Redraw a moment after midnight, and retry this soon when the clock cannot be read. */
const AFTER_MIDNIGHT_MS = 2000;
const RETRY_MS = 60_000;
/**
 * The bar sets its clock over the network a little while after it starts. Until then, after it has been without
 * power, its clock reads whatever its chip fell back to (1 January 2026, in the firmware's furi_hal_rtc_init). A date
 * before this build is a clock not set yet: the app waits for it rather than count from it.
 */
const CLOCK_FLOOR = dayNumber(2026, 12, 1);
/** The bar's clock is read again this often, so the day changes on time even if the clock was set while the app ran. */
const CLOCK_CHECK_MS = 60_000;
/** And this often while it waits for the clock to be set, or for an effect to end. */
const CLOCK_WAIT_MS = 5_000;
/** How far (s) the bar's clock may be from the app's own count of it before the app takes it again. */
const CLOCK_SLIP_S = 2;

/** Front screen, and the progress bar along its bottom, 1 px in from each edge. */
const FRONT_WIDTH = 72;
const FRONT_HEIGHT = 16;
const BAR_WIDTH = 70;
const BAR_HEIGHT = 4;
/** Gap between the big number and its label when they share a line above the bar. */
const INLINE_GAP = 2;

/** The back screen's usable area: the firmware draws its status icons down the right edge, from x = 150. */
const BACK_WIDTH = 148;
const BACK_HEIGHT = 80;
const QUOTE_WIDTH = BACK_WIDTH - 4;

const WHITE = "#FFFFFFFF";
const GOLD = "#FFC940FF";
const YELLOW = "#FFD60AFF";
const BACK_GRAY = "#A0A0A0FF";

type Element = DisplayDrawParams["elements"][number];

/**
 * What the front shows: today's effect waiting, sweeping today away, the new count waiting to be acknowledged, the
 * new count gliding into the days-left view, or the numbers. The effect comes first each day; once it has swept, the
 * numbers count today as spent.
 */
type Mode = "waiting" | "sweeping" | "settled" | "arriving" | "views";

interface Profile {
  birth: CalendarDate;
  lifespan: number;
  /** True while the birth date is still the default. */
  placeholder: boolean;
  frontStyle: FrontStyle;
  backScreen: BackScreen;
  effect: EffectChoice;
  transition: Transition;
  demo: (typeof DEMO_CHOICES)[number];
  /** Decimal places of the share of life lived, 3 to 10. */
  livedDecimals: number;
}

/** Everything drawn for the current day. */
interface Day {
  life: Life;
  /** Today as a day number, to tell whether today has been spent. */
  today: number;
  /** The years calendar, in calendar style; the progress bar is drawn from `life` directly. */
  years: Bitmap | null;
  quote: WrappedQuote;
  /** Today's animation files, without their size: the effect, in today's variant. */
  animation: string;
  /** Decimals of the share of life lived beyond the big ones, drawn small and ticking. */
  fine: number;
}

interface Headline {
  value: string;
  label: string;
  /** Shorter label, for when the long one does not fit next to the value. */
  short: string;
  color: string;
  /** Label colour: the life gradient at today, so the label matches the bar or calendar. */
  labelColor: string;
  /** The live digits after the value, in the small font: the share of life lived, down to the second. */
  fine?: string;
}

const report = (err: unknown) =>
  console.error(`${APP}: ${err instanceof Error ? err.message : String(err)}`);

function readInt(values: SettingsValues | null, key: string, fallback: number, min: number, max: number): number {
  const n = Number(values?.[key]);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fallback;
}

function readEnum<T extends string>(values: SettingsValues | null, key: string, options: readonly T[]): T {
  const v = values?.[key];
  return options.includes(v as T) ? (v as T) : options[0];
}

function profileFrom(values: SettingsValues | null): Profile {
  const birth = {
    year: readInt(values, "birth_year", DEFAULT_BIRTH.year, 1900, 2100),
    month: readInt(values, "birth_month", DEFAULT_BIRTH.month, 1, 12),
    day: readInt(values, "birth_day", DEFAULT_BIRTH.day, 1, 31),
  };
  // Grouped settings come back as a nested object.
  const layout = values?.layout;
  const layoutValues = typeof layout === "object" && layout !== null ? (layout as SettingsValues) : null;
  return {
    birth,
    lifespan: readInt(values, "life_expectancy", DEFAULT_LIFESPAN, 1, 120),
    placeholder:
      birth.year === DEFAULT_BIRTH.year && birth.month === DEFAULT_BIRTH.month && birth.day === DEFAULT_BIRTH.day,
    frontStyle: readEnum(layoutValues, "front_style", FRONT_STYLES),
    backScreen: readEnum(layoutValues, "back_screen", BACK_SCREENS),
    effect: readEnum(layoutValues, "effect", EFFECT_CHOICES),
    transition: readEnum(layoutValues, "transition", TRANSITIONS),
    demo: readEnum(layoutValues, "demo", DEMO_CHOICES),
    livedDecimals: Number(readEnum(layoutValues, "lived_decimals", LIVED_DECIMALS)),
  };
}

/** The device's local date and time; the JS clock is the fallback when the request fails. */
async function now(): Promise<{ date: CalendarDate; secondsOfDay: number }> {
  try {
    const parsed = parseLocalTimestamp((await device.TimeGet()).timestamp);
    if (parsed) return parsed;
  } catch (err) {
    report(err);
  }
  const d = new Date();
  return {
    date: { year: d.getFullYear(), month: d.getMonth() + 1, day: d.getDate() },
    secondsOfDay: d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds(),
  };
}

/**
 * The share of life lived now, by the clock, as text: BIG_DECIMALS decimals (one fewer past 100 %, to keep the width)
 * and `fine` more. It counts the time actually lived, whether today is spent or not.
 */
function livedDigits(life: Life, seconds: number, fine: number): string {
  const pct = ((life.daysLived + seconds / 86_400) / life.totalDays) * 100;
  return pct.toFixed((pct < 100 ? BIG_DECIMALS : BIG_DECIMALS - 1) + fine);
}

/** The big number and its label. Past the expected lifespan, the days left turn into bonus days. */
function headline(view: View, life: Life, spent: boolean, seconds: number, fine: number): Headline {
  // Once today is swept away, it counts as spent. The day of life and the age stay as they are.
  const day = life;
  if (spent) life = { ...life, daysLived: life.daysLived + 1, daysLeft: life.daysLeft - 1 };
  const bonus = life.daysLeft < 0;
  const left = Math.abs(life.daysLeft);
  const sign = bonus ? "+" : "";
  const color = bonus ? GOLD : WHITE;
  const labelColor = `${lifeColor(lifeFraction(life))}FF`;
  const h = (value: string, label: string, short: string, valueColor = color): Headline => ({
    value,
    label,
    short,
    color: valueColor,
    labelColor,
  });
  switch (view) {
    case "days":
      const days = left === 1 ? "day" : "days";
      return bonus ? h(sign + formatInt(left), `bonus ${days}`, "bonus") : h(formatInt(left), `${days} left`, "left");
    case "weeks": {
      const weeks = Math.floor(left / 7);
      const unit = weeks === 1 ? "week" : "weeks";
      return bonus ? h(sign + formatInt(weeks), `bonus ${unit}`, "bonus") : h(formatInt(weeks), `${unit} left`, unit);
    }
    case "years": {
      const years = (left / 365.25).toFixed(1);
      return bonus ? h(sign + years, "bonus years", "bonus") : h(years, "years left", "years");
    }
    case "lived": {
      // Live, by the clock: a second is about 4e-8 % of a life, so eight decimals move every second. Past the big
      // ones, the rest are small.
      const digits = livedDigits(day, seconds, fine);
      if (fine === 0) return h(`${digits}%`, "of life lived", "lived");
      return { ...h(digits.slice(0, -fine), "lived", "lived"), fine: digits.slice(-fine) };
    }
    case "age":
      return h(String(life.age), `of ${life.lifespan} years`, `of ${life.lifespan}`, WHITE);
    case "day": {
      // The day of birth is day 1.
      const total = formatInt(day.totalDays);
      return h(formatInt(day.daysLived + 1), `of ${total} days`, `of ${total}`, WHITE);
    }
  }
}

/** The long label if it fits in `width` px, otherwise the short one. */
function fitLabel(h: { label: string; short: string }, width: number): string {
  return textWidth(h.label, "small") <= width ? h.label : h.short;
}

/** Front, calendar style: the years calendar on the left, the big number over its label on the right. */
function calendarFrame(years: Bitmap, h: Headline): Node {
  const gap = 5;
  const textWidthLeft = FRONT_WIDTH - 2 - years.width - gap;
  return row({ width: FRONT_WIDTH, height: FRONT_HEIGHT, align: "center", gap, padding: { left: 1 } }, [
    { type: "xpmbitmap", id: "years", ...years },
    column({ gap: 2 }, [
      // Bold if it fits beside the calendar, condensed if not (three decimals of a long life's share lived).
      { type: "text", id: "value", text: h.value, font: textWidth(h.value, "bold") <= textWidthLeft ? "bold" : "condensed", color: h.color },
      // The live digits do not fit beside the value here, so they lead the label line, without the word if need be.
      {
        type: "text",
        id: "label",
        text: h.fine
          ? ([`${widest(h.fine)}% ${h.short}`, `${widest(h.fine)}%`].find((t) => textWidth(t, "small") <= textWidthLeft) ?? widest(h.fine))
          : fitLabel(h, textWidthLeft),
        font: "small",
        color: h.labelColor,
      },
    ]),
  ]);
}

/**
 * Fonts the big digits and the "%" beside the small live ones may take, largest first. Written out as `font:`
 * literals so the build bundles their metrics: a font only ever chosen at run time has none, and measuring it throws.
 */
const SHRINKING: readonly { font: DeviceFont }[] = [{ font: "bold" }, { font: "condensed" }, { font: "small" }];

/**
 * Stands in for any digit when measuring: the widest. The small live digits each get a cell this wide, so nothing
 * moves as they tick ("1" is narrower than the rest).
 */
const WIDEST_DIGIT = "0";
const widest = (text: string) => text.replace(/[0-9]/g, WIDEST_DIGIT);

/**
 * Fonts for the big digits and the "%" beside the small live ones: the largest that fit across the screen, whatever
 * the digits.
 */
function fineFonts(value: string, fine: string): [DeviceFont, DeviceFont] {
  const fineWidth = textWidth(widest(fine), "small");
  for (const { font: big } of SHRINKING) {
    for (const { font: unit } of SHRINKING) {
      if (textWidth(widest(value), big) + 1 + fineWidth + 1 + textWidth("%", unit) <= FRONT_WIDTH - 1) return [big, unit];
    }
  }
  return ["small", "small"];
}

/** The small live digits, one per cell, from x: a digit that changes is sent alone and moves nothing beside it. */
function fineCells(fine: string, x: number, y: number, color: string): Element[] {
  const cell = textWidth(WIDEST_DIGIT, "small");
  return [...fine].map((ch, k) => ({ type: "text", id: `fine${k}`, text: ch, font: "small", color, x: x + k * cell, y }) as Element);
}

/** Where the progress bar goes: an empty box the layout positions, replaced by the bar's rectangles. */
const BAR_SLOT = "bar_slot";

/** Front, progress bar style: the number and its label on one line, life as a gradient bar underneath. */
function barFrame(life: Life, h: Headline) {
  const labelWidth = BAR_WIDTH - textWidth(h.value, "bold") - INLINE_GAP;
  const laidOut = render(
    column({ width: FRONT_WIDTH, height: FRONT_HEIGHT, justify: "center", align: "start", gap: 3, padding: { left: 1 } }, [
      // The live digits take the label's place, small, between the big digits and the "%": there is no room for both.
      // The more of them, the smaller the rest gets, to fit.
      h.fine
        ? ((fonts) =>
            row({ gap: 1, align: "end" }, [
              { type: "text", id: "value", text: h.value, font: fonts[0], color: h.color },
              { type: "text", id: "fine", text: widest(h.fine ?? ""), font: "small", color: h.labelColor },
              { type: "text", id: "unit", text: "%", font: fonts[1], color: h.color },
            ]))(fineFonts(h.value, h.fine))
        : row({ gap: INLINE_GAP, align: "end" }, [
            { type: "text", id: "value", text: h.value, font: "bold", color: h.color },
            { type: "text", id: "label", text: fitLabel(h, labelWidth), font: "small", color: h.labelColor },
          ]),
      { type: "rectangle", id: BAR_SLOT, width: BAR_WIDTH, height: BAR_HEIGHT, fill: "none", border_width: 0 },
    ]),
  );
  const slot = laidOut.find((el) => el.id === BAR_SLOT);
  const text = laidOut.filter((el) => el.id !== BAR_SLOT);
  return slot ? [...text, ...barElements(life, slot.x ?? 1, slot.y ?? 0, BAR_WIDTH, BAR_HEIGHT)] : text;
}

/**
 * Puts the live digits, laid out as their widest, into cells: on the bar, the "fine" text; on the calendar, the start
 * of the label, the rest of which follows the last cell.
 */
function withFineCells(el: Element, fine: string): Element[] {
  if (el.type !== "text" || (el.id !== "fine" && el.id !== "label")) return [el];
  const cells = fineCells(fine, el.x ?? 0, el.y ?? 0, el.color ?? WHITE);
  if (el.id === "fine") return cells;
  const rest = el.text.slice(fine.length);
  return rest ? [...cells, { ...el, text: rest, x: (el.x ?? 0) + textWidth(widest(fine), "small") }] : cells;
}

/**
 * The front screen's elements for the current view. Until today is spent, today's marker breathes:
 * a looping animation over the bar's white pixel or the calendar's current year.
 */
function frontElements(day: Day, view: View, spent: boolean, seconds = 0): Element[] {
  const h = headline(view, day.life, spent, seconds, day.fine);
  const laidOut: Element[] = day.years ? render(calendarFrame(day.years, h)) : barFrame(day.life, h);
  // The live digits were laid out as their widest; each now takes its own cell there.
  const out = h.fine ? laidOut.flatMap((el) => withFineCells(el, h.fine ?? "")) : laidOut;
  if (spent) return out;

  let at: { x: number; y: number; path: string } | null = null;
  const marker = out.find((el) => el.id === "bar_now");
  const years = out.find((el) => el.id === "years");
  if (marker && (marker.x ?? 0) >= 0) at = { x: marker.x ?? 0, y: marker.y ?? 0, path: "animations/pulse_1x4.anim" };
  if (years && day.life.age < day.life.lifespan) {
    const age = day.life.age;
    at = { x: (years.x ?? 0) + Math.floor(age / 10) * 2, y: (years.y ?? 0) + (age % 10), path: "animations/pulse_1x1.anim" };
  }
  if (at) out.push({ type: "animation", id: "pulse", path: at.path, loop: true, x: at.x, y: at.y, z_index: 3 });
  return out;
}

/** The day count as the waiting screen shows it: days left, or past the expected lifespan, "+" bonus days. */
function countText(daysLeft: number): string {
  return (daysLeft < 0 ? "+" : "") + formatInt(Math.abs(daysLeft));
}

/** How many characters at the start of the count stay the same from today to tomorrow (none if its length changes). */
function sameStart(before: string, after: string): number {
  if (before.length !== after.length) return 0;
  let n = 0;
  while (n < before.length && before[n] === after[n]) n++;
  return n;
}

/**
 * Today, waiting: the effect's small idle animation on the left and the days left, no words.
 *
 * When Start is pressed, the effect sweeps the whole screen, and the digits that change are part of it: each is its
 * glyph's debris animation, the glyph's pixels carried off by the same physics as the effect (burned, washed, blown,
 * buried), placed where that digit is. The digits that stay are drawn over the effect, untouched. The new digits
 * show at `fade` out of FADE_STEPS: faded in after the effect has cleared, or, seamless, at full once it covers them,
 * under it, so they come out as it clears.
 */
function waitingElements(life: Life, animation: string, mode: Mode, fade: number, holding = false): Element[] {
  const before = countText(life.daysLeft);
  const after = countText(life.daysLeft - 1);
  const color = life.daysLeft - (mode === "waiting" ? 0 : 1) < 0 ? GOLD : WHITE;
  // The count sits in the middle of the screen.
  const valueAt = (text: string, id: string, tint = color) =>
    render(column({ width: FRONT_WIDTH, height: FRONT_HEIGHT, justify: "center", align: "center" }, [{ type: "text", id, text, font: "bold", color: tint }]))[0];

  if (mode === "waiting") {
    return [
      valueAt(before, "value"),
      { type: "animation", id: "effect", path: `${animation}_72x16.anim`, section: "idle", loop: true, x: 0, y: 0, z_index: 5 },
    ];
  }
  const same = sameStart(before, after);
  const x0 = valueAt(before, "value").x ?? 0;
  const y0 = valueAt(before, "value").y ?? 0;

  if (mode === "settled") {
    // The digits that stayed keep their place; the new ones fade in, so they stand apart from what was swept away.
    const alpha = Math.round((255 * Math.min(fade, FADE_STEPS)) / FADE_STEPS).toString(16).toUpperCase().padStart(2, "0");
    const faded = color.slice(0, 7) + alpha;
    if (same === 0) return [valueAt(after, "value_new", faded)];
    return [
      { type: "text", id: "value", text: after.slice(0, same), font: "bold", color, x: x0, y: y0 },
      { type: "text", id: "value_new", text: after.slice(same), font: "bold", color: faded, x: x0 + textWidth(after.slice(0, same), "bold"), y: y0 },
    ];
  }

  // Sweeping.
  // The sweep takes the idle effect's place under the same id, so the one replaces the other in a single draw.
  const out: Element[] = [{ type: "animation", id: "effect", path: `${animation}_72x16.anim`, section: "sweep", loop: false, x: 0, y: 0, z_index: 5 }];
  // Held, the whole count stays a moment over the debris, the same pixels, while the bar opens the debris's files: a
  // digit that changes is never gone before its debris is there. Then only the digits that stay.
  const kept = holding ? before : before.slice(0, same);
  if (kept) out.push({ type: "text", id: "value", text: kept, font: "bold", color, x: x0, y: y0, z_index: 8 });
  [...before.slice(same)].forEach((ch, k) => {
    const x = x0 + textWidth(before.slice(0, same + k), "bold");
    // Sand's debris is drawn where the digit is (a section for each place it can be), so it falls on the sand that
    // lies there; any other's, drawn at DEBRIS_X, is moved to the digit.
    const placed = animation.includes("/sand_") && SAND_DEBRIS_X.includes(x);
    const section = placed ? `x${x}` : "sweep";
    out.push({ type: "animation", id: `debris${k}`, path: `${animation}_g${GLYPH_NAMES[ch] ?? ch}.anim`, section, loop: false, x: placed ? 0 : x - DEBRIS_X, y: 0, z_index: 6 });
  });
  if (fade >= FADE_STEPS) {
    out.push({ type: "text", id: "value_new", text: after.slice(same), font: "bold", color, x: x0 + textWidth(before.slice(0, same), "bold"), y: y0, z_index: 2 });
  }
  return out;
}

/**
 * The new count, acknowledged, on its way into the days-left view: it glides from the middle of the screen to its
 * place there, while the rest of the view, its label in place, comes up from black under it. `k` runs 0 to 1.
 */
function arrivingElements(day: Day, k: number): Element[] {
  const view = frontElements(day, "days", true);
  const target = view.find((el) => el.id === "value");
  if (!target || target.type !== "text") return view;
  // Where the count sits now, as settled: in the middle, and where it sits in the view.
  const from = render(column({ width: FRONT_WIDTH, height: FRONT_HEIGHT, justify: "center", align: "center" }, [{ type: "text", id: "value", text: target.text, font: "bold", color: target.color }]))[0];
  const e = 1 - (1 - k) * (1 - k);
  const at = (a: number | undefined, b: number | undefined) => Math.round((a ?? 0) + ((b ?? 0) - (a ?? 0)) * e);
  const x = at(from.x, target.x);
  const y = at(from.y, target.y);
  const veil = Math.round(255 * (1 - e)).toString(16).toUpperCase().padStart(2, "0");
  return [
    ...view.filter((el) => el.id !== "value"),
    { type: "rectangle", id: "veil", x: 0, y: 0, width: FRONT_WIDTH, height: FRONT_HEIGHT, fill: "solid", fill_colors: [`#000000${veil}`], border_width: 0, z_index: 3 },
    // The new digits, as settled, are hidden where they are, in the same draw as the count first moves, and listed
    // first: moving with it, a copy over the same pixels, the bar could show a frame with one moved and not the other,
    // and the count would shake.
    { ...target, id: "value_new", x: from.x, y: from.y, color: "#00000000", z_index: 4 },
    { ...target, x, y, z_index: 4 },
  ];
}

/**
 * Gives every element without a z_index the base layer, 1. The firmware does not keep elements without one under an
 * animation: today's marker pulse, for one, stays hidden under the bar unless the bar has a z_index of its own.
 */
/** An element as it is, but showing nothing: the same id and type, so the bar takes it in the same draw. */
function hidden(el: Element): Element {
  if (el.type === "text") return { ...el, color: "#00000000" };
  if (el.type === "rectangle") return { ...el, fill: "solid", fill_colors: ["#00000000"], border_width: 0 };
  return { ...el, opacity: 0 } as Element;
}

function layered(elements: Element[]): Element[] {
  return elements.map((el) => (el.z_index === undefined ? { ...el, z_index: 1 } : el));
}

/** Variants of fire, sand and water, picked by the day, so they differ from one day to the next. */
const VARIANTS = 3;

/**
 * Today's animation file. Wind has one per month, its leaves the month's: green in spring and summer, turning in
 * autumn, snow in winter. The others have a few variants, taken in turn day by day.
 */
function animationFor(effect: Effect, date: CalendarDate, today: number, daily: boolean): string {
  // With a different effect each day, each effect comes round every fourth day: step its variant then.
  const variant = effect === "wind" ? String(date.month).padStart(2, "0") : String((daily ? Math.floor(today / EFFECTS.length) : today) % VARIANTS);
  return `animations/${effect}_${variant}`;
}

function loadSpent(): number | null {
  try {
    const saved = Number(localStorage.getItem(SPENT_KEY));
    return Number.isFinite(saved) && saved > 0 ? saved : null;
  } catch {
    return null;
  }
}

function saveSpent(day: number): void {
  try {
    localStorage.setItem(SPENT_KEY, String(day));
  } catch (err) {
    report(err);
  }
}

/** Back: the quote of the day, centred, with its author underneath. */
function quoteElements(quote: WrappedQuote) {
  const lines: Node[] = quote.lines.map((text, i) => ({ type: "text", id: `q${i}`, text, font: quote.font, color: WHITE }));
  const elements = render(
    column({ width: BACK_WIDTH, height: BACK_HEIGHT, justify: "center", align: "center", gap: 7 }, [
      column({ align: "center", gap: 3 }, lines),
      { type: "text", id: "q_by", text: quote.by.toUpperCase(), font: "small", color: BACK_GRAY },
    ]),
    { display: "back" },
  );
  // Blank the line elements a longer quote used, so yesterday's last lines do not linger.
  for (let i = quote.lines.length; i < MAX_QUOTE_LINES; i++) {
    elements.push({ type: "text", id: `q${i}`, text: " ", font: "small", x: 0, y: 0, display: "back" });
  }
  return elements;
}

/**
 * A two-line message centred on one screen. On the front it reuses the ids of the big number and its label, so the
 * next frame replaces it in one request.
 */
function messageFrame(line1: string, line2: string, display: "front" | "back"): Node {
  const front = display === "front";
  return column({ width: front ? FRONT_WIDTH : BACK_WIDTH, height: front ? FRONT_HEIGHT : BACK_HEIGHT, justify: "center", align: "center", gap: 2 }, [
    { type: "text", id: front ? "value" : "q0", text: line1, font: "small", color: YELLOW },
    { type: "text", id: front ? "label" : "q1", text: line2, font: "small", color: WHITE },
  ]);
}

function loadView(): View {
  try {
    const saved = localStorage.getItem(VIEW_KEY);
    return (VIEWS as readonly string[]).includes(saved ?? "") ? (saved as View) : "days";
  } catch {
    return "days";
  }
}

function saveView(view: View): void {
  try {
    localStorage.setItem(VIEW_KEY, view);
  } catch (err) {
    report(err);
  }
}

/**
 * Entry point, called at the end of the file: the device runs this script from top to bottom and starts nothing by itself.
 */
function main(): void {
  let profile: Profile | null = null;
  let day: Day | null = null;
  let view = loadView();
  let stopped = false;
  let hinting = false;
  let mode: Mode = "views";
  let spent = loadSpent();

  let dayTimer: ReturnType<typeof setTimeout> | undefined;
  /** Whether the bar's clock, as last read, is not set yet (see CLOCK_FLOOR); and the day it read, set or not. */
  let clockUnset = false;
  let clockDay: number | null = null;
  /** The bar's clock as last read, and when: the seconds of today, carried on by the app's own clock. */
  let clock = { seconds: 0, at: Date.now() };
  let tickTimer: ReturnType<typeof setTimeout> | undefined;
  /** The numbers as last laid out, and what they were laid out for: see viewsNow. */
  let frame: { day: Day; view: View; spent: boolean; big: string; elements: Element[] } | null = null;
  /** The share of life lived as the tick last saw it, so it redraws only when the digits change. */
  let livedShown = "";
  /**
   * Front elements as last sent, by id. One unchanged and still on screen is not sent again: an animation would start
   * over, and the rest is work for nothing, which with the share of life lived ticking adds up.
   */
  let sent: Record<string, { el: Element; json: string }> = {};
  let saveTimer: ReturnType<typeof setTimeout> | undefined;
  let hintTimer: ReturnType<typeof setTimeout> | undefined;
  let swapTimer: ReturnType<typeof setTimeout> | undefined;
  let sweepEndTimer: ReturnType<typeof setTimeout> | undefined;

  // At most one draw request in flight: changes made meanwhile are folded into the next one.
  let drawing = false;
  /** Whether a draw failed, so the screen may not be as the app thinks (see pump), and when to try again. */
  let unsure = false;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let dirty = false;
  let dirtyBack = false;
  /** Ids on the front after the last draw, so the ones a new frame drops can be cleared. */
  let frontIds: string[] = [];
  /**
   * Ids left on screen as they are, neither sent again nor cleared: the effect, while it clears over the numbers.
   * Sending an animation again would start it over.
   */
  let lingering: string[] = [];
  /** Ids that, once on screen, are not sent again: animations that are playing, which sending would restart. */
  let stay: string[] = [];
  /** How far the new digits have faded in, 0 to FADE_STEPS. */
  let fade = 0;
  let fadeTimer: ReturnType<typeof setTimeout> | undefined;
  /** How far the new count has glided into the days-left view, 0 to 1. */
  let arrive = 0;
  let arriveTimer: ReturnType<typeof setTimeout> | undefined;
  /** Whether the whole count is held over the debris as the effect starts (SWEEP_HOLD_MS). */
  let holding = false;
  let holdTimer: ReturnType<typeof setTimeout> | undefined;
  /** The demo (see demoNext): whether it runs, the real day it starts from, how far it has got. */
  let demo = false;
  let demoBase: Day | null = null;
  let demoCycle = 0;
  let demoTimer: ReturnType<typeof setTimeout> | undefined;

  /**
   * Today is spent once it or the day after has been: a clock set back a day (a trip west across time zones) does not
   * offer it again. A day spent further ahead, under a clock set wrong, is ignored, so it can't hold the effect back.
   */
  const isSpent = () => day !== null && spent !== null && spent >= day.today && spent <= day.today + 1;

  function frontNow(): Element[] {
    if (clockUnset) return render(messageFrame("Waiting for", "the clock", "front"));
    // The hint first: the demo shows it before its first made-up day, while `day` is still null.
    if (hinting) return render(messageFrame("Set your birth date", "in app settings", "front"));
    if (!day) return render(messageFrame("Check birth date", "in app settings", "front"));
    if (mode === "arriving") return arrivingElements(day, arrive);
    if (mode !== "views") return waitingElements(day.life, day.animation, mode, fade, holding);
    return viewsNow(day);
  }

  /**
   * The numbers, laid out once for as long as they look the same: until the day, the view or the big digits change.
   * In between, the share of life lived ticks by swapping the text of the small digits that moved, in place, so a
   * tick costs a pass over the elements and no layout; the elements that did not change stay the same objects, which
   * the pump takes as unchanged without comparing them.
   */
  function viewsNow(d: Day): Element[] {
    const spent = isSpent();
    const seconds = secondsNow();
    const digits = view === "lived" ? livedDigits(d.life, seconds, d.fine) : "";
    const big = digits.slice(0, digits.length - d.fine);
    if (!frame || frame.day !== d || frame.view !== view || frame.spent !== spent || frame.big !== big) {
      frame = { day: d, view, spent, big, elements: layered(frontElements(d, view, spent, seconds)) };
      return frame.elements;
    }
    if (d.fine === 0) return frame.elements;
    const fine = digits.slice(-d.fine);
    frame.elements = frame.elements.map((el) => {
      if (el.type !== "text" || !el.id.startsWith("fine")) return el;
      const ch = fine[Number(el.id.slice(4))];
      return el.text === ch ? el : { ...el, text: ch };
    });
    return frame.elements;
  }

  /** The back changes only with the day: the quote, or the error message. With "Same as front" it is left alone. */
  function backNow(): Element[] {
    if (!profile || profile.backScreen !== "quotes" || clockUnset) return [];
    if (!day && hinting) return render(messageFrame("SET YOUR BIRTH DATE", "IN APP SETTINGS", "back"), { display: "back" });
    if (!day) return render(messageFrame("CHECK BIRTH DATE", "IT IS AFTER TODAY", "back"), { display: "back" });
    return quoteElements(day.quote);
  }

  function requestDraw(back = false): void {
    dirty = true;
    dirtyBack = dirtyBack || back;
    if (!drawing) void pump();
  }

  async function pump(): Promise<void> {
    drawing = true;
    while (dirty && !stopped) {
      const back = dirtyBack || unsure;
      dirty = false;
      dirtyBack = false;
      try {
        if (!profile) continue;
        if (unsure) {
          // A draw failed, so what is on screen may not be what was sent: start again from nothing, and send it all.
          // (With nothing on screen the bar answers this with an error, which is no matter.)
          await device.DisplayClear({ application_name: APP }).catch(() => undefined);
          sent = {};
          frontIds = [];
          unsure = false;
        }
        const front = layered(frontNow());
        const ids = new Set(front.map((el) => el.id));
        const onScreen = new Set(frontIds);
        const staying = new Set(stay);
        const lingers = new Set(lingering);
        // Unchanged: the very object sent last time, or one that reads the same.
        const send = front.filter((el) => {
          if (!onScreen.has(el.id)) return true;
          if (staying.has(el.id)) return false;
          const last = sent[el.id];
          return !last || (last.el !== el && last.json !== JSON.stringify(el));
        });
        // What is leaving is hidden in the same draw as what replaces it, and cleared after, when that changes nothing:
        // cleared first, in a request of its own, the bar would show the screen half empty in between. One the app
        // can't hide (it doesn't know what it is) is cleared first, as before.
        const gone = frontIds.filter((id) => !ids.has(id) && !lingers.has(id));
        const unknown = gone.filter((id) => !sent[id]);
        if (unknown.length > 0) {
          await device.DisplayClear({ application_name: APP, element_ids: unknown });
          frontIds = frontIds.filter((id) => !unknown.includes(id));
        }
        const hiding = gone.filter((id) => sent[id]).map((id) => hidden(sent[id].el));
        // Within a draw the bar puts the elements in one after another, and a frame can come between: the hidden
        // first, then from the top down, so nothing shows before what is meant to cover it.
        const order = [...send].sort((a, b) => (b.z_index ?? 0) - (a.z_index ?? 0));
        const elements = [...hiding, ...order, ...(back ? layered(backNow()) : [])];
        if (elements.length > 0) await device.DisplayDraw({ application_name: APP, priority: 50, elements });
        for (const el of send) sent[el.id] = { el, json: JSON.stringify(el) };
        const cleared = gone.filter((id) => !unknown.includes(id));
        if (cleared.length > 0) {
          await device.DisplayClear({ application_name: APP, element_ids: cleared });
          for (const id of cleared) delete sent[id];
          frontIds = frontIds.filter((id) => !cleared.includes(id));
        }
        frontIds = [...ids, ...lingering.filter((id) => onScreen.has(id))];
      } catch (err) {
        report(err);
        // Not drawn: most often an app of a higher priority has the screen (the bar holds the newest draw back for
        // 1.5 s, then answers 409 and drops it). Try again in a while, the whole screen, until it reaches the bar.
        unsure = true;
        if (retryTimer === undefined && !stopped) {
          retryTimer = setTimeout(() => {
            retryTimer = undefined;
            requestDraw(true);
          }, DRAW_RETRY_MS);
        }
      }
    }
    drawing = false;
  }

  /**
   * Reads the bar's clock, every CLOCK_CHECK_MS and just after midnight: on a new day (or the clock set to another)
   * recomputes the day's numbers and calendars and redraws. While the clock is not set, waits for it.
   */
  async function refreshDay(): Promise<void> {
    let delay = RETRY_MS;
    try {
      if (!profile) return;
      // Not while the effect sweeps, the new digits fade or the count glides: a request then can make them stutter.
      if (mode === "sweeping" || mode === "arriving" || fadeTimer !== undefined) {
        delay = CLOCK_WAIT_MS;
        return;
      }
      const t = await now();
      // The bar's clock reads whole seconds: taken as it is every time, the share of life lived would jump back and
      // forth by up to a second. So the app keeps its own count, unless the bar's clock has moved away from it.
      if (Math.abs(t.secondsOfDay - secondsNow()) > CLOCK_SLIP_S) clock = { seconds: t.secondsOfDay, at: Date.now() };
      const today = dayNumber(t.date.year, t.date.month, t.date.day);
      const unset = today < CLOCK_FLOOR;
      const changed = unset !== clockUnset || today !== clockDay;
      clockUnset = unset;
      clockDay = today;
      if (unset) {
        delay = CLOCK_WAIT_MS;
        if (changed) requestDraw();
        return;
      }
      delay = Math.min(CLOCK_CHECK_MS, (86_400 - t.secondsOfDay) * 1000 + AFTER_MIDNIGHT_MS);
      if (!changed) return;
      // A ritual under way keeps the day it took until it is done: the new one comes with the next check after.
      if (mode === "settled") {
        clockDay = null;
        delay = CLOCK_WAIT_MS;
        return;
      }
      // The demo's life is the made-up one, the default birth date's, whatever the birth date set.
      const life = lifeOn(demo ? DEFAULT_BIRTH : profile.birth, profile.lifespan, t.date);
      const p = profile;
      const newDay = day?.today !== today;
      const fresh: Day | null = life
        ? {
            life,
            today,
            years: p.frontStyle === "calendar" ? yearsCalendar(life) : null,
            quote: wrapQuote(QUOTES[today % QUOTES.length], QUOTE_WIDTH),
            animation: animationFor(p.effect === "daily" ? EFFECTS[today % EFFECTS.length] : p.effect, t.date, today, p.effect === "daily"),
            fine: p.livedDecimals - BIG_DECIMALS,
          }
        : null;
      if (demo) {
        demoBase = fresh;
        requestDraw(true);
        return;
      }
      day = fresh;
      // A new day brings a new effect.
      if (newDay) mode = day && !isSpent() ? "waiting" : "views";
      requestDraw(true);
    } catch (err) {
      report(err);
    } finally {
      if (!stopped) dayTimer = setTimeout(() => void refreshDay(), delay);
    }
  }

  /** The seconds of today now, short of midnight: the next day comes with refreshDay. */
  function secondsNow(): number {
    return Math.min(86_399.999, clock.seconds + (Date.now() - clock.at) / 1000);
  }

  /**
   * While it shows, the share of life lived moves on as often as its last digit does: a unit of it is
   * 10^-(decimals + 2) of a life. Redrawn when its digits change, at most every LIVED_TICK_MIN_MS, and at least on
   * every whole second.
   */
  function tick(): void {
    let every = 1000;
    if (mode === "views" && view === "lived" && !hinting && day) {
      const digits = livedDigits(day.life, secondsNow(), day.fine);
      if (digits !== livedShown) requestDraw();
      livedShown = digits;
      const unitMs = (day.life.totalDays * 86_400_000) / Math.pow(10, day.fine + BIG_DECIMALS + 2);
      every = Math.max(LIVED_TICK_MIN_MS, Math.min(1000, unitMs));
    }
    const ms = clock.seconds * 1000 + (Date.now() - clock.at);
    tickTimer = setTimeout(tick, every < 1000 ? every : 1000 - (ms % 1000) + 5);
  }

  async function start(): Promise<void> {
    profile = profileFrom(await loadValues(APP));
    hinting = profile.placeholder;
    // The demo, as the settings say; the day the app has taken stays as it is.
    demo = profile.demo === "on" || (profile.demo === "auto" && profile.placeholder);
    if (demo) spent = null;
    await refreshDay();
    if (stopped) return;
    tick();
    if (demo) demoTimer = setTimeout(() => demoNext(false), hinting ? HINT_MS : 0);
    else if (hinting) hintTimer = setTimeout(endHint, HINT_MS);
  }

  function endHint(): void {
    if (hintTimer !== undefined) clearTimeout(hintTimer);
    hintTimer = undefined;
    hinting = false;
    requestDraw();
  }

  /**
   * Takes today away: the effect sweeps the screen and carries off the digits that change; while it covers them,
   * today is counted as spent. The new digits fade in where the old ones were once the effect has cleared, or,
   * seamless, go in under it then. The new count stays a moment, then the numbers come back. Once a day; later
   * presses do nothing.
   */
  function sweep(): void {
    if (!day || isSpent()) return;
    const changing = countText(day.life.daysLeft).length - sameStart(countText(day.life.daysLeft), countText(day.life.daysLeft - 1));
    mode = "sweeping";
    fade = 0;
    // The sweep and the debris are sent once: sending them again would start them over.
    // (Not the effect: it replaces the idle animation under the same id, so as `stay` it would never be sent. Once
    // sent, it is not sent again anyway, unchanged.)
    stay = Array.from({ length: changing }, (_, k) => `debris${k}`);
    holding = true;
    requestDraw();
    holdTimer = setTimeout(() => {
      holdTimer = undefined;
      holding = false;
      requestDraw();
    }, SWEEP_HOLD_MS);
    swapTimer = setTimeout(() => {
      swapTimer = undefined;
      if (!day) return;
      spent = day.today;
      if (!demo) saveSpent(day.today);
      if (profile?.transition === "seamless") {
        fade = FADE_STEPS;
        requestDraw();
      }
    }, SWAP_MS);
    sweepEndTimer = setTimeout(() => {
      sweepEndTimer = undefined;
      mode = "settled";
      stay = [];
      requestDraw();
      const fadeIn = () => {
        fade++;
        requestDraw();
        fadeTimer = fade < FADE_STEPS ? setTimeout(fadeIn, FADE_STEP_MS) : undefined;
      };
      if (fade < FADE_STEPS) fadeTimer = setTimeout(fadeIn, FADE_STEP_MS);
    }, SWEEP_END_MS);
  }

  /**
   * The second press: the new day is acknowledged, and the new count glides into the days-left view, whichever view
   * was showing before.
   */
  function acknowledge(): void {
    if (fadeTimer !== undefined) clearTimeout(fadeTimer);
    fadeTimer = undefined;
    fade = FADE_STEPS;
    if (view !== "days") {
      view = "days";
      if (!demo) saveView(view);
    }
    mode = "arriving";
    arrive = 0;
    // The label and the bar or the calendar only come up from black under the veil: sent once, they are left as they are.
    if (day) stay = frontElements(day, "days", true).map((el) => el.id).filter((id) => id !== "value");
    const started = Date.now();
    const glide = () => {
      arrive = Math.min(1, (Date.now() - started) / ARRIVE_MS);
      if (arrive < 1) {
        arriveTimer = setTimeout(glide, ARRIVE_TICK_MS);
        requestDraw();
      } else {
        arriveTimer = undefined;
        mode = "views";
        stay = [];
        requestDraw(true);
      }
    };
    requestDraw();
    arriveTimer = setTimeout(glide, ARRIVE_TICK_MS);
  }

  /**
   * The demo, while the birth date is still the default, or always if the settings say so: day after day of a made-up
   * life (the default birth date's), each taken away by the next effect in turn, every variant round by round, as if
   * Start and then OK were pressed, then its days left and the share of it lived; while the birth date is unset, each
   * round opens with the hint. Nothing is saved. Until the birth date is set, any control ends it (leaveDemo); set to
   * always, only Back does anything.
   */
  function demoDay(i: number): Day | null {
    if (!demoBase) return null;
    // Each made-up day ends in 0, so each change takes two digits away (three on every tenth): the effects at their
    // fullest, as on one real day in ten.
    const left = Math.floor(demoBase.life.daysLeft / 10) * 10 - 10 * i;
    const step = demoBase.life.daysLeft - left;
    const life = { ...demoBase.life, daysLived: demoBase.life.daysLived + step, daysLeft: left };
    const effect = EFFECTS[i % EFFECTS.length];
    const round = Math.floor(i / EFFECTS.length);
    const today = demoBase.today + i;
    return {
      ...demoBase,
      life,
      today,
      years: demoBase.years ? yearsCalendar(life) : null,
      quote: wrapQuote(QUOTES[today % QUOTES.length], QUOTE_WIDTH),
      animation: `animations/${effect}_${effect === "wind" ? String((round % 12) + 1).padStart(2, "0") : round % VARIANTS}`,
    };
  }

  function demoNext(withHint: boolean): void {
    const next = demoDay(demoCycle);
    if (!next || !demo) return;
    if (withHint) {
      hinting = true;
      requestDraw();
      demoTimer = setTimeout(() => demoNext(false), HINT_MS);
      return;
    }
    hinting = false;
    day = next;
    mode = "waiting";
    view = "days";
    requestDraw(true);
    demoTimer = setTimeout(() => {
      sweep();
      demoTimer = setTimeout(() => {
        acknowledge();
        demoTimer = setTimeout(() => {
          view = "lived";
          requestDraw();
          demoTimer = setTimeout(() => {
            demoCycle++;
            demoNext(demoCycle % EFFECTS.length === 0 && !!profile?.placeholder);
          }, DEMO_LIVED_MS);
        }, ARRIVE_MS + DEMO_DAYS_MS);
      }, SWEEP_END_MS + FADE_STEPS * FADE_STEP_MS + DEMO_SETTLED_MS);
    }, DEMO_WAIT_MS);
  }

  /** A control touched: the demo ends, and the app counts from the birth date it has, as ever, after the hint. */
  function leaveDemo(): void {
    demo = false;
    for (const timer of [demoTimer, swapTimer, sweepEndTimer, fadeTimer, arriveTimer, holdTimer]) if (timer !== undefined) clearTimeout(timer);
    demoTimer = swapTimer = sweepEndTimer = fadeTimer = arriveTimer = holdTimer = undefined;
    holding = false;
    stay = [];
    fade = FADE_STEPS;
    day = demoBase;
    spent = loadSpent();
    view = loadView();
    mode = day && !isSpent() ? "waiting" : "views";
    hinting = true;
    if (hintTimer !== undefined) clearTimeout(hintTimer);
    hintTimer = setTimeout(endHint, HINT_MS);
    requestDraw(true);
  }

  function step(delta: number): void {
    const i = VIEWS.indexOf(view);
    view = VIEWS[(i + delta + VIEWS.length) % VIEWS.length];
    requestDraw();

    if (saveTimer !== undefined) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      saveTimer = undefined;
      saveView(view);
    }, SAVE_DELAY_MS);
  }

  function quit(): void {
    stopped = true;
    if (dayTimer !== undefined) clearTimeout(dayTimer);
    if (tickTimer !== undefined) clearTimeout(tickTimer);
    if (hintTimer !== undefined) clearTimeout(hintTimer);
    if (swapTimer !== undefined) clearTimeout(swapTimer);
    if (sweepEndTimer !== undefined) clearTimeout(sweepEndTimer);
    if (arriveTimer !== undefined) clearTimeout(arriveTimer);
    if (fadeTimer !== undefined) clearTimeout(fadeTimer);
    if (demoTimer !== undefined) clearTimeout(demoTimer);
    if (holdTimer !== undefined) clearTimeout(holdTimer);
    if (retryTimer !== undefined) clearTimeout(retryTimer);
    if (saveTimer !== undefined) {
      clearTimeout(saveTimer);
      saveView(view);
    }
    // Not detached from inside the handler itself: with nothing else left the unbind stops the app on the spot, while this handler is still running.
    setTimeout(unbind, 0);
  }

  const unbind = listen("input", (event) => {
    if (stopped) return;
    if (event.key === "back") {
      if (event.action === "short") quit();
      return;
    }
    if (demo) {
      if (profile?.demo !== "on" && (event.key === "encoder" || event.action === "short")) leaveDemo();
      return;
    }
    if (!day || clockUnset) return;
    // Any control skips the hint; the press shows the calendar instead of changing the view.
    if (hinting) {
      if (event.key === "encoder" || event.action === "short") endHint();
      return;
    }
    // While the effect sweeps or the count glides, nothing but Back; the new count waits for a press.
    if (mode === "sweeping" || mode === "arriving") return;
    if (mode === "settled") {
      if (event.action === "short") acknowledge();
      return;
    }
    if (event.key === "encoder") {
      // The wheel leaves today's effect for the numbers; it waits, with today's marker breathing.
      if (mode === "waiting") {
        mode = "views";
        requestDraw();
      } else step(event.delta);
    } else if (event.action === "short") sweep();
  });

  void start().catch(report);
}

main();
