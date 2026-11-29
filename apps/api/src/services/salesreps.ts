/**
 * 3.63.0 — sales representatives: a record for each (linked to a user or not), the customers and sales documents that
 * carry him, his statement for a period (sales, returns, profit, what was collected), the commission on the basis the
 * establishment chose, settling it by a journal, and paying it.
 */
import { Db } from "../db/pool";
import { bad, conflict, num, r2, r3, isDate, today } from "../lib/core";
import { post, reverse, nextNumber } from "../accounting/engine";
import { ensureNear } from "./manufacturing";
import { loadMeasures, measureOf, planOfRep, calcPlan, Plan, MEASURES } from "./commplans";
import { saveItem } from "./payroll";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const n = (v: any) => Number(v || 0);
const iso = (d: any) => (d instanceof Date ? d.toISOString() : String(d || "")).slice(0, 10);
export const BASIS_AR: Record<string, string> = { SALES: "صافي المبيعات", COLLECTED: "المحصَّل من فواتيره", PROFIT: "مجمل الربح" };
const SIGN = "CASE WHEN i.kind='CREDIT_NOTE' THEN -1 ELSE 1 END";
const DOCS = "i.direction='SALE' AND i.status='POSTED' AND i.kind IN ('INVOICE','CREDIT_NOTE','DEBIT_NOTE')";

export async function commissionAccounts(t: Db, C: string) {
  // the chart already has «sales commissions» under selling expenses: it becomes the commission account
  await t.exec(`UPDATE accounts a SET system_key='SALES_COMMISSION' WHERE a.id = (SELECT id FROM accounts WHERE company_id=$1 AND system_key IS NULL AND NOT is_group AND type='EXPENSE' AND name_ar='عمولات المبيعات' ORDER BY code LIMIT 1)
     AND NOT EXISTS (SELECT 1 FROM accounts WHERE company_id=$1 AND system_key='SALES_COMMISSION')`, [C]);
  return {
    expense: await ensureNear(t, C, "SALES_COMMISSION", "ADVERTISING", "عمولات المبيعات", "Sales Commissions", 10),
    payable: await ensureNear(t, C, "COMMISSION_PAYABLE", "SALARIES_PAYABLE", "عمولات مستحقة للمندوبين", "Commissions Payable", 40),
  };
}

export async function repOfUser(t: Db, C: string, userId: string) {
  return t.maybe(`SELECT * FROM sales_reps WHERE company_id=$1 AND user_id=$2`, [C, userId]);
}

/** The list. `full` adds what only whoever reads the reports may see: the rate, the target, this month's sales. */
export async function listReps(t: Db, C: string, full: boolean) {
  const td = today(), m0 = td.slice(0, 8) + "01";
  const rows = await t.rows(
    `SELECT r.*, u.full_name user_name, u.email user_email, cp.name plan_name, em.name employee_name,
        (SELECT COUNT(*)::int FROM partners p WHERE p.company_id=r.company_id AND p.sales_rep_id=r.id) customers,
        (SELECT COALESCE(SUM(i.taxable*COALESCE(i.exchange_rate,1)*${SIGN}),0) FROM invoices i WHERE i.company_id=r.company_id AND i.sales_rep_id=r.id AND ${DOCS} AND i.date >= $2) month_sales,
        (SELECT COUNT(*)::int FROM invoices i WHERE i.company_id=r.company_id AND i.sales_rep_id=r.id) docs
     FROM sales_reps r LEFT JOIN users u ON u.id=r.user_id LEFT JOIN commission_plans cp ON cp.id=r.plan_id LEFT JOIN employees em ON em.id=r.employee_id WHERE r.company_id=$1 ORDER BY r.is_active DESC, r.name`, [C, m0]);
  return rows.map((r: any) => full
    ? { id: r.id, code: r.code, name: r.name, phone: r.phone, userId: r.userId, userName: r.userName, userEmail: r.userEmail, commissionPct: n(r.commissionPct), basis: r.basis, basisName: BASIS_AR[r.basis], targetMonthly: n(r.targetMonthly), isActive: r.isActive, notes: r.notes, planId: r.planId, planName: r.planName || null, employeeId: r.employeeId, employeeName: r.employeeName || null, team: r.team,
        customers: r.customers, docs: r.docs, monthSales: r2(n(r.monthSales)), targetPct: n(r.targetMonthly) > 0 ? r2((n(r.monthSales) / n(r.targetMonthly)) * 100) : null }
    : { id: r.id, code: r.code, name: r.name, isActive: r.isActive, userId: r.userId });
}

