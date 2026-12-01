"""Posting audit with made-up figures — a fictitious contractor («شركة الأفق للمقاولات») runs a season of work through the
program: buying and selling stock, rent, an owner's contract with its advance and certificates, a subcontract, a
certificate posted in error and cancelled, a requisition through to the supplier's invoice, two fixed assets (impairment
and its reversal, part of an asset sold), a fine paid for a driver, a dollar payable revalued, retention collected.
After every step the movement of EVERY account is compared with what accounting requires (computed by hand beside it),
and the books are checked against their sub-ledgers. At the end: the trial balance, the VAT return against the ledger.
OUT=path.json writes the steps for the report page (tools/demo/report_371.py)."""
import sys, os, json, datetime, calendar; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import *
import lib
EG='3200' in B; R=0.14 if EG else 0.15; CUR='جنيه' if EG else 'ريال'
T=datetime.date.today(); TD=T.isoformat(); D=lambda n=0: (T+datetime.timedelta(days=n)).isoformat()
def month_start(back):
    y,m=T.year,T.month-back
    while m<=0: m+=12; y-=1
    return datetime.date(y,m,1)
def plus_months(d, n):
    y,m=d.year,d.month-1+n; y+=m//12; m=m%12+1; return datetime.date(y,m,min(d.day,calendar.monthrange(y,m)[1]))
t=register('audit371'); c=lambda *a,**k: call(*a,tok=t,**k)
STEPS=[]; NAMES={}
def accs(): return {x.get('systemKey'):x for x in c('/accounts')['rows'] if x.get('systemKey')}
def bals():
    tb=c(f'/reports/trial-balance?from=2000-01-01&to={TD}')
    for r in tb['rows']: NAMES[r['id']]=(r.get('code'), r.get('nameAr') or r.get('name'))
    return {r['id']:round(float(r['closingDr'])-float(r['closingCr']),2) for r in tb['rows']}, tb['balanced']
prev,_=bals()
def resolve(want):
    K=accs(); out={}
    for k,v in want.items():
        aid=K[k]['id'] if k in K else k
        out[aid]=round(out.get(aid,0)+v,2)
    return {k:v for k,v in out.items() if abs(v)>0.004}
def step(name, want, note=''):
    """want: {system key or account id: movement (debit +, credit −)}; every other account must not move."""
    global prev
    now,balanced=bals(); want=resolve(want)
    moved={k:round(now.get(k,0)-prev.get(k,0),2) for k in set(now)|set(prev) if abs(now.get(k,0)-prev.get(k,0))>0.004}
    good=balanced and set(moved)==set(want) and all(near(moved[k],v,0.011) for k,v in want.items())
    ig=c('/reports/integrity'); bad=[x['name'] for x in ig['checks'] if not x['ok']]
    lab=lambda k: f"{NAMES.get(k,('',k))[0]} {NAMES.get(k,('',k))[1]}"
    ok(good, name+('' if good else f"  got {{{', '.join(f'{lab(k)}: {v}' for k,v in moved.items())}}}  want {{{', '.join(f'{lab(k)}: {v}' for k,v in want.items())}}}"))
    ok(not bad, '   books tie to sub-ledgers after: '+name+(' ✗ '+'; '.join(bad) if bad else ''))
    STEPS.append({'name':name,'note':note,'ok':good and not bad,'lines':[{'code':NAMES.get(k,('',''))[0],'account':NAMES.get(k,('',k))[1],'want':want.get(k,0),'got':moved.get(k,0)} for k in sorted(set(want)|set(moved), key=lambda k: -(want.get(k) or moved.get(k) or 0))]})
    prev=now
def refused(fn,name):
    try: fn(); ok(False,name)
    except E as e: ok(str(e)[:3] in ('400','409','403'), name+' → refused')
