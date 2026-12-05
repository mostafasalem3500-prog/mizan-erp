#!/bin/bash
# Screen tests (Playwright, Chromium) against the two local servers: Saudi edition on :3100, Egypt edition on :3200.
# Each suite prints one line per check (✓ / ✗ FAIL); the script exits non-zero if any check fails or a suite crashes.
cd "$(dirname "$0")"
bad=0; total=0
# UI_PART=main: the feature suites · wide: the demo edition and every screen on a phone and a desktop · all (default): both.
# The two halves run as two parallel jobs on GitHub, since together they outlast one job's time limit.
PART="${UI_PART:-all}"
WIDE=" demo_ui screens_ui "
run() { # edition, port, suite
  case "$WIDE" in *" $3 "*) [ "$PART" = main ] && return;; *) [ "$PART" = wide ] && return;; esac
  out=$(PORT="$2" timeout 1200 python3 "$3.py" 2>&1); ok=$(echo "$out" | grep -c '^✓'); f=$(echo "$out" | grep -c 'FAIL \|Traceback\|Error:')
  total=$((total + ok)); echo "$1 $3: $ok passed, $f failed"
  if [ "$f" != 0 ] || [ "$ok" = 0 ]; then bad=1; echo "$out" | grep -B1 -A8 'FAIL \|Traceback\|Error:' | tail -40; fi
}
run SA 3100 crawl
run EG 3200 crawl
run SA 3100 en_ui
run SA 3100 r330_ui
run SA 3100 r331_ui
run SA 3100 r332_ui
run EG 3200 r332_ui
run SA 3100 r337_ui
run EG 3200 r337_ui
run SA 3100 r338_ui
run EG 3200 r338_ui
run SA 3100 r339_ui
run EG 3200 r339_ui
run SA 3100 r340_ui
run EG 3200 r340_ui
run SA 3100 r341_ui
run EG 3200 r341_ui
run SA 3100 r342_ui
run EG 3200 r342_ui
run SA 3100 r343_ui
run EG 3200 r343_ui
run SA 3100 r344_ui
run EG 3200 r344_ui
run SA 3100 r345_ui
run EG 3200 r345_ui
run SA 3100 r346_ui
run EG 3200 r346_ui
run SA 3100 r347_ui
run EG 3200 r347_ui
run SA 3100 r348_ui
run EG 3200 r348_ui
run SA 3100 r349_ui
run EG 3200 r349_ui
run SA 3100 r350_ui
run EG 3200 r350_ui
run SA 3100 r351_ui
run EG 3200 r351_ui
run SA 3100 r352_ui
run EG 3200 r352_ui
run SA 3100 r353_ui
run EG 3200 r353_ui
run SA 3100 r354_ui
run EG 3200 r354_ui
run SA 3100 r355_ui
run EG 3200 r355_ui
run SA 3100 r356_ui
run EG 3200 r356_ui
run SA 3100 r357_ui
run EG 3200 r357_ui
run SA 3100 r358_ui
run EG 3200 r358_ui
run SA 3100 r359_ui
run EG 3200 r359_ui
run SA 3100 r360_ui
run EG 3200 r360_ui
run SA 3100 r361_ui
run EG 3200 r361_ui
run SA 3100 r362_ui
run EG 3200 r362_ui
run SA 3100 r363_ui
run EG 3200 r363_ui
run SA 3100 r363p_ui
run SA 3100 r364_ui
run SA 3100 r365_ui
run SA 3100 r366_ui
run SA 3100 r366b_ui
run SA 3100 r367_ui
run SA 3100 r368_ui
run SA 3100 r369_ui
run SA 3100 r370_ui
run SA 3100 r371_ui
run SA 3100 r372_ui
run SA 3100 r373_ui
run SA 3100 r374_ui
run SA 3100 r374r_ui
run SA 3100 demo_ui
run SA 3100 screens_ui
run EG 3200 r364_ui
run EG 3200 r365_ui
run EG 3200 r366_ui
run EG 3200 r366b_ui
run EG 3200 r367_ui
run EG 3200 r368_ui
run EG 3200 r369_ui
run EG 3200 r370_ui
run EG 3200 r371_ui
run EG 3200 r372_ui
run EG 3200 r373_ui
run EG 3200 r374_ui
run EG 3200 r374r_ui
run EG 3200 demo_ui
run EG 3200 screens_ui
echo "screen checks passed: $total"; exit $bad
