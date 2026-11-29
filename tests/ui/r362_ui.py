"""3.62: the operations board on the demo data (sections, period presets, links) and the network and devices screen."""
import time
from playwright.sync_api import sync_playwright
from ui_lib import *
t = demo_token('r362ui'); c = lambda *a, **k: api.call(*a, tok=t, **k)
st = str(time.time_ns())
with sync_playwright() as pw:
    b = pw.chromium.launch(); pg, errs = signed_in(b, t)
    pg.goto(B + '/operations'); pg.wait_for_selector('[data-ops-section=sales]', timeout=120000)
    keys = pg.eval_on_selector_all('[data-ops-section]', 'els => els.map(e => e.dataset.opsSection)')
    ok(all(k in keys for k in ['sales', 'purchases', 'cash', 'expenses', 'inventory', 'gl']), 'the operations board shows the sections of the establishment ' + str(keys))
    ok(pg.locator('aside.sidebar a[href="/operations"]').count() == 1, 'and sits in the menu')
    pg.click('[data-ops-preset=year]')
    pg.wait_for_selector('[data-ops-preset=year].active'); time.sleep(1.5); pg.wait_for_selector('[data-ops-section=sales] [data-ops-kpi=net] [data-ops-value]')
    v = pg.inner_text('[data-ops-section=sales] [data-ops-kpi=net] [data-ops-value]')
    api_v = [s for s in c('/dashboard/operations?from=%s-01-01&to=%s' % (time.strftime('%Y'), time.strftime('%Y-%m-%d')))['sections'] if s['key'] == 'sales'][0]['kpis'][0]['value']
    ok(api_v > 0 and ''.join(ch for ch in v if ch.isdigit() or ch == '.').startswith(str(int(api_v))), f'this year: net sales on the screen ({v.strip()}) are the figure the server computed ({api_v})')
    ok('تُقارن بالفترة السابقة' in pg.inner_text('[data-ops-prev]') and pg.locator('[data-ops-section=sales] [data-ops-top] tr').count() >= 1, 'with the period it is compared to and the top customers')
    ok(pg.locator('[data-ops-kpi][data-tone=bad], [data-ops-kpi][data-tone=warn]').count() >= 1, 'figures that need attention are marked')
    pg.click('[data-ops-section=sales] .card-h a'); pg.wait_for_url('**/sales/invoices', timeout=30000); ok(True, '«open the section» goes to its screen')
    # network and devices
    pg.goto(B + '/network'); pg.wait_for_selector('[data-devices] [data-device]', timeout=60000)
    ok(pg.get_attribute('[data-lan-state]', 'data-lan-state') == 'cloud' and B in pg.inner_text('[data-lan-url]'), 'on the server: every device uses the same address, shown to copy')
    ok(pg.locator('[data-device]').count() == 1 and 'هذا الجهاز' in pg.inner_text('[data-device]') and pg.locator('[data-device-end]').count() == 0, 'this device is listed as the current one, with no button to end itself')
    c('/users', {'email': f'pos{st}@t.sa', 'fullName': 'كاشير الصالة', 'password': 'Passw0rd!', 'role': 'POS_ONLY'})
    t2 = api.call('/auth/login', {'email': f'pos{st}@t.sa', 'password': 'Passw0rd!'})['token']
    pg.click('text=تحديث'); pg.wait_for_selector('[data-device-end]', timeout=30000)
    row = pg.locator('[data-device]', has_text='كاشير الصالة').inner_text()
    ok(pg.locator('[data-device]').count() == 2 and 'شاشة البيع' in row and 'نشط الآن' in row, 'a cashier who signs in appears with his role and «active now»')
    pg.once('dialog', lambda d: d.accept()); pg.click('[data-device-end]'); pg.wait_for_selector('[data-device-end]', state='detached', timeout=30000)
    try: api.call('/auth/me', tok=t2); gone = False
    except api.E as e: gone = '401' in str(e)
    ok(gone and pg.locator('[data-device]').count() == 1, 'ending his session signs him out and removes the row')
    ok(not errs, 'no console errors ' + str(errs[:2]))
    b.close()
done()
