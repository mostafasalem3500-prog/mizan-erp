"""3.68: depreciation by policy (every method, the starting conventions, additions, changes of estimate, impairment,
disposal, reversing a month), the register's own check, warehouse settings, the maintenance department and the fleet.
Every expected figure is computed by hand in the comment beside it."""
import sys, os, time, datetime, json, urllib.request, urllib.error; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import *
import lib
EG='3200' in B; R=0.14 if EG else 0.15
T=datetime.date.today(); D=lambda n=0: (T+datetime.timedelta(days=n)).isoformat()
def refused(code, fn, name, has=None):
    try: fn(); ok(False,name)
    except E as e: ok(str(code) in str(e)[:3] and (has is None or has in str(e)), name+' → '+str(e)[:90])
ADDR={'street':'طريق الملك فهد','buildingNo':'1234','district':'العليا','city':'الرياض','postalCode':'12211','phone':'0501234567'}
t=register('r368'); c=lambda *a,**k: call(*a,tok=t,**k)
A=c('/accounts')['rows']; acc={x.get('systemKey'):x for x in A if x.get('systemKey')}
def bal(account_id, frm='2024-01-01', to=None):
    tb=c(f"/reports/trial-balance?from={frm}&to={to or D()}"); r=[x for x in tb['rows'] if x['id']==account_id]
    return round(float(r[0]['closingDr'])-float(r[0]['closingCr']),2) if r else 0.0
def key(k): return bal(acc[k]['id'])
c('/journals',{'date':'2024-12-01','memo':'رأس المال','lines':[{'accountId':acc['BANK']['id'],'debit':500000,'credit':0},{'accountId':acc['CAPITAL']['id'],'debit':0,'credit':500000}]})
BANK=acc['BANK']['id']
def asset(name, cost, life, acq='2025-01-01', **k): return c('/assets',{'name':name,'acquisitionDate':acq,'cost':cost,'usefulLifeMonths':life,'payAccountId':BANK,**k})
def deps(a): return {d['periodEnd']:float(d['amount']) for d in c(f"/assets/{a['id']}")['depreciations']}

# ═════════════ the policy and the classes ═════════════
P=c('/assets/policy')
ok(P['policy']=={'convention':'FULL_MONTH','disposalMonth':'NONE','capitalizeMin':0,'switchToSl':True,'auto':False},'the policy starts as before: the purchase month counts in full, no depreciation in the disposal month')
ok(len(P['categories'])>=7 and any(x['method']=='NONE' for x in P['categories']) and set(P['methods'])=={'SL','DB','DDB','SYD','UOP','NONE'},'a first set of asset classes, land among them (never depreciated), and six methods')
refused(400,lambda: c('/assets/policy',{'convention':'XX'},m='PUT'),'an unknown convention is refused')
cars=[x for x in P['categories'] if 'سيارات' in x['name']][0]
ok(cars['lifeMonths']==60 and cars['salvagePct']==10,'the vehicles class: five years, a tenth residual')

# ═════════════ recording: every method ═════════════
# A — straight line, 1,000 over 3 months: 333.33, 333.33 and the last month takes 333.34 (before 3.68 a fourth month took the cent)
a1=asset('طابعة',1000,3,'2025-01-10')
# B — next-month convention: bought 20 Jan, the first month is February: 1,200 ÷ 12 = 100
a2=asset('مكتب',1200,12,'2025-01-20',convention='NEXT_MONTH')
# C — by days: bought 17 Jan, January keeps 15 of its 31 days → 100 × 15/31 = 48.39; then 100 a month; a 13th month takes 1,200 − 48.39 − 1,100 = 51.61
a3=asset('كاميرا',1200,12,'2025-01-17',convention='DAYS')
# D — double declining over 5 years (rate 2/5 = 40%), 10,000 with 1,000 residual, never less than straight line on what is left:
#     Y1 10,000×40% = 4,000 · Y2 6,000×40% = 2,400 · Y3 3,600×40% = 1,440 · Y4 2,160×40% = 864 (SL would be 1,160÷2 = 580) · Y5 the rest = 296
a4=asset('شاحنة',10000,60,'2025-01-01',salvageValue=1000,method='DDB')
# E — by use: 50,000 less 5,000 over 100,000 km = 0.45 a km
a5=asset('رافعة',50000,60,'2025-01-01',salvageValue=5000,method='UOP',totalUnits=100000,unitName='كم')
# F — taken over already depreciated: bought Jan 2023, 24,000 over 48 months, 12,000 taken to 31 Dec 2024 → 24 months left, 500 a month from Jan 2025
c('/journals',{'date':'2024-12-31','memo':'أصل افتتاحي','lines':[{'accountId':acc['FIXED_ASSET']['id'],'debit':24000,'credit':0},{'accountId':acc['ACC_DEP']['id'],'debit':0,'credit':12000},{'accountId':acc['CAPITAL']['id'],'debit':0,'credit':12000}]})
a6=c('/assets',{'name':'مولد قديم','acquisitionDate':'2023-01-01','cost':24000,'usefulLifeMonths':48,'noJournal':True,'accumulated':12000,'openingDate':'2024-12-31'})
a7=asset('خط تعبئة',12000,24)             # addition: 500 a month
a8=asset('خادم',9000,36)                   # change of estimate: 250 a month
a9=asset('فرن صناعي',20000,40,salvageValue=2000)   # impairment: (20,000 − 2,000) ÷ 40 = 450 a month
a10=asset('سيارة توزيع',12000,12)          # disposal: 1,000 a month
a11=asset('ثلاجة عرض',6000,12)             # reversing a month: 500 a month
land=c('/assets',{'name':'أرض المستودع','acquisitionDate':'2025-01-01','cost':80000,'usefulLifeMonths':1,'method':'NONE','payAccountId':BANK})
ok(a1['code'].startswith('FA-') and a4['method']=='DDB' and a6['lastDepreciation'][:10]=='2024-12-31' and float(a6['openingAccumulated'])==12000,'assets recorded with their method; the one taken over keeps its date and opening amount')
refused(400,lambda: asset('خطأ',1000,12,method='DB'),'declining balance without a rate is refused')
refused(400,lambda: asset('خطأ',1000,12,method='UOP'),'units of production without the total units is refused')
refused(400,lambda: asset('خطأ',1000,12,salvageValue=1000),'a residual value equal to the cost is refused')
refused(400,lambda: c('/assets',{'name':'خطأ','acquisitionDate':'2025-01-01','cost':1000,'usefulLifeMonths':12,'noJournal':True,'accumulated':1200}),'opening depreciation above the cost is refused')

