/**
 * 3.64.0: card terminals (mada and cards). Each terminal is described once — provider, how it is reached, what the
 * request carries and where the approval is in the answer — then every till picks the one it stands beside.
 */
import React, { useState } from "react";
import { Link } from "react-router-dom";
import { api, q, useFetch, useAction, useToast, useCompanyContext, Loading, Empty, Modal, Field, Input, Select, NumInput, Tabs, money, fmtDT, today, confirmDlg, PeriodFilter } from "../lib";
import { CUR } from "../shared/country";
import { chargeOnTerminal, deviceTerminal, setDeviceTerminal, terminalBridge } from "../shared/terminal";

const ST: Record<string, [string, string]> = { PENDING: ["بانتظار الجهاز", "amber"], APPROVED: ["موافقة", "green"], DECLINED: ["مرفوضة", "red"], CANCELLED: ["ملغاة", ""], ERROR: ["لم تتم", "red"] };
/** The variables a request may carry (shown as they are typed, in any language). */
const VARS = "{{amount}} = 12.50 · {{amountMinor}} = 1250 · {{currency}} · {{reference}} · {{uuid}} · {{terminalId}} · {{secret}}";
const headersText = (h: any) => Object.entries(h || {}).map(([k, v]) => `${k}: ${v}`).join("\n");
const headersObj = (t: string) => Object.fromEntries(String(t || "").split("\n").map((l) => l.split(/:(.*)/s).slice(0, 2).map((x) => (x || "").trim())).filter(([k, v]) => k && v));

