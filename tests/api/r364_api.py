"""3.64: card terminals for any provider — described in the settings (simulator, a provider on the internet, a
provider's program on the cashier's PC), a payment sent to the terminal, its answer read by the description, and the
point-of-sale sale tied to the approved payment. A small fake provider stands in for the real ones."""
import sys, os, time, json, threading, datetime; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from http.server import BaseHTTPRequestHandler, HTTPServer
from lib import *
import lib
EG='3200' in B; R=0.14 if EG else 0.15
def refused(code, fn, name):
    try: fn(); ok(False,name)
    except E as e: ok(str(code) in str(e)[:3], name+' → '+str(e)[:90])
d=datetime.date.today().isoformat()
SEEN=[]
class Fake(BaseHTTPRequestHandler):
    def log_message(self,*a): pass
    def do_POST(self):
        try: self._post()
        except (BrokenPipeError, ConnectionResetError): pass
    def _post(self):
        n=int(self.headers.get('Content-Length') or 0); raw=self.rfile.read(n).decode() if n else ''
        try: body=json.loads(raw or '{}')
        except Exception: body={'_raw':raw}
        SEEN.append({'path':self.path,'auth':self.headers.get('Authorization'),'body':body})
        if self.path=='/slow': time.sleep(13)
        if self.path=='/html': out=b'<html>gateway down</html>'; self.send_response(200); self.send_header('Content-Type','text/html'); self.end_headers(); self.wfile.write(out); return
        if self.headers.get('Authorization')!='Bearer s3cret-key': self.send_response(401); self.end_headers(); self.wfile.write(b'{"error":"unauthorized"}'); return
        okk=body.get('amount')!=6600
        out=json.dumps({'transactionReceipts':[{'is_approved':okk,'retrieval_reference_number':'412300998877' if okk else None,'approval_code':{'value':'A1B2C3'} if okk else None,'card_scheme':{'name':{'english':'mada'}},'pan':'5297412345670018','status_message':{'arabic':'مقبولة' if okk else 'الرصيد غير كافٍ'}}]}).encode()
        self.send_response(201); self.send_header('Content-Type','application/json'); self.end_headers(); self.wfile.write(out)
srv=HTTPServer(('127.0.0.1',3398),Fake); threading.Thread(target=srv.serve_forever,daemon=True).start()

t=register('r364'); c=lambda *a,**k: call(*a,tok=t,**k)
M=c('/pos/terminals')
ok(M['terminals']==[] and {x['key'] for x in M['drivers']}=={'MANUAL','SIMULATOR','HTTP_LOCAL','HTTP_CLOUD'} and {'GEIDEA_WEB_ECR','NEARPAY_PROXY','OTHER_LOCAL','OTHER_CLOUD','SIMULATOR','MANUAL'}<={p['key'] for p in M['presets']},'the settings offer the ways of linking and ready descriptions for known providers')
refused(400,lambda: c('/pos/terminals',{'name':'','driver':'SIMULATOR'}),'a terminal needs a name')
refused(400,lambda: c('/pos/terminals',{'name':'x','driver':'BLUETOOTH'}),'and a known way of linking')
refused(400,lambda: c('/pos/terminals',{'name':'x','driver':'HTTP_CLOUD','config':{'url':'http://provider.example/pay'}}),'a provider on the internet is reached over https only')
refused(400,lambda: c('/pos/terminals',{'name':'x','driver':'HTTP_LOCAL','config':{'url':'ftp://localhost/x'}}),'a local program over http')
refused(400,lambda: c('/pos/terminals',{'name':'x','driver':'HTTP_LOCAL','config':{'url':'http://localhost:5000/pay','rrnPath':'a b;c'}}),'a path in the answer is letters, digits and dots')
sim=c('/pos/terminals',{'name':'محاكي الكاشير 1','provider':'SIMULATOR','driver':'SIMULATOR'})
refused(409,lambda: c('/pos/terminals',{'name':'محاكي الكاشير 1','driver':'SIMULATOR'}),'the name is unique')

# ── simulator ──
r=c('/pos/terminal-payments',{'terminalId':sim['id'],'amount':115}); p1=r['payment']
ok(p1['status']=='APPROVED' and p1['rrn'] and p1['cardScheme']=='mada' and '*' in p1['maskedPan'] and 'request' not in r,'the simulator approves and returns a reference and a masked card')
ok(c('/pos/terminal-payments',{'terminalId':sim['id'],'amount':10.13})['payment']['status']=='DECLINED','and declines an amount ending in 13 halalas')
refused(400,lambda: c('/pos/terminal-payments',{'terminalId':sim['id'],'amount':0}),'an amount must be positive')
tt=c(f"/pos/terminals/{sim['id']}/test",{'amount':1})['payment']; ok(tt['isTest'] and tt['status']=='APPROVED','a test payment from the settings is marked as a test')

