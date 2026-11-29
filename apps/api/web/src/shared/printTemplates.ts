/**
 * Invoice print templates: a set of ready designs in every paper size (A4 and A5 upright or sideways, A6, Letter, and
 * 112, 80, 76 and 58mm rolls), each one a
 * base style plus options the establishment can change (colour, what is shown, the texts). The chosen defaults and
 * the establishment's own templates are stored in companies.invoice_template and travel with every invoice.
 */
export type TplSize = "A4" | "A4L" | "A5" | "A5L" | "A6" | "LETTER" | "T112" | "T80" | "T76" | "T58";
export type TplStyle = "classic" | "modern" | "bold" | "minimal" | "elegant" | "letterhead" | "banded" | "sidebar" | "boxed" | "soft";
/** What the page needs to know about each size: the @page rule, the on-screen width, and how text scales on it. */
export const SIZES: Record<TplSize, { ar: string; page: string; width: number; scale: number; roll?: number }> = {
  A4: { ar: "A4", page: "@page{size:A4;margin:12mm}", width: 800, scale: 1 },
  A4L: { ar: "A4 عرضي", page: "@page{size:A4 landscape;margin:10mm}", width: 1120, scale: 1 },
  A5: { ar: "A5", page: "@page{size:A5;margin:8mm}", width: 560, scale: 0.92 },
  A5L: { ar: "A5 عرضي", page: "@page{size:A5 landscape;margin:7mm}", width: 794, scale: 0.9 },
  A6: { ar: "A6", page: "@page{size:A6;margin:5mm}", width: 397, scale: 0.76 },
  LETTER: { ar: "Letter", page: "@page{size:Letter;margin:12mm}", width: 816, scale: 1 },
  T112: { ar: "حراري 112مم", page: "@page{size:112mm auto;margin:0}", width: 440, scale: 1.08, roll: 112 },
  T80: { ar: "حراري 80مم", page: "@page{size:80mm auto;margin:0}", width: 330, scale: 1, roll: 80 },
  T76: { ar: "حراري 76مم", page: "@page{size:76mm auto;margin:0}", width: 315, scale: 0.98, roll: 76 },
  T58: { ar: "حراري 58مم", page: "@page{size:58mm auto;margin:0}", width: 245, scale: 0.875, roll: 58 },
};
export type TplOpts = {
  size: TplSize; style: TplStyle; accent: string; font: "S" | "M" | "L"; english: boolean;
  logo: boolean; logoSize: number; logoPos: "start" | "center" | "end";
  companyAddress: boolean; companyContact: boolean; companyCr: boolean;
  customerAddress: boolean; customerContact: boolean;
  colSku: boolean; colUnit: boolean; colDiscount: boolean; colTax: boolean; striped: boolean; borders: "full" | "rows" | "none";
  words: boolean; paid: boolean; notes: boolean; terms: boolean; footer: boolean; bank: boolean; signatures: boolean; watermark: boolean;
  title: string; headerNote: string; footerText: string; termsText: string; bankText: string; sign1: string; sign2: string; thanks: string;
  unitPrice: boolean; cashier: boolean; topMargin: number; hijri: boolean;
};
export type Tpl = { id: string; name: string; builtin?: boolean; note?: string; opts: TplOpts };
export type TplConfig = { defaults: { doc?: string; pos?: string }; items: Tpl[] };

