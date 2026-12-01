/**
 * 3.70.0 — purchase requisitions and the comparison of supplier quotations.
 *
 * Someone asks for what is needed (a requisition), a manager approves it, the buyer sends a request for quotation to
 * several suppliers (each one an RFQ document — the program's purchase quotation), types the prices each supplier gives
 * into one comparison sheet, and awards: the whole request to one supplier, or each line to the cheapest. The award
 * raises the purchase order(s); nothing is posted to the books before the supplier's invoice, as before.
 */
import { Db } from "../db/pool";
import { bad, conflict, num, r2, isDate, today, TAX_CODES } from "../lib/core";
import { nextNumber } from "../accounting/engine";
import { saveDraft, getInvoice } from "./invoices";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const uid = (x: any) => (UUID.test(String(x || "")) ? String(x) : null);
const n = (x: any) => Number(x || 0);
const r3 = (x: number) => Math.round(x * 1000) / 1000;
const iso = (d: any) => (d ? (d instanceof Date ? new Date(d.getTime() + 3 * 3600e3).toISOString() : String(d)).slice(0, 10) : null);
const txt = (x: any, max = 300) => (x === undefined || x === null || String(x).trim() === "" ? null : String(x).trim().slice(0, max));
export const STATUS_AR: Record<string, string> = { DRAFT: "مسودة", SUBMITTED: "بانتظار الاعتماد", APPROVED: "معتمد", REJECTED: "مرفوض", RFQ: "طُلبت عروض الأسعار", ORDERED: "صدر أمر الشراء", CANCELLED: "ملغى" };
export const PRIORITY_AR: Record<string, string> = { LOW: "منخفضة", NORMAL: "عادية", HIGH: "مرتفعة", URGENT: "عاجلة" };

async function cleanLines(t: Db, C: string, lines: any) {
  if (!Array.isArray(lines) || !lines.length) throw bad("أضف صنفاً واحداً على الأقل");
  if (lines.length > 100) throw bad("حتى 100 سطر في الطلب");
  const ids = lines.map((l: any) => uid(l.productId)).filter(Boolean) as string[];
  const products = new Map((ids.length ? await t.rows(`SELECT id, name, unit, purchase_price, tax_code FROM products WHERE company_id=$1 AND id = ANY($2)`, [C, ids]) : []).map((p: any) => [p.id, p]));
  return lines.map((l: any, i: number) => {
    const p = uid(l.productId) ? products.get(l.productId) : null;
    if (l.productId && !p) throw bad(`الصنف في السطر ${i + 1} غير موجود`);
    const description = txt(l.description, 300) || p?.name; if (!description) throw bad(`اكتب وصف السطر ${i + 1}`);
    const qty = r3(num(l.qty)); if (!(qty > 0)) throw bad(`الكمية في السطر ${i + 1} يجب أن تكون أكبر من صفر`);
    const estPrice = l.estPrice === undefined || l.estPrice === null || l.estPrice === "" ? (p ? n(p.purchasePrice) : 0) : Math.max(0, num(l.estPrice));
    return { key: String(i + 1), productId: p?.id || null, description, unit: txt(l.unit, 20) || p?.unit || null, qty, estPrice: r2(estPrice) };
  });
}

