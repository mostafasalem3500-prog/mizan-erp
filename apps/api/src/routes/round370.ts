/**
 * 3.70.0 routes: contracting (contracts, bill of quantities, variations, progress certificates, advance, retention),
 * purchase requisitions with supplier quote comparison, foreign-currency revaluation, impairment reversal and partial
 * disposal of fixed assets, work shifts, and rental damages.
 */
import { Router, Request } from "express";
import { db, tx } from "../db/pool";
import { h, AppError, num } from "../lib/core";
import { authenticate, perm, cid, actor, p, can } from "../lib/auth";
import { audit } from "./master";
import * as ct from "../services/contracting";
import * as pr from "../services/purchasereq";
import * as fx from "../services/fxreval";
import * as fa from "../services/assets";
import * as sh from "../services/hrshifts";
import * as rn from "../services/rentals";

export const r370 = Router();
r370.use(authenticate);
const q = (req: Request) => req.query as Record<string, string>;
const deny = (msg = "لا تملك صلاحية هذا الإجراء") => { throw new AppError(403, msg); };

// ─────────────────────────── contracting ───────────────────────────
/** A contract with the owner is sales; a subcontractor's is purchases. */
const sidePerm = (side: string, write: boolean) => `${side === "SUBCONTRACT" ? "purchases" : "sales"}.${write ? "write" : "read"}`;
const canSide = (req: Request, side: string, write = false) => can(req.auth.role, sidePerm(side, write));
const anyRead = (req: Request) => canSide(req, "CLIENT") || canSide(req, "SUBCONTRACT");
async function contractSide(C: string, id: string, via: "contract" | "variation" | "certificate") {
  const sql = via === "contract" ? `SELECT side FROM proj_contracts WHERE id=$1 AND company_id=$2` : via === "variation" ? `SELECT c.side FROM proj_variations v JOIN proj_contracts c ON c.id=v.contract_id WHERE v.id=$1 AND v.company_id=$2` : `SELECT c.side FROM proj_certificates x JOIN proj_contracts c ON c.id=x.contract_id WHERE x.id=$1 AND x.company_id=$2`;
  const r = /^[0-9a-f-]{36}$/i.test(id) ? await db.maybe(sql, [id, C]) : null;
  if (!r) throw new AppError(404, "غير موجود");
  return r.side as string;
}
/** a manager may post over the customer's credit limit, as with invoices (the audit log keeps it) */
const overCredit = (req: Request) => !!req.body?.overrideCreditLimit && (can(req.auth.role, "override.credit") || !!(req as any).auth.superAdmin);
const guard = async (req: Request, via: "contract" | "variation" | "certificate", write: boolean) => { if (!canSide(req, await contractSide(cid(req), p(req).id, via), write)) deny(); };

