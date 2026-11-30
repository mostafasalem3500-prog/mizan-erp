/**
 * 3.68.0 — the maintenance department: a register of what is maintained (equipment, buildings and their systems,
 * devices, vehicles), preventive and periodic plans by time or by meter, and work orders for breakdowns and planned
 * work with their checklist, spare parts, labour and outside services.
 *
 * In the books:
 *   spare parts issued to an order   Dr repairs & maintenance / Cr inventory, at the parts' average cost
 *   an outside service               an ordinary expense on repairs & maintenance (with its VAT and supplier)
 *   an improvement that is capitalised   an addition to the cost of the fixed asset the equipment is linked to
 *   the establishment's own labour   counted in the order's cost for information only — it is already in the payroll
 */
import { Db } from "../db/pool";
import { bad, conflict, num, r2, r3, isDate, today, addDays } from "../lib/core";
import { post, nextNumber } from "../accounting/engine";
import { stockIn, stockOut } from "../accounting/stock";
import { createExpense, cancelExpense } from "./expenses";
import { ensureNear } from "./manufacturing";
import { addAddition } from "./assets";

export const ASSET_KINDS: Record<string, string> = { EQUIPMENT: "معدة / آلة", BUILDING: "مبنى", FACILITY: "أنظمة المبنى (تكييف، كهرباء، سباكة، مصاعد)", DEVICE: "جهاز", VEHICLE: "مركبة" };
export const ORDER_TYPES: Record<string, string> = { CORRECTIVE: "إصلاح عطل", EMERGENCY: "عطل طارئ", PREVENTIVE: "صيانة وقائية", PERIODIC: "صيانة دورية", INSPECTION: "فحص", IMPROVEMENT: "تحسين / تطوير" };
export const PRIORITIES: Record<string, string> = { LOW: "منخفضة", NORMAL: "عادية", HIGH: "عالية", URGENT: "عاجلة" };
export const ORDER_STATUS: Record<string, string> = { REQUESTED: "بلاغ بانتظار الاعتماد", OPEN: "مفتوح", IN_PROGRESS: "تحت التنفيذ", ON_HOLD: "معلّق", DONE: "منجز", CANCELLED: "ملغى" };
export const FAILURE_CODES: Record<string, string> = { MECHANICAL: "ميكانيكي", ELECTRICAL: "كهربائي", WEAR: "اهتراء وتقادم", MISUSE: "سوء استخدام", NO_PM: "إهمال الصيانة الوقائية", POWER: "انقطاع أو تذبذب الكهرباء", SOFTWARE: "برمجي / إعدادات", ACCIDENT: "حادث", OTHER: "أخرى" };
export const PLAN_KINDS: Record<string, string> = { PREVENTIVE: "وقائية", PERIODIC: "دورية", INSPECTION: "فحص", CALIBRATION: "معايرة", LUBRICATION: "تشحيم وتزييت", CLEANING: "تنظيف" };
export const METER_UNITS: Record<string, string> = { HOURS: "ساعة تشغيل", KM: "كم", CYCLES: "دورة" };
const OPEN = ["REQUESTED", "OPEN", "IN_PROGRESS", "ON_HOLD"];
const BREAKDOWN = ["CORRECTIVE", "EMERGENCY"], PLANNED = ["PREVENTIVE", "PERIODIC", "INSPECTION"];
const text = (v: any, max = 200) => { const s = String(v ?? "").trim(); return s ? s.slice(0, max) : null; };
const ds = (d: any) => (d ? String(d instanceof Date ? d.toISOString() : d).slice(0, 10) : "");
/** The day a moment falls on where the establishment is (UTC+3) — not the UTC day, which is still «yesterday» until 3 a.m. */
const dayOf = (d: Date) => new Date(d.getTime() + 3 * 3600000).toISOString().slice(0, 10);
const ts = (v: any) => { if (!v) return null; const d = new Date(v); return isNaN(d.getTime()) ? null : d; };
const uid = () => Math.random().toString(36).slice(2, 10);
const days = (a: string, b: string) => Math.round((new Date(b + "T00:00:00Z").getTime() - new Date(a + "T00:00:00Z").getTime()) / 86400000);

/** The expense account maintenance is charged to: the chart's «repairs & maintenance», or one created beside the general expenses. */
export async function maintAccount(t: Db, C: string) {
  const k = await t.maybe(`SELECT id FROM accounts WHERE company_id=$1 AND system_key='MAINT_EXPENSE'`, [C]);
  if (k) return k.id as string;
  const named = await t.maybe(`SELECT id FROM accounts WHERE company_id=$1 AND type='EXPENSE' AND NOT is_group AND system_key IS NULL AND name_ar LIKE '%صيانة%' ORDER BY code LIMIT 1`, [C]);
  if (named) { await t.exec(`UPDATE accounts SET system_key='MAINT_EXPENSE' WHERE id=$1`, [named.id]); return named.id as string; }
  return ensureNear(t, C, "MAINT_EXPENSE", "GENERAL_EXPENSE", "الصيانة والإصلاح", "Repairs & Maintenance", 40);
}

// ───────────────────────── the register ─────────────────────────
const shapeAsset = (a: any) => ({ id: a.id, code: a.code, name: a.name, kind: a.kind, kindAr: ASSET_KINDS[a.kind] || a.kind, category: a.category, parentId: a.parentId, parentName: a.parentName || null, location: a.location, branchId: a.branchId, branchName: a.branchName || null, costCenterId: a.costCenterId, costCenterName: a.costCenterName || null,
  manufacturer: a.manufacturer, model: a.model, serialNo: a.serialNo, purchaseDate: ds(a.purchaseDate) || null, warrantyEnd: ds(a.warrantyEnd) || null, underWarranty: !!a.warrantyEnd && ds(a.warrantyEnd) >= today(), criticality: a.criticality, status: a.status, meterUnit: a.meterUnit, meterUnitAr: a.meterUnit ? METER_UNITS[a.meterUnit] : null, meter: num(a.meter),
  fixedAssetId: a.fixedAssetId, fixedAssetCode: a.fixedAssetCode || null, workCenterId: a.workCenterId, workCenterName: a.workCenterName || null, vehicleId: a.vehicleId, notes: a.notes, isDemo: a.isDemo });
const ASSET_SQL = `SELECT a.*, pa.name parent_name, b.name branch_name, cc.name cost_center_name, f.code fixed_asset_code, w.name work_center_name
  FROM maint_assets a LEFT JOIN maint_assets pa ON pa.id=a.parent_id LEFT JOIN branches b ON b.id=a.branch_id LEFT JOIN cost_centers cc ON cc.id=a.cost_center_id LEFT JOIN fixed_assets f ON f.id=a.fixed_asset_id LEFT JOIN mfg_work_centers w ON w.id=a.work_center_id`;

