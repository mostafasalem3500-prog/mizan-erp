"""Associations edition (MIZAN_ASSOC=1), 3.72: a donor's recurring pledge (collected as a donation, restricted when its
project is) and the association's annual report built from a year of made-up figures — each figure computed by hand
beside it. Run against a server started with MIZAN_ASSOC=1 MIZAN_CHARITY=1 (B=http://127.0.0.1:3300/api)."""
import sys, os, json, datetime; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import *
import lib
def refused(code, fn, name):
    try: fn(); ok(False, name)
    except E as e: ok(str(code) in str(e)[:3], name + ' → ' + str(e)[:100])
t = register('r372as'); c = lambda *a, **k: call(*a, tok=t, **k)
T = datetime.date.today(); d = lambda n: (T - datetime.timedelta(days=n)).isoformat(); Y = T.year
first = lambda back: (T.replace(day=1) - datetime.timedelta(days=28 * back)).replace(day=1).isoformat()
c('/charity/settings', {'associationName': 'جمعية البر التجريبية', 'licenseNo': '7788', 'authority': 'المركز الوطني لتنمية القطاع غير الربحي'}, m='PUT')
def accs(): a = c('/accounts'); return {x['systemKey']: x for x in (a['rows'] if isinstance(a, dict) else a) if x.get('systemKey')}
A = accs()
def bal(): return {k: float(v['balance'] or 0) for k, v in accs().items()}
P = c('/charity/projects', {'name': 'سقيا الماء', 'code': 'P-WTR', 'restricted': True, 'target': 20000})
donor = c('/charity/donors', {'name': 'خالد المحسن', 'phone': '0551239876', 'donorType': 'INDIVIDUAL'})
ben = c('/charity/beneficiaries', {'name': 'أسرة رقم 7', 'phone': '0557778888'})

# ═════════ a recurring pledge ═════════
refused(400, lambda: c('/charity/sponsorships', {'sponsorId': donor['id'], 'beneficiaryId': ben['id'], 'kind': 'PLEDGE', 'amount': 500, 'frequency': 1, 'startDate': first(3)}), 'a pledge is not tied to a beneficiary')
pl = c('/charity/sponsorships', {'sponsorId': donor['id'], 'kind': 'PLEDGE', 'amount': 500, 'frequency': 1, 'startDate': first(3), 'projectId': P['id']})
row = [x for x in c('/charity/sponsorships') if x['id'] == pl['id']][0]
ok(row['kind'] == 'PLEDGE' and row['overdue'] >= 3 and not row.get('beneficiaryId'), f"a pledge of 500 a month from {first(3)}: {row['overdue']} instalments due and unpaid")
b0 = bal()
r = c(f"/charity/sponsorships/{pl['id']}/collect", {'count': 2, 'date': d(2), 'method': 'CASH'})
b1 = bal(); mv = {k: round(b1[k] - b0.get(k, 0), 2) for k in b1 if abs(b1[k] - b0.get(k, 0)) > 0.004}
# two months × 500 = 1,000 in cash; the project is restricted → restricted donations (not the sponsorships account)
sgn = 1 if mv.get('CASH', 0) > 0 else -1
ok({k: v * sgn for k, v in mv.items()} == {'CASH': 1000, 'DON_RESTRICTED': -1000}, 'collected 2 × 500 = 1,000: cash / restricted donations — a donation, not a sponsorship ' + json.dumps(mv, ensure_ascii=False))
row = [x for x in c('/charity/sponsorships') if x['id'] == pl['id']][0]
ok(row['paidCount'] == 2 and row['overdue'] == max(0, row['due'] - 2), 'the pledge shows two instalments paid')

