/**
 * 3.66.0 — what hangs on a record, the way a chatter does: notes written by whoever works on it, activities (a call,
 * a meeting, a follow-up) with a due date and an owner, and the record's own history from the audit log. Files are the
 * attachments of round 28; this file also holds the list of record kinds they all share.
 */
import { Db } from "../db/pool";
import { bad, notFound, AppError, isDate, today } from "../lib/core";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Every kind of record that can carry files, notes and activities: its table, who may open it, and its names in the audit log. */
export const RECORDS: Record<string, { table: string; domains: string[]; ar: string; audit?: string[]; panel?: boolean }> = {
  invoice: { table: "invoices", domains: ["sales", "purchases"], ar: "مستند", panel: true },
  payment: { table: "payments", domains: ["payments"], ar: "سند", panel: true },
  expense: { table: "expenses", domains: ["expenses"], ar: "مصروف", panel: true },
  journal: { table: "journal_entries", domains: ["accounting"], ar: "قيد", panel: true },
  partner: { table: "partners", domains: ["partners"], ar: "عميل أو مورد", panel: true },
  asset: { table: "fixed_assets", domains: ["assets"], ar: "أصل ثابت", panel: true },
  product: { table: "products", domains: ["products"], ar: "صنف", panel: true },
  employee: { table: "employees", domains: ["hr"], ar: "موظف", panel: true },
  project: { table: "cost_centers", domains: ["accounting"], ar: "مشروع أو مركز تكلفة", audit: ["project", "cost_center"], panel: true },
  sales_rep: { table: "sales_reps", domains: ["sales"], ar: "مندوب", panel: true },
  rental: { table: "rental_contracts", domains: ["sales"], ar: "عقد تأجير", audit: ["rental_contract"], panel: true },
  subscription: { table: "subscriptions", domains: ["sales"], ar: "اشتراك", panel: true },
  mfg_order: { table: "mfg_orders", domains: ["mfg"], ar: "أمر تصنيع", panel: true },
  payroll: { table: "payroll_runs", domains: ["hr"], ar: "مسير رواتب", panel: true },
  lease: { table: "leases", domains: ["accounting"], ar: "عقد إيجار", panel: true },
  crm_lead: { table: "crm_leads", domains: ["sales"], ar: "عميل محتمل", panel: true },
  crm_opp: { table: "crm_opportunities", domains: ["sales"], ar: "فرصة بيع", panel: true },
  task: { table: "tasks", domains: ["dashboard"], ar: "مهمة" },
  ai: { table: "ai_conversations", domains: ["dashboard"], ar: "محادثة" },
  archive: { table: "", domains: ["accounting"], ar: "مستندات المنشأة" },
  hr_doc: { table: "hr_documents", domains: ["hr"], ar: "وثيقة موظف" },
  hr_leave: { table: "employee_leaves", domains: ["hr"], ar: "إجازة" },
  ch_disb: { table: "charity_disbursements", domains: ["payments"], ar: "سند صرف جمعية" },
  ch_rcpt: { table: "charity_receipts", domains: ["payments"], ar: "سند قبض جمعية" },
  ch_req: { table: "charity_requests", domains: ["payments"], ar: "طلب صرف" },
  audit: { table: "audit_dismissals", domains: ["accounting"], ar: "ملاحظة تدقيق" },
};
export const ACTIVITY_KINDS: Record<string, string> = { TODO: "مهمة", CALL: "اتصال", MEETING: "اجتماع", EMAIL: "بريد أو رسالة", FOLLOWUP: "متابعة", DOCUMENT: "طلب مستند" };
const ACTION_AR: Record<string, string> = { CREATE: "أنشأه", UPDATE: "عدّله", DELETE: "حذفه", POST: "رحّله", CANCEL: "ألغاه", REVERSE: "عكسه", ATTACH: "أرفق ملفاً", DETACH: "حذف مرفقاً", APPROVE: "اعتمده", REJECT: "رفضه", PAY: "صرفه", SEND: "أرسله", REVISE: "عدّل المرحَّل", OVERSELL: "باع بتخطي الرصيد", EXPORT: "صدّره", UNPOST: "أعاده مسودة", CLOSE: "أقفله", REOPEN: "أعاد فتحه", RENAME: "غيّر اسم مرفق" };