export async function listAssets(t: Db, C: string, o: { kind?: string } = {}) {
  const rows = await t.rows(`${ASSET_SQL} WHERE a.company_id=$1 ${o.kind ? "AND a.kind=$2" : ""} ORDER BY (a.status='RETIRED'), a.code`, o.kind ? [C, o.kind] : [C]);
  const yearAgo = addDays(today(), -365);
  const ord = await t.rows(`SELECT asset_id, COUNT(*) FILTER (WHERE status = ANY($2))::int open, COUNT(*) FILTER (WHERE type = ANY($3) AND reported_at::date >= $4)::int failures,
      COALESCE(SUM(parts_cost + labor_cost + external_cost) FILTER (WHERE reported_at::date >= $4),0) cost, MAX(finished_at) last_done
    FROM maint_orders WHERE company_id=$1 AND status <> 'CANCELLED' GROUP BY 1`, [C, OPEN, BREAKDOWN, yearAgo]);
  const plans = await t.rows(`SELECT p.asset_id, COUNT(*)::int n, MIN(p.next_due_date) next_date FROM maint_plans p WHERE p.company_id=$1 AND p.is_active GROUP BY 1`, [C]);
  return rows.map((a: any) => { const o2 = ord.find((x: any) => x.assetId === a.id), p = plans.find((x: any) => x.assetId === a.id);
    return { ...shapeAsset(a), openOrders: o2?.open || 0, failures12m: o2?.failures || 0, cost12m: r2(num(o2?.cost)), lastDone: ds(o2?.lastDone) || null, plans: p?.n || 0, nextDue: ds(p?.nextDate) || null, overdue: !!p?.nextDate && ds(p.nextDate) < today() }; });
}
async function refs(t: Db, C: string, b: any) {
  if (b.parentId) await t.one(`SELECT id FROM maint_assets WHERE id=$1 AND company_id=$2`, [b.parentId, C], "الأصل الأب غير موجود");
  if (b.branchId) await t.one(`SELECT id FROM branches WHERE id=$1 AND company_id=$2`, [b.branchId, C], "الفرع غير موجود");
  if (b.costCenterId) await t.one(`SELECT id FROM cost_centers WHERE id=$1 AND company_id=$2`, [b.costCenterId, C], "مركز التكلفة غير موجود");
  if (b.fixedAssetId) await t.one(`SELECT id FROM fixed_assets WHERE id=$1 AND company_id=$2`, [b.fixedAssetId, C], "الأصل الثابت غير موجود");
  if (b.workCenterId) await t.one(`SELECT id FROM mfg_work_centers WHERE id=$1 AND company_id=$2`, [b.workCenterId, C], "مركز العمل غير موجود");
}
export async function saveAsset(t: Db, C: string, b: any, id?: string, o: { isDemo?: boolean; vehicleId?: string } = {}) {
  const name = text(b.name, 160); if (!name) throw bad("اسم المعدة أو المبنى مطلوب");
  const kind = b.kind || "EQUIPMENT"; if (!ASSET_KINDS[kind]) throw bad("نوع غير معروف");
  if (b.meterUnit && !METER_UNITS[b.meterUnit]) throw bad("وحدة العدّاد غير معروفة");
  if (b.criticality && !["A", "B", "C"].includes(b.criticality)) throw bad("درجة الأهمية A أو B أو C");
  if (b.status && !["ACTIVE", "DOWN", "RETIRED"].includes(b.status)) throw bad("حالة غير معروفة");
  await refs(t, C, b);
  if (id && b.parentId === id) throw bad("لا يكون الأصل أباً لنفسه");
  const row: any = { name, kind, category: text(b.category, 80), parentId: b.parentId || null, location: text(b.location), branchId: b.branchId || null, costCenterId: b.costCenterId || null, manufacturer: text(b.manufacturer, 80), model: text(b.model, 80), serialNo: text(b.serialNo, 80),
    purchaseDate: isDate(b.purchaseDate) ? b.purchaseDate : null, warrantyEnd: isDate(b.warrantyEnd) ? b.warrantyEnd : null, criticality: b.criticality || "B", meterUnit: b.meterUnit || null, fixedAssetId: b.fixedAssetId || null, workCenterId: b.workCenterId || null, notes: text(b.notes, 1000) };
  if (id) {
    const cur = await t.one(`SELECT * FROM maint_assets WHERE id=$1 AND company_id=$2`, [id, C], "غير موجود");
    if (b.status) row.status = b.status;
    if (b.code !== undefined && text(b.code, 40) && text(b.code, 40) !== cur.code) { if (await t.maybe(`SELECT 1 FROM maint_assets WHERE company_id=$1 AND code=$2 AND id<>$3`, [C, text(b.code, 40), id])) throw conflict("الرمز مستخدم"); row.code = text(b.code, 40); }
    return shapeAsset(await t.update("maint_assets", { id, companyId: C }, row));
  }
  let code = text(b.code, 40);
  if (code) { if (await t.maybe(`SELECT 1 FROM maint_assets WHERE company_id=$1 AND code=$2`, [C, code])) throw conflict("الرمز مستخدم"); }
  else code = (await nextNumber(t, C, "EQ", "0000-01-01", 4)).replace("-0000-", "-");
  const meter = Math.max(0, num(b.meter));
  const a = await t.insert("maint_assets", { companyId: C, code, ...row, meter, vehicleId: o.vehicleId || null, isDemo: !!o.isDemo });
  if (meter > 0) await t.insert("maint_meter_logs", { companyId: C, assetId: a.id, date: today(), reading: meter, source: "رصيد أول" });
  return shapeAsset(a);
}
export async function deleteAsset(t: Db, C: string, id: string) {
  const a = await t.one(`SELECT * FROM maint_assets WHERE id=$1 AND company_id=$2`, [id, C], "غير موجود");
  if (a.vehicleId) throw conflict("هذه مركبة من الأسطول — تُدار من شاشة السيارات");
  const n = await t.one(`SELECT COUNT(*)::int n FROM maint_orders WHERE asset_id=$1`, [id]);
  if (n.n) throw conflict(`عليه ${n.n} أمر عمل — اجعل حالته «خارج الخدمة» بدل حذفه`);
  await t.exec(`DELETE FROM maint_assets WHERE id=$1`, [id]);
  return { ok: true };
}
/** A meter reading (hours run, kilometres): never below the last one. */
export async function logMeter(t: Db, C: string, id: string, b: any, source = "قراءة يدوية") {
  const a = await t.one(`SELECT * FROM maint_assets WHERE id=$1 AND company_id=$2 FOR UPDATE`, [id, C], "غير موجود");
  const reading = Math.round(num(b.reading) * 10) / 10, date = isDate(b.date) ? b.date : today();
  if (!(reading >= 0)) throw bad("القراءة غير صحيحة");
  if (reading < num(a.meter) && !b.allowLower) throw bad(`القراءة أقل من آخر قراءة مسجلة (${num(a.meter)})`);
  if (reading === num(a.meter)) return { meter: reading };
  await t.insert("maint_meter_logs", { companyId: C, assetId: id, date, reading, source });
  if (reading > num(a.meter)) await t.exec(`UPDATE maint_assets SET meter=$2 WHERE id=$1`, [id, reading]);
  return { meter: Math.max(reading, num(a.meter)) };
}

