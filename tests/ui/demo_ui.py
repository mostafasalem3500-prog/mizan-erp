"""3.67.0: the demo edition — /demo opens the showcase establishment for viewing only, with no sign-in.

Where the server has no showcase account (the Egyptian edition, a desktop installation) the link says so and offers the
sign-in page. Where it has one: the page opens without credentials, every screen of its menu draws on a phone and on a
desktop with no failed request, nothing can be added or changed (through the screens or the API), the visitor sees no
user, session or setting, and a person's own session in the same browser is left as it was."""
import json, urllib.request, urllib.error
from playwright.sync_api import sync_playwright
from ui_lib import *
from screens_ui import open_screens, watch, menu_of

ROOT = B  # the site's address (without /api)
API = api.B


def raw(path, body=None, tok=None, m=None):
    req = urllib.request.Request(API + path, data=json.dumps(body).encode() if body is not None else None, method=m or ('POST' if body is not None else 'GET'),
                                 headers={'Content-Type': 'application/json', **({'Authorization': 'Bearer ' + tok} if tok else {})})
    try:
        with urllib.request.urlopen(req) as r: return r.status, json.loads(r.read() or b'{}')
    except urllib.error.HTTPError as e:
        try: return e.code, json.loads(e.read() or b'{}')
        except Exception: return e.code, {}


