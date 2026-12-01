"""3.71: cancelling the last posted progress certificate (owner and subcontract side) by a credit note on its invoice and a
debit note giving back the advance recovered — every balance returns to what it was before the certificate; the
warranty period of a contract and the retention falling due at its end; a rotation of work shifts measured day by day in
attendance; and the supplier's invoice of a requisition's purchase order tied back to the requisition.
Every expected figure is computed by hand in the comment beside it."""
import sys, os, datetime; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import *
import lib
EG='3200' in B; R=0.14 if EG else 0.15
def refused(code, fn, name, has=None):
    try: fn(); ok(False,name)
    except E as e: ok(str(code) in str(e)[:3] and (has is None or has in str(e)), name+' → '+str(e)[:110])
T=datetime.date.today(); D=lambda n=0: (T+datetime.timedelta(days=n)).isoformat()
ADDR={'street':'طريق الملك فهد','buildingNo':'1234','district':'العليا','city':'الرياض','postalCode':'12211','phone':'0501234567'}
VAT=lambda i: ('3000000000%04d3' % i) if not EG else str(200000000+i)
t=register('r371'); c=lambda *a,**k: call(*a,tok=t,**k)
def accs(): return {x.get('systemKey'):x for x in c('/accounts')['rows'] if x.get('systemKey')}
def bal(key):
    a=accs().get(key)
    if not a: return 0.0
    r=[x for x in c(f"/reports/trial-balance?from=2000-01-01&to={D(400)}")['rows'] if x['id']==a['id']]
    return round(float(r[0]['closingDr'])-float(r[0]['closingCr']),2) if r else 0.0
KEYS=['AR','AP','CONTRACT_REVENUE','CONTRACT_ADVANCES','RETENTION_REC','VAT_OUT','VAT_IN','SUBCONTRACT_COST','SUB_ADVANCES','RETENTION_PAY']
def snap(): return {k: bal(k) for k in KEYS}
def integrity(label):
    ig=c('/reports/integrity'); ok(ig['ok'],label+' '+str([(x['name'],x['a'],x['b']) for x in ig['checks'] if not x['ok']][:2]))
acc=accs(); BANK=acc['BANK']['id']
c('/journals',{'date':D(-90),'memo':'رأس المال','lines':[{'accountId':BANK,'debit':900000,'credit':0},{'accountId':acc['CAPITAL']['id'],'debit':0,'credit':900000}]})
owner=c('/partners',{'name':'شركة الأفق العقارية','isCustomer':True,'kind':'COMPANY','vatNumber':VAT(31),**ADDR})
subc=c('/partners',{'name':'مؤسسة التمديدات الحديثة','isSupplier':True,'kind':'COMPANY','vatNumber':VAT(32),**ADDR})
prj=c('/projects',{'name':'مجمع الأفق','kind':'PROJECT','partnerId':owner['id'],'contractValue':115000,'budget':90000})

# ═════════════ 1) an owner's contract, its advance paid, certificate 1 ═════════════
# 1000 × 25 + 200 × 450 = 25,000 + 90,000 = 115,000; advance 10% = 11,500
k=c('/contracts',{'title':'أعمال الهيكل — مجمع الأفق','partnerId':owner['id'],'projectId':prj['id'],'contractDate':D(-60),'advancePct':10,'retentionPct':5,'warrantyMonths':12,
    'items':[{'code':'A1','description':'حفر وردم','unit':'م3','qty':1000,'rate':25},{'code':'A2','description':'خرسانة مسلحة','unit':'م3','qty':200,'rate':450}]})
ok(k['value']==115000 and k['warrantyMonths']==12 and k['retention']['dueDate'] is None,'a contract with a 12-month warranty: no retention due date before the handover')
k=c(f"/contracts/{k['id']}/activate",{}); k=c(f"/contracts/{k['id']}/advance",{'date':D(-55)})
adv=round(11500*(1+R),2); c('/payments',{'direction':'IN','partnerId':owner['id'],'date':D(-54),'amount':adv,'accountId':BANK})
I={x['code']:x['id'] for x in k['items']}
cert=lambda cum, **o: c(f"/contracts/{k['id']}/certificates",{'date':o.pop('date',D(-20)),'lines':[{'itemId':I[a],'cumQty':q} for a,q in cum.items()],**o})
before=snap()
# before: the advance paid → customer 0; advances −11,500; output tax −11,500 × R
ok(near(before['AR'],0) and near(before['CONTRACT_ADVANCES'],-11500) and near(before['VAT_OUT'],-11500*R) and near(before['CONTRACT_REVENUE'],0),'before the certificate: the customer owes nothing, the advance 11,500 is a liability')
c1=cert({'A1':400,'A2':50})
c1=c(f"/contract-certificates/{c1['id']}/post",{})
# work 400 × 25 + 50 × 450 = 32,500; retention 5% = 1,625; recovery 10% = 3,250
net1=round(32500*(1+R)-1625-3250*(1+R),2)
ok(c1['workValue']==32500 and c1['retention']==1625 and c1['recoveryNet']==3250 and near(c1['netDue'],net1) and c1['cancellable'] is True,f'certificate 1: 32,500, retention 1,625, recovery 3,250, net {net1} — and it can be cancelled (last, unpaid)')
after1=snap()
ok(near(after1['AR'],net1) and near(after1['CONTRACT_REVENUE'],-32500) and near(after1['CONTRACT_ADVANCES'],-8250) and near(after1['RETENTION_REC'],1625) and near(after1['VAT_OUT'],-(11500+32500-3250)*R),
   'after it: the customer owes the net, revenue 32,500, advances 8,250 left, retention 1,625, output tax on 40,750')

