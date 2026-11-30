import { CFG } from "../shared/country";
import { PartnerStatement } from "./Statements";
import { ProductImagesModal } from "./ProductImages";
import React, { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ImportModal } from "./Import";
import { RecipeModal } from "./Round343";
import { CategoryOptions, CategoryEditor } from "./Categories";
import { api, q, useFetch, Money, money, Loading, Empty, Badge, Modal, Field, Input, Select, NumInput, useAction, useToast, useCompanyContext, ExportBtn, PrintBtn, useDebounce, DateRange, monthStart, today, TAX_AR, fmtDate, fileToDataUrl, Picker, productFetcher, SALE_CLASS_AR, BUY_ROLE_AR, confirmDlg, JTYPE_AR, useUrlSearch, useSorted, Th, SearchBox, FilterInfo, matches, useNewParam, useTabParam } from "../lib";

// ─── partners ──────────────────────────────────────────────────────────────
export function PartnersPage({ role }: { role: "CUSTOMER" | "SUPPLIER" }) {
  const { can } = useCompanyContext();
  const nav = useNavigate();
  const [search, setSearch] = useUrlSearch();
  const dq = useDebounce(search);
  const [edit, setEdit] = useState<any>(null);
  useNewParam(() => setEdit({}));
  const [stmt, setStmt] = useState<any>(null);
  const [imp, setImp] = useState(false);
  const [bal, setBal] = useState("");
  const [status, setStatus] = useState("active");
  const [city, setCity] = useState("");
  const [kind, setKind] = useState("");
  const { data, loading, reload } = useFetch(`/partners${q({ role, q: dq, limit: 2000, active: "all" })}`);
  const isCust = role === "CUSTOMER";
  const label = isCust ? "العملاء" : "الموردون";
  const cities = useMemo(() => [...new Set((data || []).map((p: any) => (p.city || "").trim()).filter(Boolean))].sort(), [data]);
  // tax data the authority requires is incomplete (Saudi edition): company customers, and every supplier
  const incomplete = (p: any) => CFG.country === "SA" && p.taxReady === false && (isCust ? p.kind === "COMPANY" : true);
  const missingCount = (data || []).filter((p: any) => p.isActive && incomplete(p)).length;
  const filtered = useMemo(() => (data || []).filter((p: any) => {
    const b = Number(p.balance);
    if (status === "active" && !p.isActive) return false;
    if (status === "inactive" && p.isActive) return false;
    if (bal === "due" && !(b > 0.004)) return false;
    if (bal === "credit" && !(b < -0.004)) return false;
    if (bal === "zero" && Math.abs(b) > 0.004) return false;
    if (bal === "overdue" && !(Number(p.overdue) > 0)) return false;
    if (bal === "limit" && !(Number(p.creditLimit) > 0 && b > Number(p.creditLimit))) return false;
    if (bal === "missing" && !incomplete(p)) return false;
    if (city && (p.city || "").trim() !== city) return false;
    if (kind && p.kind !== kind) return false;
    return true;
  }), [data, bal, status, city, kind]);
  const s = useSorted(filtered);
  const active = !!(bal || status !== "active" || city || kind || search);
  const clear = () => { setBal(""); setStatus("active"); setCity(""); setKind(""); setSearch(""); };
  const sum = (k: string) => filtered.reduce((a: number, p: any) => a + Number(p[k] || 0), 0);
  return (
    <div className="card">
      <div className="card-h"><h3>{label} <span className="muted small">({data?.length || 0})</span></h3><div className="row">{can("partners.write") && <button className="btn sm" onClick={() => setImp(true)}>⬆ استيراد Excel</button>}{can("partners.write") && <button className="btn primary sm" onClick={() => setEdit({})}>＋ {isCust ? "عميل جديد" : "مورد جديد"}</button>}</div></div>
      <div className="card-b">
        <div className="toolbar">
          <SearchBox value={search} onChange={setSearch} placeholder="بحث بالاسم / الكود / الجوال / الرقم الضريبي" width={280} />
          <Select value={bal} onChange={(e) => setBal(e.target.value)}><option value="">كل الأرصدة</option><option value="due">{isCust ? "عليهم رصيد" : "لهم رصيد مستحق"}</option><option value="overdue">متأخر السداد</option>{isCust && <option value="limit">تجاوزوا حد الائتمان</option>}<option value="credit">رصيد دائن (مقدّم)</option><option value="zero">رصيد صفري</option>{missingCount > 0 && <option value="missing">بيانات ضريبية ناقصة ({missingCount})</option>}</Select>
          {missingCount > 0 && bal !== "missing" && <button className="btn sm" data-missing onClick={() => setBal("missing")}>⚠ {missingCount} بيانات ناقصة</button>}
          <Select value={status} onChange={(e) => setStatus(e.target.value)}><option value="active">النشطون</option><option value="inactive">الموقوفون</option><option value="all">الكل</option></Select>
          <Select value={kind} onChange={(e) => setKind(e.target.value)}><option value="">منشأة وفرد</option><option value="COMPANY">منشآت</option><option value="INDIVIDUAL">أفراد</option></Select>
          {cities.length > 1 && <Select value={city} onChange={(e) => setCity(e.target.value)}><option value="">كل المدن</option>{cities.map((c: any) => <option key={c} value={c}>{c}</option>)}</Select>}
          <FilterInfo shown={filtered.length} total={data?.length || 0} active={active} onClear={clear} />
          <div className="grow" />{data && <ExportBtn name={label} rows={() => s.sorted.map((p: any) => ({ الكود: p.code, الاسم: p.name, النوع: p.kind === "COMPANY" ? "منشأة" : "فرد", "الرقم الضريبي": p.vatNumber, الجوال: p.phone, المدينة: p.city, "حد الائتمان": p.creditLimit, "أيام السداد": p.paymentTerms, الرصيد: p.balance, المتأخر: p.overdue, "آخر حركة": p.lastDocDate }))} />}
        </div>
        {loading && !data ? <Loading /> : !filtered.length ? <Empty text={active ? "لا نتائج مطابقة للفلاتر" : "لا توجد بيانات"} /> : (
          <div className="table-wrap"><table className="tbl"><thead><tr><Th k="code" s={s}>الكود</Th><Th k="name" s={s}>الاسم</Th><th>النوع</th><th>الرقم الضريبي</th><th>الجوال</th><Th k="city" s={s}>المدينة</Th><th>شروط السداد</th><Th k="lastDocDate" s={s}>آخر حركة</Th><Th k="overdue" s={s} n>المتأخر</Th><Th k="balance" s={s} n>الرصيد</Th><th /></tr></thead>
            <tbody>{s.sorted.map((p: any) => <tr key={p.id} className={p.isActive ? "" : "muted"}>
              <td className="dt">{p.code}</td><td><b className="link" style={{ cursor: "pointer", color: "var(--primary)" }} onClick={() => nav(`/${isCust ? "customers" : "suppliers"}/${p.id}`)}>{p.name}</b>{!p.isActive && <span className="badge gray" style={{ marginInlineStart: 6 }}>موقوف</span>}{p.isDemo && <span className="badge amber" style={{ marginInlineStart: 4 }}>تجريبي</span>}{isCust && CFG.country === "SA" && p.kind === "COMPANY" && p.taxReady === false && <span className="badge amber" style={{ marginInlineStart: 4 }} title={`ناقص للفاتورة الضريبية: ${(p.taxMissing || []).join("، ")}`}>بيانات ناقصة</span>}{!isCust && CFG.country === "SA" && p.taxReady === false && <span className="badge amber" style={{ marginInlineStart: 4 }} title={`ناقص لخصم ضريبة المدخلات: ${(p.taxMissing || []).join("، ")}`}>بيانات ناقصة</span>}{isCust && Number(p.creditLimit) > 0 && Number(p.balance) > Number(p.creditLimit) && <span className="badge red" style={{ marginInlineStart: 4 }}>تجاوز الحد</span>}</td><td>{p.kind === "COMPANY" ? "منشأة" : "فرد"}</td><td className="num">{p.vatNumber}</td><td className="num">{p.phone}</td><td>{p.city}</td><td>{p.paymentTerms ? `${p.paymentTerms} يوم` : "نقدي"}</td><td className="small dt">{fmtDate(p.lastDocDate)}</td>
              <td className="n">{Number(p.overdue) > 0 ? <span className="neg-val"><Money v={p.overdue} /></span> : ""}</td>
              <td className="n"><Money v={p.balance} sign /></td>
              <td className="row" style={{ gap: 4 }}><button className="btn sm primary" onClick={() => nav(`/${isCust ? "customers" : "suppliers"}/${p.id}`)}>الملف</button><button className="btn sm" onClick={() => setStmt(p)}>كشف حساب</button>{can("partners.write") && <button className="btn sm ghost" onClick={() => setEdit(p)}>تعديل</button>}</td>
            </tr>)}</tbody>
            <tfoot><tr><td colSpan={8}>الإجمالي ({filtered.length})</td><td className="n"><Money v={sum("overdue")} /></td><td className="n"><Money v={sum("balance")} /></td><td /></tr></tfoot></table></div>
        )}
      </div>
      {edit && <PartnerEditor role={role} p={edit} onClose={(sv) => { setEdit(null); if (sv) reload(); }} />}
      {stmt && <StatementModal partner={stmt} role={role} onClose={() => setStmt(null)} />}
      {imp && <ImportModal kind="partners" role={role} onClose={(d) => { setImp(false); if (d) reload(); }} />}
    </div>
  );
}

