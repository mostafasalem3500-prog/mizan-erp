/**
 * 3.69.0 — incentive schemes: pay tied to targets, for any employee — not only whoever sells.
 *
 * A scheme says who takes part, what a period (month, quarter, half, year) is worth at 100% — a fixed amount, or a share
 * of the salary — and what is measured. Each measure has a weight and, for every member and period, a target:
 *   read from the books   his sales, gross profit, collections, units, invoices, new customers (through the representative
 *                         he is), his team's sales, the establishment's sales or net profit, the opportunities he won,
 *                         his attendance, days absent, minutes late
 *   entered by hand       anything else the establishment scores (quality, a project delivered, customer satisfaction)
 * Achievement of a measure = actual ÷ target (target ÷ actual when less is better), capped; the score is the weighted
 * average of the measures that have a target. The score becomes pay by the scheme's curve: nothing under a gate, then
 * either in step with the score (each point above 100 may count more — an accelerator), or by steps; never above a cap.
 * A period is settled once: computed, adjusted where a manager says so, approved, then paid with the salary (an earning
 * in the payroll run) or accrued by a journal and paid from an account. Every figure is kept with its steps.
 */
import { Db } from "../db/pool";
import { bad, conflict, AppError, num, r2, r3, isDate, today, monthEnd } from "../lib/core";
import { post, reverse, nextNumber } from "../accounting/engine";
import { ensureNear } from "./manufacturing";
import { repStatement } from "./salesreps";
import { incomeStatement } from "./reports";
import { saveItem, deleteItem, ensureExpense } from "./payroll";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const n = (v: any) => Number(v || 0);
const iso = (d: any) => (d ? (d instanceof Date ? new Date(d.getTime() + 3 * 3600e3).toISOString() : String(d)).slice(0, 10) : null);
const text = (v: any, max = 200) => { const s = String(v ?? "").trim(); return s ? s.slice(0, max) : null; };
const uid = (v: any) => (v && UUID.test(String(v)) ? String(v) : null);
const p2 = (x: number) => String(x).padStart(2, "0");
const fmt = (v: number) => v.toLocaleString("en-US", { maximumFractionDigits: 2 });

export const PERIODS: Record<string, { ar: string; months: number }> = { MONTH: { ar: "شهري", months: 1 }, QUARTER: { ar: "ربع سنوي", months: 3 }, HALF: { ar: "نصف سنوي", months: 6 }, YEAR: { ar: "سنوي", months: 12 } };
export const BASES: Record<string, string> = { FIXED: "مبلغ ثابت للفترة", BASIC: "نسبة من الراتب الأساسي", GROSS: "نسبة من إجمالي الراتب" };
/** What can be measured. `rep`: read through the representative the employee is. `down`: less is better. */
export const KPI_SOURCES: Record<string, { ar: string; unit: "money" | "count" | "pct"; rep?: boolean; down?: boolean; manual?: boolean }> = {
  SALES: { ar: "صافي مبيعاته", unit: "money", rep: true }, PROFIT: { ar: "مجمل ربح مبيعاته", unit: "money", rep: true }, COLLECTED: { ar: "المحصَّل من فواتيره", unit: "money", rep: true },
  UNITS: { ar: "الوحدات التي باعها", unit: "count", rep: true }, INVOICES: { ar: "عدد فواتيره", unit: "count", rep: true }, NEW_CUSTOMERS: { ar: "عملاء جدد كسبهم", unit: "count", rep: true },
  TEAM_SALES: { ar: "صافي مبيعات فريقه (معه)", unit: "money", rep: true }, CRM_WON: { ar: "قيمة الفرص التي كسبها", unit: "money", rep: true }, CRM_WON_COUNT: { ar: "عدد الفرص التي كسبها", unit: "count", rep: true },
  COMPANY_SALES: { ar: "صافي مبيعات المنشأة", unit: "money" }, COMPANY_PROFIT: { ar: "صافي ربح المنشأة", unit: "money" },
  ATTENDANCE: { ar: "نسبة الحضور %", unit: "pct" }, ABSENCE_DAYS: { ar: "أيام الغياب (الأقل أفضل)", unit: "count", down: true }, LATE_MINUTES: { ar: "دقائق التأخير (الأقل أفضل)", unit: "count", down: true },
  MANUAL: { ar: "مؤشر يُدخل يدوياً", unit: "count", manual: true },
};
export type Kpi = { key: string; label: string; source: string; weight: number; down: boolean; capPct: number | null; floorPct: number | null };
export type Curve = { mode: "LINEAR" | "STEPS"; gatePct: number | null; capPct: number | null; accelerator: number; kpiCapPct: number; steps: { from: number; pay: number }[] };
const AR_MONTHS = ["", "يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];

/** The period of a kind that holds a date. */
export function periodOf(kind: string, date: string) {
  const P = PERIODS[kind] || PERIODS.MONTH, y = Number(date.slice(0, 4)), m = Number(date.slice(5, 7));
  const start = Math.floor((m - 1) / P.months) * P.months + 1, k = (start - 1) / P.months + 1;
  const from = `${y}-${p2(start)}-01`, to = monthEnd(`${y}-${p2(start + P.months - 1)}-01`);
  const label = kind === "YEAR" ? `سنة ${y}` : kind === "HALF" ? `النصف ${k === 1 ? "الأول" : "الثاني"} ${y}` : kind === "QUARTER" ? `الربع ${["", "الأول", "الثاني", "الثالث", "الرابع"][k]} ${y}` : `${AR_MONTHS[start]} ${y}`;
  return { from, to, months: P.months, label, index: k, year: y };
}
const prevPeriod = (kind: string, from: string) => { const d = new Date(from + "T00:00:00Z"); d.setUTCDate(0); return periodOf(kind, d.toISOString().slice(0, 10)); };
const dayCount = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5) + 1;

