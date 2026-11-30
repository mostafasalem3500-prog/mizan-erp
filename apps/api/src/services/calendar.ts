/**
 * 3.66.0 — the business calendar: everything in the program that has a date ahead of it, on one month.
 * Tasks and activities, customers' invoices falling due, suppliers' invoices to pay, cheques, recurring documents,
 * employees' documents and leaves and contracts, the establishment's documents that expire, subscription renewals,
 * rental deliveries and returns, manufacturing orders and projects. Each kind is shown only to who may open its screen.
 */
import { Db } from "../db/pool";
import { isDate, today, addDays, r2 } from "../lib/core";

export const EVENT_TYPES: Record<string, { ar: string; perm: string; tone: string; icon: string }> = {
  task: { ar: "مهام وأنشطة", perm: "dashboard.read", tone: "teal", icon: "☑" },
  receivable: { ar: "استحقاق على عميل", perm: "sales.read", tone: "green", icon: "⬇" },
  payable: { ar: "استحقاق لمورد", perm: "purchases.read", tone: "red", icon: "⬆" },
  cheque: { ar: "شيكات", perm: "payments.read", tone: "amber", icon: "🏦" },
  recurring: { ar: "مستندات دورية", perm: "accounting.read", tone: "blue", icon: "🔁" },
  hr: { ar: "الموارد البشرية", perm: "hr.read", tone: "purple", icon: "👥" },
  document: { ar: "مستندات تنتهي", perm: "reports.read", tone: "amber", icon: "🗄" },
  subscription: { ar: "اشتراكات", perm: "sales.read", tone: "blue", icon: "🔄" },
  rental: { ar: "تأجير", perm: "sales.read", tone: "teal", icon: "🚚" },
  mfg: { ar: "تصنيع", perm: "mfg.read", tone: "gray", icon: "🏭" },
  project: { ar: "مشاريع", perm: "accounting.read", tone: "gray", icon: "📁" },
};
type Ev = { date: string; type: string; title: string; sub?: string | null; amount?: number | null; to: string | null; done?: boolean; late?: boolean; id?: string };
const D = (c: string) => `to_char(${c},'YYYY-MM-DD')`;
const DOC_AR: Record<string, string> = { NATIONAL_ID: "الهوية", IQAMA: "الإقامة", PASSPORT: "جواز السفر", WORK_PERMIT: "رخصة العمل", HEALTH_INSURANCE: "التأمين الطبي", CONTRACT: "عقد العمل", DRIVING_LICENSE: "رخصة القيادة" };

