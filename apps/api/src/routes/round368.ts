/**
 * 3.68.0 routes: fixed assets by policy (classes, methods, schedule, additions, changes of estimate, impairment,
 * disposal, the movement report and the register's check), warehouse settings, the maintenance department and the fleet.
 */
import { Router, Request } from "express";
import { db, tx } from "../db/pool";
import { h, AppError, isDate, today, num } from "../lib/core";
import { authenticate, perm, cid, actor, p, can } from "../lib/auth";
import { audit } from "./master";
import * as fa from "../services/assets";
import * as wh from "../services/whsettings";
import * as mt from "../services/maintenance";
import * as fl from "../services/fleet";

export const r368 = Router();
r368.use(authenticate);
const q = (req: Request) => req.query as Record<string, string>;
/** Money leaving an account from these screens is an expense like any other: it takes the expenses permission too. */
const posts = (req: Request, what: string) => { if (!can(req.auth.role, "expenses.write")) throw new AppError(403, `${what} يُقيَّد مصروفاً ويحتاج صلاحية المصروفات — سجّله بلا حساب دفع، أو اطلب من المحاسب قيده`, "FORBIDDEN"); };

// ─────────────────────────── fixed assets ───────────────────────────
const AR = perm("assets.read"), AW = perm("assets.write");
r368.get("/assets", AR, h(async (req) => fa.listAssets(db, cid(req))));
r368.get("/assets/policy", AR, h(async (req) => ({ policy: await fa.getPolicy(db, cid(req)), methods: fa.METHODS, conventions: fa.CONVENTIONS, disposalMonth: fa.DISPOSAL_MONTH, categories: await tx((t) => fa.listCategories(t, cid(req))) })));
r368.put("/assets/policy", perm("settings.write"), h(async (req) => { const r = await tx((t) => fa.savePolicy(t, cid(req), req.body || {})); await audit(req, "UPDATE", "asset_policy", null, r); return r; }));
r368.get("/assets/categories", AR, h(async (req) => tx((t) => fa.listCategories(t, cid(req)))));
r368.post("/assets/categories", AW, h(async (req) => { const r = await tx((t) => fa.saveCategory(t, cid(req), req.body || {})); await audit(req, "CREATE", "asset_category", r.id, { name: r.name }); return r; }));
r368.put("/assets/categories/:id", AW, h(async (req) => { const r = await tx((t) => fa.saveCategory(t, cid(req), req.body || {}, p(req).id)); await audit(req, "UPDATE", "asset_category", p(req).id, { name: r.name }); return r; }));
r368.delete("/assets/categories/:id", AW, h(async (req) => { const r = await tx((t) => fa.deleteCategory(t, cid(req), p(req).id)); await audit(req, "DELETE", "asset_category", p(req).id, {}); return r; }));
r368.post("/assets/preview", AR, h(async (req) => fa.previewAsset(db, cid(req), req.body || {})));
r368.get("/assets/movement", AR, h(async (req) => { const to = isDate(q(req).to) ? q(req).to : today(); return fa.assetMovement(db, cid(req), isDate(q(req).from) ? q(req).from : `${to.slice(0, 4)}-01-01`, to); }));
r368.get("/assets/verify", AR, h(async (req) => fa.verifyAssets(db, cid(req))));
r368.post("/assets", AW, h(async (req) => { const a = await tx((t) => fa.createAsset(t, cid(req), actor(req), req.body)); await audit(req, "CREATE", "asset", a.id, { code: a.code }); return a; }));
r368.post("/assets/depreciate", AW, h(async (req) => { const r = await tx((t) => fa.runDepreciation(t, cid(req), actor(req), req.body?.through || today())); await audit(req, "DEPRECIATE", "asset", null, { count: r.length }); return r; }));
r368.get("/assets/:id", AR, h(async (req) => fa.assetDetail(db, cid(req), p(req).id)));
r368.put("/assets/:id", AW, h(async (req) => { const r = await tx((t) => fa.updateAsset(t, cid(req), p(req).id, req.body || {})); await audit(req, "UPDATE", "asset", p(req).id, {}); return r; }));
r368.post("/assets/:id/dispose", AW, h(async (req) => { const b = req.body || {}; const r = await tx((t) => fa.disposeAsset(t, cid(req), actor(req), p(req).id, b.date || today(), num(b.proceeds), b.accountId, { vatAmount: num(b.vatAmount), partnerId: b.partnerId || null, note: b.note })); await audit(req, "DISPOSE", "asset", p(req).id, { proceeds: r.proceeds, gainLoss: r.gainLoss }); return r; }));
r368.post("/assets/:id/additions", AW, h(async (req) => { const r = await tx((t) => fa.addAddition(t, cid(req), actor(req), p(req).id, req.body || {})); await audit(req, "ADDITION", "asset", p(req).id, { amount: num(req.body?.amount) }); return r; }));
r368.post("/assets/:id/estimate", AW, h(async (req) => { const r = await tx((t) => fa.changeEstimate(t, cid(req), actor(req), p(req).id, req.body || {})); await audit(req, "ESTIMATE", "asset", p(req).id, {}); return r; }));
r368.post("/assets/:id/impairment", AW, h(async (req) => { const r = await tx((t) => fa.impairAsset(t, cid(req), actor(req), p(req).id, req.body || {})); await audit(req, "IMPAIR", "asset", p(req).id, { amount: num(req.body?.amount) }); return r; }));
r368.post("/assets/:id/transfer", AW, h(async (req) => { const r = await tx((t) => fa.transferAsset(t, cid(req), actor(req), p(req).id, req.body || {})); await audit(req, "TRANSFER", "asset", p(req).id, {}); return r; }));
r368.put("/assets/:id/usage", AW, h(async (req) => tx((t) => fa.saveUsage(t, cid(req), p(req).id, req.body || {}))));

