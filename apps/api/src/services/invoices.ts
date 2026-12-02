/**
 * Sales & purchase documents (quotation → order → invoice → credit/debit note)
 * and their automatic accounting/inventory effects.
 */
import { Db } from "../db/pool";
import { VAT_F, IS_EG } from "../lib/country";
import { queueDocument } from "../eta/eta";
import { loyaltyOnPost } from "./loyalty";
import { AppError, bad, conflict, notFound, calcLine, r2, r3, r4, D, num, sum, isDate, addDays, TAX_CODES, today } from "../lib/core";
import { currentCtx } from "../lib/context";
import { post, nextNumber, assertOpenDate, accountByKey, Line, resolveBranch, warehouseBranch } from "../accounting/engine";
import { stockIn, stockOut, avgCost } from "../accounting/stock";
import { recipesOf, leavesOf } from "./round343";
import { stampInvoice } from "../zatca/stamp";
import { checkPartner } from "../lib/partnerRules";
import { rateFor, toFc, fcUnitToBase, BASE } from "./currency";
import { oppForDocument, crmOnQuotation, crmOnInvoice } from "./crm";

export const PREFIX: Record<string, Record<string, string>> = {
  SALE: { QUOTATION: "QT", ORDER: "SO", INVOICE: "INV", CREDIT_NOTE: "CN", DEBIT_NOTE: "DN" },
  PURCHASE: { QUOTATION: "RFQ", ORDER: "PO", INVOICE: "BILL", CREDIT_NOTE: "PR", DEBIT_NOTE: "PDN" },
};

export interface LineInput {
  productId?: string | null;
  accountId?: string | null;
  description?: string;
  qty: number; // in the line unit (pack) — stock moves in base units (qty × factor)
  unitPrice: number; // per line unit
  discountPct?: number;
  taxCode?: string;
  uomId?: string | null; // product_uoms.id (pack); omitted → base unit
  lotNo?: string | null; // purchases of lot-tracked products
  expiryDate?: string | null;
  promotionId?: string | null; // offer that gave (part of) the line discount
  promoPct?: number; // the offer's share of the discount, for the usage report
  promoDiscount?: number; // explicit offer amount (returns copy the original's share)
  modifiers?: any; // sales: chosen add-ons as sold [{group, name, price}], or {serviceCharge: pct} on the service-charge line
}

export interface InvoiceInput {
  direction: "SALE" | "PURCHASE";
  kind: string;
  date?: string;
  dueDate?: string | null;
  partnerId?: string | null;
  warehouseId?: string | null;
  branchId?: string | null;
  invoiceType?: string;
  originId?: string | null;
  supplierRef?: string | null;
  reason?: string | null;
  notes?: string | null;
  lines: LineInput[];
  channel?: string;
  isDemo?: boolean;
  pricesIncludeVat?: boolean;
  currency?: string; // document currency (default: partner currency, else SAR); line prices are entered in it
  exchangeRate?: number; // SAR per 1 unit (default: company rate table for the date)
  priceListId?: string | null;
  costCenterId?: string | null; // cost centre or project: every line of the entry carries it
}

export async function defaultWarehouse(t: Db, companyId: string) {
  // prefer a warehouse of the branch chosen on the request / the user's home branch, then the company default
  const ctx = currentCtx();
  const pref = [ctx.bodyBranchId, ctx.userBranchId].find((b) => b && /^[0-9a-f-]{36}$/i.test(b)) || null;
  const w = await t.maybe(`SELECT id FROM warehouses WHERE company_id=$1 AND is_active ORDER BY (branch_id IS NOT DISTINCT FROM $2::uuid AND $2::uuid IS NOT NULL) DESC, is_default DESC, code LIMIT 1`, [companyId, pref]);
  if (!w) throw bad("لا يوجد مستودع معرف");
  return w.id as string;
}