// ───────────────────────── plans ─────────────────────────
function planState(p: any, meter: number) {
  const td = today();
  if (p.basis === "METER") {
    const left = p.nextDueMeter === null ? null : r2(num(p.nextDueMeter) - meter);
    return { state: left === null ? "NONE" : left < 0 ? "OVERDUE" : left <= num(p.leadMeter) ? "DUE" : "OK", leftMeter: left, leftDays: null as number | null };
  }
  const left = p.nextDueDate ? days(td, ds(p.nextDueDate)) : null;
  return { state: left === null ? "NONE" : left < 0 ? "OVERDUE" : left <= num(p.leadDays) ? "DUE" : "OK", leftDays: left, leftMeter: null as number | null };
}
const shapePlan = (p: any) => ({ id: p.id, assetId: p.assetId, assetName: p.assetName, assetCode: p.assetCode, meterUnit: p.meterUnit || null, meter: num(p.meter), title: p.title, kind: p.kind, kindAr: PLAN_KINDS[p.kind] || p.kind, basis: p.basis, everyDays: p.everyDays, everyMeter: p.everyMeter === null ? null : num(p.everyMeter), leadDays: p.leadDays, leadMeter: num(p.leadMeter),
  lastDoneDate: ds(p.lastDoneDate) || null, lastDoneMeter: p.lastDoneMeter === null ? null : num(p.lastDoneMeter), nextDueDate: ds(p.nextDueDate) || null, nextDueMeter: p.nextDueMeter === null ? null : num(p.nextDueMeter), checklist: p.checklist || [], estMinutes: p.estMinutes, estCost: p.estCost === null ? null : num(p.estCost), assignedTo: p.assignedTo, isActive: p.isActive, isDemo: p.isDemo,
  openOrderId: p.openOrderId || null, openOrderNumber: p.openOrderNumber || null, ...planState(p, num(p.meter)) });
const PLAN_SQL = `SELECT p.*, a.name asset_name, a.code asset_code, a.meter, a.meter_unit,
  (SELECT o.id FROM maint_orders o WHERE o.plan_id=p.id AND o.status = ANY('{REQUESTED,OPEN,IN_PROGRESS,ON_HOLD}') ORDER BY o.created_at DESC LIMIT 1) open_order_id,
  (SELECT o.number FROM maint_orders o WHERE o.plan_id=p.id AND o.status = ANY('{REQUESTED,OPEN,IN_PROGRESS,ON_HOLD}') ORDER BY o.created_at DESC LIMIT 1) open_order_number
  FROM maint_plans p JOIN maint_assets a ON a.id=p.asset_id`;
export async function listPlans(t: Db, C: string, o: { assetId?: string } = {}) {
  const rows = await t.rows(`${PLAN_SQL} WHERE p.company_id=$1 ${o.assetId ? "AND p.asset_id=$2" : ""} ORDER BY p.is_active DESC, p.next_due_date NULLS LAST, a.code`, o.assetId ? [C, o.assetId] : [C]);
  return rows.map(shapePlan);
}
const cleanList = (l: any) => (Array.isArray(l) ? l : String(l || "").split("\n")).map((x: any) => text(typeof x === "string" ? x : x?.text, 200)).filter(Boolean).slice(0, 40).map((x: any) => ({ text: x }));
export async function savePlan(t: Db, C: string, b: any, id?: string, o: { isDemo?: boolean } = {}) {
  const asset = await t.one(`SELECT * FROM maint_assets WHERE id=$1 AND company_id=$2`, [b.assetId, C], "اختر المعدة أو المبنى");
  const title = text(b.title, 160); if (!title) throw bad("عنوان الخطة مطلوب");
  const kind = b.kind || "PREVENTIVE"; if (!PLAN_KINDS[kind]) throw bad("نوع الخطة غير معروف");
  const basis = b.basis === "METER" ? "METER" : "TIME";
  const everyDays = basis === "TIME" ? Math.round(num(b.everyDays)) : null, everyMeter = basis === "METER" ? num(b.everyMeter) : null;
  if (basis === "TIME" && !(everyDays! >= 1 && everyDays! <= 3660)) throw bad("حدد التكرار بالأيام (من 1 إلى 3660)");
  if (basis === "METER") { if (!asset.meterUnit) throw bad("هذه المعدة بلا عدّاد — حدد وحدة العدّاد في بطاقتها أولاً"); if (!(everyMeter! > 0)) throw bad("حدد التكرار بقراءة العدّاد"); }
  const lastDate = isDate(b.lastDoneDate) ? b.lastDoneDate : null, lastMeter = b.lastDoneMeter !== undefined && b.lastDoneMeter !== null && b.lastDoneMeter !== "" ? num(b.lastDoneMeter) : null;
  if (lastDate && lastDate > today()) throw bad("تاريخ آخر تنفيذ في المستقبل");
  const row: any = { assetId: asset.id, title, kind, basis, everyDays, everyMeter, leadDays: Math.max(0, Math.round(num(b.leadDays, 7))), leadMeter: Math.max(0, num(b.leadMeter)), lastDoneDate: lastDate, lastDoneMeter: lastMeter,
    nextDueDate: basis === "TIME" ? (isDate(b.nextDueDate) ? b.nextDueDate : addDays(lastDate || today(), everyDays!)) : null,
    nextDueMeter: basis === "METER" ? r2((lastMeter ?? num(asset.meter)) + everyMeter!) : null,
    checklist: JSON.stringify(cleanList(b.checklist)), estMinutes: b.estMinutes ? Math.round(num(b.estMinutes)) : null, estCost: b.estCost !== undefined && b.estCost !== "" && b.estCost !== null ? r2(num(b.estCost)) : null, assignedTo: text(b.assignedTo, 120), isActive: b.isActive !== false };
  if (id) { await t.one(`SELECT id FROM maint_plans WHERE id=$1 AND company_id=$2`, [id, C], "الخطة غير موجودة"); await t.update("maint_plans", { id, companyId: C }, row); }
  else id = (await t.insert("maint_plans", { companyId: C, ...row, isDemo: !!o.isDemo })).id;
  return shapePlan(await t.one(`${PLAN_SQL} WHERE p.id=$1`, [id]));
}
export async function deletePlan(t: Db, C: string, id: string) {
  await t.one(`SELECT id FROM maint_plans WHERE id=$1 AND company_id=$2`, [id, C], "الخطة غير موجودة");
  await t.exec(`DELETE FROM maint_plans WHERE id=$1`, [id]);
  return { ok: true };
}
/** Raises the work order of every plan that has come due (within its lead time) and has none open. */
export async function generateDue(t: Db, C: string, user: string, o: { isDemo?: boolean } = {}) {
  const plans = (await t.rows(`${PLAN_SQL} WHERE p.company_id=$1 AND p.is_active AND a.status <> 'RETIRED'`, [C])).map(shapePlan);
  const made: any[] = [];
  for (const p of plans) {
    if (p.openOrderId || (p.state !== "DUE" && p.state !== "OVERDUE")) continue;
    const order = await createOrder(t, C, user, { assetId: p.assetId, planId: p.id, type: p.kind === "PERIODIC" ? "PERIODIC" : p.kind === "INSPECTION" ? "INSPECTION" : "PREVENTIVE", priority: p.state === "OVERDUE" ? "HIGH" : "NORMAL", title: p.title, description: `من خطة الصيانة: ${p.title}`,
      dueDate: p.nextDueDate || today(), assignedTo: p.assignedTo, checklist: p.checklist }, { isDemo: o.isDemo });
    made.push({ id: order.id, number: order.number, title: p.title, asset: p.assetName });
  }
  return { created: made.length, orders: made };
}
export async function companiesWithDueMaintenance(db: Db, loading = "") {
  const rows = await db.rows(`SELECT DISTINCT p.company_id id FROM maint_plans p JOIN maint_assets a ON a.id=p.asset_id JOIN companies c ON c.id=p.company_id
    WHERE p.is_active AND a.status <> 'RETIRED' AND ((p.basis='TIME' AND p.next_due_date - p.lead_days <= CURRENT_DATE) OR (p.basis='METER' AND a.meter >= p.next_due_meter - p.lead_meter))
      AND NOT EXISTS (SELECT 1 FROM maint_orders o WHERE o.plan_id=p.id AND o.status = ANY('{REQUESTED,OPEN,IN_PROGRESS,ON_HOLD}')) ${loading ? `AND NOT ${loading}` : ""}`);
  return rows.map((r: any) => r.id as string);
}

