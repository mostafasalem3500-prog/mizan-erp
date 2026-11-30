/**
 * 3.69.0 — how the built-in assistant words what its newer tools return: the relationship with customers, targets and
 * incentives, commissions, fixed assets, maintenance, the fleet, item costs, and «why did it change?».
 * Figures only as the tools gave them; an empty module says where to start instead of printing zeros.
 */
const money = (v: any) => Number(v || 0).toLocaleString("en", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const qty = (v: any) => Number(v || 0).toLocaleString("en", { maximumFractionDigits: 2 });
const has = (v: any) => v !== null && v !== undefined;
const signed = (v: number) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${money(Math.abs(v))}`;
const arrow = (a: number, b: number) => (Math.abs(b) < 0.005 ? (Math.abs(a) < 0.005 ? "=" : "جديد") : `${a >= b ? "▲" : "▼"} ${Math.abs(Math.round(((a - b) / Math.abs(b)) * 1000) / 10)}%`);
const lines = (rows: string[]) => rows.filter(Boolean).join("\n");

export function crmAnswer(r: any, cur: string): string {
  if (r.error) return r.error;
  const k = r.kpis;
  if (!k.open && !k.won && !k.lost && !k.openLeads && !k.newLeads) return "لا فرص ولا عملاء محتملون مسجلون بعد. سجّل من يسأل عن منتجاتك في [العملاء المحتملون](/crm/leads)، أو أضف فرصة لعميل قائم من [مسار الفرص](/crm/pipeline).";
  return lines([
    `**علاقات العملاء — هذا الشهر**${r.own ? " (ما يخصك)" : ""}`,
    `- الفرص المفتوحة: **${k.open}** بقيمة ${money(k.openAmount)} ${cur} — المرجّح باحتمال كل مرحلة **${money(k.weighted)}**`,
    `- كُسب: **${k.won}** بقيمة ${money(k.wonValue)} · خُسر: ${k.lost}${has(k.winRate) ? ` · نسبة الفوز **${k.winRate}%**` : ""}${has(k.avgDeal) ? ` · متوسط الصفقة ${money(k.avgDeal)}` : ""}${has(k.cycleDays) ? ` · دورة البيع ${Math.round(k.cycleDays)} يوماً` : ""}`,
    `- العملاء المحتملون: ${k.openLeads} قيد المتابعة، ${k.newLeads} جديد هذا الشهر${has(k.leadConversion) ? `، تحوّل منهم ${k.leadConversion}%` : ""}`,
    r.pipeline?.length ? `\n**حسب المرحلة:**\n${r.pipeline.filter((s: any) => s.count).map((s: any) => `- ${s.name} (${s.probability}%): ${s.count} بقيمة ${money(s.amount)}`).join("\n") || "- لا فرص مفتوحة"}` : "",
    r.overdue?.length ? `\n⚠ **فات موعد إغلاقها (${r.overdue.length}):** ${r.overdue.map((o: any) => `${o.title}${o.customer ? ` — ${o.customer}` : ""} (${money(o.amount)})`).join("، ")}` : "",
    r.idle?.length ? `⚠ **بلا حركة منذ مدة:** ${r.idle.map((o: any) => `${o.title} (${o.idleDays} يوماً)`).join("، ")}` : "",
    r.staleLeads ? `⚠ ${r.staleLeads} عميل محتمل لم يُتابَع` : "", r.activitiesDue ? `⚠ ${r.activitiesDue} نشاط متابعة فات موعده` : "",
    r.lostReasons?.length ? `\n**أسباب الخسارة:** ${r.lostReasons.map((x: any) => `${x.name} (${x.count})`).join("، ")}` : "",
    r.forecast?.length ? `**المتوقع إغلاقه:** ${r.forecast.map((f: any) => `${f.month === "—" ? "بلا موعد" : f.month}: ${money(f.weighted)} مرجّح من ${f.count}`).join(" · ")}` : "",
    r.topReps?.length > 1 ? `**المندوبون:** ${r.topReps.map((x: any) => `${x.name}: كسب ${money(x.wonValue)}، مفتوح ${x.open}`).join(" · ")}` : "",
    "\n[لوحة علاقات العملاء](/crm) · [مسار الفرص](/crm/pipeline) · [العملاء المحتملون](/crm/leads)",
  ]);
}

const PACE: Record<string, string> = { AHEAD: "متقدم", NEAR: "قريب من الوتيرة", BEHIND: "متأخر", DONE: "بلغ الهدف", SHORT: "لم يبلغ الهدف" };
const RUN: Record<string, string> = { DRAFT: "تسوية بانتظار الاعتماد", APPROVED: "معتمدة ولم تُصرف", POSTED: "قُيّدت مستحقةً", PAYROLL: "أُضيفت إلى مسير الرواتب", PAID: "صُرفت" };
export function incentiveAnswer(r: any, cur: string): string {
  if (r.error) return r.error;
  if (!r.schemes?.length) return "لا برامج حوافز مفعّلة. أنشئ برنامجاً، اختر مؤشراته وأعضاءه، ثم حدّد أهداف كل موظف من [الحوافز والأهداف](/incentives).";
  const one = (s: any) => lines([
    `**${s.name}** — ${s.period} (انقضى ${Math.round(s.elapsedPct)}% من الفترة)`,
    `- متوسط التحقيق: **${has(s.avgScore) ? `${s.avgScore}%` : "لا أهداف محددة بعد"}** · بلغ الهدف ${s.reached} من ${s.members}`,
    `- الحافز المتوقع حتى الآن: **${money(s.expected)}** ${cur} (عند تحقيق الهدف كاملاً ${money(s.atFull)})`,
    s.top?.filter((m: any) => has(m.scorePct)).length ? `- الأعلى: ${s.top.filter((m: any) => has(m.scorePct)).map((m: any) => `${m.name} ${m.scorePct}%`).join("، ")}` : "",
    s.behind?.length ? `- ⚠ متأخرون عن الوتيرة: ${s.behind.map((m: any) => `${m.name} ${m.scorePct}%`).join("، ")}` : "",
    s.settled ? `- ${RUN[s.settled] || s.settled}` : "",
  ]);
  return lines([r.schemes.map(one).join("\n\n"),
    r.payable && (r.payable.owed > 0.005 || !r.payable.match) ? `\nحوافز مستحقة لم تُصرف: **${money(r.payable.owed)}** ${cur}${r.payable.match ? " (مطابقة للأستاذ)" : ` ⚠ الأستاذ يقول ${money(r.payable.ledger)}`}` : "",
    "\n[الحوافز والأهداف](/incentives)"]);
}

export function myTargetsAnswer(r: any, cur: string): string {
  if (r.error) return r.error;
  if (!r.linked) return "مستخدمك غير مربوط بمندوب له ملف موظف، فلا أعرف أهدافك. يربطه المدير من [المندوبون](/sales-reps): حقل «المستخدم» وحقل «الموظف».";
  const hist = r.history?.length ? `\n**ما سبق:** ${r.history.slice(0, 4).map((h: any) => `${h.scheme} (${h.from.slice(0, 7)}): ${has(h.scorePct) ? `${h.scorePct}%` : "—"} ← ${money(h.amount)}`).join(" · ")}` : "";
  if (!r.schemes?.length) return `لست مشاركاً في برنامج حوافز مفعّل حالياً يا ${r.employee}.${hist}\n[أهدافي](/my-targets)`;
  const one = (s: any) => lines([
    `**${s.name}** — ${s.period}`,
    has(s.scorePct) ? `نسبة تحقيقك **${s.scorePct}%** وقد انقضى ${Math.round(s.elapsedPct)}% من الفترة${s.scorePct >= 100 ? " ✓ بلغت الهدف" : s.scorePct >= s.elapsedPct ? " — على الوتيرة" : " — دون الوتيرة"}.` : "لم تُحدَّد أهدافك لهذه الفترة بعد.",
    has(s.scorePct) ? `الحافز المتوقع حتى الآن: **${money(s.amount)}** ${cur} (نسبة الصرف ${s.payPct}% من ${money(s.atFull)})${s.rank ? ` · ترتيبك ${s.rank} من ${s.members}` : ""}` : "",
    ...s.kpis.map((k: any) => !has(k.target) ? `- ${k.label}: لا هدف محدَّداً` : `- ${k.label}: ${has(k.actual) ? qty(k.actual) : "—"} من ${qty(k.target)}${has(k.achievedPct) ? ` (**${k.achievedPct}%**)` : ""}${!k.down && has(k.actual) && k.actual < k.target ? ` — باقٍ ${qty(k.target - k.actual)}` : ""}${k.down ? " — الأقل أفضل" : ""}`),
  ]);
  return `${r.schemes.map(one).join("\n\n")}${hist}\n[أهدافي](/my-targets)`;
}

export function commissionAnswer(r: any, cur: string): string {
  if (r.error) return r.error;
  if (!r.rows?.length) return "لا مندوبين مسجلين. أضف المندوبين وخطط عمولاتهم من [المندوبون](/sales-reps)، ثم اختر المندوب في فاتورة البيع.";
  if (r.mine) { const x = r.rows[0];
    return lines([`**عمولتك — ${r.from} إلى ${r.to}**`, `- مبيعاتك: ${money(x.net)} ${cur} · المحصَّل: ${money(x.collected)}`,
      `- أساس العمولة (${x.basisName}): ${money(x.base)} ← **العمولة ${money(x.commission)}** ${cur}${x.planName ? ` بخطة «${x.planName}»` : ""}`,
      has(x.targetPct) ? `- تحقيق الهدف: ${x.targetPct}%` : "", x.settled ? "- سُوّيت عمولة هذه الفترة" : "- لم تُسوَّ بعد", "[حسابي كمندوب](/my-commission)"]); }
  return lines([`**عمولات المندوبين — ${r.from} إلى ${r.to}**`,
    `الإجمالي: **${money(r.totals.commission)}** ${cur} على مبيعات ${money(r.totals.net)} (محصَّل ${money(r.totals.collected)})`,
    r.rows.map((x: any, i: number) => `${i + 1}. ${x.name}${x.team ? ` (${x.team})` : ""}: مبيعات ${money(x.net)} ← عمولة **${money(x.commission)}**${has(x.targetPct) ? ` · الهدف ${x.targetPct}%` : ""}${x.settled ? " ✓ سُوّيت" : ""}`).join("\n"),
    r.unassigned?.invoices ? `\nمبيعات بلا مندوب: ${money(r.unassigned.net)} في ${r.unassigned.invoices} فاتورة` : "",
    r.payable && (r.payable.owed > 0.005 || !r.payable.match) ? `عمولات مستحقة لم تُصرف: **${money(r.payable.owed)}**${r.payable.match ? "" : ` ⚠ الأستاذ يقول ${money(r.payable.ledger)}`}` : "",
    "\n[عمولات المندوبين وتسويتها](/commissions)"]);
}

export function assetAnswer(r: any, cur: string): string {
  if (r.error) return r.error;
  if (!r.assets) return "لا أصول ثابتة مسجلة. أضف الأصل من [الأصول الثابتة](/assets) فيُحسب إهلاكه كل شهر بطريقته.";
  return lines([`**الأصول الثابتة:** ${r.assets} أصلاً${r.disposed ? ` (واستُبعد ${r.disposed})` : ""}`,
    `- التكلفة ${money(r.cost)} − مجمع الإهلاك ${money(r.accumulated)} = **صافي القيمة الدفترية ${money(r.nbv)}** ${cur}`,
    `- إهلاك الشهر القادم: ${money(r.monthly)}${r.fullyDepreciated ? ` · مهلكة بالكامل: ${r.fullyDepreciated}` : ""}`,
    r.behind?.count ? `- ⚠ **${r.behind.count} أصل لم يُرحَّل إهلاكه حتى نهاية الشهر الماضي** (${r.behind.sample.map((x: any) => `${x.name}: ${x.months} شهر`).join("، ")}) — اضغط «تشغيل الإهلاك الشهري»` : "- ✓ الإهلاك مرحَّل حتى نهاية الشهر الماضي",
    r.problems?.length ? r.problems.map((p: any) => `- ⚠ ${p.label} — ${p.count} حالة`).join("\n") : "- ✓ سجل الأصول مطابق للأستاذ",
    r.byCategory?.length ? `\n**حسب الفئة:**\n${r.byCategory.map((c: any) => `- ${c.name}: ${c.count} بصافي ${money(c.nbv)}`).join("\n")}` : "",
    r.warranty?.length ? `ضمان ينتهي قريباً: ${r.warranty.map((w: any) => `${w.name} (${w.until})`).join("، ")}` : "",
    "\n[الأصول الثابتة والإهلاك](/assets)"]);
}

export function maintAnswer(r: any, cur: string): string {
  if (r.error) return r.error;
  const k = r.kpis;
  if (!k.assets && !k.open && !k.done) return "لا معدات مسجلة في الصيانة. أضف المعدات والمباني والأجهزة من [الصيانة](/maintenance/assets) ثم سجّل البلاغات وخطط الصيانة الدورية.\nإن قصدت مصروف الصيانة في الدفاتر فاسأل «أين تذهب المصروفات؟».";
  return lines([`**الصيانة — ${r.from} إلى ${r.to}**`,
    `- المعدات: ${k.assets}${k.down ? ` (**متوقف ${k.down}**)` : ""} · الجاهزية ${k.availabilityPct}%${k.downtimeHours ? ` (توقف ${qty(k.downtimeHours)} ساعة)` : ""}`,
    `- أوامر العمل المفتوحة: **${k.open}**${k.urgent ? ` · عاجل ${k.urgent}` : ""}${k.late ? ` · ⚠ متأخر ${k.late}` : ""}${k.requested ? ` · بلاغات بانتظار القبول ${k.requested}` : ""}`,
    `- أُنجز ${k.done} · أعطال ${k.failures}${has(k.mttrHours) ? ` · متوسط زمن الإصلاح ${qty(k.mttrHours)} س` : ""}${has(k.mtbfHours) ? ` · بين الأعطال ${qty(k.mtbfHours)} س` : ""}`,
    `- الصيانة الوقائية: ${has(k.pmCompliancePct) ? `الالتزام **${k.pmCompliancePct}%** (${k.pmOnTime} من ${k.pmDue} في موعدها)` : "لا شيء استحق في الفترة"}${k.plansOverdue ? ` · ⚠ خطط فات موعدها ${k.plansOverdue}` : ""}${k.plansDue ? ` · مستحقة الآن ${k.plansDue}` : ""}`,
    `- التكلفة: **${money(k.cost)}** ${cur} (قطع ${money(k.parts)}، عمالة ${money(k.labor)}، خارجية ${money(k.external)})`,
    r.open?.length ? `\n**المفتوح:**\n${r.open.map((o: any) => `- ${o.number} ${o.asset}: ${o.title} — ${o.type}، ${o.priority}${o.late ? " ⚠ متأخر" : ""}`).join("\n")}` : "",
    r.upcoming?.length ? `**الصيانة الدورية القادمة:** ${r.upcoming.map((p: any) => `${p.title} — ${p.asset}${p.state === "OVERDUE" ? " ⚠ فات موعدها" : has(p.leftDays) ? ` (بعد ${p.leftDays} يوماً)` : ""}`).join("، ")}` : "",
    r.byAsset?.length ? `**الأعلى تكلفة:** ${r.byAsset.map((a: any) => `${a.name} ${money(a.cost)} (${a.count})`).join("، ")}` : "",
    r.byCause?.length ? `**أسباب الأعطال:** ${r.byCause.map((c: any) => `${c.causeAr} (${c.count})`).join("، ")}` : "",
    "\n[لوحة الصيانة](/maintenance) · [أوامر العمل](/maintenance/orders) · [الصيانة الدورية](/maintenance/plans)"]);
}

const PAPER: Record<string, string> = { EXPIRED: "منتهية", SOON: "تنتهي قريباً", MISSING: "غير مسجلة" };
export function fleetAnswer(r: any, cur: string): string {
  if (r.error) return r.error;
  const k = r.kpis;
  if (!k.vehicles) return "لا مركبات مسجلة. أضف السيارات من [الأسطول](/fleet/vehicles) ثم سجّل الوقود والوثائق والرحلات فتظهر تكلفة كل مركبة.\nإن قصدت مصروف الوقود في الدفاتر فاسأل «أين تذهب المصروفات؟».";
  return lines([`**الأسطول — ${r.from} إلى ${r.to}**`,
    `- المركبات: ${k.vehicles} (عاملة ${k.active}${k.inMaintenance ? `، في الصيانة ${k.inMaintenance}` : ""}${k.stopped ? `، متوقفة ${k.stopped}` : ""})${k.openTrips ? ` · رحلات مفتوحة ${k.openTrips}` : ""}`,
    `- التكلفة: **${money(k.total)}** ${cur} — وقود ${money(k.fuel)} (${qty(k.liters)} لتر)، صيانة ${money(k.maintenance)}، وثائق ${money(k.papers)}، مخالفات ${money(k.fines)}، إهلاك ${money(k.depreciation)}`,
    k.distance ? `- المسافة ${qty(k.distance)} كم ← **${has(k.costPerKm) ? money(k.costPerKm) : "—"} للكيلومتر** (التشغيل وحده ${has(k.runningPerKm) ? money(k.runningPerKm) : "—"})` : "- لا قراءات عدّاد في الفترة، فلا تكلفة للكيلومتر",
    k.violations || k.accidents || k.openFines ? `- مخالفات ${k.violations}${k.openFines ? ` (غير مسددة ${money(k.openFines)})` : ""} · حوادث ${k.accidents}` : "",
    k.papersExpired || k.papersSoon || k.papersMissing ? `- ⚠ الوثائق: منتهية **${k.papersExpired}** · تنتهي خلال 30 يوماً ${k.papersSoon} · غير مسجلة ${k.papersMissing}` : "- ✓ كل الوثائق سارية",
    r.vehicles?.filter((v: any) => v.total > 0).length ? `\n**الأعلى تكلفة:**\n${r.vehicles.filter((v: any) => v.total > 0).slice(0, 5).map((v: any) => `- ${v.name}${v.plate ? ` (${v.plate})` : ""}: ${money(v.total)}${has(v.costPerKm) ? ` · ${money(v.costPerKm)}/كم` : ""}${has(v.per100) ? ` · ${qty(v.per100)} لتر/100كم` : ""}`).join("\n")}` : "",
    r.papers?.length ? `**وثائق تحتاج تجديداً:** ${r.papers.map((p: any) => `${p.doc} — ${p.vehicle} (${p.state === "SOON" && has(p.daysLeft) ? `بعد ${p.daysLeft} يوماً` : PAPER[p.state] || p.state})`).join("، ")}` : "",
    "\n[لوحة الأسطول](/fleet) · [الوثائق](/fleet/documents) · [الوقود](/fleet/fuel)"]);
}

export function costsAnswer(r: any, cur: string): string {
  if (r.error) return r.error;
  const t = r.totals;
  if (!t.items) return "لا أصناف مخزنية مسجلة بعد، فلا تكاليف أحللها. أضف الأصناف وسجّل مشترياتها من [الأصناف](/products).";
  const clean = !t.belowCost && !t.lowMargin && !t.costUp && !t.soldBelow;
  return lines([`**تكاليف وهوامش الأصناف** — ${r.from} إلى ${r.to} (الهامش المستهدف ${r.targetMarginPct}%)`,
    `- بيع من الأصناف المخزنية ${money(t.soldNet)} بتكلفة ${money(t.soldCost)} ← ربح **${money(t.soldProfit)}** ${cur}${has(t.soldMarginPct) ? ` (هامش ${t.soldMarginPct}%)` : ""}`,
    clean ? "- ✓ لا صنف سعره دون تكلفته، ولا هامش دون المستهدف، ولا ارتفاع في تكلفة الشراء." : "",
    r.belowCost?.length ? `\n⚠ **سعرها أقل من تكلفتها (${t.belowCost}):**\n${r.belowCost.map((x: any) => `- ${x.name}: التكلفة ${money(x.cost)} والسعر ${money(x.price)}`).join("\n")}` : "",
    r.soldBelow?.length ? `⚠ **بيعت فعلاً بأقل من تكلفتها** — الخسارة ${money(t.belowLoss)}: ${r.soldBelow.map((x: any) => `${x.name} (${x.lines} مرة، ${money(x.loss)})`).join("، ")}` : "",
    r.lowMargin?.length ? `\n**هامشها دون المستهدف (${t.lowMargin}):**\n${r.lowMargin.map((x: any) => `- ${x.name}: هامش ${x.marginPct}%${has(x.suggest) ? ` ← السعر المقترح ${money(x.suggest)}` : ""}`).join("\n")}` : "",
    r.costUp?.length ? `\n**ارتفعت تكلفة شرائها (${t.costUp}):**\n${r.costUp.map((x: any) => `- ${x.name}: +${x.risePct}% (من ${money(x.prevCost)} إلى ${money(x.lastCost)})`).join("\n")}` : "",
    t.noCost ? `${t.noCost} صنف بلا تكلفة معروفة (لم يُشترَ ولم يُدخل له سعر شراء).` : "",
    r.best?.length ? `**الأعلى ربحاً:** ${r.best.map((x: any) => `${x.name} ${money(x.profit)}${has(x.marginPct) ? ` (${x.marginPct}%)` : ""}`).join("، ")}` : "",
    "\n[التكاليف والهوامش](/costs)"]);
}

/** «لماذا انخفض الربح؟» — the change, the parts it is made of, the biggest movers, and one line naming the main cause. */
export function explainAnswer(r: any, cur: string): string {
  if (r.error) return r.error;
  const a = r.a, b = r.b, br = r.bridge;
  const up = (v: number, f = "ارتفعت", m = "انخفضت") => (v >= 0 ? f : m);
  const head = `${a.label} (${a.from} → ${a.to}) مقابل ${b.label} (${b.from} → ${b.to})`;
  // two calendar months of 30 and 31 days are a fair comparison; a week against a month is not
  const uneven = Math.abs(a.days - b.days) / Math.max(a.days, b.days, 1) > 0.1 ? `\nتنبيه: الفترتان غير متساويتين (${a.days} يوماً مقابل ${b.days})، فجزء من الفرق سببه طول الفترة.` : "";
  if (Math.abs(a.sales) < 0.005 && Math.abs(b.sales) < 0.005 && !a.expenses && !b.expenses) return `لا مبيعات ولا مصروفات في الفترتين (${head})، فلا تغيّر أفسّره.`;
  // with nothing sold in the period compared against there is no margin or average invoice to set this one against
  const fromNothing = Math.abs(b.sales) < 0.005 && Math.abs(a.sales) >= 0.005;
  const list = (title: string, rows: any[], more = (x: any) => "") => (rows?.length ? `**${title}:** ${rows.map((x: any) => `${x.name} ${signed(x.diff)}${more(x)}`).join("، ")}` : "");
  if (r.metric === "expenses") {
    if (!has(a.expenses) || !has(b.expenses)) return "تعذّر قراءة المصروفات من الدفاتر لهاتين الفترتين.";
    const d = a.expenses - b.expenses;
    return lines([`**لماذا تغيّرت المصروفات؟** ${head}`, `المصروفات التشغيلية: **${money(a.expenses)}** ${cur} ← كانت ${money(b.expenses)} (${arrow(a.expenses, b.expenses)}، ${signed(d)})`,
      list("أكثر ما زاد", r.expenses.up, (x) => ` (من ${money(x.b)} إلى ${money(x.a)})`), list("أكثر ما نقص", r.expenses.down),
      Math.abs(d) < 0.005 ? "الخلاصة: لم تتغير المصروفات." : r.expenses[d > 0 ? "up" : "down"][0] ? `**الخلاصة:** ${up(d, "الزيادة", "النقص")} أغلبه في «${r.expenses[d > 0 ? "up" : "down"][0].name}».` : "",
      uneven, "[تحليل المصروفات](/reports/expenses)"]);
  }
  const salesPart = lines([
    `المبيعات: **${money(a.sales)}** ${cur} ← كانت ${money(b.sales)} (${arrow(a.sales, b.sales)}، ${signed(br.sales)})`,
    `- عدد الفواتير: ${a.invoices} ← ${b.invoices} — أثره ${signed(br.byCount)}`,
    `- متوسط الفاتورة: ${money(a.avgTicket)} ← ${money(b.avgTicket)} — أثره ${signed(br.byTicket)}`,
    Math.abs(a.returns - b.returns) >= 0.01 ? `- المرتجعات: ${money(a.returns)} ← ${money(b.returns)}` : "", Math.abs(a.discounts - b.discounts) >= 0.01 ? `- الخصومات: ${money(a.discounts)} ← ${money(b.discounts)}` : "",
  ]);
  if (r.metric !== "expenses" && fromNothing) return lines([`**لماذا تغيّر${r.metric === "sales" ? "ت المبيعات" : " الربح"}؟** ${head}`, `لا مبيعات في فترة المقارنة، فكل ما في هذه الفترة جديد: المبيعات **${money(a.sales)}** ${cur} من ${a.invoices} فاتورة، ومجمل الربح ${money(a.grossProfit)} (هامش ${a.marginPct}%)${has(a.netProfit) ? `، وصافي الربح التشغيلي **${money(a.netProfit)}**` : ""}.`,
    list("الأصناف الأكثر بيعاً", r.products.up), list("أكبر العملاء", r.customers.up), has(br.expenses) && Math.abs(br.expenses) >= 0.01 ? `المصروفات التشغيلية ${up(br.expenses, "زادت", "نقصت")} بـ ${money(Math.abs(br.expenses))}.` : "", "اسألني عن فترة أخرى للمقارنة، مثل: «لماذا تغيّر الربح هذا الشهر مقارنة بشهر …؟»."]);
  if (r.metric === "sales") {
    const main = Math.abs(br.byCount) >= Math.abs(br.byTicket) ? `عدد الفواتير (${a.invoices} بدل ${b.invoices})` : `متوسط قيمة الفاتورة (${money(a.avgTicket)} بدل ${money(b.avgTicket)})`;
    return lines([`**لماذا تغيّرت المبيعات؟** ${head}`, salesPart,
      list("أصناف تراجعت", r.products.down), list("أصناف زادت", r.products.up), list("عملاء تراجعوا", r.customers.down), list("عملاء زادوا", r.customers.up),
      r.customers.lost || r.customers.gained ? `عملاء اشتروا في الفترة السابقة ولم يشتروا في هذه: ${r.customers.lost} · عملاء جدد على الفترة: ${r.customers.gained}` : "",
      Math.abs(br.sales) < 0.005 ? "الخلاصة: لم تتغير المبيعات." : `**الخلاصة:** المبيعات ${up(br.sales)} بـ ${money(Math.abs(br.sales))}، وأكبر سبب هو ${main}${r.products[br.sales < 0 ? "down" : "up"][0] ? `، وأكثر صنف أثّر «${r.products[br.sales < 0 ? "down" : "up"][0].name}»` : ""}.`,
      uneven, "[تحليل المبيعات](/insights?tab=sales)"]);
  }
  // profit
  const netKnown = has(br.netProfit), dNet = netKnown ? br.netProfit : br.grossProfit;
  const parts: [string, number][] = [["حجم المبيعات", br.volume], ["هامش الربح", br.margin]];
  if (has(br.expenses)) parts.push(["المصروفات التشغيلية", -br.expenses]);
  const against = parts.filter(([, v]) => (dNet < 0 ? v < 0 : v > 0)).sort((x, y) => Math.abs(y[1]) - Math.abs(x[1]))[0];
  return lines([`**لماذا تغيّر الربح؟** ${head}`,
    netKnown ? `صافي الربح التشغيلي: **${money(a.netProfit)}** ${cur} ← كان ${money(b.netProfit)} (${arrow(a.netProfit, b.netProfit)}، ${signed(br.netProfit)})` : "",
    `مجمل الربح: ${money(a.grossProfit)} ← كان ${money(b.grossProfit)} (${signed(br.grossProfit)})، وهذا الفرق مكوَّن من:`,
    `- **حجم المبيعات:** المبيعات ${up(br.sales)} بـ ${money(Math.abs(br.sales))} ← أثرها على مجمل الربح **${signed(br.volume)}** (بهامش الفترة السابقة ${b.marginPct}%)`,
    `- **الهامش:** من ${b.marginPct}% إلى ${a.marginPct}% ← أثره **${signed(br.margin)}**`,
    has(br.expenses) ? `ثم **المصروفات التشغيلية** ${up(br.expenses, "زادت", "نقصت")} بـ ${money(Math.abs(br.expenses))} (${money(a.expenses)} ← ${money(b.expenses)}) ← أثرها على الصافي **${signed(-br.expenses)}**` : "",
    list(dNet < 0 ? "أصناف نقص ربحها" : "أصناف زاد ربحها", r.productProfit[dNet < 0 ? "down" : "up"]), list(dNet < 0 ? "أصناف زاد ربحها" : "أصناف نقص ربحها", r.productProfit[dNet < 0 ? "up" : "down"].slice(0, 2)),
    has(br.expenses) ? list("مصروفات زادت", r.expenses.up.slice(0, 3)) : "",
    Math.abs(dNet) < 0.005 ? "الخلاصة: لم يتغير الربح." : `**الخلاصة:** الربح ${up(dNet, "ارتفع", "انخفض")} بـ ${money(Math.abs(dNet))}${against ? `، وأكبر سبب هو **${against[0]}** (${signed(against[1])})` : ""}.`,
    uneven, "[تحليل المبيعات](/insights?tab=sales) · [تحليل المصروفات](/reports/expenses)"]);
}