export async function saveRequest(t: Db, C: string, who: { name: string; id: string }, b: any, id?: string) {
  const cur = id ? await t.one(`SELECT * FROM purchase_requests WHERE id=$1 AND company_id=$2 FOR UPDATE`, [uid(id), C], "الطلب غير موجود") : null;
  if (cur && !["DRAFT", "REJECTED"].includes(cur.status)) throw conflict("الطلب أُرسل للاعتماد — لا يُعدَّل");
  const date = isDate(b.date) ? String(b.date) : cur ? iso(cur.date)! : today();
  if (b.neededBy && !isDate(b.neededBy)) throw bad("تاريخ الحاجة غير صحيح");
  if (b.neededBy && b.neededBy < date) throw bad("تاريخ الحاجة قبل تاريخ الطلب");
  const cc = uid(b.costCenterId); if (cc) await t.one(`SELECT id FROM cost_centers WHERE id=$1 AND company_id=$2`, [cc, C], "المركز غير موجود");
  const wh = uid(b.warehouseId); if (wh) await t.one(`SELECT id FROM warehouses WHERE id=$1 AND company_id=$2`, [wh, C], "المستودع غير موجود");
  const v: any = { date, neededBy: b.neededBy || null, department: txt(b.department, 80), costCenterId: cc, warehouseId: wh, priority: PRIORITY_AR[b.priority] ? b.priority : "NORMAL",
    lines: JSON.stringify(await cleanLines(t, C, b.lines)), notes: txt(b.notes, 1000), status: "DRAFT", updatedAt: new Date() };
  const row = cur ? await t.update("purchase_requests", { id: cur.id }, v)
    : await t.insert("purchase_requests", { companyId: C, number: await nextNumber(t, C, "PRS", date), requestedBy: who.name, requesterId: who.id, ...v, isDemo: !!b.isDemo });
  if (b.submit) return submitRequest(t, C, row.id);
  return getRequest(t, C, row.id);
}
export async function submitRequest(t: Db, C: string, id: string) {
  const r = await t.one(`SELECT * FROM purchase_requests WHERE id=$1 AND company_id=$2 FOR UPDATE`, [uid(id), C], "الطلب غير موجود");
  if (!["DRAFT", "REJECTED"].includes(r.status)) throw conflict("الطلب مرسَل مسبقاً");
  await t.exec(`UPDATE purchase_requests SET status='SUBMITTED', decided_by=NULL, decided_at=NULL, decision_note=NULL, updated_at=now() WHERE id=$1`, [r.id]);
  return getRequest(t, C, r.id);
}
/** Approving is not for the one who asked, when someone else in the establishment can do it. */
export async function decideRequest(t: Db, C: string, who: { name: string; id: string; isAdmin: boolean }, id: string, approve: boolean, note?: string) {
  const r = await t.one(`SELECT * FROM purchase_requests WHERE id=$1 AND company_id=$2 FOR UPDATE`, [uid(id), C], "الطلب غير موجود");
  if (r.status !== "SUBMITTED") throw conflict("الطلب ليس بانتظار الاعتماد");
  if (r.requesterId === who.id && !who.isAdmin) {
    const others = await t.one(`SELECT COUNT(*)::int c FROM memberships WHERE company_id=$1 AND is_active AND user_id<>$2`, [C, who.id]);
    if (others.c > 0) throw conflict("لا يعتمد مقدّم الطلب طلبه — يعتمده مسؤول آخر");
  }
  if (!approve && !txt(note)) throw bad("اكتب سبب الرفض");
  await t.exec(`UPDATE purchase_requests SET status=$2, decided_by=$3, decided_at=now(), decision_note=$4, updated_at=now() WHERE id=$1`, [r.id, approve ? "APPROVED" : "REJECTED", who.name, txt(note, 300)]);
  return getRequest(t, C, r.id);
}
export async function cancelRequest(t: Db, C: string, id: string) {
  const r = await t.one(`SELECT * FROM purchase_requests WHERE id=$1 AND company_id=$2 FOR UPDATE`, [uid(id), C], "الطلب غير موجود");
  if (["ORDERED", "CANCELLED"].includes(r.status)) throw conflict("لا يُلغى طلب صدر أمر شرائه");
  await t.exec(`UPDATE purchase_requests SET status='CANCELLED', updated_at=now() WHERE id=$1`, [r.id]);
  await t.exec(`DELETE FROM invoice_lines WHERE invoice_id IN (SELECT id FROM invoices WHERE request_id=$1 AND status='DRAFT' AND kind='QUOTATION')`, [r.id]);
  await t.exec(`DELETE FROM invoices WHERE request_id=$1 AND status='DRAFT' AND kind='QUOTATION'`, [r.id]);
  return getRequest(t, C, r.id);
}

