"""3.69.0 on screen: the relationship with customers (the board, a lead from entry to conversion, the pipeline as a
board, an opportunity's page with a quotation written from it, closing it, the customer's file, the stages and the
public form), incentive schemes (the board, a new scheme with its members and targets, the explanation of a figure,
settling a period and paying it), «my targets», the cost and margin of items (filters, an item's history, the suggested
price applied), the assistant's new answers, and the same screens on a phone.
Runs on an establishment with the demo data, which brings the CRM and incentives example."""
import datetime, re, time
from playwright.sync_api import sync_playwright
from ui_lib import *
EG = PORT == '3200'
t = demo_token('r369ui')
call = lambda p, body=None, m=None: api.call(p, body, m, tok=t)
D = lambda n=0: (datetime.date.today() + datetime.timedelta(days=n)).isoformat()
num = lambda s: float(re.sub(r'[^0-9.\-]', '', s) or 0)
def wait_until(fn, secs=30):
    """Polls a condition (CSP forbids waiting on a script string)."""
    for _ in range(int(secs * 5)):
        try:
            if fn(): return True
        except Exception: pass
        time.sleep(0.2)
    return False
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
    # ═════════ the board ═════════
    pg.goto(B + '/crm'); pg.wait_for_selector('[data-crm-kpis]', timeout=120000)
    d0 = call('/crm/dashboard')
    ok(num(pg.inner_text('[data-kpi-open] b')) == d0['kpis']['open'] and d0['kpis']['open'] >= 5 and num(pg.inner_text('[data-kpi-weighted] b')) == d0['kpis']['weighted'], f"CRM board: {d0['kpis']['open']} open opportunities and their weighted value, as the server gives them")
    ok(pg.locator('[data-crm-funnel] .crm-funnel-row').count() >= 4 and 'فات موعد إغلاقها' in pg.inner_text('[data-crm-attention]') and 'لم يُتابَع' in pg.inner_text('[data-crm-attention]'), 'the pipeline by stage, and what needs attention: an opportunity past its date and a lead nobody followed up')
    last30(pg); settle(pg, lambda: pg.locator('[data-crm-sources] tbody tr').count() >= 3 and 'السعر' in pg.inner_text('[data-crm-lost]'))
    ok(pg.locator('[data-crm-reps] tbody tr').count() >= 2 and pg.locator('[data-crm-sources] tbody tr').count() >= 3 and 'السعر' in pg.inner_text('[data-crm-lost]'), 'by representative, by source, and why opportunities were lost (last 30 days)')
    import datetime as _dt
    _f = _dt.date.today().replace(day=1); _pe = _f - _dt.timedelta(days=1); _ps = _pe.replace(day=1)
    pg.locator('[data-date-range] button', has_text='الشهر السابق').first.click()
    ok(settle(pg, lambda: pg.input_value('[data-date-range] [data-range-from]') == _ps.isoformat() and pg.input_value('[data-date-range] [data-range-to]') == _pe.isoformat()), f'«الشهر السابق» beside the period is the whole previous month, {_ps} → {_pe} (it used to end on the 1st of this month)')
    # ═════════ a lead, from entry to conversion ═════════
    pg.goto(B + '/crm/leads'); pg.wait_for_selector('[data-leads-table] tbody tr', timeout=60000)
    n0 = pg.locator('[data-leads-table] tbody tr').count(); ok(n0 >= 4, f'leads in hand are listed ({n0})')
    pg.click('[data-lead-new]'); pg.wait_for_selector('[data-lead-name]')
    pg.fill('[data-lead-name]', 'نواف التجربة'); pg.fill('[data-lead-company]', 'مؤسسة الاختبار الآلي'); pg.fill('[data-lead-phone]', '0559998877'); pg.fill('[data-lead-interest]', 'توريد أجهزة للمكتب الجديد'); pg.fill('[data-lead-value]', '12000')
    pg.click('[data-lead-save]'); pg.wait_for_selector('[data-leads-table] tr:has-text("نواف التجربة")', timeout=30000)
    row = pg.locator('[data-leads-table] tr:has-text("نواف التجربة")'); ok('جديد' in row.locator('[data-lead-status]').inner_text() and '12,000' in row.inner_text(), 'a new lead appears in the list, new, with its expected value')
    row.locator('[data-lead-open]').click(); pg.wait_for_selector('[data-lead-contacted]')
    pg.click('[data-lead-contacted]'); ok(wait_until(lambda: 'تم التواصل' in pg.inner_text('.modal')), 'opened, and marked «contacted»')
    ok(pg.locator('.modal [data-record-panel="crm_lead"]').count() == 1, 'the lead carries activities, notes and files')
    pg.click('[data-lead-convert-2]'); pg.wait_for_selector('[data-convert-ok]')
    ok(pg.input_value('[data-convert-title]') == 'توريد أجهزة للمكتب الجديد' and pg.input_value('[data-convert-amount]') == '12000' and pg.locator('[data-convert-ok]').is_disabled(), 'conversion proposes the opportunity from what he asked about, and waits for the customer')
    # his customer file is made with the program's own customer form, filled from the lead
    pg.click('[data-convert-new]'); pg.wait_for_selector('.modal select:has(option[value="INDIVIDUAL"])', timeout=30000)
    ok('عميل جديد' in pg.inner_text('.modal .m-h') and pg.locator('.modal input').evaluate_all("els => els.some(e => e.value === 'مؤسسة الاختبار الآلي')") and pg.locator('.modal input').evaluate_all("els => els.some(e => e.value === '0559998877')"), 'the customer form opens with his company and phone already in it')
    pg.select_option('.modal select:has(option[value="INDIVIDUAL"])', 'INDIVIDUAL'); pg.locator('.modal .m-f button.primary').click()
    pg.wait_for_selector('[data-convert-ok]:not([disabled])', timeout=30000)
    pg.click('[data-convert-ok]'); pg.wait_for_url('**/crm/opportunities/*', timeout=30000); pg.wait_for_selector('[data-opp-steps]')
    opp_id = pg.url.rsplit('/', 1)[1]; o = call(f'/crm/opportunities/{opp_id}')
    ok(o['partnerName'] == 'مؤسسة الاختبار الآلي' and o['amount'] == 12000 and o['status'] == 'OPEN' and call(f"/partners/{o['partnerId']}")['isCustomer'], 'converted: a customer file was made, and an opportunity opened for him')
    # ═════════ the opportunity's page ═════════
    ok('مفتوحة' in pg.inner_text('[data-opp-status]') and pg.locator('[data-opp-steps] .crm-step.on').inner_text() == 'جديدة', 'the page shows it open, at the first stage')
    pg.click('[data-opp-steps] .crm-step:has-text("تأهيل")'); ok(wait_until(lambda: 'تأهيل' in pg.locator('[data-opp-steps] .crm-step.on').inner_text()), 'a click on a stage moves it there')
    pg.click('[data-opp-quote]'); pg.wait_for_selector('.modal input[placeholder^="ابحث عن صنف"]', timeout=30000)
    ok(wait_until(lambda: 'مؤسسة الاختبار الآلي' in pg.inner_text('.modal .m-b')), 'a quotation written from the opportunity opens on its customer')
    pg.fill('.modal input[placeholder^="ابحث عن صنف"]', 'خدمة'); it = pg.locator('.modal .suggest > div', has_text='خدمة').first; it.wait_for(timeout=30000); it.dispatch_event('mousedown'); pg.wait_for_timeout(500)
    pg.locator('.modal .m-f button.primary').last.click()
    ok(wait_until(lambda: call(f'/crm/opportunities/{opp_id}')['quotationId'], 40), 'the quotation saved from here is tied to the opportunity')
    pg.wait_for_url('**/doc/*', timeout=30000); pg.wait_for_selector('[data-doc-opp] a', timeout=30000); ok(True, 'the quotation\'s own page links back to the opportunity it was written for')
    pg.click('[data-doc-opp] a'); pg.wait_for_url(f'**/crm/opportunities/{opp_id}', timeout=30000)
    o = call(f'/crm/opportunities/{opp_id}'); pg.wait_for_selector('[data-opp-docs] tbody tr', timeout=30000)
    ok(o['stageName'] == 'عرض سعر' and o['amount'] == o['documents'][0]['net'] and o['documents'][0]['number'] in pg.inner_text('[data-opp-docs]') and 'عرض سعر' in pg.locator('[data-opp-steps] .crm-step.on').inner_text(), 'and the opportunity moved to the quotation stage by itself, taking the quotation\'s amount')
    ok(pg.locator('[data-opp-history] li').count() >= 3, 'its history keeps every move')
    pg.click('[data-opp-lost]'); pg.wait_for_selector('[data-close-reason]'); pg.select_option('[data-close-reason]', 'COMPETITOR'); pg.click('[data-close-ok]')
    pg.wait_for_selector('[data-opp-closed]', timeout=30000); ok('خُسرت' in pg.inner_text('[data-opp-closed]') and 'خاسرة' in pg.inner_text('[data-opp-status]'), 'closed as lost, with the reason shown')
    pg.click('[data-opp-reopen]'); pg.wait_for_selector('[data-opp-steps]', timeout=30000); ok('عرض سعر' in pg.locator('[data-opp-steps] .crm-step.on').inner_text(), 'reopened: back at the stage it was in')
    pg.click('[data-opp-won]'); pg.wait_for_selector('[data-close-amount]'); pg.fill('[data-close-amount]', '11500'); pg.click('[data-close-ok]')
    pg.wait_for_selector('[data-opp-closed]', timeout=30000); ok('كُسبت' in pg.inner_text('[data-opp-closed]') and '11,500' in pg.inner_text('[data-opp-closed]') and call(f'/crm/opportunities/{opp_id}')['wonAmount'] == 11500, 'won by hand at the amount it closed for')
    # ═════════ the pipeline ═════════
    pg.goto(B + '/crm/pipeline'); pg.wait_for_selector('[data-board] [data-crm-col]', timeout=60000)
    cols = pg.locator('[data-crm-col]').count(); cards = pg.locator('[data-opp-card]').count(); bd = call('/crm/board')
    ok(cols >= 4 and cards == bd['totals']['count'] and f"{bd['totals']['count']} فرصة" in pg.inner_text('[data-pipe-totals]'), f'the pipeline: {cols} stages and {cards} cards, the totals as the server gives them')
    first = bd['stages'][0]['items'][0]; target = bd['stages'][1]
    pg.locator(f"[data-opp-card='{first['number']}'] [data-opp-move]").select_option(target['id'])
    ok(wait_until(lambda: pg.locator(f"[data-crm-col='{target['name']}'] [data-opp-card='{first['number']}']").count() == 1), '«move to» on a card takes it to the stage chosen')
    ok(call(f"/crm/opportunities/{first['id']}")['stageName'] == target['name'], 'and the server agrees')
    # dragging: the card to the third column
    third = bd['stages'][2]
    src = pg.locator(f"[data-opp-card='{first['number']}']"); dst = pg.locator(f"[data-crm-col='{third['name']}']")
    src.drag_to(dst)
    ok(wait_until(lambda: call(f"/crm/opportunities/{first['id']}")['stageName'] == third['name'], 15), 'dragging a card to another column moves the opportunity')
    pg.click('[data-pipe-list]'); pg.wait_for_selector('[data-opps-table] tbody tr'); ok(pg.locator('[data-opps-table] tbody tr').count() == cards, 'the same opportunities as a list')
    pg.click('[data-pipe-closed]'); pg.wait_for_selector('[data-closed-table] tbody tr', timeout=30000); ok('مكسوبة' in pg.inner_text('[data-closed-table]') and 'خاسرة' in pg.inner_text('[data-closed-table]'), 'and those closed: won and lost')
    # a new opportunity from the pipeline, for someone who is not a customer yet
    pg.goto(B + '/crm/pipeline?new=1'); pg.wait_for_selector('[data-opp-title]', timeout=30000)
    pg.fill('[data-opp-title]', 'صفقة بلا عميل بعد'); pg.fill('[data-opp-amount]', '5000'); pg.fill('[data-opp-contact]', 'جهة اتصال جديدة'); pg.click('[data-opp-save]')
    pg.wait_for_url('**/crm/opportunities/*', timeout=30000); pg.wait_for_selector('[data-opp-facts]'); ok('لم يُسجَّل عميلاً بعد' in pg.inner_text('body') and '5,000' in pg.inner_text('[data-opp-facts]'), 'an opportunity may start with a contact only')
    # ═════════ the customer's file, the stages, the public form ═════════
    pg.goto(B + f"/customers/{o['partnerId']}"); pg.wait_for_selector('[data-partner-crm]', timeout=60000)
    ok('توريد أجهزة للمكتب الجديد' in pg.inner_text('[data-partner-crm]') and 'مكسوبة' in pg.inner_text('[data-partner-crm]'), 'the customer\'s file lists his opportunities')
    pg.goto(B + '/crm/settings'); pg.wait_for_selector('[data-stages-table] tbody tr', timeout=60000)
    ok(pg.locator('[data-stages-table] tbody tr').count() == 6 and '✓' in pg.inner_text('[data-stage="عرض سعر"]'), 'six stages, the quotation stage marked')
    pg.click('[data-stage-new]'); pg.wait_for_selector('[data-stage-name]'); pg.fill('[data-stage-name]', 'عيّنة مرسلة'); pg.fill('[data-stage-prob]', '40'); pg.click('[data-stage-save]')
    pg.wait_for_selector('[data-stage="عيّنة مرسلة"]', timeout=30000); ok('40%' in pg.inner_text('[data-stage="عيّنة مرسلة"]'), 'a stage of the establishment\'s own, with its probability')
    pg.check('[data-form-on]'); pg.wait_for_selector('[data-form-link]', timeout=30000); link = pg.inner_text('[data-form-link]').strip()
    ok('/l/' in link and len(link.rsplit('/', 1)[1]) == 32, 'switching the public form on gives it an address')
    anon = b.new_context(viewport={'width': 390, 'height': 800}); fp = anon.new_page(); fp.goto(B + '/l/' + link.rsplit('/', 1)[1]); fp.wait_for_selector('[data-lf-name]', timeout=60000)
    ok(fp.locator('[data-lf-send]').is_disabled(), 'the public form opens without a sign-in, and will not send with nothing to reach the person by')
    fp.fill('[data-lf-name]', 'زائر الموقع'); fp.fill('[data-lf-phone]', '0551112200'); fp.fill('[data-lf-message]', 'أريد عرض سعر'); fp.click('[data-lf-send]'); fp.wait_for_selector('[data-lead-form-done]', timeout=30000)
    got = [l for l in call('/crm/leads')['rows'] if l['name'] == 'زائر الموقع']
    ok(len(got) == 1 and got[0]['via'] == 'FORM' and got[0]['sourceName'] == 'الموقع الإلكتروني' and got[0]['interest'] == 'أريد عرض سعر', 'what a visitor sends becomes a lead from the website')
    ok(fp.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1"), 'the form fits a phone')
    anon.close()
    # ═════════ incentives ═════════
    pg.goto(B + '/incentives'); pg.wait_for_selector('[data-board-scheme]', timeout=120000)
    ib = call('/incentives/board'); s1 = [s for s in ib['schemes'] if s['scheme']['name'] == 'حافز المبيعات الشهري'][0]
    card = pg.locator('[data-board-scheme="حافز المبيعات الشهري"]')
    ok(card.locator('[data-board-member]').count() == len(s1['members']) and num(card.locator('[data-board-expected]').inner_text()) == s1['totals']['amount'], 'incentives board: the monthly scheme with its members and the incentive expected so far')
    ok(pg.locator('[data-inc-payable]').count() == 1 and 'حوافز مستحقة' in pg.inner_text('[data-inc-payable]'), 'last month\'s incentives, accrued and not yet paid, are shown as owed')
    pg.click('[data-scheme-new]'); pg.wait_for_selector('[data-scheme-name]')
    pg.fill('[data-scheme-name]', 'حافز الاختبار'); pg.fill('[data-scheme-value]', '2000'); pg.select_option('[data-kpi-source]', 'COMPANY_SALES'); pg.click('[data-kpi-add]'); pg.wait_for_timeout(200)
    pg.locator('[data-kpi-source]').nth(1).select_option('MANUAL'); pg.locator('[data-kpi-label]').nth(1).fill('رضا العملاء'); pg.locator('[data-kpi-weight]').nth(0).fill('60'); pg.locator('[data-kpi-weight]').nth(1).fill('40')
    pg.fill('[data-curve-gate]', '50'); pg.click('[data-scheme-save]'); pg.wait_for_url('**/incentives/s/*', timeout=30000); pg.wait_for_selector('[data-members-table] tbody tr', timeout=60000)
    sid = pg.url.split('/incentives/s/')[1].split('?')[0]
    pg.locator('[data-member-on]').nth(0).check(); pg.locator('[data-member-on]').nth(1).check(); pg.click('[data-members-save]')
    ok(wait_until(lambda: len([m for m in call(f'/incentives/{sid}')['members'] if m['isActive']]) == 2), 'a new scheme: two measures with their weights, then two members chosen')
    pg.goto(B + f'/incentives/s/{sid}'); pg.wait_for_selector('[data-targets-table] tbody tr', timeout=60000)
    pv = call(f'/incentives/{sid}/preview'); actual = pv['lines'][0]['kpis'][0]['actual']
    rows = pg.locator('[data-target-row]')
    for i in range(2):
        r = rows.nth(i); r.locator('[data-target="COMPANY_SALES"]').fill(str(round(actual * 2) or 1000)); r.locator('[data-target="M1"]').fill('100'); r.locator('[data-actual="M1"]').fill('80' if i == 0 else '20')
    pg.click('[data-targets-save]'); ok(wait_until(lambda: pg.locator('[data-targets-save]').is_disabled() and rows.nth(0).locator('[data-score]').inner_text() != '—', 30), 'targets typed in the grid are saved, and the figures follow at once')
    pv = call(f'/incentives/{sid}/preview'); l0 = pv['lines'][0]; l1 = pv['lines'][1]
    # sales at half the target (50% × 60) and the manual measure at 80% (× 40) → 62%; the other 50% and 20% → 38%, under the gate of 50%
    ok(abs(l0['scorePct'] - 62) < 0.6 and abs(l1['scorePct'] - 38) < 0.6 and l1['amount'] == 0 and l0['amount'] > 0, f"the score is the weighted average ({l0['scorePct']}% and {l1['scorePct']}%), and under the gate nothing is paid")
    ok(f"{l0['scorePct']}%" in rows.nth(0).locator('[data-score]').inner_text() and num(rows.nth(0).locator('[data-amount]').inner_text()) == l0['amount'] and num(pg.inner_text('[data-total]')) == pv['totals']['amount'], 'the grid shows the same score, incentive and total as the server')
    rows.nth(1).locator('[data-explain]').click(); pg.wait_for_selector('[data-explain-box]'); ok('دون حد الاستحقاق' in pg.inner_text('[data-explain-box]') and 'رضا العملاء' in pg.inner_text('[data-explain-box]'), '«the explanation» says why: under the gate, measure by measure')
    pg.click('[data-targets-copy]'); pg.wait_for_selector('[data-copy-growth]'); ok(True, 'copying from the period before is offered'); pg.locator('.modal button:has-text("إلغاء")').click()
    pg.click('[data-targets-spread]'); pg.wait_for_selector('[data-spread-total]'); pg.select_option('[data-spread-kpi]', 'M1'); pg.fill('[data-spread-total]', '1200'); pg.click('[data-spread-ok]'); pg.wait_for_selector('[data-spread-plan]', timeout=30000)
    ok(pg.locator('[data-spread-plan] .badge').count() == 12 and '100' in pg.inner_text('[data-spread-plan]'), 'a year\'s target of 1,200 spread over twelve months is 100 a month')
    pg.locator('.modal button:has-text("تم")').click(); pg.wait_for_timeout(500)
    # settle the period early, adjust, approve, pay with the salaries
    pg.click('[data-settle]'); pg.wait_for_url('**/incentives?tab=runs*', timeout=30000); pg.wait_for_selector('[data-run-lines] tbody tr', timeout=30000)
    ok('مسودة' in pg.inner_text('[data-run-panel-status]') and pg.locator('[data-run-line]').count() == 2, 'settling the period keeps the figures as a draft settlement')
    run_id = pg.url.split('open=')[1].split('&')[0]
    pg.locator('[data-run-adjust]').nth(1).fill('150'); pg.locator('[data-run-note]').nth(1).fill('مكافأة تقديرية'); pg.click('[data-run-save]')
    ok(wait_until(lambda: abs(call(f'/incentives/runs/{run_id}')['total'] - (l0['amount'] + 150)) < 0.01), 'an adjustment with its reason is kept: the member under the gate is given 150, and the total follows')
    pg.click('[data-run-approve]'); ok(wait_until(lambda: 'معتمدة' in pg.inner_text('[data-run-panel-status]')), 'approved')
    pg.click('[data-pay-payroll]'); pg.click('[data-pay-ok]'); ok(wait_until(lambda: 'مع الرواتب' in pg.inner_text('[data-run-panel-status]')), 'paid with the salaries')
    r = call(f'/incentives/runs/{run_id}'); items = [x for x in call('/payroll-items')['rows'] if 'حافز الاختبار' in (x.get('note') or '')]
    ok(r['status'] == 'PAYROLL' and len(items) == len([l for l in r['lines'] if l['final'] > 0]) and abs(sum(float(x['amount']) for x in items) - r['total']) < 0.01, 'each member\'s incentive entered the payroll movements as a bonus, and their sum is the settlement')
    pg.locator('.modal button:has-text("إغلاق")').click(); pg.wait_for_selector('[data-runs-table] tbody tr'); ok(pg.locator('[data-runs-table] tbody tr').count() >= 2, 'the settlements list holds this one and last month\'s')
    # ═════════ my targets ═════════
    pg.goto(B + '/my-targets')
    ok(wait_until(lambda: 'غير مربوط' in pg.inner_text('main, body'), 60), '«my targets» for a user who is no representative says how to be linked')
    rep = [x for x in call('/sales-reps') if x.get('employeeId')][0]; me = call('/auth/me')['user']['id']
    call(f"/sales-reps/{rep['id']}", {**rep, 'userId': me}, 'PUT')
    mt = call('/my-targets')
    if mt['linked'] and mt['schemes']:
        pg.reload(); pg.wait_for_selector('[data-my-scheme]', timeout=60000)
        ok(f"{mt['schemes'][0]['line']['scorePct']}%" in pg.inner_text('[data-my-score]') and pg.locator('[data-my-kpi]').count() >= 2, 'once linked: his own score, incentive and measures')
    else: ok(False, f'linking the user to a representative should show his targets {mt}')
    # ═════════ cost and margin of items ═════════
    pg.goto(B + '/costs'); pg.wait_for_selector('[data-costs-table] tbody tr', timeout=120000)
    k = call('/costs')
    ok(pg.locator('[data-costs-table] tbody tr').count() == k['totals']['items'] and k['totals']['costUp'] >= 1, f"items with their cost, price and margin ({k['totals']['items']}), and at least one whose purchase cost rose")
    pg.click('[data-cost-flag="COST_UP"]'); ok(wait_until(lambda: pg.locator('[data-costs-table] tbody tr').count() == k['totals']['costUp']) and 'f=COST_UP' in pg.url, 'a card filters the list, and the filter is in the address')
    ok('▲' in pg.inner_text('[data-costs-table] tbody') and 'ارتفعت تكلفته' in pg.inner_text('[data-costs-table] tbody'), 'the rise over the purchase before is shown')
    pg.locator('[data-cost-open]').first.click(); pg.wait_for_selector('[data-cost-history]', timeout=30000); ok('آخر المشتريات' in pg.inner_text('[data-cost-history]'), 'an item opens on its history: purchase and selling price month by month, and its last purchases')
    pg.locator('.modal button:has-text("إغلاق")').click()
    pg.click('[data-cost-flag="COST_UP"]'); wait_until(lambda: 'f=' not in pg.url)
    pg.click('[data-cost-settings]'); pg.wait_for_selector('[data-cost-target]'); pg.fill('[data-cost-target]', '45'); pg.click('[data-cost-settings-save]')
    ok(wait_until(lambda: call('/costs/settings')['targetMarginPct'] == 45) and wait_until(lambda: call('/costs')['totals']['lowMargin'] >= 1), 'raising the target margin to 45% puts items under it')
    k = call('/costs'); low = [x for x in k['rows'] if 'LOW_MARGIN' in x['flags'] and x['suggestShown']][0]
    pg.goto(B + '/costs?f=LOW_MARGIN'); pg.wait_for_selector(f"[data-cost-row='{low['sku']}'] [data-cost-pick]", timeout=60000)
    pg.locator(f"[data-cost-row='{low['sku']}'] [data-cost-pick]").check(); pg.click('[data-cost-apply]')
    price_of = lambda sku: float([p for p in (lambda r: r['rows'] if isinstance(r, dict) else r)(call('/products?limit=500')) if p['sku'] == sku][0]['salePrice'])
    ok(wait_until(lambda: abs(price_of(low['sku']) - low['suggestShown']) < 0.0001, 30), 'the suggested price applied to the chosen item becomes its selling price')
    again = [x for x in call('/costs')['rows'] if x['sku'] == low['sku']][0]; ok(abs(again['marginPct'] - 45) < 0.2 and 'LOW_MARGIN' not in again['flags'], f"and its margin is now the target ({again['marginPct']}%)")
    # ═════════ the menu, the operations board, what's new, the assistant ═════════
    pg.goto(B + '/operations'); pg.wait_for_selector('[data-ops-section=crm]', timeout=120000); ok(pg.locator('[data-ops-section=maint]').count() == 1 and pg.locator('[data-ops-section=fleet]').count() == 1, 'the operations board now holds CRM, maintenance and the fleet')
    pg.goto(B + '/whats-new'); pg.wait_for_selector('[data-release="3.69.0"]', timeout=60000); ok('علاقات العملاء' in pg.inner_text('[data-release="3.69.0"]') and 'الحوافز' in pg.inner_text('[data-release="3.69.0"]'), '«what\'s new» tells of 3.69.0')
    a = call('/ai/chat', {'text': 'ما حالة فرص البيع؟'})['view'][-1]['text']; ok('علاقات العملاء' in a and 'المرجّح' in a, 'the assistant answers about the pipeline')
    a = call('/ai/chat', {'text': 'ما الأصناف التي تُباع بأقل من تكلفتها؟'})['view'][-1]['text']; ok('تكاليف وهوامش الأصناف' in a, 'and about item costs')
    a = call('/ai/chat', {'text': 'لماذا تغيّر الربح هذا الشهر؟'})['view'][-1]['text']; ok('حجم المبيعات' in a and 'الخلاصة' in a, 'and explains why the profit moved')
    # ═════════ on a phone ═════════
    m = b.new_context(viewport={'width': 390, 'height': 800}, is_mobile=True, has_touch=True); mp = m.new_page(); mp.goto(B + '/login'); mp.evaluate("t=>localStorage.setItem('mz_token',t)", t)
    for path, sel in (('/crm', '[data-crm-kpis]'), ('/crm/leads', '[data-leads-table]'), ('/crm/pipeline', '[data-board]'), (f'/crm/opportunities/{opp_id}', '[data-opp-facts]'), ('/incentives', '[data-board-scheme]'), (f'/incentives/s/{sid}', '[data-targets-table]'), ('/costs', '[data-costs-table]'), ('/my-targets', '[data-my-targets]')):
        mp.goto(B + path); mp.wait_for_selector(sel, timeout=120000); mp.wait_for_timeout(400)
        ok(mp.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1"), f'on a phone {path} does not scroll sideways')
    mp.goto(B + '/crm/pipeline'); mp.wait_for_selector('[data-opp-card] [data-opp-move]', timeout=60000); ok(mp.locator('[data-opp-card] [data-opp-move]').first.is_visible(), 'on a phone a card is moved by its «move to» list (no dragging needed)')
    m.close()
    bad = [e for e in errs if 'favicon' not in e and 'manifest' not in e]
    ok(not bad, f'no errors in the browser console {bad[:3]}')
    b.close()
done()
