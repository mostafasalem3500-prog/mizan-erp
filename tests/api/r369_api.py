"""3.69: customer relationship management (leads, opportunities, the pipeline, the documents an opportunity leads to, own-only
access, the public lead form), item costs and margins, incentive schemes with targets (weights, caps, gate, accelerator,
steps, proration, settling and paying both ways), and the team measure in commission plans.
Every expected figure below is computed by hand in the comment beside it."""
import sys, os, time, datetime, calendar; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import *
import lib
EG='3200' in B; R=0.14 if EG else 0.15; NAT='EGYPTIAN' if EG else 'SAUDI'
def refused(code, fn, name, has=None):
    try: fn(); ok(False,name)
    except E as e: ok(str(code) in str(e)[:3] and (has is None or has in str(e)), name+' → '+str(e)[:90])
T=datetime.date.today(); D=lambda n=0: (T+datetime.timedelta(days=n)).isoformat(); d=D()
me=lambda dt: dt.replace(day=calendar.monthrange(dt.year,dt.month)[1])
ADDR={'street':'طريق الملك فهد','buildingNo':'1234','district':'العليا','city':'الرياض','postalCode':'12211','phone':'0501234567'}
t=register('r369'); c=lambda *a,**k: call(*a,tok=t,**k)
acc={x.get('systemKey'):x for x in c('/accounts')['rows'] if x.get('systemKey')}
def bal(key):
    a=[x for x in c('/accounts')['rows'] if x.get('systemKey')==key]
    if not a: return 0.0
    r=[x for x in c(f"/reports/trial-balance?from=2020-01-01&to={D(400)}")['rows'] if x['id']==a[0]['id']]
    return round(float(r[0]['closingDr'])-float(r[0]['closingCr']),2) if r else 0.0
c('/journals',{'date':D(-60),'memo':'رأس المال','lines':[{'accountId':acc['BANK']['id'],'debit':900000,'credit':0},{'accountId':acc['CAPITAL']['id'],'debit':0,'credit':900000}]})
BANK=acc['BANK']['id']
sup=c('/partners',{'name':'مورد','isSupplier':True,'kind':'COMPANY','vatNumber':'300000000000003' if not EG else '200000001',**ADDR})
n_=[0]
def cust(name):
    n_[0]+=1; return c('/partners',{'name':name,'isCustomer':True,'kind':'INDIVIDUAL','phone':f'05077700{n_[0]:02d}'})
svc=c('/products',{'name':'عقد توريد وتركيب','sku':'SV1','type':'SERVICE','salePrice':9000,'purchasePrice':0,'taxCode':'S'})
SALES=0.0   # net sales of the establishment in this test, kept by hand

# ═════════════ CRM: stages and leads ═════════════
meta=c('/crm/meta'); st={s['name']:s for s in meta['stages']}
ok([s['name'] for s in meta['stages']]==['جديدة','تأهيل وتحديد الحاجة','عرض سعر','تفاوض','مكسوبة','خاسرة'] and st['جديدة']['probability']==10 and st['تفاوض']['probability']==75 and st['مكسوبة']['kind']=='WON' and st['عرض سعر']['onQuote'],'six stages to start with: four open (10, 25, 50, 75%), won and lost; «quotation» is where a quoted opportunity lands')
refused(400,lambda: c('/crm/leads',{'name':''}),'a lead needs a name')
refused(400,lambda: c('/crm/leads',{'name':'س','email':'not-an-email'}),'a wrong e-mail is refused')
L1=c('/crm/leads',{'name':'فهد العتيبي','companyName':'مؤسسة الريادة','phone':'0551112233','source':'WEBSITE','expectedValue':20000,'interest':'توريد وتركيب مكيفات'})
ok(L1['number'].startswith('LD-') and L1['status']=='NEW' and L1['sourceName']=='الموقع الإلكتروني' and L1['duplicates']==[],'a lead: numbered, new, from the website')
L2=c('/crm/leads',{'name':'فهد ع.','phone':'+966 55 111 2233','source':'CALL'})
ok(len(L2['duplicates'])==1 and L2['duplicates'][0]['kind']=='lead' and L1['number'] in L2['duplicates'][0]['label'],'the same phone written another way is recognised as someone already known')
ok(c(f"/crm/leads/{L1['id']}/status",{'status':'CONTACTED'})['status']=='CONTACTED','contacted')
refused(400,lambda: c(f"/crm/leads/{L2['id']}/status",{'status':'UNQUALIFIED'}),'setting a lead aside needs the reason')
ok(c(f"/crm/leads/{L2['id']}/status",{'status':'UNQUALIFIED','reason':'NO_RESPONSE'})['lostReason']=='NO_RESPONSE','set aside: no response')
refused(400,lambda: c(f"/crm/leads/{L1['id']}/convert",{'opportunity':False}),'converting to nothing is refused')
cu=cust('فهد العتيبي')
cv=c(f"/crm/leads/{L1['id']}/convert",{'partnerId':cu['id'],'opportunity':{'title':'مكيفات مؤسسة الريادة'}})
O1=cv['opportunity']
# the opportunity takes the lead's 20,000 and starts at 10% → weighted 2,000
ok(cv['lead']['status']=='CONVERTED' and cv['lead']['partnerId']==cu['id'] and O1['number'].startswith('OP-') and O1['amount']==20000 and O1['stageName']=='جديدة' and O1['probability']==10 and O1['weighted']==2000 and O1['sourceName']=='الموقع الإلكتروني','converted: the customer, and an opportunity of 20,000 at 10% = 2,000 weighted')
refused(409,lambda: c(f"/crm/leads/{L1['id']}/convert",{'partnerId':cu['id']}),'a lead converts once')
refused(409,lambda: c(f"/crm/leads/{L1['id']}",m='DELETE'),'a converted lead is not deleted')

