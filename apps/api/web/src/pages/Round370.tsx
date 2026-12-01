/**
 * 3.70.0 — revaluing foreign-currency balances at a period end, and work shifts.
 */
import React, { useState } from "react";
import { Link } from "react-router-dom";
import { api, useFetch, useAction, useCompanyContext, useToast, Modal, Field, Input, NumInput, money, Loading, Empty, ExportBtn, PrintBtn, today, confirmDlg } from "../lib";
import { nn } from "./Round368";

const prevMonthEnd = () => { const d = new Date(today() + "T00:00:00Z"); d.setUTCDate(0); return d.toISOString().slice(0, 10); };
const FX_ST: Record<string, [string, string]> = { POSTED: ["amber", "مرحَّل — يُعكس غداً"], REVERSED: ["green", "معكوس في اليوم التالي"], CANCELLED: ["gray", "ملغى"] };

export function FxRevaluationPage() {
  const { can } = useCompanyContext();
  const toast = useToast();
  const [date, setDate] = useState(prevMonthEnd());
  const pv = useFetch<any>(`/fx-revaluation/preview?date=${date}`, [date]);
  const runs = useFetch<any[]>("/fx-revaluations");
  const { run, busy } = useAction();
  const W = can("accounting.write");
  const post = () => confirmDlg(`ترحيل إعادة التقييم في ${date}؟ يُعكس القيد تلقائياً في اليوم التالي.`) && run(async () => { const r = await api("/fx-revaluations", { method: "POST", body: { date } }); toast(`رُحّل قيد إعادة التقييم ${r.entryNumber}`); pv.reload(); runs.reload(); });
  const p = pv.data;
  return (
    <div className="grid" data-fx>
      <div className="card"><div className="card-b">
        <p className="small muted" style={{ marginTop: 0 }}>فاتورة العميل أو المورد بعملة أجنبية مسجلة بسعر يوم إصدارها. في نهاية الفترة يُعاد تقييم المفتوح منها بسعر ذلك اليوم: الفرق ربح أو خسارة فروق عملة <b>غير محققة</b>، يُسجل في حسابي تقييم بجوار العملاء والموردين (فتبقى حساباتهم مطابقة لمستنداتهم)، ويُعكس في اليوم التالي — فالفرق المحقق عند السداد يُحسب كما هو دون تكرار. حدّث أسعار الصرف بتاريخ نهاية الفترة من «العملات» أولاً.</p>
        <div className="toolbar"><Field label="تاريخ إعادة التقييم"><Input type="date" data-fx-date value={date} max={today()} onChange={(e: any) => setDate(e.target.value)} /></Field><div className="grow" /><Link className="btn sm ghost" to="/settings/currencies">أسعار الصرف</Link><PrintBtn pdfName={`إعادة تقييم العملات ${date}`} /></div>
      </div></div>
      {!p ? <Loading /> : <>
        <div className="fc-kpis" data-fx-kpis>
          <div className="fc-kpi good"><span>أرباح غير محققة</span><b className="num" data-fx-gain>{money(p.gain)}</b></div>
          <div className={"fc-kpi" + (p.loss ? " high" : "")}><span>خسائر غير محققة</span><b className="num" data-fx-loss>{money(p.loss)}</b></div>
          <div className="fc-kpi"><span>الصافي</span><b className="num">{money(p.net)}</b><small>{p.documents} مستند مفتوح بعملة أجنبية</small></div>
          <div className="fc-kpi"><span>أسعار الصرف في التاريخ</span><b className="num" style={{ fontSize: 16 }}>{p.rates.map((r: any) => `${r.code} ${nn(r.rate, 6)}`).join(" · ") || "—"}</b></div>
        </div>
        <div className="card"><div className="card-h"><h3>المستندات المفتوحة وفروقها</h3><div className="row">{W && <button className="btn primary" data-fx-post disabled={busy || !p.lines.length || !!p.pending} onClick={post}>ترحيل إعادة التقييم</button>}<ExportBtn name="إعادة تقييم العملات" rows={() => p.lines.map((l: any) => ({ المستند: l.number, الطرف: l.partnerName, العملة: l.currency, "المفتوح بالعملة": l.fcOpen, "سعر المستند": l.docRate, "سعر التقييم": l.rate, "بالدفاتر": l.book, "بعد التقييم": l.revalued, الفرق: l.diff, "الأثر": l.effect }))} /></div></div>
          {p.pending && <div className="card-b"><span className="badge amber">تقييم {p.pending.date} لم يُعكس بعد — يُعكس تلقائياً في اليوم التالي له</span></div>}
          {!p.lines.length ? <div className="card-b"><Empty text="لا فروق: لا مستندات مفتوحة بعملة أجنبية في هذا التاريخ، أو أسعارها لم تتغير" /></div> :
          <div className="table-wrap"><table className="tbl" data-fx-lines><thead><tr><th>المستند</th><th>الطرف</th><th>العملة</th><th className="n">المفتوح بالعملة</th><th className="n">سعر المستند</th><th className="n">سعر التقييم</th><th className="n">بالدفاتر</th><th className="n">بعد التقييم</th><th className="n">ربح / خسارة</th></tr></thead>
            <tbody>{p.lines.map((l: any) => <tr key={l.id}><td><Link to={`/doc/${l.id}`}>{l.number}</Link> <span className="small muted">{l.direction === "SALE" ? "عميل" : "مورد"}</span></td><td>{l.partnerName}</td><td>{l.currency}</td><td className="n">{nn(l.fcOpen)}</td><td className="n">{nn(l.docRate, 6)}</td><td className="n">{nn(l.rate, 6)}</td><td className="n">{money(l.book)}</td><td className="n">{money(l.revalued)}</td><td className={"n " + (l.effect < 0 ? "neg" : "")}>{money(l.effect)}</td></tr>)}</tbody></table></div>}
        </div>
      </>}
      <div className="card"><div className="card-h"><h3>التقييمات السابقة</h3></div>
        {!runs.data ? <Loading /> : !runs.data.length ? <div className="card-b"><Empty text="لا تقييمات بعد" /></div> :
        <div className="table-wrap"><table className="tbl" data-fx-runs><thead><tr><th>التاريخ</th><th>القيد</th><th className="n">أرباح</th><th className="n">خسائر</th><th className="n">الصافي</th><th>الحالة</th><th /></tr></thead>
          <tbody>{runs.data.map((r: any) => <tr key={r.id}><td>{r.date}</td><td className="num">{r.entryNumber}</td><td className="n">{money(r.gain)}</td><td className="n">{money(r.loss)}</td><td className="n">{money(r.net)}</td><td><span className={`badge ${FX_ST[r.status][0]}`}>{FX_ST[r.status][1]}</span></td>
            <td>{W && r.status === "POSTED" && <button className="btn sm ghost" data-fx-cancel onClick={() => confirmDlg("إلغاء هذا التقييم؟ يُعكس قيده بتاريخه.") && run(async () => { await api(`/fx-revaluations/${r.id}/cancel`, { method: "POST" }); runs.reload(); pv.reload(); })}>إلغاء</button>}</td></tr>)}</tbody></table></div>}
      </div>
    </div>
  );
}