# the preview compares methods before anything is saved
pv=c('/assets/preview',{'acquisitionDate':'2025-01-01','cost':10000,'salvageValue':1000,'usefulLifeMonths':60,'method':'DDB'})
yrs={x['year']:x['amount'] for x in pv['chosen']['years']}
ok(yrs=={'2025':4000,'2026':2400,'2027':1440,'2028':864,'2029':296} and pv['chosen']['total']==9000,'preview, double declining: 4,000 · 2,400 · 1,440 · 864 · 296 = 9,000 '+str(yrs))
# sum of the years' digits, 6,000 over 3 years: 3/6, 2/6, 1/6 → 3,000 · 2,000 · 1,000
syd={x['year']:x['amount'] for x in c('/assets/preview',{'acquisitionDate':'2025-01-01','cost':6000,'usefulLifeMonths':36,'method':'SYD'})['chosen']['years']}
ok(syd=={'2025':3000,'2026':2000,'2027':1000},'preview, sum of the years\' digits: 3,000 · 2,000 · 1,000 '+str(syd))
# declining balance 25% on 8,000 with 500 residual over 4 years, switching to straight line when that is more:
#   Y1 max(2,000 ; 7,500÷4 = 1,875) = 2,000 · Y2 max(1,500 ; 5,500÷3 = 1,833.33) = 1,833.33 · Y3 max(1,041.67 ; 3,666.67÷2) = 1,833.33/.34 · Y4 the rest
db=[x['amount'] for x in c('/assets/preview',{'acquisitionDate':'2025-01-01','cost':8000,'salvageValue':500,'usefulLifeMonths':48,'method':'DB','dbRate':25})['chosen']['years']]
ok(db[0]==2000 and near(db[1],1833.33) and near(db[2],1833.33) and near(db[3],1833.33) and near(sum(db),7500),'preview, declining balance 25% with the switch to straight line: 2,000 then 1,833.33 three times '+str(db))
c('/assets/policy',{'switchToSl':False},m='PUT')
# without the switch: 2,000 · 6,000×25% = 1,500 · 4,500×25% = 1,125 · the last year takes the rest down to the residual = 2,875
db=[x['amount'] for x in c('/assets/preview',{'acquisitionDate':'2025-01-01','cost':8000,'salvageValue':500,'usefulLifeMonths':48,'method':'DB','dbRate':25})['chosen']['years']]
ok(db==[2000,1500,1125,2875],'without the switch: 2,000 · 1,500 · 1,125 · 2,875 '+str(db))
c('/assets/policy',{'switchToSl':True},m='PUT')
mid=lambda day: c('/assets/preview',{'acquisitionDate':f'2025-01-{day}','cost':1200,'usefulLifeMonths':12,'convention':'MID_MONTH'})['chosen']['start']
ok(mid(15)=='2025-01-01' and mid(16)=='2025-02-01','mid-month convention: bought by the 15th the month counts, after it the next month starts')

# usage of the crane: January 2,000 km → 900 · February 3,500 km → to date 5,500 km = 2,475, so February takes 1,575
c(f"/assets/{a5['id']}/usage",{'periodEnd':'2025-01-31','units':2000},m='PUT'); c(f"/assets/{a5['id']}/usage",{'periodEnd':'2025-02-15','units':3500},m='PUT')

