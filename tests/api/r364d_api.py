"""3.64 (3.65: four of them, two on commission plans): the demo data carries sales representatives with their customers and sales, last month's commission of
the first settled and paid — and purging the demo removes them cleanly, even after a visitor settled another commission."""
import sys, os, time, datetime; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import *
import lib
t=register('r364d'); c=lambda *a,**k: call(*a,tok=t,**k)
def load():
    c('/demo/load',{})
    for _ in range(300):
        s=c('/demo/status')
        if s.get('demoLoaded') and not (s.get('demoJob') or {}).get('running'): return
        time.sleep(1.5)
    raise SystemExit('demo did not load')
load()
d=datetime.date.today(); m0=d.replace(day=1); pe=m0-datetime.timedelta(days=1); ps=pe.replace(day=1)
reps=c('/sales-reps'); ok(len(reps)==4 and all(r['customers']>0 and r['docs']>0 for r in reps),f"four sample representatives, each with customers and documents ({[(r['name'],r['customers'],r['docs']) for r in reps]})")
bd=c(f'/commissions?from={ps}&to={pe}'); a=[r for r in bd['rows'] if r['name']=='فهد العتيبي'][0]
ok(a['net']>0 and a['settled'] and bd['payable']['match'] and len(bd['runs'])==1 and bd['runs'][0]['status']=='PAID' and near(bd['runs'][0]['amount'],round(a['net']*0.02,2)),f"last month's commission of the first is settled and paid: 2% of {a['net']} = {bd['runs'][0]['amount']}")
st=c(f"/sales-reps/{reps[0]['id']}/statement?from={ps}&to={d}"); ok(len(st['invoices'])>0 and st['totals']['net']>0,'his statement lists his sales')
pl=c('/commission-plans')['plans']; by={r['name']:r for r in reps}
ok(len(pl)==2 and all(p['reps']==1 for p in pl) and by['ماجد الحربي']['planName'] and by['نورة الدوسري']['planName'] and not by['فهد العتيبي']['planName'],f"two sample plans, one representative on each ({[p['name'] for p in pl]})")
sm=c(f"/sales-reps/{by['ماجد الحربي']['id']}/statement?from={ps}&to={pe}"); sn=c(f"/sales-reps/{by['نورة الدوسري']['id']}/statement?from={ps}&to={pe}")
ok(len(sm['calc']['lines'])==2 and sm['calc']['lines'][0]['method']=='TIER_MARGINAL' and sm['target']['amount']>0 and near(sm['commission']['amount'],min(15000,sm['calc']['gross'])) and sn['calc']['lines'][0]['method']=='TIER_FIXED' and sn['units']>0 and sn['commission']['amount']>0,f"their statements show the computation: bands {sm['commission']['amount']} on {sm['totals']['net']} · by units {sn['commission']['amount']} on {sn['units']} units")
ok(c('/reports/integrity')['ok'],'the demo books tie with the commission in them')
# a visitor settles the second representative's commission for this month, then the demo is purged
b=[r for r in c(f'/commissions?from={m0}&to={d}')['rows'] if r['name']=='سارة القحطاني']
if b and b[0]['commission']>0: c(f"/sales-reps/{b[0]['id']}/settle",{'from':str(m0),'to':str(d)})
c('/demo/purge',{})
ok(c('/sales-reps')==[] and c('/commission-plans')['plans']==[] and c(f'/commissions?from={ps}&to={d}')['runs']==[] and c(f'/commissions?from={ps}&to={d}')['payable']['match'],'purging the demo removes the representatives, their settlements and the journals behind them')
tb=c(f'/reports/trial-balance?from=2000-01-01&to={d}'); ok(near(sum(float(x['closingDr']) for x in tb['rows']),sum(float(x['closingCr']) for x in tb['rows'])) and c('/reports/integrity')['ok'],'and the books still tie')
load(); ok(len(c('/sales-reps'))==4 and len(c('/commission-plans')['plans'])==2,'loading the demo again brings them and their plans back')
print('FAILS', lib.fails); sys.exit(1 if lib.fails else 0)
