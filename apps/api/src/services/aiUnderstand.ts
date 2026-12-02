/**
 * 3.69.0 — what the built-in assistant does to a message before its rules read it, and what it offers when none matches.
 *   · spelling: a word it does not know that is one slip away (a letter dropped, added, swapped or wrong) from a word of
 *     its vocabulary is read as that word — «المبيعت» is «المبيعات». Names (after «العميل», «المورد», «الصنف»…) are left alone.
 *   · numbers in words: «خمسة آلاف», «ألفين وخمسمية», «نص مليون» become figures, so an amount said aloud is understood.
 *   · no match: the nearest things it can answer, by the words of the question, as one-tap suggestions.
 */
import { LESSONS } from "../shared/lessons";
import { TOPICS, FAQ, GUIDES, PROBLEMS } from "./aiKnowledge";

const digitsOf = (s: string) => s.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));
const N = (s: string) => digitsOf(String(s || "")).replace(/[ً-ْـ]/g, "").replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").toLowerCase();

/** The words the rules listen for. A misspelt word is only ever corrected to one of these. */
const VOCAB = `مبيعات المبيعات مبيعاتي مصروفات المصروفات مصاريف المصاريف مشتريات المشتريات ارباح الارباح الربح صافي اجمالي ايرادات الايرادات
عملاء العملاء الموردين موردين المخزون مخزون الضريبه ضريبه الرواتب رواتب السيوله الميزانيه الفواتير فواتير فاتوره الفاتوره الاصناف اصناف
الموظفين موظفين الصيانه صيانه الاسطول السيارات المركبات الاهلاك اهلاك الاصول اصول العمولات عموله عمولتي العموله الحوافز حوافز الاهداف اهداف
الهدف الفرص المحتملين محتملين التكلفه تكلفه التكاليف تكاليف الهامش الاشتراكات اشتراكات التصنيع التاجير تحليل مقارنه ملخص تقرير تقارير
الاسبوع الماضي السابق القادم الحالي المتاخره متاخرات المستحقات مستحقات المتاخرين مدفوعات تحصيل التحصيل الوقود استهلاك الاعطال اوامر
المشاريع مشروع الارصده ارصده النقديه الصندوق البنوك القيود الدفاتر الحسابات الاجازات الوثائق الاقامات المنتهيه توقعات السيوله الاكثر
انخفضت ارتفعت انخفض ارتفع نزلت زادت تراجعت تراجع السبب لماذا العماله عماله الاجنبيه التوطين توطين
تقييم الموردين حان موعد موعدهم شرائهم انقطعوا المنقطعين منقطعين رفعت رفعنا خفضت خفضنا الاسعار الكميات عينت نعين توظيف محاكي محاكاه سيناريو توفير
ائتماني الائتماني ائتمان الائتمان متعثرين نهايه السنه سله معا`.split(/\s+/).filter(Boolean);
const VOCAB_SET = new Set(VOCAB);
/** Every word the assistant has seen in its own texts: such a word is a real word and is never «corrected». */
let KNOWN: Set<string> | null = null;
function known() {
  if (KNOWN) return KNOWN;
  const s = new Set<string>(VOCAB);
  const eat = (x: any) => { for (const w of N(String(x || "")).split(/[^ء-يa-z0-9]+/)) if (w.length >= 3) s.add(w); };
  for (const l of LESSONS as any[]) { eat(l.title); eat(l.goal); for (const st of l.steps || []) eat(st); eat(l.entry); for (const tp of l.tips || []) eat(tp); }
  for (const x of [...TOPICS, ...FAQ, ...GUIDES, ...PROBLEMS] as any[]) { eat(x.title); eat(x.text); eat(x.keys?.source); }
  // everyday words that sit one letter from a word of the vocabulary and mean something else
  for (const w of "الربع ربع الفرع فروع الفروع المخزن مخزن المخازن تقدير التقدير عملات العملات السله السند السنه القيم الصنف الصيف الهدي المورد موعد عميل العميل مندوب المندوب شهري الشهر شهور اشهر يومي اليوم ايام اسبوع سنوي كشف حساب رصيد المبلغ مبلغ بقيمه قيمه نقدا نقدي كاش اجل البنك بنك شراء بيع دفع سداد قبض صرف استلام سجل ادخل اضف اعرض افتح اريد كيف لماذا متي اين هل ما من في علي الي عن مع هذا هذه كل".split(" ")) s.add(w);
  return (KNOWN = s);
}
/** One slip apart: a letter dropped, added, wrong, or two neighbours swapped. */
function oneSlip(a: string, b: string) {
  if (a === b) return false;
  const la = a.length, lb = b.length;
  if (Math.abs(la - lb) > 1) return false;
  let i = 0; while (i < la && i < lb && a[i] === b[i]) i++;
  if (la === lb) return a.slice(i + 1) === b.slice(i + 1) || (i + 1 < la && a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2));
  return la > lb ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1);
}
/** After these words comes a name — of a customer, an item, a project — which is never «corrected». */
const NAME_MARK = /^(وال|بال|لل|ال|و|ب|ل)?(عميل|عميله|مورد|صنف|منتج|مشروع|مندوب|موظف|ماده|سلعه|شركه|مؤسسه|حساب|تصنيع|انتاج|صناعه|مركز|باسم|اسمه|اسمها|السيد|السيده|مصنع|محل|مطعم|متجر)$/;
export function fixTypos(n: string): { text: string; fixed: [string, string][] } {
  const K = known(), fixed: [string, string][] = [];
  const toks = n.split(" "); let shield = 0;
  const out = toks.map((tk) => {
    const core = tk.replace(/[؟?،,.!:؛]+$/g, ""), tail = tk.slice(core.length);
    if (NAME_MARK.test(core)) { shield = 3; return tk; }
    if (shield > 0) { shield--; return tk; }
    if (core.length < 5 || /\d/.test(core) || !/^[ء-ي]+$/.test(core) || K.has(core)) return tk;
    // with or without «ال» / «و» in front
    const lead = /^(وال|بال|لل|ال|و|ب|ل)/.exec(core)?.[0] || "", bareCore = lead && core.length - lead.length >= 4 ? core.slice(lead.length) : core;
    if (lead && K.has(bareCore)) return tk;
    // the word as it stands, or what follows its «ال»/«و», one slip from a word of the vocabulary — and from one only
    const cands = new Set<string>();
    for (const v of VOCAB) { if (oneSlip(core, v)) cands.add(v); else if (lead && oneSlip(bareCore, v)) cands.add(lead + v); }
    const stripLead = (w: string) => w.replace(/^(وال|بال|لل|ال)(?=[ء-ي]{3})/, "");
    if (new Set([...cands].map(stripLead)).size !== 1) return tk;
    const fixedWord = [...cands].find((c) => c.length === core.length || Math.abs(c.length - core.length) === 1) || [...cands][0];
    if (K.has(fixedWord) === false && !VOCAB_SET.has(stripLead(fixedWord))) return tk;
    fixed.push([core, fixedWord]);
    return fixedWord + tail;
  });
  return { text: out.join(" "), fixed };
}