async function buildLines(t: Db, companyId: string, input: InvoiceInput, pricesIncludeVat: boolean, rate = 1) {
  if (!Array.isArray(input.lines) || !input.lines.length) throw bad("أضف بنداً واحداً على الأقل");
  const productIds = input.lines.map((l) => l.productId).filter(Boolean) as string[];
  const products = productIds.length
    ? await t.rows(`SELECT * FROM products WHERE company_id=$1 AND id = ANY($2)`, [companyId, productIds])
    : [];
  const pmap = new Map(products.map((p) => [p.id, p]));
  const uomIds = input.lines.map((l) => l.uomId).filter(Boolean) as string[];
  const uoms = uomIds.length ? await t.rows(`SELECT * FROM product_uoms WHERE company_id=$1 AND id = ANY($2)`, [companyId, uomIds]) : [];
  return input.lines.map((l, i) => {
    const p = l.productId ? pmap.get(l.productId) : null;
    if (l.productId && !p) throw bad(`الصنف في السطر ${i + 1} غير موجود`);
    const u = l.uomId ? uoms.find((x) => x.id === l.uomId && x.productId === l.productId) : null;
    if (l.uomId && !u) throw bad(`وحدة القياس في السطر ${i + 1} لا تخص الصنف`);
    const factor = u ? Number(u.factor) : 1;
    const qty = r3(num(l.qty));
    if (qty <= 0) throw bad(`الكمية في السطر ${i + 1} يجب أن تكون أكبر من صفر`);
    const fcUnitPrice = rate !== 1 ? r4(num(l.unitPrice)) : null;
    const unitPrice = fcUnitPrice !== null ? fcUnitToBase(fcUnitPrice, rate) : r4(num(l.unitPrice));
    if (unitPrice < 0) throw bad(`السعر في السطر ${i + 1} لا يمكن أن يكون سالباً`);
    const discountPct = num(l.discountPct);
    if (discountPct < 0 || discountPct > 100) throw bad(`نسبة الخصم في السطر ${i + 1} غير صحيحة`);
    let taxCode = l.taxCode || p?.taxCode || "S";
    if (!TAX_CODES[taxCode]) throw bad(`رمز ضريبي غير معروف في السطر ${i + 1}`);
    if (input.direction === "SALE" && (taxCode === "IM" || taxCode === "RC")) throw bad("رموز الاستيراد تخص المشتريات فقط");
    const c = calcLine(qty, unitPrice, discountPct, taxCode, pricesIncludeVat);
    return {
      productId: p?.id || null,
      accountId: l.accountId || null,
      description: (l.description || p?.name || "").trim() || `بند ${i + 1}`,
      qty,
      uom: u ? u.name : null,
      factor,
      lotNo: input.direction === "PURCHASE" && l.lotNo ? String(l.lotNo).trim().slice(0, 60) : null,
      expiryDate: input.direction === "PURCHASE" && isDate(l.expiryDate) ? l.expiryDate : null,
      unitPrice,
      fcUnitPrice,
      discountPct,
      taxCode,
      taxRate: c.rate,
      netAmount: c.net,
      vatAmount: c.vat,
      total: c.total,
      discount: c.discount,
      promotionId: input.direction === "SALE" && l.promotionId ? l.promotionId : null,
      promoDiscount: input.direction === "SALE" && l.promotionId ? (l.promoDiscount !== undefined ? r2(num(l.promoDiscount)) : r2(D(qty).times(unitPrice).times(num(l.promoPct)).div(100))) : 0,
      modifiers: input.direction === "SALE" && l.modifiers ? JSON.stringify(l.modifiers) : null,
      product: p,
      sort: i,
    };
  });
}