export async function saveRep(t: Db, C: string, b: any, id?: string) {
  const name = String(b?.name || "").trim().slice(0, 80);
  if (!name) throw bad("اكتب اسم المندوب");
  const pct = r2(num(b.commissionPct));
  if (!(pct >= 0 && pct <= 100)) throw bad("نسبة العمولة بين 0 و100");
  const basis = ["SALES", "COLLECTED", "PROFIT"].includes(b.basis) ? b.basis : "SALES";
  const target = Math.max(0, r2(num(b.targetMonthly)));
  let userId: string | null = null;
  if (b.userId) {
    if (!UUID.test(String(b.userId))) throw bad("المستخدم غير صحيح");
    await t.one(`SELECT 1 FROM memberships WHERE company_id=$1 AND user_id=$2`, [C, b.userId], "المستخدم ليس عضواً في المنشأة");
    const other = await t.maybe(`SELECT name FROM sales_reps WHERE company_id=$1 AND user_id=$2 AND id IS DISTINCT FROM $3`, [C, b.userId, id || null]);
    if (other) throw conflict(`هذا المستخدم مربوط بالمندوب «${other.name}»`);
    userId = String(b.userId);
  }
  // 3.65.0: the plan the commission is computed by, and the employee the representative is (for paying it with the salary)
  let planId: string | null = null, employeeId: string | null = null;
  if (b.planId) { planId = (await t.one(`SELECT id FROM commission_plans WHERE id=$1 AND company_id=$2`, [UUID.test(String(b.planId)) ? b.planId : null, C], "الخطة غير موجودة")).id; }
  if (b.employeeId) {
    employeeId = (await t.one(`SELECT id FROM employees WHERE id=$1 AND company_id=$2`, [UUID.test(String(b.employeeId)) ? b.employeeId : null, C], "الموظف غير موجود")).id;
    const other = await t.maybe(`SELECT name FROM sales_reps WHERE company_id=$1 AND employee_id=$2 AND id IS DISTINCT FROM $3`, [C, employeeId, id || null]);
    if (other) throw conflict(`هذا الموظف مربوط بالمندوب «${other.name}»`);
  }
  const row = { planId, employeeId, team: b.team ? String(b.team).trim().slice(0, 60) : null, name, code: b.code ? String(b.code).trim().slice(0, 20) : null, phone: b.phone ? String(b.phone).trim().slice(0, 30) : null, userId, commissionPct: pct, basis, targetMonthly: target, isActive: b.isActive === undefined ? true : !!b.isActive, notes: b.notes ? String(b.notes).slice(0, 300) : null };
  const dup = (e: any) => { if (e.code === "23505") throw conflict("يوجد مندوب بهذا الاسم"); throw e; };
  if (id) {
    const cur = await t.one(`SELECT * FROM sales_reps WHERE id=$1 AND company_id=$2`, [UUID.test(id) ? id : null, C], "المندوب غير موجود");
    const r = await t.update("sales_reps", { id: cur.id, companyId: C }, row).catch(dup);
    // the name is kept on the customers and documents for the older reports
    if (cur.name !== name) { await t.exec(`UPDATE partners SET salesperson=$3 WHERE company_id=$1 AND sales_rep_id=$2`, [C, cur.id, name]); await t.exec(`UPDATE invoices SET salesperson=$3 WHERE company_id=$1 AND sales_rep_id=$2`, [C, cur.id, name]); }
    return r;
  }
  if ((await t.one(`SELECT COUNT(*)::int c FROM sales_reps WHERE company_id=$1`, [C])).c >= 500) throw bad("حتى 500 مندوب للمنشأة");
  return t.insert("sales_reps", { companyId: C, ...row, isDemo: !!b.isDemo }).catch(dup);
}

/** A representative no document carries is deleted; one with history is stopped instead. */
export async function deleteRep(t: Db, C: string, id: string) {
  const r = await t.one(`SELECT * FROM sales_reps WHERE id=$1 AND company_id=$2`, [UUID.test(id) ? id : null, C], "المندوب غير موجود");
  const used = await t.one(`SELECT (SELECT COUNT(*) FROM invoices WHERE company_id=$1 AND sales_rep_id=$2)::int docs, (SELECT COUNT(*) FROM commission_runs WHERE company_id=$1 AND rep_id=$2)::int runs`, [C, r.id]);
  if (used.docs || used.runs) { await t.exec(`UPDATE sales_reps SET is_active=false WHERE id=$1`, [r.id]); return { stopped: true }; }
  await t.exec(`UPDATE partners SET sales_rep_id=NULL, salesperson=NULL WHERE company_id=$1 AND sales_rep_id=$2`, [C, r.id]);
  await t.exec(`DELETE FROM sales_reps WHERE id=$1`, [r.id]);
  return { deleted: true };
}

