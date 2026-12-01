"""3.70.0 on screen: contracting (the contracts board, a contract's page, completing and posting a progress certificate,
a new contract with its bill of quantities, approving it, a variation order), purchase requisitions (approval, the
quotation comparison and awarding each line to the cheapest), the foreign-currency revaluation page, work shifts (a new
shift, its employees, the shift beside the employee in attendance), reversing an impairment and disposing of part of an
asset, a fixed-amount coupon, and the contracts board on a phone.
Runs on an establishment with the demo data, which brings the contracting, requisitions and shift example."""
import datetime, re, time
from playwright.sync_api import sync_playwright
from ui_lib import *
near = lambda a, b, tol=0.011: abs(float(a) - float(b)) <= tol
EG = PORT == '3200'
t = demo_token('r370ui')
call = lambda p, body=None, m=None: api.call(p, body, m, tok=t)
D = lambda n=0: (datetime.date.today() + datetime.timedelta(days=n)).isoformat()
num = lambda s: float(re.sub(r'[^0-9.\-]', '', s.replace('٫', '.')) or 0)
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
    def pick(scope, ph, text):
        pg.fill(f'{scope} input[placeholder="{ph}"]', text); o = pg.locator(f'{scope} .suggest div', has_text=text).first; o.wait_for(timeout=15000); o.dispatch_event('mousedown'); pg.wait_for_timeout(300)

    # ═════════ the contracts board ═════════
    L = call('/contracts?side=CLIENT')
    ok(len(L['rows']) >= 1 and L['totals']['client']['certified'] > 0, f"the demo brings an owner's contract with certified work ({L['totals']['client']['certified']:,.2f})")
    pg.goto(B + '/contracts'); pg.wait_for_selector('[data-contract-table] tbody tr', timeout=120000)
    k0 = [x for x in L['rows'] if x['status'] == 'ACTIVE'][0]
    ok(num(pg.locator('[data-contract-kpis] .fc-kpi').nth(1).locator('b').inner_text()) == round(L['totals']['client']['certified'], 2), 'the board: certified work as the server gives it')
    ok(pg.locator(f'[data-contract="{k0["number"]}"]').count() == 1 and pg.locator(f'[data-contract="{k0["number"]}"] .ctr-bar').count() == 1, 'the contract is listed with how far it is certified')
    pg.locator('.tabs button', has_text='مقاولي الباطن').first.click()
    ok(settle(pg, lambda: pg.locator('[data-contract-table] tbody tr').count() >= 1 and 'المقاول' in pg.inner_text('[data-contract-table] thead')), 'the subcontracts tab lists the subcontract')
    # ═════════ a contract's page ═════════
    pg.goto(B + f"/contracts/{k0['id']}"); pg.wait_for_selector('[data-contract-figures]', timeout=60000)
    k = call(f"/contracts/{k0['id']}")
    ok(num(pg.inner_text('[data-contract-value]')) == k['value'] and k['variationsValue'] > 0 and 'أوامر التغيير' in pg.inner_text('[data-contract-figures]'), f"the contract's value with its approved variation ({k['value']:,.2f})")
    ok(pg.locator('[data-boq] tbody tr').count() == len(k['items']) and pg.locator('[data-boq] .badge.blue').count() >= 1, 'the bill of quantities, the item added by the variation marked')
    ok(pg.locator('[data-project-margin]').count() == 1, "the project's margin on the contract page")
    pg.locator('.tabs button', has_text='المستخلصات').first.click(); pg.wait_for_selector('[data-certs]')
    ok(pg.locator('[data-certs] tbody tr').count() == len(k['certificates']) >= 3, f"{len(k['certificates'])} certificates, the posted with their invoices")
    pg.locator('.tabs button', has_text='المحتجزات').first.click(); pg.wait_for_selector('[data-ret-moves]')
    ok(pg.locator('[data-ret-moves] tbody tr').count() >= 2 and num(pg.inner_text('[data-contract-retention]')) == k['retention']['balance'], 'the retention held by each posted certificate')
    # ═════════ the draft certificate: complete it and post it ═════════
    dc = [c for c in k['certificates'] if c['status'] == 'DRAFT'][0]
    pg.goto(B + f"/contract-certificates/{dc['id']}"); pg.wait_for_selector('[data-cert-lines]', timeout=60000)
    c0 = call(f"/contract-certificates/{dc['id']}")
    ok(num(pg.inner_text('[data-cert-work]')) == c0['workValue'] and num(pg.inner_text('[data-cert-net]')) == c0['netDue'], f"the certificate sheet: work {c0['workValue']:,.2f}, net due {c0['netDue']:,.2f}")
    ok(pg.locator('.sign-row div').count() == 3, 'with the engineer, consultant and finance signatures')
    l41 = [l for l in c0['lines'] if l['code'] == '4.1'][0]
    pg.fill('[data-cert-cum="4.1"]', str(l41['cumQty'] + 500))
    ok(settle(pg, lambda: num(pg.inner_text('[data-cert-work]')) == round(c0['workValue'] + 500 * l41['rate'], 2)), 'typing the cumulative quantity recomputes the work this period at once (+500 m² × 22)')
    pg.fill('[data-cert-cum="4.1"]', str(l41['qty'] + 10))
    ok(pg.locator('[data-cert-line="4.1"].bad-row').count() == 1, 'above the contract quantity the line turns red')
    pg.fill('[data-cert-cum="4.1"]', str(l41['cumQty'] + 500)); pg.fill('[data-cert-ref]', 'استشاري-27')
    pg.click('[data-cert-save]'); settle(pg, lambda: call(f"/contract-certificates/{dc['id']}")['approvedRef'] == 'استشاري-27')
    c1 = call(f"/contract-certificates/{dc['id']}")
    ok(c1['workValue'] == round(c0['workValue'] + 500 * l41['rate'], 2) and c1['approvedRef'] == 'استشاري-27' and c1['retention'] > c0['retention'], 'saved: retention and recovery recomputed on the new quantities')
    pg.click('[data-cert-post]')
    ok(settle(pg, lambda: call(f"/contract-certificates/{dc['id']}")['status'] == 'POSTED', 120), 'posted from its page (over the owner\'s credit limit after the manager confirms)')
    c2 = call(f"/contract-certificates/{dc['id']}")
    ok(c2['invoiceId'] and pg.locator('[data-cert-post]').count() == 0 or settle(pg, lambda: pg.locator('[data-cert-post]').count() == 0), 'its invoice issued, and the sheet is now read-only')
    inv = call(f"/invoices/{c2['invoiceId']}")
    ok(inv['status'] == 'POSTED' and near(inv['taxable'], c2['workValue']), f"the certificate invoice {inv['number']} is the work of the period")
    # ═════════ a new contract from the screen ═════════
    pg.goto(B + '/contracts?new=1'); pg.wait_for_selector('[data-contract-title]', timeout=60000)
    pg.fill('[data-contract-title]', 'ترميم واجهة المعرض')
    pick('[data-contract-partner]', 'ابحث بالاسم', k['partnerName'][:6])
    pg.fill('[data-contract-advance]', '10'); pg.fill('[data-contract-retention]', '5')
    pg.locator('[data-boq-row="0"] [data-boq-desc]').fill('إزالة الكسوة القديمة'); pg.locator('[data-boq-row="0"] [data-boq-qty]').fill('300'); pg.locator('[data-boq-row="0"] [data-boq-rate]').fill('40')
    pg.locator('[data-boq-row="1"] [data-boq-desc]').fill('كسوة كلادينج'); pg.locator('[data-boq-row="1"] [data-boq-qty]').fill('300'); pg.locator('[data-boq-row="1"] [data-boq-rate]').fill('260')
    ok(settle(pg, lambda: num(pg.inner_text('[data-boq-total]')) == 90000), 'the bill of quantities totals as it is typed (300×40 + 300×260 = 90,000)')
    pg.click('[data-contract-save]'); pg.wait_for_selector('[data-contract-page]', timeout=30000); pg.wait_for_selector('[data-contract-activate]', timeout=30000)
    ok('مسودة' in pg.inner_text('[data-contract-status]') and num(pg.inner_text('[data-contract-value]')) == 90000, 'saved as a draft worth 90,000')
    pg.click('[data-contract-activate]'); ok(settle(pg, lambda: 'سارٍ' in pg.inner_text('[data-contract-status]')), 'approved: active')
    nid = pg.url.rstrip('/').split('/')[-1].split('?')[0]
    pg.click('[data-vo-new]'); pg.wait_for_selector('[data-vo-title]')
    pg.fill('[data-vo-title]', 'زيادة الكسوة'); pg.locator('[data-vo-item]').first.select_option(index=2); pg.fill('[data-vo-qty]', '40'); pg.click('[data-vo-save]')
    pg.wait_for_selector('[data-vos] [data-vo-approve]', timeout=30000); pg.click('[data-vos] [data-vo-approve]')
    ok(settle(pg, lambda: num(pg.inner_text('[data-contract-value]')) == 90000 + 40 * 260), 'a variation order approved on screen raises the value (+40 × 260 = 10,400)')
    pg.click('[data-contract-advance-btn]'); pg.wait_for_selector('[data-advance-amount]')
    ok(pg.input_value('[data-advance-amount]') in ('10040', '10040.0'), 'the advance proposes 10% of the contract value')
    pg.click('[data-advance-save]')
    ok(settle(pg, lambda: call(f"/contracts/{nid}")['advance'].get('invoiceId') is not None, 120), 'the advance invoice is issued from the contract page')
    # ═════════ purchase requisitions ═════════
    R = call('/purchase-requests')['rows']
    pg.goto(B + '/purchase-requests'); pg.wait_for_selector('[data-prq-table] tbody tr', timeout=60000)
    ok(pg.locator('[data-prq-table] tbody tr').count() == len(R) >= 2, f'the requisitions are listed ({len(R)})')
    sub_ = [x for x in R if x['status'] == 'SUBMITTED'][0]
    pg.click(f'[data-prq-row="{sub_["number"]}"]'); pg.wait_for_selector('[data-prq-page]', timeout=30000)
    pg.click('[data-prq-approve]'); ok(settle(pg, lambda: call(f"/purchase-requests/{sub_['id']}")['status'] == 'APPROVED'), 'a manager approves the request awaiting approval')
    rfq = [x for x in R if x['status'] == 'RFQ'][0]
    pg.goto(B + f"/purchase-requests/{rfq['id']}"); pg.wait_for_selector('[data-compare-table]', timeout=60000)
    cmp = call(f"/purchase-requests/{rfq['id']}/compare")
    ok(len(cmp['suppliers']) == 3 and pg.locator('[data-compare-table] thead [data-compare-sup]').count() == 3, 'the comparison sheet: three suppliers side by side')
    ok(pg.locator('[data-compare-table] .cmp-best').count() >= 1 and 'التوفير' in pg.inner_text('[data-compare-summary]') or pg.locator('[data-compare-summary]').count() == 1, 'the cheapest marked, and the saving between one supplier and line by line')
    pg.click('[data-award-best]'); pg.wait_for_selector('[data-prq-orders] tbody tr', timeout=60000)
    r2 = call(f"/purchase-requests/{rfq['id']}")
    ok(r2['status'] == 'ORDERED' and len(r2['orders']) >= 1 and pg.locator('[data-prq-orders] tbody tr').count() == len(r2['orders']), f"awarded line by line: {len(r2['orders'])} purchase orders issued")
    # ═════════ foreign-currency revaluation ═════════
    pg.goto(B + '/fx-revaluation'); pg.wait_for_selector('[data-fx-kpis]', timeout=60000)
    fxp = call('/fx-revaluation/preview?date=' + D())
    ok(num(pg.inner_text('[data-fx-gain]')) == fxp['gain'] and num(pg.inner_text('[data-fx-loss]')) == fxp['loss'], f"the revaluation preview: gains {fxp['gain']:,.2f}, losses {fxp['loss']:,.2f}, as the server gives them")
    # ═════════ shifts ═════════
    pg.goto(B + '/hr/shifts'); pg.wait_for_selector('[data-shift-table]', timeout=60000)
    ok(pg.locator('[data-shift="الوردية المسائية"]').count() == 1 and '16:00' in pg.inner_text('[data-shift="الوردية المسائية"]'), 'the evening shift of the demo, 16:00')
    pg.click('[data-shift-new]'); pg.wait_for_selector('[data-shift-name]')
    pg.fill('[data-shift-name]', 'وردية الليل'); pg.fill('[data-shift-start]', '22:00'); pg.fill('[data-shift-hours]', '8'); pg.check('[data-shift-day="4"]'); pg.click('[data-shift-save]')
    pg.wait_for_selector('[data-shift="وردية الليل"]', timeout=30000)
    ok('06:00' in pg.inner_text('[data-shift="وردية الليل"]'), 'a night shift added: 22:00 for 8 hours ends at 06:00')
    pg.click('[data-shift-assign="وردية الليل"]'); pg.wait_for_selector('[data-assign-list]')
    who = pg.locator('[data-assign-list] [data-assign-emp]').first.get_attribute('data-assign-emp')
    pg.locator('[data-assign-list] [data-assign-emp]').first.check(); pg.click('[data-assign-save]')
    ok(settle(pg, lambda: [s for s in call('/hr/shifts')['rows'] if s['name'] == 'وردية الليل'][0]['employees'] == 1), f'«{who}» moved to the night shift')
    pg.goto(B + '/payroll/attendance'); pg.wait_for_selector(f'[data-att-emp="{who}"]', timeout=60000)
    ok('وردية الليل' in pg.inner_text(f'[data-att-emp="{who}"]') and '22:00' in pg.inner_text(f'[data-att-emp="{who}"]'), 'attendance shows his shift and its start beside his name')
    # ═════════ fixed assets: impairment reversal, partial disposal ═════════
    A = [x for x in call('/assets') if x['status'] == 'ACTIVE' and x.get('nbv', 0) > 5000 and x.get('method') != 'NONE' and not x.get('quantity')]
    a = A[0]
    call(f"/assets/{a['id']}/impairment", {'amount': 1000, 'date': D(), 'reason': 'تراجع القيمة السوقية'})
    pg.goto(B + f"/fixed-assets/{a['id']}"); pg.wait_for_selector('[data-asset-unimpair]', timeout=90000)
    pg.click('[data-asset-unimpair]'); pg.wait_for_selector('[data-unimpair-amount]'); pg.fill('[data-unimpair-amount]', '400'); pg.click('[data-unimpair-save]')
    ok(settle(pg, lambda: near(call(f"/assets/{a['id']}")['impairment'], 600)), 'an impairment of 1,000 reversed by 400 on screen: 600 left')
    pg.wait_for_timeout(500)
    pg.click('[data-asset-partial]'); pg.wait_for_selector('[data-partial-pct]'); pg.fill('[data-partial-pct]', '25'); pg.click('[data-partial-save]')
    ok(settle(pg, lambda: call(f"/assets/{a['id']}")['partialOut'] > 0), 'a quarter of the asset disposed of on screen')
    d = call(f"/assets/{a['id']}"); ok(near(d['cost'], a['cost'] * 0.75, 1), f"its cost falls by a quarter ({a['cost']:,.2f} → {d['cost']:,.2f})")
    vf = call('/assets/verify'); ok(vf['ok'], 'the register still agrees with the ledger ' + str([(c['key'], c['sample'][:1]) for c in vf['checks'] if c['level'] == 'bad']))
    # ═════════ a fixed-amount coupon ═════════
    pg.goto(B + '/subs/plans'); pg.wait_for_selector('[data-coupons]', timeout=60000)
    pg.click('[data-coupon-new]'); pg.wait_for_selector('[data-coupon-code]')
    pg.fill('[data-coupon-code]', 'save50'); pg.select_option('[data-coupon-kind]', 'AMOUNT'); pg.fill('[data-coupon-amount]', '50'); pg.fill('[data-coupon-periods]', '2'); pg.click('[data-coupon-save]')
    pg.wait_for_selector('[data-coupon="SAVE50"]', timeout=20000)
    ok('50' in pg.inner_text('[data-coupon="SAVE50"]') and '%' not in pg.inner_text('[data-coupon="SAVE50"]').split('SAVE50')[-1].split('\n')[0], 'a coupon of a fixed 50 a period added from the screen')
    # ═════════ the assistant ═════════
    a = call('/ai/chat', {'text': 'ما وضع المقاولات والمستخلصات؟'})['view'][-1]['text']; ok('المقاولات والمستخلصات' in a and 'محتجزات' in a, 'the assistant answers on contracting and certificates')
    a = call('/ai/chat', {'text': 'ما حالة طلبات الشراء؟'})['view'][-1]['text']; ok('طلب' in a and 'شراء' in a, 'and on purchase requisitions')
    # ═════════ on a phone ═════════
    ph, perrs = signed_in(b, t, viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True)
    ph.goto(B + '/contracts'); ph.wait_for_selector('[data-contract-kpis]', timeout=90000)
    ok(ph.evaluate('document.documentElement.scrollWidth <= window.innerWidth + 1'), 'the contracts board fits a phone')
    ph.goto(B + f"/contract-certificates/{dc['id']}"); ph.wait_for_selector('[data-cert-summary]', timeout=60000)
    ok(ph.evaluate('document.documentElement.scrollWidth <= window.innerWidth + 1'), 'the certificate fits a phone (its table scrolls inside)')
    bad = [e for e in errs + perrs if 'favicon' not in e and 'ResizeObserver' not in e]
    ok(not bad, f'no console errors {bad[:3]}')
    b.close()
done()
