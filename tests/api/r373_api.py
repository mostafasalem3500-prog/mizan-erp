"""3.73: the decision simulator, the supplier scorecard, customers due to buy, and the staff cost forecast — each in a
fresh company with made-up figures, every expected number worked out by hand beside it (both editions)."""
import sys, os, datetime; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import *
import lib
EG = '3200' in B
T = datetime.date.today(); d = lambda n: (T - datetime.timedelta(days=n)).isoformat(); TD = T.isoformat()
def refused(code, fn, name):
    try: fn(); ok(False, name)
    except E as e: ok(str(code) in str(e)[:3], name + ' → ' + str(e)[:100])
ADDR = {'street': 'طريق الملك فهد', 'buildingNo': '1234', 'district': 'العليا', 'city': 'الرياض', 'postalCode': '12211', 'phone': '0501234567'}
def setup(prefix):
    t = register(prefix); c = lambda *a, **k: call(*a, tok=t, **k)
    acc = {x.get('systemKey'): x for x in c('/accounts')['rows'] if x.get('systemKey')}
    c('/journals', {'date': f'{T.year}-01-01', 'memo': 'رأس المال', 'lines': [{'accountId': acc['BANK']['id'], 'debit': 500000, 'credit': 0}, {'accountId': acc['CAPITAL']['id'], 'debit': 0, 'credit': 500000}]})
    return t, c, acc
def inv(c, direction, pid, lines, date, kind='INVOICE', **k):
    i = c('/invoices', {'direction': direction, 'kind': kind, 'date': date, 'partnerId': pid, 'lines': lines, **k}); return c(f"/invoices/{i['id']}/post", {})
L = lambda p, q, u: {'productId': p['id'], 'qty': q, 'unitPrice': u, 'taxCode': 'S'}
VAT = (lambda n: f'2000000{n:02d}') if EG else (lambda n: f'3{n:013d}3')

