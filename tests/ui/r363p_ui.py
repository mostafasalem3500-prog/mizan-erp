"""3.63: kitchen printers — in a browser the setup explains it needs the desktop program; with the desktop bridge each
station is given a printer of the device, and a ticket is sent to each station's printer without a dialog."""
import time, json
from playwright.sync_api import sync_playwright
from ui_lib import *
t = api.register('r363p'); call = lambda *a, **k: api.call(*a, tok=t, **k)
food = call('/categories', {'name': 'مشويات'}); drinks = call('/categories', {'name': 'عصائر'})
call('/pos/restaurant/settings', {'mode': 'RESTAURANT'}, m='PUT')
call('/pos/stations', {'stations': [{'name': 'الشواية', 'icon': '🔥', 'categoryIds': [food['id']]}, {'name': 'البار', 'icon': '🥤', 'categoryIds': [drinks['id']]}]}, m='PUT')
S = call('/pos/stations')
FAKE = """
window.__printed = [];
window.mizanDesktop = { isDesktop: true,
  printers: async () => [{ name: 'EPSON-GRILL', displayName: 'EPSON TM-T20 (Grill)', isDefault: true }, { name: 'XP-BAR', displayName: 'Xprinter 80 (Bar)', isDefault: false }],
  printHtml: async (html, opts) => { if (opts.deviceName === 'BROKEN') return { ok: false, error: 'offline' }; window.__printed.push({ html, opts }); return { ok: true }; } };
"""
with sync_playwright() as pw:
    b = pw.chromium.launch()
    pg, errs = signed_in(b, t)
    pg.goto(B + '/pos/setup'); pg.wait_for_selector('[data-printers]', timeout=90000)
    ok(pg.get_attribute('[data-printers]', 'data-printers') == 'none' and 'برنامج ميزان على ويندوز' in pg.inner_text('[data-printers]'), 'in a browser: the printers card says direct printing needs the desktop program')
    # the desktop program: a bridge that lists the device's printers and prints silently
    ctx = b.new_context(viewport={'width': 1366, 'height': 900}); ctx.add_init_script(FAKE)
    d = ctx.new_page(); de = []
    d.on('pageerror', lambda e: de.append(str(e)))
    d.goto(B + '/login'); d.evaluate("t=>localStorage.setItem('mz_token',t)", t)
    d.goto(B + '/pos/setup'); d.wait_for_selector('[data-printers=desktop] [data-printer-fallback]', timeout=90000)
    opts = d.eval_on_selector_all(f'[data-printer-station="{S[0]["id"]}"] option', 'els => els.map(e => e.value)')
    ok(opts == ['', 'EPSON-GRILL', 'XP-BAR'] and d.locator('[data-printer-station]').count() == 2, 'in the desktop program: each station can be given one of the device\'s printers')
    d.select_option(f'[data-printer-station="{S[0]["id"]}"]', 'EPSON-GRILL'); d.select_option(f'[data-printer-station="{S[1]["id"]}"]', 'XP-BAR'); d.check('[data-printers-auto]')
    saved = json.loads(d.evaluate("localStorage.getItem('mz_printers')"))
    ok(saved['auto'] is True and saved['stations'] == {S[0]['id']: 'EPSON-GRILL', S[1]['id']: 'XP-BAR'}, 'the choice is kept on the device')
    d.click('[data-printers-test]')
    for _ in range(40):
        if len(d.evaluate('window.__printed')) == 2: break
        time.sleep(0.25)
    P = d.evaluate('window.__printed')
    ok(len(P) == 2 and P[0]['opts']['deviceName'] == 'EPSON-GRILL' and 'الشواية' in P[0]['html'] and P[1]['opts']['deviceName'] == 'XP-BAR' and 'البار' in P[1]['html'] and P[0]['opts']['widthMm'] == 80, 'a test ticket goes to each station\'s own printer, each with its station\'s name')
    ok('dir="rtl"' in P[0]['html'] and '<script' not in P[0]['html'] and 'تذكرة تجريبية' in P[0]['html'], 'the ticket is a self-contained right-to-left page with no script')
    d.reload(); d.wait_for_selector('[data-printers=desktop] [data-printer-fallback]', timeout=90000)
    ok(d.input_value(f'[data-printer-station="{S[1]["id"]}"]') == 'XP-BAR' and d.is_checked('[data-printers-auto]'), 'and the setup is still there after reopening')
    ok(not errs and not de, 'no console errors ' + str((errs + de)[:2]))
    b.close()
done()
