/**
 * 3.73.0 — the decision simulator (/what-if), the supplier scorecard (/suppliers/scorecard), customers due to buy
 * (/customers/due) and the staff cost forecast (/hr/cost-forecast).
 */
import React, { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api, q, useFetch, useAction, useCompanyContext, useToast, Modal, Field, NumInput, Select, money, Loading, Empty, DateRange, ExportBtn, PrintBtn, SearchBox, today, confirmDlg, matches, useSorted, Th, addMonths, Input } from "../lib";
import { IS_EG } from "../shared/country";

const pct = (v: any, plus = true) => (v === null || v === undefined ? "—" : `${plus && v > 0 ? "+" : ""}${v}%`);
const waLink = (phone: string, text: string) => {
  let p = String(phone || "").replace(/\D/g, "");
  if (p.startsWith("05") && p.length === 10) p = "966" + p.slice(1); else if (p.startsWith("5") && p.length === 9) p = "966" + p;
  else if (p.startsWith("01") && p.length === 11) p = "20" + p.slice(1);
  return `https://wa.me/${p}?text=${encodeURIComponent(text)}`;
};

// ═══════════════════════════════ the decision simulator ═══════════════════════════════
const LEVERS: { k: string; label: string; hint: string; unit: string; step?: number }[] = [
  { k: "pricePct", label: "تغيير أسعار البيع", hint: "+10 رفع 10% · −5 خفض 5%", unit: "%" },
  { k: "volumePct", label: "تغيير الكميات المباعة", hint: "−10 إن توقعت خسارة عُشر الطلب", unit: "%" },
  { k: "varCostPct", label: "تغيير تكلفة الشراء للوحدة", hint: "ارتفاع أسعار الموردين أو المواد", unit: "%" },
  { k: "fixedPct", label: "تغيير التكاليف الثابتة الحالية", hint: "إيجارات ورواتب ومصروفات عامة", unit: "%" },
  { k: "fixedMonthly", label: "تكلفة ثابتة جديدة في الشهر", hint: "إيجار فرع، اشتراك، قسط معدة", unit: "شهرياً" },
  { k: "hires", label: "موظفون جدد", hint: "العدد", unit: "موظف", step: 1 },
  { k: "hireCost", label: "تكلفة الموظف الجديد في الشهر", hint: "الراتب والبدلات والتأمينات", unit: "شهرياً" },
  { k: "dsoDays", label: "تغيير مدة تحصيل العملاء", hint: "+15 إن تأخر التحصيل نصف شهر", unit: "يوماً", step: 1 },
];
const PRESETS: { label: string; v: Record<string, number> }[] = [
  { label: "رفع الأسعار 5% مع خسارة 5% من الطلب", v: { pricePct: 5, volumePct: -5 } },
  { label: "خصم 10% لزيادة المبيعات 20%", v: { pricePct: -10, volumePct: 20 } },
  { label: "الموردون رفعوا أسعارهم 8%", v: { varCostPct: 8 } },
  { label: "فرع جديد: إيجار 10,000 وموظفان", v: { fixedMonthly: 10000, hires: 2, hireCost: 7000, volumePct: 15 } },
  { label: "تأخر التحصيل شهراً", v: { dsoDays: 30 } },
];
export function WhatIfPage() {
  const toast = useToast();
  const [sp, setSp] = useSearchParams();
  const L: Record<string, string> = Object.fromEntries(LEVERS.map((l) => [l.k, sp.get(l.k) || ""]));
  const [range, setRange] = useState({ from: addMonths(today(), -12), to: today() });
  const key = JSON.stringify(L);
  const { data, error } = useFetch<any>(`/what-if${q({ ...Object.fromEntries(Object.entries(L).filter(([, v]) => v !== "" && v !== "0")), from: range.from, to: range.to })}`, [key, range.from, range.to]);
  const saved = useFetch<any[]>("/what-if/scenarios");
  const { run, busy } = useAction();
  const [name, setName] = useState("");
  const set = (k: string, v: string) => { const n = new URLSearchParams(sp); if (v === "" || v === "0") n.delete(k); else n.set(k, v); setSp(n, { replace: true }); };
  const load = (v: Record<string, any>) => { const n = new URLSearchParams(); for (const [k, x] of Object.entries(v)) if (x) n.set(k, String(x)); setSp(n, { replace: true }); };
  const save = () => run(async () => { await api("/what-if/scenarios", { body: { name, levers: Object.fromEntries(Object.entries(L).map(([k, v]) => [k, v === "" ? 0 : Number(v)])) } }); toast("حُفظ السيناريو"); setName(""); saved.reload(); });
  const del = (s: any) => confirmDlg(`حذف السيناريو «${s.name}»؟`) && run(async () => { await api(`/what-if/scenarios/${s.id}`, { method: "DELETE" }); saved.reload(); });
  const b = data?.base, s = data?.scenario;
  const cell = (v: number) => { const base = b?.profit || 0, d = v - base, m = Math.max(1, Math.abs(base)); const a = Math.min(0.55, Math.abs(d) / m); return { background: d >= 0 ? `rgba(16,185,129,${a})` : `rgba(239,68,68,${a})` }; };
  return (
    <div className="grid" data-whatif>
      <div className="card"><div className="card-b">
        <p className="small muted" style={{ margin: 0 }}>غيّر ما تريد وشاهد أثره فوراً على الربح ونقطة التعادل والسيولة. الأساس أرقامك الفعلية في الفترة المختارة، والتكاليف مقسّمة إلى ثابتة ومتغيرة كما في <Link to="/reports/cvp">نقطة التعادل</Link>. لا يُسجَّل شيء في الدفاتر.</p>
        <div className="toolbar" style={{ marginTop: 8 }}><span className="small muted">الأساس:</span><DateRange from={range.from} to={range.to} onChange={(from, to) => setRange({ from, to })} /><div className="grow" /><PrintBtn pdfName="محاكي-القرارات" /></div>
        <div className="pill-row" style={{ marginTop: 6 }}>{PRESETS.map((p) => <button key={p.label} className="btn sm" data-wi-preset onClick={() => load(p.v)}>{p.label}</button>)}{key !== JSON.stringify(Object.fromEntries(LEVERS.map((l) => [l.k, ""]))) && <button className="btn sm ghost" data-wi-reset onClick={() => load({})}>↺ بلا تغيير</button>}</div>
        <div className="form-grid" style={{ marginTop: 10 }}>
          {LEVERS.map((l) => <Field key={l.k} label={`${l.label} (${l.unit})`} hint={l.hint}><NumInput data-wi={l.k} value={L[l.k]} step={l.step || "any"} placeholder="0" onChange={(e) => set(l.k, e.target.value)} /></Field>)}
        </div>
      </div></div>
      {error && <div className="alert err" data-wi-error>{String((error as any).message || error)}</div>}
      {!data ? (!error && <Loading />) : !(b.sales > 0) ? <Empty text="لا مبيعات في فترة الأساس — اختر فترة فيها مبيعات" /> : <>
        <div className="fc-kpis" data-wi-kpis>
          <div className={"fc-kpi " + (s.profit >= b.profit ? "good" : "high")}><span>الربح بعد التغيير</span><b className="num" data-wi-profit>{money(s.profit)}</b><small>الآن {money(b.profit)} · <span data-wi-change>{data.change.profit >= 0 ? "+" : ""}{money(data.change.profit)}</span></small></div>
          <div className="fc-kpi"><span>نقطة التعادل الشهرية</span><b className="num" data-wi-be>{s.breakEvenMonthly === null ? "—" : money(s.breakEvenMonthly)}</b><small>الآن {b.breakEvenMonthly === null ? "—" : money(b.breakEvenMonthly)}</small></div>
          <div className="fc-kpi"><span>هامش الأمان</span><b className="num">{pct(s.safety, false)}</b><small>كم تنخفض المبيعات قبل الخسارة · الآن {pct(b.safety, false)}</small></div>
          <div className="fc-kpi"><span>الكميات اللازمة لنفس الربح</span><b className="num" data-wi-same>{pct(data.volumeForSameProfit)}</b><small>بالأسعار والتكاليف الجديدة</small></div>
          {data.cashTied !== 0 && <div className={"fc-kpi " + (data.cashTied > 0 ? "high" : "good")}><span>{data.cashTied > 0 ? "نقد محبوس إضافي عند العملاء" : "نقد يتحرر من أرصدة العملاء"}</span><b className="num" data-wi-cash>{money(Math.abs(data.cashTied))}</b><small>من تغيير مدة التحصيل</small></div>}
        </div>
        <div className="grid c2">
          <div className="card"><div className="card-h"><h3>المقارنة — {data.days} يوماً من {data.from} إلى {data.to}</h3></div>
            <div className="table-wrap"><table className="tbl compact" data-wi-table><thead><tr><th>البند</th><th className="n">الآن</th><th className="n">بعد التغيير</th><th className="n">الفرق</th></tr></thead><tbody>
              {([["المبيعات", "sales"], ["التكاليف المتغيرة", "variable"], ["هامش المساهمة", "contribution"], ["التكاليف الثابتة", "fixed"], ["الربح", "profit"]] as [string, string][]).map(([t, k]) => <tr key={k} style={k === "profit" ? { fontWeight: 700 } : undefined}><td>{t}</td><td className="n num">{money(b[k])}</td><td className="n num">{money(s[k])}</td><td className={"n num " + (s[k] - b[k] > 0.004 ? (k === "variable" || k === "fixed" ? "neg-val" : "pos-val") : s[k] - b[k] < -0.004 ? (k === "variable" || k === "fixed" ? "pos-val" : "neg-val") : "")}>{money(s[k] - b[k])}</td></tr>)}
              <tr><td>نسبة هامش المساهمة</td><td className="n">{b.cmRatio}%</td><td className="n">{s.cmRatio}%</td><td /></tr>
              <tr><td>هامش الربح</td><td className="n">{pct(b.margin, false)}</td><td className="n">{pct(s.margin, false)}</td><td /></tr>
            </tbody></table></div>
            {data.defaultBehavior > 0 && <div className="card-b small muted">{data.defaultBehavior} من {data.costs} حساب مصروف مصنَّف تلقائياً (تكلفة المبيعات متغيرة والباقي ثابت) — صنّفها من <Link to="/reports/cvp">نقطة التعادل</Link> لتدقّ المحاكاة.</div>}
          </div>
          <div className="card"><div className="card-h"><h3>ماذا يعني ذلك</h3></div><div className="card-b"><ul style={{ margin: 0, paddingInlineStart: 18, display: "grid", gap: 6 }} data-wi-say>{data.say.map((x: string, i: number) => <li key={i}>{x}</li>)}</ul></div></div>
        </div>
        <div className="card"><div className="card-h"><h3>حساسية الربح: السعر × الكميات <span className="small muted">(مع بقية ما غيّرته)</span></h3></div>
          <div className="table-wrap"><table className="tbl compact" data-wi-grid><thead><tr><th>السعر ↓ / الكميات ←</th>{data.grid[0].cells.map((c: any) => <th key={c.volumePct} className="n">{pct(c.volumePct)}</th>)}</tr></thead>
            <tbody>{data.grid.map((r: any) => <tr key={r.pricePct}><th>{pct(r.pricePct)}</th>{r.cells.map((c: any) => <td key={c.volumePct} className="n num" style={cell(c.profit)} title={`الأسعار ${pct(r.pricePct)} والكميات ${pct(c.volumePct)}`}>{money(c.profit)}</td>)}</tr>)}</tbody></table></div>
          <div className="card-b small muted">الأخضر أفضل من ربحك الحالي والأحمر أسوأ، والشدة بقدر الفرق.</div></div>
      </>}
      <div className="card"><div className="card-h"><h3>السيناريوهات المحفوظة</h3><div className="row"><Input aria-label="اسم السيناريو" data-wi-name placeholder="اسم السيناريو" value={name} onChange={(e: any) => setName(e.target.value)} style={{ maxWidth: 220 }} /><button className="btn sm primary" data-wi-save disabled={busy || !name.trim()} onClick={save}>حفظ الحالي</button></div></div>
        {!(saved.data || []).length ? <Empty text="لا سيناريوهات محفوظة — احفظ ما تجربه لتعود إليه وتقارن" /> : <div className="table-wrap"><table className="tbl compact" data-wi-saved><thead><tr><th>السيناريو</th><th>التغييرات</th><th>حفظه</th><th /></tr></thead><tbody>
          {(saved.data || []).map((x: any) => <tr key={x.id}><td><button className="link-btn" data-wi-load onClick={() => load(x.levers)}><b>{x.name}</b></button></td><td className="small">{LEVERS.filter((l) => x.levers[l.k]).map((l) => `${l.label} ${x.levers[l.k]}${l.unit === "%" ? "%" : ""}`).join(" · ") || "بلا تغيير"}</td><td className="small muted">{x.savedBy} · {String(x.savedAt).slice(0, 10)}</td><td><button className="btn sm ghost" aria-label={`حذف ${x.name}`} onClick={() => del(x)}>🗑</button></td></tr>)}
        </tbody></table></div>}
      </div>
    </div>
  );
}