# ── a provider on the internet (the fake one), by the Nearpay description ──
np=[p for p in M['presets'] if p['key']=='NEARPAY_PROXY'][0]
cfg={**np['config'],'url':'http://127.0.0.1:3398/purchase','cancelUrl':''}
cl=c('/pos/terminals',{'name':'مدى سحابي','provider':'NEARPAY_PROXY','driver':'HTTP_CLOUD','secret':'s3cret-key','config':cfg})
ok(cl['hasSecret'] and 'secret' not in cl and 's3cret' not in json.dumps(c('/pos/terminals')),'the secret is stored and never read back')
p2=c('/pos/terminal-payments',{'terminalId':cl['id'],'amount':57.5})['payment']; sent=SEEN[-1]
ok(p2['status']=='APPROVED' and p2['rrn']=='412300998877' and p2['authCode']=='A1B2C3' and p2['cardScheme']=='mada' and p2['maskedPan']=='529741******0018' and p2['message']=='مقبولة','the provider\'s answer is read by the description: approval, reference, code, scheme — and the card number is masked whatever was sent')
ok(sent['body']['amount']==5750 and sent['body']['customer_reference_number']==p2['reference'] and sent['body']['jobId']==p2['id'] and sent['auth']=='Bearer s3cret-key','the request carried the amount in halalas, the reference and the secret, as the description says')
p3=c('/pos/terminal-payments',{'terminalId':cl['id'],'amount':66})['payment']; ok(p3['status']=='DECLINED' and p3['message']=='الرصيد غير كافٍ' and not p3['rrn'],'a declined card comes back declined with the device\'s message')
c(f"/pos/terminals/{cl['id']}",{'name':'مدى سحابي','provider':'NEARPAY_PROXY','driver':'HTTP_CLOUD','config':cfg},m='PUT')
ok(c('/pos/terminal-payments',{'terminalId':cl['id'],'amount':20})['payment']['status']=='APPROVED','saving again without the secret keeps it')
c(f"/pos/terminals/{cl['id']}",{'name':'مدى سحابي','provider':'NEARPAY_PROXY','driver':'HTTP_CLOUD','clearSecret':True,'config':cfg},m='PUT')
p4=c('/pos/terminal-payments',{'terminalId':cl['id'],'amount':20})['payment']; ok(p4['status']=='DECLINED','without the secret the provider refuses (401) and the payment is declined')
c(f"/pos/terminals/{cl['id']}",{'name':'مدى سحابي','provider':'NEARPAY_PROXY','driver':'HTTP_CLOUD','secret':'s3cret-key','config':{**cfg,'url':'http://127.0.0.1:3398/html'}},m='PUT')
ok(c('/pos/terminal-payments',{'terminalId':cl['id'],'amount':20})['payment']['status']=='DECLINED','an answer that is not what the description expects is not taken for an approval')
c(f"/pos/terminals/{cl['id']}",{'name':'مدى سحابي','provider':'NEARPAY_PROXY','driver':'HTTP_CLOUD','config':{**cfg,'url':'http://127.0.0.1:3398/slow','timeoutSec':10}},m='PUT')
p5=c('/pos/terminal-payments',{'terminalId':cl['id'],'amount':20})['payment']; ok(p5['status']=='ERROR' and 'المهلة' in p5['message'],'no answer within the time limit: an error, not an approval')
c(f"/pos/terminals/{cl['id']}",{'name':'مدى سحابي','provider':'NEARPAY_PROXY','driver':'HTTP_CLOUD','config':{**cfg,'approvedPath':''}},m='PUT')
p6=c('/pos/terminal-payments',{'terminalId':cl['id'],'amount':20})['payment']; ok(p6['status']=='ERROR' and 'الموافقة' in p6['message'],'a description that does not say where the approval is never approves')
c(f"/pos/terminals/{cl['id']}",{'name':'مدى سحابي','provider':'NEARPAY_PROXY','driver':'HTTP_CLOUD','config':cfg},m='PUT')
# the server is not made to call private addresses
for bad_url in ['https://127.0.0.1:9/x','https://10.0.0.5/x','https://192.168.1.10/pay','https://169.254.169.254/latest','https://localhost/x']:
    x=c('/pos/terminals',{'name':'داخلي '+bad_url[8:20],'driver':'HTTP_CLOUD','config':{**cfg,'url':bad_url}})
    px=c('/pos/terminal-payments',{'terminalId':x['id'],'amount':5})['payment']
    ok(px['status']=='ERROR' and ('داخلية' in (px['message'] or '') or 'تعذّر' in (px['message'] or '') or 'fetch' in (px['message'] or '')),f"the server refuses to call {bad_url} → {px['message']}")
    c(f"/pos/terminals/{x['id']}",None,'DELETE')

