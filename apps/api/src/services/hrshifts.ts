/**
 * 3.70.0 — work shifts. An establishment may run a morning and an evening shift, or a shift whose rest day is not Friday.
 * Each shift has its start, its hours, its grace minutes, its overtime threshold and its rest days; an employee on a shift
 * is measured by it in attendance. Employees with no shift follow the establishment's working hours, as before.
 */
import { Db } from "../db/pool";
import { bad, conflict, num } from "../lib/core";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HM = /^([01]?\d|2[0-3]):([0-5]\d)$/;
const COLORS = ["#2563eb", "#7c3aed", "#0891b2", "#16a34a", "#d97706", "#dc2626", "#db2777", "#475569"];

export async function listShifts(t: Db, C: string) {
  const rot = await t.rows(`SELECT id, code, name, shift_rotation FROM employees WHERE company_id=$1 AND is_active AND shift_rotation IS NOT NULL ORDER BY code`, [C]);
  const rows = await t.rows(`SELECT s.*, (SELECT COUNT(*) FROM employees e WHERE e.shift_id=s.id AND e.shift_rotation IS NULL AND e.is_active)::int employees FROM hr_shifts s WHERE s.company_id=$1 ORDER BY s.work_start, s.name`, [C]);
  const none = await t.one(`SELECT COUNT(*)::int c FROM employees WHERE company_id=$1 AND is_active AND shift_id IS NULL`, [C]);
  return { rows: rows.map((r: any) => ({ id: r.id, name: r.name, workStart: r.workStart, workHours: Number(r.workHours), workEnd: endOf(r.workStart, Number(r.workHours)), graceMinutes: r.graceMinutes, otThreshold: Number(r.otThreshold), weekend: (r.weekend || []).map(Number), color: r.color, isActive: r.isActive, employees: r.employees, isDemo: r.isDemo })), withoutShift: none.c,
    rotations: rot.map((e: any) => ({ employeeId: e.id, code: e.code, name: e.name, weeks: Number(e.shiftRotation.weeks) || 1, from: e.shiftRotation.from,
      shifts: (e.shiftRotation.shifts || []).map((id: string) => rows.find((r: any) => r.id === id)?.name).filter(Boolean) })) };
}
const endOf = (start: string, hours: number) => { const [h, m] = start.split(":").map(Number); const t = (h * 60 + m + Math.round(hours * 60)) % 1440; return `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`; };

export async function saveShift(t: Db, C: string, b: any, id?: string) {
  const name = String(b.name || "").trim().slice(0, 60); if (!name) throw bad("اكتب اسم الوردية");
  if (!HM.test(String(b.workStart || ""))) throw bad("بداية الوردية بصيغة HH:MM");
  const hours = num(b.workHours); if (!(hours > 0 && hours <= 16)) throw bad("ساعات الوردية بين 1 و16");
  const weekend = [...new Set((Array.isArray(b.weekend) ? b.weekend : []).map(Number).filter((d: number) => Number.isInteger(d) && d >= 0 && d <= 6))] as number[];
  if (weekend.length > 3) throw bad("حتى ثلاثة أيام راحة في الأسبوع");
  const v: any = { name, workStart: String(b.workStart).padStart(5, "0"), workHours: hours, graceMinutes: Math.max(0, Math.min(120, Math.round(num(b.graceMinutes ?? 10)))), otThreshold: Math.max(0, Math.min(8, num(b.otThreshold ?? 0.5))),
    weekend: `{${weekend.join(",")}}`, isActive: b.isActive === undefined ? true : !!b.isActive };
  const dup = await t.maybe(`SELECT id FROM hr_shifts WHERE company_id=$1 AND lower(name)=lower($2) AND id <> $3`, [C, name, id && UUID.test(id) ? id : "00000000-0000-0000-0000-000000000000"]);
  if (dup) throw conflict(`يوجد وردية باسم «${name}»`);
  if (id) { await t.one(`SELECT id FROM hr_shifts WHERE id=$1 AND company_id=$2`, [id, C], "الوردية غير موجودة"); return t.update("hr_shifts", { id, companyId: C }, { ...v, color: b.color || undefined }); }
  const k = await t.one(`SELECT COUNT(*)::int c FROM hr_shifts WHERE company_id=$1`, [C]);
  if (k.c >= 30) throw bad("حتى 30 وردية");
  return t.insert("hr_shifts", { companyId: C, ...v, color: /^#[0-9a-f]{6}$/i.test(b.color || "") ? b.color : COLORS[k.c % COLORS.length], isDemo: !!b.isDemo });
}
export async function deleteShift(t: Db, C: string, id: string) {
  await t.one(`SELECT id FROM hr_shifts WHERE id=$1 AND company_id=$2`, [id, C], "الوردية غير موجودة");
  const used = await t.one(`SELECT COUNT(*)::int c FROM employees WHERE shift_id=$1 OR (shift_rotation->'shifts') ? $1::text`, [id]);
  if (used.c) throw conflict(`على الوردية ${used.c} موظف (ثابتة أو بالتناوب) — انقلهم إلى وردية أخرى أو اتركهم بلا وردية أولاً`);
  await t.exec(`DELETE FROM hr_shifts WHERE id=$1`, [id]);
}
/** Puts employees on a shift (or takes them off any shift). */
export async function assignShift(t: Db, C: string, shiftId: string | null, employeeIds: any) {
  const ids = (Array.isArray(employeeIds) ? employeeIds : []).filter((x: any) => UUID.test(String(x)));
  if (!ids.length) throw bad("اختر الموظفين");
  if (shiftId) await t.one(`SELECT id FROM hr_shifts WHERE id=$1 AND company_id=$2`, [shiftId, C], "الوردية غير موجودة");
  // a fixed shift replaces a rotation
  return { updated: await t.exec(`UPDATE employees SET shift_id=$3, shift_rotation=NULL WHERE company_id=$1 AND id = ANY($2)`, [C, ids, shiftId]) };
}
/**
 * 3.71.0 — a rotation: the employees move to the next shift of the list every n weeks, counted from a start date
 * (morning this week, evening the next…). Attendance measures each day by the shift in force that day.
 */
export async function setRotation(t: Db, C: string, b: any) {
  const ids = (Array.isArray(b.employeeIds) ? b.employeeIds : []).filter((x: any) => UUID.test(String(x)));
  if (!ids.length) throw bad("اختر الموظفين");
  const shifts = (Array.isArray(b.shifts) ? b.shifts : []).filter((x: any) => UUID.test(String(x)));
  if (shifts.length < 2) throw bad("التناوب بين ورديتين على الأقل");
  if (shifts.length > 6) throw bad("حتى ست ورديات في التناوب");
  if (new Set(shifts).size !== shifts.length) throw bad("الوردية مكررة في التناوب");
  const found = await t.one(`SELECT COUNT(*)::int c FROM hr_shifts WHERE company_id=$1 AND id = ANY($2)`, [C, shifts]);
  if (found.c !== shifts.length) throw bad("وردية غير موجودة");
  const weeks = Math.round(num(b.weeks) || 1); if (weeks < 1 || weeks > 8) throw bad("التبديل كل 1 إلى 8 أسابيع");
  const from = String(b.from || ""); if (!/^\d{4}-\d{2}-\d{2}$/.test(from)) throw bad("اختر تاريخ بداية التناوب");
  const rot = { shifts, weeks, from };
  return { updated: await t.exec(`UPDATE employees SET shift_rotation=$3::jsonb, shift_id=$4 WHERE company_id=$1 AND id = ANY($2)`, [C, ids, JSON.stringify(rot), shifts[0]]) };
}
