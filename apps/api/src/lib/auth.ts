import { randomBytes } from "crypto";
import jwt from "jsonwebtoken";
import type { Request, Response, NextFunction } from "express";
import { AppError, forbidden } from "./core";
import { db } from "../db/pool";
import { reqCtx } from "./context";
import { applyBranchScope } from "./branchScope";
import { currentDeviceId, deviceMatches, isDesktopLocal } from "./desktopLicense";
import { showcase } from "./showcase";

/**
 * Signs the sign-in tokens. It must be set on every server; when it is missing the server makes a random one for this
 * run (so tokens can never be forged with a publicly known default) — sessions then end at each restart.
 */
export const JWT_SECRET = process.env.JWT_SECRET || (console.warn("[auth] JWT_SECRET is not set: using a random secret for this run — users will be signed out at every restart"), randomBytes(48).toString("hex"));

export interface AuthCtx {
  userId: string;
  userName: string;
  email: string;
  companyId: string | null;
  role: string | null;
  superAdmin: boolean;
  branchId?: string | null;
  lockedBranchId?: string | null;
  /** the sign-in session (user_sessions.id); tokens issued before 3.35 have none */
  sid?: string;
  /** 3.63.0: what the member may post on his own per kind of document ({sales, purchases, expenses, payments}); absent = no limit */
  amountLimits?: Record<string, number> | null;
  /** 3.67.0: a visitor of the demo edition — the showcase establishment, viewing only */
  demo?: boolean;
  /** 3.67.0: why this member may not work in the establishment now (access ended, or outside his hours); only /auth answers him */
  blocked?: string | null;
}

declare global {
  namespace Express {
    interface Request {
      auth: AuthCtx;
      company: any;
    }
  }
}

