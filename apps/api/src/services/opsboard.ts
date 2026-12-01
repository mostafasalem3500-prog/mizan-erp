/**
 * 3.62.0 — the operations board: one screen with the headline figures of every section of the establishment for a
 * period (sales, purchases, cash, expenses, stock, the point of sale, restaurants, manufacturing, rentals,
 * subscriptions, people, fixed assets, the ledger), each beside the period before it and each opening its own screen.
 * A member sees the sections his role reads. Activity sections that hold nothing are listed apart as not in use.
 */
import { listContracts } from "./contracting";
import { Db } from "../db/pool";
import { r2, today, addDays, isDate } from "../lib/core";
import { incomeStatement } from "./reports";
import { dashboard as mfgDashboard } from "./manufacturing";
import { dashboard as rentDashboard } from "./rentals";
import { dashboard as subsDashboard } from "./subscriptions";
import { hrDashboard } from "./hrcore";
import { crmDashboard, crmSettings } from "./crm";
import { dashboard as maintDashboard } from "./maintenance";
import { dashboard as fleetDashboard } from "./fleet";

type Kpi = { key: string; label: string; value: number; kind: "money" | "count" | "pct" | "qty"; prev?: number; changePct?: number | null; lowerIsBetter?: boolean; tone?: "bad" | "warn" | "good"; to?: string; now?: boolean };
type Section = { key: string; label: string; ic: string; to: string; activity?: boolean; unused?: boolean; kpis: Kpi[]; top?: { title: string; rows: { label: string; value: number; kind?: string }[] }; error?: boolean };
const n = (v: any) => Number(v || 0);
const ch = (a: number, b: number) => (Math.abs(b) > 0.005 ? r2(((a - b) / Math.abs(b)) * 100) : null);
/** A figure of the period beside the period before it. */
const vs = (key: string, label: string, a: number, b: number, kind: Kpi["kind"] = "money", extra: Partial<Kpi> = {}): Kpi => ({ key, label, value: kind === "count" ? Math.round(a) : r2(a), prev: kind === "count" ? Math.round(b) : r2(b), changePct: ch(a, b), kind, ...extra });
/** A figure as it stands now (a balance, a count of open things). */
const now = (key: string, label: string, a: number, kind: Kpi["kind"] = "money", extra: Partial<Kpi> = {}): Kpi => ({ key, label, value: kind === "count" ? Math.round(a) : r2(a), kind, now: true, ...extra });
const SIGNED = "CASE WHEN kind='CREDIT_NOTE' THEN -1 ELSE 1 END";