// ═══════════════════════════════ the supplier scorecard ═══════════════════════════════
const GRADE: Record<string, string> = { A: "green", B: "blue", C: "amber", D: "red" };
export function SupplierScorecardPage() {
  const [r, setR] = useState({ from: addMonths(today(), -12), to: today() });
  const [text, setText] = useState("");
  const [open, setOpen] = useState<any>(null);
  const { data } = useFetch<any>(`/suppliers/scorecard${q(r)}`, [r.from, r.to]);
  const rows = useMemo(() => (data?.suppliers || []).filter((x: any) => matches(x, text, ["name", "code"])), [data, text]);
  const S = useSorted<any>(rows);
  if (!data) return <Loading />;
  const T = data.totals;
  return (
    <div className="grid" data-scorecard>
      <div className="toolbar"><DateRange from={r.from} to={r.to} onChange={(from, to) => setR({ from, to })} /><div className="grow" /><PrintBtn pdfName="تقييم-الموردين" /></div>
      <div className="fc-kpis" data-sup-kpis>
        <div className="fc-kpi"><span>الموردون المقيَّمون</span><b className="num">{T.suppliers}</b><small>{T.grades.filter((g: any) => g.n).map((g: any) => `${g.grade}: ${g.n}`).join(" · ") || "—"}</small></div>
        <div className="fc-kpi"><span>المشتريات في الفترة</span><b className="num">{money(T.spend)}</b><small>{data.top3Share !== null ? `أكبر ثلاثة موردين ${data.top3Share}%` : ""}</small></div>
        <div className={"fc-kpi " + (T.savings > 0 ? "good" : "")}><span>فرص التوفير</span><b className="num" data-sup-savings>{money(T.savings)}</b><small>لو اشتريت الكميات نفسها من أرخص مورد للصنف</small></div>
      </div>
      <div className="card"><div className="card-h"><h3>ترتيب الموردين</h3><ExportBtn name="تقييم الموردين" sub={`${data.from} إلى ${data.to}`} rows={() => S.sorted.map((x: any) => ({ الترتيب: x.rank, المورد: x.name, الدرجة: x.score, التقدير: x.grade, المشتريات: x.spend, "السعر مقابل غيره %": x.priceIndex, "المرتجعات %": x.returnsPct, "التسليم في الموعد %": x.onTimePct, "مدة التوريد (يوم)": x.leadDays, "مدة الائتمان (يوم)": x.termsDays, "تغير الأسعار %": x.drift, "أوامر متأخرة": x.lateOpenOrders }))} /></div>
        <div className="card-b"><div className="toolbar"><SearchBox value={text} onChange={setText} placeholder="بحث باسم المورد" /><span className="small muted">الدرجة من 100: {Object.entries(data.weights).map(([k, w]) => `${data.labels[k]} ${w}%`).join(" · ")}. ما لا بيانات له يُستبعد ويُعاد توزيع وزنه.</span></div></div>
        {!rows.length ? <Empty text={T.suppliers ? "لا نتائج" : "لا مشتريات مرحّلة من موردين في الفترة"} /> : <div className="table-wrap"><table className="tbl compact" data-sup-table><thead><tr>
          <Th k="rank" s={S} n>#</Th><Th k="name" s={S}>المورد</Th><Th k="score" s={S} n>الدرجة</Th><Th k="spend" s={S} n>المشتريات</Th><Th k="priceIndex" s={S} n>السعر مقابل غيره</Th><Th k="returnsPct" s={S} n>المرتجعات</Th><Th k="onTimePct" s={S} n>في الموعد</Th><Th k="leadDays" s={S} n>مدة التوريد</Th><Th k="termsDays" s={S} n>الائتمان</Th><Th k="drift" s={S} n>تغير أسعاره</Th></tr></thead>
          <tbody>{S.sorted.map((x: any) => <tr key={x.supplierId} data-sup-row={x.name}>
            <td className="n">{x.rank}</td>
            <td style={{ minWidth: 170 }}><button className="link-btn" data-sup-open onClick={() => setOpen(x)}><b>{x.name}</b></button><div className="small muted">{x.invoices} فاتورة · {x.items} صنف{x.lateOpenOrders ? <span className="badge red" style={{ marginInlineStart: 6 }}>{x.lateOpenOrders} أمر متأخر</span> : null}</div></td>
            <td className="n"><b className="num" data-sup-score>{x.score ?? "—"}</b> {x.grade && <span className={`badge ${GRADE[x.grade]}`} data-sup-grade>{x.grade}</span>}</td>
            <td className="n num">{money(x.spend)}</td>
            <td className={"n " + (x.priceIndex > 0 ? "neg-val" : x.priceIndex < 0 ? "pos-val" : "")}>{pct(x.priceIndex)}</td>
            <td className={"n " + (x.returnsPct >= 3 ? "neg-val" : "")}>{x.returnsPct}%</td>
            <td className="n">{x.onTimePct === null ? <span className="muted">—</span> : `${x.onTimePct}%`}<div className="small muted">{x.orders ? `${x.orders} أمر` : ""}</div></td>
            <td className="n">{x.leadDays === null ? "—" : `${x.leadDays} يوم`}</td>
            <td className="n">{x.termsDays === null ? "—" : `${x.termsDays} يوم`}</td>
            <td className={"n " + (x.drift > 0 ? "neg-val" : x.drift < 0 ? "pos-val" : "")}>{pct(x.drift)}</td></tr>)}</tbody></table></div>}
      </div>
      <div className="card"><div className="card-h"><h3>فرص التوفير — الصنف نفسه أرخص عند مورد آخر</h3></div>
        {!data.savings.length ? <Empty text="لا صنف اشتريته أغلى من آخر سعر لدى مورد آخر (بفارق 2% فأكثر)" /> : <div className="table-wrap"><table className="tbl compact" data-sup-saving><thead><tr><th>الصنف</th><th>اشتريته من</th><th className="n">آخر سعر</th><th>الأرخص عند</th><th className="n">سعره</th><th className="n">الكمية</th><th className="n">التوفير الممكن</th></tr></thead><tbody>
          {data.savings.slice(0, 30).map((x: any, i: number) => <tr key={i}><td>{x.product}</td><td>{x.supplier}</td><td className="n num">{money(x.lastPrice)}</td><td>{x.cheaperSupplier}<div className="small muted">{x.cheaperDate}</div></td><td className="n num pos-val">{money(x.cheaperPrice)} <span className="small">(−{x.pct}%)</span></td><td className="n num">{x.qty}</td><td className="n num"><b>{money(x.saving)}</b></td></tr>)}
        </tbody></table></div>}
        <div className="card-b small muted">قارن الجودة وشروط الدفع قبل التبديل: الأرخص ليس دائماً الأفضل. الأسعار قبل الضريبة وبالعملة الأساسية ولكل وحدة أساسية.</div>
      </div>
      {open && <SupplierCardModal row={open} range={r} onClose={() => setOpen(null)} labels={data.labels} weights={data.weights} />}
    </div>
  );
}
function SupplierCardModal({ row, range, onClose, labels, weights }: { row: any; range: any; onClose: () => void; labels: any; weights: any }) {
  const { data } = useFetch<any>(`/suppliers/${row.supplierId}/scorecard${q(range)}`, [row.supplierId]);
  const x = data?.supplier;
  return (
    <Modal title={`بطاقة المورد — ${row.name}`} onClose={onClose} wide>
      {!data ? <Loading /> : <div className="grid" data-sup-card>
        <div className="fc-kpis"><div className="fc-kpi"><span>الدرجة</span><b className="num">{x.score ?? "—"} {x.grade && <span className={`badge ${GRADE[x.grade]}`}>{x.grade}</span>}</b><small>الترتيب {x.rank} من {data.of}</small></div>
          <div className="fc-kpi"><span>المشتريات</span><b className="num">{money(x.spend)}</b><small>مرتجعات {money(x.returns)}</small></div>
          {data.alternativeFor > 0 && <div className="fc-kpi good"><span>بديل أرخص لأصناف غيره</span><b className="num">{data.alternativeFor}</b><small>صنف كان أرخص عنده</small></div>}</div>
        <div className="card"><div className="card-h"><h3>مكونات الدرجة</h3></div><div className="card-b">
          {Object.keys(weights).map((k) => <div key={k} className="row" style={{ alignItems: "center", gap: 8, marginBottom: 6 }} data-sup-part={k}><span style={{ width: 150 }} className="small">{labels[k]} <span className="muted">({weights[k]}%)</span></span>
            <div style={{ flex: 1, background: "var(--surface-2, #eef1f5)", borderRadius: 6, height: 10 }}><div style={{ width: `${x.parts[k] ?? 0}%`, height: 10, borderRadius: 6, background: x.parts[k] === null ? "transparent" : x.parts[k] >= 70 ? "#10b981" : x.parts[k] >= 50 ? "#f59e0b" : "#ef4444" }} /></div>
            <b className="num" style={{ width: 40, textAlign: "end" }}>{x.parts[k] ?? "—"}</b></div>)}
          <div className="small muted">السعر: 70 عند سعر بقية الموردين، كل 1% أرخص +5 وأغلى −5 · المرتجعات: كل 1% من المشتريات −10 · التسليم: نسبة الأوامر المستلمة في موعدها · ثبات الأسعار: كل 1% ارتفاع في الفترة −5 · الائتمان: 60 يوماً فأكثر درجة كاملة.</div></div></div>
        {x.products?.length > 0 && <div className="card"><div className="card-h"><h3>الأصناف المشتراة</h3></div><div className="table-wrap"><table className="tbl compact" data-sup-products><thead><tr><th>الصنف</th><th className="n">الكمية</th><th className="n">متوسط سعره</th><th className="n">متوسط غيره</th><th className="n">الفرق</th><th className="n">أول ← آخر</th></tr></thead><tbody>
          {x.products.map((p: any) => <tr key={p.productId}><td>{p.name}{p.suppliers > 1 && <span className="small muted"> · {p.suppliers} موردين</span>}</td><td className="n num">{p.qty}</td><td className="n num">{money(p.avg)}</td><td className="n num">{p.others === null ? "—" : money(p.others)}</td><td className={"n " + (p.vsOthers > 0 ? "neg-val" : p.vsOthers < 0 ? "pos-val" : "")}>{pct(p.vsOthers)}</td><td className="n small">{money(p.first)} ← {money(p.last)} <span className={p.drift > 0 ? "neg-val" : p.drift < 0 ? "pos-val" : "muted"}>{pct(p.drift)}</span></td></tr>)}
        </tbody></table></div></div>}
        {data.late.length > 0 && <div className="card"><div className="card-h"><h3>أوامر شراء تجاوزت موعدها ولم تُستلم</h3></div><div className="table-wrap"><table className="tbl compact" data-sup-late><thead><tr><th>الأمر</th><th>التاريخ</th><th>الموعد</th><th className="n">متأخر</th><th className="n">القيمة</th></tr></thead><tbody>
          {data.late.map((o: any) => <tr key={o.id}><td><Link to={`/doc/${o.id}`}>{o.number}</Link></td><td>{o.date}</td><td>{o.dueDate}</td><td className="n neg-val">{o.daysLate} يوم</td><td className="n num">{money(o.total)}</td></tr>)}</tbody></table></div></div>}
      </div>}
    </Modal>
  );
}