/** Creates (or replaces, when id given) an unposted document. */
export async function saveDraft(t: Db, company: any, user: string, input: InvoiceInput, id?: string) {
  const companyId = company.id;
  if (!["SALE", "PURCHASE"].includes(input.direction)) throw bad("نوع المستند غير صحيح");
  if (!PREFIX.SALE[input.kind]) throw bad("نوع المستند غير صحيح");
  const date = input.date || today();
  if (!isDate(date)) throw bad("التاريخ غير صحيح");
  if (!input.partnerId) throw bad(input.direction === "SALE" ? "اختر العميل" : "اختر المورد");
  const partner = await t.one(`SELECT * FROM partners WHERE id=$1 AND company_id=$2`, [input.partnerId, companyId], "الطرف غير موجود");
  // a stopped customer/supplier takes no new sales/purchase documents (returns & credit notes on earlier invoices stay allowed)
  if (!partner.isActive && ["INVOICE", "QUOTATION", "ORDER"].includes(input.kind)) throw bad(`${input.direction === "SALE" ? "العميل" : "المورد"} «${partner.name}» موقوف — أعد تفعيله أولاً`);
  // warehouse: explicit → (editing) the draft's current one → (notes) the original document's → branch/company default
  if (input.warehouseId) await t.one(`SELECT id FROM warehouses WHERE id=$1 AND company_id=$2`, [input.warehouseId, companyId], "المستودع غير موجود");
  else if (id) input = { ...input, warehouseId: (await t.maybe(`SELECT warehouse_id FROM invoices WHERE id=$1 AND company_id=$2`, [id, companyId]))?.warehouseId || null };
  if (!input.warehouseId && input.originId) input = { ...input, warehouseId: (await t.maybe(`SELECT warehouse_id FROM invoices WHERE id=$1 AND company_id=$2`, [input.originId, companyId]))?.warehouseId || null };
  const incl = input.pricesIncludeVat ?? (input.direction === "SALE" ? !!company.pricesIncludeVat : false);
  // a note (return, debit note) belongs to the same cost centre / project as the invoice it corrects
  if (input.costCenterId === undefined && input.originId) input = { ...input, costCenterId: (await t.maybe(`SELECT cost_center_id FROM invoices WHERE id=$1 AND company_id=$2`, [input.originId, companyId]))?.costCenterId || null };
  // currency: explicit → partner default → SAR. Notes inherit the original document's currency and rate.
  let currency = String(input.currency || partner.currency || BASE).toUpperCase();
  let rate = num(input.exchangeRate) > 0 ? Number(input.exchangeRate) : 0;
  if (input.originId && (input.kind === "CREDIT_NOTE" || input.kind === "DEBIT_NOTE")) {
    const o = await t.maybe(`SELECT currency, exchange_rate FROM invoices WHERE id=$1`, [input.originId]);
    if (o) { currency = o.currency; rate = Number(o.exchangeRate); }
  }
  if (currency === BASE) rate = 1;
  else if (!rate) rate = await rateFor(t, companyId, currency, date);
  const lines = await buildLines(t, companyId, input, incl, rate);
  const subtotal = sum(lines, (l) => D(l.netAmount).plus(l.discount));
  const discountTotal = sum(lines, (l) => l.discount);
  const taxable = sum(lines, (l) => l.netAmount);
  const vatTotal = sum(lines, (l) => l.vatAmount);
  // import VAT (IM) is paid to customs, not to the supplier → excluded from the payable total
  const customsVat = input.direction === "PURCHASE" ? sum(lines.filter((l) => l.taxCode === "IM"), (l) => l.vatAmount) : 0;
  const total = r2(D(taxable).plus(vatTotal).minus(customsVat));
  let invoiceType = input.invoiceType || (partner.vatNumber ? "STANDARD" : "SIMPLIFIED");
  if (input.direction === "PURCHASE") invoiceType = "STANDARD";

  if (input.kind === "CREDIT_NOTE" || input.kind === "DEBIT_NOTE") {
    if (!input.originId) throw bad("الإشعار الدائن/المدين يجب أن يرتبط بالفاتورة الأصلية");
    const origin = await t.one(`SELECT * FROM invoices WHERE id=$1 AND company_id=$2`, [input.originId, companyId], "الفاتورة الأصلية غير موجودة");
    if (origin.kind !== "INVOICE" || origin.status !== "POSTED" || origin.direction !== input.direction) throw bad("يجب ربط الإشعار بفاتورة مرحلة من نفس النوع");
    if (origin.partnerId !== input.partnerId) throw bad("الإشعار يجب أن يكون لنفس طرف الفاتورة الأصلية");
    if (input.direction === "SALE" && !input.reason) throw bad("سبب إصدار الإشعار مطلوب (متطلب هيئة الزكاة)");
    invoiceType = origin.invoiceType;
  }

  const doc: any = {
    companyId,
    direction: input.direction,
    kind: input.kind,
    channel: input.channel || "BACKOFFICE",
    date,
    dueDate: input.dueDate || (partner.paymentTerms ? addDays(date, partner.paymentTerms) : date),
    partnerId: partner.id,
    partnerName: partner.name,
    partnerVat: partner.vatNumber,
    warehouseId: input.warehouseId || (await defaultWarehouse(t, companyId)),
    branchId: null as string | null,
    invoiceType,
    originId: input.originId || null,
    supplierRef: input.supplierRef || null,
    costCenterId: /^[0-9a-f-]{36}$/i.test(String(input.costCenterId || "")) ? input.costCenterId : null,
    reason: input.reason || null,
    notes: input.notes || null,
    subtotal,
    discountTotal,
    taxable,
    vatTotal,
    total,
    customsVat,
    currency,
    exchangeRate: rate,
    fcTotal: currency === BASE ? null : toFc(total, rate),
    priceListId: input.priceListId || null,
    isDemo: !!input.isDemo,
    salesperson: (input as any).salesperson || partner.salesperson || null,
  };
  // 3.63.0: the representative — chosen on the document, else the origin document's, else the customer's
  if (input.direction === "SALE") {
    const given = (input as any).salesRepId;
    let repId: string | null = null;
    if (given !== undefined) repId = given && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(given)) ? String(given) : null;
    else if (input.originId) repId = (await t.maybe(`SELECT sales_rep_id FROM invoices WHERE id=$1 AND company_id=$2`, [input.originId, companyId]))?.salesRepId || null;
    else repId = partner.salesRepId || null;
    const rep = repId ? await t.maybe(`SELECT id, name FROM sales_reps WHERE id=$1 AND company_id=$2`, [repId, companyId]) : null;
    if (repId && given !== undefined && !rep) throw bad("المندوب غير موجود");
    doc.salesRepId = rep?.id || null;
    if (rep) doc.salesperson = rep.name; else if (given !== undefined) doc.salesperson = null;
  }
  // 3.69.0: a sales document made for an opportunity keeps it (a quotation moves the opportunity up; the posted invoice wins it)
  if (input.direction === "SALE" && (input as any).crmOppId !== undefined && ["QUOTATION", "ORDER", "INVOICE"].includes(input.kind)) doc.crmOppId = (input as any).crmOppId ? await oppForDocument(t, companyId, (input as any).crmOppId, partner.id) : null;
  // branch: chosen on the document → the warehouse's branch → request/user/main branch
  doc.branchId = input.branchId ? await resolveBranch(t, companyId, input.branchId) : await warehouseBranch(t, companyId, doc.warehouseId);
  let inv: any;
  if (id) {
    const cur = await t.one(`SELECT * FROM invoices WHERE id=$1 AND company_id=$2 FOR UPDATE`, [id, companyId]);
    if (cur.status !== "DRAFT") throw conflict("لا يمكن تعديل مستند مرحل أو محول");
    inv = await t.update("invoices", { id }, { ...doc, updatedAt: new Date() });
    await t.exec(`DELETE FROM invoice_lines WHERE invoice_id=$1`, [id]);
  } else {
    const isNumberedDraft = input.kind === "QUOTATION" || input.kind === "ORDER";
    doc.number = isNumberedDraft
      ? await nextNumber(t, companyId, PREFIX[input.direction][input.kind], date)
      : `DRAFT-${Math.random().toString(36).slice(2, 10).toUpperCase()}`;
    doc.createdBy = user;
    inv = await t.insert("invoices", doc);
  }
  await t.insertMany(
    "invoice_lines",
    lines.map((l) => ({
      invoiceId: inv.id, productId: l.productId, accountId: l.accountId, description: l.description, qty: l.qty, uom: l.uom, factor: l.factor, lotNo: l.lotNo, expiryDate: l.expiryDate,
      unitPrice: l.unitPrice, fcUnitPrice: l.fcUnitPrice, discountPct: l.discountPct, taxCode: l.taxCode, taxRate: l.taxRate,
      netAmount: l.netAmount, vatAmount: l.vatAmount, total: l.total, unitCost: 0, sort: l.sort, promotionId: l.promotionId, promoDiscount: l.promoDiscount, modifiers: l.modifiers,
    })),
  );
  if (inv.crmOppId && input.direction === "SALE" && input.kind === "QUOTATION") await crmOnQuotation(t, companyId, inv.crmOppId, inv, user);
  return inv;
}

