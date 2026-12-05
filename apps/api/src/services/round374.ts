/**
 * 3.74.0 — more new ideas, each from figures the books already hold:
 *  • the customer credit scorecard: how each credit customer actually pays — days from invoice to payment, the share
 *    paid by the due date, days late, what is overdue now — a score, a grade, and a credit limit suggested from the
 *    customer's own monthly volume (applied to many customers at once);
 *  • the year-end forecast: where revenue, cost of sales, expenses and profit land by the year's end — the months that
 *    are closed as they are, the rest from last year's same months scaled by this year's growth (or the recent run-rate
 *    when there is no last year), against last year and the approved budget;
 *  • basket analysis: which items are bought together on the same invoice, how much more often than chance (lift), and
 *    the pairs worth a bundle offer.
 */
import { Db } from "../db/pool";
import { bad, notFound, num, r2, isDate, today, addDays, addMonths, monthEnd } from "../lib/core";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const n = (v: any) => Number(v || 0);
const iso = (d: any) => (d ? (d instanceof Date ? new Date(d.getTime() + 3 * 3600e3).toISOString() : String(d)).slice(0, 10) : null);
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const dayDiff = (a: string, b: string) => Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 86400000);
const pct1 = (v: number) => Math.round(v * 10) / 10;
const realDate = (s: any) => isDate(s) && !Number.isNaN(Date.parse(s + "T00:00:00Z")) && new Date(s + "T00:00:00Z").toISOString().slice(0, 10) === s;

