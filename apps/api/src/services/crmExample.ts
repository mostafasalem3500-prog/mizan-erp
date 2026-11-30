/**
 * 3.69.0 worked example for the relationship with customers and for incentives, flagged as sample data so
 * «حذف البيانات التجريبية» removes it:
 *  • leads in every state — new, one nobody followed up, contacted with a call due tomorrow, qualified, set aside,
 *    and two that became opportunities;
 *  • opportunities across the pipeline — one that took a quotation (and moved to its stage by itself), one in
 *    negotiation past its closing date, one won by the invoice its quotation became, one won last month, one lost
 *    on price;
 *  • the sample representatives tied to employees, a monthly sales incentive with this month's targets (one ahead of
 *    pace, one near it, one behind) and last month settled and accrued, and a quarterly scheme for everyone on the
 *    establishment's sales;
 *  • a purchase at a higher price, so «cost went up» has something to show.
 */
import { Db } from "../db/pool";
import { today, addDays, r2 } from "../lib/core";
import { saveDraft, postInvoice, convert } from "./invoices";
import { addActivity, addNote } from "./records";
import * as crm from "./crm";
import * as inc from "./incentives";

export async function seedCrmExample(t: Db, company: any, user: { id: string; name: string }) {
  const C = company.id, td = today(), D = { isDemo: true };
  if (await t.maybe(`SELECT 1 FROM crm_leads WHERE company_id=$1 AND is_demo`, [C])) return;
  const stages = await crm.listStages(t, C), S = (name: string) => stages.find((s) => s.name === name)?.id || stages.find((s) => s.kind === "OPEN")!.id;
  const reps = await t.rows(`SELECT id, name, employee_id FROM sales_reps WHERE company_id=$1 AND is_demo AND is_active ORDER BY code LIMIT 4`, [C]);
  const rep = (i: number) => (reps.length ? reps[i % reps.length].id : null);
  const custs = await t.rows(`SELECT id, name FROM partners WHERE company_id=$1 AND is_demo AND is_customer AND is_active AND COALESCE(code,'') <> 'WALKIN' ORDER BY name LIMIT 8`, [C]);
  if (custs.length < 3) return;
  const back = async (table: string, id: string, days: number) => t.exec(`UPDATE ${table} SET created_at = now() - make_interval(days => $2), updated_at = now() - make_interval(days => $2) WHERE id=$1`, [id, days]);

  // ── leads ──
  const L = async (b: any, days: number) => { const l = await crm.saveLead(t, C, user.name, b, undefined, D); await back("crm_leads", l.id, days); return l; };
  await L({ name: "خالد المطيري", companyName: "مؤسسة الواحة للمقاولات", phone: "0551230011", source: "WEBSITE", rating: "HOT", interest: "توريد مواد لمشروع سكني", expectedValue: 55000, salesRepId: rep(0) }, 1);
  await L({ name: "منى الزهراني", phone: "0551230012", source: "SOCIAL", rating: "WARM", interest: "استفسار عن الأسعار والتوصيل", expectedValue: 8000, salesRepId: rep(1) }, 12); // nobody followed this one up
  const l3 = await L({ name: "عبدالله الشهري", companyName: "شركة النخبة التجارية", phone: "0551230013", email: "a.shehri@example.com", source: "REFERRAL", rating: "HOT", interest: "عقد توريد شهري", expectedValue: 96000, salesRepId: rep(0) }, 5);
  await crm.setLeadStatus(t, C, l3.id, { status: "CONTACTED" });
  await addActivity(t, C, user, "crm_lead", l3.id, { kind: "CALL", title: "اتصال لتحديد موعد زيارة", dueDate: addDays(td, 1), recordLabel: "العميل المحتمل عبدالله الشهري" });
  const l4 = await L({ name: "ريم العنزي", companyName: "مطاعم الديوان", phone: "0551230014", source: "EXHIBITION", campaign: "معرض الأغذية", rating: "WARM", interest: "تجهيز فرع جديد", expectedValue: 30000, salesRepId: rep(2) }, 9);
  await crm.setLeadStatus(t, C, l4.id, { status: "QUALIFIED" });
  await addNote(t, C, user, "crm_lead", l4.id, { body: "زارت جناحنا في المعرض — تفتتح الفرع بعد شهرين وتطلب عرضاً شاملاً." });
  const l5 = await L({ name: "سلطان القرني", phone: "0551230015", source: "CALL", rating: "COLD", interest: "طلب عينة مجانية", expectedValue: 0, salesRepId: rep(3) }, 20);
  await crm.setLeadStatus(t, C, l5.id, { status: "UNQUALIFIED", reason: "NO_BUDGET" });
  const l6 = await L({ name: "هيفاء السبيعي", companyName: custs[0].name, phone: "0551230016", source: "REFERRAL", rating: "HOT", interest: "توسعة الطلبية الشهرية", expectedValue: 42000, salesRepId: rep(1) }, 25);
  const l7 = await L({ name: "تركي الغامدي", companyName: custs[1].name, phone: "0551230017", source: "WEBSITE", rating: "WARM", interest: "عقد صيانة سنوي", expectedValue: 18000, salesRepId: rep(0) }, 30);

  // ── opportunities ──
  const c6 = await crm.convertLead(t, C, user.name, l6.id, { partnerId: custs[0].id, opportunity: { title: "توسعة الطلبية الشهرية", amount: 42000, expectedClose: addDays(td, 12), stageId: S("تأهيل وتحديد الحاجة") } });
  await back("crm_opportunities", c6.opportunity.id, 18);
  await addActivity(t, C, user, "crm_opp", c6.opportunity.id, { kind: "MEETING", title: "اجتماع لمراجعة الكميات", dueDate: addDays(td, 2), recordLabel: "الفرصة توسعة الطلبية الشهرية" });
  const c7 = await crm.convertLead(t, C, user.name, l7.id, { partnerId: custs[1].id, opportunity: { title: "عقد صيانة سنوي", amount: 18000, expectedClose: addDays(td, 20) } });
  await back("crm_opportunities", c7.opportunity.id, 6);
  const O = async (b: any, days: number) => { const o = await crm.saveOpp(t, C, user.name, b, undefined, { isDemo: true, system: true }); await back("crm_opportunities", o.id, days); return o; };
  const svc = (await t.maybe(`SELECT id FROM products WHERE company_id=$1 AND is_demo AND is_active AND type='SERVICE' ORDER BY sale_price DESC LIMIT 1`, [C]))
    || (await t.insert("products", { companyId: C, sku: "CRM-SVC", name: "توريد وتركيب (عقد)", type: "SERVICE", unit: "عقد", salePrice: 12000, purchasePrice: 0, taxCode: "S", isDemo: true }));
  const doc = async (opp: any, partnerId: string, kind: string, amount: number, days: number) =>
    saveDraft(t, company, user.name, { direction: "SALE", kind, date: addDays(td, -days), partnerId, crmOppId: opp.id, pricesIncludeVat: false, isDemo: true, lines: [{ productId: svc.id, qty: 1, unitPrice: amount, taxCode: "S" }] } as any);
  // one that took a quotation: it moves to the quotation stage and takes the quotation's amount
  const o3 = await O({ title: "تجهيز المعرض الجديد", partnerId: custs[2].id, amount: 25000, expectedClose: addDays(td, 9), source: "EXHIBITION", salesRepId: rep(0), nextStep: "انتظار رد العميل على العرض" }, 14);
  await doc(o3, custs[2].id, "QUOTATION", 27500, 4);
  await addActivity(t, C, user, "crm_opp", o3.id, { kind: "CALL", title: "متابعة عرض السعر", dueDate: addDays(td, -1), recordLabel: "الفرصة تجهيز المعرض الجديد" }); // overdue on purpose
  // in negotiation, past the date it was to close on
  await O({ title: "عقد توريد سنوي", partnerId: custs[Math.min(3, custs.length - 1)].id, amount: 65000, expectedClose: addDays(td, -3), stageId: S("تفاوض"), source: "REFERRAL", salesRepId: rep(2), nextStep: "العميل يطلب خصماً إضافياً 3%" }, 28);
  // won by the invoice its quotation became
  const o5 = await O({ title: "توريد عاجل لمشروع الواجهة", partnerId: custs[Math.min(4, custs.length - 1)].id, amount: 16000, expectedClose: addDays(td, -2), source: "CALL", salesRepId: rep(1) }, 16);
  try { await t.savepoint(async () => { const qd = await doc(o5, custs[Math.min(4, custs.length - 1)].id, "QUOTATION", 16500, 8); const inv = await convert(t, company, qd.id, user.name, "INVOICE"); await t.exec(`UPDATE invoices SET date=$2, is_demo=true WHERE id=$1`, [inv.id, addDays(td, -2)]); await postInvoice(t, company, inv.id, user.name, { overrideCreditLimit: true } as any); }); }
  catch (e) { console.error("[demo] crm won-by-invoice", (e as any)?.message); await crm.moveOpp(t, C, user.name, o5.id, { stageId: stages.find((s) => s.kind === "WON")!.id, amount: 16500, date: addDays(td, -2) }); }
  // won last month, lost this month
  const o6 = await O({ title: "تجديد عقد التوريد", partnerId: custs[Math.min(5, custs.length - 1)].id, amount: 30000, source: "REFERRAL", salesRepId: rep(0) }, 60);
  await crm.moveOpp(t, C, user.name, o6.id, { stageId: stages.find((s) => s.kind === "WON")!.id, amount: 31000, date: addDays(td.slice(0, 8) + "01", -6) });
  const o7 = await O({ title: "توريد لفرع الشرقية", partnerId: custs[Math.min(6, custs.length - 1)].id, amount: 22000, source: "WEBSITE", salesRepId: rep(3) }, 22);
  await crm.moveOpp(t, C, user.name, o7.id, { stageId: stages.find((s) => s.kind === "LOST")!.id, reason: "PRICE", competitor: "مورد محلي", note: "عرضنا أعلى بـ 8%", date: addDays(td, -5) });
  await O({ title: "طلبية تجريبية", contactName: "فيصل الدوسري", contactPhone: "0551230020", amount: 9000, expectedClose: addDays(td, 25), source: "SOCIAL", salesRepId: rep(1) }, 2);

  // ── incentives: the representatives are employees, with targets ──
  const emps = await t.rows(`SELECT id, name FROM employees WHERE company_id=$1 AND is_demo AND is_active ORDER BY code LIMIT 8`, [C]);
  if (emps.length < 3 || reps.length < 3) return;
  const taken = new Set(reps.map((r: any) => r.employeeId).filter(Boolean));
  const free = emps.filter((e: any) => !taken.has(e.id));
  for (const r of reps.slice(0, 3)) if (!r.employeeId && free.length) { const e = free.shift()!; r.employeeId = e.id; await t.exec(`UPDATE sales_reps SET employee_id=$2 WHERE id=$1`, [r.id, e.id]); }
  const members = reps.slice(0, 3).filter((r: any) => r.employeeId);
  if (members.length < 2) return;
  const s1 = await inc.saveScheme(t, C, { name: "حافز المبيعات الشهري", description: "للمندوبين: المبيعات والتحصيل والفرص المكسوبة", period: "MONTH", basis: "FIXED", basisValue: 3000,
    kpis: [{ source: "SALES", weight: 50 }, { source: "COLLECTED", weight: 30 }, { source: "CRM_WON", weight: 20 }], curve: { mode: "LINEAR", gatePct: 60, accelerator: 1.5, capPct: 150 } }, undefined, D);
  await inc.setMembers(t, C, s1.id, { members: members.map((r: any) => ({ employeeId: r.employeeId })) });
  // this month's targets set around what each has done so far, so the board shows one ahead, one near, one behind
  const round = (v: number, to = 1000) => Math.max(to, Math.round(v / to) * to);
  const targetsFor = async (date: string, factors: number[]) => {
    const pv = await inc.preview(t, C, s1.id, { period: date }), rows: any[] = [];
    pv.lines.forEach((l, i) => { const f = factors[i % factors.length]; for (const k of l.kpis) { const a = Number(k.actual || 0); if (a <= 0 && k.key === "CRM_WON") continue; /* no opportunity won: no target, and the measure stays out of his score */ rows.push({ employeeId: l.employeeId, kpi: k.key, target: a > 0 ? round(a * f) : 40000 }); } });
    await inc.saveTargets(t, C, s1.id, { period: date, rows });
  };
  const elapsed = Number(td.slice(8)) / new Date(Date.UTC(Number(td.slice(0, 4)), Number(td.slice(5, 7)), 0)).getUTCDate();
  // achieved so far, as a share of the target: ahead of the days passed, near them, well behind them
  await targetsFor(td, [Math.min(1.25, elapsed * 1.25 + 0.05), Math.max(0.08, elapsed * 0.9), Math.max(0.05, elapsed * 0.5)].map((x) => 1 / x));
  // last month: settled, approved and accrued — the incentives are owed until they are paid
  const prev = addDays(td.slice(0, 8) + "01", -1);
  try { await t.savepoint(async () => { await targetsFor(prev, [0.9, 1.05, 1.4]); const run = await inc.createRun(t, C, { name: user.name }, s1.id, { period: prev }, D); await inc.approveRun(t, C, { name: user.name }, run.id); if (run.total > 0) await inc.payRun(t, C, user.name, run.id, { via: "JOURNAL", date: td.slice(0, 8) + "01" }); }); }
  catch (e) { console.error("[demo] incentive run", (e as any)?.message); }
  // everyone, every quarter, on the establishment's sales — in steps
  const s2 = await inc.saveScheme(t, C, { name: "حافز الربع لجميع الموظفين", description: "على صافي مبيعات المنشأة في الربع", period: "QUARTER", basis: "BASIC", basisValue: 15, kpis: [{ source: "COMPANY_SALES", weight: 100 }],
    curve: { mode: "STEPS", steps: [{ from: 80, pay: 50 }, { from: 100, pay: 100 }, { from: 120, pay: 150 }] } }, undefined, D);
  await inc.setMembers(t, C, s2.id, { members: emps.slice(0, 6).map((e: any) => ({ employeeId: e.id })) });
  const q = await inc.preview(t, C, s2.id, { period: td });
  const sold = Number(q.lines[0]?.kpis[0]?.actual || 0);
  await inc.saveTargets(t, C, s2.id, { period: td, rows: q.lines.map((l) => ({ employeeId: l.employeeId, kpi: "COMPANY_SALES", target: sold > 0 ? round(sold / Math.max(0.2, q.elapsedPct / 100) * 0.95, 5000) : 500000 })) });

  // ── a purchase at a higher price: «cost went up» has something to show ──
  try { await t.savepoint(async () => {
    const p = await t.maybe(`SELECT l.product_id, i.partner_id, (l.net_amount*COALESCE(i.exchange_rate,1)) / NULLIF(l.qty*COALESCE(l.factor,1),0) unit FROM invoice_lines l JOIN invoices i ON i.id=l.invoice_id JOIN products pr ON pr.id=l.product_id
        WHERE i.company_id=$1 AND i.is_demo AND i.direction='PURCHASE' AND i.kind='INVOICE' AND i.status='POSTED' AND pr.type='STOCK' AND pr.sale_class='STOCK' AND pr.is_active AND l.qty > 0 AND COALESCE(l.factor,1)=1 AND COALESCE(i.exchange_rate,1)=1 ORDER BY i.date DESC, i.created_at DESC LIMIT 1`, [C]);
    if (!p || !(Number(p.unit) > 0)) return;
    const d = await saveDraft(t, company, user.name, { direction: "PURCHASE", kind: "INVOICE", date: addDays(td, -1), partnerId: p.partnerId, supplierRef: "CRM-UP-1", pricesIncludeVat: false, isDemo: true, lines: [{ productId: p.productId, qty: 6, unitPrice: r2(Number(p.unit) * 1.18), taxCode: "S" }] } as any);
    await postInvoice(t, company, d.id, user.name, {} as any);
  }); } catch (e) { console.error("[demo] cost rise example", (e as any)?.message); }
}
