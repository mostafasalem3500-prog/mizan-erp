/**
 * 3.67.0 — more for the three sector modules.
 *
 *  • Manufacturing: stoppages of work centres with their reasons, OEE (availability × performance × quality) per
 *    centre, a KPI page (on-time delivery, lead time, yield, cost variance, WIP age, stoppages by reason), a service
 *    interval per work centre, and repeating an order.
 *  • Subscriptions: a KPI page (MRR movement month by month, churn by reason, lifetime value, trial conversion, the
 *    billing expected over the coming months, retention by starting month) and the renewals to remind.
 *  • Rentals: a KPI page (fleet utilisation, revenue per available day, late returns, idle assets, six months of
 *    history), hand-over inspections at delivery and return with what changed between them, and a service interval.
 *
 * Availability is run time ÷ (run time + recorded stoppages): idle time with no order is not a stoppage, it shows in
 * utilisation. Performance is the planned minutes of what was made ÷ the minutes it took. Quality is good ÷ (good + scrap).
 */
import { Db } from "../db/pool";
import { AppError, bad, conflict, num, r2, isDate, today, addDays, addMonths } from "../lib/core";
import * as mf from "./manufacturing";
import * as sb from "./subscriptions";
import * as rn from "./rentals";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const uid = (x: any) => (UUID.test(String(x || "")) ? String(x) : null);
const n = (x: any) => Number(x || 0);
const iso = (d: any) => (d ? (d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10)) : null);
const txt = (x: any, max = 300) => (x === undefined || x === null || String(x).trim() === "" ? null : String(x).trim().slice(0, max));
const days = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5) + 1; // inclusive
const pct = (a: number, b: number) => (b ? r2((a / b) * 100) : null);
const range = (q: any, defMonths = 0) => { const to = isDate(q?.to) ? String(q.to) : today(); const from = isDate(q?.from) ? String(q.from) : defMonths ? addMonths(to.slice(0, 8) + "01", -defMonths) : to.slice(0, 8) + "01"; if (from > to) throw bad("بداية الفترة بعد نهايتها"); return { from, to }; };
const monthsBack = (to: string, k: number) => { const m0 = addMonths(to.slice(0, 8) + "01", -(k - 1)); const out: string[] = []; for (let i = 0; i < k; i++) out.push(addMonths(m0, i).slice(0, 7)); return { m0, months: out }; };

// ═══════════════════════════ manufacturing ═══════════════════════════

export const DOWNTIME_REASONS: Record<string, string> = { BREAKDOWN: "عطل", MAINTENANCE: "صيانة", SETUP: "تجهيز وتغيير", NO_MATERIAL: "انتظار مواد", NO_OPERATOR: "لا يوجد مشغّل", QUALITY: "مشكلة جودة", POWER: "انقطاع كهرباء", OTHER: "أخرى" };

