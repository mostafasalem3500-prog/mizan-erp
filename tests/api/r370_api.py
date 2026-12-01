"""3.70: contracting (bill of quantities, advance and its recovery by credit note, retention, variation orders, progress
certificates, final certificate, subcontracts), purchase requisitions with supplier quote comparison and award,
foreign-currency revaluation, impairment reversal and partial disposal of fixed assets, work shifts and approved leave in
attendance, a fine the driver bears recovered by payroll, fixed-amount coupons, return damage on a rental contract, and the
credit limit measured on the net in the customer balances report.
Every expected figure below is computed by hand in the comment beside it."""
import sys, os, datetime; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import *
import lib
EG='3200' in B; R=0.14 if EG else 0.15
def refused(code, fn, name, has=None):
    try: fn(); ok(False,name)
    except E as e: ok(str(code) in str(e)[:3] and (has is None or has in str(e)), name+' → '+str(e)[:110])
T=datetime.date.today(); D=lambda n=0: (T+datetime.timedelta(days=n)).isoformat(); d=D()
ADDR={'street':'طريق الملك فهد','buildingNo':'1234','district':'العليا','city':'الرياض','postalCode':'12211','phone':'0501234567'}
VAT=lambda i: ('3000000000%04d3' % i) if not EG else str(200000000+i)
t=register('r370'); c=lambda *a,**k: call(*a,tok=t,**k)
acc={x.get('systemKey'):x for x in c('/accounts')['rows'] if x.get('systemKey')}
BANK=acc['BANK']['id']
def accs(): return {x.get('systemKey'):x for x in c('/accounts')['rows'] if x.get('systemKey')}
def bal(key, to=None):
    a=accs().get(key)
    if not a: return 0.0
    r=[x for x in c(f"/reports/trial-balance?from=2000-01-01&to={to or D(400)}")['rows'] if x['id']==a['id']]
    return round(float(r[0]['closingDr'])-float(r[0]['closingCr']),2) if r else 0.0
def integrity(label):
    ig=c('/reports/integrity'); ok(ig['ok'],label+' '+str([(x['name'],x['a'],x['b']) for x in ig['checks'] if not x['ok']][:2]))
    return ig
c('/journals',{'date':D(-60),'memo':'رأس المال','lines':[{'accountId':BANK,'debit':900000,'credit':0},{'accountId':acc['CAPITAL']['id'],'debit':0,'credit':900000}]})
owner=c('/partners',{'name':'شركة التطوير العقاري','isCustomer':True,'kind':'COMPANY','vatNumber':VAT(11),**ADDR})
subc=c('/partners',{'name':'مؤسسة الكهرباء الحديثة','isSupplier':True,'kind':'COMPANY','vatNumber':VAT(12),**ADDR})
prj=c('/projects',{'name':'برج الأعمال','kind':'PROJECT','partnerId':owner['id'],'contractValue':150000,'budget':120000})

# ═════════════ 1) the contract with the owner ═════════════
items=[{'code':'A1','description':'حفر وردم','unit':'م3','qty':1000,'rate':25},{'code':'A2','description':'خرسانة مسلحة','unit':'م3','qty':200,'rate':450},{'code':'A3','description':'تشطيبات','unit':'مقطوعية','qty':1,'rate':35000}]
refused(400,lambda: c('/contracts',{'title':'x','partnerId':owner['id'],'items':items,'advancePct':10,'recoveryPct':96,'retentionPct':5}),'recovery and retention above 100% together')
refused(400,lambda: c('/contracts',{'title':'x','partnerId':subc['id'],'items':items}),'a client contract with a party that is not a customer')
refused(400,lambda: c('/contracts',{'title':'x','partnerId':owner['id'],'items':items+[{'code':'A1','description':'مكرر','qty':1,'rate':1}]}),'the same item number twice')
k=c('/contracts',{'title':'إنشاء برج الأعمال','partnerId':owner['id'],'projectId':prj['id'],'contractDate':D(-40),'items':items,'advancePct':10,'retentionPct':5,'reference':'OWN-2026-17'})
# 1000×25 + 200×450 + 35,000 = 25,000 + 90,000 + 35,000 = 150,000
ok(k['status']=='DRAFT' and k['number'].startswith('CTR') and k['value']==150000 and k['recoveryPct']==10 and len(k['items'])==3,'a contract: its value is the bill of quantities (150,000); recovery defaults to the advance (10%)')
refused(409,lambda: c(f"/contracts/{k['id']}/advance",{}),'no advance before the contract is approved')
k=c(f"/contracts/{k['id']}/activate",{})
ok(k['status']=='ACTIVE','approved: active')
refused(409,lambda: c(f"/contracts/{k['id']}",{'title':'x','partnerId':owner['id'],'items':items[:1]},m='PUT'),'the bill of quantities changes by variation orders only once approved')
k=c(f"/contracts/{k['id']}/advance",{'date':D(-40)})
adv_total=round(15000*(1+R),2)   # 10% of 150,000 = 15,000 + VAT
ok(k['advance']['net']==15000 and near(k['advance']['total'],adv_total) and k['advance']['outstanding']==15000,f'advance invoice: 15,000 + tax = {adv_total}')
refused(409,lambda: c(f"/contracts/{k['id']}/advance",{}),'one advance per contract')
ok(near(bal('CONTRACT_ADVANCES'),-15000),'the advance is a liability (contract advances 15,000 Cr), not income')
c('/payments',{'direction':'IN','partnerId':owner['id'],'date':D(-39),'amount':adv_total,'accountId':BANK})
k=c(f"/contracts/{k['id']}"); ok(k['advance']['unpaid']==0,'the owner paid the advance')