# ═════════════ CRM: opportunities and the board ═════════════
refused(400,lambda: c('/crm/opportunities',{'title':'بلا عميل','amount':100}),'an opportunity needs a customer or at least a contact name')
O2=c('/crm/opportunities',{'title':'تجهيز معرض','contactName':'شركة الأمل','contactPhone':'0559998877','amount':50000,'expectedClose':D(-3)})
ok(O2['overdue'] and O2['customer']=='شركة الأمل' and O2['partnerId'] is None,'an opportunity for someone who is not a customer yet; its closing date passed, so it is overdue')
b=c('/crm/board')
# 20,000 × 10% + 50,000 × 10% = 7,000
ok(b['totals']=={'count':2,'amount':70000,'weighted':7000} and [s['count'] for s in b['stages']]==[2,0,0,0],'the board: two opportunities, 70,000, weighted 7,000')
m=c(f"/crm/opportunities/{O2['id']}/move",{'stageId':st['تفاوض']['id']})
ok(m['stageName']=='تفاوض' and m['weighted']==37500 and len(m['history'])==2,'moved to negotiation: 50,000 × 75% = 37,500')
refused(400,lambda: c(f"/crm/opportunities/{O2['id']}/move",{'stageId':st['خاسرة']['id']}),'losing an opportunity needs the reason')
lo=c(f"/crm/opportunities/{O2['id']}/move",{'stageId':st['خاسرة']['id'],'reason':'PRICE','competitor':'منافس'})
ok(lo['status']=='LOST' and lo['lostReasonName']=='السعر' and lo['weighted']==0 and lo['closedAt']==d,'lost on price: closed today, nothing weighted')
refused(409,lambda: c(f"/crm/opportunities/{O2['id']}",{'title':'تعديل','contactName':'شركة الأمل','amount':1},m='PUT'),'a closed opportunity is not edited')
ro=c(f"/crm/opportunities/{O2['id']}/reopen",{})
ok(ro['status']=='OPEN' and ro['stageName']=='تفاوض' and ro['lostReason'] is None,'reopened: back in the stage it was lost from')
# an own probability overrides the stage's
ok(c(f"/crm/opportunities/{O2['id']}",{'title':'تجهيز معرض','contactName':'شركة الأمل','amount':50000,'expectedClose':D(-3),'probability':60},m='PUT')['weighted']==30000 and c(f"/crm/opportunities/{O2['id']}",{'title':'تجهيز معرض','contactName':'شركة الأمل','amount':50000,'expectedClose':D(-3),'probability':''},m='PUT')['weighted']==37500,'an opportunity may carry its own chance (60% → 30,000); cleared, the stage\'s applies again')

