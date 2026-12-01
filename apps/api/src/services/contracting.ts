/**
 * 3.70.0 — contracting: contracts on projects, the bill of quantities, variation orders, progress certificates (مستخلصات),
 * advance payments, their recovery and retention.
 *
 * Two sides, one engine:
 *  • CLIENT — the contract with the owner. Billed by sales tax invoices; retention is a receivable; the advance is a
 *    liability («دفعات مقدمة من عملاء العقود») invoiced with its tax when received.
 *  • SUBCONTRACT — a subcontractor's contract. Billed by purchase invoices; retention is a payable; the advance is an
 *    asset («دفعات مقدمة لمقاولي الباطن»).
 *
 * The accounting of a certificate, CLIENT side (SUBCONTRACT mirrors it on the purchase side):
 *  1. a tax invoice for the work done this period (cumulative − previous): Dr customer / Cr contract revenue, Cr output VAT;
 *  2. the advance recovered from it: a credit note on the advance invoice (reason: recovery) — Dr advances, Dr output VAT /
 *     Cr customer — so the tax charged on the advance comes back exactly as the advance is consumed, and over the contract
 *     the tax equals the tax on the work. The credit note is set off against the certificate's invoice;
 *  3. retention: Dr retention receivable / Cr customer, set off against the invoice too. Collected later: Dr cash / Cr
 *     retention receivable.
 * So the customer owes the net of the certificate, the receivable ledger keeps matching the open documents, and the
 * retention account always equals the retention held on the contracts (a check in «فحص التطابق»).
 */
import { Db } from "../db/pool";
import { bad, conflict, num, r2, isDate, today, TAX_CODES, D } from "../lib/core";
import { post, reverse, assertOpenDate, nextNumber } from "../accounting/engine";
import { saveDraft, postInvoice, applySettlement } from "./invoices";
import { ensureNear } from "./manufacturing";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const uid = (x: any) => (UUID.test(String(x || "")) ? String(x) : null);
const n = (x: any) => Number(x || 0);
const r3 = (x: number) => Math.round(x * 1000) / 1000;
const iso = (d: any) => (d ? (d instanceof Date ? new Date(d.getTime() + 3 * 3600e3).toISOString() : String(d)).slice(0, 10) : null);
const txt = (x: any, max = 300) => (x === undefined || x === null || String(x).trim() === "" ? null : String(x).trim().slice(0, max));
export const SIDES: Record<string, string> = { CLIENT: "عقد مع المالك (إيراد)", SUBCONTRACT: "عقد مقاول باطن (تكلفة)" };
export const STATUS_AR: Record<string, string> = { DRAFT: "مسودة", ACTIVE: "سارٍ", COMPLETED: "مكتمل (صدر الختامي)", CLOSED: "مغلق", CANCELLED: "ملغى" };

/** The accounts of each side, created next to their natural neighbours the first time they are needed. */
export async function contractAccounts(t: Db, C: string, side: string) {
  if (side === "SUBCONTRACT") return {
    work: await ensureNear(t, C, "SUBCONTRACT_COST", "PURCHASE_EXPENSE", "تكلفة مقاولي الباطن", "Subcontractor Costs", 30),
    advances: await ensureNear(t, C, "SUB_ADVANCES", "PREPAID", "دفعات مقدمة لمقاولي الباطن", "Advances to Subcontractors", 30),
    retention: await ensureNear(t, C, "RETENTION_PAY", "AP", "محتجزات ضمان أعمال مقاولي الباطن", "Retention Payable", 30),
  };
  return {
    work: await ensureNear(t, C, "CONTRACT_REVENUE", "SERVICE_REVENUE", "إيرادات العقود (المستخلصات)", "Contract Revenue", 30),
    advances: await ensureNear(t, C, "CONTRACT_ADVANCES", "DEFERRED_REVENUE", "دفعات مقدمة من عملاء العقود", "Contract Advances from Customers", 30),
    retention: await ensureNear(t, C, "RETENTION_REC", "AR", "محتجزات ضمان أعمال لدى العملاء", "Retention Receivable", 30),
  };
}

const vatOf = (code: string, net: number) => r2(D(net).times(TAX_CODES[code]?.rate || 0).div(100));

// ───────────────────────── the contract ─────────────────────────
function cleanItems(items: any): { code: string; description: string; unit: string | null; qty: number; rate: number }[] {
  if (!Array.isArray(items)) return [];
  const out = items.map((x: any, i: number) => ({ code: String(x.code || "").trim().slice(0, 30) || String(i + 1), description: String(x.description || "").trim().slice(0, 300), unit: txt(x.unit, 20), qty: r3(num(x.qty)), rate: Math.round(num(x.rate) * 10000) / 10000 }))
    .filter((x) => x.description || x.qty || x.rate);
  out.forEach((x, i) => {
    if (!x.description) throw bad(`اكتب وصف البند ${i + 1} في جدول الكميات`);
    if (x.qty < 0 || x.rate < 0) throw bad(`الكمية والسعر في البند «${x.code}» لا يكونان سالبين`);
  });
  const seen = new Set<string>(); for (const x of out) { if (seen.has(x.code)) throw bad(`رقم البند «${x.code}» مكرر في جدول الكميات`); seen.add(x.code); }
  if (out.length > 500) throw bad("حتى 500 بند في جدول الكميات");
  return out;
}

