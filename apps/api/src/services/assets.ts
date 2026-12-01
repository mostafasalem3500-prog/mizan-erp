/**
 * Fixed assets: acquisition, depreciation by policy, what happens to an asset afterwards, and disposal.
 *
 * 3.68.0 — depreciation is computed from a «basis»: the carrying amount, residual value, remaining life and method in
 * force since the asset was bought or since the last thing that changed them (an addition, a change of estimate, an
 * impairment). Every such change is prospective: what was posted stays, and what is left is spread over what remains.
 *
 * Methods — a month's charge for an asset whose depreciable amount is D over n months:
 *   SL   straight line:            D ÷ n each month; the last month takes what is left, so the total is exact
 *   DB   declining balance:        year's charge = carrying amount at the start of the year × rate; spread evenly
 *                                  over the year's months. The last year takes what is left down to the residual value;
 *                                  with «switch to straight line» a year is never charged less than straight line would
 *   DDB  double declining:         DB at a rate of 2 ÷ life in years
 *   SYD  sum of the years' digits: year y (from 0) takes D × (N − y) ÷ (N(N+1)÷2), N = life in years
 *   UOP  units of production:      D × units used ÷ total units, from the usage entered for each month
 *   NONE land: never depreciated
 *
 * The month an asset starts in — the policy's convention — decides the first month (`startFor`); with «by days» the
 * first calendar month takes the share of its days after the purchase, and every later month the rest of one asset
 * month plus the same share of the next (`calendarAmounts`).
 */
import { Db } from "../db/pool";
import { bad, conflict, r2, r3, D, num, isDate, today, monthEnd, addMonths, AppError } from "../lib/core";
import { post, nextNumber, accountByKey } from "../accounting/engine";
import { ensureNear } from "./manufacturing";

export const METHODS: Record<string, string> = { SL: "القسط الثابت", DB: "القسط المتناقص (نسبة من الرصيد)", DDB: "القسط المتناقص المضاعف", SYD: "مجموع أرقام السنوات", UOP: "وحدات الإنتاج أو الاستخدام", NONE: "لا يُهلك (أراضٍ)" };
export const CONVENTIONS: Record<string, string> = { FULL_MONTH: "شهر الشراء يُحتسب كاملاً", NEXT_MONTH: "يبدأ من الشهر التالي للشراء", MID_MONTH: "نصف الشهر: الشراء حتى يوم 15 يُحتسب شهره", DAYS: "بالأيام من تاريخ الشراء" };
export const DISPOSAL_MONTH: Record<string, string> = { NONE: "لا إهلاك في شهر الاستبعاد", FULL: "شهر الاستبعاد يُحتسب كاملاً", DAYS: "بالأيام حتى تاريخ الاستبعاد" };
export interface Policy { convention: string; disposalMonth: string; capitalizeMin: number; switchToSl: boolean; auto: boolean }
export interface Basis { start: string; ff: number; carrying: number; salvage: number; months: number; method: string; dbRate?: number | null; switchToSl?: boolean; unitsLeft?: number; unitsAtStart?: number; accAtStart?: number }

const firstOf = (d: string) => String(d).slice(0, 8) + "01";
const ds = (d: any) => (d ? String(d).slice(0, 10) : "");
const text = (v: any, max = 200) => { const s = String(v ?? "").trim(); return s ? s.slice(0, max) : null; };
const monthsDiff = (a: string, b: string) => (Number(b.slice(0, 4)) - Number(a.slice(0, 4))) * 12 + (Number(b.slice(5, 7)) - Number(a.slice(5, 7)));
const prevMonthEnd = (d: string) => monthEnd(addMonths(firstOf(d), -1));
const nextMonthStart = (d: string) => firstOf(addMonths(firstOf(d), 1));

// ───────────────────────── the policy ─────────────────────────
export async function getPolicy(t: Db, C: string): Promise<Policy> {
  const c = await t.one(`SELECT accounting->'depreciation' p FROM companies WHERE id=$1`, [C]);
  const p = c.p || {};
  return { convention: CONVENTIONS[p.convention] ? p.convention : "FULL_MONTH", disposalMonth: DISPOSAL_MONTH[p.disposalMonth] ? p.disposalMonth : "NONE", capitalizeMin: Math.max(0, r2(num(p.capitalizeMin))), switchToSl: p.switchToSl !== false, auto: !!p.auto };
}
export async function savePolicy(t: Db, C: string, b: any) {
  const cur = await getPolicy(t, C);
  if (b.convention !== undefined && !CONVENTIONS[b.convention]) throw bad("قاعدة بدء الإهلاك غير معروفة");
  if (b.disposalMonth !== undefined && !DISPOSAL_MONTH[b.disposalMonth]) throw bad("قاعدة شهر الاستبعاد غير معروفة");
  if (b.capitalizeMin !== undefined && !(num(b.capitalizeMin) >= 0)) throw bad("حد الرسملة لا يكون سالباً");
  const next: Policy = { convention: b.convention ?? cur.convention, disposalMonth: b.disposalMonth ?? cur.disposalMonth, capitalizeMin: b.capitalizeMin !== undefined ? r2(num(b.capitalizeMin)) : cur.capitalizeMin, switchToSl: b.switchToSl !== undefined ? !!b.switchToSl : cur.switchToSl, auto: b.auto !== undefined ? !!b.auto : cur.auto };
  await t.exec(`UPDATE companies SET accounting = jsonb_set(COALESCE(accounting,'{}'::jsonb), '{depreciation}', $2::jsonb) WHERE id=$1`, [C, JSON.stringify(next)]);
  return next;
}

// ───────────────────────── asset classes ─────────────────────────
const DEFAULT_CLASSES: [string, string, number, number, RegExp | null][] = [
  ["مبانٍ وإنشاءات", "SL", 300, 0, /مبان|مبنى|إنشاء|عقار/], ["آلات ومعدات", "SL", 120, 5, /آلات|معدات|مكائن/], ["سيارات ووسائل نقل", "SL", 60, 10, /سيار|نقل|مركبات/],
  ["أثاث ومفروشات", "SL", 84, 0, /أثاث|مفروش/], ["أجهزة حاسب وتقنية", "SL", 48, 0, /حاسب|كمبيوتر|تقنية|أجهزة/], ["تحسينات على مبانٍ مستأجرة", "SL", 60, 0, /تحسين|ديكور/], ["أراضٍ", "NONE", 1, 0, /أراض|أرض/],
];
export async function listCategories(t: Db, C: string) {
  let rows = await t.rows(`SELECT * FROM asset_categories WHERE company_id=$1 ORDER BY created_at, name`, [C]);
  if (!rows.length) {
    // a first set to start from: usual lives, and the matching accounts of the chart where their names say so
    const accs = await t.rows(`SELECT id, name_ar, subtype FROM accounts WHERE company_id=$1 AND NOT is_group AND subtype IN ('FIXED_ASSET','ACC_DEPRECIATION')`, [C]);
    for (const [name, method, life, salvage, rx] of DEFAULT_CLASSES) {
      const a = rx ? accs.find((x: any) => x.subtype === "FIXED_ASSET" && rx.test(x.nameAr)) : null;
      const d = rx ? accs.find((x: any) => x.subtype === "ACC_DEPRECIATION" && rx.test(x.nameAr)) : null;
      await t.exec(`INSERT INTO asset_categories(company_id, name, method, life_months, salvage_pct, asset_account_id, acc_dep_account_id) VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING`, [C, name, method, life, salvage, a?.id || null, d?.id || null]);
    }
    rows = await t.rows(`SELECT * FROM asset_categories WHERE company_id=$1 ORDER BY created_at, name`, [C]);
  }
  const used = await t.rows(`SELECT category_id, COUNT(*)::int n, COALESCE(SUM(cost) FILTER (WHERE status<>'DISPOSED'),0) cost, COALESCE(SUM(cost-accumulated) FILTER (WHERE status<>'DISPOSED'),0) nbv FROM fixed_assets WHERE company_id=$1 AND category_id IS NOT NULL GROUP BY 1`, [C]);
  const accName = new Map((await t.rows(`SELECT id, code, name_ar FROM accounts WHERE company_id=$1 AND id = ANY($2)`, [C, rows.flatMap((r: any) => [r.assetAccountId, r.accDepAccountId, r.depExpAccountId]).filter(Boolean)])).map((a: any) => [a.id, `${a.code} ${a.nameAr}`]));
  return rows.map((r: any) => { const u = used.find((x: any) => x.categoryId === r.id); return { id: r.id, name: r.name, method: r.method, methodAr: METHODS[r.method], lifeMonths: r.lifeMonths, salvagePct: num(r.salvagePct), dbRate: r.dbRate === null ? null : num(r.dbRate), assetAccountId: r.assetAccountId, accDepAccountId: r.accDepAccountId, depExpAccountId: r.depExpAccountId, assetAccount: accName.get(r.assetAccountId) || null, accDepAccount: accName.get(r.accDepAccountId) || null, depExpAccount: accName.get(r.depExpAccountId) || null, isActive: r.isActive, isDemo: r.isDemo, assets: u?.n || 0, cost: num(u?.cost), nbv: num(u?.nbv) }; });
}
async function checkAccounts(t: Db, C: string, b: any) {
  if (b.assetAccountId) await t.one(`SELECT id FROM accounts WHERE id=$1 AND company_id=$2 AND subtype='FIXED_ASSET' AND NOT is_group`, [b.assetAccountId, C], "حساب الأصل غير صحيح");
  if (b.accDepAccountId) await t.one(`SELECT id FROM accounts WHERE id=$1 AND company_id=$2 AND subtype='ACC_DEPRECIATION' AND NOT is_group`, [b.accDepAccountId, C], "حساب مجمع الإهلاك غير صحيح");
  if (b.depExpAccountId) await t.one(`SELECT id FROM accounts WHERE id=$1 AND company_id=$2 AND type='EXPENSE' AND NOT is_group`, [b.depExpAccountId, C], "حساب مصروف الإهلاك غير صحيح");
}
function checkMethod(method: string, life: number, dbRate: any, totalUnits?: any) {
  if (!METHODS[method]) throw bad("طريقة الإهلاك غير معروفة");
  if (method !== "NONE" && !(life >= 1 && life <= 1200)) throw bad("العمر الإنتاجي بالأشهر من 1 إلى 1200");
  if (method === "DB" && !(num(dbRate) > 0 && num(dbRate) <= 100)) throw bad("القسط المتناقص يحتاج نسبة سنوية بين 1 و100");
  if (method === "UOP" && totalUnits !== undefined && !(num(totalUnits) > 0)) throw bad("طريقة وحدات الإنتاج تحتاج إجمالي الوحدات المتوقعة من الأصل");
}
export async function saveCategory(t: Db, C: string, b: any, id?: string, o: { isDemo?: boolean } = {}) {
  const name = text(b.name, 80); if (!name) throw bad("اسم الفئة مطلوب");
  const method = b.method || "SL", life = Math.round(num(b.lifeMonths, 60));
  checkMethod(method, life, b.dbRate);
  const salvagePct = num(b.salvagePct); if (salvagePct < 0 || salvagePct >= 100) throw bad("نسبة القيمة التخريدية بين 0 وأقل من 100");
  await checkAccounts(t, C, b);
  if (await t.maybe(`SELECT 1 FROM asset_categories WHERE company_id=$1 AND name=$2 AND id IS DISTINCT FROM $3`, [C, name, id || null])) throw conflict("توجد فئة بهذا الاسم");
  const row = { name, method, lifeMonths: method === "NONE" ? 1 : life, salvagePct, dbRate: method === "DB" ? num(b.dbRate) : null, assetAccountId: b.assetAccountId || null, accDepAccountId: b.accDepAccountId || null, depExpAccountId: b.depExpAccountId || null, isActive: b.isActive !== false };
  if (id) { await t.one(`SELECT id FROM asset_categories WHERE id=$1 AND company_id=$2`, [id, C], "الفئة غير موجودة"); return t.update("asset_categories", { id, companyId: C }, row); }
  return t.insert("asset_categories", { companyId: C, ...row, isDemo: !!o.isDemo });
}
export async function deleteCategory(t: Db, C: string, id: string) {
  await t.one(`SELECT id FROM asset_categories WHERE id=$1 AND company_id=$2`, [id, C], "الفئة غير موجودة");
  const n = await t.one(`SELECT COUNT(*)::int n FROM fixed_assets WHERE category_id=$1`, [id]);
  if (n.n) throw conflict(`على هذه الفئة ${n.n} أصل — أوقفها بدل حذفها`);
  await t.exec(`DELETE FROM asset_categories WHERE id=$1`, [id]);
  return { ok: true };
}

