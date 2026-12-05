"""3.67.0 on screen: the KPI scorecard and its targets, customer segments, manufacturing KPIs with a stoppage and a
service interval, repeating an order, subscription KPIs, coupons and the cancellation code, rental KPIs and hand-over
records, and a member's temporary access (the matrix, and what he sees once it has ended)."""
import datetime
from playwright.sync_api import sync_playwright
from ui_lib import *
EG = PORT == '3200'
t = demo_token('r367ui')
call = lambda p, body=None, m=None: api.call(p, body, m, tok=t)
D = lambda n=0: (datetime.date.today() + datetime.timedelta(days=n)).isoformat()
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
    # ── KPI scorecard ──
    pg.goto(B + '/kpi'); pg.wait_for_selector('[data-kpi]', timeout=90000)
    ok(pg.locator('[data-kpi]').count() == 21 and pg.locator('[data-kpi-group]').count() >= 5, 'scorecard: 21 indicators in their groups')
    ok(pg.locator('[data-kpi="revenue"] svg.kpi-spark').count() == 1 and pg.locator('[data-kpi="revenue"] [data-kpi-change]').count() <= 1, 'an indicator shows its value, its change and a twelve-month line')
    ok(pg.locator('[data-date-range] input[type="date"]').count() == 2, 'the period is chosen with the calendar range')
    pg.click('[data-kpi-targets]'); pg.wait_for_selector('[data-kpi-target-input="grossMargin"]')
    pg.fill('[data-kpi-target-input="grossMargin"]', '99'); pg.fill('[data-kpi-target-input="dso"]', '400')
    pg.click('[data-kpi-targets-save]'); pg.wait_for_selector('[data-kpi="grossMargin"][data-kpi-status="bad"]', timeout=60000)
    ok('99' in pg.inner_text('[data-kpi="grossMargin"] [data-kpi-target]') and pg.get_attribute('[data-kpi="dso"]', 'data-kpi-status') == 'good', 'targets: a gross margin of 99% is missed (red); collection within 400 days is met (green)')
    ok('2 / 21' in pg.inner_text('[data-kpi-summary]'), 'the summary counts the two indicators with a target')
    pg.locator('[data-kpi-summary] button', has_text='تحتاج علاجاً').click(); pg.wait_for_timeout(400)
    ok(pg.locator('[data-kpi]').count() >= 1 and pg.locator('[data-kpi]:not([data-kpi-status="bad"])').count() == 0, 'pressing a counter shows the indicators of that status only')
    # ── customers ──
    pg.goto(B + '/kpi?tab=customers'); pg.wait_for_selector('[data-segments]', timeout=90000)
    ok(pg.locator('[data-segment]').count() == 6 and pg.locator('[data-cohorts] tbody tr').count() >= 3, 'customers: six segments and the retention table')
    seg = pg.locator('[data-segment]', has_text='الأبطال').first; seg.click(); pg.wait_for_selector('[data-segment-detail]')
    ok(pg.locator('[data-segment-detail] tbody tr').count() >= 1 and 'حافظ عليهم' in pg.inner_text('[data-segment-detail]'), 'a segment opens its customers and what to do with them')
    # ── manufacturing ──
    pg.goto(B + '/mfg/kpi'); pg.wait_for_selector('[data-mfg-kpis]', timeout=90000)
    ok('%' in pg.inner_text('[data-mfg-oee]') and pg.locator('[data-mfg-centers] tbody tr').count() >= 4, 'manufacturing: OEE and the work centres')
    last30(pg); settle(pg, lambda: pg.locator('[data-downtime-log] tbody tr').count() >= 3 and pg.locator('[data-mfg-reasons] tbody tr').count() >= 3)
    # «this month» renders first; on later days of a month it already has 3+ rows, so wait for the last-30-days rows to settle
    pg.wait_for_load_state('networkidle'); prev = -1
    for _ in range(40):
        cur = pg.locator('[data-downtime-log] tbody tr').count()
        if cur == prev: break
        prev = cur; pg.wait_for_timeout(750)
    r0 = pg.locator('[data-downtime-log] tbody tr').count()
    ok(r0 >= 3 and pg.locator('[data-mfg-reasons] tbody tr').count() >= 3, 'the example brings stoppages and their reasons (last 30 days)')
    pg.click('[data-downtime-new]'); pg.wait_for_selector('[data-downtime-minutes]')
    pg.fill('[data-downtime-minutes]', '35'); pg.select_option('[data-downtime-reason]', 'POWER')
    settle(pg, lambda: pg.locator('[data-downtime-save]').is_enabled())  # the work centre is chosen once the list loads (slow on CI)
    pg.click('[data-downtime-save]')
    ok(settle(pg, lambda: pg.locator('[data-downtime-log] tbody tr').count() == r0 + 1 and 'انقطاع كهرباء' in pg.inner_text('[data-mfg-reasons]')), 'a stoppage recorded from the screen joins the log and the reasons')
    pg.locator('[data-centre-service]').first.click(); pg.wait_for_selector('[data-service-every]')
    pg.fill('[data-service-every]', '45'); pg.click('[data-service-save]'); pg.wait_for_timeout(2000)
    ok('كل 45 يوماً' in pg.inner_text('[data-mfg-centers]'), 'a service interval is set on a work centre')
    mo = [o for o in call('/mfg/orders') if o['status'] == 'DONE'][0]
    pg.goto(B + f"/mfg/orders/{mo['id']}"); pg.wait_for_selector('[data-mo-duplicate]', timeout=60000)
    pg.click('[data-mo-duplicate]'); pg.wait_for_timeout(3000)
    ok(mo['id'] not in pg.url and '/mfg/orders/' in pg.url and 'مسودة' in pg.inner_text('.content'), 'repeating an order opens a new draft')
    # ── subscriptions ──
    pg.goto(B + '/subs/kpi'); pg.wait_for_selector('[data-subs-movement]', timeout=90000)
    ok(pg.locator('[data-subs-movement] tbody tr').count() == 6 and pg.locator('[data-reason="MOVED"]').count() == 1 and pg.locator('[data-subs-forecast] tbody tr').count() == 3, 'subscriptions: six months of movement, the reasons for leaving, three months of expected billing')
    pg.goto(B + '/subs/renewals'); pg.wait_for_selector('[data-subs-renewals]', timeout=60000)
    pg.select_option('[data-subs-renewals] select', '60'); pg.wait_for_timeout(1500)
    ok(pg.locator('[data-renewals] tbody tr').count() >= 1 and pg.locator('[data-renew-wa]').count() >= 1, 'renewals: who ends within 60 days, with a WhatsApp reminder')
    pg.goto(B + '/subs/plans'); pg.wait_for_selector('[data-coupons]', timeout=60000)
    ok(pg.locator('[data-coupon="WELCOME25"]').count() == 1, 'the plans page lists the coupons')
    pg.click('[data-coupon-new]'); pg.wait_for_selector('[data-coupon-code]')
    pg.fill('[data-coupon-code]', 'ramadan'); pg.fill('[data-coupon-pct]', '15'); pg.fill('[data-coupon-periods]', '3'); pg.click('[data-coupon-save]')
    pg.wait_for_selector('[data-coupon="RAMADAN"]', timeout=20000)
    ok('15%' in pg.inner_text('[data-coupon="RAMADAN"]'), 'a coupon is added from the screen (the code in capitals)')
    pg.goto(B + '/subs/list?new=1'); pg.wait_for_selector('[data-sub-coupon]', timeout=60000)
    pg.fill('[data-sub-coupon]', 'RAMADAN'); pg.wait_for_timeout(1500)
    ok('خصم 15% على أول 3 فترة' in pg.inner_text('.modal'), 'the new-subscriber form checks the coupon as it is typed')
    pg.fill('[data-sub-coupon]', 'NOPE'); pg.wait_for_selector('[data-sub-coupon-error]', timeout=10000)
    ok(pg.locator('[data-sub-save]').is_disabled(), 'an unknown coupon stops the save')
    live = [s for s in call('/subs') if s['status'] == 'ACTIVE'][0]
    pg.goto(B + f"/subs/{live['id']}"); pg.wait_for_selector('.content', timeout=60000); pg.wait_for_timeout(1200)
    pg.locator('button', has_text='إلغاء الاشتراك').first.click(); pg.wait_for_selector('[data-cancel-code]')
    ok(pg.locator('[data-cancel-code] option').count() == 8, 'cancelling asks why, from a list of seven reasons')
    pg.keyboard.press('Escape')
    # ── rentals ──
    pg.goto(B + '/rentals/kpi'); pg.wait_for_selector('[data-rentals-kpis]', timeout=90000)
    ok('%' in pg.inner_text('[data-rental-util]') and pg.locator('[data-rental-trend] > div').count() == 6, 'rentals: fleet utilisation and six months of history')
    cts = call('/rentals/contracts')
    done_ct = [c for c in cts if c['status'] in ('RETURNED', 'CLOSED')][0]
    pg.goto(B + f"/rentals/contracts/{done_ct['id']}"); pg.wait_for_selector('[data-inspections]', timeout=60000)
    txt = pg.inner_text('[data-inspections]')
    ok('أضرار جديدة' in txt and 'المقصورة الداخلية' in txt and 'استخدام 870' in txt, 'the returned car: 870 km driven and a new note on the cabin')
    act = [c for c in cts if c['status'] == 'ACTIVE'][0]
    pg.goto(B + f"/rentals/contracts/{act['id']}"); pg.wait_for_selector('[data-inspect="out"]', timeout=60000)
    pg.locator('[data-inspect="out"]').first.click(); pg.wait_for_selector('[data-inspect-items] tbody tr')
    n_items = pg.locator('[data-inspect-items] tbody tr').count()
    pg.select_option('[data-inspect-ok="0"]', '0'); pg.click('[data-inspect-save]'); pg.wait_for_timeout(2500)
    ok(n_items >= 3 and '1 ملاحظة' in pg.inner_text('[data-inspections]'), 'a delivery record is saved from its ready checklist, with one point noted')
    pg.locator('[data-inspections] button', has_text='🖨').first.click(); pg.wait_for_selector('[data-inspect-print]')
    ok('محضر تسليم أصل مؤجَّر' in pg.inner_text('[data-inspect-print]') and 'التوقيع' in pg.inner_text('[data-inspect-print]'), 'the record prints with the two signatures')
    ok(not errs, 'no page errors ' + str(errs[:2]))
    # ── members: temporary access ──
    import time as _t
    em = f'tmp{_t.time_ns()}@t.sa'
    u = call('/users', {'email': em, 'fullName': 'مراجع مؤقت', 'password': 'Passw0rd!', 'role': 'VIEWER'})
    pg.goto(B + '/settings/users'); pg.wait_for_selector('[data-user-access]', timeout=60000)
    pg.locator('tr', has_text='مراجع مؤقت').locator('[data-user-access]').click(); pg.wait_for_selector('[data-access-expires]')
    pg.fill('[data-access-expires]', D(-1)); pg.click('[data-access-save]'); pg.wait_for_selector('[data-user-expires]', timeout=20000)
    ok('انتهت صلاحيته' in pg.inner_text('[data-user-expires]'), 'the users screen sets the last day and shows that it has passed')
    pg.click('[data-matrix-link]'); pg.wait_for_selector('[data-matrix]', timeout=60000)
    row = pg.locator(f'[data-member="{em}"]')
    ok(row.count() == 1 and 'انتهت صلاحيته' in row.inner_text() and row.locator('[data-sec="sales"] .mx.r').count() == 1 and row.locator('[data-sec="pos"] .mx.n').count() == 1, 'matrix: the reviewer reads sales, has no point of sale, and his access has ended')
    ok(pg.locator('[data-matrix] tbody tr').first.locator('.mx.w').count() >= 10 and 'دخول مؤقت' in pg.inner_text('[data-matrix-summary]'), 'matrix: the owner enters in every section; the summary counts temporary access')
    his = api.call('/auth/login', {'email': em, 'password': 'Passw0rd!'})['token']
    p2, e2 = signed_in(b, his)
    p2.goto(B + '/'); p2.wait_for_selector('[data-access-blocked]', timeout=60000)
    ok('انتهت صلاحية دخولك' in p2.inner_text('[data-access-blocked]') and p2.locator('.sidebar').count() == 0, 'he sees why he cannot enter, and nothing of the establishment')
    row = pg.locator(f'[data-member="{em}"]'); row.locator('[data-access-edit]').click(); pg.wait_for_selector('[data-access-expires]')
    pg.fill('[data-access-expires]', D(10)); pg.locator('[data-access-days] button').nth((datetime.date.today().weekday() + 1) % 7).click()
    pg.click('[data-access-save]'); pg.wait_for_timeout(2500)
    p2.goto(B + '/'); p2.wait_for_selector('.sidebar', state='attached', timeout=60000)
    ok(p2.locator('[data-access-blocked]').count() == 0, 'a new last day (and today among his days) lets him in again')
    b.close()
done()