export async function saveContract(t: Db, C: string, user: string, b: any, id?: string) {
  const cur = id ? await t.one(`SELECT * FROM proj_contracts WHERE id=$1 AND company_id=$2 FOR UPDATE`, [uid(id), C], "العقد غير موجود") : null;
  if (cur && ["CLOSED", "CANCELLED"].includes(cur.status)) throw conflict("العقد مغلق");
  const side = cur ? cur.side : b.side === "SUBCONTRACT" ? "SUBCONTRACT" : "CLIENT";
  const title = txt(b.title, 200); if (!title) throw bad("اكتب اسم العقد");
  const partnerId = uid(b.partnerId); if (!partnerId) throw bad(side === "CLIENT" ? "اختر العميل (المالك)" : "اختر مقاول الباطن");
  const partner = await t.one(`SELECT id, name, is_customer, is_supplier FROM partners WHERE id=$1 AND company_id=$2`, [partnerId, C], "الطرف غير موجود");
  if (side === "CLIENT" && !partner.isCustomer) throw bad(`«${partner.name}» ليس عميلاً — فعّل «عميل» في ملفه`);
  if (side === "SUBCONTRACT" && !partner.isSupplier) throw bad(`«${partner.name}» ليس مورداً — فعّل «مورد» في ملفه`);
  const projectId = uid(b.projectId);
  if (projectId) await t.one(`SELECT id FROM cost_centers WHERE id=$1 AND company_id=$2`, [projectId, C], "المشروع غير موجود");
  const date = isDate(b.contractDate) ? String(b.contractDate) : cur ? iso(cur.contractDate)! : today();
  for (const k of ["startDate", "endDate", "handoverDate"]) if (b[k] && !isDate(b[k])) throw bad("تاريخ غير صحيح");
  const warrantyMonths = b.warrantyMonths === undefined || b.warrantyMonths === null || b.warrantyMonths === "" ? (cur ? cur.warrantyMonths : null) : Math.round(num(b.warrantyMonths));
  if (warrantyMonths !== null && (warrantyMonths < 0 || warrantyMonths > 120)) throw bad("فترة الضمان بين 0 و120 شهراً");
  if (b.startDate && b.endDate && b.endDate < b.startDate) throw bad("تاريخ النهاية قبل البداية");
  const pct = (k: string) => { const v = num(b[k]); if (v < 0 || v > 100) throw bad("النسب بين 0 و100"); return Math.round(v * 1000) / 1000; };
  const advancePct = pct("advancePct"), retentionPct = pct("retentionPct");
  const recoveryPct = b.recoveryPct === undefined || b.recoveryPct === "" || b.recoveryPct === null ? advancePct : pct("recoveryPct");
  if (advancePct > 0 && !(recoveryPct > 0)) throw bad("حدد نسبة استرداد الدفعة المقدمة من كل مستخلص");
  if (recoveryPct + retentionPct > 100) throw bad("نسبة الاسترداد مع نسبة المحتجزات أكبر من 100%");
  const taxCode = TAX_CODES[b.taxCode] && !["IM", "RC"].includes(b.taxCode) ? String(b.taxCode) : "S";
  const head: any = { side, projectId, partnerId, title, reference: txt(b.reference, 60), contractDate: date, startDate: b.startDate || null, endDate: b.endDate || null, notes: txt(b.notes, 1000), updatedAt: new Date(),
    warrantyMonths, handoverDate: b.handoverDate === undefined ? (cur ? cur.handoverDate : null) : b.handoverDate || null };
  if (!cur || cur.status === "DRAFT") Object.assign(head, { advancePct, recoveryPct, retentionPct, taxCode });
  else if (n(cur.advancePct) !== advancePct || n(cur.retentionPct) !== retentionPct || n(cur.recoveryPct) !== recoveryPct || cur.taxCode !== taxCode) {
    if (b.advancePct !== undefined || b.retentionPct !== undefined) throw conflict("نسب الدفعة المقدمة والمحتجزات والضريبة تُحدد قبل اعتماد العقد");
  }
  let row: any;
  if (cur) {
    if (cur.status !== "DRAFT" && (cur.partnerId !== partnerId)) throw conflict("الطرف لا يتغير بعد اعتماد العقد");
    row = await t.update("proj_contracts", { id: cur.id }, head);
  } else row = await t.insert("proj_contracts", { companyId: C, number: await nextNumber(t, C, side === "CLIENT" ? "CTR" : "SCT", date), ...head, isDemo: !!b.isDemo, createdBy: user });
  if (b.items !== undefined) {
    if (cur && cur.status !== "DRAFT") throw conflict("جدول الكميات بعد اعتماد العقد يتغير بأوامر التغيير فقط");
    const items = cleanItems(b.items);
    await t.exec(`DELETE FROM proj_boq_items WHERE contract_id=$1`, [row.id]);
    let i = 0; for (const x of items) await t.insert("proj_boq_items", { companyId: C, contractId: row.id, ...x, sort: i++ });
  }
  return getContract(t, C, row.id);
}

export async function activateContract(t: Db, C: string, id: string) {
  const ct = await t.one(`SELECT * FROM proj_contracts WHERE id=$1 AND company_id=$2 FOR UPDATE`, [uid(id), C], "العقد غير موجود");
  if (ct.status !== "DRAFT") throw conflict("العقد معتمد مسبقاً");
  const v = await t.one(`SELECT COUNT(*)::int c, COALESCE(SUM(qty*rate),0) v FROM proj_boq_items WHERE contract_id=$1`, [ct.id]);
  if (!v.c || !(n(v.v) > 0)) throw bad("أدخل جدول الكميات (بند واحد على الأقل بقيمة) قبل اعتماد العقد");
  await contractAccounts(t, C, ct.side);
  await t.exec(`UPDATE proj_contracts SET status='ACTIVE', updated_at=now() WHERE id=$1`, [ct.id]);
  return getContract(t, C, ct.id);
}
export async function setContractStatus(t: Db, C: string, id: string, status: string) {
  const ct = await t.one(`SELECT * FROM proj_contracts WHERE id=$1 AND company_id=$2 FOR UPDATE`, [uid(id), C], "العقد غير موجود");
  if (status === "CANCELLED") {
    if (ct.status !== "DRAFT" && ((await t.one(`SELECT COUNT(*)::int c FROM proj_certificates WHERE contract_id=$1 AND status='POSTED'`, [ct.id])).c || ct.advanceInvoiceId)) throw conflict("عقد عليه مستخلصات أو دفعة مقدمة لا يُلغى — أغلقه");
  } else if (status === "CLOSED") {
    if (!["ACTIVE", "COMPLETED"].includes(ct.status)) throw conflict("لا يُغلق إلا عقد سارٍ أو مكتمل");
    if (r2(n(ct.retentionHeld) - n(ct.retentionReleased)) > 0.004) throw conflict(`بقي من المحتجزات ${r2(n(ct.retentionHeld) - n(ct.retentionReleased))} — ${ct.side === "CLIENT" ? "حصّلها" : "اصرفها"} أولاً`);
    if (r2(n(ct.advanceNet) - n(ct.recoveredNet)) > 0.004) throw conflict("الدفعة المقدمة لم تُسترد بالكامل — اجعل آخر مستخلص «ختامياً»");
  } else if (status === "ACTIVE") {
    if (ct.status !== "COMPLETED" && ct.status !== "CLOSED") throw conflict("الحالة غير صحيحة");
  } else throw bad("الحالة غير صحيحة");
  await t.exec(`UPDATE proj_contracts SET status=$2, updated_at=now() WHERE id=$1`, [ct.id, status]);
  return getContract(t, C, ct.id);
}
export async function deleteContract(t: Db, C: string, id: string) {
  const ct = await t.one(`SELECT * FROM proj_contracts WHERE id=$1 AND company_id=$2`, [uid(id), C], "العقد غير موجود");
  if (ct.status !== "DRAFT") throw conflict("يُحذف العقد المسودة فقط — العقد المعتمد يُلغى أو يُغلق");
  await t.exec(`DELETE FROM proj_contracts WHERE id=$1`, [ct.id]);
}

// ───────────────────────── advance payment ─────────────────────────
export async function advanceInvoice(t: Db, company: any, user: string, id: string, b: any = {}) {
  const C = company.id;
  const ct = await t.one(`SELECT * FROM proj_contracts WHERE id=$1 AND company_id=$2 FOR UPDATE`, [uid(id), C], "العقد غير موجود");
  if (ct.status !== "ACTIVE") throw conflict("اعتمد العقد أولاً");
  if (ct.advanceInvoiceId) throw conflict("صدرت فاتورة الدفعة المقدمة لهذا العقد");
  const value = n((await t.one(`SELECT COALESCE(SUM(qty*rate),0) v FROM proj_boq_items WHERE contract_id=$1`, [ct.id])).v);
  const net = b.amount !== undefined && b.amount !== null && b.amount !== "" ? r2(num(b.amount)) : r2(value * n(ct.advancePct) / 100);
  if (!(net > 0)) throw bad("لا دفعة مقدمة في العقد — حدد نسبتها أو مبلغها");
  if (net > value + 0.001) throw bad("الدفعة المقدمة أكبر من قيمة العقد");
  const date = isDate(b.date) ? String(b.date) : today();
  const A = await contractAccounts(t, C, ct.side);
  const dir = ct.side === "CLIENT" ? "SALE" : "PURCHASE";
  const inv = await saveDraft(t, company, user, { direction: dir, kind: "INVOICE", date, partnerId: ct.partnerId, supplierRef: dir === "PURCHASE" ? txt(b.supplierRef, 60) || undefined : undefined,
    notes: `دفعة مقدمة — عقد ${ct.number} «${ct.title}»`, isDemo: !!ct.isDemo, pricesIncludeVat: false,
    lines: [{ description: `دفعة مقدمة ${r2(net / value * 100)}% من قيمة العقد ${ct.number}`, qty: 1, unitPrice: net, taxCode: ct.taxCode, accountId: A.advances }] } as any);
  await t.exec(`UPDATE invoices SET contract_id=$2 WHERE id=$1`, [inv.id, ct.id]);
  const posted = await postInvoice(t, company, inv.id, user, { overrideCreditLimit: !!b.overrideCreditLimit });
  await t.exec(`UPDATE proj_contracts SET advance_invoice_id=$2, advance_net=$3, updated_at=now() WHERE id=$1`, [ct.id, inv.id, r2(n(posted.taxable))]);
  return getContract(t, C, ct.id);
}