# ═════════════ what happens to an asset afterwards ═════════════
# addition on 10 Jul: the six months before it are posted first (3,000). Cost 12,000 + 3,600 = 15,600; left 12,600 over 18 + 6 months = 525
vat_in0=key('VAT_IN')
c(f"/assets/{a7['id']}/additions",{'date':'2025-07-10','amount':3600,'vatAmount':round(3600*R,2),'payAccountId':BANK,'extendMonths':6,'description':'محرك إضافي'})
d7=c(f"/assets/{a7['id']}")
ok(d7['cost']==15600 and d7['accumulated']==3000 and d7['monthsLeft']==24 and d7['nextAmount']==525 and d7['lastDepreciation']=='2025-06-30','addition: months before it posted (3,000), cost 15,600, 12,600 over 24 months = 525 a month')
ok(near(key('VAT_IN')-vat_in0,3600*R) and [e['kind'] for e in d7['events']]==['ADDITION'],'the addition\'s VAT is input tax, and it is in the asset\'s history')
refused(400,lambda: c(f"/assets/{a7['id']}/additions",{'date':'2025-03-01','amount':100,'payAccountId':BANK}),'an addition dated before months already depreciated is refused')
# change of estimate on 5 Apr: three months posted (750). 9,000 − 750 − 600 residual = 7,650 over 12 months = 637.50
c(f"/assets/{a8['id']}/estimate",{'date':'2025-04-05','remainingMonths':12,'salvageValue':600,'note':'تقادم تقني'})
d8=c(f"/assets/{a8['id']}")
ok(d8['accumulated']==750 and d8['nextAmount']==637.5 and d8['salvageValue']==600 and d8['monthsLeft']==12 and d8['usefulLifeMonths']==15,'change of estimate: nothing posted changes; 7,650 over 12 months = 637.50; whole life now 3 + 12 months')
# impairment of 4,400 on 15 Mar: two months posted (900) → carrying 19,100 → 14,700. Left to depreciate 14,700 − 2,000 = 12,700 over 38 months = 334.21
A9=c(f"/assets/{a9['id']}"); dep_acc=A9['accDepAccountId']; d0=bal(dep_acc)
c(f"/assets/{a9['id']}/impairment",{'date':'2025-03-15','amount':4400,'note':'تلف جزئي'})
d9=c(f"/assets/{a9['id']}"); imp=[x for x in c('/accounts')['rows'] if x.get('systemKey')=='IMPAIRMENT_LOSS']
ok(d9['accumulated']==5300 and d9['impairment']==4400 and d9['nbv']==14700 and d9['nextAmount']==334.21 and d9['monthsLeft']==38,'impairment: carrying 19,100 → 14,700; 12,700 over 38 months = 334.21')
ok(len(imp)==1 and bal(imp[0]['id'])==4400,'impairment entry: Dr impairment losses 4,400 (the account is created beside depreciation)')
refused(400,lambda: c(f"/assets/{a9['id']}/impairment",{'date':'2025-03-20','amount':20000}),'an impairment above the carrying amount is refused')
# disposal on 16 Apr with «by days» in the policy: Jan–Mar posted (3,000) + April 1,000 × 15/30 = 500 → accumulated 3,500, carrying 8,500; sold for 7,000 → loss 1,500
c('/assets/policy',{'disposalMonth':'DAYS'},m='PUT')
vo0=key('VAT_OUT'); ge0=key('GENERAL_EXPENSE'); bk0=key('BANK')
r=c(f"/assets/{a10['id']}/dispose",{'date':'2025-04-16','proceeds':7000,'vatAmount':round(7000*R,2),'accountId':BANK})
ok(r['nbv']==8500 and r['gainLoss']==-1500 and r['accumulated']==3500,'disposal: depreciation up to the day (3,500), carrying 8,500, sold for 7,000 → loss 1,500')
ok(near(key('VAT_OUT')-vo0,-7000*R) and near(key('GENERAL_EXPENSE')-ge0,1500) and near(key('BANK')-bk0,7000*(1+R)),'disposal entry: bank 7,000 + VAT, output VAT, loss 1,500')
ok(deps(a10)=={'2025-01-31':1000,'2025-02-28':1000,'2025-03-31':1000,'2025-04-30':500},'the disposal month carries its 15 days')
refused(409,lambda: c(f"/assets/{a10['id']}/dispose",{'date':'2025-04-20','proceeds':0}),'an asset is disposed of once')
c('/assets/policy',{'disposalMonth':'NONE'},m='PUT')

# ═════════════ the monthly run ═════════════
run=c('/assets/depreciate',{'through':'2025-08-31'})
ok(deps(a1)=={'2025-01-31':333.33,'2025-02-28':333.33,'2025-03-31':333.34} and c(f"/assets/{a1['id']}")['status']=='FULLY_DEPRECIATED','straight line 1,000 ÷ 3: 333.33, 333.33, 333.34 — three months, not four')
x=deps(a2); ok('2025-01-31' not in x and x['2025-02-28']==100 and len(x)==7,'next-month convention: nothing in January, 100 from February')
x=deps(a3); ok(x['2025-01-31']==48.39 and x['2025-02-28']==100 and x['2025-08-31']==100,'by days: January 48.39 (15 of 31 days), then 100 a month')
x=deps(a4); ok(x['2025-01-31']==333.33 and len(x)==8,'double declining: 4,000 ÷ 12 = 333.33 a month in the first year')
x=deps(a5); d5=c(f"/assets/{a5['id']}"); ok(x=={'2025-01-31':900,'2025-02-28':1575} and d5['unitsUsed']==5500 and d5['accumulated']==2475,'by use: 2,000 km → 900, then 3,500 km → 1,575 (5,500 km = 2,475)')
refused(409,lambda: c(f"/assets/{a5['id']}/usage",{'periodEnd':'2025-01-31','units':100},m='PUT'),'usage of a month already depreciated cannot be changed')
x=deps(a6); ok(min(x)=='2025-01-31' and all(v==500 for v in x.values()) and len(x)==8,'the asset taken over: 500 a month from January 2025, nothing dated before it')
x=deps(a7); ok(x['2025-06-30']==500 and x['2025-07-31']==525 and x['2025-08-31']==525,'after the addition: 500 to June, 525 from July')
x=deps(a8); ok(x['2025-03-31']==250 and x['2025-04-30']==637.5 and x['2025-08-31']==637.5,'after the new estimate: 250 to March, 637.50 from April')
x=deps(a9); ok(x['2025-02-28']==450 and x['2025-03-31']==334.21 and x['2025-08-31']==334.21,'after the impairment: 450 to February, 334.21 from March')
ok(deps(land)=={} and c(f"/assets/{land['id']}")['status']=='ACTIVE','land is never depreciated')
ok(c('/assets/depreciate',{'through':'2025-08-31'})==[],'running the same month again posts nothing')
c('/assets/depreciate',{'through':'2026-01-31'})
x=deps(a3); ok(len(x)==13 and x['2026-01-31']==51.61 and near(sum(x.values()),1200),'by days: a 13th month takes the rest, 51.61; the total is exactly 1,200')
x=deps(a4); y25=round(sum(v for k,v in x.items() if k<'2026'),2)
ok(y25==4000 and x['2025-12-31']==333.37 and x['2026-01-31']==200,'double declining: 2025 totals 4,000 (December takes the cents, 333.37); 2026 is 2,400 ÷ 12 = 200 a month')
x=deps(a2); ok(len(x)==12 and x['2026-01-31']==100 and c(f"/assets/{a2['id']}")['status']=='FULLY_DEPRECIATED','next-month convention ends a month later, in January 2026')

