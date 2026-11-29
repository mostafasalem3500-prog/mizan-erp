"""3.65: commission plans on the screen — a plan written with its bands and tried with figures before saving, the
computation shown step by step on a representative's statement, «what if» with another plan, settling with the salary,
settling everyone, comparing plans, the commission reports, representatives from employees, and an employee letter."""
import time, datetime, calendar
from playwright.sync_api import sync_playwright
from ui_lib import *
EG = PORT == '3200'
t = api.register('r365ui'); c = lambda *a, **k: api.call(*a, tok=t, **k)
T = datetime.date.today(); d = T.isoformat()
cu = c('/partners', {'name': 'عميل الوحدات', 'isCustomer': True, 'kind': 'INDIVIDUAL', 'phone': '0501234567'})
cu2 = c('/partners', {'name': 'عميل المبيعات', 'isCustomer': True, 'kind': 'INDIVIDUAL', 'phone': '0501234568'})
pU = c('/products', {'name': 'وحدة اشتراك', 'sku': 'U1', 'type': 'SERVICE', 'salePrice': 10, 'purchasePrice': 0, 'taxCode': 'S'})
pB = c('/products', {'name': 'باقة مميزة', 'sku': 'B1', 'type': 'SERVICE', 'salePrice': 500, 'purchasePrice': 0, 'taxCode': 'S'})
BANDS = [{'from': 0, 'value': 1}, {'from': 50000, 'value': 2}, {'from': 100000, 'value': 3}]
PM = c('/commission-plans', {'name': 'شرائح تصاعدية', 'rules': [{'label': 'مبيعات', 'measure': 'SALES', 'method': 'TIER_MARGINAL', 'tiers': BANDS}]})
PW = c('/commission-plans', {'name': 'شرائح على الكل', 'rules': [{'label': 'مبيعات', 'measure': 'SALES', 'method': 'TIER_WHOLE', 'tiers': BANDS}]})
NAT = 'EGYPTIAN' if EG else 'SAUDI'
e1 = c('/employees', {'name': 'موظف المبيعات', 'basic': 5000, 'housing': 1250, 'gosi': False, 'nationality': NAT, 'department': 'المبيعات', 'jobTitle': 'أخصائي مبيعات', 'hireDate': (T - datetime.timedelta(days=400)).isoformat()})
e2 = c('/employees', {'name': 'موظفة الدعم', 'basic': 4000, 'gosi': False, 'nationality': NAT, 'department': 'خدمة العملاء'})
U = c('/sales-reps', {'name': 'مندوب الوحدات'})
M = c('/sales-reps', {'name': 'مندوب المبيعات', 'planId': PM['id'], 'employeeId': e1['id']})
def sale(rep, partner, prod, qty):
    x = c('/invoices', {'direction': 'SALE', 'kind': 'INVOICE', 'date': d, 'partnerId': partner['id'], 'salesRepId': rep['id'], 'lines': [{'productId': prod['id'], 'qty': qty, 'unitPrice': prod['salePrice'], 'taxCode': 'S'}]})
    return c(f"/invoices/{x['id']}/post", {})
i1 = sale(U, cu, pU, 3200); sale(M, cu2, pB, 240)
def until(fn, secs=20):
    for _ in range(int(secs * 4)):
        try:
            if fn(): return True
        except Exception: pass
        time.sleep(0.25)
    return False

