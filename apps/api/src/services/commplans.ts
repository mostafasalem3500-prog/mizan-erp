/**
 * 3.65.0 — commission plans.
 *
 * A plan is one rule or several; the commission of a period is their sum. A rule says WHAT is measured and HOW it pays:
 *   measure  UNITS (units sold) · SALES (net before VAT) · PROFIT (gross profit) · COLLECTED (received from his invoices,
 *            before VAT) · INVOICES (number of invoices) · NEW_CUSTOMERS (customers whose first invoice is his, in the period)
 *   method   RATE          a single rate: a percentage for money, an amount per unit for counts
 *            TIER_WHOLE    the band reached sets the rate for everything measured
 *            TIER_MARGINAL each band pays its own rate on what falls inside it
 *            TIER_FIXED    the band reached pays a fixed amount («3,000 units or more → 1,500»)
 *            TARGET_FIXED  bands of target achievement (%) pay a fixed amount («100% of target → 1,000»)
 * A rule may be limited to categories or items. Returns in the period reduce every measure on their own (a credit note
 * carries the representative of its invoice). The plan may also hold a gate (nothing below a share of the target) and a
 * cap. The computation is returned line by line with its steps, so whoever reads it can check it by hand.
 */
import { Db } from "../db/pool";
import { bad, conflict, num, r2, r3 } from "../lib/core";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const n = (v: any) => Number(v || 0);
export const MEASURES: Record<string, { ar: string; money: boolean; lines: boolean }> = {
  UNITS: { ar: "الوحدات المباعة", money: false, lines: true }, SALES: { ar: "صافي المبيعات", money: true, lines: true }, PROFIT: { ar: "مجمل الربح", money: true, lines: true },
  COLLECTED: { ar: "المحصَّل من فواتيره", money: true, lines: false }, INVOICES: { ar: "عدد الفواتير", money: false, lines: false }, NEW_CUSTOMERS: { ar: "عملاء جدد", money: false, lines: false },
  // 3.69.0: what the rest of his team sold — the team leader's share of his team's work (his own sales are not counted twice)
  TEAM_SALES: { ar: "صافي مبيعات فريقه (غير مبيعاته)", money: true, lines: false }, TEAM_PROFIT: { ar: "مجمل ربح فريقه (غير مبيعاته)", money: true, lines: false },
};
export const METHODS: Record<string, string> = { RATE: "نسبة أو مبلغ ثابت للوحدة", TIER_WHOLE: "شرائح — الشريحة التي يبلغها تُطبَّق على الكل", TIER_MARGINAL: "شرائح تصاعدية — كل شريحة على ما يقع فيها", TIER_FIXED: "مبلغ مقطوع حسب الشريحة التي يبلغها", TARGET_FIXED: "مكافأة مقطوعة حسب نسبة تحقيق الهدف" };
export type Rule = { label: string; measure: string; method: string; rate: number; tiers: { from: number; value: number }[]; categoryIds: string[]; productIds: string[] };
export type Plan = { id?: string; name: string; rules: Rule[]; gatePct: number | null; cap: number | null };

