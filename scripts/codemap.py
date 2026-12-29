#!/usr/bin/env python3
"""도리 보드 코드 지도(CODEMAP.md)를 다시 만든다.

사용: 저장소 루트에서  python3 scripts/codemap.py
코드를 고친 뒤 실행하면 줄 번호가 새로 맞춰진다(표준 라이브러리만 사용).
"""
import os
import re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def read(path):
    with open(os.path.join(ROOT, path), encoding='utf-8') as f:
        return f.read().split('\n')


# 자주 하는 작업 → 먼저 볼 곳 (손으로 관리하는 부분)
QUICK = [
    ('사진 고르기·줄이기·HEIC 변환', 'app.js', '사진 1장 첨부 / HEIC 내장 … 썸네일', 'preparePhoto, drawPhoto, encodeBestPhoto, prepareHeic, convertHeicFast'),
    ('사진 업로드·썸네일·업로드 경고', 'app.js', '고화질 사진 → Supabase Storage', 'uploadPhoto, makeThumbData, thumbUrlOf, thumbImg, notePhotoUpload, renderSyncHealth'),
    ('채팅 화면 그리기', 'app.js', '쪽지 (카톡 대화창) / 채팅 말풍선 한 개', 'renderNotes, noteItemNode, appendNoteNode, paintNoteNode'),
    ('채팅 보내기·사진 쪽지·미리보기', 'app.js', '사진이 준비되기 전에 보낸 쪽지 / 사진 쪽지 미리보기 먼저 보내기', 'submitNote, startPendingSend, sendNotePreview, finishPendingSend, rtOnPeerNotePreview'),
    ('오래된 쪽지 보관함·이전 대화 불러오기', 'app.js', '오래된 쪽지 보관함', 'maybeArchiveNotes, loadOlderNotes, onChatScrollArchive'),
    ('서버와 동기화(저장·병합·충돌)', 'app.js', 'Supabase 동기화', 'syncNow, runSync, fullSync, pushRemote, upsertBoard, retryAfterConflict'),
    ('실시간(즉시 전달·접속 중·입력 중)', 'app.js', 'Supabase Realtime / 상대방 접속 중 표시', 'rtStart, rtBroadcast, rtOnBroadcast, rtOnPeerNote, rtQueuePush, rtOnVisible'),
    ('푸시 알림(구독·보내기)', 'app.js', '푸시 알림(Web Push) / 탭별 알림 분기', 'enablePush, postNotifyRoom, notifyReaction'),
    ('새 버전 자동 적용', 'app.js', '새 버전 감지 · 안전한 새로 고침', 'checkForSwUpdate, maybeFollowPeerVersion, onSwControllerChange'),
    ('설정 화면', 'app.js', '설정 화면 / 상태 배지', 'showSettings, renderSyncStatus, renderSettingsVersions'),
    ('보드 데이터 형식·병합 규칙', 'core.js', '(DOM 없음)', 'normalizeBoard, normItem, mergeBoards, archiveBefore, safePhoto'),
    ('서버 함수(사진 업로드·알림·예약 알림·정리)', 'supabase/functions/*/index.ts', '함수별 파일 하나', 'upload-photo, notify-room, send-due-reminders, cleanup-photos, push-photo'),
    ('글자·모서리·움직임 정한 값', 'styles.css', ':root(--r-*, --mo*)', 'scripts/css_scale.py --check'),
    ('글 쓰는 중 다시 그리기(키보드가 내려가지 않게)', 'app.js', '쓰던 칸은 떼지 않고 둘레만', 'fillAround, typingIn'),
    ('손가락을 따라오는 넘기기·끌어 내려 닫기', 'app.js', '손가락을 따라오는 넘기기 / 시트를 손잡이로 끌어 내려 닫기', 'SWIPE, swipeMove, swipePasses, lbRelease, recapRelease, bindSheetDrag'),
    ('올해 돌아보기 카드', 'app.js', '올해 돌아보기 (세는 규칙은 core.js recapStats)', 'openRecap, recapCount, recapRefresh, RECAP_CARDS'),
    ('DB 표·RPC 함수·예약', 'schema.sql', '번호 붙은 절', 'dory_upsert_board_if, dory_archive_notes, dory_due_reminders'),
    ('테스트 실행', 'tests/', '(1) core 로직 / (2) 앱 동작 / (3) 정적 점검 / (4) 스모크', 'test_core.py, test_app.py, check_static.py, smoke.py'),
]

