/**
 * 3.74.0 — how the built-in assistant words the customer credit scorecard, the year-end forecast and basket analysis.
 */
const money = (v: any) => Number(v || 0).toLocaleString("en", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const lines = (rows: string[]) => rows.filter(Boolean).join("\n");
const has = (v: any) => v !== null && v !== undefined;
const ACT: Record<string, string> = { RAISE: "ارفع الحد", LOWER: "اخفض الحد", SET: "ضع حداً", KEEP: "الحد مناسب", NONE: "بلا حد — منتظم" };

export function creditAnswer(r: any, cur: string): string {
  if (r.error) return r.error;
  if (!r.rows.length) return "لا عملاء آجلون في آخر اثني عشر شهراً، فلا تقييم ائتماني بعد. [التقييم الائتماني](/customers/credit-score)";
  const T = r.totals, weak = r.rows.filter((x: any) => x.grade === "C" || x.grade === "D").slice(0, 5), moves = r.rows.filter((x: any) => ["RAISE", "LOWER", "SET"].includes(x.action)).slice(0, 6);
  return lines([
    `**التقييم الائتماني للعملاء** — ${r.from} إلى ${r.asOf}: ${T.customers} عميل آجل${has(T.avgDaysToPay) ? `، يسددون بعد ${T.avgDaysToPay} يوماً في المتوسط` : ""}`,
    `التقديرات: ${T.grades.filter((g: any) => g.n).map((g: any) => `${g.grade} (${g.n})`).join("، ")} · المفتوح ${money(T.open)} ${cur} منه متأخر ${money(T.overdue)}`,
    weak.length ? `\n⚠ **يحتاجون متابعة:**\n${weak.map((x: any) => `- ${x.name}: درجة ${x.score} (${x.grade})${has(x.onTimePct) ? `، سدد في الموعد ${x.onTimePct}%` : ""}${x.overdue > 0 ? `، متأخر الآن ${money(x.overdue)} منذ ${x.maxOverdueDays} يوماً` : ""}`).join("\n")}` : "- ✓ لا عميل بتقدير C أو D.",
    moves.length ? `\n**حدود الائتمان المقترحة:**\n${moves.map((x: any) => `- ${x.name}: ${ACT[x.action]} — الحالي ${x.creditLimit > 0 ? money(x.creditLimit) : "بلا حد"} ← المقترح ${money(x.suggestedLimit)}`).join("\n")}` : "",
    "\nالحد المقترح = متوسط مبيعاته الآجلة الشهرية × شهرين (A) أو شهر ونصف (B) أو شهر (C) أو نصف شهر (D). [التقييم الائتماني](/customers/credit-score)"]);
}

export function yearEndAnswer(r: any, cur: string): string {
  if (r.error) return r.error;
  const L = r.totals.landing, A = r.totals.actual, P = r.totals.lastYear, B = r.totals.budget;
  if (!r.closedMonths && !P.revenue) return `لا شهر مكتمل في ${r.year} ولا أرقام للسنة السابقة — التوقع يحتاج شهراً مكتملاً على الأقل. [توقع نهاية السنة](/year-end-forecast)`;
  const row = (t: string, k: string) => `| ${t} | ${money(A[k])} | ${money(L[k] - A[k])} | **${money(L[k])}** | ${P.revenue ? money(P[k]) : "—"} | ${B ? money(B[k]) : "—"} |`;
  return lines([`**توقع نتيجة ${r.year}** — ${r.closedMonths} شهراً مكتملة والباقي متوقع`,
    "| البند | الفعلي | المتوقع للباقي | السنة كاملة | السنة السابقة | الموازنة |", "|---|---:|---:|---:|---:|---:|",
    row("الإيرادات", "revenue"), row("تكلفة المبيعات", "cogs"), row("المصروفات", "opex"), row("صافي الربح", "profit"),
    "", ...r.say.map((x: string) => `- ${x}`), "\n[توقع نهاية السنة](/year-end-forecast)"]);
}

export function basketAnswer(r: any): string {
  if (r.error) return r.error;
  if (!r.pairs.length) return `لا أصناف تكررت معاً ${r.minCount} مرات فأكثر في ${r.invoices} فاتورة (${r.from} إلى ${r.to}). [الأصناف التي تُشترى معاً](/sales/basket)`;
  return lines([`**الأصناف التي تُشترى معاً** — ${r.invoices} فاتورة من ${r.from} إلى ${r.to}`,
    "| الصنفان | معاً | من يشتري الأول يأخذ الثاني | أكثر من المتوقع |", "|---|---:|---:|---:|",
    ...r.pairs.slice(0, 8).map((p: any) => `| ${p.a.name} + ${p.b.name} | ${p.together} | ${p.confAB}% | ${p.lift}× |`),
    r.bundles.length ? `\n💡 **عروض مقترحة:**\n${r.bundles.slice(0, 3).map((b: any) => `- ${b.text}`).join("\n")}` : "",
    "\n«أكثر من المتوقع» فوق 1 يعني أنهما يجتمعان أكثر من الصدفة. [الأصناف التي تُشترى معاً](/sales/basket)"]);
}
