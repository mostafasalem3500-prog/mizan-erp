import { CUR, CFG } from "../shared/country";
import { Attachments } from "./Round28";
import React, { useEffect, useMemo, useState } from "react";
import { EntryPreview } from "./EntryPreview";
import { Link, useNavigate, useParams } from "react-router-dom";
import QRCode from "qrcode";
import { EtaBadge, EtaDocModal } from "./Egypt";
/** ETA verification link encoded in the QR of accepted Egyptian e-invoices / e-receipts. */
export const etaQrText = (d: any) => !d?.etaUuid ? "" : d.etaKind === "RECEIPT"
  ? `https://invoicing.eta.gov.eg/receipts/search/${d.etaUuid}/share/${(d.issuedAt ? new Date(d.issuedAt) : new Date(d.date + "T10:00:00+02:00")).toISOString().replace(/\.\d{3}Z$/, "Z")}#Total:${Number(d.total).toFixed(2)},IssuerRIN:${d.company?.vatNumber || ""}`
  : `https://invoicing.eta.gov.eg/documents/${d.etaUuid}/share/${d.etaLongId || ""}`;
import { amountToArabicWords } from "../shared/tafqeet";
import { useBase, api, q, DownloadBtn, useFetch, Money, money, Loading, Empty, Badge, KIND_AR, STATUS_AR, ZATCA_AR, TAX_AR, fmtDate, fmtDT, today, Modal, Field, Input, Select, NumInput, Picker, partnerFetcher, productFetcher, productFetcherFor, accountFetcher, useAction, useToast, useCompanyContext, ExportBtn, PrintBtn, useDebounce, confirmDlg, METHOD_AR, useUrlSearch, SearchBox, FilterInfo, PeriodFilter, useNewParam } from "../lib";
import { PartnerStatement } from "./Statements";
import { InvoicePaper } from "./InvoicePaper";
import { ReverseReturnModal } from "./Round340";
import { resolveTpl, allTemplates, isRoll, SIZE_AR } from "../shared/printTemplates";
import { RecordPanel } from "./RecordPanel";

const KIND_TITLE: Record<string, Record<string, string>> = {
  SALE: { QUOTATION: "عرض سعر", ORDER: "أمر بيع", INVOICE: "فاتورة ضريبية", CREDIT_NOTE: "إشعار دائن", DEBIT_NOTE: "إشعار مدين" },
  PURCHASE: { QUOTATION: "طلب عرض سعر", ORDER: "أمر شراء", INVOICE: "فاتورة مشتريات", CREDIT_NOTE: "مرتجع مشتريات (إشعار دائن)", DEBIT_NOTE: "إشعار مدين للمورد" },
};

