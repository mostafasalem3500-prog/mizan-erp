/**
 * 3.70.0 — contracting: contracts with owners and with subcontractors, their bill of quantities, variation orders,
 * progress certificates (cumulative quantities → this period), the advance and its recovery, and retention.
 */
import React, { useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api, q, useFetch, useAction, useCompanyContext, useToast, Modal, Field, Input, Select, NumInput, Picker, partnerFetcher, money, Loading, Empty, ExportBtn, PrintBtn, Tabs, today, confirmDlg, useTabParam, useNewParam, SearchBox, matches, useSorted, Th } from "../lib";
import { nn, Fact, PayAccount } from "./Round368";
import { CFG } from "../shared/country";

const ST_TONE: Record<string, string> = { DRAFT: "amber", ACTIVE: "blue", COMPLETED: "teal", CLOSED: "green", CANCELLED: "gray" };
const CERT_AR: Record<string, string> = { DRAFT: "مسودة", POSTED: "مرحَّل", CANCELLED: "ملغى" };
const VO_AR: Record<string, [string, string]> = { DRAFT: ["amber", "مسودة"], APPROVED: ["green", "معتمد"], REJECTED: ["gray", "مرفوض"] };
const n0 = (v: any) => Number(v || 0);
/** How far a contract (or an item) is certified. */
export function DoneBar({ pct }: { pct: number }) {
  const p = Math.max(0, Math.min(100, pct));
  return <div className="ctr-bar" role="img" aria-label={`${nn(pct)}%`}><i style={{ width: `${p}%` }} /><span>{nn(pct, 1)}%</span></div>;
}

// ═══════════════════════════ the list ═══════════════════════════
export function ContractsPage() {
  const nav = useNavigate();
  const [side, setSide] = useTabParam("CLIENT");
  const { data } = useFetch<any>(`/contracts${q({ side })}`, [side]);
  const [add, setAdd] = useState(false);
  const [text, setText] = useState("");
  useNewParam(() => setAdd(true));
  const rows = useMemo(() => (data?.rows || []).filter((x: any) => matches(x, text, ["number", "title", "partnerName", "projectName"])), [data, text]);
  const S = useSorted<any>(rows);
  if (!data) return <Loading />;
  const T = side === "SUBCONTRACT" ? data.totals.sub : data.totals.client, sub = side === "SUBCONTRACT";
  const tabs = [...(data.canClient ? [{ key: "CLIENT", label: "عقود المالكين (إيراد)" }] : []), ...(data.canSub ? [{ key: "SUBCONTRACT", label: "عقود مقاولي الباطن (تكلفة)" }] : [])];
  return (
    <div className="grid" data-contracts>
      <div className="toolbar"><Tabs tabs={tabs} value={side} onChange={setSide} /><div className="grow" /><button className="btn primary" data-contract-new onClick={() => setAdd(true)}>＋ عقد جديد</button></div>
      <div className="fc-kpis" data-contract-kpis>
        <div className="fc-kpi"><span>قيمة العقود السارية</span><b className="num">{money(T.value)}</b><small>{T.count} عقد</small></div>
        <div className="fc-kpi good"><span>المنفّذ المعتمد في المستخلصات</span><b className="num">{money(T.certified)}</b><small>{T.value ? `${nn((T.certified / T.value) * 100, 1)}% من القيمة` : ""}</small></div>
        <div className={"fc-kpi" + (T.due > 0 ? " high" : "")}><span>{sub ? "مستحق لمقاولي الباطن" : "مستحق على المالكين"}</span><b className="num">{money(T.due)}</b><small>صافي المستخلصات غير المسدد</small></div>
        <div className="fc-kpi"><span>{sub ? "محتجزات لدينا لهم" : "محتجزات لدى المالكين"}</span><b className="num">{money(T.retention)}</b><small>تُحصَّل أو تُصرف عند انتهاء الضمان</small></div>
        <div className="fc-kpi"><span>دفعات مقدمة لم تُسترد</span><b className="num">{money(T.advance)}</b><small>تُسترد من المستخلصات القادمة</small></div>
      </div>
      <div className="card">
        <div className="card-h"><h3>{sub ? "عقود مقاولي الباطن" : "عقود المالكين"}</h3><ExportBtn name="العقود" rows={() => S.sorted.map((x: any) => ({ الرقم: x.number, العقد: x.title, الطرف: x.partnerName, المشروع: x.projectName || "", القيمة: x.value, المنفذ: x.certified, "النسبة %": x.pctDone, المستحق: x.due, المحتجزات: x.retentionBalance, الحالة: x.statusName }))} /></div>
        <div className="card-b"><div className="toolbar"><SearchBox value={text} onChange={setText} placeholder="بحث بالرقم أو الاسم أو الطرف أو المشروع" /></div>
          {!rows.length ? <Empty text={data.rows.length ? "لا نتائج" : sub ? "لا عقود مقاولي باطن — أضف عقد مقاول الباطن بجدول كمياته" : "لا عقود بعد — أضف عقدك مع المالك بجدول كمياته ونسب الدفعة المقدمة والمحتجزات"} /> :
          <div className="table-wrap"><table className="tbl" data-contract-table><thead><tr><Th k="number" s={S}>الرقم</Th><Th k="title" s={S}>العقد</Th><Th k="partnerName" s={S}>{sub ? "المقاول" : "المالك"}</Th><Th k="projectName" s={S}>المشروع</Th><Th k="value" s={S} n>القيمة</Th><Th k="pctDone" s={S}>المنفّذ</Th><Th k="due" s={S} n>المستحق</Th><Th k="retentionBalance" s={S} n>المحتجزات</Th><th>الحالة</th></tr></thead>
            <tbody>{S.sorted.map((x: any) => <tr key={x.id} className="clickable" data-contract={x.number} onClick={() => nav(`/contracts/${x.id}`)}>
              <td className="num">{x.number}</td><td><b>{x.title}</b>{x.overdue && <span className="badge red" style={{ marginInlineStart: 6 }}>تجاوز موعد الإنجاز</span>}</td><td>{x.partnerName}</td><td>{x.projectName || "—"}</td>
              <td className="n">{money(x.value)}</td><td style={{ minWidth: 120 }}><DoneBar pct={x.pctDone} /></td><td className="n">{money(x.due)}</td><td className="n">{money(x.retentionBalance)}</td>
              <td><span className={`badge ${ST_TONE[x.status]}`}>{x.statusName}</span></td></tr>)}</tbody></table></div>}
        </div>
      </div>
      {add && <ContractEditor side={side} canClient={data.canClient} canSub={data.canSub} onClose={() => setAdd(false)} onSaved={(c: any) => nav(`/contracts/${c.id}`)} />}
    </div>
  );
}

