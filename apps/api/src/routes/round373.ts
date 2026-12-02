/**
 * 3.73.0 routes: the decision simulator, the supplier scorecard, customers due to buy, and the staff cost forecast.
 * (The associations' donor retention sits with the association routes.)
 */
import { Router, Request } from "express";
import { db, tx } from "../db/pool";
import { h } from "../lib/core";
import { authenticate, perm, cid, actor, p, can } from "../lib/auth";
import { audit } from "./master";
import * as s from "../services/round373";

export const r373 = Router();
r373.use(authenticate);
const q = (req: Request) => req.query as Record<string, string>;

// the decision simulator: a read — the levers come in the query, so a view-only session can try it too
r373.get("/what-if", perm("reports.read"), h(async (req) => tx((t) => s.whatIf(t, cid(req), q(req), q(req)))));
r373.get("/what-if/scenarios", perm("reports.read"), h(async (req) => s.listScenarios(db, cid(req))));
r373.post("/what-if/scenarios", perm("reports.read"), h(async (req) => { const r = await tx((t) => s.saveScenario(t, cid(req), actor(req), req.body || {})); await audit(req, "CREATE", "what_if", r.id, { name: r.name }); return r; }));
r373.delete("/what-if/scenarios/:id", perm("reports.read"), h(async (req) => tx((t) => s.deleteScenario(t, cid(req), p(req).id))));

// the supplier scorecard
r373.get("/suppliers/scorecard", perm("purchases.read"), h(async (req) => tx((t) => s.supplierScorecard(t, cid(req), q(req)))));
r373.get("/suppliers/:id/scorecard", perm("purchases.read"), h(async (req) => tx((t) => s.supplierCard(t, cid(req), p(req).id, q(req)))));

// customers due to buy — a salesman who cannot read the reports sees his own customers only
r373.get("/customers/due", perm("sales.read"), h(async (req) => {
  const query: any = { ...q(req) };
  if (!can(req.auth.role, "reports.read")) {
    const rep = await db.maybe(`SELECT id FROM sales_reps WHERE company_id=$1 AND user_id=$2`, [cid(req), req.auth.userId]);
    query.repId = rep ? rep.id : "00000000-0000-0000-0000-000000000000";
  }
  return tx((t) => s.customersDue(t, cid(req), query));
}));

// the staff cost forecast (pay is personal: HR only)
r373.get("/hr/cost-forecast", perm("hr.read"), h(async (req) => tx((t) => s.staffForecast(t, cid(req), q(req)))));
