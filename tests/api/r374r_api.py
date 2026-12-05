"""3.74.0 recipe entry: writing an ingredient in grams, millilitres or its pack, a recipe written for a whole pot
(portions), the recipe card, copying a recipe with a factor, entering many recipes from a sheet (all or nothing, with a
preview that saves nothing) and the impact of an ingredient's price on every dish that uses it — each figure by hand."""
import sys, os, time; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import *
import lib
EG = '3200' in B
t = register('r374r'); c = lambda *a, **k: call(*a, tok=t, **k)
d = time.strftime('%Y-%m-%d')
ADDR = {'street': 'طريق الملك فهد', 'buildingNo': '1234', 'district': 'العليا', 'city': 'الرياض', 'postalCode': '12211', 'phone': '0501234567'}
def refused(code, fn, name, has=None):
    try: fn(); ok(False, name)
    except E as e: ok(str(code) in str(e) and (has is None or has in str(e)), name + ' → refused' + ('' if has is None or has in str(e) else f' (got {e})'))
P = lambda name, sku, typ, **k: c('/products', {'name': name, 'sku': sku, 'type': typ, 'taxCode': 'S', 'salePrice': k.pop('salePrice', 0), **k})
flour = P('دقيق', 'RF', 'STOCK', purchasePrice=4, unit='كجم')
cheese = P('جبن', 'RC', 'STOCK', purchasePrice=30, unit='كجم')
oil = P('زيت', 'RO', 'STOCK', purchasePrice=10, unit='لتر', uoms=[{'name': 'جالون', 'factor': 4}])
sup = c('/partners', {'name': 'مورد المطبخ', 'isSupplier': True, 'kind': 'COMPANY', 'vatNumber': '300000000000003' if not EG else '200000001', **ADDR})
pi = c('/invoices', {'direction': 'PURCHASE', 'kind': 'INVOICE', 'date': d, 'partnerId': sup['id'], 'supplierRef': 'R-1', 'lines': [
    {'productId': flour['id'], 'qty': 100, 'unitPrice': 4, 'taxCode': 'S'}, {'productId': cheese['id'], 'qty': 20, 'unitPrice': 30, 'taxCode': 'S'}, {'productId': oil['id'], 'qty': 40, 'unitPrice': 10, 'taxCode': 'S'}]})
c(f"/invoices/{pi['id']}/post", {})
pizza = P('بيتزا', 'RPZ', 'SERVICE', salePrice=40)
kabsa = P('كبسة', 'RKB', 'SERVICE', salePrice=25)
# ── units ──
r = c(f"/products/{pizza['id']}/recipe", {'lines': [{'componentId': flour['id'], 'qty': 250, 'unit': 'جم'}, {'componentId': cheese['id'], 'qty': 100, 'unit': 'غرام'}]}, 'PUT')
ok(near(r['cost'], 4.0), f"250 g flour × 4/kg + 100 g cheese × 30/kg = 1 + 3 = 4.00 — got {r['cost']}")
g = c(f"/products/{pizza['id']}/recipe"); L = {x['name']: x for x in g['lines']}
ok(near(L['دقيق']['qty'], 0.25, 1e-6) and L['دقيق']['entryUnit'] == 'جم' and near(L['دقيق']['enteredQty'], 250), 'kept as written (250 جم) and stored in the item’s unit (0.25 كجم)')
ok({u['name'] for u in L['دقيق']['units']} >= {'كجم', 'جم'}, 'flour can be written in كجم or جم')
refused(400, lambda: c(f"/products/{pizza['id']}/recipe", {'lines': [{'componentId': cheese['id'], 'qty': 100, 'unit': 'مل'}]}, 'PUT'), 'cheese (kg) written in millilitres', 'لا تناسب')
ok(near(c(f"/products/{pizza['id']}/recipe")['cost'], 4.0), 'the refused save changed nothing')
# ── a pot of 20 portions, with a pack unit and the card ──
r = c(f"/products/{kabsa['id']}/recipe", {'portions': 20, 'lines': [{'componentId': flour['id'], 'qty': 5, 'unit': 'كجم'}, {'componentId': oil['id'], 'qty': 1, 'unit': 'جالون'}],
     'instructions': 'يُطبخ الأرز ثم يُضاف الزيت', 'prepMinutes': 45, 'targetCostPct': 30}, 'PUT')
