"""3.61: the roles screen (ready roles, defining one with its sections, limits, hidden screens and first screen), what a
member of that role then sees, the cashier who sees the selling screen only, and a second establishment under the account."""
import time
from playwright.sync_api import sync_playwright
from ui_lib import *
t = api.register('r361ui'); c = lambda *a, **k: api.call(*a, tok=t, **k)
st = str(time.time_ns())
with sync_playwright() as pw:
    b = pw.chromium.launch(); pg, errs = signed_in(b, t)
    pg.goto(B + '/roles'); pg.wait_for_selector('[data-roles-builtin]', timeout=90000)
    keys = pg.eval_on_selector_all('[data-roles-builtin] [data-role-row]', 'els => els.map(e => e.dataset.roleRow)')
    ok(all(k in keys for k in ['OWNER', 'CFO', 'CHIEF_ACCOUNTANT', 'DEPT_HEAD', 'REVIEWER', 'DATA_ENTRY', 'POS_ONLY', 'ACCOUNTANT']), 'the roles screen lists the ready roles: finance manager, chief accountant, department head, reviewer, data entry…')
    ok('اعتماد' in pg.inner_text('[data-role-row=REVIEWER]') and 'لا يحذف' in pg.inner_text('[data-role-row=DATA_ENTRY]') and 'شاشة البيع فقط' in pg.inner_text('[data-role-row=POS_ONLY]'), 'each with what it approves and what it is kept from')
    # define a role
    pg.click('[data-role-new]'); pg.wait_for_selector('[data-role-editor]')
    pg.fill('[data-role-name]', 'محاسب العملاء')
    pg.check('[data-perm="sales.write"]')
    ok(pg.is_checked('[data-perm="sales.read"]'), 'ticking «enters» ticks «reads» with it')
    pg.check('[data-perm="partners.read"]'); pg.check('[data-perm="products.read"]'); pg.check('[data-limit="no-delete"]')
    pg.click('[data-role-screens]'); pg.wait_for_selector('[data-role-hidden]')
    ok(pg.locator('[data-role-hidden] [data-screen="g:gl"]').count() == 0 and pg.locator('[data-role-hidden] [data-screen="/sales/quotations"]').count() == 1, 'the screens list offers only what the role\'s sections allow')
    pg.uncheck('[data-screen="/sales/quotations"]')
    pg.select_option('[data-role-landing]', '/sales/invoices')
    pg.click('[data-role-save]'); pg.wait_for_selector('[data-roles-custom] [data-role-row]', timeout=30000)
    row = pg.inner_text('[data-roles-custom] [data-role-row]')
    ok('محاسب العملاء' in row and 'المبيعات' in row and 'لا يحذف' in row and '1 شاشة مخفية' in row.replace('١', '1'), 'the defined role is listed with what it enters, its limit and its hidden screen')
    role = [x for x in c('/roles')['custom'] if x['name'] == 'محاسب العملاء'][0]
    ok(role['hidden'] == ['/sales/quotations'] and role['landing'] == '/sales/invoices' and 'sales.write' in role['perms'] and role['limits'] == ['no-delete'], 'and saved as entered')
    # the users screen offers it
    pg.goto(B + '/settings/users'); pg.wait_for_selector('[data-roles-hint]', timeout=60000)
    pg.click('text=＋ مستخدم'); pg.wait_for_selector('.modal select')
    opts = pg.eval_on_selector_all('.modal select option', 'els => els.map(e => e.value)')
    ok(role['key'] in opts and 'CFO' in opts and 'REVIEWER' in opts, 'the users screen offers the defined role beside the ready ones')
    # a member of that role
    c('/users', {'email': f'ar{st}@t.sa', 'fullName': 'محاسب العملاء', 'password': 'Passw0rd!', 'role': role['key']})
    t2 = api.call('/auth/login', {'email': f'ar{st}@t.sa', 'password': 'Passw0rd!'})['token']
    p2, e2 = signed_in(b, t2)
    p2.goto(B + '/'); p2.wait_for_url('**/sales/invoices', timeout=90000); p2.wait_for_selector('aside.sidebar nav [data-nav-group=sales]')
    ok(True, 'signing in opens the role\'s first screen (sales invoices)')
    ok(p2.locator('aside.sidebar a[href="/sales/quotations"]').count() == 0 and p2.locator('aside.sidebar a[href="/sales/invoices"]').count() >= 1, 'the hidden screen is out of his menu')
    ok(p2.locator('[data-nav-group=gl]').count() == 0 and p2.locator('aside.sidebar a[href="/purchases/invoices"]').count() == 0 and p2.locator('[data-nav-group=settings] a[href="/roles"]').count() == 0, 'so are the sections outside his role')
    ok('محاسب العملاء' in p2.inner_text('aside.sidebar .company'), 'the side bar names his role')
    p2.goto(B + '/sales/quotations'); p2.wait_for_selector('[data-screen-hidden]', timeout=60000)
    ok('غير متاحة لدورك' in p2.inner_text('[data-screen-hidden]'), 'opening the hidden screen by its address is refused with a clear message')
    p2.click('a.home-btn'); p2.wait_for_selector('[data-screen-hidden]', state='detached'); ok(p2.url.rstrip('/') == B, 'the home button still opens the dashboard')
    ok(not e2, 'no console errors for the member ' + str(e2[:2]))
    # the cashier who sees the selling screen only
    c('/users', {'email': f'pos{st}@t.sa', 'fullName': 'كاشير الصالة', 'password': 'Passw0rd!', 'role': 'POS_ONLY'})
    t3 = api.call('/auth/login', {'email': f'pos{st}@t.sa', 'password': 'Passw0rd!'})['token']
    p3, e3 = signed_in(b, t3)
    p3.goto(B + '/'); p3.wait_for_url('**/pos', timeout=90000); p3.wait_for_selector('[data-pos-leave]', timeout=60000)
    ok(p3.locator('aside.sidebar').count() == 0 and 'تسجيل الخروج' in p3.inner_text('[data-pos-leave]'), 'the selling-screen cashier lands on the point of sale: no menu, and the back button signs out')
    p3.goto(B + '/sales/invoices'); p3.wait_for_url('**/pos', timeout=60000); ok(True, 'any other address brings him back to the point of sale')
    p3.once('dialog', lambda d: d.accept()); p3.click('[data-pos-leave]'); p3.wait_for_url('**/login', timeout=30000); ok(True, 'and the button signs him out')
    # a second establishment under the same account
    pg.goto(B + '/companies'); pg.wait_for_selector('[data-companies-page]', timeout=60000)
    ok(pg.locator('[data-company]').count() == 1 and pg.is_disabled('[data-company-create]'), 'my establishments: one so far, and creating needs a name')
    pg.fill('[data-company-name]', 'الشركة الثانية'); pg.click('[data-company-create]')
    pg.locator('aside.sidebar .company b', has_text='الشركة الثانية').wait_for(timeout=90000)
    ok(pg.url.rstrip('/') == B, 'the new establishment opens on its dashboard')
    sw = pg.locator('.topbar select[aria-label="المنشأة"]'); sw.wait_for(timeout=30000)
    ok(sw.locator('option').count() == 3, 'the switcher at the top now lists both, and the way to add another')
    pg.goto(B + '/companies'); pg.wait_for_selector('[data-company-open]', timeout=60000)
    ok(pg.locator('[data-company]').count() == 2, 'both are listed')
    pg.click('[data-company-open]')
    pg.locator('aside.sidebar .company b', has_text='r361ui').wait_for(timeout=90000)
    ok(len(api.call('/roles', tok=pg.evaluate("localStorage.getItem('mz_token')"))['custom']) == 1, 'opening the first one again shows its own roles')
    ok(not errs and not e3, 'no console errors ' + str((errs + e3)[:2]))
    b.close()
done()
