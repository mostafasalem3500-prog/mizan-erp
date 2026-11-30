/**
 * 3.67.0 routes: the demo edition (a public, view-only way into the showcase establishment), the KPI scorecard and
 * customer analytics, more for manufacturing, subscriptions and rentals, and members' temporary access, sign-in hours
 * and the permissions matrix.
 */
import { Router, Request } from "express";
import { db, tx } from "../db/pool";
import { h, AppError, bad, isDate, today } from "../lib/core";
import { authenticate, perm, cid, actor, p, can, signDemoToken, ROLES, POWERS, roleDef, setCustomRole, customRoleRow, accessStop } from "../lib/auth";
import { demoViewEnabled, showcase } from "../lib/showcase";
import { audit } from "./master";
import { SECTIONS } from "./roles";
import * as kpi from "../services/kpi";
import * as sx from "../services/sector367";
import * as subs from "../services/subscriptions";

// ─────────────────────────── the demo edition ───────────────────────────
export const pub367 = Router();
/** A visitor's address asks for a token at most this often — the page keeps its token, so a person needs a handful a day. */
const hits = new Map<string, number[]>();
const LIMIT = 40, WINDOW = 10 * 60000;
function throttle(ip: string) {
  const now = Date.now(); const list = (hits.get(ip) || []).filter((x) => now - x < WINDOW);
  if (list.length >= LIMIT) throw new AppError(429, "طلبات كثيرة من هذا العنوان — حاول بعد دقائق", "RATE_LIMIT");
  list.push(now); hits.set(ip, list);
  if (hits.size > 5000) for (const [k, v] of hits) if (!v.some((x) => now - x < WINDOW)) hits.delete(k);
}
pub367.get("/demo", h(async () => { const s = await showcase(); return { available: !!s, company: s?.name || null }; }));
pub367.post("/demo", h(async (req) => {
  if (!demoViewEnabled()) throw new AppError(404, "نسخة الديمو غير مفعّلة على هذا الخادم", "NOT_FOUND");
  throttle(String(req.ip || "?"));
  const s = await showcase();
  if (!s) throw new AppError(404, "نسخة الديمو غير مفعّلة على هذا الخادم", "NOT_FOUND");
  return { token: signDemoToken(s), company: s.name, expiresIn: 3 * 3600 };
}));

export const r367 = Router();
r367.use(authenticate);

// ─────────────────────────── KPI scorecard and customer analytics ───────────────────────────
r367.get("/kpi", perm("reports.read"), h(async (req) => { if (req.auth.lockedBranchId) throw new AppError(403, "مؤشرات المنشأة غير متاحة لمستخدم مقيَّد بفرع", "FORBIDDEN"); return kpi.scorecard(db, req.company, req.query); }));
r367.put("/kpi/targets", perm("settings.write"), h(async (req) => { const r = await tx((t) => kpi.saveKpiTargets(t, cid(req), req.body?.targets ?? req.body)); await audit(req, "UPDATE", "kpi_targets", cid(req), { count: Object.keys(r).length }); return { targets: r }; }));
r367.get("/analytics/customers", perm("reports.read"), h(async (req) => { if (req.auth.lockedBranchId) throw new AppError(403, "تحليل عملاء المنشأة غير متاح لمستخدم مقيَّد بفرع", "FORBIDDEN"); return kpi.customerAnalytics(db, cid(req), req.query); }));

// ─────────────────────────── manufacturing ───────────────────────────
const MR = perm("mfg.read"), MW = perm("mfg.write");
r367.get("/mfg/kpi", MR, h(async (req) => sx.mfgKpi(db, cid(req), req.query)));
r367.get("/mfg/downtime", MR, h(async (req) => sx.listDowntime(db, cid(req), req.query)));
r367.post("/mfg/downtime", MW, h(async (req) => { const r = await tx((t) => sx.addDowntime(t, cid(req), actor(req), req.body || {})); await audit(req, "CREATE", "mfg_downtime", r.id, { workCenter: r.workCenter, minutes: r.minutes, reason: r.reason }); return r; }));
r367.delete("/mfg/downtime/:id", MW, h(async (req) => { const r = await tx((t) => sx.deleteDowntime(t, cid(req), p(req).id)); await audit(req, "DELETE", "mfg_downtime", p(req).id, {}); return r; }));
r367.put("/mfg/work-centers/:id/service", MW, h(async (req) => tx((t) => sx.setCentreService(t, cid(req), p(req).id, req.body || {}))));
r367.post("/mfg/orders/:id/duplicate", MW, h(async (req) => { const r = await tx((t) => sx.duplicateOrder(t, req.company, actor(req), p(req).id, req.body || {})); await audit(req, "COPY", "mfg_order", r.id, { from: r.from, number: r.number }); return r; }));