function TerminalEditor({ term, meta, onClose }: { term: any; meta: any; onClose: (saved?: boolean) => void }) {
  const { run, busy } = useAction();
  const [f, setF] = useState<any>({ name: "", provider: "OTHER", driver: "SIMULATOR", isActive: true, secret: "", ...term, config: { ...(term.config || {}) }, headers: headersText(term.config?.headers) });
  const c = f.config, http = f.driver === "HTTP_LOCAL" || f.driver === "HTTP_CLOUD";
  const setC = (k: string) => (e: any) => setF({ ...f, config: { ...c, [k]: e.target.value } });
  const preset = meta.presets.find((p: any) => p.key === f.provider);
  const usePreset = (key: string) => { const p = meta.presets.find((x: any) => x.key === key); if (!p) return; setF({ ...f, provider: key, driver: p.driver, name: f.name || p.name, config: { ...p.config }, headers: headersText(p.config.headers) }); };
  const save = () => run(async () => {
    const body = { name: f.name, provider: f.provider, driver: f.driver, isActive: f.isActive, secret: f.secret || undefined, config: http ? { ...c, headers: headersObj(f.headers) } : {} };
    if (term.id) await api(`/pos/terminals/${term.id}`, { method: "PUT", body }); else await api("/pos/terminals", { body });
    onClose(true);
  }, "حُفظ الجهاز");
  return (
    <Modal wide title={term.id ? `الجهاز: ${term.name}` : "جهاز شبكة جديد"} onClose={() => onClose()} footer={<><button className="btn" onClick={() => onClose()}>إلغاء</button><button className="btn primary" data-term-save disabled={busy || !String(f.name).trim()} onClick={save}>حفظ</button></>}>
      <div data-term-editor>
        <div className="grid">
          <Field label="المزوّد / نوع الربط" hint="يملأ الحقول بما ينشره المزوّد؛ الباقي من ورقة الربط التي يسلّمها لك"><Select data-term-preset value={f.provider} onChange={(e) => usePreset(e.target.value)}>{!meta.presets.some((p: any) => p.key === f.provider) && <option value={f.provider}>{f.provider}</option>}{meta.presets.map((p: any) => <option key={p.key} value={p.key}>{p.name}</option>)}</Select></Field>
          <Field label="اسم الجهاز" hint="كما يراه الكاشير: «مدى — الكاشير 1»"><Input data-term-name value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
          <Field label="طريقة الربط"><Select data-term-driver value={f.driver} onChange={(e) => setF({ ...f, driver: e.target.value })}>{meta.drivers.map((d: any) => <option key={d.key} value={d.key}>{d.name}</option>)}</Select></Field>
          <Field label="الحالة"><Select value={f.isActive ? "1" : "0"} onChange={(e) => setF({ ...f, isActive: e.target.value === "1" })}><option value="1">يعمل</option><option value="0">موقوف</option></Select></Field>
        </div>
        {preset?.note && <div className="alert info small" data-term-note>{preset.note}</div>}
        {f.driver === "HTTP_LOCAL" && <div className="alert warn small">هذا الربط ينفّذه <b>برنامج ميزان على ويندوز</b> على جهاز الكاشير نفسه (المتصفح لا يستطيع مخاطبة برامج الحاسب).</div>}
        {f.driver === "HTTP_CLOUD" && !meta.cloud && <div className="alert err small">الربط السحابي موقوف على هذا الخادم.</div>}
        {http && <>
          <h4>الطلب</h4>
          <div className="grid">
            <Field label="عنوان الطلب" span2><Input dir="ltr" data-term-url value={c.url || ""} onChange={setC("url")} placeholder={f.driver === "HTTP_LOCAL" ? "http://localhost:5000/..." : "https://..."} /></Field>
            <Field label="الطريقة"><Select value={c.method || "POST"} onChange={setC("method")}><option>POST</option><option>PUT</option><option>GET</option></Select></Field>
            <Field label="مهلة انتظار الجهاز (ثانية)"><NumInput value={c.timeoutSec ?? 120} onChange={setC("timeoutSec")} /></Field>
            <Field label="الترويسات (سطر لكل ترويسة)" span2><textarea className="input" dir="ltr" rows={3} data-term-headers value={f.headers} onChange={(e) => setF({ ...f, headers: e.target.value })} placeholder={"Content-Type: application/json\nAuthorization: Bearer {{secret}}"} /></Field>
            <Field label="جسم الطلب" span2 hint={VARS}><textarea className="input" dir="ltr" rows={5} data-term-body value={c.body || ""} onChange={setC("body")} /></Field>
            <Field label="المفتاح السري / الرمز" hint={term.hasSecret ? "محفوظ — اتركه فارغاً لإبقائه" : "يُحفظ ولا يُعرض بعد ذلك؛ يدخل مكان المتغيّر secret"}><Input type="password" dir="ltr" autoComplete="new-password" data-term-secret value={f.secret} onChange={(e) => setF({ ...f, secret: e.target.value })} /></Field>
            <Field label="رقم الجهاز عند المزوّد (TID)" hint="اختياري — يدخل مكان المتغيّر terminalId"><Input dir="ltr" value={c.tid || ""} onChange={setC("tid")} /></Field>
          </div>
          <h4>قراءة الرد</h4>
          <div className="hint">مسار كل معلومة في رد المزوّد (JSON) بالنقاط، مثل <span dir="ltr">result.approved</span> أو <span dir="ltr">receipts.0.rrn</span>.</div>
          <div className="grid">
            <Field label="أين الموافقة؟"><Input dir="ltr" data-term-approved value={c.approvedPath || ""} onChange={setC("approvedPath")} /></Field>
            <Field label="وقيمتها عند الموافقة" hint="فارغ = أي قيمة غير فارغة وغير false"><Input dir="ltr" data-term-approved-eq value={c.approvedEquals || ""} onChange={setC("approvedEquals")} /></Field>
            <Field label="رقم المرجع (RRN)"><Input dir="ltr" data-term-rrn value={c.rrnPath || ""} onChange={setC("rrnPath")} /></Field>
            <Field label="رمز الموافقة"><Input dir="ltr" value={c.authPath || ""} onChange={setC("authPath")} /></Field>
            <Field label="نوع البطاقة"><Input dir="ltr" value={c.schemePath || ""} onChange={setC("schemePath")} /></Field>
            <Field label="رقم البطاقة المقنَّع"><Input dir="ltr" value={c.panPath || ""} onChange={setC("panPath")} /></Field>
            <Field label="رسالة الجهاز"><Input dir="ltr" value={c.messagePath || ""} onChange={setC("messagePath")} /></Field>
            <Field label="عنوان الإلغاء (اختياري)"><Input dir="ltr" value={c.cancelUrl || ""} onChange={setC("cancelUrl")} /></Field>
          </div>
        </>}
      </div>
    </Modal>
  );
}

