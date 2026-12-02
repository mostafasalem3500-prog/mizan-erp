/**
 * 3.73.0 — keeping the association's donors: who gave this year and last, who came new or came back, who stopped
 * ("gave last year, not this year"), who gives more or less than before, and the year's change in donations split
 * exactly into what each group brought or took away (the gain/loss analysis fundraisers use). Each lapsed donor comes
 * with a thank-you message ready to send, and donors who give often without a recurring pledge are suggested for one.
 *
 * A donor is the partner on the receipt, or the payer's name when there is none. Gifts under a generic name with no
 * partner ("فاعل خير", "متبرع"…) are anonymous: counted in the totals, left out of donor counts and lists.
 */
import { Db } from "../db/pool";
import { bad, num, r2, isDate, today, addDays } from "../lib/core";

const n = (v: any) => Number(v || 0);
const iso = (d: any) => (d ? (d instanceof Date ? new Date(d.getTime() + 3 * 3600e3).toISOString() : String(d)).slice(0, 10) : null);
const pct1 = (v: number) => Math.round(v * 10) / 10;
export const ANON = /^\s*(فاعل\s*خير|فاعلة\s*خير|متبرع|متبرعة|مجهول|محسن|محسنة|anonymous)\s*$/i;
export const SEG_AR: Record<string, string> = { NEW: "جديد", RETAINED: "مستمر", RECAPTURED: "عاد بعد انقطاع", LAPSED: "انقطع هذا العام", DORMANT: "منقطع منذ أكثر من عام" };
export const TREND_AR: Record<string, string> = { UP: "زاد عطاؤه", DOWN: "قلّ عطاؤه", SAME: "ثابت" };