// ───────────────────────── the arithmetic ─────────────────────────
/** The month depreciation starts in, and the share of that month it takes. */
export function startFor(acq: string, convention: string): { start: string; ff: number } {
  const day = Number(acq.slice(8, 10)), dim = Number(monthEnd(acq).slice(8, 10));
  if (convention === "NEXT_MONTH") return { start: nextMonthStart(acq), ff: 1 };
  if (convention === "MID_MONTH") return day <= 15 ? { start: firstOf(acq), ff: 1 } : { start: nextMonthStart(acq), ff: 1 };
  // the share is kept whole, not rounded: on a large asset a rounded share moves the first month by a few halalas from the hand calculation
  if (convention === "DAYS" && day > 1) return { start: firstOf(acq), ff: (dim - day + 1) / dim };
  return { start: firstOf(acq), ff: 1 };
}
/** The charge of each month of the asset's (remaining) life, in order. */
export function assetMonths(b: Basis): number[] {
  const dep = r2(num(b.carrying) - num(b.salvage)), n = Math.max(1, Math.round(num(b.months)));
  if (dep <= 0 || b.method === "NONE" || b.method === "UOP") return [];
  const out: number[] = [];
  if (b.method === "SL" || !METHODS[b.method]) {
    const m = r2(dep / n); let left = dep;
    for (let i = 1; i <= n; i++) { const a = i === n ? left : Math.min(m, left); out.push(r2(a)); left = r2(left - a); }
    return out;
  }
  const years = Math.ceil(n / 12), N = n / 12;
  const weights = Array.from({ length: years }, (_, y) => (N - y) * (Math.min(12, n - 12 * y) / 12)), wSum = weights.reduce((s, x) => s + x, 0);
  const rate = b.method === "DDB" ? Math.min(1, 2 / N) : Math.min(1, num(b.dbRate) / 100);
  let acc = 0;
  for (let y = 0; y < years; y++) {
    const inYear = Math.min(12, n - 12 * y), left = r2(dep - acc), last = y === years - 1;
    let A: number;
    if (b.method === "SYD") A = last ? left : r2((dep * weights[y]) / wSum);
    else {
      A = r2(((num(b.carrying) - acc) * rate * inYear) / 12);
      if (b.switchToSl !== false) A = Math.max(A, r2((left * inYear) / (n - 12 * y)));
      if (last) A = left;
    }
    A = Math.max(0, Math.min(A, left));
    const m = r2(A / inYear); let yl = A;
    for (let j = 1; j <= inYear; j++) { const a = j === inYear ? yl : Math.min(m, yl); out.push(r2(a)); yl = r2(yl - a); }
    acc = r2(acc + A);
  }
  return out;
}
/** The same charges laid on calendar months: with a part first month, each calendar month takes the end of one asset month and the start of the next. */
export function calendarAmounts(b: Basis): number[] {
  const L = assetMonths(b), ff = num(b.ff, 1) > 0 && num(b.ff, 1) < 1 ? num(b.ff) : 1;
  if (ff === 1 || !L.length) return L;
  const total = r2(L.reduce((s, x) => s + x, 0)), out: number[] = []; let acc = 0;
  for (let k = 0; k <= L.length; k++) {
    let a = k === L.length ? r2(total - acc) : r2((k ? L[k - 1] * (1 - ff) : 0) + L[k] * ff);
    a = Math.max(0, Math.min(a, r2(total - acc))); out.push(a); acc = r2(acc + a);
  }
  return out;
}
export const schedule = (b: Basis) => calendarAmounts(b).map((amount, i) => ({ periodEnd: monthEnd(addMonths(b.start, i)), amount }));
/** What an asset is depreciated from. Assets recorded before 3.68.0 have none stored: straight line over their life from the month they were bought. */
export function basisOf(a: any): Basis {
  const b = a.basis;
  if (b && b.start) return { start: b.start, ff: num(b.ff, 1) || 1, carrying: num(b.carrying), salvage: num(b.salvage), months: Math.max(1, Math.round(num(b.months, 1))), method: b.method || a.method || "SL", dbRate: b.dbRate ?? a.dbRate, switchToSl: b.switchToSl !== false, unitsLeft: num(b.unitsLeft), unitsAtStart: num(b.unitsAtStart), accAtStart: num(b.accAtStart) };
  return { start: firstOf(ds(a.acquisitionDate)), ff: 1, carrying: num(a.cost), salvage: num(a.salvageValue), months: a.usefulLifeMonths, method: a.method || "SL", dbRate: a.dbRate, switchToSl: true, unitsLeft: num(a.totalUnits), unitsAtStart: 0, accAtStart: 0 };
}
/** Months of life left after what has been depreciated. */
function monthsLeft(a: any) {
  const b = basisOf(a), rows = schedule(b);
  const done = a.lastDepreciation ? rows.filter((r) => r.periodEnd <= ds(a.lastDepreciation)).length : 0;
  if (!done) return b.months; // a part first month adds a calendar month, not a month of life
  return Math.max(0, rows.length - done);
}

// ───────────────────────── recording an asset ─────────────────────────
export interface AssetInput {
  name: string;
  category?: string;
  categoryId?: string | null;
  acquisitionDate: string;
  cost: number; // excluding VAT
  vatAmount?: number;
  salvageValue?: number;
  usefulLifeMonths: number;
  method?: string;
  dbRate?: number | null;
  convention?: string;
  totalUnits?: number | null;
  unitsUsed?: number | null;
  unitName?: string | null;
  assetAccountId?: string;
  accDepAccountId?: string;
  depExpAccountId?: string;
  payAccountId?: string | null; // cash/bank; null → AP supplier
  partnerId?: string | null;
  isDemo?: boolean;
  noJournal?: boolean; // asset existed before (opening balance) — no acquisition entry
  accumulated?: number; // opening accumulated depreciation
  openingDate?: string | null; // … as of this date; depreciation goes on from the month after
  branchId?: string | null;
  costCenterId?: string | null;
  location?: string | null;
  custodian?: string | null;
  serialNo?: string | null;
  tag?: string | null;
  warrantyEnd?: string | null;
  notes?: string | null;
  confirmSmall?: boolean; // below the capitalisation threshold, and meant
}

/** The basis a new asset starts from — also what the form's preview shows before anything is saved. */
export function firstBasis(a: { acquisitionDate: string; cost: number; salvage: number; life: number; method: string; dbRate?: number | null; convention: string; switchToSl: boolean; accumulated: number; openingDate?: string | null; totalUnits?: number; unitsUsed?: number }) {
  const acq = a.acquisitionDate; let { start, ff } = startFor(acq, a.convention);
  let carrying = a.cost, months = a.life, last: string | null = null;
  // an asset that comes with depreciation already taken: up to the date given, or — with none — up to the day before it is recorded
  const opening = a.openingDate || (a.accumulated > 0 ? prevMonthEnd(acq) : null);
  if (opening) {
    // what is left of the cost is spread over what is left of the life
    const upto = opening === monthEnd(opening) ? opening : prevMonthEnd(opening);
    const elapsed = upto >= monthEnd(start) ? monthsDiff(start, firstOf(upto)) + 1 : 0;
    if (elapsed > 0) { last = upto; start = nextMonthStart(upto); ff = 1; months = Math.max(1, a.life - elapsed); }
    carrying = r2(a.cost - a.accumulated);
  }
  const basis: Basis = { start, ff, carrying, salvage: a.salvage, months, method: a.method, dbRate: a.method === "DB" ? num(a.dbRate) : null, switchToSl: a.switchToSl };
  if (a.method === "UOP") { basis.unitsAtStart = r3(num(a.unitsUsed)); basis.unitsLeft = r3(num(a.totalUnits) - num(a.unitsUsed)); basis.accAtStart = a.accumulated; }
  return { basis, last };
}