export { PartnerEditor } from "./PartnerEditor";
import { PartnerEditor } from "./PartnerEditor";

/** Kept for existing imports — the full statement lives in Statements.tsx. */
export const StatementModal = PartnerStatement;

// ─── products ──────────────────────────────────────────────────────────────
export function ProductsPage() {
  const { can } = useCompanyContext();
  const [search, setSearch] = useUrlSearch();
  const [cat, setCat] = useState(() => new URLSearchParams(window.location.search).get("cat") || "");
  const [type, setType] = useState(() => { const v = new URLSearchParams(window.location.search).get("type") || ""; return ["STOCK", "SERVICE", "COMPONENT", "RECIPE", "NOSALE"].includes(v) ? v : ""; });
  const [stock, setStock] = useState("");
  const [img, setImg] = useState("");
  const [status, setStatus] = useState("active");
  const dq = useDebounce(search);
  const [edit, setEdit] = useState<any>(null);
  useNewParam(() => setEdit({}));
  const [classify, setClassify] = useState<any[] | null>(null);
  const [card, setCard] = useState<any>(null);
  const navP = useNavigate();
  const [cats, setCats] = useState(false);
  const [imp, setImp] = useState(false);
  const [images, setImages] = useState<any[] | null>(null);
  const [sel, setSel] = useState<Record<string, boolean>>({});
  const categories = useFetch("/categories");
  const { data, loading, reload } = useFetch(`/products${q({ q: dq, categoryId: cat, limit: 5000, active: "all" })}`);
  const filtered = useMemo(() => (data || []).filter((p: any) => {
    if (status === "active" && !p.isActive) return false;
    if (status === "inactive" && p.isActive) return false;
    if (type === "STOCK" || type === "SERVICE") { if (p.type !== type) return false; }
    else if (type === "COMPONENT") { if (!(p.buyRoles || []).includes("COMPONENT")) return false; }
    else if (type === "RECIPE") { if (p.saleClass !== "RECIPE") return false; }
    else if (type === "NOSALE") { if (p.saleClass) return false; }
    const qn = Number(p.qty);
    if (stock === "out" && !(p.type === "STOCK" && qn <= 0)) return false;
    if (stock === "low" && !(p.type === "STOCK" && qn > 0 && qn <= Number(p.reorderLevel))) return false;
    if (stock === "ok" && !(p.type === "STOCK" && qn > Number(p.reorderLevel))) return false;
    if (img === "with" && !p.image) return false;
    if (img === "without" && p.image) return false;
    return true;
  }), [data, status, type, stock, img]);
  const s = useSorted(filtered);
  const active = !!(search || cat || type || stock || img || status !== "active");
  const clear = () => { setSearch(""); setCat(""); setType(""); setStock(""); setImg(""); setStatus("active"); };
  const selected = filtered.filter((p: any) => sel[p.id]);
  const allSel = filtered.length > 0 && filtered.every((p: any) => sel[p.id]);
  return (
    <div className="card">
      <div className="card-h"><h3>الأصناف والخدمات <span className="muted small">({data?.length || 0})</span></h3><div className="row">{can("products.write") && <><button className="btn sm" onClick={() => setImages(selected.length ? selected : filtered)} title="رفع/تغيير صور الأصناف المحددة (أو الظاهرة)">🖼 صور الأصناف{selected.length ? ` (${selected.length})` : ""}</button><button className="btn sm" onClick={() => setImp(true)}>⬆ استيراد Excel</button><button className="btn sm" onClick={() => navP("/categories")} data-open-categories>🗂 التصنيفات</button><button className="btn primary sm" onClick={() => setEdit({})}>＋ صنف جديد</button></>}</div></div>
      <div className="card-b">
        <div className="toolbar">
          <SearchBox value={search} onChange={setSearch} placeholder="بحث بالاسم / الرمز / الباركود" width={260} />
          <Select value={cat} onChange={(e) => setCat(e.target.value)}><option value="">كل التصنيفات</option><CategoryOptions cats={categories.data || []} /></Select>
          <Select value={type} onChange={(e) => setType(e.target.value)} data-prod-type-filter><option value="">كل الأنواع</option><option value="STOCK">أصناف مخزنية</option><option value="SERVICE">خدمات</option><option value="COMPONENT">أصناف مكوِّنة</option><option value="RECIPE">أصناف لها خلطة</option><option value="NOSALE">لا تُباع</option></Select>
          <Select value={stock} onChange={(e) => setStock(e.target.value)}><option value="">كل حالات المخزون</option><option value="ok">متوفر</option><option value="low">منخفض (حد الطلب)</option><option value="out">نافد</option></Select>
          <Select value={img} onChange={(e) => setImg(e.target.value)}><option value="">بصورة وبدون</option><option value="with">لها صورة</option><option value="without">بدون صورة</option></Select>
          <Select value={status} onChange={(e) => setStatus(e.target.value)}><option value="active">النشطة</option><option value="inactive">الموقوفة</option><option value="all">الكل</option></Select>
          <FilterInfo shown={filtered.length} total={data?.length || 0} active={active} onClear={clear} />
          <div className="grow" />{data && <ExportBtn name="الأصناف" rows={() => s.sorted.map((p: any) => ({ الرمز: p.sku, الباركود: p.barcode, الاسم: p.name, التصنيف: p.category, النوع: p.type === "STOCK" ? "مخزني" : "خدمة", الوحدة: p.unit, "سعر البيع": p.salePrice, "سعر الشراء": p.purchasePrice, "متوسط التكلفة": p.avgCost, الكمية: p.qty, "قيمة المخزون": p.stockValue, الضريبة: TAX_AR[p.taxCode], الصورة: p.image ? "نعم" : "" }))} />}
        </div>
        {selected.length > 0 && <div className="alert info row between" style={{ marginTop: 0 }}><span>محدد {selected.length} صنف</span><span className="row" style={{ gap: 6 }}>{can("products.write") && <><button className="btn sm primary" data-bulk-classify onClick={() => setClassify(selected)}>🏷 تصنيف المحدد</button><button className="btn sm" onClick={() => setImages(selected)}>🖼 رفع صور المحدد</button></>}<button className="btn sm ghost" onClick={() => setSel({})}>إلغاء التحديد</button></span></div>}
        {loading && !data ? <Loading /> : !filtered.length ? <Empty text={active ? "لا نتائج مطابقة للفلاتر" : "لا توجد بيانات"} /> : (
          <div className="table-wrap"><table className="tbl"><thead><tr><th style={{ width: 28 }}><input type="checkbox" checked={allSel} onChange={(e) => { const n: Record<string, boolean> = { ...sel }; filtered.forEach((p: any) => { n[p.id] = e.target.checked; }); setSel(n); }} title="تحديد الكل" /></th><Th k="sku" s={s}>الرمز</Th><Th k="name" s={s}>الصنف</Th><Th k="category" s={s}>التصنيف</Th><Th k="salePrice" s={s} n>سعر البيع</Th><Th k="avgCost" s={s} n>متوسط التكلفة</Th><Th k="qty" s={s} n>الكمية</Th><Th k="stockValue" s={s} n>قيمة المخزون</Th><th>الضريبة</th><th /></tr></thead>
            <tbody>{s.sorted.map((p: any) => <tr key={p.id} className={p.isActive ? "" : "muted"}>
              <td><input type="checkbox" checked={!!sel[p.id]} onChange={(e) => setSel({ ...sel, [p.id]: e.target.checked })} /></td>
              <td className="num">{p.sku}<div className="small muted num">{p.barcode}</div></td>
              <td><div className="cell-item">{p.image ? <img src={p.image} loading="lazy" style={{ width: 34, height: 34, borderRadius: 6, objectFit: "cover" }} alt="" /> : <span style={{ width: 34, height: 34, borderRadius: 6, background: "var(--bg)", display: "inline-grid", placeItems: "center", color: "var(--muted)", cursor: can("products.write") ? "pointer" : undefined }} title={can("products.write") ? "إضافة صورة" : ""} onClick={() => can("products.write") && setImages([p])}>🖼</span>}<div><b>{p.name}</b>{p.type === "SERVICE" && <span className="badge blue" style={{ marginInlineStart: 6 }}>خدمة</span>}{p.saleClass === "RECIPE" && <span className="badge teal" style={{ marginInlineStart: 6 }} data-class-badge="RECIPE">له خلطة</span>}{(p.buyRoles || []).includes("COMPONENT") && <span className="badge amber" style={{ marginInlineStart: 6 }} data-class-badge="COMPONENT">مكوِّن</span>}{!p.saleClass && <span className="badge gray" style={{ marginInlineStart: 6 }} data-class-badge="NOSALE">لا يُباع</span>}{!p.isActive && <span className="badge gray" style={{ marginInlineStart: 6 }}>موقوف</span>}<div className="small muted">{p.unit}{p.uoms?.length ? ` · ${p.uoms.map((u: any) => u.name).join("، ")}` : ""}</div></div></div></td>
              <td>{p.category && <span className="badge" style={p.categoryColor ? { background: p.categoryColor + "22", boxShadow: `inset 3px 0 0 ${p.categoryColor}`, color: "var(--text)", whiteSpace: "nowrap" } : { whiteSpace: "nowrap" }}>{p.category}</span>}</td>
              <td className="n"><Money v={p.salePrice} /></td><td className="n">{p.type === "STOCK" ? <Money v={p.avgCost} /> : ""}</td>
              <td className={"n " + (p.type === "STOCK" && Number(p.qty) <= Number(p.reorderLevel) ? "neg-val" : "")}>{p.type === "STOCK" ? Number(p.qty) : "—"}</td>
              <td className="n">{p.type === "STOCK" ? <Money v={p.stockValue} /> : ""}</td><td className="small dt">{TAX_AR[p.taxCode]}</td>
              <td className="row" style={{ gap: 4 }}><button className="btn sm primary" onClick={() => navP(`/products/${p.id}`)}>الملف</button>{p.type === "STOCK" && <button className="btn sm" onClick={() => setCard(p)}>كرت الصنف</button>}{can("products.write") && <button className="btn sm ghost" onClick={() => setEdit(p)}>تعديل</button>}</td>
            </tr>)}</tbody>
            <tfoot><tr><td colSpan={7}>الإجمالي ({filtered.length})</td><td className="n"><Money v={filtered.reduce((a: number, p: any) => a + (p.type === "STOCK" ? Number(p.stockValue) : 0), 0)} /></td><td colSpan={2} /></tr></tfoot></table></div>
        )}
      </div>
      {edit && <ProductEditor p={edit} categories={categories.data || []} onClose={(sv) => { setEdit(null); if (sv) reload(); }} />}
      {card && <StockCardModal p={card} onClose={() => setCard(null)} />}
      {cats && <CategoriesModal onClose={() => { setCats(false); categories.reload(); reload(); }} />}
      {imp && <ImportModal kind="products" onClose={(d) => { setImp(false); if (d) { reload(); categories.reload(); } }} />}
      {classify && <ClassifyModal products={classify} onClose={(done) => { setClassify(null); if (done) { reload(); setSel({}); } }} />}
      {images && <ProductImagesModal products={images} onClose={(changed) => { setImages(null); if (changed) { reload(); setSel({}); } }} />}
    </div>
  );
}

