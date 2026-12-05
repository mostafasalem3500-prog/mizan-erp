/**
 * Demo dataset: six months of realistic trading activity, every document posted through
 * the real engine (so all reports reconcile), every row tagged is_demo=true → purgeable.
 */
import { seedShawarmaExample, seedPotExample } from "./round343";
import { saveStations } from "./round348";
import { seedManufacturingExample } from "./mfgExample";
import { seedRentalExample } from "./rentalExample";
import { seedMaintenanceExample } from "./maintExample";
import { seedCrmExample } from "./crmExample";
import { seedContractExample } from "./contractExample";
import { seedSubscriptionExample } from "./subExample";
import { makeIban } from "./hrcore";
import { seedHrExample } from "./hrExample";
import { seedRepsExample } from "./salesreps";
import { reverseReturn } from "./round340";
import { clearingView, createBatch } from "./clearing";
import { IS_EG, BASE_CURRENCY } from "../lib/country";
import { Db, db, tx, pool } from "../db/pool";
import { r2, addDays, addMonths, monthEnd, today } from "../lib/core";
import { post, nextNumber } from "../accounting/engine";
import { saveDraft, postInvoice, payCustomsVat } from "./invoices";
import { createPayment } from "./payments";
import { createExpense } from "./expenses";
import { createAsset, runDepreciation } from "./assets";
import { createAmortization, runAmortization } from "./amortization";
import { openSession, posSale, posReturn, closeSession } from "./pos";
import { stockAdjustment, fileVatReturn } from "./misc";
import { createRun, postRun, payRun } from "./payroll";
import { employeePosition, addLeave, createLoan, createProvision, postProvision, createSettlement, postSettlement, paySettlement } from "./hr";
import { createBudget, fillFromActuals, getBudget } from "./budgets";
import { createLandedCost, postLandedCost } from "./landed";
import { savePriceList } from "./pricelists";
import { saveCentre } from "./projects";
import { CHARITY } from "../lib/country";
import { seedAssocDemo, purgeAssocDemo, lockAssocDemoMonths } from "./assocDemo";

function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

const CUSTOMERS = [
  ["شركة النخبة للمقاولات", "310123456700003", true], ["مؤسسة الريان التجارية", "300987654300003", true], ["مطاعم الذواقة", "311222333400003", true],
  ["شركة أفق الخليج للتوريدات", "302555666700003", true], ["فندق واحة مكة", "300111222300003", true], ["محمد عبدالله العتيبي", null, false],
  ["سارة أحمد الزهراني", null, false], ["مدارس المستقبل الأهلية", "301444555600003", true], ["بقالة الحي", null, false], ["صيدلية الشفاء", "309876543200003", true],
];
const SUPPLIERS = [
  ["شركة المراعي", "300000000000003", "الرياض"], ["مصنع مياه نوفا", "300101010100003", "جدة"], ["شركة الكابلات السعودية", "301212121200003", "جدة"],
  ["مؤسسة الأدوات المكتبية الحديثة", "302323232300003", "مكة"], ["شركة التوريدات الغذائية", "303434343400003", "الدمام"], ["مورد استيراد الأجهزة (خارجي)", null, "دبي"],
];
const CATS = [["مواد غذائية", "#0ea5e9"], ["مشروبات", "#22c55e"], ["منظفات", "#f59e0b"], ["قرطاسية", "#8b5cf6"], ["إلكترونيات", "#ef4444"], ["خدمات", "#64748b"]];
const PRODUCTS: [string, string, number, number, number, string, string?][] = [
  // sku, name, cat idx, cost, price, unit, taxCode
  ["FD-001", "أرز بسمتي 5 كجم", 0, 42, 58, "كيس"], ["FD-002", "زيت زيتون 1 لتر", 0, 28, 39.5, "عبوة"], ["FD-003", "سكر ناعم 2 كجم", 0, 8.5, 12, "كيس"],
  ["FD-004", "شاي أسود 400 جم", 0, 14, 21, "علبة"], ["FD-005", "تمر سكري فاخر 1 كجم", 0, 35, 55, "علبة"], ["FD-006", "حليب طويل الأجل 1 لتر", 0, 4.2, 6, "عبوة"],
  ["BV-001", "مياه معدنية 600 مل (كرتون 40)", 1, 14, 22, "كرتون"], ["BV-002", "عصير برتقال 1 لتر", 1, 6.5, 9.5, "عبوة"], ["BV-003", "قهوة عربية 250 جم", 1, 22, 34, "كيس"],
  ["BV-004", "مشروب غازي (كرتون 24)", 1, 26, 38, "كرتون"], ["CL-001", "منظف أرضيات 3 لتر", 2, 11, 17.5, "عبوة"], ["CL-002", "صابون سائل 1 لتر", 2, 7, 11, "عبوة"],
  ["CL-003", "مناديل ورقية (كرتون 10)", 2, 32, 45, "كرتون"], ["ST-001", "ورق تصوير A4 (رزمة)", 3, 15, 22, "رزمة"], ["ST-002", "أقلام حبر جاف (علبة 50)", 3, 18, 29, "علبة"],
  ["ST-003", "دفاتر مسطرة 100 ورقة", 3, 4, 7, "دفتر"], ["EL-001", "شاحن هاتف سريع 25 واط", 4, 38, 69, "حبة"], ["EL-002", "سماعات لاسلكية", 4, 95, 165, "حبة"],
  ["EL-003", "كيبل شبكة Cat6 305 م", 4, 210, 320, "بكرة"], ["EL-004", "طابعة ليزر مكتبية", 4, 620, 899, "حبة"],
  ["SV-001", "خدمة توصيل داخل المدينة", 5, 0, 25, "طلب"], ["SV-002", "خدمة تركيب وتشغيل", 5, 0, 150, "زيارة"], ["MD-001", "أدوية ومستلزمات معفاة", 0, 30, 30, "عبوة", "E"],
];

/** Bump when the generated dataset changes materially; the showcase account reloads on boot when older. */
export const DEMO_VERSION = 40; // 40: the pot example as its own sample step (the shawarma example unchanged) · 39: recipes written in grams and a 5 kg bag, a pot of 20 portions, recipe cards with food-cost targets · 38: gifts in the last two Ramadans and Dhul-Hijjahs in the associations edition (Hijri seasons) · 37: 37: a donor's recurring pledge in the associations edition, its months locked after the accounting examples · 36: a morning shift and an employee rotating between it and the evening shift, a warranty on the example contract · 35: contracting (a contract with its bill of quantities, advance, two certificates, a variation, a draft; a subcontract), requisitions with three quotes to compare, an evening shift · 34: customer relationship (leads in every state, opportunities across the pipeline, one won by its invoice), incentive schemes with targets and a settled month, a purchase at a higher price · 33: maintenance (register, plans, work orders in every state, spare parts) and a fleet of two vehicles with papers, fuel, trips and violations; asset classes · 32: work-centre stoppages and service intervals, a coupon and cancellation codes, rental hand-over records · 31: four representatives on three commission plans · 30: sales representatives with a settled commission · 28: HR file (documents, leave requests, a pending raise, valid IBANs and IDs); 27: subscriptions example (gym, cloud software, coffee box); 26: rentals example; 25: manufacturing example (furniture workshop, detergent plant); 24: kitchen stations and a week of kitchen times; 23: sample sales carry a time of day (peak hours); 22: shawarma sizes and add-on with till sales (food-cost report); 21: shawarma costing example (preparations, a production batch); 20: a dish with a recipe; 19: recurring rent and subscription templates (cash-flow forecast); 18: examples — a reversed return, a till sale past zero stock, a statement line with no sale, staff number; 17: weekly card-terminal deposits with the bank's fee; 16: association demo — budgets, supporting documents, custody, in-kind, requests, a run with its decision, a closed campaign, Salla store and payout, weekly closings; 15: association demo — meetings, decisions, a grant; supplier payments by transfer

async function log(companyId: string, step: string, pct: number) {
  await pool.query(`UPDATE companies SET demo_job=$2 WHERE id=$1`, [companyId, JSON.stringify({ step, pct, at: new Date() })]);
}

/** Egypt edition: the sample data was written for Saudi Arabia — rename cities, family names and wording, and turn the
 *  15-digit Saudi tax numbers into 9-digit Egyptian registration numbers. Touches this establishment's rows only. */
const EG_WORDS: [string, string][] = [["مكة المكرمة", "طنطا"], ["جدة", "الإسكندرية"], ["الرياض", "القاهرة"], ["الدمام", "المنصورة"], ["الطائف", "الجيزة"], ["مكة", "طنطا"], ["السعودية", "المصرية"], ["السعودي", "المصري"],
  ["الخليج", "النيل"], ["العتيبي", "عبد الرحمن"], ["القحطاني", "السيد"], ["الزهراني", "حسن"], ["الشهري", "إبراهيم"], ["الغامدي", "محمود"], ["الدوسري", "مصطفى"], ["ريالاً", "جنيهاً"], ["ريال", "جنيه"]];
async function egLocalizeDemo(t: Db, companyId: string) {
  const cols = await t.rows(`SELECT table_name t, column_name c, data_type d FROM information_schema.columns WHERE table_schema='public'`, []);
  const has = (tb: string, c: string) => cols.find((x: any) => x.t === tb && x.c === c);
  const text: [string, string[]][] = [["partners", ["name", "city", "district", "street"]], ["invoices", ["partner_name", "notes"]], ["employees", ["name"]], ["branches", ["name", "city"]], ["warehouses", ["name"]],
    ["cost_centers", ["name"]], ["expenses", ["payee", "description"]], ["journal_entries", ["memo"]], ["payments", ["notes"]], ["products", ["name"]]];
  const nest = (c: string) => EG_WORDS.reduce((e, _w, i) => `replace(${e}, $${i * 2 + 2}, $${i * 2 + 3})`, c);
  const params = EG_WORDS.flat();
  for (const [tb, cs] of text) for (const c of cs) {
    if (!has(tb, c) || !has(tb, "company_id")) continue;
    await t.exec(`UPDATE ${tb} SET ${c}=${nest(c)} WHERE company_id=$1 AND ${c} IS NOT NULL AND ${c} <> ${nest(c)}`, [companyId, ...params]);
  }
  await t.exec(`UPDATE journal_lines l SET description=${nest("l.description")} FROM journal_entries e WHERE e.id=l.entry_id AND e.company_id=$1 AND l.description IS NOT NULL AND l.description <> ${nest("l.description")}`, [companyId, ...params]);
  await t.exec(`UPDATE payroll_runs SET lines=(${nest("lines::text")})::jsonb WHERE company_id=$1`, [companyId, ...params]);
  for (const [tb, c] of [["partners", "vat_number"], ["invoices", "partner_vat"], ["expenses", "supplier_vat"]] as const)
    if (has(tb, c)) await t.exec(`UPDATE ${tb} SET ${c}=substr(${c}, 2, 9) WHERE company_id=$1 AND ${c} ~ '^3[0-9]{14}$'`, [companyId]);
  await t.exec(`UPDATE employees SET nationality='EGYPTIAN', iban=CASE WHEN iban LIKE 'SA%' THEN 'EG' || substr(iban, 3) ELSE iban END WHERE company_id=$1 AND nationality='SAUDI'`, [companyId]);
}

