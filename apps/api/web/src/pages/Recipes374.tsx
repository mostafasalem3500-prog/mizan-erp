/**
 * 3.74.0 — the recipes page's new tabs: entering many recipes at once from Excel (upload or paste, preview, save) and
 * the impact of an ingredient's price on every dish that uses it.
 */
import React, { useState } from "react";
import { api, useFetch, useAction, useToast, Field, NumInput, Picker, productFetcherFor, money, Money, Loading, Empty, ExportBtn } from "../lib";

const HEAD: Record<string, string> = { "الصنف": "dish", "الطبق": "dish", "dish": "dish", "المكون": "component", "المكوّن": "component", "component": "component", "الكمية": "qty", "qty": "qty",
  "الوحدة": "unit", "unit": "unit", "الهالك": "wastePct", "الهالك %": "wastePct", "waste": "wastePct", "عدد الحصص": "portions", "الحصص": "portions", "portions": "portions", "ناتج الطبخة": "outputQty", "الناتج": "outputQty", "output": "outputQty" };
const COLS = ["الصنف", "المكوّن", "الكمية", "الوحدة", "الهالك %", "عدد الحصص", "ناتج الطبخة"];
const keyOf = (h: string) => HEAD[String(h || "").replace(/\(.*\)/, "").trim()] || HEAD[String(h || "").trim().toLowerCase()] || null;
function toRows(aoa: any[][]) {
  if (!aoa.length) return [];
  const keys = aoa[0].map((h: any) => keyOf(String(h)));
  const hasHead = keys.filter(Boolean).length >= 3;
  const map = hasHead ? keys : ["dish", "component", "qty", "unit", "wastePct", "portions", "outputQty"];
  return aoa.slice(hasHead ? 1 : 0).filter((r) => r.some((c: any) => String(c ?? "").trim() !== "")).map((r) => Object.fromEntries(map.map((k: any, i: number) => [k, r[i]]).filter(([k]) => k)));
}
export function RecipeImport({ onDone }: { onDone: () => void }) {
  const toast = useToast();
  const [rows, setRows] = useState<any[]>([]);
  const [paste, setPaste] = useState("");
  const [res, setRes] = useState<any>(null);
  const { run, busy } = useAction();
  const load = (r: any[]) => { setRows(r); setRes(null); };
  const file = async (f: File) => { const { readSheet } = await import("../shared/sheet"); load(toRows(await readSheet(f))); };
  const template = async () => { const { writeSheet } = await import("../shared/sheet"); await writeSheet([
    { "الصنف": "شاورما دجاج", "المكوّن": "صدر دجاج", "الكمية": 150, "الوحدة": "جم", "الهالك %": 5, "عدد الحصص": 1, "ناتج الطبخة": "" },
    { "الصنف": "شاورما دجاج", "المكوّن": "خبز صاج", "الكمية": 1, "الوحدة": "", "الهالك %": 0, "عدد الحصص": "", "ناتج الطبخة": "" },
    { "الصنف": "كبسة لحم (قدر 20 حصة)", "المكوّن": "لحم غنم", "الكمية": 4, "الوحدة": "كجم", "الهالك %": 10, "عدد الحصص": 20, "ناتج الطبخة": "" },
    { "الصنف": "صوص ثوم", "المكوّن": "ثوم", "الكمية": 500, "الوحدة": "جم", "الهالك %": 3, "عدد الحصص": "", "ناتج الطبخة": 2 }], "قالب-الخلطات"); };
  const send = (dryRun: boolean) => run(async () => { const r = await api("/recipes/import", { body: { rows, dryRun } }); setRes(r); if (!dryRun && r.ok) { toast(`حُفظت ${r.saved.length} وصفة`); onDone(); } });
  return (
    <div className="grid" data-recipe-import>
      <div className="card"><div className="card-h"><h3>إدخال الخلطات دفعة واحدة</h3><button className="btn sm" data-import-template onClick={template}>⬇ قالب Excel</button></div><div className="card-b">
        <p className="small muted" style={{ marginTop: 0 }}>سطر لكل مكوّن: <b>الصنف</b> (رمزه أو اسمه)، <b>المكوّن</b>، <b>الكمية</b>، <b>الوحدة</b> (جم، كجم، مل، لتر، أو عبوة الصنف — فارغة = وحدة الصنف)، <b>الهالك %</b>، و<b>عدد الحصص</b> إن كانت الكميات لقدر كامل. للتحضيرة (صنف مخزني) اكتب <b>ناتج الطبخة</b>. كل صنف في الملف تُستبدل وصفته بالكامل، ولا يُحفظ شيء حتى تصح كل السطور.</p>
        <div className="row" style={{ gap: 10, flexWrap: "wrap", alignItems: "flex-start" }}>
          <label className="btn">📂 اختر ملف Excel أو CSV<input type="file" accept=".xlsx,.csv" hidden data-import-file onChange={(e) => { const f = e.target.files?.[0]; if (f) file(f); e.target.value = ""; }} /></label>
          <div style={{ flex: 1, minWidth: 260 }}><textarea className="input" rows={4} value={paste} data-import-paste placeholder={"أو الصق هنا من Excel مباشرة (مع سطر العناوين أو بدونه بالترتيب: " + COLS.join("، ") + ")"} onChange={(e) => setPaste(e.target.value)} />
            <button className="btn sm mt" disabled={!paste.trim()} data-import-parse onClick={() => load(toRows(paste.trim().split(/\r?\n/).map((l) => l.split("\t"))))}>قراءة الملصق</button></div>
        </div>
        {rows.length > 0 && <div className="row mt" style={{ gap: 8 }}><span className="small">{rows.length} سطر لـ{new Set(rows.map((r) => String(r.dish || "").trim())).size} صنف</span>
          <button className="btn" disabled={busy} data-import-preview onClick={() => send(true)}>معاينة</button>
          <button className="btn primary" disabled={busy || !(res?.ok && res?.dryRun)} data-import-save onClick={() => send(false)}>حفظ الكل</button></div>}
      </div></div>
      {res && !res.ok && <div className="card"><div className="card-h"><h3>⚠ أخطاء — لم يُحفظ شيء ({res.errors.length})</h3></div><div className="table-wrap"><table className="tbl compact" data-import-errors><thead><tr><th className="n">السطر</th><th>المشكلة</th></tr></thead><tbody>{res.errors.map((e: any, i: number) => <tr key={i}><td className="n">{e.row}</td><td>{e.message}</td></tr>)}</tbody></table></div></div>}
      {res?.ok && <div className="card"><div className="card-h"><h3>{res.dryRun ? "المعاينة — لم يُحفظ بعد" : "حُفظت"} ({res.saved.length})</h3></div><div className="table-wrap"><table className="tbl compact" data-import-result><thead><tr><th>الصنف</th><th>النوع</th><th className="n">المكونات</th><th className="n">التكلفة</th></tr></thead><tbody>{res.saved.map((d: any) => <tr key={d.productId}><td>{d.name}</td><td>{d.isPrep ? "تحضيرة" : "طبق"}</td><td className="n">{d.lines}</td><td className="n"><Money v={d.cost} /></td></tr>)}</tbody></table></div></div>}
      {rows.length > 0 && !res && <div className="card"><div className="card-h"><h3>ما قُرئ ({rows.length} سطر)</h3></div><div className="table-wrap"><table className="tbl compact" data-import-rows><thead><tr>{COLS.map((c) => <th key={c}>{c}</th>)}</tr></thead><tbody>{rows.slice(0, 200).map((r, i) => <tr key={i}>{["dish", "component", "qty", "unit", "wastePct", "portions", "outputQty"].map((k) => <td key={k}>{String(r[k] ?? "")}</td>)}</tr>)}</tbody></table></div></div>}
    </div>
  );
}

