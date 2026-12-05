"""3.74.0 recipe entry on screen: a pot recipe written in kilograms and gallons for 20 portions with its card; recipes
pasted from Excel (preview → errors → save); and the impact of an ingredient's price — each against the server."""
import time
from playwright.sync_api import sync_playwright
from ui_lib import *
EG = PORT == '3200'
t = api.register('r374rui')
call = lambda p, body=None, m=None: api.call(p, body, m, tok=t)
d = time.strftime('%Y-%m-%d')
ADDR = {'street': 'طريق الملك فهد', 'buildingNo': '1234', 'district': 'العليا', 'city': 'الرياض', 'postalCode': '12211', 'phone': '0501234567'}
def settle(pg, f, n=80):
    for _ in range(n):
        try:
            if f(): return True
        except Exception: pass
        pg.wait_for_timeout(250)
    try: return f()
    except Exception: return False
P = lambda name, sku, typ, **k: call('/products', {'name': name, 'sku': sku, 'type': typ, 'taxCode': 'S', 'salePrice': k.pop('salePrice', 0), **k})
flour = P('دقيق الشاشة', 'UF', 'STOCK', purchasePrice=4, unit='كجم')
cheese = P('جبن الشاشة', 'UC', 'STOCK', purchasePrice=30, unit='كجم')
oil = P('زيت الشاشة', 'UO', 'STOCK', purchasePrice=10, unit='لتر', uoms=[{'name': 'جالون', 'factor': 4}])
sup = call('/partners', {'name': 'مورد المطبخ', 'isSupplier': True, 'kind': 'COMPANY', 'vatNumber': '300000000000003' if not EG else '200000001', **ADDR})
pi = call('/invoices', {'direction': 'PURCHASE', 'kind': 'INVOICE', 'date': d, 'partnerId': sup['id'], 'supplierRef': 'U-1', 'lines': [
    {'productId': flour['id'], 'qty': 100, 'unitPrice': 4, 'taxCode': 'S'}, {'productId': cheese['id'], 'qty': 20, 'unitPrice': 30, 'taxCode': 'S'}, {'productId': oil['id'], 'qty': 40, 'unitPrice': 10, 'taxCode': 'S'}]})
