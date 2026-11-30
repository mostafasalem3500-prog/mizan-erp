"""3.69: the built-in assistant — «why did the profit fall?» taken apart (volume, margin, expenses; invoices and their
average; the items, customers and accounts that moved), the newer modules it now answers about (CRM, targets and
incentives, commissions, assets, maintenance, fleet, item costs), and what it understands: a misspelt word, an amount
said in words, several figures asked at once, everyday Gulf and Egyptian wording, and «why?» right after a figure.
Every expected figure is computed by hand in the comment beside it."""
import sys, os, time, datetime, calendar; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import *
import lib
EG='3200' in B; R=0.14 if EG else 0.15; NAT='EGYPTIAN' if EG else 'SAUDI'
T=datetime.date.today(); d=T.isoformat()
PM=(T.replace(day=1)-datetime.timedelta(days=1)).replace(day=1); pm=PM.isoformat()   # the first day of the month before
ADDR={'street':'طريق الملك فهد','buildingNo':'1234','district':'العليا','city':'الرياض','postalCode':'12211','phone':'0501234567'}
t=register('r369ai'); c=lambda *a,**k: call(*a,tok=t,**k)
def ask(text, conv=None, tok=None):
    r=call('/ai/chat',{'text':text, **({'conversationId':conv} if conv else {})},tok=tok or t); return r, r['view'][-1]
A=c('/accounts')['rows']; acc={x.get('systemKey'):x for x in A if x.get('systemKey')}; BANK=acc['BANK']['id']
c('/journals',{'date':pm,'memo':'رأس المال','lines':[{'accountId':BANK,'debit':500000,'credit':0},{'accountId':acc['CAPITAL']['id'],'debit':0,'credit':500000}]})
rent=[x for x in A if x['type']=='EXPENSE' and not x.get('isGroup') and 'إيجار' in x['nameAr']][0]
sup=c('/partners',{'name':'مورد الأجهزة','isSupplier':True,'kind':'COMPANY','vatNumber':'300000000000003' if not EG else '200000001',**ADDR})
cA=c('/partners',{'name':'مؤسسة النور','isCustomer':True,'kind':'INDIVIDUAL','phone':'0507770001'}); cB=c('/partners',{'name':'شركة البناء الحديث','isCustomer':True,'kind':'INDIVIDUAL','phone':'0507770002'})
P1=c('/products',{'name':'مكيف سبليت','sku':'AC1','type':'STOCK','salePrice':100,'purchasePrice':50,'taxCode':'S'})
P2=c('/products',{'name':'ريموت تحكم','sku':'RM1','type':'STOCK','salePrice':55,'purchasePrice':60,'taxCode':'S'})
def buy(prod, qty, price, ref, date):
    x=c('/invoices',{'direction':'PURCHASE','kind':'INVOICE','date':date,'partnerId':sup['id'],'supplierRef':ref,'pricesIncludeVat':False,'lines':[{'productId':prod['id'],'qty':qty,'unitPrice':price,'taxCode':'S'}]}); c(f"/invoices/{x['id']}/post",{})
def sell(partner, qty, price, date):
    x=c('/invoices',{'direction':'SALE','kind':'INVOICE','date':date,'partnerId':partner['id'],'pricesIncludeVat':False,'lines':[{'productId':P1['id'],'qty':qty,'unitPrice':price,'taxCode':'S'}]}); return c(f"/invoices/{x['id']}/post",{})
def spend(amount, date): c('/journals',{'date':date,'memo':'إيجار المعرض','lines':[{'accountId':rent['id'],'debit':amount,'credit':0},{'accountId':BANK,'debit':0,'credit':amount}]})
buy(P1,100,50,'B-1',pm); buy(P2,10,60,'B-2',pm)
# the month before: two invoices of 10 × 100 (cost 50 each) → sales 2,000, cost 1,000, gross 1,000 (50%), rent 300 → operating profit 700
sell(cA,10,100,pm); sell(cB,10,100,pm); spend(300,pm)
# this month: one invoice of 12 × 80 → sales 960, cost 600, gross 360 (37.5%), rent 500 → operating profit −140
sell(cA,12,80,d); spend(500,d)

