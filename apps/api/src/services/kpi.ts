/**
 * 3.67.0 — KPI scorecard and customer analytics.
 *
 *  • Scorecard: the indicators a manager follows, in one place — each with its value for the period, the period before,
 *    its target, how far it is from it, and twelve months of history. The financial ones come from the same analysis
 *    as «التحليل المالي» (so they agree with the statements); the operating ones are counted from posted documents.
 *    A target is the establishment's own number: money and counts are entered per month and scaled to the period on
 *    screen; percentages, days and ratios are compared as they are.
 *  • Customers: recency / frequency / monetary scores (1–5 each, by rank among the establishment's own customers),
 *    the segments they fall into, and how many of each month's first-time customers bought again in the months after.
 */
import { Db } from "../db/pool";
import { bad, isDate, today, addDays, addMonths, r2 } from "../lib/core";
import { financialAnalysis } from "./round25";

type Unit = "money" | "%" | "days" | "x" | "count" | "months";
type Def = { key: string; group: string; name: string; unit: Unit; better: "up" | "down"; hint: string; scaled?: boolean };
/** Every indicator of the scorecard. `scaled`: the target is a monthly figure, stretched to the length of the period. */
export const KPI_DEFS: Def[] = [
  { key: "revenue", group: "الربحية", name: "صافي المبيعات", unit: "money", better: "up", hint: "الإيرادات بعد المرتجعات والخصومات، من الأستاذ", scaled: true },
  { key: "grossMargin", group: "الربحية", name: "هامش مجمل الربح", unit: "%", better: "up", hint: "(المبيعات − تكلفة المبيعات) ÷ المبيعات" },
  { key: "netProfit", group: "الربحية", name: "صافي الربح", unit: "money", better: "up", hint: "الإيرادات − كل المصروفات في الفترة", scaled: true },
  { key: "netMargin", group: "الربحية", name: "هامش صافي الربح", unit: "%", better: "up", hint: "صافي الربح ÷ المبيعات" },
  { key: "opexRatio", group: "الربحية", name: "المصروفات التشغيلية إلى المبيعات", unit: "%", better: "down", hint: "المصروفات التشغيلية ÷ المبيعات" },
  { key: "cash", group: "السيولة", name: "النقدية والبنوك", unit: "money", better: "up", hint: "رصيد الصناديق والبنوك آخر الفترة" },
  { key: "current", group: "السيولة", name: "نسبة التداول", unit: "x", better: "up", hint: "الأصول المتداولة ÷ الالتزامات المتداولة" },
  { key: "cover", group: "السيولة", name: "النقدية تغطي مصروفات", unit: "months", better: "up", hint: "النقدية ÷ متوسط المصروفات النقدية الشهرية" },
  { key: "dso", group: "التحصيل والسداد", name: "متوسط فترة التحصيل", unit: "days", better: "down", hint: "ذمم العملاء ÷ المبيعات الآجلة اليومية" },
  { key: "dpo", group: "التحصيل والسداد", name: "متوسط فترة السداد للموردين", unit: "days", better: "up", hint: "ذمم الموردين ÷ المشتريات اليومية" },
  { key: "overdueAr", group: "التحصيل والسداد", name: "المتأخر من ذمم العملاء", unit: "%", better: "down", hint: "ما تجاوز استحقاقه ÷ إجمالي المفتوح على العملاء في نهاية الفترة" },
  { key: "dio", group: "المخزون", name: "متوسط بقاء المخزون", unit: "days", better: "down", hint: "متوسط المخزون ÷ تكلفة المبيعات اليومية" },
  { key: "ccc", group: "المخزون", name: "دورة التحويل النقدي", unit: "days", better: "down", hint: "أيام المخزون + أيام التحصيل − أيام السداد" },
  { key: "invoices", group: "المبيعات والعملاء", name: "عدد فواتير المبيعات", unit: "count", better: "up", hint: "الفواتير المرحّلة في الفترة", scaled: true },
  { key: "avgInvoice", group: "المبيعات والعملاء", name: "متوسط قيمة الفاتورة", unit: "money", better: "up", hint: "صافي الفواتير قبل الضريبة ÷ عددها" },
  { key: "customers", group: "المبيعات والعملاء", name: "العملاء المشترون", unit: "count", better: "up", hint: "عملاء مسجلون صدرت لهم فاتورة في الفترة (دون العميل النقدي)", scaled: true },
  { key: "newCustomers", group: "المبيعات والعملاء", name: "عملاء جدد", unit: "count", better: "up", hint: "أول فاتورة لهم كانت في الفترة", scaled: true },
  { key: "repeatRate", group: "المبيعات والعملاء", name: "نسبة العملاء المتكررين", unit: "%", better: "up", hint: "من اشترى في الفترة وسبق له الشراء قبلها ÷ العملاء المشترين" },
  { key: "returnRate", group: "المبيعات والعملاء", name: "نسبة المرتجعات", unit: "%", better: "down", hint: "صافي الإشعارات الدائنة ÷ صافي الفواتير" },
  { key: "payrollRatio", group: "الموارد البشرية", name: "الرواتب إلى المبيعات", unit: "%", better: "down", hint: "إجمالي مسيرات الرواتب المرحّلة في الفترة ÷ المبيعات" },
  { key: "revenuePerEmployee", group: "الموارد البشرية", name: "المبيعات لكل موظف (شهرياً)", unit: "money", better: "up", hint: "المبيعات ÷ عدد الموظفين النشطين ÷ أشهر الفترة" },
];
const DEF = new Map(KPI_DEFS.map((d) => [d.key, d]));
const pct = (a: number, b: number) => (b ? r2((a / b) * 100) : null);
const days = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5) + 1;

