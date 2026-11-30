/**
 * 3.68.0 worked example for maintenance and the fleet, flagged as sample data so «حذف البيانات التجريبية» removes it:
 *  • the register — a standby generator and a forklift (metered in hours), the showroom's air conditioning, the
 *    warehouse building and its fire system;
 *  • plans by time and by meter, some due, one overdue;
 *  • work orders in every state — a breakdown closed with parts, labour and a workshop's invoice, a planned service,
 *    an urgent breakdown still open, a report waiting for approval;
 *  • two vehicles with their papers (one ending soon, one expired), fuel fills, trips, violations and a service by
 *    kilometres that has come due.
 */
import { Db } from "../db/pool";
import { conflict, today, addDays } from "../lib/core";
import { saveDraft, postInvoice } from "./invoices";
import { BASE } from "./currency";
import { listCategories } from "./assets";
import * as mt from "./maintenance";
import * as fl from "./fleet";

export async function seedMaintenanceExample(t: Db, company: any, user: string) {
  const C = company.id;
  if (await t.maybe(`SELECT 1 FROM maint_assets WHERE company_id=$1 AND code='MX-GEN'`, [C])) throw conflict("مثال الصيانة والأسطول محمَّل من قبل");
  const eg = BASE === "EGP", D = { isDemo: true }, td = today();
  const at = (days: number, hour: number) => new Date(`${addDays(td, days)}T${String(hour).padStart(2, "0")}:00:00Z`).toISOString();
  const cash = (await t.one(`SELECT id FROM accounts WHERE company_id=$1 AND system_key IN ('BANK','CASH') AND NOT is_group ORDER BY system_key='BANK' DESC LIMIT 1`, [C])).id;
  const wh = (await t.one(`SELECT id FROM warehouses WHERE company_id=$1 AND is_active ORDER BY is_default DESC LIMIT 1`, [C])).id;

  // the asset classes, and the sample assets filed under them where their free-text class says so
  await listCategories(t, C);
  await t.exec(`UPDATE fixed_assets f SET category_id = c.id FROM asset_categories c WHERE f.company_id=$1 AND c.company_id=$1 AND f.is_demo AND f.category_id IS NULL AND COALESCE(f.category,'') <> ''
    AND c.name LIKE '%' || left(split_part(f.category, ' ', 1), 4) || '%'`, [C]);

  // spare parts on the shelf
  const sup = await t.insert("partners", { companyId: C, code: "MX-SUP", name: "مؤسسة قطع الغيار الصناعية (مثال)", isSupplier: true, isCustomer: false, kind: "COMPANY", vatNumber: eg ? "200000004" : "300000000000003", street: "طريق الخرج", buildingNo: "3310", district: "الصناعية", city: eg ? "القاهرة" : "الرياض", postalCode: "14332", phone: "0551239876", isDemo: true });
  const mk = (sku: string, name: string, unit: string, price: number) => t.insert("products", { companyId: C, sku, name, type: "STOCK", unit, salePrice: 0, purchasePrice: price, taxCode: "S", isActive: true, isDemo: true });
  const oil = await mk("MX-OIL", "زيت محرك 15W40 (مثال)", "لتر", 22), flt = await mk("MX-FLT", "فلتر زيت (مثال)", "حبة", 35), afl = await mk("MX-AFL", "فلتر هواء مكيف (مثال)", "حبة", 28), hose = await mk("MX-HOS", "خرطوم هيدروليك (مثال)", "حبة", 140);
  const buy = await saveDraft(t, company, user, { direction: "PURCHASE", kind: "INVOICE", date: addDays(td, -45), partnerId: sup.id, supplierRef: "MX-7001", isDemo: true,
    lines: [[oil, 60, 22], [flt, 12, 35], [afl, 20, 28], [hose, 4, 140]].map(([p, q, pr]: any) => ({ productId: p.id, qty: q, unitPrice: pr, taxCode: "S" })) } as any);
  await postInvoice(t, company, buy.id, user);
  for (const [p, min, max, bin] of [[oil, 20, 80, "ص-01"], [flt, 4, 16, "ص-02"], [afl, 6, 24, "ص-03"], [hose, 6, 10, "ص-04"]] as any[]) await t.exec(`INSERT INTO warehouse_levels(company_id, warehouse_id, product_id, min_qty, max_qty, bin) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING`, [C, wh, p.id, min, max, bin]);

  // ── the register ──
  const gen = await mt.saveAsset(t, C, { code: "MX-GEN", name: "مولد كهرباء احتياطي 100 ك.ف.أ (مثال)", kind: "EQUIPMENT", category: "كهرباء", location: "غرفة الكهرباء", criticality: "A", meterUnit: "HOURS", meter: 1240, manufacturer: "Perkins", model: "1104A", serialNo: "PK-88213", purchaseDate: addDays(td, -700), warrantyEnd: addDays(td, 30) }, undefined, D);
  const ac = await mt.saveAsset(t, C, { code: "MX-AC", name: "تكييف مركزي — صالة العرض (مثال)", kind: "FACILITY", category: "تكييف", location: "صالة العرض", criticality: "B", manufacturer: "Carrier", purchaseDate: addDays(td, -1100) }, undefined, D);
  const bld = await mt.saveAsset(t, C, { code: "MX-BLD", name: "مبنى المستودع الرئيسي (مثال)", kind: "BUILDING", location: "المنطقة الصناعية", criticality: "C" }, undefined, D);
  const fire = await mt.saveAsset(t, C, { code: "MX-FIR", name: "نظام الإنذار والإطفاء (مثال)", kind: "FACILITY", category: "سلامة", parentId: bld.id, location: "المستودع الرئيسي", criticality: "A" }, undefined, D);
  const frk = await mt.saveAsset(t, C, { code: "MX-FRK", name: "رافعة شوكية 3 طن (مثال)", kind: "EQUIPMENT", category: "مناولة", location: "ساحة التحميل", criticality: "B", meterUnit: "HOURS", meter: 3410, manufacturer: "Toyota", model: "8FD30" }, undefined, D);

  // ── plans ──
  await mt.savePlan(t, C, { assetId: gen.id, title: "تغيير زيت وفلاتر المولد", kind: "PREVENTIVE", basis: "METER", everyMeter: 250, lastDoneMeter: 1000, leadMeter: 20, assignedTo: "فني الكهرباء", estMinutes: 120, estCost: 450, checklist: ["تصريف الزيت القديم", "تغيير فلتر الزيت", "تعبئة زيت 15W40", "فحص مستوى سائل التبريد", "تشغيل تجريبي 10 دقائق"] }, undefined, D);
  await mt.savePlan(t, C, { assetId: ac.id, title: "تنظيف فلاتر التكييف", kind: "CLEANING", basis: "TIME", everyDays: 30, lastDoneDate: addDays(td, -26), leadDays: 7, assignedTo: "فني التكييف", estMinutes: 60, checklist: ["فك الفلاتر وغسلها", "فحص تصريف الماء", "قياس درجة الهواء الخارج"] }, undefined, D);
  await mt.savePlan(t, C, { assetId: fire.id, title: "فحص طفايات الحريق وأجهزة الإنذار", kind: "INSPECTION", basis: "TIME", everyDays: 180, lastDoneDate: addDays(td, -100), leadDays: 14, checklist: ["ضغط الطفايات وتاريخ صلاحيتها", "اختبار لوحة الإنذار", "مخارج الطوارئ سالكة"] }, undefined, D);
  await mt.savePlan(t, C, { assetId: frk.id, title: "تشحيم السلاسل وفحص الإطارات", kind: "LUBRICATION", basis: "TIME", everyDays: 14, lastDoneDate: addDays(td, -20), leadDays: 2, assignedTo: "فني المعدات" }, undefined, D);

  // ── a breakdown closed twelve days ago: the showroom's air conditioning stood still six hours ──
  const o1 = await mt.createOrder(t, C, user, { assetId: ac.id, type: "CORRECTIVE", priority: "HIGH", title: "المكيف لا يبرّد", description: "ارتفاع حرارة صالة العرض — تسريب فريون من الوحدة الخارجية", stopped: true, failureAt: at(-12, 6), reportedAt: at(-12, 6), reportedBy: "مشرف المعرض", date: addDays(td, -12) }, D);
  await mt.orderAction(t, C, user, o1.id, "start", { at: at(-12, 7), assignedTo: "فني التكييف" });
  await mt.issueParts(t, C, user, o1.id, { warehouseId: wh, date: addDays(td, -12), lines: [{ productId: afl.id, qty: 2 }] });
  await mt.saveLabor(t, C, o1.id, { name: "فني التكييف", hours: 3, rate: 45, date: addDays(td, -12) });
  await mt.addExternal(t, C, user, o1.id, { payee: "مؤسسة التبريد الحديث", description: "لحام التسريب وتعبئة فريون", amount: 650, taxCode: "S", payAccountId: cash, date: addDays(td, -12) });
  await mt.completeOrder(t, C, user, o1.id, { finishedAt: at(-12, 12), resolution: "لحام موضع التسريب، تعبئة الفريون وتغيير فلترين", failureCode: "MECHANICAL", rootCause: "تآكل وصلة النحاس — تُفحص الوصلات مع التنظيف الشهري" });
  // ── a planned service of the generator five weeks ago ──
  const o2 = await mt.createOrder(t, C, user, { assetId: gen.id, type: "PREVENTIVE", title: "صيانة 1000 ساعة للمولد", reportedAt: at(-35, 5), date: addDays(td, -35), dueDate: addDays(td, -34), assignedTo: "فني الكهرباء", checklist: ["تغيير الزيت", "تغيير فلتر الزيت", "فحص البطارية", "تشغيل تجريبي"] }, D);
  await mt.orderAction(t, C, user, o2.id, "start", { at: at(-35, 6) });
  await mt.issueParts(t, C, user, o2.id, { warehouseId: wh, date: addDays(td, -35), lines: [{ productId: oil.id, qty: 8 }, { productId: flt.id, qty: 1 }] });
  await mt.saveLabor(t, C, o2.id, { name: "فني الكهرباء", hours: 2, rate: 45, date: addDays(td, -35) });
  await mt.completeOrder(t, C, user, o2.id, { finishedAt: at(-35, 8), resolution: "تغيير الزيت والفلتر وفحص البطارية — المولد يعمل طبيعياً", checklist: ["تغيير الزيت", "تغيير فلتر الزيت", "فحص البطارية", "تشغيل تجريبي"].map((x) => ({ text: x, done: true })) });
  // ── an urgent breakdown still open: the forklift has leaked hydraulic oil since yesterday ──
  const o3 = await mt.createOrder(t, C, user, { assetId: frk.id, type: "EMERGENCY", priority: "URGENT", title: "تسريب زيت هيدروليك من الرافعة", description: "الرافعة لا ترفع الحمولة — بقعة زيت تحت الأسطوانة", stopped: true, failureAt: at(-1, 5), reportedAt: at(-1, 5), reportedBy: "أمين المستودع", dueDate: td }, D);
  await mt.orderAction(t, C, user, o3.id, "start", { at: at(-1, 7), assignedTo: "فني المعدات" });
  await mt.issueParts(t, C, user, o3.id, { warehouseId: wh, date: addDays(td, -1), lines: [{ productId: hose.id, qty: 1 }] });
  // ── a report waiting for the supervisor ──
  await mt.createOrder(t, C, user, { assetId: bld.id, type: "CORRECTIVE", title: "تسرب ماء من سقف المستودع", description: "بقعة رطوبة فوق الرف 4 بعد المطر", reportedBy: "أمين المستودع" }, { isDemo: true, request: true });

  // ── the fleet ──
  const price = eg ? 17.5 : 1.66, pr = (l: number) => Math.round(l * price * 100) / 100;
  const car = await t.maybe(`SELECT id FROM fixed_assets WHERE company_id=$1 AND is_demo AND status <> 'DISPOSED' AND (name LIKE '%سيار%' OR category LIKE '%سيار%') ORDER BY code LIMIT 1`, [C]);
  const v1 = await fl.saveVehicle(t, C, user, { plate: eg ? "ق ص ع 4821" : "ح ك ل 4821", make: "تويوتا", model: "هايلكس", year: 2023, type: "PICKUP", color: "أبيض", vin: "MR0FB8CD5P0412345", fuelType: "DIESEL", tankLiters: 80, odometer: 38000, ownership: "OWNED", purchaseDate: addDays(td, -520), purchasePrice: eg ? 1450000 : 128000,
    driverName: "ماجد العتيبي (مثال)", driverPhone: "0553334455", driverLicense: "DL-442190", driverLicenseEnd: addDays(td, 21), fixedAssetId: car?.id || null, assignedFrom: addDays(td, -200) }, undefined, D);
  const v2 = await fl.saveVehicle(t, C, user, { plate: eg ? "س ط ر 2290" : "د ر ص 2290", make: "هيونداي", model: "إلنترا", year: 2022, type: "CAR", color: "فضي", fuelType: "PETROL_91", tankLiters: 50, odometer: 67300, ownership: "OWNED", purchaseDate: addDays(td, -900), driverName: "سعيد القحطاني (مثال)", driverLicenseEnd: addDays(td, 400), assignedFrom: addDays(td, -400) }, undefined, D);
  await fl.saveDocument(t, C, user, { vehicleId: v1.id, kind: "REGISTRATION", number: "RG-778120", issuer: eg ? "إدارة المرور" : "المرور", issueDate: addDays(td, -357), expiryDate: addDays(td, 8) }, D);
  await fl.saveDocument(t, C, user, { vehicleId: v1.id, kind: "INSURANCE", number: "POL-90211", issuer: eg ? "مصر للتأمين" : "التعاونية للتأمين", issueDate: addDays(td, -200), expiryDate: addDays(td, 165), cost: eg ? 18500 : 2300, payAccountId: cash }, D);
  await fl.saveDocument(t, C, user, { vehicleId: v1.id, kind: "INSPECTION", number: "FH-33180", issuer: eg ? "الفحص الفني" : "الفحص الفني الدوري", issueDate: addDays(td, -368), expiryDate: addDays(td, -3) }, D);
  for (const [k, n, e] of [["REGISTRATION", "RG-551902", 240], ["INSURANCE", "POL-77410", 120], ["INSPECTION", "FH-21077", 300]] as any[]) await fl.saveDocument(t, C, user, { vehicleId: v2.id, kind: k, number: n, issueDate: addDays(td, e - 365), expiryDate: addDays(td, e) }, D);
  // fills: a diesel pickup at about 9.5 km a litre
  for (const [d, odo, l, full] of [[-40, 38450, 62, true], [-31, 39100, 68, true], [-22, 39790, 72, true], [-13, 40480, 71, true], [-8, 40800, 30, false], [-4, 41150, 42, true]] as any[]) await fl.addFuel(t, C, user, { vehicleId: v1.id, date: addDays(td, d), odometer: odo, liters: l, amount: pr(l), fullTank: full, station: eg ? "وطنية" : "الدريس", payAccountId: cash }, D);
  for (const [d, odo, l] of [[-28, 67680, 34], [-15, 68190, 37], [-3, 68720, 38]] as any[]) await fl.addFuel(t, C, user, { vehicleId: v2.id, date: addDays(td, d), odometer: odo, liters: l, amount: Math.round(l * (eg ? 15.25 : 2.18) * 100) / 100, fullTank: true, station: eg ? "وطنية" : "ساسكو", payAccountId: cash }, D);
  const tr = await fl.startTrip(t, C, user, { vehicleId: v1.id, date: addDays(td, -3), origin: eg ? "القاهرة" : "الرياض", destination: eg ? "الإسكندرية" : "الدمام", purpose: "توصيل طلبية عميل" }, D);
  await fl.closeTrip(t, C, tr.id, { odoEnd: 41420, returnDate: addDays(td, -2) });
  await fl.startTrip(t, C, user, { vehicleId: v2.id, date: td, origin: eg ? "القاهرة" : "الرياض", destination: eg ? "الجيزة" : "الخرج", purpose: "زيارة عميل" }, D);
  const paid = await fl.saveIncident(t, C, { vehicleId: v2.id, kind: "VIOLATION", date: addDays(td, -30), reference: "V-20981", description: "وقوف في مكان ممنوع", amount: eg ? 500 : 150 }, undefined, D);
  await fl.payIncident(t, C, user, paid.id, { payAccountId: cash, date: addDays(td, -25) });
  await fl.saveIncident(t, C, { vehicleId: v1.id, kind: "VIOLATION", date: addDays(td, -19), reference: "V-21744", description: "تجاوز السرعة المحددة", place: eg ? "الطريق الدائري" : "طريق الملك فهد", amount: eg ? 1000 : 300 }, undefined, D);
  const crash = { vehicleId: v2.id, kind: "ACCIDENT", date: addDays(td, -55), reference: "NJ-8812", description: "احتكاك خفيف بالصدام الخلفي في موقف", amount: eg ? 9000 : 1800, borneBy: "INSURANCE" };
  await fl.saveIncident(t, C, { ...crash, status: "CLOSED" }, (await fl.saveIncident(t, C, crash, undefined, D)).id);
  // service by kilometres: the pickup's oil change has come due, the sedan's has not
  await mt.savePlan(t, C, { assetId: v1.maintAssetId, title: "تغيير زيت المحرك والفلتر", kind: "PREVENTIVE", basis: "METER", everyMeter: 5000, lastDoneMeter: 36500, leadMeter: 500, checklist: ["تغيير الزيت", "تغيير فلتر الزيت", "فحص الإطارات والفرامل"] }, undefined, D);
  await mt.savePlan(t, C, { assetId: v2.maintAssetId, title: "تغيير زيت المحرك والفلتر", kind: "PREVENTIVE", basis: "METER", everyMeter: 5000, lastDoneMeter: 65000, leadMeter: 500 }, undefined, D);
  // every plan that has come due raises its order
  await mt.generateDue(t, C, user, D);
}