# ═════════════ «لماذا انخفض الربح؟» ═════════════
r,v=ask('لماذا انخفض الربح هذا الشهر؟'); x=v['text']
# gross moved 360 − 1,000 = −640 = volume (960 − 2,000) × 50% = −520  +  margin 960 × (37.5% − 50%) = −120
# expenses rose 500 − 300 = 200 → −200 on the net; net moved −140 − 700 = −840 = −520 − 120 − 200
ok('لماذا تغيّر الربح' in x and '−840.00' in x and '-140.00' in x and '700.00' in x,'why the profit fell: the operating profit went from 700 to −140, a fall of 840')
ok('−520.00' in x and '−120.00' in x and '50%' in x and '37.5%' in x,'…of which 520 because less was sold (at the old 50% margin) and 120 because the margin fell from 50% to 37.5%')
ok('−200.00' in x and '500.00' in x and '300.00' in x,'…and 200 because expenses rose from 300 to 500')
ok('الخلاصة' in x and 'حجم المبيعات' in x.split('الخلاصة')[1] and 'مكيف سبليت' in x and rent['nameAr'] in x,'the conclusion names the biggest cause (sales volume), the item whose profit fell and the expense that rose')
ok(v.get('suggest') and 'لماذا تغيّرت المبيعات؟' in v['suggest'],'and offers to explain the sales next')
r2_,v=ask('والمبيعات؟', r['id']); x=v['text']
# sales moved 960 − 2,000 = −1,040 = invoices (1 − 2) × 1,000 = −1,000  +  average 1 × (960 − 1,000) = −40
ok('لماذا تغيّرت المبيعات' in x and '−1,040.00' in x and '−1,000.00' in x and '−40.00' in x and 'عدد الفواتير' in x.split('الخلاصة')[1],'«والمبيعات؟» continues: −1,040 = −1,000 from one invoice fewer and −40 from a smaller average invoice')
ok('شركة البناء الحديث' in x and 'ولم يشتروا في هذه: 1' in x,'the customer who stopped buying is named, and counted as one who bought before and not now')
r,v=ask('ما سبب ارتفاع المصروفات؟'); x=v['text']
ok('لماذا تغيّرت المصروفات' in x and '+200.00' in x and rent['nameAr'] in x.split('الخلاصة')[1],'why expenses rose: +200, most of it in the rent account')
r,v=ask('كم صافي الربح هذا الشهر؟'); ok('-140.00' in v['text'],'the figure itself')
r,v=ask('لماذا؟', r['id']); ok('لماذا تغيّر الربح' in v['text'] and '−840.00' in v['text'],'«لماذا؟» right after the figure explains it for the same period')
r,v=ask('قارن هذا الشهر بالشهر الماضي'); r,v=ask('ما السبب؟', r['id']); ok('لماذا تغيّر الربح' in v['text'] and '−520.00' in v['text'],'and «ما السبب؟» after a comparison explains the two periods compared')

r,v=ask('لماذا تغيّرت المبيعات اليوم؟'); ok('لا مبيعات في فترة المقارنة' in v['text'] and '960.00' in v['text'] and 'متوسط الفاتورة' not in v['text'],'against a day with no sales at all there is nothing to split: it says so instead of inventing a cause')
# a second establishment: 1,000 sold yesterday in one invoice, 400 today in one → today is 60% down on the day before
t2=register('r369ai2'); c2=lambda *a,**k: call(*a,tok=t2,**k); Y=(T-datetime.timedelta(days=1)).isoformat()
s2=c2('/partners',{'name':'مورد','isSupplier':True,'kind':'COMPANY','vatNumber':'300000000000003' if not EG else '200000001',**ADDR}); k2=c2('/partners',{'name':'عميل اليوم','isCustomer':True,'kind':'INDIVIDUAL','phone':'0507770009'})
q2=c2('/products',{'name':'مروحة','sku':'F1','type':'STOCK','salePrice':100,'purchasePrice':50,'taxCode':'S'})
x=c2('/invoices',{'direction':'PURCHASE','kind':'INVOICE','date':Y,'partnerId':s2['id'],'supplierRef':'Z-1','pricesIncludeVat':False,'lines':[{'productId':q2['id'],'qty':50,'unitPrice':50,'taxCode':'S'}]}); c2(f"/invoices/{x['id']}/post",{})
for qty_,dt in ((10,Y),(4,d)):
    x=c2('/invoices',{'direction':'SALE','kind':'INVOICE','date':dt,'partnerId':k2['id'],'pricesIncludeVat':False,'lines':[{'productId':q2['id'],'qty':qty_,'unitPrice':100,'taxCode':'S'}]}); c2(f"/invoices/{x['id']}/post",{})
