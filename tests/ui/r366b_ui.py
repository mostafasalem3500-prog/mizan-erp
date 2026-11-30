"""3.66: the record panel on the screen (files with pictures, preview, renaming, notes, activities with a date chosen
from the calendar, history), the business calendar, and the archive as folders with tags and several files at once."""
import time, datetime, struct, zlib, os
from playwright.sync_api import sync_playwright
from ui_lib import *
EG = PORT == '3200'; R = 0.14 if EG else 0.15
T = datetime.date.today(); D = lambda n=0: (T + datetime.timedelta(days=n)).isoformat(); d = D()
def png_bytes(rgb, w=120, h=80):
    row = b'\x00' + bytes(rgb) * w
    ch = lambda t, dd: struct.pack('>I', len(dd)) + t + dd + struct.pack('>I', zlib.crc32(t + dd) & 0xffffffff)
    return b'\x89PNG\r\n\x1a\n' + ch(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0)) + ch(b'IDAT', zlib.compress(row * h)) + ch(b'IEND', b'')
TMP = f'/tmp/r366b_{PORT}'; os.makedirs(TMP, exist_ok=True)
P1, P2 = f'{TMP}/عقد التوريد.png', f'{TMP}/إيصال التحويل.png'
open(P1, 'wb').write(png_bytes((15, 118, 110))); open(P2, 'wb').write(png_bytes((180, 83, 9)))
t = api.register('r366bui'); c = lambda *a, **k: api.call(*a, tok=t, **k)
cu = c('/partners', {'name': 'شركة الأفق', 'isCustomer': True, 'kind': 'INDIVIDUAL', 'phone': '0501234567'})
pr = c('/products', {'name': 'خدمة صيانة', 'sku': 'S1', 'type': 'SERVICE', 'salePrice': 1000, 'purchasePrice': 0, 'taxCode': 'S'})
due = D(3)
x = c('/invoices', {'direction': 'SALE', 'kind': 'INVOICE', 'date': d, 'dueDate': due, 'partnerId': cu['id'], 'lines': [{'productId': pr['id'], 'qty': 2, 'unitPrice': 1000, 'taxCode': 'S'}]}); inv = c(f"/invoices/{x['id']}/post", {})
emp = c('/employees', {'name': 'موظف الأرشيف', 'basic': 5000, 'gosi': False, 'nationality': 'EGYPTIAN' if EG else 'SAUDI'})
c('/users', {'email': f'acc{time.time_ns()}@t.sa', 'fullName': 'المحاسب سامي', 'password': 'Passw0rd!', 'role': 'ACCOUNTANT'})
total = f"{2000 * (1 + R):,.2f}"
def until(fn, secs=20):
    for _ in range(int(secs * 4)):
        try:
            if fn(): return True
        except Exception: pass
        time.sleep(0.25)
    return False
DROP = """([sel, files]) => { const dt = new DataTransfer(); for (const f of files) dt.items.add(new File([new Uint8Array(f.bytes)], f.name, { type: f.type }));
  document.querySelector(sel).dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt })); }"""

