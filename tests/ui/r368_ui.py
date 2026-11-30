"""3.68.0 on screen: the depreciation policy and classes, recording an asset with a preview of its schedule, the asset's
page (addition, change of estimate, disposal), the movement report and the register's check; warehouse settings
(a warehouse's setup, closing it for a count, limits and shelves); the maintenance board, register, plans and a work
order from report to completion; and the fleet (vehicles, papers, fuel and consumption, trips, violations).
Runs on an establishment with the demo data, which brings the maintenance and fleet example."""
import datetime, re
from playwright.sync_api import sync_playwright
from ui_lib import *
EG = PORT == '3200'
t = demo_token('r368ui')
call = lambda p, body=None, m=None: api.call(p, body, m, tok=t)
D = lambda n=0: (datetime.date.today() + datetime.timedelta(days=n)).isoformat()
num = lambda s: float(re.sub(r'[^0-9.\-]', '', s) or 0)
def choose_first(pg, sel):
    """Picks the first real option of a select."""
    pg.wait_for_selector(sel)
    for _ in range(100):  # the options come from the server
        v = pg.eval_on_selector(sel, "e=>[...e.options].map(o=>o.value).filter(Boolean)[0]")
        if v: break
        pg.wait_for_timeout(200)
    pg.select_option(sel, v); return v
def last30(pg):
    """the boards open on «this month», which holds little on the first days of a month: look at the last 30 days instead"""
    pg.click('[data-date-range] [data-range-from]'); pg.wait_for_selector('.dp', timeout=10000)
    pg.click('[data-dp-preset="last30"]'); pg.wait_for_selector('.dp', state='hidden', timeout=10000)
def settle(pg, f, n=80):
    for _ in range(n):
        try:
            if f(): return True
        except Exception: pass
        pg.wait_for_timeout(250)
    return f()
