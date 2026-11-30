/**
 * 3.69.0 routes: customer relationship management (leads, opportunities, the pipeline, its figures, the public lead form),
 * incentive schemes with targets, and the cost and margin of items.
 */
import { Router, Request } from "express";
import { db, tx } from "../db/pool";
import { h, AppError } from "../lib/core";
import { authenticate, perm, cid, actor, p, can } from "../lib/auth";
import { audit } from "./master";
import * as crm from "../services/crm";
import * as inc from "../services/incentives";
import * as cost from "../services/costing";
import { repOfUser } from "../services/salesreps";

export const r369 = Router();
r369.use(authenticate);
const q = (req: Request) => req.query as Record<string, string>;
const who = (req: Request) => ({ name: actor(req), id: req.auth.userId });

// ─────────────────────────── CRM ───────────────────────────
const CR = perm("sales.read"), CW = perm("sales.write");
/** Whoever does not read the reports sees only what is his, when the establishment says so. */
export async function scopeOf(req: Request): Promise<crm.Scope> {
  if (can(req.auth.role, "reports.read")) return null;
  const s = await crm.crmSettings(db, cid(req));
  if (!s.ownOnly) return null;
  return { repId: (await repOfUser(db, cid(req), req.auth.userId))?.id || null };
}
/** A lead or an opportunity reached through the record panel or its files obeys the same limit. */
export async function crmVisible(req: Request, entity: string, id: string) {
  if (entity !== "crm_lead" && entity !== "crm_opp") return;
  const sc = await scopeOf(req); if (!sc) return;
  if (entity === "crm_lead") await crm.getLead(db, cid(req), id, sc); else await crm.getOpp(db, cid(req), id, sc);
}
r369.get("/crm/meta", CR, h(async (req) => ({ sources: crm.SOURCES, leadStatus: crm.LEAD_STATUS, ratings: crm.RATINGS, lostReasons: crm.LOST_REASONS, settings: await crm.crmSettings(db, cid(req)), stages: await tx((t) => crm.listStages(t, cid(req))),
  reps: await db.rows(`SELECT id, name FROM sales_reps WHERE company_id=$1 AND is_active ORDER BY name`, [cid(req)]), own: !!(await scopeOf(req)), myRepId: (await repOfUser(db, cid(req), req.auth.userId))?.id || null })));
r369.put("/crm/settings", perm("settings.write"), h(async (req) => { const r = await tx((t) => crm.saveCrmSettings(t, cid(req), req.body || {})); await audit(req, "UPDATE", "crm_settings", null, { ownOnly: r.ownOnly, form: r.formEnabled }); return r; }));
r369.get("/crm/dashboard", CR, h(async (req) => crm.crmDashboard(db, cid(req), q(req), await scopeOf(req))));
r369.get("/crm/stages", CR, h(async (req) => tx((t) => crm.listStages(t, cid(req)))));
r369.post("/crm/stages", perm("settings.write"), h(async (req) => { const r = await tx((t) => crm.saveStage(t, cid(req), req.body || {})); await audit(req, "CREATE", "crm_stage", r.id, { name: r.name }); return r; }));
r369.put("/crm/stages/order", perm("settings.write"), h(async (req) => tx((t) => crm.reorderStages(t, cid(req), req.body?.ids))));
r369.put("/crm/stages/:id", perm("settings.write"), h(async (req) => { const r = await tx((t) => crm.saveStage(t, cid(req), req.body || {}, p(req).id)); await audit(req, "UPDATE", "crm_stage", r.id, { name: r.name }); return r; }));
r369.delete("/crm/stages/:id", perm("settings.write"), h(async (req) => { const r = await tx((t) => crm.deleteStage(t, cid(req), p(req).id)); await audit(req, "DELETE", "crm_stage", p(req).id, {}); return r; }));

r369.get("/crm/leads", CR, h(async (req) => crm.listLeads(db, cid(req), q(req), await scopeOf(req))));
r369.post("/crm/leads", CW, h(async (req) => { const sc = await scopeOf(req); const r = await tx((t) => crm.saveLead(t, cid(req), actor(req), req.body || {}, undefined, { scope: sc })); await audit(req, "CREATE", "crm_lead", r.id, { number: r.number, name: r.name }); return r; }));
r369.get("/crm/leads/:id", CR, h(async (req) => crm.getLead(db, cid(req), p(req).id, await scopeOf(req))));
r369.put("/crm/leads/:id", CW, h(async (req) => { const sc = await scopeOf(req); const r = await tx((t) => crm.saveLead(t, cid(req), actor(req), req.body || {}, p(req).id, { scope: sc })); await audit(req, "UPDATE", "crm_lead", r.id, {}); return r; }));
r369.post("/crm/leads/:id/status", CW, h(async (req) => { const sc = await scopeOf(req); const r = await tx((t) => crm.setLeadStatus(t, cid(req), p(req).id, req.body || {}, sc)); await audit(req, "UPDATE", "crm_lead", r.id, { status: r.status }); return r; }));
r369.post("/crm/leads/:id/convert", CW, h(async (req) => { const sc = await scopeOf(req); const r = await tx((t) => crm.convertLead(t, cid(req), actor(req), p(req).id, req.body || {}, sc)); await audit(req, "CONVERT", "crm_lead", p(req).id, { opportunity: r.opportunity?.number || null, partner: r.lead.partnerName }); return r; }));
r369.delete("/crm/leads/:id", CW, h(async (req) => { const sc = await scopeOf(req); const r = await tx((t) => crm.deleteLead(t, cid(req), p(req).id, sc)); await audit(req, "DELETE", "crm_lead", p(req).id, {}); return r; }));

