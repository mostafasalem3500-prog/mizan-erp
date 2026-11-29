/**
 * 3.63.0
 *  • One-use links: a forgotten password, and the invitation of a user an establishment added (he sets his own password).
 *  • Approval limits by amount: what a member may post on his own per kind of document; above it the document waits
 *    for someone who holds the approval power and whose own limit covers it.
 */
import crypto from "crypto";
import bcrypt from "bcryptjs";
import { Db } from "../db/pool";
import { AppError, bad, conflict, num, r2 } from "../lib/core";
import { can } from "../lib/auth";
import { mailStatus, sendMail, emailLayout } from "./mail";

const sha = (s: string) => crypto.createHash("sha256").update(s).digest("hex");
export const isShowcaseEmail = (email: any) => !!process.env.DEMO_EMAIL && String(email || "").toLowerCase() === process.env.DEMO_EMAIL.trim().toLowerCase();
export const maskEmail = (e: string) => { const [u, d] = String(e).split("@"); return `${u.slice(0, 2)}${"•".repeat(Math.max(1, Math.min(6, u.length - 2)))}@${d}`; };

// ───────────────────────── one-use links ─────────────────────────
/** A new link for the user; his older unused links of the same kind stop working. Returns the secret part (stored only as a hash). */
export async function issueToken(t: Db, userId: string, kind: "RESET" | "INVITE", o: { companyId?: string | null; createdBy?: string | null; hours?: number } = {}) {
  const raw = crypto.randomBytes(32).toString("hex");
  await t.exec(`UPDATE user_tokens SET used_at=now() WHERE user_id=$1 AND kind=$2 AND used_at IS NULL`, [userId, kind]);
  await t.exec(`INSERT INTO user_tokens (user_id, kind, token_hash, company_id, created_by, expires_at) VALUES ($1,$2,$3,$4,$5, now() + ($6 || ' hours')::interval)`, [userId, kind, sha(raw), o.companyId || null, o.createdBy || null, String(o.hours || (kind === "INVITE" ? 168 : 2))]);
  return raw;
}
async function liveToken(t: Db, raw: string) {
  if (!/^[0-9a-f]{64}$/.test(String(raw || ""))) return null;
  return t.maybe(`SELECT k.*, u.email, u.full_name, c.name_ar company_name FROM user_tokens k JOIN users u ON u.id=k.user_id LEFT JOIN companies c ON c.id=k.company_id WHERE k.token_hash=$1 AND k.used_at IS NULL AND k.expires_at > now() AND u.is_active IS NOT FALSE`, [sha(raw)]);
}
export async function tokenInfo(t: Db, raw: string) {
  const k = await liveToken(t, raw);
  if (!k) return { valid: false };
  return { valid: true, kind: k.kind, email: maskEmail(k.email), fullName: k.fullName, companyName: k.companyName || null };
}
export function checkPassword(next: string) {
  if (next.length < 8) throw bad("كلمة المرور قصيرة: 8 أحرف على الأقل");
  if (!/[A-Za-z؀-ۿ]/.test(next) || !/\d/.test(next)) throw bad("كلمة المرور يجب أن تجمع حروفاً وأرقاماً");
}
/** Sets the password from a link: the link is spent, every device signs in again, and a lock from wrong attempts is lifted. */
export async function consumeToken(t: Db, raw: string, password: string) {
  const k = await liveToken(t, raw);
  if (!k) throw new AppError(400, "الرابط غير صالح أو انتهت مدته — اطلب رابطاً جديداً", "BAD_TOKEN");
  const next = String(password || "");
  checkPassword(next);
  await t.exec(`UPDATE users SET password_hash=$2, password_changed_at=now() WHERE id=$1`, [k.userId, await bcrypt.hash(next, 10)]);
  await t.exec(`UPDATE user_tokens SET used_at=now() WHERE user_id=$1 AND used_at IS NULL`, [k.userId]);
  await t.exec(`UPDATE user_sessions SET revoked_at=now(), revoked_reason='PASSWORD' WHERE user_id=$1 AND revoked_at IS NULL`, [k.userId]);
  await t.exec(`DELETE FROM login_attempts WHERE key=$1`, [String(k.email).toLowerCase()]);
  return { ok: true, kind: k.kind, email: k.email };
}
const linkOf = (origin: string, raw: string) => `${origin}/reset/${raw}`;
export async function mailLink(origin: string, to: string, kind: "RESET" | "INVITE", raw: string, o: { fullName?: string; companyName?: string | null; by?: string | null }) {
  if (!mailStatus().configured) return false;
  const url = linkOf(origin, raw);
  const title = kind === "INVITE" ? `دعوة للانضمام إلى ${o.companyName || "ميزان"}` : "إعادة تعيين كلمة المرور";
  const body = kind === "INVITE"
    ? `<p>مرحباً ${o.fullName || ""}،</p><p>${o.by ? `أضافك ${o.by}` : "أُضفت"} مستخدماً في <b>${o.companyName || "ميزان"}</b>. اضغط الزر لتعيين كلمة مرورك والدخول. الرابط صالح سبعة أيام ولمرة واحدة.</p>`
    : `<p>مرحباً ${o.fullName || ""}،</p><p>وصلنا طلب لإعادة تعيين كلمة مرور حسابك. اضغط الزر لاختيار كلمة مرور جديدة. الرابط صالح ساعتين ولمرة واحدة. إن لم تطلب ذلك فتجاهل الرسالة وكلمة مرورك لن تتغير.</p>`;
  const html = emailLayout({ nameAr: o.companyName || "ميزان ERP" }, title, `${body}<p style="margin:22px 0"><a href="${url}" style="background:#0f4c47;color:#fff;padding:11px 22px;border-radius:8px;text-decoration:none">${kind === "INVITE" ? "تعيين كلمة المرور والدخول" : "اختيار كلمة مرور جديدة"}</a></p><p style="font-size:12px;color:#667">أو انسخ الرابط: <span dir="ltr">${url}</span></p>`);
  try { await sendMail({ to, subject: title, html, text: `${title}\n${url}` }); return true; } catch (e: any) { console.error("[mail] link not sent:", e?.message || e); return false; }
}
/** «I forgot my password»: answers the same whether the address exists or not. At most three links an hour for an account. */
export async function forgot(t: Db, origin: string, email: string) {
  const mail = mailStatus().configured;
  const e = String(email || "").trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) throw bad("اكتب بريدك الإلكتروني");
  const out = { ok: true, mail };
  if (!mail || isShowcaseEmail(e)) return out;
  const u = await t.maybe(`SELECT id, email, full_name FROM users WHERE email=$1 AND is_active IS NOT FALSE`, [e]);
  if (!u) return out;
  if ((await t.one(`SELECT COUNT(*)::int c FROM user_tokens WHERE user_id=$1 AND kind='RESET' AND created_at > now() - interval '1 hour'`, [u.id])).c >= 3) return out;
  const raw = await issueToken(t, u.id, "RESET");
  await mailLink(origin, u.email, "RESET", raw, { fullName: u.fullName });
  return out;
}
export { linkOf };

