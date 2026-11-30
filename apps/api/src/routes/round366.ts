/** 3.66.0 routes: the record panel (notes, activities, history), archive folders and bulk filing, and the business calendar. */
import { Router, Request } from "express";
import { db, tx } from "../db/pool";
import { h, AppError } from "../lib/core";
import { authenticate, perm, cid, actor, p, can, subscriptionState } from "../lib/auth";
import { audit } from "./master";
import { allowed } from "./round28";
import * as rec from "../services/records";
import { calendarEvents } from "../services/calendar";
import { crmVisible, scopeOf as crmScopeOf } from "./round369";

export const r366 = Router();
r366.use(authenticate);
const me = (req: Request) => ({ id: req.auth.userId, name: actor(req) });
const may = (req: Request) => (perm: string) => !!req.auth.superAdmin || can(req.auth.role, perm);
/** Writing a note or an activity needs no more than being allowed to open the record — but not on a read-only subscription. */
const open = (req: Request, entity: string, write = false) => { allowed(req, entity, false); if (write && subscriptionState(req.company).readOnly) throw new AppError(402, "النظام في وضع القراءة فقط", "SUBSCRIPTION"); };

r366.get("/records/:entity/:id", h(async (req) => { open(req, p(req).entity); await crmVisible(req, p(req).entity, p(req).id); return rec.recordView(db, cid(req), p(req).entity, p(req).id); }));
r366.post("/records/:entity/:id/notes", h(async (req) => { open(req, p(req).entity, true); await crmVisible(req, p(req).entity, p(req).id); return tx((t) => rec.addNote(t, cid(req), me(req), p(req).entity, p(req).id, req.body || {})); }));
r366.post("/records/:entity/:id/activities", h(async (req) => { open(req, p(req).entity, true); await crmVisible(req, p(req).entity, p(req).id); return tx((t) => rec.addActivity(t, cid(req), me(req), p(req).entity, p(req).id, req.body || {})); }));
const noteEntity = async (req: Request) => (await db.one(`SELECT entity FROM record_notes WHERE id=$1 AND company_id=$2`, [/^[0-9a-f-]{36}$/i.test(p(req).id) ? p(req).id : null, cid(req)], "الملاحظة غير موجودة")).entity as string;
r366.put("/record-notes/:id", h(async (req) => { open(req, await noteEntity(req), true); return rec.pinNote(db, cid(req), p(req).id, !!req.body?.pinned); }));
r366.delete("/record-notes/:id", h(async (req) => { open(req, await noteEntity(req), true); return rec.deleteNote(db, cid(req), p(req).id, req.auth.userId, may(req)("settings.write")); }));
r366.post("/activities/:id/done", perm("dashboard.read"), h(async (req) => tx((t) => rec.finishActivity(t, cid(req), me(req), p(req).id, req.body || {}))));

// archive: folders, tags, and several documents at once
r366.get("/archive/folders", perm("reports.read"), h(async (req) => rec.listFolders(db, cid(req))));
r366.post("/archive/folders", perm("accounting.write"), h(async (req) => tx((t) => rec.saveFolder(t, cid(req), actor(req), req.body || {}))));
r366.put("/archive/folders/:id", perm("accounting.write"), h(async (req) => tx((t) => rec.saveFolder(t, cid(req), actor(req), req.body || {}, p(req).id))));
r366.delete("/archive/folders/:id", perm("accounting.write"), h(async (req) => tx((t) => rec.deleteFolder(t, cid(req), p(req).id))));
r366.get("/archive/tags", perm("reports.read"), h(async (req) => rec.archiveTags(db, cid(req))));
r366.post("/archive/bulk", perm("accounting.write"), h(async (req) => { const r = await tx((t) => rec.bulkArchive(t, cid(req), req.body || {})); await audit(req, "UPDATE", "archive", cid(req), { action: req.body?.action, n: (req.body?.ids || []).length }); return r; }));

// the business calendar
r366.get("/calendar", perm("dashboard.read"), h(async (req) => calendarEvents(db, cid(req), req.query, may(req), req.auth.lockedBranchId || null, await crmScopeOf(req))));
