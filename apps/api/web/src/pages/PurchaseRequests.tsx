/**
 * 3.70.0 — purchase requisitions: ask, approve, request quotations from several suppliers, compare their prices in one
 * sheet, and award (the whole request to one supplier, or each line to the cheapest) — the award raises the purchase orders.
 */
import React, { useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api, q, useFetch, useAction, useCompanyContext, useToast, Modal, Field, Input, Select, NumInput, Picker, partnerFetcher, productFetcherFor, money, Loading, Empty, ExportBtn, PrintBtn, today, confirmDlg, useNewParam, SearchBox, matches, useSorted, Th } from "../lib";
import { nn, Fact } from "./Round368";

const TONE: Record<string, string> = { DRAFT: "gray", SUBMITTED: "amber", APPROVED: "blue", REJECTED: "red", RFQ: "teal", ORDERED: "green", CANCELLED: "gray" };
const PRI_TONE: Record<string, string> = { LOW: "gray", NORMAL: "blue", HIGH: "amber", URGENT: "red" };
const n0 = (v: any) => Number(v || 0);

export function PurchaseRequestsPage() {
  const nav = useNavigate();
  const [status, setStatus] = useState("");
  const [mine, setMine] = useState(false);
  const [text, setText] = useState("");
  const { data } = useFetch<any>(`/purchase-requests${q({ status: status || undefined, mine: mine ? "1" : undefined })}`, [status, mine]);
  const [add, setAdd] = useState(false);
  useNewParam(() => setAdd(true));
  const rows = useMemo(() => (data?.rows || []).filter((x: any) => matches(x, text, ["number", "requestedBy", "department"])), [data, text]);
  const S = useSorted<any>(rows);
  if (!data) return <Loading />;
  const K = data.counts;
  const card = (k: string, label: string, n: number, tone = "") => <button key={k} className={"fc-kpi as-btn " + tone + (status === k ? " on" : "")} data-prq-filter={k} onClick={() => setStatus(status === k ? "" : k)}><span>{label}</span><b className="num">{n}</b></button>;
  return (
    <div className="grid" data-prq>
      <div className="toolbar"><label className="row small"><input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} /> طلباتي فقط</label><div className="grow" /><button className="btn primary" data-prq-new onClick={() => setAdd(true)}>＋ طلب شراء</button></div>
      <div className="fc-kpis">{card("SUBMITTED", "بانتظار الاعتماد", K.submitted, K.submitted ? "high" : "")}{card("APPROVED", "معتمدة — تحتاج عروض أسعار", K.approved)}{card("RFQ", "بانتظار المقارنة والترسية", K.rfq)}{card("ORDERED", "صدر أمر شرائها", K.ordered, "good")}<div className={"fc-kpi" + (K.late ? " high" : "")}><span>تجاوزت تاريخ الحاجة</span><b className="num">{K.late}</b></div></div>
      <div className="card"><div className="card-h"><h3>طلبات الشراء {status && <span className="badge gray">{data.statuses[status]} <button className="link-btn" aria-label="إلغاء التصفية" onClick={() => setStatus("")}>✕</button></span>}</h3><ExportBtn name="طلبات الشراء" rows={() => S.sorted.map((x: any) => ({ الرقم: x.number, التاريخ: x.date, "مطلوب قبل": x.neededBy || "", الطالب: x.requestedBy, القسم: x.department || "", الأصناف: x.items, التقدير: x.estimate, العروض: x.quotes, الحالة: x.statusName }))} /></div>
        <div className="card-b"><div className="toolbar"><SearchBox value={text} onChange={setText} placeholder="بحث بالرقم أو الطالب أو القسم" /></div>
          {!rows.length ? <Empty text={data.rows.length ? "لا نتائج" : "لا طلبات شراء — يطلب الموظف ما يحتاجه، يعتمده المسؤول، ثم تُطلب عروض الأسعار من الموردين وتُقارن"} /> :
          <div className="table-wrap"><table className="tbl" data-prq-table><thead><tr><Th k="number" s={S}>الرقم</Th><Th k="date" s={S}>التاريخ</Th><Th k="neededBy" s={S}>مطلوب قبل</Th><Th k="requestedBy" s={S}>الطالب</Th><Th k="department" s={S}>القسم</Th><th>الأولوية</th><Th k="items" s={S} n>الأصناف</Th><Th k="estimate" s={S} n>التقدير</Th><Th k="quotes" s={S} n>العروض</Th><th>الحالة</th></tr></thead>
            <tbody>{S.sorted.map((x: any) => <tr key={x.id} className="clickable" data-prq-row={x.number} onClick={() => nav(`/purchase-requests/${x.id}`)}><td className="num">{x.number}</td><td>{x.date}</td><td>{x.neededBy || "—"}{x.late && <span className="badge red" style={{ marginInlineStart: 6 }}>متأخر</span>}</td><td>{x.requestedBy}</td><td>{x.department || "—"}</td><td><span className={`badge ${PRI_TONE[x.priority]}`}>{x.priorityName}</span></td><td className="n">{x.items}</td><td className="n">{money(x.estimate)}</td><td className="n">{x.quotes}</td><td><span className={`badge ${TONE[x.status]}`}>{x.statusName}</span></td></tr>)}</tbody></table></div>}
        </div></div>
      {add && <RequestEditor onClose={() => setAdd(false)} onSaved={(r: any) => nav(`/purchase-requests/${r.id}`)} />}
    </div>
  );
}