export async function addDowntime(t: Db, C: string, user: string, b: any, opts: { isDemo?: boolean } = {}) {
  const wc = await t.one(`SELECT id, name, last_maint_date FROM mfg_work_centers WHERE id=$1 AND company_id=$2`, [uid(b.workCenterId), C], "اختر مركز العمل");
  const date = isDate(b.date) ? String(b.date) : today();
  if (date > today()) throw bad("تاريخ التوقف لا يكون في المستقبل");
  const minutes = r2(num(b.minutes)); if (!(minutes > 0) || minutes > 24 * 60) throw bad("مدة التوقف بالدقائق، أكبر من صفر ولا تزيد على يوم");
  const reason = String(b.reason || ""); if (!DOWNTIME_REASONS[reason]) throw bad("اختر سبب التوقف");
  const orderId = uid(b.orderId) ? (await t.one(`SELECT id FROM mfg_orders WHERE id=$1 AND company_id=$2`, [b.orderId, C], "أمر التصنيع غير موجود")).id : null;
  const row = await t.insert("mfg_downtime", { companyId: C, workCenterId: wc.id, orderId, date, minutes, reason, notes: txt(b.notes, 300), createdBy: user, isDemo: !!opts.isDemo });
  // a stoppage for maintenance is the centre's last service
  if (reason === "MAINTENANCE" && (!wc.lastMaintDate || iso(wc.lastMaintDate)! < date)) await t.update("mfg_work_centers", { id: wc.id }, { lastMaintDate: date });
  return { id: row.id, workCenterId: wc.id, workCenter: wc.name, date, minutes, reason, reasonAr: DOWNTIME_REASONS[reason], notes: row.notes };
}
export async function listDowntime(t: Db, C: string, q: any = {}) {
  const { from, to } = range(q);
  const p: any[] = [C, from, to]; let w = "";
  if (uid(q.workCenterId)) { p.push(q.workCenterId); w = ` AND d.work_center_id=$4`; }
  const rows = await t.rows(`SELECT d.*, w.name work_center, w.code, o.number order_number FROM mfg_downtime d JOIN mfg_work_centers w ON w.id=d.work_center_id LEFT JOIN mfg_orders o ON o.id=d.order_id WHERE d.company_id=$1 AND d.date BETWEEN $2 AND $3${w} ORDER BY d.date DESC, d.created_at DESC LIMIT 500`, p);
  return rows.map((d: any) => ({ id: d.id, workCenterId: d.workCenterId, workCenter: d.workCenter, code: d.code, orderId: d.orderId, orderNumber: d.orderNumber, date: iso(d.date), minutes: n(d.minutes), reason: d.reason, reasonAr: DOWNTIME_REASONS[d.reason] || d.reason, notes: d.notes, createdBy: d.createdBy }));
}
export async function deleteDowntime(t: Db, C: string, id: string) {
  const r = await t.exec(`DELETE FROM mfg_downtime WHERE id=$1 AND company_id=$2`, [uid(id), C]);
  if (!r) throw new AppError(404, "السجل غير موجود", "NOT_FOUND");
  return { ok: true };
}
/** The service interval of a work centre (days) and the day it was last serviced. */
export async function setCentreService(t: Db, C: string, id: string, b: any) {
  const wc = await t.one(`SELECT id FROM mfg_work_centers WHERE id=$1 AND company_id=$2`, [uid(id), C], "مركز العمل غير موجود");
  const every = b.everyDays === undefined || b.everyDays === null || b.everyDays === "" ? null : Math.round(num(b.everyDays));
  if (every !== null && (every < 1 || every > 3650)) throw bad("فترة الصيانة بالأيام، من 1 إلى 3650");
  const last = b.lastDate === undefined ? undefined : isDate(b.lastDate) ? String(b.lastDate) : null;
  if (last && last > today()) throw bad("تاريخ آخر صيانة لا يكون في المستقبل");
  await t.update("mfg_work_centers", { id: wc.id }, { maintEveryDays: every, ...(last === undefined ? {} : { lastMaintDate: last }) });
  return { ok: true };
}
/** Work centres whose service is due (or within `within` days). */
export async function centreServiceDue(t: Db, C: string, within = 7) {
  const td = today();
  const rows = await t.rows(`SELECT id, code, name, maint_every_days, last_maint_date, created_at FROM mfg_work_centers WHERE company_id=$1 AND is_active AND maint_every_days IS NOT NULL`, [C]);
  return rows.map((w: any) => { const base = iso(w.lastMaintDate) || iso(w.createdAt)!; const due = addDays(base, w.maintEveryDays); return { id: w.id, code: w.code, name: w.name, everyDays: w.maintEveryDays, lastDate: iso(w.lastMaintDate), dueDate: due, daysLeft: days(td, due) - 1, overdue: due < td }; })
    .filter((w) => w.daysLeft <= within).sort((a, b) => a.daysLeft - b.daysLeft);
}