r369.get("/crm/board", CR, h(async (req) => tx(async (t) => crm.board(t, cid(req), q(req), await scopeOf(req)))));
r369.get("/crm/opportunities", CR, h(async (req) => crm.listOpps(db, cid(req), q(req), await scopeOf(req))));
r369.post("/crm/opportunities", CW, h(async (req) => { const sc = await scopeOf(req); const r = await tx((t) => crm.saveOpp(t, cid(req), actor(req), req.body || {}, undefined, { scope: sc })); await audit(req, "CREATE", "crm_opp", r.id, { number: r.number, title: r.title }); return r; }));
r369.get("/crm/opportunities/:id", CR, h(async (req) => crm.getOpp(db, cid(req), p(req).id, await scopeOf(req))));
r369.put("/crm/opportunities/:id", CW, h(async (req) => { const sc = await scopeOf(req); const r = await tx((t) => crm.saveOpp(t, cid(req), actor(req), req.body || {}, p(req).id, { scope: sc })); await audit(req, "UPDATE", "crm_opp", r.id, {}); return r; }));
r369.post("/crm/opportunities/:id/move", CW, h(async (req) => { const sc = await scopeOf(req); const r = await tx((t) => crm.moveOpp(t, cid(req), actor(req), p(req).id, req.body || {}, sc)); await audit(req, "MOVE", "crm_opp", r.id, { stage: r.stageName, status: r.status }); return r; }));
r369.post("/crm/opportunities/:id/reopen", CW, h(async (req) => { const sc = await scopeOf(req); const r = await tx((t) => crm.reopenOpp(t, cid(req), actor(req), p(req).id, sc)); await audit(req, "REOPEN", "crm_opp", r.id, {}); return r; }));
r369.delete("/crm/opportunities/:id", CW, h(async (req) => { const sc = await scopeOf(req); const r = await tx((t) => crm.deleteOpp(t, cid(req), p(req).id, sc)); await audit(req, "DELETE", "crm_opp", p(req).id, {}); return r; }));
r369.get("/crm/partners/:id", CR, h(async (req) => crm.partnerCrm(db, cid(req), p(req).id, await scopeOf(req))));

// ─────────────────────────── incentive schemes ───────────────────────────
const IR = perm("hr.read"), IW = perm("hr.write");
r369.get("/incentives", IR, h(async (req) => ({ schemes: await inc.listSchemes(db, cid(req)), sources: inc.KPI_SOURCES, periods: inc.PERIODS, bases: inc.BASES })));
r369.get("/incentives/board", IR, h(async (req) => inc.board(db, cid(req), { date: q(req).date })));
r369.get("/incentives/runs", IR, h(async (req) => inc.listRuns(db, cid(req), q(req))));
r369.get("/incentives/runs/:id", IR, h(async (req) => inc.getRun(db, cid(req), p(req).id)));
r369.put("/incentives/runs/:id", IW, h(async (req) => { const r = await tx((t) => inc.updateRun(t, cid(req), p(req).id, req.body || {})); await audit(req, "UPDATE", "incentive_run", r.id, { total: r.total }); return r; }));
r369.post("/incentives/runs/:id/approve", IW, h(async (req) => { const r = await tx((t) => inc.approveRun(t, cid(req), who(req), p(req).id)); await audit(req, "APPROVE", "incentive_run", r.id, { number: r.number, total: r.total }); return r; }));
r369.post("/incentives/runs/:id/unapprove", IW, h(async (req) => tx((t) => inc.approveRun(t, cid(req), who(req), p(req).id, true))));
r369.post("/incentives/runs/:id/pay", IW, h(async (req) => {
  // accruing by a journal is an entry in the books: it takes the accounting permission too
  if (req.body?.via !== "PAYROLL" && !can(req.auth.role, "accounting.write")) throw new AppError(403, "ترحيل استحقاق الحوافز قيد محاسبي ويحتاج صلاحية المحاسبة — أو اصرفها مع الرواتب", "FORBIDDEN");
  const r = await tx((t) => inc.payRun(t, cid(req), actor(req), p(req).id, req.body || {})); await audit(req, "POST", "incentive_run", r.id, { number: r.number, via: r.status, total: r.total }); return r; }));
