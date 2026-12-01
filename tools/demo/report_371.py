"""Builds the report page of the 3.71 posting audit (tests/api/posting_audit_371.py run with OUT=…json) for both editions.
Usage: python3 tools/demo/report_371.py sa.json eg.json out.html"""
import sys, json, html
sa, eg, out = sys.argv[1], sys.argv[2], sys.argv[3]
E = lambda s: html.escape(str(s))
def money(v):
    return '' if abs(v) < 0.005 else f"{abs(v):,.2f}"
def edition(d, key, label):
    steps = d['steps']; good = sum(1 for s in steps if s['ok'])
    v = d['vat']; cur = d['currency']
    rows = []
    for i, s in enumerate(steps, 1):
        lines = ''.join(
            f"<tr><td class='code'>{E(l['code'] or '')}</td><td>{E(l['account'])}</td>"
            f"<td class='n'>{money(l['want']) if l['want'] > 0 else ''}</td><td class='n'>{money(l['want']) if l['want'] < 0 else ''}</td>"
            f"<td class='n got {'' if abs(l['want'] - l['got']) < 0.011 else 'bad'}'>{('مدين ' if l['got'] > 0 else 'دائن ') + money(l['got']) if abs(l['got']) >= 0.005 else '—'}</td></tr>"
            for l in s['lines'])
        body = f"<div class='tw'><table><thead><tr><th>الرمز</th><th>الحساب</th><th class='n'>مدين (المتوقع)</th><th class='n'>دائن (المتوقع)</th><th class='n'>ما سجّله البرنامج</th></tr></thead><tbody>{lines}</tbody></table></div>" if s['lines'] else "<p class='none'>لا قيد — مستندات متابعة فقط، ولم يتحرك أي حساب.</p>"
        rows.append(f"<li class='step {'ok' if s['ok'] else 'fail'}'><div class='sh'><span class='mark'>{'✓' if s['ok'] else '✗'}</span><span class='no'>{i}</span><h3>{E(s['name'])}</h3></div>"
                    f"{f'<p class=note>{E(s[chr(110)+chr(111)+chr(116)+chr(101)])}</p>' if s.get('note') else ''}{body}</li>")
    tb = ''.join(f"<tr><td class='code'>{E(r['code'] or '')}</td><td>{E(r['account'])}</td><td class='n'>{money(r['dr']-r['cr']) if r['dr']-r['cr'] > 0 else ''}</td><td class='n'>{money(r['dr']-r['cr']) if r['dr']-r['cr'] < 0 else ''}</td></tr>" for r in d['trial'])
    dr = sum(max(0, r['dr'] - r['cr']) for r in d['trial']); cr = sum(max(0, r['cr'] - r['dr']) for r in d['trial'])
    return f"""<section class='ed' id='ed-{key}' {'hidden' if key == 'eg' else ''}>
  <div class='sum'>
    <div><b>{good} / {len(steps)}</b><span>عملية طابقت حركة كل حساب فيها الحساب اليدوي</span></div>
    <div><b>{'متوازن' if abs(dr - cr) < 0.01 else 'غير متوازن'}</b><span>ميزان المراجعة: مدين {dr:,.2f} = دائن {cr:,.2f}</span></div>
    <div><b>{v['out']:,.2f}</b><span>ضريبة المخرجات في الدفاتر = اليدوي {v['wantOut']:,.2f} = الإقرار {v['returnOut']:,.2f}</span></div>
    <div><b>{v['in']:,.2f}</b><span>ضريبة المدخلات في الدفاتر = اليدوي {v['wantIn']:,.2f} = الإقرار {v['returnIn']:,.2f}</span></div>
  </div>
  <p class='meta'>{label} · ضريبة القيمة المضافة {14 if d['edition'] == 'EG' else 15}% · المبالغ بال{E(cur)} · تشغيل {E(d['date'])} · بعد كل عملية فُحص أيضاً أن الدفاتر المساعدة (العملاء، الموردون، المخزون، الأصول، المحتجزات) تطابق الأستاذ.</p>
  <ol class='steps'>{''.join(rows)}</ol>
  <h2>ميزان المراجعة في نهاية الجولة</h2>
  <div class='tw'><table><thead><tr><th>الرمز</th><th>الحساب</th><th class='n'>مدين</th><th class='n'>دائن</th></tr></thead><tbody>{tb}</tbody>
  <tfoot><tr><td></td><td>الإجمالي</td><td class='n'>{dr:,.2f}</td><td class='n'>{cr:,.2f}</td></tr></tfoot></table></div>
</section>"""
A = json.load(open(sa)); G = json.load(open(eg))