export function TerminalsPage() {
  const { can } = useCompanyContext();
  const toast = useToast();
  const [tab, setTab] = useState("terminals");
  const { data, reload } = useFetch<any>("/pos/terminals");
  const { run, busy } = useAction();
  const [edit, setEdit] = useState<any>(null);
  const [mine, setMine] = useState(deviceTerminal());
  const [testing, setTesting] = useState<string | null>(null);
  const [last, setLast] = useState<any>(null);
  const W = can("settings.write");
  const test = async (t: any) => { setTesting(t.id); setLast(null); try { const p = await chargeOnTerminal(t.id, 1, true); setLast({ ...p, terminalName: t.name }); toast(p.status === "APPROVED" ? "وافق الجهاز على العملية التجريبية" : `لم تتم: ${p.message || p.status}`, p.status === "APPROVED" ? "ok" : "err"); } catch (e: any) { toast(e.message, "err"); } setTesting(null); };
  return (
    <div data-terminals-page>
      <Tabs tabs={[{ key: "terminals", label: "الأجهزة" }, { key: "log", label: "عمليات الأجهزة" }]} value={tab} onChange={setTab} />
      {tab === "terminals" && <div className="card"><div className="card-h"><h3>أجهزة الشبكة (مدى والبطاقات)</h3>{W && <button className="btn primary sm" data-term-new onClick={() => setEdit({})}>＋ جهاز</button>}</div><div className="card-b">
        <div className="alert info small">عرّف كل جهاز مرة: المزوّد وطريقة الوصول إليه. عند الدفع بالشبكة من نقطة البيع يُرسل المبلغ إلى الجهاز، وتُسجَّل الفاتورة بعد موافقته برقم مرجعه — فلا يُكتب المبلغ مرتين ولا يُخطأ فيه، وتطابق التسوية البنكية بالمرجع. الجهاز غير المربوط يبقى «يدوياً» كما كان. جرّب الخطوات كاملة بـ«محاكي ميزان» قبل ربط جهاز حقيقي.</div>
        {!data ? <Loading /> : !data.terminals.length ? <Empty text="لا أجهزة معرَّفة — نقطة البيع تعمل يدوياً" /> : <div className="table-wrap"><table className="tbl" data-terminals><thead><tr><th>الجهاز</th><th>طريقة الربط</th><th>الحالة</th><th>جهاز هذه النقطة</th><th /></tr></thead><tbody>
          {data.terminals.map((t: any) => <tr key={t.id} data-terminal={t.id}>
            <td><b>{t.name}</b><div className="small muted">{data.presets.find((p: any) => p.key === t.provider)?.name || t.provider}</div></td>
            <td className="small">{t.driverName}{t.driver === "HTTP_LOCAL" && !terminalBridge() && <div style={{ color: "var(--accent)" }}>يعمل من برنامج ويندوز</div>}</td>
            <td>{t.isActive ? <span className="badge green">يعمل</span> : <span className="badge">موقوف</span>}</td>
            <td>{t.driver !== "MANUAL" && t.isActive && <label className="row" style={{ gap: 6 }}><input type="radio" name="mine" data-term-mine checked={mine === t.id} onChange={() => { setMine(t.id); setDeviceTerminal(t.id); }} /> هذه النقطة تستخدمه</label>}</td>
            <td style={{ whiteSpace: "nowrap" }}>{W && t.driver !== "MANUAL" && <button className="btn sm" data-term-test disabled={!!testing} onClick={() => test(t)}>{testing === t.id ? "بانتظار الجهاز…" : `تجربة بـ ${money(1)}`}</button>} {W && <><button className="btn sm ghost" data-term-edit onClick={() => setEdit(t)}>تعديل</button> <button className="btn sm ghost" disabled={busy} onClick={() => confirmDlg(`حذف الجهاز «${t.name}»؟`) && run(async () => { await api(`/pos/terminals/${t.id}`, { method: "DELETE" }); if (mine === t.id) { setMine(""); setDeviceTerminal(""); } reload(); })}>حذف</button></>}</td>
          </tr>)}
        </tbody></table></div>}
        {mine && <button className="btn sm ghost mt" onClick={() => { setMine(""); setDeviceTerminal(""); }}>هذه النقطة بلا جهاز مربوط (يدوي)</button>}
        {last && <div className={"alert mt " + (last.status === "APPROVED" ? "ok" : "err")} data-term-test-result={last.status}>نتيجة التجربة على «{last.terminalName}»: <b>{ST[last.status]?.[0] || last.status}</b>{last.rrn && <> · المرجع <span dir="ltr">{last.rrn}</span></>}{last.cardScheme && <> · {last.cardScheme}</>}{last.message && <> · {last.message}</>}</div>}
        <div className="hint mt">اختيار «جهاز هذه النقطة» يخص هذا الحاسب وحده، ويُغيَّر أيضاً من نافذة الدفع. العملية التجريبية على جهاز حقيقي تخصم مبلغها فعلاً — أرجِعها من الجهاز.</div>
      </div></div>}
      {tab === "log" && <TerminalLog />}
      {edit && data && <TerminalEditor term={edit} meta={data} onClose={(s) => { setEdit(null); if (s) reload(); }} />}
    </div>
  );
}

