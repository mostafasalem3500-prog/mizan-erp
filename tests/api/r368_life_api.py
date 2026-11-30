"""3.68: the whole life of an asset under every method — checked by what must always hold, not by one figure.
Forty assets (seeded, so the run is the same every time) are bought, changed (an addition, a new estimate, an impairment),
depreciated to the end or sold on the way, and then: every asset ends exactly at its residual value; what the register
says equals what was posted; nothing posted before a change is touched by it; and what was paid for assets, less what
they were sold for and what is still carried, has left the books as depreciation, impairment and the result of disposals
— to the halala. A second establishment covers four cases by hand: an asset overhauled after its life ended, land that
becomes depreciable, an asset bought and sold inside one month, and the «depreciation is behind» lists."""
import sys, os, random, datetime, calendar; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import *
T=datetime.date.today(); TODAY=T.isoformat()
def refused(code, fn, name, has=None):
    try: fn(); ok(False,name)
    except E as e: ok(str(code) in str(e)[:3] and (has is None or has in str(e)), name+' → '+str(e)[:90])
def me(y, m): return f"{y}-{m:02d}-{calendar.monthrange(y,m)[1]:02d}"
def ym_add(y, m, k): x=y*12+(m-1)+k; return x//12, x%12+1
def month_end_of(d): return me(int(d[:4]), int(d[5:7]))
def prev_month_end(d): y,m=ym_add(int(d[:4]), int(d[5:7]), -1); return me(y,m)
r2=lambda x: round(x+1e-9, 2)

def company(prefix):
    t=register(prefix); c=lambda *a,**k: call(*a,tok=t,**k)
    acc={x.get('systemKey'):x for x in c('/accounts')['rows'] if x.get('systemKey')}
    c('/journals',{'date':'2021-12-31','memo':'رأس المال','lines':[{'accountId':acc['BANK']['id'],'debit':50000000,'credit':0},{'accountId':acc['CAPITAL']['id'],'debit':0,'credit':50000000}]})
    def bal(account_id):
        r=[x for x in c(f"/reports/trial-balance?from=2021-01-01&to={TODAY}")['rows'] if x['id']==account_id]
        return round(float(r[0]['closingDr'])-float(r[0]['closingCr']),2) if r else 0.0
    return c, acc, bal