ADDR={'street':'شارع العزيزية','buildingNo':'2481','district':'العزيزية','city':'مكة المكرمة','postalCode':'24243','phone':'0551234567'}
VAT=lambda i: ('3000000000%04d3' % i) if not EG else str(200000000+i)
K0=accs(); BANK=K0['BANK']['id']
L=lambda p,q,u: {'productId':p['id'],'qty':q,'unitPrice':u,'taxCode':'S'}
def inv(direction, pid, lines, date, **k):
    i=c('/invoices',{'direction':direction,'kind':'INVOICE','date':date,'partnerId':pid,'lines':lines,**k}); return c(f"/invoices/{i['id']}/post",{})

# ═════════ 0. opening ═════════
c('/journals',{'date':month_start(10).isoformat(),'memo':'رأس المال المدفوع','lines':[{'accountId':BANK,'debit':1000000,'credit':0},{'accountId':K0['CAPITAL']['id'],'debit':0,'credit':1000000}]})
step('رأس المال: 1,000,000 في البنك',{'BANK':1000000,'CAPITAL':-1000000})
sup=c('/partners',{'name':'مؤسسة مواد البناء','isSupplier':True,'kind':'COMPANY','vatNumber':VAT(1),**ADDR})
cus=c('/partners',{'name':'شركة الإعمار التجارية','isCustomer':True,'kind':'COMPANY','vatNumber':VAT(2),**ADDR})
own=c('/partners',{'name':'شركة الروضة العقارية (المالك)','isCustomer':True,'kind':'COMPANY','vatNumber':VAT(3),**ADDR})
sbc=c('/partners',{'name':'مؤسسة الكهرباء المتقدمة (مقاول باطن)','isSupplier':True,'kind':'COMPANY','vatNumber':VAT(4),**ADDR})
cem=c('/products',{'name':'إسمنت (كيس)','sku':'CEM-A','type':'STOCK','salePrice':26,'purchasePrice':20,'taxCode':'S'})
reb=c('/products',{'name':'حديد تسليح (طن)','sku':'RB-A','type':'STOCK','salePrice':3000,'purchasePrice':2500,'taxCode':'S'})

# ═════════ 1. trading ═════════
inv('PURCHASE',sup['id'],[L(cem,100,20),L(reb,10,2500)],D(-60),supplierRef='MB-1001')
# 100 × 20 + 10 × 2,500 = 27,000
step('شراء مواد آجل: 100 كيس إسمنت × 20 + 10 طن حديد × 2,500 = 27,000 + الضريبة',{'INVENTORY':27000,'VAT_IN':27000*R,'AP':-27000*(1+R)})
c('/payments',{'direction':'OUT','partnerId':sup['id'],'date':D(-58),'amount':round(27000*(1+R),2),'accountId':BANK})
step('سداد المورد بالكامل من البنك',{'AP':27000*(1+R),'BANK':-27000*(1+R)})
c('/expenses',{'date':D(-57),'accountId':K0['RENT']['id'],'description':'إيجار مستودع الموقع','amount':5000,'taxCode':'S','amountIncludesVat':False,'payAccountId':BANK})
step('مصروف إيجار 5,000 + الضريبة من البنك',{'RENT':5000,'VAT_IN':5000*R,'BANK':-5000*(1+R)})
inv('SALE',cus['id'],[L(reb,5,3000)],D(-55))
# 5 × 3,000 = 15,000 revenue; cost 5 × 2,500 = 12,500
step('بيع 5 طن حديد × 3,000 آجل (التكلفة 5 × 2,500)',{'AR':15000*(1+R),'SALES':-15000,'VAT_OUT':-15000*R,'COGS':12500,'INVENTORY':-12500})
c('/payments',{'direction':'IN','partnerId':cus['id'],'date':D(-50),'amount':10000,'accountId':BANK})
step('تحصيل 10,000 من العميل',{'BANK':10000,'AR':-10000})

# ═════════ 2. the owner's contract ═════════
prj=c('/projects',{'name':'مبنى الروضة الإداري','kind':'PROJECT','partnerId':own['id'],'contractValue':500000,'budget':380000})
k=c('/contracts',{'title':'إنشاء مبنى الروضة الإداري','partnerId':own['id'],'projectId':prj['id'],'contractDate':D(-48),'advancePct':10,'retentionPct':5,'warrantyMonths':12,
    'items':[{'code':'1','description':'حفر وردم','unit':'م3','qty':4000,'rate':30},{'code':'2','description':'خرسانة مسلحة','unit':'م3','qty':600,'rate':500},{'code':'3','description':'تشطيبات','unit':'مقطوعية','qty':1,'rate':80000}]})
