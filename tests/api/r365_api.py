"""3.65: commission plans — every way of computing (fixed amount by units, bands on the whole, marginal bands, per unit,
target bonus, new customers, invoices, profit, collected), scope, gate, cap, returns deducted on their own (same period
and an earlier one), payment with the salary, settling everyone, comparing plans, reports — and HR letters.
Every expected figure below is computed by hand in the comment beside it."""
import sys, os, time, datetime, calendar; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import *
import lib
EG='3200' in B; R=0.14 if EG else 0.15
def refused(code, fn, name):
    try: fn(); ok(False,name)
    except E as e: ok(str(code) in str(e)[:3], name+' → '+str(e)[:90])
T=datetime.date.today(); D=lambda n=0: (T+datetime.timedelta(days=n)).isoformat(); d=D()
ms=T.replace(day=1).isoformat(); me=T.replace(day=calendar.monthrange(T.year,T.month)[1]).isoformat(); P=f'?from={ms}&to={me}'
ADDR={'street':'طريق الملك فهد','buildingNo':'1234','district':'العليا','city':'الرياض','postalCode':'12211','phone':'0501234567'}
t=register('r365'); c=lambda *a,**k: call(*a,tok=t,**k)
acc={x.get('systemKey'):x for x in c('/accounts')['rows'] if x.get('systemKey')}
c('/journals',{'date':D(-60),'memo':'رأس المال','lines':[{'accountId':acc['BANK']['id'],'debit':900000,'credit':0},{'accountId':acc['CAPITAL']['id'],'debit':0,'credit':900000}]})
n_=[0]
def cust(name):
    n_[0]+=1; return c('/partners',{'name':name,'isCustomer':True,'kind':'INDIVIDUAL','phone':f'05012345{n_[0]:02d}'})
sup=c('/partners',{'name':'مورد','isSupplier':True,'kind':'COMPANY','vatNumber':'300000000000003' if not EG else '200000001',**ADDR})
CA=c('/categories',{'name':'باقات أساسية'}); CB=c('/categories',{'name':'باقات مميزة'})
pA=c('/products',{'name':'باقة أساسية','sku':'A1','type':'SERVICE','salePrice':100,'purchasePrice':0,'taxCode':'S','categoryId':CA['id']})
pB=c('/products',{'name':'باقة مميزة','sku':'B1','type':'SERVICE','salePrice':500,'purchasePrice':0,'taxCode':'S','categoryId':CB['id']})
pU=c('/products',{'name':'وحدة اشتراك','sku':'U1','type':'SERVICE','salePrice':10,'purchasePrice':0,'taxCode':'S'})
pS=c('/products',{'name':'جهاز','sku':'S1','type':'STOCK','salePrice':100,'purchasePrice':40,'taxCode':'S','categoryId':CA['id']})
b=c('/invoices',{'direction':'PURCHASE','kind':'INVOICE','date':D(-50),'partnerId':sup['id'],'supplierRef':'S-1','lines':[{'productId':pS['id'],'qty':200,'unitPrice':40,'taxCode':'S'}]}); c(f"/invoices/{b['id']}/post",{})
def inv(rep, partner, prod, qty, date=None, **k):
    x=c('/invoices',{'direction':'SALE','kind':'INVOICE','date':date or d,'partnerId':partner['id'],'salesRepId':rep['id'],'lines':[{'productId':prod['id'],'qty':qty,'unitPrice':prod['salePrice'],'taxCode':'S'}],**k})
    return c(f"/invoices/{x['id']}/post",{})
def ret(origin, prod, qty, date=None):
    x=c('/invoices',{'direction':'SALE','kind':'CREDIT_NOTE','date':date or d,'partnerId':origin['partnerId'],'originId':origin['id'],'reason':'مرتجع','lines':[{'productId':prod['id'],'qty':qty,'unitPrice':prod['salePrice'],'taxCode':'S'}]})
    return c(f"/invoices/{x['id']}/post",{})
