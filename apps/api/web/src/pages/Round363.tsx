/**
 * 3.63.0: the forgotten-password and link pages, the invitation and password-link windows of the users screen, the
 * member's approval limits, approval requests, and sales representatives with their statement and commission.
 */
import React, { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api, q, useFetch, useAction, useToast, useCompanyContext, Loading, Empty, Modal, Field, Input, Select, NumInput, money, fmtDate, fmtDT, today, confirmDlg, PeriodFilter, session } from "../lib";
import { CUR } from "../shared/country";
import { CalcCard, CompareCard, FromEmployeesModal } from "./Commission365";
import { Tabs, qty } from "../lib";
import { RecordPanel } from "./RecordPanel";

// ───────────────────────── password links (before signing in) ─────────────────────────
const Shell = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <div className="auth"><div className="form"><div className="box card"><div className="card-b"><h2 className="mb">{title}</h2>{children}</div></div></div></div>
);
export function ForgotPage() {
  const { run, busy } = useAction();
  const [email, setEmail] = useState("");
  const [done, setDone] = useState<any>(null);
  return (
    <Shell title="نسيت كلمة المرور">
      {done ? <div data-forgot-done>
        {done.mail ? <div className="alert ok">إن كان هذا البريد مسجلاً فقد أرسلنا إليه رابطاً لاختيار كلمة مرور جديدة. الرابط صالح ساعتين ولمرة واحدة — راجع البريد الوارد وغير المرغوب.</div>
          : <div className="alert warn">إرسال البريد غير مفعّل على هذا الخادم. اطلب من مالك منشأتك أو مدير النظام فيها «رابط كلمة المرور» من شاشة المستخدمين، وسيرسله إليك.</div>}
        <Link to="/login" className="btn primary block mt">العودة لتسجيل الدخول</Link>
      </div> : <form onSubmit={(e) => { e.preventDefault(); run(async () => setDone(await api("/auth/forgot", { body: { email } }))); }}>
        <p className="muted small">اكتب بريد حسابك ونرسل إليه رابطاً لاختيار كلمة مرور جديدة.</p>
        <Field label="البريد الإلكتروني"><Input required type="email" dir="ltr" autoFocus data-forgot-email value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
        <button className="btn primary lg block mt" disabled={busy} data-forgot-send>إرسال الرابط</button>
        <div className="muted small mt" style={{ textAlign: "center" }}><Link to="/login">العودة لتسجيل الدخول</Link></div>
      </form>}
    </Shell>
  );
}
export function ResetPage() {
  const { token } = useParams();
  const nav = useNavigate();
  const { run, busy } = useAction();
  const [info, setInfo] = useState<any>(null);
  const [p1, setP1] = useState(""); const [p2, setP2] = useState("");
  const [ok, setOk] = useState(false);
  useEffect(() => { api(`/auth/reset/${token}`).then(setInfo).catch(() => setInfo({ valid: false })); }, [token]);
  if (!info) return <Shell title="كلمة المرور"><Loading /></Shell>;
  if (ok) return <Shell title="تم حفظ كلمة المرور"><div className="alert ok" data-reset-done>كلمة مرورك الجديدة جاهزة. سُجّل الخروج من كل الأجهزة — ادخل بها الآن.</div><button className="btn primary lg block mt" onClick={() => { session.token = null; window.location.assign("/login"); }}>تسجيل الدخول</button></Shell>;
  if (!info.valid) return <Shell title="الرابط غير صالح"><div className="alert err" data-reset-invalid>هذا الرابط استُخدم من قبل أو انتهت مدته.</div><Link to="/forgot" className="btn primary block mt">طلب رابط جديد</Link><div className="muted small mt" style={{ textAlign: "center" }}><Link to="/login">تسجيل الدخول</Link></div></Shell>;
  const invite = info.kind === "INVITE";
  return (
    <Shell title={invite ? "مرحباً بك في ميزان" : "كلمة مرور جديدة"}>
      <p className="muted" data-reset-who>{invite ? <>أُضفت مستخدماً{info.companyName ? <> في <b>{info.companyName}</b></> : null}. اختر كلمة مرورك لتدخل بالبريد <b dir="ltr">{info.email}</b>.</> : <>اختر كلمة مرور جديدة للحساب <b dir="ltr">{info.email}</b>.</>}</p>
      <form onSubmit={(e) => { e.preventDefault(); if (p1 !== p2) return; run(async () => { await api("/auth/reset", { body: { token, password: p1 } }); setOk(true); }); }}>
        <Field label="كلمة المرور الجديدة" hint="8 أحرف على الأقل، حروف وأرقام"><Input required type="password" dir="ltr" autoFocus data-reset-p1 value={p1} onChange={(e) => setP1(e.target.value)} /></Field>
        <Field label="أعد كتابتها"><Input required type="password" dir="ltr" data-reset-p2 value={p2} onChange={(e) => setP2(e.target.value)} /></Field>
        {p2 && p1 !== p2 && <div className="alert err small">الكلمتان غير متطابقتين</div>}
        <button className="btn primary lg block mt" data-reset-save disabled={busy || !p1 || p1 !== p2}>حفظ كلمة المرور</button>
      </form>
      {!invite && <div className="muted small mt" style={{ textAlign: "center" }}><a href="/login" onClick={(e) => { e.preventDefault(); nav("/login"); }}>تسجيل الدخول</a></div>}
    </Shell>
  );
}