# 4,000 × 30 + 600 × 500 + 80,000 = 120,000 + 300,000 + 80,000 = 500,000
ok(k['value']==500000,'contract value 500,000')
k=c(f"/contracts/{k['id']}/activate",{}); step('اعتماد العقد: لا قيد',{})
I={x['code']:x['id'] for x in k['items']}
k=c(f"/contracts/{k['id']}/advance",{'date':D(-47)})
step('فاتورة الدفعة المقدمة 10% = 50,000: التزام على المنشأة لا إيراد',{'AR':50000*(1+R),'CONTRACT_ADVANCES':-50000,'VAT_OUT':-50000*R})
c('/payments',{'direction':'IN','partnerId':own['id'],'date':D(-46),'amount':round(50000*(1+R),2),'accountId':BANK,'allocations':[{'invoiceId':k['advance']['invoiceId'],'amount':round(50000*(1+R),2)}]})
step('تحصيل الدفعة المقدمة',{'BANK':50000*(1+R),'AR':-50000*(1+R)})
cert=lambda cum, date: c(f"/contracts/{k['id']}/certificates",{'date':date,'lines':[{'itemId':I[a],'cumQty':q} for a,q in cum.items()]})
c1=cert({'1':4000},D(-40)); c1=c(f"/contract-certificates/{c1['id']}/post",{})
# work 4,000 × 30 = 120,000; recovery 10% = 12,000 (+ its tax); retention 5% = 6,000
step('المستخلص 1: أعمال 120,000 — استرداد 12,000 من الدفعة ومحتجزات 6,000',
     {'AR':120000*(1+R)-12000*(1+R)-6000,'CONTRACT_REVENUE':-120000,'VAT_OUT':-(120000-12000)*R,'CONTRACT_ADVANCES':12000,'RETENTION_REC':6000},
     f"الصافي المستحق = 120,000 × {1+R:g} − 12,000 × {1+R:g} − 6,000 = {c1['netDue']:,.2f}")
c('/payments',{'direction':'IN','partnerId':own['id'],'date':D(-35),'amount':c1['netDue'],'accountId':BANK,'allocations':[{'invoiceId':c1['invoiceId'],'amount':c1['netDue']}]})
step('تحصيل صافي المستخلص 1',{'BANK':c1['netDue'],'AR':-c1['netDue']})

# ═════════ 3. the subcontract ═════════
s=c('/contracts',{'side':'SUBCONTRACT','title':'الأعمال الكهربائية — مبنى الروضة','partnerId':sbc['id'],'projectId':prj['id'],'contractDate':D(-45),'retentionPct':10,'items':[{'code':'E','description':'تمديدات وتركيبات','unit':'مقطوعية','qty':1,'rate':200000}]})
s=c(f"/contracts/{s['id']}/activate",{})
sc=c(f"/contracts/{s['id']}/certificates",{'date':D(-33),'lines':[{'itemId':s['items'][0]['id'],'cumQty':0.25}]}); sc=c(f"/contract-certificates/{sc['id']}/post",{})
# 25% of 200,000 = 50,000; retention 10% = 5,000 we hold
step('مستخلص مقاول الباطن: 25% = 50,000 تكلفة على المشروع — نحجز له 5,000',{'SUBCONTRACT_COST':50000,'VAT_IN':50000*R,'AP':-(50000*(1+R)-5000),'RETENTION_PAY':-5000})
c('/payments',{'direction':'OUT','partnerId':sbc['id'],'date':D(-30),'amount':sc['netDue'],'accountId':BANK})
step('صرف صافي مستحق مقاول الباطن',{'AP':sc['netDue'],'BANK':-sc['netDue']})

