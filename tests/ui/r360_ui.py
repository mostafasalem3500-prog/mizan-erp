"""3.60: the review before filing on the VAT screen — ready on a clean period, and a finding shown with its count and link."""
import time, datetime
from playwright.sync_api import sync_playwright
from ui_lib import *
t = api.register('r360ui'); c = lambda *a, **k: api.call(*a, tok=t, **k)
D = lambda n=0: (datetime.date.today() + datetime.timedelta(days=n)).isoformat()
ADDR = {'street': 'طريق الملك فهد', 'buildingNo': '1234', 'district': 'العليا', 'city': 'الرياض', 'postalCode': '12211', 'phone': '0501234567'}
with sync_playwright() as pw:
    b = pw.chromium.launch(); pg, errs = signed_in(b, t)
    pg.goto(B + '/vat'); pg.wait_for_selector('[data-vat-review]', timeout=90000)
    ok(pg.get_attribute('[data-vat-review-state]', 'data-vat-review-state') == 'ready' and pg.locator('[data-review-item]').count() >= 8, 'a clean period: every line clear and «جاهز للتقديم»')
    sup = c('/partners', {'name': 'مورد', 'isSupplier': True, 'kind': 'COMPANY', 'vatNumber': '200000001' if PORT == '3200' else '300000000000003', **ADDR})
    p = c('/products', {'name': 'صنف', 'sku': 'P1', 'type': 'STOCK', 'salePrice': 100, 'purchasePrice': 50, 'taxCode': 'S'})
    x = c('/invoices', {'direction': 'PURCHASE', 'kind': 'INVOICE', 'date': D(-1), 'partnerId': sup['id'], 'lines': [{'productId': p['id'], 'qty': 10, 'unitPrice': 50, 'taxCode': 'S'}]}); x = c(f"/invoices/{x['id']}/post", {})
    pg.goto(B + '/vat'); pg.wait_for_selector('[data-review-item=supplierRef][data-level=warn]', timeout=60000)
    row = pg.inner_text('[data-review-item=supplierRef]')
    ok(pg.get_attribute('[data-vat-review-state]', 'data-vat-review-state') == 'warn' and x['number'] in row and 'رقم فاتورة المورد' in row, 'a purchase with no supplier invoice number is shown with its number')
    pg.click('[data-review-item=supplierRef] a'); pg.wait_for_url('**/purchases/invoices'); ok(True, 'its link opens the purchase invoices')
    ok(not errs, 'no console errors ' + str(errs[:2]))
    b.close()
done()
