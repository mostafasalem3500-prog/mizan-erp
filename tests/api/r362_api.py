"""3.62: the operations board — every section's figures for a period beside the period before it, filtered by the
member's role — and the devices connected to the establishment (sessions of its members, ending one)."""
import sys, os, time, datetime; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import *
import lib
EG='3200' in B; R=0.14 if EG else 0.15
def refused(code, fn, name):
    try: fn(); ok(False,name)
    except E as e: ok(str(code) in str(e)[:3], name+' → '+str(e)[:80])
D=lambda n=0: (datetime.date.today()+datetime.timedelta(days=n)).isoformat(); d=D()
ADDR={'street':'طريق الملك فهد','buildingNo':'1234','district':'العليا','city':'الرياض','postalCode':'12211','phone':'0501234567'}
t=register('r362'); c=lambda *a,**k: call(*a,tok=t,**k)
A=c('/accounts')['rows']; acc={x.get('systemKey'):x for x in A if x.get('systemKey')}
board=lambda who=c,f=None,to=None: who(f'/dashboard/operations?from={f or d}&to={to or d}')
sec=lambda b,k: [s for s in b['sections'] if s['key']==k][0]
kpi=lambda s,k: [x for x in s['kpis'] if x['key']==k][0]

b0=board(); keys0=[s['key'] for s in b0['sections']]; un0=[u['key'] for u in b0['unused']]
ok(all(k in keys0 for k in ['sales','purchases','cash','expenses','inventory','gl']) and all(k in un0 for k in ['pos','resto','mfg','rent','subs','assets','hr']) and b0['failed']==0,f'a new establishment: the core sections are shown, the unused activities are listed apart {keys0} / {un0}')
ok(b0['from']==d and b0['to']==d and b0['prevFrom']==D(-1) and b0['prevTo']==D(-1) and b0['days']==1,'one day is compared with the day before')
ok(all(x['value']==0 for s in b0['sections'] for x in s['kpis']),'and every figure starts at zero')

c('/journals',{'date':D(-40),'memo':'رأس المال','lines':[{'accountId':acc['BANK']['id'],'debit':100000,'credit':0},{'accountId':acc['CAPITAL']['id'],'debit':0,'credit':100000}]})
cu=c('/partners',{'name':'عميل الجملة','isCustomer':True,'kind':'COMPANY','vatNumber':'310122393500003' if not EG else '300000002',**ADDR})
sup=c('/partners',{'name':'المورد الأول','isSupplier':True,'kind':'COMPANY','vatNumber':'300000000000003' if not EG else '200000001',**ADDR})
p=c('/products',{'name':'صنف','sku':'P1','type':'STOCK','salePrice':100,'purchasePrice':50,'taxCode':'S','reorderLevel':95})
def inv(direction,pid,qty,price,date,kind='INVOICE',**k):
    x=c('/invoices',{'direction':direction,'kind':kind,'date':date,'dueDate':k.pop('dueDate',date),'partnerId':pid,'lines':[{'productId':p['id'],'qty':qty,'unitPrice':price,'taxCode':'S'}],**k}); return c(f"/invoices/{x['id']}/post",{})
inv('PURCHASE',sup['id'],100,50,D(-1),supplierRef='S-1',dueDate=D(3))
inv('SALE',cu['id'],4,100,D(-1),dueDate=D(-1))
s1=inv('SALE',cu['id'],10,100,d,dueDate=D(10))
c('/payments',{'direction':'IN','date':d,'partnerId':cu['id'],'amount':300,'accountId':acc['BANK']['id']})
c('/expenses',{'date':d,'accountId':acc['RENT']['id'],'description':'إيجار','amount':200,'taxCode':'S','payAccountId':acc['BANK']['id']})

