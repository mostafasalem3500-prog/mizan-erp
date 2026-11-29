/** Point of sale: sessions (shifts), sales, returns, session close with cash count. */
import { claimForSale, linkSale } from "./terminals";
import { Db } from "../db/pool";
import { bad, conflict, r2, D, num, today } from "../lib/core";
import { post, nextNumber, warehouseBranch } from "../accounting/engine";
import { saveDraft, postInvoice, getInvoice, defaultWarehouse } from "./invoices";
import { promotionHits } from "./promotions";
import { combinePct } from "./promoEngine";
import { checkRedemption, recordRedemption } from "./loyalty";
import { calcLine } from "../lib/core";
import { listGroups, resolveChoice, choicePrice, choiceText, serviceSettings, serviceApplies } from "./modifiers";

export async function openSession(t: Db, companyId: string, user: { id: string; name: string }, openingCash: number, warehouseId?: string) {
  const open = await t.maybe(`SELECT id, number FROM pos_sessions WHERE company_id=$1 AND user_id=$2 AND status='OPEN'`, [companyId, user.id]);
  if (open) throw conflict(`لديك وردية مفتوحة بالفعل (${open.number}) — أغلقها أولاً`);
  const number = await nextNumber(t, companyId, "SH", today(), 4);
  return t.insert("pos_sessions", { companyId, number, userId: user.id, userName: user.name, warehouseId: warehouseId || (await defaultWarehouse(t, companyId)), openingCash: r2(num(openingCash)) });
}

export async function currentSession(t: Db, companyId: string, userId: string) {
  return t.maybe(`SELECT * FROM pos_sessions WHERE company_id=$1 AND user_id=$2 AND status='OPEN'`, [companyId, userId]);
}

export interface PosSaleInput {
  sessionId: string;
  partnerId?: string | null;
  lines: { productId: string; qty: number; unitPrice?: number; discountPct?: number; uomId?: string | null; modifiers?: string[] }[]; // unitPrice = before add-ons; modifiers = chosen option ids
  tenders: { method: "CASH" | "CARD" | "BANK" | "CREDIT"; amount: number | null }[]; // amount null → the remainder
  discountPct?: number; // whole-ticket discount
  notes?: string;
  isDemo?: boolean;
  date?: string;
  clientRef?: string; // offline-queued sale id → idempotent replay
  issuedAt?: string; // ISO time the sale actually happened (offline)
  applyPromotions?: boolean; // default true: active offers are applied by the server (same engine as the POS screen)
  redeemPoints?: number; // loyalty points the customer uses on this ticket
  orderId?: string; // restaurant order being paid (service charge comes from its type)
  waiveServiceCharge?: boolean;
  allowOversell?: boolean; // the cashier confirmed selling more than the recorded stock
}

async function walkInCustomer(t: Db, companyId: string) {
  let p = await t.maybe(`SELECT * FROM partners WHERE company_id=$1 AND code='WALKIN'`, [companyId]);
  if (!p) p = await t.insert("partners", { companyId, code: "WALKIN", name: "عميل نقدي", isCustomer: true, kind: "INDIVIDUAL" });
  return p;
}

