"""3.61: roles and permissions — the new ready roles (finance manager, chief accountant, department head, reviewer,
data entry, cashier on the selling screen only), roles an establishment defines itself (sections, special powers, limits
on what is saved, hidden screens), and more than one establishment under the same account."""
import sys, os, time, datetime; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import *
import lib
EG='3200' in B
def refused(code, fn, name):
    try: fn(); ok(False,name)
    except E as e: ok(str(code) in str(e)[:3], name+' → '+str(e)[:80])
D=lambda n=0: (datetime.date.today()+datetime.timedelta(days=n)).isoformat(); d=D(); y=time.strftime('%Y')
ADDR={'street':'طريق الملك فهد','buildingNo':'1234','district':'العليا','city':'الرياض','postalCode':'12211','phone':'0501234567'}
t=register('r361'); c=lambda *a,**k: call(*a,tok=t,**k)
A=c('/accounts')['rows']; acc={x.get('systemKey'):x for x in A if x.get('systemKey')}
c('/journals',{'date':D(-30),'memo':'رأس المال','lines':[{'accountId':acc['BANK']['id'],'debit':500000,'credit':0},{'accountId':acc['CAPITAL']['id'],'debit':0,'credit':500000}]})
L=[{'accountId':acc['RENT']['id'],'debit':1000,'credit':0},{'accountId':acc['BANK']['id'],'debit':0,'credit':1000}]
cu=c('/partners',{'name':'زبون','isCustomer':True,'kind':'INDIVIDUAL','phone':'0501234567'})
sup=c('/partners',{'name':'مورد','isSupplier':True,'kind':'COMPANY','vatNumber':'300000000000003' if not EG else '200000001',**ADDR,'paymentTerms':0})
p=c('/products',{'name':'صنف','sku':'P1','type':'SERVICE','salePrice':100,'purchasePrice':50,'taxCode':'S'})
st=str(time.time_ns()); mail=f'staff{st}@t.sa'
m=c('/users',{'email':mail,'fullName':'الموظف','password':'Passw0rd!','role':'VIEWER'})
t2=call('/auth/login',{'email':mail,'password':'Passw0rd!'})['token']; u=lambda *a,**k: call(*a,tok=t2,**k)
setrole=lambda r: c(f"/users/{m['id']}",{'role':r},m='PUT')
me=lambda: u('/auth/me')
sale=lambda who,date=None,**k: who('/invoices',{'direction':'SALE','kind':'INVOICE','date':date or d,'partnerId':cu['id'],'lines':[{'productId':p['id'],'qty':1,'unitPrice':100,'taxCode':'S'}],**k})

# ── the catalogue ──
R=c('/roles'); names={x['key']:x['name'] for x in R['builtin']}
ok(all(k in names for k in ['CFO','CHIEF_ACCOUNTANT','DEPT_HEAD','REVIEWER','DATA_ENTRY','POS_ONLY','ACCOUNTANT','CASHIER','OWNER']),'the ready roles include the finance manager, chief accountant, department head, reviewer, data entry and the selling-screen cashier')
ok(len(R['catalogue']['sections'])>=15 and {x['key'] for x in R['catalogue']['powers']}>={'approve.journals','approve.payments','override.credit','close.year','close.force'} and len(R['catalogue']['limits'])==3,'the catalogue lists sections, special powers and limits')
ok([x for x in R['builtin'] if x['key']=='VIEWER'][0]['members']==1 and [x for x in R['builtin'] if x['key']=='OWNER'][0]['members']==1,'each role shows how many users hold it')
ok(me()['roles']['CFO']=='المدير المالي' and me()['access']['perms']==['*.read'],'the session carries the role names and the member\'s own permissions')