export async function loadDemo(companyId: string, userId: string, userName: string) {
  const company = await db.one(`SELECT * FROM companies WHERE id=$1`, [companyId]);
  if (!company) throw new Error("company");
  // a previous attempt may have been interrupted (server restart) — start clean
  await purgeDemo(companyId);
  // the documents carry the staff number of who issued them: give the loader one when the establishment uses none yet
  await db.exec(`UPDATE memberships SET staff_no='1001' WHERE company_id=$1 AND user_id=$2 AND staff_no IS NULL AND NOT EXISTS (SELECT 1 FROM memberships x WHERE x.company_id=$1 AND x.staff_no IS NOT NULL)`, [companyId, userId]);
  const c = { ...company, id: companyId, allowNegativeStock: false, pricesIncludeVat: false };
  const rand = rng(20260926);
  // a believable time of day for a sample sale: busier at lunch and in the evening, more so at weekends
  const atHour = (date: string, till = false) => {
    const wd = new Date(date + "T00:00:00Z").getUTCDay(), weekend = wd === 4 || wd === 5;
    const hours = till ? (weekend ? [11, 13, 13, 14, 17, 18, 19, 20, 20, 21, 21, 22] : [9, 10, 12, 13, 13, 14, 16, 18, 19, 19, 20, 21]) : [8, 9, 9, 10, 10, 11, 11, 12, 13, 14, 15, 16];
    const h = hours[Math.floor(rand() * hours.length)], m = Math.floor(rand() * 60);
    return new Date(Date.parse(date + "T00:00:00Z") + (h - 3) * 3600e3 + m * 60e3);
  };
  const pick = <T,>(arr: T[]) => arr[Math.floor(rand() * arr.length)];
  const between = (a: number, b: number) => a + Math.floor(rand() * (b - a + 1));
  const end = today();
  const start = addMonths(end.slice(0, 7) + "-01", -5); // first day, 5 months back → 6 months window
  const user = { id: userId, name: userName };

  await log(companyId, "إنشاء البيانات الأساسية", 5);
  const ids = await tx(async (t) => {
    const wh = await t.one(`SELECT id FROM warehouses WHERE company_id=$1 ORDER BY is_default DESC LIMIT 1`, [companyId]);
    const customers: any[] = [];
    for (const [i, [name, vat, isCo]] of CUSTOMERS.entries())
      customers.push(await t.insert("partners", { companyId, code: `C-D${String(i + 1).padStart(3, "0")}`, name, isCustomer: true, kind: isCo ? "COMPANY" : "INDIVIDUAL", vatNumber: vat, crNumber: isCo ? `10100${between(10000, 99999)}` : null, phone: `05${between(10000000, 99999999)}`, city: pick(["مكة المكرمة", "جدة", "الرياض", "الطائف"]), district: "الحي التجاري", street: "شارع الملك فهد", buildingNo: String(between(1000, 9999)), postalCode: String(between(21000, 24999)), additionalNo: String(between(1000, 9999)), email: isCo ? `info${i + 1}@example.sa` : null, contactPerson: isCo ? "مدير المشتريات" : null, creditLimit: isCo ? 150000 : 0, paymentTerms: isCo ? 30 : 0, isDemo: true }));
    const suppliers: any[] = [];
    for (const [i, [name, vat, city]] of SUPPLIERS.entries())
      suppliers.push(await t.insert("partners", { companyId, code: `S-D${String(i + 1).padStart(3, "0")}`, name, isSupplier: true, kind: "COMPANY", vatNumber: vat, crNumber: vat ? `40300${between(10000, 99999)}` : null, city, country: vat ? "SA" : "AE",
        phone: vat ? `05${between(10000000, 99999999)}` : "0097142000000", email: `sales${i + 1}@example.${vat ? "sa" : "ae"}`, contactPerson: "مدير المبيعات",
        ...(vat ? { district: "حي الصناعية", street: "طريق الملك عبدالعزيز", buildingNo: String(between(1000, 9999)), postalCode: String(between(11000, 34999)), additionalNo: String(between(1000, 9999)) } : { street: "Sheikh Zayed Road" }), paymentTerms: 30, isDemo: true }));
    const cats: any[] = [];
    for (const [name, color] of CATS) cats.push(await t.insert("product_categories", { companyId, name, color, isDemo: true }));
    const products: any[] = [];
    for (const [sku, name, ci, cost, price, unit, tax] of PRODUCTS)
      products.push(await t.insert("products", { companyId, sku, barcode: `629${String(between(100000000, 999999999))}`, name, type: sku.startsWith("SV") ? "SERVICE" : "STOCK", categoryId: cats[ci].id, unit, salePrice: price, purchasePrice: cost, taxCode: tax || "S", reorderLevel: sku.startsWith("SV") ? 0 : 20, isDemo: true }));
    // perishables are lot-tracked with a default shelf life (expiry = receipt date + shelf life)
    const SHELF: Record<string, number> = { "FD-006": 75, "FD-002": 365, "FD-005": 240, "BV-001": 300, "BV-002": 90, "MD-001": 540 };
    for (const prod of products) if (SHELF[prod.sku]) { await t.exec(`UPDATE products SET track_lots=true, shelf_life_days=$2 WHERE id=$1`, [prod.id, SHELF[prod.sku]]); prod.trackLots = true; }
    // pack units for a few fast movers (carton / box) with their own barcodes
    const PACKS: [string, string, number][] = [["FD-006", "كرتون", 12], ["FD-003", "شد", 6], ["EL-001", "علبة", 10], ["ST-003", "ربطة", 12], ["FD-004", "كرتون", 24]];
    const uoms: Record<string, any> = {};
    for (const [sku, name, factor] of PACKS) {
      const prod = products.find((x) => x.sku === sku);
      if (prod) uoms[sku] = await t.insert("product_uoms", { companyId, productId: prod.id, name, factor, barcode: `629${String(between(100000000, 999999999))}`, salePrice: r2(Number(prod.salePrice) * factor * 0.95), purchasePrice: null, sort: 0 });
    }
    // opening balances: capital, cash, bank
    const cash = await t.one(`SELECT id FROM accounts WHERE company_id=$1 AND system_key='CASH'`, [companyId]);
    const bank = await t.one(`SELECT id FROM accounts WHERE company_id=$1 AND system_key='BANK'`, [companyId]);
    const cap = await t.one(`SELECT id FROM accounts WHERE company_id=$1 AND system_key='CAPITAL'`, [companyId]);
    const posCash = await t.one(`SELECT id FROM accounts WHERE company_id=$1 AND system_key='POS_CASH'`, [companyId]);
    const openDate = addDays(start, -1);
    await post(t, companyId, { date: openDate, type: "OPENING", memo: "قيد افتتاحي — رأس المال (بيانات تجريبية)", isDemo: true, createdBy: userName, lines: [
      { account: cash.id, debit: 60000, description: "رصيد افتتاحي الصندوق" }, { account: posCash.id, debit: 2000, description: "عهدة صندوق نقاط البيع" }, { account: bank.id, debit: 340000, description: "رصيد افتتاحي البنك" }, { account: cap.id, credit: 402000, description: "رأس المال" },
    ] });
    // opening stock
    await stockAdjustment(t, companyId, userName, { date: openDate, warehouseId: wh.id, kind: "OPENING", isDemo: true, lines: products.filter((p) => p.type === "STOCK").map((p) => ({ productId: p.id, qty: between(80, 250), unitCost: Number(p.purchasePrice) })) });
    // second branch (Jeddah) with its own warehouse, stocked by an inter-branch transfer from the main warehouse
    const jBranch = (await t.maybe(`SELECT * FROM branches WHERE company_id=$1 AND code='JED'`, [companyId])) || (await t.insert("branches", { companyId, code: "JED", name: "فرع جدة", city: "جدة", phone: "0126543210", address: "جدة — حي الروضة، شارع الأمير سلطان", isDemo: true }));
    const wh2 = (await t.maybe(`SELECT * FROM warehouses WHERE company_id=$1 AND code='W-JED'`, [companyId])) || (await t.insert("warehouses", { companyId, code: "W-JED", name: "مستودع فرع جدة", branchId: jBranch.id, isDemo: true }));
    const jedProducts = products.filter((p) => p.type === "STOCK").sort((a, b) => Number(b.salePrice) - Number(a.salePrice)).slice(2, 10);
    await stockAdjustment(t, companyId, userName, { date: openDate, warehouseId: wh.id, kind: "TRANSFER", toWarehouse: wh2.id, isDemo: true, notes: "تجهيز مخزون فرع جدة", lines: jedProducts.map((p) => ({ productId: p.id, qty: 70 })) });
    // fixed assets
    await createAsset(t, companyId, userName, { name: "سيارة توصيل - تويوتا هايس", category: "سيارات", acquisitionDate: start, cost: 95000, vatAmount: 14250, salvageValue: 15000, usefulLifeMonths: 60, payAccountId: bank.id, isDemo: true, assetAccountId: (await t.one(`SELECT id FROM accounts WHERE company_id=$1 AND code='120103'`, [companyId])).id, accDepAccountId: (await t.one(`SELECT id FROM accounts WHERE company_id=$1 AND code='120202'`, [companyId])).id });
    await createAsset(t, companyId, userName, { name: "أجهزة نقاط البيع والحاسب", category: "حاسب آلي", acquisitionDate: start, cost: 18000, vatAmount: 2700, salvageValue: 0, usefulLifeMonths: 36, payAccountId: bank.id, isDemo: true, assetAccountId: (await t.one(`SELECT id FROM accounts WHERE company_id=$1 AND code='120106'`, [companyId])).id, accDepAccountId: (await t.one(`SELECT id FROM accounts WHERE company_id=$1 AND code='120205'`, [companyId])).id });
    await createAsset(t, companyId, userName, { name: "أثاث ورفوف المعرض", category: "أثاث", acquisitionDate: start, cost: 24000, vatAmount: 3600, salvageValue: 2000, usefulLifeMonths: 84, payAccountId: bank.id, isDemo: true, assetAccountId: (await t.one(`SELECT id FROM accounts WHERE company_id=$1 AND code='120104'`, [companyId])).id, accDepAccountId: (await t.one(`SELECT id FROM accounts WHERE company_id=$1 AND code='120203'`, [companyId])).id });
    // amortisation schedules: a year's insurance paid in advance, and a maintenance contract received in advance
    const accK = Object.fromEntries((await t.rows(`SELECT id, system_key FROM accounts WHERE company_id=$1 AND system_key IS NOT NULL`, [companyId])).map((a) => [a.systemKey, a.id]));
    const insExp = (await t.maybe(`SELECT id FROM accounts WHERE company_id=$1 AND type='EXPENSE' AND NOT is_group AND name_ar LIKE '%رسوم حكومية%' ORDER BY code LIMIT 1`, [companyId]))?.id || accK.GENERAL_EXPENSE;
    const svcRev = (await t.maybe(`SELECT id FROM accounts WHERE company_id=$1 AND type='REVENUE' AND NOT is_group ORDER BY (system_key='SERVICE_REVENUE') DESC NULLS LAST, code LIMIT 1`, [companyId]))?.id;
    if (insExp && accK.PREPAID) await createAmortization(t, companyId, userName, { kind: "PREPAID", name: "تأمين المركبات والمعرض لسنة", total: 9600, months: 12, startDate: start, targetAccountId: insExp, payAccountId: bank.id, vat: 1440, isDemo: true });
    if (svcRev && accK.DEFERRED_REVENUE) await createAmortization(t, companyId, userName, { kind: "DEFERRED", name: "عقد صيانة سنوي مقبوض مقدماً — فندق واحة مكة", total: 18000, months: 12, startDate: start, targetAccountId: svcRev, payAccountId: bank.id, vat: 2700, isDemo: true });
    const usdSupplier = await t.insert("partners", { companyId, code: "S-D090", name: "Shenzhen Electronics Trading Co.", isSupplier: true, kind: "COMPANY", city: "Shenzhen", country: "CN", phone: "008675500000000", email: "export@example.cn", street: "Futian District", currency: "USD", paymentTerms: 30, isDemo: true });
    // wholesale price list (8% off) linked to two company customers
    const pl = await savePriceList(t, companyId, { name: "عملاء الجملة", kind: "DISCOUNT", discountPct: 8, isDemo: true });
    await t.exec(`UPDATE partners SET price_list_id=$2 WHERE id = ANY($1)`, [customers.filter((x) => x.kind === "COMPANY").slice(0, 2).map((x) => x.id), pl.id]);
    // cost centres and projects: two centres, and two projects each tied to a customer with a contract value and a cost budget
    const cc = async (b: any) => { const r = await saveCentre(t, companyId, b); await t.exec(`UPDATE cost_centers SET is_demo=true WHERE id=$1`, [r.id]); return r; };
    const ccAdmin = await cc({ name: "الإدارة العامة", kind: "CENTER", code: "CC-D01" });
    const ccJed = await cc({ name: "فرع جدة", kind: "CENTER", code: "CC-D02" });
    const projects = [
      { ...(await cc({ name: "توريد وتجهيز برج الواحة", kind: "PROJECT", code: "PRJ-D01", partnerId: customers[0].id, contractValue: 180000, budget: 110000, startDate: start, manager: "م. خالد", notes: "عقد توريد وخدمات على ست دفعات شهرية" })), partnerId: customers[0].id, monthly: 30000, cost: 16500 },
      { ...(await cc({ name: "تجهيز مدارس المستقبل", kind: "PROJECT", code: "PRJ-D02", partnerId: customers[7].id, contractValue: 96000, budget: 70000, startDate: start, manager: "أ. فهد" })), partnerId: customers[7].id, monthly: 16000, cost: 12400 },
    ];
    return { wh: wh.id, wh2: wh2.id, jBranch: jBranch.id, jedProducts, customers, suppliers, products, cash: cash.id, bank: bank.id, posCash: posCash.id, usdSupplier, uoms, ccAdmin: ccAdmin.id, ccJed: ccJed.id, projects };
  });

  const stock = ids.products.filter((p) => p.type === "STOCK");
  const services = ids.products.filter((p) => p.type === "SERVICE");
  const expAcc = async (t: Db, code: string) => (await t.one(`SELECT id FROM accounts WHERE company_id=$1 AND code=$2`, [companyId, code])).id;
  const salesInvoices: any[] = [];
  const purchaseBills: any[] = [];
  const months: string[] = [];
  for (let m = 0; m < 6; m++) months.push(addMonths(start, m));

  for (const [mi, mStart] of months.entries()) {
    const mEnd = monthEnd(mStart) > end ? end : monthEnd(mStart);
    await log(companyId, `توليد حركة شهر ${mStart.slice(0, 7)}`, 10 + mi * 14);
    await tx(async (t) => {
      // ── purchases: 4-6 bills/month ──
      for (let i = 0; i < between(5, 7); i++) {
        const date = addDays(mStart, between(0, Math.max(0, daysBetween(mStart, mEnd))));
        const sup = pick(ids.suppliers.slice(0, 5));
        const lines = Array.from({ length: between(2, 5) }, () => {
          const p = pick(stock);
          return { productId: p.id, qty: between(30, 100), unitPrice: r2(Number(p.purchasePrice) * (0.95 + rand() * 0.1)), taxCode: "S" };
        });
        const d = await saveDraft(t, c, userName, { direction: "PURCHASE", kind: "INVOICE", date, partnerId: sup.id, warehouseId: ids.wh, supplierRef: `SUP-${between(1000, 9999)}`, lines, isDemo: true });
        purchaseBills.push(await postInvoice(t, c, d.id, userName));
      }
      // one import bill (reverse charge) in months 2 and 5
      if (mi === 1 || mi === 4) {
        const p = ids.products.find((x) => x.sku === "EL-002")!;
        const d = await saveDraft(t, c, userName, { direction: "PURCHASE", kind: "INVOICE", date: addDays(mStart, 10), partnerId: ids.suppliers[5].id, warehouseId: ids.wh, supplierRef: `IMP-${between(100, 999)}`, lines: [{ productId: p.id, qty: 40, unitPrice: 90, taxCode: "RC" }], isDemo: true });
        purchaseBills.push(await postInvoice(t, c, d.id, userName));
      }
      // a USD import (foreign-currency bill) with landed costs, paid next month at a different rate → FX difference
      if (mi === 2 || mi === 5) {
        const p1 = ids.products.find((x) => x.sku === "EL-001")!, p2 = ids.products.find((x) => x.sku === "EL-003")!;
        const d = await saveDraft(t, c, userName, { direction: "PURCHASE", kind: "INVOICE", date: addDays(mStart, 6), partnerId: ids.usdSupplier.id, warehouseId: ids.wh, supplierRef: `PI-${between(1000, 9999)}`, currency: "USD", exchangeRate: 3.75, lines: [
          { productId: p1.id, qty: 60, unitPrice: r2(Number(p1.purchasePrice) / 3.75 * 0.85), taxCode: "IM" }, { productId: p2.id, qty: 30, unitPrice: r2(Number(p2.purchasePrice) / 3.75 * 0.85), taxCode: "IM" },
        ], isDemo: true });
        const bill = await postInvoice(t, c, d.id, userName);
        purchaseBills.push(bill);
        await payCustomsVat(t, companyId, userName, bill.id, ids.bank, addDays(mStart, 11));
        const lcAcc = await t.one(`SELECT id FROM accounts WHERE company_id=$1 AND system_key='LANDED_COST'`, [companyId]);
        await createExpense(t, companyId, userName, { date: addDays(mStart, 12), accountId: lcAcc.id, payee: "شركة الشحن والتخليص الدولية", description: `شحن بحري وتخليص جمركي — شحنة ${bill.number}`, amount: 2400, taxCode: "S", payAccountId: ids.bank, isDemo: true });
        const lc = await createLandedCost(t, companyId, userName, { invoiceId: bill.id, date: addDays(mStart, 13), costs: [{ description: "شحن بحري", amount: 1500 }, { description: "رسوم جمركية وتخليص", amount: 900 }], isDemo: true });
        await postLandedCost(t, companyId, userName, lc.id);
        if (mi === 2) {
          const fc = Number(bill.fcTotal);
          await createPayment(t, companyId, userName, { direction: "OUT", partnerId: ids.usdSupplier.id, date: addDays(mStart, 34), amount: r2(fc * 3.77), accountId: ids.bank, method: "BANK", reference: `TT-${between(100000, 999999)}`, currency: "USD", fcAmount: fc, isDemo: true });
        }
      }
      // ── B2B sales invoices: 8-12/month ──
      for (let i = 0; i < between(18, 24); i++) {
        const date = addDays(mStart, between(0, Math.max(0, daysBetween(mStart, mEnd))));
        const cust = pick(ids.customers.filter((x) => x.kind === "COMPANY"));
        const jed = rand() < 0.4; // ~30% of B2B sales are made by the Jeddah branch from its own warehouse
        const lines = Array.from({ length: between(1, 4) }, () => {
          const p = rand() < 0.15 ? pick(services) : pick(jed ? ids.jedProducts : stock);
          const u = p.type === "STOCK" && ids.uoms[p.sku] && rand() < 0.5 ? ids.uoms[p.sku] : null; // sometimes sold by the carton
          return u ? { productId: p.id, qty: between(2, 8), unitPrice: Number(u.salePrice), discountPct: 0, taxCode: p.taxCode, uomId: u.id }
            : { productId: p.id, qty: p.type === "SERVICE" ? between(1, 3) : between(10, 60), unitPrice: Number(p.salePrice), discountPct: rand() < 0.3 ? pick([2, 5, 10]) : 0, taxCode: p.taxCode };
        });
        try {
          await t.savepoint(async () => {
            const d = await saveDraft(t, c, userName, { direction: "SALE", kind: "INVOICE", date, partnerId: cust.id, warehouseId: jed ? ids.wh2 : ids.wh, invoiceType: "STANDARD", lines: jed ? lines.map((l: any) => ({ ...l, qty: Math.min(l.qty, 25), uomId: null, unitPrice: l.uomId ? Number(ids.products.find((x: any) => x.id === l.productId)?.salePrice) : l.unitPrice })) : lines, isDemo: true });
            salesInvoices.push(await postInvoice(t, c, d.id, userName, { issuedAt: atHour(date) }));
          });
        } catch (e: any) {
          if (e.code !== "INSUFFICIENT_STOCK" && e.code !== "CREDIT_LIMIT" && e.code !== "EXPIRED_STOCK") throw e;
        }
      }
      // ── POS: ~5 sessions/month, 6-14 tickets each ──
      for (let s = 0; s < 6; s++) {
        const date = addDays(mStart, Math.min(s * 5 + between(0, 2), Math.max(0, daysBetween(mStart, mEnd))));
        const session = await openSession(t, companyId, user, 500, ids.wh);
        await t.exec(`UPDATE pos_sessions SET opened_at=$2::date + interval '9 hours', is_demo=true WHERE id=$1`, [session.id, date]);
        const tickets: any[] = [];
        for (let k = 0; k < between(10, 20); k++) {
          const lines = Array.from({ length: between(1, 4) }, () => ({ productId: pick(stock).id, qty: between(1, 6) }));
          const method = rand() < 0.55 ? "CARD" : "CASH";
          try {
            const inv = await t.savepoint(() => posSale(t, c, user, { sessionId: session.id, lines, tenders: [{ method: method as any, amount: null }], isDemo: true, date, issuedAt: atHour(date, true).toISOString(), partnerId: rand() < 0.2 ? pick(ids.customers.filter((x) => x.kind === "INDIVIDUAL")).id : null, discountPct: rand() < 0.1 ? 5 : 0 }));
            tickets.push(inv);
          } catch (e: any) {
            if (e.code !== "INSUFFICIENT_STOCK" && e.code !== "EXPIRED_STOCK") throw e;
          }
        }
        if (tickets.length && rand() < 0.5) {
          const orig = pick(tickets);
          const l = orig.lines[0];
          await posReturn(t, c, user, session.id, orig.id, [{ productId: l.productId, qty: 1 }], "بضاعة تالفة", true);
        }
        const st = await t.one(`SELECT * FROM pos_sessions WHERE id=$1`, [session.id]);
        const expected = r2(Number(st.openingCash) + Number(st.cashSales));
        await closeSession(t, companyId, userName, session.id, rand() < 0.2 ? r2(expected - pick([5, 10, 20])) : expected, true);
        await t.exec(`UPDATE pos_sessions SET closed_at=$2::date + interval '21 hours' WHERE id=$1`, [session.id, date]);
        await t.exec(`UPDATE journal_entries SET date=$2 WHERE source_type='POS_SESSION' AND source_id=$1`, [session.id, date]);
      }
      // ── projects: a monthly progress invoice to the project's customer and the month's site costs, both tagged with the project ──
      for (const [pi, prj] of ids.projects.entries()) {
        const date = addDays(mStart, 8 + pi * 5);
        if (date > end) continue;
        const sv = services[(mi + pi) % services.length];
        const d = await saveDraft(t, c, userName, { direction: "SALE", kind: "INVOICE", date, partnerId: prj.partnerId, warehouseId: ids.wh, invoiceType: "STANDARD", costCenterId: prj.id, notes: `دفعة ${mi + 1} — ${prj.name}`, lines: [{ productId: sv.id, description: `${sv.name} — ${prj.name} (دفعة ${mi + 1})`, qty: 1, unitPrice: prj.monthly, taxCode: "S" }], isDemo: true });
        const pinv = await postInvoice(t, c, d.id, userName, { overrideCreditLimit: true });
        // the customer settles each progress invoice a few days later (the latest one stays open)
        const payDate = addDays(date, 6);
        if (payDate <= end) await createPayment(t, companyId, userName, { direction: "IN", partnerId: prj.partnerId, date: payDate, amount: Number(pinv.total), method: "TRANSFER", accountId: ids.bank, allocations: [{ invoiceId: pinv.id, amount: Number(pinv.total) }], isDemo: true });
        await createExpense(t, companyId, userName, { date: addDays(date, -3), accountId: await expAcc(t, "5208"), payee: "مقاول الباطن", description: `أعمال تركيب وصيانة موقع — ${prj.name}`, amount: prj.cost, taxCode: "S", payAccountId: ids.bank, costCenterId: prj.id, isDemo: true });
      }
      // ── the week's takings are deposited in the bank: the cash box keeps a float, the rest goes to the bank at month end ──
      {
        const cb = await t.one(`SELECT COALESCE(SUM(l.debit-l.credit),0) b FROM journal_lines l JOIN journal_entries e ON e.id=l.entry_id WHERE l.account_id=$1 AND e.status='POSTED' AND e.date <= $2`, [ids.cash, mEnd]);
        const dep = Math.floor((Number(cb.b) - 8000) / 1000) * 1000;
        if (dep >= 5000) await post(t, companyId, { date: mEnd, type: "MANUAL", memo: `إيداع نقدي في البنك — متحصلات ${mStart.slice(0, 7)}`, isDemo: true, createdBy: userName, lines: [{ account: ids.bank, debit: dep, description: "إيداع نقدي" }, { account: ids.cash, credit: dep, description: "إيداع نقدي في البنك" }] });
      }
      // ── expenses ──
      // Jeddah branch: monthly restock transfer + its own rent
      {
        const avail = await t.rows(`SELECT product_id, qty FROM stock_balances WHERE company_id=$1 AND warehouse_id=$2 AND product_id = ANY($3)`, [companyId, ids.wh, ids.jedProducts.map((p: any) => p.id)]);
        const tl = ids.jedProducts.map((p: any) => ({ productId: p.id, qty: Math.min(between(45, 70), Math.floor(Number(avail.find((a) => a.productId === p.id)?.qty || 0) - 40)) })).filter((l: any) => l.qty >= 5);
        if (tl.length) try { await t.savepoint(() => stockAdjustment(t, companyId, userName, { date: addDays(mStart, 2), warehouseId: ids.wh, kind: "TRANSFER", toWarehouse: ids.wh2, isDemo: true, notes: "تزويد فرع جدة", lines: tl })); } catch (e: any) { if (e.code !== "INSUFFICIENT_STOCK" && e.code !== "EXPIRED_STOCK") throw e; }
      }
      await createExpense(t, companyId, userName, { date: addDays(mStart, 1), accountId: await expAcc(t, "5204"), payee: "مالك عقار جدة", description: `إيجار معرض فرع جدة - ${mStart.slice(0, 7)}`, amount: 3200, costCenterId: ids.ccJed, taxCode: "S", payAccountId: ids.bank, branchId: ids.jBranch, isDemo: true });
      await createExpense(t, companyId, userName, { date: addDays(mStart, 1), accountId: await expAcc(t, "5204"), payee: "مالك العقار", description: `إيجار المعرض والمستودع - ${mStart.slice(0, 7)}`, amount: 5500, costCenterId: ids.ccAdmin, taxCode: "S", payAccountId: ids.bank, isDemo: true });
      await createExpense(t, companyId, userName, { date: addDays(mStart, between(5, 20)), accountId: await expAcc(t, "5205"), payee: "الشركة السعودية للكهرباء", description: "فاتورة كهرباء", amount: r2(1800 + rand() * 900), taxCode: "S", payAccountId: ids.bank, isDemo: true });
      await createExpense(t, companyId, userName, { date: addDays(mStart, between(5, 20)), accountId: await expAcc(t, "5206"), payee: "STC", description: "اتصالات وإنترنت", amount: 650, allocations: [{ costCenterId: ids.ccAdmin, amount: 300 }, { costCenterId: ids.ccJed, amount: 200 }], taxCode: "S", payAccountId: ids.bank, isDemo: true });
      await createExpense(t, companyId, userName, { date: addDays(mStart, between(2, 25)), accountId: await expAcc(t, "5213"), payee: "متفرقات", description: "مصروفات نثرية", amount: r2(200 + rand() * 400), taxCode: "S", payAccountId: ids.cash, isDemo: true });
      if (mi % 2 === 0) await createExpense(t, companyId, userName, { date: addDays(mStart, 12), accountId: await expAcc(t, "5301"), payee: "وكالة إعلانات", partnerId: ids.suppliers[3].id, description: "حملة إعلانية على وسائل التواصل", amount: 3500, taxCode: "S", payAccountId: null, isDemo: true });
      await createExpense(t, companyId, userName, { date: addDays(mStart, 3), accountId: await expAcc(t, "5211"), payee: "البنك", description: "رسوم بنكية", amount: 120, taxCode: "E", payAccountId: ids.bank, isDemo: true });
      // ── collections & supplier payments (previous months' invoices) ──
      for (const inv of salesInvoices.filter((x) => x.date < mStart && x.paymentStatus !== "PAID" && x._paidFlag !== true)) {
        if (rand() < 0.75) {
          const open = await t.one(`SELECT total, amount_paid, partner_id FROM invoices WHERE id=$1`, [inv.id]);
          const due = r2(Number(open.total) - Number(open.amountPaid));
          if (due <= 0) { inv._paidFlag = true; continue; }
          const partial = rand() < 0.2;
          await createPayment(t, companyId, userName, { direction: "IN", partnerId: open.partnerId, date: addDays(mStart, between(1, 20)), amount: partial ? r2(due / 2) : due, method: "BANK", accountId: ids.bank, reference: `حوالة ${between(100000, 999999)}`, allocations: [{ invoiceId: inv.id, amount: partial ? r2(due / 2) : due }], isDemo: true });
          if (!partial) inv._paidFlag = true;
        }
      }
      for (const bill of purchaseBills.filter((x) => x.date < mStart && x._paidFlag !== true)) {
        if (rand() < 0.8) {
          const open = await t.one(`SELECT total, amount_paid, partner_id FROM invoices WHERE id=$1`, [bill.id]);
          const due = r2(Number(open.total) - Number(open.amountPaid));
          if (due <= 0) { bill._paidFlag = true; continue; }
          await createPayment(t, companyId, userName, { direction: "OUT", partnerId: open.partnerId, date: addDays(mStart, between(1, 25)), amount: due, method: "BANK", accountId: ids.bank, reference: `حوالة ${between(100000, 999999)}`, allocations: [{ invoiceId: bill.id, amount: due }], isDemo: true });
          bill._paidFlag = true;
        }
      }
      // ── a credit note now and then ──
      if (mi >= 1 && salesInvoices.length) {
        const orig = salesInvoices[between(0, salesInvoices.length - 1)];
        const full = await t.one(`SELECT * FROM invoices WHERE id=$1`, [orig.id]);
        const l0 = (await t.rows(`SELECT * FROM invoice_lines WHERE invoice_id=$1 ORDER BY sort`, [orig.id]))[0];
        if (l0 && Number(l0.qty) > 1 && !orig._cn) {
          const d = await saveDraft(t, c, userName, { direction: "SALE", kind: "CREDIT_NOTE", date: addDays(mStart, between(3, 20)), partnerId: full.partnerId, warehouseId: ids.wh, originId: full.id, reason: "بضاعة مرتجعة - غير مطابقة", lines: [{ productId: l0.productId, qty: 1, unitPrice: Number(l0.unitPrice), discountPct: Number(l0.discountPct), taxCode: l0.taxCode }], isDemo: true });
          await postInvoice(t, c, d.id, userName);
          orig._cn = true;
        }
      }
      // ── depreciation for the month ──
      await runDepreciation(t, companyId, userName, mEnd, true);
      await runAmortization(t, companyId, userName, mEnd);
      // quotations / orders pipeline (open documents for the UI)
      if (mi === 5) {
        for (let i = 0; i < 3; i++) {
          const cust = pick(ids.customers.filter((x) => x.kind === "COMPANY"));
          await saveDraft(t, c, userName, { direction: "SALE", kind: i === 0 ? "ORDER" : "QUOTATION", date: addDays(end, -between(0, 6)), partnerId: cust.id, warehouseId: ids.wh, lines: Array.from({ length: between(2, 4) }, () => { const p = pick(stock); return { productId: p.id, qty: between(10, 50), unitPrice: Number(p.salePrice), taxCode: p.taxCode }; }), isDemo: true });
        }
        const sup = pick(ids.suppliers.slice(0, 4));
        await saveDraft(t, c, userName, { direction: "PURCHASE", kind: "ORDER", date: addDays(end, -2), partnerId: sup.id, warehouseId: ids.wh, lines: Array.from({ length: 3 }, () => { const p = pick(stock); return { productId: p.id, qty: between(50, 100), unitPrice: Number(p.purchasePrice), taxCode: "S" }; }), isDemo: true });
      }
    });
  }

  // ── HR: employees, opening provisions, monthly payroll & provisions, a loan, leaves, one final settlement, a budget ──
  await log(companyId, "الموظفون والرواتب والمخصصات", 88);
  await tx(async (t) => {
    const EMPS: [string, string, string, string, number, number, number, number][] = [
      ["أحمد العتيبي", "مدير المبيعات", "المبيعات", "SAUDI", 5000, 1250, 400, 4],
      ["سارة القحطاني", "محاسبة", "المالية", "SAUDI", 4500, 1125, 350, 7],
      ["محمد الزهراني", "أمين المستودع", "المستودع", "SAUDI", 3200, 800, 300, 2],
      ["Rahul Kumar", "كاشير", "المعرض", "NON_SAUDI", 2200, 550, 200, 5],
      ["Joseph Mathew", "سائق توصيل", "المستودع", "NON_SAUDI", 2000, 500, 200, 12],
    ];
    const HIRE = ["2019-02-01", "2022-06-15", "2024-01-10", "2021-09-01", "2020-05-20"];
    const emps: any[] = [];
    for (const [i, [name, job, dept, nat, basic, housing, transport, leaveOpen]] of EMPS.entries()) {
      const saudi = nat === "SAUDI";
      emps.push(await t.insert("employees", { companyId, code: `E-D${String(i + 1).padStart(3, "0")}`, name, jobTitle: job, department: dept, nationality: nat, hireDate: HIRE[i], iban: makeIban("SA", `80000${between(100000000, 999999999)}${between(100000, 999999)}`), idType: saudi ? "NATIONAL_ID" : "IQAMA", idNumber: `${saudi ? 1 : 2}0${between(10000000, 99999999)}`, gender: i === 1 ? "F" : "M", gosiRegDate: HIRE[i], contractType: saudi ? "INDEFINITE" : "FIXED", phone: `05${between(10000000, 99999999)}`, country: saudi ? "السعودية" : i === 3 ? "الهند" : "الفلبين", bankName: pick(["مصرف الراجحي", "البنك الأهلي السعودي", "بنك الرياض"]), basic, housing, transport, otherAllow: 0, gosi: true, leaveDaysPerYear: 21, leaveOpening: leaveOpen, leaveBalanceDate: addDays(start, -1), isDemo: true }));
    }
    // opening provision balances as at the day before the window (Dr opening equity / Cr provisions), mirrored in the employee ledger
    const dayBefore = addDays(start, -1);
    let eosbOpen = 0, leaveOpen = 0;
    const ledger: any[] = [];
    for (const e of emps) {
      const p = await employeePosition(t, companyId, e, dayBefore);
      eosbOpen = r2(eosbOpen + p.eosbDue); leaveOpen = r2(leaveOpen + p.leaveDue);
      if (p.eosbDue) ledger.push({ companyId, employeeId: e.id, type: "EOSB", date: dayBefore, amount: p.eosbDue, sourceType: "OPENING", isDemo: true });
      if (p.leaveDue) ledger.push({ companyId, employeeId: e.id, type: "LEAVE", date: dayBefore, amount: p.leaveDue, sourceType: "OPENING", isDemo: true });
    }
    await post(t, companyId, { date: start, type: "OPENING", memo: "أرصدة افتتاحية لمخصصات نهاية الخدمة والإجازات", createdBy: userName, isDemo: true, lines: [
      { key: "OPENING_EQUITY", debit: r2(eosbOpen + leaveOpen), description: "أرصدة افتتاحية المخصصات" },
      { key: "EOSB_PROVISION", credit: eosbOpen, description: "مخصص نهاية الخدمة - افتتاحي" },
      { key: "LEAVE_PROVISION", credit: leaveOpen, description: "مخصص الإجازات - افتتاحي" },
    ] });
    await t.insertMany("employee_provision_ledger", ledger.map((l) => ({ ...l, date: start })));
    for (const [mi, mStart] of months.entries()) {
      const mEnd = monthEnd(mStart);
      const period = mStart.slice(0, 7);
      if (mi === 1) await createLoan(t, companyId, userName, { employeeId: emps[3].id, date: addDays(mStart, 9), amount: 3000, installment: 500, startPeriod: addMonths(mStart, 1).slice(0, 7), accountId: ids.cash, notes: "سلفة شخصية", isDemo: true });
      if (mi === 2) await addLeave(t, companyId, userName, { employeeId: emps[0].id, type: "ANNUAL", fromDate: addDays(mStart, 6), toDate: addDays(mStart, 10), isDemo: true });
      if (mi === 3) { await addLeave(t, companyId, userName, { employeeId: emps[1].id, type: "ANNUAL", fromDate: addDays(mStart, 12), toDate: addDays(mStart, 14), isDemo: true }); await addLeave(t, companyId, userName, { employeeId: emps[4].id, type: "ANNUAL", fromDate: addDays(mStart, 1), toDate: addDays(mStart, 21), isDemo: true }); }
      if (mi === 4) {
        const st = await createSettlement(t, companyId, userName, { employeeId: emps[4].id, date: addDays(mStart, 4), reason: "CONTRACT_END", salaryDays: 5, notes: "انتهاء عقد العمل", isDemo: true });
        await postSettlement(t, companyId, userName, st.id);
        await paySettlement(t, companyId, userName, st.id, ids.bank, addDays(mStart, 6));
      }
      if (mEnd > end && Number(end.slice(8, 10)) < 25) break; // current month not yet due
      const payDate = mEnd > end ? end : addDays(mStart, 26) > mEnd ? mEnd : addDays(mStart, 26);
      const run = await createRun(t, companyId, userName, { period, date: mEnd > end ? end : mEnd, adjustments: mi === 2 ? { [emps[0].id]: { bonus: 800, note: "مكافأة تحقيق المستهدف" } } : {}, isDemo: true });
      await postRun(t, companyId, userName, run.id);
      await payRun(t, companyId, userName, run.id, ids.bank, payDate);
      const pv = await createProvision(t, companyId, userName, { period, date: mEnd > end ? end : mEnd, isDemo: true });
      try { await postProvision(t, companyId, userName, pv.id); } catch { await t.exec(`DELETE FROM hr_provisions WHERE id=$1`, [pv.id]); }
    }
    // budget for the current year: actuals × per-account factor, so budget-vs-actual shows realistic variances
    const year = Number(end.slice(0, 4));
    const b = await createBudget(t, companyId, userName, { name: `موازنة ${year}`, year, notes: "موازنة تقديرية (بيانات تجريبية)", isDemo: true });
    await fillFromActuals(t, companyId, b.id, year, 0);
    const full = await getBudget(t, companyId, b.id);
    for (const l of full.lines) {
      const f = 0.9 + rand() * 0.25;
      const avg = l.months.filter((x: number) => x).reduce((a: number, x: number) => a + x, 0) / Math.max(1, l.months.filter((x: number) => x).length);
      const months12 = l.months.map((x: number, i: number) => r2((x || (i + 1 > Number(end.slice(5, 7)) ? avg : 0)) * f));
      await t.exec(`UPDATE budget_lines SET months=$2 WHERE id=$1`, [l.id, JSON.stringify(months12)]);
    }
    await t.exec(`UPDATE budgets SET status='APPROVED' WHERE id=$1`, [b.id]);
  });

  // associations edition: the association side gets its own six months (donations, aid, members)
  if (CHARITY) { await log(companyId, "بيانات الجمعية", 90); await tx((t) => seedAssocDemo(t, companyId, userName, months, end)); }

  // quarterly VAT return for the first completed quarter inside the window (if 3 full months elapsed)
  await log(companyId, "إقرار الضريبة وفحص التطابق", 92);
  await tx(async (t) => {
    const q1From = months[0], q1To = monthEnd(months[2]);
    if (q1To < end) await fileVatReturn(t, companyId, userName, q1From, q1To, true);
    // the bank deposits each week's card sales a couple of days later, less its fee — the last days stay in clearing
    {
      const bankAcc = await t.one(`SELECT id FROM accounts WHERE company_id=$1 AND system_key='BANK'`, [companyId]);
      const co = await t.one(`SELECT * FROM companies WHERE id=$1`, [companyId]);
      const openCard = (await clearingView(t, co, "CARD")).open.filter((o: any) => o.age > 3);
      const weeks: Record<string, any[]> = {};
      for (const o of openCard) { const d = new Date(o.date + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() - d.getUTCDay()); (weeks[d.toISOString().slice(0, 10)] ||= []).push(o); }
      for (const wk of Object.keys(weeks).sort()) {
        const last = weeks[wk].reduce((a, o) => (o.date > a ? o.date : a), wk), dep = addDays(last, 2) > end ? end : addDays(last, 2);
        // example: the last statement carries one transaction the books do not have (shown under «in the statement, not in the system»)
        const extra = wk === Object.keys(weeks).sort().pop() ? [{ ref: "RRN-770045", date: last, gross: 115 }] : [];
        try { await t.savepoint(() => createBatch(t, co, userName, "CARD", { date: dep, bankAccountId: bankAcc.id, reference: `إيداع مدى أسبوع ${wk}`, isDemo: true, lines: [...weeks[wk].map((o) => ({ invoiceId: o.invoiceId, gross: o.open })), ...extra] })); } catch { /* a week whose returns exceed its sales waits for the next */ }
      }
      // recurring rent and a fixed monthly subscription from next month on: they feed the cash-flow forecast (rent column) and post themselves when due
      {
        const next = addMonths(end.slice(0, 8) + "01", 1);
        const acc = async (code: string) => (await t.one(`SELECT id FROM accounts WHERE company_id=$1 AND code=$2`, [companyId, code])).id;
        for (const [name, code, amount, payee, description] of [["إيجار المعرض والمستودع (شهري)", "5204", 5500, "مالك العقار", "إيجار المعرض والمستودع"], ["إيجار معرض الفرع (شهري)", "5204", 3200, "مالك عقار الفرع", "إيجار معرض الفرع"], ["اشتراك الإنترنت والاتصالات (شهري)", "5206", 450, "شركة الاتصالات", "اشتراك الإنترنت والاتصالات"]] as const)
          await t.insert("recurring_templates", { companyId, kind: "EXPENSE", name, frequency: "MONTHLY", nextDate: next, payload: JSON.stringify({ accountId: await acc(code), amount, taxCode: "S", amountIncludesVat: false, payee, description, payAccountId: bankAcc.id, isDemo: true }), createdBy: userName, isDemo: true });
      }
      // example: a return posted on the wrong invoice, then taken back by a debit note
      try {
        await t.savepoint(async () => {
          const o = await t.maybe(`SELECT i.id, i.partner_id, i.warehouse_id, l.product_id, l.unit_price, l.tax_code, l.description FROM invoices i JOIN invoice_lines l ON l.invoice_id=i.id JOIN products p ON p.id=l.product_id
            WHERE i.company_id=$1 AND i.is_demo AND i.direction='SALE' AND i.kind='INVOICE' AND i.status='POSTED' AND i.channel NOT IN ('POS','ZID','SALLA') AND i.external_ref IS NULL AND i.currency=$3 AND i.payment_status='UNPAID' AND i.date >= $2 AND p.type='STOCK' AND NOT p.track_lots AND l.qty >= 1
              AND NOT EXISTS (SELECT 1 FROM invoices x WHERE x.origin_id=i.id) ORDER BY i.date DESC, i.number DESC LIMIT 1`, [companyId, end.slice(0, 8) + "01", BASE_CURRENCY]);
          if (!o) return;
          const cnD = await saveDraft(t, co, userName, { direction: "SALE", kind: "CREDIT_NOTE", date: end, partnerId: o.partnerId, warehouseId: o.warehouseId, originId: o.id, reason: "إرجاع (مثال: سُجّل على الفاتورة الخطأ)", isDemo: true, pricesIncludeVat: false, lines: [{ productId: o.productId, qty: 1, unitPrice: Number(o.unitPrice), discountPct: 0, taxCode: o.taxCode, description: o.description }] } as any);
          const cn = await postInvoice(t, co, cnD.id, userName, {});
          await reverseReturn(t, co, userName, cn.id, { reason: "مثال: المرتجع سُجّل على فاتورة عميل آخر", collect: "AR" });
        });
      } catch { /* the example is optional */ }
      // example: an item with no recorded stock, sold at the till after the cashier confirmed — it stays below zero until its receipt is recorded
      try {
        await t.savepoint(async () => {
          const whId = (await t.one(`SELECT id FROM warehouses WHERE company_id=$1 ORDER BY is_default DESC, code LIMIT 1`, [companyId])).id;
          const p = await t.insert("products", { companyId, sku: "CB-DEMO", name: "كيبل شحن (مثال: بيع برصيد صفر)", type: "STOCK", unit: "حبة", salePrice: 15, purchasePrice: 6, taxCode: "S", isActive: true, isDemo: true });
          const session = await openSession(t, companyId, { id: userId, name: userName }, 0, whId);
          await t.exec(`UPDATE pos_sessions SET is_demo=true WHERE id=$1`, [session.id]);
          await posSale(t, co, { id: userId, name: userName }, { sessionId: session.id, lines: [{ productId: p.id, qty: 2, unitPrice: 15 }], tenders: [{ method: "CASH", amount: null }], isDemo: true, date: end, allowOversell: true });
          await closeSession(t, companyId, userName, session.id, Number((await t.one(`SELECT cash_sales FROM pos_sessions WHERE id=$1`, [session.id])).cashSales), true);
        });
      } catch { /* the example is optional */ }
    }
    // example: a dish with a recipe — its cost and margin show in the recipes screen; selling it takes the ingredients from stock
    try {
      await t.savepoint(async () => {
        const comps = await t.rows(`SELECT id FROM products WHERE company_id=$1 AND is_demo AND type='STOCK' AND purchase_price > 0 AND sku <> 'CB-DEMO' ORDER BY purchase_price LIMIT 2`, [companyId]);
        if (comps.length < 2) return;
        const dish = await t.insert("products", { companyId, sku: "RCP-DEMO", name: "وجبة مجمّعة (مثال: وصفة بمكونات)", type: "SERVICE", unit: "وجبة", salePrice: 35, purchasePrice: 0, taxCode: "S", isActive: true, isDemo: true });
        await t.exec(`INSERT INTO product_recipes (company_id, product_id, component_id, qty, sort) VALUES ($1,$2,$3,1,0),($1,$2,$4,2,1)`, [companyId, dish.id, comps[0].id, comps[1].id]);
      });
    } catch { /* the example is optional */ }
    // the sample categories get an icon and an order, as a real menu would
    await t.exec(`UPDATE product_categories SET icon = CASE name WHEN 'مواد غذائية' THEN '🍚' WHEN 'مشروبات' THEN '🥤' WHEN 'منظفات' THEN '🧴' WHEN 'قرطاسية' THEN '📎' WHEN 'إلكترونيات' THEN '💻' WHEN 'خدمات' THEN '🛠' WHEN 'أدوية ومستلزمات' THEN '💊' ELSE icon END WHERE company_id=$1 AND is_demo AND icon IS NULL`, [companyId]);
    // example: restaurant costing — shawarma from raw materials to the sandwich, batch and direct methods side by side
    try { await t.savepoint(async () => { await seedShawarmaExample(t, await t.one(`SELECT * FROM companies WHERE id=$1`, [companyId]), userName, userId); }); } catch { /* the example is optional */ }
    try { await t.savepoint(async () => { await seedPotExample(t, await t.one(`SELECT * FROM companies WHERE id=$1`, [companyId]), userName); }); } catch { /* the example is optional */ }
    // example: manufacturing — a furniture workshop and a detergent plant, with orders in every state
    try { await t.savepoint(async () => { await seedManufacturingExample(t, await t.one(`SELECT * FROM companies WHERE id=$1`, [companyId]), userName); }); } catch (e) { console.error("[demo] manufacturing example", (e as any)?.message); }
    // example: rentals — equipment, a car, a furnished unit and a tent, with contracts in every state
    try { await t.savepoint(async () => { await seedRentalExample(t, await t.one(`SELECT * FROM companies WHERE id=$1`, [companyId]), userName); }); } catch (e) { console.error("[demo] rental example", (e as any)?.message); }
    // example: maintenance and the fleet — equipment and buildings, plans, work orders, two vehicles with papers and fuel
    try { await t.savepoint(async () => { await seedMaintenanceExample(t, await t.one(`SELECT * FROM companies WHERE id=$1`, [companyId]), userName); }); } catch (e) { console.error("[demo] maintenance example", (e as any)?.message); }
    // example: the HR file — documents about to lapse, leave requests waiting for approval, a raise from next month
    try { await t.savepoint(async () => { await seedHrExample(t, companyId, userName); }); } catch (e) { console.error("[demo] hr example", (e as any)?.message); }
    try { await t.savepoint(async () => { await seedRepsExample(t, companyId, userName); }); } catch (e) { console.error("[demo] sales reps example", (e as any)?.message); }
    // example: the relationship with customers and incentives — leads, a pipeline of opportunities, targets for the representatives
    try { await t.savepoint(async () => { await seedCrmExample(t, await t.one(`SELECT * FROM companies WHERE id=$1`, [companyId]), { id: userId, name: userName }); }); } catch (e) { console.error("[demo] crm example", (e as any)?.message); }
    // example: contracting — an owner's contract with its certificates and a subcontract; requisitions with quotes to compare; an evening shift
    try { await t.savepoint(async () => { await seedContractExample(t, await t.one(`SELECT * FROM companies WHERE id=$1`, [companyId]), { id: userId, name: userName }); }); } catch (e) { console.error("[demo] contract example", (e as any)?.message); }
    // example: subscriptions — a gym, cloud software per user and a quarterly box, subscribers in every state
    try { await t.savepoint(async () => { await seedSubscriptionExample(t, await t.one(`SELECT * FROM companies WHERE id=$1`, [companyId]), userName); }); } catch (e) { console.error("[demo] subscription example", (e as any)?.message); }
    // example: kitchen stations (meals to the grill, drinks to the bar) and a week of kitchen times for the performance report
    try {
      await t.savepoint(async () => {
        const drinks = await t.maybe(`SELECT id FROM product_categories WHERE company_id=$1 AND is_demo AND name='مشروبات'`, [companyId]);
        const meals = await t.insert("product_categories", { companyId, name: "وجبات", color: "#ea580c", icon: "🌯", isDemo: true });
        await t.exec(`UPDATE products SET category_id=$2 WHERE company_id=$1 AND is_demo AND category_id IS NULL AND (sku LIKE 'EX-SW%' OR sku='RCP-DEMO')`, [companyId, meals.id]);
        const has = await t.one(`SELECT jsonb_array_length(COALESCE(accounting->'pos'->'stations','[]'::jsonb))::int n FROM companies WHERE id=$1`, [companyId]);
        if (!has.n && drinks) await saveStations(t, companyId, [{ name: "الشواية", icon: "🔥", categoryIds: [meals.id] }, { name: "المشروبات", icon: "🥤", categoryIds: [drinks.id] }]);
        const sw = await t.maybe(`SELECT id, name FROM products WHERE company_id=$1 AND is_demo AND category_id=$2 ORDER BY sku LIMIT 1`, [companyId, meals.id]);
        const dr = drinks ? await t.maybe(`SELECT id, name FROM products WHERE company_id=$1 AND is_demo AND category_id=$2 ORDER BY sku LIMIT 1`, [companyId, drinks.id]) : null;
        if (sw && dr) {
          let seed = 7; const rnd = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
          for (let day = 6; day >= 0; day--) for (let k = 0; k < 6; k++) {
            const hour = [12, 13, 13, 14, 20, 21][k], lunch = hour < 16;
            const sent = new Date(Date.now() - day * 864e5); sent.setUTCHours(hour - 3, Math.floor(rnd() * 50), 0, 0);
            if (sent.getTime() > Date.now()) continue;
            for (const [p, st, base, spread] of [[sw, "الشواية", lunch ? 9 : 7, lunch ? 14 : 8], [dr, "المشروبات", 2, 4]] as const) {
              const minutes = Math.round((base + rnd() * spread) * 100) / 100;
              await t.insert("kitchen_log", { companyId, orderNo: String(100 + day * 10 + k), productId: p.id, name: p.name, station: st, qty: 1 + Math.floor(rnd() * 3), sentAt: sent, readyAt: new Date(sent.getTime() + minutes * 60000), minutes, isDemo: true });
            }
          }
        }
      });
    } catch { /* the example is optional */ }
    if (IS_EG) await egLocalizeDemo(t, companyId);
    if (CHARITY) await lockAssocDemoMonths(t, companyId, months);
    await t.exec(`UPDATE companies SET demo_loaded=true, demo_job=$2 WHERE id=$1`, [companyId, JSON.stringify({ step: "اكتمل التحميل", pct: 100, done: true, version: DEMO_VERSION, at: new Date() })]);
  });
}

