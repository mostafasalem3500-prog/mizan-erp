"""3.74: the customer credit scorecard, the year-end forecast and basket analysis — each in a fresh company with
made-up figures, every expected number worked out by hand beside it (both editions)."""
import sys, os, datetime; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import *
import lib
EG = '3200' in B
T = datetime.date.today(); d = lambda n: (T - datetime.timedelta(days=n)).isoformat(); TD = T.isoformat()
def refused(code, fn, name):
    try: fn(); ok(False, name)
    except E as e: ok(str(code) in str(e)[:3], name + ' → ' + str(e)[:100])
def setup(prefix):
    t = register(prefix); c = lambda *a, **k: call(*a, tok=t, **k)
    acc = {x.get('systemKey'): x for x in c('/accounts')['rows'] if x.get('systemKey')}
    return t, c, acc
def sale(c, pid, prod, amount, date, dueDays):
    due = (datetime.date.fromisoformat(date) + datetime.timedelta(days=dueDays)).isoformat()
    i = c('/invoices', {'direction': 'SALE', 'kind': 'INVOICE', 'date': date, 'dueDate': due, 'partnerId': pid, 'lines': [{'productId': prod['id'], 'qty': 1, 'unitPrice': amount, 'taxCode': 'Z'}]})
    return c(f"/invoices/{i['id']}/post", {})

# ═════════ 1. the customer credit scorecard ═════════
t, c, acc = setup('r374c')
SV = c('/products', {'name': 'خدمة توريد', 'sku': 'CR1', 'type': 'SERVICE', 'salePrice': 1000, 'taxCode': 'Z'})
A = c('/partners', {'name': 'عميل منتظم السداد', 'isCustomer': True, 'kind': 'INDIVIDUAL', 'phone': '0552000001', 'paymentTerms': 30})
Bc = c('/partners', {'name': 'عميل متأخر السداد', 'isCustomer': True, 'kind': 'INDIVIDUAL', 'phone': '0552000002', 'paymentTerms': 15, 'creditLimit': 10000})
def pay(pid, date, allocs): c('/payments', {'direction': 'IN', 'partnerId': pid, 'date': date, 'amount': sum(a for _, a in allocs), 'accountId': acc['BANK']['id'], 'allocations': [{'invoiceId': i['id'], 'amount': a} for i, a in allocs]})
a1 = sale(c, A['id'], SV, 1000, d(100), 30); a2 = sale(c, A['id'], SV, 2000, d(60), 30); sale(c, A['id'], SV, 1500, d(20), 30)
pay(A['id'], d(80), [(a1, 1000)]); pay(A['id'], d(40), [(a2, 2000)])     # both 20 days after the invoice, 10 days before the due date
b1 = sale(c, Bc['id'], SV, 2000, d(120), 15); b2 = sale(c, Bc['id'], SV, 3000, d(90), 15); sale(c, Bc['id'], SV, 1000, d(10), 15)
pay(Bc['id'], d(75), [(b1, 2000)])                                          # 45 days after, 30 late
pay(Bc['id'], d(30), [(b2, 1000)])                                          # 60 days after, 45 late; 2,000 still owed, due 75 days ago
r = c('/customers/credit-score'); by = {x['name']: x for x in r['rows']}
a, b = by['عميل منتظم السداد'], by['عميل متأخر السداد']
# A: 3,000 paid, all by the due date, 20 days on average; nothing overdue; two invoices paid
ok(a['onTimePct'] == 100 and a['avgDaysToPay'] == 20 and a['avgDaysLate'] == 0 and a['overdue'] == 0 and a['paidInvoices'] == 2 and near(a['volume'], 4500), f"A: paid 3,000 on time in 20 days on average, sold 4,500 — got {a['onTimePct']}/{a['avgDaysToPay']}/{a['volume']}")
# score = (40 × 100 + 30 × 100 + 20 × 100 + 10 × 20) ÷ 100 = 92 → A; limit = 4,500 ÷ 12 × 2 = 750 → 1,000 to the nearest 500; no limit today and a good payer: left as he is
ok(a['score'] == 92 and a['grade'] == 'A' and a['suggestedLimit'] == 1000 and a['action'] == 'NONE', f"A scores 92 (A), suggested 1,000, no limit needed — got {a['score']} {a['grade']} {a['suggestedLimit']} {a['action']}")
# B: (2,000 × 45 + 1,000 × 60) ÷ 3,000 = 50 days to pay; late (2,000 × 30 + 1,000 × 45) ÷ 3,000 = 35 → lateness 0; none on time
ok(b['onTimePct'] == 0 and b['avgDaysToPay'] == 50 and b['avgDaysLate'] == 35 and b['parts']['lateness'] == 0, f"B: 50 days to pay on average, 35 late, nothing on time — got {b['avgDaysToPay']}/{b['avgDaysLate']}")
# overdue 2,000 of 6,000 sold → 100 − 2,000 ÷ 6,000 × 200 = 33; score = (0 + 0 + 20 × 33.3 + 10 × 20) ÷ 100 = 8.7 → 9 → D
ok(near(b['overdue'], 2000) and b['maxOverdueDays'] == 75 and b['parts']['overdue'] == 33 and b['score'] == 9 and b['grade'] == 'D', f"B owes 2,000 overdue for 75 days: score 9 (D) — got {b['overdue']}/{b['maxOverdueDays']}/{b['score']}")
# limit = 6,000 ÷ 12 × ½ = 250 → 500 at least; his limit of 10,000 is too high
ok(b['suggestedLimit'] == 500 and b['action'] == 'LOWER' and r['totals']['lower'] == 1, 'B’s 10,000 limit: lower to 500 (half a month of his 500 a month)')
ok(r['rows'][0]['name'] == 'عميل منتظم السداد' and near(r['totals']['overdue'], 2000), 'the good payer ranks first; 2,000 overdue in all')
res = c('/customers/credit-score/apply', {'items': [{'partnerId': Bc['id'], 'limit': 500}]})
ok(res['updated'] == 1 and [x for x in c('/customers/credit-score')['rows'] if x['name'] == 'عميل متأخر السداد'][0]['action'] == 'KEEP', 'the suggested limit applied: B now at 500, suggestion kept')
refused(400, lambda: c('/customers/credit-score/apply', {'items': []}), 'applying with no customer chosen')
refused(400, lambda: c('/customers/credit-score/apply', {'items': [{'partnerId': Bc['id'], 'limit': -5}]}), 'a negative limit')
ans = c('/ai/chat', {'text': 'من العملاء المتعثرين؟'})['view'][-1]['text']
ok('التقييم الائتماني' in ans and 'عميل متأخر السداد' in ans, 'the assistant names the customer who pays late')