// ─────────────────────────── warehouse settings ───────────────────────────
const IR = perm("inventory.read"), IW = perm("inventory.write");
r368.get("/inventory/settings", IR, h(async (req) => wh.inventorySettings(db, cid(req), req.auth.lockedBranchId)));
r368.put("/inventory/settings", perm("settings.write"), h(async (req) => { const r = await tx((t) => wh.saveCompanyStock(t, cid(req), req.body || {})); await audit(req, "UPDATE", "stock_settings", null, req.body || {}); return r; }));
r368.put("/warehouses/:id/settings", IW, h(async (req) => { const r = await tx((t) => wh.saveWarehouse(t, cid(req), p(req).id, req.body || {})); await audit(req, "UPDATE", "warehouse", p(req).id, req.body || {}); return r; }));
r368.post("/warehouses/:id/freeze", IW, h(async (req) => { const on = req.body?.on !== false; const r = await tx((t) => wh.freezeWarehouse(t, cid(req), p(req).id, on, actor(req))); await audit(req, on ? "FREEZE" : "UNFREEZE", "warehouse", p(req).id, {}); return r; }));
r368.get("/warehouses/:id/levels", IR, h(async (req) => wh.warehouseLevels(db, cid(req), p(req).id, { q: q(req).q, only: q(req).only })));
r368.put("/warehouses/:id/levels", IW, h(async (req) => { const r = await tx((t) => wh.saveLevels(t, cid(req), p(req).id, req.body?.rows)); await audit(req, "UPDATE", "warehouse_levels", p(req).id, r); return r; }));