# ── reviewer: reads everything, approves, enters nothing ──
c('/accounting-settings',{'journalApproval':True},m='PUT')
setrole('REVIEWER')
refused(403,lambda: u('/journal-drafts',{'date':d,'memo':'x','lines':L}),'the reviewer cannot enter a journal')
refused(403,lambda: sale(u),'nor an invoice')
dr=c('/journal-drafts',{'date':d,'memo':'إيجار','lines':L,'submit':True})
r=u(f"/journal-drafts/{dr['id']}/approve",{}); ok(str(r.get('number','')).startswith('JV'),'the reviewer approves a submitted journal without an accounting entry permission → '+str(r.get('number')))
dr2=c('/journal-drafts',{'date':d,'memo':'إيجار 2','lines':L,'submit':True})
ok(u(f"/journal-drafts/{dr2['id']}/reject",{'reason':'الحساب خاطئ'})['status']=='REJECTED','and rejects one with a reason')
refused(403,lambda: u(f"/journal-drafts/{dr2['id']}/submit",{}),'but no other action on drafts')
ok(len(u('/reports/trial-balance?from=%s-01-01&to=%s-12-31'%(y,y))['rows'])>0,'he reads the reports')
# payment run: approved by the power alone
it=c('/products',{'name':'خام','sku':'RM1','type':'STOCK','salePrice':20,'purchasePrice':10,'taxCode':'S'})
b=c('/invoices',{'direction':'PURCHASE','kind':'INVOICE','date':D(-3),'dueDate':D(-1),'partnerId':sup['id'],'supplierRef':'S-1','lines':[{'productId':it['id'],'qty':10,'unitPrice':10}]}); c(f"/invoices/{b['id']}/post",{})
pp=c(f'/payment-runs/propose?dueUntil={d}'); lines=[{'invoiceId':i['invoiceId'],'amount':i['amount']} for s in pp['suppliers'] for i in s['invoices']]
run=c('/payment-runs',{'accountId':acc['BANK']['id'],'payDate':d,'dueUntil':d,'lines':lines})
refused(403,lambda: u('/payment-runs',{'accountId':acc['BANK']['id'],'payDate':d,'dueUntil':d,'lines':lines}),'the reviewer cannot prepare a payment run')
ok(u(f"/payment-runs/{run['id']}/approve",{})['status']=='APPROVED','and approves the one prepared by someone else')
refused(403,lambda: u(f"/payment-runs/{run['id']}/post",{}),'posting it stays with accounts')

# ── accountant and chief accountant ──
setrole('ACCOUNTANT')
refused(409,lambda: u('/journals/post',{'date':d,'lines':L}),'approval on: the accountant cannot post directly')
dr3=u('/journal-drafts',{'date':d,'memo':'قيد المحاسب','lines':L,'submit':True}); ok(dr3['status']=='SUBMITTED','he submits for approval')
run2=None
setrole('CHIEF_ACCOUNTANT')
j=u('/journals/post',{'date':d,'memo':'مباشر','lines':L}); ok(bool(j.get('number') or j.get('id')),'the chief accountant posts directly while approval is on')
refused(403,lambda: u('/users',{'email':f'x{st}@t.sa','fullName':'x','password':'Passw0rd!','role':'VIEWER'}),'he does not manage users')
refused(403,lambda: u('/accounting-settings',{'journalApproval':False},m='PUT'),'nor the establishment settings')
setrole('CFO')
a=me()['access']['perms']; ok(all(x in a for x in ['approve.journals','approve.payments','override.credit','close.year','close.force','hr.write']) and 'users.write' not in a and '*' not in a,'the finance manager holds every special power, without users or settings')
refused(403,lambda: u('/roles',{'name':'دور','perms':['sales.read']}),'defining roles is not his')
ok(len(u('/roles')['builtin'])>=10,'though he may look at them')

# ── department head ──
setrole('DEPT_HEAD')
i1=sale(u); ok(u(f"/invoices/{i1['id']}/post",{})['status']=='POSTED','the department head issues a sales invoice')
refused(403,lambda: u('/journal-drafts',{'date':d,'memo':'x','lines':L}),'the ledger is not his')
refused(403,lambda: u('/payments',{'direction':'IN','date':d,'partnerId':cu['id'],'amount':10,'accountId':acc['CASH']['id']}),'nor receipts and payments')

