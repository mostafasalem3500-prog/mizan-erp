"""3.72: the share of local workers on the HR dashboard — Saudization by head and weighted (a Saudi below the wage the
establishment sets counts as half) against its target, with the Saudis still needed; in Egypt the share of foreign
workers against a ceiling (10% by default) — its settings, and the alert when the share is off.
Every expected figure is computed by hand beside it."""
import sys, os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import *
import lib
EG='3200' in B
def refused(code, fn, name):
    try: fn(); ok(False,name)
    except E as e: ok(str(code) in str(e)[:3], name+' → '+str(e)[:100])
t=register('r372'); c=lambda *a,**k: call(*a,tok=t,**k)
LOCAL='EGYPTIAN' if EG else 'SAUDI'
def emp(name, nat, basic): return c('/employees',{'name':name,'nationality':nat,'hireDate':'2025-01-01','basic':basic,'housing':0,'transport':0,'otherAllow':0,'gosi':False})
for i in range(6): emp(f'محلي {i}', LOCAL, 6000 if i < 4 else 3500)   # six locals: four paid 6,000, two paid 3,500
for i in range(4): emp(f'وافد {i}', 'FOREIGN' if EG else 'NON_SAUDI', 3000)                    # four foreign workers
d=c('/hr/dashboard'); N=d['nationalization']
if EG:
    # 4 foreign of 10 = 40% against the default ceiling 10%
    ok(N['mode']=='EG' and N['total']==10 and N['foreign']==4 and N['foreignPct']==40 and N['cap']==10 and N['status']=='warn','Egypt: 4 foreign workers of 10 = 40%, above the 10% ceiling')
    al=[a for a in c('/alerts')['items'] if 'العمالة الأجنبية' in a.get('text','')]
    ok(al and '40' in al[0]['text'],'an alert says the foreign share is above the ceiling')
    s=c('/hr/settings',{'foreignCap':45},m='PUT'); ok(s['foreignCap']==45,'the ceiling is set to 45%')
    N=c('/hr/dashboard')['nationalization']; ok(N['status']=='ok' and not [a for a in c('/alerts')['items'] if 'العمالة الأجنبية' in a.get('text','')],'under a 45% ceiling: no alert')
else:
    # by head: 6 Saudis of 10 = 60%; no target yet → no alert
    ok(N['mode']=='SA' and N['local']==6 and N['foreign']==4 and N['localPct']==60 and N['weightedPct']==60 and N['target'] is None and N['status']=='ok','Saudization by head: 6 of 10 = 60%; no target set')
    s=c('/hr/settings',{'localTarget':70,'halfBelowWage':4000},m='PUT')
    ok(s['localTarget']==70 and s['halfBelowWage']==4000 and s['requireApproval'] is False,'a 70% target, and a Saudi paid below 4,000 counting as half (the payroll approval setting untouched)')
    N=c('/hr/dashboard')['nationalization']
    # weighted: 4 + 2 × ½ = 5 of 10 = 50% → below 70%. Saudis needed x: (5 + x) / (10 + x) ≥ 0.7 → x ≥ (7 − 5) / 0.3 = 6.67 → 7
    ok(N['halves']==2 and N['weighted']==5 and N['weightedPct']==50 and N['status']=='warn' and N['needed']==7,'weighted: 4 + 2 × ½ = 5 of 10 = 50%, below the 70% target — 7 more Saudis needed')
    al=[a for a in c('/alerts')['items'] if 'التوطين' in a.get('text','')]
    ok(al and '50' in al[0]['text'] and '70' in al[0]['text'],'an alert: Saudization 50% below the 70% target')
    s=c('/hr/settings',{'requireApproval':True},m='PUT'); ok(s['requireApproval'] is True and s['localTarget']==70,'turning on payroll approval keeps the target')
    c('/hr/settings',{'localTarget':None,'halfBelowWage':None,'requireApproval':False},m='PUT')
    N=c('/hr/dashboard')['nationalization']; ok(N['target'] is None and N['weightedPct']==60,'cleared: back to the head count, no target')
a=c('/ai/chat',{'text':'ما نسبة العمالة الأجنبية؟' if EG else 'ما نسبة التوطين؟'})['view'][-1]['text']
ok(('العمالة الأجنبية 40%' in a) if EG else ('التوطين 60%' in a),'the assistant answers with the share')
refused(400,lambda: c('/hr/settings',{'localTarget':150},m='PUT'),'a percentage above 100')
ok(d['headcount']['active']==10,'the head count on the dashboard')
print('FAILS', lib.fails); sys.exit(1 if lib.fails else 0)