export async function getInvoice(t: Db, companyId: string, id: string) {
  const inv = await t.one(`SELECT i.*, b.name AS branch_name, b.is_main AS branch_is_main, b.address AS branch_address, b.phone AS branch_phone, w.name AS warehouse_name FROM invoices i LEFT JOIN branches b ON b.id=i.branch_id LEFT JOIN warehouses w ON w.id=i.warehouse_id WHERE i.id=$1 AND i.company_id=$2`, [id, companyId], "المستند غير موجود");
  inv.lines = await t.rows(
    `SELECT l.*, p.sku, p.unit, p.barcode, p.track_lots, u.id AS uom_id FROM invoice_lines l LEFT JOIN products p ON p.id=l.product_id LEFT JOIN product_uoms u ON u.product_id=l.product_id AND u.name=l.uom WHERE l.invoice_id=$1 ORDER BY l.sort`,
    [id],
  );
  return inv;
}

/** Posts an INVOICE / CREDIT_NOTE / DEBIT_NOTE: numbering, stock, journal, ZATCA stamp. */
export async function postInvoice(t: Db, company: any, id: string, user: string, opts: { tenders?: { method: string; amount: number; accountId?: string }[]; posSessionId?: string; overrideCreditLimit?: boolean; issuedAt?: Date; keepNumber?: string; allowOversell?: boolean; reversesReturn?: boolean } = {}) {
  const companyId = company.id;
  const inv = await t.one(`SELECT * FROM invoices WHERE id=$1 AND company_id=$2 FOR UPDATE`, [id, companyId], "المستند غير موجود");
  if (inv.status !== "DRAFT") throw conflict("المستند مرحل مسبقاً");
  if (!["INVOICE", "CREDIT_NOTE", "DEBIT_NOTE"].includes(inv.kind)) throw bad("عروض الأسعار والأوامر لا تُرحّل محاسبياً — حوّلها إلى فاتورة");
  await assertOpenDate(t, companyId, inv.date);
  const lines = await t.rows(`SELECT l.*, p.type AS ptype, p.name AS pname, p.purchase_price FROM invoice_lines l LEFT JOIN products p ON p.id=l.product_id WHERE invoice_id=$1 ORDER BY sort`, [id]);
  // tax-invoice data (Saudi edition): the buyer's details on a standard invoice, the supplier's VAT number behind deducted input VAT
  if (!IS_EG && inv.kind === "INVOICE" && inv.partnerId) {
    const pr = await t.one(`SELECT * FROM partners WHERE id=$1`, [inv.partnerId]);
    const localP = (!pr.country || String(pr.country).toUpperCase() === "SA") && !pr.isNonResident;
    if (inv.direction === "SALE" && inv.invoiceType === "STANDARD" && localP) {
      const miss = checkPartner(pr).missing.filter((m) => m !== "رقم الجوال");
      if (miss.length) throw bad(`لا تُصدر فاتورة ضريبية قياسية للعميل «${pr.name}» قبل استكمال بياناته: ${miss.join("، ")} — أكملها من ملف العميل ثم رحّل الفاتورة`);
    }
    if (inv.direction === "PURCHASE" && localP && !pr.vatNumber && lines.some((l: any) => Number(l.vatAmount) > 0 && l.taxCode !== "IM"))
      throw bad(`المورد «${pr.name}» بلا رقم ضريبي، فلا تُخصم ضريبة مدخلات عن فاتورته. أضف رقمه الضريبي في ملف المورد، أو سجّل البنود بلا ضريبة إن كان غير مسجل`);
  }
  const number = opts.keepNumber || await nextNumber(t, companyId, inv.channel === "POS" ? (inv.kind === "INVOICE" ? "POS" : "PRT") : PREFIX[inv.direction][inv.kind], inv.date);
  const isSale = inv.direction === "SALE";
  const isReturn = inv.kind === "CREDIT_NOTE";
  const ref = number;
  const jl: Line[] = [];
  let costTotal = 0;
  const oversold: string[] = [];

  const origin = inv.originId ? await t.maybe(`SELECT * FROM invoices WHERE id=$1`, [inv.originId]) : null;
  const originLines = origin ? await t.rows(`SELECT * FROM invoice_lines WHERE invoice_id=$1`, [origin.id]) : [];

  // credit-limit control for credit sales (spec: block when partner has a limit unless overridden by a manager)
  if (isSale && inv.kind === "INVOICE" && !opts.tenders?.length && inv.partnerId && !opts.overrideCreditLimit) {
    const partner = await t.one(`SELECT credit_limit, name FROM partners WHERE id=$1`, [inv.partnerId]);
    if (Number(partner.creditLimit) > 0) {
      // exposure = what the customer owes us, less what we owe the same party as a supplier (unless the company turned netting off)
      const bal = await t.one(`SELECT COALESCE(SUM(l.debit-l.credit) FILTER (WHERE a.system_key='AR'),0) b, COALESCE(SUM(l.credit-l.debit) FILTER (WHERE a.system_key='AP'),0) ap FROM journal_lines l JOIN accounts a ON a.id=l.account_id JOIN journal_entries e ON e.id=l.entry_id WHERE l.company_id=$1 AND l.partner_id=$2 AND a.system_key IN ('AR','AP') AND e.status='POSTED'`, [companyId, inv.partnerId]);
      const co = await t.one(`SELECT COALESCE(accounting->>'creditNetting','NET') m FROM companies WHERE id=$1`, [companyId]);
      const payable = co.m === "GROSS" ? 0 : Math.max(0, r2(bal.ap));
      const gross = r2(D(bal.b).plus(D(inv.total).times(inv.exchangeRate || 1)));
      const after = r2(gross - payable);
      const lim = Number(partner.creditLimit);
      if (after > lim + 0.001) throw new AppError(409, payable > 0
        ? `تجاوز حد الائتمان للعميل «${partner.name}»: عليه بعد الفاتورة ${gross.toFixed(2)} وله عندنا كمورد ${payable.toFixed(2)}، فالصافي ${after.toFixed(2)} والحد ${lim.toFixed(2)}. يمكن للمالك/المدير الترحيل مع التجاوز.`
        : `تجاوز حد الائتمان للعميل «${partner.name}»: الرصيد بعد الفاتورة ${after.toFixed(2)} والحد ${lim.toFixed(2)}. يمكن للمالك/المدير الترحيل مع التجاوز.`, "CREDIT_LIMIT", { balance: Number(bal.b), payable, gross, after, limit: lim });
    }
  }

  if (isReturn && origin) {
    // cannot return more than was invoiced (net of previous returns)
    const prev = await t.rows(
      `SELECT l.product_id, SUM(l.qty * l.factor) q FROM invoice_lines l JOIN invoices i ON i.id=l.invoice_id
       WHERE i.origin_id=$1 AND i.kind='CREDIT_NOTE' AND i.status='POSTED' AND i.reversed_by IS NULL AND l.product_id IS NOT NULL GROUP BY l.product_id`,
      [origin.id],
    );
    for (const l of lines.filter((x) => x.productId)) {
      const sold = originLines.filter((o) => o.productId === l.productId).reduce((a, o) => a + Number(o.qty) * Number(o.factor || 1), 0);
      const already = Number(prev.find((p) => p.productId === l.productId)?.q || 0);
      if (Number(l.qty) * Number(l.factor || 1) > sold - already + 1e-9) throw bad(`كمية المرتجع للصنف «${l.description}» تتجاوز المتبقي في الفاتورة الأصلية (${r3(sold - already)} ${l.ptype ? "وحدة" : ""})`);
    }
    const prevTotal = await t.one(`SELECT COALESCE(SUM(total),0) s FROM invoices WHERE origin_id=$1 AND kind='CREDIT_NOTE' AND status='POSTED' AND reversed_by IS NULL`, [origin.id]);
    if (Number(inv.total) > Number(origin.total) - Number(prevTotal.s) + 0.001) throw bad("قيمة الإشعار الدائن تتجاوز المتبقي من الفاتورة الأصلية");
  }

  // ── inventory effects ──
  // recipes: a non-stock item sold on an invoice consumes its ingredients; its cost of sales is what was consumed.
  // Ingredients may go negative (a kitchen does not stop selling for a late goods receipt) and show in the negative-stock alert.
  const recipes = isSale && inv.kind === "INVOICE" ? await recipesOf(t, companyId, lines.filter((x) => x.productId).map((x) => x.productId)) : new Map<string, any[]>();
  for (const l of lines) {
    // sizes and add-ons chosen at the till: a size multiplies the recipe, an add-on takes its own ingredient
    const mods: any[] = isSale && inv.kind === "INVOICE" && Array.isArray(l.modifiers) ? l.modifiers : [];
    const sizeFactor = mods.reduce((a, m) => a * (Number(m?.factor) > 0 ? Number(m.factor) : 1), 1);
    const addOns = mods.filter((m) => m?.componentId && Number(m.componentQty) > 0).map((m) => ({ componentId: String(m.componentId), qty: Number(m.componentQty) }));
    if (l.productId && (recipes.has(l.productId) || (addOns.length && l.ptype !== "STOCK"))) {
      const sold = r3(Number(l.qty) * Number(l.factor || 1));
      const take = [...(recipes.get(l.productId) || []).map((c: any) => ({ ...c, qty: c.qty * sizeFactor })), ...(addOns.length ? await leavesOf(t, companyId, addOns) : [])];
      let used = 0;
      for (const c of take) {
        used = r2(D(used).plus(await stockOut(t, companyId, { productId: c.componentId, warehouseId: inv.warehouseId, qty: r3(sold * c.qty), date: inv.date, sourceId: inv.id, reference: ref, isDemo: inv.isDemo, sourceType: inv.channel === "POS" ? "POS" : "SALE", allowNegative: true, fallbackCost: c.purchasePrice, productName: c.name })));
      }
      costTotal = r2(D(costTotal).plus(used));
      await t.exec(`UPDATE invoice_lines SET unit_cost=$2 WHERE id=$1`, [l.id, sold ? r4(D(used).div(sold)) : 0]);
      l._cost = used;
      continue;
    }
    if (!l.productId || l.ptype !== "STOCK") continue;
    const q = r3(Number(l.qty) * Number(l.factor || 1)); // base units
    const base = { productId: l.productId, warehouseId: inv.warehouseId, qty: q, date: inv.date, sourceId: inv.id, reference: ref, isDemo: inv.isDemo };
    let cost = 0;
    if (isSale && !isReturn) {
      if (opts.allowOversell && !company.allowNegativeStock) {
        const have = await t.maybe(`SELECT qty FROM stock_balances WHERE company_id=$1 AND product_id=$2 AND warehouse_id=$3`, [companyId, l.productId, inv.warehouseId]);
        if (q > Number(have?.qty || 0) + 1e-9) oversold.push(`${l.pname} (المتاح ${r3(Number(have?.qty || 0))}، المباع ${q})`);
      }
      cost = await stockOut(t, companyId, { ...base, sourceType: inv.channel === "POS" ? "POS" : "SALE", allowNegative: company.allowNegativeStock || !!opts.allowOversell, fallbackCost: Number(l.purchasePrice), productName: l.pname });
    } else if (isSale && isReturn) {
      const ol = originLines.find((o) => o.productId === l.productId);
      const unit = ol ? Number(ol.unitCost) : await avgCost(t, companyId, l.productId, inv.warehouseId);
      // put returned units back into the lots they were sold from (latest-expiry first), when tracked
      const sold = origin ? await t.rows(`SELECT lots FROM stock_moves WHERE source_id=$1 AND product_id=$2 AND lots IS NOT NULL`, [origin.id, l.productId]) : [];
      let need = q; const back: any[] = [];
      for (const a of sold.flatMap((x: any) => x.lots).sort((x: any, y: any) => String(y.expiry || "9").localeCompare(String(x.expiry || "9")))) { if (need <= 1e-9) break; const take = r3(Math.min(Number(a.qty), need)); back.push({ lotNo: a.lotNo, expiry: a.expiry, qty: take }); need = r3(need - take); }
      if (need > 1e-9 && back.length) back[0].qty = r3(back[0].qty + need);
      cost = await stockIn(t, companyId, { ...base, sourceType: "SALE_RETURN", unitCost: unit, lots: back.length ? back : undefined, lotNo: back.length ? undefined : "RETURN" });
    } else if (!isSale && !isReturn) {
      cost = await stockIn(t, companyId, { ...base, sourceType: "PURCHASE", value: Number(l.netAmount), lotNo: l.lotNo, expiryDate: l.expiryDate ? String(l.expiryDate).slice(0, 10) : null });
    } else {
      cost = await stockOut(t, companyId, { ...base, sourceType: "PURCHASE_RETURN", allowNegative: false, productName: l.pname });
    }
    costTotal = r2(D(costTotal).plus(cost));
    await t.exec(`UPDATE invoice_lines SET unit_cost=$2 WHERE id=$1`, [l.id, q ? r4(D(cost).div(q)) : 0]);
    l._cost = cost;
  }

  // ── journal ──
  const partnerId = inv.partnerId;
  const desc = `${inv.partnerName || ""}`;
  // A cash/card sale to a NAMED customer still runs through the customer's account (invoice debit + receipt credit)
  // so it appears on the customer statement; the walk-in POS customer is settled directly to keep the ledger lean.
  const named = !!(opts.tenders?.length && partnerId && (await t.maybe(`SELECT 1 FROM partners WHERE id=$1 AND COALESCE(code,'')<>'WALKIN'`, [partnerId])));
  if (isSale && named) {
    const paidTotal = Number(inv.total); // tenders always settle the full document (journal balances only then)
    if (!isReturn) jl.push({ key: "AR", debit: Number(inv.total), partnerId, description: `${desc} — فاتورة ${ref}` }, { key: "AR", credit: paidTotal, partnerId, description: `${desc} — سداد فوري ${ref}` });
    else jl.push({ key: "AR", credit: Number(inv.total), partnerId, description: `${desc} — مرتجع ${ref}` }, { key: "AR", debit: paidTotal, partnerId, description: `${desc} — رد مبلغ ${ref}` });
  }
  if (isSale) {
    const revenue = (l: any) => (l.accountId ? { account: l.accountId } : { key: l.ptype === "SERVICE" || !l.productId ? "SERVICE_REVENUE" : "SALES" });
    const s = isReturn ? -1 : 1; // credit note mirrors
    if (!isReturn) {
      if (opts.tenders?.length) {
        for (const tnd of opts.tenders) {
          const accKey = tnd.method === "CASH" ? "POS_CASH" : "CARD_CLEARING";
          jl.push({ ...(tnd.accountId ? { account: tnd.accountId } : { key: accKey }), debit: tnd.amount, description: `تحصيل ${tnd.method === "CASH" ? "نقدي" : "شبكة/بطاقة"} ${ref}` });
        }
      } else jl.push({ key: "AR", debit: inv.total, partnerId, description: desc });
    } else {
      if (opts.tenders?.length) {
        for (const tnd of opts.tenders) jl.push({ ...(tnd.accountId ? { account: tnd.accountId } : { key: tnd.method === "CASH" ? "POS_CASH" : "CARD_CLEARING" }), credit: tnd.amount, description: `رد مبلغ ${ref}` });
      } else jl.push({ key: "AR", credit: inv.total, partnerId, description: desc });
    }
    for (const l of lines) {
      // a debit note that takes a return back credits the returns account, so the return nets to zero where it was booked
      const acc = (isReturn || opts.reversesReturn) && !l.accountId ? { key: "SALES_RETURNS" } : revenue(l);
      if (s > 0) jl.push({ ...acc, credit: Number(l.netAmount), description: l.description });
      else jl.push({ ...acc, debit: Number(l.netAmount), description: l.description });
    }
    const vat = Number(inv.vatTotal);
    if (vat) jl.push(s > 0 ? { key: "VAT_OUT", credit: vat, description: `ضريبة مخرجات ${ref}` } : { key: "VAT_OUT", debit: vat, description: `ضريبة مخرجات ${ref}` });
    if (costTotal) {
      if (s > 0) jl.push({ key: "COGS", debit: costTotal, description: `تكلفة ${ref}` }, { key: "INVENTORY", credit: costTotal, description: `تكلفة ${ref}` });
      else jl.push({ key: "INVENTORY", debit: costTotal, description: `مرتجع ${ref}` }, { key: "COGS", credit: costTotal, description: `مرتجع ${ref}` });
    }
  } else {
    // purchases
    const dr = isReturn ? "credit" : "debit";
    const cr = isReturn ? "debit" : "credit";
    let rcVat = 0;
    for (const l of lines) {
      const net = Number(l.netAmount);
      if (l.productId && l.ptype === "STOCK") {
        if (!isReturn) jl.push({ key: "INVENTORY", debit: net, description: l.description });
        else {
          jl.push({ key: "INVENTORY", credit: l._cost, description: l.description });
          const diff = r2(D(net).minus(l._cost)); // return price vs average cost
          if (diff) jl.push({ key: "COGS", credit: diff, description: `فرق تكلفة مرتجع ${l.description}` });
        }
      } else {
        jl.push({ ...(l.accountId ? { account: l.accountId } : { key: "PURCHASE_EXPENSE" }), [dr]: net, description: l.description } as Line);
      }
      if (l.taxCode === "RC") rcVat = r2(D(rcVat).plus(D(net).times(VAT_F)));
    }
    const vat = Number(inv.vatTotal);
    if (vat) jl.push({ key: "VAT_IN", [dr]: vat, description: `ضريبة مدخلات ${ref}` } as Line);
    if (Number(inv.customsVat)) jl.push({ key: "CUSTOMS_PAYABLE", [cr]: Number(inv.customsVat), description: `ضريبة استيراد مستحقة للجمارك ${ref}` } as Line);
    if (rcVat) {
      jl.push({ key: "VAT_IN", [dr]: rcVat, description: `احتساب عكسي ${ref}` } as Line);
      jl.push({ key: "VAT_OUT", [cr]: rcVat, description: `احتساب عكسي ${ref}` } as Line);
    }
    jl.push({ key: "AP", [cr]: Number(inv.total), partnerId, description: desc } as Line);
  }

  // the document's cost centre / project is carried by the lines that are its revenue or its cost
  // (revenue, cost of sales, purchase expense, and stock bought for it). Receivables, payables, VAT and cash are not
  // costs or revenues of a centre and stay untagged — the same rule the expense voucher follows.
  if (inv.costCenterId) {
    const NOT_CC = new Set(["AR", "AP", "VAT_OUT", "VAT_IN", "POS_CASH", "CARD_CLEARING", "CUSTOMS_PAYABLE"]);
    const pl = new Set((await t.rows(`SELECT id FROM accounts WHERE company_id=$1 AND type IN ('REVENUE','EXPENSE')`, [companyId])).map((a) => a.id));
    for (const l of jl as any[]) if (!l.costCenterId && (l.key ? !NOT_CC.has(l.key) : pl.has(l.account))) l.costCenterId = inv.costCenterId;
  }
  const kindAr = isSale ? (isReturn ? "إشعار دائن / مرتجع مبيعات" : inv.kind === "DEBIT_NOTE" ? "إشعار مدين" : "فاتورة مبيعات") : isReturn ? "مرتجع مشتريات" : inv.kind === "DEBIT_NOTE" ? "إشعار مدين مورد" : "فاتورة مشتريات";
  const entry = await post(t, companyId, {
    date: inv.date,
    type: inv.channel === "POS" ? "POS" : isSale ? (isReturn ? "SALES_RETURN" : "SALES") : isReturn ? "PURCHASE_RETURN" : "PURCHASE",
    sourceType: "INVOICE",
    sourceId: inv.id,
    branchId: inv.branchId,
    reference: ref,
    memo: `${kindAr} ${ref} — ${inv.partnerName || ""}`,
    isDemo: inv.isDemo,
    createdBy: user,
    lines: jl,
  });

  let amountPaid = 0;
  if (opts.tenders?.length) amountPaid = Number(inv.total);
  await t.update("invoices", { id }, {
    number, status: "POSTED", journalId: entry?.id || null, costTotal, amountPaid,
    paymentStatus: amountPaid >= Number(inv.total) ? "PAID" : "UNPAID", issuedAt: opts.issuedAt || new Date(), updatedAt: new Date(),
    tenders: opts.tenders || null, posSessionId: opts.posSessionId || null,
    issuerNo: (await t.maybe(`SELECT m.staff_no FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.company_id=$1 AND u.full_name=$2 AND m.staff_no IS NOT NULL LIMIT 1`, [companyId, user]))?.staffNo || null,
    oversold: oversold.length > 0,
  });
  if (oversold.length) await t.insert("audit_logs", { companyId, userName: user, action: "OVERSELL", entity: "invoice", entityId: id, details: JSON.stringify({ number, items: oversold }) });

  // credit note automatically settles the original invoice's open balance
  if (isReturn && origin && !opts.tenders?.length) {
    const residual = r2(D(origin.total).minus(origin.amountPaid));
    const apply = Math.min(residual, Number(inv.total));
    if (apply > 0) {
      await applySettlement(t, origin.id, apply);
      await applySettlement(t, inv.id, apply);
    }
  }
  if (inv.kind !== "INVOICE" && origin && isReturn && Number(inv.total) >= Number(origin.total) - 0.001) {
    // fully returned
  }

  if (isSale) await loyaltyOnPost(t, company, id);
  if (isSale && inv.kind === "INVOICE" && inv.crmOppId) await crmOnInvoice(t, companyId, inv, user);
  if (isSale) await (IS_EG ? queueDocument(t, company, id) : stampInvoice(t, company, id));
  return getInvoice(t, companyId, id);
}