// ═══════════════════════════ the editor ═══════════════════════════
type Item = { key: string; code: string; description: string; unit: string; qty: string; rate: string };
const blank = (i: number): Item => ({ key: Math.random().toString(36).slice(2), code: `${i}`, description: "", unit: "", qty: "", rate: "" });
export function ContractEditor({ contract, side, canClient = true, canSub = true, onClose, onSaved }: { contract?: any; side?: string; canClient?: boolean; canSub?: boolean; onClose: () => void; onSaved: (c: any) => void }) {
  const toast = useToast();
  const { run, busy } = useAction();
  const projects = useFetch<any>("/projects");
  const c = contract;
  const [f, setF] = useState<any>({ side: c?.side || side || "CLIENT", title: c?.title || "", reference: c?.reference || "", projectId: c?.projectId || "", contractDate: c?.contractDate || today(), startDate: c?.startDate || "", endDate: c?.endDate || "",
    advancePct: c ? String(c.advancePct) : "", recoveryPct: c ? String(c.recoveryPct) : "", retentionPct: c ? String(c.retentionPct) : "", taxCode: c?.taxCode || "S", notes: c?.notes || "",
    warrantyMonths: c?.warrantyMonths === null || c?.warrantyMonths === undefined ? "" : String(c.warrantyMonths), handoverDate: c?.handoverDate || "" });
  const [partner, setPartner] = useState<any>(c ? { id: c.partnerId, name: c.partnerName } : null);
  const [items, setItems] = useState<Item[]>(c?.items?.length ? c.items.map((x: any) => ({ key: x.id, code: x.code, description: x.description, unit: x.unit || "", qty: String(x.qty), rate: String(x.rate) })) : [blank(1), blank(2)]);
  const draft = !c || c.status === "DRAFT";
  const set = (k: string, v: any) => setF({ ...f, [k]: v });
  const upd = (key: string, p: Partial<Item>) => setItems(items.map((x) => (x.key === key ? { ...x, ...p } : x)));
  const value = items.reduce((a, x) => a + n0(x.qty) * n0(x.rate), 0);
  const sub = f.side === "SUBCONTRACT";
  const save = () => run(async () => {
    const body: any = { ...f, partnerId: partner?.id, projectId: f.projectId || null };
    if (draft) body.items = items.filter((x) => x.description || x.qty || x.rate).map((x) => ({ code: x.code, description: x.description, unit: x.unit, qty: n0(x.qty), rate: n0(x.rate) }));
    const r = await api(c ? `/contracts/${c.id}` : "/contracts", { method: c ? "PUT" : "POST", body });
    toast(c ? "حُفظ العقد" : `أُضيف العقد ${r.number}`); onSaved(r);
  });
  return (
    <Modal wide title={c ? `تعديل العقد ${c.number}` : "عقد جديد"} onClose={onClose} footer={<><button className="btn" onClick={onClose}>إلغاء</button><button className="btn primary" data-contract-save disabled={busy || !partner || !f.title.trim()} onClick={save}>حفظ</button></>}>
      <div className="form-grid">
        {!c && canClient && canSub && <Field label="نوع العقد"><Select data-contract-side value={f.side} onChange={(e: any) => { set("side", e.target.value); setPartner(null); }}><option value="CLIENT">مع المالك (إيراد — فواتير مبيعات)</option><option value="SUBCONTRACT">مع مقاول باطن (تكلفة — فواتير مشتريات)</option></Select></Field>}
        <Field label="اسم العقد"><Input data-contract-title value={f.title} onChange={(e: any) => set("title", e.target.value)} placeholder="إنشاء مبنى إداري" /></Field>
        <Field label={sub ? "مقاول الباطن (مورد)" : "المالك (العميل)"}><div data-contract-partner><Picker value={partner} onChange={setPartner} fetcher={partnerFetcher(sub ? "SUPPLIER" : "CUSTOMER")} label={(p: any) => p.name} placeholder="ابحث بالاسم" /></div></Field>
        <Field label="المشروع (مركز التكلفة)" hint="الإيراد والتكلفة يُحمَّلان على المشروع فتظهر ربحيته"><Select data-contract-project value={f.projectId} onChange={(e: any) => set("projectId", e.target.value)}><option value="">— بلا مشروع —</option>{(projects.data?.rows || []).filter((p: any) => p.kind === "PROJECT").map((p: any) => <option key={p.id} value={p.id}>{p.code} — {p.name}</option>)}</Select></Field>
        <Field label="رقم العقد لدى الطرف"><Input value={f.reference} onChange={(e: any) => set("reference", e.target.value)} /></Field>
        <Field label="تاريخ العقد"><Input type="date" value={f.contractDate} onChange={(e: any) => set("contractDate", e.target.value)} /></Field>
        <Field label="بداية التنفيذ"><Input type="date" value={f.startDate} onChange={(e: any) => set("startDate", e.target.value)} /></Field>
        <Field label="موعد الإنجاز"><Input type="date" value={f.endDate} onChange={(e: any) => set("endDate", e.target.value)} /></Field>
        <Field label="الدفعة المقدمة %" hint={draft ? "من قيمة العقد" : "تُحدد قبل الاعتماد"}><NumInput data-contract-advance disabled={!draft} value={f.advancePct} onChange={(e: any) => set("advancePct", e.target.value)} /></Field>
        <Field label="الاسترداد من كل مستخلص %" hint="افتراضياً نسبة الدفعة نفسها"><NumInput disabled={!draft} value={f.recoveryPct} placeholder={f.advancePct || "0"} onChange={(e: any) => set("recoveryPct", e.target.value)} /></Field>
        <Field label="المحتجزات (ضمان الأعمال) %"><NumInput data-contract-retention disabled={!draft} value={f.retentionPct} onChange={(e: any) => set("retentionPct", e.target.value)} /></Field>
        <Field label="فترة الضمان (شهور)" hint="تستحق المحتجزات بنهايتها بعد الاستلام"><NumInput data-contract-warranty value={f.warrantyMonths} onChange={(e: any) => set("warrantyMonths", e.target.value)} /></Field>
        <Field label="تاريخ الاستلام الابتدائي"><Input type="date" data-contract-handover value={f.handoverDate} onChange={(e: any) => set("handoverDate", e.target.value)} /></Field>
        <Field label="الضريبة"><Select disabled={!draft} value={f.taxCode} onChange={(e: any) => set("taxCode", e.target.value)}><option value="S">خاضع {CFG.vatRate}%</option><option value="Z">نسبة صفرية</option><option value="E">معفى</option><option value="O">خارج النطاق</option></Select></Field>
      </div>
      <h4 style={{ margin: "14px 0 6px" }}>جدول الكميات {!draft && <span className="small muted">— بعد الاعتماد يتغير بأوامر التغيير فقط</span>}</h4>
      <div className="table-wrap"><table className="tbl compact" data-boq-editor><thead><tr><th style={{ width: 70 }}>البند</th><th>الوصف</th><th style={{ width: 80 }}>الوحدة</th><th style={{ width: 100 }}>الكمية</th><th style={{ width: 110 }}>سعر الوحدة</th><th className="n" style={{ width: 120 }}>القيمة</th>{draft && <th style={{ width: 30 }} />}</tr></thead>
        <tbody>{items.map((x, i) => <tr key={x.key} data-boq-row={i}>
          <td><Input disabled={!draft} aria-label="رقم البند" value={x.code} onChange={(e: any) => upd(x.key, { code: e.target.value })} /></td>
          <td><Input disabled={!draft} aria-label="وصف البند" data-boq-desc value={x.description} onChange={(e: any) => upd(x.key, { description: e.target.value })} /></td>
          <td><Input disabled={!draft} aria-label="الوحدة" value={x.unit} onChange={(e: any) => upd(x.key, { unit: e.target.value })} /></td>
          <td><NumInput disabled={!draft} aria-label="الكمية" data-boq-qty value={x.qty} onChange={(e: any) => upd(x.key, { qty: e.target.value })} /></td>
          <td><NumInput disabled={!draft} aria-label="سعر الوحدة" data-boq-rate value={x.rate} onChange={(e: any) => upd(x.key, { rate: e.target.value })} /></td>
          <td className="n">{money(n0(x.qty) * n0(x.rate))}</td>
          {draft && <td><button className="link-btn" aria-label="حذف البند" onClick={() => setItems(items.filter((y) => y.key !== x.key))}>✕</button></td>}</tr>)}</tbody>
        <tfoot><tr><td colSpan={5}>{draft && <button className="btn sm" data-boq-add onClick={() => setItems([...items, blank(items.length + 1)])}>＋ بند</button>}</td><td className="n"><b data-boq-total>{money(value)}</b></td>{draft && <td />}</tr></tfoot></table></div>
      <Field label="ملاحظات"><Input value={f.notes} onChange={(e: any) => set("notes", e.target.value)} /></Field>
    </Modal>
  );
}