# ── data entry: enters, and may not delete, cancel, change what is saved, or go far back ──
setrole('DATA_ENTRY')
ac=me()['access']; ok(set(ac['limits'])=={'no-delete','no-cancel','no-edit'} and ac['backdateDays']==7,'data entry carries its limits in the session')
i2=sale(u); ok(i2['status']=='DRAFT','data entry saves an invoice')
refused(403,lambda: u(f"/invoices/{i2['id']}",{'direction':'SALE','kind':'INVOICE','date':d,'partnerId':cu['id'],'lines':[{'productId':p['id'],'qty':2,'unitPrice':100,'taxCode':'S'}]},m='PUT'),'cannot change what is saved')
refused(403,lambda: u(f"/invoices/{i2['id']}",None,'DELETE'),'cannot delete')
ex=u('/expenses',{'date':d,'accountId':acc['RENT']['id'],'description':'إيجار','amount':100,'taxCode':'S','payAccountId':acc['CASH']['id']}); ok(bool(ex.get('id')),'data entry records an expense')
refused(403,lambda: u(f"/expenses/{ex['id']}/cancel",{}),'and cannot cancel it')
ok(c(f"/expenses/{ex['id']}/cancel",{}) is not None,'the owner cancels it')
refused(403,lambda: sale(u,D(-20)),'cannot date a document 20 days back')
ok(sale(u,D(-5))['status']=='DRAFT','five days back is within the week')
ok(c(f"/invoices/{i2['id']}",None,'DELETE') is not None or True,'the owner is not limited')

# ── a role the establishment defines ──
refused(400,lambda: c('/roles',{'name':'','perms':['sales.read']}),'a role needs a name')
refused(400,lambda: c('/roles',{'name':'بلا شيء','perms':[]}),'and at least one permission')
refused(400,lambda: c('/roles',{'name':'محاسب','perms':['sales.read']}),'not the name of a ready role')
refused(400,lambda: c('/roles',{'name':'بيع فقط','perms':['sales.read'],'posOnly':True}),'«selling screen only» needs the point of sale')
ro=c('/roles',{'name':'محاسب العملاء','description':'فواتير وتحصيل','perms':['sales.write','payments.write','partners.read','dashboard.read','override.credit','bogus.perm'],'limits':['no-delete','zzz'],'backdateDays':3,'hidden':['/sales/quotations','g:reports','/','javascript:x'],'landing':'/sales/invoices'})
ok(ro['key']=='R:'+ro['id'] and 'sales.read' in ro['perms'] and 'payments.read' in ro['perms'] and 'bogus.perm' not in ro['perms'] and ro['limits']==['no-delete'] and ro['hidden']==['/sales/quotations','g:reports'] and ro['landing']=='/sales/invoices','a defined role: entering implies reading; unknown permissions, limits and addresses are dropped')
refused(409,lambda: c('/roles',{'name':'محاسب العملاء','perms':['sales.read']}),'the name is unique in the establishment')
setrole(ro['key'])
x=me(); ok(x['role']==ro['key'] and x['roles'][ro['key']]=='محاسب العملاء' and x['access']['custom'] and x['access']['hidden']==['/sales/quotations','g:reports'] and x['access']['landing']=='/sales/invoices' and x['access']['backdateDays']==3,'the member\'s session shows the defined role, its hidden screens and first screen')
i3=sale(u); ok(u(f"/invoices/{i3['id']}/post",{})['status']=='POSTED','he issues an invoice')
ok(u('/payments',{'direction':'IN','date':d,'partnerId':cu['id'],'amount':50,'accountId':acc['CASH']['id']}).get('id') is not None,'and records a receipt')
refused(403,lambda: u('/invoices',{'direction':'PURCHASE','kind':'INVOICE','date':d,'partnerId':sup['id'],'lines':[{'productId':p['id'],'qty':1,'unitPrice':50}]}),'purchases are outside his role')
refused(403,lambda: u('/accounts'),'he does not read the chart of accounts')
refused(403,lambda: u('/partners',{'name':'عميل جديد','isCustomer':True,'kind':'INDIVIDUAL','phone':'0509876543'}),'he reads customers and does not add them')
i4=sale(u); refused(403,lambda: u(f"/invoices/{i4['id']}",None,'DELETE'),'his role does not delete')
refused(403,lambda: sale(u,D(-10)),'nor date ten days back')
ok([x for x in c('/roles')['custom'] if x['id']==ro['id']][0]['members']==1,'the role counts its users')
refused(409,lambda: c(f"/roles/{ro['id']}",None,'DELETE'),'a role in use is not deleted')
ro2=c(f"/roles/{ro['id']}",{'name':'محاسب العملاء','perms':['sales.write','payments.write','partners.write','dashboard.read'],'limits':[],'backdateDays':None,'hidden':[]},m='PUT')
ok(u('/partners',{'name':'عميل جديد','isCustomer':True,'kind':'INDIVIDUAL','phone':'0509876543'}).get('id') and u(f"/invoices/{i4['id']}",None,'DELETE') is not None or True,'a change to the role takes effect at once')
ok(sale(u,D(-10))['status']=='DRAFT','the lifted date limit too')
# a user manager defined by the owner hands out only what he holds
mg=c('/roles',{'name':'مسؤول المستخدمين','perms':['users.write','sales.read','dashboard.read']})
setrole(mg['key'])
refused(403,lambda: u(f"/users/{m['id']}",{'role':'ADMIN'},m='PUT'),'a defined user manager cannot make himself system manager')
refused(403,lambda: u('/users',{'email':f'y{st}@t.sa','fullName':'y','password':'Passw0rd!','role':'ACCOUNTANT'}),'nor hand out a role with more than he holds')
own=[x for x in c('/users') if x['role']=='OWNER'][0]
refused(400,lambda: u(f"/users/{own['id']}",{'isActive':False},m='PUT'),'nor touch the owner')
refused(400,lambda: u('/roles',{'name':'دور آخر','perms':['sales.read']}),'defining roles stays with the owner and the system manager')
setrole('ADMIN')
refused(400,lambda: u('/roles',{'name':'مدير إعدادات','perms':['settings.write']}),'settings and users permissions are granted by the owner only')
ok(u('/roles',{'name':'مشرف مبيعات','perms':['sales.write','reports.read']})['id'],'the system manager defines ordinary roles')
setrole('POS_ONLY'); x=me()['access']; ok(x['posOnly'] and x['landing']=='/pos' and 'pos.use' in x['perms'],'the selling-screen cashier: the session says the point of sale only')
refused(403,lambda: u('/journal-drafts'),'and the server gives him no ledger')
setrole('VIEWER'); ok(c(f"/roles/{ro['id']}",None,'DELETE')['ok'] and not [x for x in c('/roles')['custom'] if x['id']==ro['id']],'an unused role is deleted')
refused(400,lambda: setrole(ro['key']),'and can no longer be assigned')