export function IngredientImpact() {
  const [comp, setComp] = useState<any>(null);
  const [pct, setPct] = useState<any>(10);
  const { data, loading } = useFetch<any>(comp ? `/recipes/impact?componentId=${comp.id}&pct=${Number(pct) || 0}` : null, [comp?.id, pct]);
  return (
    <div className="grid" data-recipe-impact>
      <div className="card"><div className="card-b"><p className="small muted" style={{ marginTop: 0 }}>اختر مكوّناً واكتب نسبة تغيّر سعره: تظهر كل الأطباق والتحضيرات التي تستخدمه (ولو عبر تحضيرة)، وتكلفتها قبل وبعد، ونسبة تكلفة الطعام، وأثر ذلك على مبيعات آخر 30 يوماً، والسعر الذي يحفظ نسبة الهامش نفسها.</p>
        <div className="row" style={{ gap: 10, alignItems: "flex-end", flexWrap: "wrap" }}>
          <div style={{ minWidth: 260, flex: 1 }}><Field label="المكوّن"><Picker value={comp} onChange={setComp} fetcher={productFetcherFor("component")} label={(p: any) => `${p.sku || ""} ${p.name}`} placeholder="ابحث عن المكوّن" /></Field></div>
          <Field label="تغيّر سعره %" hint="−10 لانخفاض 10%"><NumInput style={{ width: 110 }} value={pct} onChange={(e: any) => setPct(e.target.value)} data-impact-pct /></Field></div></div></div>
      {!comp ? <Empty text="اختر مكوّناً" /> : loading && !data ? <Loading /> : data && <>
        <div className="fc-kpis"><div className="fc-kpi"><span>{data.component.name}</span><b className="num">{money(data.component.cost)} ← {money(data.component.costAfter)}</b><small>لكل {data.component.unit}</small></div>
          <div className="fc-kpi"><span>يدخل في</span><b className="num">{data.totals.items}</b><small>منها {data.totals.dishes} طبق</small></div>
          <div className={"fc-kpi " + (data.totals.monthImpact > 0 ? "high" : data.totals.monthImpact < 0 ? "good" : "")}><span>الأثر على مبيعات 30 يوماً</span><b className="num" data-impact-month>{money(data.totals.monthImpact)}</b><small>زيادة التكلفة × الكميات المباعة</small></div></div>
        <div className="card"><div className="card-h"><h3>الأطباق والتحضيرات</h3><ExportBtn name={`أثر سعر ${data.component.name}`} rows={() => data.rows.map((r: any) => ({ الصنف: r.name, النوع: r.isPrep ? "تحضيرة" : "طبق", "التكلفة الآن": r.costNow, "التكلفة بعد": r.costAfter, "حصة المكوّن من التكلفة %": r.sharePct, "تكلفة الطعام الآن %": r.foodCostNow, "بعد %": r.foodCostAfter, "المباع 30 يوماً": r.soldMonth, "الأثر": r.monthImpact, "السعر لحفظ الهامش": r.priceToKeepMargin }))} /></div>
          {!data.rows.length ? <Empty text="لا وصفة تستخدم هذا المكوّن" /> : <div className="table-wrap"><table className="tbl compact" data-impact-table><thead><tr><th>الصنف</th><th className="n">حصة المكوّن</th><th className="n">التكلفة الآن</th><th className="n">بعد</th><th className="n">تكلفة الطعام</th><th className="n">المباع 30 يوماً</th><th className="n">الأثر</th><th className="n">السعر لحفظ الهامش</th></tr></thead>
            <tbody>{data.rows.map((r: any) => <tr key={r.productId} data-impact-row={r.name}><td><b>{r.name}</b> {r.isPrep && <span className="badge teal">تحضيرة</span>}</td><td className="n">{r.sharePct === null ? "—" : `${r.sharePct}%`}</td><td className="n"><Money v={r.costNow} /></td><td className="n"><Money v={r.costAfter} /></td>
              <td className="n">{r.foodCostNow === null ? "—" : `${r.foodCostNow}% ← ${r.foodCostAfter}%`}</td><td className="n">{r.isPrep ? "—" : r.soldMonth}</td><td className="n"><Money v={r.monthImpact} /></td><td className="n">{r.priceToKeepMargin === null ? "—" : <Money v={r.priceToKeepMargin} />}</td></tr>)}</tbody></table></div>}</div>
      </>}
    </div>
  );
}
