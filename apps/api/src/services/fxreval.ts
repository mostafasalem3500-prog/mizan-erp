/**
 * 3.70.0 — revaluing what customers and suppliers owe in foreign currency at a period end (IAS 21 / EAS 13).
 *
 * An open invoice in dollars is in the books at the rate of its date. At a month end it is restated at that day's rate:
 * the difference is an unrealised exchange gain or loss. The entry does not touch the customers' or suppliers' accounts
 * themselves — their sub-ledgers keep matching the open documents — but two valuation accounts beside them
 * («فروق تقييم أرصدة العملاء/الموردين بالعملات»), which sit with the receivables and payables in the balance sheet.
 * It is reversed the next day, so the gain or loss realised when the invoice is paid (already recorded by the receipt or
 * payment at the rate of the invoice) is not counted twice.
 */
import { Db } from "../db/pool";
import { bad, conflict, r2, isDate, today, addDays } from "../lib/core";
import { post, reverse } from "../accounting/engine";
import { rateFor, BASE } from "./currency";
import { ensureNear } from "./manufacturing";

const n = (x: any) => Number(x || 0);
const iso = (d: any) => (d ? (d instanceof Date ? new Date(d.getTime() + 3 * 3600e3).toISOString() : String(d)).slice(0, 10) : null);

async function accounts(t: Db, C: string) {
  return {
    ar: await ensureNear(t, C, "FX_REVAL_AR", "AR", "فروق تقييم أرصدة العملاء بالعملات الأجنبية", "FX Revaluation — Receivables", 40),
    ap: await ensureNear(t, C, "FX_REVAL_AP", "AP", "فروق تقييم أرصدة الموردين بالعملات الأجنبية", "FX Revaluation — Payables", 40),
    gain: await ensureNear(t, C, "FX_UNREAL_GAIN", "FX_GAIN", "أرباح فروق عملة غير محققة", "Unrealised FX Gains", 30),
    loss: await ensureNear(t, C, "FX_UNREAL_LOSS", "FX_LOSS", "خسائر فروق عملة غير محققة", "Unrealised FX Losses", 30),
  };
}

/** What every open foreign-currency document is worth at the rate of `date`, against what it is booked at. */
export async function preview(t: Db, C: string, date: string) {
  if (!isDate(date)) throw bad("التاريخ غير صحيح");
  const docs = await t.rows(`SELECT i.id, i.number, i.direction, i.kind, i.date, i.partner_id, i.partner_name, i.currency, i.exchange_rate, i.total, i.amount_paid, i.fc_total, i.fc_paid
    FROM invoices i WHERE i.company_id=$1 AND i.status='POSTED' AND i.kind IN ('INVOICE','DEBIT_NOTE','CREDIT_NOTE') AND i.currency IS NOT NULL AND i.currency <> $2 AND i.date <= $3
      AND i.total - i.amount_paid > 0.004 ORDER BY i.currency, i.partner_name, i.date`, [C, BASE, date]);
  const rates = new Map<string, number>();
  for (const cur of [...new Set(docs.map((d) => d.currency))]) rates.set(cur, await rateFor(t, C, cur, date));
  const lines = docs.map((d) => {
    const sign = d.kind === "CREDIT_NOTE" ? -1 : 1;
    const fcOpen = r2(n(d.fcTotal) - n(d.fcPaid)), book = r2(n(d.total) - n(d.amountPaid)), rate = rates.get(d.currency)!;
    const now = r2(fcOpen * rate);
    const diff = r2((now - book) * sign); // what the balance moves by, in the customer's or supplier's favour of the books
    // a receivable worth more is a gain; a payable worth more is a loss
    const effect = d.direction === "SALE" ? diff : -diff;
    return { id: d.id, number: d.number, direction: d.direction, kind: d.kind, date: iso(d.date), partnerId: d.partnerId, partnerName: d.partnerName, currency: d.currency, docRate: n(d.exchangeRate), rate, fcOpen: r2(fcOpen * sign), book: r2(book * sign), revalued: r2(now * sign), diff, effect };
  }).filter((l) => Math.abs(l.diff) >= 0.01);
  const gain = r2(lines.filter((l) => l.effect > 0).reduce((a, l) => a + l.effect, 0)), loss = r2(-lines.filter((l) => l.effect < 0).reduce((a, l) => a + l.effect, 0));
  const pending = await t.maybe(`SELECT id, date FROM fx_revaluations WHERE company_id=$1 AND status='POSTED'`, [C]);
  return { date, rates: [...rates.entries()].map(([code, rate]) => ({ code, rate })), lines, gain, loss, net: r2(gain - loss), documents: docs.length, pending: pending ? { id: pending.id, date: iso(pending.date) } : null };
}