r370.get("/contracts", h(async (req) => {
  if (!anyRead(req)) deny();
  const side = !canSide(req, "CLIENT") ? "SUBCONTRACT" : !canSide(req, "SUBCONTRACT") ? "CLIENT" : q(req).side;
  return { ...(await ct.listContracts(db, cid(req), { ...q(req), side })), sides: ct.SIDES, canClient: canSide(req, "CLIENT"), canSub: canSide(req, "SUBCONTRACT") };
}));
r370.get("/contracts/:id", h(async (req) => { await guard(req, "contract", false); return ct.getContract(db, cid(req), p(req).id); }));
r370.post("/contracts", h(async (req) => { if (!canSide(req, req.body?.side || "CLIENT", true)) deny(); const r = await tx((t) => ct.saveContract(t, cid(req), actor(req), req.body || {})); await audit(req, "CREATE", "contract", r.id, { number: r.number }); return r; }));
r370.put("/contracts/:id", h(async (req) => { await guard(req, "contract", true); const r = await tx((t) => ct.saveContract(t, cid(req), actor(req), req.body || {}, p(req).id)); await audit(req, "UPDATE", "contract", r.id, { number: r.number }); return r; }));
r370.delete("/contracts/:id", h(async (req) => { await guard(req, "contract", true); await tx((t) => ct.deleteContract(t, cid(req), p(req).id)); await audit(req, "DELETE", "contract", p(req).id, {}); return { ok: true }; }));
r370.post("/contracts/:id/activate", h(async (req) => { await guard(req, "contract", true); const r = await tx((t) => ct.activateContract(t, cid(req), p(req).id)); await audit(req, "ACTIVATE", "contract", r.id, { number: r.number, value: r.value }); return r; }));
r370.post("/contracts/:id/status", h(async (req) => { await guard(req, "contract", true); const r = await tx((t) => ct.setContractStatus(t, cid(req), p(req).id, String(req.body?.status || ""))); await audit(req, "STATUS", "contract", r.id, { status: r.status }); return r; }));
r370.post("/contracts/:id/advance", h(async (req) => { await guard(req, "contract", true); const r = await tx((t) => ct.advanceInvoice(t, req.company, actor(req), p(req).id, { ...(req.body || {}), overrideCreditLimit: overCredit(req) })); await audit(req, "ADVANCE", "contract", r.id, { amount: r.advance.net }); return r; }));
r370.post("/contracts/:id/variations", h(async (req) => { await guard(req, "contract", true); return tx((t) => ct.saveVariation(t, cid(req), actor(req), p(req).id, req.body || {})); }));
r370.put("/contracts/:id/variations/:vid", h(async (req) => { await guard(req, "contract", true); return tx((t) => ct.saveVariation(t, cid(req), actor(req), p(req).id, req.body || {}, String(req.params.vid))); }));
r370.post("/contract-variations/:id/approve", h(async (req) => { await guard(req, "variation", true); const r = await tx((t) => ct.decideVariation(t, cid(req), actor(req), p(req).id, true)); await audit(req, "APPROVE", "contract_variation", p(req).id, { contract: r.number }); return r; }));
r370.post("/contract-variations/:id/reject", h(async (req) => { await guard(req, "variation", true); const r = await tx((t) => ct.decideVariation(t, cid(req), actor(req), p(req).id, false)); await audit(req, "REJECT", "contract_variation", p(req).id, { contract: r.number }); return r; }));
r370.delete("/contract-variations/:id", h(async (req) => { await guard(req, "variation", true); return tx((t) => ct.deleteVariation(t, cid(req), p(req).id)); }));
r370.post("/contracts/:id/certificates", h(async (req) => { await guard(req, "contract", true); return tx((t) => ct.saveCertificate(t, cid(req), actor(req), p(req).id, req.body || {})); }));
r370.get("/contract-certificates/:id", h(async (req) => { await guard(req, "certificate", false); return ct.getCertificate(db, cid(req), p(req).id); }));
r370.put("/contract-certificates/:id", h(async (req) => { await guard(req, "certificate", true); const c = await ct.getCertificate(db, cid(req), p(req).id); return tx((t) => ct.saveCertificate(t, cid(req), actor(req), c.contractId, req.body || {}, c.id)); }));
r370.delete("/contract-certificates/:id", h(async (req) => { await guard(req, "certificate", true); await tx((t) => ct.deleteCertificate(t, cid(req), p(req).id)); return { ok: true }; }));
r370.post("/contract-certificates/:id/post", h(async (req) => { await guard(req, "certificate", true); const r = await tx((t) => ct.postCertificate(t, req.company, actor(req), p(req).id, { overrideCreditLimit: overCredit(req) })); await audit(req, "POST", "contract_certificate", r.id, { number: r.number, work: r.workValue, retention: r.retention, recovery: r.recoveryNet }); return r; }));
// 3.71.0: the last posted certificate cancelled by a credit note on its invoice and a debit note giving back the recovery
r370.post("/contract-certificates/:id/cancel", h(async (req) => { await guard(req, "certificate", true); const r = await tx((t) => ct.cancelCertificate(t, req.company, actor(req), p(req).id, req.body || {})); await audit(req, "CANCEL", "contract_certificate", r.id, { number: r.number, reason: r.cancelReason }); return r; }));
r370.post("/contracts/:id/retention/release", h(async (req) => {
  await guard(req, "contract", true); if (!can(req.auth.role, "payments.write")) deny("تحصيل المحتجزات أو صرفها يحتاج صلاحية السندات");
  const r = await tx((t) => ct.releaseRetention(t, cid(req), actor(req), p(req).id, req.body || {})); await audit(req, "RETENTION_RELEASE", "contract", r.id, { amount: num(req.body?.amount) }); return r;
}));

// ─────────────────────────── purchase requisitions ───────────────────────────
const PR = perm("purchases.read"), PW = perm("purchases.write");
const who = (req: Request) => ({ name: actor(req), id: req.auth.userId, isAdmin: ["OWNER", "ADMIN"].includes(String(req.auth.role)) });
r370.get("/purchase-requests", PR, h(async (req) => ({ ...(await pr.listRequests(db, cid(req), q(req), q(req).mine === "1" ? req.auth.userId : null)), statuses: pr.STATUS_AR, priorities: pr.PRIORITY_AR, canApprove: can(req.auth.role, "purchases.write") })));
r370.get("/purchase-requests/:id", PR, h(async (req) => pr.getRequest(db, cid(req), p(req).id)));
r370.get("/purchase-requests/:id/compare", PR, h(async (req) => pr.compare(db, cid(req), p(req).id)));
r370.post("/purchase-requests", PR, h(async (req) => { const r = await tx((t) => pr.saveRequest(t, cid(req), who(req), req.body || {})); await audit(req, "CREATE", "purchase_request", r.id, { number: r.number }); return r; }));
r370.put("/purchase-requests/:id", PR, h(async (req) => tx((t) => pr.saveRequest(t, cid(req), who(req), req.body || {}, p(req).id))));
r370.post("/purchase-requests/:id/submit", PR, h(async (req) => tx((t) => pr.submitRequest(t, cid(req), p(req).id))));
r370.post("/purchase-requests/:id/approve", PW, h(async (req) => { const r = await tx((t) => pr.decideRequest(t, cid(req), who(req), p(req).id, true, req.body?.note)); await audit(req, "APPROVE", "purchase_request", r.id, { number: r.number }); return r; }));
r370.post("/purchase-requests/:id/reject", PW, h(async (req) => { const r = await tx((t) => pr.decideRequest(t, cid(req), who(req), p(req).id, false, req.body?.note)); await audit(req, "REJECT", "purchase_request", r.id, { number: r.number }); return r; }));
r370.post("/purchase-requests/:id/cancel", PR, h(async (req) => tx((t) => pr.cancelRequest(t, cid(req), p(req).id))));
r370.post("/purchase-requests/:id/rfq", PW, h(async (req) => { const r = await tx((t) => pr.sendRfq(t, req.company, actor(req), p(req).id, req.body?.supplierIds)); await audit(req, "RFQ", "purchase_request", r.id, { number: r.number, made: r.made }); return r; }));
r370.put("/purchase-requests/:id/quotes/:qid", PW, h(async (req) => tx((t) => pr.saveQuote(t, req.company, actor(req), p(req).id, String(req.params.qid), req.body || {}))));
r370.post("/purchase-requests/:id/award", PW, h(async (req) => { const r = await tx((t) => pr.award(t, req.company, actor(req), p(req).id, req.body || {})); await audit(req, "AWARD", "purchase_request", r.id, { number: r.number, orders: r.orders.map((o: any) => o.number) }); return r; }));

