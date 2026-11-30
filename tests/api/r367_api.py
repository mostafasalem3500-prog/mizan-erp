"""3.67: the demo edition (view-only token), the KPI scorecard and customer analytics, work-centre stoppages and OEE,
subscription coupons / cancellation codes / KPIs / renewals, rental inspections and KPIs, and members' temporary
access, sign-in hours and the permissions matrix. Every expected figure is computed by hand in the comment beside it."""
import sys, os, time, datetime, calendar, json, urllib.request, urllib.error; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import *
import lib
EG='3200' in B; R=0.14 if EG else 0.15
T=datetime.date.today(); D=lambda n=0: (T+datetime.timedelta(days=n)).isoformat(); d=D()
def refused(code, fn, name, has=None):
    try: fn(); ok(False,name)
    except E as e: ok(str(code) in str(e)[:3] and (has is None or has in str(e)), name+' → '+str(e)[:100])
def raw(path, body=None, tok=None, m=None):
    req=urllib.request.Request(B+path, data=json.dumps(body).encode() if body is not None else None, method=m or ('POST' if body is not None else 'GET'), headers={'Content-Type':'application/json', **({'Authorization':'Bearer '+tok} if tok else {})})
    try:
        with urllib.request.urlopen(req) as r: return r.status, json.loads(r.read() or b'{}')
    except urllib.error.HTTPError as e:
        try: return e.code, json.loads(e.read() or b'{}')
        except Exception: return e.code, {}
def addm(s, k):
    x=datetime.date.fromisoformat(s); m=x.month-1+k; yy=x.year+m//12; mm=m%12+1
    return datetime.date(yy,mm,min(x.day,calendar.monthrange(yy,mm)[1])).isoformat()
ADDR={'street':'طريق الملك فهد','buildingNo':'1234','district':'العليا','city':'الرياض','postalCode':'12211','phone':'0501234567'}
t=register('r367'); c=lambda *a,**k: call(*a,tok=t,**k)
acc={x.get('systemKey'):x for x in c('/accounts')['rows'] if x.get('systemKey')}
c('/journals',{'date':D(-30),'memo':'رأس المال','lines':[{'accountId':acc['BANK']['id'],'debit':100000,'credit':0},{'accountId':acc['CAPITAL']['id'],'debit':0,'credit':100000}]})
n_=[0]
def cust(name):
    n_[0]+=1; return c('/partners',{'name':name,'isCustomer':True,'kind':'INDIVIDUAL','phone':f'05012345{n_[0]:02d}'})
sup=c('/partners',{'name':'مورد','isSupplier':True,'kind':'COMPANY','vatNumber':'300000000000003' if not EG else '200000001',**ADDR})
pS=c('/products',{'name':'جهاز','sku':'S1','type':'STOCK','salePrice':100,'purchasePrice':40,'taxCode':'S'})
pA=c('/products',{'name':'خدمة','sku':'A1','type':'SERVICE','salePrice':100,'purchasePrice':0,'taxCode':'S'})
b=c('/invoices',{'direction':'PURCHASE','kind':'INVOICE','date':D(-25),'partnerId':sup['id'],'supplierRef':'S-1','lines':[{'productId':pS['id'],'qty':100,'unitPrice':40,'taxCode':'S'}]}); c(f"/invoices/{b['id']}/post",{})
def inv(partner, prod, qty, date, due=None):
    x=c('/invoices',{'direction':'SALE','kind':'INVOICE','date':date,'dueDate':due or D(10),'partnerId':partner['id'],'lines':[{'productId':prod['id'],'qty':qty,'unitPrice':100,'taxCode':'S'}]})
    return c(f"/invoices/{x['id']}/post",{})

# ═══════════ 1) the demo edition ═══════════
cfg=raw('/config')[1]; info=raw('/public/demo')[1]
if info.get('available'):
    st,r=raw('/public/demo',{}); dt=r.get('token')
    ok(st==200 and dt and cfg.get('demoView') is True,'demo: a token without credentials where a showcase account exists')
    st,me=raw('/auth/me',tok=dt)
    ok(st==200 and me.get('demo') is True and me['user']['email']=='' and me['role']=='DEMO','demo: the visitor has no identity and the demo role')
    ok(all(p.endswith('.read') for p in me['access']['perms']) and not {'settings.read','users.read'} & set(me['access']['perms']),'demo: reads only, not the settings or the users')
    w=[raw('/tasks',{'title':'x'},dt), raw('/partners',{'name':'x','isCustomer':True},dt), raw('/demo/purge',{},dt), raw('/settings',{'nameAr':'x'},dt,'PUT'), raw('/kpi/targets',{'targets':{}},dt,'PUT'), raw('/auth/change-password',{'current':'a','next':'b'},dt), raw('/ai/chat',{'message':'x'},dt)]
    ok(all(s==403 and x.get('code')=='DEMO_VIEW' for s,x in w),'demo: every request that is not a read is refused '+str([s for s,_ in w]))
    cl=[raw(p,tok=dt)[0] for p in ['/users','/users/matrix','/auth/sessions','/auth/security','/network','/settings','/integrations','/ai/status','/audit','/backup']]
    ok(all(s in (403,404) for s in cl),'demo: users, sessions, settings, integrations, the assistant and backups are closed '+str(cl))
    ok(raw('/kpi',tok=dt)[0]==200 and raw('/analytics/customers',tok=dt)[0]==200 and raw('/dashboard',tok=dt)[0]==200,'demo: the dashboards and reports open')
    ok(raw('/auth/me',tok=dt[:-2]+'zz')[0]==401,'demo: a changed token is refused')
    # an ordinary session cannot be turned into a demo one, nor a demo token reach another establishment
    ok(raw(f"/invoices/{b['id']}",tok=dt)[0] in (400,404),"demo: another establishment's document is not readable")