function TerminalLog() {
  const [range, setRange] = useState<[string, string]>([today(), today()]);
  const { data } = useFetch<any>("/pos/terminal-payments" + q({ from: range[0], to: range[1] }));
  return (
    <div className="card"><div className="card-h"><h3>عمليات الأجهزة</h3><PeriodFilter from={range[0]} to={range[1]} onChange={(f, t) => setRange([f, t])} /></div><div className="card-b">
      {!data ? <Loading /> : <>
        <div className="kpis" data-term-totals>
          <div className="kpi"><span className="label">موافَق عليها</span><span className="value num">{money(data.totals.approved)} <small className="muted" style={{ fontSize: 12 }}>{CUR()}</small></span><span className="sub">{data.totals.approvedCount} عملية</span></div>
          <div className="kpi"><span className="label">مرفوضة</span><span className="value num">{data.totals.declined}</span></div>
          <div className="kpi"><span className="label">لم تتم (اتصال أو مهلة)</span><span className="value num">{data.totals.errors}</span></div>
          <div className="kpi"><span className="label">موافَق عليها بلا فاتورة</span><span className="value num" style={{ color: data.totals.unlinked ? "var(--danger)" : undefined }}>{data.totals.unlinked}</span><span className="sub">دُفعت على الجهاز ولم تُسجَّل فاتورتها</span></div>
        </div>
        {!data.rows.length ? <Empty text="لا عمليات في الفترة" /> : <div className="table-wrap mt"><table className="tbl compact" data-term-log><thead><tr><th>الوقت</th><th>الجهاز</th><th className="n">المبلغ</th><th>النتيجة</th><th>المرجع</th><th>البطاقة</th><th>الفاتورة</th><th>الكاشير</th></tr></thead><tbody>
          {data.rows.map((p: any) => <tr key={p.id} data-term-pay={p.status}><td className="small">{fmtDT(p.createdAt)}</td><td>{p.terminalName}{p.isTest && <span className="badge" style={{ marginInlineStart: 4 }}>تجربة</span>}</td><td className="num">{money(p.amount)}</td><td><span className={"badge " + (ST[p.status]?.[1] || "")}>{ST[p.status]?.[0] || p.status}</span>{p.message && p.status !== "APPROVED" && <div className="small muted">{p.message}</div>}</td><td dir="ltr" className="small">{p.rrn || p.authCode || p.reference}</td><td className="small">{[p.cardScheme, p.maskedPan].filter(Boolean).join(" ") || "—"}</td><td>{p.invoiceId ? <Link to={`/doc/${p.invoiceId}`}>{p.invoiceNumber}</Link> : p.status === "APPROVED" && !p.isTest ? <span className="badge red">بلا فاتورة</span> : "—"}</td><td className="small">{p.userName}</td></tr>)}
        </tbody></table></div>}
      </>}
    </div></div>
  );
}
