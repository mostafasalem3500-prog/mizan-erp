/**
 * 3.70.0 — how the built-in assistant words contracting, purchase requisitions and the revaluation of foreign-currency
 * balances. Figures only as the tools gave them; an empty module says where to start instead of printing zeros.
 */
const money = (v: any) => Number(v || 0).toLocaleString("en", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const lines = (rows: string[]) => rows.filter(Boolean).join("\n");

export function contractsAnswer(r: any, cur: string): string {
  if (r.error) return r.error;
  const C = r.totals.client, S = r.totals.sub;
  if (!C.count && !S.count) return "لا عقود مقاولات مسجلة بعد. أضف عقدك مع المالك بجدول كمياته ونسب الدفعة المقدمة والمحتجزات من [العقود](/contracts?new=1)، ثم أصدر المستخلصات منه بالكميات التراكمية.";
  return lines([
    "**المقاولات والمستخلصات**",
    C.count ? `- عقود المالكين: **${C.count}** بقيمة ${money(C.value)} ${cur} — نُفّذ واعتُمد ${money(C.certified)}${C.value ? ` (${Math.round((C.certified / C.value) * 1000) / 10}%)` : ""}` : "",
    C.count ? `- مستحق على المالكين: **${money(C.due)}** · محتجزات لديهم ${money(C.retention)} · دفعات مقدمة لم تُسترد ${money(C.advance)}` : "",
    S.count ? `- عقود مقاولي الباطن: **${S.count}** بقيمة ${money(S.value)} — نُفّذ ${money(S.certified)} · مستحق لهم ${money(S.due)} · محتجزات لدينا ${money(S.retention)}` : "",
    r.top?.length ? `\n**أكبر العقود:**\n${r.top.map((x: any) => `- ${x.number} «${x.title}» — ${x.partnerName}: ${Math.round(x.pctDone)}% منفّذ، مستحق ${money(x.due)}${x.overdue ? " ⚠ تجاوز موعد الإنجاز" : ""}`).join("\n")}` : "",
    r.drafts ? `⚠ ${r.drafts} مستخلص مسودة لم يُرحَّل` : "",
    r.overdue ? `⚠ ${r.overdue} عقد تجاوز موعد إنجازه` : "",
    r.retentionDue?.length ? `\n**محتجزات حان موعدها (انتهاء الضمان):**\n${r.retentionDue.map((x: any) => `- ${x.number} «${x.title}»: ${money(x.balance)} ${cur} — ${x.side === "CLIENT" ? "تُحصَّل من المالك" : "تُصرف لمقاول الباطن"} في ${x.due}`).join("\n")}` : "",
    "\n[العقود](/contracts) · [عقود مقاولي الباطن](/contracts?tab=SUBCONTRACT) · [تقارير المقاولات](/reports-center?m=contract)",
  ]);
}

export function requestsAnswer(r: any, cur: string): string {
  if (r.error) return r.error;
  const k = r.counts;
  if (!r.total) return "لا طلبات شراء بعد. يطلب الموظف ما يحتاجه من [طلبات الشراء](/purchase-requests?new=1)، يعتمده المسؤول، ثم تُطلب عروض الأسعار من الموردين وتُقارن وتُرسّى.";
  return lines([
    "**طلبات الشراء**",
    `- بانتظار الاعتماد: **${k.submitted}** · معتمدة تحتاج عروض أسعار: ${k.approved} · بانتظار المقارنة والترسية: ${k.rfq} · صدر أمر شرائها: ${k.ordered}`,
    k.late ? `⚠ ${k.late} طلب تجاوز تاريخ الحاجة ولم يصدر أمر شرائه` : "",
    r.waiting?.length ? `\n**بانتظار قرارك:**\n${r.waiting.map((x: any) => `- ${x.number} — ${x.requestedBy}${x.department ? ` (${x.department})` : ""}: ${x.items} صنف بتقدير ${money(x.estimate)} ${cur}${x.neededBy ? ` — مطلوب قبل ${x.neededBy}` : ""}`).join("\n")}` : "",
    r.rfq?.length ? `\n**عروض أسعار تنتظر المقارنة:** ${r.rfq.map((x: any) => `${x.number} (${x.quotes} عرض)`).join("، ")}` : "",
    "\n[طلبات الشراء](/purchase-requests)",
  ]);
}

export function fxAnswer(r: any, cur: string): string {
  if (r.error) return r.error;
  if (!r.documents) return `لا مستندات مفتوحة بعملات أجنبية في ${r.date}، فلا شيء يُعاد تقييمه.`;
  return lines([
    `**إعادة تقييم الأرصدة بالعملات الأجنبية في ${r.date}**`,
    `- الأسعار: ${r.rates.map((x: any) => `${x.code} ${x.rate}`).join(" · ")}`,
    `- أرباح غير محققة **${money(r.gain)}** · خسائر غير محققة **${money(r.loss)}** · الصافي **${money(r.net)}** ${cur}`,
    r.lines?.length ? r.lines.slice(0, 6).map((l: any) => `- ${l.number} — ${l.partnerName}: ${l.fcOpen} ${l.currency} بالدفاتر ${money(l.book)} ← ${money(l.revalued)} (${l.effect >= 0 ? "ربح" : "خسارة"} ${money(Math.abs(l.effect))})`).join("\n") : "",
    r.pending ? `⚠ تقييم ${r.pending.date} لم يُعكس بعد` : "",
    "يُرحَّل القيد في حسابي تقييم بجوار العملاء والموردين ويُعكس في اليوم التالي، فلا يتكرر مع الفرق المحقق عند السداد.",
    "\n[إعادة تقييم العملات](/fx-revaluation) · [أسعار الصرف](/settings/currencies)",
  ]);
}