# ── a provider's program on the cashier's PC: the device sends the request and reports the answer ──
lo=c('/pos/terminals',{'name':'Geidea الكاشير 2','provider':'GEIDEA_WEB_ECR','driver':'HTTP_LOCAL','config':{'url':'http://localhost:5000/api/sale','method':'POST','headers':{'Content-Type':'application/json','X-Key':'{{secret}}'},'body':'{"amount": {{amount}}, "ref": "{{reference}}", "tid": "{{terminalId}}"}','tid':'T-77','approvedPath':'result.code','approvedEquals':'00','rrnPath':'result.rrn','authPath':'result.auth','schemePath':'result.scheme','messagePath':'result.text'},'secret':'k9'})
r=c('/pos/terminal-payments',{'terminalId':lo['id'],'amount':230}); p7=r['payment']; rq=r['request']
ok(p7['status']=='PENDING' and rq['url']=='http://localhost:5000/api/sale' and json.loads(rq['body'])=={'amount':230.00,'ref':p7['reference'],'tid':'T-77'} and rq['headers']['X-Key']=='k9' and rq['timeoutMs']==120000,'for a local program the server hands the till the request to send, and the payment waits')
tb=register('r364b'); cb=lambda *a,**k: call(*a,tok=tb,**k)
refused(404,lambda: cb(f"/pos/terminal-payments/{p7['id']}/result",{'ok':True,'body':{'result':{'code':'00'}}}),'another establishment cannot report its result')
f7=c(f"/pos/terminal-payments/{p7['id']}/result",{'ok':True,'body':json.dumps({'result':{'code':'00','rrn':'998877665544','auth':'778899','scheme':'VISA','text':'APPROVED'}})})['payment']
ok(f7['status']=='APPROVED' and f7['rrn']=='998877665544' and f7['cardScheme']=='VISA','its answer is read by the same description → approved')
refused(409,lambda: c(f"/pos/terminal-payments/{p7['id']}/result",{'ok':True,'body':{'result':{'code':'00'}}}),'a result is reported once')
r8=c('/pos/terminal-payments',{'terminalId':lo['id'],'amount':40}); f8=c(f"/pos/terminal-payments/{r8['payment']['id']}/result",{'ok':True,'body':{'result':{'code':'51','text':'INSUFFICIENT FUNDS'}}})['payment']
ok(f8['status']=='DECLINED' and f8['message']=='INSUFFICIENT FUNDS','a response code other than the approval value is a decline')
r9=c('/pos/terminal-payments',{'terminalId':lo['id'],'amount':40}); f9=c(f"/pos/terminal-payments/{r9['payment']['id']}/result",{'ok':False,'error':'تعذّر الاتصال ببرنامج الجهاز'})['payment']; ok(f9['status']=='ERROR','the program not answering is an error')
r10=c('/pos/terminal-payments',{'terminalId':lo['id'],'amount':40}); ok(c(f"/pos/terminal-payments/{r10['payment']['id']}/cancel",{})['payment']['status']=='CANCELLED','a waiting payment can be cancelled')