else:
    ok(cfg.get('demoView') is False and raw('/public/demo',{})[0]==404,'demo: off where there is no showcase account')

# ═══════════ 2) the assistant key never leaves the server ═══════════
fake='sk-ant-'+'x'*32   # the shape of a key, not a key
c('/ai/key',{'apiKey':fake},m='PUT')
me=c('/auth/me'); se=c('/settings')
ok('apiKey' not in (me['company'].get('ai') or {}) and me['company']['ai'].get('hasKey') is True and fake not in json.dumps(me),'/auth/me says a key is set and does not carry it')
ok('apiKey' not in (se.get('ai') or {}) and fake not in json.dumps(se),'/settings does not carry it either')
ok(c('/ai/status')['hasCompanyKey'] is True,'the assistant still knows the establishment has its own key')
c('/ai/key',{'apiKey':None},m='PUT'); ok(c('/auth/me')['company']['ai'].get('hasKey') is not True,'removing the key clears the flag')

# ═══════════ 3) KPI scorecard ═══════════
A=cust('عميل أ'); Bc=cust('عميل ب'); Cc=cust('عميل ج')
# the period before (10 days): A 10 devices = 1,000 (cost 400), B 5 services = 500
inv(A,pS,10,D(-15),due=D(-12)); inv(Bc,pA,5,D(-12))
# this period (the last 10 days): A 20 devices = 2,000 (cost 800), C 10 services = 1,000, A 4 services = 400, and A returns 2 devices = 200 (cost 80)
i1=inv(A,pS,20,D(-5)); inv(Cc,pA,10,D(-2)); inv(A,pA,4,D(0))
cn=c('/invoices',{'direction':'SALE','kind':'CREDIT_NOTE','date':d,'partnerId':A['id'],'originId':i1['id'],'reason':'مرتجع','lines':[{'productId':pS['id'],'qty':2,'unitPrice':100,'taxCode':'S'}]}); c(f"/invoices/{cn['id']}/post",{})
rent=[x for x in c('/accounts')['rows'] if x.get('systemKey')=='RENT'][0]
c('/expenses',{'date':D(-3),'accountId':rent['id'],'amount':500,'taxCode':'S','payAccountId':acc['BANK']['id'],'payee':'المالك','description':'إيجار'})
P=f'?from={D(-9)}&to={d}'
k=c('/kpi'+P); K={x['key']:x for x in k['kpis']}
ok(k['days']==10 and k['prevFrom']==D(-19) and k['prevTo']==D(-10) and len(k['kpis'])==21 and len(k['months'])==12,'scorecard: 21 indicators, the equal period before, twelve months')
ok(near(K['revenue']['value'],3200) and near(K['revenue']['prev'],1500) and near(K['revenue']['change'],1700) and near(K['revenue']['changePct'],113.33),'net sales 3,400 − 200 returned = 3,200, against 1,500 before (+113.33%)')
ok(near(K['grossMargin']['value'],77.5) and near(K['netProfit']['value'],1980) and near(K['netMargin']['value'],61.88) and near(K['opexRatio']['value'],15.63),'gross margin (3,200 − 720) ÷ 3,200 = 77.5%; net profit 2,480 − 500 = 1,980 (61.88%); operating expenses 500 ÷ 3,200 = 15.63%')
ok(K['invoices']['value']==3 and near(K['avgInvoice']['value'],1133.33) and K['invoices']['prev']==2 and near(K['avgInvoice']['prev'],750),'3 invoices averaging 3,400 ÷ 3 = 1,133.33 (before: 2 averaging 750)')
ok(K['customers']['value']==2 and K['newCustomers']['value']==1 and near(K['repeatRate']['value'],50) and K['customers']['prev']==2 and K['newCustomers']['prev']==2 and near(K['repeatRate']['prev'],0),'2 customers bought, 1 new (C), 1 of 2 had bought before = 50%')
ok(near(K['returnRate']['value'],5.88) and K['returnRate']['improved'] is False,'returns 200 ÷ 3,400 = 5.88% — worse than the 0% before')
ok(near(K['cash']['value'],100000-500*(1+R)),'cash: the capital less the rent paid with its VAT')
ag=c(f'/reports/aging?role=CUSTOMER&to={d}')['totals']
ok(K['overdueAr']['value'] is not None and near(K['overdueAr']['value'],(ag['total']-ag['current'])/ag['total']*100,0.02) and K['overdueAr']['value']>0,f"overdue share of receivables agrees with the ageing report ({K['overdueAr']['value']}%)")
ok(K['payrollRatio']['value'] is None and K['revenuePerEmployee']['value'] is None and K['payrollRatio']['status']=='none','no payroll and no employees: those two have no value')
ok(K['revenue']['target'] is None and K['revenue']['status']=='none' and K['grossMargin']['status'] in ('good','watch','bad') and K['grossMargin']['byBenchmark'] is True,'without targets: money indicators have no status, ratios take the general benchmark')
s2=[x for x in K['revenue']['series'] if x]; ok(len(K['revenue']['series'])==12 and near(sum(s2),4700),'the twelve-month line of sales carries the 4,700 of both periods')
# targets: sales 9,000 a month → 9,000 × 10 ÷ 30.4375 = 2,956.88 for ten days; gross margin 80%; returns at most 5%
c('/kpi/targets',{'targets':{'revenue':9000,'grossMargin':80,'returnRate':5}},m='PUT')
K={x['key']:x for x in c('/kpi'+P)['kpis']}
ok(near(K['revenue']['target'],2956.88) and K['revenue']['status']=='good' and near(K['revenue']['attainPct'],108.22),'sales 3,200 against 2,956.88 for the period: reached (108.22%)')
ok(K['grossMargin']['status']=='watch' and near(K['grossMargin']['attainPct'],96.88) and K['grossMargin']['byBenchmark'] is False,'gross margin 77.5% against 80%: within a tenth of it — to follow')
ok(K['returnRate']['status']=='bad' and near(K['returnRate']['attainPct'],85.03),'returns 5.88% against a ceiling of 5%: more than a tenth above — needs attention')
sm=c('/kpi'+P)['summary']; ok(sm['withTarget']==3 and sm['total']==21,'three indicators carry a target')
refused(400,lambda: c('/kpi/targets',{'targets':{'nope':1}},m='PUT'),'a target for an unknown indicator')
refused(400,lambda: c('/kpi/targets',{'targets':{'revenue':'abc'}},m='PUT'),'a target that is not a number')
refused(400,lambda: c('/kpi?from=2026-02-01&to=2026-01-01'),'a period that ends before it starts')
c('/kpi/targets',{'targets':{}},m='PUT'); ok(c('/kpi'+P)['summary']['withTarget']==0,'clearing the targets')

