"""3.73.0 on screen. Main editions (PORT 3100 / 3200): the decision simulator, the supplier scorecard, customers due to
buy and the staff cost forecast — each against the figures the server computes. Associations edition (PORT 3300):
donor retention."""
import datetime
from playwright.sync_api import sync_playwright
from ui_lib import *
EG = PORT == '3200'; AS = PORT == '3300'
t = api.register('r373ui')
call = lambda p, body=None, m=None: api.call(p, body, m, tok=t)
T = datetime.date.today(); D = lambda n=0: (T - datetime.timedelta(days=n)).isoformat()
fmt = lambda v: f"{v:,.2f}"
def settle(pg, f, n=80):
    for _ in range(n):
        try:
            if f(): return True
        except Exception: pass
        pg.wait_for_timeout(250)
    try: return f()
    except Exception: return False
ADDR = {'street': 'طريق الملك فهد', 'buildingNo': '1234', 'district': 'العليا', 'city': 'الرياض', 'postalCode': '12211', 'phone': '0501234567'}
VAT = (lambda n: f'2000000{n:02d}') if EG else (lambda n: f'3{n:013d}3')
def inv(direction, pid, lines, date, **k):
    i = call('/invoices', {'direction': direction, 'kind': 'INVOICE', 'date': date, 'partnerId': pid, 'lines': lines, **k}); return call(f"/invoices/{i['id']}/post", {})