# ── the sale ──
A=c('/accounts')['rows']; acc={x.get('systemKey'):x for x in A if x.get('systemKey')}
pr=c('/products',{'name':'خدمة','sku':'SV1','type':'SERVICE','salePrice':100,'purchasePrice':0,'taxCode':'S'})
sess=c('/pos/session/open',{'openingCash':0})
SALE=lambda tenders,qty=1: c('/pos/sale',{'sessionId':sess['id'],'lines':[{'productId':pr['id'],'qty':qty,'unitPrice':100}],'tenders':tenders})
incl=bool(c('/auth/me')['company'].get('pricesIncludeVat')); tot=100.0 if incl else round(100*(1+R),2)
pa=c('/pos/terminal-payments',{'terminalId':sim['id'],'amount':tot})['payment']
inv=SALE([{'method':'CARD','amount':None,'terminalPaymentId':pa['id']}])
ok(inv['status']=='POSTED' and inv['tenders'][0]['ref']==pa['rrn'] and 'terminalPaymentId' not in inv['tenders'][0] and c(f"/pos/terminal-payments/{pa['id']}")['invoiceId']==inv['id'],'a card sale paid on the terminal: the invoice carries the terminal\'s reference and the payment is tied to it')
refused(409,lambda: SALE([{'method':'CARD','amount':None,'terminalPaymentId':pa['id']}]),'the same payment does not pay a second invoice')
refused(409,lambda: SALE([{'method':'CARD','amount':None,'terminalPaymentId':p3['id']}]),'a declined payment pays nothing')
refused(409,lambda: SALE([{'method':'CARD','amount':None,'terminalPaymentId':pa2['id']}]) if (pa2:=c('/pos/terminal-payments',{'terminalId':sim['id'],'amount':tot+50})['payment']) else None,'a payment of a different amount is not accepted for this invoice')
refused(400,lambda: SALE([{'method':'CARD','amount':None,'terminalPaymentId':tt['id']}]),'nor a test payment')
other=cb('/pos/terminals',{'name':'محاكي','driver':'SIMULATOR'}); po=cb('/pos/terminal-payments',{'terminalId':other['id'],'amount':tot})['payment']
refused(404,lambda: SALE([{'method':'CARD','amount':None,'terminalPaymentId':po['id']}]),'nor another establishment\'s payment')
half=round(tot-50,2); pm=c('/pos/terminal-payments',{'terminalId':sim['id'],'amount':half})['payment']
inv2=SALE([{'method':'CASH','amount':50},{'method':'CARD','amount':None,'terminalPaymentId':pm['id']}])
ok(inv2['status']=='POSTED' and [x['method'] for x in inv2['tenders']]==['CASH','CARD'] and near(inv2['tenders'][1]['amount'],half) and inv2['tenders'][1]['ref']==pm['rrn'],'cash and card together: the card part is the terminal payment')
inv3=SALE([{'method':'CARD','amount':None,'ref':'MANUAL-123'}]); ok(inv3['tenders'][0]['ref']=='MANUAL-123','the manual way still works: the cashier types the reference')
lg=c(f'/pos/terminal-payments?from={d}&to={d}'); T=lg['totals']
ok(T['unlinked']>=3 and T['declined']>=4 and T['errors']>=2 and near(T['approved'],sum(x['amount'] for x in lg['rows'] if x['status']=='APPROVED' and not x['isTest'])) and [x for x in lg['rows'] if x['id']==pa['id']][0]['invoiceNumber']==inv['number'],f"the log totals the day and counts payments approved with no invoice ({T['unlinked']})")
bal=lambda key: (lambda r: round(float(r[0]['closingDr'])-float(r[0]['closingCr']),2) if r else 0.0)([x for x in c(f'/reports/trial-balance?from=2000-01-01&to={d}')['rows'] if x['id']==acc[key]['id']])
ok(near(bal('CARD_CLEARING'),tot+half+tot) and c('/reports/integrity')['ok'],'the card clearing account holds the three card parts, and the books tie')
# ── reports ──
rt=c(f'/reports/run/pos.terminals?from={d}&to={d}&groupBy=terminal'); row=[x for x in rt['rows'] if x['grp']=='محاكي الكاشير 1'][0]
ok(row['approved']>=3 and near(row['amount'],sum(x['amount'] for x in lg['rows'] if x['terminalName']=='محاكي الكاشير 1' and x['status']=='APPROVED' and not x['isTest'])) and row['declined']>=1,'the report centre: terminal payments by terminal, tests left out')
ok(len(c(f'/reports/run/pos.terminals?from={d}&to={d}')['rows'])==len([x for x in lg['rows'] if not x['isTest']]),'and in detail, one line per request')
# ── who may do what ──
st=str(time.time_ns()); c('/users',{'email':f'cash{st}@t.sa','fullName':'الكاشير','password':'Passw0rd!','role':'POS_ONLY'})
tc=call('/auth/login',{'email':f'cash{st}@t.sa','password':'Passw0rd!'})['token']; k=lambda *a,**kw: call(*a,tok=tc,**kw)
lk=k('/pos/terminals')['terminals']; ok(len(lk)==3 and all('config' not in x and 'hasSecret' not in x for x in lk),'a cashier sees the working terminals by name, not their description')
refused(403,lambda: k('/pos/terminals',{'name':'y','driver':'SIMULATOR'}),'and cannot define one')
ok(k('/pos/terminal-payments',{'terminalId':sim['id'],'amount':5})['payment']['status']=='APPROVED','but takes payments on them')
refused(403,lambda: k(f"/pos/terminal-payments/{c('/pos/terminal-payments',{'terminalId':lo['id'],'amount':5})['payment']['id']}/result",{'ok':True,'body':{'result':{'code':'00'}}}),'a result is reported by whoever started the payment')
c(f"/pos/terminals/{sim['id']}",{'name':'محاكي الكاشير 1','driver':'SIMULATOR','isActive':False},m='PUT')
refused(400,lambda: k('/pos/terminal-payments',{'terminalId':sim['id'],'amount':5}),'a stopped terminal takes nothing')
ok(c(f"/pos/terminals/{lo['id']}",None,'DELETE')['ok'] and c(f"/pos/terminal-payments/{f7['id']}")['terminalName']=='Geidea الكاشير 2','deleting a terminal keeps the record of its payments')
print('FAILS', lib.fails); sys.exit(1 if lib.fails else 0)
