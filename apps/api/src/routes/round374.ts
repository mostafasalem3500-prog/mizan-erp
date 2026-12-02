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
