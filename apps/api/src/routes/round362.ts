/** 3.62.0 routes: the operations board (every section's figures for a period) and the devices connected to the establishment. */
import { Router } from "express";
import { db } from "../db/pool";
import { h, AppError } from "../lib/core";
import { authenticate, perm, cid, can, roleDef } from "../lib/auth";
import { operationsBoard } from "../services/opsboard";
import { deviceOf } from "./auth";

export const r362 = Router();
r362.use(authenticate);

r362.get("/dashboard/operations", perm("dashboard.read"), h(async (req) => {
  // the board is the whole establishment's: a member limited to one branch has his branch dashboard instead
  if (req.auth.lockedBranchId) throw new AppError(403, "لوحة العمليات للمنشأة كلها — حسابك مقيّد بفرع", "FORBIDDEN");
  return operationsBoard(db, cid(req), { from: String(req.query.from || ""), to: String(req.query.to || "") }, (p) => !!req.auth.superAdmin || can(req.auth.role, p));
}));

/**
 * Who is connected: the open sign-in sessions of the establishment's members, newest activity first. A session belongs to
 * the person, not to an establishment, so for a member who also belongs elsewhere only the fact and the time are shown.
 */
r362.get("/network/devices", perm("users.read"), h(async (req) => {
  const rows = await db.rows(
    `SELECT s.id, s.ip, s.user_agent, s.created_at, s.last_seen_at, u.full_name, u.email, m.role, m.staff_no,
        (SELECT COUNT(*)::int FROM memberships x WHERE x.user_id=u.id AND x.company_id <> $1 AND x.is_active) elsewhere
     FROM user_sessions s JOIN users u ON u.id=s.user_id JOIN memberships m ON m.user_id=u.id AND m.company_id=$1 AND m.is_active
     WHERE s.revoked_at IS NULL AND s.expires_at > now() ORDER BY s.last_seen_at DESC LIMIT 200`, [cid(req)]);
  const showcase = (process.env.DEMO_EMAIL || "").trim().toLowerCase();
  const list = rows.filter((r: any) => !showcase || String(r.email).toLowerCase() !== showcase);
  const nowMs = Date.now();
  return {
    devices: list.map((r: any) => { const d = deviceOf(r.userAgent); const own = !r.elsewhere; const idle = Math.round((nowMs - new Date(r.lastSeenAt).getTime()) / 60000);
      return { id: r.id, user: r.fullName, role: r.role, roleName: roleDef(r.role)?.ar || r.role, posOnly: !!roleDef(r.role)?.posOnly, staffNo: r.staffNo, browser: d.browser, os: d.os, mobile: d.mobile, ip: own ? r.ip : null, since: r.createdAt, lastSeenAt: r.lastSeenAt, idleMinutes: idle, online: idle <= 10, current: r.id === req.auth.sid }; }),
    hiddenShowcase: list.length !== rows.length,
  };
}));

/** Ends a member's session from the devices screen: for accounts that exist in this establishment alone (it created them). */
r362.post("/network/devices/:id/end", perm("users.write"), h(async (req) => {
  const id = String(req.params.id);
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new AppError(404, "الجلسة غير موجودة", "NOT_FOUND");
  const s = await db.maybe(
    `SELECT s.id, s.user_id, m.role, u.email, (SELECT COUNT(*)::int FROM memberships x WHERE x.user_id=u.id AND x.company_id <> $2 AND x.is_active) elsewhere
     FROM user_sessions s JOIN users u ON u.id=s.user_id JOIN memberships m ON m.user_id=u.id AND m.company_id=$2 AND m.is_active WHERE s.id=$1 AND s.revoked_at IS NULL`, [id, cid(req)]);
  if (!s) throw new AppError(404, "الجلسة غير موجودة", "NOT_FOUND");
  if (s.id === req.auth.sid) throw new AppError(400, "هذه جلستك الحالية — استخدم تسجيل الخروج", "BAD_REQUEST");
  if (s.elsewhere) throw new AppError(403, "لهذا المستخدم حساب في منشأة أخرى — ينهي جلساته بنفسه من «حسابي والأمان»", "FORBIDDEN");
  if (process.env.DEMO_EMAIL && String(s.email).toLowerCase() === process.env.DEMO_EMAIL.trim().toLowerCase()) throw new AppError(403, "جلسات حساب العرض التجريبي المشترك لا تُنهى", "SHOWCASE");
  if (["OWNER", "ADMIN"].includes(s.role) && req.auth.role !== "OWNER" && !req.auth.superAdmin) throw new AppError(403, "إنهاء جلسة المالك أو مدير النظام للمالك", "FORBIDDEN");
  await db.exec(`UPDATE user_sessions SET revoked_at=now(), revoked_reason='ADMIN' WHERE id=$1`, [id]);
  await db.insert("audit_logs", { companyId: cid(req), userId: req.auth.userId, userName: req.auth.userName, action: "END_SESSION", entity: "user", entityId: s.userId, details: JSON.stringify({ session: id }) }).catch(() => undefined);
  return { ok: true };
}));
