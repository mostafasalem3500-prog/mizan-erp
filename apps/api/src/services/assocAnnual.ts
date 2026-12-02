/**
 * 3.72.0 — the association's annual report: one page for the board, the general assembly and the supervising authority,
 * built from what the books and the association's records already hold for a year — the activities statement and net
 * assets, revenue by source, programs and what each received and spent, beneficiaries served, sponsorships and recurring
 * pledges, in-kind donations, volunteers, governance (meetings, decisions carried out) and grants.
 */
import { Db } from "../db/pool";
import { bad, r2, today } from "../lib/core";
import { charityIndicators } from "./round25";
import { npoStatements } from "./assoc3";

const n = (x: any) => Number(x || 0);
const KIND_AR: Record<string, string> = { BOARD: "مجلس الإدارة", GA: "الجمعية العمومية العادية", EGA: "الجمعية العمومية غير العادية", COMMITTEE: "اللجان" };

export async function annualReport(t: Db, C: string, q: any = {}) {
  const year = Number(q.year) || Number(today().slice(0, 4));
  if (year < 2000 || year > 2100) throw bad("السنة غير صحيحة");
  const from = `${year}-01-01`, end = `${year}-12-31`, to = end > today() ? today() : end;
  if (from > to) throw bad("السنة لم تبدأ بعد");
  const [ind, npo, set] = await Promise.all([
    charityIndicators(t, C, { from, to }),
    npoStatements(t, C, { from, to }),
    t.maybe(`SELECT association_name, license_no, authority FROM charity_settings WHERE company_id=$1`, [C]),
  ]);
  // programs: what each received and spent in the year (vouchers of the association side)
  const programs = await t.rows(`SELECT p.id, p.code, p.name, p.kind, p.restricted, p.target, p.status,
      COALESCE((SELECT SUM(amount) FROM charity_receipts r WHERE r.project_id=p.id AND r.status='POSTED' AND r.date BETWEEN $2 AND $3),0) received,
      COALESCE((SELECT SUM(amount) FROM charity_disbursements d WHERE d.project_id=p.id AND d.status='POSTED' AND d.date BETWEEN $2 AND $3),0) spent,
      (SELECT COUNT(DISTINCT COALESCE(d.partner_id::text, d.beneficiary_id_no, d.beneficiary_name)) FROM charity_disbursements d WHERE d.project_id=p.id AND d.status='POSTED' AND d.capacity='BENEFICIARY' AND d.date BETWEEN $2 AND $3)::int people
    FROM charity_projects p WHERE p.company_id=$1 ORDER BY p.code`, [C, from, to]);
  const progRows = programs.filter((p: any) => n(p.received) || n(p.spent)).map((p: any) => ({ code: p.code, name: p.name, restricted: !!p.restricted, target: n(p.target), received: r2(n(p.received)), spent: r2(n(p.spent)), people: p.people,
    achieved: n(p.target) > 0 ? r2((n(p.received) / n(p.target)) * 100) : null }));
  // beneficiaries: distinct people paid directly or through a disbursement run
  const ben = await t.one(`SELECT COUNT(DISTINCT x)::int people, COALESCE(SUM(a),0) amount FROM (
      SELECT COALESCE(partner_id::text, beneficiary_id_no, beneficiary_name) x, amount a FROM charity_disbursements WHERE company_id=$1 AND status='POSTED' AND capacity='BENEFICIARY' AND date BETWEEN $2 AND $3
      UNION ALL SELECT COALESCE(l->>'partnerId', l->>'idNo', l->>'name') x, (l->>'amount')::numeric a FROM charity_batches b, jsonb_array_elements(b.lines) l
        WHERE b.company_id=$1 AND b.status='POSTED' AND b.date BETWEEN $2 AND $3 AND COALESCE(l->>'capacity','BENEFICIARY')='BENEFICIARY') q`, [C, from, to]);
  const spn = await t.one(`SELECT COUNT(*) FILTER (WHERE kind<>'PLEDGE' AND status='ACTIVE')::int spons, COUNT(*) FILTER (WHERE kind='PLEDGE' AND status='ACTIVE')::int pledges,
      COUNT(DISTINCT beneficiary_id) FILTER (WHERE kind<>'PLEDGE' AND status='ACTIVE')::int sponsored,
      COALESCE((SELECT SUM(r.amount) FROM charity_receipts r JOIN charity_sponsorships s2 ON s2.id=r.sponsorship_id WHERE r.company_id=$1 AND r.status='POSTED' AND s2.kind<>'PLEDGE' AND r.date BETWEEN $2 AND $3),0) spons_in,
      COALESCE((SELECT SUM(r.amount) FROM charity_receipts r JOIN charity_sponsorships s2 ON s2.id=r.sponsorship_id WHERE r.company_id=$1 AND r.status='POSTED' AND s2.kind='PLEDGE' AND r.date BETWEEN $2 AND $3),0) pledges_in
    FROM charity_sponsorships WHERE company_id=$1`, [C, from, to]);
  const ink = await t.one(`SELECT COALESCE(SUM(total) FILTER (WHERE kind='IN'),0) received, COALESCE(SUM(total) FILTER (WHERE kind='OUT'),0) distributed, COUNT(*) FILTER (WHERE kind='OUT')::int outs
    FROM charity_inkind_docs WHERE company_id=$1 AND status='POSTED' AND date BETWEEN $2 AND $3`, [C, from, to]);
  const vol = await t.one(`SELECT COUNT(DISTINCT volunteer_id)::int people, COALESCE(SUM(hours),0) hours FROM charity_volunteer_hours WHERE company_id=$1 AND date BETWEEN $2 AND $3`, [C, from, to]);
  const meetings = await t.rows(`SELECT kind, COUNT(*)::int c, COUNT(*) FILTER (WHERE status='APPROVED')::int approved FROM assoc_meetings WHERE company_id=$1 AND date BETWEEN $2 AND $3 GROUP BY kind`, [C, from, to]);
  const dec = await t.one(`SELECT COUNT(*)::int total, COUNT(*) FILTER (WHERE status='DONE')::int done, COUNT(*) FILTER (WHERE status='OPEN' AND due_date < $3)::int late FROM assoc_decisions WHERE company_id=$1 AND status<>'CANCELLED' AND date BETWEEN $2 AND $3`, [C, from, to]);
  const grants = await t.rows(`SELECT g.number, g.title, g.grantor_name, g.amount,
      COALESCE((SELECT SUM(amount) FROM charity_receipts r WHERE r.grant_id=g.id AND r.status='POSTED' AND r.date BETWEEN $2 AND $3),0) received
    FROM assoc_grants g WHERE g.company_id=$1 AND (g.end_date IS NULL OR g.end_date >= $2) AND (g.start_date IS NULL OR g.start_date <= $3) ORDER BY g.number`, [C, from, to]);
  const ga = meetings.find((m: any) => m.kind === "GA" || m.kind === "EGA");
  const notes: string[] = [];
  if (!ga) notes.push("لم تُعقد جمعية عمومية في السنة — تُعقد مرة على الأقل سنوياً لاعتماد القوائم المالية.");
  if (dec.late) notes.push(`${dec.late} قرار تجاوز موعد تنفيذه ولم يُنفَّذ.`);
  if (npo.ratios.programPct && npo.ratios.programPct < 60) notes.push(`نسبة الإنفاق على البرامج ${npo.ratios.programPct}% — أقل من 60%.`);
  if (npo.warnings?.length) notes.push(...npo.warnings);
  return {
    year, from, to, partial: to < end,
    association: { name: set?.associationName || null, license: set?.licenseNo || null, authority: set?.authority || null },
    totals: ind.totals,
    activities: { columns: npo.columns, opening: npo.opening, closing: npo.closing, position: npo.position, ratios: npo.ratios },
    revenueMix: ind.revenueMix, expenseMix: ind.expenseMix, indicators: ind.indicators, months: ind.months,
    programs: progRows,
    beneficiaries: { people: ben.people, amount: r2(n(ben.amount)) },
    sponsorships: { active: spn.spons, sponsored: spn.sponsored, collected: r2(n(spn.sponsIn)), pledges: spn.pledges, pledgesCollected: r2(n(spn.pledgesIn)) },
    inkind: { received: r2(n(ink.received)), distributed: r2(n(ink.distributed)), distributions: ink.outs },
    volunteers: { people: vol.people, hours: r2(n(vol.hours)) },
    governance: { meetings: meetings.map((m: any) => ({ kind: m.kind, name: KIND_AR[m.kind] || m.kind, count: m.c, approved: m.approved })), decisions: { total: dec.total, done: dec.done, late: dec.late, donePct: dec.total ? r2((dec.done / dec.total) * 100) : null } },
    grants: grants.map((g: any) => ({ number: g.number, title: g.title, grantor: g.grantorName, amount: r2(n(g.amount)), received: r2(n(g.received)) })),
    notes,
  };
}