export type RoleDef = { ar: string; perms: string[]; limits?: string[]; backdateDays?: number | null; hidden?: string[]; landing?: string | null; posOnly?: boolean; custom?: boolean };
/** Special powers, apart from reading and writing a section. «*» (owner, system manager) holds them all. */
export const POWERS: Record<string, string> = {
  "approve.journals": "اعتماد القيود وترحيلها مباشرة عند تفعيل الاعتماد",
  "approve.payments": "اعتماد دفعات سداد الموردين",
  "override.credit": "تجاوز حد ائتمان العميل",
  "close.year": "إقفال السنة المالية",
  "close.force": "قفل فترة مع موانع وإعادة فتح فترة مقفلة",
  "approve.documents": "اعتماد المستندات التي تتجاوز حد مُدخلها",
};
const FIN_WRITE = ["sales.write", "purchases.write", "payments.write", "expenses.write", "accounting.write", "inventory.write", "assets.write", "vat.write", "pos.use", "partners.write", "products.write", "mfg.write", "maint.write"];
export const ROLES: Record<string, RoleDef> = {
  OWNER: { ar: "المالك", perms: ["*"] },
  ADMIN: { ar: "مدير النظام", perms: ["*"] },
  // 3.61.0: runs finance — every section and every special power, without the establishment's settings and users
  CFO: { ar: "المدير المالي", perms: ["*.read", ...FIN_WRITE, "hr.write", ...Object.keys(POWERS)] },
  // heads the accounts: an accountant who also approves journals and payment runs and closes the year
  CHIEF_ACCOUNTANT: { ar: "رئيس الحسابات", perms: ["*.read", ...FIN_WRITE, "approve.journals", "approve.payments", "close.year", "approve.documents"] },
  ACCOUNTANT: {
    ar: "محاسب",
    perms: ["*.read", ...FIN_WRITE, "close.year"],
  },
  // heads an operating department: reads everything, runs sales, purchases, stock and expenses; the ledger stays with accounts
  DEPT_HEAD: { ar: "رئيس قسم", perms: ["*.read", "sales.write", "purchases.write", "expenses.write", "inventory.write", "partners.write", "products.write", "mfg.write", "maint.write", "override.credit", "approve.documents"] },
  // reviews: reads everything and approves or rejects what waits for approval; enters nothing
  REVIEWER: { ar: "مراجع", perms: ["*.read", "approve.journals", "approve.payments", "approve.documents"] },
  // enters documents; may not delete, cancel or change what is saved, nor date entries more than a week back
  DATA_ENTRY: { ar: "مدخل بيانات", perms: ["dashboard.read", "sales.read", "sales.write", "purchases.read", "purchases.write", "expenses.read", "expenses.write", "partners.read", "partners.write", "products.read", "inventory.read", "payments.read"], limits: ["no-delete", "no-cancel", "no-edit"], backdateDays: 7 },
  SALES: { ar: "مندوب مبيعات", perms: ["sales.read", "sales.write", "partners.read", "partners.write", "products.read", "inventory.read", "payments.read", "payments.write", "dashboard.read", "reports.sales"] },
  CASHIER: { ar: "كاشير", perms: ["pos.use", "products.read", "partners.read", "partners.write", "sales.read", "dashboard.read"] },
  // the cashier whose device shows the point of sale and nothing else
  POS_ONLY: { ar: "كاشير — شاشة البيع فقط", perms: ["pos.use", "products.read", "partners.read", "partners.write", "sales.read", "dashboard.read"], posOnly: true, landing: "/pos" },
  STOREKEEPER: { ar: "أمين مستودع", perms: ["products.read", "products.write", "inventory.read", "inventory.write", "purchases.read", "partners.read", "dashboard.read", "mfg.read", "mfg.write", "maint.read"] },
  PRODUCTION: { ar: "مشرف إنتاج", perms: ["mfg.read", "mfg.write", "products.read", "inventory.read", "inventory.write", "purchases.read", "partners.read", "dashboard.read", "maint.read", "maint.write"] },
  // 3.68.0: runs the maintenance department and the fleet — work orders, plans, vehicles; issues spare parts from stock.
  // What it records with a payment account becomes an expense, which stays with those who hold the expenses permission
  MAINTENANCE: { ar: "مشرف الصيانة والأسطول", perms: ["maint.read", "maint.write", "assets.read", "products.read", "inventory.read", "inventory.write", "partners.read", "dashboard.read"] },
  // 3.53.0: keeps the employee files, leave, documents, attendance and prepares/approves payroll; posting the run and
  // paying it stay with accounting and payments
  HR: { ar: "مسؤول الموارد البشرية", perms: ["hr.read", "hr.write", "dashboard.read"] },
  VIEWER: { ar: "مشاهد / مدقق", perms: ["*.read"] },
};
/**
 * 3.67.0 — the visitor of the demo edition. Not a role an establishment can give: it exists only inside a demo token.
 * It reads the operating sections; settings, users and anything that names a person's device stay closed, and
 * `authenticate` refuses every request that is not a read.
 */
export const DEMO_ROLE = "DEMO";
const SYSTEM_ROLES: Record<string, RoleDef> = {
  [DEMO_ROLE]: {
    ar: "زائر نسخة الديمو",
    perms: ["dashboard.read", "reports.read", "accounting.read", "sales.read", "purchases.read", "payments.read", "expenses.read", "inventory.read", "products.read", "partners.read", "assets.read", "vat.read", "hr.read", "mfg.read", "maint.read"],
    hidden: ["/ai", "/account", "/companies", "/network", "/roles", "/approvals", "/my-commission", "/quick", "/settings/users"],
  },
};
export const DEMO_MESSAGE = "نسخة الديمو للاطلاع فقط — لا إضافة ولا تعديل. أنشئ حساباً مجانياً لتجربة الإدخال على منشأتك";
/** What a demo visitor may not even read: sign-in sessions and devices, the system manager's pages, exports of the whole establishment. */
const DEMO_CLOSED = /^\/api\/(auth\/(sessions|security|license)|admin|backup|archive\/pack|network|users|roles|integrations|api-keys|webhooks|ai|digest|audit-logs)(\/|$)/;
/** Roles the establishments defined themselves (key «R:<id>»), loaded when a member holding one signs a request. */
const CUSTOM = new Map<string, RoleDef>();
export const setCustomRole = (key: string, def: RoleDef | null) => { if (def) CUSTOM.set(key, { ...def, custom: true }); else CUSTOM.delete(key); };
export const roleDef = (role: string | null): RoleDef | null => (role ? ROLES[role] || SYSTEM_ROLES[role] || CUSTOM.get(role) || null : null);
export const customRoleRow = (r: any): RoleDef => ({ ar: r.name, perms: r.perms || [], limits: r.limits || [], backdateDays: r.backdateDays ?? null, hidden: r.hidden || [], landing: r.landing || null, posOnly: !!r.posOnly });