// ───────────────────────── work orders ─────────────────────────
const shapeOrder = (o: any) => {
  const parts = num(o.partsCost), labor = num(o.laborCost), ext = num(o.externalCost);
  const capitalised = r2((o.external || []).filter((x: any) => x.capitalized).reduce((s: number, x: any) => s + num(x.amount), 0));
  return { id: o.id, number: o.number, assetId: o.assetId, assetName: o.assetName, assetCode: o.assetCode, assetKind: o.assetKind, assetStatus: o.assetStatus, meterUnit: o.meterUnit || null, planId: o.planId, planTitle: o.planTitle || null,
    type: o.type, typeAr: ORDER_TYPES[o.type] || o.type, priority: o.priority, priorityAr: PRIORITIES[o.priority] || o.priority, status: o.status, statusAr: ORDER_STATUS[o.status] || o.status, title: o.title, description: o.description, reportedBy: o.reportedBy, reportedAt: o.reportedAt, dueDate: ds(o.dueDate) || null,
    late: OPEN.includes(o.status) && !!o.dueDate && ds(o.dueDate) < today(), stopped: !!o.stopped, failureAt: o.failureAt, startedAt: o.startedAt, finishedAt: o.finishedAt, downtimeMinutes: num(o.downtimeMinutes), failureCode: o.failureCode, failureCodeAr: o.failureCode ? FAILURE_CODES[o.failureCode] : null, rootCause: o.rootCause, resolution: o.resolution, assignedTo: o.assignedTo,
    checklist: o.checklist || [], parts: o.parts || [], labor: o.labor || [], external: o.external || [], partsCost: parts, laborCost: labor, externalCost: ext, capitalised, totalCost: r2(parts + labor + ext), meterAt: o.meterAt === null ? null : num(o.meterAt), costCenterId: o.costCenterId, isDemo: o.isDemo };
};
const ORDER_SQL = `SELECT o.*, a.name asset_name, a.code asset_code, a.kind asset_kind, a.status asset_status, a.meter_unit, p.title plan_title FROM maint_orders o JOIN maint_assets a ON a.id=o.asset_id LEFT JOIN maint_plans p ON p.id=o.plan_id`;
export async function listOrders(t: Db, C: string, o: { status?: string; assetId?: string; type?: string; from?: string; to?: string } = {}) {
  const args: any[] = [C]; let w = "";
  if (o.status === "OPEN_ALL") { args.push(OPEN); w += ` AND o.status = ANY($${args.length})`; } else if (o.status && ORDER_STATUS[o.status]) { args.push(o.status); w += ` AND o.status=$${args.length}`; }
  if (o.assetId) { args.push(o.assetId); w += ` AND o.asset_id=$${args.length}`; }
  if (o.type === "BREAKDOWN") { args.push(BREAKDOWN); w += ` AND o.type = ANY($${args.length})`; } else if (o.type === "PLANNED") { args.push(PLANNED); w += ` AND o.type = ANY($${args.length})`; } else if (o.type && ORDER_TYPES[o.type]) { args.push(o.type); w += ` AND o.type=$${args.length}`; }
  if (isDate(o.from)) { args.push(o.from); w += ` AND o.reported_at::date >= $${args.length}`; }
  if (isDate(o.to)) { args.push(o.to); w += ` AND o.reported_at::date <= $${args.length}`; }
  const rows = await t.rows(`${ORDER_SQL} WHERE o.company_id=$1${w} ORDER BY (o.status = ANY('{DONE,CANCELLED}')), CASE o.priority WHEN 'URGENT' THEN 0 WHEN 'HIGH' THEN 1 WHEN 'NORMAL' THEN 2 ELSE 3 END, o.reported_at DESC LIMIT 800`, args);
  return rows.map(shapeOrder);
}
export const getOrder = async (t: Db, C: string, id: string) => shapeOrder(await t.one(`${ORDER_SQL} WHERE o.id=$1 AND o.company_id=$2`, [id, C], "أمر العمل غير موجود"));
const lockOrder = (t: Db, C: string, id: string) => t.one(`SELECT * FROM maint_orders WHERE id=$1 AND company_id=$2 FOR UPDATE`, [id, C], "أمر العمل غير موجود");

