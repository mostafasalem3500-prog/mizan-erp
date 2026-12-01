/**
 * 3.68.0 — the fleet: every vehicle with its papers (registration, insurance, periodic inspection, operating card),
 * who drives it, what it burns, where it went, its violations and accidents, and what a kilometre of it costs.
 *
 * A vehicle is also an entry of the maintenance register (kind «vehicle», metered in kilometres), so its service plans
 * and work orders are the maintenance department's: an oil change every 5,000 km raises its order when the odometer
 * comes near.
 *
 * In the books — each only when a payment account is chosen; otherwise the row is a record with no entry:
 *   fuel            an expense on «fuel», the amount paid including VAT
 *   a paper's fee   an expense on «vehicle licences and insurance»
 *   a fine          an expense on «traffic violations», outside the scope of VAT
 */
import { Db } from "../db/pool";
import { bad, conflict, num, r2, isDate, today, addDays } from "../lib/core";
import { nextNumber } from "../accounting/engine";
import { createExpense, cancelExpense } from "./expenses";
import { createLoan, cancelLoan } from "./hr";
import { ensureNear } from "./manufacturing";
import * as maint from "./maintenance";

export const VEHICLE_TYPES: Record<string, string> = { CAR: "سيارة ركاب", PICKUP: "بيك أب / وانيت", VAN: "فان", TRUCK: "شاحنة", BUS: "حافلة", MOTORCYCLE: "دراجة نارية", EQUIPMENT: "معدة ثقيلة" };
export const FUEL_TYPES: Record<string, string> = { PETROL_91: "بنزين 91", PETROL_95: "بنزين 95", DIESEL: "ديزل", GAS: "غاز", HYBRID: "هجين", ELECTRIC: "كهرباء" };
export const OWNERSHIP: Record<string, string> = { OWNED: "ملك المنشأة", LEASED: "تأجير تمويلي", RENTED: "مستأجرة" };
export const VEHICLE_STATUS: Record<string, string> = { ACTIVE: "في الخدمة", IN_MAINTENANCE: "في الصيانة", OUT_OF_SERVICE: "متوقفة", SOLD: "مباعة / مستبعدة" };
export const DOC_KINDS: Record<string, string> = { REGISTRATION: "رخصة السير (الاستمارة)", INSURANCE: "التأمين", INSPECTION: "الفحص الدوري", OPERATING_CARD: "بطاقة التشغيل", LEASE: "عقد التأجير", OTHER: "أخرى" };
export const INCIDENT_KINDS: Record<string, string> = { VIOLATION: "مخالفة مرورية", ACCIDENT: "حادث" };
export const BORNE: Record<string, string> = { COMPANY: "المنشأة", DRIVER: "السائق", INSURANCE: "شركة التأمين" };
export const INCIDENT_STATUS: Record<string, string> = { OPEN: "قائمة", PAID: "مسددة", OBJECTED: "معترض عليها", CLOSED: "مغلقة" };
const text = (v: any, max = 200) => { const s = String(v ?? "").trim(); return s ? s.slice(0, max) : null; };
const ds = (d: any) => (d ? String(d instanceof Date ? d.toISOString() : d).slice(0, 10) : "");
const days = (a: string, b: string) => Math.round((new Date(b + "T00:00:00Z").getTime() - new Date(a + "T00:00:00Z").getTime()) / 86400000);
const km = (v: any) => Math.round(num(v) * 10) / 10;

export async function fleetAccounts(t: Db, C: string) {
  const byName = async (key: string, like: string, ar: string, en: string, from: number) => {
    const k = await t.maybe(`SELECT id FROM accounts WHERE company_id=$1 AND system_key=$2`, [C, key]);
    if (k) return k.id as string;
    const named = await t.maybe(`SELECT id FROM accounts WHERE company_id=$1 AND type='EXPENSE' AND NOT is_group AND system_key IS NULL AND name_ar ~ $2 ORDER BY code LIMIT 1`, [C, like]);
    if (named) { await t.exec(`UPDATE accounts SET system_key=$2 WHERE id=$1`, [named.id, key]); return named.id as string; }
    return ensureNear(t, C, key, "GENERAL_EXPENSE", ar, en, from);
  };
  return {
    fuel: await byName("FUEL_EXPENSE", "وقود|محروقات", "الوقود والمحروقات", "Fuel", 41),
    papers: await byName("VEHICLE_EXPENSE", "تراخيص السيارات|تأمين السيارات|مصروفات السيارات", "تراخيص وتأمين السيارات", "Vehicle Licences & Insurance", 42),
    fines: await byName("TRAFFIC_FINES", "مخالفات", "مخالفات مرورية", "Traffic Violations", 43),
  };
}

// ───────────────────────── vehicles ─────────────────────────
const VEH_SQL = `SELECT v.*, b.name branch_name, cc.name cost_center_name, f.code fixed_asset_code, f.cost fa_cost, f.accumulated fa_acc, e.name employee_name
  FROM fleet_vehicles v LEFT JOIN branches b ON b.id=v.branch_id LEFT JOIN cost_centers cc ON cc.id=v.cost_center_id LEFT JOIN fixed_assets f ON f.id=v.fixed_asset_id LEFT JOIN employees e ON e.id=v.employee_id`;
const shapeVehicle = (v: any) => ({ id: v.id, code: v.code, plate: v.plate, name: v.name, type: v.type, typeAr: VEHICLE_TYPES[v.type] || v.type, make: v.make, model: v.model, year: v.year, color: v.color, vin: v.vin, engineNo: v.engineNo, fuelType: v.fuelType, fuelTypeAr: FUEL_TYPES[v.fuelType] || v.fuelType, tankLiters: v.tankLiters === null ? null : num(v.tankLiters), seats: v.seats, payloadKg: v.payloadKg === null ? null : num(v.payloadKg),
  ownership: v.ownership, ownershipAr: OWNERSHIP[v.ownership] || v.ownership, purchaseDate: ds(v.purchaseDate) || null, purchasePrice: v.purchasePrice === null ? null : num(v.purchasePrice), odometer: km(v.odometer), status: v.status, statusAr: VEHICLE_STATUS[v.status] || v.status,
  driverName: v.driverName, driverPhone: v.driverPhone, driverLicense: v.driverLicense, driverLicenseEnd: ds(v.driverLicenseEnd) || null, employeeId: v.employeeId, employeeName: v.employeeName || null, branchId: v.branchId, branchName: v.branchName || null, costCenterId: v.costCenterId, costCenterName: v.costCenterName || null,
  fixedAssetId: v.fixedAssetId, fixedAssetCode: v.fixedAssetCode || null, bookValue: v.fixedAssetId ? r2(num(v.faCost) - num(v.faAcc)) : null, maintAssetId: v.maintAssetId, notes: v.notes, isDemo: v.isDemo });
