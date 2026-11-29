"""3.63: one-use links (invitation, forgotten password), approval limits by amount, and sales representatives with
their statement, commission, settlement and payment."""
import sys, os, time, datetime; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import *
import lib
EG='3200' in B; R=0.14 if EG else 0.15
def refused(code, fn, name):
    try: fn(); ok(False,name)
    except E as e: ok(str(code) in str(e)[:3], name+' → '+str(e)[:90])
D=lambda n=0: (datetime.date.today()+datetime.timedelta(days=n)).isoformat(); d=D()
ADDR={'street':'طريق الملك فهد','buildingNo':'1234','district':'العليا','city':'الرياض','postalCode':'12211','phone':'0501234567'}
t=register('r363'); c=lambda *a,**k: call(*a,tok=t,**k)
A=c('/accounts')['rows']; acc={x.get('systemKey'):x for x in A if x.get('systemKey')}
c('/journals',{'date':D(-30),'memo':'رأس المال','lines':[{'accountId':acc['BANK']['id'],'debit':500000,'credit':0},{'accountId':acc['CAPITAL']['id'],'debit':0,'credit':500000}]})
cu=c('/partners',{'name':'عميل الجملة','isCustomer':True,'kind':'INDIVIDUAL','phone':'0501234567'})
cu2=c('/partners',{'name':'عميل ثانٍ','isCustomer':True,'kind':'INDIVIDUAL','phone':'0501234568'})
sup=c('/partners',{'name':'مورد','isSupplier':True,'kind':'COMPANY','vatNumber':'300000000000003' if not EG else '200000001',**ADDR})
p=c('/products',{'name':'خدمة','sku':'SV1','type':'SERVICE','salePrice':100,'purchasePrice':0,'taxCode':'S'})
st=str(time.time_ns()); mu=f'acc{st}@t.sa'; mv=f'rep{st}@t.sa'
login=lambda mail,pw: call('/auth/login',{'email':mail,'password':pw})['token']
sale=lambda who,qty,partner=None,date=None,**k: who('/invoices',{'direction':'SALE','kind':'INVOICE','date':date or d,'partnerId':(partner or cu)['id'],'lines':[{'productId':p['id'],'qty':qty,'unitPrice':100,'taxCode':'S'}],**k})
def bal(key):
    aid=[x['id'] for x in c('/accounts')['rows'] if x.get('systemKey')==key]
    r=[x for x in c(f'/reports/trial-balance?from=2000-01-01&to={d}')['rows'] if aid and x['id']==aid[0]]
    return round(float(r[0]['closingDr'])-float(r[0]['closingCr']),2) if r else 0.0