/** A request for quotation to each supplier chosen: an RFQ document with the request's lines, prices left to fill. */
export async function sendRfq(t: Db, company: any, user: string, id: string, supplierIds: any) {
  const C = company.id;
  const r = await t.one(`SELECT * FROM purchase_requests WHERE id=$1 AND company_id=$2 FOR UPDATE`, [uid(id), C], "الطلب غير موجود");
  if (!["APPROVED", "RFQ"].includes(r.status)) throw conflict(r.status === "SUBMITTED" ? "الطلب بانتظار الاعتماد" : "اعتمد الطلب أولاً");
  const ids = [...new Set((Array.isArray(supplierIds) ? supplierIds : []).map(uid).filter(Boolean))] as string[];
  if (!ids.length) throw bad("اختر مورداً واحداً على الأقل");
  if (ids.length > 10) throw bad("حتى 10 موردين للطلب الواحد");
  const sups = await t.rows(`SELECT id, name, is_supplier FROM partners WHERE company_id=$1 AND id = ANY($2)`, [C, ids]);
  for (const s of sups) if (!s.isSupplier) throw bad(`«${s.name}» ليس مورداً`);
  if (sups.length !== ids.length) throw bad("مورد غير موجود");
  const have = new Set((await t.rows(`SELECT partner_id FROM invoices WHERE request_id=$1 AND kind='QUOTATION'`, [r.id])).map((x: any) => x.partnerId));
  const prods = new Map((await t.rows(`SELECT id, tax_code FROM products WHERE company_id=$1 AND id = ANY($2)`, [C, (r.lines || []).map((l: any) => l.productId).filter(Boolean)])).map((p: any) => [p.id, p]));
  let made = 0;
  for (const s of sups) {
    if (have.has(s.id)) continue;
    const doc = await saveDraft(t, company, user, { direction: "PURCHASE", kind: "QUOTATION", date: today(), partnerId: s.id, warehouseId: r.warehouseId || undefined, costCenterId: r.costCenterId || undefined, isDemo: !!r.isDemo,
      notes: `طلب عرض سعر — طلب الشراء ${r.number}${r.neededBy ? ` — مطلوب قبل ${iso(r.neededBy)}` : ""}`,
      lines: (r.lines || []).map((l: any) => ({ productId: l.productId || undefined, description: l.description, qty: n(l.qty), unitPrice: 0, taxCode: (l.productId && prods.get(l.productId)?.taxCode) || "S" })) } as any);
    await t.exec(`UPDATE invoices SET request_id=$2 WHERE id=$1`, [doc.id, r.id]);
    made++;
  }
  await t.exec(`UPDATE purchase_requests SET status='RFQ', updated_at=now() WHERE id=$1`, [r.id]);
  return { ...(await getRequest(t, C, r.id)), made };
}

async function quotesOf(t: Db, requestId: string) {
  const qs = await t.rows(`SELECT i.id, i.number, i.status, i.partner_id, i.partner_name, i.lead_days, i.taxable, i.vat_total, i.total, i.updated_at FROM invoices i WHERE i.request_id=$1 AND i.kind='QUOTATION' ORDER BY i.created_at`, [requestId]);
  const lines = qs.length ? await t.rows(`SELECT invoice_id, product_id, description, qty, unit_price, net_amount, vat_amount, tax_code, sort FROM invoice_lines WHERE invoice_id = ANY($1) ORDER BY sort`, [qs.map((q) => q.id)]) : [];
  return qs.map((q) => ({ ...q, lines: lines.filter((l) => l.invoiceId === q.id) }));
}
/** Which line of a quotation answers which line of the request: the same item, else the same text, else the same place. */
function match(reqLines: any[], qLines: any[]) {
  const used = new Set<number>(); const out = new Map<string, any>();
  reqLines.forEach((rl: any, i: number) => {
    let j = qLines.findIndex((ql: any, k: number) => !used.has(k) && rl.productId && ql.productId === rl.productId);
    if (j < 0) j = qLines.findIndex((ql: any, k: number) => !used.has(k) && String(ql.description || "").trim() === String(rl.description || "").trim());
    if (j < 0 && qLines[i] && !used.has(i)) j = i;
    if (j >= 0) { used.add(j); out.set(rl.key, qLines[j]); }
  });
  return out;
}