// ───────────────────────── the scheme record ─────────────────────────
function cleanScheme(b: any) {
  const name = text(b?.name, 80); if (!name) throw bad("اكتب اسم برنامج الحوافز");
  const period = PERIODS[b.period] ? b.period : "MONTH", basis = BASES[b.basis] ? b.basis : "FIXED";
  const basisValue = r3(num(b.basisValue));
  if (!(basisValue > 0)) throw bad(basis === "FIXED" ? "اكتب قيمة الحافز للفترة عند تحقيق 100%" : "اكتب نسبة الحافز من الراتب");
  if (basis !== "FIXED" && basisValue > 500) throw bad("نسبة الحافز من الراتب لا تتجاوز 500%");
  let manualNo = 0; const seen = new Set<string>();
  const list = (Array.isArray(b.kpis) ? b.kpis : []).slice(0, 12);
  for (const x of list) { const m = /^M(\d+)$/.exec(String(x?.key || "")); if (m) manualNo = Math.max(manualNo, Number(m[1])); }
  const kpis: Kpi[] = list.map((x: any, i: number) => {
    const S = KPI_SOURCES[String(x?.source)]; if (!S) throw bad(`المؤشر ${i + 1}: اختر ما يُقاس`);
    const weight = r2(num(x.weight)); if (!(weight > 0 && weight <= 1000)) throw bad(`المؤشر ${i + 1}: الوزن رقم موجب`);
    const key = S.manual ? (/^M\d+$/.test(String(x.key || "")) && !seen.has(String(x.key)) ? String(x.key) : `M${++manualNo}`) : String(x.source);
    if (seen.has(key)) throw bad(`المؤشر «${S.ar}» مكرر — يكفي مرة واحدة`);
    seen.add(key);
    const label = text(x.label, 80) || S.ar; if (S.manual && !text(x.label, 80)) throw bad(`المؤشر ${i + 1}: اكتب اسم المؤشر اليدوي`);
    const opt = (v: any, max: number) => { if (v === null || v === undefined || v === "") return null; const y = r2(num(v)); if (!(y >= 0 && y <= max)) throw bad(`المؤشر ${i + 1}: نسبة غير صحيحة`); return y; };
    return { key, label, source: String(x.source), weight, down: S.manual ? !!x.down : !!S.down, capPct: opt(x.capPct, 1000), floorPct: opt(x.floorPct, 100) };
  });
  if (!kpis.length) throw bad("أضف مؤشراً واحداً على الأقل");
  const c = b.curve || {};
  const mode = c.mode === "STEPS" ? "STEPS" : "LINEAR";
  const optPct = (v: any, max: number, msg: string) => { if (v === null || v === undefined || v === "") return null; const y = r2(num(v)); if (!(y > 0 && y <= max)) throw bad(msg); return y; };
  const steps = mode === "STEPS" ? (Array.isArray(c.steps) ? c.steps : []).map((s: any) => ({ from: r2(num(s?.from)), pay: r2(num(s?.pay)) })).filter((s: any) => s.from >= 0 && s.pay >= 0 && s.pay <= 1000).sort((a: any, x: any) => a.from - x.from).slice(0, 12) : [];
  if (mode === "STEPS" && !steps.length) throw bad("أضف شريحة صرف واحدة على الأقل");
  if (new Set(steps.map((s: any) => s.from)).size !== steps.length) throw bad("شريحتان تبدآن من النسبة نفسها");
  const acc = c.accelerator === undefined || c.accelerator === null || c.accelerator === "" ? 1 : r2(num(c.accelerator));
  if (!(acc >= 0 && acc <= 10)) throw bad("معامل ما فوق 100% بين 0 و10");
  const curve: Curve = { mode, gatePct: optPct(c.gatePct, 200, "حد الاستحقاق نسبة بين 1 و200"), capPct: optPct(c.capPct, 1000, "سقف الصرف نسبة موجبة"), accelerator: acc, kpiCapPct: optPct(c.kpiCapPct, 1000, "سقف تحقيق المؤشر نسبة موجبة") ?? 200, steps };
  return { name, description: text(b.description, 400), period, basis, basisValue, kpis, curve, prorate: b.prorate !== false, isActive: b.isActive !== false };
}
const schemeShape = (s: any) => ({ id: s.id, name: s.name, description: s.description, period: s.period, periodName: PERIODS[s.period]?.ar, basis: s.basis, basisName: BASES[s.basis], basisValue: n(s.basisValue), kpis: (s.kpis || []) as Kpi[], curve: (s.curve || {}) as Curve, prorate: s.prorate, isActive: s.isActive, isDemo: s.isDemo,
  members: s.members === undefined ? undefined : Number(s.members), runs: s.runs === undefined ? undefined : Number(s.runs) });
export async function listSchemes(t: Db, C: string) {
  return (await t.rows(`SELECT s.*, (SELECT COUNT(*) FROM incentive_members m WHERE m.scheme_id=s.id AND m.is_active) members, (SELECT COUNT(*) FROM incentive_runs r WHERE r.scheme_id=s.id AND r.status<>'CANCELLED') runs FROM incentive_schemes s WHERE s.company_id=$1 ORDER BY s.is_active DESC, s.name`, [C])).map(schemeShape);
}
const one = (t: Db, C: string, id: string) => t.one(`SELECT * FROM incentive_schemes WHERE id=$1 AND company_id=$2`, [uid(id), C], "برنامج الحوافز غير موجود");
const MEMBER_SQL = `SELECT m.id, m.employee_id, m.basis_value, m.is_active, e.code, e.name, e.department, e.job_title, e.basic, e.housing, e.transport, e.other_allow, e.hire_date, e.termination_date, e.is_active emp_active,
  r.id rep_id, r.name rep_name, r.team, r.user_id FROM incentive_members m JOIN employees e ON e.id=m.employee_id LEFT JOIN sales_reps r ON r.company_id=m.company_id AND r.employee_id=e.id`;