export async function ownRecord(t: Db, C: string, entity: string, id: string) {
  const R = RECORDS[entity];
  if (!R || !R.table) throw bad("نوع السجل غير مدعوم");
  if (!UUID.test(id) || !(await t.maybe(`SELECT 1 FROM ${R.table} WHERE id=$1 AND company_id=$2`, [id, C]))) throw notFound("السجل غير موجود");
  return R;
}
const noteShape = (n: any) => ({ id: n.id, body: n.body, pinned: n.pinned, by: n.createdName, byId: n.createdBy, at: n.createdAt });
const taskShape = (x: any) => ({ id: x.id, kind: x.kind, kindName: ACTIVITY_KINDS[x.kind] || ACTIVITY_KINDS.TODO, title: x.title, notes: x.notes, dueDate: x.dueDate ? (x.dueDate instanceof Date ? new Date(x.dueDate.getTime() + 3 * 3600e3).toISOString().slice(0, 10) : String(x.dueDate).slice(0, 10)) : null,
  priority: x.priority, status: x.status, assignedTo: x.assignedTo, assignedName: x.assignedName, createdName: x.createdName, doneAt: x.doneAt, result: x.result, link: x.link, entity: x.entity, entityId: x.entityId, recordLabel: x.recordLabel });

/** Everything on a record's panel in one read. */
export async function recordView(t: Db, C: string, entity: string, id: string) {
  const R = await ownRecord(t, C, entity, id);
  const names = R.audit || [entity];
  const [notes, acts, hist, files, members] = await Promise.all([
    t.rows(`SELECT * FROM record_notes WHERE company_id=$1 AND entity=$2 AND entity_id=$3 ORDER BY pinned DESC, created_at DESC LIMIT 200`, [C, entity, id]),
    t.rows(`SELECT * FROM tasks WHERE company_id=$1 AND entity=$2 AND entity_id=$3 ORDER BY (status='DONE'), due_date NULLS LAST, created_at DESC LIMIT 100`, [C, entity, id]),
    t.rows(`SELECT action, user_name, details, created_at FROM audit_logs WHERE company_id=$1 AND entity = ANY($2::text[]) AND entity_id=$3 ORDER BY created_at DESC LIMIT 100`, [C, `{${names.join(",")}}`, id]),
    t.one(`SELECT COUNT(*)::int c FROM attachments WHERE company_id=$1 AND entity=$2 AND entity_id=$3`, [C, entity, id]),
    t.rows(`SELECT u.id, u.full_name FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.company_id=$1 AND m.is_active ORDER BY u.full_name LIMIT 200`, [C]),
  ]);
  const td = today();
  const activities = acts.map(taskShape);
  return {
    entity, id, label: R.ar, kinds: Object.entries(ACTIVITY_KINDS).map(([key, name]) => ({ key, name })),
    notes: notes.map(noteShape), activities, members: members.map((m: any) => ({ id: m.id, name: m.fullName })),
    history: hist.map((x: any) => ({ action: x.action, actionName: ACTION_AR[x.action] || x.action, by: x.userName, at: x.createdAt, detail: x.details && typeof x.details === "object" ? (x.details.name || x.details.reason || x.details.number || null) : null })),
    counts: { files: files.c, notes: notes.length, open: activities.filter((a) => a.status === "OPEN").length, overdue: activities.filter((a) => a.status === "OPEN" && a.dueDate && a.dueDate < td).length },
  };
}

export async function addNote(t: Db, C: string, user: { id: string; name: string }, entity: string, id: string, b: any) {
  await ownRecord(t, C, entity, id);
  const body = String(b?.body || "").trim().slice(0, 4000);
  if (!body) throw bad("اكتب الملاحظة");
  return noteShape(await t.insert("record_notes", { companyId: C, entity, entityId: id, body, pinned: !!b?.pinned, createdBy: user.id, createdName: user.name }));
}
export async function pinNote(t: Db, C: string, noteId: string, pinned: boolean) {
  const r = await t.update("record_notes", { id: UUID.test(noteId) ? noteId : null, companyId: C }, { pinned: !!pinned });
  if (!r) throw notFound("الملاحظة غير موجودة");
  return noteShape(r);
}
/** A note is removed by whoever wrote it, or by a manager. */
export async function deleteNote(t: Db, C: string, noteId: string, userId: string, manager: boolean) {
  const n = await t.maybe(`SELECT id, created_by FROM record_notes WHERE id=$1 AND company_id=$2`, [UUID.test(noteId) ? noteId : null, C]);
  if (!n) throw notFound("الملاحظة غير موجودة");
  if (n.createdBy !== userId && !manager) throw new AppError(403, "يحذف الملاحظة كاتبها أو مدير النظام", "FORBIDDEN");
  await t.exec(`DELETE FROM record_notes WHERE id=$1`, [n.id]);
  return { ok: true };
}

