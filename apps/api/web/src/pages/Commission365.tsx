/**
 * 3.65.0: commission plans — the plan list and its editor (rules, bands, scope, gate, cap) with a live trial, the card
 * that shows how a commission was computed step by step, the comparison of plans, and representatives made from employees.
 */
import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, q, useFetch, useAction, useCompanyContext, Loading, Empty, Modal, Field, Input, Select, NumInput, money, qty, confirmDlg } from "../lib";
import { CUR } from "../shared/country";

const MONEY = ["SALES", "PROFIT", "COLLECTED", "TEAM_SALES", "TEAM_PROFIT"]; // 3.69.0: what the rest of his team sold is money too
const SCOPED = ["UNITS", "SALES", "PROFIT"];
const isMoney = (m: string) => MONEY.includes(m);
const shown = (m: string, v: number) => (isMoney(m) ? money(v) : qty(v));
/** What the «value» of a band means for this measure and method — the word beside the box. */
function unitOf(measure: string, method: string) {
  if (method === "TIER_FIXED" || method === "TARGET_FIXED") return `مبلغ مقطوع (${CUR()})`;
  return isMoney(measure) ? "النسبة %" : `${CUR()} لكل ${measure === "UNITS" ? "وحدة" : measure === "INVOICES" ? "فاتورة" : "عميل جديد"}`;
}
const fromOf = (measure: string, method: string) => (method === "TARGET_FIXED" ? "من تحقيق % من الهدف" : isMoney(measure) ? `من مبلغ (${CUR()})` : "من عدد");