// ───────────────────────── numbers said in words ─────────────────────────
const UNITS: Record<string, number> = { واحد: 1, واحده: 1, اثنين: 2, اثنان: 2, اتنين: 2, ثنتين: 2, ثلاث: 3, ثلاثه: 3, تلات: 3, تلاته: 3, اربع: 4, اربعه: 4, خمس: 5, خمسه: 5, ست: 6, سته: 6, سبع: 7, سبعه: 7, ثمان: 8, ثمانيه: 8, تمان: 8, تمانيه: 8, ثماني: 8, تسع: 9, تسعه: 9, عشر: 10, عشره: 10,
  احدعشر: 11, اثناعشر: 12, عشرين: 20, عشرون: 20, ثلاثين: 30, ثلاثون: 30, تلاتين: 30, اربعين: 40, اربعون: 40, خمسين: 50, خمسون: 50, ستين: 60, ستون: 60, سبعين: 70, سبعون: 70, ثمانين: 80, ثمانون: 80, تمانين: 80, تسعين: 90, تسعون: 90 };
const HUNDREDS: Record<string, number> = { ميه: 100, مئه: 100, مائه: 100, ميتين: 200, مئتين: 200, مائتين: 200, مئتان: 200, ثلاثميه: 300, ثلاثمائه: 300, تلتميه: 300, اربعميه: 400, اربعمائه: 400, ربعميه: 400, خمسميه: 500, خمسمائه: 500, ستميه: 600, ستمائه: 600, سبعميه: 700, سبعمائه: 700, ثمانميه: 800, ثمانمائه: 800, تمنميه: 800, تسعميه: 900, تسعمائه: 900 };
const FRACTION: Record<string, number> = { نص: 0.5, نصف: 0.5, ربع: 0.25, ثلث: 1 / 3 };
const smallWord = (w: string) => UNITS[w] ?? HUNDREDS[w] ?? null;
/**
 * Turns an amount said in words into figures. Only a phrase that holds a thousand or a million (or hundreds joined to
 * one) is touched — «واحد» alone in a sentence stays a word.
 */
