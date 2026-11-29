/**
 * 3.65.0 — letters the HR office gives an employee: a salary certificate, an employment letter and an experience
 * certificate. Each is numbered, keeps what it said on the day it was issued, and is printed on the company's head.
 */
import { Db } from "../db/pool";
import { bad, isDate, today, r2 } from "../lib/core";
import { BASE_CURRENCY } from "../lib/country";
import { nextNumber } from "../accounting/engine";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const LETTER_KINDS: Record<string, string> = { SALARY: "تعريف بالراتب", EMPLOYMENT: "خطاب تعريف بالعمل", EXPERIENCE: "شهادة خبرة" };
const CUR_AR = BASE_CURRENCY === "EGP" ? "جنيهاً مصرياً" : "ريالاً سعودياً";
const ID_AR: Record<string, string> = { NATIONAL_ID: "الهوية الوطنية", IQAMA: "الإقامة", PASSPORT: "جواز السفر", BORDER: "رقم الحدود" };
const d10 = (v: any) => (v ? (v instanceof Date ? new Date(v.getTime() + 3 * 3600e3).toISOString().slice(0, 10) : String(v).slice(0, 10)) : null);
/** A date inside Arabic prose keeps its own order (year-month-day) instead of being reordered by the surrounding text. */
const ltr = (v: string) => `\u2066${v}\u2069`;
const fmt = (v: number) => v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** What the letter says — built from the employee's file on the day of issue. */
function compose(kind: string, e: any, company: any, o: { addressedTo: string; date: string; endDate: string | null; showSalary: boolean }) {
  const who = `${e.gender === "F" ? "السيدة" : "السيد"} / ${e.name}`;
  const nat = e.country || (e.nationality === "SAUDI" ? "سعودي الجنسية" : null);
  const idLine = e.idNumber ? `، ويحمل ${ID_AR[e.idType] || "هوية"} رقم (${e.idNumber})` : "";
  const hire = d10(e.hireDate);
  const job = e.jobTitle ? `بوظيفة (${e.jobTitle})` : "";
  const dept = e.department ? ` في قسم ${e.department}` : "";
  const basic = Number(e.basic), housing = Number(e.housing), transport = Number(e.transport), other = Number(e.otherAllow);
  const total = r2(basic + housing + transport + other);
  const paras: string[] = [];
  const salary = [{ label: "الراتب الأساسي", amount: basic }, { label: "بدل السكن", amount: housing }, { label: "بدل النقل", amount: transport }, { label: "بدلات أخرى", amount: other }].filter((x) => x.amount > 0);
  if (kind === "EXPERIENCE") {
    paras.push(`تشهد ${company.nameAr} بأن ${who}${nat ? ` (${nat})` : ""}${idLine}، قد عمل لديها ${job}${dept} خلال الفترة من ${hire ? ltr(hire) : "—"} ${o.endDate ? `إلى ${ltr(o.endDate)}` : "وحتى تاريخه وما زال على رأس العمل"}.`);
    paras.push("وقد كان خلال فترة عمله مثالاً في أداء ما أُسند إليه من مهام، حسن السيرة والسلوك.");
    paras.push("وقد أُعطيت له هذه الشهادة بناءً على طلبه، دون أدنى مسؤولية على المنشأة تجاه الغير، متمنين له التوفيق.");
  } else {
    paras.push(`تشهد ${company.nameAr} بأن ${who}${nat ? ` (${nat})` : ""}${idLine}، يعمل لديها ${job}${dept}${hire ? ` منذ تاريخ ${ltr(hire)}` : ""} وما زال على رأس العمل حتى تاريخه.`);
    if (kind === "SALARY" || o.showSalary) paras.push(`ويتقاضى راتباً شهرياً إجمالياً قدره (${fmt(total)}) ${CUR_AR}، تفصيله في الجدول أدناه.`);
    paras.push(`وقد أُعطي هذا الخطاب بناءً على طلبه لتقديمه إلى ${o.addressedTo || "من يهمه الأمر"}، دون أدنى مسؤولية على المنشأة تجاه الغير.`);
  }
  return { title: LETTER_KINDS[kind], to: o.addressedTo || "من يهمه الأمر", paragraphs: paras, salary: kind === "SALARY" || (kind === "EMPLOYMENT" && o.showSalary) ? { lines: salary, total, currency: BASE_CURRENCY } : null,
    employee: { name: e.name, code: e.code, jobTitle: e.jobTitle, department: e.department, hireDate: hire, idNumber: e.idNumber || null },
    company: { nameAr: company.nameAr, nameEn: company.nameEn, crNumber: company.crNumber, vatNumber: company.vatNumber, phone: company.phone, city: company.city, logo: company.logo || null } };
}
const shape = (r: any) => ({ id: r.id, number: r.number, kind: r.kind, kindName: LETTER_KINDS[r.kind] || r.kind, date: d10(r.date), addressedTo: r.addressedTo, employeeId: r.employeeId, employeeName: r.employeeName, employeeCode: r.employeeCode, createdBy: r.createdBy, data: r.data });

