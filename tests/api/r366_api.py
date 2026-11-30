"""3.66: the record panel (notes, activities with an owner and a date, history), attachments with small pictures and
renaming on more kinds of record, the archive as folders with tags and bulk filing, and the business calendar."""
import sys, os, time, datetime; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import *
import lib
EG='3200' in B; R=0.14 if EG else 0.15
def refused(code, fn, name):
    try: fn(); ok(False,name)
    except E as e: ok(str(code) in str(e)[:3], name+' → '+str(e)[:90])
T=datetime.date.today(); D=lambda n=0: (T+datetime.timedelta(days=n)).isoformat(); d=D()
ADDR={'street':'طريق الملك فهد','buildingNo':'1234','district':'العليا','city':'الرياض','postalCode':'12211','phone':'0501234567'}
PNG='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
THUMB='data:image/png;base64,'+PNG
t=register('r366'); c=lambda *a,**k: call(*a,tok=t,**k)
cu=c('/partners',{'name':'شركة الأفق','isCustomer':True,'kind':'INDIVIDUAL','phone':'0501234567'})
sup=c('/partners',{'name':'مورد التوريدات','isSupplier':True,'kind':'COMPANY','vatNumber':'300000000000003' if not EG else '200000001',**ADDR})
p=c('/products',{'name':'خدمة صيانة','sku':'SV1','type':'SERVICE','salePrice':1000,'purchasePrice':0,'taxCode':'S'})
x=c('/invoices',{'direction':'SALE','kind':'INVOICE','date':d,'dueDate':D(5),'partnerId':cu['id'],'lines':[{'productId':p['id'],'qty':2,'unitPrice':1000,'taxCode':'S'}]}); inv=c(f"/invoices/{x['id']}/post",{})
x=c('/invoices',{'direction':'PURCHASE','kind':'INVOICE','date':d,'dueDate':D(9),'partnerId':sup['id'],'supplierRef':'S-77','lines':[{'productId':p['id'],'qty':1,'unitPrice':400,'taxCode':'S'}]}); bill=c(f"/invoices/{x['id']}/post",{})
st=str(time.time_ns()); ma=f'acc{st}@t.sa'; ms=f'sal{st}@t.sa'
ua=c('/users',{'email':ma,'fullName':'المحاسب سامي','password':'Passw0rd!','role':'ACCOUNTANT'}); us=c('/users',{'email':ms,'fullName':'البائع فهد','password':'Passw0rd!','role':'SALES'})
login=lambda m: call('/auth/login',{'email':m,'password':'Passw0rd!'})['token']
ta=login(ma); a=lambda *x,**k: call(*x,tok=ta,**k); ts=login(ms); s=lambda *x,**k: call(*x,tok=ts,**k)
RI=f"/records/invoice/{inv['id']}"

# ═══ the record panel: notes ═══
v=c(RI); ok(v['notes']==[] and v['activities']==[] and v['counts']=={'files':0,'notes':0,'open':0,'overdue':0} and len(v['kinds'])==6 and len(v['members'])==3,'a record opens with no notes, no activities, six kinds of activity and the three members to assign')
ok(any(h['action']=='POST' for h in v['history']) and v['history'][0]['by'],'its history already tells who posted it')
n1=a(RI+'/notes',{'body':'العميل طلب تأجيل السداد أسبوعاً'}); n2=c(RI+'/notes',{'body':'وافق المدير على التأجيل\nحتى نهاية الشهر'})
refused(400,lambda: c(RI+'/notes',{'body':'   '}),'an empty note is refused')
v=c(RI); ok([n['id'] for n in v['notes']]==[n2['id'],n1['id']] and v['notes'][1]['by']=='المحاسب سامي' and v['counts']['notes']==2,'notes are listed newest first, each with who wrote it')
c(f"/record-notes/{n1['id']}",{'pinned':True},m='PUT'); ok(c(RI)['notes'][0]['id']==n1['id'] and c(RI)['notes'][0]['pinned'],'a pinned note stays on top')
refused(403,lambda: a(f"/record-notes/{n2['id']}",None,'DELETE'),'a note is not deleted by someone else')
ok(a(f"/record-notes/{n1['id']}",None,'DELETE')['ok'] and c(f"/record-notes/{n2['id']}",None,'DELETE')['ok'] and c(RI)['notes']==[],'its writer deletes it, and so does the owner')
c(RI+'/notes',{'body':'ملاحظة باقية'})
refused(400,lambda: c(f"/records/nothing/{inv['id']}"),'an unknown kind of record'); refused(404,lambda: c(f"/records/invoice/{cu['id']}"),'a record that is not of that kind')
ok(s(RI)['counts']['notes']==1 and s(RI+'/notes',{'body':'اتصلت بالعميل'})['by']=='البائع فهد','whoever may open the record may read its panel and write a note')