// ═══════════════════════════ a contract ═══════════════════════════
export function ContractPage() {
  const { id } = useParams();
  const nav = useNavigate();
  const toast = useToast();
  const { can } = useCompanyContext();
  const { data: k, reload } = useFetch<any>(`/contracts/${id}`, [id]);
  const { run, busy } = useAction();
  const [tab, setTab] = useTabParam("boq");
  const [modal, setModal] = useState<string | null>(null);
  if (!k) return <Loading />;
  const sub = k.side === "SUBCONTRACT", W = can(sub ? "purchases.write" : "sales.write");
  const act = (path: string, body: any = {}, msg = "تم") => run(async () => { await api(`/contracts/${k.id}${path}`, { method: "POST", body }); toast(msg); reload(); });
  const draftCert = k.certificates.find((c: any) => c.status === "DRAFT");
  const newCert = () => run(async () => { const r = await api(`/contracts/${k.id}/certificates`, { method: "POST", body: { date: today(), lines: [] } }); nav(`/contract-certificates/${r.id}`); });
  return (
    <div className="grid" data-contract-page>
      <div className="toolbar">
        <Link to={`/contracts?tab=${k.side}`} className="btn sm ghost">→ العقود</Link>
        <h2 style={{ margin: 0 }}>{k.title} <span className="small muted num">{k.number}</span></h2>
        <span className={`badge ${ST_TONE[k.status]}`} data-contract-status>{k.statusName}</span><span className="badge gray">{k.sideName}</span>
        <div className="grow" />
        {W && k.status === "DRAFT" && <><button className="btn sm" onClick={() => setModal("edit")}>تعديل</button><button className="btn sm primary" data-contract-activate disabled={busy} onClick={() => confirmDlg("اعتماد العقد؟ بعد الاعتماد يتغير جدول الكميات بأوامر التغيير فقط.") && act("/activate", {}, "اعتُمد العقد")}>اعتماد العقد</button>
          <button className="btn sm danger" onClick={() => confirmDlg("حذف العقد المسودة؟") && run(async () => { await api(`/contracts/${k.id}`, { method: "DELETE" }); nav("/contracts"); })}>حذف</button></>}
        {W && k.status === "ACTIVE" && <>
          {k.advancePct > 0 && !k.advance.invoiceId && <button className="btn sm" data-contract-advance-btn onClick={() => setModal("advance")}>فاتورة الدفعة المقدمة</button>}
          {draftCert ? <Link className="btn sm primary" to={`/contract-certificates/${draftCert.id}`}>إكمال المستخلص {draftCert.number}</Link> : <button className="btn sm primary" data-cert-new disabled={busy} onClick={newCert}>＋ مستخلص جديد</button>}
          <button className="btn sm" data-vo-new onClick={() => setModal("vo")}>＋ أمر تغيير</button>
          <button className="btn sm" onClick={() => setModal("edit")}>تعديل البيانات</button></>}
        {W && k.retention.balance > 0 && can("payments.write") && <button className="btn sm" data-retention-release onClick={() => setModal("ret")}>{sub ? "صرف المحتجزات" : "تحصيل المحتجزات"}</button>}
        {W && ["ACTIVE", "COMPLETED"].includes(k.status) && <button className="btn sm ghost" data-contract-close onClick={() => confirmDlg("إغلاق العقد؟") && act("/status", { status: "CLOSED" }, "أُغلق العقد")}>إغلاق العقد</button>}
        <PrintBtn pdfName={`عقد ${k.number}`} />
      </div>
      <div className="fc-kpis" data-contract-figures>
        <div className="fc-kpi"><span>قيمة العقد</span><b className="num" data-contract-value>{money(k.value)}</b><small>{k.variationsValue ? `الأصلية ${money(k.originalValue)} + أوامر التغيير ${money(k.variationsValue)}` : "حسب جدول الكميات"}</small></div>
        <div className="fc-kpi good"><span>المنفّذ المعتمد</span><b className="num">{money(k.certifiedValue)}</b><DoneBar pct={k.pctDone} /></div>
        <div className={"fc-kpi" + (k.due > 0 ? " high" : "")}><span>{sub ? "مستحق للمقاول" : "مستحق على المالك"}</span><b className="num" data-contract-due>{money(k.due)}</b><small>من فواتير المستخلصات</small></div>
        <div className="fc-kpi"><span>الدفعة المقدمة</span><b className="num">{money(k.advance.outstanding)}</b><small>{k.advance.net ? `باقية من ${money(k.advance.net)} — استُرد ${money(k.advance.recovered)}` : k.advancePct ? `${k.advancePct}% لم تُفوتر بعد` : "لا دفعة مقدمة"}</small></div>
        <div className="fc-kpi"><span>المحتجزات {k.retentionPct}%</span><b className="num" data-contract-retention>{money(k.retention.balance)}</b><small>محجوزة {money(k.retention.held)} — {sub ? "صُرف" : "حُصّل"} {money(k.retention.released)}</small></div>
      </div>
      <div className="card"><div className="card-b"><div className="facts">
        <Fact label={sub ? "مقاول الباطن" : "المالك"}>{k.partnerName}</Fact><Fact label="المشروع">{k.projectId ? <Link to={`/projects/${k.projectId}`}>{k.projectName}</Link> : "—"}</Fact>
        <Fact label="تاريخ العقد">{k.contractDate}</Fact><Fact label="التنفيذ">{k.startDate || "—"} → {k.endDate || "—"}</Fact><Fact label="رقم الطرف">{k.reference || "—"}</Fact>
        <Fact label="الضريبة">{k.taxRate}%</Fact><Fact label="الاسترداد من كل مستخلص">{k.recoveryPct}%</Fact>
        {k.warrantyMonths !== null && <Fact label="الضمان">{k.warrantyMonths} شهراً{k.handoverDate ? ` من الاستلام ${k.handoverDate}` : " — لم يُسجَّل الاستلام"}</Fact>}
        {k.retention.dueDate && <Fact label="تستحق المحتجزات"><span data-retention-due className={k.retention.balance > 0 && k.retention.dueDate <= today() ? "neg" : ""}>{k.retention.dueDate}</span></Fact>}
        {k.advance.number && <Fact label="فاتورة الدفعة المقدمة"><Link to={`/doc/${k.advance.invoiceId}`}>{k.advance.number}</Link>{k.advance.unpaid > 0 && <span className="small muted"> — غير مسدد {money(k.advance.unpaid)}</span>}</Fact>}
        {k.project && <><Fact label="إيراد المشروع"><span className="num">{money(k.project.revenue)}</span></Fact><Fact label="تكلفة المشروع حتى الآن"><span className="num">{money(k.project.cost)}</span>{k.project.costPct !== null && <span className="small muted"> — {nn(k.project.costPct, 1)}% من الموازنة</span>}</Fact>
          <Fact label="هامش المشروع"><span className={"num " + (k.project.margin < 0 ? "neg" : "")} data-project-margin>{money(k.project.margin)}</span></Fact>{k.project.estimateAtCompletion !== null && !sub && <Fact label="التكلفة المتوقعة عند الإنجاز" ><span className="num">{money(k.project.estimateAtCompletion)}</span><span className="small muted"> بوتيرة الصرف الحالية</span></Fact>}</>}
      </div></div></div>
      <Tabs tabs={[{ key: "boq", label: `جدول الكميات (${k.items.length})` }, { key: "certs", label: `المستخلصات (${k.certificates.length})` }, { key: "vo", label: `أوامر التغيير (${k.variations.length})` }, { key: "ret", label: "المحتجزات" }]} value={tab} onChange={setTab} />
      {tab === "boq" && <div className="card"><div className="table-wrap"><table className="tbl" data-boq><thead><tr><th>البند</th><th>الوصف</th><th>الوحدة</th><th className="n">الكمية</th><th className="n">السعر</th><th className="n">القيمة</th><th className="n">المنفّذ</th><th className="n">الباقي</th><th style={{ width: 140 }}>الإنجاز</th></tr></thead>
        <tbody>{k.items.map((x: any) => <tr key={x.id} data-boq-item={x.code}><td className="num">{x.code}</td><td>{x.description}{x.variation && <span className="badge blue" style={{ marginInlineStart: 6 }}>{x.variation}</span>}</td><td>{x.unit || ""}</td><td className="n">{nn(x.qty, 3)}</td><td className="n">{nn(x.rate, 4)}</td><td className="n">{money(x.amount)}</td><td className="n">{nn(x.certifiedQty, 3)}</td><td className="n">{nn(x.remainingQty, 3)}</td><td><DoneBar pct={x.pct} /></td></tr>)}</tbody>
        <tfoot><tr><td colSpan={5}>الإجمالي</td><td className="n">{money(k.value)}</td><td className="n">{money(k.certifiedValue)}</td><td className="n">{money(k.remainingValue)}</td><td /></tr></tfoot></table></div></div>}
      {tab === "certs" && <div className="card">{!k.certificates.length ? <div className="card-b"><Empty text={k.status === "ACTIVE" ? "لا مستخلصات بعد — «＋ مستخلص جديد» يفتح المستخلص بالكميات السابقة، وتكتب فيه الكميات التراكمية المنفذة حتى تاريخه" : "تبدأ المستخلصات بعد اعتماد العقد"} /></div> :
        <div className="table-wrap"><table className="tbl" data-certs><thead><tr><th>المستخلص</th><th>التاريخ</th><th className="n">أعمال الفترة</th><th className="n">التراكمي</th><th className="n">المحتجزات</th><th className="n">استرداد الدفعة</th><th className="n">الضريبة</th><th className="n">الصافي المستحق</th><th>الفاتورة</th><th>الحالة</th></tr></thead>
          <tbody>{k.certificates.map((c: any) => <tr key={c.id} className="clickable" data-cert={c.number} onClick={() => nav(`/contract-certificates/${c.id}`)}><td className="num">{c.number}{c.isFinal && <span className="badge teal" style={{ marginInlineStart: 6 }}>ختامي</span>}</td><td>{c.date}</td><td className="n">{money(c.workValue)}</td><td className="n">{money(c.cumValue)}</td><td className="n">{money(c.retention)}</td><td className="n">{money(c.recoveryNet)}</td><td className="n">{money(c.vat)}</td><td className="n"><b>{money(c.netDue)}</b></td>
            <td>{c.invoiceNumber ? <Link to={`/doc/${c.invoiceId}`} onClick={(e) => e.stopPropagation()}>{c.invoiceNumber}</Link> : "—"}{c.invoiceDue > 0 && <span className="small muted"> باقٍ {money(c.invoiceDue)}</span>}</td><td><span className={`badge ${c.status === "POSTED" ? "green" : c.status === "CANCELLED" ? "gray" : "amber"}`}>{CERT_AR[c.status]}</span></td></tr>)}</tbody></table></div>}</div>}
      {tab === "vo" && <div className="card">{!k.variations.length ? <div className="card-b"><Empty text="لا أوامر تغيير — زيادة كمية بند أو بند جديد يمر بأمر تغيير يُعتمد قبل أن يدخل في القيمة والمستخلصات" /></div> :
        <div className="table-wrap"><table className="tbl" data-vos><thead><tr><th>الرقم</th><th>التاريخ</th><th>العنوان</th><th>البنود</th><th className="n">القيمة</th><th>الحالة</th><th /></tr></thead>
          <tbody>{k.variations.map((v: any) => <tr key={v.id} data-vo={v.number}><td className="num">{v.number}</td><td>{v.date}</td><td>{v.title}{v.reason && <div className="small muted">{v.reason}</div>}</td>
            <td className="small">{v.lines.map((l: any, i: number) => <div key={i}>{l.code} — {l.description}: {l.qtyDelta > 0 ? "+" : ""}{nn(l.qtyDelta, 3)} {l.unit || ""} × {nn(l.rate, 4)}</div>)}</td>
            <td className="n">{money(v.amount)}</td><td><span className={`badge ${VO_AR[v.status][0]}`}>{VO_AR[v.status][1]}</span></td>
            <td className="nowrap">{W && v.status === "DRAFT" && <><button className="btn sm primary" data-vo-approve disabled={busy} onClick={() => confirmDlg(`اعتماد ${v.number}؟ تتغير كميات البنود وقيمة العقد.`) && run(async () => { await api(`/contract-variations/${v.id}/approve`, { method: "POST" }); toast("اعتُمد أمر التغيير"); reload(); })}>اعتماد</button>
              <button className="btn sm" onClick={() => run(async () => { await api(`/contract-variations/${v.id}/reject`, { method: "POST" }); reload(); })}>رفض</button><button className="link-btn" aria-label="حذف" onClick={() => confirmDlg("حذف أمر التغيير؟") && run(async () => { await api(`/contract-variations/${v.id}`, { method: "DELETE" }); reload(); })}>✕</button></>}</td></tr>)}</tbody></table></div>}</div>}
      {tab === "ret" && <div className="card"><div className="card-b"><p className="small muted">{sub ? "يُحجز من كل مستخلص لمقاول الباطن نسبة ضمان (دائن: محتجزات ضمان أعمال مقاولي الباطن) وتُصرف له بعد انتهاء فترة الضمان." : "يحجز المالك من كل مستخلص نسبة ضمان (مدين: محتجزات ضمان أعمال لدى العملاء) وتُحصَّل منه بعد الاستلام النهائي."}</p>
        {!k.retentionMoves.length ? <Empty text="لا محتجزات بعد" /> : <div className="table-wrap"><table className="tbl" data-ret-moves><thead><tr><th>التاريخ</th><th>الحركة</th><th>المستخلص</th><th className="n">المبلغ</th><th>ملاحظات</th></tr></thead>
          <tbody>{k.retentionMoves.map((m: any) => <tr key={m.id}><td>{m.date}</td><td>{m.kind === "HELD" ? (m.amount < 0 ? "أُلغيت مع المستخلص" : "حُجزت") : sub ? "صُرفت" : "حُصّلت"}</td><td className="num">{m.certificate || "—"}</td><td className={"n " + (m.kind === "HELD" ? "" : "pos")}>{money(m.amount)}</td><td>{m.notes || ""}</td></tr>)}</tbody></table></div>}</div></div>}
      {modal === "edit" && <ContractEditor contract={k} onClose={() => setModal(null)} onSaved={() => { setModal(null); reload(); }} />}
      {modal === "advance" && <AdvanceModal k={k} onClose={() => setModal(null)} onDone={() => { setModal(null); reload(); }} />}
      {modal === "vo" && <VariationModal k={k} onClose={() => setModal(null)} onDone={() => { setModal(null); reload(); setTab("vo"); }} />}
      {modal === "ret" && <RetentionModal k={k} onClose={() => setModal(null)} onDone={() => { setModal(null); reload(); setTab("ret"); }} />}
    </div>
  );
}