st=lambda rep,extra='': c(f"/sales-reps/{rep['id']}/statement{P}{extra}")
plan=lambda name,rules,**k: c('/commission-plans',{'name':name,'rules':rules,**k})
rep=lambda name,**k: c('/sales-reps',{'name':name,**k})

# ═══ the plan record ═══
meta=c('/commission-plans'); ok(len(meta['measures'])==8 and len(meta['methods'])==5 and meta['plans']==[],'eight things to measure (3.69 added the team\'s sales and profit) and five ways to pay; no plans yet')
refused(400,lambda: plan('بلا قواعد',[]),'a plan needs a rule')
refused(400,lambda: plan('نسبة فوق المئة',[{'measure':'SALES','method':'RATE','rate':150}]),'a percentage stays under 100')
refused(400,lambda: plan('شريحتان',[{'measure':'UNITS','method':'TIER_FIXED','tiers':[{'from':100,'value':5},{'from':100,'value':9}]}]),'two bands cannot start at the same figure')
refused(400,lambda: plan('بلا شرائح',[{'measure':'UNITS','method':'TIER_FIXED','tiers':[]}]),'a banded rule needs a band')
# 1) the owner's example: a fixed amount by the number of units sold
PU=plan('مبلغ مقطوع بالوحدات',[{'label':'وحدات الشهر','measure':'UNITS','method':'TIER_FIXED','tiers':[{'from':5000,'value':3000},{'from':1000,'value':500},{'from':3000,'value':1500}]}])
ok([x['from'] for x in PU['rules'][0]['tiers']]==[1000,3000,5000],'bands are kept in order whatever order they were typed in')
refused(409,lambda: plan('مبلغ مقطوع بالوحدات',[{'measure':'SALES','method':'RATE','rate':1}]),'a plan name is unique')
BANDS=[{'from':0,'value':1},{'from':50000,'value':2},{'from':100000,'value':3}]
PM=plan('شرائح تصاعدية',[{'label':'مبيعات','measure':'SALES','method':'TIER_MARGINAL','tiers':BANDS}])
PW=plan('شرائح على الكل',[{'label':'مبيعات','measure':'SALES','method':'TIER_WHOLE','tiers':BANDS}])
PR=plan('خطة مركّبة',[
    {'label':'5 لكل باقة مميزة','measure':'UNITS','method':'RATE','rate':5,'categoryIds':[CB['id']]},
    {'label':'2% من المبيعات','measure':'SALES','method':'RATE','rate':2},
    {'label':'مكافأة الهدف','measure':'SALES','method':'TARGET_FIXED','tiers':[{'from':80,'value':300},{'from':100,'value':1000}]},
    {'label':'عميل جديد','measure':'NEW_CUSTOMERS','method':'RATE','rate':50},
    {'label':'لكل فاتورة','measure':'INVOICES','method':'RATE','rate':10}],gatePct=50,cap=2500)
PP=plan('10% من الربح',[{'measure':'PROFIT','method':'RATE','rate':10}])
PC=plan('3% من المحصَّل',[{'measure':'COLLECTED','method':'RATE','rate':3}])
ok(len(c('/commission-plans')['plans'])==6,'six plans saved')