# ═══ activities ═══
RP=f"/records/partner/{cu['id']}"
ac=c(RP+'/activities',{'kind':'CALL','dueDate':D(2),'assignedTo':us['userId'],'recordLabel':'شركة الأفق','link':f"/customers/{cu['id']}"})
ok(ac['title']=='اتصال — شركة الأفق' and ac['kind']=='CALL' and ac['assignedName']=='البائع فهد' and ac['dueDate']==D(2) and ac['status']=='OPEN','an activity is scheduled on a record: a call, on a date, for a colleague — named after the record when no title is given')
late=c(RP+'/activities',{'kind':'MEETING','title':'اجتماع تجديد العقد','dueDate':D(-3)})
v=c(RP); ok(v['counts']['open']==2 and v['counts']['overdue']==1 and v['activities'][0]['id']==late['id'],'the panel counts what is open and what is overdue, the earliest first')
tk=s('/tasks?status=OPEN&mine=1'); mine=[x for x in tk['rows'] if x['id']==ac['id']]
ok(len(mine)==1 and mine[0]['entity']=='partner' and mine[0]['recordLabel']=='شركة الأفق' and mine[0]['link']==f"/customers/{cu['id']}" and tk['mine']['open']==1,'the colleague finds it among his tasks, with the record it belongs to')
ok(len(c('/tasks?kind=MEETING')['rows'])==1,'tasks are filtered by kind of activity')
refused(404,lambda: c(RP+'/activities',{'kind':'CALL','assignedTo':'00000000-0000-0000-0000-000000000000'}),'it is not given to someone outside the establishment')
dn=s(f"/activities/{ac['id']}/done",{'result':'وعد بالسداد يوم الخميس'})
v=c(RP); ok(dn['status']=='DONE' and dn['result']=='وعد بالسداد يوم الخميس' and v['counts']['open']==1 and any('وعد بالسداد' in n['body'] and n['body'].startswith('✔ اتصال') and n['by']=='البائع فهد' for n in v['notes']),'done with what came of it: the result is kept, and written on the record as a note')
ok(s(f"/activities/{ac['id']}/done",{'result':'مرة ثانية'})['result']=='وعد بالسداد يوم الخميس' and len(c(RP)['notes'])==1,'marking it done twice changes nothing')
plain=c('/tasks',{'title':'مهمة عامة','dueDate':d}); ok(c(f"/activities/{plain['id']}/done",{})['status']=='DONE','a plain task is finished the same way')

# ═══ attachments: small pictures, renaming, more kinds of record ═══
f1=c(f"/attachments/invoice/{inv['id']}",{'name':'صورة العقد.png','mime':'image/png','data':PNG,'thumb':THUMB})
f2=c(f"/attachments/invoice/{inv['id']}",{'name':'إيصال.png','mime':'image/png','data':'data:image/png;base64,'+PNG,'thumb':'<script>alert(1)</script>'})
fl={x['id']:x for x in c(f"/attachments/invoice/{inv['id']}")}
ok(fl[f1['id']]['thumb']==THUMB and fl[f2['id']]['thumb'] is None and c(RI)['counts']['files']==2,'an image keeps the small picture the browser made of it; anything that is not a picture is dropped')
ok(c(f"/attachments/file/{f1['id']}",{'name':'عقد الصيانة السنوي'},m='PUT')['name']=='عقد الصيانة السنوي.png' and c(f"/attachments/file/{f1['id']}",{'name':'عقد/2026.pdf'},m='PUT')['name'].endswith('.png'),'a file is renamed and keeps its extension')
refused(400,lambda: c(f"/attachments/file/{f1['id']}",{'name':' '},m='PUT'),'an empty name is refused')
NAT='EGYPTIAN' if EG else 'SAUDI'
emp=c('/employees',{'name':'موظف الأرشيف','basic':5000,'gosi':False,'nationality':NAT,'contractEnd':D(12),'hireDate':D(-300)})
cc=c('/projects',{'name':'مشروع التوسعة','kind':'PROJECT'})
ok(c(f"/attachments/employee/{emp['id']}",{'name':'عقد العمل.pdf','mime':'application/pdf','data':PNG})['id'] and c(f"/attachments/project/{cc['id']}",{'name':'مخطط.png','mime':'image/png','data':PNG})['id'] and c(f"/records/employee/{emp['id']}")['counts']['files']==1,'an employee and a project carry files and a panel too')
refused(403,lambda: s(f"/attachments/employee/{emp['id']}",{'name':'x.png','mime':'image/png','data':PNG}),'a salesman adds nothing to an employee file'); refused(403,lambda: s(f"/records/employee/{emp['id']}"),'nor opens its panel')
ok(any(h['action']=='RENAME' for h in c(RI)['history']) and any(h['action']=='ATTACH' for h in c(RI)['history']),'attaching and renaming are in the record\'s history')