// ───────────────────────── the plan record ─────────────────────────
function cleanRule(x: any, k: number): Rule {
  const measure = MEASURES[String(x?.measure)] ? String(x.measure) : null;
  const method = METHODS[String(x?.method)] ? String(x.method) : null;
  if (!measure || !method) throw bad(`القاعدة ${k + 1}: اختر ما يُقاس وطريقة الاحتساب`);
  const M = MEASURES[measure];
  const rate = r3(num(x.rate));
  if (method === "RATE") { if (!(rate > 0)) throw bad(`القاعدة ${k + 1}: اكتب النسبة أو المبلغ`); if (M.money && rate > 100) throw bad(`القاعدة ${k + 1}: النسبة لا تتجاوز 100%`); }
  let tiers: { from: number; value: number }[] = [];
  if (method !== "RATE") {
    tiers = (Array.isArray(x.tiers) ? x.tiers : []).map((t: any) => ({ from: r3(num(t?.from)), value: r3(num(t?.value)) })).filter((t: any) => t.from >= 0 && t.value >= 0).sort((a: any, b: any) => a.from - b.from).slice(0, 20);
    if (!tiers.length) throw bad(`القاعدة ${k + 1}: أضف شريحة واحدة على الأقل`);
    if (new Set(tiers.map((t) => t.from)).size !== tiers.length) throw bad(`القاعدة ${k + 1}: شريحتان تبدآن من الرقم نفسه`);
    if ((method === "TIER_WHOLE" || method === "TIER_MARGINAL") && M.money && tiers.some((t) => t.value > 100)) throw bad(`القاعدة ${k + 1}: نسبة الشريحة لا تتجاوز 100%`);
  }
  const ids = (v: any) => (Array.isArray(v) ? v : []).map(String).filter((s: string) => UUID.test(s)).slice(0, 200);
  const scoped = M.lines && method !== "TARGET_FIXED";
  return { label: String(x.label || "").trim().slice(0, 80) || `${MEASURES[measure].ar}`, measure, method, rate: method === "RATE" ? rate : 0, tiers, categoryIds: scoped ? ids(x.categoryIds) : [], productIds: scoped ? ids(x.productIds) : [] };
}
export function cleanPlan(b: any): { name: string; description: string | null; rules: Rule[]; gatePct: number | null; cap: number | null; isActive: boolean } {
  const name = String(b?.name || "").trim().slice(0, 80);
  if (!name) throw bad("اكتب اسم الخطة");
  const rules = (Array.isArray(b.rules) ? b.rules : []).slice(0, 12).map(cleanRule);
  if (!rules.length) throw bad("أضف قاعدة احتساب واحدة على الأقل");
  const opt = (v: any, max: number, msg: string) => { if (v === null || v === undefined || v === "") return null; const x = r2(num(v)); if (!(x > 0 && x <= max)) throw bad(msg); return x; };
  return { name, description: b.description ? String(b.description).slice(0, 300) : null, rules, gatePct: opt(b.gatePct, 1000, "حد الاستحقاق نسبة من الهدف"), cap: opt(b.cap, 1e12, "السقف مبلغ موجب"), isActive: b.isActive === undefined ? true : !!b.isActive };
}
const shape = (r: any) => ({ id: r.id, name: r.name, description: r.description, rules: r.rules || [], gatePct: r.gatePct === null || r.gatePct === undefined ? null : n(r.gatePct), cap: r.cap === null || r.cap === undefined ? null : n(r.cap), isActive: r.isActive, reps: r.reps ?? 0 });
export async function listPlans(t: Db, C: string) {
  return (await t.rows(`SELECT p.*, (SELECT COUNT(*)::int FROM sales_reps r WHERE r.company_id=p.company_id AND r.plan_id=p.id) reps FROM commission_plans p WHERE p.company_id=$1 ORDER BY p.is_active DESC, p.name`, [C])).map(shape);
}
export async function savePlan(t: Db, C: string, b: any, id?: string) {
  const c = cleanPlan(b);
  const row = { name: c.name, description: c.description, rules: JSON.stringify(c.rules), gatePct: c.gatePct, cap: c.cap, isActive: c.isActive, updatedAt: new Date() };
  const dup = (e: any) => { if (e.code === "23505") throw conflict("توجد خطة بهذا الاسم"); throw e; };
  if (id) { const cur = await t.one(`SELECT id FROM commission_plans WHERE id=$1 AND company_id=$2`, [UUID.test(id) ? id : null, C], "الخطة غير موجودة"); return shape(await t.update("commission_plans", { id: cur.id, companyId: C }, row).catch(dup)); }
  if ((await t.one(`SELECT COUNT(*)::int c FROM commission_plans WHERE company_id=$1`, [C])).c >= 100) throw bad("حتى 100 خطة للمنشأة");
  return shape(await t.insert("commission_plans", { companyId: C, ...row, isDemo: !!b?.isDemo }).catch(dup));
}
export async function deletePlan(t: Db, C: string, id: string) {
  const cur = await t.one(`SELECT id FROM commission_plans WHERE id=$1 AND company_id=$2`, [UUID.test(id) ? id : null, C], "الخطة غير موجودة");
  const used = await t.one(`SELECT COUNT(*)::int c FROM sales_reps WHERE company_id=$1 AND plan_id=$2`, [C, cur.id]);
  if (used.c) throw conflict(`الخطة مُسنَدة إلى ${used.c} مندوب — غيّر خطتهم أولاً`);
  await t.exec(`DELETE FROM commission_plans WHERE id=$1`, [cur.id]);
  return { ok: true };
}