// ─────────────────────────── subscriptions ───────────────────────────
const SR = perm("sales.read"), SW = perm("sales.write");
r367.get("/subs/kpi", SR, h(async (req) => sx.subsKpi(db, cid(req), req.query)));
r367.get("/subs/renewals", SR, h(async (req) => sx.subsRenewals(db, req.company, req.query)));
r367.get("/subs/coupons", SR, h(async (req) => subs.listCoupons(db, cid(req))));
r367.get("/subs/coupons/check", SR, h(async (req) => { const c = await subs.checkCoupon(db, cid(req), String(req.query.code || ""), req.query.planId ? String(req.query.planId) : null); return { code: c.code, pct: Number(c.pct), periods: c.periods, name: c.name }; }));
r367.post("/subs/coupons", SW, h(async (req) => { const r = await tx((t) => subs.saveCoupon(t, cid(req), req.body || {})); await audit(req, "CREATE", "sub_coupon", r!.id, { code: r!.code, pct: r!.pct }); return r; }));
r367.put("/subs/coupons/:id", SW, h(async (req) => tx((t) => subs.saveCoupon(t, cid(req), req.body || {}, p(req).id))));
r367.delete("/subs/coupons/:id", SW, h(async (req) => tx((t) => subs.deleteCoupon(t, cid(req), p(req).id))));

// ─────────────────────────── rentals ───────────────────────────
r367.get("/rentals/kpi", SR, h(async (req) => sx.rentalsKpi(db, cid(req), req.query)));
r367.get("/rentals/contracts/:id/inspections", SR, h(async (req) => sx.listInspections(db, cid(req), p(req).id)));
r367.post("/rentals/contracts/:id/inspections", SW, h(async (req) => { const r = await tx((t) => sx.saveInspection(t, cid(req), actor(req), p(req).id, req.body || {})); await audit(req, "CREATE", "rental_inspection", p(req).id, { kind: req.body?.kind, assetId: req.body?.assetId }); return r; }));
r367.put("/rentals/assets/:id/service", SW, h(async (req) => tx((t) => sx.setAssetService(t, cid(req), p(req).id, req.body || {}))));

// ─────────────────────────── members: temporary access, sign-in hours, the permissions matrix ───────────────────────────
const HM = /^([01]\d|2[0-3]):[0-5]\d$/;
function cleanHours(x: any) {
  if (x === null || x === undefined || x === "") return null;
  if (typeof x !== "object") throw bad("أوقات الدخول غير صحيحة");
  const days = Array.isArray(x.days) ? [...new Set(x.days.map(Number).filter((d: number) => Number.isInteger(d) && d >= 0 && d <= 6))].sort() : [];
  const from = String(x.from || ""), to = String(x.to || "");
  if ((from || to) && (!HM.test(from) || !HM.test(to))) throw bad("وقت البداية والنهاية بصيغة 08:00");
  if (from && from === to) throw bad("وقت البداية يختلف عن وقت النهاية");
  if (days.length === 7 && !from) return null; // every day, all day = no restriction
  if (!days.length && !from) return null;
  return { days: days.length === 7 ? [] : days, ...(from ? { from, to } : {}) };
}
r367.put("/users/:id/access", perm("users.write"), h(async (req) => {
  const m = await db.one(`SELECT m.*, u.email FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.id=$1 AND m.company_id=$2`, [p(req).id, cid(req)]);
  if (m.role === "OWNER") throw bad("المالك لا تُقيَّد مدة دخوله ولا أوقاته");
  if (m.userId === req.auth.userId) throw bad("لا تقيّد دخولك أنت — يضبطه مستخدم آخر له صلاحية المستخدمين");
  if (m.role === "ADMIN" && req.auth.role !== "OWNER" && !req.auth.superAdmin) throw new AppError(403, "تقييد دخول مدير النظام للمالك فقط", "FORBIDDEN");
  if (process.env.DEMO_EMAIL && String(m.email).toLowerCase() === process.env.DEMO_EMAIL.trim().toLowerCase()) throw new AppError(403, "حساب العرض التجريبي المشترك لا يُقيَّد دخوله", "SHOWCASE");
  const b = req.body || {};
  const set: Record<string, any> = {};
  if (b.expiresAt !== undefined) { if (b.expiresAt !== null && b.expiresAt !== "" && !isDate(b.expiresAt)) throw bad("تاريخ انتهاء الصلاحية غير صحيح"); set.expiresAt = b.expiresAt || null; }
  if (b.accessHours !== undefined) { const hrs = cleanHours(b.accessHours); set.accessHours = hrs ? JSON.stringify(hrs) : null; }
  if (!Object.keys(set).length) throw bad("لا شيء للتعديل");
  await db.update("memberships", { id: m.id }, set);
  await audit(req, "UPDATE", "user_access", m.userId, { expiresAt: set.expiresAt, accessHours: b.accessHours === undefined ? undefined : cleanHours(b.accessHours) });
  const row = await db.one(`SELECT id, expires_at, access_hours FROM memberships WHERE id=$1`, [m.id]);
  return { id: row.id, expiresAt: row.expiresAt, accessHours: row.accessHours, expired: !!row.expiresAt && String(row.expiresAt).slice(0, 10) < today() };
}));