g = c(f"/products/{kabsa['id']}/recipe"); L = {x['name']: x for x in g['lines']}
ok(near(g['cost'], 3.0), f"pot: 5 kg flour (20) + 1 gallon = 4 L oil (40) = 60 ÷ 20 portions = 3.00 a plate — got {g['cost']}")
ok(near(L['زيت']['qty'], 0.2, 1e-6) and L['زيت']['entryUnit'] == 'جالون' and near(L['زيت']['enteredQty'], 1) and any(u['name'] == 'جالون' and near(u['factor'], 4) for u in L['زيت']['units']),
   'oil written as 1 جالون for the pot, stored as 0.2 L a plate')
ok(g['card']['portions'] == 20 and g['card']['instructions'].startswith('يُطبخ') and g['card']['prepMinutes'] == 45 and near(g['card']['targetCostPct'], 30), 'the recipe card: 20 portions, method, 45 minutes, target 30%')
refused(400, lambda: c(f"/products/{kabsa['id']}/recipe", {'portions': 20, 'lines': [{'componentId': flour['id'], 'qty': 5}], 'targetCostPct': 120}, 'PUT'), 'a target food cost of 120%', 'المستهدفة')
# ── copy with a factor ──
small = P('كبسة صغيرة', 'RKS', 'SERVICE', salePrice=15)
c(f"/products/{small['id']}/recipe/copy", {'fromId': kabsa['id'], 'factor': 0.5})
g = c(f"/products/{small['id']}/recipe"); L = {x['name']: x for x in g['lines']}
ok(near(L['دقيق']['enteredQty'], 2.5) and near(L['زيت']['enteredQty'], 0.5) and g['card']['portions'] == 20 and near(g['cost'], 1.5) and g['card']['instructions'],
   'copied at ×0.5: 2.5 كجم and ½ جالون for 20 portions = 1.50 a plate, with the method')
refused(400, lambda: c(f"/products/{small['id']}/recipe/copy", {'fromId': flour['id'], 'factor': 1}), 'copying from an item with no recipe')
# ── from a sheet ──
shaw = P('شاورما', 'RSH', 'SERVICE', salePrice=12)
sauce = P('صوص ثوم', 'RSG', 'STOCK', purchasePrice=0, unit='كجم')
burger = P('برجر', 'RBG', 'SERVICE', salePrice=20)
good = [{'dish': 'RSH', 'component': 'دقيق', 'qty': 100, 'unit': 'جم'}, {'dish': 'RSH', 'component': 'صوص ثوم', 'qty': 50, 'unit': 'جم'},
        {'dish': 'صوص ثوم', 'component': 'RC', 'qty': 500, 'unit': 'جم', 'outputQty': 2}, {'dish': 'صوص ثوم', 'component': 'زيت', 'qty': 0.5, 'unit': 'لتر'}]