# ═════════════ CRM: quotation → invoice → won ═════════════
other=cust('عميل آخر')
QT=lambda partner: c('/invoices',{'direction':'SALE','kind':'QUOTATION','date':d,'partnerId':partner['id'],'crmOppId':O1['id'],'salesRepId':None,'pricesIncludeVat':False,'lines':[{'productId':svc['id'],'qty':2,'unitPrice':9000,'taxCode':'S'}]})
refused(400,lambda: QT(other),'a quotation for another customer does not take the opportunity','عميل')
q=QT(cu); o=c(f"/crm/opportunities/{O1['id']}")
# 2 × 9,000 = 18,000 before VAT; the opportunity takes it and moves up to «quotation» (50%) → 9,000
ok(o['quotationNumber']==q['number'] and o['amount']==18000 and o['stageName']=='عرض سعر' and o['weighted']==9000 and o['history'][-1].get('auto')=='quotation' and len(o['documents'])==1,'the quotation is the opportunity\'s: 18,000, moved to «quotation», weighted 9,000')
dr=c(f"/invoices/{q['id']}/convert",{'kind':'INVOICE'}); ok(c(f"/crm/opportunities/{O1['id']}")['status']=='OPEN','converting the quotation to a draft invoice wins nothing yet')
c(f"/invoices/{dr['id']}/post",{}); SALES+=18000
o=c(f"/crm/opportunities/{O1['id']}")
ok(o['status']=='WON' and o['wonAmount']==18000 and o['invoiceId']==dr['id'] and o['closedAt']==d and o['stageName']=='مكسوبة' and o['partner']['sales']==18000,'posting the invoice wins the opportunity at 18,000; the customer\'s sales show beside it')
refused(409,lambda: c(f"/crm/opportunities/{O1['id']}/reopen",{}),'an opportunity won by an invoice is not reopened')
refused(409,lambda: c(f"/crm/opportunities/{O1['id']}",m='DELETE'),'an opportunity with documents is not deleted')
O3=c('/crm/opportunities',{'title':'صيانة سنوية','partnerId':other['id'],'amount':30000,'source':'REFERRAL'})
c(f"/crm/opportunities/{O3['id']}/move",{'stageId':st['خاسرة']['id'],'reason':'COMPETITOR'})
dash=c('/crm/dashboard'); k=dash['kpis']
# won 1 (18,000) · lost 1 (30,000) → win rate 50% · open 1: 50,000 at 75% = 37,500 · leads 2, one converted → 50%
ok(k['won']==1 and k['wonValue']==18000 and k['lost']==1 and k['lostValue']==30000 and k['winRate']==50 and k['open']==1 and k['openAmount']==50000 and k['weighted']==37500 and k['avgDeal']==18000,'figures: won 1 for 18,000, lost 1, win rate 50%, open 50,000 weighted 37,500')
ok(k['newLeads']==2 and k['converted']==1 and k['leadConversion']==50 and k['openLeads']==0,'leads: two came in, one became an opportunity (50%)')
web=[x for x in dash['bySource'] if x['source']=='WEBSITE'][0]
ok(web['leads']==1 and web['converted']==1 and web['won']==1 and web['wonValue']==18000 and dash['lostReasons']==[{'reason':'COMPETITOR','name':'اختار منافساً','count':1,'amount':30000}],'by source: the website brought one lead, converted and won for 18,000; lost reasons: a competitor once')
ok([x['number'] for x in dash['attention']['overdue']]==[O2['number']] and dash['attention']['noNext']==1,'needs attention: the overdue opportunity, with no next activity set')
pc=c(f"/crm/partners/{cu['id']}"); ok(pc['totals']['won']==1 and pc['totals']['wonValue']==18000 and pc['lead']['number']==L1['number'],'the customer\'s file: one opportunity won for 18,000, and the lead he came from')
c(f"/records/crm_opp/{O2['id']}/activities",{'kind':'CALL','title':'اتصال متابعة العرض','dueDate':D(2)})
ok(c(f"/crm/opportunities/{O2['id']}")['nextActivity']==D(2) and c('/crm/dashboard')['attention']['noNext']==0,'an activity on the opportunity (the record panel) becomes its next step')
cal=c(f"/calendar?from={D(-10)}&to={D(10)}"); ok(any(e['type']=='crm' and O2['number'] in e['title'] for e in cal['events']),'the business calendar shows when the opportunity should close')
ok(any('تجاوزت تاريخ إقفالها' in x['text'] for x in c('/alerts')['items']),'«needs your attention» says an opportunity is past its closing date')
refused(409,lambda: c(f"/crm/stages/{st['مكسوبة']['id']}",m='DELETE'),'«won» is not deleted')
refused(409,lambda: c(f"/crm/stages/{st['تفاوض']['id']}",m='DELETE'),'a stage opportunities passed through is not deleted')
ns=c('/crm/stages',{'name':'زيارة ومعاينة','probability':40}); ok(ns['kind']=='OPEN' and c(f"/crm/stages/{ns['id']}",m='DELETE')['ok'],'a stage of the establishment\'s own is added, and deleted while unused')