export function boardPeriod(q: { from?: string; to?: string }) {
  const td = today();
  // a real calendar date, not only the shape of one
  const real = (v: any) => isDate(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v;
  let to = real(q.to) ? String(q.to) : td;
  let from = real(q.from) ? String(q.from) : to.slice(0, 8) + "01";
  if (from > to) [from, to] = [to, from];
  const days = Math.round((Date.parse(to) - Date.parse(from)) / 86400000) + 1;
  const pTo = addDays(from, -1), pFrom = addDays(pTo, -(days - 1));
  return { from, to, pFrom, pTo, days, today: td };
}

export async function operationsBoard(t: Db, C: string, q: { from?: string; to?: string }, can: (perm: string) => boolean) {
  const P = boardPeriod(q);
  const R = [C, P.from, P.to, P.pFrom, P.pTo];
  const cur = `date BETWEEN $2 AND $3`, prv = `date BETWEEN $4 AND $5`;
  const builders: { perm: string; run: () => Promise<Section | null> }[] = [];
  const add = (perm: string, run: () => Promise<Section | null>) => builders.push({ perm, run });

  const docs = (dir: "SALE" | "PURCHASE") => t.one(
    `SELECT COALESCE(SUM(taxable*COALESCE(exchange_rate,1)*${SIGNED}) FILTER (WHERE ${cur}),0) net, COALESCE(SUM(taxable*COALESCE(exchange_rate,1)*${SIGNED}) FILTER (WHERE ${prv}),0) p_net,
       COUNT(*) FILTER (WHERE kind='INVOICE' AND ${cur})::int docs, COUNT(*) FILTER (WHERE kind='INVOICE' AND ${prv})::int p_docs,
       COALESCE(SUM(taxable*COALESCE(exchange_rate,1)) FILTER (WHERE kind='CREDIT_NOTE' AND ${cur}),0) ret, COALESCE(SUM(taxable*COALESCE(exchange_rate,1)) FILTER (WHERE kind='CREDIT_NOTE' AND ${prv}),0) p_ret
     FROM invoices WHERE company_id=$1 AND direction='${dir}' AND status='POSTED' AND kind IN ('INVOICE','CREDIT_NOTE') AND date BETWEEN $4 AND $3`, R);
  const open = (dir: "SALE" | "PURCHASE") => t.one(
    `SELECT COALESCE(SUM(total-amount_paid),0) due, COUNT(*)::int docs, COALESCE(SUM(total-amount_paid) FILTER (WHERE due_date < $2),0) late, COUNT(*) FILTER (WHERE due_date < $2)::int late_docs,
       COALESCE(SUM(total-amount_paid) FILTER (WHERE due_date BETWEEN $2 AND $3),0) week
     FROM invoices WHERE company_id=$1 AND direction='${dir}' AND kind='INVOICE' AND status='POSTED' AND total-amount_paid > 0.005`, [C, P.today, addDays(P.today, 7)]);

  add("sales.read", async () => {
    const [d, o, top] = await Promise.all([docs("SALE"), open("SALE"),
      t.rows(`SELECT COALESCE(partner_name,'عميل نقدي') label, SUM(taxable*COALESCE(exchange_rate,1)*${SIGNED}) value FROM invoices WHERE company_id=$1 AND direction='SALE' AND status='POSTED' AND kind IN ('INVOICE','CREDIT_NOTE') AND ${cur} GROUP BY 1 ORDER BY 2 DESC LIMIT 5`, [C, P.from, P.to])]);
    return { key: "sales", label: "المبيعات", ic: "🧾", to: "/sales/invoices", kpis: [
      vs("net", "صافي المبيعات قبل الضريبة", n(d.net), n(d.pNet)), vs("docs", "فواتير البيع", d.docs, d.pDocs, "count"),
      vs("ticket", "متوسط الفاتورة", d.docs ? (n(d.net) + n(d.ret)) / d.docs : 0, d.pDocs ? (n(d.pNet) + n(d.pRet)) / d.pDocs : 0),
      vs("returns", "مرتجعات المبيعات", n(d.ret), n(d.pRet), "money", { lowerIsBetter: true }),
      now("receivable", "مستحق على العملاء", n(o.due), "money", { to: "/reports/aging" }), now("late", "منه متأخر عن موعده", n(o.late), "money", { tone: n(o.late) > 0.005 ? "bad" : undefined, to: "/reports/aging" }),
    ], top: { title: "أكثر العملاء شراءً في الفترة", rows: top.map((r: any) => ({ label: r.label, value: r2(n(r.value)) })) } };
  });

  add("purchases.read", async () => {
    const [d, o, top] = await Promise.all([docs("PURCHASE"), open("PURCHASE"),
      t.rows(`SELECT COALESCE(partner_name,'—') label, SUM(taxable*COALESCE(exchange_rate,1)*${SIGNED}) value FROM invoices WHERE company_id=$1 AND direction='PURCHASE' AND status='POSTED' AND kind IN ('INVOICE','CREDIT_NOTE') AND ${cur} GROUP BY 1 ORDER BY 2 DESC LIMIT 5`, [C, P.from, P.to])]);
    return { key: "purchases", label: "المشتريات", ic: "📦", to: "/purchases/invoices", kpis: [
      vs("net", "صافي المشتريات قبل الضريبة", n(d.net), n(d.pNet), "money", { lowerIsBetter: true }), vs("docs", "فواتير الشراء", d.docs, d.pDocs, "count"),
      vs("returns", "مرتجعات المشتريات", n(d.ret), n(d.pRet)),
      now("payable", "مستحق للموردين", n(o.due)), now("week", "يستحق خلال 7 أيام", n(o.week), "money", { tone: n(o.week) > 0.005 ? "warn" : undefined }), now("late", "متأخر السداد", n(o.late), "money", { tone: n(o.late) > 0.005 ? "bad" : undefined }),
    ], top: { title: "أكبر الموردين في الفترة", rows: top.map((r: any) => ({ label: r.label, value: r2(n(r.value)) })) } };
  });

  add("payments.read", async () => {
    const [bal, flow, accts] = await Promise.all([
      t.one(`SELECT COALESCE(SUM(l.debit-l.credit),0) b FROM journal_lines l JOIN accounts a ON a.id=l.account_id JOIN journal_entries e ON e.id=l.entry_id WHERE a.company_id=$1 AND a.is_cash_bank AND e.status='POSTED' AND e.date <= $2`, [C, P.to]),
      t.one(`SELECT COALESCE(SUM(l.debit) FILTER (WHERE e.${cur}),0) cin, COALESCE(SUM(l.credit) FILTER (WHERE e.${cur}),0) cout, COALESCE(SUM(l.debit) FILTER (WHERE e.${prv}),0) p_in, COALESCE(SUM(l.credit) FILTER (WHERE e.${prv}),0) p_out
         FROM journal_lines l JOIN accounts a ON a.id=l.account_id JOIN journal_entries e ON e.id=l.entry_id
         WHERE a.company_id=$1 AND a.is_cash_bank AND e.status='POSTED' AND e.date BETWEEN $4 AND $3
           AND NOT EXISTS (SELECT 1 FROM journal_lines x JOIN accounts xa ON xa.id=x.account_id WHERE x.entry_id=e.id AND xa.is_cash_bank AND x.id<>l.id AND (x.debit>0) <> (l.debit>0))`, R),
      t.rows(`SELECT a.name_ar label, COALESCE(SUM(l.debit-l.credit),0) value FROM accounts a LEFT JOIN journal_lines l ON l.account_id=a.id LEFT JOIN journal_entries e ON e.id=l.entry_id AND e.status='POSTED' AND e.date <= $2
         WHERE a.company_id=$1 AND a.is_cash_bank AND NOT a.is_group AND (l.id IS NULL OR e.id IS NOT NULL) GROUP BY a.id ORDER BY 2 DESC LIMIT 6`, [C, P.to]),
    ]);
    return { key: "cash", label: "النقدية والبنوك", ic: "🏦", to: "/treasury", kpis: [
      now("balance", "رصيد النقدية والبنوك", n(bal.b), "money", { tone: n(bal.b) < -0.005 ? "bad" : undefined }),
      vs("in", "مقبوضات الفترة", n(flow.cin), n(flow.pIn)), vs("out", "مدفوعات الفترة", n(flow.cout), n(flow.pOut), "money", { lowerIsBetter: true }),
      vs("net", "صافي حركة النقد", n(flow.cin) - n(flow.cout), n(flow.pIn) - n(flow.pOut)),
    ], top: { title: "الأرصدة حسب الحساب", rows: accts.map((r: any) => ({ label: r.label, value: r2(n(r.value)) })) } };
  });

  add("expenses.read", async () => {
    const [d, top] = await Promise.all([
      t.one(`SELECT COALESCE(SUM(amount) FILTER (WHERE ${cur}),0) v, COALESCE(SUM(amount) FILTER (WHERE ${prv}),0) p, COUNT(*) FILTER (WHERE ${cur})::int c, COUNT(*) FILTER (WHERE ${prv})::int pc FROM expenses WHERE company_id=$1 AND status='POSTED' AND date BETWEEN $4 AND $3`, R),
      t.rows(`SELECT a.name_ar label, SUM(x.amount) value FROM expenses x JOIN accounts a ON a.id=x.account_id WHERE x.company_id=$1 AND x.status='POSTED' AND x.date BETWEEN $2 AND $3 GROUP BY a.id ORDER BY 2 DESC LIMIT 5`, [C, P.from, P.to]),
    ]);
    return { key: "expenses", label: "المصروفات", ic: "🧮", to: "/expenses", kpis: [
      vs("total", "سندات المصروفات قبل الضريبة", n(d.v), n(d.p), "money", { lowerIsBetter: true }), vs("count", "عدد السندات", d.c, d.pc, "count"),
    ], top: { title: "أكبر بنود المصروفات", rows: top.map((r: any) => ({ label: r.label, value: r2(n(r.value)) })) } };
  });

  add("inventory.read", async () => {
    const [val, lvl, mv] = await Promise.all([
      t.one(`SELECT COALESCE(SUM(value),0) v FROM stock_balances WHERE company_id=$1`, [C]),
      t.one(`SELECT COUNT(*) FILTER (WHERE q <= reorder_level AND reorder_level > 0)::int low, COUNT(*) FILTER (WHERE q <= 0)::int zero, COUNT(*) FILTER (WHERE q < 0)::int neg, COUNT(*)::int items
         FROM (SELECT p.id, p.reorder_level, COALESCE(SUM(b.qty),0) q FROM products p LEFT JOIN stock_balances b ON b.product_id=p.id WHERE p.company_id=$1 AND p.type='STOCK' AND p.is_active GROUP BY p.id) s`, [C]),
      t.one(`SELECT COALESCE(SUM(value) FILTER (WHERE value>0 AND ${cur}),0) vin, COALESCE(-SUM(value) FILTER (WHERE value<0 AND ${cur}),0) vout, COALESCE(SUM(value) FILTER (WHERE value>0 AND ${prv}),0) p_in, COALESCE(-SUM(value) FILTER (WHERE value<0 AND ${prv}),0) p_out
         FROM stock_moves WHERE company_id=$1 AND date BETWEEN $4 AND $3`, R),
    ]);
    return { key: "inventory", label: "المخزون", ic: "🏬", to: "/inventory", kpis: [
      now("value", "قيمة المخزون بالتكلفة", n(val.v)), now("items", "أصناف مخزنية نشطة", lvl.items, "count"),
      now("low", "وصلت حد إعادة الطلب", lvl.low, "count", { tone: lvl.low ? "warn" : undefined, to: "/reorder" }), now("neg", "رصيدها سالب", lvl.neg, "count", { tone: lvl.neg ? "bad" : undefined }),
      vs("in", "وارد الفترة بالتكلفة", n(mv.vin), n(mv.pIn)), vs("out", "منصرف الفترة بالتكلفة", n(mv.vout), n(mv.pOut)),
    ] };
  });

  add("sales.read", async () => {
    const [d, s, openS] = await Promise.all([
      t.one(`SELECT COALESCE(SUM(total*${SIGNED}) FILTER (WHERE ${cur}),0) v, COALESCE(SUM(total*${SIGNED}) FILTER (WHERE ${prv}),0) p, COUNT(*) FILTER (WHERE kind='INVOICE' AND ${cur})::int c, COUNT(*) FILTER (WHERE kind='INVOICE' AND ${prv})::int pc,
           COUNT(*)::int ever FROM invoices WHERE company_id=$1 AND direction='SALE' AND status='POSTED' AND channel='POS' AND kind IN ('INVOICE','CREDIT_NOTE') AND date BETWEEN $4 AND $3`, R),
      t.one(`SELECT COALESCE(SUM(cash_sales),0) cash, COALESCE(SUM(card_sales),0) card, COALESCE(SUM(returns_total),0) ret, COUNT(*)::int sessions FROM pos_sessions WHERE company_id=$1 AND (opened_at AT TIME ZONE 'Asia/Riyadh')::date BETWEEN $2 AND $3`, [C, P.from, P.to]),
      t.one(`SELECT COUNT(*)::int c, (SELECT COUNT(*)::int FROM pos_sessions WHERE company_id=$1) ever FROM pos_sessions WHERE company_id=$1 AND status='OPEN'`, [C]),
    ]);
    return { key: "pos", label: "نقطة البيع", ic: "🛒", to: "/reports-center?m=pos", activity: true, unused: !openS.ever, kpis: [
      vs("sales", "مبيعات نقطة البيع شاملة الضريبة", n(d.v), n(d.p)), vs("receipts", "عدد الإيصالات", d.c, d.pc, "count"),
      now("cash", "نقداً في ورديات الفترة", n(s.cash)), now("card", "بالشبكة في ورديات الفترة", n(s.card)), now("sessions", "ورديات الفترة", s.sessions, "count"),
      now("open", "ورديات مفتوحة الآن", openS.c, "count", { tone: openS.c ? "warn" : undefined }),
    ] };
  });

  add("sales.read", async () => {
    const [d, o] = await Promise.all([
      t.one(`SELECT COUNT(*) FILTER (WHERE status='PAID' AND (closed_at AT TIME ZONE 'Asia/Riyadh')::date BETWEEN $2 AND $3)::int c, COALESCE(SUM(total) FILTER (WHERE status='PAID' AND (closed_at AT TIME ZONE 'Asia/Riyadh')::date BETWEEN $2 AND $3),0) v,
           COUNT(*) FILTER (WHERE status='PAID' AND (closed_at AT TIME ZONE 'Asia/Riyadh')::date BETWEEN $4 AND $5)::int pc, COALESCE(SUM(total) FILTER (WHERE status='PAID' AND (closed_at AT TIME ZONE 'Asia/Riyadh')::date BETWEEN $4 AND $5),0) p,
           COUNT(*) FILTER (WHERE status='CANCELLED' AND (updated_at AT TIME ZONE 'Asia/Riyadh')::date BETWEEN $2 AND $3)::int cancelled, COUNT(*)::int ever FROM pos_orders WHERE company_id=$1`, R),
      t.rows(`SELECT type, COUNT(*)::int c, COALESCE(SUM(total),0) v FROM pos_orders WHERE company_id=$1 AND status='OPEN' GROUP BY 1`, [C]),
    ]);
    const openN = o.reduce((a: number, r: any) => a + r.c, 0), openV = o.reduce((a: number, r: any) => a + n(r.v), 0);
    return { key: "resto", label: "المطاعم والمقاهي", ic: "🍽", to: "/reports-center?m=resto", activity: true, unused: !d.ever, kpis: [
      vs("orders", "طلبات مدفوعة", d.c, d.pc, "count"), vs("value", "قيمة الطلبات المدفوعة", n(d.v), n(d.p)), vs("avg", "متوسط الطلب", d.c ? n(d.v) / d.c : 0, d.pc ? n(d.p) / d.pc : 0),
      now("open", "طلبات مفتوحة الآن", openN, "count"), now("openValue", "قيمتها", openV), now("cancelled", "طلبات أُلغيت في الفترة", d.cancelled, "count", { tone: d.cancelled ? "warn" : undefined }),
    ] };
  });

  add("mfg.read", async () => {
    const [m, mv] = await Promise.all([mfgDashboard(t, C),
      t.one(`SELECT COALESCE(SUM(qty) FILTER (WHERE kind='RECEIPT' AND ${cur}),0) q, COALESCE(SUM(qty) FILTER (WHERE kind='RECEIPT' AND ${prv}),0) pq, COALESCE(SUM(value) FILTER (WHERE kind IN ('RECEIPT','BYPRODUCT') AND ${cur}),0) v, COALESCE(SUM(value) FILTER (WHERE kind IN ('RECEIPT','BYPRODUCT') AND ${prv}),0) pv FROM mfg_moves WHERE company_id=$1 AND date BETWEEN $4 AND $3`, R)]);
    const c = m.counts;
    return { key: "mfg", label: "التصنيع", ic: "🏭", to: "/mfg", activity: true, unused: !(c.draft + c.confirmed + c.inProgress + c.done + c.cancelled + c.boms), kpis: [
      vs("qty", "كمية الإنتاج المستلَم", n(mv.q), n(mv.pq), "qty"), vs("value", "قيمة الإنتاج المستلَم", n(mv.v), n(mv.pv)),
      now("running", "أوامر قيد التشغيل", c.inProgress, "count"), now("waiting", "أوامر مؤكدة بانتظار البدء", c.confirmed, "count"),
      now("late", "أوامر تجاوزت موعدها", m.late.length, "count", { tone: m.late.length ? "bad" : undefined }), now("wip", "إنتاج تحت التشغيل", m.wip.orders),
    ] };
  });

  add("sales.read", async () => {
    const [m, mv] = await Promise.all([rentDashboard(t, C),
      t.one(`SELECT COALESCE(SUM(amount) FILTER (WHERE kind='INVOICE' AND ${cur}),0) v, COALESCE(SUM(amount) FILTER (WHERE kind='INVOICE' AND ${prv}),0) p FROM rental_moves WHERE company_id=$1 AND date BETWEEN $4 AND $3`, R)]);
    return { key: "rent", label: "التأجير", ic: "🔑", to: "/rentals", activity: true, unused: !(m.assets.total + m.contracts.active + m.contracts.reserved + m.contracts.returned + m.contracts.draft), kpis: [
      vs("billed", "إيجارات مفوترة", n(mv.v), n(mv.p)), now("active", "عقود سارية", m.contracts.active, "count"), now("util", "نسبة الإشغال", m.assets.utilizationPct, "pct"),
      now("available", "أصول متاحة للتأجير", m.assets.available, "count"), now("overdue", "عقود تجاوزت موعد الإرجاع", m.overdue.length, "count", { tone: m.overdue.length ? "bad" : undefined }), now("deposits", "تأمينات محتجزة", m.deposits.held),
    ] };
  });

  add("sales.read", async () => {
    const m = await subsDashboard(t, C);
    const c = m.counts;
    return { key: "subs", label: "الاشتراكات", ic: "🔁", to: "/subs", activity: true, unused: !(c.active + c.trial + c.paused + c.ended), kpis: [
      now("mrr", "الإيراد الشهري المتكرر", m.mrr), now("active", "مشتركون نشطون", c.active, "count"), now("trial", "في فترة تجربة", c.trial, "count"),
      now("churn", "نسبة الانسحاب في 30 يوماً", m.churn.ratePct, "pct", { tone: m.churn.ratePct > 5 ? "bad" : undefined }), now("due", "فواتير تجديد مستحقة", m.billingDue, "count", { tone: m.billingDue ? "warn" : undefined }), now("deferred", "إيراد مؤجل لم يُعترف به", m.deferredLeft),
    ] };
  });

  // 3.69.0 — the relationship with customers, maintenance and the fleet, each beside the period before it
  add("sales.read", async () => {
    // the board is the establishment's: a representative limited to his own does not get everyone's pipeline here
    if (!can("reports.read") && (await crmSettings(t, C)).ownOnly) return null as any;
    const [c, p, ever] = await Promise.all([crmDashboard(t, C, { from: P.from, to: P.to }), crmDashboard(t, C, { from: P.pFrom, to: P.pTo }),
      t.one(`SELECT (SELECT COUNT(*) FROM crm_leads WHERE company_id=$1)::int + (SELECT COUNT(*) FROM crm_opportunities WHERE company_id=$1)::int n`, [C])]);
    const k = c.kpis, late = c.attention.overdue.length;
    return { key: "crm", label: "علاقات العملاء", ic: "🤝", to: "/crm", activity: true, unused: !ever.n, kpis: [
      now("open", "فرص مفتوحة", k.open, "count", { to: "/crm/pipeline" }), now("weighted", "المتوقع المرجّح", k.weighted), vs("won", "قيمة ما كُسب", k.wonValue, p.kpis.wonValue),
      vs("leads", "عملاء محتملون جدد", k.newLeads, p.kpis.newLeads, "count", { to: "/crm/leads" }), now("winRate", "نسبة الفوز في الفترة", k.winRate ?? 0, "pct"),
      now("late", "فرص فات موعد إغلاقها", late, "count", { tone: late ? "bad" : undefined, to: "/crm/pipeline?tab=list" }),
    ] };
  });
  // 3.70.0 — contracting: what is certified in the period against the period before, what the owners owe, retention and advances
  add("sales.read", async () => {
    const l = await listContracts(t, C, {});
    if (!l.rows.length) return { key: "contract", label: "المقاولات والمستخلصات", ic: "🏗️", to: "/contracts", activity: true, unused: true, kpis: [] } as any;
    const cert = async (a: string, b: string) => Number((await t.one(`SELECT COALESCE(SUM(p.work_value),0) v FROM proj_certificates p JOIN proj_contracts c ON c.id=p.contract_id WHERE p.company_id=$1 AND p.status='POSTED' AND c.side='CLIENT' AND p.date BETWEEN $2 AND $3`, [C, a, b])).v);
    const [cur, prev, drafts] = await Promise.all([cert(P.from, P.to), cert(P.pFrom, P.pTo), t.one(`SELECT COUNT(*)::int c FROM proj_certificates WHERE company_id=$1 AND status='DRAFT'`, [C])]);
    const T = l.totals.client, late = l.rows.filter((x: any) => x.overdue).length;
    return { key: "contract", label: "المقاولات والمستخلصات", ic: "🏗️", to: "/contracts", activity: true, unused: false, kpis: [
      vs("certified", "أعمال مستخلصة في الفترة", cur, prev), now("due", "مستحق على المالكين", T.due, "money", { tone: T.due > 0 ? "warn" : undefined }), now("retention", "محتجزات لدى المالكين", T.retention),
      now("advance", "دفعات مقدمة لم تُسترد", T.advance), now("drafts", "مستخلصات مسودة", drafts.c, "count", { tone: drafts.c ? "warn" : undefined }), now("late", "عقود تجاوزت موعد إنجازها", late, "count", { tone: late ? "bad" : undefined }),
    ] };
  });
  add("maint.read", async () => {
    const [c, p] = await Promise.all([maintDashboard(t, C, { from: P.from, to: P.to }), maintDashboard(t, C, { from: P.pFrom, to: P.pTo })]);
    const k = c.kpis;
    return { key: "maint", label: "الصيانة", ic: "🛠", to: "/maintenance", activity: true, unused: !k.assets && !k.open && !k.done, kpis: [
      now("open", "أوامر عمل مفتوحة", k.open, "count", { to: "/maintenance/orders" }), now("late", "متأخرة عن موعدها", k.late, "count", { tone: k.late ? "bad" : undefined }), now("down", "معدات متوقفة", k.down, "count", { tone: k.down ? "bad" : undefined }),
      vs("failures", "أعطال في الفترة", k.failures, p.kpis.failures, "count", { lowerIsBetter: true }), vs("cost", "تكلفة الصيانة", k.cost, p.kpis.cost, "money", { lowerIsBetter: true }),
      now("pm", "صيانة دورية فات موعدها", k.plansOverdue, "count", { tone: k.plansOverdue ? "warn" : undefined, to: "/maintenance/plans" }),
    ] };
  });
  add("maint.read", async () => {
    const [c, p] = await Promise.all([fleetDashboard(t, C, { from: P.from, to: P.to }), fleetDashboard(t, C, { from: P.pFrom, to: P.pTo })]);
    const k = c.kpis;
    return { key: "fleet", label: "الأسطول والسيارات", ic: "🚗", to: "/fleet", activity: true, unused: !k.vehicles, kpis: [
      now("vehicles", "مركبات في الخدمة", k.active, "count", { to: "/fleet/vehicles" }), vs("total", "تكلفة الأسطول", k.total, p.kpis.total, "money", { lowerIsBetter: true }), vs("fuel", "الوقود", k.fuel, p.kpis.fuel, "money", { lowerIsBetter: true }),
      now("perKm", "تكلفة الكيلومتر", k.costPerKm ?? 0), now("papers", "وثائق منتهية", k.papersExpired, "count", { tone: k.papersExpired ? "bad" : undefined, to: "/fleet/documents" }),
      now("fines", "مخالفات غير مسددة", k.openFines, "money", { tone: k.openFines ? "warn" : undefined, to: "/fleet/incidents" }),
    ] };
  });

  add("hr.read", async () => {
    const m = await hrDashboard(t, C);
    const last = m.payrollTrend[m.payrollTrend.length - 1];
    return { key: "hr", label: "الموارد البشرية والرواتب", ic: "👔", to: "/hr", unused: !m.headcount.active && !m.payrollTrend.length, kpis: [
      now("headcount", "موظفون على رأس العمل", m.headcount.active, "count"), now("payroll", "الرواتب الشهرية حسب العقود", m.monthlyPayroll),
      now("lastRun", last ? `صافي مسير ${last.period}` : "آخر مسير رواتب", last ? last.net : 0),
      now("leaves", "طلبات إجازة بانتظار القرار", m.pendingLeaves.length, "count", { tone: m.pendingLeaves.length ? "warn" : undefined }),
      now("docs", "وثائق منتهية أو تنتهي قريباً", m.documents.expired.length + m.documents.soon.length, "count", { tone: m.documents.expired.length ? "bad" : m.documents.soon.length ? "warn" : undefined }),
      now("eosb", "مخصص نهاية الخدمة", m.liabilities.eosb),
    ] };
  });

  add("assets.read", async () => {
    const a = await t.one(`SELECT COUNT(*)::int c, COALESCE(SUM(cost),0) cost, COALESCE(SUM(accumulated),0) acc FROM fixed_assets WHERE company_id=$1`, [C]);
    return { key: "assets", label: "الأصول الثابتة", ic: "🏗", to: "/assets", unused: !a.c, kpis: [
      now("count", "عدد الأصول", a.c, "count"), now("cost", "التكلفة", n(a.cost)), now("acc", "مجمع الإهلاك", n(a.acc)), now("nbv", "صافي القيمة الدفترية", n(a.cost) - n(a.acc)),
    ] };
  });

  add("accounting.read", async () => {
    const [c, p, dr, tx] = await Promise.all([incomeStatement(t, C, { from: P.from, to: P.to }), incomeStatement(t, C, { from: P.pFrom, to: P.pTo }),
      t.one(`SELECT COUNT(*) FILTER (WHERE status='SUBMITTED')::int waiting, COUNT(*) FILTER (WHERE status='DRAFT')::int parked FROM journal_drafts WHERE company_id=$1`, [C]),
      t.one(`SELECT COALESCE(SUM(l.credit-l.debit),0) due FROM journal_lines l JOIN accounts a ON a.id=l.account_id JOIN journal_entries e ON e.id=l.entry_id WHERE a.company_id=$1 AND a.system_key IN ('VAT_OUT','VAT_IN') AND e.status='POSTED' AND e.date <= $2`, [C, P.to])]);
    return { key: "gl", label: "المحاسبة والنتيجة", ic: "📒", to: "/reports/income", kpis: [
      vs("revenue", "صافي الإيرادات", c.netSales, p.netSales), vs("gross", "مجمل الربح", c.grossProfit, p.grossProfit), vs("opex", "المصروفات التشغيلية", c.opex.total, p.opex.total, "money", { lowerIsBetter: true }),
      vs("net", "صافي الربح", c.net, p.net, "money", { tone: c.net < -0.005 ? "bad" : undefined }),
      now("vat", "ضريبة مستحقة حتى نهاية الفترة", n(tx.due)), now("waiting", "قيود بانتظار الاعتماد", dr.waiting, "count", { tone: dr.waiting ? "warn" : undefined, to: "/journal-approvals" }),
    ] };
  });

  const out = await Promise.all(builders.filter((b) => can(b.perm)).map((b) => b.run().catch((e) => { console.error("[opsboard]", e?.message || e); return { key: "error", label: "", ic: "", to: "", kpis: [], error: true } as Section; })));
  const sections = (out.filter(Boolean) as Section[]).filter((s) => !s.error);
  return { from: P.from, to: P.to, prevFrom: P.pFrom, prevTo: P.pTo, days: P.days, failed: out.filter((s) => s && s.error).length,
    sections: sections.filter((s) => !s.unused), unused: sections.filter((s) => s.unused).map((s) => ({ key: s.key, label: s.label, ic: s.ic, to: s.to })) };
}
