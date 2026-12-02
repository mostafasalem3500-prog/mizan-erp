/**
 * 3.73.0 — how the built-in assistant words the decision simulator, the supplier scorecard, customers due to buy and
 * the staff cost forecast. Figures only as the tools gave them.
 */
const money = (v: any) => Number(v || 0).toLocaleString("en", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const lines = (rows: string[]) => rows.filter(Boolean).join("\n");
const sign = (v: number) => (v > 0 ? "+" : "") + money(v);
const has = (v: any) => v !== null && v !== undefined;

export function whatIfAnswer(r: any, cur: string): string {
  if (r.error) return r.error;
  const b = r.base, s = r.scenario, L = r.levers;
  if (!(b.sales > 0)) return "لا مبيعات في آخر اثني عشر شهراً، فلا أساس أحاكي عليه. سجّل المبيعات أولاً ثم جرّب [محاكي القرارات](/what-if).";
  const parts = [
    L.pricePct ? `الأسعار ${L.pricePct > 0 ? "+" : ""}${L.pricePct}%` : "", L.volumePct ? `الكميات ${L.volumePct > 0 ? "+" : ""}${L.volumePct}%` : "",
    L.varCostPct ? `تكلفة الشراء ${L.varCostPct > 0 ? "+" : ""}${L.varCostPct}%` : "", L.fixedPct ? `التكاليف الثابتة ${L.fixedPct > 0 ? "+" : ""}${L.fixedPct}%` : "",
    L.fixedMonthly ? `تكلفة ثابتة جديدة ${money(L.fixedMonthly)} شهرياً` : "", L.hires ? `${L.hires} موظف جديد بـ${money(L.hireCost)} شهرياً` : "", L.dsoDays ? `التحصيل ${L.dsoDays > 0 ? "+" : ""}${L.dsoDays} يوماً` : "",
  ].filter(Boolean);
  return lines([
    `**محاكاة: ${parts.join(" · ") || "بلا تغيير"}** — على أرقام ${r.from} إلى ${r.to}`,
    "| البند | الآن | بعد التغيير |", "|---|---:|---:|",
    `| المبيعات | ${money(b.sales)} | ${money(s.sales)} |`,
    `| التكاليف المتغيرة | ${money(b.variable)} | ${money(s.variable)} |`,
    `| التكاليف الثابتة | ${money(b.fixed)} | ${money(s.fixed)} |`,
    `| **الربح** | **${money(b.profit)}** | **${money(s.profit)}** |`,
    `| نقطة التعادل الشهرية | ${has(b.breakEvenMonthly) ? money(b.breakEvenMonthly) : "—"} | ${has(s.breakEvenMonthly) ? money(s.breakEvenMonthly) : "—"} |`,
    `| هامش الأمان | ${has(b.safety) ? b.safety + "%" : "—"} | ${has(s.safety) ? s.safety + "%" : "—"} |`,
    "", ...r.say.map((x: string) => `- ${x}`),
    r.defaultBehavior ? `\nتنبيه: ${r.defaultBehavior} حساب مصروف مصنَّف تلقائياً (تكلفة المبيعات متغيرة والباقي ثابت). صنّفها من [نقطة التعادل](/reports/cvp) لتدقّ المحاكاة.` : "",
    `\n[افتح المحاكي وجرّب غيرها](/what-if?pricePct=${L.pricePct}&volumePct=${L.volumePct}&varCostPct=${L.varCostPct}&fixedPct=${L.fixedPct}&fixedMonthly=${L.fixedMonthly}&hires=${L.hires}&hireCost=${L.hireCost}&dsoDays=${L.dsoDays})`]);
}

export function suppliersAnswer(r: any, cur: string): string {
  if (r.error) return r.error;
  if (!r.suppliers.length) return "لا مشتريات مرحّلة من موردين في آخر اثني عشر شهراً، فلا تقييم بعد. سجّل فواتير المشتريات ثم افتح [تقييم الموردين](/suppliers/scorecard).";
  const top = r.suppliers.slice(0, 5), weak = r.suppliers.filter((s: any) => s.grade === "C" || s.grade === "D").slice(0, 4);
  return lines([
    `**تقييم الموردين** — ${r.from} إلى ${r.to}: ${r.totals.suppliers} مورد بمشتريات ${money(r.totals.spend)} ${cur}`,
    `التقديرات: ${r.totals.grades.filter((g: any) => g.n).map((g: any) => `${g.grade} (${g.n})`).join("، ")}${has(r.top3Share) ? ` · أكبر ثلاثة موردين ${r.top3Share}% من المشتريات` : ""}`,
    "| المورد | الدرجة | المشتريات | السعر مقابل غيره | المرتجعات |", "|---|---:|---:|---:|---:|",
    ...top.map((s: any) => `| ${s.name} | ${s.score ?? "—"} (${s.grade ?? "—"}) | ${money(s.spend)} | ${has(s.priceIndex) ? (s.priceIndex > 0 ? "+" : "") + s.priceIndex + "%" : "—"} | ${s.returnsPct}% |`),
    weak.length ? `\n⚠ **يحتاج مراجعة:** ${weak.map((s: any) => `${s.name} (${s.score})`).join("، ")}` : "",
    r.savings.length ? `\n💡 **فرص توفير ${money(r.totals.savings)}** لو اشتريت من الأرخص لنفس الصنف:\n${r.savings.slice(0, 4).map((x: any) => `- ${x.product}: من ${x.supplier} بـ${money(x.lastPrice)}، وعند ${x.cheaperSupplier} بـ${money(x.cheaperPrice)} (−${x.pct}%) ← ${money(x.saving)}`).join("\n")}` : "",
    "\n[تقييم الموردين](/suppliers/scorecard)"]);
}

export function customersDueAnswer(r: any, cur: string): string {
  if (r.error) return r.error;
  const T = r.totals;
  if (!r.rows.length) return `لا عميل منتظم حان موعد شرائه (العميل المنتظم: اشترى ${r.minVisits} مرات فأكثر في آخر سنتين). [عملاء حان موعدهم](/customers/due)`;
  const sec = (st: string, title: string) => { const xs = r.rows.filter((x: any) => x.status === st).slice(0, 6); return xs.length ? `\n**${title} (${r.rows.filter((x: any) => x.status === st).length}):**\n${xs.map((x: any) => `- ${x.name}: يشتري كل ${x.everyDays} يوماً تقريباً، آخر شراء قبل ${x.sinceDays} يوماً، متوسط طلبه ${money(x.avgValue)}${x.usual?.length ? ` — عادةً: ${x.usual.join("، ")}` : ""}`).join("\n")}` : ""; };
  return lines([
    `**عملاء حان موعد شرائهم** (حسب عادة كل عميل)`,
    `حان موعدهم أو اقترب: ${T.due + T.soon} بقيمة طلبات معتادة ${money(T.dueValue)} ${cur} · متأخرون عن عادتهم أو انقطعوا: ${T.late + T.lost} (${money(T.atRisk)})`,
    sec("DUE", "حان موعدهم"), sec("SOON", "يقترب موعدهم"), sec("LATE", "متأخرون عن عادتهم"), sec("LOST", "انقطعوا غالباً"),
    "\nمن الشاشة ترسل لكل عميل رسالة واتساب جاهزة أو تضيف مهمة متابعة. [عملاء حان موعدهم](/customers/due)"]);
}

export function staffForecastAnswer(r: any, cur: string): string {
  if (r.error) return r.error;
  if (!r.employees.length) return "لا موظفين نشطين، فلا توقع لتكلفتهم. أضف الموظفين من [الموارد البشرية](/hr).";
  const T = r.totals;
  return lines([
    `**توقع تكلفة الموظفين** — ${r.from} إلى ${r.to} (${r.months.length} شهراً): **${money(T.total)}** ${cur}`,
    `- الرواتب والبدلات ${money(T.pay)} · حصة المنشأة في التأمينات ${money(T.insurance)} · مخصص نهاية الخدمة ${money(T.eosb)} · مخصص الإجازات ${money(T.leave)}`,
    `- الشهر الأول ${money(T.firstMonth)} والأخير ${money(T.lastMonth)}${has(T.monthlyGrowthPct) ? ` (${T.monthlyGrowthPct > 0 ? "+" : ""}${T.monthlyGrowthPct}%)` : ""}`,
    r.lastYear ? `- متوسط الشهر في المسيرات المرحّلة آخر سنة ${money(r.lastYear.monthlyPaid)} مقابل ${money(r.lastYear.monthlyForecast)} متوقعة (رواتب + تأمينات)${has(r.lastYear.changePct) ? ` ← ${r.lastYear.changePct > 0 ? "+" : ""}${r.lastYear.changePct}%` : ""}` : "",
    r.events.length ? `\n**ما يغيّر التكلفة:**\n${r.events.slice(0, 8).map((e: any) => `- ${e.period}: ${e.text}`).join("\n")}` : "\nلا أحداث مجدولة تغيّر التكلفة في هذه الفترة.",
    "\n[توقع تكلفة الموظفين](/hr/cost-forecast) — تجرّب فيه زيادة عامة أو تعيينات جديدة."]);
}
export { sign };