# ═══ the trial: a plan on typed figures, nothing saved ═══
sim=lambda p,**v: c('/commission-plans/simulate',{'plan':p,'values':v})
ok(sim(PU,units=3200)['amount']==1500 and sim(PU,units=3000)['amount']==1500 and sim(PU,units=2999)['amount']==500 and sim(PU,units=999)['amount']==0 and sim(PU,units=9000)['amount']==3000,'fixed by units: 999 → 0 · 2,999 → 500 · 3,000 and 3,200 → 1,500 · 9,000 → 3,000')
s=sim(PM,sales=120000); ok(s['amount']==2100 and [x['amount'] for x in s['lines'][0]['steps']]==[500,1000,600],'marginal on 120,000: 50,000×1% + 50,000×2% + 20,000×3% = 500 + 1,000 + 600 = 2,100')
ok(sim(PW,sales=120000)['amount']==3600 and sim(PW,sales=99999.99)['amount']==2000 and sim(PW,sales=40000)['amount']==400,'on the whole: 120,000×3% = 3,600 · 99,999.99×2% = 2,000 · 40,000×1% = 400')
s=sim(PR,units=10,sales=200000,newCustomers=4,invoices=30,target=100000)  # 50 + 4,000 + 1,000 + 200 + 300 = 5,550 → cap 2,500
ok(s['gross']==5550 and s['amount']==2500 and len(s['notes'])==1,'the cap: rules add up to 5,550, the plan pays 2,500 and says why')
s=sim(PR,units=10,sales=40000,newCustomers=1,invoices=5,target=100000)    # 50 + 800 + 0 + 50 + 50 = 950, but 40% of target < gate 50%
ok(s['gross']==950 and s['amount']==0 and s['achievedPct']==40 and len(s['notes'])==1,'the gate: 40% of the target is under 50% — nothing is paid, and the reason is written')

# ═══ 1) fixed amount by units, and a return that drops a band ═══
U=rep('وحدات',planId=PU['id']); cU=cust('عميل الوحدات')
i1=inv(U,cU,pU,3200); s=st(U)
ok(s['units']==3200 and near(s['totals']['net'],32000) and s['commission']['amount']==1500 and s['calc']['lines'][0]['tierFrom']==3000 and s['commission']['planName']=='مبلغ مقطوع بالوحدات','3,200 units sold → the «3,000 and above» band → 1,500')
cn=ret(i1,pU,300); ok(cn['salesRepId']==U['id'],'the return carries the representative of its invoice')
s=st(U); ok(s['units']==2900 and s['commission']['amount']==500 and s['returnsDetail']['units']==300 and near(s['returnsDetail']['net'],3000) and s['calc']['lines'][0]['returns']==300 and s['returnsDetail']['priorUnits']==0,'300 units returned: 2,900 left → back to the «1,000» band → 500; the return was deducted on its own')
inv(U,cU,pU,150); s=st(U); ok(s['units']==3050 and s['commission']['amount']==1500,'150 more sold: 3,050 → 1,500 again')

# ═══ 2) marginal bands · 3) bands on the whole, with a return ═══
M=rep('تصاعدي',planId=PM['id']); cM=cust('عميل التصاعدي')
inv(M,cM,pB,240); s=st(M); ok(near(s['totals']['net'],120000) and s['commission']['amount']==2100 and len(s['calc']['lines'][0]['steps'])==3,'240 × 500 = 120,000 on marginal bands → 2,100 in three steps')
W=rep('على الكل',planId=PW['id']); cW=cust('عميل الكل')
iw=inv(W,cW,pB,240); ok(st(W)['commission']['amount']==3600,'the same 120,000 on whole bands → 3%: 3,600')
ret(iw,pB,60); s=st(W); ok(near(s['totals']['net'],90000) and s['commission']['amount']==1800,'60 returned (30,000): 90,000 falls to the 2% band → 1,800')
ok(st(M,f"&planId={PW['id']}")['commission']['amount']==3600 and st(M)['commission']['amount']==2100,'«what if»: the marginal representative under the whole-band plan would earn 3,600 — his own stays 2,100')