/** The paper in force of each kind (the newest by expiry) and how long it has left. */
function papers(docs: any[], licenseEnd?: string | null) {
  const td = today(), cur = new Map<string, any>();
  for (const d of docs) { const c = cur.get(d.kind); if (!c || ds(d.expiryDate) > ds(c.expiryDate)) cur.set(d.kind, d); }
  const list = [...cur.values()].map((d) => { const left = days(td, ds(d.expiryDate)); return { id: d.id, kind: d.kind, kindAr: DOC_KINDS[d.kind] || d.kind, number: d.number, issuer: d.issuer, expiryDate: ds(d.expiryDate), daysLeft: left, state: left < 0 ? "EXPIRED" : left <= 30 ? "SOON" : "OK" }; });
  if (licenseEnd) { const left = days(td, licenseEnd); list.push({ id: "license", kind: "DRIVER_LICENSE", kindAr: "رخصة قيادة السائق", number: null, issuer: null, expiryDate: licenseEnd, daysLeft: left, state: left < 0 ? "EXPIRED" : left <= 30 ? "SOON" : "OK" }); }
  return list.sort((a, b) => a.daysLeft - b.daysLeft);
}
export async function listVehicles(t: Db, C: string) {
  const rows = await t.rows(`${VEH_SQL} WHERE v.company_id=$1 ORDER BY (v.status='SOLD'), v.code`, [C]);
  const docs = await t.rows(`SELECT * FROM fleet_documents WHERE company_id=$1`, [C]);
  const from = addDays(today(), -90);
  const fuel = await t.rows(`SELECT vehicle_id, COALESCE(SUM(liters),0) liters, COALESCE(SUM(amount),0) amount, MAX(odometer) - MIN(odometer) dist, COUNT(*)::int n FROM fleet_fuel WHERE company_id=$1 AND date >= $2 GROUP BY 1`, [C, from]);
  const wo = await t.rows(`SELECT a.vehicle_id, COUNT(*) FILTER (WHERE o.status = ANY('{REQUESTED,OPEN,IN_PROGRESS,ON_HOLD}'))::int open, COALESCE(SUM(o.parts_cost+o.labor_cost+o.external_cost) FILTER (WHERE o.reported_at::date >= $2 AND o.status <> 'CANCELLED'),0) cost FROM maint_orders o JOIN maint_assets a ON a.id=o.asset_id WHERE o.company_id=$1 AND a.vehicle_id IS NOT NULL GROUP BY 1`, [C, from]);
  const trips = await t.rows(`SELECT vehicle_id, number, destination FROM fleet_trips WHERE company_id=$1 AND status='OPEN'`, [C]);
  return rows.map((v: any) => {
    const p = papers(docs.filter((d: any) => d.vehicleId === v.id), ds(v.driverLicenseEnd) || null), f = fuel.find((x: any) => x.vehicleId === v.id), w = wo.find((x: any) => x.vehicleId === v.id), tr = trips.find((x: any) => x.vehicleId === v.id);
    return { ...shapeVehicle(v), papers: p, papersExpired: p.filter((x) => x.state === "EXPIRED").length, papersSoon: p.filter((x) => x.state === "SOON").length, nextExpiry: p[0] || null,
      fuel90: r2(num(f?.amount)), liters90: r2(num(f?.liters)), openOrders: w?.open || 0, maint90: r2(num(w?.cost)), onTrip: tr ? { number: tr.number, destination: tr.destination } : null };
  });
}
export async function saveVehicle(t: Db, C: string, user: string, b: any, id?: string, o: { isDemo?: boolean } = {}) {
  const plate = text(b.plate, 30); if (!plate) throw bad("رقم اللوحة مطلوب");
  const name = text(b.name, 120) || [text(b.make, 40), text(b.model, 40), b.year || ""].filter(Boolean).join(" "); if (!name) throw bad("اكتب اسم المركبة أو الصانع والموديل");
  for (const [v, map, label] of [[b.type || "CAR", VEHICLE_TYPES, "نوع المركبة"], [b.fuelType || "PETROL_91", FUEL_TYPES, "نوع الوقود"], [b.ownership || "OWNED", OWNERSHIP, "الملكية"], [b.status || "ACTIVE", VEHICLE_STATUS, "الحالة"]] as [string, Record<string, string>, string][]) if (!map[v]) throw bad(`${label} غير معروف`);
  const year = b.year ? Math.round(num(b.year)) : null; if (year !== null && (year < 1950 || year > Number(today().slice(0, 4)) + 1)) throw bad("سنة الصنع غير صحيحة");
  if (await t.maybe(`SELECT 1 FROM fleet_vehicles WHERE company_id=$1 AND plate=$2 AND id IS DISTINCT FROM $3`, [C, plate, id || null])) throw conflict("توجد مركبة بهذه اللوحة");
  if (b.branchId) await t.one(`SELECT id FROM branches WHERE id=$1 AND company_id=$2`, [b.branchId, C], "الفرع غير موجود");
  if (b.costCenterId) await t.one(`SELECT id FROM cost_centers WHERE id=$1 AND company_id=$2`, [b.costCenterId, C], "مركز التكلفة غير موجود");
  if (b.fixedAssetId) await t.one(`SELECT id FROM fixed_assets WHERE id=$1 AND company_id=$2`, [b.fixedAssetId, C], "الأصل الثابت غير موجود");
  let empName: string | null = null;
  if (b.employeeId) empName = (await t.one(`SELECT name FROM employees WHERE id=$1 AND company_id=$2`, [b.employeeId, C], "الموظف غير موجود")).name;
  const driver = text(b.driverName, 120) || empName;
  const row: any = { plate, name, type: b.type || "CAR", make: text(b.make, 40), model: text(b.model, 40), year, color: text(b.color, 30), vin: text(b.vin, 40), engineNo: text(b.engineNo, 40), fuelType: b.fuelType || "PETROL_91", tankLiters: b.tankLiters ? num(b.tankLiters) : null, seats: b.seats ? Math.round(num(b.seats)) : null, payloadKg: b.payloadKg ? num(b.payloadKg) : null,
    ownership: b.ownership || "OWNED", purchaseDate: isDate(b.purchaseDate) ? b.purchaseDate : null, purchasePrice: b.purchasePrice !== undefined && b.purchasePrice !== "" && b.purchasePrice !== null ? r2(num(b.purchasePrice)) : null, status: b.status || "ACTIVE",
    driverName: driver, driverPhone: text(b.driverPhone, 30), driverLicense: text(b.driverLicense, 40), driverLicenseEnd: isDate(b.driverLicenseEnd) ? b.driverLicenseEnd : null, employeeId: b.employeeId || null, branchId: b.branchId || null, costCenterId: b.costCenterId || null, fixedAssetId: b.fixedAssetId || null, notes: text(b.notes, 1000) };
  const mirror = { name: `${name} — ${plate}`, kind: "VEHICLE", category: VEHICLE_TYPES[row.type], manufacturer: row.make, model: row.model, serialNo: row.vin, purchaseDate: row.purchaseDate, meterUnit: "KM", branchId: row.branchId, costCenterId: row.costCenterId, fixedAssetId: row.fixedAssetId, criticality: "B" };
  if (id) {
    const cur = await t.one(`SELECT * FROM fleet_vehicles WHERE id=$1 AND company_id=$2 FOR UPDATE`, [id, C], "المركبة غير موجودة");
    await t.update("fleet_vehicles", { id, companyId: C }, row);
    if (cur.maintAssetId) await maint.saveAsset(t, C, { ...mirror, status: row.status === "SOLD" ? "RETIRED" : undefined }, cur.maintAssetId);
    if ((cur.driverName || null) !== (driver || null)) await assign(t, C, id, driver, row.employeeId, num(cur.odometer), today());
  } else {
    const code = (await nextNumber(t, C, "VH", "0000-01-01", 3)).replace("-0000-", "-");
    const odo = Math.max(0, km(b.odometer));
    const v = await t.insert("fleet_vehicles", { companyId: C, code, ...row, odometer: odo, isDemo: !!o.isDemo });
    id = v.id as string;
    const ma = await maint.saveAsset(t, C, { ...mirror, code, meter: odo }, undefined, { isDemo: o.isDemo, vehicleId: id });
    await t.exec(`UPDATE fleet_vehicles SET maint_asset_id=$2 WHERE id=$1`, [id, ma.id]);
    if (driver) await assign(t, C, id, driver, row.employeeId, odo, isDate(b.assignedFrom) ? b.assignedFrom : today());
  }
  return shapeVehicle(await t.one(`${VEH_SQL} WHERE v.id=$1`, [id]));
}
/** Hands the vehicle to a driver: the last one's row is closed at today's odometer. */
async function assign(t: Db, C: string, vehicleId: string, driver: string | null, employeeId: string | null, odo: number, date: string) {
  await t.exec(`UPDATE fleet_assignments SET to_date=$2, odo_to=$3 WHERE vehicle_id=$1 AND to_date IS NULL`, [vehicleId, date, odo]);
  if (driver) await t.insert("fleet_assignments", { companyId: C, vehicleId, driverName: driver, employeeId: employeeId || null, fromDate: date, odoFrom: odo });
}
export async function deleteVehicle(t: Db, C: string, id: string) {
  const v = await t.one(`SELECT * FROM fleet_vehicles WHERE id=$1 AND company_id=$2`, [id, C], "المركبة غير موجودة");
  const n = await t.one(`SELECT (SELECT COUNT(*) FROM fleet_fuel WHERE vehicle_id=$1) + (SELECT COUNT(*) FROM fleet_trips WHERE vehicle_id=$1) + (SELECT COUNT(*) FROM fleet_incidents WHERE vehicle_id=$1) + (SELECT COUNT(*) FROM fleet_documents WHERE vehicle_id=$1 AND expense_id IS NOT NULL) + (SELECT COUNT(*) FROM maint_orders WHERE asset_id=$2) n`, [id, v.maintAssetId]);
  if (num(n.n) > 0) throw conflict("على المركبة حركات مسجلة — اجعل حالتها «مباعة / مستبعدة» بدل حذفها");
  await t.exec(`DELETE FROM fleet_vehicles WHERE id=$1`, [id]);
  if (v.maintAssetId) await t.exec(`DELETE FROM maint_assets WHERE id=$1`, [v.maintAssetId]);
  return { ok: true };
}
/** The odometer only goes forward; the maintenance register follows it, so plans by kilometres see it. */
async function setOdometer(t: Db, C: string, v: any, reading: number, date: string, source: string) {
  if (reading > num(v.odometer)) {
    await t.exec(`UPDATE fleet_vehicles SET odometer=$2 WHERE id=$1`, [v.id, reading]);
    if (v.maintAssetId) await maint.logMeter(t, C, v.maintAssetId, { reading, date, allowLower: true }, source);
  }
}
const vehicle = (t: Db, C: string, id: string, lock = false) => t.one(`SELECT * FROM fleet_vehicles WHERE id=$1 AND company_id=$2 ${lock ? "FOR UPDATE" : ""}`, [id, C], "اختر المركبة");

