/**
 * 3.66.0 — the panel that hangs on a record (an invoice, a customer, an item, an employee…): its files, the notes of
 * whoever works on it, the activities planned on it (a call, a meeting, a follow-up, with a date and an owner), and its
 * history. Files are dropped anywhere on the panel, pasted from the clipboard, or chosen; pictures show as pictures.
 */
import React, { useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { api, useFetch, useAction, useToast, useCompanyContext, Loading, Field, Input, Select, fmtDT, fmtDate, today, confirmDlg } from "../lib";
import { ACCEPT, MAX_FILE, FilePreview, fileIcon, filesOf, fmtSize, makeThumb, mimeOf, readB64, saveFile } from "../shared/files";

const KIND_IC: Record<string, string> = { TODO: "☑", CALL: "📞", MEETING: "🤝", EMAIL: "✉", FOLLOWUP: "🔔", DOCUMENT: "📄" };

/** The files of a record: tiles with pictures, preview, rename, download, delete — and upload by drop, paste or choice. */
export function FileTiles({ entity, id, canWrite = true, onCount }: { entity: string; id: string; canWrite?: boolean; onCount?: (n: number) => void }) {
  const { data, reload } = useFetch<any[]>(id ? `/attachments/${entity}/${id}` : null, [entity, id]);
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const [view, setView] = useState<number | null>(null);
  const inp = useRef<HTMLInputElement>(null);
  const upload = async (files: File[]) => {
    if (!files.length) return;
    setBusy(true);
    let ok = 0;
    try {
      for (const f of files) {
        if (f.size > MAX_FILE) { toast(`«${f.name}» أكبر من 8 ميجابايت`, "err"); continue; }
        const r = await api(`/attachments/${entity}/${id}`, { body: { name: f.name, mime: mimeOf(f), data: await readB64(f), thumb: await makeThumb(f) } });
        ok++;
        if (r?.duplicate) toast(`تنبيه: «${f.name}» مرفق من قبل في ${r.duplicate.where} — تأكد أنه ليس مستنداً مكرراً`, "err");
      }
      if (ok > 1) toast(`أُرفق ${ok} ملفات`);
    } catch (e: any) { toast(e.message, "err"); } finally { setBusy(false); reload(); onCount?.((data?.length || 0) + ok); }
  };
  const rename = async (a: any) => { const name = window.prompt("اسم الملف", a.name); if (!name || name.trim() === a.name) return; try { await api(`/attachments/file/${a.id}`, { method: "PUT", body: { name } }); reload(); } catch (e: any) { toast(e.message, "err"); } };
  const files = data || [];
  return (
    <div className={"rp-files" + (over ? " over" : "")} data-rp-files tabIndex={canWrite ? 0 : undefined}
      onDragOver={(e) => { if (!canWrite) return; e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); if (canWrite) upload(filesOf(e)); }}
      onPaste={(e) => { if (!canWrite) return; const f = filesOf(e); if (f.length) { e.preventDefault(); upload(f); } }}>
      {canWrite && <div className="rp-drop no-print">
        <button className="btn sm primary" data-rp-attach disabled={busy} onClick={() => inp.current?.click()}>{busy ? "جارٍ الرفع…" : "＋ إرفاق ملفات"}</button>
        <input ref={inp} type="file" multiple hidden data-rp-input accept={ACCEPT} onChange={(e) => { const f = Array.from(e.target.files || []) as File[]; e.target.value = ""; upload(f); }} />
        <span className="small muted">أو اسحب الملفات إلى هنا، أو الصق صورة من الحافظة (Ctrl+V) — حتى 8 ميجابايت للملف</span>
      </div>}
      {!data ? <Loading /> : !files.length ? <div className="muted small" data-rp-nofiles>لا مرفقات بعد</div> : <div className="rp-tiles">{files.map((a, i) => (
        <div key={a.id} className="rp-tile" data-rp-file={a.id}>
          <button className="rp-thumb" title="معاينة" onClick={() => setView(i)}>{a.thumb ? <img src={a.thumb} alt="" /> : <span>{fileIcon(a.mime)}</span>}</button>
          <div className="rp-meta"><a className="rp-name" onClick={() => setView(i)} title={a.name}>{a.name}</a><div className="small muted">{fmtSize(a.size)} · {a.createdBy} · {fmtDate(a.createdAt)}</div>
            <div className="row no-print" style={{ gap: 2 }}><button className="btn ghost sm" title="تنزيل" aria-label="تنزيل" onClick={() => saveFile(a.id, a.name).catch((e) => toast(e.message, "err"))}>⬇</button>
              {canWrite && <button className="btn ghost sm" title="تغيير الاسم" aria-label="تغيير الاسم" data-rp-rename onClick={() => rename(a)}>✎</button>}
              {canWrite && <button className="btn ghost sm" title="حذف" aria-label="حذف" data-rp-delete onClick={async () => { if (!confirmDlg(`حذف «${a.name}»؟`)) return; try { await api(`/attachments/file/${a.id}`, { method: "DELETE" }); reload(); onCount?.(Math.max(0, files.length - 1)); } catch (e: any) { toast(e.message, "err"); } }}>🗑</button>}</div></div>
        </div>))}</div>}
      {view !== null && <FilePreview files={files} start={view} onClose={() => setView(null)} />}
    </div>
  );
}

