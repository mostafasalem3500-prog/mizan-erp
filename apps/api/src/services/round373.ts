/**
 * 3.73.0 — new ideas across the modules, each built on figures the books already hold:
 *  • the decision simulator: what a price change, lost or won volume, dearer purchases, fixed costs and new hires do to
 *    profit, break-even and the cash tied in customers' balances — from the period's actual cost-volume-profit split;
 *  • the supplier scorecard: price against what others charged for the same items, returns, delivery on the order's date,
 *    price drift, credit terms — a score, a grade, and the savings where another supplier sold the same item cheaper;
 *  • customers due to buy: each regular customer's own rhythm (the median gap between purchase days), who is due, late or
 *    slipping away, what they usually take, and a message ready to send;
 *  • the staff cost forecast: twelve months of employer cost — pay with the raises already scheduled, the employer's
 *    social insurance at the rates in force each month (GOSI's new-scheme pension rising every July; Egypt's insurable
 *    limits every January), the end-of-service and leave provisions that build month by month — and the events behind
 *    each change.
 */
import { Db } from "../db/pool";
import { bad, notFound, num, r2, isDate, today, addDays, addMonths, monthEnd } from "../lib/core";
import { IS_EG } from "../lib/country";
import { cvp } from "./round31";
import { eosbOf, wageOf, yearsBetween, leaveAccruedDays } from "./hr";
import { gosiTable, prorateOf } from "./hrcore";
import { computeLine } from "./payroll";
import { computeLineEG, insuranceLimits } from "./egypt";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const n = (v: any) => Number(v || 0);
const iso = (d: any) => (d ? (d instanceof Date ? new Date(d.getTime() + 3 * 3600e3).toISOString() : String(d)).slice(0, 10) : null);
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const dayDiff = (a: string, b: string) => Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 86400000);
const pct1 = (v: number) => Math.round(v * 10) / 10;
const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b), m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
/** «3 أيام» / «15 يوماً» */
export const daysAr = (k: number) => (k === 1 ? "يوماً واحداً" : k === 2 ? "يومين" : k >= 3 && k <= 10 ? `${k} أيام` : `${k} يوماً`);
const fmt = (v: number) => r2(v).toLocaleString("en-US", { maximumFractionDigits: 2 });