export async function createOrder(t: Db, C: string, user: string, b: any, o: { isDemo?: boolean; request?: boolean } = {}) {
  const asset = await t.one(`SELECT * FROM maint_assets WHERE id=$1 AND company_id=$2`, [b.assetId, C], "اختر المعدة أو المبنى");
  if (asset.status === "RETIRED") throw conflict("هذا الأصل خارج الخدمة نهائياً");
  const title = text(b.title, 200); if (!title) throw bad("صف العطل أو العمل المطلوب في العنوان");
  const type = b.type || "CORRECTIVE"; if (!ORDER_TYPES[type]) throw bad("نوع الأمر غير معروف");
  const priority = b.priority || (type === "EMERGENCY" ? "URGENT" : "NORMAL"); if (!PRIORITIES[priority]) throw bad("الأولوية غير معروفة");
  if (b.planId) await t.one(`SELECT id FROM maint_plans WHERE id=$1 AND company_id=$2 AND asset_id=$3`, [b.planId, C, asset.id], "الخطة لا تخص هذا الأصل");
  const stopped = !!b.stopped && BREAKDOWN.includes(type);
  const failureAt = stopped ? ts(b.failureAt) || new Date() : null;
  if (failureAt && failureAt.getTime() > Date.now() + 60000) throw bad("وقت العطل في المستقبل");
  const number = await nextNumber(t, C, "WO", ds(b.date) || today(), 4);
  const row = await t.insert("maint_orders", { companyId: C, number, assetId: asset.id, planId: b.planId || null, type, priority, status: o.request ? "REQUESTED" : "OPEN", title, description: text(b.description, 2000), reportedBy: text(b.reportedBy, 120) || user, reportedAt: ts(b.reportedAt) || new Date(),
    dueDate: isDate(b.dueDate) ? b.dueDate : null, stopped, failureAt, assignedTo: text(b.assignedTo, 120), checklist: JSON.stringify(cleanList(b.checklist).map((x: any) => ({ ...x, done: false }))), costCenterId: asset.costCenterId || null, createdBy: user, isDemo: !!o.isDemo });
  if (stopped) await syncAsset(t, asset.id);
  return getOrder(t, C, row.id);
}
export async function updateOrder(t: Db, C: string, id: string, b: any) {
  const o = await lockOrder(t, C, id);
  if (!OPEN.includes(o.status)) throw conflict("الأمر مُنجز أو ملغى — لا يُعدَّل");
  const set: any = {};
  if (b.title !== undefined) { const v = text(b.title, 200); if (!v) throw bad("العنوان مطلوب"); set.title = v; }
  if (b.description !== undefined) set.description = text(b.description, 2000);
  if (b.priority !== undefined) { if (!PRIORITIES[b.priority]) throw bad("الأولوية غير معروفة"); set.priority = b.priority; }
  if (b.assignedTo !== undefined) set.assignedTo = text(b.assignedTo, 120);
  if (b.dueDate !== undefined) set.dueDate = isDate(b.dueDate) ? b.dueDate : null;
  if (b.failureCode !== undefined) { if (b.failureCode && !FAILURE_CODES[b.failureCode]) throw bad("سبب العطل غير معروف"); set.failureCode = b.failureCode || null; }
  if (Array.isArray(b.checklist)) set.checklist = JSON.stringify(b.checklist.slice(0, 40).map((x: any) => ({ text: text(x.text, 200), done: !!x.done, note: text(x.note, 200) })).filter((x: any) => x.text));
  if (Object.keys(set).length) await t.update("maint_orders", { id, companyId: C }, set);
  return getOrder(t, C, id);
}
/** Keeps the asset's «down» flag true to its open orders. */
async function syncAsset(t: Db, assetId: string) {
  const down = await t.maybe(`SELECT 1 FROM maint_orders WHERE asset_id=$1 AND stopped AND status = ANY($2) LIMIT 1`, [assetId, OPEN]);
  await t.exec(`UPDATE maint_assets SET status=$2 WHERE id=$1 AND status <> 'RETIRED'`, [assetId, down ? "DOWN" : "ACTIVE"]);
  // a vehicle of the fleet: «in maintenance» while an order holds it, back in service when the last one closes
  await t.exec(`UPDATE fleet_vehicles SET status=$2 WHERE maint_asset_id=$1 AND status=$3`, [assetId, down ? "IN_MAINTENANCE" : "ACTIVE", down ? "ACTIVE" : "IN_MAINTENANCE"]);
}
export async function orderAction(t: Db, C: string, user: string, id: string, action: string, b: any = {}) {
  const o = await lockOrder(t, C, id);
  const to = async (status: string, more: any = {}) => { await t.update("maint_orders", { id, companyId: C }, { status, ...more }); await syncAsset(t, o.assetId); return getOrder(t, C, id); };
  if (action === "approve") { if (o.status !== "REQUESTED") throw conflict("ليس بلاغاً بانتظار الاعتماد"); return to("OPEN"); }
  if (action === "start") { if (!["OPEN", "ON_HOLD"].includes(o.status)) throw conflict("الأمر ليس مفتوحاً"); return to("IN_PROGRESS", { startedAt: o.startedAt || ts(b.at) || new Date(), assignedTo: text(b.assignedTo, 120) || o.assignedTo }); }
  if (action === "hold") { if (o.status !== "IN_PROGRESS" && o.status !== "OPEN") throw conflict("الأمر ليس تحت التنفيذ"); return to("ON_HOLD", { resolution: text(b.reason, 500) ? `معلّق: ${text(b.reason, 500)}` : o.resolution }); }
  if (action === "cancel") {
    if (!OPEN.includes(o.status)) throw conflict("الأمر مُنجز أو ملغى");
    if ((o.parts || []).some((x: any) => num(x.qty) > 0)) throw conflict("صُرفت قطع لهذا الأمر — أرجعها للمخزن أولاً");
    if ((o.external || []).length) throw conflict("على الأمر خدمات خارجية مسجلة — ألغِها أولاً");
    return to("CANCELLED", { resolution: text(b.reason, 500) || o.resolution });
  }
  if (action === "reopen") {
    if (o.status !== "DONE") throw conflict("الأمر ليس منجزاً");
    // the stoppage it gave the work centre goes with it: closing the order again records it afresh, once
    await t.exec(`DELETE FROM mfg_downtime WHERE company_id=$1 AND notes=$2`, [C, `أمر الصيانة ${o.number}`]);
    return to("IN_PROGRESS", { finishedAt: null });
  }
  throw bad("إجراء غير معروف");
}