export async function getScheme(t: Db, C: string, id: string) {
  const s = await one(t, C, id);
  const members = await t.rows(`${MEMBER_SQL} WHERE m.scheme_id=$1 ORDER BY e.name`, [s.id]);
  return { ...schemeShape(s), sources: KPI_SOURCES, members: members.map((m: any) => ({ id: m.id, employeeId: m.employeeId, code: m.code, name: m.name, department: m.department, jobTitle: m.jobTitle, basisValue: m.basisValue === null ? null : n(m.basisValue), isActive: m.isActive, repId: m.repId, repName: m.repName, team: m.team })) };
}
export async function saveScheme(t: Db, C: string, b: any, id?: string, o: { isDemo?: boolean } = {}) {
  const c = cleanScheme(b);
  const row = { name: c.name, description: c.description, period: c.period, basis: c.basis, basisValue: c.basisValue, kpis: JSON.stringify(c.kpis), curve: JSON.stringify(c.curve), prorate: c.prorate, isActive: c.isActive, updatedAt: new Date() };
  const dup = (e: any) => { if (e.code === "23505") throw conflict("يوجد برنامج حوافز بهذا الاسم"); throw e; };
  if (id) {
    const cur = await one(t, C, id);
    // the length of a period and the measures stay as they were once a period has been settled on them
    if (n((await t.one(`SELECT COUNT(*) c FROM incentive_runs WHERE scheme_id=$1 AND status<>'CANCELLED'`, [cur.id])).c) && cur.period !== c.period) throw conflict("سُوّيت فترات على هذا البرنامج — لا تُغيَّر دورته. أنشئ برنامجاً جديداً");
    await t.update("incentive_schemes", { id: cur.id, companyId: C }, row).catch(dup);
    return getScheme(t, C, cur.id);
  }
  if (n((await t.one(`SELECT COUNT(*) c FROM incentive_schemes WHERE company_id=$1`, [C])).c) >= 50) throw bad("حتى 50 برنامج حوافز");
  const r = await t.insert("incentive_schemes", { companyId: C, ...row, isDemo: !!o.isDemo }).catch(dup);
  return getScheme(t, C, r.id);
}
export async function deleteScheme(t: Db, C: string, id: string) {
  const s = await one(t, C, id);
  if (n((await t.one(`SELECT COUNT(*) c FROM incentive_runs WHERE scheme_id=$1 AND status<>'CANCELLED'`, [s.id])).c)) { await t.exec(`UPDATE incentive_schemes SET is_active=false WHERE id=$1`, [s.id]); return { stopped: true }; }
  await t.exec(`DELETE FROM incentive_runs WHERE scheme_id=$1`, [s.id]);
  await t.exec(`DELETE FROM incentive_schemes WHERE id=$1`, [s.id]);
  return { deleted: true };
}
/** Who takes part: the whole list at once (those left out stop taking part; their history stays). */
export async function setMembers(t: Db, C: string, id: string, b: any) {
  const s = await one(t, C, id);
  const list = (Array.isArray(b?.members) ? b.members : []).map((m: any) => ({ employeeId: uid(m?.employeeId ?? m), basisValue: m?.basisValue === undefined || m?.basisValue === null || m?.basisValue === "" ? null : r3(num(m.basisValue)) })).filter((m: any) => m.employeeId).slice(0, 2000);
  if (list.some((m: any) => m.basisValue !== null && !(m.basisValue > 0))) throw bad("قيمة حافز العضو رقم موجب");
  const ids = [...new Set(list.map((m: any) => m.employeeId))] as string[];
  const ok = ids.length ? await t.rows(`SELECT id FROM employees WHERE company_id=$1 AND id = ANY($2::uuid[])`, [C, `{${ids.join(",")}}`]) : [];
  if (ok.length !== ids.length) throw bad("موظف غير موجود");
  await t.exec(`UPDATE incentive_members SET is_active=false WHERE scheme_id=$1`, [s.id]);
  for (const m of list) await t.exec(`INSERT INTO incentive_members(company_id, scheme_id, employee_id, basis_value, is_active) VALUES ($1,$2,$3,$4,true) ON CONFLICT (scheme_id, employee_id) DO UPDATE SET basis_value=EXCLUDED.basis_value, is_active=true`, [C, s.id, m.employeeId, m.basisValue]);
  return getScheme(t, C, s.id);
}

// ───────────────────────── targets ─────────────────────────
async function locked(t: Db, schemeId: string, from: string) {
  const r = await t.maybe(`SELECT number, status FROM incentive_runs WHERE scheme_id=$1 AND period_from=$2 AND status NOT IN ('CANCELLED','DRAFT')`, [schemeId, from]);
  if (r) throw conflict(`سُوّيت هذه الفترة (${r.number}) — ألغِ التسوية لتعديل أهدافها`);
}
export async function saveTargets(t: Db, C: string, id: string, b: any) {
  const s = await one(t, C, id); const P = periodOf(s.period, isDate(b?.period) ? b.period : today());
  await locked(t, s.id, P.from);
  const kpis = (s.kpis || []) as Kpi[], rows = (Array.isArray(b?.rows) ? b.rows : []).slice(0, 20000);
  const members = new Set((await t.rows(`SELECT employee_id FROM incentive_members WHERE scheme_id=$1`, [s.id])).map((m: any) => m.employeeId));
  let saved = 0;
  for (const r of rows) {
    const k = kpis.find((x) => x.key === r?.kpi); if (!k) throw bad("مؤشر غير معروف في البرنامج");
    if (!members.has(r.employeeId)) throw bad("الموظف ليس عضواً في البرنامج");
    const blank = (v: any) => v === undefined || v === null || v === "";
    const target = blank(r.target) ? null : r3(num(r.target)), actual = blank(r.actual) ? null : r3(num(r.actual));
    if ((target !== null && target < 0) || (actual !== null && actual < 0)) throw bad("الهدف والمتحقق لا يكونان سالبين");
    if (actual !== null && !KPI_SOURCES[k.source].manual) throw bad(`«${k.label}» يُقرأ من الدفاتر — لا يُدخل متحقَّقه يدوياً`);
    if (target === null && actual === null) { await t.exec(`DELETE FROM incentive_targets WHERE scheme_id=$1 AND employee_id=$2 AND period_from=$3 AND kpi=$4`, [s.id, r.employeeId, P.from, k.key]); continue; }
    await t.exec(`INSERT INTO incentive_targets(company_id, scheme_id, employee_id, period_from, kpi, target, actual, note) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
      ON CONFLICT (scheme_id, employee_id, period_from, kpi) DO UPDATE SET target=EXCLUDED.target, actual=EXCLUDED.actual, note=EXCLUDED.note`, [C, s.id, r.employeeId, P.from, k.key, target ?? 0, actual, text(r.note, 200)]);
    saved++;
  }
  return { saved, period: P };
}
/** This period's targets from the one before it, raised (or lowered) by a percentage. Targets already set stay unless told to replace. */
export async function copyTargets(t: Db, C: string, id: string, b: any) {
  const s = await one(t, C, id); const P = periodOf(s.period, isDate(b?.period) ? b.period : today());
  await locked(t, s.id, P.from);
  const src = isDate(b?.fromPeriod) ? periodOf(s.period, b.fromPeriod) : prevPeriod(s.period, P.from);
  const g = r2(num(b?.growthPct)); if (!(g > -100 && g <= 1000)) throw bad("نسبة النمو غير منطقية");
  const rows = await t.rows(`SELECT tg.employee_id, tg.kpi, tg.target FROM incentive_targets tg JOIN incentive_members m ON m.scheme_id=tg.scheme_id AND m.employee_id=tg.employee_id AND m.is_active WHERE tg.scheme_id=$1 AND tg.period_from=$2`, [s.id, src.from]);
  if (!rows.length) throw bad(`لا أهداف في ${src.label} لنسخها`);
  let copied = 0;
  for (const r of rows) {
    const target = r3(n(r.target) * (1 + g / 100));
    const res = await t.rows(`INSERT INTO incentive_targets(company_id, scheme_id, employee_id, period_from, kpi, target) VALUES ($1,$2,$3,$4,$5,$6)
      ON CONFLICT (scheme_id, employee_id, period_from, kpi) DO ${b?.replace ? "UPDATE SET target=EXCLUDED.target" : "NOTHING"} RETURNING id`, [C, s.id, r.employeeId, P.from, r.kpi, target]);
    copied += res.length;
  }
  return { copied, from: src, to: P };
}
/** A year's figure for one measure laid over the year's periods: equally, or the way the establishment's sales ran the year before. */
export async function spreadTargets(t: Db, C: string, id: string, b: any) {
  const s = await one(t, C, id); if (s.period === "YEAR") throw bad("البرنامج سنوي — اكتب هدف السنة مباشرة");
  const year = Math.round(num(b?.year)) || Number(today().slice(0, 4)); if (!(year >= 2000 && year <= 2100)) throw bad("السنة غير صحيحة");
  const k = ((s.kpis || []) as Kpi[]).find((x) => x.key === b?.kpi); if (!k) throw bad("اختر المؤشر");
  const total = r2(num(b?.total)); if (!(total > 0)) throw bad("اكتب هدف السنة");
  const periods: ReturnType<typeof periodOf>[] = []; for (let m = 1; m <= 12; m += PERIODS[s.period].months) periods.push(periodOf(s.period, `${year}-${p2(m)}-01`));
  let weights = periods.map(() => 1), seasonal = false;
  if (b?.method === "SEASONAL") {
    const hist = await t.rows(`SELECT EXTRACT(MONTH FROM date)::int m, COALESCE(SUM(taxable*COALESCE(exchange_rate,1)*CASE WHEN kind='CREDIT_NOTE' THEN -1 ELSE 1 END),0) v FROM invoices WHERE company_id=$1 AND direction='SALE' AND status='POSTED' AND kind IN ('INVOICE','CREDIT_NOTE','DEBIT_NOTE') AND date BETWEEN $2 AND $3 GROUP BY 1`, [C, `${year - 1}-01-01`, `${year - 1}-12-31`]);
    const w = periods.map((p) => hist.filter((h: any) => h.m >= Number(p.from.slice(5, 7)) && h.m <= Number(p.to.slice(5, 7))).reduce((a: number, h: any) => a + Math.max(0, n(h.v)), 0));
    if (w.every((x) => x > 0)) { weights = w; seasonal = true; }
  }
  const wsum = weights.reduce((a, x) => a + x, 0);
  const members = uid(b?.employeeId) ? [b.employeeId] : (await t.rows(`SELECT employee_id FROM incentive_members WHERE scheme_id=$1 AND is_active`, [s.id])).map((m: any) => m.employeeId);
  if (!members.length) throw bad("لا أعضاء في البرنامج");
  const plan: { period: string; from: string; target: number }[] = []; let acc = 0;
  periods.forEach((p, i) => { const v = i === periods.length - 1 ? r2(total - acc) : r2((total * weights[i]) / wsum); acc = r2(acc + v); plan.push({ period: p.label, from: p.from, target: v }); });
  for (const p of plan) { if (await t.maybe(`SELECT 1 FROM incentive_runs WHERE scheme_id=$1 AND period_from=$2 AND status NOT IN ('CANCELLED','DRAFT')`, [s.id, p.from])) continue;
    for (const e of members) await t.exec(`INSERT INTO incentive_targets(company_id, scheme_id, employee_id, period_from, kpi, target) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (scheme_id, employee_id, period_from, kpi) DO UPDATE SET target=EXCLUDED.target`, [C, s.id, e, p.from, k.key, p.target]); }
  return { plan, members: members.length, seasonal };
}