# ═══ 4) a plan of five rules, with scope, target bonus, new customers, invoices, gate and cap ═══
Rr=rep('مركّب',planId=PR['id'],targetMonthly=20000,team='فريق الرياض'); n1=cust('جديد 1'); n2=cust('جديد 2')
inv(Rr,n1,pB,10); i2=inv(Rr,n2,pA,100); s=st(Rr); L={x['label']:x for x in s['calc']['lines']}
# net 15,000 = 75% of 20,000 · scoped units 10×5 = 50 · 2% = 300 · target bonus 0 (under 80%) · 2 new × 50 = 100 · 2 invoices × 10 = 20 → 470
ok(s['units']==110 and L['5 لكل باقة مميزة']['measured']==10 and L['5 لكل باقة مميزة']['amount']==50,'the rule limited to a category counts 10 of the 110 units → 50')
ok(L['2% من المبيعات']['amount']==300 and L['مكافأة الهدف']['amount']==0 and L['عميل جديد']['amount']==100 and L['لكل فاتورة']['amount']==20 and s['commission']['amount']==470 and s['calc']['achievedPct']==75,'15,000 = 75% of target: 50 + 300 + 0 + 100 + 20 = 470')
i3=inv(Rr,n2,pA,60); s=st(Rr); L={x['label']:x for x in s['calc']['lines']}
# net 21,000 = 105% · 50 + 420 + 1,000 + 100 (n2 is not new twice) + 30 = 1,600
ok(L['مكافأة الهدف']['amount']==1000 and L['عميل جديد']['measured']==2 and L['لكل فاتورة']['amount']==30 and s['commission']['amount']==1600 and s['calc']['achievedPct']==105,'21,000 = 105% of target: 50 + 420 + 1,000 + 100 + 30 = 1,600; a second invoice does not make a customer new again')
x=c('/invoices',{'direction':'SALE','kind':'CREDIT_NOTE','date':d,'partnerId':n2['id'],'originId':i3['id'],'reason':'خصم','lines':[{'accountId':acc['SALES_RETURNS']['id'],'description':'خصم متفق عليه','qty':1,'unitPrice':1000,'taxCode':'S'}]}); c(f"/invoices/{x['id']}/post",{})
s=st(Rr); L={x['label']:x for x in s['calc']['lines']}
# a price-only credit of 1,000: net 20,000 = 100% · units unchanged 170 · 50 + 400 + 1,000 + 100 + 30 = 1,580
ok(s['units']==170 and near(s['totals']['net'],20000) and L['2% من المبيعات']['amount']==400 and s['commission']['amount']==1580,'a price-only credit note of 1,000 lowers the sales (→ 1,580) but not the units')
c(f"/commission-plans/{PR['id']}",{**PR,'cap':1200},m='PUT'); s=st(Rr); ok(s['commission']['amount']==1200 and s['calc']['gross']==1580 and s['calc']['notes'],'with a cap of 1,200 the plan pays 1,200 of the 1,580')
c(f"/commission-plans/{PR['id']}",{**PR,'cap':2500},m='PUT')
c(f"/sales-reps/{Rr['id']}",{**Rr,'targetMonthly':50000},m='PUT'); s=st(Rr)   # 20,000 = 40% < gate 50%
ok(s['commission']['amount']==0 and s['calc']['gross']==580 and s['calc']['achievedPct']==40 and s['calc']['notes'],'with a target of 50,000 he is at 40%, under the 50% gate: nothing, though the rules add up to 580')
c(f"/sales-reps/{Rr['id']}",{**Rr,'targetMonthly':20000},m='PUT'); ok(st(Rr)['commission']['amount']==1580,'target back to 20,000 → 1,580')

# ═══ 5) profit, with cost, and a return ═══
Pp=rep('ربح',planId=PP['id']); cP=cust('عميل الربح')
ip=inv(Pp,cP,pS,50); s=st(Pp)   # 50 × (100 − 40) = 3,000 profit → 300
ok(near(s['totals']['profit'],3000) and s['commission']['amount']==300,'50 sold at 100, cost 40: profit 3,000 → 10% = 300')
ret(ip,pS,10); s=st(Pp); ok(near(s['totals']['profit'],2400) and s['commission']['amount']==240,'10 returned: profit 2,400 → 240')