/** Sales documents of registered customers in a range, in the base currency and before VAT. */
const SALES = `SELECT i.partner_id, i.date, i.kind, (COALESCE(i.taxable,0) * COALESCE(NULLIF(i.exchange_rate,0),1)) net
  FROM invoices i WHERE i.company_id=$1 AND i.direction='SALE' AND i.status='POSTED' AND i.kind IN ('INVOICE','CREDIT_NOTE','DEBIT_NOTE')`;

async function operating(t: Db, C: string, from: string, to: string) {
  const r = await t.one(
    `WITH s AS (${SALES} AND i.date BETWEEN $2 AND $3),
          named AS (SELECT s.* FROM s JOIN partners p ON p.id=s.partner_id WHERE COALESCE(p.code,'') <> 'WALKIN'),
          firsts AS (SELECT i.partner_id, MIN(i.date) d FROM invoices i WHERE i.company_id=$1 AND i.direction='SALE' AND i.status='POSTED' AND i.kind='INVOICE' AND i.date <= $3 GROUP BY 1)
     SELECT (SELECT COUNT(*) FROM s WHERE kind='INVOICE')::int invoices,
            (SELECT COALESCE(SUM(net),0) FROM s WHERE kind='INVOICE') invoiced,
            (SELECT COALESCE(SUM(net),0) FROM s WHERE kind='CREDIT_NOTE') returned,
            (SELECT COUNT(DISTINCT partner_id) FROM named WHERE kind='INVOICE')::int customers,
            (SELECT COUNT(DISTINCT n.partner_id) FROM named n JOIN firsts f ON f.partner_id=n.partner_id WHERE n.kind='INVOICE' AND f.d >= $2)::int new_customers,
            (SELECT COUNT(DISTINCT n.partner_id) FROM named n JOIN firsts f ON f.partner_id=n.partner_id WHERE n.kind='INVOICE' AND f.d < $2)::int came_back`, [C, from, to]);
  const ar = await t.one(
    `SELECT COALESCE(SUM((i.total - COALESCE(i.amount_paid,0)) * COALESCE(NULLIF(i.exchange_rate,0),1)),0) open,
            COALESCE(SUM((i.total - COALESCE(i.amount_paid,0)) * COALESCE(NULLIF(i.exchange_rate,0),1)) FILTER (WHERE COALESCE(i.due_date, i.date) < $2),0) overdue
       FROM invoices i WHERE i.company_id=$1 AND i.direction='SALE' AND i.status='POSTED' AND i.kind IN ('INVOICE','DEBIT_NOTE') AND i.date <= $2 AND i.total - COALESCE(i.amount_paid,0) > 0.005`, [C, to]);
  const pay = await t.one(
    `SELECT COALESCE((SELECT SUM(l.debit-l.credit) FROM journal_lines l JOIN journal_entries e ON e.id=l.entry_id JOIN accounts a ON a.id=l.account_id
                       WHERE e.company_id=$1 AND e.status='POSTED' AND e.type='PAYROLL' AND a.type='EXPENSE' AND e.date BETWEEN $2 AND $3),0) payroll,
            (SELECT COUNT(*) FROM employees WHERE company_id=$1 AND is_active)::int staff`, [C, from, to]);
  const inv = Number(r.invoices), named = Number(r.customers);
  return {
    invoices: inv, avgInvoice: inv ? r2(Number(r.invoiced) / inv) : null, customers: named, newCustomers: Number(r.newCustomers),
    repeatRate: named ? pct(Number(r.cameBack), named) : null, returnRate: Number(r.invoiced) > 0 ? pct(Number(r.returned), Number(r.invoiced)) : null,
    overdueAr: Number(ar.open) > 0 ? pct(Number(ar.overdue), Number(ar.open)) : null, payroll: Number(pay.payroll), staff: Number(pay.staff),
  };
}