// ───────────────────────── the computation ─────────────────────────
/** One member's score and pay from his measures. Pure: no database. */
export function scoreMember(kpis: Kpi[], curve: Curve, basisAmount: number, vals: Record<string, { target: number | null; actual: number | null; why?: string }>) {
  const notes: string[] = [];
  const lines = kpis.map((k) => {
    const v = vals[k.key] || { target: null, actual: null }, cap = k.capPct ?? curve.kpiCapPct ?? 200;
    let achieved: number | null = null, counted: number | null = null, step = "";
    if (v.target === null || v.target === undefined) step = "لا هدف محدَّداً لهذه الفترة — خارج الاحتساب";
    else if (v.actual === null || v.actual === undefined) { achieved = 0; counted = 0; step = v.why || "لم يُدخل المتحقَّق — يُحتسب صفراً"; }
    else {
      if (k.down) achieved = v.actual <= 0 ? cap : v.target <= 0 ? 0 : r2((v.target / v.actual) * 100);
      else achieved = v.target <= 0 ? null : r2((v.actual / v.target) * 100);
      if (achieved === null) step = "الهدف صفر — خارج الاحتساب";
      else {
        counted = Math.min(achieved, cap);
        step = k.down ? `${fmt(v.target)} ÷ ${fmt(v.actual)} = ${fmt(achieved)}%` : `${fmt(v.actual)} ÷ ${fmt(v.target)} = ${fmt(achieved)}%`;
        if (achieved > cap) step += ` — يُحتسب بسقف ${fmt(cap)}%`;
        if (k.floorPct !== null && achieved < k.floorPct) { counted = 0; step += ` — دون الحد الأدنى ${fmt(k.floorPct)}% فيُحتسب صفراً`; }
      }
    }
    return { key: k.key, label: k.label, source: k.source, weight: k.weight, down: k.down, target: v.target ?? null, actual: v.actual ?? null, achievedPct: achieved, countedPct: counted, step };
  });
  const used = lines.filter((l) => l.countedPct !== null), wsum = used.reduce((a, l) => a + l.weight, 0);
  const score = wsum > 0 ? r2(used.reduce((a, l) => a + l.weight * l.countedPct!, 0) / wsum) : null;
  let pay = 0;
  if (score === null) notes.push("لا أهداف محددة لهذا العضو في هذه الفترة — لا حافز");
  else if (curve.gatePct && score + 1e-9 < curve.gatePct) notes.push(`الدرجة ${fmt(score)}% دون حد الاستحقاق ${fmt(curve.gatePct)}% — لا حافز لهذه الفترة`);
  else if (curve.mode === "STEPS") {
    const st = [...curve.steps].reverse().find((x) => score + 1e-9 >= x.from);
    pay = st ? st.pay : 0;
    notes.push(st ? `الدرجة ${fmt(score)}% بلغت شريحة «من ${fmt(st.from)}%»: يُصرف ${fmt(st.pay)}% من قيمة الحافز` : `الدرجة ${fmt(score)}% لم تبلغ أول شريحة (${fmt(curve.steps[0].from)}%)`);
  } else {
    const acc = curve.accelerator ?? 1;
    pay = score <= 100 ? score : r2(100 + (score - 100) * acc);
    if (score > 100 && acc !== 1) notes.push(`ما فوق 100% (${fmt(r2(score - 100))} نقطة) يُحتسب × ${fmt(acc)}`);
  }
  if (curve.capPct && pay > curve.capPct) { notes.push(`نسبة الصرف ${fmt(pay)}% تجاوزت السقف ${fmt(curve.capPct)}% — يُصرف السقف`); pay = curve.capPct; }
  return { kpis: lines.map((l) => ({ ...l, weightPct: wsum > 0 && l.countedPct !== null ? r2((l.weight / wsum) * 100) : 0 })), scorePct: score, payPct: r2(pay), amount: r2((basisAmount * pay) / 100), notes };
}
/** What a period is worth to a member at 100%, with how it was reached. */
function basisOf(s: any, m: any, P: { from: string; to: string; months: number }) {
  const value = m.basisValue === null || m.basisValue === undefined ? n(s.basisValue) : n(m.basisValue);
  const salary = s.basis === "BASIC" ? n(m.basic) : n(m.basic) + n(m.housing) + n(m.transport) + n(m.otherAllow);
  let full = s.basis === "FIXED" ? value : r2((salary * value * P.months) / 100);
  let step = s.basis === "FIXED" ? `${fmt(value)} للفترة` : `${fmt(salary)} × ${fmt(value)}% × ${P.months} شهر`;
  let factor = 1;
  if (s.prorate) {
    const a = iso(m.hireDate) && iso(m.hireDate)! > P.from ? iso(m.hireDate)! : P.from, z = iso(m.terminationDate) && iso(m.terminationDate)! < P.to ? iso(m.terminationDate)! : P.to;
    const days = a > z ? 0 : dayCount(a, z), all = dayCount(P.from, P.to);
    if (days < all) { factor = r3(days / all); step += ` × ${days}/${all} يوماً في الخدمة`; }
  }
  full = r2(full * factor);
  return { amount: full, step, factor };
}
/** Every member's measures for a period, read from the books (and from what was entered by hand). */
async function measure(t: Db, C: string, s: any, P: { from: string; to: string }, members: any[]) {
  const kpis = (s.kpis || []) as Kpi[], has = (k: string) => kpis.some((x) => x.source === k);
  const targets = await t.rows(`SELECT employee_id, kpi, target, actual FROM incentive_targets WHERE scheme_id=$1 AND period_from=$2`, [s.id, P.from]);
  const company = has("COMPANY_SALES") || has("COMPANY_PROFIT") ? await incomeStatement(t, C, { from: P.from, to: P.to }) : null;
  const att = has("ATTENDANCE") || has("ABSENCE_DAYS") || has("LATE_MINUTES")
    ? await t.rows(`SELECT employee_id, COUNT(*) FILTER (WHERE status='PRESENT')::int present, COUNT(*) FILTER (WHERE status='ABSENT')::int absent, COALESCE(SUM(late_minutes),0)::int late FROM attendance WHERE company_id=$1 AND date BETWEEN $2 AND $3 GROUP BY 1`, [C, P.from, P.to]) : [];
  const repIds = members.map((m) => m.repId).filter(Boolean);
  const crm = (has("CRM_WON") || has("CRM_WON_COUNT")) && repIds.length
    ? await t.rows(`SELECT sales_rep_id, COUNT(*)::int c, COALESCE(SUM(COALESCE(won_amount, amount)),0) v FROM crm_opportunities WHERE company_id=$1 AND status='WON' AND closed_at BETWEEN $2 AND $3 AND sales_rep_id = ANY($4::uuid[]) GROUP BY 1`, [C, P.from, P.to, `{${repIds.join(",")}}`]) : [];
  const teams = has("TEAM_SALES")
    ? await t.rows(`SELECT COALESCE(NULLIF(btrim(r.team),''), r.id::text) team, COALESCE(SUM(i.taxable*COALESCE(i.exchange_rate,1)*CASE WHEN i.kind='CREDIT_NOTE' THEN -1 ELSE 1 END),0) v FROM sales_reps r
        LEFT JOIN invoices i ON i.sales_rep_id=r.id AND i.company_id=r.company_id AND i.direction='SALE' AND i.status='POSTED' AND i.kind IN ('INVOICE','CREDIT_NOTE','DEBIT_NOTE') AND i.date BETWEEN $2 AND $3 WHERE r.company_id=$1 GROUP BY 1`, [C, P.from, P.to]) : [];
  const needStatement = ["SALES", "PROFIT", "COLLECTED", "UNITS", "INVOICES", "NEW_CUSTOMERS"].some(has);
  const out = new Map<string, Record<string, { target: number | null; actual: number | null; why?: string }>>();
  for (const m of members) {
    const st = needStatement && m.repId ? await repStatement(t, C, m.repId, { from: P.from, to: P.to }) : null;
    const a = att.find((x: any) => x.employeeId === m.employeeId), cw = crm.find((x: any) => x.salesRepId === m.repId);
    const auto = (src: string): { v: number | null; why?: string } => {
      const S = KPI_SOURCES[src];
      if (S.rep && !m.repId) return { v: null, why: "الموظف غير مربوط بمندوب مبيعات — اربطه من شاشة المندوبين ليُقرأ هذا المؤشر" };
      switch (src) {
        case "SALES": return { v: st!.totals.net }; case "PROFIT": return { v: st!.totals.profit }; case "COLLECTED": return { v: st!.totals.collected };
        case "UNITS": return { v: st!.units }; case "INVOICES": return { v: st!.totals.invoices }; case "NEW_CUSTOMERS": return { v: st!.newCustomers };
        case "TEAM_SALES": return { v: r2(n(teams.find((x: any) => x.team === (String(m.team || "").trim() || m.repId))?.v)) };
        case "CRM_WON": return { v: r2(n(cw?.v)) }; case "CRM_WON_COUNT": return { v: cw?.c || 0 };
        case "COMPANY_SALES": return { v: company!.netSales }; case "COMPANY_PROFIT": return { v: company!.net };
        case "ATTENDANCE": return a && a.present + a.absent > 0 ? { v: r2((a.present / (a.present + a.absent)) * 100) } : { v: null, why: "لا حضور مسجلاً للموظف في الفترة" };
        case "ABSENCE_DAYS": return { v: a ? a.absent : 0 }; case "LATE_MINUTES": return { v: a ? a.late : 0 };
        default: return { v: null };
      }
    };
    const vals: Record<string, { target: number | null; actual: number | null; why?: string }> = {};
    for (const k of kpis) {
      const tg = targets.find((x: any) => x.employeeId === m.employeeId && x.kpi === k.key);
      if (KPI_SOURCES[k.source].manual) vals[k.key] = { target: tg ? n(tg.target) : null, actual: tg && tg.actual !== null ? n(tg.actual) : null };
      else { const r = auto(k.source); vals[k.key] = { target: tg ? n(tg.target) : null, actual: r.v, why: r.why }; }
    }
    out.set(m.employeeId, vals);
  }
  return out;
}
/** The period as it stands now: every member's measures, score and pay — nothing is saved. */
export async function preview(t: Db, C: string, id: string, q: any = {}) {
  const s = await one(t, C, id); const P = periodOf(s.period, isDate(q?.period) ? q.period : today()), td = today();
  const members = await t.rows(`${MEMBER_SQL} WHERE m.scheme_id=$1 AND m.is_active ORDER BY e.name`, [s.id]);
  const vals = await measure(t, C, s, P, members);
  const lines = members.map((m: any) => {
    const basis = basisOf(s, m, P), calc = scoreMember((s.kpis || []) as Kpi[], (s.curve || {}) as Curve, basis.amount, vals.get(m.employeeId) || {});
    return { employeeId: m.employeeId, code: m.code, name: m.name, department: m.department, jobTitle: m.jobTitle, repId: m.repId || null, basis, ...calc };
  });
  const ranked = [...lines].sort((a, b) => (b.scorePct ?? -1) - (a.scorePct ?? -1)); ranked.forEach((l, i) => ((l as any).rank = l.scorePct === null ? null : i + 1));
  const run = await t.maybe(`SELECT id, number, status, total FROM incentive_runs WHERE scheme_id=$1 AND period_from=$2 AND status<>'CANCELLED'`, [s.id, P.from]);
  const elapsed = td < P.from ? 0 : td > P.to ? 100 : r2((dayCount(P.from, td) / dayCount(P.from, P.to)) * 100);
  const scored = lines.filter((l) => l.scorePct !== null);
  return { scheme: schemeShape(s), period: P, elapsedPct: elapsed, lines, run: run ? { id: run.id, number: run.number, status: run.status, total: n(run.total) } : null,
    totals: { members: lines.length, amount: r2(lines.reduce((a, l) => a + l.amount, 0)), atFull: r2(lines.reduce((a, l) => a + l.basis.amount, 0)), avgScore: scored.length ? r2(scored.reduce((a, l) => a + l.scorePct!, 0) / scored.length) : null, reached: scored.filter((l) => l.scorePct! >= 100).length } };
}

