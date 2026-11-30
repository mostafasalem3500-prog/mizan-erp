/**
 * 3.69.0 — customer relationship management, inside the books rather than beside them.
 *
 *   lead         someone who showed interest: where he came from, who follows him, how warm he is. He becomes a customer
 *                and an opportunity, or is set aside with the reason.
 *   opportunity  a sale being worked on: the customer (or, until there is one, a name and a phone), the amount expected,
 *                the stage it has reached — each stage carries a chance of winning, so the pipeline has a weighted value —
 *                and the day it should close. A quotation made from it is an ordinary quotation that carries it; the
 *                invoice that quotation becomes wins it by itself when posted, at the invoice's amount before VAT.
 *   activities   calls, meetings and follow-ups are the tasks of the record panel (3.66), files and notes its files and notes.
 *
 * A representative's user may be limited to his own leads and opportunities (a setting); whoever reads the reports sees all.
 */
import { randomUUID } from "crypto";
import { Db } from "../db/pool";
import { AppError, bad, conflict, num, r2, isDate, today, addDays } from "../lib/core";
import { nextNumber } from "../accounting/engine";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const n = (v: any) => Number(v || 0);
const iso = (d: any) => (d ? (d instanceof Date ? new Date(d.getTime() + 3 * 3600e3).toISOString() : String(d)).slice(0, 10) : null);
const text = (v: any, max = 200) => { const s = String(v ?? "").trim(); return s ? s.slice(0, max) : null; };
const uid = (v: any) => (v && UUID.test(String(v)) ? String(v) : null);

export const SOURCES: Record<string, string> = { WEBSITE: "الموقع الإلكتروني", REFERRAL: "توصية من عميل", SOCIAL: "وسائل التواصل", WHATSAPP: "واتساب", CALL: "اتصال وارد", VISIT: "زيارة ميدانية", EXHIBITION: "معرض أو فعالية", CAMPAIGN: "حملة إعلانية", EXISTING: "عميل حالي", OTHER: "أخرى" };
export const LEAD_STATUS: Record<string, string> = { NEW: "جديد", CONTACTED: "تم التواصل", QUALIFIED: "مؤهَّل", UNQUALIFIED: "غير مؤهَّل", CONVERTED: "تحوّل إلى فرصة" };
export const RATINGS: Record<string, string> = { HOT: "ساخن", WARM: "دافئ", COLD: "بارد" };
export const LOST_REASONS: Record<string, string> = { PRICE: "السعر", COMPETITOR: "اختار منافساً", NO_BUDGET: "لا ميزانية", NO_RESPONSE: "انقطع التواصل", TIMING: "التوقيت غير مناسب", NOT_FIT: "المنتج لا يناسب حاجته", CANCELLED: "أُلغي المشروع", OTHER: "سبب آخر" };
const DEFAULT_STAGES: { name: string; probability: number; kind: string; onQuote?: boolean }[] = [
  { name: "جديدة", probability: 10, kind: "OPEN" }, { name: "تأهيل وتحديد الحاجة", probability: 25, kind: "OPEN" }, { name: "عرض سعر", probability: 50, kind: "OPEN", onQuote: true },
  { name: "تفاوض", probability: 75, kind: "OPEN" }, { name: "مكسوبة", probability: 100, kind: "WON" }, { name: "خاسرة", probability: 0, kind: "LOST" },
];
export type Scope = { repId: string | null } | null; // null: sees everything; {repId}: only that representative's (none when repId is null)
const mine = (s: Scope, col: string, args: any[]) => { if (!s) return ""; args.push(s.repId || "00000000-0000-0000-0000-000000000000"); return ` AND ${col}=$${args.length}`; };

// ───────────────────────── settings and stages ─────────────────────────
export async function crmSettings(t: Db, C: string) {
  const c = await t.one(`SELECT accounting->'crm' s FROM companies WHERE id=$1`, [C]);
  const s = c.s || {};
  return { ownOnly: !!s.ownOnly, staleDays: Math.min(90, Math.max(1, Math.round(num(s.staleDays, 7)))), idleDays: Math.min(180, Math.max(1, Math.round(num(s.idleDays, 14)))), formEnabled: !!s.formEnabled && !!s.formToken, formToken: s.formToken || null, formTitle: s.formTitle || null };
}
export async function saveCrmSettings(t: Db, C: string, b: any) {
  const cur = await crmSettings(t, C);
  const next: any = { ownOnly: b.ownOnly === undefined ? cur.ownOnly : !!b.ownOnly, staleDays: b.staleDays === undefined ? cur.staleDays : Math.min(90, Math.max(1, Math.round(num(b.staleDays, 7)))), idleDays: b.idleDays === undefined ? cur.idleDays : Math.min(180, Math.max(1, Math.round(num(b.idleDays, 14)))),
    formEnabled: b.formEnabled === undefined ? cur.formEnabled : !!b.formEnabled, formToken: cur.formToken, formTitle: b.formTitle === undefined ? cur.formTitle : text(b.formTitle, 120) };
  // the form's address is made the first time it is switched on, and again when a new one is asked for (the old one stops)
  if ((next.formEnabled && !next.formToken) || b.renewForm) next.formToken = randomUUID().replace(/-/g, "");
  await t.exec(`UPDATE companies SET accounting = jsonb_set(COALESCE(accounting,'{}'::jsonb), '{crm}', $2::jsonb) WHERE id=$1`, [C, JSON.stringify(next)]);
  return crmSettings(t, C);
}
const stageShape = (s: any) => ({ id: s.id, name: s.name, sort: s.sort, probability: n(s.probability), kind: s.kind, onQuote: !!s.onQuote, isActive: s.isActive, open: s.open === undefined ? undefined : Number(s.open) });
export async function listStages(t: Db, C: string) {
  let rows = await t.rows(`SELECT s.*, (SELECT COUNT(*) FROM crm_opportunities o WHERE o.stage_id=s.id AND o.status='OPEN') open FROM crm_stages s WHERE s.company_id=$1 ORDER BY (s.kind<>'OPEN'), s.sort, s.created_at`, [C]);
  if (!rows.length) {
    let k = 0;
    for (const d of DEFAULT_STAGES) await t.exec(`INSERT INTO crm_stages(company_id, name, sort, probability, kind, on_quote) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING`, [C, d.name, (k += 10), d.probability, d.kind, !!d.onQuote]);
    rows = await t.rows(`SELECT s.*, 0 open FROM crm_stages s WHERE s.company_id=$1 ORDER BY (s.kind<>'OPEN'), s.sort, s.created_at`, [C]);
  }
  return rows.map(stageShape);
}
export async function saveStage(t: Db, C: string, b: any, id?: string) {
  await listStages(t, C);
  const name = text(b.name, 60); if (!name) throw bad("اسم المرحلة مطلوب");
  const cur = id ? await t.one(`SELECT * FROM crm_stages WHERE id=$1 AND company_id=$2`, [uid(id), C], "المرحلة غير موجودة") : null;
  const kind = cur ? cur.kind : "OPEN"; // «won» and «lost» are one each and stay what they are
  const prob = kind === "WON" ? 100 : kind === "LOST" ? 0 : r2(num(b.probability));
  if (!(prob >= 0 && prob <= 100)) throw bad("احتمال الفوز بين 0 و100");
  const row: any = { name, probability: prob, isActive: kind !== "OPEN" ? true : b.isActive !== false, onQuote: kind === "OPEN" && !!b.onQuote };
  if (b.sort !== undefined) row.sort = Math.round(num(b.sort));
  const dup = (e: any) => { if (e.code === "23505") throw conflict("توجد مرحلة بهذا الاسم"); throw e; };
  if (row.onQuote) await t.exec(`UPDATE crm_stages SET on_quote=false WHERE company_id=$1`, [C]);
  if (cur) {
    if (!row.isActive && n((await t.one(`SELECT COUNT(*) c FROM crm_opportunities WHERE stage_id=$1 AND status='OPEN'`, [cur.id])).c)) throw conflict("في هذه المرحلة فرص مفتوحة — انقلها أولاً");
    return stageShape(await t.update("crm_stages", { id: cur.id, companyId: C }, row).catch(dup));
  }
  if (n((await t.one(`SELECT COUNT(*) c FROM crm_stages WHERE company_id=$1`, [C])).c) >= 20) throw bad("حتى 20 مرحلة");
  if (row.sort === undefined) row.sort = n((await t.one(`SELECT COALESCE(MAX(sort),0) m FROM crm_stages WHERE company_id=$1 AND kind='OPEN'`, [C])).m) + 10;
  return stageShape(await t.insert("crm_stages", { companyId: C, kind: "OPEN", ...row }).catch(dup));
}
export async function deleteStage(t: Db, C: string, id: string) {
  const s = await t.one(`SELECT * FROM crm_stages WHERE id=$1 AND company_id=$2`, [uid(id), C], "المرحلة غير موجودة");
  if (s.kind !== "OPEN") throw conflict("مرحلتا «مكسوبة» و«خاسرة» لا تُحذفان");
  if (n((await t.one(`SELECT COUNT(*) c FROM crm_opportunities WHERE stage_id=$1`, [s.id])).c)) throw conflict("مرّت بهذه المرحلة فرص — أوقفها بدل حذفها");
  if (n((await t.one(`SELECT COUNT(*) c FROM crm_stages WHERE company_id=$1 AND kind='OPEN' AND is_active`, [C])).c) <= 1) throw conflict("تبقى مرحلة مفتوحة واحدة على الأقل");
  await t.exec(`DELETE FROM crm_stages WHERE id=$1`, [s.id]);
  return { ok: true };
}
export async function reorderStages(t: Db, C: string, ids: any) {
  const list = (Array.isArray(ids) ? ids : []).map(uid).filter(Boolean);
  let k = 0;
  for (const id of list) await t.exec(`UPDATE crm_stages SET sort=$3 WHERE id=$1 AND company_id=$2 AND kind='OPEN'`, [id, C, (k += 10)]);
  return listStages(t, C);
}