# ═════════════ 2) certificate 1 ═════════════
I={x['code']:x for x in k['items']}
cert=lambda cum, **o: c(f"/contracts/{k['id']}/certificates",{'date':o.pop('date',D(-20)),'periodTo':o.pop('periodTo',D(-21)),'lines':[{'itemId':I[a]['id'],'cumQty':q} for a,q in cum.items()],**o})
refused(400,lambda: cert({'A1':1200}),'a cumulative quantity above the contract (needs a variation order)','أمر تغيير')
c1=cert({'A1':400,'A2':50},approvedRef='ENG-01')
# work 400×25 + 50×450 = 10,000 + 22,500 = 32,500; retention 5% = 1,625; recovery 10% = 3,250
w1=32500; ret1=1625; rec1=3250; net1=round(w1*(1+R)-ret1-rec1*(1+R),2)   # SA: 37,375 − 1,625 − 3,737.50 = 32,012.50
ok(c1['status']=='DRAFT' and c1['workValue']==w1 and c1['retention']==ret1 and c1['recoveryNet']==rec1 and near(c1['netDue'],net1),f'draft certificate: work 32,500, retention 1,625, advance recovered 3,250, net due {net1}')
refused(409,lambda: cert({'A1':500}),'one draft certificate at a time')
c1=c(f"/contract-certificates/{c1['id']}/post",{})
inv1=c(f"/invoices/{c1['invoiceId']}"); cn1=c(f"/invoices/{c1['recoveryNoteId']}")
ok(c1['status']=='POSTED' and inv1['kind']=='INVOICE' and near(inv1['taxable'],w1) and near(inv1['vatTotal'],w1*R) and inv1['costCenterId']==prj['id'],'posted: a tax invoice for the work done this period, on the project')
ok(cn1['kind']=='CREDIT_NOTE' and cn1['originId']==k['advance']['invoiceId'] and near(cn1['taxable'],rec1) and near(cn1['vatTotal'],rec1*R),'the advance recovered: a credit note on the advance invoice, with its tax')
ok(near(float(inv1['total'])-float(inv1['amountPaid']),net1),f'what the owner still owes on the certificate = its net due ({net1})')
ok(near(bal('RETENTION_REC'),ret1) and near(bal('CONTRACT_ADVANCES'),-(15000-rec1)),'retention receivable 1,625; contract advances down to 11,750')
integrity('books integrity after certificate 1 (receivables still match the open documents, retention matches the contracts)')
refused(400,lambda: cert({'A1':300}),'a cumulative quantity below the previous certificate')

# ═════════════ 3) variation order, certificate 2 ═════════════
refused(400,lambda: c(f"/contracts/{k['id']}/variations",{'title':'ت','lines':[{'itemId':I['A1']['id'],'qtyDelta':-700}]}),'a variation cannot take an item below what was certified','صُرف')
vo=c(f"/contracts/{k['id']}/variations",{'title':'زيادة الخرسانة والعزل','reason':'طلب المالك','lines':[{'itemId':I['A2']['id'],'qtyDelta':20},{'code':'A4','description':'عزل مائي','unit':'م2','qtyDelta':300,'rate':40}]})
v1=vo['variations'][0]
ok(v1['status']=='DRAFT' and v1['amount']==21000 and vo['value']==150000,'a variation order: +20 m3 × 450 + 300 m2 × 40 = 21,000, not in the value until approved')
k=c(f"/contract-variations/{v1['id']}/approve",{})
ok(k['value']==171000 and k['variationsValue']==21000 and k['originalValue']==150000 and any(x['code']=='A4' and x['variation'] for x in k['items']),'approved: the value is 171,000 (150,000 + 21,000) and A4 joins the bill')
I={x['code']:x for x in k['items']}
c2=cert({'A1':1000,'A2':220,'A3':0.5,'A4':150},date=D(-5),periodTo=D(-6))
# this period: 600×25 + 170×450 + 0.5×35,000 + 150×40 = 15,000 + 76,500 + 17,500 + 6,000 = 115,000
# retention 5,750; recovery min(11,750 outstanding, 10% = 11,500) = 11,500
w2=115000; ret2=5750; rec2=11500
c2=c(f"/contract-certificates/{c2['id']}/post",{})
ok(c2['workValue']==w2 and c2['retention']==ret2 and c2['recoveryNet']==rec2 and c2['cumValue']==147500 and near(c2['netDue'],round(w2*(1+R)-ret2-rec2*(1+R),2)),'certificate 2: 115,000 of work (cumulative 147,500), retention 5,750, recovery 11,500')
k=c(f"/contracts/{k['id']}")
ok(k['advance']['outstanding']==250 and near(k['pctDone'],round(147500/171000*100,2)),'250 of the advance is left to recover; 86.26% of the contract certified')