export async function mfgKpi(t: Db, C: string, q: any = {}) {
  const { from, to } = range(q);
  const span = days(from, to);
  const td = today();
  const [centers, labor, down, done, open, scrapV] = await Promise.all([
    t.rows(`SELECT id, code, name, kind, capacity_hours, units, efficiency_pct, maint_every_days, last_maint_date, created_at FROM mfg_work_centers WHERE company_id=$1 AND is_active ORDER BY code`, [C]),
    t.rows(`SELECT work_center_id, COALESCE(SUM(minutes),0) minutes FROM mfg_moves WHERE company_id=$1 AND kind='LABOR' AND date BETWEEN $2 AND $3 AND work_center_id IS NOT NULL GROUP BY 1`, [C, from, to]),
    t.rows(`SELECT work_center_id, reason, COALESCE(SUM(minutes),0) minutes, COUNT(*)::int c FROM mfg_downtime WHERE company_id=$1 AND date BETWEEN $2 AND $3 GROUP BY 1,2`, [C, from, to]),
    t.rows(`SELECT o.*, p.name product_name FROM mfg_orders o JOIN products p ON p.id=o.product_id WHERE o.company_id=$1 AND o.status='DONE' AND (o.closed_at AT TIME ZONE 'Asia/Riyadh')::date BETWEEN $2 AND $3`, [C, from, to]),
    t.rows(`SELECT o.id, o.number, o.status, o.wip, o.date, o.due_date, o.qty, o.produced_qty, p.name FROM mfg_orders o JOIN products p ON p.id=o.product_id WHERE o.company_id=$1 AND o.status IN ('CONFIRMED','IN_PROGRESS')`, [C]),
    t.one(`SELECT COALESCE(SUM(value),0) v FROM mfg_moves WHERE company_id=$1 AND kind='SCRAP' AND date BETWEEN $2 AND $3`, [C, from, to]),
  ]);
  const L = new Map(labor.map((r: any) => [r.workCenterId, n(r.minutes)]));
  const D = new Map<string, number>(); const byReason = new Map<string, { minutes: number; count: number }>();
  for (const d of down) { D.set(d.workCenterId, (D.get(d.workCenterId) || 0) + n(d.minutes)); const g = byReason.get(d.reason) || { minutes: 0, count: 0 }; g.minutes += n(d.minutes); g.count += d.c; byReason.set(d.reason, g); }
  // per centre: the planned minutes of the stages finished on orders closed in the period, against the minutes they took
  const perf = new Map<string, { planned: number; actual: number; good: number; scrap: number }>();
  let good = 0, scrap = 0, std = 0, actual = 0, onTime = 0, withDue = 0, lead = 0;
  for (const o of done) {
    const produced = n(o.producedQty), sc = n(o.scrapQty), share = n(o.qty) ? Math.min(1, (produced + sc) / n(o.qty)) : 1;
    good += produced; scrap += sc; std += n(o.stdUnitCost) * produced; actual += n(o.receivedValue);
    const closed = iso(new Date(new Date(o.closedAt).getTime() + 3 * 3600e3))!;
    if (o.dueDate) { withDue++; if (closed <= iso(o.dueDate)!) onTime++; }
    lead += Math.max(0, days(iso(o.date)!, closed) - 1);
    for (const op of o.ops || []) {
      if (!op.workCenterId) continue;
      const g = perf.get(op.workCenterId) || { planned: 0, actual: 0, good: 0, scrap: 0 };
      g.planned += n(op.plannedMin) * share; g.actual += n(op.actualMin); g.good += produced; g.scrap += sc; perf.set(op.workCenterId, g);
    }
  }
  const cap1 = (x: number | null) => (x === null ? null : Math.min(100, x));
  const rows = centers.map((w: any) => {
    const run = L.get(w.id) || 0, stop = D.get(w.id) || 0, pf = perf.get(w.id);
    const availability = run + stop > 0 ? pct(run, run + stop) : null;
    const performance = pf && pf.actual > 0 ? pct(pf.planned, pf.actual) : null;
    const quality = pf && pf.good + pf.scrap > 0 ? pct(pf.good, pf.good + pf.scrap) : null;
    const oee = availability !== null && performance !== null && quality !== null ? r2((availability / 100) * (cap1(performance)! / 100) * (quality / 100) * 100) : null;
    const capH = n(w.capacityHours) * Math.max(1, n(w.units)) * span;
    const base = iso(w.lastMaintDate) || iso(w.createdAt)!;
    const dueDate = w.maintEveryDays ? addDays(base, w.maintEveryDays) : null;
    return { id: w.id, code: w.code, name: w.name, kind: w.kind, runHours: r2(run / 60), stopHours: r2(stop / 60), capacityHours: r2(capH), utilizationPct: capH ? r2((run / 60 / capH) * 100) : null,
      availability, performance, quality, oee, everyDays: w.maintEveryDays || null, lastService: iso(w.lastMaintDate), serviceDue: dueDate, serviceOverdue: !!dueDate && dueDate < td };
  });
  const stopMin = [...byReason.values()].reduce((a, v) => a + v.minutes, 0);
  const tRun = [...L.values()].reduce((a, v) => a + v, 0) / 60, tStop = stopMin / 60;
  const withOee = rows.filter((r) => r.oee !== null && r.runHours > 0);
  const oee = withOee.length ? r2(withOee.reduce((a, r) => a + r.oee! * r.runHours, 0) / withOee.reduce((a, r) => a + r.runHours, 0)) : null;
  const wip = r2(open.reduce((a: number, o: any) => a + n(o.wip), 0));
  const oldest = open.filter((o: any) => n(o.wip) !== 0).map((o: any) => ({ id: o.id, number: o.number, name: o.name, wip: n(o.wip), ageDays: Math.max(0, days(iso(o.date)!, td) - 1), dueDate: iso(o.dueDate), late: !!o.dueDate && iso(o.dueDate)! < td })).sort((a, b) => b.ageDays - a.ageDays).slice(0, 8);
  // six months of history: what was received into stock, the orders closed, and the yield
  const { m0, months } = monthsBack(to, 6);
  const tr = await t.rows(`SELECT to_char(date,'YYYY-MM') m, COALESCE(SUM(value) FILTER (WHERE kind IN ('RECEIPT','BYPRODUCT')),0) received, COALESCE(SUM(qty) FILTER (WHERE kind='RECEIPT'),0) good, COALESCE(SUM(qty) FILTER (WHERE kind='SCRAP'),0) scrap FROM mfg_moves WHERE company_id=$1 AND date BETWEEN $2 AND $3 GROUP BY 1`, [C, m0, to]);
  const tc = await t.rows(`SELECT to_char((closed_at AT TIME ZONE 'Asia/Riyadh')::date,'YYYY-MM') m, COUNT(*)::int c FROM mfg_orders WHERE company_id=$1 AND status='DONE' AND (closed_at AT TIME ZONE 'Asia/Riyadh')::date BETWEEN $2 AND $3 GROUP BY 1`, [C, m0, to]);
  const TR = new Map(tr.map((r: any) => [r.m, r])), TC = new Map(tc.map((r: any) => [r.m, r.c]));
  return {
    from, to, days: span, reasons: DOWNTIME_REASONS,
    kpis: {
      oee, availability: tRun + tStop > 0 ? pct(tRun, tRun + tStop) : null, ordersClosed: done.length, producedValue: r2(actual), producedQty: r2(good),
      onTimePct: withDue ? pct(onTime, withDue) : null, onTime, withDue, leadDays: done.length ? r2(lead / done.length) : null,
      yieldPct: good + scrap > 0 ? pct(good, good + scrap) : null, scrapValue: r2(scrapV.v), costVariancePct: std > 0 ? r2(((actual - std) / std) * 100) : null, costVariance: std > 0 ? r2(actual - std) : null,
      wip, openOrders: open.length, lateOpen: open.filter((o: any) => o.dueDate && iso(o.dueDate)! < td).length, stopHours: r2(tStop), runHours: r2(tRun), perDay: r2(actual / span),
    },
    centers: rows,
    stoppages: [...byReason.entries()].map(([k, v]) => ({ reason: k, reasonAr: DOWNTIME_REASONS[k] || k, hours: r2(v.minutes / 60), count: v.count, sharePct: stopMin > 0 ? r2((v.minutes / stopMin) * 100) : 0 })).sort((a, b) => b.hours - a.hours),
    oldest,
    serviceDue: rows.filter((r) => r.serviceDue && days(td, r.serviceDue) - 1 <= 7).map((r) => ({ id: r.id, name: r.name, dueDate: r.serviceDue, overdue: r.serviceOverdue })),
    trend: months.map((m) => { const r: any = TR.get(m); const g = n(r?.good), s = n(r?.scrap); return { month: m, received: r2(n(r?.received)), orders: TC.get(m) || 0, yieldPct: g + s > 0 ? pct(g, g + s) : null }; }),
  };
}