/** amount is in SAR (book value); fcAmount (invoice currency) is derived from the document rate when omitted. */
export async function applySettlement(t: Db, invoiceId: string, amount: number, fcAmount?: number) {
  const inv = await t.one(`SELECT total, amount_paid, currency, exchange_rate, fc_total, fc_paid FROM invoices WHERE id=$1 FOR UPDATE`, [invoiceId]);
  const paid = r2(D(inv.amountPaid).plus(amount));
  if (paid > Number(inv.total) + 0.001) throw bad("المبلغ المخصص يتجاوز المتبقي على المستند");
  if (paid < -0.001) throw bad("تخصيص غير صحيح");
  const status = paid >= Number(inv.total) - 0.001 ? "PAID" : paid > 0 ? "PARTIAL" : "UNPAID";
  let fcPaid = Number(inv.fcPaid || 0);
  if (inv.currency && inv.currency !== BASE) {
    fcPaid = r2(D(fcPaid).plus(fcAmount !== undefined ? fcAmount : toFc(amount, Number(inv.exchangeRate))));
    if (status === "PAID") fcPaid = Number(inv.fcTotal || 0);
    if (paid <= 0.001) fcPaid = 0;
  }
  await t.exec(`UPDATE invoices SET amount_paid=$2, payment_status=$3, fc_paid=$4, updated_at=now() WHERE id=$1`, [invoiceId, paid, status, fcPaid]);
}