# ═════════════ forty lives ═════════════
c, acc, bal = company('r368life'); BANK=acc['BANK']['id']
rnd=random.Random(368)
METHODS=['SL','DDB','SYD','DB']; CONV=['FULL_MONTH','NEXT_MONTH','MID_MONTH','DAYS']; EVENTS=['none','addition','estimate','impairment']
L=[]   # one record per asset
for i in range(40):
    method=METHODS[i%4]; conv=CONV[(i//4)%4]; ev=EVENTS[(i//2)%4]; sold=(i%3==2)
    life=rnd.choice([5,9,12,14,18,24,36]); cost=r2(rnd.uniform(800,400000)); salvage=0 if i%5==0 else r2(cost*rnd.uniform(0.02,0.25))
    y,m=ym_add(2021,1,rnd.randint(0,17)); day=rnd.randint(1,28); acq=f"{y}-{m:02d}-{day:02d}"
    c('/assets/policy',{'switchToSl': i%7!=3},m='PUT')
    body={'name':f'أصل {i+1}','acquisitionDate':acq,'cost':cost,'salvageValue':salvage,'usefulLifeMonths':life,'method':method,'convention':conv,'payAccountId':BANK}
    if method=='DB': body['dbRate']=rnd.choice([20,25,40])
    a=c('/assets',body)
    L.append(dict(i=i,id=a['id'],method=method,conv=conv,ev=ev,sold=sold,life=life,cost=cost,salvage=salvage,acq=acq,y=y,m=m,day=day,paid=cost,impair=0.0,proceeds=None,snap=None,disp=None,evdate=None))

sl_next=[]; projected=[]; kept_ff=[]
for a in L:
    if a['ev']=='none': continue
    k=rnd.randint(0,a['life']-2); ey,em=ym_add(a['y'],a['m'],k); eday=rnd.randint(a['day'],28) if k==0 else rnd.randint(1,28)
    X=f"{ey}-{em:02d}-{eday:02d}"; a['evdate']=X; a['k']=k
    before=c(f"/assets/{a['id']}"); upto=prev_month_end(X)
    acc_at=max([r['accumulated'] for r in before['schedule'] if r['periodEnd']<=upto]+[before['accumulated']])
    if a['ev']=='addition':
        amt=r2(a['cost']*rnd.uniform(0.05,0.5)); c(f"/assets/{a['id']}/additions",{'date':X,'amount':amt,'payAccountId':BANK,'extendMonths':rnd.choice([0,3,6])}); a['paid']=r2(a['paid']+amt)
    elif a['ev']=='estimate':
        b={'date':X,'remainingMonths':rnd.randint(1,12),'salvageValue':r2(a['salvage']*rnd.uniform(0,0.9))}
        if a['i']%8==4: b['method']='SYD' if a['method']=='SL' else 'SL'
        c(f"/assets/{a['id']}/estimate",b)
    else:
        amt=r2(0.3*(a['cost']-acc_at-a['salvage']))
        if amt>=1: c(f"/assets/{a['id']}/impairment",{'date':X,'amount':amt}); a['impair']=amt
        else: a['ev']='none'; continue
    d=c(f"/assets/{a['id']}"); a['snap']=[(x['periodEnd'],x['amount']) for x in d['depreciations']]
    # the months before the change were posted as the schedule said they would be
    if abs(r2(d['accumulated']-a['impair'])-acc_at)>0.011: projected.append((a['i'],acc_at,d['accumulated']))
    # straight line after a change: what is left, over the months left
    if d['method']=='SL' and d['monthsLeft'] and d['lastDepreciation']:
        want=r2((d['cost']-d['accumulated']-d['salvageValue'])/d['monthsLeft'])
        if abs(d['nextAmount']-want)>0.011: sl_next.append((a['i'],d['nextAmount'],want))
    # a change inside the purchase month keeps the «by days» first month
    if a['conv']=='DAYS' and k==0 and a['day']>1 and d['method'] not in ('NONE','UOP') and d['basis']['partFirstMonth'] is None: kept_ff.append(a['i'])
ok(not projected,'the months before a change are posted exactly as the schedule showed them '+str(projected[:3]))
ok(not sl_next,'straight line after an addition, a new estimate or an impairment: what is left ÷ the months left '+str(sl_next[:3]))
ok(not kept_ff,'a change dated inside the purchase month keeps the part first month '+str(kept_ff[:3]))

DM=['NONE','FULL','DAYS']; disp_bad=[]
for a in L:
    if not a['sold']: continue
    lo=a.get('k',0) if a['evdate'] else 0
    k2=rnd.randint(lo,max(lo,a['life']-1)); dy,dm_=ym_add(a['y'],a['m'],k2)
    floor=int(a['evdate'][8:]) if a['evdate'] and k2==lo else (a['day'] if k2==0 else 1)
    X=f"{dy}-{dm_:02d}-{rnd.randint(floor,28):02d}"
    c('/assets/policy',{'disposalMonth':DM[a['i']%3]},m='PUT')
    d0=c(f"/assets/{a['id']}"); p=r2(d0['cost']*rnd.uniform(0,1.1)) if a['i']%4 else 0
    r=c(f"/assets/{a['id']}/dispose",{'date':X,'proceeds':p,'accountId':BANK}); a['proceeds']=p; a['disp']=r; a['dispdate']=X
    d1=c(f"/assets/{a['id']}")
    if not (near(r['nbv'],d1['cost']-r['accumulated']) and near(r['gainLoss'],p-r['nbv']) and d1['status']=='DISPOSED' and near(d1['accumulated'],r['accumulated'])
            and all(x['periodEnd']<=month_end_of(X) for x in d1['depreciations'])): disp_bad.append((a['i'],X,r['nbv'],r['gainLoss']))
    # in the disposal month: nothing, the whole month, or the days held — as the policy says
    last=[x for x in d1['depreciations'] if x['periodEnd']==month_end_of(X)]
    if DM[a['i']%3]=='NONE' and last and (not a['snap'] or (last[0]['periodEnd'],last[0]['amount']) not in a['snap']) and d0['lastDepreciation']!=month_end_of(X): disp_bad.append((a['i'],'a month posted under «no depreciation in the disposal month»'))
c('/assets/policy',{'disposalMonth':'NONE','switchToSl':True},m='PUT')
ok(not disp_bad,'every disposal: carrying = cost − accumulated, result = proceeds − carrying, nothing posted after its month '+str(disp_bad[:3]))

run=c('/assets/depreciate',{'through':TODAY})
ok(c('/assets/depreciate',{'through':TODAY})==[],'the run to today posts everything once')
end_bad=[]; sum_bad=[]; rows_bad=[]; start_bad=[]; prefix_bad=[]; len_bad=[]
tot_dep=0.0; tot_imp=0.0; tot_res=0.0; nbv_left=0.0; cost_left=0.0; acc_left=0.0
for a in L:
    d=c(f"/assets/{a['id']}"); deps=d['depreciations']; s=r2(sum(x['amount'] for x in deps)); tot_dep=r2(tot_dep+s); tot_imp=r2(tot_imp+d['impairment'])
    if not near(s+d['impairment'],d['accumulated']): sum_bad.append((a['i'],s,d['impairment'],d['accumulated']))
    pe=[x['periodEnd'] for x in deps]
    if any(x['amount']<=0 for x in deps) or pe!=sorted(set(pe)) or any(p!=month_end_of(p) for p in pe): rows_bad.append(a['i'])
    first=month_end_of(a['acq']); ny,nm=ym_add(a['y'],a['m'],1)
    if a['conv']=='NEXT_MONTH' or (a['conv']=='MID_MONTH' and a['day']>15): first=me(ny,nm)
    if pe and pe[0]<first: start_bad.append((a['i'],pe[0],first))
    if a['snap'] is not None and [(x['periodEnd'],x['amount']) for x in deps][:len(a['snap'])]!=a['snap']: prefix_bad.append(a['i'])
    if a['sold']:
        tot_res=r2(tot_res+a['disp']['nbv']-a['proceeds'])
    else:
        nbv_left=r2(nbv_left+d['nbv']); cost_left=r2(cost_left+d['cost']); acc_left=r2(acc_left+d['accumulated'])
        if not (d['status']=='FULLY_DEPRECIATED' and near(d['nbv'],d['salvageValue']) and d['remaining']==0 and d['schedule']==[]): end_bad.append((a['i'],d['status'],d['nbv'],d['salvageValue']))
        if a['ev']=='none':
            extra=1 if (a['conv']=='DAYS' and a['day']>1) else 0
            if len(deps)>a['life']+extra or (a['method']=='SL' and len(deps)!=a['life']+extra): len_bad.append((a['i'],len(deps),a['life']+extra))
ok(not end_bad,'every asset kept to the end stops exactly at its residual value, marked fully depreciated '+str(end_bad[:3]))
ok(not sum_bad,'for every asset: the months posted + impairment = the accumulated depreciation in the register '+str(sum_bad[:3]))
ok(not rows_bad,'months posted are month ends, in order, once each, never zero or negative '+str(rows_bad[:5]))
ok(not start_bad,'no asset is depreciated before the month its convention starts it in '+str(start_bad[:3]))
ok(not prefix_bad,'a change never touches the months posted before it '+str(prefix_bad[:5]))
ok(not len_bad,'an untouched asset is depreciated over its life: as many months, plus one when the first is a part month '+str(len_bad[:3]))

paid=r2(sum(a['paid'] for a in L)); proceeds=r2(sum(a['proceeds'] or 0 for a in L))
ok(near(bal(BANK),50000000-paid+proceeds),f'the bank: paid for assets {paid}, received from disposals {proceeds}')
ok(near(bal(acc['DEPRECIATION']['id']),tot_dep),f'depreciation expense in the ledger = every month posted ({tot_dep})')
imp=[x for x in c('/accounts')['rows'] if x.get('systemKey')=='IMPAIRMENT_LOSS']
ok(near(bal(imp[0]['id']) if imp else 0,tot_imp) and tot_imp>0,f'impairment losses in the ledger = the impairments recorded ({tot_imp})')
ok(near(bal(acc['GENERAL_EXPENSE']['id'])+bal(acc['OTHER_INCOME']['id']),tot_res),f'losses less gains on disposal = carrying amounts less proceeds ({tot_res})')
ok(near(bal(acc['FIXED_ASSET']['id']),cost_left) and near(-bal(acc['ACC_DEP']['id']),acc_left),'asset cost and accumulated depreciation in the ledger = the assets still held')
ok(near(paid-proceeds-nbv_left,tot_dep+tot_imp+tot_res,0.011),f'conservation: paid {paid} − sold {proceeds} − still carried {nbv_left} = depreciation {tot_dep} + impairment {tot_imp} + disposal result {tot_res}')
mv=c(f'/assets/movement?from=2021-01-01&to={TODAY}')['total']
ok(mv['costOpen']==0 and near(mv['additions'],paid) and near(mv['costClose'],cost_left) and near(mv['charge'],tot_dep) and near(mv['impairment'],tot_imp) and near(mv['accClose'],acc_left)
   and near(mv['costOpen']+mv['additions']-mv['costOut'],mv['costClose']) and near(mv['accOpen']+mv['broughtIn']+mv['charge']+mv['impairment']-mv['accOut'],mv['accClose']),'the movement report over the whole span says the same')
vf=c('/assets/verify'); ok(vf['ok'] and all(x['level'] in ('ok','info') for x in vf['checks']),'the register\'s own check passes '+str([(x['key'],x['sample'][:1]) for x in vf['checks'] if x['level'] not in ('ok','info')]))
ig=c('/reports/integrity'); ok(ig['ok'],'books integrity checks pass '+str([x['name'] for x in ig['checks'] if not x['ok']][:2]))

# ═════════════ four cases by hand ═════════════
c, acc, bal = company('r368edge'); BANK=acc['BANK']['id']
deps=lambda a: {d['periodEnd']:d['amount'] for d in c(f"/assets/{a['id']}")['depreciations']}
# 1 — overhauled after its life ended. 6,000 over 6 months from Jan 2024 → done on 30 Jun 2024.
#     On 10 Sep 2025 an overhaul of 2,400 that gives it 12 more months: 2,400 ÷ 12 = 200 a month FROM SEPTEMBER 2025 — not from July 2024.
x=c('/assets',{'name':'مكبس قديم','acquisitionDate':'2024-01-01','cost':6000,'usefulLifeMonths':6,'payAccountId':BANK})
land=c('/assets',{'name':'أرض','acquisitionDate':'2024-01-01','cost':10000,'usefulLifeMonths':1,'method':'NONE','payAccountId':BANK})
c('/assets/depreciate',{'through':'2024-12-31'})
d=c(f"/assets/{x['id']}"); ok(d['status']=='FULLY_DEPRECIATED' and d['lastDepreciation']=='2024-06-30' and d['accumulated']==6000,'the press: 6 × 1,000, done on 30 June 2024')
refused(400,lambda: c(f"/assets/{x['id']}/additions",{'date':'2025-09-10','amount':2400,'payAccountId':BANK}),'an addition to an asset whose life ended needs months to extend it by','مهلك')
c(f"/assets/{x['id']}/additions",{'date':'2025-09-10','amount':2400,'payAccountId':BANK,'extendMonths':12})
d=c(f"/assets/{x['id']}")
ok(d['status']=='ACTIVE' and d['cost']==8400 and d['nextAmount']==200 and d['monthsLeft']==12 and d['schedule'][0]['periodEnd']=='2025-09-30' and d['basis']['start']=='2025-09-01','overhauled on 10 Sep 2025: 2,400 over 12 months = 200 a month, the first in September 2025')
c('/assets/depreciate',{'through':'2025-12-31'})
dd=deps(x); ok(len(dd)==10 and not any('2024-07'<=k<'2025-09' for k in dd) and all(dd[k]==200 for k in dd if k>='2025-09') and c(f"/assets/{x['id']}")['accumulated']==6800,'nothing is posted in the fourteen idle months; Sep–Dec 2025 take 200 each '+str(sorted(k for k in dd if k>'2024-06')[:5]))
# 2 — land that becomes depreciable: 10,000, not depreciated since Jan 2024. On 20 Mar 2025 it is to be depreciated straight line over 10 months
#     → 1,000 a month from March 2025; nothing for the fourteen months before.
c(f"/assets/{land['id']}/estimate",{'date':'2025-03-20','method':'SL','remainingMonths':10,'salvageValue':0})
c('/assets/depreciate',{'through':'2025-12-31'})
dd=deps(land); ok(sorted(dd)[0]=='2025-03-31' and len(dd)==10 and all(v==1000 for v in dd.values()) and c(f"/assets/{land['id']}")['status']=='FULLY_DEPRECIATED','an asset that was «not depreciated» starts in the month of the change: 10 × 1,000 from March 2025 '+str(sorted(dd)[:2]))
# 3 — bought and sold inside one month, «by days» both ways. 3,100 over 10 months = 310 a month; bought 17 Jan, sold 25 Jan:
#     held 17–24 = 8 days of 31 → 310 × 8/31 = 80. Carrying 3,020; sold for 3,000 → loss 20.
c('/assets/policy',{'convention':'DAYS','disposalMonth':'DAYS'},m='PUT')
q=c('/assets',{'name':'شاشة','acquisitionDate':'2025-01-17','cost':3100,'usefulLifeMonths':10,'payAccountId':BANK})
r=c(f"/assets/{q['id']}/dispose",{'date':'2025-01-25','proceeds':3000,'accountId':BANK})
ok(r['accumulated']==80 and r['nbv']==3020 and r['gainLoss']==-20,'bought on the 17th and sold on the 25th: 8 days of 31 → 80, carrying 3,020, loss 20 '+str((r['accumulated'],r['nbv'],r['gainLoss'])))
#     the same asset sold on 11 Mar instead: January 310 × 15/31 = 150 · February 310 · March 310 × 10/31 = 100 → 560
q=c('/assets',{'name':'شاشة 2','acquisitionDate':'2025-01-17','cost':3100,'usefulLifeMonths':10,'payAccountId':BANK})
r=c(f"/assets/{q['id']}/dispose",{'date':'2025-03-11','proceeds':2540,'accountId':BANK})
ok(deps(q)=={'2025-01-31':150,'2025-02-28':310,'2025-03-31':100} and r['accumulated']==560 and r['gainLoss']==0,'sold on 11 March: 150 + 310 + 100 = 560, carrying 2,540 '+str(deps(q)))
#     a large asset by days: 695,707.60 over 4 months = 173,926.90 a month; bought 23 Jul (9 of 31 days) → 173,926.90 × 9/31 = 50,494.91
pv=c('/assets/preview',{'acquisitionDate':'2023-07-23','cost':695707.6,'usefulLifeMonths':4,'method':'SL','convention':'DAYS'})['chosen']['rows']
ok(pv[0]['amount']==50494.91 and len(pv)==5 and near(sum(x['amount'] for x in pv),695707.6),'the part month of a large asset is its exact share of days: 173,926.90 × 9/31 = 50,494.91 '+str(pv[0]['amount']))
c('/assets/policy',{'convention':'FULL_MONTH','disposalMonth':'NONE'},m='PUT')
# 4 — «depreciation is behind»: land never is; an asset overhauled today is not behind for the months it stood idle
z=c('/assets',{'name':'رافعة يدوية','acquisitionDate':'2024-02-01','cost':1200,'usefulLifeMonths':3,'payAccountId':BANK})
plot=c('/assets',{'name':'أرض المعرض','acquisitionDate':'2024-02-01','cost':50000,'usefulLifeMonths':1,'method':'NONE','payAccountId':BANK})
c('/assets/depreciate',{'through':TODAY})
c(f"/assets/{z['id']}/additions",{'date':TODAY,'amount':600,'payAccountId':BANK,'extendMonths':6})
d=c(f"/assets/{z['id']}"); ok(d['status']=='ACTIVE' and d['basis']['start']==TODAY[:8]+'01' and d['nextAmount']==100,'overhauled today: 600 over 6 months = 100 a month from this month')
ok(not any('لم يُحتسب إهلاكه' in i['text'] for i in c('/alerts')['items']),'«needs your attention» does not call land, or the asset overhauled today, behind')
beh=[k for k in c('/assets/verify')['checks'] if k['key']=='behind'][0]
ok(beh['level']=='ok' or all(s_['code']==d['code'] and TODAY==month_end_of(TODAY) for s_ in beh['sample']),'the register\'s check agrees '+str(beh['sample'][:2]))
cl=[i for i in c('/closing')['items'] if i['key']=='depreciation']
ok(cl and cl[0]['level']=='ok','the month-close list: depreciation is up to date with land in the register '+str(cl[:1]))
fr=c('/reports/financial-report'); ok(not any(k.get('key')=='depreciation' for k in fr.get('checks',[])),'the financial report raises no depreciation warning either')
# 5 — the register report shows each asset's next month by its own method, not cost ÷ life.
#     Double declining 10,000 with 1,000 residual over 60 months: 40% of 10,000 = 4,000 in the first year → 333.33 next month (cost ÷ life would say 150)
g=c('/assets',{'name':'شاحنة','acquisitionDate':TODAY[:8]+'01','cost':10000,'salvageValue':1000,'usefulLifeMonths':60,'method':'DDB','payAccountId':BANK})
rows={x['code']:x for x in c('/reports/run/asset.register')['rows']}
ok(float(rows[g['code']]['monthly'])==333.33 and rows[g['code']]['methodAr'] and float(rows[plot['code']]['monthly'])==0 and float(rows[d['code']]['monthly'])==100,'the register report: 333.33 for the declining-balance truck, 0 for land, 100 for the overhauled crane '+str((rows[g['code']]['monthly'],rows[plot['code']]['monthly'],rows[d['code']]['monthly'])))

# 6 — a machine of the factory: its stoppage counts once in the work centre's downtime — also when the order is reopened and closed again
wc=c('/mfg/work-centers',{'name':'خط التعبئة','kind':'LINE','rateHour':30,'overheadHour':0})
eq=c('/maintenance/assets',{'name':'مكينة تعبئة','kind':'EQUIPMENT','workCenterId':wc['id']})
wo=c('/maintenance/orders',{'assetId':eq['id'],'type':'CORRECTIVE','title':'انحشار السير','stopped':True})
down=lambda: [x['minutes'] for x in c(f"/mfg/downtime?workCenterId={wc['id']}")]
c(f"/maintenance/orders/{wo['id']}/complete",{'resolution':'تحرير السير','failureCode':'MECHANICAL','downtimeMinutes':90})
ok(down()==[90],'closing the order records its 90 minutes on the work centre '+str(down()))
c(f"/maintenance/orders/{wo['id']}/reopen",{})
ok(down()==[] and c(f"/maintenance/orders/{wo['id']}")['status']=='IN_PROGRESS','reopening it takes the stoppage back')
c(f"/maintenance/orders/{wo['id']}/complete",{'resolution':'تغيير السير','failureCode':'WEAR','downtimeMinutes':120})
ok(down()==[120],'closing it again records the stoppage once, at its new length '+str(down()))
# a supplier of another establishment is not accepted on an asset bought on credit
other=register('r368x'); sup=call('/partners',{'name':'مورد غريب','isSupplier':True,'kind':'COMPANY','vatNumber':'200000001' if '3200' in B else '300000000000003','street':'طريق الملك فهد','buildingNo':'1234','district':'العليا','city':'الرياض','postalCode':'12211','phone':'0501234567'},tok=other)
refused(404,lambda: c('/assets',{'name':'آلة','acquisitionDate':TODAY,'cost':5000,'usefulLifeMonths':12,'partnerId':sup['id']}),'an asset bought on credit from a supplier of another establishment is refused')
refused(404,lambda: c(f"/assets/{g['id']}/additions",{'date':TODAY,'amount':500,'partnerId':sup['id']}),'and so is an addition')
import lib
print('FAILS', lib.fails); sys.exit(1 if lib.fails else 0)