export async function createAsset(t: Db, companyId: string, user: string, a: AssetInput) {
  if (!isDate(a.acquisitionDate)) throw bad("تاريخ الشراء غير صحيح");
  const name = text(a.name, 160); if (!name) throw bad("اسم الأصل مطلوب");
  const cost = r2(num(a.cost));
  if (cost <= 0) throw bad("التكلفة يجب أن تكون أكبر من صفر");
  const policy = await getPolicy(t, companyId);
  const cat = a.categoryId ? await t.one(`SELECT * FROM asset_categories WHERE id=$1 AND company_id=$2`, [a.categoryId, companyId], "فئة الأصل غير موجودة") : null;
  const method = a.method || cat?.method || "SL";
  const life = Math.max(1, Math.round(num(a.usefulLifeMonths, cat?.lifeMonths || 60)));
  const dbRate = a.dbRate ?? (cat?.dbRate === null || cat?.dbRate === undefined ? null : num(cat.dbRate));
  checkMethod(method, life, dbRate, method === "UOP" ? num(a.totalUnits) : undefined);
  const salvage = method === "NONE" ? 0 : a.salvageValue !== undefined && a.salvageValue !== null && (a.salvageValue as any) !== "" ? r2(num(a.salvageValue)) : cat ? r2((cost * num(cat.salvagePct)) / 100) : 0;
  if (salvage < 0) throw bad("القيمة التخريدية لا تكون سالبة");
  if (salvage >= cost && method !== "NONE") throw bad("القيمة التخريدية يجب أن تكون أقل من التكلفة");
  if (policy.capitalizeMin > 0 && cost < policy.capitalizeMin && !a.noJournal && !a.confirmSmall && !a.isDemo) throw new AppError(409, `التكلفة أقل من حد الرسملة في سياسة المنشأة (${policy.capitalizeMin}) — سجّلها مصروفاً، أو أكّد تسجيلها أصلاً`, "BELOW_CAPITALIZATION", { capitalizeMin: policy.capitalizeMin });
  const convention = a.convention && CONVENTIONS[a.convention] ? a.convention : policy.convention;
  const accumulated = r2(num(a.accumulated));
  if (accumulated < 0) throw bad("مجمع الإهلاك لا يكون سالباً");
  if (accumulated > r2(cost - salvage) + 0.001 && method !== "NONE") throw bad("مجمع الإهلاك الافتتاحي أكبر من القيمة القابلة للإهلاك");
  if (a.openingDate) { if (!isDate(a.openingDate)) throw bad("تاريخ مجمع الإهلاك غير صحيح"); if (a.openingDate < a.acquisitionDate) throw bad("تاريخ مجمع الإهلاك قبل تاريخ الشراء"); }
  if (method === "UOP" && num(a.unitsUsed) > num(a.totalUnits)) throw bad("الوحدات المستخدمة أكثر من إجمالي وحدات الأصل");
  const pick = (given: string | undefined, fromCat: string | null | undefined) => given || fromCat || undefined;
  const aId = pick(a.assetAccountId, cat?.assetAccountId), dId = pick(a.accDepAccountId, cat?.accDepAccountId), eId = pick(a.depExpAccountId, cat?.depExpAccountId);
  const assetAcc = aId ? await t.one(`SELECT id FROM accounts WHERE id=$1 AND company_id=$2 AND subtype='FIXED_ASSET' AND NOT is_group`, [aId, companyId], "حساب الأصل غير صحيح") : await accountByKey(t, companyId, "FIXED_ASSET");
  const accDep = dId ? await t.one(`SELECT id FROM accounts WHERE id=$1 AND company_id=$2 AND subtype='ACC_DEPRECIATION' AND NOT is_group`, [dId, companyId], "حساب مجمع الإهلاك غير صحيح") : await accountByKey(t, companyId, "ACC_DEP");
  const depExp = eId ? await t.one(`SELECT id FROM accounts WHERE id=$1 AND company_id=$2 AND type='EXPENSE' AND NOT is_group`, [eId, companyId], "حساب مصروف الإهلاك غير صحيح") : await accountByKey(t, companyId, "DEPRECIATION");
  if (a.branchId) await t.one(`SELECT id FROM branches WHERE id=$1 AND company_id=$2`, [a.branchId, companyId], "الفرع غير موجود");
  if (a.costCenterId) await t.one(`SELECT id FROM cost_centers WHERE id=$1 AND company_id=$2`, [a.costCenterId, companyId], "مركز التكلفة غير موجود");
  const code = await nextNumber(t, companyId, "FA", a.acquisitionDate, 4);
  let journalId: string | null = null;
  if (!a.noJournal) {
    const vat = r2(num(a.vatAmount));
    const lines: any[] = [{ account: assetAcc.id, debit: cost, description: `شراء أصل ${name}` }];
    if (vat) lines.push({ key: "VAT_IN", debit: vat, description: `ضريبة مدخلات ${code}` });
    if (a.payAccountId) lines.push({ account: a.payAccountId, credit: r2(cost + vat), description: `سداد ${name}` });
    else if (a.partnerId) { await t.one(`SELECT id FROM partners WHERE id=$1 AND company_id=$2`, [a.partnerId, companyId], "المورد غير موجود"); lines.push({ key: "AP", credit: r2(cost + vat), partnerId: a.partnerId, description: `شراء أصل ${name}` }); }
    else throw bad("حدد طريقة السداد (نقدي/بنك) أو المورد");
    const e = await post(t, companyId, { date: a.acquisitionDate, type: "ASSET", sourceType: "ASSET", reference: code, memo: `شراء أصل ثابت ${code} — ${name}`, branchId: a.branchId || null, isDemo: a.isDemo, createdBy: user, lines });
    journalId = e!.id;
  }
  const { basis, last } = firstBasis({ acquisitionDate: a.acquisitionDate, cost, salvage, life, method, dbRate, convention, switchToSl: policy.switchToSl, accumulated, openingDate: a.openingDate || null, totalUnits: num(a.totalUnits), unitsUsed: num(a.unitsUsed) });
  const done = method !== "NONE" && accumulated >= r2(cost - salvage) - 0.001;
  const row = await t.insert("fixed_assets", {
    companyId, code, name, category: cat?.name || text(a.category, 80), categoryId: cat?.id || null, acquisitionDate: a.acquisitionDate, cost, salvageValue: salvage, usefulLifeMonths: life,
    accumulated, assetAccountId: assetAcc.id, accDepAccountId: accDep.id, depExpAccountId: depExp.id, payAccountId: a.payAccountId || null,
    journalId, isDemo: !!a.isDemo, lastDepreciation: last, status: done ? "FULLY_DEPRECIATED" : "ACTIVE",
    method, dbRate: method === "DB" ? dbRate : null, convention, depStart: basis.start, basis: JSON.stringify(basis), openingAccumulated: accumulated, openingDate: a.openingDate || null,
    totalUnits: method === "UOP" ? r3(num(a.totalUnits)) : null, unitsUsed: method === "UOP" ? r3(num(a.unitsUsed)) : 0, unitName: method === "UOP" ? text(a.unitName, 30) : null,
    branchId: a.branchId || null, costCenterId: a.costCenterId || null, location: text(a.location), custodian: text(a.custodian, 120), serialNo: text(a.serialNo, 80), tag: text(a.tag, 60), warrantyEnd: isDate(a.warrantyEnd) ? a.warrantyEnd : null, notes: text(a.notes, 1000),
  });
  if (journalId) await t.exec(`UPDATE journal_entries SET source_id=$2 WHERE id=$1`, [journalId, row.id]);
  return row;
}

/** What may be changed without touching the books: the label, the place, who holds it. */
export async function updateAsset(t: Db, C: string, id: string, b: any) {
  const a = await t.one(`SELECT * FROM fixed_assets WHERE id=$1 AND company_id=$2`, [id, C], "الأصل غير موجود");
  const set: any = {};
  if (b.name !== undefined) { const n = text(b.name, 160); if (!n) throw bad("اسم الأصل مطلوب"); set.name = n; }
  if (b.categoryId !== undefined) { const c = b.categoryId ? await t.one(`SELECT id, name FROM asset_categories WHERE id=$1 AND company_id=$2`, [b.categoryId, C], "فئة الأصل غير موجودة") : null; set.categoryId = c?.id || null; if (c) set.category = c.name; }
  for (const [k, max] of [["location", 200], ["custodian", 120], ["serialNo", 80], ["tag", 60], ["notes", 1000]] as [string, number][]) if (b[k] !== undefined) set[k] = text(b[k], max);
  if (b.warrantyEnd !== undefined) set.warrantyEnd = isDate(b.warrantyEnd) ? b.warrantyEnd : null;
  // 3.70.0: how many units the asset is (10 computers), so a part of it can be disposed of by count
  if (b.quantity !== undefined) { const q = b.quantity === null || b.quantity === "" ? null : r3(num(b.quantity)); if (q !== null && !(q > 0)) throw bad("الكمية يجب أن تكون أكبر من صفر"); set.quantity = q; }
  if (!Object.keys(set).length) return a;
  return t.update("fixed_assets", { id, companyId: C }, set);
}

// ───────────────────────── the monthly run ─────────────────────────
async function postDep(t: Db, C: string, user: string, asset: any, periodEnd: string, amount: number, isDemo: boolean, date = periodEnd) {
  const e = await post(t, C, {
    date, type: "DEPRECIATION", sourceType: "ASSET", sourceId: asset.id, reference: asset.code, branchId: asset.branchId || null,
    memo: `إهلاك ${asset.name} — ${periodEnd.slice(0, 7)}`, isDemo: isDemo || asset.isDemo, createdBy: user,
    lines: [
      { account: asset.depExpAccountId, debit: amount, costCenterId: asset.costCenterId || null, description: `إهلاك ${asset.name}` },
      { account: asset.accDepAccountId, credit: amount, description: `مجمع إهلاك ${asset.name}` },
    ],
  });
  await t.insert("asset_depreciations", { companyId: C, assetId: asset.id, periodEnd, amount, journalId: e!.id, isDemo: isDemo || asset.isDemo });
}