// ─────────────────────────── maintenance ───────────────────────────
const MR = perm("maint.read"), MW = perm("maint.write");
r368.get("/maintenance/dashboard", MR, h(async (req) => mt.dashboard(db, cid(req), q(req))));
r368.get("/maintenance/meta", MR, h(async () => ({ kinds: mt.ASSET_KINDS, types: mt.ORDER_TYPES, priorities: mt.PRIORITIES, statuses: mt.ORDER_STATUS, failureCodes: mt.FAILURE_CODES, planKinds: mt.PLAN_KINDS, meterUnits: mt.METER_UNITS })));
r368.get("/maintenance/assets", MR, h(async (req) => mt.listAssets(db, cid(req), { kind: q(req).kind })));
r368.post("/maintenance/assets", MW, h(async (req) => { const r = await tx((t) => mt.saveAsset(t, cid(req), req.body || {})); await audit(req, "CREATE", "maint_asset", r.id, { code: r.code, name: r.name }); return r; }));
r368.get("/maintenance/assets/:id", MR, h(async (req) => mt.assetCard(db, cid(req), p(req).id)));
r368.put("/maintenance/assets/:id", MW, h(async (req) => { const r = await tx((t) => mt.saveAsset(t, cid(req), req.body || {}, p(req).id)); await audit(req, "UPDATE", "maint_asset", p(req).id, { name: r.name }); return r; }));
r368.delete("/maintenance/assets/:id", MW, h(async (req) => { const r = await tx((t) => mt.deleteAsset(t, cid(req), p(req).id)); await audit(req, "DELETE", "maint_asset", p(req).id, {}); return r; }));
r368.post("/maintenance/assets/:id/meter", MW, h(async (req) => tx((t) => mt.logMeter(t, cid(req), p(req).id, req.body || {}))));
r368.get("/maintenance/plans", MR, h(async (req) => mt.listPlans(db, cid(req), { assetId: q(req).assetId })));
r368.post("/maintenance/plans", MW, h(async (req) => { const r = await tx((t) => mt.savePlan(t, cid(req), req.body || {})); await audit(req, "CREATE", "maint_plan", r.id, { title: r.title }); return r; }));
r368.post("/maintenance/plans/generate", MW, h(async (req) => { const r = await tx((t) => mt.generateDue(t, cid(req), actor(req))); if (r.created) await audit(req, "GENERATE", "maint_plan", null, { created: r.created }); return r; }));
r368.put("/maintenance/plans/:id", MW, h(async (req) => { const r = await tx((t) => mt.savePlan(t, cid(req), req.body || {}, p(req).id)); await audit(req, "UPDATE", "maint_plan", p(req).id, { title: r.title }); return r; }));
r368.delete("/maintenance/plans/:id", MW, h(async (req) => { const r = await tx((t) => mt.deletePlan(t, cid(req), p(req).id)); await audit(req, "DELETE", "maint_plan", p(req).id, {}); return r; }));
r368.get("/maintenance/orders", MR, h(async (req) => mt.listOrders(db, cid(req), q(req))));
// anyone who sees the department may report a breakdown; it waits for a supervisor unless the reporter is one
r368.post("/maintenance/orders", MR, h(async (req) => { const request = !can(req.auth.role, "maint.write"); const r = await tx((t) => mt.createOrder(t, cid(req), actor(req), req.body || {}, { request })); await audit(req, "CREATE", "maint_order", r.id, { number: r.number, type: r.type }); return r; }));
r368.get("/maintenance/orders/:id", MR, h(async (req) => mt.getOrder(db, cid(req), p(req).id)));
r368.put("/maintenance/orders/:id", MW, h(async (req) => tx((t) => mt.updateOrder(t, cid(req), p(req).id, req.body || {}))));
r368.post("/maintenance/orders/:id/complete", MW, h(async (req) => { const r = await tx((t) => mt.completeOrder(t, cid(req), actor(req), p(req).id, req.body || {})); await audit(req, "COMPLETE", "maint_order", p(req).id, { number: r.number, cost: r.totalCost }); return r; }));
r368.post("/maintenance/orders/:id/parts", MW, h(async (req) => { if (!can(req.auth.role, "inventory.write")) throw new AppError(403, "صرف القطع من المخزن يحتاج صلاحية المخزون", "FORBIDDEN"); const r = await tx((t) => mt.issueParts(t, cid(req), actor(req), p(req).id, req.body || {})); await audit(req, "ISSUE", "maint_order", p(req).id, { number: r.number, parts: r.partsCost }); return r; }));
r368.post("/maintenance/orders/:id/parts/:part/return", MW, h(async (req) => { if (!can(req.auth.role, "inventory.write")) throw new AppError(403, "إرجاع القطع للمخزن يحتاج صلاحية المخزون", "FORBIDDEN"); return tx((t) => mt.returnPart(t, cid(req), actor(req), p(req).id, p(req).part, req.body || {})); }));
r368.post("/maintenance/orders/:id/labor", MW, h(async (req) => tx((t) => mt.saveLabor(t, cid(req), p(req).id, req.body || {}))));
r368.post("/maintenance/orders/:id/external", MW, h(async (req) => { posts(req, "الخدمة الخارجية"); if (req.body?.capitalize && !can(req.auth.role, "assets.write")) throw new AppError(403, "رسملة التكلفة على الأصل تحتاج صلاحية الأصول الثابتة", "FORBIDDEN"); const r = await tx((t) => mt.addExternal(t, cid(req), actor(req), p(req).id, req.body || {})); await audit(req, "EXTERNAL", "maint_order", p(req).id, { number: r.number, external: r.externalCost }); return r; }));
r368.delete("/maintenance/orders/:id/external/:ext", MW, h(async (req) => { posts(req, "إلغاء الخدمة الخارجية"); return tx((t) => mt.cancelExternal(t, cid(req), actor(req), p(req).id, p(req).ext)); }));
r368.post("/maintenance/orders/:id/:action", MW, h(async (req) => { const r = await tx((t) => mt.orderAction(t, cid(req), actor(req), p(req).id, p(req).action, req.body || {})); await audit(req, String(p(req).action).toUpperCase(), "maint_order", p(req).id, { number: r.number }); return r; }));