// ═══════════════════════════════ the decision simulator ═══════════════════════════════
export const LEVERS: Record<string, { ar: string; min: number; max: number; int?: boolean }> = {
  pricePct: { ar: "تغيير أسعار البيع %", min: -50, max: 100 },
  volumePct: { ar: "تغيير حجم المبيعات (الكميات) %", min: -90, max: 200 },
  varCostPct: { ar: "تغيير تكلفة الشراء والتكاليف المتغيرة للوحدة %", min: -50, max: 100 },
  fixedPct: { ar: "تغيير التكاليف الثابتة الحالية %", min: -50, max: 100 },
  fixedMonthly: { ar: "تكلفة ثابتة جديدة في الشهر (إيجار فرع، اشتراك…) ", min: -10_000_000, max: 10_000_000 },
  hires: { ar: "موظفون جدد", min: 0, max: 500, int: true },
  hireCost: { ar: "التكلفة الشهرية للموظف الجديد", min: 0, max: 1_000_000 },
  dsoDays: { ar: "تغيير مدة تحصيل العملاء (أيام)", min: -120, max: 120, int: true },
};
export function levers(b: any = {}) {
  const out: Record<string, number> = {};
  for (const [k, L] of Object.entries(LEVERS)) {
    const raw = b[k];
    const v = raw === undefined || raw === null || raw === "" ? 0 : Number(raw);
    if (!Number.isFinite(v)) throw bad(`قيمة غير صحيحة: ${L.ar.trim()}`);
    if (v < L.min || v > L.max) throw bad(`${L.ar.trim()} بين ${L.min} و${L.max}`);
    out[k] = L.int ? Math.round(v) : r2(v);
  }
  if (out.hires > 0 && !(out.hireCost > 0)) throw bad("اكتب التكلفة الشهرية للموظف الجديد (الراتب والبدلات والتأمينات)");
  return out;
}
/** One scenario on a base: sales, variable and fixed costs scaled by the levers. */
function scenarioOf(base: { sales: number; variable: number; fixed: number; days: number }, L: Record<string, number>) {
  const months = base.days / 30.4375;
  const p = L.pricePct / 100, v = L.volumePct / 100, c = L.varCostPct / 100, f = L.fixedPct / 100;
  const sales = r2(base.sales * (1 + p) * (1 + v));
  const variable = r2(base.variable * (1 + v) * (1 + c));
  const addedFixed = r2((L.fixedMonthly + L.hires * L.hireCost) * months);
  const fixed = r2(base.fixed * (1 + f) + addedFixed);
  const contribution = r2(sales - variable), cmRatio = sales > 0 ? contribution / sales : 0;
  const profit = r2(contribution - fixed);
  const breakEven = cmRatio > 0 ? r2(fixed / cmRatio) : null;
  return { sales, variable, fixed, addedFixed, contribution, cmRatio: pct1(cmRatio * 100), profit, margin: sales > 0 ? pct1((profit / sales) * 100) : null,
    breakEven, breakEvenMonthly: breakEven === null ? null : r2((breakEven / base.days) * 30.4375), safety: breakEven === null || sales <= 0 ? null : pct1(((sales - breakEven) / sales) * 100) };
}
export async function whatIf(t: Db, C: string, q: any = {}, body: any = {}) {
  const to = isDate(q.to) ? String(q.to) : today(), from = isDate(q.from) ? String(q.from) : addDays(addMonths(to, -12), 1);
  if (from > to) throw bad("بداية الفترة بعد نهايتها");
  if (dayDiff(from, to) > 3 * 366) throw bad("الفترة ثلاث سنوات على الأكثر");
  const L = levers(body);
  const c = await cvp(t, C, { from, to });
  const base = { sales: c.sales, variable: c.variable, fixed: c.fixed, days: c.days };
  const b = scenarioOf(base, levers({})), s = scenarioOf(base, L);
  // the volume the new prices and costs need to leave the same profit as now: (profit + fixed') ÷ (S(1+p) − V(1+c)) − 1
  const unitCm = base.sales * (1 + L.pricePct / 100) - base.variable * (1 + L.varCostPct / 100);
  const volumeForSameProfit = unitCm > 0 && base.sales > 0 ? pct1((((b.profit + s.fixed) / unitCm) - 1) * 100) : null;
  // receivables move with the sales of a day × the change in the days it takes to collect
  const cashTied = r2((s.sales / base.days) * L.dsoDays);
  const grid = [-10, -5, 0, 5, 10].map((pp) => ({ pricePct: pp, cells: [-20, -10, 0, 10, 20].map((vv) => ({ volumePct: vv, profit: scenarioOf(base, { ...L, pricePct: pp, volumePct: vv }).profit })) }));
  const say: string[] = [];
  if (base.sales <= 0) say.push("لا إيرادات في الفترة — اختر فترة فيها مبيعات ليكون للمحاكاة معنى.");
  const d = r2(s.profit - b.profit);
  if (base.sales > 0) {
    say.push(`${d >= 0 ? "يرتفع" : "ينخفض"} الربح من ${fmt(b.profit)} إلى ${fmt(s.profit)} (${d >= 0 ? "+" : ""}${fmt(d)}) في فترة مماثلة لـ${c.days} يوماً.`);
    if (s.breakEven !== null && b.breakEven !== null) say.push(`نقطة التعادل ${s.breakEven > b.breakEven ? "ترتفع" : "تنخفض"} إلى ${fmt(s.breakEvenMonthly!)} في الشهر (كانت ${fmt(b.breakEvenMonthly!)}).`);
    else if (s.breakEven === null) say.push("المبيعات لا تغطي تكلفتها المتغيرة في هذا السيناريو — لا توجد نقطة تعادل.");
    if (volumeForSameProfit !== null && (L.pricePct !== 0 || L.varCostPct !== 0 || s.fixed !== b.fixed)) say.push(volumeForSameProfit < 0
      ? `بالأسعار والتكاليف الجديدة يبقى الربح كما هو حتى لو انخفضت الكميات ${Math.abs(volumeForSameProfit)}%.`
      : volumeForSameProfit > 0 ? `بالأسعار والتكاليف الجديدة تحتاج زيادة الكميات ${volumeForSameProfit}% ليبقى الربح كما هو الآن.` : "بالأسعار والتكاليف الجديدة يبقى الربح كما هو بالكميات الحالية.");
    if (L.dsoDays) say.push(L.dsoDays > 0 ? `تأخير التحصيل ${daysAr(L.dsoDays)} يحبس نحو ${fmt(cashTied)} إضافية في أرصدة العملاء.` : `تسريع التحصيل ${daysAr(Math.abs(L.dsoDays))} يحرر نحو ${fmt(Math.abs(cashTied))} من أرصدة العملاء.`);
    if (L.hires > 0) say.push(`${L.hires === 1 ? "موظف جديد" : L.hires === 2 ? "موظفان جديدان" : L.hires <= 10 ? `${L.hires} موظفين جدد` : `${L.hires} موظفاً جديداً`} يضيف ${fmt(L.hires * L.hireCost)} في الشهر إلى التكاليف الثابتة؛ لتغطيتهم تحتاج مبيعات إضافية ${b.cmRatio > 0 ? fmt((L.hires * L.hireCost) / (b.cmRatio / 100)) : "—"} في الشهر بهامش المساهمة الحالي.`);
  }
  return { from, to, days: c.days, levers: L, base: b, scenario: s, change: { profit: d, sales: r2(s.sales - b.sales), fixed: r2(s.fixed - b.fixed) }, volumeForSameProfit, cashTied, grid, say,
    defaultBehavior: c.costs.filter((x: any) => x.isDefault).length, costs: c.costs.length };
}
export async function listScenarios(t: Db, C: string) {
  const r = await t.one(`SELECT COALESCE(accounting->'whatIf','[]'::jsonb) s FROM companies WHERE id=$1`, [C]);
  return Array.isArray(r.s) ? r.s : [];
}
export async function saveScenario(t: Db, C: string, user: string, b: any) {
  const name = String(b.name || "").trim().slice(0, 80);
  if (!name) throw bad("اكتب اسماً للسيناريو");
  const L = levers(b.levers || {});
  const list = (await listScenarios(t, C)).filter((x: any) => x.name !== name);
  if (list.length >= 20) throw bad("20 سيناريو محفوظاً على الأكثر — احذف واحداً أولاً");
  const item = { id: (globalThis as any).crypto.randomUUID(), name, levers: L, savedBy: user, savedAt: new Date().toISOString() };
  list.unshift(item);
  await t.exec(`UPDATE companies SET accounting = jsonb_set(COALESCE(accounting,'{}'::jsonb), '{whatIf}', $2::jsonb) WHERE id=$1`, [C, JSON.stringify(list)]);
  return item;
}
export async function deleteScenario(t: Db, C: string, id: string) {
  const list = await listScenarios(t, C), rest = list.filter((x: any) => x.id !== id);
  if (rest.length === list.length) throw notFound("السيناريو غير موجود");
  await t.exec(`UPDATE companies SET accounting = jsonb_set(COALESCE(accounting,'{}'::jsonb), '{whatIf}', $2::jsonb) WHERE id=$1`, [C, JSON.stringify(rest)]);
  return { ok: true };
}