/** Posts depreciation for every active asset up to `throughDate`, month by month, each by its own method. */
export async function runDepreciation(t: Db, companyId: string, user: string, throughDate: string, isDemo = false, onlyId?: string) {
  if (!isDate(throughDate)) throw bad("التاريخ غير صحيح");
  const assets = await t.rows(`SELECT * FROM fixed_assets WHERE company_id=$1 AND status='ACTIVE' ${onlyId ? "AND id=$2" : ""} ORDER BY code FOR UPDATE`, onlyId ? [companyId, onlyId] : [companyId]);
  const results: any[] = [];
  for (const asset of assets) {
    if (asset.method === "NONE") continue;
    const depreciable = r2(D(asset.cost).minus(asset.salvageValue));
    const save = async (periodEnd: string) => {
      const done = asset.accumulated >= depreciable - 0.001;
      await t.exec(`UPDATE fixed_assets SET accumulated=$2, last_depreciation=$3, status=$4, units_used=$5 WHERE id=$1`, [asset.id, asset.accumulated, periodEnd, done ? "FULLY_DEPRECIATED" : "ACTIVE", num(asset.unitsUsed)]);
      asset.lastDepreciation = periodEnd;
    };
    asset.accumulated = num(asset.accumulated);
    const last = () => ds(asset.lastDepreciation);
    if (asset.method === "UOP") {
      // by use: each month whose usage was entered, in order
      const b = basisOf(asset), base = r2(b.carrying - b.salvage), total = num(b.unitsLeft);
      const usage = await t.rows(`SELECT * FROM asset_usage WHERE asset_id=$1 AND period_end > $2 AND period_end <= $3 ORDER BY period_end`, [asset.id, last() || "1900-01-01", throughDate]);
      for (const u of usage) {
        const remaining = r2(depreciable - asset.accumulated); if (remaining <= 0) break;
        asset.unitsUsed = r3(num(asset.unitsUsed) + num(u.units));
        const used = Math.min(total, Math.max(0, num(asset.unitsUsed) - num(b.unitsAtStart)));
        const target = total > 0 ? r2((base * used) / total) : 0;
        const amount = Math.max(0, Math.min(remaining, r2(target - (asset.accumulated - num(b.accAtStart)))));
        const pe = ds(u.periodEnd);
        if (amount > 0) { await postDep(t, companyId, user, asset, pe, amount, isDemo); asset.accumulated = r2(asset.accumulated + amount); results.push({ asset: asset.name, period: pe, amount }); }
        await save(pe);
      }
      continue;
    }
    const sched = schedule(basisOf(asset)), lastEnd = sched.length ? sched[sched.length - 1].periodEnd : null;
    for (const row of sched) {
      if (last() && row.periodEnd <= last()) continue;
      if (row.periodEnd > throughDate) break;
      const remaining = r2(depreciable - asset.accumulated);
      if (remaining <= 0) { await t.exec(`UPDATE fixed_assets SET status='FULLY_DEPRECIATED' WHERE id=$1`, [asset.id]); break; }
      const amount = row.periodEnd === lastEnd ? remaining : Math.min(row.amount, remaining);
      if (amount > 0) { await postDep(t, companyId, user, asset, row.periodEnd, amount, isDemo); asset.accumulated = r2(asset.accumulated + amount); results.push({ asset: asset.name, period: row.periodEnd, amount }); }
      await save(row.periodEnd);
    }
    // an asset whose months are all posted yet a few cents remain (rounding in entries made before 3.68.0): one closing month
    const left = r2(depreciable - asset.accumulated);
    if (left > 0 && lastEnd && last() && last() >= lastEnd) {
      const pe = monthEnd(nextMonthStart(last()));
      if (pe <= throughDate) { await postDep(t, companyId, user, asset, pe, left, isDemo); asset.accumulated = r2(asset.accumulated + left); results.push({ asset: asset.name, period: pe, amount: left }); await save(pe); }
    }
  }
  return results;
}
/**
 * SQL: an asset with a month of depreciation waiting at the month end given as parameter `p`. One wording for every list
 * that says «depreciation is behind» — land and assets depreciated by use are never behind, and neither is an asset
 * whose depreciation (re)starts later than that month.
 */
export const depBehindSql = (p: string, f = "") =>
  `${f}status='ACTIVE' AND COALESCE(${f}method,'SL') NOT IN ('NONE','UOP') AND COALESCE(${f}dep_start, ${f}acquisition_date) <= ${p} AND COALESCE((${f}basis->>'start')::date, ${f}acquisition_date) <= ${p}
   AND (${f}last_depreciation IS NULL OR ${f}last_depreciation < ${p}) AND COALESCE(${f}accumulated,0) < ${f}cost - COALESCE(${f}salvage_value,0) - 0.001`;
/** Establishments that asked for the monthly run to post by itself and have a month waiting. */
export async function companiesWithDueDepreciation(db: Db, loading = "") {
  const end = prevMonthEnd(today());
  const rows = await db.rows(`SELECT DISTINCT c.id FROM companies c JOIN fixed_assets f ON f.company_id=c.id
    WHERE (c.accounting->'depreciation'->>'auto')='true' AND ${depBehindSql("$1", "f.")} ${loading ? `AND NOT ${loading}` : ""}`, [end]);
  return rows.map((r: any) => r.id as string);
}
export const autoDepreciate = (t: Db, C: string) => runDepreciation(t, C, "النظام (الإهلاك الشهري)", prevMonthEnd(today()));

// ───────────────────────── after the purchase ─────────────────────────
async function locked(t: Db, C: string, id: string) {
  const a = await t.one(`SELECT * FROM fixed_assets WHERE id=$1 AND company_id=$2 FOR UPDATE`, [id, C], "الأصل غير موجود");
  if (a.status === "DISPOSED") throw conflict("الأصل مستبعد");
  return a;
}
/** Brings an asset's depreciation up to the month before `date`, so a change dated then applies to what comes after. */
async function catchUp(t: Db, C: string, user: string, a: any, date: string) {
  if (a.lastDepreciation && date < firstOf(ds(a.lastDepreciation))) throw bad(`أُهلك الأصل حتى ${ds(a.lastDepreciation)} — اجعل التاريخ في ذلك الشهر أو بعده`);
  if (date < ds(a.acquisitionDate)) throw bad("التاريخ قبل تاريخ شراء الأصل");
  if (a.status === "ACTIVE" && a.method !== "NONE") await runDepreciation(t, C, user, prevMonthEnd(date), false, a.id);
  return t.one(`SELECT * FROM fixed_assets WHERE id=$1`, [a.id]);
}
/** A new basis from the next month to depreciate: what is left of the cost over what is left of the life. */
async function rebase(t: Db, C: string, a: any, o: { months?: number; salvage?: number; method?: string; dbRate?: number | null; totalUnits?: number; date?: string } = {}) {
  const policy = await getPolicy(t, C), old = basisOf(a);
  const method = o.method || a.method, salvage = o.salvage !== undefined ? o.salvage : num(a.salvageValue);
  const left = monthsLeft(a), months = o.months !== undefined ? o.months : left;
  const carrying = r2(num(a.cost) - num(a.accumulated));
  if (method !== "NONE" && method !== "UOP" && carrying - salvage > 0.001 && !(months >= 1)) throw bad("حدد عدد الأشهر الباقية من عمر الأصل");
  // from the month after the last one posted — but never before the month of the change itself: an asset that finished its life
  // years ago and is overhauled today, or one that was «not depreciated» until now, starts now, not in months long closed
  const natural = a.lastDepreciation ? nextMonthStart(ds(a.lastDepreciation)) : old.start;
  const start = o.date && firstOf(o.date) > natural ? firstOf(o.date) : natural;
  const basis: Basis = { start, ff: a.lastDepreciation || start !== old.start ? 1 : old.ff, carrying, salvage, months: Math.max(1, Math.round(months || 1)), method, dbRate: method === "DB" ? num(o.dbRate ?? a.dbRate) : null, switchToSl: policy.switchToSl };
  const totalUnits = o.totalUnits !== undefined ? o.totalUnits : num(a.totalUnits);
  if (method === "UOP") { basis.unitsAtStart = num(a.unitsUsed); basis.unitsLeft = r3(totalUnits - num(a.unitsUsed)); basis.accAtStart = num(a.accumulated); if (!(basis.unitsLeft > 0) && carrying - salvage > 0.001) throw bad("لم يبقَ من وحدات الأصل شيء — زد إجمالي الوحدات"); }
  const done = method !== "NONE" && carrying - salvage <= 0.001;
  // the life kept on the row is the whole life: what has passed plus what is left
  const passed = Math.max(0, monthsDiff(firstOf(ds(a.depStart || a.acquisitionDate)), start));
  await t.exec(`UPDATE fixed_assets SET basis=$2, method=$3, db_rate=$4, salvage_value=$5, useful_life_months=$6, total_units=$7, status=$8 WHERE id=$1`,
    [a.id, JSON.stringify(basis), method, basis.dbRate, salvage, Math.max(1, passed + basis.months), method === "UOP" ? r3(totalUnits) : a.totalUnits, done ? "FULLY_DEPRECIATED" : "ACTIVE"]);
  return basis;
}
const event = (t: Db, C: string, a: any, user: string, kind: string, date: string, amount: number, data: any, note: any, journalId: string | null = null) =>
  t.insert("asset_events", { companyId: C, assetId: a.id, date, kind, amount: r2(amount), data: JSON.stringify(data || {}), note: text(note, 500), journalId, createdBy: user, isDemo: !!a.isDemo });

/** Money spent on an asset that makes it worth more or last longer: added to its cost and depreciated over what is left. */
export async function addAddition(t: Db, C: string, user: string, id: string, b: any) {
  const date = b.date || today(); if (!isDate(date)) throw bad("التاريخ غير صحيح");
  const amount = r2(num(b.amount)); if (amount <= 0) throw bad("مبلغ الإضافة يجب أن يكون أكبر من صفر");
  const extend = Math.round(num(b.extendMonths)); if (extend < 0) throw bad("أشهر التمديد لا تكون سالبة");
  let a = await catchUp(t, C, user, await locked(t, C, id), date);
  const vat = r2(num(b.vatAmount));
  const lines: any[] = [{ account: a.assetAccountId, debit: amount, description: `إضافة على أصل ${a.name}` }];
  if (vat) lines.push({ key: "VAT_IN", debit: vat, description: `ضريبة مدخلات ${a.code}` });
  if (b.payAccountId) { await t.one(`SELECT id FROM accounts WHERE id=$1 AND company_id=$2 AND is_cash_bank`, [b.payAccountId, C], "اختر حساب دفع صحيح"); lines.push({ account: b.payAccountId, credit: r2(amount + vat), description: `سداد إضافة ${a.name}` }); }
  else if (b.partnerId) { await t.one(`SELECT id FROM partners WHERE id=$1 AND company_id=$2`, [b.partnerId, C], "المورد غير موجود"); lines.push({ key: "AP", credit: r2(amount + vat), partnerId: b.partnerId, description: `إضافة على أصل ${a.name}` }); }
  else throw bad("حدد طريقة السداد (نقدي/بنك) أو المورد");
  const e = await post(t, C, { date, type: "ASSET", sourceType: "ASSET", sourceId: a.id, reference: a.code, branchId: a.branchId || null, memo: `إضافة رأسمالية على ${a.code} — ${a.name}`, isDemo: a.isDemo, createdBy: user, lines });
  const left = monthsLeft(a);
  if (a.method !== "NONE" && a.method !== "UOP" && left + extend < 1) throw bad("الأصل مهلك بالكامل — حدد عدد الأشهر التي تمدّ بها عمره");
  await t.exec(`UPDATE fixed_assets SET cost = cost + $2 WHERE id=$1`, [a.id, amount]);
  a = await t.one(`SELECT * FROM fixed_assets WHERE id=$1`, [a.id]);
  const basis = await rebase(t, C, a, { months: left + extend, date });
  await event(t, C, a, user, "ADDITION", date, amount, { vat, extendMonths: extend, monthsLeft: basis.months, description: text(b.description, 200) }, b.note || b.description, e!.id);
  return t.one(`SELECT * FROM fixed_assets WHERE id=$1`, [a.id]);
}