with sync_playwright() as pw:
    b = pw.chromium.launch()
    pg, errs = signed_in(b, t)
    pg.on('dialog', lambda dl: dl.accept())
    # ── a plan written on the screen and tried before it is saved ──
    pg.goto(B + '/commission-plans'); pg.wait_for_selector('[data-plans]', timeout=90000)
    ok(pg.locator('aside.sidebar a[href="/commission-plans"]').count() == 1 and pg.locator('[data-plan]').count() == 2, 'the plans screen is in the menu and lists the two plans')
    pg.click('[data-plan-new]'); pg.wait_for_selector('[data-plan-editor]')
    pg.fill('[data-plan-name]', 'مبلغ مقطوع بالوحدات')
    pg.select_option('[data-rule-measure]', 'UNITS'); pg.select_option('[data-rule-method]', 'TIER_FIXED'); pg.wait_for_selector('[data-tiers]')
    pg.fill('[data-tier-from] >> nth=0', '1000'); pg.fill('[data-tier-value] >> nth=0', '500')
    pg.click('[data-tier-add]'); pg.fill('[data-tier-from] >> nth=1', '3000'); pg.fill('[data-tier-value] >> nth=1', '1500')
    pg.fill('[data-trial="units"]', '3200')
    ok(until(lambda: '1,500' in pg.inner_text('[data-plan-editor] [data-calc-amount]')), 'trying it with 3,200 units shows 1,500 before anything is saved')
    pg.fill('[data-trial="units"]', '2900')
    ok(until(lambda: '500.00' in pg.inner_text('[data-plan-editor] [data-calc-amount]') and '1,500' not in pg.inner_text('[data-plan-editor] [data-calc-amount]')), 'and with 2,900 units: 500')
    pg.fill('[data-trial="units"]', '900')
    ok(until(lambda: 'لم يبلغ' in pg.inner_text('[data-plan-editor] [data-calc-lines]')), 'under the first band the trial says so')
    pg.click('[data-plan-save]')
    ok(until(lambda: pg.locator('[data-plan]').count() == 3) and 'من 3,000' in pg.inner_text('[data-plans]'), 'the plan is saved and listed with its bands')
    PU = [p for p in c('/commission-plans')['plans'] if p['name'] == 'مبلغ مقطوع بالوحدات'][0]
    ok(PU['rules'][0]['method'] == 'TIER_FIXED' and [x['from'] for x in PU['rules'][0]['tiers']] == [1000, 3000], 'as it was written')
    # ── the representative takes the plan ──
    pg.goto(B + '/sales-reps'); pg.wait_for_selector('[data-reps]', timeout=60000)
    pg.click(f'[data-rep="{U["id"]}"] [data-rep-edit]'); pg.wait_for_selector('[data-rep-editor]')
    ok(pg.locator('[data-rep-pct]').count() == 1, 'with no plan the simple rate is asked for')
    pg.select_option('[data-rep-plan]', PU['id'])
    ok(until(lambda: pg.locator('[data-rep-pct]').count() == 0), 'choosing a plan replaces the simple rate')
    pg.fill('[data-rep-team]', 'فريق الرياض'); pg.click('[data-rep-save]')
    ok(until(lambda: 'مبلغ مقطوع بالوحدات' in pg.inner_text(f'[data-rep="{U["id"]}"] [data-rep-method]')), 'the list shows each representative\'s plan')
    # representatives from employees
    pg.click('[data-rep-from-emp]'); pg.wait_for_selector('[data-from-employees]')
    ok(until(lambda: pg.locator('[data-from-employees] [data-emp]').count() == 1), 'only employees who are not representatives yet are offered')
    pg.select_option('[data-emp-plan]', PW['id']); pg.click('[data-emp-all]'); pg.click('[data-emp-save]')
    ok(until(lambda: pg.locator('[data-rep]').count() == 3) and [r for r in c('/sales-reps') if r['name'] == 'موظفة الدعم'][0]['team'] == 'خدمة العملاء', 'an employee becomes a representative on the chosen plan, her department as her team')
    # ── the statement: how the commission was computed ──
    pg.goto(B + f'/sales-reps/{U["id"]}'); pg.wait_for_selector('[data-calc]', timeout=60000)
    ok('1,500' in pg.inner_text('[data-calc-amount]') and 'مقطوع' in pg.inner_text('[data-calc-lines]') and '3,200' in pg.inner_text('[data-calc-lines]'), 'his statement shows the computation: 3,200 units, the band reached, 1,500')
    x = c('/invoices', {'direction': 'SALE', 'kind': 'CREDIT_NOTE', 'date': d, 'partnerId': cu['id'], 'originId': i1['id'], 'reason': 'مرتجع', 'lines': [{'productId': pU['id'], 'qty': 300, 'unitPrice': 10, 'taxCode': 'S'}]}); c(f"/invoices/{x['id']}/post", {})
    pg.reload(); pg.wait_for_selector('[data-calc]', timeout=60000)
    ok('500.00' in pg.inner_text('[data-calc-amount]') and 'خُصم مرتجع' in pg.inner_text('[data-calc-lines]') and 'خُصمت تلقائياً' in pg.inner_text('[data-calc]'), 'after a return of 300 units it reads 500, and says the return was deducted')
    pg.goto(B + f'/sales-reps/{M["id"]}'); pg.wait_for_selector('[data-calc]', timeout=60000)
    ok('2,100' in pg.inner_text('[data-calc-amount]') and pg.locator('[data-calc-line="0"] div').count() >= 3, '120,000 on marginal bands: three steps, 2,100')
    pg.select_option('[data-whatif]', PW['id'])
    ok(until(lambda: '3,600' in pg.inner_text('[data-calc-amount]')) and pg.locator('[data-whatif-on]').count() == 1 and pg.locator('[data-rep-settle]').count() == 0, '«what if» with the whole-band plan shows 3,600, marked as a trial, with no settle button')
    pg.select_option('[data-whatif]', ''); pg.wait_for_selector('[data-rep-settle-payroll]', timeout=20000)
    pg.click('[data-rep-settle-payroll]')
    ok(until(lambda: pg.locator('[data-run-payroll]').count() == 1) and [x for x in c(f"/payroll-items?employeeId={e1['id']}")['rows'] if x['kind'] == 'COMMISSION' and float(x['amount']) == 2100], 'settled with the salary: the settlement reads «with the salary» and the payroll holds 2,100 for him')
    # ── everyone on one table ──
    sale(c('/sales-reps', {'name': 'ثالث', 'commissionPct': 5}), cu2, pB, 2)
    pg.goto(B + '/commissions'); pg.wait_for_selector('[data-commissions]', timeout=60000)
    ok('2,900' in pg.inner_text(f'[data-commission-row="{U["id"]}"]') and 'مبلغ مقطوع بالوحدات' in pg.inner_text(f'[data-commission-row="{U["id"]}"]'), 'the commissions table shows units and the plan of each')
    pg.click('[data-settle-all]')
    ok(until(lambda: pg.locator('[data-settle]').count() == 0 and pg.locator('[data-commission-runs] tbody tr').count() == 3), '«settle all» settles the two that were open')
    pg.click('text=مقارنة الخطط'); pg.wait_for_selector('[data-compare]', timeout=30000)
    ok('3,600' in pg.inner_text(f'[data-compare-row="{M["id"]}"]') and '2,100' in pg.inner_text(f'[data-compare-row="{M["id"]}"]'), 'comparing plans: the same sales under each plan, side by side')
    # ── reports ──
    pg.goto(B + '/reports-center?m=commission'); pg.wait_for_selector('text=كشف عمولات الفترة', timeout=60000)
    body = pg.inner_text('body')
    ok(all(x in body for x in ['تفصيل احتساب العمولة', 'المرتجعات المخصومة من العمولة', 'سجل تسويات العمولات', 'الهدف والمتحقق بالشهر', 'مبيعات المندوبين حسب الصنف']), 'the report centre has the six commission reports')
    pg.goto(B + '/reports-center/commission.detail'); pg.wait_for_selector('table', timeout=60000)
    ok(until(lambda: 'مندوب المبيعات' in pg.inner_text('body') and 'مقطوع' in pg.inner_text('body')), 'the computation report lists every rule with its steps')
    # ── HR: a letter from the employee file ──
    pg.goto(B + f'/hr/employees/{e1["id"]}'); pg.wait_for_selector('[data-emp-letter]', timeout=60000)
    pg.click('text=عمولات المبيعات'); pg.wait_for_selector('[data-emp-sales]')
    ok('شرائح تصاعدية' in pg.inner_text('[data-emp-sales]') and 'مع الراتب' in pg.inner_text('[data-emp-sales]'), 'the employee file shows his commissions as a representative')
    pg.click('[data-emp-letter]'); pg.wait_for_selector('[data-letter-modal]')
    pg.select_option('[data-letter-kind]', 'SALARY'); pg.fill('[data-letter-to]', 'بنك الراجحي'); pg.click('[data-letter-save]')
    pg.wait_for_selector('[data-letter]', timeout=30000)
    txt = pg.inner_text('[data-letter]')
    ok('تعريف بالراتب' in pg.inner_text('[data-letter-title]') and 'بنك الراجحي' in txt and 'موظف المبيعات' in txt and '6,250' in pg.inner_text('[data-letter-salary]') and 'LTR-' in txt, 'a salary certificate is issued, numbered and shown for printing with the pay 5,000 + 1,250')
    pg.goto(B + f'/hr/employees/{e1["id"]}'); pg.wait_for_selector('[data-emp-letter]', timeout=60000); pg.click('text=الخطابات (1)'); pg.wait_for_selector('[data-emp-letters]')
    ok('تعريف بالراتب' in pg.inner_text('[data-emp-letters]'), 'and it stays in his file')
    ok(not errs, f'no console errors ({errs[:3]})')
    b.close()
done()