function daysBetween(a: string, b: string) {
  return Math.round((new Date(b + "T00:00:00Z").getTime() - new Date(a + "T00:00:00Z").getTime()) / 86400000);
}

/** Showcase account only: treat every record of the company as demo so a refresh starts from a clean slate (visitors may post real documents there). */
export async function resetShowcaseCompany(companyId: string) {
  await tx(async (t) => {
    const tables = await t.rows(`SELECT c1.table_name FROM information_schema.columns c1 JOIN information_schema.columns c2 ON c2.table_name=c1.table_name AND c2.table_schema=c1.table_schema AND c2.column_name='is_demo' WHERE c1.table_schema='public' AND c1.column_name='company_id'`);
    for (const r of tables) await t.exec(`UPDATE "${r.tableName}" SET is_demo=true WHERE company_id=$1`, [companyId]);
    // structure the dataset builds on stays: chart of accounts, main branch, default warehouse
    await t.exec(`UPDATE accounts SET is_demo=false WHERE company_id=$1`, [companyId]);
    await t.exec(`UPDATE branches SET is_demo=false WHERE company_id=$1 AND is_main`, [companyId]);
    await t.exec(`UPDATE warehouses SET is_demo=false WHERE company_id=$1 AND (is_default OR code='MAIN')`, [companyId]);
    await t.exec(`DELETE FROM salla_events WHERE company_id=$1`, [companyId]);
    await t.exec(`DELETE FROM reminders WHERE company_id=$1`, [companyId]);
    await t.exec(`DELETE FROM bank_statement_lines WHERE company_id=$1`, [companyId]);
    await t.exec(`DELETE FROM recurring_templates WHERE company_id=$1 AND is_demo`, [companyId]);
    await t.exec(`DELETE FROM cheques WHERE company_id=$1`, [companyId]);
  });
}