/** Classifies the selected items at once: the sale class and the «ingredient» use. What cannot take the change is listed with the reason. */
function ClassifyModal({ products, onClose }: { products: any[]; onClose: (done?: boolean) => void }) {
  const [sale, setSale] = useState("KEEP");
  const [comp, setComp] = useState("KEEP");
  const [res, setRes] = useState<any>(null);
  const { run, busy } = useAction();
  const nothing = sale === "KEEP" && comp === "KEEP";
  return (
    <Modal title={`تصنيف ${products.length} صنف`} onClose={() => onClose(!!res)} footer={<><div className="grow" /><button className="btn" onClick={() => onClose(!!res)}>{res ? "إغلاق" : "إلغاء"}</button>
      {!res && <button className="btn primary" disabled={busy || nothing} data-classify-apply onClick={() => run(async () => { setRes(await api("/products/classify", { body: { ids: products.map((p) => p.id), ...(sale !== "KEEP" ? { saleClass: sale || null } : {}), ...(comp !== "KEEP" ? { component: comp === "ADD" } : {}) } })); })}>تطبيق</button>}</>}>
      {!res ? <>
        <div className="alert small" style={{ marginBottom: 10 }}>يفيد بعد التحديث: الأصناف القديمة صُنِّفت من نوعها، فالخامات ما زالت تظهر في البيع. حدّدها ثم اجعلها «لا يُباع» و«مكوِّن».</div>
        <div className="form-grid">
          <Field label="في البيع"><Select value={sale} onChange={(e) => setSale(e.target.value)} data-classify-sale><option value="KEEP">بلا تغيير</option><option value="">لا يُباع</option><option value="STOCK">صنف مخزني</option><option value="RECIPE">صنف له خلطة</option><option value="SERVICE">صنف خدمي</option></Select></Field>
          <Field label="استخدام «مكوِّن» في المشتريات"><Select value={comp} onChange={(e) => setComp(e.target.value)} data-classify-comp><option value="KEEP">بلا تغيير</option><option value="ADD">إضافة «مكوِّن»</option><option value="REMOVE">إزالة «مكوِّن»</option></Select></Field>
        </div></> : <div data-classify-result>
        <div className="alert info">صُنِّف {res.updated} صنف{res.skipped.length ? `، وتُرك ${res.skipped.length}` : ""}.</div>
        {res.skipped.length > 0 && <div className="table-wrap"><table className="tbl compact"><thead><tr><th>الصنف</th><th>سبب تركه</th></tr></thead><tbody>{res.skipped.map((x: any, i: number) => <tr key={i}><td><b>{x.name}</b></td><td className="small">{x.reason}</td></tr>)}</tbody></table></div>}
      </div>}
    </Modal>
  );
}

