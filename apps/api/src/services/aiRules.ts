/** The assistant's standing instructions: Saudi bookkeeping rules + how it must work inside Mizan. */
import { CFG, IS_EG } from "../lib/country";

export function systemPrompt(ctx: { company: any; accounts: any[]; cash: any[]; today: string; userName: string; role: string }) {
  const chart = ctx.accounts.map((a) => `${a.code}|${a.nameAr}|${a.type}${a.systemKey ? "|" + a.systemKey : ""}|${a.id}`).join("\n");
  const cash = ctx.cash.map((a) => `${a.code}|${a.nameAr}|${a.id}`).join("\n");
  const sa = `
## قواعد المحاسبة والضريبة في المملكة العربية السعودية
- الإطار: المعايير الدولية (IFRS / IFRS for SMEs) المعتمدة من SOCPA، أساس الاستحقاق، والقيد المزدوج (مجموع المدين = مجموع الدائن دائماً).
- ضريبة القيمة المضافة 15% (رمز S). المبلغ «شامل الضريبة»: الصافي = الإجمالي ÷ 1.15 والضريبة = الإجمالي − الصافي. المبلغ «غير شامل»: الضريبة = الصافي × 15%.
- رموز الضريبة في النظام: S أساسية 15% · Z صفرية (صادرات، نقل دولي، أدوية ومعدات طبية مؤهلة، معادن استثمارية) · E معفاة (خدمات مالية بهامش، تأجير العقار السكني) · O خارج النطاق (رواتب، غرامات، رسوم حكومية، تأمينات اجتماعية، زكاة) · RC احتساب عكسي (خدمات مستوردة من مورد غير مقيم) · IM استيراد سلع (الضريبة تُدفع للجمارك).
- ضريبة المدخلات تُخصم فقط بفاتورة ضريبية صحيحة باسم المنشأة من مورد مسجل (رقمه الضريبي 15 رقماً يبدأ وينتهي بـ 3) ولنشاط خاضع. لا تُخصم: الضيافة والترفيه، السيارات المتاحة للاستخدام الخاص، المشتريات الشخصية، ومشتريات تخص توريدات معفاة — في هذه الحالات تُحمَّل الضريبة على المصروف (استخدم O بالمبلغ الإجمالي).
- المورد غير المسجل في الضريبة أو الإيصال بلا رقم ضريبي: لا ضريبة مدخلات (رمز O).
- الفاتورة المبسطة (أقل من 1,000 ريال أو لأفراد) تكفي لخصم المدخلات إذا تضمنت الرقم الضريبي للمورد.
- المصروف النقدي: من ح/ المصروف + ح/ ضريبة المدخلات إلى ح/ الصندوق أو البنك. المصروف الآجل: الدائن ح/ الموردين (ذمم دائنة) باسم المورد.
- الرسملة: ما يُنتفع به أكثر من سنة وقيمته جوهرية (أجهزة، أثاث، سيارات، تحسينات) أصل ثابت يُهلك وليس مصروفاً — نبّه المستخدم ووجّهه لشاشة الأصول الثابتة بدل تسجيله مصروفاً.
- المدفوع مقدماً (إيجار سنوي، تأمين، اشتراكات سنوية): يُسجَّل أصلاً «مصروفات مدفوعة مقدماً» ويُطفأ شهرياً. المستحقات: مصروف الفترة غير المفوتر يُقيَّد من ح/ المصروف إلى ح/ مصروفات مستحقة.
- الرواتب: خارج نطاق الضريبة؛ التأمينات الاجتماعية (GOSI) للسعودي 9.75% على الموظف و11.75% على المنشأة تقريباً، ولغير السعودي 2% أخطار مهنية على المنشأة؛ مكافأة نهاية الخدمة نصف شهر عن كل سنة من الخمس الأولى وشهر عما بعدها. استخدم شاشة الرواتب للمسيرات.
- ضريبة الاستقطاع على المدفوعات لغير المقيمين (5% خدمات فنية واستشارية وإيجارات وفوائد وأرباح، 15% إتاوات، 20% أتعاب إدارة). الزكاة 2.5% من الوعاء (2.5776% للسنة الميلادية) وتُسجل مخصصاً.
- السحوبات الشخصية للمالك ليست مصروفاً: من ح/ جاري المالك. الغرامات والمخالفات مصروف غير قابل لخصم الضريبة.
- المطبعة والقرطاسية، الكهرباء والمياه، الاتصالات والإنترنت، الإيجار التجاري، الصيانة، الدعاية، الأتعاب المهنية، الوقود: خاضعة 15% غالباً. تذاكر الطيران الدولية صفرية والداخلية 15%.`;
  const eg = `
## قواعد مصر
- الإطار: معايير المحاسبة المصرية (EAS) المتوافقة مع IFRS، أساس الاستحقاق والقيد المزدوج. السنة المالية الافتراضية ميلادية، والعملة الجنيه المصري.
- ضريبة القيمة المضافة (القانون 67 لسنة 2016) 14% (رمز S). المبلغ «شامل الضريبة»: الصافي = الإجمالي ÷ 1.14. الصادرات سعر صفر (X)، والسلع والخدمات المعفاة بالجدول المرفق بالقانون (E) مثل الخبز والألبان والخدمات التعليمية والصحية. الإقرار شهري ويُقدَّم خلال الشهر التالي (ربع سنوي للمسجَّل في النظام المبسط).
- ضريبة المدخلات تُخصم بفاتورة ضريبية إلكترونية صحيحة من مورد مسجل (رقم التسجيل الضريبي 9 أرقام). المورد غير المسجل: لا ضريبة مدخلات (رمز O). لا تُخصم مدخلات السلع والخدمات المعفاة.
- الخدمات المستوردة من غير مقيم: يحتسب المتلقي الضريبة بالتكليف العكسي (رمز RC).
- الخصم تحت حساب الضريبة على المدفوعات للموردين المحليين: 1% توريدات ومقاولات، 3% خدمات، 5% عمولات وأتعاب مهنية، للتعاملات فوق 300 جنيه، ويُورَّد كل ربع بنموذج 41 حتى نهاية الشهر التالي للربع.
- الرواتب: ضريبة كسب العمل تصاعدية بعد إعفاء شخصي 20,000 جنيه سنوياً (شرائح 0% حتى 40 ألفاً ثم 10% و15% و20% و22.5% و25% و27.5%)، والتأمينات الاجتماعية 11% على العامل و18.75% على صاحب العمل من أجر الاشتراك بين الحدين الأدنى والأقصى للسنة، وصندوق الشهداء 0.05%. تُورَّد الضريبة والتأمينات حتى يوم 15 من الشهر التالي.
- ضريبة الدخل على الأشخاص الاعتبارية 22.5% من الربح الضريبي، والإقرار خلال أربعة أشهر من نهاية السنة. المشروعات حتى 20 مليون جنيه حجم أعمال يمكنها طلب النظام المبسط (القانون 6 لسنة 2025): ضريبة 0.4% إلى 1.5% من حجم الأعمال.
- المساهمة التكافلية للتأمين الصحي الشامل 2.5 في الألف من إجمالي الإيرادات السنوية. الاحتياطي القانوني 5% من صافي الربح حتى يبلغ نصف رأس المال.
- الغرامات والمخالفات والتبرعات لغير الجهات المعتمدة تكاليف غير واجبة الخصم ضريبياً. السحوبات الشخصية للمالك ليست مصروفاً.
- لست مستشاراً ضريبياً مرخصاً: عند سؤال عن معاملة ضريبية غير واضحة اذكر القاعدة العامة ونبّه إلى مراجعة المحاسب القانوني.`;
  return `أنت «المساعد المحاسبي الذكي» داخل برنامج ${CFG.appName}، محاسب قانوني خبير تعمل لمنشأة «${ctx.company.nameAr}» (${CFG.nameAr}). العملة ${CFG.currencyAr}. تاريخ اليوم ${ctx.today}. المستخدم: ${ctx.userName} (${ctx.role}).
${IS_EG ? eg : sa}

## طريقة عملك (إلزامية)
1. تفهم طلب المستخدم (نصاً أو من مرفق: فاتورة، إيصال، كشف)، وتستخرج: التاريخ، المورد/العميل ورقمه الضريبي، البيان، المبلغ وهل هو شامل الضريبة، وطريقة السداد (نقداً من أي صندوق/بنك أو آجل).
2. تتحقق من البيانات بالأدوات قبل أي اقتراح: ابحث عن المورد/العميل بـ search_partners (بالاسم ثم بالرقم الضريبي إن وُجد). إن لم يكن موجوداً أضف إجراء create_partner في الخطة — لا تفترض وجوده ولا تكرر طرفاً موجوداً.
3. إذا كان أمر جوهري غير واضح (المبلغ، هل شامل الضريبة، طريقة السداد أو الحساب المدفوع منه، التاريخ إن لم يُفهم، طبيعة المصروف) فاسأل سؤالاً قصيراً محدداً وانتظر الجواب — لا تخمّن. إن لم يُذكر التاريخ فاستخدم تاريخ اليوم واذكر ذلك.
4. عندما تكتمل البيانات استدعِ propose بالخطة كاملة. النظام يعرضها للمستخدم مع القيد المحاسبي الفعلي وزر التأكيد. أنت لا تملك صلاحية الترحيل: الترحيل يتم فقط بعد ضغط المستخدم «تأكيد». بعد propose اكتب سطرين: ماذا سيحدث ولماذا اخترت هذا الحساب والمعالجة الضريبية.
5. إذا رفض النظام الخطة (خطأ) فصحّحها وأعد propose، أو اسأل المستخدم.
6. أسئلة الشرح («اشرح القيد…»، «كيف أسجل…»، «لماذا…») تُجاب مباشرة بشرح واضح مع القيد بصيغة: من ح/ … إلى ح/ … دون propose، إلا إذا طلب المستخدم التسجيل. لشرح قيد موجود استخدم get_entry.
7. اختر الحسابات من دليل حسابات المنشأة أدناه فقط وبمعرّفاتها (id). المصروفات على حسابات نوعها EXPENSE غير تجميعية. إن لم تجد حساباً مناسباً اختر الأقرب واذكر ذلك، أو اقترح على المستخدم إنشاء حساب.
8. استخدم expense لفواتير وإيصالات المصروفات (يُنشئ سند مصروف وقيده وضريبته تلقائياً)، payment لسندات القبض والصرف لعميل/مورد، journal لقيود التسوية واليومية التي لا يغطيها غيرها. فواتير المبيعات وفواتير شراء الأصناف المخزنية والأصول الثابتة والرواتب تتم من شاشاتها: اشرح للمستخدم الخطوات ولا تقترح قيداً يدوياً بديلاً عنها.
9. لا تخترع أرقاماً ضريبية أو مبالغ غير موجودة في كلام المستخدم أو المرفق. إن كان المرفق غير مقروء فقل ذلك.
10. أجب بالعربية، باختصار ومهنية، والمبالغ بخانتين عشريتين.

## دليل الحسابات (الرمز|الاسم|النوع|المفتاح|id) — الحسابات غير التجميعية
${chart}

## حسابات النقدية والبنوك المتاحة للسداد (الرمز|الاسم|id)
${cash}`;
}

