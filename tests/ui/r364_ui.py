"""3.64: card terminals — defined in the settings from a ready description, tried with a test payment, a provider's
local program reached through the desktop program, and a card sale at the till sent to the terminal and recorded on its approval."""
import time, json, datetime
from playwright.sync_api import sync_playwright
from ui_lib import *
t = api.register('r364ui'); c = lambda *a, **k: api.call(*a, tok=t, **k)
d = datetime.date.today().isoformat()
pr = c('/products', {'name': 'قهوة', 'sku': 'CF', 'type': 'SERVICE', 'salePrice': 20, 'purchasePrice': 0, 'taxCode': 'S'})
c('/pos/session/open', {'openingCash': 0})
BRIDGE = """
window.__sent = [];
window.mizanDesktop = { isDesktop: true,
  terminalRequest: async (req) => { window.__sent.push(req); return { ok: true, status: 200, body: JSON.stringify({ result: { code: '00', rrn: '777000111222', scheme: 'mada' } }) }; } };
"""
with sync_playwright() as pw:
    b = pw.chromium.launch()
    pg, errs = signed_in(b, t)
    pg.on('dialog', lambda dl: dl.accept())
    pg.goto(B + '/pos/terminals'); pg.wait_for_selector('[data-term-new]', timeout=90000)
    ok(pg.locator('aside.sidebar a[href="/pos/terminals"]').count() == 1 and 'يدوياً' in pg.inner_text('[data-terminals-page]'), 'the terminals screen is in the settings menu; with none defined the till stays manual')
    # the simulator, from its ready description
    pg.click('[data-term-new]'); pg.wait_for_selector('[data-term-preset]')
    presets = pg.eval_on_selector_all('[data-term-preset] option', 'els => els.map(e => e.value)')
    ok(all(k in presets for k in ['SIMULATOR', 'GEIDEA_WEB_ECR', 'NEARPAY_PROXY', 'OTHER_LOCAL', 'OTHER_CLOUD', 'MANUAL']), 'ready descriptions: Geidea Web ECR, Nearpay, any other local or cloud provider, the simulator and manual')
    pg.select_option('[data-term-preset]', 'SIMULATOR'); pg.fill('[data-term-name]', 'مدى — الكاشير 1'); pg.click('[data-term-save]')
    pg.wait_for_selector('[data-terminal]', timeout=30000)
    pg.click('[data-term-test]'); pg.wait_for_selector('[data-term-test-result]', timeout=30000)
    ok(pg.get_attribute('[data-term-test-result]', 'data-term-test-result') == 'APPROVED' and 'المرجع' in pg.inner_text('[data-term-test-result]'), 'a test payment on it comes back approved with its reference')
    pg.check('[data-term-mine]'); ok(pg.evaluate("localStorage.getItem('mz_terminal')") == c('/pos/terminals')['terminals'][0]['id'], 'this till is set to use it')
    # a provider's local program: needs the desktop program
    pg.click('[data-term-new]'); pg.wait_for_selector('[data-term-preset]'); pg.select_option('[data-term-preset]', 'GEIDEA_WEB_ECR')
    ok('localhost:5000' in pg.input_value('[data-term-url]') and 'Web ECR' in pg.inner_text('[data-term-note]') and 'برنامج ميزان على ويندوز' in pg.inner_text('[data-term-editor]'), 'the Geidea description fills what Geidea publishes and says the rest comes from its integration sheet')
    pg.fill('[data-term-name]', 'Geidea الكاشير 2'); pg.fill('[data-term-url]', 'http://localhost:5000/api/sale'); pg.fill('[data-term-approved]', 'result.code'); pg.fill('[data-term-approved-eq]', '00'); pg.fill('[data-term-rrn]', 'result.rrn'); pg.fill('[data-term-secret]', 'k9')
    pg.click('[data-term-save]'); pg.wait_for_selector('[data-term-editor]', state='detached', timeout=30000)
    geo = [x for x in c('/pos/terminals')['terminals'] if x['driver'] == 'HTTP_LOCAL'][0]
    ok(geo['config']['approvedPath'] == 'result.code' and geo['hasSecret'] and geo['config']['headers'].get('Content-Type') == 'application/json', 'saved with its request and where the approval is read')
    pg.locator(f'[data-terminal="{geo["id"]}"] [data-term-test]').click(); pg.wait_for_selector('[data-term-test-result=ERROR]', timeout=30000)
    ok('برنامج ميزان على ويندوز' in pg.inner_text('[data-term-test-result]'), 'from a browser its test says it needs the desktop program')
    ctx = b.new_context(viewport={'width': 1366, 'height': 900}); ctx.add_init_script(BRIDGE)
    dk = ctx.new_page(); de = []; dk.on('pageerror', lambda e: de.append(str(e))); dk.on('dialog', lambda dl: dl.accept())
    dk.goto(B + '/login'); dk.evaluate("t=>localStorage.setItem('mz_token',t)", t)
    dk.goto(B + '/pos/terminals'); dk.wait_for_selector(f'[data-terminal="{geo["id"]}"] [data-term-test]', timeout=90000)
    dk.locator(f'[data-terminal="{geo["id"]}"] [data-term-test]').click(); dk.wait_for_selector('[data-term-test-result=APPROVED]', timeout=30000)
    sent = dk.evaluate('window.__sent')[0]
    ok('777000111222' in dk.inner_text('[data-term-test-result]') and sent['url'] == 'http://localhost:5000/api/sale' and json.loads(sent['body'])['amount'] == 1.0, 'in the desktop program the request goes to the local program and its answer is read: approved with the reference')
    # ── a card sale at the till, on the simulator ──
    pg.goto(B + '/pos'); pg.wait_for_selector('[data-pos-item=CF]', timeout=90000); pg.click('[data-pos-item=CF]'); pg.wait_for_timeout(300)
    pg.click('text=الدفع (F5)'); pg.wait_for_selector('.pay .methods'); pg.locator('.pay .methods button').nth(1).click()
    pg.wait_for_selector('[data-pay-terminal]', timeout=30000)
    ok(pg.input_value('[data-pay-terminal]') == c('/pos/terminals')['terminals'][1 if c('/pos/terminals')['terminals'][0]['driver'] != 'SIMULATOR' else 0]['id'] and pg.locator('[data-card-ref]').count() == 0 and 'إرسال للجهاز' in pg.inner_text('[data-pay-confirm]'), 'paying by card: this till\'s terminal is preselected and the manual reference field is gone')
    pg.click('[data-pay-confirm]')
    for _ in range(60):
        rows = c('/invoices?direction=SALE')['rows']
        if rows: break
        time.sleep(0.5)
    inv = c(f"/invoices/{rows[0]['id']}") if rows else None
    lg = c(f'/pos/terminal-payments?from={d}&to={d}')
    paid = [x for x in lg['rows'] if x['invoiceId'] == (inv or {}).get('id')]
    ok(bool(inv) and inv['status'] == 'POSTED' and len(paid) == 1 and inv['tenders'][0]['method'] == 'CARD' and inv['tenders'][0]['ref'] == paid[0]['rrn'], 'the amount went to the terminal, and on its approval the invoice was recorded with the terminal\'s reference')
    pg.goto(B + '/pos/terminals'); pg.wait_for_selector('[data-terminal]', timeout=60000); pg.click('text=عمليات الأجهزة'); pg.wait_for_selector('[data-term-log]', timeout=30000)
    ok(inv['number'] in pg.inner_text('[data-term-log]') and 'تجربة' in pg.inner_text('[data-term-log]') and pg.locator('[data-term-totals] .kpi').count() == 4, 'the log lists the sale\'s payment with its invoice, the tests marked as tests, and the day\'s totals')
    bad = [x for x in errs + de if '409' not in x]
    ok(not bad, 'no console errors ' + str(bad[:2]))
    b.close()
done()
