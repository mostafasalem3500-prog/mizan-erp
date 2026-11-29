/**
 * 3.66.0 — what every screen that holds files shares: reading a chosen file, a small picture of an image made in the
 * browser, opening or saving a stored file, and a preview window (pictures, PDF, text) with next and previous.
 */
import React, { useEffect, useState } from "react";
import { session, Modal, Loading } from "../lib";

export const MAX_FILE = 8 * 1024 * 1024;
export const ACCEPT = "image/*,application/pdf,.doc,.docx,.xls,.xlsx,.csv,.txt,.zip";
export const fmtSize = (b: number) => (b > 1048576 ? `${(b / 1048576).toFixed(1)} م.ب` : `${Math.max(1, Math.round(b / 1024))} ك.ب`);
export const fileIcon = (m: string) => (m.startsWith("image/") ? "🖼" : m === "application/pdf" ? "📄" : /sheet|excel|csv/.test(m) ? "📊" : /word/.test(m) ? "📝" : /zip/.test(m) ? "🗜" : "📎");
export const readB64 = (f: Blob) => new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = rej; r.readAsDataURL(f); });
/** The type the server will accept for a file whose browser type is missing (a .csv dragged from some systems). */
export function mimeOf(f: File) {
  if (f.type) return f.type;
  const ext = (f.name.split(".").pop() || "").toLowerCase();
  return ({ csv: "text/csv", txt: "text/plain", pdf: "application/pdf", zip: "application/zip", doc: "application/msword", xls: "application/vnd.ms-excel", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" } as Record<string, string>)[ext] || "application/octet-stream";
}
/** A picture of at most 96px a side for lists — nothing for files that are not images, or that the browser cannot draw. */
export async function makeThumb(f: Blob, side = 96): Promise<string | null> {
  if (!f.type.startsWith("image/")) return null;
  try {
    const url = URL.createObjectURL(f);
    const img = await new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    const k = Math.min(1, side / Math.max(img.width, img.height));
    const c = document.createElement("canvas"); c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k));
    const g = c.getContext("2d"); if (!g) return null;
    g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
    URL.revokeObjectURL(url);
    const out = c.toDataURL("image/jpeg", 0.7);
    return out.length <= 24000 ? out : c.toDataURL("image/jpeg", 0.4).length <= 24000 ? c.toDataURL("image/jpeg", 0.4) : null;
  } catch { return null; }
}
export async function fileBlob(id: string, download = false): Promise<Blob> {
  const r = await fetch(`/api/attachments/file/${id}${download ? "?download=1" : ""}`, { headers: { Authorization: `Bearer ${session.token}` } });
  if (!r.ok) throw new Error("تعذّر فتح الملف");
  return r.blob();
}
export async function saveFile(id: string, name: string) {
  const url = URL.createObjectURL(await fileBlob(id, true));
  const a = document.createElement("a"); a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
/** The files dropped or pasted on an element (pasted pictures get a name). */
export function filesOf(e: { dataTransfer?: DataTransfer | null; clipboardData?: DataTransfer | null }): File[] {
  const dt = e.dataTransfer || e.clipboardData; if (!dt) return [];
  const out = Array.from(dt.files || []);
  return out.map((f, i) => (f.name && f.name !== "image.png" ? f : new File([f], `لقطة ${new Date().toISOString().slice(0, 16).replace("T", " ").replace(":", "-")}${out.length > 1 ? ` ${i + 1}` : ""}.${(f.type.split("/")[1] || "png").replace("jpeg", "jpg")}`, { type: f.type })));
}

type F = { id: string; name: string; mime: string; size?: number };
/** One stored file shown in a window: a picture, a PDF, or text; anything else offers the download. */
export function FilePreview({ files, start, onClose }: { files: F[]; start: number; onClose: () => void }) {
  const [i, setI] = useState(Math.min(Math.max(0, start), files.length - 1));
  const [got, setSt] = useState<{ id: string; url?: string; text?: string; err?: string } | null>(null);
  const f = files[i];
  const kind = !f ? "" : f.mime.startsWith("image/") ? "image" : f.mime === "application/pdf" ? "pdf" : /^text\//.test(f.mime) ? "text" : "";
  useEffect(() => {
    if (!f) return;
    let on = true, url = ""; const id = f.id; setSt(null);
    if (!kind) { setSt({ id }); return; }
    fileBlob(id).then(async (b) => { if (!on) return; if (kind === "text") setSt({ id, text: (await b.text()).slice(0, 200000) }); else { url = URL.createObjectURL(b); setSt({ id, url }); } }).catch((e) => on && setSt({ id, err: String(e?.message || e) }));
    return () => { on = false; if (url) URL.revokeObjectURL(url); };
  }, [f?.id]);
  useEffect(() => { const k = (e: KeyboardEvent) => { const rtl = document.documentElement.dir === "rtl"; if (e.key === "ArrowLeft") setI((x) => Math.min(files.length - 1, Math.max(0, x + (rtl ? 1 : -1)))); if (e.key === "ArrowRight") setI((x) => Math.min(files.length - 1, Math.max(0, x + (rtl ? -1 : 1)))); }; window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [files.length]);
  if (!f) return null;
  const st = got && got.id === f.id ? got : null; // what was fetched for another file is not shown for this one
  return (
    <Modal wide title={<span data-preview-name>{fileIcon(f.mime)} {f.name}</span>} onClose={onClose} footer={<>
      {files.length > 1 && <><button className="btn" data-preview-prev disabled={i === 0} onClick={() => setI(i - 1)}>السابق</button><span className="small muted num">{i + 1} / {files.length}</span><button className="btn" data-preview-next disabled={i === files.length - 1} onClick={() => setI(i + 1)}>التالي</button></>}
      <div className="grow" /><button className="btn" onClick={() => saveFile(f.id, f.name)}>⬇ تنزيل</button><button className="btn primary" onClick={onClose}>إغلاق</button></>}>
      <div className="file-preview" data-file-preview={kind || "none"}>
        {!st ? <Loading /> : st.err ? <div className="alert err">{st.err}</div>
          : kind === "image" ? <img src={st.url} alt={f.name} />
          : kind === "pdf" ? <iframe src={st.url} title={f.name} />
          : kind === "text" ? <pre dir="auto">{st.text}</pre>
          : <div className="empty">لا معاينة لهذا النوع من الملفات داخل البرنامج — نزّله لفتحه.</div>}
      </div>
    </Modal>
  );
}