# ═══════════ 4) customer analytics ═══════════
ca=c('/analytics/customers?months=12')
ok(ca['customers']==3 and near(ca['revenue'],4700) and near(ca['repeatPct'],33.33) and near(ca['avgValue'],1566.67),'three customers bought 4,700; one of three more than once')
S={s['key']:s for s in ca['segments']}
# A: last bought today, 3 invoices, 3,200 → scores 5/5/5 = champion. C: 2 days ago, 1 invoice, 1,000 → recency 3 → needs attention. B: 12 days ago, 1 invoice, 500 → lost.
ok(S['champions']['customers']==1 and S['champions']['top'][0]['name']=='عميل أ' and near(S['champions']['revenue'],3200) and near(S['champions']['sharePct'],68.09),'A is the champion with 3,200 = 68.09% of the sales')
ok(S['attention']['customers']==1 and S['attention']['top'][0]['name']=='عميل ج' and S['lost']['customers']==1 and S['lost']['top'][0]['name']=='عميل ب','C needs attention, B is lost (by rank among the three)')
ok(sum(s['customers'] for s in ca['segments'])==3 and near(sum(s['sharePct'] for s in ca['segments']),100,0.05),'every customer is in exactly one segment')
ok(sum(x['size'] for x in ca['cohorts'])==3 and all(x['cells'][0]['pct']==100 for x in ca['cohorts'] if x['size']) and not ca['inactive'],'cohorts: the three first-time customers, each cohort whole in its first month; nobody inactive')
ok(A['id'] and all(s['top'][0]['recencyDays']==r for s,r in [(S['champions'],0),(S['attention'],2),(S['lost'],12)]),'days since the last purchase: 0, 2 and 12')