# ═════════ 4. a certificate posted in error, cancelled, posted again ═════════
c2=cert({'2':200},D(-25)); c2=c(f"/contract-certificates/{c2['id']}/post",{})
# 200 × 500 = 100,000; recovery 10,000; retention 5,000
step('المستخلص 2 (خطأ): 200 م3 خرسانة = 100,000',{'AR':100000*(1+R)-10000*(1+R)-5000,'CONTRACT_REVENUE':-100000,'VAT_OUT':-(100000-10000)*R,'CONTRACT_ADVANCES':10000,'RETENTION_REC':5000})
c(f"/contract-certificates/{c2['id']}/cancel",{'reason':'الكمية المعتمدة من الاستشاري 180 م3 لا 200','date':D(-24)})
step('إلغاء المستخلص 2: إشعار دائن بفاتورته، إشعار مدين يعيد الاسترداد، وعكس محتجزاته — كل الأرصدة تعود',{'AR':-(100000*(1+R)-10000*(1+R)-5000),'CONTRACT_REVENUE':100000,'VAT_OUT':(100000-10000)*R,'CONTRACT_ADVANCES':-10000,'RETENTION_REC':-5000})
c2b=cert({'2':180},D(-23)); c2b=c(f"/contract-certificates/{c2b['id']}/post",{})
# 180 × 500 = 90,000; recovery 9,000; retention 4,500
step('المستخلص 2 مصححاً: 180 م3 = 90,000',{'AR':90000*(1+R)-9000*(1+R)-4500,'CONTRACT_REVENUE':-90000,'VAT_OUT':-(90000-9000)*R,'CONTRACT_ADVANCES':9000,'RETENTION_REC':4500})
k=c(f"/contracts/{k['id']}")
ok(k['advance']['outstanding']==29000 and k['retention']['balance']==10500 and k['certifiedValue']==210000,'the contract: 50,000 − 12,000 − 9,000 = 29,000 advance left; retention 6,000 + 4,500 = 10,500; certified 210,000')

# ═════════ 5. a requisition to the supplier's invoice ═════════
rq=c('/purchase-requests',{'date':D(-21),'department':'الموقع','neededBy':D(-10),'costCenterId':prj['id'],'lines':[{'productId':cem['id'],'qty':50}],'submit':True})
rq=c(f"/purchase-requests/{rq['id']}/approve",{}); rq=c(f"/purchase-requests/{rq['id']}/rfq",{'supplierIds':[sup['id']]})
c(f"/purchase-requests/{rq['id']}/quotes/{rq['quotes'][0]['id']}",{'prices':{'1':19},'leadDays':2},m='PUT')
rq=c(f"/purchase-requests/{rq['id']}/award",{'mode':'SUPPLIER','quoteId':rq['quotes'][0]['id']})
step('طلب شراء ← اعتماد ← عرض سعر ← ترسية ← أمر شراء: مستندات متابعة بلا قيد',{})
iv=c(f"/invoices/{rq['orders'][0]['id']}/convert",{'kind':'INVOICE'})
c(f"/invoices/{iv['id']}",{'direction':'PURCHASE','kind':'INVOICE','date':D(-18),'partnerId':sup['id'],'supplierRef':'MB-1044','lines':[L(cem,50,19)]},m='PUT'); c(f"/invoices/{iv['id']}/post",{})
step('فاتورة المورد من أمر الشراء: 50 كيس × 19 = 950',{'INVENTORY':950,'VAT_IN':950*R,'AP':-950*(1+R)})