// ═══════════════════════════════ the supplier scorecard ═══════════════════════════════
export const SCORE_WEIGHTS = { price: 30, quality: 25, delivery: 20, stability: 15, terms: 10 };
export const SCORE_AR: Record<string, string> = { price: "السعر مقارنة بغيره", quality: "المرتجعات", delivery: "التسليم في الموعد", stability: "ثبات الأسعار", terms: "مدة الائتمان" };
const grade = (s: number | null) => (s === null ? null : s >= 85 ? "A" : s >= 70 ? "B" : s >= 50 ? "C" : "D");
/** Every purchase line of the period in the base currency and base unit. */
async function purchaseLines(t: Db, C: string, from: string, to: string) {
  return t.rows(`SELECT i.id inv, i.partner_id, i.kind, i.date, i.due_date, l.product_id, COALESCE(p.name, l.description) pname, l.qty*COALESCE(l.factor,1) q, l.net_amount*COALESCE(i.exchange_rate,1) v
      FROM invoice_lines l JOIN invoices i ON i.id=l.invoice_id LEFT JOIN products p ON p.id=l.product_id
     WHERE i.company_id=$1 AND i.direction='PURCHASE' AND i.kind IN ('INVOICE','CREDIT_NOTE') AND i.status='POSTED' AND i.partner_id IS NOT NULL AND i.date BETWEEN $2 AND $3
     ORDER BY i.date, i.created_at`, [C, from, to]);
}
export async function supplierScorecard(t: Db, C: string, q: any = {}) {
  const to = isDate(q.to) ? String(q.to) : today(), from = isDate(q.from) ? String(q.from) : addDays(addMonths(to, -12), 1);
  if (from > to) throw bad("بداية الفترة بعد نهايتها");
  const [lines, partners, delivery, openOrders] = await Promise.all([
    purchaseLines(t, C, from, to),
    t.rows(`SELECT id, name, code, phone, payment_terms FROM partners WHERE company_id=$1 AND is_supplier`, [C]),
    t.rows(`SELECT i.partner_id, i.date inv_date, o.date ord_date, o.due_date FROM invoices i JOIN invoices o ON o.id=i.converted_from AND o.kind='ORDER'
             WHERE i.company_id=$1 AND i.direction='PURCHASE' AND i.kind='INVOICE' AND i.status='POSTED' AND i.date BETWEEN $2 AND $3`, [C, from, to]),
    t.rows(`SELECT partner_id, COUNT(*)::int n FROM invoices WHERE company_id=$1 AND direction='PURCHASE' AND kind='ORDER' AND status='DRAFT' AND due_date IS NOT NULL AND due_date < $2 AND partner_id IS NOT NULL GROUP BY 1`, [C, today()]),
  ]);
  const inv = lines.filter((l: any) => l.kind === "INVOICE" && n(l.q) > 0 && l.productId);
  // the market: what all suppliers charged for an item in the period (spend ÷ quantity), and each one's last price
  const market = new Map<string, { q: number; v: number; sups: Set<string>; last: Map<string, { unit: number; date: string }> }>();
  for (const l of inv) {
    const m = market.get(l.productId) || { q: 0, v: 0, sups: new Set<string>(), last: new Map() };
    m.q += n(l.q); m.v += n(l.v); m.sups.add(l.partnerId); m.last.set(l.partnerId, { unit: n(l.v) / n(l.q), date: iso(l.date)! });
    market.set(l.productId, m);
  }
  const rows: any[] = [], savings: any[] = [];
  const bySup = new Map<string, any[]>(); for (const l of lines) { const a = bySup.get(l.partnerId) || []; a.push(l); bySup.set(l.partnerId, a); }
  for (const [pid, ls] of bySup) {
    const p = partners.find((x: any) => x.id === pid); if (!p) continue;
    const bought = ls.filter((l: any) => l.kind === "INVOICE"), returned = ls.filter((l: any) => l.kind === "CREDIT_NOTE");
    const spend = r2(bought.reduce((a: number, l: any) => a + n(l.v), 0)), back = r2(returned.reduce((a: number, l: any) => a + n(l.v), 0));
    if (spend <= 0) continue;
    const invoices = new Set(bought.map((l: any) => l.inv));
    // price against the others who sold the same item, weighted by what was spent on it here
    const items = new Map<string, { name: string; q: number; v: number; first: number; last: number; firstDate: string; lastDate: string; n: number }>();
    for (const l of bought.filter((x: any) => n(x.q) > 0 && x.productId)) {
      const u = n(l.v) / n(l.q), it = items.get(l.productId);
      if (!it) items.set(l.productId, { name: l.pname, q: n(l.q), v: n(l.v), first: u, last: u, firstDate: iso(l.date)!, lastDate: iso(l.date)!, n: 1 });
      else { it.q += n(l.q); it.v += n(l.v); it.last = u; it.lastDate = iso(l.date)!; it.n++; }
    }
    let wPrice = 0, wPriceBase = 0, wDrift = 0, wDriftBase = 0;
    const products: any[] = [];
    for (const [prod, it] of items) {
      const m = market.get(prod)!, mine = it.v / it.q;
      const others = m.sups.size >= 2 ? (m.v - it.v) / (m.q - it.q) : null; // what the others charged on average
      const vsOthers = others && others > 0 ? ((mine - others) / others) * 100 : null;
      if (vsOthers !== null) { wPrice += vsOthers * it.v; wPriceBase += it.v; }
      const drift = it.n >= 2 && it.first > 0 ? ((it.last - it.first) / it.first) * 100 : null;
      if (drift !== null) { wDrift += drift * it.v; wDriftBase += it.v; }
      // a cheaper last price elsewhere for the same item: what the period's quantity would have saved
      let cheaper: any = null;
      for (const [sid, lp] of m.last) if (sid !== pid && lp.unit < it.last * 0.98 && (!cheaper || lp.unit < cheaper.unit)) cheaper = { supplierId: sid, unit: lp.unit, date: lp.date };
      if (cheaper) {
        const save = r2((it.last - cheaper.unit) * it.q), cs = partners.find((x: any) => x.id === cheaper.supplierId);
        savings.push({ productId: prod, product: it.name, supplierId: pid, supplier: p.name, lastPrice: r2(it.last), cheaperSupplierId: cheaper.supplierId, cheaperSupplier: cs?.name || "—", cheaperPrice: r2(cheaper.unit), cheaperDate: cheaper.date, qty: r2(it.q), saving: save, pct: pct1(((it.last - cheaper.unit) / it.last) * 100) });
      }
      products.push({ productId: prod, name: it.name, qty: r2(it.q), spend: r2(it.v), avg: r2(mine), others: others === null ? null : r2(others), vsOthers: vsOthers === null ? null : pct1(vsOthers), first: r2(it.first), last: r2(it.last), drift: drift === null ? null : pct1(drift), suppliers: m.sups.size });
    }
    const priceIdx = wPriceBase > 0 ? pct1(wPrice / wPriceBase) : null, drift = wDriftBase > 0 ? pct1(wDrift / wDriftBase) : null;
    const returnsPct = pct1((back / spend) * 100);
    const del = delivery.filter((d: any) => d.partnerId === pid);
    const lead = del.length ? pct1(del.reduce((a: number, d: any) => a + dayDiff(iso(d.ordDate)!, iso(d.invDate)!), 0) / del.length) : null;
    const dated = del.filter((d: any) => d.dueDate), onTime = dated.length ? pct1((dated.filter((d: any) => iso(d.invDate)! <= iso(d.dueDate)!).length / dated.length) * 100) : null;
    const termRows = [...new Map(bought.filter((l: any) => l.dueDate).map((l: any) => [l.inv, dayDiff(iso(l.date)!, iso(l.dueDate)!)])).values()] as number[];
    const terms = termRows.length ? pct1(termRows.reduce((a, x) => a + x, 0) / termRows.length) : null;
    const parts: Record<string, number | null> = {
      price: priceIdx === null ? null : clamp(70 - 5 * priceIdx, 0, 100),        // at the others' price 70; 6% cheaper 100; 14% dearer 0
      quality: clamp(100 - 10 * returnsPct, 0, 100),                               // every 1% of purchases returned costs 10 points
      delivery: onTime,                                                            // share of orders received by their date
      stability: drift === null ? null : clamp(100 - 5 * Math.max(0, drift), 0, 100), // every 1% the price rose in the period costs 5 points
      terms: terms === null ? null : clamp((terms / 60) * 100, 0, 100),            // 60 days of credit or more is full marks
    };
    let w = 0, s = 0; for (const [k, v] of Object.entries(parts)) if (v !== null) { w += (SCORE_WEIGHTS as any)[k]; s += (SCORE_WEIGHTS as any)[k] * v; }
    const score = w > 0 ? Math.round(s / w) : null;
    rows.push({ supplierId: pid, name: p.name, code: p.code, phone: p.phone, spend, returns: back, returnsPct, invoices: invoices.size, items: items.size, priceIndex: priceIdx, drift, leadDays: lead, orders: del.length, onTimePct: onTime,
      termsDays: terms, lateOpenOrders: openOrders.find((o: any) => o.partnerId === pid)?.n || 0, parts: Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, v === null ? null : Math.round(v)])), score, grade: grade(score),
      products: q.detail === pid ? products.sort((a, b) => b.spend - a.spend) : undefined });
  }
  rows.sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || b.spend - a.spend);
  rows.forEach((r, i) => (r.rank = i + 1));
  savings.sort((a, b) => b.saving - a.saving);
  const spend = r2(rows.reduce((a, r) => a + r.spend, 0));
  return { from, to, weights: SCORE_WEIGHTS, labels: SCORE_AR, suppliers: rows, savings: savings.slice(0, 100), totals: { suppliers: rows.length, spend, savings: r2(savings.reduce((a, s) => a + s.saving, 0)), grades: ["A", "B", "C", "D"].map((g) => ({ grade: g, n: rows.filter((r) => r.grade === g).length })) },
    top3Share: spend > 0 ? pct1((rows.slice().sort((a, b) => b.spend - a.spend).slice(0, 3).reduce((a, r) => a + r.spend, 0) / spend) * 100) : null };
}
export async function supplierCard(t: Db, C: string, id: string, q: any = {}) {
  if (!UUID.test(id)) throw notFound("المورد غير موجود");
  const r = await supplierScorecard(t, C, { ...q, detail: id });
  const row = r.suppliers.find((s: any) => s.supplierId === id);
  if (!row) { const p = await t.maybe(`SELECT name FROM partners WHERE id=$1 AND company_id=$2 AND is_supplier`, [id, C]); if (!p) throw notFound("المورد غير موجود"); return { from: r.from, to: r.to, supplier: { supplierId: id, name: p.name, spend: 0 }, savings: [], late: [] }; }
  const late = await t.rows(`SELECT id, number, date, due_date, total FROM invoices WHERE company_id=$1 AND partner_id=$2 AND direction='PURCHASE' AND kind='ORDER' AND status='DRAFT' AND due_date IS NOT NULL AND due_date < $3 ORDER BY due_date`, [C, id, today()]);
  return { from: r.from, to: r.to, weights: r.weights, labels: r.labels, supplier: row, of: r.suppliers.length, savings: r.savings.filter((s: any) => s.supplierId === id), alternativeFor: r.savings.filter((s: any) => s.cheaperSupplierId === id).length,
    late: late.map((o: any) => ({ id: o.id, number: o.number, date: iso(o.date), dueDate: iso(o.dueDate), total: n(o.total), daysLate: dayDiff(iso(o.dueDate)!, today()) })) };
}