# ═════════════ CRM: own-only access, and the public form ═════════════
mail=f"rep{time.time_ns()}@t.sa"; mu=c('/users',{'email':mail,'fullName':'مندوب','password':'Passw0rd!','role':'SALES'})
tr=call('/auth/login',{'email':mail,'password':'Passw0rd!'})['token']; u=lambda *a,**k: call(*a,tok=tr,**k)
RB=c('/sales-reps',{'name':'مندوب ب','userId':mu['userId']})
ok(len(u('/crm/leads')['rows'])==2,'without the limit a representative sees every lead')
ok(c('/crm/settings',{'ownOnly':True},m='PUT')['ownOnly'] and u('/crm/meta')['own'],'the establishment limits representatives to their own')
ok(u('/crm/leads')['rows']==[] and u('/crm/opportunities')==[],'now he sees none of the others\' leads or opportunities')
refused(404,lambda: u(f"/crm/leads/{L2['id']}"),'nor opens one by its address')
refused(404,lambda: u(f"/records/crm_opp/{O2['id']}"),'nor its notes and activities')
mine=u('/crm/leads',{'name':'عميل المندوب','phone':'0553334455'})
ok(mine['salesRepId']==RB['id'] and len(u('/crm/leads')['rows'])==1 and len(c('/crm/leads')['rows'])==3,'what he enters is his; the owner still sees all three')
c('/crm/settings',{'ownOnly':False},m='PUT')
fs=c('/crm/settings',{'formEnabled':True,'formTitle':'اطلب عرض سعر'},m='PUT'); tok=fs['formToken']
info=call(f'/public/lead/{tok}'); ok(len(tok)==32 and info['title']=='اطلب عرض سعر' and 'company' in info,'the public form answers by its address with the establishment\'s name')
refused(400,lambda: call(f'/public/lead/{tok}',{'name':'زائر'}),'the form needs a phone or an e-mail')
r=call(f'/public/lead/{tok}',{'name':'زائر الموقع','phone':'0556667788','message':'أريد عرض سعر لعشرة أجهزة'})
fl=[x for x in c('/crm/leads')['rows'] if x['name']=='زائر الموقع'][0]
ok(r['ok'] and fl['via']=='FORM' and fl['source']=='WEBSITE' and fl['interest']=='أريد عرض سعر لعشرة أجهزة' and fl['number']==r['number'],'a visitor\'s request arrives as a lead from the website')
n0=len(c('/crm/leads')['rows']); call(f'/public/lead/{tok}',{'name':'bot','phone':'0556667789','website':'http://spam'})
ok(len(c('/crm/leads')['rows'])==n0,'a filled hidden field (a robot) leaves nothing behind')
c('/crm/settings',{'formEnabled':False},m='PUT'); refused(404,lambda: call(f'/public/lead/{tok}'),'switched off, the form\'s address answers nothing')
refused(404,lambda: call('/public/lead/'+'0'*32),'an unknown address answers nothing')

# ═════════════ item costs and margins ═════════════
P1=c('/products',{'name':'مكيف سبليت','sku':'AC1','type':'STOCK','salePrice':66,'purchasePrice':50,'taxCode':'S'})
P2=c('/products',{'name':'ريموت','sku':'RM1','type':'STOCK','salePrice':90,'purchasePrice':100,'taxCode':'S'})
def buy(prod, qty, price, ref):
    x=c('/invoices',{'direction':'PURCHASE','kind':'INVOICE','date':d,'partnerId':sup['id'],'supplierRef':ref,'lines':[{'productId':prod['id'],'qty':qty,'unitPrice':price,'taxCode':'S'}]}); c(f"/invoices/{x['id']}/post",{})
