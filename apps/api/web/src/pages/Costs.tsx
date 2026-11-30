/**
 * 3.69.0 — what every stocked item costs and what it leaves: cost (the average in stock, else the last purchase),
 * the price before tax, the margin against the establishment's target, the rise of the last purchase over the one
 * before it, what was actually sold under cost, and the price that would give the target margin — applied to many at once.
 */
import React, { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api, q, useFetch, useAction, useCompanyContext, useToast, Modal, Field, NumInput, Select, money, Loading, Empty, DateRange, ExportBtn, PrintBtn, SearchBox, today, confirmDlg, matches, useSorted, Th, addMonths } from "../lib";
import { nn } from "./Round368";

const FLAGS: Record<string, [string, string, string]> = {
  BELOW_COST: ["red", "سعره أقل من تكلفته", "السعر قبل الضريبة دون التكلفة"], SOLD_BELOW: ["red", "بيع بأقل من تكلفته", "سطور بيع فعلية خرجت دون تكلفتها في الفترة"], LOW_MARGIN: ["amber", "هامشه دون المستهدف", "الهامش أقل من الهامش المستهدف"],
  COST_UP: ["amber", "ارتفعت تكلفته", "آخر شراء أغلى من الذي قبله"], NO_COST: ["gray", "بلا تكلفة", "لم يُشترَ ولم يُدخل له سعر شراء"], NO_PRICE: ["gray", "بلا سعر بيع", "سعر البيع صفر"],
};
const COST_FROM: Record<string, string> = { AVG: "متوسط المخزون", LAST: "آخر شراء", CARD: "سعر الشراء في البطاقة", NONE: "—" };
const u4 = (v: any) => (v === null || v === undefined ? "—" : Number(v).toLocaleString("en", { minimumFractionDigits: 2, maximumFractionDigits: 4 }));

