/**
 * 3.67.0 — the KPI scorecard and customer analytics, the KPI pages of manufacturing, subscriptions and rentals (with
 * work-centre stoppages, coupons, renewals to remind, hand-over inspections), and the members' permissions matrix
 * with temporary access and sign-in hours.
 */
import React, { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { api, q, useFetch, useAction, useCompanyContext, Modal, Field, Input, Select, NumInput, Money, money, Loading, Empty, DateRange, ExportBtn, PrintBtn, Tabs, today, confirmDlg } from "../lib";
import { CFG } from "../shared/country";

const monthStart = () => today().slice(0, 8) + "01";
const waLink = (phone: string, text: string) => { let p = String(phone || "").replace(/\D/g, ""); if (p.startsWith("05")) p = "966" + p.slice(1); else if (p.startsWith("01") && p.length === 11) p = "20" + p.slice(1); return `https://wa.me/${p}?text=${encodeURIComponent(text)}`; };
const pc = (v: any) => (v === null || v === undefined ? "—" : `${Number(v).toLocaleString("en", { maximumFractionDigits: 1 })}%`);
const nn = (v: any, d = 1) => (v === null || v === undefined ? "—" : Number(v).toLocaleString("en", { maximumFractionDigits: d }));
const UNIT_AR: Record<string, string> = { "%": "%", days: "يوم", x: "مرة", months: "شهر", count: "", money: "" };
const show = (v: any, unit: string) => (v === null || v === undefined ? "—" : unit === "money" ? money(v) : unit === "%" ? pc(v) : unit === "count" ? nn(v, 0) : `${nn(v, unit === "x" ? 2 : 1)} ${UNIT_AR[unit] || ""}`.trim());

/** Twelve points as a small line: the shape of the year, not its figures. */
function Spark({ values, tone }: { values: (number | null)[] | null; tone?: string }) {
  if (!values) return null;
  const pts = values.map((v, i) => ({ v, i })).filter((p) => p.v !== null) as { v: number; i: number }[];
  if (pts.length < 2) return null;
  const lo = Math.min(...pts.map((p) => p.v)), hi = Math.max(...pts.map((p) => p.v)), W = 120, H = 30, span = hi - lo || 1;
  const xy = (p: { v: number; i: number }) => `${((p.i / (values.length - 1)) * W).toFixed(1)},${(H - 3 - ((p.v - lo) / span) * (H - 6)).toFixed(1)}`;
  return <svg className={"kpi-spark " + (tone || "")} viewBox={`0 0 ${W} ${H}`} width={W} height={H} aria-hidden="true" preserveAspectRatio="none"><polyline fill="none" strokeWidth="1.8" points={pts.map(xy).join(" ")} /><circle r="2.4" cx={xy(pts[pts.length - 1]).split(",")[0]} cy={xy(pts[pts.length - 1]).split(",")[1]} /></svg>;
}
const Bar = ({ pct, tone }: { pct: number | null; tone?: string }) => <div className="kpi-bar" aria-hidden="true"><i className={tone || ""} style={{ width: `${Math.max(0, Math.min(100, pct || 0))}%` }} /></div>;
const ST_AR: Record<string, string> = { good: "جيد", watch: "للمتابعة", bad: "يحتاج علاجاً", none: "بلا هدف" };

// ═══════════════════════════ KPI scorecard ═══════════════════════════
export function KpiPage() {
  const { can, me } = useCompanyContext();
  const [sp, setSp] = useSearchParams();
  const tab = sp.get("tab") === "customers" ? "customers" : "kpi";
  return (
    <div className="grid" data-kpi-page>
      <Tabs tabs={[{ key: "kpi", label: "بطاقة المؤشرات" }, { key: "customers", label: "تحليل العملاء" }]} value={tab} onChange={(k) => setSp(k === "kpi" ? {} : { tab: k }, { replace: true })} />
      {me?.lockedBranch ? <div className="card"><div className="card-b muted">مؤشرات المنشأة غير متاحة لمستخدم مقيَّد بفرع.</div></div> : tab === "kpi" ? <Scorecard canSet={can("settings.write")} /> : <CustomerAnalytics />}
    </div>
  );
}

function Scorecard({ canSet }: { canSet: boolean }) {
  const [r, setR] = useState({ from: monthStart(), to: today() });
  const { data, reload } = useFetch<any>(`/kpi${q(r)}`, [r.from, r.to]);
  const [edit, setEdit] = useState(false);
  const [only, setOnly] = useState("");
  if (!data) return <><div className="toolbar"><DateRange from={r.from} to={r.to} onChange={(from, to) => setR({ from, to })} /></div><Loading /></>;
  const S = data.summary;
  const rows = () => data.kpis.map((k: any) => ({ "المجموعة": k.group, "المؤشر": k.name, "القيمة": k.value, "الفترة السابقة": k.prev, "التغير %": k.changePct, "الهدف": k.target, "التحقيق %": k.attainPct, "الحالة": ST_AR[k.status] }));
  const list = data.kpis.filter((k: any) => !only || k.status === only);
  return (
    <>
      <div className="toolbar">
        <DateRange from={r.from} to={r.to} onChange={(from, to) => setR({ from, to })} />
        <span className="small muted">تُقارن بالفترة {data.prevFrom} إلى {data.prevTo}</span>
        <div className="grow" />
        {canSet && <button className="btn sm" data-kpi-targets onClick={() => setEdit(true)}>🎯 الأهداف</button>}
        <ExportBtn rows={rows} name="مؤشرات-الأداء" sub={`${data.from} إلى ${data.to}`} /><PrintBtn pdfName="مؤشرات-الأداء" />
      </div>
      <div className="fc-kpis" data-kpi-summary>
        <button className={"fc-kpi good as-btn" + (only === "good" ? " on" : "")} onClick={() => setOnly(only === "good" ? "" : "good")}><span>مؤشرات جيدة</span><b className="num">{S.good}</b></button>
        <button className={"fc-kpi as-btn" + (only === "watch" ? " on" : "")} onClick={() => setOnly(only === "watch" ? "" : "watch")}><span>للمتابعة</span><b className="num">{S.watch}</b></button>
        <button className={"fc-kpi as-btn" + (S.bad ? " high" : "") + (only === "bad" ? " on" : "")} onClick={() => setOnly(only === "bad" ? "" : "bad")}><span>تحتاج علاجاً</span><b className="num">{S.bad}</b></button>
        <div className="fc-kpi"><span>مؤشرات لها هدف</span><b className="num">{S.withTarget} / {S.total}</b><small>{canSet ? "اضبطها من «الأهداف»" : "يضبطها مدير النظام"}</small></div>
        {data.health !== null && <div className="fc-kpi"><span>مؤشر الصحة المالية</span><b className="num">{data.health} / 100</b><small><Link to="/analysis">التحليل المالي</Link></small></div>}
      </div>
      {data.groups.map((g: string) => { const mine = list.filter((k: any) => k.group === g); if (!mine.length) return null; return (
        <div className="card" key={g} data-kpi-group={g}><div className="card-h"><h3>{g}</h3></div>
          <div className="kpi-grid">{mine.map((k: any) => (
            <div className={"kpi-card st-" + k.status} key={k.key} data-kpi={k.key} data-kpi-status={k.status} title={k.hint}>
              <div className="kpi-top"><span className="kpi-name">{k.name}</span><span className={"kpi-dot " + k.status} title={k.byBenchmark ? "بحسب المعيار العام" : ST_AR[k.status]} /></div>
              <div className="kpi-val num" data-kpi-value>{show(k.value, k.unit)}</div>
              <div className="kpi-sub small">
                {k.change !== null && k.change !== 0 ? <span className={k.improved ? "pos-val" : "neg-val"} data-kpi-change>{k.change > 0 ? "▲" : "▼"} {k.unit === "money" ? money(Math.abs(k.change)) : nn(Math.abs(k.change), k.unit === "count" ? 0 : 2)}{k.changePct !== null ? ` (${nn(Math.abs(k.changePct))}%)` : ""}</span> : <span className="muted">لا تغير</span>}
                <span className="muted"> عن {show(k.prev, k.unit)}</span>
              </div>
              {k.target !== null ? <div className="kpi-target small" data-kpi-target><span>الهدف {show(k.target, k.unit)}{k.scaled ? " (للفترة)" : ""}</span><b>{k.attainPct === null ? "" : `${nn(k.attainPct, 0)}%`}</b><Bar pct={k.attainPct} tone={k.status} /></div>
                : <div className="kpi-target small muted">{k.byBenchmark ? "الحالة بحسب المعيار العام" : "بلا هدف"}</div>}
              <Spark values={k.series} tone={k.status} />
            </div>))}</div></div>); })}
      <p className="small muted">المؤشرات المالية من القيود المرحّلة (كما في «التحليل المالي»)، والتشغيلية من المستندات المرحّلة. الرسم الصغير آخر 12 شهراً. الأهداف الشهرية (المبيعات، الربح، الأعداد) تُمدّ على طول الفترة المعروضة.</p>
      {edit && <TargetsModal kpis={data.kpis} onClose={(saved) => { setEdit(false); if (saved) reload(); }} />}
    </>
  );
}

function TargetsModal({ kpis, onClose }: { kpis: any[]; onClose: (saved?: boolean) => void }) {
  const [f, setF] = useState<Record<string, string>>(() => Object.fromEntries(kpis.map((k) => [k.key, k.targetMonthly === null || k.targetMonthly === undefined ? "" : String(k.targetMonthly)])));
  const { run, busy } = useAction();
  const save = () => run(async () => { await api("/kpi/targets", { method: "PUT", body: { targets: Object.fromEntries(Object.entries(f).filter(([, v]) => String(v).trim() !== "").map(([k, v]) => [k, Number(v)])) } }); onClose(true); }, "حُفظت الأهداف");
  return (
    <Modal wide title="أهداف مؤشرات الأداء" onClose={() => onClose()} footer={<><button className="btn" onClick={() => onClose()}>إلغاء</button><button className="btn primary" disabled={busy} data-kpi-targets-save onClick={save}>حفظ</button></>}>
      <p className="small muted">اترك الخانة فارغة للمؤشر الذي لا هدف له. المبيعات وصافي الربح والأعداد تُكتب <b>للشهر</b>؛ النسب والأيام تُكتب كما هي. المؤشر الذي الأفضل فيه الأقل (مثل فترة التحصيل) هدفه حد أعلى.</p>
      <table className="tbl compact"><thead><tr><th>المؤشر</th><th>الأفضل</th><th className="n">الحالي</th><th style={{ width: 170 }}>الهدف</th></tr></thead>
        <tbody>{kpis.map((k) => <tr key={k.key}><td>{k.name}<div className="small muted">{k.group}</div></td><td className="small">{k.better === "up" ? "الأعلى" : "الأقل"}</td><td className="n">{show(k.value, k.unit)}</td>
          <td><NumInput data-kpi-target-input={k.key} value={f[k.key]} onChange={(e: any) => setF({ ...f, [k.key]: e.target.value })} placeholder={k.scaled ? "للشهر" : k.unit === "%" ? "%" : UNIT_AR[k.unit] || ""} /></td></tr>)}</tbody></table>
    </Modal>
  );
}

function CustomerAnalytics() {
  const [m, setM] = useState("12");
  const { data } = useFetch<any>(`/analytics/customers${q({ months: m })}`, [m]);
  const [open, setOpen] = useState<string>("");
  const nav = useNavigate();
  if (!data) return <Loading />;
  const seg = data.segments.find((s: any) => s.key === open);
  const rows = () => data.segments.flatMap((s: any) => s.top.map((c: any) => ({ "الشريحة": s.name, "العميل": c.name, "الجوال": c.phone, "آخر شراء": c.lastDate, "أيام منذ آخر شراء": c.recencyDays, "عدد الفواتير": c.frequency, "المشتريات": c.monetary })));
  return (
    <div className="grid" data-customer-analytics>
      <div className="toolbar"><label className="small">الفترة <Select value={m} onChange={(e) => setM(e.target.value)} style={{ width: 150 }} aria-label="فترة التحليل"><option value="6">آخر 6 أشهر</option><option value="12">آخر 12 شهراً</option><option value="24">آخر 24 شهراً</option></Select></label>
        <span className="small muted">حتى {data.asOf} · دون العميل النقدي</span><div className="grow" /><ExportBtn rows={rows} name="شرائح-العملاء" /><PrintBtn pdfName="تحليل-العملاء" /></div>
      <div className="fc-kpis">
        <div className="fc-kpi"><span>عملاء اشتروا</span><b className="num">{data.customers}</b></div>
        <div className="fc-kpi good"><span>مشترياتهم في الفترة</span><b className="num">{money(data.revenue)}</b><small>متوسط العميل {money(data.avgValue)}</small></div>
        <div className="fc-kpi"><span>اشتروا أكثر من مرة</span><b className="num">{pc(data.repeatPct)}</b></div>
        <div className={"fc-kpi" + (data.inactive.length ? " high" : "")}><span>لم يشتروا منذ 90 يوماً</span><b className="num">{data.inactive.length}</b><small>أعلاهم قيمة في الأسفل</small></div>
      </div>
      <div className="card"><div className="card-h"><h3>شرائح العملاء</h3><span className="small muted">بحسب حداثة آخر شراء وتكراره وقيمته</span></div>
        {!data.customers ? <Empty text="لا عملاء مسجلين لهم فواتير في الفترة" /> : <div className="segc-grid" data-segments>{data.segments.map((s: any) => (
          <button key={s.key} className={"segc tone-" + s.tone + (open === s.key ? " on" : "")} data-segment={s.key} onClick={() => setOpen(open === s.key ? "" : s.key)}>
            <b>{s.name}</b><span className="num seg-n">{s.customers}</span><span className="small">{money(s.revenue)} · {pc(s.sharePct)}</span><Bar pct={s.sharePct} tone={s.tone === "bad" ? "bad" : s.tone === "warn" ? "watch" : "good"} />
          </button>))}</div>}
        {seg && <div className="card-b" data-segment-detail><p className="small">{seg.advice}</p>
          {!seg.top.length ? <Empty text="لا عملاء في هذه الشريحة" /> : <div className="table-wrap"><table className="tbl compact"><thead><tr><th>العميل</th><th>آخر شراء</th><th className="n">منذ (يوم)</th><th className="n">فواتير</th><th className="n">المشتريات</th><th></th></tr></thead>
            <tbody>{seg.top.map((c: any) => <tr key={c.id}><td><Link to={`/customers/${c.id}`}>{c.name}</Link></td><td>{c.lastDate}</td><td className="n">{c.recencyDays}</td><td className="n">{c.frequency}</td><td className="n"><Money v={c.monetary} /></td>
              <td>{c.phone && <a className="btn sm ghost" href={waLink(c.phone, `مرحباً ${c.name}،`)} target="_blank" rel="noreferrer">واتساب</a>}</td></tr>)}</tbody></table></div>}</div>}
      </div>
      <div className="card"><div className="card-h"><h3>الاحتفاظ بالعملاء الجدد</h3><span className="small muted">من اشترى أول مرة في الشهر، كم منهم عاد للشراء في الأشهر التالية</span></div>
        <div className="table-wrap"><table className="tbl compact cohort" data-cohorts><thead><tr><th>شهر أول شراء</th><th className="n">عملاء جدد</th>{data.cohortMonths.map((_: string, i: number) => <th key={i} className="n">{i === 0 ? "الشهر نفسه" : `بعد ${i}`}</th>)}</tr></thead>
          <tbody>{data.cohorts.map((c: any) => <tr key={c.cohort}><td>{c.cohort}</td><td className="n">{c.size}</td>{data.cohortMonths.map((_: string, i: number) => { const x = c.cells[i]; return <td key={i} className="n" style={x && x.pct !== null && i > 0 ? { background: `rgba(15,118,110,${Math.min(0.6, x.pct / 140).toFixed(2)})` } : undefined}>{!x ? "" : i === 0 ? "100%" : x.pct === null ? "—" : `${nn(x.pct, 0)}%`}</td>; })}</tr>)}</tbody></table></div></div>
      {data.inactive.length > 0 && <div className="card"><div className="card-h"><h3>عملاء توقفوا عن الشراء</h3><span className="small muted">أكثر من 90 يوماً، مرتبون بما اشتروه سابقاً</span></div>
        <div className="table-wrap"><table className="tbl compact" data-inactive><thead><tr><th>العميل</th><th>آخر شراء</th><th className="n">منذ (يوم)</th><th className="n">إجمالي مشترياته</th><th></th></tr></thead>
          <tbody>{data.inactive.map((c: any) => <tr key={c.id}><td>{c.name}</td><td>{c.lastDate}</td><td className="n">{c.recencyDays}</td><td className="n"><Money v={c.lifetime} /></td><td>{c.phone && <a className="btn sm ghost" href={waLink(c.phone, `مرحباً ${c.name}، اشتقنا لك.`)} target="_blank" rel="noreferrer">واتساب</a>}</td></tr>)}</tbody></table></div></div>}
    </div>
  );
}

// ═══════════════════════════ manufacturing KPIs ═══════════════════════════
export function MfgKpiPage() {
  const { can } = useCompanyContext();
  const [r, setR] = useState({ from: monthStart(), to: today() });
  const { data, reload } = useFetch<any>(`/mfg/kpi${q(r)}`, [r.from, r.to]);
  const log = useFetch<any[]>(`/mfg/downtime${q(r)}`, [r.from, r.to]);
  const [stop, setStop] = useState<any>(null);
  const [svc, setSvc] = useState<any>(null);
  const { run } = useAction();
  if (!data) return <Loading />;
  const K = data.kpis, W = can("mfg.write");
  const top = Math.max(1, ...data.trend.map((x: any) => x.received));
  const again = () => { reload(); log.reload(); };
  return (
    <div className="grid" data-mfg-kpi>
      <div className="toolbar"><DateRange from={r.from} to={r.to} onChange={(from, to) => setR({ from, to })} /><div className="grow" />
        {W && <button className="btn sm primary" data-downtime-new onClick={() => setStop({})}>＋ تسجيل توقف</button>}<PrintBtn pdfName="مؤشرات-التصنيع" /></div>
      <div className="fc-kpis" data-mfg-kpis>
        <div className={"fc-kpi" + (K.oee !== null && K.oee >= 60 ? " good" : K.oee !== null && K.oee < 40 ? " high" : "")} data-mfg-oee title="الإتاحة × الأداء × الجودة، مرجّحاً بساعات التشغيل"><span>الفعالية الكلية للمعدات (OEE)</span><b className="num">{pc(K.oee)}</b><small>الإتاحة {pc(K.availability)}</small></div>
        <div className={"fc-kpi" + (K.onTimePct !== null && K.onTimePct < 80 ? " high" : "")}><span>التسليم في الموعد</span><b className="num">{pc(K.onTimePct)}</b><small>{K.onTime} من {K.withDue} أمراً له موعد</small></div>
        <div className="fc-kpi"><span>متوسط مدة الأمر</span><b className="num">{nn(K.leadDays)} <small>يوم</small></b><small>{K.ordersClosed} أمراً أُقفل</small></div>
        <div className={"fc-kpi" + (K.yieldPct !== null && K.yieldPct < 95 ? " high" : "")}><span>نسبة الإنتاج السليم</span><b className="num">{pc(K.yieldPct)}</b><small>تالف بقيمة {money(K.scrapValue)}</small></div>
        <div className={"fc-kpi" + (K.costVariancePct !== null && K.costVariancePct > 5 ? " high" : "")}><span>انحراف التكلفة عن المعيار</span><b className="num">{pc(K.costVariancePct)}</b><small>{K.costVariance === null ? "" : money(K.costVariance)}</small></div>
        <div className="fc-kpi"><span>إنتاج تحت التشغيل</span><b className="num">{money(K.wip)}</b><small>{K.openOrders} أمراً مفتوحاً{K.lateOpen ? ` · ${K.lateOpen} متأخر` : ""}</small></div>
        <div className="fc-kpi good"><span>قيمة ما أُنتج</span><b className="num">{money(K.producedValue)}</b><small>{money(K.perDay)} يومياً</small></div>
        <div className={"fc-kpi" + (K.stopHours > 0 ? " high" : "")} data-mfg-stops><span>ساعات التوقف</span><b className="num">{nn(K.stopHours)}</b><small>مقابل {nn(K.runHours)} ساعة تشغيل</small></div>
      </div>
      {data.serviceDue.length > 0 && <div className="alert warn" data-mfg-service-due>صيانة دورية مستحقة: {data.serviceDue.map((s: any) => `${s.name} (${s.dueDate})`).join("، ")}</div>}
      <div className="card"><div className="card-h"><h3>مراكز العمل</h3><span className="small muted">الإتاحة = التشغيل ÷ (التشغيل + التوقف) · الأداء = الزمن المعياري ÷ الفعلي · الجودة = السليم ÷ (السليم + التالف)</span></div>
        {!data.centers.length ? <Empty text="لا مراكز عمل" /> : <div className="table-wrap"><table className="tbl compact" data-mfg-centers><thead><tr><th>المركز</th><th className="n">تشغيل (س)</th><th className="n">توقف (س)</th><th className="n">الاستغلال</th><th className="n">الإتاحة</th><th className="n">الأداء</th><th className="n">الجودة</th><th className="n">OEE</th><th>الصيانة الدورية</th></tr></thead>
          <tbody>{data.centers.map((c: any) => <tr key={c.id} data-centre={c.code}><td>{c.name} <span className="small muted">{c.code}</span></td><td className="n">{nn(c.runHours)}</td><td className="n">{nn(c.stopHours)}</td><td className="n">{pc(c.utilizationPct)}</td><td className="n">{pc(c.availability)}</td><td className="n">{pc(c.performance)}</td><td className="n">{pc(c.quality)}</td><td className="n"><b>{pc(c.oee)}</b></td>
            <td className="small">{c.everyDays ? <span className={c.serviceOverdue ? "neg-val" : ""}>كل {c.everyDays} يوماً · القادمة {c.serviceDue}</span> : <span className="muted">غير محددة</span>} {W && <button className="btn sm ghost" data-centre-service onClick={() => setSvc(c)}>ضبط</button>}</td></tr>)}</tbody></table></div>}</div>
      <div className="grid c2">
        <div className="card"><div className="card-h"><h3>أسباب التوقف</h3></div>{!data.stoppages.length ? <Empty text="لا توقفات مسجلة في الفترة" /> : <table className="tbl compact" data-mfg-reasons><thead><tr><th>السبب</th><th className="n">مرات</th><th className="n">ساعات</th><th style={{ width: "34%" }}>الحصة</th></tr></thead>
          <tbody>{data.stoppages.map((s: any) => <tr key={s.reason}><td>{s.reasonAr}</td><td className="n">{s.count}</td><td className="n">{nn(s.hours)}</td><td><Bar pct={s.sharePct} tone="bad" /></td></tr>)}</tbody></table>}</div>
        <div className="card"><div className="card-h"><h3>قيمة الإنتاج — آخر 6 أشهر</h3></div>
          <div className="row" style={{ alignItems: "flex-end", gap: 10, height: 150, padding: "0 12px 10px" }} data-mfg-trend>{data.trend.map((x: any) => <div key={x.month} style={{ flex: 1, textAlign: "center", minWidth: 0 }}><div className="small num">{money(x.received)}</div><div style={{ height: `${Math.round((x.received / top) * 90)}px`, background: "var(--primary, #0f766e)", borderRadius: 4, minHeight: 2 }} /><div className="small muted">{x.month.slice(2)}</div><div className="small muted">{x.orders} أمر</div></div>)}</div></div>
      </div>
      <div className="grid c2">
        <div className="card"><div className="card-h"><h3>أقدم الأوامر المفتوحة</h3></div>{!data.oldest.length ? <Empty text="لا أوامر تحت التشغيل" /> : <table className="tbl compact"><thead><tr><th>الأمر</th><th>الصنف</th><th className="n">العمر (يوم)</th><th className="n">تحت التشغيل</th></tr></thead>
          <tbody>{data.oldest.map((o: any) => <tr key={o.id}><td><Link to={`/mfg/orders/${o.id}`}>{o.number}</Link>{o.late && <span className="badge red" style={{ marginInlineStart: 6 }}>متأخر</span>}</td><td>{o.name}</td><td className="n">{o.ageDays}</td><td className="n"><Money v={o.wip} /></td></tr>)}</tbody></table>}</div>
        <div className="card"><div className="card-h"><h3>سجل التوقفات</h3></div>{!log.data?.length ? <Empty text="لا توقفات في الفترة" /> : <div className="table-wrap"><table className="tbl compact" data-downtime-log><thead><tr><th>التاريخ</th><th>المركز</th><th>السبب</th><th className="n">دقائق</th><th></th></tr></thead>
          <tbody>{log.data.map((d: any) => <tr key={d.id}><td>{d.date}</td><td>{d.workCenter}</td><td>{d.reasonAr}{d.notes && <div className="small muted">{d.notes}</div>}</td><td className="n">{nn(d.minutes, 0)}</td>
            <td>{W && <button className="btn sm ghost" aria-label="حذف التوقف" onClick={() => confirmDlg("حذف هذا التوقف؟") && run(async () => { await api(`/mfg/downtime/${d.id}`, { method: "DELETE" }); again(); }, "حُذف")}>🗑</button>}</td></tr>)}</tbody></table></div>}</div>
      </div>
      {stop && <DowntimeModal centers={data.centers} reasons={data.reasons} onClose={(s) => { setStop(null); if (s) again(); }} />}
      {svc && <ServiceModal title={`الصيانة الدورية — ${svc.name}`} path={`/mfg/work-centers/${svc.id}/service`} everyDays={svc.everyDays} lastDate={svc.lastService} withLast onClose={(s) => { setSvc(null); if (s) reload(); }} />}
    </div>
  );
}

function DowntimeModal({ centers, reasons, onClose }: { centers: any[]; reasons: Record<string, string>; onClose: (saved?: boolean) => void }) {
  const [f, setF] = useState<any>({ workCenterId: centers[0]?.id || "", date: today(), minutes: "", reason: "BREAKDOWN", notes: "" });
  const { run, busy } = useAction();
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  return (
    <Modal title="تسجيل توقف مركز عمل" onClose={() => onClose()} footer={<><button className="btn" onClick={() => onClose()}>إلغاء</button><button className="btn primary" data-downtime-save disabled={busy || !f.workCenterId || !(Number(f.minutes) > 0)} onClick={() => run(async () => { await api("/mfg/downtime", { body: { ...f, minutes: Number(f.minutes) } }); onClose(true); }, "سُجّل التوقف")}>حفظ</button></>}>
      <div className="form-grid">
        <Field label="مركز العمل"><Select data-downtime-centre value={f.workCenterId} onChange={set("workCenterId")}>{centers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
        <Field label="التاريخ"><Input type="date" value={f.date} max={today()} onChange={set("date")} /></Field>
        <Field label="المدة بالدقائق"><NumInput data-downtime-minutes value={f.minutes} onChange={set("minutes")} /></Field>
        <Field label="السبب"><Select data-downtime-reason value={f.reason} onChange={set("reason")}>{Object.entries(reasons).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
        <Field label="ملاحظات" span2><Input value={f.notes} onChange={set("notes")} /></Field>
      </div>
      <p className="small muted">التوقف بسبب «صيانة» يُسجَّل تاريخه كآخر صيانة دورية للمركز.</p>
    </Modal>
  );
}

/** The service interval of a work centre or a rental asset. */
export function ServiceModal({ title, path, everyDays, lastDate, withLast, onClose }: { title: string; path: string; everyDays: number | null; lastDate?: string | null; withLast?: boolean; onClose: (saved?: boolean) => void }) {
  const [every, setEvery] = useState(everyDays ? String(everyDays) : "");
  const [last, setLast] = useState(lastDate || "");
  const { run, busy } = useAction();
  return (
    <Modal narrow title={title} onClose={() => onClose()} footer={<><button className="btn" onClick={() => onClose()}>إلغاء</button><button className="btn primary" data-service-save disabled={busy} onClick={() => run(async () => { await api(path, { method: "PUT", body: { everyDays: every === "" ? null : Number(every), ...(withLast ? { lastDate: last || null } : {}) } }); onClose(true); }, "حُفظ")}>حفظ</button></>}>
      <Field label="الصيانة كل (يوم)" hint="اتركها فارغة لإلغاء التذكير"><NumInput data-service-every value={every} onChange={(e: any) => setEvery(e.target.value)} /></Field>
      {withLast && <Field label="تاريخ آخر صيانة"><Input type="date" value={last} max={today()} onChange={(e) => setLast(e.target.value)} /></Field>}
      <p className="small muted">يظهر تنبيه في «يحتاج متابعتك» قبل الموعد بثلاثة أيام.</p>
    </Modal>
  );
}

// ═══════════════════════════ subscriptions ═══════════════════════════
export function SubsKpiPage() {
  const { data } = useFetch<any>("/subs/kpi");
  if (!data) return <Loading />;
  const K = data.kpis;
  const top = Math.max(1, ...data.movement.map((m: any) => Math.max(m.end, m.start)));
  return (
    <div className="grid" data-subs-kpi>
      <div className="toolbar"><span className="small muted">حتى {data.asOf} · بالأسعار الحالية للمشتركين</span><div className="grow" /><Link className="btn sm" to="/subs/renewals">تذكير التجديد</Link><PrintBtn pdfName="مؤشرات-الاشتراكات" /></div>
      <div className="fc-kpis">
        <div className="fc-kpi good"><span>الإيراد الشهري المتكرر (MRR)</span><b className="num">{money(K.mrr)}</b><small>سنوياً {money(K.arr)}</small></div>
        <div className="fc-kpi"><span>متوسط المشترك شهرياً (ARPU)</span><b className="num">{money(K.arpu)}</b><small>{K.active} مشتركاً سارياً</small></div>
        <div className={"fc-kpi" + (K.avgChurnPct !== null && K.avgChurnPct > 5 ? " high" : "")} data-subs-avg-churn><span>متوسط الإلغاء الشهري</span><b className="num">{pc(K.avgChurnPct)}</b><small>{K.lifetimeMonths === null ? "" : `عمر المشترك نحو ${nn(K.lifetimeMonths)} شهراً`}</small></div>
        <div className="fc-kpi" data-subs-ltv title="متوسط المشترك شهرياً ÷ معدل الإلغاء الشهري"><span>القيمة الدائمة للمشترك (LTV)</span><b className="num">{K.ltv === null ? "—" : money(K.ltv)}</b></div>
        <div className="fc-kpi"><span>تحويل التجارب إلى مدفوع</span><b className="num">{pc(K.trialConversionPct)}</b><small>{K.trialsConverted} من {K.trialsDone}</small></div>
        <div className={"fc-kpi" + (K.pastDue ? " high" : "")}><span>متأخرون عن السداد</span><b className="num">{K.pastDue}</b><small>{money(K.pastDueAmount)}</small></div>
      </div>
      <div className="grid c2">
        <div className="card"><div className="card-h"><h3>حركة الإيراد المتكرر شهراً بشهر</h3></div><div className="table-wrap"><table className="tbl compact" data-subs-movement><thead><tr><th>الشهر</th><th className="n">أول الشهر</th><th className="n">جديد</th><th className="n">مفقود</th><th className="n">آخر الشهر</th><th className="n">الإلغاء</th><th style={{ width: "18%" }}></th></tr></thead>
          <tbody>{data.movement.map((m: any) => <tr key={m.month}><td>{m.month}</td><td className="n"><Money v={m.start} /></td><td className="n pos-val">{m.added ? `+${money(m.added)}` : ""} <span className="small muted">{m.newSubs || ""}</span></td><td className="n neg-val">{m.lost ? `−${money(m.lost)}` : ""} <span className="small muted">{m.lostSubs || ""}</span></td><td className="n"><b><Money v={m.end} /></b></td><td className="n">{pc(m.churnPct)}</td><td><Bar pct={(m.end / top) * 100} tone="good" /></td></tr>)}</tbody></table></div></div>
        <div className="card"><div className="card-h"><h3>الفواتير المتوقعة</h3><span className="small muted">مواعيد التجديد القادمة بأسعار المشتركين</span></div><table className="tbl compact" data-subs-forecast><thead><tr><th>الشهر</th><th className="n">تجديدات</th><th className="n">المبلغ قبل الضريبة</th></tr></thead>
          <tbody>{data.forecast.map((f: any) => <tr key={f.month}><td>{f.month}</td><td className="n">{f.renewals}</td><td className="n"><Money v={f.amount} /></td></tr>)}</tbody></table>
          <div className="card-h"><h3>حسب الخطة</h3></div>{!data.plans.length ? <Empty text="لا مشتركين ساريين" /> : <table className="tbl compact"><tbody>{data.plans.map((p: any) => <tr key={p.name}><td>{p.name}</td><td className="n">{p.subscribers}</td><td className="n"><Money v={p.mrr} /></td><td style={{ width: "30%" }}><Bar pct={p.sharePct} tone="good" /></td></tr>)}</tbody></table>}</div>
      </div>
      <div className="grid c2">
        <div className="card"><div className="card-h"><h3>لماذا يغادر المشتركون</h3></div>{!data.reasons.length ? <Empty text="لا اشتراكات منتهية" /> : <table className="tbl compact" data-subs-reasons><thead><tr><th>السبب</th><th className="n">اشتراكات</th><th className="n">إيراد شهري فُقد</th><th style={{ width: "28%" }}></th></tr></thead>
          <tbody>{data.reasons.map((x: any) => <tr key={x.code} data-reason={x.code}><td>{x.name}</td><td className="n">{x.count}</td><td className="n"><Money v={x.mrr} /></td><td><Bar pct={x.sharePct} tone="bad" /></td></tr>)}</tbody></table>}</div>
        <div className="card"><div className="card-h"><h3>بقاء المشتركين</h3><span className="small muted">من بدأ الدفع في الشهر، كم بقي سارياً</span></div><div className="table-wrap"><table className="tbl compact cohort" data-subs-cohorts><thead><tr><th>بدأ في</th><th className="n">العدد</th>{data.months.map((_: string, i: number) => <th key={i} className="n">{i === 0 ? "البداية" : `+${i}`}</th>)}</tr></thead>
          <tbody>{data.cohorts.map((c: any) => <tr key={c.cohort}><td>{c.cohort}</td><td className="n">{c.size}</td>{data.months.map((_: string, i: number) => { const x = c.cells[i]; return <td key={i} className="n" style={x && x.pct !== null && c.size ? { background: `rgba(15,118,110,${Math.min(0.6, x.pct / 170).toFixed(2)})` } : undefined}>{!x || !c.size ? "" : `${nn(x.pct, 0)}%`}</td>; })}</tr>)}</tbody></table></div></div>
      </div>
    </div>
  );
}

export function SubsRenewalsPage() {
  const [d, setD] = useState("14");
  const { data } = useFetch<any>(`/subs/renewals${q({ days: d })}`, [d]);
  const nav = useNavigate();
  if (!data) return <Loading />;
  const rows = () => data.rows.map((s: any) => ({ "الاشتراك": s.number, "المشترك": s.partnerName, "الجوال": s.phone, "الخطة": s.planName, "ينتهي": s.currentTo, "بعد (يوم)": s.daysLeft, "المبلغ": s.value, "يتجدد تلقائياً": s.willRenew ? "نعم" : "لا", "مستحق": s.due }));
  return (
    <div className="grid" data-subs-renewals>
      <div className="toolbar"><label className="small">تنتهي فترتهم خلال <Select value={d} onChange={(e) => setD(e.target.value)} style={{ width: 120 }} aria-label="المدة"><option value="7">7 أيام</option><option value="14">14 يوماً</option><option value="30">30 يوماً</option><option value="60">60 يوماً</option></Select></label>
        <span className="small muted">حتى {data.until}</span><div className="grow" /><ExportBtn rows={rows} name="تذكير-التجديد" /></div>
      <div className="card">{!data.rows.length ? <Empty text="لا اشتراكات تنتهي فترتها في هذه المدة" /> : <div className="table-wrap"><table className="tbl" data-renewals><thead><tr><th>الاشتراك</th><th>المشترك</th><th>الخطة</th><th>ينتهي</th><th className="n">بعد</th><th className="n">المبلغ</th><th>الحال</th><th></th></tr></thead>
        <tbody>{data.rows.map((s: any) => <tr key={s.id}><td><Link to={`/subs/${s.id}`}>{s.number}</Link></td><td>{s.partnerName}<div className="small muted">{s.phone}</div></td><td>{s.planName}</td><td>{s.currentTo}</td><td className="n">{s.daysLeft} يوم</td><td className="n"><Money v={s.value} /></td>
          <td>{s.status === "TRIAL" ? <span className="badge blue">تجربة</span> : s.willRenew ? <span className="badge green">يتجدد تلقائياً</span> : <span className="badge amber">ينتهي</span>}{s.pastDue && <span className="badge red" style={{ marginInlineStart: 4 }}>متأخر</span>}</td>
          <td>{s.phone ? <a className="btn sm" data-renew-wa href={waLink(s.phone, s.message)} target="_blank" rel="noreferrer">تذكير بالواتساب</a> : <span className="small muted">لا جوال</span>}</td></tr>)}</tbody></table></div>}</div>
    </div>
  );
}

/** Discount coupons, on the plans page. */
export function CouponsCard({ plans, canWrite }: { plans: any[]; canWrite: boolean }) {
  const { data, reload } = useFetch<any[]>("/subs/coupons");
  const [ed, setEd] = useState<any>(null);
  const { run } = useAction();
  if (!data) return null;
  return (
    <div className="card" data-coupons><div className="card-h"><h3>كوبونات الخصم</h3>{canWrite && <button className="btn sm" data-coupon-new onClick={() => setEd({ pct: "", periods: "1" })}>＋ كوبون</button>}</div>
      {!data.length ? <Empty text="لا كوبونات — الكوبون يخفض سعر أول الفترات للمشترك الجديد" /> : <div className="table-wrap"><table className="tbl compact"><thead><tr><th>الرمز</th><th>الوصف</th><th className="n">الخصم</th><th className="n">فترات</th><th className="n">استُخدم</th><th>صالح حتى</th><th>الخطة</th><th></th></tr></thead>
        <tbody>{data.map((c) => <tr key={c.id} data-coupon={c.code}><td><b className="num">{c.code}</b>{!c.usable && <span className="badge gray" style={{ marginInlineStart: 6 }}>غير صالح</span>}</td><td>{c.name}</td><td className="n">{c.pct !== null ? `${c.pct}%` : `${c.amount} للفترة`}</td><td className="n">{c.periods}</td><td className="n">{c.used}{c.maxUses ? ` / ${c.maxUses}` : ""}</td><td>{c.validUntil || "—"}</td><td>{c.planName || "كل الخطط"}</td>
          <td>{canWrite && <><button className="btn sm ghost" onClick={() => setEd({ ...c, pct: c.pct === null ? "" : String(c.pct), periods: String(c.periods), maxUses: c.maxUses ?? "", validUntil: c.validUntil || "" })}>تعديل</button><button className="btn sm ghost" aria-label="حذف الكوبون" onClick={() => confirmDlg(c.used ? "الكوبون مستخدم — سيوقَف ولا يُحذف. متابعة؟" : "حذف الكوبون؟") && run(async () => { await api(`/subs/coupons/${c.id}`, { method: "DELETE" }); reload(); }, "تم")}>🗑</button></>}</td></tr>)}</tbody></table></div>}
      {ed && <CouponModal c={ed} plans={plans} onClose={(s) => { setEd(null); if (s) reload(); }} />}
    </div>
  );
}
function CouponModal({ c, plans, onClose }: { c: any; plans: any[]; onClose: (saved?: boolean) => void }) {
  const [f, setF] = useState<any>({ code: c.code || "", name: c.name || "", kind: c.kind || "PCT", pct: c.pct ?? "", amount: c.amount ?? "", periods: c.periods, maxUses: c.maxUses ?? "", validUntil: c.validUntil || "", planId: c.planId || "", isActive: c.isActive !== false });
  const { run, busy } = useAction();
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  const save = () => run(async () => { await api(c.id ? `/subs/coupons/${c.id}` : "/subs/coupons", { method: c.id ? "PUT" : "POST", body: { ...f, pct: f.kind === "AMOUNT" ? null : Number(f.pct), amount: f.kind === "AMOUNT" ? Number(f.amount) : null, periods: Number(f.periods), maxUses: f.maxUses === "" ? null : Number(f.maxUses), validUntil: f.validUntil || null, planId: f.planId || null } }); onClose(true); }, "حُفظ الكوبون");
  return (
    <Modal title={c.id ? "تعديل كوبون" : "كوبون خصم جديد"} onClose={() => onClose()} footer={<><button className="btn" onClick={() => onClose()}>إلغاء</button><button className="btn primary" data-coupon-save disabled={busy || !f.code || !(Number(f.kind === "AMOUNT" ? f.amount : f.pct) > 0)} onClick={save}>حفظ</button></>}>
      <div className="form-grid">
        <Field label="رمز الكوبون" hint="حروف لاتينية وأرقام"><Input data-coupon-code value={f.code} onChange={(e) => setF({ ...f, code: e.target.value.toUpperCase() })} dir="ltr" /></Field>
        <Field label="الوصف"><Input value={f.name} onChange={set("name")} /></Field>
        <Field label="نوع الخصم"><Select data-coupon-kind value={f.kind} onChange={set("kind")}><option value="PCT">نسبة مئوية</option><option value="AMOUNT">مبلغ ثابت من كل فترة</option></Select></Field>
        {f.kind === "AMOUNT" ? <Field label="مبلغ الخصم من الفترة (قبل الضريبة)"><NumInput data-coupon-amount value={f.amount} onChange={set("amount")} /></Field> : <Field label="نسبة الخصم %"><NumInput data-coupon-pct value={f.pct} onChange={set("pct")} /></Field>}
        <Field label="لعدد من الفترات" hint="كم فاتورة دورية يُطبَّق عليها"><NumInput data-coupon-periods value={f.periods} onChange={set("periods")} /></Field>
        <Field label="حد مرات الاستخدام" hint="فارغ = بلا حد"><NumInput value={f.maxUses} onChange={set("maxUses")} /></Field>
        <Field label="صالح حتى"><Input type="date" value={f.validUntil} onChange={set("validUntil")} /></Field>
        <Field label="لخطة محددة"><Select value={f.planId} onChange={set("planId")}><option value="">كل الخطط</option>{plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></Field>
        {c.id && <Field label="الحالة"><Select value={f.isActive ? "1" : "0"} onChange={(e) => setF({ ...f, isActive: e.target.value === "1" })}><option value="1">نشط</option><option value="0">موقوف</option></Select></Field>}
      </div>
    </Modal>
  );
}

// ═══════════════════════════ rentals ═══════════════════════════
export function RentalsKpiPage() {
  const [r, setR] = useState({ from: monthStart(), to: today() });
  const { data, reload } = useFetch<any>(`/rentals/kpi${q(r)}`, [r.from, r.to]);
  const { can } = useCompanyContext();
  const [svc, setSvc] = useState<any>(null);
  if (!data) return <Loading />;
  const K = data.kpis;
  const top = Math.max(1, ...data.trend.map((x: any) => x.revenue));
  return (
    <div className="grid" data-rentals-kpi>
      <div className="toolbar"><DateRange from={r.from} to={r.to} onChange={(from, to) => setR({ from, to })} /><div className="grow" /><Link className="btn sm" to="/rentals/reports">تقارير التأجير</Link><PrintBtn pdfName="مؤشرات-التأجير" /></div>
      <div className="fc-kpis" data-rentals-kpis>
        <div className={"fc-kpi" + (K.utilizationPct !== null && K.utilizationPct >= 60 ? " good" : K.utilizationPct !== null && K.utilizationPct < 30 ? " high" : "")} data-rental-util title="أيام التأجير ÷ الأيام المتاحة (بعد استبعاد أيام الصيانة)"><span>إشغال الأصول</span><b className="num">{pc(K.utilizationPct)}</b><small>{K.assets} أصلاً · {K.idle} بلا تأجير</small></div>
        <div className="fc-kpi good"><span>إيراد التأجير</span><b className="num">{money(K.revenue)}</b><small>{K.started} عقداً بدأ</small></div>
        <div className="fc-kpi" title="الإيراد ÷ كل يوم كان الأصل متاحاً فيه"><span>الإيراد لكل يوم متاح</span><b className="num">{K.revPerAvailDay === null ? "—" : money(K.revPerAvailDay)}</b><small>لكل يوم مؤجَّر {K.revPerRentedDay === null ? "—" : money(K.revPerRentedDay)}</small></div>
        <div className="fc-kpi"><span>متوسط مدة العقد</span><b className="num">{nn(K.avgDays)} <small>يوم</small></b><small>{K.returned} عقداً أُرجع</small></div>
        <div className={"fc-kpi" + (K.latePct ? " high" : "")} data-rental-late><span>إرجاع متأخر</span><b className="num">{pc(K.latePct)}</b><small>{K.late} من {K.returned} · {K.overdue} عقد متأخر الآن</small></div>
        <div className="fc-kpi"><span>تكلفة الصيانة</span><b className="num">{money(K.maintenanceCost)}</b><small>{K.maintenancePct === null ? "" : `${pc(K.maintenancePct)} من الإيراد · `}{K.maintenanceDays} يوم توقف</small></div>
        <div className="fc-kpi"><span>تأمينات محتجزة</span><b className="num">{money(K.depositsHeld)}</b><small>{K.running} عقداً سارياً</small></div>
      </div>
      {data.serviceDue.length > 0 && <div className="alert warn" data-rental-service-due>صيانة دورية مستحقة: {data.serviceDue.map((s: any) => `${s.name} (${s.dueDate})`).join("، ")}</div>}
      <div className="grid c2">
        <div className="card"><div className="card-h"><h3>الإيراد والإشغال — آخر 6 أشهر</h3></div>
          <div className="row" style={{ alignItems: "flex-end", gap: 10, height: 160, padding: "0 12px 10px" }} data-rental-trend>{data.trend.map((x: any) => <div key={x.month} style={{ flex: 1, textAlign: "center", minWidth: 0 }}><div className="small num">{money(x.revenue)}</div><div style={{ height: `${Math.round((x.revenue / top) * 90)}px`, background: "var(--primary, #0f766e)", borderRadius: 4, minHeight: 2 }} /><div className="small muted">{x.month.slice(2)}</div><div className="small">{pc(x.utilizationPct)}</div></div>)}</div></div>
        <div className="card"><div className="card-h"><h3>الأعلى إيراداً</h3></div>{!data.best.length ? <Empty text="لا أصول" /> : <table className="tbl compact"><thead><tr><th>الأصل</th><th className="n">الإيراد</th><th className="n">الإشغال</th><th className="n">العائد على التكلفة</th></tr></thead>
          <tbody>{data.best.map((a: any) => <tr key={a.id}><td>{a.name} <span className="small muted">{a.code}</span></td><td className="n"><Money v={a.revenue} /></td><td className="n">{pc(a.utilizationPct)}</td><td className="n">{pc(a.returnPct)}</td></tr>)}</tbody></table>}
          {data.idle.length > 0 && <><div className="card-h"><h3>أصول لم تؤجَّر في الفترة</h3></div><table className="tbl compact" data-rental-idle><tbody>{data.idle.map((a: any) => <tr key={a.id}><td>{a.name} <span className="small muted">{a.code}</span></td><td className="n">{a.costValue ? <Money v={a.costValue} /> : ""}</td><td>{can("sales.write") && <button className="btn sm ghost" onClick={() => setSvc(a)}>صيانة دورية</button>}</td></tr>)}</tbody></table></>}</div>
      </div>
      {svc && <ServiceModal title={`الصيانة الدورية — ${svc.name}`} path={`/rentals/assets/${svc.id}/service`} everyDays={svc.everyDays || null} onClose={(s) => { setSvc(null); if (s) reload(); }} />}
    </div>
  );
}

/** 3.70.0 — damage valued after the return invoice: billed on an invoice of its own. */
function ChargeDamages({ contractId, onDone }: { contractId: string; onDone: () => void }) {
  const { run, busy } = useAction();
  return <button className="btn sm primary" data-charge-damages disabled={busy} onClick={() => confirmDlg("فوترة الأضرار المقيَّمة في محاضر الاستلام على المستأجر؟") && run(async () => { await api(`/rentals/contracts/${contractId}/charge-damages`, { method: "POST" }); onDone(); }, "صدرت فاتورة الأضرار")}>فوترة الأضرار</button>;
}
/** Hand-over records of a rental contract: what each asset was like when delivered and when it came back. */
export function InspectionsCard({ contractId, canWrite }: { contractId: string; canWrite: boolean }) {
  const { data, reload } = useFetch<any>(`/rentals/contracts/${contractId}/inspections`);
  const [ed, setEd] = useState<any>(null);
  const [print, setPrint] = useState<any>(null);
  if (!data) return null;
  return (
    <div className="card" data-inspections><div className="card-h"><h3>محاضر التسليم والاستلام</h3>{canWrite && ["RETURNED", "CLOSED"].includes(data.status) && data.assets.some((a: any) => a.in?.damageAmount > 0 && !a.in?.charged) && <ChargeDamages contractId={contractId} onDone={reload} />}</div>
      <div className="table-wrap"><table className="tbl compact"><thead><tr><th>الأصل</th><th>التسليم</th><th>الاستلام</th><th>الفرق</th><th></th></tr></thead>
        <tbody>{data.assets.map((a: any) => <tr key={a.assetId} data-inspect-asset={a.code}>
          <td>{a.name} <span className="small muted">{a.code}</span></td>
          {(["out", "in"] as const).map((k) => { const x = a[k]; return <td key={k} className="small">{x ? <>{x.date}{x.meter !== null && <> · عداد {nn(x.meter, 0)}</>}{x.fuelPct !== null && <> · وقود {x.fuelPct}%</>}{x.failed > 0 && <span className="badge amber" style={{ marginInlineStart: 4 }}>{x.failed} ملاحظة</span>} <button className="btn sm ghost" onClick={() => setPrint({ a, x, kind: k })}>🖨</button></> : <span className="muted">لم يُسجَّل</span>}
            {canWrite && data.status !== "CANCELLED" && <button className="btn sm ghost" data-inspect={k} onClick={() => setEd({ a, kind: k === "out" ? "OUT" : "IN", cur: x })}>{x ? "تعديل" : k === "out" ? "＋ محضر تسليم" : "＋ محضر استلام"}</button>}</td>; })}
          <td className="small" data-inspect-diff>{a.meterUsed !== null && <div>استخدام {nn(a.meterUsed, 0)} {a.meterUnit || ""}</div>}{a.fuelDiff !== null && a.fuelDiff !== 0 && <div className={a.fuelDiff < 0 ? "neg-val" : ""}>الوقود {a.fuelDiff > 0 ? "+" : ""}{a.fuelDiff}%</div>}{a.damages.length > 0 && <div className="neg-val" data-inspect-damages>أضرار جديدة: {a.damages.map((d: any) => d.name).join("، ")}</div>}{a.in?.damageAmount > 0 && <div data-inspect-damage-amount>قيمة الأضرار {money(a.in.damageAmount)} — {a.in.charged ? "فُوترت" : "لم تُفوتر بعد"}</div>}</td>
          <td></td></tr>)}</tbody></table></div>
      {ed && <InspectionModal contractId={contractId} a={ed.a} kind={ed.kind} cur={ed.cur} onClose={(s) => { setEd(null); if (s) reload(); }} />}
      {print && <Modal wide title={print.kind === "out" ? "محضر تسليم" : "محضر استلام"} onClose={() => setPrint(null)} footer={<><button className="btn" onClick={() => setPrint(null)}>إغلاق</button><PrintBtn /></>}>
        <div className="print-doc" data-inspect-print><h3 style={{ textAlign: "center" }}>{print.kind === "out" ? "محضر تسليم أصل مؤجَّر" : "محضر استلام أصل مؤجَّر"}</h3>
          <p>العقد <b>{data.number}</b> — المستأجر <b>{data.partner}</b> — من {data.startDate} إلى {data.endDate}</p>
          <p>الأصل: <b>{print.a.name}</b> ({print.a.code}) — التاريخ {print.x.date}{print.x.meter !== null && <> — قراءة العداد {nn(print.x.meter, 0)} {print.a.meterUnit || ""}</>}{print.x.fuelPct !== null && <> — الوقود {print.x.fuelPct}%</>}</p>
          <table className="tbl compact"><thead><tr><th>البند</th><th>الحالة</th><th>ملاحظة</th></tr></thead><tbody>{print.x.items.map((i: any, k: number) => <tr key={k}><td>{i.name}</td><td>{i.ok === false ? "يوجد ملاحظة" : "سليم"}</td><td>{i.note}</td></tr>)}</tbody></table>
          {print.x.notes && <p>ملاحظات: {print.x.notes}</p>}
          <div className="row" style={{ justifyContent: "space-between", marginTop: 40 }}><div>المسلِّم: {print.kind === "out" ? print.x.by : print.x.receiver || "................"}<br /><br />التوقيع: ................</div><div>المستلم: {print.kind === "out" ? print.x.receiver || "................" : print.x.by}<br /><br />التوقيع: ................</div></div></div>
      </Modal>}
    </div>
  );
}
function InspectionModal({ contractId, a, kind, cur, onClose }: { contractId: string; a: any; kind: "OUT" | "IN"; cur: any; onClose: (saved?: boolean) => void }) {
  const base: any[] = cur?.items?.length ? cur.items : (kind === "IN" && a.out?.items?.length ? a.out.items.map((i: any) => ({ name: i.name, ok: true, note: "" })) : a.checklist.map((name: string) => ({ name, ok: true, note: "" })));
  const [items, setItems] = useState<any[]>(base);
  const [f, setF] = useState<any>({ date: cur?.date || today(), meter: cur?.meter ?? (kind === "OUT" ? a.meter ?? "" : ""), fuelPct: cur?.fuelPct ?? "", notes: cur?.notes || "", receiver: cur?.receiver || "", damageAmount: cur?.damageAmount || "" });
  const { run, busy } = useAction();
  const upd = (i: number, patch: any) => setItems(items.map((x, k) => (k === i ? { ...x, ...patch } : x)));
  const save = () => run(async () => { await api(`/rentals/contracts/${contractId}/inspections`, { body: { kind, assetId: a.assetId, ...f, meter: f.meter === "" ? null : Number(f.meter), fuelPct: f.fuelPct === "" ? null : Number(f.fuelPct), damageAmount: kind === "IN" ? Number(f.damageAmount || 0) : 0, items } }); onClose(true); }, "حُفظ المحضر");
  return (
    <Modal wide title={`${kind === "OUT" ? "محضر تسليم" : "محضر استلام"} — ${a.name}`} onClose={() => onClose()} footer={<><button className="btn" onClick={() => onClose()}>إلغاء</button><button className="btn primary" data-inspect-save disabled={busy} onClick={save}>حفظ</button></>}>
      <div className="form-grid">
        <Field label="التاريخ"><Input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
        <Field label={`قراءة العداد${a.meterUnit ? ` (${a.meterUnit})` : ""}`} hint={kind === "IN" && a.out?.meter !== null && a.out?.meter !== undefined ? `عند التسليم ${a.out.meter}` : undefined}><NumInput data-inspect-meter value={f.meter} onChange={(e: any) => setF({ ...f, meter: e.target.value })} /></Field>
        <Field label="الوقود %"><NumInput data-inspect-fuel value={f.fuelPct} onChange={(e: any) => setF({ ...f, fuelPct: e.target.value })} /></Field>
        <Field label={kind === "OUT" ? "اسم المستلم (المستأجر)" : "اسم المسلِّم (المستأجر)"}><Input value={f.receiver} onChange={(e) => setF({ ...f, receiver: e.target.value })} /></Field>
        {kind === "IN" && <Field label="قيمة الأضرار قبل الضريبة" hint={cur?.charged ? "فُوترت — لا تتغير" : "تُضاف إلى فاتورة الإرجاع، أو تُفوتر وحدها إن كان العقد مُرجعاً"}><NumInput data-inspect-damage disabled={!!cur?.charged} value={f.damageAmount} onChange={(e: any) => setF({ ...f, damageAmount: e.target.value })} /></Field>}
      </div>
      <table className="tbl compact" data-inspect-items><thead><tr><th>البند</th><th style={{ width: 130 }}>الحالة</th><th>ملاحظة</th><th></th></tr></thead>
        <tbody>{items.map((x, i) => <tr key={i}><td><Input value={x.name} aria-label="البند" onChange={(e) => upd(i, { name: e.target.value })} /></td>
          <td><Select aria-label="الحالة" data-inspect-ok={i} value={x.ok === false ? "0" : "1"} onChange={(e) => upd(i, { ok: e.target.value === "1" })}><option value="1">سليم</option><option value="0">يوجد ملاحظة</option></Select></td>
          <td><Input value={x.note || ""} aria-label="ملاحظة" onChange={(e) => upd(i, { note: e.target.value })} /></td>
          <td><button className="btn sm ghost" aria-label="حذف البند" onClick={() => setItems(items.filter((_, k) => k !== i))}>✕</button></td></tr>)}</tbody></table>
      <button className="btn sm" onClick={() => setItems([...items, { name: "", ok: true, note: "" }])}>＋ بند</button>
      <Field label="ملاحظات عامة"><Input value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
    </Modal>
  );
}

// ═══════════════════════════ members: matrix, temporary access, hours ═══════════════════════════
const DAYS_AR = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
export const hoursText = (h: any) => { if (!h) return ""; const d = Array.isArray(h.days) && h.days.length ? h.days.map((x: number) => DAYS_AR[x]).join("، ") : "كل الأيام"; return h.from ? `${d} · ${h.from}–${h.to}` : d; };

export function UsersMatrixPage() {
  const { can } = useCompanyContext();
  const { data, reload } = useFetch<any>("/users/matrix");
  const [ed, setEd] = useState<any>(null);
  const [all, setAll] = useState(false);
  if (!data) return <Loading />;
  const S = data.summary;
  const list = data.rows.filter((r: any) => all || r.isActive);
  const cell = (s: any) => (s.write ? <span className="mx w" title="يُدخل ويعدّل">✎</span> : s.read ? <span className="mx r" title="يطّلع فقط">👁</span> : <span className="mx n" title="لا صلاحية">·</span>);
  const rows = () => list.map((r: any) => ({ "المستخدم": r.name, "البريد": r.email, "الدور": r.roleName, "نشط": r.isActive ? "نعم" : "لا", ...Object.fromEntries(data.sections.map((s: any) => [s.ar, r.sections[s.key].write ? "إدخال" : r.sections[s.key].read ? "اطلاع" : ""])), "صلاحيات خاصة": r.powers.map((k: string) => data.powers.find((p: any) => p.key === k)?.ar).join(" | "), "مقيَّد بفرع": r.branchOnly ? r.branch : "", "التحقق بخطوتين": r.twoFactor ? "مفعّل" : "غير مفعّل", "آخر دخول": r.lastLoginAt ? String(r.lastLoginAt).slice(0, 10) : "لم يدخل", "تنتهي الصلاحية": r.expiresAt || "", "أوقات الدخول": hoursText(r.accessHours) }));
  return (
    <div className="grid" data-users-matrix>
      <div className="toolbar"><Link className="btn sm" to="/settings/users">← المستخدمون</Link><Link className="btn sm" to="/roles">الأدوار</Link><label className="small"><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> إظهار الموقوفين</label><div className="grow" /><ExportBtn rows={rows} name="مصفوفة-الصلاحيات" /><PrintBtn pdfName="مصفوفة-الصلاحيات" /></div>
      <div className="fc-kpis" data-matrix-summary>
        <div className="fc-kpi"><span>مستخدمون نشطون</span><b className="num">{S.members} / {S.limit}</b><small>{S.admins} بصلاحيات كاملة</small></div>
        <div className={"fc-kpi" + (S.without2fa ? " high" : " good")} data-matrix-2fa><span>بلا تحقق بخطوتين</span><b className="num">{S.without2fa}</b></div>
        <div className={"fc-kpi" + (S.idle30 + S.never ? " high" : "")}><span>لم يدخلوا منذ 30 يوماً</span><b className="num">{S.idle30}</b><small>{S.never} لم يدخل قط</small></div>
        <div className="fc-kpi" data-matrix-temp><span>دخول مؤقت بتاريخ انتهاء</span><b className="num">{S.temporary}</b><small>{S.expired ? `${S.expired} انتهى` : ""}{S.timed ? ` ${S.timed} بأوقات محددة` : ""}</small></div>
      </div>
      <div className="card"><div className="table-wrap"><table className="tbl compact matrix" data-matrix><thead><tr><th>المستخدم</th><th>الدور</th>{data.sections.map((s: any) => <th key={s.key} className="mx-h" title={s.ar}><span>{s.ar}</span></th>)}<th>صلاحيات خاصة وقيود</th><th>الدخول</th><th></th></tr></thead>
        <tbody>{list.map((r: any) => <tr key={r.id} data-member={r.email} className={r.isActive ? "" : "muted"}>
          <td>{r.name}<div className="small muted" dir="ltr">{r.email}</div></td><td>{r.roleName}{r.custom && <span className="badge blue" style={{ marginInlineStart: 4 }}>معرَّف</span>}{r.branchOnly && <div className="small">🔒 {r.branch}</div>}</td>
          {data.sections.map((s: any) => <td key={s.key} className="mx-c" data-sec={s.key}>{cell(r.sections[s.key])}</td>)}
          <td className="small">{r.powers.length === data.powers.length ? "كل الصلاحيات الخاصة" : r.powers.map((k: string) => data.powers.find((p: any) => p.key === k)?.ar).join("، ")}{r.limits.length > 0 && <div className="neg-val">{r.limits.map((l: string) => ({ "no-delete": "لا يحذف", "no-cancel": "لا يلغي", "no-edit": "لا يعدّل" } as any)[l]).join(" · ")}</div>}{r.backdateDays !== null && <div>لا يرجع أكثر من {r.backdateDays} يوماً</div>}{r.amountLimits && <div>له حدود اعتماد بالمبالغ</div>}</td>
          <td className="small" data-member-access>{r.twoFactor ? <span className="badge green">خطوتان</span> : <span className="badge gray">بلا خطوتين</span>}<div>{r.neverSignedIn ? "لم يدخل قط" : `آخر دخول ${String(r.lastLoginAt).slice(0, 10)}`}</div>{r.expiresAt && <div className={r.expired ? "neg-val" : ""} data-member-expires>{r.expired ? "انتهت صلاحيته" : "ينتهي"} {r.expiresAt}</div>}{r.accessHours && <div data-member-hours>{hoursText(r.accessHours)}</div>}</td>
          <td>{can("users.write") && r.role !== "OWNER" && <button className="btn sm ghost" data-access-edit onClick={() => setEd(r)}>مدة وأوقات الدخول</button>}</td></tr>)}</tbody></table></div></div>
      <p className="small muted">✎ يُدخل ويعدّل · 👁 يطّلع فقط · «·» لا صلاحية. المصفوفة تعرض ما يقرره الخادم الآن لكل مستخدم بحسب دوره.</p>
      {ed && <AccessModal m={ed} onClose={(s) => { setEd(null); if (s) reload(); }} />}
    </div>
  );
}

/** When a member's access ends and the days and hours he may sign in. */
export function AccessModal({ m, onClose }: { m: any; onClose: (saved?: boolean) => void }) {
  const h = m.accessHours || {};
  const [exp, setExp] = useState(m.expiresAt ? String(m.expiresAt).slice(0, 10) : "");
  const [days, setDays] = useState<number[]>(Array.isArray(h.days) ? h.days : []);
  const [from, setFrom] = useState(h.from || ""); const [to, setTo] = useState(h.to || "");
  const { run, busy } = useAction();
  const flip = (d: number) => setDays(days.includes(d) ? days.filter((x) => x !== d) : [...days, d].sort());
  const save = () => run(async () => { await api(`/users/${m.id}/access`, { method: "PUT", body: { expiresAt: exp || null, accessHours: days.length || from ? { days, from, to } : null } }); onClose(true); }, "حُفظ");
  return (
    <Modal title={`مدة وأوقات الدخول — ${m.name || m.fullName || ""}`} onClose={() => onClose()} footer={<><button className="btn" onClick={() => onClose()}>إلغاء</button><button className="btn primary" data-access-save disabled={busy || (!!from !== !!to)} onClick={save}>حفظ</button></>}>
      <Field label="آخر يوم للدخول" hint="للمراجع الخارجي أو الموظف المؤقت؛ فارغ = بلا نهاية"><Input type="date" data-access-expires value={exp} onChange={(e) => setExp(e.target.value)} /></Field>
      <Field label="الأيام المسموحة" hint="بلا اختيار = كل الأيام"><div className="row" style={{ flexWrap: "wrap", gap: 6 }} data-access-days>{DAYS_AR.map((d, i) => <button type="button" key={i} className={"chip" + (days.includes(i) ? " on" : "")} aria-pressed={days.includes(i)} onClick={() => flip(i)}>{d}</button>)}</div></Field>
      <div className="form-grid"><Field label="من الساعة"><Input type="time" data-access-from value={from} onChange={(e) => setFrom(e.target.value)} /></Field><Field label="إلى الساعة"><Input type="time" data-access-to value={to} onChange={(e) => setTo(e.target.value)} /></Field></div>
      <p className="small muted">خارج المدة أو الأوقات يرفض الخادم كل طلبات المستخدم في هذه المنشأة ويعرض له السبب. التوقيت {CFG.country === "EG" ? "بتوقيت الخادم (+3)" : "بتوقيت السعودية"}. لا يُطبَّق على المالك.</p>
    </Modal>
  );
}