/** Spare parts out of a warehouse onto the order: stock goes down and repairs & maintenance carries their cost. */
export async function issueParts(t: Db, C: string, user: string, id: string, b: any) {
  const o = await lockOrder(t, C, id);
  if (!["OPEN", "IN_PROGRESS", "ON_HOLD"].includes(o.status)) throw conflict("الأمر ليس مفتوحاً");
  const date = isDate(b.date) ? b.date : today();
  const wh = await t.one(`SELECT id, name FROM warehouses WHERE id=$1 AND company_id=$2 AND is_active`, [b.warehouseId, C], "اختر المستودع");
  const lines = (Array.isArray(b.lines) ? b.lines : []).filter((l: any) => l.productId && num(l.qty) > 0);
  if (!lines.length) throw bad("أضف قطعة واحدة على الأقل بكميتها");
  const co = await t.one(`SELECT allow_negative_stock FROM companies WHERE id=$1`, [C]);
  const parts = [...(o.parts || [])]; let total = 0; const added: any[] = [];
  for (const l of lines) {
    const p = await t.one(`SELECT id, sku, name, unit, type, purchase_price FROM products WHERE id=$1 AND company_id=$2`, [l.productId, C], "الصنف غير موجود");
    if (p.type !== "STOCK") throw bad(`«${p.name}» ليس صنفاً مخزنياً`);
    const qty = r3(num(l.qty));
    const value = r2(await stockOut(t, C, { productId: p.id, warehouseId: wh.id, qty, date, sourceType: "MAINT", sourceId: id, reference: o.number, isDemo: o.isDemo, allowNegative: !!co.allowNegativeStock, fallbackCost: num(p.purchasePrice), productName: p.name }));
    const part = { id: uid(), productId: p.id, sku: p.sku, name: p.name, unit: p.unit, qty, value, unitCost: qty ? r2(value / qty) : 0, warehouseId: wh.id, warehouse: wh.name, date, by: user };
    parts.push(part); added.push(part); total = r2(total + value);
  }
  let journalId: string | null = null;
  if (total > 0) {
    const e = await post(t, C, { date, type: "MAINTENANCE", sourceType: "MAINT_ORDER", sourceId: id, reference: o.number, memo: `قطع غيار لأمر الصيانة ${o.number}`, isDemo: o.isDemo, createdBy: user,
      lines: [{ account: await maintAccount(t, C), debit: total, costCenterId: o.costCenterId || null, description: `قطع غيار — ${o.title}` }, { key: "INVENTORY", credit: total, description: `صرف قطع لأمر ${o.number}` }] });
    journalId = e!.id;
  }
  for (const p of added) (p as any).journalId = journalId;
  await t.update("maint_orders", { id, companyId: C }, { parts: JSON.stringify(parts), partsCost: r2(num(o.partsCost) + total) });
  return getOrder(t, C, id);
}
/** A part that was not used goes back to its warehouse at what it was issued for. */
export async function returnPart(t: Db, C: string, user: string, id: string, partId: string, b: any = {}) {
  const o = await lockOrder(t, C, id);
  if (!["OPEN", "IN_PROGRESS", "ON_HOLD"].includes(o.status)) throw conflict("الأمر ليس مفتوحاً");
  const parts = [...(o.parts || [])], i = parts.findIndex((x: any) => x.id === partId);
  if (i < 0) throw bad("القطعة غير موجودة في الأمر");
  const part = parts[i], qty = b.qty !== undefined && b.qty !== "" ? r3(num(b.qty)) : num(part.qty);
  if (!(qty > 0) || qty > num(part.qty) + 1e-9) throw bad("كمية الإرجاع غير صحيحة");
  const value = qty >= num(part.qty) - 1e-9 ? num(part.value) : r2((num(part.value) * qty) / num(part.qty)), date = isDate(b.date) ? b.date : today();
  await stockIn(t, C, { productId: part.productId, warehouseId: part.warehouseId, qty, date, sourceType: "MAINT", sourceId: id, reference: o.number, isDemo: o.isDemo, value });
  if (value > 0) await post(t, C, { date, type: "MAINTENANCE", sourceType: "MAINT_ORDER", sourceId: id, reference: o.number, memo: `إرجاع قطع من أمر الصيانة ${o.number}`, isDemo: o.isDemo, createdBy: user,
    lines: [{ key: "INVENTORY", debit: value, description: `إرجاع ${part.name}` }, { account: await maintAccount(t, C), credit: value, costCenterId: o.costCenterId || null, description: `إرجاع قطع — ${o.title}` }] });
  const left = r3(num(part.qty) - qty);
  if (left <= 1e-9) parts.splice(i, 1); else parts[i] = { ...part, qty: left, value: r2(num(part.value) - value) };
  await t.update("maint_orders", { id, companyId: C }, { parts: JSON.stringify(parts), partsCost: r2(num(o.partsCost) - value) });
  return getOrder(t, C, id);
}
/** The establishment's own technicians: hours at a rate, for the order's cost only (no entry). */
export async function saveLabor(t: Db, C: string, id: string, b: any) {
  const o = await lockOrder(t, C, id);
  if (!["OPEN", "IN_PROGRESS", "ON_HOLD"].includes(o.status)) throw conflict("الأمر ليس مفتوحاً");
  let labor = [...(o.labor || [])];
  if (b.remove) labor = labor.filter((x: any) => x.id !== b.remove);
  else {
    const name = text(b.name, 120), hours = r2(num(b.hours)), rate = r2(num(b.rate));
    if (!name) throw bad("اسم الفني مطلوب"); if (!(hours > 0) || hours > 1000) throw bad("الساعات غير صحيحة"); if (rate < 0) throw bad("أجر الساعة لا يكون سالباً");
    labor.push({ id: uid(), name, hours, rate, total: r2(hours * rate), date: isDate(b.date) ? b.date : today() });
  }
  await t.update("maint_orders", { id, companyId: C }, { labor: JSON.stringify(labor), laborCost: r2(labor.reduce((s: number, x: any) => s + num(x.total), 0)) });
  return getOrder(t, C, id);
}
/** A workshop's or contractor's invoice: an expense on repairs & maintenance — or, for an improvement, an addition to the fixed asset's cost. */
export async function addExternal(t: Db, C: string, user: string, id: string, b: any) {
  const o = await lockOrder(t, C, id);
  if (!["OPEN", "IN_PROGRESS", "ON_HOLD"].includes(o.status)) throw conflict("الأمر ليس مفتوحاً");
  const asset = await t.one(`SELECT * FROM maint_assets WHERE id=$1`, [o.assetId]);
  const date = isDate(b.date) ? b.date : today(), desc = text(b.description, 200) || o.title;
  const ext = [...(o.external || [])]; let row: any;
  if (b.capitalize) {
    if (!asset.fixedAssetId) throw bad("الرسملة تحتاج ربط هذه المعدة بأصلها في سجل الأصول الثابتة");
    const amount = r2(num(b.amount)); if (!(amount > 0)) throw bad("المبلغ يجب أن يكون أكبر من صفر");
    const vat = r2(num(b.vatAmount));
    await addAddition(t, C, user, asset.fixedAssetId, { date, amount, vatAmount: vat, payAccountId: b.payAccountId || null, partnerId: b.payAccountId ? null : b.partnerId || null, extendMonths: num(b.extendMonths), description: `${desc} — ${o.number}` });
    row = { id: uid(), capitalized: true, fixedAssetId: asset.fixedAssetId, payee: text(b.payee, 120), description: desc, amount, vat, total: r2(amount + vat), date };
  } else {
    const e = await createExpense(t, C, user, { date, accountId: await maintAccount(t, C), payee: text(b.payee, 120), partnerId: b.partnerId || null, supplierVat: text(b.supplierVat, 20), supplierRef: text(b.supplierRef, 60), description: `صيانة ${o.number} — ${desc}`, amount: num(b.amount), amountIncludesVat: !!b.amountIncludesVat, taxCode: b.taxCode || "S",
      payAccountId: b.payAccountId || null, costCenterId: o.costCenterId || null, isDemo: o.isDemo });
    row = { id: uid(), expenseId: e.id, number: e.number, payee: e.payee, description: desc, amount: num(e.amount), vat: num(e.vatAmount), total: num(e.total), date };
  }
  ext.push(row);
  await t.update("maint_orders", { id, companyId: C }, { external: JSON.stringify(ext), externalCost: r2(num(o.externalCost) + row.amount) });
  return getOrder(t, C, id);
}
export async function cancelExternal(t: Db, C: string, user: string, id: string, extId: string) {
  const o = await lockOrder(t, C, id);
  if (!["OPEN", "IN_PROGRESS", "ON_HOLD"].includes(o.status)) throw conflict("الأمر ليس مفتوحاً");
  const ext = [...(o.external || [])], x = ext.find((e: any) => e.id === extId);
  if (!x) throw bad("غير موجود");
  if (x.capitalized) throw conflict("ما رُسمل على الأصل الثابت لا يُلغى من هنا");
  await cancelExpense(t, C, user, x.expenseId);
  await t.update("maint_orders", { id, companyId: C }, { external: JSON.stringify(ext.filter((e: any) => e.id !== extId)), externalCost: r2(num(o.externalCost) - num(x.amount)) });
  return getOrder(t, C, id);
}

