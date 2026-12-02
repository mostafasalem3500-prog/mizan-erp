/**
 * 3.74.0 — the association's giving by the Hijri calendar: Ramadan and Dhul-Hijjah move eleven days a year on the
 * Gregorian calendar, so comparing them by Gregorian month mixes seasons. Each receipt is placed in its Umm al-Qura
 * Hijri year and month; the seasons are compared year on year, and the current Hijri month so far is compared with the
 * same days of the same month last year.
 */
import { Db } from "../db/pool";
import { bad, r2, isDate, today, addDays } from "../lib/core";
import { SOURCE_AR as SRC_AR } from "./charity";

const n = (v: any) => Number(v || 0);
const iso = (d: any) => (d ? (d instanceof Date ? new Date(d.getTime() + 3 * 3600e3).toISOString() : String(d)).slice(0, 10) : null);
const pct1 = (v: number) => Math.round(v * 10) / 10;
const HF = new Intl.DateTimeFormat("en-u-ca-islamic-umalqura-nu-latn", { year: "numeric", month: "numeric", day: "numeric", timeZone: "UTC" });
/** a Gregorian date → its Umm al-Qura Hijri year, month and day */
export function hijri(date: string) {
  const p = HF.formatToParts(new Date(date + "T00:00:00Z")); const g = (t: string) => Number(p.find((x) => x.type === t)?.value);
  return { y: g("year"), m: g("month"), d: g("day") };
}
export const H_MONTHS = ["محرم", "صفر", "ربيع الأول", "ربيع الآخر", "جمادى الأولى", "جمادى الآخرة", "رجب", "شعبان", "رمضان", "شوال", "ذو القعدة", "ذو الحجة"];
export const SEASONS: Record<string, { ar: string; months: number[] }> = { RAMADAN: { ar: "رمضان", months: [9] }, HAJJ: { ar: "ذو الحجة (الأضاحي)", months: [12] }, REST: { ar: "بقية الأشهر", months: [1, 2, 3, 4, 5, 6, 7, 8, 10, 11] } };

export async function hijriSeasons(t: Db, C: string, q: any = {}) {
  const td = q.asOf === undefined || q.asOf === "" ? today() : String(q.asOf);
  if (!isDate(td) || Number.isNaN(Date.parse(td + "T00:00:00Z")) || new Date(td + "T00:00:00Z").toISOString().slice(0, 10) !== td) throw bad("التاريخ غير صحيح");
  const H = hijri(td), years = [H.y - 2, H.y - 1, H.y];
  // three Hijri years reach back about 3 × 354 days; a little more so the first day of the oldest year is in
  const rows = await t.rows(`SELECT r.date, r.amount, r.source, COALESCE(r.partner_id::text, r.payer_name) donor FROM charity_receipts r WHERE r.company_id=$1 AND r.status='POSTED' AND r.date BETWEEN $2 AND $3`, [C, addDays(td, -1100), td]);
  const cell = () => ({ total: 0, gifts: 0, donors: new Set<string>(), sources: {} as Record<string, number> });
  const grid = new Map<string, any>(); // `${y}-${m}`
  const toDate = { cur: cell(), last: cell() };
  for (const r of rows) {
    const h = hijri(iso(r.date)!); if (!years.includes(h.y)) continue;
    const k = `${h.y}-${h.m}`; const c = grid.get(k) || cell(); grid.set(k, c);
    const amt = n(r.amount); c.total += amt; c.gifts++; c.donors.add(r.donor); c.sources[r.source] = (c.sources[r.source] || 0) + amt;
    // this Hijri month so far against the same days of the same month last year
    if (h.m === H.m && h.d <= H.d && (h.y === H.y || h.y === H.y - 1)) { const z = h.y === H.y ? toDate.cur : toDate.last; z.total += amt; z.gifts++; z.donors.add(r.donor); }
  }
  const shape = (c: any) => ({ total: r2(c.total), gifts: c.gifts, donors: c.donors.size, avg: c.gifts ? r2(c.total / c.gifts) : 0 });
  const matrix = H_MONTHS.map((name, i) => ({ month: i + 1, name, years: years.map((y) => ({ year: y, ...shape(grid.get(`${y}-${i + 1}`) || cell()), partial: y === H.y && i + 1 === H.m, future: y === H.y && i + 1 > H.m })) }));
  const seasons = Object.entries(SEASONS).map(([key, s]) => {
    const per = years.map((y) => {
      const cs = s.months.map((m) => grid.get(`${y}-${m}`)).filter(Boolean);
      const donors = new Set<string>(); const src: Record<string, number> = {};
      for (const c of cs) { c.donors.forEach((d: string) => donors.add(d)); for (const [k, v] of Object.entries(c.sources)) src[k] = (src[k] || 0) + (v as number); }
      const total = r2(cs.reduce((a: number, c: any) => a + c.total, 0)), gifts = cs.reduce((a: number, c: any) => a + c.gifts, 0);
      const done = y < H.y || s.months.every((m) => m < H.m), started = y < H.y || s.months.some((m) => m <= H.m);
      return { year: y, total, gifts, donors: donors.size, avg: gifts ? r2(total / gifts) : 0, status: done ? "DONE" : started ? "RUNNING" : "AHEAD",
        sources: Object.entries(src).sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ source: k, name: SRC_AR[k] || k, amount: r2(v) })) };
    });
    const [, prev, cur] = per;
    // a season still running or ahead is compared on what has been done, not as a fall
    const vs = cur.status === "DONE" && prev.total > 0 ? pct1(((cur.total - prev.total) / prev.total) * 100) : null;
    const lastDone = cur.status === "DONE" ? cur : prev, before = cur.status === "DONE" ? prev : per[0];
    return { key, name: s.ar, months: s.months, years: per, changePct: vs, lastCompletePct: before.total > 0 ? pct1(((lastDone.total - before.total) / before.total) * 100) : null, lastComplete: lastDone.year };
  });
  const all = r2(rows.filter((r: any) => years.includes(hijri(iso(r.date)!).y)).reduce((a: number, r: any) => a + n(r.amount), 0));
  const share = (key: string, y: number) => { const s = seasons.find((x) => x.key === key)!.years.find((x) => x.year === y)!; const yt = seasons.reduce((a, x) => a + x.years.find((z) => z.year === y)!.total, 0); return yt > 0 ? pct1((s.total / yt) * 100) : null; };
  const cur = shape(toDate.cur), last = shape(toDate.last);
  return { asOf: td, hijri: { ...H, monthName: H_MONTHS[H.m - 1] }, years, matrix, seasons, total: all,
    ramadanShare: years.map((y) => ({ year: y, pct: share("RAMADAN", y) })),
    monthToDate: { month: H.m, name: H_MONTHS[H.m - 1], day: H.d, current: cur, lastYear: last, changePct: last.total > 0 ? pct1(((cur.total - last.total) / last.total) * 100) : null } };
}