with sync_playwright() as pw:
    b = pw.chromium.launch()
    pg, errs = signed_in(b, t)
    pg.on('dialog', lambda d: d.accept())
    # ═════════ the policy and the classes ═════════
    pg.goto(B + '/fixed-assets/policy'); pg.wait_for_selector('[data-asset-classes] tbody tr', timeout=90000)
    ok(pg.locator('[data-asset-classes] tbody tr').count() >= 7 and 'لا يُهلك' in pg.inner_text('[data-class="أراضٍ"]'), 'policy: the asset classes, land among them (never depreciated)')
    pg.select_option('[data-policy-convention]', 'NEXT_MONTH'); pg.click('[data-policy-save]'); pg.wait_for_timeout(1500)
    ok(call('/assets/policy')['policy']['convention'] == 'NEXT_MONTH', 'the convention chosen on screen is saved')
    pg.click('[data-class-new]'); pg.wait_for_selector('[data-class-name]')
    pg.fill('[data-class-name]', 'معدات اختبار'); pg.fill('[data-class-life]', '36'); pg.fill('[data-class-salvage]', '0'); pg.click('[data-class-save]')
    pg.wait_for_selector('[data-class="معدات اختبار"]', timeout=30000)
    ok('3 سنة' in pg.inner_text('[data-class="معدات اختبار"]'), 'a new class appears with its life')
    # ═════════ recording an asset ═════════
    pg.goto(B + '/assets'); pg.wait_for_selector('[data-asset-new]', timeout=90000)
    ok(pg.locator('[data-asset-open]').count() >= 1 and 'القسط الثابت' in pg.inner_text('table.tbl'), 'the list shows each asset\'s method and links to its page')
    pg.click('[data-asset-new]'); pg.wait_for_selector('[data-asset-name]')
    pg.fill('[data-asset-name]', 'جهاز قياس'); pg.fill('[data-asset-cost]', '3600')
    pg.select_option('[data-asset-class]', label='معدات اختبار'); pg.wait_for_timeout(300)
    ok(pg.input_value('[data-asset-life]') == '36' and pg.input_value('[data-asset-method]') == 'SL', 'choosing the class fills the method and the life')
    pg.fill('[data-asset-date]', D(-200)); choose_first(pg, '[data-asset-pay]')
    pg.click('[data-asset-preview]'); pg.wait_for_selector('[data-asset-preview-box]', timeout=30000)
    box = pg.inner_text('[data-asset-preview-box]')
    ok('القسط الثابت' in box and 'مجموع أرقام السنوات' in box and '100' in box, 'the preview compares the methods year by year (3,600 ÷ 36 = 100 a month)')
    pg.click('[data-asset-save]'); pg.wait_for_selector('[data-asset-name]', state='detached', timeout=30000)
    a = [x for x in call('/assets') if x['name'] == 'جهاز قياس'][0]
    ok(a['convention'] == 'NEXT_MONTH' and a['monthly'] == 100, 'the asset is saved under the policy\'s convention, 100 a month')
    # ═════════ the asset's page ═════════
    pg.goto(B + f"/fixed-assets/{a['id']}"); pg.wait_for_selector('[data-asset-facts]', timeout=90000)
    ok(pg.locator('[data-asset-schedule] tbody tr').count() == 36 and 'نشط' in pg.inner_text('[data-asset-status]'), 'its page: 36 months to come')
    pg.click('[data-asset-add]'); pg.wait_for_selector('[data-add-amount]')
    pg.fill('[data-add-amount]', '600'); choose_first(pg, '[data-add-pay]'); pg.wait_for_selector('[data-add-effect]')
    ok('4,200' in pg.inner_text('[data-add-effect]'), 'the addition shows what the cost becomes before saving (4,200)')
    pg.click('[data-add-save]'); pg.wait_for_selector('[data-add-amount]', state='detached', timeout=30000); pg.wait_for_timeout(800)
    d = call(f"/assets/{a['id']}")
    ok(d['cost'] == 4200 and len(d['depreciations']) >= 5 and '4,200' in pg.inner_text('[data-asset-facts]'), 'after the addition: cost 4,200, and the months before it were posted')
    pg.click('[data-asset-estimate]'); pg.wait_for_selector('[data-estimate-months]')
    pg.fill('[data-estimate-months]', '12'); pg.click('[data-estimate-save]'); pg.wait_for_selector('[data-estimate-months]', state='detached', timeout=30000); pg.wait_for_timeout(800)
    pg.locator('.tabs button', has_text='ما جرى على الأصل').click(); pg.wait_for_selector('[data-asset-events]')
    ok(pg.locator('[data-asset-events] tbody tr').count() == 2 and call(f"/assets/{a['id']}")['monthsLeft'] == 12, 'a new estimate of the remaining life (12 months) joins the asset\'s history')
    pg.click('[data-asset-dispose]'); pg.wait_for_selector('[data-dispose-proceeds]')
    pg.fill('[data-dispose-proceeds]', '3000'); choose_first(pg, '[data-dispose-account]'); pg.click('[data-dispose-save]')
    pg.wait_for_selector('[data-asset-status]:has-text("مستبعد")', timeout=30000)
    ok(call(f"/assets/{a['id']}")['status'] == 'DISPOSED' and pg.locator('[data-asset-dispose]').count() == 0, 'disposed from its page: no more actions on it')
    pg.goto(B + '/fixed-assets/movement'); pg.wait_for_selector('[data-movement-table] tfoot', timeout=90000); pg.wait_for_selector('[data-verify-result]', timeout=90000)
    vf = call('/assets/verify')
    ok(pg.locator('[data-movement-table] tbody tr').count() >= 2 and pg.locator('[data-check]').count() >= 8, 'movement by class, and the register\'s checks listed')
    ok(vf['ok'] and 'السجل سليم' in pg.inner_text('[data-verify-result]'), 'the demo data\'s asset register passes its check ' + str([(c['key'], c['sample'][:1]) for c in vf['checks'] if c['level'] == 'bad']))
    call('/assets/policy', {'convention': 'FULL_MONTH'}, 'PUT')
    # ═════════ warehouse settings ═════════
    pg.goto(B + '/inventory/settings'); pg.wait_for_selector('[data-wh-table] tbody tr', timeout=90000)
    ok(pg.locator('[data-wh-table] tbody tr').count() >= 1 and pg.locator('[data-co-negative]').count() == 1, 'warehouse settings: the establishment\'s two settings and the warehouses')
    pg.locator('[data-wh-edit]').first.click(); pg.wait_for_selector('[data-wh-keeper]')
    pg.fill('[data-wh-keeper]', 'سالم الحربي'); pg.select_option('[data-wh-kind]', 'MAIN'); pg.click('[data-wh-save]'); pg.wait_for_selector('[data-wh-keeper]', state='detached', timeout=30000); pg.wait_for_timeout(600)
    ok('سالم الحربي' in pg.inner_text('[data-wh-table]'), 'a warehouse\'s keeper is saved')
    ok(pg.locator('[data-wh-below]').count() >= 1, 'the example\'s spare part under its minimum shows on its warehouse')
    pg.locator('[data-wh-levels]').first.click(); pg.wait_for_selector('[data-levels-table] tbody tr', timeout=60000)
    pg.select_option('[data-levels-only]', 'BELOW'); pg.wait_for_timeout(1500)
    ok(pg.locator('[data-levels-table] tbody tr').count() >= 1 and 'تحت الحد الأدنى' in pg.inner_text('[data-levels-table]') and pg.locator('[data-level="MX-HOS"] [data-level-bin]').input_value() == 'ص-04', 'limits: the hose under its minimum, on its shelf')
    row = pg.locator('[data-levels-table] tbody tr').first; row.locator('[data-level-min]').fill('1'); row.locator('[data-level-max]').fill('5')
    pg.click('[data-levels-save]'); pg.wait_for_timeout(2000)
    pg.select_option('[data-levels-only]', ''); pg.wait_for_selector('[data-levels-table] tbody tr'); pg.wait_for_timeout(800)
    ok('ضمن الحدود' in pg.inner_text('[data-level="MX-HOS"]'), 'lowering the minimum on screen puts the item back within its limits')
    pg.locator('.modal button', has_text='إغلاق').click(); pg.wait_for_selector('[data-levels-table]', state='detached')
    pg.locator('[data-wh-freeze]').first.click(); pg.wait_for_selector('[data-wh-frozen]', timeout=30000)
    ok('فتح بعد الجرد' in pg.inner_text('[data-wh-table]'), 'a warehouse closed for a count says so')
    pg.locator('[data-wh-freeze]').first.click(); pg.wait_for_selector('[data-wh-frozen]', state='detached', timeout=30000)
    # ═════════ maintenance ═════════
    pg.goto(B + '/maintenance'); pg.wait_for_selector('[data-maint-kpis]', timeout=90000)
    ok(num(pg.inner_text('[data-kpi-down] b')) >= 1 and pg.locator('[data-maint-open] tbody tr').count() >= 3, 'maintenance board: the forklift is down, and the open orders are listed')
    last30(pg); settle(pg, lambda: pg.locator('[data-maint-causes] tbody tr').count() >= 1)
    ok(pg.locator('[data-maint-trend] > div').count() == 6 and pg.locator('[data-maint-causes] tbody tr').count() >= 1, 'six months of history and the causes of failures (last 30 days)')
    pg.goto(B + '/maintenance/assets'); pg.wait_for_selector('[data-masset-table] tbody tr', timeout=90000)
    ok(pg.locator('[data-masset-table] tbody tr').count() >= 7 and 'متوقف' in pg.inner_text('[data-masset="MX-FRK"]'), 'the register: equipment, buildings and the two vehicles; the forklift marked down')
    pg.click('[data-masset-new]'); pg.wait_for_selector('[data-masset-name]')
    pg.fill('[data-masset-name]', 'مضخة مياه'); pg.fill('[data-masset-location]', 'السطح'); pg.select_option('[data-masset-meter-unit]', 'HOURS'); pg.fill('[data-masset-meter]', '120'); pg.click('[data-masset-save]')
    pg.wait_for_selector('[data-masset-name]', state='detached', timeout=30000); pg.wait_for_timeout(800)
    pump = [x for x in call('/maintenance/assets') if x['name'] == 'مضخة مياه'][0]
    ok(pump['meter'] == 120 and 'مضخة مياه' in pg.inner_text('[data-masset-table]'), 'a new piece of equipment joins the register with its meter')
    # a plan that is already overdue raises its order from the plans screen
    pg.goto(B + '/maintenance/plans'); pg.wait_for_selector('[data-plans-table] tbody tr', timeout=90000)
    ok(pg.locator('[data-plans-table] tbody tr').count() >= 6 and pg.locator('[data-plan-state]', has_text='في موعدها').count() >= 1, 'the example\'s plans with their state')
    pg.click('[data-plan-new]'); pg.wait_for_selector('[data-plan-title]')
    pg.select_option('[data-plan-asset]', pump['id']); pg.fill('[data-plan-title]', 'فحص المضخة'); pg.fill('[data-plan-every]', '10'); pg.fill('[data-plan-last]', D(-20)); pg.fill('[data-plan-checklist]', 'فحص الضغط\nفحص التسريب')
    pg.click('[data-plan-save]'); pg.wait_for_selector('[data-plan-title]', state='detached', timeout=30000); pg.wait_for_selector('[data-plan="فحص المضخة"]')
    ok('فات موعدها' in pg.inner_text('[data-plan="فحص المضخة"]') and '(1)' in pg.inner_text('[data-plans-generate]'), 'a plan last done 20 days ago, every 10: overdue, one order to raise')
    pg.click('[data-plans-generate]'); pg.wait_for_selector('[data-plan="فحص المضخة"] a[href*="open="]', timeout=30000)
    ok('WO-' in pg.inner_text('[data-plan="فحص المضخة"]'), 'its work order is raised and linked from the plan')
    # a breakdown from report to completion
    pg.goto(B + '/maintenance/orders?new=1'); pg.wait_for_selector('[data-order-title]', timeout=90000)
    pg.select_option('[data-order-asset]', pump['id']); pg.fill('[data-order-title]', 'المضخة لا تسحب'); pg.check('[data-order-stopped]'); pg.click('[data-order-save]')
    pg.wait_for_selector('[data-panel-status]', timeout=30000)
    ok('مفتوح' in pg.inner_text('[data-panel-status]') and call(f"/maintenance/assets/{pump['id']}")['status'] == 'DOWN', 'the report opens its order and marks the pump down')
    pg.click('[data-order-start]'); pg.wait_for_selector('[data-panel-status]:has-text("تحت التنفيذ")', timeout=30000)
    pg.click('[data-order-parts]'); pg.wait_for_selector('[data-parts-qty]')
    pg.locator('.modal input[placeholder*="ابحث بالاسم"]').last.fill('MX-OIL'); pg.wait_for_selector('.suggest div:has-text("MX-OIL")', timeout=30000); pg.locator('.suggest div:has-text("MX-OIL")').first.click()
    pg.fill('[data-parts-qty]', '2'); pg.click('[data-parts-save]'); pg.wait_for_selector('[data-parts-table] tbody tr', timeout=30000)
    ok('44' in pg.inner_text('[data-parts-table]'), 'two litres of oil at 22 are issued to the order (44)')
    pg.click('[data-order-labor]'); pg.wait_for_selector('[data-labor-hours]')
    pg.fill('[data-labor-name]', 'فني المضخات'); pg.fill('[data-labor-hours]', '1.5'); pg.fill('[data-labor-rate]', '40'); pg.click('[data-labor-save]'); pg.wait_for_selector('[data-labor-table] tbody tr', timeout=30000)
    pg.click('[data-order-complete]'); pg.wait_for_selector('[data-complete-resolution]')
    pg.select_option('[data-complete-cause]', 'MECHANICAL'); pg.fill('[data-complete-resolution]', 'تغيير الزيت وتنظيف المصفاة'); pg.fill('[data-complete-meter]', '125'); pg.click('[data-complete-save]')
    pg.wait_for_selector('[data-panel-status]:has-text("منجز")', timeout=30000)
    o = [x for x in call('/maintenance/orders?status=DONE') if x['title'] == 'المضخة لا تسحب'][0]
    ok(o['totalCost'] == 104 and '104' in pg.inner_text('[data-order-total]') and call(f"/maintenance/assets/{pump['id']}")['status'] == 'ACTIVE', 'closed: 44 of parts + 60 of labour = 104, and the pump runs again at meter 125')
    pg.locator('.modal button', has_text='إغلاق').last.click()
    pg.goto(B + f"/maintenance/assets/{pump['id']}"); pg.wait_for_selector('[data-masset-kpis]', timeout=90000)
    ok('125' in pg.inner_text('.facts') and pg.locator('[data-orders-table] tbody tr').count() == 2 and pg.locator('[data-plans-table] tbody tr').count() == 1, 'the pump\'s card: its meter, its two orders and its plan')
    # ═════════ fleet ═════════
    pg.goto(B + '/fleet'); pg.wait_for_selector('[data-fleet-kpis]', timeout=90000)
    ok(num(pg.inner_text('[data-kpi-papers] b')) >= 1 and pg.locator('[data-fleet-costs] tbody tr').count() == 2 and pg.locator('[data-fleet-papers] tbody tr').count() >= 2, 'fleet board: an expired paper, the two vehicles\' costs, papers to renew')
    pg.goto(B + '/fleet/vehicles?new=1'); pg.wait_for_selector('[data-vehicle-plate]', timeout=90000)
    pg.fill('[data-vehicle-plate]', 'ت ج ر 9001'); pg.fill('[data-vehicle-make]', 'نيسان'); pg.fill('[data-vehicle-model]', 'صني'); pg.fill('[data-vehicle-odo]', '1000'); pg.fill('[data-vehicle-tank]', '45'); pg.click('[data-vehicle-save]')
    pg.wait_for_selector('[data-vehicle-plate]', state='detached', timeout=30000); pg.wait_for_selector('[data-vehicles-table] tbody tr:has-text("ت ج ر 9001")', timeout=30000)
    ok(pg.locator('[data-vehicles-table] tbody tr').count() == 3 and pg.locator('[data-vehicle-expired]').count() == 1 and 'في رحلة' in pg.inner_text('[data-vehicles-table]'), 'a vehicle added from the screen; one has an expired paper, one is out on a trip')
    vs = call('/fleet/vehicles'); v1 = [x for x in vs if x['fuelType'] == 'DIESEL'][0]
    pg.goto(B + f"/fleet/vehicles/{v1['id']}"); pg.wait_for_selector('[data-vehicle-facts]', timeout=90000)
    ok(pg.locator('[data-vehicle-papers] .badge').count() == 4 and 'كم/لتر' in pg.inner_text('[data-vehicle-facts]') and pg.inner_text('[data-vehicle-cpk] b').strip() != '—', 'the vehicle\'s page: four papers with their dates, its consumption and its cost per kilometre')
    pg.locator('.tabs button', has_text='الوقود').click(); pg.wait_for_selector('[data-fuel-table] tbody tr')
    n0 = pg.locator('[data-fuel-table] tbody tr').count()
    pg.click('[data-v-fuel]'); pg.wait_for_selector('[data-fuel-odo]')
    pg.fill('[data-fuel-odo]', '41570'); pg.fill('[data-fuel-liters]', '42'); pg.fill('[data-fuel-amount]', '70'); pg.click('[data-fuel-save]')
    pg.wait_for_selector('[data-fill="41570"]', timeout=30000)
    # the last full tank was at 41,150: 420 km on 42 litres = 10 km a litre
    ok(pg.locator('[data-fuel-table] tbody tr').count() == n0 + 1 and pg.inner_text('[data-fill="41570"] [data-fill-kml]').strip() == '10', 'a fill from the screen: 420 km since the last full tank on 42 litres = 10 km/L')
    pg.locator('.tabs button', has_text='الصيانة').click(); pg.wait_for_selector('[data-vehicle-orders] tbody tr')
    ok('تغيير زيت المحرك' in pg.inner_text('[data-vehicle-orders]'), 'the service that came due by kilometres is among its work orders')
    pg.goto(B + '/fleet/trips'); pg.wait_for_selector('[data-trips-table] tbody tr', timeout=90000)
    pg.locator('[data-trip-close]').first.click(); pg.wait_for_selector('[data-trip-odo-end]')
    start = [x for x in call('/fleet/trips?status=OPEN')][0]['odoStart']
    pg.fill('[data-trip-odo-end]', str(int(start) + 35)); pg.click('[data-trip-close-save]'); pg.wait_for_selector('[data-trip-odo-end]', state='detached', timeout=30000); pg.wait_for_timeout(800)
    ok(pg.locator('[data-trip-close]').count() == 0 and '35' in pg.inner_text('[data-trips-table] tbody tr:first-child [data-trip-distance]'), 'the open trip is closed: 35 km')
    pg.goto(B + '/fleet/incidents'); pg.wait_for_selector('[data-incidents-table] tbody tr', timeout=90000)
    ok(pg.locator('[data-incidents-table] tbody tr').count() == 3, 'two violations and an accident')
    pg.locator('[data-incident-pay]').first.click(); pg.wait_for_selector('[data-pay-account]'); choose_first(pg, '[data-pay-account]'); pg.click('[data-pay-save]')
    pg.wait_for_selector('[data-pay-account]', state='detached', timeout=30000); pg.wait_for_timeout(800)
    ok(pg.locator('[data-incident-status]', has_text='مسددة').count() == 2 and any(x['expenseId'] for x in call('/fleet/incidents?status=PAID')), 'the open violation is paid from an account and becomes an expense')
    pg.goto(B + '/fleet/documents'); pg.wait_for_selector('[data-docs-table] tbody tr', timeout=90000)
    c0 = call('/fleet/documents')['counts']
    ok(c0['expired'] >= 1 and c0['soon'] >= 2 and c0['missing'] == 3 and str(c0['expired']) + ' منتهية' in pg.inner_text('[data-docs-counts]'), 'papers across the fleet: expired, ending soon, and the new vehicle\'s three not on file')
    pg.locator('[data-docs-table] tbody tr', has=pg.locator('[data-doc-state]', has_text='منتهية')).first.locator('[data-doc-renew]').click(); pg.wait_for_selector('[data-doc-expiry]')
    pg.fill('[data-doc-expiry]', D(365)); pg.click('[data-doc-save]'); pg.wait_for_selector('[data-doc-expiry]', state='detached', timeout=30000); pg.wait_for_timeout(800)
    ok(call('/fleet/documents')['counts']['expired'] == c0['expired'] - 1, 'renewing the expired inspection from its row clears it')
    ok(not errs, 'no page or console errors ' + str(errs[:3]))
    # ═════════ a phone ═════════
    ph, perrs = signed_in(b, t, viewport={'width': 360, 'height': 740}, is_mobile=True, has_touch=True)
    wide = []
    for path in [f"/fixed-assets/{a['id']}", '/fixed-assets/policy', '/inventory/settings', f"/maintenance/assets/{pump['id']}", '/maintenance/orders', f"/fleet/vehicles/{v1['id']}", '/fleet/fuel']:
        ph.goto(B + path)
        try: ph.wait_for_load_state('networkidle', timeout=8000)
        except Exception: pass
        ph.wait_for_timeout(500)
        if ph.evaluate("document.documentElement.scrollWidth > document.documentElement.clientWidth + 2"): wide.append(path)
    ok(not wide and not perrs, 'on a phone the new pages do not scroll sideways ' + str(wide) + str(perrs[:2]))
    b.close()
done()