# ═════════════ 4) the final certificate, retention released, contract closed ═════════════
c3=cert({'A3':1,'A4':300},date=D(0),periodTo=D(0),isFinal=True)
# this period: 0.5×35,000 + 150×40 = 23,500; retention 1,175; the final certificate recovers all that is left: 250
c3=c(f"/contract-certificates/{c3['id']}/post",{})
ok(c3['workValue']==23500 and c3['retention']==1175 and c3['recoveryNet']==250 and c3['cumValue']==171000,'final certificate: 23,500, retention 1,175, the last 250 of the advance recovered')
k=c(f"/contracts/{k['id']}")
ok(k['status']=='COMPLETED' and k['pctDone']==100 and k['advance']['outstanding']==0 and k['retention']['balance']==8550,'completed: 100% certified, advance fully recovered, retention held 1,625 + 5,750 + 1,175 = 8,550')
ok(near(bal('CONTRACT_REVENUE'),-171000) and near(bal('CONTRACT_ADVANCES'),0),'contract revenue = the work certified (171,000); the advances account is back to zero')
ok(near(-bal('VAT_OUT'),round(171000*R,2)),f'output tax over the whole contract = the tax on the work (171,000 × {int(R*100)}% = {round(171000*R,2)}): the advance tax came back with its recovery')
refused(409,lambda: c(f"/contracts/{k['id']}/status",{'status':'CLOSED'}),'not closed while retention is held','المحتجزات')
refused(400,lambda: c(f"/contracts/{k['id']}/retention/release",{'amount':9000,'accountId':BANK}),'releasing more retention than is held')
k=c(f"/contracts/{k['id']}/retention/release",{'amount':8550,'accountId':BANK,'date':D(0)})
ok(k['retention']['balance']==0 and near(bal('RETENTION_REC'),0),'retention collected: 8,550 to the bank; the retention account is clear')
k=c(f"/contracts/{k['id']}/status",{'status':'CLOSED'}); ok(k['status']=='CLOSED','closed')
refused(409,lambda: c(f"/journals/{c1['retentionEntryId']}/reverse",{}),'a retention entry is not reversed from the journal')

# ═════════════ 5) a subcontract on the same project ═════════════
refused(400,lambda: c('/contracts',{'side':'SUBCONTRACT','title':'x','partnerId':owner['id'],'items':items}),'a subcontract with a party that is not a supplier')
s=c('/contracts',{'side':'SUBCONTRACT','title':'أعمال الكهرباء','partnerId':subc['id'],'projectId':prj['id'],'contractDate':D(-30),'items':[{'code':'E1','description':'تمديدات وتركيبات كهربائية','unit':'مقطوعية','qty':1,'rate':40000}],'advancePct':5,'retentionPct':10})
s=c(f"/contracts/{s['id']}/activate",{}); s=c(f"/contracts/{s['id']}/advance",{'date':D(-30)})
ok(s['number'].startswith('SCT') and s['advance']['net']==2000 and near(bal('SUB_ADVANCES'),2000),'subcontract: an advance of 5% (2,000) is an asset (advances to subcontractors)')
c('/payments',{'direction':'OUT','partnerId':subc['id'],'date':D(-29),'amount':round(2000*(1+R),2),'accountId':BANK})
E1=s['items'][0]['id']
sc=c(f"/contracts/{s['id']}/certificates",{'date':D(-3),'lines':[{'itemId':E1,'cumQty':0.6}]})
sc=c(f"/contract-certificates/{sc['id']}/post",{})
# work 0.6 × 40,000 = 24,000; retention 10% = 2,400; recovery 5% = 1,200; net = 24,000×(1+R) − 2,400 − 1,200×(1+R)
pinv=c(f"/invoices/{sc['invoiceId']}")
ok(pinv['direction']=='PURCHASE' and near(pinv['taxable'],24000) and sc['retention']==2400 and sc['recoveryNet']==1200 and near(float(pinv['total'])-float(pinv['amountPaid']),round(24000*(1+R)-2400-1200*(1+R),2)),'subcontractor certificate: a purchase invoice for 24,000, retention 2,400 and 1,200 of his advance recovered')
ok(near(bal('RETENTION_PAY'),-2400) and near(bal('SUB_ADVANCES'),800) and near(bal('SUBCONTRACT_COST'),24000),'retention payable 2,400; his advance down to 800; subcontract cost 24,000')
k=c(f"/contracts/{k['id']}")
ok(k['project'] and near(k['project']['revenue'],171000) and near(k['project']['cost'],24000) and near(k['project']['margin'],147000),'the project: revenue 171,000, cost 24,000 so far (the subcontract), margin 147,000')
lst=c('/contracts'); ok(lst['totals']['client']['value']==171000 and lst['totals']['sub']['retention']==2400 and len(lst['rows'])==2,'the contracts list: client value 171,000, subcontract retention 2,400')
integrity('books integrity after the subcontract (payables match, both retention accounts match their contracts)')

