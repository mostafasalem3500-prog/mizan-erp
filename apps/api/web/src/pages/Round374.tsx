/**
 * 3.74.0 — the customer credit scorecard (/customers/credit-score), the year-end forecast (/year-end-forecast) and
 * basket analysis (/sales/basket).
 */
import React, { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { api, q, useFetch, useAction, useCompanyContext, useToast, Select, money, Loading, Empty, DateRange, ExportBtn, PrintBtn, SearchBox, today, confirmDlg, matches, useSorted, Th, addMonths } from "../lib";

const pct = (v: any, plus = false) => (v === null || v === undefined ? "—" : `${plus && v > 0 ? "+" : ""}${v}%`);
const GRADE: Record<string, string> = { A: "green", B: "blue", C: "amber", D: "red" };
const ACT: Record<string, [string, string]> = { RAISE: ["green", "ارفع الحد"], LOWER: ["amber", "اخفض الحد"], SET: ["red", "ضع حداً"], KEEP: ["gray", "مناسب"], NONE: ["gray", "بلا حد — منتظم"] };

// ═══════════════════════════════ the customer credit scorecard ═══════════════════════════════
export function CreditScorePage() {
  const { can } = useCompanyContext();
  const toast = useToast();
  const { data, reload } = useFetch<any>("/customers/credit-score");
  const [text, setText] = useState("");
  const [grade, setGrade] = useState("");
  const [sel, setSel] = useState<Record<string, boolean>>({});
  const { run, busy } = useAction();
  const rows = useMemo(() => (data?.rows || []).filter((x: any) => (!grade || x.grade === grade) && matches(x, text, ["name", "code"])), [data, grade, text]);
  const S = useSorted<any>(rows);
  if (!data) return <Loading />;
  const T = data.totals, W = can("partners.write");
  const canPick = (x: any) => W && ["RAISE", "LOWER", "SET"].includes(x.action);
  const chosen = rows.filter((x: any) => sel[x.partnerId] && canPick(x));
  const apply = () => confirmDlg(`تغيير حد الائتمان لـ${chosen.length} عميل إلى الحد المقترح؟ يُسجَّل في سجل التدقيق.`) && run(async () => { const r = await api("/customers/credit-score/apply", { body: { items: chosen.map((x: any) => ({ partnerId: x.partnerId, limit: x.suggestedLimit })) } }); toast(`عُدّل حد ${r.updated} عميل`); setSel({}); reload(); });
  return (
    <div className="grid" data-credit>
      <div className="card"><div className="card-b small muted">لكل عميل آجل من فواتير آخر اثني عشر شهراً: كم يوماً يمر بين الفاتورة وسدادها، ونسبة ما سُدد في موعد الاستحقاق، ومتوسط أيام التأخير، والمتأخر عليه الآن. الدرجة من 100: {Object.entries(data.weights).map(([k, w]) => `${data.labels[k]} ${w}%`).join(" · ")}. الحد المقترح = متوسط مبيعاته الآجلة الشهرية × {Object.entries(data.limitMonths).map(([g, m]) => `${m} (${g})`).join("، ")} أشهر.</div></div>
      <div className="fc-kpis" data-credit-kpis>
        <div className="fc-kpi"><span>العملاء الآجلون</span><b className="num">{T.customers}</b><small>{T.grades.filter((g: any) => g.n).map((g: any) => `${g.grade}: ${g.n}`).join(" · ")}</small></div>
        <div className="fc-kpi"><span>متوسط أيام السداد</span><b className="num" data-credit-days>{T.avgDaysToPay ?? "—"}</b><small>من تاريخ الفاتورة إلى سدادها</small></div>
        <div className={"fc-kpi " + (T.overdue > 0 ? "high" : "good")}><span>المتأخر الآن</span><b className="num">{money(T.overdue)}</b><small>من مفتوح {money(T.open)}</small></div>
        <div className="fc-kpi"><span>اقتراحات الحدود</span><b className="num">{T.raise + T.lower + T.set}</b><small>رفع {T.raise} · خفض {T.lower} · وضع حد {T.set}</small></div>
      </div>
      <div className="card"><div className="card-h"><h3>العملاء</h3>
        <div className="row">{chosen.length > 0 && <button className="btn sm primary" data-credit-apply disabled={busy} onClick={apply}>تطبيق الحد المقترح على {chosen.length}</button>}
          <ExportBtn name="التقييم الائتماني للعملاء" sub={`${data.from} إلى ${data.asOf}`} rows={() => S.sorted.map((x: any) => ({ العميل: x.name, الدرجة: x.score, التقدير: x.grade, "في الموعد %": x.onTimePct, "أيام السداد": x.avgDaysToPay, "أيام التأخير": x.avgDaysLate, "مبيعات آجلة 12 شهراً": x.volume, المفتوح: x.open, المتأخر: x.overdue, "الحد الحالي": x.creditLimit, "الحد المقترح": x.suggestedLimit, الاقتراح: x.action ? ACT[x.action][1] : "" }))} /></div></div>
        <div className="card-b"><div className="toolbar"><SearchBox value={text} onChange={setText} placeholder="بحث باسم العميل" />
          <Select aria-label="التقدير" value={grade} onChange={(e: any) => setGrade(e.target.value)} style={{ maxWidth: 150 }}><option value="">كل التقديرات</option>{["A", "B", "C", "D"].map((g) => <option key={g} value={g}>{g}</option>)}</Select></div></div>
        {!rows.length ? <Empty text={T.customers ? "لا نتائج" : "لا عملاء آجلون في آخر اثني عشر شهراً"} /> : <div className="table-wrap"><table className="tbl compact" data-credit-table><thead><tr>
          {W && <th style={{ width: 34 }}><input type="checkbox" aria-label="اختيار الكل" checked={rows.some(canPick) && rows.filter(canPick).every((x: any) => sel[x.partnerId])} onChange={(e) => { const m: any = {}; if (e.target.checked) for (const x of rows) if (canPick(x)) m[x.partnerId] = true; setSel(m); }} /></th>}
          <Th k="name" s={S}>العميل</Th><Th k="score" s={S} n>الدرجة</Th><Th k="onTimePct" s={S} n>في الموعد</Th><Th k="avgDaysToPay" s={S} n>أيام السداد</Th><Th k="avgDaysLate" s={S} n>أيام التأخير</Th><Th k="overdue" s={S} n>المتأخر الآن</Th><Th k="volume" s={S} n>مبيعات 12 شهراً</Th><Th k="creditLimit" s={S} n>الحد الحالي</Th><Th k="suggestedLimit" s={S} n>المقترح</Th></tr></thead>
          <tbody>{S.sorted.map((x: any) => <tr key={x.partnerId} data-credit-row={x.name}>
            {W && <td>{canPick(x) && <input type="checkbox" aria-label={`اختيار ${x.name}`} data-credit-pick checked={!!sel[x.partnerId]} onChange={(e) => setSel({ ...sel, [x.partnerId]: e.target.checked })} />}</td>}
            <td style={{ minWidth: 160 }}><Link to={`/customers/${x.partnerId}`}><b>{x.name}</b></Link><div className="small muted">{x.paidInvoices} فاتورة مسددة · أجل {x.terms} يوم</div></td>
            <td className="n"><b className="num" data-credit-score>{x.score ?? "—"}</b> {x.grade && <span className={`badge ${GRADE[x.grade]}`}>{x.grade}</span>}</td>
            <td className="n">{pct(x.onTimePct)}</td><td className="n">{x.avgDaysToPay ?? "—"}</td>
            <td className={"n " + ((x.avgDaysLate || 0) > 7 ? "neg-val" : "")}>{x.avgDaysLate ?? "—"}</td>
            <td className={"n num " + (x.overdue > 0 ? "neg-val" : "")}>{x.overdue > 0 ? <>{money(x.overdue)}<div className="small">منذ {x.maxOverdueDays} يوم</div></> : "—"}</td>
            <td className="n num">{money(x.volume)}</td>
            <td className="n num">{x.creditLimit > 0 ? money(x.creditLimit) : <span className="muted">بلا حد</span>}</td>
            <td className="n">{x.suggestedLimit === null ? "—" : <><span className="num">{money(x.suggestedLimit)}</span>{x.action && <div><span className={`badge ${ACT[x.action][0]}`} data-credit-action={x.action}>{ACT[x.action][1]}</span></div>}</>}</td></tr>)}</tbody></table></div>}
      </div>
    </div>
  );
}

// ═══════════════════════════════ the year-end forecast ═══════════════════════════════
const ML = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];
export function YearEndPage() {
  const y0 = Number(today().slice(0, 4));
  const [year, setYear] = useState(y0);
  const { data } = useFetch<any>(`/year-end-forecast${q({ year })}`, [year]);
  if (!data) return <Loading />;
  const T = data.totals, L = T.landing, P = T.lastYear, B = T.budget;
  const max = Math.max(1, ...data.months.map((m: any) => Math.max(m.revenue, m.lastYear.revenue)));
  const vs = (a: number, b: number) => (b ? pct(Math.round(((a - b) / Math.abs(b)) * 1000) / 10, true) : "—");
  return (
    <div className="grid" data-yearend>
      <div className="toolbar"><Select aria-label="السنة" data-ye-year value={year} onChange={(e: any) => setYear(Number(e.target.value))} style={{ maxWidth: 130 }}>{[y0 + 1, y0, y0 - 1, y0 - 2].map((y) => <option key={y} value={y}>{y}</option>)}</Select>
        <span className="small muted">{data.closedMonths} من 12 شهراً مكتملة والباقي متوقع</span><div className="grow" /><PrintBtn pdfName={`توقع-نهاية-${year}`} /></div>
      <div className="fc-kpis" data-ye-kpis>
        <div className="fc-kpi"><span>الإيرادات المتوقعة للسنة</span><b className="num" data-ye-revenue>{money(L.revenue)}</b><small>فعلي {money(T.actual.revenue)} + متوقع {money(T.remaining.revenue)}</small></div>
        <div className={"fc-kpi " + (L.profit >= 0 ? "good" : "high")}><span>صافي الربح المتوقع</span><b className="num" data-ye-profit>{money(L.profit)}</b><small>{L.margin !== null ? `هامش ${L.margin}%` : ""}</small></div>
        <div className="fc-kpi"><span>مقابل السنة السابقة</span><b className="num">{vs(L.profit, P.profit)}</b><small>إيرادات {vs(L.revenue, P.revenue)} · ربح {money(P.profit)}</small></div>
        {B && <div className={"fc-kpi " + (L.profit >= B.profit ? "good" : "high")}><span>مقابل الموازنة «{data.budget.name}»</span><b className="num" data-ye-budget>{money(L.profit - B.profit)}</b><small>ربح الموازنة {money(B.profit)} · إيراداتها {money(B.revenue)}</small></div>}
      </div>
      <div className="card"><div className="card-b"><ul style={{ margin: 0, paddingInlineStart: 18, display: "grid", gap: 6 }} data-ye-say>{data.say.map((x: string, i: number) => <li key={i}>{x}</li>)}</ul></div></div>
      <div className="card"><div className="card-h"><h3>شهراً بشهر</h3><ExportBtn name={`توقع نتيجة ${year}`} rows={() => data.months.map((m: any) => ({ الشهر: m.period, النوع: m.actual ? "فعلي" : "متوقع", الإيرادات: m.revenue, "تكلفة المبيعات": m.cogs, المصروفات: m.opex, "صافي الربح": m.profit, "إيرادات السنة السابقة": m.lastYear.revenue, "ربح الموازنة": m.budget?.profit ?? "" }))} /></div>
        <div className="table-wrap"><table className="tbl compact" data-ye-table><thead><tr><th>الشهر</th><th className="n">الإيرادات</th><th className="n">تكلفة المبيعات</th><th className="n">المصروفات</th><th className="n">صافي الربح</th><th className="n">إيرادات السنة السابقة</th>{B && <th className="n">ربح الموازنة</th>}<th style={{ width: 110 }} /></tr></thead><tbody>
          {data.months.map((m: any) => <tr key={m.month} data-ye-month={m.actual ? "actual" : "forecast"} style={m.actual ? undefined : { fontStyle: "italic" }}>
            <td>{ML[m.month - 1]} <span className={`badge ${m.actual ? "green" : "blue"}`}>{m.actual ? "فعلي" : "متوقع"}</span>{m.toDate && <div className="small muted">حتى اليوم: إيرادات {money(m.toDate.revenue)}</div>}</td>
            <td className="n num">{money(m.revenue)}</td><td className="n num">{money(m.cogs)}</td><td className="n num">{money(m.opex)}</td>
            <td className={"n num " + (m.profit < 0 ? "neg-val" : "")}><b>{money(m.profit)}</b></td><td className="n num muted">{money(m.lastYear.revenue)}</td>{B && <td className="n num muted">{money(m.budget.profit)}</td>}
            <td><div style={{ height: 8, borderRadius: 4, width: `${(m.revenue / max) * 100}%`, background: m.actual ? "var(--primary)" : "var(--accent)", opacity: m.actual ? 1 : 0.6 }} /></td></tr>)}
          <tr style={{ fontWeight: 700 }}><td>السنة كاملة</td><td className="n num">{money(L.revenue)}</td><td className="n num">{money(L.cogs)}</td><td className="n num">{money(L.opex)}</td><td className="n num">{money(L.profit)}</td><td className="n num">{money(P.revenue)}</td>{B && <td className="n num">{money(B.profit)}</td>}<td /></tr>
        </tbody></table></div>
        <div className="card-b small muted">الأشهر المتوقعة = الشهر نفسه من السنة السابقة × نمو هذه السنة حتى الآن (يحفظ الموسمية)، وإن لم تكن للسنة السابقة أرقام فبمتوسط آخر ثلاثة أشهر مكتملة. الشهر الجاري يُعدّ متوقعاً حتى يكتمل.</div>
      </div>
    </div>
  );
}