/** A new estimate of the life, the residual value or the method: no entry, and nothing posted changes — only what comes. */
export async function changeEstimate(t: Db, C: string, user: string, id: string, b: any) {
  const date = b.date || today(); if (!isDate(date)) throw bad("التاريخ غير صحيح");
  const a = await catchUp(t, C, user, await locked(t, C, id), date);
  const method = b.method || a.method;
  const months = b.remainingMonths !== undefined && b.remainingMonths !== "" && b.remainingMonths !== null ? Math.round(num(b.remainingMonths)) : monthsLeft(a);
  const dbRate = b.dbRate !== undefined && b.dbRate !== "" && b.dbRate !== null ? num(b.dbRate) : a.dbRate;
  const totalUnits = b.totalUnits !== undefined && b.totalUnits !== "" && b.totalUnits !== null ? num(b.totalUnits) : num(a.totalUnits);
  checkMethod(method, method === "NONE" || method === "UOP" ? 1 : months, dbRate, method === "UOP" ? totalUnits : undefined);
  const salvage = b.salvageValue !== undefined && b.salvageValue !== "" && b.salvageValue !== null ? r2(num(b.salvageValue)) : num(a.salvageValue);
  if (salvage < 0) throw bad("القيمة التخريدية لا تكون سالبة");
  if (method !== "NONE" && salvage > r2(num(a.cost) - num(a.accumulated)) + 0.001) throw bad("القيمة التخريدية أكبر من القيمة الدفترية الحالية");
  const before = { method: a.method, salvage: num(a.salvageValue), monthsLeft: monthsLeft(a), dbRate: a.dbRate === null ? null : num(a.dbRate), totalUnits: a.totalUnits === null ? null : num(a.totalUnits) };
  const basis = await rebase(t, C, a, { months, salvage, method, dbRate, totalUnits, date });
  await event(t, C, a, user, "ESTIMATE", date, 0, { before, after: { method, salvage, monthsLeft: basis.months, dbRate: basis.dbRate ?? null, totalUnits: method === "UOP" ? totalUnits : null } }, b.note);
  return t.one(`SELECT * FROM fixed_assets WHERE id=$1`, [a.id]);
}

/** A fall in what the asset is worth below its carrying amount: an expense now, and less to depreciate afterwards. */
export async function impairAsset(t: Db, C: string, user: string, id: string, b: any) {
  const date = b.date || today(); if (!isDate(date)) throw bad("التاريخ غير صحيح");
  const amount = r2(num(b.amount)); if (amount <= 0) throw bad("مبلغ الاضمحلال يجب أن يكون أكبر من صفر");
  let a = await catchUp(t, C, user, await locked(t, C, id), date);
  const nbv = r2(num(a.cost) - num(a.accumulated));
  if (amount > nbv + 0.001) throw bad(`الاضمحلال أكبر من القيمة الدفترية (${nbv})`);
  const lossAcc = await ensureNear(t, C, "IMPAIRMENT_LOSS", "DEPRECIATION", "خسائر اضمحلال الأصول", "Impairment Losses", 30);
  const e = await post(t, C, { date, type: "ASSET", sourceType: "ASSET", sourceId: a.id, reference: a.code, branchId: a.branchId || null, memo: `اضمحلال قيمة ${a.code} — ${a.name}`, isDemo: a.isDemo, createdBy: user,
    lines: [{ account: lossAcc, debit: amount, costCenterId: a.costCenterId || null, description: `اضمحلال ${a.name}` }, { account: a.accDepAccountId, credit: amount, description: `مجمع إهلاك واضمحلال ${a.name}` }] });
  const months = monthsLeft(a);
  await t.exec(`UPDATE fixed_assets SET accumulated = accumulated + $2, impairment = impairment + $2 WHERE id=$1`, [a.id, amount]);
  a = await t.one(`SELECT * FROM fixed_assets WHERE id=$1`, [a.id]);
  const left = r2(nbv - amount);
  await rebase(t, C, a, { months: Math.max(1, months), salvage: Math.min(num(a.salvageValue), left), date });
  await event(t, C, a, user, "IMPAIRMENT", date, amount, { nbvBefore: nbv, nbvAfter: left, monthsLeft: Math.max(1, months) }, b.note, e!.id);
  return t.one(`SELECT * FROM fixed_assets WHERE id=$1`, [a.id]);
}

/**
 * 3.70.0 — an impairment reversed (IAS 36.117): the value came back. Never more than was impaired, and never above what the
 * asset would carry had it not been impaired — the depreciation the impairment saved since then (straight line over the
 * months that were left when it was recorded) comes off the impairment that may be written back.
 */
export async function reverseImpairment(t: Db, C: string, user: string, id: string, b: any) {
  const date = b.date || today(); if (!isDate(date)) throw bad("التاريخ غير صحيح");
  const amount = r2(num(b.amount)); if (amount <= 0) throw bad("مبلغ عكس الاضمحلال يجب أن يكون أكبر من صفر");
  let a = await catchUp(t, C, user, await locked(t, C, id), date);
  const imp = num(a.impairment); if (!(imp > 0)) throw bad("لا اضمحلال مسجَّل على هذا الأصل");
  const evs = await t.rows(`SELECT date, kind, amount, data FROM asset_events WHERE asset_id=$1 AND kind IN ('IMPAIRMENT','IMPAIRMENT_REVERSAL') ORDER BY date, created_at`, [a.id]);
  let saved = 0;
  for (const e of evs.filter((x: any) => x.kind === "IMPAIRMENT")) {
    const left = Math.max(1, num(e.data?.monthsLeft) || 1), passed = Math.max(0, monthsDiff(firstOf(ds(e.date)), firstOf(date)));
    saved += num(e.amount) * Math.min(1, passed / left);
  }
  const cap = r2(Math.max(0, imp - saved));
  if (amount > cap + 0.001) throw bad(`أقصى ما يُعكس الآن ${cap} — ${saved > 0 ? `الاضمحلال المسجل ${r2(imp)} ناقص ما وفّره من إهلاك منذ تسجيله (${r2(saved)})` : "مبلغ الاضمحلال المسجل"}`);
  const gainAcc = await ensureNear(t, C, "IMPAIRMENT_REVERSAL", "OTHER_INCOME", "عكس خسائر اضمحلال الأصول", "Impairment Reversals", 30);
  const e = await post(t, C, { date, type: "ASSET", sourceType: "ASSET", sourceId: a.id, reference: a.code, branchId: a.branchId || null, memo: `عكس اضمحلال ${a.code} — ${a.name}`, isDemo: a.isDemo, createdBy: user,
    lines: [{ account: a.accDepAccountId, debit: amount, description: `عكس اضمحلال ${a.name}` }, { account: gainAcc, credit: amount, costCenterId: a.costCenterId || null, description: `عكس اضمحلال ${a.name}` }] });
  const months = monthsLeft(a), nbv = r2(num(a.cost) - num(a.accumulated));
  await t.exec(`UPDATE fixed_assets SET accumulated = accumulated - $2, impairment = impairment - $2 WHERE id=$1`, [a.id, amount]);
  a = await t.one(`SELECT * FROM fixed_assets WHERE id=$1`, [a.id]);
  await rebase(t, C, a, { months: Math.max(1, months), date });
  await event(t, C, a, user, "IMPAIRMENT_REVERSAL", date, amount, { nbvBefore: nbv, nbvAfter: r2(nbv + amount), cap }, b.note, e!.id);
  return t.one(`SELECT * FROM fixed_assets WHERE id=$1`, [a.id]);
}

/**
 * 3.70.0 — part of an asset sold or scrapped (3 of 10 computers, a share of a building): the same share of its cost, its
 * accumulated depreciation and its residual value leaves the register; the rest goes on depreciating over the months left.
 */
export async function partialDispose(t: Db, C: string, user: string, id: string, b: any) {
  const date = b.date || today(); if (!isDate(date)) throw bad("التاريخ غير صحيح");
  let a = await catchUp(t, C, user, await locked(t, C, id), date);
  const qty = num(a.quantity);
  let share = 0;
  if (b.qty !== undefined && b.qty !== null && b.qty !== "") { if (!(qty > 0)) throw bad("لم تُسجَّل كمية للأصل — حدد النسبة المستبعدة"); share = num(b.qty) / qty; }
  else share = num(b.pct) / 100;
  if (!(share > 0) || share >= 1) throw bad(qty > 0 ? `الكمية المستبعدة بين 0 و${qty} (للكل استخدم «استبعاد / بيع»)` : "النسبة المستبعدة بين 0 و100% (للكل استخدم «استبعاد / بيع»)");
  const cost = num(a.cost), acc = num(a.accumulated), imp = num(a.impairment);
  const costOut = r2(cost * share), accOut = r2(acc * share), impOut = r2(imp * share), salvageOut = r2(num(a.salvageValue) * share);
  const nbvOut = r2(costOut - accOut);
  const p = r2(num(b.proceeds)), vat = r2(num(b.vatAmount));
  if (p < 0 || vat < 0) throw bad("المتحصلات لا تكون سالبة");
  if (vat > 0 && !(p > 0)) throw bad("لا ضريبة دون متحصلات بيع");
  const gainLoss = r2(p - nbvOut);
  const label = qty > 0 ? `${r3(qty * share)} من ${qty}` : `${r2(share * 100)}%`;
  const lines: any[] = [];
  if (accOut > 0) lines.push({ account: a.accDepAccountId, debit: accOut, description: `استبعاد جزئي ${a.name} (${label})` });
  lines.push({ account: a.assetAccountId, credit: costOut, description: `استبعاد جزئي ${a.name} (${label})` });
  if (p > 0) {
    if (b.partnerId) { await t.one(`SELECT id FROM partners WHERE id=$1 AND company_id=$2`, [b.partnerId, C], "العميل غير موجود"); lines.push({ key: "AR", debit: r2(p + vat), partnerId: b.partnerId, description: `بيع جزء من ${a.name}` }); }
    else { if (b.accountId) await t.one(`SELECT id FROM accounts WHERE id=$1 AND company_id=$2 AND is_cash_bank`, [b.accountId, C], "اختر صندوقاً أو بنكاً"); lines.push({ ...(b.accountId ? { account: b.accountId } : { key: "CASH" }), debit: r2(p + vat), description: `متحصلات بيع جزء من ${a.name}` }); }
    if (vat > 0) lines.push({ key: "VAT_OUT", credit: vat, description: `ضريبة بيع جزء من أصل ${a.code}` });
  }
  if (gainLoss > 0) lines.push({ key: "OTHER_INCOME", credit: gainLoss, description: `ربح بيع جزء من ${a.name}` });
  if (gainLoss < 0) lines.push({ key: "GENERAL_EXPENSE", debit: -gainLoss, costCenterId: a.costCenterId || null, description: `خسارة استبعاد جزء من ${a.name}` });
  const e = await post(t, C, { date, type: "ASSET", sourceType: "ASSET", sourceId: a.id, reference: a.code, branchId: a.branchId || null, memo: `استبعاد جزئي ${a.code} — ${a.name} (${label})`, createdBy: user, isDemo: a.isDemo, lines });
  const months = monthsLeft(a);
  await t.exec(`UPDATE fixed_assets SET cost = cost - $2, accumulated = accumulated - $3, impairment = impairment - $4, partial_out = partial_out + $5, salvage_value = salvage_value - $6, quantity = CASE WHEN quantity IS NULL THEN NULL ELSE quantity * (1 - $7::numeric) END WHERE id=$1`,
    [a.id, costOut, accOut, impOut, r2(accOut - impOut), salvageOut, share]);
  a = await t.one(`SELECT * FROM fixed_assets WHERE id=$1`, [a.id]);
  if (a.method !== "NONE" && a.status === "ACTIVE") await rebase(t, C, a, { months: Math.max(1, months), salvage: num(a.salvageValue), date });
  await event(t, C, a, user, "PARTIAL_DISPOSAL", date, p, { share: r2(share * 100), label, costOut, accOut, impOut, nbvOut, gainLoss, vat }, b.note, e!.id);
  return { asset: await t.one(`SELECT * FROM fixed_assets WHERE id=$1`, [a.id]), costOut, accOut, nbvOut, gainLoss, proceeds: p };
}