function RequestEditor({ req, onClose, onSaved }: { req?: any; onClose: () => void; onSaved: (r: any) => void }) {
  const toast = useToast();
  const { run, busy } = useAction();
  const centres = useFetch<any>("/projects");
  const whs = useFetch<any[]>("/warehouses");
  const [f, setF] = useState<any>({ department: req?.department || "", neededBy: req?.neededBy || "", priority: req?.priority || "NORMAL", costCenterId: req?.costCenterId || "", warehouseId: req?.warehouseId || "", notes: req?.notes || "" });
  const [lines, setLines] = useState<any[]>(req?.lines?.length ? req.lines.map((l: any, i: number) => ({ key: String(i), product: l.productId ? { id: l.productId, name: l.description } : null, description: l.description, unit: l.unit || "", qty: String(l.qty), estPrice: String(l.estPrice) })) : [{ key: "0", product: null, description: "", unit: "", qty: "", estPrice: "" }]);
  const upd = (key: string, p: any) => setLines(lines.map((x) => (x.key === key ? { ...x, ...p } : x)));
  const save = (submit: boolean) => run(async () => {
    const body = { ...f, costCenterId: f.costCenterId || null, warehouseId: f.warehouseId || null, submit, lines: lines.filter((l) => l.product || l.description || l.qty).map((l) => ({ productId: l.product?.id || null, description: l.description || l.product?.name, unit: l.unit, qty: n0(l.qty), estPrice: l.estPrice === "" ? undefined : n0(l.estPrice) })) };
    const r = await api(req ? `/purchase-requests/${req.id}` : "/purchase-requests", { method: req ? "PUT" : "POST", body });
    toast(submit ? `أُرسل ${r.number} للاعتماد` : `حُفظ ${r.number}`); onSaved(r);
  });
  const est = lines.reduce((a, l) => a + n0(l.qty) * n0(l.estPrice), 0);
  return <Modal wide title={req ? `تعديل الطلب ${req.number}` : "طلب شراء جديد"} onClose={onClose} footer={<><button className="btn" onClick={onClose}>إلغاء</button><button className="btn" data-prq-save disabled={busy} onClick={() => save(false)}>حفظ مسودة</button><button className="btn primary" data-prq-submit disabled={busy} onClick={() => save(true)}>حفظ وإرسال للاعتماد</button></>}>
    <div className="form-grid">
      <Field label="القسم"><Input data-prq-dept value={f.department} onChange={(e: any) => setF({ ...f, department: e.target.value })} placeholder="المشاريع، الصيانة، الإدارة…" /></Field>
      <Field label="مطلوب قبل"><Input type="date" value={f.neededBy} onChange={(e: any) => setF({ ...f, neededBy: e.target.value })} /></Field>
      <Field label="الأولوية"><Select value={f.priority} onChange={(e: any) => setF({ ...f, priority: e.target.value })}><option value="LOW">منخفضة</option><option value="NORMAL">عادية</option><option value="HIGH">مرتفعة</option><option value="URGENT">عاجلة</option></Select></Field>
      <Field label="مركز التكلفة / المشروع"><Select value={f.costCenterId} onChange={(e: any) => setF({ ...f, costCenterId: e.target.value })}><option value="">—</option>{(centres.data?.rows || []).map((c: any) => <option key={c.id} value={c.id}>{c.code} — {c.name}</option>)}</Select></Field>
      <Field label="يُسلَّم إلى مستودع"><Select value={f.warehouseId} onChange={(e: any) => setF({ ...f, warehouseId: e.target.value })}><option value="">الافتراضي</option>{(whs.data || []).map((w: any) => <option key={w.id} value={w.id}>{w.name}</option>)}</Select></Field>
    </div>
    <div className="table-wrap"><table className="tbl compact" data-prq-lines><thead><tr><th>الصنف (اختياري)</th><th>الوصف</th><th style={{ width: 80 }}>الوحدة</th><th style={{ width: 100 }}>الكمية</th><th style={{ width: 110 }}>السعر التقديري</th><th className="n">التقدير</th><th /></tr></thead>
      <tbody>{lines.map((l) => <tr key={l.key}>
        <td style={{ minWidth: 200 }}><Picker value={l.product} onChange={(p: any) => upd(l.key, { product: p, description: p ? p.name : l.description, unit: p?.unit || l.unit, estPrice: p && l.estPrice === "" ? String(p.purchasePrice || "") : l.estPrice })} fetcher={productFetcherFor("buy")} label={(p: any) => p.name} placeholder="صنف من القائمة" /></td>
        <td><Input aria-label="الوصف" data-prq-desc value={l.description} onChange={(e: any) => upd(l.key, { description: e.target.value })} /></td>
        <td><Input aria-label="الوحدة" value={l.unit} onChange={(e: any) => upd(l.key, { unit: e.target.value })} /></td>
        <td><NumInput aria-label="الكمية" data-prq-qty value={l.qty} onChange={(e: any) => upd(l.key, { qty: e.target.value })} /></td>
        <td><NumInput aria-label="السعر التقديري" value={l.estPrice} onChange={(e: any) => upd(l.key, { estPrice: e.target.value })} /></td>
        <td className="n">{money(n0(l.qty) * n0(l.estPrice))}</td><td><button className="link-btn" aria-label="حذف" onClick={() => setLines(lines.filter((x) => x.key !== l.key))}>✕</button></td></tr>)}</tbody>
      <tfoot><tr><td colSpan={5}><button className="btn sm" data-prq-add onClick={() => setLines([...lines, { key: String(Date.now()), product: null, description: "", unit: "", qty: "", estPrice: "" }])}>＋ سطر</button></td><td className="n"><b>{money(est)}</b></td><td /></tr></tfoot></table></div>
    <Field label="ملاحظات"><Input value={f.notes} onChange={(e: any) => setF({ ...f, notes: e.target.value })} /></Field>
  </Modal>;
}