/** Twelve months of the operating counts, ending with the month of `to`. */
async function operatingSeries(t: Db, C: string, to: string) {
  const start = addMonths(to.slice(0, 8) + "01", -11);
  const rows = await t.rows(
    `WITH s AS (${SALES} AND i.date BETWEEN $2 AND $3),
          firsts AS (SELECT i.partner_id, MIN(i.date) d FROM invoices i JOIN partners p ON p.id=i.partner_id WHERE i.company_id=$1 AND i.direction='SALE' AND i.status='POSTED' AND i.kind='INVOICE' AND COALESCE(p.code,'') <> 'WALKIN' GROUP BY 1)
     SELECT to_char(s.date,'YYYY-MM') m, COUNT(*) FILTER (WHERE s.kind='INVOICE')::int invoices, COALESCE(SUM(s.net) FILTER (WHERE s.kind='INVOICE'),0) invoiced, COALESCE(SUM(s.net) FILTER (WHERE s.kind='CREDIT_NOTE'),0) returned,
            COUNT(DISTINCT s.partner_id) FILTER (WHERE s.kind='INVOICE' AND f.partner_id IS NOT NULL)::int customers,
            COUNT(DISTINCT s.partner_id) FILTER (WHERE s.kind='INVOICE' AND f.d >= date_trunc('month', s.date)::date)::int new_customers
       FROM s LEFT JOIN firsts f ON f.partner_id=s.partner_id GROUP BY 1`, [C, start, to]);
  const by = new Map(rows.map((r: any) => [r.m, r]));
  const months: string[] = []; for (let i = 0; i < 12; i++) months.push(addMonths(start, i).slice(0, 7));
  return { months, by };
}

export function kpiTargets(company: any): Record<string, number> {
  const k = company?.targets?.kpi; const out: Record<string, number> = {};
  if (k && typeof k === "object") for (const [key, v] of Object.entries(k)) if (DEF.has(key) && Number.isFinite(Number(v)) && v !== null && v !== "") out[key] = Number(v);
  return out;
}
export async function saveKpiTargets(t: Db, C: string, body: any) {
  const out: Record<string, number> = {};
  for (const [key, v] of Object.entries(body && typeof body === "object" ? body : {})) {
    if (!DEF.has(key)) throw bad(`مؤشر غير معروف: ${key}`);
    if (v === null || v === "" || v === undefined) continue;
    const x = Number(v); if (!Number.isFinite(x) || Math.abs(x) > 1e12) throw bad(`هدف غير صحيح للمؤشر «${DEF.get(key)!.name}»`);
    if (DEF.get(key)!.unit === "%" && (x < -1000 || x > 1000)) throw bad(`النسبة المئوية خارج المدى للمؤشر «${DEF.get(key)!.name}»`);
    out[key] = r2(x);
  }
  await t.exec(`UPDATE companies SET targets = jsonb_set(COALESCE(targets,'{}'::jsonb), '{kpi}', $2::jsonb) WHERE id=$1`, [C, JSON.stringify(out)]);
  return out;
}