/** posts; when the owner's credit limit refuses it, a manager may post over it after confirming (the audit log keeps it) */
async function postOverCredit(url: string, body: any, canOverride: boolean) {
  try { return await api(url, { method: "POST", body }); } catch (e: any) {
    if (e?.code === "CREDIT_LIMIT" && canOverride && confirmDlg(e.message + "\n\nالترحيل مع تجاوز حد الائتمان؟ (يُسجل في سجل التدقيق)")) return api(url, { method: "POST", body: { ...body, overrideCreditLimit: true } });
    throw e;
  }
}

function AdvanceModal({ k, onClose, onDone }: { k: any; onClose: () => void; onDone: () => void }) {
  const { run, busy } = useAction();
  const { can } = useCompanyContext();
  const toast = useToast();
  const [amount, setAmount] = useState(String(Math.round(k.value * k.advancePct) / 100));
  const [date, setDate] = useState(today());
  const net = n0(amount), vat = Math.round(net * k.taxRate) / 100;
  return <Modal narrow title="فاتورة الدفعة المقدمة" onClose={onClose} footer={<><button className="btn" onClick={onClose}>إلغاء</button><button className="btn primary" data-advance-save disabled={busy || !(net > 0)} onClick={() => run(async () => { await postOverCredit(`/contracts/${k.id}/advance`, { amount: net, date }, can("override.credit")); toast("صدرت فاتورة الدفعة المقدمة"); onDone(); })}>إصدار الفاتورة</button></>}>
    <p className="small muted">{k.side === "CLIENT" ? "فاتورة ضريبية للمالك بالدفعة المقدمة؛ قيمتها التزام (دفعات مقدمة من عملاء العقود) لا إيراد، وتُسترد من المستخلصات بإشعار دائن عليها." : "فاتورة مشتريات من المقاول بالدفعة المقدمة؛ قيمتها أصل (دفعات مقدمة لمقاولي الباطن) تُسترد من مستخلصاته."}</p>
    <Field label={`المبلغ قبل الضريبة (${k.advancePct}% من ${money(k.value)})`}><NumInput data-advance-amount value={amount} onChange={(e: any) => setAmount(e.target.value)} /></Field>
    <Field label="التاريخ"><Input type="date" value={date} onChange={(e: any) => setDate(e.target.value)} /></Field>
    <p className="small">الضريبة {money(vat)} — الإجمالي <b>{money(net + vat)}</b></p>
  </Modal>;
}