export async function calendarEvents(t: Db, C: string, q: any, may: (perm: string) => boolean, lockedBranchId: string | null) {
  const td = today();
  let from = isDate(q?.from) ? String(q.from) : td.slice(0, 8) + "01";
  let to = isDate(q?.to) ? String(q.to) : addDays(from, 41);
  if (to < from) [from, to] = [to, from];
  if (addDays(from, 100) < to) to = addDays(from, 100); // three months at most in one read
  const P = [C, from, to];
  const types = Object.keys(EVENT_TYPES).filter((k) => may(EVENT_TYPES[k].perm) && (!lockedBranchId || ["task", "receivable", "payable"].includes(k)));
  const on = (k: string) => types.includes(k);
  const br = lockedBranchId ? ` AND i.branch_id='${lockedBranchId.replace(/[^0-9a-f-]/gi, "")}'` : "";
  const inv = (dir: string) => t.rows(`SELECT i.id, i.number, i.partner_name, ${D("i.due_date")} d, (i.total - i.amount_paid) * COALESCE(i.exchange_rate,1) due FROM invoices i
      WHERE i.company_id=$1 AND i.direction='${dir}' AND i.kind='INVOICE' AND i.status='POSTED' AND i.total - i.amount_paid > 0.005 AND i.due_date BETWEEN $2 AND $3${br} ORDER BY i.due_date, i.number LIMIT 400`, P);
  const none = Promise.resolve([] as any[]);
  const [tasks, ar, ap, chq, rec, docs, leaves, emps, files, subs, rent, mfg, proj] = await Promise.all([
    on("task") ? t.rows(`SELECT id, title, kind, status, ${D("due_date")} d, assigned_name, link, record_label FROM tasks WHERE company_id=$1 AND due_date BETWEEN $2 AND $3 ORDER BY due_date, created_at LIMIT 500`, P) : none,
    on("receivable") ? inv("SALE") : none, on("payable") ? inv("PURCHASE") : none,
    on("cheque") ? t.rows(`SELECT c.id, c.cheque_no, c.direction, c.amount, c.status, ${D("c.due_date")} d, p.name partner FROM cheques c LEFT JOIN partners p ON p.id=c.partner_id WHERE c.company_id=$1 AND c.status IN ('PENDING','DEPOSITED') AND c.due_date BETWEEN $2 AND $3 ORDER BY c.due_date LIMIT 300`, P) : none,
    on("recurring") ? t.rows(`SELECT id, name, kind, ${D("next_date")} d FROM recurring_templates WHERE company_id=$1 AND is_active AND next_date BETWEEN $2 AND $3 ORDER BY next_date LIMIT 200`, P) : none,
    on("hr") ? t.rows(`SELECT h.id, h.kind, h.employee_id, e.name, ${D("h.expiry_date")} d FROM hr_documents h JOIN employees e ON e.id=h.employee_id WHERE h.company_id=$1 AND e.is_active AND h.expiry_date BETWEEN $2 AND $3 ORDER BY h.expiry_date LIMIT 300`, P) : none,
    on("hr") ? t.rows(`SELECT l.id, l.status, l.days, e.name, ${D("l.from_date")} d, ${D("l.to_date")} d2 FROM employee_leaves l JOIN employees e ON e.id=l.employee_id WHERE l.company_id=$1 AND l.status IN ('APPROVED','PENDING') AND l.from_date BETWEEN $2 AND $3 ORDER BY l.from_date LIMIT 300`, P) : none,
    on("hr") ? t.rows(`SELECT id, name, ${D("contract_end")} ce, ${D("probation_end")} pe FROM employees WHERE company_id=$1 AND is_active AND (contract_end BETWEEN $2 AND $3 OR probation_end BETWEEN $2 AND $3) LIMIT 300`, P) : none,
    on("document") ? t.rows(`SELECT id, COALESCE(title, name) name, category, ${D("expires_at")} d FROM attachments WHERE company_id=$1 AND entity<>'ai' AND expires_at BETWEEN $2 AND $3 ORDER BY expires_at LIMIT 200`, P) : none,
    on("subscription") ? t.rows(`SELECT s.id, s.number, s.status, p.name partner, ${D("s.next_bill_date")} d FROM subscriptions s LEFT JOIN partners p ON p.id=s.partner_id WHERE s.company_id=$1 AND s.status IN ('TRIAL','ACTIVE') AND s.next_bill_date BETWEEN $2 AND $3 ORDER BY s.next_bill_date LIMIT 300`, P) : none,
    on("rental") ? t.rows(`SELECT r.id, r.number, r.status, p.name partner, ${D("r.start_date")} sd, ${D("r.end_date")} ed FROM rental_contracts r LEFT JOIN partners p ON p.id=r.partner_id WHERE r.company_id=$1 AND ((r.status='RESERVED' AND r.start_date BETWEEN $2 AND $3) OR (r.status='ACTIVE' AND r.end_date BETWEEN $2 AND $3)) LIMIT 300`, P) : none,
    on("mfg") ? t.rows(`SELECT o.id, o.number, o.qty, pr.name product, ${D("o.due_date")} d FROM mfg_orders o LEFT JOIN products pr ON pr.id=o.product_id WHERE o.company_id=$1 AND o.status IN ('DRAFT','CONFIRMED','IN_PROGRESS') AND o.due_date BETWEEN $2 AND $3 ORDER BY o.due_date LIMIT 200`, P) : none,
    on("project") ? t.rows(`SELECT id, name, ${D("end_date")} d FROM cost_centers WHERE company_id=$1 AND kind='PROJECT' AND is_active AND COALESCE(status,'') NOT IN ('DONE','CLOSED','CANCELLED') AND end_date BETWEEN $2 AND $3 LIMIT 200`, P) : none,
  ]);
  const ev: Ev[] = [];
  for (const x of tasks) ev.push({ id: x.id, date: x.d, type: "task", title: x.title, sub: [x.assignedName, x.recordLabel].filter(Boolean).join(" · ") || null, to: x.link || "/tasks", done: x.status === "DONE", late: x.status === "OPEN" && x.d < td });
  for (const x of ar) ev.push({ date: x.d, type: "receivable", title: x.partnerName || x.number, sub: x.number, amount: r2(Number(x.due)), to: `/doc/${x.id}`, late: x.d < td });
  for (const x of ap) ev.push({ date: x.d, type: "payable", title: x.partnerName || x.number, sub: x.number, amount: r2(Number(x.due)), to: `/doc/${x.id}`, late: x.d < td });
  for (const x of chq) ev.push({ date: x.d, type: "cheque", title: `${x.direction === "IN" ? "شيك مستلم" : "شيك صادر"} ${x.chequeNo || ""}`, sub: x.partner || null, amount: r2(Number(x.amount)), to: "/cheques", late: x.d < td });
  for (const x of rec) ev.push({ date: x.d, type: "recurring", title: x.name, sub: x.kind === "EXPENSE" ? "مصروف دوري" : x.kind === "JOURNAL" ? "قيد دوري" : "فاتورة دورية", to: "/recurring" });
  for (const x of docs) ev.push({ date: x.d, type: "hr", title: `انتهاء ${DOC_AR[x.kind] || "وثيقة"} — ${x.name}`, to: `/hr/employees/${x.employeeId}`, late: x.d < td });
  for (const x of leaves) ev.push({ date: x.d, type: "hr", title: `إجازة ${x.name}`, sub: `${Number(x.days)} يوم حتى ${x.d2}${x.status === "PENDING" ? " · بانتظار القرار" : ""}`, to: "/hr/leaves" });
  for (const x of emps) { if (x.ce && x.ce >= from && x.ce <= to) ev.push({ date: x.ce, type: "hr", title: `نهاية عقد ${x.name}`, to: `/hr/employees/${x.id}` }); if (x.pe && x.pe >= from && x.pe <= to) ev.push({ date: x.pe, type: "hr", title: `نهاية تجربة ${x.name}`, to: `/hr/employees/${x.id}` }); }
  for (const x of files) ev.push({ date: x.d, type: "document", title: `ينتهي: ${x.name}`, sub: x.category || null, to: "/archive?tab=expiring", late: x.d < td });
  for (const x of subs) ev.push({ date: x.d, type: "subscription", title: `${x.status === "TRIAL" ? "نهاية تجربة" : "تجديد"} ${x.number}`, sub: x.partner || null, to: `/subs/${x.id}` });
  for (const x of rent) ev.push(x.status === "RESERVED" ? { date: x.sd, type: "rental", title: `تسليم ${x.number}`, sub: x.partner || null, to: `/rentals/contracts/${x.id}` } : { date: x.ed, type: "rental", title: `إرجاع ${x.number}`, sub: x.partner || null, to: `/rentals/contracts/${x.id}`, late: x.ed < td });
  for (const x of mfg) ev.push({ date: x.d, type: "mfg", title: `أمر تصنيع ${x.number}`, sub: x.product ? `${Number(x.qty)} × ${x.product}` : null, to: `/mfg/orders/${x.id}`, late: x.d < td });
  for (const x of proj) ev.push({ date: x.d, type: "project", title: `نهاية مشروع ${x.name}`, to: `/projects/${x.id}` });
  ev.sort((a, b) => a.date.localeCompare(b.date) || a.type.localeCompare(b.type));
  const totals: Record<string, { n: number; amount: number }> = {};
  for (const e of ev) { const s = (totals[e.type] ||= { n: 0, amount: 0 }); s.n++; s.amount = r2(s.amount + (e.amount || 0)); }
  return { from, to, today: td, types: types.map((k) => ({ key: k, name: EVENT_TYPES[k].ar, tone: EVENT_TYPES[k].tone, icon: EVENT_TYPES[k].icon, n: totals[k]?.n || 0, amount: totals[k]?.amount || 0 })), events: ev };
}
