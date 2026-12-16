/** Time helpers — everything "today" is in Asia/Riyadh (UTC+3, no DST). */

export const TZ = "Asia/Riyadh";

/** YYYY-MM-DD in Riyadh. */
export function riyadhDate(d: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

/** 0=Sun … 6=Sat, in Riyadh. */
export function riyadhWeekday(d: Date = new Date()): number {
  const name = new Intl.DateTimeFormat("en-US", { timeZone: TZ, weekday: "short" }).format(d);
  return ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(name);
}

/** Saudi weekend: Friday & Saturday (configurable via settings.weekend_days). */
export function isWeekend(d: Date = new Date(), weekendDays: readonly number[] = [5, 6]): boolean {
  return weekendDays.includes(riyadhWeekday(d));
}

/** The business's date: DD/MM/YY (e.g. 16/12/26). Takes "2026-12-16", a timestamp text or a Date (Riyadh day). */
export function showDate(v: string | Date | null | undefined): string {
  if (v === null || v === undefined || v === "") return "—";
  const day = typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : riyadhDate(typeof v === "string" ? new Date(v) : v);
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  return m ? `${m[3]}/${m[2]}/${m[1].slice(2)}` : String(v);
}

/** Date and time: DD/MM/YY and the time (e.g. 16/12/26 3:05 PM), in Riyadh. */
export function formatDateTime(d: Date, locale: "ar" | "en" = "en"): string {
  const time = new Intl.DateTimeFormat(locale === "ar" ? "ar-SA-u-ca-gregory-nu-latn" : "en-GB", { timeZone: TZ, hour: "numeric", minute: "2-digit", hour12: true }).format(d);
  return `${showDate(d)} ${time}`;
}

/** Hijri (Umm al-Qura) date, e.g. "٢٢ جمادى الأولى ١٤٤٨ هـ". */
export function formatHijri(d: Date, locale: "ar" | "en" = "en"): string {
  return new Intl.DateTimeFormat(locale === "ar" ? "ar-SA-u-ca-islamic-umalqura-nu-latn" : "en-u-ca-islamic-umalqura", {
    timeZone: TZ,
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(d);
}