export async function postRevaluation(t: Db, C: string, user: string, b: any) {
  const date = isDate(b.date) ? String(b.date) : today();
  if (date > today()) throw bad("لا تقييم بتاريخ لم يأتِ");
  await reverseDue(t, C, user);
  const open = await t.maybe(`SELECT date FROM fx_revaluations WHERE company_id=$1 AND status='POSTED'`, [C]);
  if (open) throw conflict(`تقييم ${iso(open.date)} لم يُعكس بعد — يُعكس تلقائياً في اليوم التالي له`);
  const pv = await preview(t, C, date);
  if (!pv.lines.length) throw bad("لا فروق: لا مستندات مفتوحة بعملة أجنبية أو أسعارها لم تتغير");
  const A = await accounts(t, C);
  const jl: any[] = [];
  const byPartner = new Map<string, { dir: string; partnerId: string; name: string; diff: number }>();
  for (const l of pv.lines) { const k = `${l.direction}|${l.partnerId}`; const g = byPartner.get(k) || { dir: l.direction, partnerId: l.partnerId, name: l.partnerName, diff: 0 }; g.diff = r2(g.diff + l.diff); byPartner.set(k, g); }
  for (const g of byPartner.values()) {
    if (Math.abs(g.diff) < 0.01) continue;
    const memo = `إعادة تقييم رصيد ${g.name} بالعملة الأجنبية في ${date}`;
    if (g.dir === "SALE") {
      // the receivable rises (gain) or falls (loss)
      if (g.diff > 0) jl.push({ account: A.ar, debit: g.diff, partnerId: g.partnerId, description: memo }, { account: A.gain, credit: g.diff, description: memo });
      else jl.push({ account: A.loss, debit: -g.diff, description: memo }, { account: A.ar, credit: -g.diff, partnerId: g.partnerId, description: memo });
    } else {
      // the payable rises (loss) or falls (gain)
      if (g.diff > 0) jl.push({ account: A.loss, debit: g.diff, description: memo }, { account: A.ap, credit: g.diff, partnerId: g.partnerId, description: memo });
      else jl.push({ account: A.ap, debit: -g.diff, partnerId: g.partnerId, description: memo }, { account: A.gain, credit: -g.diff, description: memo });
    }
  }
  if (!jl.length) throw bad("لا فروق بعد التجميع");
  const e = await post(t, C, { date, type: "MANUAL", sourceType: "FX_REVAL", reference: `FXR-${date}`, memo: `إعادة تقييم الأرصدة بالعملات الأجنبية في ${date} (تُعكس في اليوم التالي)`, isDemo: !!b.isDemo, createdBy: user, lines: jl });
  const row = await t.insert("fx_revaluations", { companyId: C, date, reverseOn: addDays(date, 1), lines: JSON.stringify(pv.lines), gain: pv.gain, loss: pv.loss, entryId: e!.id, isDemo: !!b.isDemo, createdBy: user });
  await t.exec(`UPDATE journal_entries SET source_id=$2 WHERE id=$1`, [e!.id, row.id]);
  await reverseDue(t, C, user);
  return getRun(t, C, row.id);
}

