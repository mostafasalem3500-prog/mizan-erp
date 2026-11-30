/**
 * 3.61.0 routes: the roles of an establishment — the built-in ones, and the ones it defines itself (sections read and
 * written, special powers, limits on saved documents, hidden screens, the screen opened after signing in).
 */
import { Router } from "express";
import { db } from "../db/pool";
import { h, bad, conflict } from "../lib/core";
import { authenticate, perm, cid, actor, p, ROLES, POWERS, setCustomRole, customRoleRow } from "../lib/auth";
import { audit } from "./master";

export const rolesRouter = Router();
rolesRouter.use(authenticate);

/** Sections a role reads and writes. `write` is null where the section has a single permission. */
export const SECTIONS: { key: string; ar: string; read: string | null; write: string | null }[] = [
  { key: "dashboard", ar: "لوحة المؤشرات والتنبيهات", read: "dashboard.read", write: null },
  { key: "reports", ar: "التقارير والقوائم المالية", read: "reports.read", write: null },
  { key: "sales", ar: "المبيعات", read: "sales.read", write: "sales.write" },
  { key: "pos", ar: "نقطة البيع", read: null, write: "pos.use" },
  { key: "purchases", ar: "المشتريات", read: "purchases.read", write: "purchases.write" },
  { key: "partners", ar: "العملاء والموردون", read: "partners.read", write: "partners.write" },
  { key: "products", ar: "الأصناف والوصفات", read: "products.read", write: "products.write" },
  { key: "inventory", ar: "المخزون", read: "inventory.read", write: "inventory.write" },
  { key: "payments", ar: "سندات القبض والصرف", read: "payments.read", write: "payments.write" },
  { key: "expenses", ar: "المصروفات", read: "expenses.read", write: "expenses.write" },
  { key: "accounting", ar: "المحاسبة العامة والقيود", read: "accounting.read", write: "accounting.write" },
  { key: "assets", ar: "الأصول الثابتة", read: "assets.read", write: "assets.write" },
  { key: "vat", ar: "الضرائب", read: "vat.read", write: "vat.write" },
  { key: "hr", ar: "الموارد البشرية والرواتب", read: "hr.read", write: "hr.write" },
  { key: "mfg", ar: "التصنيع", read: "mfg.read", write: "mfg.write" },
  { key: "maint", ar: "الصيانة والأسطول", read: "maint.read", write: "maint.write" },
  { key: "settings", ar: "إعدادات المنشأة", read: "settings.read", write: "settings.write" },
  { key: "users", ar: "المستخدمون والأدوار", read: "users.read", write: "users.write" },
];
const LIMITS: Record<string, string> = { "no-delete": "لا يحذف", "no-cancel": "لا يلغي ولا يعكس", "no-edit": "لا يعدّل ما حُفظ" };
const ALL_PERMS = new Set<string>([...SECTIONS.flatMap((s) => [s.read, s.write]).filter(Boolean) as string[], ...Object.keys(POWERS)]);
const OWNER_ONLY = ["settings.write", "users.write"];
const isManager = (req: any) => !!req.auth.superAdmin || ["OWNER", "ADMIN"].includes(req.auth.role || "");

function clean(b: any, req: any) {
  const name = String(b?.name || "").trim().slice(0, 60);
  if (!name) throw bad("اكتب اسم الدور");
  if (Object.values(ROLES).some((r) => r.ar === name)) throw bad("هذا اسم دور جاهز — اختر اسماً آخر");
  const perms = [...new Set((Array.isArray(b.perms) ? b.perms : []).map(String))].filter((x) => ALL_PERMS.has(x as string)) as string[];
  if (!perms.length) throw bad("اختر صلاحية واحدة على الأقل");
  // writing a section implies reading it
  for (const s of SECTIONS) if (s.write && s.read && perms.includes(s.write) && !perms.includes(s.read)) perms.push(s.read);
  if (perms.some((x) => OWNER_ONLY.includes(x)) && req.auth.role !== "OWNER" && !req.auth.superAdmin) throw bad("صلاحية الإعدادات أو المستخدمين يمنحها المالك فقط");
  const limits = [...new Set((Array.isArray(b.limits) ? b.limits : []).map(String))].filter((x) => LIMITS[x as string]) as string[];
  const bd = b.backdateDays === null || b.backdateDays === undefined || b.backdateDays === "" ? null : Math.round(Number(b.backdateDays));
  if (bd !== null && !(bd >= 0 && bd <= 3650)) throw bad("حد الرجوع بالتاريخ بين 0 و3650 يوماً");
  const hidden = [...new Set((Array.isArray(b.hidden) ? b.hidden : []).map(String))].filter((x) => /^(\/[\w\-/?=&.]*|g:[\w-]+)$/.test(x as string) && !["/", "/account", "/companies", "/whats-new"].includes(x as string)).slice(0, 300) as string[];
  const posOnly = !!b.posOnly;
  if (posOnly && !perms.includes("pos.use")) throw bad("«شاشة البيع فقط» تحتاج صلاحية نقطة البيع");
  const landing = posOnly ? "/pos" : b.landing && /^\/[\w\-/?=&.]*$/.test(String(b.landing)) ? String(b.landing).slice(0, 120) : null;
  return { name, description: b.description ? String(b.description).slice(0, 200) : null, perms, limits, backdateDays: bd, hidden, landing, posOnly };
}
const arr = (a: string[]) => `{${a.map((x) => `"${x.replace(/["\\]/g, "")}"`).join(",")}}`;
const shape = (r: any, members = 0) => ({ key: `R:${r.id}`, id: r.id, name: r.name, description: r.description, perms: r.perms || [], limits: r.limits || [], backdateDays: r.backdateDays ?? null, hidden: r.hidden || [], landing: r.landing, posOnly: !!r.posOnly, custom: true, members });