// ───────────────────────── leads ─────────────────────────
const TOUCH = (entity: string, alias: string) => `GREATEST(${alias}.updated_at,
  COALESCE((SELECT MAX(created_at) FROM record_notes rn WHERE rn.company_id=${alias}.company_id AND rn.entity='${entity}' AND rn.entity_id=${alias}.id), ${alias}.updated_at),
  COALESCE((SELECT MAX(COALESCE(done_at, created_at)) FROM tasks tk WHERE tk.company_id=${alias}.company_id AND tk.entity='${entity}' AND tk.entity_id=${alias}.id), ${alias}.updated_at))`;
const NEXT_ACT = (entity: string, alias: string) => `(SELECT MIN(due_date) FROM tasks tk WHERE tk.company_id=${alias}.company_id AND tk.entity='${entity}' AND tk.entity_id=${alias}.id AND tk.status='OPEN')`;
const LEAD_SQL = `SELECT l.*, r.name rep_name, pt.name partner_name, o.number opp_number, ${TOUCH("crm_lead", "l")} touched, ${NEXT_ACT("crm_lead", "l")} next_activity FROM crm_leads l
  LEFT JOIN sales_reps r ON r.id=l.sales_rep_id LEFT JOIN partners pt ON pt.id=l.partner_id LEFT JOIN crm_opportunities o ON o.id=l.opportunity_id`;
const leadShape = (l: any) => ({ id: l.id, number: l.number, name: l.name, companyName: l.companyName, jobTitle: l.jobTitle, phone: l.phone, email: l.email, city: l.city, source: l.source, sourceName: SOURCES[l.source] || l.source, campaign: l.campaign,
  status: l.status, statusName: LEAD_STATUS[l.status], rating: l.rating, ratingName: RATINGS[l.rating], interest: l.interest, expectedValue: n(l.expectedValue), salesRepId: l.salesRepId, repName: l.repName || null,
  partnerId: l.partnerId, partnerName: l.partnerName || null, opportunityId: l.opportunityId, oppNumber: l.oppNumber || null, convertedAt: iso(l.convertedAt), lostReason: l.lostReason, notes: l.notes, via: l.via, createdBy: l.createdBy, isDemo: l.isDemo,
  createdAt: iso(l.createdAt), touched: iso(l.touched), idleDays: l.touched ? Math.max(0, Math.round((Date.now() - new Date(l.touched).getTime()) / 864e5)) : 0, nextActivity: iso(l.nextActivity) });