/** Gives several customers to a representative (or takes them from any, with repId null). */
export async function assignCustomers(t: Db, C: string, repId: string | null, partnerIds: any) {
  const ids = (Array.isArray(partnerIds) ? partnerIds : []).map(String).filter((x) => UUID.test(x)).slice(0, 2000);
  if (!ids.length) throw bad("اختر عملاء");
  const rep = repId ? await t.one(`SELECT id, name FROM sales_reps WHERE id=$1 AND company_id=$2`, [UUID.test(String(repId)) ? repId : null, C], "المندوب غير موجود") : null;
  const r = await t.rows(`UPDATE partners SET sales_rep_id=$3, salesperson=$4 WHERE company_id=$1 AND id = ANY($2::uuid[]) AND is_customer RETURNING id`, [C, `{${ids.join(",")}}`, rep?.id || null, rep?.name || null]);
  return { updated: r.length };
}

export function repPeriod(q: any) {
  const td = today();
  let to = isDate(q?.to) && !Number.isNaN(Date.parse(q.to)) ? String(q.to) : td;
  let from = isDate(q?.from) && !Number.isNaN(Date.parse(q.from)) ? String(q.from) : to.slice(0, 8) + "01";
  if (from > to) [from, to] = [to, from];
  return { from, to };
}

/**
 * What the representative did in a period. «Collected» is what was received against his documents in the period, before
 * VAT: receipts allocated to them, and what was paid on the spot for the ones issued in it.
 */