function VariationModal({ k, onClose, onDone }: { k: any; onClose: () => void; onDone: () => void }) {
  const { run, busy } = useAction();
  const toast = useToast();
  const [f, setF] = useState({ title: "", reason: "", date: today() });
  const [lines, setLines] = useState<any[]>([{ key: "1", itemId: "", qtyDelta: "", code: "", description: "", unit: "", rate: "" }]);
  const upd = (key: string, p: any) => setLines(lines.map((x) => (x.key === key ? { ...x, ...p } : x)));
  const rateOf = (l: any) => (l.itemId ? n0(k.items.find((x: any) => x.id === l.itemId)?.rate) : n0(l.rate));
  const total = lines.reduce((a, l) => a + n0(l.qtyDelta) * rateOf(l), 0);
  const save = () => run(async () => { await api(`/contracts/${k.id}/variations`, { method: "POST", body: { ...f, lines: lines.map((l) => (l.itemId ? { itemId: l.itemId, qtyDelta: n0(l.qtyDelta) } : { code: l.code, description: l.description, unit: l.unit, qtyDelta: n0(l.qtyDelta), rate: n0(l.rate) })) } }); toast("حُفظ أمر التغيير مسودة — اعتمده ليدخل في العقد"); onDone(); });
  return <Modal wide title="أمر تغيير جديد" onClose={onClose} footer={<><button className="btn" onClick={onClose}>إلغاء</button><button className="btn primary" data-vo-save disabled={busy || !f.title.trim()} onClick={save}>حفظ</button></>}>
    <div className="form-grid"><Field label="العنوان"><Input data-vo-title value={f.title} onChange={(e: any) => setF({ ...f, title: e.target.value })} /></Field><Field label="السبب"><Input value={f.reason} onChange={(e: any) => setF({ ...f, reason: e.target.value })} /></Field><Field label="التاريخ"><Input type="date" value={f.date} onChange={(e: any) => setF({ ...f, date: e.target.value })} /></Field></div>
    <div className="table-wrap"><table className="tbl compact" data-vo-lines><thead><tr><th>البند</th><th>رقم البند الجديد</th><th>الوصف</th><th>الوحدة</th><th>الكمية (+ زيادة / − نقص)</th><th>السعر</th><th className="n">القيمة</th><th /></tr></thead>
      <tbody>{lines.map((l) => <tr key={l.key}>
        <td><Select aria-label="البند" data-vo-item value={l.itemId} onChange={(e: any) => upd(l.key, { itemId: e.target.value })}><option value="">— بند جديد —</option>{k.items.map((x: any) => <option key={x.id} value={x.id}>{x.code} — {x.description}</option>)}</Select></td>
        <td>{!l.itemId && <Input aria-label="رقم البند" data-vo-code value={l.code} onChange={(e: any) => upd(l.key, { code: e.target.value })} />}</td>
        <td>{!l.itemId && <Input aria-label="الوصف" data-vo-desc value={l.description} onChange={(e: any) => upd(l.key, { description: e.target.value })} />}</td>
        <td>{!l.itemId && <Input aria-label="الوحدة" value={l.unit} onChange={(e: any) => upd(l.key, { unit: e.target.value })} />}</td>
        <td><NumInput aria-label="الكمية" data-vo-qty value={l.qtyDelta} onChange={(e: any) => upd(l.key, { qtyDelta: e.target.value })} /></td>
        <td>{l.itemId ? <span className="num">{nn(rateOf(l), 4)}</span> : <NumInput aria-label="السعر" data-vo-rate value={l.rate} onChange={(e: any) => upd(l.key, { rate: e.target.value })} />}</td>
        <td className="n">{money(n0(l.qtyDelta) * rateOf(l))}</td><td><button className="link-btn" aria-label="حذف" onClick={() => setLines(lines.filter((x) => x.key !== l.key))}>✕</button></td></tr>)}</tbody>
      <tfoot><tr><td colSpan={6}><button className="btn sm" data-vo-add onClick={() => setLines([...lines, { key: String(Date.now()), itemId: "", qtyDelta: "", code: "", description: "", unit: "", rate: "" }])}>＋ سطر</button></td><td className="n"><b>{money(total)}</b></td><td /></tr></tfoot></table></div>
  </Modal>;
}