export async function listLeads(t: Db, C: string, q: any = {}, scope: Scope = null) {
  const args: any[] = [C]; let w = mine(scope, "l.sales_rep_id", args);
  if (q.status && LEAD_STATUS[q.status]) { args.push(q.status); w += ` AND l.status=$${args.length}`; }
  else if (q.status === "OPEN") w += ` AND l.status IN ('NEW','CONTACTED','QUALIFIED')`;
  if (q.source && SOURCES[q.source]) { args.push(q.source); w += ` AND l.source=$${args.length}`; }
  if (uid(q.repId)) { args.push(q.repId); w += ` AND l.sales_rep_id=$${args.length}`; }
  const rows = (await t.rows(`${LEAD_SQL} WHERE l.company_id=$1${w} ORDER BY (l.status IN ('NEW','CONTACTED','QUALIFIED')) DESC, l.created_at DESC LIMIT 1000`, args)).map(leadShape);
  const count = (k: string) => rows.filter((r) => r.status === k).length;
  return { rows, counts: { NEW: count("NEW"), CONTACTED: count("CONTACTED"), QUALIFIED: count("QUALIFIED"), UNQUALIFIED: count("UNQUALIFIED"), CONVERTED: count("CONVERTED") } };
}
/** Someone already known by this phone or e-mail: another lead, or a customer. */
async function duplicatesOf(t: Db, C: string, l: { id?: string; phone?: string | null; email?: string | null }) {
  const ph = String(l.phone || "").replace(/\D/g, "").slice(-9), em = String(l.email || "").trim().toLowerCase();
  if (ph.length < 7 && !em) return [];
  const leads = await t.rows(`SELECT id, number, name, status FROM crm_leads WHERE company_id=$1 AND id IS DISTINCT FROM $2 AND (($3 <> '' AND right(regexp_replace(COALESCE(phone,''),'\\D','','g'),9)=$3) OR ($4 <> '' AND lower(email)=$4)) LIMIT 5`, [C, l.id || null, ph.length >= 7 ? ph : "", em]);
  const partners = await t.rows(`SELECT id, name FROM partners WHERE company_id=$1 AND is_customer AND (($2 <> '' AND right(regexp_replace(COALESCE(phone,''),'\\D','','g'),9)=$2) OR ($3 <> '' AND lower(email)=$3)) LIMIT 5`, [C, ph.length >= 7 ? ph : "", em]);
  return [...leads.map((x: any) => ({ kind: "lead", id: x.id, label: `${x.number} — ${x.name}`, status: LEAD_STATUS[x.status] })), ...partners.map((x: any) => ({ kind: "partner", id: x.id, label: x.name, status: "عميل" }))];
}
async function repOf(t: Db, C: string, v: any) { if (!v) return null; return (await t.one(`SELECT id FROM sales_reps WHERE id=$1 AND company_id=$2`, [uid(v), C], "المندوب غير موجود")).id as string; }
export async function getLead(t: Db, C: string, id: string, scope: Scope = null) {
  const args: any[] = [uid(id), C];
  const l = await t.one(`${LEAD_SQL} WHERE l.id=$1 AND l.company_id=$2${mine(scope, "l.sales_rep_id", args)}`, args, "العميل المحتمل غير موجود");
  return { ...leadShape(l), duplicates: await duplicatesOf(t, C, l) };
}
function leadFields(b: any) {
  const name = text(b.name, 120); if (!name) throw bad("اسم العميل المحتمل مطلوب");
  const phone = text(b.phone, 30), email = text(b.email, 120);
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw bad("البريد الإلكتروني غير صحيح");
  if (phone && String(phone).replace(/\D/g, "").length < 7) throw bad("رقم الجوال غير صحيح");
  const ev = r2(num(b.expectedValue)); if (ev < 0) throw bad("القيمة المتوقعة لا تكون سالبة");
  return { name, companyName: text(b.companyName, 160), jobTitle: text(b.jobTitle, 80), phone, email, city: text(b.city, 80), source: SOURCES[b.source] ? b.source : "OTHER", campaign: text(b.campaign, 80), rating: RATINGS[b.rating] ? b.rating : "WARM", interest: text(b.interest, 500), expectedValue: ev, notes: text(b.notes, 2000) };
}
export async function saveLead(t: Db, C: string, user: string, b: any, id?: string, o: { scope?: Scope; isDemo?: boolean; via?: string } = {}) {
  const f = leadFields(b);
  const scope = o.scope || null;
  // a representative limited to his own takes what he enters
  const rep = scope ? scope.repId : b.salesRepId === undefined ? undefined : await repOf(t, C, b.salesRepId);
  if (id) {
    const cur = await getLead(t, C, id, scope);
    if (cur.status === "CONVERTED") throw conflict("تحوّل إلى فرصة — عدّل الفرصة أو ملف العميل");
    const row: any = { ...f, updatedAt: new Date() };
    if (rep !== undefined) row.salesRepId = rep;
    if (b.status && ["NEW", "CONTACTED", "QUALIFIED"].includes(b.status)) row.status = b.status;
    await t.update("crm_leads", { id: cur.id, companyId: C }, row);
    return getLead(t, C, cur.id, scope);
  }
  const number = await nextNumber(t, C, "LD", today(), 4);
  const row = await t.insert("crm_leads", { companyId: C, number, ...f, salesRepId: rep ?? null, status: "NEW", via: o.via || "MANUAL", createdBy: user, isDemo: !!o.isDemo });
  return getLead(t, C, row.id);
}
export async function setLeadStatus(t: Db, C: string, id: string, b: any, scope: Scope = null) {
  const cur = await getLead(t, C, id, scope);
  if (cur.status === "CONVERTED") throw conflict("تحوّل إلى فرصة");
  if (!["NEW", "CONTACTED", "QUALIFIED", "UNQUALIFIED"].includes(b.status)) throw bad("الحالة غير معروفة");
  if (b.status === "UNQUALIFIED" && !LOST_REASONS[b.reason]) throw bad("حدد سبب الاستبعاد");
  await t.update("crm_leads", { id: cur.id, companyId: C }, { status: b.status, lostReason: b.status === "UNQUALIFIED" ? b.reason : null, updatedAt: new Date() });
  return getLead(t, C, cur.id, scope);
}
export async function deleteLead(t: Db, C: string, id: string, scope: Scope = null) {
  const cur = await getLead(t, C, id, scope);
  if (cur.status === "CONVERTED") throw conflict("تحوّل إلى فرصة — لا يُحذف");
  await t.exec(`DELETE FROM tasks WHERE company_id=$1 AND entity='crm_lead' AND entity_id=$2`, [C, cur.id]);
  await t.exec(`DELETE FROM record_notes WHERE company_id=$1 AND entity='crm_lead' AND entity_id=$2`, [C, cur.id]);
  await t.exec(`DELETE FROM crm_leads WHERE id=$1`, [cur.id]);
  return { ok: true };
}
/** A lead becomes a customer (one that exists, chosen here — or none yet) and, unless told otherwise, an opportunity. */
export async function convertLead(t: Db, C: string, user: string, id: string, b: any, scope: Scope = null) {
  const cur = await getLead(t, C, id, scope);
  if (cur.status === "CONVERTED") throw conflict("تحوّل مسبقاً");
  const partner = b.partnerId ? await t.one(`SELECT id, name, sales_rep_id FROM partners WHERE id=$1 AND company_id=$2 AND is_customer`, [uid(b.partnerId), C], "العميل غير موجود") : null;
  const wantOpp = b.opportunity !== false;
  if (!partner && !wantOpp) throw bad("اختر العميل الذي صار إليه، أو أنشئ له فرصة");
  let opp: any = null;
  if (wantOpp) {
    const ob = b.opportunity && typeof b.opportunity === "object" ? b.opportunity : {};
    opp = await saveOpp(t, C, user, { title: ob.title || cur.interest || `فرصة ${cur.companyName || cur.name}`, partnerId: partner?.id || null, leadId: cur.id, contactName: cur.name, contactPhone: cur.phone, contactEmail: cur.email,
      amount: ob.amount !== undefined && ob.amount !== "" ? ob.amount : cur.expectedValue, expectedClose: ob.expectedClose, stageId: ob.stageId, source: cur.source, salesRepId: cur.salesRepId || partner?.salesRepId || null, notes: cur.notes }, undefined, { isDemo: cur.isDemo, system: true });
  }
  // the customer follows the representative who brought him, when he has none
  if (partner && cur.salesRepId && !partner.salesRepId) await t.exec(`UPDATE partners SET sales_rep_id=$2, salesperson=(SELECT name FROM sales_reps WHERE id=$2) WHERE id=$1`, [partner.id, cur.salesRepId]);
  await t.update("crm_leads", { id: cur.id, companyId: C }, { status: "CONVERTED", partnerId: partner?.id || null, opportunityId: opp?.id || null, convertedAt: new Date(), updatedAt: new Date() });
  return { lead: await getLead(t, C, cur.id), opportunity: opp };
}
/** The public form: a lead from outside, with nothing but what the form holds. */
export async function publicLeadInfo(t: Db, token: string) {
  if (!/^[0-9a-f]{32}$/.test(String(token))) return null;
  const c = await t.maybe(`SELECT id, name_ar, name_en, accounting->'crm' s FROM companies WHERE accounting->'crm'->>'formToken' = $1`, [token]);
  if (!c || !c.s?.formEnabled) return null;
  return { companyId: c.id as string, company: c.nameAr as string, title: (c.s.formTitle as string) || null };
}
export async function publicLead(t: Db, token: string, b: any) {
  const info = await publicLeadInfo(t, token);
  if (!info) throw bad("النموذج غير متاح");
  if (b.website) return { ok: true }; // a field people never see: whoever fills it is not a person
  // a flood through the public address stops at a day's worth: beyond it the form answers «try later» and nothing is stored
  if (n((await t.one(`SELECT COUNT(*) c FROM crm_leads WHERE company_id=$1 AND via='FORM' AND created_at > now() - interval '24 hours'`, [info.companyId])).c) >= 300) throw new AppError(429, "محاولات كثيرة — حاول بعد قليل", "RATE_LIMIT");
  if (!text(b.phone, 30) && !text(b.email, 120)) throw bad("اكتب رقم الجوال أو البريد للتواصل معك");
  const lead = await saveLead(t, info.companyId, "نموذج الموقع", { name: b.name, companyName: b.companyName, phone: b.phone, email: b.email, city: b.city, interest: b.message || b.interest, source: "WEBSITE" }, undefined, { via: "FORM" });
  return { ok: true, number: lead.number };
}

