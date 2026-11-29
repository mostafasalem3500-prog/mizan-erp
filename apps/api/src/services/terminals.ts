/**
 * 3.64.0 — card terminals (mada and cards) behind the point of sale, for any provider.
 *
 * Providers differ, and each gives its merchants its own way in. What they have in common is one of two shapes:
 *   • a program of the provider on the cashier's PC that the till talks to over local HTTP (HTTP_LOCAL), or
 *   • an address of the provider on the internet that pushes the amount to the device (HTTP_CLOUD).
 * So a terminal here is a description: where the request goes, what it carries, and where in the answer the approval,
 * the reference and the card are. Ready descriptions are offered for known providers as a start; the fields stay open
 * for whatever the provider's integration sheet says. A built-in simulator lets the whole flow be tried without a device,
 * and MANUAL keeps the old way (the cashier types the reference from the device's slip).
 */
import crypto from "crypto";
import dns from "dns/promises";
import net from "net";
import { Db } from "../db/pool";
import { AppError, bad, conflict, num, r2 } from "../lib/core";
import { BASE_CURRENCY } from "../lib/country";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const DRIVERS: Record<string, string> = { MANUAL: "يدوي — الكاشير يكتب رقم العملية", SIMULATOR: "محاكي للتجربة (بلا جهاز)", HTTP_LOCAL: "برنامج المزوّد على جهاز الكاشير (HTTP محلي)", HTTP_CLOUD: "واجهة المزوّد على الإنترنت (سحابي)" };
/** Starting points. They hold only what the provider publishes; the rest comes from its integration sheet. */
export const PRESETS: { key: string; name: string; driver: string; note: string; config: any }[] = [
  { key: "MANUAL", name: "أي جهاز — يدوي", driver: "MANUAL", note: "الجهاز غير مربوط: يُدخل الكاشير المبلغ على الجهاز ويكتب رقم العملية في نقطة البيع.", config: {} },
  { key: "SIMULATOR", name: "محاكي ميزان", driver: "SIMULATOR", note: "لتجربة الخطوات كاملة بلا جهاز: يوافق بعد لحظة، ويرفض إن انتهى المبلغ بـ 13 هللة.", config: {} },
  { key: "GEIDEA_WEB_ECR", name: "Geidea — Web ECR على جهاز الكاشير", driver: "HTTP_LOCAL", note: "برنامج Geidea Web ECR يُثبَّت خدمةً على جهاز الكاشير ويستمع محلياً (المعتاد http://localhost:5000). مسار الطلب وحقوله من ورقة الربط التي تسلّمها Geidea.",
    config: { url: "http://localhost:5000/", method: "POST", headers: { "Content-Type": "application/json" }, body: "{\n  \"amount\": {{amount}},\n  \"reference\": \"{{reference}}\"\n}", timeoutSec: 120, approvedPath: "", approvedEquals: "", rrnPath: "", authPath: "", schemePath: "", panPath: "", messagePath: "" } },
  { key: "NEARPAY_PROXY", name: "Nearpay — العمليات عن بُعد (HTTP Proxy)", driver: "HTTP_CLOUD", note: "عنوان الإنتاج ورمز الجلسة (بعد الاقتران) من لوحة Nearpay؛ العنوان المنشور في وثائقهم هو بيئة التجربة. المبلغ بالهللات.",
    config: { url: "https://sandbox-api.nearpay.io/proxy/operations/purchase", method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer {{secret}}" }, body: "{\n  \"amount\": {{amountMinor}},\n  \"jobId\": \"{{uuid}}\",\n  \"customer_reference_number\": \"{{reference}}\"\n}", timeoutSec: 120,
      approvedPath: "transactionReceipts.0.is_approved", approvedEquals: "true", rrnPath: "transactionReceipts.0.retrieval_reference_number", authPath: "transactionReceipts.0.approval_code.value", schemePath: "transactionReceipts.0.card_scheme.name.english", panPath: "transactionReceipts.0.pan", messagePath: "transactionReceipts.0.status_message.arabic",
      cancelUrl: "https://sandbox-api.nearpay.io/proxy/operations/cancel" } },
  { key: "OTHER_LOCAL", name: "مزوّد آخر — برنامج محلي على جهاز الكاشير", driver: "HTTP_LOCAL", note: "لأي مزوّد يعطي برنامج ربط (ECR) يستمع على الجهاز أو على الشبكة المحلية.", config: { url: "http://localhost:", method: "POST", headers: { "Content-Type": "application/json" }, body: "{\n  \"amount\": {{amount}},\n  \"reference\": \"{{reference}}\"\n}", timeoutSec: 120 } },
  { key: "OTHER_CLOUD", name: "مزوّد آخر — واجهة سحابية", driver: "HTTP_CLOUD", note: "لأي مزوّد يعطي عنوان API يدفع المبلغ إلى الجهاز.", config: { url: "https://", method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer {{secret}}" }, body: "{\n  \"amount\": {{amount}},\n  \"reference\": \"{{reference}}\"\n}", timeoutSec: 120 } },
];

// ───────────────────────── description of a terminal ─────────────────────────
function cleanConfig(driver: string, c: any) {
  if (driver === "MANUAL" || driver === "SIMULATOR") return {};
  const s = (v: any, max = 300) => String(v ?? "").trim().slice(0, max);
  const url = s(c?.url, 500);
  let u: URL;
  try { u = new URL(url); } catch { throw bad("عنوان الطلب غير صحيح"); }
  if (driver === "HTTP_CLOUD" && u.protocol !== "https:" && u.host !== process.env.TERMINAL_TEST_HOST) throw bad("الواجهة السحابية عنوانها https");
  if (!["http:", "https:"].includes(u.protocol)) throw bad("العنوان يبدأ بـ http أو https");
  const method = ["POST", "PUT", "GET"].includes(String(c?.method).toUpperCase()) ? String(c.method).toUpperCase() : "POST";
  const headers: Record<string, string> = {};
  const hsrc = c?.headers && typeof c.headers === "object" ? c.headers : {};
  for (const [k, v] of Object.entries(hsrc).slice(0, 12)) { const key = s(k, 60); if (/^[A-Za-z0-9-]+$/.test(key) && !/^(host|content-length|connection|transfer-encoding)$/i.test(key)) headers[key] = s(v, 400); }
  const body = String(c?.body ?? "").slice(0, 4000);
  const timeoutSec = Math.max(10, Math.min(180, Math.round(num(c?.timeoutSec) || 120)));
  const path = (v: any) => { const x = s(v, 200); if (x && !/^[A-Za-z0-9_.$-]+$/.test(x)) throw bad(`مسار غير صحيح في الرد: ${x}`); return x; };
  const cancelUrl = s(c?.cancelUrl, 500);
  if (cancelUrl) { try { const cu = new URL(cancelUrl); if (driver === "HTTP_CLOUD" && cu.protocol !== "https:") throw 0; } catch { throw bad("عنوان الإلغاء غير صحيح"); } }
  return { url, method, headers, body, timeoutSec, approvedPath: path(c?.approvedPath), approvedEquals: s(c?.approvedEquals, 80), rrnPath: path(c?.rrnPath), authPath: path(c?.authPath), schemePath: path(c?.schemePath), panPath: path(c?.panPath), messagePath: path(c?.messagePath), tid: s(c?.tid, 40), cancelUrl };
}
const shape = (r: any, full: boolean) => ({ id: r.id, name: r.name, provider: r.provider, driver: r.driver, driverName: DRIVERS[r.driver], isActive: r.isActive, ...(full ? { config: r.config || {}, hasSecret: !!r.secret } : {}) });
export async function listTerminals(t: Db, C: string, full: boolean) {
  const rows = await t.rows(`SELECT * FROM pos_terminals WHERE company_id=$1 ${full ? "" : "AND is_active"} ORDER BY name`, [C]);
  return rows.map((r: any) => shape(r, full));
}
export async function saveTerminal(t: Db, C: string, b: any, id?: string) {
  const name = String(b?.name || "").trim().slice(0, 60);
  if (!name) throw bad("اكتب اسم الجهاز");
  const driver = DRIVERS[String(b?.driver)] ? String(b.driver) : null;
  if (!driver) throw bad("اختر طريقة الربط");
  const row: any = { name, provider: String(b?.provider || "OTHER").slice(0, 40), driver, config: JSON.stringify(cleanConfig(driver, b?.config)), isActive: b?.isActive === undefined ? true : !!b.isActive, updatedAt: new Date() };
  // the secret is written, never read back: an empty field keeps the stored one, «clearSecret» removes it
  if (b?.secret) row.secret = String(b.secret).slice(0, 2000); else if (b?.clearSecret) row.secret = null;
  const dup = (e: any) => { if (e.code === "23505") throw conflict("يوجد جهاز بهذا الاسم"); throw e; };
  if (id) {
    const cur = await t.one(`SELECT id FROM pos_terminals WHERE id=$1 AND company_id=$2`, [UUID.test(id) ? id : null, C], "الجهاز غير موجود");
    return shape(await t.update("pos_terminals", { id: cur.id, companyId: C }, row).catch(dup), true);
  }
  if ((await t.one(`SELECT COUNT(*)::int c FROM pos_terminals WHERE company_id=$1`, [C])).c >= 50) throw bad("حتى 50 جهازاً للمنشأة");
  return shape(await t.insert("pos_terminals", { companyId: C, ...row }).catch(dup), true);
}
export async function deleteTerminal(t: Db, C: string, id: string) {
  const cur = await t.one(`SELECT id FROM pos_terminals WHERE id=$1 AND company_id=$2`, [UUID.test(id) ? id : null, C], "الجهاز غير موجود");
  await t.exec(`DELETE FROM pos_terminals WHERE id=$1`, [cur.id]);
  return { ok: true };
}

// ───────────────────────── request and answer ─────────────────────────
/** Fills `{{name}}` in a text. Inside JSON a value written without quotes stays a number. */
export function fill(text: string, v: Record<string, string | number>) { return String(text || "").replace(/\{\{\s*([A-Za-z]+)\s*\}\}/g, (_m, k) => (v[k] === undefined ? "" : String(v[k]))); }
function build(term: any, pay: any) {
  const c = term.config || {};
  const amt = Number(pay.amount);
  const vars = { amount: amt.toFixed(2), amountMinor: Math.round(amt * 100), currency: BASE_CURRENCY, reference: pay.reference, uuid: pay.id, terminalId: c.tid || "", secret: term.secret || "" };
  const headers: Record<string, string> = {};
  for (const [k, val] of Object.entries(c.headers || {})) headers[k] = fill(String(val), vars);
  return { url: fill(c.url, vars), method: c.method || "POST", headers, body: c.method === "GET" ? null : fill(c.body || "", vars), timeoutMs: (c.timeoutSec || 120) * 1000 };
}
/** A value from an answer by a dotted path («a.b.0.c»). */
export function pick(o: any, path: string): any { if (!path) return undefined; let x = o; for (const k of path.split(".")) { if (x === null || x === undefined) return undefined; x = x[k]; } return x; }
/** A card number is kept masked: first six and last four digits at most, whatever the provider sent. */
function maskPan(v: string | null) { if (!v) return null; const d = v.replace(/\D/g, ""); return d.length >= 13 ? `${d.slice(0, 6)}******${d.slice(-4)}` : v.replace(/\d{7,}/g, (m) => "*".repeat(m.length)); }
const txt = (v: any, max = 60) => (v === null || v === undefined || typeof v === "object" ? null : String(v).trim().slice(0, max) || null);
/** Reads the outcome from the provider's answer using the terminal's description. */
export function interpret(term: any, httpOk: boolean, body: any, error?: string | null) {
  const c = term.config || {};
  const data = body && typeof body === "object" ? body : null;
  const base = { rrn: txt(pick(data, c.rrnPath)), authCode: txt(pick(data, c.authPath)), cardScheme: txt(pick(data, c.schemePath)), maskedPan: maskPan(txt(pick(data, c.panPath), 40)), message: txt(pick(data, c.messagePath), 200) };
  if (error) return { status: "ERROR", ...base, message: String(error).slice(0, 200) };
  if (!httpOk) return { status: "DECLINED", ...base, message: base.message || "رفض المزوّد الطلب" };
  if (!c.approvedPath) return { status: "ERROR", ...base, message: "لم يُحدَّد في إعداد الجهاز أين تظهر الموافقة في الرد" };
  const got = pick(data, c.approvedPath);
  const want = String(c.approvedEquals ?? "").trim();
  const yes = want === "" ? !!got && !/^(false|0|no|declined|failed)$/i.test(String(got)) : String(got).trim().toLowerCase() === want.toLowerCase();
  return { status: yes ? "APPROVED" : "DECLINED", ...base, message: base.message || (yes ? "تمت الموافقة" : "رُفضت العملية") };
}

/** Addresses the server must not be made to call: this machine and private networks. */
async function publicHost(host: string) {
  const bare = host.replace(/^\[|\]$/g, "");
  const addrs = net.isIP(bare) ? [{ address: bare }] : await dns.lookup(bare, { all: true }).catch(() => [] as any[]);
  if (!addrs.length) return false;
  return addrs.every(({ address: a }) => {
    if (net.isIPv4(a)) { const [x, y] = a.split(".").map(Number); return !(x === 10 || x === 127 || x === 0 || (x === 169 && y === 254) || (x === 172 && y >= 16 && y <= 31) || (x === 192 && y === 168) || (x === 100 && y >= 64 && y <= 127) || x >= 224); }
    const l = a.toLowerCase(); return !(l === "::1" || l === "::" || l.startsWith("fc") || l.startsWith("fd") || l.startsWith("fe80") || l.startsWith("::ffff:"));
  });
}
const CLOUD_OFF = () => process.env.TERMINAL_CLOUD === "0";
/** Sends a request from the server to a provider on the internet. No redirects, public addresses only. */
async function callCloud(req: { url: string; method: string; headers: Record<string, string>; body: string | null; timeoutMs: number }) {
  const u = new URL(req.url);
  const testHost = process.env.TERMINAL_TEST_HOST; // tests point a «cloud» terminal at a local fake provider
  const allowed = testHost && u.host === testHost;
  if (!allowed) { if (u.protocol !== "https:") throw new Error("العنوان يجب أن يكون https"); if (!(await publicHost(u.hostname))) throw new Error("عنوان المزوّد غير مسموح (شبكة داخلية)"); }
  const ac = new AbortController(); const timer = setTimeout(() => ac.abort(), req.timeoutMs);
  try {
    const res = await fetch(req.url, { method: req.method, headers: req.headers, body: req.body ?? undefined, redirect: "error", signal: ac.signal });
    const text = (await res.text()).slice(0, 200000);
    let json: any = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
    return { ok: res.ok, status: res.status, body: json ?? { text: text.slice(0, 2000) } };
  } finally { clearTimeout(timer); }
}

const payShape = (p: any) => ({ id: p.id, terminalId: p.terminalId, terminalName: p.terminalName, amount: Number(p.amount), reference: p.reference, status: p.status, rrn: p.rrn, authCode: p.authCode, cardScheme: p.cardScheme, maskedPan: p.maskedPan, message: p.message, isTest: p.isTest, invoiceId: p.invoiceId, userName: p.userName, createdAt: p.createdAt, finishedAt: p.finishedAt });
async function finish(t: Db, id: string, r: { status: string; rrn?: string | null; authCode?: string | null; cardScheme?: string | null; maskedPan?: string | null; message?: string | null }, raw?: any) {
  const row = await t.one(`UPDATE terminal_payments SET status=$2, rrn=$3, auth_code=$4, card_scheme=$5, masked_pan=$6, message=$7, raw=$8, finished_at=now() WHERE id=$1 AND status='PENDING' RETURNING *`,
    [id, r.status, r.rrn || null, r.authCode || null, r.cardScheme || null, r.maskedPan || null, r.message || null, raw ? JSON.stringify(raw).slice(0, 60000) : null], "العملية أُغلقت من قبل");
  return payShape(row);
}
/**
 * Starts a payment on a terminal. The simulator and a cloud provider answer here; for a program on the cashier's PC the
 * request is handed to that device to send, and its answer comes back through `reportResult`.
 */
export async function startPayment(db: Db, auth: any, b: any, isTest = false) {
  const C = auth.companyId;
  const term = await db.one(`SELECT * FROM pos_terminals WHERE id=$1 AND company_id=$2`, [UUID.test(String(b?.terminalId)) ? b.terminalId : null, C], "الجهاز غير موجود");
  if (!term.isActive && !isTest) throw bad("هذا الجهاز موقوف");
  if (term.driver === "MANUAL") throw bad("هذا الجهاز يدوي: اكتب رقم العملية في خانة الدفع");
  const amount = r2(num(b?.amount));
  if (!(amount > 0 && amount <= 1e9)) throw bad("المبلغ غير صحيح");
  const reference = (String(b?.reference || "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 30) || "MZ" + Date.now().toString(36).toUpperCase() + crypto.randomBytes(2).toString("hex").toUpperCase());
  const pay = await db.insert("terminal_payments", { companyId: C, terminalId: term.id, terminalName: term.name, amount, reference, isTest, userId: auth.userId, userName: auth.userName || auth.email });
  if (term.driver === "SIMULATOR") {
    await new Promise((r) => setTimeout(r, 400));
    const declined = Math.round(amount * 100) % 100 === 13;
    const rrn = String(Date.now()).slice(-12);
    return { payment: await finish(db, pay.id, declined ? { status: "DECLINED", message: "رفض المحاكي العملية (المبلغ ينتهي بـ 13 هللة)" } : { status: "APPROVED", rrn, authCode: rrn.slice(-6), cardScheme: "mada", maskedPan: "5297 41** **** 0018", message: "موافقة المحاكي" }, { simulator: true }) };
  }
  const request = build(term, pay);
  if (term.driver === "HTTP_LOCAL") return { payment: payShape(pay), request };
  if (CLOUD_OFF()) return { payment: await finish(db, pay.id, { status: "ERROR", message: "الربط السحابي موقوف على هذا الخادم" }) };
  try { const res = await callCloud(request); return { payment: await finish(db, pay.id, interpret(term, res.ok, res.body), res.body) }; }
  catch (e: any) { return { payment: await finish(db, pay.id, interpret(term, false, null, e?.name === "AbortError" ? "انتهت المهلة ولم يرد الجهاز" : e?.message || "تعذّر الاتصال بالمزوّد")) }; }
}
/** The answer of a local program, sent in by the device that called it. Read with the same description as a cloud answer. */
export async function reportResult(db: Db, auth: any, id: string, b: any) {
  const pay = await db.one(`SELECT * FROM terminal_payments WHERE id=$1 AND company_id=$2`, [UUID.test(id) ? id : null, auth.companyId], "العملية غير موجودة");
  if (pay.status !== "PENDING") throw conflict("العملية أُغلقت من قبل");
  if (pay.userId !== auth.userId) throw new AppError(403, "يسجّل النتيجة من بدأ العملية", "FORBIDDEN");
  const term = await db.maybe(`SELECT * FROM pos_terminals WHERE id=$1`, [pay.terminalId]);
  if (!term || term.driver !== "HTTP_LOCAL") throw bad("هذه العملية لا تُسجَّل نتيجتها من الجهاز");
  let body = b?.body; if (typeof body === "string") { try { body = JSON.parse(body); } catch { body = { text: String(body).slice(0, 2000) }; } }
  return { payment: await finish(db, pay.id, interpret(term, !!b?.ok, body, b?.error ? String(b.error) : null), body) };
}
export async function cancelPayment(db: Db, auth: any, id: string) {
  const pay = await db.one(`SELECT * FROM terminal_payments WHERE id=$1 AND company_id=$2`, [UUID.test(id) ? id : null, auth.companyId], "العملية غير موجودة");
  if (pay.status !== "PENDING") return { payment: payShape(pay) };
  const term = await db.maybe(`SELECT * FROM pos_terminals WHERE id=$1`, [pay.terminalId]);
  const out = { payment: await finish(db, pay.id, { status: "CANCELLED", message: "ألغاها الكاشير" }) } as any;
  const cu = term?.config?.cancelUrl;
  if (cu && term.driver === "HTTP_LOCAL") out.request = { ...build({ ...term, config: { ...term.config, url: cu, body: "{}" } }, pay), timeoutMs: 10000 };
  if (cu && term.driver === "HTTP_CLOUD" && !CLOUD_OFF()) callCloud({ ...build({ ...term, config: { ...term.config, url: cu, body: "{}" } }, pay), timeoutMs: 10000 }).catch(() => undefined);
  return out;
}
export async function getPayment(db: Db, C: string, id: string) {
  return payShape(await db.one(`SELECT * FROM terminal_payments WHERE id=$1 AND company_id=$2`, [UUID.test(id) ? id : null, C], "العملية غير موجودة"));
}
export async function listPayments(db: Db, C: string, q: any) {
  const from = /^\d{4}-\d{2}-\d{2}$/.test(String(q?.from)) ? q.from : null, to = /^\d{4}-\d{2}-\d{2}$/.test(String(q?.to)) ? q.to : null;
  const rows = await db.rows(`SELECT p.*, i.number invoice_number FROM terminal_payments p LEFT JOIN invoices i ON i.id=p.invoice_id WHERE p.company_id=$1 AND ($2::date IS NULL OR p.created_at >= $2::date) AND ($3::date IS NULL OR p.created_at < $3::date + 1) ORDER BY p.created_at DESC LIMIT 500`, [C, from, to]);
  const list = rows.map((r: any) => ({ ...payShape(r), invoiceNumber: r.invoiceNumber }));
  const real = list.filter((x: any) => !x.isTest);
  return { rows: list, totals: { approved: r2(real.filter((x: any) => x.status === "APPROVED").reduce((a: number, x: any) => a + x.amount, 0)), approvedCount: real.filter((x: any) => x.status === "APPROVED").length, declined: real.filter((x: any) => x.status === "DECLINED").length, errors: real.filter((x: any) => x.status === "ERROR").length,
    unlinked: real.filter((x: any) => x.status === "APPROVED" && !x.invoiceId).length } };
}

// ───────────────────────── the sale that the payment pays ─────────────────────────
/** Before a sale that names a terminal payment: it must be this establishment's, approved, unused, and cover the card part. */
export async function claimForSale(t: Db, C: string, id: any, cardAmount: number) {
  if (!UUID.test(String(id))) throw bad("عملية الجهاز غير صحيحة");
  const p = await t.one(`SELECT * FROM terminal_payments WHERE id=$1 AND company_id=$2 FOR UPDATE`, [id, C], "عملية الجهاز غير موجودة");
  if (p.isTest) throw bad("هذه عملية تجريبية لا تُسدَّد بها فاتورة");
  if (p.status !== "APPROVED") throw conflict("عملية الجهاز لم تُعتمد");
  if (p.invoiceId) throw conflict("عملية الجهاز استُخدمت في فاتورة أخرى");
  // the customer has already paid on the device: a cent of rounding between the till and the server must not lose the sale
  if (Math.abs(Number(p.amount) - cardAmount) > 0.05) throw conflict(`مبلغ عملية الجهاز (${Number(p.amount)}) لا يطابق مبلغ الشبكة في الفاتورة (${cardAmount})`);
  return p;
}
export async function linkSale(t: Db, id: string, invoiceId: string) { await t.exec(`UPDATE terminal_payments SET invoice_id=$2 WHERE id=$1`, [id, invoiceId]); }