/** quotation → order → invoice (copies lines, keeps traceability) */
export async function convert(t: Db, company: any, id: string, user: string, toKind: string) {
  const src = await getInvoice(t, company.id, id);
  if (!["QUOTATION", "ORDER"].includes(src.kind)) throw bad("يمكن التحويل من عرض سعر أو أمر فقط");
  if (src.status === "CONVERTED") throw conflict("تم تحويل هذا المستند مسبقاً");
  const draft = await saveDraft(t, company, user, {
    direction: src.direction, kind: toKind, date: today(), partnerId: src.partnerId, warehouseId: src.warehouseId, branchId: src.branchId,
    invoiceType: src.invoiceType, originId: null, notes: src.notes, isDemo: src.isDemo, ...(src.salesRepId ? { salesRepId: src.salesRepId } : {}), currency: src.currency, exchangeRate: Number(src.exchangeRate), priceListId: src.priceListId, costCenterId: src.costCenterId || null,
    lines: src.lines.map((l: any) => ({ productId: l.productId, accountId: l.accountId, description: l.description, qty: l.qty, unitPrice: l.fcUnitPrice ?? l.unitPrice, discountPct: l.discountPct, taxCode: l.taxCode, uomId: l.uomId || null })),
    pricesIncludeVat: false,
  });
  // 3.71.0: the invoice of a purchase order issued from a requisition stays tied to the requisition
  // 3.73.0: and to its source document (a supplier's delivery time is measured from the order's date)
  await t.exec(`UPDATE invoices SET notes = COALESCE(notes,'') || $2, crm_opp_id = $3, request_id = (SELECT request_id FROM invoices WHERE id=$4), converted_from = $4 WHERE id=$1`, [draft.id, ` (من ${src.number})`, src.crmOppId || null, id]);
  await t.exec(`UPDATE invoices SET status='CONVERTED', updated_at=now() WHERE id=$1`, [id]);
  return draft;
}