# ═══ 6) collected ═══
Cc=rep('محصَّل',planId=PC['id']); cC=cust('عميل المحصَّل')
ic=inv(Cc,cC,pA,100); ok(st(Cc)['commission']['amount']==0,'on «collected» nothing is due before the customer pays')
c('/payments',{'direction':'IN','date':d,'partnerId':cC['id'],'amount':round(5000*(1+R),2),'accountId':acc['BANK']['id'],'allocations':[{'invoiceId':ic['id'],'amount':round(5000*(1+R),2)}]})
ok(st(Cc)['commission']['amount']==150,'half is received (5,000 before VAT) → 3% = 150')

# ═══ 7) a return of an invoice from an earlier period ═══
Z=rep('بسيط',commissionPct=2,basis='SALES'); cZ=cust('عميل البسيط')
old=inv(Z,cZ,pA,100,date=D(-40)); inv(Z,cZ,pA,50); ret(old,pA,20); s=st(Z)
# this month: 5,000 sold − 2,000 returned from last period's invoice = 3,000 → 2% = 60
ok(near(s['totals']['net'],3000) and s['commission']['amount']==60 and near(s['returnsDetail']['priorNet'],2000) and s['returnsDetail']['priorUnits']==20 and s['commission']['planName'],'a return of an earlier period\'s invoice is deducted from this period: 5,000 − 2,000 = 3,000 → 60, and it is marked as such')
ok(near(c(f"/sales-reps/{Z['id']}/statement?from={D(-45)}&to={D(-35)}")['commission']['amount'],200),'the earlier period itself still reads 10,000 → 200')

# ═══ the board, the comparison ═══
bd=c('/commissions'+P); rows={r['name']:r for r in bd['rows']}
exp={'وحدات':1500,'تصاعدي':2100,'على الكل':1800,'مركّب':1580,'ربح':240,'محصَّل':150,'بسيط':60}
ok(all(rows[k]['commission']==v for k,v in exp.items()) and near(bd['totals']['commission'],sum(exp.values())) and rows['وحدات']['units']==3050 and near(rows['على الكل']['returns'],30000) and rows['مركّب']['planName']=='خطة مركّبة','the board: seven representatives, each by his plan — total %d'%sum(exp.values()))
cmp=c('/commissions/compare'+P); cr={r['name']:r for r in cmp['rows']}
ok(len(cmp['plans'])==6 and cr['تصاعدي']['byPlan'][PW['id']]==3600 and cr['تصاعدي']['byPlan'][PM['id']]==2100 and cr['على الكل']['byPlan'][PM['id']]==1300 and near(cmp['currentTotal'],sum(exp.values())),'comparing plans: 120,000 → 2,100 marginal or 3,600 whole; 90,000 → 500 + 800 = 1,300 marginal')

# ═══ a salesman sees how his own commission was computed, and nothing of the plans ═══
mail=f'rep{time.time_ns()}@t.sa'; v=c('/users',{'email':mail,'password':'Passw0rd!','fullName':'مندوب الوحدات','role':'SALES'})
tw=call('/auth/login',{'email':mail,'password':'Passw0rd!'})['token']; w=lambda *a,**k: call(*a,tok=tw,**k)
c(f"/sales-reps/{U['id']}",{**U,'userId':v['userId']},m='PUT')
mine=w('/sales-reps/me'+P); ok(mine['commission']['amount']==1500 and mine['calc']['lines'][0]['steps'] and mine['calc']['planName']=='مبلغ مقطوع بالوحدات','the representative reads his own computation, step by step')
ok(w(f"/sales-reps/me{P}&planId={PW['id']}")['commission']['amount']==1500,'he cannot try another plan on himself')
refused(403,lambda: w('/commission-plans'),'he does not read the plans'); refused(403,lambda: w('/commission-plans',{'name':'x','rules':[{'measure':'SALES','method':'RATE','rate':90}]}),'nor write one')
refused(403,lambda: w('/commissions/compare'+P),'nor the comparison'); refused(403,lambda: w('/commissions/settle-all',{'from':ms,'to':me}),'nor settle')