// ═══════════════════════════════ customers due to buy ═══════════════════════════════
const DUE_C: Record<string, string> = { DUE: "green", SOON: "blue", LATE: "amber", LOST: "red" };
const REG: Record<string, string> = { HIGH: "منتظم جداً", MEDIUM: "منتظم", LOW: "متقلب" };
export function CustomersDuePage() {
  const { can } = useCompanyContext();
  const toast = useToast();
  const [sp, setSp] = useSearchParams();
  const st = sp.get("s") || "";
  const [ahead, setAhead] = useState("7");
  const [text, setText] = useState("");
  const { data } = useFetch<any>(`/customers/due${q({ ahead })}`, [ahead]);
  const { run, busy } = useAction();
  const rows = useMemo(() => (data?.rows || []).filter((x: any) => (!st || x.status === st) && matches(x, text, ["name", "code"])), [data, st, text]);
  const S = useSorted<any>(rows);
  if (!data) return <Loading />;
  const T = data.totals;
  const pick = (s: string) => { const n = new URLSearchParams(sp); if (s && s !== st) n.set("s", s); else n.delete("s"); setSp(n, { replace: true }); };
  const task = (x: any) => run(async () => { await api("/tasks", { body: { title: `متابعة طلب ${x.name} (${data.statuses[x.status]})`, notes: `يشتري كل ${x.everyDays} يوماً تقريباً، آخر شراء ${x.lastDate}، متوسط طلبه ${money(x.avgValue)}.${x.usual?.length ? ` عادةً: ${x.usual.join("، ")}.` : ""}`, dueDate: today(), priority: x.status === "LATE" ? "HIGH" : "NORMAL", link: `/customers/${x.partnerId}` } }); toast("أُضيفت مهمة متابعة"); });
  const kpi = (s: string, n: number, sub: string) => <button key={s} className={"fc-kpi as-btn" + (st === s ? " on" : "") + (s === "LATE" || s === "LOST" ? (n ? " high" : "") : n ? " good" : "")} data-due-kpi={s} aria-pressed={st === s} onClick={() => pick(s)}><span>{data.statuses[s]}</span><b className="num">{n}</b><small>{sub}</small></button>;
  return (
    <div className="grid" data-due>
      <div className="card"><div className="card-b small muted">لكل عميل اشترى {data.minVisits} مرات فأكثر في آخر سنتين عادةٌ في الشراء: متوسط الأيام بين طلباته (الوسيط). من مرّ عليه أكثر من عادته يظهر هنا لتتواصل معه قبل أن يذهب لغيرك. العميل النقدي العام لا يدخل.</div></div>
      <div className="fc-kpis">
        {kpi("DUE", T.due, "مرّت عادته ولم يشترِ بعد")}{kpi("SOON", T.soon, `خلال ${ahead} أيام`)}{kpi("LATE", T.late, "تأخر أكثر من مرة ونصف عادته")}{kpi("LOST", T.lost, "أكثر من ثلاثة أضعاف عادته")}
        <div className="fc-kpi good"><span>طلبات متوقعة قريباً</span><b className="num" data-due-value>{money(T.dueValue)}</b><small>متوسط طلب من حان موعدهم ومن يقترب</small></div>
        <div className={"fc-kpi " + (T.atRisk ? "high" : "")}><span>مهدَّد بالضياع</span><b className="num">{money(T.atRisk)}</b><small>متوسط طلب المتأخرين والمنقطعين</small></div>
      </div>
      <div className="card"><div className="card-h"><h3>العملاء {st && <span className={`badge ${DUE_C[st]}`}>{data.statuses[st]} <button className="link-btn" aria-label="إلغاء التصفية" onClick={() => pick("")}>✕</button></span>} <span className="small muted">({rows.length})</span></h3>
        <div className="row"><Select aria-label="يقترب موعده خلال" value={ahead} onChange={(e: any) => setAhead(e.target.value)} style={{ maxWidth: 170 }}>{["3", "7", "14", "30"].map((d) => <option key={d} value={d}>يقترب خلال {d} أيام</option>)}</Select>
          <ExportBtn name="عملاء حان موعد شرائهم" sub={data.asOf} rows={() => S.sorted.map((x: any) => ({ العميل: x.name, الجوال: x.phone, الحالة: x.statusAr, "يشتري كل (يوم)": x.everyDays, "آخر شراء": x.lastDate, "منذ (يوم)": x.sinceDays, "الموعد المتوقع": x.nextDate, "متوسط الطلب": x.avgValue, "عدد مرات الشراء": x.visits, الانتظام: REG[x.regularity], "يشتري عادة": (x.usual || []).join("، ") }))} /></div></div>
        <div className="card-b"><SearchBox value={text} onChange={setText} placeholder="بحث باسم العميل" /></div>
        {!rows.length ? <Empty text={data.rows.length ? "لا عملاء بهذه التصفية" : "لا عميل منتظم حان موعده الآن"} /> : <div className="table-wrap"><table className="tbl compact" data-due-table><thead><tr>
          <Th k="name" s={S}>العميل</Th><th>الحالة</th><Th k="everyDays" s={S} n>عادته</Th><Th k="sinceDays" s={S} n>آخر شراء</Th><Th k="nextDate" s={S}>الموعد المتوقع</Th><Th k="avgValue" s={S} n>متوسط طلبه</Th><th>يشتري عادة</th><th /></tr></thead>
          <tbody>{S.sorted.map((x: any) => <tr key={x.partnerId} data-due-row={x.name}>
            <td style={{ minWidth: 160 }}><Link to={`/customers/${x.partnerId}`}><b>{x.name}</b></Link><div className="small muted">{x.visits} مرة شراء · {REG[x.regularity]}</div></td>
            <td><span className={`badge ${DUE_C[x.status]}`} data-due-status={x.status}>{x.statusAr}</span></td>
            <td className="n">كل {x.everyDays} يوم</td>
            <td className="n">قبل {x.sinceDays} يوم<div className="small muted">{x.lastDate}</div></td>
            <td>{x.nextDate}<div className={"small " + (x.daysLeft < 0 ? "neg-val" : "muted")}>{x.daysLeft < 0 ? `متأخر ${-x.daysLeft} يوم` : x.daysLeft === 0 ? "اليوم" : `بعد ${x.daysLeft} يوم`}</div></td>
            <td className="n num">{money(x.avgValue)}</td>
            <td className="small" style={{ minWidth: 150 }}>{(x.usual || []).join("، ") || "—"}</td>
            <td style={{ whiteSpace: "nowrap" }}>{x.phone ? <a className="btn sm" data-due-wa href={waLink(x.phone, x.message)} target="_blank" rel="noreferrer">📱 واتساب</a> : <span className="small muted">بلا جوال</span>}{can("dashboard.read") && <button className="btn sm ghost" data-due-task disabled={busy} onClick={() => task(x)}>＋ مهمة</button>}</td></tr>)}</tbody></table></div>}
      </div>
    </div>
  );
}