buy(P1,10,50,'B-1'); time.sleep(1.1); buy(P1,10,60,'B-2'); buy(P2,5,100,'B-3')
cs=c('/costs'); S=cs['settings']; rows={x['sku']:x for x in cs['rows']}; a=rows['AC1']
price=round(66/(1+R),4) if S['pricesIncludeVat'] else 66
# 10 at 50 and 10 at 60 → average 55; the last purchase 60 is 20% above the one before; margin at the selling price (66 before VAT) = 11 ÷ 66 = 16.67%
ok(S['targetMarginPct']==25 and a['avgCost']==55 and a['cost']==55 and a['costFrom']=='AVG' and a['lastCost']==60 and a['prevCost']==50 and a['risePct']==20 and near(a['price'],price,0.0002) and near(a['marginPct'],(price-55)/price*100,0.011),'cost: average 55 in stock, last purchase 60 (20% above the one before), margin at the selling price')
# the price that leaves 25%: 55 ÷ (1 − 0.25) = 73.33
ok('LOW_MARGIN' in a['flags'] and 'COST_UP' in a['flags'] and a['suggestNet']==73.33 and near(a['suggestShown'],73.33*(1+R) if S['pricesIncludeVat'] else 73.33,0.011),'under the 25% target and its cost rose: the price that would leave 25% is 73.33 before VAT')
ok('BELOW_COST' in rows['RM1']['flags'] and rows['RM1']['cost']==100,'an item priced under its cost is marked')
x=c('/invoices',{'direction':'SALE','kind':'INVOICE','date':d,'partnerId':other['id'],'salesRepId':None,'pricesIncludeVat':False,'lines':[{'productId':P1['id'],'qty':2,'unitPrice':50,'taxCode':'S'}]}); c(f"/invoices/{x['id']}/post",{}); SALES+=100
a={y['sku']:y for y in c('/costs')['rows']}['AC1']
# sold 2 at 50 = 100, their cost 2 × 55 = 110 → a loss of 10, margin −10%
ok(a['soldQty']==2 and a['soldNet']==100 and a['soldCost']==110 and a['soldMarginPct']==-10 and a['belowLines']==1 and a['belowLoss']==10 and 'SOLD_BELOW' in a['flags'] and a['stockQty']==18,'sold below cost: 2 for 100 that cost 110 → 10 lost, margin −10%')
ok(any('بأقل من تكلفته' in i['text'] for i in c('/alerts')['items']),'«needs your attention» reports the sale below cost')
ok(c('/costs/settings',{'targetMarginPct':30},m='PUT')['targetMarginPct']==30 and {y['sku']:y for y in c('/costs')['rows']}['AC1']['suggestNet']==78.57,'with a 30% target the price becomes 55 ÷ 0.70 = 78.57')
refused(400,lambda: c('/costs/settings',{'targetMarginPct':99},m='PUT'),'a target margin of 99% is refused')
ap=c('/costs/prices',{'items':[{'productId':P1['id'],'price':80}]})
ok(ap['updated']==1 and ap['changes'][0]['from']==66 and float([y for y in c('/products?limit=200') if y['id']==P1['id']][0]['salePrice'])==80,'the new price is written to the item')
hist=c(f"/costs/items/{P1['id']}"); cm=[m for m in hist['months'] if m['month']==d[:7]][0]
ok(cm['boughtQty']==20 and cm['buyUnit']==55 and cm['soldQty']==2 and cm['sellUnit']==50 and cm['costUnit']==55 and [p['unit'] for p in hist['purchases']]==[60,50],'the item\'s month: bought 20 at 55 on average, sold 2 at 50 that cost 55; its purchases, newest first')

# ═════════════ incentive schemes ═════════════
eA=c('/employees',{'name':'سالم المبيعات','basic':5000,'gosi':False,'nationality':NAT,'department':'المبيعات','hireDate':D(-400)})
eB=c('/employees',{'name':'هند الدعم','basic':6000,'gosi':False,'nationality':NAT,'department':'خدمة العملاء','hireDate':D(-10)})
own=[x for x in c('/users') if x['role']=='OWNER'][0]
RA=c('/sales-reps',{'name':'سالم','employeeId':eA['id'],'team':'فريق الرياض','userId':own.get('userId') or own['id']})
RC=c('/sales-reps',{'name':'زميل سالم','team':'فريق الرياض'})
def sale(rep, amount, partner):
    x=c('/invoices',{'direction':'SALE','kind':'INVOICE','date':d,'partnerId':partner['id'],'salesRepId':rep['id'],'pricesIncludeVat':False,'lines':[{'productId':svc['id'],'qty':1,'unitPrice':amount,'taxCode':'S'}]})
    return c(f"/invoices/{x['id']}/post",{})