# ═══ payment with the salary ═══
NAT='EGYPTIAN' if EG else 'SAUDI'
e1=c('/employees',{'name':'موظف التصاعدي','basic':5000,'gosi':False,'nationality':NAT,'department':'المبيعات','jobTitle':'أخصائي مبيعات','hireDate':D(-400)})
refused(400,lambda: c(f"/sales-reps/{W['id']}/settle",{'from':ms,'to':me,'payVia':'PAYROLL'}),'with the salary needs an employee file')
M=c(f"/sales-reps/{M['id']}",{**M,'employeeId':e1['id']},m='PUT')
run=c(f"/sales-reps/{M['id']}/settle",{'from':ms,'to':me,'payVia':'PAYROLL'})
items=[x for x in c(f"/payroll-items?employeeId={e1['id']}")['rows'] if x['kind']=='COMMISSION']
ok(run['viaPayroll'] and run['amount']==2100 and run['planName']=='شرائح تصاعدية' and len(items)==1 and float(items[0]['amount'])==2100 and items[0]['status']=='OPEN','settled with the salary: a «commission» payroll item of 2,100 for his employee file')
bd=c('/commissions'+P); ok(bd['payable']['owed']==0 and bd['payable']['ledger']==0 and bd['payable']['match'] and st(M)['commission']['settled'],'no accrual entry for it — the payroll run will expense it')
refused(409,lambda: c(f"/commissions/{run['id']}/pay",{'accountId':acc['BANK']['id']}),'it is not paid in cash as well')
refused(409,lambda: c(f"/sales-reps/{M['id']}/settle",{'from':ms,'to':me}),'nor settled twice')
pr=c('/payroll',{'period':items[0]['period']}); line=[l for l in pr['lines'] if l['employeeId']==e1['id']][0]
ok(near(float(line['gross']),7100),'the payroll run of the month pays him 5,000 + 2,100 = 7,100 gross')
refused(409,lambda: c(f"/commissions/{run['id']}/cancel",{}),'once a payroll run holds it, the settlement is not cancelled')
c(f"/payroll/{pr['id']}",None,'DELETE'); c(f"/commissions/{run['id']}/cancel",{})
ok(not [x for x in c(f"/payroll-items?employeeId={e1['id']}")['rows'] if x['kind']=='COMMISSION'] and not st(M)['commission']['settled'],'with the draft run deleted it is cancelled, and the payroll item goes with it')

# ═══ settling everyone ═══
all_=c('/commissions/settle-all',{'from':ms,'to':me,'payVia':'PAYROLL'}); got={x['name']:x for x in all_['settled']}
ok(len(got)==7 and near(all_['total'],sum(exp.values())) and got['تصاعدي']['viaPayroll'] and not got['وحدات']['viaPayroll'] and not all_['skipped'],'settle all: seven settlements; the one with an employee file goes to the payroll, the rest are accrued')
bd=c('/commissions'+P); owed=sum(exp.values())-2100
ok(near(bd['payable']['owed'],owed) and near(bd['payable']['ledger'],owed) and bd['payable']['match'] and all(r['settled'] for r in bd['rows']),'the ledger owes exactly the six accrued ones (%d)'%owed)
again=c('/commissions/settle-all',{'from':ms,'to':me}); ok(not again['settled'] and len(again['skipped'])==7,'a second time settles nothing and says why for each')
ru=[r for r in bd['runs'] if r['repName']=='وحدات'][0]; ok(ru['planName']=='مبلغ مقطوع بالوحدات' and ru['detail']['units']==3050 and ru['detail']['lines'][0]['amount']==1500 and near(ru['detail']['returns']['net'],3000),'each settlement keeps the computation it was made with')
c(f"/commissions/{ru['id']}/pay",{'accountId':acc['BANK']['id']}); bd=c('/commissions'+P); ok(near(bd['payable']['owed'],owed-1500) and bd['payable']['match'],'paying one in cash: 1,500 less is owed, and the ledger agrees')
ret(i1,pU,100)   # a return after the settlement
refused(409,lambda: c(f"/sales-reps/{U['id']}/settle",{'from':ms,'to':me}),'a return after the settlement does not reopen the period by itself')
ok(st(U)['commission']['amount']==500 and st(U)['commission']['settled'],'the statement shows what the period is now worth (2,950 units → 500) beside the settlement of 1,500 — the accountant cancels and settles again if he wishes')
refused(409,lambda: c(f"/commission-plans/{PU['id']}",None,'DELETE'),'a plan in use is not deleted')
c(f"/commission-plans/{PU['id']}",{**PU,'isActive':False},m='PUT'); ok(len(c('/commissions/compare'+P)['plans'])==5,'a stopped plan leaves the comparison')

