"""3.72.0 on screen. Main editions (PORT 3100 / 3200): the local-workforce card on the HR dashboard and its settings.
Associations edition (PORT 3300, MIZAN_ASSOC=1): a recurring pledge from the sponsorships screen and the annual report."""
import datetime, re
from playwright.sync_api import sync_playwright
from ui_lib import *
EG = PORT == '3200'; AS = PORT == '3300'
t = api.register('r372ui')
call = lambda p, body=None, m=None: api.call(p, body, m, tok=t)
T = datetime.date.today(); D = lambda n=0: (T - datetime.timedelta(days=n)).isoformat()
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
    if AS:
        call('/charity/settings', {'associationName': 'جمعية الشاشات', 'licenseNo': '5511'}, 'PUT')
        P = call('/charity/projects', {'name': 'سقيا', 'code': 'P-S', 'restricted': True, 'target': 10000})
        dn = call('/charity/donors', {'name': 'متبرع متعهد', 'phone': '0551110000', 'donorType': 'INDIVIDUAL'})
        call('/charity/receipts', {'date': D(5), 'payerName': 'فاعل خير', 'amount': 2500, 'source': 'CASH_DONATION', 'method': 'CASH', 'projectId': P['id']})
        pg.goto(B + '/charity/sponsorships'); pg.wait_for_selector('button:has-text("كفالة")', timeout=60000)
        pg.locator('button', has_text='كفالة').first.click(); pg.wait_for_selector('.modal')
        pg.locator('.modal select').first.select_option('PLEDGE')
        ok(settle(pg, lambda: pg.locator('[data-pledge-hint]').count() == 1 and 'المتبرع المتعهد' in pg.inner_text('.modal')), 'choosing «تعهد تبرع دوري» hides the beneficiary and explains the pledge')
        sp = call('/charity/sponsorships', {'sponsorId': dn['id'], 'kind': 'PLEDGE', 'amount': 300, 'frequency': 1, 'startDate': D(40), 'projectId': P['id']})
        pg.keyboard.press('Escape')
        pg.goto(B + f'/charity/annual-report'); pg.wait_for_selector('[data-annual-kpis]', timeout=60000)
        rp = call(f'/charity/annual-report?year={T.year}')
        ok('جمعية الشاشات' in pg.inner_text('[data-annual]') and pg.locator('[data-annual-programs] tbody tr').count() == len(rp['programs']) >= 1, 'the annual report opens with the association name and its programs')
        ok('تعهدات تبرع دورية قائمة' in pg.inner_text('[data-annual-spons]') and pg.locator('[data-annual-notes]').count() == 1, 'it shows the pledges and the notes for the board (no general assembly yet)')
        ok(pg.locator('[data-annual-print]').count() == 1, 'and can be printed')
        ph, perrs = signed_in(b, t, viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True)
        ph.goto(B + '/charity/annual-report'); ph.wait_for_selector('[data-annual-kpis]', timeout=90000)
        ok(ph.evaluate('document.documentElement.scrollWidth <= window.innerWidth + 1'), 'the annual report fits a phone')
    else:
        LOCAL = 'EGYPTIAN' if EG else 'SAUDI'; FOR = 'FOREIGN' if EG else 'NON_SAUDI'
        for i in range(3): call('/employees', {'name': f'محلي {i}', 'nationality': LOCAL, 'hireDate': '2025-01-01', 'basic': 5000, 'housing': 0, 'transport': 0, 'otherAllow': 0, 'gosi': False})
        for i in range(2): call('/employees', {'name': f'وافد {i}', 'nationality': FOR, 'hireDate': '2025-01-01', 'basic': 3000, 'housing': 0, 'transport': 0, 'otherAllow': 0, 'gosi': False})
        pg.goto(B + '/hr'); pg.wait_for_selector('[data-hr-nat]', timeout=90000)
        if EG:
            ok('40%' in pg.inner_text('[data-hr-nat]') and 'تجاوز الحد' in pg.inner_text('[data-hr-nat]'), 'Egypt: the HR dashboard shows 2 foreign of 5 = 40%, over the 10% ceiling')
            pg.goto(B + '/hr/gosi'); pg.wait_for_selector('[data-foreign-cap]', timeout=60000)
            pg.fill('[data-foreign-cap]', '50'); pg.click('[data-workforce-save]')
            ok(settle(pg, lambda: call('/hr/settings')['foreignCap'] == 50), 'the ceiling saved from the screen (50%)')
            pg.goto(B + '/hr'); pg.wait_for_selector('[data-hr-nat]')
            ok(settle(pg, lambda: 'تجاوز الحد' not in pg.inner_text('[data-hr-nat]') and 'الحد 50%' in pg.inner_text('[data-hr-nat]')), 'under 50% the card no longer warns')
        else:
            ok('60%' in pg.inner_text('[data-hr-nat]') and 'حدّد المستهدف' in pg.inner_text('[data-hr-nat]'), 'Saudization 3 of 5 = 60%, and a prompt to set the target')
            pg.goto(B + '/hr/gosi'); pg.wait_for_selector('[data-local-target]', timeout=60000)
            pg.fill('[data-local-target]', '75'); pg.click('[data-workforce-save]')
            ok(settle(pg, lambda: call('/hr/settings')['localTarget'] == 75), 'a 75% target saved from the screen')
            pg.goto(B + '/hr'); pg.wait_for_selector('[data-hr-nat]')
            # (3 + x) / (5 + x) ≥ 0.75 → x ≥ (3.75 − 3) / 0.25 = 3
            ok(settle(pg, lambda: 'المستهدف 75%' in pg.inner_text('[data-hr-nat]') and 'يلزم 3' in pg.inner_text('[data-hr-nat]')), 'the card: target 75%, about 3 more Saudis needed')
            ok(any('التوطين' in a.get('text', '') for a in call('/alerts')['items']), 'and the alert is raised')
        perrs = []
    bad = [x for x in errs + perrs if 'favicon' not in x and 'ResizeObserver' not in x]
    ok(not bad, f'no console errors {bad[:3]}')
    b.close()
done()
