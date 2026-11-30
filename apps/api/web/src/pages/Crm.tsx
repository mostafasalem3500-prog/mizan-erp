/**
 * 3.69.0 — customer relationship management, inside the program: the board (what is open, what was won and lost, what
 * needs attention), leads and turning one into a customer and an opportunity, the pipeline as a board to drag across,
 * an opportunity's page (its stage, its documents — a quotation written here carries the opportunity, and the invoice it
 * becomes wins it — its activities, notes and files), the stages and the public form.
 */
import React, { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api, q, useFetch, useAction, useCompanyContext, useToast, Modal, Field, Input, Select, NumInput, money, Loading, Empty, DateRange, ExportBtn, PrintBtn, Tabs, SearchBox, today, monthStart, confirmDlg, Picker, partnerFetcher, useTabParam, useNewParam, KIND_AR, STATUS_AR, fmtDT, matches } from "../lib";
import { nn, Fact } from "./Round368";
import { RecordPanel } from "./RecordPanel";
import { DocEditor } from "./Documents";

const LEAD_TONE: Record<string, string> = { NEW: "blue", CONTACTED: "amber", QUALIFIED: "teal", UNQUALIFIED: "gray", CONVERTED: "green" };
const RATING_TONE: Record<string, string> = { HOT: "red", WARM: "amber", COLD: "gray" };
const OPP_TONE: Record<string, string> = { OPEN: "blue", WON: "green", LOST: "red" };
const OPP_AR: Record<string, string> = { OPEN: "مفتوحة", WON: "مكسوبة", LOST: "خاسرة" };
const useMeta = () => useFetch<any>("/crm/meta");
const opts = (m: Record<string, string> | undefined) => Object.entries(m || {}).map(([k, v]) => <option key={k} value={k}>{v}</option>);
const idle = (d: number) => (d <= 0 ? "اليوم" : d === 1 ? "أمس" : `منذ ${d} يوماً`);
function RepSelect({ meta, value, onChange, all, ...rest }: { meta: any; value: string; onChange: (v: string) => void; all?: boolean } & Record<string, any>) {
  if (!meta?.reps?.length) return null;
  return <Select {...rest} value={value} onChange={(e: any) => onChange(e.target.value)} style={{ maxWidth: 190 }}><option value="">{all ? "كل المندوبين" : "بلا مندوب"}</option>{meta.reps.map((r: any) => <option key={r.id} value={r.id}>{r.name}</option>)}</Select>;
}

// ═══════════════════════════ the board ═══════════════════════════
export function CrmDashboard() {
  const { can } = useCompanyContext();
  const meta = useMeta().data;
  const [r, setR] = useState({ from: monthStart(), to: today() });
  const [repId, setRepId] = useState("");
  const { data } = useFetch<any>(`/crm/dashboard${q({ ...r, repId: repId || undefined })}`, [r.from, r.to, repId]);
  if (!data) return <Loading />;
  const K = data.kpis, top = Math.max(1, ...data.pipeline.map((s: any) => s.amount)), A = data.attention;
  const empty = !K.open && !K.won && !K.lost && !K.openLeads && !K.newLeads;
  return (
    <div className="grid" data-crm-board>
      <div className="toolbar"><DateRange from={r.from} to={r.to} onChange={(from, to) => setR({ from, to })} />{!meta?.own && <RepSelect meta={meta} value={repId} onChange={setRepId} all />}<div className="grow" />
        {can("sales.write") && <><Link className="btn sm primary" to="/crm/leads?new=1">＋ عميل محتمل</Link><Link className="btn sm" to="/crm/pipeline?new=1">＋ فرصة</Link></>}<PrintBtn pdfName="لوحة-علاقات-العملاء" /></div>
      {meta?.own && <div className="hint">تعرض اللوحة ما يخصّك فقط.</div>}
      {empty && <div className="card"><div className="card-b"><Empty text="لا فرص ولا عملاء محتملون بعد — سجّل من يسأل عن منتجاتك «عميلاً محتملاً»، وحوّله إلى فرصة حين يجدّ، وتابعها حتى الفاتورة." /></div></div>}
      <div className="fc-kpis" data-crm-kpis>
        <div className="fc-kpi" data-kpi-open><span>الفرص المفتوحة</span><b className="num">{K.open}</b><small>بقيمة {money(K.openAmount)}</small></div>
        <div className="fc-kpi good" title="قيمة كل فرصة × احتمال فوز مرحلتها" data-kpi-weighted><span>المتوقع المرجّح</span><b className="num">{money(K.weighted)}</b><small>بحسب احتمال كل مرحلة</small></div>
        <div className="fc-kpi good" data-kpi-won><span>كُسب في الفترة</span><b className="num">{money(K.wonValue)}</b><small>{K.won} صفقة{K.avgDeal !== null ? ` · متوسطها ${money(K.avgDeal)}` : ""}</small></div>
        <div className={"fc-kpi" + (K.winRate !== null && K.winRate < 30 ? " high" : "")} title="المكسوبة ÷ (المكسوبة + الخاسرة) في الفترة"><span>نسبة الفوز</span><b className="num">{K.winRate === null ? "—" : `${K.winRate}%`}</b><small>خُسر {K.lost} بقيمة {money(K.lostValue)}</small></div>
        <div className="fc-kpi"><span>دورة البيع</span><b className="num">{K.cycleDays === null ? "—" : nn(K.cycleDays, 0)} <small>يوماً</small></b><small>من فتح الفرصة حتى كسبها</small></div>
        <div className="fc-kpi" data-kpi-leads><span>عملاء محتملون</span><b className="num">{K.openLeads}</b><small>{K.newLeads} جديد في الفترة{K.leadConversion !== null ? ` · تحوّل ${K.leadConversion}%` : ""}</small></div>
      </div>
      <div className="grid cols-2">
        <div className="card"><div className="card-h"><h3>مسار الفرص</h3><Link className="btn sm ghost" to="/crm/pipeline">افتح المسار</Link></div><div className="card-b" data-crm-funnel>
          {!data.pipeline.length ? <Empty text="لا مراحل" /> : data.pipeline.map((s: any) => <div key={s.id} className="crm-funnel-row"><div className="row between small"><span><b>{s.name}</b> <span className="muted">{s.probability}%</span></span><span className="num">{s.count} · {money(s.amount)}</span></div><div className="crm-bar"><i style={{ width: `${Math.round((s.amount / top) * 100)}%` }} /></div></div>)}
          {data.forecast.length > 0 && <div className="mt"><div className="small muted">المتوقع إغلاقه (مرجّحاً):</div><div className="pill-row">{data.forecast.map((f: any) => <span key={f.month} className="badge gray">{f.month === "—" ? "بلا موعد" : f.month}: <b className="num">{money(f.weighted)}</b> من {f.count}</span>)}</div></div>}
        </div></div>
        <div className="card"><div className="card-h"><h3>يحتاج متابعتك</h3></div><div className="card-b" data-crm-attention>
          {!A.overdue.length && !A.idle.length && !A.staleLeads.length && !A.activities.length && !A.noNext ? <Empty text="لا شيء متأخر" /> : <div className="grid" style={{ gap: 8 }}>
            {A.overdue.length > 0 && <div><span className="badge red">{A.overdue.length} فرصة فات موعد إغلاقها</span><ul className="crm-list">{A.overdue.slice(0, 5).map((o: any) => <li key={o.id}><Link to={`/crm/opportunities/${o.id}`}>{o.title}</Link> <span className="small muted">{o.customer} · {money(o.amount)} · كان {o.expectedClose}</span></li>)}</ul></div>}
            {A.idle.length > 0 && <div><span className="badge amber">{A.idle.length} فرصة بلا حركة</span><ul className="crm-list">{A.idle.slice(0, 5).map((o: any) => <li key={o.id}><Link to={`/crm/opportunities/${o.id}`}>{o.title}</Link> <span className="small muted">{o.customer} · {idle(o.idleDays)}</span></li>)}</ul></div>}
            {A.staleLeads.length > 0 && <div><span className="badge amber">{A.staleLeads.length} عميل محتمل لم يُتابَع</span><ul className="crm-list">{A.staleLeads.slice(0, 5).map((l: any) => <li key={l.id}><Link to={`/crm/leads?open=${l.id}`}>{l.name}</Link> <span className="small muted">{l.companyName || ""} · {idle(l.idleDays)}</span></li>)}</ul></div>}
            {A.activities.length > 0 && <div><span className="badge blue">{A.activities.length} نشاط خلال أسبوع</span><ul className="crm-list">{A.activities.slice(0, 6).map((a: any) => <li key={a.id}><Link to={a.entity === "crm_opp" ? `/crm/opportunities/${a.entityId}` : `/crm/leads?open=${a.entityId}`}>{a.title}</Link> <span className={"small " + (a.late ? "neg-val" : "muted")}>{a.dueDate}{a.late ? " — فات موعده" : ""} · {a.recordLabel || ""}</span></li>)}</ul></div>}
            {A.noNext > 0 && <div className="small muted">{A.noNext} فرصة مفتوحة بلا نشاط قادم محدَّد — حدّد لكل فرصة خطوتها التالية.</div>}
          </div>}
        </div></div>
      </div>
      <div className="grid cols-2">
        <div className="card"><div className="card-h"><h3>حسب المندوب</h3>{data.byRep.length > 0 && <ExportBtn name="علاقات العملاء حسب المندوب" rows={() => data.byRep.map((x: any) => ({ المندوب: x.name, "فرص مفتوحة": x.open, "قيمتها": x.openAmount, "المرجّح": x.weighted, "كُسب": x.won, "قيمة المكسوب": x.wonValue, "خُسر": x.lost, "نسبة الفوز %": x.winRate, "عملاء محتملون": x.leads }))} />}</div>
          {!data.byRep.length ? <Empty /> : <div className="table-wrap"><table className="tbl compact" data-crm-reps><thead><tr><th>المندوب</th><th className="n">مفتوحة</th><th className="n">المرجّح</th><th className="n">كُسب</th><th className="n">قيمته</th><th className="n">نسبة الفوز</th><th className="n">محتملون</th></tr></thead>
            <tbody>{data.byRep.map((x: any) => <tr key={x.repId || "none"}><td>{x.repId ? <Link to={`/sales-reps/${x.repId}`}>{x.name}</Link> : <span className="muted">{x.name}</span>}</td><td className="n">{x.open}</td><td className="n">{money(x.weighted, true)}</td><td className="n">{x.won}</td><td className="n">{money(x.wonValue, true)}</td><td className="n">{x.winRate === null ? "—" : `${x.winRate}%`}</td><td className="n">{x.leads}</td></tr>)}</tbody></table></div>}</div>
        <div className="card"><div className="card-h"><h3>حسب المصدر</h3></div>
          {!data.bySource.length ? <Empty text="لا عملاء محتملون في الفترة" /> : <div className="table-wrap"><table className="tbl compact" data-crm-sources><thead><tr><th>المصدر</th><th className="n">محتملون</th><th className="n">تحوّلوا</th><th className="n">نسبة التحويل</th><th className="n">صفقات مكسوبة</th><th className="n">قيمتها</th></tr></thead>
            <tbody>{data.bySource.map((x: any) => <tr key={x.source}><td>{x.name}</td><td className="n">{x.leads}</td><td className="n">{x.converted}</td><td className="n">{x.conversionPct === null ? "—" : `${x.conversionPct}%`}</td><td className="n">{x.won}</td><td className="n">{money(x.wonValue, true)}</td></tr>)}</tbody></table></div>}
          {data.lostReasons.length > 0 && <div className="card-b"><div className="small muted">لماذا خسرنا:</div><div className="pill-row" data-crm-lost>{data.lostReasons.map((x: any) => <span key={x.reason} className="badge red">{x.name}: {x.count} ({money(x.amount)})</span>)}</div></div>}</div>
      </div>
    </div>
  );
}