/** The supplier's answer typed into the comparison: unit prices (0 = not offered) and delivery days. */
export async function saveQuote(t: Db, company: any, user: string, requestId: string, quoteId: string, b: any) {
  const C = company.id;
  const r = await t.one(`SELECT * FROM purchase_requests WHERE id=$1 AND company_id=$2`, [uid(requestId), C], "الطلب غير موجود");
  if (r.status !== "RFQ") throw conflict("لا تُعدَّل العروض بعد الترسية");
  const q = await t.one(`SELECT * FROM invoices WHERE id=$1 AND request_id=$2 AND kind='QUOTATION'`, [uid(quoteId), r.id], "العرض غير موجود");
  if (q.status !== "DRAFT") throw conflict("العرض محوَّل إلى أمر شراء");
  const doc = await getInvoice(t, C, q.id);
  const prices = b.prices || {};
  const map = match(r.lines || [], doc.lines || []);
  const lines = (r.lines || []).map((rl: any) => {
    const ql: any = map.get(rl.key);
    const price = prices[rl.key] !== undefined && prices[rl.key] !== null && prices[rl.key] !== "" ? Math.max(0, num(prices[rl.key])) : n(ql?.unitPrice);
    return { productId: rl.productId || undefined, description: rl.description, qty: n(rl.qty), unitPrice: Math.round(price * 10000) / 10000, taxCode: ql?.taxCode || "S" };
  });
  await saveDraft(t, company, user, { direction: "PURCHASE", kind: "QUOTATION", date: iso(q.date)!, partnerId: q.partnerId, warehouseId: q.warehouseId || undefined, costCenterId: q.costCenterId || undefined, notes: q.notes, supplierRef: txt(b.supplierRef, 60) || q.supplierRef || undefined, isDemo: !!q.isDemo, lines } as any, q.id);
  const lead = b.leadDays === undefined || b.leadDays === null || b.leadDays === "" ? q.leadDays : Math.max(0, Math.min(365, Math.round(num(b.leadDays))));
  await t.exec(`UPDATE invoices SET request_id=$2, lead_days=$3 WHERE id=$1`, [q.id, r.id, lead]);
  return compare(t, C, r.id);
}

/** The comparison sheet: each line against each supplier, the cheapest marked, and what each way of awarding costs. */
export async function compare(t: Db, C: string, id: string) {
  const r = await t.one(`SELECT * FROM purchase_requests WHERE id=$1 AND company_id=$2`, [uid(id), C], "الطلب غير موجود");
  const quotes = await quotesOf(t, r.id);
  const reqLines = r.lines || [];
  const maps = new Map(quotes.map((q) => [q.id, match(reqLines, q.lines)]));
  const lines = reqLines.map((rl: any) => {
    const offers = quotes.map((q) => { const ql: any = maps.get(q.id)!.get(rl.key); const price = ql ? n(ql.unitPrice) : 0; return { quoteId: q.id, price, net: r2(price * n(rl.qty)), vat: ql ? n(ql.vatAmount) : 0 }; });
    const priced = offers.filter((o) => o.price > 0);
    const best = priced.length ? priced.reduce((a, o) => (o.price < a.price ? o : a)) : null;
    return { key: rl.key, productId: rl.productId, description: rl.description, unit: rl.unit, qty: n(rl.qty), estPrice: n(rl.estPrice), offers, bestQuoteId: best?.quoteId || null, bestPrice: best?.price || null, spread: priced.length > 1 ? r2(Math.max(...priced.map((o) => o.price)) - best!.price) : 0 };
  });
  const suppliers = quotes.map((q) => {
    const mine = lines.map((l: any) => l.offers.find((o: any) => o.quoteId === q.id)!);
    const offered = mine.filter((o: any) => o.price > 0).length;
    return { quoteId: q.id, number: q.number, partnerId: q.partnerId, partnerName: q.partnerName, leadDays: q.leadDays, status: q.status, offered, complete: offered === lines.length, net: r2(mine.reduce((a: number, o: any) => a + o.net, 0)), vat: r2(mine.reduce((a: number, o: any) => a + o.vat, 0)),
      wins: lines.filter((l: any) => l.bestQuoteId === q.id).length };
  });
  const complete = suppliers.filter((s) => s.complete);
  const cheapest = complete.length ? complete.reduce((a, s) => (s.net < a.net ? s : a)) : null;
  const bestMix = r2(lines.reduce((a: number, l: any) => a + (l.bestPrice ? l.bestPrice * l.qty : 0), 0));
  const est = r2(reqLines.reduce((a: number, l: any) => a + n(l.estPrice) * n(l.qty), 0));
  return { id: r.id, number: r.number, status: r.status, lines, suppliers, cheapestQuoteId: cheapest?.quoteId || null, cheapestNet: cheapest?.net ?? null, bestMixNet: bestMix, estimate: est,
    saving: cheapest ? r2(cheapest.net - bestMix) : null, award: r.award || null, unpriced: lines.filter((l: any) => !l.bestQuoteId).length };
}