# ═════════════ 2) what stops a cancellation ═════════════
refused(400,lambda: c(f"/contract-certificates/{c1['id']}/cancel",{}),'a cancellation needs its reason')
d2=cert({'A1':500},date=D(-10))
refused(409,lambda: c(f"/contract-certificates/{c1['id']}/cancel",{'reason':'x'}),'not while a draft certificate is open','مسودة')
c(f"/contract-certificates/{d2['id']}",m='DELETE')
pay=c('/payments',{'direction':'IN','partnerId':owner['id'],'date':D(-15),'amount':1000,'accountId':BANK,'allocations':[{'invoiceId':c1['invoiceId'],'amount':1000}]})
ok(c(f"/contract-certificates/{c1['id']}")['cancellable'] is False,'once something is paid on its invoice, the certificate is no longer offered for cancellation')
refused(409,lambda: c(f"/contract-certificates/{c1['id']}/cancel",{'reason':'x'}),'not while a payment is allocated to its invoice','سداد')
c(f"/payments/{pay['id']}/cancel",{})

# ═════════════ 3) cancelling certificate 1: every balance back to before it ═════════════
x=c(f"/contract-certificates/{c1['id']}/cancel",{'reason':'كميات الخرسانة اعتُمدت خطأً','date':D(-5)})
ok(x['status']=='CANCELLED' and x['cancelNoteId'] and x['cancelDebitId'] and x['cancelReason'],'cancelled with its reason: a credit note and a debit note')
cn=c(f"/invoices/{x['cancelNoteId']}"); dn=c(f"/invoices/{x['cancelDebitId']}"); inv=c(f"/invoices/{c1['invoiceId']}"); rn=c(f"/invoices/{c1['recoveryNoteId']}")
ok(cn['kind']=='CREDIT_NOTE' and cn['originId']==c1['invoiceId'] and near(cn['taxable'],32500) and near(cn['vatTotal'],32500*R),'the credit note credits the whole certificate invoice (32,500 and its tax)')
ok(dn['kind']=='DEBIT_NOTE' and dn['originId']==k['advance']['invoiceId'] and near(dn['taxable'],3250) and near(dn['vatTotal'],3250*R),'the debit note on the advance invoice gives back the 3,250 recovered, with its tax')
ok(near(inv['amountPaid'],inv['total']) and near(cn['amountPaid'],cn['total']) and near(dn['amountPaid'],dn['total']) and near(rn['amountPaid'],rn['total']),'the four documents settle one another: nothing is left open on them')
after2=snap()
ok(all(near(after2[k_],before[k_]) for k_ in KEYS),'every balance is back to what it was before the certificate '+str({k_:(before[k_],after2[k_]) for k_ in KEYS if not near(after2[k_],before[k_])}))
k=c(f"/contracts/{k['id']}")
ok(k['advance']['outstanding']==11500 and k['retention']['balance']==0 and k['certifiedValue']==0 and k['billed']==0,'the contract: advance 11,500 to recover again, no retention, nothing certified or billed')
ok(any(m['amount']==-1625 for m in k['retentionMoves']),'the retention history shows the 1,625 taken back with the certificate')
refused(409,lambda: c(f"/contract-certificates/{c1['id']}/cancel",{'reason':'x'}),'a certificate is cancelled once')
integrity('books integrity after the cancellation')

# ═════════════ 4) the next certificate starts again; only the last is cancelled ═════════════
c3=cert({'A1':400,'A2':50},date=D(-3)); c3=c(f"/contract-certificates/{c3['id']}/post",{})
ok(c3['workValue']==32500 and c3['retention']==1625 and c3['recoveryNet']==3250 and c3['number']!=c1['number'],'certificate again from zero: the same 32,500 (the cancelled one does not count as previous)')
c4=cert({'A1':500},date=D(0)); c4=c(f"/contract-certificates/{c4['id']}/post",{})
ok(c4['workValue']==2500 and c4['cumValue']==35000,'the next one: 100 m3 × 25 = 2,500 (cumulative 35,000)')
ok(c(f"/contract-certificates/{c3['id']}")['cancellable'] is False,'an earlier certificate is not offered for cancellation')
refused(409,lambda: c(f"/contract-certificates/{c3['id']}/cancel",{'reason':'x'}),'only the last certificate is cancelled','آخر')