r369.post("/incentives/runs/:id/settle", perm("payments.write"), h(async (req) => { const r = await tx((t) => inc.settleRun(t, cid(req), actor(req), p(req).id, req.body || {})); await audit(req, "PAY", "incentive_run", r.id, { number: r.number, total: r.total }); return r; }));
r369.post("/incentives/runs/:id/cancel", IW, h(async (req) => {
  const cur = await inc.getRun(db, cid(req), p(req).id);
  if ((cur.entryId || cur.payEntryId) && !can(req.auth.role, "accounting.write")) throw new AppError(403, "إلغاء تسوية مرحّلة يعكس قيدها ويحتاج صلاحية المحاسبة", "FORBIDDEN");
  const r = await tx((t) => inc.cancelRun(t, cid(req), actor(req), p(req).id)); await audit(req, "CANCEL", "incentive_run", r.id, { number: r.number }); return r; }));
r369.post("/incentives", IW, h(async (req) => { const r = await tx((t) => inc.saveScheme(t, cid(req), req.body || {})); await audit(req, "CREATE", "incentive_scheme", r.id, { name: r.name }); return r; }));
r369.get("/incentives/:id", IR, h(async (req) => inc.getScheme(db, cid(req), p(req).id)));
r369.put("/incentives/:id", IW, h(async (req) => { const r = await tx((t) => inc.saveScheme(t, cid(req), req.body || {}, p(req).id)); await audit(req, "UPDATE", "incentive_scheme", r.id, { name: r.name }); return r; }));
r369.delete("/incentives/:id", IW, h(async (req) => { const r = await tx((t) => inc.deleteScheme(t, cid(req), p(req).id)); await audit(req, "DELETE", "incentive_scheme", p(req).id, r); return r; }));
r369.put("/incentives/:id/members", IW, h(async (req) => { const r = await tx((t) => inc.setMembers(t, cid(req), p(req).id, req.body || {})); await audit(req, "UPDATE", "incentive_scheme", p(req).id, { members: r.members.filter((m) => m.isActive).length }); return r; }));
r369.get("/incentives/:id/preview", IR, h(async (req) => inc.preview(db, cid(req), p(req).id, q(req))));
r369.put("/incentives/:id/targets", IW, h(async (req) => { const r = await tx((t) => inc.saveTargets(t, cid(req), p(req).id, req.body || {})); await audit(req, "UPDATE", "incentive_targets", p(req).id, { saved: r.saved, period: r.period.from }); return r; }));
r369.post("/incentives/:id/targets/copy", IW, h(async (req) => tx((t) => inc.copyTargets(t, cid(req), p(req).id, req.body || {}))));
r369.post("/incentives/:id/targets/spread", IW, h(async (req) => tx((t) => inc.spreadTargets(t, cid(req), p(req).id, req.body || {}))));
r369.post("/incentives/:id/runs", IW, h(async (req) => { const r = await tx((t) => inc.createRun(t, cid(req), who(req), p(req).id, req.body || {})); await audit(req, "CREATE", "incentive_run", r.id, { number: r.number, total: r.total }); return r; }));
/** What the signed-in user stands at in his schemes — his own figures only. */
r369.get("/my-targets", perm("dashboard.read"), h(async (req) => inc.myTargets(db, cid(req), req.auth.userId)));

// ─────────────────────────── cost and margin of items ───────────────────────────
r369.get("/costs", perm("reports.read"), h(async (req) => cost.itemCosts(db, cid(req), q(req))));
r369.get("/costs/settings", perm("reports.read"), h(async (req) => cost.costSettings(db, cid(req))));
r369.put("/costs/settings", perm("settings.write"), h(async (req) => { const r = await tx((t) => cost.saveCostSettings(t, cid(req), req.body || {})); await audit(req, "UPDATE", "cost_settings", null, r); return r; }));
r369.get("/costs/items/:id", perm("reports.read"), h(async (req) => cost.costHistory(db, cid(req), p(req).id)));
r369.post("/costs/prices", perm("products.write"), h(async (req) => { const r = await tx((t) => cost.applyPrices(t, cid(req), req.body || {})); await audit(req, "UPDATE", "product_prices", null, { updated: r.updated, changes: r.changes.slice(0, 30) }); return r; }));

// ─────────────────────────── the public lead form (no sign-in) ───────────────────────────
export const pub369 = Router();
const hits = new Map<string, number[]>();
const WINDOW = 10 * 60 * 1000;
function limited(ip: string, max: number) {
  const now = Date.now(); const list = (hits.get(ip) || []).filter((x) => now - x < WINDOW);
  if (list.length >= max) return true;
  list.push(now); hits.set(ip, list);
  if (hits.size > 5000) for (const [k, v] of hits) if (!v.some((x) => now - x < WINDOW)) hits.delete(k);
  return false;
}
pub369.get("/lead/:token", h(async (req) => { const i = await crm.publicLeadInfo(db, p(req).token); if (!i) throw new AppError(404, "النموذج غير متاح", "NOT_FOUND"); return { company: i.company, title: i.title }; }));
pub369.post("/lead/:token", h(async (req) => {
  if (limited(String(req.ip || ""), 30)) throw new AppError(429, "محاولات كثيرة — حاول بعد قليل", "RATE_LIMIT");
  return tx((t) => crm.publicLead(t, p(req).token, req.body || {}));
}));