// ───────────────────────── variation orders ─────────────────────────
export async function saveVariation(t: Db, C: string, user: string, contractId: string, b: any, id?: string) {
  const ct = await t.one(`SELECT * FROM proj_contracts WHERE id=$1 AND company_id=$2`, [uid(contractId), C], "العقد غير موجود");
  if (ct.status !== "ACTIVE") throw conflict("أوامر التغيير على عقد سارٍ");
  const items = await t.rows(`SELECT * FROM proj_boq_items WHERE contract_id=$1`, [ct.id]);
  const certified = await certifiedQty(t, ct.id);
  const title = txt(b.title, 200); if (!title) throw bad("اكتب عنوان أمر التغيير");
  const date = isDate(b.date) ? String(b.date) : today();
  const lines = (Array.isArray(b.lines) ? b.lines : []).map((l: any, i: number) => {
    const it = uid(l.itemId) ? items.find((x) => x.id === l.itemId) : null;
    if (l.itemId && !it) throw bad(`البند في السطر ${i + 1} لا يخص العقد`);
    const qtyDelta = r3(num(l.qtyDelta));
    if (it) {
      if (!qtyDelta) throw bad(`حدد الكمية المضافة أو المخفّضة للبند «${it.code}»`);
      if (n(it.qty) + qtyDelta < (certified.get(it.id) || 0) - 1e-6) throw bad(`لا تُخفّض كمية البند «${it.code}» تحت ما صُرف في المستخلصات (${certified.get(it.id) || 0})`);
      return { itemId: it.id, code: it.code, description: it.description, unit: it.unit, qtyDelta, rate: n(it.rate) };
    }
    const code = String(l.code || "").trim().slice(0, 30); const description = txt(l.description, 300);
    if (!code || !description) throw bad(`البند الجديد في السطر ${i + 1}: اكتب رقمه ووصفه`);
    if (items.some((x) => x.code === code)) throw bad(`رقم البند «${code}» موجود في العقد`);
    if (!(qtyDelta > 0) || num(l.rate) < 0) throw bad(`البند الجديد «${code}»: كمية موجبة وسعر`);
    return { itemId: null, code, description, unit: txt(l.unit, 20), qtyDelta, rate: Math.round(num(l.rate) * 10000) / 10000 };
  });
  if (!lines.length) throw bad("أضف بنداً واحداً على الأقل لأمر التغيير");
  const amount = r2(lines.reduce((a: number, l: any) => a + l.qtyDelta * l.rate, 0));
  const v = { title, date, reason: txt(b.reason, 500), lines: JSON.stringify(lines), amount };
  if (id) {
    const cur = await t.one(`SELECT * FROM proj_variations WHERE id=$1 AND contract_id=$2 FOR UPDATE`, [uid(id), ct.id], "أمر التغيير غير موجود");
    if (cur.status !== "DRAFT") throw conflict("أمر التغيير مقرَّر");
    await t.update("proj_variations", { id: cur.id }, v);
  } else {
    const k = await t.one(`SELECT COUNT(*)::int c FROM proj_variations WHERE contract_id=$1`, [ct.id]);
    await t.insert("proj_variations", { companyId: C, contractId: ct.id, number: `${ct.number}-VO${String(k.c + 1).padStart(2, "0")}`, ...v, isDemo: !!ct.isDemo, createdBy: user });
  }
  return getContract(t, C, ct.id);
}
export async function decideVariation(t: Db, C: string, user: string, id: string, approve: boolean) {
  const vo = await t.one(`SELECT v.*, c.status cstatus FROM proj_variations v JOIN proj_contracts c ON c.id=v.contract_id WHERE v.id=$1 AND v.company_id=$2 FOR UPDATE OF v`, [uid(id), C], "أمر التغيير غير موجود");
  if (vo.status !== "DRAFT") throw conflict("أمر التغيير مقرَّر مسبقاً");
  if (approve) {
    if (vo.cstatus !== "ACTIVE") throw conflict("العقد غير سارٍ");
    const certified = await certifiedQty(t, vo.contractId);
    const max = n((await t.one(`SELECT COALESCE(MAX(sort),0) m FROM proj_boq_items WHERE contract_id=$1`, [vo.contractId])).m);
    let s = max + 1;
    for (const l of vo.lines || []) {
      if (l.itemId) {
        const it = await t.one(`SELECT * FROM proj_boq_items WHERE id=$1 AND contract_id=$2 FOR UPDATE`, [l.itemId, vo.contractId], "بند غير موجود");
        if (n(it.qty) + n(l.qtyDelta) < (certified.get(it.id) || 0) - 1e-6) throw conflict(`كمية البند «${it.code}» ستقل عمّا صُرف`);
        await t.exec(`UPDATE proj_boq_items SET qty=qty+$2 WHERE id=$1`, [it.id, n(l.qtyDelta)]);
      } else {
        if (await t.maybe(`SELECT 1 FROM proj_boq_items WHERE contract_id=$1 AND code=$2`, [vo.contractId, l.code])) throw conflict(`رقم البند «${l.code}» أُضيف للعقد بعد إعداد أمر التغيير`);
        await t.insert("proj_boq_items", { companyId: C, contractId: vo.contractId, code: l.code, description: l.description, unit: l.unit, qty: n(l.qtyDelta), rate: n(l.rate), variationId: vo.id, sort: s++ });
      }
    }
  }
  await t.exec(`UPDATE proj_variations SET status=$2, decided_by=$3, decided_at=now() WHERE id=$1`, [vo.id, approve ? "APPROVED" : "REJECTED", user]);
  return getContract(t, C, vo.contractId);
}
export async function deleteVariation(t: Db, C: string, id: string) {
  const vo = await t.one(`SELECT * FROM proj_variations WHERE id=$1 AND company_id=$2`, [uid(id), C], "أمر التغيير غير موجود");
  if (vo.status !== "DRAFT") throw conflict("أمر التغيير المقرَّر لا يُحذف");
  await t.exec(`DELETE FROM proj_variations WHERE id=$1`, [vo.id]);
  return getContract(t, C, vo.contractId);
}