function RetentionModal({ k, onClose, onDone }: { k: any; onClose: () => void; onDone: () => void }) {
  const { run, busy } = useAction();
  const toast = useToast();
  const [amount, setAmount] = useState(String(k.retention.balance));
  const [accountId, setAccountId] = useState("");
  const [date, setDate] = useState(today());
  const sub = k.side === "SUBCONTRACT";
  return <Modal narrow title={sub ? "صرف المحتجزات لمقاول الباطن" : "تحصيل المحتجزات من المالك"} onClose={onClose} footer={<><button className="btn" onClick={onClose}>إلغاء</button><button className="btn primary" data-ret-save disabled={busy || !accountId || !(n0(amount) > 0)} onClick={() => run(async () => { await api(`/contracts/${k.id}/retention/release`, { method: "POST", body: { amount: n0(amount), accountId, date } }); toast("سُجّل"); onDone(); })}>تسجيل</button></>}>
    <Field label={`المبلغ (المتبقي ${money(k.retention.balance)})`}><NumInput data-ret-amount value={amount} onChange={(e: any) => setAmount(e.target.value)} /></Field>
    <Field label={sub ? "من الصندوق أو البنك" : "إلى الصندوق أو البنك"}><PayAccount data-ret-account value={accountId} onChange={setAccountId} /></Field>
    <Field label="التاريخ"><Input type="date" value={date} onChange={(e: any) => setDate(e.target.value)} /></Field>
  </Modal>;
}