export async function donorRetention(t: Db, C: string, q: any = {}) {
  const asOf = isDate(q.asOf) ? String(q.asOf) : today();
  const years = Math.min(5, Math.max(2, Math.round(num(q.years, 5))));
  // the current year is the last 365 days; the previous is the 365 before it; older reaches back `years` years
  const curFrom = addDays(asOf, -364), prevTo = addDays(curFrom, -1), prevFrom = addDays(prevTo, -364), oldFrom = addDays(asOf, -365 * years + 1);
  const rows = await t.rows(`SELECT r.partner_id, COALESCE(p.name, r.payer_name) name, COALESCE(p.phone, r.payer_phone) phone, r.date, r.amount, r.source
      FROM charity_receipts r LEFT JOIN partners p ON p.id=r.partner_id
     WHERE r.company_id=$1 AND r.status='POSTED' AND r.date BETWEEN $2 AND $3 ORDER BY r.date`, [C, oldFrom, asOf]);
  const pledgers = new Set((await t.rows(`SELECT DISTINCT sponsor_id FROM charity_sponsorships WHERE company_id=$1 AND status='ACTIVE' AND (end_date IS NULL OR end_date >= $2)`, [C, asOf])).map((r: any) => r.sponsorId));
  const assoc = await t.maybe(`SELECT association_name FROM charity_settings WHERE company_id=$1`, [C]);
  const D = new Map<string, any>();
  let anonCur = 0, anonPrev = 0;
  for (const r of rows) {
    const d = iso(r.date)!, amt = n(r.amount), where = d >= curFrom ? "cur" : d >= prevFrom ? "prev" : "old";
    if (!r.partnerId && ANON.test(String(r.name || ""))) { if (where === "cur") anonCur += amt; else if (where === "prev") anonPrev += amt; continue; }
    const key = r.partnerId || `name:${String(r.name || "").trim()}`;
    const x = D.get(key) || { key, partnerId: r.partnerId || null, name: r.name, phone: r.phone || null, cur: 0, curN: 0, prev: 0, prevN: 0, old: 0, first: d, last: d, lifetime: 0, gifts: 0 };
    x[where] += amt; if (where === "cur") x.curN++; if (where === "prev") x.prevN++;
    x.last = d; x.lifetime += amt; x.gifts++; if (!x.phone && r.phone) x.phone = r.phone;
    D.set(key, x);
  }
  const donors = [...D.values()].map((x) => {
    const seg = x.cur > 0 ? (x.prev > 0 ? "RETAINED" : x.old > 0 ? "RECAPTURED" : "NEW") : x.prev > 0 ? "LAPSED" : "DORMANT";
    const trend = seg === "RETAINED" ? (x.cur >= x.prev * 1.1 ? "UP" : x.cur <= x.prev * 0.9 ? "DOWN" : "SAME") : null;
    return { ...x, cur: r2(x.cur), prev: r2(x.prev), old: r2(x.old), lifetime: r2(x.lifetime), segment: seg, segmentAr: SEG_AR[seg], trend, trendAr: trend ? TREND_AR[trend] : null, pledge: x.partnerId ? pledgers.has(x.partnerId) : false };
  });
  const of = (s: string) => donors.filter((d) => d.segment === s);
  const sumOf = (xs: any[], k: string) => r2(xs.reduce((a, d) => a + d[k], 0));
  const retained = of("RETAINED"), news = of("NEW"), back = of("RECAPTURED"), lapsed = of("LAPSED"), dormant = of("DORMANT");
  const curDonors = retained.length + news.length + back.length, prevDonors = retained.length + lapsed.length;
  const curTotal = r2(sumOf([...retained, ...news, ...back], "cur") + anonCur), prevTotal = r2(sumOf([...retained, ...lapsed], "prev") + anonPrev);
  // the year's change split exactly: what new and returning donors brought, what the continuing gave more or less, what stopped
  const up = retained.filter((d) => d.cur > d.prev), down = retained.filter((d) => d.cur < d.prev);
  const bridge = {
    previous: prevTotal,
    fromNew: sumOf(news, "cur"), fromRecaptured: sumOf(back, "cur"),
    upgrades: r2(up.reduce((a, d) => a + (d.cur - d.prev), 0)), downgrades: r2(-down.reduce((a, d) => a + (d.prev - d.cur), 0)),
    lost: r2(-sumOf(lapsed, "prev")), anonymous: r2(anonCur - anonPrev), current: curTotal,
  };
  const msg = (d: any) => d.segment === "LAPSED" || d.segment === "DORMANT"
    ? `السلام عليكم ${d.name}، نشكر لكم عطاءكم السابق لـ${assoc?.associationName || "الجمعية"}، وقد كان له أثر في خدمة المستفيدين. يسعدنا أن نطلعكم على ما أنجزناه هذا العام، ونتشرف باستمرار دعمكم.`
    : `السلام عليكم ${d.name}، نشكر لكم دعمكم المتكرر لـ${assoc?.associationName || "الجمعية"}. لتيسير العطاء يمكنكم الاشتراك في تبرع شهري ثابت يُحصَّل في موعده — هل تودّون ذلك؟`;
  const pick = (xs: any[], k: string) => xs.sort((a, b) => b[k] - a[k]).map((d) => ({ partnerId: d.partnerId, name: d.name, phone: d.phone, segment: d.segment, segmentAr: d.segmentAr, cur: d.cur, prev: d.prev, old: d.old, lifetime: d.lifetime, gifts: d.gifts, curN: d.curN, first: d.first, last: d.last, trend: d.trend, trendAr: d.trendAr, pledge: d.pledge, message: msg(d) }));
  // giving three times or more this year with no recurring pledge: a candidate for one
  const pledgeCandidates = pick(donors.filter((d) => d.partnerId && d.curN >= 3 && !d.pledge), "cur");
  return {
    asOf, windows: { current: { from: curFrom, to: asOf }, previous: { from: prevFrom, to: prevTo }, since: oldFrom },
    totals: { curDonors, prevDonors, retained: retained.length, new: news.length, recaptured: back.length, lapsed: lapsed.length, dormant: dormant.length,
      retentionPct: prevDonors ? pct1((retained.length / prevDonors) * 100) : null,
      curTotal, prevTotal, changePct: prevTotal > 0 ? pct1(((curTotal - prevTotal) / prevTotal) * 100) : null, avgGift: curDonors ? r2(sumOf([...retained, ...news, ...back], "cur") / curDonors) : 0,
      anonymous: { current: r2(anonCur), previous: r2(anonPrev) }, upgraded: up.length, downgraded: down.length },
    bridge, segments: SEG_AR,
    lapsed: pick(lapsed, "prev"), dormant: pick(dormant, "lifetime").slice(0, 200), retained: pick(retained, "cur"), new: pick(news, "cur"), recaptured: pick(back, "cur"), pledgeCandidates,
  };
}
/** Validates a donor-retention query (years and date) before running. */
export function checkQuery(q: any) {
  if (q.asOf === undefined || q.asOf === "") return;
  const ok = isDate(q.asOf) && !Number.isNaN(Date.parse(q.asOf + "T00:00:00Z")) && new Date(q.asOf + "T00:00:00Z").toISOString().slice(0, 10) === q.asOf;
  if (!ok) throw bad("التاريخ غير صحيح");
}
