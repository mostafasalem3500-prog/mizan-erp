/** 3.64.0 routes: card terminals (settings) and the payments sent to them from the point of sale. */
import { Router } from "express";
import { db, tx } from "../db/pool";
import { h } from "../lib/core";
import { authenticate, perm, cid, p, can } from "../lib/auth";
import { audit } from "./master";
import * as s from "../services/terminals";

export const r364 = Router();
r364.use(authenticate);

// the cashier's device needs the list to choose from; the full description is for whoever sets the terminals up
r364.get("/pos/terminals", perm("pos.use"), h(async (req) => ({ terminals: await s.listTerminals(db, cid(req), !!req.auth.superAdmin || can(req.auth.role, "settings.read")), drivers: Object.entries(s.DRIVERS).map(([key, name]) => ({ key, name })), presets: s.PRESETS, cloud: process.env.TERMINAL_CLOUD !== "0" })));
r364.post("/pos/terminals", perm("settings.write"), h(async (req) => { const r = await tx((t) => s.saveTerminal(t, cid(req), req.body || {})); await audit(req, "CREATE", "pos_terminal", r.id, { name: r.name, driver: r.driver }); return r; }));
r364.put("/pos/terminals/:id", perm("settings.write"), h(async (req) => { const r = await tx((t) => s.saveTerminal(t, cid(req), req.body || {}, p(req).id)); await audit(req, "UPDATE", "pos_terminal", r.id, { name: r.name, driver: r.driver }); return r; }));
r364.delete("/pos/terminals/:id", perm("settings.write"), h(async (req) => { const r = await tx((t) => s.deleteTerminal(t, cid(req), p(req).id)); await audit(req, "DELETE", "pos_terminal", p(req).id, {}); return r; }));
r364.post("/pos/terminals/:id/test", perm("settings.write"), h(async (req) => s.startPayment(db, req.auth, { terminalId: p(req).id, amount: req.body?.amount || 1, reference: "TEST" + Date.now().toString(36).toUpperCase() }, true)));

r364.get("/pos/terminal-payments", perm("pos.use"), h(async (req) => s.listPayments(db, cid(req), req.query)));
r364.post("/pos/terminal-payments", perm("pos.use"), h(async (req) => s.startPayment(db, req.auth, req.body || {})));
r364.get("/pos/terminal-payments/:id", perm("pos.use"), h(async (req) => s.getPayment(db, cid(req), p(req).id)));
r364.post("/pos/terminal-payments/:id/result", perm("pos.use"), h(async (req) => s.reportResult(db, req.auth, p(req).id, req.body || {})));
r364.post("/pos/terminal-payments/:id/cancel", perm("pos.use"), h(async (req) => s.cancelPayment(db, req.auth, p(req).id)));