# ═════════ 2. the year-end forecast ═════════
t, c, acc = setup('r374y')
Y = T.year - 1   # a year fully past, so the test does not depend on today's month
def month(y, m, rev, cogs, opex):
    dt = f'{y}-{m:02d}-15'; net = rev - cogs - opex
    lines = [{'accountId': acc['SALES']['id'], 'debit': 0, 'credit': rev}, {'accountId': acc['COGS']['id'], 'debit': cogs, 'credit': 0}, {'accountId': acc['RENT']['id'], 'debit': opex, 'credit': 0},
             {'accountId': acc['BANK']['id'], 'debit': max(net, 0), 'credit': max(-net, 0)}]
    c('/journals', {'date': dt, 'memo': f'شهر {y}-{m}', 'lines': [l for l in lines if l['debit'] or l['credit']]})
for m in range(1, 13): month(Y - 1, m, 1000 * m, 400 * m, 2000)        # last year: revenue 1,000 × month, cost 40%, rent 2,000
for m in range(1, 4): month(Y, m, 1200 * m, 480 * m, 2000)             # this year's first quarter: 20% more sales, same rent
f = c(f'/year-end-forecast?year={Y}&asOf={Y}-04-15')
ok(f['closedMonths'] == 3 and f['months'][2]['actual'] and not f['months'][3]['actual'], 'three closed months, April onward forecast')
ok(f['method']['revenue']['kind'] == 'SEASONAL' and f['method']['revenue']['growthPct'] == 20 and f['method']['opex']['growthPct'] == 0, 'revenue 7,200 against 6,000 last year → +20%; rent unchanged')
L = f['totals']['landing']
# revenue 7,200 + 1.2 × (4 + … + 12) × 1,000 = 7,200 + 86,400 = 93,600; cost 40% = 37,440; rent 24,000 → profit 32,160
ok(near(L['revenue'], 93600) and near(L['cogs'], 37440) and near(L['opex'], 24000) and near(L['profit'], 32160), f"the year lands at 93,600 − 37,440 − 24,000 = 32,160 — got {L}")
ok(near(f['months'][11]['revenue'], 14400) and near(f['totals']['lastYear']['profit'], 78000 - 31200 - 24000) and f['totals']['budget'] is None, 'December forecast 12,000 × 1.2 = 14,400; last year’s profit 22,800; no approved budget')
g = c(f'/year-end-forecast?year={Y - 1}&asOf={Y - 1}-04-15')
# a year with no year before it: the rest at the average of the last three closed months (1,000 + 2,000 + 3,000) ÷ 3 = 2,000
ok(g['method']['revenue']['kind'] == 'RUN_RATE' and near(g['totals']['landing']['revenue'], 6000 + 9 * 2000), 'with no year before: revenue 6,000 + 9 × 2,000 = 24,000 at the recent run-rate')
refused(400, lambda: c('/year-end-forecast?year=1500'), 'a year out of range')

