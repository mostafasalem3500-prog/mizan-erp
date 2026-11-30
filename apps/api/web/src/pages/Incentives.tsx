/**
 * 3.69.0 — incentive schemes for establishments that set their people targets: where everyone stands in the running
 * period, the schemes (what is measured and how it pays), who takes part, each member's targets period by period, the
 * settlement of a period (adjust, approve, pay with the salaries or accrue and pay), and «my targets» for the member.
 */
import React, { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api, q, useFetch, useAction, useCompanyContext, useToast, Modal, Field, Input, Select, NumInput, money, Loading, Empty, ExportBtn, PrintBtn, Tabs, today, confirmDlg, useTabParam, useNewParam, SearchBox, matches } from "../lib";
import { nn, Fact, PayAccount } from "./Round368";

const RUN_AR: Record<string, string> = { DRAFT: "مسودة", APPROVED: "معتمدة", POSTED: "مستحقة (مرحّلة)", PAYROLL: "مع الرواتب", PAID: "مصروفة", CANCELLED: "ملغاة" };
const RUN_TONE: Record<string, string> = { DRAFT: "amber", APPROVED: "blue", POSTED: "teal", PAYROLL: "teal", PAID: "green", CANCELLED: "gray" };
const PACE: Record<string, [string, string]> = { AHEAD: ["green", "متقدم"], NEAR: ["amber", "قريب من الوتيرة"], BEHIND: ["red", "متأخر"], DONE: ["green", "بلغ الهدف"], SHORT: ["red", "لم يبلغ الهدف"] };
const shiftDay = (d: string, n: number) => { const x = new Date(d + "T12:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const unitOf = (sources: any, k: any) => sources?.[k.source]?.unit || "count";
const val = (v: any, unit: string) => (v === null || v === undefined ? "—" : unit === "money" ? money(v) : unit === "pct" ? `${nn(v)}%` : nn(v));
/** Achieved against the target, with a mark where the period itself stands. */
export function ScoreBar({ pct, mark, title }: { pct: number | null; mark?: number; title?: string }) {
  const p = pct === null ? 0 : Math.max(0, Math.min(150, pct)), tone = pct === null ? "" : pct >= 100 ? "good" : mark !== undefined && pct < mark * 0.8 ? "bad" : mark !== undefined && pct < mark ? "warn" : "";
  return <div className="inc-bar" title={title} role="img" aria-label={pct === null ? "بلا هدف" : `${pct}%`}><i className={tone} style={{ width: `${(p / 150) * 100}%` }} />{mark !== undefined && mark > 0 && mark < 100 && <u style={{ insetInlineStart: `${(mark / 150) * 100}%` }} />}<u style={{ insetInlineStart: `${(100 / 150) * 100}%`, opacity: 0.25 }} /></div>;
}

// ═══════════════════════════ the page ═══════════════════════════
export function IncentivesPage() {
  const { can } = useCompanyContext();
  const nav = useNavigate();
  const [tab, setTab] = useTabParam("board");
  const list = useFetch<any>("/incentives");
  const [add, setAdd] = useState(false);
  useNewParam(() => { if (can("hr.write")) setAdd(true); });
  const W = can("hr.write");
  return (
    <div className="grid" data-incentives>
      <div className="toolbar"><Tabs tabs={[{ key: "board", label: "المتابعة" }, { key: "schemes", label: `البرامج${list.data ? ` (${list.data.schemes.length})` : ""}` }, { key: "runs", label: "التسويات والصرف" }]} value={tab} onChange={setTab} /><div className="grow" />
        {W && <button className="btn sm primary" data-scheme-new onClick={() => setAdd(true)}>＋ برنامج حوافز</button>}<PrintBtn pdfName="الحوافز-والأهداف" /></div>
      {tab === "board" && <Board has={!!list.data?.schemes.length} onAdd={() => setAdd(true)} />}
      {tab === "schemes" && <div className="card"><div className="card-h"><h3>برامج الحوافز</h3></div>
        {!list.data ? <Loading /> : !list.data.schemes.length ? <Empty text="لا برامج حوافز — أنشئ برنامجاً: ما الذي يُقاس، ومن يشارك، وكم يُصرف عند بلوغ الهدف" /> : <div className="table-wrap"><table className="tbl" data-schemes-table><thead><tr><th>البرنامج</th><th>الدورة</th><th>قيمة الحافز عند 100%</th><th>ما يُقاس</th><th className="n">الأعضاء</th><th className="n">تسويات</th><th>الحالة</th></tr></thead>
          <tbody>{list.data.schemes.map((s: any) => <tr key={s.id} data-scheme={s.name} style={{ cursor: "pointer" }} onClick={() => nav(`/incentives/s/${s.id}`)}><td><b>{s.name}</b>{s.description && <div className="small muted">{s.description}</div>}</td><td>{s.periodName}</td><td>{s.basis === "FIXED" ? money(s.basisValue) : `${nn(s.basisValue)}% — ${s.basisName}`}</td>
            <td className="small">{s.kpis.map((k: any) => `${k.label} (${nn(k.weight)})`).join(" · ")}</td><td className="n">{s.members}</td><td className="n">{s.runs}</td><td>{s.isActive ? <span className="badge green">مفعّل</span> : <span className="badge gray">موقوف</span>}</td></tr>)}</tbody></table></div>}</div>}
      {tab === "runs" && <Runs />}
      {add && <SchemeModal meta={list.data} onClose={(r) => { setAdd(false); if (r) { list.reload(); nav(`/incentives/s/${r.id}?tab=members`); } }} />}
    </div>
  );
}
function Board({ has, onAdd }: { has: boolean; onAdd: () => void }) {
  const { can } = useCompanyContext();
  const { data } = useFetch<any>("/incentives/board");
  const [open, setOpen] = useState<string | null>(null);
  if (!data) return <Loading />;
  if (!data.schemes.length) return <div className="card"><div className="card-b"><Empty text={has ? "لا برنامج مفعّل الآن" : "حدّد لموظفيك أهدافاً واربط بها حافزاً: المبيعات، التحصيل، الفرص المكسوبة، الحضور، أو أي مؤشر تدخله بنفسك."} />{!has && can("hr.write") && <div style={{ textAlign: "center" }}><button className="btn primary" onClick={onAdd}>＋ أول برنامج حوافز</button></div>}</div></div>;
  return <>
    {data.payable && (data.payable.owed > 0.005 || !data.payable.match) && <div className={"alert " + (data.payable.match ? "info" : "warn")} data-inc-payable>حوافز مستحقة لم تُصرف: <b className="num">{money(data.payable.owed)}</b>{!data.payable.match && <> — رصيد حساب «حوافز مستحقة» في الأستاذ <b className="num">{money(data.payable.ledger)}</b>: يوجد قيد يدوي على الحساب.</>}</div>}
    {data.schemes.map((s: any) => (
      <div className="card" key={s.scheme.id} data-board-scheme={s.scheme.name}>
        <div className="card-h"><h3><Link to={`/incentives/s/${s.scheme.id}`}>{s.scheme.name}</Link> <span className="small muted">{s.period.label}</span></h3><div className="row">{s.run && <span className={`badge ${RUN_TONE[s.run.status]}`}>تسوية {s.run.number}: {RUN_AR[s.run.status]}</span>}<Link className="btn sm ghost" to={`/incentives/s/${s.scheme.id}`}>الأهداف والتسوية</Link></div></div>
        <div className="card-b">
          <div className="row between small muted"><span>انقضى {nn(s.elapsedPct, 0)}% من الفترة ({s.period.from} ← {s.period.to})</span><span>{s.totals.reached} من {s.totals.members} بلغوا الهدف</span></div>
          <div className="inc-bar" style={{ marginTop: 4 }}><i style={{ width: `${s.elapsedPct}%`, background: "var(--muted)" }} /></div>
          <div className="fc-kpis mt"><div className="fc-kpi"><span>متوسط التحقيق</span><b className="num" data-board-avg>{s.totals.avgScore === null ? "—" : `${s.totals.avgScore}%`}</b><small>لمن حُدّدت أهدافهم</small></div><div className="fc-kpi good"><span>الحافز المتوقع حتى الآن</span><b className="num" data-board-expected>{money(s.totals.amount)}</b><small>لو سُوّيت الفترة اليوم</small></div><div className="fc-kpi"><span>عند تحقيق الهدف كاملاً</span><b className="num">{money(s.totals.atFull)}</b><small>لكل الأعضاء</small></div></div>
        </div>
        <div className="table-wrap"><table className="tbl compact" data-board-table><thead><tr><th style={{ width: 34 }}>#</th><th>الموظف</th><th style={{ minWidth: 200 }}>نسبة التحقيق</th><th>الوتيرة</th><th className="n">نسبة الصرف</th><th className="n">الحافز المتوقع</th><th /></tr></thead>
          <tbody>{s.members.map((m: any) => { const k = `${s.scheme.id}:${m.employeeId}`; return <React.Fragment key={m.employeeId}>
            <tr data-board-member={m.name}><td className="muted">{m.rank ?? ""}</td><td><b>{m.name}</b>{m.department && <span className="small muted"> · {m.department}</span>}</td>
              <td><div className="row" style={{ gap: 8 }}><div style={{ flex: 1 }}><ScoreBar pct={m.scorePct} mark={s.elapsedPct} /></div><b className="num" style={{ minWidth: 52, textAlign: "end" }}>{m.scorePct === null ? "—" : `${m.scorePct}%`}</b></div></td>
              <td>{m.pace ? <span className={`badge ${PACE[m.pace][0]}`}>{PACE[m.pace][1]}</span> : <span className="small muted">بلا أهداف</span>}</td><td className="n">{m.scorePct === null ? "—" : `${m.payPct}%`}</td><td className="n"><b>{money(m.amount)}</b> <span className="small muted">من {money(m.atFull)}</span></td>
              <td><button className="btn sm ghost" aria-expanded={open === k} onClick={() => setOpen(open === k ? null : k)}>{open === k ? "إخفاء" : "المؤشرات"}</button></td></tr>
            {open === k && <tr><td /><td colSpan={6}><div className="pill-row">{m.kpis.map((x: any, i: number) => <span key={i} className="badge gray">{x.label}: <b className="num">{x.actual === null ? "—" : nn(x.actual)}</b> من <span className="num">{x.target === null ? "بلا هدف" : nn(x.target)}</span>{x.achievedPct !== null && <> (<b>{x.achievedPct}%</b>)</>}</span>)}</div></td></tr>}
          </React.Fragment>; })}</tbody></table></div>
      </div>))}
  </>;
}

// ═══════════════════════════ a scheme: what is measured and how it pays ═══════════════════════════
const blankKpi = () => ({ source: "SALES", label: "", weight: 100, capPct: "", floorPct: "", down: false });
function SchemeForm({ meta, f, setF }: { meta: any; f: any; setF: (f: any) => void }) {
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  const kp = (i: number, patch: any) => setF({ ...f, kpis: f.kpis.map((x: any, j: number) => (j === i ? { ...x, ...patch } : x)) });
  const cv = (patch: any) => setF({ ...f, curve: { ...f.curve, ...patch } });
  const src = meta?.sources || {}, wsum = f.kpis.reduce((a: number, k: any) => a + Number(k.weight || 0), 0);
  return <>
    <div className="form-grid">
      <Field label="اسم البرنامج" span2><Input data-scheme-name autoFocus value={f.name} onChange={set("name")} placeholder="مثال: حافز المبيعات الشهري" /></Field>
      <Field label="الدورة"><Select data-scheme-period value={f.period} onChange={set("period")}>{Object.entries(meta?.periods || {}).map(([k, v]: any) => <option key={k} value={k}>{v.ar}</option>)}</Select></Field>
      <Field label="قيمة الحافز عند تحقيق 100%"><Select data-scheme-basis value={f.basis} onChange={set("basis")}>{Object.entries(meta?.bases || {}).map(([k, v]: any) => <option key={k} value={k}>{v}</option>)}</Select></Field>
      <Field label={f.basis === "FIXED" ? "المبلغ للفترة" : "النسبة % من الراتب (لكل شهر)"} hint="يمكن تخصيصه لكل عضو لاحقاً"><NumInput data-scheme-value value={f.basisValue} onChange={set("basisValue")} /></Field>
      <Field label="وصف" span2><Input value={f.description} onChange={set("description")} /></Field>
    </div>
    <h4 className="mt">ما يُقاس <span className="small muted">— لكل مؤشر وزنه؛ الدرجة هي المتوسط الموزون لنسب التحقيق</span></h4>
    <div className="table-wrap"><table className="tbl compact" data-kpis-table><thead><tr><th>المؤشر</th><th>اسمه في البرنامج</th><th className="n">الوزن</th><th className="n" title="أعلى نسبة تحقيق تُحتسب لهذا المؤشر">سقف %</th><th className="n" title="دون هذه النسبة يُحتسب المؤشر صفراً">حد أدنى %</th><th /></tr></thead>
      <tbody>{f.kpis.map((k: any, i: number) => <tr key={i}><td><Select data-kpi-source value={k.source} onChange={(e: any) => kp(i, { source: e.target.value, label: "" })}>{Object.entries(src).map(([key, v]: any) => <option key={key} value={key}>{v.ar}</option>)}</Select>{src[k.source]?.rep && <div className="small muted">يُقرأ من مبيعات المندوب المربوط بالموظف</div>}{src[k.source]?.manual && <label className="check small"><input type="checkbox" checked={!!k.down} onChange={(e) => kp(i, { down: e.target.checked })} /> الأقل أفضل</label>}</td>
        <td><Input data-kpi-label value={k.label} onChange={(e: any) => kp(i, { label: e.target.value })} placeholder={src[k.source]?.manual ? "مثال: رضا العملاء" : src[k.source]?.ar} /></td>
        <td className="n"><NumInput data-kpi-weight style={{ width: 80 }} value={k.weight} onChange={(e: any) => kp(i, { weight: e.target.value })} />{wsum > 0 && <div className="small muted">{nn((Number(k.weight || 0) / wsum) * 100, 0)}%</div>}</td>
        <td className="n"><NumInput style={{ width: 80 }} value={k.capPct ?? ""} placeholder={String(f.curve.kpiCapPct || 200)} onChange={(e: any) => kp(i, { capPct: e.target.value })} /></td><td className="n"><NumInput style={{ width: 80 }} value={k.floorPct ?? ""} onChange={(e: any) => kp(i, { floorPct: e.target.value })} /></td>
        <td>{f.kpis.length > 1 && <button className="btn sm ghost" aria-label="حذف المؤشر" onClick={() => setF({ ...f, kpis: f.kpis.filter((_: any, j: number) => j !== i) })}>✕</button>}</td></tr>)}</tbody></table></div>
    <button className="btn sm mt" data-kpi-add onClick={() => setF({ ...f, kpis: [...f.kpis, { ...blankKpi(), source: Object.keys(src).find((s) => !f.kpis.some((k: any) => k.source === s) && !src[s].manual) || "MANUAL", weight: 50 }] })}>＋ مؤشر</button>
    <h4 className="mt">كيف يُصرف <span className="small muted">— من الدرجة إلى نسبة الصرف من قيمة الحافز</span></h4>
    <div className="seg" data-curve-mode><button className={f.curve.mode === "LINEAR" ? "on" : ""} onClick={() => cv({ mode: "LINEAR" })}>بنسبة التحقيق</button><button className={f.curve.mode === "STEPS" ? "on" : ""} onClick={() => cv({ mode: "STEPS", steps: f.curve.steps?.length ? f.curve.steps : [{ from: 80, pay: 50 }, { from: 100, pay: 100 }, { from: 120, pay: 150 }] })}>شرائح</button></div>
    <div className="form-grid mt">
      <Field label="حد الاستحقاق %" hint="دون هذه الدرجة لا حافز"><NumInput data-curve-gate value={f.curve.gatePct ?? ""} onChange={(e: any) => cv({ gatePct: e.target.value })} /></Field>
      {f.curve.mode === "LINEAR" && <Field label="معامل ما فوق 100%" hint="2 = كل نقطة فوق الهدف بنقطتين"><NumInput data-curve-acc value={f.curve.accelerator ?? 1} onChange={(e: any) => cv({ accelerator: e.target.value })} /></Field>}
      <Field label="سقف الصرف %" hint="أعلى نسبة تُصرف من قيمة الحافز"><NumInput data-curve-cap value={f.curve.capPct ?? ""} onChange={(e: any) => cv({ capPct: e.target.value })} /></Field>
    </div>
    {f.curve.mode === "STEPS" && <div className="mt" data-curve-steps>{(f.curve.steps || []).map((s: any, i: number) => <div className="row mt" key={i} style={{ gap: 8, flexWrap: "wrap" }}><span className="small">من درجة</span><NumInput style={{ width: 90 }} value={s.from} onChange={(e: any) => cv({ steps: f.curve.steps.map((x: any, j: number) => (j === i ? { ...x, from: e.target.value } : x)) })} /><span className="small">% يُصرف</span><NumInput style={{ width: 90 }} value={s.pay} onChange={(e: any) => cv({ steps: f.curve.steps.map((x: any, j: number) => (j === i ? { ...x, pay: e.target.value } : x)) })} /><span className="small">% من الحافز</span><button className="btn sm ghost" aria-label="حذف الشريحة" onClick={() => cv({ steps: f.curve.steps.filter((_: any, j: number) => j !== i) })}>✕</button></div>)}
      <button className="btn sm mt" onClick={() => cv({ steps: [...(f.curve.steps || []), { from: "", pay: "" }] })}>＋ شريحة</button></div>}
    <div className="mt"><label className="check"><input type="checkbox" checked={f.prorate} onChange={(e) => setF({ ...f, prorate: e.target.checked })} /> من التحق أو غادر أثناء الفترة يأخذ بنسبة أيام خدمته فيها</label></div>
    {f.id && <div><label className="check"><input type="checkbox" data-scheme-active checked={f.isActive} onChange={(e) => setF({ ...f, isActive: e.target.checked })} /> البرنامج مفعّل</label></div>}
  </>;
}
const formOf = (s: any) => ({ id: s?.id, name: s?.name || "", description: s?.description || "", period: s?.period || "MONTH", basis: s?.basis || "FIXED", basisValue: s?.basisValue ?? "", kpis: s?.kpis?.length ? s.kpis.map((k: any) => ({ ...k, capPct: k.capPct ?? "", floorPct: k.floorPct ?? "" })) : [blankKpi()], curve: { mode: "LINEAR", gatePct: "", capPct: "", accelerator: 1, kpiCapPct: 200, steps: [], ...(s?.curve || {}) }, prorate: s ? s.prorate !== false : true, isActive: s ? s.isActive !== false : true });
function SchemeModal({ meta, onClose }: { meta: any; onClose: (r?: any) => void }) {
  const [f, setF] = useState<any>(formOf(null));
  const { run, busy } = useAction();
  return <Modal wide title="برنامج حوافز جديد" onClose={() => onClose()} footer={<><div className="grow" /><button className="btn" onClick={() => onClose()}>إلغاء</button><button className="btn primary" data-scheme-save disabled={busy || !f.name.trim() || !(Number(f.basisValue) > 0)} onClick={() => run(async () => onClose(await api("/incentives", { body: f })), "أُنشئ — اختر الأعضاء ثم حدّد أهدافهم")}>إنشاء</button></>}><SchemeForm meta={meta} f={f} setF={setF} /></Modal>;
}

export function SchemePage() {
  const { id } = useParams();
  const nav = useNavigate();
  const { can } = useCompanyContext();
  const toast = useToast();
  const meta = useFetch<any>("/incentives").data;
  const sch = useFetch<any>(`/incentives/${id}`, [id]);
  const [tab, setTab] = useTabParam("targets");
  const [date, setDate] = useState(today());
  const pv = useFetch<any>(`/incentives/${id}/preview${q({ period: date })}`, [id, date]);
  const { run, busy } = useAction();
  const [draft, setDraft] = useState<Record<string, any>>({});
  const [open, setOpen] = useState<string | null>(null);
  const [f, setF] = useState<any>(null);
  const [spread, setSpread] = useState(false);
  const [copy, setCopy] = useState(false);
  useEffect(() => { if (sch.data) setF(formOf(sch.data)); }, [sch.data]);
  useEffect(() => setDraft({}), [date, pv.data]);
  const W = can("hr.write"), s = sch.data, P = pv.data;
  if (sch.error) return <Empty text="برنامج الحوافز غير موجود" />;
  if (!s || !f) return <Loading />;
  const src = s.sources || {};
  const key = (e: string, k: string, fld: string) => `${e}|${k}|${fld}`;
  const cell = (l: any, k: any, fld: "target" | "actual") => { const d = draft[key(l.employeeId, k.key, fld)]; const cur = l.kpis.find((x: any) => x.key === k.key)?.[fld]; return d !== undefined ? d : cur ?? ""; };
  const dirty = Object.keys(draft).length > 0, locked = !!P?.run && P.run.status !== "DRAFT";
  const saveTargets = () => run(async () => {
    const rows: any[] = [];
    for (const l of P.lines) for (const k of s.kpis) { const t = draft[key(l.employeeId, k.key, "target")], a = draft[key(l.employeeId, k.key, "actual")]; if (t === undefined && a === undefined) continue; const cur = l.kpis.find((x: any) => x.key === k.key) || {}; rows.push({ employeeId: l.employeeId, kpi: k.key, target: t !== undefined ? t : cur.target ?? "", ...(src[k.source]?.manual ? { actual: a !== undefined ? a : cur.actual ?? "" } : {}) }); }
    await api(`/incentives/${id}/targets`, { method: "PUT", body: { period: date, rows } }); setDraft({}); pv.reload();
  }, "حُفظت الأهداف");
  const settle = async (early = false) => { try { const r = await api(`/incentives/${id}/runs`, { body: { period: date, early } }); toast("أُنشئت التسوية — راجعها ثم اعتمدها"); nav(`/incentives?tab=runs&open=${r.id}`); } catch (e: any) { if (e.code === "PERIOD_OPEN" && confirmDlg(`${e.message}\nتسوية مبكرة؟`)) return settle(true); toast(e.message, "err"); } };
  return (
    <div className="grid" data-scheme-page={s.name}>
      <div className="card"><div className="card-b"><div className="profile-h"><div><h2>{s.name} {s.isActive ? <span className="badge green">مفعّل</span> : <span className="badge gray">موقوف</span>}</h2>
        <div className="meta"><span>الدورة: <b>{s.periodName}</b></span><span>عند 100%: <b>{s.basis === "FIXED" ? money(s.basisValue) : `${nn(s.basisValue)}% — ${s.basisName}`}</b></span><span>{s.kpis.map((k: any) => `${k.label} (${nn(k.weight)})`).join(" · ")}</span></div></div>
        <div className="row no-print"><button className="btn sm" onClick={() => nav("/incentives?tab=schemes")}>← البرامج</button><PrintBtn pdfName={`حوافز-${s.name}`} /></div></div>
        <div className="mt"><Tabs tabs={[{ key: "targets", label: "الأهداف والمعاينة" }, { key: "members", label: `الأعضاء (${s.members.filter((m: any) => m.isActive).length})` }, { key: "setup", label: "الإعداد" }]} value={tab} onChange={setTab} /></div></div></div>

      {tab === "targets" && <div className="card" data-targets>
        <div className="card-h"><div className="row"><button className="btn sm" aria-label="الفترة السابقة" data-period-prev disabled={!P} onClick={() => setDate(shiftDay(P.period.from, -1))}>▶</button><h3 data-period-label>{P ? P.period.label : "…"}</h3><button className="btn sm" aria-label="الفترة التالية" data-period-next disabled={!P} onClick={() => setDate(shiftDay(P.period.to, 1))}>◀</button>{P && <span className="small muted">{P.period.from} ← {P.period.to} · انقضى {nn(P.elapsedPct, 0)}%</span>}</div>
          <div className="row">{P?.run && <Link className={`badge ${RUN_TONE[P.run.status]}`} to={`/incentives?tab=runs&open=${P.run.id}`}>تسوية {P.run.number}: {RUN_AR[P.run.status]}</Link>}
            {W && !locked && <><button className="btn sm" data-targets-copy onClick={() => setCopy(true)}>نسخ من الفترة السابقة</button>{s.period !== "YEAR" && <button className="btn sm" data-targets-spread onClick={() => setSpread(true)}>توزيع هدف سنوي</button>}</>}
            {P && <ExportBtn name={`أهداف ${s.name} ${P.period.label}`} rows={() => P.lines.flatMap((l: any) => l.kpis.map((k: any) => ({ الموظف: l.name, القسم: l.department, المؤشر: k.label, الوزن: k.weight, الهدف: k.target, المتحقق: k.actual, "نسبة التحقيق %": k.achievedPct, "درجة الموظف %": l.scorePct, "نسبة الصرف %": l.payPct, "الحافز": l.amount })))} />}</div></div>
        {!P ? <Loading /> : !P.lines.length ? <div className="card-b"><Empty text="لا أعضاء في البرنامج — اخترهم من تبويب «الأعضاء»" /></div> : <>
          {locked && <div className="card-b"><div className="alert info small">سُوّيت هذه الفترة ({P.run.number}) — ألغِ التسوية لتعديل أهدافها.</div></div>}
          <div className="table-wrap"><table className="tbl compact inc-grid" data-targets-table><thead><tr><th>الموظف</th>{s.kpis.map((k: any) => <th key={k.key} title={src[k.source]?.ar}>{k.label}<div className="small muted">وزن {nn(k.weight)}{k.down ? " · الأقل أفضل" : ""}</div></th>)}<th style={{ minWidth: 190 }}>الدرجة</th><th className="n">الصرف</th><th className="n">الحافز</th><th /></tr></thead>
            <tbody>{P.lines.map((l: any) => <React.Fragment key={l.employeeId}><tr data-target-row={l.name}>
              <td><b>{l.name}</b><div className="small muted">{l.department || ""}{l.basis.factor < 1 ? ` · ${nn(l.basis.factor * 100, 0)}% من الفترة` : ""}</div></td>
              {s.kpis.map((k: any) => { const x = l.kpis.find((y: any) => y.key === k.key) || {}, u = unitOf(src, k), manual = src[k.source]?.manual; return <td key={k.key}>
                <NumInput aria-label={`هدف ${k.label} — ${l.name}`} data-target={k.key} disabled={!W || locked} placeholder="الهدف" value={cell(l, k, "target")} onChange={(e: any) => setDraft({ ...draft, [key(l.employeeId, k.key, "target")]: e.target.value })} />
                {manual ? <NumInput aria-label={`متحقق ${k.label} — ${l.name}`} data-actual={k.key} disabled={!W || locked} placeholder="المتحقق" style={{ marginTop: 4 }} value={cell(l, k, "actual")} onChange={(e: any) => setDraft({ ...draft, [key(l.employeeId, k.key, "actual")]: e.target.value })} />
                  : <div className="small muted" title={x.step}>المتحقق <b className="num">{val(x.actual, u)}</b></div>}
                {x.achievedPct !== null && x.achievedPct !== undefined && <div className="small"><b className={x.achievedPct >= 100 ? "pos-val" : ""}>{x.achievedPct}%</b></div>}</td>; })}
              <td><div className="row" style={{ gap: 6 }}><div style={{ flex: 1 }}><ScoreBar pct={l.scorePct} mark={P.elapsedPct} /></div><b className="num" data-score>{l.scorePct === null ? "—" : `${l.scorePct}%`}</b></div></td>
              <td className="n" data-pay>{l.scorePct === null ? "—" : `${l.payPct}%`}</td><td className="n"><b data-amount>{money(l.amount)}</b><div className="small muted">من {money(l.basis.amount)}</div></td>
              <td><button className="btn sm ghost" aria-expanded={open === l.employeeId} data-explain onClick={() => setOpen(open === l.employeeId ? null : l.employeeId)}>{open === l.employeeId ? "إخفاء" : "الشرح"}</button></td></tr>
              {open === l.employeeId && <tr><td colSpan={s.kpis.length + 5}><div className="small" data-explain-box><div>قيمة الحافز عند 100%: <b>{l.basis.step}</b> = <b className="num">{money(l.basis.amount)}</b></div>
                <ul className="crm-list">{l.kpis.map((x: any) => <li key={x.key}><b>{x.label}</b> (وزن {nn(x.weight)}{x.weightPct ? ` = ${nn(x.weightPct, 0)}% من الدرجة` : ""}): {x.step}</li>)}</ul>
                {l.scorePct !== null && <div>الدرجة <b>{l.scorePct}%</b> ← نسبة الصرف <b>{l.payPct}%</b> ← الحافز <b className="num">{money(l.amount)}</b></div>}{l.notes.map((nt: string, i: number) => <div key={i} className="muted">• {nt}</div>)}</div></td></tr>}
            </React.Fragment>)}</tbody>
            <tfoot><tr><td colSpan={s.kpis.length + 1}><b>الإجمالي</b> <span className="small muted">— متوسط التحقيق {P.totals.avgScore === null ? "—" : `${P.totals.avgScore}%`} · بلغ الهدف {P.totals.reached} من {P.totals.members}</span></td><td /><td className="n"><b data-total>{money(P.totals.amount)}</b><div className="small muted">من {money(P.totals.atFull)}</div></td><td /></tr></tfoot></table></div>
          {W && <div className="card-b row no-print" style={{ flexWrap: "wrap" }}><button className="btn primary" data-targets-save disabled={busy || !dirty || locked} onClick={saveTargets}>حفظ الأهداف</button>{dirty && <button className="btn" onClick={() => setDraft({})}>تراجع</button>}<div className="grow" />
            {!P.run && <button className="btn" data-settle disabled={busy || dirty} title={dirty ? "احفظ الأهداف أولاً" : ""} onClick={() => settle()}>تسوية الفترة ←</button>}</div>}
        </>}
      </div>}

      {tab === "members" && <Members scheme={s} canWrite={W} onSaved={() => { sch.reload(); pv.reload(); }} />}

      {tab === "setup" && <div className="card"><div className="card-b"><SchemeForm meta={meta} f={f} setF={W ? setF : () => undefined} />
        {W && <div className="row mt"><button className="btn primary" data-scheme-update disabled={busy} onClick={() => run(async () => { await api(`/incentives/${id}`, { method: "PUT", body: f }); sch.reload(); pv.reload(); }, "حُفظ")}>حفظ</button><div className="grow" /><button className="btn danger" data-scheme-delete disabled={busy} onClick={() => confirmDlg("حذف البرنامج؟ إن كانت له تسويات فسيوقَف بدل حذفه.") && run(async () => { const r = await api(`/incentives/${id}`, { method: "DELETE" }); toast(r.stopped ? "له تسويات — أُوقف" : "حُذف"); nav("/incentives?tab=schemes"); })}>حذف</button></div>}</div></div>}

      {copy && <CopyModal id={s.id} date={date} label={P?.period.label} onClose={(ok) => { setCopy(false); if (ok) pv.reload(); }} />}
      {spread && <SpreadModal scheme={s} members={P?.lines || []} date={date} onClose={(ok) => { setSpread(false); if (ok) pv.reload(); }} />}
    </div>
  );
}
function Members({ scheme, canWrite, onSaved }: { scheme: any; canWrite: boolean; onSaved: () => void }) {
  const emps = useFetch<any>("/employees");
  const all: any[] = useMemo(() => (Array.isArray(emps.data) ? emps.data : emps.data?.rows || []).filter((e: any) => e.isActive !== false || scheme.members.some((m: any) => m.employeeId === e.id && m.isActive)), [emps.data, scheme]);
  const [sel, setSel] = useState<Record<string, { on: boolean; basisValue: any }>>({});
  const [text, setText] = useState("");
  const { run, busy } = useAction();
  useEffect(() => { const m: any = {}; for (const x of scheme.members) m[x.employeeId] = { on: x.isActive, basisValue: x.basisValue ?? "" }; setSel(m); }, [scheme]);
  const rows = all.filter((e) => matches(e, text, ["name", "code", "department", "jobTitle"]));
  const count = Object.values(sel).filter((x) => x.on).length;
  const save = () => run(async () => { await api(`/incentives/${scheme.id}/members`, { method: "PUT", body: { members: Object.entries(sel).filter(([, v]) => v.on).map(([employeeId, v]) => ({ employeeId, basisValue: v.basisValue === "" ? null : v.basisValue })) } }); onSaved(); }, "حُفظ");
  const repBased = scheme.kpis.some((k: any) => scheme.sources?.[k.source]?.rep);
  return (
    <div className="card" data-members>
      <div className="card-h"><h3>من يشارك في البرنامج <span className="small muted">({count})</span></h3>{canWrite && <div className="row"><button className="btn sm" onClick={() => { const m = { ...sel }; for (const e of rows) m[e.id] = { on: true, basisValue: m[e.id]?.basisValue ?? "" }; setSel(m); }}>اختيار الظاهرين</button><button className="btn sm primary" data-members-save disabled={busy} onClick={save}>حفظ</button></div>}</div>
      <div className="card-b"><div className="toolbar"><SearchBox value={text} onChange={setText} placeholder="بحث باسم الموظف أو القسم" /></div>
        {repBased && <div className="hint">في البرنامج مؤشرات تُقرأ من المبيعات: الموظف يحتاج أن يكون مربوطاً بمندوب من <Link to="/sales-reps">شاشة المندوبين</Link> (حقل «الموظف»).</div>}</div>
      {!emps.data ? <Loading /> : !all.length ? <Empty text="لا موظفين — أضفهم من شاشة الموظفين" /> : <div className="table-wrap"><table className="tbl compact" data-members-table><thead><tr><th style={{ width: 40 }} /><th>الموظف</th><th>القسم</th><th>مندوب؟</th><th>{scheme.basis === "FIXED" ? "قيمة خاصة لحافزه" : "نسبة خاصة له %"} <span className="small muted">(فارغ: {nn(scheme.basisValue)})</span></th></tr></thead>
        <tbody>{rows.map((e) => { const v = sel[e.id] || { on: false, basisValue: "" }, m = scheme.members.find((x: any) => x.employeeId === e.id); return <tr key={e.id} data-member={e.name}><td><input type="checkbox" aria-label={e.name} data-member-on disabled={!canWrite} checked={v.on} onChange={(ev) => setSel({ ...sel, [e.id]: { ...v, on: ev.target.checked } })} /></td><td><b>{e.name}</b> <span className="small muted">{e.code}</span></td><td className="small">{e.department || "—"}{e.jobTitle ? ` · ${e.jobTitle}` : ""}</td><td className="small">{m?.repId ? <span className="badge teal">{m.repName}{m.team ? ` — ${m.team}` : ""}</span> : <span className="muted">—</span>}</td>
          <td><NumInput style={{ maxWidth: 140 }} disabled={!canWrite || !v.on} value={v.basisValue} onChange={(ev: any) => setSel({ ...sel, [e.id]: { ...v, basisValue: ev.target.value } })} /></td></tr>; })}</tbody></table></div>}
    </div>
  );
}
function CopyModal({ id, date, label, onClose }: { id: string; date: string; label?: string; onClose: (ok?: boolean) => void }) {
  const [g, setG] = useState("0");
  const [replace, setReplace] = useState(false);
  const { run, busy } = useAction();
  const toast = useToast();
  return <Modal narrow title={`أهداف ${label || ""} من الفترة السابقة`} onClose={() => onClose()} footer={<><div className="grow" /><button className="btn" onClick={() => onClose()}>إلغاء</button><button className="btn primary" data-copy-ok disabled={busy} onClick={() => run(async () => { const r = await api(`/incentives/${id}/targets/copy`, { body: { period: date, growthPct: g || 0, replace } }); toast(`نُسخ ${r.copied} هدفاً من ${r.from.label}`); onClose(true); })}>نسخ</button></>}>
    <div className="form-grid"><Field label="زيادة (أو نقص) %" hint="10 = كل هدف يزيد 10% عن الفترة السابقة"><NumInput data-copy-growth autoFocus value={g} onChange={(e: any) => setG(e.target.value)} /></Field></div>
    <label className="check mt"><input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} /> استبدل الأهداف المحددة مسبقاً لهذه الفترة</label>
  </Modal>;
}
function SpreadModal({ scheme, members, date, onClose }: { scheme: any; members: any[]; date: string; onClose: (ok?: boolean) => void }) {
  const [f, setF] = useState<any>({ year: date.slice(0, 4), kpi: scheme.kpis[0]?.key, total: "", method: "EQUAL", employeeId: "" });
  const [plan, setPlan] = useState<any>(null);
  const { run, busy } = useAction();
  return <Modal title="توزيع هدف السنة على فتراتها" onClose={() => onClose(!!plan)} footer={<><div className="grow" /><button className="btn" onClick={() => onClose(!!plan)}>{plan ? "تم" : "إلغاء"}</button>{!plan && <button className="btn primary" data-spread-ok disabled={busy || !(Number(f.total) > 0)} onClick={() => run(async () => setPlan(await api(`/incentives/${scheme.id}/targets/spread`, { body: { ...f, employeeId: f.employeeId || undefined } })), "وُزّع")}>توزيع</button>}</>}>
    {plan ? <div data-spread-plan><div className="alert ok small">وُزّع على {plan.members} عضو{plan.seasonal ? " بحسب موسمية مبيعات السنة الماضية" : " بالتساوي"}.</div><div className="pill-row">{plan.plan.map((p: any) => <span key={p.from} className="badge gray">{p.period}: <b className="num">{nn(p.target)}</b></span>)}</div></div>
      : <div className="form-grid"><Field label="المؤشر"><Select data-spread-kpi value={f.kpi} onChange={(e: any) => setF({ ...f, kpi: e.target.value })}>{scheme.kpis.map((k: any) => <option key={k.key} value={k.key}>{k.label}</option>)}</Select></Field><Field label="السنة"><NumInput value={f.year} onChange={(e: any) => setF({ ...f, year: e.target.value })} /></Field>
        <Field label="هدف السنة لكل عضو"><NumInput data-spread-total autoFocus value={f.total} onChange={(e: any) => setF({ ...f, total: e.target.value })} /></Field>
        <Field label="لمن"><Select value={f.employeeId} onChange={(e: any) => setF({ ...f, employeeId: e.target.value })}><option value="">كل الأعضاء (الهدف نفسه لكلٍّ)</option>{members.map((m: any) => <option key={m.employeeId} value={m.employeeId}>{m.name}</option>)}</Select></Field>
        <Field label="الطريقة" span2><Select data-spread-method value={f.method} onChange={(e: any) => setF({ ...f, method: e.target.value })}><option value="EQUAL">بالتساوي على الفترات</option><option value="SEASONAL">بحسب موسمية مبيعات السنة الماضية</option></Select></Field></div>}
  </Modal>;
}

// ═══════════════════════════ settlements ═══════════════════════════
function Runs() {
  const { data, reload } = useFetch<any[]>("/incentives/runs");
  const [open, setOpen] = useState<string | null>(new URLSearchParams(location.search).get("open"));
  return (
    <div className="card" data-runs>
      <div className="card-h"><h3>تسويات الحوافز</h3>{data && data.length > 0 && <ExportBtn name="تسويات الحوافز" rows={() => data.map((r) => ({ الرقم: r.number, البرنامج: r.schemeName, من: r.from, إلى: r.to, الأعضاء: r.members, الإجمالي: r.total, الحالة: RUN_AR[r.status], "أعدّها": r.createdBy, "اعتمدها": r.approvedBy }))} />}</div>
      {!data ? <Loading /> : !data.length ? <Empty text="لا تسويات — تُنشأ التسوية من صفحة البرنامج بعد انتهاء الفترة: «تسوية الفترة»" /> : <div className="table-wrap"><table className="tbl" data-runs-table><thead><tr><th>التسوية</th><th>البرنامج</th><th>الفترة</th><th className="n">الأعضاء</th><th className="n">الإجمالي</th><th>الحالة</th><th /></tr></thead>
        <tbody>{data.map((r) => <tr key={r.id} data-run={r.number}><td><button className="link-btn" data-run-open onClick={() => setOpen(r.id)}><b>{r.number}</b></button></td><td>{r.schemeName}</td><td className="small">{r.from} ← {r.to}</td><td className="n">{r.members}</td><td className="n"><b>{money(r.total)}</b></td><td><span className={`badge ${RUN_TONE[r.status]}`} data-run-status>{RUN_AR[r.status]}</span>{r.payrollPeriod && <div className="small muted">مسير {r.payrollPeriod}</div>}</td><td><button className="btn sm ghost" onClick={() => setOpen(r.id)}>فتح</button></td></tr>)}</tbody></table></div>}
      {open && <RunPanel id={open} onClose={() => { setOpen(null); reload(); }} />}
    </div>
  );
}
function RunPanel({ id, onClose }: { id: string; onClose: () => void }) {
  const { can } = useCompanyContext();
  const { data: r, reload, setData } = useFetch<any>(`/incentives/runs/${id}`, [id]);
  const { run, busy } = useAction();
  const [adj, setAdj] = useState<Record<string, { adjust: any; note: string }>>({});
  const [pay, setPay] = useState<any>({ via: "PAYROLL", period: today().slice(0, 7), date: today(), accountId: "" });
  useEffect(() => { if (r) { const m: any = {}; for (const l of r.lines) m[l.employeeId] = { adjust: l.adjust || "", note: l.note || "" }; setAdj(m); } }, [r?.id, r?.status, r?.total]);
  if (!r) return <Modal wide title="تسوية حوافز" onClose={onClose}><Loading /></Modal>;
  const W = can("hr.write"), draft = r.status === "DRAFT";
  const act = (path: string, body: any, msg: string) => run(async () => { setData(await api(`/incentives/runs/${id}/${path}`, { body })); }, msg);
  const changed = r.lines.some((l: any) => Number(adj[l.employeeId]?.adjust || 0) !== Number(l.adjust || 0) || (adj[l.employeeId]?.note || "") !== (l.note || ""));
  const saveAdj = () => run(async () => setData(await api(`/incentives/runs/${id}`, { method: "PUT", body: { adjust: r.lines.map((l: any) => ({ employeeId: l.employeeId, adjust: adj[l.employeeId]?.adjust || 0, note: adj[l.employeeId]?.note || "" })) } })), "حُفظ التعديل");
  return (
    <Modal wide title={<>تسوية {r.number} <span className={`badge ${RUN_TONE[r.status]}`} data-run-panel-status>{RUN_AR[r.status]}</span></>} onClose={onClose}
      footer={<>{W && r.status !== "CANCELLED" && <button className="btn danger" data-run-cancel disabled={busy} onClick={() => confirmDlg(r.entryId || r.status === "PAYROLL" ? "إلغاء التسوية؟ يُعكس قيدها أو تُسحب من مسير الرواتب." : "إلغاء التسوية؟") && act("cancel", {}, "أُلغيت")}>إلغاء التسوية</button>}<div className="grow" />
        {W && draft && <><button className="btn" data-run-recalc disabled={busy} title="إعادة قراءة المتحقق من الدفاتر" onClick={() => run(async () => setData(await api(`/incentives/runs/${id}`, { method: "PUT", body: { recalc: true } })), "أُعيد الحساب")}>إعادة الحساب</button>{changed && <button className="btn" data-run-save disabled={busy} onClick={saveAdj}>حفظ التعديلات</button>}<button className="btn primary" data-run-approve disabled={busy || changed} onClick={() => act("approve", {}, "اعتُمدت")}>اعتماد</button></>}
        {W && r.status === "APPROVED" && <button className="btn" data-run-unapprove disabled={busy} onClick={() => act("unapprove", {}, "أُلغي الاعتماد")}>إلغاء الاعتماد</button>}<button className="btn" onClick={onClose}>إغلاق</button></>}>
      <div className="facts"><Fact label="البرنامج"><Link to={`/incentives/s/${r.schemeId}`}>{r.schemeName}</Link></Fact><Fact label="الفترة">{r.from} ← {r.to}</Fact><Fact label="الإجمالي"><b className="num" data-run-total>{money(r.total)}</b></Fact><Fact label="أعدّها">{r.createdBy}</Fact>{r.approvedBy && <Fact label="اعتمدها">{r.approvedBy}</Fact>}{r.payrollPeriod && <Fact label="مسير الرواتب">{r.payrollPeriod}</Fact>}{r.entryId && <Fact label="قيد الاستحقاق"><Link to={`/journals/${r.entryId}`}>عرض القيد</Link></Fact>}{r.paidAt && <Fact label="صُرفت">{r.paidAt}</Fact>}</div>
      <div className="table-wrap mt"><table className="tbl compact" data-run-lines><thead><tr><th>الموظف</th><th className="n">الدرجة</th><th className="n">نسبة الصرف</th><th className="n">المحسوب</th><th className="n">تعديل (±)</th><th>سبب التعديل</th><th className="n">النهائي</th></tr></thead>
        <tbody>{r.lines.map((l: any) => <tr key={l.employeeId} data-run-line={l.name}><td><b>{l.name}</b><div className="small muted">{(l.kpis || []).map((k: any) => `${k.label} ${k.achievedPct === null ? "—" : `${k.achievedPct}%`}`).join(" · ")}</div></td><td className="n">{l.scorePct === null ? "—" : `${l.scorePct}%`}</td><td className="n">{l.payPct}%</td><td className="n">{money(l.amount)}</td>
          <td className="n">{draft && W ? <NumInput data-run-adjust style={{ width: 100 }} value={adj[l.employeeId]?.adjust ?? ""} onChange={(e: any) => setAdj({ ...adj, [l.employeeId]: { ...(adj[l.employeeId] || { note: "" }), adjust: e.target.value } })} /> : money(l.adjust, true)}</td>
          <td>{draft && W ? <Input data-run-note value={adj[l.employeeId]?.note ?? ""} onChange={(e: any) => setAdj({ ...adj, [l.employeeId]: { ...(adj[l.employeeId] || { adjust: "" }), note: e.target.value } })} placeholder={Number(adj[l.employeeId]?.adjust || 0) ? "مطلوب" : ""} /> : <span className="small">{l.note || ""}</span>}</td><td className="n"><b>{money(l.final)}</b></td></tr>)}</tbody></table></div>
      {W && r.status === "APPROVED" && <div className="card mt" data-run-pay><div className="card-b">
        <div className="seg"><button className={pay.via === "PAYROLL" ? "on" : ""} data-pay-payroll onClick={() => setPay({ ...pay, via: "PAYROLL" })}>تُصرف مع الرواتب</button><button className={pay.via === "JOURNAL" ? "on" : ""} data-pay-journal onClick={() => setPay({ ...pay, via: "JOURNAL" })}>تُقيَّد مستحقة وتُصرف وحدها</button></div>
        <div className="form-grid mt">{pay.via === "PAYROLL" ? <Field label="شهر المسير" hint="تدخل «مكافأة» لكل عضو في مسير هذا الشهر"><Input type="month" data-pay-period value={pay.period} onChange={(e: any) => setPay({ ...pay, period: e.target.value })} /></Field> : <Field label="تاريخ القيد" hint="من ح/ مكافآت وحوافز إلى ح/ حوافز مستحقة"><Input type="date" data-pay-date value={pay.date} onChange={(e: any) => setPay({ ...pay, date: e.target.value })} /></Field>}</div>
        <button className="btn primary mt" data-pay-ok disabled={busy} onClick={() => act("pay", pay.via === "PAYROLL" ? { via: "PAYROLL", period: pay.period, date: today() } : { via: "JOURNAL", date: pay.date }, pay.via === "PAYROLL" ? "أُضيفت إلى مسير الرواتب" : "قُيّدت مستحقة")}>{pay.via === "PAYROLL" ? "إضافة إلى المسير" : "ترحيل الاستحقاق"}</button></div></div>}
      {r.status === "POSTED" && can("payments.write") && <div className="card mt" data-run-settle><div className="card-b"><div className="form-grid"><Field label="تُصرف من"><PayAccount data-settle-account value={pay.accountId} onChange={(v) => setPay({ ...pay, accountId: v })} /></Field><Field label="التاريخ"><Input type="date" value={pay.date} onChange={(e: any) => setPay({ ...pay, date: e.target.value })} /></Field></div>
        <button className="btn primary mt" data-settle-ok disabled={busy || !pay.accountId} onClick={() => act("settle", { accountId: pay.accountId, date: pay.date }, "صُرفت")}>صرف {money(r.total)}</button></div></div>}
      {r.status === "PAYROLL" && <div className="alert info small mt">أُضيف حافز كل عضو «مكافأة» في مسير {r.payrollPeriod} — يُصرف مع الراتب من <Link to="/payroll">مسيرات الرواتب</Link>.</div>}
    </Modal>
  );
}

// ═══════════════════════════ «my targets» ═══════════════════════════
export function MyTargetsPage() {
  const { data } = useFetch<any>("/my-targets");
  if (!data) return <Loading />;
  if (!data.linked) return <div className="card"><div className="card-b"><Empty text="مستخدمك غير مربوط بمندوب له ملف موظف — يربطه المدير من شاشة المندوبين (حقل «المستخدم» وحقل «الموظف») فتظهر أهدافك هنا." /></div></div>;
  return (
    <div className="grid" data-my-targets>
      {!data.schemes.length && <div className="card"><div className="card-b"><Empty text={`لست مشاركاً في برنامج حوافز مفعّل حالياً يا ${data.employee}`} /></div></div>}
      {data.schemes.map((s: any) => { const l = s.line; return (
        <div className="card" key={s.scheme.id} data-my-scheme={s.scheme.name}>
          <div className="card-h"><h3>{s.scheme.name} <span className="small muted">{s.period.label}</span></h3>{l.rank && <span className="badge teal">ترتيبك {l.rank} من {s.members}</span>}</div>
          <div className="card-b">
            <div className="fc-kpis"><div className={"fc-kpi" + (l.scorePct !== null && l.scorePct >= 100 ? " good" : "")}><span>نسبة تحقيقك</span><b className="num" data-my-score>{l.scorePct === null ? "—" : `${l.scorePct}%`}</b><small>انقضى {nn(s.elapsedPct, 0)}% من الفترة</small></div>
              <div className="fc-kpi good"><span>حافزك المتوقع حتى الآن</span><b className="num" data-my-amount>{money(l.amount)}</b><small>نسبة الصرف {l.payPct}%</small></div><div className="fc-kpi"><span>عند تحقيق الهدف كاملاً</span><b className="num">{money(l.basis.amount)}</b><small>{l.basis.step}</small></div></div>
            <div className="grid mt" style={{ gap: 10 }}>{l.kpis.map((k: any) => <div key={k.key} data-my-kpi={k.label}><div className="row between"><b>{k.label}</b><span className="small"><span className="num">{k.actual === null ? "—" : nn(k.actual)}</span> من <span className="num">{k.target === null ? "بلا هدف" : nn(k.target)}</span>{k.achievedPct !== null && <> — <b className={k.achievedPct >= 100 ? "pos-val" : ""}>{k.achievedPct}%</b></>}</span></div>
              <ScoreBar pct={k.achievedPct} mark={s.elapsedPct} />{k.target !== null && k.actual !== null && !k.down && k.actual < k.target && <div className="small muted">باقٍ لك <b className="num">{nn(k.target - k.actual)}</b> لبلوغ الهدف</div>}{k.achievedPct === null && <div className="small muted">{k.step}</div>}</div>)}</div>
            {l.notes.map((nt: string, i: number) => <div key={i} className="small muted mt">• {nt}</div>)}
          </div>
        </div>); })}
      {data.history.length > 0 && <div className="card"><div className="card-h"><h3>ما سبق</h3></div><div className="table-wrap"><table className="tbl compact" data-my-history><thead><tr><th>البرنامج</th><th>الفترة</th><th className="n">نسبة التحقيق</th><th className="n">الحافز</th><th>الحالة</th></tr></thead>
        <tbody>{data.history.map((h: any, i: number) => <tr key={i}><td>{h.scheme}</td><td className="small">{h.from} ← {h.to}</td><td className="n">{h.scorePct === null ? "—" : `${h.scorePct}%`}</td><td className="n"><b>{money(h.amount)}</b></td><td><span className={`badge ${RUN_TONE[h.status]}`}>{RUN_AR[h.status]}</span></td></tr>)}</tbody></table></div></div>}
    </div>
  );
}