// ───────────────────────── the computation (no database) ─────────────────────────
export type Measured = { value: number; returns?: number };
const fmtN = (v: number) => v.toLocaleString("en-US", { maximumFractionDigits: 3 });
/** One rule on a measured value. `achievedPct` is the share of the target reached (for TARGET_FIXED). */
export function calcRule(rule: Rule, measured: number, achievedPct: number | null) {
  const M = MEASURES[rule.measure], v = Math.max(0, measured);
  const unit = M.money ? "%" : " للوحدة";
  const pay = (base: number, rate: number) => r2(M.money ? (base * rate) / 100 : base * rate);
  const steps: { text: string; amount: number }[] = [];
  let amount = 0, tier: { from: number; value: number } | null = null;
  const reached = (x: number) => [...rule.tiers].reverse().find((t) => x + 1e-9 >= t.from) || null;
  if (rule.method === "RATE") { amount = pay(v, rule.rate); steps.push({ text: `${fmtN(v)} × ${fmtN(rule.rate)}${unit}`, amount }); }
  else if (rule.method === "TIER_WHOLE") { tier = reached(v); amount = tier ? pay(v, tier.value) : 0; steps.push({ text: tier ? `بلغ شريحة «من ${fmtN(tier.from)}»: ${fmtN(v)} × ${fmtN(tier.value)}${unit}` : `لم يبلغ أول شريحة (${fmtN(rule.tiers[0].from)})`, amount }); }
  else if (rule.method === "TIER_MARGINAL") {
    rule.tiers.forEach((t, i) => { const top = rule.tiers[i + 1]?.from ?? Infinity; const part = Math.max(0, Math.min(v, top) - t.from); if (part > 0) { const a = pay(part, t.value); amount = r2(amount + a); tier = t; steps.push({ text: `من ${fmtN(t.from)}${top === Infinity ? " فأكثر" : ` إلى ${fmtN(top)}`}: ${fmtN(part)} × ${fmtN(t.value)}${unit}`, amount: a }); } });
    if (!steps.length) steps.push({ text: `لم يبلغ أول شريحة (${fmtN(rule.tiers[0].from)})`, amount: 0 });
  }
  else if (rule.method === "TIER_FIXED") { tier = reached(v); amount = tier ? r2(tier.value) : 0; steps.push({ text: tier ? `بلغ ${fmtN(v)} — شريحة «من ${fmtN(tier.from)}» مبلغها مقطوع` : `بلغ ${fmtN(v)} ولم يبلغ أول شريحة (${fmtN(rule.tiers[0].from)})`, amount }); }
  else { // TARGET_FIXED
    if (achievedPct === null) steps.push({ text: "لا هدف محدَّداً للمندوب — لا مكافأة هدف", amount: 0 });
    else { tier = reached(achievedPct); amount = tier ? r2(tier.value) : 0; steps.push({ text: tier ? `حقق ${fmtN(r2(achievedPct))}% من الهدف — شريحة «من ${fmtN(tier.from)}%»` : `حقق ${fmtN(r2(achievedPct))}% من الهدف ولم يبلغ ${fmtN(rule.tiers[0].from)}%`, amount }); }
  }
  return { label: rule.label, measure: rule.measure, measureName: M.ar, method: rule.method, methodName: METHODS[rule.method], measured: r3(measured), tierFrom: tier ? (tier as any).from : null, steps, amount: r2(amount) };
}
/**
 * The whole plan. `measure(rule)` gives each rule its measured value; `target` is the period's target and `salesNet` the
 * period's net sales (for the achievement).
 */