export function PurchaseRequestPage() {
  const { id } = useParams();
  const toast = useToast();
  const { can } = useCompanyContext();
  const { data: r, reload } = useFetch<any>(`/purchase-requests/${id}`, [id]);
  const cmp = useFetch<any>(r && ["RFQ", "ORDERED"].includes(r.status) ? `/purchase-requests/${id}/compare` : null, [id, r?.status]);
  const { run, busy } = useAction();
  const [modal, setModal] = useState<string | null>(null);
  const [note, setNote] = useState("");
  if (!r) return <Loading />;
  const W = can("purchases.write");
  const act = (path: string, body: any = {}, msg = "تم") => run(async () => { await api(`/purchase-requests/${r.id}${path}`, { method: "POST", body }); toast(msg); reload(); cmp.reload?.(); });
  return (
    <div className="grid" data-prq-page>
      <div className="toolbar">
        <Link to="/purchase-requests" className="btn sm ghost">→ طلبات الشراء</Link>
        <h2 style={{ margin: 0 }}>طلب الشراء <span className="num">{r.number}</span></h2><span className={`badge ${TONE[r.status]}`} data-prq-status>{r.statusName}</span><span className={`badge ${PRI_TONE[r.priority]}`}>{r.priorityName}</span>
        <div className="grow" />
        {["DRAFT", "REJECTED"].includes(r.status) && <><button className="btn sm" onClick={() => setModal("edit")}>تعديل</button><button className="btn sm primary" data-prq-send disabled={busy} onClick={() => act("/submit", {}, "أُرسل للاعتماد")}>إرسال للاعتماد</button></>}
        {r.status === "SUBMITTED" && W && <><button className="btn sm primary" data-prq-approve disabled={busy} onClick={() => act("/approve", {}, "اعتُمد الطلب")}>اعتماد</button><button className="btn sm" data-prq-reject onClick={() => setModal("reject")}>رفض</button></>}
        {["APPROVED", "RFQ"].includes(r.status) && W && <button className="btn sm primary" data-prq-rfq onClick={() => setModal("rfq")}>{r.status === "RFQ" ? "＋ مورد آخر" : "طلب عروض أسعار"}</button>}
        {!["ORDERED", "CANCELLED"].includes(r.status) && <button className="btn sm ghost" onClick={() => confirmDlg("إلغاء الطلب؟ تُحذف طلبات عروض الأسعار المسودة.") && act("/cancel", {}, "أُلغي الطلب")}>إلغاء الطلب</button>}
        <PrintBtn pdfName={`طلب شراء ${r.number}`} />
      </div>
      <div className="card"><div className="card-b"><div className="facts">
        <Fact label="الطالب">{r.requestedBy}</Fact><Fact label="القسم">{r.department || "—"}</Fact><Fact label="التاريخ">{r.date}</Fact><Fact label="مطلوب قبل">{r.neededBy || "—"}</Fact>
        <Fact label="مركز التكلفة">{r.costCenterName || "—"}</Fact><Fact label="المستودع">{r.warehouseName || "الافتراضي"}</Fact><Fact label="التقدير"><span className="num">{money(r.estimate)}</span></Fact>
        {r.decidedBy && <Fact label={r.status === "REJECTED" ? "رفضه" : "اعتمده"}>{r.decidedBy}{r.decisionNote ? ` — ${r.decisionNote}` : ""}</Fact>}
      </div></div></div>
      {!cmp.data && <div className="card"><div className="card-h"><h3>الأصناف المطلوبة</h3></div><div className="table-wrap"><table className="tbl" data-prq-items><thead><tr><th>#</th><th>الوصف</th><th>الوحدة</th><th className="n">الكمية</th><th className="n">السعر التقديري</th><th className="n">التقدير</th></tr></thead>
        <tbody>{r.lines.map((l: any) => <tr key={l.key}><td>{l.key}</td><td>{l.description}</td><td>{l.unit || ""}</td><td className="n">{nn(l.qty, 3)}</td><td className="n">{money(l.estPrice)}</td><td className="n">{money(l.estPrice * l.qty)}</td></tr>)}</tbody></table></div></div>}
      {cmp.data && <Comparison r={r} c={cmp.data} canWrite={W} onChanged={() => { cmp.reload(); reload(); }} />}
      {r.orders.length > 0 && <div className="card"><div className="card-h"><h3>أوامر الشراء</h3></div><div className="table-wrap"><table className="tbl" data-prq-orders><thead><tr><th>الأمر</th><th>المورد</th><th className="n">الإجمالي</th><th>الحالة</th></tr></thead><tbody>{r.orders.map((o: any) => <tr key={o.id}><td><Link to={`/doc/${o.id}`}>{o.number}</Link></td><td>{o.partnerName}</td><td className="n">{money(o.total)}</td><td>{o.status === "CONVERTED" ? <span className="badge green">حُوّل إلى فاتورة</span> : <span className="badge amber">بانتظار فاتورة المورد</span>}</td></tr>)}</tbody></table></div>
        {(r.invoices || []).length > 0 && <div className="card-b" data-prq-invoices><b className="small">فواتير الموردين</b>: {r.invoices.map((x: any, i: number) => <span key={x.id}>{i ? "، " : " "}<Link to={`/doc/${x.id}`}>{x.number}</Link> <span className="small muted">{x.partnerName} {money(x.total)}{x.status !== "POSTED" ? " (مسودة)" : ""}</span></span>)} — <span className="small">المفوتر المرحّل <b className="num" data-prq-received>{money(r.received)}</b> من {money(r.ordered)}</span></div>}</div>}
      {modal === "edit" && <RequestEditor req={r} onClose={() => setModal(null)} onSaved={() => { setModal(null); reload(); }} />}
      {modal === "reject" && <Modal narrow title="رفض الطلب" onClose={() => setModal(null)} footer={<button className="btn danger" data-prq-reject-save disabled={busy || !note.trim()} onClick={() => { act("/reject", { note }, "رُفض الطلب"); setModal(null); }}>رفض</button>}><Field label="السبب"><Input data-prq-reject-note value={note} onChange={(e: any) => setNote(e.target.value)} /></Field></Modal>}
      {modal === "rfq" && <RfqModal r={r} onClose={() => setModal(null)} onDone={() => { setModal(null); reload(); cmp.reload?.(); }} />}
    </div>
  );
}

