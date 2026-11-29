/** 3.63.0 routes: password links (public), approval requests, sales representatives and their commission. */
import { Router } from "express";
import { db, tx } from "../db/pool";
import { h, AppError, bad } from "../lib/core";
import { authenticate, perm, cid, actor, p, can, subscriptionState } from "../lib/auth";
import { audit } from "./master";
import * as s from "../services/round363";
import * as reps from "../services/salesreps";
import * as plans from "../services/commplans";
import { runInvoicePost, runExpense, runPayment } from "./ops";

const origin = (req: any) => (process.env.PUBLIC_URL || `${req.protocol}://${req.get("host")}`).replace(/\/$/, "");

// ── without a session: the forgotten password and the link's own page ──
export const pub363 = Router();
pub363.post("/auth/forgot", h(async (req) => tx((t) => s.forgot(t, origin(req), req.body?.email))));
pub363.get("/auth/reset/:token", h(async (req) => s.tokenInfo(db, String(req.params.token))));
pub363.post("/auth/reset", h(async (req) => { const r = await tx((t) => s.consumeToken(t, String(req.body?.token || ""), String(req.body?.password || ""))); return { ok: true, kind: r.kind, email: r.email }; }));

export const r363 = Router();
r363.use(authenticate);

// ── approval requests ──
r363.get("/approvals", perm("dashboard.read"), h(async (req) => s.listRequests(db, req.auth, String(req.query.status || ""))));
r363.post("/approvals/:id/:action", perm("dashboard.read"), h(async (req) => {
  const action = String(req.params.action);
  if (!["approve", "reject", "cancel"].includes(action)) throw new AppError(404, "المسار غير موجود", "NOT_FOUND");
  const subState = req.company && subscriptionState(req.company);
  if (subState?.readOnly) throw new AppError(402, "الاشتراك غير نشط — النظام للقراءة فقط", "SUBSCRIPTION");
  const r = await tx((t) => s.lockRequest(t, req.auth, p(req).id));
  if (action === "cancel") {
    if (r.requestedBy !== req.auth.userId) throw new AppError(403, "يسحب الطلب من أرسله", "FORBIDDEN");
    return tx((t) => s.closeRequest(t, req.auth, r.id, "CANCELLED", req.body?.note));
  }
  if (!s.mayDecide(req.auth, r)) throw new AppError(403, r.requestedBy === req.auth.userId ? "لا يعتمد الطلب من أرسله" : "هذا المبلغ فوق حد اعتمادك", "FORBIDDEN");
  if (action === "reject") {
    if (!String(req.body?.note || "").trim()) throw bad("اكتب سبب الرفض");
    const out = await tx((t) => s.closeRequest(t, req.auth, r.id, "REJECTED", req.body.note));
    await audit(req, "REJECT", "approval", r.id, { label: r.label, amount: r.amount });
    return out;
  }
  // approve: the document is posted now, in the name of whoever entered it; a failure leaves the request waiting
  let result: any;
  if (r.kind === "EXPENSE") { const e = await runExpense(req, r.payload || {}, r.requestedName); result = { type: "expense", id: e.id, number: e.number }; }
  else if (r.kind === "PAYMENT") { const x = await runPayment(req, r.payload || {}, r.requestedName); result = { type: "payment", id: x.id, number: x.number }; }
  else {
    const d = await db.maybe(`SELECT status, total*COALESCE(exchange_rate,1) amount FROM invoices WHERE id=$1 AND company_id=$2`, [r.entityId, cid(req)]);
    if (!d) { await tx((t) => s.closeRequest(t, req.auth, r.id, "CANCELLED", "حُذف المستند")); throw new AppError(409, "حُذف المستند — أُغلق الطلب", "CONFLICT"); }
    // the draft may have changed since it was sent: the decision is on what it is now
    if (!s.mayDecide(req.auth, { ...r, amount: d.amount })) throw new AppError(403, "عُدّل المستند وصار مبلغه فوق حد اعتمادك", "FORBIDDEN");
    const full = await runInvoicePost(req, r.entityId, r.payload || {}, r.requestedName);
    result = { type: "invoice", id: full.id, number: full.number };
  }
  const out = await tx((t) => s.closeRequest(t, req.auth, r.id, "APPROVED", req.body?.note, result));
  await audit(req, "APPROVE", "approval", r.id, { label: r.label, amount: r.amount, ...result });
  return out;
}));