export function can(role: string | null, perm: string): boolean {
  const perms = roleDef(role)?.perms || [];
  if (perms.includes("*") || perms.includes(perm)) return true;
  if (perm.endsWith(".read") && perms.includes("*.read")) return true;
  // HR screens were under accounting before 3.53.0: whoever kept them (the accountant) keeps them
  if (perm === "hr.read" && perms.includes("accounting.read")) return true;
  if (perm === "hr.write" && perms.includes("accounting.write")) return true;
  return false;
}
/** Every permission the role effectively holds, for the interface (the server checks each request itself). */
export function effectivePerms(role: string | null): string[] { return roleDef(role)?.perms || []; }

const HM = /^([01]\d|2[0-3]):[0-5]\d$/;
/**
 * 3.67.0 — temporary access and sign-in hours. `expires` is the last day the member may work in the establishment;
 * `hours` = {days:[0..6] (0 = Sunday), from:"08:00", to:"18:00"} in the establishment's time (a range past midnight
 * is allowed). Returns the reason when the member is outside them, else null.
 */
export function accessStop(expires: any, hours: any, at = new Date(Date.now() + 3 * 3600 * 1000)): string | null {
  const td = at.toISOString().slice(0, 10);
  const ex = expires ? String(expires instanceof Date ? expires.toISOString() : expires).slice(0, 10) : null;
  if (ex && ex < td) return `انتهت صلاحية دخولك لهذه المنشأة في ${ex} — راجع مدير النظام`;
  if (hours && typeof hours === "object") {
    if (Array.isArray(hours.days) && hours.days.length && !hours.days.map(Number).includes(at.getUTCDay())) return "الدخول غير مسموح لك في هذا اليوم — راجع مدير النظام";
    const f = String(hours.from || ""), t = String(hours.to || ""), hm = at.toISOString().slice(11, 16);
    if (HM.test(f) && HM.test(t) && f !== t && !(f < t ? hm >= f && hm < t : hm >= f || hm < t)) return `الدخول مسموح لك من ${f} إلى ${t} فقط — راجع مدير النظام`;
  }
  return null;
}

export function signToken(payload: AuthCtx) {
  return jwt.sign(payload, JWT_SECRET, { expiresIn: "12h" });
}
/** A demo visitor's token: the showcase establishment, viewing only, for three hours (the page asks for a new one by itself). */
export function signDemoToken(s: { userId: string; companyId: string }) {
  const ctx: AuthCtx = { userId: s.userId, userName: "زائر نسخة الديمو", email: "", companyId: s.companyId, role: DEMO_ROLE, superAdmin: false, demo: true };
  return jwt.sign(ctx, JWT_SECRET, { expiresIn: "3h" });
}
/** The establishment row as it may leave the server: the establishment's own assistant key stays here. */
export const safeCompany = (c: any) => (c && c.ai && typeof c.ai === "object" && "apiKey" in c.ai ? { ...c, ai: { ...c.ai, apiKey: undefined, hasKey: !!c.ai.apiKey } } : c);