# ── invitation: a user added without a password sets his own ──
m=c('/users',{'email':mu,'fullName':'المحاسب','role':'ACCOUNTANT'})
ok('/reset/' in (m.get('inviteLink') or '') and m['mailed'] is False,'a user added without a password gets an invitation link (mail is off here, so it is shown to the owner)')
tok=m['inviteLink'].split('/reset/')[1]
info=call('/auth/reset/'+tok); ok(info['valid'] and info['kind']=='INVITE' and '•' in info['email'] and info['fullName']=='المحاسب' and 'r363' in info['companyName'],'the link\'s page says whose it is and for which establishment, with the address masked')
refused(401,lambda: login(mu,'Passw0rd!'),'until then no password opens the account')
refused(400,lambda: call('/auth/reset',{'token':tok,'password':'short1'}),'a short password is refused')
refused(400,lambda: call('/auth/reset',{'token':tok,'password':'onlyletters'}),'so is one without digits')
r=call('/auth/reset',{'token':tok,'password':'Passw0rd!'}); ok(r['ok'] and r['kind']=='INVITE' and r['email']==mu,'he chooses his password')
tu=login(mu,'Passw0rd!'); u=lambda *a,**k: call(*a,tok=tu,**k); ok(u('/auth/me')['role']=='ACCOUNTANT','and signs in')
refused(400,lambda: call('/auth/reset',{'token':tok,'password':'Another1x'}),'the link works once')
ok(call('/auth/reset/'+tok)['valid'] is False and call('/auth/reset/'+'0'*64)['valid'] is False and call('/auth/reset/zz')['valid'] is False,'a spent, unknown or malformed link is reported invalid')
# ── a new password by a link from the owner ──
refused(403,lambda: u(f"/users/{m['id']}/password-link",{}),'an accountant cannot issue password links')
pl=c(f"/users/{m['id']}/password-link",{}); ok('/reset/' in pl['link'] and pl['mailed'] is False and pl['hours']==24,'the owner issues a password link for a user of his establishment')
tok2=pl['link'].split('/reset/')[1]; ok(call('/auth/reset/'+tok2)['kind']=='RESET','a reset link')
call('/auth/reset',{'token':tok2,'password':'NewPass99'})
refused(401,lambda: u('/auth/me'),'using it signs every device out')
refused(401,lambda: login(mu,'Passw0rd!'),'the old password no longer works')
tu=login(mu,'NewPass99'); ok(u('/auth/me')['user']['email']==mu,'the new one does')
pl2=c(f"/users/{m['id']}/password-link",{}); pl3=c(f"/users/{m['id']}/password-link",{})
ok(call('/auth/reset/'+pl2['link'].split('/reset/')[1])['valid'] is False and call('/auth/reset/'+pl3['link'].split('/reset/')[1])['valid'],'a newer link cancels the one before it')
f1=call('/auth/forgot',{'email':mu}); f2=call('/auth/forgot',{'email':'nobody'+st+'@t.sa'})
ok(f1==f2 and f1['ok'] and f1['mail'] is False,'«forgot my password» answers the same for a known and an unknown address')
refused(400,lambda: call('/auth/forgot',{'email':'not-an-email'}),'and asks for a real address')
tb=register('r363b'); other=call('/auth/me',tok=tb)['user']['email']
c('/users',{'email':other,'role':'VIEWER'}); guest=[x for x in c('/users') if x['email']==other][0]
refused(409,lambda: c(f"/users/{guest['id']}/password-link",{}),'for someone with an account elsewhere the link only goes to his own mail (off here), never to the owner')
ok(call('/auth/me',tok=tb)['user']['email']==other,'and his account is untouched')
c(f"/users/{guest['id']}",None,'DELETE')

