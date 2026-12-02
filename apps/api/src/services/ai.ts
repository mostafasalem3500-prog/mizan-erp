/**
 * AI accounting assistant (top plan). The model can look things up and PROPOSE a plan; it has no tool that posts.
 * A proposal is dry-run inside a rolled-back transaction (so the user sees the real journal entry), stored as
 * `pending`, and only the user's «تأكيد» (confirmPlan) executes it — with the user's own permissions.
 */
import { listContracts } from "./contracting";
import { listRequests } from "./purchasereq";
import { preview as fxPreview } from "./fxreval";
import { menuEngineering, setoffCandidates, foodCost } from "./round343";
import { salesBreakdown, insights, heatmap } from "./round347";
import { purchasePlan, kitchenPerformance } from "./round348";
import { dashboard as mfgDashboard, listOrders as mfgOrders, costByName } from "./manufacturing";
import { dashboard as rentalDashboard, listAssets as rentalAssets } from "./rentals";
import { dashboard as subDashboard } from "./subscriptions";
import { hrDashboard } from "./hrcore";
import { auditScan } from "./auditor";
import { cashForecast } from "./cashforecast";
import { whatIf, supplierScorecard, customersDue, staffForecast } from "./round373";
import { creditScorecard, yearEndForecast, basketAnalysis } from "./round374";
import { Db, db, tx } from "../db/pool";
import { AppError, bad, num, today, isDate, r2 } from "../lib/core";
import { can } from "../lib/auth";
import { COUNTRY, IS_EG, validPartnerTaxId } from "../lib/country";
import { createExpense } from "./expenses";
import { createPayment } from "./payments";
import { manualJournal } from "./misc";
import { nextCode } from "../routes/master";
import { systemPrompt, TOOLS } from "./aiRules";
import { subscriptionState } from "../lib/auth";
import { isDesktopLocal, currentDeviceId } from "../lib/desktopLicense";
import { mockLlm } from "./aiMock";
import { localAgent } from "./aiLocal";
import { executive } from "./insights";
import { integrity } from "./reports";
import { VAT_RATE, BASE_CURRENCY, CFG } from "../lib/country";
import { callGemini, isGeminiKey, geminiModelOf, verifyGeminiKey } from "./aiGemini";
import { financialAnalysis, comparePeriods, productInfo, vatPosition, hrSummary, explainChange } from "./aiAnalyst";
import { crmStatus, crmSettings } from "./crm";
import { incentiveStatus, myTargets } from "./incentives";
import { costStatus } from "./costing";
import { commissionBoard, repOfUser, repStatement } from "./salesreps";
import { verifyAssets, listAssets as fixedAssets } from "./assets";
import { dashboard as maintDashboard } from "./maintenance";
import { dashboard as fleetDashboard } from "./fleet";
import { dailyReport, todoList } from "./daily";
import { listCentres } from "./projects";
import { clearingView, estoreProfit, SOURCES as CLEARING_SOURCES } from "./clearing";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MODEL = () => process.env.AI_MODEL || "claude-sonnet-5-5";
const MAX_FILE = 5 * 1024 * 1024;
const FILE_MIME = /^(image\/(png|jpe?g|webp|gif)|application\/pdf|text\/plain|text\/csv)$/;
type Auth = { userId: string; userName: string; role: string | null; superAdmin: boolean };

// ─── access ────────────────────────────────────────────────────────────────
export function aiAccess(company: any, auth: { superAdmin: boolean }) {
  const mock = process.env.AI_MOCK === "1";
  // the establishment's own key comes first; then a server-wide one (Anthropic, or Google Gemini)
  const key = company?.ai?.apiKey || process.env.ANTHROPIC_API_KEY || process.env.GEMINI_API_KEY || (mock ? "mock" : null);
  const plans = (process.env.AI_PLANS || "ENTERPRISE").split(",").map((s) => s.trim());
  // open period: the assistant is available on every plan until the packages are arranged (AI_OPEN=0 restores the plan gate)
  const open = process.env.AI_OPEN !== "0";
  const trial = company?.plan === "TRIAL" && !open;
  const entitled = open || !!auth.superAdmin || plans.includes(company?.plan) || company?.ai?.addon === true || trial;
  return {
    // the built-in agent always works; `key` only unlocks the advanced model for what the agent cannot do
    entitled, trial: trial && !auth.superAdmin && company?.ai?.addon !== true, configured: true, advanced: !!key, key,
    keySource: company?.ai?.apiKey ? "company" : process.env.ANTHROPIC_API_KEY || process.env.GEMINI_API_KEY ? "server" : mock ? "mock" : null,
    provider: !key || key === "mock" ? null : isGeminiKey(key) ? "gemini" : "anthropic",
    open, plans, trialTurns: Number(process.env.AI_TRIAL_TURNS || 15), monthlyTurns: Number(process.env.AI_MONTHLY_TURNS || 600),
  };
}
const month = () => today().slice(0, 7);
async function usage(companyId: string) {
  const m = await db.maybe(`SELECT turns FROM ai_usage WHERE company_id=$1 AND month=$2`, [companyId, month()]);
  const all = await db.one(`SELECT COALESCE(SUM(turns),0)::int t FROM ai_usage WHERE company_id=$1`, [companyId]);
  return { month: Number(m?.turns || 0), total: Number(all.t) };
}
export async function aiStatus(company: any, auth: Auth) {
  const a = aiAccess(company, auth);
  const u = await usage(company.id);
  return {
    entitled: a.entitled, configured: true, advanced: a.advanced, keySource: a.keySource, trial: a.trial, open: a.open, plan: company.plan, plans: a.plans,
    used: a.trial ? u.total : u.month, limit: a.trial ? a.trialTurns : a.monthlyTurns, model: a.keySource === "mock" ? "mock" : a.provider === "gemini" ? geminiModelOf(a.key!) : MODEL(), provider: a.provider,
    hasCompanyKey: !!company?.ai?.apiKey,
  };
}
export async function saveAiKey(companyId: string, apiKey: string | null) {
  const gemini = !!apiKey && isGeminiKey(apiKey);
  if (apiKey && !gemini && !/^sk-ant-[A-Za-z0-9_\-]{20,}$/.test(apiKey)) throw bad("المفتاح غير معروف: مفتاح Google Gemini يبدأ بـ AIza، ومفتاح Anthropic يبدأ بـ sk-ant-");
  // a Gemini key is tried once before it is stored, so a wrong key is refused on the spot
  const check = gemini ? await verifyGeminiKey(apiKey!) : null;
  await db.exec(`UPDATE companies SET ai = CASE WHEN $2::text IS NULL THEN ai - 'apiKey' ELSE jsonb_set(ai, '{apiKey}', to_jsonb($2::text)) END WHERE id=$1`, [companyId, apiKey]);
  return { ok: true, provider: !apiKey ? null : gemini ? "gemini" : "anthropic", verified: check ? check.verified : null, model: check?.model || null, note: check?.note || null };
}

// ─── model call ────────────────────────────────────────────────────────────
async function callLlm(key: string, body: any): Promise<{ content: any[]; stop_reason: string; usage?: { input_tokens: number; output_tokens: number } }> {
  if (key === "mock") return mockLlm(body);
  if (isGeminiKey(key)) return callGemini(key, body);
  // fields kept for Gemini (thought signatures, call ids) are not part of this API
  body = { ...body, messages: body.messages.map((m: any) => ({ ...m, content: m.content.map((b: any) => { if (b.sig === undefined && b.gid === undefined) return b; const { sig, gid, ...rest } = b; return rest; }) })) };
  let res: Response;
  try {
    res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST", signal: AbortSignal.timeout(120000),
      headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
      body: JSON.stringify(body),
    });
  } catch (e: any) { throw new AppError(502, "تعذّر الاتصال بخدمة الذكاء الاصطناعي — تحقق من الإنترنت وحاول مجدداً", "AI_UNREACHABLE"); }
  if (!res.ok) {
    const j: any = await res.json().catch(() => ({}));
    const msg = j?.error?.message || res.statusText;
    if (res.status === 401) throw new AppError(502, "مفتاح الذكاء الاصطناعي غير صالح — راجع المفتاح في إعدادات المساعد", "AI_KEY");
    if (res.status === 429 || res.status === 529) throw new AppError(503, "خدمة الذكاء الاصطناعي مشغولة الآن — حاول بعد قليل", "AI_BUSY");
    throw new AppError(502, `خطأ من خدمة الذكاء الاصطناعي: ${msg}`, "AI_ERROR");
  }
  return (await res.json()) as any;
}

