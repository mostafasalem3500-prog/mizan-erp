"""3.66: one calendar for every date field — a single date inside a form, a period with ready-made ranges on lists and
reports, a month field, the Hijri line (Saudi edition), the keyboard — and the new invoice templates in every paper size."""
import time, datetime, calendar
from playwright.sync_api import sync_playwright
from ui_lib import *
EG = PORT == '3200'; R = 0.14 if EG else 0.15
t = api.register('r366ui'); c = lambda *a, **k: api.call(*a, tok=t, **k)
T = datetime.date.today(); d = T.isoformat()
cu = c('/partners', {'name': 'عميل القوالب', 'isCustomer': True, 'kind': 'INDIVIDUAL', 'phone': '0501234567'})
pr = c('/products', {'name': 'خدمة', 'sku': 'S1', 'type': 'SERVICE', 'salePrice': 100, 'purchasePrice': 0, 'taxCode': 'S'})
x = c('/invoices', {'direction': 'SALE', 'kind': 'INVOICE', 'date': d, 'partnerId': cu['id'], 'lines': [{'productId': pr['id'], 'qty': 3, 'unitPrice': 100, 'taxCode': 'S'}]}); inv = c(f"/invoices/{x['id']}/post", {})
first = T.replace(day=1); pm_end = first - datetime.timedelta(days=1); pm_start = pm_end.replace(day=1)
def until(fn, secs=15):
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
    val = lambda sel: pg.input_value(sel)
    gone = lambda: until(lambda: pg.locator('.dp').count() == 0, 5)
    # ── a period on a list: both dates from one ready-made range ──
    pg.goto(B + '/expenses'); pg.wait_for_selector('[data-date-range] input[type=date]', timeout=90000)
    F, TO = '[data-date-range] [data-range-from]', '[data-date-range] [data-range-to]'
    pg.click(F); pg.wait_for_selector('.dp', timeout=10000)
    ok(pg.get_attribute('.dp', 'data-datepicker') == 'from' and pg.locator('[data-dp-preset]').count() == 11 and pg.locator('[data-dp-day]').count() == 42, 'a click on a period field opens the calendar as a range, with eleven ready-made periods beside the month')
    ok(pg.locator('[data-dp-preset="all"]').count() == 0 and pg.locator('[data-dp-clear]').count() == 0, 'a report period that needs both dates offers neither «all dates» nor «clear»')
    pg.click('[data-dp-preset="prevMonth"]')
    ok(gone() and val(F) == pm_start.isoformat() and val(TO) == pm_end.isoformat(), f'«last month» sets both dates at once ({pm_start} → {pm_end}) and closes')
    pg.click(TO); pg.wait_for_selector('.dp[data-datepicker="to"]')
    ok(pg.locator('.dp-day.sel').count() == 2 and pg.locator('.dp-day.in').count() >= 26, 'the chosen period is shaded between its two ends')
    mid = pm_start.replace(day=20).isoformat(); pg.click(f'[data-dp-day="{mid}"]')
    ok(gone() and val(TO) == mid and val(F) == pm_start.isoformat(), 'choosing a day on the «to» side changes only the end')
    pg.click(F); pg.wait_for_selector('.dp[data-datepicker="from"]'); pg.click(f'[data-dp-day="{pm_start.replace(day=5).isoformat()}"]')
    ok(until(lambda: pg.get_attribute('.dp', 'data-datepicker') == 'to') and val(F) == pm_start.replace(day=5).isoformat(), 'choosing the start moves on to the end without closing')
    pg.click(f'[data-dp-day="{pm_start.replace(day=25).isoformat()}"]'); ok(gone() and val(TO) == pm_start.replace(day=25).isoformat(), 'and the end closes it')
    # an optional filter: «all dates» and «clear»
    pg.goto(B + '/sales/invoices'); pg.wait_for_selector('[data-date-range][data-range-optional] input[type=date]', timeout=60000)
    OF, OT = '[data-range-optional] [data-range-from]', '[data-range-optional] [data-range-to]'
    pg.click(OF); pg.wait_for_selector('.dp'); pg.click('[data-dp-preset="month"]')
    ok(gone() and val(OF) == first.isoformat() and val(OT) == d, '«this month» on a list filter: the first of the month to today')
    pg.click(OF); pg.wait_for_selector('.dp'); ok(pg.locator('[data-dp-preset="all"]').count() == 1 and pg.locator('[data-dp-clear]').count() == 1, 'a filter that may be left open offers «all dates» and «clear»')
    pg.click('[data-dp-preset="all"]'); ok(gone() and val(OF) == '' and val(OT) == '', '«all dates» empties both')
    # ── a single date inside a form ──
    pg.goto(B + '/expenses?new=1'); pg.wait_for_selector('.modal input[type=date]', timeout=60000)
    DI = '.modal input[type=date]'
    ok(val(DI) == d, 'the expense form opens on today')
    pg.click(DI); pg.wait_for_selector('.dp[data-datepicker="day"]')
    ok(pg.locator('[data-dp-presets]').count() == 0 and pg.locator(f'[data-dp-day="{d}"].sel.today').count() == 1 and (pg.locator('[data-dp-hijri]').count() == 0) == EG and (pg.locator('.dp-day small').count() == 0) == EG, 'a single field opens a plain month with today chosen' + (' — no Hijri in the Egyptian edition' if EG else ' — the Hijri month above and the Hijri day under each date'))
    first_cell = datetime.date.fromisoformat(pg.get_attribute('[data-dp-day] >> nth=0', 'data-dp-day'))
    ok(first_cell.weekday() == (5 if EG else 6), 'the week starts on ' + ('Saturday in the Egyptian edition' if EG else 'Sunday in the Saudi edition'))
    pg.click('[data-dp-prev]'); target = pm_start.replace(day=15).isoformat(); pg.click(f'[data-dp-day="{target}"]')
    ok(gone() and val(DI) == target, 'back a month, a day chosen: the field takes it')
    pg.click(DI); pg.wait_for_selector('.dp'); pg.click('[data-dp-title]'); pg.wait_for_selector('[data-dp-months]'); pg.click('[data-dp-title]'); pg.wait_for_selector('[data-dp-years]')
    pg.click(f'[data-dp-year="{T.year - 1}"]'); pg.wait_for_selector('[data-dp-months]'); pg.click(f'[data-dp-month="{T.year - 1}-03"]'); pg.wait_for_selector(f'[data-dp-day="{T.year - 1}-03-10"]')
    ok(pg.locator('[data-dp-day]').count() == 42, 'the title opens the months, then the years: last year, March — two clicks to jump far')
    pg.keyboard.press('Escape'); ok(gone() and pg.locator('.modal').count() == 1 and val(DI) == target, 'Escape closes the calendar only — the form stays open and the date unchanged')
    pg.click(DI); pg.wait_for_selector('.dp'); pg.click('[data-dp-today]'); ok(gone() and val(DI) == d, '«today» returns to today')
    pg.fill(DI, '2026-02-03'); ok(val(DI) == '2026-02-03' and pg.locator('.dp').count() == 0, 'typing the date still works, and opens nothing')
    pg.focus(DI); pg.keyboard.press('F4'); pg.wait_for_selector('.dp'); pg.keyboard.press('ArrowDown'); pg.keyboard.press('Enter')
    ok(gone() and val(DI) == '2026-02-10', 'by keyboard: F4 opens it, the arrows move a week, Enter chooses')
    pg.click(DI); pg.wait_for_selector('.dp'); pg.click('.modal .m-h h3'); ok(gone(), 'a click elsewhere closes it')
    pg.keyboard.press('Escape')
    # ── a month field ──
    pg.goto(B + '/payroll/items'); pg.wait_for_selector('input[type=month]', timeout=60000)
    pg.click('input[type=month] >> nth=0'); pg.wait_for_selector('.dp[data-datepicker="month"]')
    ok(pg.locator('[data-dp-month]').count() == 12 and pg.locator('[data-dp-days]').count() == 0, 'a month field opens twelve months, not days')
    pg.click('[data-dp-prev]'); pg.click(f'[data-dp-month="{T.year - 1}-07"]'); ok(gone() and val('input[type=month] >> nth=0') == f'{T.year - 1}-07', 'and takes the month chosen')
    # ── in English ──
    pg.goto(B + '/expenses?lang=en'); pg.wait_for_selector('[data-date-range] input[type=date]', timeout=60000)
    pg.click(F); pg.wait_for_selector('.dp')
    ok(pg.inner_text('[data-dp-preset="today"]').strip() == 'Today' and pg.inner_text('[data-dp-preset="prevMonth"]').strip() == 'Last month' and 'Sun' in pg.inner_text('.dp-week') and any(m in pg.inner_text('[data-dp-title]') for m in calendar.month_name[1:]), 'in the English interface the calendar speaks English')
    pg.keyboard.press('Escape'); pg.goto(B + '/expenses?lang=ar'); pg.wait_for_selector('[data-date-range] input[type=date]', timeout=60000)

    # ── invoice templates: more designs, every paper size ──
    pg.goto(B + '/settings/templates'); pg.wait_for_selector('.tpl-card', timeout=90000)
    n = pg.locator('.tpl-card').count()
    ok(n == 38 and '38' in pg.inner_text('[data-size-group="ALL"]'), f'the gallery holds 38 ready templates ({n})')
    for i in ['a4-banded', 'a4-sidebar', 'a4-boxed', 'a4-soft', 'a4l-classic', 'letter-classic', 'a5l-classic', 'a6-compact', 't112-wide', 't76-standard']:
        if pg.locator(f'.tpl-card[data-id="{i}"] [data-tpl="{i}"]').count() != 1: ok(False, f'template {i} is drawn in the gallery')
    ok(pg.locator('.tpl-card .tp-banded').count() >= 4 and pg.locator('.tpl-card .tp-boxed').count() == 3 and pg.locator('.tpl-card .tp-sidebar').count() == 1 and pg.locator('.tpl-card .tp-soft').count() == 1, 'four new designs: a top band, a side strip, formal boxes, and soft cards')
    pg.click('[data-size-group="ROLL"]'); ok(until(lambda: pg.locator('.tpl-card').count() == 9) and pg.locator('.tpl-card [data-roll="112"]').count() == 1 and pg.locator('.tpl-card [data-roll="76"]').count() == 1 and pg.locator('.tpl-card [data-roll="58"]').count() == 2, 'rolls: nine receipts on 112, 80, 76 and 58mm')
    pg.click('[data-size-group="A5"]'); ok(until(lambda: pg.locator('.tpl-card').count() == 7) and pg.locator('.tpl-card .tp-A5L').count() == 2, 'A5: seven, two of them sideways')
    pg.click('[data-size-group="A6"]'); ok(until(lambda: pg.locator('.tpl-card').count() == 3) and pg.locator('.tpl-card .tp-A6').count() == 1 and pg.locator('.tpl-card .tp-LETTER').count() == 2, 'A6 and Letter: three')
    pg.click('[data-size-group="A4"]'); pg.wait_for_selector('.tpl-card[data-id="a4-banded"]')
    pg.click('.tpl-card[data-id="a4-banded"] >> text=اجعله الافتراضي')
    ok(until(lambda: pg.locator('.tpl-card[data-id="a4-banded"].on').count() == 1) and c('/print-templates')['defaults'].get('doc') == 'a4-banded', 'a new template is made the default for invoices')
    pg.goto(B + f"/doc/{inv['id']}"); pg.wait_for_selector('[data-tpl]', timeout=60000)
    ok(pg.locator('[data-tpl="a4-banded"].tp-banded.tp-A4').count() == 1, 'and the invoice is drawn with it')
    SEL = 'select[title="قالب الطباعة"]'
    groups = pg.eval_on_selector_all(SEL + ' optgroup', 'els => els.map(e => e.label)')
    ok(len(groups) == 10, f'the print chooser on the invoice lists every paper size ({len(groups)})')
    pg.select_option(SEL, 'a5l-classic'); pg.wait_for_selector('.tp-A5L')
    ok('A5 landscape' in pg.locator('.tp-A5L style').text_content(), 'half a sheet sideways prints as A5 landscape')
    pg.select_option(SEL, 'a6-compact'); pg.wait_for_selector('.tp-A6'); ok('size:A6' in pg.locator('.tp-A6 style').text_content() and inv['number'] in pg.inner_text('.tp-A6'), 'a quarter sheet (A6) carries the same invoice')
    pg.select_option(SEL, 't112-wide'); pg.wait_for_selector('[data-roll="112"]'); ok('112mm' in pg.locator('[data-roll="112"] style').text_content() and inv['number'] in pg.inner_text('[data-roll="112"]'), 'and a 112mm roll')
    pg.select_option(SEL, 'a4l-classic'); pg.wait_for_selector('.tp-A4L'); ok('A4 landscape' in pg.locator('.tp-A4L style').text_content(), 'A4 sideways prints as A4 landscape')
    ok(not errs, f'no console errors ({errs[:3]})')
    b.close()
done()