# ═════════════ 5) warranty: the retention falls due a year after the handover ═════════════
ho=D(-360)
k=c(f"/contracts/{k['id']}",{'title':k['title'],'partnerId':owner['id'],'projectId':prj['id'],'handoverDate':ho},m='PUT')
hy,hm,hd=map(int,ho.split('-')); dy,dm=hy+(hm-1+12)//12,(hm-1+12)%12+1
import calendar; due=datetime.date(dy,dm,min(hd,calendar.monthrange(dy,dm)[1])).isoformat()
ok(k['retention']['dueDate']==due and k['warrantyMonths']==12 and k['handoverDate']==ho,f'handover {ho} + 12 months: retention due {due}')
al=[a for a in c('/alerts')['items'] if 'انتهى ضمانه' in a.get('text','')]
ok(al and al[0]['count']==1 and k['retention']['balance']==round(1625+125,2),'an alert: a contract whose warranty ends within 30 days with retention (1,625 + 125) still held')
refused(400,lambda: c(f"/contracts/{k['id']}",{'title':k['title'],'partnerId':owner['id'],'warrantyMonths':200},m='PUT'),'a warranty longer than ten years')

# ═════════════ 6) a subcontract certificate cancelled ═════════════
s=c('/contracts',{'side':'SUBCONTRACT','title':'التمديدات الكهربائية','partnerId':subc['id'],'projectId':prj['id'],'contractDate':D(-40),'advancePct':5,'retentionPct':10,'items':[{'code':'E1','description':'تمديدات','unit':'مقطوعية','qty':1,'rate':40000}]})
s=c(f"/contracts/{s['id']}/activate",{}); s=c(f"/contracts/{s['id']}/advance",{'date':D(-40)})
c('/payments',{'direction':'OUT','partnerId':subc['id'],'date':D(-39),'amount':round(2000*(1+R),2),'accountId':BANK})
sb=snap()
sc=c(f"/contracts/{s['id']}/certificates",{'date':D(-8),'lines':[{'itemId':s['items'][0]['id'],'cumQty':0.6}]}); sc=c(f"/contract-certificates/{sc['id']}/post",{})
# work 24,000; retention 2,400; recovery 1,200
sa=snap()
ok(near(sa['SUBCONTRACT_COST'],sb['SUBCONTRACT_COST']+24000) and near(sa['RETENTION_PAY'],sb['RETENTION_PAY']-2400) and near(sa['SUB_ADVANCES'],sb['SUB_ADVANCES']-1200),'subcontract certificate: cost 24,000, retention payable 2,400, his advance down 1,200')
x=c(f"/contract-certificates/{sc['id']}/cancel",{'reason':'المقاول لم يُنجز البند'})
sz=snap()
ok(x['status']=='CANCELLED' and all(near(sz[k_],sb[k_]) for k_ in KEYS),'cancelled: cost, retention payable, his advance, the payables and input tax all back '+str({k_:(sb[k_],sz[k_]) for k_ in KEYS if not near(sz[k_],sb[k_])}))
pcn=c(f"/invoices/{x['cancelNoteId']}"); pdn=c(f"/invoices/{x['cancelDebitId']}")
ok(pcn['direction']=='PURCHASE' and pcn['kind']=='CREDIT_NOTE' and near(pcn['taxable'],24000) and pdn['kind']=='DEBIT_NOTE' and near(pdn['taxable'],1200),'on the purchase side: a credit note for 24,000 and a debit note for the 1,200 recovered')
integrity('books integrity after the subcontract cancellation')