export function calcPlan(plan: Plan, measure: (r: Rule) => Measured, target: number, salesNet: number) {
  const achievedPct = target > 0 ? r2((salesNet / target) * 100) : null;
  const lines = plan.rules.map((r) => { const m = measure(r); return { ...calcRule(r, m.value, achievedPct), returns: r3(m.returns || 0) }; });
  const gross = r2(lines.reduce((a, l) => a + l.amount, 0));
  const notes: string[] = [];
  let amount = gross;
  if (plan.gatePct && gross > 0) {
    if (achievedPct === null) notes.push(`حد الاستحقاق ${plan.gatePct}% من الهدف لم يُطبَّق: لا هدف محدَّداً للمندوب`);
    else if (achievedPct + 1e-9 < plan.gatePct) { amount = 0; notes.push(`حقق ${achievedPct}% من الهدف وهو دون حد الاستحقاق ${plan.gatePct}% — لا عمولة لهذه الفترة`); }
  }
  if (plan.cap && amount > plan.cap) { notes.push(`العمولة المحتسبة ${fmtN(amount)} تجاوزت السقف ${fmtN(plan.cap)} — يُصرف السقف`); amount = r2(plan.cap); }
  return { planId: plan.id || null, planName: plan.name, lines, gross, amount: r2(Math.max(0, amount)), achievedPct, target: r2(target), notes };
}