// ═══════════════════════════════ basket analysis ═══════════════════════════════
export function BasketPage() {
  const [r, setR] = useState({ from: addMonths(today(), -3), to: today() });
  const [minCount, setMinCount] = useState("3");
  const [text, setText] = useState("");
  const { data } = useFetch<any>(`/sales/basket${q({ ...r, minCount })}`, [r.from, r.to, minCount]);
  const rows = useMemo(() => (data?.pairs || []).filter((p: any) => !text || matches({ x: p.a.name + " " + p.b.name }, text, ["x"])), [data, text]);
  const S = useSorted<any>(rows);
  if (!data) return <Loading />;
  return (
    <div className="grid" data-basket>
      <div className="toolbar"><DateRange from={r.from} to={r.to} onChange={(from, to) => setR({ from, to })} />
        <Select aria-label="أقل عدد مرات" value={minCount} onChange={(e: any) => setMinCount(e.target.value)} style={{ maxWidth: 170 }}>{["2", "3", "5", "10"].map((v) => <option key={v} value={v}>معاً {v} مرات فأكثر</option>)}</Select><div className="grow" /><PrintBtn pdfName="الأصناف-التي-تشترى-معاً" /></div>
      <div className="fc-kpis"><div className="fc-kpi"><span>فواتير المبيعات المحلَّلة</span><b className="num" data-basket-invoices>{data.invoices}</b><small>{data.products} صنف بيع فيها</small></div>
        <div className="fc-kpi"><span>أزواج متكررة</span><b className="num">{data.pairs.length}</b><small>اجتمعت {data.minCount} مرات فأكثر</small></div>
        <div className={"fc-kpi " + (data.bundles.length ? "good" : "")}><span>عروض مقترحة</span><b className="num">{data.bundles.length}</b><small>تجتمع مرة ونصف أكثر من الصدفة</small></div></div>
      {data.bundles.length > 0 && <div className="card"><div className="card-h"><h3>💡 عروض مقترحة</h3><Link className="btn sm" to="/promotions">العروض</Link></div><div className="card-b"><ul style={{ margin: 0, paddingInlineStart: 18, display: "grid", gap: 6 }} data-basket-bundles>{data.bundles.map((b: any, i: number) => <li key={i}>{b.text}</li>)}</ul></div></div>}
      <div className="card"><div className="card-h"><h3>الأصناف التي تُشترى معاً</h3><ExportBtn name="الأصناف التي تشترى معاً" sub={`${data.from} إلى ${data.to}`} rows={() => S.sorted.map((p: any) => ({ "الصنف الأول": p.a.name, "الصنف الثاني": p.b.name, "مرات معاً": p.together, "من الفواتير %": p.supportPct, "يأخذ الثاني مع الأول %": p.confAB, "يأخذ الأول مع الثاني %": p.confBA, "أكثر من الصدفة (مرة)": p.lift }))} /></div>
        <div className="card-b"><div className="toolbar"><SearchBox value={text} onChange={setText} placeholder="بحث باسم صنف" /><span className="small muted">«أكثر من الصدفة» = (مرات اجتماعهما × عدد الفواتير) ÷ (فواتير الأول × فواتير الثاني): 1 صدفة، 2 ضعف الصدفة.</span></div></div>
        {!rows.length ? <Empty text={data.invoices ? `لا صنفان اجتمعا ${data.minCount} مرات فأكثر في الفترة` : "لا فواتير مبيعات بأصناف في الفترة"} /> : <div className="table-wrap"><table className="tbl compact" data-basket-table><thead><tr><th>الصنفان</th><Th k="together" s={S} n>معاً</Th><Th k="supportPct" s={S} n>من الفواتير</Th><Th k="confAB" s={S} n>يأخذ الثاني مع الأول</Th><Th k="confBA" s={S} n>يأخذ الأول مع الثاني</Th><Th k="lift" s={S} n>أكثر من الصدفة</Th></tr></thead>
          <tbody>{S.sorted.map((p: any, i: number) => <tr key={i} data-basket-pair>
            <td style={{ minWidth: 200 }}><b>{p.a.name}</b> + <b>{p.b.name}</b><div className="small muted">{p.a.invoices} و{p.b.invoices} فاتورة</div></td>
            <td className="n">{p.together}</td><td className="n">{pct(p.supportPct)}</td><td className="n">{pct(p.confAB)}</td><td className="n">{pct(p.confBA)}</td>
            <td className={"n " + (p.lift >= 1.5 ? "pos-val" : p.lift < 1 ? "muted" : "")}><b>{p.lift}×</b></td></tr>)}</tbody></table></div>}
      </div>
    </div>
  );
}