export function ProductEditor({ p, categories, onClose }: { p: any; categories: any[]; onClose: (s?: boolean) => void }) {
  const { run, busy } = useAction();
  const toast = useToast();
  const [f0, setF] = useState<any>({ unit: "حبة", taxCode: "S", salePrice: 0, purchasePrice: 0, reorderLevel: 0, isActive: true, ...p, buyRoles: p.buyRoles || (p.id ? [] : ["STOCK"]), saleClass: p.id ? p.saleClass || "" : p.saleClass ?? "STOCK", uoms: (p.uoms || []).map((u: any) => ({ ...u, key: Math.random() })) });
  // the engine's type follows the classification: held in stock or made from a recipe → stock item, otherwise a service
  const roles: string[] = f0.buyRoles || [];
  const f = { ...f0, type: f0.saleClass === "SERVICE" ? "SERVICE" : roles.includes("STOCK") || roles.includes("COMPONENT") || f0.saleClass === "STOCK" || f0.saleClass === "RECIPE" ? "STOCK" : "SERVICE" };
  const toggleRole = (r: string) => setF({ ...f0, buyRoles: roles.includes(r) ? roles.filter((x) => x !== r) : [...roles, r] });
  const clash = f0.saleClass === "SERVICE" && (roles.includes("STOCK") || roles.includes("COMPONENT"));
  const [recipeFor, setRecipeFor] = useState<any>(null);
  const s = (k: string) => (e: any) => setF({ ...f0, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value });
  const updU = (k: number, patch: any) => setF({ ...f0, uoms: f.uoms.map((u: any) => (u.key === k ? { ...u, ...patch } : u)) });
  const [cats, setCats] = useState<any[]>(categories);
  const [newCat, setNewCat] = useState(false);
  useEffect(() => { setCats(categories); }, [categories]);
  if (recipeFor) return <RecipeModal product={recipeFor} canWrite onClose={() => { const wasNew = recipeFor.isNew; setRecipeFor(null); if (wasNew) onClose(true); }} />;
  return (<>
    <Modal wide title={p.id ? `تعديل: ${p.name}` : "صنف جديد"} onClose={() => onClose()} footer={<>
      {p.id && <button className="btn danger sm" onClick={() => run(async () => { if (!confirmDlg("حذف الصنف؟")) return; const r = await api(`/products/${p.id}`, { method: "DELETE" }); if (r.message) toast(r.message); onClose(true); })}>حذف</button>}
      <div className="grow" /><button className="btn" onClick={() => onClose()}>إلغاء</button>{p.id && (f.saleClass === "RECIPE" || f.saleClass === "SERVICE") && <button className="btn" data-prod-recipe onClick={() => setRecipeFor({ id: p.id, name: f.name })}>🧾 الخلطة والمكونات</button>}
      <button className="btn primary" disabled={busy || clash || (!roles.length && !f.saleClass)} data-prod-save onClick={() => run(async () => { const body = { ...f, saleClass: f.saleClass || null }; const row = p.id ? await api(`/products/${p.id}`, { method: "PUT", body }) : await api("/products", { body }); if (!p.id && f.saleClass === "RECIPE") setRecipeFor({ id: row.id, name: row.name, isNew: true }); else onClose(true); }, "تم الحفظ")}>{!p.id && f.saleClass === "RECIPE" ? "حفظ ثم إضافة الخلطة" : "حفظ"}</button></>}>
      <div className="form-grid">
        <Field label="اسم الصنف" span2><Input autoFocus value={f.name || ""} onChange={s("name")} /></Field>
        <Field label="في المشتريات" hint="اختر واحداً أو أكثر. «مكوِّن»: مادة تدخل في خلطات أصناف البيع (دجاج، زيت، بهارات)" span2><div className="row" style={{ gap: 14, flexWrap: "wrap" }} data-prod-buy>{(["STOCK", "SERVICE", "COMPONENT"] as const).map((r) => <label className="check" key={r}><input type="checkbox" checked={roles.includes(r)} onChange={() => toggleRole(r)} data-buy-role={r} /> {r === "STOCK" ? "صنف مخزني" : r === "SERVICE" ? "صنف خدمي" : "صنف مكوِّن"}</label>)}</div></Field>
        <Field label="في البيع" hint={f.saleClass === "RECIPE" ? "يُباع بخلطته: تُخصم مكوناته بنِسبها عند البيع، أو يُنتَج مسبقاً ويُباع من الناتج" : f.saleClass === "STOCK" ? "يُشترى ويُباع كما هو (مثل المشروبات: يُشترى بالكرتون ويُباع بالحبة)" : f.saleClass === "SERVICE" ? "لا مخزون له، ويمكن أن تكون له خلطة" : "لا يظهر في نقطة البيع ولا فواتير المبيعات"}><Select value={f.saleClass} onChange={s("saleClass")} data-prod-sale><option value="">لا يُباع</option><option value="STOCK">صنف مخزني</option><option value="RECIPE">صنف له خلطة</option><option value="SERVICE">صنف خدمي</option></Select></Field>
        {clash && <div className="alert warn small" style={{ gridColumn: "1 / -1" }} data-prod-clash>الصنف الذي يُباع كخدمة لا يكون مخزنياً أو مكوِّناً في المشتريات. عرّف المادة المخزنية صنفاً مستقلاً.</div>}
        <Field label="الرمز SKU (تلقائي)"><Input value={f.sku || ""} onChange={s("sku")} dir="ltr" /></Field>
        <Field label="الباركود"><Input value={f.barcode || ""} onChange={s("barcode")} dir="ltr" /></Field>
        <Field label="التصنيف"><div className="row" style={{ gap: 6, flexWrap: "nowrap" }}><Select style={{ flex: 1, minWidth: 0 }} value={f.categoryId || ""} onChange={s("categoryId")} data-prod-cat><option value="">—</option><CategoryOptions cats={cats} /></Select><button type="button" className="btn sm ghost" title="تصنيف جديد" data-prod-cat-new onClick={() => setNewCat(true)}>＋</button></div></Field>
        <Field label="الوحدة"><Input value={f.unit} onChange={s("unit")} list="units" /><datalist id="units"><option value="حبة" /><option value="كرتون" /><option value="كيلو" /><option value="لتر" /><option value="علبة" /><option value="كيس" /><option value="متر" /><option value="خدمة" /></datalist></Field>
        <Field label="سعر البيع"><NumInput value={f.salePrice} onChange={s("salePrice")} /></Field>
        <Field label="سعر الشراء الافتراضي"><NumInput value={f.purchasePrice} onChange={s("purchasePrice")} /></Field>
        <Field label="الضريبة"><Select value={f.taxCode} onChange={s("taxCode")}>{["S", "Z", "E", "O"].map((t) => <option key={t} value={t}>{TAX_AR[t]}</option>)}</Select></Field>
        {CFG.country === "EG" && <Field label="نوع كود الصنف (منظومة الضرائب)" hint="EGS: كود داخلي مسجل على بوابة المصلحة · GS1: باركود عالمي"><Select value={f.etaItemType || "EGS"} onChange={s("etaItemType")}><option value="EGS">EGS</option><option value="GS1">GS1</option></Select></Field>}
        {CFG.country === "EG" && <Field label="كود الصنف في المنظومة" hint={(f.etaItemType || "EGS") === "EGS" ? "فارغ = EG-<رقم التسجيل>-<رمز الصنف> (يجب تسجيله على البوابة)" : "رقم GS1 (8–14 رقماً)"}><Input value={f.etaItemCode || ""} onChange={s("etaItemCode")} dir="ltr" /></Field>}
        {CFG.country === "EG" && <Field label="وحدة القياس في المنظومة"><Select value={f.etaUnitType || "EA"} onChange={s("etaUnitType")}>{[["EA", "قطعة/وحدة"], ["KGM", "كيلوجرام"], ["GRM", "جرام"], ["LTR", "لتر"], ["MTR", "متر"], ["MTK", "متر مربع"], ["BOX", "علبة/كرتونة"], ["PK", "عبوة"], ["HUR", "ساعة"], ["DAY", "يوم"], ["MON", "شهر"], ["SET", "طقم"]].map(([k, v]) => <option key={k} value={k}>{k} — {v}</option>)}</Select></Field>}
        {f.type === "STOCK" && <Field label="حد إعادة الطلب"><NumInput value={f.reorderLevel} onChange={s("reorderLevel")} /></Field>}
        {f.type === "STOCK" && <Field label="الدفعات والصلاحية" hint="يُطلب رقم الدفعة وتاريخ الانتهاء عند الشراء، ويُصرف الأقرب انتهاءً أولاً (FEFO)"><label className="check"><input type="checkbox" checked={!!f.trackLots} onChange={s("trackLots")} /> تتبع الدفعات وتواريخ الانتهاء</label></Field>}
        {f.type === "STOCK" && f.trackLots && <Field label="مدة الصلاحية الافتراضية (يوم)" hint="تُستخدم لحساب تاريخ الانتهاء إن لم يُدخل عند الشراء"><NumInput value={f.shelfLifeDays || ""} onChange={s("shelfLifeDays")} /></Field>}
        {f.type === "STOCK" && !p.id && <Field label="رصيد افتتاحي (كمية)" hint="يُقيّم بسعر الشراء ويُرحّل كرصيد افتتاحي"><NumInput value={f.openingQty || ""} onChange={s("openingQty")} /></Field>}
        <Field label="الصورة"><div className="row"><label className="btn sm">اختيار صورة<input type="file" accept="image/*" hidden onChange={async (e) => { const file = e.target.files?.[0]; if (file) setF({ ...f, image: await fileToDataUrl(file, 600) }); }} /></label>{f.image && <><img src={f.image} style={{ width: 40, height: 40, borderRadius: 6, objectFit: "cover" }} alt="" /><button className="btn ghost sm" onClick={() => setF({ ...f, image: null })}>✕</button></>}</div></Field>
        {p.id && <Field label="الحالة"><label className="check"><input type="checkbox" checked={!!f.isActive} onChange={s("isActive")} /> نشط (يظهر في البيع)</label></Field>}
      </div>
      {f.type === "STOCK" && <div className="mt">
        <div className="row between"><b>وحدات البيع الإضافية (عبوات)</b><button className="btn sm" onClick={() => setF({ ...f, uoms: [...f.uoms, { key: Math.random(), name: "كرتون", factor: 12, barcode: "", salePrice: "", purchasePrice: "" }] })}>＋ عبوة</button></div>
        <div className="hint">المخزون يُحفظ بالوحدة الأساسية ({f.unit || "حبة"})؛ العبوة = عدد الوحدات الأساسية × معامل التحويل، ولها باركود وسعر خاصان تُستخدم في الفواتير ونقطة البيع. اترك السعر فارغاً ليُحسب = سعر الوحدة × المعامل.</div>
        {!!f.uoms.length && <table className="tbl compact mt"><thead><tr><th>اسم العبوة</th><th style={{ width: 110 }}>تحتوي ({f.unit || "حبة"})</th><th>باركود العبوة</th><th style={{ width: 130 }}>سعر البيع</th><th style={{ width: 130 }}>سعر الشراء</th><th /></tr></thead>
          <tbody>{f.uoms.map((u: any) => <tr key={u.key}><td><Input value={u.name} onChange={(e) => updU(u.key, { name: e.target.value })} list="uom-names" /></td><td><NumInput value={u.factor} onChange={(e) => updU(u.key, { factor: e.target.value })} /></td><td><Input value={u.barcode || ""} onChange={(e) => updU(u.key, { barcode: e.target.value })} dir="ltr" /></td><td><NumInput value={u.salePrice ?? ""} placeholder={String(Math.round(Number(f.salePrice || 0) * Number(u.factor || 0) * 100) / 100)} onChange={(e) => updU(u.key, { salePrice: e.target.value })} /></td><td><NumInput value={u.purchasePrice ?? ""} placeholder={String(Math.round(Number(f.purchasePrice || 0) * Number(u.factor || 0) * 100) / 100)} onChange={(e) => updU(u.key, { purchasePrice: e.target.value })} /></td><td><button className="btn ghost sm" onClick={() => setF({ ...f, uoms: f.uoms.filter((x: any) => x.key !== u.key) })}>✕</button></td></tr>)}</tbody></table>}
        <datalist id="uom-names"><option value="كرتون" /><option value="علبة" /><option value="درزن" /><option value="شد" /><option value="كيس" /><option value="طرد" /></datalist>
      </div>}
    </Modal>
    {newCat && <CategoryEditor c={{}} cats={cats} onClose={async (r) => { setNewCat(false); if (r) { setCats(await api("/categories")); setF((x: any) => ({ ...x, categoryId: r.id })); } }} />}
  </>);
}