# ═════════ 1. the decision simulator ═════════
t, c, acc = setup('r373w')
sup = c('/partners', {'name': 'مورد المحاكاة', 'isSupplier': True, 'kind': 'COMPANY', 'vatNumber': VAT(1), **ADDR})
cus = c('/partners', {'name': 'عميل المحاكاة', 'isCustomer': True, 'kind': 'COMPANY', 'vatNumber': VAT(2), **ADDR})
P = c('/products', {'name': 'صنف المحاكاة', 'sku': 'W1', 'type': 'STOCK', 'salePrice': 100, 'purchasePrice': 60, 'taxCode': 'S'})
inv(c, 'PURCHASE', sup['id'], [L(P, 100, 60)], d(40), supplierRef='W-1')
inv(c, 'SALE', cus['id'], [L(P, 50, 100)], d(30))
c('/expenses', {'date': d(20), 'accountId': acc['RENT']['id'], 'description': 'إيجار', 'amount': 1000, 'taxCode': 'S', 'amountIncludesVat': False, 'payAccountId': acc['BANK']['id']})
F, TO = d(60), TD; days = 61
w = c(f'/what-if?from={F}&to={TO}')
# sales 50 × 100 = 5,000; cost of sales 50 × 60 = 3,000 (variable); rent 1,000 (fixed) → profit 1,000
b = w['base']
ok(near(b['sales'], 5000) and near(b['variable'], 3000) and near(b['fixed'], 1000) and near(b['profit'], 1000), f"the base: sales 5,000 − variable 3,000 − fixed 1,000 = profit 1,000 — got {b['sales']}/{b['variable']}/{b['fixed']}/{b['profit']}")
# break-even = fixed ÷ contribution ratio = 1,000 ÷ (2,000 / 5,000) = 2,500 for the 61 days
ok(near(b['breakEven'], 2500) and near(b['breakEvenMonthly'], round(2500 / days * 30.4375, 2)) and b['safety'] == 50, 'break-even 1,000 ÷ 40% = 2,500 for the period (safety (5,000 − 2,500) ÷ 5,000 = 50%)')
ok(w['defaultBehavior'] == 2, 'both expense accounts carry the default behaviour (cost of sales variable, rent fixed)')
w = c(f'/what-if?from={F}&to={TO}&pricePct=10&volumePct=-10')
s = w['scenario']
# sales 5,000 × 1.1 × 0.9 = 4,950; variable 3,000 × 0.9 = 2,700; fixed 1,000 → profit 1,250; break-even 1,000 ÷ (2,250/4,950) = 2,200
ok(near(s['sales'], 4950) and near(s['variable'], 2700) and near(s['profit'], 1250) and near(s['breakEven'], 2200) and near(w['change']['profit'], 250), 'prices +10% with 10% fewer units: sales 4,950, variable 2,700, profit 1,250 (+250), break-even 2,200')
# the volume that keeps today's profit at the new price: (1,000 + 1,000) ÷ (5,000 × 1.1 − 3,000) − 1 = 2,000 ÷ 2,500 − 1 = −20%
ok(w['volumeForSameProfit'] == -20, f"at +10% prices the units may fall 20% before profit drops — got {w['volumeForSameProfit']}")
cell = [x for r in w['grid'] if r['pricePct'] == -10 for x in r['cells'] if x['volumePct'] == 20][0]
# the grid replaces price and volume: 5,000 × 0.9 × 1.2 = 5,400 − 3,000 × 1.2 = 3,600 − 1,000 = 800
ok(near(cell['profit'], 800), 'the sensitivity grid: prices −10% and units +20% → 5,400 − 3,600 − 1,000 = 800')
w = c(f'/what-if?from={F}&to={TO}&hires=2&hireCost=3000&fixedMonthly=500&dsoDays=10')
s = w['scenario']  # (500 + 2 × 3,000) per month × 61/30.4375 months
added = round((500 + 2 * 3000) * days / 30.4375, 2)
ok(near(s['addedFixed'], added, 0.02) and near(s['fixed'], 1000 + added, 0.02), f'two hires at 3,000 and 500 new rent a month over {days} days add {added} of fixed cost')
ok(near(w['cashTied'], round(5000 / days * 10, 2), 0.02), '10 more days to collect ties up 5,000 ÷ 61 × 10 in customer balances')
ok(any('موظفان جديدان يضيف' in x for x in w['say']), 'the explanation names the two new employees in Arabic')
refused(400, lambda: c('/what-if?pricePct=150'), 'a price change above 100%')
refused(400, lambda: c('/what-if?hires=1'), 'a hire without its monthly cost')
sv = c('/what-if/scenarios', {'name': 'رفع الأسعار', 'levers': {'pricePct': 10, 'volumePct': -10}})
lst = c('/what-if/scenarios'); ok(len(lst) == 1 and lst[0]['levers']['pricePct'] == 10 and lst[0]['name'] == 'رفع الأسعار', 'a scenario saved with its levers')
c(f"/what-if/scenarios/{sv['id']}", m='DELETE'); ok(c('/what-if/scenarios') == [], 'and deleted')
a = c('/ai/chat', {'text': 'لو رفعت الأسعار 10% وقلت المبيعات 10%'})['view'][-1]['text']
ok('محاكاة' in a and '1,250.00' in a, 'the assistant runs the simulation from the sentence: profit 1,250')