# ═════════════ 6) purchase requisition → quotes → comparison → award ═════════════
cement=c('/products',{'name':'إسمنت مقاوم','sku':'CEM-1','type':'STOCK','salePrice':25,'purchasePrice':18,'taxCode':'S'})
sups=[c('/partners',{'name':n,'isSupplier':True,'kind':'COMPANY','vatNumber':VAT(20+i),**ADDR}) for i,n in enumerate(['مورد أ','مورد ب','مورد ج'])]
refused(400,lambda: c('/purchase-requests',{'lines':[]}),'a request with no lines')
rq=c('/purchase-requests',{'department':'المشاريع','neededBy':D(10),'priority':'HIGH','costCenterId':prj['id'],'lines':[{'productId':cement['id'],'qty':100},{'description':'نقل المواد إلى الموقع','qty':1,'estPrice':500}]})
# estimate: 100 × 18 (the item's purchase price) + 500 = 2,300
ok(rq['status']=='DRAFT' and rq['number'].startswith('PRS') and rq['estimate']==2300 and rq['lines'][0]['estPrice']==18,'a requisition: two lines, estimated at 2,300')
refused(409,lambda: c(f"/purchase-requests/{rq['id']}/rfq",{'supplierIds':[sups[0]['id']]}),'no request for quotation before approval')
rq=c(f"/purchase-requests/{rq['id']}/submit",{}); ok(rq['status']=='SUBMITTED','submitted for approval')
refused(400,lambda: c(f"/purchase-requests/{rq['id']}/reject",{}),'a rejection needs its reason')
rq=c(f"/purchase-requests/{rq['id']}/reject",{'note':'أضف مركز التكلفة الصحيح'}); ok(rq['status']=='REJECTED' and rq['decisionNote'],'rejected with a reason')
rq=c(f"/purchase-requests/{rq['id']}",{'lines':rq['lines'],'costCenterId':prj['id'],'submit':True},m='PUT'); ok(rq['status']=='SUBMITTED','corrected and sent again')
rq=c(f"/purchase-requests/{rq['id']}/approve",{}); ok(rq['status']=='APPROVED' and rq['decidedBy'],'approved (the owner may approve his own)')
rq=c(f"/purchase-requests/{rq['id']}/rfq",{'supplierIds':[x['id'] for x in sups]})
ok(rq['status']=='RFQ' and len(rq['quotes'])==3 and all(q['number'].startswith('RFQ') for q in rq['quotes']),'three requests for quotation, one per supplier (RFQ documents)')
Q={q['partnerName']:q['id'] for q in rq['quotes']}
c(f"/purchase-requests/{rq['id']}/quotes/{Q['مورد أ']}",{'prices':{'1':17.5,'2':600},'leadDays':5},m='PUT')
c(f"/purchase-requests/{rq['id']}/quotes/{Q['مورد ب']}",{'prices':{'1':16,'2':0},'leadDays':10},m='PUT')
cmp=c(f"/purchase-requests/{rq['id']}/quotes/{Q['مورد ج']}",{'prices':{'1':18,'2':450},'leadDays':3},m='PUT')
S={x['partnerName']:x for x in cmp['suppliers']}
# أ: 1,750 + 600 = 2,350 (complete); ب: 1,600 (did not price transport); ج: 1,800 + 450 = 2,250 (complete)
ok(S['مورد أ']['net']==2350 and S['مورد ب']['complete'] is False and S['مورد ج']['net']==2250 and cmp['cheapestQuoteId']==Q['مورد ج'],'comparison: the cheapest supplier for the whole request is ج (2,250)')
# cheapest line by line: cement from ب (16 × 100 = 1,600) + transport from ج (450) = 2,050 → 200 less than ج alone
ok(cmp['lines'][0]['bestQuoteId']==Q['مورد ب'] and cmp['lines'][1]['bestQuoteId']==Q['مورد ج'] and cmp['bestMixNet']==2050 and cmp['saving']==200 and cmp['lines'][0]['spread']==2,'line by line: cement from ب, transport from ج — 2,050, saving 200; prices spread 2 a bag')
refused(400,lambda: c(f"/purchase-requests/{rq['id']}/award",{'mode':'SUPPLIER','quoteId':Q['مورد ب']}),'the whole request to a supplier who did not price every line','لم يسعّر')
rq=c(f"/purchase-requests/{rq['id']}/award",{'mode':'LINES'})
po={o['partnerName']:o for o in rq['orders']}
ok(rq['status']=='ORDERED' and len(rq['orders'])==2 and near(po['مورد ب']['total'],round(1600*(1+R),2)) and near(po['مورد ج']['total'],round(450*(1+R),2)),'awarded line by line: two purchase orders — ب for the cement, ج for the transport')
poB=c(f"/invoices/{po['مورد ب']['id']}"); ok(poB['kind']=='ORDER' and poB['status']=='DRAFT' and poB['costCenterId']==prj['id'] and poB['leadDays']==10,'the order carries the project and the supplier\'s delivery days; nothing posted yet')
ok(sorted(q['status'] for q in c(f"/purchase-requests/{rq['id']}")['quotes'])==['CONVERTED','CONVERTED','DRAFT'],'the two winning quotations are converted; the third stays for the record')
refused(409,lambda: c(f"/purchase-requests/{rq['id']}/award",{'mode':'LINES'}),'no second award')
ok(c('/purchase-requests')['counts']['ordered']>=1,'the requisitions list counts it')