// ═══════════════════════════════ the customer credit scorecard ═══════════════════════════════
export const CREDIT_WEIGHTS = { onTime: 40, lateness: 30, overdue: 20, history: 10 };
export const CREDIT_AR: Record<string, string> = { onTime: "السداد في الموعد", lateness: "أيام التأخير", overdue: "المتأخر الآن", history: "تاريخ التعامل" };
/** months of the customer's average credit sales the suggested limit covers, by grade */
export const LIMIT_MONTHS: Record<string, number> = { A: 2, B: 1.5, C: 1, D: 0.5 };
const grade = (s: number | null) => (s === null ? null : s >= 85 ? "A" : s >= 70 ? "B" : s >= 50 ? "C" : "D");
const round500 = (v: number) => Math.round(v / 500) * 500;
export async function creditScorecard(t: Db, C: string, q: any = {}) {
  const asOf = realDate(q.asOf) ? String(q.asOf) : today();
  const from = addDays(asOf, -364);
  // credit invoices: posted sales not paid at the counter (tenders), to a named customer
  const invs = await t.rows(`SELECT i.id, i.partner_id, i.date, COALESCE(i.due_date, i.date) due, i.total, i.amount_paid
      FROM invoices i JOIN partners p ON p.id=i.partner_id
     WHERE i.company_id=$1 AND i.direction='SALE' AND i.kind='INVOICE' AND i.status='POSTED' AND COALESCE(p.code,'')<>'WALKIN'
       AND (i.tenders IS NULL OR jsonb_array_length(i.tenders)=0) AND (i.date >= $2 OR i.total - i.amount_paid > 0.005) AND i.date <= $3`, [C, from, asOf]);
  const byId = new Map(invs.map((i: any) => [i.id, i]));
  // what settled them: receipts and set-offs, each allocation with its date (in the base currency)
  const allocs = await t.rows(`SELECT p.date, a->>'invoiceId' inv, COALESCE((a->>'paidSar')::numeric, (a->>'amount')::numeric) amt
        FROM payments p, jsonb_array_elements(COALESCE(p.allocations,'[]'::jsonb)) a WHERE p.company_id=$1 AND p.direction='IN' AND p.status='POSTED' AND p.date <= $2
      UNION ALL
      SELECT s.date, a->>'invoiceId', (a->>'amount')::numeric FROM partner_setoffs s, jsonb_array_elements(s.allocations) a WHERE s.company_id=$1 AND s.status='POSTED' AND a->>'side'='AR' AND s.date <= $2`, [C, asOf]);
  const partners = await t.rows(`SELECT id, name, code, phone, credit_limit, payment_terms FROM partners WHERE company_id=$1 AND is_customer AND COALESCE(code,'')<>'WALKIN'`, [C]);
  const acc = new Map<string, any>();
  const get = (pid: string) => { let a = acc.get(pid); if (!a) { a = { paid: 0, onTime: 0, days: 0, late: 0, invoices: new Set<string>(), volume: 0, open: 0, overdue: 0, maxOverdue: 0, months: new Set<string>() }; acc.set(pid, a); } return a; };
  for (const a of allocs) {
    const i: any = byId.get(a.inv); if (!i) continue;
    const pd = iso(a.date)!, id = iso(i.date)!, due = iso(i.due)!; if (id < from) continue; // behaviour of the last twelve months' invoices
    const x = get(i.partnerId), amt = n(a.amt);
    x.paid += amt; if (pd <= due) x.onTime += amt; x.days += amt * Math.max(0, dayDiff(id, pd)); x.late += amt * Math.max(0, dayDiff(due, pd)); x.invoices.add(i.id);
  }
  for (const i of invs) {
    const x = get(i.partnerId), d = iso(i.date)!, due = iso(i.due)!, open = r2(n(i.total) - n(i.amountPaid));
    if (d >= from) { x.volume += n(i.total); x.months.add(d.slice(0, 7)); }
    if (open > 0.005) { x.open += open; if (due < asOf) { x.overdue += open; x.maxOverdue = Math.max(x.maxOverdue, dayDiff(due, asOf)); } }
  }
  const rows: any[] = [];
  for (const p of partners) {
    const x = acc.get(p.id); if (!x || (x.volume <= 0 && x.open <= 0)) continue;
    const W = x.paid, onTimePct = W > 0 ? pct1((x.onTime / W) * 100) : null, avgDays = W > 0 ? pct1(x.days / W) : null, avgLate = W > 0 ? pct1(x.late / W) : null;
    const parts: Record<string, number | null> = {
      onTime: onTimePct,                                                         // share of what was paid by its due date
      lateness: avgLate === null ? null : clamp(100 - (avgLate / 30) * 100, 0, 100), // every day late on average costs 3⅓ points; a month late is 0
      overdue: x.volume > 0 ? clamp(100 - (x.overdue / x.volume) * 200, 0, 100) : x.overdue > 0 ? 0 : 100, // overdue now as a share of the year's credit sales; half of them overdue is 0
      history: Math.min(100, x.invoices.size * 10),                               // ten invoices paid in the year is a full record
    };
    let w = 0, s = 0; for (const [k, v] of Object.entries(parts)) if (v !== null) { w += (CREDIT_WEIGHTS as any)[k]; s += (CREDIT_WEIGHTS as any)[k] * v; }
    const score = w > 0 ? Math.round(s / w) : null, g = grade(score);
    const monthly = r2(x.volume / 12);
    const suggested = g && monthly > 0 ? Math.max(500, round500(monthly * LIMIT_MONTHS[g])) : null, current = n(p.creditLimit);
    // no limit today: only a weak payer (C or D) is worth one; a good payer without a limit is left as he is
    const action = suggested === null ? null : current <= 0 ? (g === "C" || g === "D" ? "SET" : "NONE") : suggested > current * 1.1 ? "RAISE" : suggested < current * 0.9 ? "LOWER" : "KEEP";
    rows.push({ partnerId: p.id, name: p.name, code: p.code, phone: p.phone, terms: n(p.paymentTerms), volume: r2(x.volume), monthly, paid: r2(W), paidInvoices: x.invoices.size,
      onTimePct, avgDaysToPay: avgDays, avgDaysLate: avgLate, open: r2(x.open), overdue: r2(x.overdue), maxOverdueDays: x.maxOverdue,
      parts: Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, v === null ? null : Math.round(v)])), score, grade: g, creditLimit: current, suggestedLimit: suggested, action });
  }
  rows.sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || b.volume - a.volume);
  const count = (g: string) => rows.filter((r) => r.grade === g).length;
  return { asOf, from, weights: CREDIT_WEIGHTS, labels: CREDIT_AR, limitMonths: LIMIT_MONTHS, rows,
    totals: { customers: rows.length, open: r2(rows.reduce((a, r) => a + r.open, 0)), overdue: r2(rows.reduce((a, r) => a + r.overdue, 0)), grades: ["A", "B", "C", "D"].map((g) => ({ grade: g, n: count(g) })),
      raise: rows.filter((r) => r.action === "RAISE").length, lower: rows.filter((r) => r.action === "LOWER").length, set: rows.filter((r) => r.action === "SET").length,
      avgDaysToPay: (() => { const w = rows.reduce((a, r) => a + r.paid, 0); return w > 0 ? pct1(rows.reduce((a, r) => a + (r.avgDaysToPay || 0) * r.paid, 0) / w) : null; })() } };
}
export async function applyCreditLimits(t: Db, C: string, items: any[]) {
  if (!Array.isArray(items) || !items.length) throw bad("اختر العملاء أولاً");
  if (items.length > 500) throw bad("500 عميل على الأكثر في المرة");
  const done: any[] = [];
  for (const it of items) {
    if (!UUID.test(String(it.partnerId))) throw bad("عميل غير صحيح");
    const lim = r2(num(it.limit));
    if (!(lim >= 0) || lim > 1e12) throw bad("حد الائتمان غير صحيح");
    const p = await t.maybe(`UPDATE partners SET credit_limit=$3 WHERE id=$1 AND company_id=$2 AND is_customer RETURNING id, name, credit_limit`, [it.partnerId, C, lim]);
    if (!p) throw notFound("العميل غير موجود");
    done.push({ partnerId: p.id, name: p.name, limit: n(p.creditLimit) });
  }
  return { updated: done.length, items: done };
}