export async function posSale(t: Db, company: any, user: { id: string; name: string }, s: PosSaleInput) {
  const companyId = company.id;
  if (s.clientRef) {
    const dup = await t.maybe(`SELECT id FROM invoices WHERE company_id=$1 AND client_ref=$2`, [companyId, s.clientRef]);
    if (dup) return { ...(await getInvoice(t, companyId, dup.id)), cashChange: 0, replayed: true };
  }
  const issuedAt = s.clientRef && s.issuedAt && !isNaN(Date.parse(s.issuedAt)) && Date.now() - Date.parse(s.issuedAt) < 7 * 86400000 && Date.parse(s.issuedAt) <= Date.now() + 300000 ? new Date(s.issuedAt) : undefined;
  const saleDate = issuedAt ? new Date(issuedAt.getTime() + 3 * 3600 * 1000).toISOString().slice(0, 10) : s.date || today();
  // sample data: the till time of day it happened (the date stays the sale date)
  const demoAt = !issuedAt && s.isDemo && s.issuedAt && !isNaN(Date.parse(s.issuedAt)) ? new Date(s.issuedAt) : undefined;
  const session = await t.one(`SELECT * FROM pos_sessions WHERE id=$1 AND company_id=$2 FOR UPDATE`, [s.sessionId, companyId], "الوردية غير موجودة");
  if (session.status !== "OPEN") throw conflict("الوردية مغلقة");
  const partner = s.partnerId ? await t.one(`SELECT * FROM partners WHERE id=$1 AND company_id=$2`, [s.partnerId, companyId], "العميل غير موجود") : await walkInCustomer(t, companyId);
  const ids = s.lines.map((l) => l.productId);
  const products = await t.rows(`SELECT * FROM products WHERE company_id=$1 AND id = ANY($2) AND is_active`, [companyId, ids]);
  const pm = new Map(products.map((p) => [p.id, p]));
  const ticketDisc = num(s.discountPct);
  const groups = s.lines.some((l) => Array.isArray(l.modifiers) && l.modifiers.length) || (await t.maybe(`SELECT 1 FROM modifier_groups WHERE company_id=$1 AND is_active AND min_select>0 LIMIT 1`, [companyId])) ? await listGroups(t, companyId, true) : [];
  const base = s.lines.map((l) => {
    const p = pm.get(l.productId);
    if (!p) throw bad("صنف غير موجود أو موقوف");
    // add-ons: checked against the product's groups, priced by the server, added to the unit price
    const mods = groups.length ? resolveChoice(groups, p, l.modifiers) : [];
    const unit = r2((l.unitPrice !== undefined && l.unitPrice !== null ? num(l.unitPrice) : Number(p.salePrice)) + choicePrice(mods));
    return { p, l, unit, mods };
  });
  // offers valid at the moment of the sale (an offline sale keeps the offers of the time it was made)
  const hits = s.applyPromotions === false ? base.map(() => null) : await promotionHits(t, companyId, base.map((b) => ({ productId: b.p.id, qty: num(b.l.qty), unitPrice: b.unit })), issuedAt || new Date(), "POS");
  let lines: any[] = base.map(({ p, l, unit, mods }, i) => ({
    productId: p.id, qty: num(l.qty), unitPrice: unit, discountPct: combinePct(num(l.discountPct), hits[i]?.pct || 0, ticketDisc), taxCode: p.taxCode, uomId: l.uomId || null,
    promotionId: hits[i]?.promotionId || null, promoPct: hits[i]?.pct || 0,
    ...(mods.length ? { description: `${p.name} (${choiceText(mods)})`, modifiers: mods.map((m) => ({ group: m.group, name: m.name, price: m.price, optionId: m.optionId, ...(m.factor ? { factor: m.factor } : {}), ...(m.componentId ? { componentId: m.componentId, componentQty: m.componentQty } : {}) })) } : {}),
  }));
  // service charge of a restaurant order (dine-in by default): a taxable line on what is paid now, after discounts
  const order = s.orderId && /^[0-9a-f-]{36}$/i.test(s.orderId) ? await t.maybe(`SELECT type, guests FROM pos_orders WHERE id=$1 AND company_id=$2`, [s.orderId, companyId]) : null;
  const svc = serviceSettings(company);
  let serviceNote = "";
  if (serviceApplies(svc, order)) {
    const incl = !!company.pricesIncludeVat;
    const goods = lines.reduce((a, l) => a + calcLine(l.qty, l.unitPrice, l.discountPct, l.taxCode, incl).net, 0);
    const amount = r2(goods * svc.pct / 100);
    if (s.waiveServiceCharge) serviceNote = `أُعفي من ${svc.label} (${svc.pct}%) بواسطة ${user.name}`;
    else if (amount > 0) {
      const unitPrice = incl ? r2(calcLine(1, amount, 0, "S", false).total) : amount; // the charge is a % of the net; a VAT-inclusive company enters prices with VAT
      lines.push({ productId: null, description: `${svc.label} ${svc.pct}%`, qty: 1, unitPrice, discountPct: 0, taxCode: "S", modifiers: { serviceCharge: svc.pct } });
    }
  }
  // loyalty points: their value comes off the ticket as an even extra discount on every line
  let redeem: { points: number; value: number } | null = null;
  if (num(s.redeemPoints) > 0) {
    const incl = !!company.pricesIncludeVat;
    const pre = lines.reduce((a, l) => a + calcLine(l.qty, l.unitPrice, l.discountPct, l.taxCode, incl).total, 0);
    redeem = await checkRedemption(t, company, partner, num(s.redeemPoints), pre);
    const extra = (redeem.value / pre) * 100;
    lines = lines.map((l) => ({ ...l, discountPct: combinePct(l.discountPct, extra) }));
  }
  const posRep = await t.maybe(`SELECT id FROM sales_reps WHERE company_id=$1 AND user_id=$2 AND is_active`, [company.id, user.id]);
  const draft = await saveDraft(t, company, user.name, {
    direction: "SALE", kind: "INVOICE", channel: "POS", date: saleDate, partnerId: partner.id, warehouseId: session.warehouseId,
    invoiceType: partner.vatNumber ? "STANDARD" : "SIMPLIFIED", notes: [s.notes, serviceNote].filter(Boolean).join(" — ") || null, lines, isDemo: !!s.isDemo,
    pricesIncludeVat: !!company.pricesIncludeVat,
    // 3.63.0: a cashier who is also a sales representative sells in his own name; otherwise the customer's representative
    ...(posRep ? { salesRepId: posRep.id } : {}),
  } as any);
  const inv = await t.one(`SELECT total FROM invoices WHERE id=$1`, [draft.id]);
  const total = Number(inv.total);
  const fixed = (s.tenders || []).filter((x) => x.amount !== null && x.amount !== undefined).reduce((a, x) => a + num(x.amount), 0);
  const tenders = (s.tenders || []).map((x: any) => ({ method: x.method, amount: x.amount === null || x.amount === undefined ? r2(total - fixed) : r2(num(x.amount)), ...(x.ref && x.method !== "CASH" ? { ref: String(x.ref).trim().slice(0, 40) } : {}), ...(x.terminalPaymentId && x.method === "CARD" ? { terminalPaymentId: String(x.terminalPaymentId) } : {}) })).filter((x) => x.amount > 0);
  // 3.64.0: a card part paid on a linked terminal — the approved payment is checked, its reference becomes the tender's, and it is tied to the invoice
  const claimed: { id: string }[] = [];
  for (const x of tenders as any[]) if (x.terminalPaymentId) {
    const tp = await claimForSale(t, company.id, x.terminalPaymentId, x.amount);
    if (!x.ref) x.ref = String(tp.rrn || tp.authCode || tp.reference).slice(0, 40);
    claimed.push({ id: tp.id }); delete x.terminalPaymentId;
  }
  const paid = r2(tenders.reduce((a, x) => a + x.amount, 0));
  const credit = tenders.find((x) => x.method === "CREDIT");
  let cashChange = 0;
  if (credit) {
    if (partner.code === "WALKIN") throw bad("البيع الآجل يتطلب اختيار عميل مسجل");
    // credit portion goes to AR: post other tenders + AR
  }
  if (paid < total - 0.001 && !credit) throw bad(`المبلغ المدفوع (${paid}) أقل من الإجمالي (${total})`);
  // overpayment in cash → change returned
  if (paid > total + 0.001) {
    const cash = tenders.find((x) => x.method === "CASH");
    if (!cash) throw bad("المبلغ المدفوع أكبر من الإجمالي");
    cashChange = r2(paid - total);
    cash.amount = r2(cash.amount - cashChange);
  }
  // selling past the recorded stock: only when the establishment lets the cashier confirm it (default), never silently
  const allowOversell = !!s.allowOversell && company.accounting?.pos?.oversell !== "BLOCK";
  let postTenders: any[] | undefined = tenders.filter((x) => x.method !== "CREDIT");
  const creditAmount = credit ? r2(total - postTenders.reduce((a, x) => a + x.amount, 0)) : 0;
  let posted: any;
  if (credit) {
    // mixed: post invoice on AR then a receipt for the paid part
    posted = await postInvoice(t, company, draft.id, user.name, { posSessionId: session.id, issuedAt: issuedAt || demoAt, allowOversell });
    if (postTenders.length) {
      const { createPayment } = require("./payments") as typeof import("./payments");
      const cashAcc = await t.one(`SELECT id FROM accounts WHERE company_id=$1 AND system_key='POS_CASH'`, [companyId]);
      const cardAcc = await t.one(`SELECT id FROM accounts WHERE company_id=$1 AND system_key='CARD_CLEARING'`, [companyId]);
      for (const x of postTenders) {
        await createPayment(t, companyId, user.name, { direction: "IN", partnerId: partner.id, date: posted.date, amount: x.amount, method: x.method, accountId: x.method === "CASH" ? cashAcc.id : cardAcc.id, reference: posted.number, allocations: [{ invoiceId: posted.id, amount: x.amount }], isDemo: !!s.isDemo, branchId: posted.branchId });
      }
      await t.exec(`UPDATE invoices SET tenders=$2, pos_session_id=$3 WHERE id=$1`, [posted.id, JSON.stringify([...postTenders, { method: "CREDIT", amount: creditAmount }]), session.id]);
    }
  } else {
    posted = await postInvoice(t, company, draft.id, user.name, { tenders: postTenders, posSessionId: session.id, issuedAt: issuedAt || demoAt, allowOversell });
  }
  const cashPart = r2(postTenders.filter((x) => x.method === "CASH").reduce((a, x) => a + x.amount, 0));
  const cardPart = r2(postTenders.filter((x) => x.method !== "CASH").reduce((a, x) => a + x.amount, 0));
  await t.exec(`UPDATE pos_sessions SET cash_sales=cash_sales+$2, card_sales=card_sales+$3, orders_count=orders_count+1 WHERE id=$1`, [session.id, cashPart, cardPart]);
  for (const cl of claimed) await linkSale(t, cl.id, posted.id);
  if (s.clientRef) await t.exec(`UPDATE invoices SET client_ref=$2 WHERE id=$1`, [posted.id, s.clientRef]);
  if (redeem) await recordRedemption(t, companyId, partner.id, posted.id, redeem.points, r2(redeem.value), user.name);
  return { ...(await getInvoice(t, companyId, posted.id)), cashChange };
}