L = lambda p, q, u: {'productId': p['id'], 'qty': q, 'unitPrice': u, 'taxCode': 'S'}
with sync_playwright() as pw:
    b = pw.chromium.launch()
    pg, errs = signed_in(b, t)
    pg.on('dialog', lambda d: d.accept())
    perrs = []
    if AS:
        donor = call('/charity/donors', {'name': 'متبرع العام الماضي', 'phone': '0551000009', 'donorType': 'INDIVIDUAL'})
        call('/charity/receipts', {'date': D(400), 'partnerId': donor['id'], 'amount': 2000, 'source': 'CASH_DONATION', 'method': 'CASH'})
        d2 = call('/charity/donors', {'name': 'متبرع مستمر', 'phone': '0551000010', 'donorType': 'INDIVIDUAL'})
        call('/charity/receipts', {'date': D(420), 'partnerId': d2['id'], 'amount': 500, 'source': 'CASH_DONATION', 'method': 'CASH'})
        call('/charity/receipts', {'date': D(20), 'partnerId': d2['id'], 'amount': 800, 'source': 'CASH_DONATION', 'method': 'CASH'})
        pg.goto(B + '/charity/donor-retention'); pg.wait_for_selector('[data-donor-kpis]', timeout=90000)
        ok('50%' in pg.inner_text('[data-donor-retention]'), 'retention 1 of 2 = 50% on the card')
        ok(pg.locator('[data-donor-list="LAPSED"] [data-donor-row="متبرع العام الماضي"]').count() == 1 and 'wa.me/966551000009' in (pg.locator('[data-donor-wa]').first.get_attribute('href') or ''), 'the lapsed donor is listed with a WhatsApp message')
        ok(pg.locator('[data-donor-bridge="up"]').count() == 1 and pg.locator('[data-donor-bridge="lost"]').count() == 1, 'the year’s change is split: more from the continuing, lost from those who stopped')
        pg.click('[data-donor-tab="RETAINED"]')
        ok(settle(pg, lambda: pg.locator('[data-donor-list="RETAINED"] [data-donor-row="متبرع مستمر"]').count() == 1), 'the continuing donor in his tab')
        ph, perrs = signed_in(b, t, viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True)
        ph.goto(B + '/charity/donor-retention'); ph.wait_for_selector('[data-donor-kpis]', timeout=90000)
        ok(ph.evaluate('document.documentElement.scrollWidth <= window.innerWidth + 1'), 'donor retention fits a phone')
    else:
        acc = {x.get('systemKey'): x for x in call('/accounts')['rows'] if x.get('systemKey')}
        call('/journals', {'date': f'{T.year}-01-01', 'memo': 'رأس المال', 'lines': [{'accountId': acc['BANK']['id'], 'debit': 500000, 'credit': 0}, {'accountId': acc['CAPITAL']['id'], 'debit': 0, 'credit': 500000}]})
        s1 = call('/partners', {'name': 'مورد الشاشة أ', 'isSupplier': True, 'kind': 'COMPANY', 'vatNumber': VAT(5), **ADDR})
        s2 = call('/partners', {'name': 'مورد الشاشة ب', 'isSupplier': True, 'kind': 'COMPANY', 'vatNumber': VAT(6), **ADDR})
        cu = call('/partners', {'name': 'عميل الشاشة', 'isCustomer': True, 'kind': 'INDIVIDUAL', 'phone': '0551234560'})
        P = call('/products', {'name': 'صنف الشاشة', 'sku': 'U1', 'type': 'STOCK', 'salePrice': 100, 'purchasePrice': 60, 'taxCode': 'S'})
        inv('PURCHASE', s1['id'], [L(P, 100, 60)], D(70), supplierRef='U-1'); inv('PURCHASE', s2['id'], [L(P, 50, 55)], D(65), supplierRef='U-2')
        for n in (90, 60, 30): inv('SALE', cu['id'], [L(P, 10, 100)], D(n))
        call('/expenses', {'date': D(20), 'accountId': acc['RENT']['id'], 'description': 'إيجار', 'amount': 1000, 'taxCode': 'S', 'amountIncludesVat': False, 'payAccountId': acc['BANK']['id']})
        call('/employees', {'name': 'موظف الشاشة', 'nationality': 'EGYPTIAN' if EG else 'SAUDI', 'hireDate': '2024-01-01', 'basic': 8000, 'housing': 2000, 'transport': 0, 'otherAllow': 0, 'gosi': True})
        # the simulator
        pg.goto(B + '/what-if'); pg.wait_for_selector('[data-wi-kpis]', timeout=90000)
        pg.fill('[data-wi="pricePct"]', '10')
        want = call(f"/what-if?pricePct=10&from={T.replace(year=T.year - 1).isoformat()}&to={D()}")  # the screen's base: the last twelve months
        ok(settle(pg, lambda: fmt(want['scenario']['profit']) in pg.inner_text('[data-wi-profit]')), f"prices +10%: the screen shows the server’s profit {fmt(want['scenario']['profit'])}")
        ok('pricePct=10' in pg.url, 'the levers sit in the address (a link the assistant can open)')
        ok(pg.locator('[data-wi-grid] tbody tr').count() == 5 and pg.locator('[data-wi-grid] tbody td').count() == 25, 'the 5 × 5 sensitivity grid')
        pg.fill('[data-wi-name]', 'سعر أعلى'); pg.click('[data-wi-save]')
        ok(settle(pg, lambda: pg.locator('[data-wi-saved] [data-wi-load]').count() == 1), 'a scenario saved from the screen')
        pg.click('[data-wi-reset]'); ok(settle(pg, lambda: 'pricePct' not in pg.url), 'reset clears the levers')
        pg.click('[data-wi-load]'); ok(settle(pg, lambda: pg.locator('[data-wi="pricePct"]').input_value() == '10'), 'and the saved one loads back')
        # the scorecard
        pg.goto(B + '/suppliers/scorecard'); pg.wait_for_selector('[data-sup-table]', timeout=90000)
        sc = call('/suppliers/scorecard')
        ok(pg.locator('[data-sup-row]').count() == len(sc['suppliers']) == 2, 'both suppliers ranked')
        top = sc['suppliers'][0]
        ok(str(top['score']) in pg.locator(f'[data-sup-row="{top["name"]}"] [data-sup-score]').inner_text(), f"{top['name']} first with {top['score']}")
        ok(fmt(sc['totals']['savings']) in pg.inner_text('[data-sup-savings]'), 'the savings card matches the server')
        pg.locator('[data-sup-open]').first.click(); pg.wait_for_selector('[data-sup-card]', timeout=30000)
        ok(pg.locator('[data-sup-part]').count() == 5 and pg.locator('[data-sup-products] tbody tr').count() == 1, 'the supplier card: five score parts and its item')
        pg.keyboard.press('Escape')
        # customers due
        pg.goto(B + '/customers/due'); pg.wait_for_selector('[data-due-table]', timeout=90000)
        row = pg.locator('[data-due-row="عميل الشاشة"]')
        ok(row.count() == 1 and row.locator('[data-due-status="DUE"]').count() == 1, 'the customer who buys every 30 days is due')
        ok('wa.me/9665512345' in (row.locator('[data-due-wa]').get_attribute('href') or ''), 'with a WhatsApp link to his mobile')
        row.locator('[data-due-task]').click()
        ok(settle(pg, lambda: any('عميل الشاشة' in (x.get('title') or '') for x in (call('/tasks') if isinstance(call('/tasks'), list) else call('/tasks').get('rows', [])))), 'a follow-up task added from the screen')
        # staff cost forecast
        pg.goto(B + '/hr/cost-forecast'); pg.wait_for_selector('[data-sf-total]', timeout=90000)
        f = call('/hr/cost-forecast?months=12')
        ok(fmt(f['totals']['total']) in pg.inner_text('[data-sf-total]'), f"the forecast total matches the server {fmt(f['totals']['total'])}")
        pg.fill('[data-sf-raise]', '10'); pg.click('[data-sf-go]')
        g = call(f"/hr/cost-forecast?months=12&raisePct=10&raiseFrom={T.isoformat()[:7]}&hireFrom={T.isoformat()[:7]}&hireLocal=1")
        ok(settle(pg, lambda: fmt(g['totals']['total']) in pg.inner_text('[data-sf-total]')), f"with a 10% raise: {fmt(g['totals']['total'])}")
        ok(pg.locator('[data-sf-events] li').count() >= 1, 'what changes the cost is listed')
        ph, perrs = signed_in(b, t, viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True)
        for path, sel in (('/what-if', '[data-wi-kpis]'), ('/suppliers/scorecard', '[data-sup-table]'), ('/customers/due', '[data-due-table]'), ('/hr/cost-forecast', '[data-sf-total]')):
            ph.goto(B + path); ph.wait_for_selector(sel, timeout=90000)
            ok(ph.evaluate('document.documentElement.scrollWidth <= window.innerWidth + 1'), f'{path} fits a phone')
    bad = [x for x in errs + perrs if 'favicon' not in x and 'ResizeObserver' not in x]
    ok(not bad, f'no console errors {bad[:3]}')
    b.close()
done()