# ═════════════ reversing a month ═════════════
D11=c(f"/assets/{a11['id']}"); ok(D11['accumulated']==6000 and D11['status']=='FULLY_DEPRECIATED','the display fridge: 12 × 500 = 6,000, fully depreciated')
js={d['periodEnd']:d['journalId'] for d in D11['depreciations']}
refused(409,lambda: c(f"/journals/{js['2025-06-30']}/reverse",{}),'a month that is not the newest is not reversed first','الأحدث')
c(f"/journals/{js['2025-12-31']}/reverse",{'date':'2025-12-31'})
D11=c(f"/assets/{a11['id']}")
ok(D11['accumulated']==5500 and D11['lastDepreciation']=='2025-11-30' and D11['status']=='ACTIVE' and len(D11['depreciations'])==11,'reversing December: the register goes back to November, 5,500, active again')
refused(409,lambda: c(f"/journals/{D11['journalId']}/reverse",{}),'the purchase entry of an asset is not reversed from the journal','سجل الأصول')
c('/assets/depreciate',{'through':'2025-12-31'}); ok(c(f"/assets/{a11['id']}")['accumulated']==6000,'and the month posts again')

# ═════════════ the capitalisation threshold ═════════════
c('/assets/policy',{'capitalizeMin':1000},m='PUT')
refused(409,lambda: asset('آلة حاسبة',400,12),'a purchase under the threshold is not capitalised','BELOW_CAPITALIZATION')
ok(asset('آلة حاسبة',400,12,confirmSmall=True)['id'],'unless it is meant')
c('/assets/policy',{'capitalizeMin':0},m='PUT')

# ═════════════ classes, the movement report and the check ═════════════
cat=c('/assets/categories',{'name':'معدات مطبخ','method':'SL','lifeMonths':48,'salvagePct':5})
refused(409,lambda: c('/assets/categories',{'name':'معدات مطبخ','method':'SL','lifeMonths':48}),'a class name is used once')
k1=c('/assets',{'name':'خلاط','acquisitionDate':'2025-11-01','cost':8000,'categoryId':cat['id'],'payAccountId':BANK})
# from the class: 48 months, residual 5% of 8,000 = 400 → (8,000 − 400) ÷ 48 = 158.33
ok(float(k1['salvageValue'])==400 and k1['usefulLifeMonths']==48 and c(f"/assets/{k1['id']}")['nextAmount']==158.33,'an asset takes its life and residual share from its class: 7,600 ÷ 48 = 158.33')
refused(409,lambda: c(f"/assets/categories/{cat['id']}",m='DELETE'),'a class with assets is not deleted')
mv=c('/assets/movement?from=2025-01-01&to=2025-12-31'); tt=mv['total']
ok(near(tt['costOpen']+tt['additions']-tt['costOut'],tt['costClose']) and near(tt['accOpen']+tt['broughtIn']+tt['charge']+tt['impairment']-tt['accOut'],tt['accClose']),'movement of 2025: opening + additions − disposals = closing, for the cost and for the accumulated depreciation')
# opening: only the generator (24,000 with 12,000). disposals: the delivery car (12,000 with 3,500). impairment 4,400
ok(tt['costOpen']==24000 and tt['accOpen']==12000 and tt['costOut']==12000 and tt['accOut']==3500 and tt['impairment']==4400,'movement: opens with the generator, the car leaves at 12,000 less 3,500, impairment 4,400')
c('/assets/depreciate',{'through':D()})
vf=c('/assets/verify')
ok(vf['ok'] and all(x['level'] in ('ok','info') for x in vf['checks']),'the register\'s check passes: sums, caps, each method, status, nothing behind, and the ledger '+str([(x['key'],x['sample'][:1]) for x in vf['checks'] if x['level'] not in ('ok','info')]))
ig=c('/reports/integrity'); ok(ig['ok'],'books integrity checks pass '+str([x['name'] for x in ig['checks'] if not x['ok']][:2]))
ls=c('/assets'); ok(near(sum(float(x['cost']) for x in ls if x['status']!='DISPOSED'),vf['cost']) and all('monthly' in x and 'nbv' in x for x in ls),'the list carries each asset\'s next month and carrying amount')
# a manual entry on the asset account: the check now says the register and the ledger differ
c('/journals',{'date':D(),'memo':'قيد يدوي على حساب الأصول','lines':[{'accountId':acc['FIXED_ASSET']['id'],'debit':777,'credit':0},{'accountId':BANK,'debit':0,'credit':777}]})
bad=[x for x in c('/assets/verify')['checks'] if x['key']=='ledgerCost'][0]
ok(bad['level']=='bad' and near(bad['sample'][0]['actual']-bad['sample'][0]['expected'],777),'a manual entry on the asset account is caught: the ledger is 777 above the register')