# ═════════════ 7) foreign-currency revaluation ═════════════
r1,r2_=(48.0,50.0) if EG else (3.75,3.80)
c('/currencies',{'code':'USD','rate':r1,'date':D(-30)})
fcust=c('/partners',{'name':'Gulf Trading LLC','isCustomer':True,'kind':'INDIVIDUAL','phone':'0501112299','currency':'USD'})
fsup=c('/partners',{'name':'Global Parts Inc','isSupplier':True,'kind':'COMPANY','country':'US','city':'Houston','phone':'+17135550100','currency':'USD'})
def doc(direction, partner, price):
    x=c('/invoices',{'direction':direction,'kind':'INVOICE','date':D(-30),'partnerId':partner['id'],'currency':'USD','exchangeRate':r1,'lines':[{'description':'بند','qty':1,'unitPrice':price,'taxCode':'Z'}]})
    return c(f"/invoices/{x['id']}/post",{})
s_usd=doc('SALE',fcust,1000); p_usd=doc('PURCHASE',fsup,500)
c(f"/currencies/USD",{'rate':r2_,'date':D(-1)},m='PUT')
pv=c(f"/fx-revaluation/preview?date={D(-1)}")
g=round(1000*(r2_-r1),2); l=round(500*(r2_-r1),2)   # the receivable worth more (gain), the payable worth more (loss)
ok(pv['gain']==g and pv['loss']==l and pv['net']==round(g-l,2) and len(pv['lines'])==2,f'preview at {r2_}: gain {g} on the dollar receivable, loss {l} on the dollar payable')
run=c('/fx-revaluations',{'date':D(-1)})
ok(run['status']=='REVERSED' and run['reverseOn']==D(0) and run['reverseNumber'],'posted at the period end and reversed the next day (today, already)')
ok(near(bal('FX_REVAL_AR',D(-1)),g) and near(bal('FX_UNREAL_GAIN',D(-1)),-g) and near(bal('FX_UNREAL_LOSS',D(-1)),l) and near(bal('FX_REVAL_AP',D(-1)),-l),'on that day: the valuation accounts beside receivables and payables carry the difference')
ok(near(bal('FX_REVAL_AR'),0) and near(bal('FX_UNREAL_GAIN'),0),'after the reversal they are back to zero')
integrity('books integrity after the revaluation (the customers and suppliers accounts themselves were not touched)')
c(f"/currencies/USD",{'rate':r2_,'date':D(0)},m='PUT')
c(f"/currencies/USD",{'rate':r2_+0.05,'date':D(0)},m='PUT')
run2=c('/fx-revaluations',{'date':D(0)})
ok(run2['status']=='POSTED' and run2['reverseOn']==D(1),"today's revaluation waits for tomorrow to be reversed")
refused(409,lambda: c('/fx-revaluations',{'date':D(0)}),'no second revaluation while one is not reversed')
refused(400,lambda: c('/fx-revaluations',{'date':D(5)}),'no revaluation dated in the future')
refused(409,lambda: c(f"/journals/{run2['entryId']}/reverse",{}),'its entry is undone from its own screen, not the journal')
run2=c(f"/fx-revaluations/{run2['id']}/cancel",{}); ok(run2['status']=='CANCELLED' and near(bal('FX_REVAL_AR'),0),'cancelled: reversed on its own date')

