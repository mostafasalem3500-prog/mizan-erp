"""3.68: the depreciation engine against the textbook. The engine's own functions (apps/api/dist/services/assets.js — pure,
no server and no database) produce the schedules of 3,000 seeded assets: four methods × four starting conventions, lives
of whole years and odd months, with and without a residual value. The formulas below are written from the definitions,
independently of the engine, and every schedule is compared with them:
  · the months add up to the depreciable amount exactly — never a halala more or less;
  · depreciation starts in the month the convention names, and runs for the life (plus one month after a part month);
  · straight line: equal months, the last one takes the cents;
  · «by days»: the first month is its exact share of days, each later month the end of one asset month and the start of the next;
  · whole-year lives: every year of double declining balance, declining balance at a rate (with and without the switch to
    straight line) and sum of the years' digits equals the textbook year;
  · an accelerated method never charges more in a later year than in an earlier one."""
import sys, os, json, calendar, subprocess; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from decimal import Decimal as D, ROUND_HALF_UP
from collections import Counter
from lib import ok
import lib
ENGINE=os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','..','apps','api','dist','services','assets.js')
NODE=r"""
const A = require(process.argv[1]);
let s = 20261130; const rnd = () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
const pick = (a) => a[Math.floor(rnd() * a.length)];
const out = [];
for (let i = 0; i < 3000; i++) {
  const method = pick(['SL', 'DDB', 'SYD', 'DB']);
  const whole = rnd() < 0.6;
  const life = whole ? pick([2, 3, 4, 5, 7, 8, 10, 15, 20, 25, 40]) * 12 : 1 + Math.floor(rnd() * 130);
  const cost = Math.round((500 + rnd() * 900000) * 100) / 100;
  const salvage = rnd() < 0.4 ? 0 : Math.round(cost * rnd() * 0.3 * 100) / 100;
  const convention = pick(['FULL_MONTH', 'NEXT_MONTH', 'MID_MONTH', 'DAYS']);
  const y = 2019 + Math.floor(rnd() * 8), m = 1 + Math.floor(rnd() * 12), d = 1 + Math.floor(rnd() * 28);
  const acq = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  const dbRate = method === 'DB' ? pick([10, 12.5, 15, 20, 25, 33.33, 40]) : null;
  const switchToSl = rnd() < 0.7;
  const c = { acquisitionDate: acq, cost, salvage, life, method, dbRate, convention, switchToSl, accumulated: 0 };
  const { basis } = A.firstBasis(c);
  out.push({ c, basis, asset: A.assetMonths(basis), rows: A.schedule(basis) });
}
process.stdout.write(JSON.stringify(out));
"""
out=subprocess.run(['node','-e',NODE,os.path.abspath(ENGINE)],capture_output=True,text=True,env={**os.environ,'JWT_SECRET':os.environ.get('JWT_SECRET','ref')})
if out.returncode: print('✗ FAIL the engine could not be loaded: '+out.stderr[-300:]); sys.exit(1)
cases=json.loads(out.stdout)
bad = Counter(); seen = Counter(); examples = {}
def fail(k, c, msg):
    bad[k] += 1
    examples.setdefault(k, (c, msg))
q = lambda x: D(str(x)).quantize(D('0.01'), rounding=ROUND_HALF_UP)

def textbook_years(c):
    """Annual charges for a life of whole years, straight from the definitions."""
    N = c['life'] // 12; cost = D(str(c['cost'])); salv = D(str(c['salvage'])); dep = cost - salv
    m = c['method']; out = []
    if m == 'SL':
        return [dep / N] * N
    if m == 'SYD':
        syd = D(N * (N + 1)) / 2
        return [dep * (N - y) / syd for y in range(N)]
    rate = min(D(1), D(2) / N) if m == 'DDB' else min(D(1), D(str(c['dbRate'])) / 100)
    acc = D(0)
    for y in range(N):
        left = dep - acc
        a = (cost - acc) * rate
        if c['switchToSl']:
            a = max(a, left / (N - y))
        if y == N - 1: a = left          # the last year closes the asset at its salvage value
        a = max(D(0), min(a, left))
        out.append(a); acc += a
    return out