/** Pays the import VAT owed to customs for a posted bill (Dr customs payable / Cr cash-bank). */
export async function payCustomsVat(t: Db, companyId: string, user: string, id: string, accountId: string, date?: string) {
  const inv = await t.one(`SELECT * FROM invoices WHERE id=$1 AND company_id=$2 FOR UPDATE`, [id, companyId], "المستند غير موجود");
  if (inv.status !== "POSTED" || !Number(inv.customsVat)) throw bad("لا توجد ضريبة استيراد مستحقة على هذا المستند");
  if (inv.customsPaidJournalId) throw conflict("ضريبة الجمارك مسددة مسبقاً");
  const acc = await t.one(`SELECT id FROM accounts WHERE id=$1 AND company_id=$2 AND is_cash_bank`, [accountId, companyId], "اختر حساب السداد");
  const d = date && isDate(date) ? date : today();
  const e = await post(t, companyId, { date: d, type: "PAYMENT", sourceType: "INVOICE", sourceId: inv.id, branchId: inv.branchId, reference: inv.number, memo: `سداد ضريبة الاستيراد للجمارك — ${inv.number}`, createdBy: user, isDemo: inv.isDemo, lines: [
    { key: "CUSTOMS_PAYABLE", debit: Number(inv.customsVat), description: `ضريبة جمارك ${inv.number}` },
    { account: acc.id, credit: Number(inv.customsVat), description: `سداد جمارك ${inv.number}` },
  ] });
  await t.exec(`UPDATE invoices SET customs_paid_journal_id=$2 WHERE id=$1`, [id, e!.id]);
  return getInvoice(t, companyId, id);
}