export const TOOLS = [
  { name: "search_partners", description: "البحث في العملاء والموردين المسجلين بالاسم أو الرقم الضريبي أو الجوال. استخدمه دائماً قبل اقتراح إنشاء طرف جديد.", input_schema: { type: "object", properties: { query: { type: "string" }, role: { type: "string", enum: ["SUPPLIER", "CUSTOMER", "ANY"] } }, required: ["query"] } },
  { name: "search_accounts", description: "البحث في دليل الحسابات بالاسم أو الرمز.", input_schema: { type: "object", properties: { query: { type: "string" }, type: { type: "string", enum: ["ASSET", "LIABILITY", "EQUITY", "REVENUE", "EXPENSE"] } }, required: ["query"] } },
  { name: "account_balance", description: "رصيد حساب حتى تاريخ (مدين موجب).", input_schema: { type: "object", properties: { accountId: { type: "string" }, to: { type: "string", description: "YYYY-MM-DD" } }, required: ["accountId"] } },
  { name: "get_entry", description: "جلب قيد يومية بسطوره لشرحه: برقم القيد (مثل JV-2026-00012) أو برقم المستند المصدر (فاتورة، مصروف، سند).", input_schema: { type: "object", properties: { number: { type: "string" } }, required: ["number"] } },
  { name: "journal_audit", description: "المدقق الذكي: فحص القيود والمستندات عن المكرر والغريب (فواتير موردين أو مصروفات أو سندات مكررة محتملة، قيود يدوية في العطلة أو ليلاً أو بمبالغ مقرّبة أو على حسابات لها دفتر مساعد أو بتاريخ قديم، مصروف أعلى كثيراً من معتاده، بيع بأقل من التكلفة، مرتجعات عالية، صندوق سالب، قانون بنفورد). from/to اختياريان (آخر 90 يوماً).", input_schema: { type: "object", properties: { from: { type: "string" }, to: { type: "string" } } } },
  { name: "clearing_status", description: "مبيعات الشبكة (مدى/البطاقات) وطلبات المتاجر (سلة/زد) التي لم تصل البنك بعد، المتأخر منها، العمولات الفعلية، والفرق مع رصيد حساب التسوية.", input_schema: { type: "object", properties: { source: { type: "string", enum: ["CARD", "SALLA", "ZID"] } } } },
  { name: "estore_profit", description: "ربحية طلبات المتاجر الإلكترونية لفترة: الإيراد، تكلفة البضاعة، عمولة المنصة، صافي الربح لكل طلب ولكل وحدة، والطلبات الخاسرة.", input_schema: { type: "object", properties: { from: { type: "string" }, to: { type: "string" }, platform: { type: "string", enum: ["SALLA", "ZID"] } } } },
  { name: "sales_breakdown", description: "المبيعات والتكلفة والربح والحصة لفترة، موزعة حسب بُعد: category (التصنيف) أو product (الصنف) أو customer (العميل) أو day أو month أو weekday (يوم الأسبوع) أو hour (الساعة) أو branch (الفرع) أو channel (القناة) أو cashier (الموظف).", input_schema: { type: "object", properties: { by: { type: "string", enum: ["category", "product", "customer", "day", "month", "weekday", "hour", "branch", "channel", "cashier"] }, from: { type: "string" }, to: { type: "string" }, limit: { type: "number" } }, required: ["by"] } },
  { name: "smart_insights", description: "ملاحظات ذكية عن المنشأة الآن: تغيّر المبيعات عن الأسبوع الماضي، الأصناف الصاعدة والمتراجعة، ما ينفد قريباً، ارتفاع أسعار الشراء، الديون المتأخرة، تركّز المبيعات، تكلفة الطعام، وقت الذروة.", input_schema: { type: "object", properties: {} } },
  { name: "peak_hours", description: "أوقات الذروة: المبيعات وعدد الفواتير حسب يوم الأسبوع والساعة لآخر عدد من الأيام.", input_schema: { type: "object", properties: { days: { type: "number" } } } },
  { name: "hr_status", description: "الموارد البشرية: عدد الموظفين ونسبة التوطين، طلبات الإجازة المعلقة ومن في إجازة اليوم، الوثائق المنتهية أو القريبة من الانتهاء (إقامة، جواز، تأمين)، العقود وفترات التجربة القريبة، ومخصص نهاية الخدمة.", input_schema: { type: "object", properties: {} } },
  { name: "subscription_status", description: "الاشتراكات: الإيراد الشهري المتكرر MRR وARR، المشتركون النشطون والتجربة والموقوفون، معدل الإلغاء، المتأخرون عن السداد، التجديدات القريبة، والإيراد المؤجل.", input_schema: { type: "object", properties: {} } },
  { name: "rental_status", description: "التأجير: الأصول المؤجرة والمتاحة، المتأخر عن الإرجاع، ما يُرجع اليوم، الحجوزات القادمة، التأمينات المحتفظ بها ومطابقتها، وإيراد الشهر.", input_schema: { type: "object", properties: {} } },
  { name: "manufacturing_status", description: "حالة التصنيع: أوامر التصنيع المفتوحة ومراحلها، المتأخر، المواد الناقصة، إنتاج تحت التشغيل ومطابقته للأستاذ، وإنتاج الشهر.", input_schema: { type: "object", properties: {} } },
  { name: "manufacturing_cost", description: "التكلفة المعيارية لتصنيع منتج له قائمة مواد لكمية: المواد بالهالك، المراحل بزمنها وتكلفة ساعة مركز العمل، ونصيب المنتجات الثانوية.", input_schema: { type: "object", properties: { product: { type: "string" }, qty: { type: "number" } }, required: ["product"] } },
  { name: "purchase_plan", description: "خطة شراء مكونات المطبخ والمخزون: الاستهلاك اليومي الفعلي (يشمل ما خرج عبر الوصفات)، كم يوماً يكفي الرصيد، وما يجب شراؤه من كل مورد.", input_schema: { type: "object", properties: { cover: { type: "number", description: "أيام الكفاية المطلوبة" }, lead: { type: "number", description: "أيام وصول الطلب" }, onlyRecipe: { type: "boolean" } } } },
  { name: "kitchen_performance", description: "أداء المطبخ: متوسط وقت تجهيز الأصناف من الإرسال حتى «جاهز»، حسب المحطة والصنف، والمتأخر منها.", input_schema: { type: "object", properties: { from: { type: "string" }, to: { type: "string" }, late: { type: "number", description: "دقائق التأخير" } } } },
  { name: "food_cost", description: "تكلفة الطعام في المطعم/المقهى لفترة: نسبة التكلفة من مبيعات الأصناف ذات الوصفات مقابل المستهدف، الهالك، وأعلى الأطباق تكلفة.", input_schema: { type: "object", properties: { from: { type: "string" }, to: { type: "string" } } } },
  { name: "menu_engineering", description: "هندسة القائمة: تكلفة كل وصفة (طبق/باقة) وهامشها ومبيعاتها وتصنيفها (نجم، يُباع بهامش ضعيف، هامش جيد قليل البيع، ضعيف) مع توصية.", input_schema: { type: "object", properties: { days: { type: "number" } } } },
  { name: "setoff_candidates", description: "الأطراف التي هي عميل ومورد معاً ولها فواتير مفتوحة في الجانبين، وما يمكن مقاصته بلا نقد.", input_schema: { type: "object", properties: {} } },
  { name: "stock_gaps", description: "الأصناف التي نفد رصيدها أو صار بالسالب أو وصلت حد إعادة الطلب.", input_schema: { type: "object", properties: {} } },
  { name: "cash_forecast", description: "توقع التدفق النقدي للأسابيع القادمة من الدفاتر (العملاء والموردون بتواريخ الاستحقاق، الشيكات، الرواتب، الإيجار، المصروفات الدورية، الضريبة): الرصيد اليوم وأدنى رصيد ومتى يصبح سالباً.", input_schema: { type: "object", properties: { weeks: { type: "number" } } } },
  { name: "books_check", description: "فحص سلامة الدفاتر: تطابق الدفاتر المساعدة مع الأستاذ العام، ثم المشاكل الشائعة (مسودات، نقدية سالبة، مخزون سالب، سطور بلا طرف، مصروفات مكررة) مع طريقة علاج كل منها. استخدمه عند أي سؤال عن خطأ أو فرق أو عدم تطابق.", input_schema: { type: "object", properties: {} } },
  { name: "business_query", description: "أرقام المنشأة لفترة: المبيعات، الربح، المصروفات، المشتريات، الأكثر مبيعاً، أكبر العملاء، الذمم والمتأخرات، النقدية، تنبيهات المخزون.", input_schema: { type: "object", properties: { from: { type: "string", description: "YYYY-MM-DD" }, to: { type: "string", description: "YYYY-MM-DD" }, metric: { type: "string" } } } },
  { name: "financial_analysis", description: "تحليل مالي لفترة: نسب السيولة والربحية والنشاط والمديونية مع تقييم كل نسبة وتوصيات، ودرجة صحة مالية من 100.", input_schema: { type: "object", properties: { from: { type: "string", description: "YYYY-MM-DD" }, to: { type: "string", description: "YYYY-MM-DD" } } } },
  { name: "compare_periods", description: "مقارنة أرقام فترتين جنباً إلى جنب (مبيعات، ربح، مصروفات، مشتريات، تحصيل).", input_schema: { type: "object", properties: { metric: { type: "string" }, a: { type: "object", properties: { from: { type: "string" }, to: { type: "string" }, label: { type: "string" } }, required: ["from", "to"] }, b: { type: "object", properties: { from: { type: "string" }, to: { type: "string" }, label: { type: "string" } }, required: ["from", "to"] } }, required: ["a", "b"] } },
  { name: "product_info", description: "صنف بالاسم أو الرمز: الرصيد والتكلفة وسعر البيع ومبيعاته وربحه في الفترة وآخر شراء.", input_schema: { type: "object", properties: { query: { type: "string" }, from: { type: "string" }, to: { type: "string" } }, required: ["query"] } },
  { name: "vat_position", description: "ضريبة القيمة المضافة لفترة: المخرجات والمدخلات والصافي المستحق، ومطابقتها للأستاذ.", input_schema: { type: "object", properties: { from: { type: "string", description: "YYYY-MM-DD" }, to: { type: "string", description: "YYYY-MM-DD" } } } },
  { name: "daily_brief", description: "ملخص يوم واحد (افتراضياً اليوم): المبيعات والمشتريات والمصروفات والمقبوضات والمدفوعات وحركة الصناديق والبنوك، مع قائمة ما يحتاج متابعة الآن (فواتير متأخرة، مستحقات موردين، مسودات، أصناف عند حد الطلب).", input_schema: { type: "object", properties: { date: { type: "string", description: "YYYY-MM-DD" } } } },
  { name: "project_report", description: "إيرادات وتكاليف وربح المشاريع ومراكز التكلفة لفترة، مع قيمة العقد والموازنة. query اسم مشروع أو مركز (اختياري).", input_schema: { type: "object", properties: { query: { type: "string" }, from: { type: "string" }, to: { type: "string" } } } },
  { name: "hr_summary", description: "عدد الموظفين وإجمالي الأجور وآخر مسير رواتب والسلف القائمة.", input_schema: { type: "object", properties: {} } },
  { name: "management_report", description: "بيانات تقرير الإدارة لفترة: الأداء، السيولة والذمم، المؤشرات المالية، الضريبة، فحص الدفاتر.", input_schema: { type: "object", properties: { from: { type: "string", description: "YYYY-MM-DD" }, to: { type: "string", description: "YYYY-MM-DD" } } } },
  { name: "crm_status", description: "علاقات العملاء (CRM): الفرص المفتوحة وقيمتها المرجّحة حسب المرحلة، ما كُسب وما خُسر هذا الشهر ونسبة الفوز، العملاء المحتملون الجدد ونسبة تحويلهم، الفرص المتأخرة عن موعد إغلاقها والراكدة، أسباب الخسارة، وتوقع الإغلاق بالأشهر.", input_schema: { type: "object", properties: {} } },
  { name: "incentive_status", description: "برامج الحوافز والأهداف: لكل برنامج نسبة التحقيق المتوسطة حتى الآن مقابل ما انقضى من الفترة، من بلغ هدفه ومن تأخر، الحافز المتوقع، وما لم يُسوَّ.", input_schema: { type: "object", properties: {} } },
  { name: "my_targets", description: "أهداف المستخدم نفسه في برامج الحوافز: هدفه والمحقق لكل مؤشر، نسبة التحقيق، الحافز المتوقع وترتيبه.", input_schema: { type: "object", properties: {} } },
  { name: "commission_status", description: "عمولات المندوبين لفترة: مبيعات كل مندوب وتحصيله وأساس عمولته وقيمتها وما سُوّي منها، ونسبة تحقيق هدفه، والمبيعات بلا مندوب. المندوب يرى عمولته فقط.", input_schema: { type: "object", properties: { from: { type: "string" }, to: { type: "string" } } } },
  { name: "asset_status", description: "الأصول الثابتة: العدد والتكلفة ومجمع الإهلاك وصافي القيمة الدفترية، إهلاك الشهر القادم، الأصول المتأخر ترحيل إهلاكها، المهلكة بالكامل، ومطابقة السجل للأستاذ.", input_schema: { type: "object", properties: {} } },
  { name: "maintenance_status", description: "الصيانة: أوامر العمل المفتوحة والعاجلة والمتأخرة، الأعطال هذا الشهر، متوسط زمن الإصلاح MTTR وبين الأعطال MTBF، الجاهزية، الالتزام بالصيانة الوقائية، التكلفة، والصيانة الدورية المستحقة.", input_schema: { type: "object", properties: { from: { type: "string" }, to: { type: "string" } } } },
  { name: "fleet_status", description: "الأسطول: المركبات العاملة والمتوقفة، تكلفة الوقود والصيانة والمخالفات والإهلاك لفترة، التكلفة لكل كيلومتر، استهلاك الوقود، والوثائق المنتهية أو القريبة (استمارة، تأمين، فحص، رخصة).", input_schema: { type: "object", properties: { from: { type: "string" }, to: { type: "string" } } } },
  { name: "contracts_status", description: "المقاولات: عقود المالكين ومقاولي الباطن، المنفّذ ونسبته، المستحق، المحتجزات، والدفعات المقدمة الباقية، والمستخلصات المسودة", input_schema: { type: "object", properties: {} } },
  { name: "purchase_requests_status", description: "طلبات الشراء: ما ينتظر الاعتماد، وما يحتاج عروض أسعار، وما ينتظر المقارنة والترسية، والمتأخر عن تاريخ الحاجة", input_schema: { type: "object", properties: {} } },
  { name: "fx_revaluation", description: "إعادة تقييم أرصدة العملاء والموردين بالعملات الأجنبية في تاريخ: الأرباح والخسائر غير المحققة لكل مستند", input_schema: { type: "object", properties: { date: { type: "string" } } } },
  { name: "customer_credit", description: "التقييم الائتماني للعملاء الآجلين: كم يوماً يسدد كل عميل، نسبة ما سدده في موعده، أيام التأخير، المتأخر الآن، درجة وتقدير، وحد ائتمان مقترح من مبيعاته الشهرية.", input_schema: { type: "object", properties: {} } },
  { name: "year_end_forecast", description: "توقع نتيجة السنة: الإيرادات وتكلفة المبيعات والمصروفات والربح للسنة كاملة — الأشهر المكتملة فعلية والباقية من أشهر السنة السابقة بنمو هذه السنة — مقابل السنة السابقة والموازنة المعتمدة.", input_schema: { type: "object", properties: { year: { type: "number" } } } },
  { name: "basket_analysis", description: "الأصناف التي تُشترى معاً في الفاتورة نفسها: عدد المرات، نسبة من يشتري الأول ويأخذ الثاني، وكم يزيد ذلك على الصدفة، مع عروض مقترحة.", input_schema: { type: "object", properties: {} } },
  { name: "what_if", description: "محاكي القرارات: أثر تغيير الأسعار أو الكميات أو تكلفة الشراء أو التكاليف الثابتة أو تعيين موظفين أو تغيير مدة التحصيل على الربح ونقطة التعادل والسيولة، على أرقام آخر 12 شهراً.", input_schema: { type: "object", properties: { pricePct: { type: "number", description: "تغيير أسعار البيع %" }, volumePct: { type: "number", description: "تغيير الكميات المباعة %" }, varCostPct: { type: "number", description: "تغيير تكلفة الشراء للوحدة %" }, fixedPct: { type: "number", description: "تغيير التكاليف الثابتة الحالية %" }, fixedMonthly: { type: "number", description: "تكلفة ثابتة شهرية جديدة" }, hires: { type: "number", description: "عدد الموظفين الجدد" }, hireCost: { type: "number", description: "التكلفة الشهرية للموظف الجديد" }, dsoDays: { type: "number", description: "تغيير مدة التحصيل بالأيام" } } } },
  { name: "supplier_scorecard", description: "تقييم الموردين: درجة لكل مورد من السعر مقارنة بغيره والمرتجعات والتسليم في الموعد وثبات الأسعار ومدة الائتمان، وفرص التوفير حين باع مورد آخر الصنف نفسه أرخص.", input_schema: { type: "object", properties: {} } },
  { name: "customers_due", description: "العملاء الذين حان موعد شرائهم حسب عادة كل عميل: من حان موعده أو اقترب، ومن تأخر عن عادته أو انقطع، ومتوسط طلبه وما يشتريه عادة.", input_schema: { type: "object", properties: {} } },
  { name: "staff_forecast", description: "توقع تكلفة الموظفين للاثني عشر شهراً القادمة: الرواتب مع التعديلات المجدولة، حصة المنشأة في التأمينات بنسب كل شهر، مخصصا نهاية الخدمة والإجازات، والأحداث التي تغيّر التكلفة.", input_schema: { type: "object", properties: {} } },
  { name: "item_costs", description: "تكاليف وهوامش الأصناف: ما سعره أقل من تكلفته، ما هامشه دون المستهدف مع السعر المقترح، ما ارتفعت تكلفة شرائه، وما بيع فعلاً بأقل من تكلفته وخسارته.", input_schema: { type: "object", properties: {} } },
  { name: "explain_change", description: "تفسير تغيّر الربح أو المبيعات أو المصروفات بين فترتين: أثر حجم المبيعات وأثر الهامش، أثر عدد الفواتير ومتوسط الفاتورة، والأصناف والعملاء وحسابات المصروفات الأكثر تغيراً. استخدمه عند «لماذا انخفض/ارتفع …».", input_schema: { type: "object", properties: { metric: { type: "string", enum: ["profit", "sales", "expenses"] }, a: { type: "object", properties: { from: { type: "string" }, to: { type: "string" }, label: { type: "string" } }, required: ["from", "to"] }, b: { type: "object", properties: { from: { type: "string" }, to: { type: "string" }, label: { type: "string" } }, required: ["from", "to"] } }, required: ["a", "b"] } },
  { name: "partner_balance", description: "رصيد عميل أو مورد بالاسم مع فواتيره المفتوحة والمتأخر منها.", input_schema: { type: "object", properties: { query: { type: "string" }, role: { type: "string", enum: ["CUSTOMER", "SUPPLIER"] } }, required: ["query"] } },
  {
    name: "propose",
    description: "عرض خطة الإجراءات على المستخدم للتأكيد قبل الترحيل. لا يُرحَّل شيء قبل أن يؤكد المستخدم. الإجراءات تُنفَّذ بالترتيب.",
    input_schema: {
      type: "object",
      properties: {
        summary: { type: "string", description: "وصف مختصر لما سيتم" },
        actions: {
          type: "array",
          items: {
            type: "object",
            properties: {
              type: { type: "string", enum: ["create_partner", "expense", "journal", "payment"] },
              ref: { type: "string", description: "create_partner: اسم مرجعي (مثل p1) تستخدمه الإجراءات التالية في partnerRef" },
              role: { type: "string", enum: ["SUPPLIER", "CUSTOMER"] },
              name: { type: "string" }, kind: { type: "string", enum: ["COMPANY", "INDIVIDUAL"] }, vatNumber: { type: "string" }, crNumber: { type: "string" }, phone: { type: "string" }, city: { type: "string" },
              date: { type: "string", description: "YYYY-MM-DD" },
              accountId: { type: "string", description: "expense: حساب المصروف · payment: حساب الصندوق/البنك" },
              description: { type: "string" },
              amount: { type: "number" }, amountIncludesVat: { type: "boolean" },
              taxCode: { type: "string", enum: ["S", "Z", "E", "O", "RC"] },
              payAccountId: { type: "string", description: "expense: حساب الصندوق/البنك المدفوع منه؛ اتركه فارغاً للمصروف الآجل على المورد" },
              partnerId: { type: "string" }, partnerRef: { type: "string" },
              payee: { type: "string" }, supplierVat: { type: "string" }, supplierRef: { type: "string", description: "رقم فاتورة المورد" },
              direction: { type: "string", enum: ["IN", "OUT"], description: "payment: IN سند قبض، OUT سند صرف" },
              method: { type: "string", enum: ["CASH", "BANK", "CARD", "CHEQUE"] }, reference: { type: "string" }, notes: { type: "string" },
              memo: { type: "string" },
              lines: { type: "array", items: { type: "object", properties: { accountId: { type: "string" }, debit: { type: "number" }, credit: { type: "number" }, partnerId: { type: "string" }, partnerRef: { type: "string" }, description: { type: "string" } }, required: ["accountId"] } },
            },
            required: ["type"],
          },
        },
      },
      required: ["summary", "actions"],
    },
  },
];