with sync_playwright() as pw:
    b = pw.chromium.launch()
    pg, errs = signed_in(b, t)
    answer = {'text': None}
    pg.on('dialog', lambda dl: dl.accept(answer['text']) if dl.type == 'prompt' and answer['text'] else dl.accept())
    # ── the record panel on an invoice: files ──
    pg.goto(B + f"/doc/{inv['id']}"); pg.wait_for_selector('[data-record-panel="invoice"]', timeout=90000)
    ok(pg.locator('[data-rp-tab]').count() == 4 and pg.locator('[data-rp-nofiles]').count() == 1, 'an invoice carries a panel of four tabs: files, notes, activities, history')
    pg.set_input_files('[data-rp-input]', [P1, P2])
    ok(until(lambda: pg.locator('[data-rp-file]').count() == 2) and pg.locator('.rp-thumb img').count() == 2 and pg.inner_text('[data-rp-tab="files"] .rp-n') == '2', 'two pictures attached at once show as pictures, and the tab counts them')
    fl = c(f"/attachments/invoice/{inv['id']}"); ok(all(str(f['thumb']).startswith('data:image/jpeg;base64,') and len(f['thumb']) < 24000 for f in fl), 'each carries the small picture the browser made of it')
    pg.evaluate(DROP, ['[data-rp-files]', [{'name': 'ملاحظات العقد.txt', 'type': 'text/plain', 'bytes': list('مدة العقد سنة واحدة'.encode())}]])
    ok(until(lambda: pg.locator('[data-rp-file]').count() == 3), 'a file dropped on the panel is attached')
    pg.click('.rp-thumb >> nth=0'); pg.wait_for_selector('[data-file-preview="image"] img', timeout=20000)
    ok('عقد التوريد' in pg.inner_text('[data-preview-name]'), 'a click opens the picture inside the program')
    pg.click('[data-preview-next]'); pg.wait_for_selector('[data-file-preview="image"] img'); ok('إيصال التحويل' in pg.inner_text('[data-preview-name]'), '«next» moves to the following file')
    pg.click('[data-preview-next]'); pg.wait_for_selector('[data-file-preview="text"] pre', timeout=20000); ok('مدة العقد سنة واحدة' in pg.inner_text('[data-file-preview] pre'), 'a text file is read in the same window')
    pg.click('.modal .m-f .btn.primary'); pg.wait_for_selector('[data-file-preview]', state='detached')
    answer['text'] = 'عقد توريد 2026'; pg.click('[data-rp-file] >> nth=0 >> [data-rp-rename]')
    ok(until(lambda: 'عقد توريد 2026.png' in pg.inner_text('[data-rp-file] >> nth=0')), 'a file is renamed in place and keeps its extension'); answer['text'] = None
    pg.click('[data-rp-file] >> nth=2 >> [data-rp-delete]'); ok(until(lambda: pg.locator('[data-rp-file]').count() == 2), 'and deleted')
    # ── notes ──
    pg.click('[data-rp-tab="notes"]'); pg.fill('[data-rp-note]', 'العميل طلب نسخة مختومة من الفاتورة'); pg.click('[data-rp-note-save]'); pg.wait_for_selector('[data-rp-note-row]')
    pg.fill('[data-rp-note]', 'أُرسلت النسخة بالبريد'); pg.click('[data-rp-note-save]')
    ok(until(lambda: pg.locator('[data-rp-note-row]').count() == 2) and 'أُرسلت النسخة' in pg.inner_text('[data-rp-note-row] >> nth=0') and pg.input_value('[data-rp-note]') == '', 'notes are written on the record, the newest on top')
    pg.click('[data-rp-note-row] >> nth=1 >> [data-rp-pin]'); ok(until(lambda: 'نسخة مختومة' in pg.inner_text('[data-rp-note-row] >> nth=0') and 'مثبّتة' in pg.inner_text('[data-rp-note-row] >> nth=0')), 'a pinned note moves to the top')
    # ── an activity, its date chosen from the calendar ──
    pg.click('[data-rp-tab="acts"]'); pg.wait_for_selector('[data-rp-act-kind]')
    pg.select_option('[data-rp-act-kind]', 'CALL'); pg.fill('[data-rp-act-title]', 'الاتصال للتذكير بالسداد')
    pg.click('[data-rp-act-date]'); pg.wait_for_selector('.dp[data-datepicker="day"]'); pg.click(f'[data-dp-day="{D(1)}"]')
    ok(until(lambda: pg.locator('.dp').count() == 0) and pg.input_value('[data-rp-act-date]') == D(1), 'the activity\'s date is picked from the calendar')
    pg.select_option('[data-rp-act-user]', label='المحاسب سامي'); pg.click('[data-rp-act-save]')
    ok(until(lambda: pg.locator('[data-rp-act]').count() == 1) and D(1) in pg.inner_text('[data-rp-act]') and 'المحاسب سامي' in pg.inner_text('[data-rp-act]') and pg.inner_text('[data-rp-tab="acts"] .rp-n') == '1', 'a call is scheduled on the invoice for tomorrow, for a colleague')
    pg.goto(B + '/tasks'); pg.wait_for_selector('.task-row', timeout=60000)
    ok('اتصال' in pg.inner_text('[data-task-kind]') and inv['number'] in pg.inner_text('[data-task-link]') and pg.get_attribute('[data-task-link]', 'href') == f"/doc/{inv['id']}" and pg.locator('[data-tasks-calendar]').count() == 1, 'it is among the tasks, named by its kind, and opens the invoice it belongs to')
    pg.click('[data-task-link]'); pg.wait_for_selector('[data-record-panel="invoice"]', timeout=60000); pg.click('[data-rp-tab="acts"]'); pg.wait_for_selector('[data-rp-act-done]')
    pg.click('[data-rp-act-done]'); pg.fill('[data-rp-act-result]', 'وعد بالسداد يوم الخميس'); pg.click('[data-rp-act-confirm]')
    ok(until(lambda: pg.locator('[data-rp-act].done').count() == 1 and 'وعد بالسداد' in pg.inner_text('[data-rp-act]')), 'done, with what came of it')
    pg.click('[data-rp-tab="notes"]'); ok(until(lambda: pg.locator('[data-rp-note-row]').count() == 3 and any('✔ اتصال' in x for x in pg.locator('[data-rp-note-row]').all_inner_texts())), 'and the result is written among the record\'s notes')
    pg.click('[data-rp-tab="log"]'); ok(until(lambda: pg.locator('[data-rp-log] .rp-ev').count() >= 5) and 'رحّله' in pg.inner_text('[data-rp-log]') and 'أرفق ملفاً' in pg.inner_text('[data-rp-log]'), 'the history tells who posted the invoice and who attached what')
    for path, ent in [(f"/customers/{cu['id']}", 'partner'), (f"/products/{pr['id']}", 'product'), (f"/hr/employees/{emp['id']}", 'employee')]:
        pg.goto(B + path); ok(until(lambda: pg.locator(f'[data-record-panel="{ent}"]').count() == 1, 60), f'the same panel hangs on a {ent}')

    # ── the business calendar ──
    pg.goto(B + '/calendar'); pg.wait_for_selector('[data-cal-grid]', timeout=60000)
    ok(pg.locator('aside.sidebar a[href="/calendar"]').count() == 1 and pg.locator('[data-cal-day]').count() == 42 and (pg.locator('.cal-num small').count() == 0) == EG, 'the calendar is in the menu: six weeks' + ('' if EG else ', each day with its Hijri date'))
    title0 = pg.inner_text('[data-cal-title]')
    if due[:7] != d[:7]: pg.click('[data-cal-next]'); until(lambda: pg.inner_text('[data-cal-title]') != title0)   # the due date falls in next month
    ok(pg.locator(f'[data-cal-day="{due}"] .cal-ev').count() == 1 and 'شركة الأفق' in pg.inner_text(f'[data-cal-day="{due}"]') and total in pg.inner_text('[data-cal-ar]'), f'the invoice sits on its due date, and the month\'s receivables are totalled ({total})')
    pg.click(f'[data-cal-day="{due}"]'); ok(until(lambda: pg.locator('[data-cal-event="receivable"]').count() == 1) and total in pg.inner_text('[data-cal-list]') and inv['number'] in pg.inner_text('[data-cal-list]'), 'a click on the day lists what falls on it, with the amount')
    pg.click('[data-cal-type="receivable"]'); ok(until(lambda: pg.locator('[data-cal-event="receivable"]').count() == 0 and pg.locator(f'[data-cal-day="{due}"] .cal-ev').count() == 0), 'a kind is hidden with one click')
    pg.click('[data-cal-type="receivable"]'); pg.wait_for_selector('[data-cal-event="receivable"]')
    pg.click('[data-cal-new]'); pg.wait_for_selector('[data-cal-task]'); ok(pg.input_value('[data-cal-task-date]') == due, 'a new task takes the day that is open')
    pg.fill('[data-cal-task-title]', 'متابعة تجديد السجل التجاري'); pg.click('[data-cal-task-save]')
    ok(until(lambda: pg.locator('[data-cal-event="task"]').count() == 1) and pg.locator(f'[data-cal-day="{due}"] .cal-ev').count() == 2, 'and appears on that day')
    pg.click('[data-cal-done]'); ok(until(lambda: pg.locator('[data-cal-done]').count() == 0 and 'تم' in pg.inner_text('[data-cal-event="task"]')), 'a task is finished from the calendar')
    ok(pg.locator(f'[data-cal-day="{D(1)}"] .cal-ev.done').count() == 1, 'the finished call stays on its day, struck through')
    title = pg.inner_text('[data-cal-title]'); pg.click('[data-cal-next]'); ok(until(lambda: pg.inner_text('[data-cal-title]') != title), 'the arrows move a month')
    pg.click('[data-cal-month]'); pg.wait_for_selector('.dp[data-datepicker="month"]')
    for _ in range(3):
        if pg.locator(f'[data-dp-month="{T.year - 1}-07"]').count(): break
        pg.click('[data-dp-prev]')
    pg.click(f'[data-dp-month="{T.year - 1}-07"]')
    ok(until(lambda: str(T.year - 1) in pg.inner_text('[data-cal-title]') and pg.locator(f'[data-cal-day="{T.year - 1}-07-15"]').count() == 1), 'and the month field jumps to any month')
    pg.click('[data-cal-today]'); ok(until(lambda: pg.inner_text('[data-cal-title]') == title0), '«today» comes back')

    # ── the archive as a document workspace ──
    pg.goto(B + '/archive?tab=general'); pg.wait_for_selector('[data-arch-folders]', timeout=60000)
    def folder(name, parent=None):
        pg.click('[data-folder-new]'); pg.wait_for_selector('[data-folder-editor]'); pg.fill('[data-folder-name-input]', name)
        if parent is not None: pg.select_option('[data-folder-parent]', parent)
        pg.click('[data-folder-save]'); pg.wait_for_selector(f'[data-folder-name="{name}"]', timeout=20000)
    folder('العقود'); pg.click('[data-folder-name="العقود"]')
    ok(until(lambda: 'العقود' in pg.inner_text('[data-arch-drop]')), 'a folder is made and opened; the drop area names it')
    pg.evaluate(DROP, ['[data-arch-card]', [{'name': 'عقد إيجار المعرض.png', 'type': 'image/png', 'bytes': list(png_bytes((30, 64, 175)))}, {'name': 'عقد صيانة المصاعد.png', 'type': 'image/png', 'bytes': list(png_bytes((190, 18, 60)))}, {'name': 'عقد إيجار المعرض (نسخة).png', 'type': 'image/png', 'bytes': list(png_bytes((30, 64, 175)))}]])
    ok(until(lambda: pg.locator('[data-arch-row]').count() == 2, 30) and '2' in pg.inner_text('.arch-f.on'), 'three files dropped at once: two are archived in the open folder, the one already archived is skipped')
    pg.click('[data-arch-open] >> nth=0'); pg.wait_for_selector('[data-file-preview="image"] img', timeout=20000); pg.click('.modal .m-f .btn.primary'); pg.wait_for_selector('[data-file-preview]', state='detached')
    ok(True, 'a document opens in the preview window')
    pg.check('[data-arch-all]'); pg.wait_for_selector('[data-arch-bulk]'); pg.fill('[data-bulk-tag]', 'مهم'); pg.click('[data-bulk-tag-add]')
    ok(until(lambda: pg.locator('[data-arch-tag="مهم"]').count() == 1 and '2' in pg.inner_text('[data-arch-tag="مهم"]')) and pg.locator('[data-arch-bulk]').count() == 0, 'both are tagged together, and the tag appears with its count')
    folder('التراخيص', '')
    pg.check('[data-arch-row] >> nth=0 >> [data-arch-pick]'); pg.wait_for_selector('[data-arch-bulk]')
    lic = [f for f in c('/archive/folders')['folders'] if f['name'] == 'التراخيص'][0]
    pg.select_option('[data-bulk-folder]', lic['id'])
    ok(until(lambda: pg.locator('[data-arch-row]').count() == 1) and {f['name']: f['files'] for f in c('/archive/folders')['folders']} == {'العقود': 1, 'التراخيص': 1}, 'one is moved to another folder; each folder shows what it holds')
    pg.click('[data-folder=""]'); pg.click('[data-arch-tag="مهم"]'); ok(until(lambda: pg.locator('[data-arch-row]').count() == 2), 'the tag gathers them again, whatever their folders')
    pg.click('[data-arch-view="grid"]'); ok(until(lambda: pg.locator('[data-arch-tile]').count() == 2 and pg.locator('.arch-thumb img').count() == 2), 'in the grid each document shows its picture')
    ok(not errs, f'no console errors ({errs[:3]})')
    b.close()
done()