// ───────────────────────── papers ─────────────────────────
async function expense(t: Db, C: string, user: string, v: any, o: { accountId: string; date: string; amount: number; description: string; payAccountId: string; taxCode: string; payee?: string | null; isDemo?: boolean }) {
  const e = await createExpense(t, C, user, { date: o.date, accountId: o.accountId, payee: o.payee || null, description: o.description, amount: o.amount, amountIncludesVat: true, taxCode: o.taxCode, payAccountId: o.payAccountId, costCenterId: v.costCenterId || null, branchId: v.branchId || null, isDemo: !!o.isDemo });
  return e.id as string;
}
export async function saveDocument(t: Db, C: string, user: string, b: any, o: { isDemo?: boolean } = {}) {
  const v = await vehicle(t, C, b.vehicleId);
  if (!DOC_KINDS[b.kind]) throw bad("نوع الوثيقة غير معروف");
  if (!isDate(b.expiryDate)) throw bad("تاريخ الانتهاء مطلوب");
  if (isDate(b.issueDate) && b.issueDate > b.expiryDate) throw bad("تاريخ الإصدار بعد تاريخ الانتهاء");
  const cost = r2(num(b.cost)); if (cost < 0) throw bad("الرسوم لا تكون سالبة");
  let expenseId: string | null = null;
  if (cost > 0 && b.payAccountId) expenseId = await expense(t, C, user, v, { accountId: (await fleetAccounts(t, C)).papers, date: isDate(b.issueDate) ? b.issueDate : today(), amount: cost, description: `${DOC_KINDS[b.kind]} — ${v.name} (${v.plate})`, payAccountId: b.payAccountId, taxCode: b.taxCode || (b.kind === "INSURANCE" ? "S" : "O"), payee: text(b.issuer, 120), isDemo: o.isDemo });
  const row = await t.insert("fleet_documents", { companyId: C, vehicleId: v.id, kind: b.kind, number: text(b.number, 60), issuer: text(b.issuer, 120), issueDate: isDate(b.issueDate) ? b.issueDate : null, expiryDate: b.expiryDate, cost, expenseId, notes: text(b.notes, 500), isDemo: !!o.isDemo });
  return { id: row.id, expenseId };
}
export async function deleteDocument(t: Db, C: string, user: string, id: string) {
  const d = await t.one(`SELECT * FROM fleet_documents WHERE id=$1 AND company_id=$2`, [id, C], "الوثيقة غير موجودة");
  if (d.expenseId) await cancelExpense(t, C, user, d.expenseId);
  await t.exec(`DELETE FROM fleet_documents WHERE id=$1`, [id]);
  return { ok: true };
}
/** Every paper in force across the fleet, the nearest to its end first. */
export async function documents(t: Db, C: string, o: { within?: number } = {}) {
  const vs = await t.rows(`SELECT id, code, plate, name, status, driver_name, driver_license_end FROM fleet_vehicles WHERE company_id=$1 AND status <> 'SOLD'`, [C]);
  const docs = await t.rows(`SELECT * FROM fleet_documents WHERE company_id=$1 ORDER BY expiry_date DESC`, [C]);
  const rows: any[] = [];
  for (const v of vs) {
    const mine = docs.filter((d: any) => d.vehicleId === v.id), cur = papers(mine, ds(v.driverLicenseEnd) || null);
    for (const p of cur) rows.push({ ...p, vehicleId: v.id, vehicle: v.name, plate: v.plate, code: v.code, driverName: v.driverName, cost: num(mine.find((d: any) => d.id === p.id)?.cost), renewals: mine.filter((d: any) => d.kind === p.kind).length });
    for (const k of ["REGISTRATION", "INSURANCE", "INSPECTION"]) if (!cur.some((p) => p.kind === k)) rows.push({ id: null, kind: k, kindAr: DOC_KINDS[k], vehicleId: v.id, vehicle: v.name, plate: v.plate, code: v.code, driverName: v.driverName, expiryDate: null, daysLeft: null, state: "MISSING", cost: 0, renewals: 0 });
  }
  const list = rows.filter((r) => o.within === undefined || r.state === "MISSING" || (r.daysLeft !== null && r.daysLeft <= o.within!)).sort((a, b) => (a.daysLeft ?? -99999) - (b.daysLeft ?? -99999));
  return { kinds: DOC_KINDS, rows: list, counts: { expired: rows.filter((r) => r.state === "EXPIRED").length, soon: rows.filter((r) => r.state === "SOON").length, missing: rows.filter((r) => r.state === "MISSING").length, ok: rows.filter((r) => r.state === "OK").length } };
}