/** A new draft order like an earlier one: same item, bill of materials, warehouses and customer — a new quantity and dates if given. */
export async function duplicateOrder(t: Db, company: any, user: string, id: string, b: any = {}) {
  const o = await t.one(`SELECT * FROM mfg_orders WHERE id=$1 AND company_id=$2`, [uid(id), company.id], "أمر التصنيع غير موجود");
  const date = isDate(b.date) ? String(b.date) : today();
  // the same gap between the order's day and its due day
  const gap = o.dueDate ? Math.max(0, days(iso(o.date)!, iso(o.dueDate)!) - 1) : null;
  const made = await mf.createOrder(t, company, user, { productId: o.productId, bomId: o.bomId, qty: b.qty === undefined || b.qty === "" || b.qty === null ? n(o.qty) : b.qty, date, plannedStart: date,
    dueDate: isDate(b.dueDate) ? String(b.dueDate) : gap === null ? null : addDays(date, gap), warehouseId: o.warehouseId, outputWarehouseId: o.outputWarehouseId, partnerId: o.partnerId, costCenterId: o.costCenterId, priority: o.priority,
    notes: txt(b.notes, 500) || `تكرار للأمر ${o.number}` });
  return { id: made.id, number: made.number, from: o.number };
}

// ═══════════════════════════ subscriptions ═══════════════════════════

const liveAt = (s: any, d: string) => s.startDate <= d && !(s.trialEnd && s.trialEnd >= d) && !(s.cancelledDate && s.cancelledDate <= d) && !(s.status === "EXPIRED" && s.currentTo && s.currentTo < d) && !(s.status === "TRIAL");
const monthly = (s: any) => sb.monthlyOf(s.value, s.period);

