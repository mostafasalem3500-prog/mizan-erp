/**
 * 3.72.0 — the association's annual report: the year in one printable page for the board and the general assembly.
 */
import React, { useRef, useState } from "react";
import { useFetch, Money, Loading, Empty, today } from "../lib";
import { useCharity } from "./ctx";
import { printA4 } from "./templates";

const pctTxt = (v: any) => (v === null || v === undefined ? "—" : `${v}%`);
export function AnnualReportPage() {
  const { settings } = useCharity();
  const [year, setYear] = useState(Number(today().slice(0, 4)));
  const { data, loading } = useFetch<any>(`/charity/annual-report?year=${year}`, [year]);
  const ref = useRef<HTMLDivElement>(null);
  const years = Array.from({ length: 5 }, (_, i) => Number(today().slice(0, 4)) - i);
  return <>
    <div className="card mb"><div className="card-b toolbar">
      <label className="row small">السنة <select className="input" data-annual-year value={year} onChange={(e) => setYear(Number(e.target.value))}>{years.map((y) => <option key={y} value={y}>{y}</option>)}</select></label>
      <div className="grow" /><button className="btn sm" data-annual-print onClick={() => ref.current && printA4(ref.current)}>🖨 طباعة التقرير</button></div></div>
    {loading && !data ? <Loading /> : !data ? <Empty text="لا بيانات" /> : <div ref={ref} data-annual>
      <div className="card mb"><div className="card-b">
        <h2 style={{ margin: 0 }}>التقرير السنوي {data.year} — {data.association.name || settings?.associationName}</h2>
        <div className="small muted">{data.association.license ? `ترخيص رقم ${data.association.license}` : ""}{data.association.authority ? ` · جهة الإشراف: ${data.association.authority}` : ""}{data.partial ? ` · حتى ${data.to} (السنة لم تكتمل)` : ""}</div>
        {data.notes.length > 0 && <div className="alert warn small" style={{ marginTop: 8 }} data-annual-notes>{data.notes.map((x: string, i: number) => <div key={i}>• {x}</div>)}</div>}
      </div></div>
      <div className="fc-kpis mb" data-annual-kpis>
        <div className="fc-kpi good"><span>الإيرادات والتبرعات</span><b className="num"><Money v={data.totals.revenue} /></b><small>{data.totals.donors} متبرع · {data.totals.newDonors} جديد</small></div>
        <div className="fc-kpi"><span>المصروفات</span><b className="num"><Money v={data.totals.expenses} /></b><small>البرامج {pctTxt(data.activities.ratios.programPct)} · الإدارية {pctTxt(data.activities.ratios.adminPct)}</small></div>
        <div className="fc-kpi"><span>المستفيدون</span><b className="num" data-annual-people>{data.beneficiaries.people}</b><small>مساعدات نقدية <Money v={data.beneficiaries.amount} /></small></div>
        <div className="fc-kpi"><span>صافي الأصول آخر السنة</span><b className="num"><Money v={data.activities.position.totalNetAssets} /></b><small>مقيدة <Money v={data.activities.closing.R} /></small></div>
        <div className="fc-kpi"><span>المتطوعون</span><b className="num">{data.volunteers.people}</b><small>{data.volunteers.hours} ساعة تطوع</small></div>
      </div>
      <div className="grid c2 mb">
        <div className="card"><div className="card-h"><h3>الإيرادات حسب المصدر</h3></div><div className="table-wrap"><table className="tbl compact" data-annual-sources><thead><tr><th>المصدر</th><th className="n">المبلغ</th><th className="n">السندات</th><th className="n">النسبة</th></tr></thead>
          <tbody>{data.revenueMix.map((r: any) => <tr key={r.source}><td>{r.source}</td><td className="n"><Money v={r.amount} /></td><td className="n">{r.count}</td><td className="n">{r.share}%</td></tr>)}</tbody></table></div></div>
        <div className="card"><div className="card-h"><h3>أكبر بنود الصرف</h3></div><div className="table-wrap"><table className="tbl compact"><thead><tr><th>البند</th><th className="n">المبلغ</th><th className="n">النسبة</th></tr></thead>
          <tbody>{data.expenseMix.map((r: any) => <tr key={r.name}><td>{r.name}{r.program && <span className="badge green" style={{ marginInlineStart: 4 }}>برامج</span>}</td><td className="n"><Money v={r.amount} /></td><td className="n">{r.share}%</td></tr>)}</tbody></table></div></div>
      </div>
      <div className="card mb"><div className="card-h"><h3>البرامج والمشاريع</h3></div>{!data.programs.length ? <div className="card-b"><Empty text="لا حركة على المشاريع في السنة" /></div> :
        <div className="table-wrap"><table className="tbl compact" data-annual-programs><thead><tr><th>المشروع</th><th className="n">المستهدف</th><th className="n">الوارد</th><th className="n">التحقق</th><th className="n">المصروف</th><th className="n">المستفيدون</th></tr></thead>
          <tbody>{data.programs.map((p: any) => <tr key={p.code}><td>{p.code} {p.name}{p.restricted && <span className="badge blue" style={{ marginInlineStart: 4 }}>مقيد</span>}</td><td className="n">{p.target ? <Money v={p.target} /> : "—"}</td><td className="n"><Money v={p.received} /></td><td className="n">{pctTxt(p.achieved)}</td><td className="n"><Money v={p.spent} /></td><td className="n">{p.people || "—"}</td></tr>)}</tbody></table></div>}</div>
      <div className="grid c2 mb">
        <div className="card"><div className="card-h"><h3>الكفالات والتعهدات والعيني</h3></div><div className="card-b"><div className="stat-list" data-annual-spons>
          <div className="item"><span>كفالات قائمة</span><b>{data.sponsorships.active} ({data.sponsorships.sponsored} مكفول)</b></div>
          <div className="item"><span>المحصّل من الكفالات</span><b><Money v={data.sponsorships.collected} /></b></div>
          <div className="item"><span>تعهدات تبرع دورية قائمة</span><b>{data.sponsorships.pledges}</b></div>
          <div className="item"><span>المحصّل من التعهدات</span><b><Money v={data.sponsorships.pledgesCollected} /></b></div>
          <div className="item"><span>تبرعات عينية واردة</span><b><Money v={data.inkind.received} /></b></div>
          <div className="item"><span>عيني موزّع ({data.inkind.distributions} محضر)</span><b><Money v={data.inkind.distributed} /></b></div>
        </div></div></div>
        <div className="card"><div className="card-h"><h3>الحوكمة</h3></div><div className="card-b"><div className="stat-list" data-annual-gov>
          {data.governance.meetings.length ? data.governance.meetings.map((m: any) => <div key={m.kind} className="item"><span>{m.name}</span><b>{m.count} اجتماع ({m.approved} محضر معتمد)</b></div>) : <div className="item"><span>الاجتماعات</span><b>لا اجتماعات مسجلة</b></div>}
          <div className="item"><span>القرارات</span><b>{data.governance.decisions.total} — نُفّذ {pctTxt(data.governance.decisions.donePct)}</b></div>
          {data.governance.decisions.late > 0 && <div className="item"><span>قرارات متأخرة</span><b className="neg">{data.governance.decisions.late}</b></div>}
        </div></div></div>
      </div>
      {data.grants.length > 0 && <div className="card mb"><div className="card-h"><h3>المنح</h3></div><div className="table-wrap"><table className="tbl compact"><thead><tr><th>المنحة</th><th>المانح</th><th className="n">قيمتها</th><th className="n">المستلم في السنة</th></tr></thead>
        <tbody>{data.grants.map((g: any) => <tr key={g.number}><td>{g.number} {g.title}</td><td>{g.grantor || "—"}</td><td className="n"><Money v={g.amount} /></td><td className="n"><Money v={g.received} /></td></tr>)}</tbody></table></div></div>}
      <div className="card"><div className="card-h"><h3>مؤشرات الأداء</h3></div><div className="table-wrap"><table className="tbl compact"><thead><tr><th>المؤشر</th><th className="n">القيمة</th><th>المعيار</th></tr></thead>
        <tbody>{data.indicators.map((i: any) => <tr key={i.key}><td>{i.name}</td><td className="n">{i.value === null ? "—" : i.unit === "money" ? <Money v={i.value} /> : i.unit === "%" ? `${i.value}%` : i.value}</td><td className="small muted">{i.benchmark}</td></tr>)}</tbody></table></div></div>
    </div>}
  </>;
}