/** Reverses every revaluation whose next day has come. A day in a year not opened yet waits for it. */
export async function reverseDue(t: Db, C: string, user = "النظام") {
  const due = await t.rows(`SELECT * FROM fx_revaluations WHERE company_id=$1 AND status='POSTED' AND reverse_on <= $2`, [C, today()]);
  let done = 0;
  for (const r of due) {
    try {
      const rev = await t.savepoint(() => reverse(t, C, r.entryId, iso(r.reverseOn)!, `عكس إعادة تقييم العملات ${iso(r.date)}`, user));
      await t.exec(`UPDATE fx_revaluations SET status='REVERSED', reverse_entry_id=$2 WHERE id=$1`, [r.id, rev!.id]);
      done++;
    } catch { /* the period is closed or the year is not there yet: try again later */ }
  }
  return done;
}
export async function companiesWithDueFxReversals(db: Db) {
  return (await db.rows(`SELECT DISTINCT company_id FROM fx_revaluations WHERE status='POSTED' AND reverse_on <= $1`, [today()])).map((r: any) => r.companyId as string);
}
export async function cancelRun(t: Db, C: string, user: string, id: string) {
  const r = await t.one(`SELECT * FROM fx_revaluations WHERE id=$1 AND company_id=$2 FOR UPDATE`, [id, C], "التقييم غير موجود");
  if (r.status !== "POSTED") throw conflict("التقييم معكوس مسبقاً");
  const rev = await reverse(t, C, r.entryId, iso(r.date)!, `إلغاء إعادة تقييم العملات ${iso(r.date)}`, user);
  await t.exec(`UPDATE fx_revaluations SET status='CANCELLED', reverse_entry_id=$2 WHERE id=$1`, [r.id, rev!.id]);
  return getRun(t, C, r.id);
}
export async function getRun(t: Db, C: string, id: string) {
  const r = await t.one(`SELECT f.*, e.number entry_number, re.number reverse_number, re.date reverse_date FROM fx_revaluations f LEFT JOIN journal_entries e ON e.id=f.entry_id LEFT JOIN journal_entries re ON re.id=f.reverse_entry_id WHERE f.id=$1 AND f.company_id=$2`, [id, C], "التقييم غير موجود");
  return { id: r.id, date: iso(r.date), reverseOn: iso(r.reverseOn), status: r.status, gain: n(r.gain), loss: n(r.loss), net: r2(n(r.gain) - n(r.loss)), lines: r.lines || [], entryId: r.entryId, entryNumber: r.entryNumber, reverseEntryId: r.reverseEntryId, reverseNumber: r.reverseNumber, reverseDate: iso(r.reverseDate), createdBy: r.createdBy };
}
export async function listRuns(t: Db, C: string) {
  await reverseDue(t, C);
  const rows = await t.rows(`SELECT f.*, e.number entry_number FROM fx_revaluations f LEFT JOIN journal_entries e ON e.id=f.entry_id WHERE f.company_id=$1 ORDER BY f.date DESC, f.created_at DESC LIMIT 60`, [C]);
  return rows.map((r) => ({ id: r.id, date: iso(r.date), reverseOn: iso(r.reverseOn), status: r.status, gain: n(r.gain), loss: n(r.loss), net: r2(n(r.gain) - n(r.loss)), documents: (r.lines || []).length, entryNumber: r.entryNumber, entryId: r.entryId }));
}
/** A revaluation entry is undone from its screen, which keeps the run and the entry together. */
export async function fxGuardOnReverse(t: Db, C: string, entryId: string) {
  const e = await t.maybe(`SELECT reference FROM journal_entries WHERE id=$1 AND company_id=$2 AND source_type='FX_REVAL' AND type <> 'REVERSAL'`, [entryId, C]);
  if (e) throw conflict(`قيد إعادة تقييم العملات ${e.reference} يُلغى من شاشة «إعادة تقييم العملات»`);
}