/** Closes the order: when it ended, what was found and done; the asset runs again, and the plan it came from moves on. */
export async function completeOrder(t: Db, C: string, user: string, id: string, b: any) {
  const o = await lockOrder(t, C, id);
  if (!["OPEN", "IN_PROGRESS", "ON_HOLD"].includes(o.status)) throw conflict("الأمر ليس مفتوحاً");
  let finished = ts(b.finishedAt) || new Date();
  if (finished.getTime() > Date.now() + 60000) throw bad("وقت الإنجاز في المستقبل");
  const started = o.startedAt ? new Date(o.startedAt) : ts(b.startedAt) || (o.failureAt ? new Date(o.failureAt) : new Date(o.reportedAt));
  // a time typed to the minute may fall seconds before a start made in the same minute
  if (finished.getTime() < started.getTime()) { if (started.getTime() - finished.getTime() < 120000) finished = started; else throw bad("وقت الإنجاز قبل وقت البدء"); }
  const resolution = text(b.resolution, 2000);
  if (!resolution) throw bad("اكتب ما تم عمله");
  if (b.failureCode && !FAILURE_CODES[b.failureCode]) throw bad("سبب العطل غير معروف");
  if (BREAKDOWN.includes(o.type) && !(b.failureCode || o.failureCode)) throw bad("حدد سبب العطل");
  // time the asset stood still: from the breakdown to the end of the repair, unless stated
  const auto = o.stopped && o.failureAt ? Math.max(0, Math.round((finished.getTime() - new Date(o.failureAt).getTime()) / 6000) / 10) : 0;
  const downtime = b.downtimeMinutes !== undefined && b.downtimeMinutes !== "" && b.downtimeMinutes !== null ? Math.max(0, num(b.downtimeMinutes)) : auto;
  const asset = await t.one(`SELECT * FROM maint_assets WHERE id=$1 FOR UPDATE`, [o.assetId]);
  const meterAt = b.meterAt !== undefined && b.meterAt !== "" && b.meterAt !== null ? num(b.meterAt) : null;
  if (meterAt !== null) { if (!asset.meterUnit) throw bad("هذه المعدة بلا عدّاد"); await logMeter(t, C, asset.id, { reading: meterAt, date: dayOf(finished) }, `أمر ${o.number}`); }
  const set: any = { status: "DONE", startedAt: started, finishedAt: finished, resolution, rootCause: text(b.rootCause, 1000), failureCode: b.failureCode || o.failureCode || null, downtimeMinutes: downtime, meterAt };
  if (Array.isArray(b.checklist)) set.checklist = JSON.stringify(b.checklist.slice(0, 40).map((x: any) => ({ text: text(x.text, 200), done: !!x.done, note: text(x.note, 200) })).filter((x: any) => x.text));
  await t.update("maint_orders", { id, companyId: C }, set);
  await syncAsset(t, asset.id);
  if (o.planId) {
    const p = await t.maybe(`SELECT * FROM maint_plans WHERE id=$1`, [o.planId]);
    if (p) {
      const doneDate = dayOf(finished), doneMeter = meterAt ?? num((await t.one(`SELECT meter FROM maint_assets WHERE id=$1`, [asset.id])).meter);
      await t.update("maint_plans", { id: p.id, companyId: C }, { lastDoneDate: doneDate, lastDoneMeter: asset.meterUnit ? doneMeter : null, nextDueDate: p.basis === "TIME" ? addDays(doneDate, p.everyDays) : null, nextDueMeter: p.basis === "METER" ? r2(doneMeter + num(p.everyMeter)) : null });
    }
  }
  // a machine of the factory: its stoppage counts in the work centre's availability (OEE), and planned work renews its service date
  if (asset.workCenterId) {
    if (downtime > 0) await t.insert("mfg_downtime", { companyId: C, workCenterId: asset.workCenterId, date: dayOf(finished), minutes: downtime, reason: BREAKDOWN.includes(o.type) ? "BREAKDOWN" : "MAINTENANCE", notes: `أمر الصيانة ${o.number}`, createdBy: user, isDemo: !!o.isDemo });
    if (!BREAKDOWN.includes(o.type)) await t.exec(`UPDATE mfg_work_centers SET last_maint_date=$2 WHERE id=$1`, [asset.workCenterId, dayOf(finished)]);
  }
  return getOrder(t, C, id);
}

export async function assetCard(t: Db, C: string, id: string) {
  const a = await t.one(`${ASSET_SQL} WHERE a.id=$1 AND a.company_id=$2`, [id, C], "غير موجود");
  const orders = (await t.rows(`${ORDER_SQL} WHERE o.asset_id=$1 ORDER BY o.reported_at DESC LIMIT 200`, [id])).map(shapeOrder);
  const done = orders.filter((o) => o.status === "DONE"), breaks = orders.filter((o) => BREAKDOWN.includes(o.type) && o.status !== "CANCELLED");
  const yearAgo = new Date(Date.now() - 365 * 86400000);
  const last = breaks.filter((o) => new Date(o.reportedAt) >= yearAgo), repaired = last.filter((o) => o.status === "DONE" && o.finishedAt && o.startedAt);
  const downtime = r2(last.reduce((s, o) => s + o.downtimeMinutes, 0) / 60);
  const hours = Math.min(365, Math.max(1, days(ds(a.purchaseDate) && ds(a.purchaseDate) > ds(yearAgo) ? ds(a.purchaseDate) : ds(yearAgo), today()))) * 24;
  return { ...shapeAsset(a), kinds: ASSET_KINDS,
    children: (await t.rows(`SELECT id, code, name, kind, status FROM maint_assets WHERE parent_id=$1 ORDER BY code`, [id])).map((c: any) => ({ ...c, kindAr: ASSET_KINDS[c.kind] })),
    plans: await listPlans(t, C, { assetId: id }), orders,
    meters: (await t.rows(`SELECT date, reading, source FROM maint_meter_logs WHERE asset_id=$1 ORDER BY date DESC, created_at DESC LIMIT 30`, [id])).map((m: any) => ({ date: ds(m.date), reading: num(m.reading), source: m.source })),
    totals: { orders: orders.filter((o) => o.status !== "CANCELLED").length, open: orders.filter((o) => OPEN.includes(o.status)).length, parts: r2(done.reduce((s, o) => s + o.partsCost, 0)), labor: r2(done.reduce((s, o) => s + o.laborCost, 0)), external: r2(done.reduce((s, o) => s + o.externalCost, 0)), cost: r2(orders.filter((o) => o.status !== "CANCELLED").reduce((s, o) => s + o.totalCost, 0)) },
    reliability: { failures: last.length, downtimeHours: downtime, mttrHours: repaired.length ? r2(repaired.reduce((s, o) => s + (new Date(o.finishedAt).getTime() - new Date(o.startedAt).getTime()) / 3600000, 0) / repaired.length) : null, mtbfHours: last.length ? r2((hours - downtime) / last.length) : null, availabilityPct: r2(Math.max(0, 1 - downtime / hours) * 100) } };
}