x = c('/recipes/import', {'rows': good + [{'dish': 'برجر', 'component': 'لحم غير موجود', 'qty': 1}]})
ok(not x['ok'] and [e['row'] for e in x['errors']] == [6] and 'لحم غير موجود' in x['errors'][0]['message'], 'an unknown ingredient: row 6 named, nothing saved')
ok(not c(f"/products/{shaw['id']}/recipe")['lines'], 'shawarma still has no recipe (all or nothing)')
x = c('/recipes/import', {'rows': [good[0], {'dish': 'صوص ثوم', 'component': 'RC', 'qty': 500, 'unit': 'جم'}]})
ok(not x['ok'] and 'ناتج' in x['errors'][0]['message'] and not c(f"/products/{shaw['id']}/recipe")['lines'], 'a prep without its batch output: refused before the dish beside it is saved')
x = c('/recipes/import', {'rows': good, 'dryRun': True})
ok(x['ok'] and x.get('dryRun') and len(x['saved']) == 2 and not c(f"/products/{shaw['id']}/recipe")['lines'], 'preview: two recipes checked and costed, none saved')
x = c('/recipes/import', {'rows': good})
ok(x['ok'] and len(x['saved']) == 2, 'saved: shawarma and garlic sauce')
gs = c(f"/products/{sauce['id']}/recipe")
ok(near(gs['outputQty'], 2) and near(gs['batchCost'], 20) and near(gs['cost'], 10), f"sauce: 500 g cheese (15) + 0.5 L oil (5) = 20 for 2 kg = 10 a kg — got {gs['batchCost']} / {gs['cost']}")
x = c('/recipes/import', {'rows': [{'dish': 'RPZ', 'component': 'RF', 'qty': 300, 'unit': 'جم'}, {'dish': 'RPZ', 'component': 'RC', 'qty': 0.1, 'unit': 'كجم'}]})
ok(x['ok'] and near(c(f"/products/{pizza['id']}/recipe")['cost'], 4.2), 'importing a dish again replaces its recipe: 1.2 + 3 = 4.20')
c(f"/products/{pizza['id']}/recipe", {'lines': [{'componentId': flour['id'], 'qty': 250, 'unit': 'جم'}, {'componentId': cheese['id'], 'qty': 100, 'unit': 'جم'}]}, 'PUT')
refused(400, lambda: c('/recipes/import', {'rows': []}), 'an empty sheet', 'فارغ')
# ── the price of cheese +10% ──
cu = c('/partners', {'name': 'عميل المطعم', 'isCustomer': True, 'kind': 'INDIVIDUAL', 'phone': '0501234560'})
si = c('/invoices', {'direction': 'SALE', 'kind': 'INVOICE', 'date': d, 'partnerId': cu['id'], 'lines': [{'productId': pizza['id'], 'qty': 10, 'unitPrice': 40, 'taxCode': 'S'}]})
c(f"/invoices/{si['id']}/post", {})
im = c(f"/recipes/impact?componentId={cheese['id']}&pct=10"); R = {x['name']: x for x in im['rows']}
ok(set(R) == {'بيتزا', 'شاورما', 'صوص ثوم'} and im['totals']['dishes'] == 2, f"cheese is in pizza, garlic sauce and (through the sauce) shawarma — got {sorted(R)}")
p = R['بيتزا']
ok(near(p['costNow'], 4) and near(p['costAfter'], 4.3) and p['sharePct'] == 75 and p['foodCostNow'] == 10 and p['foodCostAfter'] == 10.8, 'pizza: 4.00 → 4.30, cheese is 75% of its cost, food cost 10% → 10.8%')
ok(near(p['soldMonth'], 10) and near(p['monthImpact'], 3) and near(p['priceToKeepMargin'], 43), 'sold 10 this month → 3.00 more cost; 43 keeps the same food-cost share')
s = R['شاورما']
ok(near(s['costNow'], 0.9) and near(s['delta'], 0.0375, 1e-4) and s['sharePct'] == 41.7, 'shawarma: 0.40 flour + 0.05 kg sauce at 10 = 0.90; cheese reaches it through the sauce: +0.0375 (41.7%)')
ok(near(R['صوص ثوم']['costAfter'], 10.75) and near(im['totals']['monthImpact'], 3), 'the sauce 10 → 10.75 a kg; the month’s total impact 3.00 (only pizza sold)')
ok(near(im['component']['cost'], 30) and near(im['component']['costAfter'], 33), 'cheese 30 → 33 a kg')
refused(400, lambda: c(f"/recipes/impact?componentId={cheese['id']}&pct=-100"), 'a −100% change', 'نسبة')
# ── the reports centre and the dashboard ──
y = time.strftime('%Y'); RR = lambda k, extra='': c(f'/reports/run/{k}?from={y}-01-01&to={y}-12-31{extra}')
rc = {r['name']: r for r in RR('resto.recipe-cards')['rows']}
ok(near(rc['كبسة']['cost'], 3) and rc['كبسة']['portions'] == 20 and near(rc['كبسة']['foodCost'], 12) and near(rc['كبسة']['target'], 30) and near(rc['كبسة']['gap'], -18) and near(rc['كبسة']['priceForTarget'], 10),
   'recipe cards: kabsa 3.00 a plate of 25 = 12% food cost, 18 points under its 30% target; 10.00 would hit the target')