// ───────────────────────── users screen: links and limits ─────────────────────────
/** Shows a one-use link to hand to the user (copy, or WhatsApp). */
export function LinkModal({ title, link, mailed, email, note, onClose }: { title: string; link: string | null; mailed: boolean; email: string; note: string; onClose: () => void }) {
  const toast = useToast();
  return (
    <Modal narrow title={title} onClose={onClose} footer={<button className="btn primary" onClick={onClose}>تم</button>}>
      <div data-link-modal>
        {mailed ? <div className="alert ok small">أُرسل الرابط إلى <b dir="ltr">{email}</b>.</div> : link ? <div className="alert warn small">إرسال البريد غير مفعّل على الخادم — سلّم الرابط للمستخدم بنفسك.</div> : null}
        {link ? <>
          <Field label="الرابط" hint={note}><Input readOnly dir="ltr" data-user-link value={link} onFocus={(e) => e.target.select()} /></Field>
          <div className="row" style={{ gap: 8 }}>
            <button className="btn sm" onClick={() => { navigator.clipboard?.writeText(link); toast("نُسخ الرابط", "ok"); }}>نسخ الرابط</button>
            <a className="btn sm" target="_blank" rel="noreferrer" href={`https://wa.me/?text=${encodeURIComponent(link)}`}>إرساله بواتساب</a>
          </div>
        </> : <div className="hint">لهذا المستخدم حساب في منشأة أخرى أيضاً، فالرابط يصل إلى بريده فقط ولا يُعرض هنا.</div>}
      </div>
    </Modal>
  );
}
const LIMITS: [string, string][] = [["sales", "مستندات المبيعات"], ["purchases", "مستندات المشتريات"], ["expenses", "المصروفات"], ["payments", "سندات الصرف"]];
export const limitsText = (l: any) => (l ? LIMITS.filter(([k]) => l[k] !== undefined && l[k] !== null).map(([k, ar]) => `${ar}: ${Number(l[k]).toLocaleString("en-US")}`).join(" · ") : "");
export function LimitsModal({ user, onClose }: { user: any; onClose: (saved?: boolean) => void }) {
  const { run, busy } = useAction();
  const [f, setF] = useState<any>({ ...(user.amountLimits || {}) });
  return (
    <Modal narrow title={`حدود الاعتماد — ${user.fullName}`} onClose={() => onClose()} footer={<><button className="btn" onClick={() => onClose()}>إلغاء</button><button className="btn primary" data-limits-save disabled={busy} onClick={() => run(async () => { await api(`/users/${user.id}`, { method: "PUT", body: { amountLimits: Object.fromEntries(LIMITS.map(([k]) => [k, f[k] === "" || f[k] === undefined ? null : f[k]])) } }); onClose(true); }, "حُفظت الحدود")}>حفظ</button></>}>
      <div className="alert info small">أقصى مبلغ يرحّله هذا المستخدم بنفسه (شاملاً الضريبة). ما زاد يُرسل للاعتماد ويرحَّل عند اعتماده ممن له صلاحية «اعتماد المستندات» وحدّه يغطي المبلغ. اترك الخانة فارغة = بلا حد.</div>
      <div className="grid">{LIMITS.map(([k, ar]) => <div key={k}><Field label={`${ar} (${CUR()})`}><NumInput data-limit-amount={k} value={f[k] ?? ""} placeholder="بلا حد" onChange={(e) => setF({ ...f, [k]: e.target.value })} /></Field></div>)}</div>
    </Modal>
  );
}