export async function subsKpi(t: Db, C: string, q: any = {}) {
  const td = today();
  const k = Math.max(3, Math.min(12, Number(q.months) || 6));
  const all = await sb.listSubscriptions(t, C);
  const { months } = monthsBack(td, k);
  // MRR movement: who was running at the end of each month against the month before (at today's prices — past prices are not kept)
  const movement = months.map((m) => {
    const first = m + "-01", prevEnd = addDays(first, -1), end = [addDays(addMonths(first, 1), -1), td].sort()[0];
    const before = all.filter((s) => liveAt(s, prevEnd)), after = all.filter((s) => liveAt(s, end));
    const B = new Set(before.map((s) => s.id)), A = new Set(after.map((s) => s.id));
    const fresh = after.filter((s) => !B.has(s.id)), gone = before.filter((s) => !A.has(s.id));
    return { month: m, start: r2(before.reduce((x, s) => x + monthly(s), 0)), added: r2(fresh.reduce((x, s) => x + monthly(s), 0)), lost: r2(gone.reduce((x, s) => x + monthly(s), 0)), end: r2(after.reduce((x, s) => x + monthly(s), 0)),
      newSubs: fresh.length, lostSubs: gone.length, subscribers: after.length, churnPct: before.length ? r2((gone.length / before.length) * 100) : null };
  });
  const ended = all.filter((s) => ["CANCELLED", "EXPIRED"].includes(s.status) || s.cancelAtPeriodEnd);
  const reasons = new Map<string, { count: number; mrr: number }>();
  for (const s of ended) { const key = s.status === "EXPIRED" && !s.cancelCode ? "EXPIRED" : s.cancelCode || "UNKNOWN"; const g = reasons.get(key) || { count: 0, mrr: 0 }; g.count++; g.mrr += monthly(s); reasons.set(key, g); }
  const reasonAr = (c: string) => sb.CANCEL_CODES[c] || (c === "EXPIRED" ? "انتهت المدة ولم يجدَّد" : "لم يُسجَّل السبب");
  const active = all.filter((s) => s.status === "ACTIVE");
  const mrr = r2(active.reduce((x, s) => x + monthly(s), 0));
  const arpu = active.length ? r2(mrr / active.length) : 0;
  const churns = movement.filter((m) => m.churnPct !== null).map((m) => m.churnPct as number);
  const avgChurn = churns.length ? r2(churns.reduce((a, b) => a + b, 0) / churns.length) : null;
  // trials: of those whose trial has ended, how many went on to a paid period
  const trialsDone = all.filter((s) => s.trialEnd && s.trialEnd < td);
  const converted = trialsDone.filter((s) => s.currentFrom && s.currentFrom > s.trialEnd);
  // what the coming months are expected to bill: every renewal date that falls in them, at the subscriber's price
  const forecast: { month: string; amount: number; renewals: number }[] = [];
  for (let i = 0; i < 3; i++) forecast.push({ month: addMonths(td.slice(0, 8) + "01", i).slice(0, 7), amount: 0, renewals: 0 });
  const horizon = addDays(addMonths(td.slice(0, 8) + "01", 3), -1);
  for (const s of all) {
    if (!["ACTIVE", "TRIAL"].includes(s.status) || !s.nextBillDate || s.cancelAtPeriodEnd) continue;
    let d: string = s.nextBillDate;
    for (let i = 0; i < 60 && d <= horizon; i++) {
      if (s.endDate && d > s.endDate) break;
      const f = forecast.find((x) => x.month === d.slice(0, 7)); if (f && d >= td) { f.amount += s.value; f.renewals++; }
      d = addDays(sb.periodEnd(d, s.period), 1);
      if (!s.autoRenew) break;
    }
  }
  // retention: of those who started paying in a month, how many are still running at the end of each month after
  const cohorts = months.map((cm, ci) => {
    const mine = all.filter((s) => (s.trialEnd ? addDays(s.trialEnd, 1) : s.startDate).slice(0, 7) === cm && s.status !== "TRIAL");
    return { cohort: cm, size: mine.length, cells: months.slice(ci).map((m, off) => { const end = [addDays(addMonths(m + "-01", 1), -1), td].sort()[0]; const c = mine.filter((s) => liveAt(s, end) || (off === 0 && s.startDate <= end)).length; return { offset: off, month: m, subscribers: c, pct: mine.length ? r2((c / mine.length) * 100) : null }; }) };
  });
  const plans = new Map<string, { name: string; subscribers: number; mrr: number }>();
  for (const s of active) { const g = plans.get(s.planId) || { name: s.planName, subscribers: 0, mrr: 0 }; g.subscribers++; g.mrr += monthly(s); plans.set(s.planId, g); }
  return {
    asOf: td, months,
    kpis: { mrr, arr: r2(mrr * 12), active: active.length, arpu, avgChurnPct: avgChurn, ltv: avgChurn && avgChurn > 0 ? r2(arpu / (avgChurn / 100)) : null, lifetimeMonths: avgChurn && avgChurn > 0 ? r2(100 / avgChurn) : null,
      trialConversionPct: trialsDone.length ? r2((converted.length / trialsDone.length) * 100) : null, trialsDone: trialsDone.length, trialsConverted: converted.length,
      withCoupon: all.filter((s) => s.couponLeft > 0 && ["ACTIVE", "TRIAL"].includes(s.status)).length, pastDue: all.filter((s) => s.pastDue).length, pastDueAmount: r2(all.filter((s) => s.pastDue).reduce((x, s) => x + s.due, 0)) },
    movement, forecast: forecast.map((f) => ({ ...f, amount: r2(f.amount) })),
    reasons: [...reasons.entries()].map(([code, v]) => ({ code, name: reasonAr(code), count: v.count, mrr: r2(v.mrr), sharePct: ended.length ? r2((v.count / ended.length) * 100) : 0 })).sort((a, b) => b.count - a.count),
    cohorts, plans: [...plans.values()].map((p) => ({ ...p, mrr: r2(p.mrr), sharePct: mrr > 0 ? r2((p.mrr / mrr) * 100) : 0 })).sort((a, b) => b.mrr - a.mrr),
    cancelCodes: sb.CANCEL_CODES,
  };
}