// ───────────────────────── opportunities ─────────────────────────
const OPP_SQL = `SELECT o.*, s.name stage_name, s.probability stage_probability, s.sort stage_sort, s.kind stage_kind, r.name rep_name, pt.name partner_name, pt.phone partner_phone, q.number quotation_number, q.status quotation_status, q.kind quotation_kind, iv.number invoice_number,
  ${TOUCH("crm_opp", "o")} touched, ${NEXT_ACT("crm_opp", "o")} next_activity FROM crm_opportunities o JOIN crm_stages s ON s.id=o.stage_id
  LEFT JOIN sales_reps r ON r.id=o.sales_rep_id LEFT JOIN partners pt ON pt.id=o.partner_id LEFT JOIN invoices q ON q.id=o.quotation_id LEFT JOIN invoices iv ON iv.id=o.invoice_id`;
const oppShape = (o: any) => {
  const prob = o.status === "WON" ? 100 : o.status === "LOST" ? 0 : o.probability === null || o.probability === undefined ? n(o.stageProbability) : n(o.probability);
  const td = today(), close = iso(o.expectedClose);
  return { id: o.id, number: o.number, title: o.title, partnerId: o.partnerId, partnerName: o.partnerName || null, customer: o.partnerName || o.contactName || "—", leadId: o.leadId, contactName: o.contactName, contactPhone: o.contactPhone || o.partnerPhone || null, contactEmail: o.contactEmail,
    stageId: o.stageId, stageName: o.stageName, stageKind: o.stageKind, status: o.status, salesRepId: o.salesRepId, repName: o.repName || null, amount: n(o.amount), probability: prob, ownProbability: o.probability === null || o.probability === undefined ? null : n(o.probability), weighted: r2((n(o.amount) * prob) / 100),
    expectedClose: close, overdue: o.status === "OPEN" && !!close && close < td, source: o.source, sourceName: o.source ? SOURCES[o.source] || o.source : null, nextStep: o.nextStep,
    quotationId: o.quotationId, quotationNumber: o.quotationNumber || null, quotationStatus: o.quotationStatus || null, quotationKind: o.quotationKind || null, invoiceId: o.invoiceId, invoiceNumber: o.invoiceNumber || null,
    wonAmount: o.wonAmount === null || o.wonAmount === undefined ? null : n(o.wonAmount), closedAt: iso(o.closedAt), lostReason: o.lostReason, lostReasonName: o.lostReason ? LOST_REASONS[o.lostReason] || o.lostReason : null, lostNote: o.lostNote, competitor: o.competitor,
    stageSince: iso(o.stageSince), daysInStage: Math.max(0, Math.round((Date.now() - new Date(o.stageSince).getTime()) / 864e5)), ageDays: Math.max(0, Math.round(((o.closedAt ? new Date(o.closedAt).getTime() : Date.now()) - new Date(o.createdAt).getTime()) / 864e5)),
    history: o.history || [], notes: o.notes, createdBy: o.createdBy, isDemo: o.isDemo, createdAt: iso(o.createdAt), touched: iso(o.touched), idleDays: o.touched ? Math.max(0, Math.round((Date.now() - new Date(o.touched).getTime()) / 864e5)) : 0, nextActivity: iso(o.nextActivity) };
};
export async function listOpps(t: Db, C: string, q: any = {}, scope: Scope = null) {
  const args: any[] = [C]; let w = mine(scope, "o.sales_rep_id", args);
  if (["OPEN", "WON", "LOST"].includes(q.status)) { args.push(q.status); w += ` AND o.status=$${args.length}`; }
  if (uid(q.repId)) { args.push(q.repId); w += ` AND o.sales_rep_id=$${args.length}`; }
  if (uid(q.partnerId)) { args.push(q.partnerId); w += ` AND o.partner_id=$${args.length}`; }
  if (uid(q.stageId)) { args.push(q.stageId); w += ` AND o.stage_id=$${args.length}`; }
  if (isDate(q.from)) { args.push(q.from); w += ` AND COALESCE(o.closed_at, o.created_at::date) >= $${args.length}`; }
  if (isDate(q.to)) { args.push(q.to); w += ` AND COALESCE(o.closed_at, o.created_at::date) <= $${args.length}`; }
  return (await t.rows(`${OPP_SQL} WHERE o.company_id=$1${w} ORDER BY (o.status='OPEN') DESC, s.sort, o.expected_close NULLS LAST, o.created_at DESC LIMIT 1000`, args)).map(oppShape);
}
/** The pipeline as a board: each open stage with its opportunities, their sum and their weighted sum. */
export async function board(t: Db, C: string, q: any = {}, scope: Scope = null) {
  const stages = (await listStages(t, C)).filter((s) => s.kind === "OPEN" && s.isActive);
  const opps = await listOpps(t, C, { status: "OPEN", repId: q.repId }, scope);
  const cols = stages.map((s) => { const items = opps.filter((o) => o.stageId === s.id); return { ...s, items, count: items.length, amount: r2(items.reduce((a, o) => a + o.amount, 0)), weighted: r2(items.reduce((a, o) => a + o.weighted, 0)) }; });
  // opportunities left in a stage that was stopped still show, in a column of their own
  const known = new Set(stages.map((s) => s.id)), stray = opps.filter((o) => !known.has(o.stageId));
  if (stray.length) cols.push({ id: "stray", name: "مراحل موقوفة", sort: 9999, probability: 0, kind: "OPEN", onQuote: false, isActive: false, open: stray.length, items: stray, count: stray.length, amount: r2(stray.reduce((a, o) => a + o.amount, 0)), weighted: r2(stray.reduce((a, o) => a + o.weighted, 0)) });
  const all = await listStages(t, C);
  return { stages: cols, won: all.find((s) => s.kind === "WON"), lost: all.find((s) => s.kind === "LOST"), totals: { count: opps.length, amount: r2(opps.reduce((a, o) => a + o.amount, 0)), weighted: r2(opps.reduce((a, o) => a + o.weighted, 0)) }, lostReasons: LOST_REASONS };
}
export async function getOpp(t: Db, C: string, id: string, scope: Scope = null) {
  const args: any[] = [uid(id), C];
  const o = await t.one(`${OPP_SQL} WHERE o.id=$1 AND o.company_id=$2${mine(scope, "o.sales_rep_id", args)}`, args, "الفرصة غير موجودة");
  const docs = await t.rows(`SELECT id, number, kind, status, date, taxable*COALESCE(exchange_rate,1) net, total*COALESCE(exchange_rate,1) total FROM invoices WHERE company_id=$1 AND crm_opp_id=$2 ORDER BY created_at`, [C, o.id]);
  const partner = o.partnerId ? await t.maybe(`SELECT p.id, p.name, p.phone, p.email, p.city, p.is_active,
      (SELECT COALESCE(SUM(i.taxable*COALESCE(i.exchange_rate,1)*CASE WHEN i.kind='CREDIT_NOTE' THEN -1 ELSE 1 END),0) FROM invoices i WHERE i.partner_id=p.id AND i.direction='SALE' AND i.status='POSTED' AND i.kind IN ('INVOICE','CREDIT_NOTE','DEBIT_NOTE')) sales,
      (SELECT COALESCE(SUM(i.total-i.amount_paid),0) FROM invoices i WHERE i.partner_id=p.id AND i.direction='SALE' AND i.status='POSTED' AND i.kind='INVOICE') due,
      (SELECT MAX(i.date) FROM invoices i WHERE i.partner_id=p.id AND i.direction='SALE' AND i.status='POSTED' AND i.kind='INVOICE') last_invoice
     FROM partners p WHERE p.id=$1`, [o.partnerId]) : null;
  return { ...oppShape(o), documents: docs.map((d: any) => ({ id: d.id, number: d.number, kind: d.kind, status: d.status, date: iso(d.date), net: r2(n(d.net)), total: r2(n(d.total)) })),
    partner: partner ? { id: partner.id, name: partner.name, phone: partner.phone, email: partner.email, city: partner.city, isActive: partner.isActive, sales: r2(n(partner.sales)), due: r2(n(partner.due)), lastInvoice: iso(partner.lastInvoice) } : null };
}
async function stageOf(t: Db, C: string, id: any, fallback = true) {
  const stages = await listStages(t, C);
  if (id) { const s = stages.find((x) => x.id === id); if (!s) throw bad("المرحلة غير موجودة"); return s; }
  if (!fallback) throw bad("اختر المرحلة");
  return stages.find((s) => s.kind === "OPEN" && s.isActive)!;
}
export async function saveOpp(t: Db, C: string, user: string, b: any, id?: string, o: { scope?: Scope; isDemo?: boolean; system?: boolean } = {}) {
  const title = text(b.title, 160); if (!title) throw bad("عنوان الفرصة مطلوب");
  const amount = r2(num(b.amount)); if (amount < 0) throw bad("القيمة المتوقعة لا تكون سالبة");
  const scope = o.scope || null;
  const partnerId = b.partnerId ? (await t.one(`SELECT id FROM partners WHERE id=$1 AND company_id=$2 AND is_customer`, [uid(b.partnerId), C], "العميل غير موجود")).id : null;
  const contactName = text(b.contactName, 120);
  if (!partnerId && !contactName) throw bad("اختر العميل، أو اكتب اسم جهة الاتصال إن لم يُسجَّل عميلاً بعد");
  const prob = b.probability === undefined || b.probability === null || b.probability === "" ? null : r2(num(b.probability));
  if (prob !== null && !(prob >= 0 && prob <= 100)) throw bad("احتمال الفوز بين 0 و100");
  const close = b.expectedClose ? (isDate(b.expectedClose) ? b.expectedClose : (() => { throw bad("تاريخ الإقفال المتوقع غير صحيح"); })()) : null;
  const row: any = { title, partnerId, contactName, contactPhone: text(b.contactPhone, 30), contactEmail: text(b.contactEmail, 120), amount, probability: prob, expectedClose: close, source: SOURCES[b.source] ? b.source : null, nextStep: text(b.nextStep, 300), notes: text(b.notes, 2000), updatedAt: new Date() };
  const rep = scope && !o.system ? scope.repId : b.salesRepId === undefined ? undefined : await repOf(t, C, b.salesRepId);
  if (id) {
    const cur = await getOpp(t, C, id, scope);
    if (cur.status !== "OPEN") throw conflict("الفرصة مقفلة — أعد فتحها لتعديلها");
    if (rep !== undefined) row.salesRepId = rep;
    await t.update("crm_opportunities", { id: cur.id, companyId: C }, row);
    if (b.stageId && b.stageId !== cur.stageId) await moveOpp(t, C, user, cur.id, { stageId: b.stageId }, scope);
    return getOpp(t, C, cur.id, scope);
  }
  const stage = await stageOf(t, C, uid(b.stageId));
  if (stage.kind !== "OPEN") throw bad("الفرصة الجديدة تبدأ في مرحلة مفتوحة");
  // with no representative named: the customer's
  const repId = rep !== undefined ? rep : partnerId ? (await t.maybe(`SELECT sales_rep_id FROM partners WHERE id=$1`, [partnerId]))?.salesRepId || null : null;
  const number = await nextNumber(t, C, "OP", today(), 4);
  const ins = await t.insert("crm_opportunities", { companyId: C, number, ...row, leadId: uid(b.leadId), stageId: stage.id, salesRepId: repId, status: "OPEN", history: JSON.stringify([{ at: new Date().toISOString(), by: user, from: null, to: stage.name }]), createdBy: user, isDemo: !!o.isDemo });
  return getOpp(t, C, ins.id);
}
/** To another stage. «Won» and «lost» close it: lost needs its reason, won takes the amount it closed at. */
export async function moveOpp(t: Db, C: string, user: string, id: string, b: any, scope: Scope = null) {
  const cur = await getOpp(t, C, id, scope);
  const to = await stageOf(t, C, uid(b.stageId), false);
  if (cur.status !== "OPEN") throw conflict("الفرصة مقفلة — أعد فتحها أولاً");
  if (to.id === cur.stageId) return cur;
  if (to.kind === "OPEN" && !to.isActive) throw bad("المرحلة موقوفة");
  const set: any = { stageId: to.id, stageSince: new Date(), updatedAt: new Date(), history: JSON.stringify([...(cur.history || []), { at: new Date().toISOString(), by: user, from: cur.stageName, to: to.name }].slice(-60)) };
  if (to.kind === "LOST") {
    if (!LOST_REASONS[b.reason]) throw bad("حدد سبب الخسارة");
    Object.assign(set, { status: "LOST", closedAt: isDate(b.date) ? b.date : today(), lostReason: b.reason, lostNote: text(b.note, 500), competitor: text(b.competitor, 120) });
  } else if (to.kind === "WON") {
    const won = b.amount === undefined || b.amount === null || b.amount === "" ? cur.amount : r2(num(b.amount));
    if (!(won >= 0)) throw bad("قيمة الصفقة غير صحيحة");
    Object.assign(set, { status: "WON", closedAt: isDate(b.date) ? b.date : today(), wonAmount: won, ...(uid(b.invoiceId) ? { invoiceId: b.invoiceId } : {}) });
  }
  await t.update("crm_opportunities", { id: cur.id, companyId: C }, set);
  return getOpp(t, C, cur.id, scope);
}
export async function reopenOpp(t: Db, C: string, user: string, id: string, scope: Scope = null) {
  const cur = await getOpp(t, C, id, scope);
  if (cur.status === "OPEN") throw conflict("الفرصة مفتوحة");
  if (cur.invoiceId && cur.status === "WON") throw conflict(`كُسبت بالفاتورة ${cur.invoiceNumber || ""} — لا تُعاد فتحها`);
  const stages = await listStages(t, C);
  // back to the last open stage it was in, else the first
  const before = [...(cur.history || [])].reverse().map((h: any) => stages.find((s) => s.name === h.from && s.kind === "OPEN" && s.isActive)).find(Boolean) || stages.find((s) => s.kind === "OPEN" && s.isActive)!;
  await t.update("crm_opportunities", { id: cur.id, companyId: C }, { status: "OPEN", stageId: before.id, stageSince: new Date(), closedAt: null, wonAmount: null, lostReason: null, lostNote: null, competitor: null, updatedAt: new Date(),
    history: JSON.stringify([...(cur.history || []), { at: new Date().toISOString(), by: user, from: cur.stageName, to: before.name, reopened: true }].slice(-60)) });
  return getOpp(t, C, cur.id, scope);
}
export async function deleteOpp(t: Db, C: string, id: string, scope: Scope = null) {
  const cur = await getOpp(t, C, id, scope);
  if (cur.documents.length) throw conflict("على الفرصة عروض أسعار أو فواتير — اجعلها «خاسرة» بدل حذفها");
  await t.exec(`UPDATE crm_leads SET opportunity_id=NULL WHERE opportunity_id=$1`, [cur.id]);
  await t.exec(`DELETE FROM tasks WHERE company_id=$1 AND entity='crm_opp' AND entity_id=$2`, [C, cur.id]);
  await t.exec(`DELETE FROM record_notes WHERE company_id=$1 AND entity='crm_opp' AND entity_id=$2`, [C, cur.id]);
  await t.exec(`DELETE FROM crm_opportunities WHERE id=$1`, [cur.id]);
  return { ok: true };
}