// ═══════════════════════════════ customers due to buy ═══════════════════════════════
export const DUE_AR: Record<string, string> = { SOON: "يقترب موعده", DUE: "حان موعده", LATE: "متأخر عن عادته", LOST: "انقطع غالباً" };
export async function customersDue(t: Db, C: string, q: any = {}) {
  const asOf = isDate(q.asOf) ? String(q.asOf) : today(), lookback = clamp(Math.round(num(q.lookback, 730)), 90, 1825), ahead = clamp(Math.round(num(q.ahead, 7)), 0, 60);
  const minVisits = clamp(Math.round(num(q.minVisits, 3)), 3, 50);
  const args: any[] = [C, addDays(asOf, -lookback), asOf]; let w = "";
  if (q.repId && UUID.test(String(q.repId))) { args.push(q.repId); w = ` AND COALESCE(i.sales_rep_id, p.sales_rep_id)=$${args.length}`; }
  const days = await t.rows(`SELECT i.partner_id, p.name, p.phone, p.code, i.date, SUM((i.total - i.vat_total)*COALESCE(i.exchange_rate,1)) net, COUNT(*)::int n
      FROM invoices i JOIN partners p ON p.id=i.partner_id
     WHERE i.company_id=$1 AND i.direction='SALE' AND i.kind='INVOICE' AND i.status='POSTED' AND i.date BETWEEN $2 AND $3 AND COALESCE(p.code,'')<>'WALKIN' AND p.is_active IS NOT FALSE${w}
     GROUP BY 1,2,3,4,5 ORDER BY 1, 5`, args);
  const by = new Map<string, any[]>(); for (const d of days) { const a = by.get(d.partnerId) || []; a.push(d); by.set(d.partnerId, a); }
  const out: any[] = [];
  for (const [pid, ds] of by) {
    if (ds.length < minVisits) continue;
    const dates = ds.map((d: any) => iso(d.date)!), gaps = dates.slice(1).map((d, i) => dayDiff(dates[i], d));
    const med = median(gaps); if (!(med >= 1)) continue;
    const mean = gaps.reduce((a, x) => a + x, 0) / gaps.length, sd = Math.sqrt(gaps.reduce((a, x) => a + (x - mean) ** 2, 0) / gaps.length), cv = mean > 0 ? sd / mean : 0;
    const last = dates[dates.length - 1], since = dayDiff(last, asOf), next = addDays(last, Math.round(med)), left = dayDiff(asOf, next);
    const status = since > 3 * med ? "LOST" : since > 1.5 * med ? "LATE" : left <= 0 ? "DUE" : left <= ahead ? "SOON" : null;
    if (!status) continue;
    const avg = r2(ds.reduce((a: number, d: any) => a + n(d.net), 0) / ds.length);
    out.push({ partnerId: pid, name: ds[0].name, code: ds[0].code, phone: ds[0].phone, visits: ds.length, firstDate: dates[0], lastDate: last, everyDays: Math.round(med), sinceDays: since, nextDate: next, daysLeft: left,
      overdueDays: Math.max(0, -left), avgValue: avg, total: r2(ds.reduce((a: number, d: any) => a + n(d.net), 0)), regularity: cv < 0.35 ? "HIGH" : cv < 0.7 ? "MEDIUM" : "LOW", status, statusAr: DUE_AR[status] });
  }
  // what each one usually takes: the items on most of their invoices in the last year
  if (out.length) {
    const items = await t.rows(`SELECT i.partner_id, COALESCE(p.name, l.description) name, COUNT(DISTINCT i.id)::int n FROM invoice_lines l JOIN invoices i ON i.id=l.invoice_id LEFT JOIN products p ON p.id=l.product_id
       WHERE i.company_id=$1 AND i.direction='SALE' AND i.kind='INVOICE' AND i.status='POSTED' AND i.partner_id = ANY($2::uuid[]) AND i.date BETWEEN $3 AND $4 AND l.product_id IS NOT NULL
       GROUP BY 1,2 ORDER BY 1, 3 DESC, 2`, [C, `{${out.map((o) => o.partnerId).join(",")}}`, addDays(asOf, -365), asOf]);
    const co = await t.one(`SELECT name_ar name FROM companies WHERE id=$1`, [C]);
    for (const o of out) {
      o.usual = items.filter((x: any) => x.partnerId === o.partnerId).slice(0, 3).map((x: any) => x.name);
      const what = o.usual.length ? ` (${o.usual.join("، ")})` : "";
      o.message = o.status === "LOST" || o.status === "LATE"
        ? `السلام عليكم ${o.name}، افتقدناكم! آخر طلب لكم كان ${o.lastDate}${what}. يسعدنا خدمتكم مجدداً — هل نجهّز لكم طلباً؟ — ${co.name}`
        : `السلام عليكم ${o.name}، اقترب موعد طلبكم المعتاد${what}. هل نجهّزه لكم؟ — ${co.name}`;
    }
  }
  const order: Record<string, number> = { DUE: 0, LATE: 1, SOON: 2, LOST: 3 };
  out.sort((a, b) => order[a.status] - order[b.status] || b.avgValue - a.avgValue);
  const count = (s: string) => out.filter((o) => o.status === s).length, value = (ss: string[]) => r2(out.filter((o) => ss.includes(o.status)).reduce((a, o) => a + o.avgValue, 0));
  return { asOf, lookback, ahead, minVisits, rows: out, statuses: DUE_AR, totals: { due: count("DUE"), soon: count("SOON"), late: count("LATE"), lost: count("LOST"), dueValue: value(["DUE", "SOON"]), atRisk: value(["LATE", "LOST"]) } };
}