# ═══ representatives from employees ═══
e2=c('/employees',{'name':'موظفة أولى','basic':4000,'gosi':False,'nationality':NAT,'department':'خدمة العملاء'}); e3=c('/employees',{'name':'موظف ثانٍ','basic':4000,'gosi':False,'nationality':NAT,'department':'المبيعات'})
fe=c('/sales-reps/from-employees',{'employeeIds':[e1['id'],e2['id'],e3['id']],'planId':PM['id'],'targetMonthly':30000})
reps={r['name']:r for r in c('/sales-reps')}
ok(fe['created']==2 and fe['skipped']==1 and reps['موظفة أولى']['planName']=='شرائح تصاعدية' and reps['موظفة أولى']['team']=='خدمة العملاء' and reps['موظف ثانٍ']['employeeId']==e3['id'],'two employees become representatives on the chosen plan, their department as their team; the one already linked is skipped')
ok(c('/sales-reps/from-employees',{'employeeIds':[e2['id'],e3['id']]})['created']==0,'asking again adds no one')

# ═══ reports ═══
rp=lambda key,extra='': c(f'/reports/run/{key}{P}{extra}')
sm={r['rep']:r for r in rp('commission.summary')['rows']}; ok(sm['على الكل']['commission']==1800 and sm['وحدات']['units']==2950 and sm['مركّب']['targetPct']==100 and sm['على الكل']['state']=='سُوّيت','report · commissions of the period')
dt=rp('commission.detail')['rows']; ok(len([r for r in dt if r['rep']=='مركّب'])==5 and [r for r in dt if r['rep']=='تصاعدي'][0]['how'].count('=')==3,'report · the computation, rule by rule, with its steps')
rt=rp('commission.returns')['rows']; ok(len(rt)==6 and len([r for r in rt if r['originPeriod']=='فترة سابقة'])==1 and near(sum(r['net'] for r in rt if r['rep']=='وحدات'),4000),'report · returns deducted: six credit notes, one of an earlier period')
rr=rp('commission.runs')['rows']; by={r['grp']:r for r in rp('commission.runs','&groupBy=status')['rows']}
ok(len(rr)==8 and near(by['مع الراتب']['amount'],2100) and near(by['صُرفت']['amount'],1500) and by['ملغاة']['runs']==1,'report · settlements register, in detail and by state')
tg=[r for r in rp('commission.targets')['rows'] if r['rep']=='مركّب']; ok(len(tg)==1 and near(tg[0]['net'],20000) and tg[0]['pct']==100,'report · target and achieved by month')
pd=[r for r in rp('commission.products')['rows'] if r['rep']=='ربح']; ok(len(pd)==1 and pd[0]['units']==40 and pd[0]['returned']==10 and near(pd[0]['profit'],2400),'report · each representative\'s sales by item, after returns')
hc=rp('hr.commissions')['rows']; ok(len(hc)==1 and hc[0]['name']=='موظف التصاعدي' and near(hc[0]['payroll'],2100),'HR report · employees\' commissions')
ok(any(m['key']=='commission' for m in c('/reports/catalog')['modules']),'the report centre has a «commissions» section')