function CategoriesModal({ onClose }: { onClose: () => void }) {
  const { data, reload } = useFetch("/categories");
  const { run } = useAction();
  const [name, setName] = useState("");
  const [color, setColor] = useState("#0f766e");
  return (
    <Modal narrow title="تصنيفات الأصناف" onClose={onClose}>
      <div className="row mb"><Input placeholder="اسم التصنيف" value={name} onChange={(e) => setName(e.target.value)} /><input type="color" value={color} onChange={(e) => setColor(e.target.value)} /><button className="btn primary sm" onClick={() => run(async () => { await api("/categories", { body: { name, color } }); setName(""); reload(); })}>إضافة</button></div>
      <table className="tbl compact"><tbody>{(data || []).map((c: any) => <tr key={c.id}><td><span className="badge" style={{ background: c.color + "22", boxShadow: `inset 3px 0 0 ${c.color}`, color: "var(--text)" }}>{c.name}</span></td><td className="muted">{c.count} صنف</td><td><button className="btn ghost sm" onClick={() => run(async () => { if (confirmDlg("حذف التصنيف؟ (الأصناف تبقى بدون تصنيف)")) { await api(`/categories/${c.id}`, { method: "DELETE" }); reload(); } })}>✕</button></td></tr>)}</tbody></table>
    </Modal>
  );
}