/** Subscribers whose period ends within the coming days: who to remind, what they will pay, and a message ready to send. */
export async function subsRenewals(t: Db, company: any, q: any = {}) {
  const td = today();
  const within = Math.max(1, Math.min(90, Number(q.days) || 14));
  const until = addDays(td, within);
  const all = (await sb.listSubscriptions(t, company.id, { status: "LIVE" })).filter((s) => s.status !== "PAUSED" && s.currentTo && s.currentTo >= td && s.currentTo <= until);
  return {
    asOf: td, days: within, until,
    rows: all.sort((a, b) => (a.currentTo < b.currentTo ? -1 : 1)).map((s) => {
      const ends = s.cancelAtPeriodEnd || !s.autoRenew || (s.endDate && s.endDate <= s.currentTo) || s.status === "TRIAL";
      const left = days(td, s.currentTo) - 1;
      const what = s.status === "TRIAL" ? `تنتهي الفترة التجريبية لاشتراكك «${s.planName}» في ${s.currentTo}، ويبدأ بعدها الاشتراك المدفوع بمبلغ ${s.value}` : ends ? `ينتهي اشتراكك «${s.planName}» في ${s.currentTo}. يسعدنا تجديده لك` : `يتجدد اشتراكك «${s.planName}» في ${addDays(s.currentTo, 1)} بمبلغ ${s.value}`;
      return { id: s.id, number: s.number, partnerId: s.partnerId, partnerName: s.partnerName, phone: s.partnerPhone, planName: s.planName, status: s.status, currentTo: s.currentTo, daysLeft: left, value: s.value, willRenew: !ends, due: s.due, pastDue: s.pastDue,
        message: `مرحباً ${s.partnerName}،\n${what}.\n${s.due > 0.004 ? `المستحق حالياً: ${s.due}.\n` : ""}${company.nameAr}` };
    }),
  };
}

// ═══════════════════════════ rentals ═══════════════════════════

export const CHECKLISTS: Record<string, string[]> = {
  VEHICLE: ["الهيكل الخارجي", "الإطارات", "الزجاج والمرايا", "الأنوار", "المقصورة الداخلية", "الإطار الاحتياطي والعدة", "الأوراق والاستمارة"],
  EQUIPMENT: ["الحالة العامة", "التشغيل", "الملحقات", "الكابلات والتوصيلات", "النظافة"],
  PROPERTY: ["المفاتيح", "الأبواب والنوافذ", "الكهرباء والإنارة", "السباكة", "الجدران والدهان", "التكييف", "النظافة"],
  UNIT: ["المفاتيح", "الأبواب والنوافذ", "الكهرباء والإنارة", "السباكة", "الجدران والدهان", "التكييف", "النظافة"],
  OTHER: ["الحالة العامة", "الملحقات", "النظافة"],
};