export async function scorecard(t: Db, company: any, q: any = {}) {
  const C = company.id;
  const to = isDate(q.to) ? String(q.to) : today();
  const from = isDate(q.from) ? String(q.from) : to.slice(0, 8) + "01";
  if (from > to) throw bad("بداية الفترة بعد نهايتها");
  const len = days(from, to), prevTo = addDays(from, -1), prevFrom = addDays(prevTo, -(len - 1));
  const monthsLen = len / 30.4375;
  const [fa, faP, op, opP, ser] = await Promise.all([
    financialAnalysis(t, C, { from, to }), financialAnalysis(t, C, { from: prevFrom, to: prevTo }),
    operating(t, C, from, to), operating(t, C, prevFrom, prevTo), operatingSeries(t, C, to),
  ]);
  const ratio = (a: any, key: string) => { const r = a.ratios.find((x: any) => x.key === key); return r && r.value !== null && r.value !== undefined ? Number(r.value) : null; };
  const pick = (a: any, o: any): Record<string, number | null> => ({
    revenue: a.summary.netSales, grossMargin: ratio(a, "gm"), netProfit: a.summary.net, netMargin: ratio(a, "nm"), opexRatio: a.summary.netSales ? pct(a.summary.opex, a.summary.netSales) : null,
    cash: a.cash.closing, current: ratio(a, "current"), cover: ratio(a, "cover"), dso: ratio(a, "dso"), dpo: ratio(a, "dpo"), dio: ratio(a, "dio"), ccc: ratio(a, "ccc"), overdueAr: o.overdueAr,
    invoices: o.invoices, avgInvoice: o.avgInvoice, customers: o.customers, newCustomers: o.newCustomers, repeatRate: o.repeatRate, returnRate: o.returnRate,
    payrollRatio: a.summary.netSales > 0 && o.payroll > 0 ? pct(o.payroll, a.summary.netSales) : null,
    revenuePerEmployee: o.staff > 0 && a.summary.netSales ? r2(a.summary.netSales / o.staff / Math.max(monthsLen, 1 / 30.4375)) : null,
  });
  const cur = pick(fa, op), prev = pick(faP, opP);
  // twelve months: the ledger's own trend for the financial ones, the documents' for the operating ones
  const fm = new Map<string, any>((fa.months || []).map((m: any) => [m.month, m]));
  const series = (key: string): (number | null)[] => ser.months.map((m) => {
    const f = fm.get(m), o: any = ser.by.get(m);
    switch (key) {
      case "revenue": return f ? f.sales : null;
      case "grossMargin": return f ? f.grossMargin : null;
      case "netProfit": return f ? f.net : null;
      case "netMargin": return f && f.sales ? pct(f.net, f.sales) : null;
      case "opexRatio": return f && f.sales ? pct(f.opex, f.sales) : null;
      case "cash": return f ? f.cash : null;
      case "invoices": return o ? Number(o.invoices) : 0;
      case "avgInvoice": return o && Number(o.invoices) ? r2(Number(o.invoiced) / Number(o.invoices)) : null;
      case "customers": return o ? Number(o.customers) : 0;
      case "newCustomers": return o ? Number(o.newCustomers) : 0;
      case "returnRate": return o && Number(o.invoiced) > 0 ? pct(Number(o.returned), Number(o.invoiced)) : null;
      default: return null;
    }
  });
  const targets = kpiTargets(company);
  const bench = (key: string): string | null => { const m: Record<string, string> = { grossMargin: "gm", netMargin: "nm", current: "current", cover: "cover", dso: "dso", dpo: "dpo", dio: "dio", ccc: "ccc" }; const r = m[key] && fa.ratios.find((x: any) => x.key === m[key]); return r ? r.status : null; };
  const kpis = KPI_DEFS.map((d) => {
    const value = cur[d.key] ?? null, pv = prev[d.key] ?? null;
    const raw = targets[d.key]; const target = raw === undefined ? null : d.scaled ? r2(raw * monthsLen) : raw;
    let status: "good" | "watch" | "bad" | "none" = "none", attainPct: number | null = null;
    if (target !== null && value !== null) {
      if (d.better === "up") { attainPct = target ? r2((value / target) * 100) : null; status = value >= target ? "good" : target > 0 && value >= target * 0.9 ? "watch" : "bad"; }
      else { attainPct = value ? r2((target / value) * 100) : target === 0 ? 0 : 100; status = value <= target ? "good" : value <= target * 1.1 ? "watch" : "bad"; }
    } else if (value !== null) { const b = bench(d.key); status = b === "good" ? "good" : b === "bad" ? "bad" : b === "ok" || b === "warn" ? "watch" : "none"; }
    const change = value !== null && pv !== null ? r2(value - pv) : null;
    const s = series(d.key);
    return { ...d, value, prev: pv, change, changePct: change !== null && pv ? r2((change / Math.abs(pv)) * 100) : null, improved: change === null || change === 0 ? null : d.better === "up" ? change > 0 : change < 0,
      target, targetMonthly: raw === undefined ? null : raw, attainPct, status, byBenchmark: target === null && status !== "none", series: s.some((x) => x !== null) ? s : null };
  });
  const scored = kpis.filter((k) => k.status !== "none");
  return {
    from, to, prevFrom, prevTo, days: len, months: ser.months, kpis, groups: [...new Set(KPI_DEFS.map((d) => d.group))],
    summary: { good: scored.filter((k) => k.status === "good").length, watch: scored.filter((k) => k.status === "watch").length, bad: scored.filter((k) => k.status === "bad").length, withTarget: kpis.filter((k) => k.target !== null).length, total: kpis.length },
    health: fa.health || null,
  };
}