# ═════════ 2. the supplier scorecard ═════════
t, c, acc = setup('r373s')
A = c('/partners', {'name': 'مورد أ', 'isSupplier': True, 'kind': 'COMPANY', 'vatNumber': VAT(3), **ADDR})
Bs = c('/partners', {'name': 'مورد ب', 'isSupplier': True, 'kind': 'COMPANY', 'vatNumber': VAT(4), **ADDR})
X = c('/products', {'name': 'صنف س', 'sku': 'X1', 'type': 'STOCK', 'salePrice': 200, 'purchasePrice': 100, 'taxCode': 'S'})
Y = c('/products', {'name': 'صنف ص', 'sku': 'Y1', 'type': 'STOCK', 'salePrice': 300, 'purchasePrice': 200, 'taxCode': 'S'})
Z = c('/products', {'name': 'صنف ع', 'sku': 'Z1', 'type': 'STOCK', 'salePrice': 90, 'purchasePrice': 50, 'taxCode': 'S'})
due = lambda dt, k: (datetime.date.fromisoformat(dt) + datetime.timedelta(days=k)).isoformat()
inv(c, 'PURCHASE', A['id'], [L(X, 10, 100)], d(60), supplierRef='A-1', dueDate=due(d(60), 30))
a2 = inv(c, 'PURCHASE', A['id'], [L(X, 10, 104)], d(20), supplierRef='A-2', dueDate=due(d(20), 30))
inv(c, 'PURCHASE', A['id'], [L(X, 1, 104)], d(10), kind='CREDIT_NOTE', originId=a2['id'], reason='تالف')
inv(c, 'PURCHASE', Bs['id'], [L(X, 20, 100)], d(30), supplierRef='B-1', dueDate=due(d(30), 45))
def order(pid, lines, date, dueDate):
    o = c('/invoices', {'direction': 'PURCHASE', 'kind': 'ORDER', 'date': date, 'dueDate': dueDate, 'partnerId': pid, 'lines': lines}); return o
oa = order(A['id'], [L(Y, 5, 200)], d(25), d(15)); dr = c(f"/invoices/{oa['id']}/convert", {'kind': 'INVOICE'}); c(f"/invoices/{dr['id']}/post", {'supplierRef': 'A-3'})
ob = order(Bs['id'], [L(Z, 2, 50)], d(10), due(TD, 5)); dr = c(f"/invoices/{ob['id']}/convert", {'kind': 'INVOICE'}); c(f"/invoices/{dr['id']}/post", {'supplierRef': 'B-2'})
order(A['id'], [L(Y, 1, 200)], d(20), d(5))  # an order past its date, never received
sc = c('/suppliers/scorecard')
ra = [x for x in sc['suppliers'] if x['name'] == 'مورد أ'][0]; rb = [x for x in sc['suppliers'] if x['name'] == 'مورد ب'][0]
# A: spend 1,000 + 1,040 + 1,000 (the order of ص) = 3,040; returned 104 → 3.4% → quality 100 − 34 = 66
ok(near(ra['spend'], 3040) and near(ra['returns'], 104) and ra['returnsPct'] == 3.4 and ra['parts']['quality'] == 66, f"supplier A: purchases 3,040, returned 104 = 3.4% → quality 66 — got {ra['spend']}/{ra['returnsPct']}/{ra['parts']['quality']}")
# A paid 2,040 ÷ 20 = 102 a unit of س against B's 100 → +2.0% → price 70 − 10 = 60; its price went 100 → 104 = +4.0% → stability 80
ok(ra['priceIndex'] == 2.0 and ra['parts']['price'] == 60 and ra['drift'] == 4.0 and ra['parts']['stability'] == 80, 'A charged 102 against B’s 100 (+2.0% → 60) and raised 100 → 104 (+4.0% → 80)')
# A's order dated 25 days ago, due 15 days ago, received today: 25 days, late → 0% on time; credit 30, 30 and 0 days → 20 → 33
ok(ra['leadDays'] == 25 and ra['onTimePct'] == 0 and ra['termsDays'] == 20 and ra['parts']['terms'] == 33 and ra['lateOpenOrders'] == 1, 'A: received its order in 25 days, after the date (0% on time), 20 days of credit on average, one order overdue')
# score = (30×60 + 25×66 + 20×0 + 15×80 + 10×33.3) ÷ 100 = 49.8 → 50 → C
ok(ra['score'] == 50 and ra['grade'] == 'C', f"A scores (1,800 + 1,650 + 0 + 1,200 + 333) ÷ 100 = 50 → C — got {ra['score']} {ra['grade']}")
# B: 100 against A's 102 → −2.0% → 80; no returns → 100; on time → 100; no price drift (one purchase each) → left out; credit (45 + 0) ÷ 2 = 22.5 → 37.5
# score = (30×80 + 25×100 + 20×100 + 10×37.5) ÷ 85 = 7,275 ÷ 85 = 85.6 → 86 → A
ok(rb['priceIndex'] == -2.0 and rb['onTimePct'] == 100 and rb['leadDays'] == 10 and rb['drift'] is None and rb['score'] == 86 and rb['grade'] == 'A', f"B scores 7,275 ÷ 85 = 86 → A (stability left out, its weight shared) — got {rb['score']} {rb['grade']}")
ok(sc['suppliers'][0]['name'] == 'مورد ب' and rb['rank'] == 1 and ra['rank'] == 2, 'B ranks first')
sv = sc['savings']
# A's last price 104, B's last 100 (under 104 × 0.98): A's 20 units would have cost 4 less each → 80
ok(len(sv) == 1 and sv[0]['supplier'] == 'مورد أ' and sv[0]['cheaperSupplier'] == 'مورد ب' and near(sv[0]['saving'], 80) and sv[0]['pct'] == 3.8 and near(sc['totals']['savings'], 80), 'saving: س from B at 100 instead of 104 × 20 units = 80 (3.8%)')
card = c(f"/suppliers/{A['id']}/scorecard")
px = [p for p in card['supplier']['products'] if p['name'] == 'صنف س'][0]
ok(px['vsOthers'] == 2.0 and near(px['others'], 100) and near(px['avg'], 102) and len(card['late']) == 1 and card['late'][0]['daysLate'] == 5, 'A’s card: س at 102 against 100 elsewhere, and its order 5 days late')
a = c('/ai/chat', {'text': 'قيم الموردين'})['view'][-1]['text']
ok('تقييم الموردين' in a and 'مورد ب' in a and '80.00' in a, 'the assistant ranks the suppliers and names the saving of 80')