/** A move to another branch, cost centre, place or keeper: the next months' depreciation follows the new centre. */
export async function transferAsset(t: Db, C: string, user: string, id: string, b: any) {
  const date = b.date || today(); if (!isDate(date)) throw bad("التاريخ غير صحيح");
  const a = await locked(t, C, id);
  const set: any = {}, from: any = {}, to: any = {};
  if (b.branchId !== undefined) { if (b.branchId) await t.one(`SELECT id FROM branches WHERE id=$1 AND company_id=$2`, [b.branchId, C], "الفرع غير موجود"); set.branchId = b.branchId || null; }
  if (b.costCenterId !== undefined) { if (b.costCenterId) await t.one(`SELECT id FROM cost_centers WHERE id=$1 AND company_id=$2`, [b.costCenterId, C], "مركز التكلفة غير موجود"); set.costCenterId = b.costCenterId || null; }
  if (b.location !== undefined) set.location = text(b.location);
  if (b.custodian !== undefined) set.custodian = text(b.custodian, 120);
  for (const k of Object.keys(set)) { if ((a[k] || null) === (set[k] || null)) delete set[k]; else { from[k] = a[k] || null; to[k] = set[k]; } }
  if (!Object.keys(set).length) throw bad("لم يتغير شيء");
  await t.update("fixed_assets", { id, companyId: C }, set);
  await event(t, C, a, user, "TRANSFER", date, 0, { from, to }, b.note);
  return t.one(`SELECT * FROM fixed_assets WHERE id=$1`, [id]);
}

/** Units of a month for an asset depreciated by use. */
export async function saveUsage(t: Db, C: string, id: string, b: any) {
  const a = await locked(t, C, id);
  if (a.method !== "UOP") throw bad("هذا الأصل لا يُهلك بالوحدات");
  if (!isDate(b.periodEnd)) throw bad("حدد الشهر");
  const pe = monthEnd(b.periodEnd), units = r3(num(b.units));
  if (units < 0) throw bad("الوحدات لا تكون سالبة");
  if (a.lastDepreciation && pe <= ds(a.lastDepreciation)) throw conflict("احتُسب إهلاك هذا الشهر — لا يُعدَّل استخدامه");
  if (pe < monthEnd(ds(a.acquisitionDate))) throw bad("الشهر قبل شراء الأصل");
  await t.exec(`INSERT INTO asset_usage(company_id, asset_id, period_end, units, note) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (asset_id, period_end) DO UPDATE SET units=EXCLUDED.units, note=EXCLUDED.note`, [C, id, pe, units, text(b.note)]);
  return { periodEnd: pe, units };
}

export async function disposeAsset(t: Db, companyId: string, user: string, id: string, date: string, proceeds: number, proceedsAccountId?: string | null, o: { vatAmount?: number; partnerId?: string | null; note?: string } = {}) {
  let asset = await t.one(`SELECT * FROM fixed_assets WHERE id=$1 AND company_id=$2 FOR UPDATE`, [id, companyId], "الأصل غير موجود");
  if (asset.status === "DISPOSED") throw conflict("الأصل مستبعد مسبقاً");
  if (!isDate(date)) throw bad("تاريخ الاستبعاد غير صحيح");
  // depreciation up to the disposal: the months before it, then the month itself as the policy says
  asset = await catchUp(t, companyId, user, asset, date);
  const policy = await getPolicy(t, companyId), me = monthEnd(date);
  if (asset.status === "ACTIVE" && asset.method !== "NONE" && asset.method !== "UOP" && policy.disposalMonth !== "NONE" && (!asset.lastDepreciation || ds(asset.lastDepreciation) < me)) {
    const row = schedule(basisOf(asset)).find((r) => r.periodEnd === me);
    const remaining = r2(num(asset.cost) - num(asset.salvageValue) - num(asset.accumulated));
    const day = Number(date.slice(8, 10)), dim = Number(me.slice(8, 10)), b0 = basisOf(asset);
    // bought and disposed of inside the same part month: that month's amount already covers only the days from the purchase, so it is shared over those days
    const from = b0.ff < 1 && me === monthEnd(b0.start) ? Number(ds(asset.acquisitionDate).slice(8, 10)) : 1;
    const share = policy.disposalMonth === "FULL" ? 1 : Math.max(0, day - from) / (dim - from + 1);
    const amount = row ? Math.max(0, Math.min(remaining, r2(row.amount * share))) : 0;
    if (amount > 0) {
      await postDep(t, companyId, user, asset, me, amount, false, date);
      await t.exec(`UPDATE fixed_assets SET accumulated = accumulated + $2, last_depreciation=$3 WHERE id=$1`, [asset.id, amount, me]);
      asset = await t.one(`SELECT * FROM fixed_assets WHERE id=$1`, [asset.id]);
    }
  }
  const acc = num(asset.accumulated), cost = num(asset.cost);
  const nbv = r2(cost - acc);
  const p = r2(num(proceeds)), vat = r2(num(o.vatAmount));
  if (p < 0 || vat < 0) throw bad("المتحصلات لا تكون سالبة");
  if (vat > 0 && !(p > 0)) throw bad("لا ضريبة دون متحصلات بيع");
  const gainLoss = r2(D(p).minus(nbv));
  const lines: any[] = [];
  if (acc > 0) lines.push({ account: asset.accDepAccountId, debit: acc, description: `استبعاد ${asset.name}` });
  lines.push({ account: asset.assetAccountId, credit: cost, description: `استبعاد ${asset.name}` });
  if (p > 0) {
    if (o.partnerId) { await t.one(`SELECT id FROM partners WHERE id=$1 AND company_id=$2`, [o.partnerId, companyId], "العميل غير موجود"); lines.push({ key: "AR", debit: r2(p + vat), partnerId: o.partnerId, description: `بيع أصل ${asset.name}` }); }
    else lines.push({ ...(proceedsAccountId ? { account: proceedsAccountId } : { key: "CASH" }), debit: r2(p + vat), description: `متحصلات بيع ${asset.name}` });
    if (vat > 0) lines.push({ key: "VAT_OUT", credit: vat, description: `ضريبة بيع أصل ${asset.code}` });
  }
  if (gainLoss > 0) lines.push({ key: "OTHER_INCOME", credit: gainLoss, description: `ربح بيع ${asset.name}` });
  if (gainLoss < 0) lines.push({ key: "GENERAL_EXPENSE", debit: -gainLoss, costCenterId: asset.costCenterId || null, description: `خسارة استبعاد ${asset.name}` });
  const e = await post(t, companyId, { date, type: "ASSET", sourceType: "ASSET", sourceId: asset.id, reference: asset.code, branchId: asset.branchId || null, memo: `استبعاد أصل ${asset.code} — ${asset.name}`, createdBy: user, isDemo: asset.isDemo, lines });
  await t.exec(`UPDATE fixed_assets SET status='DISPOSED', disposed_at=$2, disposal_proceeds=$3 WHERE id=$1`, [id, date, p]);
  await event(t, companyId, asset, user, "DISPOSAL", date, p, { cost, accumulated: acc, nbv, gainLoss, vat }, o.note, e!.id);
  return { ...e, nbv, gainLoss, proceeds: p, accumulated: acc };
}