# ═════════════ 8) fixed assets: partial disposal and impairment reversal ═════════════
pcs=c('/assets',{'name':'أجهزة حاسب','acquisitionDate':'2025-01-01','cost':60000,'usefulLifeMonths':60,'payAccountId':BANK})
c(f"/assets/{pcs['id']}",{'quantity':10},m='PUT')
refused(400,lambda: c(f"/assets/{pcs['id']}/partial-dispose",{'date':'2025-07-15','qty':10}),'all ten is a full disposal, not a part')
pd=c(f"/assets/{pcs['id']}/partial-dispose",{'date':'2025-07-15','qty':3,'proceeds':15000,'accountId':BANK})
# six months depreciated first (Jan–Jun, 1,000 a month) → acc 6,000; three of ten: cost 18,000, acc 1,800, NBV 16,200; sold 15,000 → loss 1,200
ok(pd['costOut']==18000 and pd['accOut']==1800 and pd['nbvOut']==16200 and pd['gainLoss']==-1200,'three of ten computers sold for 15,000: cost 18,000 out, depreciation 1,800 out, a loss of 1,200')
a=c(f"/assets/{pcs['id']}")
ok(a['cost']==42000 and a['accumulated']==4200 and a['quantity']==7 and near(a['nextAmount'],700),'the seven left: cost 42,000, depreciation 4,200; 37,800 over the 54 months left = 700 a month')
mac=c('/assets',{'name':'آلة تغليف','acquisitionDate':'2025-01-01','cost':24000,'usefulLifeMonths':24,'payAccountId':BANK})
c(f"/assets/{mac['id']}/impairment",{'date':'2025-07-01','amount':6000})
# Jan–Jun: 6,000; impaired 6,000 → NBV 12,000 over 18 months = 666.67; Jul–Sep: 2,000; saved by the impairment: 6,000 × 3/18 = 1,000 → at most 5,000 written back
refused(400,lambda: c(f"/assets/{mac['id']}/impairment-reversal",{'date':'2025-10-01','amount':5500}),'writing back more than the impairment less the depreciation it saved','5000')
c(f"/assets/{mac['id']}/impairment-reversal",{'date':'2025-10-01','amount':5000})
m=c(f"/assets/{mac['id']}")
# carrying: 24,000 − (6,000 + 6,000 + 2,000 − 5,000) = 15,000 = what it would carry with no impairment (24,000 − 9 × 1,000)
ok(near(m['impairment'],1000) and near(m['cost']-m['accumulated'],15000,0.02),'impairment reversed: the machine carries 15,000 — what it would have carried had it never been impaired')
vf=c('/assets/verify'); ok(vf['ok'],'the register checks pass (accumulated = opening + months posted + impairment − what left with the part sold) '+str([x['label'] for x in vf['checks'] if x['level']=='bad'][:2]))
mv=c('/assets/movement?from=2025-01-01&to=2025-12-31'); tt=mv['total']
ok(near(tt['costOpen']+tt['additions']-tt['costOut'],tt['costClose']) and near(tt['accOpen']+tt['broughtIn']+tt['charge']+tt['impairment']-tt['accOut'],tt['accClose']) and tt['costOut']>=18000,'movement of 2025 still adds up with the part sold and the reversal')