// ═══════════════════════════════ the staff cost forecast ═══════════════════════════════
const EV_IC: Record<string, string> = { RAISE: "💰", GOSI: "🏛", LIMITS: "🏛", EOSB_TIER: "⏳", CONTRACT_END: "📄", PROBATION: "🧪", LEAVES: "🚪", SCENARIO: "🧮" };
export function StaffForecastPage() {
  const start = today().slice(0, 7);
  const [f, setF] = useState<any>({ months: "12", raisePct: "", raiseFrom: start, hires: "", hireBasic: "", hireAllowances: "", hireFrom: start, hireLocal: "1" });
  const [applied, setApplied] = useState<any>({ months: "12" });
  const { data, error } = useFetch<any>(`/hr/cost-forecast${q(applied)}`, [JSON.stringify(applied)]);
  const S = useSorted<any>(data?.employees);
  const go = () => setApplied(Object.fromEntries(Object.entries(f).filter(([, v]) => v !== "" && v !== null)));
  const max = data ? Math.max(1, ...data.months.map((m: any) => m.total)) : 1;
  return (
    <div className="grid" data-sf>
      <div className="card"><div className="card-b">
        <p className="small muted" style={{ margin: 0 }}>تكلفة كل موظف على المنشأة شهراً بشهر: الراتب والبدلات بتعديلات الرواتب المجدولة، وحصة المنشأة في {IS_EG() ? "التأمينات الاجتماعية بحدود الأجر التأميني لكل سنة" : "التأمينات بنسب كل شهر (ومنها زيادة المعاشات السنوية في يوليو للمشتركين في النظام الجديد)"}، وما يُضاف لمخصصي نهاية الخدمة والإجازات. جرّب زيادة عامة أو تعيينات جديدة قبل أن تقررها.</p>
        <div className="form-grid" style={{ marginTop: 10 }}>
          <Field label="المدة"><Select data-sf-months value={f.months} onChange={(e: any) => setF({ ...f, months: e.target.value })}>{["6", "12", "18", "24"].map((m) => <option key={m} value={m}>{m} شهراً</option>)}</Select></Field>
          <Field label="زيادة عامة على الرواتب %"><NumInput data-sf-raise value={f.raisePct} placeholder="0" onChange={(e) => setF({ ...f, raisePct: e.target.value })} /></Field>
          <Field label="تسري الزيادة من شهر"><Input type="month" data-sf-raise-from value={f.raiseFrom} onChange={(e: any) => setF({ ...f, raiseFrom: e.target.value })} /></Field>
          <Field label="تعيينات جديدة (عدد)"><NumInput data-sf-hires value={f.hires} step={1} placeholder="0" onChange={(e) => setF({ ...f, hires: e.target.value })} /></Field>
          <Field label="الراتب الأساسي للموظف الجديد"><NumInput data-sf-hire-basic value={f.hireBasic} onChange={(e) => setF({ ...f, hireBasic: e.target.value })} /></Field>
          <Field label="بدلاته (سكن ونقل وغيرها)"><NumInput data-sf-hire-allow value={f.hireAllowances} onChange={(e) => setF({ ...f, hireAllowances: e.target.value })} /></Field>
          <Field label="يبدأ التعيين من شهر"><Input type="month" value={f.hireFrom} onChange={(e: any) => setF({ ...f, hireFrom: e.target.value })} /></Field>
          <Field label="جنسية المعيَّن"><Select value={f.hireLocal} onChange={(e: any) => setF({ ...f, hireLocal: e.target.value })}><option value="1">{IS_EG() ? "مصري" : "سعودي"}</option><option value="0">{IS_EG() ? "أجنبي" : "غير سعودي"}</option></Select></Field>
        </div>
        <div className="row" style={{ marginTop: 8 }}><button className="btn primary" data-sf-go onClick={go}>احسب التوقع</button><div className="grow" /><PrintBtn pdfName="توقع-تكلفة-الموظفين" /></div>
      </div></div>
      {error && <div className="alert err" data-sf-error>{String((error as any).message || error)}</div>}
      {!data ? (!error && <Loading />) : !data.employees.length ? <Empty text="لا موظفين نشطين — أضف الموظفين من الموارد البشرية" /> : <>
        <div className="fc-kpis" data-sf-kpis>
          <div className="fc-kpi"><span>إجمالي التكلفة المتوقعة</span><b className="num" data-sf-total>{money(data.totals.total)}</b><small>{data.from} إلى {data.to} ({data.months.length} شهراً)</small></div>
          <div className="fc-kpi"><span>أول شهر ← آخر شهر</span><b className="num">{money(data.totals.lastMonth)}</b><small>من {money(data.totals.firstMonth)} ({pct(data.totals.monthlyGrowthPct)})</small></div>
          <div className="fc-kpi"><span>حصة المنشأة في التأمينات</span><b className="num">{money(data.totals.insurance)}</b><small>رواتب وبدلات {money(data.totals.pay)}</small></div>
          <div className="fc-kpi"><span>المخصصات</span><b className="num">{money(data.totals.eosb + data.totals.leave)}</b><small>نهاية الخدمة {money(data.totals.eosb)} · الإجازات {money(data.totals.leave)}</small></div>
          {data.lastYear && <div className={"fc-kpi " + ((data.lastYear.changePct || 0) > 10 ? "high" : "")}><span>مقارنة بآخر سنة</span><b className="num">{pct(data.lastYear.changePct)}</b><small>متوسط الشهر {money(data.lastYear.monthlyPaid)} ← {money(data.lastYear.monthlyForecast)} (رواتب + تأمينات، {data.lastYear.runs} مسير)</small></div>}
        </div>
        <div className="grid c2">
          <div className="card"><div className="card-h"><h3>شهراً بشهر</h3><ExportBtn name="توقع تكلفة الموظفين" sub={`${data.from} إلى ${data.to}`} rows={() => data.months.map((m: any) => ({ الشهر: m.period, الموظفون: m.headcount, "الرواتب والبدلات": m.pay, التأمينات: m.insurance, "نهاية الخدمة": m.eosb, الإجازات: m.leave, الإجمالي: m.total }))} /></div>
            <div className="table-wrap"><table className="tbl compact" data-sf-months-table><thead><tr><th>الشهر</th><th className="n">موظفون</th><th className="n">الرواتب</th><th className="n">التأمينات</th><th className="n">نهاية الخدمة</th><th className="n">الإجازات</th><th className="n">الإجمالي</th><th style={{ width: 90 }} /></tr></thead><tbody>
              {data.months.map((m: any) => <tr key={m.period}><td>{m.period}</td><td className="n">{m.headcount}</td><td className="n num">{money(m.pay)}</td><td className="n num">{money(m.insurance)}</td><td className="n num">{money(m.eosb)}</td><td className="n num">{money(m.leave)}</td><td className="n num"><b>{money(m.total)}</b></td><td><div style={{ height: 8, borderRadius: 4, background: "var(--primary)", width: `${(m.total / max) * 100}%` }} /></td></tr>)}
              <tr style={{ fontWeight: 700 }}><td>الإجمالي</td><td /><td className="n num">{money(data.totals.pay)}</td><td className="n num">{money(data.totals.insurance)}</td><td className="n num">{money(data.totals.eosb)}</td><td className="n num">{money(data.totals.leave)}</td><td className="n num">{money(data.totals.total)}</td><td /></tr>
            </tbody></table></div></div>
          <div className="card"><div className="card-h"><h3>ما يغيّر التكلفة</h3></div><div className="card-b">
            {!data.events.length ? <Empty text="لا أحداث مجدولة في هذه الفترة" /> : <ul style={{ margin: 0, paddingInlineStart: 18, display: "grid", gap: 6 }} data-sf-events>{data.events.map((e: any, i: number) => <li key={i} data-sf-event={e.kind}><span aria-hidden>{EV_IC[e.kind] || "•"}</span> <b>{e.period}</b> — {e.text}</li>)}</ul>}
            <p className="small muted">مخصص نهاية الخدمة يُرفع كل شهر إلى المستحق بآخر راتب، فزيادة الراتب ترفع مخصص كل سنوات الخدمة السابقة في شهرها. التوقع لا يشمل الإضافي والمكافآت غير المجدولة.</p></div></div>
        </div>
        <div className="card"><div className="card-h"><h3>حسب الموظف</h3></div><div className="table-wrap"><table className="tbl compact" data-sf-emps><thead><tr><Th k="name" s={S}>الموظف</Th><Th k="pay" s={S} n>الرواتب</Th><Th k="insurance" s={S} n>التأمينات</Th><Th k="eosb" s={S} n>نهاية الخدمة</Th><Th k="leave" s={S} n>الإجازات</Th><Th k="total" s={S} n>الإجمالي</Th><Th k="last" s={S} n>تكلفة آخر شهر</Th></tr></thead><tbody>
          {S.sorted.map((e: any) => <tr key={e.code}><td>{e.employeeId ? <Link to={`/hr/employees/${e.employeeId}`}>{e.name}</Link> : <span>{e.name} <span className="badge blue">افتراض</span></span>}<div className="small muted">{e.code}</div></td><td className="n num">{money(e.pay)}</td><td className="n num">{money(e.insurance)}</td><td className="n num">{money(e.eosb)}</td><td className="n num">{money(e.leave)}</td><td className="n num"><b>{money(e.total)}</b></td><td className="n num">{money(e.last)}</td></tr>)}
        </tbody></table></div></div>
      </>}
    </div>
  );
}