// ───────────────────────── fuel ─────────────────────────
export async function addFuel(t: Db, C: string, user: string, b: any, o: { isDemo?: boolean } = {}) {
  const v = await vehicle(t, C, b.vehicleId, true);
  const date = isDate(b.date) ? b.date : today(); if (date > today()) throw bad("التاريخ في المستقبل");
  const odo = km(b.odometer), liters = r2(num(b.liters)), amount = r2(num(b.amount));
  if (!(liters > 0)) throw bad("الكمية باللتر مطلوبة"); if (amount < 0) throw bad("المبلغ لا يكون سالباً"); if (!(odo > 0)) throw bad("قراءة العدّاد مطلوبة");
  if (v.tankLiters && liters > num(v.tankLiters) * 1.15) throw bad(`الكمية أكبر من سعة الخزان (${num(v.tankLiters)} لتر)`);
  // the reading must sit between the fills before and after it
  const prev = await t.maybe(`SELECT odometer, date FROM fleet_fuel WHERE vehicle_id=$1 AND date <= $2 ORDER BY date DESC, odometer DESC LIMIT 1`, [v.id, date]);
  const next = await t.maybe(`SELECT odometer FROM fleet_fuel WHERE vehicle_id=$1 AND date > $2 ORDER BY date, odometer LIMIT 1`, [v.id, date]);
  if (prev && odo <= num(prev.odometer)) throw bad(`قراءة العدّاد يجب أن تزيد على قراءة التعبئة السابقة (${km(prev.odometer)})`);
  if (next && odo >= num(next.odometer)) throw bad(`قراءة العدّاد يجب أن تقل عن قراءة التعبئة التالية (${km(next.odometer)})`);
  if (!prev && !next && odo < num(v.odometer) && date >= today()) throw bad(`قراءة العدّاد أقل من عدّاد المركبة الحالي (${km(v.odometer)})`);
  let expenseId: string | null = null;
  if (amount > 0 && b.payAccountId) expenseId = await expense(t, C, user, v, { accountId: (await fleetAccounts(t, C)).fuel, date, amount, description: `وقود ${v.name} (${v.plate}) — ${liters} لتر`, payAccountId: b.payAccountId, taxCode: "S", payee: text(b.station, 120), isDemo: o.isDemo });
  const row = await t.insert("fleet_fuel", { companyId: C, vehicleId: v.id, date, odometer: odo, liters, amount, fullTank: b.fullTank !== false, station: text(b.station, 120), driverName: text(b.driverName, 120) || v.driverName, expenseId, notes: text(b.notes, 300), isDemo: !!o.isDemo });
  await setOdometer(t, C, v, odo, date, "تعبئة وقود");
  return { id: row.id, expenseId };
}
export async function deleteFuel(t: Db, C: string, user: string, id: string) {
  const f = await t.one(`SELECT * FROM fleet_fuel WHERE id=$1 AND company_id=$2`, [id, C], "غير موجود");
  if (f.expenseId) await cancelExpense(t, C, user, f.expenseId);
  await t.exec(`DELETE FROM fleet_fuel WHERE id=$1`, [id]);
  return { ok: true };
}
/**
 * Consumption between full tanks: from one full fill to the next, the distance is the difference of the two readings
 * and the fuel is everything filled after the first up to and including the second.
 */