# ═════════ a year of made-up figures for the annual report ═════════
c('/charity/receipts', {'date': d(40), 'payerName': 'فاعل خير', 'amount': 8000, 'source': 'CASH_DONATION', 'method': 'CASH'})
c('/charity/receipts', {'date': d(35), 'partnerId': donor['id'], 'amount': 5000, 'source': 'ZAKAT', 'method': 'TRANSFER', 'refNo': 'Z-1'})
c('/charity/receipts', {'date': d(30), 'payerName': 'مؤسسة العطاء', 'payerType': 'COMPANY', 'amount': 6000, 'source': 'CASH_DONATION', 'method': 'TRANSFER', 'refNo': 'P-1', 'projectId': P['id']})
c('/charity/disbursements', {'date': d(20), 'kind': 'CASH', 'partnerId': ben['id'], 'beneficiaryName': 'أسرة رقم 7', 'capacity': 'BENEFICIARY', 'amount': 1200, 'reason': 'خزان ماء', 'projectId': P['id'], 'payAccountId': A['CASH']['id']})
c('/charity/disbursements', {'date': d(18), 'kind': 'CASH', 'beneficiaryName': 'أسرة رقم 9', 'beneficiaryIdNo': '1099887766', 'capacity': 'BENEFICIARY', 'amount': 800, 'reason': 'إيجار', 'payAccountId': A['CASH']['id']})
rp = c(f'/charity/annual-report?year={Y}')
# revenue: 1,000 (pledge) + 8,000 + 5,000 + 6,000 = 20,000; project received 1,000 + 6,000 = 7,000 of 20,000 = 35%, spent 1,200 on one family
ok(near(rp['totals']['revenue'], 20000), f"revenue of the year 20,000 (pledge 1,000 + 8,000 + zakat 5,000 + 6,000) — got {rp['totals']['revenue']}")
pr = [x for x in rp['programs'] if x['code'] == 'P-WTR']
ok(pr and near(pr[0]['received'], 7000) and near(pr[0]['spent'], 1200) and pr[0]['achieved'] == 35 and pr[0]['people'] == 1 and pr[0]['restricted'], 'the water program: received 7,000 of its 20,000 target (35%), spent 1,200 on one family')
ok(rp['beneficiaries']['people'] == 2 and near(rp['beneficiaries']['amount'], 2000), 'two beneficiaries served, 1,200 + 800 = 2,000 in cash aid')
ok(rp['sponsorships']['pledges'] == 1 and near(rp['sponsorships']['pledgesCollected'], 1000) and rp['sponsorships']['active'] == 0, 'one recurring pledge, 1,000 collected from it; no sponsorships')
ok(any('جمعية عمومية' in x for x in rp['notes']), 'the report notes that no general assembly met this year')
# restricted: the program's 7,000 and the zakat 5,000 (zakat is restricted to its categories) − 1,200 spent on the program = 10,800
ok(near(rp['activities']['closing']['R'], 7000 + 5000 - 1200), f"restricted net assets at the end: 7,000 + zakat 5,000 − 1,200 spent on the program = 10,800 — got {rp['activities']['closing']['R']}")
ok(rp['association']['name'] == 'جمعية البر التجريبية' and rp['association']['license'] == '7788', "the association's name and licence head the report")
mt = c('/charity/meetings', {'kind': 'GA', 'title': 'الجمعية العمومية العادية', 'date': d(10), 'membersTotal': 20, 'attendees': [{'name': f'عضو {i}'} for i in range(12)], 'agenda': 'اعتماد القوائم المالية'})
rp = c(f'/charity/annual-report?year={Y}')
ok(any(m['kind'] == 'GA' and m['count'] == 1 for m in rp['governance']['meetings']) and not any('جمعية عمومية' in x for x in rp['notes']), 'with the general assembly recorded, the report counts it and the note goes')
refused(400, lambda: c('/charity/annual-report?year=1990'), 'a year out of range')
au = c('/charity/integration-audit'); ok(au.get('ok', True) is not False, 'the integration audit stays clean')
print('FAILS', lib.fails); sys.exit(1 if lib.fails else 0)