// ───────────────────────── settling a period ─────────────────────────
const runShape = (r: any) => ({ id: r.id, number: r.number, schemeId: r.schemeId, schemeName: r.schemeName, from: iso(r.periodFrom), to: iso(r.periodTo), status: r.status, lines: r.lines || [], total: n(r.total), entryId: r.entryId, payEntryId: r.payEntryId, payrollPeriod: r.payrollPeriod, createdBy: r.createdBy, approvedBy: r.approvedBy, approvedAt: r.approvedAt, paidAt: iso(r.paidAt), isDemo: r.isDemo, createdAt: r.createdAt });
export async function listRuns(t: Db, C: string, q: any = {}) {
  const args: any[] = [C]; let w = "";
  if (uid(q.schemeId)) { args.push(q.schemeId); w += ` AND scheme_id=$${args.length}`; }
  return (await t.rows(`SELECT * FROM incentive_runs WHERE company_id=$1${w} ORDER BY period_from DESC, created_at DESC LIMIT 200`, args)).map((r: any) => ({ ...runShape(r), lines: undefined, members: (r.lines || []).length }));
}
const getRunRow = (t: Db, C: string, id: string, lock = false) => t.one(`SELECT * FROM incentive_runs WHERE id=$1 AND company_id=$2 ${lock ? "FOR UPDATE" : ""}`, [uid(id), C], "التسوية غير موجودة");
export const getRun = async (t: Db, C: string, id: string) => runShape(await getRunRow(t, C, id));
const totalOf = (lines: any[]) => r2(lines.reduce((a, l) => a + n(l.final), 0));
/** Settles a period: the computation as it stands is kept, as a draft a manager may still adjust. */
export async function createRun(t: Db, C: string, user: { name: string; id?: string }, id: string, b: any, o: { isDemo?: boolean } = {}) {
  const pv = await preview(t, C, id, { period: b?.period });
  if (pv.run) throw conflict(`سُوّيت هذه الفترة مسبقاً (${pv.run.number})`);
  if (pv.period.to > today() && !b?.early && !o.isDemo) throw new AppError(409, `الفترة لم تنتهِ بعد (${pv.period.to}) — الأرقام قد تتغير. أكّد التسوية المبكرة إن أردت`, "PERIOD_OPEN", {});
  if (!pv.lines.length) throw bad("لا أعضاء في البرنامج");
  const lines = pv.lines.map((l) => ({ ...l, adjust: 0, note: null, final: l.amount }));
  const number = await nextNumber(t, C, "INC", pv.period.to > today() ? today() : pv.period.to);
  const r = await t.insert("incentive_runs", { companyId: C, number, schemeId: pv.scheme.id, schemeName: pv.scheme.name, periodFrom: pv.period.from, periodTo: pv.period.to, status: "DRAFT", lines: JSON.stringify(lines), total: totalOf(lines), createdBy: user.name, createdById: user.id || null, isDemo: !!o.isDemo || !!pv.scheme.isDemo });
  return runShape(r);
}
/** While a draft: recompute from the books, or adjust a member's amount with the reason. */
export async function updateRun(t: Db, C: string, id: string, b: any) {
  const r = await getRunRow(t, C, id, true);
  if (r.status !== "DRAFT") throw conflict("التسوية معتمدة — ألغِ اعتمادها لتعديلها");
  let lines: any[] = r.lines || [];
  if (b?.recalc) {
    const pv = await previewOfRun(t, C, r);
    lines = pv.map((l) => { const old = lines.find((x) => x.employeeId === l.employeeId); const adjust = old ? n(old.adjust) : 0; return { ...l, adjust, note: old?.note || null, final: r2(Math.max(0, l.amount + adjust)) }; });
  }
  for (const a of Array.isArray(b?.adjust) ? b.adjust : []) {
    const l = lines.find((x) => x.employeeId === a?.employeeId); if (!l) throw bad("العضو غير موجود في التسوية");
    const adj = r2(num(a.adjust)); const note = text(a.note, 200);
    if (adj !== 0 && !note) throw bad("اكتب سبب التعديل");
    if (l.amount + adj < -0.005) throw bad("التعديل يجعل الحافز سالباً");
    l.adjust = adj; l.note = adj === 0 ? null : note; l.final = r2(Math.max(0, l.amount + adj));
  }
  return runShape(await t.update("incentive_runs", { id: r.id, companyId: C }, { lines: JSON.stringify(lines), total: totalOf(lines) }));
}
async function previewOfRun(t: Db, C: string, r: any) { const pv = await preview(t, C, r.schemeId, { period: iso(r.periodFrom) }); return pv.lines; }
export async function approveRun(t: Db, C: string, user: { name: string; id?: string }, id: string, undo = false) {
  const r = await getRunRow(t, C, id, true);
  if (undo) { if (r.status !== "APPROVED") throw conflict("التسوية غير معتمدة"); return runShape(await t.update("incentive_runs", { id: r.id, companyId: C }, { status: "DRAFT", approvedBy: null, approvedAt: null })); }
  if (r.status !== "DRAFT") throw conflict("تُعتمد التسوية وهي مسودة فقط");
  // under the payroll approval policy, whoever prepared it does not approve it (one-person establishments excepted)
  const co = await t.one(`SELECT accounting FROM companies WHERE id=$1`, [C]);
  if (co.accounting?.hr?.requireApproval && r.createdById && user.id && r.createdById === user.id && (await t.one(`SELECT COUNT(*)::int c FROM memberships WHERE company_id=$1 AND is_active`, [C])).c > 1) throw conflict("سياسة المنشأة: يعتمد التسويةَ مستخدمٌ غير من أعدّها");
  return runShape(await t.update("incentive_runs", { id: r.id, companyId: C }, { status: "APPROVED", approvedBy: user.name, approvedAt: new Date() }));
}
export async function incentiveAccounts(t: Db, C: string) {
  return { expense: await ensureExpense(t, C, "BONUS_EXPENSE", "مكافآت وحوافز وعمولات الموظفين", "Bonuses & Incentives"), payable: await ensureNear(t, C, "INCENTIVES_PAYABLE", "SALARIES_PAYABLE", "حوافز مستحقة للموظفين", "Incentives Payable", 45) };
}
/** Pays an approved settlement: with the salaries (an earning for each member in the payroll month), or accrued by a journal. */
export async function payRun(t: Db, C: string, user: string, id: string, b: any) {
  const r = await getRunRow(t, C, id, true);
  if (r.status !== "APPROVED") throw conflict(r.status === "DRAFT" ? "اعتمد التسوية أولاً" : "صُرفت هذه التسوية أو أُلغيت");
  const lines: any[] = r.lines || [], due = lines.filter((l) => n(l.final) > 0);
  if (!due.length) throw bad("لا حافز مستحقاً في هذه التسوية");
  const date = isDate(b?.date) ? String(b.date) : today();
  if (b?.via === "PAYROLL") {
    const period = /^\d{4}-\d{2}$/.test(String(b?.period || "")) ? String(b.period) : date.slice(0, 7);
    for (const l of due) { const item = await saveItem(t, C, user, { employeeId: l.employeeId, kind: "BONUS", amount: n(l.final), date, period, note: `حافز ${r.schemeName} — ${iso(r.periodFrom)} إلى ${iso(r.periodTo)} (${r.number})` }); l.payrollItemId = item.id; }
    return runShape(await t.update("incentive_runs", { id: r.id, companyId: C }, { status: "PAYROLL", payrollPeriod: period, lines: JSON.stringify(lines) }));
  }
  const A = await incentiveAccounts(t, C), total = totalOf(lines);
  // each member's centre carries his share
  const cc = new Map((await t.rows(`SELECT id, cost_center_id FROM employees WHERE company_id=$1 AND id = ANY($2::uuid[])`, [C, `{${due.map((l) => l.employeeId).join(",")}}`])).map((e: any) => [e.id, e.costCenterId || null]));
  const by = new Map<string | null, number>(); for (const l of due) { const k = (cc.get(l.employeeId) as string | null) ?? null; by.set(k, r2((by.get(k) || 0) + n(l.final))); }
  const e = await post(t, C, { date, type: "MANUAL", sourceType: "INCENTIVE", sourceId: r.id, reference: r.number, memo: `حوافز ${r.schemeName} عن ${iso(r.periodFrom)} — ${iso(r.periodTo)}`, createdBy: user, isDemo: !!r.isDemo,
    lines: [...[...by.entries()].map(([k, v]) => ({ account: A.expense, debit: v, costCenterId: k, description: `حوافز ${r.schemeName}` })), { account: A.payable, credit: total, description: `حوافز مستحقة — ${r.number}` }] });
  return runShape(await t.update("incentive_runs", { id: r.id, companyId: C }, { status: "POSTED", entryId: e!.id }));
}
/** The accrued incentives leave an account. */
export async function settleRun(t: Db, C: string, user: string, id: string, b: any) {
  const r = await getRunRow(t, C, id, true);
  if (r.status !== "POSTED") throw conflict(r.status === "PAYROLL" ? "هذه الحوافز تُصرف مع الرواتب من مسير الرواتب" : r.status === "PAID" ? "صُرفت هذه الحوافز" : "رحّل التسوية أولاً");
  const cash = await t.one(`SELECT id FROM accounts WHERE id=$1 AND company_id=$2 AND is_cash_bank AND NOT is_group`, [uid(b?.accountId), C], "اختر صندوقاً أو بنكاً");
  const date = isDate(b?.date) ? String(b.date) : today(), A = await incentiveAccounts(t, C);
  const e = await post(t, C, { date, type: "PAYMENT", sourceType: "INCENTIVE", sourceId: r.id, reference: r.number, memo: `صرف حوافز ${r.schemeName} — ${r.number}`, createdBy: user, isDemo: !!r.isDemo, lines: [{ account: A.payable, debit: n(r.total) }, { account: cash.id, credit: n(r.total) }] });
  return runShape(await t.update("incentive_runs", { id: r.id, companyId: C }, { status: "PAID", payEntryId: e!.id, paidAt: date }));
}
export async function cancelRun(t: Db, C: string, user: string, id: string) {
  const r = await getRunRow(t, C, id, true);
  if (r.status === "CANCELLED") throw conflict("التسوية ملغاة");
  if (r.status === "PAYROLL") {
    // the earnings leave the payroll items — unless a payroll run already took one
    for (const l of (r.lines || []).filter((x: any) => x.payrollItemId)) {
      const it = await t.maybe(`SELECT status FROM payroll_items WHERE id=$1 AND company_id=$2`, [l.payrollItemId, C]);
      if (it && it.status !== "OPEN") throw conflict(`حافز ${l.name} دخل مسير رواتب — احذف المسير المسودة أولاً، أو صحّح بالشهر التالي`);
    }
    for (const l of (r.lines || []).filter((x: any) => x.payrollItemId)) if (await t.maybe(`SELECT 1 FROM payroll_items WHERE id=$1`, [l.payrollItemId])) await deleteItem(t, C, l.payrollItemId);
  }
  const td = today();
  if (r.payEntryId) await reverse(t, C, r.payEntryId, td, `إلغاء صرف حوافز ${r.number}`, user);
  if (r.entryId) await reverse(t, C, r.entryId, td, `إلغاء تسوية حوافز ${r.number}`, user);
  return runShape(await t.update("incentive_runs", { id: r.id, companyId: C }, { status: "CANCELLED" }));
}
/** The entries of a settlement are undone from the settlement, not from the journal. */
export async function incentiveGuardOnReverse(t: Db, C: string, entryId: string) {
  const e = await t.maybe(`SELECT source_type, source_id FROM journal_entries WHERE id=$1 AND company_id=$2`, [entryId, C]);
  if (!e || e.sourceType !== "INCENTIVE" || !e.sourceId) return;
  const r = await t.maybe(`SELECT number, status FROM incentive_runs WHERE id=$1 AND company_id=$2`, [e.sourceId, C]);
  if (r && r.status !== "CANCELLED") throw conflict(`هذا قيد تسوية الحوافز ${r.number} — ألغِ التسوية من شاشة الحوافز فيُعكس قيدها`);
}

