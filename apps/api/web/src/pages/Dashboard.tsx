import { CUR } from "../shared/country";
import React, { useState } from "react";
import { Link } from "react-router-dom";
import { useFetch, Money, money, Loading, BarChart, Badge, KIND_AR, fmtDate, ZATCA_AR, useCompanyContext, useLocalState } from "../lib";

import { isEn, tr } from "../i18n";
import { Pulse, AskBox, Insights, PeakHours, CustomizeHome, useHomeSections, Agenda } from "./Home347";
import { useNav } from "../nav";
const HrDashboard = React.lazy(() => import("./HrCenter").then((m) => ({ default: m.HrDashboard })));
const M_AR = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];
const mLabel = (m: string) => { const n = M_AR[Number(m.slice(5, 7)) - 1]; return isEn() ? tr(n).slice(0, 3) : n.slice(0, 5); };

/** Month-to-date performance per branch — only when the company runs more than one branch. */
function BranchesMonth() {
  const { can } = useCompanyContext();
  const mStart = new Date().toISOString().slice(0, 8) + "01";
  const { data } = useFetch(can("reports.read") ? `/reports/branches?from=${mStart}` : null);
  if (!data || data.rows.length < 2) return null;
  const max = Math.max(1, ...data.rows.map((r: any) => Math.abs(r.netSales)));
  return (
    <div className="card"><div className="card-h"><h3>أداء الفروع — الشهر الحالي</h3><Link className="small" to="/reports/branches">مقارنة الفروع →</Link></div>
      <div className="table-wrap"><table className="tbl compact"><thead><tr><th>الفرع</th><th style={{ width: "34%" }}>صافي المبيعات</th><th className="n">مجمل الربح</th><th className="n">صافي الربح</th><th className="n">الفواتير</th><th className="n">متوسط الفاتورة</th></tr></thead>
        <tbody>{data.rows.map((r: any) => <tr key={r.id}><td><b>{r.name}</b></td><td><div className="row" style={{ gap: 8 }}><div style={{ flex: 1, height: 8, background: "var(--border)", borderRadius: 4 }}><div style={{ width: `${Math.round((Math.abs(r.netSales) / max) * 100)}%`, height: "100%", background: "var(--primary)", borderRadius: 4 }} /></div><Money v={r.netSales} /></div></td><td className="n"><Money v={r.gross} /></td><td className="n"><Money v={r.net} sign /></td><td className="n">{r.invoices}</td><td className="n"><Money v={r.avgTicket} /></td></tr>)}</tbody></table></div>
    </div>
  );
}

/** Go-live checklist: shown to owners/admins until every required step is done (or dismissed). */
function Readiness() {
  const { me, can } = useCompanyContext();
  const [hidden, setHidden] = useLocalState<Record<string, boolean>>("mz_readiness_hidden", {});
  const { data } = useFetch(can("settings.read") ? "/readiness" : null);
  const [open, setOpen] = useState(false);
  if (!data || hidden[me.company.id]) return null;
  const req = data.items.filter((i: any) => !i.optional), opt = data.items.filter((i: any) => i.optional);
  return (
    <details className="card fold readiness" open={open} onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}>
      <summary><span className="fold-t">جاهزية المنشأة للتشغيل الفعلي</span><span className={"badge " + (data.ready ? "green" : "amber")}>{data.done} / {data.total}</span><span className="bar grow"><i style={{ width: `${(data.done / data.total) * 100}%` }} /></span><span className="small muted">{data.ready ? "مكتملة" : `${req.filter((i: any) => !i.ok).length} خطوة مطلوبة`}</span><span className="fold-ic" aria-hidden>▾</span></summary>
      <div className="card-b">
        <div className="row between small muted"><span>الخطوات الأساسية قبل بدء العمل الحقيقي — اضغط على أي خطوة للانتقال إليها</span><button className="btn sm ghost" title="إخفاء القائمة نهائياً" onClick={() => setHidden({ ...hidden, [me.company.id]: true })}>إخفاء نهائياً</button></div>
        <div className="mt">
          {req.map((i: any) => <Link key={i.key} to={i.to} className={"step req" + (i.ok ? " ok" : "")}><span className="ic">{i.ok ? "✓" : "!"}</span><span className="grow">{i.label}{i.hint && !i.ok && <div className="small muted">{i.hint}</div>}</span><span className="small muted">{i.ok ? "تم" : "مطلوب"}</span></Link>)}
          {opt.map((i: any) => <Link key={i.key} to={i.to} className={"step" + (i.ok ? " ok" : "")}><span className="ic">{i.ok ? "✓" : "○"}</span><span className="grow">{i.label}{i.hint && !i.ok && <div className="small muted">{i.hint}</div>}</span><span className="small muted">{i.ok ? "تم" : "اختياري"}</span></Link>)}
        </div>
      </div>
    </details>
  );
}