# ═══ the archive: folders ═══
F=lambda b,i=None: c('/archive/folders'+(f'/{i}' if i else ''),b,m='PUT' if i else None)
fa=F({'name':'العقود'}); fb=F({'name':'عقود الإيجار','parentId':fa['id']}); fc_=F({'name':'التراخيص'})
refused(409,lambda: F({'name':'العقود'}),'two folders of one name in one place'); ok(F({'name':'العقود','parentId':fc_['id']})['id'],'the same name is fine inside another folder')
refused(400,lambda: F({'name':'العقود','parentId':fb['id']},fa['id']),'a folder is not moved inside itself'); refused(400,lambda: F({'name':'  '}),'a folder needs a name')
# every file must differ in content (the archive refuses the same bytes twice)
import base64, struct, zlib
def png(n):
    raw=b'\x00'+bytes([n%256,(n*7)%256,(n*13)%256]); ihdr=struct.pack('>IIBBBBB',1,1,8,2,0,0,0)
    ch=lambda t,dd: struct.pack('>I',len(dd))+t+dd+struct.pack('>I',zlib.crc32(t+dd)&0xffffffff)
    return base64.b64encode(b'\x89PNG\r\n\x1a\n'+ch(b'IHDR',ihdr)+ch(b'IDAT',zlib.compress(raw))+ch(b'IEND',b'')).decode()
up=lambda name,n,**k: c('/archive/upload',{'name':name,'mime':'image/png','data':png(n),'category':'عقد',**k})
d1=up('عقد إيجار المعرض.png',1,folderId=fb['id'],thumb=THUMB,expiresAt=D(20)); d2=up('عقد توريد.png',2,folderId=fa['id']); d3=up('رخصة البلدية.png',3); d4=up('سجل تجاري.png',4)
refused(409,lambda: up('نسخة.png',1),'the same file is not archived twice without saying so'); refused(404,lambda: up('x.png',9,folderId=cu['id']),'a folder of nowhere')
import urllib.parse
L=lambda **k: c('/archive?tab=general&entity=archive'+''.join(f'&{x}={urllib.parse.quote(str(y))}' for x,y in k.items()))['rows']
fo=c('/archive/folders'); byn={f['name']+'|'+str(f['depth']):f for f in fo['folders']}
ok(fo['loose']==2 and byn['عقود الإيجار|1']['files']==1 and byn['عقود الإيجار|1']['path']=='العقود / عقود الإيجار' and byn['العقود|0']['files']==1,'folders are listed as a tree with what each holds, and what is not filed yet is counted')
ok([x['id'] for x in L(folderId=fb['id'])]==[d1['id']] and {x['id'] for x in L(folderId='none')}=={d3['id'],d4['id']} and len(L())==4,'the list opens one folder, or what is outside every folder, or everything')
ok(L(folderId=fb['id'],thumbs=1)[0]['thumb']==THUMB and 'thumb' not in L(folderId=fb['id'])[0],'small pictures travel only when the grid asks for them')
# several at once
BK=lambda b: c('/archive/bulk',b)
ok(BK({'ids':[d3['id'],d4['id']],'action':'move','folderId':fc_['id']})['updated']==2 and c('/archive/folders')['loose']==0,'two documents are moved into a folder together')
ok(BK({'ids':[d1['id'],d2['id'],d3['id']],'action':'tag','tag':'مهم'})['updated']==3 and BK({'ids':[d1['id']],'action':'tag','tag':'مهم'})['updated']==0 and BK({'ids':[d1['id']],'action':'tag','tag':'عقد إيجار'})['updated']==1,'a tag is put on several at once, and not twice on one')
tg={x['tag']:x['n'] for x in c('/archive/tags')}; ok(tg=={'مهم':3,'عقد إيجار':1},'the tags in use are listed with how many documents carry each')
ok({x['id'] for x in L(tag='مهم')}=={d1['id'],d2['id'],d3['id']} and [x['id'] for x in L(tag='عقد إيجار')]==[d1['id']] and L(tag='مه')==[],'the list is narrowed by a tag — the whole tag, not a part of it')
ok(BK({'ids':[d2['id']],'action':'untag','tag':'مهم'})['updated']==1 and len(L(tag='مهم'))==2,'and a tag is taken off')
ok(BK({'ids':[d4['id'],f1['id']],'action':'delete'})['deleted']==1 and f1['id'] in {x['id'] for x in c(f"/attachments/invoice/{inv['id']}")},'deleting together removes the establishment\'s own documents only — an invoice\'s attachment stays')
refused(400,lambda: BK({'ids':[],'action':'move'}),'nothing chosen'); refused(400,lambda: BK({'ids':[d1['id']],'action':'burn'}),'an unknown action')
ok(c(f"/archive/folders/{fa['id']}",None,'DELETE')['movedFiles']==1 and {f['name']:f['depth'] for f in c('/archive/folders')['folders']}['عقود الإيجار']==0 and c('/archive/folders')['loose']==1,'deleting a folder deletes nothing in it: its files and sub-folders move up')
refused(403,lambda: s('/archive/folders',{'name':'x'}),'a salesman makes no folders'); refused(403,lambda: s('/archive/bulk',{'ids':[d1['id']],'action':'delete'}),'nor deletes documents')