export function StockCardModal({ p, onClose }: { p: any; onClose: () => void }) {
  const [from, setFrom] = useState(today().slice(0, 4) + "-01-01");
  const [to, setTo] = useState(today());
  const { data } = useFetch(`/inventory/card/${p.id}${q({ from, to })}`);
  const SRC: Record<string, string> = { PRODUCTION: "طبخة / تصنيع", PRODUCTION_CANCEL: "إلغاء طبخة", MFG_ISSUE: "صرف لأمر تصنيع", MAINT: "قطع غيار لأمر صيانة", MFG_RETURN: "إرجاع من أمر تصنيع", MFG_RECEIPT: "استلام إنتاج", MFG_BYPRODUCT: "منتج ثانوي", MFG_UNBUILD: "فك", STOCK_ADJUSTMENT: "تسوية مخزون", DAMAGE: "إتلاف", SALE: "بيع", SALE_RETURN: "مرتجع بيع", PURCHASE: "شراء", PURCHASE_RETURN: "مرتجع شراء", ADJUSTMENT: "تسوية جرد", OPENING: "رصيد افتتاحي", TRANSFER: "تحويل", POS: "نقطة بيع", PURCHASE_REVISION: "عكس شراء (تعديل فاتورة)", PURCHASE_REV_COST: "فرق سعر تعديل شراء" };
  return (
    <Modal wide title={`كرت الصنف: ${p.name} (${p.sku})`} onClose={onClose} footer={<><PrintBtn />{data && <ExportBtn name={`كرت صنف ${p.sku}`} rows={() => data.rows.map((r: any) => ({ التاريخ: r.date, الحركة: SRC[r.sourceType], المرجع: r.reference, المستودع: r.warehouse, الكمية: r.qty, "تكلفة الوحدة": r.unitCost, القيمة: r.value, "رصيد الكمية": r.balanceQty, "رصيد القيمة": r.balanceVal }))} />}<button className="btn" onClick={onClose}>إغلاق</button></>}>
      <div className="no-print mb"><DateRange from={from} to={to} onChange={(f, t) => { setFrom(f); setTo(t); }} /></div>
      {!data ? <Loading /> : <div className="table-wrap"><table className="tbl compact"><thead><tr><th>التاريخ</th><th>الحركة</th><th>المرجع</th><th>المستودع</th><th className="n">وارد</th><th className="n">صادر</th><th className="n">تكلفة الوحدة</th><th className="n">القيمة</th><th className="n">رصيد الكمية</th><th className="n">رصيد القيمة</th><th className="n">متوسط التكلفة</th></tr></thead>
        <tbody>{data.rows.map((r: any) => <tr key={r.id}><td className="dt">{fmtDate(r.date)}</td><td>{SRC[r.sourceType] || r.sourceType}</td><td>{r.reference}</td><td>{r.warehouse}</td><td className="n pos-val">{Number(r.qty) > 0 ? Number(r.qty) : ""}</td><td className="n neg-val">{Number(r.qty) < 0 ? -Number(r.qty) : ""}</td><td className="n"><Money v={r.unitCost} /></td><td className="n"><Money v={r.value} sign /></td><td className="n">{Number(r.balanceQty)}</td><td className="n"><Money v={r.balanceVal} /></td><td className="n">{Number(r.balanceQty) > 0 ? money(Number(r.balanceVal) / Number(r.balanceQty)) : ""}</td></tr>)}</tbody></table></div>}
    </Modal>
  );
}