page = f"""<title>شركة الأفق — فحص القيود</title>
<meta name="claude:viewport-fit-sides" content="cover">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+Arabic:wght@400;500;700&family=IBM+Plex+Mono:wght@500&display=swap">
<style>
/* layout: a working ledger — summary strip, then each operation with its accounts, expected beside recorded */
:root {{ --bg:#f5f6f4; --panel:#ffffff; --ink:#1d2421; --muted:#5d6762; --line:#dde1dd; --steel:#2f5d62; --ok:#1f7a4d; --bad:#b42318;
  --body:'IBM Plex Sans Arabic', 'Segoe UI', Tahoma, sans-serif; --mono:'IBM Plex Mono', ui-monospace, monospace; }}
@media (prefers-color-scheme: dark) {{ :root:not([data-theme="light"]) {{ --bg:#141917; --panel:#1c2320; --ink:#e7ece9; --muted:#9aa6a0; --line:#2c3531; --steel:#7fb3b8; --ok:#5cc28b; --bad:#f2836f; color-scheme:dark; }} }}
:root[data-theme="dark"] {{ --bg:#141917; --panel:#1c2320; --ink:#e7ece9; --muted:#9aa6a0; --line:#2c3531; --steel:#7fb3b8; --ok:#5cc28b; --bad:#f2836f; color-scheme:dark; }}
body {{ background:var(--bg); color:var(--ink); font-family:var(--body); direction:rtl; line-height:1.6; padding-block:24px 48px; padding-left:max(16px, env(safe-area-inset-left, 0px)); padding-right:max(16px, env(safe-area-inset-right, 0px)); }}
main {{ max-width:1040px; margin:0 auto; display:grid; gap:18px; }}
main > *, .ed, .steps {{ min-width:0; }} .ed {{ display:grid; gap:14px; }} .ed[hidden] {{ display:none; }}
h1 {{ font-size:1.6rem; margin:0; text-wrap:balance; }} h2 {{ font-size:1.15rem; margin:18px 0 6px; }}
.lead {{ color:var(--muted); margin:0; max-width:70ch; }}
.tabs {{ display:flex; gap:8px; flex-wrap:wrap; }}
.tabs button {{ font:inherit; border:1px solid var(--line); background:var(--panel); color:var(--ink); padding:6px 14px; border-radius:999px; cursor:pointer; }}
.tabs button[aria-pressed="true"] {{ background:var(--steel); color:var(--panel); border-color:var(--steel); }}
.tabs button:focus-visible {{ outline:2px solid var(--steel); outline-offset:2px; }}
.sum {{ display:grid; grid-template-columns:repeat(auto-fit, minmax(210px, 1fr)); gap:10px; }}
.sum div {{ background:var(--panel); border:1px solid var(--line); border-radius:10px; padding:12px 14px; display:grid; gap:2px; }}
.sum b {{ font-size:1.25rem; font-variant-numeric:tabular-nums; color:var(--steel); }} .sum span {{ color:var(--muted); font-size:.85rem; }}
.meta {{ color:var(--muted); font-size:.85rem; margin:0; }}
.steps {{ list-style:none; padding:0; margin:0; display:grid; gap:10px; }}
.step {{ background:var(--panel); border:1px solid var(--line); border-inline-start:4px solid var(--ok); border-radius:8px; padding:10px 14px; min-width:0; }}
.step.fail {{ border-inline-start-color:var(--bad); }}
.sh {{ display:flex; align-items:baseline; gap:10px; }} .sh h3 {{ font-size:1rem; margin:0; font-weight:600; }}
.mark {{ color:var(--ok); font-weight:700; }} .fail .mark {{ color:var(--bad); }}
.no {{ font-family:var(--mono); color:var(--muted); font-size:.8rem; min-width:1.6em; }}
.note {{ color:var(--muted); font-size:.85rem; margin:4px 0 0; }} .none {{ color:var(--muted); font-size:.85rem; margin:6px 0 0; }}
.tw {{ overflow-x:auto; margin-top:8px; }}
table {{ border-collapse:collapse; width:100%; font-size:.88rem; min-width:560px; }}
th, td {{ padding:5px 8px; border-bottom:1px solid var(--line); text-align:start; }}
th {{ color:var(--muted); font-weight:500; font-size:.8rem; }}
td.n, th.n {{ text-align:end; font-variant-numeric:tabular-nums; white-space:nowrap; }}
td.code {{ font-family:var(--mono); color:var(--muted); font-size:.8rem; }}
td.got {{ color:var(--ok); }} td.got.bad {{ color:var(--bad); font-weight:700; }}
tfoot td {{ font-weight:700; border-bottom:none; }}
@media (prefers-reduced-motion: no-preference) {{ .tabs button {{ transition:background .15s; }} }}
</style>
<main>
  <header style="display:grid;gap:6px">
    <h1>فحص القيود بأرقام وهمية — شركة الأفق للمقاولات</h1>
    <p class="lead">شركة مقاولات افتراضية مرّت على ميزان بثمانٍ وعشرين عملية: شراء وبيع ومصروف، عقد مع مالك بدفعة مقدمة ومستخلصات ومحتجزات، مقاول باطن، مستخلص رُحّل خطأً ثم أُلغي وأُعيد، طلب شراء حتى فاتورة المورد، أصول ثابتة باضمحلال وعكسه وبيع جزء منها، مخالفة على سائق، فاتورة بالدولار أُعيد تقييمها، وتحصيل محتجزات. بعد كل عملية قورنت حركة <b>كل</b> حسابات الدليل بما يجب محاسبياً (محسوباً يدوياً)، ولا يُقبل أن يتحرك حساب غير المتوقع.</p>
    <div class="tabs" role="group" aria-label="النسخة">
      <button id="t-sa" type="button" aria-pressed="true" data-ed="sa">النسخة السعودية (15%)</button>
      <button id="t-eg" type="button" aria-pressed="false" data-ed="eg">النسخة المصرية (14%)</button>
    </div>
  </header>
  {edition(A, 'sa', 'النسخة السعودية')}
  {edition(G, 'eg', 'النسخة المصرية')}
</main>
<script>
document.querySelectorAll('.tabs button').forEach(function (b) {{
  b.addEventListener('click', function () {{
    document.querySelectorAll('.tabs button').forEach(function (x) {{ x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); }});
    document.querySelectorAll('.ed').forEach(function (s) {{ s.hidden = s.id !== 'ed-' + b.dataset.ed; }});
  }});
}});
</script>
"""
open(out, 'w', encoding='utf-8').write(page); print('wrote', out, len(page))