const BASE: TplOpts = {
  size: "A4", style: "classic", accent: "#0f766e", font: "M", english: false,
  logo: true, logoSize: 60, logoPos: "start", companyAddress: true, companyContact: true, companyCr: true, customerAddress: true, customerContact: true,
  colSku: true, colUnit: true, colDiscount: true, colTax: true, striped: false, borders: "full",
  words: true, paid: true, notes: true, terms: true, footer: true, bank: false, signatures: false, watermark: true,
  title: "", headerNote: "", footerText: "", termsText: "", bankText: "", sign1: "المستلم", sign2: "المحاسب", thanks: "شكراً لتعاملكم معنا",
  unitPrice: true, cashier: true, topMargin: 0, hijri: true,
};
const T = (id: string, name: string, note: string, o: Partial<TplOpts>): Tpl => ({ id, name, note, builtin: true, opts: { ...BASE, ...o } });
export const PRESETS: Tpl[] = [
  T("a4-classic", "كلاسيكي", "A4 · الترويسة والجدول بحدود كاملة", {}),
  T("a4-modern", "عصري", "A4 · شريط ملوّن وجدول مخطط", { style: "modern", striped: true, borders: "rows", accent: "#1d4ed8" }),
  T("a4-bold", "داكن", "A4 · ترويسة داكنة قوية", { style: "bold", striped: true, borders: "rows", accent: "#111827" }),
  T("a4-minimal", "بسيط", "A4 · خطوط خفيفة بلا ألوان", { style: "minimal", borders: "rows", accent: "#374151", colSku: false }),
  T("a4-elegant", "أنيق", "A4 · إطار وشعار في الوسط", { style: "elegant", logoPos: "center", borders: "rows", accent: "#7c2d12", signatures: true }),
  T("a4-bilingual", "عربي / English", "A4 · العناوين باللغتين", { style: "modern", english: true, striped: true, borders: "rows", accent: "#0f766e" }),
  T("a4-compact", "مكثّف", "A4 · خط صغير لفواتير السطور الكثيرة", { font: "S", colSku: false, words: false, borders: "rows" }),
  T("a4-letterhead", "ورق مروّس", "A4 · بلا ترويسة: يُطبع على ورق المنشأة", { style: "letterhead", logo: false, topMargin: 40, footer: false }),
  T("a4-contract", "مع توقيعات وبنك", "A4 · بيانات التحويل وخانتا التوقيع", { style: "classic", bank: true, signatures: true, accent: "#0e7490" }),
  T("a5-classic", "A5 كلاسيكي", "نصف ورقة · للمحلات والتسليم", { size: "A5", font: "S", colSku: false, logoSize: 44 }),
  T("a5-modern", "A5 عصري", "نصف ورقة · شريط ملوّن", { size: "A5", font: "S", style: "modern", striped: true, borders: "rows", colSku: false, logoSize: 44, accent: "#1d4ed8" }),
  T("t80-standard", "حراري 80مم", "إيصال نقطة البيع", { size: "T80", font: "M", thanks: "شكراً لتسوقكم معنا", logoSize: 40 }),
  T("t80-detailed", "حراري 80مم مفصّل", "السعر والضريبة لكل سطر", { size: "T80", font: "M", colTax: true, colSku: true, customerContact: true, thanks: "شكراً لتسوقكم معنا", logoSize: 40 }),
  T("t80-large", "حراري 80مم خط كبير", "أوضح للقراءة", { size: "T80", font: "L", unitPrice: false, thanks: "شكراً لتسوقكم معنا", logoSize: 40 }),
  T("t58-compact", "حراري 58مم", "للطابعات الصغيرة والمحمولة", { size: "T58", font: "S", companyAddress: false, unitPrice: false, thanks: "شكراً لتسوقكم معنا", logoSize: 30 }),
  // 3.66.0: more designs and every paper size
  T("a4-banded", "شريط علوي", "A4 · شريط بلون المنشأة وإجمالي بارز", { style: "banded", striped: true, borders: "rows", accent: "#0f766e" }),
  T("a4-sidebar", "شريط جانبي", "A4 · شريط ملوّن بطول الورقة", { style: "sidebar", borders: "rows", accent: "#6d28d9" }),
  T("a4-boxed", "رسمي بمربعات", "A4 · كل قسم في إطار، للجهات والمناقصات", { style: "boxed", accent: "#1f2937", signatures: true }),
  T("a4-boxed-en", "رسمي عربي / English", "A4 · مربعات وعناوين باللغتين", { style: "boxed", english: true, accent: "#0e7490" }),
  T("a4-soft", "ناعم", "A4 · بطاقات بزوايا دائرية وألوان هادئة", { style: "soft", borders: "rows", accent: "#be123c" }),
  T("a4-gold", "فاخر", "A4 · إطار ذهبي وشعار في الوسط مع توقيعات", { style: "elegant", logoPos: "center", borders: "rows", accent: "#a16207", signatures: true, bank: true }),
  T("a4-services", "خدمات واستشارات", "A4 · بلا رموز ولا وحدات، مع خانتي التوقيع", { style: "minimal", borders: "rows", accent: "#0e7490", colSku: false, colUnit: false, colDiscount: false, signatures: true, sign1: "العميل", sign2: "مقدّم الخدمة" }),
  T("a4-wholesale", "جملة وتوزيع", "A4 · خط صغير وعمود الخصم لفواتير السطور الكثيرة", { style: "banded", font: "S", striped: true, borders: "rows", accent: "#15803d", words: false }),
  T("a4l-classic", "A4 عرضي", "ورقة بالعرض · متسع للأعمدة والأوصاف الطويلة", { size: "A4L" }),
  T("a4l-modern", "A4 عرضي عصري", "ورقة بالعرض · شريط ملوّن وجدول مخطط", { size: "A4L", style: "modern", striped: true, borders: "rows", accent: "#1d4ed8" }),
  T("letter-classic", "Letter كلاسيكي", "مقاس Letter الأمريكي", { size: "LETTER" }),
  T("letter-modern", "Letter عصري", "مقاس Letter · شريط ملوّن", { size: "LETTER", style: "banded", striped: true, borders: "rows", accent: "#1d4ed8" }),
  T("a5-banded", "A5 شريط علوي", "نصف ورقة · شريط بلون المنشأة", { size: "A5", font: "S", style: "banded", striped: true, borders: "rows", colSku: false, logoSize: 44 }),
  T("a5-boxed", "A5 رسمي", "نصف ورقة · مربعات", { size: "A5", font: "S", style: "boxed", colSku: false, logoSize: 40, accent: "#1f2937" }),
  T("a5-minimal", "A5 بسيط", "نصف ورقة · بلا ألوان، يوفّر الحبر", { size: "A5", font: "S", style: "minimal", borders: "rows", colSku: false, logoSize: 40, accent: "#374151", words: false }),
  T("a5l-classic", "A5 عرضي", "نصف ورقة بالعرض · دفاتر الفواتير المعتادة", { size: "A5L", font: "S", logoSize: 44, colSku: false }),
  T("a5l-modern", "A5 عرضي عصري", "نصف ورقة بالعرض · شريط ملوّن", { size: "A5L", font: "S", style: "modern", striped: true, borders: "rows", logoSize: 44, colSku: false, accent: "#0f766e" }),
  T("a6-compact", "A6 صغير", "ربع ورقة · للتوصيل والمحلات الصغيرة", { size: "A6", font: "S", style: "minimal", borders: "rows", colSku: false, colUnit: false, colDiscount: false, companyCr: false, customerAddress: false, words: false, terms: false, logoSize: 30, accent: "#111827" }),
  T("t112-wide", "حراري 112مم (4 إنش)", "للطابعات العريضة والمحمولة · رمز وضريبة لكل سطر", { size: "T112", font: "M", colSku: true, colTax: true, customerContact: true, thanks: "شكراً لتعاملكم معنا", logoSize: 48 }),
  T("t80-minimal", "حراري 80مم مختصر", "بلا شعار ولا عنوان · يوفّر الورق", { size: "T80", font: "M", logo: false, companyAddress: false, companyContact: false, companyCr: false, unitPrice: false, cashier: false, footer: false, thanks: "" }),
  T("t80-restaurant", "حراري 80مم للمطاعم", "خط كبير ورقم الطلب والطاولة", { size: "T80", font: "L", colSku: false, thanks: "بالهناء والشفاء", logoSize: 44 }),
  T("t76-standard", "حراري 76مم", "لطابعات 76مم", { size: "T76", font: "M", thanks: "شكراً لتسوقكم معنا", logoSize: 38 }),
  T("t58-detailed", "حراري 58مم مفصّل", "السعر والكمية لكل سطر", { size: "T58", font: "S", unitPrice: true, companyAddress: true, thanks: "شكراً لتسوقكم معنا", logoSize: 30 }),
];
export const SIZE_AR = Object.fromEntries(Object.entries(SIZES).map(([k, v]) => [k, v.ar])) as Record<TplSize, string>;
export const STYLE_AR: Record<TplStyle, string> = { classic: "كلاسيكي", modern: "عصري", bold: "داكن", minimal: "بسيط", elegant: "أنيق", letterhead: "ورق مروّس", banded: "شريط علوي", sidebar: "شريط جانبي", boxed: "رسمي بمربعات", soft: "ناعم" };
export const isRoll = (s: TplSize) => !!SIZES[s]?.roll;