// ─── list ──────────────────────────────────────────────────────────────────
export function DocumentsPage({ direction, kinds, title }: { direction: "SALE" | "PURCHASE"; kinds: string[]; title: string }) {
  const nav = useNavigate(); const base = useBase();
  const { can, me } = useCompanyContext();
  const [search, setSearch] = useUrlSearch();
  const [status, setStatus] = useState("");
  const [pay, setPay] = useState("");
  const [branchId, setBranchId] = useState("");
  const [channel, setChannel] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [partner, setPartner] = useState<any>(null);
  const [overdue, setOverdue] = useState(false);
  const [zatca, setZatca] = useState("");
  const [stmt, setStmt] = useState(false);
  const branches = useFetch<any[]>("/branches");
  const multiBranch = (branches.data?.length || 0) > 1;
  const [page, setPage] = useState(0);
  const dq = useDebounce(search);
  const [editor, setEditor] = useState<{ kind: string; id?: string } | null>(null);
  useNewParam((v) => { if (can(writePerm)) setEditor({ kind: v === "1" ? kinds.filter((k) => k !== "CREDIT_NOTE" && k !== "DEBIT_NOTE")[0] || kinds[0] : v }); });
  const { data, loading, reload } = useFetch(`/invoices${q({ direction, kind: kinds.join(","), q: dq, status, paymentStatus: pay, branchId: branchId || undefined, channel: channel || undefined, from, to, partnerId: partner?.id, overdue: overdue ? 1 : undefined, zatca, limit: 50, offset: page * 50 })}`);
  const writePerm = direction === "SALE" ? "sales.write" : "purchases.write";
  useEffect(() => setPage(0), [dq, status, pay, branchId, channel, from, to, partner?.id, overdue, zatca]);
  const active = !!(search || status || pay || branchId || channel || from || to || partner || overdue || zatca);
  const clear = () => { setSearch(""); setStatus(""); setPay(""); setBranchId(""); setChannel(""); setFrom(""); setTo(""); setPartner(null); setOverdue(false); setZatca(""); };
  const role = direction === "SALE" ? "CUSTOMER" : "SUPPLIER";
  return (
    <div className="card">
      <div className="card-h">
        <h3>{title} <span className="muted small">{data ? `(${data.total})` : ""}</span></h3>
        <div className="row">
          {can(writePerm) && kinds.map((k) => (k === "CREDIT_NOTE" || k === "DEBIT_NOTE") ? null : <button key={k} className="btn primary sm" onClick={() => setEditor({ kind: k })}>＋ {KIND_TITLE[direction][k]}</button>)}
          {kinds.includes("CREDIT_NOTE") && <span className="hint">يُنشأ الإشعار الدائن من داخل الفاتورة الأصلية</span>}
        </div>
      </div>
      <div className="card-b">
        <div className="toolbar">
          <SearchBox value={search} onChange={setSearch} placeholder="بحث بالرقم أو الاسم أو مرجع المورد" width={240} />
          <div style={{ minWidth: 220 }}><Picker value={partner} onChange={setPartner} fetcher={partnerFetcher(role)} label={(p: any) => p.name} placeholder={direction === "SALE" ? "كل العملاء" : "كل الموردين"} /></div>
          {partner && <button className="btn sm" onClick={() => setStmt(true)}>📄 كشف حساب {partner.name}</button>}
          <PeriodFilter from={from} to={to} onChange={(f, t) => { setFrom(f); setTo(t); }} />
          <Select value={status} onChange={(e) => setStatus(e.target.value)}><option value="">كل الحالات</option><option value="DRAFT">مسودة</option><option value="POSTED">مرحّل</option><option value="CONVERTED">محوّل</option></Select>
          {kinds.includes("INVOICE") && <Select value={pay} onChange={(e) => setPay(e.target.value)}><option value="">كل حالات السداد</option><option value="UNPAID">غير مسدد</option><option value="PARTIAL">جزئي</option><option value="PAID">مسدد</option></Select>}
          {multiBranch && <Select value={branchId} onChange={(e) => setBranchId(e.target.value)}><option value="">كل الفروع</option>{branches.data!.map((b: any) => <option key={b.id} value={b.id}>{b.name}</option>)}</Select>}
          {direction === "SALE" && kinds.includes("INVOICE") && <Select value={channel} onChange={(e) => setChannel(e.target.value)}><option value="">كل القنوات</option><option value="BACKOFFICE">المكتب</option><option value="POS">نقاط البيع</option><option value="SALLA">متجر سلة</option><option value="ZID">متجر زد</option><option value="API">الواجهة البرمجية</option></Select>}
          {kinds.includes("INVOICE") && <label className="check"><input type="checkbox" checked={overdue} onChange={(e) => setOverdue(e.target.checked)} /> المتأخرة فقط</label>}
          {direction === "SALE" && kinds.includes("INVOICE") && <Select value={zatca} onChange={(e) => setZatca(e.target.value)}><option value="">كل حالات الهيئة</option>{Object.entries(ZATCA_AR).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>}
          {data && <FilterInfo shown={data.total} total={data.total} active={active} onClear={clear} />}
          <div className="grow" />
          {data && <ExportBtn name={title} rows={() => data.rows.map((r: any) => ({ الرقم: r.number, النوع: KIND_AR[r.kind], الطرف: r.partnerName, التاريخ: r.date, الاستحقاق: r.dueDate, الحالة: STATUS_AR[r.status], "قبل الضريبة": r.taxable, الضريبة: r.vatTotal, الإجمالي: r.total, المسدد: r.amountPaid, الفرع: r.branchName || "" }))} />}
        </div>
        {loading && !data ? <Loading /> : !data?.rows.length ? <Empty /> : (
          <div className="table-wrap"><table className="tbl">
            <thead><tr><th>الرقم</th><th>التاريخ</th><th>{direction === "SALE" ? "العميل" : "المورد"}</th><th>النوع</th><th className="n">قبل الضريبة</th><th className="n">الضريبة</th><th className="n">الإجمالي</th><th className="n">المتبقي</th><th>الحالة</th><th>المستخدم</th>{direction === "SALE" && kinds.includes("INVOICE") && <th>الهيئة</th>}</tr></thead>
            <tbody>{data.rows.map((r: any) => (
              <tr key={r.id} className="clickable" onClick={() => r.status === "DRAFT" && (r.kind === "QUOTATION" || r.kind === "ORDER" || r.kind === "INVOICE") ? setEditor({ kind: r.kind, id: r.id }) : nav(`${base}/doc/${r.id}`)}>
                <td><b>{r.number}</b>{r.channel === "POS" && <span className="badge gray" style={{ marginInlineStart: 4 }}>POS</span>}{r.channel === "SALLA" && <span className="badge teal" style={{ marginInlineStart: 4 }}>سلة</span>}{r.channel === "ZID" && <span className="badge teal" style={{ marginInlineStart: 4 }}>زد</span>}{r.channel === "API" && <span className="badge blue" style={{ marginInlineStart: 4 }}>API</span>}{r.branchName && multiBranch && <div className="small muted">{r.branchName}</div>}{r.isDemo && <span className="badge amber" style={{ marginInlineStart: 4 }}>تجريبي</span>}</td>
                <td className="dt">{fmtDate(r.date)}</td><td>{r.partnerName}</td><td>{KIND_AR[r.kind]}</td>
                <td className="n"><Money v={r.taxable} /></td><td className="n"><Money v={r.vatTotal} /></td><td className="n"><b><Money v={r.total} /></b></td>
                <td className="n">{r.kind === "INVOICE" && r.status === "POSTED" ? <Money v={Number(r.total) - Number(r.amountPaid)} blankZero /> : ""}</td>
                <td><Badge s={r.status} /> {r.kind === "INVOICE" && r.status === "POSTED" && <Badge s={r.paymentStatus} />}{r.reversedBy && <span className="badge red">أُلغي</span>}{r.oversold && <span className="badge amber" title="بيع مع تخطي رصيد المخزون">تخطي رصيد</span>}</td><td className="small" data-issuer>{r.createdBy}{r.issuerNo && <span className="muted num"> #{r.issuerNo}</span>}</td>
                {direction === "SALE" && kinds.includes("INVOICE") && <td>{CFG.country === "EG" ? <EtaBadge s={r.etaStatus} /> : r.zatcaStatus && <Badge s={r.zatcaStatus} map={ZATCA_AR} />}</td>}
              </tr>))}
            </tbody>
            <tfoot><tr><td colSpan={6}>الإجمالي (المرحّل، صافي الإشعارات)</td><td className="n"><Money v={data.sum} /></td><td colSpan={3} /></tr></tfoot>
          </table></div>
        )}
        {data && data.total > 50 && <div className="row mt"><button className="btn sm" disabled={page === 0} onClick={() => setPage(page - 1)}>السابق</button><span className="muted">{page + 1} / {Math.ceil(data.total / 50)}</span><button className="btn sm" disabled={(page + 1) * 50 >= data.total} onClick={() => setPage(page + 1)}>التالي</button></div>}
      </div>
      {editor && <DocEditor direction={direction} kind={editor.kind} id={editor.id} onClose={(saved) => { setEditor(null); if (saved) reload(); }} />}
      {stmt && partner && <PartnerStatement partner={partner} role={role} onClose={() => setStmt(false)} />}
    </div>
  );
}

// ─── editor ────────────────────────────────────────────────────────────────
type Line = { key: number; last?: any; promotionId?: string | null; promoPct?: number; promoName?: string; baseDisc?: number; product: any | null; account?: any | null; description: string; qty: number; unitPrice: number; discountPct: number; taxCode: string; lotNo?: string; expiryDate?: string; uom?: { id: string; name: string; factor: number; salePrice?: number | null; purchasePrice?: number | null } | null };
const newLine = (): Line => ({ key: Math.random(), product: null, description: "", qty: 1, unitPrice: 0, discountPct: 0, taxCode: "S", uom: null });

function calc(l: Line, incl: boolean) {
  const rate = l.taxCode === "S" || l.taxCode === "IM" ? CFG.vatRate : 0;
  const gross = l.qty * l.unitPrice * (1 - l.discountPct / 100);
  let net = gross, vat = gross * rate / 100;
  if (incl && rate) { net = gross / (1 + rate / 100); vat = gross - net; }
  return { net: Math.round(net * 100) / 100, vat: Math.round(vat * 100) / 100, rcVat: l.taxCode === "RC" ? Math.round(gross * CFG.vatRate) / 100 : 0 };
}

export function DocEditor({ direction, kind, id, onClose, originId, prefill, revise, crmOppId }: { direction: "SALE" | "PURCHASE"; kind: string; id?: string; onClose: (saved?: boolean) => void; originId?: string; prefill?: any; revise?: { amountPaid: number; revision: number }; crmOppId?: string }) {
  const { me, can } = useCompanyContext();
  const toast = useToast();
  const nav = useNavigate(); const base = useBase();
  const { run, busy } = useAction();
  const [partner, setPartner] = useState<any>(null);
  const [date, setDate] = useState(today());
  const [dueDate, setDueDate] = useState("");
  const [notes, setNotes] = useState("");
  const [supplierRef, setSupplierRef] = useState("");
  const [costCenterId, setCostCenterId] = useState("");
  const centres = useFetch<any[]>("/cost-centers");
  // 3.63.0: the sales representative; untouched on a new document the server takes the customer's (or the user's own)
  const reps = useFetch<any[]>(direction === "SALE" ? "/sales-reps" : null);
  const [repId, setRepId] = useState<string | null | undefined>(undefined);
  const [reason, setReason] = useState("");
  const [revReason, setRevReason] = useState("");
  const [incl, setIncl] = useState(direction === "SALE" && !!me.company.pricesIncludeVat);
  const [lines, setLines] = useState<Line[]>([newLine()]);
  const [loaded, setLoaded] = useState(!id);
  const [newPartner, setNewPartner] = useState(false);
  const isSale = direction === "SALE";
  const lineFetcher = useMemo(() => productFetcherFor(isSale ? "sale" : "buy"), [isSale]);
  const isNote = kind === "CREDIT_NOTE" || kind === "DEBIT_NOTE";
  const { data: currencies } = useFetch("/currencies");
  const [currency, setCurrency] = useState(CFG.currency);
  const [rate, setRate] = useState<number>(1);
  const [priceList, setPriceList] = useState<any>(null);
  const whs = useFetch<any[]>("/warehouse-options");
  const [warehouseId, setWarehouseId] = useState("");
  const fc = currency !== CFG.currency;
  const sym = (currencies || []).find((c: any) => c.code === currency)?.symbol || currency;
  // partner defaults: currency (foreign suppliers/customers) and price list (customers)
  useEffect(() => {
    if (!partner || id || isNote) return;
    const cur = partner.currency && partner.currency !== CFG.currency ? partner.currency : CFG.currency;
    setCurrency(cur);
    if (cur !== CFG.currency) api(`/currencies/${cur}/rate${q({ date })}`).then((r) => setRate(Number(r.rate))).catch(() => undefined); else setRate(1);
    if (isSale && partner.priceListId) api(`/price-lists/${partner.priceListId}`).then(setPriceList).catch(() => setPriceList(null)); else setPriceList(null);
  }, [partner?.id]);
  const changeCurrency = async (cur: string) => { setCurrency(cur); if (cur === CFG.currency) setRate(1); else try { const r = await api(`/currencies/${cur}/rate${q({ date })}`); setRate(Number(r.rate)); } catch {} };
  useEffect(() => {
    if (prefill) { setPartner(prefill.partner); if (prefill.lines) setLines(prefill.lines); setReason(prefill.reason || ""); setLoaded(true); return; }
    if (!id) return;
    api(`/invoices/${id}`).then((d) => {
      setPartner(d.partner || { id: d.partnerId, name: d.partnerName });
      setDate(d.date); setDueDate(d.dueDate || ""); setNotes(d.notes || ""); setSupplierRef(d.supplierRef || ""); setCostCenterId(d.costCenterId || ""); setRepId(d.direction === "SALE" ? d.salesRepId || null : undefined); setReason(d.reason || "");
      setCurrency(d.currency || CFG.currency); setRate(Number(d.exchangeRate) || 1); setWarehouseId(d.warehouseId || "");
      if (d.priceListId) api(`/price-lists/${d.priceListId}`).then(setPriceList).catch(() => undefined);
      setLines(d.lines.map((l: any) => ({ key: Math.random(), promotionId: l.promotionId || null, promoPct: l.promotionId && Number(l.qty) * Number(l.unitPrice) ? Math.round((Number(l.promoDiscount || 0) / (Number(l.qty) * Number(l.unitPrice))) * 1e6) / 1e4 : 0, product: l.productId ? { id: l.productId, name: l.description, sku: l.sku, unit: l.unit, uoms: [], trackLots: l.trackLots } : null, account: l.accountId ? { id: l.accountId } : null, description: l.description, qty: Number(l.qty), unitPrice: Number(l.fcUnitPrice ?? l.unitPrice), discountPct: Number(l.discountPct), taxCode: l.taxCode, lotNo: l.lotNo || "", expiryDate: l.expiryDate ? String(l.expiryDate).slice(0, 10) : "", uom: l.uomId ? { id: l.uomId, name: l.uom, factor: Number(l.factor) } : null })));
      setLoaded(true);
    }).catch((e) => toast(e.message, "err"));
  }, [id]);
  // unsaved work is kept in the browser and offered back when the form is opened again (new documents only)
  const autosave = !id && !prefill && !originId && !revise;
  const draftKey = `mz_unsaved_${me.company.id}_${direction}_${kind}`;
  const [restore, setRestore] = useState<any>(() => { if (!autosave) return null; try { const x = JSON.parse(localStorage.getItem(draftKey) || "null"); return x && Date.now() - x.at < 7 * 864e5 && (x.lines || []).some((l: any) => l.product || String(l.description || "").trim()) ? x : null; } catch { return null; } });
  useEffect(() => {
    if (!autosave || restore) return;
    const has = lines.some((l) => l.product || String(l.description || "").trim());
    const h = setTimeout(() => { try { if (has) localStorage.setItem(draftKey, JSON.stringify({ at: Date.now(), partner, date, dueDate, notes, supplierRef, costCenterId, warehouseId, lines })); } catch { /* storage full or blocked */ } }, 700);
    return () => clearTimeout(h);
  }, [partner, date, dueDate, notes, supplierRef, costCenterId, warehouseId, lines, restore]);
  const forgetDraft = () => { try { localStorage.removeItem(draftKey); } catch { /* blocked */ } };
  const restoreDraft = () => { const x = restore; setPartner(x.partner || null); setDate(x.date || today()); setDueDate(x.dueDate || ""); setNotes(x.notes || ""); setSupplierRef(x.supplierRef || ""); setCostCenterId(x.costCenterId || ""); setWarehouseId(x.warehouseId || ""); setLines((x.lines || []).map((l: any) => ({ ...l, key: Math.random() }))); setRestore(null); toast("استُعيدت المسودة غير المحفوظة", "ok"); };
  const totals = useMemo(() => {
    let net = 0, vat = 0, rc = 0, customs = 0;
    for (const l of lines) { const c = calc(l, incl); net += c.net; vat += c.vat; rc += c.rcVat; if (!isSale && l.taxCode === "IM") customs += c.vat; }
    return { net: Math.round(net * 100) / 100, vat: Math.round(vat * 100) / 100, total: Math.round((net + vat - customs) * 100) / 100, rc, customs: Math.round(customs * 100) / 100 };
  }, [lines, incl]);
  const upd = (k: number, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === k ? { ...l, ...patch } : l)));
  const listPrice = (p: any, qty = 1) => {
    if (!priceList || !isSale) return null;
    if (priceList.kind === "DISCOUNT") return Math.round(Number(p.salePrice) * (1 - Number(priceList.discountPct) / 100) * 10000) / 10000;
    const items = (priceList.items || []).filter((i: any) => i.productId === p.id && Number(i.minQty) <= qty).sort((a: any, b: any) => Number(a.minQty) - Number(b.minQty));
    return items.length ? Number(items[items.length - 1].price) : null;
  };
  const unitPriceFor = (p: any, u: any | null) => {
    const base = isSale ? listPrice(p) ?? Number(p.salePrice) : Number(p.purchasePrice) || Number(p.avgCost) || 0;
    const packed = u ? (isSale ? (u.salePrice !== null && u.salePrice !== undefined ? Number(u.salePrice) : base * Number(u.factor)) : (u.purchasePrice !== null && u.purchasePrice !== undefined ? Number(u.purchasePrice) : base * Number(u.factor))) : base;
    return fc ? Math.round((packed / rate) * 10000) / 10000 : Math.round(packed * 10000) / 10000;
  };
  const pickProduct = (k: number, p: any, u: any | null = null) => {
    if (!p) return upd(k, { product: null, uom: null });
    upd(k, { product: p, uom: u, description: p.name + (u ? ` — ${u.name}` : ""), unitPrice: unitPriceFor(p, u), taxCode: isSale || p.taxCode !== "S" ? p.taxCode : "S", last: null });
    // what this customer last paid for it / what this supplier last charged — a hint under the price, never applied by itself
    if (partner?.id && kind !== "CREDIT_NOTE" && kind !== "DEBIT_NOTE" && !fc) api(`/products/${p.id}/last-price${q({ partnerId: partner.id, direction })}`).then((r) => { if (r?.last) setLines((ls) => ls.map((x) => (x.key === k && x.product?.id === p.id ? { ...x, last: r.last } : x))); }).catch(() => undefined);
  };
  const lastFor = (l: Line) => { const x = (l as any).last; if (!x) return null; const f = Number(l.uom?.factor || 1), tr = incl && l.taxCode === "S" ? 1 + CFG.vatRate / 100 : 1; return Math.round(x.price * f * tr * 10000) / 10000; };
  const body = () => ({ direction, kind, date, dueDate: dueDate || null, partnerId: partner?.id, notes, supplierRef: supplierRef || null, costCenterId: costCenterId || null, ...(crmOppId ? { crmOppId } : {}), ...(direction === "SALE" && repId !== undefined ? { salesRepId: repId } : {}), reason: reason || null, originId: originId || null, pricesIncludeVat: incl, currency, exchangeRate: fc ? rate : 1, priceListId: priceList?.id || null, warehouseId: warehouseId || undefined,
    lines: lines.filter((l) => l.product || l.description).map((l) => ({ productId: l.product?.id || null, accountId: l.account?.id || null, description: l.description, qty: l.qty, unitPrice: l.unitPrice, discountPct: l.discountPct, taxCode: l.taxCode, uomId: l.uom?.id || null, lotNo: l.lotNo || null, expiryDate: l.expiryDate || null, promotionId: l.promotionId || null, promoPct: l.promoPct || 0 })) });
  /** Sales: apply the offers valid on the document date (best offer per line, on top of the manual discount). */
  const applyOffers = () => run(async () => {
    const ls = lines.filter((l) => l.product);
    if (!ls.length) throw new Error("أضف أصنافاً أولاً");
    const r = await api("/promotions/apply", { body: { date, lines: ls.map((l) => ({ productId: l.product.id, qty: l.qty, unitPrice: l.unitPrice })) } });
    let n = 0;
    setLines((all) => all.map((l) => {
      const i = ls.findIndex((x) => x.key === l.key); if (i < 0) return l;
      const h = r.hits[i]; const base = l.baseDisc ?? (l.promotionId && (l.promoPct || 0) < 100 ? Math.max(0, Math.round((100 - ((100 - l.discountPct) * 100) / (100 - (l.promoPct || 0))) * 1e4) / 1e4) : l.discountPct);
      if (h) n++;
      return h ? { ...l, baseDisc: base, promotionId: h.promotionId, promoPct: h.pct, promoName: h.name, discountPct: combinePct(base, h.pct) } : { ...l, baseDisc: undefined, promotionId: null, promoPct: 0, promoName: undefined, discountPct: base };
    }));
    toast(n ? `طُبّق ${n} عرض على الأصناف` : "لا توجد عروض سارية على هذه الأصناف في تاريخ المستند", n ? "ok" : "info");
  });
  const saveRevision = () => run(async () => {
    if (!partner) throw new Error("اختر المورد");
    if (revReason.trim().length < 5) throw new Error("اكتب سبب التعديل (5 أحرف على الأقل) — يُحفظ في سجل المراجعة");
    if (!confirmDlg(`سيُعكس القيد الأصلي ويُعاد ترحيل الفاتورة بنفس الرقم بإجمالي ${money(totals.total)} ${CUR()}، مع تعديل المخزون. متابعة؟`)) return;
    const r = await api(`/invoices/${id}/revise`, { body: { ...body(), revisionReason: revReason.trim() } });
    toast(`تم تعديل الفاتورة (تعديل رقم ${r.revision})${r.cogsAdjustment ? ` — فرق سعر الكميات المباعة ${money(r.cogsAdjustment)} حُمّل على تكلفة المبيعات` : ""}`, "ok");
    onClose(true);
  });
  const [savedId, setSavedId] = useState<string | undefined>(id);
  const [prevE, setPrevE] = useState<any>(null);
  const storeDraft = async () => {
    if (!partner) throw new Error(isSale ? "اختر العميل" : "اختر المورد");
    const d = savedId ? await api(`/invoices/${savedId}`, { method: "PUT", body: body() }) : await api("/invoices", { body: body() });
    setSavedId(d.id); return d;
  };
  const preview = () => run(async () => { const d = await storeDraft(); setPrevE(await api(`/invoices/${d.id}/preview-entry`, { body: {} })); });
  const save = (post: boolean) => run(async () => {
    const d = await storeDraft();
    if (autosave) forgetDraft();
    if (post) {
      if (!confirmDlg(`ترحيل ${KIND_TITLE[direction][kind]} بإجمالي ${money(totals.total)} ${CUR()}؟ لا يمكن تعديل المستند بعد الترحيل.`)) { onClose(true); return; }
      // above the member's limit the draft is kept and sent for approval: the editor closes on it
      try { await postWithCreditCheck(d.id, can("override.credit")); } catch (e: any) { if (e?.code === "PENDING_APPROVAL") { toast(e.message, "ok"); onClose(true); return; } throw e; }
      toast("تم الترحيل وإنشاء القيد المحاسبي", "ok");
      onClose(true);
      nav(`${base}/doc/${d.id}`);
    } else if (kind === "QUOTATION" || kind === "ORDER") {
      // a saved quotation / order opens as its own document page (print, PDF, share, copy, convert)
      toast(`تم حفظ ${KIND_TITLE[direction][kind]} ${d.number}`, "ok"); onClose(true);
      if (!window.location.pathname.endsWith(`/doc/${d.id}`)) nav(`${base}/doc/${d.id}`);
    } else { toast("تم الحفظ كمسودة", "ok"); onClose(true); }
  });
  const barcodeAdd = async (code: string) => {
    const r = await api(`/products${q({ barcode: code, limit: 1 })}`);
    if (r[0]) { const u = (r[0].uoms || []).find((x: any) => x.barcode === code) || null; const empty = lines.find((l) => !l.product && !l.description); if (empty) pickProduct(empty.key, r[0], u); else { const l = newLine(); setLines((ls) => [...ls, l]); setTimeout(() => pickProduct(l.key, r[0], u), 0); } } else toast("لا يوجد صنف بهذا الباركود", "err");
  };
  if (!loaded) return <Modal title="..." onClose={onClose}><Loading /></Modal>;
  return (
    <Modal wide title={revise ? `تعديل ${KIND_TITLE[direction][kind]} مرحّلة` : `${id ? "تعديل" : "إنشاء"} ${KIND_TITLE[direction][kind]}`} onClose={() => onClose()} footer={<>
      <div className="grow row"><span className="muted">قبل الضريبة</span><b><Money v={totals.net} /></b><span className="muted">الضريبة</span><b><Money v={totals.vat} /></b>{totals.rc > 0 && <span className="muted small">احتساب عكسي: {money(totals.rc * (fc ? rate : 1))} {CUR()}</span>}{totals.customs > 0 && <span className="muted small">منها ضريبة استيراد تُسدد للجمارك: {money(totals.customs * (fc ? rate : 1))} {CUR()}</span>}<span className="muted">{totals.customs > 0 ? "المستحق للمورد" : "الإجمالي"}</span><b style={{ fontSize: 18, color: "var(--primary)" }}><Money v={totals.total} /> {fc ? sym : ""}</b>{fc && <span className="muted small">= {money(totals.total * rate)} {CUR()} @ {rate}</span>}</div>
      <button className="btn" onClick={() => onClose()}>إلغاء</button>
      {revise ? <button className="btn primary" disabled={busy} onClick={saveRevision}>حفظ التعديل وإعادة الترحيل ✓</button> : <>
      <button className="btn" disabled={busy} onClick={() => save(false)}>حفظ مسودة</button>
      {(kind === "INVOICE" || isNote) && <button className="btn" disabled={busy} onClick={preview} title="يحفظ المسودة ثم يعرض القيد الذي سيُسجَّل، دون ترحيل">معاينة القيد</button>}
      {(kind === "INVOICE" || isNote) && <button className="btn primary" disabled={busy} onClick={() => save(true)}>حفظ وترحيل ✓</button>}
      {(kind === "QUOTATION" || kind === "ORDER") && <button className="btn primary" disabled={busy} onClick={() => save(false)}>حفظ</button>}</>}
    </>}>
      {restore && <div className="alert info row" style={{ gap: 10, alignItems: "center", marginBottom: 10 }} data-restore-draft><span className="grow">لديك {KIND_TITLE[direction][kind]} لم يُحفظ{restore.partner?.name ? ` لـ«${restore.partner.name}»` : ""} — {(restore.lines || []).filter((l: any) => l.product || l.description).length} بند، منذ {Math.max(1, Math.round((Date.now() - restore.at) / 60000))} دقيقة.</span><button className="btn sm primary" onClick={restoreDraft} data-restore-yes>استعادة</button><button className="btn sm ghost" onClick={() => { forgetDraft(); setRestore(null); }}>تجاهل</button></div>}
      {prevE && <Modal wide title="معاينة القيد قبل الترحيل" onClose={() => setPrevE(null)} footer={<><div className="grow" /><button className="btn" onClick={() => setPrevE(null)}>رجوع للتعديل</button></>}><div className="small muted mb">حُفظت الفاتورة مسودة.</div><EntryPreview prev={prevE} /></Modal>}
      {revise && <div className="alert info small mb">تعديل فاتورة مشتريات مرحّلة: يُعكس القيد الأصلي ويُعاد الترحيل <b>بنفس رقم الفاتورة</b>، وتُعكس كميات المخزون وتُستلم من جديد. فرق السعر على الكميات المباعة يُحمّل على تكلفة المبيعات. يُحفظ التعديل في سجل المراجعة مع سببه وصورة قبل/بعد.{revise.amountPaid > 0 && <> المسدد على الفاتورة {money(revise.amountPaid)} {CUR()} يبقى مخصصاً لها — لا يمكن تغيير المورد أو تخفيض الإجمالي عنه.</>}</div>}
      {revise && <Field label="سبب التعديل (إلزامي — سجل المراجعة)"><Input autoFocus value={revReason} onChange={(e) => setRevReason(e.target.value)} placeholder="مثال: خطأ في سعر الوحدة مقارنة بفاتورة المورد رقم ..." /></Field>}
      <div className="form-grid">
        <Field label={isSale ? "العميل" : "المورد"} span2>
          <Picker value={partner} onChange={setPartner} fetcher={partnerFetcher(isSale ? "CUSTOMER" : "SUPPLIER")} label={(p: any) => `${p.name}${p.vatNumber ? " · " + p.vatNumber : ""}`} placeholder="ابحث بالاسم أو الجوال أو الرقم الضريبي" autoFocus={!id} allowClear={!isNote} onCreate={() => setNewPartner(true)} />
        </Field>
        <Field label="التاريخ"><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
        {kind !== "QUOTATION" && <Field label="تاريخ الاستحقاق"><Input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} /></Field>}
        {(whs.data?.length || 0) > 1 && !isNote && <Field label={isSale ? "يُصرف من مستودع / فرع" : "يُستلم في مستودع / فرع"}><Select value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)}><option value="">تلقائي{whs.data![0]?.mine ? " (مستودع فرعي)" : " (المستودع الافتراضي)"}</option>{whs.data!.map((w: any) => <option key={w.id} value={w.id}>{w.name}{w.branchName ? ` — ${w.branchName}` : ""}</option>)}</Select></Field>}
        {!isSale && <Field label="رقم فاتورة المورد"><Input value={supplierRef} onChange={(e) => setSupplierRef(e.target.value)} dir="ltr" /></Field>}
        {direction === "SALE" && (reps.data?.length || 0) > 0 && <Field label="المندوب" hint="تُحسب له عمولته من هذا المستند ويُطبع اسمه عليه"><Select data-doc-rep value={repId === undefined ? "auto" : repId || ""} onChange={(e) => setRepId(e.target.value === "auto" ? undefined : e.target.value || null)}>{repId === undefined && <option value="auto">تلقائي — مندوب العميل{(partner as any)?.salesperson ? `: ${(partner as any).salesperson}` : ""}</option>}<option value="">— بلا مندوب —</option>{reps.data!.filter((r: any) => r.isActive || r.id === repId).map((r: any) => <option key={r.id} value={r.id}>{r.name}</option>)}</Select></Field>}
        {(centres.data?.length || 0) > 0 && <Field label="مركز التكلفة / المشروع" hint="تدخل إيرادات وتكاليف هذا المستند في تقرير المركز"><Select value={costCenterId} onChange={(e) => setCostCenterId(e.target.value)}><option value="">— بلا —</option>{centres.data!.filter((c: any) => c.isActive || c.id === costCenterId).map((c: any) => <option key={c.id} value={c.id}>{c.code} — {c.name}</option>)}</Select></Field>}
        {isNote && <Field label="سبب الإشعار (إلزامي للهيئة)" span2><Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="مثال: إرجاع بضاعة / خطأ في السعر" /></Field>}
        <Field label="العملة"><div className="row" style={{ gap: 6 }}><Select value={currency} disabled={isNote} onChange={(e) => changeCurrency(e.target.value)} style={{ width: 110 }}>{(currencies || [{ code: CFG.currency }]).filter((c: any) => c.isActive !== false).map((c: any) => <option key={c.code} value={c.code}>{c.code}</option>)}</Select>{fc && <NumInput title={`سعر الصرف: ${CFG.currencySymbol} لكل وحدة`} value={rate} disabled={isNote} onChange={(e) => setRate(Number(e.target.value) || 0)} style={{ width: 100 }} />}</div></Field>
        <Field label="خيارات"><label className="check"><input type="checkbox" checked={incl} onChange={(e) => setIncl(e.target.checked)} /> الأسعار شاملة الضريبة</label>{priceList && <div className="small" style={{ color: "var(--primary)" }}>قائمة الأسعار: {priceList.name}{priceList.kind === "DISCOUNT" ? ` (خصم ${priceList.discountPct}%)` : ""}</div>}</Field>
        {isSale && <Field label="مسح باركود"><Input placeholder="امسح أو اكتب ثم Enter" dir="ltr" onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); const v = (e.target as HTMLInputElement).value.trim(); if (v) { barcodeAdd(v); (e.target as HTMLInputElement).value = ""; } } }} /></Field>}
      </div>
      <div className="table-wrap mt"><table className="tbl compact">
        <thead><tr><th style={{ width: "34%" }}>الصنف / البيان</th><th style={{ width: 90 }}>الكمية</th><th style={{ width: 120 }}>السعر{fc ? ` (${sym})` : ""}</th><th style={{ width: 80 }}>خصم %</th><th style={{ width: 140 }}>الضريبة</th><th className="n">الصافي</th><th className="n">الضريبة</th><th className="n">الإجمالي</th><th /></tr></thead>
        <tbody>{lines.map((l) => { const c = calc(l, incl); return (
          <tr key={l.key}>
            <td>
              {isNote || (kind === "INVOICE" && !isSale && !l.product && l.description) ? null : null}
              <Picker value={l.product} onChange={(p) => pickProduct(l.key, p)} fetcher={lineFetcher} label={(p: any) => `${p.name}${p.sku ? " (" + p.sku + ")" : ""}`} placeholder="ابحث عن صنف (أو اكتب بياناً حراً أدناه)" renderItem={(p: any) => <div className="row between"><span>{p.name} <span className="muted small">{p.sku}</span></span><span className="num small">{money(isSale ? p.salePrice : p.purchasePrice)}{p.type === "STOCK" ? ` · متاح ${Number(p.qty)}` : ""}</span></div>} />
              <Input style={{ marginTop: 4 }} placeholder="البيان" value={l.description} onChange={(e) => upd(l.key, { description: e.target.value })} />
              {!isSale && l.product?.trackLots && kind !== "CREDIT_NOTE" && <div className="row" style={{ marginTop: 4, gap: 4 }}><Input placeholder="رقم الدفعة (Lot)" dir="ltr" value={l.lotNo || ""} onChange={(e) => upd(l.key, { lotNo: e.target.value })} /><Input type="date" title="تاريخ الانتهاء" value={l.expiryDate || ""} onChange={(e) => upd(l.key, { expiryDate: e.target.value })} /></div>}
              {!isSale && !l.product && <div style={{ marginTop: 4 }}><Picker value={l.account || null} onChange={(a) => upd(l.key, { account: a })} fetcher={accountFetcher((a) => a.type === "EXPENSE" || a.type === "ASSET")} label={(a: any) => `${a.code} ${a.nameAr}`} placeholder="حساب المصروف/الأصل (للبنود غير المخزنية)" /></div>}
            </td>
            <td><NumInput value={l.qty} min={0} onChange={(e) => { const qty = Number(e.target.value); const lp = l.product && !l.uom && priceList?.kind === "FIXED" ? listPrice(l.product, qty) : null; upd(l.key, { qty, ...(lp !== null && lp !== undefined ? { unitPrice: fc ? Math.round((lp / rate) * 10000) / 10000 : lp } : {}) }); }} />
              {l.product && (l.product.uoms?.length > 0 || l.uom) && <Select style={{ marginTop: 4 }} value={l.uom?.id || ""} onChange={(e) => { const u = (l.product.uoms || []).find((x: any) => x.id === e.target.value) || null; if (!u && e.target.value) return; pickProduct(l.key, l.product, u); }}><option value="">{l.product.unit || "وحدة"}</option>{(l.product.uoms || []).map((u: any) => <option key={u.id} value={u.id}>{u.name} ({Number(u.factor)})</option>)}{l.uom && !(l.product.uoms || []).some((u: any) => u.id === l.uom!.id) && <option value={l.uom.id}>{l.uom.name} ({l.uom.factor})</option>}</Select>}</td>
            <td><NumInput value={l.unitPrice} min={0} onChange={(e) => upd(l.key, { unitPrice: Number(e.target.value) })} />
              {(() => { const lp = lastFor(l); return lp !== null && Math.abs(lp - Number(l.unitPrice)) > 0.00005 ? <button type="button" className="btn-link small" data-last-price title={`${(l as any).last.number} — ${fmtDate((l as any).last.date)}`} onClick={() => upd(l.key, { unitPrice: lp })}>{isSale ? "آخر سعر له" : "آخر سعر منه"}: {money(lp)}</button> : null; })()}</td>
            <td><NumInput value={l.discountPct} min={0} max={100} onChange={(e) => upd(l.key, { discountPct: Number(e.target.value) })} /></td>
            <td><Select value={l.taxCode} onChange={(e) => upd(l.key, { taxCode: e.target.value })}>{(isSale ? ["S", "Z", "X", "E", "O"] : ["S", "IM", "RC", "Z", "E", "O"]).map((t) => <option key={t} value={t}>{TAX_AR[t]}</option>)}</Select></td>
            <td className="n"><Money v={c.net} /></td><td className="n"><Money v={c.vat} /></td><td className="n"><b><Money v={c.net + c.vat} /></b></td>
            <td><button className="btn ghost sm" onClick={() => setLines((ls) => ls.length > 1 ? ls.filter((x) => x.key !== l.key) : [newLine()])}>✕</button></td>
          </tr>); })}
        </tbody>
      </table></div>
      <div className="row mt"><button className="btn sm" onClick={() => setLines((ls) => [...ls, newLine()])}>＋ سطر</button>{direction === "SALE" && ["INVOICE", "QUOTATION", "ORDER"].includes(kind) && <button className="btn sm" disabled={busy} onClick={applyOffers}>🎁 تطبيق العروض</button>}{lines.some((l) => l.promotionId) && <span className="small muted">{lines.filter((l) => l.promotionId).map((l) => l.promoName).filter(Boolean).join("، ") || "عروض مطبقة"}</span>}</div>
      <Field label="ملاحظات"><textarea className="input" value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
      {newPartner && <QuickPartner role={isSale ? "CUSTOMER" : "SUPPLIER"} onClose={(p) => { setNewPartner(false); if (p) setPartner(p); }} />}
    </Modal>
  );
}