# ═════════════ warehouse settings ═════════════
sup=c('/partners',{'name':'مورد','isSupplier':True,'kind':'COMPANY','vatNumber':'300000000000003' if not EG else '200000001',**ADDR})
part=c('/products',{'name':'سير محرك','sku':'SP1','type':'STOCK','salePrice':100,'purchasePrice':40,'taxCode':'S'})
b=c('/invoices',{'direction':'PURCHASE','kind':'INVOICE','date':D(-20),'partnerId':sup['id'],'supplierRef':'S-1','lines':[{'productId':part['id'],'qty':30,'unitPrice':40,'taxCode':'S'}]}); c(f"/invoices/{b['id']}/post",{})
S=c('/inventory/settings'); main=[w for w in S['warehouses'] if w['isDefault']][0]
ok(S['company']=={'allowNegativeStock':False,'blockExpiredSales':True} and main['kind']=='MAIN' and main['sellable'] and main['items']==1 and main['value']==1200,'settings: the main warehouse, 1 item worth 30 × 40 = 1,200')
w2=c('/warehouses',{'name':'مستودع التالف','code':'DMG'})
c(f"/warehouses/{w2['id']}/settings",{'kind':'DAMAGED','sellable':False,'keeper':'سالم','negative':'BLOCK'},m='PUT')
c('/inventory/adjustments',{'date':D(-5),'kind':'TRANSFER','toWarehouse':w2['id'],'lines':[{'productId':part['id'],'qty':5}]})
cust=c('/partners',{'name':'عميل','isCustomer':True,'kind':'INDIVIDUAL','phone':'0501234500'})
def sell(wh, qty):
    i=c('/invoices',{'direction':'SALE','kind':'INVOICE','date':D(),'partnerId':cust['id'],'warehouseId':wh,'paymentMethod':'CASH','lines':[{'productId':part['id'],'qty':qty,'unitPrice':100,'taxCode':'S'}]}); return c(f"/invoices/{i['id']}/post",{})
refused(409,lambda: sell(w2['id'],1),'a warehouse that is not for sale issues nothing to a sale','WAREHOUSE_NOT_FOR_SALE')
c(f"/warehouses/{w2['id']}/settings",{'sellable':True},m='PUT')
c('/inventory/settings',{'allowNegativeStock':True},m='PUT')
refused(409,lambda: sell(w2['id'],9),'«never below zero» on a warehouse holds even when the establishment allows negative stock','INSUFFICIENT_STOCK')
c(f"/warehouses/{w2['id']}/settings",{'negative':'INHERIT'},m='PUT')
ok(sell(w2['id'],6)['status']=='POSTED','with the warehouse following the establishment\'s setting, the same sale goes through (balance −1)')
refused(400,lambda: c(f"/warehouses/{w2['id']}/settings",{'negative':'BLOCK'},m='PUT'),'a warehouse with a negative balance cannot be switched to «never below zero» before a count')
c('/inventory/settings',{'allowNegativeStock':False},m='PUT')
c(f"/warehouses/{main['id']}/freeze",{'on':True})
refused(409,lambda: sell(main['id'],1),'a warehouse closed for a count sells nothing','WAREHOUSE_FROZEN')
refused(409,lambda: c('/inventory/adjustments',{'date':D(),'kind':'TRANSFER','toWarehouse':w2['id'],'lines':[{'productId':part['id'],'qty':1}]}),'nor transfers anything','WAREHOUSE_FROZEN')
c('/inventory/adjustments',{'date':D(),'kind':'COUNT','lines':[{'productId':part['id'],'qty':24}]})
ok([w for w in c('/inventory/settings')['warehouses'] if w['id']==main['id']][0]['frozen'],'but the count itself is recorded (25 on the books, 24 counted)')
c(f"/warehouses/{main['id']}/freeze",{'on':False}); ok(sell(main['id'],1)['status']=='POSTED','once opened again it sells')
c(f"/warehouses/{main['id']}/levels",{'rows':[{'productId':part['id'],'minQty':30,'maxQty':60,'bin':'A-01-3'}]},m='PUT')
lv=c(f"/warehouses/{main['id']}/levels"); row=[x for x in lv['rows'] if x['productId']==part['id']][0]
# 30 bought − 5 moved − 1 short in the count − 1 sold = 23; minimum 30, maximum 60 → order 60 − 23 = 37
ok(row['qty']==23 and row['state']=='BELOW' and row['toOrder']==37 and row['bin']=='A-01-3' and lv['counts']['below']==1,'levels: 23 on hand under a minimum of 30 → order up to the maximum, 37')
refused(400,lambda: c(f"/warehouses/{main['id']}/levels",{'rows':[{'productId':part['id'],'minQty':30,'maxQty':10}]},m='PUT'),'a maximum under the minimum is refused')
ok(any('تحت حده الأدنى' in x['text'] for x in c('/alerts')['items']),'«needs your attention» says an item is under its minimum')