export async function repStatement(t: Db, C: string, repId: string, q: any, opts: { pct?: number; basis?: string; planId?: string | null } = {}) {
  const rep = await t.one(`SELECT r.*, u.full_name user_name, em.name employee_name FROM sales_reps r LEFT JOIN users u ON u.id=r.user_id LEFT JOIN employees em ON em.id=r.employee_id WHERE r.id=$1 AND r.company_id=$2`, [UUID.test(String(repId)) ? repId : null, C], "المندوب غير موجود");
  const { from, to } = repPeriod(q);
  const [docs, recs, open, runs] = await Promise.all([
    t.rows(`SELECT i.id, i.number, i.kind, i.date, i.partner_name, i.channel, i.taxable*COALESCE(i.exchange_rate,1) net, i.cost_total, i.exchange_rate,
        i.total*COALESCE(i.exchange_rate,1) total, i.amount_paid*COALESCE(i.exchange_rate,1) paid, i.tenders
       FROM invoices i WHERE i.company_id=$1 AND i.sales_rep_id=$2 AND ${DOCS} AND i.date BETWEEN $3 AND $4 ORDER BY i.date, i.number`, [C, rep.id, from, to]),
    t.rows(`SELECT p.id, p.number, p.date, a.value alloc, i.id invoice_id, i.number invoice_number, i.partner_name, i.taxable, i.total FROM payments p, jsonb_array_elements(COALESCE(p.allocations,'[]'::jsonb)) a
       JOIN invoices i ON i.id = (a.value->>'invoiceId')::uuid WHERE p.company_id=$1 AND p.status='POSTED' AND p.direction='IN' AND p.date BETWEEN $3 AND $4 AND i.company_id=$1 AND i.sales_rep_id=$2 ORDER BY p.date, p.number`, [C, rep.id, from, to]),
    t.rows(`SELECT pt.id, pt.name, COALESCE(SUM(i.total-i.amount_paid),0) due, COALESCE(SUM(i.total-i.amount_paid) FILTER (WHERE i.due_date < $3),0) late, COUNT(i.id)::int docs
       FROM partners pt JOIN invoices i ON i.partner_id=pt.id AND i.direction='SALE' AND i.kind='INVOICE' AND i.status='POSTED' AND i.total-i.amount_paid > 0.005 AND i.sales_rep_id=$2
       WHERE pt.company_id=$1 GROUP BY pt.id ORDER BY 3 DESC LIMIT 100`, [C, rep.id, today()]),
    t.rows(`SELECT * FROM commission_runs WHERE company_id=$1 AND rep_id=$2 AND status<>'CANCELLED' ORDER BY period_from DESC LIMIT 60`, [C, rep.id]),
  ]);
  const sign = (k: string) => (k === "CREDIT_NOTE" ? -1 : 1);
  let net = 0, returns = 0, profit = 0, onSpot = 0, count = 0;
  const invoices = docs.map((d: any) => {
    const s = sign(d.kind), dn = n(d.net) * s, cost = n(d.costTotal) * s, rate = n(d.exchangeRate) || 1;
    // paid on the spot (cash, card): part of «collected» on the day of the document, before VAT
    const tendered = (Array.isArray(d.tenders) ? d.tenders : []).filter((x: any) => x && x.method !== "CREDIT").reduce((a: number, x: any) => a + n(x.amount), 0) * rate;
    const spot = n(d.total) > 0 ? r2(Math.min(tendered, n(d.total)) * (n(d.net) / n(d.total)) * s) : 0;
    net += dn; profit += dn - cost; onSpot += spot; if (d.kind === "INVOICE") count++; if (d.kind === "CREDIT_NOTE") returns += n(d.net);
    return { id: d.id, number: d.number, kind: d.kind, date: iso(d.date), partner: d.partnerName, channel: d.channel, net: r2(dn), profit: r2(dn - cost), total: r2(n(d.total) * s), remaining: d.kind === "INVOICE" ? r2(n(d.total) - n(d.paid)) : 0, collected: spot };
  });
  let later = 0;
  const receipts = recs.map((x: any) => {
    const a = x.alloc || {}; const amt = n(a.paidSar ?? a.amount);
    const before = n(x.total) > 0 ? r2(amt * (n(x.taxable) / n(x.total))) : 0;
    later += before;
    return { id: x.id, number: x.number, date: iso(x.date), invoiceId: x.invoiceId, invoiceNumber: x.invoiceNumber, partner: x.partnerName, amount: r2(amt), beforeVat: before };
  });
  const collected = r2(onSpot + later);
  // the monthly target's share of the period, by its days
  const days = Math.round((Date.parse(to) - Date.parse(from)) / 864e5) + 1;
  // whole calendar months count as months (a 31-day month is one target, not 31/30 of it)
  const nextDay = new Date(Date.parse(to) + 864e5).toISOString().slice(0, 10);
  const wholeMonths = from.slice(8) === "01" && nextDay.slice(8) === "01" ? (Number(nextDay.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + Number(nextDay.slice(5, 7)) - Number(from.slice(5, 7)) : 0;
  const target = n(rep.targetMonthly) > 0 ? r2(wholeMonths ? n(rep.targetMonthly) * wholeMonths : n(rep.targetMonthly) * days / 30) : 0;
  // 3.65.0: the commission is computed by the representative's plan (his own rate and basis when he has none);
  // a rate or basis given for one settlement stands in for it
  const override = opts.pct !== undefined && opts.pct !== null && String(opts.pct) !== "";
  const plan: Plan = override || (opts.basis && !opts.planId)
    ? await planOfRep(t, C, { ...rep, planId: null, commissionPct: override ? r2(num(opts.pct)) : rep.commissionPct, basis: ["SALES", "COLLECTED", "PROFIT"].includes(String(opts.basis)) ? opts.basis : rep.basis })
    : await planOfRep(t, C, rep, opts.planId);
  const loaded = await loadMeasures(t, C, rep.id, from, to);
  const calc = calcPlan(plan, (r) => measureOf(r, loaded, collected), target, net);
  const single = !plan.id && plan.rules.length === 1 ? plan.rules[0] : null;
  const basis = single ? single.measure : plan.id ? "PLAN" : rep.basis;
  const pct = single ? single.rate : 0;
  const base = r2(basis === "COLLECTED" ? collected : basis === "PROFIT" ? profit : net);
  const commission = calc.amount;
  const units = r3(loaded.lines.reduce((a, l) => a + l.units, 0));
  const ret = loaded.lines.filter((l) => l.ret);
  const returnsDetail = { units: r3(-ret.reduce((a, l) => a + l.units, 0)), net: r2(-ret.reduce((a, l) => a + l.net, 0)), priorUnits: r3(-ret.filter((l) => l.prior).reduce((a, l) => a + l.units, 0)), priorNet: r2(-ret.filter((l) => l.prior).reduce((a, l) => a + l.net, 0)) };
  const overlap = runs.filter((r: any) => iso(r.periodFrom) <= to && iso(r.periodTo) >= from);
  return {
    rep: { id: rep.id, name: rep.name, code: rep.code, phone: rep.phone, userName: rep.userName, commissionPct: n(rep.commissionPct), basis: rep.basis, basisName: BASIS_AR[rep.basis], targetMonthly: n(rep.targetMonthly), isActive: rep.isActive, isDemo: !!rep.isDemo, planId: rep.planId || null, employeeId: rep.employeeId || null, employeeName: rep.employeeName || null, team: rep.team || null },
    from, to, days,
    totals: { net: r2(net), returns: r2(returns), profit: r2(profit), marginPct: Math.abs(net) > 0.005 ? r2((profit / net) * 100) : 0, invoices: count, collected, collectedOnSpot: r2(onSpot), collectedLater: r2(later), due: r2(open.reduce((a: number, o: any) => a + n(o.due), 0)), late: r2(open.reduce((a: number, o: any) => a + n(o.late), 0)) },
    units, newCustomers: loaded.newCustomers, returnsDetail, calc,
    commission: { basis, basisName: plan.id ? plan.name : BASIS_AR[basis] || MEASURES[basis]?.ar, planName: plan.name, pct, base, amount: commission, settled: overlap.length > 0, settledRuns: overlap.map((r: any) => ({ id: r.id, number: r.number, from: iso(r.periodFrom), to: iso(r.periodTo), amount: n(r.amount), status: r.status })) },
    target: { amount: target, achievedPct: target > 0 ? r2((net / target) * 100) : null },
    invoices, receipts, customers: open.map((o: any) => ({ id: o.id, name: o.name, due: r2(n(o.due)), late: r2(n(o.late)), docs: o.docs })),
    runs: runs.map(runShape),
  };
}
const runShape = (r: any) => ({ id: r.id, number: r.number, repId: r.repId, repName: r.repName, from: iso(r.periodFrom), to: iso(r.periodTo), basis: r.basis, basisName: r.planName || BASIS_AR[r.basis] || r.basis, planName: r.planName || null, viaPayroll: r.status === "PAYROLL", detail: r.detail || null, pct: n(r.pct), base: n(r.baseAmount), amount: n(r.amount), status: r.status, paidAt: r.paidAt ? iso(r.paidAt) : null, createdBy: r.createdBy, createdAt: r.createdAt });

/** Every representative for a period on one table, and whether the ledger agrees with what is still owed to them. */
export async function commissionBoard(t: Db, C: string, q: any) {
  const { from, to } = repPeriod(q);
  const reps = await t.rows(`SELECT id FROM sales_reps WHERE company_id=$1 ORDER BY name`, [C]);
  const rows: any[] = [];
  for (const r of reps) {
    const s = await repStatement(t, C, r.id, { from, to });
    if (!s.rep.isActive && !s.invoices.length && !s.receipts.length) continue;
    rows.push({ id: s.rep.id, name: s.rep.name, team: s.rep.team, employeeId: s.rep.employeeId, planName: s.commission.planName, units: s.units, returns: s.returnsDetail.net, isActive: s.rep.isActive, basis: s.commission.basis, basisName: s.commission.basisName, pct: s.commission.pct, net: s.totals.net, profit: s.totals.profit, collected: s.totals.collected, invoices: s.totals.invoices, due: s.totals.due, base: s.commission.base, commission: s.commission.amount, settled: s.commission.settled, targetPct: s.target.achievedPct });
  }
  const none = await t.one(`SELECT COALESCE(SUM(i.taxable*COALESCE(i.exchange_rate,1)*${SIGN}),0) net, COUNT(*) FILTER (WHERE i.kind='INVOICE')::int c FROM invoices i WHERE i.company_id=$1 AND i.sales_rep_id IS NULL AND ${DOCS} AND i.date BETWEEN $2 AND $3`, [C, from, to]);
  const runs = await t.rows(`SELECT cr.*, r.name rep_name FROM commission_runs cr JOIN sales_reps r ON r.id=cr.rep_id WHERE cr.company_id=$1 ORDER BY cr.created_at DESC LIMIT 100`, [C]);
  const owed = r2(runs.filter((r: any) => r.status === "POSTED").reduce((a: number, r: any) => a + n(r.amount), 0));
  const led = await t.maybe(`SELECT COALESCE(SUM(l.credit-l.debit),0) b FROM journal_lines l JOIN accounts a ON a.id=l.account_id JOIN journal_entries e ON e.id=l.entry_id WHERE a.company_id=$1 AND a.system_key='COMMISSION_PAYABLE' AND e.status='POSTED'`, [C]);
  const openOwed = r2(n((await t.one(`SELECT COALESCE(SUM(amount),0) v FROM commission_runs WHERE company_id=$1 AND status='POSTED'`, [C])).v));
  return { from, to, rows, totals: { net: r2(rows.reduce((a, r) => a + r.net, 0)), collected: r2(rows.reduce((a, r) => a + r.collected, 0)), commission: r2(rows.reduce((a, r) => a + r.commission, 0)) },
    unassigned: { net: r2(n(none.net)), invoices: none.c }, runs: runs.map(runShape), payable: { owed: openOwed, ledger: r2(n(led?.b)), match: Math.abs(openOwed - n(led?.b)) < 0.01 }, listed: owed };
}

/** Settles the commission of a period: Dr sales commissions / Cr commissions payable. One settlement per period for a representative. */
export async function settleCommission(t: Db, C: string, user: string, repId: string, b: any) {
  const s = await repStatement(t, C, repId, b, { pct: b?.pct, basis: b?.basis });
  if (s.commission.settled) throw conflict(`سبق تسوية عمولة هذا المندوب لفترة متداخلة (${s.commission.settledRuns[0].number})`);
  if (!(s.commission.amount > 0)) throw bad("لا عمولة مستحقة في هذه الفترة");
  const date = isDate(b?.date) ? String(b.date) : s.to > today() ? today() : s.to;
  const viaPayroll = b?.payVia === "PAYROLL";
  if (viaPayroll && !s.rep.employeeId) throw bad("صرف العمولة مع الراتب يحتاج ربط المندوب بموظف");
  const number = await nextNumber(t, C, "COM", date);
  const detail = { net: s.totals.net, profit: s.totals.profit, collected: s.totals.collected, invoices: s.totals.invoices, units: s.units, returns: s.returnsDetail, lines: s.calc.lines, gross: s.calc.gross, notes: s.calc.notes, achievedPct: s.calc.achievedPct, target: s.calc.target };
  const run = await t.insert("commission_runs", { companyId: C, number, repId: s.rep.id, periodFrom: s.from, periodTo: s.to, basis: s.commission.basis, pct: s.commission.pct, baseAmount: s.commission.base, amount: s.commission.amount,
    planName: s.commission.planName, detail: JSON.stringify(detail), status: viaPayroll ? "PAYROLL" : "POSTED", createdBy: user, isDemo: s.rep.isDemo });
  if (viaPayroll) {
    // with the salary: the payroll run carries it as an earning and expenses it there — no separate accrual
    const item = await saveItem(t, C, user, { employeeId: s.rep.employeeId, kind: "COMMISSION", amount: s.commission.amount, date, period: date.slice(0, 7), note: `عمولة ${s.from} — ${s.to} (${number})` });
    await t.exec(`UPDATE commission_runs SET payroll_item_id=$2 WHERE id=$1`, [run.id, item.id]);
    return { ...runShape({ ...run, repName: s.rep.name }), payrollItemId: item.id, payrollPeriod: date.slice(0, 7) };
  }
  const A = await commissionAccounts(t, C);
  const e = await post(t, C, { date, type: "MANUAL", sourceType: "COMMISSION", sourceId: run.id, reference: number, memo: `عمولة المندوب ${s.rep.name} عن ${s.from} — ${s.to} (${s.commission.planName})`, createdBy: user, isDemo: s.rep.isDemo,
    lines: [{ account: A.expense, debit: s.commission.amount }, { account: A.payable, credit: s.commission.amount }] });
  await t.exec(`UPDATE commission_runs SET entry_id=$2 WHERE id=$1`, [run.id, e!.id]);
  return { ...runShape({ ...run, repName: s.rep.name }), entryId: e!.id };
}
/** Settles every active representative with something due for the period; reports each one's outcome. */
export async function settleAll(t: Db, C: string, user: string, b: any) {
  const reps = await t.rows(`SELECT id, name, employee_id FROM sales_reps WHERE company_id=$1 AND is_active ORDER BY name`, [C]);
  const done: any[] = [], skipped: { name: string; reason: string }[] = [];
  for (const r of reps) {
    try { const run = await t.savepoint(() => settleCommission(t, C, user, r.id, { from: b?.from, to: b?.to, date: b?.date, payVia: b?.payVia === "PAYROLL" && r.employeeId ? "PAYROLL" : undefined })); done.push({ name: r.name, number: run.number, amount: run.amount, viaPayroll: run.viaPayroll }); }
    catch (e: any) { skipped.push({ name: r.name, reason: e?.message || "تعذّرت التسوية" }); }
  }
  return { settled: done, skipped, total: r2(done.reduce((a, x) => a + x.amount, 0)) };
}
/** Representatives made from employees (a service company whose staff all earn commission). */
export async function repsFromEmployees(t: Db, C: string, b: any) {
  const ids = (Array.isArray(b?.employeeIds) ? b.employeeIds : []).map(String).filter((x: string) => UUID.test(x)).slice(0, 500);
  if (!ids.length) throw bad("اختر موظفين");
  const planId = b?.planId ? (await t.one(`SELECT id FROM commission_plans WHERE id=$1 AND company_id=$2`, [UUID.test(String(b.planId)) ? b.planId : null, C], "الخطة غير موجودة")).id : null;
  const emps = await t.rows(`SELECT e.id, e.name, e.code, e.department FROM employees e WHERE e.company_id=$1 AND e.id = ANY($2::uuid[]) AND NOT EXISTS (SELECT 1 FROM sales_reps r WHERE r.company_id=$1 AND r.employee_id=e.id)`, [C, `{${ids.join(",")}}`]);
  let created = 0;
  for (const e of emps) {
    const taken = await t.maybe(`SELECT 1 FROM sales_reps WHERE company_id=$1 AND name=$2`, [C, e.name]);
    await t.insert("sales_reps", { companyId: C, name: taken ? `${e.name} (${e.code || String(e.id).slice(0, 4)})` : e.name, code: e.code || null, employeeId: e.id, planId, team: e.department || null, targetMonthly: Math.max(0, r2(num(b?.targetMonthly))) });
    created++;
  }
  return { created, skipped: ids.length - created };
}
/** What each representative would earn in the period under each active plan — to choose between ways of paying. */
export async function comparePlans(t: Db, C: string, q: any) {
  const { from, to } = repPeriod(q);
  const plans = await t.rows(`SELECT id, name FROM commission_plans WHERE company_id=$1 AND is_active ORDER BY name`, [C]);
  const reps = await t.rows(`SELECT id, name FROM sales_reps WHERE company_id=$1 AND is_active ORDER BY name`, [C]);
  const rows: any[] = [];
  for (const r of reps) {
    const cur = await repStatement(t, C, r.id, { from, to });
    const by: Record<string, number> = {};
    for (const p of plans) by[p.id] = (await repStatement(t, C, r.id, { from, to }, { planId: p.id })).commission.amount;
    rows.push({ id: r.id, name: r.name, net: cur.totals.net, units: cur.units, current: cur.commission.amount, currentPlan: cur.commission.planName, byPlan: by });
  }
  return { from, to, plans: plans.map((p: any) => ({ id: p.id, name: p.name, total: r2(rows.reduce((a, r) => a + (r.byPlan[p.id] || 0), 0)) })), rows, currentTotal: r2(rows.reduce((a, r) => a + r.current, 0)) };
}

export async function payCommission(t: Db, C: string, user: string, id: string, b: any) {
  const run = await t.one(`SELECT cr.*, r.name rep_name FROM commission_runs cr JOIN sales_reps r ON r.id=cr.rep_id WHERE cr.id=$1 AND cr.company_id=$2 FOR UPDATE OF cr`, [UUID.test(id) ? id : null, C], "التسوية غير موجودة");
  if (run.status === "PAYROLL") throw conflict("هذه العمولة تُصرف مع الراتب من مسير الرواتب");
  if (run.status !== "POSTED") throw conflict(run.status === "PAID" ? "صُرفت هذه العمولة" : "التسوية ملغاة");
  const cash = await t.one(`SELECT * FROM accounts WHERE id=$1 AND company_id=$2 AND is_cash_bank AND NOT is_group`, [UUID.test(String(b?.accountId)) ? b.accountId : null, C], "اختر صندوقاً أو بنكاً");
  const date = isDate(b?.date) ? String(b.date) : today();
  const A = await commissionAccounts(t, C);
  const e = await post(t, C, { date, type: "PAYMENT", sourceType: "COMMISSION", sourceId: run.id, reference: run.number, memo: `صرف عمولة المندوب ${run.repName} — ${run.number}`, createdBy: user, isDemo: !!run.isDemo,
    lines: [{ account: A.payable, debit: n(run.amount) }, { account: cash.id, credit: n(run.amount) }] });
  await t.exec(`UPDATE commission_runs SET status='PAID', pay_entry_id=$2, paid_at=$3 WHERE id=$1`, [run.id, e!.id, date]);
  return { ...runShape({ ...run, status: "PAID", paidAt: date }), payEntryId: e!.id };
}

/** Cancels a settlement: its journal is reversed, and the payment too when it was paid. */
export async function cancelCommission(t: Db, C: string, user: string, id: string) {
  const run = await t.one(`SELECT * FROM commission_runs WHERE id=$1 AND company_id=$2 FOR UPDATE`, [UUID.test(id) ? id : null, C], "التسوية غير موجودة");
  if (run.status === "CANCELLED") throw conflict("التسوية ملغاة");
  if (run.status === "PAYROLL" && run.payrollItemId) {
    // handed to the payroll: it can be taken back only while no payroll run has included it
    const item = await t.maybe(`SELECT status FROM payroll_items WHERE id=$1`, [run.payrollItemId]);
    if (item && item.status !== "OPEN") throw conflict("دخلت العمولة في مسير رواتب — احذف المسير المسودة أولاً أو صحّحها في الشهر التالي");
    if (item) await t.exec(`DELETE FROM payroll_items WHERE id=$1`, [run.payrollItemId]);
  }
  await t.exec(`UPDATE commission_runs SET status='CANCELLED' WHERE id=$1`, [run.id]);
  const td = today();
  if (run.payEntryId) await reverse(t, C, run.payEntryId, td, `إلغاء صرف عمولة ${run.number}`, user);
  if (run.entryId) await reverse(t, C, run.entryId, td, `إلغاء تسوية عمولة ${run.number}`, user);
  return { ok: true };
}

/** A commission journal is undone from the commissions screen, so the settlement and the ledger stay together. */
export async function commissionGuardOnReverse(t: Db, C: string, entryId: string) {
  const e = await t.maybe(`SELECT source_type, source_id FROM journal_entries WHERE id=$1 AND company_id=$2`, [entryId, C]);
  if (e?.sourceType !== "COMMISSION") return;
  const run = await t.maybe(`SELECT number, status FROM commission_runs WHERE id=$1`, [e.sourceId]);
  if (run && run.status !== "CANCELLED") throw conflict(`هذا قيد تسوية العمولة ${run.number} — ألغِ التسوية من شاشة عمولات المندوبين`);
}

/**
 * Sample representatives for the demo data: four of them on three ways of paying (a plain rate, a plan with bands and a
 * target bonus, units bands paying fixed amounts), the sample customers and their sales shared between them, and last
 * month's commission of the first settled and paid.
 */
export async function seedRepsExample(t: Db, C: string, user: string) {
  if (await t.maybe(`SELECT 1 FROM sales_reps WHERE company_id=$1 AND is_demo`, [C])) return;
  const none = { categoryIds: [], productIds: [] };
  const tiered = await t.insert("commission_plans", { companyId: C, name: "شرائح تصاعدية ومكافأة هدف", description: "1% حتى 50 ألفاً، 2% لما بعدها حتى 100 ألف، 3% لما فوقها — ومكافأة عند تحقيق الهدف", isDemo: true, gatePct: null, cap: 15000,
    rules: JSON.stringify([{ label: "عمولة على صافي المبيعات", measure: "SALES", method: "TIER_MARGINAL", rate: 0, tiers: [{ from: 0, value: 1 }, { from: 50000, value: 2 }, { from: 100000, value: 3 }], ...none },
      { label: "مكافأة تحقيق الهدف", measure: "SALES", method: "TARGET_FIXED", rate: 0, tiers: [{ from: 100, value: 1000 }, { from: 120, value: 2000 }], ...none }]) });
  const units = await t.insert("commission_plans", { companyId: C, name: "مبلغ مقطوع حسب الوحدات", description: "500 وحدة → 400، 1500 وحدة → 1000، 3000 وحدة → 2500 — وعن كل عميل جديد 50", isDemo: true,
    rules: JSON.stringify([{ label: "مبلغ مقطوع حسب الوحدات المباعة", measure: "UNITS", method: "TIER_FIXED", rate: 0, tiers: [{ from: 500, value: 400 }, { from: 1500, value: 1000 }, { from: 3000, value: 2500 }], ...none },
      { label: "عن كل عميل جديد", measure: "NEW_CUSTOMERS", method: "RATE", rate: 50, tiers: [], ...none }]) });
  const a = await t.insert("sales_reps", { companyId: C, code: "R1", name: "فهد العتيبي", commissionPct: 2, basis: "SALES", targetMonthly: 120000, team: "الرياض", isDemo: true });
  const b = await t.insert("sales_reps", { companyId: C, code: "R2", name: "سارة القحطاني", commissionPct: 3, basis: "COLLECTED", targetMonthly: 80000, team: "الرياض", isDemo: true });
  const c = await t.insert("sales_reps", { companyId: C, code: "R3", name: "ماجد الحربي", commissionPct: 0, basis: "SALES", targetMonthly: 60000, team: "جدة", planId: tiered.id, isDemo: true });
  const d = await t.insert("sales_reps", { companyId: C, code: "R4", name: "نورة الدوسري", commissionPct: 0, basis: "SALES", targetMonthly: 0, team: "جدة", planId: units.id, isDemo: true });
  const R = [a, b, c, d];
  await t.exec(`UPDATE partners p SET sales_rep_id = (ARRAY[$2,$3,$4,$5]::uuid[])[(x.rn % 4) + 1], salesperson = (ARRAY[$6,$7,$8,$9]::text[])[(x.rn % 4) + 1]
     FROM (SELECT id, row_number() OVER (ORDER BY name) rn FROM partners WHERE company_id=$1 AND is_demo AND is_customer AND COALESCE(code,'') <> 'WALKIN') x WHERE p.id = x.id`, [C, ...R.map((r) => r.id), ...R.map((r) => r.name)]);
  await t.exec(`UPDATE invoices i SET sales_rep_id = p.sales_rep_id, salesperson = p.salesperson FROM partners p WHERE i.company_id=$1 AND i.is_demo AND i.direction='SALE' AND i.partner_id=p.id AND p.sales_rep_id IS NOT NULL AND COALESCE(i.channel,'') <> 'POS'`, [C]);
  const td = today(), m0 = td.slice(0, 8) + "01";
  const prevEnd = new Date(Date.parse(m0) - 864e5).toISOString().slice(0, 10), prevStart = prevEnd.slice(0, 8) + "01";
  try {
    await t.savepoint(async () => {
      const run = await settleCommission(t, C, user, a.id, { from: prevStart, to: prevEnd });
      const bank = await t.maybe(`SELECT id FROM accounts WHERE company_id=$1 AND system_key='BANK'`, [C]);
      if (bank) await payCommission(t, C, user, run.id, { accountId: bank.id, date: m0 });
    });
  } catch (e) { console.error("[demo] commission example", (e as any)?.message); }
}