# ═══════════ 5) manufacturing: stoppages, OEE, service interval, repeating an order ═══════════
wood=c('/products',{'name':'خشب','sku':'W1','type':'STOCK','salePrice':0,'purchasePrice':10,'taxCode':'S'})
chair=c('/products',{'name':'كرسي','sku':'CH1','type':'STOCK','salePrice':200,'purchasePrice':0,'taxCode':'S'})
pb=c('/invoices',{'direction':'PURCHASE','kind':'INVOICE','date':D(-20),'partnerId':sup['id'],'supplierRef':'S-2','lines':[{'productId':wood['id'],'qty':500,'unitPrice':10,'taxCode':'S'}]}); c(f"/invoices/{pb['id']}/post",{})
wc=c('/mfg/work-centers',{'name':'ورشة النجارة','kind':'MACHINE','rateHour':60,'overheadHour':0,'capacityHours':8})
wc2=c('/mfg/work-centers',{'name':'خط الدهان','kind':'LINE','rateHour':30,'overheadHour':0})
bom=c('/mfg/boms',{'productId':chair['id'],'outputQty':1,'lines':[{'componentId':wood['id'],'qty':2,'opSeq':10}],'ops':[{'seq':10,'name':'تقطيع وتجميع','workCenterId':wc['id'],'runMin':10}]})
mo=c('/mfg/orders',{'productId':chair['id'],'qty':10,'confirm':True,'dueDate':D(2)})
c(f"/mfg/orders/{mo['id']}/issue",{'all':True})
c(f"/mfg/orders/{mo['id']}/ops/10",{'action':'finish','minutes':125})      # planned 10 × 10 = 100 minutes, took 125
o=c(f"/mfg/orders/{mo['id']}/produce",{'qty':9,'scrapQty':1})             # 9 good, 1 scrapped
if o['status']!='DONE': o=c(f"/mfg/orders/{mo['id']}/close",{})
ok(o['status']=='DONE','the order is made and closed')
MP=f'?from={D(-1)}&to={d}'
refused(400,lambda: c('/mfg/downtime',{'workCenterId':wc['id'],'minutes':30,'reason':'BREAKDOWN','date':D(1)}),'a stoppage dated tomorrow')
refused(400,lambda: c('/mfg/downtime',{'workCenterId':wc['id'],'minutes':0,'reason':'BREAKDOWN'}),'a stoppage of no minutes')
refused(400,lambda: c('/mfg/downtime',{'workCenterId':wc['id'],'minutes':1500,'reason':'BREAKDOWN'}),'a stoppage longer than a day')
refused(400,lambda: c('/mfg/downtime',{'workCenterId':wc['id'],'minutes':30,'reason':'LUNCH'}),'an unknown reason')
dn=c('/mfg/downtime',{'workCenterId':wc['id'],'minutes':20,'reason':'BREAKDOWN','notes':'انقطع السير','orderId':mo['id']})
c('/mfg/downtime',{'workCenterId':wc['id'],'minutes':5,'reason':'NO_MATERIAL'})
mk=c('/mfg/kpi'+MP); W={x['id']:x for x in mk['centers']}; w=W[wc['id']]
# availability 125 ÷ (125 + 25) = 83.33%; performance 100 ÷ 125 = 80%; quality 9 ÷ 10 = 90%; OEE = 0.8333 × 0.8 × 0.9 = 60%
ok(near(w['runHours'],2.08) and near(w['stopHours'],0.42) and near(w['availability'],83.33) and near(w['performance'],80) and near(w['quality'],90) and near(w['oee'],60),'OEE of the centre: 83.33% × 80% × 90% = 60%')
ok(near(mk['kpis']['oee'],60) and near(mk['kpis']['yieldPct'],90) and mk['kpis']['ordersClosed']==1 and near(mk['kpis']['onTimePct'],100) and mk['kpis']['leadDays']==0,'overall: OEE 60%, yield 90%, one order closed, on time, the same day')
ok(near(w['utilizationPct'],13.02),'utilisation: 2.08 hours of 8 × 2 days = 13.02%')
ok(W[wc2['id']]['oee'] is None and W[wc2['id']]['availability'] is None,'a centre that neither ran nor stopped has no OEE')
rs={x['reason']:x for x in mk['stoppages']}
ok(near(rs['BREAKDOWN']['hours'],0.33) and rs['BREAKDOWN']['count']==1 and near(rs['BREAKDOWN']['sharePct'],80,0.5) and near(rs['NO_MATERIAL']['sharePct'],20,0.5),'stoppages by reason: breakdown 20 of 25 minutes = 80%')
lg=c('/mfg/downtime'+MP); ok(len(lg)==2 and lg[-1]['orderNumber']==mo['number'] or any(x['orderNumber']==mo['number'] for x in lg),'the stoppage log keeps the order it interrupted')
ok(mk['kpis']['costVariancePct'] is not None and mk['trend'][-1]['orders']==1 and len(mk['trend'])==6,'cost variance against the standard, and six months of history')
# service interval: every 30 days, last serviced 40 days ago → 10 days overdue; a maintenance stoppage today resets it
c(f"/mfg/work-centers/{wc['id']}/service",{'everyDays':30,'lastDate':D(-40)},m='PUT')
w=[x for x in c('/mfg/kpi'+MP)['centers'] if x['id']==wc['id']][0]
ok(w['serviceDue']==D(-10) and w['serviceOverdue'] is True and [x for x in c('/mfg/kpi'+MP)['serviceDue'] if x['id']==wc['id']],'service every 30 days, last 40 days ago: 10 days overdue')
ok(any('صيانته الدورية' in a['text'] and a['to']=='/mfg/kpi' for a in c('/alerts')['items']),'the overdue service is raised in the alerts')
c('/mfg/downtime',{'workCenterId':wc['id'],'minutes':60,'reason':'MAINTENANCE'})
w=[x for x in c('/mfg/kpi'+MP)['centers'] if x['id']==wc['id']][0]
ok(w['lastService']==d and w['serviceDue']==D(30) and w['serviceOverdue'] is False,'a maintenance stoppage today is the last service: next due in 30 days')
refused(400,lambda: c(f"/mfg/work-centers/{wc['id']}/service",{'everyDays':0},m='PUT'),'a service interval of zero days')
c(f"/mfg/downtime/{dn['id']}",m='DELETE'); ok(len(c('/mfg/downtime'+MP))==2,'a stoppage can be deleted')
du=c(f"/mfg/orders/{mo['id']}/duplicate",{})
o2=c(f"/mfg/orders/{du['id']}")
ok(du['number']!=mo['number'] and o2['status']=='DRAFT' and near(o2['qty'],10) and o2['productId']==chair['id'] and o2['dueDate']==D(2),'repeating the order: a new draft, same item and quantity, due the same number of days after')
du2=c(f"/mfg/orders/{mo['id']}/duplicate",{'qty':4,'date':D(0),'dueDate':D(9)}); o3=c(f"/mfg/orders/{du2['id']}")
ok(near(o3['qty'],4) and o3['dueDate']==D(9),'…or with a new quantity and due date')