# ═════════ 6. fixed assets ═════════
m0=month_start(9); m6=plus_months(m0,6); m9=plus_months(m0,9)
exc=c('/assets',{'name':'حفار هيدروليكي','acquisitionDate':m0.isoformat(),'cost':108000,'usefulLifeMonths':60,'payAccountId':BANK})
X=c(f"/assets/{exc['id']}")
step('شراء حفار 108,000 من البنك',{X['assetAccountId']:108000,'BANK':-108000})
c(f"/assets/{exc['id']}/impairment",{'date':m6.isoformat(),'amount':10800})
# six months first: 108,000 ÷ 60 = 1,800 × 6 = 10,800; then impairment 10,800 to accumulated depreciation
step(f'اضمحلال الحفار 10,800 في {m6}: يُرحَّل إهلاك ستة أشهر أولاً (1,800 × 6)',{X['depExpAccountId']:10800,X['accDepAccountId']:-21600,'IMPAIRMENT_LOSS':10800},'القيمة الدفترية بعده 86,400 على 54 شهراً = 1,600 شهرياً')
c(f"/assets/{exc['id']}/impairment-reversal",{'date':m9.isoformat(),'amount':6000})
# three months at 1,600 = 4,800; the reversal 6,000 (cap 10,800 − 10,800 × 3/54 = 10,200)
step(f'عكس 6,000 من الاضمحلال في {m9}: إهلاك 3 أشهر × 1,600 أولاً',{X['depExpAccountId']:4800,X['accDepAccountId']:-4800+6000,'IMPAIRMENT_REVERSAL':-6000})
pcs=c('/assets',{'name':'أجهزة حاسب للموقع','acquisitionDate':m0.isoformat(),'cost':60000,'usefulLifeMonths':60,'payAccountId':BANK}); P=c(f"/assets/{pcs['id']}")
c(f"/assets/{pcs['id']}",{'quantity':10},m='PUT')
step('شراء 10 أجهزة حاسب 60,000 من البنك',{P['assetAccountId']:60000,'BANK':-60000})
pd=c(f"/assets/{pcs['id']}/partial-dispose",{'date':plus_months(m0,6).replace(day=15).isoformat(),'qty':3,'proceeds':15000,'vatAmount':round(15000*R,2),'accountId':BANK})
# 6 months × 1,000 first; 3 of 10: cost 18,000, accumulated 6,000 × 3/10 = 1,800 → carrying 16,200; sold 15,000 → loss 1,200
step('بيع 3 من 10 أجهزة بـ 15,000 + الضريبة: خسارة 1,200',{P['depExpAccountId']:6000,P['accDepAccountId']:-6000+1800,P['assetAccountId']:-18000,'BANK':15000*(1+R),'VAT_OUT':-15000*R,'GENERAL_EXPENSE':1200},'التكلفة الخارجة 18,000 − مجمعها 1,800 = 16,200، والمتحصل 15,000')

# ═════════ 7. a fine the driver bears ═════════
nat='EGYPTIAN' if EG else 'SAUDI'
emp=c('/employees',{'name':'سائق الموقع','nationality':nat,'hireDate':D(-300),'basic':4000,'housing':0,'transport':0,'otherAllow':0,'gosi':False})
v=c('/fleet/vehicles',{'plate':'ط ح ر 7710','make':'تويوتا','model':'هايلكس','year':2024,'type':'PICKUP','fuelType':'DIESEL','odometer':12000,'driverName':'سائق الموقع','employeeId':emp['id']})
f=c('/fleet/incidents',{'vehicleId':v['id'],'kind':'VIOLATION','date':D(-12),'reference':'V-7710','description':'تجاوز السرعة','amount':900,'borneBy':'DRIVER','employeeId':emp['id']})
c(f"/fleet/incidents/{f['id']}/pay",{'payAccountId':BANK,'installment':300})
step('مخالفة على السائق 900 تُدفع عنه: سلفة عليه (تُخصم 300 شهرياً) لا مصروف',{'EMP_ADVANCES':900,'BANK':-900})

