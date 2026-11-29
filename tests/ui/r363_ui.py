"""3.63: the forgotten-password page, inviting a user by a link and his setting a password, approval limits (a document
above its sender's limit goes for approval and is approved), and sales representatives with their commission."""
import time, datetime
from playwright.sync_api import sync_playwright
from ui_lib import *
t = api.register('r363ui'); c = lambda *a, **k: api.call(*a, tok=t, **k)
st = str(time.time_ns()); d = datetime.date.today().isoformat()
A = c('/accounts')['rows']; acc = {x.get('systemKey'): x for x in A if x.get('systemKey')}
c('/journals', {'date': d, 'memo': 'رأس المال', 'lines': [{'accountId': acc['BANK']['id'], 'debit': 100000, 'credit': 0}, {'accountId': acc['CAPITAL']['id'], 'debit': 0, 'credit': 100000}]})
cu = c('/partners', {'name': 'عميل الجملة', 'isCustomer': True, 'kind': 'INDIVIDUAL', 'phone': '0501234567'})
p = c('/products', {'name': 'خدمة', 'sku': 'SV1', 'type': 'SERVICE', 'salePrice': 100, 'purchasePrice': 0, 'taxCode': 'S'})
mail = f'acc{st}@t.sa'
with sync_playwright() as pw:
    b = pw.chromium.launch()
    # ── forgot password, from the sign-in page ──
    anon = b.new_context(viewport={'width': 1366, 'height': 900}).new_page()
    anon.goto(B + '/login'); anon.click('[data-forgot-link]'); anon.wait_for_selector('[data-forgot-email]', timeout=60000)
    anon.fill('[data-forgot-email]', 'someone@example.com'); anon.click('[data-forgot-send]'); anon.wait_for_selector('[data-forgot-done]', timeout=30000)
    ok('غير مفعّل' in anon.inner_text('[data-forgot-done]'), '«forgot my password» from the sign-in page: with mail off it says to ask the owner for a link')
    # ── inviting a user ──
    pg, errs = signed_in(b, t)
    pg.on('dialog', lambda dl: dl.accept())
    pg.goto(B + '/settings/users'); pg.wait_for_selector('text=＋ مستخدم', timeout=90000); pg.click('text=＋ مستخدم'); pg.wait_for_selector('.modal [data-user-password]')
    ins = pg.locator('.modal input'); ins.nth(0).fill('المحاسب'); ins.nth(1).fill(mail)
    pg.click('[data-user-add-save]'); pg.wait_for_selector('[data-user-link]', timeout=30000)
    link = pg.input_value('[data-user-link]')
    ok('/reset/' in link and 'سلّم الرابط' in pg.inner_text('[data-link-modal]'), 'a user added without a password: the owner is shown his invitation link')
    pg.click('.modal .btn.primary')
    inv = b.new_context(viewport={'width': 1366, 'height': 900}).new_page()
    inv.goto(link); inv.wait_for_selector('[data-reset-who]', timeout=60000)
    ok('r363ui' in inv.inner_text('[data-reset-who]') and 'مرحباً' in inv.inner_text('h2'), 'the link opens a welcome page naming the establishment')
    inv.fill('[data-reset-p1]', 'Passw0rd!'); inv.fill('[data-reset-p2]', 'Passw0rd?'); ok(inv.is_disabled('[data-reset-save]'), 'two different entries cannot be saved')
    inv.fill('[data-reset-p2]', 'Passw0rd!'); inv.click('[data-reset-save]'); inv.wait_for_selector('[data-reset-done]', timeout=30000)
    t2 = api.call('/auth/login', {'email': mail, 'password': 'Passw0rd!'})['token']; ok(bool(t2), 'he chose his password and signs in with it')
    inv.goto(link); inv.wait_for_selector('[data-reset-invalid]', timeout=30000); ok(True, 'the same link a second time is refused')
    # ── password link and limits from the users screen ──
    pg.goto(B + '/settings/users'); pg.wait_for_selector('[data-user-limits]', timeout=60000)
    pg.click('[data-user-pwlink]'); pg.wait_for_selector('[data-user-link]', timeout=30000); ok('/reset/' in pg.input_value('[data-user-link]'), '«password link» gives the owner a one-use link for the user')
    pg.click('.modal .btn.primary')
    pg.click('[data-user-limits]'); pg.wait_for_selector('[data-limit-amount=sales]'); pg.fill('[data-limit-amount=sales]', '1000'); pg.fill('[data-limit-amount=expenses]', '500'); pg.click('[data-limits-save]')
    pg.wait_for_selector('[data-limit-amount=sales]', state='detached', timeout=30000)
    u = [x for x in c('/users') if x['email'] == mail][0]; ok(u['amountLimits'] == {'sales': 1000, 'expenses': 500}, 'approval limits set from the users screen')
    # ── the member posts above his limit ──
    c2 = lambda *a, **k: api.call(*a, tok=t2, **k)
    dr = c2('/invoices', {'direction': 'SALE', 'kind': 'INVOICE', 'date': d, 'partnerId': cu['id'], 'lines': [{'productId': p['id'], 'qty': 20, 'unitPrice': 100, 'taxCode': 'S'}]})
    p2, e2 = signed_in(b, t2); seen = []
    p2.on('dialog', lambda dl: (seen.append(dl.message), dl.accept()))
    p2.goto(B + '/doc/' + dr['id']); p2.wait_for_selector('text=ترحيل ✓', timeout=90000); p2.click('text=ترحيل ✓')
    p2.wait_for_selector('.toast', timeout=30000)
    for _ in range(40):
        if c('/approvals')['pending'] == 1: break
        time.sleep(0.5)
    ok(any('يتجاوز حد اعتمادك' in m and 'إرسال' in m for m in seen) and c('/approvals')['pending'] == 1 and c2(f"/invoices/{dr['id']}")['status'] == 'DRAFT', 'posting above his limit asks to send the document for approval, and it stays a draft')
    p2.goto(B + '/approvals'); p2.wait_for_selector('[data-approval]', timeout=60000)
    ok(p2.locator('[data-approve]').count() == 0 and p2.locator('[data-withdraw]').count() == 1, 'the sender sees his request and can withdraw it, not approve it')
    pg.goto(B + '/approvals'); pg.wait_for_selector('[data-approve]', timeout=60000)
    ok('عميل الجملة' in pg.inner_text('[data-approval]') and pg.locator('aside.sidebar a[href="/approvals"]').count() == 1, 'the owner finds it under «approval requests»')
    pg.click('[data-approve]'); pg.wait_for_selector('[data-approve]', state='detached', timeout=60000)
    ok(c(f"/invoices/{dr['id']}")['status'] == 'POSTED', 'approving posts the invoice')
    # ── sales representatives ──
    pg.goto(B + '/sales-reps'); pg.wait_for_selector('[data-rep-new]', timeout=60000); pg.click('[data-rep-new]'); pg.wait_for_selector('[data-rep-name]')
    pg.fill('[data-rep-name]', 'أحمد المندوب'); pg.fill('[data-rep-pct]', '5'); pg.select_option('[data-rep-user]', u['userId']); pg.click('[data-rep-save]')
    pg.wait_for_selector('[data-reps] [data-rep]', timeout=30000)
    rep = c('/sales-reps')[0]; ok(rep['name'] == 'أحمد المندوب' and rep['commissionPct'] == 5 and rep['userId'] == u['userId'], 'a representative defined with his rate and linked to a user')
    pg.goto(B + '/sales/invoices?new=INVOICE'); pg.wait_for_selector('[data-doc-rep]', timeout=60000)
    ok('تلقائي' in pg.inner_text('[data-doc-rep]') and 'أحمد المندوب' in pg.inner_text('[data-doc-rep]'), 'the sales invoice form offers the representative (automatic by default)')
    s1 = c('/invoices', {'direction': 'SALE', 'kind': 'INVOICE', 'date': d, 'partnerId': cu['id'], 'salesRepId': rep['id'], 'lines': [{'productId': p['id'], 'qty': 10, 'unitPrice': 100, 'taxCode': 'S'}]}); c(f"/invoices/{s1['id']}/post", {})
    pg.goto(B + '/doc/' + s1['id']); pg.wait_for_selector('[data-doc-rep-name]', timeout=60000)
    ok('أحمد المندوب' in pg.inner_text('[data-doc-rep-name]') and pg.locator('[data-paper-rep]').count() >= 1 and 'أحمد المندوب' in pg.locator('[data-paper-rep]').first.inner_text(), 'the invoice shows its representative, on screen and on the printed paper')
    pg.goto(B + '/commissions'); pg.wait_for_selector('[data-commission-row]', timeout=60000)
    row = pg.inner_text('[data-commission-row]'); ok('أحمد المندوب' in row and '50.00' in row and '5%' in row, 'the commissions table: 5% of 1,000 = 50')
    pg.click('[data-settle]'); pg.wait_for_selector('[data-commission-runs]', timeout=30000)
    ok('سُوّيت' in pg.inner_text('[data-commission-row]') and 'COM-' in pg.inner_text('[data-commission-runs]'), 'settling it lists the settlement')
    pg.goto(B + '/sales-reps/' + rep['id']); pg.wait_for_selector('[data-run-pay]', timeout=60000)
    ok('1,000.00' in pg.inner_text('[data-rep-kpi=net]') and '50.00' in pg.inner_text('[data-rep-kpi=commission]') and pg.locator('[data-rep-invoices] tbody tr').count() == 1, 'his statement: sales, commission and the invoice behind them')
    pg.click('[data-run-pay]'); pg.wait_for_selector('[data-run-pay-acc]'); pg.select_option('[data-run-pay-acc]', acc['BANK']['id']); pg.click('[data-run-pay-save]')
    pg.wait_for_selector('[data-run-pay]', state='detached', timeout=30000); ok('صُرفت' in pg.inner_text('[data-rep-runs]'), 'paying the commission from the bank')
    # ── the representative's own account ──
    p2.goto(B + '/my-commission'); p2.wait_for_selector('[data-rep-statement]', timeout=60000)
    ok('أحمد المندوب' in p2.inner_text('[data-rep-statement] h3') and p2.locator('[data-rep-settle]').count() == 0 and p2.locator('[data-run-cancel]').count() == 0 and 'صُرفت' in p2.inner_text('[data-rep-runs]'), 'the representative sees his own account and that his commission was paid, with no way to change it')
    ok(p2.locator('aside.sidebar a[href="/my-commission"]').count() == 1 and pg.locator('aside.sidebar a[href="/my-commission"]').count() == 0, '«my account as a representative» is in his menu only')
    bad = [x for x in errs + e2 if 'يتجاوز حد' not in x and '409' not in x]
    ok(not bad, 'no console errors ' + str(bad[:2]))
    b.close()
done()