// ═══════════════════════════════ the staff cost forecast ═══════════════════════════════
const PAY = ["basic", "housing", "transport", "otherAllow"] as const;
const periodsFrom = (start: string, k: number) => Array.from({ length: k }, (_, i) => addMonths(start + "-01", i).slice(0, 7));
export async function staffForecast(t: Db, C: string, q: any = {}) {
  const start = /^\d{4}-\d{2}$/.test(String(q.from || "")) ? String(q.from) : today().slice(0, 7);
  const months = clamp(Math.round(num(q.months, 12)), 3, 24);
  const raisePct = num(q.raisePct, 0), raiseFrom = /^\d{4}-\d{2}$/.test(String(q.raiseFrom || "")) ? String(q.raiseFrom) : start;
  if (raisePct < 0 || raisePct > 50) throw bad("الزيادة العامة بين 0 و50%");
  const hires = clamp(Math.round(num(q.hires, 0)), 0, 200), hireBasic = r2(num(q.hireBasic, 0)), hireAllow = r2(num(q.hireAllowances, 0));
  const hireFrom = /^\d{4}-\d{2}$/.test(String(q.hireFrom || "")) ? String(q.hireFrom) : start, hireLocal = q.hireLocal === undefined ? true : !!q.hireLocal && q.hireLocal !== "0" && q.hireLocal !== "false";
  if (hires > 0 && !(hireBasic > 0)) throw bad("اكتب الراتب الأساسي للموظف الجديد");
  const P = periodsFrom(start, months), lastEnd = monthEnd(P[P.length - 1] + "-01"), firstDay = P[0] + "-01";
  const emps = await t.rows(`SELECT * FROM employees WHERE company_id=$1 AND (is_active OR termination_date >= $2) AND (termination_date IS NULL OR termination_date >= $2) ORDER BY code`, [C, firstDay]);
  const changes = await t.rows(`SELECT employee_id, effective_date, old_pay, new_pay FROM hr_salary_changes WHERE company_id=$1 AND status='PENDING' ORDER BY effective_date`, [C]);
  const local = IS_EG ? "EGYPTIAN" : "SAUDI", foreign = IS_EG ? "FOREIGN" : "NON_SAUDI";
  const people: any[] = emps.map((e: any) => ({ ...e, hireDate: iso(e.hireDate), terminationDate: iso(e.terminationDate), _new: false }));
  for (let i = 1; i <= hires; i++) people.push({ id: `hire-${i}`, code: `NEW-${i}`, name: `تعيين جديد ${i}`, nationality: hireLocal ? local : foreign, basic: hireBasic, housing: hireAllow, transport: 0, otherAllow: 0, gosi: true, hireDate: hireFrom + "-01", gosiRegDate: hireFrom + "-01", terminationDate: null, _new: true });
  const tables = new Map<string, any>();
  if (!IS_EG) for (const p of P) tables.set(p, await gosiTable(t, C, p + "-01"));
  /** an employee's pay in force at a date: today's, then each scheduled change from its effective date, then the general raise */
  const payAt = (e: any, date: string) => {
    const pay: any = Object.fromEntries(PAY.map((k) => [k, n(e[k])]));
    for (const c of changes.filter((c: any) => c.employeeId === e.id && iso(c.effectiveDate)! <= date)) for (const k of PAY) pay[k] = n(c.newPay?.[k]);
    if (raisePct > 0 && date.slice(0, 7) >= raiseFrom) for (const k of PAY) pay[k] = r2(pay[k] * (1 + raisePct / 100));
    return pay;
  };
  const provision = (e: any, date: string) => {
    const hire = e.hireDate; if (!hire || hire > date) return { eosb: 0, leave: 0 };
    const pay = payAt(e, date), x = { ...e, ...pay }, wage = wageOf(x);
    return { eosb: eosbOf(x, wage, yearsBetween(hire, date), date), leave: leaveAccruedDays(x, date), wage };
  };
  const rows = P.map((p) => ({ period: p, headcount: 0, pay: 0, insurance: 0, eosb: 0, leave: 0, total: 0 }));
  const perEmp: any[] = [];
  const events: any[] = [];
  for (const e of people) {
    const mine: any = { employeeId: e._new ? null : e.id, code: e.code, name: e.name, isNew: e._new, nationality: e.nationality, months: [] as any[], pay: 0, insurance: 0, eosb: 0, leave: 0, total: 0 };
    let prevEnd = addDays(firstDay, -1), prev = provision(e, prevEnd), prevRate: number | null = null;
    for (let i = 0; i < P.length; i++) {
      const p = P[i], end = monthEnd(p + "-01");
      if (e.terminationDate && e.terminationDate < p + "-01") break;
      const pr = prorateOf(e, p); if (!(pr.factor > 0)) { prevEnd = end; prev = provision(e, end); continue; }
      const pay = payAt(e, end), x: any = { ...e, ...pay }, f = pr.factor;
      const ep = f === 1 ? x : { ...x, basic: r2(pay.basic * f), housing: r2(pay.housing * f), transport: r2(pay.transport * f), otherAllow: r2(pay.otherAllow * f), _prorate: f };
      const line: any = IS_EG ? computeLineEG(ep, {}, [], p) : computeLine(ep, {}, [], tables.get(p));
      const fixed = r2(PAY.reduce((a, k) => a + n(ep[k]), 0));
      // the provisions are raised to what is owed at the month's end: the month's charge is the difference (a raise lifts all past service)
      const now = provision(e, e.terminationDate && e.terminationDate < end ? e.terminationDate : end);
      const eosb = r2(Math.max(0, now.eosb - prev.eosb)), leave = r2(Math.max(0, (n(now.leave) - n(prev.leave)) * ((now.wage || 0) / 30)));
      const total = r2(fixed + line.gosiEr + eosb + leave);
      mine.months.push({ period: p, pay: fixed, insurance: r2(line.gosiEr), eosb, leave, total });
      const R = rows[i]; R.headcount++; R.pay = r2(R.pay + fixed); R.insurance = r2(R.insurance + line.gosiEr); R.eosb = r2(R.eosb + eosb); R.leave = r2(R.leave + leave); R.total = r2(R.total + total);
      // what moved the employer's insurance rate (GOSI's yearly step for the new scheme)
      const rate = !IS_EG && e.gosi ? Math.round(tables.get(p).rate(e).employer * 100000) / 1000 : null;
      if (prevRate !== null && rate !== null && rate !== prevRate) events.push({ period: p, kind: "GOSI", employee: e.name, text: `حصة المنشأة في التأمينات لـ${e.name} من ${prevRate}% إلى ${rate}%` });
      prevRate = rate; prev = now; prevEnd = end;
    }
    if (!mine.months.length) continue;
    for (const k of ["pay", "insurance", "eosb", "leave", "total"] as const) mine[k] = r2(mine.months.reduce((a: number, m: any) => a + m[k], 0));
    mine.first = mine.months[0].total; mine.last = mine.months[mine.months.length - 1].total;
    perEmp.push(mine);
    // the dated events behind the changes
    for (const c of changes.filter((c: any) => c.employeeId === e.id)) {
      const d = iso(c.effectiveDate)!; if (d.slice(0, 7) < P[0] || d > lastEnd) continue;
      const o = PAY.reduce((a, k) => a + n(c.oldPay?.[k]), 0), nw = PAY.reduce((a, k) => a + n(c.newPay?.[k]), 0);
      events.push({ period: d.slice(0, 7), date: d, kind: "RAISE", employee: e.name, text: `تعديل راتب ${e.name} يسري ${d}: ${fmt(o)} ← ${fmt(nw)}` });
    }
    if (!IS_EG && e.hireDate && !e._new) {
      const y5 = addMonths(e.hireDate, 60);
      if (y5 >= firstDay && y5 <= lastEnd) events.push({ period: y5.slice(0, 7), date: y5, kind: "EOSB_TIER", employee: e.name, text: `${e.name} يكمل خمس سنوات خدمة ${y5}: تصبح مكافأة نهاية الخدمة شهراً كاملاً عن كل سنة بعدها` });
    }
    const ce = iso(e.contractEnd); if (ce && ce >= firstDay && ce <= lastEnd && !e.terminationDate) events.push({ period: ce.slice(0, 7), date: ce, kind: "CONTRACT_END", employee: e.name, text: `ينتهي عقد ${e.name} ${ce} — التوقع يفترض تجديده` });
    const pe = iso(e.probationEnd); if (pe && pe >= firstDay && pe <= lastEnd) events.push({ period: pe.slice(0, 7), date: pe, kind: "PROBATION", employee: e.name, text: `تنتهي فترة تجربة ${e.name} ${pe}` });
    if (e.terminationDate && e.terminationDate >= firstDay && e.terminationDate <= lastEnd) events.push({ period: e.terminationDate.slice(0, 7), date: e.terminationDate, kind: "LEAVES", employee: e.name, text: `ينتهي عمل ${e.name} ${e.terminationDate}` });
  }
  if (IS_EG) for (let i = 1; i < P.length; i++) {
    const a = insuranceLimits(P[i - 1]), b = insuranceLimits(P[i]);
    if (a.maxWage !== b.maxWage || a.minWage !== b.minWage) events.push({ period: P[i], kind: "LIMITS", text: `حدود الأجر التأميني تتغير في يناير ${P[i].slice(0, 4)}: الأدنى ${fmt(a.minWage)} ← ${fmt(b.minWage)}، الأقصى ${fmt(a.maxWage)} ← ${fmt(b.maxWage)}` });
  }
  if (raisePct > 0) events.push({ period: raiseFrom, kind: "SCENARIO", text: `زيادة عامة ${raisePct}% على الرواتب من ${raiseFrom} (افتراض)` });
  if (hires > 0) events.push({ period: hireFrom, kind: "SCENARIO", text: `${hires} تعيين جديد من ${hireFrom} براتب أساسي ${fmt(hireBasic)}${hireAllow ? ` وبدلات ${fmt(hireAllow)}` : ""} (افتراض)` });
  // GOSI rate steps are one line per month, not one per employee
  const gosiSteps = new Map<string, number>(); for (const ev of events.filter((x) => x.kind === "GOSI")) gosiSteps.set(ev.period, (gosiSteps.get(ev.period) || 0) + 1);
  const evs = events.filter((x) => x.kind !== "GOSI");
  for (const [p, k] of gosiSteps) evs.push({ period: p, kind: "GOSI", text: `ترتفع نسبة اشتراك المعاشات في نظام التأمينات الجديد من ${p} لـ${k} موظف — حصة المنشأة تزيد` });
  evs.sort((a, b) => (a.period + (a.date || "")).localeCompare(b.period + (b.date || "")));
  const total = r2(rows.reduce((a, r) => a + r.total, 0));
  // the last twelve months actually paid (gross + employer insurance from the posted runs), to compare
  const lastYear = await t.maybe(`SELECT COUNT(*)::int n, COALESCE(SUM(total_gross + total_gosi_er),0) v FROM payroll_runs WHERE company_id=$1 AND status IN ('POSTED','PAID') AND period >= $2 AND period < $3`, [C, addMonths(firstDay, -12).slice(0, 7), P[0]]);
  // compared month for month: the average of the posted runs against the average forecast month (pay + employer insurance)
  const fcAvg = r2(rows.reduce((a, r) => a + r.pay + r.insurance, 0) / rows.length);
  return { from: P[0], to: P[P.length - 1], months: rows, employees: perEmp.sort((a, b) => b.total - a.total), events: evs,
    totals: { total, pay: r2(rows.reduce((a, r) => a + r.pay, 0)), insurance: r2(rows.reduce((a, r) => a + r.insurance, 0)), eosb: r2(rows.reduce((a, r) => a + r.eosb, 0)), leave: r2(rows.reduce((a, r) => a + r.leave, 0)),
      firstMonth: rows[0].total, lastMonth: rows[rows.length - 1].total, monthlyGrowthPct: rows[0].total > 0 ? pct1(((rows[rows.length - 1].total - rows[0].total) / rows[0].total) * 100) : null },
    assumptions: { raisePct, raiseFrom, hires, hireBasic, hireAllowances: hireAllow, hireLocal, country: IS_EG ? "EG" : "SA" },
    lastYear: lastYear && lastYear.n > 0 ? { runs: lastYear.n, paid: r2(lastYear.v), monthlyPaid: r2(n(lastYear.v) / lastYear.n), monthlyForecast: fcAvg, changePct: n(lastYear.v) > 0 ? pct1(((fcAvg - n(lastYear.v) / lastYear.n) / (n(lastYear.v) / lastYear.n)) * 100) : null } : null };
}