rolesRouter.get("/roles", perm("users.read"), h(async (req) => {
  const rows = await db.rows(`SELECT r.*, (SELECT COUNT(*)::int FROM memberships m WHERE m.company_id=r.company_id AND m.role = 'R:' || r.id::text) members FROM company_roles r WHERE r.company_id=$1 ORDER BY r.name`, [cid(req)]);
  const counts = await db.rows(`SELECT role, COUNT(*)::int c FROM memberships WHERE company_id=$1 GROUP BY role`, [cid(req)]);
  const cm = new Map(counts.map((c: any) => [c.role, c.c]));
  return {
    builtin: Object.entries(ROLES).map(([key, r]) => ({ key, name: r.ar, perms: r.perms, limits: r.limits || [], backdateDays: r.backdateDays ?? null, posOnly: !!r.posOnly, landing: r.landing || null, hidden: [], custom: false, members: cm.get(key) || 0 })),
    custom: rows.map((r: any) => shape(r, r.members)),
    catalogue: { sections: SECTIONS, powers: Object.entries(POWERS).map(([key, ar]) => ({ key, ar })), limits: Object.entries(LIMITS).map(([key, ar]) => ({ key, ar })) },
  };
}));

rolesRouter.post("/roles", perm("users.write"), h(async (req) => {
  if (!isManager(req)) throw bad("تعريف الأدوار للمالك أو مدير النظام");
  const c = clean(req.body, req);
  if ((await db.one(`SELECT COUNT(*)::int c FROM company_roles WHERE company_id=$1`, [cid(req)])).c >= 50) throw bad("حتى 50 دوراً للمنشأة");
  const r = await db.one(`INSERT INTO company_roles (company_id, name, description, perms, limits, backdate_days, hidden, landing, pos_only, created_by) VALUES ($1,$2,$3,$4::text[],$5::text[],$6,$7::text[],$8,$9,$10) RETURNING *`,
    [cid(req), c.name, c.description, arr(c.perms), arr(c.limits), c.backdateDays, arr(c.hidden), c.landing, c.posOnly, actor(req)]).catch((e: any) => { if (e.code === "23505") throw conflict("يوجد دور بهذا الاسم"); throw e; });
  await audit(req, "CREATE", "role", r.id, { name: c.name, perms: c.perms, limits: c.limits });
  return shape(r);
}));

rolesRouter.put("/roles/:id", perm("users.write"), h(async (req) => {
  if (!isManager(req)) throw bad("تعريف الأدوار للمالك أو مدير النظام");
  const cur = await db.one(`SELECT * FROM company_roles WHERE id=$1 AND company_id=$2`, [/^[0-9a-f-]{36}$/i.test(p(req).id) ? p(req).id : null, cid(req)], "الدور غير موجود");
  const c = clean(req.body, req);
  const r = await db.one(`UPDATE company_roles SET name=$2, description=$3, perms=$4::text[], limits=$5::text[], backdate_days=$6, hidden=$7::text[], landing=$8, pos_only=$9, updated_at=now() WHERE id=$1 RETURNING *`,
    [cur.id, c.name, c.description, arr(c.perms), arr(c.limits), c.backdateDays, arr(c.hidden), c.landing, c.posOnly]).catch((e: any) => { if (e.code === "23505") throw conflict("يوجد دور بهذا الاسم"); throw e; });
  setCustomRole(`R:${r.id}`, customRoleRow(r));
  await audit(req, "UPDATE", "role", r.id, { name: c.name, perms: c.perms, limits: c.limits });
  return shape(r);
}));

rolesRouter.delete("/roles/:id", perm("users.write"), h(async (req) => {
  if (!isManager(req)) throw bad("تعريف الأدوار للمالك أو مدير النظام");
  const cur = await db.one(`SELECT * FROM company_roles WHERE id=$1 AND company_id=$2`, [/^[0-9a-f-]{36}$/i.test(p(req).id) ? p(req).id : null, cid(req)], "الدور غير موجود");
  const used = await db.one(`SELECT COUNT(*)::int c FROM memberships WHERE company_id=$1 AND role=$2`, [cid(req), `R:${cur.id}`]);
  if (used.c) throw conflict(`الدور مُسنَد إلى ${used.c} مستخدم — غيّر دورهم أولاً`);
  await db.exec(`DELETE FROM company_roles WHERE id=$1`, [cur.id]);
  setCustomRole(`R:${cur.id}`, null);
  await audit(req, "DELETE", "role", cur.id, { name: cur.name });
  return { ok: true };
}));