for k in cases:
    c, basis, L, rows = k['c'], k['basis'], k['asset'], k['rows']
    cost, salv = q(c['cost']), q(c['salvage']); dep = cost - salv
    amounts = [q(r['amount']) for r in rows]
    seen[c['method'] + '/' + c['convention']] += 1
    # 1. the whole depreciable amount, to the halala, and nothing more
    if sum(amounts) != dep: fail('total', c, f"sum {sum(amounts)} != {dep}")
    if any(a < 0 for a in amounts): fail('negative', c, 'a negative month')
    if amounts and amounts[-1] == 0 and dep > 0 and len(amounts) > 1 and c['method'] == 'SL': fail('empty-last', c, 'a zero last month')
    # 2. where it starts
    y, m, d = map(int, c['acquisitionDate'].split('-')); dim = calendar.monthrange(y, m)[1]
    nxt = f"{y + (m == 12)}-{(m % 12) + 1:02d}-01"; this = f"{y}-{m:02d}-01"
    conv = c['convention']
    want_start = nxt if conv == 'NEXT_MONTH' or (conv == 'MID_MONTH' and d > 15) else this
    if basis['start'] != want_start: fail('start', c, f"start {basis['start']} != {want_start}")
    part = conv == 'DAYS' and d > 1
    ff = D(dim - d + 1) / D(dim) if part else D(1)
    # 3. how long it runs: the life, plus one calendar month when the first is a part month
    if len(L) != c['life']: fail('life', c, f"asset months {len(L)} != {c['life']}")
    if len(rows) != c['life'] + (1 if part else 0): fail('calendar-months', c, f"{len(rows)} calendar months for life {c['life']}")
    # 4. period ends are consecutive month ends from the start
    sy, sm = int(basis['start'][:4]), int(basis['start'][5:7])
    for i, r in enumerate(rows):
        yy, mm = sy + (sm - 1 + i) // 12, (sm - 1 + i) % 12 + 1
        if r['periodEnd'] != f"{yy}-{mm:02d}-{calendar.monthrange(yy, mm)[1]:02d}": fail('period-end', c, f"row {i} {r['periodEnd']}"); break
    Lq = [q(x) for x in L]
    # 5. straight line: equal months, the last one takes the cents
    if c['method'] == 'SL':
        mth = q(dep / c['life'])
        if any(abs(a - mth) > D('0.01') for a in Lq[:-1]) or len(set(Lq[:-1])) > 1: fail('sl-equal', c, 'months not equal')
        if abs(Lq[-1] - mth) > D('0.01') * c['life']: fail('sl-last', c, f"last {Lq[-1]} vs {mth}")
    # 6. a part first month takes its share of days
    if part and Lq:
        if abs(amounts[0] - q(Lq[0] * ff)) > D('0.01'): fail('days-first', c, f"first {amounts[0]} vs {q(Lq[0] * ff)}")
        run = amounts[0]
        for i in range(1, len(Lq)):
            w = Lq[i - 1] * (1 - ff) + Lq[i] * ff; run += amounts[i]
            # the month in which the asset reaches its depreciable amount takes exactly what is left (the cents of the months before it)
            if run == dep and abs(amounts[i] - w) <= D('0.01') * (i + 1): continue
            if abs(amounts[i] - w) > D('0.02'): fail('days-middle', c, f"month {i} {amounts[i]} vs {w}"); break
    # 7. whole-year lives against the textbook, year by year of the asset's own life
    if c['life'] % 12 == 0:
        T = textbook_years(c); acc_t = D(0); acc_e = D(0)
        for yv in range(c['life'] // 12):
            e = sum(Lq[12 * yv: 12 * yv + 12]); acc_t += T[yv]; acc_e += e
            tol = (D('0.06') if c['method'] == 'SL' else D('0.02')) * (yv + 1) + D('0.01')
            if abs(e - T[yv]) > tol or abs(acc_e - acc_t) > tol:
                fail('textbook-' + c['method'], c, f"year {yv + 1}: engine {e} textbook {q(T[yv])}"); break
    # 8. accelerated methods never charge more in a later year than an earlier one
    if c['method'] in ('DDB', 'SYD') and c['life'] % 12 == 0 and (c['method'] == 'SYD' or c['switchToSl']):
        ys = [sum(Lq[12 * i: 12 * i + 12]) for i in range(c['life'] // 12)]
        if any(ys[i + 1] > ys[i] + D('0.02') for i in range(len(ys) - 1)): fail('rising-' + c['method'], c, str(ys))


names={'total':'the months of every asset add up to its depreciable amount, to the halala','negative':'no month is negative','empty-last':'straight line never ends on an empty month',
 'start':'depreciation starts in the month the convention names','life':'every asset has as many months as its life','calendar-months':'a part first month adds one calendar month, nothing else does',
 'period-end':'the months are consecutive month ends','sl-equal':'straight line: equal months','sl-last':'straight line: the last month takes only the cents',
 'days-first':'«by days»: the first month is its exact share of days','days-middle':'«by days»: each later month is the end of one asset month and the start of the next',
 'textbook-SL':'straight line equals the textbook, year by year','textbook-DDB':'double declining balance equals the textbook, year by year','textbook-SYD':'sum of the years\' digits equals the textbook, year by year','textbook-DB':'declining balance at a rate equals the textbook, year by year',
 'rising-DDB':'double declining balance never rises from one year to the next','rising-SYD':'sum of the years\' digits never rises from one year to the next'}
ok(len(cases)==3000 and len(seen)==16 and min(seen.values())>=150,f'{len(cases)} assets: four methods × four conventions, at least {min(seen.values())} of each')
for k2,label in names.items(): ok(not bad[k2], label+(f' — {bad[k2]} differ, e.g. {examples[k2][1]} {examples[k2][0]}' if bad[k2] else ''))
print('FAILS', lib.fails); sys.exit(1 if lib.fails else 0)