r,v=ask('كم المبيعات اليوم؟',tok=t2); ok('400.00' in v['text'] and '60%' in v['text'] and v.get('suggest') and v['suggest'][0]=='لماذا تغيّرت المبيعات؟','a figure that moved much against the period before offers «why?» first')
r,v=ask('لماذا؟', r['id'], tok=t2); x=v['text']
# 400 − 1,000 = −600: the same one invoice each day (0 from their number), all of it from the smaller invoice
ok('لماذا تغيّرت المبيعات' in x and '−600.00' in x and 'اليوم الذي قبله' in x and 'متوسط قيمة الفاتورة' in x.split('الخلاصة')[1],'«لماذا؟» sets today against the day before: −600, all from a smaller invoice')

# ═════════════ what it understands ═════════════
r,v=ask('كم المبيعت هذا الشهر'); ok('960.00' in v['text'] and 'قرأت «المبيعت» على أنها «المبيعات»' in v['text'],'a misspelt word is read as the word it is one slip from — and the answer says so')
r,v=ask('كم المصروفت هذا الشهر؟'); ok('500.00' in v['text'] and 'قرأت' in v['text'],'the same for «المصروفت»')
r,v=ask('رصيد العميل مؤسسة النور'); ok('قرأت' not in v['text'] and 'مؤسسة النور' in v['text'],'a name is never «corrected»')
r,v=ask('كم المبيعات والمصروفات والربح هذا الشهر؟'); ok('960.00' in v['text'] and '500.00' in v['text'] and '-140.00' in v['text'],'several figures asked at once → all of them in one answer')
r,v=ask('كام المبيعات النهارده'); ok('960.00' in v['text'] and 'اليوم' in v['text'],'Egyptian wording: «كام … النهارده»')
r,v=ask('وش وضع الفرص عندنا'); ok('لا فرص ولا عملاء محتملون' in v['text'],'Gulf wording: «وش وضع الفرص» reaches the relationship with customers')
r,v=ask('فاتورة كهرباء بمبلغ خمسة آلاف ريال شامل الضريبة من البنك'); p=v.get('plan')
ok(p and near(p['preview'][0]['total'],5000),'an amount said in words («خمسة آلاف») is understood: a plan for 5,000')
r,v=ask('إيجار ألفين وخمسمية ريال غير شامل الضريبة من البنك'); p=v.get('plan')
ok(p and near(p['preview'][0]['total'],round(2500*(1+R),2)),'«ألفين وخمسمية» is 2,500 before tax')
r,v=ask('قرطاسية خمسمية ريال شامل الضريبة نقداً'); p=v.get('plan'); ok(p and near(p['preview'][0]['total'],500),'hundreds said beside the currency («خمسمية ريال») are an amount too')
r,v=ask('كم حققت المبيعات هذا الشهر؟'); ok('960.00' in v['text'] and 'غير مربوط' not in v['text'],'«كم حققت المبيعات» is about sales, not about one\'s own target')
r,v=ask('ألف شكر لك'); ok(not v.get('plan') and not r['pending'],'«ألف شكر» is not an amount')
r,v=ask('هل تجاوزنا الهدف'); ok(v.get('suggest') and 'ما نسبة تحقيق الأهداف؟' in v['suggest'],'a question it has no rule for is answered with the nearest things it can answer')
r,v=ask('ماذا تستطيع؟'); ok('العملاء والتحصيل' in v['text'] and 'الأصول والصيانة' in v['text'] and 'الموظفون والحوافز' in v['text'],'«ماذا تستطيع؟» lists what it answers, area by area')