/** Parses the bearer token and loads the active company (tenant) for this request. */
export async function authenticate(req: Request, _res: Response, next: NextFunction) {
  // every router mounted on /api carries this middleware: a request passing through several routers is checked once
  if ((req as any)._authDone) return next();
  try {
    const hdr = req.headers.authorization || "";
    // 3.53.0: the session token is read from the header only — a token in a URL stays in history, proxies and logs
    const token = hdr.startsWith("Bearer ") ? hdr.slice(7) : "";
    if (!token) throw new AppError(401, "يلزم تسجيل الدخول", "UNAUTHENTICATED");
    let payload: AuthCtx;
    try {
      payload = jwt.verify(token, JWT_SECRET) as AuthCtx;
    } catch {
      throw new AppError(401, "انتهت الجلسة، يرجى تسجيل الدخول مجدداً", "UNAUTHENTICATED");
    }
    if (payload.demo) {
      // 3.67.0 — the demo edition: the showcase establishment as it is now, and nothing but reading
      const s = await showcase();
      if (!s || s.companyId !== payload.companyId) throw new AppError(401, "انتهت جلسة نسخة الديمو — افتح الرابط من جديد", "UNAUTHENTICATED");
      if (req.method !== "GET" && req.method !== "HEAD") throw new AppError(403, DEMO_MESSAGE, "DEMO_VIEW");
      if (DEMO_CLOSED.test(String(req.originalUrl || "").split("?")[0])) throw new AppError(403, "هذه الشاشة غير متاحة في نسخة الديمو", "DEMO_VIEW");
      const company = await db.maybe(`SELECT * FROM companies WHERE id=$1`, [s.companyId]);
      if (!company) throw new AppError(401, "انتهت جلسة نسخة الديمو — افتح الرابط من جديد", "UNAUTHENTICATED");
      req.auth = { userId: s.userId, userName: "زائر نسخة الديمو", email: "", companyId: s.companyId, role: DEMO_ROLE, superAdmin: false, demo: true, branchId: null, lockedBranchId: null, amountLimits: null };
      req.company = company;
      (req as any)._authDone = true;
      return reqCtx.run({ userBranchId: null, bodyBranchId: null, lockedBranchId: null }, () => next());
    }
    // a session ended from another device, or a deactivated user, stops at once; older tokens (no session) end when the password changes
    if (payload.sid) {
      const ses = await db.maybe(`SELECT s.revoked_at, s.last_seen_at, u.is_active FROM user_sessions s JOIN users u ON u.id=s.user_id WHERE s.id=$1 AND s.user_id=$2`, [payload.sid, payload.userId]);
      if (!ses || ses.revokedAt) throw new AppError(401, "انتهت هذه الجلسة (سُجّل الخروج منها من جهاز آخر أو تغيّرت كلمة المرور) — سجّل الدخول مجدداً", "UNAUTHENTICATED");
      if (ses.isActive === false) throw new AppError(401, "الحساب موقوف", "UNAUTHENTICATED");
      if (Date.now() - new Date(ses.lastSeenAt).getTime() > 5 * 60000) db.exec(`UPDATE user_sessions SET last_seen_at=now() WHERE id=$1`, [payload.sid]).catch(() => undefined);
    } else {
      const u = await db.maybe(`SELECT password_changed_at, is_active FROM users WHERE id=$1`, [payload.userId]);
      const iat = Number((payload as any).iat || 0) * 1000;
      if (!u || u.isActive === false || (u.passwordChangedAt && new Date(u.passwordChangedAt).getTime() > iat + 1000)) throw new AppError(401, "انتهت الجلسة، يرجى تسجيل الدخول مجدداً", "UNAUTHENTICATED");
    }
    req.auth = { ...payload, branchId: null, lockedBranchId: null };
    if (payload.companyId) {
      // re-validate membership on every request so removed users lose access immediately
      const row = await db.maybe(
        `SELECT c.*, m.role AS member_role, m.branch_id AS member_branch_id, m.restrict_branch AS member_restrict, m.amount_limits AS member_limits, m.expires_at AS member_expires, m.access_hours AS member_hours FROM companies c JOIN memberships m ON m.company_id=c.id
         WHERE c.id=$1 AND m.user_id=$2 AND m.is_active`,
        [payload.companyId, payload.userId],
      );
      if (!row && !payload.superAdmin) throw new AppError(401, "لم تعد عضواً في هذه المنشأة", "UNAUTHENTICATED");
      if (row) {
        req.company = row;
        if (isDesktopLocal()) row._entitlement = await desktopEntitlement(row.id);
        req.auth.role = row.memberRole;
        // 3.67.0: access that ended, or a request outside the member's hours — he can still see who he is and sign out
        const stop = row.memberRole === "OWNER" ? null : accessStop(row.memberExpires, row.memberHours);
        if (stop) { if (!/^\/api\/auth\//.test(String(req.originalUrl || ""))) throw new AppError(403, stop, "ACCESS_BLOCKED"); req.auth.blocked = stop; }
        if (String(row.memberRole).startsWith("R:")) {
          const cr = await db.maybe(`SELECT * FROM company_roles WHERE id=$1 AND company_id=$2`, [/^[0-9a-f-]{36}$/i.test(row.memberRole.slice(2)) ? row.memberRole.slice(2) : null, row.id]);
          setCustomRole(row.memberRole, cr ? customRoleRow(cr) : { ar: "دور محذوف", perms: [] });
        }
        req.auth.amountLimits = ["OWNER", "ADMIN"].includes(row.memberRole) ? null : row.memberLimits || null;
        req.auth.branchId = row.memberBranchId || null;
        req.auth.lockedBranchId = row.memberRestrict && row.memberBranchId && !["OWNER", "ADMIN"].includes(row.memberRole) ? row.memberBranchId : null;
        if (req.auth.lockedBranchId) await applyBranchScope(req, row.id, req.auth.lockedBranchId);
      } else {
        req.company = await db.maybe("SELECT * FROM companies WHERE id=$1", [payload.companyId]);
        req.auth.role = "OWNER";
      }
    }
    const b = req.body && typeof req.body === "object" ? req.body.branchId : null;
    const locked = req.auth.lockedBranchId || null;
    (req as any)._authDone = true;
    reqCtx.run({ userBranchId: req.auth.branchId || null, bodyBranchId: locked || (typeof b === "string" && b ? b : null), lockedBranchId: locked }, () => next());
  } catch (e) {
    next(e);
  }
}

import { trustedNow, DESKTOP_TRIAL_DAYS, desktopEntitlement } from "../services/desktopGuard";
export function subscriptionState(company: any): { active: boolean; readOnly: boolean; daysLeft: number | null; reason?: string } {
  if (!company) return { active: false, readOnly: true, daysLeft: null, reason: "NO_COMPANY" };
  if (company.status === "SUSPENDED") return { active: false, readOnly: true, daysLeft: 0, reason: "SUSPENDED" };
  // desktop: a licence bound to another PC (e.g. the data folder was copied) does not run here
  const dev = currentDeviceId();
  if (dev && company.licensedDevice && !deviceMatches(company.licensedDevice, dev)) return { active: false, readOnly: true, daysLeft: 0, reason: "DEVICE" };
  // desktop: the end date is what the signed keys pay for (not whatever the local database says), and time never runs backwards
  let endsAt: Date | null = company.subscriptionEndsAt ? new Date(company.subscriptionEndsAt) : null;
  if (dev) {
    const ent = company._entitlement as { keys: number; maxEnd: Date | null } | undefined;
    if (company.plan === "TRIAL" || !company.plan) {
      const cap = new Date((company.createdAt ? new Date(company.createdAt).getTime() : trustedNow()) + (DESKTOP_TRIAL_DAYS() + 1) * 86400000);
      endsAt = !endsAt || endsAt > cap ? cap : endsAt;
    } else if (ent) {
      if (!ent.keys || !ent.maxEnd) return { active: false, readOnly: true, daysLeft: 0, reason: "LICENSE" };
      endsAt = !endsAt || endsAt > ent.maxEnd ? ent.maxEnd : endsAt;
    }
  }
  if (!endsAt) return { active: true, readOnly: false, daysLeft: null };
  const days = Math.ceil((endsAt.getTime() - trustedNow()) / 86400000);
  if (days < 0) return { active: false, readOnly: true, daysLeft: days, reason: "EXPIRED" };
  return { active: true, readOnly: false, daysLeft: days };
}

const CANCEL_RE = /\/(cancel|reverse|reverse-return|reopen|unapprove|void|purge)(\/|$)/;
/** What the member's role forbids on saved documents: deleting, cancelling or reversing, changing, and dating entries far back. */
export function limitRefusal(req: Request): string | null {
  const d = roleDef(req.auth.role); if (!d) return null;
  const lim = d.limits || [];
  if (lim.includes("no-delete") && req.method === "DELETE") return "دورك لا يسمح بالحذف";
  if (lim.includes("no-cancel") && req.method !== "GET" && CANCEL_RE.test(req.path)) return "دورك لا يسمح بالإلغاء أو العكس";
  if (lim.includes("no-edit") && (req.method === "PUT" || req.method === "PATCH")) return "دورك لا يسمح بتعديل ما حُفظ";
  if (d.backdateDays !== null && d.backdateDays !== undefined && req.method !== "GET") {
    const dt = req.body && typeof req.body === "object" ? req.body.date : null;
    if (typeof dt === "string" && /^\d{4}-\d{2}-\d{2}$/.test(dt)) {
      const min = new Date(Date.now() - d.backdateDays * 86400000).toISOString().slice(0, 10);
      if (dt < min) return `دورك لا يسمح بتاريخ أقدم من ${d.backdateDays} يوماً`;
    }
  }
  return null;
}

/** Requires a company context + permission. Write permissions also require an active subscription. */
export function perm(p: string, power?: string) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.company) return next(new AppError(400, "اختر المنشأة أولاً", "NO_COMPANY"));
    // `power`: a special power that opens this action to a member without the section's write permission (a reviewer approving)
    if (!can(req.auth.role, p) && !(power && can(req.auth.role, power)) && !req.auth.superAdmin) return next(forbidden());
    if (!p.endsWith(".read") && !req.auth.superAdmin) { const no = limitRefusal(req); if (no) return next(forbidden(no)); }
    if (!p.endsWith(".read")) {
      const s = subscriptionState(req.company);
      if (s.readOnly)
        return next(new AppError(402, s.reason === "SUSPENDED" ? "الحساب موقوف، تواصل مع الإدارة" : s.reason === "LICENSE" ? "لا يوجد مفتاح ترخيص صالح لهذه المنشأة على هذا الجهاز — فعّل مفتاح الترخيص من الإعدادات. النظام في وضع القراءة فقط" : s.reason === "DEVICE" ? "الترخيص مسجَّل لجهاز آخر — النظام في وضع القراءة فقط. اطلب مفتاحاً لهذا الجهاز من مزود النظام" : "انتهى الاشتراك — النظام في وضع القراءة فقط. فعّل مفتاح ترخيص للاستمرار", "SUBSCRIPTION"));
    }
    next();
  };
}

export function superAdmin(req: Request, _res: Response, next: NextFunction) {
  if (!req.auth?.superAdmin) return next(forbidden("هذه الصفحة للمدير العام للنظام فقط"));
  next();
}

export const cid = (req: Request) => req.company.id as string;
export const actor = (req: Request) => req.auth.userName || req.auth.email;

/** route params as plain strings */
export const p = (req: Request) => req.params as unknown as Record<string, string>;