# ═══════════ 6) subscriptions: coupons, cancellation codes, KPIs, renewals ═══════════
gym=c('/subs/plans',{'name':'نادي','period':'MONTH','price':200})
yearP=c('/subs/plans',{'name':'سنوي','period':'YEAR','price':1200})
for body,label in [({'code':'x','pct':10},'a code of one letter'),({'code':'WELCOME','pct':0},'a coupon of 0%'),({'code':'WELCOME','pct':120},'a coupon above 100%'),({'code':'WELCOME','pct':10,'periods':0},'a coupon for no period')]:
    refused(400,lambda body=body: c('/subs/coupons',body),label)
cp=c('/subs/coupons',{'code':'welcome','name':'ترحيب','pct':25,'periods':2,'maxUses':1,'planId':gym['id']})
ok(cp['code']=='WELCOME' and cp['usable'] and cp['used']==0,'a coupon: 25% off the first two periods, once, for the monthly plan')
refused(409,lambda: c('/subs/coupons',{'code':'WELCOME','pct':10}),'the same code twice')
ok(c(f"/subs/coupons/check?code=welcome&planId={gym['id']}")['pct']==25,'the form can check a code before saving')
refused(400,lambda: c(f"/subs/coupons/check?code=NOPE&planId={gym['id']}"),'an unknown code')
refused(400,lambda: c(f"/subs/coupons/check?code=WELCOME&planId={yearP['id']}"),'a coupon of another plan')
m1=cust('مشترك 1'); m2=cust('مشترك 2'); m3=cust('مشترك 3')
st0=addm(d,-2)
s1=c('/subs',{'partnerId':m1['id'],'planId':gym['id'],'startDate':st0,'couponCode':'WELCOME'})
nets=[x['net'] for x in s1['invoices']]
ok(len(nets)==3 and near(nets[0],150) and near(nets[1],150) and near(nets[2],200) and s1['couponLeft']==0 and s1['couponPct'] is None,f'three months billed: 150, 150 with the coupon, then 200 ({nets})')
refused(400,lambda: c('/subs',{'partnerId':m2['id'],'planId':gym['id'],'startDate':d,'couponCode':'WELCOME'}),'the coupon after its one use','استُنفد')
refused(400,lambda: c('/subs',{'partnerId':m2['id'],'planId':gym['id'],'startDate':d,'couponCode':'GHOST'}),'a subscription with an unknown coupon')
ok(len(c(f"/subs?partnerId={m2['id']}"))==0,'…and nothing was saved for him')
c('/subs/coupons',{'code':'YEAR25','pct':25,'periods':1})
sy=c('/subs',{'partnerId':m2['id'],'planId':yearP['id'],'startDate':d,'couponCode':'YEAR25'})
ok(near(sy['invoices'][0]['net'],900) and near(sy['deferred'][0]['total'],900) and sy['couponLeft']==0,'a year at 1,200 with 25% off: invoice 900, and 900 deferred to earn over the year')
s3=c('/subs',{'partnerId':m3['id'],'planId':gym['id'],'startDate':d})
ok(near(s3['invoices'][0]['net'],200) and s3['couponLeft']==0,'without a coupon the price is the plan\'s')
# leaving, with a reason from the list
refused(400,lambda: c(f"/subs/{s3['id']}/cancel",{'when':'NOW','code':'BORED'}),'an unknown cancellation code')
x=c(f"/subs/{s3['id']}/cancel",{'when':'NOW','credit':True,'code':'PRICE','reason':'وجد أرخص'})
ok(c(f"/subs/{s3['id']}")['cancelCode']=='PRICE','the cancellation keeps its code')
sk=c('/subs/kpi')
# running: member 1 monthly 200, member 2 yearly 1,200 × 75%?? — the coupon is a promotion, not the price: MRR counts 1,200 ÷ 12 = 100
ok(near(sk['kpis']['mrr'],300) and sk['kpis']['active']==2 and near(sk['kpis']['arpu'],150) and near(sk['kpis']['arr'],3600),'MRR 200 + 1,200 ÷ 12 = 300 (a coupon is a promotion, not the price); ARPU 150')
rz={r['code']:r for r in sk['reasons']}
ok(rz['PRICE']['count']==1 and near(rz['PRICE']['mrr'],200) and rz['PRICE']['name']=='السعر مرتفع' and near(rz['PRICE']['sharePct'],100),'why subscribers leave: one for the price, 200 a month lost')
ok(len(sk['movement'])==6 and near(sk['movement'][-1]['end'],300) and len(sk['forecast'])==3 and len(sk['cohorts'])==6,'six months of MRR movement, three months of expected billing, retention by starting month')
nxt=[f for f in sk['forecast'] if f['renewals']>0]
ok(nxt and near(sum(f['amount'] for f in sk['forecast']), 200*sum(f['renewals'] for f in sk['forecast'])),'expected billing: the monthly member\'s renewals at 200 each (the year renews beyond three months)')
rn=c('/subs/renewals?days=45')
row=[r for r in rn['rows'] if r['id']==s1['id']]
ok(len(row)==1 and row[0]['willRenew'] is True and 'يتجدد اشتراكك' in row[0]['message'] and m1['name'] in row[0]['message'] and all(r['id']!=sy['id'] for r in rn['rows']),'renewals within 45 days: the monthly member with a message ready, not the yearly one')
ok(c(f"/subs/coupons/{cp['id']}",m='DELETE').get('stopped') is True and [x for x in c('/subs/coupons') if x['code']=='WELCOME'][0]['isActive'] is False,'a used coupon is stopped, not deleted')
tmp=c('/subs/coupons',{'code':'TMP1','pct':5}); c(f"/subs/coupons/{tmp['id']}",m='DELETE'); ok(not [x for x in c('/subs/coupons') if x['code']=='TMP1'],'an unused coupon is deleted')
ig=c('/reports/integrity'); ok(ig['ok'],'books integrity checks pass '+str([x['name'] for x in ig['checks'] if not x['ok']][:2]))