export async function posReturn(t: Db, company: any, user: { id: string; name: string }, sessionId: string, originId: string, lines: { productId: string; qty: number }[], reason: string, isDemo = false) {
  const companyId = company.id;
  const session = await t.one(`SELECT * FROM pos_sessions WHERE id=$1 AND company_id=$2 FOR UPDATE`, [sessionId, companyId], "الوردية غير موجودة");
  if (session.status !== "OPEN") throw conflict("الوردية مغلقة");
  const origin = await getInvoice(t, companyId, originId);
  if (origin.direction !== "SALE" || origin.kind !== "INVOICE" || origin.status !== "POSTED") throw bad("الفاتورة الأصلية غير صالحة للإرجاع");
  const retLines = lines.map((l) => {
    const ol = origin.lines.find((x: any) => x.productId === l.productId);
    if (!ol) throw bad("الصنف غير موجود في الفاتورة الأصلية");
    return { productId: l.productId, qty: num(l.qty), unitPrice: Number(ol.unitPrice), discountPct: Number(ol.discountPct), taxCode: ol.taxCode, description: ol.description, uomId: ol.uomId || null, promotionId: ol.promotionId || null, modifiers: ol.modifiers || null, promoDiscount: Number(ol.qty) ? r2(Number(ol.promoDiscount || 0) * num(l.qty) / Number(ol.qty)) : 0 };
  });
  const draft = await saveDraft(t, company, user.name, {
    direction: "SALE", kind: "CREDIT_NOTE", channel: "POS", date: today(), partnerId: origin.partnerId, warehouseId: session.warehouseId,
    invoiceType: origin.invoiceType, originId: origin.id, reason: reason || "إرجاع بضاعة", lines: retLines, isDemo, pricesIncludeVat: false,
  });
  const inv = await t.one(`SELECT total FROM invoices WHERE id=$1`, [draft.id]);
  const total = Number(inv.total);
  // refund the way the customer paid: card portion first, rest cash (if origin was credit, settle AR)
  const origTenders: any[] = origin.tenders || [];
  const wasCredit = origTenders.some((x) => x.method === "CREDIT") || !origTenders.length;
  let tenders: any[] | undefined;
  if (!wasCredit) {
    const cardPaid = r2(origTenders.filter((x) => x.method !== "CASH").reduce((a, x) => a + x.amount, 0));
    const card = Math.min(cardPaid, total);
    tenders = [];
    if (card > 0) tenders.push({ method: "CARD", amount: card });
    if (total - card > 0.001) tenders.push({ method: "CASH", amount: r2(total - card) });
  }
  const posted = await postInvoice(t, company, draft.id, user.name, { tenders, posSessionId: session.id });
  const cashPart = r2((tenders || []).filter((x) => x.method === "CASH").reduce((a, x) => a + x.amount, 0));
  await t.exec(`UPDATE pos_sessions SET returns_total=returns_total+$2, cash_sales=cash_sales-$3 WHERE id=$1`, [session.id, total, cashPart]);
  return posted;
}