SECTION_RE = re.compile(r'^  /\* ={5,}\s*(.*?)\s*={5,}')
FUNC_RE = re.compile(r'^  function ([A-Za-z0-9_$]+)\s*\(')


def app_sections():
    lines = read('app.js')
    marks = []
    for i, line in enumerate(lines, 1):
        m = SECTION_RE.match(line)
        if m:
            title = m.group(1).strip() or '(제목 없음)'
            marks.append((i, title))
    out = []
    for n, (start, title) in enumerate(marks):
        end = (marks[n + 1][0] - 1) if n + 1 < len(marks) else len(lines)
        funcs = []
        for j in range(start - 1, end):
            fm = FUNC_RE.match(lines[j])
            if fm:
                funcs.append(fm.group(1))
        out.append((start, end, title, funcs))
    first = marks[0][0] if marks else len(lines)
    return out, first, len(lines)


def core_exports():
    lines = read('core.js')
    funcs = []
    for i, line in enumerate(lines, 1):
        m = re.match(r'^  function ([A-Za-z0-9_$]+)\s*\(', line)
        if m:
            funcs.append((i, m.group(1)))
    return funcs, len(lines)


def schema_sections():
    lines = read('schema.sql')
    out = []
    for i, line in enumerate(lines, 1):
        m = re.match(r'^-- (\d+(?:-[a-z0-9]+)*\)\s.*?)\s*-*$', line)
        if m:
            out.append((i, m.group(1).rstrip('- ').strip()))
    return out


def fn_files():
    base = os.path.join(ROOT, 'supabase', 'functions')
    out = []
    if not os.path.isdir(base):
        return out
    for name in sorted(os.listdir(base)):
        p = os.path.join('supabase', 'functions', name, 'index.ts')
        if not os.path.exists(os.path.join(ROOT, p)):
            continue
        lines = read(p)
        ver = ''
        for line in lines:
            m = re.search(r"FN_VERSION = '([^']+)'", line)
            if m:
                ver = m.group(1)
                break
        out.append((p, len(lines), ver))
    return out