# ── approval limits by amount ──
refused(403,lambda: u(f"/users/{m['id']}",{'amountLimits':{'sales':99999}},m='PUT'),'a member cannot set limits')
c(f"/users/{m['id']}",{'amountLimits':{'sales':1000,'purchases':2000,'expenses':500,'payments':300}},m='PUT')
ok(u('/auth/me')['access']['amountLimits']=={'sales':1000,'purchases':2000,'expenses':500,'payments':300} and [x for x in c('/users') if x['id']==m['id']][0]['amountLimits']['sales']==1000,'the owner sets what an accountant may post on his own')
own=[x for x in c('/users') if x['role']=='OWNER'][0]
refused(400,lambda: c(f"/users/{own['id']}",{'amountLimits':{'sales':5}},m='PUT'),'the owner has no limit')
refused(400,lambda: c(f"/users/{m['id']}",{'amountLimits':{'sales':-5}},m='PUT'),'a limit is a positive number')
s1=sale(u,5); ok(u(f"/invoices/{s1['id']}/post",{})['status']=='POSTED',f'a sale of {round(500*(1+R),2)} is within the limit and posts')
s2=sale(u,20); tot=round(2000*(1+R),2)
try: u(f"/invoices/{s2['id']}/post",{}); ok(False,'above limit')
except E as e: ok('409' in str(e)[:3] and 'APPROVAL_LIMIT' in str(e),'a sale above the limit is refused with the reason → '+str(e)[20:110])
g=u(f"/invoices/{s2['id']}/post",{'requestApproval':True}); rq=g['request']
ok(g['pendingApproval'] and rq['status']=='PENDING' and near(rq['amount'],tot) and rq['kind']=='SALE' and s2['number'] in rq['label'] and rq['mine'] and not rq['canDecide'],'sent for approval instead: the request carries the document and its amount')
ok(u(f"/invoices/{s2['id']}")['status']=='DRAFT','the document stays a draft')
refused(409,lambda: u(f"/invoices/{s2['id']}/post",{'requestApproval':True}),'it is not sent twice')
refused(403,lambda: u(f"/approvals/{rq['id']}/approve",{}),'whoever sent it does not approve it')
v=c('/users',{'email':mv,'fullName':'المراجع','password':'Passw0rd!','role':'REVIEWER'}); tv=login(mv,'Passw0rd!'); w=lambda *a,**k: call(*a,tok=tv,**k)
c(f"/users/{v['id']}",{'amountLimits':{'sales':1500}},m='PUT')
lv=w('/approvals'); ok(lv['approver'] and lv['pending']==1 and lv['toDecide']==0 and not lv['rows'][0]['canDecide'],'a reviewer sees it, but it is above his own limit')
refused(403,lambda: w(f"/approvals/{rq['id']}/approve",{}),'so he cannot approve it')
al=c('/alerts'); ok(any(a.get('to')=='/approvals' for a in al['items']) and not any(a.get('to')=='/approvals' for a in u('/alerts')['items']),'the owner is told a document waits for him; the sender is not')
ap=c(f"/approvals/{rq['id']}/approve",{}); posted=c(f"/invoices/{s2['id']}")
ok(ap['status']=='APPROVED' and ap['result']['number']==posted['number'] and posted['status']=='POSTED' and posted['createdBy']=='المحاسب','the owner approves: the invoice posts, still in the name of whoever entered it')
refused(409,lambda: c(f"/approvals/{rq['id']}/approve",{}),'a decided request is closed')
# expenses
EX=lambda who,amt,**k: who('/expenses',{'date':d,'accountId':acc['RENT']['id'],'description':'إيجار المعرض','amount':amt,'taxCode':'S','payAccountId':acc['BANK']['id'],**k})
ok(bool(EX(u,400).get('id')),'an expense of 400 is within the limit')
n0=len(c('/expenses'))
refused(409,lambda: EX(u,800),'an expense of 800 is above it')
ge=EX(u,800,requestApproval=True); ok(ge['pendingApproval'] and ge['request']['kind']=='EXPENSE' and 'إيجار المعرض' in ge['request']['label'] and len(c('/expenses'))==n0,'sent for approval: nothing is recorded yet')
refused(400,lambda: c(f"/approvals/{ge['request']['id']}/reject",{}),'a rejection needs its reason')
rj=c(f"/approvals/{ge['request']['id']}/reject",{'note':'خارج الموازنة'}); ok(rj['status']=='REJECTED' and rj['note']=='خارج الموازنة' and len(c('/expenses'))==n0,'rejected with the reason, and no expense exists')
ge2=EX(u,700,requestApproval=True); w2=w(f"/approvals/{ge2['request']['id']}/approve",{})
ok(w2['status']=='APPROVED' and w2['result']['type']=='expense' and len(c('/expenses'))==n0+1 and [x for x in c('/expenses') if x['number']==w2['result']['number']][0]['createdBy']=='المحاسب','the reviewer (no limit on expenses) approves another: it is recorded now')
# payments
b=c('/invoices',{'direction':'PURCHASE','kind':'INVOICE','date':D(-2),'partnerId':sup['id'],'supplierRef':'S-1','lines':[{'productId':p['id'],'qty':10,'unitPrice':100,'taxCode':'S'}]}); c(f"/invoices/{b['id']}/post",{})
PAY=lambda who,amt,**k: who('/payments',{'direction':'OUT','date':d,'partnerId':sup['id'],'amount':amt,'accountId':acc['BANK']['id'],**k})
refused(409,lambda: PAY(u,500),'a payment of 500 is above the accountant\'s limit of 300')
gp=PAY(u,500,requestApproval=True); ok(gp['pendingApproval'] and gp['request']['kind']=='PAYMENT','sent for approval')
ok(u(f"/approvals/{gp['request']['id']}/cancel",{})['status']=='CANCELLED','its sender withdraws it')
refused(409,lambda: c(f"/approvals/{gp['request']['id']}/approve",{}),'a withdrawn request cannot be approved')
ok(bool(PAY(u,250).get('id')) and bool(u('/payments',{'direction':'IN','date':d,'partnerId':cu['id'],'amount':5000,'accountId':acc['BANK']['id']}).get('id')),'a payment within the limit goes through, and receipts have no limit')
pb=c('/invoices',{'direction':'PURCHASE','kind':'INVOICE','date':d,'partnerId':sup['id'],'supplierRef':'S-2','lines':[{'productId':p['id'],'qty':30,'unitPrice':100,'taxCode':'S'}]})
gb=u(f"/invoices/{pb['id']}/post",{'requestApproval':True}); ok(gb['pendingApproval'] and gb['request']['kind']=='PURCHASE','a purchase above its limit waits too')
ok(c(f"/invoices/{pb['id']}/post",{})['status']=='POSTED' and [x for x in c('/approvals')['rows'] if x['id']==gb['request']['id']][0]['status']=='APPROVED','when the owner posts the draft himself the request is settled')
mine=u('/approvals'); ok(not mine['approver'] and all(x['mine'] for x in mine['rows']) and len(mine['rows'])==5,'a member sees his own requests and their outcome')
ok(c('/reports/integrity')['ok'],'the books still tie')