/** Home for roles that do not read the company's figures (cashier, storekeeper, sales rep, production, HR officer):
 * their own screens and the alerts that concern them, without cash, receivables or profit. */
function RoleHome() {
  const { me, can } = useCompanyContext();
  const { tree } = useNav(can, !!me.lockedBranch);
  const alerts = useFetch<any>("/alerts");
  const groups = tree.filter((g) => g.key !== "home" && (g.items || g.to));
  const actions = groups.flatMap((g) => (g.items || []).filter((i) => i.action)).slice(0, 6);
  return <div className="grid" data-role-home>
    <div className="card"><div className="card-b"><h3 style={{ margin: 0 }}>أهلاً {me.user.fullName}</h3><div className="small muted">{me.company.nameAr} · {me.roles?.[me.role] || me.role}</div>
      {!!actions.length && <div className="row mt" style={{ gap: 8, flexWrap: "wrap" }}>{can("pos.use") && <Link className="btn primary" to="/pos">🛒 نقطة البيع</Link>}{actions.map((a) => <Link key={a.to} className="btn" to={a.to}>＋ {a.label}</Link>)}</div>}
      {!actions.length && can("pos.use") && <div className="row mt"><Link className="btn primary" to="/pos">🛒 نقطة البيع</Link></div>}</div></div>
    {!!alerts.data?.items?.length && <div className="card"><div className="card-h"><h3>يحتاج متابعتك</h3></div><div className="ok-list">{alerts.data.items.map((a: any, i: number) => <Link key={i} to={a.to || "/"} className="item" style={{ textDecoration: "none", color: "inherit" }}><span className={"badge " + (a.level === "err" ? "red" : a.level === "warn" ? "amber" : "blue")}>{a.count ?? "!"}</span> {a.text}</Link>)}</div></div>}
    {can("hr.read") && <React.Suspense fallback={<Loading />}><HrDashboard /></React.Suspense>}
    <div className="grid c3">{groups.filter((g) => g.items).map((g) => <div key={g.key} className="card"><div className="card-h"><h3>{g.ic} {g.label}</h3></div><div className="card-b"><div className="ok-list">{g.items!.filter((i) => !i.action).slice(0, 7).map((i) => <Link key={i.to} to={i.to} className="item" style={{ textDecoration: "none", color: "inherit" }}>{i.label}</Link>)}</div></div></div>)}</div>
  </div>;
}