# ═══════════ 7) rentals: inspections, service interval, KPIs ═══════════
car=c('/rentals/assets',{'name':'سيارة','kind':'VEHICLE','rateDay':100,'deposit':0,'meter':1000,'meterUnit':'كم','costValue':50000})
gen=c('/rentals/assets',{'name':'مولد','kind':'EQUIPMENT','rateDay':80,'costValue':20000})
ct=c('/rentals/contracts',{'partnerId':A['id'],'startDate':d,'endDate':D(2),'lines':[{'assetId':car['id']}],'reserve':True})
ct=c(f"/rentals/contracts/{ct['id']}/deliver",{'date':d,'lines':[{'assetId':car['id'],'meterOut':1000}]})
ins=c(f"/rentals/contracts/{ct['id']}/inspections"); a0=ins['assets'][0]
ok(len(ins['assets'])==1 and a0['out'] is None and 'الإطارات' in a0['checklist'] and len(a0['checklist'])==7,'the contract offers a vehicle checklist of seven points')
items=[{'name':n,'ok':True} for n in a0['checklist']]
refused(400,lambda: c(f"/rentals/contracts/{ct['id']}/inspections",{'kind':'OUT','assetId':gen['id'],'items':items}),'an asset that is not on the contract')
refused(400,lambda: c(f"/rentals/contracts/{ct['id']}/inspections",{'kind':'OUT','assetId':car['id'],'items':[]}),'an inspection with no points')
refused(400,lambda: c(f"/rentals/contracts/{ct['id']}/inspections",{'kind':'OUT','assetId':car['id'],'items':items,'fuelPct':140}),'fuel above 100%')
c(f"/rentals/contracts/{ct['id']}/inspections",{'kind':'OUT','assetId':car['id'],'items':items,'meter':1000,'fuelPct':100,'receiver':'عميل أ'})
refused(400,lambda: c(f"/rentals/contracts/{ct['id']}/inspections",{'kind':'IN','assetId':car['id'],'items':items,'meter':900}),'a return reading below the delivery reading')
back=[dict(x) for x in items]; back[1]={'name':'الإطارات','ok':False,'note':'إطار مثقوب'}
r=c(f"/rentals/contracts/{ct['id']}/inspections",{'kind':'IN','assetId':car['id'],'items':back,'meter':1250,'fuelPct':50})
a1=r['assets'][0]
ok(a1['meterUsed']==250 and a1['fuelDiff']==-50 and [x['name'] for x in a1['damages']]==['الإطارات'] and a1['in']['failed']==1 and a1['out']['failed']==0,'return against delivery: 250 km driven, half the fuel gone, a new note on the tyres')
ok([x for x in c('/rentals/assets') if x['id']==car['id']][0]['meter']==1250,"the asset's reading moves to the return reading")
r=c(f"/rentals/contracts/{ct['id']}/inspections",{'kind':'IN','assetId':car['id'],'items':items,'meter':1250,'fuelPct':100})
ok(r['assets'][0]['damages']==[] and r['assets'][0]['fuelDiff']==0,'saving the return record again replaces it')
c(f"/rentals/assets/{gen['id']}/service",{'everyDays':1},m='PUT')
rk=c(f'/rentals/kpi?from={d}&to={d}'); RK=rk['kpis']
# one day, two assets: the car rented (300 billed for three days at delivery), the generator idle
ok(RK['assets']==2 and RK['idle']==1 and near(RK['utilizationPct'],50) and near(RK['revenue'],300) and near(RK['revPerAvailDay'],150) and near(RK['revPerRentedDay'],300),'fleet: 1 of 2 asset-days rented = 50%; 300 billed = 150 per available day')
ok(RK['started']==1 and RK['running']==1 and RK['returned']==0 and RK['latePct'] is None and [x['code'] for x in rk['idle']]==[gen['code']] and len(rk['trend'])==6 and near(rk['trend'][-1]['revenue'],300),'one contract started and running; the generator is the idle asset; six months of history')
ok([x for x in rk['serviceDue'] if x['id']==gen['id']] and any('أصل تأجير' in a['text'] for a in c('/alerts')['items']),'a service interval of one day: due, and raised in the alerts')
refused(400,lambda: c(f"/rentals/assets/{gen['id']}/service",{'everyDays':-3},m='PUT'),'a negative service interval')

