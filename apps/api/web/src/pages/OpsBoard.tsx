/**
 * 3.62.0: the operations board — every section of the establishment on one screen for a period, each figure beside the
 * period before it and each section opening its own screen. And «the network and devices»: how other devices reach the
 * main one, which devices are connected now, and which role suits a cashier's device.
 */
import React, { useState } from "react";
import { Link } from "react-router-dom";
import { api, q, useFetch, useAction, useCompanyContext, Loading, money, fmtDT, today, confirmDlg, PeriodFilter } from "../lib";
import { CUR } from "../shared/country";

const fmt = (k: any) => (k.kind === "money" ? money(k.value) : k.kind === "pct" ? `${Number(k.value).toLocaleString("en-US", { maximumFractionDigits: 1 })}%` : Number(k.value).toLocaleString("en-US", { maximumFractionDigits: k.kind === "qty" ? 3 : 0 }));
const PRESETS: { key: string; label: string; range: () => [string, string] }[] = [
  { key: "today", label: "اليوم", range: () => [today(), today()] },
  { key: "week", label: "آخر 7 أيام", range: () => [shift(today(), -6), today()] },
  { key: "month", label: "هذا الشهر", range: () => [today().slice(0, 8) + "01", today()] },
  { key: "quarter", label: "آخر 90 يوماً", range: () => [shift(today(), -89), today()] },
  { key: "year", label: "هذه السنة", range: () => [today().slice(0, 4) + "-01-01", today()] },
];
function shift(d: string, n: number) { const x = new Date(d + "T00:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); }

function Delta({ k }: { k: any }) {
  if (k.now || k.changePct === null || k.changePct === undefined) return k.now ? <span className="sub">الآن</span> : <span className="sub">—</span>;
  const up = k.changePct > 0, good = k.lowerIsBetter ? !up : up;
  return <span className="sub" data-delta style={{ color: Math.abs(k.changePct) < 0.05 ? undefined : good ? "var(--success)" : "var(--danger)" }} title={`الفترة السابقة: ${fmt({ ...k, value: k.prev })}`}>{up ? "▲" : k.changePct < 0 ? "▼" : "•"} {Math.abs(k.changePct).toLocaleString("en-US", { maximumFractionDigits: 1 })}% عن السابقة</span>;
}

export function OperationsPage() {
  const [range, setRange] = useState<[string, string]>(PRESETS[2].range());
  const [preset, setPreset] = useState("month");
  const { data, loading } = useFetch<any>("/dashboard/operations" + q({ from: range[0], to: range[1] }));
  const pick = (p: (typeof PRESETS)[number]) => { setPreset(p.key); setRange(p.range()); };
  const { me } = useCompanyContext();
  if (me.lockedBranch) return <div className="card"><div className="card-b empty" data-ops-locked>لوحة العمليات للمنشأة كلها، وحسابك مقيّد بفرع «{me.lockedBranch.name}». لوحة المؤشرات تعرض أرقام فرعك.</div></div>;
  return (
    <div data-ops-board>
      <div className="card"><div className="card-b">
        <div className="toolbar" style={{ marginBottom: 0 }}>
          <div className="tabs" role="tablist" style={{ margin: 0 }}>{PRESETS.map((p) => <button key={p.key} role="tab" aria-selected={preset === p.key} className={preset === p.key ? "active" : ""} data-ops-preset={p.key} onClick={() => pick(p)}>{p.label}</button>)}</div>
          <PeriodFilter from={range[0]} to={range[1]} onChange={(f, t) => { setPreset(""); setRange([f, t]); }} />
          {data && <span className="muted small" data-ops-prev>تُقارن بالفترة السابقة: {data.prevFrom} — {data.prevTo}</span>}
        </div>
      </div></div>
      {!data ? <Loading /> : <div style={{ opacity: loading ? 0.6 : 1 }}>
        {data.failed > 0 && <div className="alert err small mt">تعذّر حساب {data.failed} من الأقسام الآن. بقية الأقسام معروضة.</div>}
        {data.sections.length === 0 && <div className="card mt"><div className="card-b empty">لا يعرض دورك أياً من أقسام اللوحة.</div></div>}
        {data.sections.map((s: any) => (
          <div className="card mt" key={s.key} data-ops-section={s.key}>
            <div className="card-h"><h3><span aria-hidden>{s.ic}</span> {s.label}</h3><Link to={s.to} className="btn sm ghost">فتح القسم ‹</Link></div>
            <div className="card-b">
              <div className="kpis">{s.kpis.map((k: any) => { const body = <><span className="label">{k.label}</span><span className="value num" data-ops-value>{fmt(k)}{k.kind === "money" && <small className="muted" style={{ fontSize: 12, fontWeight: 400 }}> {CUR()}</small>}</span><Delta k={k} /></>;
                const st: React.CSSProperties = { border: "1px solid var(--line, rgba(128,128,128,.25))", borderRadius: 12, borderInlineStart: k.tone ? `4px solid var(--${k.tone === "bad" ? "danger" : k.tone === "warn" ? "accent" : "success"})` : undefined, textDecoration: "none", color: "inherit" };
                return k.to ? <Link key={k.key} to={k.to} className="kpi" style={st} data-ops-kpi={k.key} data-tone={k.tone || ""}>{body}</Link> : <div key={k.key} className="kpi" style={st} data-ops-kpi={k.key} data-tone={k.tone || ""}>{body}</div>; })}</div>
              {s.top && s.top.rows.length > 0 && <div className="mt"><div className="small muted" style={{ marginBottom: 4 }}>{s.top.title}</div><div className="table-wrap"><table className="tbl" data-ops-top><tbody>{s.top.rows.map((r: any, i: number) => <tr key={i}><td>{r.label}</td><td className="num" style={{ width: 170 }}>{money(r.value)}</td></tr>)}</tbody></table></div></div>}
            </div>
          </div>))}
        {data.unused.length > 0 && <div className="card mt" data-ops-unused><div className="card-b"><span className="muted small">أقسام لم تُستخدم بعد في هذه المنشأة: </span>{data.unused.map((u: any) => <Link key={u.key} to={u.to} className="badge" style={{ marginInlineEnd: 6 }}>{u.ic} {u.label}</Link>)}</div></div>}
      </div>}
    </div>
  );
}

export function NetworkPage() {
  const { me, can } = useCompanyContext();
  const { data, reload } = useFetch<any>("/network/devices");
  const { run, busy } = useAction();
  const d = me.desktop;
  const here = typeof window !== "undefined" ? window.location.origin : "";
  const copy = (t: string) => navigator.clipboard?.writeText(t);
  return (
    <div data-network-page>
      <div className="grid c2">
        <div className="card"><div className="card-h"><h3>🖧 الجهاز الرئيسي والاتصال به</h3></div><div className="card-b">
          {d ? (d.lan ? <>
            <div className="alert ok small" data-lan-state="on">هذا الجهاز (<b dir="ltr">{d.computer}</b>) يعمل جهازاً رئيسياً: البيانات عليه، وبقية أجهزة الشبكة تتصل به. يجب أن يبقى مشغَّلاً أثناء عمل الآخرين.</div>
            <div className="stat-list">{d.urls.length ? d.urls.map((u: string) => <div className="item" key={u}><span>عنوان الاتصال</span><b dir="ltr" data-lan-url>{u} <button className="btn sm ghost" onClick={() => copy(u)}>نسخ</button></b></div>) : <div className="item"><span>عنوان الاتصال</span><b>لا يوجد اتصال بشبكة الآن</b></div>}</div>
          </> : <>
            <div className="alert info small" data-lan-state="off">هذا الجهاز يعمل وحده الآن: البيانات عليه ولا تصل إليه أجهزة أخرى.</div>
            <p className="small">لجعله جهازاً رئيسياً: من قائمة البرنامج العلوية <b>«ميزان» ← «مشاركة على الشبكة المحلية (جهاز رئيسي)»</b>. يُعاد تشغيل البرنامج، وعند تنبيه جدار حماية ويندوز اختر «السماح» للشبكات الخاصة، ثم عُد إلى هذه الشاشة لترى عنوان الاتصال.</p>
          </>) : <>
            <div className="alert info small" data-lan-state="cloud">تعمل على الخادم مباشرة: كل الأجهزة تتصل بالعنوان نفسه، ولا يلزم إعداد شبكة.</div>
            <div className="stat-list"><div className="item"><span>عنوان الاتصال</span><b dir="ltr" data-lan-url>{here} <button className="btn sm ghost" onClick={() => copy(here)}>نسخ</button></b></div></div>
          </>}
          <h4 className="mt">ربط جهاز آخر</h4>
          <ol className="small" style={{ paddingInlineStart: 18, lineHeight: 1.9 }}>
            <li>أنشئ للموظف مستخدماً من <Link to="/settings/users">المستخدمون والصلاحيات</Link> واختر دوره (محاسب، مراجع، كاشير…).</li>
            {d ? <>
              <li>على جهازه: افتح المتصفح على عنوان الاتصال أعلاه، أو ثبّت ميزان واختر «الوضع السحابي» ← «خادم مخصص أو جهاز رئيسي على الشبكة» والصق العنوان.</li>
              <li>يدخل بحسابه؛ كل ما يسجّله يُحفظ على الجهاز الرئيسي مباشرة ويراه الجميع في لحظته.</li>
              <li>ثبّت عنوان الجهاز الرئيسي في الراوتر (IP ثابت) حتى لا يتغير العنوان بعد إعادة التشغيل، وخذ النسخة الاحتياطية من هذا الجهاز.</li>
            </> : <li>على جهازه: يفتح العنوان أعلاه ويدخل بحسابه.</li>}
          </ol>
        </div></div>
        <div className="card"><div className="card-h"><h3>🖥 شاشة كل جهاز حسب دور صاحبه</h3></div><div className="card-b">
          <div className="stat-list">
            <div className="item"><span>جهاز الكاشير</span><b>دور «كاشير — شاشة البيع فقط»: يفتح على نقطة البيع بلا قائمة</b></div>
            <div className="item"><span>شاشة المطبخ</span><b><Link to="/pos/kitchen">شاشة المطبخ</Link> على جهاز أو شاشة في المطبخ</b></div>
            <div className="item"><span>المحاسب والمراجع</span><b>القائمة الكاملة لأقسامه، وما لا يخصه مخفي</b></div>
            <div className="item"><span>المدير</span><b><Link to="/operations">لوحة العمليات</Link> ولوحة المؤشرات</b></div>
          </div>
          <p className="small muted mt">الشاشة التي تُفتح بعد الدخول والشاشات المخفية تُحدَّد لكل دور من <Link to="/roles">الأدوار وصلاحياتها</Link>.</p>
        </div></div>
      </div>
      <div className="card mt"><div className="card-h"><h3>الأجهزة المتصلة <span className="muted small">({data ? data.devices.filter((x: any) => x.online).length : "…"} نشط الآن)</span></h3><button className="btn sm" onClick={reload}>تحديث</button></div><div className="card-b">
        {!data ? <Loading /> : data.devices.length === 0 ? <div className="empty">لا توجد جلسات مفتوحة.</div> : <div className="table-wrap"><table className="tbl" data-devices><thead><tr><th>المستخدم</th><th>الدور</th><th>الجهاز</th><th>العنوان</th><th>دخل في</th><th>آخر نشاط</th><th /></tr></thead><tbody>
          {data.devices.map((x: any) => <tr key={x.id} data-device={x.id} data-online={x.online ? "1" : "0"}>
            <td><b>{x.user}</b>{x.current && <span className="badge green" style={{ marginInlineStart: 6 }}>هذا الجهاز</span>}</td>
            <td>{me.roles?.[x.role] || x.roleName}{x.posOnly && <span className="badge teal" style={{ marginInlineStart: 6 }}>شاشة البيع</span>}</td>
            <td>{x.mobile ? "📱 " : "💻 "}{[x.browser, x.os].filter(Boolean).join(" · ") || "—"}</td>
            <td dir="ltr">{x.ip || "—"}</td>
            <td className="small">{fmtDT(x.since)}</td>
            <td>{x.online ? <span className="badge green">نشط الآن</span> : <span className="small muted">منذ {x.idleMinutes < 60 ? `${x.idleMinutes} دقيقة` : `${Math.round(x.idleMinutes / 60)} ساعة`}</span>}</td>
            <td>{!x.current && x.ip !== null && can("users.write") && <button className="btn sm ghost" data-device-end disabled={busy} onClick={() => confirmDlg(`إنهاء جلسة ${x.user} على هذا الجهاز؟ سيُطلب منه الدخول من جديد.`) && run(async () => { await api(`/network/devices/${x.id}/end`, { body: {} }); reload(); }, "أُنهيت الجلسة")}>إنهاء الجلسة</button>}</td>
          </tr>)}
        </tbody></table></div>}
        <div className="hint mt">جلسة = دخول من متصفح أو جهاز، وتنتهي وحدها بعد 12 ساعة بلا نشاط. من له حساب في منشأة أخرى أيضاً يُعرض دخوله دون عنوان جهازه وينهي جلساته بنفسه.</div>
      </div></div>
    </div>
  );
}
