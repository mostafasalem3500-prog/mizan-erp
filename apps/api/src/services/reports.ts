/** Financial reports, all computed from journal_lines (single source of truth). */
import { remitAlerts } from "./payremit";
import { wipCheck } from "./manufacturing";
import { depositCheck } from "./rentals";
import { retentionCheck } from "./contracting";
import { clearingAlerts } from "./clearing";
import { Db } from "../db/pool";
import { bad, r2, D, isDate, today, addDays, addMonths, monthEnd } from "../lib/core";
import { provisionTotals } from "./hr";
import { maintAlerts } from "./maintenance";
import { fleetAlerts } from "./fleet";
import { crmAlerts } from "./crm";
import { incentiveAlerts } from "./incentives";
import { costAlerts } from "./costing";
import { stockSettingAlerts } from "./whsettings";
import { debitNature, SUBTYPE_AR, normalizeSubtype } from "../accounting/coa";
import { VAT_F, VAT_RATE, IS_EG, CFG } from "../lib/country";
import { depBehindSql } from "./assets";
import { nationalization } from "./hrcore";

const dateRange = (q: any) => {
  const from = q.from && isDate(q.from) ? q.from : "1900-01-01";
  const to = q.to && isDate(q.to) ? q.to : today();
  return { from, to };
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Optional branch filter on journal_entries alias `e`: appends the param and returns the SQL fragment ("" when not filtered). */
/** Inline branch filter on journal_entries alias e (uuid-validated literal). */
const bLit = (q: any) => (q?.branchId && UUID_RE.test(String(q.branchId)) ? ` AND e.branch_id='${q.branchId}'::uuid` : "");
export const branchCond = (q: any, params: any[], alias = "e") => {
  const b = q?.branchId;
  if (!b || !UUID_RE.test(String(b))) return "";
  params.push(String(b));
  return ` AND ${alias}.branch_id=$${params.length}`;
};

/** Balance per account: opening (before from), period movement, closing. */
export async function trialBalance(t: Db, companyId: string, q: any) {
  const { from, to } = dateRange(q);
  const tbParams: any[] = [companyId, from, to];
  const tbBranch = branchCond(q, tbParams);
  const rows = await t.rows(
    `SELECT a.id, a.code, a.name_ar, a.name_en, a.type, a.subtype, a.parent_id, a.level, a.is_group,
       COALESCE(SUM(CASE WHEN e.date < $2 THEN l.debit - l.credit END),0) opening,
       COALESCE(SUM(CASE WHEN e.date BETWEEN $2 AND $3 THEN l.debit END),0) debit,
       COALESCE(SUM(CASE WHEN e.date BETWEEN $2 AND $3 THEN l.credit END),0) credit
     FROM accounts a
     LEFT JOIN journal_lines l ON l.account_id=a.id
     LEFT JOIN journal_entries e ON e.id=l.entry_id AND e.status='POSTED'${tbBranch}
     WHERE a.company_id=$1 AND NOT a.is_group
     GROUP BY a.id ORDER BY a.code`,
    tbParams,
  );
  const list = rows
    .map((r) => {
      const closing = r2(D(r.opening).plus(r.debit).minus(r.credit));
      return { ...r, opening: r2(r.opening), debit: r2(r.debit), credit: r2(r.credit), closing, openingDr: r.opening > 0 ? r2(r.opening) : 0, openingCr: r.opening < 0 ? r2(-r.opening) : 0, closingDr: closing > 0 ? closing : 0, closingCr: closing < 0 ? -closing : 0 };
    })
    .filter((r) => q.all === "1" || r.opening !== 0 || r.debit !== 0 || r.credit !== 0 || r.closing !== 0);
  const tot = (k: string) => r2(list.reduce((a, r: any) => a + r[k], 0));
  return {
    from, to, rows: list,
    totals: { openingDr: tot("openingDr"), openingCr: tot("openingCr"), debit: tot("debit"), credit: tot("credit"), closingDr: tot("closingDr"), closingCr: tot("closingCr") },
    balanced: Math.abs(tot("debit") - tot("credit")) < 0.005 && Math.abs(tot("closingDr") - tot("closingCr")) < 0.005,
  };
}

export async function generalLedger(t: Db, companyId: string, q: any) {
  const { from, to } = dateRange(q);
  if (!q.accountId) throw bad("اختر الحساب");
  const acc = await t.one(`SELECT * FROM accounts WHERE id=$1 AND company_id=$2`, [q.accountId, companyId]);
  // optional sub-filters: partner (AR/AP sub-ledger) and cost center
  const extra = (params: any[]) => {
    let s = branchCond(q, params);
    if (q.partnerId && UUID_RE.test(String(q.partnerId))) { params.push(String(q.partnerId)); s += ` AND l.partner_id=$${params.length}`; }
    if (q.costCenterId && UUID_RE.test(String(q.costCenterId))) { params.push(String(q.costCenterId)); s += ` AND l.cost_center_id=$${params.length}`; }
    return s;
  };
  const obP: any[] = [acc.id, from];
  const obB = extra(obP);
  const ob = await t.one(
    `SELECT COALESCE(SUM(l.debit - l.credit),0) b FROM journal_lines l JOIN journal_entries e ON e.id=l.entry_id WHERE l.account_id=$1 AND e.status='POSTED' AND e.date < $2${obB}`,
    obP,
  );
  const glP: any[] = [acc.id, from, to];
  const glB = extra(glP);
  const lines = await t.rows(
    `SELECT e.id AS entry_id, e.number, e.date, e.type, e.memo, e.reference, e.source_type, e.source_id, l.debit, l.credit, l.description, l.partner_id, p.name AS partner_name, b.name AS branch_name, cc.name AS cost_center_name, CASE e.source_type WHEN 'INVOICE' THEN (SELECT number FROM invoices WHERE id=e.source_id) WHEN 'PAYMENT' THEN (SELECT number FROM payments WHERE id=e.source_id) WHEN 'EXPENSE' THEN (SELECT number FROM expenses WHERE id=e.source_id) END AS src_number, CASE WHEN e.source_type='PAYMENT' THEN (SELECT direction FROM payments WHERE id=e.source_id) END AS src_dir
     FROM journal_lines l JOIN journal_entries e ON e.id=l.entry_id LEFT JOIN partners p ON p.id=l.partner_id LEFT JOIN branches b ON b.id=e.branch_id LEFT JOIN cost_centers cc ON cc.id=l.cost_center_id
     WHERE l.account_id=$1 AND e.status='POSTED' AND e.date BETWEEN $2 AND $3${glB} ORDER BY e.date, e.created_at, l.sort`,
    glP,
  );
  let bal = D(ob.b);
  const out = lines.map((l) => {
    bal = bal.plus(l.debit).minus(l.credit);
    return { ...l, balance: r2(bal) };
  });
  return { account: acc, from, to, opening: r2(ob.b), rows: out, closing: r2(bal), totalDebit: r2(lines.reduce((a, l) => a + Number(l.debit), 0)), totalCredit: r2(lines.reduce((a, l) => a + Number(l.credit), 0)) };
}

export async function journalBook(t: Db, companyId: string, q: any) {
  const { from, to } = dateRange(q);
  const limit = Math.min(Number(q.limit) || 200, 2000);
  const offset = Number(q.offset) || 0;
  const where = [`e.company_id=$1`, `e.date BETWEEN $2 AND $3`];
  const params: any[] = [companyId, from, to];
  if (q.type) { params.push(q.type); where.push(`e.type=$${params.length}`); }
  if (q.status) { params.push(q.status); where.push(`e.status=$${params.length}`); }
  const jb = branchCond(q, params); if (jb) where.push(jb.replace(" AND ", ""));
  if (q.search) { params.push(`%${q.search}%`); where.push(`(e.number ILIKE $${params.length} OR e.memo ILIKE $${params.length} OR e.reference ILIKE $${params.length})`); }
  if (q.accountId && UUID_RE.test(String(q.accountId))) { params.push(String(q.accountId)); where.push(`EXISTS (SELECT 1 FROM journal_lines x WHERE x.entry_id=e.id AND x.account_id=$${params.length})`); }
  if (q.partnerId && UUID_RE.test(String(q.partnerId))) { params.push(String(q.partnerId)); where.push(`EXISTS (SELECT 1 FROM journal_lines x WHERE x.entry_id=e.id AND x.partner_id=$${params.length})`); }
  if (q.minAmount && Number(q.minAmount) > 0) { params.push(Number(q.minAmount)); where.push(`(SELECT SUM(x.debit) FROM journal_lines x WHERE x.entry_id=e.id) >= $${params.length}`); }
  const total = await t.one(`SELECT COUNT(*)::int c FROM journal_entries e WHERE ${where.join(" AND ")}`, params);
  params.push(limit, offset);
  const entries = await t.rows(`SELECT e.* FROM journal_entries e WHERE ${where.join(" AND ")} ORDER BY e.date DESC, e.created_at DESC LIMIT $${params.length - 1} OFFSET $${params.length}`, params);
  if (entries.length) {
    const lines = await t.rows(
      `SELECT l.*, a.code, a.name_ar, p.name AS partner_name FROM journal_lines l JOIN accounts a ON a.id=l.account_id LEFT JOIN partners p ON p.id=l.partner_id WHERE l.entry_id = ANY($1) ORDER BY l.sort`,
      [entries.map((e) => e.id)],
    );
    const by = new Map<string, any[]>();
    for (const l of lines) (by.get(l.entryId) || by.set(l.entryId, []).get(l.entryId)!).push(l);
    for (const e of entries) e.lines = by.get(e.id) || [];
  }
  return { from, to, total: total.c, rows: entries };
}

export async function balancesByType(t: Db, companyId: string, from: string, to: string, branchId?: string, excludeClosing = false) {
  const params: any[] = [companyId, from, to];
  // the income statement must show the year's revenue & expenses even after the year-end closing entry zeroed them
  const bc = branchCond({ branchId }, params) + (excludeClosing ? " AND e.type <> 'CLOSING'" : "");
  const rows = await t.rows(
    `SELECT a.id, a.code, a.name_ar, a.type, a.subtype, a.parent_id, COALESCE(SUM(l.debit - l.credit),0) bal
     FROM accounts a JOIN journal_lines l ON l.account_id=a.id JOIN journal_entries e ON e.id=l.entry_id AND e.status='POSTED'
     WHERE a.company_id=$1 AND e.date BETWEEN $2 AND $3${bc} GROUP BY a.id HAVING COALESCE(SUM(l.debit - l.credit),0) <> 0 ORDER BY a.code`,
    params,
  );
  // an account classified outside its type (legacy data) still lands in its type's default section, never drops out
  for (const r of rows) r.subtype = normalizeSubtype(r.type, r.subtype);
  return rows;
}

function group(rows: any[], subtypes: string[], sign: 1 | -1) {
  const sections = subtypes.map((s) => {
    const items = rows.filter((r) => r.subtype === s).map((r) => ({ code: r.code, name: r.nameAr, amount: r2(D(r.bal).times(sign)) }));
    return { subtype: s, name: SUBTYPE_AR[s] || s, items, total: r2(items.reduce((a, i) => a + i.amount, 0)) };
  }).filter((s) => s.items.length);
  return { sections, total: r2(sections.reduce((a, s) => a + s.total, 0)) };
}

export async function incomeStatement(t: Db, companyId: string, q: any) {
  const { from, to } = dateRange(q);
  const rows = (await balancesByType(t, companyId, from, to, q.branchId, true)).filter((r) => r.type === "REVENUE" || r.type === "EXPENSE");
  const sales = group(rows, ["SALES"], -1);
  const returns = group(rows, ["SALES_RETURNS"], -1);
  const netSales = r2(sales.total + returns.total);
  const cogs = group(rows, ["COGS"], 1);
  const grossProfit = r2(netSales - cogs.total);
  const opex = group(rows, ["EXPENSE", "SELLING_EXPENSE"], 1);
  const operating = r2(grossProfit - opex.total);
  const otherIncome = group(rows, ["OTHER_INCOME"], -1);
  const otherExp = group(rows, ["OTHER_EXPENSE"], 1);
  const beforeZakat = r2(operating + otherIncome.total - otherExp.total);
  const zakat = group(rows, ["ZAKAT"], 1);
  const net = r2(beforeZakat - zakat.total);
  return { from, to, sales, returns, netSales, cogs, grossProfit, grossMargin: netSales ? r2((grossProfit / netSales) * 100) : 0, opex, operating, otherIncome, otherExp, beforeZakat, zakat, net, netMargin: netSales ? r2((net / netSales) * 100) : 0 };
}

/** Income statement with a comparison column: previous period of equal length, or the same period last year. */
export async function incomeStatementCompare(t: Db, companyId: string, q: any) {
  const { from, to } = dateRange(q);
  let pFrom: string, pTo: string;
  if (q.compare === "year") { pFrom = addMonths(from, -12); pTo = addMonths(to, -12); }
  else if (from.endsWith("-01") && to === monthEnd(to)) { const months = (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + Number(to.slice(5, 7)) - Number(from.slice(5, 7)) + 1; pTo = addDays(from, -1); pFrom = addMonths(from, -months); }
  else { const len = Math.round((Date.parse(to) - Date.parse(from)) / 86400000) + 1; pTo = addDays(from, -1); pFrom = addDays(pTo, -(len - 1)); }
  const [current, previous] = await Promise.all([incomeStatement(t, companyId, { from, to, branchId: q.branchId }), incomeStatement(t, companyId, { from: pFrom, to: pTo, branchId: q.branchId })]);
  const merge = (a: any, b: any) => {
    const codes = new Map<string, any>();
    for (const sec of a.sections) for (const i of sec.items) codes.set(i.code, { code: i.code, name: i.name, section: sec.name, cur: i.amount, prev: 0 });
    for (const sec of b.sections) for (const i of sec.items) { const x = codes.get(i.code) || { code: i.code, name: i.name, section: sec.name, cur: 0, prev: 0 }; x.prev = i.amount; codes.set(i.code, x); }
    return [...codes.values()].sort((x, y) => x.code.localeCompare(y.code)).map((x) => ({ ...x, change: r2(x.cur - x.prev), pct: x.prev ? r2(((x.cur - x.prev) / Math.abs(x.prev)) * 100) : null }));
  };
  const line = (k: string) => ({ cur: current[k], prev: previous[k], change: r2(current[k] - previous[k]), pct: previous[k] ? r2(((current[k] - previous[k]) / Math.abs(previous[k])) * 100) : null });
  return {
    from, to, prevFrom: pFrom, prevTo: pTo, mode: q.compare === "year" ? "year" : "prev",
    sales: merge(current.sales, previous.sales), returns: merge(current.returns, previous.returns), cogs: merge(current.cogs, previous.cogs), opex: merge(current.opex, previous.opex),
    otherIncome: merge(current.otherIncome, previous.otherIncome), otherExp: merge(current.otherExp, previous.otherExp), zakat: merge(current.zakat, previous.zakat),
    netSales: line("netSales"), grossProfit: line("grossProfit"), operating: line("operating"), beforeZakat: line("beforeZakat"), net: line("net"),
    grossMargin: { cur: current.grossMargin, prev: previous.grossMargin }, netMargin: { cur: current.netMargin, prev: previous.netMargin },
  };
}

/** Profit & loss by cost center (journal lines carrying a cost center; the rest is "غير موزع"). */
export async function costCenterPnl(t: Db, companyId: string, q: any) {
  const { from, to } = dateRange(q);
  const rows = await t.rows(
    `SELECT c.id, c.code, c.name,
       COALESCE(SUM(CASE WHEN a.type='REVENUE' THEN l.credit-l.debit END),0) revenue,
       COALESCE(SUM(CASE WHEN a.subtype='COGS' THEN l.debit-l.credit END),0) cogs,
       COALESCE(SUM(CASE WHEN a.type='EXPENSE' AND a.subtype<>'COGS' THEN l.debit-l.credit END),0) expenses
     FROM journal_lines l JOIN accounts a ON a.id=l.account_id JOIN journal_entries e ON e.id=l.entry_id LEFT JOIN cost_centers c ON c.id=l.cost_center_id
     WHERE a.company_id=$1 AND a.type IN ('REVENUE','EXPENSE') AND e.status='POSTED' AND e.type<>'CLOSING' AND e.date BETWEEN $2 AND $3
     GROUP BY c.id, c.code, c.name ORDER BY c.code NULLS LAST`, [companyId, from, to]);
  const list = rows.map((r) => ({ id: r.id, code: r.code || "—", name: r.name || "غير موزع على مركز تكلفة", revenue: r2(r.revenue), cogs: r2(r.cogs), expenses: r2(r.expenses), gross: r2(r.revenue - r.cogs), net: r2(r.revenue - r.cogs - r.expenses) }));
  let detail: any[] = [];
  if (q.costCenterId !== undefined) {
    detail = await t.rows(
      `SELECT a.code, a.name_ar, a.type, a.subtype, SUM(CASE WHEN a.type='REVENUE' THEN l.credit-l.debit ELSE l.debit-l.credit END) amount
       FROM journal_lines l JOIN accounts a ON a.id=l.account_id JOIN journal_entries e ON e.id=l.entry_id
       WHERE a.company_id=$1 AND a.type IN ('REVENUE','EXPENSE') AND e.status='POSTED' AND e.type<>'CLOSING' AND e.date BETWEEN $2 AND $3 AND ${q.costCenterId ? "l.cost_center_id=$4" : "l.cost_center_id IS NULL"}
       GROUP BY a.id HAVING SUM(l.debit-l.credit) <> 0 ORDER BY a.code`, q.costCenterId ? [companyId, from, to, q.costCenterId] : [companyId, from, to]);
    detail = detail.map((d) => ({ ...d, amount: r2(d.amount) }));
  }
  const tot = (k: string) => r2(list.reduce((a, r: any) => a + r[k], 0));
  return { from, to, rows: list, detail, totals: { revenue: tot("revenue"), cogs: tot("cogs"), expenses: tot("expenses"), gross: tot("gross"), net: tot("net") } };
}

/** Profit & loss and sales KPIs side by side for every branch (journal entries carry the branch). */
export async function branchPnl(t: Db, companyId: string, q: any) {
  const { from, to } = dateRange(q);
  const rows = await t.rows(
    `SELECT b.id, b.code, b.name, b.is_main,
       COALESCE(SUM(CASE WHEN a.subtype='SALES' THEN l.credit-l.debit END),0) sales,
       COALESCE(SUM(CASE WHEN a.subtype='SALES_RETURNS' THEN l.debit-l.credit END),0) returns,
       COALESCE(SUM(CASE WHEN a.type='REVENUE' AND a.subtype NOT IN ('SALES','SALES_RETURNS') THEN l.credit-l.debit END),0) other_income,
       COALESCE(SUM(CASE WHEN a.subtype='COGS' THEN l.debit-l.credit END),0) cogs,
       COALESCE(SUM(CASE WHEN a.type='EXPENSE' AND a.subtype<>'COGS' THEN l.debit-l.credit END),0) expenses
     FROM branches b
     LEFT JOIN journal_entries e ON e.branch_id=b.id AND e.status='POSTED' AND e.type<>'CLOSING' AND e.date BETWEEN $2 AND $3
     LEFT JOIN journal_lines l ON l.entry_id=e.id
     LEFT JOIN accounts a ON a.id=l.account_id AND a.type IN ('REVENUE','EXPENSE')
     WHERE b.company_id=$1${q.branchId && UUID_RE.test(String(q.branchId)) ? ` AND b.id='${q.branchId}'::uuid` : ""} GROUP BY b.id ORDER BY b.is_main DESC, b.code`, [companyId, from, to]);
  const kpi = await t.rows(
    `SELECT i.branch_id, COUNT(*) FILTER (WHERE i.kind='INVOICE')::int invoices, COUNT(*) FILTER (WHERE i.kind='INVOICE' AND i.channel='POS')::int pos_orders,
       COALESCE(SUM(CASE WHEN i.kind='INVOICE' THEN i.total END),0) gross, COUNT(DISTINCT i.partner_id)::int customers
     FROM invoices i WHERE i.company_id=$1 AND i.direction='SALE' AND i.status='POSTED' AND i.date BETWEEN $2 AND $3 GROUP BY i.branch_id`, [companyId, from, to]);
  const cash = await t.rows(
    `SELECT e.branch_id, COALESCE(SUM(l.debit-l.credit),0) bal FROM journal_lines l JOIN accounts a ON a.id=l.account_id JOIN journal_entries e ON e.id=l.entry_id
     WHERE e.company_id=$1 AND e.status='POSTED' AND e.date <= $2 AND a.is_cash_bank GROUP BY e.branch_id`, [companyId, to]);
  const stock = await t.rows(
    `SELECT w.branch_id, COALESCE(SUM(sb.value),0) value FROM stock_balances sb JOIN warehouses w ON w.id=sb.warehouse_id WHERE sb.company_id=$1 GROUP BY w.branch_id`, [companyId]).catch(() => [] as any[]);
  const list = rows.map((r) => {
    const k = kpi.find((x) => x.branchId === r.id) || {};
    const netSales = r2(r.sales - r.returns);
    const gross = r2(netSales - r.cogs);
    const net = r2(gross + Number(r.otherIncome) - r.expenses);
    return {
      id: r.id, code: r.code, name: r.name, isMain: r.isMain,
      sales: r2(r.sales), returns: r2(r.returns), netSales, cogs: r2(r.cogs), gross, grossMargin: netSales ? r2((gross / netSales) * 100) : 0,
      otherIncome: r2(r.otherIncome), expenses: r2(r.expenses), net, netMargin: netSales ? r2((net / netSales) * 100) : 0,
      invoices: k.invoices || 0, posOrders: k.posOrders || 0, customers: k.customers || 0, avgTicket: k.invoices ? r2(Number(k.gross) / k.invoices) : 0,
      cash: r2(cash.find((x) => x.branchId === r.id)?.bal || 0), stock: r2(stock.find((x) => x.branchId === r.id)?.value || 0),
    };
  });
  const tot = (k: string) => r2(list.reduce((a, r: any) => a + Number(r[k] || 0), 0));
  const totals: any = {};
  for (const k of ["sales", "returns", "netSales", "cogs", "gross", "otherIncome", "expenses", "net", "invoices", "posOrders", "cash", "stock"]) totals[k] = tot(k);
  totals.grossMargin = totals.netSales ? r2((totals.gross / totals.netSales) * 100) : 0;
  totals.netMargin = totals.netSales ? r2((totals.net / totals.netSales) * 100) : 0;
  return { from, to, rows: list, totals };
}

export async function balanceSheet(t: Db, companyId: string, q: any) {
  const to = q.to && isDate(q.to) ? q.to : today();
  const rows = await balancesByType(t, companyId, "1900-01-01", to, q.branchId);
  const currentAssets = group(rows.filter((r) => r.type === "ASSET"), ["CASH", "BANK", "RECEIVABLE", "INVENTORY", "CURRENT_ASSET"], 1);
  const fixedAssets = group(rows.filter((r) => r.type === "ASSET"), ["FIXED_ASSET", "ACC_DEPRECIATION"], 1);
  const totalAssets = r2(currentAssets.total + fixedAssets.total);
  const currentLiab = group(rows.filter((r) => r.type === "LIABILITY"), ["PAYABLE", "TAX", "CURRENT_LIABILITY"], -1);
  const ltLiab = group(rows.filter((r) => r.type === "LIABILITY"), ["LONG_TERM_LIABILITY"], -1);
  const totalLiab = r2(currentLiab.total + ltLiab.total);
  const equity = group(rows.filter((r) => r.type === "EQUITY"), ["CAPITAL", "EQUITY", "RETAINED"], -1);
  // unclosed result (revenue - expense) up to date
  const result = r2(rows.filter((r) => r.type === "REVENUE" || r.type === "EXPENSE").reduce((a, r) => a - Number(r.bal), 0));
  const totalEquity = r2(equity.total + result);
  return { to, currentAssets, fixedAssets, totalAssets, currentLiab, ltLiab, totalLiab, equity, currentResult: result, totalEquity, totalLiabEquity: r2(totalLiab + totalEquity), balanced: Math.abs(totalAssets - (totalLiab + totalEquity)) < 0.005 };
}

/** Direct-method cash flow: movements on cash/bank accounts classified by counterpart. */
export async function cashFlow(t: Db, companyId: string, q: any) {
  const { from, to } = dateRange(q);
  const cfO: any[] = [companyId, from];
  const cfOB = branchCond(q, cfO);
  const opening = await t.one(
    `SELECT COALESCE(SUM(l.debit-l.credit),0) b FROM journal_lines l JOIN accounts a ON a.id=l.account_id JOIN journal_entries e ON e.id=l.entry_id
     WHERE a.company_id=$1 AND a.is_cash_bank AND e.status='POSTED' AND e.date < $2${cfOB}`, cfO);
  const cfP: any[] = [companyId, from, to];
  const cfB = branchCond(q, cfP);
  const rows = await t.rows(
    `WITH cash_entries AS (
       SELECT e.id, SUM(l.debit - l.credit) cash_delta FROM journal_entries e JOIN journal_lines l ON l.entry_id=e.id JOIN accounts a ON a.id=l.account_id
       WHERE e.company_id=$1 AND e.status='POSTED' AND e.date BETWEEN $2 AND $3${cfB} AND a.is_cash_bank GROUP BY e.id HAVING SUM(l.debit - l.credit) <> 0)
     SELECT a.subtype, a.type, SUM(l.credit - l.debit) amt
     FROM cash_entries ce JOIN journal_lines l ON l.entry_id=ce.id JOIN accounts a ON a.id=l.account_id
     WHERE NOT a.is_cash_bank GROUP BY a.subtype, a.type`,
    cfP,
  );
  const cls = (s: string, ty: string) => (["FIXED_ASSET", "ACC_DEPRECIATION"].includes(s) ? "investing" : ["CAPITAL", "EQUITY", "RETAINED", "LONG_TERM_LIABILITY"].includes(s) || ty === "EQUITY" ? "financing" : "operating");
  const out: any = { operating: [], investing: [], financing: [] };
  for (const r of rows) out[cls(r.subtype, r.type)].push({ name: SUBTYPE_AR[r.subtype] || r.subtype, amount: r2(r.amt) });
  const sumOf = (k: string) => r2(out[k].reduce((a: number, x: any) => a + x.amount, 0));
  const net = r2(sumOf("operating") + sumOf("investing") + sumOf("financing"));
  return { from, to, opening: r2(opening.b), operating: out.operating, investing: out.investing, financing: out.financing, totals: { operating: sumOf("operating"), investing: sumOf("investing"), financing: sumOf("financing") }, net, closing: r2(D(opening.b).plus(net)) };
}

export async function partnerStatement(t: Db, companyId: string, partnerId: string, q: any) {
  const { from, to } = dateRange(q);
  const partner = await t.one(`SELECT * FROM partners WHERE id=$1 AND company_id=$2`, [partnerId, companyId], "الطرف غير موجود");
  const role = q.role === "SUPPLIER" ? "SUPPLIER" : "CUSTOMER";
  const key = role === "CUSTOMER" ? "AR" : "AP";
  const sign = role === "CUSTOMER" ? 1 : -1; // customer balance = debit; supplier = credit
  const ob = await t.one(
    `SELECT COALESCE(SUM(l.debit-l.credit),0) b FROM journal_lines l JOIN accounts a ON a.id=l.account_id JOIN journal_entries e ON e.id=l.entry_id
     WHERE l.company_id=$1 AND l.partner_id=$2 AND a.system_key=$3 AND e.status='POSTED' AND e.date < $4${bLit(q)}`, [companyId, partnerId, key, from]);
  const lines = await t.rows(
    `SELECT e.id AS entry_id, e.number, e.date, e.type, e.memo, e.reference, e.source_type, e.source_id, l.debit, l.credit, l.description, b.name AS branch_name,
       i.number AS doc_number, i.kind AS doc_kind, i.due_date, i.currency AS doc_currency, i.fc_total AS doc_fc_total, CASE e.source_type WHEN 'INVOICE' THEN (SELECT number FROM invoices WHERE id=e.source_id) WHEN 'PAYMENT' THEN (SELECT number FROM payments WHERE id=e.source_id) WHEN 'EXPENSE' THEN (SELECT number FROM expenses WHERE id=e.source_id) END AS src_number, CASE WHEN e.source_type='PAYMENT' THEN (SELECT direction FROM payments WHERE id=e.source_id) END AS src_dir
     FROM journal_lines l JOIN accounts a ON a.id=l.account_id JOIN journal_entries e ON e.id=l.entry_id LEFT JOIN branches b ON b.id=e.branch_id
     LEFT JOIN invoices i ON e.source_type='INVOICE' AND i.id=e.source_id
     WHERE l.company_id=$1 AND l.partner_id=$2 AND a.system_key=$3 AND e.status='POSTED' AND e.date BETWEEN $4 AND $5${bLit(q)} ORDER BY e.date, e.created_at`, [companyId, partnerId, key, from, to]);
  let bal = D(ob.b).times(sign);
  let td = D(0), tc = D(0);
  // debit/credit keep their real ledger side (supplier invoice = credit, payment/return = debit);
  // only the running balance is expressed as "owed": debit−credit for customers, credit−debit for suppliers
  const rows = lines.map((l) => {
    const dr = Number(l.debit), cr = Number(l.credit);
    bal = bal.plus(D(dr).minus(cr).times(sign)); td = td.plus(dr); tc = tc.plus(cr);
    return { ...l, debit: dr, credit: cr, balance: r2(bal) };
  });
  // optional item detail for document rows (detailed statement)
  if (q.detail === "1" || q.detail === "true") {
    const ids = [...new Set(rows.filter((r) => r.sourceType === "INVOICE" && r.sourceId).map((r) => r.sourceId))];
    if (ids.length) {
      const items = await t.rows(`SELECT invoice_id, description, qty, unit_price, discount_pct, total FROM invoice_lines WHERE invoice_id = ANY($1::uuid[]) ORDER BY sort`, [ids]);
      const by = new Map<string, any[]>();
      for (const it of items) (by.get(it.invoiceId) || by.set(it.invoiceId, []).get(it.invoiceId)!).push(it);
      for (const r of rows as any[]) if (r.sourceType === "INVOICE") r.items = by.get(r.sourceId) || [];
    }
  }
  // open documents & ageing as of `to`
  const dir = role === "CUSTOMER" ? "SALE" : "PURCHASE";
  const open = await t.rows(
    `SELECT id, number, kind, date, due_date, total, amount_paid, total-amount_paid due, ($3::date - COALESCE(due_date, date)) days
     FROM invoices WHERE company_id=$1 AND partner_id=$2 AND direction=$4 AND status='POSTED' AND kind IN ('INVOICE','DEBIT_NOTE') AND total-amount_paid>0.001 AND date <= $3${q.branchId && UUID_RE.test(String(q.branchId)) ? ` AND branch_id='${q.branchId}'::uuid` : ""} ORDER BY date`,
    [companyId, partnerId, to, dir]);
  const ageing = { current: 0, d30: 0, d60: 0, d90: 0, d120: 0 } as Record<string, number>;
  for (const o of open) { const d = Number(o.days); const k = d <= 0 ? "current" : d <= 30 ? "d30" : d <= 60 ? "d60" : d <= 90 ? "d90" : "d120"; ageing[k] = r2(ageing[k] + Number(o.due)); }
  const overdue = r2(open.filter((o) => Number(o.days) > 0).reduce((a, o) => a + Number(o.due), 0));
  return { partner, role, from, to, opening: r2(D(ob.b).times(sign)), rows, closing: r2(bal), totalDebit: r2(td), totalCredit: r2(tc), open, ageing, overdue };
}

export async function aging(t: Db, companyId: string, q: any) {
  const asOf = q.to && isDate(q.to) ? q.to : today();
  const dir = q.role === "SUPPLIER" ? "PURCHASE" : "SALE";
  const rows = await t.rows(
    `SELECT i.partner_id, p.name, i.number, i.date, i.due_date, i.total, i.amount_paid, (i.total - i.amount_paid) due, ($2::date - COALESCE(i.due_date, i.date)) days
     FROM invoices i JOIN partners p ON p.id=i.partner_id
     WHERE i.company_id=$1 AND i.direction=$3 AND i.kind='INVOICE' AND i.status='POSTED' AND i.total - i.amount_paid > 0.001 AND i.date <= $2${q.branchId && UUID_RE.test(String(q.branchId)) ? ` AND i.branch_id='${q.branchId}'::uuid` : ""} ORDER BY p.name, i.date`,
    [companyId, asOf, dir],
  );
  const buckets = ["current", "d30", "d60", "d90", "d120"];
  const bucket = (d: number) => (d <= 0 ? "current" : d <= 30 ? "d30" : d <= 60 ? "d60" : d <= 90 ? "d90" : "d120");
  const byPartner = new Map<string, any>();
  for (const r of rows) {
    const p = byPartner.get(r.partnerId) || { partnerId: r.partnerId, name: r.name, current: 0, d30: 0, d60: 0, d90: 0, d120: 0, total: 0, invoices: [] };
    p[bucket(Number(r.days))] = r2(p[bucket(Number(r.days))] + Number(r.due));
    p.total = r2(p.total + Number(r.due));
    p.invoices.push({ number: r.number, date: r.date, dueDate: r.dueDate, due: r2(r.due), days: Number(r.days) });
    byPartner.set(r.partnerId, p);
  }
  const list = [...byPartner.values()];
  const totals: any = { total: r2(list.reduce((a, p) => a + p.total, 0)) };
  for (const b of buckets) totals[b] = r2(list.reduce((a, p) => a + p[b], 0));
  return { asOf, role: dir === "SALE" ? "CUSTOMER" : "SUPPLIER", rows: list, totals };
}

export async function inventoryValuation(t: Db, companyId: string, q: any) {
  const rows = await t.rows(
    `SELECT p.id, p.sku, p.name, p.unit, p.sale_price, p.reorder_level, c.name AS category, w.name AS warehouse, w.id AS warehouse_id, b.qty, b.value,
       CASE WHEN b.qty > 0 THEN b.value / b.qty ELSE 0 END avg_cost
     FROM stock_balances b JOIN products p ON p.id=b.product_id JOIN warehouses w ON w.id=b.warehouse_id LEFT JOIN product_categories c ON c.id=p.category_id
     WHERE b.company_id=$1 AND (b.qty <> 0 OR b.value <> 0) ${q.warehouseId ? "AND b.warehouse_id=$2" : ""}${q.branchId && UUID_RE.test(String(q.branchId)) ? ` AND w.branch_id='${q.branchId}'::uuid` : ""} ORDER BY p.sku`,
    q.warehouseId ? [companyId, q.warehouseId] : [companyId],
  );
  const gl = await t.one(`SELECT COALESCE(SUM(l.debit-l.credit),0) b FROM journal_lines l JOIN accounts a ON a.id=l.account_id JOIN journal_entries e ON e.id=l.entry_id WHERE a.company_id=$1 AND a.system_key='INVENTORY' AND e.status='POSTED'${bLit(q)}`, [companyId]);
  const total = r2(rows.reduce((a, r) => a + Number(r.value), 0));
  return { rows: rows.map((r) => ({ ...r, avgCost: r2(r.avgCost), value: r2(r.value), retail: r2(D(r.qty).times(r.salePrice)) })), total, glBalance: r2(gl.b), matches: Math.abs(total - Number(gl.b)) < 0.005 };
}

export async function stockCard(t: Db, companyId: string, productId: string, q: any) {
  const { from, to } = dateRange(q);
  const product = await t.one(`SELECT * FROM products WHERE id=$1 AND company_id=$2`, [productId, companyId], "الصنف غير موجود");
  const rows = await t.rows(
    `SELECT m.*, w.name AS warehouse FROM stock_moves m JOIN warehouses w ON w.id=m.warehouse_id WHERE m.company_id=$1 AND m.product_id=$2 AND m.date BETWEEN $3 AND $4 ORDER BY m.date, m.created_at`,
    [companyId, productId, from, to],
  );
  return { product, from, to, rows };
}

/** VAT return in the ZATCA form layout (boxes 1-15). */
export async function vatReturn(t: Db, companyId: string, q: any) {
  const { from, to } = dateRange(q);
  const sales = await t.rows(
    `SELECT l.tax_code, i.kind, SUM(l.net_amount) net, SUM(l.vat_amount) vat FROM invoice_lines l JOIN invoices i ON i.id=l.invoice_id
     WHERE i.company_id=$1 AND i.direction='SALE' AND i.status='POSTED' AND i.kind IN ('INVOICE','CREDIT_NOTE','DEBIT_NOTE') AND i.date BETWEEN $2 AND $3 GROUP BY l.tax_code, i.kind`,
    [companyId, from, to],
  );
  const purch = await t.rows(
    `SELECT l.tax_code, i.kind, SUM(l.net_amount) net, SUM(l.vat_amount) vat FROM invoice_lines l JOIN invoices i ON i.id=l.invoice_id
     WHERE i.company_id=$1 AND i.direction='PURCHASE' AND i.status='POSTED' AND i.kind IN ('INVOICE','CREDIT_NOTE','DEBIT_NOTE') AND i.date BETWEEN $2 AND $3 GROUP BY l.tax_code, i.kind`,
    [companyId, from, to],
  );
  const exp = await t.rows(`SELECT tax_code, SUM(amount) net, SUM(vat_amount) vat FROM expenses WHERE company_id=$1 AND status='POSTED' AND date BETWEEN $2 AND $3 GROUP BY tax_code`, [companyId, from, to]);
  // e-store platform commissions (Salla/Zid payouts) carry deductible input VAT
  const payoutFees = await t.rows(`SELECT 'S' tax_code, COALESCE(SUM(fees),0) net, COALESCE(SUM(fee_vat),0) vat FROM estore_payouts WHERE company_id=$1 AND status='POSTED' AND fee_vat > 0 AND date BETWEEN $2 AND $3`, [companyId, from, to]);
  exp.push(...payoutFees.filter((r) => Number(r.vat) > 0));
  // fees of card-terminal and platform settlements (clearing batches): the bank's / platform's tax invoice, deductible input VAT
  const clearingFees = await t.rows(`SELECT 'S' tax_code, COALESCE(SUM(fees),0) net, COALESCE(SUM(fee_vat),0) vat FROM clearing_batches WHERE company_id=$1 AND status='POSTED' AND fee_vat > 0 AND date BETWEEN $2 AND $3`, [companyId, from, to]);
  exp.push(...clearingFees.filter((r) => Number(r.vat) > 0));
  const assets = await t.rows(
    `SELECT COALESCE(SUM(l.debit - l.credit),0) vat FROM journal_lines l JOIN accounts a ON a.id=l.account_id JOIN journal_entries e ON e.id=l.entry_id
     WHERE a.company_id=$1 AND a.system_key='VAT_IN' AND e.type='ASSET' AND e.status='POSTED' AND e.date BETWEEN $2 AND $3`, [companyId, from, to]);
  // VAT on a payment or receipt recorded with an amortisation schedule or a lease payment (and on its reversal): standard-rated supply
  const amort = await t.one(
    `SELECT COALESCE(SUM(CASE WHEN a.system_key='VAT_IN' THEN l.debit-l.credit ELSE 0 END),0) vin, COALESCE(SUM(CASE WHEN a.system_key='VAT_OUT' THEN l.credit-l.debit ELSE 0 END),0) vout
     FROM journal_lines l JOIN accounts a ON a.id=l.account_id JOIN journal_entries e ON e.id=l.entry_id
     WHERE a.company_id=$1 AND a.system_key IN ('VAT_IN','VAT_OUT') AND e.source_type IN ('AMORTIZATION','LEASE') AND e.status='POSTED' AND e.date BETWEEN $2 AND $3`, [companyId, from, to]);
  if (Number(amort.vout)) sales.push({ taxCode: "S", kind: "INVOICE", net: r2(Number(amort.vout) / VAT_F), vat: Number(amort.vout) });
  if (Number(amort.vin)) exp.push({ taxCode: "S", net: r2(Number(amort.vin) / VAT_F), vat: Number(amort.vin) });
  // VAT charged when a fixed asset is sold (its disposal entry): a standard-rated supply
  const assetOut = await t.one(
    `SELECT COALESCE(SUM(l.credit - l.debit),0) v FROM journal_lines l JOIN accounts a ON a.id=l.account_id JOIN journal_entries e ON e.id=l.entry_id
     WHERE a.company_id=$1 AND a.system_key='VAT_OUT' AND e.type='ASSET' AND e.status='POSTED' AND e.date BETWEEN $2 AND $3`, [companyId, from, to]);
  if (Number(assetOut.v)) sales.push({ taxCode: "S", kind: "INVOICE", net: r2(Number(assetOut.v) / VAT_F), vat: Number(assetOut.v) });
  const sgn = (k: string) => (k === "CREDIT_NOTE" ? -1 : 1);
  const acc = (rows: any[], codes: string[]) => ({
    net: r2(rows.filter((r) => codes.includes(r.taxCode)).reduce((a, r) => a + Number(r.net) * sgn(r.kind || "INVOICE"), 0)),
    vat: r2(rows.filter((r) => codes.includes(r.taxCode)).reduce((a, r) => a + Number(r.vat) * sgn(r.kind || "INVOICE"), 0)),
  });
  const s = acc(sales, ["S"]), sz = acc(sales, ["Z"]), sx = acc(sales, ["X"]), se = acc(sales, ["E"]);
  const p = acc([...purch, ...exp], ["S"]), pim = acc([...purch, ...exp], ["IM"]), prc = acc([...purch, ...exp], ["RC"]), pz = acc([...purch, ...exp], ["Z", "E"]);
  const rcVat = r2(prc.net * VAT_F);
  const assetVat = r2(assets[0]?.vat || 0);
  const boxes = IS_EG ? [
    { no: 1, label: `مبيعات محلية خاضعة للسعر العام ${VAT_RATE}%`, net: s.net, vat: s.vat },
    { no: 3, label: "مبيعات محلية خاضعة لسعر الصفر", net: sz.net, vat: 0 },
    { no: 4, label: "صادرات (سعر صفر)", net: sx.net, vat: 0 },
    { no: 5, label: "مبيعات معفاة (الجدول المرفق بالقانون 67 لسنة 2016)", net: se.net, vat: 0 },
    { no: 6, label: "إجمالي المبيعات وضريبة المخرجات", net: r2(s.net + sz.net + sx.net + se.net), vat: s.vat, total: true },
    { no: 7, label: `مشتريات محلية خاضعة ${VAT_RATE}% (سلع وخدمات وآلات ومعدات)`, net: r2(p.net + assetVat / VAT_F), vat: r2(p.vat + assetVat) },
    { no: 8, label: "واردات سلع (ضريبة مسددة للجمارك)", net: pim.net, vat: pim.vat },
    { no: 9, label: "خدمات مستوردة من الخارج (يحاسب عليها المتلقي)", net: prc.net, vat: rcVat },
    { no: 10, label: "مشتريات معفاة / غير خاضعة", net: pz.net, vat: 0 },
    { no: 11, label: "إجمالي المشتريات والضريبة القابلة للخصم", net: r2(p.net + assetVat / VAT_F + pim.net + prc.net + pz.net), vat: r2(p.vat + assetVat + pim.vat + rcVat), total: true },
  ] : [
    { no: 1, label: `المبيعات الخاضعة للنسبة الأساسية ${VAT_RATE}%`, net: s.net, vat: s.vat },
    { no: 2, label: "المبيعات للمواطنين (الخدمات الصحية والتعليم الخاص والمسكن الأول)", net: 0, vat: 0 },
    { no: 3, label: "المبيعات المحلية الخاضعة لنسبة الصفر", net: sz.net, vat: 0 },
    { no: 4, label: "الصادرات", net: sx.net, vat: 0 },
    { no: 5, label: "المبيعات المعفاة", net: se.net, vat: 0 },
    { no: 6, label: "إجمالي المبيعات", net: r2(s.net + sz.net + sx.net + se.net), vat: s.vat, total: true },
    { no: 7, label: `المشتريات الخاضعة للنسبة الأساسية ${VAT_RATE}%`, net: r2(p.net + assetVat / VAT_F), vat: r2(p.vat + assetVat) },
    { no: 8, label: "الواردات الخاضعة للضريبة المدفوعة بالجمارك", net: pim.net, vat: pim.vat },
    { no: 9, label: "الواردات الخاضعة للضريبة (آلية الاحتساب العكسي)", net: prc.net, vat: rcVat },
    { no: 10, label: "المشتريات الخاضعة لنسبة الصفر / المعفاة", net: pz.net, vat: 0 },
    { no: 11, label: "إجمالي المشتريات", net: r2(p.net + assetVat / VAT_F + pim.net + prc.net + pz.net), vat: r2(p.vat + assetVat + pim.vat + rcVat), total: true },
  ];
  const outputVat = r2(s.vat + rcVat);
  const inputVat = r2(p.vat + assetVat + pim.vat + rcVat);
  const net = r2(outputVat - inputVat);
  const gl = await t.rows(
    `SELECT a.system_key, COALESCE(SUM(l.credit - l.debit),0) bal FROM journal_lines l JOIN accounts a ON a.id=l.account_id JOIN journal_entries e ON e.id=l.entry_id
     WHERE a.company_id=$1 AND a.system_key IN ('VAT_OUT','VAT_IN') AND e.status='POSTED' AND e.date BETWEEN $2 AND $3 AND e.type <> 'VAT_SETTLEMENT' GROUP BY a.system_key`,
    [companyId, from, to],
  );
  const glOut = r2(gl.find((g) => g.systemKey === "VAT_OUT")?.bal || 0);
  const glIn = r2(-(gl.find((g) => g.systemKey === "VAT_IN")?.bal || 0));
  return { from, to, boxes, outputVat, inputVat, net, glOutputVat: glOut, glInputVat: glIn, reconciled: Math.abs(glOut - outputVat) < 0.01 && Math.abs(glIn - inputVat) < 0.01 };
}

export async function integrity(t: Db, companyId: string) {
  const checks: { name: string; ok: boolean; a: number; b: number; note?: string }[] = [];
  const tb = await trialBalance(t, companyId, {});
  checks.push({ name: "ميزان المراجعة متوازن (مدين = دائن)", ok: tb.balanced, a: tb.totals.debit, b: tb.totals.credit });
  const bs = await balanceSheet(t, companyId, {});
  checks.push({ name: "الميزانية العمومية متوازنة (الأصول = الخصوم + حقوق الملكية)", ok: bs.balanced, a: bs.totalAssets, b: bs.totalLiabEquity });
  const unb = await t.one(`SELECT COUNT(*)::int c FROM (SELECT e.id FROM journal_entries e JOIN journal_lines l ON l.entry_id=e.id WHERE e.company_id=$1 AND e.status='POSTED' GROUP BY e.id HAVING SUM(l.debit)<>SUM(l.credit)) x`, [companyId]);
  checks.push({ name: "لا توجد قيود غير متوازنة", ok: unb.c === 0, a: unb.c, b: 0 });
  const arGl = await t.one(`SELECT COALESCE(SUM(l.debit-l.credit),0) b FROM journal_lines l JOIN accounts a ON a.id=l.account_id JOIN journal_entries e ON e.id=l.entry_id WHERE a.company_id=$1 AND a.system_key='AR' AND e.status='POSTED'`, [companyId]);
  const arDocs = await t.one(`SELECT COALESCE(SUM(CASE WHEN kind='CREDIT_NOTE' THEN -(total-amount_paid) ELSE total-amount_paid END),0) b FROM invoices WHERE company_id=$1 AND direction='SALE' AND status='POSTED' AND kind IN ('INVOICE','CREDIT_NOTE','DEBIT_NOTE')`, [companyId]);
  const arUnalloc = await t.one(`SELECT COALESCE(SUM(amount-allocated),0) b FROM payments WHERE company_id=$1 AND direction='IN' AND status='POSTED'`, [companyId]);
  const arOpen = await t.one(`SELECT COALESCE(SUM(l.debit-l.credit),0) b FROM journal_lines l JOIN accounts a ON a.id=l.account_id JOIN journal_entries e ON e.id=l.entry_id WHERE a.company_id=$1 AND a.system_key='AR' AND e.status='POSTED' AND e.source_type='PARTNER_OPENING'`, [companyId]);
  const apOpen = await t.one(`SELECT COALESCE(SUM(l.credit-l.debit),0) b FROM journal_lines l JOIN accounts a ON a.id=l.account_id JOIN journal_entries e ON e.id=l.entry_id WHERE a.company_id=$1 AND a.system_key='AP' AND e.status='POSTED' AND e.source_type='PARTNER_OPENING'`, [companyId]);
  checks.push({ name: "رصيد حساب العملاء = أرصدة فواتير العملاء المفتوحة + الأرصدة الافتتاحية − دفعات غير مخصصة", ok: Math.abs(Number(arGl.b) - (Number(arDocs.b) + Number(arOpen.b) - Number(arUnalloc.b))) < 0.01, a: r2(arGl.b), b: r2(Number(arDocs.b) + Number(arOpen.b) - Number(arUnalloc.b)) });
  const apGl = await t.one(`SELECT COALESCE(SUM(l.credit-l.debit),0) b FROM journal_lines l JOIN accounts a ON a.id=l.account_id JOIN journal_entries e ON e.id=l.entry_id WHERE a.company_id=$1 AND a.system_key='AP' AND e.status='POSTED'`, [companyId]);
  const apDocs = await t.one(`SELECT COALESCE(SUM(CASE WHEN kind='CREDIT_NOTE' THEN -(total-amount_paid) ELSE total-amount_paid END),0) b FROM invoices WHERE company_id=$1 AND direction='PURCHASE' AND status='POSTED' AND kind IN ('INVOICE','CREDIT_NOTE','DEBIT_NOTE')`, [companyId]);
  const apExp = await t.one(`SELECT COALESCE(SUM(total),0) b FROM expenses WHERE company_id=$1 AND status='POSTED' AND pay_account_id IS NULL`, [companyId]);
  const apUnalloc = await t.one(`SELECT COALESCE(SUM(amount-allocated),0) b FROM payments WHERE company_id=$1 AND direction='OUT' AND status='POSTED'`, [companyId]);
  const apAssets = await t.one(`SELECT COALESCE(SUM(l.credit),0) b FROM journal_lines l JOIN accounts a ON a.id=l.account_id JOIN journal_entries e ON e.id=l.entry_id WHERE a.company_id=$1 AND a.system_key='AP' AND e.type='ASSET' AND e.status='POSTED'`, [companyId]);
  checks.push({ name: "رصيد حساب الموردين = فواتير المشتريات المفتوحة + الأرصدة الافتتاحية + مصروفات آجلة + أصول آجلة − دفعات غير مخصصة", ok: Math.abs(Number(apGl.b) - (Number(apDocs.b) + Number(apOpen.b) + Number(apExp.b) + Number(apAssets.b) - Number(apUnalloc.b))) < 0.01, a: r2(apGl.b), b: r2(Number(apDocs.b) + Number(apOpen.b) + Number(apExp.b) + Number(apAssets.b) - Number(apUnalloc.b)), note: "المصروفات الآجلة تُسدد بسندات صرف للمورد" });
  const inv = await inventoryValuation(t, companyId, {});
  checks.push({ name: "قيمة المخزون الفعلية = رصيد حساب المخزون", ok: inv.matches, a: inv.total, b: inv.glBalance });
  const vat = await vatReturn(t, companyId, {});
  checks.push({ name: "ضريبة المخرجات في المستندات = حساب ضريبة المخرجات", ok: Math.abs(vat.outputVat - vat.glOutputVat) < 0.01, a: vat.outputVat, b: vat.glOutputVat });
  checks.push({ name: "ضريبة المدخلات في المستندات = حساب ضريبة المدخلات", ok: Math.abs(vat.inputVat - vat.glInputVat) < 0.01, a: vat.inputVat, b: vat.glInputVat });
  const fa = await t.one(`SELECT COALESCE(SUM(cost),0) c, COALESCE(SUM(accumulated),0) d FROM fixed_assets WHERE company_id=$1 AND status<>'DISPOSED'`, [companyId]);
  const faGl = await t.one(`SELECT COALESCE(SUM(CASE WHEN a.subtype='FIXED_ASSET' AND a.system_key IS DISTINCT FROM 'ROU_ASSET' THEN l.debit-l.credit END),0) c, COALESCE(SUM(CASE WHEN a.subtype='ACC_DEPRECIATION' AND a.system_key IS DISTINCT FROM 'ROU_ACC_DEP' THEN l.credit-l.debit END),0) d FROM journal_lines l JOIN accounts a ON a.id=l.account_id JOIN journal_entries e ON e.id=l.entry_id WHERE a.company_id=$1 AND e.status='POSTED'`, [companyId]);
  checks.push({ name: "سجل الأصول الثابتة = حسابات الأصول الثابتة", ok: Math.abs(Number(fa.c) - Number(faGl.c)) < 0.01, a: r2(fa.c), b: r2(faGl.c) });
  checks.push({ name: "مجمع الإهلاك في السجل = حساب مجمع الإهلاك", ok: Math.abs(Number(fa.d) - Number(faGl.d)) < 0.01, a: r2(fa.d), b: r2(faGl.d) });
  // leases: the register (opening measurement + posted interest − payments; cost − posted depreciation) against the accounts
  const lsAny = await t.maybe(`SELECT 1 FROM leases WHERE company_id=$1 LIMIT 1`, [companyId]);
  if (lsAny) {
    const reg = await t.one(`SELECT COALESCE(SUM(l.liability0 + COALESCE(p.i,0) - COALESCE(p.p,0)) FILTER (WHERE l.status='ACTIVE'),0) liab, COALESCE(SUM(l.rou_cost - COALESCE(p.d,0)) FILTER (WHERE l.status='ACTIVE'),0) nbv
        FROM leases l LEFT JOIN (SELECT lease_id, SUM(interest) i, SUM(payment) p, SUM(depreciation) d FROM lease_posts GROUP BY 1) p ON p.lease_id=l.id WHERE l.company_id=$1`, [companyId]);
    const gl = await t.one(`SELECT COALESCE(SUM(CASE WHEN a.system_key='LEASE_LIABILITY' THEN l.credit-l.debit END),0) liab, COALESCE(SUM(CASE WHEN a.system_key IN ('ROU_ASSET','ROU_ACC_DEP') THEN l.debit-l.credit END),0) nbv
        FROM journal_lines l JOIN accounts a ON a.id=l.account_id JOIN journal_entries e ON e.id=l.entry_id WHERE a.company_id=$1 AND e.status='POSTED' AND a.system_key IN ('LEASE_LIABILITY','ROU_ASSET','ROU_ACC_DEP')`, [companyId]);
    checks.push({ name: "التزامات الإيجار في سجل العقود = حساب التزامات عقود الإيجار", ok: Math.abs(Number(reg.liab) - Number(gl.liab)) < 0.01, a: r2(reg.liab), b: r2(gl.liab) });
    checks.push({ name: "صافي أصول حق الاستخدام في سجل العقود = حساباتها", ok: Math.abs(Number(reg.nbv) - Number(gl.nbv)) < 0.01, a: r2(reg.nbv), b: r2(gl.nbv) });
  }
  const prov = await provisionTotals(t, companyId);
  const provGl = await t.rows(`SELECT a.system_key k, COALESCE(SUM(l.credit-l.debit),0) b FROM journal_lines l JOIN accounts a ON a.id=l.account_id JOIN journal_entries e ON e.id=l.entry_id WHERE a.company_id=$1 AND a.system_key IN ('EOSB_PROVISION','LEAVE_PROVISION','EMP_ADVANCES') AND e.status='POSTED' GROUP BY 1`, [companyId]);
  const g = (k: string) => r2(provGl.find((x) => x.k === k)?.b || 0);
  checks.push({ name: "سجل مخصص نهاية الخدمة للموظفين = حساب مخصص نهاية الخدمة", ok: Math.abs(prov.EOSB - g("EOSB_PROVISION")) < 0.01, a: prov.EOSB, b: g("EOSB_PROVISION") });
  checks.push({ name: "سجل مخصص الإجازات للموظفين = حساب مخصص الإجازات", ok: Math.abs(prov.LEAVE - g("LEAVE_PROVISION")) < 0.01, a: prov.LEAVE, b: g("LEAVE_PROVISION") });
  const loans = await t.one(`SELECT COALESCE(SUM(amount-paid),0) b FROM employee_loans WHERE company_id=$1 AND status='ACTIVE'`, [companyId]);
  checks.push({ name: "سلف الموظفين القائمة = حساب سلف وعهد الموظفين", ok: Math.abs(Number(loans.b) + g("EMP_ADVANCES")) < 0.01, a: r2(loans.b), b: r2(-g("EMP_ADVANCES")), note: "العهد النقدية المسجلة يدوياً على نفس الحساب تظهر كفرق" });
  const lots = await t.one(`SELECT COALESCE(SUM(b.qty),0) s, COALESCE((SELECT SUM(l.qty) FROM stock_lots l JOIN products p2 ON p2.id=l.product_id WHERE l.company_id=$1 AND p2.track_lots),0) l FROM stock_balances b JOIN products p ON p.id=b.product_id WHERE b.company_id=$1 AND p.track_lots`, [companyId]);
  checks.push({ name: "أرصدة الدفعات (Lots) = كميات المخزون للأصناف المتتبعة", ok: Math.abs(Number(lots.s) - Number(lots.l)) < 0.001, a: r2(lots.l), b: r2(lots.s) });
  const br = await t.one(
    `SELECT (SELECT COUNT(*)::int FROM journal_entries WHERE company_id=$1 AND branch_id IS NULL) unassigned,
       COALESCE((SELECT SUM(l.debit-l.credit) FROM journal_lines l JOIN accounts a ON a.id=l.account_id JOIN journal_entries e ON e.id=l.entry_id WHERE a.company_id=$1 AND a.system_key='INTER_BRANCH' AND e.status='POSTED'),0) inter`, [companyId]);
  checks.push({ name: "كل القيود موزعة على فروع وجاري الفروع متوازن على مستوى المنشأة", ok: br.unassigned === 0 && Math.abs(Number(br.inter)) < 0.01, a: br.unassigned, b: r2(br.inter), note: "a = قيود بلا فرع، b = رصيد جاري الفروع (يجب أن يكون صفراً)" });
  // associations: only for companies that use them, so the core program's check count is unchanged elsewhere
  const assocUse = await t.one(`SELECT EXISTS(SELECT 1 FROM charity_receipts WHERE company_id=$1) OR EXISTS(SELECT 1 FROM charity_disbursements WHERE company_id=$1) OR EXISTS(SELECT 1 FROM assoc_share_txns WHERE company_id=$1) AS used, EXISTS(SELECT 1 FROM assoc_share_txns WHERE company_id=$1) OR EXISTS(SELECT 1 FROM assoc_distributions WHERE company_id=$1) AS coop`, [companyId]);
  if (assocUse.used) {
    const { voucherRegister, assocChecks } = require("./assoc") as typeof import("./assoc");
    const vr = await voucherRegister(t, companyId, { from: "1900-01-01", to: "2999-12-31" });
    checks.push({ name: "كل سندات البرنامج المحاسبي والجمعية مرحّلة بقيود تطابق مبالغها", ok: vr.mismatches === 0, a: vr.mismatches, b: 0, note: "a = سندات بلا قيد مرحّل أو بقيد يخالف مبلغها" });
    if (assocUse.coop) for (const c of await assocChecks(t, companyId)) checks.push({ name: c.name, ok: c.ok, a: c.actual, b: c.expected });
  }
  const wip = await wipCheck(t, companyId);
  const dep = await depositCheck(t, companyId);
  if (dep) checks.push({ name: "تأمينات المستأجرين في عقود الإيجار = حساب التأمينات المستلمة", ok: Math.abs(dep.held - dep.ledger) < 0.01, a: dep.held, b: dep.ledger });
  if (wip) checks.push({ name: "إنتاج تحت التشغيل في أوامر التصنيع المفتوحة = حساب إنتاج تحت التشغيل", ok: Math.abs(wip.orders - wip.ledger) < 0.01, a: wip.orders, b: wip.ledger });
  for (const c of await retentionCheck(t, companyId)) checks.push({ name: c.name, ok: Math.abs(c.a - c.b) < 0.01, a: c.a, b: c.b });
  return { ok: checks.every((c) => c.ok), checks };
}

export async function dashboard(t: Db, companyId: string, branchId?: string | null) {
  // optional branch scope (validated uuid → inlined literal)
  const B = branchId && UUID_RE.test(branchId) ? `'${branchId}'::uuid` : null;
  const IB = B ? ` AND branch_id=${B}` : "";            // invoices (unaliased)
  const IIB = B ? ` AND i.branch_id=${B}` : "";         // invoices i
  const EB = B ? ` AND e.branch_id=${B}` : "";          // journal_entries e
  const WB = B ? ` AND warehouse_id IN (SELECT id FROM warehouses WHERE branch_id=${B})` : "";
  const td = today();
  const month = td.slice(0, 7) + "-01";
  const kpi = async (sql: string, params: any[]) => Number((await t.one(sql, params)).v || 0);
  // one pass over the month's invoices and one over the ledger balances the home screen needs (they were eight queries)
  const [inv, led, expMonth] = await Promise.all([
    t.one(`SELECT COALESCE(SUM(CASE WHEN kind='CREDIT_NOTE' THEN -total ELSE total END) FILTER (WHERE direction='SALE'),0) sales_month,
        COALESCE(SUM(CASE WHEN kind='CREDIT_NOTE' THEN -total ELSE total END) FILTER (WHERE direction='SALE' AND date = $3),0) sales_today,
        COALESCE(SUM(CASE WHEN kind='CREDIT_NOTE' THEN -total ELSE total END) FILTER (WHERE direction='PURCHASE'),0) purch_month
      FROM invoices WHERE company_id=$1 AND status='POSTED' AND kind IN ('INVOICE','CREDIT_NOTE') AND date >= $2${IB}`, [companyId, month, td]),
    t.rows(`SELECT a.id, a.code, a.name_ar, a.system_key, a.is_cash_bank, COALESCE(SUM(l.debit-l.credit),0) bal FROM accounts a LEFT JOIN journal_lines l ON l.account_id=a.id LEFT JOIN journal_entries e ON e.id=l.entry_id
      WHERE a.company_id=$1 AND NOT a.is_group AND (a.is_cash_bank OR a.system_key IN ('AR','AP','VAT_OUT','VAT_IN')) AND (l.id IS NULL OR (e.status='POSTED'${EB})) GROUP BY a.id ORDER BY a.code`, [companyId]),
    kpi(`SELECT COALESCE(SUM(total),0) v FROM expenses x WHERE company_id=$1 AND status='POSTED' AND date >= $2${B ? ` AND EXISTS (SELECT 1 FROM journal_entries e WHERE e.id=x.journal_id${EB})` : ""}`, [companyId, month]),
  ]);
  const salesMonth = Number(inv.salesMonth), salesToday = Number(inv.salesToday), purchMonth = Number(inv.purchMonth);
  const keyBal = (k: string) => led.filter((a: any) => a.systemKey === k).reduce((s: number, a: any) => s + Number(a.bal), 0);
  const ar = keyBal("AR"), ap = -keyBal("AP"), vatOut = -keyBal("VAT_OUT"), vatIn = keyBal("VAT_IN");
  const cash = led.filter((a: any) => a.isCashBank).map((a: any) => ({ code: a.code, nameAr: a.nameAr, bal: a.bal }));
  const inventoryP = kpi(`SELECT COALESCE(SUM(value),0) v FROM stock_balances WHERE company_id=$1${WB}`, [companyId]);
  const start12 = addDays(month, -335).slice(0, 7) + "-01";
  const trendP = t.rows(
    `SELECT to_char(date,'YYYY-MM') m,
       SUM(CASE WHEN direction='SALE' THEN CASE WHEN kind='CREDIT_NOTE' THEN -total ELSE total END ELSE 0 END) sales,
       SUM(CASE WHEN direction='PURCHASE' THEN CASE WHEN kind='CREDIT_NOTE' THEN -total ELSE total END ELSE 0 END) purchases
     FROM invoices WHERE company_id=$1 AND status='POSTED' AND kind IN ('INVOICE','CREDIT_NOTE') AND date >= $2${IB} GROUP BY 1 ORDER BY 1`, [companyId, start12]);
  const pnlP = t.rows(
    `SELECT to_char(e.date,'YYYY-MM') m, SUM(CASE WHEN a.type='REVENUE' THEN l.credit-l.debit ELSE 0 END) revenue, SUM(CASE WHEN a.type='EXPENSE' THEN l.debit-l.credit ELSE 0 END) expense
     FROM journal_lines l JOIN accounts a ON a.id=l.account_id JOIN journal_entries e ON e.id=l.entry_id WHERE a.company_id=$1 AND e.status='POSTED' AND e.type<>'CLOSING' AND e.date >= $2${EB} GROUP BY 1 ORDER BY 1`, [companyId, start12]);
  const topProductsP = t.rows(
    `SELECT p.name, SUM(l.qty * l.factor) qty, SUM(l.net_amount) net FROM invoice_lines l JOIN invoices i ON i.id=l.invoice_id JOIN products p ON p.id=l.product_id
     WHERE i.company_id=$1 AND i.direction='SALE' AND i.kind='INVOICE' AND i.status='POSTED' AND i.date >= $2${IIB} GROUP BY p.id ORDER BY net DESC LIMIT 8`, [companyId, addDays(td, -90)]);
  const topCustomersP = t.rows(
    `SELECT p.name, SUM(i.total) total FROM invoices i JOIN partners p ON p.id=i.partner_id WHERE i.company_id=$1 AND i.direction='SALE' AND i.kind='INVOICE' AND i.status='POSTED' AND i.date >= $2${IIB} GROUP BY p.id ORDER BY total DESC LIMIT 8`, [companyId, addDays(td, -90)]);
  const lowStockP = t.rows(`SELECT p.sku, p.name, p.reorder_level, COALESCE(SUM(b.qty),0) qty FROM products p LEFT JOIN stock_balances b ON b.product_id=p.id${B ? ` AND b.warehouse_id IN (SELECT id FROM warehouses WHERE branch_id=${B})` : ""} WHERE p.company_id=$1 AND p.type='STOCK' AND p.is_active GROUP BY p.id HAVING COALESCE(SUM(b.qty),0) <= p.reorder_level ORDER BY qty LIMIT 10`, [companyId]);
  const overdueP = t.rows(`SELECT i.number, p.name, i.due_date, i.total-i.amount_paid due FROM invoices i JOIN partners p ON p.id=i.partner_id WHERE i.company_id=$1 AND i.direction='SALE' AND i.kind='INVOICE' AND i.status='POSTED' AND i.total-i.amount_paid>0.001 AND i.due_date < $2${IIB} ORDER BY i.due_date LIMIT 10`, [companyId, td]);
  const recentP = t.rows(`SELECT id, number, kind, direction, partner_name, total, date, status, payment_status FROM invoices WHERE company_id=$1 AND status='POSTED'${IB} ORDER BY created_at DESC LIMIT 8`, [companyId]);
  const openSessionP = t.maybe(`SELECT number, user_name, opened_at, cash_sales, card_sales, orders_count FROM pos_sessions WHERE company_id=$1 AND status='OPEN'${WB} ORDER BY opened_at DESC LIMIT 1`, [companyId]);
  const zatcaP = t.rows(`SELECT zatca_status s, COUNT(*)::int c FROM invoices WHERE company_id=$1 AND direction='SALE' AND status='POSTED' AND zatca_status IS NOT NULL${IB} GROUP BY 1`, [companyId]);
  const alertsP = B ? Promise.resolve({ items: [], vat: { filed: true } } as any) : accountantAlerts(t, companyId, td);
  const [inventory, trend, pnl, topProducts, topCustomers, lowStock, overdue, recent, openSession, zatca, alerts] = await Promise.all([inventoryP, trendP, pnlP, topProductsP, topCustomersP, lowStockP, overdueP, recentP, openSessionP, zatcaP, alertsP]);
  return { alerts, salesMonth: r2(salesMonth), salesToday: r2(salesToday), purchMonth: r2(purchMonth), expMonth: r2(expMonth), ar: r2(ar), ap: r2(ap), cash: cash.map((c) => ({ ...c, bal: r2(c.bal) })), cashTotal: r2(cash.reduce((a, c) => a + Number(c.bal), 0)), vatDue: r2(vatOut - vatIn), inventory: r2(inventory), trend, pnl: pnl.map((p) => ({ ...p, revenue: r2(p.revenue), expense: r2(p.expense), profit: r2(p.revenue - p.expense) })), topProducts, topCustomers, lowStock, overdue, recent, openSession, zatca };
}

/** Things an accountant should act on today. */
export async function accountantAlerts(t: Db, companyId: string, td: string) {
  const co = await t.one(`SELECT vat_period, plan, subscription_ends_at, created_at FROM companies WHERE id=$1`, [companyId]);
  const n = async (sql: string, params: any[]) => (await t.one(sql, params));
  const drafts = await n(`SELECT COUNT(*)::int c, COALESCE(SUM(total),0) v FROM invoices WHERE company_id=$1 AND status='DRAFT' AND kind IN ('INVOICE','CREDIT_NOTE','DEBIT_NOTE')`, [companyId]);
  const overdue = await n(`SELECT COUNT(*)::int c, COALESCE(SUM(total-amount_paid),0) v FROM invoices WHERE company_id=$1 AND direction='SALE' AND kind='INVOICE' AND status='POSTED' AND total-amount_paid>0.001 AND due_date < $2`, [companyId, td]);
  const payables = await n(`SELECT COUNT(*)::int c, COALESCE(SUM(total-amount_paid),0) v FROM invoices WHERE company_id=$1 AND direction='PURCHASE' AND kind='INVOICE' AND status='POSTED' AND total-amount_paid>0.001 AND due_date <= $2`, [companyId, addDays(td, 7)]);
  const lowStock = await n(`SELECT COUNT(*)::int c FROM (SELECT p.id FROM products p LEFT JOIN stock_balances b ON b.product_id=p.id WHERE p.company_id=$1 AND p.type='STOCK' AND p.is_active GROUP BY p.id HAVING COALESCE(SUM(b.qty),0) <= p.reorder_level) x`, [companyId]);
  const zatcaPending = await n(`SELECT COUNT(*)::int c FROM invoices WHERE company_id=$1 AND status='POSTED' AND zatca_status IN ('PENDING','FAILED','REJECTED')`, [companyId]);
  const cheques = await n(`SELECT COUNT(*)::int c, COALESCE(SUM(amount),0) v FROM cheques WHERE company_id=$1 AND status IN ('PENDING','DEPOSITED') AND due_date <= $2`, [companyId, addDays(td, 7)]);
  const staleSessions = await n(`SELECT COUNT(*)::int c FROM pos_sessions WHERE company_id=$1 AND status='OPEN' AND opened_at < now() - interval '20 hours'`, [companyId]);
  const payroll = await n(`SELECT COUNT(*)::int c FROM payroll_runs WHERE company_id=$1 AND period=$2`, [companyId, td.slice(0, 7)]);
  const emps = await n(`SELECT COUNT(*)::int c FROM employees WHERE company_id=$1 AND is_active`, [companyId]);
  // next VAT return: last completed period (month or quarter) not yet filed
  const monthly = co.vatPeriod === "MONTHLY";
  const m = Number(td.slice(5, 7)), y = Number(td.slice(0, 4));
  const endMonth = monthly ? (m === 1 ? 12 : m - 1) : (Math.ceil(m / 3) - 1) * 3 || 12;
  const endYear = endMonth > m || (monthly ? m === 1 : m <= 3) ? y - 1 : y;
  const periodTo = monthEnd(`${endYear}-${String(endMonth).padStart(2, "0")}-01`);
  const periodFrom = monthly ? periodTo.slice(0, 8) + "01" : `${endYear}-${String(endMonth - 2).padStart(2, "0")}-01`;
  const dueDate = monthEnd(addDays(periodTo, 1));
  const filed = await t.maybe(`SELECT id FROM vat_returns WHERE company_id=$1 AND period_to >= $2`, [companyId, periodTo]);
  // a period before the establishment started (no posted entry in it) has no return to file
  const vatActive = !!(await t.maybe(`SELECT 1 FROM journal_entries WHERE company_id=$1 AND status='POSTED' AND date BETWEEN $2 AND $3 LIMIT 1`, [companyId, periodFrom, periodTo]));
  const daysToVat = Math.round((Date.parse(dueDate) - Date.parse(td)) / 86400000);
  const items: { level: "err" | "warn" | "info"; text: string; to: string; count?: number }[] = [];
  if (!filed && vatActive) items.push({ level: daysToVat < 0 ? "err" : daysToVat <= 15 ? "warn" : "info", text: `إقرار ضريبة القيمة المضافة عن الفترة ${periodFrom} — ${periodTo} ${daysToVat < 0 ? `متأخر ${-daysToVat} يوم` : `مستحق خلال ${daysToVat} يوم (${dueDate})`}`, to: "/vat" });
  if (overdue.c) items.push({ level: "err", text: `${overdue.c} فاتورة مبيعات متأخرة السداد بإجمالي ${r2(overdue.v).toLocaleString("en-US", { minimumFractionDigits: 2 })} ${CFG.currencySymbol}`, to: "/reports/aging", count: overdue.c });
  if (payables.c) items.push({ level: "warn", text: `${payables.c} فاتورة موردين تستحق خلال 7 أيام بإجمالي ${r2(payables.v).toLocaleString("en-US", { minimumFractionDigits: 2 })} ${CFG.currencySymbol}`, to: "/purchases/invoices", count: payables.c });
  if (cheques.c) items.push({ level: "warn", text: `${cheques.c} شيك يستحق خلال 7 أيام (${r2(cheques.v).toLocaleString("en-US", { minimumFractionDigits: 2 })} ${CFG.currencySymbol})`, to: "/cheques", count: cheques.c });
  if (drafts.c) items.push({ level: "info", text: `${drafts.c} مستند غير مرحّل (مسودات) بقيمة ${r2(drafts.v).toLocaleString("en-US", { minimumFractionDigits: 2 })} ${CFG.currencySymbol}`, to: "/sales/invoices", count: drafts.c });
  if (IS_EG) {
    const eta = await n(`SELECT COUNT(*)::int c FROM invoices WHERE company_id=$1 AND status='POSTED' AND eta_status IN ('PENDING','NOT_CONFIGURED','NEEDS_SIGNATURE','INVALID','REJECTED')`, [companyId]);
    if (eta.c) items.push({ level: "warn", text: `${eta.c} مستند لم يُقبل بعد في منظومة الفاتورة/الإيصال الإلكتروني`, to: "/eta", count: eta.c });
  }
  if (!IS_EG && zatcaPending.c) items.push({ level: "warn", text: `${zatcaPending.c} فاتورة لم تُرسل أو رُفضت في منصة فاتورة`, to: "/zatca", count: zatcaPending.c });
  const exp = await n(`SELECT COUNT(*) FILTER (WHERE expiry_date < $2)::int expired, COUNT(*) FILTER (WHERE expiry_date BETWEEN $2 AND $3)::int soon FROM stock_lots WHERE company_id=$1 AND qty > 0`, [companyId, td, addDays(td, 30)]);
  if (exp.expired) items.push({ level: "err", text: `${exp.expired} دفعة منتهية الصلاحية ما زالت في المخزون — أتلفها أو أرجعها للمورد`, to: "/lots", count: exp.expired });
  if (exp.soon) items.push({ level: "warn", text: `${exp.soon} دفعة تنتهي صلاحيتها خلال 30 يوماً`, to: "/lots", count: exp.soon });
  // a party with open invoices on both sides can be settled without cash; a dish whose recipe cost ate its margin
  const setoffs = await n(`SELECT COUNT(*)::int c, COALESCE(SUM(LEAST(ar, ap)),0) v FROM (SELECT partner_id, SUM(total-amount_paid) FILTER (WHERE direction='SALE') ar, SUM(total-amount_paid) FILTER (WHERE direction='PURCHASE') ap FROM invoices WHERE company_id=$1 AND status='POSTED' AND kind IN ('INVOICE','DEBIT_NOTE') AND total-amount_paid > 0.005 AND partner_id IS NOT NULL GROUP BY partner_id) x WHERE ar > 0.005 AND ap > 0.005`, [companyId]);
  if (setoffs.c) items.push({ level: "info", text: `${setoffs.c} طرف هو عميل ومورد معاً ويمكن مقاصة ${r2(setoffs.v).toLocaleString("en-US", { minimumFractionDigits: 2 })} ${CFG.currencySymbol} بلا نقد`, to: "/setoffs", count: setoffs.c });
  const thin = await n(`SELECT COUNT(*)::int c FROM (SELECT d.id FROM products d JOIN product_recipes r ON r.product_id=d.id JOIN products c ON c.id=r.component_id WHERE d.company_id=$1 AND d.is_active AND d.sale_price > 0 GROUP BY d.id, d.sale_price
      HAVING SUM(r.qty * (1 + r.waste_pct/100.0) * COALESCE((SELECT SUM(b.value)/NULLIF(SUM(b.qty),0) FROM stock_balances b WHERE b.product_id=c.id AND b.qty > 0), c.purchase_price, 0)) > d.sale_price * 0.7) x`, [companyId]);
  if (thin.c) items.push({ level: "warn", text: `${thin.c} صنف بوصفة صارت تكلفته أكثر من 70% من سعر بيعه — راجع السعر أو الوصفة`, to: "/recipes", count: thin.c });
  // 3.57.0: the activity sections and the HR file each raise what is about to slip
  const mfgLate = await n(`SELECT COUNT(*)::int c FROM mfg_orders WHERE company_id=$1 AND status IN ('CONFIRMED','IN_PROGRESS') AND due_date < $2`, [companyId, td]);
  if (mfgLate.c) items.push({ level: "warn", text: `${mfgLate.c} أمر تصنيع تجاوز تاريخ استحقاقه ولم يكتمل`, to: "/mfg/orders", count: mfgLate.c });
  // 3.70.0: requisitions waiting, certificates left as drafts, contracts past their date, a revaluation not reversed
  const prq = await n(`SELECT COUNT(*) FILTER (WHERE status='SUBMITTED')::int s, COUNT(*) FILTER (WHERE status IN ('SUBMITTED','APPROVED','RFQ') AND needed_by < $2)::int l FROM purchase_requests WHERE company_id=$1`, [companyId, td]);
  if (prq.s) items.push({ level: "info", text: `${prq.s} طلب شراء بانتظار الاعتماد`, to: "/purchase-requests", count: prq.s });
  if (prq.l) items.push({ level: "warn", text: `${prq.l} طلب شراء تجاوز تاريخ الحاجة ولم يصدر أمر شرائه`, to: "/purchase-requests", count: prq.l });
  const ctr = await n(`SELECT (SELECT COUNT(*) FROM proj_certificates WHERE company_id=$1 AND status='DRAFT' AND created_at < now() - interval '7 days')::int d, (SELECT COUNT(*) FROM proj_contracts WHERE company_id=$1 AND status='ACTIVE' AND end_date < $2)::int l`, [companyId, td]);
  if (ctr.d) items.push({ level: "warn", text: `${ctr.d} مستخلص مسودة منذ أكثر من أسبوع لم يُرحَّل`, to: "/contracts", count: ctr.d });
  if (ctr.l) items.push({ level: "warn", text: `${ctr.l} عقد مقاولات تجاوز موعد إنجازه ولم يصدر مستخلصه الختامي`, to: "/contracts", count: ctr.l });
  // 3.72.0: the share of local workers against the establishment's target (Saudi) or the foreign ceiling (Egypt)
  {
    const co = await n(`SELECT accounting->'hr' hr FROM companies WHERE id=$1`, [companyId]);
    const act = await t.rows(`SELECT nationality, basic, housing, transport, other_allow FROM employees WHERE company_id=$1 AND is_active`, [companyId]);
    const na = nationalization(act, co.hr || {});
    if (na.status === "warn") items.push({ level: "warn", text: na.mode === "EG" ? `نسبة العمالة الأجنبية ${na.foreignPct}% تتجاوز الحد ${na.cap}%` : `نسبة التوطين ${(na as any).weightedPct}% دون المستهدف ${(na as any).target}% — يلزم ${(na as any).needed} سعودي آخر تقريباً`, to: "/hr", count: 1 });
  }
  // 3.71.0: retention whose warranty ends within 30 days (or has ended) and is still held
  const rd = await n(`SELECT COUNT(*) FILTER (WHERE side='CLIENT')::int c, COUNT(*) FILTER (WHERE side='SUBCONTRACT')::int s FROM proj_contracts WHERE company_id=$1 AND retention_held - retention_released > 0.004
      AND handover_date IS NOT NULL AND warranty_months IS NOT NULL AND (handover_date + make_interval(months => warranty_months)) <= ($2::date + 30)`, [companyId, td]);
  if (rd.c) items.push({ level: "warn", text: `${rd.c} عقد انتهى ضمانه أو ينتهي خلال 30 يوماً ومحتجزاته لدى المالك لم تُحصَّل`, to: "/contracts", count: rd.c });
  if (rd.s) items.push({ level: "info", text: `${rd.s} عقد مقاول باطن انتهى ضمانه أو ينتهي خلال 30 يوماً ومحتجزاته لم تُصرف`, to: "/contracts?tab=SUBCONTRACT", count: rd.s });
  // 3.68.0: maintenance, the fleet's papers, and the warehouses' own limits
  const ma = await maintAlerts(t, companyId);
  if (ma.down) items.push({ level: "warn", text: `${ma.down} معدة أو مركبة متوقفة بسبب عطل`, to: "/maintenance/orders?status=OPEN_ALL", count: ma.down });
  if (ma.urgent) items.push({ level: "warn", text: `${ma.urgent} أمر صيانة عاجل أو عالي الأولوية ما زال مفتوحاً`, to: "/maintenance/orders?status=OPEN_ALL", count: ma.urgent });
  if (ma.plansOverdue) items.push({ level: "warn", text: `${ma.plansOverdue} خطة صيانة وقائية فات موعدها ولم يُفتح أمرها`, to: "/maintenance/plans", count: ma.plansOverdue });
  if (ma.requested) items.push({ level: "info", text: `${ma.requested} بلاغ عطل بانتظار اعتماد مشرف الصيانة`, to: "/maintenance/orders?status=REQUESTED", count: ma.requested });
  // 3.69.0: the customer pipeline, incentive schemes, and sales below cost
  for (const x of [...(await crmAlerts(t, companyId)), ...(await incentiveAlerts(t, companyId)), ...(await costAlerts(t, companyId))]) items.push(x as any);
  const fleetA = await fleetAlerts(t, companyId);
  if (fleetA.expired) items.push({ level: "warn", text: `${fleetA.expired} وثيقة مركبة منتهية (رخصة سير، تأمين، فحص دوري أو رخصة سائق)`, to: "/fleet/documents", count: fleetA.expired });
  if (fleetA.soon) items.push({ level: "info", text: `${fleetA.soon} وثيقة مركبة تنتهي خلال 30 يوماً`, to: "/fleet/documents", count: fleetA.soon });
  if (fleetA.oldFines) items.push({ level: "info", text: `${fleetA.oldFines} مخالفة مرورية قائمة منذ أكثر من 15 يوماً`, to: "/fleet/incidents", count: fleetA.oldFines });
  const whA = await stockSettingAlerts(t, companyId);
  if (whA.below) items.push({ level: "warn", text: `${whA.below} صنف تحت حده الأدنى في مستودعه`, to: "/inventory/settings", count: whA.below });
  if (whA.frozen) items.push({ level: "info", text: `${whA.frozen} مستودع مقفل للجرد منذ أكثر من يومين`, to: "/inventory/settings", count: whA.frozen });
  const rent = await t.one(`SELECT COUNT(*) FILTER (WHERE end_date < $2)::int late, COUNT(*) FILTER (WHERE end_date >= $2 AND end_date <= ($2::date + 3))::int soon FROM rental_contracts WHERE company_id=$1 AND status='ACTIVE'`, [companyId, td]);
  if (rent.late) items.push({ level: "warn", text: `${rent.late} عقد تأجير انتهت مدته ولم يُسجَّل إرجاعه — سجّل الإرجاع أو مدّد العقد`, to: "/rentals/contracts", count: rent.late });
  if (rent.soon) items.push({ level: "info", text: `${rent.soon} عقد تأجير ينتهي خلال 3 أيام`, to: "/rentals/contracts", count: rent.soon });
  // 3.67.0: service intervals of work centres and rental assets, and members whose access is about to end
  const wcDue = await n(`SELECT COUNT(*)::int c FROM mfg_work_centers WHERE company_id=$1 AND is_active AND maint_every_days IS NOT NULL AND (COALESCE(last_maint_date, created_at::date) + maint_every_days) <= ($2::date + 3)`, [companyId, td]);
  if (wcDue.c) items.push({ level: "warn", text: `${wcDue.c} مركز عمل حان موعد صيانته الدورية (أو خلال 3 أيام)`, to: "/mfg/kpi", count: wcDue.c });
  const raDue = await n(`SELECT COUNT(*)::int c FROM rental_assets a WHERE a.company_id=$1 AND a.is_active AND a.maint_every_days IS NOT NULL AND (COALESCE((SELECT MAX(m.to_date) FROM rental_maintenance m WHERE m.asset_id=a.id), a.created_at::date) + a.maint_every_days) <= ($2::date + 3)`, [companyId, td]);
  if (raDue.c) items.push({ level: "warn", text: `${raDue.c} أصل تأجير حان موعد صيانته الدورية (أو خلال 3 أيام)`, to: "/rentals/kpi", count: raDue.c });
  const accEnd = await n(`SELECT COUNT(*)::int c FROM memberships WHERE company_id=$1 AND is_active AND expires_at IS NOT NULL AND expires_at >= $2 AND expires_at <= ($2::date + 7)`, [companyId, td]);
  if (accEnd.c) items.push({ level: "info", text: `${accEnd.c} مستخدم تنتهي صلاحية دخوله خلال 7 أيام — مدّدها أو اتركها تنتهي`, to: "/settings/users", count: accEnd.c });
  const trials = await n(`SELECT COUNT(*)::int c FROM subscriptions WHERE company_id=$1 AND status='TRIAL' AND trial_end >= $2 AND trial_end <= ($2::date + 3)`, [companyId, td]);
  if (trials.c) items.push({ level: "info", text: `${trials.c} اشتراك تنتهي تجربته خلال 3 أيام — تواصل مع المشترك قبل أول فاتورة`, to: "/subs/list", count: trials.c });
  const prob = await n(`SELECT COUNT(*)::int c FROM employees WHERE company_id=$1 AND is_active AND probation_end >= $2 AND probation_end <= ($2::date + 14)`, [companyId, td]);
  if (prob.c) items.push({ level: "info", text: `${prob.c} موظف تنتهي فترة تجربته خلال 14 يوماً — ثبّته أو أنهِ التجربة قبل انتهائها`, to: "/hr", count: prob.c });
  // fixed assets not depreciated up to the end of last month; bank statement lines imported and left unmatched for over two weeks
  const lastMonthEnd = new Date(Date.UTC(Number(td.slice(0, 4)), Number(td.slice(5, 7)) - 1, 0)).toISOString().slice(0, 10);
  const depLate = await n(`SELECT COUNT(*)::int c FROM fixed_assets WHERE company_id=$1 AND ${depBehindSql("$2")}`, [companyId, lastMonthEnd]);
  if (depLate.c) items.push({ level: "info", text: `${depLate.c} أصل ثابت لم يُحتسب إهلاكه حتى نهاية الشهر الماضي`, to: "/assets", count: depLate.c });
  const bankOpen = await n(`SELECT COUNT(*)::int c FROM bank_statement_lines WHERE company_id=$1 AND status='OPEN' AND date < ($2::date - 14)`, [companyId, td]);
  if (bankOpen.c) items.push({ level: "info", text: `${bankOpen.c} سطر في كشف البنك لم يُطابَق منذ أكثر من أسبوعين`, to: "/bank", count: bankOpen.c });
  // 3.56.0: an item classed «له خلطة» with no ingredients sells nothing from stock; a bulk preparation still on hand from an earlier day was never closed
  const bare = await n(`SELECT COUNT(*)::int c FROM products p WHERE p.company_id=$1 AND p.is_active AND p.sale_class='RECIPE' AND NOT EXISTS (SELECT 1 FROM product_recipes r WHERE r.product_id=p.id)`, [companyId]);
  if (bare.c) items.push({ level: "warn", text: `${bare.c} صنف مصنَّف «له خلطة» بلا مكونات — أضف خلطته أو غيّر تصنيفه`, to: "/products?type=RECIPE", count: bare.c });
  const stale = await n(`SELECT COUNT(*)::int c, COALESCE(SUM(x.value),0) v FROM (SELECT h.product_id, SUM(b.value) value FROM recipe_headers h JOIN stock_balances b ON b.company_id=$1 AND b.product_id=h.product_id AND b.qty > 0
      WHERE h.company_id=$1 AND h.method='BATCH' AND NOT EXISTS (SELECT 1 FROM stock_moves m WHERE m.company_id=$1 AND m.product_id=h.product_id AND m.source_type='PRODUCTION' AND m.qty > 0 AND m.date >= $2) GROUP BY h.product_id) x`, [companyId, td]);
  if (stale.c) items.push({ level: "info", text: `${stale.c} تحضيرة بقي منها رصيد من إنتاج سابق (${r2(stale.v).toLocaleString("en-US", { minimumFractionDigits: 2 })} ${CFG.currencySymbol}) — أقفل اليوم أو أهلك المتبقي`, to: "/recipes?tab=close", count: stale.c });
  if (lowStock.c) items.push({ level: "info", text: `${lowStock.c} صنف وصل حد إعادة الطلب`, to: "/inventory", count: lowStock.c });
  if (staleSessions.c) items.push({ level: "warn", text: `${staleSessions.c} وردية نقاط بيع مفتوحة منذ أكثر من 20 ساعة — أغلقها`, to: "/pos", count: staleSessions.c });
  if (emps.c && !payroll.c && Number(td.slice(8, 10)) >= 25) items.push({ level: "info", text: `لم يُنشأ مسير رواتب شهر ${td.slice(0, 7)} بعد`, to: "/payroll" });
  // 3.53.0: the HR file — lapsed or lapsing documents (iqama, work permit, insurance…), leave waiting for a decision, contracts ending
  const hrd = await t.one(`SELECT COUNT(*) FILTER (WHERE d.expiry_date < $2)::int expired, COUNT(*) FILTER (WHERE d.expiry_date >= $2 AND d.expiry_date <= ($2::date + 30))::int soon
    FROM hr_documents d JOIN employees e ON e.id=d.employee_id AND e.is_active WHERE d.company_id=$1 AND d.expiry_date IS NOT NULL`, [companyId, td]);
  if (hrd.expired) items.push({ level: "err", text: `${hrd.expired} وثيقة موظف منتهية (إقامة أو رخصة عمل أو تأمين…) — جدّدها`, to: "/hr/documents", count: hrd.expired });
  if (hrd.soon) items.push({ level: "warn", text: `${hrd.soon} وثيقة موظف تنتهي خلال 30 يوماً`, to: "/hr/documents", count: hrd.soon });
  const hrl = await t.one(`SELECT COUNT(*)::int c FROM employee_leaves WHERE company_id=$1 AND status='PENDING'`, [companyId]);
  if (hrl.c) items.push({ level: "info", text: `${hrl.c} طلب إجازة بانتظار القرار`, to: "/hr/leaves", count: hrl.c });
  const hrc = await t.one(`SELECT COUNT(*)::int c FROM employees WHERE company_id=$1 AND is_active AND contract_end IS NOT NULL AND contract_end >= $2 AND contract_end <= ($2::date + 30)`, [companyId, td]);
  if (hrc.c) items.push({ level: "warn", text: `${hrc.c} عقد عمل محدد المدة ينتهي خلال 30 يوماً — جدّده أو أبلغ الموظف`, to: "/hr", count: hrc.c });
  for (const a of await remitAlerts(t, companyId)) items.push(a);
  for (const a of await clearingAlerts(t, await t.one(`SELECT * FROM companies WHERE id=$1`, [companyId]))) items.push(a);
  const negStock = await n(`SELECT COUNT(DISTINCT b.product_id)::int c FROM stock_balances b JOIN products p ON p.id=b.product_id WHERE b.company_id=$1 AND b.qty < -0.0005 AND p.is_active`, [companyId]);
  if (negStock.c) items.push({ level: "warn", text: `${negStock.c} صنف رصيده بالسالب (بيع قبل تسجيل الوارد) — سجّل فاتورة الشراء أو الجرد لتصحيح الكمية والتكلفة`, to: "/inventory", count: negStock.c });
  if (co.plan === "TRIAL" && co.subscriptionEndsAt) { const dl = Math.round((new Date(co.subscriptionEndsAt).getTime() - Date.parse(td)) / 86400000); if (dl <= 7) items.push({ level: dl < 0 ? "err" : "warn", text: dl < 0 ? "انتهت الفترة التجريبية — فعّل الترخيص" : `تنتهي الفترة التجريبية خلال ${dl} يوم`, to: "/settings/license" }); }
  if (IS_EG) {
    // Egypt: Form 41 — quarters with deducted tax not yet remitted (due the end of the month after the quarter)
    const q41 = await t.rows(`SELECT to_char(p.date,'YYYY') y, EXTRACT(QUARTER FROM p.date)::int q, SUM(p.wht_amount) v FROM payments p WHERE p.company_id=$1 AND p.status='POSTED' AND p.direction='OUT' AND p.wht_amount>0 AND p.wht_return_id IS NULL GROUP BY 1,2 ORDER BY 1,2`, [companyId]);
    for (const w of q41) {
      const due = new Date(Date.UTC(Number(w.y), w.q * 3 + 1, 0)).toISOString().slice(0, 10), qEnd = new Date(Date.UTC(Number(w.y), w.q * 3, 0)).toISOString().slice(0, 10);
      if (qEnd >= td) continue;
      const dl = Math.round((Date.parse(due) - Date.parse(td)) / 86400000);
      items.push({ level: dl < 0 ? "err" : "warn", text: `نموذج 41 للربع ${w.y}-Q${w.q}: خصم تحت حساب الضريبة ${r2(w.v).toLocaleString("en-US", { minimumFractionDigits: 2 })} ${CFG.currencySymbol} ${dl < 0 ? `متأخر ${-dl} يوم` : `يُورَّد حتى ${due}`}`, to: "/tax/form41" });
    }
    const lastFyEg = await t.maybe(`SELECT name, start_date, end_date FROM fiscal_years WHERE company_id=$1 AND end_date < $2::date ORDER BY end_date DESC LIMIT 1`, [companyId, td]);
    if (lastFyEg) {
      const end = String(lastFyEg.endDate).slice(0, 10), due = monthEnd(addMonths(end, 4));
      const has = await t.maybe(`SELECT 1 FROM zakat_assessments WHERE company_id=$1 AND method='EG_CIT' AND status='POSTED' AND period_to=$2`, [companyId, end]);
      const active = await t.maybe(`SELECT 1 FROM journal_entries WHERE company_id=$1 AND status='POSTED' AND date BETWEEN $2 AND $3 LIMIT 1`, [companyId, lastFyEg.startDate, end]);
      const dl = Math.round((Date.parse(due) - Date.parse(td)) / 86400000);
      if (!has && active && dl >= -60) items.push({ level: dl < 0 ? "err" : dl <= 30 ? "warn" : "info", text: `إقرار ضريبة الدخل للسنة ${lastFyEg.name} ${dl < 0 ? `متأخر ${-dl} يوم` : `يُقدَّم حتى ${due}`} — احسب المخصص وطبّق الخصم من المنبع`, to: "/tax/income-tax" });
    }
    return { items, vat: { periodFrom, periodTo, dueDate, filed: !!filed, active: vatActive } };
  }
  // withholding tax: months with tax withheld but not yet remitted (due the 10th of the next month)
  const wht = await t.rows(
    `SELECT to_char(p.date,'YYYY-MM') m, SUM(p.wht_amount) v FROM payments p
      WHERE p.company_id=$1 AND p.status='POSTED' AND p.wht_amount>0 AND p.wht_return_id IS NULL AND to_char(p.date,'YYYY-MM') < to_char($2::date,'YYYY-MM')
      GROUP BY 1 ORDER BY 1`, [companyId, td]);
  for (const w of wht) {
    const [y, m] = w.m.split("-").map(Number); const due = new Date(Date.UTC(y, m, 10)).toISOString().slice(0, 10);
    const dl = Math.round((Date.parse(due) - Date.parse(td)) / 86400000);
    items.push({ level: dl < 0 ? "err" : "warn", text: `ضريبة استقطاع شهر ${w.m} (${r2(w.v).toLocaleString("en-US", { minimumFractionDigits: 2 })} ${CFG.currencySymbol}) ${dl < 0 ? `متأخرة ${-dl} يوم — غرامة 1% عن كل 30 يوماً` : `تُورَّد خلال ${dl} يوم (${due})`}`, to: "/tax/wht" });
  }
  // zakat: unpaid provisions, and the return for the last closed financial year (due within 120 days of its end)
  const zUnpaid = await t.one(`SELECT COUNT(*)::int c, COALESCE(SUM(zakat-paid),0) v FROM zakat_assessments WHERE company_id=$1 AND status='POSTED' AND zakat-paid > 0.009`, [companyId]);
  if (zUnpaid.c) items.push({ level: "warn", text: `زكاة مستحقة غير مسددة ${r2(zUnpaid.v).toLocaleString("en-US", { minimumFractionDigits: 2 })} ${CFG.currencySymbol} (${zUnpaid.c} احتساب)`, to: "/zakat" });
  const lastFy = await t.maybe(`SELECT name, start_date, end_date FROM fiscal_years WHERE company_id=$1 AND end_date < $2::date ORDER BY end_date DESC LIMIT 1`, [companyId, td]);
  if (lastFy) {
    const end = String(lastFy.endDate).slice(0, 10);
    const due = new Date(Date.parse(end) + 120 * 86400000).toISOString().slice(0, 10);
    const has = await t.maybe(`SELECT 1 FROM zakat_assessments WHERE company_id=$1 AND status='POSTED' AND period_to=$2`, [companyId, end]);
    const active = await t.maybe(`SELECT 1 FROM journal_entries WHERE company_id=$1 AND status='POSTED' AND date BETWEEN $2 AND $3 LIMIT 1`, [companyId, lastFy.startDate, end]);
    const dl = Math.round((Date.parse(due) - Date.parse(td)) / 86400000);
    if (!has && active && dl >= -60) items.push({ level: dl < 0 ? "err" : dl <= 30 ? "warn" : "info", text: `إقرار الزكاة للسنة المالية ${lastFy.name} ${dl < 0 ? `متأخر ${-dl} يوم` : `مستحق خلال ${dl} يوم (${due})`} — احسب الوعاء ورحّل المخصص`, to: "/zakat" });
  }
  return { items, vat: { periodFrom, periodTo, dueDate, filed: !!filed, active: vatActive } };
}