# ═════════════ 9) work shifts and approved leave in attendance ═════════════
nat='EGYPTIAN' if EG else 'SAUDI'
e1=c('/employees',{'name':'عامل مسائي','nationality':nat,'hireDate':'2025-01-01','basic':4000,'housing':0,'transport':0,'otherAllow':0,'gosi':False})
e2=c('/employees',{'name':'عامل صباحي','nationality':nat,'hireDate':'2025-01-01','basic':4000,'housing':0,'transport':0,'otherAllow':0,'gosi':False})
refused(400,lambda: c('/hr/shifts',{'name':'x','workStart':'25:00','workHours':8}),'a shift start that is not a time')
ev=c('/hr/shifts',{'name':'الوردية المسائية','workStart':'16:00','workHours':8,'graceMinutes':15,'weekend':[5,6]})
ok(ev['name']=='الوردية المسائية' and [x for x in c('/hr/shifts')['rows'] if x['id']==ev['id']][0]['workEnd']=='00:00','an evening shift 16:00–00:00')
c('/hr/shifts/assign',{'shiftId':ev['id'],'employeeIds':[e1['id']]})
ls=c('/hr/shifts'); ok(ls['rows'][0]['employees']==1 and ls['withoutShift']>=1,'one employee on the evening shift; the others follow the establishment hours')
# a past working day that is neither a Friday nor a Saturday
wd=next(T-datetime.timedelta(days=k_) for k_ in range(2,12) if (T-datetime.timedelta(days=k_)).weekday() not in (4,5))
c('/attendance/day',{'date':wd.isoformat(),'rows':[{'employeeId':e1['id'],'status':'PRESENT','timeIn':'16:20','timeOut':'00:30'},{'employeeId':e2['id'],'status':'PRESENT','timeIn':'08:20','timeOut':'16:20'}]},m='PUT')
P=wd.strftime('%Y-%m'); sh_=c(f'/attendance?period={P}'); E_={e['name']:e for e in sh_['employees']}
a1=E_['عامل مسائي']['days'][wd.isoformat()]; a2=E_['عامل صباحي']['days'][wd.isoformat()]
# evening: 20 minutes after 16:00 (grace 15) → late 20; 16:20→00:30 = 8h10 → 0.17 extra < 0.5 → no overtime. Morning: 20 after 08:00 (grace 10) → 20
ok(a1['late']==20 and a1['overtime']==0 and near(a1['hours'],8.17) and a2['late']==20,'each employee measured by his own hours: the evening shift from 16:00, the others from 08:00')
ok(E_['عامل مسائي']['shiftName']=='الوردية المسائية' and any(x for x in E_['عامل مسائي']['offDays'] if datetime.date.fromisoformat(x).weekday()==5),"the evening shift's rest days include Saturday")
sat=next((T-datetime.timedelta(days=k_)) for k_ in range(2,12) if (T-datetime.timedelta(days=k_)).weekday()==5)
c('/attendance/day',{'date':sat.isoformat(),'rows':[{'employeeId':e1['id'],'status':'PRESENT','timeIn':'16:00','timeOut':'20:00'},{'employeeId':e2['id'],'status':'PRESENT','timeIn':'08:00','timeOut':'12:00'}]},m='PUT')
S2={e['name']:e for e in c(f"/attendance?period={sat.strftime('%Y-%m')}")['employees']}
ok(S2['عامل مسائي']['days'][sat.isoformat()]['overtime']==4 and S2['عامل صباحي']['days'][sat.isoformat()]['overtime']==0,'Saturday is a rest day for the evening shift only: all four hours are overtime for him')
lv_from=next(T-datetime.timedelta(days=k_) for k_ in range(2,20) if (T-datetime.timedelta(days=k_)).month==wd.month and (T-datetime.timedelta(days=k_))!=wd and (T-datetime.timedelta(days=k_))!=sat)
c('/hr/leave-requests',{'employeeId':e2['id'],'type':'ANNUAL','fromDate':lv_from.isoformat(),'toDate':lv_from.isoformat(),'approve':True})
S3={e['name']:e for e in c(f"/attendance?period={lv_from.strftime('%Y-%m')}")['employees']}
dl=S3['عامل صباحي']['days'].get(lv_from.isoformat())
ok(dl and dl['status']=='LEAVE' and dl.get('fromLeave') and S3['عامل صباحي']['leaveFromLeaves']>=1,'the approved leave shows in attendance on its day, without typing it again')
refused(409,lambda: c(f"/hr/shifts/{ev['id']}",m='DELETE'),'a shift with employees is not deleted')

# ═════════════ 10) a fine the driver bears → an advance recovered by payroll ═════════════
v=c('/fleet/vehicles',{'plate':'ر س ح 4455','make':'نيسان','model':'باترول','year':2024,'type':'PICKUP','fuelType':'DIESEL','odometer':5000,'driverName':'عامل صباحي','employeeId':e2['id']})
fine=c('/fleet/incidents',{'vehicleId':v['id'],'kind':'VIOLATION','date':D(-2),'reference':'V-9001','description':'وقوف خاطئ','amount':500,'borneBy':'DRIVER','employeeId':e2['id']})
adv0=bal('EMP_ADVANCES')
pd=c(f"/fleet/incidents/{fine['id']}/pay",{'payAccountId':BANK,'installment':250})
ok(pd['status']=='PAID' and pd['loanId'] and near(bal('EMP_ADVANCES')-adv0,500),'the establishment pays 500 for the driver: an advance to him (employee advances +500), not an expense')
ln=[x for x in c('/hr/loans') if x['id']==pd['loanId']]
ok(ln and float(ln[0]['installment'])==250,'recovered from his salary at 250 a month')
c(f"/fleet/incidents/{fine['id']}/unpay",{}); ok(near(bal('EMP_ADVANCES'),adv0),'undoing the payment cancels the advance')

# ═════════════ 11) a fixed-amount coupon ═════════════
plan=c('/subs/plans',{'name':'خطة شهرية','period':'MONTH','price':300,'taxCode':'S'})
refused(400,lambda: c('/subs/coupons',{'code':'FIX0','kind':'AMOUNT','amount':0}),'an amount coupon of nothing')
cp=c('/subs/coupons',{'code':'fix50','kind':'AMOUNT','amount':50,'periods':1})
ok(cp['kind']=='AMOUNT' and cp['amount']==50 and cp['pct'] is None,'a coupon of 50 off one period')
mbr=c('/partners',{'name':'مشترك','isCustomer':True,'kind':'INDIVIDUAL','phone':'0507770011'})
sb=c('/subs',{'partnerId':mbr['id'],'planId':plan['id'],'startDate':D(0),'couponCode':'FIX50'})
ok(near(sb['invoices'][0]['net'],250),'the first period billed 300 − 50 = 250')

