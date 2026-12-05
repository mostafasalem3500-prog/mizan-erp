/**
 * 3.74.0 routes: the customer credit scorecard, the year-end forecast and basket analysis.
 * (The associations' Hijri seasons sit with the association routes.)
 */
import { Router, Request } from "express";
import { db, tx } from "../db/pool";
import { h } from "../lib/core";
import { authenticate, perm, cid } from "../lib/auth";
import { audit } from "./master";
import * as s from "../services/round374";

export const r374 = Router();
r374.use(authenticate);
const q = (req: Request) => req.query as Record<string, string>;

r374.get("/customers/credit-score", perm("sales.read"), h(async (req) => tx((t) => s.creditScorecard(t, cid(req), q(req)))));
r374.post("/customers/credit-score/apply", perm("partners.write"), h(async (req) => {
  const r = await tx((t) => s.applyCreditLimits(t, cid(req), (req.body || {}).items));
  for (const it of r.items) await audit(req, "UPDATE", "partner", it.partnerId, { creditLimit: it.limit, via: "credit-score" });
  return r;
}));
r374.get("/year-end-forecast", perm("reports.read"), h(async (req) => tx((t) => s.yearEndForecast(t, cid(req), q(req)))));
r374.get("/sales/basket", perm("reports.read"), h(async (req) => tx((t) => s.basketAnalysis(t, cid(req), q(req)))));

// 3.74.0: recipes — import from a sheet, copy from another item, and the impact of an ingredient's price
import * as rc from "../services/recipes374";
r374.post("/recipes/import", perm("products.write"), h(async (req) => {
  const body = req.body || {};
  // a preview runs the whole import (costs, checks) and rolls it back
  if (body.dryRun) {
    try { await tx(async (t) => { const r = await rc.importRecipes(t, cid(req), body); throw Object.assign(new Error("__dry_run__"), { result: r }); }); }
    catch (e: any) { if (e.message === "__dry_run__") return { ...e.result, dryRun: true }; throw e; }
  }
  const r = await tx((t) => rc.importRecipes(t, cid(req), body));
  if (r.ok) await audit(req, "UPDATE", "recipe", "import", { dishes: (r.saved || []).length });
  return r;
}));
r374.post("/products/:id/recipe/copy", perm("products.write"), h(async (req) => { const r = await tx((t) => rc.copyRecipe(t, cid(req), String(req.params.id), req.body || {})); await audit(req, "UPDATE", "recipe", String(req.params.id), { copiedFrom: (req.body || {}).fromId, factor: (req.body || {}).factor }); return r; }));
r374.get("/recipes/impact", perm("products.read"), h(async (req) => tx((t) => rc.ingredientImpact(t, cid(req), req.query))));