# ═══ HR: letters ═══
e1p=c(f"/employees/{e1['id']}",{**e1,'housing':1250,'transport':500,'idType':'NATIONAL_ID','idNumber':'1010101010','gender':'M'},m='PUT')
l1=c(f"/hr/employees/{e1['id']}/letters",{'kind':'SALARY','addressedTo':'بنك الراجحي'})
ok(l1['number'].startswith('LTR-') and l1['data']['title']=='تعريف بالراتب' and l1['data']['salary']['total']==6750 and 'موظف التصاعدي' in l1['data']['paragraphs'][0] and 'بنك الراجحي' in l1['data']['paragraphs'][-1] and '6,750.00' in l1['data']['paragraphs'][1],'a salary certificate: numbered, addressed, with the pay of 5,000 + 1,250 + 500 = 6,750')
l2=c(f"/hr/employees/{e1['id']}/letters",{'kind':'EMPLOYMENT'}); ok(l2['data']['salary'] is None and l2['data']['to']=='من يهمه الأمر' and l2['number']!=l1['number'],'an employment letter says nothing of the pay unless asked, and is addressed «to whom it may concern»')
l3=c(f"/hr/employees/{e1['id']}/letters",{'kind':'EXPERIENCE'}); ok('وما زال على رأس العمل' in l3['data']['paragraphs'][0],'an experience certificate for one still employed says so')
refused(400,lambda: c(f"/hr/employees/{e1['id']}/letters",{'kind':'X'}),'an unknown kind'); refused(400,lambda: c(f"/hr/employees/{e1['id']}/letters",{'kind':'SALARY','date':D(3)}),'a letter is not dated in the future')
c(f"/employees/{e2['id']}",{**e2,'isActive':False},m='PUT')
refused(400,lambda: c(f"/hr/employees/{e2['id']}/letters",{'kind':'SALARY'}),'one who has left gets no salary certificate'); refused(400,lambda: c(f"/hr/employees/{e2['id']}/letters",{'kind':'EXPERIENCE'}),'and his experience certificate needs the end date')
ok('إلى \u2066'+d+'\u2069' in c(f"/hr/employees/{e2['id']}/letters",{'kind':'EXPERIENCE','endDate':d})['data']['paragraphs'][0],'with it, the certificate states the period')
c(f"/employees/{e1['id']}",{**e1p,'basic':9000},m='PUT')
ok(c(f"/hr/letters/{l1['id']}")['data']['salary']['total']==6750 and len(c('/hr/letters')['rows'])==4,'a letter keeps what it said when issued, whatever the pay becomes')
pf=c(f"/hr/employees/{e1['id']}/profile"); ok(len(pf['letters'])==3 and pf['salesRep']['name']=='تصاعدي' and pf['salesRep']['planName']=='شرائح تصاعدية' and pf['salesRep']['commissions'][0]['status']=='PAYROLL','the employee file lists his letters and his commissions as a representative')
ok(len(rp('hr.letters')['rows'])==4,'HR report · letters register')
refused(403,lambda: w(f"/hr/employees/{e1['id']}/letters",{'kind':'SALARY'}),'a salesman issues no letters')
ok(c(f"/hr/letters/{l2['id']}",None,'DELETE')['ok'] and len(c('/hr/letters')['rows'])==3,'a letter issued by mistake is removed from the register')

# ═══ another establishment, and the books ═══
t2=register('r365b')
refused(404,lambda: call(f"/commission-plans/{PM['id']}",{'name':'x','rules':[{'measure':'SALES','method':'RATE','rate':1}]},'PUT',tok=t2),'another establishment cannot touch a plan'); refused(404,lambda: call(f"/hr/letters/{l1['id']}",tok=t2),'nor read a letter')
ok(call('/commission-plans',tok=t2)['plans']==[],'and sees none of them')
ig=c('/reports/integrity'); ok(ig['ok'],'the books are intact after all of it')
print('FAILS', lib.fails); sys.exit(1 if lib.fails else 0)