export async function addActivity(t: Db, C: string, user: { id: string; name: string }, entity: string, id: string, b: any) {
  await ownRecord(t, C, entity, id);
  const kind = ACTIVITY_KINDS[String(b?.kind)] ? String(b.kind) : "TODO";
  const label = String(b?.recordLabel || "").trim().slice(0, 120) || null;
  const title = String(b?.title || "").trim().slice(0, 200) || `${ACTIVITY_KINDS[kind]}${label ? ` — ${label}` : ""}`;
  const dueDate = b?.dueDate && isDate(b.dueDate) ? String(b.dueDate) : today();
  let assignedTo: string | null = user.id, assignedName: string | null = user.name;
  if (b?.assignedTo && b.assignedTo !== user.id) {
    const u = await t.one(`SELECT u.id, u.full_name FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.company_id=$1 AND u.id=$2 AND m.is_active`, [C, UUID.test(String(b.assignedTo)) ? b.assignedTo : null], "المستخدم غير موجود في المنشأة");
    assignedTo = u.id; assignedName = u.fullName;
  }
  const link = /^\/[A-Za-z0-9\-\/?=&_]*$/.test(String(b?.link || "")) ? String(b.link).slice(0, 200) : null;
  const row = await t.insert("tasks", { companyId: C, title, notes: b?.notes ? String(b.notes).slice(0, 2000) : null, dueDate, priority: ["LOW", "NORMAL", "HIGH"].includes(b?.priority) ? b.priority : "NORMAL", assignedTo, assignedName, link, createdBy: user.id, createdName: user.name, entity, entityId: id, kind, recordLabel: label });
  return taskShape(row);
}
/** Marks an activity done; what came of it is kept on the task and written on the record as a note. */
export async function finishActivity(t: Db, C: string, user: { id: string; name: string }, taskId: string, b: any) {
  const x = await t.maybe(`SELECT * FROM tasks WHERE id=$1 AND company_id=$2 FOR UPDATE`, [UUID.test(taskId) ? taskId : null, C]);
  if (!x) throw notFound("النشاط غير موجود");
  if (x.status === "DONE") return taskShape(x);
  const result = String(b?.result || "").trim().slice(0, 2000) || null;
  const row = await t.update("tasks", { id: x.id }, { status: "DONE", doneAt: new Date(), result });
  if (x.entity && x.entityId && RECORDS[x.entity]?.table) await t.insert("record_notes", { companyId: C, entity: x.entity, entityId: x.entityId, body: `✔ ${ACTIVITY_KINDS[x.kind] || "مهمة"}: ${x.title}${result ? `\n${result}` : ""}`, createdBy: user.id, createdName: user.name });
  return taskShape(row);
}