def main():
    secs, first, total = app_sections()
    core, core_total = core_exports()
    md = []
    md.append('# 도리 보드 코드 지도 (CODEMAP)')
    md.append('')
    md.append('> 이 파일은 `python3 scripts/codemap.py`로 자동 생성됩니다. 코드를 고친 뒤 다시 실행해 줄 번호를 맞춰 주세요.')
    md.append('> **AI에게 일을 시킬 때**: 먼저 이 파일을 읽고, 필요한 구역만 줄 번호로 읽게 하세요. `app.js`(약 1만 줄)를 통째로 읽지 않아도 됩니다.')
    md.append('')
    md.append('## 자주 하는 작업 → 먼저 볼 곳')
    md.append('')
    md.append('| 작업 | 파일 | 구역 | 주요 함수 |')
    md.append('|---|---|---|---|')
    for task, f, sec, fns in QUICK:
        md.append('| %s | `%s` | %s | %s |' % (task, f, sec, ', '.join('`%s`' % x.strip() for x in fns.split(','))))
    md.append('')
    md.append('## 파일 한눈에')
    md.append('')
    md.append('| 파일 | 줄 수 | 하는 일 |')
    md.append('|---|---|---|')
    md.append('| `index.html` | %d | 화면 뼈대(탭·설정·시트) |' % len(read('index.html')))
    md.append('| `styles.css` | %d | 디자인(모바일 우선·다크 모드) |' % len(read('styles.css')))
    md.append('| `core.js` | %d | DOM 없는 순수 로직: 데이터 정규화·병합·D-DAY·공유 링크 |' % core_total)
    md.append('| `app.js` | %d | 화면·이벤트·저장·동기화·실시간·푸시·사진 (아래 구역표) |' % total)
    md.append('| `sw.js` | %d | 서비스 워커: 오프라인 캐시·푸시 표시·알림 클릭 |' % len(read('sw.js')))
    md.append('| `schema.sql` | %d | Supabase 표·RPC 함수·예약 예시 (아래 절 목록) |' % len(read('schema.sql')))
    for p, n, ver in fn_files():
        md.append('| `%s` | %d | Edge Function%s |' % (p, n, (' · ' + ver) if ver else ''))
    md.append('| `README.md` | %d | 설치·설정 안내 |' % len(read('README.md')))
    if os.path.exists(os.path.join(ROOT, 'CLAUDE.md')):
        md.append('| `CLAUDE.md` | %d | AI 작업 규칙(Claude Code가 자동으로 읽음) |' % len(read('CLAUDE.md')))
    if os.path.exists(os.path.join(ROOT, 'CHANGELOG.md')):
        md.append('| `CHANGELOG.md` | %d | 버전별 변경 이력(필요할 때만 검색) |' % len(read('CHANGELOG.md')))
    md.append('')
    md.append('## 테스트 (tests/)')
    md.append('')
    md.append('준비: `pip install quickjs pillow` (quickjs는 JS를, pillow는 아이콘 검사에 씁니다). 저장소 루트에서 한 줄씩 실행하고, **넷 다 exit code가 0이면 통과**입니다.')
    md.append('')
    md.append('| 파일 | 무엇을 보나 |')
    md.append('|---|---|')
    md.append('| `tests/test_core.py` | core.js 순수 로직(D-Day·병합·사진 정책·반복·음력) |')
    md.append('| `tests/test_app.py` | app.js 동작(DOM 스텁 위에서 기능별로 눌러 봄) |')
    md.append('| `tests/check_static.py` | HTML·id·manifest·버전 표기·캐시·schema·서버 함수 일치 |')
    md.append('| `tests/smoke.py` | 앱을 한 번 띄워 핵심 흐름이 살아 있는지 |')
    md.append('| `tests/common.py`·`dom_shim.js`·`app_tests.js`·`heic_tests.js` | 위 스크립트가 함께 쓰는 도우미(저장소 루트 기준 상대 경로) |')
    md.append('')
    md.append('## app.js 구역표')
    md.append('')
    md.append('구역은 `/* ===== 제목 ===== */` 주석으로 나뉩니다. 제목으로 검색하거나 줄 범위로 읽으세요.')
    md.append('1~%d줄은 상수·상태 변수(버전 `APP_VERSION`, 저장 키 `LS_*`, 사진 설정 `PHOTO_*` 등)입니다.' % (first - 1))
    md.append('')
    md.append('| 줄 | 구역 | 함수 |')
    md.append('|---|---|---|')
    for start, end, title, funcs in secs:
        shown = ', '.join('`%s`' % f for f in funcs[:14])
        if len(funcs) > 14:
            shown += ' 외 %d개' % (len(funcs) - 14)
        md.append('| %d–%d | %s | %s |' % (start, end, title.replace('|', '/'), shown or '—'))
    md.append('')
    md.append('## core.js 함수 (줄)')
    md.append('')
    md.append(', '.join('`%s` %d' % (name, ln) for ln, name in core))
    md.append('')
    md.append('## schema.sql 절')
    md.append('')
    for ln, title in schema_sections():
        md.append('- %d줄: %s' % (ln, title))
    md.append('')
    with open(os.path.join(ROOT, 'CODEMAP.md'), 'w', encoding='utf-8') as f:
        f.write('\n'.join(md))
    print('CODEMAP.md: app.js 구역 %d개, core.js 함수 %d개' % (len(secs), len(core)))


if __name__ == '__main__':
    main()