function RfqModal({ r, onClose, onDone }: { r: any; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const { run, busy } = useAction();
  const [list, setList] = useState<any[]>([]);
  const [pick, setPick] = useState<any>(null);
  const have = new Set(r.quotes.map((x: any) => x.partnerName));
  return <Modal title="طلب عروض أسعار من الموردين" onClose={onClose} footer={<><button className="btn" onClick={onClose}>إلغاء</button><button className="btn primary" data-rfq-send disabled={busy || !list.length} onClick={() => run(async () => { const x = await api(`/purchase-requests/${r.id}/rfq`, { method: "POST", body: { supplierIds: list.map((s) => s.id) } }); toast(`صدر ${x.made} طلب عرض سعر — أدخل أسعار كل مورد في جدول المقارنة`); onDone(); })}>إصدار طلبات العروض ({list.length})</button></>}>
    <p className="small muted">يصدر لكل مورد مستند «طلب عرض سعر» بأصناف الطلب وكمياته؛ ترسله له، ثم تكتب ما يعرضه من أسعار في جدول المقارنة.</p>
    <div data-rfq-picker><Picker value={pick} onChange={(p: any) => { if (p && !list.some((x) => x.id === p.id) && !have.has(p.name)) setList([...list, p]); setPick(null); }} fetcher={partnerFetcher("SUPPLIER")} label={(p: any) => p.name} placeholder="أضف مورداً" /></div>
    <ul data-rfq-list>{list.map((s) => <li key={s.id}>{s.name} <button className="link-btn" aria-label="إزالة" onClick={() => setList(list.filter((x) => x.id !== s.id))}>✕</button></li>)}</ul>
    {r.quotes.length > 0 && <p className="small">طُلبت عروض سابقاً من: {r.quotes.map((x: any) => x.partnerName).join("، ")}</p>}
  </Modal>;
}

function Comparison({ r, c, canWrite, onChanged }: { r: any; c: any; canWrite: boolean; onChanged: () => void }) {
  const toast = useToast();
  const { run, busy } = useAction();
  const open = r.status === "RFQ" && canWrite;
  const [prices, setPrices] = useState<Record<string, Record<string, string>>>({});
  const [lead, setLead] = useState<Record<string, string>>({});
  const priceOf = (qid: string, key: string, o: any) => prices[qid]?.[key] ?? (o.price ? String(o.price) : "");
  const dirty = (qid: string) => !!prices[qid] || lead[qid] !== undefined;
  const saveQuote = (s: any) => run(async () => { await api(`/purchase-requests/${r.id}/quotes/${s.quoteId}`, { method: "PUT", body: { prices: Object.fromEntries(c.lines.map((l: any) => [l.key, Number(priceOf(s.quoteId, l.key, l.offers.find((o: any) => o.quoteId === s.quoteId)) || 0)])), leadDays: lead[s.quoteId] ?? s.leadDays } }); const p = { ...prices }; delete p[s.quoteId]; setPrices(p); const l = { ...lead }; delete l[s.quoteId]; setLead(l); toast(`حُفظ عرض ${s.partnerName}`); onChanged(); });
  const award = (body: any, msg: string) => confirmDlg(msg) && run(async () => { const x = await api(`/purchase-requests/${r.id}/award`, { method: "POST", body }); toast(`صدر ${x.orders.length} أمر شراء`); onChanged(); });
  return <div className="card" data-compare>
    <div className="card-h"><h3>مقارنة عروض الأسعار</h3><div className="row">{c.estimate > 0 && <span className="small muted">التقدير {money(c.estimate)}</span>}</div></div>
    <div className="card-b">
      {!c.suppliers.length ? <Empty text="لم تُطلب عروض بعد" /> : <>
      <div className="table-wrap"><table className="tbl compact" data-compare-table><thead><tr><th>الصنف</th><th className="n">الكمية</th>{c.suppliers.map((s: any) => <th key={s.quoteId} className="n" data-compare-sup={s.partnerName}>{s.partnerName}<div className="small muted"><Link to={`/doc/${s.quoteId}`}>{s.number}</Link></div></th>)}</tr></thead>
        <tbody>{c.lines.map((l: any) => <tr key={l.key} data-compare-line={l.key}><td>{l.description}{l.spread > 0 && <div className="small muted">الفرق بين الأعلى والأقل {nn(l.spread)} للوحدة</div>}</td><td className="n">{nn(l.qty, 3)} {l.unit || ""}</td>
          {l.offers.map((o: any) => <td key={o.quoteId} className={"n " + (o.quoteId === l.bestQuoteId ? "cmp-best" : o.price ? "" : "cmp-none")}>
            {open ? <NumInput aria-label={`سعر ${l.description}`} data-compare-price={`${o.quoteId}:${l.key}`} style={{ width: 100 }} value={priceOf(o.quoteId, l.key, o)} onChange={(e: any) => setPrices({ ...prices, [o.quoteId]: { ...(prices[o.quoteId] || {}), [l.key]: e.target.value } })} /> : o.price ? nn(o.price, 4) : "—"}
            {o.price > 0 && <div className="small">{money(o.net)}</div>}</td>)}</tr>)}</tbody>
        <tfoot>
          <tr><td colSpan={2}>مدة التوريد (يوم)</td>{c.suppliers.map((s: any) => <td key={s.quoteId} className="n">{open ? <NumInput aria-label="مدة التوريد" data-compare-lead={s.quoteId} style={{ width: 80 }} value={lead[s.quoteId] ?? (s.leadDays ?? "")} onChange={(e: any) => setLead({ ...lead, [s.quoteId]: e.target.value })} /> : s.leadDays ?? "—"}</td>)}</tr>
          <tr><td colSpan={2}><b>الإجمالي قبل الضريبة</b></td>{c.suppliers.map((s: any) => <td key={s.quoteId} className={"n " + (s.quoteId === c.cheapestQuoteId ? "cmp-best" : "")} data-compare-total={s.partnerName}><b>{money(s.net)}</b><div className="small muted">{s.complete ? "سعّر كل السطور" : `سعّر ${s.offered} من ${c.lines.length}`} — الأرخص في {s.wins}</div></td>)}</tr>
          {open && <tr><td colSpan={2} /> {c.suppliers.map((s: any) => <td key={s.quoteId} className="n"><button className="btn sm" data-compare-save={s.partnerName} disabled={busy || !dirty(s.quoteId)} onClick={() => saveQuote(s)}>حفظ العرض</button>{s.complete && <button className="btn sm ghost" data-award-sup={s.partnerName} disabled={busy || dirty(s.quoteId)} onClick={() => award({ mode: "SUPPLIER", quoteId: s.quoteId }, `ترسية الطلب كله على «${s.partnerName}» بـ ${money(s.net)}؟`)}>ترسية الكل عليه</button>}</td>)}</tr>}
        </tfoot></table></div>
      <div className="facts" style={{ marginTop: 10 }} data-compare-summary>
        <Fact label="الأرخص لمورد واحد يسعّر الكل">{c.cheapestNet !== null ? <span className="num">{money(c.cheapestNet)}</span> : "لا مورد سعّر كل السطور"}</Fact>
        <Fact label="الأرخص سطراً سطراً"><span className="num">{money(c.bestMixNet)}</span>{c.saving > 0 && <span className="small" style={{ color: "#059669" }}> — يوفّر {money(c.saving)}</span>}</Fact>
        {c.unpriced > 0 && <Fact label="سطور بلا سعر"><span className="badge red">{c.unpriced}</span></Fact>}
      </div>
      {open && <div className="row" style={{ marginTop: 10 }}><button className="btn primary" data-award-best disabled={busy || c.unpriced > 0 || Object.keys(prices).length > 0} onClick={() => award({ mode: "LINES" }, `ترسية كل سطر على أرخص مورد (${money(c.bestMixNet)})؟ يصدر أمر شراء لكل مورد فائز.`)}>ترسية كل سطر على الأرخص</button>{Object.keys(prices).length > 0 && <span className="small muted">احفظ الأسعار المعدّلة أولاً</span>}</div>}
      {c.award && <p className="small">رُسّي في {String(c.award.at).slice(0, 10)} بواسطة {c.award.by} — {c.award.mode === "SUPPLIER" ? "على مورد واحد" : "سطراً سطراً"}</p>}
      </>}
    </div>
  </div>;
}