// ───────────────────────── approval limits by amount ─────────────────────────
export const LIMIT_KEYS: Record<string, { key: string; ar: string }> = { SALE: { key: "sales", ar: "مستندات المبيعات" }, PURCHASE: { key: "purchases", ar: "مستندات المشتريات" }, EXPENSE: { key: "expenses", ar: "المصروفات" }, PAYMENT: { key: "payments", ar: "سندات الصرف" } };
/** Cleans the limits an owner sets for a member: a number per kind, or nothing for «no limit». */
export function cleanLimits(b: any): Record<string, number> | null {
  const out: Record<string, number> = {};
  for (const { key } of Object.values(LIMIT_KEYS)) {
    const v = b?.[key];
    if (v === null || v === undefined || v === "") continue;
    const x = r2(num(v));
    if (!(x >= 0 && x <= 1e12)) throw bad("حد الاعتماد رقم موجب");
    out[key] = x;
  }
  return Object.keys(out).length ? out : null;
}
export function limitOf(auth: any, kind: string): number | null {
  if (auth.superAdmin || ["OWNER", "ADMIN"].includes(auth.role || "")) return null;
  const v = auth.amountLimits?.[LIMIT_KEYS[kind].key];
  return v === undefined || v === null ? null : Number(v);
}
/**
 * Before a document is posted: nothing when the member's limit covers it. Above the limit it is refused with a code the
 * interface understands, and with `requestApproval` it is kept as a request instead.
 */