// ─── inventory: valuation, warehouses, adjustments ─────────────────────────
export function InventoryPage() {
  const { can } = useCompanyContext();
  const [tab, setTab] = useTabParam("valuation");
  const val = useFetch(`/inventory/valuation`);
  const wh = useFetch("/warehouses");
  const adj = useFetch("/inventory/adjustments");
  const [newAdj, setNewAdj] = useState<string | null>(null);
  const { run } = useAction();
  const [whName, setWhName] = useState("");
  const [vt, setVt] = useState("");
  const [vc, setVc] = useState("");
  const [vw, setVw] = useState("");
  const [vl, setVl] = useState(false);
  const vrows = (val.data?.rows || []).filter((r: any) => matches(r, vt, ["sku", "name", "category"]) && (!vc || r.category === vc) && (!vw || r.warehouse === vw) && (!vl || Number(r.qty) <= Number(r.reorderLevel)));
  const vs = useSorted(vrows);
  const vcats = [...new Set((val.data?.rows || []).map((r: any) => r.category).filter(Boolean))] as string[];
  const vwhs = [...new Set((val.data?.rows || []).map((r: any) => r.warehouse))] as string[];
  const [at, setAt] = useState("");
  const [ak, setAk] = useState("");
  const [card, setCard] = useState<any>(null);
  const arows = (adj.data || []).filter((a: any) => matches(a, at, ["number", "warehouse", "notes", (x) => (x.lines || []).map((l: any) => l.name).join(" ")]) && (!ak || a.kind === ak));
  return (
    <div className="grid">
      <div className="tabs"><button className={tab === "valuation" ? "active" : ""} onClick={() => setTab("valuation")}>تقييم المخزون</button><button className={tab === "adj" ? "active" : ""} onClick={() => setTab("adj")}>الجرد والتسويات والتحويلات</button><button className={tab === "wh" ? "active" : ""} onClick={() => setTab("wh")}>المستودعات</button></div>
      {tab === "valuation" && <div className="card"><div className="card-h"><h3>تقييم المخزون (متوسط مرجح)</h3><div className="row">{val.data && <span className={"badge " + (val.data.matches ? "green" : "red")}>{val.data.matches ? "مطابق لحساب المخزون ✓" : `فرق مع الحساب: ${money(val.data.total - val.data.glBalance)}`}</span>}<PrintBtn />{val.data && <ExportBtn name="تقييم المخزون" rows={() => val.data.rows.map((r: any) => ({ الرمز: r.sku, الصنف: r.name, التصنيف: r.category, المستودع: r.warehouse, الكمية: r.qty, "متوسط التكلفة": r.avgCost, "القيمة": r.value, "قيمة البيع": r.retail }))} />}</div></div>
        <div className="card-b no-print" style={{ paddingBottom: 0 }}><div className="toolbar"><SearchBox value={vt} onChange={setVt} placeholder="بحث بالصنف / الرمز" />{vcats.length > 0 && <Select value={vc} onChange={(e) => setVc(e.target.value)}><option value="">كل التصنيفات</option>{vcats.map((c) => <option key={c} value={c}>{c}</option>)}</Select>}{vwhs.length > 1 && <Select value={vw} onChange={(e) => setVw(e.target.value)}><option value="">كل المستودعات</option>{vwhs.map((w) => <option key={w} value={w}>{w}</option>)}</Select>}<label className="check"><input type="checkbox" checked={vl} onChange={(e) => setVl(e.target.checked)} /> عند حد الطلب أو أقل</label><FilterInfo shown={vrows.length} total={val.data?.rows.length || 0} active={!!(vt || vc || vw || vl)} onClear={() => { setVt(""); setVc(""); setVw(""); setVl(false); }} /></div></div>
        {!val.data ? <Loading /> : <div className="table-wrap"><table className="tbl"><thead><tr><Th k="sku" s={vs}>الرمز</Th><Th k="name" s={vs}>الصنف</Th><Th k="category" s={vs}>التصنيف</Th><Th k="warehouse" s={vs}>المستودع</Th><Th k="qty" s={vs} n>الكمية</Th><Th k="avgCost" s={vs} n>متوسط التكلفة</Th><Th k="value" s={vs} n>قيمة التكلفة</Th><Th k="retail" s={vs} n>قيمة البيع</Th><th className="n">هامش متوقع</th><th className="no-print" /></tr></thead>
          <tbody>{vs.sorted.map((r: any) => <tr key={r.id + r.warehouseId}><td className="num">{r.sku}</td><td>{r.name}</td><td>{r.category}</td><td>{r.warehouse}</td><td className={"n " + (Number(r.qty) <= Number(r.reorderLevel) ? "neg-val" : "")}>{Number(r.qty)}</td><td className="n"><Money v={r.avgCost} /></td><td className="n"><Money v={r.value} /></td><td className="n"><Money v={r.retail} /></td><td className="n"><Money v={r.retail - r.value} sign /></td><td className="no-print"><button className="btn sm ghost" onClick={() => setCard({ id: r.id, name: r.name, sku: r.sku })}>كرت الصنف</button></td></tr>)}</tbody>
          <tfoot><tr><td colSpan={6}>الإجمالي {vrows.length !== val.data.rows.length ? `(${vrows.length} من ${val.data.rows.length})` : ""}</td><td className="n"><Money v={vrows.reduce((a: number, r: any) => a + Number(r.value), 0)} /></td><td className="n"><Money v={vrows.reduce((a: number, r: any) => a + Number(r.retail), 0)} /></td><td colSpan={2} /></tr></tfoot></table></div>}</div>}
      {tab === "adj" && <div className="card"><div className="card-h"><h3>الجرد والتسويات</h3>{can("inventory.write") && <div className="row"><button className="btn primary sm" onClick={() => setNewAdj("COUNT")}>＋ جرد فعلي</button><button className="btn sm" onClick={() => setNewAdj("OPENING")}>＋ أرصدة افتتاحية</button><button className="btn sm" onClick={() => setNewAdj("TRANSFER")}>＋ تحويل بين مستودعات</button></div>}</div>
        <div className="card-b" style={{ paddingBottom: 0 }}><div className="toolbar"><SearchBox value={at} onChange={setAt} placeholder="بحث بالرقم / الصنف / المستودع" /><Select value={ak} onChange={(e) => setAk(e.target.value)}><option value="">كل الأنواع</option><option value="COUNT">جرد</option><option value="OPENING">رصيد افتتاحي</option><option value="TRANSFER">تحويل</option></Select><FilterInfo shown={arows.length} total={adj.data?.length || 0} active={!!(at || ak)} onClear={() => { setAt(""); setAk(""); }} /><div className="grow" />{adj.data && <ExportBtn name="حركات المخزون" rows={() => arows.map((a: any) => ({ الرقم: a.number, التاريخ: a.date, النوع: ({ COUNT: "جرد", OPENING: "رصيد افتتاحي", TRANSFER: "تحويل" } as any)[a.kind], المستودع: a.warehouse, الأصناف: a.lines.map((l: any) => `${l.name} (${l.qty})`).join("، "), القيمة: a.totalValue, ملاحظات: a.notes }))} />}</div></div>
        {!adj.data ? <Loading /> : !arows.length ? <Empty /> : <div className="table-wrap"><table className="tbl"><thead><tr><th>الرقم</th><th>التاريخ</th><th>النوع</th><th>المستودع</th><th>الأصناف</th><th className="n">أثر القيمة</th><th>ملاحظات</th></tr></thead><tbody>{arows.map((a: any) => <tr key={a.id}><td>{a.number}</td><td className="dt">{fmtDate(a.date)}</td><td>{{ COUNT: "جرد", OPENING: "رصيد افتتاحي", TRANSFER: "تحويل" }[a.kind as string]}</td><td>{a.warehouse}</td><td className="small">{a.lines.map((l: any) => `${l.name} (${l.qty > 0 ? "+" : ""}${l.qty})`).join("، ")}</td><td className="n"><Money v={a.totalValue} sign /></td><td>{a.notes}</td></tr>)}</tbody></table></div>}</div>}
      {tab === "wh" && <div className="card"><div className="card-h"><h3>المستودعات</h3></div><div className="card-b">
        <table className="tbl compact"><tbody>{(wh.data || []).map((w: any) => <tr key={w.id}><td>{w.code}</td><td>{w.name} {w.isDefault && <span className="badge teal">افتراضي</span>}</td><td>{!w.isDefault && can("inventory.write") && <button className="btn ghost sm" onClick={() => run(async () => { await api(`/warehouses/${w.id}`, { method: "PUT", body: { isDefault: true } }); wh.reload(); })}>جعله افتراضياً</button>}</td></tr>)}</tbody></table>
        {can("inventory.write") && <div className="row mt"><Input placeholder="اسم مستودع جديد" value={whName} onChange={(e) => setWhName(e.target.value)} /><button className="btn primary sm" onClick={() => run(async () => { await api("/warehouses", { body: { code: "WH" + ((wh.data?.length || 0) + 1), name: whName } }); setWhName(""); wh.reload(); })}>إضافة</button></div>}
      </div></div>}
      {card && <StockCardModal p={card} onClose={() => setCard(null)} />}
      {newAdj && <AdjustmentModal kind={newAdj} warehouses={wh.data || []} onClose={(s) => { setNewAdj(null); if (s) { adj.reload(); val.reload(); setTab("adj"); } }} />}
    </div>
  );
}