// ═══════════════════════════ work shifts ═══════════════════════════
const DAYS = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
export function ShiftsPage() {
  const { can } = useCompanyContext();
  const toast = useToast();
  const { data, reload } = useFetch<any>("/hr/shifts");
  const emps = useFetch<any[]>("/employees");
  const [ed, setEd] = useState<any>(null);
  const [assign, setAssign] = useState<any>(null);
  const [rot, setRot] = useState(false);
  const { run, busy } = useAction();
  if (!data) return <Loading />;
  const W = can("hr.write");
  const active = (emps.data || []).filter((e: any) => e.isActive !== false);
  return (
    <div className="grid" data-shifts>
      <div className="toolbar"><p className="small muted" style={{ margin: 0 }}>لكل وردية بدايتها وساعاتها ودقائق السماح وحد الإضافي وأيام راحتها. الموظف على وردية يُقاس حضوره وتأخيره وإضافيه بها؛ ومن لا وردية له يتبع دوام المنشأة في «الحضور والانصراف».</p><div className="grow" />
        <Link className="btn sm ghost" to="/payroll/attendance">الحضور والانصراف</Link>{W && data.rows.length >= 2 && <button className="btn sm" data-rotation-new onClick={() => setRot(true)}>⇄ تناوب الورديات</button>}{W && <button className="btn primary" data-shift-new onClick={() => setEd({ name: "", workStart: "08:00", workHours: "8", graceMinutes: "10", otThreshold: "0.5", weekend: [5] })}>＋ وردية</button>}</div>
      {!data.rows.length ? <div className="card"><div className="card-b"><Empty text="لا ورديات — كل الموظفين على دوام المنشأة. أضف وردية مسائية أو ليلية، أو وردية راحتها يوم آخر" /></div></div> :
      <div className="card"><div className="table-wrap"><table className="tbl" data-shift-table><thead><tr><th>الوردية</th><th>الوقت</th><th className="n">الساعات</th><th className="n">السماح (دقيقة)</th><th className="n">الإضافي بعد (ساعة)</th><th>أيام الراحة</th><th className="n">الموظفون</th><th /></tr></thead>
        <tbody>{data.rows.map((s: any) => <tr key={s.id} data-shift={s.name}><td><span className="shift-dot" style={{ background: s.color || "#64748b" }} /><b>{s.name}</b></td><td className="num">{s.workStart} — {s.workEnd}</td><td className="n">{nn(s.workHours)}</td><td className="n">{s.graceMinutes}</td><td className="n">{nn(s.otThreshold)}</td><td>{s.weekend.map((d: number) => DAYS[d]).join("، ") || "—"}</td><td className="n">{s.employees}</td>
          <td className="nowrap">{W && <><button className="btn sm" data-shift-assign={s.name} onClick={() => setAssign(s)}>الموظفون</button><button className="btn sm ghost" onClick={() => setEd({ ...s, workHours: String(s.workHours), graceMinutes: String(s.graceMinutes), otThreshold: String(s.otThreshold) })}>تعديل</button>
            <button className="link-btn" aria-label="حذف الوردية" onClick={() => confirmDlg(`حذف «${s.name}»؟`) && run(async () => { await api(`/hr/shifts/${s.id}`, { method: "DELETE" }); reload(); })}>✕</button></>}</td></tr>)}</tbody></table></div>
        <div className="card-b small muted">{data.withoutShift} موظف على دوام المنشأة (بلا وردية)</div></div>}
      {(data.rotations || []).length > 0 && <div className="card"><div className="card-h"><h3>التناوب بين الورديات</h3></div><div className="table-wrap"><table className="tbl" data-rotations><thead><tr><th>الموظف</th><th>الورديات بالترتيب</th><th>يتبدل كل</th><th>من</th></tr></thead>
        <tbody>{data.rotations.map((r: any) => <tr key={r.employeeId} data-rotation={r.name}><td><b>{r.name}</b> <span className="small muted">{r.code}</span></td><td>{r.shifts.join(" ← ")}</td><td>{r.weeks === 1 ? "أسبوع" : `${r.weeks} أسابيع`}</td><td className="num">{r.from}</td></tr>)}</tbody></table></div>
        <div className="card-b small muted">لإيقاف التناوب ضع الموظف على وردية ثابتة من «الموظفون» أمام الوردية.</div></div>}
      {rot && <RotationModal shifts={data.rows} emps={active} onClose={() => setRot(false)} onDone={() => { setRot(false); reload(); emps.reload(); }} />}
      {ed && <Modal narrow title={ed.id ? `تعديل ${ed.name}` : "وردية جديدة"} onClose={() => setEd(null)} footer={<><button className="btn" onClick={() => setEd(null)}>إلغاء</button><button className="btn primary" data-shift-save disabled={busy || !String(ed.name).trim()} onClick={() => run(async () => { await api(ed.id ? `/hr/shifts/${ed.id}` : "/hr/shifts", { method: ed.id ? "PUT" : "POST", body: { ...ed, workHours: Number(ed.workHours), graceMinutes: Number(ed.graceMinutes), otThreshold: Number(ed.otThreshold) } }); toast("حُفظت الوردية"); setEd(null); reload(); })}>حفظ</button></>}>
        <Field label="الاسم"><Input data-shift-name value={ed.name} onChange={(e: any) => setEd({ ...ed, name: e.target.value })} placeholder="الوردية المسائية" /></Field>
        <div className="form-grid"><Field label="البداية"><Input type="time" data-shift-start value={ed.workStart} onChange={(e: any) => setEd({ ...ed, workStart: e.target.value })} /></Field><Field label="الساعات"><NumInput data-shift-hours value={ed.workHours} onChange={(e: any) => setEd({ ...ed, workHours: e.target.value })} /></Field>
          <Field label="دقائق السماح"><NumInput value={ed.graceMinutes} onChange={(e: any) => setEd({ ...ed, graceMinutes: e.target.value })} /></Field><Field label="الإضافي يبدأ بعد (ساعة)"><NumInput value={ed.otThreshold} onChange={(e: any) => setEd({ ...ed, otThreshold: e.target.value })} /></Field></div>
        <Field label="أيام الراحة"><div className="row" style={{ flexWrap: "wrap" }}>{DAYS.map((d, i) => <label key={i} className="row small"><input type="checkbox" data-shift-day={i} checked={ed.weekend.includes(i)} onChange={(e) => setEd({ ...ed, weekend: e.target.checked ? [...ed.weekend, i] : ed.weekend.filter((x: number) => x !== i) })} /> {d}</label>)}</div></Field>
      </Modal>}
      {assign && <AssignModal shift={assign} emps={active} onClose={() => setAssign(null)} onDone={() => { setAssign(null); reload(); emps.reload(); }} />}
    </div>
  );
}
/** 3.71.0: a rotation — the chosen employees move to the next shift every n weeks from a start date */
function RotationModal({ shifts, emps, onClose, onDone }: { shifts: any[]; emps: any[]; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const { run, busy } = useAction();
  const [order, setOrder] = useState<string[]>(shifts.slice(0, 2).map((s) => s.id));
  const [weeks, setWeeks] = useState("1");
  const [from, setFrom] = useState(() => { const d = new Date(Date.now() + 3 * 3600e3); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 1) % 7)); return d.toISOString().slice(0, 10); });
  const [sel, setSel] = useState<Record<string, boolean>>({});
  const ids = emps.filter((e) => sel[e.id]).map((e) => e.id);
  const save = () => run(async () => { await api("/hr/shifts/rotation", { method: "POST", body: { shifts: order, weeks: Number(weeks), from, employeeIds: ids } }); toast("حُفظ التناوب"); onDone(); });
  return <Modal title="تناوب الورديات" onClose={onClose} footer={<><button className="btn" onClick={onClose}>إلغاء</button><button className="btn primary" data-rotation-save disabled={busy || order.length < 2 || !ids.length} onClick={save}>حفظ</button></>}>
    <p className="small muted">يعمل الموظف على أول وردية في الترتيب من تاريخ البداية، ثم ينتقل إلى التالية بعد كل فترة، ويعود إلى الأولى بعد آخرها. يُقاس حضور كل يوم بالوردية السارية فيه.</p>
    <Field label="الورديات بالترتيب"><div className="row" style={{ flexWrap: "wrap" }}>{shifts.map((s) => { const i = order.indexOf(s.id); return <label key={s.id} className="row small"><input type="checkbox" data-rotation-shift={s.name} checked={i >= 0} onChange={(e) => setOrder(e.target.checked ? [...order, s.id] : order.filter((x) => x !== s.id))} /> {i >= 0 ? <b className="num">{i + 1}.</b> : null} {s.name} <span className="muted num">{s.workStart}</span></label>; })}</div></Field>
    <div className="form-grid"><Field label="يتبدل كل (أسابيع)"><NumInput data-rotation-weeks value={weeks} onChange={(e: any) => setWeeks(e.target.value)} /></Field><Field label="بداية التناوب"><Input type="date" data-rotation-from value={from} onChange={(e: any) => setFrom(e.target.value)} /></Field></div>
    <Field label="الموظفون"><div className="grid" style={{ gap: 4 }} data-rotation-emps>{emps.map((e) => <label key={e.id} className="row"><input type="checkbox" data-rotation-emp={e.name} checked={!!sel[e.id]} onChange={(x) => setSel({ ...sel, [e.id]: x.target.checked })} /> {e.name} <span className="small muted">{e.code}</span></label>)}</div></Field>
  </Modal>;
}
function AssignModal({ shift, emps, onClose, onDone }: { shift: any; emps: any[]; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const { run, busy } = useAction();
  const [sel, setSel] = useState<Record<string, boolean>>(Object.fromEntries(emps.filter((e) => e.shiftId === shift.id).map((e) => [e.id, true])));
  const save = () => run(async () => {
    const on = emps.filter((e) => sel[e.id]).map((e) => e.id), off = emps.filter((e) => !sel[e.id] && e.shiftId === shift.id).map((e) => e.id);
    if (on.length) await api("/hr/shifts/assign", { method: "POST", body: { shiftId: shift.id, employeeIds: on } });
    if (off.length) await api("/hr/shifts/assign", { method: "POST", body: { shiftId: null, employeeIds: off } });
    toast("حُفظ"); onDone();
  });
  return <Modal title={`موظفو «${shift.name}»`} onClose={onClose} footer={<><button className="btn" onClick={onClose}>إلغاء</button><button className="btn primary" data-assign-save disabled={busy} onClick={save}>حفظ</button></>}>
    {!emps.length ? <Empty text="لا موظفين" /> : <div className="grid" style={{ gap: 4 }} data-assign-list>{emps.map((e) => <label key={e.id} className="row"><input type="checkbox" data-assign-emp={e.name} checked={!!sel[e.id]} onChange={(x) => setSel({ ...sel, [e.id]: x.target.checked })} /> {e.name} <span className="small muted">{e.code}{e.shiftId && e.shiftId !== shift.id ? " — على وردية أخرى" : ""}</span></label>)}</div>}
  </Modal>;
}