export async function gate(t: Db, req: any, kind: "SALE" | "PURCHASE" | "EXPENSE" | "PAYMENT", amount: number, label: string, o: { entityId?: string | null; payload?: any } = {}) {
  const lim = limitOf(req.auth, kind);
  const amt = r2(Math.abs(amount));
  if (lim === null || amt <= lim + 0.004) return null;
  if (!req.body?.requestApproval) throw new AppError(409, `المبلغ ${amt.toLocaleString("en-US")} يتجاوز حد اعتمادك في ${LIMIT_KEYS[kind].ar} (${lim.toLocaleString("en-US")}) — أرسله للاعتماد`, "APPROVAL_LIMIT", { kind, amount: amt, limit: lim });
  const payload = { ...(o.payload || {}) }; delete payload.requestApproval;
  const r = await t.one(`INSERT INTO approval_requests (company_id, kind, amount, label, entity_id, payload, requested_by, requested_name) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
    [req.auth.companyId, kind, amt, label.slice(0, 200), o.entityId || null, JSON.stringify(payload), req.auth.userId, req.auth.userName || req.auth.email])
    .catch((e: any) => { if (e.code === "23505") throw conflict("هذا المستند بانتظار الاعتماد بالفعل"); throw e; });
  return { pendingApproval: true, request: shape(r, req.auth) };
}
/** Who may decide a request: not its sender; the owner or system manager, or whoever holds the approval power and whose own limit covers the amount. */
export function mayDecide(auth: any, r: any) {
  if (r.requestedBy === auth.userId) return false;
  if (auth.superAdmin || ["OWNER", "ADMIN"].includes(auth.role || "")) return true;
  if (!can(auth.role, "approve.documents")) return false;
  const lim = limitOf(auth, r.kind);
  return lim === null || Number(r.amount) <= lim + 0.004;
}
const approver = (auth: any) => !!auth.superAdmin || ["OWNER", "ADMIN"].includes(auth.role || "") || can(auth.role, "approve.documents");
const shape = (r: any, auth: any) => ({ id: r.id, kind: r.kind, kindName: LIMIT_KEYS[r.kind]?.ar, amount: Number(r.amount), label: r.label, entityId: r.entityId, requestedBy: r.requestedName, mine: r.requestedBy === auth.userId, status: r.status, decidedBy: r.decidedName, decidedAt: r.decidedAt, note: r.note, result: r.result, createdAt: r.createdAt, canDecide: r.status === "PENDING" && mayDecide(auth, r) });
/** Requests: an approver sees the establishment's, anyone else his own. */
export async function listRequests(t: Db, auth: any, status?: string) {
  const all = approver(auth);
  const st = ["PENDING", "APPROVED", "REJECTED", "CANCELLED"].includes(String(status)) ? String(status) : null;
  const rows = await t.rows(`SELECT * FROM approval_requests WHERE company_id=$1 ${all ? "" : "AND requested_by=$2"} ${st ? `AND status='${st}'` : ""} ORDER BY (status='PENDING') DESC, created_at DESC LIMIT 300`, all ? [auth.companyId] : [auth.companyId, auth.userId]);
  const counts = await t.one(`SELECT COUNT(*) FILTER (WHERE status='PENDING')::int pending FROM approval_requests WHERE company_id=$1 ${all ? "" : "AND requested_by=$2"}`, all ? [auth.companyId] : [auth.companyId, auth.userId]);
  const list = rows.map((r: any) => shape(r, auth));
  return { approver: all, rows: list, pending: counts.pending, toDecide: list.filter((r: any) => r.canDecide).length };
}
export async function pendingCount(t: Db, C: string) { return (await t.one(`SELECT COUNT(*)::int c FROM approval_requests WHERE company_id=$1 AND status='PENDING'`, [C])).c as number; }
/** Locks a pending request for a decision. */
export async function lockRequest(t: Db, auth: any, id: string) {
  const r = await t.one(`SELECT * FROM approval_requests WHERE id=$1 AND company_id=$2 FOR UPDATE`, [/^[0-9a-f-]{36}$/i.test(id) ? id : null, auth.companyId], "الطلب غير موجود");
  if (r.status !== "PENDING") throw conflict("سبق البت في هذا الطلب");
  return r;
}
export async function closeRequest(t: Db, auth: any, id: string, status: "APPROVED" | "REJECTED" | "CANCELLED", note?: string | null, result?: any) {
  const r = await t.one(`UPDATE approval_requests SET status=$2, decided_by=$3, decided_name=$4, decided_at=now(), note=$5, result=$6 WHERE id=$1 RETURNING *`, [id, status, auth.userId, auth.userName || auth.email, note ? String(note).slice(0, 300) : null, result ? JSON.stringify(result) : null]);
  return shape(r, auth);
}
/** A document posted by someone whose limit covers it settles the request that was waiting on it. */
export async function settleByPost(t: Db, auth: any, entityId: string) {
  await t.exec(`UPDATE approval_requests SET status='APPROVED', decided_by=$2, decided_name=$3, decided_at=now(), note='رُحّل المستند مباشرة' WHERE entity_id=$1 AND status='PENDING'`, [entityId, auth.userId, auth.userName || auth.email]);
}