# ═════════════ maintenance ═════════════
mexp=lambda: [x for x in c('/accounts')['rows'] if x.get('systemKey')=='MAINT_EXPENSE']
eq=c('/maintenance/assets',{'name':'مولد كهرباء 250 ك.ف.أ','kind':'EQUIPMENT','meterUnit':'HOURS','meter':1000,'criticality':'A','location':'السطح'})
ok(eq['code']=='EQ-0001' and eq['meter']==1000 and eq['status']=='ACTIVE','equipment recorded with its code and meter')
# a plan every 30 days last done 40 days ago: due 10 days ago → overdue
p1=c('/maintenance/plans',{'assetId':eq['id'],'title':'فحص الزيت والفلاتر','kind':'PREVENTIVE','basis':'TIME','everyDays':30,'lastDoneDate':D(-40),'checklist':'مستوى الزيت\nفلتر الهواء\nشد السيور'})
ok(p1['nextDueDate']==D(-10) and p1['state']=='OVERDUE' and p1['leftDays']==-10 and len(p1['checklist'])==3,'time plan: last done 40 days ago, every 30 → due 10 days ago, overdue')
# a plan every 500 hours last done at 1,000: due at 1,500, raised 50 hours before
p2=c('/maintenance/plans',{'assetId':eq['id'],'title':'تغيير الزيت','basis':'METER','everyMeter':500,'lastDoneMeter':1000,'leadMeter':50})
ok(p2['nextDueMeter']==1500 and p2['state']=='OK' and p2['leftMeter']==500,'meter plan: due at 1,500 hours, 500 to go')
g=c('/maintenance/plans/generate',{}); ok(g['created']==1 and c('/maintenance/plans/generate',{})['created']==0,'due plans raise their order once')
c(f"/maintenance/assets/{eq['id']}/meter",{'reading':1460})
refused(400,lambda: c(f"/maintenance/assets/{eq['id']}/meter",{'reading':1200}),'a reading below the last one is refused')
g=c('/maintenance/plans/generate',{}); ok(g['created']==1,'at 1,460 hours the oil change is within its 50-hour lead: its order is raised')
pm=[o for o in c('/maintenance/orders?status=OPEN_ALL') if o['planId']==p1['id']][0]
ok(pm['type']=='PREVENTIVE' and pm['priority']=='HIGH' and len(pm['checklist'])==3 and pm['dueDate']==D(-10) and pm['late'],'the overdue plan\'s order: preventive, high priority, with the plan\'s checklist')
done=c(f"/maintenance/orders/{pm['id']}/complete",{'resolution':'تم الفحص وتغيير فلتر الهواء','checklist':[{'text':x['text'],'done':True} for x in pm['checklist']]})
ok(done['status']=='DONE' and [p for p in c('/maintenance/plans') if p['id']==p1['id']][0]['nextDueDate']==D(30),'done today: the plan moves on 30 days')
# a breakdown that stopped the generator five hours ago
when=(datetime.datetime.now(datetime.timezone.utc)-datetime.timedelta(hours=5)).strftime('%Y-%m-%dT%H:%M:%SZ')
wo=c('/maintenance/orders',{'assetId':eq['id'],'type':'CORRECTIVE','title':'المولد لا يعمل','stopped':True,'failureAt':when})
ok(wo['status']=='OPEN' and wo['number'].startswith('WO-') and c(f"/maintenance/assets/{eq['id']}")['status']=='DOWN','a breakdown that stops the asset marks it down')
c(f"/maintenance/orders/{wo['id']}/start",{'assignedTo':'فهد'})
inv0=key('INVENTORY')
o=c(f"/maintenance/orders/{wo['id']}/parts",{'warehouseId':main['id'],'lines':[{'productId':part['id'],'qty':3}]})
M=mexp(); ok(len(M)==1 and o['partsCost']==120 and bal(M[0]['id'])==120 and near(key('INVENTORY')-inv0,-120),'3 parts at 40: Dr repairs & maintenance 120 / Cr inventory 120')
o=c(f"/maintenance/orders/{wo['id']}/parts/{o['parts'][0]['id']}/return",{'qty':1})
ok(o['partsCost']==80 and bal(M[0]['id'])==80 and near(key('INVENTORY')-inv0,-80) and o['parts'][0]['qty']==2,'one part returned: 80 on the order, stock and expense follow')
o=c(f"/maintenance/orders/{wo['id']}/labor",{'name':'فهد','hours':2,'rate':50}); ok(o['laborCost']==100 and bal(M[0]['id'])==80,'own labour 2 h × 50 = 100: in the order\'s cost, no entry')
vi0=key('VAT_IN')
o=c(f"/maintenance/orders/{wo['id']}/external",{'payee':'ورشة النور','description':'لف المحرك','amount':200,'taxCode':'S','payAccountId':BANK})
ok(o['externalCost']==200 and bal(M[0]['id'])==280 and near(key('VAT_IN')-vi0,200*R) and o['external'][0]['number'],'outside service 200 + VAT: an expense on repairs & maintenance with its input VAT')
refused(409,lambda: c(f"/maintenance/orders/{wo['id']}/cancel",{}),'an order with parts issued is not cancelled')
refused(400,lambda: c(f"/maintenance/orders/{wo['id']}/complete",{'resolution':'تم'}),'a breakdown is not closed without its cause')
o=c(f"/maintenance/orders/{wo['id']}/complete",{'resolution':'استبدال السير ولف المحرك','failureCode':'MECHANICAL','rootCause':'اهتراء السير','meterAt':1465})
ok(o['status']=='DONE' and o['totalCost']==380 and 299<=o['downtimeMinutes']<=302 and c(f"/maintenance/assets/{eq['id']}")['status']=='ACTIVE','closed: 80 + 100 + 200 = 380, stood still 5 hours, running again')
card=c(f"/maintenance/assets/{eq['id']}")
ok(card['meter']==1465 and card['reliability']['failures']==1 and near(card['reliability']['downtimeHours'],5,0.05) and card['totals']['cost']==380,'the equipment\'s card: meter 1,465, one failure, 5 hours down, 380 spent')
dash=c(f"/maintenance/dashboard?from={D(-1)}&to={D()}")
ok(dash['kpis']['failures']==1 and dash['kpis']['done']==2 and dash['kpis']['plannedPct']==50 and dash['kpis']['parts']==80 and dash['kpis']['external']==200 and dash['byCause'][0]['code']=='MECHANICAL','dashboard: one failure, two orders done (half of them planned), parts 80, outside 200, cause mechanical')
# an improvement capitalised on the fixed asset the equipment is linked to: 1,200 added to the line's cost
c(f"/maintenance/assets/{eq['id']}",{'name':eq['name'],'kind':'EQUIPMENT','meterUnit':'HOURS','fixedAssetId':a7['id']},m='PUT')
imp_o=c('/maintenance/orders',{'assetId':eq['id'],'type':'IMPROVEMENT','title':'تركيب لوحة تحكم'})
c7=c(f"/assets/{a7['id']}")['cost']
o=c(f"/maintenance/orders/{imp_o['id']}/external",{'payee':'مقاول','amount':1200,'payAccountId':BANK,'capitalize':True,'date':D()})
ok(c(f"/assets/{a7['id']}")['cost']==c7+1200 and o['capitalised']==1200 and bal(M[0]['id'])==280,'capitalised improvement: added to the fixed asset\'s cost, not to the expense')
# a member who only reads reports a breakdown: it waits; a maintenance supervisor cannot post an expense
em=f"v{time.time_ns()}@t.sa"; c('/users',{'email':em,'fullName':'قارئ','password':'Passw0rd!','role':'VIEWER'}); vt=call('/auth/login',{'email':em,'password':'Passw0rd!'})['token']
rq=call('/maintenance/orders',{'assetId':eq['id'],'title':'صوت غريب في المولد'},tok=vt); ok(rq['status']=='REQUESTED','a reader\'s report waits for the supervisor')
ok(any('بلاغ عطل' in x['text'] for x in c('/alerts')['items']),'and shows in «needs your attention»')
refused(403,lambda: call(f"/maintenance/orders/{rq['id']}/approve",{},tok=vt),'and he cannot approve it himself')
ok(c(f"/maintenance/orders/{rq['id']}/approve",{})['status']=='OPEN','the owner approves it')
em2=f"m{time.time_ns()}@t.sa"; c('/users',{'email':em2,'fullName':'مشرف صيانة','password':'Passw0rd!','role':'MAINTENANCE'}); mt_=call('/auth/login',{'email':em2,'password':'Passw0rd!'})['token']
refused(403,lambda: call(f"/maintenance/orders/{rq['id']}/external",{'amount':50,'payAccountId':BANK},tok=mt_),'the maintenance supervisor role cannot post an expense','المصروفات')
ok(call(f"/maintenance/orders/{rq['id']}/labor",{'name':'سعد','hours':1,'rate':40},tok=mt_)['laborCost']==40,'but runs the order')