export function CostsPage() {
  const { can } = useCompanyContext();
  const toast = useToast();
  const [sp, setSp] = useSearchParams();
  const flag = sp.get("f") || "";
  const [r, setR] = useState({ from: addMonths(today(), -3), to: today() });
  const [categoryId, setCategoryId] = useState("");
  const [text, setText] = useState("");
  const [sel, setSel] = useState<Record<string, boolean>>({});
  const [hist, setHist] = useState<any>(null);
  const [settings, setSettings] = useState(false);
  const cats = useFetch<any[]>("/categories");
  const { data, reload } = useFetch<any>(`/costs${q({ ...r, categoryId: categoryId || undefined })}`, [r.from, r.to, categoryId]);
  const { run, busy } = useAction();
  const rows = useMemo(() => (data?.rows || []).filter((x: any) => (!flag || x.flags.includes(flag)) && matches(x, text, ["name", "sku", "category"])), [data, flag, text]);
  const S = useSorted<any>(rows);
  if (!data) return <Loading />;
  const T = data.totals, set = data.settings, W = can("products.write");
  const pick = (f: string) => { const n = new URLSearchParams(sp); if (f && f !== flag) n.set("f", f); else n.delete("f"); setSp(n, { replace: true }); setSel({}); };
  const chosen = rows.filter((x: any) => sel[x.id] && x.suggestShown !== null && x.suggestShown > 0);
  const apply = () => confirmDlg(`تغيير سعر بيع ${chosen.length} صنفاً إلى السعر المقترح؟ يُسجَّل التغيير في سجل التدقيق.`) && run(async () => { const res = await api("/costs/prices", { body: { items: chosen.map((x: any) => ({ productId: x.id, price: x.suggestShown })) } }); toast(`عُدّل سعر ${res.updated} صنفاً`); setSel({}); reload(); });
  // only an item whose price is under what the target margin asks for is offered: «select all» never marks a healthy item down
  const canPick = (x: any) => W && x.suggestShown !== null && x.suggestShown > 0 && x.suggestShown > x.priceShown + 0.00005;
  const card = (k: string, n: number, extra?: string) => <button key={k} className={"fc-kpi as-btn" + (FLAGS[k][0] === "red" && n ? " high" : "") + (flag === k ? " on" : "")} data-cost-flag={k} aria-pressed={flag === k} title={FLAGS[k][2]} onClick={() => pick(k)}><span>{FLAGS[k][1]}</span><b className="num">{n}</b><small>{extra || FLAGS[k][2]}</small></button>;
  return (
    <div className="grid" data-costs>
      <div className="toolbar"><DateRange from={r.from} to={r.to} onChange={(from, to) => setR({ from, to })} />
        {(cats.data || []).length > 0 && <Select aria-label="التصنيف" value={categoryId} onChange={(e: any) => setCategoryId(e.target.value)} style={{ maxWidth: 190 }}><option value="">كل التصنيفات</option>{(cats.data || []).map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>}
        <div className="grow" />{can("settings.write") && <button className="btn sm" data-cost-settings onClick={() => setSettings(true)}>⚙ الهامش المستهدف {set.targetMarginPct}%</button>}<PrintBtn pdfName="تكاليف-وهوامش-الأصناف" /></div>
      <div className="fc-kpis" data-cost-kpis>
        <div className="fc-kpi good"><span>ربح الأصناف المخزنية في الفترة</span><b className="num" data-cost-profit>{money(T.soldProfit)}</b><small>مبيعات {money(T.soldNet)} − تكلفتها {money(T.soldCost)}{T.soldMarginPct !== null ? ` · هامش ${T.soldMarginPct}%` : ""}</small></div>
        {card("BELOW_COST", T.belowCost)}{card("SOLD_BELOW", T.soldBelow, T.belowLoss ? `الخسارة ${money(T.belowLoss)}` : undefined)}{card("LOW_MARGIN", T.lowMargin, `المستهدف ${set.targetMarginPct}%`)}{card("COST_UP", T.costUp, `${set.risePct}% فأكثر عن الشراء السابق`)}{T.noCost > 0 && card("NO_COST", T.noCost)}
      </div>
      <div className="card">
        <div className="card-h"><h3>الأصناف {flag && <span className={`badge ${FLAGS[flag]?.[0] || "gray"}`}>{FLAGS[flag]?.[1]} <button className="link-btn" aria-label="إلغاء التصفية" onClick={() => pick("")}>✕</button></span>} <span className="small muted">({rows.length} من {T.items})</span></h3>
          <div className="row">{chosen.length > 0 && <button className="btn sm primary" data-cost-apply disabled={busy} onClick={apply}>تطبيق السعر المقترح على {chosen.length}</button>}
            <ExportBtn name="تكاليف وهوامش الأصناف" sub={`${r.from} إلى ${r.to}`} rows={() => S.sorted.map((x: any) => ({ الرمز: x.sku, الصنف: x.name, التصنيف: x.category, الرصيد: x.stockQty, التكلفة: x.cost, "مصدر التكلفة": COST_FROM[x.costFrom], "آخر شراء": x.lastCost, "الشراء السابق": x.prevCost, "ارتفاع %": x.risePct, "السعر قبل الضريبة": x.price, "الهامش %": x.marginPct, "السعر المقترح": x.suggestShown, "مباع (كمية)": x.soldQty, "مباع (قيمة)": x.soldNet, "ربحه": x.soldProfit, "هامش المباع %": x.soldMarginPct, "بيع دون التكلفة (مرات)": x.belowLines, "خسارته": x.belowLoss, ملاحظات: x.flags.map((f: string) => FLAGS[f]?.[1]).join("، ") }))} /></div></div>
        <div className="card-b"><div className="toolbar"><SearchBox value={text} onChange={setText} placeholder="بحث بالاسم أو الرمز" /><span className="small muted">التكلفة: متوسط المخزون، وإن نفد فآخر شراء. السعر المقترح = التكلفة ÷ (1 − الهامش المستهدف){set.pricesIncludeVat ? "، معروضاً شاملاً الضريبة كما في بطاقة الصنف" : ""}.</span></div></div>
        {!rows.length ? <Empty text={T.items ? "لا أصناف بهذه التصفية" : "لا أصناف مخزنية — أضف الأصناف وسجّل مشترياتها"} /> : <div className="table-wrap"><table className="tbl compact" data-costs-table><thead><tr>
          {W && <th style={{ width: 34 }}><input type="checkbox" aria-label="اختيار الكل" checked={rows.some(canPick) && rows.filter(canPick).every((x: any) => sel[x.id])} onChange={(e) => { const m: any = {}; if (e.target.checked) for (const x of rows) if (canPick(x)) m[x.id] = true; setSel(m); }} /></th>}
          <Th k="name" s={S}>الصنف</Th><Th k="stockQty" s={S} n>الرصيد</Th><Th k="cost" s={S} n>التكلفة</Th><Th k="risePct" s={S} n>آخر شراء</Th><Th k="price" s={S} n>السعر قبل الضريبة</Th><Th k="marginPct" s={S} n>الهامش</Th><Th k="suggestShown" s={S} n>السعر المقترح</Th><Th k="soldNet" s={S} n>مباع في الفترة</Th><Th k="soldProfit" s={S} n>ربحه</Th><th>ملاحظات</th></tr></thead>
          <tbody>{S.sorted.map((x: any) => <tr key={x.id} data-cost-row={x.sku}>
            {W && <td>{canPick(x) && <input type="checkbox" aria-label={`اختيار ${x.name}`} data-cost-pick checked={!!sel[x.id]} onChange={(e) => setSel({ ...sel, [x.id]: e.target.checked })} />}</td>}
            <td style={{ minWidth: 170 }}><button className="link-btn" data-cost-open onClick={() => setHist(x)}><b>{x.name}</b></button><div className="small muted">{x.sku}{x.category ? ` · ${x.category}` : ""}</div></td>
            <td className="n">{nn(x.stockQty)} <span className="small muted">{x.unit}</span></td>
            <td className="n" title={COST_FROM[x.costFrom]}><b>{u4(x.cost)}</b><div className="small muted">{COST_FROM[x.costFrom]}</div></td>
            <td className="n">{u4(x.lastCost)}{x.risePct !== null && <div className={"small " + (x.risePct >= set.risePct ? "neg-val" : x.risePct < 0 ? "pos-val" : "muted")}>{x.risePct > 0 ? "▲" : x.risePct < 0 ? "▼" : "="} {Math.abs(x.risePct)}%</div>}</td>
            <td className="n">{x.price > 0 ? u4(x.price) : "—"}{set.pricesIncludeVat && x.taxed && x.price > 0 && <div className="small muted">البطاقة {u4(x.priceShown)}</div>}</td>
            <td className="n"><b className={"num " + (x.marginPct === null ? "" : x.marginPct < 0 ? "neg-val" : x.marginPct >= set.targetMarginPct ? "pos-val" : "")} data-cost-margin>{x.marginPct === null ? "—" : `${x.marginPct}%`}</b></td>
            <td className="n">{x.suggestShown === null ? "—" : <span className={"num" + (canPick(x) ? "" : " muted")}>{u4(x.suggestShown)}</span>}</td>
            <td className="n">{x.soldQty ? <>{money(x.soldNet)}<div className="small muted">{nn(x.soldQty)} {x.unit}</div></> : <span className="muted">—</span>}</td>
            <td className="n">{x.soldQty ? <><span className={"num" + (x.soldProfit < 0 ? " neg-val" : "")}>{money(x.soldProfit)}</span>{x.soldMarginPct !== null && <div className="small muted num">{x.soldMarginPct}%</div>}</> : ""}</td>
            <td style={{ minWidth: 150 }}><div className="pill-row">{x.flags.map((f: string) => <span key={f} className={`badge ${FLAGS[f]?.[0] || "gray"}`} title={FLAGS[f]?.[2]}>{FLAGS[f]?.[1] || f}{f === "SOLD_BELOW" ? ` (${x.belowLines})` : ""}</span>)}</div></td></tr>)}</tbody></table></div>}
      </div>
      {hist && <HistoryModal item={hist} onClose={() => setHist(null)} />}
      {settings && <SettingsModal set={set} onClose={(ok) => { setSettings(false); if (ok) reload(); }} />}
    </div>
  );
}
function HistoryModal({ item, onClose }: { item: any; onClose: () => void }) {
  const { data } = useFetch<any>(`/costs/items/${item.id}`, [item.id]);
  const top = data ? Math.max(0.0001, ...data.months.flatMap((m: any) => [m.buyUnit || 0, m.sellUnit || 0])) : 1;
  return (
    <Modal wide title={<>{item.name} <span className="small muted num">{item.sku}</span></>} onClose={onClose} footer={<><Link className="btn" to={`/products?q=${encodeURIComponent(item.sku)}`}>بطاقة الصنف</Link><div className="grow" /><button className="btn" onClick={onClose}>إغلاق</button></>}>
      {!data ? <Loading /> : <div data-cost-history>
        <div className="small muted">سعر الشراء وسعر البيع للوحدة (قبل الضريبة) شهراً بشهر — آخر 12 شهراً</div>
        <div className="row" style={{ alignItems: "flex-end", gap: 6, height: 150, margin: "8px 0 4px" }}>{data.months.map((m: any) => <div key={m.month} style={{ flex: 1, minWidth: 0, textAlign: "center" }} title={`${m.month}: شراء ${u4(m.buyUnit)} · بيع ${u4(m.sellUnit)}`}>
          <div className="row" style={{ alignItems: "flex-end", justifyContent: "center", gap: 2, height: 120 }}><div style={{ width: "38%", height: `${Math.round(((m.buyUnit || 0) / top) * 100)}%`, background: "#d97706", borderRadius: "4px 4px 0 0" }} /><div style={{ width: "38%", height: `${Math.round(((m.sellUnit || 0) / top) * 100)}%`, background: "var(--primary)", borderRadius: "4px 4px 0 0" }} /></div><div className="small muted num">{m.month.slice(5)}</div></div>)}</div>
        <div className="small"><span style={{ color: "#d97706" }}>■</span> الشراء · <span style={{ color: "var(--primary)" }}>■</span> البيع</div>
        <div className="table-wrap mt"><table className="tbl compact"><thead><tr><th>الشهر</th><th className="n">اشتُري</th><th className="n">سعر الشراء</th><th className="n">بيع</th><th className="n">سعر البيع</th><th className="n">تكلفة المباع</th><th className="n">الهامش</th></tr></thead>
          <tbody>{data.months.filter((m: any) => m.boughtQty || m.soldQty).map((m: any) => <tr key={m.month}><td>{m.month}</td><td className="n">{m.boughtQty ? nn(m.boughtQty) : ""}</td><td className="n">{m.buyUnit === null ? "" : u4(m.buyUnit)}</td><td className="n">{m.soldQty ? nn(m.soldQty) : ""}</td><td className="n">{m.sellUnit === null ? "" : u4(m.sellUnit)}</td><td className="n">{m.costUnit === null ? "" : u4(m.costUnit)}</td><td className="n">{m.marginPct === null ? "" : <b className={"num" + (m.marginPct < 0 ? " neg-val" : "")}>{m.marginPct}%</b>}</td></tr>)}</tbody></table></div>
        {data.purchases.length > 0 && <><h4 className="mt">آخر المشتريات</h4><div className="table-wrap"><table className="tbl compact"><thead><tr><th>الفاتورة</th><th>التاريخ</th><th>المورد</th><th className="n">الكمية</th><th className="n">سعر الوحدة</th></tr></thead>
          <tbody>{data.purchases.map((p: any, i: number) => <tr key={i}><td><Link to={`/doc/${p.id}`}>{p.number}</Link></td><td className="small">{p.date}</td><td>{p.supplier}</td><td className="n">{nn(p.qty)}</td><td className="n">{u4(p.unit)}</td></tr>)}</tbody></table></div></>}
      </div>}
    </Modal>
  );
}
function SettingsModal({ set, onClose }: { set: any; onClose: (ok?: boolean) => void }) {
  const [f, setF] = useState<any>({ targetMarginPct: set.targetMarginPct, risePct: set.risePct });
  const { run, busy } = useAction();
  return <Modal narrow title="التكاليف والهوامش" onClose={() => onClose()} footer={<><div className="grow" /><button className="btn" onClick={() => onClose()}>إلغاء</button><button className="btn primary" data-cost-settings-save disabled={busy} onClick={() => run(async () => { await api("/costs/settings", { method: "PUT", body: f }); onClose(true); }, "حُفظ")}>حفظ</button></>}>
    <div className="form-grid" style={{ gridTemplateColumns: "1fr" }}>
      <Field label="الهامش المستهدف %" hint="ما دونه «هامش دون المستهدف»، ومنه يُحسب السعر المقترح: التكلفة ÷ (1 − الهامش)"><NumInput data-cost-target autoFocus value={f.targetMarginPct} onChange={(e: any) => setF({ ...f, targetMarginPct: e.target.value })} /></Field>
      <Field label="نبّهني إذا ارتفعت تكلفة الشراء %" hint="آخر شراء مقارناً بالذي قبله"><NumInput value={f.risePct} onChange={(e: any) => setF({ ...f, risePct: e.target.value })} /></Field>
    </div>
  </Modal>;
}