big=cust('عميل كبير'); iA=sale(RA,120000,big); SALES+=120000; sale(RC,40000,cust('عميل الزميل')); SALES+=40000
c('/payments',{'direction':'IN','date':d,'partnerId':big['id'],'amount':round(120000*(1+R),2),'accountId':BANK,'allocations':[{'invoiceId':iA['id'],'amount':round(120000*(1+R),2)}]})
im=c('/incentives'); ok(set(im['periods'])=={'MONTH','QUARTER','HALF','YEAR'} and 'SALES' in im['sources'] and im['sources']['ABSENCE_DAYS']['down'] and im['schemes']==[],'four period lengths; measures read from the books or entered by hand; no schemes yet')
SCH=lambda **k: {'name':'حافز المبيعات الشهري','period':'MONTH','basis':'FIXED','basisValue':2000,'kpis':[{'source':'SALES','weight':60},{'source':'COLLECTED','weight':20},{'source':'MANUAL','label':'رضا العملاء','weight':20}],'curve':{'mode':'LINEAR','gatePct':60,'accelerator':2,'capPct':150},**k}
refused(400,lambda: c('/incentives',SCH(kpis=[])),'a scheme needs a measure')
refused(400,lambda: c('/incentives',SCH(kpis=[{'source':'SALES','weight':50},{'source':'SALES','weight':50}])),'the same measure twice is refused')
refused(400,lambda: c('/incentives',SCH(kpis=[{'source':'MANUAL','weight':1}])),'a measure entered by hand needs its name')
S1=c('/incentives',SCH()); K=[k['key'] for k in S1['kpis']]
ok(K==['SALES','COLLECTED','M1'] and S1['curve']['kpiCapPct']==200 and S1['periodName']=='شهري','the scheme: three measures (the manual one keyed M1); a measure counts up to 200% unless told otherwise')
S1=c(f"/incentives/{S1['id']}/members",{'members':[{'employeeId':eA['id']},{'employeeId':eB['id']}]},m='PUT')
ok([ (m['name'],bool(m['repId'])) for m in S1['members']]==[('سالم المبيعات',True),('هند الدعم',False)],'two members: one is a sales representative, the other is not')
tg=lambda e,kp,target,actual=None: {'employeeId':e['id'],'kpi':kp,'target':target,**({'actual':actual} if actual is not None else {})}
refused(400,lambda: c(f"/incentives/{S1['id']}/targets",{'period':d,'rows':[tg(eA,'SALES',100000,5)]},m='PUT'),'what is read from the books is not typed in','الدفاتر')
c(f"/incentives/{S1['id']}/targets",{'period':d,'rows':[tg(eA,'SALES',100000),tg(eA,'COLLECTED',50000),tg(eA,'M1',10,9),tg(eB,'SALES',50000),tg(eB,'M1',10,10)]},m='PUT')
pv=c(f"/incentives/{S1['id']}/preview?period={d}"); LA,LB=[[l for l in pv['lines'] if l['employeeId']==e['id']][0] for e in (eA,eB)]
ka={k['key']:k for k in LA['kpis']}
# سالم: sales 120,000 ÷ 100,000 = 120% · collected 120,000 ÷ 50,000 = 240% → counted 200% · satisfaction 9 ÷ 10 = 90%
#   score = (60×120 + 20×200 + 20×90) ÷ 100 = 130% → pay = 100 + 30 × 2 = 160% → capped at 150% → 2,000 × 150% = 3,000
ok(ka['SALES']['actual']==120000 and ka['SALES']['achievedPct']==120 and ka['COLLECTED']['actual']==120000 and ka['COLLECTED']['achievedPct']==240 and ka['COLLECTED']['countedPct']==200 and ka['M1']['achievedPct']==90,'his measures: sales 120%, collected 240% counted as 200%, satisfaction 90%')
ok(LA['scorePct']==130 and LA['payPct']==150 and LA['amount']==3000 and LA['basis']['amount']==2000 and len(LA['notes'])==2,'score (60×120 + 20×200 + 20×90) ÷ 100 = 130% → 100 + 30×2 = 160% → cap 150% → 3,000')
kb={k['key']:k for k in LB['kpis']}
# هند: not a representative → sales cannot be read: counted 0 · collected has no target → left out · satisfaction 100%
#   score = (60×0 + 20×100) ÷ 80 = 25% → under the 60% gate → nothing
ok(kb['SALES']['actual'] is None and kb['SALES']['countedPct']==0 and 'مندوب' in kb['SALES']['step'] and kb['COLLECTED']['countedPct'] is None and LB['scorePct']==25 and LB['amount']==0 and 'حد الاستحقاق' in LB['notes'][0],'the other member: sales unreadable (counted 0, and told why), a measure with no target left out, score 25% under the 60% gate → nothing')
# هند joined ten days ago: her 2,000 is for the days of the month she was in service
mstart=T.replace(day=1); hireB=T-datetime.timedelta(days=10); mdays=calendar.monthrange(T.year,T.month)[1]
fullB=round(2000*round(((me(T)-max(hireB,mstart)).days+1)/mdays,3),2)
ok(pv['totals']['amount']==3000 and near(LB['basis']['amount'],fullB) and near(pv['totals']['atFull'],2000+fullB) and pv['totals']['avgScore']==77.5 and pv['totals']['reached']==1 and LA['rank']==1,f'the period: 3,000 of a possible {2000+fullB} (the new member\'s share is by her days in service), average score 77.5%, one reached 100%')
MEND=me(T).isoformat()
if MEND>d: refused(409,lambda: c(f"/incentives/{S1['id']}/runs",{'period':d}),'a period still running is not settled without saying so','PERIOD_OPEN')
run=c(f"/incentives/{S1['id']}/runs",{'period':d,'early':True})
ok(run['number'].startswith('INC-') and run['status']=='DRAFT' and run['total']==3000 and run['to']==MEND,'the period settled as a draft: 3,000')
refused(409,lambda: c(f"/incentives/{S1['id']}/runs",{'period':d,'early':True}),'a period is settled once')
ok(any('تسوية حوافز بانتظار الاعتماد' in i['text'] for i in c('/alerts')['items']),'«needs your attention» says a settlement waits for approval')
refused(400,lambda: c(f"/incentives/runs/{run['id']}",{'adjust':[{'employeeId':eB['id'],'adjust':500}]},m='PUT'),'an adjustment needs its reason')
run=c(f"/incentives/runs/{run['id']}",{'adjust':[{'employeeId':eB['id'],'adjust':500,'note':'مكافأة تقديرية من المدير'}]},m='PUT')
ok(run['total']==3500 and [l['final'] for l in run['lines']]==[3000,500],'a manager\'s adjustment of 500 with its reason: 3,500')
refused(409,lambda: c(f"/incentives/runs/{run['id']}/pay",{}),'paying needs approval first')
ok(c(f"/incentives/runs/{run['id']}/approve",{})['status']=='APPROVED','approved')
refused(409,lambda: c(f"/incentives/{S1['id']}/targets",{'period':d,'rows':[tg(eA,'SALES',1)]},m='PUT'),'the targets of an approved period are closed')
e0=bal('BONUS_EXPENSE'); bk0=bal('BANK')
run=c(f"/incentives/runs/{run['id']}/pay",{'via':'JOURNAL'})
ok(run['status']=='POSTED' and near(bal('BONUS_EXPENSE')-e0,3500) and bal('INCENTIVES_PAYABLE')==-3500,'accrued: Dr bonuses and incentives 3,500 / Cr incentives payable 3,500')
refused(409,lambda: c(f"/journals/{run['entryId']}/reverse",{}),'its entry is not reversed from the journal','الحوافز')
bd=c('/incentives/board'); ok(bd['payable']=={'owed':3500,'ledger':3500,'match':True},'the board ties what is owed to the ledger')
run=c(f"/incentives/runs/{run['id']}/settle",{'accountId':BANK})
ok(run['status']=='PAID' and near(bal('BANK')-bk0,-3500) and bal('INCENTIVES_PAYABLE')==0,'paid from the bank: 3,500 out, nothing left owed')
my=c('/my-targets'); ok(my['linked'] and my['schemes'][0]['line']['scorePct']==130 and my['history'][0]['amount']==3000 and my['history'][0]['number']==run['number'],'the member sees his own standing and what he was paid')
ok(u('/my-targets')=={'linked':False,'schemes':[],'history':[]},'someone who is not an employee in a scheme sees nothing')
run=c(f"/incentives/runs/{run['id']}/cancel",{})
ok(run['status']=='CANCELLED' and near(bal('BONUS_EXPENSE'),e0) and near(bal('BANK'),bk0) and bal('INCENTIVES_PAYABLE')==0,'cancelled: both entries reversed, the books as they were')
# next month's targets from this month's, raised 10% → 110,000 · 55,000 · 11
nm=(me(T)+datetime.timedelta(days=1)).isoformat()
cp=c(f"/incentives/{S1['id']}/targets/copy",{'period':nm,'fromPeriod':d,'growthPct':10})
nx={k['key']:k['target'] for k in [l for l in c(f"/incentives/{S1['id']}/preview?period={nm}")['lines'] if l['employeeId']==eA['id']][0]['kpis']}
ok(cp['copied']==5 and nx=={'SALES':110000,'COLLECTED':55000,'M1':11},'next month\'s targets copied from this month\'s with 10% growth: 110,000 · 55,000 · 11')
# a year of 1,000,000 laid equally over twelve months: 83,333.33 each, December takes the cents: 83,333.37
sp=c(f"/incentives/{S1['id']}/targets/spread",{'year':T.year+2,'kpi':'SALES','total':1000000,'employeeId':eA['id'],'method':'EQUAL'})
ok([p['target'] for p in sp['plan']]==[83333.33]*11+[83333.37] and sp['members']==1 and near(sum(p['target'] for p in sp['plan']),1000000),'a year\'s 1,000,000 over twelve months: 83,333.33 each, the last takes the cents')