// ───────────────────────── reading it as a whole ─────────────────────────
/** Every active scheme for the period that holds a date: who stands where. */
export async function board(t: Db, C: string, q: any = {}) {
  const schemes = await t.rows(`SELECT id FROM incentive_schemes WHERE company_id=$1 AND is_active ORDER BY name`, [C]);
  const out: any[] = [];
  for (const s of schemes) { const pv = await preview(t, C, s.id, { period: q?.date });
    out.push({ scheme: pv.scheme, period: pv.period, elapsedPct: pv.elapsedPct, run: pv.run, totals: pv.totals,
      members: [...pv.lines].sort((a, b) => (b.scorePct ?? -1) - (a.scorePct ?? -1)).map((l) => ({ employeeId: l.employeeId, name: l.name, department: l.department, scorePct: l.scorePct, payPct: l.payPct, amount: l.amount, atFull: l.basis.amount, rank: (l as any).rank,
        // on pace: the score against the share of the period that has passed
        pace: l.scorePct === null ? null : pv.elapsedPct <= 0 ? null : pv.elapsedPct >= 100 ? (l.scorePct >= 100 ? "DONE" : "SHORT") : l.scorePct >= pv.elapsedPct ? "AHEAD" : l.scorePct >= pv.elapsedPct * 0.8 ? "NEAR" : "BEHIND",
        kpis: l.kpis.map((k) => ({ label: k.label, target: k.target, actual: k.actual, achievedPct: k.achievedPct })) })) });
  }
  const ledger = await t.maybe(`SELECT COALESCE(SUM(l.credit-l.debit),0) b FROM journal_lines l JOIN accounts a ON a.id=l.account_id JOIN journal_entries e ON e.id=l.entry_id WHERE a.company_id=$1 AND a.system_key='INCENTIVES_PAYABLE' AND e.status='POSTED'`, [C]);
  const owed = r2(n((await t.one(`SELECT COALESCE(SUM(total),0) v FROM incentive_runs WHERE company_id=$1 AND status='POSTED'`, [C])).v));
  return { schemes: out, payable: { owed, ledger: r2(n(ledger?.b)), match: Math.abs(owed - n(ledger?.b)) < 0.01 } };
}
/** What the signed-in user stands at in the schemes he takes part in (through the representative his user is). */
export async function myTargets(t: Db, C: string, userId: string) {
  const emp = await t.maybe(`SELECT e.id, e.name FROM sales_reps r JOIN employees e ON e.id=r.employee_id WHERE r.company_id=$1 AND r.user_id=$2`, [C, userId]);
  if (!emp) return { linked: false, schemes: [], history: [] };
  const schemes = await t.rows(`SELECT s.id FROM incentive_schemes s JOIN incentive_members m ON m.scheme_id=s.id AND m.is_active WHERE s.company_id=$1 AND s.is_active AND m.employee_id=$2 ORDER BY s.name`, [C, emp.id]);
  const out: any[] = [];
  for (const s of schemes) { const pv = await preview(t, C, s.id, {}); const l = pv.lines.find((x) => x.employeeId === emp.id); if (l) out.push({ scheme: { id: pv.scheme.id, name: pv.scheme.name, periodName: pv.scheme.periodName }, period: pv.period, elapsedPct: pv.elapsedPct, line: { ...l, rank: (l as any).rank }, members: pv.lines.length }); }
  const runs = await t.rows(`SELECT number, scheme_name, period_from, period_to, status, lines FROM incentive_runs WHERE company_id=$1 AND status NOT IN ('CANCELLED','DRAFT') ORDER BY period_from DESC LIMIT 60`, [C]);
  const history = runs.map((r: any) => { const l = (r.lines || []).find((x: any) => x.employeeId === emp.id); return l ? { number: r.number, scheme: r.schemeName, from: iso(r.periodFrom), to: iso(r.periodTo), status: r.status, scorePct: l.scorePct, amount: n(l.final) } : null; }).filter(Boolean);
  return { linked: true, employee: emp.name, schemes: out, history };
}
/** Short facts for the assistant and the alerts. */
export async function incentiveStatus(t: Db, C: string) {
  const b = await board(t, C, {});
  return { schemes: b.schemes.map((s: any) => ({ name: s.scheme.name, period: s.period.label, elapsedPct: s.elapsedPct, members: s.totals.members, avgScore: s.totals.avgScore, reached: s.totals.reached, expected: s.totals.amount, atFull: s.totals.atFull, settled: s.run ? s.run.status : null,
    top: s.members.slice(0, 3).map((m: any) => ({ name: m.name, scorePct: m.scorePct })), behind: s.members.filter((m: any) => m.pace === "BEHIND").map((m: any) => ({ name: m.name, scorePct: m.scorePct })).slice(0, 5) })), payable: b.payable };
}
export async function incentiveAlerts(t: Db, C: string) {
  const out: { level: string; text: string; to: string; count: number }[] = [];
  const schemes = await t.rows(`SELECT id, name, period FROM incentive_schemes WHERE company_id=$1 AND is_active`, [C]);
  if (!schemes.length) return out;
  const td = today();
  let unsettled = 0, noTargets = 0;
  for (const s of schemes) {
    const prev = prevPeriod(s.period, periodOf(s.period, td).from), cur = periodOf(s.period, td);
    const hadTargets = await t.maybe(`SELECT 1 FROM incentive_targets WHERE scheme_id=$1 AND period_from=$2 LIMIT 1`, [s.id, prev.from]);
    if (hadTargets && !(await t.maybe(`SELECT 1 FROM incentive_runs WHERE scheme_id=$1 AND period_from=$2 AND status<>'CANCELLED'`, [s.id, prev.from]))) unsettled++;
    if ((await t.maybe(`SELECT 1 FROM incentive_members WHERE scheme_id=$1 AND is_active LIMIT 1`, [s.id])) && !(await t.maybe(`SELECT 1 FROM incentive_targets WHERE scheme_id=$1 AND period_from=$2 LIMIT 1`, [s.id, cur.from]))) noTargets++;
  }
  if (unsettled) out.push({ level: "info", text: `${unsettled} برنامج حوافز انتهت فترته ولم تُسوَّ`, to: "/incentives", count: unsettled });
  if (noTargets) out.push({ level: "info", text: `${noTargets} برنامج حوافز بلا أهداف للفترة الحالية`, to: "/incentives", count: noTargets });
  const waiting = await t.one(`SELECT COUNT(*)::int c FROM incentive_runs WHERE company_id=$1 AND status='DRAFT'`, [C]);
  if (waiting.c) out.push({ level: "info", text: `${waiting.c} تسوية حوافز بانتظار الاعتماد`, to: "/incentives?tab=runs", count: waiting.c });
  return out;
}
