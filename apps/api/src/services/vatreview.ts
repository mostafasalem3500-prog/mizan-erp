/**
 * 3.60.0 — review before a VAT return is filed: what in the period's documents would make the return wrong or hard
 * to defend. Nothing here changes a figure; each line says what was found, how many, and where to fix it.
 */
import { Db } from "../db/pool";
import { isDate, r2, today } from "../lib/core";
import { IS_EG } from "../lib/country";
import { vatReturn } from "./reports";

type Level = "ok" | "warn" | "block";
export async function vatReview(t: Db, C: string, q: { from?: string; to?: string }) {
  const to = isDate(q.to) ? String(q.to) : today();
  const from = isDate(q.from) ? String(q.from) : to.slice(0, 8) + "01";
  const items: { key: string; level: Level; label: string; count?: number; detail?: string; to?: string; sample?: string[] }[] = [];
  const it = (key: string, level: Level, label: string, o: { count?: number; detail?: string; to?: string; sample?: string[] } = {}) => items.push({ key, level, label, ...o });
  const P = [C, from, to];
  const DOC = `i.company_id=$1 AND i.kind IN ('INVOICE','CREDIT_NOTE','DEBIT_NOTE') AND i.date BETWEEN $2 AND $3`;
  const nums = (rows: any[]) => rows.slice(0, 8).map((r) => String(r.number));

  const filed = await t.rows(`SELECT period_from, period_to FROM vat_returns WHERE company_id=$1 AND period_from <= $3 AND period_to >= $2`, P);
  it("filed", filed.length ? "block" : "ok", filed.length ? "الفترة تتقاطع مع إقرار مقدَّم من قبل" : "لا إقرار مقدَّم يتقاطع مع الفترة", { count: filed.length, to: "/vat" });

  const r = await vatReturn(t, C, { from, to });
  it("ledger", r.reconciled ? "ok" : "block", r.reconciled ? "ضريبة المستندات تطابق حسابي الضريبة في الأستاذ" : "ضريبة المستندات لا تطابق حسابي الضريبة في الأستاذ — يوجد قيد يدوي على حساب الضريبة أو مستند ناقص",
    { detail: r.reconciled ? undefined : `المخرجات: مستندات ${r.outputVat} / أستاذ ${r.glOutputVat} — المدخلات: مستندات ${r.inputVat} / أستاذ ${r.glInputVat}`, to: "/reports?tab=ledger" });

  const drafts = await t.rows(`SELECT i.number, i.direction FROM invoices i WHERE ${DOC} AND i.status='DRAFT' ORDER BY i.date`, P);
  it("drafts", drafts.length ? "warn" : "ok", drafts.length ? "مستندات غير مرحّلة بتاريخ الفترة — لن تدخل الإقرار حتى تُرحَّل" : "لا مستندات غير مرحّلة في الفترة", { count: drafts.length, sample: nums(drafts), to: drafts.some((d: any) => d.direction === "SALE") ? "/sales/invoices" : "/purchases/invoices" });

  const noRef = await t.rows(`SELECT i.number FROM invoices i WHERE ${DOC} AND i.direction='PURCHASE' AND i.status='POSTED' AND i.vat_total > 0 AND COALESCE(TRIM(i.supplier_ref),'') = '' ORDER BY i.date`, P);
  it("supplierRef", noRef.length ? "warn" : "ok", noRef.length ? "فواتير مشتريات بضريبة بلا رقم فاتورة المورد — يصعب إثبات خصم المدخلات" : "كل فواتير المشتريات بضريبة تحمل رقم فاتورة المورد", { count: noRef.length, sample: nums(noRef), to: "/purchases/invoices" });

  const dup = await t.rows(`SELECT MIN(i.number) number, COUNT(*)::int c FROM invoices i WHERE ${DOC} AND i.direction='PURCHASE' AND i.kind='INVOICE' AND i.status='POSTED' AND COALESCE(TRIM(i.supplier_ref),'') <> '' GROUP BY i.partner_id, TRIM(i.supplier_ref) HAVING COUNT(*) > 1`, P);
  it("duplicates", dup.length ? "warn" : "ok", dup.length ? "رقم فاتورة مورد مكرر عند المورد نفسه — قد تكون الضريبة خُصمت مرتين" : "لا فاتورة مورد مسجلة مرتين", { count: dup.length, sample: nums(dup), to: "/purchases/invoices" });

  const noVat = await t.rows(`SELECT i.number FROM invoices i JOIN partners p ON p.id=i.partner_id WHERE ${DOC} AND i.direction='PURCHASE' AND i.status='POSTED' AND i.vat_total > 0 AND COALESCE(TRIM(p.vat_number),'') = '' AND COALESCE(p.country,'${IS_EG ? "EG" : "SA"}') = '${IS_EG ? "EG" : "SA"}' ORDER BY i.date`, P);
  it("supplierVat", noVat.length ? "warn" : "ok", noVat.length ? "ضريبة مدخلات من مورد محلي بلا رقم ضريبي في ملفه" : "كل موردي ضريبة المدخلات لهم رقم ضريبي", { count: noVat.length, sample: nums(noVat), to: "/suppliers" });

  const exp = await t.one(`SELECT COUNT(*)::int c, COALESCE(SUM(e.vat_amount),0) v FROM expenses e LEFT JOIN partners p ON p.id=e.partner_id WHERE e.company_id=$1 AND e.status='POSTED' AND e.date BETWEEN $2 AND $3 AND e.vat_amount > 0 AND COALESCE(TRIM(e.supplier_vat),'') = '' AND COALESCE(TRIM(p.vat_number),'') = ''`, P);
  it("expenseVat", exp.c ? "warn" : "ok", exp.c ? "مصروفات خُصمت ضريبتها بلا رقم ضريبي للمورد" : "كل المصروفات ذات الضريبة تحمل الرقم الضريبي لموردها", { count: exp.c, detail: exp.c ? `ضريبتها ${r2(exp.v)}` : undefined, to: "/expenses" });

  // a standard-rated line whose tax is not the rate times its net: an edited amount or a wrong code
  const odd = await t.rows(`SELECT DISTINCT i.number FROM invoice_lines l JOIN invoices i ON i.id=l.invoice_id WHERE ${DOC} AND i.status='POSTED' AND l.tax_code='S' AND l.net_amount <> 0 AND ABS(l.vat_amount - l.net_amount * l.tax_rate / 100.0) > 0.02 ORDER BY 1`, P);
  it("rate", odd.length ? "warn" : "ok", odd.length ? "بنود بالنسبة الأساسية ضريبتها لا تساوي النسبة × الصافي" : "ضريبة كل بند بالنسبة الأساسية تساوي النسبة × صافيه", { count: odd.length, sample: nums(odd), to: "/sales/invoices" });

  if (IS_EG) {
    const eta = await t.rows(`SELECT i.number FROM invoices i WHERE ${DOC} AND i.direction='SALE' AND i.status='POSTED' AND i.eta_status IN ('PENDING','NOT_CONFIGURED','NEEDS_SIGNATURE','INVALID','REJECTED') ORDER BY i.date`, P);
    it("einvoice", eta.length ? "warn" : "ok", eta.length ? "مستندات مبيعات لم تُقبل بعد في منظومة الفاتورة الإلكترونية" : "كل مستندات المبيعات مقبولة في منظومة الفاتورة الإلكترونية", { count: eta.length, sample: nums(eta), to: "/eta" });
  } else {
    const z = await t.rows(`SELECT i.number FROM invoices i WHERE ${DOC} AND i.direction='SALE' AND i.status='POSTED' AND i.zatca_status IN ('PENDING','FAILED','REJECTED') ORDER BY i.date`, P);
    it("einvoice", z.length ? "warn" : "ok", z.length ? "فواتير مبيعات لم تُرسل أو رُفضت في منصة فاتورة" : "لا فواتير مبيعات معلّقة أو مرفوضة في منصة فاتورة", { count: z.length, sample: nums(z), to: "/zatca" });
  }
  const blocks = items.filter((x) => x.level === "block").length, warns = items.filter((x) => x.level === "warn").length;
  return { from, to, items, blocks, warns, ready: blocks === 0 && warns === 0, net: r.net, outputVat: r.outputVat, inputVat: r.inputVat };
}