// ───────────────────────── approval requests ─────────────────────────
const ST: Record<string, [string, string]> = { PENDING: ["بانتظار الاعتماد", "amber"], APPROVED: ["اعتُمد", "green"], REJECTED: ["رُفض", "red"], CANCELLED: ["سُحب", ""] };
export function ApprovalsPage() {
  const [tab, setTab] = useState("PENDING");
  const { data, reload } = useFetch<any>("/approvals" + q({ status: tab === "ALL" ? undefined : tab }));
  const { run, busy } = useAction();
  const [rej, setRej] = useState<any>(null);
  const [note, setNote] = useState("");
  const open = (r: any) => (r.result?.type === "invoice" ? `/doc/${r.result.id}` : r.kind === "SALE" || r.kind === "PURCHASE" ? (r.entityId ? `/doc/${r.entityId}` : null) : null);
  return (
    <div data-approvals-page>
      <div className="card"><div className="card-h"><h3>طلبات الاعتماد {data && data.pending > 0 && <span className="badge amber">{data.pending} بانتظار</span>}</h3></div><div className="card-b">
        <div className="alert info small">يصل إلى هنا كل مستند تجاوز مبلغُه حدَّ من أدخله (فاتورة، مصروف، سند صرف). اعتماده يرحّله فوراً باسم من أدخله، ورفضه يحتاج سبباً. {data && !data.approver && "تظهر لك طلباتك أنت ونتيجتها."}</div>
        <div className="tabs" role="tablist">{[["PENDING", "بانتظار الاعتماد"], ["ALL", "الكل"]].map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? "active" : ""} onClick={() => setTab(k)}>{l}</button>)}</div>
        {!data ? <Loading /> : !data.rows.length ? <Empty text={tab === "PENDING" ? "لا مستندات بانتظار الاعتماد" : "لا طلبات"} /> : <div className="table-wrap"><table className="tbl" data-approvals><thead><tr><th>المستند</th><th>النوع</th><th className="n">المبلغ</th><th>أرسله</th><th>في</th><th>الحالة</th><th /></tr></thead><tbody>
          {data.rows.map((r: any) => <tr key={r.id} data-approval={r.id} data-status={r.status}>
            <td>{open(r) ? <Link to={open(r)!}>{r.label}</Link> : r.label}{r.result?.number && <div className="small muted">رُحّل برقم {r.result.number}</div>}{r.note && <div className="small muted">ملاحظة: {r.note}</div>}</td>
            <td>{r.kindName}</td><td className="num">{money(r.amount)}</td><td>{r.requestedBy}{r.mine && <span className="badge" style={{ marginInlineStart: 6 }}>أنت</span>}</td><td className="small">{fmtDT(r.createdAt)}</td>
            <td><span className={"badge " + ST[r.status][1]}>{ST[r.status][0]}</span>{r.decidedBy && r.status !== "PENDING" && <div className="small muted">{r.decidedBy}</div>}</td>
            <td style={{ whiteSpace: "nowrap" }}>
              {r.canDecide && <><button className="btn sm primary" data-approve disabled={busy} onClick={() => run(async () => { await api(`/approvals/${r.id}/approve`, { body: {} }); reload(); }, "اعتُمد ورُحّل")}>اعتماد وترحيل</button> <button className="btn sm ghost" data-reject disabled={busy} onClick={() => { setNote(""); setRej(r); }}>رفض</button></>}
              {r.status === "PENDING" && r.mine && <button className="btn sm ghost" data-withdraw disabled={busy} onClick={() => confirmDlg("سحب الطلب؟") && run(async () => { await api(`/approvals/${r.id}/cancel`, { body: {} }); reload(); }, "سُحب الطلب")}>سحب</button>}
              {r.status === "PENDING" && !r.canDecide && !r.mine && <span className="small muted">فوق حدّك</span>}
            </td>
          </tr>)}
        </tbody></table></div>}
      </div></div>
      {rej && <Modal narrow title="رفض الطلب" onClose={() => setRej(null)} footer={<><button className="btn" onClick={() => setRej(null)}>إلغاء</button><button className="btn primary" data-reject-save disabled={busy || !note.trim()} onClick={() => run(async () => { await api(`/approvals/${rej.id}/reject`, { body: { note } }); setRej(null); reload(); }, "رُفض الطلب")}>رفض</button></>}>
        <p className="small">{rej.label} — {money(rej.amount)} {CUR()}</p>
        <Field label="سبب الرفض"><Input autoFocus data-reject-note value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      </Modal>}
    </div>
  );
}