// ───────────────────────── progress certificates ─────────────────────────
async function certifiedQty(t: Db, contractId: string) {
  const last = await t.maybe(`SELECT lines FROM proj_certificates WHERE contract_id=$1 AND status='POSTED' ORDER BY seq DESC LIMIT 1`, [contractId]);
  return new Map<string, number>((last?.lines || []).map((l: any) => [l.itemId, n(l.cumQty)]));
}
/** Builds a certificate's lines and figures from the cumulative quantities measured to date. */
async function buildCertificate(t: Db, ct: any, given: any[], isFinal: boolean) {
  const items = await t.rows(`SELECT * FROM proj_boq_items WHERE contract_id=$1 ORDER BY sort, code`, [ct.id]);
  const prev = await certifiedQty(t, ct.id);
  const want = new Map<string, number>();
  for (const g of Array.isArray(given) ? given : []) {
    const id = uid(g.itemId); if (!id) continue;
    if (!items.some((x) => x.id === id)) throw bad("بند لا يخص العقد");
    want.set(id, r3(num(g.cumQty)));
  }
  const lines = items.map((it) => {
    const prevQty = prev.get(it.id) || 0;
    const cumQty = want.has(it.id) ? want.get(it.id)! : prevQty;
    if (cumQty < prevQty - 1e-6) throw bad(`الكمية التراكمية للبند «${it.code}» (${cumQty}) أقل من المصروف في المستخلص السابق (${prevQty})`);
    if (cumQty > n(it.qty) + 1e-6) throw bad(`الكمية التراكمية للبند «${it.code}» (${cumQty}) تتجاوز كمية العقد (${n(it.qty)}) — أصدر أمر تغيير`);
    const thisQty = r3(cumQty - prevQty), rate = n(it.rate);
    return { itemId: it.id, code: it.code, description: it.description, unit: it.unit, qty: n(it.qty), rate, prevQty, cumQty, thisQty, thisValue: r2(thisQty * rate), cumValue: r2(cumQty * rate) };
  });
  const work = r2(lines.reduce((a, l) => a + l.thisValue, 0)), cum = r2(lines.reduce((a, l) => a + l.cumValue, 0));
  const retention = r2(work * n(ct.retentionPct) / 100);
  const outstanding = r2(n(ct.advanceNet) - n(ct.recoveredNet));
  const recovery = Math.max(0, isFinal ? outstanding : Math.min(outstanding, r2(work * n(ct.recoveryPct) / 100)));
  const vat = r2(vatOf(ct.taxCode, work) - vatOf(ct.taxCode, recovery));
  const netDue = r2(work + vatOf(ct.taxCode, work) - retention - recovery - vatOf(ct.taxCode, recovery));
  return { lines, work, cum, retention, recovery, vat, netDue };
}
export async function saveCertificate(t: Db, C: string, user: string, contractId: string, b: any, id?: string) {
  const ct = await t.one(`SELECT * FROM proj_contracts WHERE id=$1 AND company_id=$2 FOR UPDATE`, [uid(contractId), C], "العقد غير موجود");
  if (ct.status !== "ACTIVE") throw conflict(ct.status === "COMPLETED" ? "صدر المستخلص الختامي لهذا العقد" : "المستخلصات على عقد سارٍ");
  const cur = id ? await t.one(`SELECT * FROM proj_certificates WHERE id=$1 AND contract_id=$2 FOR UPDATE`, [uid(id), ct.id], "المستخلص غير موجود") : null;
  if (cur && cur.status !== "DRAFT") throw conflict("المستخلص مرحَّل");
  if (!cur && (await t.maybe(`SELECT number FROM proj_certificates WHERE contract_id=$1 AND status='DRAFT'`, [ct.id]))) throw conflict("للعقد مستخلص مسودة — أكمله أو احذفه أولاً");
  const date = isDate(b.date) ? String(b.date) : today();
  for (const k of ["periodFrom", "periodTo"]) if (b[k] && !isDate(b[k])) throw bad("تاريخ الفترة غير صحيح");
  const isFinal = !!b.isFinal;
  const c = await buildCertificate(t, ct, b.lines, isFinal);
  const v: any = { date, periodFrom: b.periodFrom || null, periodTo: b.periodTo || null, isFinal, lines: JSON.stringify(c.lines), workValue: c.work, cumValue: c.cum, retention: c.retention, recoveryNet: c.recovery, vat: c.vat, netDue: c.netDue, approvedRef: txt(b.approvedRef, 80), notes: txt(b.notes, 1000) };
  let row: any;
  if (cur) row = await t.update("proj_certificates", { id: cur.id }, v);
  else {
    const seq = n((await t.one(`SELECT COALESCE(MAX(seq),0) s FROM proj_certificates WHERE contract_id=$1`, [ct.id])).s) + 1;
    row = await t.insert("proj_certificates", { companyId: C, contractId: ct.id, seq, number: `${ct.number}-${String(seq).padStart(2, "0")}`, ...v, status: "DRAFT", isDemo: !!ct.isDemo, createdBy: user });
  }
  return getCertificate(t, C, row.id);
}
export async function deleteCertificate(t: Db, C: string, id: string) {
  const c = await t.one(`SELECT * FROM proj_certificates WHERE id=$1 AND company_id=$2`, [uid(id), C], "المستخلص غير موجود");
  if (c.status !== "DRAFT") throw conflict("المستخلص المرحَّل لا يُحذف");
  await t.exec(`DELETE FROM proj_certificates WHERE id=$1`, [c.id]);
}

/** Posts a certificate: the work invoice, the advance recovered by a credit note on the advance invoice, and retention. */
export async function postCertificate(t: Db, company: any, user: string, id: string, opts: { overrideCreditLimit?: boolean } = {}) {
  const C = company.id;
  const c0 = await t.one(`SELECT * FROM proj_certificates WHERE id=$1 AND company_id=$2 FOR UPDATE`, [uid(id), C], "المستخلص غير موجود");
  if (c0.status !== "DRAFT") throw conflict("المستخلص مرحَّل مسبقاً");
  const ct = await t.one(`SELECT * FROM proj_contracts WHERE id=$1 FOR UPDATE`, [c0.contractId]);
  if (ct.status !== "ACTIVE") throw conflict("العقد غير سارٍ");
  await assertOpenDate(t, C, iso(c0.date)!);
  // figures again, from what is posted now (another certificate or a variation may have moved since the draft)
  const c = await buildCertificate(t, ct, (c0.lines || []).map((l: any) => ({ itemId: l.itemId, cumQty: l.cumQty })), c0.isFinal);
  if (!(c.work > 0) && !(c.recovery > 0)) throw bad("لا أعمال في هذا المستخلص — أدخل الكميات التراكمية المنفذة");
  const A = await contractAccounts(t, C, ct.side);
  const sale = ct.side === "CLIENT", dir = sale ? "SALE" : "PURCHASE", date = iso(c0.date)!;
  const label = `مستخلص ${c0.isFinal ? "ختامي " : ""}رقم ${c0.seq} — عقد ${ct.number}`;
  let invId: string | null = null;
  if (c.work > 0) {
    const inv = await saveDraft(t, company, user, { direction: dir, kind: "INVOICE", date, partnerId: ct.partnerId, costCenterId: ct.projectId || undefined, pricesIncludeVat: false, isDemo: !!ct.isDemo,
      supplierRef: sale ? undefined : `${c0.number}`, notes: `${label}${c0.periodTo ? ` — أعمال حتى ${iso(c0.periodTo)}` : ""}${c0.approvedRef ? ` — اعتماد ${c0.approvedRef}` : ""}`,
      lines: c.lines.filter((l) => l.thisQty > 0).map((l) => ({ description: `${l.code} — ${l.description}`, qty: l.thisQty, unitPrice: l.rate, taxCode: ct.taxCode, accountId: A.work })) } as any);
    await t.exec(`UPDATE invoices SET contract_id=$2 WHERE id=$1`, [inv.id, ct.id]);
    await postInvoice(t, company, inv.id, user, { overrideCreditLimit: !!opts.overrideCreditLimit });
    invId = inv.id;
  }
  const inv = invId ? await t.one(`SELECT * FROM invoices WHERE id=$1`, [invId]) : null;
  const work = inv ? r2(n(inv.taxable)) : 0;
  // the advance recovered: a credit note on the advance invoice, set off against this certificate's invoice
  let noteId: string | null = null, recoveryApplied = 0;
  if (c.recovery > 0) {
    if (!ct.advanceInvoiceId) throw conflict("لا فاتورة دفعة مقدمة لهذا العقد");
    const note = await saveDraft(t, company, user, { direction: dir, kind: "CREDIT_NOTE", date, partnerId: ct.partnerId, originId: ct.advanceInvoiceId, pricesIncludeVat: false, isDemo: !!ct.isDemo,
      reason: `استرداد الدفعة المقدمة من ${label}`, notes: `استرداد دفعة مقدمة — ${label}`,
      lines: [{ description: `استرداد دفعة مقدمة — ${label}`, qty: 1, unitPrice: c.recovery, taxCode: ct.taxCode, accountId: A.advances }] } as any);
    await t.exec(`UPDATE invoices SET contract_id=$2 WHERE id=$1`, [note.id, ct.id]);
    await postInvoice(t, company, note.id, user);
    noteId = note.id;
    const cn = await t.one(`SELECT total, amount_paid FROM invoices WHERE id=$1`, [note.id]);
    const open = r2(n(cn.total) - n(cn.amountPaid));
    if (inv && open > 0) {
      const apply = Math.min(open, r2(n(inv.total) - n(inv.amountPaid)));
      if (apply > 0) { await applySettlement(t, inv.id, apply); await applySettlement(t, note.id, apply); recoveryApplied = apply; }
    }
  }
  // retention held: moved from the customer (or the subcontractor) to the retention account
  let retEntry: string | null = null;
  const retention = r2(work * n(ct.retentionPct) / 100);
  if (retention > 0 && inv) {
    const due = r2(n((await t.one(`SELECT total - amount_paid d FROM invoices WHERE id=$1`, [inv.id])).d));
    if (retention > due + 0.001) throw conflict("المحتجزات أكبر من المتبقي على فاتورة المستخلص");
    const e = await post(t, C, { date, type: "MANUAL", sourceType: "CONTRACT", sourceId: ct.id, reference: c0.number, memo: `محتجزات ضمان ${n(ct.retentionPct)}% — ${label}`, isDemo: !!ct.isDemo, createdBy: user,
      lines: sale
        ? [{ account: A.retention, debit: retention, partnerId: ct.partnerId, description: `محتجزات ${label}` }, { key: "AR", credit: retention, partnerId: ct.partnerId, description: `محتجزات ${label}` }]
        : [{ key: "AP", debit: retention, partnerId: ct.partnerId, description: `محتجزات ${label}` }, { account: A.retention, credit: retention, partnerId: ct.partnerId, description: `محتجزات ${label}` }] });
    await applySettlement(t, inv.id, retention);
    retEntry = e!.id;
    await t.insert("proj_retention_moves", { companyId: C, contractId: ct.id, kind: "HELD", date, amount: retention, certificateId: c0.id, entryId: e!.id, isDemo: !!ct.isDemo, createdBy: user });
  }
  const vat = r2((inv ? n(inv.vatTotal) : 0) - (noteId ? n((await t.one(`SELECT vat_total FROM invoices WHERE id=$1`, [noteId])).vatTotal) : 0));
  const recoveryGross = noteId ? n((await t.one(`SELECT total FROM invoices WHERE id=$1`, [noteId])).total) : 0;
  const netDue = r2((inv ? n(inv.total) : 0) - retention - recoveryGross);
  await t.exec(`UPDATE proj_certificates SET status='POSTED', lines=$2, work_value=$3, cum_value=$4, retention=$5, recovery_net=$6, vat=$7, net_due=$8, invoice_id=$9, recovery_note_id=$10, retention_entry_id=$11, recovery_applied=$12, posted_at=now() WHERE id=$1`,
    [c0.id, JSON.stringify(c.lines), work, c.cum, retention, c.recovery, vat, netDue, invId, noteId, retEntry, recoveryApplied]);
  await t.exec(`UPDATE proj_contracts SET recovered_net=recovered_net+$2, retention_held=retention_held+$3, status=CASE WHEN $4 THEN 'COMPLETED' ELSE status END, updated_at=now() WHERE id=$1`, [ct.id, c.recovery, retention, !!c0.isFinal]);
  return getCertificate(t, C, c0.id);
}