// ───────────────────────── archive folders ─────────────────────────
export async function listFolders(t: Db, C: string) {
  const rows = await t.rows(`SELECT f.id, f.name, f.parent_id, (SELECT COUNT(*)::int FROM attachments a WHERE a.company_id=f.company_id AND a.folder_id=f.id) files FROM archive_folders f WHERE f.company_id=$1 ORDER BY f.name`, [C]);
  const loose = await t.one(`SELECT COUNT(*)::int c FROM attachments WHERE company_id=$1 AND entity='archive' AND folder_id IS NULL`, [C]);
  const depth = (f: any, seen = new Set<string>()): number => { if (!f.parentId || seen.has(f.id)) return 0; seen.add(f.id); const p = rows.find((x: any) => x.id === f.parentId); return p ? 1 + depth(p, seen) : 0; };
  const path = (f: any, seen = new Set<string>()): string => { if (!f.parentId || seen.has(f.id)) return f.name; seen.add(f.id); const p = rows.find((x: any) => x.id === f.parentId); return p ? `${path(p, seen)} / ${f.name}` : f.name; };
  const out = rows.map((f: any) => ({ id: f.id, name: f.name, parentId: f.parentId, files: f.files, depth: depth(f), path: path(f) })).sort((a: any, b: any) => a.path.localeCompare(b.path, "ar"));
  return { folders: out, loose: loose.c };
}
export async function saveFolder(t: Db, C: string, user: string, b: any, id?: string) {
  const name = String(b?.name || "").trim().replace(/[\/\\]/g, "-").slice(0, 80);
  if (!name) throw bad("اكتب اسم المجلد");
  let parentId: string | null = null;
  if (b?.parentId) {
    const p = await t.one(`SELECT id, parent_id FROM archive_folders WHERE id=$1 AND company_id=$2`, [UUID.test(String(b.parentId)) ? b.parentId : null, C], "المجلد الأب غير موجود");
    parentId = p.id;
    if (id) { // a folder cannot be moved inside itself or under one of its own
      let cur: any = p; for (let i = 0; cur && i < 20; i++) { if (cur.id === id) throw bad("لا يُنقل المجلد إلى داخل نفسه"); cur = cur.parentId ? await t.maybe(`SELECT id, parent_id FROM archive_folders WHERE id=$1 AND company_id=$2`, [cur.parentId, C]) : null; }
    }
    let d = 1; let up: any = p; while (up?.parentId && d < 10) { up = await t.maybe(`SELECT id, parent_id FROM archive_folders WHERE id=$1 AND company_id=$2`, [up.parentId, C]); d++; }
    if (d >= 4) throw bad("حتى أربعة مستويات من المجلدات");
  }
  const twin = await t.maybe(`SELECT id FROM archive_folders WHERE company_id=$1 AND name=$2 AND parent_id IS NOT DISTINCT FROM $3 AND id IS DISTINCT FROM $4`, [C, name, parentId, id && UUID.test(id) ? id : null]);
  if (twin) throw new AppError(409, "يوجد مجلد بهذا الاسم في المكان نفسه", "CONFLICT");
  if (id) { const r = await t.update("archive_folders", { id: UUID.test(id) ? id : null, companyId: C }, { name, parentId }); if (!r) throw notFound("المجلد غير موجود"); return r; }
  if ((await t.one(`SELECT COUNT(*)::int c FROM archive_folders WHERE company_id=$1`, [C])).c >= 300) throw bad("حتى 300 مجلد للمنشأة");
  return t.insert("archive_folders", { companyId: C, name, parentId, createdBy: user });
}
/** Deleting a folder keeps what is in it: its files and its sub-folders move up to its parent. */
export async function deleteFolder(t: Db, C: string, id: string) {
  const f = await t.one(`SELECT id, parent_id FROM archive_folders WHERE id=$1 AND company_id=$2`, [UUID.test(id) ? id : null, C], "المجلد غير موجود");
  const moved = await t.rows(`UPDATE attachments SET folder_id=$3 WHERE company_id=$1 AND folder_id=$2 RETURNING id`, [C, f.id, f.parentId]);
  await t.exec(`UPDATE archive_folders SET parent_id=$3 WHERE company_id=$1 AND parent_id=$2`, [C, f.id, f.parentId]);
  await t.exec(`DELETE FROM archive_folders WHERE id=$1`, [f.id]);
  return { ok: true, movedFiles: moved.length };
}
/** Several archive documents at once: into a folder, a tag added or taken off, or deleted (the establishment's own documents only). */
export async function bulkArchive(t: Db, C: string, b: any) {
  const ids = (Array.isArray(b?.ids) ? b.ids : []).map(String).filter((x: string) => UUID.test(x)).slice(0, 500);
  if (!ids.length) throw bad("اختر مستندات");
  const arr = `{${ids.join(",")}}`;
  const action = String(b?.action || "");
  if (action === "move") {
    const folderId = b.folderId ? (await t.one(`SELECT id FROM archive_folders WHERE id=$1 AND company_id=$2`, [UUID.test(String(b.folderId)) ? b.folderId : null, C], "المجلد غير موجود")).id : null;
    return { updated: (await t.rows(`UPDATE attachments SET folder_id=$3 WHERE company_id=$1 AND entity='archive' AND id = ANY($2::uuid[]) RETURNING id`, [C, arr, folderId])).length };
  }
  if (action === "tag" || action === "untag") {
    const tag = String(b.tag || "").trim().replace(/[,،]/g, " ").slice(0, 40);
    if (!tag) throw bad("اكتب الوسم");
    const rows = await t.rows(`SELECT id, tags FROM attachments WHERE company_id=$1 AND entity<>'ai' AND id = ANY($2::uuid[])`, [C, arr]);
    let n = 0;
    for (const r of rows) {
      const cur = String(r.tags || "").split(/[,،]/).map((x) => x.trim()).filter(Boolean);
      const next = action === "tag" ? (cur.includes(tag) ? cur : [...cur, tag]) : cur.filter((x) => x !== tag);
      if (next.join("،") !== cur.join("،")) { await t.exec(`UPDATE attachments SET tags=$2 WHERE id=$1`, [r.id, next.join("، ").slice(0, 200) || null]); n++; }
    }
    return { updated: n };
  }
  if (action === "delete") return { deleted: (await t.rows(`DELETE FROM attachments WHERE company_id=$1 AND entity='archive' AND id = ANY($2::uuid[]) RETURNING id`, [C, arr])).length };
  throw bad("إجراء غير معروف");
}
export async function archiveTags(t: Db, C: string) {
  const rows = await t.rows(`SELECT tags FROM attachments WHERE company_id=$1 AND entity<>'ai' AND tags IS NOT NULL AND tags<>''`, [C]);
  const m = new Map<string, number>();
  for (const r of rows) for (const x of String(r.tags).split(/[,،]/).map((s) => s.trim()).filter(Boolean)) m.set(x, (m.get(x) || 0) + 1);
  return [...m.entries()].map(([tag, n]) => ({ tag, n })).sort((a, b) => b.n - a.n || a.tag.localeCompare(b.tag, "ar")).slice(0, 60);
}