export async function saveInspection(t: Db, C: string, user: string, contractId: string, b: any, opts: { isDemo?: boolean } = {}) {
  const c = await t.one(`SELECT id, number, status, lines FROM rental_contracts WHERE id=$1 AND company_id=$2`, [uid(contractId), C], "العقد غير موجود");
  const kind = b.kind === "IN" ? "IN" : b.kind === "OUT" ? "OUT" : null; if (!kind) throw bad("نوع المحضر: تسليم أو استلام");
  if (c.status === "CANCELLED") throw bad("العقد ملغى");
  const line = (c.lines || []).find((l: any) => l.assetId === b.assetId); if (!line) throw bad("الأصل ليس من أصول هذا العقد");
  const a = await t.one(`SELECT id, kind, meter FROM rental_assets WHERE id=$1 AND company_id=$2`, [b.assetId, C]);
  const date = isDate(b.date) ? String(b.date) : today();
  const meter = b.meter === undefined || b.meter === null || b.meter === "" ? null : r2(num(b.meter)); if (meter !== null && (meter < 0 || meter > 1e9)) throw bad("قراءة العداد غير صحيحة");
  const fuel = b.fuelPct === undefined || b.fuelPct === null || b.fuelPct === "" ? null : Math.round(num(b.fuelPct)); if (fuel !== null && (fuel < 0 || fuel > 100)) throw bad("نسبة الوقود بين 0 و100");
  if (!Array.isArray(b.items) || !b.items.length) throw bad("أضف بنود الفحص");
  const items = b.items.slice(0, 40).map((x: any) => ({ name: txt(x?.name, 80), ok: x?.ok !== false, note: txt(x?.note, 200) })).filter((x: any) => x.name);
  if (!items.length) throw bad("أضف بنود الفحص");
  if (kind === "IN") {
    const out = await t.maybe(`SELECT meter FROM rental_inspections WHERE contract_id=$1 AND asset_id=$2 AND kind='OUT' ORDER BY created_at DESC LIMIT 1`, [c.id, a.id]);
    if (out && meter !== null && out.meter !== null && meter < n(out.meter)) throw bad(`قراءة العداد عند الاستلام (${meter}) أقل من قراءة التسليم (${n(out.meter)})`);
  }
  // 3.70.0: the damage found at return, valued — charged on the return invoice, or on its own invoice if the contract is already returned
  const damage = kind === "IN" ? r2(num(b.damageAmount)) : 0; if (damage < 0) throw bad("قيمة الأضرار لا تكون سالبة");
  const prevIn = kind === "IN" ? await t.maybe(`SELECT charged, damage_amount FROM rental_inspections WHERE contract_id=$1 AND asset_id=$2 AND kind='IN'`, [c.id, a.id]) : null;
  if (prevIn?.charged && Math.abs(n(prevIn.damageAmount) - damage) > 0.004) throw conflict("أضرار هذا الأصل فُوترت — لا تتغير قيمتها");
  await t.exec(`DELETE FROM rental_inspections WHERE contract_id=$1 AND asset_id=$2 AND kind=$3`, [c.id, a.id, kind]); // one record of each kind per asset: saving again replaces it
  await t.insert("rental_inspections", { companyId: C, contractId: c.id, assetId: a.id, kind, date, meter, fuelPct: fuel, items: JSON.stringify(items), notes: txt(b.notes, 1000), byName: user, receiver: txt(b.receiver, 120), isDemo: !!opts.isDemo, damageAmount: damage, charged: !!prevIn?.charged });
  if (meter !== null && meter > n(a.meter)) await t.update("rental_assets", { id: a.id }, { meter });
  return listInspections(t, C, c.id);
}
export async function listInspections(t: Db, C: string, contractId: string) {
  const c = await t.one(`SELECT c.id, c.number, c.status, c.lines, c.start_date, c.end_date, p.name partner FROM rental_contracts c JOIN partners p ON p.id=c.partner_id WHERE c.id=$1 AND c.company_id=$2`, [uid(contractId), C], "العقد غير موجود");
  const rows = await t.rows(`SELECT i.*, a.code, a.name asset_name, a.kind asset_kind, a.meter_unit FROM rental_inspections i JOIN rental_assets a ON a.id=i.asset_id WHERE i.contract_id=$1 ORDER BY i.created_at`, [c.id]);
  const kinds = await t.rows(`SELECT id, kind, code, name, meter, meter_unit FROM rental_assets WHERE id = ANY($1::uuid[])`, [(c.lines || []).map((l: any) => l.assetId).filter((x: any) => UUID.test(String(x)))]);
  const shape = (i: any) => (i ? { damageAmount: n(i.damageAmount), charged: !!i.charged, id: i.id, kind: i.kind, date: iso(i.date), meter: i.meter === null ? null : n(i.meter), fuelPct: i.fuelPct, items: i.items || [], notes: i.notes, by: i.byName, receiver: i.receiver, failed: (i.items || []).filter((x: any) => x.ok === false).length } : null);
  const assets = kinds.map((a: any) => {
    const out = shape(rows.filter((r: any) => r.assetId === a.id && r.kind === "OUT").pop()), inn = shape(rows.filter((r: any) => r.assetId === a.id && r.kind === "IN").pop());
    const okOut = new Set((out?.items || []).filter((x: any) => x.ok !== false).map((x: any) => x.name));
    return { assetId: a.id, code: a.code, name: a.name, kind: a.kind, meterUnit: a.meterUnit, meter: a.meter === null ? null : n(a.meter), checklist: CHECKLISTS[a.kind] || CHECKLISTS.OTHER, out, in: inn,
      // what the return found wrong that the delivery had found sound
      damages: inn ? inn.items.filter((x: any) => x.ok === false && (!out || okOut.has(x.name))).map((x: any) => ({ name: x.name, note: x.note })) : [],
      meterUsed: out && inn && out.meter !== null && inn.meter !== null ? r2(inn.meter - out.meter) : null, fuelDiff: out && inn && out.fuelPct !== null && inn.fuelPct !== null ? inn.fuelPct - out.fuelPct : null };
  });
  return { contractId: c.id, number: c.number, status: c.status, partner: c.partner, startDate: iso(c.startDate), endDate: iso(c.endDate), assets };
}
/** The service interval of a rental asset; its last service is the last maintenance period recorded for it. */
export async function setAssetService(t: Db, C: string, id: string, b: any) {
  const a = await t.one(`SELECT id FROM rental_assets WHERE id=$1 AND company_id=$2`, [uid(id), C], "الأصل غير موجود");
  const every = b.everyDays === undefined || b.everyDays === null || b.everyDays === "" ? null : Math.round(num(b.everyDays));
  if (every !== null && (every < 1 || every > 3650)) throw bad("فترة الصيانة بالأيام، من 1 إلى 3650");
  await t.update("rental_assets", { id: a.id }, { maintEveryDays: every });
  return { ok: true };
}
export async function assetServiceDue(t: Db, C: string, within = 14) {
  const td = today();
  const rows = await t.rows(`SELECT a.id, a.code, a.name, a.maint_every_days, a.created_at, (SELECT MAX(m.to_date) FROM rental_maintenance m WHERE m.asset_id=a.id) last FROM rental_assets a WHERE a.company_id=$1 AND a.is_active AND a.maint_every_days IS NOT NULL`, [C]);
  return rows.map((a: any) => { const base = iso(a.last) || iso(a.createdAt)!; const due = addDays(base, a.maintEveryDays); return { id: a.id, code: a.code, name: a.name, everyDays: a.maintEveryDays, lastDate: iso(a.last), dueDate: due, daysLeft: days(td, due) - 1, overdue: due < td }; })
    .filter((a) => a.daysLeft <= within).sort((x, y) => x.daysLeft - y.daysLeft);
}