# ═══════════ 8) members: temporary access, sign-in hours, the matrix ═══════════
st=str(time.time_ns()); em=f'aud{st}@t.sa'
u=c('/users',{'email':em,'fullName':'مراجع خارجي','password':'Passw0rd!','role':'VIEWER'})
t2=call('/auth/login',{'email':em,'password':'Passw0rd!'})['token']
ok(raw('/invoices?direction=SALE',tok=t2)[0]==200,'the outside reviewer reads the documents')
owner=[x for x in c('/users') if x['role']=='OWNER'][0]
refused(400,lambda: c(f"/users/{owner['id']}/access",{'expiresAt':D(5)},m='PUT'),'limiting the owner')
refused(400,lambda: c(f"/users/{u['id']}/access",{'expiresAt':'tomorrow'},m='PUT'),'a date that is not a date')
refused(400,lambda: c(f"/users/{u['id']}/access",{'accessHours':{'from':'8','to':'18:00'}},m='PUT'),'a time that is not a time')
refused(400,lambda: c(f"/users/{u['id']}/access",{'accessHours':{'from':'08:00','to':'08:00'}},m='PUT'),'hours that start and end together')
refused(400,lambda: c(f"/users/{u['id']}/access",{},m='PUT'),'nothing to change')
c(f"/users/{u['id']}/access",{'expiresAt':d},m='PUT')
ok(raw('/invoices?direction=SALE',tok=t2)[0]==200 and raw('/auth/me',tok=t2)[1].get('blocked') is None,'access until today: still in')
ok(any('تنتهي صلاحية دخوله' in a['text'] for a in c('/alerts')['items']),'access ending within a week is raised in the alerts')
r=c(f"/users/{u['id']}/access",{'expiresAt':D(-1)},m='PUT'); ok(r['expired'] is True,'access until yesterday')
s_,x=raw('/invoices?direction=SALE',tok=t2); me2=raw('/auth/me',tok=t2)
ok(s_==403 and x.get('code')=='ACCESS_BLOCKED' and 'انتهت صلاحية دخولك' in x.get('message','') and me2[0]==200 and 'انتهت صلاحية دخولك' in (me2[1].get('blocked') or ''),'after it: every request is refused with the reason, and /auth/me tells the page why')
ok(raw('/kpi',tok=t2)[0]==403 and raw('/tasks',{'title':'x'},t2)[0]==403,'…reads and writes alike')
c(f"/users/{u['id']}/access",{'expiresAt':None},m='PUT'); ok(raw('/invoices?direction=SALE',tok=t2)[0]==200,'clearing the date lets him in again')
now=datetime.datetime.utcnow()+datetime.timedelta(hours=3); wd=(now.weekday()+1)%7; hm=lambda dlt: (now+datetime.timedelta(hours=dlt)).strftime('%H:%M')
c(f"/users/{u['id']}/access",{'accessHours':{'days':[(wd+1)%7,(wd+2)%7]}},m='PUT')
s_,x=raw('/invoices?direction=SALE',tok=t2); ok(s_==403 and 'هذا اليوم' in x.get('message',''),'a day that is not one of his days')
c(f"/users/{u['id']}/access",{'accessHours':{'days':[wd],'from':hm(2),'to':hm(3)}},m='PUT')
s_,x=raw('/invoices?direction=SALE',tok=t2); ok(s_==403 and hm(2) in x.get('message',''),'his day, outside his hours')
c(f"/users/{u['id']}/access",{'accessHours':{'days':[wd],'from':hm(-1),'to':hm(1)}},m='PUT')
ok(raw('/invoices?direction=SALE',tok=t2)[0]==200,'his day, inside his hours (also when the range passes midnight)')
c(f"/users/{u['id']}/access",{'accessHours':{'from':hm(1),'to':hm(-1)}},m='PUT')
ok(raw('/invoices?direction=SALE',tok=t2)[0]==403,'every day, but the two hours around now are outside the range')
refused(400,lambda: call(f"/users/{u['id']}/access",{'expiresAt':D(3)},tok=t2,m='PUT'),'he cannot change his own limits') if False else ok(raw(f"/users/{u['id']}/access",{'expiresAt':D(3)},t2,'PUT')[0]==403,'he cannot lift his own limits')
mx=c('/users/matrix'); M={r['email']:r for r in mx['rows']}; mm=M[em]
ok(mm['roleName']=='مشاهد / مدقق' and mm['sections']['sales']=={'read':True,'write':False} and mm['sections']['settings']['read'] is True and mm['sections']['pos']=={'read':False,'write':False} and mm['powers']==[],'matrix: the viewer reads every section and enters nothing')
ow=[r for r in mx['rows'] if r['role']=='OWNER'][0]
ok(all(v['write'] or not s['hasWrite'] for s in mx['sections'] for v in [ow['sections'][s['key']]]) and len(ow['powers'])==len(mx['powers']) and ow['blockedNow'] is None,'matrix: the owner holds every section and every special power')
ok(mm['accessHours'] and mm['blockedNow'] and mx['summary']['timed']==1 and mx['summary']['members']==2 and mx['summary']['admins']==1 and mx['summary']['without2fa']==2,'matrix: his hours, that he is outside them now, and the summary')
c(f"/users/{u['id']}/access",{'accessHours':None,'expiresAt':D(20)},m='PUT')
mx=c('/users/matrix'); ok(mx['summary']['temporary']==1 and mx['summary']['timed']==0 and [r for r in mx['rows'] if r['email']==em][0]['expiresAt']==D(20),'matrix: temporary access with its date')
ok([x for x in c('/users') if x['email']==em][0]['expiresAt']==D(20),'the users list carries the date too')
c(f"/users/{u['id']}",{'role':'ACCOUNTANT'},m='PUT')
mm=[r for r in c('/users/matrix')['rows'] if r['email']==em][0]
ok(mm['sections']['sales']['write'] is True and mm['sections']['users']=={'read':True,'write':False} and 'close.year' in mm['powers'] and 'approve.journals' not in mm['powers'],'matrix follows the role: the accountant enters sales, closes the year, does not approve journals')
tb=register('r367b')
refused(404,lambda: call(f"/users/{u['id']}/access",{'expiresAt':D(1)},tok=tb,m='PUT'),"another establishment cannot limit this member") if False else ok(raw(f"/users/{u['id']}/access",{'expiresAt':D(1)},tb,'PUT')[0] in (400,404),"another establishment cannot limit this member")
ok(all(r['email']!=em for r in call('/users/matrix',tok=tb)['rows']),"…nor see him in its matrix")
tbal=c(f'/reports/trial-balance?from=2000-01-01&to={D(40)}'); ok(near(sum(float(r['closingDr']) for r in tbal['rows']),sum(float(r['closingCr']) for r in tbal['rows'])),'trial balance balances')
print('FAILS', lib.fails); sys.exit(1 if lib.fails else 0)
