/** All calendar logic is in Indian Standard Time (Asia/Kolkata, UTC+05:30, no DST). */
export const TZ = "Asia/Kolkata";

const dateFmt = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" });
const timeFmt = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hour12: false });

/** YYYY-MM-DD for the given instant in IST. */
export function istDate(d: Date = new Date()): string {
  return dateFmt.format(d);
}
export const todayIST = () => istDate(new Date());

/** HH:MM (24h) for the given instant in IST. */
export function istTime(d: Date = new Date()): string {
  return timeFmt.format(d).replace(/^24/, "00");
}

/** 0-23 hour of an instant in IST. */
export function istHour(d: Date): number {
  return Number(istTime(d).slice(0, 2));
}

/**
 * Restaurants trade past midnight: a bill at 01:30 belongs to the previous business day.
 * Business date = IST calendar date of (instant − cutoffHour hours).
 */
export function businessDate(d: Date = new Date(), cutoffHour = 4): string {
  return istDate(new Date(d.getTime() - cutoffHour * 3_600_000));
}

/** IST instant for a calendar date + HH:MM. */
export function istInstant(dateStr: string, hhmm: string): Date {
  return new Date(`${dateStr}T${hhmm}:00+05:30`);
}

/** [start, end) instants of a business date (cut-off to cut-off, IST). */
export function businessDayRange(dateStr: string, cutoffHour = 4): [Date, Date] {
  const start = new Date(istInstant(dateStr, "00:00").getTime() + cutoffHour * 3_600_000);
  return [start, new Date(start.getTime() + 86_400_000)];
}

export function addDays(dateStr: string, n: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

export function daysBetween(a: string, b: string): number {
  const pa = Date.UTC(+a.slice(0, 4), +a.slice(5, 7) - 1, +a.slice(8, 10));
  const pb = Date.UTC(+b.slice(0, 4), +b.slice(5, 7) - 1, +b.slice(8, 10));
  return Math.round((pb - pa) / 86_400_000);
}

/** 0 = Sunday … 6 = Saturday, for a YYYY-MM-DD calendar date. */
export function weekday(dateStr: string): number {
  return new Date(dateStr + "T00:00:00Z").getUTCDay();
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export function fmtDate(dateStr: string | null | undefined): string {
  if (!dateStr) return "—";
  const [y, m, d] = dateStr.split("-");
  return `${Number(d)} ${MONTHS[Number(m) - 1]} ${y}`;
}

export function fmtDateTime(d: Date | null | undefined): string {
  if (!d) return "—";
  return `${fmtDate(istDate(d))}, ${istTime(d)}`;
}

/** Indian financial year label, e.g. 2026-11-29 → "2026-27", 2027-02-01 → "2026-27". */
export function financialYear(dateStr: string): string {
  const y = Number(dateStr.slice(0, 4));
  const m = Number(dateStr.slice(5, 7));
  const start = m >= 4 ? y : y - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, "0")}`;
}

/** Short FY for bill numbers: "2026-27" → "26-27". */
export const shortFY = (dateStr: string) => financialYear(dateStr).slice(2);

/** Whole minutes between two instants (never negative), or null. */
export function minutesBetween(a: Date | null | undefined, b: Date | null | undefined): number | null {
  if (!a || !b) return null;
  return Math.max(0, Math.round((b.getTime() - a.getTime()) / 60000));
}

export const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** "HH:MM" → minutes after midnight. */
export const hhmmToMin = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));

/** Current epoch ms (server renders are per-request, so this is intentional). */
export function nowMs(): number {
  return Date.now();
}