b=board(); S=sec(b,'sales')
ok(near(kpi(S,'net')['value'],1000) and near(kpi(S,'net')['prev'],400) and near(kpi(S,'net')['changePct'],150) and kpi(S,'docs')['value']==1 and kpi(S,'docs')['prev']==1,'sales: today 1,000 against 400 the day before (+150%), one invoice each day')
late=kpi(S,'late'); ok(near(kpi(S,'receivable')['value'],round(1400*(1+R)-300,2)) and near(late['value'],round(400*(1+R)-300,2)) and late['tone']=='bad',f"receivables {kpi(S,'receivable')['value']}: the receipt settles the oldest invoice first, and what is past its date is flagged ({late['value']})")
ok(S['top']['rows'][0]['label']=='عميل الجملة' and near(S['top']['rows'][0]['value'],1000) and S['to']=='/sales/invoices','the top customers of the period, and the section opens its screen')
Pu=sec(b,'purchases'); ok(near(kpi(Pu,'net')['value'],0) and near(kpi(Pu,'net')['prev'],5000) and near(kpi(Pu,'payable')['value'],round(5000*(1+R),2)) and near(kpi(Pu,'week')['value'],round(5000*(1+R),2)) and kpi(Pu,'week')['tone']=='warn' and kpi(Pu,'late')['value']==0,'purchases: yesterday\'s bill is in the period before; it is owed and falls due within the week')
Ca=sec(b,'cash'); bank=round(100000+300-200*(1+R),2)
ok(near(kpi(Ca,'balance')['value'],bank) and near(kpi(Ca,'in')['value'],300) and near(kpi(Ca,'out')['value'],round(200*(1+R),2)) and near(kpi(Ca,'net')['value'],round(300-200*(1+R),2)),f"cash: balance {kpi(Ca,'balance')['value']}, receipts 300 and payments {round(200*(1+R),2)} today")
ok(near(sum(r['value'] for r in Ca['top']['rows']),bank),'the balances by account add up to the total')
Ex=sec(b,'expenses'); ok(near(kpi(Ex,'total')['value'],200) and kpi(Ex,'count')['value']==1 and Ex['top']['rows'][0]['value']==200,'expenses: one voucher of 200 before VAT, under its account')
In=sec(b,'inventory'); ok(near(kpi(In,'value')['value'],(100-14)*50) and kpi(In,'items')['value']==1 and kpi(In,'low')['value']==1 and kpi(In,'low')['tone']=='warn' and near(kpi(In,'out')['value'],500) and near(kpi(In,'in')['prev'],5000),'stock: 86 units at cost, the item reached its reorder level, today\'s issues at cost 500')
G=sec(b,'gl'); ok(near(kpi(G,'revenue')['value'],1000) and near(kpi(G,'gross')['value'],500) and near(kpi(G,'opex')['value'],200) and near(kpi(G,'net')['value'],300),'the ledger: revenue 1,000, gross profit 500, expenses 200, net 300')
ok(near(kpi(G,'vat')['value'],round((1400-5000-200)*R,2)),f"VAT position to the end of the period {kpi(G,'vat')['value']}")
inc=c(f'/reports/income?from={d}&to={d}'); ok(near(inc['net'],kpi(G,'net')['value']),'net profit equals the income statement of the same period')
bm=board(f=D(-29),to=d); ok(near(kpi(sec(bm,'sales'),'net')['value'],1400) and bm['prevTo']==D(-30) and bm['prevFrom']==D(-59) and bm['days']==30,'thirty days are compared with the thirty before')
ok(near(kpi(sec(bm,'sales'),'returns')['value'],0),'no returns yet')
refused(401,lambda: call('/dashboard/operations'),'the board needs a session')
ok(board(f='2026-13-45',to='x')['from']==d[:8]+'01','a wrong date falls back to the month to date')

# ── by role ──
st=str(time.time_ns()); mail=f'm{st}@t.sa'
m=c('/users',{'email':mail,'fullName':'الموظف','password':'Passw0rd!','role':'HR'})
t2=call('/auth/login',{'email':mail,'password':'Passw0rd!'})['token']; u=lambda *a,**k: call(*a,tok=t2,**k)
setrole=lambda r: c(f"/users/{m['id']}",{'role':r},m='PUT')
bh=board(u); ok(not bh['sections'] and [x['key'] for x in bh['unused']]==['hr'],'the HR officer is shown the people section only (not in use yet)')
setrole('SALES'); bs=board(u); ks=[s['key'] for s in bs['sections']]
ok(ks==['sales','cash','inventory'],f'the salesman sees sales, cash and stock — not purchases or the ledger {ks}')
setrole('STOREKEEPER'); ks=[s['key'] for s in board(u)['sections']]; ok(ks==['purchases','inventory'],f'the storekeeper sees purchases and stock {ks}')
setrole('REVIEWER'); ok(len(board(u)['sections'])==6,'the reviewer sees every section in use')