# ═════════════ 12) the damage found at a rental return goes on the contract ═════════════
rcar=c('/rentals/assets',{'name':'سيارة تأجير','kind':'VEHICLE','rateDay':100,'deposit':0,'meter':1000,'meterUnit':'كم'})
rct=c('/rentals/contracts',{'partnerId':owner['id'],'startDate':D(-2),'endDate':D(0),'lines':[{'assetId':rcar['id']}],'reserve':True})
rct=c(f"/rentals/contracts/{rct['id']}/deliver",{'date':D(-2),'lines':[{'assetId':rcar['id'],'meterOut':1000}]})
chk=c(f"/rentals/contracts/{rct['id']}/inspections")['assets'][0]['checklist']
c(f"/rentals/contracts/{rct['id']}/inspections",{'kind':'IN','assetId':rcar['id'],'items':[{'name':n,'ok':n!='الإطارات'} for n in chk],'meter':1200,'damageAmount':400,'notes':'إطار تالف'})
rct=c(f"/rentals/contracts/{rct['id']}/return",{'date':D(0),'lines':[{'assetId':rcar['id'],'meterIn':1200}]})
ok(any('أضرار' in x['description'] and x['amount']==400 for x in rct['charges']),'the 400 of damage valued on the return record is on the return invoice')
refused(400,lambda: c(f"/rentals/contracts/{rct['id']}/charge-damages",{}),'nothing left to charge twice')

# ═════════════ 13) the customer balances report measures the limit on the net ═════════════
both=c('/partners',{'name':'عميل ومورد','isCustomer':True,'isSupplier':True,'kind':'COMPANY','vatNumber':VAT(40),'creditLimit':1000,**ADDR})
x=c('/invoices',{'direction':'SALE','kind':'INVOICE','date':D(0),'partnerId':both['id'],'lines':[{'description':'خدمة','qty':1,'unitPrice':1000,'taxCode':'S'}]})
y=c('/invoices',{'direction':'PURCHASE','kind':'INVOICE','date':D(0),'partnerId':both['id'],'lines':[{'description':'خدمة','qty':1,'unitPrice':800,'taxCode':'S'}]}); c(f"/invoices/{y['id']}/post",{})
c(f"/invoices/{x['id']}/post",{})   # owes 1,000×(1+R); we owe him 800×(1+R) → net exposure 200×(1+R), under the 1,000 limit
rows=c('/reports/run/fin.partner-balances?role=CUSTOMER')['rows']
mine=[r for r in rows if r.get('name')=='عميل ومورد']
ok(mine and mine[0]['overLimit']=='' and near(mine[0]['available'],round(1000-200*(1+R),2)),'over the limit gross, not on the net: the report agrees with posting (available = 1,000 − the net it owes)')

# ═════════════ 14) an owner over his credit limit: refused, and a manager posts over it ═════════════
tight=c('/partners',{'name':'مالك بحد ائتمان','isCustomer':True,'kind':'COMPANY','vatNumber':VAT(41),'creditLimit':5000,**ADDR})
kt=c('/contracts',{'title':'عقد صغير','partnerId':tight['id'],'items':[{'code':'1','description':'أعمال','qty':1,'rate':100000}],'advancePct':10,'retentionPct':5})
kt=c(f"/contracts/{kt['id']}/activate",{})
refused(409,lambda: c(f"/contracts/{kt['id']}/advance",{}),'the advance invoice is held to the owner\'s credit limit','حد الائتمان')
ok(c(f"/contracts/{kt['id']}")['advance'].get('invoiceId') is None,'nothing is left behind by the refusal')
kt=c(f"/contracts/{kt['id']}/advance",{'overrideCreditLimit':True})
ok(kt['advance']['net']==10000,'a manager posts the advance over the limit')
ct1=c(f"/contracts/{kt['id']}/certificates",{'date':D(0),'lines':[{'itemId':kt['items'][0]['id'],'cumQty':0.3}]})
refused(409,lambda: c(f"/contract-certificates/{ct1['id']}/post",{}),'a certificate is held to the credit limit too','حد الائتمان')
ct1=c(f"/contract-certificates/{ct1['id']}/post",{'overrideCreditLimit':True})
ok(ct1['status']=='POSTED' and ct1['workValue']==30000,'and posted over it by a manager')

integrity('books integrity at the end')
print('FAILS', lib.fails); sys.exit(1 if lib.fails else 0)