/** Who can do what: every member against every section and special power, as the server would decide it now. */
r367.get("/users/matrix", perm("users.read"), h(async (req) => {
  const C = cid(req);
  const members = await db.rows(
    `SELECT m.id, m.role, m.is_active, m.branch_id, m.restrict_branch, m.staff_no, m.amount_limits, m.expires_at, m.access_hours, m.created_at, u.id user_id, u.full_name, u.email, u.last_login_at, u.totp_enabled,
            (SELECT name FROM branches b WHERE b.id=m.branch_id) branch_name,
            (SELECT COUNT(*)::int FROM user_sessions s WHERE s.user_id=u.id AND s.revoked_at IS NULL AND s.expires_at > now()) sessions
       FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.company_id=$1 ORDER BY m.is_active DESC, m.created_at`, [C]);
  for (const r of await db.rows(`SELECT * FROM company_roles WHERE company_id=$1`, [C])) setCustomRole(`R:${r.id}`, customRoleRow(r));
  const td = today();
  const rows = members.map((m: any) => {
    const d = roleDef(m.role); const owner = ["OWNER", "ADMIN"].includes(m.role);
    const since = m.lastLoginAt ? Math.floor((Date.now() - new Date(m.lastLoginAt).getTime()) / 864e5) : null;
    return {
      id: m.id, userId: m.userId, name: m.fullName, email: m.email, role: m.role, roleName: d?.ar || ROLES[m.role]?.ar || "دور محذوف", custom: String(m.role).startsWith("R:"), isActive: m.isActive, staffNo: m.staffNo,
      branch: m.branchName || null, branchOnly: !!(m.restrictBranch && m.branchId && !owner), twoFactor: !!m.totpEnabled, lastLoginAt: m.lastLoginAt, idleDays: since, neverSignedIn: !m.lastLoginAt, sessions: m.sessions,
      expiresAt: m.expiresAt ? String(m.expiresAt).slice(0, 10) : null, accessHours: m.accessHours || null, blockedNow: m.role === "OWNER" ? null : accessStop(m.expiresAt, m.accessHours), expired: !!m.expiresAt && String(m.expiresAt).slice(0, 10) < td,
      sections: Object.fromEntries(SECTIONS.map((s) => [s.key, { read: s.read ? can(m.role, s.read) : s.write ? can(m.role, s.write) : false, write: s.write ? can(m.role, s.write) : false }])),
      powers: Object.keys(POWERS).filter((k) => can(m.role, k)), limits: d?.limits || [], backdateDays: d?.backdateDays ?? null, posOnly: !!d?.posOnly, amountLimits: owner ? null : m.amountLimits || null,
    };
  });
  const act = rows.filter((r) => r.isActive);
  return {
    sections: SECTIONS.map((s) => ({ key: s.key, ar: s.ar, hasWrite: !!s.write, hasRead: !!s.read })), powers: Object.entries(POWERS).map(([key, ar]) => ({ key, ar })), rows,
    summary: { members: act.length, limit: req.company.maxUsers, admins: act.filter((r) => ["OWNER", "ADMIN"].includes(r.role)).length, without2fa: act.filter((r) => !r.twoFactor).length, idle30: act.filter((r) => r.idleDays !== null && r.idleDays > 30).length,
      never: act.filter((r) => r.neverSignedIn).length, temporary: act.filter((r) => r.expiresAt).length, expired: act.filter((r) => r.expired).length, timed: act.filter((r) => r.accessHours).length },
  };
}));