// ─────────────────────────── fleet ───────────────────────────
r368.get("/fleet/dashboard", MR, h(async (req) => fl.dashboard(db, cid(req), q(req))));
r368.get("/fleet/meta", MR, h(async () => ({ types: fl.VEHICLE_TYPES, fuelTypes: fl.FUEL_TYPES, ownership: fl.OWNERSHIP, statuses: fl.VEHICLE_STATUS, docKinds: fl.DOC_KINDS, incidentKinds: fl.INCIDENT_KINDS, borne: fl.BORNE, incidentStatus: fl.INCIDENT_STATUS })));
r368.get("/fleet/vehicles", MR, h(async (req) => fl.listVehicles(db, cid(req))));
r368.post("/fleet/vehicles", MW, h(async (req) => { const r = await tx((t) => fl.saveVehicle(t, cid(req), actor(req), req.body || {})); await audit(req, "CREATE", "vehicle", r.id, { plate: r.plate, name: r.name }); return r; }));
r368.get("/fleet/vehicles/:id", MR, h(async (req) => fl.vehicleCard(db, cid(req), p(req).id, q(req))));
r368.put("/fleet/vehicles/:id", MW, h(async (req) => { const r = await tx((t) => fl.saveVehicle(t, cid(req), actor(req), req.body || {}, p(req).id)); await audit(req, "UPDATE", "vehicle", p(req).id, { plate: r.plate }); return r; }));
r368.delete("/fleet/vehicles/:id", MW, h(async (req) => { const r = await tx((t) => fl.deleteVehicle(t, cid(req), p(req).id)); await audit(req, "DELETE", "vehicle", p(req).id, {}); return r; }));
r368.get("/fleet/documents", MR, h(async (req) => fl.documents(db, cid(req), q(req).within ? { within: num(q(req).within) } : {})));
r368.post("/fleet/documents", MW, h(async (req) => { if (req.body?.payAccountId) posts(req, "رسم الوثيقة"); const r = await tx((t) => fl.saveDocument(t, cid(req), actor(req), req.body || {})); await audit(req, "CREATE", "vehicle_document", r.id, { kind: req.body?.kind }); return r; }));
r368.delete("/fleet/documents/:id", MW, h(async (req) => { const r = await tx((t) => fl.deleteDocument(t, cid(req), actor(req), p(req).id)); await audit(req, "DELETE", "vehicle_document", p(req).id, {}); return r; }));
r368.get("/fleet/fuel", MR, h(async (req) => fl.fuelLog(db, cid(req), q(req))));
r368.post("/fleet/fuel", MW, h(async (req) => { if (req.body?.payAccountId) posts(req, "الوقود"); const r = await tx((t) => fl.addFuel(t, cid(req), actor(req), req.body || {})); await audit(req, "CREATE", "vehicle_fuel", r.id, { liters: num(req.body?.liters), amount: num(req.body?.amount) }); return r; }));
r368.delete("/fleet/fuel/:id", MW, h(async (req) => { const r = await tx((t) => fl.deleteFuel(t, cid(req), actor(req), p(req).id)); await audit(req, "DELETE", "vehicle_fuel", p(req).id, {}); return r; }));
r368.get("/fleet/trips", MR, h(async (req) => fl.listTrips(db, cid(req), q(req))));
r368.post("/fleet/trips", MW, h(async (req) => { const r = await tx((t) => fl.startTrip(t, cid(req), actor(req), req.body || {})); await audit(req, "CREATE", "vehicle_trip", r.id, { number: r.number }); return r; }));
r368.post("/fleet/trips/:id/close", MW, h(async (req) => tx((t) => fl.closeTrip(t, cid(req), p(req).id, req.body || {}))));
r368.get("/fleet/incidents", MR, h(async (req) => fl.listIncidents(db, cid(req), q(req))));
r368.post("/fleet/incidents", MW, h(async (req) => { const r = await tx((t) => fl.saveIncident(t, cid(req), req.body || {})); await audit(req, "CREATE", "vehicle_incident", r.id, { kind: r.kind, amount: r.amount }); return r; }));
r368.put("/fleet/incidents/:id", MW, h(async (req) => tx((t) => fl.saveIncident(t, cid(req), req.body || {}, p(req).id))));
r368.post("/fleet/incidents/:id/pay", MW, h(async (req) => { if (req.body?.payAccountId) posts(req, "سداد المخالفة"); const r = await tx((t) => fl.payIncident(t, cid(req), actor(req), p(req).id, req.body || {})); await audit(req, "PAY", "vehicle_incident", p(req).id, { amount: r.amount }); return r; }));
r368.post("/fleet/incidents/:id/unpay", MW, h(async (req) => tx((t) => fl.unpayIncident(t, cid(req), actor(req), p(req).id))));
r368.delete("/fleet/incidents/:id", MW, h(async (req) => tx((t) => fl.deleteIncident(t, cid(req), p(req).id))));