call(f"/invoices/{pi['id']}/post", {})
kabsa = P('كبسة الشاشة', 'UK', 'SERVICE', salePrice=25)
pizza = P('بيتزا الشاشة', 'UP', 'SERVICE', salePrice=40)
burger = P('برجر الشاشة', 'UB', 'SERVICE', salePrice=20)
with sync_playwright() as pw:
    b = pw.chromium.launch()
    pg, errs = signed_in(b, t)
    pg.on('dialog', lambda dl: dl.accept())
    def pick(scope, ph, text):
        pg.fill(f'{scope} input[placeholder="{ph}"]', text); o = pg.locator(f'{scope} .suggest div', has_text=text).first; o.wait_for(timeout=15000); o.dispatch_event('mousedown'); pg.wait_for_timeout(300)
    # ── a pot of 20 in the recipe window ──
    pg.goto(B + '/recipes'); pg.wait_for_selector('[data-recipes]', timeout=90000)
    pick('[data-recipes]', 'ابحث عن الطبق أو الباقة', 'كبسة الشاشة'); pg.click('[data-recipe-new]'); pg.wait_for_selector('.modal')
    pg.check('[data-recipe-all]'); pick('.modal', 'ابحث عن المكوّن', 'دقيق الشاشة'); pick('.modal', 'ابحث عن المكوّن', 'زيت الشاشة')
    qs = pg.locator('[data-recipe-qty]'); us = pg.locator('[data-recipe-unit]')
    qs.nth(0).fill('5'); us.nth(1).select_option('جالون'); qs.nth(1).fill('1')
    ok({'كجم', 'جم'} <= set(us.nth(0).locator('option').all_inner_texts()) and 'جالون' in us.nth(1).locator('option').all_inner_texts(), 'flour (kg) offers grams; oil offers its gallon pack')
    pg.fill('[data-recipe-portions]', '20'); pg.fill('[data-recipe-minutes]', '45'); pg.fill('[data-recipe-instructions]', 'يُطبخ الأرز ثم يُضاف الزيت')
    ok(settle(pg, lambda: '3.00' in pg.inner_text('[data-recipe-portion-cost]')), 'a plate costs (5 kg × 4 + 1 gallon = 4 L × 10) ÷ 20 = 3.00')
    ok('60.00' in pg.inner_text('[data-recipe-batchcost]'), 'and the whole pot 60.00')
    pg.click('[data-recipe-save]'); pg.wait_for_selector('[data-recipe-list]', timeout=30000)
    g = call(f"/products/{kabsa['id']}/recipe"); L = {x['name']: x for x in g['lines']}
    ok(abs(g['cost'] - 3) < 0.005 and g['card']['portions'] == 20 and g['card']['prepMinutes'] == 45 and L['زيت الشاشة']['entryUnit'] == 'جالون', 'saved: 3.00 a plate, 20 portions, 45 minutes, oil kept in gallons')
    # reopen: written as entered
    pick('[data-recipes]', 'ابحث عن الطبق أو الباقة', 'كبسة الشاشة'); pg.click('[data-recipe-new]'); pg.wait_for_selector('[data-recipe-portions]')
    ok(settle(pg, lambda: pg.locator('[data-recipe-portions]').input_value() == '20' and pg.locator('[data-recipe-unit]').nth(1).input_value() == 'جالون'), 'reopened as written: 20 portions, 1 جالون')
    pg.keyboard.press('Escape'); pg.wait_for_timeout(300)
    # ── from Excel (pasted) ──
    pg.goto(B + '/recipes?tab=import'); pg.wait_for_selector('[data-recipe-import]', timeout=60000)
    bad = 'الصنف\tالمكوّن\tالكمية\tالوحدة\nUP\tUF\t250\tجم\nUP\tUC\t100\tجم\nبرجر الشاشة\tلحم غير موجود\t1\t'
    pg.fill('[data-import-paste]', bad); pg.click('[data-import-parse]'); pg.click('[data-import-preview]')
    ok(settle(pg, lambda: pg.locator('[data-import-errors] tbody tr').count() == 1 and '4' in pg.inner_text('[data-import-errors] tbody tr td.n')), 'an unknown ingredient on row 4 is listed')
    ok(pg.locator('[data-import-save]').is_disabled() and not call(f"/products/{pizza['id']}/recipe")['lines'], 'nothing saved, and save stays off')
    good = 'الصنف\tالمكوّن\tالكمية\tالوحدة\nUP\tUF\t250\tجم\nUP\tUC\t100\tجم\nبرجر الشاشة\tUF\t150\tجم'
    pg.fill('[data-import-paste]', good); pg.click('[data-import-parse]'); pg.click('[data-import-preview]')
    ok(settle(pg, lambda: pg.locator('[data-import-result] tbody tr').count() == 2 and '4.00' in pg.inner_text('[data-import-result]')), 'preview: pizza 4.00 and the burger, not saved yet')
    ok(not call(f"/products/{pizza['id']}/recipe")['lines'], 'the preview saved nothing')
    pg.click('[data-import-save]')
    ok(settle(pg, lambda: abs(call(f"/products/{pizza['id']}/recipe")['cost'] - 4) < 0.005 and abs(call(f"/products/{burger['id']}/recipe")['cost'] - 0.6) < 0.005), 'saved: pizza 4.00, burger 150 g × 4 = 0.60')
    # ── the price of cheese ──
    cu = call('/partners', {'name': 'عميل المطعم', 'isCustomer': True, 'kind': 'INDIVIDUAL', 'phone': '0501234560'})
    si = call('/invoices', {'direction': 'SALE', 'kind': 'INVOICE', 'date': d, 'partnerId': cu['id'], 'lines': [{'productId': pizza['id'], 'qty': 10, 'unitPrice': 40, 'taxCode': 'S'}]}); call(f"/invoices/{si['id']}/post", {})
    pg.goto(B + '/recipes?tab=impact'); pg.wait_for_selector('[data-recipe-impact]', timeout=60000)
    pick('[data-recipe-impact]', 'ابحث عن المكوّن', 'جبن الشاشة')
    ok(settle(pg, lambda: pg.locator('[data-impact-row="بيتزا الشاشة"]').count() == 1 and '3.00' in pg.inner_text('[data-impact-month]')), 'cheese +10%: pizza listed; 10 sold → 3.00 more this month')
    ok('43.00' in pg.inner_text('[data-impact-row="بيتزا الشاشة"]') and '75' in pg.inner_text('[data-impact-row="بيتزا الشاشة"]'), 'cheese is 75% of the pizza; 43.00 keeps the food-cost share')
    pg.fill('[data-impact-pct]', '20')
    ok(settle(pg, lambda: '6.00' in pg.inner_text('[data-impact-month]')), 'at +20%: 6.00')
    ph, perrs = signed_in(b, t, viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True)
    for path, sel in (('/recipes?tab=import', '[data-recipe-import]'), ('/recipes?tab=impact', '[data-recipe-impact]')):
        ph.goto(B + path); ph.wait_for_selector(sel, timeout=90000)
        ok(ph.evaluate('document.documentElement.scrollWidth <= window.innerWidth + 1'), f'{path} fits a phone')
    bad = [x for x in errs + perrs if 'favicon' not in x and 'ResizeObserver' not in x]
    ok(not bad, f'no console errors {bad[:3]}')
    b.close()
done()