/**
 * 3.71.0 — cancels the LAST posted certificate of a contract, while nothing has been paid on its invoice. A posted tax
 * invoice is never deleted: the certificate is undone by documents that the tax return and the ledger understand —
 *  1. the retention entry is reversed and its settlement taken off the invoice;
 *  2. the recovery credit note's set-off against the invoice is taken off both;
 *  3. a credit note for the whole certificate invoice (reason: certificate cancelled), which settles it in full;
 *  4. the advance recovery is given back by a debit note on the advance invoice, set off against the recovery credit note.
 * So the customer (or subcontractor) owes what he owed before the certificate, the advance outstanding and the retention
 * held return to what they were, and the next certificate starts again from the quantities of the one before.
 */
export async function cancelCertificate(t: Db, company: any, user: string, id: string, b: any = {}) {
  const C = company.id;
  const c0 = await t.one(`SELECT * FROM proj_certificates WHERE id=$1 AND company_id=$2 FOR UPDATE`, [uid(id), C], "المستخلص غير موجود");
  if (c0.status === "DRAFT") throw conflict("المستخلص مسودة — احذفه بدل إلغائه");
  if (c0.status !== "POSTED") throw conflict("المستخلص ملغى مسبقاً");
  const ct = await t.one(`SELECT * FROM proj_contracts WHERE id=$1 FOR UPDATE`, [c0.contractId]);
  if (["CLOSED", "CANCELLED"].includes(ct.status)) throw conflict("العقد مغلق — أعد فتحه أولاً");
  const later = await t.maybe(`SELECT number, status FROM proj_certificates WHERE contract_id=$1 AND id<>$2 AND (status='DRAFT' OR (status='POSTED' AND seq>$3)) ORDER BY seq DESC LIMIT 1`, [ct.id, c0.id, c0.seq]);
  if (later) throw conflict(later.status === "DRAFT" ? `على العقد مستخلص مسودة (${later.number}) — احذفه أولاً` : `يُلغى آخر مستخلص فقط — بعده ${later.number}`);
  const reason = txt(b.reason, 300); if (!reason) throw bad("اكتب سبب الإلغاء");
  const date = isDate(b.date) ? String(b.date) : today();
  if (date < iso(c0.date)!) throw bad("تاريخ الإلغاء قبل تاريخ المستخلص");
  await assertOpenDate(t, C, date);
  const retention = n(c0.retention);
  if (retention > 0 && r2(n(ct.retentionHeld) - n(ct.retentionReleased)) < retention - 0.004) throw conflict("حُصّل أو صُرف من محتجزات العقد ما يجعل محتجزات هذا المستخلص غير متاحة — لا يُلغى");
  const inv = c0.invoiceId ? await t.one(`SELECT * FROM invoices WHERE id=$1 FOR UPDATE`, [c0.invoiceId]) : null;
  const note = c0.recoveryNoteId ? await t.one(`SELECT * FROM invoices WHERE id=$1 FOR UPDATE`, [c0.recoveryNoteId]) : null;
  // nothing paid on the certificate's invoice other than the retention and the recovery set off by the certificate itself
  if (inv) {
    const touched = await t.maybe(`SELECT number FROM payments WHERE company_id=$1 AND status='POSTED' AND allocations @> jsonb_build_array(jsonb_build_object('invoiceId', $2::text))
      UNION ALL SELECT number FROM partner_setoffs WHERE company_id=$1 AND status='POSTED' AND allocations @> jsonb_build_array(jsonb_build_object('invoiceId', $2::text)) LIMIT 1`, [C, inv.id]);
    if (touched) throw conflict(`على فاتورة المستخلص ${inv.number} سداد (${touched.number}) — ألغِ السداد أولاً`);
    const other = await t.maybe(`SELECT number FROM invoices WHERE origin_id=$1 AND status='POSTED' AND kind IN ('CREDIT_NOTE','DEBIT_NOTE') LIMIT 1`, [inv.id]);
    if (other) throw conflict(`على فاتورة المستخلص إشعار ${other.number} — لا يُلغى المستخلص`);
  }
  const recApplied = inv ? (c0.recoveryApplied !== null && c0.recoveryApplied !== undefined ? n(c0.recoveryApplied) : r2(n(inv.amountPaid) - retention)) : 0;
  if (inv && Math.abs(r2(n(inv.amountPaid) - retention - recApplied)) > 0.01) throw conflict(`على فاتورة المستخلص ${inv.number} مبالغ مسددة — ألغِ السداد أولاً`);
  const A = await contractAccounts(t, C, ct.side);
  const sale = ct.side === "CLIENT", dir = sale ? "SALE" : "PURCHASE";
  const label = `المستخلص ${c0.number} — عقد ${ct.number}`;
  // 1. the retention
  if (retention > 0 && c0.retentionEntryId && inv) {
    await reverse(t, C, c0.retentionEntryId, date, `إلغاء محتجزات ${label}`, user);
    await applySettlement(t, inv.id, -retention);
    await t.insert("proj_retention_moves", { companyId: C, contractId: ct.id, kind: "HELD", date, amount: -retention, certificateId: c0.id, notes: `إلغاء ${label}`, isDemo: !!ct.isDemo, createdBy: user });
  }
  // 2. the recovery set-off
  if (recApplied > 0 && inv && note) { await applySettlement(t, inv.id, -recApplied); await applySettlement(t, note.id, -recApplied); }
  // 3. the certificate's invoice, credited in full
  let cnId: string | null = null;
  if (inv) {
    const lines = await t.rows(`SELECT description, qty, unit_price, tax_code, account_id FROM invoice_lines WHERE invoice_id=$1 ORDER BY sort`, [inv.id]);
    const cn = await saveDraft(t, company, user, { direction: dir, kind: "CREDIT_NOTE", date, partnerId: ct.partnerId, originId: inv.id, costCenterId: ct.projectId || undefined, pricesIncludeVat: false, isDemo: !!ct.isDemo,
      reason: `إلغاء ${label}: ${reason}`, notes: `إلغاء ${label}`, supplierRef: sale ? undefined : `${c0.number}-X`,
      lines: lines.map((l: any) => ({ description: l.description, qty: n(l.qty), unitPrice: n(l.unitPrice), taxCode: l.taxCode, accountId: l.accountId })) } as any);
    await t.exec(`UPDATE invoices SET contract_id=$2 WHERE id=$1`, [cn.id, ct.id]);
    await postInvoice(t, company, cn.id, user, { overrideCreditLimit: true });
    cnId = cn.id;
  }
  // 4. the advance recovery given back
  let dnId: string | null = null;
  if (note && n(c0.recoveryNet) > 0) {
    const dn = await saveDraft(t, company, user, { direction: dir, kind: "DEBIT_NOTE", date, partnerId: ct.partnerId, originId: ct.advanceInvoiceId, pricesIncludeVat: false, isDemo: !!ct.isDemo,
      reason: `إلغاء استرداد الدفعة المقدمة من ${label}`, notes: `إلغاء استرداد دفعة مقدمة — ${label}`, supplierRef: sale ? undefined : `${c0.number}-R`,
      lines: [{ description: `إلغاء استرداد دفعة مقدمة — ${label}`, qty: 1, unitPrice: n(c0.recoveryNet), taxCode: ct.taxCode, accountId: A.advances }] } as any);
    await t.exec(`UPDATE invoices SET contract_id=$2 WHERE id=$1`, [dn.id, ct.id]);
    await postInvoice(t, company, dn.id, user, { overrideCreditLimit: true });
    dnId = dn.id;
    const a = await t.one(`SELECT total - amount_paid o FROM invoices WHERE id=$1`, [dn.id]), bq = await t.one(`SELECT total - amount_paid o FROM invoices WHERE id=$1`, [note.id]);
    const apply = r2(Math.min(n(a.o), n(bq.o)));
    if (apply > 0) { await applySettlement(t, dn.id, apply); await applySettlement(t, note.id, apply); }
  }
  await t.exec(`UPDATE proj_certificates SET status='CANCELLED', cancelled_at=now(), cancel_reason=$2, cancel_note_id=$3, cancel_debit_id=$4 WHERE id=$1`, [c0.id, reason, cnId, dnId]);
  await t.exec(`UPDATE proj_contracts SET recovered_net=recovered_net-$2, retention_held=retention_held-$3, status=CASE WHEN status='COMPLETED' THEN 'ACTIVE' ELSE status END, updated_at=now() WHERE id=$1`, [ct.id, n(c0.recoveryNet), retention]);
  return getCertificate(t, C, c0.id);
}