export async function issueLetter(t: Db, C: string, user: string, employeeId: string, b: any) {
  const kind = String(b?.kind || "");
  if (!LETTER_KINDS[kind]) throw bad("اختر نوع الخطاب");
  const e = await t.one(`SELECT * FROM employees WHERE id=$1 AND company_id=$2`, [UUID.test(employeeId) ? employeeId : null, C], "الموظف غير موجود");
  const date = b?.date && isDate(b.date) ? String(b.date) : today();
  if (date > today()) throw bad("تاريخ الخطاب لا يكون في المستقبل");
  let endDate: string | null = null;
  if (kind === "EXPERIENCE" && !e.isActive) {
    const last = await t.maybe(`SELECT date FROM employee_settlements WHERE company_id=$1 AND employee_id=$2 ORDER BY date DESC LIMIT 1`, [C, e.id]);
    endDate = b?.endDate && isDate(b.endDate) ? String(b.endDate) : d10(last?.date);
    if (!endDate) throw bad("اكتب تاريخ نهاية خدمة الموظف");
    if (e.hireDate && endDate < d10(e.hireDate)!) throw bad("نهاية الخدمة قبل تاريخ التعيين");
  }
  if (kind !== "EXPERIENCE" && !e.isActive) throw bad("الموظف ليس على رأس العمل — يصدر له شهادة خبرة");
  const company = await t.one(`SELECT name_ar, name_en, cr_number, vat_number, phone, city, logo FROM companies WHERE id=$1`, [C]);
  const addressedTo = String(b?.addressedTo || "").trim().slice(0, 120);
  const data = compose(kind, e, company, { addressedTo, date, endDate, showSalary: !!b?.showSalary });
  const number = await nextNumber(t, C, "LTR", date);
  const row = await t.insert("hr_letters", { companyId: C, employeeId: e.id, number, kind, date, addressedTo: addressedTo || null, data: JSON.stringify(data), createdBy: user, isDemo: !!e.isDemo });
  return shape({ ...row, employeeName: e.name, employeeCode: e.code, data });
}
export async function listLetters(t: Db, C: string, q: any) {
  const p: any[] = [C]; let w = "";
  if (q?.employeeId && UUID.test(String(q.employeeId))) { p.push(q.employeeId); w = ` AND l.employee_id=$${p.length}`; }
  return (await t.rows(`SELECT l.*, e.name employee_name, e.code employee_code FROM hr_letters l JOIN employees e ON e.id=l.employee_id WHERE l.company_id=$1${w} ORDER BY l.date DESC, l.number DESC LIMIT 500`, p)).map(shape);
}
export async function getLetter(t: Db, C: string, id: string) {
  return shape(await t.one(`SELECT l.*, e.name employee_name, e.code employee_code FROM hr_letters l JOIN employees e ON e.id=l.employee_id WHERE l.id=$1 AND l.company_id=$2`, [UUID.test(id) ? id : null, C], "الخطاب غير موجود"));
}
export async function deleteLetter(t: Db, C: string, id: string) {
  await t.one(`SELECT id FROM hr_letters WHERE id=$1 AND company_id=$2`, [UUID.test(id) ? id : null, C], "الخطاب غير موجود");
  await t.exec(`DELETE FROM hr_letters WHERE id=$1 AND company_id=$2`, [id, C]);
  return { ok: true };
}