info = raw('/public/demo')[1]
cfg = raw('/config')[1]
with sync_playwright() as pw:
    b = pw.chromium.launch()
    if not info.get('available'):
        ok(cfg.get('demoView') is False and raw('/public/demo', {})[0] == 404, 'no showcase account here: the server says the demo edition is off')
        c = b.new_context(viewport={'width': 1366, 'height': 900}); pg = c.new_page()
        pg.goto(ROOT + '/demo'); pg.wait_for_selector('[data-demo-off]', timeout=60000)
        ok(pg.locator('a[href="/login"]').count() >= 1, '/demo explains that it is not available and offers the sign-in page')
        pg.goto(ROOT + '/login'); pg.wait_for_selector('form', timeout=60000)
        ok(pg.locator('[data-demo-link]').count() == 0, 'the sign-in page does not offer the demo edition')
        b.close(); done(); raise SystemExit(0)

    # ── the API as a demo visitor ──
    st, r = raw('/public/demo', {}); tok = r.get('token')
    # the showcase data may still be loading right after the server started: wait for it, so what is read stays put
    for _ in range(240):
        co = raw('/auth/me', tok=tok)[1].get('company') or {}
        if co.get('demoLoaded') and (co.get('demoJob') or {}).get('done'): break
        time.sleep(5)
    ok(st == 200 and tok and r.get('company'), 'a demo token is given without credentials')
    st, me = raw('/auth/me', tok=tok)
    ok(st == 200 and me.get('demo') is True and me['user']['email'] == '' and me['role'] == 'DEMO' and len(me['companies']) == 1, 'the visitor is nobody: no e-mail, one establishment, the demo role')
    perms = me['access']['perms']
    ok(perms and all(p.endswith('.read') for p in perms) and 'settings.read' not in perms and 'users.read' not in perms, 'the role only reads, and not the settings or the users')
    inv = raw('/invoices?direction=SALE', tok=tok)
    ok(inv[0] == 200, 'documents can be read')
    writes = [('/tasks', {'title': 'x'}, 'POST'), ('/partners', {'name': 'x', 'isCustomer': True}, 'POST'), ('/expenses', {'amount': 1}, 'POST'), ('/journals', {'lines': []}, 'POST'), ('/demo/purge', {}, 'POST'), ('/demo/load', {}, 'POST'),
              ('/settings', {'nameAr': 'x'}, 'PUT'), ('/kpi/targets', {'targets': {}}, 'PUT'), ('/auth/change-password', {'current': 'a', 'next': 'b'}, 'POST'), ('/auth/companies', {'nameAr': 'x'}, 'POST'), ('/auth/logout', {}, 'POST'),
              ('/ai/chat', {'message': 'x'}, 'POST'), ('/mfg/downtime', {}, 'POST'), ('/subs/coupons', {}, 'POST'), ('/users', {'email': 'a@b.c'}, 'POST')]
    res = [(p, raw(p, body, tok, m)) for p, body, m in writes]
    ok(all(s == 403 and (r.get('code') == 'DEMO_VIEW') for _, (s, r) in res), 'every request that is not a read is refused ' + str([(p, s) for p, (s, _) in res if s != 403][:4]))
    rows = [x for x in (inv[1].get('rows') or inv[1] if isinstance(inv[1], dict) else inv[1])][:1]
    if rows: ok(raw('/invoices/' + rows[0]['id'], None, tok, 'DELETE')[0] == 403 and raw('/invoices/' + rows[0]['id'] + '/cancel', {}, tok)[0] == 403, 'a document cannot be deleted or cancelled')
    closed = ['/users', '/users/matrix', '/auth/sessions', '/auth/security', '/network', '/settings', '/roles', '/integrations', '/ai/status', '/audit', '/backup', '/admin/overview', '/digest']
    res = [(p, raw(p, tok=tok)[0]) for p in closed]
    ok(all(s in (403, 404) for _, s in res), 'users, sessions, settings, integrations, the assistant and backups are closed ' + str([x for x in res if x[1] not in (403, 404)]))
    ok(raw('/auth/me', tok=tok[:-3] + 'abc')[0] == 401, 'a changed token is refused')

    # ── the page: a person signed in to his own establishment opens /demo in the same browser ──
    mine = api.register('demoui')
    my_company = api.call('/auth/me', tok=mine)['company']['nameAr']
    for name, vp, mobile in [('desktop', {'width': 1366, 'height': 900}, False), ('phone', {'width': 360, 'height': 740}, True)]:
        pg, errs = signed_in(b, mine, viewport=vp, is_mobile=mobile, has_touch=mobile)
        failed = watch(pg)
        pg.goto(ROOT + '/demo'); pg.wait_for_selector('[data-demo-bar]', timeout=90000)
        ok('/demo' in pg.url and 'نسخة الديمو' in pg.inner_text('[data-demo-bar]'), f'{name}: /demo opens the program with the demo strip, no sign-in')
        keys = pg.evaluate("[localStorage.getItem('mz_token'), localStorage.getItem('mz_demo_token')]")
        ok(keys[0] == mine and keys[1] and keys[1] != mine, f'{name}: the person\'s own session is untouched; the demo keeps its own token')
        side = pg.inner_text('.sidebar')
        ok(me['company']['nameAr'] in side and my_company not in side and 'الخروج من نسخة الديمو' in side, f'{name}: it shows the showcase establishment, not his')
        if not mobile:
            top = pg.inner_text('.topbar')
            ok('سجّل عملية' not in top and pg.locator('.topbar select[aria-label="المنشأة"]').count() == 0 and pg.locator('.topbar a[href$="/pos"]').count() == 0, 'no quick entry, no establishment switch, no point of sale in the top bar')
        links = menu_of(pg, '/demo')
        ok(len(links) > 60 and all(h.startswith('/demo/') or h == '/demo' for h in links), f'{name}: {len(links)} screens in the menu, all under /demo')
        paths = {h.split('?')[0] for h in links}
        ok(not paths & {'/demo' + x for x in ['/settings/users', '/roles', '/users/matrix', '/network', '/account', '/companies', '/ai', '/quick', '/settings', '/digest']}, f'{name}: no users, roles, devices, account, settings or assistant in the menu')
        open_screens(pg, errs, failed, links, f'demo {name} {vp["width"]}px')
        if not mobile:
            # trying to add: the tasks screen takes a title from anyone — the server refuses and the page says why
            pg.goto(ROOT + '/demo/tasks'); pg.wait_for_selector('.content', timeout=30000); pg.wait_for_timeout(800)
            box = pg.locator('.content input[type="text"], .content input:not([type])').first
            if box.count():
                box.fill('مهمة من زائر'); box.press('Enter'); pg.wait_for_timeout(1500)
                body = pg.inner_text('body')
                ok('للاطلاع فقط' in body and 'مهمة من زائر' not in pg.inner_text('.content table, .content .card') if pg.locator('.content table, .content .card').count() else True, 'adding from a screen is refused with the reason')
            # a deep link opens the same screen in the demo
            pg.goto(ROOT + '/demo/kpi'); pg.wait_for_selector('[data-kpi]', timeout=90000)
            ok(pg.locator('[data-kpi-targets]').count() == 0 and pg.locator('[data-kpi]').count() >= 15, 'a deep link works (/demo/kpi); the targets button is not offered')
            # leaving goes to the real sign-in page and clears only the demo token
            pg.goto(ROOT + '/demo'); pg.wait_for_selector('[data-logout]', state='attached', timeout=60000)
            pg.locator('[data-logout]').click(); pg.wait_for_url('**/login', timeout=30000)
            keys = pg.evaluate("[localStorage.getItem('mz_token'), localStorage.getItem('mz_demo_token')]")
            ok(keys[0] == mine and keys[1] is None, 'leaving the demo clears its token only')
            pg.goto(ROOT + '/'); pg.wait_for_selector('.sidebar', state='attached', timeout=60000)
            ok(my_company in pg.inner_text('.sidebar') and pg.locator('[data-demo-bar]').count() == 0, 'and his own establishment opens as before')
        pg.context.close()
    # ── the sign-in page offers it ──
    c = b.new_context(viewport={'width': 1366, 'height': 900}); pg = c.new_page()
    pg.goto(ROOT + '/login'); pg.wait_for_selector('[data-demo-link]', timeout=60000)
    ok(pg.get_attribute('[data-demo-link]', 'href') == '/demo', 'the sign-in page links to the demo edition')
    after = raw('/invoices?direction=SALE', tok=tok)
    ok(json.dumps(after[1], sort_keys=True)[:4000] == json.dumps(inv[1], sort_keys=True)[:4000], 'the showcase documents are as they were')
    b.close()
done()
