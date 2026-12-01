"""3.71.0 on screen: cancelling the last posted certificate from its page (and what the cancelled sheet then says), the
warranty and the retention due date on a contract, a rotation of shifts set from the shifts page and the shift of each day
in attendance, the supplier invoices of a requisition, and the sale tax filled in when part of an asset is sold."""
import datetime, re, time
from playwright.sync_api import sync_playwright
from ui_lib import *
EG = PORT == '3200'; R = 0.14 if EG else 0.15
t = api.register('r371ui')
call = lambda p, body=None, m=None: api.call(p, body, m, tok=t)
T = datetime.date.today(); D = lambda n=0: (T + datetime.timedelta(days=n)).isoformat()
num = lambda s: float(re.sub(r'[^0-9.\-]', '', s) or 0)
near = lambda a, b, tol=0.011: abs(float(a) - float(b)) <= tol
def settle(pg, f, n=80):
    for _ in range(n):
        try:
            if f(): return True
        except Exception: pass
        pg.wait_for_timeout(250)
    try: return f()
    except Exception: return False
ADDR = {'street': 'طريق الملك فهد', 'buildingNo': '1234', 'district': 'العليا', 'city': 'الرياض', 'postalCode': '12211', 'phone': '0501234567'}
VAT = lambda i: ('3000000000%04d3' % i) if not EG else str(200000000 + i)
K = {x.get('systemKey'): x for x in call('/accounts')['rows'] if x.get('systemKey')}; BANK = K['BANK']['id']
call('/journals', {'date': D(-120), 'memo': 'رأس المال', 'lines': [{'accountId': BANK, 'debit': 500000, 'credit': 0}, {'accountId': K['CAPITAL']['id'], 'debit': 0, 'credit': 500000}]})
own = call('/partners', {'name': 'شركة الواحة العقارية', 'isCustomer': True, 'kind': 'COMPANY', 'vatNumber': VAT(51), **ADDR})
k = call('/contracts', {'title': 'مبنى الواحة', 'partnerId': own['id'], 'contractDate': D(-60), 'advancePct': 10, 'retentionPct': 5, 'items': [{'code': '1', 'description': 'خرسانة', 'unit': 'م3', 'qty': 100, 'rate': 1000}]})
k = call(f"/contracts/{k['id']}/activate", {}); k = call(f"/contracts/{k['id']}/advance", {'date': D(-50)})
c1 = call(f"/contracts/{k['id']}/certificates", {'date': D(-10), 'lines': [{'itemId': k['items'][0]['id'], 'cumQty': 40}]}); c1 = call(f"/contract-certificates/{c1['id']}/post", {})
with sync_playwright() as pw:
    b = pw.chromium.launch()
    pg, errs = signed_in(b, t)
    pg.on('dialog', lambda d: d.accept())
    # ═════════ cancelling the certificate ═════════
    pg.goto(B + f"/contract-certificates/{c1['id']}"); pg.wait_for_selector('[data-cert-sheet]', timeout=120000)
    ok(pg.locator('[data-cert-cancel]').count() == 1, 'the last posted certificate offers «إلغاء المستخلص»')
    pg.click('[data-cert-cancel]'); pg.wait_for_selector('[data-cancel-reason]')
    ok(pg.locator('[data-cancel-save]').is_disabled() and 'إشعار دائن' in pg.inner_text('.modal') and 'إشعار مدين' in pg.inner_text('.modal'), 'the dialog explains the credit note and the debit note, and waits for a reason')
    pg.fill('[data-cancel-reason]', 'الكميات المعتمدة خاطئة'); pg.click('[data-cancel-save]')
    pg.wait_for_selector('[data-cert-cancelled]', timeout=30000)
    x = call(f"/contract-certificates/{c1['id']}")
    ok(x['status'] == 'CANCELLED' and x['cancelNoteNumber'] in pg.inner_text('[data-cert-cancelled]') and x['cancelDebitNumber'] in pg.inner_text('[data-cert-cancelled]'), 'cancelled: the sheet names its credit note and debit note')
    ok(pg.locator('[data-cert-cancel]').count() == 0 and pg.locator('[data-cert-post]').count() == 0, 'no more actions on a cancelled certificate')
    ig = call('/reports/integrity'); ok(ig['ok'], 'the books still tie after the cancellation')
    # ═════════ the contract: the cancelled certificate, the retention history, the warranty ═════════
    pg.goto(B + f"/contracts/{k['id']}?tab=certs"); pg.wait_for_selector('[data-certs]', timeout=60000)
    ok('ملغى' in pg.inner_text(f'[data-cert="{c1["number"]}"]'), 'the certificate shows as cancelled in the contract')
    pg.locator('.tabs button', has_text='المحتجزات').first.click(); pg.wait_for_selector('[data-ret-moves]')
    ok('أُلغيت مع المستخلص' in pg.inner_text('[data-ret-moves]'), 'the retention history shows the retention taken back')
    pg.locator('button', has_text='تعديل البيانات').first.click(); pg.wait_for_selector('[data-contract-warranty]')
    pg.fill('[data-contract-warranty]', '12'); pg.fill('[data-contract-handover]', D(-350)); pg.click('[data-contract-save]')
    pg.wait_for_selector('[data-contract-warranty]', state='detached', timeout=30000)
    kk = call(f"/contracts/{k['id']}")
    ok(kk['warrantyMonths'] == 12 and kk['handoverDate'] == D(-350) and kk['retention']['dueDate'], 'a 12-month warranty from the handover is saved')
    ok(settle(pg, lambda: pg.locator('[data-retention-due]').count() == 1 and kk['retention']['dueDate'] in pg.inner_text('[data-retention-due]')), f"the contract shows when the retention falls due ({kk['retention']['dueDate']})")
    # ═════════ a rotation of shifts ═════════
    nat = 'EGYPTIAN' if EG else 'SAUDI'
    e = call('/employees', {'name': 'فني بالتناوب', 'nationality': nat, 'hireDate': '2025-01-01', 'basic': 4000, 'housing': 0, 'transport': 0, 'otherAllow': 0, 'gosi': False})
    call('/hr/shifts', {'name': 'صباحية', 'workStart': '07:00', 'workHours': 8, 'weekend': [5]}); call('/hr/shifts', {'name': 'مسائية', 'workStart': '15:00', 'workHours': 8, 'weekend': [5]})
    pg.goto(B + '/hr/shifts'); pg.wait_for_selector('[data-rotation-new]', timeout=60000)
    pg.click('[data-rotation-new]'); pg.wait_for_selector('[data-rotation-emps]')
    st = next(T - datetime.timedelta(days=d) for d in range(14, 21) if (T - datetime.timedelta(days=d)).weekday() == 5)
    pg.fill('[data-rotation-from]', st.isoformat()); pg.check('[data-rotation-emp="فني بالتناوب"]')
    ok(pg.locator('[data-rotation-shift]:checked').count() == 2, 'the two shifts are proposed in order')
    pg.click('[data-rotation-save]'); pg.wait_for_selector('[data-rotation="فني بالتناوب"]', timeout=30000)
    ok('صباحية ← مسائية' in pg.inner_text('[data-rotation="فني بالتناوب"]'), 'the rotation is listed: morning then evening, every week')
    d1 = st + datetime.timedelta(days=8)   # a Sunday of the second week → the evening shift
    pg.goto(B + f"/payroll/attendance?day={d1.isoformat()}"); pg.wait_for_selector('[data-att-emp="فني بالتناوب"]', timeout=60000)
    sheet = call(f"/attendance?period={d1.strftime('%Y-%m')}"); me = [x for x in sheet['employees'] if x['name'] == 'فني بالتناوب'][0]
    ok(me['shiftDays'][d1.isoformat()]['name'] == 'مسائية' and me['shiftDays'][(st + datetime.timedelta(days=1)).isoformat()]['name'] == 'صباحية', 'the month sheet carries the shift of each day: morning in week one, evening in week two')
    ok('⇄' in pg.inner_text('[data-att-emp="فني بالتناوب"]'), 'attendance marks the employee as rotating')
    # ═════════ part of an asset sold: the sale tax is filled in ═════════
    a = call('/assets', {'name': 'أجهزة حاسب', 'acquisitionDate': D(-200), 'cost': 30000, 'usefulLifeMonths': 60, 'payAccountId': BANK})
    pg.goto(B + f"/fixed-assets/{a['id']}"); pg.wait_for_selector('[data-asset-partial]', timeout=90000)
    pg.click('[data-asset-partial]'); pg.wait_for_selector('[data-partial-pct]')
    pg.fill('[data-partial-pct]', '20'); pg.fill('[data-partial-proceeds]', '4000')
    ok(settle(pg, lambda: near(pg.input_value('[data-partial-vat]'), 4000 * R)), f'the sale tax fills in from the proceeds ({4000 * R:,.2f}) — it was a hint only')
    pg.locator('[data-partial-account]').select_option(index=1); pg.click('[data-partial-save]')
    pg.wait_for_selector('[data-partial-pct]', state='detached', timeout=30000)
    ev = [x for x in call(f"/assets/{a['id']}")['events'] if x['kind'] == 'PARTIAL_DISPOSAL']
    ok(ev and near((ev[0].get('data') or {}).get('vat', 0), 4000 * R), 'and the part is sold with its output tax')
    # ═════════ a requisition's supplier invoices ═════════
    sp = call('/partners', {'name': 'مورد الحديد', 'isSupplier': True, 'kind': 'COMPANY', 'vatNumber': VAT(52), **ADDR})
    pr = call('/products', {'name': 'حديد', 'sku': 'RB-U', 'type': 'STOCK', 'salePrice': 3000, 'purchasePrice': 2600, 'taxCode': 'S'})
    rq = call('/purchase-requests', {'department': 'الموقع', 'neededBy': D(5), 'lines': [{'productId': pr['id'], 'qty': 2}], 'submit': True})
    rq = call(f"/purchase-requests/{rq['id']}/approve", {}); rq = call(f"/purchase-requests/{rq['id']}/rfq", {'supplierIds': [sp['id']]})
    call(f"/purchase-requests/{rq['id']}/quotes/{rq['quotes'][0]['id']}", {'prices': {'1': 2550}, 'leadDays': 3}, 'PUT')
    rq = call(f"/purchase-requests/{rq['id']}/award", {'mode': 'SUPPLIER', 'quoteId': rq['quotes'][0]['id']})
    iv = call(f"/invoices/{rq['orders'][0]['id']}/convert", {'kind': 'INVOICE'})
    call(f"/invoices/{iv['id']}", {'direction': 'PURCHASE', 'kind': 'INVOICE', 'date': D(0), 'partnerId': sp['id'], 'supplierRef': 'RB-77', 'lines': [{'productId': pr['id'], 'qty': 2, 'unitPrice': 2550, 'taxCode': 'S'}]}, 'PUT')
    iv = call(f"/invoices/{iv['id']}/post", {})
    pg.goto(B + f"/purchase-requests/{rq['id']}"); pg.wait_for_selector('[data-prq-invoices]', timeout=60000)
    ok(iv['number'] in pg.inner_text('[data-prq-invoices]') and near(num(pg.inner_text('[data-prq-received]')), round(5100 * (1 + R), 2)) and 'حُوّل إلى فاتورة' in pg.inner_text('[data-prq-orders]'), 'the requisition shows its order converted and the supplier invoice received')
    # ═════════ on a phone ═════════
    ph, perrs = signed_in(b, t, viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True)
    ph.goto(B + '/hr/shifts'); ph.wait_for_selector('[data-rotations]', timeout=90000)
    ok(ph.evaluate('document.documentElement.scrollWidth <= window.innerWidth + 1'), 'the shifts page with its rotations fits a phone')
    bad = [x for x in errs + perrs if 'favicon' not in x and 'ResizeObserver' not in x]
    ok(not bad, f'no console errors {bad[:3]}')
    b.close()
done()