# ═════════════ the newer modules ═════════════
st={s['name']:s for s in c('/crm/meta')['stages']}
c('/crm/opportunities',{'title':'توريد مكيفات للمبنى الجديد','partnerId':cA['id'],'amount':10000,'stageId':st['تفاوض']['id']}); c('/crm/opportunities',{'title':'عقد صيانة سنوي','partnerId':cB['id'],'amount':20000,'stageId':st['جديدة']['id']})
c('/crm/leads',{'name':'سعد القحطاني','phone':'0553334455','source':'CALL'})
r,v=ask('ما حالة فرص البيع؟'); x=v['text']
# open 2 worth 30,000; weighted 10,000 × 75% + 20,000 × 10% = 9,500
ok('**2**' in x and '30,000.00' in x and '9,500.00' in x and 'تفاوض (75%): 1' in x and '1 قيد المتابعة' in x,'CRM: two open opportunities worth 30,000, 9,500 weighted by stage, and one lead in hand')
r,v=ask('كم عدد العملاء المحتملين'); ok('علاقات العملاء' in v['text'],'another way of asking reaches the same answer')
r,v=ask('كيف أضيف عميلاً محتملاً؟'); ok('30,000.00' not in v['text'],'«كيف …» is a how-to question, not a request for figures')
r,v=ask('ما نسبة تحقيق الأهداف؟'); ok('لا برامج حوافز مفعّلة' in v['text'] and '/incentives' in v['text'],'no schemes yet: it says where to start')
e1=c('/employees',{'name':'سالم المبيعات','basic':5000,'gosi':False,'nationality':NAT,'department':'المبيعات','hireDate':(T-datetime.timedelta(days=400)).isoformat()})
S=c('/incentives',{'name':'حافز المبيعات الشهري','period':'MONTH','basis':'FIXED','basisValue':1000,'kpis':[{'source':'COMPANY_SALES','weight':100}],'curve':{'mode':'LINEAR'}})
c(f"/incentives/{S['id']}/members",{'members':[{'employeeId':e1['id']}]},m='PUT')
c(f"/incentives/{S['id']}/targets",{'period':d,'rows':[{'employeeId':e1['id'],'kpi':S['kpis'][0]['key'],'target':1920}]},m='PUT')
r,v=ask('ما نسبة تحقيق الأهداف؟'); x=v['text']
# the establishment sold 960 this month against a target of 1,920 → 50% → pays 50% of 1,000 = 500
ok('حافز المبيعات الشهري' in x and '**50%**' in x and '**500.00**' in x and '1,000.00' in x,'incentives: 960 of a 1,920 target is 50%, and 500 of the 1,000 is expected')
r,v=ask('كم هدفي؟'); ok('غير مربوط' in v['text'],'«كم هدفي؟» from a user who is no representative: told how to be linked')
r,v=ask('كم عمولات المندوبين هذا الشهر؟'); ok('لا مندوبين مسجلين' in v['text'],'commissions with no representatives')
rep=c('/sales-reps',{'name':'سالم المبيعات','employeeId':e1['id'],'commissionPct':5,'commissionBasis':'NET'})
x=c('/invoices',{'direction':'SALE','kind':'INVOICE','date':d,'partnerId':cB['id'],'salesRepId':rep['id'],'pricesIncludeVat':False,'lines':[{'productId':P1['id'],'qty':5,'unitPrice':100,'taxCode':'S'}]}); c(f"/invoices/{x['id']}/post",{})
r,v=ask('كم عمولات المندوبين هذا الشهر؟'); x=v['text']
# he sold 500 at 5% → 25
ok('سالم المبيعات' in x and '500.00' in x and '**25.00**' in x,'commissions: 5% of the 500 he sold is 25')
r,v=ask('مين افضل مندوب الشهر ده'); ok('عمولات المندوبين' in v['text'] and 'سالم المبيعات' in v['text'],'«مين افضل مندوب» in Egyptian wording')
r,v=ask('ما حالة الأصول الثابتة؟'); ok('لا أصول ثابتة مسجلة' in v['text'],'no assets yet')
c('/assets',{'name':'سيارة توزيع','acquisitionDate':pm,'cost':60000,'usefulLifeMonths':60,'payAccountId':BANK})
r,v=ask('ما حالة الأصول الثابتة؟'); x=v['text']
ok('1 أصلاً' in x and '60,000.00' in x and 'صافي القيمة الدفترية' in x and 'سجل الأصول مطابق للأستاذ' in x,'assets: one asset of 60,000, the register agreeing with the ledger')
r,v=ask('كم الإهلاك الشهري؟'); ok('الأصول الثابتة' in v['text'] and '1,000.00' in v['text'],'«كم الإهلاك الشهري؟»: 60,000 over 60 months is 1,000 a month')
r,v=ask('ما حالة الصيانة؟'); ok('لا معدات مسجلة' in v['text'],'maintenance with nothing registered says where to start')
r,v=ask('كم استهلاك الوقود هذا الشهر؟'); ok('لا مركبات مسجلة' in v['text'] and 'أين تذهب المصروفات' in v['text'],'fleet with no vehicles: and points at the expense account if that was meant')
r,v=ask('ما الأصناف التي تُباع بأقل من تكلفتها؟'); x=v['text']
ok('تكاليف وهوامش الأصناف' in x and 'ريموت تحكم' in x and 'التكلفة 60.00' in x and 'سعرها أقل من تكلفتها (1)' in x,'item costs: the one item priced under what it costs')
r,v=ask('تحليل هوامش الاصناف'); ok('تكاليف وهوامش الأصناف' in v['text'],'another wording for the same')