/** 3.71.0: cancelling the last posted certificate — credit note on its invoice, debit note giving back the recovery */
function CancelCertModal({ c, onClose, onDone }: { c: any; onClose: () => void; onDone: () => void }) {
  const { run, busy } = useAction();
  const toast = useToast();
  const [reason, setReason] = useState("");
  const [date, setDate] = useState(today());
  return <Modal narrow title={`إلغاء المستخلص ${c.number}`} onClose={onClose} footer={<><button className="btn" onClick={onClose}>تراجع</button><button className="btn danger" data-cancel-save disabled={busy || !reason.trim()} onClick={() => run(async () => { await api(`/contract-certificates/${c.id}/cancel`, { method: "POST", body: { reason, date } }); toast("أُلغي المستخلص"); onDone(); })}>إلغاء المستخلص</button></>}>
    <p className="small">لا تُحذف الفاتورة الضريبية المرحّلة: يصدر <b>إشعار دائن</b> بكامل فاتورة المستخلص ({money(c.workValue)} وضريبتها){c.recoveryNet > 0 ? <>، و<b>إشعار مدين</b> على فاتورة الدفعة المقدمة يعيد ما استُرد ({money(c.recoveryNet)})</> : null}{c.retention > 0 ? <>، ويُعكس قيد المحتجزات ({money(c.retention)})</> : null}. ويبدأ المستخلص التالي من كميات المستخلص السابق.</p>
    <Field label="سبب الإلغاء"><Input data-cancel-reason value={reason} onChange={(e: any) => setReason(e.target.value)} placeholder="خطأ في الكميات المعتمدة" /></Field>
    <Field label="تاريخ الإلغاء"><Input type="date" value={date} onChange={(e: any) => setDate(e.target.value)} /></Field>
  </Modal>;
}

