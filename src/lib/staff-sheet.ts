/** Staff sheet (Excel/CSV): one row per person → pay and work-time settings. Pure helpers (browser + server). */

export type StaffField = "username" | "name" | "salary" | "hours" | "commission" | "regularity" | "food" | "start" | "end" | "rest_day" | "leave" | "bank";
export type StaffRow = Partial<Record<StaffField, string>>;

const GUESS: [StaffField, RegExp][] = [
  ["username", /user\s*name|login|اسم المستخدم|المستخدم/i],
  ["salary", /salary|راتب|الراتب|الأساسي/i],
  ["hours", /hours|ساعات/i],
  ["commission", /commission|عمولة|العمولة/i],
  ["regularity", /regular|انتظام/i],
  ["food", /food|meal|بدل|اكل|أكل|وجبة/i],
  ["start", /start|بداية|الحضور/i],
  ["end", /end|نهاية|الانصراف/i],
  ["rest_day", /rest|day off|weekly|الراحة|الإجازة الأسبوعية|الاجازة الاسبوعية|يوم الإجازة/i],
  ["leave", /leave|annual|رصيد|سنوية|السنوية/i],
  ["bank", /bank|iban|account|بنك|حساب|ايبان|آيبان/i],
  ["name", /name|employee|الاسم|اسم|الموظف/i],
];

/** Guess which column is which from the header row. Unknown columns are left out. */
export function guessStaffColumns(header: string[]): (StaffField | "")[] {
  const used = new Set<StaffField>();
  return header.map((h) => {
    const x = String(h ?? "").trim();
    for (const [f, rx] of GUESS) if (!used.has(f) && rx.test(x)) { used.add(f); return f; }
    return "";
  });
}

export function mapStaffSheet(rows: string[][], cols: (StaffField | "")[]): StaffRow[] {
  return rows.map((r) => {
    const o: StaffRow = {};
    cols.forEach((f, i) => { if (f) { const v = String(r[i] ?? "").trim(); if (v) o[f] = v; } });
    return o;
  }).filter((o) => o.username || o.name).slice(0, 1000);
}

const DAYS: [RegExp, number][] = [
  [/^(0|sun|sunday|الأحد|الاحد)$/i, 0], [/^(1|mon|monday|الإثنين|الاثنين)$/i, 1], [/^(2|tue|tuesday|الثلاثاء)$/i, 2],
  [/^(3|wed|wednesday|الأربعاء|الاربعاء)$/i, 3], [/^(4|thu|thursday|الخميس)$/i, 4], [/^(5|fri|friday|الجمعة)$/i, 5], [/^(6|sat|saturday|السبت)$/i, 6],
];
const digits = (s: string) => s.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/[,،٬\s]/g, "").replace("٫", ".");

/** Clean one sheet value. Returns undefined when the cell is empty, null when it is not valid. */
export function cleanStaffValue(f: StaffField, raw: string | undefined): string | number | null | undefined {
  if (raw === undefined || raw.trim() === "") return undefined;
  const v = raw.trim();
  switch (f) {
    case "salary": case "regularity": case "food": { const n = digits(v); return /^\d{1,9}(\.\d{1,2})?$/.test(n) ? n : null; }
    case "hours": { const n = digits(v); return /^\d{1,2}(\.\d{1,2})?$/.test(n) && Number(n) > 0 ? n : null; }
    case "leave": { const n = digits(v); return /^\d{1,3}(\.5)?$/.test(n) ? n : null; }
    case "commission": {
      const n = digits(v);
      const rate = /^\d+(\.\d+)?\/\d+$/.test(n) ? Number(n.split("/")[0]) / Number(n.split("/")[1]) : n.endsWith("%") ? Number(n.slice(0, -1)) / 100 : Number(n);
      return Number.isFinite(rate) && rate >= 0 && rate < 1 ? Math.round(rate * 1_000_000) / 1_000_000 : null;
    }
    case "start": case "end": {
      const m = /^(\d{1,2})[:.](\d{2})(?!\d)/.exec(digits(v));
      if (m && Number(m[1]) < 24 && Number(m[2]) < 60) return `${m[1].padStart(2, "0")}:${m[2]}`;
      // Excel time as a fraction of a day
      const fr = Number(digits(v));
      if (Number.isFinite(fr) && fr > 0 && fr < 1) { const mins = Math.round(fr * 1440); return `${String(Math.floor(mins / 60)).padStart(2, "0")}:${String(mins % 60).padStart(2, "0")}`; }
      return null;
    }
    case "rest_day": { for (const [rx, d] of DAYS) if (rx.test(v)) return d; return null; }
    case "bank": return v.slice(0, 60);
    default: return v;
  }
}

export const STAFF_DB: Partial<Record<StaffField, string>> = {
  salary: "monthly_salary", hours: "daily_hours", commission: "commission_rate", regularity: "regularity_bonus", food: "food_allowance",
  start: "start_time", end: "end_time", rest_day: "rest_day", leave: "annual_leave_days", bank: "bank_account",
};