// ═══════════════════════════════ 3.73.0: keeping the donors ═══════════════════════════════
const SEG_C: Record<string, string> = { NEW: "blue", RETAINED: "green", RECAPTURED: "green", LAPSED: "amber", DORMANT: "gray" };
const waOf = (phone: string, text: string) => { let p = String(phone || "").replace(/\D/g, ""); if (p.startsWith("05") && p.length === 10) p = "966" + p.slice(1); else if (p.startsWith("5") && p.length === 9) p = "966" + p; return `https://wa.me/${p}?text=${encodeURIComponent(text)}`; };
export function DonorRetentionPage() {
  const [tab, setTab] = useState("LAPSED");
  const { data, loading } = useFetch<any>(`/charity/donor-retention`, []);
  if (loading && !data) return <Loading />;
  if (!data) return <Empty text="لا بيانات" />;
  const T = data.totals, B = data.bridge;
  const lists: Record<string, { label: string; rows: any[] }> = {
    LAPSED: { label: `انقطعوا هذا العام (${T.lapsed})`, rows: data.lapsed }, PLEDGE: { label: `مرشحون للتعهد الدوري (${data.pledgeCandidates.length})`, rows: data.pledgeCandidates },
    RETAINED: { label: `مستمرون (${T.retained})`, rows: data.retained }, NEW: { label: `جدد (${T.new})`, rows: data.new }, RECAPTURED: { label: `عادوا (${T.recaptured})`, rows: data.recaptured }, DORMANT: { label: `منقطعون منذ أكثر من عام (${T.dormant})`, rows: data.dormant },
  };
  const L = lists[tab];
  const step = (label: string, v: number, k: string) => <tr key={k} data-donor-bridge={k}><td>{label}</td><td className={"n num " + (v > 0 ? "pos-val" : v < 0 ? "neg-val" : "")}>{v > 0 ? "+" : ""}<Money v={v} /></td></tr>;
  return <div data-donors>
    <div className="card mb"><div className="card-b small muted">العام الحالي آخر 365 يوماً ({data.windows.current.from} إلى {data.windows.current.to})، والسابق الـ365 يوماً قبله. التبرعات باسم «فاعل خير» دون متبرع مسجّل تدخل في المبالغ ولا تُعدّ متبرعاً.</div></div>
    <div className="fc-kpis mb" data-donor-kpis>
      <div className="fc-kpi"><span>معدل الاحتفاظ بالمتبرعين</span><b className="num" data-donor-retention>{T.retentionPct === null ? "—" : `${T.retentionPct}%`}</b><small>{T.retained} من {T.prevDonors} متبرع العام الماضي عادوا</small></div>
      <div className="fc-kpi"><span>متبرعو العام</span><b className="num">{T.curDonors}</b><small>جدد {T.new} · عادوا {T.recaptured}</small></div>
      <div className="fc-kpi"><span>انقطعوا هذا العام</span><b className="num" data-donor-lapsed>{T.lapsed}</b><small>تبرعوا العام الماضي بـ <Money v={-B.lost} /></small></div>
      <div className="fc-kpi"><span>تبرعات العام</span><b className="num"><Money v={T.curTotal} /></b><small>{T.changePct === null ? "" : `${T.changePct > 0 ? "+" : ""}${T.changePct}% عن العام الماضي`}</small></div>
    </div>
    <div className="grid c2 mb">
      <div className="card"><div className="card-h"><h3>من أين جاء التغيّر في التبرعات؟</h3></div><div className="table-wrap"><table className="tbl compact" data-donor-bridge-table><tbody>
        <tr><td>تبرعات العام الماضي</td><td className="n num"><Money v={B.previous} /></td></tr>
        {step("من متبرعين جدد", B.fromNew, "new")}{step("من متبرعين عادوا بعد انقطاع", B.fromRecaptured, "back")}{step("زيادة من المستمرين", B.upgrades, "up")}{step("نقص من المستمرين", B.downgrades, "down")}{step("خسارة من انقطعوا", B.lost, "lost")}{B.anonymous !== 0 && step("تغيّر تبرعات فاعل الخير", B.anonymous, "anon")}
        <tr style={{ fontWeight: 700 }}><td>تبرعات هذا العام</td><td className="n num"><Money v={B.current} /></td></tr>
      </tbody></table></div></div>
      <div className="card"><div className="card-h"><h3>المستمرون</h3></div><div className="card-b">
        <p>زاد عطاء <b>{T.upgraded}</b> وقلّ عطاء <b>{T.downgraded}</b> من {T.retained} متبرع مستمر.</p>
        <p className="small muted">المعيار الشائع لدى الجهات غير الربحية: احتفاظ 45% فأكثر جيد. أفضل وقت لاستعادة المتبرع في سنته الأولى بعد الانقطاع — أرسل له شكراً وما تحقق بتبرعه.</p></div></div>
    </div>
    <div className="card"><div className="card-h"><div className="tabs" role="tablist">{Object.entries(lists).map(([k, v]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? "active" : ""} data-donor-tab={k} onClick={() => setTab(k)}>{v.label}</button>)}</div></div>
      {!L.rows.length ? <Empty text="لا أحد في هذه الفئة" /> : <div className="table-wrap"><table className="tbl compact" data-donor-list={tab}><thead><tr><th>المتبرع</th><th>الفئة</th><th className="n">هذا العام</th><th className="n">العام الماضي</th><th className="n">كل ما تبرع به</th><th>آخر تبرع</th><th /></tr></thead><tbody>
        {L.rows.map((d: any, i: number) => <tr key={i} data-donor-row={d.name}><td><b>{d.name}</b><div className="small muted">{d.gifts} تبرع منذ {d.first}{d.pledge ? " · له تعهد دوري" : ""}</div></td>
          <td><span className={`badge ${SEG_C[d.segment] || "gray"}`}>{d.segmentAr}</span>{d.trendAr && <div className="small muted">{d.trendAr}</div>}</td>
          <td className="n num"><Money v={d.cur} /></td><td className="n num"><Money v={d.prev} /></td><td className="n num"><Money v={d.lifetime} /></td><td>{d.last}</td>
          <td>{d.phone ? <a className="btn sm" data-donor-wa href={waOf(d.phone, d.message)} target="_blank" rel="noreferrer">📱 واتساب</a> : <span className="small muted">بلا جوال</span>}</td></tr>)}
      </tbody></table></div>}
    </div>
  </div>;
}

