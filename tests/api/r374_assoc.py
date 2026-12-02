"""Associations edition, 3.74: giving by the Hijri (Umm al-Qura) calendar — Ramadan and Dhul-Hijjah compared year on
year, and the current Hijri month so far against the same days last year. Fixed dates with their Hijri equivalents;
the view is taken on 2 December 2026 (22 Jumada II 1448). Run against the 3300 server."""
import sys, os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import *
import lib
t = register('r374as'); c = lambda *a, **k: call(*a, tok=t, **k)
A = c('/charity/donors', {'name': 'متبرع رمضاني', 'phone': '0553000001', 'donorType': 'INDIVIDUAL'})
Bd = c('/charity/donors', {'name': 'متبرع ثان', 'phone': '0553000002', 'donorType': 'INDIVIDUAL'})
def give(date, amount, who=None, name=None, source='CASH_DONATION'):
    b = {'date': date, 'amount': amount, 'source': source, 'method': 'CASH'}
    if who: b['partnerId'] = who['id']
    else: b['payerName'] = name
    c('/charity/receipts', b)
give('2025-03-05', 5000, A); give('2025-03-20', 3000, name='فاعل خير', source='ZAKAT')          # Ramadan 1446 (5 and 20 Ramadan)
give('2026-02-20', 6000, A); give('2026-03-10', 4000, Bd); give('2026-03-18', 2000, A)          # Ramadan 1447 (3, 21, 29 Ramadan)
give('2026-05-20', 1500, Bd)                                                                    # 3 Dhul-Hijjah 1447
give('2026-01-10', 1000, A)                                                                     # 21 Rajab 1447
give('2025-12-01', 400, Bd)                                                                     # 10 Jumada II 1447 — last year's same month
give('2026-12-01', 700, A)                                                                      # 21 Jumada II 1448 — this month
r = c('/charity/hijri-seasons?asOf=2026-12-02')
ok(r['hijri']['y'] == 1448 and r['hijri']['m'] == 6 and r['hijri']['d'] == 22 and r['years'] == [1446, 1447, 1448], '2 December 2026 is 22 Jumada II 1448; three Hijri years compared')
ram = [s for s in r['seasons'] if s['key'] == 'RAMADAN'][0]; hj = [s for s in r['seasons'] if s['key'] == 'HAJJ'][0]
ok([y['total'] for y in ram['years']] == [8000, 12000, 0] and ram['years'][2]['status'] == 'AHEAD', 'Ramadan: 5,000 + 3,000 = 8,000 in 1446, 6,000 + 4,000 + 2,000 = 12,000 in 1447, 1448 still ahead')
ok(ram['changePct'] is None and ram['lastComplete'] == 1447 and ram['lastCompletePct'] == 50, 'the last complete Ramadan grew (12,000 − 8,000) ÷ 8,000 = 50% (this year’s is not counted as a fall)')
ok(ram['years'][1]['donors'] == 2 and ram['years'][1]['gifts'] == 3 and ram['years'][0]['sources'][0]['source'] == 'CASH_DONATION', 'Ramadan 1447: 3 gifts from 2 donors; in 1446 donations led zakat')
ok([y['total'] for y in hj['years']] == [0, 1500, 0], 'Dhul-Hijjah 1447: 1,500')
share = [x for x in r['ramadanShare'] if x['year'] == 1447][0]['pct']
# 1447 in all: Ramadan 12,000 + Dhul-Hijjah 1,500 + Rajab 1,000 + Jumada II 400 = 14,900 → 12,000 ÷ 14,900 = 80.5%
ok(share == 80.5, f'Ramadan’s share of 1447: 12,000 ÷ 14,900 = 80.5% — got {share}')
M = r['monthToDate']
ok(M['month'] == 6 and M['current']['total'] == 700 and M['lastYear']['total'] == 400 and M['changePct'] == 75, 'Jumada II to the 22nd: 700 against 400 on the same days last year = +75%')
mx = [m for m in r['matrix'] if m['month'] == 9][0]
ok([y['total'] for y in mx['years']] == [8000, 12000, 0] and mx['years'][2]['future'], 'the month grid: Ramadan row, 1448 not yet come')
try: c('/charity/hijri-seasons?asOf=2026-02-30'); ok(False, 'an impossible date')
except E as e: ok(str(e)[:3] == '400', 'an impossible date → refused')
print('FAILS', lib.fails); sys.exit(1 if lib.fails else 0)