/** Retention collected from the owner (CLIENT) or paid to the subcontractor (SUBCONTRACT). */
export async function releaseRetention(t: Db, C: string, user: string, contractId: string, b: any) {
  const ct = await t.one(`SELECT * FROM proj_contracts WHERE id=$1 AND company_id=$2 FOR UPDATE`, [uid(contractId), C], "العقد غير موجود");
  const left = r2(n(ct.retentionHeld) - n(ct.retentionReleased));
  const amount = b.amount === undefined || b.amount === null || b.amount === "" ? left : r2(num(b.amount));
  if (!(amount > 0)) throw bad("المبلغ يجب أن يكون أكبر من صفر");
  if (amount > left + 0.001) throw bad(`المحتجزات المتبقية ${left} فقط`);
  const cash = await t.one(`SELECT id, name_ar, is_cash_bank FROM accounts WHERE id=$1 AND company_id=$2`, [uid(b.accountId), C], "اختر الصندوق أو البنك");
  if (!cash.isCashBank) throw bad("الحساب يجب أن يكون صندوقاً أو بنكاً");
  const date = isDate(b.date) ? String(b.date) : today();
  const A = await contractAccounts(t, C, ct.side);
  const sale = ct.side === "CLIENT";
  const memo = `${sale ? "تحصيل" : "صرف"} محتجزات ضمان — عقد ${ct.number}`;
  const e = await post(t, C, { date, type: sale ? "RECEIPT" : "PAYMENT", sourceType: "CONTRACT", sourceId: ct.id, reference: ct.number, memo, isDemo: !!ct.isDemo, createdBy: user,
    lines: sale ? [{ account: cash.id, debit: amount, description: memo }, { account: A.retention, credit: amount, partnerId: ct.partnerId, description: memo }]
      : [{ account: A.retention, debit: amount, partnerId: ct.partnerId, description: memo }, { account: cash.id, credit: amount, description: memo }] });
  await t.insert("proj_retention_moves", { companyId: C, contractId: ct.id, kind: "RELEASED", date, amount, entryId: e!.id, notes: txt(b.notes, 300), isDemo: !!ct.isDemo, createdBy: user });
  await t.exec(`UPDATE proj_contracts SET retention_released=retention_released+$2, updated_at=now() WHERE id=$1`, [ct.id, amount]);
  return getContract(t, C, ct.id);
}