// ─────────────────────────────── customers ───────────────────────────────

export const SEGMENTS: { key: string; name: string; tone: string; advice: string }[] = [
  { key: "champions", name: "الأبطال", tone: "good", advice: "اشتروا حديثاً وكثيراً وبمبالغ كبيرة — حافظ عليهم بعروض خاصة واطلب منهم التوصية." },
  { key: "loyal", name: "الأوفياء", tone: "good", advice: "يشترون بانتظام — اعرض عليهم ما يرفع قيمة فاتورتهم." },
  { key: "promising", name: "الواعدون والجدد", tone: "info", advice: "اشتروا حديثاً ومرات قليلة — تابعهم حتى يكرروا الشراء." },
  { key: "attention", name: "يحتاجون انتباهاً", tone: "warn", advice: "كانوا جيدين وبدأ شراؤهم يتباعد — تواصل معهم قبل أن يبتعدوا." },
  { key: "atRisk", name: "مهددون بالفقد", tone: "bad", advice: "اشتروا كثيراً سابقاً ولم يعودوا منذ مدة — عرض استرجاع أو اتصال مباشر." },
  { key: "lost", name: "مفقودون", tone: "muted", advice: "آخر شراء قديم ومرات قليلة — لا تنفق عليهم كثيراً، حملة واحدة تكفي." },
];
const segmentOf = (r: number, f: number, m: number) => {
  const fm = (f + m) / 2;
  if (r >= 4 && fm >= 4) return "champions";
  if (r >= 3 && fm >= 3) return "loyal";
  if (r >= 4) return "promising";
  if (r === 3) return "attention";
  if (fm >= 3) return "atRisk";
  return "lost";
};
/** 1–5 by rank within the set (ties share a score); `desc` scores the smallest value highest (recency in days). */
function scoreBy<T>(rows: T[], val: (x: T) => number, desc = false) {
  const vals = rows.map(val).sort((a, b) => a - b); const nn = vals.length; const out = new Map<T, number>();
  for (const x of rows) {
    const v = val(x); let lo = 0, hi = nn; while (lo < hi) { const mid = (lo + hi) >> 1; if (vals[mid] < v) lo = mid + 1; else hi = mid; }
    let up = lo; while (up < nn && vals[up] === v) up++;
    const rank = nn <= 1 ? 1 : ((lo + up - 1) / 2) / (nn - 1); // 0 = smallest … 1 = largest
    const s = Math.min(5, Math.floor(rank * 5) + 1);
    out.set(x, desc ? 6 - s : s);
  }
  return out;
}

