"""Associations edition (MIZAN_ASSOC=1), 3.73: keeping the donors — who continued, came new, came back or stopped, and
the year's change in donations split exactly by those groups. Made-up gifts across three years; every figure computed
by hand beside it. Run against a server started with MIZAN_ASSOC=1 MIZAN_CHARITY=1 (B=http://127.0.0.1:3300/api)."""
import sys, os, datetime; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import *
import lib
t = register('r373as'); c = lambda *a, **k: call(*a, tok=t, **k)
T = datetime.date.today(); d = lambda n: (T - datetime.timedelta(days=n)).isoformat()
c('/charity/settings', {'associationName': 'جمعية الوفاء التجريبية', 'licenseNo': '9911'}, m='PUT')
def donor(name, phone): return c('/charity/donors', {'name': name, 'phone': phone, 'donorType': 'INDIVIDUAL'})
def give(days_ago, amount, who=None, name=None):
    b = {'date': d(days_ago), 'amount': amount, 'source': 'CASH_DONATION', 'method': 'CASH'}
    if who: b['partnerId'] = who['id']
    else: b['payerName'] = name
    c('/charity/receipts', b)
# this year = the last 365 days; last year = the 365 before; older = before that
D1 = donor('متبرع زاد عطاؤه', '0551000001'); give(400, 1000, D1); give(100, 1500, D1)   # 1,000 → 1,500: up
D2 = donor('متبرع قل عطاؤه', '0551000002'); give(500, 2000, D2); give(50, 1000, D2)     # 2,000 → 1,000: down
D3 = donor('متبرع ثابت', '0551000003'); give(380, 500, D3); give(30, 520, D3)          # 500 → 520: within 10%, steady
D4 = donor('متبرع انقطع', '0551000004'); give(600, 3000, D4)                            # last year only: lapsed
D5 = donor('متبرع جديد', '0551000005'); give(20, 700, D5)                               # this year only: new
D6 = donor('متبرع عاد', '0551000006'); give(800, 400, D6); give(60, 600, D6)           # two years ago, then this year: came back
D7 = donor('متبرع قديم', '0551000007'); give(900, 900, D7)                              # older only: dormant
D8 = donor('متبرع متكرر', '0551000008'); [give(n, 100, D8) for n in (90, 60, 30)]       # new, three gifts: a pledge candidate
give(5, 300, name='أبو محمد')                                                            # a named payer with no donor card: new
give(10, 250, name='فاعل خير'); give(450, 100, name='فاعل خير')                          # anonymous: in the money, not in the counts
r = c('/charity/donor-retention'); Tt = r['totals']; Bb = r['bridge']
ok(Tt['curDonors'] == 7 and Tt['prevDonors'] == 4 and Tt['retained'] == 3 and Tt['new'] == 3 and Tt['recaptured'] == 1 and Tt['lapsed'] == 1 and Tt['dormant'] == 1,
   f"donors: this year 7 (3 continuing, 3 new, 1 back), last year 4, 1 stopped, 1 dormant — got {Tt}")
ok(Tt['retentionPct'] == 75, 'retention: 3 of last year’s 4 gave again = 75%')
# this year 1,500 + 1,000 + 520 + 700 + 600 + 300 + 300 + anonymous 250 = 5,170; last year 1,000 + 2,000 + 500 + 3,000 + anonymous 100 = 6,600
ok(near(Tt['curTotal'], 5170) and near(Tt['prevTotal'], 6600) and Tt['changePct'] == -21.7, f"donations 6,600 → 5,170 (−21.7%) — got {Tt['prevTotal']} → {Tt['curTotal']} ({Tt['changePct']})")
# the bridge: new 700 + 300 + 300 = 1,300; back 600; up (1,500 − 1,000) + (520 − 500) = 520; down −1,000; lost −3,000; anonymous +150
ok(near(Bb['fromNew'], 1300) and near(Bb['fromRecaptured'], 600) and near(Bb['upgrades'], 520) and near(Bb['downgrades'], -1000) and near(Bb['lost'], -3000) and near(Bb['anonymous'], 150),
   f"the change split by group: new 1,300, back 600, more 520, less −1,000, stopped −3,000, anonymous +150 — got {Bb}")
ok(near(Bb['previous'] + Bb['fromNew'] + Bb['fromRecaptured'] + Bb['upgrades'] + Bb['downgrades'] + Bb['lost'] + Bb['anonymous'], Bb['current']), '6,600 + 1,300 + 600 + 520 − 1,000 − 3,000 + 150 = 5,170 exactly')
ok(Tt['upgraded'] == 2 and Tt['downgraded'] == 1 and near(Tt['avgGift'], round(4920 / 7, 2)), 'two continuing donors gave more, one less; the average named donor gave 4,920 ÷ 7')
lp = r['lapsed']
ok(len(lp) == 1 and lp[0]['name'] == 'متبرع انقطع' and near(lp[0]['prev'], 3000) and lp[0]['phone'] and 'جمعية الوفاء التجريبية' in lp[0]['message'], 'the lapsed donor is listed with last year’s 3,000, a phone and a thank-you message naming the association')
seg = {x['name']: x for x in r['retained']}
ok(seg['متبرع زاد عطاؤه']['trend'] == 'UP' and seg['متبرع قل عطاؤه']['trend'] == 'DOWN' and seg['متبرع ثابت']['trend'] == 'SAME', 'trends: up, down, and steady within 10%')
ok([x['name'] for x in r['recaptured']] == ['متبرع عاد'] and [x['name'] for x in r['dormant']] == ['متبرع قديم'], 'the returning and the dormant donors in their lists')
ok(not any(x['name'] == 'فاعل خير' for k in ('new', 'retained', 'lapsed', 'recaptured', 'dormant') for x in r[k]) and near(Tt['anonymous']['current'], 250), 'anonymous gifts are in the totals but not listed as a donor')
ok([x['name'] for x in r['pledgeCandidates']] == ['متبرع متكرر'], 'three gifts this year with no recurring pledge: suggested for one')
c('/charity/sponsorships', {'sponsorId': D8['id'], 'kind': 'PLEDGE', 'amount': 100, 'frequency': 1, 'startDate': d(0)})
r = c('/charity/donor-retention')
ok(not r['pledgeCandidates'] and [x for x in r['new'] if x['name'] == 'متبرع متكرر'][0]['pledge'], 'with the pledge recorded he is no longer suggested')
try: c('/charity/donor-retention?asOf=2026-13-40'); ok(False, 'a wrong date')
except E as e: ok(str(e)[:3] == '400', 'a wrong date → refused')
print('FAILS', lib.fails); sys.exit(1 if lib.fails else 0)