// ─── look-up tools ─────────────────────────────────────────────────────────
// nested replace() rather than translate(): also correct on a database that is not UTF8-encoded
const AR = (col: string) => `replace(replace(replace(replace(replace(lower(${col}),'أ','ا'),'إ','ا'),'آ','ا'),'ة','ه'),'ى','ي')`;
const arNorm = (s: string) => String(s || "").toLowerCase().replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").replace(/\s+/g, " ").trim();
async function searchPartners(t: Db, companyId: string, q: string, role?: string) {
  const n = arNorm(q); if (!n) return [];
  // whole phrase first, then every word (so «شركة المياه الوطنية» finds «المياه الوطنية»)
  const words = n.split(" ").filter((w) => w.length > 1 && !["شركه", "مؤسسه", "موسسه", "ال"].includes(w));
  const roleSql = role === "SUPPLIER" ? "AND is_supplier" : role === "CUSTOMER" ? "AND is_customer" : "";
  const run = (cond: string, params: any[]) => t.rows(`SELECT id, code, name, kind, vat_number, phone, city, is_supplier, is_customer, is_active FROM partners WHERE company_id=$1 AND code<>'WALKIN' ${roleSql} AND (${cond}) ORDER BY is_active DESC, name LIMIT 8`, [companyId, ...params]);
  let rows = await run(`${AR("name")} LIKE $2 OR vat_number = $3 OR phone LIKE $2 OR lower(COALESCE(name_en,'')) LIKE $2`, [`%${n}%`, q.replace(/\s/g, "")]);
  if (!rows.length && words.length) rows = await run(words.map((_, i) => `${AR("name")} LIKE $${i + 2}`).join(" AND "), words.map((w) => `%${w}%`));
  return rows;
}
/** Diagnostic sweep of the books: sub-ledger ↔ general-ledger ties, then the everyday things that go wrong, each with its fix. */
async function booksCheck(t: Db, C: string) {
  const ig = await integrity(t, C);
  const issues: { level: "danger" | "warn" | "info"; title: string; detail?: string; fix: string; link?: string }[] = [];
  const f = (v: any) => Number(v || 0).toLocaleString("en", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const one = (sql: string, params: any[] = [C]) => t.one(sql, params);
  const rows = (sql: string, params: any[] = [C]) => t.rows(sql, params);
  const drafts = await one(`SELECT COUNT(*) FILTER (WHERE direction='SALE')::int s, COUNT(*) FILTER (WHERE direction='PURCHASE')::int p, MIN(date) d FROM invoices WHERE company_id=$1 AND status='DRAFT' AND kind IN ('INVOICE','CREDIT_NOTE','DEBIT_NOTE') AND date < CURRENT_DATE - 2`);
  if (drafts.s + drafts.p) issues.push({ level: "warn", title: `${drafts.s + drafts.p} فاتورة مسودة لم تُرحَّل (مبيعات ${drafts.s}، مشتريات ${drafts.p})`, detail: `أقدمها بتاريخ ${String(drafts.d).slice(0, 10)}. المسودة لا تدخل الحسابات ولا المخزون ولا الإقرار.`, fix: "افتح كل مسودة: رحّلها إن كانت صحيحة أو احذفها.", link: drafts.s ? "/sales/invoices" : "/purchases/invoices" });
  const parked = await one(`SELECT COUNT(*) FILTER (WHERE status='SUBMITTED')::int s, COUNT(*) FILTER (WHERE status IN ('DRAFT','REJECTED'))::int d FROM journal_drafts WHERE company_id=$1`);
  if (parked.s + parked.d) issues.push({ level: parked.s ? "warn" : "info", title: `${parked.s + parked.d} قيد يدوي لم يُرحَّل (بانتظار الاعتماد ${parked.s}، مسودات ${parked.d})`, fix: "القيد غير المرحّل لا يظهر في الميزان. اعتمد ما هو صحيح وارفض أو احذف الباقي.", link: "/journal-approvals" });
  const openStmt = await one(`SELECT COUNT(*)::int c FROM bank_statement_lines WHERE company_id=$1 AND status='OPEN' AND date < CURRENT_DATE - 7`);
  if (openStmt.c) issues.push({ level: "info", title: `${openStmt.c} سطر في كشوف البنك لم يُطابَق منذ أكثر من أسبوع`, fix: "طابقها مع حركات الدفاتر، أو سجّل ما لم يُسجَّل منها (رسوم، فوائد) بزر «تسجيل» أو بقواعد التسوية.", link: "/bank" });
  const negCash = await rows(`SELECT a.code, a.name_ar, SUM(l.debit-l.credit) b FROM journal_lines l JOIN accounts a ON a.id=l.account_id JOIN journal_entries e ON e.id=l.entry_id WHERE a.company_id=$1 AND a.is_cash_bank AND e.status='POSTED' GROUP BY a.id HAVING SUM(l.debit-l.credit) < -0.01 ORDER BY 3`);
  for (const a of negCash) issues.push({ level: "danger", title: `رصيد «${a.nameAr}» دائن (سالب): ${f(a.b)}`, detail: "النقدية لا تكون سالبة فعلياً إلا لحساب بنكي مكشوف.", fix: "الأسباب المعتادة: مقبوضات لم تُسجَّل، مصروف أو سند صرف سُجّل مرتين أو على الحساب الخطأ، أو تحويل بين الصندوق والبنك لم يُقيَّد. راجع كشف الحساب وطابقه مع كشف البنك أو جرد الصندوق.", link: "/treasury" });
  const negStock = await one(`SELECT COUNT(*)::int c, (SELECT string_agg(n, '، ') FROM (SELECT p.name n FROM stock_balances b JOIN products p ON p.id=b.product_id WHERE b.company_id=$1 AND b.qty < -0.0001 ORDER BY b.qty LIMIT 4) x) names FROM stock_balances WHERE company_id=$1 AND qty < -0.0001`);
  if (negStock.c) issues.push({ level: "danger", title: `${negStock.c} صنف رصيده سالب في المخزون`, detail: negStock.names, fix: "بيع قبل تسجيل الشراء أو الرصيد الافتتاحي. سجّل فاتورة الشراء الناقصة أو حركة «رصيد افتتاحي/جرد» بالكمية الصحيحة، ثم راجع تكلفة الصنف.", link: "/inventory?tab=adj" });
  const crCust = await one(`SELECT COUNT(*)::int c, COALESCE(SUM(-b),0) v FROM (SELECT SUM(l.debit-l.credit) b FROM journal_lines l JOIN accounts a ON a.id=l.account_id JOIN journal_entries e ON e.id=l.entry_id WHERE l.company_id=$1 AND a.system_key='AR' AND e.status='POSTED' AND l.partner_id IS NOT NULL GROUP BY l.partner_id HAVING SUM(l.debit-l.credit) < -0.01) x`);
  if (crCust.c) issues.push({ level: "info", title: `${crCust.c} عميل له رصيد دائن (دفع أكثر مما عليه) بإجمالي ${f(crCust.v)}`, fix: "إن كانت دفعات مقدمة فهي صحيحة وتُخصَّص عند إصدار الفاتورة. وإن كانت تحصيلاً سُجّل مرتين أو على العميل الخطأ فاعكس السند.", link: "/reports/aging" });
  const unalloc = await one(`SELECT COUNT(*)::int c, COALESCE(SUM(amount-allocated),0) v FROM payments WHERE company_id=$1 AND status='POSTED' AND direction='IN' AND amount-allocated > 0.01 AND partner_id IS NOT NULL`);
  if (unalloc.c) issues.push({ level: "info", title: `${unalloc.c} سند قبض غير موزّع على فواتير بإجمالي ${f(unalloc.v)}`, fix: "افتح ملف العميل ووزّع الدفعة على فواتيره المفتوحة حتى تظهر أعمار الديون صحيحة.", link: "/receipts" });
  const noPartner = await one(`SELECT COUNT(*)::int c FROM journal_lines l JOIN accounts a ON a.id=l.account_id JOIN journal_entries e ON e.id=l.entry_id WHERE l.company_id=$1 AND a.system_key IN ('AR','AP') AND e.status='POSTED' AND l.partner_id IS NULL AND e.type NOT IN ('OPENING','CLOSING')`);
  if (noPartner.c) issues.push({ level: "warn", title: `${noPartner.c} سطر قيد على حساب العملاء/الموردين بلا تحديد الطرف`, fix: "هذه السطور تظهر في الأستاذ ولا تظهر في كشف أي عميل أو مورد، فيختلف الدفتر المساعد عن الأستاذ. اعكس القيد وأعد إدخاله مع اختيار الطرف في السطر.", link: "/journals" });
  const dup = await rows(`SELECT COALESCE(p.name, e.payee, e.supplier_vat) name, e.supplier_ref ref, COUNT(*)::int n FROM expenses e LEFT JOIN partners p ON p.id=e.partner_id WHERE e.company_id=$1 AND e.status='POSTED' AND COALESCE(e.supplier_ref,'')<>'' AND COALESCE(p.name, e.payee, e.supplier_vat) IS NOT NULL GROUP BY 1, 2 HAVING COUNT(*)>1 LIMIT 5`);
  for (const d of dup) issues.push({ level: "warn", title: `مصروف مكرر محتمل: فاتورة رقم ${d.ref} من ${d.name} مسجلة ${d.n} مرات`, fix: "إن كان تكراراً فألغِ المصروف الزائد من سجل المصروفات (يُعكس قيده تلقائياً).", link: "/expenses" });
  const openPrev = await one(`SELECT COUNT(*)::int c FROM periods p WHERE p.company_id=$1 AND p.status='OPEN' AND p.end_date < date_trunc('month', CURRENT_DATE) - interval '2 months' AND EXISTS (SELECT 1 FROM journal_entries e WHERE e.company_id=p.company_id AND e.status='POSTED' AND e.date BETWEEN p.start_date AND p.end_date)`);
  if (openPrev.c) issues.push({ level: "info", title: `${openPrev.c} فترة شهرية قديمة فيها قيود وما زالت مفتوحة`, fix: "اقفل الفترات التي راجعتها وقدّمت إقرارها حتى لا يُعدَّل فيها بالخطأ.", link: "/periods" });
  const failed = ig.checks.filter((c: any) => !c.ok);
  return { ok: ig.ok && !issues.some((i) => i.level === "danger"), checksTotal: ig.checks.length, checksPassed: ig.checks.length - failed.length, failed: failed.map((c: any) => ({ name: c.name, a: c.a, b: c.b, diff: r2(Number(c.a) - Number(c.b)) })), issues };
}

const perms = (auth: Auth | undefined, p: string) => !auth || auth.superAdmin || can(auth.role, p);
async function runTool(t: Db, company: any, name: string, input: any, auth?: Auth) {
  const C = company.id;
  if (name === "books_check") { if (!perms(auth, "reports.read")) return { error: "صلاحيتك لا تسمح بعرض التقارير" }; return booksCheck(t, C); }
  if (name === "journal_audit") { if (!perms(auth, "accounting.read")) return { error: "صلاحيتك لا تسمح بعرض القيود" }; const r = await auditScan(t, company, { from: isDate(input.from) ? input.from : undefined, to: isDate(input.to) ? input.to : undefined }); return { from: r.from, to: r.to, score: r.score, counts: r.counts, findings: r.findings.slice(0, 8).map((f: any) => ({ severity: f.severity, title: f.title, detail: f.detail, to: f.to })) }; }
  if (name === "cash_forecast") { if (!perms(auth, "accounting.read")) return { error: "صلاحيتك لا تسمح بعرض النقدية" }; const r = await cashForecast(t, company, { weeks: num(input.weeks) || 13 }); return { opening: r.opening, closing: r.closing, lowest: r.lowest, firstNegative: r.firstNegative, totals: r.totals, warnings: r.warnings, weeks: r.buckets.map((b: any) => ({ week: b.week, from: b.from, inflow: b.inflow, outflow: b.outflow, closing: b.closing })) }; }
  if (name === "clearing_status") {
    if (!perms(auth, "payments.read")) return { error: "صلاحيتك لا تسمح بعرض التسويات" };
    const out: any[] = [];
    for (const s of Object.keys(CLEARING_SOURCES)) {
      if (input.source && String(input.source).toUpperCase() !== s) continue;
      if (s !== "CARD" && !(await t.maybe(`SELECT 1 FROM salla_connections WHERE company_id=$1 AND platform=$2`, [C, s]))) continue;
      const v = await clearingView(t, company, s);
      out.push({ source: s, name: v.sourceAr, openTotal: v.openTotal, openCount: v.open.length, late: v.late, ledger: v.ledger, unexplained: v.unexplained, unmatched: v.unmatched.length, fees: v.totals.fees, feePct: v.totals.feePct, rule: v.rule, oldest: v.open.slice(0, 5).map((o: any) => ({ number: o.number, date: o.date, amount: o.open, age: o.age })) });
    }
    return { sources: out };
  }
  if (name === "estore_profit") {
    if (!perms(auth, "accounting.read")) return { error: "صلاحيتك لا تسمح بعرض الربحية" };
    if (CFG.code === "EG") return { error: "ربط المتاجر الإلكترونية غير متاح في هذه النسخة" };
    const r = await estoreProfit(t, company, { from: input.from, to: input.to, platform: input.platform });
    return { from: r.from, to: r.to, totals: r.totals, worst: [...r.orders].sort((a: any, b: any) => a.profit - b.profit).slice(0, 5), best: r.products.slice(0, 5) };
  }
  if (name === "sales_breakdown") {
    if (!perms(auth, "reports.read")) return { error: "صلاحيتك لا تسمح بعرض التقارير" };
    return salesBreakdown(t, C, { by: input.by, from: input.from, to: input.to, limit: num(input.limit) || 12 });
  }
  if (name === "smart_insights") {
    if (!perms(auth, "reports.read")) return { error: "صلاحيتك لا تسمح بعرض التقارير" };
    return insights(t, C);
  }
  if (name === "peak_hours") {
    if (!perms(auth, "reports.read")) return { error: "صلاحيتك لا تسمح بعرض التقارير" };
    const r = await heatmap(t, C, { days: num(input.days) || 28 });
    return { days: r.days, peak: r.peak, bestDay: r.bestDay, quietHour: r.quietHour, byDay: r.byDay, byHour: r.byHour.filter((h: any) => h.docs > 0), timed: r.timed, untimed: r.untimed };
  }
  if (name === "rental_status") {
    if (!perms(auth, "sales.read")) return { error: "صلاحيتك لا تسمح بعرض التأجير" };
    const d = await rentalDashboard(t, C);
    const assets = (await rentalAssets(t, C)).filter((a: any) => a.isActive).map((a: any) => ({ name: a.name, status: a.status, until: a.current?.endDate || null, customer: a.current?.number || null, next: a.nextBooking?.startDate || null }));
    return { ...d, overdue: d.overdue.map((c: any) => ({ number: c.number, customer: c.partnerName, assets: c.assets, lateDays: c.lateDays })), dueToday: d.dueToday.map((c: any) => ({ number: c.number, customer: c.partnerName, assets: c.assets })), startingSoon: d.startingSoon.map((c: any) => ({ number: c.number, customer: c.partnerName, from: c.startDate })), toSettle: d.toSettle.map((c: any) => ({ number: c.number, held: c.depositHeld })), assetsList: assets };
  }
  if (name === "hr_status") {
    if (!perms(auth, "hr.read")) return { error: "صلاحيتك لا تسمح بعرض الموارد البشرية" };
    const d = await hrDashboard(t, C);
    return { headcount: d.headcount, nationalization: d.nationalization, monthlyPayroll: d.monthlyPayroll, liabilities: d.liabilities, pending: d.pendingLeaves.map((l: any) => ({ name: l.employeeName, type: l.typeName, days: l.days, from: l.fromDate })), onLeave: d.onLeaveToday.map((l: any) => ({ name: l.employeeName, type: l.typeName, until: l.toDate })), expired: d.documents.expired.map((x: any) => ({ name: x.employeeName, doc: x.kindAr, days: -x.daysLeft })), soon: d.documents.soon.slice(0, 10).map((x: any) => ({ name: x.employeeName, doc: x.kindAr, days: x.daysLeft })), contracts: d.contractsEnding, probation: d.probationEnding, missing: d.missing };
  }
  if (name === "subscription_status") {
    if (!perms(auth, "sales.read")) return { error: "صلاحيتك لا تسمح بعرض الاشتراكات" };
    const d = await subDashboard(t, C);
    const pick = (l: any[]) => l.slice(0, 10).map((s: any) => ({ number: s.number, customer: s.partnerName, plan: s.planName, until: s.currentTo, due: s.due, trialEnd: s.trialEnd, ending: s.ending }));
    return { mrr: d.mrr, arr: d.arr, arpu: d.arpu, counts: d.counts, churn: d.churn, fresh: d.fresh, month: d.month, deferredLeft: d.deferredLeft, trend: d.trend, byPlan: d.byPlan, pastDue: pick(d.pastDue), renewSoon: pick(d.renewSoon), trialsEnding: pick(d.trialsEnding), paused: pick(d.paused) };
  }
  if (name === "manufacturing_status") {
    if (!perms(auth, "mfg.read")) return { error: "صلاحيتك لا تسمح بعرض التصنيع" };
    const d = await mfgDashboard(t, C);
    const open = (await mfgOrders(t, C, { status: "OPEN" })).slice(0, 12).map((o: any) => ({ number: o.number, product: o.productName, qty: o.qty, produced: o.producedQty, status: o.status, dueDate: o.dueDate, late: o.late, stage: o.currentStage, availability: o.availability, wip: o.wip }));
    return { counts: d.counts, wip: d.wip, month: d.month, late: d.late, shortages: d.shortages, open };
  }
  if (name === "manufacturing_cost") {
    if (!perms(auth, "mfg.read")) return { error: "صلاحيتك لا تسمح بعرض التصنيع" };
    return costByName(t, C, { query: input.product, qty: num(input.qty) || undefined });
  }
  if (name === "purchase_plan") {
    if (!perms(auth, "inventory.read")) return { error: "صلاحيتك لا تسمح بعرض المخزون" };
    const r = await purchasePlan(t, C, { cover: num(input.cover) || 7, lead: num(input.lead) || 2, onlyRecipe: input.onlyRecipe !== false });
    return { cover: r.cover, lead: r.lead, history: r.history, totals: r.totals, rows: r.rows.filter((x: any) => x.status === "critical" || x.status === "low").slice(0, 15).map((x: any) => ({ name: x.name, unit: x.unit, daily: x.daily, onHand: x.onHand, coverDays: x.coverDays, status: x.status, suggested: x.suggested, supplier: x.supplierName, isPrep: x.isPrep })), suppliers: r.suppliers.slice(0, 6) };
  }
  if (name === "kitchen_performance") {
    if (!perms(auth, "reports.read")) return { error: "صلاحيتك لا تسمح بعرض التقارير" };
    const r = await kitchenPerformance(t, C, { from: input.from, to: input.to, late: num(input.late) || 15 });
    return { from: r.from, to: r.to, lateMinutes: r.lateMinutes, totals: r.totals, byStation: r.byStation, slowItems: r.byItem.slice(0, 5) };
  }
  if (name === "food_cost") {
    if (!perms(auth, "reports.read")) return { error: "صلاحيتك لا تسمح بعرض التقارير" };
    const r = await foodCost(t, C, { from: input.from, to: input.to });
    return { from: r.from, to: r.to, target: r.target, totals: r.totals, dishes: r.dishes.slice(0, 10), worst: [...r.dishes].filter((d: any) => d.costPct !== null).sort((a: any, b: any) => b.costPct - a.costPct).slice(0, 3) };
  }
  if (name === "menu_engineering") {
    if (!perms(auth, "products.read")) return { error: "صلاحيتك لا تسمح بعرض الأصناف" };
    const r = await menuEngineering(t, C, { days: num(input.days) || 30 });
    return { days: r.days, counts: r.counts, totals: r.totals, rows: r.rows.slice(0, 15).map((x: any) => ({ name: x.name, cost: x.cost, salePrice: x.salePrice, marginPct: x.marginPct, soldQty: x.soldQty, profit: x.profit, klass: x.klass, advice: x.advice, canMake: x.canMake })) };
  }
  if (name === "setoff_candidates") {
    if (!perms(auth, "payments.read")) return { error: "صلاحيتك لا تسمح بعرض المقاصات" };
    const r = await setoffCandidates(t, C);
    return { rows: r.rows.slice(0, 10).map((x: any) => ({ name: x.name, receivable: x.receivable, payable: x.payable, max: x.max, net: x.net })) };
  }
  if (name === "stock_gaps") {
    if (!perms(auth, "inventory.read")) return { error: "صلاحيتك لا تسمح بعرض المخزون" };
    const rows = await t.rows(`SELECT p.name, p.sku, COALESCE(SUM(b.qty),0) qty, p.reorder_level FROM products p LEFT JOIN stock_balances b ON b.product_id=p.id WHERE p.company_id=$1 AND p.type='STOCK' AND p.is_active GROUP BY p.id HAVING COALESCE(SUM(b.qty),0) <= GREATEST(COALESCE(p.reorder_level,0),0) ORDER BY 3, 1 LIMIT 60`, [C]);
    return { negative: rows.filter((r: any) => Number(r.qty) < 0), out: rows.filter((r: any) => Number(r.qty) === 0), low: rows.filter((r: any) => Number(r.qty) > 0) };
  }
  // 3.69.0 — the relationship with customers, targets and incentives, commissions, assets, maintenance, fleet, item costs
  if (name === "crm_status") {
    if (!perms(auth, "sales.read")) return { error: "صلاحيتك لا تسمح بعرض علاقات العملاء" };
    // whoever does not read the reports sees only what is his, when the establishment says so
    const own = auth && !auth.superAdmin && !can(auth.role, "reports.read") && (await crmSettings(t, C)).ownOnly;
    return { ...(await crmStatus(t, C, own ? { repId: (await repOfUser(t, C, auth!.userId))?.id || null } : null)), own: !!own };
  }
  if (name === "incentive_status") { if (!perms(auth, "hr.read")) return { error: "صلاحيتك لا تسمح بعرض الحوافز — اسأل «كم هدفي؟» لترى ما يخصك" }; return incentiveStatus(t, C); }
  if (name === "my_targets") {
    if (!auth) return { linked: false, schemes: [], history: [] };
    const r: any = await myTargets(t, C, auth.userId);
    return { linked: r.linked, employee: r.employee || null, schemes: r.schemes.map((s: any) => ({ name: s.scheme.name, period: s.period.label, to: s.period.to, elapsedPct: s.elapsedPct, scorePct: s.line.scorePct, payPct: s.line.payPct, amount: s.line.amount, atFull: s.line.basis.amount, rank: s.line.rank, members: s.members,
      kpis: s.line.kpis.map((k: any) => ({ label: k.label, target: k.target, actual: k.actual, achievedPct: k.achievedPct, weight: k.weight })) })), history: r.history.slice(0, 6) };
  }
  if (name === "commission_status") {
    const to = isDate(input.to) ? input.to : today(), from = isDate(input.from) ? input.from : to.slice(0, 8) + "01";
    // a representative asks about his own commission («عمولتي»), or has no right to see the others'
    const mine = auth && (input.mine || !perms(auth, "reports.read")) && perms(auth, "sales.read") ? await repOfUser(t, C, auth.userId) : null;
    if (mine) {
      const s: any = await repStatement(t, C, mine.id, { from, to });
      return { from, to, mine: true, rows: [{ name: s.rep.name, team: s.rep.team, planName: s.commission.planName, basisName: s.commission.basisName, net: s.totals.net, collected: s.totals.collected, base: s.commission.base, commission: s.commission.amount, settled: s.commission.settled, targetPct: s.target.achievedPct }], totals: { net: s.totals.net, collected: s.totals.collected, commission: s.commission.amount } };
    }
    if (!perms(auth, "reports.read")) return { error: "مستخدمك غير مربوط بمندوب، وصلاحيتك لا تسمح بعرض عمولات المندوبين" };
    const b: any = await commissionBoard(t, C, { from, to });
    return { from, to, mine: false, rows: b.rows.filter((r: any) => r.isActive || r.net || r.commission).sort((x: any, y: any) => y.commission - x.commission).slice(0, 12).map((r: any) => ({ name: r.name, team: r.team, planName: r.planName, basisName: r.basisName, net: r.net, collected: r.collected, base: r.base, commission: r.commission, settled: r.settled, targetPct: r.targetPct })),
      totals: b.totals, unassigned: b.unassigned, payable: b.payable, reps: b.rows.length };
  }
  if (name === "asset_status") {
    if (!perms(auth, "assets.read")) return { error: "صلاحيتك لا تسمح بعرض الأصول الثابتة" };
    const v: any = await verifyAssets(t, C); const list: any[] = (await fixedAssets(t, C)).filter((a: any) => a.status !== "DISPOSED");
    const cats = new Map<string, { name: string; count: number; cost: number; nbv: number }>();
    for (const a of list) { const k = a.category || "غير مصنّف", g = cats.get(k) || { name: k, count: 0, cost: 0, nbv: 0 }; g.count++; g.cost = r2(g.cost + a.cost); g.nbv = r2(g.nbv + a.nbv); cats.set(k, g); }
    const behind = v.checks.find((c: any) => c.key === "behind");
    return { assets: v.assets, disposed: v.disposed, cost: v.cost, accumulated: v.accumulated, nbv: v.nbv, monthly: r2(list.reduce((s, a) => s + Number(a.monthly || 0), 0)), fullyDepreciated: list.filter((a) => a.status === "FULLY_DEPRECIATED").length,
      behind: { count: behind?.count || 0, sample: (behind?.sample || []).slice(0, 5) }, problems: v.checks.filter((c: any) => c.level === "bad").map((c: any) => ({ label: c.label, count: c.count })), ok: v.ok,
      byCategory: [...cats.values()].sort((a, b) => b.nbv - a.nbv).slice(0, 8), warranty: list.filter((a) => a.warrantyEnd && a.warrantyEnd >= today() && a.warrantyEnd <= new Date(Date.now() + 60 * 864e5).toISOString().slice(0, 10)).map((a) => ({ name: a.name, until: a.warrantyEnd })).slice(0, 5) };
  }
  if (name === "maintenance_status") {
    if (!perms(auth, "maint.read")) return { error: "صلاحيتك لا تسمح بعرض الصيانة" };
    const d: any = await maintDashboard(t, C, { from: isDate(input.from) ? input.from : undefined, to: isDate(input.to) ? input.to : undefined });
    return { from: d.from, to: d.to, kpis: d.kpis, open: d.openOrders.slice(0, 8).map((o: any) => ({ number: o.number, asset: o.assetName, title: o.title, type: o.typeAr, priority: o.priorityAr, urgent: o.priority === "URGENT" || o.priority === "HIGH", late: o.late, status: o.statusAr, dueDate: o.dueDate })),
      upcoming: d.upcoming.slice(0, 6).map((p: any) => ({ title: p.title, asset: p.assetName, state: p.state, leftDays: p.leftDays ?? null, nextDate: p.nextDueDate })), byAsset: d.byAsset.slice(0, 5), byCause: d.byCause.slice(0, 4) };
  }
  if (name === "fleet_status") {
    if (!perms(auth, "maint.read")) return { error: "صلاحيتك لا تسمح بعرض الأسطول" };
    const d: any = await fleetDashboard(t, C, { from: isDate(input.from) ? input.from : undefined, to: isDate(input.to) ? input.to : undefined });
    return { from: d.from, to: d.to, kpis: d.kpis, vehicles: d.vehicles.slice(0, 8).map((v: any) => ({ name: v.name, plate: v.plate, status: d.statuses[v.status] || v.status, total: v.total, fuel: v.fuel, maintenance: v.maintenance, distance: v.distance, costPerKm: v.costPerKm, per100: v.distance > 0 && v.liters > 0 ? r2((v.liters / v.distance) * 100) : null })),
      papers: d.papers.slice(0, 8).map((p: any) => ({ vehicle: p.vehicle, plate: p.plate, doc: p.kindAr, state: p.state, daysLeft: p.daysLeft })) };
  }
  // 3.70.0
  if (name === "contracts_status") {
    if (!perms(auth, "sales.read") && !perms(auth, "purchases.read")) return { error: "صلاحيتك لا تسمح بعرض العقود" };
    const l = await listContracts(t, C, {});
    const live = l.rows.filter((x: any) => ["ACTIVE", "COMPLETED"].includes(x.status));
    const drafts = (await t.one(`SELECT COUNT(*)::int c FROM proj_certificates WHERE company_id=$1 AND status='DRAFT'`, [C])).c;
    const soon = new Date(Date.now() + 33 * 864e5).toISOString().slice(0, 10);
    return { totals: l.totals, top: [...live].sort((a: any, b: any) => b.value - a.value).slice(0, 5), drafts, overdue: live.filter((x: any) => x.overdue).length,
      // 3.71.0: retention whose warranty ends within 30 days
      retentionDue: l.rows.filter((x: any) => x.retentionBalance > 0 && x.retentionDue && x.retentionDue <= soon).map((x: any) => ({ number: x.number, title: x.title, side: x.side, balance: x.retentionBalance, due: x.retentionDue })) };
  }
  if (name === "purchase_requests_status") {
    if (!perms(auth, "purchases.read")) return { error: "صلاحيتك لا تسمح بعرض طلبات الشراء" };
    const l = await listRequests(t, C, {});
    return { total: l.rows.length, counts: l.counts, waiting: l.rows.filter((x: any) => x.status === "SUBMITTED").slice(0, 6), rfq: l.rows.filter((x: any) => x.status === "RFQ").slice(0, 6) };
  }
  if (name === "fx_revaluation") {
    if (!perms(auth, "accounting.read")) return { error: "صلاحيتك لا تسمح بعرض إعادة تقييم العملات" };
    return fxPreview(t, C, isDate(input.date) ? input.date : today());
  }
  // 3.74.0: the customer credit scorecard, the year-end forecast, basket analysis
  if (name === "customer_credit") { if (!perms(auth, "sales.read")) return { error: "صلاحيتك لا تسمح بعرض المبيعات" }; return creditScorecard(t, C, {}); }
  if (name === "year_end_forecast") { if (!perms(auth, "reports.read")) return { error: "صلاحيتك لا تسمح بعرض التقارير" }; return yearEndForecast(t, C, { year: input?.year }); }
  if (name === "basket_analysis") { if (!perms(auth, "reports.read")) return { error: "صلاحيتك لا تسمح بعرض التقارير" }; return basketAnalysis(t, C, {}); }
  // 3.73.0: the decision simulator, the supplier scorecard, customers due to buy, the staff cost forecast
  if (name === "what_if") { if (!perms(auth, "reports.read")) return { error: "صلاحيتك لا تسمح بعرض التقارير" }; try { return await whatIf(t, C, {}, input || {}); } catch (e: any) { return { error: e.message }; } }
  if (name === "supplier_scorecard") { if (!perms(auth, "purchases.read")) return { error: "صلاحيتك لا تسمح بعرض المشتريات" }; return supplierScorecard(t, C, {}); }
  if (name === "customers_due") {
    if (!perms(auth, "sales.read")) return { error: "صلاحيتك لا تسمح بعرض المبيعات" };
    const q: any = {};
    if (auth && !auth.superAdmin && !can(auth.role, "reports.read")) { const rep = await t.maybe(`SELECT id FROM sales_reps WHERE company_id=$1 AND user_id=$2`, [C, auth.userId]); q.repId = rep ? rep.id : "00000000-0000-0000-0000-000000000000"; }
    return customersDue(t, C, q);
  }
  if (name === "staff_forecast") { if (!perms(auth, "hr.read")) return { error: "صلاحيتك لا تسمح بعرض بيانات الموظفين" }; return staffForecast(t, C, {}); }
  if (name === "item_costs") { if (!perms(auth, "reports.read")) return { error: "صلاحيتك لا تسمح بعرض التكاليف والهوامش" }; return costStatus(t, C); }
  if (name === "explain_change") { if (!perms(auth, "reports.read")) return { error: "صلاحيتك لا تسمح بعرض التقارير" }; return explainChange(t, C, input); }
  if (name === "business_query") {
    if (!perms(auth, "reports.read")) return { error: "صلاحيتك لا تسمح بعرض التقارير" };
    const to = isDate(input.to) ? input.to : today(); const from = isDate(input.from) ? input.from : to.slice(0, 8) + "01";
    const d: any = await executive(t, C, { from, to });
    return { metric: String(input.metric || "summary"), period: d.period, label: input.label || null, kpis: d.kpis, change: d.change, topProducts: d.topProducts.slice(0, 5).map((x: any) => ({ name: x.name, net: x.net, qty: x.qty, profit: x.profit })), topCustomers: d.topCustomers.slice(0, 5), topSuppliers: d.topSuppliers.slice(0, 5), expByAccount: (d.expByAccount || []).slice(0, 6),
      receivables: { total: d.receivables.total, overdue: d.receivables.overdue, top: d.receivables.top.slice(0, 6) }, payables: { total: d.payables.total, overdue: d.payables.overdue, top: d.payables.top.slice(0, 6) }, cash: d.cash, forecast: d.forecast,
      stock: { value: d.inventory.value, counts: d.inventory.counts, outOfStock: d.inventory.outOfStock.slice(0, 6).map((x: any) => x.name), belowReorder: d.inventory.belowReorder.slice(0, 6).map((x: any) => x.name) }, insights: d.insights.slice(0, 5) };
  }
  if (["financial_analysis", "compare_periods", "vat_position", "management_report"].includes(name)) {
    if (!perms(auth, "reports.read")) return { error: "صلاحيتك لا تسمح بعرض التقارير" };
    if (name === "financial_analysis") return financialAnalysis(t, C, input);
    if (name === "compare_periods") return comparePeriods(t, C, input);
    if (name === "vat_position") return vatPosition(t, C, input);
    const exec: any = await runTool(t, company, "business_query", { metric: "summary", from: input.from, to: input.to, label: input.label }, auth);
    const ck = await booksCheck(t, C);
    return { exec, analysis: await financialAnalysis(t, C, { from: exec.period.from, to: exec.period.to }), vat: await vatPosition(t, C, { from: exec.period.from, to: exec.period.to }),
      check: { total: ck.checksTotal, passed: ck.checksPassed, failed: ck.failed.length, issues: ck.issues.length, danger: ck.issues.filter((i) => i.level === "danger").length } };
  }
  if (name === "product_info") { if (!perms(auth, "products.read")) return { error: "صلاحيتك لا تسمح بعرض الأصناف" }; return productInfo(t, C, input); }
  if (name === "daily_brief") {
    if (!perms(auth, "reports.read")) return { error: "صلاحيتك لا تسمح بعرض التقارير" };
    const d = isDate(input.date) ? input.date : today();
    return { ...(await dailyReport(t, C, d)), todo: d === today() ? await todoList(t, C) : [], isToday: d === today() };
  }
  if (name === "project_report") {
    if (!perms(auth, "reports.read")) return { error: "صلاحيتك لا تسمح بعرض التقارير" };
    const to = isDate(input.to) ? input.to : today(); const from = isDate(input.from) ? input.from : to.slice(0, 4) + "-01-01";
    const all: any = await listCentres(t, C, { from, to }); const rows: any[] = all.rows || all;
    const q = String(input.query || "").trim(); const nq = (x: string) => x.replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").toLowerCase();
    const hit = q ? rows.filter((r) => nq(r.name).includes(nq(q)) || nq(r.code || "").includes(nq(q))) : rows;
    const pickF = (r: any) => ({ code: r.code, name: r.name, kind: r.kind, status: r.status, customer: r.partnerName || null, revenue: Number(r.revenue || 0), cost: Number(r.cost || 0), profit: Number(r.profit || 0), contractValue: Number(r.contractValue || 0), budget: Number(r.budget || 0) });
    return { from, to, query: q || null, notFound: !!q && !hit.length, rows: (hit.length ? hit : rows).map(pickF) };
  }
  if (name === "hr_summary") { if (!perms(auth, "accounting.read")) return { error: "صلاحيتك لا تسمح بعرض الرواتب" }; return hrSummary(t, C); }
  if (name === "partner_balance") {
    if (!perms(auth, "partners.read")) return { error: "صلاحيتك لا تسمح بعرض العملاء والموردين" };
    const found = await searchPartners(t, C, String(input.query || ""), input.role);
    if (!found.length) return { found: 0 };
    if (found.length > 1 && !found.some((f: any) => arNorm(f.name) === arNorm(input.query))) return { found: found.length, candidates: found.slice(0, 6).map((f: any) => f.name) };
    const pt = found.find((f: any) => arNorm(f.name) === arNorm(input.query)) || found[0];
    const full = await t.one(`SELECT is_customer, is_supplier, credit_limit FROM partners WHERE id=$1`, [pt.id]);
    const b = await t.one(`SELECT COALESCE(SUM(CASE WHEN a.system_key='AR' THEN l.debit-l.credit END),0) ar, COALESCE(SUM(CASE WHEN a.system_key='AP' THEN l.credit-l.debit END),0) ap FROM journal_lines l JOIN accounts a ON a.id=l.account_id JOIN journal_entries e ON e.id=l.entry_id WHERE l.company_id=$1 AND l.partner_id=$2 AND a.system_key IN ('AR','AP') AND e.status='POSTED'`, [C, pt.id]);
    const open = await t.rows(`SELECT number, direction, date, COALESCE(due_date, date) due, total-amount_paid rest FROM invoices WHERE company_id=$1 AND partner_id=$2 AND status='POSTED' AND kind IN ('INVOICE','DEBIT_NOTE') AND total-amount_paid > 0.01 ORDER BY COALESCE(due_date, date) LIMIT 8`, [C, pt.id]);
    const cnt = await t.one(`SELECT COUNT(*)::int n, COALESCE(SUM(total-amount_paid),0) v, COALESCE(SUM(total-amount_paid) FILTER (WHERE COALESCE(due_date, date) < CURRENT_DATE),0) overdue FROM invoices WHERE company_id=$1 AND partner_id=$2 AND status='POSTED' AND kind IN ('INVOICE','DEBIT_NOTE') AND total-amount_paid > 0.01`, [C, pt.id]);
    return { found: 1, id: pt.id, name: pt.name, isCustomer: full.isCustomer, isSupplier: full.isSupplier, receivable: r2(b.ar), payable: r2(b.ap), creditLimit: Number(full.creditLimit || 0), netting: ((await t.one(`SELECT COALESCE(accounting->>'creditNetting','NET') m FROM companies WHERE id=$1`, [C])).m !== "GROSS"), openCount: cnt.n, openTotal: r2(cnt.v), overdue: r2(cnt.overdue), open: open.map((o: any) => ({ number: o.number, due: String(o.due).slice(0, 10), rest: r2(o.rest) })) };
  }
  if (name === "search_partners") {
    const rows = await searchPartners(t, C, String(input.query || ""), input.role);
    return rows.length ? { found: rows.length, partners: rows } : { found: 0, note: "لا يوجد طرف مطابق — إن كان مطلوباً فأضف create_partner في الخطة" };
  }
  if (name === "search_accounts") {
    const n = arNorm(input.query);
    const rows = await t.rows(`SELECT id, code, name_ar, type, is_cash_bank FROM accounts WHERE company_id=$1 AND NOT is_group AND is_active AND (${AR("name_ar")} LIKE $2 OR code LIKE $3) ${input.type ? "AND type=$4" : ""} ORDER BY code LIMIT 15`, [C, `%${n}%`, `${n}%`, ...(input.type ? [input.type] : [])]);
    return { found: rows.length, accounts: rows };
  }
  if (name === "account_balance") {
    if (!UUID.test(input.accountId || "")) return { error: "accountId غير صحيح" };
    const a = await t.maybe(`SELECT code, name_ar FROM accounts WHERE id=$1 AND company_id=$2`, [input.accountId, C]);
    if (!a) return { error: "الحساب غير موجود" };
    const to = isDate(input.to) ? input.to : today();
    const b = await t.one(`SELECT COALESCE(SUM(l.debit-l.credit),0) b FROM journal_lines l JOIN journal_entries e ON e.id=l.entry_id WHERE l.account_id=$1 AND e.status='POSTED' AND e.date <= $2`, [input.accountId, to]);
    return { account: `${a.code} ${a.nameAr}`, to, balance: Number(b.b), side: Number(b.b) >= 0 ? "مدين" : "دائن" };
  }
  if (name === "get_entry") {
    const q = String(input.number || "").trim(); if (!q) return { error: "رقم القيد مطلوب" };
    const e = await t.maybe(`SELECT * FROM journal_entries WHERE company_id=$1 AND (number ILIKE $2 OR reference ILIKE $2 OR memo ILIKE $3) ORDER BY (number ILIKE $2) DESC, date DESC LIMIT 1`, [C, q, `%${q}%`]);
    if (!e) return { error: "لم يُعثر على قيد بهذا الرقم" };
    return { number: e.number, date: e.date, type: e.type, status: e.status, memo: e.memo, reference: e.reference, lines: await entryLines(t, e.id) };
  }
  return { error: "أداة غير معروفة" };
}
const entryLines = (t: Db, entryId: string) =>
  t.rows(`SELECT a.code, a.name_ar account, l.debit, l.credit, p.name partner, l.description FROM journal_lines l JOIN accounts a ON a.id=l.account_id LEFT JOIN partners p ON p.id=l.partner_id WHERE l.entry_id=$1 ORDER BY l.sort, l.credit, l.id`, [entryId])
    .then((ls) => ls.map((l: any) => ({ ...l, debit: Number(l.debit), credit: Number(l.credit) })));

// ─── the plan: validate / preview / execute ───────────────────────────────
class Rollback extends Error { constructor(public data: any) { super("rollback"); } }
const PERM: Record<string, string> = { create_partner: "partners.write", expense: "expenses.write", journal: "accounting.write", payment: "payments.write" };
const TYPE_AR: Record<string, string> = { create_partner: "إنشاء طرف", expense: "مصروف", journal: "قيد يومية", payment: "سند" };

async function executePlan(t: Db, company: any, auth: Auth, actions: any[], dry: boolean) {
  const C = company.id, U = auth.userName;
  if (!Array.isArray(actions) || !actions.length) throw bad("الخطة فارغة");
  if (actions.length > 12) throw bad("الخطة تتجاوز 12 إجراءً — قسّمها");
  const refs: Record<string, string> = {};
  const out: any[] = [];
  const partnerOf = async (a: any, required: boolean) => {
    const id = a.partnerId || (a.partnerRef ? refs[a.partnerRef] : null);
    if (!id) { if (required) throw bad("حدد الطرف (partnerId أو partnerRef)"); return null; }
    if (!UUID.test(id)) throw bad("معرّف الطرف غير صحيح — استخدم id من search_partners أو partnerRef");
    return t.one(`SELECT id, name, vat_number FROM partners WHERE id=$1 AND company_id=$2`, [id, C], "الطرف غير موجود");
  };
  const acc = async (id: any, what: string) => {
    if (!UUID.test(String(id || ""))) throw bad(`${what}: معرّف الحساب غير صحيح — استخدم id من دليل الحسابات`);
    return t.one(`SELECT id, code, name_ar, type, is_cash_bank FROM accounts WHERE id=$1 AND company_id=$2 AND NOT is_group`, [id, C], `${what}: الحساب غير موجود`);
  };
  for (const [i, a] of actions.entries()) {
    const perm = PERM[a?.type];
    if (!perm) throw bad(`الإجراء ${i + 1}: نوع غير مدعوم`);
    if (!auth.superAdmin && !can(auth.role, perm)) throw new AppError(403, `صلاحيات المستخدم لا تسمح بـ «${TYPE_AR[a.type]}»`, "FORBIDDEN");
    const date = a.date || today();
    if (a.type !== "create_partner" && !isDate(date)) throw bad(`الإجراء ${i + 1}: التاريخ غير صحيح`);
    if (a.type === "create_partner") {
      const name = String(a.name || "").trim();
      if (!name) throw bad("اسم الطرف مطلوب");
      const vat = a.vatNumber ? String(a.vatNumber).replace(/\s/g, "") : null;
      if (vat && !validPartnerTaxId(vat)) throw bad(`الرقم الضريبي «${vat}» غير صحيح — اتركه فارغاً إن لم يكن مؤكداً`);
      const supplier = a.role !== "CUSTOMER";
      // never duplicate: same VAT number, or the same name
      const dup = await t.maybe(`SELECT id, name, code FROM partners WHERE company_id=$1 AND (($2::text IS NOT NULL AND vat_number=$2) OR ${AR("name")} = $3) LIMIT 1`, [C, vat, arNorm(name)]);
      if (dup) {
        if (supplier) await t.exec(`UPDATE partners SET is_supplier=true WHERE id=$1 AND NOT is_supplier`, [dup.id]); else await t.exec(`UPDATE partners SET is_customer=true WHERE id=$1 AND NOT is_customer`, [dup.id]);
        if (a.ref) refs[a.ref] = dup.id;
        out.push({ type: a.type, existing: true, id: dup.id, title: `${supplier ? "المورد" : "العميل"} «${dup.name}» موجود مسبقاً (${dup.code}) — سيُستخدم كما هو` });
        continue;
      }
      const code = dry ? `TMP-${Math.random().toString(36).slice(2, 8)}` : await nextCode(C, supplier ? "S" : "C");
      const p = await t.insert("partners", { companyId: C, code, name, kind: a.kind === "INDIVIDUAL" ? "INDIVIDUAL" : "COMPANY", isSupplier: supplier, isCustomer: !supplier, vatNumber: vat, crNumber: a.crNumber || null, phone: a.phone || null, city: a.city || null, country: COUNTRY, notes: "أُنشئ بواسطة المساعد الذكي" });
      if (a.ref) refs[a.ref] = p.id;
      out.push({ type: a.type, id: p.id, link: `/${supplier ? "suppliers" : "customers"}/${p.id}`, title: `إنشاء ${supplier ? "مورد" : "عميل"} جديد: ${name}${vat ? ` — الرقم الضريبي ${vat}` : ""}`, number: dry ? null : code });
    } else if (a.type === "expense") {
      const account = await acc(a.accountId, "حساب المصروف");
      const pay = a.payAccountId ? await acc(a.payAccountId, "حساب السداد") : null;
      const partner = await partnerOf(a, !pay);
      const e = await createExpense(t, C, U, { date, accountId: account.id, payee: a.payee || partner?.name || null, partnerId: partner?.id || null, supplierVat: a.supplierVat || partner?.vatNumber || null, supplierRef: a.supplierRef || null, description: String(a.description || "").trim() || "مصروف", amount: num(a.amount), amountIncludesVat: !!a.amountIncludesVat, taxCode: a.taxCode || "S", payAccountId: pay?.id || null });
      out.push({ type: a.type, id: e.id, entity: "expense", link: "/expenses", number: dry ? null : e.number, title: `مصروف: ${e.description} — ${account.nameAr}${partner ? ` — ${partner.name}` : ""} — ${pay ? `مدفوع من ${pay.nameAr}` : "آجل على المورد"}`, date, net: Number(e.amount), vat: Number(e.vatAmount), total: Number(e.total), lines: await entryLines(t, e.journalId) });
    } else if (a.type === "journal") {
      const ls = Array.isArray(a.lines) ? a.lines : [];
      if (ls.length < 2) throw bad("القيد يحتاج سطرين على الأقل");
      const lines: any[] = [];
      for (const l of ls) { await acc(l.accountId, "سطر القيد"); const p = l.partnerId || l.partnerRef ? await partnerOf(l, true) : null; lines.push({ accountId: l.accountId, debit: r2(num(l.debit)), credit: r2(num(l.credit)), partnerId: p?.id || null, description: l.description || null }); }
      const dr = r2(lines.reduce((x, l) => x + l.debit, 0)), cr = r2(lines.reduce((x, l) => x + l.credit, 0));
      if (dr !== cr || !dr) throw bad(`القيد غير متوازن: مدين ${dr} ≠ دائن ${cr}`);
      const e: any = await manualJournal(t, C, U, { date, memo: a.memo || a.description || "قيد يومية", reference: a.reference || undefined, lines });
      out.push({ type: a.type, id: e.id, entity: "journal", link: `/journals/${e.id}`, number: dry ? null : e.number, title: `قيد يومية: ${a.memo || a.description || ""}`, date, total: dr, lines: await entryLines(t, e.id) });
    } else if (a.type === "payment") {
      const account = await acc(a.accountId, "حساب الصندوق/البنك");
      if (!account.isCashBank) throw bad("السند يحتاج حساب صندوق أو بنك");
      const partner = await partnerOf(a, true);
      const dir = a.direction === "IN" ? "IN" : "OUT";
      const pmt: any = await createPayment(t, C, U, { direction: dir, partnerId: partner!.id, date, amount: num(a.amount), method: a.method || "CASH", accountId: account.id, reference: a.reference || null, notes: a.notes || a.description || null });
      out.push({ type: a.type, id: pmt.id, entity: "payment", link: dir === "IN" ? "/receipts" : "/vouchers", number: dry ? null : pmt.number, title: `${dir === "IN" ? "سند قبض من" : "سند صرف إلى"} ${partner!.name} — ${account.nameAr}`, date, total: Number(pmt.amount), lines: pmt.journalId ? await entryLines(t, pmt.journalId) : [] });
    }
  }
  return out;
}

/** Runs the plan and rolls everything back: returns exactly what would be posted, or throws the validation error. */
async function previewPlan(company: any, auth: Auth, actions: any[]) {
  try { await tx(async (t) => { throw new Rollback(await executePlan(t, company, auth, actions, true)); }); } catch (e: any) { if (e instanceof Rollback) return e.data as any[]; throw e; }
  return [];
}

// ─── conversations ─────────────────────────────────────────────────────────
function pushUser(messages: any[], blocks: any[]) {
  const last = messages[messages.length - 1];
  if (last?.role === "user") last.content = [...(Array.isArray(last.content) ? last.content : [{ type: "text", text: String(last.content) }]), ...blocks];
  else messages.push({ role: "user", content: blocks });
}
/** Model history → API messages: only the newest attachments are sent as files, older ones become a note. */
async function hydrate(companyId: string, messages: any[]) {
  let start = Math.max(0, messages.length - 40);
  while (start > 0 && !(messages[start].role === "user" && messages[start].content.some((b: any) => b.type === "text" || b.type === "file_ref") && !messages[start].content.some((b: any) => b.type === "tool_result"))) start--;
  const slice = messages.slice(start);
  let lastFiles = -1;
  slice.forEach((m, i) => { if (m.role === "user" && m.content.some((b: any) => b.type === "file_ref")) lastFiles = i; });
  const out: any[] = [];
  for (const [i, m] of slice.entries()) {
    const content: any[] = [];
    for (const b of m.content) {
      if (b.type !== "file_ref") { content.push(b); continue; }
      const f = i === lastFiles ? await db.maybe(`SELECT name, mime, data FROM attachments WHERE id=$1 AND company_id=$2`, [b.id, companyId]) : null;
      if (!f) content.push({ type: "text", text: `[مرفق سابق: ${b.name}]` });
      else if (f.mime.startsWith("image/")) content.push({ type: "image", source: { type: "base64", media_type: f.mime === "image/jpg" ? "image/jpeg" : f.mime, data: f.data.toString("base64") } });
      else if (f.mime === "application/pdf") content.push({ type: "document", source: { type: "base64", media_type: "application/pdf", data: f.data.toString("base64") } });
      else content.push({ type: "text", text: `[ملف ${f.name}]\n${f.data.toString("utf8").slice(0, 20000)}` });
    }
    out.push({ role: m.role, content });
  }
  return out;
}

export async function listConversations(companyId: string, userId: string) {
  return db.rows(`SELECT id, title, updated_at, (pending IS NOT NULL) has_pending FROM ai_conversations WHERE company_id=$1 AND user_id=$2 ORDER BY updated_at DESC LIMIT 50`, [companyId, userId]);
}
export async function getConversation(companyId: string, userId: string, id: string) {
  if (!UUID.test(id)) throw new AppError(404, "المحادثة غير موجودة", "NOT_FOUND");
  const c = await db.one(`SELECT id, title, view, pending, updated_at FROM ai_conversations WHERE id=$1 AND company_id=$2 AND user_id=$3`, [id, companyId, userId], "المحادثة غير موجودة");
  return c;
}
export async function deleteConversation(companyId: string, userId: string, id: string) {
  if (!UUID.test(id)) return;
  await db.exec(`DELETE FROM attachments WHERE company_id=$1 AND entity='ai' AND entity_id=$2`, [companyId, id]);
  await db.exec(`DELETE FROM ai_conversations WHERE id=$1 AND company_id=$2 AND user_id=$3`, [id, companyId, userId]);
}
const save = (c: any) => db.exec(`UPDATE ai_conversations SET title=$2, messages=$3::jsonb, view=$4::jsonb, pending=$5::jsonb, user_turns=$6, tokens_in=$7, tokens_out=$8, updated_at=now() WHERE id=$1`,
  [c.id, c.title, JSON.stringify(c.messages), JSON.stringify(c.view), c.pending ? JSON.stringify(c.pending) : null, c.userTurns, c.tokensIn, c.tokensOut]);

export async function chat(company: any, auth: Auth, input: { conversationId?: string; text?: string; engine?: string; lang?: string; files?: { name: string; mime: string; data: string; qr?: any }[] }) {
  const a = aiAccess(company, auth);
  if (!a.entitled) throw new AppError(402, "المساعد الذكي متاح في الباقة الأعلى (المؤسسات) — رقِّ اشتراكك لتفعيله", "AI_PLAN");
  const u = await usage(company.id);
  // limits apply to the advanced model only; the built-in agent is unmetered
  const advancedLeft = a.advanced && (a.trial ? u.total < a.trialTurns : u.month < a.monthlyTurns);
  const text = String(input.text || "").trim().slice(0, 6000);
  const files = (input.files || []).slice(0, 5);
  const wantAdvanced = input.engine === "advanced";
  if (wantAdvanced && !a.advanced) throw new AppError(400, "النموذج المتقدم غير مفعّل: أضف مفتاح API من إعدادات المساعد", "AI_NOT_CONFIGURED");
  if (wantAdvanced && !advancedLeft) throw new AppError(a.trial ? 402 : 429, a.trial ? `انتهت رسائل تجربة النموذج المتقدم (${a.trialTurns}) — المساعد المدمج ما زال متاحاً` : "بلغت الحد الشهري لرسائل النموذج المتقدم — المساعد المدمج ما زال متاحاً", a.trial ? "AI_PLAN" : "AI_LIMIT");
  if (!text && !files.length) throw bad("اكتب رسالة أو أرفق ملفاً");

  // validate the files before anything is stored
  const ready: { name: string; mime: string; buf: Buffer; qr: any }[] = [];
  for (const f of files) {
    const mime = String(f.mime || "").toLowerCase();
    if (!FILE_MIME.test(mime)) throw bad(`«${f.name}»: المساعد يقرأ الصور وملفات PDF والنص/CSV فقط`);
    const m = String(f.data || "").match(/^(?:data:[^;]+;base64,)?([A-Za-z0-9+/=\s]+)$/);
    const buf = m ? Buffer.from(m[1], "base64") : Buffer.alloc(0);
    if (!buf.length) throw bad(`«${f.name}»: ملف فارغ أو غير صالح`);
    if (buf.length > MAX_FILE) throw bad(`«${f.name}»: الحد الأقصى للمرفق 5 ميجابايت`);
    // the browser reads the ZATCA QR on a tax-invoice image (seller, VAT number, time, total, VAT): pass it on as text
    const q = f.qr && typeof f.qr === "object" ? { seller: String(f.qr.seller || "").slice(0, 120), vat: String(f.qr.vat || "").replace(/\D/g, "").slice(0, 15), date: /^\d{4}-\d{2}-\d{2}/.test(String(f.qr.date || "")) ? String(f.qr.date).slice(0, 10) : "", total: num(f.qr.total), vatAmount: num(f.qr.vatAmount) } : null;
    ready.push({ name: String(f.name || "مرفق").slice(0, 160), mime, buf, qr: q && q.total > 0 ? q : null });
  }

  let c: any = input.conversationId
    ? await db.one(`SELECT * FROM ai_conversations WHERE id=$1 AND company_id=$2 AND user_id=$3`, [UUID.test(input.conversationId) ? input.conversationId : "00000000-0000-0000-0000-000000000000", company.id, auth.userId], "المحادثة غير موجودة")
    : await db.insert("ai_conversations", { companyId: company.id, userId: auth.userId, userName: auth.userName, title: (text || files[0]?.name || "محادثة").slice(0, 60) });
  c.messages = c.messages || []; c.view = c.view || []; c.tokensIn = Number(c.tokensIn || 0); c.tokensOut = Number(c.tokensOut || 0);

  const blocks: any[] = [], viewFiles: any[] = [];
  for (const f of ready) {
    const row = await db.one(`INSERT INTO attachments (company_id, entity, entity_id, name, mime, size, data, created_by) VALUES ($1,'ai',$2,$3,$4,$5,$6,$7) RETURNING id`, [company.id, c.id, f.name, f.mime, f.buf.length, f.buf, auth.userName]);
    blocks.push({ type: "file_ref", id: row.id, name: f.name, mime: f.mime });
    if (f.qr) blocks.push({ type: "text", text: `[QR]${JSON.stringify(f.qr)}` });
    viewFiles.push({ id: row.id, name: f.name, mime: f.mime, qr: !!f.qr });
  }
  if (c.pending) { // a new message instead of confirming: the old plan is dropped
    c.pending = null;
    c.view.forEach((v: any) => { if (v.plan && v.plan.status === "pending") v.plan.status = "superseded"; });
    blocks.push({ type: "text", text: "[النظام] لم يؤكد المستخدم الخطة السابقة؛ أُلغيت. رسالته الجديدة:" });
  }
  blocks.push({ type: "text", text: text || "حلّل المرفق واقترح القيد المناسب." });
  pushUser(c.messages, blocks);
  c.view.push({ role: "user", text, files: viewFiles, at: new Date().toISOString() });

  const accounts = await db.rows(`SELECT id, code, name_ar, type, system_key FROM accounts WHERE company_id=$1 AND NOT is_group AND is_active ORDER BY code LIMIT 400`, [company.id]);
  const cash = await db.rows(`SELECT id, code, name_ar, system_key FROM accounts WHERE company_id=$1 AND is_cash_bank AND NOT is_group AND is_active ORDER BY code`, [company.id]);
  // the English interface: the advanced model answers in English (the built-in agent answers in Arabic)
  const english = input.lang === "en" ? "\n\nThe user's interface is in English: write your replies in English. Account names and document numbers may stay as they are in the books." : "";
  const system = [{ type: "text", text: systemPrompt({ company, accounts, cash, today: today(), userName: auth.userName, role: auth.role || "" }) + english, cache_control: { type: "ephemeral" } }];

  const lctx = { accounts, cash, today: today(), vatRate: VAT_RATE, currency: CFG.currencySymbol || BASE_CURRENCY, subscription: { ...subscriptionState(company), plan: company.plan, maxUsers: company.maxUsers, desktop: isDesktopLocal(), device: currentDeviceId() } };
  // who answers: the built-in agent first; the advanced model when asked for, when it already leads this exchange,
  // or when the agent says the request is beyond it (and a key exists)
  const lastA = [...c.view].reverse().find((v: any) => v.role !== "user");
  let engine: "local" | "advanced" = wantAdvanced || (advancedLeft && lastA?.role === "assistant" && lastA.engine === "advanced" && !/^\s*$/.test(text)) ? "advanced" : "local";
  // an attachment the built-in agent cannot read (no QR found by the browser) goes to the advanced model when there is one
  if (advancedLeft && ready.some((f) => !f.qr)) engine = "advanced";
  let reply = "", plan: any = null, dIn = 0, dOut = 0, suggest: string[] | undefined;
  try {
    for (let step = 0; step < 8; step++) {
      const hist = await hydrate(company.id, c.messages);
      let r: any = engine === "local" ? await localAgent({ messages: hist }, lctx) : null;
      if (r?.escalate) {
        if (advancedLeft && step === 0) { engine = "advanced"; r = null; }
        else if (r.escalate === "complex") r.content = [{ type: "text", text: "هذا طلب مركّب (عدة خطوات أو توزيع أو تحليل) يتجاوز ما أعالجه بالقواعد المدمجة. قسّمه إلى عمليات بسيطة أسجّلها واحدة واحدة، أو فعّل النموذج المتقدم بمفتاح API من إعدادات المساعد ليتولاه كاملاً." }];
        else if (!r.content.length) r.content = [{ type: "text", text: r.escalate === "attachment"
          ? "لم أجد في المرفق رمز QR ضريبياً أستطيع قراءته. المساعد المدمج يقرأ رمز QR في صور الفواتير الضريبية فقط؛ قراءة نص الفاتورة أو ملفات PDF تحتاج النموذج المتقدم" + (a.advanced ? " (بلغت حدّه الآن)." : " (يُفعَّل بمفتاح API من إعدادات المساعد).") + "\nاكتب لي بيانات الفاتورة: النوع، المبلغ وهل هو شامل الضريبة، المورد، وطريقة السداد."
          : "لم أفهم المطلوب تماماً. جرّب صيغة مثل:\n- «فاتورة كهرباء 460 ريال شامل الضريبة من المورد … من البنك»\n- «سددنا للمورد … 5,000 من البنك»\n- «إيداع نقدي في البنك 10,000»\n- «اشرح القيد JV-2026-00012» أو «كيف أعالج المصروفات المدفوعة مقدماً؟»" + (a.advanced ? "" : "\nالعمليات المركّبة يتولاها النموذج المتقدم عند تفعيله بمفتاح API.") }];
      }
      if (!r) r = await callLlm(a.key!, { model: MODEL(), max_tokens: 2500, system, tools: TOOLS, messages: hist });
      dIn += r.usage?.input_tokens || 0; dOut += r.usage?.output_tokens || 0;
      suggest = Array.isArray(r.suggest) ? r.suggest : undefined;
      c.messages.push({ role: "assistant", content: r.content });
      const txt = r.content.filter((b: any) => b.type === "text").map((b: any) => b.text).join("\n").trim();
      if (txt) reply = reply ? `${reply}\n\n${txt}` : txt;
      const uses = r.content.filter((b: any) => b.type === "tool_use");
      if (r.stop_reason !== "tool_use" || !uses.length) break;
      const results: any[] = [];
      for (const tu of uses) {
        let result: any, isErr = false;
        try {
          if (tu.name === "propose") {
            const preview = await previewPlan(company, auth, tu.input?.actions);
            plan = { status: "pending", summary: String(tu.input?.summary || ""), actions: tu.input.actions, preview };
            result = { ok: true, note: "عُرضت الخطة على المستخدم مع القيود الفعلية وهي بانتظار تأكيده. لا تكرر تفاصيل القيد؛ اكتب شرحاً موجزاً فقط.", preview: preview.map((p) => ({ title: p.title, total: p.total, vat: p.vat })) };
          } else result = await runTool(db, company, tu.name, tu.input || {}, auth);
        } catch (e: any) { isErr = true; result = { error: e?.message || "خطأ" }; if (tu.name === "propose") plan = null; }
        results.push({ type: "tool_result", tool_use_id: tu.id, content: JSON.stringify(result), ...(isErr ? { is_error: true } : {}) });
      }
      c.messages.push({ role: "user", content: results });
    }
  } catch (e) {
    // keep the history consistent for the next attempt: drop the unanswered user turn
    const open = (m: any) => m.role !== "assistant" || m.content.some((b: any) => b.type === "tool_use");
    while (c.messages.length && open(c.messages[c.messages.length - 1])) c.messages.pop();
    c.view.pop();
    await save(c);
    throw e;
  }
  // the history must not end on a tool_result with no assistant answer (step limit)
  if (c.messages[c.messages.length - 1].role === "user") c.messages.push({ role: "assistant", content: [{ type: "text", text: reply || "…" }] });
  if (plan) c.pending = { summary: plan.summary, actions: plan.actions, at: new Date().toISOString() };
  c.view.push({ role: "assistant", text: reply || (plan ? "هذه الخطة المقترحة — راجعها ثم أكّد." : "…"), plan: plan ? { status: "pending", summary: plan.summary, preview: plan.preview } : undefined, suggest: plan ? undefined : suggest, engine, at: new Date().toISOString() });
  c.userTurns = Number(c.userTurns || 0) + 1; c.tokensIn += dIn; c.tokensOut += dOut;
  await save(c);
  if (engine === "advanced") await db.exec(`INSERT INTO ai_usage (company_id, month, turns, tokens_in, tokens_out) VALUES ($1,$2,1,$3,$4) ON CONFLICT (company_id, month) DO UPDATE SET turns=ai_usage.turns+1, tokens_in=ai_usage.tokens_in+$3, tokens_out=ai_usage.tokens_out+$4`, [company.id, month(), dIn, dOut]);
  return { id: c.id, title: c.title, view: c.view, pending: !!c.pending, engine };
}

/** The user pressed «تأكيد»: execute the stored plan for real, attach the conversation's files to the first document. */
export async function confirmPlan(company: any, auth: Auth, id: string) {
  const out = await tx(async (t) => {
    const c: any = await t.one(`SELECT * FROM ai_conversations WHERE id=$1 AND company_id=$2 AND user_id=$3 FOR UPDATE`, [UUID.test(id) ? id : "00000000-0000-0000-0000-000000000000", company.id, auth.userId], "المحادثة غير موجودة");
    if (!c.pending) throw bad("لا توجد خطة بانتظار التأكيد");
    const results = await executePlan(t, company, auth, c.pending.actions, false);
    const doc = results.find((r) => r.entity);
    if (doc) await t.exec(`UPDATE attachments SET entity=$3, entity_id=$4 WHERE company_id=$1 AND entity='ai' AND entity_id=$2`, [company.id, c.id, doc.entity, doc.id]);
    const done = results.map((r) => `${r.title}${r.number ? ` (${r.number})` : ""}`).join(" · ");
    pushUser(c.messages, [{ type: "text", text: `[النظام] أكّد المستخدم الخطة ونُفّذت ورُحّلت بنجاح: ${done}` }]);
    c.messages.push({ role: "assistant", content: [{ type: "text", text: "تم التنفيذ والترحيل." }] });
    for (const v of c.view) if (v.plan?.status === "pending") { v.plan.status = "done"; v.plan.preview = results; }
    c.view.push({ role: "system", text: "✅ تم التنفيذ والترحيل", results: results.map((r) => ({ title: r.title, number: r.number, link: r.link })), at: new Date().toISOString() });
    await t.exec(`UPDATE ai_conversations SET messages=$2::jsonb, view=$3::jsonb, pending=NULL, updated_at=now() WHERE id=$1`, [c.id, JSON.stringify(c.messages), JSON.stringify(c.view)]);
    await t.insert("audit_logs", { companyId: company.id, userId: auth.userId, userName: auth.userName, action: "AI_EXECUTE", entity: "ai_conversation", entityId: c.id, details: { results: results.map((r) => ({ type: r.type, number: r.number, id: r.id })) } });
    return { id: c.id, title: c.title, view: c.view, pending: false, results };
  });
  return out;
}

export async function cancelPlan(company: any, auth: Auth, id: string) {
  const c: any = await db.one(`SELECT * FROM ai_conversations WHERE id=$1 AND company_id=$2 AND user_id=$3`, [UUID.test(id) ? id : "00000000-0000-0000-0000-000000000000", company.id, auth.userId], "المحادثة غير موجودة");
  if (!c.pending) return { id: c.id, title: c.title, view: c.view, pending: false };
  pushUser(c.messages, [{ type: "text", text: "[النظام] ألغى المستخدم الخطة ولم يُرحَّل شيء." }]);
  c.messages.push({ role: "assistant", content: [{ type: "text", text: "تم الإلغاء." }] });
  for (const v of c.view) if (v.plan?.status === "pending") v.plan.status = "cancelled";
  c.view.push({ role: "system", text: "أُلغيت الخطة — لم يُرحَّل شيء", at: new Date().toISOString() });
  c.pending = null;
  c.userTurns = Number(c.userTurns || 0); c.tokensIn = Number(c.tokensIn || 0); c.tokensOut = Number(c.tokensOut || 0);
  await save(c);
  return { id: c.id, title: c.title, view: c.view, pending: false };
}