# ═════════ 3. customers due to buy ═════════
t, c, acc = setup('r373c')
SV = c('/products', {'name': 'خدمة الصيانة', 'sku': 'SV1', 'type': 'SERVICE', 'salePrice': 100, 'taxCode': 'S'})
def cust(name, phone): return c('/partners', {'name': name, 'isCustomer': True, 'kind': 'INDIVIDUAL', 'phone': phone})
def buy(p, days_ago, amount): inv(c, 'SALE', p['id'], [{'productId': SV['id'], 'qty': 1, 'unitPrice': amount, 'taxCode': 'S'}], d(days_ago))
c1 = cust('عميل منتظم', '0551110001'); [buy(c1, n, a) for n, a in ((90, 100), (60, 200), (30, 300))]   # every 30 days, last 30 days ago → due today
c2 = cust('عميل متأخر', '0551110002'); [buy(c2, n, 500) for n in (100, 80, 60)]                    # every 20 days, 60 days since: > 1.5 × 20 → late
c3 = cust('عميل قريب', '0551110003'); [buy(c3, n, 150) for n in (26, 16, 6)]                        # every 10 days, 6 since → due in 4 days
c4 = cust('عميل منقطع', '0551110004'); [buy(c4, n, 80) for n in (130, 120, 110)]                    # every 10 days, 110 since: > 3 × 10 → lost
c5 = cust('عميل مرتين', '0551110005'); [buy(c5, n, 900) for n in (40, 20)]                          # two purchases: not regular yet
r = c('/customers/due')
by = {x['name']: x for x in r['rows']}
ok(by.get('عميل منتظم', {}).get('status') == 'DUE' and by['عميل منتظم']['everyDays'] == 30 and by['عميل منتظم']['sinceDays'] == 30 and near(by['عميل منتظم']['avgValue'], 200), 'buys every 30 days, last 30 days ago: due — average order (100 + 200 + 300) ÷ 3 = 200')
ok(by.get('عميل متأخر', {}).get('status') == 'LATE' and by['عميل متأخر']['overdueDays'] == 40, 'every 20 days, 60 days since: late, 40 days past its date')
ok(by.get('عميل قريب', {}).get('status') == 'SOON' and by['عميل قريب']['daysLeft'] == 4, 'every 10 days, 6 since: coming up in 4 days')
ok(by.get('عميل منقطع', {}).get('status') == 'LOST', 'every 10 days, 110 since (more than three times): probably lost')
ok('عميل مرتين' not in by, 'two purchases are not a habit yet')
T3 = r['totals']
ok(T3['due'] == 1 and T3['soon'] == 1 and T3['late'] == 1 and T3['lost'] == 1 and near(T3['dueValue'], 200 + 150) and near(T3['atRisk'], 500 + 80), 'totals: due 200 + coming up 150 = 350 expected; late 500 + lost 80 = 580 at risk')
ok(by['عميل منتظم']['usual'] == ['خدمة الصيانة'] and 'عميل منتظم' in by['عميل منتظم']['message'] and 'خدمة الصيانة' in by['عميل منتظم']['message'], 'what each usually buys, named in a ready message')
ok(not c('/customers/due?ahead=3')['totals']['soon'], 'with a 3-day window the one due in 4 days is not listed yet')
a = c('/ai/chat', {'text': 'من العملاء الذين حان موعد شرائهم؟'})['view'][-1]['text']
ok('حان موعد' in a and 'عميل منتظم' in a and 'عميل متأخر' in a, 'the assistant lists who is due and who is late')