// ═══════════════════════════ a certificate ═══════════════════════════
export function CertificatePage() {
  const { id } = useParams();
  const nav = useNavigate();
  const toast = useToast();
  const { can } = useCompanyContext();
  const { data: c, reload } = useFetch<any>(`/contract-certificates/${id}`, [id]);
  const { run, busy } = useAction();
  const [edit, setEdit] = useState<Record<string, string> | null>(null);
  const [head, setHead] = useState<any>(null);
  const [cancel, setCancel] = useState(false);
  if (!c) return <Loading />;
  const draft = c.status === "DRAFT", sub = c.side === "SUBCONTRACT", W = can(sub ? "purchases.write" : "sales.write") && draft;
  const cum = edit || Object.fromEntries(c.lines.map((l: any) => [l.itemId, String(l.cumQty)]));
  const h = head || { date: c.date, periodFrom: c.periodFrom || "", periodTo: c.periodTo || "", isFinal: c.isFinal, approvedRef: c.approvedRef || "", notes: c.notes || "" };
  const dirty = !!edit || !!head;
  const lines = c.lines.map((l: any) => { const cq = n0(cum[l.itemId]); const tq = cq - l.prevQty; return { ...l, cumQty: cq, thisQty: tq, thisValue: Math.round(tq * l.rate * 100) / 100, cumValue: Math.round(cq * l.rate * 100) / 100 }; });
  const work = dirty ? lines.reduce((a: number, l: any) => a + l.thisValue, 0) : c.workValue;
  const save = (post = false) => run(async () => {
    let r = c;
    if (dirty) { r = await api(`/contract-certificates/${c.id}`, { method: "PUT", body: { ...h, lines: lines.map((l: any) => ({ itemId: l.itemId, cumQty: l.cumQty })) } }); setEdit(null); setHead(null); }
    if (post) { await postOverCredit(`/contract-certificates/${c.id}/post`, {}, can("override.credit")); toast(`رُحّل المستخلص — صدرت فاتورته${c.recoveryNet > 0 ? " وإشعار استرداد الدفعة المقدمة" : ""}`); } else toast("حُفظ المستخلص");
    reload();
  });
  return (
    <div className="grid" data-cert-page>
      <div className="toolbar no-print">
        <Link to={`/contracts/${c.contractId}?tab=certs`} className="btn sm ghost">→ العقد {c.contractNumber}</Link><div className="grow" />
        {W && <><button className="btn sm" data-cert-save disabled={busy || !dirty} onClick={() => save(false)}>حفظ المسودة</button>
          <button className="btn sm primary" data-cert-post disabled={busy} onClick={() => confirmDlg(`ترحيل المستخلص ${c.number}؟ تصدر فاتورة ${sub ? "المشتريات" : "المبيعات"} بأعمال الفترة${c.recoveryNet > 0 ? "، وإشعار دائن باسترداد الدفعة المقدمة" : ""}${c.retention > 0 ? "، ويُحجز الضمان" : ""}.`) && save(true)}>ترحيل المستخلص</button>
          <button className="btn sm danger" onClick={() => confirmDlg("حذف المستخلص المسودة؟") && run(async () => { await api(`/contract-certificates/${c.id}`, { method: "DELETE" }); nav(`/contracts/${c.contractId}?tab=certs`); })}>حذف</button></>}
        {c.cancellable && can(sub ? "purchases.write" : "sales.write") && <button className="btn sm danger" data-cert-cancel onClick={() => setCancel(true)}>إلغاء المستخلص</button>}
        <PrintBtn pdfName={`مستخلص ${c.number}`} />
      </div>
      {c.status === "CANCELLED" && <div className="card" data-cert-cancelled><div className="card-b small">
        <b>المستخلص ملغى</b>{c.cancelReason ? ` — ${c.cancelReason}` : ""}. أُلغيت فاتورته بإشعار دائن {c.cancelNoteId && <Link to={`/doc/${c.cancelNoteId}`}>{c.cancelNoteNumber}</Link>}
        {c.cancelDebitId && <> وأُعيد استرداد الدفعة المقدمة بإشعار مدين <Link to={`/doc/${c.cancelDebitId}`}>{c.cancelDebitNumber}</Link></>}{c.retention > 0 ? "، وعُكس قيد محتجزاته" : ""}.</div></div>}
      {cancel && <CancelCertModal c={c} onClose={() => setCancel(false)} onDone={() => { setCancel(false); reload(); }} />}
      <div className="card print-doc" data-cert-sheet>
        <div className="card-b">
          <div className="cert-head"><div><h2 style={{ margin: 0 }}>مستخلص أعمال {c.isFinal ? "ختامي " : ""}رقم {c.seq}</h2><div className="muted">{c.title} — عقد {c.contractNumber}</div></div>
            <div className="small" style={{ textAlign: "end" }}><div>{sub ? "مقاول الباطن" : "المالك"}: <b>{c.partnerName}</b>{c.partnerVat ? ` — ${c.partnerVat}` : ""}</div>{c.projectName && <div>المشروع: {c.projectName}</div>}<div>رقم المستخلص: <span className="num">{c.number}</span> — <span className={`badge ${draft ? "amber" : "green"}`}>{draft ? "مسودة" : "مرحَّل"}</span></div></div></div>
          {W ? <div className="form-grid no-print" style={{ marginTop: 10 }}>
            <Field label="تاريخ المستخلص"><Input type="date" value={h.date} onChange={(e: any) => setHead({ ...h, date: e.target.value })} /></Field>
            <Field label="الأعمال من"><Input type="date" value={h.periodFrom} onChange={(e: any) => setHead({ ...h, periodFrom: e.target.value })} /></Field>
            <Field label="حتى"><Input type="date" value={h.periodTo} onChange={(e: any) => setHead({ ...h, periodTo: e.target.value })} /></Field>
            <Field label="مرجع اعتماد الاستشاري / المالك"><Input data-cert-ref value={h.approvedRef} onChange={(e: any) => setHead({ ...h, approvedRef: e.target.value })} /></Field>
            <Field label="مستخلص ختامي" hint="يسترد كل ما بقي من الدفعة المقدمة ويُكمل العقد"><label className="row"><input type="checkbox" data-cert-final checked={!!h.isFinal} onChange={(e) => setHead({ ...h, isFinal: e.target.checked })} /> نعم</label></Field>
          </div> : <div className="small muted" style={{ marginTop: 6 }}>التاريخ {c.date}{c.periodTo ? ` — الأعمال حتى ${c.periodTo}` : ""}{c.approvedRef ? ` — اعتماد ${c.approvedRef}` : ""}</div>}
          <div className="table-wrap" style={{ marginTop: 10 }}><table className="tbl compact" data-cert-lines><thead><tr><th>البند</th><th>الوصف</th><th>الوحدة</th><th className="n">كمية العقد</th><th className="n">السعر</th><th className="n">السابق</th><th className="n">التراكمي حتى تاريخه</th><th className="n">الحالي</th><th className="n">قيمة الحالي</th><th className="n">القيمة التراكمية</th></tr></thead>
            <tbody>{lines.map((l: any) => <tr key={l.itemId} data-cert-line={l.code} className={l.thisQty < 0 || l.cumQty > l.qty ? "bad-row" : ""}>
              <td className="num">{l.code}</td><td>{l.description}</td><td>{l.unit || ""}</td><td className="n">{nn(l.qty, 3)}</td><td className="n">{nn(l.rate, 4)}</td><td className="n">{nn(l.prevQty, 3)}</td>
              <td className="n">{W ? <NumInput aria-label={`الكمية التراكمية ${l.code}`} data-cert-cum={l.code} style={{ width: 110 }} value={cum[l.itemId]} onChange={(e: any) => setEdit({ ...cum, [l.itemId]: e.target.value })} /> : nn(l.cumQty, 3)}</td>
              <td className="n">{nn(l.thisQty, 3)}</td><td className="n">{money(l.thisValue)}</td><td className="n">{money(l.cumValue)}</td></tr>)}</tbody>
            <tfoot><tr><td colSpan={8}>الإجمالي</td><td className="n"><b data-cert-work>{money(work)}</b></td><td className="n">{money(lines.reduce((a: number, l: any) => a + l.cumValue, 0))}</td></tr></tfoot></table></div>
          {dirty && <p className="small muted no-print">احفظ المسودة لتُحسب المحتجزات والاسترداد على الكميات الجديدة.</p>}
          <div className="cert-sum" data-cert-summary>
            <div><span>إجمالي الأعمال المنفذة حتى تاريخه</span><b className="num">{money(c.cumValue)}</b></div>
            <div><span>ناقصاً: ما صُرف في المستخلصات السابقة</span><b className="num">{money(c.prevValue)}</b></div>
            <div className="strong"><span>قيمة أعمال هذا المستخلص</span><b className="num">{money(c.workValue)}</b></div>
            <div><span>ضريبة القيمة المضافة {c.taxRate}%</span><b className="num">{money(c.workVat)}</b></div>
            {c.retention > 0 && <div><span>ناقصاً: محتجزات ضمان {c.retentionPct}%</span><b className="num neg">({money(c.retention)})</b></div>}
            {c.recoveryNet > 0 && <div><span>ناقصاً: استرداد الدفعة المقدمة شاملاً ضريبتها</span><b className="num neg">({money(c.recoveryNet + c.recoveryVat)})</b></div>}
            <div className="strong total"><span>الصافي المستحق {sub ? "للمقاول" : "من المالك"}</span><b className="num" data-cert-net>{money(c.netDue)}</b></div>
          </div>
          {!draft && <p className="small no-print">فاتورة المستخلص: {c.invoiceNumber ? <Link to={`/doc/${c.invoiceId}`}>{c.invoiceNumber}</Link> : "—"}{c.noteNumber && <> — إشعار استرداد الدفعة: <Link to={`/doc/${c.recoveryNoteId}`}>{c.noteNumber}</Link></>}</p>}
          {c.notes && <p className="small">ملاحظات: {c.notes}</p>}
          <div className="sign-row"><div>المهندس المشرف</div><div>{sub ? "مقاول الباطن" : "الاستشاري"}</div><div>المدير المالي</div></div>
        </div>
      </div>
    </div>
  );
}