# ═══ the business calendar ═══
c('/hr/documents',{'employeeId':emp['id'],'kind':'IQAMA','number':'2345678901','expiryDate':D(7)})
cal=c(f'/calendar?from={D(-5)}&to={D(30)}'); ev=cal['events']; by=lambda k: [e for e in ev if e['type']==k]
ok(len(by('receivable'))==1 and near(by('receivable')[0]['amount'],2000*(1+R)) and by('receivable')[0]['date']==D(5) and by('receivable')[0]['to']==f"/doc/{inv['id']}",'the customer\'s invoice shows on its due date with what is still owed')
ok(len(by('payable'))==1 and near(by('payable')[0]['amount'],400*(1+R)) and by('payable')[0]['date']==D(9),'and the supplier\'s invoice on its own')
ok({e['date'] for e in by('hr')}=={D(7),D(12)} and len(by('document'))==1 and by('document')[0]['date']==D(20),'an employee\'s document expiring, the end of his contract, and an archived document that expires are on it')
tk=by('task'); ok(len(tk)==3 and [e for e in tk if e['late']][0]['title']=='اجتماع تجديد العقد' and sum(1 for e in tk if e['done'])==2 and [e for e in tk if e['title'].startswith('اتصال')][0]['to']==f"/customers/{cu['id']}",'tasks and activities are on their dates — late ones marked, done ones kept, each opening its record')
ty={x['key']:x for x in cal['types']}; ok(ty['receivable']['n']==1 and near(ty['receivable']['amount'],2000*(1+R)) and ty['task']['n']==3 and ev==sorted(ev,key=lambda e:(e['date'],e['type'])),'each kind is counted and totalled, and the events come in date order')
c('/payments',{'direction':'IN','date':d,'partnerId':cu['id'],'amount':round(2000*(1+R),2),'accountId':[x for x in c('/accounts')['rows'] if x.get('systemKey')=='BANK'][0]['id'],'allocations':[{'invoiceId':inv['id'],'amount':round(2000*(1+R),2)}]})
ok(not [e for e in c(f'/calendar?from={D(-5)}&to={D(30)}')['events'] if e['type']=='receivable'],'once the invoice is paid it leaves the calendar')
sc=s(f'/calendar?from={D(-5)}&to={D(30)}'); ok({x['key'] for x in sc['types']}<={'task','receivable','cheque','subscription','rental','crm'} and not [e for e in sc['events'] if e['type'] in ('payable','hr','document')],'a salesman\'s calendar holds his own kinds only — no suppliers, no HR, no documents')
far=c(f'/calendar?from={D(0)}&to={D(400)}'); ok(far['to']==D(100),'one read covers three months at most')
t2=register('r366b'); o=lambda *x,**k: call(*x,tok=t2,**k)
ok(o(f'/calendar?from={D(-5)}&to={D(30)}')['events']==[] and o('/archive/folders')['folders']==[] and o('/archive/tags')==[],'another establishment sees none of it')
refused(404,lambda: o(RI),'nor opens the record'); refused(404,lambda: o(f"/archive/folders/{fc_['id']}",{'name':'x'},'PUT'),'nor renames a folder'); refused(404,lambda: o(f"/activities/{late['id']}/done",{}),'nor finishes an activity')
ok(c('/reports/integrity')['ok'],'the books are untouched by all of it')
print('FAILS', lib.fails); sys.exit(1 if lib.fails else 0)