export function consumption(fills: any[]) {
  const rows = [...fills].sort((a, b) => num(a.odometer) - num(b.odometer)).map((f) => ({ ...f, kmPerLiter: null as number | null, per100: null as number | null, distance: null as number | null }));
  let lastFull = -1, since = 0;
  for (let i = 0; i < rows.length; i++) {
    const f = rows[i]; since = r2(since + num(f.liters));
    if (!f.fullTank) continue;
    if (lastFull >= 0) { const dist = km(num(f.odometer) - num(rows[lastFull].odometer)); if (dist > 0 && since > 0) { f.distance = dist; f.kmPerLiter = r2(dist / since); f.per100 = r2((since / dist) * 100); } }
    lastFull = i; since = 0;
  }
  const measured = rows.filter((r) => r.kmPerLiter !== null);
  const dist = r2(measured.reduce((s, r) => s + r.distance!, 0)), lit = r2(measured.reduce((s, r) => s + r.distance! / r.kmPerLiter!, 0));
  return { rows, kmPerLiter: lit > 0 ? r2(dist / lit) : null, per100: dist > 0 ? r2((lit / dist) * 100) : null };
}
export async function fuelLog(t: Db, C: string, o: { vehicleId?: string; from?: string; to?: string } = {}) {
  const to = isDate(o.to) ? o.to! : today(), from = isDate(o.from) ? o.from! : addDays(to, -90);
  const all = await t.rows(`SELECT f.*, v.name vehicle, v.plate, v.code FROM fleet_fuel f JOIN fleet_vehicles v ON v.id=f.vehicle_id WHERE f.company_id=$1 ${o.vehicleId ? "AND f.vehicle_id=$2" : ""} ORDER BY f.vehicle_id, f.odometer`, o.vehicleId ? [C, o.vehicleId] : [C]);
  const byV = new Map<string, any[]>(); for (const f of all) { const l = byV.get(f.vehicleId) || []; l.push(f); byV.set(f.vehicleId, l); }
  const rows: any[] = [], vehicles: any[] = [];
  for (const [vid, fills] of byV) {
    const c = consumption(fills), inP = c.rows.filter((r) => ds(r.date) >= from && ds(r.date) <= to);
    if (!inP.length) continue;
    const cp = consumption(inP); // for the period's own average
    const liters = r2(inP.reduce((s, r) => s + num(r.liters), 0)), amount = r2(inP.reduce((s, r) => s + num(r.amount), 0));
    const dist = km(Math.max(...inP.map((r) => num(r.odometer))) - Math.min(...inP.map((r) => num(r.odometer))));
    const avg = c.kmPerLiter;
    for (const r of inP) rows.push({ id: r.id, vehicleId: vid, vehicle: r.vehicle, plate: r.plate, date: ds(r.date), odometer: km(r.odometer), liters: num(r.liters), amount: num(r.amount), pricePerLiter: num(r.liters) ? r2(num(r.amount) / num(r.liters)) : 0, fullTank: r.fullTank, station: r.station, driverName: r.driverName, expenseId: r.expenseId,
      distance: r.distance, kmPerLiter: r.kmPerLiter, per100: r.per100, abnormal: r.kmPerLiter !== null && avg !== null && r.kmPerLiter < avg * 0.75 });
    vehicles.push({ vehicleId: vid, vehicle: fills[0].vehicle, plate: fills[0].plate, code: fills[0].code, fills: inP.length, liters, amount, distance: dist, kmPerLiter: cp.kmPerLiter ?? avg, per100: cp.per100, costPerKm: dist > 0 ? r2(amount / dist) : null, lifetimeKmPerLiter: avg });
  }
  rows.sort((a, b) => b.date.localeCompare(a.date) || b.odometer - a.odometer);
  const tot = vehicles.reduce((s, v) => ({ liters: r2(s.liters + v.liters), amount: r2(s.amount + v.amount), distance: r2(s.distance + v.distance) }), { liters: 0, amount: 0, distance: 0 });
  return { from, to, rows, vehicles: vehicles.sort((a, b) => b.amount - a.amount), total: { ...tot, fills: rows.length, costPerKm: tot.distance > 0 ? r2(tot.amount / tot.distance) : null, pricePerLiter: tot.liters > 0 ? r2(tot.amount / tot.liters) : null } };
}

// ───────────────────────── trips ─────────────────────────
const shapeTrip = (r: any) => ({ id: r.id, number: r.number, vehicleId: r.vehicleId, vehicle: r.vehicle, plate: r.plate, driverName: r.driverName, date: ds(r.date), returnDate: ds(r.returnDate) || null, origin: r.origin, destination: r.destination, purpose: r.purpose, odoStart: r.odoStart === null ? null : km(r.odoStart), odoEnd: r.odoEnd === null ? null : km(r.odoEnd), distance: r.odoEnd !== null && r.odoStart !== null ? km(num(r.odoEnd) - num(r.odoStart)) : null, status: r.status, costCenterId: r.costCenterId, notes: r.notes });
const TRIP_SQL = `SELECT r.*, v.name vehicle, v.plate FROM fleet_trips r JOIN fleet_vehicles v ON v.id=r.vehicle_id`;
export async function listTrips(t: Db, C: string, o: { vehicleId?: string; status?: string; from?: string; to?: string } = {}) {
  const args: any[] = [C]; let w = "";
  if (o.vehicleId) { args.push(o.vehicleId); w += ` AND r.vehicle_id=$${args.length}`; }
  if (o.status) { args.push(o.status); w += ` AND r.status=$${args.length}`; }
  if (isDate(o.from)) { args.push(o.from); w += ` AND r.date >= $${args.length}`; }
  if (isDate(o.to)) { args.push(o.to); w += ` AND r.date <= $${args.length}`; }
  return (await t.rows(`${TRIP_SQL} WHERE r.company_id=$1${w} ORDER BY (r.status='OPEN') DESC, r.date DESC, r.number DESC LIMIT 600`, args)).map(shapeTrip);
}
export async function startTrip(t: Db, C: string, user: string, b: any, o: { isDemo?: boolean } = {}) {
  const v = await vehicle(t, C, b.vehicleId, true);
  if (v.status !== "ACTIVE") throw conflict(`المركبة ${VEHICLE_STATUS[v.status]} — لا تخرج في رحلة`);
  if (await t.maybe(`SELECT 1 FROM fleet_trips WHERE vehicle_id=$1 AND status='OPEN'`, [v.id])) throw conflict("المركبة في رحلة لم تُقفل بعد");
  const date = isDate(b.date) ? b.date : today(), dest = text(b.destination, 160); if (!dest) throw bad("الوجهة مطلوبة");
  const odo = b.odoStart !== undefined && b.odoStart !== "" && b.odoStart !== null ? km(b.odoStart) : km(v.odometer);
  if (odo < num(v.odometer) && !o.isDemo) throw bad(`عدّاد البداية أقل من عدّاد المركبة (${km(v.odometer)})`);
  if (b.costCenterId) await t.one(`SELECT id FROM cost_centers WHERE id=$1 AND company_id=$2`, [b.costCenterId, C], "مركز التكلفة غير موجود");
  const number = await nextNumber(t, C, "TR", date, 4);
  const row = await t.insert("fleet_trips", { companyId: C, number, vehicleId: v.id, driverName: text(b.driverName, 120) || v.driverName, date, origin: text(b.origin, 160), destination: dest, purpose: text(b.purpose, 300), odoStart: odo, costCenterId: b.costCenterId || v.costCenterId || null, notes: text(b.notes, 500), isDemo: !!o.isDemo });
  await setOdometer(t, C, v, odo, date, `رحلة ${number}`);
  return shapeTrip(await t.one(`${TRIP_SQL} WHERE r.id=$1`, [row.id]));
}
export async function closeTrip(t: Db, C: string, id: string, b: any) {
  const r = await t.one(`SELECT * FROM fleet_trips WHERE id=$1 AND company_id=$2 FOR UPDATE`, [id, C], "الرحلة غير موجودة");
  if (r.status !== "OPEN") throw conflict("الرحلة مقفلة");
  if (b.cancel) { await t.update("fleet_trips", { id, companyId: C }, { status: "CANCELLED" }); return shapeTrip(await t.one(`${TRIP_SQL} WHERE r.id=$1`, [id])); }
  const odo = km(b.odoEnd); if (!(odo >= num(r.odoStart))) throw bad(`عدّاد العودة يجب ألا يقل عن عدّاد البداية (${km(r.odoStart)})`);
  const back = isDate(b.returnDate) ? b.returnDate : today(); if (back < ds(r.date)) throw bad("تاريخ العودة قبل تاريخ الخروج");
  await t.update("fleet_trips", { id, companyId: C }, { status: "DONE", odoEnd: odo, returnDate: back, notes: text(b.notes, 500) ?? r.notes });
  await setOdometer(t, C, await vehicle(t, C, r.vehicleId, true), odo, back, `عودة الرحلة ${r.number}`);
  return shapeTrip(await t.one(`${TRIP_SQL} WHERE r.id=$1`, [id]));
}