export function numberWords(n: string): string {
  const toks = n.split(" "); const out: string[] = []; let i = 0;
  const strip = (w: string) => w.replace(/^و(?=[ء-ي]{2})/, "");
  while (i < toks.length) {
    let j = i, total = 0, cur = 0, big = false, used = 0, any = false;
    for (; j < toks.length; j++) {
      const raw = toks[j].replace(/[؟?،,.!:؛]+$/g, "");
      // «و» joined to a number word is the conjunction («وخمسمية»، «والفين») — unless the word is a number as it stands («واحد»)
      const isNum = (x: string) => smallWord(x) !== null || FRACTION[x] !== undefined || /^(الف|الاف|الفا|الفين|مليون|ملايين|مليونا|مليونين)$/.test(x) || /^\d+(\.\d+)?$/.test(x);
      const w = isNum(raw) ? raw : strip(raw);
      const digit = /^\d+(\.\d+)?$/.test(w) ? parseFloat(w) : null;
      if (digit !== null && !any) { cur = digit; any = true; used = j + 1; continue; }
      const sv = smallWord(w), fr = FRACTION[w];
      if (sv !== null) { cur += sv; any = true; continue; }
      if (fr !== undefined && /^(الف|مليون)$/.test(strip((toks[j + 1] || "").replace(/[؟?،,.!:؛]+$/g, "")))) { cur = fr; any = true; continue; }
      if (/^(الف|الاف|الفا)$/.test(w)) { total += (cur || 1) * 1000; cur = 0; big = true; used = j + 1; any = true; continue; }
      if (w === "الفين") { total += 2000; cur = 0; big = true; used = j + 1; any = true; continue; }
      if (/^(مليون|ملايين|مليونا)$/.test(w)) { total += (cur || 1) * 1e6; cur = 0; big = true; used = j + 1; any = true; continue; }
      if (w === "مليونين") { total += 2e6; cur = 0; big = true; used = j + 1; any = true; continue; }
      // «ونص» after a thousand or a million: half of it
      if (big && /^(ونص|ونصف)$/.test(raw)) { total += total >= 1e6 ? 5e5 : 500; used = j + 1; continue; }
      break;
    }
    // «ألف» on its own is an amount only where money is being spoken of («بمبلغ ألف»، «ألف ريال») — not in «ألف شكر»
    if (big && total === 1000 && used === i + 1 && cur === 0) {
      const before = (toks[i - 1] || ""), after = (toks[i + 1] || "").replace(/[؟?،,.!:؛]+$/g, "");
      if (!/^(بمبلغ|مبلغ|بقيمه|قيمه|المبلغ|قدره|وقدره|ب|بـ)$/.test(before) && !/^(ريال|ريالا|جنيه|جنيها|ر\.س|ج\.م|درهم|دينار|دولار)$/.test(after)) big = false;
    }
    // with no thousand in it, words are an amount only where money is being spoken of: «خمسمية ريال»، «بمبلغ خمسين»
    if (!big && any && cur > 0 && j > i && !/^\d/.test(toks[i])) {
      const before = (toks[i - 1] || ""), after = (toks[j] || "").replace(/[؟?،,.!:؛]+$/g, "");
      if (/^(بمبلغ|مبلغ|بقيمه|قيمه|المبلغ|قدره|وقدره)$/.test(before) || /^(ريال|ريالا|جنيه|جنيها|درهم|دينار|دولار)$/.test(after)) { out.push(String(Math.round(cur * 100) / 100)); i = j; continue; }
    }
    if (big) {
      // hundreds and units said after the last thousand belong to the amount («ألف وخمسمية»)
      if (cur > 0) { total += cur; used = j; }
      const last = toks[used - 1] || "", tail = (last.match(/[؟?،,.!:؛]+$/) || [""])[0];
      out.push(String(Math.round(total * 100) / 100) + tail); i = used;
    } else { out.push(toks[i]); i++; }
  }
  return out.join(" ");
}