// ── sales representatives ──
const seesAll = (req: any) => !!req.auth.superAdmin || can(req.auth.role, "reports.read");
/** A representative reads his own statement; the others' need the reports permission. */
async function repAccess(req: any, id: string) {
  if (seesAll(req)) return;
  const mine = await reps.repOfUser(db, cid(req), req.auth.userId);
  if (!mine || mine.id !== id) throw new AppError(403, "تطّلع على حساب المندوب المربوط بمستخدمك فقط", "FORBIDDEN");
}
r363.get("/sales-reps", perm("sales.read"), h(async (req) => reps.listReps(db, cid(req), seesAll(req))));
r363.get("/sales-reps/me", perm("sales.read"), h(async (req) => { const mine = await reps.repOfUser(db, cid(req), req.auth.userId); if (!mine) throw new AppError(404, "مستخدمك غير مربوط بمندوب", "NOT_FOUND"); return reps.repStatement(db, cid(req), mine.id, req.query); }));
r363.post("/sales-reps", perm("accounting.write"), h(async (req) => { const r = await tx((t) => reps.saveRep(t, cid(req), req.body || {})); await audit(req, "CREATE", "sales_rep", r.id, { name: r.name }); return r; }));
r363.post("/sales-reps/assign", perm("partners.write"), h(async (req) => tx((t) => reps.assignCustomers(t, cid(req), req.body?.repId || null, req.body?.partnerIds))));
r363.put("/sales-reps/:id", perm("accounting.write"), h(async (req) => { const r = await tx((t) => reps.saveRep(t, cid(req), req.body || {}, p(req).id)); await audit(req, "UPDATE", "sales_rep", r.id, { name: r.name, commissionPct: r.commissionPct, basis: r.basis }); return r; }));
r363.delete("/sales-reps/:id", perm("accounting.write"), h(async (req) => { const r = await tx((t) => reps.deleteRep(t, cid(req), p(req).id)); await audit(req, "DELETE", "sales_rep", p(req).id, r); return r; }));
r363.get("/sales-reps/:id/statement", perm("sales.read"), h(async (req) => { await repAccess(req, p(req).id); return reps.repStatement(db, cid(req), p(req).id, req.query, seesAll(req) && req.query.planId ? { planId: String(req.query.planId) } : {}); }));
r363.post("/sales-reps/:id/settle", perm("accounting.write"), h(async (req) => { const r = await tx((t) => reps.settleCommission(t, cid(req), actor(req), p(req).id, req.body || {})); await audit(req, "POST", "commission", r.id, { number: r.number, amount: r.amount }); return r; }));
// ── 3.65.0: commission plans ──
r363.get("/commission-plans", perm("reports.read"), h(async (req) => ({ plans: await plans.listPlans(db, cid(req)), measures: Object.entries(plans.MEASURES).map(([key, m]) => ({ key, name: m.ar, money: m.money, scoped: m.lines })), methods: Object.entries(plans.METHODS).map(([key, name]) => ({ key, name })) })));
r363.post("/commission-plans", perm("accounting.write"), h(async (req) => { const r = await tx((t) => plans.savePlan(t, cid(req), req.body || {})); await audit(req, "CREATE", "commission_plan", r.id, { name: r.name }); return r; }));
// what a plan would pay for given figures — nothing is saved; used while a plan is being written
r363.post("/commission-plans/simulate", perm("reports.read"), h(async (req) => {
  const c = plans.cleanPlan({ name: "x", ...(req.body?.plan || {}) }); const v = req.body?.values || {};
  const val = (k: string) => Number(v[k]) || 0;
  return plans.calcPlan({ name: req.body?.plan?.name || "خطة", rules: c.rules, gatePct: c.gatePct, cap: c.cap }, (r) => ({ value: val(r.measure === "UNITS" ? "units" : r.measure === "SALES" ? "sales" : r.measure === "PROFIT" ? "profit" : r.measure === "COLLECTED" ? "collected" : r.measure === "INVOICES" ? "invoices" : "newCustomers") }), val("target"), val("sales"));
}));
r363.put("/commission-plans/:id", perm("accounting.write"), h(async (req) => { const r = await tx((t) => plans.savePlan(t, cid(req), req.body || {}, p(req).id)); await audit(req, "UPDATE", "commission_plan", r.id, { name: r.name }); return r; }));
r363.delete("/commission-plans/:id", perm("accounting.write"), h(async (req) => { const r = await tx((t) => plans.deletePlan(t, cid(req), p(req).id)); await audit(req, "DELETE", "commission_plan", p(req).id, {}); return r; }));
r363.get("/commissions/compare", perm("reports.read"), h(async (req) => reps.comparePlans(db, cid(req), req.query)));
r363.post("/commissions/settle-all", perm("accounting.write"), h(async (req) => { const r = await tx((t) => reps.settleAll(t, cid(req), actor(req), req.body || {})); await audit(req, "POST", "commission", null, { settled: r.settled.length, total: r.total }); return r; }));
r363.post("/sales-reps/from-employees", perm("accounting.write"), h(async (req) => tx((t) => reps.repsFromEmployees(t, cid(req), req.body || {}))));
r363.get("/commissions", perm("reports.read"), h(async (req) => reps.commissionBoard(db, cid(req), req.query)));
r363.post("/commissions/:id/pay", perm("payments.write"), h(async (req) => { const r = await tx((t) => reps.payCommission(t, cid(req), actor(req), p(req).id, req.body || {})); await audit(req, "PAY", "commission", r.id, { number: r.number, amount: r.amount }); return r; }));
r363.post("/commissions/:id/cancel", perm("accounting.write"), h(async (req) => { const r = await tx((t) => reps.cancelCommission(t, cid(req), actor(req), p(req).id)); await audit(req, "CANCEL", "commission", p(req).id, {}); return r; }));
