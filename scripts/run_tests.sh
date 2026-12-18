#!/usr/bin/env bash
# 도리 보드 전체 점검 (v1.9.46)
#
#   bash scripts/run_tests.sh              # 전부(20~30분)
#   bash scripts/run_tests.sh word heart   # 이름에 word·heart가 들어간 묶음만
#
# 필요한 것
#   · python3 + quickjs   (pip install quickjs)   — 다른 파이썬은 PYTHON=/경로/python 으로
#   · node + playwright(크로미움)                  — tests/e2e/*_check.js
#   · 서버 SQL 점검(tests/test_sql_notes.py)은 로컬 PostgreSQL 주소 DORY_PG가 있을 때만 돈다.
#     예) DORY_PG='-h /var/tmp -p 5499 -U postgres' bash scripts/run_tests.sh sql
#
# 읽는 법
#   · 묶음마다 ok / FAIL 한 줄과 요약('N checks, M failure(s)')을 적는다.
#   · 종료 코드로 판정한다. 요약 줄 없이 중간에 멈춘 검사도 FAIL로 잡힌다
#     (v1.9.39~v1.9.43 동안 today_check가 조용히 멈춰 있던 일이 있었다).
#   · 화면 검사(e2e)는 컴퓨터가 바쁘면 가끔 흔들린다. 실패하면 한 번 더 돌려 보고,
#     그때 통과하면 'ok (다시 해서 통과)'로 적는다.
#   · 기록·스크린샷은 SHOT_DIR(없으면 임시 폴더)에 남는다.
#   · 실제 서버가 필요한 tests/e2e/*_e2e.js 는 여기서 돌리지 않는다.
set -u
cd "$(dirname "$0")/.."

PY=${PYTHON:-python3}
OUT=${SHOT_DIR:-$(mktemp -d "${TMPDIR:-/tmp}/dory-tests.XXXXXX")}
mkdir -p "$OUT"
FILTERS="$*"
TO=""
command -v timeout >/dev/null 2>&1 && TO="timeout 400"

if ! "$PY" -c 'import quickjs' >/dev/null 2>&1; then
  echo "quickjs가 없는 파이썬이에요: $PY  →  pip install quickjs  또는  PYTHON=/경로/python bash $0"
  exit 2
fi
if ! node -e "require('playwright')" >/dev/null 2>&1; then
  echo "node에서 playwright를 찾지 못했어요(화면 검사를 못 돌림)."
  exit 2
fi

PASS=0
FAILS=()
want() {
  [ -z "$FILTERS" ] && return 0
  local f
  for f in $FILTERS; do case "$1" in *"$f"*) return 0 ;; esac; done
  return 1
}
summary() { grep -aE '[0-9]+ checks|failure\(s\)' "$1" | tail -1; }

# run <이름> <다시 해 볼까 0|1> <명령...>
run() {
  local name=$1 retry=$2; shift 2
  want "$name" || return 0
  local log="$OUT/$name.log" start code secs note=""
  start=$(date +%s)
  "$@" >"$log" 2>&1; code=$?
  if [ $code -ne 0 ] && [ "$retry" = 1 ]; then
    "$@" >"$log.retry" 2>&1 && { code=0; note=" (다시 해서 통과)"; mv "$log.retry" "$log"; }
  fi
  secs=$(( $(date +%s) - start ))
  if [ $code -eq 0 ]; then
    PASS=$((PASS + 1))
    printf 'ok   %-26s %4ss  %s%s\n' "$name" "$secs" "$(summary "$log")" "$note"
  else
    FAILS+=("$name")
    printf 'FAIL %-26s %4ss  종료 코드 %s  %s\n' "$name" "$secs" "$code" "$(summary "$log")"
    grep -aE 'FAIL|Error|Traceback' "$log" | head -5 | sed 's/^/       /'
  fi
}

for t in test_core test_app check_static smoke; do
  run "$t" 0 "$PY" "tests/$t.py"
done
if [ -n "${DORY_PG:-}" ]; then
  run sql_notes 0 "$PY" tests/test_sql_notes.py
fi
run cleanup_photos_check 0 node tests/cleanup_photos_check.mjs
for f in tests/e2e/*_check.js; do
  n=$(basename "$f" .js)
  run "$n" 1 $TO node "$f" . "$OUT/$n"
done

echo
echo "통과 $PASS · 실패 ${#FAILS[@]}   (기록: $OUT)"
if [ ${#FAILS[@]} -gt 0 ]; then
  echo "실패: ${FAILS[*]}"
  exit 1
fi