export async function rentalsKpi(t: Db, C: string, q: any = {}) {
  const { from, to } = range(q);
  const td = today();
  const rep = await rn.reports(t, C, { from, to });
  const active = rep.assets.filter((a: any) => a.days > 0);
  const assetDays = active.length * rep.days, rentedDays = active.reduce((s: number, a: any) => s + a.rentedDays, 0), mDays = active.reduce((s: number, a: any) => s + a.maintenanceDays, 0);
  const availDays = Math.max(0, assetDays - mDays);
  const [ret, cts, held] = await Promise.all([
    t.rows(`SELECT id, number, end_date, returned_date, delivered_date FROM rental_contracts WHERE company_id=$1 AND returned_date BETWEEN $2 AND $3`, [C, from, to]),
    t.one(`SELECT COUNT(*) FILTER (WHERE delivered_date BETWEEN $2 AND $3)::int started, COUNT(*) FILTER (WHERE status='ACTIVE')::int running, COUNT(*) FILTER (WHERE status='ACTIVE' AND end_date < $4)::int overdue FROM rental_contracts WHERE company_id=$1`, [C, from, to, td]),
    t.one(`SELECT COALESCE(SUM(deposit_received - deposit_applied - deposit_refunded),0) h FROM rental_contracts WHERE company_id=$1`, [C]),
  ]);
  const late = ret.filter((c: any) => iso(c.returnedDate)! > iso(c.endDate)!);
  const lens = ret.filter((c: any) => c.deliveredDate).map((c: any) => days(iso(c.deliveredDate)!, iso(c.returnedDate)!));
  const mCost = r2(active.reduce((s: number, a: any) => s + a.maintenanceCost, 0));
  // six months: revenue billed and the share of asset-days rented
  const { m0, months } = monthsBack(to, 6);
  const [bill, spans, nAssets] = await Promise.all([
    t.rows(`SELECT to_char(date,'YYYY-MM') m, COALESCE(SUM(amount),0) v FROM rental_moves WHERE company_id=$1 AND kind='INVOICE' AND date BETWEEN $2 AND $3 GROUP BY 1`, [C, m0, to]),
    t.rows(`SELECT delivered_date, returned_date, jsonb_array_length(COALESCE(lines,'[]'::jsonb)) k FROM rental_contracts WHERE company_id=$1 AND delivered_date IS NOT NULL AND delivered_date <= $3 AND COALESCE(returned_date, $4::date) >= $2`, [C, m0, to, td]),
    t.one(`SELECT COUNT(*)::int c FROM rental_assets WHERE company_id=$1 AND is_active`, [C]),
  ]);
  const B = new Map(bill.map((r: any) => [r.m, n(r.v)]));
  const trend = months.map((m) => {
    const a = m + "-01", z = [addDays(addMonths(a, 1), -1), td].sort()[0]; if (z < a) return { month: m, revenue: r2(B.get(m) || 0), utilizationPct: null };
    let rd = 0; for (const s of spans) { const x = [iso(s.deliveredDate)!, a].sort().pop()!, y = [iso(s.returnedDate) || td, z].sort()[0]; if (y >= x) rd += days(x, y) * n(s.k); }
    const cap = nAssets.c * days(a, z);
    return { month: m, revenue: r2(B.get(m) || 0), utilizationPct: cap ? Math.min(100, r2((rd / cap) * 100)) : null };
  });
  return {
    from, to, days: rep.days,
    kpis: { revenue: rep.totals.revenue, utilizationPct: availDays ? Math.min(100, r2((rentedDays / availDays) * 100)) : null, revPerAvailDay: availDays ? r2(rep.totals.revenue / availDays) : null, revPerRentedDay: rentedDays ? r2(rep.totals.revenue / rentedDays) : null,
      assets: active.length, idle: active.filter((a: any) => a.rentedDays === 0).length, started: cts.started, running: cts.running, overdue: cts.overdue, returned: ret.length, latePct: ret.length ? pct(late.length, ret.length) : null, late: late.length,
      avgDays: lens.length ? r2(lens.reduce((a: number, b: number) => a + b, 0) / lens.length) : null, maintenanceCost: mCost, maintenancePct: rep.totals.revenue > 0 ? pct(mCost, rep.totals.revenue) : null, maintenanceDays: mDays, depositsHeld: r2(held.h) },
    best: active.slice(0, 5).map((a: any) => ({ id: a.id, code: a.code, name: a.name, revenue: a.revenue, utilizationPct: a.utilizationPct, returnPct: a.returnPct })),
    idle: active.filter((a: any) => a.rentedDays === 0).slice(0, 10).map((a: any) => ({ id: a.id, code: a.code, name: a.name, costValue: a.costValue })),
    serviceDue: await assetServiceDue(t, C, 14), trend,
  };
}