/** The department's indicators for a period. */
export async function dashboard(t: Db, C: string, o: { from?: string; to?: string } = {}) {
  const to = isDate(o.to) ? o.to! : today(), from = isDate(o.from) ? o.from! : to.slice(0, 8) + "01";
  if (from > to) throw bad("الفترة غير صحيحة");
  const all = (await t.rows(`${ORDER_SQL} WHERE o.company_id=$1 AND o.status <> 'CANCELLED'`, [C])).map(shapeOrder);
  const assets = await t.rows(`SELECT id, code, name, kind, status, criticality FROM maint_assets WHERE company_id=$1 AND status <> 'RETIRED'`, [C]);
  const inP = (d: any) => !!d && ds(new Date(new Date(d).getTime() + 3 * 3600000)) >= from && ds(new Date(new Date(d).getTime() + 3 * 3600000)) <= to;
  const open = all.filter((x) => OPEN.includes(x.status));
  const done = all.filter((x) => x.status === "DONE" && inP(x.finishedAt));
  const reported = all.filter((x) => inP(x.reportedAt));
  const failures = reported.filter((x) => BREAKDOWN.includes(x.type));
  const repaired = done.filter((x) => BREAKDOWN.includes(x.type) && x.startedAt && x.finishedAt);
  const planned = done.filter((x) => PLANNED.includes(x.type));
  const periodHours = (days(from, to) + 1) * 24, downtimeHours = r2(done.reduce((s, x) => s + x.downtimeMinutes, 0) / 60);
  const capacity = Math.max(1, assets.length) * periodHours;
  // planned work that fell due in the period: done on or before its date ÷ all that fell due
  const dueIn = all.filter((x) => PLANNED.includes(x.type) && x.dueDate && x.dueDate >= from && x.dueDate <= to);
  const onTime = dueIn.filter((x) => x.status === "DONE" && x.finishedAt && ds(new Date(new Date(x.finishedAt).getTime() + 3 * 3600000)) <= x.dueDate!);
  const cost = (l: any[]) => ({ parts: r2(l.reduce((s, x) => s + x.partsCost, 0)), labor: r2(l.reduce((s, x) => s + x.laborCost, 0)), external: r2(l.reduce((s, x) => s + x.externalCost, 0)) });
  const c = cost(reported), total = r2(c.parts + c.labor + c.external);
  const group = <T,>(l: any[], key: (x: any) => string, label: (k: string, x: any) => T) => { const m = new Map<string, any>(); for (const x of l) { const k = key(x); if (!k) continue; const g = m.get(k) || { ...label(k, x), count: 0, cost: 0, downtimeHours: 0 }; g.count++; g.cost = r2(g.cost + x.totalCost); g.downtimeHours = r2(g.downtimeHours + x.downtimeMinutes / 60); m.set(k, g); } return [...m.values()]; };
  const months: any[] = [];
  for (let i = 5; i >= 0; i--) { const d = new Date(to.slice(0, 8) + "01T00:00:00Z"); d.setUTCMonth(d.getUTCMonth() - i); const k = d.toISOString().slice(0, 7); const l = all.filter((x) => ds(new Date(new Date(x.reportedAt).getTime() + 3 * 3600000)).slice(0, 7) === k); const cc = cost(l); months.push({ month: k, breakdowns: l.filter((x) => BREAKDOWN.includes(x.type)).length, planned: l.filter((x) => PLANNED.includes(x.type)).length, cost: r2(cc.parts + cc.labor + cc.external) }); }
  const plans = await listPlans(t, C);
  return { from, to, types: ORDER_TYPES, statuses: ORDER_STATUS, priorities: PRIORITIES, failureCodes: FAILURE_CODES,
    kpis: { assets: assets.length, down: assets.filter((a: any) => a.status === "DOWN").length, open: open.length, urgent: open.filter((x) => x.priority === "URGENT" || x.priority === "HIGH").length, late: open.filter((x) => x.late).length, requested: open.filter((x) => x.status === "REQUESTED").length,
      done: done.length, failures: failures.length, plannedDone: planned.length, plannedPct: done.length ? r2((planned.length / done.length) * 100) : null,
      mttrHours: repaired.length ? r2(repaired.reduce((s, x) => s + (new Date(x.finishedAt).getTime() - new Date(x.startedAt).getTime()) / 3600000, 0) / repaired.length) : null,
      mtbfHours: failures.length ? r2((capacity - downtimeHours) / failures.length) : null, downtimeHours, availabilityPct: r2(Math.max(0, 1 - downtimeHours / capacity) * 100),
      pmDue: dueIn.length, pmOnTime: onTime.length, pmCompliancePct: dueIn.length ? r2((onTime.length / dueIn.length) * 100) : null,
      cost: total, ...c, plansOverdue: plans.filter((p) => p.isActive && p.state === "OVERDUE").length, plansDue: plans.filter((p) => p.isActive && p.state === "DUE").length },
    byAsset: group(reported, (x) => x.assetId, (k, x) => ({ assetId: k, name: x.assetName, code: x.assetCode })).sort((a, b) => b.cost - a.cost || b.count - a.count).slice(0, 10),
    byCause: group(done.filter((x) => BREAKDOWN.includes(x.type)), (x) => x.failureCode || "OTHER", (k) => ({ code: k, causeAr: FAILURE_CODES[k] || k })).sort((a, b) => b.count - a.count),
    byKind: group(reported, (x) => x.assetKind, (k) => ({ kind: k, kindAr: ASSET_KINDS[k] || k })).sort((a, b) => b.cost - a.cost),
    months, openOrders: open.sort((a, b) => Number(b.late) - Number(a.late)).slice(0, 12),
    upcoming: plans.filter((p) => p.isActive && p.state !== "NONE" && (p.state !== "OK" || (p.leftDays !== null && p.leftDays <= 30))).slice(0, 15) };
}
/** For «needs your attention». */
export async function maintAlerts(t: Db, C: string) {
  const o = await t.one(`SELECT COUNT(*) FILTER (WHERE status = ANY($2) AND priority IN ('URGENT','HIGH'))::int urgent, COUNT(*) FILTER (WHERE status = ANY($2) AND due_date < CURRENT_DATE)::int late, COUNT(*) FILTER (WHERE status='REQUESTED')::int requested FROM maint_orders WHERE company_id=$1`, [C, OPEN]);
  const p = await t.one(`SELECT COUNT(*)::int n FROM maint_plans p JOIN maint_assets a ON a.id=p.asset_id WHERE p.company_id=$1 AND p.is_active AND a.status <> 'RETIRED' AND ((p.basis='TIME' AND p.next_due_date < CURRENT_DATE) OR (p.basis='METER' AND a.meter > p.next_due_meter))
    AND NOT EXISTS (SELECT 1 FROM maint_orders x WHERE x.plan_id=p.id AND x.status = ANY($2))`, [C, OPEN]);
  const d = await t.one(`SELECT COUNT(*)::int n FROM maint_assets WHERE company_id=$1 AND status='DOWN'`, [C]);
  return { urgent: o.urgent as number, late: o.late as number, requested: o.requested as number, plansOverdue: p.n as number, down: d.n as number };
}