// ───────────────────────── measuring a representative's period ─────────────────────────
/** Everything the rules may measure for a representative in a period, read once. */
export async function loadMeasures(t: Db, C: string, repId: string, from: string, to: string) {
  const [lines, heads, fresh] = await Promise.all([
    t.rows(`SELECT l.product_id, p.category_id, i.kind, i.date, (CASE WHEN l.product_id IS NULL THEN 0 ELSE l.qty * COALESCE(l.factor,1) END) units, l.net_amount*COALESCE(i.exchange_rate,1) net, l.unit_cost * l.qty * COALESCE(l.factor,1) cost, (o.date < $3) prior
       FROM invoice_lines l JOIN invoices i ON i.id=l.invoice_id LEFT JOIN products p ON p.id=l.product_id LEFT JOIN invoices o ON o.id=i.origin_id
       WHERE i.company_id=$1 AND i.sales_rep_id=$2 AND i.direction='SALE' AND i.status='POSTED' AND i.kind IN ('INVOICE','CREDIT_NOTE','DEBIT_NOTE') AND i.date BETWEEN $3 AND $4`, [C, repId, from, to]),
    t.one(`SELECT COUNT(*) FILTER (WHERE kind='INVOICE')::int invoices FROM invoices WHERE company_id=$1 AND sales_rep_id=$2 AND direction='SALE' AND status='POSTED' AND date BETWEEN $3 AND $4`, [C, repId, from, to]),
    // (a line with no item — free text, or a price-only credit note — moves money but is not a unit sold or returned)
    // a new customer: his first sales invoice ever is this representative's and falls in the period
    t.one(`SELECT COUNT(*)::int c FROM (SELECT DISTINCT ON (partner_id) partner_id, sales_rep_id, date FROM invoices WHERE company_id=$1 AND direction='SALE' AND kind='INVOICE' AND status='POSTED' AND partner_id IS NOT NULL ORDER BY partner_id, date, created_at) f
       JOIN partners pt ON pt.id=f.partner_id WHERE f.sales_rep_id=$2 AND f.date BETWEEN $3 AND $4 AND COALESCE(pt.code,'') <> 'WALKIN'`, [C, repId, from, to]),
  ]);
  // the team: the other representatives who carry the same team name
  const team = await t.one(`SELECT COALESCE(SUM(i.taxable*COALESCE(i.exchange_rate,1)*CASE WHEN i.kind='CREDIT_NOTE' THEN -1 ELSE 1 END),0) net, COALESCE(SUM(COALESCE(i.cost_total,0)*CASE WHEN i.kind='CREDIT_NOTE' THEN -1 ELSE 1 END),0) cost, COUNT(DISTINCT o.id)::int members
       FROM sales_reps me JOIN sales_reps o ON o.company_id=me.company_id AND o.team=me.team AND o.id<>me.id
       LEFT JOIN invoices i ON i.sales_rep_id=o.id AND i.company_id=me.company_id AND i.direction='SALE' AND i.status='POSTED' AND i.kind IN ('INVOICE','CREDIT_NOTE','DEBIT_NOTE') AND i.date BETWEEN $3 AND $4
       WHERE me.id=$2 AND me.company_id=$1 AND me.team IS NOT NULL AND btrim(me.team) <> ''`, [C, repId, from, to]);
  const L = lines.map((l: any) => { const s = l.kind === "CREDIT_NOTE" ? -1 : 1; return { productId: l.productId, categoryId: l.categoryId, ret: l.kind === "CREDIT_NOTE", prior: !!l.prior && l.kind === "CREDIT_NOTE", units: n(l.units) * s, net: n(l.net) * s, profit: (n(l.net) - n(l.cost)) * s }; });
  return { lines: L, invoices: heads.invoices as number, newCustomers: fresh.c as number, teamNet: r2(n(team.net)), teamProfit: r2(n(team.net) - n(team.cost)), teamMembers: team.members as number };
}
export type Loaded = Awaited<ReturnType<typeof loadMeasures>>;
/** A rule's measured value from what was loaded. `collected` comes from the statement (receipts are per invoice, not per line). */
export function measureOf(rule: Rule, d: Loaded, collected: number): Measured {
  if (rule.measure === "COLLECTED") return { value: collected };
  if (rule.measure === "INVOICES") return { value: d.invoices };
  if (rule.measure === "NEW_CUSTOMERS") return { value: d.newCustomers };
  if (rule.measure === "TEAM_SALES") return { value: d.teamNet };
  if (rule.measure === "TEAM_PROFIT") return { value: d.teamProfit };
  const inScope = (l: any) => (!rule.categoryIds.length && !rule.productIds.length) || (l.productId && rule.productIds.includes(l.productId)) || (l.categoryId && rule.categoryIds.includes(l.categoryId));
  const key = rule.measure === "UNITS" ? "units" : rule.measure === "PROFIT" ? "profit" : "net";
  let value = 0, returns = 0;
  for (const l of d.lines) if (inScope(l)) { value += (l as any)[key]; if (l.ret) returns += -(l as any)[key]; }
  return { value: rule.measure === "UNITS" ? r3(value) : r2(value), returns: rule.measure === "UNITS" ? r3(returns) : r2(returns) };
}
/** The plan a representative is on: his plan, or — with none — his own rate and basis as a one-rule plan. */
export async function planOfRep(t: Db, C: string, rep: any, overrideId?: string | null): Promise<Plan> {
  const pid = overrideId && UUID.test(String(overrideId)) ? String(overrideId) : rep.planId;
  if (pid) { const p = await t.maybe(`SELECT * FROM commission_plans WHERE id=$1 AND company_id=$2`, [pid, C]); if (p) return { id: p.id, name: p.name, rules: p.rules || [], gatePct: p.gatePct === null ? null : n(p.gatePct), cap: p.cap === null ? null : n(p.cap) }; if (overrideId) throw bad("الخطة غير موجودة"); }
  const basis = ["SALES", "COLLECTED", "PROFIT"].includes(rep.basis) ? rep.basis : "SALES";
  return { name: "نسبة المندوب", rules: n(rep.commissionPct) > 0 ? [{ label: `${n(rep.commissionPct)}% من ${MEASURES[basis].ar}`, measure: basis, method: "RATE", rate: n(rep.commissionPct), tiers: [], categoryIds: [], productIds: [] }] : [], gatePct: null, cap: null };
}
