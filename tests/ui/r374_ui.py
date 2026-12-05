"""3.74.0 on screen. Main editions (PORT 3100 / 3200): the customer credit scorecard with a limit applied from the
screen, the year-end forecast and basket analysis. Associations edition (PORT 3300): the Hijri seasons."""
import datetime
from playwright.sync_api import sync_playwright
from ui_lib import *
AS = PORT == '3300'
t = api.register('r374ui')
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
with sync_playwright() as pw:
    b = pw.chromium.launch()
    pg, errs = signed_in(b, t)
    pg.on('dialog', lambda d: d.accept())
    perrs = []
    if AS:
        dn = call('/charity/donors', {'name': 'متبرع المواسم', 'phone': '0553000009', 'donorType': 'INDIVIDUAL'})
        for dt, amt in (('2026-02-20', 6000), ('2026-03-10', 4000), ('2025-03-05', 5000)):
            call('/charity/receipts', {'date': dt, 'partnerId': dn['id'], 'amount': amt, 'source': 'CASH_DONATION', 'method': 'CASH'})
        pg.goto(B + '/charity/hijri-seasons'); pg.wait_for_selector('[data-hijri-kpis]', timeout=90000)
        api_r = call('/charity/hijri-seasons')
        ram = [s for s in api_r['seasons'] if s['key'] == 'RAMADAN'][0]
        txt = pg.inner_text('[data-hijri-seasons]')
        ok(all(f"{y['total']:,.2f}" in txt for y in ram['years'] if y['total']), 'the seasons table shows Ramadan year by year as the server counts it')
        ok(pg.locator('[data-hijri-matrix] tbody tr').count() == 12 and pg.locator('[data-hijri-season="RAMADAN"]').count() == 1, 'the twelve Hijri months and the Ramadan card')
        ph, perrs = signed_in(b, t, viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True)
        ph.goto(B + '/charity/hijri-seasons'); ph.wait_for_selector('[data-hijri-kpis]', timeout=90000)
        ok(ph.evaluate('document.documentElement.scrollWidth <= window.innerWidth + 1'), 'the Hijri seasons fit a phone')
    else:
        acc = {x.get('systemKey'): x for x in call('/accounts')['rows'] if x.get('systemKey')}
        SV = call('/products', {'name': 'خدمة الشاشة', 'sku': 'UI74', 'type': 'SERVICE', 'salePrice': 1000, 'taxCode': 'Z'})
        cu = call('/partners', {'name': 'عميل الحد', 'isCustomer': True, 'kind': 'INDIVIDUAL', 'phone': '0552000099', 'paymentTerms': 15, 'creditLimit': 20000})
        def sale(amount, date, items=None):
            i = call('/invoices', {'direction': 'SALE', 'kind': 'INVOICE', 'date': date, 'dueDate': (datetime.date.fromisoformat(date) + datetime.timedelta(days=15)).isoformat(), 'partnerId': cu['id'], 'lines': items or [{'productId': SV['id'], 'qty': 1, 'unitPrice': amount, 'taxCode': 'Z'}]})
            return call(f"/invoices/{i['id']}/post", {})
        x1 = sale(3000, D(90)); sale(3000, D(60))
        call('/payments', {'direction': 'IN', 'partnerId': cu['id'], 'date': D(40), 'amount': 3000, 'accountId': acc['BANK']['id'], 'allocations': [{'invoiceId': x1['id'], 'amount': 3000}]})
        P2 = call('/products', {'name': 'خدمة مرافقة', 'sku': 'UI75', 'type': 'SERVICE', 'salePrice': 50, 'taxCode': 'Z'})
        for k in range(3): sale(0, D(5 + k), [{'productId': SV['id'], 'qty': 1, 'unitPrice': 100, 'taxCode': 'Z'}, {'productId': P2['id'], 'qty': 1, 'unitPrice': 50, 'taxCode': 'Z'}])
        # the credit scorecard
        pg.goto(B + '/customers/credit-score'); pg.wait_for_selector('[data-credit-table]', timeout=90000)
        cs = [x for x in call('/customers/credit-score')['rows'] if x['name'] == 'عميل الحد'][0]
        row = pg.locator('[data-credit-row="عميل الحد"]')
        ok(row.count() == 1 and str(cs['score']) == row.locator('[data-credit-score]').inner_text().strip(), f"the customer’s score on screen matches the server ({cs['score']})")
        ok(cs['action'] == 'LOWER' and row.locator('[data-credit-action="LOWER"]').count() == 1, 'his 20,000 limit is too high for how he pays: lower')
        row.locator('[data-credit-pick]').check(); pg.click('[data-credit-apply]')
        lim = lambda: [x for x in call('/customers/credit-score')['rows'] if x['name'] == 'عميل الحد'][0]['creditLimit']
        ok(settle(pg, lambda: lim() == cs['suggestedLimit']), f"the suggested limit {cs['suggestedLimit']} applied from the screen")
        # the year-end forecast
        pg.goto(B + '/year-end-forecast'); pg.wait_for_selector('[data-ye-kpis]', timeout=90000)
        ye = call(f'/year-end-forecast?year={T.year}')
        ok(fmt(ye['totals']['landing']['revenue']) in pg.inner_text('[data-ye-revenue]') and pg.locator('[data-ye-table] tbody tr').count() == 13, 'the forecast revenue matches the server, twelve months and the year')
        ok(pg.locator('[data-ye-month="actual"]').count() == ye['closedMonths'], 'closed months marked actual')
        # basket analysis
        pg.goto(B + '/sales/basket'); pg.wait_for_selector('[data-basket-invoices]', timeout=90000)
        ok(pg.locator('[data-basket-pair]').count() >= 1 and 'خدمة مرافقة' in pg.inner_text('[data-basket-table]'), 'the pair bought together three times is listed')
        ph, perrs = signed_in(b, t, viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True)
        for path, sel in (('/customers/credit-score', '[data-credit-table]'), ('/year-end-forecast', '[data-ye-kpis]'), ('/sales/basket', '[data-basket-invoices]')):
            ph.goto(B + path); ph.wait_for_selector(sel, timeout=90000)
            ok(ph.evaluate('document.documentElement.scrollWidth <= window.innerWidth + 1'), f'{path} fits a phone')
    bad = [x for x in errs + perrs if 'favicon' not in x and 'ResizeObserver' not in x]
    ok(not bad, f'no console errors {bad[:3]}')
    b.close()
done()
