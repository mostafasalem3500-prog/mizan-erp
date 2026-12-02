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