// ───────────────────────── reading ─────────────────────────
const shape = (f: any) => {
  const cost = num(f.cost), acc = num(f.accumulated), salvage = num(f.salvageValue);
  return { id: f.id, code: f.code, name: f.name, category: f.category, categoryId: f.categoryId, acquisitionDate: ds(f.acquisitionDate), cost, salvageValue: salvage, usefulLifeMonths: f.usefulLifeMonths, accumulated: acc, impairment: num(f.impairment), nbv: r2(cost - acc), depreciable: r2(cost - salvage), remaining: Math.max(0, r2(cost - salvage - acc)),
    method: f.method, methodAr: METHODS[f.method] || f.method, dbRate: f.dbRate === null || f.dbRate === undefined ? null : num(f.dbRate), convention: f.convention, conventionAr: CONVENTIONS[f.convention], depStart: ds(f.depStart) || null, lastDepreciation: ds(f.lastDepreciation) || null, status: f.status,
    openingAccumulated: num(f.openingAccumulated), openingDate: ds(f.openingDate) || null, totalUnits: f.totalUnits === null || f.totalUnits === undefined ? null : num(f.totalUnits), unitsUsed: num(f.unitsUsed), unitName: f.unitName,
    branchId: f.branchId, costCenterId: f.costCenterId, location: f.location, custodian: f.custodian, serialNo: f.serialNo, tag: f.tag, warrantyEnd: ds(f.warrantyEnd) || null, notes: f.notes, disposedAt: ds(f.disposedAt) || null, disposalProceeds: f.disposalProceeds === null || f.disposalProceeds === undefined ? null : num(f.disposalProceeds),
    assetAccountId: f.assetAccountId, accDepAccountId: f.accDepAccountId, depExpAccountId: f.depExpAccountId, isDemo: f.isDemo,
    quantity: f.quantity === null || f.quantity === undefined ? null : num(f.quantity), partialOut: num(f.partialOut) };
};
/** The months still to come for an asset, from where its depreciation stands. */
function projection(f: any) {
  if (f.status !== "ACTIVE" || f.method === "NONE" || f.method === "UOP") return [];
  const depreciable = r2(num(f.cost) - num(f.salvageValue)); let acc = num(f.accumulated);
  const rows = schedule(basisOf(f)), lastEnd = rows.length ? rows[rows.length - 1].periodEnd : null, out: any[] = [];
  for (const r of rows) {
    if (f.lastDepreciation && r.periodEnd <= ds(f.lastDepreciation)) continue;
    const remaining = r2(depreciable - acc); if (remaining <= 0) break;
    const amount = r.periodEnd === lastEnd ? remaining : Math.min(r.amount, remaining);
    acc = r2(acc + amount); out.push({ periodEnd: r.periodEnd, amount, accumulated: acc, nbv: r2(num(f.cost) - acc), posted: false });
  }
  return out;
}
/** The next month's charge of an asset as its own method gives it (0 when nothing is left, or it is not depreciated by months). */
export const nextCharge = (f: any): number => projection(f)[0]?.amount ?? 0;
export async function assetDetail(t: Db, C: string, id: string) {
  const f = await t.one(`SELECT f.*, b.name branch_name, cc.name cost_center_name, a.code||' '||a.name_ar asset_account, d.code||' '||d.name_ar acc_dep_account, x.code||' '||x.name_ar dep_exp_account
    FROM fixed_assets f LEFT JOIN branches b ON b.id=f.branch_id LEFT JOIN cost_centers cc ON cc.id=f.cost_center_id JOIN accounts a ON a.id=f.asset_account_id JOIN accounts d ON d.id=f.acc_dep_account_id JOIN accounts x ON x.id=f.dep_exp_account_id
    WHERE f.id=$1 AND f.company_id=$2`, [id, C], "الأصل غير موجود");
  const posted = (await t.rows(`SELECT d.period_end, d.amount, d.journal_id, e.number FROM asset_depreciations d LEFT JOIN journal_entries e ON e.id=d.journal_id WHERE d.asset_id=$1 ORDER BY d.period_end`, [id])).map((d: any) => ({ periodEnd: ds(d.periodEnd), amount: num(d.amount), journalId: d.journalId, number: d.number, posted: true }));
  const events = (await t.rows(`SELECT ev.*, e.number FROM asset_events ev LEFT JOIN journal_entries e ON e.id=ev.journal_id WHERE ev.asset_id=$1 ORDER BY ev.date, ev.created_at`, [id])).map((e: any) => ({ id: e.id, date: ds(e.date), kind: e.kind, amount: num(e.amount), data: e.data || {}, note: e.note, journalId: e.journalId, number: e.number, by: e.createdBy }));
  const future = projection(f);
  const years = new Map<string, { year: string; posted: number; planned: number }>();
  for (const r of [...posted, ...future]) { const y = r.periodEnd.slice(0, 4), g = years.get(y) || { year: y, posted: 0, planned: 0 }; if (r.posted) g.posted = r2(g.posted + r.amount); else g.planned = r2(g.planned + r.amount); years.set(y, g); }
  const usage = f.method === "UOP" ? (await t.rows(`SELECT period_end, units, note FROM asset_usage WHERE asset_id=$1 ORDER BY period_end DESC LIMIT 36`, [id])).map((u: any) => ({ periodEnd: ds(u.periodEnd), units: num(u.units), note: u.note, counted: !!f.lastDepreciation && ds(u.periodEnd) <= ds(f.lastDepreciation) })) : [];
  const b = basisOf(f);
  return { ...shape(f), branchName: f.branchName, costCenterName: f.costCenterName, assetAccount: f.assetAccount, accDepAccount: f.accDepAccount, depExpAccount: f.depExpAccount, journalId: f.journalId,
    monthsLeft: monthsLeft(f), endsOn: future.length ? future[future.length - 1].periodEnd : null, nextAmount: future[0]?.amount ?? null,
    basis: { start: b.start, carrying: b.carrying, salvage: b.salvage, months: b.months, method: b.method, dbRate: b.dbRate ?? null, partFirstMonth: b.ff < 1 ? Math.round(b.ff * 1000) / 10 : null },
    depreciations: posted, schedule: future, years: [...years.values()].sort((x, y) => x.year.localeCompare(y.year)), events, usage };
}
export async function listAssets(t: Db, C: string) {
  const rows = await t.rows(`SELECT f.*, a.name_ar AS asset_account, a.code AS asset_account_code FROM fixed_assets f JOIN accounts a ON a.id=f.asset_account_id WHERE f.company_id=$1 ORDER BY f.code`, [C]);
  return rows.map((f: any) => { const next = projection(f)[0]; return { ...f, ...shape(f), assetAccount: f.assetAccount, assetAccountCode: f.assetAccountCode, monthly: next ? next.amount : 0 }; });
}
/** The schedule a new asset would follow — the form shows it before anything is saved, and lets methods be compared. */
export async function previewAsset(t: Db, C: string, b: any) {
  if (!isDate(b.acquisitionDate)) throw bad("تاريخ الشراء غير صحيح");
  const policy = await getPolicy(t, C), cost = r2(num(b.cost)), salvage = r2(num(b.salvageValue)), life = Math.max(1, Math.round(num(b.usefulLifeMonths, 60)));
  if (cost <= 0) throw bad("التكلفة يجب أن تكون أكبر من صفر");
  const one = (method: string) => {
    if (method === "DB" && !(num(b.dbRate) > 0)) return null;
    const { basis } = firstBasis({ acquisitionDate: b.acquisitionDate, cost, salvage, life, method, dbRate: num(b.dbRate), convention: CONVENTIONS[b.convention] ? b.convention : policy.convention, switchToSl: policy.switchToSl, accumulated: r2(num(b.accumulated)), openingDate: isDate(b.openingDate) ? b.openingDate : null });
    let acc = r2(cost - basis.carrying); const rows = schedule(basis).map((r) => { acc = r2(acc + r.amount); return { ...r, accumulated: acc, nbv: r2(cost - acc) }; });
    const years = new Map<string, number>(); for (const r of rows) years.set(r.periodEnd.slice(0, 4), r2((years.get(r.periodEnd.slice(0, 4)) || 0) + r.amount));
    return { method, methodAr: METHODS[method], start: basis.start, months: rows.length, first: rows[0]?.amount || 0, total: r2(rows.reduce((s, r) => s + r.amount, 0)), endsOn: rows.length ? rows[rows.length - 1].periodEnd : null, rows, years: [...years.entries()].map(([year, amount]) => ({ year, amount })) };
  };
  const method = METHODS[b.method] ? b.method : "SL";
  return { policy, chosen: method === "UOP" || method === "NONE" ? null : one(method), compare: ["SL", "DDB", "SYD", "DB"].map(one).filter(Boolean).map((x: any) => ({ method: x.method, methodAr: x.methodAr, years: x.years, endsOn: x.endsOn })) };
}

/** Cost and accumulated depreciation, class by class: what the period opened with, what was added, charged, written off, and what it closes with. */
export async function assetMovement(t: Db, C: string, from: string, to: string) {
  if (!isDate(from) || !isDate(to) || from > to) throw bad("الفترة غير صحيحة");
  const assets = await t.rows(`SELECT f.*, c.name class_name FROM fixed_assets f LEFT JOIN asset_categories c ON c.id=f.category_id WHERE f.company_id=$1 AND f.acquisition_date <= $2`, [C, to]);
  const deps = await t.rows(`SELECT asset_id, period_end, amount FROM asset_depreciations WHERE company_id=$1`, [C]);
  const evs = await t.rows(`SELECT asset_id, date, kind, amount, data FROM asset_events WHERE company_id=$1 AND kind IN ('ADDITION','IMPAIRMENT','IMPAIRMENT_REVERSAL','PARTIAL_DISPOSAL')`, [C]);
  const day0 = (d: string) => { const x = new Date(d + "T00:00:00Z"); x.setUTCDate(x.getUTCDate() - 1); return x.toISOString().slice(0, 10); };
  const before = day0(from), groups = new Map<string, any>();
  const zero = () => ({ assets: 0, costOpen: 0, additions: 0, costOut: 0, costClose: 0, accOpen: 0, broughtIn: 0, charge: 0, impairment: 0, accOut: 0, accClose: 0 });
  for (const f of assets) {
    const acq = ds(f.acquisitionDate), gone = ds(f.disposedAt) || (f.status === "DISPOSED" ? acq : "");
    const myDeps = deps.filter((d: any) => d.assetId === f.id).map((d: any) => ({ date: ds(d.periodEnd), amount: num(d.amount) }));
    const adds = evs.filter((e: any) => e.assetId === f.id && e.kind === "ADDITION").map((e: any) => ({ date: ds(e.date), amount: num(e.amount) }));
    // 3.70.0: an impairment reversed counts as a negative impairment; a part sold takes cost and accumulated depreciation out
    const imps = evs.filter((e: any) => e.assetId === f.id && (e.kind === "IMPAIRMENT" || e.kind === "IMPAIRMENT_REVERSAL")).map((e: any) => ({ date: ds(e.date), amount: e.kind === "IMPAIRMENT" ? num(e.amount) : -num(e.amount) }));
    const parts = evs.filter((e: any) => e.assetId === f.id && e.kind === "PARTIAL_DISPOSAL").map((e: any) => ({ date: ds(e.date), cost: num(e.data?.costOut), acc: num(e.data?.accOut) }));
    const sum = (l: any[], upto?: string, after?: string) => r2(l.filter((x) => (!upto || x.date <= upto) && (!after || x.date > after)).reduce((s, x) => s + x.amount, 0));
    const psum = (k: "cost" | "acc", upto?: string, after?: string) => r2(parts.filter((x) => (!upto || x.date <= upto) && (!after || x.date > after)).reduce((s, x) => s + x[k], 0));
    const cost0 = r2(num(f.cost) - sum(adds) + psum("cost")), acc0 = r2(num(f.accumulated) - sum(myDeps) - sum(imps) + psum("acc")); // what it was recorded with
    const exists = (d: string) => acq <= d && !(gone && gone <= d);
    const costAt = (d: string) => (exists(d) ? r2(cost0 + sum(adds, d) - psum("cost", d)) : 0);
    const accAt = (d: string) => (exists(d) ? r2(acc0 + sum(myDeps, d) + sum(imps, d) - psum("acc", d)) : 0);
    const outNow = !!gone && gone >= from && gone <= to, inNow = acq >= from;
    if (!exists(before) && !inNow) continue; // left before the period began
    const name = f.className || f.category || "غير مصنّف", g = groups.get(name) || { name, ...zero() };
    g.assets += exists(to) ? 1 : 0;
    g.costOpen = r2(g.costOpen + costAt(before)); g.accOpen = r2(g.accOpen + accAt(before));
    g.additions = r2(g.additions + (inNow ? cost0 : 0) + sum(adds.filter((x) => x.date >= from), outNow ? gone : to));
    g.broughtIn = r2(g.broughtIn + (inNow ? acc0 : 0));
    g.charge = r2(g.charge + sum(myDeps.filter((x) => x.date >= from), outNow ? "9999-12-31" : to));
    g.impairment = r2(g.impairment + sum(imps.filter((x) => x.date >= from), to));
    g.costOut = r2(g.costOut + psum("cost", to, day0(from))); g.accOut = r2(g.accOut + psum("acc", to, day0(from)));
    if (outNow) { g.costOut = r2(g.costOut + num(f.cost)); g.accOut = r2(g.accOut + num(f.accumulated)); }
    g.costClose = r2(g.costClose + costAt(to)); g.accClose = r2(g.accClose + accAt(to));
    groups.set(name, g);
  }
  const rows = [...groups.values()].map((g) => ({ ...g, nbvOpen: r2(g.costOpen - g.accOpen), nbvClose: r2(g.costClose - g.accClose) })).sort((a, b) => b.costClose - a.costClose || a.name.localeCompare(b.name));
  const total: any = { name: "الإجمالي", ...zero(), nbvOpen: 0, nbvClose: 0 };
  for (const g of rows) for (const k of Object.keys(total)) if (k !== "name") total[k] = r2(total[k] + g[k]);
  return { from, to, rows, total };
}