/** Award: the whole request to one supplier, or each line to whom it is given (default: the cheapest). Raises the purchase orders. */
export async function award(t: Db, company: any, user: string, id: string, b: any) {
  const C = company.id;
  const r = await t.one(`SELECT * FROM purchase_requests WHERE id=$1 AND company_id=$2 FOR UPDATE`, [uid(id), C], "الطلب غير موجود");
  if (r.status !== "RFQ") throw conflict(r.status === "ORDERED" ? "صدر أمر الشراء مسبقاً" : "أرسل طلبات عروض الأسعار أولاً");
  const cmp = await compare(t, C, r.id);
  const choice: Record<string, string> = {};
  if (b.mode === "SUPPLIER") {
    const s = cmp.suppliers.find((x) => x.quoteId === uid(b.quoteId)); if (!s) throw bad("اختر المورد");
    for (const l of cmp.lines) { if (!(l.offers.find((o: any) => o.quoteId === s.quoteId)!.price > 0)) throw bad(`«${s.partnerName}» لم يسعّر «${l.description}» — رسِّ السطور منفردة أو أكمل سعره`); choice[l.key] = s.quoteId; }
  } else {
    const given = b.choice || {};
    for (const l of cmp.lines) {
      const q = uid(given[l.key]) || l.bestQuoteId;
      if (!q) { if (b.skipUnpriced) continue; throw bad(`لا عرض سعر لـ«${l.description}»`); }
      if (!(l.offers.find((o: any) => o.quoteId === q)?.price! > 0)) throw bad(`المورد المختار لم يسعّر «${l.description}»`);
      choice[l.key] = q;
    }
  }
  if (!Object.keys(choice).length) throw bad("لا سطور للترسية");
  const quotes = await quotesOf(t, r.id);
  const orders: string[] = [];
  for (const q of quotes) {
    const mine = cmp.lines.filter((l: any) => choice[l.key] === q.id);
    if (!mine.length) continue;
    const doc = await getInvoice(t, C, q.id);
    const map = match(r.lines || [], doc.lines || []);
    const po = await saveDraft(t, company, user, { direction: "PURCHASE", kind: "ORDER", date: today(), partnerId: q.partnerId, warehouseId: r.warehouseId || undefined, costCenterId: r.costCenterId || undefined, isDemo: !!r.isDemo,
      supplierRef: doc.supplierRef || undefined, notes: `أمر شراء — طلب الشراء ${r.number} — عرض ${q.number}${q.leadDays ? ` — التوريد خلال ${q.leadDays} يوماً` : ""}`,
      lines: mine.map((l: any) => { const ql: any = map.get(l.key); return { productId: l.productId || undefined, description: l.description, qty: l.qty, unitPrice: n(ql?.unitPrice), taxCode: ql?.taxCode || "S" }; }) } as any);
    await t.exec(`UPDATE invoices SET request_id=$2, lead_days=$3 WHERE id=$1`, [po.id, r.id, q.leadDays]);
    await t.exec(`UPDATE invoices SET status='CONVERTED', updated_at=now() WHERE id=$1`, [q.id]);
    orders.push(po.id);
  }
  await t.exec(`UPDATE purchase_requests SET status='ORDERED', award=$2, updated_at=now() WHERE id=$1`, [r.id, JSON.stringify({ by: user, at: new Date().toISOString(), mode: b.mode === "SUPPLIER" ? "SUPPLIER" : "LINES", choice, orders })]);
  return getRequest(t, C, r.id);
}