const HEX = /^#[0-9a-fA-F]{6}$/;
const str = (v: any, n: number) => String(v ?? "").slice(0, n);
/** Keeps a stored template within what the page can draw (anything unknown falls back to the base design). */
export function cleanOpts(o: any): TplOpts {
  const x = { ...BASE, ...(o || {}) };
  const bool = (k: keyof TplOpts) => ((x as any)[k] = !!(x as any)[k]);
  (["english", "logo", "companyAddress", "companyContact", "companyCr", "customerAddress", "customerContact", "colSku", "colUnit", "colDiscount", "colTax", "striped", "words", "paid", "notes", "terms", "footer", "bank", "signatures", "watermark", "unitPrice", "cashier", "hijri"] as (keyof TplOpts)[]).forEach(bool);
  return { ...x,
    size: SIZES[x.size as TplSize] ? x.size : "A4", style: (Object.keys(STYLE_AR) as TplStyle[]).includes(x.style) ? x.style : "classic",
    accent: HEX.test(x.accent) ? x.accent : BASE.accent, font: ["S", "M", "L"].includes(x.font) ? x.font : "M", logoPos: ["start", "center", "end"].includes(x.logoPos) ? x.logoPos : "start",
    borders: ["full", "rows", "none"].includes(x.borders) ? x.borders : "full", logoSize: Math.min(140, Math.max(20, Math.round(Number(x.logoSize) || 60))), topMargin: Math.min(90, Math.max(0, Math.round(Number(x.topMargin) || 0))),
    title: str(x.title, 60), headerNote: str(x.headerNote, 200), footerText: str(x.footerText, 400), termsText: str(x.termsText, 800), bankText: str(x.bankText, 400), sign1: str(x.sign1, 40), sign2: str(x.sign2, 40), thanks: str(x.thanks, 80) };
}
export function cleanConfig(c: any): TplConfig {
  const items: Tpl[] = Array.isArray(c?.items) ? c.items.slice(0, 30).map((t: any, i: number) => ({ id: /^[a-z0-9-]{3,40}$/.test(t?.id || "") && !PRESETS.some((p) => p.id === t.id) ? t.id : `my-${i + 1}`, name: str(t?.name, 50) || `قالبي ${i + 1}`, opts: cleanOpts(t?.opts) })) : [];
  const all = [...PRESETS, ...items]; const ok = (id: any, roll: boolean) => (all.some((t) => t.id === id && isRoll(t.opts.size) === roll) ? id : undefined);
  return { defaults: { doc: ok(c?.defaults?.doc, false), pos: ok(c?.defaults?.pos, true) }, items };
}
export const allTemplates = (c: any): Tpl[] => [...PRESETS, ...cleanConfig(c).items];
/** The template to print with: the one asked for, else the establishment's default for this use, else the classic. */
export function resolveTpl(c: any, use: "doc" | "pos", id?: string | null): Tpl {
  const cfg = cleanConfig(c), all = [...PRESETS, ...cfg.items];
  return all.find((t) => t.id === id) || all.find((t) => t.id === cfg.defaults[use]) || PRESETS.find((t) => t.id === (use === "pos" ? "t80-standard" : "a4-classic"))!;
}
/** Arabic label, with the English one beside it on bilingual templates. */
const EN: Record<string, string> = {
  "الرقم": "No.", "التاريخ": "Date", "الموافق": "Hijri date", "الاستحقاق": "Due date", "العميل": "Customer", "المورد": "Supplier", "البيان": "Description", "الكمية": "Qty", "سعر الوحدة": "Unit price", "خصم": "Disc.",
  "المبلغ قبل الضريبة": "Amount excl. tax", "الضريبة": "Tax", "الإجمالي": "Total", "الإجمالي قبل الخصم": "Subtotal", "الخصم": "Discount", "الإجمالي الخاضع للضريبة": "Taxable amount",
  "ضريبة القيمة المضافة": "VAT", "الإجمالي شامل الضريبة": "Total incl. tax", "المسدد": "Paid", "المتبقي": "Balance due", "الرقم الضريبي": "VAT No.", "السجل التجاري": "C.R.", "ملاحظات": "Notes",
  "فاتورة ضريبية": "Tax Invoice", "فاتورة ضريبية مبسطة": "Simplified Tax Invoice", "عرض سعر": "Quotation", "إشعار دائن": "Credit Note", "إشعار مدين": "Debit Note", "الوحدة": "Unit", "الرمز": "Code", "بيانات التحويل البنكي": "Bank details",
};
export const lbl = (o: TplOpts, ar: string) => (o.english && EN[ar] ? `${ar} / ${EN[ar]}` : ar);
export const enOf = (ar: string) => EN[ar] || "";