# ═════════ 4. the staff cost forecast ═════════
t, c, acc = setup('r373h')
LOCAL = 'EGYPTIAN' if EG else 'SAUDI'
e1 = c('/employees', {'name': 'موظف قديم', 'nationality': LOCAL, 'hireDate': '2024-01-01', 'basic': 10000, 'housing': 2500, 'transport': 500, 'otherAllow': 0, 'gosi': True, 'gosiRegDate': '2024-01-01'})
e2 = c('/employees', {'name': 'موظف جديد النظام', 'nationality': LOCAL, 'hireDate': '2025-01-01', 'basic': 8000, 'housing': 2000, 'transport': 0, 'otherAllow': 0, 'gosi': True, 'gosiRegDate': '2025-01-01'})
if EG: e3 = c('/employees', {'name': 'موظف أجره مرتفع', 'nationality': LOCAL, 'hireDate': '2024-01-01', 'basic': 16000, 'housing': 4000, 'transport': 0, 'otherAllow': 0, 'gosi': True})
def addm(dt, k):
    y, m = dt.year + (dt.month - 1 + k) // 12, (dt.month - 1 + k) % 12 + 1; return datetime.date(y, m, 1)
def mend(dt): return addm(dt, 1) - datetime.timedelta(days=1)
first = T.replace(day=1); months = [addm(first, i) for i in range(12)]
raise_on = addm(first, 3)  # the raise takes effect on the first day of the fourth month
c(f"/hr/employees/{e2['id']}/salary-change", {'effectiveDate': raise_on.isoformat(), 'basic': 9000, 'reason': 'ترقية'})
f = c('/hr/cost-forecast')
ok(f['from'] == first.isoformat()[:7] and len(f['months']) == 12 and all(m['headcount'] == (3 if EG else 2) for m in f['months']), 'twelve months from this one, every employee in each')
# pay: 13,000 × 12 + 10,000 for the three months before the raise and 11,000 for the nine after (+ the high earner 20,000 × 12 in Egypt)
pay = 13000 * 12 + 10000 * 3 + 11000 * 9 + (20000 * 12 if EG else 0)
ok(near(f['totals']['pay'], pay), f"pay with the scheduled raise: {pay:,} — got {f['totals']['pay']}")
yrs = lambda a, b: (b - a).days / 365.25
H1, H2 = datetime.date(2024, 1, 1), datetime.date(2025, 1, 1)
startEnd, lastEnd = first - datetime.timedelta(days=1), mend(months[-1])
if not EG:
    # GOSI: the old scheme 9% + 0.75% + 2% = 11.75% on basic + housing; the new one pension 10% (10.5% from July 2027, 11% from July 2028) + 0.75% + 2%
    pension = lambda m: 11.0 if m >= datetime.date(2028, 7, 1) else 10.5 if m >= datetime.date(2027, 7, 1) else 10.0 if m >= datetime.date(2026, 7, 1) else 9.5
    ins = sum(12500 * 0.1175 for m in months) + sum((10000 if m < raise_on else 11000) * (pension(m) + 2.75) / 100 for m in months)
    ok(near(f['totals']['insurance'], round(ins, 2), 0.05), f"employer GOSI month by month: old scheme 11.75% of 12,500 and the new scheme’s rate of each month — {ins:,.2f}, got {f['totals']['insurance']}")
    steps = [e for e in f['events'] if e['kind'] == 'GOSI']
    want = [m.isoformat()[:7] for m in months[1:] if m.month == 7]
    ok([e['period'] for e in steps] == want, f'the new scheme’s July step is named for the month it lands in {want}')
    # end of service (under five years): half a month a year on the last wage — the provision at the last month’s end less the one before the first month
    eos = 0.5 * 13000 * (yrs(H1, lastEnd) - yrs(H1, startEnd)) + 0.5 * 11000 * yrs(H2, lastEnd) - 0.5 * 10000 * yrs(H2, startEnd)
    ok(near(f['totals']['eosb'], round(eos, 2), 0.06), f"end-of-service provision built in the year, the raise lifting the past years too: {eos:,.2f} — got {f['totals']['eosb']}")