export async function getRequest(t: Db, C: string, id: string) {
  const r = await t.one(`SELECT r.*, cc.name cost_center_name, w.name warehouse_name FROM purchase_requests r LEFT JOIN cost_centers cc ON cc.id=r.cost_center_id LEFT JOIN warehouses w ON w.id=r.warehouse_id WHERE r.id=$1 AND r.company_id=$2`, [uid(id), C], "الطلب غير موجود");
  const docs = await t.rows(`SELECT id, number, kind, status, partner_name, total, lead_days FROM invoices WHERE request_id=$1 ORDER BY kind, created_at`, [r.id]);
  return { id: r.id, number: r.number, date: iso(r.date), neededBy: iso(r.neededBy), requestedBy: r.requestedBy, requesterId: r.requesterId, department: r.department, costCenterId: r.costCenterId, costCenterName: r.costCenterName,
    warehouseId: r.warehouseId, warehouseName: r.warehouseName, priority: r.priority, priorityName: PRIORITY_AR[r.priority], status: r.status, statusName: STATUS_AR[r.status], lines: r.lines || [], notes: r.notes,
    decidedBy: r.decidedBy, decidedAt: r.decidedAt, decisionNote: r.decisionNote, award: r.award, isDemo: r.isDemo,
    estimate: r2((r.lines || []).reduce((a: number, l: any) => a + n(l.estPrice) * n(l.qty), 0)),
    quotes: docs.filter((d) => d.kind === "QUOTATION").map((d) => ({ id: d.id, number: d.number, status: d.status, partnerName: d.partnerName, total: n(d.total), leadDays: d.leadDays })),
    orders: docs.filter((d) => d.kind === "ORDER").map((d) => ({ id: d.id, number: d.number, status: d.status, partnerName: d.partnerName, total: n(d.total) })),
    // 3.71.0: the suppliers' invoices for the orders (converted from them), so the request shows what was received and billed
    invoices: docs.filter((d) => d.kind === "INVOICE").map((d) => ({ id: d.id, number: d.number, status: d.status, partnerName: d.partnerName, total: n(d.total) })),
    received: r2(docs.filter((d) => d.kind === "INVOICE" && d.status === "POSTED").reduce((a: number, d: any) => a + n(d.total), 0)),
    ordered: r2(docs.filter((d) => d.kind === "ORDER").reduce((a: number, d: any) => a + n(d.total), 0)) };
}
export async function listRequests(t: Db, C: string, q: any = {}, mineOf?: string | null) {
  const st = STATUS_AR[q.status] ? q.status : null;
  const rows = await t.rows(`SELECT r.*, (SELECT COUNT(*) FROM invoices WHERE request_id=r.id AND kind='QUOTATION')::int quotes FROM purchase_requests r WHERE r.company_id=$1 ${st ? "AND r.status=$2" : ""} ${mineOf ? `AND r.requester_id='${uid(mineOf)}'` : ""} ORDER BY r.date DESC, r.number DESC LIMIT 500`, st ? [C, st] : [C]);
  const list = rows.map((r) => ({ id: r.id, number: r.number, date: iso(r.date), neededBy: iso(r.neededBy), requestedBy: r.requestedBy, department: r.department, priority: r.priority, priorityName: PRIORITY_AR[r.priority], status: r.status, statusName: STATUS_AR[r.status],
    items: (r.lines || []).length, estimate: r2((r.lines || []).reduce((a: number, l: any) => a + n(l.estPrice) * n(l.qty), 0)), quotes: r.quotes, late: !!r.neededBy && iso(r.neededBy)! < today() && !["ORDERED", "CANCELLED", "REJECTED"].includes(r.status) }));
  const count = (s: string) => list.filter((x) => x.status === s).length;
  return { rows: list, counts: { submitted: count("SUBMITTED"), approved: count("APPROVED"), rfq: count("RFQ"), ordered: count("ORDERED"), late: list.filter((x) => x.late).length } };
}