# ═════════════ fleet ═════════════
v=c('/fleet/vehicles',{'plate':'أ ب ج 1234','make':'تويوتا','model':'هايلكس','year':2023,'type':'PICKUP','fuelType':'DIESEL','tankLiters':80,'odometer':10000,'driverName':'ماجد','driverLicenseEnd':D(200)})
ok(v['code']=='VH-001' and v['name']=='تويوتا هايلكس 2023' and v['maintAssetId'] and v['odometer']==10000,'vehicle recorded; it is also an entry of the maintenance register')
refused(409,lambda: c('/fleet/vehicles',{'plate':'أ ب ج 1234','name':'أخرى'}),'a plate is used once')
vp0=lambda: [x for x in c('/accounts')['rows'] if x.get('systemKey')=='VEHICLE_EXPENSE']
c('/fleet/documents',{'vehicleId':v['id'],'kind':'REGISTRATION','number':'R-1','expiryDate':D(10)})
c('/fleet/documents',{'vehicleId':v['id'],'kind':'INSURANCE','number':'P-9','issuer':'التعاونية','issueDate':D(-370),'expiryDate':D(-5),'cost':1150,'payAccountId':BANK})
docs=c('/fleet/documents'); st={x['kind']:x['state'] for x in docs['rows']}
ok(st=={'REGISTRATION':'SOON','INSURANCE':'EXPIRED','INSPECTION':'MISSING','DRIVER_LICENSE':'OK'} and docs['counts']=={'expired':1,'soon':1,'missing':1,'ok':1},'papers: registration ends in 10 days, insurance expired, no inspection on file, the driver\'s licence fine')
# the premium 1,150 includes VAT → the expense is 1,150 ÷ (1 + rate)
ok(near(bal(vp0()[0]['id']),1150/(1+R)),'the insurance premium paid from the bank: an expense, net of its VAT')
fill=lambda **k: c('/fleet/fuel',{'vehicleId':v['id'],**k})
fill(date=D(-20),odometer=10500,liters=40,amount=100)
fill(date=D(-10),odometer=11000,liters=50,amount=125,payAccountId=BANK)
fill(date=D(-5),odometer=11300,liters=30,amount=75,fullTank=False)
fill(date=D(-1),odometer=11700,liters=40,amount=100)
refused(400,lambda: fill(date=D(),odometer=11600,liters=10,amount=25),'an odometer reading behind the last fill is refused')
refused(400,lambda: fill(date=D(),odometer=11900,liters=100,amount=250),'more litres than the tank holds is refused')
F=c(f"/fleet/fuel?vehicleId={v['id']}&from={D(-30)}&to={D()}"); by={x['odometer']:x for x in F['rows']}
# full at 10,500 → full at 11,000: 500 km on 50 L = 10 km/L. Then a part fill of 30 L and a full one of 40 L at 11,700: 700 km on 70 L = 10 km/L
ok(by[11000]['kmPerLiter']==10 and by[11000]['per100']==10 and by[11300]['kmPerLiter'] is None and by[11700]['kmPerLiter']==10 and by[11700]['distance']==700,'consumption between full tanks: 500 km ÷ 50 L and 700 km ÷ (30 + 40) L = 10 km/L')
ok(F['total']['liters']==160 and F['total']['amount']==400 and F['vehicles'][0]['distance']==1200 and near(F['vehicles'][0]['costPerKm'],0.33),'the period: 160 L for 400, 1,200 km between the first and last fill → 0.33 a km')
fe=[x for x in c('/accounts')['rows'] if x.get('systemKey')=='FUEL_EXPENSE']
ok(len(fe)==1 and near(bal(fe[0]['id']),125/(1+R)),'only the fill paid from the bank became an expense (125 including VAT)')
ok(c(f"/fleet/vehicles/{v['id']}")['odometer']==11700,'the vehicle\'s odometer follows the fills')
# service every 5,000 km, last at 7,000 → due at 12,000, raised 500 km before: at 11,700 it is due
sp=c('/maintenance/plans',{'assetId':v['maintAssetId'],'title':'تغيير زيت المحرك','basis':'METER','everyMeter':5000,'lastDoneMeter':7000,'leadMeter':500})
ok(sp['state']=='DUE' and sp['leftMeter']==300 and c('/maintenance/plans/generate',{})['created']==1,'the vehicle\'s service by kilometres comes due from its odometer and raises its order')
tr=c('/fleet/trips',{'vehicleId':v['id'],'destination':'جدة','purpose':'توصيل طلبية'})
ok(tr['odoStart']==11700 and tr['status']=='OPEN' and tr['driverName']=='ماجد','a trip starts at the vehicle\'s odometer with its driver')
refused(409,lambda: c('/fleet/trips',{'vehicleId':v['id'],'destination':'الطائف'}),'a vehicle out on a trip does not start another')
refused(400,lambda: c(f"/fleet/trips/{tr['id']}/close",{'odoEnd':11000}),'a return reading behind the start is refused')
ok(c(f"/fleet/trips/{tr['id']}/close",{'odoEnd':11950})['distance']==250 and c(f"/fleet/vehicles/{v['id']}")['odometer']==11950,'the trip closes at 11,950: 250 km')
vio=c('/fleet/incidents',{'vehicleId':v['id'],'kind':'VIOLATION','date':D(-3),'reference':'V-778','description':'تجاوز السرعة','amount':300})
ok(vio['driverName']=='ماجد' and vio['status']=='OPEN' and vio['borneBy']=='COMPANY','a violation takes the driver of that day')
vi0=key('VAT_IN'); pd=c(f"/fleet/incidents/{vio['id']}/pay",{'payAccountId':BANK})
tf=[x for x in c('/accounts')['rows'] if x.get('systemKey')=='TRAFFIC_FINES']
ok(pd['status']=='PAID' and bal(tf[0]['id'])==300 and key('VAT_IN')==vi0,'paid from the bank: 300 on traffic violations, no VAT')
c(f"/fleet/incidents/{vio['id']}/unpay",{}); ok(bal(tf[0]['id'])==0 and c('/fleet/incidents')[0]['status']=='OPEN','undoing the payment reverses the expense')
acd=c('/fleet/incidents',{'vehicleId':v['id'],'kind':'ACCIDENT','date':D(-2),'amount':5000,'borneBy':'INSURANCE'})
ok(c(f"/fleet/incidents/{acd['id']}/pay",{'payAccountId':BANK})['expenseId'] is None,'an accident the insurer bears is closed with no expense')
c(f"/fleet/vehicles/{v['id']}",{'plate':v['plate'],'name':v['name'],'type':'PICKUP','fuelType':'DIESEL','tankLiters':80,'driverName':'ياسر'},m='PUT')
card=c(f"/fleet/vehicles/{v['id']}?from={D(-30)}&to={D()}")
ok([a['driverName'] for a in card['assignments']]==['ياسر','ماجد'] and card['assignments'][1]['toDate']==D() and card['assignments'][1]['distance']==1950,'a change of driver closes the first one\'s row: 1,950 km in his hands')
# costs of the period: fuel 400 + papers 1,150 + maintenance 0 + fines 0 (the violation is unpaid but borne: 300) → see below; distance 11,950 − 10,000 = 1,950
co=card['cost']
ok(co['fuel']==400 and co['papers']==0 and co['fines']==300 and co['distance']==1950 and co['total']==700 and near(co['costPerKm'],0.36),'the vehicle\'s cost for the period: fuel 400 + the violation 300 over 1,950 km = 0.36 a km (the premium was issued a year ago)')
bw=c('/maintenance/orders',{'assetId':v['maintAssetId'],'type':'CORRECTIVE','title':'تسريب زيت','stopped':True})
ok(c(f"/fleet/vehicles/{v['id']}")['status']=='IN_MAINTENANCE','a work order that stops the vehicle puts it «in maintenance»')
refused(409,lambda: c('/fleet/trips',{'vehicleId':v['id'],'destination':'مكة'}),'and it takes no trip meanwhile')
c(f"/maintenance/orders/{bw['id']}/complete",{'resolution':'تغيير الجلدة','failureCode':'WEAR'}); ok(c(f"/fleet/vehicles/{v['id']}")['status']=='ACTIVE','closing the order returns it to service')
fd=c(f"/fleet/dashboard?from={D(-30)}&to={D()}")
ok(fd['kpis']['vehicles']==1 and fd['kpis']['fuel']==400 and fd['kpis']['papersExpired']==1 and fd['kpis']['papersSoon']==1 and fd['kpis']['violations']==1 and fd['kpis']['accidents']==1,'fleet dashboard: one vehicle, fuel 400, one paper expired and one ending soon, a violation and an accident')
ok(any('وثيقة مركبة منتهية' in x['text'] for x in c('/alerts')['items']),'the expired paper shows in «needs your attention»')
cal=c(f"/calendar?from={D()}&to={D(40)}") if True else None
ok(any(e['type']=='fleet' for e in cal['events']) and any(e['type']=='maint' for e in cal['events']),'the business calendar carries the registration\'s end and the maintenance that falls due')
refused(403,lambda: call('/fleet/vehicles',{'plate':'X','name':'y'},tok=vt),'a reader adds no vehicle')
ok(len(call('/fleet/vehicles',tok=vt))==1 and call('/maintenance/dashboard',tok=vt)['kpis']['assets']>=2,'but reads the fleet and the maintenance board')
ig=c('/reports/integrity'); bad=[x['name'] for x in ig['checks'] if not x['ok']]
ok(len(bad)<=1,'the books still tie after maintenance and fleet postings (the manual entry on the asset account aside) '+str(bad))
print('FAILS', lib.fails); sys.exit(1 if lib.fails else 0)