// ═══════════════════════════ leads ═══════════════════════════
export function LeadsPage() {
  const { can } = useCompanyContext();
  const meta = useMeta().data;
  const [status, setStatus] = useTabParam("OPEN");
  const [text, setText] = useState("");
  const [repId, setRepId] = useState("");
  const { data, reload } = useFetch<any>(`/crm/leads${q({ repId: repId || undefined })}`, [repId]);
  const [edit, setEdit] = useState<any>(null);
  const [open, setOpen] = useState<string | null>(new URLSearchParams(location.search).get("open"));
  const [convert, setConvert] = useState<any>(null);
  useNewParam(() => { if (can("sales.write")) setEdit({}); });
  const W = can("sales.write");
  const rows = useMemo(() => (data?.rows || []).filter((l: any) => (status === "ALL" || (status === "OPEN" ? ["NEW", "CONTACTED", "QUALIFIED"].includes(l.status) : l.status === status)) && matches(l, text, ["name", "companyName", "phone", "email", "number", "interest", "city"])), [data, status, text]);
  const C = data?.counts || {};
  const tabs = [{ key: "OPEN", label: `قيد المتابعة (${(C.NEW || 0) + (C.CONTACTED || 0) + (C.QUALIFIED || 0)})` }, { key: "NEW", label: `جديد (${C.NEW || 0})` }, { key: "CONTACTED", label: `تم التواصل (${C.CONTACTED || 0})` }, { key: "QUALIFIED", label: `مؤهَّل (${C.QUALIFIED || 0})` }, { key: "CONVERTED", label: `تحوّل (${C.CONVERTED || 0})` }, { key: "UNQUALIFIED", label: `مستبعد (${C.UNQUALIFIED || 0})` }, { key: "ALL", label: "الكل" }];
  return (
    <div className="card" data-crm-leads>
      <div className="card-h"><h3>العملاء المحتملون</h3>{W && <button className="btn sm primary" data-lead-new onClick={() => setEdit({})}>＋ عميل محتمل</button>}</div>
      <div className="card-b">
        <Tabs tabs={tabs} value={status} onChange={setStatus} />
        <div className="toolbar"><SearchBox value={text} onChange={setText} placeholder="بحث بالاسم أو الجوال أو الجهة" />{!meta?.own && <RepSelect meta={meta} value={repId} onChange={setRepId} all />}<div className="grow" />
          {data && <ExportBtn name="العملاء المحتملون" rows={() => rows.map((l: any) => ({ الرقم: l.number, الاسم: l.name, الجهة: l.companyName, الجوال: l.phone, البريد: l.email, المدينة: l.city, المصدر: l.sourceName, الحالة: l.statusName, الاهتمام: l.ratingName, "يهتم بـ": l.interest, "القيمة المتوقعة": l.expectedValue, المندوب: l.repName, "آخر حركة": l.touched?.slice(0, 10), "النشاط القادم": l.nextActivity }))} />}</div>
        {!data ? <Loading /> : !rows.length ? <Empty text={status === "OPEN" ? "لا عملاء محتملون قيد المتابعة" : "لا شيء هنا"} /> : <div className="table-wrap"><table className="tbl" data-leads-table><thead><tr><th>العميل المحتمل</th><th>التواصل</th><th>المصدر</th><th>يهتم بـ</th><th className="n">القيمة المتوقعة</th><th>الحالة</th><th>المتابعة</th><th /></tr></thead>
          <tbody>{rows.map((l: any) => <tr key={l.id} data-lead={l.number}>
            <td><button className="link-btn" data-lead-open onClick={() => setOpen(l.id)}><b>{l.name}</b></button><div className="small muted">{l.number}{l.companyName ? ` · ${l.companyName}` : ""}{l.via === "FORM" ? " · من نموذج الموقع" : ""}</div></td>
            <td className="small">{l.phone && <div className="num">{l.phone}</div>}{l.email && <div>{l.email}</div>}{l.city && <div className="muted">{l.city}</div>}</td>
            <td className="small">{l.sourceName}{l.repName && <div className="muted">🤝 {l.repName}</div>}</td>
            <td className="small" style={{ maxWidth: 220 }}>{l.interest || "—"}</td><td className="n">{money(l.expectedValue, true)}</td>
            <td><span className={`badge ${LEAD_TONE[l.status]}`} data-lead-status>{l.statusName}</span> <span className={`badge ${RATING_TONE[l.rating]}`}>{l.ratingName}</span>{l.oppNumber && <div className="small"><Link to={`/crm/opportunities/${l.opportunityId}`}>{l.oppNumber}</Link></div>}</td>
            <td className="small">{l.nextActivity ? <span className={l.nextActivity < today() ? "neg-val" : ""}>نشاط {l.nextActivity}</span> : l.status === "CONVERTED" || l.status === "UNQUALIFIED" ? "—" : <span className="muted">بلا نشاط قادم</span>}<div className="muted">آخر حركة {idle(l.idleDays)}</div></td>
            <td style={{ whiteSpace: "nowrap" }}>{W && !["CONVERTED", "UNQUALIFIED"].includes(l.status) && <button className="btn sm primary" data-lead-convert onClick={() => setConvert(l)}>تحويل</button>}</td></tr>)}</tbody></table></div>}
      </div>
      {edit && <LeadModal lead={edit} meta={meta} onClose={(s) => { setEdit(null); if (s) reload(); }} />}
      {open && <LeadPanel id={open} meta={meta} onClose={(s) => { setOpen(null); if (s) reload(); }} onEdit={(l) => { setOpen(null); setEdit(l); }} onConvert={(l) => { setOpen(null); setConvert(l); }} />}
      {convert && <ConvertModal lead={convert} meta={meta} onClose={(s) => { setConvert(null); if (s) reload(); }} />}
    </div>
  );
}
function LeadModal({ lead, meta, onClose }: { lead: any; meta: any; onClose: (s?: boolean) => void }) {
  const [f, setF] = useState<any>({ name: lead.name || "", companyName: lead.companyName || "", jobTitle: lead.jobTitle || "", phone: lead.phone || "", email: lead.email || "", city: lead.city || "", source: lead.source || "CALL", campaign: lead.campaign || "", rating: lead.rating || "WARM", interest: lead.interest || "", expectedValue: lead.expectedValue || "", salesRepId: lead.salesRepId ?? (meta?.myRepId || ""), notes: lead.notes || "" });
  const { run, busy } = useAction();
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  const save = () => run(async () => { await api(lead.id ? `/crm/leads/${lead.id}` : "/crm/leads", { method: lead.id ? "PUT" : "POST", body: { ...f, salesRepId: f.salesRepId || null } }); onClose(true); }, "حُفظ");
  return (
    <Modal wide title={lead.id ? `تعديل — ${lead.name}` : "عميل محتمل جديد"} onClose={() => onClose()} footer={<><div className="grow" /><button className="btn" onClick={() => onClose()}>إلغاء</button><button className="btn primary" data-lead-save disabled={busy || !f.name.trim()} onClick={save}>حفظ</button></>}>
      <div className="form-grid">
        <Field label="الاسم"><Input data-lead-name autoFocus value={f.name} onChange={set("name")} /></Field>
        <Field label="الجهة / الشركة"><Input data-lead-company value={f.companyName} onChange={set("companyName")} /></Field>
        <Field label="المسمى الوظيفي"><Input value={f.jobTitle} onChange={set("jobTitle")} /></Field>
        <Field label="الجوال"><Input data-lead-phone inputMode="tel" value={f.phone} onChange={set("phone")} /></Field>
        <Field label="البريد الإلكتروني"><Input type="email" value={f.email} onChange={set("email")} /></Field>
        <Field label="المدينة"><Input value={f.city} onChange={set("city")} /></Field>
        <Field label="المصدر"><Select data-lead-source value={f.source} onChange={set("source")}>{opts(meta?.sources)}</Select></Field>
        <Field label="الحملة" hint="اختياري: اسم الإعلان أو المعرض"><Input value={f.campaign} onChange={set("campaign")} /></Field>
        <Field label="درجة الاهتمام"><Select value={f.rating} onChange={set("rating")}>{opts(meta?.ratings)}</Select></Field>
        <Field label="القيمة المتوقعة"><NumInput data-lead-value value={f.expectedValue} onChange={set("expectedValue")} /></Field>
        {!meta?.own && meta?.reps?.length > 0 && <Field label="المندوب"><RepSelect meta={meta} value={f.salesRepId || ""} onChange={(v) => setF({ ...f, salesRepId: v })} /></Field>}
        <Field label="يهتم بـ" span2><Input data-lead-interest value={f.interest} onChange={set("interest")} placeholder="ما الذي يسأل عنه؟" /></Field>
        <Field label="ملاحظات" span3><textarea className="input" rows={2} value={f.notes} onChange={set("notes")} /></Field>
      </div>
    </Modal>
  );
}
function LeadPanel({ id, meta, onClose, onEdit, onConvert }: { id: string; meta: any; onClose: (s?: boolean) => void; onEdit: (l: any) => void; onConvert: (l: any) => void }) {
  const { can } = useCompanyContext();
  const { data: l, reload } = useFetch<any>(`/crm/leads/${id}`, [id]);
  const { run, busy } = useAction();
  const [drop, setDrop] = useState(false);
  const [reason, setReason] = useState("NO_RESPONSE");
  const [changed, setChanged] = useState(false);
  const W = can("sales.write");
  if (!l) return <Modal wide title="عميل محتمل" onClose={() => onClose()}><Loading /></Modal>;
  const live = !["CONVERTED", "UNQUALIFIED"].includes(l.status);
  const setStatus = (status: string, extra: any = {}) => run(async () => { await api(`/crm/leads/${l.id}/status`, { body: { status, ...extra } }); setChanged(true); setDrop(false); reload(); }, "تم");
  return (
    <Modal wide title={<>{l.name} <span className="small muted num">{l.number}</span> <span className={`badge ${LEAD_TONE[l.status]}`}>{l.statusName}</span></>} onClose={() => onClose(changed)}
      footer={<>{W && l.status !== "CONVERTED" && <button className="btn danger" disabled={busy} data-lead-delete onClick={() => confirmDlg("حذف العميل المحتمل؟") && run(async () => { await api(`/crm/leads/${l.id}`, { method: "DELETE" }); onClose(true); }, "حُذف")}>حذف</button>}<div className="grow" />
        {W && live && <><button className="btn" onClick={() => onEdit(l)}>تعديل</button>{l.status === "NEW" && <button className="btn" data-lead-contacted disabled={busy} onClick={() => setStatus("CONTACTED")}>تم التواصل</button>}{l.status !== "QUALIFIED" && <button className="btn" data-lead-qualified disabled={busy} onClick={() => setStatus("QUALIFIED")}>مؤهَّل</button>}<button className="btn" data-lead-drop onClick={() => setDrop(true)}>استبعاد</button><button className="btn primary" data-lead-convert-2 onClick={() => onConvert(l)}>تحويل إلى فرصة</button></>}
        {W && l.status === "UNQUALIFIED" && <button className="btn" disabled={busy} onClick={() => setStatus("NEW")}>إعادة للمتابعة</button>}</>}>
      {l.duplicates?.length > 0 && <div className="alert warn small" data-lead-dup>معروف من قبل بالجوال أو البريد نفسه: {l.duplicates.map((d: any, i: number) => <span key={i}>{i > 0 && "، "}{d.kind === "partner" ? <Link to={`/customers/${d.id}`}>{d.label}</Link> : d.label} ({d.status})</span>)}</div>}
      <div className="facts">
        <Fact label="الجهة">{l.companyName}</Fact><Fact label="المسمى">{l.jobTitle}</Fact><Fact label="الجوال"><span className="num">{l.phone}</span></Fact><Fact label="البريد">{l.email}</Fact><Fact label="المدينة">{l.city}</Fact>
        <Fact label="المصدر">{l.sourceName}{l.campaign ? ` — ${l.campaign}` : ""}</Fact><Fact label="درجة الاهتمام"><span className={`badge ${RATING_TONE[l.rating]}`}>{l.ratingName}</span></Fact><Fact label="القيمة المتوقعة">{money(l.expectedValue)}</Fact><Fact label="المندوب">{l.repName}</Fact>
        <Fact label="سُجّل">{l.createdAt?.slice(0, 10)}{l.via === "FORM" ? " (نموذج الموقع)" : l.createdBy ? ` — ${l.createdBy}` : ""}</Fact>
        {l.status === "CONVERTED" && <Fact label="تحوّل إلى">{l.partnerId ? <Link to={`/customers/${l.partnerId}`}>{l.partnerName}</Link> : "—"}{l.opportunityId && <> · <Link to={`/crm/opportunities/${l.opportunityId}`}>{l.oppNumber}</Link></>}</Fact>}
        {l.status === "UNQUALIFIED" && <Fact label="سبب الاستبعاد">{meta?.lostReasons?.[l.lostReason] || l.lostReason}</Fact>}
        <Fact label="يهتم بـ" wide>{l.interest}</Fact>{l.notes && <Fact label="ملاحظات" wide>{l.notes}</Fact>}
      </div>
      {drop && <div className="card mt"><div className="card-b row" style={{ alignItems: "flex-end", flexWrap: "wrap" }}><Field label="سبب الاستبعاد"><Select data-lead-reason value={reason} onChange={(e: any) => setReason(e.target.value)}>{opts(meta?.lostReasons)}</Select></Field><button className="btn danger" data-lead-drop-ok disabled={busy} onClick={() => setStatus("UNQUALIFIED", { reason })}>استبعاد</button><button className="btn" onClick={() => setDrop(false)}>إلغاء</button></div></div>}
      <div className="mt"><RecordPanel entity="crm_lead" id={l.id} label={`العميل المحتمل ${l.name}`} canWrite={W} start="acts" /></div>
    </Modal>
  );
}
function ConvertModal({ lead, meta, onClose }: { lead: any; meta: any; onClose: (s?: boolean) => void }) {
  const nav = useNavigate();
  const { can } = useCompanyContext();
  const canNew = can("partners.write");
  const [mode, setMode] = useState<"new" | "pick" | "none">(canNew ? "new" : "pick");
  const [partner, setPartner] = useState<any>(null);
  const [withOpp, setWithOpp] = useState(true);
  const stages = (meta?.stages || []).filter((s: any) => s.kind === "OPEN" && s.isActive);
  const [f, setF] = useState<any>({ title: lead.interest || `فرصة ${lead.companyName || lead.name}`, amount: lead.expectedValue || "", expectedClose: "", stageId: "" });
  const [np, setNp] = useState<any>({ name: lead.companyName || lead.name, kind: lead.companyName ? "COMPANY" : "INDIVIDUAL" });
  const { run, busy } = useAction();
  const go = () => run(async () => {
    let partnerId = mode === "pick" ? partner?.id : null;
    if (mode === "new") partnerId = (await api("/partners", { body: { name: np.name, kind: np.kind, isCustomer: true, phone: lead.phone || undefined, email: lead.email || undefined, city: lead.city || undefined, contactName: lead.companyName ? lead.name : undefined } })).id;
    const r = await api(`/crm/leads/${lead.id}/convert`, { body: { partnerId, opportunity: withOpp ? { title: f.title, amount: f.amount, expectedClose: f.expectedClose || undefined, stageId: f.stageId || undefined } : false } });
    onClose(true);
    if (r.opportunity) nav(`/crm/opportunities/${r.opportunity.id}`);
  }, "تم التحويل");
  const bad = (mode === "pick" && !partner) || (mode === "new" && !np.name.trim()) || (mode === "none" && !withOpp) || (withOpp && !f.title.trim());
  return (
    <Modal title={`تحويل ${lead.name}`} onClose={() => onClose()} footer={<><div className="grow" /><button className="btn" onClick={() => onClose()}>إلغاء</button><button className="btn primary" data-convert-ok disabled={busy || bad} onClick={go}>تحويل</button></>}>
      <div className="hint">يصير العميل المحتمل عميلاً في ملف العملاء، وتُفتح له فرصة تتابعها حتى عرض السعر والفاتورة.</div>
      <div className="seg mt" data-convert-mode>{canNew && <button className={mode === "new" ? "on" : ""} onClick={() => setMode("new")}>عميل جديد</button>}<button className={mode === "pick" ? "on" : ""} onClick={() => setMode("pick")}>عميل موجود</button><button className={mode === "none" ? "on" : ""} onClick={() => { setMode("none"); setWithOpp(true); }}>لاحقاً</button></div>
      <div className="form-grid mt">
        {mode === "new" && <><Field label="اسم العميل" span2><Input data-convert-name value={np.name} onChange={(e: any) => setNp({ ...np, name: e.target.value })} /></Field><Field label="النوع"><Select value={np.kind} onChange={(e: any) => setNp({ ...np, kind: e.target.value })}><option value="COMPANY">منشأة</option><option value="INDIVIDUAL">فرد</option></Select></Field></>}
        {mode === "pick" && <Field label="العميل" span3><Picker value={partner} onChange={setPartner} fetcher={partnerFetcher("CUSTOMER")} label={(p: any) => p.name} placeholder="ابحث عن العميل" /></Field>}
        {mode === "none" && <div className="hint" style={{ gridColumn: "1 / -1" }}>تُفتح الفرصة باسم جهة الاتصال، ويُسجَّل العميل عند أول عرض سعر أو فاتورة.</div>}
      </div>
      <label className="check mt"><input type="checkbox" data-convert-opp checked={withOpp} disabled={mode === "none"} onChange={(e) => setWithOpp(e.target.checked)} /> افتح له فرصة بيع</label>
      {withOpp && <div className="form-grid mt">
        <Field label="عنوان الفرصة" span2><Input data-convert-title value={f.title} onChange={(e: any) => setF({ ...f, title: e.target.value })} /></Field>
        <Field label="القيمة المتوقعة"><NumInput data-convert-amount value={f.amount} onChange={(e: any) => setF({ ...f, amount: e.target.value })} /></Field>
        <Field label="المرحلة"><Select value={f.stageId} onChange={(e: any) => setF({ ...f, stageId: e.target.value })}><option value="">{stages[0]?.name || "الأولى"}</option>{stages.slice(1).map((s: any) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select></Field>
        <Field label="الإقفال المتوقع"><Input type="date" value={f.expectedClose} onChange={(e: any) => setF({ ...f, expectedClose: e.target.value })} /></Field>
      </div>}
    </Modal>
  );
}

// ═══════════════════════════ the pipeline ═══════════════════════════
function OppModal({ opp, meta, partner, onClose }: { opp: any; meta: any; partner?: any; onClose: (saved?: any) => void }) {
  const stages = (meta?.stages || []).filter((s: any) => s.kind === "OPEN" && (s.isActive || s.id === opp.stageId));
  const [p, setP] = useState<any>(partner || (opp.partnerId ? { id: opp.partnerId, name: opp.partnerName } : null));
  const [f, setF] = useState<any>({ title: opp.title || "", contactName: opp.contactName || "", contactPhone: opp.contactPhone || "", contactEmail: opp.contactEmail || "", amount: opp.amount ?? "", probability: opp.ownProbability ?? "", expectedClose: opp.expectedClose || "", stageId: opp.stageId || "", source: opp.source || "", salesRepId: opp.salesRepId ?? (meta?.myRepId || ""), nextStep: opp.nextStep || "", notes: opp.notes || "" });
  const { run, busy } = useAction();
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  const save = () => run(async () => { const r = await api(opp.id ? `/crm/opportunities/${opp.id}` : "/crm/opportunities", { method: opp.id ? "PUT" : "POST", body: { ...f, partnerId: p?.id || null, salesRepId: f.salesRepId || null, stageId: f.stageId || undefined, probability: f.probability === "" ? null : f.probability, source: f.source || null } }); onClose(r); }, "حُفظت");
  return (
    <Modal wide title={opp.id ? `تعديل — ${opp.title}` : "فرصة بيع جديدة"} onClose={() => onClose()} footer={<><div className="grow" /><button className="btn" onClick={() => onClose()}>إلغاء</button><button className="btn primary" data-opp-save disabled={busy || !f.title.trim() || (!p && !f.contactName.trim())} onClick={save}>حفظ</button></>}>
      <div className="form-grid">
        <Field label="عنوان الفرصة" span2><Input data-opp-title autoFocus value={f.title} onChange={set("title")} placeholder="مثال: توريد مكيفات للمبنى الجديد" /></Field>
        <Field label="القيمة المتوقعة (قبل الضريبة)"><NumInput data-opp-amount value={f.amount} onChange={set("amount")} /></Field>
        <Field label="العميل" span2 hint="أو اترك العميل واكتب جهة الاتصال إن لم يُسجَّل بعد"><Picker value={p} onChange={setP} fetcher={partnerFetcher("CUSTOMER")} label={(x: any) => x.name} placeholder="ابحث عن العميل" /></Field>
        <Field label="جهة الاتصال"><Input data-opp-contact value={f.contactName} onChange={set("contactName")} /></Field>
        <Field label="جوال جهة الاتصال"><Input inputMode="tel" value={f.contactPhone} onChange={set("contactPhone")} /></Field>
        <Field label="بريده"><Input type="email" value={f.contactEmail} onChange={set("contactEmail")} /></Field>
        <Field label="المرحلة"><Select data-opp-stage value={f.stageId} onChange={set("stageId")}>{!opp.id && <option value="">{stages[0]?.name || "الأولى"}</option>}{(opp.id ? stages : stages.slice(1)).map((s: any) => <option key={s.id} value={s.id}>{s.name} ({s.probability}%)</option>)}</Select></Field>
        <Field label="احتمال الفوز %" hint="اتركه فارغاً ليأخذ احتمال المرحلة"><NumInput value={f.probability} onChange={set("probability")} /></Field>
        <Field label="الإقفال المتوقع"><Input data-opp-close type="date" value={f.expectedClose} onChange={set("expectedClose")} /></Field>
        <Field label="المصدر"><Select value={f.source} onChange={set("source")}><option value="">—</option>{opts(meta?.sources)}</Select></Field>
        {!meta?.own && meta?.reps?.length > 0 && <Field label="المندوب" hint={!opp.id ? "فارغ: مندوب العميل" : undefined}><RepSelect meta={meta} value={f.salesRepId || ""} onChange={(v) => setF({ ...f, salesRepId: v })} /></Field>}
        <Field label="الخطوة التالية" span2><Input value={f.nextStep} onChange={set("nextStep")} placeholder="ما المطلوب الآن؟" /></Field>
        <Field label="ملاحظات" span3><textarea className="input" rows={2} value={f.notes} onChange={set("notes")} /></Field>
      </div>
    </Modal>
  );
}
/** Closing an opportunity: won at an amount, or lost for a reason. */
function CloseModal({ opp, kind, meta, onClose }: { opp: any; kind: "WON" | "LOST"; meta: any; onClose: (s?: boolean) => void }) {
  const stage = (meta?.stages || []).find((s: any) => s.kind === kind);
  const [f, setF] = useState<any>({ amount: opp.amount, date: today(), reason: "PRICE", competitor: "", note: "" });
  const { run, busy } = useAction();
  const go = () => run(async () => { await api(`/crm/opportunities/${opp.id}/move`, { body: { stageId: stage.id, ...(kind === "WON" ? { amount: f.amount, date: f.date } : { reason: f.reason, competitor: f.competitor, note: f.note, date: f.date }) } }); onClose(true); }, kind === "WON" ? "مبروك — كُسبت" : "سُجّلت خاسرة");
  return (
    <Modal narrow title={kind === "WON" ? `كُسبت — ${opp.title}` : `خُسرت — ${opp.title}`} onClose={() => onClose()} footer={<><div className="grow" /><button className="btn" onClick={() => onClose()}>إلغاء</button><button className={"btn " + (kind === "WON" ? "primary" : "danger")} data-close-ok disabled={busy || !stage} onClick={go}>تأكيد</button></>}>
      {kind === "WON" ? <><div className="hint">إن كتبت للعميل فاتورة من هذه الفرصة فستُكسب تلقائياً بقيمة الفاتورة. هنا تُقفلها يدوياً.</div><div className="form-grid mt"><Field label="قيمة الصفقة (قبل الضريبة)"><NumInput data-close-amount value={f.amount} onChange={(e: any) => setF({ ...f, amount: e.target.value })} /></Field><Field label="التاريخ"><Input type="date" value={f.date} onChange={(e: any) => setF({ ...f, date: e.target.value })} /></Field></div></>
        : <div className="form-grid"><Field label="سبب الخسارة"><Select data-close-reason value={f.reason} onChange={(e: any) => setF({ ...f, reason: e.target.value })}>{opts(meta?.lostReasons)}</Select></Field><Field label="المنافس"><Input value={f.competitor} onChange={(e: any) => setF({ ...f, competitor: e.target.value })} /></Field><Field label="التاريخ"><Input type="date" value={f.date} onChange={(e: any) => setF({ ...f, date: e.target.value })} /></Field><Field label="ملاحظة" span3><Input value={f.note} onChange={(e: any) => setF({ ...f, note: e.target.value })} /></Field></div>}
    </Modal>
  );
}
export function PipelinePage() {
  const { can } = useCompanyContext();
  const toast = useToast();
  const meta = useMeta().data;
  const [repId, setRepId] = useState("");
  const [view, setView] = useTabParam("board");
  const [text, setText] = useState("");
  const board = useFetch<any>(`/crm/board${q({ repId: repId || undefined })}`, [repId]);
  const closed = useFetch<any[]>(view === "closed" ? `/crm/opportunities${q({ repId: repId || undefined })}` : null, [view, repId]);
  const [edit, setEdit] = useState<any>(null);
  const [close, setClose] = useState<{ opp: any; kind: "WON" | "LOST" } | null>(null);
  const [drag, setDrag] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const nav = useNavigate();
  useNewParam(() => { if (can("sales.write")) setEdit({}); });
  const W = can("sales.write"), d = board.data;
  const find = (id: string) => d?.stages.flatMap((s: any) => s.items).find((o: any) => o.id === id);
  const move = async (oppId: string, stageId: string) => {
    const o = find(oppId); if (!o || o.stageId === stageId) return;
    if (stageId === "WON" || stageId === "LOST") return setClose({ opp: o, kind: stageId });
    try { await api(`/crm/opportunities/${oppId}/move`, { body: { stageId } }); board.reload(); } catch (e: any) { toast(e.message, "err"); }
  };
  const drop = (stageId: string) => (e: React.DragEvent) => { e.preventDefault(); const id = e.dataTransfer.getData("text/plain") || drag; setDrag(null); setOver(null); if (id) move(id, stageId); };
  const allow = (stageId: string) => (e: React.DragEvent) => { if (!drag) return; e.preventDefault(); if (over !== stageId) setOver(stageId); };
  const open = (d?.stages || []).filter((s: any) => s.id !== "stray");
  const all = useMemo(() => (closed.data || []).filter((o: any) => o.status !== "OPEN" && matches(o, text, ["title", "customer", "number", "repName"])), [closed.data, text]);
  return (
    <div className="grid" data-crm-pipeline>
      <div className="toolbar"><div className="seg"><button className={view === "board" ? "on" : ""} onClick={() => setView("board")}>المسار</button><button className={view === "list" ? "on" : ""} data-pipe-list onClick={() => setView("list")}>قائمة</button><button className={view === "closed" ? "on" : ""} data-pipe-closed onClick={() => setView("closed")}>المقفلة</button></div>
        {!meta?.own && <RepSelect meta={meta} value={repId} onChange={setRepId} all />}{view !== "board" && <SearchBox value={text} onChange={setText} placeholder="بحث" />}<div className="grow" />
        {d && <span className="small muted" data-pipe-totals>{d.totals.count} فرصة · {money(d.totals.amount)} · المرجّح <b className="num">{money(d.totals.weighted)}</b></span>}
        {W && <button className="btn sm primary" data-opp-new onClick={() => setEdit({})}>＋ فرصة</button>}</div>
      {!d ? <Loading /> : view === "board" ? <>
        {drag && <div className="crm-dropzones no-print"><div className={"crm-dz won" + (over === "WON" ? " over" : "")} data-dz-won onDragOver={allow("WON")} onDrop={drop("WON")}>✓ مكسوبة</div><div className={"crm-dz lost" + (over === "LOST" ? " over" : "")} data-dz-lost onDragOver={allow("LOST")} onDrop={drop("LOST")}>✗ خاسرة</div></div>}
        <div className="crm-board" data-board>{d.stages.map((s: any) => (
          <div key={s.id} className={"crm-col" + (over === s.id ? " over" : "")} data-crm-col={s.name} onDragOver={s.id === "stray" ? undefined : allow(s.id)} onDrop={s.id === "stray" ? undefined : drop(s.id)}>
            <div className="crm-col-h"><div className="row between"><b>{s.name}</b><span className="badge gray">{s.count}</span></div><div className="small muted"><span className="num">{money(s.amount)}</span>{s.id !== "stray" && <> · {s.probability}% ← <span className="num">{money(s.weighted)}</span></>}</div></div>
            <div className="crm-col-b">{s.items.map((o: any) => (
              <div key={o.id} className={"crm-card" + (o.overdue ? " late" : "") + (drag === o.id ? " dragging" : "")} data-opp-card={o.number} draggable={W} onDragStart={(e) => { e.dataTransfer.setData("text/plain", o.id); e.dataTransfer.effectAllowed = "move"; setDrag(o.id); }} onDragEnd={() => { setDrag(null); setOver(null); }}>
                <Link to={`/crm/opportunities/${o.id}`} className="crm-card-t" draggable={false}>{o.title}</Link>
                <div className="small muted">{o.customer}{o.repName ? ` · ${o.repName}` : ""}</div>
                <div className="row between"><b className="num">{money(o.amount)}</b>{o.expectedClose && <span className={"small " + (o.overdue ? "neg-val" : "muted")} title="الإقفال المتوقع">⏱ {o.expectedClose}</span>}</div>
                <div className="pill-row small">{o.quotationNumber && <span className="badge teal">{o.quotationNumber}</span>}{o.nextActivity ? <span className={"badge " + (o.nextActivity < today() ? "red" : "blue")}>نشاط {o.nextActivity}</span> : <span className="badge gray">بلا نشاط قادم</span>}{o.idleDays >= (meta?.settings?.idleDays || 14) && <span className="badge amber">ساكنة {o.idleDays} يوماً</span>}</div>
                {W && <div className="crm-card-a no-print"><select className="input" data-opp-move aria-label="نقل إلى مرحلة" value="" onChange={(e) => e.target.value && move(o.id, e.target.value)}><option value="">نقل إلى…</option>{open.filter((x: any) => x.id !== o.stageId).map((x: any) => <option key={x.id} value={x.id}>{x.name}</option>)}<option value="WON">✓ مكسوبة</option><option value="LOST">✗ خاسرة</option></select></div>}
              </div>))}
              {!s.items.length && <div className="small muted" style={{ padding: 8, textAlign: "center" }}>—</div>}</div>
          </div>))}</div>
        {!d.totals.count && <Empty text="لا فرص مفتوحة — أضف فرصة، أو حوّل عميلاً محتملاً" />}
      </> : view === "list" ? <div className="card"><div className="card-h"><h3>الفرص المفتوحة</h3><ExportBtn name="الفرص المفتوحة" rows={() => d.stages.flatMap((s: any) => s.items).map((o: any) => ({ الرقم: o.number, الفرصة: o.title, العميل: o.customer, المرحلة: o.stageName, القيمة: o.amount, "الاحتمال %": o.probability, المرجّح: o.weighted, "الإقفال المتوقع": o.expectedClose, المندوب: o.repName, "عرض السعر": o.quotationNumber, "النشاط القادم": o.nextActivity, "أيام في المرحلة": o.daysInStage }))} /></div>
        <div className="table-wrap"><table className="tbl" data-opps-table><thead><tr><th>الفرصة</th><th>العميل</th><th>المرحلة</th><th className="n">القيمة</th><th className="n">المرجّح</th><th>الإقفال المتوقع</th><th>المندوب</th><th>المتابعة</th></tr></thead>
          <tbody>{d.stages.flatMap((s: any) => s.items).filter((o: any) => matches(o, text, ["title", "customer", "number", "repName"])).map((o: any) => <tr key={o.id} data-opp-row={o.number} style={{ cursor: "pointer" }} onClick={() => nav(`/crm/opportunities/${o.id}`)}><td><b>{o.title}</b><div className="small muted">{o.number}</div></td><td>{o.customer}</td><td><span className="badge blue">{o.stageName}</span> <span className="small muted">{o.probability}%</span></td><td className="n">{money(o.amount)}</td><td className="n">{money(o.weighted)}</td><td className={"small" + (o.overdue ? " neg-val" : "")}>{o.expectedClose || "—"}</td><td className="small">{o.repName || "—"}</td><td className="small">{o.nextActivity ? `نشاط ${o.nextActivity}` : <span className="muted">بلا نشاط قادم</span>}</td></tr>)}</tbody></table></div></div>
        : <div className="card"><div className="card-h"><h3>الفرص المقفلة</h3>{closed.data && <ExportBtn name="الفرص المقفلة" rows={() => all.map((o: any) => ({ الرقم: o.number, الفرصة: o.title, العميل: o.customer, النتيجة: OPP_AR[o.status], "القيمة": o.status === "WON" ? o.wonAmount ?? o.amount : o.amount, "أُقفلت": o.closedAt, "سبب الخسارة": o.lostReasonName, المنافس: o.competitor, المندوب: o.repName, الفاتورة: o.invoiceNumber, "العمر (يوم)": o.ageDays }))} />}</div>
          {!closed.data ? <Loading /> : !all.length ? <Empty text="لا فرص مقفلة" /> : <div className="table-wrap"><table className="tbl" data-closed-table><thead><tr><th>الفرصة</th><th>العميل</th><th>النتيجة</th><th className="n">القيمة</th><th>أُقفلت</th><th>السبب / الفاتورة</th><th>المندوب</th></tr></thead>
            <tbody>{all.map((o: any) => <tr key={o.id} style={{ cursor: "pointer" }} onClick={() => nav(`/crm/opportunities/${o.id}`)}><td><b>{o.title}</b><div className="small muted">{o.number}</div></td><td>{o.customer}</td><td><span className={`badge ${OPP_TONE[o.status]}`}>{OPP_AR[o.status]}</span></td><td className="n">{money(o.status === "WON" ? o.wonAmount ?? o.amount : o.amount)}</td><td className="small">{o.closedAt}</td><td className="small">{o.status === "LOST" ? `${o.lostReasonName || ""}${o.competitor ? ` — ${o.competitor}` : ""}` : o.invoiceNumber || "—"}</td><td className="small">{o.repName || "—"}</td></tr>)}</tbody></table></div>}</div>}
      {edit && <OppModal opp={edit} meta={meta} onClose={(r) => { setEdit(null); if (r) { board.reload(); if (!edit.id && r.id) nav(`/crm/opportunities/${r.id}`); } }} />}
      {close && <CloseModal opp={close.opp} kind={close.kind} meta={meta} onClose={(s) => { setClose(null); if (s) { board.reload(); closed.reload(); } }} />}
    </div>
  );
}

// ═══════════════════════════ one opportunity ═══════════════════════════
export function OpportunityPage() {
  const { id } = useParams();
  const nav = useNavigate();
  const { can } = useCompanyContext();
  const meta = useMeta().data;
  const { data: o, reload, error } = useFetch<any>(`/crm/opportunities/${id}`, [id]) as any;
  const { run, busy } = useAction();
  const [edit, setEdit] = useState(false);
  const [close, setClose] = useState<"WON" | "LOST" | null>(null);
  const [doc, setDoc] = useState<{ kind: string; partner: any } | null>(null);
  if (error) return <Empty text="الفرصة غير موجودة" />;
  if (!o) return <Loading />;
  const W = can("sales.write"), isOpen = o.status === "OPEN";
  const stages = (meta?.stages || []).filter((s: any) => s.kind === "OPEN" && (s.isActive || s.id === o.stageId));
  const at = stages.findIndex((s: any) => s.id === o.stageId);
  const move = (stageId: string) => run(async () => { await api(`/crm/opportunities/${o.id}/move`, { body: { stageId } }); reload(); }, "نُقلت");
  // the document opens on the customer's own file, so his currency and price list apply as in any other sale
  const newDoc = (kind: string) => { if (o.partner && !o.partner.isActive) return alert("العميل موقوف — أعد تفعيله أولاً"); if (!o.partnerId) return setDoc({ kind, partner: null }); api(`/partners/${o.partnerId}`).then((p) => setDoc({ kind, partner: p })).catch(() => setDoc({ kind, partner: { id: o.partnerId, name: o.partnerName } })); };
  return (
    <div className="grid" data-crm-opp={o.number}>
      <div className="card"><div className="card-b">
        <div className="profile-h">
          <div><h2>{o.title} <span className="small muted num">{o.number}</span> <span className={`badge ${OPP_TONE[o.status]}`} data-opp-status>{OPP_AR[o.status]}</span></h2>
            <div className="meta"><span>العميل: <b>{o.partnerId ? <Link to={`/customers/${o.partnerId}`}>{o.partnerName}</Link> : o.contactName || "—"}</b>{!o.partnerId && <span className="muted"> (لم يُسجَّل عميلاً بعد)</span>}</span>{o.contactPhone && <span>📞 <span className="num">{o.contactPhone}</span></span>}{o.repName && <span>🤝 {o.repName}</span>}{o.leadId && <span><Link to={`/crm/leads?open=${o.leadId}`}>العميل المحتمل الذي جاءت منه</Link></span>}</div></div>
          <div className="row no-print"><button className="btn sm" onClick={() => nav("/crm/pipeline")}>← المسار</button></div>
        </div>
        {isOpen ? <div className="crm-steps mt" data-opp-steps>{stages.map((s: any, i: number) => <button key={s.id} className={"crm-step" + (i < at ? " done" : i === at ? " on" : "")} disabled={!W || busy || i === at} title={`احتمال الفوز ${s.probability}%`} onClick={() => move(s.id)}>{s.name}</button>)}
          {W && <><button className="crm-step won" data-opp-won onClick={() => setClose("WON")}>✓ مكسوبة</button><button className="crm-step lost" data-opp-lost onClick={() => setClose("LOST")}>✗ خاسرة</button></>}</div>
          : <div className={"alert mt " + (o.status === "WON" ? "ok" : "warn")} data-opp-closed>{o.status === "WON" ? <>كُسبت في {o.closedAt} بقيمة <b className="num">{money(o.wonAmount ?? o.amount)}</b>{o.invoiceId && <> — الفاتورة <Link to={`/doc/${o.invoiceId}`}>{o.invoiceNumber}</Link></>}</> : <>خُسرت في {o.closedAt}: <b>{o.lostReasonName}</b>{o.competitor ? ` — ذهبت إلى ${o.competitor}` : ""}{o.lostNote ? ` — ${o.lostNote}` : ""}</>}
            {W && !(o.status === "WON" && o.invoiceId) && <button className="btn sm" style={{ marginInlineStart: 10 }} data-opp-reopen disabled={busy} onClick={() => run(async () => { await api(`/crm/opportunities/${o.id}/reopen`, { body: {} }); reload(); }, "أُعيد فتحها")}>إعادة فتح</button>}</div>}
        {W && <div className="action-bar mt no-print">
          {isOpen && <button className="btn sm primary" data-opp-quote onClick={() => newDoc("QUOTATION")}>📝 عرض سعر</button>}
          {o.status !== "LOST" && !o.invoiceId && <button className="btn sm" data-opp-invoice onClick={() => newDoc("INVOICE")}>🧾 فاتورة مبيعات</button>}
          {isOpen && <button className="btn sm" data-opp-edit onClick={() => setEdit(true)}>✏ تعديل</button>}
          {!o.documents.length && <button className="btn sm danger" data-opp-delete disabled={busy} onClick={() => confirmDlg("حذف الفرصة؟") && run(async () => { await api(`/crm/opportunities/${o.id}`, { method: "DELETE" }); nav("/crm/pipeline"); }, "حُذفت")}>حذف</button>}
        </div>}
      </div></div>
      <div className="card"><div className="card-b"><div className="facts" data-opp-facts>
        <Fact label="القيمة المتوقعة"><span className="num">{money(o.amount)}</span></Fact><Fact label="احتمال الفوز">{o.probability}%{o.ownProbability === null && isOpen ? " (المرحلة)" : ""}</Fact><Fact label="المرجّح"><span className="num">{money(o.weighted)}</span></Fact>
        <Fact label="الإقفال المتوقع"><span className={o.overdue ? "neg-val" : ""}>{o.expectedClose || "—"}{o.overdue ? " — فات" : ""}</span></Fact><Fact label="المرحلة">{o.stageName}{isOpen ? ` — منذ ${o.daysInStage} يوماً` : ""}</Fact><Fact label="عمر الفرصة">{o.ageDays} يوماً</Fact>
        <Fact label="المصدر">{o.sourceName}</Fact><Fact label="المندوب">{o.repName}</Fact><Fact label="جهة الاتصال">{o.contactName}{o.contactEmail ? ` — ${o.contactEmail}` : ""}</Fact>
        <Fact label="الخطوة التالية" wide>{o.nextStep}</Fact>{o.notes && <Fact label="ملاحظات" wide>{o.notes}</Fact>}
      </div></div></div>
      <div className="grid cols-2">
        <div className="card"><div className="card-h"><h3>مستندات الفرصة</h3></div>
          {!o.documents.length ? <Empty text="لا عروض أسعار ولا فواتير بعد — اكتب عرض السعر من هنا فيُربط بالفرصة وتنتقل إلى مرحلته" /> : <div className="table-wrap"><table className="tbl compact" data-opp-docs><thead><tr><th>المستند</th><th>النوع</th><th>التاريخ</th><th>الحالة</th><th className="n">قبل الضريبة</th></tr></thead>
            <tbody>{o.documents.map((x: any) => <tr key={x.id}><td><Link to={`/doc/${x.id}`}>{x.number || "مسودة"}</Link></td><td>{KIND_AR[x.kind] || x.kind}</td><td className="small">{x.date}</td><td><span className="badge gray">{STATUS_AR[x.status] || x.status}</span></td><td className="n">{money(x.net)}</td></tr>)}</tbody></table></div>}
          {o.partner && <div className="card-b"><div className="facts"><Fact label="مبيعاتنا له حتى الآن"><span className="num">{money(o.partner.sales)}</span></Fact><Fact label="مستحق عليه"><span className={"num" + (o.partner.due > 0 ? " neg-val" : "")}>{money(o.partner.due)}</span></Fact><Fact label="آخر فاتورة">{o.partner.lastInvoice || "—"}</Fact></div></div>}</div>
        <div className="card"><div className="card-h"><h3>مسيرتها</h3></div><div className="card-b"><ul className="crm-list" data-opp-history>{[...o.history].reverse().map((h: any, i: number) => <li key={i}><span className="small muted">{fmtDT(h.at)}</span> — {h.from ? <>{h.reopened ? "أُعيد فتحها: " : ""}{h.from} ← <b>{h.to}</b></> : <>فُتحت في <b>{h.to}</b></>} <span className="small muted">{h.by}</span></li>)}</ul></div></div>
      </div>
      <RecordPanel entity="crm_opp" id={o.id} label={`الفرصة ${o.title}`} canWrite={W} start="acts" />
      {edit && <OppModal opp={o} meta={meta} onClose={(r) => { setEdit(false); if (r) reload(); }} />}
      {close && <CloseModal opp={o} kind={close} meta={meta} onClose={(s) => { setClose(null); if (s) reload(); }} />}
      {doc && <DocEditor direction="SALE" kind={doc.kind} crmOppId={o.id} prefill={{ partner: doc.partner }} onClose={(s) => { setDoc(null); if (s) reload(); }} />}
    </div>
  );
}

// ═══════════════════════════ what a customer's file shows of the relationship ═══════════════════════════
export function PartnerCrmCard({ partner }: { partner: any }) {
  const { can } = useCompanyContext();
  const meta = useMeta().data;
  const { data, reload } = useFetch<any>(`/crm/partners/${partner.id}`, [partner.id]);
  const [add, setAdd] = useState(false);
  if (!data || (!data.opportunities.length && !can("sales.write"))) return null;
  return (
    <div className="card no-print" data-partner-crm>
      <div className="card-h"><h3>فرص البيع والعلاقة</h3><div className="row">{data.lead && <span className="small muted">جاء من {data.lead.sourceName} ({data.lead.number})</span>}{can("sales.write") && partner.isActive && <button className="btn sm" data-partner-opp-new onClick={() => setAdd(true)}>＋ فرصة</button>}</div></div>
      {!data.opportunities.length ? <div className="card-b small muted">لا فرص بيع مسجلة لهذا العميل.</div> : <div className="table-wrap"><table className="tbl compact"><thead><tr><th>الفرصة</th><th>المرحلة</th><th className="n">القيمة</th><th>الإقفال المتوقع</th><th>المتابعة</th></tr></thead>
        <tbody>{data.opportunities.map((o: any) => <tr key={o.id}><td><Link to={`/crm/opportunities/${o.id}`}>{o.title}</Link> <span className="small muted">{o.number}</span></td><td><span className={`badge ${OPP_TONE[o.status]}`}>{o.status === "OPEN" ? o.stageName : OPP_AR[o.status]}</span></td><td className="n">{money(o.status === "WON" ? o.wonAmount ?? o.amount : o.amount)}</td><td className="small">{o.status === "OPEN" ? o.expectedClose || "—" : o.closedAt}</td><td className="small">{o.status === "OPEN" ? (o.nextActivity ? `نشاط ${o.nextActivity}` : "بلا نشاط قادم") : o.lostReasonName || o.invoiceNumber || ""}</td></tr>)}</tbody></table></div>}
      {data.totals && (data.totals.open > 0 || data.totals.won > 0) && <div className="card-b small muted">مفتوح {data.totals.open} بقيمة {money(data.totals.openAmount)} · كُسب {data.totals.won} بقيمة {money(data.totals.wonValue)}{data.totals.lost ? ` · خُسر ${data.totals.lost}` : ""}</div>}
      {add && <OppModal opp={{}} meta={meta} partner={{ id: partner.id, name: partner.name }} onClose={(r) => { setAdd(false); if (r) reload(); }} />}
    </div>
  );
}

// ═══════════════════════════ stages, limits and the public form ═══════════════════════════
export function CrmSettingsPage() {
  const { can } = useCompanyContext();
  const toast = useToast();
  const { data: meta, reload } = useMeta();
  const { run, busy } = useAction();
  const [edit, setEdit] = useState<any>(null);
  const [s, setS] = useState<any>(null);
  useEffect(() => { if (meta && !s) setS({ ...meta.settings, formTitle: meta.settings.formTitle || "" }); }, [meta]);
  if (!meta || !s) return <Loading />;
  const W = can("settings.write");
  const open = meta.stages.filter((x: any) => x.kind === "OPEN"), ends = meta.stages.filter((x: any) => x.kind !== "OPEN");
  const order = (i: number, by: number) => { const ids = open.map((x: any) => x.id); const j = i + by; if (j < 0 || j >= ids.length) return; [ids[i], ids[j]] = [ids[j], ids[i]]; run(async () => { await api("/crm/stages/order", { method: "PUT", body: { ids } }); reload(); }); };
  const save = (patch: any = {}) => run(async () => { const r = await api("/crm/settings", { method: "PUT", body: { ...s, ...patch } }); setS({ ...r, formTitle: r.formTitle || "" }); reload(); }, "حُفظ");
  const link = s.formToken ? `${location.origin}/l/${s.formToken}` : "";
  return (
    <div className="grid" data-crm-settings>
      <div className="card"><div className="card-h"><h3>مراحل الفرصة</h3>{W && <button className="btn sm primary" data-stage-new onClick={() => setEdit({})}>＋ مرحلة</button>}</div>
        <div className="card-b"><div className="hint">احتمال الفوز في كل مرحلة يُحسب به «المتوقع المرجّح». المرحلة المعلَّمة «عند عرض السعر» تنتقل إليها الفرصة تلقائياً حين يُكتب لها عرض سعر.</div></div>
        <div className="table-wrap"><table className="tbl" data-stages-table><thead><tr><th>المرحلة</th><th className="n">احتمال الفوز</th><th>عند عرض السعر</th><th className="n">فرص مفتوحة</th><th>الحالة</th><th /></tr></thead>
          <tbody>{open.map((x: any, i: number) => <tr key={x.id} data-stage={x.name}><td><b>{x.name}</b></td><td className="n">{x.probability}%</td><td>{x.onQuote ? "✓" : ""}</td><td className="n">{x.open}</td><td>{x.isActive ? <span className="badge green">مفعّلة</span> : <span className="badge gray">موقوفة</span>}</td>
            <td style={{ whiteSpace: "nowrap" }}>{W && <><button className="btn sm ghost" aria-label="تقديم" disabled={busy || i === 0} onClick={() => order(i, -1)}>▲</button><button className="btn sm ghost" aria-label="تأخير" disabled={busy || i === open.length - 1} onClick={() => order(i, 1)}>▼</button><button className="btn sm ghost" data-stage-edit onClick={() => setEdit(x)}>تعديل</button></>}</td></tr>)}
            {ends.map((x: any) => <tr key={x.id}><td><b>{x.name}</b> <span className="small muted">{x.kind === "WON" ? "تُقفل الفرصة مكسوبة" : "تُقفل الفرصة خاسرة"}</span></td><td className="n">{x.probability}%</td><td /><td /><td /><td>{W && <button className="btn sm ghost" onClick={() => setEdit(x)}>تسمية</button>}</td></tr>)}</tbody></table></div></div>
      <div className="card"><div className="card-h"><h3>المتابعة والصلاحية</h3></div><div className="card-b">
        <label className="check"><input type="checkbox" data-crm-own disabled={!W} checked={s.ownOnly} onChange={(e) => setS({ ...s, ownOnly: e.target.checked })} /> كل مندوب يرى عملاءه المحتملين وفرصه فقط <span className="small muted">(من له صلاحية التقارير يرى الجميع)</span></label>
        <div className="form-grid mt"><Field label="عميل محتمل «لم يُتابَع» بعد (يوم)"><NumInput disabled={!W} value={s.staleDays} onChange={(e: any) => setS({ ...s, staleDays: e.target.value })} /></Field><Field label="فرصة «ساكنة» بعد (يوم)"><NumInput disabled={!W} value={s.idleDays} onChange={(e: any) => setS({ ...s, idleDays: e.target.value })} /></Field></div>
        {W && <button className="btn primary mt" data-crm-save disabled={busy} onClick={() => save()}>حفظ</button>}</div></div>
      <div className="card"><div className="card-h"><h3>نموذج «تواصل معنا» لموقعك</h3></div><div className="card-b">
        <div className="hint">رابط عام تضعه في موقعك أو حساباتك: من يملؤه يُسجَّل عندك «عميلاً محتملاً» من مصدر «الموقع الإلكتروني». لا يكشف شيئاً من بياناتك.</div>
        <label className="check mt"><input type="checkbox" data-form-on disabled={!W} checked={s.formEnabled} onChange={(e) => save({ formEnabled: e.target.checked })} /> تفعيل النموذج</label>
        {s.formEnabled && link && <><div className="form-grid mt"><Field label="عنوان يظهر أعلى النموذج" span2><Input disabled={!W} value={s.formTitle} onChange={(e: any) => setS({ ...s, formTitle: e.target.value })} onBlur={() => W && save()} placeholder="مثال: اطلب عرض سعر" /></Field></div>
          <div className="row mt" style={{ flexWrap: "wrap" }}><code className="num" data-form-link style={{ overflowWrap: "anywhere" }}>{link}</code><button className="btn sm" onClick={() => navigator.clipboard?.writeText(link).then(() => toast("نُسخ الرابط"))}>نسخ</button><a className="btn sm" href={link} target="_blank" rel="noreferrer">فتح</a>
            {W && <button className="btn sm danger" disabled={busy} onClick={() => confirmDlg("إصدار رابط جديد؟ الرابط الحالي سيتوقف.") && save({ renewForm: true })}>رابط جديد</button>}</div></>}
      </div></div>
      {edit && <StageModal stage={edit} onClose={(ok) => { setEdit(null); if (ok) reload(); }} />}
    </div>
  );
}
function StageModal({ stage, onClose }: { stage: any; onClose: (s?: boolean) => void }) {
  const end = stage.kind && stage.kind !== "OPEN";
  const [f, setF] = useState<any>({ name: stage.name || "", probability: stage.probability ?? 50, onQuote: !!stage.onQuote, isActive: stage.isActive !== false });
  const { run, busy } = useAction();
  const save = () => run(async () => { await api(stage.id ? `/crm/stages/${stage.id}` : "/crm/stages", { method: stage.id ? "PUT" : "POST", body: f }); onClose(true); }, "حُفظت");
  return (
    <Modal narrow title={stage.id ? `المرحلة — ${stage.name}` : "مرحلة جديدة"} onClose={() => onClose()} footer={<>{stage.id && !end && <button className="btn danger" data-stage-delete disabled={busy} onClick={() => confirmDlg("حذف المرحلة؟") && run(async () => { await api(`/crm/stages/${stage.id}`, { method: "DELETE" }); onClose(true); }, "حُذفت")}>حذف</button>}<div className="grow" /><button className="btn" onClick={() => onClose()}>إلغاء</button><button className="btn primary" data-stage-save disabled={busy || !f.name.trim()} onClick={save}>حفظ</button></>}>
      <div className="form-grid"><Field label="اسم المرحلة" span2><Input data-stage-name autoFocus value={f.name} onChange={(e: any) => setF({ ...f, name: e.target.value })} /></Field>
        {!end && <Field label="احتمال الفوز %"><NumInput data-stage-prob value={f.probability} onChange={(e: any) => setF({ ...f, probability: e.target.value })} /></Field>}</div>
      {!end && <><label className="check mt"><input type="checkbox" checked={f.onQuote} onChange={(e) => setF({ ...f, onQuote: e.target.checked })} /> تنتقل إليها الفرصة عند كتابة عرض السعر</label>
        {stage.id && <label className="check"><input type="checkbox" checked={f.isActive} onChange={(e) => setF({ ...f, isActive: e.target.checked })} /> مفعّلة</label>}</>}
    </Modal>
  );
}

// ═══════════════════════════ the public form (no sign-in) ═══════════════════════════
export function LeadFormPublic() {
  const { token } = useParams();
  const [info, setInfo] = useState<any>(null);
  const [err, setErr] = useState("");
  const [f, setF] = useState<any>({ name: "", companyName: "", phone: "", email: "", city: "", message: "", website: "" });
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [bad, setBad] = useState("");
  useEffect(() => { api(`/public/lead/${token}`).then((d) => { setInfo(d); document.title = d.title || d.company; }).catch((e) => setErr(e.message)); }, [token]);
  if (err) return <div className="empty" style={{ paddingTop: 80 }}>هذا النموذج غير متاح.</div>;
  if (!info) return <Loading />;
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  const send = (e: React.FormEvent) => { e.preventDefault(); setBad(""); setBusy(true); api(`/public/lead/${token}`, { body: f }).then(() => setDone(true)).catch((x) => setBad(x.message)).finally(() => setBusy(false)); };
  return (
    <div style={{ padding: 16, maxWidth: 560, margin: "0 auto" }} data-lead-form>
      <div className="card" style={{ marginTop: 24 }}><div className="card-h"><h3>{info.title || "تواصل معنا"}</h3><span className="small muted">{info.company}</span></div><div className="card-b">
        {done ? <div className="alert ok small" data-lead-form-done>وصلنا طلبك، وسنتواصل معك قريباً. شكراً لك.</div> : <form onSubmit={send}>
          <div className="form-grid" style={{ gridTemplateColumns: "1fr" }}>
            <Field label="الاسم"><Input data-lf-name required value={f.name} onChange={set("name")} autoComplete="name" /></Field>
            <Field label="الجهة / الشركة (اختياري)"><Input value={f.companyName} onChange={set("companyName")} autoComplete="organization" /></Field>
            <Field label="رقم الجوال"><Input data-lf-phone inputMode="tel" value={f.phone} onChange={set("phone")} autoComplete="tel" /></Field>
            <Field label="البريد الإلكتروني"><Input type="email" value={f.email} onChange={set("email")} autoComplete="email" /></Field>
            <Field label="المدينة (اختياري)"><Input value={f.city} onChange={set("city")} /></Field>
            <Field label="كيف نخدمك؟"><textarea className="input" data-lf-message rows={4} value={f.message} onChange={set("message")} /></Field>
            {/* a field people never see: whoever fills it is not a person */}
            <input tabIndex={-1} autoComplete="off" aria-hidden="true" value={f.website} onChange={set("website")} style={{ position: "absolute", insetInlineStart: -9999, width: 1, height: 1, opacity: 0 }} />
          </div>
          {bad && <div className="alert warn small mt" role="alert">{bad}</div>}
          <button className="btn primary mt" data-lf-send disabled={busy || !f.name.trim() || (!f.phone.trim() && !f.email.trim())} style={{ width: "100%" }}>إرسال</button>
          <div className="small muted mt">اكتب رقم الجوال أو البريد على الأقل لنتواصل معك.</div>
        </form>}
      </div></div>
    </div>
  );
}