export async function customerAnalytics(t: Db, C: string, q: any = {}) {
  const asOf = isDate(q.asOf) ? String(q.asOf) : today();
  const window = Math.max(3, Math.min(36, Number(q.months) || 12));
  const from = addMonths(asOf, -window);
  const rows = await t.rows(
    `SELECT p.id, p.name, p.phone, p.city, MAX(i.date) FILTER (WHERE i.kind='INVOICE') last_date, MIN(i.date) FILTER (WHERE i.kind='INVOICE') first_date,
            COUNT(*) FILTER (WHERE i.kind='INVOICE' AND i.date > $3)::int freq,
            COALESCE(SUM((CASE WHEN i.kind='CREDIT_NOTE' THEN -1 ELSE 1 END) * COALESCE(i.taxable,0) * COALESCE(NULLIF(i.exchange_rate,0),1)) FILTER (WHERE i.date > $3),0) monetary,
            COALESCE(SUM((CASE WHEN i.kind='CREDIT_NOTE' THEN -1 ELSE 1 END) * COALESCE(i.taxable,0) * COALESCE(NULLIF(i.exchange_rate,0),1)),0) lifetime
       FROM invoices i JOIN partners p ON p.id=i.partner_id
      WHERE i.company_id=$1 AND i.direction='SALE' AND i.status='POSTED' AND i.kind IN ('INVOICE','CREDIT_NOTE','DEBIT_NOTE') AND i.date <= $2 AND COALESCE(p.code,'') <> 'WALKIN'
      GROUP BY p.id HAVING COUNT(*) FILTER (WHERE i.kind='INVOICE') > 0`, [C, asOf, from]);
  const iso = (d: any) => (d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10));
  const list = rows.map((r: any) => ({ id: r.id, name: r.name, phone: r.phone, city: r.city, lastDate: iso(r.lastDate), firstDate: iso(r.firstDate), recencyDays: Math.max(0, days(iso(r.lastDate), asOf) - 1), frequency: Number(r.freq), monetary: r2(r.monetary), lifetime: r2(r.lifetime) }));
  const rs = scoreBy(list, (x) => x.recencyDays, true), fs = scoreBy(list, (x) => x.frequency), ms = scoreBy(list, (x) => x.monetary);
  const scored = list.map((x) => { const r = rs.get(x)!, f = fs.get(x)!, m = ms.get(x)!; return { ...x, r, f, m, segment: segmentOf(r, f, m) }; });
  const total = scored.reduce((a, x) => a + x.monetary, 0);
  const segments = SEGMENTS.map((s) => {
    const mine = scored.filter((x) => x.segment === s.key);
    const rev = r2(mine.reduce((a, x) => a + x.monetary, 0));
    return { ...s, customers: mine.length, revenue: rev, sharePct: total > 0 ? r2((rev / total) * 100) : 0, avgRecency: mine.length ? Math.round(mine.reduce((a, x) => a + x.recencyDays, 0) / mine.length) : null,
      top: mine.sort((a, b) => b.monetary - a.monetary).slice(0, 8).map((x) => ({ id: x.id, name: x.name, phone: x.phone, lastDate: x.lastDate, recencyDays: x.recencyDays, frequency: x.frequency, monetary: x.monetary })) };
  });
  // cohorts: customers by the month of their first invoice, and the share of each cohort that bought again in each month after
  const cohortMonths = Math.max(3, Math.min(12, Number(q.cohorts) || 6));
  const c0 = addMonths(asOf.slice(0, 8) + "01", -(cohortMonths - 1));
  const act = await t.rows(
    `WITH f AS (SELECT i.partner_id, date_trunc('month', MIN(i.date))::date fm FROM invoices i JOIN partners p ON p.id=i.partner_id
                 WHERE i.company_id=$1 AND i.direction='SALE' AND i.status='POSTED' AND i.kind='INVOICE' AND COALESCE(p.code,'') <> 'WALKIN' GROUP BY 1)
     SELECT to_char(f.fm,'YYYY-MM') cohort, to_char(date_trunc('month', i.date),'YYYY-MM') m, COUNT(DISTINCT i.partner_id)::int c
       FROM f JOIN invoices i ON i.partner_id=f.partner_id AND i.company_id=$1 AND i.direction='SALE' AND i.status='POSTED' AND i.kind='INVOICE' AND i.date <= $3
      WHERE f.fm >= $2 GROUP BY 1,2`, [C, c0, asOf]);
  const months: string[] = []; for (let i = 0; i < cohortMonths; i++) months.push(addMonths(c0, i).slice(0, 7));
  const cohorts = months.map((cm, ci) => {
    const size = act.find((a: any) => a.cohort === cm && a.m === cm)?.c || 0;
    const cells = months.slice(ci).map((m, k) => { const c = act.find((a: any) => a.cohort === cm && a.m === m)?.c || 0; return { offset: k, month: m, customers: c, pct: size ? r2((c / size) * 100) : null }; });
    return { cohort: cm, size, cells };
  });
  const repeaters = scored.filter((x) => x.frequency >= 2).length;
  return {
    asOf, from: addDays(from, 1), months: window, customers: scored.length, revenue: r2(total), repeatPct: scored.length ? r2((repeaters / scored.length) * 100) : 0,
    avgValue: scored.length ? r2(total / scored.length) : 0, segments, cohorts, cohortMonths: months,
    inactive: scored.filter((x) => x.recencyDays > 90 && x.lifetime > 0).sort((a, b) => b.lifetime - a.lifetime).slice(0, 15).map((x) => ({ id: x.id, name: x.name, phone: x.phone, lastDate: x.lastDate, recencyDays: x.recencyDays, lifetime: x.lifetime })),
  };
}