// ═══════════════════════════════ the year-end forecast ═══════════════════════════════
const METRICS = ["revenue", "cogs", "opex"] as const;
type M = (typeof METRICS)[number];
async function monthly(t: Db, C: string, year: number) {
  const rows = await t.rows(`SELECT EXTRACT(MONTH FROM e.date)::int m,
        COALESCE(SUM(l.credit-l.debit) FILTER (WHERE a.type='REVENUE'),0) revenue,
        COALESCE(SUM(l.debit-l.credit) FILTER (WHERE a.type='EXPENSE' AND a.subtype='COGS'),0) cogs,
        COALESCE(SUM(l.debit-l.credit) FILTER (WHERE a.type='EXPENSE' AND COALESCE(a.subtype,'')<>'COGS'),0) opex
      FROM journal_lines l JOIN journal_entries e ON e.id=l.entry_id JOIN accounts a ON a.id=l.account_id
     WHERE l.company_id=$1 AND e.status='POSTED' AND e.type<>'CLOSING' AND a.type IN ('REVENUE','EXPENSE') AND e.date BETWEEN $2 AND $3 GROUP BY 1`, [C, `${year}-01-01`, `${year}-12-31`]);
  const out: Record<M, number[]> = { revenue: Array(12).fill(0), cogs: Array(12).fill(0), opex: Array(12).fill(0) };
  for (const r of rows) for (const k of METRICS) out[k][r.m - 1] = r2(r[k]);
  return out;
}
async function budgetOf(t: Db, C: string, year: number) {
  const b = await t.maybe(`SELECT id, name FROM budgets WHERE company_id=$1 AND year=$2 AND status='APPROVED' ORDER BY created_at DESC LIMIT 1`, [C, year]);
  if (!b) return null;
  const lines = await t.rows(`SELECT a.type, a.subtype, bl.months FROM budget_lines bl JOIN accounts a ON a.id=bl.account_id WHERE bl.budget_id=$1`, [b.id]);
  const out: Record<M, number[]> = { revenue: Array(12).fill(0), cogs: Array(12).fill(0), opex: Array(12).fill(0) };
  for (const l of lines) { const k: M = l.type === "REVENUE" ? "revenue" : l.subtype === "COGS" ? "cogs" : "opex"; (Array.isArray(l.months) ? l.months : []).slice(0, 12).forEach((v: any, i: number) => (out[k][i] = r2(out[k][i] + n(v)))); }
  return { id: b.id, name: b.name, months: out };
}
export async function yearEndForecast(t: Db, C: string, q: any = {}) {
  const td = realDate(q.asOf) ? String(q.asOf) : today(), Y = Number(q.year) || Number(td.slice(0, 4));
  if (!(Y >= 2000 && Y <= 2100)) throw bad("السنة غير صحيحة");
  const curY = Number(td.slice(0, 4));
  // months closed: all of a past year, none of a future one, before the current month this year
  const closed = Y < curY ? 12 : Y > curY ? 0 : Number(td.slice(5, 7)) - 1;
  const [A, L, bud] = await Promise.all([monthly(t, C, Y), monthly(t, C, Y - 1), budgetOf(t, C, Y)]);
  const sum = (xs: number[], k = 12) => r2(xs.slice(0, k).reduce((a, x) => a + x, 0));
  const method: Record<string, any> = {};
  const F: Record<M, number[]> = { revenue: [], cogs: [], opex: [] };
  for (const k of METRICS) {
    const ytd = sum(A[k], closed), lytd = sum(L[k], closed), hasLast = sum(L[k]) !== 0;
    const recent = A[k].slice(Math.max(0, closed - 3), closed), runRate = recent.length ? r2(recent.reduce((a, x) => a + x, 0) / recent.length) : 0;
    // last year's months scaled by this year's growth so far — the season kept; with no closed month yet, last year as it was
    const growth = hasLast && (closed === 0 || lytd !== 0) ? (closed === 0 ? 1 : ytd / lytd) : null;
    method[k] = growth !== null ? { kind: "SEASONAL", growthPct: pct1((growth - 1) * 100), basis: lytd, ytd } : { kind: "RUN_RATE", runRate, months: recent.length };
    F[k] = A[k].map((v, i) => (i < closed ? v : growth !== null ? r2(L[k][i] * growth) : runRate));
  }
  const months = Array.from({ length: 12 }, (_, i) => {
    const r = F.revenue[i], c = F.cogs[i], o = F.opex[i];
    return { month: i + 1, period: `${Y}-${String(i + 1).padStart(2, "0")}`, actual: i < closed, revenue: r, cogs: c, opex: o, profit: r2(r - c - o),
      toDate: i === closed && Y === curY ? { revenue: A.revenue[i], cogs: A.cogs[i], opex: A.opex[i], profit: r2(A.revenue[i] - A.cogs[i] - A.opex[i]) } : null,
      lastYear: { revenue: L.revenue[i], cogs: L.cogs[i], opex: L.opex[i], profit: r2(L.revenue[i] - L.cogs[i] - L.opex[i]) },
      budget: bud ? { revenue: bud.months.revenue[i], cogs: bud.months.cogs[i], opex: bud.months.opex[i], profit: r2(bud.months.revenue[i] - bud.months.cogs[i] - bud.months.opex[i]) } : null };
  });
  const tot = (src: Record<M, number[]>, k = 12) => { const r = sum(src.revenue, k), c = sum(src.cogs, k), o = sum(src.opex, k); return { revenue: r, cogs: c, opex: o, profit: r2(r - c - o), margin: r !== 0 ? pct1(((r - c - o) / r) * 100) : null }; };
  const landing = tot(F), actual = tot(A, closed), last = tot(L), budget = bud ? tot(bud.months) : null;
  const say: string[] = [];
  if (closed === 0 && !Object.values(method).some((m: any) => m.kind === "SEASONAL")) say.push("لا شهر مكتمل في السنة ولا أرقام للسنة السابقة — التوقع يحتاج شهراً مكتملاً على الأقل.");
  else {
    say.push(`النتيجة المتوقعة للسنة ${Y}: إيرادات ${fmt(landing.revenue)} وصافي ${landing.profit >= 0 ? "ربح" : "خسارة"} ${fmt(Math.abs(landing.profit))}${landing.margin !== null ? ` (هامش ${landing.margin}%)` : ""}.`);
    if (last.revenue !== 0) say.push(`مقابل السنة السابقة: الإيرادات ${landing.revenue >= last.revenue ? "+" : ""}${pct1(((landing.revenue - last.revenue) / Math.abs(last.revenue)) * 100)}%، والربح ${landing.profit >= last.profit ? "يرتفع" : "ينخفض"} ${fmt(Math.abs(landing.profit - last.profit))}.`);
    if (budget) say.push(`مقابل الموازنة المعتمدة: الإيرادات ${landing.revenue >= budget.revenue ? "تتجاوزها" : "دونها"} بـ${fmt(Math.abs(landing.revenue - budget.revenue))}، والربح ${landing.profit >= budget.profit ? "يتجاوزها" : "دونها"} بـ${fmt(Math.abs(landing.profit - budget.profit))}.`);
    const m = method.revenue; if (m.kind === "SEASONAL" && closed > 0) say.push(`الأشهر الباقية = أشهر السنة السابقة نفسها × نمو هذه السنة حتى الآن (${m.growthPct > 0 ? "+" : ""}${m.growthPct}% في الإيرادات).`);
    else if (m.kind === "RUN_RATE") say.push(`لا أرقام للسنة السابقة: الأشهر الباقية بمتوسط آخر ${m.months} أشهر مكتملة.`);
  }
  return { year: Y, asOf: td, closedMonths: closed, months, method, totals: { actual, remaining: { revenue: r2(landing.revenue - actual.revenue), cogs: r2(landing.cogs - actual.cogs), opex: r2(landing.opex - actual.opex), profit: r2(landing.profit - actual.profit) }, landing, lastYear: last, budget },
    budget: bud ? { id: bud.id, name: bud.name } : null, say };
}
const fmt = (v: number) => r2(v).toLocaleString("en-US", { maximumFractionDigits: 2 });