else:
    # Egypt: the employer pays 18.75% of the insurable wage within the year's limits (2026: 2,700–16,700; 2027: 3,200–19,300; later years keep 2027's)
    cap = lambda m: 16700 if m.year <= 2026 else 19300
    ins = sum(13000 * 0.1875 + (10000 if m < raise_on else 11000) * 0.1875 + min(cap(m), 20000) * 0.1875 for m in months)
    ok(near(f['totals']['insurance'], round(ins, 2), 0.05), f"employer insurance 18.75% within each year's limits (the 20,000 earner capped at 16,700, then 19,300): {ins:,.2f} — got {f['totals']['insurance']}")
    ok(any(e['kind'] == 'LIMITS' and e['period'] == f'{T.year + 1}-01' for e in f['events']) or T.month == 1, 'the January change of the insurable limits is named')
    ok(f['totals']['eosb'] == 0, 'no end-of-service provision in Egypt before age 60 (no birth date recorded)')
ok(any(e['kind'] == 'RAISE' and e['period'] == raise_on.isoformat()[:7] and '10,000' in e['text'] and '11,000' in e['text'] for e in f['events']), 'the scheduled raise is named in its month (10,000 → 11,000)')
# annual leave: 21 days a year accrue on each month's wage ÷ 30
leave = 0.0
for m in months:
    pe = m - datetime.timedelta(days=1); me = mend(m); dd = (me - pe).days / 365.25 * 21
    leave += dd * 13000 / 30 + dd * (10000 if m < raise_on else 11000) / 30 + (dd * 20000 / 30 if EG else 0)