# ── sales representatives ──
c(f"/users/{v['id']}",{'role':'SALES','amountLimits':{}},m='PUT')
ra=c('/sales-reps',{'name':'أحمد المندوب','code':'R1','commissionPct':5,'basis':'SALES','targetMonthly':30000,'userId':v['userId']})
rb=c('/sales-reps',{'name':'خالد المندوب','commissionPct':10,'basis':'COLLECTED'})
refused(409,lambda: c('/sales-reps',{'name':'أحمد المندوب'}),'the name is unique')
refused(409,lambda: c('/sales-reps',{'name':'ثالث','userId':v['userId']}),'a user is linked to one representative')
refused(400,lambda: c('/sales-reps',{'name':'x','commissionPct':150}),'the rate is a percentage')
refused(403,lambda: w('/sales-reps',{'name':'y'}),'a salesman does not define representatives')
ok(c('/sales-reps/assign',{'repId':rb['id'],'partnerIds':[cu2['id']]})['updated']==1 and c(f"/partners/{cu2['id']}")['salesRepId']==rb['id'],'a customer is given to a representative')
i1=sale(c,10,cu2); ok(i1['salesRepId']==rb['id'] and i1['salesperson']=='خالد المندوب','his sales documents carry that representative')
i1=c(f"/invoices/{i1['id']}/post",{})
i2=sale(w,4); ok(i2['salesRepId']==ra['id'] and i2['salesperson']=='أحمد المندوب','a user who is a representative sells in his own name')
w(f"/invoices/{i2['id']}/post",{})
i3=sale(c,6,cu,salesRepId=ra['id']); c(f"/invoices/{i3['id']}/post",{})
i4=sale(c,3,cu2,salesRepId=None); ok(i4['salesRepId'] is None and not i4['salesperson'],'and one can be issued with no representative')
refused(400,lambda: sale(c,1,cu,salesRepId='00000000-0000-0000-0000-000000000000'),'an unknown representative is refused')
me_=w('/auth/me'); ok(me_['salesRep']['id']==ra['id'],'the session knows the user is a representative')
sa=w(f'/sales-reps/me?from={d}&to={d}')
ok(near(sa['totals']['net'],1000) and sa['totals']['invoices']==2 and sa['commission']['basis']=='SALES' and near(sa['commission']['amount'],50) and near(sa['totals']['due'],round(1000*(1+R),2)),f"the representative's own account: sales 1,000 in two invoices, commission 5% = 50, still to collect {sa['totals']['due']}")
ok(near(sa['target']['amount'],1000) and near(sa['target']['achievedPct'],100),'against a monthly target of 30,000 a day\'s share is 1,000 — reached')
refused(403,lambda: w(f"/sales-reps/{rb['id']}/statement"),'he does not read another representative\'s account')
lst=w('/sales-reps'); ok(len(lst)==2 and 'commissionPct' not in lst[0],'and the list gives him names only')
sb=c(f"/sales-reps/{rb['id']}/statement?from={d}&to={d}"); ok(near(sb['totals']['net'],1000) and near(sb['totals']['collected'],0) and near(sb['commission']['amount'],0),'on the «collected» basis nothing is due before the customer pays')
c('/payments',{'direction':'IN','date':d,'partnerId':cu2['id'],'amount':round(600*(1+R),2),'accountId':acc['BANK']['id'],'allocations':[{'invoiceId':i1['id'],'amount':round(600*(1+R),2)}]})
sb=c(f"/sales-reps/{rb['id']}/statement?from={d}&to={d}")
ok(near(sb['totals']['collected'],600) and near(sb['commission']['base'],600) and near(sb['commission']['amount'],60) and len(sb['receipts'])==1 and near(sb['receipts'][0]['beforeVat'],600),'after a receipt of 600 + VAT: collected 600 before VAT, commission 10% = 60')
bd=c(f'/commissions?from={d}&to={d}'); rows={r['name']:r for r in bd['rows']}
ok(near(rows['أحمد المندوب']['commission'],50) and near(rows['خالد المندوب']['commission'],60) and near(bd['totals']['commission'],110) and bd['unassigned']['invoices']>=2,'the commissions table: each representative, the total, and the sales no one carries')
# settlement and payment
refused(403,lambda: w(f"/sales-reps/{ra['id']}/settle",{'from':d,'to':d}),'a salesman does not settle commissions')
run=c(f"/sales-reps/{ra['id']}/settle",{'from':d,'to':d})
ok(run['number'].startswith('COM') and near(run['amount'],50) and run['status']=='POSTED' and near(bal('SALES_COMMISSION'),50) and near(bal('COMMISSION_PAYABLE'),-50),f"settling posts Dr sales commissions 50 / Cr commissions payable 50 ({run['number']})")
refused(409,lambda: c(f"/sales-reps/{ra['id']}/settle",{'from':D(-3),'to':d}),'a period already settled is not settled again')
ok(w(f'/sales-reps/me?from={d}&to={d}')['commission']['settled'] and c(f'/commissions?from={d}&to={d}')['payable']['match'],'his account shows it settled, and the ledger agrees with what is owed')
refused(409,lambda: c(f"/journals/{run['entryId']}/reverse",{'date':d}),'the settlement journal is not reversed by hand')
bank0=bal('BANK'); pd=c(f"/commissions/{run['id']}/pay",{'accountId':acc['BANK']['id'],'date':d})
ok(pd['status']=='PAID' and near(bal('COMMISSION_PAYABLE'),0) and near(bal('BANK'),bank0-50),'paying it: Dr commissions payable / Cr bank')
refused(409,lambda: c(f"/commissions/{run['id']}/pay",{'accountId':acc['BANK']['id']}),'it is paid once')
ok(c(f"/commissions/{run['id']}/cancel",{})['ok'] and near(bal('SALES_COMMISSION'),0) and near(bal('COMMISSION_PAYABLE'),0) and near(bal('BANK'),bank0),'cancelling reverses the payment and the settlement')
run2=c(f"/sales-reps/{rb['id']}/settle",{'from':d,'to':d,'pct':20}); ok(near(run2['amount'],120) and run2['pct']==20,'a settlement can take another rate for the period')
rr=c(f'/reports/run/sales.reps?from={d}&to={d}'); R1={x['rep']:x for x in rr['rows']}
ok(near(R1['أحمد المندوب']['net'],1000) and near(R1['أحمد المندوب']['commission'],50) and R1['أحمد المندوب']['invoices']==2 and 'بلا مندوب' in R1,'the report centre: sales and commission by representative, with the sales no one carries')
# housekeeping
ok(c(f"/sales-reps/{ra['id']}",{'name':'أحمد سالم','commissionPct':5,'basis':'SALES','userId':v['userId']},m='PUT')['name']=='أحمد سالم' and c(f"/invoices/{i3['id']}")['salesperson']=='أحمد سالم','renaming a representative renames him on his documents')
rc=c('/sales-reps',{'name':'بلا حركة'}); ok(c(f"/sales-reps/{rc['id']}",None,'DELETE').get('deleted') and c(f"/sales-reps/{rb['id']}",None,'DELETE').get('stopped'),'one with no documents is deleted; one with history is stopped')
refused(404,lambda: call(f"/sales-reps/{ra['id']}/statement",tok=tb),'another establishment cannot read him')
tbl=c(f'/reports/trial-balance?from=2000-01-01&to={d}'); ok(near(sum(float(x['closingDr']) for x in tbl['rows']),sum(float(x['closingCr']) for x in tbl['rows'])),'the trial balance balances after it all')
print('FAILS', lib.fails); sys.exit(1 if lib.fails else 0)