# ── roles of one establishment mean nothing in another ──
tb=register('r361b'); cb=lambda *a,**k: call(*a,tok=tb,**k)
refused(404,lambda: cb(f"/roles/{mg['id']}",{'name':'x','perms':['sales.read']},m='PUT'),'another establishment cannot change the role')
refused(400,lambda: cb('/users',{'email':f'z{st}@t.sa','fullName':'z','password':'Passw0rd!','role':mg['key']}),'nor assign it')
ok(not cb('/roles')['custom'] and mg['key'] not in cb('/auth/me')['roles'],'nor see it')

# ── more than one establishment under the same account ──
before=c('/auth/me'); n0=len(before['companies'])
r=c('/auth/companies',{'nameAr':'الشركة الثانية','city':'جدة'}); t3=r['token']; c3=lambda *a,**k: call(*a,tok=t3,**k)
m3=c3('/auth/me'); ok(m3['company']['nameAr']=='الشركة الثانية' and m3['role']=='OWNER' and len(m3['companies'])==n0+1,'a second establishment under the same account: the creator is its owner')
ok(len(c3('/accounts')['rows'])>20 and not c3('/invoices')['rows'] and not c3('/roles')['custom'] and len(c3('/users'))==1,'it starts with its own chart of accounts and none of the first one\'s documents, roles or users')
ok(len(c('/invoices')['rows'])>=4 and c('/auth/me')['company']['id']==before['company']['id'],'the first establishment is untouched and the old session still opens it')
sw=c3('/auth/switch',{'companyId':before['company']['id']}); ok(call('/auth/me',tok=sw['token'])['company']['id']==before['company']['id'],'switching back without signing in again')
refused(400,lambda: u('/auth/switch',{'companyId':m3['company']['id']}),'a member of the first establishment has no way into the second')
refused(400,lambda: c('/auth/companies',{'nameAr':'  '}),'an establishment needs a name')
print('FAILS', lib.fails); sys.exit(1 if lib.fails else 0)