export function AdjustmentModal({ kind, warehouses, onClose, product }: { kind: string; warehouses: any[]; onClose: (s?: boolean) => void; product?: any }) {
  const { run, busy } = useAction();
  const [date, setDate] = useState(today());
  const [wh, setWh] = useState(warehouses[0]?.id || "");
  const [to, setTo] = useState(warehouses[1]?.id || "");
  const [notes, setNotes] = useState("");
  const [lines, setLines] = useState<{ key: number; product: any; qty: number; unitCost: number }[]>([{ key: 1, product: product || null, qty: 0, unitCost: product ? Number(product.purchasePrice || 0) : 0 }]);
  const title = { COUNT: "جرد فعلي (تسوية الرصيد إلى الكمية المعدودة)", OPENING: "أرصدة افتتاحية للمخزون", TRANSFER: "تحويل بين المستودعات", DAMAGE: "إتلاف / صرف تالف من المخزون" }[kind];
  return (
    <Modal wide title={title} onClose={() => onClose()} footer={<><button className="btn" onClick={() => onClose()}>إلغاء</button><button className="btn primary" disabled={busy} onClick={() => run(async () => { await api("/inventory/adjustments", { body: { kind, date, warehouseId: wh, toWarehouse: to, notes, lines: lines.filter((l) => l.product).map((l) => ({ productId: l.product.id, qty: l.qty, unitCost: l.unitCost })) } }); onClose(true); }, "تم الترحيل")}>ترحيل</button></>}>
      <div className="form-grid">
        <Field label="التاريخ"><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
        <Field label={kind === "TRANSFER" ? "من مستودع" : "المستودع"}><Select value={wh} onChange={(e) => setWh(e.target.value)}>{warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</Select></Field>
        {kind === "TRANSFER" && <Field label="إلى مستودع"><Select value={to} onChange={(e) => setTo(e.target.value)}>{warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</Select></Field>}
        <Field label="ملاحظات" span2><Input value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
      </div>
      <table className="tbl compact mt"><thead><tr><th style={{ width: "50%" }}>الصنف</th><th>{kind === "COUNT" ? "الكمية المعدودة" : "الكمية"}</th>{kind !== "TRANSFER" && kind !== "DAMAGE" && <th>تكلفة الوحدة</th>}<th /></tr></thead>
        <tbody>{lines.map((l) => <tr key={l.key}><td><Picker value={l.product} onChange={(p: any) => setLines((ls) => ls.map((x) => (x.key === l.key ? { ...x, product: p, unitCost: p ? Number(p.avgCost || p.purchasePrice) : 0 } : x)))} fetcher={async (s) => (await productFetcher(s)).filter((p: any) => p.type === "STOCK")} label={(p: any) => `${p.name} (متاح ${Number(p.qty)})`} /></td><td><NumInput value={l.qty} onChange={(e) => setLines((ls) => ls.map((x) => (x.key === l.key ? { ...x, qty: Number(e.target.value) } : x)))} /></td>{kind !== "TRANSFER" && kind !== "DAMAGE" && <td><NumInput value={l.unitCost} onChange={(e) => setLines((ls) => ls.map((x) => (x.key === l.key ? { ...x, unitCost: Number(e.target.value) } : x)))} /></td>}<td><button className="btn ghost sm" onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}>✕</button></td></tr>)}</tbody></table>
      <button className="btn sm mt" onClick={() => setLines((ls) => [...ls, { key: Date.now(), product: null, qty: 0, unitCost: 0 }])}>＋ سطر</button>
      {kind === "COUNT" && <div className="hint mt">الفروق تُرحّل تلقائياً: الزيادة إلى «أرباح فروقات الجرد» والعجز إلى «عجز وتالف المخزون».</div>}
      {kind === "DAMAGE" && <div className="hint mt">يُخرج الصنف من المخزون بمتوسط تكلفته، والقيد: من ح/ عجز وتالف المخزون إلى ح/ المخزون. اذكر السبب في الملاحظات.</div>}
    </Modal>
  );
}