export { QuickPartner } from "./PartnerEditor";
import { QuickPartner } from "./PartnerEditor";
import { combinePct } from "../shared/promoEngine";

// ─── view / print ──────────────────────────────────────────────────────────
export function DocumentView() {
  const { id } = useParams();
  const nav = useNavigate(); const base = useBase();
  const toast = useToast();
  const { can } = useCompanyContext();
  const { data: d, loading, reload } = useFetch(id ? `/invoices/${id}` : null);
  const [prev, setPrev] = useState<any>(null);
  const [qr, setQr] = useState("");
  const [layout, setLayout] = useState<string>(""); // "" = the establishment's default template
  const [revRet, setRevRet] = useState(false);
  const [cn, setCn] = useState<any>(null);
  const [pay, setPay] = useState(false);
  const [landed, setLanded] = useState(false);
  const [customs, setCustoms] = useState(false);
  const [pstmt, setPstmt] = useState(false);
  const [edit, setEdit] = useState(false);
  const [fix, setFix] = useState(false);
  const [rev, setRev] = useState<any>(null);
  const [revOpen, setRevOpen] = useState(false);
  const [voucher, setVoucher] = useState(false);
  const extras = useFetch(id ? `/invoices/${id}/extras` : null, [d?.status, d?.revision]);
  const revs = useFetch<any[]>(id && d?.direction === "PURCHASE" && Number(d?.revision) > 0 ? `/invoices/${id}/revisions` : null, [d?.revision]);
  const mail = useFetch("/mail/status");
  const { run, busy } = useAction();
  const qrText = d?.qr || etaQrText(d);
  useEffect(() => { if (qrText) QRCode.toDataURL(qrText, { margin: 0, width: 140 }).then(setQr); else setQr(""); }, [qrText]);
  const [etaOpen, setEtaOpen] = useState(false);
  if (loading || !d) return <Loading />;
  const isSale = d.direction === "SALE";
  const title = KIND_TITLE[d.direction][d.kind];
  const c = d.company;
  const remaining = Number(d.total) - Number(d.amountPaid);
  const post = () => run(async () => { if (!confirmDlg("ترحيل المستند؟")) return; await postWithCreditCheck(d.id, can("users.write")); reload(); }, "تم الترحيل");
  const convert = (kind: string) => run(async () => { const r = await api(`/invoices/${d.id}/convert`, { body: { kind } }); nav(`${base}/doc/${r.id}`); }, "تم التحويل");
  const del = () => run(async () => { if (!confirmDlg("حذف المسودة؟")) return; await api(`/invoices/${d.id}`, { method: "DELETE" }); nav(-1); }, "تم الحذف");
  const creditNote = () => run(async () => { const draft = await api(`/invoices/${d.id}/credit-note`, { body: {} }); setCn(draft); });
  const copy = (kind?: string) => run(async () => { const r = await api(`/invoices/${d.id}/copy`, { body: { kind } }); toast(`تم إنشاء ${KIND_AR[r.kind]} جديد ${r.number.startsWith("DRAFT") ? "(مسودة)" : r.number}`, "ok"); nav(`${base}/doc/${r.id}`); });
  const resend = () => run(async () => { const r = await api(`/zatca/submit/${d.id}`, { body: {} }); toast(`نتيجة الهيئة: ${ZATCA_AR[r.status] || r.status}`, r.status === "REPORTED" || r.status === "CLEARED" ? "ok" : "err"); reload(); });
  return (
    <div className="grid">
      <div className="row no-print">
        <button className="btn sm" onClick={() => nav(-1)}>← رجوع</button>
        <h2>{title} {d.number}</h2>
        <Badge s={d.status} />{d.kind === "INVOICE" && d.status === "POSTED" && <Badge s={d.paymentStatus} />}{d.reversedBy && <span className="badge red">أُلغي بإشعار مدين</span>}{d.oversold && <span className="badge amber">بيع مع تخطي رصيد المخزون</span>}{Number(d.revision) > 0 && <span className="badge" style={{ background: "#fff4e0", color: "#9a5b00" }} title="عُدّلت بعد الترحيل — راجع سجل التعديلات">معدّلة ×{d.revision}</span>}{d.zatcaStatus && <Badge s={d.zatcaStatus} map={ZATCA_AR} />}
        {d.createdBy && <span className="small muted" data-doc-issuer>👤 {d.createdBy}{d.issuerNo ? ` #${d.issuerNo}` : ""}</span>}
        {d.direction === "SALE" && d.salesperson && <span className="small muted" data-doc-rep-name>🤝 المندوب: {d.salesRepId ? <Link to={`/sales-reps/${d.salesRepId}`}>{d.salesperson}</Link> : d.salesperson}</span>}
        {d.direction === "SALE" && d.crmOppId && can("sales.read") && <span className="small no-print" data-doc-opp>🎯 <Link to={`/crm/opportunities/${d.crmOppId}`}>فرصة البيع التي كُتب لها</Link></span>}
        <div className="grow" />
        {isSale && d.kind === "CREDIT_NOTE" && d.status === "POSTED" && !d.reversedBy && can("accounting.write") && <button className="btn sm danger" data-reverse-return onClick={() => setRevRet(true)}>↩ إلغاء المرتجع</button>}
        {can(isSale ? "sales.write" : "purchases.write") && d.kind !== "CREDIT_NOTE" && d.kind !== "DEBIT_NOTE" && <button className="btn sm" onClick={() => { if (d.status === "DRAFT") return setEdit(true); if (!isSale && d.kind === "INVOICE") api(`/invoices/${d.id}/revision-check`).then(setRev).catch(() => setRev(null)); else setRev(null); setFix(true); }}>✏ تعديل</button>}
        {can(isSale ? "sales.write" : "purchases.write") && d.kind !== "CREDIT_NOTE" && d.kind !== "DEBIT_NOTE" && <button className="btn sm" disabled={busy} onClick={() => copy()}>⧉ نسخ</button>}
        {d.kind === "QUOTATION" && d.status === "DRAFT" && can(isSale ? "sales.write" : "purchases.write") && <button className="btn primary sm" disabled={busy} onClick={() => convert("INVOICE")}>تحويل لفاتورة ←</button>}
        {d.status === "DRAFT" && (d.kind === "QUOTATION" || d.kind === "ORDER") && can(isSale ? "sales.write" : "purchases.write") && <><button className="btn primary sm" onClick={() => convert(d.kind === "QUOTATION" ? "ORDER" : "INVOICE")}>تحويل إلى {d.kind === "QUOTATION" ? "أمر" : "فاتورة"} →</button>{d.kind === "QUOTATION" && <button className="btn sm" onClick={() => convert("INVOICE")}>تحويل إلى فاتورة مباشرة</button>}</>}
        {d.status === "DRAFT" && d.kind !== "QUOTATION" && d.kind !== "ORDER" && <button className="btn sm" disabled={busy} onClick={() => run(async () => setPrev(await api(`/invoices/${d.id}/preview-entry`, { body: {} })))}>معاينة القيد</button>}
        {d.status === "DRAFT" && d.kind !== "QUOTATION" && d.kind !== "ORDER" && <button className="btn primary sm" disabled={busy} onClick={post}>ترحيل ✓</button>}
        {d.status === "DRAFT" && <button className="btn danger sm" onClick={del}>حذف</button>}
        {d.status === "POSTED" && d.kind === "INVOICE" && remaining > 0.001 && can("payments.write") && <button className="btn accent sm" onClick={() => setPay(true)}>{isSale ? "تسجيل تحصيل" : "تسجيل سداد"}</button>}
        {d.status === "POSTED" && d.kind === "INVOICE" && can(isSale ? "sales.write" : "purchases.write") && <button className="btn sm" onClick={creditNote}>↩ {isSale ? "إشعار دائن / مرتجع" : "مرتجع مشتريات"}</button>}
        {!isSale && d.status === "POSTED" && d.kind === "INVOICE" && can("purchases.write") && d.lines.some((l: any) => l.productId) && <button className="btn sm" onClick={() => setLanded(true)}>🚢 تكاليف استيراد</button>}
        {!isSale && d.status === "POSTED" && Number(d.customsVat) > 0 && !d.customsPaidJournalId && can("payments.write") && <button className="btn accent sm" onClick={() => setCustoms(true)}>سداد ضريبة الجمارك ({money(d.customsVat)})</button>}
        {isSale && d.status === "POSTED" && ["PENDING", "FAILED", "NOT_ONBOARDED", "REJECTED"].includes(d.zatcaStatus) && <button className="btn sm" onClick={resend}>إرسال للهيئة</button>}
        {isSale && d.status === "POSTED" && CFG.country === "EG" && d.etaStatus && <><EtaBadge s={d.etaStatus} /><button className="btn sm" onClick={() => setEtaOpen(true)}>منظومة الضرائب</button></>}
        {etaOpen && <EtaDocModal id={d.id} onClose={(ch) => { setEtaOpen(false); if (ch) reload(); }} />}
        {d.partnerId && can("reports.read") && <button className="btn sm" onClick={() => setPstmt(true)}>📄 كشف حساب {isSale ? "العميل" : "المورد"}</button>}
        {isSale && d.xml && <DownloadBtn path={`/zatca/xml/${d.id}`} name={`${d.number || d.id}.xml`}>XML</DownloadBtn>}
        <Select value={layout} onChange={(e) => setLayout(e.target.value)} style={{ width: 190 }} title="قالب الطباعة" aria-label="قالب الطباعة"><option value="">القالب الافتراضي</option>{(Object.keys(SIZE_AR) as (keyof typeof SIZE_AR)[]).filter((sz) => allTemplates(d.company?.invoiceTemplate).some((t) => t.opts.size === sz)).map((sz) => <optgroup key={sz} label={SIZE_AR[sz]}>{allTemplates(d.company?.invoiceTemplate).filter((t) => t.opts.size === sz).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</optgroup>)}</Select>
        {can("settings.write") && <Link className="btn sm ghost" to="/settings/templates" title="تصميم قوالب الطباعة">🎨</Link>}
        <PrintBtn />
        {isSale && (d.status === "POSTED" || d.kind === "QUOTATION" || d.kind === "ORDER") && <ShareBtn d={d} />}
        {isSale && mail.data?.configured && (d.status === "POSTED" || d.kind === "QUOTATION" || d.kind === "ORDER") && can("sales.write") && <button className="btn sm" disabled={busy} onClick={() => run(async () => { const to = prompt("إرسال المستند بالبريد إلى:", d.partner?.email || ""); if (!to) return; await api(`/invoices/${d.id}/email`, { body: { to } }); }, "تم إرسال البريد")}>✉ بريد</button>}
      </div>
      {layout && isRoll(resolveTpl(d.company?.invoiceTemplate, "doc", layout).opts.size) ? <Thermal d={d} qr={qr} tplId={layout} /> : <InvoiceA4 d={d} qr={qr} tplId={layout || null} />}
      <div className="grid c3 no-print">
        <NotesCard d={d} canEdit={can(isSale ? "sales.write" : "purchases.write")} onSaved={reload} />
        {extras.data?.profit && <div className="card"><div className="card-h"><h3>💹 ربح الفاتورة</h3></div><div className="card-b stat-list">
          <div className="item"><span>الإيراد قبل الضريبة</span><b><Money v={extras.data.profit.revenue} /></b></div>
          <div className="item"><span>تكلفة البضاعة (المتوسط المرجح)</span><b><Money v={extras.data.profit.cost} /></b></div>
          <div className="item"><span>مجمل الربح</span><b className={extras.data.profit.profit < 0 ? "neg-val" : "pos-val"}><Money v={extras.data.profit.profit} /></b></div>
          <div className="item"><span>هامش الربح</span><b className="num">{extras.data.profit.margin}%</b></div>
        </div></div>}
        {extras.data?.moves?.length > 0 && <div className="card"><div className="card-h"><h3>📦 المخزون</h3><button className="btn sm" onClick={() => setVoucher(true)}>🖨 {isSale ? (d.kind === "CREDIT_NOTE" ? "إذن إدخال مرتجع" : "إذن صرف مخزني") : d.kind === "CREDIT_NOTE" ? "إذن صرف مرتجع" : "إذن استلام مخزني"}</button></div><div className="table-wrap"><table className="tbl compact"><thead><tr><th>الصنف</th><th>المستودع</th><th className="n">الكمية</th><th className="n">التكلفة</th><th className="n">الرصيد بعدها</th></tr></thead>
          <tbody>{extras.data.moves.map((m: any) => <tr key={m.id}><td>{m.name}<div className="small muted num">{m.sku}</div></td><td className="small">{m.warehouse}</td><td className={"n " + (Number(m.qty) < 0 ? "neg-val" : "pos-val")}>{Number(m.qty) > 0 ? "+" : ""}{Number(m.qty)}</td><td className="n"><Money v={Math.abs(Number(m.value))} /></td><td className="n">{Number(m.balanceQty)}</td></tr>)}</tbody></table></div></div>}
      </div>
      <div className="grid c2 no-print">
        {prev && <Modal wide title="معاينة القيد قبل الترحيل" onClose={() => setPrev(null)} footer={<><div className="grow" /><button className="btn" onClick={() => setPrev(null)}>إغلاق</button><button className="btn primary" disabled={busy} onClick={() => { setPrev(null); post(); }}>ترحيل ✓</button></>}>
          <EntryPreview prev={prev} />
        </Modal>}
        {d.journal?.length > 0 && <div className="card"><div className="card-h"><h3>القيد المحاسبي</h3></div><div className="table-wrap"><table className="tbl compact"><thead><tr><th>الحساب</th><th className="n">مدين</th><th className="n">دائن</th></tr></thead><tbody>{d.journal.map((l: any, i: number) => <tr key={i}><td>{l.code} {l.nameAr}<div className="small muted">{l.description}</div></td><td className="n"><Money v={l.debit} blankZero /></td><td className="n"><Money v={l.credit} blankZero /></td></tr>)}</tbody></table></div></div>}
        <div className="grid">
          {d.payments?.length > 0 && <div className="card"><div className="card-h"><h3>السدادات المرتبطة</h3></div><div className="table-wrap"><table className="tbl compact"><tbody>{d.payments.map((p: any) => <tr key={p.id}><td>{p.number}</td><td className="dt">{fmtDate(p.date)}</td><td>{METHOD_AR[p.method]}</td><td className="n"><Money v={p.allocated} />{p.fcAllocated && <div className="small muted">{money(p.fcAllocated)} {p.currency} @ {Number(p.exchangeRate)}{Number(p.fxDiff) ? ` · فرق صرف ${money(p.fxDiff)}` : ""}</div>}</td></tr>)}</tbody></table></div></div>}
          {revs.data && revs.data.length > 0 && <div className="card"><div className="card-h"><h3>📝 سجل تعديلات الفاتورة ({revs.data.length})</h3></div><div className="table-wrap"><table className="tbl compact"><thead><tr><th>#</th><th>التاريخ / المستخدم</th><th>السبب</th><th className="n">الإجمالي قبل → بعد</th><th>القيود</th></tr></thead><tbody>{revs.data.map((r: any) => <tr key={r.id}><td className="num">{r.revNo}</td><td className="small">{fmtDate(String(r.createdAt).slice(0, 10))}<div className="muted">{r.createdBy}</div></td><td className="small">{r.reason}</td><td className="n small"><Money v={r.before.total} /> → <b><Money v={r.after.total} /></b>{Number(r.cogsAdjustment) ? <div className="muted">فرق تكلفة مبيعات <Money v={r.cogsAdjustment} /></div> : null}</td><td className="small">{[["أصلي", r.oldJournalId, r.oldJournal], ["عكسي", r.reversalJournalId, r.reversalJournal], ["جديد", r.newJournalId, r.newJournal], ["تكلفة", r.cogsJournalId, r.cogsJournal]].filter((x) => x[1]).map((x) => <div key={x[0]}>{x[0]}: <Link to={`${base}/journals/${x[1]}`}>{x[2]}</Link></div>)}</td></tr>)}</tbody></table></div></div>}
          {d.landedCosts?.length > 0 && <div className="card"><div className="card-h"><h3>تكاليف الاستيراد المحمّلة</h3></div><div className="table-wrap"><table className="tbl compact"><tbody>{d.landedCosts.map((l: any) => <tr key={l.id}><td>{l.number}</td><td className="dt">{fmtDate(l.date)}</td><td><Badge s={l.status} /></td><td className="n"><Money v={l.total} /></td></tr>)}</tbody></table></div></div>}
          {d.related?.length > 0 && <div className="card"><div className="card-h"><h3>مستندات مرتبطة</h3></div><div className="table-wrap"><table className="tbl compact"><tbody>{d.related.map((r: any) => <tr key={r.id}><td><Link to={`${base}/doc/${r.id}`}>{r.number}</Link></td><td>{KIND_AR[r.kind]}</td><td><Badge s={r.status} /></td><td className="n"><Money v={r.total} /></td></tr>)}</tbody></table></div></div>}
          {isSale && d.zatcaResponse && <div className="card"><div className="card-h"><h3>استجابة هيئة الزكاة والضريبة</h3></div><div className="card-b small" dir="ltr" style={{ fontFamily: "monospace", whiteSpace: "pre-wrap", maxHeight: 200, overflow: "auto" }}>{JSON.stringify(d.zatcaResponse, null, 1)}</div></div>}
        </div>
      </div>
      <RecordPanel entity="invoice" id={d.id} label={`${d.number}${d.partnerName ? ` — ${d.partnerName}` : ""}`} canWrite={can(d.direction === "SALE" ? "sales.write" : "purchases.write")} />
      {revRet && <ReverseReturnModal doc={d} onClose={(dn) => { setRevRet(false); if (dn) { reload(); nav(`${base}/doc/${dn.id}`); } }} />}
      {d.reversal && <div className="alert warn small no-print">أُلغي هذا المرتجع بالإشعار المدين <Link to={`${base}/doc/${d.reversal.id}`}>{d.reversal.number}</Link> بتاريخ {fmtDate(d.reversal.date)} — {d.reversal.createdBy}</div>}
      {cn && <DocEditor direction={d.direction} kind="CREDIT_NOTE" id={cn.id} originId={d.id} onClose={(s) => { setCn(null); if (s) reload(); }} />}
      {pay && <QuickPayment doc={d} onClose={(s) => { setPay(false); if (s) reload(); }} />}
      {landed && <LandedCostModal doc={d} onClose={(s) => { setLanded(false); if (s) reload(); }} />}
      {customs && <PayCustomsModal doc={d} onClose={(s) => { setCustoms(false); if (s) reload(); }} />}
      {pstmt && <PartnerStatement partner={{ id: d.partnerId, name: d.partnerName, ...(d.partner || {}) }} role={isSale ? "CUSTOMER" : "SUPPLIER"} onClose={() => setPstmt(false)} />}
      {edit && <DocEditor direction={d.direction} kind={d.kind} id={d.id} onClose={(s) => { setEdit(false); if (s) reload(); }} />}
      {fix && <Modal narrow title="تعديل مستند مرحّل" onClose={() => setFix(false)} footer={<><button className="btn" onClick={() => setFix(false)}>إغلاق</button></>}>
        {isSale ? <p>فاتورة المبيعات المرحّلة لا تُعدَّل مباشرة حفاظاً على سلامة القيود وتسلسل الفواتير المُبلّغة لهيئة الزكاة والضريبة والجمارك (لائحة الفوترة الإلكترونية: التصحيح بإشعار دائن/مدين). التصحيح الصحيح محاسبياً:</p>
          : <p>فاتورة المشتريات مستند المورد المسجّل في دفاترك، ويجوز تصحيح خطأ الإدخال فيها مع بقاء أثر مراجعة كامل.</p>}
        <div className="stat-list">
          {!isSale && d.kind === "INVOICE" && (rev ? (rev.allowed ? (can("accounting.write") ? <button className="item" style={{ border: 0, cursor: "pointer", font: "inherit", background: "var(--primary-soft)" }} onClick={() => { setFix(false); setRevOpen(true); }}><span><b>تعديل الفاتورة مباشرة</b> — عكس القيد وإعادة الترحيل بنفس الرقم مع تعديل المخزون (يتطلب صلاحية محاسب){rev.revision ? ` · عُدّلت ${rev.revision} مرة` : ""}</span><b>←</b></button> : <div className="item"><span className="muted">التعديل المباشر يتطلب صلاحية المحاسبة (محاسب / مدير)</span></div>)
            : <div className="alert warn small" style={{ margin: 0 }}><b>لا يمكن التعديل المباشر:</b><ul style={{ margin: "4px 0 0", paddingInlineStart: 18 }}>{rev.reasons.map((r: string, i: number) => <li key={i}>{r}</li>)}</ul></div>) : <div className="item"><span className="muted">جارٍ التحقق من إمكانية التعديل…</span></div>)}
          {d.kind === "INVOICE" && <button className="item" style={{ border: 0, cursor: "pointer", font: "inherit" }} onClick={() => { setFix(false); creditNote(); }}><span>1) إصدار إشعار دائن {isSale ? "/ مرتجع" : "(مرتجع مشتريات)"} يُلغي الفاتورة كلياً أو جزئياً</span><b>←</b></button>}
          <button className="item" style={{ border: 0, cursor: "pointer", font: "inherit" }} onClick={() => { setFix(false); copy(); }}><span>{d.kind === "INVOICE" ? "2) " : ""}إنشاء نسخة جديدة مطابقة كمسودة لتعديلها ثم ترحيلها</span><b>←</b></button>
        </div>
        <div className="small muted mt">الملاحظات غير المالية يمكن تعديلها مباشرة من بطاقة «ملاحظات» أسفل المستند.</div>
      </Modal>}
      {revOpen && <DocEditor direction="PURCHASE" kind="INVOICE" id={d.id} revise={{ amountPaid: Number(d.amountPaid), revision: Number(d.revision || 0) }} onClose={(s) => { setRevOpen(false); if (s) { reload(); revs.reload(); } }} />}
      {voucher && extras.data && <StockVoucher d={d} moves={extras.data.moves} onClose={() => setVoucher(false)} />}
    </div>
  );
}

function PayCustomsModal({ doc, onClose }: { doc: any; onClose: (s?: boolean) => void }) {
  const { run, busy } = useAction();
  const [account, setAccount] = useState<any>(null);
  const [date, setDate] = useState(today());
  return (
    <Modal narrow title="سداد ضريبة الاستيراد للجمارك" onClose={() => onClose()} footer={<><button className="btn" onClick={() => onClose()}>إلغاء</button><button className="btn primary" disabled={busy || !account} onClick={() => run(async () => { await api(`/invoices/${doc.id}/pay-customs`, { body: { accountId: account.id, date } }); onClose(true); }, "تم قيد سداد ضريبة الجمارك")}>تأكيد</button></>}>
      <div className="grid"><div className="stat-list"><div className="item"><span>ضريبة القيمة المضافة على الاستيراد (البند 8 في الإقرار)</span><b><Money v={doc.customsVat} /></b></div></div><Field label="من حساب"><Picker value={account} onChange={setAccount} fetcher={accountFetcher((a) => a.isCashBank)} label={(a: any) => `${a.code} ${a.nameAr}`} /></Field><Field label="التاريخ"><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field></div>
    </Modal>
  );
}

function LandedCostModal({ doc, onClose }: { doc: any; onClose: (s?: boolean) => void }) {
  const { run, busy } = useAction();
  const [costs, setCosts] = useState<any[]>([{ key: 1, description: "شحن", amount: "", account: null }, { key: 2, description: "جمارك وتخليص", amount: "", account: null }]);
  const [method, setMethod] = useState("VALUE");
  const [date, setDate] = useState(today());
  const [preview, setPreview] = useState<any>(null);
  const body = () => ({ invoiceId: doc.id, date, method, costs: costs.filter((c) => Number(c.amount) > 0).map((c) => ({ description: c.description, amount: Number(c.amount), accountId: c.account?.id || null })) });
  const upd = (k: number, patch: any) => { setCosts((cs) => cs.map((c) => (c.key === k ? { ...c, ...patch } : c))); setPreview(null); };
  return (
    <Modal wide title={`تحميل تكاليف استيراد على ${doc.number}`} onClose={() => onClose()} footer={<><button className="btn" onClick={() => onClose()}>إلغاء</button><button className="btn" disabled={busy} onClick={() => run(async () => setPreview(await api("/landed-costs/preview", { body: body() })))}>معاينة التوزيع</button><button className="btn primary" disabled={busy || !preview} onClick={() => run(async () => { const r = await api("/landed-costs", { body: body() }); await api(`/landed-costs/${r.id}/post`, { body: {} }); onClose(true); }, "تم تحميل التكاليف على المخزون وترحيل القيد")}>ترحيل</button></>}>
      <div className="alert info">سجّل فواتير الشحن والجمارك أولاً كمصروف على حساب «مصروفات شحن وجمارك وتخليص (تُحمَّل على المخزون)»، ثم حمّلها هنا على أصناف الفاتورة فترتفع تكلفة الوحدة. الكميات المباعة قبل التحميل تُحمَّل على تكلفة المبيعات مباشرة.</div>
      <div className="form-grid"><Field label="التاريخ"><Input type="date" value={date} onChange={(e) => { setDate(e.target.value); setPreview(null); }} /></Field><Field label="أساس التوزيع"><Select value={method} onChange={(e) => { setMethod(e.target.value); setPreview(null); }}><option value="VALUE">حسب قيمة الأسطر</option><option value="QTY">حسب الكمية</option></Select></Field></div>
      <table className="tbl compact mt"><thead><tr><th>البيان</th><th style={{ width: 160 }}>المبلغ ({CUR()})</th><th>الحساب الدائن (افتراضي: حساب التحميل)</th><th /></tr></thead>
        <tbody>{costs.map((c) => <tr key={c.key}><td><Input value={c.description} onChange={(e) => upd(c.key, { description: e.target.value })} /></td><td><NumInput value={c.amount} onChange={(e) => upd(c.key, { amount: e.target.value })} /></td><td><Picker value={c.account} onChange={(a) => upd(c.key, { account: a })} fetcher={accountFetcher((a) => a.type === "EXPENSE" || a.isCashBank || a.type === "LIABILITY")} label={(a: any) => `${a.code} ${a.nameAr}`} placeholder="5104 مصروفات شحن وجمارك (افتراضي)" /></td><td><button className="btn ghost sm" onClick={() => setCosts((cs) => cs.filter((x) => x.key !== c.key))}>✕</button></td></tr>)}</tbody></table>
      <button className="btn sm mt" onClick={() => setCosts((cs) => [...cs, { key: Date.now(), description: "", amount: "", account: null }])}>＋ سطر</button>
      {preview && <div className="mt"><div className="row between"><h3>التوزيع</h3><span>إجمالي {money(preview.total)} — للمخزون <b>{money(preview.toInventory)}</b> · لتكلفة المبيعات <b>{money(preview.toCogs)}</b></span></div>
        <table className="tbl compact mt"><thead><tr><th>الصنف</th><th className="n">الكمية المشتراة</th><th className="n">المتبقي بالمخزون</th><th className="n">النصيب</th><th className="n">للمخزون</th><th className="n">لتكلفة المبيعات</th><th className="n">تكلفة الوحدة بعد التحميل</th></tr></thead>
          <tbody>{preview.allocation.map((a: any) => <tr key={a.lineId}><td>{a.description}</td><td className="n">{a.qty}</td><td className="n">{a.onHand}</td><td className="n"><Money v={a.share} /></td><td className="n"><Money v={a.toInventory} /></td><td className="n"><Money v={a.toCogs} blankZero /></td><td className="n">{a.newUnitCost !== null ? money(a.newUnitCost) : "—"}</td></tr>)}</tbody></table></div>}
    </Modal>
  );
}

export function QuickPayment({ doc, onClose }: { doc: any; onClose: (s?: boolean) => void }) {
  const { run, busy } = useAction();
  const isSale = doc.direction === "SALE";
  const remaining = Math.round((Number(doc.total) - Number(doc.amountPaid)) * 100) / 100;
  const [amount, setAmount] = useState(remaining);
  const [account, setAccount] = useState<any>(null);
  const [date, setDate] = useState(today());
  const [ref, setRef] = useState("");
  return (
    <Modal narrow title={isSale ? "تسجيل تحصيل" : "تسجيل سداد"} onClose={() => onClose()} footer={<><button className="btn" onClick={() => onClose()}>إلغاء</button><button className="btn primary" disabled={busy || !account} onClick={() => run(async () => { await api("/payments", { body: { direction: isSale ? "IN" : "OUT", partnerId: doc.partnerId, date, amount, accountId: account.id, reference: ref, allocations: [{ invoiceId: doc.id, amount: Math.min(amount, remaining) }] } }); onClose(true); }, "تم تسجيل السند")}>حفظ</button></>}>
      <div className="grid">
        <Field label="المبلغ"><NumInput value={amount} onChange={(e) => setAmount(Number(e.target.value))} /></Field>
        <Field label="الصندوق / البنك"><Picker value={account} onChange={setAccount} fetcher={accountFetcher((a) => a.isCashBank)} label={(a: any) => `${a.code} ${a.nameAr}`} /></Field>
        <Field label="التاريخ"><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
        <Field label="مرجع"><Input value={ref} onChange={(e) => setRef(e.target.value)} placeholder="رقم الحوالة / الشيك" /></Field>
      </div>
    </Modal>
  );
}

/** The document's printed title, as the tax rules name it. */
export function docTitleOf(d: any) {
  const title = KIND_TITLE[d.direction]?.[d.kind] || "";
  const tax = CFG.country === "EG" ? (d.etaKind === "RECEIPT" ? "إيصال إلكتروني" : "فاتورة ضريبية إلكترونية") : d.invoiceType === "SIMPLIFIED" ? "فاتورة ضريبية مبسطة" : "فاتورة ضريبية";
  return d.direction === "SALE" && d.kind === "INVOICE" ? tax : title;
}
/** Sheet print with the establishment's default template (or the one asked for). */
export function InvoiceA4({ d, qr, tplId }: { d: any; qr: string; publicView?: boolean; tplId?: string | null }) {
  return <InvoicePaper d={d} qr={qr} tpl={resolveTpl(d.company?.invoiceTemplate, "doc", tplId)} docTitle={docTitleOf(d)} />;
}
/** Roll receipt (point of sale) with the establishment's default receipt template. */
export function Thermal({ d, qr, tplId }: { d: any; qr: string; tplId?: string | null }) {
  const tax = CFG.country === "EG" ? (d.etaKind === "RECEIPT" ? "إيصال إلكتروني" : "فاتورة ضريبية إلكترونية") : d.invoiceType === "SIMPLIFIED" ? "فاتورة ضريبية مبسطة" : "فاتورة ضريبية";
  return <InvoicePaper d={d} qr={qr} tpl={resolveTpl(d.company?.invoiceTemplate, "pos", tplId)} docTitle={tax} />;
}

/** posts; on credit-limit rejection lets a manager override after confirmation */
export async function postWithCreditCheck(id: string, canOverride: boolean) {
  try {
    await api(`/invoices/${id}/post`, { body: {} });
  } catch (e: any) {
    if (e.code === "CREDIT_LIMIT" && canOverride && confirmDlg(e.message + "\n\nالترحيل مع تجاوز حد الائتمان؟ (يُسجل في سجل التدقيق)")) {
      await api(`/invoices/${id}/post`, { body: { overrideCreditLimit: true } });
      return;
    }
    throw e;
  }
}

function ShareBtn({ d }: { d: any }) {
  const toast = useToast();
  const url = `${location.origin}/p/${d.shareToken}`;
  const text = encodeURIComponent(`${d.company?.nameAr || ""} — ${KIND_TITLE[d.direction][d.kind]} ${d.number} بمبلغ ${money(d.total)} ${CUR()}\n${url}`);
  return (
    <div className="row" style={{ gap: 4 }}>
      <button className="btn sm" onClick={async () => { try { await navigator.clipboard.writeText(url); toast("تم نسخ رابط الفاتورة", "ok"); } catch { prompt("انسخ الرابط", url); } }}>🔗 رابط</button>
      <a className="btn sm" target="_blank" rel="noreferrer" href={`https://wa.me/${(d.partner?.phone || "").replace(/\D/g, "").replace(/^0/, "966")}?text=${text}`}>واتساب</a>
    </div>
  );
}

/** read-only page for customers (no login) */
export function PublicInvoice() {
  const { token } = useParams();
  const [d, setD] = useState<any>(null);
  const [err, setErr] = useState("");
  const [qr, setQr] = useState("");
  useEffect(() => { api(`/public/invoice/${token}`).then(setD).catch((e) => setErr(e.message)); }, [token]);
  useEffect(() => { if (d?.qr) QRCode.toDataURL(d.qr, { margin: 0, width: 140 }).then(setQr); }, [d?.qr]);
  if (err) return <div className="empty" style={{ paddingTop: 80 }}>{err}</div>;
  if (!d) return <Loading />;
  return (
    <div style={{ padding: 16, maxWidth: 860, margin: "0 auto" }}>
      <div className="row between no-print mb"><div className="row"><img src="/favicon.svg" width={28} alt="" /><b>ميزان ERP</b></div><PrintBtn /></div>
      <InvoiceA4 d={d} qr={qr} publicView />
      <div className="small muted no-print mt" style={{ textAlign: "center" }}>صادر عبر نظام ميزان — mizan-erp</div>
    </div>
  );
}

function NotesCard({ d, canEdit, onSaved }: { d: any; canEdit: boolean; onSaved: () => void }) {
  const [v, setV] = useState(d.notes || "");
  const [ed, setEd] = useState(false);
  const { run, busy } = useAction();
  useEffect(() => setV(d.notes || ""), [d.notes]);
  return (
    <div className="card"><div className="card-h"><h3>🗒 ملاحظات</h3>{canEdit && !ed && <button className="btn sm" onClick={() => setEd(true)}>تعديل</button>}</div><div className="card-b">
      {ed ? <><textarea className="input" rows={4} value={v} onChange={(e) => setV(e.target.value)} /><div className="row mt"><button className="btn sm primary" disabled={busy} onClick={() => run(async () => { await api(`/invoices/${d.id}/notes`, { method: "PUT", body: { notes: v } }); setEd(false); onSaved(); }, "تم حفظ الملاحظات")}>حفظ</button><button className="btn sm" onClick={() => { setEd(false); setV(d.notes || ""); }}>إلغاء</button></div><div className="small muted mt">تعديل الملاحظات لا يغيّر القيد ولا بيانات الفاتورة المالية.</div></>
        : <div style={{ whiteSpace: "pre-wrap" }}>{d.notes || <span className="muted">لا توجد ملاحظات</span>}</div>}
    </div></div>
  );
}

function StockVoucher({ d, moves, onClose }: { d: any; moves: any[]; onClose: () => void }) {
  const isIn = moves.some((m) => Number(m.qty) > 0) && !moves.some((m) => Number(m.qty) < 0);
  const title = isIn ? "إذن استلام / إدخال مخزني" : "إذن صرف مخزني";
  const c = d.company || {};
  return (
    <Modal wide title={title} onClose={onClose} footer={<><PrintBtn pdfName={`${title} ${d.number}`} /><button className="btn" onClick={onClose}>إغلاق</button></>}>
      <div className="print-doc">
        <div className="head"><div><h2>{c.nameAr}</h2><div className="small">{c.vatNumber && `الرقم الضريبي ${c.vatNumber}`}</div></div><div style={{ textAlign: "left" }}><h2>{title}</h2><div className="num">{d.number}</div><div className="small">{String(d.date).slice(0, 10)}</div></div></div>
        <div className="grid c3 mb small"><div>{d.direction === "SALE" ? "العميل" : "المورد"}: <b>{d.partnerName}</b></div><div>المستودع: <b>{moves[0]?.warehouse}</b></div><div>المستند المرجعي: <b className="num">{d.number}</b>{d.supplierRef ? <> · فاتورة المورد <b className="num">{d.supplierRef}</b></> : null}</div></div>
        <table><thead><tr><th>#</th><th>رمز الصنف</th><th>الصنف</th><th>الوحدة</th><th>الكمية</th><th>تكلفة الوحدة</th><th>القيمة</th><th>ملاحظات الاستلام</th></tr></thead>
          <tbody>{moves.map((m, i) => <tr key={m.id}><td>{i + 1}</td><td className="num">{m.sku}</td><td>{m.name}</td><td>{m.unit}</td><td className="num">{Math.abs(Number(m.qty))}</td><td className="num"><Money v={m.unitCost} /></td><td className="num"><Money v={Math.abs(Number(m.value))} /></td><td style={{ width: 120 }} /></tr>)}</tbody>
          <tfoot><tr><td colSpan={6}>الإجمالي</td><td className="num"><Money v={moves.reduce((a, m) => a + Math.abs(Number(m.value)), 0)} /></td><td /></tr></tfoot></table>
        <div className="jv-sign"><div>أمين المستودع</div><div>{isIn ? "المستلم / المورد" : "المستلم"}</div><div>المحاسب</div></div>
      </div>
    </Modal>
  );
}