/** A made-up invoice for previews in the gallery and the editor. */
export function sampleDoc(company: any, vatRate: number, _cur?: string): any {
  const L = [["خدمة تركيب وصيانة", "SRV-01", 2, "ساعة", 350, 0], ["طابعة ليزر مكتبية", "PRN-220", 1, "حبة", 1450, 5], ["ورق تصوير A4 — كرتون", "PPR-A4", 4, "كرتون", 95, 0]] as [string, string, number, string, number, number][];
  const lines = L.map(([description, sku, qty, unit, unitPrice, discountPct], i) => { const net = Math.round(qty * unitPrice * (1 - discountPct / 100) * 100) / 100, vat = Math.round(net * vatRate) / 100; return { id: `s${i}`, description, sku, qty, unit, unitPrice, discountPct, netAmount: net, vatAmount: vat, total: net + vat }; });
  const subtotal = L.reduce((a, l) => a + l[2] * l[4], 0), taxable = lines.reduce((a, l) => a + l.netAmount, 0), vatTotal = lines.reduce((a, l) => a + l.vatAmount, 0);
  return { id: "sample", direction: "SALE", kind: "INVOICE", invoiceType: "STANDARD", status: "POSTED", number: "INV-2026-00125", date: new Date().toISOString().slice(0, 10), issuedAt: new Date().toISOString(), dueDate: new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10),
    partnerName: "شركة الأفق للتجارة", partner: { street: "طريق الملك فهد", district: "العليا", city: "الرياض", postalCode: "12211", vatNumber: "310000000000003", crNumber: "1010000000", phone: "0110000000" },
    lines, subtotal, discountTotal: subtotal - taxable, taxable, vatTotal, total: taxable + vatTotal, amountPaid: 1000, notes: "التسليم خلال ثلاثة أيام عمل.", createdBy: "أحمد", tenders: [{ method: "CASH", amount: 1000 }], exchangeRate: 1,
    company: { ...(company || {}), nameAr: company?.nameAr || "منشأتك التجارية", vatNumber: company?.vatNumber || "300000000000003" } };
}