ok(near(f['totals']['leave'], round(leave, 2), 1.5), f"leave provision: 21 days a year on each month’s wage ÷ 30 — {leave:,.2f}, got {f['totals']['leave']}")
ok(near(f['totals']['total'], f['totals']['pay'] + f['totals']['insurance'] + f['totals']['eosb'] + f['totals']['leave'], 0.06), 'total = pay + insurance + end of service + leave')
hire_from = addm(first, 1).isoformat()[:7]
g = c(f'/hr/cost-forecast?hires=2&hireBasic=5000&hireAllowances=1000&hireFrom={hire_from}')
ok(near(g['totals']['pay'] - f['totals']['pay'], 2 * 6000 * 11) and g['months'][1]['headcount'] == (5 if EG else 4) and g['months'][0]['headcount'] == (3 if EG else 2), 'two hires at 6,000 from next month add 2 × 6,000 × 11 = 132,000 of pay')
rf = addm(first, 6).isoformat()[:7]
h = c(f'/hr/cost-forecast?raisePct=10&raiseFrom={rf}')
# a 10% raise for the last six months: (13,000 + 11,000 (+ 20,000)) × 10% × 6
ok(near(h['totals']['pay'] - f['totals']['pay'], (13000 + 11000 + (20000 if EG else 0)) * 0.1 * 6), 'a general 10% raise from the seventh month adds 10% of everyone’s pay for six months')
refused(400, lambda: c('/hr/cost-forecast?raisePct=80'), 'a general raise above 50%')
refused(400, lambda: c('/hr/cost-forecast?hires=1'), 'a hire without its basic salary')
a = c('/ai/chat', {'text': 'توقع تكلفة الموظفين'})['view'][-1]['text']
ok('توقع تكلفة الموظفين' in a and 'ما يغيّر التكلفة' in a, 'the assistant gives the forecast and what changes it')

# ═════════ 5. a dollar purchase counts once in the base currency (reports used to multiply it by the rate again) ═════════
t, c, acc = setup('r373fx')
r1 = 48.0 if EG else 3.75
c('/currencies', {'code': 'USD', 'rate': r1, 'date': d(30)})
fs = c('/partners', {'name': 'Global Parts Inc', 'isSupplier': True, 'kind': 'COMPANY', 'country': 'US', 'city': 'Houston', 'phone': '+17135550100', 'currency': 'USD'})
ls = c('/partners', {'name': 'مورد محلي', 'isSupplier': True, 'kind': 'COMPANY', 'vatNumber': VAT(7), **ADDR})
XP = c('/products', {'name': 'قطعة مستوردة', 'sku': 'FX1', 'type': 'STOCK', 'salePrice': 2000, 'purchasePrice': 50, 'taxCode': 'S'})
local_unit = 900 if EG else 80
inv(c, 'PURCHASE', ls['id'], [L(XP, 10, local_unit)], d(20), supplierRef='L-1')
x = c('/invoices', {'direction': 'PURCHASE', 'kind': 'INVOICE', 'date': d(10), 'partnerId': fs['id'], 'currency': 'USD', 'exchangeRate': r1, 'supplierRef': 'G-1', 'lines': [{'productId': XP['id'], 'qty': 10, 'unitPrice': 20, 'taxCode': 'Z'}]}); c(f"/invoices/{x['id']}/post", {})
base_unit = 20 * r1   # 20 dollars a unit = 75 riyals (960 pounds) — stored in the base currency already
sc = c('/suppliers/scorecard'); rf = [s for s in sc['suppliers'] if s['name'] == 'Global Parts Inc'][0]
ok(near(rf['spend'], 10 * base_unit), f"the dollar supplier’s purchases: 10 × 20 × {r1} = {10 * base_unit:,.0f} once — got {rf['spend']}")
want = round((base_unit - local_unit) / local_unit * 100, 1)
ok(rf['priceIndex'] == want, f"its price against the local one: ({base_unit:g} − {local_unit}) ÷ {local_unit} = {want}% — got {rf['priceIndex']}")
row = [r for r in c(f'/costs?from={d(60)}&to={TD}')['rows'] if r['sku'] == 'FX1'][0]
ok(near(row['lastCost'], base_unit, 0.001) and near(row['prevCost'], local_unit, 0.001), f"item costs: last purchase {base_unit:g} a unit, the one before {local_unit} — got {row['lastCost']} / {row['prevCost']}")
print('FAILS', lib.fails); sys.exit(1 if lib.fails else 0)