# ═════════════ permissions ═════════════
mail=f"s{time.time_ns()}@t.sa"; c('/users',{'email':mail,'fullName':'بائع','password':'Passw0rd!','role':'SALES'})
ts=call('/auth/login',{'email':mail,'password':'Passw0rd!'})['token']
r,v=ask('لماذا انخفض الربح؟',tok=ts); ok('صلاحيتك' in v['text'] and '840' not in v['text'],'a user who may not read the reports is not told why the profit fell')
r,v=ask('ما حالة الأصول الثابتة؟',tok=ts); ok('صلاحيتك' in v['text'] and '60,000' not in v['text'],'nor the assets')
r,v=ask('ما نسبة تحقيق الأهداف؟',tok=ts); ok('صلاحيتك' in v['text'] and '500.00' not in v['text'],'nor the others\' incentives')
r,v=ask('كم عمولتي؟',tok=ts); ok('غير مربوط' in v['text'] and '25.00' not in v['text'],'his own commission: he is no representative, and the others\' is not shown')
r,v=ask('ما حالة فرص البيع؟',tok=ts); ok('30,000.00' in v['text'],'the opportunities he may see, he sees')
c('/crm/settings',{'ownOnly':True},m='PUT')
r,v=ask('ما حالة فرص البيع؟',tok=ts); ok('30,000.00' not in v['text'],'and once the establishment limits each to his own, the assistant obeys the same limit')
# the establishment-wide counts follow the same limit: the alerts and the operations board
c('/crm/opportunities',{'title':'فرصة فات موعدها','partnerId':cA['id'],'amount':4000,'expectedClose':(T-datetime.timedelta(days=3)).isoformat()})
al=lambda tok: [a for a in call('/alerts',tok=tok)['items'] if str(a.get('to','')).startswith('/crm')]
ok(len(al(t))>=1 and al(ts)==[],'an opportunity past its date alerts whoever sees them all — not the representative limited to his own')
ob=lambda tok: [s['key'] for s in call(f'/dashboard/operations?from={d}&to={d}',tok=tok)['sections']]
ok('crm' in ob(t) and 'crm' not in ob(ts) and 'sales' in ob(ts),'and the operations board shows him sales, not everyone\'s pipeline')
cal=lambda tok: [e for e in call(f"/calendar?from={(T-datetime.timedelta(days=10)).isoformat()}&to={(T+datetime.timedelta(days=40)).isoformat()}",tok=tok)['events'] if e['type']=='crm']
ok(len(cal(t))>=1 and cal(ts)==[],'nor does his calendar hold the closing dates of opportunities that are not his')
c('/crm/settings',{'ownOnly':False},m='PUT'); ok('crm' in ob(ts) and len(al(ts))>=1 and len(cal(ts))>=1,'with the limit off he sees them again')
print('FAILS', lib.fails); sys.exit(1 if lib.fails else 0)