/** Deletes everything tagged is_demo for the company, in dependency order, in one transaction. */
export async function purgeDemo(companyId: string) {
  const real = await db.one(`SELECT COUNT(*)::int c FROM invoice_lines l JOIN invoices i ON i.id=l.invoice_id JOIN products p ON p.id=l.product_id WHERE i.company_id=$1 AND NOT i.is_demo AND i.status='POSTED' AND p.is_demo`, [companyId]);
  if (real.c) throw new Error("توجد مستندات فعلية مرحّلة على أصناف تجريبية — لا يمكن حذف البيانات التجريبية دون التأثير على المخزون. أنشئ أصنافك الخاصة للمستندات الفعلية.");
  await tx(async (t) => {
    const demoProducts = (await t.rows(`SELECT id FROM products WHERE company_id=$1 AND is_demo`, [companyId])).map((p) => p.id);
    await purgeAssocDemo(t, companyId);
    await t.exec(`DELETE FROM landed_costs WHERE company_id=$1 AND is_demo`, [companyId]);
    await t.exec(`DELETE FROM clearing_batches WHERE company_id=$1 AND (is_demo OR id IN (SELECT l.batch_id FROM clearing_lines l JOIN invoices i ON i.id=l.invoice_id WHERE i.company_id=$1 AND i.is_demo))`, [companyId]);
    // a payment run prepared on sample bills goes with them (its lines point at the bills)
    await t.exec(`DELETE FROM modifier_groups WHERE company_id=$1 AND is_demo`, [companyId]);
    await t.exec(`DELETE FROM kitchen_log WHERE company_id=$1 AND is_demo`, [companyId]);
    await t.exec(`DELETE FROM mfg_unbuilds WHERE company_id=$1 AND (is_demo OR product_id IN (SELECT id FROM products WHERE company_id=$1 AND is_demo))`, [companyId]);
    await t.exec(`DELETE FROM mfg_orders WHERE company_id=$1 AND (is_demo OR product_id IN (SELECT id FROM products WHERE company_id=$1 AND is_demo))`, [companyId]);
    await t.exec(`DELETE FROM mfg_boms WHERE company_id=$1 AND (is_demo OR product_id IN (SELECT id FROM products WHERE company_id=$1 AND is_demo))`, [companyId]);
    await t.exec(`DELETE FROM mfg_work_centers WHERE company_id=$1 AND is_demo`, [companyId]);
    await t.exec(`DELETE FROM subscriptions WHERE company_id=$1 AND (is_demo OR partner_id IN (SELECT id FROM partners WHERE company_id=$1 AND is_demo))`, [companyId]);
    await t.exec(`DELETE FROM sub_coupons WHERE company_id=$1 AND is_demo`, [companyId]);
    await t.exec(`DELETE FROM sub_plans WHERE company_id=$1 AND is_demo AND NOT EXISTS (SELECT 1 FROM subscriptions s WHERE s.plan_id=sub_plans.id)`, [companyId]);
    await t.exec(`DELETE FROM rental_contracts WHERE company_id=$1 AND (is_demo OR partner_id IN (SELECT id FROM partners WHERE company_id=$1 AND is_demo))`, [companyId]);
    await t.exec(`DELETE FROM rental_maintenance WHERE company_id=$1 AND is_demo`, [companyId]);
    await t.exec(`DELETE FROM rental_assets WHERE company_id=$1 AND is_demo`, [companyId]);
    // 3.70.0: the sample contracts (their items, variations, certificates and retention go with them), requisitions, revaluations and shifts
    await t.exec(`UPDATE invoices SET contract_id=NULL, request_id=NULL WHERE company_id=$1 AND (contract_id IN (SELECT id FROM proj_contracts WHERE company_id=$1 AND is_demo) OR request_id IN (SELECT id FROM purchase_requests WHERE company_id=$1 AND is_demo))`, [companyId]);
    await t.exec(`DELETE FROM proj_contracts WHERE company_id=$1 AND (is_demo OR partner_id IN (SELECT id FROM partners WHERE company_id=$1 AND is_demo))`, [companyId]);
    await t.exec(`DELETE FROM purchase_requests WHERE company_id=$1 AND is_demo`, [companyId]);
    await t.exec(`DELETE FROM fx_revaluations WHERE company_id=$1 AND is_demo`, [companyId]);
    await t.exec(`UPDATE employees SET shift_id=NULL, shift_rotation=NULL WHERE company_id=$1 AND (shift_id IN (SELECT id FROM hr_shifts WHERE company_id=$1 AND is_demo)
      OR EXISTS (SELECT 1 FROM hr_shifts h WHERE h.company_id=$1 AND h.is_demo AND (shift_rotation->'shifts') ? h.id::text))`, [companyId]);
    await t.exec(`DELETE FROM hr_shifts WHERE company_id=$1 AND is_demo`, [companyId]);
    // 3.69.0: the sample leads, opportunities and incentive schemes — their activities, notes, targets and settlements go with them
    await t.exec(`DELETE FROM tasks WHERE company_id=$1 AND ((entity='crm_lead' AND entity_id IN (SELECT id FROM crm_leads WHERE company_id=$1 AND is_demo)) OR (entity='crm_opp' AND entity_id IN (SELECT id FROM crm_opportunities WHERE company_id=$1 AND is_demo)))`, [companyId]);
    await t.exec(`DELETE FROM record_notes WHERE company_id=$1 AND ((entity='crm_lead' AND entity_id IN (SELECT id FROM crm_leads WHERE company_id=$1 AND is_demo)) OR (entity='crm_opp' AND entity_id IN (SELECT id FROM crm_opportunities WHERE company_id=$1 AND is_demo)))`, [companyId]);
    await t.exec(`UPDATE invoices SET crm_opp_id=NULL WHERE company_id=$1 AND crm_opp_id IN (SELECT id FROM crm_opportunities WHERE company_id=$1 AND is_demo)`, [companyId]);
    await t.exec(`UPDATE crm_leads SET opportunity_id=NULL WHERE company_id=$1 AND opportunity_id IN (SELECT id FROM crm_opportunities WHERE company_id=$1 AND is_demo)`, [companyId]);
    await t.exec(`DELETE FROM crm_opportunities WHERE company_id=$1 AND is_demo`, [companyId]);
    await t.exec(`DELETE FROM crm_leads WHERE company_id=$1 AND is_demo`, [companyId]);
    await t.exec(`DELETE FROM incentive_runs WHERE company_id=$1 AND (is_demo OR scheme_id IN (SELECT id FROM incentive_schemes WHERE company_id=$1 AND is_demo))`, [companyId]);
    await t.exec(`DELETE FROM incentive_schemes WHERE company_id=$1 AND is_demo`, [companyId]);
    // 3.68.0: the fleet and the maintenance register of the sample data (their fuel, papers, trips, plans and orders go with them)
    await t.exec(`DELETE FROM fleet_vehicles WHERE company_id=$1 AND is_demo`, [companyId]);
    await t.exec(`DELETE FROM maint_orders WHERE company_id=$1 AND is_demo`, [companyId]);
    await t.exec(`DELETE FROM maint_plans WHERE company_id=$1 AND is_demo`, [companyId]);
    await t.exec(`DELETE FROM maint_assets WHERE company_id=$1 AND is_demo`, [companyId]);
    // stations that only took sample categories go with them
    await t.exec(`UPDATE companies SET accounting = jsonb_set(accounting, '{pos,stations}', COALESCE((SELECT jsonb_agg(s) FROM jsonb_array_elements(accounting->'pos'->'stations') s WHERE EXISTS (SELECT 1 FROM jsonb_array_elements_text(s->'categoryIds') c WHERE c::uuid NOT IN (SELECT id FROM product_categories WHERE company_id=$1 AND is_demo)) OR jsonb_array_length(s->'categoryIds')=0), '[]'::jsonb)) WHERE id=$1 AND jsonb_typeof(accounting->'pos'->'stations')='array'`, [companyId]);
    await t.exec(`DELETE FROM prep_batches WHERE company_id=$1 AND (is_demo OR product_id IN (SELECT id FROM products WHERE company_id=$1 AND is_demo))`, [companyId]);
    await t.exec(`DELETE FROM partner_setoffs WHERE company_id=$1 AND (is_demo OR partner_id IN (SELECT id FROM partners WHERE company_id=$1 AND is_demo))`, [companyId]);
    await t.exec(`DELETE FROM product_recipes WHERE company_id=$1 AND (product_id IN (SELECT id FROM products WHERE company_id=$1 AND is_demo) OR component_id IN (SELECT id FROM products WHERE company_id=$1 AND is_demo))`, [companyId]);
    await t.exec(`DELETE FROM payment_runs WHERE company_id=$1 AND id IN (SELECT l.run_id FROM payment_run_lines l JOIN invoices i ON i.id=l.invoice_id WHERE i.company_id=$1 AND i.is_demo)`, [companyId]);
    await t.exec(`DELETE FROM recurring_templates WHERE company_id=$1 AND is_demo`, [companyId]);
    await t.exec(`DELETE FROM estore_payouts WHERE company_id=$1 AND is_demo`, [companyId]);
    await t.exec(`DELETE FROM stock_lots WHERE company_id=$1 AND (is_demo OR product_id = ANY($2))`, [companyId, demoProducts]);
    await t.exec(`UPDATE partners SET price_list_id=NULL WHERE company_id=$1 AND price_list_id IN (SELECT id FROM price_lists WHERE company_id=$1 AND is_demo)`, [companyId]);
    await t.exec(`DELETE FROM price_lists WHERE company_id=$1 AND is_demo`, [companyId]);
    await t.exec(`DELETE FROM employee_settlements WHERE company_id=$1 AND is_demo`, [companyId]);
    await t.exec(`DELETE FROM hr_provisions WHERE company_id=$1 AND is_demo`, [companyId]);
    await t.exec(`DELETE FROM employee_provision_ledger WHERE company_id=$1 AND is_demo`, [companyId]);
    await t.exec(`DELETE FROM employee_loans WHERE company_id=$1 AND is_demo`, [companyId]);
    await t.exec(`DELETE FROM employee_leaves WHERE company_id=$1 AND is_demo`, [companyId]);
    await t.exec(`DELETE FROM hr_documents WHERE company_id=$1 AND is_demo`, [companyId]);
    await t.exec(`DELETE FROM hr_salary_changes WHERE company_id=$1 AND is_demo`, [companyId]);
    await t.exec(`DELETE FROM payroll_runs WHERE company_id=$1 AND is_demo`, [companyId]);
    await t.exec(`DELETE FROM employees WHERE company_id=$1 AND is_demo`, [companyId]);
    // sample sales representatives: their settlements go with them, and whatever real customer or document carried one is freed
    await t.exec(`DELETE FROM commission_runs WHERE company_id=$1 AND rep_id IN (SELECT id FROM sales_reps WHERE company_id=$1 AND is_demo)`, [companyId]);
    await t.exec(`UPDATE partners SET sales_rep_id=NULL, salesperson=NULL WHERE company_id=$1 AND sales_rep_id IN (SELECT id FROM sales_reps WHERE company_id=$1 AND is_demo)`, [companyId]);
    await t.exec(`UPDATE invoices SET sales_rep_id=NULL, salesperson=NULL WHERE company_id=$1 AND NOT is_demo AND sales_rep_id IN (SELECT id FROM sales_reps WHERE company_id=$1 AND is_demo)`, [companyId]);
    await t.exec(`DELETE FROM sales_reps WHERE company_id=$1 AND is_demo`, [companyId]);
    await t.exec(`UPDATE sales_reps SET plan_id=NULL WHERE company_id=$1 AND plan_id IN (SELECT id FROM commission_plans WHERE company_id=$1 AND is_demo)`, [companyId]);
    await t.exec(`DELETE FROM commission_plans WHERE company_id=$1 AND is_demo`, [companyId]);
    await t.exec(`DELETE FROM budgets WHERE company_id=$1 AND is_demo`, [companyId]);
    await t.exec(`DELETE FROM invoices WHERE company_id=$1 AND is_demo`, [companyId]);
    await t.exec(`DELETE FROM payments WHERE company_id=$1 AND is_demo`, [companyId]);
    await t.exec(`DELETE FROM expenses WHERE company_id=$1 AND is_demo`, [companyId]);
    await t.exec(`DELETE FROM pos_sessions WHERE company_id=$1 AND is_demo`, [companyId]);
    await t.exec(`DELETE FROM asset_depreciations WHERE company_id=$1 AND is_demo`, [companyId]);
    await t.exec(`DELETE FROM fixed_assets WHERE company_id=$1 AND is_demo`, [companyId]);
    await t.exec(`DELETE FROM vat_returns WHERE company_id=$1 AND is_demo`, [companyId]);
    await t.exec(`DELETE FROM stock_adjustments WHERE company_id=$1 AND is_demo`, [companyId]);
    await t.exec(`DELETE FROM stock_moves WHERE company_id=$1 AND (is_demo OR product_id = ANY($2))`, [companyId, demoProducts]);
    await t.exec(`DELETE FROM stock_balances WHERE company_id=$1 AND product_id = ANY($2)`, [companyId, demoProducts]);
    await t.exec(`DELETE FROM amortizations WHERE company_id=$1 AND is_demo`, [companyId]);
    // records kept by the user that point at demo entries (a doubtful-debts run, a schedule month) go with them
    await t.exec(`DELETE FROM amortization_posts WHERE company_id=$1 AND entry_id IN (SELECT id FROM journal_entries WHERE company_id=$1 AND is_demo)`, [companyId]);
    await t.exec(`UPDATE amortizations SET pay_entry_id=NULL WHERE company_id=$1 AND pay_entry_id IN (SELECT id FROM journal_entries WHERE company_id=$1 AND is_demo)`, [companyId]);
    await t.exec(`DELETE FROM ecl_runs WHERE company_id=$1 AND entry_id IN (SELECT id FROM journal_entries WHERE company_id=$1 AND is_demo)`, [companyId]);
    await t.exec(`DELETE FROM journal_entries WHERE company_id=$1 AND is_demo`, [companyId]);
    await t.exec(`DELETE FROM products WHERE company_id=$1 AND is_demo`, [companyId]);
    await t.exec(`UPDATE employees SET cost_center_id=NULL WHERE company_id=$1 AND cost_center_id IN (SELECT id FROM cost_centers WHERE company_id=$1 AND is_demo)`, [companyId]);
    await t.exec(`DELETE FROM cost_centers WHERE company_id=$1 AND is_demo AND NOT EXISTS (SELECT 1 FROM journal_lines l WHERE l.cost_center_id=cost_centers.id) AND NOT EXISTS (SELECT 1 FROM expenses x WHERE x.cost_center_id=cost_centers.id)`, [companyId]);
    // demo branches / warehouses (anything real still pointing at them moves to the main branch / default warehouse)
    const mainBr = await t.maybe(`SELECT id FROM branches WHERE company_id=$1 AND is_main`, [companyId]);
    const defWh = await t.maybe(`SELECT id FROM warehouses WHERE company_id=$1 AND NOT is_demo ORDER BY is_default DESC, code LIMIT 1`, [companyId]);
    if (mainBr) {
      await t.exec(`UPDATE journal_entries SET branch_id=$2 WHERE company_id=$1 AND branch_id IN (SELECT id FROM branches WHERE company_id=$1 AND is_demo)`, [companyId, mainBr.id]);
      await t.exec(`UPDATE invoices SET branch_id=$2 WHERE company_id=$1 AND branch_id IN (SELECT id FROM branches WHERE company_id=$1 AND is_demo)`, [companyId, mainBr.id]);
      await t.exec(`UPDATE memberships SET branch_id=NULL WHERE company_id=$1 AND branch_id IN (SELECT id FROM branches WHERE company_id=$1 AND is_demo)`, [companyId]);
      await t.exec(`UPDATE warehouses SET branch_id=$2 WHERE company_id=$1 AND NOT is_demo AND branch_id IN (SELECT id FROM branches WHERE company_id=$1 AND is_demo)`, [companyId, mainBr.id]);
    }
    if (defWh) {
      for (const tb of ["invoices", "pos_sessions", "stock_adjustments", "stock_moves", "stock_lots"]) await t.exec(`UPDATE ${tb} SET warehouse_id=$2 WHERE company_id=$1 AND warehouse_id IN (SELECT id FROM warehouses WHERE company_id=$1 AND is_demo)`, [companyId, defWh.id]);
      await t.exec(`UPDATE salla_connections SET warehouse_id=$2 WHERE company_id=$1 AND warehouse_id IN (SELECT id FROM warehouses WHERE company_id=$1 AND is_demo)`, [companyId, defWh.id]);
    }
    await t.exec(`UPDATE salla_connections SET branch_id=NULL WHERE company_id=$1 AND branch_id IN (SELECT id FROM branches WHERE company_id=$1 AND is_demo)`, [companyId]);
    await t.exec(`DELETE FROM stock_balances WHERE company_id=$1 AND warehouse_id IN (SELECT id FROM warehouses WHERE company_id=$1 AND is_demo)`, [companyId]);
    await t.exec(`DELETE FROM warehouses WHERE company_id=$1 AND is_demo`, [companyId]);
    await t.exec(`DELETE FROM branches WHERE company_id=$1 AND is_demo AND NOT is_main`, [companyId]);
    await t.exec(`DELETE FROM product_categories WHERE company_id=$1 AND is_demo`, [companyId]);
    await t.exec(`DELETE FROM partners WHERE company_id=$1 AND is_demo AND NOT EXISTS (SELECT 1 FROM invoices i WHERE i.partner_id=partners.id) AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.partner_id=partners.id)`, [companyId]);
    await t.exec(`DELETE FROM audit_logs WHERE company_id=$1 AND (details->>'isDemo')='true'`, [companyId]);
    const realSales = await t.one(`SELECT COUNT(*)::int c FROM invoices WHERE company_id=$1 AND direction='SALE' AND status='POSTED'`, [companyId]);
    if (realSales.c === 0) await t.exec(`UPDATE zatca_configs SET icv_counter=0, last_hash='NWZlY2ViNjZmZmM4NmYzOGQ5NTI3ODZjNmQ2OTZjNzljMmRiYzIzOWRkNGU5MWI0NjcyOWQ3M2EyN2ZiNTdlOQ==' WHERE company_id=$1`, [companyId]);
    // reopen any fiscal year whose closing entry was demo (deleted above)
    await t.exec(`UPDATE fiscal_years SET status='OPEN', closing_entry_id=NULL, closed_at=NULL WHERE company_id=$1 AND closing_entry_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM journal_entries e WHERE e.id=fiscal_years.closing_entry_id)`, [companyId]);
    await t.exec(`UPDATE companies SET demo_loaded=false, demo_job=NULL WHERE id=$1`, [companyId]);
  });
}