// ═══════════════════════════════ basket analysis ═══════════════════════════════
export async function basketAnalysis(t: Db, C: string, q: any = {}) {
  const to = realDate(q.to) ? String(q.to) : today(), from = realDate(q.from) ? String(q.from) : addDays(to, -89);
  if (from > to) throw bad("بداية الفترة بعد نهايتها");
  if (dayDiff(from, to) > 731) throw bad("الفترة سنتان على الأكثر");
  const minCount = clamp(Math.round(num(q.minCount, 3)), 2, 1000);
  const focus = q.productId && UUID.test(String(q.productId)) ? String(q.productId) : null;
  const base = `SELECT DISTINCT l.invoice_id, l.product_id FROM invoice_lines l JOIN invoices i ON i.id=l.invoice_id JOIN products p ON p.id=l.product_id
      WHERE i.company_id=$1 AND i.direction='SALE' AND i.kind='INVOICE' AND i.status='POSTED' AND i.date BETWEEN $2 AND $3 AND l.qty > 0`;
  const [N, counts, pairs] = await Promise.all([
    t.one(`SELECT COUNT(DISTINCT invoice_id)::int n FROM (${base}) b`, [C, from, to]),
    t.rows(`SELECT b.product_id, p.name, p.sku, COUNT(*)::int n FROM (${base}) b JOIN products p ON p.id=b.product_id GROUP BY 1,2,3`, [C, from, to]),
    t.rows(`WITH b AS (${base}) SELECT x.product_id a, y.product_id b, COUNT(*)::int n FROM b x JOIN b y ON y.invoice_id=x.invoice_id AND x.product_id < y.product_id
             ${focus ? "WHERE x.product_id=$5 OR y.product_id=$5" : ""} GROUP BY 1,2 HAVING COUNT(*) >= $4 ORDER BY 3 DESC LIMIT 500`, focus ? [C, from, to, minCount, focus] : [C, from, to, minCount]),
  ]);
  const total = N.n, cnt = new Map(counts.map((c: any) => [c.productId, c]));
  const out = pairs.map((p: any) => {
    const A: any = cnt.get(p.a), Bp: any = cnt.get(p.b), na = A.n, nb = Bp.n, k = p.n;
    const confAB = k / na, confBA = k / nb, lift = total > 0 ? (k * total) / (na * nb) : 0;
    return { a: { id: p.a, name: A.name, sku: A.sku, invoices: na }, b: { id: p.b, name: Bp.name, sku: Bp.sku, invoices: nb }, together: k,
      supportPct: pct1((k / total) * 100), confAB: pct1(confAB * 100), confBA: pct1(confBA * 100), lift: Math.round(lift * 100) / 100 };
  }).sort((x: any, y: any) => y.lift - x.lift || y.together - x.together);
  // bundle candidates: bought together at least half again as often as chance would have it
  const bundles = out.filter((p: any) => p.lift >= 1.5).slice(0, 8).map((p: any) => {
    const [lead, other, conf] = p.confAB >= p.confBA ? [p.a, p.b, p.confAB] : [p.b, p.a, p.confBA];
    return { ...p, text: `${conf}% ممن اشتروا «${lead.name}» اشتروا معه «${other.name}» — ${p.lift} ضعف المتوقع. جرّب عرضاً يجمعهما أو اعرض الثاني عند بيع الأول.` };
  });
  return { from, to, invoices: total, minCount, focus, products: counts.length, pairs: out, bundles,
    top: counts.sort((a: any, b: any) => b.n - a.n).slice(0, 10).map((c: any) => ({ id: c.productId, name: c.name, sku: c.sku, invoices: c.n, sharePct: total ? pct1((c.n / total) * 100) : 0 })) };
}
export { monthEnd, addMonths };
