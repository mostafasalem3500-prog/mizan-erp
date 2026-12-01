/**
 * 3.70.0 worked example for contracting, purchase requisitions and shifts, flagged as sample data so
 * «حذف البيانات التجريبية» removes it:
 *  • a contract with «شركة النخبة للمقاولات» on its own project: a bill of quantities, a 10% advance invoiced and
 *    paid, two certificates posted (retention held, advance recovered), a variation order approved between them, and
 *    a third certificate left as a draft;
 *  • a subcontract for the electrical works with one certificate posted (retention payable);
 *  • a requisition awaiting approval, and one sent to three suppliers with their prices typed in, ready to award;
 *  • an evening shift with one employee on it, and (3.71) a morning shift with a second employee rotating between the two;
 *  • (3.71) a 12-month warranty on the owner's contract.
 */
import { Db } from "../db/pool";
import { today, addDays } from "../lib/core";
import * as ct from "./contracting";
import * as pr from "./purchasereq";
import { saveShift, assignShift, setRotation } from "./hrshifts";
import { createPayment } from "./payments";

export async function seedContractExample(t: Db, company: any, user: { id: string; name: string }) {
  const C = company.id, td = today(), D = (n: number) => addDays(td, n);
  if (await t.maybe(`SELECT 1 FROM proj_contracts WHERE company_id=$1 AND is_demo`, [C])) return;
  const owner = await t.maybe(`SELECT id FROM partners WHERE company_id=$1 AND is_demo AND is_customer AND kind='COMPANY' AND vat_number IS NOT NULL AND building_no IS NOT NULL ORDER BY (name LIKE '%مقاولات%') DESC, name LIMIT 1`, [C]);
  const subs = await t.rows(`SELECT id, name FROM partners WHERE company_id=$1 AND is_demo AND is_supplier AND kind='COMPANY' AND vat_number IS NOT NULL ORDER BY name LIMIT 4`, [C]);
  const bank = await t.maybe(`SELECT id FROM accounts WHERE company_id=$1 AND system_key='BANK'`, [C]);
  if (!owner || !subs.length || !bank) return;
  // a project of its own, so its revenue and cost are the contract's alone
  const prj = await t.insert("cost_centers", { companyId: C, code: "PRJ-D03", name: "إنشاء مبنى إداري — حي الروضة", kind: "PROJECT", partnerId: owner.id, contractValue: 680000, budget: 520000, startDate: D(-80), endDate: D(120), status: "ACTIVE", isActive: true, isDemo: true });

  // ── the owner's contract ──
  let k = await ct.saveContract(t, C, user.name, { title: "إنشاء مبنى إداري — حي الروضة", partnerId: owner.id, projectId: prj.id, reference: "RD-2026-118", contractDate: D(-80), startDate: D(-75), endDate: D(120),
    advancePct: 10, retentionPct: 5, warrantyMonths: 12, taxCode: "S", isDemo: true, items: [
      { code: "1.1", description: "أعمال الحفر والردم", unit: "م3", qty: 2400, rate: 28 },
      { code: "1.2", description: "خرسانة عادية للنظافة", unit: "م3", qty: 120, rate: 320 },
      { code: "2.1", description: "خرسانة مسلحة للقواعد والأعمدة والأسقف", unit: "م3", qty: 850, rate: 520 },
      { code: "3.1", description: "أعمال المباني (بلوك)", unit: "م2", qty: 3200, rate: 38 },
      { code: "4.1", description: "اللياسة والدهانات", unit: "م2", qty: 6400, rate: 22 },
    ] });
  k = await ct.activateContract(t, C, k.id);
  k = await ct.advanceInvoice(t, company, user.name, k.id, { date: D(-74), overrideCreditLimit: true });
  if (k.advance.total > 0) await createPayment(t, C, user.name, { direction: "IN", partnerId: owner.id, date: D(-70), amount: k.advance.total, accountId: bank.id, allocations: [{ invoiceId: k.advance.invoiceId, amount: k.advance.total }], notes: "تحصيل الدفعة المقدمة — مثال", isDemo: true } as any);
  const I = Object.fromEntries(k.items.map((x: any) => [x.code, x.id]));
  const cert = async (date: number, cum: Record<string, number>, extra: any = {}) => ct.saveCertificate(t, C, user.name, k.id, { date: D(date), periodTo: D(date - 1), lines: Object.entries(cum).map(([c, q]) => ({ itemId: I[c], cumQty: q })), ...extra });
  const c1 = await cert(-45, { "1.1": 2400, "1.2": 120, "2.1": 300 }, { approvedRef: "استشاري-14" });
  const p1 = await ct.postCertificate(t, company, user.name, c1.id, { overrideCreditLimit: true });
  if (p1.invoiceId && p1.netDue > 0) await createPayment(t, C, user.name, { direction: "IN", partnerId: owner.id, date: D(-30), amount: p1.netDue, accountId: bank.id, allocations: [{ invoiceId: p1.invoiceId, amount: p1.netDue }], notes: "تحصيل المستخلص الأول — مثال", isDemo: true } as any);
  // the owner asked for a canopy: a new item, and more concrete
  k = await ct.saveVariation(t, C, user.name, k.id, { title: "مظلة المدخل وزيادة الخرسانة", reason: "طلب المالك بالخطاب 22", date: D(-32), lines: [{ itemId: I["2.1"], qtyDelta: 40 }, { code: "5.1", description: "مظلة حديدية للمدخل الرئيسي", unit: "مقطوعية", qtyDelta: 1, rate: 36000 }] });
  k = await ct.decideVariation(t, C, user.name, k.variations[0].id, true);
  const c2 = await cert(-15, { "1.1": 2400, "1.2": 120, "2.1": 760, "3.1": 1800 }, { approvedRef: "استشاري-19" });
  await ct.postCertificate(t, company, user.name, c2.id, { overrideCreditLimit: true });
  await cert(0, { "2.1": 890, "3.1": 3200, "4.1": 2000 }, { notes: "بانتظار اعتماد الاستشاري" });

  // ── a subcontract for the electrical works ──
  let s = await ct.saveContract(t, C, user.name, { side: "SUBCONTRACT", title: "الأعمال الكهربائية — مبنى الروضة", partnerId: subs[0].id, projectId: prj.id, contractDate: D(-60), endDate: D(90), retentionPct: 10, taxCode: "S", isDemo: true,
    items: [{ code: "E1", description: "تمديدات وتأسيس كهربائي", unit: "مقطوعية", qty: 1, rate: 85000 }, { code: "E2", description: "لوحات توزيع", unit: "عدد", qty: 6, rate: 4500 }] });
  s = await ct.activateContract(t, C, s.id);
  const sc = await ct.saveCertificate(t, C, user.name, s.id, { date: D(-10), lines: [{ itemId: s.items[0].id, cumQty: 0.4 }] });
  await ct.postCertificate(t, company, user.name, sc.id);

  // ── requisitions ──
  const prods = await t.rows(`SELECT id, name, purchase_price FROM products WHERE company_id=$1 AND is_demo AND type='STOCK' AND purchase_price > 0 ORDER BY name LIMIT 3`, [C]);
  const who = { name: "م. سامي القحطاني", id: user.id };
  await pr.saveRequest(t, C, who, { department: "المشاريع", neededBy: D(6), priority: "HIGH", costCenterId: prj.id, submit: true, isDemo: true, lines: [{ description: "حديد تسليح 16 مم", unit: "طن", qty: 12, estPrice: 2650 }, { description: "إسمنت مقاوم", unit: "كيس", qty: 400, estPrice: 18 }] });
  if (subs.length >= 3 && prods.length) {
    let r = await pr.saveRequest(t, C, { name: "أمين المستودع", id: user.id }, { department: "المستودع", neededBy: D(10), priority: "NORMAL", isDemo: true,
      lines: [...prods.slice(0, 2).map((p: any) => ({ productId: p.id, qty: 50 })), { description: "نقل وتوريد للموقع", qty: 1, estPrice: 400 }] });
    r = await pr.submitRequest(t, C, r.id);
    r = await pr.decideRequest(t, C, { name: user.name, id: "00000000-0000-0000-0000-000000000000", isAdmin: true }, r.id, true);
    await pr.sendRfq(t, company, user.name, r.id, subs.slice(0, 3).map((x: any) => x.id));
    const q = (await pr.getRequest(t, C, r.id)).quotes;
    const base = prods.slice(0, 2).map((p: any) => Number(p.purchasePrice));
    const priceSets = [[base[0] * 0.98, (base[1] || base[0]) * 1.03, 450], [base[0] * 0.94, (base[1] || base[0]) * 1.01, 0], [base[0] * 1.02, (base[1] || base[0]) * 0.97, 380]];
    for (let i = 0; i < Math.min(3, q.length); i++) {
      const prices: any = {}; priceSets[i].forEach((v, j) => { prices[String(j + 1)] = Math.round(v * 100) / 100; });
      await pr.saveQuote(t, company, user.name, r.id, q[i].id, { prices, leadDays: [5, 9, 3][i] });
    }
  }

  // ── an evening shift ──
  const sh = await saveShift(t, C, { name: "الوردية المسائية", workStart: "16:00", workHours: 8, graceMinutes: 15, otThreshold: 0.5, weekend: [5], isDemo: true });
  const emps = await t.rows(`SELECT id FROM employees WHERE company_id=$1 AND is_demo AND is_active ORDER BY code DESC LIMIT 2`, [C]);
  if (emps[0]) await assignShift(t, C, sh.id, [emps[0].id]);
  // 3.71.0: a morning shift, and a second employee rotating morning ⇄ evening every week from the Saturday four weeks ago
  const mo = await saveShift(t, C, { name: "الوردية الصباحية", workStart: "07:00", workHours: 8, graceMinutes: 10, otThreshold: 0.5, weekend: [5], isDemo: true });
  if (emps[1]) { const d = new Date(`${td}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - 28 - ((d.getUTCDay() + 1) % 7)); await setRotation(t, C, { employeeIds: [emps[1].id], shifts: [mo.id, sh.id], weeks: 1, from: d.toISOString().slice(0, 10) }); }
}
