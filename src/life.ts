/** Calendar math for one life, in whole days. Dates are calendar days, so time zones and DST do not matter. */

const DAY_MS = 86_400_000;

export interface CalendarDate {
  year: number;
  /** 1–12. */
  month: number;
  /** 1–31. */
  day: number;
}

export interface Life {
  /** Full years lived; the index of the current year in the calendar. */
  age: number;
  /** Expected lifespan in years: the number of years in the calendar. */
  lifespan: number;
  daysLived: number;
  /** Negative once the expected lifespan has passed. */
  daysLeft: number;
  /** daysLived + daysLeft. */
  totalDays: number;
}

/** Days since 1970-01-01 for a calendar date. Out-of-range days roll over, as with Date.UTC. */
export function dayNumber(year: number, month: number, day: number): number {
  return Math.floor(Date.UTC(year, month - 1, day) / DAY_MS);
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** The birthday in a given year, as a day number. A 29 February birthday falls on 28 February in other years. */
function birthdayIn(birth: CalendarDate, year: number): number {
  return dayNumber(year, birth.month, Math.min(birth.day, daysInMonth(year, birth.month)));
}

/** Life numbers on a given day, or null if the birth date is after that day. */
export function lifeOn(birth: CalendarDate, lifespan: number, today: CalendarDate): Life | null {
  const todayN = dayNumber(today.year, today.month, today.day);
  const born = birthdayIn(birth, birth.year);
  if (born > todayN) return null;

  let age = today.year - birth.year;
  if (birthdayIn(birth, today.year) > todayN) age -= 1;

  const death = birthdayIn(birth, birth.year + lifespan);

  return {
    age,
    lifespan,
    daysLived: todayN - born,
    daysLeft: death - todayN,
    totalDays: death - born,
  };
}

/** Splits an ISO 8601 local timestamp, e.g. 2026-11-15T08:26:31+00:00, into its date and the seconds since local midnight. */
export function parseLocalTimestamp(iso: string): { date: CalendarDate; secondsOfDay: number } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})/.exec(iso);
  if (!m) return null;
  return {
    date: { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) },
    secondsOfDay: Number(m[4]) * 3600 + Number(m[5]) * 60 + Number(m[6]),
  };
}

/** Integer with thousands separators: 12345 → "12,345". */
export function formatInt(n: number): string {
  const s = String(Math.abs(Math.trunc(n)));
  let out = "";
  for (let i = 0; i < s.length; i++) {
    if (i > 0 && (s.length - i) % 3 === 0) out += ",";
    out += s[i];
  }
  return n < 0 ? `-${out}` : out;
}
