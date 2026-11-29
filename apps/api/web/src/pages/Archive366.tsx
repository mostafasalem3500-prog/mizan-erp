/**
 * 3.66.0 — the archive as a document workspace: folders for the establishment's own documents, tags, several files
 * dropped at once into the open folder, and several documents moved, tagged or deleted together.
 */
import React, { useState } from "react";
import { api, useAction, useToast, Modal, Field, Input, Select, confirmDlg } from "../lib";
import { MAX_FILE, makeThumb, mimeOf, readB64 } from "../shared/files";

/** Files dropped on the archive go straight into the open folder; a file already archived is skipped and named. */
export async function quickArchive(files: File[], folderId: string | null, toast: (m: string, k?: any) => void) {
  let ok = 0; const skipped: string[] = [];
  for (const f of files) {
    if (f.size > MAX_FILE) { skipped.push(`${f.name} (أكبر من 8 ميجابايت)`); continue; }
    try { await api("/archive/upload", { body: { name: f.name, mime: mimeOf(f), data: await readB64(f), thumb: await makeThumb(f), category: "أخرى", folderId: folderId || null } }); ok++; }
    catch (e: any) { skipped.push(e?.code === "DUPLICATE" ? `${f.name} (مؤرشف من قبل)` : `${f.name} (${e?.message || "تعذّر"})`); }
  }
  if (ok) toast(`أُرشف ${ok} ملف`);
  if (skipped.length) toast(`لم يُؤرشف: ${skipped.slice(0, 4).join("، ")}${skipped.length > 4 ? ` و${skipped.length - 4} غيرها` : ""}`, "err");
  return ok;
}

export function FolderPane({ data, value, onChange, canWrite, onChanged }: { data: any; value: string; onChange: (v: string) => void; canWrite: boolean; onChanged: () => void }) {
  const { run, busy } = useAction();
  const [edit, setEdit] = useState<any>(null);
  const folders: any[] = data?.folders || [];
  const total = folders.reduce((a, f) => a + f.files, 0) + (data?.loose || 0);
  return (
    <div className="arch-folders" data-arch-folders>
      <div className="row between mb"><b>📁 المجلدات</b>{canWrite && <button className="btn sm" data-folder-new onClick={() => setEdit({ name: "", parentId: /^[0-9a-f-]{36}$/.test(value) ? value : "" })}>＋ مجلد</button>}</div>
      <button className={"arch-f" + (value === "" ? " on" : "")} data-folder="" onClick={() => onChange("")}><span>كل المستندات</span><b className="num">{total}</b></button>
      <button className={"arch-f" + (value === "none" ? " on" : "")} data-folder="none" onClick={() => onChange("none")}><span>غير مصنّفة في مجلد</span><b className="num">{data?.loose ?? 0}</b></button>
      {folders.map((f) => <div key={f.id} className={"arch-f" + (value === f.id ? " on" : "")} style={{ paddingInlineStart: 10 + f.depth * 16 }}>
        <button className="arch-f-name" data-folder={f.id} data-folder-name={f.name} onClick={() => onChange(f.id)} title={f.path}><span>📁 {f.name}</span><b className="num">{f.files}</b></button>
        {canWrite && <span className="arch-f-acts"><button className="btn ghost sm" title="تعديل" aria-label="تعديل" data-folder-edit onClick={() => setEdit({ id: f.id, name: f.name, parentId: f.parentId || "" })}>✎</button>
          <button className="btn ghost sm" title="حذف" aria-label="حذف" data-folder-del disabled={busy} onClick={() => confirmDlg(`حذف المجلد «${f.name}»؟ ما فيه من ملفات ومجلدات ينتقل إلى المجلد الذي فوقه ولا يُحذف.`) && run(async () => { await api(`/archive/folders/${f.id}`, { method: "DELETE" }); if (value === f.id) onChange(""); onChanged(); })}>🗑</button></span>}
      </div>)}
      {!folders.length && <div className="small muted mt">أنشئ مجلدات لعقودك وتراخيصك ومراسلاتك، ثم اسحب الملفات إلى المجلد المفتوح.</div>}
      {edit && <Modal narrow title={edit.id ? "تعديل المجلد" : "مجلد جديد"} onClose={() => setEdit(null)} footer={<><button className="btn" onClick={() => setEdit(null)}>إلغاء</button><button className="btn primary" data-folder-save disabled={busy || !edit.name.trim()} onClick={() => run(async () => { const body = { name: edit.name, parentId: edit.parentId || null }; if (edit.id) await api(`/archive/folders/${edit.id}`, { method: "PUT", body }); else await api("/archive/folders", { body }); setEdit(null); onChanged(); }, "حُفظ المجلد")}>حفظ</button></>}>
        <div className="grid" data-folder-editor>
          <Field label="اسم المجلد"><Input autoFocus data-folder-name-input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} placeholder="مثال: العقود" /></Field>
          <Field label="داخل مجلد"><Select data-folder-parent value={edit.parentId} onChange={(e) => setEdit({ ...edit, parentId: e.target.value })}><option value="">— المستوى الأول —</option>{folders.filter((f) => f.id !== edit.id).map((f) => <option key={f.id} value={f.id}>{f.path}</option>)}</Select></Field>
        </div>
      </Modal>}
    </div>
  );
}

/** What can be done to the ticked documents together. */
export function BulkBar({ ids, folders, onDone, onClear }: { ids: string[]; folders: any[]; onDone: () => void; onClear: () => void }) {
  const { run, busy } = useAction();
  const toast = useToast();
  const [tag, setTag] = useState("");
  const act = (body: any, msg: (r: any) => string) => run(async () => { const r = await api("/archive/bulk", { body: { ids, ...body } }); toast(msg(r)); onDone(); });
  return (
    <div className="arch-bulk" data-arch-bulk>
      <b>{ids.length} محدد</b>
      <Select data-bulk-folder style={{ width: 190 }} value="" disabled={busy} onChange={(e) => { const v = e.target.value; if (!v) return; act({ action: "move", folderId: v === "none" ? null : v }, (r) => `نُقل ${r.updated} مستند`); }}><option value="">نقل إلى مجلد…</option><option value="none">خارج المجلدات</option>{folders.map((f) => <option key={f.id} value={f.id}>{f.path}</option>)}</Select>
      <span className="row" style={{ gap: 4 }}><Input data-bulk-tag style={{ width: 130 }} placeholder="وسم" value={tag} onChange={(e) => setTag(e.target.value)} /><button className="btn sm" data-bulk-tag-add disabled={busy || !tag.trim()} onClick={() => act({ action: "tag", tag }, (r) => `وُسم ${r.updated} مستند`)}>＋ وسم</button><button className="btn sm ghost" disabled={busy || !tag.trim()} onClick={() => act({ action: "untag", tag }, (r) => `أُزيل الوسم عن ${r.updated}`)}>− وسم</button></span>
      <button className="btn sm danger" data-bulk-delete disabled={busy} onClick={() => confirmDlg(`حذف ${ids.length} مستند نهائياً؟ يُحذف من مستندات المنشأة فقط؛ مرفقات الفواتير والسندات تُحذف من مستنداتها.`) && act({ action: "delete" }, (r) => `حُذف ${r.deleted} مستند`)}>حذف</button>
      <button className="btn sm ghost" onClick={onClear}>إلغاء التحديد</button>
    </div>
  );
}