// ───────────────────────── violations and accidents ─────────────────────────
const shapeInc = (i: any) => ({ employeeId: i.employeeId || null, loanId: i.loanId || null, id: i.id, vehicleId: i.vehicleId, vehicle: i.vehicle, plate: i.plate, kind: i.kind, kindAr: INCIDENT_KINDS[i.kind], date: ds(i.date), reference: i.reference, description: i.description, place: i.place, driverName: i.driverName, amount: num(i.amount), borneBy: i.borneBy, borneByAr: BORNE[i.borneBy], status: i.status, statusAr: INCIDENT_STATUS[i.status], paidDate: ds(i.paidDate) || null, expenseId: i.expenseId, notes: i.notes });
const INC_SQL = `SELECT i.*, v.name vehicle, v.plate FROM fleet_incidents i JOIN fleet_vehicles v ON v.id=i.vehicle_id`;
export async function listIncidents(t: Db, C: string, o: { vehicleId?: string; kind?: string; status?: string } = {}) {
  const args: any[] = [C]; let w = "";
  if (o.vehicleId) { args.push(o.vehicleId); w += ` AND i.vehicle_id=$${args.length}`; }
  if (o.kind) { args.push(o.kind); w += ` AND i.kind=$${args.length}`; }
  if (o.status) { args.push(o.status); w += ` AND i.status=$${args.length}`; }
  return (await t.rows(`${INC_SQL} WHERE i.company_id=$1${w} ORDER BY (i.status='OPEN') DESC, i.date DESC LIMIT 600`, args)).map(shapeInc);
}
export async function saveIncident(t: Db, C: string, b: any, id?: string, o: { isDemo?: boolean } = {}) {
  const v = await vehicle(t, C, b.vehicleId);
  if (!INCIDENT_KINDS[b.kind]) throw bad("النوع غير معروف"); if (!isDate(b.date) || b.date > today()) throw bad("التاريخ غير صحيح");
  const borne = b.borneBy || "COMPANY"; if (!BORNE[borne]) throw bad("حدد من يتحمل المبلغ");
  const amount = r2(num(b.amount)); if (amount < 0) throw bad("المبلغ لا يكون سالباً");
  // who was driving that day, when the form leaves it empty
  const drv = text(b.driverName, 120) || (await t.maybe(`SELECT driver_name FROM fleet_assignments WHERE vehicle_id=$1 AND from_date <= $2 AND (to_date IS NULL OR to_date >= $2) ORDER BY from_date DESC LIMIT 1`, [v.id, b.date]))?.driverName || v.driverName;
  // 3.70.0: the employee who was driving — chosen, or the one assigned that day, or the vehicle's — so a fine he bears reaches his payroll
  let employeeId: string | null = b.employeeId && /^[0-9a-f-]{36}$/i.test(b.employeeId) ? (await t.one(`SELECT id FROM employees WHERE id=$1 AND company_id=$2`, [b.employeeId, C], "الموظف غير موجود")).id : null;
  if (!employeeId) employeeId = (await t.maybe(`SELECT employee_id FROM fleet_assignments WHERE vehicle_id=$1 AND from_date <= $2 AND (to_date IS NULL OR to_date >= $2) AND employee_id IS NOT NULL ORDER BY from_date DESC LIMIT 1`, [v.id, b.date]))?.employeeId || (v.employeeId && (!text(b.driverName, 120) || text(b.driverName, 120) === v.driverName) ? v.employeeId : null);
  const row: any = { vehicleId: v.id, kind: b.kind, date: b.date, reference: text(b.reference, 60), description: text(b.description, 500), place: text(b.place, 160), driverName: drv, employeeId, amount, borneBy: borne, notes: text(b.notes, 500) };
  if (id) { const cur = await t.one(`SELECT * FROM fleet_incidents WHERE id=$1 AND company_id=$2`, [id, C], "غير موجود"); if (cur.expenseId || cur.loanId) throw conflict("سُدّدت وقُيّدت — ألغِ السداد أولاً"); if (b.status && INCIDENT_STATUS[b.status] && b.status !== "PAID") row.status = b.status; await t.update("fleet_incidents", { id, companyId: C }, row); }
  else id = (await t.insert("fleet_incidents", { companyId: C, ...row, isDemo: !!o.isDemo })).id;
  return shapeInc(await t.one(`${INC_SQL} WHERE i.id=$1`, [id]));
}
/** Settles it. What the establishment bears and pays from one of its accounts becomes an expense; the rest is only marked paid. */
export async function payIncident(t: Db, C: string, user: string, id: string, b: any) {
  const i = await t.one(`SELECT * FROM fleet_incidents WHERE id=$1 AND company_id=$2 FOR UPDATE`, [id, C], "غير موجود");
  if (i.status === "PAID") throw conflict("مسددة مسبقاً");
  const date = isDate(b.date) ? b.date : today(), v = await vehicle(t, C, i.vehicleId);
  let expenseId: string | null = null;
  if (i.borneBy === "COMPANY" && num(i.amount) > 0 && b.payAccountId) {
    const acc = await fleetAccounts(t, C);
    expenseId = await expense(t, C, user, v, { accountId: i.kind === "VIOLATION" ? acc.fines : await maint.maintAccount(t, C), date, amount: num(i.amount), description: `${INCIDENT_KINDS[i.kind]} ${i.reference || ""} — ${v.name} (${v.plate})`.replace(/\s+/g, " "), payAccountId: b.payAccountId, taxCode: i.kind === "VIOLATION" ? "O" : b.taxCode || "S", isDemo: i.isDemo });
  }
  // 3.70.0: a fine the driver bears, paid by the establishment, is an advance to him (Dr employee advances / Cr cash),
  // recovered from his salary in instalments by the payroll — the way any employee advance is
  let loanId: string | null = null;
  if (i.borneBy === "DRIVER" && num(i.amount) > 0 && b.payAccountId) {
    if (!i.employeeId) throw bad("المخالفة على السائق وليس له ملف موظف — اختر الموظف في المخالفة أولاً، أو سجّل سدادها بلا حساب دفع");
    const loan = await createLoan(t, C, user, { employeeId: i.employeeId, amount: num(i.amount), installment: num(b.installment) > 0 ? num(b.installment) : num(i.amount), accountId: b.payAccountId, date, isDemo: !!i.isDemo,
      notes: `${INCIDENT_KINDS[i.kind]} ${i.reference || ""} — ${v.name} (${v.plate}) — يتحملها السائق وتُخصم من راتبه`.replace(/\s+/g, " ") });
    loanId = loan.id;
  }
  await t.update("fleet_incidents", { id, companyId: C }, { status: "PAID", paidDate: date, expenseId, loanId });
  return shapeInc(await t.one(`${INC_SQL} WHERE i.id=$1`, [id]));
}
export async function unpayIncident(t: Db, C: string, user: string, id: string) {
  const i = await t.one(`SELECT * FROM fleet_incidents WHERE id=$1 AND company_id=$2 FOR UPDATE`, [id, C], "غير موجود");
  if (i.status !== "PAID") throw conflict("ليست مسددة");
  if (i.expenseId) await cancelExpense(t, C, user, i.expenseId);
  if (i.loanId) await cancelLoan(t, C, user, i.loanId);
  await t.update("fleet_incidents", { id, companyId: C }, { status: "OPEN", paidDate: null, expenseId: null, loanId: null });
  return { ok: true };
}
export async function deleteIncident(t: Db, C: string, id: string) {
  const i = await t.one(`SELECT * FROM fleet_incidents WHERE id=$1 AND company_id=$2`, [id, C], "غير موجود");
  if (i.expenseId || i.loanId) throw conflict("سُدّدت وقُيّدت — ألغِ السداد أولاً");
  await t.exec(`DELETE FROM fleet_incidents WHERE id=$1`, [id]);
  return { ok: true };
}

