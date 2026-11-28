"""3.60: the review before a VAT return is filed — each thing that would make the return wrong or hard to defend is
found, counted and named, and a clean period is reported ready."""
import sys, os, time, datetime; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import *
import lib
EG='3200' in B; R=0.14 if EG else 0.15
t=register('r360'); c=lambda *a,**k: call(*a,tok=t,**k)
A=c('/accounts')['rows']; acc={x.get('systemKey'):x for x in A if x.get('systemKey')}; y=time.strftime('%Y')
D=lambda n=0: (datetime.date.today()+datetime.timedelta(days=n)).isoformat(); d=D(); frm=D(-20)
ADDR={'street':'طريق الملك فهد','buildingNo':'1234','district':'العليا','city':'الرياض','postalCode':'12211','phone':'0501234567'}
RV=lambda: c(f'/vat/review?from={frm}&to={d}'); item=lambda r,k: [x for x in r['items'] if x['key']==k][0]
c('/journals',{'date':D(-25),'memo':'رأس المال','lines':[{'accountId':acc['BANK']['id'],'debit':500000,'credit':0},{'accountId':acc['CAPITAL']['id'],'debit':0,'credit':500000}]})
sup=c('/partners',{'name':'مورد','isSupplier':True,'kind':'COMPANY','vatNumber':'300000000000003' if not EG else '200000001',**ADDR})
cu=c('/partners',{'name':'زبون','isCustomer':True,'kind':'INDIVIDUAL','phone':'0501234567'})
p=c('/products',{'name':'صنف','sku':'P1','type':'STOCK','salePrice':100,'purchasePrice':50,'taxCode':'S'})
def inv(direction,pid,qty,price,post=True,**k):
    x=c('/invoices',{'direction':direction,'kind':'INVOICE','date':D(-5),'partnerId':pid,'lines':[{'productId':p['id'],'qty':qty,'unitPrice':price,'taxCode':'S'}],**k})
    return c(f"/invoices/{x['id']}/post",{}) if post else x
r=RV(); ok(r['ready'] and r['blocks']==0 and r['warns']==0 and len(r['items'])>=8,'an empty period is ready: every line of the review is clear')
inv('PURCHASE',sup['id'],100,50,supplierRef='INV-1001'); inv('SALE',cu['id'],10,100)
r=RV(); bad=[x['key'] for x in r['items'] if x['level']!='ok' and x['key']!='einvoice']
ok(not bad and near(r['outputVat'],1000*R) and near(r['inputVat'],5000*R) and near(r['net'],1000*R-5000*R),f'a purchase with its supplier invoice number and a sale: nothing to review, and the return figures are shown {bad}')
ok(item(r,'ledger')['level']=='ok','documents tie to the VAT accounts')
b2=inv('PURCHASE',sup['id'],10,50)
r=RV(); x=item(r,'supplierRef'); ok(x['level']=='warn' and x['count']==1 and x['sample']==[b2['number']],'a purchase with VAT and no supplier invoice number is named')
inv('PURCHASE',sup['id'],5,50,supplierRef='INV-1001')
x=item(RV(),'duplicates'); ok(x['level']=='warn' and x['count']==1,'the same supplier invoice number entered twice is found')
dr=inv('SALE',cu['id'],1,100,post=False)
x=item(RV(),'drafts'); ok(x['level']=='warn' and x['count']==1 and dr['number'] in x['sample'],'an unposted document dated in the period is listed')
c(f"/invoices/{dr['id']}",None,'DELETE'); ok(item(RV(),'drafts')['level']=='ok','and clears once it is removed')
ok(item(RV(),'ledger')['level']=='ok' and RV()['blocks']==0,'still nothing blocking')
c('/journals',{'date':D(-3),'memo':'قيد يدوي على الضريبة','lines':[{'accountId':acc['VAT_IN']['id'],'debit':75,'credit':0},{'accountId':acc['BANK']['id'],'debit':0,'credit':75}]})
r=RV(); x=item(r,'ledger'); ok(x['level']=='block' and r['blocks']==1 and not r['ready'] and 'أستاذ' in x['detail'],'a manual entry on the VAT account: documents no longer tie to the ledger → blocking, with both figures')
c('/expenses',{'date':D(-4),'accountId':acc['RENT']['id'],'description':'إيجار','amount':1000,'taxCode':'S','amountIncludesVat':False,'payAccountId':acc['BANK']['id']})
x=item(RV(),'expenseVat'); ok(x['level']=='warn' and x['count']==1 and str(round(1000*R)) in x['detail'],'an expense whose VAT was deducted with no supplier tax number is counted with its VAT')
other=register('r360b'); ro=call(f'/vat/review?from={frm}&to={d}',tok=other); ok(ro['ready'] and ro['warns']==0,'another establishment sees only its own period')
c('/vat/returns',{'from':frm,'to':d})
r=RV(); ok(item(r,'filed')['level']=='block' and r['blocks']>=1,'a period that overlaps a filed return is flagged')
ok(item(c(f"/vat/review?from={D(1)}&to={D(20)}"),'filed')['level']=='ok','the next period is not')
print('FAILS', lib.fails); sys.exit(1 if lib.fails else 0)