# ── connected devices ──
dv=c('/network/devices')['devices']
ok(len(dv)==2 and [x for x in dv if x['current']][0]['roleName']=='المالك' and all(x['online'] for x in dv) and all(x['ip'] is not None for x in dv),'the devices screen lists the open sessions of the establishment with role and address')
mine=[x for x in dv if x['current']][0]; other=[x for x in dv if not x['current']][0]
ok(other['user']=='الموظف' and other['roleName']=='مراجع','the member\'s session shows his name and current role')
ok(len(u('/network/devices')['devices'])==2,'whoever reads users sees the list')
refused(403,lambda: u(f"/network/devices/{mine['id']}/end",{}),'ending a session needs the users permission')
refused(400,lambda: c(f"/network/devices/{mine['id']}/end",{}),'one does not end his own session from here')
tb2=register('r362b'); cb=lambda *a,**k: call(*a,tok=tb2,**k)
refused(404,lambda: cb(f"/network/devices/{other['id']}/end",{}),'another establishment cannot end it')
ok(len(cb('/network/devices')['devices'])==1,'nor see it')
ok(c(f"/network/devices/{other['id']}/end",{})['ok'],'the owner ends the member\'s session')
refused(401,lambda: u('/auth/me'),'and the member is signed out at once')
ok(len(c('/network/devices')['devices'])==1,'the list no longer shows it')
# a member who also belongs elsewhere: listed without his address, and his sessions are his own
c('/users',{'email':call('/auth/me',tok=tb2)['user']['email'],'role':'VIEWER'})
o2=[x for x in c('/network/devices')['devices'] if not x['current']]
ok(len(o2)==1 and o2[0]['ip'] is None,'a member with an account elsewhere is listed without his device address')
refused(403,lambda: c(f"/network/devices/{o2[0]['id']}/end",{}),'and his session is not ended from here')
# ── control reports, and reports opened by permission ──
cat=c('/reports/catalog'); ok('control' in [m['key'] for m in cat['modules']] and {'control.users','control.activity','control.sensitive'}<={r['key'] for r in cat['reports']},'the report centre has the control module for the owner')
ru=c('/reports/run/control.users'); me_row=[r for r in ru['rows'] if r['roleName']=='المالك']
ok(len(ru['rows'])==3 and len(me_row)==1 and me_row[0]['state']=='نشط' and me_row[0]['actions30']>0,'users and their roles, with how much each did')
ra=c(f'/reports/run/control.activity?from={D(-1)}&to={d}'); owner=[r for r in ra['rows'] if r['grp']=='مختبر'][0]
ok(owner['created']>=6 and owner['posted']>=3 and owner['total']==owner['created']+owner['updated']+owner['posted']+owner['deleted']+owner['cancelled']+owner['other'],f"activity by user: {owner['created']} added, {owner['posted']} posted, and the columns add up to the total")
re_=c(f'/reports/run/control.activity?from={D(-1)}&to={d}&groupBy=entity'); ok('فاتورة' in [r['grp'] for r in re_['rows']],'and by kind of record, named in Arabic')
rs=c(f'/reports/run/control.sensitive?from={D(-1)}&to={d}'); acts=[(r['actionName'],r['entityName']) for r in rs['rows']]
ok(('إنهاء جلسة','مستخدم') in acts and ('إضافة','مستخدم') in acts,'sensitive operations list the ended session and the users added')
t4=call('/auth/login',{'email':mail,'password':'Passw0rd!'})['token']; u4=lambda *a,**k: call(*a,tok=t4,**k)
setrole('DEPT_HEAD'); cat2=u4('/reports/catalog')
c('/roles',{'name':'محلل مبيعات','perms':['sales.read','reports.read','dashboard.read']}); rk=[x for x in c('/roles')['custom'] if x['name']=='محلل مبيعات'][0]['key']; setrole(rk); cat3=u4('/reports/catalog')
ok('control' not in [m['key'] for m in cat3['modules']] and 'hr' not in [m['key'] for m in cat3['modules']] and not [r for r in cat3['reports'] if r['module'] in ('control','hr')],'a role without the users and HR permissions is not offered their reports')
refused(403,lambda: u4('/reports/run/control.users'),'nor can it run them by address')
refused(403,lambda: u4('/reports/run/hr.headcount'),'the same for an HR report')
setrole('CFO'); ok('hr' in [m['key'] for m in u4('/reports/catalog')['modules']] and 'rows' in u4('/reports/run/hr.headcount'),'the finance manager is offered the HR reports and runs them')
print('FAILS', lib.fails); sys.exit(1 if lib.fails else 0)