// ───────────────────────── what a vehicle costs ─────────────────────────
/** Costs of a period per vehicle: fuel, maintenance, papers, fines the establishment bore, depreciation — and per kilometre. */
async function costs(t: Db, C: string, from: string, to: string, vehicleId?: string) {
  const vs = await t.rows(`${VEH_SQL} WHERE v.company_id=$1 ${vehicleId ? "AND v.id=$2" : ""}`, vehicleId ? [C, vehicleId] : [C]);
  const args = [C, from, to];
  const fuel = await t.rows(`SELECT vehicle_id, COALESCE(SUM(amount),0) a, COALESCE(SUM(liters),0) l, MIN(odometer) lo, MAX(odometer) hi FROM fleet_fuel WHERE company_id=$1 AND date BETWEEN $2 AND $3 GROUP BY 1`, args);
  const docs = await t.rows(`SELECT vehicle_id, COALESCE(SUM(cost),0) a FROM fleet_documents WHERE company_id=$1 AND COALESCE(issue_date, created_at::date) BETWEEN $2 AND $3 GROUP BY 1`, args);
  const fines = await t.rows(`SELECT vehicle_id, COALESCE(SUM(amount) FILTER (WHERE borne_by='COMPANY'),0) a, COUNT(*) FILTER (WHERE kind='VIOLATION')::int violations, COUNT(*) FILTER (WHERE kind='ACCIDENT')::int accidents FROM fleet_incidents WHERE company_id=$1 AND date BETWEEN $2 AND $3 GROUP BY 1`, args);
  const wo = await t.rows(`SELECT a.vehicle_id, COALESCE(SUM(o.parts_cost+o.labor_cost+o.external_cost),0) a, COUNT(*)::int n FROM maint_orders o JOIN maint_assets a ON a.id=o.asset_id WHERE o.company_id=$1 AND a.vehicle_id IS NOT NULL AND o.status <> 'CANCELLED' AND o.reported_at::date BETWEEN $2 AND $3 GROUP BY 1`, args);
  const dep = await t.rows(`SELECT v.id vehicle_id, COALESCE(SUM(d.amount),0) a FROM fleet_vehicles v JOIN asset_depreciations d ON d.asset_id=v.fixed_asset_id WHERE v.company_id=$1 AND d.period_end BETWEEN $2 AND $3 GROUP BY 1`, args);
  const trips = await t.rows(`SELECT vehicle_id, COALESCE(SUM(odo_end - odo_start),0) d, COUNT(*)::int n FROM fleet_trips WHERE company_id=$1 AND status='DONE' AND date BETWEEN $2 AND $3 GROUP BY 1`, args);
  const meters = await t.rows(`SELECT a.vehicle_id, MIN(m.reading) lo, MAX(m.reading) hi FROM maint_meter_logs m JOIN maint_assets a ON a.id=m.asset_id WHERE m.company_id=$1 AND a.vehicle_id IS NOT NULL AND m.date BETWEEN $2 AND $3 GROUP BY 1`, args);
  const pick = (l: any[], id: string) => l.find((x: any) => x.vehicleId === id);
  return vs.map((v: any) => {
    const f = pick(fuel, v.id), m = pick(meters, v.id), tr = pick(trips, v.id), inc = pick(fines, v.id);
    // the distance of the period: the widest span of readings recorded in it
    const lo = Math.min(...[f?.lo, m?.lo].filter((x) => x !== undefined && x !== null).map(num)), hi = Math.max(...[f?.hi, m?.hi].filter((x) => x !== undefined && x !== null).map(num));
    const distance = isFinite(lo) && isFinite(hi) ? km(hi - lo) : 0;
    const c = { fuel: r2(num(f?.a)), maintenance: r2(num(pick(wo, v.id)?.a)), papers: r2(num(pick(docs, v.id)?.a)), fines: r2(num(inc?.a)), depreciation: r2(num(pick(dep, v.id)?.a)) };
    const total = r2(c.fuel + c.maintenance + c.papers + c.fines + c.depreciation);
    return { ...shapeVehicle(v), ...c, total, running: r2(c.fuel + c.maintenance), distance, liters: r2(num(f?.l)), tripsDone: tr?.n || 0, tripsDistance: km(tr?.d), orders: pick(wo, v.id)?.n || 0, violations: inc?.violations || 0, accidents: inc?.accidents || 0, costPerKm: distance > 0 ? r2(total / distance) : null, runningPerKm: distance > 0 ? r2((c.fuel + c.maintenance) / distance) : null };
  });
}
export async function vehicleCard(t: Db, C: string, id: string, o: { from?: string; to?: string } = {}) {
  const to = isDate(o.to) ? o.to! : today(), from = isDate(o.from) ? o.from! : `${to.slice(0, 4)}-01-01`;
  const v = await t.one(`${VEH_SQL} WHERE v.id=$1 AND v.company_id=$2`, [id, C], "المركبة غير موجودة");
  const docs = await t.rows(`SELECT * FROM fleet_documents WHERE vehicle_id=$1 ORDER BY expiry_date DESC`, [id]);
  const fills = consumption(await t.rows(`SELECT * FROM fleet_fuel WHERE vehicle_id=$1`, [id]));
  const card = v.maintAssetId ? await maint.assetCard(t, C, v.maintAssetId) : null;
  return { ...shapeVehicle(v), from, to, types: VEHICLE_TYPES, docKinds: DOC_KINDS,
    papers: papers(docs, ds(v.driverLicenseEnd) || null),
    documents: docs.map((d: any) => ({ id: d.id, kind: d.kind, kindAr: DOC_KINDS[d.kind] || d.kind, number: d.number, issuer: d.issuer, issueDate: ds(d.issueDate) || null, expiryDate: ds(d.expiryDate), cost: num(d.cost), expenseId: d.expenseId, notes: d.notes })),
    fuel: fills.rows.sort((a, b) => num(b.odometer) - num(a.odometer)).slice(0, 60).map((r) => ({ id: r.id, date: ds(r.date), odometer: km(r.odometer), liters: num(r.liters), amount: num(r.amount), fullTank: r.fullTank, station: r.station, distance: r.distance, kmPerLiter: r.kmPerLiter, per100: r.per100, expenseId: r.expenseId })),
    kmPerLiter: fills.kmPerLiter, per100: fills.per100,
    trips: await listTrips(t, C, { vehicleId: id }), incidents: await listIncidents(t, C, { vehicleId: id }),
    assignments: (await t.rows(`SELECT * FROM fleet_assignments WHERE vehicle_id=$1 ORDER BY from_date DESC, created_at DESC`, [id])).map((a: any) => ({ id: a.id, driverName: a.driverName, fromDate: ds(a.fromDate), toDate: ds(a.toDate) || null, odoFrom: a.odoFrom === null ? null : km(a.odoFrom), odoTo: a.odoTo === null ? null : km(a.odoTo), distance: a.odoTo !== null && a.odoFrom !== null ? km(num(a.odoTo) - num(a.odoFrom)) : null })),
    plans: card?.plans || [], orders: (card?.orders || []).slice(0, 40), reliability: card?.reliability || null,
    cost: (await costs(t, C, from, to, id))[0] };
}
export async function dashboard(t: Db, C: string, o: { from?: string; to?: string } = {}) {
  const to = isDate(o.to) ? o.to! : today(), from = isDate(o.from) ? o.from! : to.slice(0, 8) + "01";
  if (from > to) throw bad("الفترة غير صحيحة");
  const rows = (await costs(t, C, from, to)).filter((v) => v.status !== "SOLD" || v.total > 0);
  const d = await documents(t, C, { within: 30 });
  const sum = (k: string) => r2(rows.reduce((s: number, v: any) => s + num(v[k]), 0));
  const distance = sum("distance"), total = sum("total");
  const months: any[] = [];
  for (let i = 5; i >= 0; i--) {
    const m = new Date(to.slice(0, 8) + "01T00:00:00Z"); m.setUTCMonth(m.getUTCMonth() - i); const k = m.toISOString().slice(0, 7), a = `${k}-01`, b = new Date(Date.UTC(m.getUTCFullYear(), m.getUTCMonth() + 1, 0)).toISOString().slice(0, 10);
    const f = await t.one(`SELECT COALESCE(SUM(amount),0) a, COALESCE(SUM(liters),0) l FROM fleet_fuel WHERE company_id=$1 AND date BETWEEN $2 AND $3`, [C, a, b]);
    const w = await t.one(`SELECT COALESCE(SUM(o.parts_cost+o.labor_cost+o.external_cost),0) a FROM maint_orders o JOIN maint_assets x ON x.id=o.asset_id WHERE o.company_id=$1 AND x.vehicle_id IS NOT NULL AND o.status <> 'CANCELLED' AND o.reported_at::date BETWEEN $2 AND $3`, [C, a, b]);
    months.push({ month: k, fuel: r2(num(f.a)), liters: r2(num(f.l)), maintenance: r2(num(w.a)) });
  }
  const live = rows.filter((v) => v.status !== "SOLD");
  return { from, to, statuses: VEHICLE_STATUS,
    kpis: { vehicles: live.length, active: live.filter((v) => v.status === "ACTIVE").length, inMaintenance: live.filter((v) => v.status === "IN_MAINTENANCE").length, stopped: live.filter((v) => v.status === "OUT_OF_SERVICE").length,
      fuel: sum("fuel"), liters: sum("liters"), maintenance: sum("maintenance"), papers: sum("papers"), fines: sum("fines"), depreciation: sum("depreciation"), total, distance, costPerKm: distance > 0 ? r2(total / distance) : null, runningPerKm: distance > 0 ? r2((sum("fuel") + sum("maintenance")) / distance) : null,
      violations: rows.reduce((s, v) => s + v.violations, 0), accidents: rows.reduce((s, v) => s + v.accidents, 0), papersExpired: d.counts.expired, papersSoon: d.counts.soon, papersMissing: d.counts.missing,
      openTrips: (await t.one(`SELECT COUNT(*)::int n FROM fleet_trips WHERE company_id=$1 AND status='OPEN'`, [C])).n, openFines: num((await t.one(`SELECT COALESCE(SUM(amount),0) a FROM fleet_incidents WHERE company_id=$1 AND status='OPEN' AND kind='VIOLATION'`, [C])).a) },
    vehicles: rows.sort((a, b) => b.total - a.total), papers: d.rows.filter((r: any) => r.state !== "OK").slice(0, 12), months };
}
/** For «needs your attention». */
export async function fleetAlerts(t: Db, C: string) {
  const d = await documents(t, C, { within: 30 });
  const fines = await t.one(`SELECT COUNT(*)::int n FROM fleet_incidents WHERE company_id=$1 AND status='OPEN' AND kind='VIOLATION' AND date < CURRENT_DATE - 15`, [C]);
  return { expired: d.counts.expired, soon: d.counts.soon, oldFines: fines.n as number };
}