// ───────────────────────── the documents an opportunity leads to ─────────────────────────
/** A sales document is being saved for an opportunity: is that allowed? Returns the id to keep on the document. */
export async function oppForDocument(t: Db, C: string, oppId: any, partnerId: string) {
  const o = await t.one(`SELECT id, status, partner_id FROM crm_opportunities WHERE id=$1 AND company_id=$2`, [uid(oppId), C], "الفرصة غير موجودة");
  if (o.status === "LOST") throw conflict("الفرصة خاسرة — أعد فتحها أولاً");
  if (o.partnerId && o.partnerId !== partnerId) throw bad("عميل المستند غير عميل الفرصة");
  // the first document for an opportunity that had only a contact: the document's customer becomes its customer
  if (!o.partnerId) await t.exec(`UPDATE crm_opportunities SET partner_id=$2, updated_at=now() WHERE id=$1`, [o.id, partnerId]);
  return o.id as string;
}
/** A quotation was saved for the opportunity: it keeps it, takes its amount, and moves up to the «quotation» stage. */
export async function crmOnQuotation(t: Db, C: string, oppId: string, doc: { id: string; taxable: any; exchangeRate?: any }, user: string) {
  const o = await t.maybe(`SELECT o.*, s.sort stage_sort, s.name stage_name FROM crm_opportunities o JOIN crm_stages s ON s.id=o.stage_id WHERE o.id=$1 AND o.company_id=$2`, [oppId, C]);
  if (!o || o.status !== "OPEN") return;
  const set: any = { quotationId: doc.id, amount: r2(n(doc.taxable) * (n(doc.exchangeRate) || 1)), updatedAt: new Date() };
  const q = await t.maybe(`SELECT id, name, sort FROM crm_stages WHERE company_id=$1 AND on_quote AND is_active AND kind='OPEN'`, [C]);
  if (q && q.id !== o.stageId && n(q.sort) > n(o.stageSort)) Object.assign(set, { stageId: q.id, stageSince: new Date(), history: JSON.stringify([...(o.history || []), { at: new Date().toISOString(), by: user, from: o.stageName, to: q.name, auto: "quotation" }].slice(-60)) });
  await t.update("crm_opportunities", { id: o.id, companyId: C }, set);
}
/** The invoice of an opportunity was posted: the opportunity is won at the invoice's amount before VAT. */
export async function crmOnInvoice(t: Db, C: string, inv: any, user: string) {
  const o = await t.maybe(`SELECT o.*, s.name stage_name FROM crm_opportunities o JOIN crm_stages s ON s.id=o.stage_id WHERE o.id=$1 AND o.company_id=$2`, [inv.crmOppId, C]);
  if (!o || o.status !== "OPEN") return;
  const won = await t.maybe(`SELECT id, name FROM crm_stages WHERE company_id=$1 AND kind='WON'`, [C]);
  if (!won) return;
  await t.update("crm_opportunities", { id: o.id, companyId: C }, { status: "WON", stageId: won.id, stageSince: new Date(), closedAt: iso(inv.date) || today(), wonAmount: r2(n(inv.taxable) * (n(inv.exchangeRate) || 1)), invoiceId: inv.id, updatedAt: new Date(),
    history: JSON.stringify([...(o.history || []), { at: new Date().toISOString(), by: user, from: o.stageName, to: won.name, auto: "invoice" }].slice(-60)) });
}