// ───────────────────────── sales representatives ─────────────────────────
const BASIS: [string, string, string][] = [["SALES", "صافي المبيعات", "على ما فُوتر باسمه قبل الضريبة، بعد المرتجعات"], ["COLLECTED", "المحصَّل من فواتيره", "على ما قُبض فعلاً من فواتيره قبل الضريبة"], ["PROFIT", "مجمل الربح", "على المبيعات ناقص تكلفة البضاعة"]];
function RepEditor({ rep, onClose }: { rep: any; onClose: (saved?: boolean) => void }) {
  const { run, busy } = useAction();
  const users = useFetch<any[]>("/users");
  const plans = useFetch<any>("/commission-plans");
  const { can } = useCompanyContext();
  const emps = useFetch<any[]>(can("hr.read") ? "/employees" : null);
  const [f, setF] = useState<any>({ name: "", code: "", phone: "", userId: "", commissionPct: 0, basis: "SALES", targetMonthly: 0, isActive: true, planId: "", employeeId: "", team: "", ...rep });
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  return (
    <Modal title={rep.id ? `المندوب: ${rep.name}` : "مندوب جديد"} onClose={() => onClose()} footer={<><button className="btn" onClick={() => onClose()}>إلغاء</button><button className="btn primary" data-rep-save disabled={busy || !String(f.name).trim()} onClick={() => run(async () => { const body = { ...f, userId: f.userId || null, planId: f.planId || null, employeeId: f.employeeId || null }; if (rep.id) await api(`/sales-reps/${rep.id}`, { method: "PUT", body }); else await api("/sales-reps", { body }); onClose(true); }, "حُفظ المندوب")}>حفظ</button></>}>
      <div className="grid" data-rep-editor>
        <Field label="اسم المندوب"><Input autoFocus data-rep-name value={f.name} onChange={set("name")} /></Field>
        <Field label="الرمز"><Input value={f.code || ""} onChange={set("code")} dir="ltr" /></Field>
        <Field label="الجوال"><Input value={f.phone || ""} onChange={set("phone")} dir="ltr" /></Field>
        <Field label="المستخدم المرتبط" hint="إن كان للمندوب حساب دخول: يبيع باسمه تلقائياً ويرى حسابه وعمولته من «حسابي كمندوب»"><Select data-rep-user value={f.userId || ""} onChange={set("userId")}><option value="">— بلا حساب دخول —</option>{(users.data || []).map((u: any) => <option key={u.userId} value={u.userId}>{u.fullName} — {u.email}</option>)}</Select></Field>
        <Field label="خطة العمولة" hint="الخطة تحتسب بالشرائح والوحدات والهدف. بلا خطة تُحسب بالنسبة البسيطة أدناه"><Select data-rep-plan value={f.planId || ""} onChange={set("planId")}><option value="">— بلا خطة: نسبة بسيطة —</option>{(plans.data?.plans || []).filter((x: any) => x.isActive || x.id === f.planId).map((x: any) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select></Field>
        {!f.planId && <Field label="نسبة العمولة %"><NumInput data-rep-pct value={f.commissionPct} onChange={set("commissionPct")} /></Field>}
        {!f.planId && <Field label="تُحسب العمولة على" hint={BASIS.find((b) => b[0] === f.basis)?.[2]}><Select data-rep-basis value={f.basis} onChange={set("basis")}>{BASIS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>}
        <Field label="الفريق"><Input data-rep-team value={f.team || ""} onChange={set("team")} /></Field>
        {emps.data && <Field label="ملف الموظف" hint="بربطه تُصرف عمولته مع راتبه إن شئت"><Select data-rep-employee value={f.employeeId || ""} onChange={set("employeeId")}><option value="">— غير مربوط —</option>{emps.data.map((e: any) => <option key={e.id} value={e.id}>{e.name}{e.code ? ` — ${e.code}` : ""}</option>)}</Select></Field>}
        <Field label={`هدف المبيعات الشهري (${CUR()})`} hint="0 = بلا هدف"><NumInput value={f.targetMonthly} onChange={set("targetMonthly")} /></Field>
        {rep.id && <Field label="الحالة"><Select value={f.isActive ? "1" : "0"} onChange={(e) => setF({ ...f, isActive: e.target.value === "1" })}><option value="1">نشط</option><option value="0">موقوف</option></Select></Field>}
      </div>
    </Modal>
  );
}
export function SalesRepsPage() {
  const { can } = useCompanyContext();
  const { data, reload } = useFetch<any[]>("/sales-reps");
  const { run, busy } = useAction();
  const [edit, setEdit] = useState<any>(null);
  const [fromEmp, setFromEmp] = useState(false);
  const W = can("accounting.write"), full = can("reports.read");
  return (
    <div data-reps-page>
      <div className="card"><div className="card-h"><h3>المندوبون</h3><div className="row" style={{ gap: 8 }}>{full && <Link to="/commission-plans" className="btn sm" data-plans-link>خطط العمولات</Link>}{full && <Link to="/commissions" className="btn sm">العمولات والتسويات</Link>}{W && can("hr.read") && <button className="btn sm" data-rep-from-emp onClick={() => setFromEmp(true)}>من الموظفين</button>}{W && <button className="btn primary sm" data-rep-new onClick={() => setEdit({})}>＋ مندوب</button>}</div></div><div className="card-b">
        <div className="alert info small">المندوب يُختار على العميل فيُنسب إليه كل ما يُفوتر له، أو يُختار على الفاتورة نفسها، ويُطبع اسمه عليها. نسبة عمولته وأساسها (المبيعات، المحصَّل، أو الربح) تُحدَّد هنا، وتُحسب وتُسوّى من «العمولات والتسويات».</div>
        {!data ? <Loading /> : !data.length ? <Empty text="لا مندوبين بعد" /> : <div className="table-wrap"><table className="tbl" data-reps><thead><tr><th>المندوب</th>{full && <><th>الفريق</th><th>المستخدم</th><th>طريقة العمولة</th><th className="n">العملاء</th><th className="n">مبيعات الشهر</th><th className="n">من الهدف</th></>}<th>الحالة</th><th /></tr></thead><tbody>
          {data.map((r: any) => <tr key={r.id} data-rep={r.id}>
            <td><b>{full ? <Link to={`/sales-reps/${r.id}`}>{r.name}</Link> : r.name}</b>{r.code && <span className="small muted"> {r.code}</span>}</td>
            {full && <><td className="small">{r.team || "—"}</td><td className="small">{r.userName || "—"}{r.employeeName && <div className="muted">موظف: {r.employeeName}</div>}</td><td className="small" data-rep-method>{r.planName ? <span className="badge blue">{r.planName}</span> : `${r.commissionPct}% من ${r.basisName}`}</td><td className="num">{r.customers}</td><td className="num">{money(r.monthSales)}</td><td className="num">{r.targetPct === null ? "—" : `${r.targetPct}%`}</td></>}
            <td>{r.isActive ? <span className="badge green">نشط</span> : <span className="badge">موقوف</span>}</td>
            <td style={{ whiteSpace: "nowrap" }}>{full && <Link to={`/sales-reps/${r.id}`} className="btn sm">كشف الحساب</Link>} {W && <><button className="btn sm ghost" data-rep-edit onClick={() => setEdit(r)}>تعديل</button> <button className="btn sm ghost" disabled={busy} onClick={() => confirmDlg(`حذف المندوب «${r.name}»؟ إن كانت له مستندات يُوقَف بدل الحذف.`) && run(async () => { await api(`/sales-reps/${r.id}`, { method: "DELETE" }); reload(); })}>حذف</button></>}</td>
          </tr>)}
        </tbody></table></div>}
      </div></div>
      {edit && <RepEditor rep={edit} onClose={(s) => { setEdit(null); if (s) reload(); }} />}
      {fromEmp && <FromEmployeesModal onClose={(s) => { setFromEmp(false); if (s) reload(); }} />}
    </div>
  );
}

function Stat({ label, value, sub, k }: { label: string; value: React.ReactNode; sub?: React.ReactNode; k: string }) {
  return <div className="kpi" data-rep-kpi={k} style={{ border: "1px solid var(--line, rgba(128,128,128,.25))", borderRadius: 12 }}><span className="label">{label}</span><span className="value num">{value}</span>{sub && <span className="sub">{sub}</span>}</div>;
}
/** The statement of a representative for a period — the same view for the accounts and for the representative himself. */
function Statement({ path, own }: { path: string; own?: boolean }) {
  const { can } = useCompanyContext();
  const [range, setRange] = useState<[string, string]>([today().slice(0, 8) + "01", today()]);
  const [whatIf, setWhatIf] = useState("");
  const plans = useFetch<any>(!own && can("reports.read") ? "/commission-plans" : null);
  const { data: d, reload, error } = useFetch<any>(path + q({ from: range[0], to: range[1], planId: whatIf || undefined }));
  const { run, busy } = useAction();
  const [pay, setPay] = useState<any>(null);
  const accts = useFetch<any>(pay ? "/accounts" : null);
  const cash = { data: (accts.data?.rows || []).filter((a: any) => a.isCashBank && !a.isGroup) };
  const [accId, setAccId] = useState("");
  if (error) return <div className="card"><div className="card-b empty" data-rep-none>{own ? "مستخدمك غير مربوط بمندوب. يربطه المحاسب من «المبيعات ← المندوبون»." : String(error)}</div></div>;
  if (!d) return <Loading />;
  const T = d.totals, C = d.commission;
  return (
    <div data-rep-statement>
      <div className="card"><div className="card-h"><h3>🤝 {d.rep.name} {d.rep.code && <span className="small muted">{d.rep.code}</span>}{!d.rep.isActive && <span className="badge">موقوف</span>}</h3><PeriodFilter from={range[0]} to={range[1]} onChange={(f, t) => setRange([f, t])} /></div><div className="card-b">
        <div className="kpis">
          <Stat k="net" label="صافي مبيعاته قبل الضريبة" value={money(T.net)} sub={`${T.invoices} فاتورة · ${qty(d.units)} وحدة${T.returns ? ` · مرتجعات ${money(T.returns)}` : ""}`} />
          <Stat k="collected" label="المحصَّل من فواتيره قبل الضريبة" value={money(T.collected)} sub={`فوري ${money(T.collectedOnSpot)} · لاحق ${money(T.collectedLater)}`} />
          <Stat k="profit" label="مجمل الربح" value={money(T.profit)} sub={`هامش ${T.marginPct}%`} />
          <Stat k="due" label="لم يُحصَّل بعد من عملائه" value={money(T.due)} sub={T.late > 0 ? <span style={{ color: "var(--danger)" }}>منه متأخر {money(T.late)}</span> : "لا متأخرات"} />
          <Stat k="commission" label={C.basis === "PLAN" ? `العمولة — ${C.planName}` : `العمولة: ${C.pct}% من ${C.basisName}`} value={money(C.amount)} sub={C.settled ? <span className="badge green">سُوّيت ({C.settledRuns[0].number})</span> : `على ${money(C.base)}`} />
          {d.target.amount > 0 && <Stat k="target" label="من هدف الفترة" value={`${d.target.achievedPct}%`} sub={`الهدف ${money(d.target.amount)}`} />}
        </div>
        {plans.data?.plans?.length > 0 && <div className="row mt" style={{ gap: 8, alignItems: "center", flexWrap: "wrap" }}><span className="small muted">جرّب خطة أخرى على الفترة نفسها:</span><Select data-whatif style={{ maxWidth: 260 }} value={whatIf} onChange={(e) => setWhatIf(e.target.value)}><option value="">خطته الحالية</option>{plans.data.plans.map((x: any) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select>{whatIf && <span className="badge amber" data-whatif-on>تجربة فقط — التسوية تتم بخطته الحالية</span>}</div>}
        {!own && !whatIf && can("accounting.write") && !C.settled && C.amount > 0 && <div className="row mt" style={{ gap: 8, flexWrap: "wrap" }}><button className="btn primary" data-rep-settle disabled={busy} onClick={() => confirmDlg(`تسوية عمولة ${d.rep.name} عن ${d.from} — ${d.to} بمبلغ ${money(C.amount)}؟ يُرحَّل قيد: من ح/ عمولات المبيعات إلى ح/ عمولات مستحقة.`) && run(async () => { await api(`/sales-reps/${d.rep.id}/settle`, { body: { from: d.from, to: d.to } }); reload(); }, "سُوّيت العمولة ورُحّل قيدها")}>تسوية عمولة الفترة ({money(C.amount)} {CUR()})</button>
          {d.rep.employeeId && <button className="btn" data-rep-settle-payroll disabled={busy} onClick={() => confirmDlg(`إضافة عمولة ${d.rep.name} (${money(C.amount)}) إلى راتبه؟ تدخل مسير الرواتب القادم كاستحقاق «عمولة مبيعات» ولا يُرحَّل لها قيد مستقل.`) && run(async () => { await api(`/sales-reps/${d.rep.id}/settle`, { body: { from: d.from, to: d.to, payVia: "PAYROLL" } }); reload(); }, "أُضيفت العمولة إلى مسير الرواتب")}>صرفها مع الراتب</button>}</div>}
      </div></div>
      <CalcCard calc={d.calc} returns={d.returnsDetail} />
      <div className="grid c2 mt">
        <div className="card"><div className="card-h"><h3>مستنداته في الفترة ({d.invoices.length})</h3></div><div className="card-b">{!d.invoices.length ? <Empty /> : <div className="table-wrap"><table className="tbl compact" data-rep-invoices><thead><tr><th>المستند</th><th>التاريخ</th><th>العميل</th><th className="n">الصافي</th><th className="n">الربح</th><th className="n">الباقي</th></tr></thead><tbody>{d.invoices.map((i: any) => <tr key={i.id}><td><Link to={`/doc/${i.id}`}>{i.number}</Link>{i.kind === "CREDIT_NOTE" && <span className="badge red" style={{ marginInlineStart: 4 }}>مرتجع</span>}</td><td className="small">{fmtDate(i.date)}</td><td>{i.partner}</td><td className="num">{money(i.net)}</td><td className="num">{money(i.profit)}</td><td className="num">{i.remaining > 0.005 ? money(i.remaining) : "—"}</td></tr>)}</tbody></table></div>}</div></div>
        <div>
          <div className="card"><div className="card-h"><h3>عملاؤه الذين عليهم مبالغ ({d.customers.length})</h3></div><div className="card-b">{!d.customers.length ? <Empty text="لا مبالغ مفتوحة" /> : <div className="table-wrap"><table className="tbl compact" data-rep-customers><thead><tr><th>العميل</th><th className="n">عليه</th><th className="n">منه متأخر</th></tr></thead><tbody>{d.customers.map((c: any) => <tr key={c.id}><td>{own ? c.name : <Link to={`/customers/${c.id}`}>{c.name}</Link>}</td><td className="num">{money(c.due)}</td><td className="num" style={{ color: c.late > 0 ? "var(--danger)" : undefined }}>{c.late > 0 ? money(c.late) : "—"}</td></tr>)}</tbody></table></div>}</div></div>
          <div className="card mt"><div className="card-h"><h3>تسويات عمولته</h3></div><div className="card-b">{!d.runs.length ? <Empty text="لا تسويات بعد" /> : <div className="table-wrap"><table className="tbl compact" data-rep-runs><thead><tr><th>الرقم</th><th>الفترة</th><th className="n">المبلغ</th><th>الحالة</th><th /></tr></thead><tbody>{d.runs.map((r: any) => <tr key={r.id} data-run={r.id}><td>{r.number}</td><td className="small">{r.from} — {r.to}</td><td className="num">{money(r.amount)}</td><td>{r.status === "PAID" ? <span className="badge green">صُرفت {r.paidAt}</span> : r.status === "PAYROLL" ? <span className="badge blue" data-run-payroll>مع الراتب</span> : <span className="badge amber">مستحقة</span>}</td>
            <td style={{ whiteSpace: "nowrap" }}>{!own && r.status === "POSTED" && can("payments.write") && <button className="btn sm" data-run-pay onClick={() => { setAccId(""); setPay(r); }}>صرف</button>} {!own && can("accounting.write") && <button className="btn sm ghost" data-run-cancel disabled={busy} onClick={() => confirmDlg(r.status === "PAYROLL" ? `إلغاء التسوية ${r.number}؟ تُسحب من مسير الرواتب إن لم يُعتمد بعد.` : `إلغاء التسوية ${r.number}؟ يُعكس قيدها${r.status === "PAID" ? " وقيد صرفها" : ""}.`) && run(async () => { await api(`/commissions/${r.id}/cancel`, { body: {} }); reload(); }, "أُلغيت التسوية")}>إلغاء</button>}</td></tr>)}</tbody></table></div>}</div></div>
        </div>
      </div>
      {d.receipts.length > 0 && <div className="card mt"><div className="card-h"><h3>ما قُبض من فواتيره في الفترة ({d.receipts.length})</h3></div><div className="card-b"><div className="table-wrap"><table className="tbl compact"><thead><tr><th>السند</th><th>التاريخ</th><th>الفاتورة</th><th>العميل</th><th className="n">المبلغ</th><th className="n">قبل الضريبة</th></tr></thead><tbody>{d.receipts.map((r: any, i: number) => <tr key={i}><td>{r.number}</td><td className="small">{fmtDate(r.date)}</td><td><Link to={`/doc/${r.invoiceId}`}>{r.invoiceNumber}</Link></td><td>{r.partner}</td><td className="num">{money(r.amount)}</td><td className="num">{money(r.beforeVat)}</td></tr>)}</tbody></table></div></div></div>}
      {pay && <Modal narrow title={`صرف العمولة ${pay.number}`} onClose={() => setPay(null)} footer={<><button className="btn" onClick={() => setPay(null)}>إلغاء</button><button className="btn primary" data-run-pay-save disabled={busy || !accId} onClick={() => run(async () => { await api(`/commissions/${pay.id}/pay`, { body: { accountId: accId } }); setPay(null); reload(); }, "صُرفت العمولة")}>صرف {money(pay.amount)}</button></>}>
        <Field label="من صندوق أو بنك"><Select data-run-pay-acc value={accId} onChange={(e) => setAccId(e.target.value)}><option value="">— اختر —</option>{(cash.data || []).map((a: any) => <option key={a.id} value={a.id}>{a.code} — {a.nameAr}</option>)}</Select></Field>
        <div className="hint">القيد: من ح/ عمولات مستحقة للمندوبين إلى ح/ الصندوق أو البنك.</div>
      </Modal>}
      {!own && <RecordPanel entity="sales_rep" id={d.rep.id} label={`المندوب ${d.rep.name}`} canWrite={can("accounting.write")} start="notes" />}
    </div>
  );
}
export function RepStatementPage() { const { id } = useParams(); return <Statement path={`/sales-reps/${id}/statement`} />; }
export function MyCommissionPage() { return <Statement path="/sales-reps/me" own />; }

export function CommissionsPage() {
  const { can } = useCompanyContext();
  const [range, setRange] = useState<[string, string]>([today().slice(0, 8) + "01", today()]);
  const { data: d, reload } = useFetch<any>("/commissions" + q({ from: range[0], to: range[1] }));
  const { run, busy } = useAction();
  const toast = useToast();
  const [tab, setTab] = useState("board");
  const W = can("accounting.write");
  const open = (d?.rows || []).filter((r: any) => !r.settled && r.commission > 0);
  const settleAll = (payVia?: string) => confirmDlg(`تسوية عمولات ${open.length} مندوب عن الفترة بإجمالي ${money(open.reduce((a: number, r: any) => a + r.commission, 0))}؟${payVia ? " المربوطون بموظف تدخل عمولتهم مسير الرواتب، والباقون تُرحَّل لهم قيود استحقاق." : ""}`) && run(async () => { const r = await api("/commissions/settle-all", { body: { from: d.from, to: d.to, payVia } }); toast(`سُوّيت ${r.settled.length} عمولة بإجمالي ${money(r.total)}${r.skipped.length ? ` — تُخطّي ${r.skipped.length}` : ""}`); reload(); });
  return (
    <div data-commissions-page>
      <div className="card"><div className="card-h"><h3>عمولات المندوبين</h3><div className="row" style={{ gap: 8 }}><PeriodFilter from={range[0]} to={range[1]} onChange={(f, t) => setRange([f, t])} /><Link to="/commission-plans" className="btn sm">خطط العمولات</Link><Link to="/sales-reps" className="btn sm">المندوبون</Link><Link to="/reports-center?m=commission" className="btn sm">التقارير</Link></div></div><div className="card-b">
        <Tabs tabs={[{ key: "board", label: "عمولات الفترة" }, { key: "compare", label: "مقارنة الخطط" }]} value={tab} onChange={setTab} />
        {tab === "compare" ? (d ? <CompareCard from={d.from} to={d.to} /> : <Loading />) : !d ? <Loading /> : <>
          {W && open.length > 1 && <div className="row mb" style={{ gap: 8, flexWrap: "wrap" }}><button className="btn primary sm" data-settle-all disabled={busy} onClick={() => settleAll()}>تسوية الكل ({open.length})</button>{open.some((r: any) => r.employeeId) && <button className="btn sm" data-settle-all-payroll disabled={busy} onClick={() => settleAll("PAYROLL")}>تسوية الكل وصرفها مع الرواتب</button>}</div>}
          {!d.payable.match && <div className="alert err small">العمولات المستحقة في السجل ({money(d.payable.owed)}) لا تطابق رصيد حسابها في الأستاذ ({money(d.payable.ledger)}).</div>}
          {!d.rows.length ? <Empty text="لا مندوبين — عرّفهم من «المندوبون»" /> : <div className="table-wrap"><table className="tbl" data-commissions><thead><tr><th>المندوب</th><th className="n">الفواتير</th><th className="n">الوحدات</th><th className="n">صافي المبيعات</th><th className="n">منها مرتجعات</th><th className="n">المحصَّل</th><th className="n">مجمل الربح</th><th>الخطة</th><th className="n">العمولة</th><th className="n">من الهدف</th><th /></tr></thead><tbody>
            {d.rows.map((r: any) => <tr key={r.id} data-commission-row={r.id}><td><Link to={`/sales-reps/${r.id}`}><b>{r.name}</b></Link>{r.team && <div className="small muted">{r.team}</div>}</td><td className="num">{r.invoices}</td><td className="num">{qty(r.units)}</td><td className="num">{money(r.net)}</td><td className="num">{r.returns > 0 ? money(r.returns) : "—"}</td><td className="num">{money(r.collected)}</td><td className="num">{money(r.profit)}</td><td className="small">{r.basis === "PLAN" ? r.planName : `${r.pct}% من ${r.basisName}`}</td><td className="num"><b>{money(r.commission)}</b></td><td className="num">{r.targetPct === null ? "—" : `${r.targetPct}%`}</td>
              <td>{r.settled ? <span className="badge green">سُوّيت</span> : W && r.commission > 0 ? <button className="btn sm primary" data-settle disabled={busy} onClick={() => confirmDlg(`تسوية عمولة ${r.name} عن الفترة بمبلغ ${money(r.commission)}؟`) && run(async () => { await api(`/sales-reps/${r.id}/settle`, { body: { from: d.from, to: d.to } }); reload(); }, "سُوّيت العمولة")}>تسوية</button> : null}</td></tr>)}
            <tr style={{ fontWeight: 700 }}><td>الإجمالي</td><td /><td /><td className="num">{money(d.totals.net)}</td><td /><td className="num">{money(d.totals.collected)}</td><td /><td /><td className="num">{money(d.totals.commission)}</td><td /><td /></tr>
          </tbody></table></div>}
          {d.unassigned.invoices > 0 && <div className="hint mt" data-unassigned>مبيعات بلا مندوب في الفترة: {d.unassigned.invoices} فاتورة بصافي {money(d.unassigned.net)} — لا عمولة عليها.</div>}
        </>}
      </div></div>
      {d && d.runs.length > 0 && <div className="card mt"><div className="card-h"><h3>التسويات <span className="muted small">مستحق الصرف: {money(d.payable.owed)} {CUR()}</span></h3></div><div className="card-b"><div className="table-wrap"><table className="tbl compact" data-commission-runs><thead><tr><th>الرقم</th><th>المندوب</th><th>الفترة</th><th>الأساس</th><th className="n">المبلغ</th><th>الحالة</th></tr></thead><tbody>
        {d.runs.map((r: any) => <tr key={r.id}><td>{r.number}</td><td><Link to={`/sales-reps/${r.repId}`}>{r.repName}</Link></td><td className="small">{r.from} — {r.to}</td><td className="small">{r.planName || `${r.pct}% من ${r.basisName}`}</td><td className="num">{money(r.amount)}</td><td>{r.status === "PAID" ? <span className="badge green">صُرفت</span> : r.status === "CANCELLED" ? <span className="badge">ملغاة</span> : r.status === "PAYROLL" ? <span className="badge blue">مع الراتب</span> : <span className="badge amber">مستحقة</span>}</td></tr>)}
      </tbody></table></div><div className="hint">الصرف والإلغاء من كشف حساب المندوب.</div></div></div>}
    </div>
  );
}