// ───────────────────────── reading ─────────────────────────
export async function getCertificate(t: Db, C: string, id: string) {
  const c = await t.one(`SELECT p.*, c.number contract_number, c.title, c.side, c.status contract_status, c.partner_id, c.tax_code, c.retention_pct, c.recovery_pct, c.advance_pct, pt.name partner_name, pt.vat_number partner_vat, cc.name project_name,
      i.number invoice_number, i.total - i.amount_paid invoice_due, cn.number note_number, xn.number cancel_note_number, xd.number cancel_debit_number,
      (SELECT COUNT(*)::int FROM proj_certificates q WHERE q.contract_id=p.contract_id AND q.id<>p.id AND (q.status='DRAFT' OR (q.status='POSTED' AND q.seq>p.seq))) later
      FROM proj_certificates p JOIN proj_contracts c ON c.id=p.contract_id JOIN partners pt ON pt.id=c.partner_id LEFT JOIN cost_centers cc ON cc.id=c.project_id
      LEFT JOIN invoices i ON i.id=p.invoice_id LEFT JOIN invoices cn ON cn.id=p.recovery_note_id LEFT JOIN invoices xn ON xn.id=p.cancel_note_id LEFT JOIN invoices xd ON xd.id=p.cancel_debit_id WHERE p.id=$1 AND p.company_id=$2`, [uid(id), C], "المستخلص غير موجود");
  const rate = TAX_CODES[c.taxCode]?.rate || 0;
  const recoveryVat = vatOf(c.taxCode, n(c.recoveryNet)), workVat = vatOf(c.taxCode, n(c.workValue));
  return { id: c.id, number: c.number, seq: c.seq, status: c.status, date: iso(c.date), periodFrom: iso(c.periodFrom), periodTo: iso(c.periodTo), isFinal: c.isFinal, approvedRef: c.approvedRef, notes: c.notes,
    contractId: c.contractId, contractNumber: c.contractNumber, title: c.title, side: c.side, partnerId: c.partnerId, partnerName: c.partnerName, partnerVat: c.partnerVat, projectName: c.projectName, taxRate: rate,
    retentionPct: n(c.retentionPct), recoveryPct: n(c.recoveryPct), lines: c.lines || [], workValue: n(c.workValue), workVat, cumValue: n(c.cumValue), retention: n(c.retention), recoveryNet: n(c.recoveryNet), recoveryVat,
    vat: n(c.vat), netDue: n(c.netDue), prevValue: r2(n(c.cumValue) - n(c.workValue)), invoiceId: c.invoiceId, invoiceNumber: c.invoiceNumber, recoveryNoteId: c.recoveryNoteId, noteNumber: c.noteNumber, retentionEntryId: c.retentionEntryId,
    invoiceDue: c.invoiceId ? r2(n(c.invoiceDue)) : 0, contractStatus: c.contractStatus,
    // the last posted certificate can be cancelled while nothing was paid on its invoice beyond what the certificate settled itself
    cancellable: c.status === "POSTED" && !c.later && !["CLOSED", "CANCELLED"].includes(c.contractStatus) && r2(n(c.invoiceDue)) >= r2(n(c.netDue)) - 0.01,
    cancelledAt: c.cancelledAt, cancelReason: c.cancelReason, cancelNoteId: c.cancelNoteId, cancelNoteNumber: c.cancelNoteNumber, cancelDebitId: c.cancelDebitId, cancelDebitNumber: c.cancelDebitNumber };
}

/** retention falls due when the warranty that follows the handover ends */
export function retentionDue(ct: any): string | null {
  const h = iso(ct.handoverDate); if (!h || ct.warrantyMonths === null || ct.warrantyMonths === undefined) return null;
  const [y, m, d] = h.split("-").map(Number), months = Number(ct.warrantyMonths);
  const last = new Date(Date.UTC(y, m - 1 + months + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + months, Math.min(d, last))).toISOString().slice(0, 10);
}
export async function getContract(t: Db, C: string, id: string) {
  const ct = await t.one(`SELECT c.*, p.name partner_name, p.vat_number partner_vat, cc.name project_name, cc.code project_code, cc.budget project_budget FROM proj_contracts c JOIN partners p ON p.id=c.partner_id LEFT JOIN cost_centers cc ON cc.id=c.project_id WHERE c.id=$1 AND c.company_id=$2`, [uid(id), C], "العقد غير موجود");
  const items = await t.rows(`SELECT i.*, v.number variation_number FROM proj_boq_items i LEFT JOIN proj_variations v ON v.id=i.variation_id WHERE i.contract_id=$1 ORDER BY i.sort, i.code`, [ct.id]);
  const certified = await certifiedQty(t, ct.id);
  const variations = await t.rows(`SELECT * FROM proj_variations WHERE contract_id=$1 ORDER BY created_at`, [ct.id]);
  const certs = await t.rows(`SELECT p.*, i.number invoice_number, i.total - i.amount_paid invoice_due, cn.number note_number FROM proj_certificates p LEFT JOIN invoices i ON i.id=p.invoice_id LEFT JOIN invoices cn ON cn.id=p.recovery_note_id WHERE p.contract_id=$1 ORDER BY p.seq`, [ct.id]);
  const moves = await t.rows(`SELECT m.*, pc.number certificate_number FROM proj_retention_moves m LEFT JOIN proj_certificates pc ON pc.id=m.certificate_id WHERE m.contract_id=$1 ORDER BY m.date, m.created_at`, [ct.id]);
  const adv = ct.advanceInvoiceId ? await t.maybe(`SELECT number, total, amount_paid, taxable FROM invoices WHERE id=$1`, [ct.advanceInvoiceId]) : null;
  const docs = await t.one(`SELECT COALESCE(SUM(total) FILTER (WHERE kind='INVOICE' AND id <> COALESCE($2,'00000000-0000-0000-0000-000000000000'::uuid) AND id NOT IN (SELECT invoice_id FROM proj_certificates WHERE contract_id=$1 AND status='CANCELLED' AND invoice_id IS NOT NULL)),0) billed,
      COALESCE(SUM(total - amount_paid) FILTER (WHERE kind='INVOICE'),0) due FROM invoices WHERE contract_id=$1 AND status='POSTED'`, [ct.id, ct.advanceInvoiceId]);
  const value = r2(items.reduce((a, x) => a + n(x.qty) * n(x.rate), 0));
  const approvedVar = r2(variations.filter((v) => v.status === "APPROVED").reduce((a, v) => a + n(v.amount), 0));
  const posted = certs.filter((c) => c.status === "POSTED");
  const certifiedValue = posted.length ? n(posted[posted.length - 1].cumValue) : 0;
  // what the project cost so far (and earned), from the ledger lines that carry its cost centre
  let project: any = null;
  if (ct.projectId) {
    const f = await t.one(`SELECT COALESCE(SUM(CASE WHEN a.type='REVENUE' THEN l.credit-l.debit END),0) revenue, COALESCE(SUM(CASE WHEN a.type='EXPENSE' THEN l.debit-l.credit END),0) cost
      FROM journal_lines l JOIN accounts a ON a.id=l.account_id JOIN journal_entries e ON e.id=l.entry_id WHERE l.company_id=$1 AND l.cost_center_id=$2 AND e.status='POSTED' AND e.type<>'CLOSING'`, [C, ct.projectId]);
    const budget = n(ct.projectBudget), cost = r2(n(f.cost)), pctDone = value > 0 ? r2((certifiedValue / value) * 100) : 0;
    project = { id: ct.projectId, name: ct.projectName, code: ct.projectCode, revenue: r2(n(f.revenue)), cost, margin: r2(n(f.revenue) - cost), budget, costPct: budget > 0 ? r2((cost / budget) * 100) : null,
      // the estimate at completion: the cost so far over the share of work certified
      estimateAtCompletion: pctDone > 0 ? r2(cost / (pctDone / 100)) : null };
  }
  const ret = r2(n(ct.retentionHeld) - n(ct.retentionReleased));
  return {
    id: ct.id, number: ct.number, side: ct.side, sideName: SIDES[ct.side], status: ct.status, statusName: STATUS_AR[ct.status], title: ct.title, reference: ct.reference, partnerId: ct.partnerId, partnerName: ct.partnerName, partnerVat: ct.partnerVat,
    projectId: ct.projectId, projectName: ct.projectName, contractDate: iso(ct.contractDate), startDate: iso(ct.startDate), endDate: iso(ct.endDate), advancePct: n(ct.advancePct), recoveryPct: n(ct.recoveryPct), retentionPct: n(ct.retentionPct),
    taxCode: ct.taxCode, taxRate: TAX_CODES[ct.taxCode]?.rate || 0, notes: ct.notes, isDemo: ct.isDemo,
    value, originalValue: r2(value - approvedVar), variationsValue: approvedVar, certifiedValue, remainingValue: r2(value - certifiedValue), pctDone: value > 0 ? r2((certifiedValue / value) * 100) : 0,
    billed: r2(n(docs.billed)), due: r2(n(docs.due)),
    advance: { invoiceId: ct.advanceInvoiceId, number: adv?.number || null, net: n(ct.advanceNet), recovered: n(ct.recoveredNet), outstanding: r2(n(ct.advanceNet) - n(ct.recoveredNet)), total: adv ? n(adv.total) : 0, unpaid: adv ? r2(n(adv.total) - n(adv.amountPaid)) : 0 },
    retention: { held: n(ct.retentionHeld), released: n(ct.retentionReleased), balance: ret, dueDate: retentionDue(ct) },
    warrantyMonths: ct.warrantyMonths === null || ct.warrantyMonths === undefined ? null : Number(ct.warrantyMonths), handoverDate: iso(ct.handoverDate),
    project,
    items: items.map((x) => { const c = certified.get(x.id) || 0; return { id: x.id, code: x.code, description: x.description, unit: x.unit, qty: n(x.qty), rate: n(x.rate), amount: r2(n(x.qty) * n(x.rate)), certifiedQty: c, certifiedValue: r2(c * n(x.rate)), remainingQty: r3(n(x.qty) - c), pct: n(x.qty) > 0 ? r2((c / n(x.qty)) * 100) : 0, variation: x.variationNumber || null }; }),
    variations: variations.map((v) => ({ id: v.id, number: v.number, date: iso(v.date), title: v.title, reason: v.reason, amount: n(v.amount), status: v.status, lines: v.lines || [], decidedBy: v.decidedBy })),
    certificates: certs.map((c) => ({ id: c.id, number: c.number, seq: c.seq, date: iso(c.date), periodTo: iso(c.periodTo), isFinal: c.isFinal, status: c.status, workValue: n(c.workValue), cumValue: n(c.cumValue), retention: n(c.retention), recoveryNet: n(c.recoveryNet), vat: n(c.vat), netDue: n(c.netDue), invoiceId: c.invoiceId, invoiceNumber: c.invoiceNumber, invoiceDue: c.invoiceId ? r2(n(c.invoiceDue)) : null, noteNumber: c.noteNumber })),
    retentionMoves: moves.map((m) => ({ id: m.id, kind: m.kind, date: iso(m.date), amount: n(m.amount), certificate: m.certificateNumber, notes: m.notes })),
  };
}