// ─────────────────────────── foreign-currency revaluation ───────────────────────────
r370.get("/fx-revaluation/preview", perm("accounting.read"), h(async (req) => fx.preview(db, cid(req), q(req).date || new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10))));
r370.get("/fx-revaluations", perm("accounting.read"), h(async (req) => tx((t) => fx.listRuns(t, cid(req)))));
r370.get("/fx-revaluations/:id", perm("accounting.read"), h(async (req) => fx.getRun(db, cid(req), p(req).id)));
r370.post("/fx-revaluations", perm("accounting.write"), h(async (req) => { const r = await tx((t) => fx.postRevaluation(t, cid(req), actor(req), req.body || {})); await audit(req, "FX_REVALUE", "fx_revaluation", r.id, { date: r.date, net: r.net }); return r; }));
r370.post("/fx-revaluations/:id/cancel", perm("accounting.write"), h(async (req) => { const r = await tx((t) => fx.cancelRun(t, cid(req), actor(req), p(req).id)); await audit(req, "CANCEL", "fx_revaluation", r.id, { date: r.date }); return r; }));

// ─────────────────────────── fixed assets ───────────────────────────
r370.post("/assets/:id/impairment-reversal", perm("assets.write"), h(async (req) => { const r = await tx((t) => fa.reverseImpairment(t, cid(req), actor(req), p(req).id, req.body || {})); await audit(req, "IMPAIR_REVERSE", "asset", p(req).id, { amount: num(req.body?.amount) }); return r; }));
r370.post("/assets/:id/partial-dispose", perm("assets.write"), h(async (req) => { const r = await tx((t) => fa.partialDispose(t, cid(req), actor(req), p(req).id, req.body || {})); await audit(req, "PARTIAL_DISPOSE", "asset", p(req).id, { costOut: r.costOut, proceeds: r.proceeds }); return r; }));

// ─────────────────────────── work shifts ───────────────────────────
r370.get("/hr/shifts", perm("hr.read"), h(async (req) => sh.listShifts(db, cid(req))));
r370.post("/hr/shifts", perm("hr.write"), h(async (req) => { const r = await tx((t) => sh.saveShift(t, cid(req), req.body || {})); await audit(req, "CREATE", "hr_shift", r.id, { name: r.name }); return r; }));
r370.put("/hr/shifts/:id", perm("hr.write"), h(async (req) => tx((t) => sh.saveShift(t, cid(req), req.body || {}, p(req).id))));
r370.delete("/hr/shifts/:id", perm("hr.write"), h(async (req) => { await tx((t) => sh.deleteShift(t, cid(req), p(req).id)); await audit(req, "DELETE", "hr_shift", p(req).id, {}); return { ok: true }; }));
r370.post("/hr/shifts/rotation", perm("hr.write"), h(async (req) => { const r = await tx((t) => sh.setRotation(t, cid(req), req.body || {})); await audit(req, "UPDATE", "hr_shift", null, { rotation: req.body?.shifts, employees: req.body?.employeeIds?.length }); return r; }));
r370.post("/hr/shifts/assign", perm("hr.write"), h(async (req) => tx((t) => sh.assignShift(t, cid(req), req.body?.shiftId || null, req.body?.employeeIds))));

// ─────────────────────────── rentals ───────────────────────────
r370.post("/rentals/contracts/:id/charge-damages", perm("sales.write"), h(async (req) => { const r = await tx((t) => rn.chargeDamages(t, req.company, actor(req), p(req).id, req.body || {})); await audit(req, "CHARGE_DAMAGES", "rental_contract", r.id, { number: r.number }); return r; }));