# ═════════ 3. basket analysis ═════════
t, c, acc = setup('r374b')
cu = c('/partners', {'name': 'عميل السلة', 'isCustomer': True, 'kind': 'INDIVIDUAL', 'phone': '0552000003'})
P = [c('/products', {'name': n, 'sku': f'BK{i}', 'type': 'SERVICE', 'salePrice': 10, 'taxCode': 'Z'}) for i, n in enumerate(['قهوة', 'كيك', 'عصير', 'ماء'])]
for k, items in enumerate([[0, 1], [0, 1], [0, 1, 2], [0], [2, 3], [2], [3], [1]]):
    i = c('/invoices', {'direction': 'SALE', 'kind': 'INVOICE', 'date': d(10 + k), 'partnerId': cu['id'], 'lines': [{'productId': P[x]['id'], 'qty': 1, 'unitPrice': 10, 'taxCode': 'Z'} for x in items]}); c(f"/invoices/{i['id']}/post", {})
bk = c(f'/sales/basket?from={d(30)}&to={TD}&minCount=2')
# 8 invoices: قهوة in 4, كيك in 4, together in 3 → 3 ÷ 8 = 37.5%; 75% of each; lift 3 × 8 ÷ (4 × 4) = 1.5
p = bk['pairs']
ok(bk['invoices'] == 8 and len(p) == 1 and {p[0]['a']['name'], p[0]['b']['name']} == {'قهوة', 'كيك'} and p[0]['together'] == 3, f"8 invoices; only قهوة + كيك met twice or more (3 times) — got {[(x['a']['name'], x['b']['name'], x['together']) for x in p]}")
ok(p and p[0]['supportPct'] == 37.5 and p[0]['confAB'] == 75 and p[0]['confBA'] == 75 and p[0]['lift'] == 1.5, 'in 37.5% of invoices, 75% each way, 1.5 times chance')
ok(len(bk['bundles']) == 1 and '75%' in bk['bundles'][0]['text'], 'suggested as a bundle')
ok(len(c(f'/sales/basket?from={d(30)}&to={TD}&minCount=4')['pairs']) == 0, 'none met four times')
refused(400, lambda: c('/sales/basket?from=2020-01-01&to=2026-01-01'), 'a period over two years')
ans = c('/ai/chat', {'text': 'ما الأصناف التي تشترى معا؟'})['view'][-1]['text']
ok('تُشترى معاً' in ans and 'قهوة' in ans, 'the assistant lists the pair')
print('FAILS', lib.fails); sys.exit(1 if lib.fails else 0)