export async function listContracts(t: Db, C: string, q: any = {}) {
  const side = q.side === "SUBCONTRACT" || q.side === "CLIENT" ? q.side : null;
  const rows = await t.rows(`SELECT c.*, p.name partner_name, cc.name project_name,
      (SELECT COALESCE(SUM(qty*rate),0) FROM proj_boq_items WHERE contract_id=c.id) value,
      (SELECT cum_value FROM proj_certificates WHERE contract_id=c.id AND status='POSTED' ORDER BY seq DESC LIMIT 1) certified,
      (SELECT COUNT(*) FROM proj_certificates WHERE contract_id=c.id AND status='POSTED')::int certs,
      (SELECT COALESCE(SUM(total-amount_paid),0) FROM invoices WHERE contract_id=c.id AND status='POSTED' AND kind='INVOICE') due
    FROM proj_contracts c JOIN partners p ON p.id=c.partner_id LEFT JOIN cost_centers cc ON cc.id=c.project_id
    WHERE c.company_id=$1 ${side ? "AND c.side=$2" : ""} ${uid(q.projectId) ? `AND c.project_id='${uid(q.projectId)}'` : ""} ORDER BY c.contract_date DESC, c.number DESC`, side ? [C, side] : [C]);
  const list = rows.map((c) => ({ id: c.id, number: c.number, side: c.side, sideName: SIDES[c.side], status: c.status, statusName: STATUS_AR[c.status], title: c.title, partnerName: c.partnerName, projectId: c.projectId, projectName: c.projectName,
    contractDate: iso(c.contractDate), endDate: iso(c.endDate), value: r2(n(c.value)), certified: r2(n(c.certified)), pctDone: n(c.value) > 0 ? r2((n(c.certified) / n(c.value)) * 100) : 0, certificates: c.certs,
    due: r2(n(c.due)), retentionBalance: r2(n(c.retentionHeld) - n(c.retentionReleased)), advanceOutstanding: r2(n(c.advanceNet) - n(c.recoveredNet)), retentionDue: retentionDue(c), overdue: !!c.endDate && iso(c.endDate)! < today() && ["ACTIVE"].includes(c.status) }));
  const live = list.filter((x) => !["CANCELLED", "DRAFT"].includes(x.status));
  const sum = (s: string, k: keyof (typeof list)[0]) => r2(live.filter((x) => x.side === s).reduce((a, x) => a + Number(x[k] || 0), 0));
  return { rows: list, totals: {
    client: { value: sum("CLIENT", "value"), certified: sum("CLIENT", "certified"), due: sum("CLIENT", "due"), retention: sum("CLIENT", "retentionBalance"), advance: sum("CLIENT", "advanceOutstanding"), count: live.filter((x) => x.side === "CLIENT").length },
    sub: { value: sum("SUBCONTRACT", "value"), certified: sum("SUBCONTRACT", "certified"), due: sum("SUBCONTRACT", "due"), retention: sum("SUBCONTRACT", "retentionBalance"), advance: sum("SUBCONTRACT", "advanceOutstanding"), count: live.filter((x) => x.side === "SUBCONTRACT").length },
  } };
}

/** The retention accounts against what the contracts say is held (for «فحص التطابق»). */
export async function retentionCheck(t: Db, C: string) {
  const out: { name: string; a: number; b: number }[] = [];
  for (const [key, side, sign, name] of [["RETENTION_REC", "CLIENT", 1, "محتجزات العقود لدى العملاء = حساب المحتجزات لدى العملاء"], ["RETENTION_PAY", "SUBCONTRACT", -1, "محتجزات مقاولي الباطن في العقود = حساب محتجزات مقاولي الباطن"]] as const) {
    const acc = await t.maybe(`SELECT id FROM accounts WHERE company_id=$1 AND system_key=$2`, [C, key]);
    if (!acc) continue;
    const [h, g] = await Promise.all([
      t.one(`SELECT COALESCE(SUM(retention_held - retention_released),0) h FROM proj_contracts WHERE company_id=$1 AND side=$2`, [C, side]),
      t.one(`SELECT COALESCE(SUM(l.debit-l.credit),0) b FROM journal_lines l JOIN journal_entries e ON e.id=l.entry_id WHERE l.account_id=$1 AND e.status='POSTED'`, [acc.id]),
    ]);
    out.push({ name, a: r2(n(h.h)), b: r2(n(g.b) * sign) });
  }
  return out;
}
export async function contractGuardOnReverse(t: Db, C: string, entryId: string) {
  const e = await t.maybe(`SELECT reference FROM journal_entries WHERE id=$1 AND company_id=$2 AND source_type='CONTRACT'`, [uid(entryId), C]);
  if (e) throw conflict(`هذا قيد محتجزات العقد ${e.reference}: لا يُعكس من دفتر اليومية حتى يبقى رصيد المحتجزات مطابقاً للعقود`);
}
/** Invoices raised by a contract are posted documents like any other; but one whose certificate is recorded may not be cancelled by a plain credit note without the certificate knowing — the register points to it. */
export async function contractOfInvoice(t: Db, C: string, invoiceId: string) {
  return t.maybe(`SELECT c.id, c.number FROM invoices i JOIN proj_contracts c ON c.id=i.contract_id WHERE i.id=$1 AND i.company_id=$2`, [uid(invoiceId), C]);
}