// ───────────────────────── reading it as a whole ─────────────────────────
function period(q: any) {
  const td = today(); let to = isDate(q?.to) ? String(q.to) : td, from = isDate(q?.from) ? String(q.from) : `${to.slice(0, 4)}-01-01`;
  if (from > to) [from, to] = [to, from];
  return { from, to };
}
export async function crmDashboard(t: Db, C: string, q: any = {}, scope: Scope = null) {
  const { from, to } = period(q), set = await crmSettings(t, C), td = today();
  const repFilter = uid(q.repId) ? { repId: q.repId } : {};
  const [opps, leadsAll, stages, acts] = await Promise.all([
    listOpps(t, C, repFilter, scope), listLeads(t, C, repFilter, scope), listStages(t, C),
    t.rows(`SELECT tk.id, tk.title, tk.kind, tk.due_date, tk.entity, tk.entity_id, tk.assigned_name, tk.record_label FROM tasks tk WHERE tk.company_id=$1 AND tk.entity IN ('crm_lead','crm_opp') AND tk.status='OPEN' AND tk.due_date IS NOT NULL AND tk.due_date <= $2 ORDER BY tk.due_date LIMIT 60`, [C, addDays(td, 7)]),
  ]);
  const leads = leadsAll.rows;
  const inP = (d: string | null) => !!d && d >= from && d <= to;
  const open = opps.filter((o) => o.status === "OPEN"), won = opps.filter((o) => o.status === "WON" && inP(o.closedAt)), lost = opps.filter((o) => o.status === "LOST" && inP(o.closedAt));
  const sum = (l: any[], k: string) => r2(l.reduce((a, x) => a + n(x[k]), 0));
  const wonValue = r2(won.reduce((a, o) => a + n(o.wonAmount ?? o.amount), 0));
  const pipeline = stages.filter((s) => s.kind === "OPEN").map((s) => { const items = open.filter((o) => o.stageId === s.id); return { id: s.id, name: s.name, probability: s.probability, count: items.length, amount: sum(items, "amount"), weighted: sum(items, "weighted") }; }).filter((s) => s.count || stages.find((x) => x.id === s.id)?.isActive);
  const newLeads = leads.filter((l) => inP(l.createdAt)), conv = leads.filter((l) => l.status === "CONVERTED" && inP(l.convertedAt));
  const bySource = Object.keys(SOURCES).map((k) => { const ls = leads.filter((l) => l.source === k && inP(l.createdAt)); const ws = won.filter((o) => o.source === k);
    return { source: k, name: SOURCES[k], leads: ls.length, converted: ls.filter((l) => l.status === "CONVERTED").length, conversionPct: ls.length ? r2((ls.filter((l) => l.status === "CONVERTED").length / ls.length) * 100) : null, won: ws.length, wonValue: r2(ws.reduce((a, o) => a + n(o.wonAmount ?? o.amount), 0)) }; }).filter((x) => x.leads || x.won);
  const reps = new Map<string, any>();
  const R = (o: any) => { const k = o.salesRepId || "none"; if (!reps.has(k)) reps.set(k, { repId: o.salesRepId || null, name: o.repName || "بلا مندوب", open: 0, openAmount: 0, weighted: 0, won: 0, wonValue: 0, lost: 0, leads: 0 }); return reps.get(k); };
  for (const o of open) { const r = R(o); r.open++; r.openAmount = r2(r.openAmount + o.amount); r.weighted = r2(r.weighted + o.weighted); }
  for (const o of won) { const r = R(o); r.won++; r.wonValue = r2(r.wonValue + n(o.wonAmount ?? o.amount)); }
  for (const o of lost) R(o).lost++;
  for (const l of leads.filter((x) => ["NEW", "CONTACTED", "QUALIFIED"].includes(x.status))) R({ salesRepId: l.salesRepId, repName: l.repName }).leads++;
  const byRep = [...reps.values()].map((r) => ({ ...r, winRate: r.won + r.lost ? r2((r.won / (r.won + r.lost)) * 100) : null })).sort((a, b) => b.wonValue + b.weighted - (a.wonValue + a.weighted));
  const lostReasons = Object.keys(LOST_REASONS).map((k) => { const l = lost.filter((o) => o.lostReason === k); return { reason: k, name: LOST_REASONS[k], count: l.length, amount: sum(l, "amount") }; }).filter((x) => x.count).sort((a, b) => b.count - a.count);
  // what the open pipeline should bring, by the month it is expected to close in
  const fc = new Map<string, { month: string; count: number; amount: number; weighted: number }>();
  for (const o of open) { const m = o.expectedClose ? (o.expectedClose < td ? td.slice(0, 7) : o.expectedClose.slice(0, 7)) : "—"; const g = fc.get(m) || { month: m, count: 0, amount: 0, weighted: 0 }; g.count++; g.amount = r2(g.amount + o.amount); g.weighted = r2(g.weighted + o.weighted); fc.set(m, g); }
  const forecast = [...fc.values()].sort((a, b) => (a.month === "—" ? 1 : b.month === "—" ? -1 : a.month.localeCompare(b.month))).slice(0, 8);
  const cycle = won.length ? r2(won.reduce((a, o) => a + o.ageDays, 0) / won.length) : null;
  const attention = {
    overdue: open.filter((o) => o.overdue).map((o) => ({ id: o.id, number: o.number, title: o.title, customer: o.customer, amount: o.amount, expectedClose: o.expectedClose, repName: o.repName })).slice(0, 15),
    idle: open.filter((o) => o.idleDays >= set.idleDays).map((o) => ({ id: o.id, number: o.number, title: o.title, customer: o.customer, amount: o.amount, idleDays: o.idleDays, repName: o.repName })).sort((a, b) => b.idleDays - a.idleDays).slice(0, 15),
    noNext: open.filter((o) => !o.nextActivity).length,
    staleLeads: leads.filter((l) => ["NEW", "CONTACTED"].includes(l.status) && l.idleDays >= set.staleDays).map((l) => ({ id: l.id, number: l.number, name: l.name, companyName: l.companyName, idleDays: l.idleDays, repName: l.repName })).sort((a, b) => b.idleDays - a.idleDays).slice(0, 15),
    activities: acts.map((a: any) => ({ id: a.id, title: a.title, kind: a.kind, dueDate: iso(a.dueDate), late: iso(a.dueDate)! < td, entity: a.entity, entityId: a.entityId, assignedName: a.assignedName, recordLabel: a.recordLabel })),
  };
  return { from, to, sources: SOURCES, lostReasonNames: LOST_REASONS,
    kpis: { open: open.length, openAmount: sum(open, "amount"), weighted: sum(open, "weighted"), won: won.length, wonValue, lost: lost.length, lostValue: sum(lost, "amount"), winRate: won.length + lost.length ? r2((won.length / (won.length + lost.length)) * 100) : null,
      avgDeal: won.length ? r2(wonValue / won.length) : null, cycleDays: cycle, newLeads: newLeads.length, converted: conv.length, leadConversion: newLeads.length ? r2((newLeads.filter((l) => l.status === "CONVERTED").length / newLeads.length) * 100) : null,
      openLeads: leads.filter((l) => ["NEW", "CONTACTED", "QUALIFIED"].includes(l.status)).length },
    pipeline, bySource, byRep, lostReasons, forecast, attention };
}
/** What a customer's file shows of the relationship: opportunities, the lead he came from, and the next thing due. */
export async function partnerCrm(t: Db, C: string, partnerId: string, scope: Scope = null) {
  await t.one(`SELECT id FROM partners WHERE id=$1 AND company_id=$2`, [uid(partnerId), C], "العميل غير موجود");
  const opps = await listOpps(t, C, { partnerId }, scope);
  const lead = await t.maybe(`SELECT id, number, source, created_at FROM crm_leads WHERE company_id=$1 AND partner_id=$2 ORDER BY created_at LIMIT 1`, [C, partnerId]);
  const next = await t.maybe(`SELECT title, due_date, kind FROM tasks WHERE company_id=$1 AND status='OPEN' AND due_date IS NOT NULL AND ((entity='partner' AND entity_id=$2) OR (entity='crm_opp' AND entity_id = ANY($3::uuid[]))) ORDER BY due_date LIMIT 1`, [C, partnerId, `{${opps.map((o) => o.id).join(",")}}`]);
  const open = opps.filter((o) => o.status === "OPEN"), won = opps.filter((o) => o.status === "WON");
  return { open: open.map((o) => ({ id: o.id, number: o.number, title: o.title, stageName: o.stageName, amount: o.amount, probability: o.probability, expectedClose: o.expectedClose, overdue: o.overdue })),
    // the file's card lists them all, newest first: what is open, then what closed and how
    opportunities: [...opps].sort((a, b) => Number(b.status === "OPEN") - Number(a.status === "OPEN") || String(b.createdAt).localeCompare(String(a.createdAt))).slice(0, 25).map((o) => ({ id: o.id, number: o.number, title: o.title, status: o.status, stageName: o.stageName, amount: o.amount, wonAmount: o.wonAmount, expectedClose: o.expectedClose, closedAt: o.closedAt, nextActivity: o.nextActivity, lostReasonName: o.lostReasonName, invoiceNumber: o.invoiceNumber })),
    totals: { open: open.length, openAmount: r2(open.reduce((a, o) => a + o.amount, 0)), won: won.length, wonValue: r2(won.reduce((a, o) => a + n(o.wonAmount ?? o.amount), 0)), lost: opps.filter((o) => o.status === "LOST").length },
    lead: lead ? { id: lead.id, number: lead.number, sourceName: SOURCES[lead.source] || lead.source, createdAt: iso(lead.createdAt) } : null,
    nextActivity: next ? { title: next.title, dueDate: iso(next.dueDate), kind: next.kind } : null };
}
/** For «needs your attention»: what is slipping. */
export async function crmAlerts(t: Db, C: string) {
  const any = await t.maybe(`SELECT 1 FROM crm_opportunities WHERE company_id=$1 LIMIT 1`, [C]);
  const anyLead = any || (await t.maybe(`SELECT 1 FROM crm_leads WHERE company_id=$1 LIMIT 1`, [C]));
  if (!anyLead) return [];
  const set = await crmSettings(t, C), td = today(), out: { level: string; text: string; to: string; count: number }[] = [];
  const od = await t.one(`SELECT COUNT(*)::int c, COALESCE(SUM(amount),0) v FROM crm_opportunities WHERE company_id=$1 AND status='OPEN' AND expected_close < $2`, [C, td]);
  if (od.c) out.push({ level: "warn", text: `${od.c} فرصة بيع تجاوزت تاريخ إقفالها المتوقع (${r2(n(od.v))})`, to: "/crm/pipeline", count: od.c });
  const stale = await t.one(`SELECT COUNT(*)::int c FROM crm_leads l WHERE l.company_id=$1 AND l.status IN ('NEW','CONTACTED') AND ${TOUCH("crm_lead", "l")} < now() - ($2 || ' days')::interval`, [C, String(set.staleDays)]);
  if (stale.c) out.push({ level: "info", text: `${stale.c} عميل محتمل لم يُتابَع منذ ${set.staleDays} أيام أو أكثر`, to: "/crm/leads", count: stale.c });
  const due = await t.one(`SELECT COUNT(*)::int c FROM tasks WHERE company_id=$1 AND entity IN ('crm_lead','crm_opp') AND status='OPEN' AND due_date < $2`, [C, td]);
  if (due.c) out.push({ level: "warn", text: `${due.c} نشاط متابعة عملاء فات موعده`, to: "/crm", count: due.c });
  return out;
}
/** Dates for the business calendar: when open opportunities should close. */
export async function crmCalendar(t: Db, C: string, from: string, to: string, scope: Scope = null) {
  const args: any[] = [C, from, to], w = mine(scope, "o.sales_rep_id", args);
  const rows = await t.rows(`SELECT o.id, o.number, o.title, o.expected_close d, o.amount, COALESCE(pt.name, o.contact_name) who FROM crm_opportunities o LEFT JOIN partners pt ON pt.id=o.partner_id WHERE o.company_id=$1 AND o.status='OPEN' AND o.expected_close BETWEEN $2 AND $3${w} ORDER BY 4 LIMIT 300`, args);
  return rows.map((x: any) => ({ id: x.id, d: iso(x.d)!, number: x.number, title: x.title, amount: r2(n(x.amount)), who: x.who }));
}
/** Short facts for the assistant. */
export async function crmStatus(t: Db, C: string, scope: Scope = null) {
  const d = await crmDashboard(t, C, { from: today().slice(0, 8) + "01", to: today() }, scope);
  return { kpis: d.kpis, pipeline: d.pipeline, topReps: d.byRep.slice(0, 5), lostReasons: d.lostReasons.slice(0, 4), overdue: d.attention.overdue.slice(0, 5), idle: d.attention.idle.slice(0, 5), staleLeads: d.attention.staleLeads.length, activitiesDue: d.attention.activities.filter((a) => a.late).length, forecast: d.forecast.slice(0, 4), from: d.from, to: d.to };
}