/** Close: compare counted cash with expected; post cash over/short; move POS cash to main cash. */
export async function closeSession(t: Db, companyId: string, user: string, sessionId: string, countedCash: number, moveToMainCash = true) {
  const s = await t.one(`SELECT * FROM pos_sessions WHERE id=$1 AND company_id=$2 FOR UPDATE`, [sessionId, companyId], "الوردية غير موجودة");
  if (s.status !== "OPEN") throw conflict("الوردية مغلقة مسبقاً");
  const expected = r2(D(s.openingCash).plus(s.cashSales));
  const counted = r2(num(countedCash));
  const diff = r2(counted - expected);
  const lines: any[] = [];
  if (diff !== 0) {
    lines.push(diff > 0 ? { key: "POS_CASH", debit: diff, description: `زيادة صندوق الوردية ${s.number}` } : { key: "POS_CASH", credit: -diff, description: `عجز صندوق الوردية ${s.number}` });
    lines.push(diff > 0 ? { key: "CASH_DIFF", credit: diff, description: `زيادة صندوق ${s.number}` } : { key: "CASH_DIFF", debit: -diff, description: `عجز صندوق ${s.number}` });
  }
  if (moveToMainCash && s.cashSales > 0) {
    const move = r2(D(s.cashSales).plus(diff > 0 ? diff : 0)); // hand over the sales cash (keep float)
    if (move > 0) lines.push({ key: "CASH", debit: move, description: `توريد نقدية الوردية ${s.number}` }, { key: "POS_CASH", credit: move, description: `توريد نقدية الوردية ${s.number}` });
  }
  let journalId: string | null = null;
  if (lines.length) {
    const e = await post(t, companyId, { date: today(), type: "POS_CLOSE", sourceType: "POS_SESSION", sourceId: s.id, branchId: await warehouseBranch(t, companyId, s.warehouseId), reference: s.number, memo: `إغلاق وردية ${s.number} — ${s.userName || ""}`, createdBy: user, isDemo: s.isDemo, lines });
    journalId = e?.id || null;
  }
  return t.update("pos_sessions", { id: s.id }, { status: "CLOSED", closedAt: new Date(), expectedCash: expected, countedCash: counted, difference: diff, journalId });
}