/** How a commission was computed: every rule with what was measured, the band reached, the steps and the amount. */
export function CalcCard({ calc, returns }: { calc: any; returns?: any }) {
  if (!calc) return null;
  return (
    <div className="card mt" data-calc>
      <div className="card-h"><h3>تفصيل طريقة الاحتساب <span className="muted small">خطة: {calc.planName}</span></h3></div>
      <div className="card-b">
        <div className="table-wrap"><table className="tbl compact" data-calc-lines><thead><tr><th>القاعدة</th><th>ما يُقاس</th><th className="n">القيمة بعد المرتجعات</th><th>الطريقة</th><th>خطوات الحساب</th><th className="n">المبلغ</th></tr></thead><tbody>
          {calc.lines.map((l: any, i: number) => <tr key={i} data-calc-line={i}>
            <td><b>{l.label}</b></td><td className="small">{l.measureName}</td>
            <td className="num">{shown(l.measure, l.measured)}{l.returns > 0 && <div className="small muted">خُصم مرتجع {shown(l.measure, l.returns)}</div>}</td>
            <td className="small">{l.methodName}</td>
            <td className="small">{l.steps.length ? l.steps.map((s: any, k: number) => <div key={k}>{s.text} = <b>{money(s.amount)}</b></div>) : <span className="muted">لم يبلغ أول شريحة</span>}</td>
            <td className="num"><b>{money(l.amount)}</b></td>
          </tr>)}
          {calc.lines.length > 1 && <tr style={{ fontWeight: 700 }}><td colSpan={5}>مجموع القواعد</td><td className="num" data-calc-gross>{money(calc.gross)}</td></tr>}
        </tbody></table></div>
        {calc.notes.map((x: string, i: number) => <div key={i} className="alert warn small mt" data-calc-note>{x}</div>)}
        <div className="row mt" style={{ justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
          <div className="small muted">{calc.target > 0 ? `هدف الفترة ${money(calc.target)} — تحقق منه ${calc.achievedPct}%` : "لا هدف محدداً لهذا المندوب"}{returns && returns.net > 0 ? ` · مرتجعات الفترة ${money(returns.net)} (${qty(returns.units)} وحدة) خُصمت تلقائياً` : ""}</div>
          <div><span className="muted">العمولة المستحقة: </span><b style={{ fontSize: "1.15em" }} data-calc-amount>{money(calc.amount)} {CUR()}</b></div>
        </div>
        {returns && returns.priorNet > 0 && <div className="hint" data-calc-prior>من المرتجعات {money(returns.priorNet)} ({qty(returns.priorUnits)} وحدة) عن فواتير فترة سابقة سبق احتساب عمولتها — خُصمت من هذه الفترة.</div>}
      </div>
    </div>
  );
}

const blankRule = () => ({ label: "", measure: "SALES", method: "RATE", rate: 2, tiers: [{ from: 0, value: 0 }], categoryIds: [], productIds: [] });
const TRIAL = [["units", "الوحدات"], ["sales", "صافي المبيعات"], ["profit", "مجمل الربح"], ["collected", "المحصَّل"], ["invoices", "عدد الفواتير"], ["newCustomers", "عملاء جدد"], ["target", "هدف الفترة"]];

function PlanEditor({ plan, meta, onClose }: { plan: any; meta: any; onClose: (saved?: boolean) => void }) {
  const { run, busy } = useAction();
  const cats = useFetch<any>("/categories");
  const [f, setF] = useState<any>({ name: "", description: "", gatePct: "", cap: "", isActive: true, ...plan, rules: plan.rules?.length ? plan.rules.map((r: any) => ({ ...blankRule(), ...r, tiers: r.tiers?.length ? r.tiers : [{ from: 0, value: 0 }] })) : [blankRule()] });
  const [vals, setVals] = useState<any>({ units: 3200, sales: 120000, profit: 30000, collected: 90000, invoices: 40, newCustomers: 3, target: 100000 });
  const [sim, setSim] = useState<any>(null);
  const [simErr, setSimErr] = useState("");
  const setRule = (i: number, patch: any) => setF({ ...f, rules: f.rules.map((r: any, k: number) => (k === i ? { ...r, ...patch } : r)) });
  const setTier = (i: number, j: number, patch: any) => setRule(i, { tiers: f.rules[i].tiers.map((t: any, k: number) => (k === j ? { ...t, ...patch } : t)) });
  const body = () => ({ ...f, gatePct: f.gatePct === "" ? null : f.gatePct, cap: f.cap === "" ? null : f.cap });
  const key = JSON.stringify([f.rules, f.gatePct, f.cap, vals]);
  useEffect(() => {
    const h = setTimeout(() => { api("/commission-plans/simulate", { body: { plan: { ...body(), name: f.name || "تجربة" }, values: vals } }).then((r) => { setSim(r); setSimErr(""); }).catch((e) => { setSim(null); setSimErr(String(e?.message || e)); }); }, 350);
    return () => clearTimeout(h);
  }, [key]);
  const catRows: any[] = Array.isArray(cats.data) ? cats.data : cats.data?.rows || cats.data?.categories || [];
  return (
    <Modal wide title={plan.id ? `خطة العمولة: ${plan.name}` : "خطة عمولة جديدة"} onClose={() => onClose()} footer={<><button className="btn" onClick={() => onClose()}>إلغاء</button><button className="btn primary" data-plan-save disabled={busy || !String(f.name).trim()} onClick={() => run(async () => { if (plan.id) await api(`/commission-plans/${plan.id}`, { method: "PUT", body: body() }); else await api("/commission-plans", { body: body() }); onClose(true); }, "حُفظت الخطة")}>حفظ الخطة</button></>}>
      <div data-plan-editor>
        <div className="grid c2">
          <Field label="اسم الخطة"><Input autoFocus data-plan-name value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
          <Field label="وصف مختصر"><Input value={f.description || ""} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
          <Field label="حد الاستحقاق: % من الهدف" hint="لا عمولة إن لم يبلغ المندوب هذه النسبة من هدفه. اتركه فارغاً لإلغائه"><NumInput data-plan-gate value={f.gatePct ?? ""} onChange={(e) => setF({ ...f, gatePct: e.target.value })} /></Field>
          <Field label={`سقف العمولة للفترة (${CUR()})`} hint="أقصى ما تدفعه الخطة عن فترة التسوية الواحدة. اتركه فارغاً لإلغائه"><NumInput data-plan-cap value={f.cap ?? ""} onChange={(e) => setF({ ...f, cap: e.target.value })} /></Field>
        </div>
        <h4 className="mt">قواعد الاحتساب <span className="muted small">العمولة = مجموع القواعد. الشرائح تُقاس على مجموع الفترة التي تُسوّى (شهر في العادة)</span></h4>
        {f.rules.map((r: any, i: number) => <div key={i} className="card mt" data-rule={i} style={{ background: "transparent" }}><div className="card-b">
          <div className="grid c2">
            <Field label="اسم القاعدة"><Input value={r.label} placeholder="مثال: عمولة الوحدات" onChange={(e) => setRule(i, { label: e.target.value })} /></Field>
            <Field label="ما يُقاس"><Select data-rule-measure value={r.measure} onChange={(e) => setRule(i, { measure: e.target.value })}>{meta.measures.map((m: any) => <option key={m.key} value={m.key}>{m.name}</option>)}</Select></Field>
            <Field label="طريقة الاحتساب"><Select data-rule-method value={r.method} onChange={(e) => setRule(i, { method: e.target.value })}>{meta.methods.map((m: any) => <option key={m.key} value={m.key}>{m.name}</option>)}</Select></Field>
            {r.method === "RATE" && <Field label={unitOf(r.measure, r.method)}><NumInput data-rule-rate value={r.rate} onChange={(e) => setRule(i, { rate: e.target.value })} /></Field>}
          </div>
          {r.method !== "RATE" && <div className="mt" data-tiers>
            <table className="tbl compact" style={{ maxWidth: 520 }}><thead><tr><th>{fromOf(r.measure, r.method)}</th><th>{unitOf(r.measure, r.method)}</th><th /></tr></thead><tbody>
              {r.tiers.map((t: any, j: number) => <tr key={j}><td><NumInput data-tier-from value={t.from} onChange={(e) => setTier(i, j, { from: e.target.value })} /></td><td><NumInput data-tier-value value={t.value} onChange={(e) => setTier(i, j, { value: e.target.value })} /></td><td>{r.tiers.length > 1 && <button className="btn sm ghost" onClick={() => setRule(i, { tiers: r.tiers.filter((_: any, k: number) => k !== j) })}>✕</button>}</td></tr>)}
            </tbody></table>
            <button className="btn sm mt" data-tier-add onClick={() => setRule(i, { tiers: [...r.tiers, { from: "", value: "" }] })}>＋ شريحة</button>
            <div className="hint">{r.method === "TIER_WHOLE" ? "الشريحة التي يبلغها المندوب تُطبَّق على كل ما قيس، من أوله." : r.method === "TIER_MARGINAL" ? "كل شريحة تُطبَّق على الجزء الواقع فيها فقط، كشرائح الضريبة." : r.method === "TIER_FIXED" ? "يأخذ المبلغ المقطوع لأعلى شريحة بلغها — مثل: 3000 وحدة فأكثر = مبلغ محدد." : "مبلغ مقطوع حسب نسبة ما حققه من هدف مبيعاته."}</div>
          </div>}
          {SCOPED.includes(r.measure) && r.method !== "TARGET_FIXED" && catRows.length > 0 && <Field label="تقتصر على تصنيفات (اختياري)" hint="اتركها فارغة لتشمل كل الأصناف">
            <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>{catRows.map((c: any) => { const on = r.categoryIds.includes(c.id); return <label key={c.id} className={"badge " + (on ? "green" : "")} style={{ cursor: "pointer" }}><input type="checkbox" checked={on} style={{ marginInlineEnd: 4 }} onChange={() => setRule(i, { categoryIds: on ? r.categoryIds.filter((x: string) => x !== c.id) : [...r.categoryIds, c.id] })} />{c.name}</label>; })}</div>
          </Field>}
          {f.rules.length > 1 && <button className="btn sm ghost mt" data-rule-del onClick={() => setF({ ...f, rules: f.rules.filter((_: any, k: number) => k !== i) })}>حذف القاعدة</button>}
        </div></div>)}
        <button className="btn mt" data-rule-add onClick={() => setF({ ...f, rules: [...f.rules, blankRule()] })}>＋ قاعدة أخرى</button>

        <h4 className="mt">جرّب الخطة بأرقام <span className="muted small">لا يُحفظ شيء — غيّر الأرقام وشاهد العمولة</span></h4>
        <div className="grid c4" data-plan-trial>{TRIAL.map(([k, l]) => <div key={k}><Field label={l}><NumInput data-trial={k} value={vals[k]} onChange={(e) => setVals({ ...vals, [k]: e.target.value })} /></Field></div>)}</div>
        {simErr ? <div className="alert warn small mt" data-sim-error>{simErr}</div> : sim ? <CalcCard calc={sim} /> : null}
      </div>
    </Modal>
  );
}

export function CommissionPlansPage() {
  const { can } = useCompanyContext();
  const { data, reload } = useFetch<any>("/commission-plans");
  const { run, busy } = useAction();
  const [edit, setEdit] = useState<any>(null);
  const W = can("accounting.write");
  const summary = (r: any) => { const m = data.measures.find((x: any) => x.key === r.measure)?.name || r.measure;
    if (r.method === "RATE") return `${r.label}: ${r.rate}${isMoney(r.measure) ? "%" : ` ${CUR()}`} على ${m}`;
    return `${r.label}: ${r.tiers.map((t: any) => `من ${qty(t.from)}${r.method === "TARGET_FIXED" ? "%" : ""} ← ${t.value}${(r.method === "TIER_WHOLE" || r.method === "TIER_MARGINAL") && isMoney(r.measure) ? "%" : ""}`).join(" ، ")}`; };
  return (
    <div data-plans-page>
      <div className="card"><div className="card-h"><h3>خطط العمولات</h3><div className="row" style={{ gap: 8 }}><Link to="/sales-reps" className="btn sm">المندوبون</Link><Link to="/commissions" className="btn sm">العمولات والتسويات</Link>{W && <button className="btn primary sm" data-plan-new onClick={() => setEdit({})}>＋ خطة</button>}</div></div><div className="card-b">
        <div className="alert info small">الخطة تجمع قاعدة أو أكثر: نسبة ثابتة، شرائح على الكل، شرائح تصاعدية، مبلغ مقطوع عند بلوغ عدد وحدات أو مبلغ، أو مكافأة على تحقيق الهدف — على الوحدات أو المبيعات أو الربح أو المحصَّل أو عدد الفواتير أو العملاء الجدد. المرتجعات تُخصم تلقائياً. اربط الخطة بالمندوب من شاشة المندوبين.</div>
        {!data ? <Loading /> : !data.plans.length ? <Empty text="لا خطط بعد — المندوب بلا خطة تُحسب عمولته بنسبته البسيطة" /> : <div className="table-wrap"><table className="tbl" data-plans><thead><tr><th>الخطة</th><th>القواعد</th><th className="n">حد الاستحقاق</th><th className="n">السقف</th><th className="n">المندوبون</th><th>الحالة</th><th /></tr></thead><tbody>
          {data.plans.map((p: any) => <tr key={p.id} data-plan={p.id}>
            <td><b>{p.name}</b>{p.description && <div className="small muted">{p.description}</div>}</td>
            <td className="small">{p.rules.map((r: any, i: number) => <div key={i}>{summary(r)}</div>)}</td>
            <td className="num">{p.gatePct ? `${p.gatePct}%` : "—"}</td><td className="num">{p.cap ? money(p.cap) : "—"}</td><td className="num">{p.reps}</td>
            <td>{p.isActive ? <span className="badge green">فعّالة</span> : <span className="badge">موقوفة</span>}</td>
            <td style={{ whiteSpace: "nowrap" }}>{W && <><button className="btn sm" data-plan-edit onClick={() => setEdit(p)}>تعديل وتجربة</button> <button className="btn sm ghost" data-plan-del disabled={busy} onClick={() => confirmDlg(`حذف الخطة «${p.name}»؟`) && run(async () => { await api(`/commission-plans/${p.id}`, { method: "DELETE" }); reload(); })}>حذف</button></>}</td>
          </tr>)}
        </tbody></table></div>}
      </div></div>
      {edit && data && <PlanEditor plan={edit} meta={data} onClose={(s) => { setEdit(null); if (s) reload(); }} />}
    </div>
  );
}

/** What every representative would have earned in the period under each plan. */
export function CompareCard({ from, to }: { from: string; to: string }) {
  const { data: d } = useFetch<any>("/commissions/compare" + q({ from, to }));
  if (!d) return <Loading />;
  if (!d.plans.length) return <Empty text="لا خطط للمقارنة — أنشئها من «خطط العمولات»" />;
  return (
    <div data-compare>
      <div className="hint">ما كان سيأخذه كل مندوب عن الفترة لو طُبّقت عليه كل خطة — للمفاضلة بين طرق الاحتساب قبل اعتمادها. لا يُغيّر شيئاً.</div>
      <div className="table-wrap"><table className="tbl compact"><thead><tr><th>المندوب</th><th className="n">الوحدات</th><th className="n">صافي المبيعات</th><th className="n">الحالي</th>{d.plans.map((p: any) => <th key={p.id} className="n">{p.name}</th>)}</tr></thead><tbody>
        {d.rows.map((r: any) => <tr key={r.id} data-compare-row={r.id}><td><b>{r.name}</b><div className="small muted">{r.currentPlan}</div></td><td className="num">{qty(r.units)}</td><td className="num">{money(r.net)}</td><td className="num"><b>{money(r.current)}</b></td>{d.plans.map((p: any) => <td key={p.id} className="num">{money(r.byPlan[p.id])}</td>)}</tr>)}
        <tr style={{ fontWeight: 700 }}><td>إجمالي ما تدفعه المنشأة</td><td /><td /><td className="num">{money(d.currentTotal)}</td>{d.plans.map((p: any) => <td key={p.id} className="num">{money(p.total)}</td>)}</tr>
      </tbody></table></div>
    </div>
  );
}

/** Representatives made from employees — for a company whose staff all earn commission. */
export function FromEmployeesModal({ onClose }: { onClose: (done?: boolean) => void }) {
  const { run, busy } = useAction();
  const emps = useFetch<any[]>("/employees");
  const reps = useFetch<any[]>("/sales-reps");
  const plans = useFetch<any>("/commission-plans");
  const [sel, setSel] = useState<string[]>([]);
  const [planId, setPlanId] = useState("");
  const [target, setTarget] = useState<any>(0);
  const taken = new Set((reps.data || []).map((r: any) => r.employeeId).filter(Boolean));
  const free = (emps.data || []).filter((e: any) => e.isActive !== false && !taken.has(e.id));
  return (
    <Modal title="إضافة مندوبين من الموظفين" onClose={() => onClose()} footer={<><button className="btn" onClick={() => onClose()}>إلغاء</button><button className="btn primary" data-emp-save disabled={busy || !sel.length} onClick={() => run(async () => { const r = await api("/sales-reps/from-employees", { body: { employeeIds: sel, planId: planId || null, targetMonthly: target } }); onClose(true); return r; }, "أُضيف المندوبون")}>إضافة {sel.length || ""}</button></>}>
      <div data-from-employees>
        <div className="grid c2">
          <Field label="خطة العمولة"><Select data-emp-plan value={planId} onChange={(e) => setPlanId(e.target.value)}><option value="">— بلا خطة (نسبة بسيطة تُحدَّد لاحقاً) —</option>{(plans.data?.plans || []).filter((p: any) => p.isActive).map((p: any) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></Field>
          <Field label={`الهدف الشهري لكل منهم (${CUR()})`}><NumInput value={target} onChange={(e) => setTarget(e.target.value)} /></Field>
        </div>
        {!emps.data ? <Loading /> : !free.length ? <Empty text="كل الموظفين النشطين مندوبون بالفعل، أو لا موظفين" /> : <>
          <div className="row mt" style={{ gap: 8 }}><button className="btn sm" data-emp-all onClick={() => setSel(free.map((e: any) => e.id))}>تحديد الكل ({free.length})</button><button className="btn sm ghost" onClick={() => setSel([])}>إلغاء التحديد</button></div>
          <div className="table-wrap mt" style={{ maxHeight: 320, overflow: "auto" }}><table className="tbl compact"><tbody>{free.map((e: any) => <tr key={e.id}><td style={{ width: 30 }}><input type="checkbox" data-emp={e.id} checked={sel.includes(e.id)} onChange={() => setSel(sel.includes(e.id) ? sel.filter((x) => x !== e.id) : [...sel, e.id])} /></td><td>{e.name}</td><td className="small muted">{e.code}</td><td className="small">{e.department || e.jobTitle || ""}</td></tr>)}</tbody></table></div>
        </>}
        <div className="hint">يُربط كل مندوب بملف الموظف، فيمكن صرف عمولته مع راتبه من مسير الرواتب. قسم الموظف يصير فريق المندوب.</div>
      </div>
    </Modal>
  );
}