ok(set(rc) >= {'بيتزا', 'كبسة', 'كبسة صغيرة', 'شاورما'} and 'صوص ثوم' not in rc, 'every dish has a card; the prep does not')
iu = {r['name']: r for r in RR('resto.ingredient-use')['rows']}
ok(near(iu['دقيق']['qty'], 2.5) and near(iu['جبن']['qty'], 1) and near(iu['جبن']['value'], 30) and set(iu) == {'دقيق', 'جبن'}, 'theoretical use of 10 pizzas: 2.5 kg flour, 1 kg cheese (30.00)')
ok(iu['جبن']['coverDays'] is not None and iu['جبن']['onHand'] < 20, 'with what is left and how many days it lasts at this rate')
for k in ('sales.credit-score', 'sales.customers-due', 'sales.basket', 'purchases.supplier-scorecard'):
    x = RR(k); ok(isinstance(x['rows'], list) and x['columns'], f'{k} runs in the reports centre')
ok([r['name'] for r in RR('purchases.supplier-scorecard')['rows']] == ['مورد المطبخ'], 'the supplier scorecard report lists the kitchen supplier')
c(f"/products/{small['id']}/recipe", {'portions': 20, 'lines': [{'componentId': flour['id'], 'qty': 2.5, 'unit': 'كجم'}, {'componentId': oil['id'], 'qty': 0.5, 'unit': 'جالون'}], 'targetCostPct': 5}, 'PUT')
ins = {i['key']: i for i in c('/dashboard/insights')['items']}
ok('dishcost' in ins and 'كبسة صغيرة' in ins['dishcost']['text'] and ins['dishcost']['to'] == '/reports-center/resto.recipe-cards', 'dashboard: «كبسة صغيرة» costs 10% of its price against a 5% target → a note linking to the recipe cards')
# ── the shawarma example (sample data) now carries the new recipe entry ──
tx = register('r374rex'); cx = lambda *a, **k: call(*a, tok=tx, **k)
cx('/preps/example', {})
pr = {p['sku']: p for p in cx('/products?q=EX-')['rows']} if isinstance(cx('/products?q=EX-'), dict) else {p['sku']: p for p in cx('/products?q=EX-')}
ok('EX-KB' not in pr, 'the shawarma example alone stays as it was (the pot example is sample data only)')
sw = cx(f"/products/{pr['EX-SW']['id']}/recipe")
ok(sw['card']['targetCostPct'] == 25 and sw['card']['instructions'] and any(x['entryUnit'] == 'جم' for x in sw['lines']), 'sample sandwich written in grams with its card and a 25% target')
ok(any(r['name'].startswith('ساندوتش شاورما') for r in cx('/reports/run/resto.recipe-cards')['rows']), 'and it shows in the recipe-cards report')
try: dtok = call('/auth/login', {'email': 'demo@mizan-erp.sa', 'password': 'Demo@2026'})['token']
except E: dtok = None
if dtok:  # the sample-data account (servers started with DEMO_EMAIL)
    cd = lambda *a, **k: call(*a, tok=dtok, **k)
    dp = cd('/products?q=EX-KB'); dp = (dp['rows'] if isinstance(dp, dict) else dp)
    kb = cd(f"/products/{dp[0]['id']}/recipe"); KL = {x['name']: x for x in kb['lines']}
    # its cost moves with the sample data's average costs, so the structure is checked here; the arithmetic is checked above
    ok(kb['card']['portions'] == 20 and KL['أرز بسمتي (مثال)']['entryUnit'] == 'كيس 5 كجم' and near(KL['أرز بسمتي (مثال)']['enteredQty'], 1) and near(KL['أرز بسمتي (مثال)']['qty'], 0.25, 1e-6)
       and 4 < kb['cost'] < 8 and kb['card']['targetCostPct'] == 30, f"sample kabsa: a pot of 20 with its rice as one 5 kg bag (0.25 kg a plate) — {kb['cost']} a plate")
    rcd = {r['name']: r for r in cd('/reports/run/resto.recipe-cards')['rows']}
    ok(near(rcd['كبسة دجاج — قدر 20 حصة (مثال)']['cost'], kb['cost']), 'and the recipe-cards report shows the same cost')
ok(c('/reports/integrity')['ok'], 'books still tied after the recipe sale')
print('FAILS', lib.fails); sys.exit(1 if lib.fails else 0)