export function Dashboard() {
  const { can } = useCompanyContext();
  return can("reports.read") ? <FullDashboard /> : <RoleHome />;
}
function FullDashboard() {
  const { data, loading } = useFetch("/dashboard");
  const { me } = useCompanyContext();
  const brief = useFetch<any>("/brief");
  const sec = useHomeSections();
  if (loading || !data) return <Loading />;
  const d = data;
  return (
    <div className="grid">
      <CustomizeHome s={sec} />
      {brief.data?.todo?.length > 0 && <div className="todo-strip" data-todo-strip role="status"><b>يحتاج متابعتك:</b>{brief.data.todo.slice(0, 5).map((x: any) => <Link key={x.key} to={x.to} className={"chip " + (x.level === "high" ? "high" : "")} title={x.text}><span className="num">{x.count}</span> {({ overdue: "فواتير عملاء متأخرة", billsDue: "مستحقات موردين", drafts: "مسودات لم تُرحَّل", lowStock: "أصناف عند حد الطلب", posOpen: "وردية مفتوحة", partnerData: "بيانات ضريبية ناقصة", noPrice: "أصناف بلا سعر" } as any)[x.key] || x.text}</Link>)}<Link to="/daily" className="small">التقرير اليومي ←</Link></div>}
      {!me.company.demoLoaded && !d.recent?.length && (
        <div className="alert info">مرحباً بك في ميزان! ابدأ بإضافة الأصناف والعملاء، أو <Link to="/settings/demo">حمّل البيانات التجريبية</Link> لاستكشاف النظام بأرقام كاملة (يمكن حذفها لاحقاً بضغطة واحدة).</div>
      )}
      {sec.on("ask") && <AskBox />}
      {sec.on("pulse") && <Pulse />}
      {sec.on("insights") && <Insights />}
      {sec.on("agenda") && <Agenda />}
      {sec.on("kpis") && <div className="grid c4">
        <div className="card kpi"><div className="icon">🧾</div><div className="label">مبيعات الشهر</div><div className="value"><Money v={d.salesMonth} /></div><div className="sub">اليوم: {money(d.salesToday)} {CUR()}</div></div>
        <div className="card kpi info"><div className="icon">📦</div><div className="label">مشتريات الشهر</div><div className="value"><Money v={d.purchMonth} /></div><div className="sub">مصروفات الشهر: {money(d.expMonth)}</div></div>
        <div className="card kpi success"><div className="icon">💵</div><div className="label">النقدية والبنوك</div><div className="value"><Money v={d.cashTotal} /></div><div className="sub">{d.cash.map((c: any) => `${c.nameAr}: ${money(c.bal)}`).slice(0, 2).join(" · ")}</div></div>
        <div className="card kpi accent"><div className="icon">٪</div><div className="label">صافي الضريبة المستحقة</div><div className="value"><Money v={d.vatDue} /></div><div className="sub">مخرجات − مدخلات (غير مسوّاة)</div></div>
        <div className="card kpi"><div className="icon">👥</div><div className="label">ذمم العملاء</div><div className="value"><Money v={d.ar} /></div><div className="sub">{d.overdue.length} فاتورة متأخرة</div></div>
        <div className="card kpi danger"><div className="icon">🏭</div><div className="label">ذمم الموردين</div><div className="value"><Money v={d.ap} /></div></div>
        <div className="card kpi info"><div className="icon">🏬</div><div className="label">قيمة المخزون</div><div className="value"><Money v={d.inventory} /></div><div className="sub">{d.lowStock.length} صنف تحت حد الطلب</div></div>
        <div className="card kpi success"><div className="icon">🛒</div><div className="label">وردية نقطة البيع</div>
          {d.openSession ? <><div className="value">{d.openSession.ordersCount} طلب</div><div className="sub">{d.openSession.userName} · نقدي {money(d.openSession.cashSales)} · شبكة {money(d.openSession.cardSales)}</div></> : <><div className="value muted" style={{ fontSize: 16 }}>لا توجد وردية مفتوحة</div><Link className="sub" to="/pos">افتح وردية →</Link></>}
        </div>
      </div>}
      {sec.on("charts") && <div className="grid c2">
        <div className="card"><div className="card-h"><h3>المبيعات والمشتريات — آخر 12 شهراً</h3></div><div className="card-b">{d.trend.length ? <BarChart data={d.trend} keys={["sales", "purchases"]} labels={(x) => mLabel(x.m)} /> : <div className="empty">لا توجد حركة بعد</div>}<div className="row small muted mt"><span>■ مبيعات</span><span style={{ color: "var(--accent)" }}>■ مشتريات</span></div></div></div>
        <div className="card"><div className="card-h"><h3>الإيرادات والمصروفات والربح الشهري</h3></div><div className="card-b">{d.pnl.length ? <BarChart data={d.pnl} keys={["revenue", "expense", "profit"]} labels={(x) => mLabel(x.m)} colors={["var(--primary)", "var(--accent)", "var(--info)"]} /> : <div className="empty">لا توجد حركة بعد</div>}<div className="row small muted mt"><span>■ إيرادات</span><span style={{ color: "var(--accent)" }}>■ مصروفات</span><span style={{ color: "var(--info)" }}>■ صافي الربح</span></div></div></div>
      </div>}
      {sec.on("peak") && <PeakHours />}
      {sec.on("branches") && <BranchesMonth />}
      {sec.on("tops") && <div className="grid c3">
        <div className="card"><div className="card-h"><h3>الأصناف الأكثر مبيعاً (90 يوم)</h3></div><div className="table-wrap"><table className="tbl compact"><tbody>{d.topProducts.map((p: any) => <tr key={p.name}><td>{p.name}</td><td className="n">{Number(p.qty).toLocaleString()}</td><td className="n"><Money v={p.net} /></td></tr>)}{!d.topProducts.length && <tr><td className="muted">—</td></tr>}</tbody></table></div></div>
        <div className="card"><div className="card-h"><h3>أفضل العملاء (90 يوم)</h3></div><div className="table-wrap"><table className="tbl compact"><tbody>{d.topCustomers.map((p: any) => <tr key={p.name}><td>{p.name}</td><td className="n"><Money v={p.total} /></td></tr>)}{!d.topCustomers.length && <tr><td className="muted">—</td></tr>}</tbody></table></div></div>
        <div className="card"><div className="card-h"><h3>فواتير متأخرة السداد</h3><Link className="small" to="/reports/aging">أعمار الديون →</Link></div><div className="table-wrap"><table className="tbl compact"><tbody>{d.overdue.map((o: any) => <tr key={o.number}><td>{o.name}<div className="small muted">{o.number} · استحقاق {fmtDate(o.dueDate)}</div></td><td className="n neg-val"><Money v={o.due} /></td></tr>)}{!d.overdue.length && <tr><td className="muted">لا توجد فواتير متأخرة 🎉</td></tr>}</tbody></table></div></div>
      </div>}
      {sec.on("recent") && <div className="grid c2">
        <div className="card"><div className="card-h"><h3>آخر المستندات</h3></div><div className="table-wrap"><table className="tbl compact"><thead><tr><th>الرقم</th><th>النوع</th><th>الطرف</th><th>التاريخ</th><th className="n">الإجمالي</th><th>السداد</th></tr></thead><tbody>{d.recent.map((r: any) => <tr key={r.id}><td><Link to={`/doc/${r.id}`}>{r.number}</Link></td><td>{KIND_AR[r.kind]} {r.direction === "SALE" ? "بيع" : "شراء"}</td><td>{r.partnerName}</td><td className="dt">{fmtDate(r.date)}</td><td className="n"><Money v={r.total} /></td><td><Badge s={r.paymentStatus} /></td></tr>)}</tbody></table></div></div>
        <div className="grid">
          <div className="card"><div className="card-h"><h3>أصناف تحت حد إعادة الطلب</h3></div><div className="table-wrap"><table className="tbl compact"><tbody>{d.lowStock.map((p: any) => <tr key={p.sku}><td>{p.name} <span className="muted small">{p.sku}</span></td><td className="n">{Number(p.qty)} / {Number(p.reorderLevel)}</td></tr>)}{!d.lowStock.length && <tr><td className="muted">المخزون بخير</td></tr>}</tbody></table></div></div>
          {!!d.zatca.length && <div className="card"><div className="card-h"><h3>حالة الفوترة الإلكترونية</h3></div><div className="card-b row">{d.zatca.map((z: any) => <span key={z.s} className="row" style={{ gap: 6 }}><Badge s={z.s} map={ZATCA_AR} /><b>{z.c}</b></span>)}</div></div>}
        </div>
      </div>}
      {sec.on("alerts") && !!d.alerts?.items?.length && (
        <details className="card fold">
          <summary><span className="fold-t">تنبيهات المحاسب</span><span className={"badge " + (d.alerts.items.some((a: any) => a.level === "err") ? "red" : d.alerts.items.some((a: any) => a.level === "warn") ? "amber" : "blue")}>{d.alerts.items.length}</span><span className="small muted grow">الإقرار الضريبي القادم: {d.alerts.vat.filed ? "مقدَّم ✓" : `مستحق ${d.alerts.vat.dueDate}`}</span><span className="fold-ic" aria-hidden>▾</span></summary>
          <div className="ok-list">{d.alerts.items.map((a: any, i: number) => <Link key={i} to={a.to} className="item" style={{ textDecoration: "none", color: "inherit" }}><span style={{ fontSize: 18 }}>{a.level === "err" ? "🔴" : a.level === "warn" ? "🟠" : "🔵"}</span><span className="grow">{a.text}</span><span className="muted">←</span></Link>)}</div>
        </details>
      )}
      <Readiness />
    </div>
  );
}