# ═════════ 8. a dollar payable revalued ═════════
r1,r2=(48.0,49.0) if EG else (3.75,3.80)
c('/currencies',{'code':'USD','rate':r1,'date':D(-20)})
fs=c('/partners',{'name':'Heavy Parts Inc','isSupplier':True,'kind':'COMPANY','country':'US','city':'Houston','phone':'+17135550100','currency':'USD'})
x=c('/invoices',{'direction':'PURCHASE','kind':'INVOICE','date':D(-20),'partnerId':fs['id'],'currency':'USD','exchangeRate':r1,'lines':[{'description':'قطع غيار مستوردة','qty':1,'unitPrice':2000,'taxCode':'Z'}]}); c(f"/invoices/{x['id']}/post",{})
step(f'فاتورة مورد بالدولار: 2,000 × {r1} = {2000*r1:,.0f}',{'PURCHASE_EXPENSE':2000*r1,'AP':-2000*r1})
c('/currencies/USD',{'rate':r2,'date':D(0)},m='PUT')
run=c('/fx-revaluations',{'date':D(0)})
# the payable is now 2,000 × r2: a loss of 2,000 × (r2 − r1), in a valuation account beside the payables
step(f'إعادة تقييم آخر الفترة بسعر {r2}: خسارة غير محققة {2000*(r2-r1):,.0f} (تُعكس غداً)',{'FX_UNREAL_LOSS':2000*(r2-r1),'FX_REVAL_AP':-2000*(r2-r1)})
c(f"/fx-revaluations/{run['id']}/cancel",{}); step('إلغاء التقييم من شاشته: يُعكس بتاريخه',{'FX_UNREAL_LOSS':-2000*(r2-r1),'FX_REVAL_AP':2000*(r2-r1)})

# ═════════ 9. retention collected ═════════
c(f"/contracts/{k['id']}/retention/release",{'amount':6000,'accountId':BANK,'date':D(-1)})
step('تحصيل 6,000 من المحتجزات من المالك',{'BANK':6000,'RETENTION_REC':-6000})

# ═════════ the books at the end ═════════
tb=c(f'/reports/trial-balance?from=2000-01-01&to={TD}')
ok(tb['balanced'],'the trial balance is balanced')
Kf=accs(); now,_=bals()
vr=c(f"/reports/vat?from={month_start(10).isoformat()}&to={TD}")
flat=json.dumps(vr, ensure_ascii=False)
out_led=-now.get(Kf['VAT_OUT']['id'],0); in_led=now.get(Kf['VAT_IN']['id'],0)
# output tax by hand: (15,000 + 50,000 + 108,000 + 81,000 + 15,000) × R — sale, advance, certificates net of recovery (the
# cancelled one nets to nothing), the computers sold
want_out=round((15000+50000+(120000-12000)+(90000-9000)+15000)*R,2)
# input tax: (27,000 + 5,000 + 50,000 + 950) × R
want_in=round((27000+5000+50000+950)*R,2)
ok(near(out_led,want_out) and near(in_led,want_in),f'output tax in the ledger {out_led:,.2f} = by hand {want_out:,.2f}; input tax {in_led:,.2f} = {want_in:,.2f}')
ok(near(vr['outputVat'],want_out) and near(vr['inputVat'],want_in) and vr['reconciled'],f"the VAT return: output {vr['outputVat']:,.2f}, input {vr['inputVat']:,.2f}, and it reconciles with the ledger")

ig=c('/reports/integrity'); ok(ig['ok'],'every sub-ledger ties to the ledger at the end '+str([x['name'] for x in ig['checks'] if not x['ok']][:3]))
k=c(f"/contracts/{k['id']}")
ok(k['project'] and near(k['project']['revenue'],210000) and near(k['project']['cost'],50000),'the project: revenue 210,000 (two certificates), cost 50,000 (the subcontract)')
if os.environ.get('OUT'):
    json.dump({'edition':'EG' if EG else 'SA','vat':R,'currency':CUR,'date':TD,'steps':STEPS,'trial':[{'code':r.get('code'),'account':r.get('nameAr'),'dr':float(r['closingDr']),'cr':float(r['closingCr'])} for r in tb['rows'] if abs(float(r['closingDr'])-float(r['closingCr']))>0.004],
               'vat':{'out':out_led,'in':in_led,'wantOut':want_out,'wantIn':want_in,'returnOut':vr['outputVat'],'returnIn':vr['inputVat']},'fails':lib.fails}, open(os.environ['OUT'],'w'), ensure_ascii=False, indent=1)
print('FAILS', lib.fails); sys.exit(1 if lib.fails else 0)