/** A check of the register against itself, against the method of each asset, and against the ledger. */
export async function verifyAssets(t: Db, C: string) {
  const assets = await t.rows(`SELECT * FROM fixed_assets WHERE company_id=$1 ORDER BY code`, [C]);
  const sums = new Map((await t.rows(`SELECT asset_id, COALESCE(SUM(amount),0) s FROM asset_depreciations WHERE company_id=$1 GROUP BY 1`, [C])).map((r: any) => [r.assetId, num(r.s)]));
  const live = assets.filter((a: any) => a.status !== "DISPOSED"), end = prevMonthEnd(today());
  const checks: any[] = [];
  const add = (key: string, label: string, bad: any[], level: "bad" | "warn" | "info", okText: string, hint?: string) => checks.push({ key, label, level: bad.length ? level : "ok", count: bad.length, text: bad.length ? hint || "" : okText, sample: bad.slice(0, 8) });
  // 1) what the register says was depreciated = what it started with + the months posted + impairment
  add("sum", "مجمع إهلاك كل أصل = الافتتاحي + الأشهر المرحّلة + الاضمحلال", live.filter((a: any) => Math.abs(num(a.accumulated) - (num(a.openingAccumulated) + (sums.get(a.id) || 0) + num(a.impairment) - num(a.partialOut))) > 0.01).map((a: any) => ({ code: a.code, name: a.name, expected: r2(num(a.openingAccumulated) + (sums.get(a.id) || 0) + num(a.impairment)), actual: num(a.accumulated) })), "bad", "مطابق", "مجمع الإهلاك في السجل لا يساوي مجموع ما رُحّل للأصل");
  // 2) never more than the depreciable amount
  add("cap", "لا أصل أُهلك بأكثر من قيمته القابلة للإهلاك", live.filter((a: any) => a.method !== "NONE" && num(a.accumulated) > r2(num(a.cost) - num(a.salvageValue)) + 0.01).map((a: any) => ({ code: a.code, name: a.name, expected: r2(num(a.cost) - num(a.salvageValue)), actual: num(a.accumulated) })), "bad", "سليم", "مجمع الإهلاك تجاوز التكلفة ناقص القيمة التخريدية");
  // 3) the amount posted so far is what the asset's method gives for the months that passed
  const drift: any[] = [];
  for (const a of live) {
    if (!a.basis || a.method === "NONE" || a.method === "UOP" || !a.lastDepreciation) continue;
    const b = basisOf(a), dep = r2(num(a.cost) - num(a.salvageValue));
    const rows = schedule(b), lastEnd = rows.length ? rows[rows.length - 1].periodEnd : "";
    let exp = r2(num(a.cost) - b.carrying); // accumulated when this basis began
    for (const r of rows) if (r.periodEnd <= ds(a.lastDepreciation)) exp = r2(exp + r.amount);
    if (lastEnd && ds(a.lastDepreciation) >= lastEnd) exp = dep;
    exp = Math.min(exp, dep);
    if (Math.abs(exp - num(a.accumulated)) > 0.01) drift.push({ code: a.code, name: a.name, expected: exp, actual: num(a.accumulated) });
  }
  add("method", "المرحَّل حتى الآن يطابق طريقة إهلاك كل أصل", drift, "bad", "مطابق لكل الأصول", "مجمع الإهلاك يختلف عمّا تعطيه طريقة الأصل للأشهر المنقضية");
  // 4) status
  add("status", "حالة الأصل تطابق أرقامه", live.filter((a: any) => a.method !== "NONE" && ((a.status === "FULLY_DEPRECIATED") !== (num(a.accumulated) >= r2(num(a.cost) - num(a.salvageValue)) - 0.01))).map((a: any) => ({ code: a.code, name: a.name })), "warn", "سليمة", "أصل مهلك بالكامل ما زال «نشطاً» أو العكس — شغّل الإهلاك الشهري");
  // 5) months not yet posted
  const behind = live.filter((a: any) => a.status === "ACTIVE" && a.method !== "NONE" && a.method !== "UOP").map((a: any) => ({ a, n: projection(a).filter((r) => r.periodEnd <= end).length })).filter((x) => x.n > 0);
  add("behind", "الإهلاك مرحَّل حتى نهاية الشهر الماضي", behind.map((x) => ({ code: x.a.code, name: x.a.name, months: x.n })), "warn", "لا أشهر متأخرة", "أشهر لم يُرحَّل إهلاكها — اضغط «تشغيل الإهلاك الشهري»");
  const uop = live.filter((a: any) => a.status === "ACTIVE" && a.method === "UOP" && (!a.lastDepreciation || ds(a.lastDepreciation) < end));
  add("usage", "استخدام أصول «وحدات الإنتاج» مُدخل للشهر الماضي", uop.map((a: any) => ({ code: a.code, name: a.name })), "info", "مُدخل", "أدخل وحدات الشهر في صفحة الأصل ثم شغّل الإهلاك");
  // 6) the register against the ledger, account by account
  const byAcc = async (col: string, sign: number, field: (a: any) => number) => {
    const ids = [...new Set(live.map((a: any) => a[col]))] as string[], out: any[] = [];
    if (!ids.length) return out;
    const bal = new Map((await t.rows(`SELECT l.account_id, COALESCE(SUM(l.debit-l.credit),0) b FROM journal_lines l JOIN journal_entries e ON e.id=l.entry_id WHERE e.company_id=$1 AND e.status='POSTED' AND l.account_id = ANY($2) GROUP BY 1`, [C, ids])).map((r: any) => [r.accountId, num(r.b) * sign]));
    const names = new Map((await t.rows(`SELECT id, code, name_ar FROM accounts WHERE id = ANY($1)`, [ids])).map((r: any) => [r.id, `${r.code} ${r.nameAr}`]));
    for (const idA of ids) { const reg = r2(live.filter((a: any) => a[col] === idA).reduce((s: number, a: any) => s + field(a), 0)), led = r2(bal.get(idA) || 0); if (Math.abs(reg - led) > 0.01) out.push({ code: "", name: names.get(idA), expected: reg, actual: led }); }
    return out;
  };
  add("ledgerCost", "تكلفة الأصول في السجل = رصيد حسابات الأصول في الأستاذ", await byAcc("assetAccountId", 1, (a) => num(a.cost)), "bad", "مطابق", "«المتوقع» هو السجل و«الفعلي» هو الأستاذ — قيد يدوي على حساب الأصل، أو أصل لم يُسجَّل في السجل");
  add("ledgerAcc", "مجمع الإهلاك في السجل = رصيد حسابات المجمع في الأستاذ", await byAcc("accDepAccountId", -1, (a) => num(a.accumulated)), "bad", "مطابق", "«المتوقع» هو السجل و«الفعلي» هو الأستاذ");
  add("class", "كل أصل له فئة", live.filter((a: any) => !a.categoryId).map((a: any) => ({ code: a.code, name: a.name })), "info", "كلها مصنّفة", "أصول بلا فئة: تظهر في تقرير الحركة تحت اسمها الحر أو «غير مصنّف»");
  const tot = live.reduce((s: any, a: any) => ({ cost: r2(s.cost + num(a.cost)), accumulated: r2(s.accumulated + num(a.accumulated)) }), { cost: 0, accumulated: 0 });
  return { ok: !checks.some((c) => c.level === "bad"), assets: live.length, disposed: assets.length - live.length, cost: tot.cost, accumulated: tot.accumulated, nbv: r2(tot.cost - tot.accumulated), checks };
}

/**
 * Reversing an asset's entry from the journal. A month's depreciation may be reversed — the newest one first — and the
 * register goes back with it; the entries that record a purchase, an addition, an impairment or a disposal may not,
 * because the register would then say what the ledger no longer does.
 */
export async function assetGuardOnReverse(t: Db, C: string, entryId: string) {
  const e = await t.maybe(`SELECT id, type, source_type, source_id FROM journal_entries WHERE id=$1 AND company_id=$2`, [entryId, C]);
  if (!e || e.sourceType !== "ASSET") return;
  if (e.type !== "DEPRECIATION") {
    if (e.sourceId && (await t.maybe(`SELECT 1 FROM fixed_assets WHERE id=$1 AND company_id=$2`, [e.sourceId, C]))) throw conflict("قيد شراء أصل أو إضافة عليه أو استبعاده لا يُعكس من دفتر اليومية — سجل الأصول سيخالف الأستاذ. استبعد الأصل من صفحته بدلاً من ذلك");
    return;
  }
  const d = await t.maybe(`SELECT * FROM asset_depreciations WHERE journal_id=$1 AND company_id=$2`, [entryId, C]);
  if (!d) return;
  const a = await t.one(`SELECT * FROM fixed_assets WHERE id=$1 FOR UPDATE`, [d.assetId]);
  if (a.status === "DISPOSED") throw conflict("الأصل مستبعد — لا يُعكس إهلاكه");
  if (ds(a.lastDepreciation) !== ds(d.periodEnd)) throw conflict(`اعكس إهلاك الأشهر الأحدث أولاً (آخر شهر مرحّل ${ds(a.lastDepreciation)})`);
  const b = basisOf(a);
  if (a.basis && ds(d.periodEnd) < monthEnd(b.start)) throw conflict("تغيّر تقدير الأصل أو تكلفته بعد هذا الشهر — لا يُعكس إهلاك ما قبله");
  await t.exec(`DELETE FROM asset_depreciations WHERE id=$1`, [d.id]);
  const prev = await t.maybe(`SELECT MAX(period_end) m FROM asset_depreciations WHERE asset_id=$1`, [a.id]);
  // with nothing posted here before it: back to where the asset was recorded (the month before its basis began, when it came already depreciated)
  const fallback = a.basis && b.start > firstOf(ds(a.depStart || a.acquisitionDate)) ? prevMonthEnd(b.start) : null;
  let units = num(a.unitsUsed);
  if (a.method === "UOP") { const u = await t.maybe(`SELECT units FROM asset_usage WHERE asset_id=$1 AND period_end=$2`, [a.id, ds(d.periodEnd)]); units = r3(units - num(u?.units)); }
  await t.exec(`UPDATE fixed_assets SET accumulated = accumulated - $2, last_depreciation = $3, status='ACTIVE', units_used=$4 WHERE id=$1`, [a.id, num(d.amount), ds(prev?.m) || fallback, Math.max(0, units)]);
}
