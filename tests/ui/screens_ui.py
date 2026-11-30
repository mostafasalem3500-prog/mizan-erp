"""3.67.0: every screen on a phone and on a desktop browser.

Each screen of the side menu (and a detail page of each sector — an asset, a piece of equipment and a vehicle among them) is opened at a phone's width and at a desktop's, signed
in as the owner of an establishment with the demo data: the page draws something, raises no error, no request to the
API fails, and nothing scrolls sideways. SCREENS_LIMIT=<n> opens only the first n screens (a quick run)."""
import os
from playwright.sync_api import sync_playwright
from ui_lib import *

LIMIT = int(os.environ.get('SCREENS_LIMIT', '0'))
SIZES = [('phone', {'width': 360, 'height': 740}, True), ('desktop', {'width': 1366, 'height': 900}, False)]
# what a screen shows when it has nothing wrong but nothing to draw is still text: an empty page is under this many characters
MIN_TEXT = 25
PROBE = '''()=>{const c=document.querySelector('.content')||document.body;const de=document.documentElement;
return {wide: de.scrollWidth > de.clientWidth + 2, text: (c.innerText||'').trim().length, wait: !!document.querySelector('[data-server-wait]'), hidden: !!document.querySelector('[data-screen-hidden]'), crash: !!document.querySelector('[data-screen-crash],.screen-crash')}}'''


def open_screens(pg, errs, failed, paths, label):
    bad, wide, blank, reqs = [], [], [], []
    for h in paths:
        n0, f0 = len(errs), len(failed)
        pg.goto(B + h)
        try: pg.wait_for_load_state('networkidle', timeout=6000)
        except Exception: pass
        pg.wait_for_timeout(350)
        r = pg.evaluate(PROBE)
        if len(errs) > n0: bad.append(f'{h}: {errs[n0][:110]}')
        if len(failed) > f0: reqs.append(f'{h}: {failed[f0]}')
        if r['wide']: wide.append(h)
        if r['text'] < MIN_TEXT or r['wait'] or r['crash']: blank.append(h)
    ok(not bad, f'{label}: no page or console errors' + (' — ' + '; '.join(bad[:4]) if bad else ''))
    ok(not reqs, f'{label}: no request to the API failed' + (' — ' + '; '.join(reqs[:5]) if reqs else ''))
    ok(not wide, f'{label}: no screen scrolls sideways {wide[:8]}')
    ok(not blank, f'{label}: every screen draws its content {blank[:8]}')


def watch(pg):
    failed = []
    def on_response(r):
        u = r.url
        if '/api/' in u and r.status >= 400 and '/api/client-errors' not in u: failed.append(f"{r.status} {r.request.method} {u.split('/api')[1][:70]}")
    pg.on('response', on_response)
    return failed


def menu_of(pg, base=''):
    pg.goto(B + base + '/'); pg.wait_for_selector('.sidebar', state='attached', timeout=90000); pg.wait_for_timeout(1500)
    links = pg.eval_on_selector_all('.sidebar a[href]', 'els=>[...new Set(els.map(e=>e.getAttribute("href")))]')
    return [h for h in links if h.startswith('/') and not h.startswith('/charity') and not h.startswith('/demo/charity')]


if __name__ == '__main__':
    t = demo_token('screens')
    call = lambda p: api.call(p, tok=t)
    def first(path, key=None):
        try:
            r = call(path); rows = r if isinstance(r, list) else r.get(key or 'rows') or []
            return rows[0]['id'] if rows else None
        except Exception: return None
    details = []
    for path, key, url in [('/mfg/orders', None, '/mfg/orders/{}'), ('/rentals/contracts', None, '/rentals/contracts/{}'), ('/subs', None, '/subs/{}'), ('/sales-reps', None, '/sales-reps/{}'), ('/employees', None, '/hr/employees/{}'),
                           ('/assets', None, '/fixed-assets/{}'), ('/maintenance/assets', None, '/maintenance/assets/{}'), ('/fleet/vehicles', None, '/fleet/vehicles/{}'),
                           ('/crm/opportunities', None, '/crm/opportunities/{}'), ('/incentives', 'schemes', '/incentives/s/{}')]:
        i = first(path, key)
        if i: details.append(url.format(i))
    with sync_playwright() as pw:
        b = pw.chromium.launch()
        for name, vp, mobile in SIZES:
            pg, errs = signed_in(b, t, viewport=vp, is_mobile=mobile, has_touch=mobile)
            failed = watch(pg)
            links = menu_of(pg)
            ok(len(links) > 80, f'{name}: {len(links)} screens in the menu')
            paths = ['/'] + links + details
            if LIMIT: paths = paths[:LIMIT]
            open_screens(pg, errs, failed, paths, f'{name} {vp["width"]}px')
            pg.context.close()
        b.close()
    done()