// ───────────────────────── what it can answer, as examples ─────────────────────────
export const EXAMPLES: { area: string; q: string; keys: string }[] = [
  { area: "المشاريع والمقاولات", q: "ما حالة المقاولات والمستخلصات؟", keys: "مقاولات عقود مستخلص مستخلصات محتجزات مالك مقاول باطن انجاز مشروع" },
  { area: "الموردون والمشتريات", q: "ما حالة طلبات الشراء؟", keys: "طلبات شراء طلب عروض اسعار موردين مقارنه ترسيه اعتماد" },
  { area: "المحاسبة", q: "أعد تقييم الأرصدة بالعملات الأجنبية", keys: "اعاده تقييم عملات عمله دولار فروق صرف غير محققه" },
  { area: "المبيعات والأرباح", q: "كم المبيعات هذا الشهر؟", keys: "مبيعات بيع بعنا دخل ايراد" }, { area: "المبيعات والأرباح", q: "قارن هذا الشهر بالشهر الماضي", keys: "قارن مقارنه فرق الماضي" },
  { area: "المبيعات والأرباح", q: "لماذا انخفض الربح هذا الشهر؟", keys: "لماذا سبب انخفض نزل تراجع ارتفع زاد ربح مبيعات مصروفات" }, { area: "المبيعات والأرباح", q: "المبيعات حسب التصنيف", keys: "حسب تصنيف توزيع صنف عميل" },
  { area: "المبيعات والأرباح", q: "ما الأكثر مبيعاً؟", keys: "اكثر افضل اعلي مبيعا اصناف" }, { area: "العملاء والتحصيل", q: "من لم يسدد؟", keys: "يسدد متاخر ديون مدين تحصيل مستحقات عملاء" },
  { area: "العملاء والتحصيل", q: "ما حالة فرص البيع؟", keys: "فرص فرصه محتمل محتملين صفقات صفقه عملاء علاقات crm متابعه" }, { area: "العملاء والتحصيل", q: "رصيد العميل …", keys: "رصيد عميل كشف حساب" },
  { area: "الموردون والمشتريات", q: "كم علينا للموردين؟", keys: "علينا موردين مورد التزامات ندفع" }, { area: "المخزون والتكاليف", q: "ماذا أطلب من المخزون؟", keys: "اطلب مخزون ناقص نواقص نفد" },
  { area: "المخزون والتكاليف", q: "ما الأصناف التي تُباع بأقل من تكلفتها؟", keys: "تكلفه تكاليف هامش خساره اقل سعر اصناف غلاء ارتفعت" }, { area: "النقدية", q: "كم السيولة المتوفرة؟", keys: "سيوله نقد كاش صندوق بنك رصيد" },
  { area: "النقدية", q: "توقع السيولة للأسابيع القادمة", keys: "توقع تدفق قادم اسابيع يكفي" }, { area: "الموظفون والحوافز", q: "ما نسبة تحقيق الأهداف؟", keys: "هدف اهداف تحقيق حوافز حافز مستهدف تارجت" },
  { area: "الموظفون والحوافز", q: "كم عمولات المندوبين هذا الشهر؟", keys: "عموله عمولات مندوب مندوبين" }, { area: "الموظفون والحوافز", q: "ما حالة الموارد البشرية؟", keys: "موظف موظفين اجازه اقامه رواتب موارد بشريه" },
  { area: "الأصول والصيانة", q: "ما حالة الأصول الثابتة والإهلاك؟", keys: "اصول اصل اهلاك استهلاك ثابته دفتريه" }, { area: "الأصول والصيانة", q: "ما حالة الصيانة؟", keys: "صيانه عطل اعطال معدات اوامر عمل وقائيه" },
  { area: "الأصول والصيانة", q: "ما حالة الأسطول؟", keys: "اسطول سياره سيارات مركبات وقود مخالفات رخصه تامين" }, { area: "الضريبة والدفاتر", q: "كم علينا من الضريبة؟", keys: "ضريبه قيمه مضافه اقرار" },
  { area: "الضريبة والدفاتر", q: "افحص الدفاتر", keys: "افحص دفاتر تطابق اخطاء مشاكل متوازن" }, { area: "الضريبة والدفاتر", q: "حلّل الوضع المالي", keys: "حلل تحليل وضع مالي نسب سيوله ربحيه" },
  { area: "التقارير", q: "اكتب تقريراً للإدارة", keys: "تقرير اداره ملخص تنفيذي مدير" }, { area: "التقارير", q: "ملخص اليوم", keys: "ملخص اليوم امس يومي حدث" },
];
const tokens = (x: string) => N(x).split(/[^ء-يa-z0-9]+/).map((w) => w.replace(/^(وال|بال|لل|ال)(?=[ء-ي]{3})/, "")).filter((w) => w.length > 2);
/** The examples nearest to a question, by shared (or one-slip-apart) words. */
export function nearestExamples(question: string, max = 4): string[] {
  const q = tokens(question); if (!q.length) return [];
  const score = (keys: string) => { const k = tokens(keys); return q.reduce((a, w) => a + (k.some((y) => y === w || (w.length > 3 && y.length > 3 && (y.startsWith(w.slice(0, 4)) || w.startsWith(y.slice(0, 4)) || oneSlip(w, y)))) ? 1 : 0), 0); };
  return EXAMPLES.map((e) => ({ q: e.q, sc: score(`${e.keys} ${e.q}`) })).filter((x) => x.sc > 0).sort((a, b) => b.sc - a.sc).slice(0, max).map((x) => x.q);
}
/** «What can you do?» — by area, with a question to try in each. */
export function capabilities(): string {
  const areas = [...new Set(EXAMPLES.map((e) => e.area))];
  return areas.map((a) => `**${a}:** ${EXAMPLES.filter((e) => e.area === a).slice(0, 3).map((e) => `«${e.q}»`).join(" · ")}`).join("\n");
}
