/** Round 15 routes: report center (multi-filter detailed reports per module) + company readiness checklist. */
import { Router } from "express";
import { db } from "../db/pool";
import { h, AppError } from "../lib/core";
import { authenticate, perm, cid, can } from "../lib/auth";
import { CATALOG, MODULES, runReport, dimensionValues } from "../services/reportcenter";
import { readiness } from "../services/readiness";

export const r15 = Router();
r15.use(authenticate);

r15.get("/reports/catalog", perm("reports.read"), h(async (req) => {
  const locked = !!req.auth.lockedBranchId;
  const role = req.auth.role || "";
  // 3.62.0: by permission, not by the name of the role — roles the establishment defines count too
  const may = (p?: string) => !p || !!req.auth.superAdmin || can(role, p);
  const hr = may("hr.read");
  return { modules: MODULES.filter((m) => !(m.key === "control" && !may("users.read")) && !(locked && ["hr", "assets", "vat", "estore"].includes(m.key)) && !(m.key === "hr" && !hr)), reports: CATALOG.filter((d) => may(d.perm) && !(d.module === "hr" && !hr) && !(locked && (d.companyOnly || ["hr", "assets", "vat", "estore"].includes(d.module)))).map(({ key, module, title, desc, filters, groupBy, chart }) => ({ key, module, title, desc, filters, groupBy, chart })) };
}));
r15.get("/reports/run/:key", perm("reports.read"), h(async (req) => { const def = CATALOG.find((d) => d.key === String(req.params.key)); const need = def?.perm || (def?.module === "hr" ? "hr.read" : null);
  if (need && !req.auth.superAdmin && !can(req.auth.role, need)) throw new AppError(403, "هذا التقرير خارج صلاحيات دورك", "FORBIDDEN");
  if (def?.companyOnly && req.auth.lockedBranchId) throw new AppError(403, "هذا التقرير للمنشأة كلها — حسابك مقيّد بفرع", "FORBIDDEN");
  return runReport(db, cid(req), String(req.params.key), req.query, { lockedBranchId: req.auth.lockedBranchId }); }));
r15.get("/reports/dimension/:key", perm("reports.read"), h(async (req) => dimensionValues(db, cid(req), String(req.params.key))));
r15.get("/readiness", perm("dashboard.read"), h(async (req) => readiness(db, cid(req), req.company)));