export function RecordPanel({ entity, id, label, canWrite = true, start = "files" }: { entity: string; id: string; label?: string; canWrite?: boolean; start?: "files" | "notes" | "acts" | "log" }) {
  const { me } = useCompanyContext();
  const loc = useLocation();
  const toast = useToast();
  const { run, busy } = useAction();
  const { data: d, reload } = useFetch<any>(id ? `/records/${entity}/${id}` : null, [entity, id]);
  const [tab, setTab] = useState(start);
  const [nFiles, setNFiles] = useState<number | null>(null);
  const [note, setNote] = useState("");
  const [act, setAct] = useState<any>({ kind: "CALL", title: "", dueDate: today(), assignedTo: "" });
  const [done, setDone] = useState<{ id: string; result: string } | null>(null);
  const td = today();
  const files = nFiles ?? d?.counts.files ?? 0;
  const tabs: [typeof tab, string, React.ReactNode][] = [["files", "📎 المرفقات", files || null], ["notes", "📝 الملاحظات", d?.counts.notes || null], ["acts", "⏰ الأنشطة", d?.counts.open ? <span className={d.counts.overdue ? "late" : ""}>{d.counts.open}</span> : null], ["log", "🕘 السجل", null]];
  const addNote = () => run(async () => { await api(`/records/${entity}/${id}/notes`, { body: { body: note } }); setNote(""); reload(); });
  const addAct = () => run(async () => { await api(`/records/${entity}/${id}/activities`, { body: { ...act, assignedTo: act.assignedTo || null, recordLabel: label || "", link: loc.pathname } }); setAct({ ...act, title: "" }); reload(); window.dispatchEvent(new Event("mz-tasks")); }, "أُضيف النشاط");
  return (
    <div className="card record-panel no-print" data-record-panel={entity}>
      <div className="rp-tabs" role="tablist">{tabs.map(([k, l, n]) => <button key={k} role="tab" aria-selected={tab === k} data-rp-tab={k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>{l}{n ? <b className="rp-n">{n}</b> : null}</button>)}</div>
      <div className="card-b">
        {tab === "files" && <FileTiles entity={entity} id={id} canWrite={canWrite} onCount={setNFiles} />}
        {tab === "notes" && <div data-rp-notes>
          <div className="rp-compose"><textarea className="input" rows={2} data-rp-note value={note} placeholder="اكتب ملاحظة تبقى على هذا السجل — يراها كل من يفتحه…" onChange={(e) => setNote(e.target.value)} onKeyDown={(e) => { if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && note.trim()) addNote(); }} />
            <button className="btn primary" data-rp-note-save disabled={busy || !note.trim()} onClick={addNote}>إضافة</button></div>
          {!d ? <Loading /> : !d.notes.length ? <div className="muted small mt">لا ملاحظات بعد</div> : <div className="rp-list">{d.notes.map((n: any) => <div key={n.id} className={"rp-note" + (n.pinned ? " pinned" : "")} data-rp-note-row={n.id}>
            <div className="row between"><span className="small"><b>{n.by}</b> <span className="muted">· {fmtDT(n.at)}</span>{n.pinned && <span className="badge amber" style={{ marginInlineStart: 6 }}>📌 مثبّتة</span>}</span>
              <span className="row" style={{ gap: 2 }}><button className="btn ghost sm" data-rp-pin title={n.pinned ? "إلغاء التثبيت" : "تثبيت أعلى الملاحظات"} onClick={() => run(async () => { await api(`/record-notes/${n.id}`, { method: "PUT", body: { pinned: !n.pinned } }); reload(); })}>{n.pinned ? "إلغاء التثبيت" : "تثبيت"}</button>
                {(n.byId === me.user.id || me.role === "OWNER" || me.role === "ADMIN") && <button className="btn ghost sm" data-rp-note-del title="حذف" aria-label="حذف" onClick={() => confirmDlg("حذف الملاحظة؟") && run(async () => { await api(`/record-notes/${n.id}`, { method: "DELETE" }); reload(); })}>🗑</button>}</span></div>
            <div className="rp-body" dir="auto">{n.body}</div>
          </div>)}</div>}
        </div>}
        {tab === "acts" && <div data-rp-acts>
          {d && <div className="rp-act-form">
            <Field label="النوع"><Select data-rp-act-kind value={act.kind} onChange={(e) => setAct({ ...act, kind: e.target.value })}>{d.kinds.map((k: any) => <option key={k.key} value={k.key}>{KIND_IC[k.key] || ""} {k.name}</option>)}</Select></Field>
            <Field label="ما المطلوب (اختياري)"><Input data-rp-act-title value={act.title} placeholder="مثال: الاتصال للتذكير بالسداد" onChange={(e) => setAct({ ...act, title: e.target.value })} /></Field>
            <Field label="الموعد"><Input type="date" data-rp-act-date value={act.dueDate} onChange={(e) => setAct({ ...act, dueDate: e.target.value })} /></Field>
            <Field label="المسؤول"><Select data-rp-act-user value={act.assignedTo} onChange={(e) => setAct({ ...act, assignedTo: e.target.value })}><option value="">أنا</option>{d.members.filter((m: any) => m.id !== me.user.id).map((m: any) => <option key={m.id} value={m.id}>{m.name}</option>)}</Select></Field>
            <button className="btn primary" data-rp-act-save disabled={busy || !act.dueDate} onClick={addAct}>جدولة</button>
          </div>}
          {!d ? <Loading /> : !d.activities.length ? <div className="muted small mt">لا أنشطة مجدولة على هذا السجل</div> : <div className="rp-list">{d.activities.map((a: any) => { const late = a.status === "OPEN" && a.dueDate && a.dueDate < td, due = a.status === "OPEN" && a.dueDate === td; return (
            <div key={a.id} className={"rp-act" + (a.status === "DONE" ? " done" : "")} data-rp-act={a.id}>
              <span className="rp-ic">{KIND_IC[a.kind] || "☑"}</span>
              <div className="grow"><div><b>{a.title}</b>{a.status === "OPEN" && a.dueDate && <span className={"badge " + (late ? "red" : due ? "amber" : "")} style={{ marginInlineStart: 6 }}>{late ? "متأخر · " : due ? "اليوم · " : ""}<span className="num" dir="ltr">{a.dueDate}</span></span>}{a.status === "DONE" && <span className="badge green" style={{ marginInlineStart: 6 }}>تم</span>}</div>
                <div className="small muted">{a.kindName} · على {a.assignedName || a.createdName}{a.status === "DONE" && a.doneAt ? ` · أُنجز ${fmtDT(a.doneAt)}` : ""}</div>
                {a.result && <div className="small" dir="auto">{a.result}</div>}
                {done?.id === a.id && <div className="rp-compose mt"><Input autoFocus data-rp-act-result value={done.result} placeholder="ما الذي تم؟ (اختياري — يُكتب في ملاحظات السجل)" onChange={(e) => setDone({ id: a.id, result: e.target.value })} /><button className="btn primary sm" data-rp-act-confirm disabled={busy} onClick={() => run(async () => { await api(`/activities/${a.id}/done`, { body: { result: done.result } }); setDone(null); reload(); window.dispatchEvent(new Event("mz-tasks")); })}>تأكيد</button><button className="btn sm" onClick={() => setDone(null)}>إلغاء</button></div>}
              </div>
              {a.status === "OPEN" && done?.id !== a.id && <button className="btn sm" data-rp-act-done onClick={() => setDone({ id: a.id, result: "" })}>✔ تم</button>}
              {a.status === "OPEN" && <button className="btn ghost sm" title="حذف" aria-label="حذف" onClick={() => confirmDlg("حذف النشاط؟") && run(async () => { try { await api(`/tasks/${a.id}`, { method: "DELETE" }); reload(); window.dispatchEvent(new Event("mz-tasks")); } catch (e: any) { toast(e.message, "err"); } })}>🗑</button>}
            </div>); })}</div>}
        </div>}
        {tab === "log" && <div data-rp-log>{!d ? <Loading /> : !d.history.length ? <div className="muted small">لا حركات مسجلة على هذا السجل</div> : <div className="rp-timeline">{d.history.map((x: any, i: number) => <div key={i} className="rp-ev"><span className="dot" /><div><b>{x.actionName}</b> <span className="muted">— {x.by || "النظام"}</span>{x.detail && <span className="small"> · {String(x.detail)}</span>}<div className="small muted">{fmtDT(x.at)}</div></div></div>)}</div>}</div>}
      </div>
    </div>
  );
}