// ═══════════════════════════════ 3.74.0: giving by the Hijri calendar ═══════════════════════════════
export function HijriSeasonsPage() {
  const { data, loading } = useFetch<any>(`/charity/hijri-seasons`, []);
  if (loading && !data) return <Loading />;
  if (!data) return <Empty text="لا بيانات" />;
  const M = data.monthToDate, [y0, y1, y2] = data.years;
  const max = Math.max(1, ...data.matrix.flatMap((m: any) => m.years.map((y: any) => y.total)));
  return <div data-hijri>
    <div className="card mb"><div className="card-b small muted">اليوم {M.day} {data.hijri.monthName} {data.hijri.y}هـ. رمضان وذو الحجة يتقدمان نحو 11 يوماً كل سنة ميلادية، فالمقارنة هنا بالسنة الهجرية (تقويم أم القرى) لا بالشهر الميلادي.</div></div>
    <div className="fc-kpis mb" data-hijri-kpis>
      <div className="fc-kpi"><span>{M.name} حتى اليوم {M.day}</span><b className="num" data-hijri-mtd><Money v={M.current.total} /></b><small>{M.current.gifts} تبرع من {M.current.donors} متبرع{M.changePct !== null ? ` · ${M.changePct > 0 ? "+" : ""}${M.changePct}% عن الأيام نفسها العام الماضي` : ""}</small></div>
      {data.seasons.filter((s: any) => s.key !== "REST").map((s: any) => { const last = s.years.find((y: any) => y.year === s.lastComplete); return <div key={s.key} className="fc-kpi" data-hijri-season={s.key}><span>{s.name} {s.lastComplete}هـ</span><b className="num"><Money v={last?.total || 0} /></b><small>{last?.gifts || 0} تبرع{s.lastCompletePct !== null ? ` · ${s.lastCompletePct > 0 ? "+" : ""}${s.lastCompletePct}% عن السنة قبلها` : ""}</small></div>; })}
      <div className="fc-kpi"><span>حصة رمضان من تبرعات السنة</span><b className="num">{data.ramadanShare.filter((x: any) => x.pct !== null).slice(-1).map((x: any) => `${x.pct}%`)[0] || "—"}</b><small>{data.ramadanShare.map((x: any) => `${x.year}: ${x.pct ?? "—"}%`).join(" · ")}</small></div>
    </div>
    <div className="card mb"><div className="card-h"><h3>المواسم سنة بسنة</h3></div><div className="table-wrap"><table className="tbl compact" data-hijri-seasons><thead><tr><th>الموسم</th>{data.years.map((y: number) => <th key={y} className="n">{y}هـ</th>)}<th>أهم المصادر ({y1}هـ)</th></tr></thead><tbody>
      {data.seasons.map((s: any) => <tr key={s.key}><td><b>{s.name}</b></td>{s.years.map((y: any) => <td key={y.year} className="n num"><Money v={y.total} /><div className="small muted">{y.gifts} تبرع · {y.donors} متبرع{y.status === "RUNNING" ? " · جارٍ" : y.status === "AHEAD" ? " · لم يأتِ" : ""}</div></td>)}
        <td className="small">{(s.years[1].sources || []).slice(0, 3).map((x: any) => `${x.name} ${Number(x.amount).toLocaleString("en")}`).join("، ") || "—"}</td></tr>)}
    </tbody></table></div></div>
    <div className="card"><div className="card-h"><h3>الأشهر الهجرية</h3></div><div className="table-wrap"><table className="tbl compact" data-hijri-matrix><thead><tr><th>الشهر</th><th className="n">{y0}هـ</th><th className="n">{y1}هـ</th><th className="n">{y2}هـ</th><th style={{ width: 120 }} /></tr></thead><tbody>
      {data.matrix.map((m: any) => <tr key={m.month} style={m.month === 9 || m.month === 12 ? { fontWeight: 600 } : undefined}><td>{m.name}</td>
        {m.years.map((y: any) => <td key={y.year} className={"n num" + (y.future ? " muted" : "")}>{y.future ? "—" : <Money v={y.total} />}{y.partial && <div className="small muted">حتى اليوم</div>}</td>)}
        <td><div style={{ height: 8, borderRadius: 4, background: "var(--primary)", width: `${(m.years[1].total / max) * 100}%` }} /></td></tr>)}
    </tbody></table></div></div>
  </div>;
}