# ═════════════ 7) a rotation of shifts, day by day ═════════════
nat='EGYPTIAN' if EG else 'SAUDI'
e=c('/employees',{'name':'عامل بالتناوب','nationality':nat,'hireDate':'2025-01-01','basic':4000,'housing':0,'transport':0,'otherAllow':0,'gosi':False})
mo=c('/hr/shifts',{'name':'صباحية','workStart':'07:00','workHours':8,'graceMinutes':0,'weekend':[5]})
ev=c('/hr/shifts',{'name':'مسائية','workStart':'15:00','workHours':8,'graceMinutes':0,'weekend':[5]})
refused(400,lambda: c('/hr/shifts/rotation',{'shifts':[mo['id']],'weeks':1,'from':D(-30),'employeeIds':[e['id']]}),'a rotation needs two shifts')
# the rotation starts on a Saturday 28 days ago or earlier: week 0 morning, week 1 evening, week 2 morning…
st=next(T-datetime.timedelta(days=k_) for k_ in range(28,35) if (T-datetime.timedelta(days=k_)).weekday()==5)
c('/hr/shifts/rotation',{'shifts':[mo['id'],ev['id']],'weeks':1,'from':st.isoformat(),'employeeIds':[e['id']]})
ls=c('/hr/shifts'); r_=[r for r in ls['rows'] if r['id']==mo['id']][0]
ok(any(x['name']=='عامل بالتناوب' and x['shifts']==['صباحية','مسائية'] and x['weeks']==1 for x in ls['rotations']) and r_['employees']==0,'the rotation is listed (morning ⇄ evening every week); he is not counted on a fixed shift')
d0=st+datetime.timedelta(days=1); d1=st+datetime.timedelta(days=8)   # Sunday of week 0 (morning) and of week 1 (evening)
c('/attendance/day',{'date':d0.isoformat(),'rows':[{'employeeId':e['id'],'status':'PRESENT','timeIn':'07:30','timeOut':'15:00'}]},m='PUT')
c('/attendance/day',{'date':d1.isoformat(),'rows':[{'employeeId':e['id'],'status':'PRESENT','timeIn':'15:10','timeOut':'23:10'}]},m='PUT')
def day(d): return [x for x in c(f"/attendance?period={d.strftime('%Y-%m')}")['employees'] if x['name']=='عامل بالتناوب'][0]
a0=day(d0); a1=day(d1)
# week 0 on the morning shift: 30 minutes late after 07:00. Week 1 on the evening shift: 10 minutes late after 15:00
ok(a0['days'][d0.isoformat()]['late']==30 and a1['days'][d1.isoformat()]['late']==10,'week 0 measured from 07:00 (30 min late), week 1 from 15:00 (10 min late)')
ok(a0['shiftDays'][d0.isoformat()]['name']=='صباحية' and a1['shiftDays'][d1.isoformat()]['name']=='مسائية' and a0['rotation']['shifts']==['صباحية','مسائية'],'the month sheet shows the shift in force each day')
refused(409,lambda: c(f"/hr/shifts/{ev['id']}",m='DELETE'),'a shift in a rotation is not deleted','بالتناوب')
c('/hr/shifts/assign',{'shiftId':mo['id'],'employeeIds':[e['id']]})
ok(not c('/hr/shifts')['rotations'],'a fixed shift ends the rotation')

# ═════════════ 8) the supplier's invoice of a requisition's order ═════════════
cem=c('/products',{'name':'حديد تسليح','sku':'RB-71','type':'STOCK','salePrice':3000,'purchasePrice':2600,'taxCode':'S'})
rq=c('/purchase-requests',{'department':'المشاريع','neededBy':D(7),'lines':[{'productId':cem['id'],'qty':2}],'submit':True})
rq=c(f"/purchase-requests/{rq['id']}/approve",{}); rq=c(f"/purchase-requests/{rq['id']}/rfq",{'supplierIds':[subc['id']]})
c(f"/purchase-requests/{rq['id']}/quotes/{rq['quotes'][0]['id']}",{'prices':{'1':2550},'leadDays':4},m='PUT')
rq=c(f"/purchase-requests/{rq['id']}/award",{'mode':'SUPPLIER','quoteId':rq['quotes'][0]['id']})
po=rq['orders'][0]; iv=c(f"/invoices/{po['id']}/convert",{'kind':'INVOICE'})
c(f"/invoices/{iv['id']}",{**{k_:iv[k_] for k_ in ('direction','kind','date','partnerId')},'supplierRef':'INV-RB-1','lines':[{'productId':cem['id'],'qty':2,'unitPrice':2550,'taxCode':'S'}]},m='PUT')
c(f"/invoices/{iv['id']}/post",{})
rq=c(f"/purchase-requests/{rq['id']}")
# 2 × 2,550 = 5,100 + tax
ok(len(rq['invoices'])==1 and rq['invoices'][0]['id']==iv['id'] and near(rq['received'],round(5100*(1+R),2)) and near(rq['ordered'],round(5100*(1+R),2)),'the requisition shows the supplier invoice converted from its order: received 5,100 + tax of the same ordered')
rep=[x for x in c(f"/reports/run/purchases.requests?from={D(-5)}&to={D(5)}")['rows'] if x['id']==rq['id']]
ok(rep and near(rep[0]['invoiced'],5100),'and the requisitions report shows what the supplier invoiced (5,100 before tax)')

integrity('books integrity at the end')
print('FAILS', lib.fails); sys.exit(1 if lib.fails else 0)