# a quarterly scheme on the establishment's sales, a share of the basic salary, paid by steps, with the salaries
qs=T.replace(month=(T.month-1)//3*3+1,day=1); qe=me(qs.replace(month=qs.month+2)); hire=T-datetime.timedelta(days=10)
days=(qe-max(hire,qs)).days+1; allq=(qe-qs).days+1; factor=round(days/allq,3)
full=round(6000*0.5*3*factor,2)   # هند: 6,000 × 50% × 3 months, for the days of the quarter she was in service
S2=c('/incentives',{'name':'حافز الربع للجميع','period':'QUARTER','basis':'BASIC','basisValue':50,'kpis':[{'source':'COMPANY_SALES','weight':1}],'curve':{'mode':'STEPS','steps':[{'from':120,'pay':150},{'from':80,'pay':50},{'from':100,'pay':100}]}})
c(f"/incentives/{S2['id']}/members",{'members':[{'employeeId':eB['id']}]},m='PUT')
# the establishment sold 18,000 + 100 + 120,000 + 40,000 = 178,100 this quarter; a target of 178,100 ÷ 1.2 makes it 120%
c(f"/incentives/{S2['id']}/targets",{'period':d,'rows':[tg(eB,'COMPANY_SALES',round(SALES/1.2,2))]},m='PUT')
p2=c(f"/incentives/{S2['id']}/preview?period={d}"); l2=p2['lines'][0]
ok(SALES==178100 and l2['kpis'][0]['actual']==178100 and l2['kpis'][0]['achievedPct']==120 and l2['payPct']==150 and near(l2['basis']['amount'],full) and near(l2['amount'],round(full*1.5,2)) and p2['period']['from']==qs.isoformat() and p2['period']['to']==qe.isoformat(),
   f'quarterly: sales 178,100 = 120% of target → the «120%» step pays 150% of 6,000 × 50% × 3 × {days}/{allq} days = {round(full*1.5,2)}')
r2_=c(f"/incentives/{S2['id']}/runs",{'period':d,'early':True}); c(f"/incentives/runs/{r2_['id']}/approve",{})
r2_=c(f"/incentives/runs/{r2_['id']}/pay",{'via':'PAYROLL','period':d[:7]})
items=[x for x in c(f"/payroll-items?employeeId={eB['id']}")['rows'] if x['kind']=='BONUS']
ok(r2_['status']=='PAYROLL' and len(items)==1 and near(items[0]['amount'],round(full*1.5,2)) and r2_['number'] in items[0]['note'],'with the salaries: an earning for the member in the payroll month, no entry of its own')
refused(409,lambda: c(f"/incentives/runs/{r2_['id']}/settle",{'accountId':BANK}),'what goes with the salaries is not paid from an account')
c(f"/incentives/runs/{r2_['id']}/cancel",{}); ok(not [x for x in c(f"/payroll-items?employeeId={eB['id']}")['rows'] if x['kind']=='BONUS'],'cancelled: the earning leaves the payroll items')
ok(c(f"/incentives/{S2['id']}",m='DELETE')=={'deleted':True},'a scheme with nothing settled is deleted')

# ═════════════ the team measure in commission plans ═════════════
# سالم leads «فريق الرياض»: 1% of what the rest of the team sold (40,000) = 400 — his own 120,000 is not in it
PT=c('/commission-plans',{'name':'عمولة قائد الفريق','rules':[{'label':'مبيعات الفريق','measure':'TEAM_SALES','method':'RATE','rate':1}]})
c(f"/sales-reps/{RA['id']}",{'name':'سالم','employeeId':eA['id'],'team':'فريق الرياض','userId':own.get('userId') or own['id'],'planId':PT['id']},m='PUT')
ms=T.replace(day=1).isoformat(); s=c(f"/sales-reps/{RA['id']}/statement?from={ms}&to={MEND}")
ok(s['calc']['lines'][0]['measured']==40000 and s['commission']['amount']==400 and s['totals']['net']==120000,'the team leader\'s share: 1% of the 40,000 his team-mate sold = 400')
ok(len(c('/commission-plans')['measures'])==8,'commission plans now measure eight things, the team\'s sales and profit among them')
ig=c('/reports/integrity'); ok(ig['ok'],'books integrity checks pass '+str([x['name'] for x in ig['checks'] if not x['ok']][:2]))
print('FAILS', lib.fails); sys.exit(1 if lib.fails else 0)
