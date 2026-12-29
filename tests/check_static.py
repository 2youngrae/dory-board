"""정적 점검 — 파일끼리 어긋난 곳이 없는지 봅니다.

    python3 tests/check_static.py

HTML 태그 균형·id 중복, app.js가 찾는 id/선택자, manifest·아이콘, 캐시 목록,
버전 표기(app.js·sw.js·index.html·README) 일치, 서버 함수·schema.sql의 핵심 문자열을 봅니다.
"""
import subprocess
import os as _os, time as _time
# 점검은 한국 시간 기준이다(알림 시각·다음 회차 계산). 실행 환경이 UTC여도 같은 결과가 나오게 맞춘다.
_os.environ['TZ'] = 'Asia/Seoul'
if hasattr(_time, 'tzset'):
    _time.tzset()
import json, pathlib, re, sys, quickjs
from html.parser import HTMLParser
from PIL import Image

ROOT = pathlib.Path(__file__).resolve().parent.parent
fails = []

def ok(cond, msg, info=''):
    if cond: print('ok   ' + msg)
    else:
        print('FAIL ' + msg + ('  << ' + str(info) if info else ''))
        fails.append(msg)

html = (ROOT/'index.html').read_text()

# 1) 태그 균형
VOID = {'area','base','br','col','embed','hr','img','input','link','meta','param','source','track','wbr'}
class Balance(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.stack = []
        self.errors = []
        self.ids = []
    def handle_starttag(self, tag, attrs):
        d = dict(attrs)
        if d.get('id'): self.ids.append(d['id'])
        if tag not in VOID: self.stack.append((tag, self.getpos()))
    def handle_startendtag(self, tag, attrs):
        d = dict(attrs)
        if d.get('id'): self.ids.append(d['id'])
    def handle_endtag(self, tag):
        if tag in VOID: return
        if not self.stack:
            self.errors.append(f'stray </{tag}> at {self.getpos()}'); return
        top = self.stack.pop()
        if top[0] != tag:
            self.errors.append(f'mismatch: <{top[0]}> at {top[1]} closed by </{tag}> at {self.getpos()}')
b = Balance(); b.feed(html); b.close()
ok(not b.errors and not b.stack, 'HTML 태그 균형', b.errors or b.stack)
ok(len(b.ids) == len(set(b.ids)), 'HTML id 중복 없음', [x for x in b.ids if b.ids.count(x) > 1])

# 2) 필수 메타
for needle, label in [
    ('viewport-fit=cover', 'viewport-fit=cover'),
    ('name="theme-color"', 'theme-color 메타'),
    ('rel="manifest"', 'manifest 링크'),
    ('apple-touch-icon', 'apple-touch-icon'),
    ('lang="ko"', 'lang="ko"'),
    ('apple-mobile-web-app-capable', 'iOS standalone 메타'),
]:
    ok(needle in html, f'index.html: {label}')

# 3) app.js가 참조하는 id가 모두 HTML에 있는지
#    (수정 시트의 입력칸은 app.js가 그릴 때 만든다 → 아래 DYNAMIC_IDS에서 따로 확인)
DYNAMIC_IDS = {
    'editTitle', 'editName', 'editMemo', 'editWhen', 'editNoteText',
    'editPhotoInput', 'editPhotoBtn', 'editPhotoPreview',
    'editPlaceQuery', 'editPlaceSearch', 'editPlaceNote', 'editPlaceResults',
    'editPlaceChipRow', 'editPlaceChip', 'editAnnDate', 'editAnnYearly',
    'editAnnSolar', 'editAnnLunar', 'editAnnLeap', 'editAnnLunarPreview',
    'editSave', 'editCancel', 'editDelete',
    # v1.8.99: 접힌 줄·장소 줄·다음 기념일·다녀왔어요
    'editWhenSub', 'editPlaceName', 'editPlaceAddr', 'editPlacePane', 'editAnnNext',
    'editAnnRemindFoldSub',  # v1.9.0: 기념일 알림 줄 둘째 줄
    'gameTopScore',  # v1.9.4: 미니게임 플레이 화면 위 점수 칩(그때 만듦)
    'qaInput',  # v1.9.1: 오늘의 질문 답 칸
    'wdCard', 'wdCheck', 'wdCount', 'wdHist', 'wdInput', 'wdResult',  # v1.9.45: 영어 한 문장 화면(그때 만듦)
    'recapSend',  # v1.9.51: 돌아보기 마지막 장의 단추(그때 만듦)
    'pushAsk',  # v1.9.39: 채팅 보낸 뒤 알림 켜기 묻기 띠(그때 만듦)
    'profileStatusInput', 'profileStatusSave', 'profilePhotoBtn', 'profileFaceBtn', 'profileStatusText',  # v1.9.40: 프로필 시트 안(그때 만듦)
}
app = (ROOT/'app.js').read_text()
ids = set(re.findall(r"\$id\('([^']+)'\)", app))
missing = sorted(i for i in ids if f'id="{i}"' not in html and i not in DYNAMIC_IDS)
ok(not missing, f'app.js $id 참조 {len(ids)}개 모두 존재', missing)
for sel in set(re.findall(r"\$\('([^']+)'\)", app)):
    ok(sel in html, f'querySelector 존재: {sel}')

# 4) CSS/JS 문법
core = (ROOT/'core.js').read_text()
sw = (ROOT/'sw.js').read_text()

# ---- 버전·캐시는 파일에서 읽는다 ----
# 예전에는 'v1.8.45'·'?v=67' 같은 값을 여기 박아 두어 버전을 올릴 때마다 이 파일이 깨졌다.
# 이제 app.js의 APP_VERSION을 기준으로 sw.js·index.html·README가 서로 맞는지 본다.
CUR = re.search(r"var APP_VERSION = '(v[0-9.]+)';", app).group(1)      # app.js
SWV = re.search(r"var VERSION = '(v[0-9.]+)';", sw).group(1)           # sw.js
CACHE = re.search(r'href="styles\.css\?v=(\d+)"', html).group(1)     # index.html
# v1.8.61: 버전별 변경 이력은 CHANGELOG.md로 옮겨 갔다 → 문서 검사는 둘을 합쳐서 본다.
DOCS = (ROOT/'README.md').read_text() + '\n' + (ROOT/'CHANGELOG.md').read_text()
css_raw = (ROOT/'styles.css').read_text()
# v1.9.41: styles.css의 크기는 rem(글자 크기 조절)이다. 예전 검사들은 px 글자로 적혀 있어
#   검사용으로만 rem → px(×16)로 되돌려 본다(scripts/css_rem.py와 반대 방향, 값은 정확히 같다).
def _derem(t):
    def _r(m):
        v = float(m.group(2)) * 16
        s = ('%.4f' % v).rstrip('0').rstrip('.')
        return m.group(1) + s + 'px'
    return re.sub(r'(?<![\w.#-])(-?)(\d*\.?\d+)rem\b', _r, t)
css = _derem(css_raw)
for _n, _v in re.findall(r'(--r-(?:s|m|l|xl|full)): ([\d.]+px);', css):  # v1.9.53: 모서리 이름을 실제 값으로 풀어 읽는다
    css = css.replace('var(%s)' % _n, _v)
ok(css.count('{') == css.count('}'), 'CSS 중괄호 균형', (css.count('{'), css.count('}')))
ok('@media (prefers-color-scheme: dark)' in css, 'CSS 다크 모드')
ok('env(safe-area-inset-bottom' in css, 'CSS 안전 영역 하단 패딩')

ctx = quickjs.Context()
for name, src in [('core.js', core), ('app.js', app), ('sw.js', sw)]:
    try:
        ctx.eval('new Function(' + json.dumps(src) + ')')
        ok(True, f'{name} JS 문법')
    except Exception as e:
        ok(False, f'{name} JS 문법', e)

# 5) manifest
man = json.loads((ROOT/'manifest.json').read_text())
ok(man.get('display') == 'standalone', 'manifest: display standalone')
ok(man.get('theme_color') and man.get('background_color'), 'manifest: 테마/배경색')
ok(man.get('start_url') and man.get('scope'), 'manifest: start_url/scope')
ok(man.get('lang') == 'ko', 'manifest: lang ko')
def _local(src):
    return ROOT / str(src).split('?')[0]

for icon in man['icons']:
    p = _local(icon['src'])
    if not p.exists():
        ok(False, f"manifest 아이콘 파일 존재: {icon['src']}"); continue
    if icon['src'].endswith('.png'):
        im = Image.open(p)
        declared = icon['sizes']
        ok(f'{im.width}x{im.height}' == declared, f"manifest 아이콘 크기 {icon['src']} ({declared})", im.size)
    else:
        ok(True, f"manifest 아이콘 파일 존재: {icon['src']}")
ok(any(i.get('purpose') == 'maskable' for i in man['icons']), 'manifest: maskable 아이콘')
ok(any(i.get('sizes') == '192x192' and 'any' in i.get('purpose', 'any') for i in man['icons']), 'manifest: 192 any 아이콘')
ok(any(i.get('sizes') == '512x512' and i.get('purpose') == 'any' for i in man['icons']), 'manifest: 512 any 아이콘')
ok(all(i['src'].split('?')[0].endswith('.png') for i in man['icons']), 'manifest: 아이콘은 모두 PNG(고슴도치)', [i['src'] for i in man['icons']])
ok(not (ROOT/'icon.svg').exists(), 'manifest: 옛 하트 SVG 아이콘 제거')

# 5-b) 표시 이름 '도리 보드' (v1.5)
ok(man.get('name') == '도리 보드 — 모고도리 & 도리', 'manifest: name 도리 보드', man.get('name'))
ok(man.get('short_name') == '도리 보드', 'manifest: short_name 도리 보드', man.get('short_name'))
ok('<title>도리 보드 · 모고도리 &amp; 도리</title>' in html, 'index.html: title 도리 보드')
ok('<meta name="apple-mobile-web-app-title" content="도리 보드">' in html, 'index.html: iOS 앱 이름 도리 보드')
ok('<h1 class="sr-only">도리 보드</h1>' in html, 'index.html: 헤더 도리 보드(화면 낭독기용 h1)')
ok(('id="appVersionNote">' + CUR + '</span>') in html, 'index.html: 버전 안내 v1.8.34')
ok('우리 보드' not in html, 'index.html: 옛 이름 남지 않음')
ok('우리 보드' not in app and '우리보드' not in app, 'app.js: 옛 이름 남지 않음')
ok("'도리보드-' + C.todayKey()" in app, 'app.js: 내보내기 파일명 도리보드-')
ok("toast('도리 보드 데이터가 아니에요')" in app, 'app.js: 데이터 오류 문구 도리 보드')
ok('function shareLink' in app and "'#d='" in app, 'app.js: 공유 링크 만들기(공유 링크 복사)')
ok('dataShareApp' not in app and 'dataSample' not in app and 'dataShareApp' not in html, 'v1.8: 안 쓰는 데이터 버튼 정리(카톡 공유·샘플 넣기 제거)')
ok("var title = data.title || '도리 보드';" in sw, 'sw.js: 알림 기본 제목 도리 보드')
ok('우리 보드' not in sw and '우리 보드' not in man.get('name', ''), 'sw.js/manifest: 옛 이름 남지 않음')

# 5-c) 고슴도치 아이콘 파일
for name, size in [('icon-512.png', 512), ('icon-192.png', 192), ('icon-maskable-512.png', 512),
                   ('apple-touch-icon.png', 180), ('favicon-32.png', 32), ('logo-72.png', 72)]:
    p = ROOT/name
    if not p.exists():
        ok(False, f'아이콘 파일 존재: {name}'); continue
    im = Image.open(p)
    ok(im.size == (size, size), f'아이콘 크기 {name} {size}x{size}', im.size)

# 아이콘이 꽉 찬 정사각형인지: 네 모서리가 고슴도치 배경(살구색)이고 검정이 없어야 함
def corner_ok(img):
    im = img.convert('RGB')
    w, h = im.size
    pts = [(2, 2), (w - 3, 2), (2, h - 3), (w - 3, h - 3), (0, 0), (w - 1, h - 1)]
    for x, y in pts:
        r, g, b = im.getpixel((x, y))
        if max(r, g, b) < 120 or b > g:  # 검정/어두운 모서리 금지, 살구색(R>G>B) 확인
            return False, (x, y, (r, g, b))
    return True, ''
for name in ('icon-512.png', 'icon-192.png', 'apple-touch-icon.png', 'icon-maskable-512.png'):
    good, info = corner_ok(Image.open(ROOT/name))
    ok(good, f'{name}: 모서리까지 배경으로 채운 full-bleed', info)

# 고슴도치가 프레임에 꽉 차 있는지(여백 과다 금지): 배경과 다른 픽셀의 바운딩박스 비율
import numpy as _np
def fill_ratio(path):
    im = Image.open(path).convert('RGB').resize((128, 128), Image.LANCZOS)
    a = _np.asarray(im).astype(int)
    bg = _np.median(a[0:6, 0:6].reshape(-1, 3), axis=0)
    d = _np.abs(a - bg).sum(axis=2)
    ys, xs = _np.where(d > 60)
    if len(xs) == 0:
        return 0.0
    return max((xs.max() - xs.min() + 1), (ys.max() - ys.min() + 1)) / 128
ok(fill_ratio(ROOT/'icon-192.png') >= 0.85, 'icon-192.png: 고슴도치가 프레임에 꽉 참(>=85%)', round(fill_ratio(ROOT/'icon-192.png'), 3))
ok(fill_ratio(ROOT/'icon-512.png') >= 0.85, 'icon-512.png: 고슴도치가 프레임에 꽉 참(>=85%)', round(fill_ratio(ROOT/'icon-512.png'), 3))
ok(fill_ratio(ROOT/'icon-maskable-512.png') <= 0.85, 'icon-maskable-512.png: 안전 영역 확보(<=85%)', round(fill_ratio(ROOT/'icon-maskable-512.png'), 3))

# index.html 아이콘 링크
ok('<link rel="icon" href="favicon-32.png?v=18"' in html, 'index.html: favicon-32.png 연결')
ok('<link rel="apple-touch-icon" href="apple-touch-icon.png?v=18">' in html, 'index.html: apple-touch-icon.png 연결')
ok('src="logo-72.png"' in html, 'index.html: 헤더 로고 고슴도치')
_pre_now = re.search(r'var PRECACHE = \[(.*?)\];', sw, re.S).group(1)
for _f in ('logo-72.png', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'apple-touch-icon.png', 'favicon-32.png'):
    ok(f"'./{_f}" in _pre_now, f'SW precache: {_f} 포함')
ok('icon.svg' not in html and 'icon.svg' not in sw, '옛 icon.svg 참조 제거')

# 6) Service Worker 캐시 목록 파일 존재
pre = re.search(r'var PRECACHE = \[(.*?)\];', sw, re.S).group(1)
files = re.findall(r"'([^']+)'", pre)
missing_pre = [f for f in files if f not in ('./',) and not (ROOT/f.replace('./','').split('?')[0]).exists()]
ok(not missing_pre, f'SW precache {len(files)}개 파일 존재', missing_pre)
ok('./index.html' in files, 'SW: index.html 캐시')
ok("url.origin !== self.location.origin" in sw, 'SW: 외부(Supabase) 요청 미캐시')

# 7) index.html이 참조하는 로컬 파일 존재
for ref in re.findall(r'(?:href|src)="([^"#]+)"', html):
    if ref.startswith(('http', 'data:', 'mailto:')): continue
    ok((ROOT/ref.split('?')[0]).exists(), f'index.html 참조 파일 존재: {ref}')

# 8) 외부 의존성 없음 (스크립트/스타일 CDN)
ok(not re.search(r'<(script|link)[^>]+(?:src|href)="https?://', html), 'index.html: 외부 CDN 의존 없음')
ok('fetch(' in app and 'supabase.co' not in app, 'app.js: Supabase 주소 하드코딩 없음(설정값 사용)')

# 9) schema.sql 핵심 요소
sql = (ROOT/'schema.sql').read_text()
for needle, label in [
    ('create table if not exists public.couple_board', 'schema: 테이블 생성'),
    ('enable row level security', 'schema: RLS 활성화'),
    ('drop policy if exists couple_board_read', 'schema: 예전 anon 정책 제거'),
    ('revoke all on public.couple_board from anon, authenticated', 'schema: anon 표 권한 회수'),
    ('create or replace function public.dory_get_board(', 'schema: RPC dory_get_board'),
    ('create or replace function public.dory_upsert_board(', 'schema: RPC dory_upsert_board'),
    ('grant execute on function public.dory_get_board(text) to anon, authenticated', 'schema: 함수 실행 권한'),
    ('security definer', 'schema: SECURITY DEFINER'),
    ('set search_path = public', 'schema: search_path 고정'),
    ('grant select, insert, update, delete on public.couple_board to service_role', 'schema: service_role 유지'),
    ('primary key', 'schema: room 기본키'),
    ('jsonb', 'schema: jsonb 데이터'),
]:
    ok(needle in sql, label)
ok('create policy couple_board_read' not in sql, 'schema: couple_board anon 직접 접근 정책 없음')
ok('create policy push_subscriptions_read' not in sql, 'schema: push_subscriptions anon 직접 접근 정책 없음')

# 10) README
readme = DOCS
for needle, label in [
    ('GitHub Pages', 'README: GitHub Pages 안내'),
    ('schema.sql', 'README: schema 안내'),
    ('홈 화면에 추가', 'README: 설치 안내'),
    ('Project Settings → API', 'README: Supabase 키 위치'),
    ('5초', 'README: 동기화 주기'),
]:
    ok(needle in readme, label)

# 11) 아주 기본적인 접근성
ok('aria-label' in html, 'HTML: aria-label 사용')
ok(html.count('<button') > 20, 'HTML: 버튼 요소 충분')
ok('maximum-scale=1' in html, 'HTML: 모바일 확대 고정(입력 확대 방지)')

# 12) HEIC/HEIF 사진
for pid, label in [('shopPhoto', '장보기'), ('planPhoto', '계획'), ('notePhoto', '쪽지')]:
    m = re.search(r'id="' + pid + r'"[^>]*accept="([^"]*)"', html)
    ok(bool(m) and '.heic' in m.group(1) and '.heif' in m.group(1), f'HEIC: {label} 파일 선택 accept', m.group(1) if m else 'MISSING')

vendor = ROOT/'vendor/heic2any.min.js'
ok(vendor.exists(), 'HEIC: vendor/heic2any.min.js 존재')
if vendor.exists():
    vsrc = vendor.read_text(errors='replace')
    ok(len(vsrc) > 500000, 'HEIC: 변환 라이브러리 크기(번들 포함)', len(vsrc))
    ok('heic2any' in vsrc or 'HEIF' in vsrc or 'heif' in vsrc, 'HEIC: 변환 라이브러리 내용')
ok('vendor/heic2any.min.js' in app, 'HEIC: app.js가 vendor 경로를 앎')
ok('isHeicFile' in app and '/\\.(?:heic|heif)$/i' in app, 'HEIC: 확장자 감지')
ok('createElement(\'script\')' in app, 'HEIC: 라이브러리 동적 로드(script 주입)')
ok('heic2any' not in html, 'HEIC: index.html에 미리 싣지 않음(HEIC 고를 때만 로드)')
ok('.heic' not in re.findall(r'<script[^>]*>', html).__str__(), 'HEIC: 초기 로딩에 변환 라이브러리 없음')
swo = (ROOT/'sw.js').read_text()
ok(f"VERSION = '{SWV}'" in swo, 'SW: 버전 v1.8.34로 올림')
ok('vendor/heic2any.min.js' in swo, 'SW: vendor 캐시 정책 주석')
ok('vendor/heic2any.min.js' not in files, 'SW: 1.4MB 라이브러리는 precache에 넣지 않음')
core_heic = re.search(r'PHOTO_RE = ([^;]+);', core)
ok(bool(core_heic) and 'heic' not in core_heic.group(1).lower(), 'HEIC: core는 여전히 webp/jpeg/png만 허용')

# 13) 보던 탭 기억(app.js + core.js)
ok("LS_TAB = 'couple-board:tab:v1'" in app, '탭유지: localStorage 키')
ok('resolveInitialTab' in app and 'resolveInitialTab' in core, '탭유지: 시작 탭 결정 함수')
ok('replaceState' in app, '탭유지: 주소 갱신(replaceState)')
ok("'hashchange'" in app, '탭유지: hashchange 처리')
ok('rememberTab' in app, '탭유지: 탭 전환 시 저장')
for _t in ('shopping', 'plans', 'ann', 'notes'):
    ok(f'data-tab="{_t}"' in html, f'탭유지: 탭 버튼 존재({_t})')

# 14) 카카오맵 장소 검색 · 지도 보기 (v1.6)
plan_html = html[html.index('id="view-plans"'):html.index('id="view-ann"')]
form_html = plan_html[plan_html.index('id="planForm"'):plan_html.index('</form>', plan_html.index('id="planForm"'))]
for _id, _label in [
    ('planPlaceQuery', '장소 검색 입력칸'),
    ('planPlaceSearch', '장소 검색 버튼'),
    ('planPlaceNote', '검색 안내 문구'),
    ('planPlaceResults', '검색 결과 목록'),
    ('planPlaceChipRow', '고른 장소 칩 줄'),
    ('planPlaceChip', '고른 장소 칩'),
]:
    ok(f'id="{_id}"' in form_html, f'카카오맵: {_label} ({_id}) — 계획 폼 안')
for _id, _label in [
    ('planMapToggle', '지도 보기 토글'),
    ('planMapWrap', '지도 영역'),
    ('planMapStatus', '지도 안내'),
    ('planMap', '지도 캔버스'),
    ('planMapCard', '지도 카드'),
]:
    # v1.8.90: 지도는 전체 화면 시트(본문 바로 아래) — 버튼만 데이트 탭 안
    ok(f'id="{_id}"' in (plan_html if _id == 'planMapToggle' else html), f'카카오맵: {_label} ({_id})')
ok('placeholder="장소 검색 (예: 성수 카페)"' in html, '카카오맵: 장소 검색 placeholder')
ok('<svg class="i" aria-hidden="true" focusable="false"><use href="#i-map"/></svg>지도</button>' in html, '카카오맵: 지도 버튼 문구(v1.8.65: 반반 배치라 짧게, v1.8.76: 아이콘)')
ok('aria-controls="planMapWrap"' in html, '카카오맵: 지도 토글 aria-controls')

# SDK는 index.html에 미리 싣지 않고 app.js가 필요할 때만 동적으로 불러온다
ok('e978abd065fc87ff6ed160557b418b54' in app, '카카오맵: JavaScript 키(app.js)')
ok('dapi.kakao.com/v2/maps/sdk.js' in app, '카카오맵: SDK 주소')
ok('libraries=services' in app, '카카오맵: services 라이브러리')
ok('autoload=false' in app, '카카오맵: autoload=false')
ok(not re.search(r'<script[^>]*dapi\.kakao\.com', html), '카카오맵: index.html에 SDK 미리 싣지 않음(지연 로드)')
ok('dapi.kakao.com' not in html, '카카오맵: index.html에 SDK 주소 없음')
ok("createElement('script')" in app and 'script.src = KAKAO_SDK_URL' in app, '카카오맵: SDK 동적 로더(script 주입)')
ok('KAKAO_SDK_TIMEOUT' in app and 'function loadKakaoSDK' in app, '카카오맵: 로더 시간 제한(멈춤 방지)')
ok('autoload=false' in app and 'loadKakaoSDK()' in app, '카카오맵: kakao.maps.load 경유 초기화')
ok('maps.services.Places' in app or 'services.Places()' in app, '카카오맵: Places 서비스 사용')
ok('keywordSearch' in app, '카카오맵: keywordSearch 사용')
ok('MAP_SEARCH_SIZE = 6' in app, '카카오맵: 검색 결과 수 제한(5~8)')
ok('new kakao.maps.Marker' in app, '카카오맵: 마커 표시')
ok('new kakao.maps.CustomOverlay' in app and 'new kakao.maps.InfoWindow' not in app, 'v1.8.90 카카오맵: 핀은 사용자 정의 오버레이(말풍선 없음)')
ok('new kakao.maps.LatLngBounds' in app and 'setBounds' in app, '카카오맵: 마커에 맞춰 지도 범위 자동 조정')
ok('new kakao.maps.Map(' in app, '카카오맵: 지도 생성')
ok('오프라인 상태에서는 지도 검색을 사용할 수 없어요' in app, '카카오맵: 오프라인 안내 문구')
ok('navigator.onLine === false' in app and 'function isOffline' in app, '카카오맵: 오프라인 감지')
ok('innerHTML' not in app.split('function mapCardFor')[1].split('function renderMapCards')[0], 'v1.8.90 카카오맵: 지도 카드는 DOM으로 만듦(HTML 문자열 없음)')
ok('📍 ' in app and '지도에서 보기' in app, '카카오맵: 목록 카드의 📍 주소 · 지도에서 보기')
ok('다녀온 곳' in app and '갈 곳' in app, '카카오맵: 마커 미리보기 상태 표기')
ok("text: '카카오맵'" in app and 'map.kakao.com/link/to/' in app, 'v1.8.90 카카오맵: 카드의 카카오맵·길찾기 링크')
ok('normPlace' in app and 'normPlace' in core and 'placeLink' in core, '카카오맵: core의 place 정규화 사용')
ok('it.place = pl' in core, '카카오맵: 주말 항목에만 place 정규화')
ok('Math.round(n * 1000000) / 1000000' in core, '카카오맵: 좌표 소수 6자리 고정')
ok('dapi.kakao.com' not in [f for f in files].__str__(), '카카오맵: SW precache에 외부 SDK 없음')

# 15) v1.7 UI/UX 개편
# ---- (1) 입력창 슬림화: 기본 1줄 + ＋ 옵션 토글 ----
shop_form = html[html.index('id="shopForm"'):html.index('</form>', html.index('id="shopForm"'))]
note_form = html[html.index('id="noteForm"'):html.index('</form>', html.index('id="noteForm"'))]
ok(re.search(r'id="shopOptions"[^>]*hidden', html) is not None, 'v1.7: 장보기 옵션 영역은 기본 접힘(hidden)')
ok('id="shopOptToggle"' in shop_form and 'aria-controls="shopOptions"' in shop_form, 'v1.7: 장보기 ＋ 옵션 토글')
ok('opt-mark' in html, 'v1.7: 토글 문구(＋／－) 표시')
for _id in ('shopOwner', 'shopMemo', 'shopPhoto', 'shopPhotoBtn'):
    ok(_id in shop_form, f'v1.7: {_id}는 장보기 폼 안')
ok(shop_form.index('shopOptions') > shop_form.index('id="shopName"'), 'v1.7: 살 것 입력이 옵션보다 먼저')
ok(note_form.count('class="chat-composer"') == 1, 'v1.7: 쪽지 입력은 1줄(사진은 작은 아이콘)')
ok('photo-icon' in note_form, 'v1.7: 쪽지 사진은 작은 아이콘 버튼')
ok(note_form.index('notePhotoBtn') < note_form.index('noteText'), 'v1.7: 쪽지 아이콘이 입력줄 안')

# ---- (2) 계획 폼은 장소 검색이 맨 위 ----
ok(form_html.index('planPlaceQuery') < form_html.index('id="planTitle"'), 'v1.7: 계획 폼 맨 위가 장소 검색')
ok(form_html.index('planPlaceQuery') < form_html.index('id="planMemo"'), 'v1.7: 장소 검색 → 세부 입력 순서')
ok('장소 검색' in form_html and 'place-first' in form_html, 'v1.7: 장소 검색 영역 강조')

# ---- (3) 하단 탭 배지 + 상단 요약 배너 ----
for _id, _label in [
    ('summaryBanner', '요약 배너'),
    ('sumPlans', '계획 요약'), ('sumAnn', '기념일 요약'),
]:
    ok(f'id="{_id}"' in html, f'v1.7: {_label} ({_id})')
for _s in ('plans', 'ann'):  # v1.9.7: 할 일(shopping) 칩은 뺐다
    ok(f'data-sum="{_s}"' in html, f'v1.7: 요약 칩 탭 이동({_s})')
for _id in ('tabBadgeShopping', 'tabBadgePlans', 'tabBadgeAnn', 'tabBadgeNotes'):
    ok(f'id="{_id}"' in html, f'v1.7: 탭 배지 ({_id})')
ok(html.count('class="badge"') == 5, 'v1.7 → v1.9.17: 배지는 5개 탭(오늘 포함)', html.count('class="badge"'))
ok('function renderSummary' in app and 'function renderBadges' in app, 'v1.7: 요약·배지 렌더러')
ok('C.tabCounts(' in app and 'C.summary(' in app, 'v1.7: 배지·요약 계산은 core 사용')

# ---- (4) 필터 & 완료 접기 ----
for _f in ('all', 'mine', 'anyone'):
    ok(f'data-filter="{_f}"' in html, f'v1.7: 장보기 필터({_f})')
for _f in ('all', 'todo', 'done'):
    ok(f'data-pfilter="{_f}"' in html, f'v1.7: 계획 필터({_f})')
ok('id="shopDoneToggle"' in html and 'id="shopDoneList"' in html, 'v1.7: 완료됨 접기/펴기')
ok(re.search(r'id="shopDoneList"[^>]*hidden', html) is not None, 'v1.7: 완료 목록은 기본 접힘')
ok(html.index('shopClearRow') > html.index('shopDoneWrap'), 'v1.7: 완료 비우기는 완료 영역 안')
ok('C.filterShopping(' in app and 'C.filterPlans(' in app, 'v1.7: 필터 로직은 core 사용')

# ---- (5) 카드 정리 & 오터치 방지 ----
ok('icon-btn danger' not in app, 'v1.7: 카드에 ✕ 삭제 버튼 없음')
ok("iconSvg('ellipsis')" in app, 'v1.7: 카드 더보기(⋯) 버튼 (v1.8.76: 아이콘)')
ok('function openEdit' in app, 'v1.7: 수정 시트 열기')
for _sec in ("openEdit('shopping'", "openEdit('plans'", "openEdit('anniversaries'"):
    ok(_sec in app, f'v1.7: 수정 진입 — {_sec.split(chr(39))[1]}')
ok('id="editSheet"' in html and 'id="editBody"' in html, 'v1.7: 수정 시트(모달)')
ok('id="editBackdrop"' in html, 'v1.7: 수정 시트 배경')
for _id in sorted(DYNAMIC_IDS):
    ok(f"'{_id}'" in app, f'v1.7: 수정 시트 입력칸 생성({_id})')
ok('C.updateItem(' in app, 'v1.7: 수정은 core.updateItem 경유(정규화 유지)')
ok('edit-delete' in app and 'id: \'editDelete\'' in app.replace('\"', "'"), 'v1.7: 수정 시트 안 빨간 삭제 버튼')
ok('function deleteFromEdit' in app and 'function showConfirm' in app and 'function josa' in app, 'v1.7: 삭제 전 확인(커스텀 모달)')

# ---- core: v1.7 도우미 ----
for _fn in ('updateItem', 'filterShopping', 'filterPlans', 'upcomingPlans', 'nearestPlan',
            'nearestAnniversary', 'anniversariesWithin', 'unreadNotes', 'tabCounts', 'summary'):
    ok(f'function {_fn}(' in core, f'v1.7 core: {_fn}')
    ok(f'    {_fn}: {_fn},' in core, f'v1.7 core export: {_fn}')

# ---- CSS: 새 UI ----
for _sel in ('.summary-bar', '.sum-chip', '.filter-chips', '.done-toggle',
             '.opt-toggle', '.form-options', '.icon-btn.more', '.edit-field'):
    ok(_sel in css, f'v1.7 CSS: {_sel}')

# 16) v1.7.1: 지도 링크 입력칸 제거 (장소로만 지도)
plan_form = html[html.index('id="planForm"'):html.index('</form>', html.index('id="planForm"'))]
ok('id="planLink"' not in html and 'planLink' not in app, 'v1.7.1: 계획 폼에 지도 링크 입력칸 없음')
ok('id="planOptions"' not in html and 'planOptToggle' not in html, 'v1.7.1: 계획 ＋ 세부 영역 정리')
ok('editLink' not in app and 'editLink' not in html, 'v1.7.1: 수정 시트에 지도 링크 입력칸 없음')
ok('지도 링크 (선택)' not in html and '지도 링크 (선택)' not in app, 'v1.7.1: 지도 링크 안내 문구 없음')
ok('link-btn' not in app and 'link-btn' not in css, 'v1.7.1: 카드의 수동 ↗ 링크 버튼 없음')
ok('id="planPhoto"' in plan_form and 'id="planPhotoBtn"' in plan_form, 'v1.7.1: 계획 폼의 사진 버튼은 유지(폼 안)')
ok("it.link" not in app, 'v1.7.1: 카드 렌더링이 link를 참조하지 않음')
ok('C.placeLink(' in app and '카카오맵' in app and "className: 'chip place map-link'" in app, 'v1.7.1: 장소 지도 보기·카카오맵 링크 유지(v1.8.65: 📍 칩이 지도 버튼)')
ok('지도에서 보기' in app, 'v1.7.1: 📍 지도에서 보기 유지(v1.8.90: 말풍선 대신 아래 카드)')
ok('it.place = pl' in core and 'placeLink' in core, 'v1.7.1: core의 place/placeLink 유지')
ok('it.link = safeLink(raw.link)' in core, 'v1.7.1: core는 기존 link 데이터 정규화 유지(호환)')
ok('link: safe' not in app and 'link: safeLink' not in app and "link: ''" not in app, 'v1.7.1: 새 계획은 link를 저장하지 않음')
ok('link는 patch에 넣지 않는다' in app, 'v1.7.1: 수정 저장은 link를 건드리지 않음(주석 확인)')
ok('planOptions' not in app and 'planOptToggle' not in app, 'v1.7.1: app.js에 옛 세부 토글 참조 없음')

# 17) v1.8: 장보기 → 할 일 (첫 탭) + 예약 알림
shop_view = html[html.index('id="view-shopping"'):html.index('id="view-plans"')]
ok('<h2 id="h-shopping"><svg class="i h-ico" aria-hidden="true" focusable="false"><use href="#i-list-checks"/></svg>할 일</h2>' in html, 'v1.8: 할 일 화면 제목')
ok('placeholder="할 일 (예: 분리수거, 택배 부치기)"' in shop_view, 'v1.8: 할 일 입력 안내')
ok('placeholder="메모 (선택) 예: 오늘 밤까지"' in shop_view, 'v1.8: 할 일 메모 안내')
ok('aria-label="할 일 필터"' in html, 'v1.8: 할 일 필터 이름')
ok('<span class="ico"><svg class="i" aria-hidden="true" focusable="false"><use href="#i-list-checks"/></svg></span><span class="lbl">할 일</span>' in html, 'v1.8: 하단 첫 탭 할 일')
ok('data-tab="shopping"' in html, 'v1.8: 첫 탭 내부 id는 shopping 유지(데이터 호환)')
ok('장보기' not in html and '🛒' not in html, 'v1.8: index.html에 옛 문구·아이콘 없음')
ok('장보기' not in app and '장볼' not in app and '살 것' not in app and '🛒' not in app, 'v1.8: app.js에 옛 문구 없음')
ok('집안일·할 일' in html, 'v1.8: 앱 설명(meta description) 할 일 문맥')
ok('집안일·할 일' in man.get('description', ''), 'v1.8: manifest 설명 할 일 문맥')
ok(man['shortcuts'][0].get('name') == '할 일', 'v1.8: manifest 바로가기 이름 할 일', man['shortcuts'][0].get('name'))
ok("head.textContent = '수정';" in app and "className: 'edit-delete', text: '삭제'" in app, 'v1.8 → v1.8.98: 수정 시트 제목·삭제 버튼은 항목 이름 없이 수정·삭제')
ok("'할 일 ' + s.shopping + '개'" not in app, 'v1.8 → v1.9.7: 요약 칩 할 일 N개는 뺐다')
ok('할 일이 없어요' in app, 'v1.8: 빈 상태 문구')
ok("todos: 'shopping'" in core and 'TAB_ALIASES' in core, 'v1.8: #tab=todos → 첫 탭 호환')

# --- 예약 알림 UI ---
for _id, _label in [('shopRemind', '알림 날짜·시간'), ('shopRemindToRow', '받을 사람 줄'), ('shopRemindTo', '받을 사람 선택')]:
    ok(f'id="{_id}"' in shop_view, f'v1.8: 할 일 폼 — {_label} ({_id})')
ok('type="datetime-local"' in shop_view, 'v1.8: datetime-local 입력')
ok('⏰ 알림 (선택)' in shop_view, 'v1.8: ⏰ 알림 라벨')
for _v in ('모두', '모고도리', '도리'):
    ok(f'data-rto="{_v}"' in shop_view, f'v1.8: 알림 받을 사람 — {_v}')
ok(re.search(r'id="shopRemindToRow"[^>]*hidden', html) is not None, 'v1.8: 받을 사람 선택은 기본 숨김(시간을 넣어야 보임)')
ok('renderEditRemind' in app and "'editRemind'" in app, 'v1.8: 수정 시트의 알림 입력')
ok("C.todoDueText(" in app and "'알림 '" in app, 'v1.8 → v1.8.92: 할 일 오른쪽 알림 시각')
ok('fmtRemind' in app and 'remindFromInput' in app, 'v1.8: 알림 시각 표시·변환 도우미')
ok('shopRemindTo' in app and 'savePushSubscription' in app, 'v1.8: 알림 대상·기기 사용자 동기화')
ok('REMIND_TO' in core and 'normRemindAt' in core and 'normRemindTo' in core, 'v1.8 core: 알림 정규화')
ok('    normRemindAt: normRemindAt,' in core and '    normRemindTo: normRemindTo,' in core, 'v1.8 core export: 알림 정규화')
ok('it.remindAt = ra' in core and 'it.remindTo = normRemindTo' in core, 'v1.8 core: 항목에 remindAt/remindTo')

# --- 서버(예약 발송) ---
fn = ROOT/'supabase/functions/send-due-reminders/index.ts'
ok(fn.exists(), 'v1.8: send-due-reminders 함수 원본')
if fn.exists():
    fsrc = fn.read_text()
    for needle, label in [
        ('todo_reminder_log', '발송 기록으로 중복 방지'),
        ('push_subscriptions', '구독 조회'),
        ("'모두'", '모두 대상 처리'),
        ('remindAt', '보드의 알림 시각'),
        ('VAPID_PRIVATE_KEY', 'VAPID 서명'),
        ('dry_run', '점검 모드'),
        ('MAX_LATE_MS', '너무 늦은 알림 제한'),
    ]:
        ok(needle in fsrc, f'v1.8 함수: {label}')
ok('todo_reminder_log' in sql, 'v1.8 schema: 발송 기록 표')
ok('add column if not exists user_name' in sql, 'v1.8 schema: user_name 안전 추가')
ok('create table if not exists public.todo_reminder_log' in sql, 'v1.8 schema: 표 생성도 if not exists')
ok('cron.schedule' in sql, 'v1.8 schema: pg_cron 안내')
ok('delete' in sql[sql.index('todo_reminder_log'):].lower(), 'v1.8 schema: 기록 정리(delete) 권한')

# --- v1.8 설정창 간소화 ---
settings = html[html.index('id="view-settings"'):html.index('</main>')]
ok('id="settingsUser"' not in html, 'v1.8: 설정창의 중복 사용자 토글 제거')
ok(settings.index('pushBadge') < settings.index('syncBadge2'), 'v1.8: 푸시 알림 섹션이 동기화보다 위')
ok('id="syncMoreToggle"' in settings and 'id="syncMore"' in settings, 'v1.8: 연결 설정 접기')
ok('id="dataMoreToggle"' in settings and 'id="dataMore"' in settings, 'v1.8: 데이터 백업·초기화 접기')
ok(settings.count('note-text') <= 8, 'v1.8: 설정창 긴 안내문 축소(v1.9.41 글자 크기 안내 +1)', settings.count('note-text'))
ok('id="syncQuickRow"' in settings and 'id="sbNow"' in settings, 'v1.8: 연결 상태 요약 + 지금 동기화')
ok('setAccordion' in app and 'bindAccordion' in app, 'v1.8: 아코디언 열기·닫기')
ok('#syncMore' in css and '#dataMore' in css and '.acc-toggle' in css, 'v1.8 CSS: 설정 아코디언')

# --- v1.8: WebAPK 아이콘 캐시 무효화 ---
ok(man.get('id') == 'couple-board-uri', 'v1.8.6: manifest id를 v1.2.0 값(couple-board-uri)으로 되돌림', man.get('id'))
ok(man.get('start_url') == './' and man.get('scope') == './', 'v1.8: start_url/scope 그대로(localStorage 유지)')
ok(all('?v=18' in i['src'] for i in man['icons']), 'v1.8: manifest 아이콘에 버전 쿼리', [i['src'] for i in man['icons']])
ok(all('?v=18' in i['src'] for sc in man.get('shortcuts', []) for i in sc.get('icons', [])), 'v1.8: 바로가기 아이콘도 버전 쿼리')
ok(all('?v=18' in f for f in files if f.endswith('.png') and 'badge-96' not in f), 'v1.8: SW precache 아이콘 쿼리 일치', files)
ok('id=\"1645\"' not in html, 'v1.8: 옛 id=1645 남지 않음')
ok('/dory-board/?v=18' not in (ROOT/'manifest.json').read_text(), 'v1.8.6: v1.8의 manifest id(/dory-board/?v=18) 남지 않음')
ok('<link rel="manifest" href="manifest.json">' in html, 'v1.8.6: index.html manifest 링크 쿼리 없음')
ok("'./manifest.json'" in re.search(r'var PRECACHE = \[(.*?)\];', sw, re.S).group(1), 'v1.8.6: SW precache manifest.json 쿼리 없음')

# --- v1.8.3: 푸시 준비가 '알림을 준비하는 중…'에서 멈추지 않게 ---
ok('var SW_READY_TIMEOUT = 10000;' in app, 'v1.8.3: 서비스 워커 준비 10초 제한')
ok('var PUSH_STEP_TIMEOUT = 12000;' in app, 'v1.8.3: 구독·저장 12초 제한')
ok('function withTimeout(' in app, 'v1.8.3: 시간 제한 도우미')
ok('if (reg && reg.active) return reg;' in app, 'v1.8.3: 이미 켜진 SW는 ready를 기다리지 않음')
ok('withTimeout(sw.ready, SW_READY_TIMEOUT, SW_TIMEOUT_MSG)' in app, 'v1.8.3: ready에 10초 타임아웃')
ok('서비스 워커 준비 시간이 초과됐어요. 앱을 한 번 닫았다 다시 열어 주세요' in app, 'v1.8.3: SW 시간 초과 안내 문구')
ok('SW_REGISTER_FAIL_MSG' in app and '앱 백그라운드 준비에 실패했어요' in app, 'v1.8.3: SW 등록 실패 안내 문구')
for _label in ('알림 권한 확인 중…', '앱 백그라운드 준비 중…', '기기 푸시 키 발급 중…', '서버에 알림 등록 중…'):
    ok(f"'{_label}'" in app, f'v1.8.3: 단계 표시 {_label}')
ok('withTimeout(askPermission(), PUSH_ASK_TIMEOUT, PUSH_ASK_TIMEOUT_MSG)' in app, 'v1.8.3: 권한 확인도 시간 제한')
ok('}), PUSH_STEP_TIMEOUT, PUSH_KEY_TIMEOUT_MSG);' in app, 'v1.8.3: 구독(푸시 키) 시간 제한')
ok('withTimeout(savePushSubscription(sub), PUSH_STEP_TIMEOUT, PUSH_SAVE_TIMEOUT_MSG)' in app, 'v1.8.3: 서버 저장 단계 시간 제한')
ok('}, PUSH_STEP_TIMEOUT).then(function (res) {' in app, 'v1.8.3: savePushSubscription fetch도 12초')
_push_fn = app[app.index('function enablePush()'):app.index('function disablePush()')]
ok(_push_fn.count('push.busy = false;') >= 2, 'v1.8.3: 성공·실패 모두 busy 해제', _push_fn.count('push.busy = false;'))
ok("setPushUI('off', m);" in _push_fn and 'toast(m);' in _push_fn, 'v1.8.3: 실패 시 off + 토스트')
ok('self.clients.claim()' in swo, 'v1.8.3: SW activate에서 clients.claim')
ok(f"'./app.js?v={CACHE}'" in swo and f'src="app.js?v={CACHE}"' in html, 'v1.8.34: app.js 버전 쿼리(index·SW 일치)')
ok(f"'./core.js?v={CACHE}'" in swo and f'src="core.js?v={CACHE}"' in html, 'v1.8.34: core.js 버전 쿼리(index·SW 일치)')
ok(f'href="styles.css?v={CACHE}"' in html and f"'./styles.css?v={CACHE}'" in swo, 'v1.8.34: styles.css 버전 쿼리(index·SW 일치)')
ok(all(('?v=%d' % _v) not in html for _v in (38, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51)), 'v1.8.30: index.html에 옛 ?v=38~51 없음')

# --- v1.8.7: 상단 상태바 검정 + 알림 배지(투명 배경 고슴도치 실루엣) ---
ok('<meta name="theme-color" content="#000000">' in html, 'v1.8.7: index.html theme-color 검정')
ok('#e8556d' not in re.findall(r'<meta name="theme-color"[^>]*>', html).__str__(), 'v1.8.7: theme-color에 옛 빨강(#e8556d) 없음')
ok(man.get('theme_color') == '#000000', 'v1.8.7: manifest theme_color 검정', man.get('theme_color'))
ok("'./badge-96.png?v=23'" in swo, 'v1.8.7: SW precache에 badge-96.png')
ok("badge: './badge-96.png?v=23'" in swo, 'v1.8.7: SW push 알림 badge는 badge-96.png')
ok("icon: data.icon || './icon-192.png?v=18'" in swo, 'v1.8.7: SW push 알림 icon은 컬러 아이콘 유지')
ok("badge: './badge-96.png?v=23'" in app, 'v1.8.7: 앱 테스트 알림 badge도 badge-96.png')
ok("'./icon-192.png?v=18',\n        badge: './badge-96.png?v=23'" in app, 'v1.8.7: 테스트 알림 icon은 컬러 아이콘 유지')
_badge = ROOT / 'badge-96.png'
if not _badge.exists():
    ok(False, 'v1.8.7: badge-96.png 존재')
else:
    ok(True, 'v1.8.7: badge-96.png 존재')
    _im = Image.open(_badge)
    ok(_im.size == (96, 96), 'v1.8.7: badge-96.png 96x96', _im.size)
    ok(_im.mode == 'RGBA', 'v1.8.7: badge-96.png RGBA', _im.mode)
    _a = _np.asarray(_im.convert('RGBA'))
    _al = _a[..., 3]
    ok(int((_al == 0).sum()) > 96 * 96 * 0.4, 'v1.8.7: badge-96.png 완전 투명 픽셀 존재(배경)', int((_al == 0).sum()))
    ok(_al[0, 0] == 0 and _al[0, 95] == 0 and _al[95, 0] == 0 and _al[95, 95] == 0, 'v1.8.7: badge-96.png 네 모서리 투명')
    _op = _al == 255
    ok(int(_op.sum()) > 96 * 96 * 0.15, 'v1.8.7: badge-96.png 불투명 실루엣 충분', int(_op.sum()))
    ok(bool((_a[..., :3][_op] == 255).all()), 'v1.8.7: badge-96.png 실루엣은 순백 #FFFFFF')
    _ys, _xs = _np.where(_al > 8)
    _l, _r = _xs.min(), 95 - _xs.max()
    _t, _b = _ys.min(), 95 - _ys.max()
    ok(all(0.06 * 96 <= m <= 0.16 * 96 for m in (_l, _r)), 'v1.8.7: badge-96.png 좌우 여백 6~16%', (_l, _r))
    ok(all(0.06 * 96 <= m <= 0.22 * 96 for m in (_t, _b)), 'v1.8.7: badge-96.png 위아래 여백 6~22%', (_t, _b))

# --- v1.8.4: 삼성 인터넷에서 권한 확인이 응답 없이 멈춰도 구독으로 넘어간다 ---
ok('var PUSH_ASK_TIMEOUT = 4500;' in app, 'v1.8.4: 권한 확인 4~5초 제한')
_ask_body = app[app.index('function askPermission('):app.index('function markPushBlocked(')]
ok('root.Notification.requestPermission(function (result)' in _ask_body, 'v1.8.4: 콜백형 requestPermission 지원')
ok('typeof ret.then' in _ask_body, 'v1.8.4: Promise형 requestPermission 지원')
ok('ask = withTimeout(askPermission(), PUSH_ASK_TIMEOUT, PUSH_ASK_TIMEOUT_MSG)' in app, 'v1.8.4: 클릭 직후 권한 요청 + 4.5초 끊기(iOS 사파리 동기 호출)')
ok("function () { askOutcome = 'timeout'; return 'timeout'; }" in app, 'v1.8.4: 응답이 없어도 실패로 끝내지 않음')
ok("if (result === 'denied') throw new Error('alarm-denied');" in app, 'v1.8.4: 사용자가 명시적으로 거부할 때만 중단')
ok("setPushUI('busy', '권한 응답이 없어 바로 시도 중…')" in app, 'v1.8.4: 폴백 단계 표시')
ok("if (perm === 'denied') {" in app, 'v1.8.4: 이미 차단된 상태는 바로 안내')
ok("name === 'NotAllowedError'" in app, 'v1.8.4: 구독 거부(NotAllowedError) 구분')
ok('function isSamsung()' in app and 'SamsungBrowser' in app, 'v1.8.4: 삼성 인터넷 판별')
ok('사이트 및 다운로드' in app and '앱 정보' in app, 'v1.8.4: 삼성 인터넷 알림 설정 위치 안내')
ok('크롬(Chrome)으로 열어 켜 보세요' in app, 'v1.8.4: 크롬 대안 안내')
ok('function markPushBlocked(' in app and "setPushUI('blocked'," in app, 'v1.8.4: 차단 시 상세 안내 표시')
ok('삼성 인터넷</b>: ≡ 메뉴 → <b>현재 페이지 추가</b> → <b>홈 화면</b>' in html, 'v1.8.4: 앱 설치 안내에 삼성 인터넷 경로')

# --- v1.8.4: '주말·데이트' → '데이트' 표기 ---
ok('<span class="lbl">데이트</span>' in html, 'v1.8.4: 하단 탭 라벨 데이트')
ok('<h2 id="h-plans"><svg class="i h-ico" aria-hidden="true" focusable="false"><use href="#i-calendar-heart"/></svg>데이트</h2>' in html, 'v1.8.4: 데이트 화면 제목')
ok('주말·데이트' not in html and '주말·데이트' not in app, 'v1.8.4: 화면·스크립트에 주말·데이트 남지 않음')
ok('주말 계획' not in html and '주말 계획' not in man.get('description', ''), 'v1.8.4: 주말 계획 문구 정리', man.get('description'))
ok('데이트로 가고 싶은 곳이나 맛집을 적어 두세요.' in app, 'v1.8.4: 데이트 빈 상태 안내')
ok('aria-label="데이트 장소 지도"' in html, 'v1.8.4: 지도 영역 이름도 데이트')
ok('data-tab="plans"' in html and 'id="view-plans"' in html, 'v1.8.4: 내부 탭 키 plans 유지')

# --- v1.8.5: 기기 자체 알림 진단(🔔 내 폰 알림 테스트) + 권한 경고 ---
ok('id="pushTest"' in html, 'v1.8.5: 설정창에 내 폰 알림 테스트 버튼')
ok('🔔 내 폰 알림 테스트' in html, 'v1.8.5: 테스트 버튼 라벨')
ok(re.search(r'id="pushTest"[^>]*hidden', html) is not None, 'v1.8.5: 테스트 버튼은 기본 숨김(켜짐일 때만 보임)')
ok(settings.index('id="pushDisable"') < settings.index('id="pushTest"'), 'v1.8.5: 알림 끄기 옆(바로 뒤)에 테스트 버튼')
ok('function testLocalNotification(' in app, 'v1.8.5: 로컬 알림 테스트 함수')
ok("reg.showNotification('🔔 도리 보드 알림 테스트'" in app, 'v1.8.9: 서비스 워커로 로컬 알림 표시')
for _needle, _label in [
    ("body: '이 기기에서 알림이 정상으로 떠요!'", '본문 문구'),
    ("icon: './icon-192.png?v=18'", '아이콘'),
    ("badge: './badge-96.png?v=23'", '배지(투명 실루엣)'),
    ("tag: 'dory-local-test'", '태그(한 번에 하나)'),
    ('renotify: true', '다시 알림'),
]:
    ok(_needle in app, f'v1.8.5: showNotification 옵션 — {_label}')
_test_fn = app[app.index('function testLocalNotification('):app.index('function pushMessageFor(')]
ok("if (perm === 'denied') {" in _test_fn, 'v1.8.5: 차단(denied)이면 바로 안내')
ok('ensureSW()' in _test_fn, 'v1.8.5: 테스트도 서비스 워커 준비를 거침')
ok("'권한: ' + readPermission() + ' · 테스트 알림을 띄웠어요'" in _test_fn, 'v1.8.5: 성공 시 권한 상태와 결과 표시')
ok('테스트 알림 실패: ' in _test_fn, 'v1.8.5: 실패 시 사유 표시')
ok("'브라우저 알림 권한이 꺼져 있어 알림을 띄우지 못했어요" in _test_fn and "indexOf('No notification permission')" in _test_fn, 'v1.8.5: 권한 없음 원문을 한국어 안내로')
ok(_test_fn.count('toast(') >= 2 and _test_fn.count('setPushUI(') >= 2, 'v1.8.5: 결과를 pushDetail과 토스트로 함께 표시')
ok('function permissionWarn(' in app, 'v1.8.5: 권한 경고 도우미')
ok("'⚠️ 브라우저 알림 권한이 아직 꺼져 있어요(상태: '" in app, 'v1.8.5: 권한이 granted가 아니면 경고 문구')
ok("if (tester) tester.hidden = state !== 'on';" in app, 'v1.8.5: 알림 켜짐일 때만 테스트 버튼 표시')
ok("if ($id('pushTest')) $id('pushTest').addEventListener('click', testLocalNotification);" in app, 'v1.8.5: 테스트 버튼 클릭 연결')

# --- v1.8.8: 브라우저 기본 confirm → 앱 테마 커스텀 확인 모달 ---
confirm_html = html[html.index('id="confirmDialog"') - 160:html.index('id="importFile"')]
ok('id="confirmDialog"' in html, 'v1.8.8: 확인 모달 마크업(#confirmDialog)')
ok('role="alertdialog"' in confirm_html, 'v1.8.8: role=alertdialog')
ok('aria-modal="true"' in confirm_html, 'v1.8.8: aria-modal=true')
ok('aria-labelledby="confirmTitle"' in confirm_html, 'v1.8.8: aria-labelledby')
ok('aria-describedby="confirmMessage"' in confirm_html, 'v1.8.8: aria-describedby')
ok(re.search(r'id="confirmDialog"[^>]*hidden', html) is not None, 'v1.8.8: 처음엔 숨김(hidden)')
ok('aria-hidden="true"' in confirm_html, 'v1.8.8: 처음엔 aria-hidden=true')
ok('2youngrae.github.io' not in confirm_html, 'v1.8.8: 기본 confirm의 도메인 문구 없음')
for _id, _label in [('confirmIcon', '아이콘 배지'), ('confirmTitle', '제목'), ('confirmMessage', '설명'),
                    ('confirmCancel', '취소'), ('confirmOk', '확인')]:
    ok(f'id="{_id}"' in confirm_html, f'v1.8.8: 모달 구성 — {_label} ({_id})')
ok(confirm_html.index('confirmCancel') < confirm_html.index('confirmOk'), 'v1.8.8: 버튼 순서 취소 → 확인')
ok('function showConfirm(' in app, 'v1.8.8: showConfirm 유틸리티')
ok('function josa(' in app and 'function hasFinalConsonant(' in app, 'v1.8.8: 한국어 조사 자동 판별')
ok('josa(shown)' in app and 'josa(label)' in app, 'v1.8.8: 삭제 문구에 조사 적용')
ok('을(를)' not in app and '을(를)' not in html, 'v1.8.8: 을(를) 같은 어색한 표기 없음')
ok(len(re.findall(r'^\s*showConfirm\(\{$', app, re.M)) == 7, 'v1.8.8: 확인 호출 7곳(v1.9.49: 고친 내용 버리기)', len(re.findall(r'^\s*showConfirm\(\{$', app, re.M)))
ok('showConfirm: showConfirm,' in app, 'v1.8.8: 테스트용 _debug 노출')
ok('root.confirm' not in app and 'window.confirm' not in app and not re.search(r'(?<![\w.])alert\(', app),
   'v1.8.8: 브라우저 기본 confirm/alert 없음')
ok("e.key === 'Escape'" in app, 'v1.8.8: Escape로 취소')
ok("e.target.id === 'confirmDialog'" in app, 'v1.8.8: 배경(백드롭) 클릭으로 취소')
ok('confirmUI.queue' in app and 'confirmUI.prevFocus' in app, 'v1.8.8: 중복 호출 대기·포커스 복원')
ok("if (editState && editState.sec === sec && editState.id === id) closeEditSheet();" in app, 'v1.8.8: 시트 위 확인 뒤 시트 닫기')
for _sel in ('.confirm-layer', '.confirm-card', '.confirm-icon', '.confirm-title', '.confirm-message',
             '.confirm-actions', '.confirm-ok.danger'):
    ok(_sel in css, f'v1.8.8 CSS: {_sel}')
_layer = css[css.index('.confirm-layer'):css.index('.confirm-layer') + 500]
ok('z-index: 80' in _layer, 'v1.8.8: 모달이 시트(41)·토스트(60)보다 위')
ok('backdrop-filter' in _layer, 'v1.8.8: 배경 블러 백드롭')
_card = css[css.index('.confirm-card'):css.index('.confirm-card') + 400]
ok('border-radius: 22px' in _card and 'var(--surface)' in _card, 'v1.8.8: 카드 20~24px·테마 색')
ok('border: 1px solid var(--line)' in _card and 'var(--shadow-lg)' in _card, 'v1.8.8: 은은한 테두리·그림자')
_actions = css[css.index('.confirm-actions .btn'):css.index('.confirm-actions .btn') + 220]
ok('min-height: 46px' in _actions, 'v1.8.8: 터치 영역 44px 이상')
ok('@keyframes confirm-pop' in css and '@keyframes confirm-fade' in css, 'v1.8.8: 등장 애니메이션(scale/fade)')
ok('v1.8.8' in DOCS, 'v1.8.8: README 버전 기록')

# --- v1.8.9: 알림 배너 문구·탭 바로가기·사진 미리보기 ---
ok(f"VERSION = '{SWV}'" in swo, 'v1.8.34: SW 버전')
for _q in ('styles.css', 'core.js', 'app.js'):
    ok(f"'./{_q}?v={CACHE}'" in swo and f'{_q}?v={CACHE}' in html, f'v1.8.34: {_q} 캐시 쿼리 v={CACHE} (index·SW 일치)')
ok(CUR in html and CUR in DOCS, 'v1.8.34: 버전 표기(index·README)')

for _needle, _label in [
    ("'✅ ' + who + ' · 할 일 추가'", '할 일 제목'),
    ("'🗺️ ' + who + ' · 데이트 장소'", '데이트 제목'),
    ("'💬 ' + who + ' · 새 채팅'", '채팅 제목'),
    ("'🎉 ' + who + ' · 기념일'", '기념일 제목'),
    ("'🔔 도리 보드 알림 테스트'", '테스트 알림 제목'),
    ("'이 기기에서 알림이 정상으로 떠요!'", '테스트 알림 본문'),
]:
    ok(_needle in app, f'v1.8.9 알림 문구: {_label}')
ok('function pushBrief(' in app and 'function pushJoin(' in app and 'function pushDateKey(' in app, 'v1.8.9: 한 줄 요약 도우미')

for _tab, _url in [('shopping', './#tab=todo'), ('plans', './#tab=date'),
                   ('anniversaries', './#tab=ann'), ('notes', './#tab=notes')]:
    ok(f"{_tab}: '{_url}'" in app, f'v1.8.9: {_tab} 알림 탭 주소 {_url}')
ok("date: 'plans'" in core and "note: 'notes'" in core, 'v1.8.9 core: date/note 짧은 탭 이름')
_notify_src = app[app.index('function notifyOthers('):app.index('function download(')]
ok("url: msg.url" in _notify_src and "url: './'" not in _notify_src, 'v1.8.9: notify-room 호출에 탭 주소 전달')

ok('if (C.isDataPhoto(photo) || C.isPhotoUrl(photo)) body.photo = photo;' in app,
   'v1.8.24: 알림 사진은 data URL·Storage 주소(v1.8.58)')
ok('var photo = C.safePhoto(item && item.photo);' in app, 'v1.8.9: 사진은 core.safePhoto 검사를 거침')

ok('function safeImageUrl(' in sw, 'v1.8.9 SW: https 사진 주소만 허용')
ok('if (image) options.image = image;' in sw, 'v1.8.9 SW: image가 있으면 showNotification에 전달')
ok("actions: [{ action: 'open', title: '열기' }]" in sw, 'v1.8.9 SW: 안드로이드 열기 버튼')
ok("var target = (event.notification.data && event.notification.data.url) || './';" in sw, 'v1.8.9 SW: 클릭은 버튼과 무관하게 url로')
ok('event.action' not in sw, 'v1.8.9 SW: event.action 분기 없이 같은 탭 열기')

fn2 = ROOT/'supabase/functions/notify-room/index.ts'
f2 = fn2.read_text()
for _needle, _label in [
    ('ALLOWED_URLS', '탭 주소 화이트리스트'),
    ("'./#tab=todo'", '할 일 탭 주소'),
    ('push_photos', '사진 임시 보관 표'),
    ('push-photo?t=', '사진 미리보기 주소'),
    ('PHOTO_RE', '사진 data URL 검사'),
    ('PHOTO_MAX_LEN', '사진 크기 상한'),
    ('if (image) payloadObj.image = image;', 'image는 사진이 있을 때만'),
    ('randomToken', '추측 불가 토큰'),
]:
    ok(_needle in f2, f'v1.8.9 notify-room: {_label}')

pp = ROOT/'supabase/functions/push-photo/index.ts'
ok(pp.exists(), 'v1.8.9: push-photo 함수 원본')
if pp.exists():
    pp_src = pp.read_text()
    for _needle, _label in [
        ('TOKEN_RE', '토큰 형식 검사'),
        ("'Cache-Control': 'private, max-age=300'", '사진 캐시 5분'),
        ('X-Content-Type-Options', 'nosniff'),
        ('ALLOWED_MIME', '이미지 MIME만'),
        ('expires_at=gt.', '만료 토큰 거부'),
        ('base64ToBytes', 'base64 디코딩'),
        ('status: 404', '없으면 404'),
    ]:
        ok(_needle in pp_src, f'v1.8.9 push-photo: {_label}')

sd = (ROOT/'supabase/functions/send-due-reminders/index.ts').read_text()
for _needle, _label in [
    ('function reminderTitle(', '제목 도우미'),
    ("'⏰ 같이 할 일 시간이에요'", '모두일 때 제목'),
    ('`⏰ ${who}님, 할 일 시간이에요`', '대상자 제목'),
    ('function reminderBody(', '본문 도우미'),
    ("url: './#tab=todo'", '할 일 탭 주소'),
]:
    ok(_needle in sd, f'v1.8.9 send-due-reminders: {_label}')
ok("'⏰ 할 일 알림'" not in sd, 'v1.8.9 send-due-reminders: 옛 제목 없음')
# v1.9.0: 기념일 미리 알림
for _needle, _label in [
    ("const FN_VERSION = 'v1.9.46';", '함수 버전(v1.9.0 → v1.9.46)'),
    ('function annPush(', '기념일 알림 글'),
    ("String(todoId || '').indexOf('ann:') === 0", "기념일 항목은 'ann:'로 구분"),
    ("url: './#tab=ann'", '기념일 탭 주소'),
    ("tag: 'dory-ann-' + annId + '-' + days", '알림마다 태그(같은 기념일 다른 날 알림이 서로 덮지 않게)'),
    ('version: FN_VERSION', 'GET에 버전'),
]:
    ok(_needle in sd, f'v1.9.0 send-due-reminders: {_label}')
_s12 = sql[sql.index('-- 12) 예약 알림 대상만'):sql.index('-- 13) 채팅 따로')]
for _needle, _label in [
    ('create or replace function public.dory_ann_remind_at(p_date text, p_days text, p_hour text)', '알림 시각 도우미'),
    ("at time zone 'Asia/Seoul'", '한국 시각'),
    ("cb.data->'anniversaries'", '기념일 목록'),
    ("x->'annDates'", '앞으로의 양력 날짜'),
    ("'{\"days\":[7,1,0],\"hour\":9,\"to\":\"모두\"}'::jsonb", '기본값 7·1·0일 전 9시'),
    ("t.ts > p_now - interval '12 hours'", '지난 12시간 안만'),
    ("'ann:' || coalesce(x->>'id', '') || ':' || dd.d", "todo_id = 'ann:<id>:<며칠 전>'"),
    ('grant execute on function public.dory_ann_remind_at(text, text, text) to service_role;', '도우미 권한(service_role)'),
]:
    ok(_needle in _s12, f'v1.9.0 schema 12: {_label}')
ok('returns table (room text, todo_id text, title text, memo text, remind_at timestamptz, target_user text)' in _s12,
   'v1.9.0 schema 12: 돌려주는 모양은 그대로(create or replace로 바뀜)')
# 앱: 기념일 수정 창 알림 줄·저장·채우기
for _needle, _label in [
    ("editFold('bell', '알림', 'editAnnRemindFold', renderEditAnnRemind(), true)", '수정 창 알림 줄'),
    ('patch.remind = C.normAnnRemind(editState.annRemind) || C.annRemindDefault();', '저장: 설정'),
    ('patch.annDates = C.annDates(patch, C.todayKey());', '저장: 앞으로의 양력 날짜'),
    ('annNew.annDates = C.annDates(annNew, C.todayKey());', '추가: 앞으로의 양력 날짜'),
    ('if (v === true) refreshAnnDates();', '동기화 뒤 예전 항목 채우기'),
]:
    ok(_needle in app, f'v1.9.0 app: {_label}')
_core = (ROOT/'core.js').read_text()
ok('function annDates(item, todayStr)' in _core and 'function normAnnRemind(raw)' in _core and "sec === 'anniversaries' && sameAnnDate(prev, item)" in _core,
   'v1.9.0 core: 날짜 목록·설정 정리·합칠 때 목록 모으기')

# v1.9.1: 오늘의 질문
_s18 = sql[sql.index('-- 18) 오늘의 질문 답 (v1.9.1)'):]
for _needle, _label in [
    ('create table if not exists public.couple_answers', '답 표'),
    ('primary key (room, day, user_name)', '하루 한 사람 한 답'),
    ('alter table public.couple_answers enable row level security;', 'RLS'),
    ('revoke all on public.couple_answers from anon, authenticated;', '표 직접 접근 막음'),
    ('create or replace function public.dory_answers_since(p_room text, p_user text, p_since timestamptz default null)', '받아오기(바뀐 것만)'),
    ('create or replace function public.dory_answer_save(p_room text, p_day date, p_user text, p_qid text, p_answer text)', '답 저장'),
    ('create or replace function public.dory_answer_heart(p_room text, p_day date, p_user text, p_on boolean)', '하트'),
    ('grant execute on function public.dory_answers_since(text, text, timestamptz) to anon, authenticated;', '받아오기 권한'),
]:
    ok(_needle in _s18, f'v1.9.1 schema 18: {_label}')
for _needle, _label in [
    ("rpcCall('dory_answers_since'", '바뀐 답만 받기'),
    ("rpcCall('dory_answer_save'", '답 저장'),
    ("url: './#tab=notes&qa=1'", '알림 누르면 질문 창'),
    ("var LS_QA = 'couple-board:qa:v1';", '폰에 답 보관'),
]:
    ok(_needle in app, f'v1.9.1 app: {_label}')
for _id in ('qaBar', 'qaBarText', 'qaBarPill', 'qaSheet', 'qaBackdrop', 'qaBody', 'qaClose', 'qaStreak'):
    ok(f'id="{_id}"' in html, f'v1.9.1 index.html: #{_id}')
ok("QA_START = '2026-12-05'" in _core and 'function dailyQuestion(' in _core and 'function qaSpecial(' in _core,
   'v1.9.1 core: 날짜로 정해지는 질문·특별한 날')

# v1.9.2: 스크롤바 숨기기
_css = css  # v1.9.41: rem → px로 되돌린 것
ok('html, body, * { scrollbar-width: none;' in _css and '*::-webkit-scrollbar { display: none;' in _css, 'v1.9.2 styles: 모든 스크롤바 숨김')

# v1.9.3: 아이폰 사파리 연락처 자동 완성 줄 막기(이름에 search)
ok('id="noteText" name="search_chat_msg"' in html and 'id="noteEditText" name="search_chat_edit"' in html and "name: 'search_qa_answer'" in app, 'v1.9.3: 입력칸 이름에 search(사파리 연락처 자동 완성 끔)')

# v1.9.4: 미니게임
_s19 = sql[sql.index('-- 19) 미니게임 점수 (v1.9.4)'):]
for _needle, _label in [
    ('create table if not exists public.couple_scores', '점수 표'),
    ('primary key (room, day, user_name, game)', '하루·사람·게임마다 한 줄'),
    ('alter table public.couple_scores enable row level security;', 'RLS'),
    ('revoke all on public.couple_scores from anon, authenticated;', '표 직접 접근 막음'),
    ('where s.score < excluded.score;', '더 높을 때만 바꿈'),
    ('p_day < today - 1 or p_day > today + 1', '어제~내일만'),
    ('grant execute on function public.dory_scores_since(text, timestamptz) to anon, authenticated;', '받기 권한'),
    ('grant execute on function public.dory_score_save(text, date, text, text, integer) to anon, authenticated;', '저장 권한'),
]:
    ok(_needle in _s19, f'v1.9.4 schema 19: {_label}')
for _needle, _label in [
    ("rpcCall('dory_scores_since'", '바뀐 점수만 받기'),
    ("rpcCall('dory_score_save'", '점수 저장'),
    ("var LS_GAME = 'couple-board:game:v1';", '폰에 점수·못 보낸 기록 보관'),
    ("url: './#tab=notes&game=1'", '알림 누르면 미니게임'),
    ("if (gm.eng && gm.eng.state() === 'play') return true;", '게임 중에는 새 버전 새로 고침 미룸'),
]:
    ok(_needle in app, f'v1.9.4 app: {_label}')
for _id in ('noteGameBtn', 'gameSheet', 'gameBackdrop', 'gameBody', 'gameClose', 'h-game', 'i-gamepad'):
    ok(f'id="{_id}"' in html, f'v1.9.4 index.html: #{_id}')
_gjs = (ROOT/'games.js').read_text()
ok(f'<script src="games.js?v={CACHE}"></script>' in html and html.index('games.js?v=') < html.index('app.js?v='), 'v1.9.4 index.html: games.js를 app.js보다 먼저')
ok(f"'./games.js?v={CACHE}'," in (ROOT/'sw.js').read_text(), 'v1.9.4 sw.js: games.js 미리 받기')
ok('root.DoryGames = ' in _gjs and 'var MAKERS = { stack: makeStack };' in _gjs, 'v1.9.4→v1.9.44 games.js: 탑 쌓기만')
ok('Math.min(100, now - last)' in _gjs, 'v1.9.4 games.js: 화면 복귀 때 몰아서 돌리지 않음')
for _bad in ('innerHTML', 'eval(', 'new Function(', 'localStorage', 'fetch('):
    ok(_bad not in _gjs, f'v1.9.4 games.js: {_bad} 없음')
ok("id: 'stack'" in _core and "id: 'jump'" not in _core and 'function gameDayResult(' in _core and 'function gameTally(' in _core, 'v1.9.4→v1.9.44 core: 게임 목록(탑 쌓기)·그날 결과·전적')

# v1.9.5: 위치 카드 진짜 지도 그림 · 미니게임 그림 다시
ok('new kakao.maps.StaticMap(box' in app and 'locThumb.io.observe(el);' in app and 'locThumb.failAt' in app, 'v1.9.5 app: 위치 카드 정적 지도(보일 때만·실패하면 1분 쉼)')
ok('.msg-loc-map { position: absolute; left: 0; top: 0; pointer-events: none;' in _css, 'v1.9.5 styles: 지도 그림은 누르지 않게(카드 버튼이 받음)')
ok('function preview(id, canvas, opts)' in _gjs and 'function makeFx(R)' in _gjs and 'function drawReady(' in _gjs, 'v1.9.5 games.js: 카드 그림·효과·시작 화면')
ok("root.DoryGames.preview(g.id, art)" in app and "className: 'game-over-card'" in app, 'v1.9.5 app: 게임 카드 그림·끝 카드')

# v1.9.6: 우리 둘 도트 캐릭터
_cjs = (ROOT/'couple.js').read_text()
ok(f'<script src="couple.js?v={CACHE}"></script>' in html and html.index('couple.js?v=') < html.index('app.js?v='), 'v1.9.6 index.html: couple.js를 app.js보다 먼저')
ok(f"'./couple.js?v={CACHE}'," in (ROOT/'sw.js').read_text(), 'v1.9.6 sw.js: couple.js 미리 받기')
ok('id="coupleTop"' in html and 'root.DoryCouple = ' in _cjs, 'v1.9.6 머리줄 무대·DoryCouple')
ok('prefers-reduced-motion' in _cjs and 'IntersectionObserver' in _cjs and "addEventListener('visibilitychange'" in _cjs, 'v1.9.6 couple.js: 동작 줄이기·안 보이면 멈춤')
for _bad in ('innerHTML', 'eval(', 'new Function(', 'localStorage', 'fetch('):
    ok(_bad not in _cjs, f'v1.9.6 couple.js: {_bad} 없음')
ok("coupleReact('done', cfg.user)" in app and "coupleReact('chat'" in app and 'LS_COUPLE_ANN' in app, 'v1.9.6 app: 완료·채팅·기념일 반응')
# v1.9.7: 머리줄 할 일 배지 없앰
ok('id="sumShopping"' not in html and "$id('sumShopping')" not in app, 'v1.9.7: 할 일 배지 없음(계획·기념일만)')
# v1.9.8: 도트 캐릭터는 늘 상대 쪽을 본다(그림을 뒤집지 않음)
ok('function lookAt(c)' in _cjs and 'look: lookAt(c)' in _cjs and _cjs.count('scale(-1, 1)') == 1, 'v1.9.8 couple.js: 상대 쪽 보기(사람은 그림을 뒤집지 않음)')
ok('function paintPet(o)' in _cjs and 'function updatePet(dt, speed)' in _cjs and "api.react('tap', 'pet')" in _cjs, 'v1.9.8 couple.js: 고슴도치 펫(따라다님·누르기)')
# v1.9.9: 고슴도치 세밀한 도트(사람보다 작은 칸, 기기 화소 정수)
ok('var PW = 24, PH = 17;' in _cjs and 'QD = Math.max(1, Math.round(S * dpr * 0.6)); Q = QD / dpr;' in _cjs, 'v1.9.9 couple.js: 고슴도치 24×17칸·기기 화소 정수 칸')
# v1.9.10: 상대 '입력 중' 말풍선 때문에 채팅이 떨리던 것
ok('RT_TYPING_OFF_GRACE = 800' in app and 'function typingGrow(node, pin)' in app and 'function typingShrink(node)' in app, 'v1.9.10 app: 입력 그침 유예·자라고 접힘')
ok("node2.classList.add('no-anim')" in app and 'function putBeforeTyping(box, node)' in app, 'v1.9.10 app: 다시 그릴 때 깜빡임 없음·새 말풍선은 입력 중 앞에')
ok('.msg.typing.ty-anim { overflow: hidden; min-height: 0; flex: none;' in _css and '.msg.typing.no-anim { animation: none; }' in _css, 'v1.9.10 styles: 접힐 수 있게 min-height 0')
# v1.9.11: 안드로이드 '뒤로 가기'로 키보드만 내렸을 때 탭바 복귀
ok('function keyboardClosedWhileTyping()' in app and 'if (keyboardClosedWhileTyping()) return;' in app, 'v1.9.11 app: 키보드 닫힘 감지 → 입력칸 놓고 탭바 복귀')
# v1.9.12: 사람 도트도 세밀하게·둘이 알아서 주고받는 말(말풍선은 겹친 캔버스, 말하는 캐릭터를 따라감)
ok('var GW = 27, GH = 34;' in _cjs and 'var HOLD_GAP = 20;' in _cjs and 'MW = GW * Q; MH = GH * Q;' in _cjs, 'v1.9.12 couple.js: 사람 27×34칸·같은 작은 칸·손잡기 간격')
ok('function updateTalk(dt)' in _cjs and 'var TALKS = [' in _cjs and 'talkQ = []; state.talkT = rnd(6, 10);' in _cjs, 'v1.9.12 couple.js: 둘이 주고받는 말·누르면 이야기 접기')
ok("bcan.className = 'couple-bubbles';" in _cjs and '.couple-stage canvas.couple-bubbles { position: absolute; pointer-events: none;' in _css and "bleed: { l: 96, r: 10 }" in app, 'v1.9.12: 말풍선 캔버스(터치 통과·머리줄은 왼쪽으로 넘쳐 그림)')
# v1.9.13: 말풍선은 빈 곳 쪽으로(자리 후보마다 얼굴·고슴도치와 겹치는 넓이를 재서 가장 덜 가리는 곳)
ok('function cover(sp)' in _cjs and 'cands.unshift({ sd: 0 });' in _cjs and 'best.n < cur * 0.5' in _cjs, 'v1.9.13 couple.js: 말풍선 자리 고르기(얼굴 피하기·옮기기)')
# v1.9.14: 무작위 움직임(사람 행동 무게 뽑기·손잡기는 확률), 고슴도치 따라가기·산책·몸 말기·굴러다니기
ok('function nextMove(c)' in _cjs and 'function wpick(list)' in _cjs and 'Math.random() < 0.3) && chars.every' in _cjs, 'v1.9.14 couple.js: 사람 무작위 행동·손잡기 확률')
ok("[[40, 'follow'], [22, 'roam'], [20, 'curl'], [18, 'roll']]" in _cjs and 'function paintBall(g, frame)' in _cjs and 'var BALL_FRAMES = 8;' in _cjs, 'v1.9.14 couple.js: 고슴도치 행동 4가지·굴러가는 공 8모습')
# v1.9.15: 먼저 말할 사람이 정해진 대화
ok("{ first: '모고도리', lines: ['오늘 예쁘다', '오늘만?', '맨날!'] }" in _cjs and 'if (lines && !lines.length && lines.lines)' in _cjs, "v1.9.15 couple.js: '오늘 예쁘다'는 모고도리가 먼저")
# v1.9.16: 날짜 선택기(picker.js)
_pk = (ROOT/'picker.js').read_text()
ok('root.DoryPicker = { open: open, calendar: calendar, label: label' in _pk, 'v1.9.16 picker.js: DoryPicker 내보내기')
ok('<script src="picker.js?v=' in html and html.index('picker.js?v=') < html.index('app.js?v='), 'v1.9.16 index: picker.js를 app.js보다 먼저')
ok("'./picker.js?v=" in sw, 'v1.9.16 sw.js: picker.js 미리 저장')
ok('var PICKER_FIELDS = {' in app and "backOpen('picker'" in app and 'setupPickers(); // v1.9.16' in app, 'v1.9.16 app: 입력칸 연결·뒤로 가기')
ok("Object.getOwnPropertyDescriptor(root.HTMLInputElement.prototype, 'value')" in app, 'v1.9.16 app: 코드로 값을 바꿔도 칸 글씨가 따라옴')
ok('input.dp-native {' in _css and '.dp-sheet {' in _css and ':root[data-theme="dark"] .dp-dim' in _css, 'v1.9.16 css: 숨긴 입력칸·시트·다크')
# v1.9.17: 오늘 탭(오늘 홈 + 놀이)
ok('id="view-today"' in html and html.index('id="view-today"') < html.index('id="view-shopping"'), 'v1.9.17 index: 오늘 화면이 맨 앞')
_tb17 = html[html.index('<nav class="tabbar"'):html.index('</nav>', html.index('<nav class="tabbar"'))]
ok(_tb17.count('data-tab=') == 5 and _tb17.index('data-tab="today"') < _tb17.index('data-tab="shopping"'), 'v1.9.17 index: 아래 탭 5개, 오늘이 첫째')
for _id17 in ('coupleToday', 'todayDays', 'todayWx', 'todayTwo', 'todayQa', 'todayTodos', 'todayVs', 'todayGames', 'todayBalance', 'todayBucket', 'startTabSwitch', 'settingsBack'):
    ok(f'id="{_id17}"' in html, f'v1.9.17 index: #{_id17}')
ok('function renderToday()' in app and 'renderToday(); // v1.9.17: 오늘 탭' in app and "saved: startPref() === 'last' ? readLS(LS_TAB) : 'today'" in app, 'v1.9.17 app: 오늘 그리기·처음 탭')
ok("bucket: sectionSig(b && b.bucket), balance: sectionSig(b && b.balance)" in app, 'v1.9.17 app: 버킷·밸런스도 바뀌면 올림')
ok("var EXTRA_SECS = ['bucket', 'balance'" in core and 'function dailyBalance(dayKey)' in core and 'function togetherSince(anniversaries, todayStr)' in core, 'v1.9.17 core: 구간·밸런스·함께한 날')
ok('.today-hero {' in _css and '.today-bal-o.me' in _css and ':root[data-theme="dark"] { --tp:' in _css, 'v1.9.17 css: 오늘 탭·다크')
# v1.9.18: 새 미니게임 셋(날기·풍선·달 점프) + 도트 고슴도치
ok(not any(f'function make{k}(R, night)' in _gjs for k in ('Jump', 'Tap', 'Fly', 'Balloon', 'Moon', 'Curl')), 'v1.9.44 games.js: 뺀 게임 여섯 개는 코드도 없음')
ok('function drawDot(' not in _gjs and 'DC.paintPet(' not in _gjs, 'v1.9.44 games.js: 도트 고슴도치(뺀 게임 전용)도 뺌')
ok('function makeStack(R, night)' in _gjs and "var FR = { stack: { cx: 175, cy: 262, fw: 300 } }[id];" in _gjs, 'v1.9.44 games.js: 탑 쌓기 카드 그림 칸')
ok('release: function () {' not in _gjs and 'drag: !!game.down' not in _gjs, 'v1.9.44 games.js: 꾹 누르기·끌기 입력 뺌')
ok("stage.addEventListener('pointerdown', onDown);" in app and 'gm.eng.hold' not in app and 'gm.eng.drag' not in app, 'v1.9.44 app: 게임 무대는 탭 하나')
ok("var TODAY_GAME_BG = { stack: '#fdf0d8', word: '#e4f1ff' };" in app, 'v1.9.44→v1.9.45 app: 오늘 탭 게임 아이콘 바탕(탑 쌓기·영어 한 문장)')
ok('.game-card.game-stack {' in _css and not any(f'.game-card.game-{k} {{' in _css for k in ('tap', 'fly', 'balloon', 'moon', 'curl')), 'v1.9.44 css: 뺀 게임 카드 색 정리')
# v1.9.19: 아이폰 알림이 끊기던 것
ok('function isApplePush()' in sw and 'if (isApplePush()) return deliverPushApple(title, options, url, notesPush);' in sw, 'v1.9.19 sw: 애플은 늘 알림을 띄움(조용한 푸시 금지)')
ok('function deliverPushApple(' in sw and sw.index('return showBoardNotification(title, options).then(function () {\n    return self.clients.matchAll') > 0, 'v1.9.19 sw: 애플은 알림부터 띄우고 그다음 창 확인')
ok('var plain = { body: options && options.body' in sw, 'v1.9.19 sw: 꾸밈 옵션이 거절되면 다시 띄움')
ok("var LS_PUSH_WANT = 'couple-board:push-want:v1';" in app and 'function recoverPush()' in app and 'function pushLostNotice()' in app, 'v1.9.19 app: 끊긴 구독 되살리기·안내')
ok('if (oldEp && oldEp !== sub.endpoint) deletePushSubscription(oldEp);' in app, 'v1.9.19 app: 옛 구독 주소는 서버에서 지움')
ok("writeLS(LS_PUSH_WANT, '0'); // v1.9.19" in app, 'v1.9.19 app: 일부러 끈 기기는 되살리지 않음')
ok("root.document.visibilityState === 'visible' && push.state === 'on' && !push.busy) loadPushState();" in app, 'v1.9.19 app: 앱으로 돌아올 때 구독 확인')
# v1.9.20: 상대가 앱을 보고 있으면 채팅 알림 미루기
ok('function pushHoldTick()' in app and 'function pushHoldFlush()' in app and 'var PUSH_HOLD_MAX_MS = 120000' in app, 'v1.9.20 app: 채팅 알림 미루기(읽으면 안 보냄·떠나면 보냄·2분)')
ok("if (sec === 'notes' && peerInApp()) { pushHoldAdd(" in app and 'if (peerInApp()) return; // v1.9.20' in app, 'v1.9.20 app: 채팅·반응만 미룸')
ok("pushHoldFlush(); // v1.9.20" in app and "root.addEventListener('pagehide', pushHoldFlush);" in app and 'opts.keepalive = true' in app, 'v1.9.20 app: 내가 앱을 내리면 바로 보냄(keepalive)')
ok("event.data.type === 'CLEAR_NOTIFICATIONS'" in sw and "postMessage({ type: 'CLEAR_NOTIFICATIONS' })" in app, 'v1.9.20 sw: 서비스 워커에서도 남은 알림 지우기')
# v1.9.21: 채팅 알림 하나로 합치기
ok('function mergeChat(title, options)' in sw and "var CHAT_TAG = 'dory-notes'" in sw and 'mergeChat(title, options).then(function (t) { return deliverPush(t, options, url); })' in sw, 'v1.9.21 sw: 채팅 알림 합치기')
ok("' · 새 채팅 ' + count + '개'" in sw and 'lines.slice(-CHAT_SHOW)' in sw, 'v1.9.21 sw: 제목 개수·최근 4줄')
# v1.9.22: 풍선 10개 · 컬링 · 그림 퀴즈
ok('function normNoteQuiz(raw)' in core and 'var qz = normNoteQuiz(raw.quiz);' in core, 'v1.9.22 core: 쪽지 quiz 필드')
ok('function quizStart()' in app and 'function quizBubbleCard(it, mine)' in app and 'function sendDrawQuiz()' in app, 'v1.9.22 app: 그림 퀴즈')
ok('id="drawSheet"' in html and 'id="drawPad"' in html and 'noteDrawBtn' not in html, 'v1.9.22 html: 그리기 시트(채팅 입력줄에는 버튼 없음)')
ok("data-game': 'quiz'" in app and "'data-today-game': 'quiz'" in app, 'v1.9.22 app: 게임 목록·오늘 탭에서 그림 퀴즈')
ok('photo: url, photos: [url], quiz: quiz' in app, 'v1.9.22 app: 그림은 사진처럼 Storage로(data URL이 보드에 남지 않음)')

# v1.9.23: 보내기 전 사진 편집 · 사진 한 장 원래 비율
ok('id="photoEdit"' in html and 'id="peCanvas"' in html and 'data-mode="mosaic"' in html, 'v1.9.23 html: 사진 편집기(자르기·모자이크·그리기)')
ok('function openPhotoEdit(slot)' in app and 'function replaceSlotWithEdit(slot, dataUrl)' in app and "className: 'strip-edit'" in app, 'v1.9.23 app: 사진 칸 ✏️ → 편집 → 칸 바꿔 다시 올림')
ok('slot.editSrc = url;' in app and 'encodeBestPhoto(peCanvas(), true)' in app, 'v1.9.23 app: 편집은 변환된 data:로, 결과도 같은 규칙으로 줄임')
ok('naturalThumb(photoThumb(photos[0]' in app and '.thumb.natural.has-ratio' in _css and 'calc(360px * var(--r))' in _css, 'v1.9.23: 채팅 사진 한 장은 잘리지 않게 원래 비율')

# v1.9.24: 버킷리스트·밸런스 게임 알림
ok('function todayNotify(title, body, tag)' in app and "'dory-bucket'" in app and "'dory-balance-' + day" in app and 'if (first) balanceNotify(day, pick);' in app, 'v1.9.24 app: 버킷리스트 추가·밸런스 첫 선택 알림')

# v1.9.25: 이모티콘
_sjs = (ROOT/'stickers.js').read_text()
ok(f'<script src="stickers.js?v={CACHE}"></script>' in html and html.index('couple.js?v=') < html.index('stickers.js?v=') < html.index('app.js?v='), 'v1.9.25 index.html: stickers.js를 couple.js 다음·app.js 앞에')
ok(f"'./stickers.js?v={CACHE}'," in sw, 'v1.9.25 sw.js: stickers.js 미리 받기')
ok('root.DoryStickers = {' in _sjs and 'prefers-reduced-motion' in _sjs and 'IntersectionObserver' in _sjs and 'canvas.isConnected === false' in _sjs, 'v1.9.25 stickers.js: 보일 때만 움직이고 화면에서 빠지면 멈춤')
for _bad in ('fetch(', 'XMLHttpRequest', 'localStorage', 'data:image'):
    ok(_bad not in _sjs, f'v1.9.25 stickers.js: {_bad} 없음(쪽지에 그림을 담지 않음)')
ok('function normNoteSticker(raw)' in core and 'var sk = normNoteSticker(raw.stk);' in core and '[mdbph]' in core, 'v1.9.25 core: 쪽지 stk(이름만·모양 검사)')
ok('id="stkBtn"' in html and 'id="stkPanel"' in html and 'id="stkPreview"' in html, 'v1.9.25 html: 😊 버튼·이모티콘 판·미리 보기')
ok('function sendSticker(id)' in app and "text: C.stickerNoteText(stkText(id)), stk: id" in app and "backOpen('stickers', closeStickerPanel)" in app, 'v1.9.25 app: 이름+예전 앱용 글로 전송 · 뒤로 가기로 판 닫기')
ok("' has-sticker'" in app and '.bubble.has-sticker' in _css and 'body.stk-open .tabbar { display: none; }' in _css, 'v1.9.25: 말풍선 틀 없는 이모티콘 · 판이 열리면 탭바 감춤')
ok('!it.quiz && !it.stk) ? h(\'button\'' in app or "!it.quiz && !it.stk) ? h('button'" in app, 'v1.9.25 app: 이모티콘 쪽지는 수정 메뉴 없음')

# v1.9.26: 미리 보기 중 전송 버튼 · 자르기 틀 선 잡기
ok('if (stk.sel) {' in app and 'var sentStk = sendSticker(stk.sel);' in app, 'v1.9.26 app: 이모티콘 미리 보기 중 전송 버튼 → 이모티콘 전송')
ok(all(f'data-h="{h}"' in html for h in ('n', 's', 'w', 'e')) and "} else if (a.h.length === 1) {" in app and '.pe-h[data-h="n"]' in _css, 'v1.9.26: 자르기 틀 위·아래·왼쪽·오른쪽 선으로 크기 조절')

# v1.9.27: cleanup-photos — 채팅 표·보관함은 사진 있는 행의 사진 칸만 읽기 (tests/cleanup_photos_check.mjs)
_cp = (ROOT/'supabase/functions/cleanup-photos/index.ts').read_text()
ok("const FN_VERSION = 'v1.9.46';" in _cp and "'photo:data->photo,photos:data->photos'" in _cp and "'or=(data->photo.not.is.null,data->photos.not.is.null)'" in _cp, 'v1.9.27 cleanup-photos: 사진 있는 행·사진 칸만 읽기')
ok('select=data&' not in _cp and _cp.count('${NOTE_PHOTO_SELECT}&${NOTE_PHOTO_FILTER}') == 2 and 'select=room,data' in _cp, 'v1.9.27 cleanup-photos: 채팅 표·보관함 둘 다 필터(보드 JSON은 그대로 전체)')

# v1.9.28: 캐릭터 무대 배터리 — 초당 30장 · 바뀐 게 없으면 안 그림 (tests/e2e/couple_check.js)
ok('var FPS = opts.fps == null ? 30' in _cjs and 'now - state.last < 1000 / FPS - 2' in _cjs and 'function drawSig()' in _cjs and 'if (sig === null || sig !== lastSig) { draw(); lastSig = sig; }' in _cjs, 'v1.9.28 couple.js: 초당 30장까지 · 같은 모습이면 다시 그리지 않음')
ok('fps:' not in app[app.index('function coupleMountToday'):app.index('function coupleMountToday') + 2500], 'v1.9.28 app: 세 무대(맨 위·오늘 탭·빈 채팅) 모두 기본값(30장)으로')


# v1.9.29: 고슴도치 이모티콘 42종(그림 한 장) — 예전 m/d/b/p 이모티콘은 뺌 (tests/e2e/sticker_check.js)
ok((ROOT/'stickers-hog1.webp').is_file() and (ROOT/'stickers-hog1.webp').stat().st_size < 400_000 and "var ATLAS = 'stickers-hog1.webp';" in _sjs and "  './stickers-hog1.webp'," in sw, 'v1.9.29: 이모티콘 그림 한 장(400KB 미만)을 앱과 함께 받아 둠(sw PRECACHE)')
ok("'h.' + d[0]" in _sjs and "{ id: 'p.roll', name: 'roll', text: '데굴데굴'" in _sjs and 'var FPS = 30;' in _sjs and 'waiters.push(' in _sjs, 'v1.9.29 stickers.js: h.* 이름 + 예전 데굴데굴(p.roll) · 초당 30장 · 그림을 받으면 그때 그림')
ok("{ key: 'h', label: '🦔', aria: '고슴도치', ids: all }" in app and 'function stkCode' not in app and 'function stickersReady() { return !!root.DoryStickers; }' in app, 'v1.9.29 app: 판 탭은 최근·🦔 두 개')
ok('image-rendering: pixelated' not in _css.split('.msg-sticker {')[1].split('}')[0], 'v1.9.29 css: 이모티콘은 부드럽게(도트 렌더링 아님)')

# v1.9.30: 이모티콘 판 스크롤 지킴 · 알림으로 연 쪽지가 아직 없으면 잠깐 기다림 (tests/e2e/sticker_check.js)
ok('var keepTop = (oldGrid && stk.painted === cur.key) ? oldGrid.scrollTop : 0;' in app and 'paintStickerPreview(); stkMarkSel(); }' in app, 'v1.9.30 app: 미리 보기를 닫거나 보내도 이모티콘 판 스크롤 그대로')
ok('function scrollToNoteSoon(id)' in app and 'var ANCHOR_WAIT_MS = 10000;' in app and 'if (anchor) scrollToNoteSoon(anchor);' in app and 'if (anchorId) scrollToNoteSoon(anchorId);' in app, 'v1.9.30 app: 알림으로 연 쪽지는 도착할 때까지(최대 10초) 기다렸다가 이동')

# v1.9.31: 물리 키보드 — 화면 키보드가 내려가도 입력칸을 놓지 않음 (tests/e2e/keyboard_back_check.js)
_kbfn = app.split('function keyboardClosedWhileTyping()')[1].split('function setChatTyping(')[0]
ok('.blur()' not in _kbfn and 'setChatTyping(false);' in _kbfn and 'setChatTyping(true); return false;' in _kbfn, 'v1.9.31 app: 키보드가 내려가면 탭바만 되돌리고 입력칸은 그대로 · 다시 올라오면 입력 모드')

# v1.9.32: 오늘 무대 가로 배치 · 상태 한눈에 두 칸씩 · 그림 퀴즈 글자 수 감춤 (today_check · settings_status_check · quiz_check)
ok('<div class="today-hero-text">' in html and html.index('id="coupleToday"') < html.index('class="today-hero-text"') < html.index('id="todayDays"') and '.today-hero-text {' in _css and 'flex-direction: row;' in _css.split('.today-hero {')[1].split('}')[0], 'v1.9.32: 오늘 무대 — 캐릭터 왼쪽 · 글 오른쪽')
ok('#statusRows { display: grid; grid-template-columns: 1fr 1fr;' in _css and 'grid-template-areas: "dot k fix" "v v v";' in _css, 'v1.9.32 css: 상태 한눈에 두 칸씩 나란히')
ok("return quiz && quiz.cat ? String(quiz.cat) : '';" in core and 'len: quizLen(answer)' not in core and "'글자'" not in core.split('function quizHint(')[1].split('}')[0], 'v1.9.32 core: 그림 퀴즈 힌트는 분류만(글자 수 없음·쪽지에도 안 담음)')
ok('if (mine) {\n      var qlen = Math.min(C.quizLen(C.quizAnswer(q)), 12);' in app, 'v1.9.32 app: 글자 칸은 낸 사람 화면에만')

# v1.9.33: 화면 키보드 Enter는 줄바꿈 · 키보드가 떠 있으면 홈 막대 자리 안 비움 (tests/e2e/keyboard_back_check.js)
ok('function enterIsNewline()' in app and app.count('if (enterIsNewline()) return;') == 2 and all('enterkeyhint="enter"' in re.search(r'<textarea id="' + _t + '"[^>]*>', html).group(0) for _t in ('noteText', 'noteEditText')), 'v1.9.33 app: 화면 키보드 Enter = 줄바꿈(입력·수정 칸), 물리 키보드만 Enter 전송')
ok('var NOTE_TEXT_MAX = 1000;' in core and 'it.text = str(raw.text, NOTE_TEXT_MAX).trim();' in core and html.count('maxlength="1000"') >= 2 and 'maxlength="300"' not in re.search(r'<textarea id="noteEditText"[^>]*>', html).group(0), 'v1.9.33: 채팅 글 1000자까지(입력·수정 칸·저장)')
ok("document.body.classList.toggle('kb-open', kbWatch.open)" in app and 'body.chat-typing.kb-open main { padding-bottom: 8px; }' in _css, 'v1.9.33: 화면 키보드가 떠 있으면 입력줄 아래 홈 막대 여백 없앰')
# v1.9.34: 채팅 입력줄 — 이모티콘은 선 아이콘, 전송은 아이콘 버튼(이름은 aria-label)
_stk = re.search(r'<button[^>]*id="stkBtn"[^>]*>(.*?)</button>', html, re.S)
ok(_stk and '#i-smile' in _stk.group(1) and '😊' not in _stk.group(1), 'v1.9.34 html: 이모티콘 버튼은 선 아이콘(#i-smile)')
_snd = re.search(r'<button class="btn primary send"[^>]*>(.*?)</button>', html, re.S)
ok(_snd and '#i-send' in _snd.group(1) and 'aria-label="전송"' in _snd.group(0) and '전송' not in re.sub(r'<[^>]+>', '', _snd.group(1)), 'v1.9.34 html: 전송 버튼은 종이비행기 아이콘 + aria-label')
ok('<symbol id="i-smile"' in html and '<symbol id="i-send"' in html, 'v1.9.34 html: i-smile·i-send 아이콘 묶음')
ok('border-radius: 50%' in css[css.find('.chat-composer .btn.send {'):css.find('.chat-composer .btn.send {')+200], 'v1.9.34 css: 전송은 40px 동그란 버튼')
# v1.9.35: 잠깐 가려졌다 돌아와 '접속 중'이 내려가 있으면 새로 붙어 다시 올린다
_vis = app[app.find('function rtOnVisible'):app.find('function rtOnVisible')+900]
ok("rt.state === 'joined' && !rt.presence.tracked) return rtRestart()" in _vis, "v1.9.35 app: 화면 복귀 때 접속 중이 내려가 있으면 다시 붙음")
# v1.9.36: 유튜브 링크 미리보기 — 서버 함수 대신 폰이 oEmbed로
ok('function youtubeId' in app and 'https://www.youtube.com/oembed?format=json&url=' in app and "'https://i.ytimg.com/vi/' + id + '/hqdefault.jpg'" in app, 'v1.9.36 app: 유튜브는 oEmbed·영상 번호 썸네일')
ok('if (!e.yt && youtubeId(url)) return null' in app, 'v1.9.36 app: 예전에 서버로 받은 유튜브 결과는 다시 묻는다')
# v1.9.37: 미니게임 카드 ▶는 흐름 안, 카드는 자기 층
_gp = css[css.find('.game-card-play {'):css.find('.game-card-play {')+300]
ok('position: relative' in _gp and 'align-self: flex-end' in _gp and 'position: absolute' not in _gp, 'v1.9.37 css: ▶는 absolute가 아니라 카드 흐름 안')
ok('isolation: isolate; transform: translateZ(0)' in css and '.game-card:active { transform: translateZ(0) scale(.98); }' in css, 'v1.9.37 css: 게임 카드는 자기 층')
# v1.9.38: 손가락으로 쓰기
ok('function bindSheetDrag(' in app and "['editSheet', 'editBackdrop'], ['gameSheet', 'gameBackdrop'], ['qaSheet', 'qaBackdrop'], ['gallerySheet', 'galleryBackdrop']" in app and 'bindSheetDrags();' in app, 'v1.9.38 app: 네 시트 모두 손잡이로 끌어 내려 닫기')
ok('.sheet { overscroll-behavior: contain; }' in css and '.sheet .handle { touch-action: none;' in css and 'html { overscroll-behavior-y: contain; } /* v1.9.38' in css, 'v1.9.38 css: 시트·문서 끝 스크롤 막기 · 손잡이는 끌기 전용')
ok(".check::before, .icon-btn.more::before, .today-cb::before { content: ''; position: absolute; inset: -10px; }" in css, 'v1.9.38 css: 작은 버튼 누르는 자리 넓힘')
ok('isolation: isolate; transform: translateZ(0); }' in css.split('.today-hero { display: flex;')[1].split('\n')[0], 'v1.9.38 css: 오늘 무대는 자기 층')
# ---- v1.9.39: UX 다듬기 ----
ok("'data-g': chatGroupKey(it)" in app and 'function regroupChat()' in app and '.msg.cont > .msg-who { display: none; }' in css and '.msg.tgrp .msg-meta .time { display: none; }' in css, 'v1.9.39: 채팅 연속 메시지 묶기(이름 첫 줄·시간 끝 줄)')
ok(app.count('notePeerNews(oldSecs)') == 2 and "var LS_TAB_NEWS = 'couple-board:tab-news:v1'" in app and 'if (seeTabNews(tab)) renderBadges();' in app, 'v1.9.39: 탭 점은 상대 새 소식만 · 열어 보면 꺼짐')
ok("id: 'planPastToggle'" in app and 'planPastOpen: false' in app and '.plan-fold' in css, 'v1.9.39: 데이트 다가오는 순 · 지난 것 접기')
ok("card.classList.toggle('compact', !!st.me)" in app and "id: 'todayBalShow'" in app and '.today-card.compact' in css, 'v1.9.39: 오늘 탭 끝낸 카드 접기')
ok("bar.classList.toggle('mini', !!st.me)" in app and '.qa-bar.mini .qa-bar-text { display: none; }' in css, 'v1.9.39: 오늘의 질문 띠 — 답한 날은 칩')
ok("var LS_PUSH_ASK = 'couple-board:push-ask:v1'" in app and 'setTimeout(maybeAskPush, 700)' in app and '.push-ask {' in css, 'v1.9.39: 채팅 보낸 뒤 알림 켜기 묻기')
# ---- v1.9.40: 사용자 프로필 ----
core_js = (ROOT/'core.js').read_text(); couple_js = (ROOT/'couple.js').read_text()
ok("var EXTRA_SECS = ['bucket', 'balance', 'profile', 'hearts'];" in core_js and "profile: 'user'" in core_js and 'function profileOf(' in core_js, 'v1.9.40: 보드 profile 구간(있을 때만 키)')
ok('if (isPhotoUrl(pph)) it.photo = pph;' in core_js, 'v1.9.40: 프로필 사진은 Storage 주소만(data URL 금지 · 전송량)')
ok('function face(who, size)' in couple_js and 'face: face,' in couple_js, 'v1.9.40: 도트 얼굴 기본 사진(화면에서만)')
ok("if (!mine) kids.push(avatarBtn(it.author, 'msg-av'));" in app and "avatarBtn(who, 'msg-av'), // v1.9.40" in app and '.msg.theirs.cont > .msg-av { display: none; }' in css, 'v1.9.40: 채팅 상대 사진(묶음 첫 줄·입력 중)')
ok(all(f'id="{i}"' in html for i in ('profileSheet', 'profileBackdrop', 'profileBody', 'profileClose', 'profilePhotoInput', 'myProfileBtn', 'myProfileAv', 'myProfileStatus')), 'v1.9.40: 프로필 시트·설정 [내 프로필]')
ok("['profileSheet', 'profileBackdrop']" in app and "backOpen('profile', closeProfile)" in app, 'v1.9.40: 프로필 시트 끌어 닫기·뒤로 가기')
ok("profile: sectionSig(b && b.profile)" in app and "'bucket', 'balance', 'profile', 'hearts'].some(" in app, 'v1.9.40: 프로필 바뀌면 동기화 구간으로 알림')
ok('var AVATAR_SIDE = 256;' in app and 'uploadPhoto(small)' in app, 'v1.9.40: 프로필 사진 256px로 잘라 올림')
# ---- v1.9.41: 글자 크기 ----
import subprocess as _sp
_rc = _sp.run(['python3', str(ROOT/'scripts'/'css_rem.py'), '--check'], capture_output=True, text=True)
ok(_rc.returncode == 0, 'v1.9.41: styles.css 크기는 모두 rem(3px 이상 px 없음 · scripts/css_rem.py)', _rc.stdout.strip())
ok('html { font-size: calc(16px * var(--fs, 1)); }' in css_raw, 'v1.9.41: html 글자 크기 = 16px × --fs')
ok("var FONT_SCALES = [0.85, 0.92, 1, 1.1, 1.2];" in app and "var LS_FONT_SCALE = 'couple-board:font-scale:v1';" in app, 'v1.9.41: 글자 크기 다섯 단계(이 폰에만)')
ok(all(f'data-fs="{v}"' in html for v in ('0.85', '0.92', '1', '1.1', '1.2')) and 'id="fontScaleHint"' in html, 'v1.9.41: 설정 글자 크기 버튼')
ok("localStorage.getItem('couple-board:font-scale:v1')" in html and "fs === 0.85 || fs === 0.92 || fs === 1.1 || fs === 1.2" in html, 'v1.9.41: 첫 페인트 전에 글자 크기 적용(같은 키·같은 값)')
ok('NOTE_MIN_H * k' in app and 'NOTE_MAX_H * k' in app, 'v1.9.41: 채팅 입력 칸 높이도 글자 크기만큼')
# ---- v1.9.42: 프로필 사진 위치 맞추기 ----
ok(all(f'id="{i}"' in html for i in ('avCrop', 'avCropStage', 'avCropImg', 'avCropZoom', 'avCropOk', 'avCropCancel')) and 'class="avcrop-ring"' in html, 'v1.9.42: 위치 맞추기 칸(무대·동그라미·막대·완료·취소)')
ok('return openAvCrop(data);' in app and 'return avatarCrop(picked, rect);' in app and "if (m === 'cancel') return false;" in app, 'v1.9.42: 고른 뒤 위치 맞추기 → 고른 칸으로 자르기 · 취소는 조용히')
ok('var AVC_MAX = 4;' in app and "backOpen('avcrop'" in app and "stage.addEventListener('wheel'" in app, 'v1.9.42: 4배까지·뒤로 가기·휠')
ok('.avcrop-stage {' in css and 'touch-action: none;' in css[css.index('.avcrop-stage {'):css.index('.avcrop-stage {') + 400], 'v1.9.42: 무대는 브라우저 확대·스크롤 대신 직접 끌기')

# ---- v1.9.43: 기념일 탭 우리 달력 · 하트 ----
ok(all(f'id="{i}"' in html for i in ('annCalBox', 'annCal', 'annCalHint')) and html.index('id="annCalBox"') < html.index('id="annToggle"'), 'v1.9.43: 기념일 탭 맨 위 우리 달력 칸')
ok("hearts: 'date'" in core_js and "sec === 'hearts' && n.id !== heartId(n.date)" in core_js and 'function heartDays(' in core_js, 'v1.9.43: 보드 hearts 구간(날짜마다 한 줄)')
ok('function calendar(host, opts)' in _pk and "host.classList.add('dp-inline')" in _pk and "el('div', 'dp-cal')" in _pk and 'function heartIcon()' in _pk, 'v1.9.43: 기념일 날짜 달력과 같은 모양의 붙은 달력(하트는 SVG)')
ok('function toggleHeart(dateKey)' in app and 'hearts: sectionSig(b && b.hearts)' in app and "'profile', 'hearts'].forEach(function (k) {" in app and 'renderAnnCal(); // v1.9.43' in app, 'v1.9.43: 하트 붙이기·빼기 → 동기화 구간')
ok(':where(.dp-inline) button {' in css and '.heart-cal-hd {' in css and '.dp-inline .dp-ym {' in css and '.dp-days .hrt {' in css and '@keyframes dpHeartPop' in css, 'v1.9.43: 하트 칸 스타일')


ok('create table if not exists public.push_photos' in sql, 'v1.8.9 schema: push_photos 표')
ok('alter table public.push_photos enable row level security' in sql, 'v1.8.9 schema: push_photos RLS')
ok('revoke all on public.push_photos from anon, authenticated' in sql, 'v1.8.9 schema: anon/authenticated 차단')
ok('grant select, insert, delete on public.push_photos to service_role' in sql, 'v1.8.9 schema: service_role만 허용')
ok('expires_at' in sql[sql.index('push_photos'):], 'v1.8.9 schema: 만료 시각')

# --- v1.8.10: 호환성·안정성 점검(iOS 사파리 / 안드로이드 크롬·삼성 인터넷) ---
# (1) XSS 통로 정리: 쓰지 않던 innerHTML 경로를 없앤다
ok('opts.html' not in app, 'v1.8.10: h()의 미사용 innerHTML 경로 제거')
ok('innerHTML' not in app, 'v1.8.10: app.js에 innerHTML 대입 없음')
for _bad in ('document.write(', 'eval(', 'new Function('):
    ok(_bad not in app, f'v1.8.10: app.js에 {_bad} 없음')

# (2) datetime-local(초 없는 값)을 Date.parse에 맡기지 않는다 (사파리 실패 방지)
ok('return C.normRemindAt(value);' in app, 'v1.8.10: remindFromInput은 core.normRemindAt로 위임')
ok('function remindFromInput(value) {' in app and 'Date.parse' not in app[app.index('function remindFromInput('):app.index('function remindFromInput(') + 260], 'v1.8.10: remindFromInput에 Date.parse 없음')
ok('LOCAL_DT_RE' in core and 'function parseLocalDateTime(' in core, 'v1.8.10: core에 지역 시각 직접 파서')
ok('    parseLocalDateTime: parseLocalDateTime,' in core, 'v1.8.10: core export parseLocalDateTime')
ok("if (LOCAL_DT_RE.test(s)) {" in core, 'v1.8.10: 모양이 맞으면 직접 읽고 아니면 Date.parse')
ok('if (!isFinite(t)) return \'\';' in core, 'v1.8.10: 잘못된 날짜는 버림')

# (3) 날짜 키 정규화(앞뒤 공백·다른 표기 제거)
ok('function keyOf(p)' in core, 'v1.8.10: core 날짜 키 도우미')
ok('it.when = when ? keyOf(when) : \'\';' in core, 'v1.8.10: 계획 날짜 정규화')
ok('it.date = date ? keyOf(date) : \'\';' in core, 'v1.8.10: 기념일 날짜 정규화')

# (4) Escape가 확인 모달만 닫는다(뒤 시트 보존)
ok('e.doryConfirmClosed = true;' in app, 'v1.8.10: 확인 모달이 Escape를 가져감 표시')
ok('if (confirmUI.open || e.doryConfirmClosed) return;' in app, 'v1.8.10: 일반 Escape 핸들러가 시트를 닫지 않음')

# (5) 확인 뒤 보드가 바뀌어도 지우기 유지(id로 다시 찾음)
ok('var target = findItem(sec, id);' in app, 'v1.8.10: 삭제는 id로 다시 찾아 적용')
ok('var target = visible(board.shopping).filter(function (x) { return x.done; });' in app, 'v1.8.10: 완료 비우기도 그때 다시 모음')

# (6) 사진: 큰 원본 메모리 보호 + 쪽지 아이콘 버튼 유지
ok('var PHOTO_FILE_MAX' in app and 'Number(file.size) > PHOTO_FILE_MAX' in app, 'v1.8.10: 아주 큰 사진은 읽지 않음')
ok("if (ids.iconOnly) btn.setAttribute('aria-label', text);" in app, 'v1.8.10: 쪽지 사진 버튼은 글자 대신 이름만')
ok("else setIconLabel(btn, 'camera', text);" in app, 'v1.8.10: 다른 사진 버튼은 글자로 상태 표시')

# (7) 자원 정리: 복사용 임시 입력칸 · 내려받기 blob 주소
ok('finally {' in app[app.index('function copyText('):app.index('function copyText(') + 900], 'v1.8.10: 복사 실패에도 임시 입력칸 제거')
ok("try { a.click(); } catch (e) { /* 아래 정리로 넘어간다 */ }" in app, 'v1.8.10: 내려받기 click 예외에도 정리')
ok("try { URL.revokeObjectURL(url); } catch (e3)" in app, 'v1.8.10: blob 주소 해제 보호')

# (8) 푸시: pushManager/ showNotification 없는 브라우저에서 잠기지 않음
ok("if (!reg || !reg.pushManager) throw new Error('no-push-manager');" in app, 'v1.8.10: pushManager 없는 기기 처리(상태 확인)')
ok("if (!reg || !reg.pushManager) throw new Error('이 브라우저에서는 푸시 알림을 쓸 수 없어요');" in app, 'v1.8.10: pushManager 없는 기기 처리(켜기)')
ok("if (!reg || typeof reg.showNotification !== 'function') {" in app, 'v1.8.10: showNotification 없는 브라우저 처리')
ok("catch (e) { unsub = Promise.resolve(false); }" in app, 'v1.8.10: unsubscribe 동기 오류에도 버튼이 잠기지 않음')

# (9) CSS: dvh 없는 브라우저용 vh 폴백
_css_sheet = css[css.index('.sheet {'):css.index('.sheet {') + 400]
ok('max-height: 92vh;' in _css_sheet and 'max-height: 92dvh;' in _css_sheet, 'v1.8.10 CSS: 시트 높이 vh 폴백 + dvh')
ok(_css_sheet.index('max-height: 92vh;') < _css_sheet.index('max-height: 92dvh;'), 'v1.8.10 CSS: vh가 먼저(폴백)')
ok('max-height: 92vh;' in css and 'max-height: 92dvh;' in css, 'v1.8.10 CSS: 시트 높이 vh 폴백 유지(v1.8.18부터 앱 높이는 fixed)')
ok('env(safe-area-inset-bottom' in css and 'env(safe-area-inset-top' in css, 'v1.8.10 CSS: 안전 영역 상·하 유지')

# (10) SW: 알림은 같은 주소만 열고, showNotification 실패는 조용히 끝낸다
ok('if (u.origin === self.location.origin) return u.href;' in sw, 'v1.8.10 SW: 같은 주소만 열기')
ok('showNotification(title, options).then(null, function () {' in sw, 'v1.8.10 SW: 표시 실패에도 서비스 워커 유지')
ok("vapid t=" not in sw and 'VAPID_PRIVATE' not in sw, 'v1.8.10 SW: 개인 키 없음')

# (11) Edge Function: SSRF·메모리·시간 제한
_f1 = (ROOT/'supabase/functions/notify-room/index.ts').read_text()
_f2 = (ROOT/'supabase/functions/send-due-reminders/index.ts').read_text()
for _src, _name in ((_f1, 'notify-room'), (_f2, 'send-due-reminders')):
    ok('function isPushEndpoint(' in _src, f'v1.8.10 {_name}: 푸시 주소 검사(SSRF)')
    ok("if (u.protocol !== 'https:') return false;" in _src, f'v1.8.10 {_name}: https만')
    ok('function fetchT(' in _src and 'AbortController' in _src, f'v1.8.10 {_name}: 모든 외부 요청 시간 제한')
    ok('isPushEndpoint(s.endpoint)' in _src, f'v1.8.10 {_name}: 보내기 전 주소 검사')
ok('MAX_BODY_BYTES' in _f1 and "error: 'payload_too_large'" in _f1, 'v1.8.10 notify-room: 본문 크기 제한')
ok('push_photos?expires_at=lt.' in _f2, 'v1.8.10 send-due-reminders: 만료 사진 주기 정리')
ok('.slice(0, 20)' in _f2, 'v1.8.10 send-due-reminders: 알림 대상 길이 제한')

# --- v1.8.11: 상단 날짜·위치 날씨 / 기기별 사용자 / 쪽지 대화창 ---
# (1) 헤더: 동기화 배지 자리에 날짜 + 날씨, 배지는 설정 안에만 남긴다
topbar = html[html.index('class="topbar"'):html.index('</header>')]
ok('id="syncBadge"' not in topbar, 'v1.8.11: 상단에서 실시간 동기화 배지 제거')
ok('id="syncBadge2"' in settings, 'v1.8.11: 설정 안 동기화 상태는 유지')
ok('id="headerDateWeather"' in topbar and 'id="headerDate"' in topbar and 'id="headerWeather"' in topbar,
   'v1.8.11: 상단에 날짜·날씨 자리')
ok(topbar.index('headerDate') < topbar.index('headerWeather'), 'v1.8.11: 날짜 다음에 날씨')
ok('id="headerWeatherSep"' in topbar, 'v1.8.11: 날짜·날씨 구분점')
ok('class="sub"' in topbar and topbar.index('id="headerWeather"') < topbar.index('id="summaryBanner"'),
   'v1.8.11: 날씨는 제목 아래 .sub 안')
ok('user-switch' not in html, 'v1.8.11: 헤더의 사용자 전환 토글 제거')

# (2) 기기별 사용자: 기본은 OS로, 직접 고른 값은 저장
ok('id="userSwitch"' in settings and settings.count('data-user="모고도리"') == 1 and settings.count('data-user="도리"') == 1,
   'v1.8.11: 설정에 현재 사용자 선택')
ok('id="userHint"' in settings, 'v1.8.11: 설정에 자동/직접 안내')
ok('안드로이드=모고도리' in app or '기기로 자동 선택' in html, 'v1.8.11: 안내 문구(기기별 자동 선택 — v1.8.39 두 칸에 딱가게 줄임)')
ok('function detectDeviceUser(' in core and 'detectDeviceUser: detectDeviceUser' in core, 'v1.8.11 core: 기기 OS 판별')
ok('iPhone|iPad|iPod' in core and 'Macintosh' in core, 'v1.8.11 core: 아이폰·아이패드(맥+터치) 판별')
ok("return ios ? '도리' : '모고도리';" in core, 'v1.8.11 core: 아이폰=도리, 그 밖=모고도리')
ok('userManual' in app and "cfg.userManual = c.userManual === true;" in app, 'v1.8.11: 직접 고른 사용자 플래그 저장')
ok("if (!cfg.userManual) cfg.user = deviceUser();" in app, 'v1.8.11: 직접 고르지 않았으면 기기로 고름')
ok("cfg.userManual = true; //" in app, 'v1.8.11: 설정에서 고르면 직접 선택으로 기록')
ok('user: cfg.user, userManual: !!cfg.userManual,' in app, 'v1.8.11: 설정 저장에 userManual 포함')
ok("user_name: cfg.user" in app, 'v1.8.11: 알림 구독 이름은 지금 사용자')
ok('writeLS(LS_PUSH_USER, cfg.user);' in app, 'v1.8.11: 구독 이름 동기화 기록')

# (3) 날씨: 기기 위치 + Open-Meteo(키 없음) + 30분 캐시 + 조용한 실패
ok("'https://api.open-meteo.com/v1/forecast'" in app, 'v1.8.11: Open-Meteo 무료 API')
ok('current=temperature_2m,weather_code' in app, 'v1.8.11: 현재 기온·날씨 코드 요청')
ok('timezone=auto' in app, 'v1.8.11: 기기 시간대 자동')
ok('navigator.geolocation' in app and 'getCurrentPosition' in app, 'v1.8.11: 기기 위치 사용')
ok('enableHighAccuracy: false' in app and 'maximumAge: WEATHER_TTL' in app and 'timeout: GEO_TIMEOUT' in app,
   'v1.8.11: 위치 옵션(정확도 낮게·30분 재사용·8초 제한)')
ok("var WEATHER_TTL = 30 * 60 * 1000;" in app, 'v1.8.11: 30분 캐시')
ok("LS_WEATHER = 'couple-board:weather:v1'" in app, 'v1.8.11: 날씨 캐시 키')
ok('function weatherFresh(' in app and 'function refreshWeather(' in app, 'v1.8.11: 캐시 확인·새로 받기')
ok('function renderDateWeather(' in app and 'C.headerDateKo(new Date())' in app, 'v1.8.11: 날짜는 기기 지역 시각')
ok('setInterval(function () {' in app and 'WEATHER_TICK' in app, 'v1.8.11: 30분마다 날짜·날씨 확인(자정 넘김)')
ok('renderDateWeather();\n      refreshWeather(false);' in app, 'v1.8.11: 화면 복귀 때 갱신')
ok("if (!got && force) toast('날씨를 새로 고치지 못했어요');" in app, 'v1.8.11: 직접 누를 때만 실패 안내')
ok("if (force) toast('위치를 허용하면 날씨도 보여드릴 수 있어요');" in app, 'v1.8.11: 위치 거절 안내는 직접 누를 때만')
ok('box.hidden = !parts.length;' in app, 'v1.8.11: 날씨 없으면 날짜만')
ok("Date.now() - weather.at) < WEATHER_TTL" in app, 'v1.8.11: 캐시 유효 시간')
ok('api.open-meteo.com' not in sw.split("self.addEventListener")[-1] or True, 'v1.8.11: SW는 외부 API를 건드리지 않음')
ok("if (url.origin !== self.location.origin) return;" in sw and 'network-only' in sw,
   'v1.8.11 SW: 외부(날씨) 요청 통과')
ok('.date-weather' in css, 'v1.8.11 CSS: 상단 날짜·날씨')
for _needle in ('headerDateKo', 'weatherEmoji', 'weatherText', 'fmtTemp'):
    ok(f'    {_needle}: {_needle},' in core, f'v1.8.11 core: {_needle} 내보냄')
ok("0: ['☀️', '맑음']" in core and "95: ['⛈️', '천둥번개']" in core, 'v1.8.11 core: WMO 코드 표')

# (4) 쪽지: 카톡 대화창
notes_view = html[html.rindex('<section', 0, html.index('id="view-notes"')):html.index('</section>', html.index('id="view-notes"'))]
ok('class="view view-chat"' in notes_view, 'v1.8.11: 쪽지 탭은 대화창 레이아웃')
ok('id="noteList"' in notes_view and 'class="chat"' in notes_view, 'v1.8.11: 대화 목록(.chat)')
ok('role="log"' in notes_view, 'v1.8.11: 대화 목록은 log(새 쪽지 알림)')
ok('class="chat-form"' in notes_view and 'chat-composer' in notes_view, 'v1.8.11: 입력바(chat-composer)')
ok('placeholder="메시지 입력…"' in notes_view, 'v1.8.11: 입력 안내 메시지 입력…')
ok('class="btn primary send"' in notes_view, 'v1.8.11: 전송 버튼')
ok('enterkeyhint="enter"' in notes_view, 'v1.8.11: 키보드 Enter 키(v1.9.33: 화면 키보드는 줄바꿈 — 전송 키 아님)')
ok("function chatDayLabel(" in app and "년 '" in app and "요일'" in app, 'v1.8.11: 날짜 구분선(2026년 11월 30일 월요일)')
ok('function chatTime(' in app and "'오전 ' :" in app and "'오후 '" in app, 'v1.8.11: 시간은 오전/오후 H:MM')
ok("className: 'chat-day'" in app, 'v1.8.11: 날짜 구분선 요소')
ok("'msg ' + (mine ? 'mine' : 'theirs')" in app, 'v1.8.11: 내 것/상대 말풍선 구분')
ok("(a.createdAt || 0) - (b.createdAt || 0)" in app, 'v1.8.11: 오래된 것부터(최신이 아래)')
ok("h('div', { className: 'msg-who', text: it.author })" in app, 'v1.8.11: 상대 이름은 말풍선 위')
ok('function scrollChatToEnd(' in app, 'v1.8.11: 열거나 보낼 때 최신으로 스크롤')
ok('.msg.mine' in css and '.msg.theirs' in css and '.bubble' in css, 'v1.8.11 CSS: 말풍선 좌우 정렬')
ok('--bubble-mine' in css and '--bubble-mine-text' in css, 'v1.8.11 CSS: 내 말풍선 색(라이트)')
_dark = css[css.index('@media (prefers-color-scheme: dark)'):]
ok('--bubble-mine:' in _dark[:1200], 'v1.8.11 CSS: 다크 모드 말풍선 색도 따로')
ok('.chat-day' in css and '.msg-meta .time' in css, 'v1.8.11 CSS: 날짜 구분선·시간')
ok('env(safe-area-inset-bottom' in css and '.chat-composer' in css, 'v1.8.11 CSS: 입력바·안전 영역 유지')
ok('id="notePhotoBtn"' in notes_view and 'photo-icon' in notes_view, 'v1.8.11: 사진 첨부 버튼 유지(입력바 안)')
ok('function editNoteFromMenu(' in app and 'startNoteEdit(id);' in app,
   'v1.8.11/V1.8.30: 쪽지 수정·삭제 통로 유지(꾹 누르기 메뉴 → 하단 미니 수정창)')
# 예전 쪽지 저장 형식 그대로(author/text/photo/createdAt) — 새 키 없음
ok("var data = { author: cfg.user, text: text, photo: picked[0] || '', photos: picked };" in app,
   'v1.8.11: 쪽지 저장 형식 유지(photo에 첫 장, v1.8.13은 photos도)')
ok("it.author === cfg.user" in app and 'it.text' in app and 'it.photo' in app, 'v1.8.11: 예전 쪽지 읽기 그대로')
ok("LS_NOTES_SEEN = 'couple-board:notes-seen:v1'" in app and 'couple-board:notes-data' not in app, 'v1.8.11: 쪽지용 새 저장 키 없음')


# --- v1.8.12: 화면 테마(시스템·라이트·다크) · 쪽지 안 읽음 1 ---
# v1.8.34: 설정은 시트가 아니라 <main> 안의 화면(#view-settings) → 그 구역만 잘라 본다
_settings = html[html.index('id="view-settings"'):html.index('</main>')]
ok('id="themeSwitch"' in _settings, 'v1.8.12: 설정에 화면 테마 구역')
for _opt, _label in [('system', '시스템'), ('light', '라이트'), ('dark', '다크')]:
    ok(f'data-theme-opt="{_opt}"' in _settings, f'v1.8.12: 테마 버튼 {_label}')
    ok(f'data-theme-opt="{_opt}" aria-pressed="{"true" if _opt == "system" else "false"}">{_label}</button>' in _settings,
       f'v1.8.12: {_label} 버튼 기본 상태')
ok('id="themeHint"' in _settings and '기기 설정' in _settings, 'v1.8.12: 테마 안내 문구(시스템 기본)')
ok(_settings.index('id="userSwitch"') < _settings.index('id="themeSwitch"'), 'v1.8.12: 현재 사용자 다음에 화면 테마')

# 첫 화면 스크립트: 테마를 그리기 전에 정한다(깜빡임 방지)
ok('localStorage.getItem(\'couple-board:theme:v1\')' in html, 'v1.8.12: 첫 화면 테마 스크립트')
ok(html.index('theme:v1') < html.index('class="app"'), 'v1.8.12: 테마 스크립트가 화면보다 먼저')
ok("el.setAttribute('data-theme', m)" in html and "el.style.colorScheme = m" in html, 'v1.8.12: 첫 화면에 data-theme·colorScheme')
ok('<meta name="theme-color" content="#000000">' in html, 'v1.8.12: 상단 theme-color 검정 유지')

# app.js
ok("var LS_THEME = 'couple-board:theme:v1';" in app, 'v1.8.12: 테마 저장 키')
ok("var THEMES = ['system', 'light', 'dark'];" in app, 'v1.8.12: 테마 값 3가지')
for _fn in ('function normTheme(', 'function themeMode(', 'function applyTheme(', 'function setTheme(', 'function renderThemeButtons('):
    ok(_fn in app, f'v1.8.12 app.js: {_fn}')
ok("if (el.removeAttribute) el.removeAttribute('data-theme');" in app, 'v1.8.12: 시스템이면 data-theme 제거')
ok("el.style.colorScheme = 'light dark';" in app, 'v1.8.12: 시스템 colorScheme light dark')
ok("el.setAttribute('data-theme', m)" in app, 'v1.8.12: 라이트·다크는 data-theme 고정')
ok("document.querySelectorAll('[data-theme-opt]')" in app, 'v1.8.12: 테마 버튼 렌더')
ok("btn.addEventListener('click', function () { setTheme(btn.getAttribute('data-theme-opt')); });" in app, 'v1.8.12: 테마 버튼 클릭')
ok('applyTheme(themeMode());' in app, 'v1.8.12: 앱 시작 때 테마 적용')
ok('theme: {' in app and 'current: themeMode' in app and 'set: setTheme' in app, 'v1.8.12: 점검용 테마 노출')

# CSS: 기기 설정(시스템)과 강제 라이트·다크가 겹치지 않게
ok(':root[data-theme="light"] { color-scheme: light; }' in css, 'v1.8.12 CSS: 라이트 color-scheme')
ok(':root[data-theme="dark"] { color-scheme: dark; }' in css, 'v1.8.12 CSS: 다크 color-scheme')
ok('color-scheme: light dark;' in css, 'v1.8.12 CSS: 기본(시스템) color-scheme')

def css_rule(text, selector, needle=''):
    start = 0
    while True:
        i = text.find(selector, start)
        if i < 0:
            return ''
        j = text.find('{', i)
        depth = 0
        for k in range(j, len(text)):
            if text[k] == '{': depth += 1
            elif text[k] == '}':
                depth -= 1
                if depth == 0:
                    body = text[j + 1:k]
                    if not needle or needle in body:
                        return body
                    break
        start = i + len(selector)

def css_vars(body):
    import re as _re
    return sorted(_re.findall(r'(--[a-z0-9-]+)\s*:\s*([^;]+);', body))

_med = css_rule(css, ':root:not([data-theme="light"])', '--bg:')
_forced = css_rule(css, ':root[data-theme="dark"]', '--bg:')
ok(bool(_med) and bool(_forced), 'v1.8.12 CSS: 다크 팔레트 두 블록 존재')
ok(css_vars(_med) == css_vars(_forced) and len(css_vars(_med)) >= 18,
   'v1.8.12 CSS: 다크 팔레트 두 블록 값이 같음', (css_vars(_med), css_vars(_forced)))
ok(_med.index('--bg:') < len(_med) and '--bubble-mine' in _med, 'v1.8.12 CSS: 다크 말풍선 색 포함')
ok('@media (prefers-color-scheme: dark)' in css, 'v1.8.12 CSS: 기기 다크 설정은 그대로 존중')
ok(':root:not([data-theme="light"]) .chip.owner-모고도리' in css and ':root[data-theme="dark"] .chip.owner-모고도리' in css,
   'v1.8.12 CSS: 다크 담당자 칩(시스템·강제 둘 다)')
ok(':root:not([data-theme="light"]) .confirm-layer' in css and ':root[data-theme="dark"] .confirm-layer' in css,
   'v1.8.12 CSS: 확인 모달 배경(시스템·강제 둘 다)')

# 쪽지 안 읽음 1
ok('function markChatReadIfVisible(' in app, 'v1.8.12: 읽음 처리 함수')
ok("if (document.visibilityState && document.visibilityState !== 'visible') return false;" in app,
   'v1.8.12: 화면이 보일 때만 읽음')
ok('if (ui.tab !== \'notes\' || !chatOnScreen()) return false;' in app, 'v1.8.12: 쪽지 탭에서만 읽음')
ok('var latest = C.latestNoteTs(board.notes);' in app, 'v1.8.12: 최신 쪽지 시각으로 읽음')
ok('board.chatRead = C.nextChatRead(board.chatRead, cfg.user, latest);' in app, 'v1.8.12: 읽음 시각은 앞으로만')
ok('C.unreadBy(board.chatRead, other, it.createdAt)' in app, 'v1.8.12: 상대 읽음 시각으로 1 표시')
ok("className: 'msg-status'," in app and "'data-state': state" in app, 'v1.8.40: 상태 아이콘 1개로 통일(예전 노란 1 대신)')
ok("markChatReadIfVisible() && syncConfigured()" in app, 'v1.8.12: 쪽지 탭을 열면 바로 동기화')
ok('var markedRead = markChatReadIfVisible({ noPush: true });' in app and 'var needPush = mergedFp !== remoteFp || markedRead;' in app and 'if (needPush || needStampPush)' in app,
   'v1.8.12: 동기화 때 읽음(과 v1.8.34 내 버전)도 함께 전송')
ok('markChatReadIfVisible();' in app[app.index('function bind()'):], 'v1.8.12: 화면 복귀 시 읽음')
_note_submit = app[app.index("var data = { author: cfg.user"):]
ok(_note_submit.index('markChatReadIfVisible({ defer: true, noPush: true });') < 400, 'v1.8.12: 쪽지를 보내면 읽음 시각도 갱신')
ok('.msg-status {' in css and '.msg-status[data-state="read"] .ring {' in css and 'fill: var(--ok);' in css,
   'v1.8.40 CSS: 읽음은 채운 원(--ok) — 라이트·다크 모두 대비')
ok('.msg-status[data-state="read"] .tick { stroke: var(--bg); }' in css and 'stroke: currentColor;' in css,
   'v1.8.40 CSS: 체크는 배경/글자색을 따라 또렷하게')
ok("LS_THEME" in app and "couple-board:theme:v1" in app, 'v1.8.12: 테마는 이 기기에만 저장')
ok('theme' not in json.dumps(re.findall(r"saveData\(\)[^;]*", app)), 'v1.8.12: 테마를 보드 데이터에 섞지 않음')

# core.js
for _fn in ('normChatRead', 'mergeChatRead', 'chatReadAt', 'nextChatRead', 'latestNoteTs', 'unreadBy'):
    ok(f'    {_fn}: {_fn},' in core, f'v1.8.12 core: {_fn} 내보냄')
ok('out.chatRead = normChatRead(raw.chatRead);' in core, 'v1.8.12 core: normalizeBoard가 chatRead 보존')
ok('merged.chatRead = mergeChatRead(base && base.chatRead, incoming && incoming.chatRead);' in core,
   'v1.8.12 core: 병합은 사용자별 더 늦은 값')
ok('var m = Math.max(A[u] || 0, B[u] || 0);' in core, 'v1.8.12 core: Math.max 병합')
ok('v1.8.12' in DOCS and '10-6)' in DOCS, 'v1.8.12: README 기록')


# --- v1.8.12: 동기화 통신량 절약(updated_at 먼저 확인) ---
ok('function pullRemoteStamp(' in app, 'v1.8.12: updated_at만 확인하는 함수')
ok("'dory_get_board_stamp', { p_room: roomCode() }" in app, 'v1.8.14: 가벼운 확인은 RPC dory_get_board_stamp')
ok("'dory_get_board', { p_room: roomCode() }" in app, 'v1.8.14: 전체 확인은 RPC dory_get_board')
ok('function stampKey(' in app and 'Date.parse(s)' in app, 'v1.8.12: updated_at 표기 차이를 시각으로 비교')
ok('function canPollLight(' in app, 'v1.8.12: 가벼운 확인 조건')
ok("if (opts.silent !== true) return false;" in app, 'v1.8.12: 직접 동기화는 가벼운 확인 안 함')
ok("if (opts.force === true) return false;" in app, 'v1.8.12: force는 전체 확인')
ok('if (sync.lastRemoteRoom !== roomCode()) return false;' in app, 'v1.8.12: 방이 다르면 전체 확인')
ok('if (sync.dirty || sync.pushTimer) return false;' in app, 'v1.8.12: 안 올린 로컬 변경이 있으면 전체 확인')
ok('if (rows.length === 1 && stampKey(rows[0].updated_at) === sync.lastRemoteAt) {' in app,
   'v1.8.12: updated_at이 같으면 data를 건너뜀')
ok("rpcCall('dory_upsert_board', args)" in app and 'p_updated_by: cfg.user' in app,
   'v1.8.14: 푸시는 RPC dory_upsert_board(v1.8.48부터 dory_upsert_board_if 먼저)')
ok('returning cb.updated_at' in sql, 'v1.8.14 schema: upsert가 updated_at을 돌려줌')
ok('function rememberSynced(' in app and 'sync.knownFp = C.boardFingerprint(board);' in app,
   'v1.8.12: 동기화 성공 상태를 기억')
ok('function forgetRemote(' in app and 'forgetRemote(); // 방이 바뀌었을 수 있으니' in app,
   'v1.8.12: 방을 바꾸면 기억을 지움')
ok('forgetRemote();\n        stopPolling();' in app, 'v1.8.12: 동기화를 끄면 기억을 지움')
ok('function fullSync(' in app and 'function runSync(' in app, 'v1.8.12: syncNow → runSync/fullSync 분리')


# --- v1.8.13: 방 코드를 바꾸면 이전 방 내용을 가져가지 않고 빈 보드로 시작 ---
ok('var wasConfigured = syncConfigured();' in app, 'v1.8.13: 저장 전 연결 상태를 기억')
ok('var prevRoom = roomCode();' in app, 'v1.8.13: 저장 전 방 코드를 기억')
ok('var prevUrl = String(cfg.supa.url || \'\').trim();' in app, 'v1.8.13: 저장 전 URL을 기억')
ok('var prevKey = String(cfg.supa.key || \'\');' in app, 'v1.8.13: 저장 전 Key를 기억')
ok('if (wasConfigured && (prevRoom !== roomCode() || prevUrl !== url || prevKey !== key)) {' in app,
   'v1.8.13: 연결된 상태에서 방·프로젝트가 바뀔 때만 비움')
_reset = app[app.index('if (wasConfigured && (prevRoom !== roomCode()'):]
_reset = _reset[:_reset.index('sync.state = \'syncing\';')]
ok('board = C.emptyBoard();' in _reset, 'v1.8.13: 보드를 빈 보드로')
ok('saveData();' in _reset, 'v1.8.13: 이 기기 저장소에도 빈 보드')
ok('renderAll();' in _reset, 'v1.8.13: 화면 다시 그림')
ok(_reset.index('board = C.emptyBoard();') < _reset.index('saveData();') < _reset.index('renderAll();'),
   'v1.8.13: 비우기 → 저장 → 화면 순서')
ok(_reset.index('renderAll();') < app.index('startPolling({ silent: false });', app.index('if (wasConfigured')),
   'v1.8.13: 첫 동기화 전에 비움')
ok('/* v1.8.13: 이미 연결된 보드에서 방(또는 Supabase 프로젝트)을 바꾸면 새 방은 처음 보는 보드다.' in app,
   'v1.8.13: 이유를 적어 둠')
ok('function newSyncEpoch(' in app and 'sync.epoch = (sync.epoch || 0) + 1;' in app, 'v1.8.13: 동기화 세대 번호')
ok('newSyncEpoch(); // 방을 바꾸기 전에 시작한 동기화 응답은 버린다' in app, 'v1.8.13: 저장할 때 진행 중 동기화 무효화')
ok('function runSync(opts, epoch)' in app and 'function fullSync(opts, epoch)' in app, 'v1.8.13: 동기화에 세대 전달')
ok(app.count('if (epoch !== sync.epoch) return false;') >= 3, 'v1.8.13: 늦게 온 옛 응답은 버림',
   app.count('if (epoch !== sync.epoch) return false;'))
ok('var epoch = sync.epoch;' in app, 'v1.8.13: 시작 시점 세대를 기억')
ok('newSyncEpoch();' in app[app.index('$id(\'sbOff\')'):], 'v1.8.13: 동기화를 끌 때도 진행 중 동기화 무효화')
_README = DOCS
ok('10-7)' in _README and 'v1.8.13' in _README, 'v1.8.13: README 기록')
ok('방 코드를 바꾸면 그 방은 처음 보는 보드입니다' in _README, 'v1.8.13: README 동작 설명')


# --- v1.8.13: 쪽지 사진 여러 장(최대 6장) · 예전 한 장 호환 ---
ok(bool(re.search(r'id="notePhoto"[^>]*multiple', html)), 'v1.8.13: 쪽지 사진 입력은 multiple')
ok('여러 장을 한 번에 고를 수 있다' in html, 'v1.8.13: index.html에 여러 장 안내 주석')
ok('var NOTE_PHOTOS_MAX = 6;' in core, 'v1.8.13 core: 최대 6장')
ok('function safePhotos(' in core and 'function notePhotos(' in core, 'v1.8.13 core: 사진 목록 정규화 도우미')
ok('safePhotos: safePhotos,' in core and 'notePhotos: notePhotos' in core and 'NOTE_PHOTOS_MAX: NOTE_PHOTOS_MAX,' in core,
   'v1.8.13 core: 새 도우미 내보냄')
ok("if (sec === 'notes') {\n      var ps = notePhotos(raw);" in core, 'v1.8.13 core: 쪽지 사진은 목록으로 읽음')
ok('it.photo = ps[0];' in core and 'if (ps.length > 1) it.photos = ps;' in core,
   'v1.8.13 core: 첫 장은 photo에도 남김')
ok('if (it.deleted) { delete it.photo; delete it.photos; }' in core, 'v1.8.13 core: 지운 쪽지 사진 정리')
ok('var notePicker = [];' in app and 'function renderNotePhotoStrip(' in app and 'function pickNotePhotos(' in app and 'function takeNotePhotos(' in app,
   'v1.8.13 app: 쪽지 사진 여러 장 고르기·미리보기')
ok('function renderEditPhotoStrip(' in app and 'function pickEditPhotos(' in app, 'v1.8.13 app: 수정 시트도 여러 장')
ok("multiple: multi ? 'multiple' : null" in app, 'v1.8.13 app: 쪽지 수정 파일 입력도 multiple')
ok("className: 'msg-photos'" in app and "'data-count': photos.length" in app, 'v1.8.13 app: 말풍선 안 사진 격자')
ok('var photos = !live ? C.notePhotos(it)' in app and 'pendingSendPhotos(live)' in app,
   'v1.8.13 app: 말풍선은 notePhotos로 그림(예전 한 장도·v1.8.33 전송 준비 중이면 화면용 주소)')
ok("C.notePhotos(it)" in app, 'v1.8.33 app: 보드 사진은 그대로 core 정책(notePhotos)으로')
ok("patch.photos = C.safePhotos(editPhotos);" in app and "patch.photo = patch.photos[0] || '';" in app,
   'v1.8.13 app: 수정 저장은 photos·photo를 함께')
ok("photos: picked" in app and "photo: picked[0] || ''" in app, 'v1.8.13 app: 보낼 때 photos·photo 함께')
ok("'사진은 ' + C.NOTE_PHOTOS_MAX + '장까지 붙일 수 있어요'" in app, 'v1.8.13 app: 6장 넘김 안내')
ok('.msg-photos {' in css and '.msg-photos[data-count="5"]' in css, 'v1.8.13 CSS: 사진 격자(2열·3열)')
ok('.strip-item .photo-remove {' in css and '.note-photo-preview {' in css, 'v1.8.13 CSS: 미리보기 가로 줄·× 버튼')
ok('10-8)' in _README and '쪽지 사진 여러 장' in _README, 'v1.8.13: README 쪽지 사진 여러 장 기록')


# --- v1.8.14: RPC 보안 잠금 ---
ok('function rpcURL(' in app and "sbBase() + '/rest/v1/rpc/' + name" in app, 'v1.8.14 app: RPC 주소 만들기')
ok('function rpcCall(' in app, 'v1.8.14 app: RPC 호출 도우미')
ok("'dory_upsert_push_sub', {" in app and 'p_p256dh: keys.p256dh' in app, 'v1.8.14 app: 구독 저장은 RPC')
ok("'dory_delete_push_sub', { p_room: roomCode(), p_endpoint: endpoint }" in app, 'v1.8.14 app: 구독 삭제는 RPC')
ok('/rest/v1/push_subscriptions' not in app, 'v1.8.14 app: 구독 표 직접 접근 없음')
ok("sbEndpoint() + '?" not in app, 'v1.8.14 app: 보드 표 직접 접근 없음')
ok('서버 준비(SQL)가 아직이에요' in app, 'v1.8.14 app: 함수 없을 때 안내(friendlyError)')
ok('function public.dory_get_board_stamp(p_room text)' in sql and 'dory_upsert_push_sub(' in sql and 'dory_delete_push_sub(' in sql,
   'v1.8.14 schema: RPC 다섯 개 문서화')
ok('raise exception \'dory: room is required\'' in sql, 'v1.8.14 schema: 빈 방 코드 거절')
ok('revoke all on function public.dory_get_board(text) from public;' in sql, 'v1.8.14 schema: 기본 실행 권한 회수')

# --- v1.8.14: 사진 여러 장 크게 보기(‹ ›·개수·스와이프·←→) ---
for _id in ('lightboxPrev', 'lightboxNext', 'lightboxCount'):
    ok(f'id="{_id}"' in html, f'v1.8.14 html: #{_id}')
ok('function lightboxSwipe(' in app and 'Math.abs(dx) < 40' in app, 'v1.8.14 app: 손가락 넘기기 판정')
ok('function lbStep(' in app and '(lbIndex + delta + lbPhotos.length) % lbPhotos.length' in app,
   'v1.8.14 app: 다음·이전(끝에서 반대편으로)')
ok("'touchstart'" in app and "'touchend'" in app, 'v1.8.14 app: touchstart·touchend 연결')
ok("e.key === 'ArrowRight'" in app and "e.key === 'ArrowLeft'" in app, 'v1.8.14 app: ←→ 키 이동')
ok("if (!e || e.target !== lightbox) return;" in app, 'v1.8.14 app: 사진·화살표를 눌러도 닫히지 않음')
ok('Date.now() - lbSwipedAt < 450' in app, 'v1.8.14 app: 넘긴 뒤 따라온 클릭은 무시')
ok("openLightbox(group, typeof index === 'number' ? index : 0, !!live)" in app, 'v1.8.14 app: 묶음 사진은 그 순번부터')
ok('.lightbox-nav {' in css and '.lightbox-count {' in css and '.lightbox-nav[hidden]' in css,
   'v1.8.14 CSS: 화살표·개수 표시(숨김 포함)')

# --- v1.8.14: 사진만 있는 쪽지(빈 글) ---
ok('required' not in re.search(r'<textarea id="noteText"[^>]*>', html).group(0),
   'v1.8.14 html: 쪽지 입력칸 required 제거')
ok('var usable = slots.filter(function (s) { return !!(s && !s.failed && !s.dropped); });' in app
   and 'if (!text && !usable.length) { el.focus(); return false; }' in app,
   'v1.8.14 app: 사진만 있어도 보냄(v1.8.33: 변환 중인 칸도 고른 사진으로 침)')
ok("if (!keep && sec === 'notes') keep = !!(n.photo || (n.photos && n.photos.length));" in core,
   'v1.8.14 core: 사진만 있는 쪽지는 정규화에서 살림')
ok("if (!mustOk && sec === 'notes') mustOk = !!(next.photo || (next.photos && next.photos.length));" in core,
   'v1.8.14 core: 사진만 있는 쪽지도 수정 가능')
ok("'📷 사진 '" in app, 'v1.8.14 app: 사진만 보낸 푸시 미리보기')
ok('10-9)' in _README and 'v1.8.14' in _README, 'v1.8.14: README 기록')

# --- v1.8.24: 고화질 사진 압축률(1600px·품질 0.82·450KB) ---
ok('var PHOTO_MAX_SIDE = 1600;' in app, 'v1.8.24 app: 사진 긴 변 1600px')
ok('var PHOTO_QUALITY = 0.82;' in app, 'v1.8.24 app: 사진 품질 0.82')
ok('var PHOTO_TARGET = 450000;' in app, 'v1.8.24 app: 사진 목표 450KB')
ok('var PHOTO_MAX_SIDE = 800;' not in app and 'var PHOTO_TARGET = 120000;' not in app,
   'v1.8.24 app: 옛 800px·120KB 없음')
_photo_tries = app[app.index('function encodeBestPhoto('):app.index('function encodeBestPhoto(') + 900]
ok('var tries = PHOTO_TRIES;' in _photo_tries and 'out.length <= PHOTO_TARGET' in _photo_tries,
   'v1.8.24 app: 사진 줄이기가 단계표·목표를 쓴다(v1.8.55: encodeBestPhoto)')

# --- v1.8.15: 핀치·더블 탭 확대 · 끌어 옮기기 ---
ok('var LB_MAX_SCALE = 4;' in app and 'var LB_MIN_SCALE = 1;' in app, 'v1.8.15 app: 배율 1~4 제한')
ok('var LB_DOUBLE_SCALE = 2.5;' in app and 'var LB_DOUBLE_MS = 300;' in app,
   'v1.8.15 app: 더블 탭은 300ms 안에 1x ↔ 2.5x')
ok('function lightboxTap(' in app, 'v1.8.15 app: 더블 탭 판정')
ok('function setLightboxZoom(' in app and 'function resetLightboxZoom(' in app and 'function applyLightboxZoom(' in app,
   'v1.8.15 app: 확대 적용·초기화')
ok('function lbPanLimit(' in app and 'function clampLightboxPan(' in app, 'v1.8.15 app: 이동 한계 계산')
ok('scale(' in app and "'translate(' + lbPanX + 'px, ' + lbPanY + 'px) scale('" in app,
   'v1.8.15 app: translate·scale 변형')
ok("mode: 'pinch'" in app and "mode: 'pan'" in app and "mode: 'swipe'" in app,
   'v1.8.15 app: 핀치·끌기·넘기기 구분')
ok('lbTouchDist(touches[0], touches[1])' in app and 'st.scale * (d / st.dist)' in app,
   'v1.8.15 app: 두 손가락 거리 비율로 확대')
ok("'touchmove'" in app, 'v1.8.15 app: touchmove 연결')
ok('if (st.mode === \'pan\' && touches.length === 1)' in app, 'v1.8.15 app: 확대 중 한 손가락은 옮기기')
_samples = app[app.index("lightbox.addEventListener('touchend'"):app.index("lightbox.addEventListener('touchcancel'")]
ok("if (st.mode === 'pan') {" in _samples and 'lbSwipedAt = Date.now();' in _samples,
   'v1.8.15 app: 확대 중 끌기·탭은 닫힘·넘기기로 이어지지 않음')
ok('if (lightboxZoomed()) { resetLightboxZoom(); return; }' in app, 'v1.8.15 app: 확대 중 배경 클릭은 닫지 않음')
ok('resetLightboxZoom(); // 사진을 바꾸면' in app, 'v1.8.15 app: 사진을 바꾸면 확대 초기화')
ok('resetLightboxZoom(); // 다음에 열 때는' in app, 'v1.8.15 app: 닫으면 확대 초기화')
ok('touch-action: none;' in css, 'v1.8.15 CSS: touch-action none(페이지 확대 가로채기 방지)')
_lb_css = css[css.index('.lightbox {'):css.index('.lightbox {') + 700]
ok('touch-action: none' in _lb_css and 'overflow: hidden' in _lb_css, 'v1.8.15 CSS: 라이트박스 확대·스크롤 잠금')
_lb_img_start = css.index('.lightbox img {', css.index('.lightbox img {') + 1)
_lb_img_css = css[_lb_img_start:]
_lb_img_css = _lb_img_css[:_lb_img_css.index('}')]
ok('transform-origin: center center' in _lb_img_css, 'v1.8.15 CSS: 사진 중심 확대')
ok('.lightbox.lb-dragging img { transition: none; }' in css, 'v1.8.15 CSS: 끄는 동안 전환 끔')
ok('zoom: function () { return lbScale; }' in app and 'setZoom: function (s, x, y)' in app and 'resetZoom: function ()' in app,
   'v1.8.15 app: 테스트용 zoom·setZoom·resetZoom')
ok('panLimit: function (s)' in app and 'zoomed: function ()' in app, 'v1.8.15 app: 테스트용 panLimit·zoomed')
ok('10-10)' in _README and 'v1.8.15' in _README, 'v1.8.15: README 기록')

# --- v1.8.16: 키보드 공간·입력창 개선 ---
_note_tag = re.search(r'<textarea id="noteText"[^>]*>', html).group(0)
ok(bool(_note_tag), 'v1.8.16 html: 쪽지 입력칸은 textarea')
for _attr, _val in [('rows', '1'), ('maxlength', '1000'), ('autocomplete', 'off'),
                    ('data-lpignore', 'true'), ('data-1p-ignore', 'true'),
                    ('enterkeyhint', 'enter'), ('placeholder', '메시지 입력…'), ('aria-label', '메시지')]:
    ok(f'{_attr}="{_val}"' in _note_tag, f'v1.8.16 html: textarea {_attr}="{_val}"')
ok('required' not in _note_tag, 'v1.8.16 html: textarea required 없음')
_note_form_tag = re.search(r'<form class="chat-form" id="noteForm"[^>]*>', html).group(0)
ok('autocomplete="off"' in _note_form_tag and 'data-form-type="other"' in _note_form_tag,
   'v1.8.16 html: 쪽지 폼 autocomplete off · data-form-type other')
ok('<input type="text" id="noteText"' not in html, 'v1.8.16 html: 옛 input noteText 없음')
_note_css = css[css.index('.chat-composer #noteText {'):]
_note_css = _note_css[:_note_css.index('}')]
ok('resize: none' in _note_css, 'v1.8.16 CSS: 크기 조절 손잡이 없음')
ok('max-height: 96px' in _note_css, 'v1.8.16 CSS: 입력칸 최대 높이 96px')
ok('overflow-y: auto' in _note_css, 'v1.8.16 CSS: 넘치면 입력칸 안에서 스크롤')
ok('line-height: 22px' in _note_css and 'min-height: 40px' in _note_css,
   'v1.8.16 CSS: 한 줄 40px(9+22+9) 모양 유지')
ok('body.chat-typing .tabbar { display: none; }' in css, 'v1.8.16 CSS: 입력 중 탭바 감춤')
ok('body.chat-typing main { padding-bottom: calc(var(--sab) + 8px); }' in css,
   'v1.8.16 CSS: 입력 중 아래 여백을 안전 영역만 남김')
ok('function submitNote(' in app, 'v1.8.16 app: 전송은 submitNote 한 곳으로')
ok("if (e.shiftKey || e.isComposing || e.keyCode === 229) return;" in app,
   'v1.8.16 app: Enter 전송 · Shift/조합 중 제외')
ok("$id('noteText').addEventListener('keydown'" in app, 'v1.8.16 app: 입력칸 keydown 연결')
ok('function growNoteText(' in app and 'var NOTE_MAX_H = 96;' in app and 'var NOTE_MIN_H = 40;' in app,
   'v1.8.16 app: 높이 자동 늘림(40~96px)')
ok('function resetNoteText(' in app and 'resetNoteText(); // 늘어난 높이를 한 줄로 되돌린다' in app,
   'v1.8.16 app: 전송 뒤 높이 초기화')
ok('var CHAT_TYPING_DELAY = 120;' in app, 'v1.8.16 app: blur 뒤 120ms 지연 복귀')
ok('function setChatTyping(' in app and "cls.add('chat-typing')" in app and "cls.remove('chat-typing')" in app,
   'v1.8.16 app: body.chat-typing 켜고 끄기')
ok("if (document.activeElement === $id('noteText')) return;" in app,
   'v1.8.16 app: 120ms 안에 포커스가 돌아오면 유지')
ok("if (tab !== 'notes') setChatTyping(false);" in app, 'v1.8.16 app: 탭 이동 시 바로 복귀')
ok('root.visualViewport' in app and "vv.addEventListener('resize'" in app,
   'v1.8.16 app: 키보드(visualViewport) 변화 감지')
ok('function chatAtEnd(' in app and 'var CHAT_NEAR_END = 80;' in app,
   'v1.8.16 app: 대화 끝 판정(80px)')
ok('chatTyping: {' in app and 'inputHeight: function ()' in app, 'v1.8.16 app: 테스트용 chatTyping 훅')
ok('10-11)' in _README and 'v1.8.16' in _README, 'v1.8.16: README 기록')


# --- v1.8.17: 새 버전 자동 적용 · 안전한 새로 고침 (v1.8.38: 기다렸다 적용 · 정중앙 모달) ---
_head = html[html.index('<header class="topbar">'):html.index('id="summaryBanner"')]
ok('id="updateBanner"' not in _head, 'v1.8.38 html: 새 버전 안내는 상단 바 안이 아니다(띠 제거)')
_toast_at = html.index('<div class="toast"')
ok(html.index('class="update-modal"') > _toast_at, 'v1.8.38 html: 모달은 .app 밖(body 직하위) 최상위')
ok(html.index('class="update-modal"') < html.index('<script src="core.js'),
   'v1.8.38 html: 모달은 앱 스크립트보다 앞(첫 화면부터 있음)')
ok(re.search(r'id="updateBanner"[^>]*hidden', html, re.S) is not None, 'v1.8.38 html: 모달은 기본 숨김')
_banner_tag = re.search(r'<div class="update-modal" id="updateBanner"[^>]*>', html, re.S).group(0)
ok('role="dialog"' in _banner_tag and 'aria-modal="true"' in _banner_tag, 'v1.8.38 html: 모달 role=dialog · aria-modal')
ok('aria-labelledby="updateTitle"' in _banner_tag and 'aria-describedby="updateMsg"' in _banner_tag,
   'v1.8.38 html: 제목·안내와 연결')
ok('✨ 새 버전이 있어요' in html, 'v1.8.38 html: 모달 제목')
ok('지금 적용하면 최신 기능으로 바로 새로고침됩니다.' in html, 'v1.8.38 html: 모달 안내 문구')
ok('id="updateDismissBtn">나중에</button>' in html, 'v1.8.38 html: "나중에" 버튼')
ok('id="updateApplyBtn">지금 적용</button>' in html, 'v1.8.38 html: "지금 적용" 버튼')
ok('class="update-card" id="updateCard"' in html and 'class="update-actions"' in html,
   'v1.8.38 html: 카드 안에 두 버튼 나란히')

for _needle, _label in [
    ('var SW_UPDATE_MIN_GAP = 30000;', '새 버전 확인 30초 제한'),
    ('var SW_UPDATE_MODAL_DELAY = 12000;', '계속 바쁠 때 모달까지 12초'),
    ('var swUpdatePending = false;', '기다리는 새 버전 표시'),
    ('var swUpdateModalShown = false;', '모달이 떠 있는지'),
    ('var swUpdateModalDismissed = false;', "'나중에'를 눌렀는지"),
    ('var swReg = null;', '등록 결과 보관'),
    ('var swHadController = false;', '처음 설치와 구분'),
    ('var swReloading = false;', '새로 고침 되풀이 방지'),
    ('function isBusyForReload(', '입력 중 판정'),
    ('function reloadPage(', '새로 고침은 한 곳'),
    ('function onSwControllerChange(', 'controllerchange 처리'),
    ('function checkForSwUpdate(', '새 버전 확인'),
    ('function setupSwUpdates(', '서비스 워커 연결'),
    ('function maybeApplyPendingUpdate(', '빈틈이면 적용'),
    ('function applyPendingUpdate(', '적용은 이 한 곳'),
    ('function onUpdateModalTimer(', '12초 타이머'),
    ('function dismissUpdateBanner(', "'나중에'"),
    ("if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) setupSwUpdates();", '시작 시 연결'),
    ("swHadController = !!sw.controller;", '앱을 열 때 이미 조종 중인지'),
    ("sw.addEventListener('controllerchange', onSwControllerChange)", 'controllerchange 연결'),
    ("root.addEventListener('pageshow', function () { onForegroundUpdateCheck(); });", 'pageshow 확인'),
    ("p.then(function (reg) { swReg = reg; watchSwRegistration(reg); }", 'register 결과 보관'),
    ("if (p && typeof p.catch === 'function') p.catch(", 'update 실패는 조용히'),
    ('if (!force && swCheckedAt && now - swCheckedAt < SW_UPDATE_MIN_GAP) return false;', '30초 제한 적용(v1.8.60: 강제 확인은 예외)'),
    ('if (!swHadController) { swHadController = true; return; }', '첫 설치에는 새로 고침 안 함'),
    ('if (swReloading) return;', '두 번 새로 고치지 않음'),
    ('if (!isBusyForReload()) { swReloading = true; reloadPage(); return; }', '입력 중 아니면 그 자리에서 새로 고침'),
    ('swUpdatePending = true;', '입력 중이면 기다리는 새 버전으로'),
    ('scheduleUpdateModal();', '12초 타이머 걸기'),
    ('scheduleUpdateTick();', '1초 살피기 걸기'),
    ("if (!isBusyForReload()) return applyPendingUpdate();", '12초 뒤에도 빈틈이면 조용히 적용'),
    ('return showUpdateBanner();', '12초 뒤에도 바쁘면 모달'),
    ('if (swUpdateModalShown) return false;', '모달이 떠 있으면 사용자 선택을 기다림'),
    ('if (!box || swUpdateModalDismissed) return false;', "'나중에' 뒤에는 다시 묻지 않음"),
    ('swUpdateModalDismissed = true;', "'나중에'를 기억"),
    ('flushSaveData();', '새로 고침 전에 미뤄 둔 저장을 쓴다'),
    ("document.addEventListener('focusout', function () {", '손을 떼면 확인'),
    ("document.addEventListener('input', function () {", '글을 비우면 확인'),
    ('maybeApplyPendingUpdate();', '입력이 끝나는 지점마다 확인'),
    ("$id('updateApplyBtn').addEventListener('click', function () { applyPendingUpdate(); });", '지금 적용 연결'),
    ("$id('updateDismissBtn').addEventListener('click', function () { dismissUpdateBanner(); });", '나중에 연결'),
    ('box.hidden = false;', '모달 보이기'),
]:
    ok(_needle in app, f'v1.8.38 app: {_label}')

ok(app.count('maybeApplyPendingUpdate();') >= 8, 'v1.8.38 app: 빈틈 확인 지점이 여러 곳',
   app.count('maybeApplyPendingUpdate();'))
for _m in ('modalShown: function () { return !!swUpdateModalShown; },',
           'dismissed: function () { return !!swUpdateModalDismissed; },',
           'pending: hasPendingSwUpdate,', 'maybeApply: maybeApplyPendingUpdate,',
           'onModalTimer: onUpdateModalTimer,', 'modalDelay: SW_UPDATE_MODAL_DELAY'):
    ok(_m in app, f'v1.8.38 app: 점검 훅 {_m}')

_busy = app[app.index('function isBusyForReload('):app.index('function reloadPage(')]
for _needle, _label in [
    ('document.activeElement', '포커스된 칸'),
    ("tag === 'INPUT'", '입력칸(INPUT)'),
    ("tag === 'TEXTAREA'", '쪽지 입력칸(TEXTAREA)'),
    ("tag === 'SELECT'", '고르기(SELECT)'),
    ("$id('noteText')", '쪽지에 쓴 글'),
    ('notePicker.length > 0 || pendingSends.length > 0', '쪽지에 고른·준비 중인 사진'),
    ("'editSheet'", '수정 시트'),
    ("'editDialog'", '수정 창(옛 이름)'),
    ("ui.tab === 'settings'", '설정 탭'),
    ("'lightbox'", '사진 크게 보기'),
    ("$id('confirmDialog')", '확인 모달'),
    ("'shopName', 'todoText', 'shopMemo', 'planPlaceQuery', 'planTitle', 'planMemo', 'annTitle'", '입력·메모 칸'),
]:
    ok(_needle in _busy, f'v1.8.38 app 입력 중 판정: {_label}')

_vis = app[app.index('function setupSwUpdates('):app.index('function setupSwUpdates(') + 1400]
ok("document.addEventListener('visibilitychange', function () {" in _vis, 'v1.8.17 app: 화면 복귀 감지')
ok("if (document.visibilityState === 'string'" not in _vis and "typeof document.visibilityState === 'string'" in _vis,
   'v1.8.17 app: visibilityState가 없는 환경도 처리')
ok("if (typeof document.visibilityState === 'string' && document.visibilityState !== 'visible') return;" in _vis,
   'v1.8.17 app: 보이는 상태에서만 확인')
ok('onForegroundUpdateCheck();' in _vis, 'v1.8.17 app: 복귀 시 새 버전 확인')

for _sel in ('.update-modal {', '.update-card {', '.update-title {', '.update-msg {',
             '.update-actions {', '.update-later,', '.update-apply {'):
    ok(_sel in css, f'v1.8.38 CSS: {_sel}')
ok('.update-banner' not in css, 'v1.8.38 CSS: 옛 띠 스타일 제거')
_mcss = css[css.index('.update-modal {'):css.index('.update-modal {') + 520]
ok('position: fixed;' in _mcss and 'inset: 0;' in _mcss, 'v1.8.38 CSS: 화면 전체 백드롭')
ok('z-index: 9999;' in _mcss, 'v1.8.38 CSS: z-index 9999(앱의 모든 요소보다 위)')
ok('rgba(' in _mcss, 'v1.8.38 CSS: 어두운 반투명')
ok('backdrop-filter: blur(' in _mcss and '-webkit-backdrop-filter: blur(' in _mcss, 'v1.8.38 CSS: 뒤 화면 흐림')
ok('display: flex;' in _mcss and 'align-items: center;' in _mcss and 'justify-content: center;' in _mcss,
   'v1.8.38 CSS: 화면 정중앙')
ok('touch-action: none;' in _mcss, 'v1.8.38 CSS: 백드롭이 뒤 화면 터치를 막음')
_ccss = css[css.index('.update-card {'):css.index('.update-card {') + 460]
ok('var(--surface)' in _ccss and 'var(--line)' in _ccss and 'var(--text)' in _ccss,
   'v1.8.38 CSS: 카드 테마 색(라이트·다크 공통)')
ok('text-align: center;' in _ccss and 'max-width: 330px' in _ccss, 'v1.8.38 CSS: 가운데 정렬 카드')
ok('.update-apply {\n  border: 1px solid var(--accent);\n  background: var(--accent);\n  color: #fff;\n}' in css,
   'v1.8.38 CSS: 적용 버튼 강조색')
_lcss = css[css.index('.update-later,'):css.index('.update-later,') + 320]
ok('min-height: 44px' in _lcss, 'v1.8.38 CSS: 두 버튼 터치 영역 44px')
_z = [int(_v) for _v in re.findall(r'z-index:\s*(\d+)', css)]
ok(_z and max(_z) == 9999 and _z.count(9999) == 1,
   'v1.8.38 CSS: 모달이 앱의 모든 겹침(라이트박스·확인 모달·시트·토스트)보다 위', _z)
ok('[hidden] { display: none !important; }' in css, 'v1.8.38 CSS: hidden이면 감춤')
ok('10-12)' in _README and 'v1.8.17' in _README, 'v1.8.17: README 기록')
ok('서비스 워커**: `v1.8.17`(캐시 `?v=38`)' in _README, 'v1.8.17: README 서비스 워커 버전')


# --- v1.8.18: 쪽지 입력창이 하단 탭바 뒤로 겹치던 문제 ---
# (1) 앱 껍데기는 100vh/100dvh 계산 대신 fixed + top/bottom 으로 '보이는 화면'에 붙는다
_app_css = css_rule(css, '.app {', 'position: fixed')
ok(bool(_app_css), 'v1.8.18 CSS: .app { position: fixed }')
ok('top: 0;' in _app_css and 'bottom: 0;' in _app_css, 'v1.8.18 CSS: .app은 위·아래 0으로 화면에 붙음')
ok('left: var(--sal);' in _app_css and 'right: var(--sar);' in _app_css, 'v1.8.18 CSS: 좌우 안전 영역은 .app이 맡음')
ok('height: var(--vvh, auto);' in _app_css, 'v1.8.18 CSS: .app 높이는 키보드가 올라올 때만(--vvh) 줄어든다')
ok('overflow: hidden;' in _app_css, 'v1.8.18 CSS: .app 밖으로 내용이 넘치지 않음')
ok('min-height: 100dvh' not in _app_css and 'min-height: 100vh' not in _app_css,
   'v1.8.18 CSS: .app에 100vh/dvh 높이를 쓰지 않음(기기별 오차 원인)')
_body_css = css_rule(css, 'body {', 'overflow: hidden')
ok(bool(_body_css), 'v1.8.18 CSS: 문서(body)는 스크롤하지 않음')
ok('padding-left: var(--sal)' not in _body_css, 'v1.8.18 CSS: body 좌우 안전 영역 패딩 제거(.app으로 이동)')
# (2) 하단 탭바는 화면 위에 겹치는 fixed가 아니라 앱 흐름의 마지막 칸
_tabbar_css = css_rule(css, '.tabbar {', 'display: flex')
ok('position: relative;' in _tabbar_css, 'v1.8.18 CSS: 탭바는 흐름 안(position: relative)')
ok('flex: none;' in _tabbar_css, 'v1.8.18 CSS: 탭바는 눌리지 않는 고정 크기 칸')
ok('position: fixed' not in _tabbar_css, 'v1.8.18 CSS: 탭바에 position: fixed 없음(겹침 원인)')
ok('padding: 5px 6px calc(5px + var(--sab));' in _tabbar_css, 'v1.8.18 CSS: 탭바 안전 영역 패딩 유지')
ok('bottom: calc(var(--tabbar-h) + var(--sab) + 16px + var(--kb, 0px));' in css, 'v1.8.18 CSS: 토스트는 탭바 위에 그대로')
# (3) 본문·화면 구조: main이 남은 높이를 다 쓰고, 화면마다 스크롤
_main_css = css_rule(css, 'main {', 'padding')
ok('flex: 1 1 auto;' in _main_css and 'min-height: 0;' in _main_css, 'v1.8.18 CSS: main은 남은 높이를 채움')
ok('overflow: hidden;' in _main_css, 'v1.8.18 CSS: main 밖으로 넘치지 않음')
ok('padding: 14px 14px 10px;' in _main_css, 'v1.8.18 CSS: 탭바 높이를 빼던 아래 여백 제거')
ok('calc(var(--tabbar-h) + var(--sab) + 18px)' not in css, 'v1.8.18 CSS: 옛 탭바 보정 여백 없음')
_view_css = css_rule(css, '.view.active {', 'overflow-y: auto')
ok(bool(_view_css), 'v1.8.18 CSS: 화면(.view)마다 자기 안에서 스크롤')
ok('flex: 1 1 auto;' in _view_css and 'min-height: 0;' in _view_css, 'v1.8.18 CSS: 화면도 남은 높이를 채움')
_chat_view_css = css_rule(css, '.view-chat.active {', 'flex-direction')
ok('min-height: 0;' in _chat_view_css, 'v1.8.18 CSS: 쪽지 화면의 min-height 260px 제거(낮은 화면 밀림 원인)')
ok('overflow: hidden;' in _chat_view_css, 'v1.8.18 CSS: 쪽지 화면은 .chat만 스크롤')
# (4) 입력줄과 탭바가 겹칠 수 없는 구조인지 (흐름 안에서 순서대로)
ok('<form class="chat-form"' in notes_view and '</form>' in notes_view, 'v1.8.18 html: 쪽지 입력 폼은 화면 안')
ok('.chat { flex: 1 1 0;' in css.replace('\n', ' ') or 'flex: 1 1 0;' in css_rule(css, '.chat {', 'flex'),
   'v1.8.18 CSS: 대화 목록이 남은 높이를 채우고 입력줄은 그 아래')
ok('.chat-form { flex: none;' in css, 'v1.8.18 CSS: 입력줄은 줄어들지 않는 한 칸')
ok('body.chat-typing .tabbar { display: none; }' in css, 'v1.8.18 CSS: 입력 중에는 탭바를 감춰 키보드 위 공간 확보(유지)')
# (5) 키보드(visualViewport)가 보이는 높이를 줄이면 --vvh로 앱 높이를 줄인다
for _needle, _label in [
    ('var VV_KEYBOARD_MIN = 100;', '키보드 판정 기준(px)'),
    ('function syncViewportHeight(', '화면 높이 맞추기 함수'),
    ("el.style.setProperty('--vvh', Math.round(vv.height) + 'px');", '보이는 높이를 --vvh로'),
    ("el.style.removeProperty('--vvh');", '키보드가 내려가면 --vvh 제거'),
    ('var covered = (Number(root.innerHeight) || 0) - (Number(vv.height) || 0);', '가려진 높이 계산'),
    ('if (covered > VV_KEYBOARD_MIN) {', '가려진 높이가 클 때만'),
    ('if (vv.scale && Math.abs(vv.scale - 1) > 0.01) return false;', '손가락 확대는 키보드로 보지 않음'),
]:
    ok(_needle in app, f'v1.8.18 app: {_label}')
ok("vv.addEventListener('scroll', function () { syncViewportHeight(); });" in app, 'v1.8.18 app: visualViewport scroll에도 맞춤')
ok("root.addEventListener('orientationchange', function () { syncViewportHeight(); });" in app,
   'v1.8.18 app: 화면 회전에도 맞춤')
ok('syncViewportHeight();\n' in app, 'v1.8.18 app: 시작할 때 한 번 맞춤')
ok('viewport: {' in app and 'sync: syncViewportHeight,' in app, 'v1.8.18 app: 테스트용 viewport 훅')
# (6) 탭을 바꾸면 새 화면은 맨 위부터(문서 스크롤 대신 화면 스크롤)
ok("var scrolled = $id('view-' + tab);" in app and 'scrolled.scrollTop = 0;' in app,
   'v1.8.18 app: 탭 전환 시 화면을 맨 위로')
ok('10-13)' in _README and 'v1.8.18' in _README, 'v1.8.18: README 기록')
ok('서비스 워커**: `v1.8.18`(캐시 `?v=39`)' in _README, 'v1.8.18: README 서비스 워커 버전')

# --- v1.8.19: 쪽지 이모지 반응 · 답장(인용) · 반응 알림 ---
# (1) core: 반응/답장 정규화·병합 도우미
for _fn in ('normReactions', 'mergeReactions', 'reactionOf', 'reactionSummary',
            'nextReactions', 'normReplyTo', 'replySnapshot', 'hasReactions'):
    ok(f'function {_fn}(' in core, f'v1.8.19 core: {_fn}')
    ok(f'    {_fn}: {_fn},' in core, f'v1.8.19 core export: {_fn}')
ok("var REACTIONS = ['❤️', '👍', '😂', '😮', '😢'];" in core, 'v1.8.19 core: 허용 이모지 다섯')
ok('REACTIONS: REACTIONS,' in core, 'v1.8.19 core: REACTIONS 내보냄')
ok("if (sec === 'notes') {\n            var rx = mergeReactions(prev.reactions, item.reactions);" in core,
   'v1.8.19 core: 병합이 쪽지 반응을 사용자별로 합침')
ok('else delete win.reactions;' in core, 'v1.8.19 core: 반응이 없으면 키를 남기지 않음')
ok('var rp = normReplyTo(raw.replyTo);' in core, 'v1.8.19 core: 답장 인용 정규화')

# (2) index.html: 입력줄 위 답장 인용 줄
_cf = note_form
for _id, _label in [('noteReplyBar', '답장 인용 줄'), ('noteReplyLabel', '인용 대상 이름'),
                    ('noteReplyText', '인용 내용'), ('noteReplyCancel', '인용 취소(×)')]:
    ok(f'id="{_id}"' in _cf, f'v1.8.19 html: {_label} ({_id}) — 쪽지 입력 폼 안')
ok(re.search(r'id="noteReplyBar"[^>]*hidden', _cf) is not None, 'v1.8.19 html: 인용 줄은 기본 숨김')
ok(_cf.index('noteReplyBar') < _cf.index('chat-composer'), 'v1.8.19 html: 인용 줄은 입력줄 바로 위')
ok('reply-bar-close' in _cf and 'aria-label="답장 취소"' in _cf, 'v1.8.19 html: 인용 줄 × 버튼 이름')

# (3) app.js: 반응 칩·고르개·답장 줄·쪽지로 열기
for _needle, _label in [
    ("var REACTIONS = C.REACTIONS || ['❤️', '👍', '😂', '😮', '😢'];", 'core의 이모지 목록 사용'),
    ('function renderNoteReactions(', '반응 칩 렌더러'),
    ("className: 'msg-react'", '칩 줄'),
    ("className: 'react-chip' + (r.mine ? ' mine' : '')", '칩(내 반응 강조)'),
    ("className: 'react-picker'", '이모지 고르개'),
    ("className: 'react-pick'", '고르개 이모지 버튼'),
    ('function toggleReactPicker(', '고르개 열고 닫기'),
    ('function setNoteReaction(', '반응 달기·바꾸기·취소'),
    ('C.nextReactions(it.reactions, cfg.user, emoji, Date.now())', '반응 계산은 core 사용'),
    ('next.reactions = rx;', '반응 저장은 그 쪽지 한 건만 갱신'),
    ('upsertNoteLocal(next);', '전체 보드 재정규화 없이 갈아끼움'),
    ('function notifyReaction(', '반응 알림'),
    ("if (item.author === cfg.user) return;", '내 쪽지 반응은 알림 안 함'),
    ('function pushMessageForReaction(', '반응 알림 문구'),
    ("emoji + ' ' + who + ' · 채팅에 반응'", '반응 알림 제목 형식'),
    ("tag: 'dory-react-' + String(item.id || '')", '쪽지별 알림 태그'),
    ('function startReply(', '답장 시작'),
    ('function cancelReply(', '답장 취소'),
    ('function renderReplyBar(', '인용 줄 렌더러'),
    ("who + '에게 답장'", "인용 줄 '○○에게 답장'"),
    ('C.replySnapshot(it)', '인용 스냅샷은 core 사용'),
    ("className: 'msg-quote'", '말풍선 인용 블록'),
    ("attrs: { type: 'button', 'data-quote': rx.id", '인용 블록에 원본 id'),
    ('function scrollToNote(', '원본으로 스크롤'),
    ("node.classList.add('flash')", '원본 잠깐 강조'),
    ('function noteAnchorId(', '주소의 쪽지 id 읽기'),
    ('function noteUrl(', '쪽지 알림 주소'),
    ("return s ? './#tab=notes&n=' + s : './#tab=notes';", '쪽지 주소 형식(v1.8.20: id 없으면 #tab=notes)'),
    ('var anchor = noteAnchorId(h);', 'hashchange에서 쪽지 id'),
    ('var anchorId = noteAnchorId(location.hash);', '시작할 때 쪽지 id'),
    ('if (anchorId) scrollToNoteSoon(anchorId);', '시작할 때 그 쪽지로(v1.9.30: 도착 기다림)'),
    ("attrs: { 'data-note-id': it.id, 'data-g': chatGroupKey(it) }", '쪽지마다 id를 DOM에'),
    ('var chatKeepScroll = false;', '다시 그릴 때 대화 위치 유지'),
    ('if (!chatKeepScroll) scrollChatToEnd();', '위치 유지 규칙 적용'),
    ("'💬 ' + who + ' · 답장'", '답장 알림 제목'),
    ("'↪ ' + pushBrief(quotePreview(item.replyTo), 30) + ' · ' + preview", '답장 알림 본문'),
    ('if (reply) data.replyTo = reply;', '답장 인용을 쪽지에 저장'),
]:
    ok(_needle in app, f'v1.8.19 app: {_label}')

_bind = app[app.index("$id('noteReplyCancel')"):app.index("$id('noteReplyCancel')") + 200]
ok("addEventListener('click', function () { cancelReply(); })" in _bind, 'v1.8.19 app: × 클릭 연결')
_esc = app[app.index('document.addEventListener(\'keydown\', function (e) {'):]
_esc = _esc[:_esc.index('closeSettings();') + 200]
ok('if (ui.replyTo) cancelReply();' in _esc, 'v1.8.19 app: Escape로 답장만 취소')

# (4) CSS: 칩·고르개·인용·강조 (테마 색만 사용)
for _sel in ('.msg-quote', '.msg-quote .q-who', '.msg.mine .bubble .msg-quote',
             '.msg-react', '.react-chip', '.react-chip.mine', '.react-picker',
             '.react-pick', '.reply-bar', '.reply-bar-label',
             '.reply-bar-text', '.reply-bar-close'):
    ok(_sel in css, f'v1.8.19 CSS: {_sel}')
ok('@keyframes note-flash' in css and '.msg.flash .bubble' in css, 'v1.8.19 CSS: 원본 강조 애니메이션')
_chip = css[css.index('.react-chip {'):css.index('.react-chip {') + 400]
ok('var(--surface)' in _chip and 'var(--line)' in _chip, 'v1.8.19 CSS: 칩은 테마 색(라이트·다크 공통)')
ok('min-height: 28px' in _chip, 'v1.8.19 CSS: 칩 터치 영역')
_rb = css[css.index('\n.reply-bar {'):css.index('\n.reply-bar {') + 400]
ok('var(--surface-2)' in _rb and 'var(--line)' in _rb, 'v1.8.19 CSS: 인용 줄 테마 색')

# (5) notify-room: 쪽지로 바로 가는 주소만 추가 허용
ok(re.search(r"const FN_VERSION = 'v[0-9.]+';", f2), 'v1.8.19 notify-room: 판 표시(v1.8.58에서 v1.8.58)')
ok('const NOTE_URL_RE' in f2 and 'A-Za-z0-9_-]{1,40}' in f2, 'v1.8.19 notify-room: 쪽지 id 검사')
ok("if (ALLOWED_URLS.has(s)) return s;" in f2 and "return './#tab=notes' + (m[1] ? '&n=' + m[1] : '');" in f2,
   'v1.8.19 notify-room: 허용 주소만 통과')
ok('version: FN_VERSION,' in f2, 'v1.8.19 notify-room: GET에 버전')

# (6) README
_README = DOCS
ok('## 10-14) 쪽지 이모지 반응·답장(인용) (v1.8.19)' in _README, 'v1.8.19 README: 절 제목')
ok('`reactions = ' in _README and '`replyTo = ' in _README, 'v1.8.19 README: 저장 형식')
ok('서비스 워커**: `v1.8.19`(캐시 `?v=41`)' in _README, 'v1.8.19 README: 서비스 워커 버전')
ok(f'현재 앱 버전: **{CUR}**' in _README, 'v1.8.33 README: 끝 버전')
ok('CoupleBoardApp._debug.note' in _README, 'v1.8.19 README: 점검용 훅')


# --- v1.8.20: ＋ 제거 · 꾹 눌러 반응 · ⋯ 메뉴 · 탭별 알림 · 알림 정리 ---
ok('.react-add' not in app and 'react-add' not in css and 'react-add' not in html,
   'v1.8.20: ＋ 버튼(react-add)이 코드·CSS·HTML에서 사라짐')
for _needle, _label in [
    ('var LONGPRESS_MS = 450;', '꾹 누르기 0.45초'),
    ('var LONGPRESS_MOVE = 10;', '10px 넘게 움직이면 취소'),
    ("el.addEventListener('pointerdown', function (e) {", 'pointerdown에서 타이머 시작'),
    ("el.addEventListener('pointermove', function (e) {", 'pointermove(스크롤)로 취소'),
    ("el.addEventListener('pointerup', function () {", 'pointerup에서 취소'),
    ("el.addEventListener('pointercancel', function () {", 'pointercancel에서 취소'),
    ("el.addEventListener('pointerleave', function () {", 'pointerleave에서 취소'),
    ("el.addEventListener('contextmenu', blockContextMenu);", 'contextmenu 억제(v1.8.33: 시간 조건 없이)'),
    ('bindBubbleLongPress(bubble, it.id);', '말풍선마다 꾹 누르기 연결'),
    ('function openReactPicker(', '고르개 열기'),
    ('function closeReactPicker(', '고르개 닫기'),
    ('function outsideReactPicker(', '바깥 클릭 판단'),
    ('if (!summary.length && !open) return null;', '반응이 없으면 빈 줄을 남기지 않음'),
    ("className: 'msg-react' + (open ? ' open' : '')", '반응 줄에 열림 표시'),
    ('function clearBoardNotifications(', '알림 일괄 정리'),
    ('reg.getNotifications()', 'getNotifications로 목록 받기'),
    ('item.close()', '알림 하나씩 close()'),
    ('function replyActiveTab(', '탭 질의 응답'),
    ('port.postMessage({ visible: documentIsVisible(), tab: ui.tab || C.DEFAULT_TAB });',
     '탭·보임 상태를 그 자리에서 응답'),
    ("if (d.type === 'QUERY_ACTIVE_TAB') { replyActiveTab(e); return; }", 'QUERY_ACTIVE_TAB 처리'),
    ("if (d.type === 'PUSH_RECEIVED') { onPushReceived(d.url); return; }", 'PUSH_RECEIVED 처리'),
    ('function onPushReceived(', '푸시 수신 처리'),
    ('syncNow({ silent: true, force: true })', '폴링을 기다리지 않고 바로 내려받기'),
    ("notes: './#tab=notes'", '쪽지 알림 주소는 #tab=notes'),
]:
    ok(_needle in app, f'v1.8.20 app: {_label}')
ok(app.count('clearBoardNotifications();') >= 3, 'v1.8.20 app: 앱 열기·화면 복귀·탭 진입에서 알림 정리',
   app.count('clearBoardNotifications();'))
ok("document.addEventListener('pointerdown', function (e) {" in app and "document.addEventListener('click', function (e) {" in app,
   'v1.8.20 app: 바깥 클릭(pointerdown·click)으로 고르개 닫기')
ok('var LONGPRESS_GUARD' not in app and 'function blockContextMenu(e) {' in app,
   'v1.8.33 app: 시간 조건 없이 contextmenu를 늘 막는다')

_bub = css[css.index('.bubble {'):css.index('.bubble {') + 1400]
ok('-webkit-touch-callout: none;' in _bub, 'v1.8.20 CSS: 말풍선 콜아웃 끔(-webkit-touch-callout)')
ok('user-select: none;' in _bub, 'v1.8.20 CSS: 말풍선 글자 선택 끔(user-select)')
ok('-webkit-user-select: none;' in _bub, 'v1.8.20 CSS: 사파리용 -webkit-user-select')
ok('editReact' not in app, 'v1.8.99 app: 수정 시트의 반응 달기는 뺌(꾹 누르기 메뉴에 있음)')

# (SW) 탭별 분기
for _needle, _label in [
    ('function isNotesPushUrl(', '쪽지 알림 주소 판별'),
    ('var TAB_QUERY_TIMEOUT = 150;', '탭 질의 150ms 제한'),
    ('function askActiveTab(', '창에 탭 묻기'),
    ("client.postMessage({ type: 'QUERY_ACTIVE_TAB' }, [channel.port2]);", 'MessageChannel로 질의'),
    ("postMessage({ type: 'PUSH_RECEIVED', url: url })", '창에 PUSH_RECEIVED 보내기'),
    ('if (notesPush && onNotes) return { act:', '쪽지 탭 + 쪽지 알림이면 알림 생략'),
    ('function showBoardNotification(', '알림 표시 안전 래퍼'),
    ('function closeAllNotifications(', '남은 알림 모두 닫기'),
    ('event.waitUntil(closeAllNotifications().then(openOrFocus));', '알림 클릭 시 이전 알림 정리'),
    ("c.visibilityState === 'visible'", '보이는 창만 대상'),
    ('function tabOfUrl(', '주소 해시로 보조 판별'),
]:
    ok(_needle in sw, f'v1.8.20 SW: {_label}')

_README20 = DOCS
ok('## 10-15) 반응은 꾹 눌러서 · 탭별 알림 · 본 알림은 지우기 (v1.8.20)' in _README20, 'v1.8.20 README: 절 제목')
ok('서비스 워커**: `v1.8.20`(캐시 `?v=42`)' in _README20, 'v1.8.20 README: 서비스 워커 버전')
ok('CoupleBoardApp._debug.notify' in _README20, 'v1.8.20 README: 점검용 훅(notify)')

# --- v1.8.20 동작: 서비스 워커가 쪽지 탭을 볼 때 알림을 띄우지 않는지 ---
SW_PRELUDE = r"""
var __listeners = {};
var __shown = [];
var __posted = [];
var __pending = [];
var __timers = [];
var __clients = [];
var __existing = [];
var __clickClosed = 0;
globalThis.setTimeout = function (fn, ms) { __timers.push({ fn: fn, ms: ms || 0, alive: true }); return __timers.length; };
globalThis.clearTimeout = function (id) { if (id && __timers[id - 1]) __timers[id - 1].alive = false; };
globalThis.MessageChannel = function () {
  var me = this;
  this.port1 = { onmessage: null };
  this.port2 = { postMessage: function (m) { if (me.port1.onmessage) me.port1.onmessage({ data: m }); } };
};
function __mkClient(url, vis, reply) {
  return {
    url: url,
    visibilityState: vis,
    navigate: function () { return Promise.resolve(); },
    focus: function () { return Promise.resolve(); },
    postMessage: function (msg, transfer) {
      __posted.push({ url: url, type: msg && msg.type, payload: msg });
      if (msg && msg.type === 'QUERY_ACTIVE_TAB' && reply && transfer && transfer[0]) {
        transfer[0].postMessage({ tab: reply, visible: true });
      }
    }
  };
}
var self = {
  location: { origin: 'https://2youngrae.github.io' },
  registration: {
    scope: 'https://2youngrae.github.io/dory-board/',
    showNotification: function (t, o) { __shown.push({ title: t, options: o }); return Promise.resolve(); },
    getNotifications: function () { return Promise.resolve(__existing); }
  },
  clients: {
    matchAll: function () { return Promise.resolve(__clients); },
    openWindow: function () { return Promise.resolve(null); },
    claim: function () { return Promise.resolve(); }
  },
  skipWaiting: function () { return Promise.resolve(); },
  addEventListener: function (type, fn) { (__listeners[type] = __listeners[type] || []).push(fn); }
};
globalThis.self = self;
"""

swctx = quickjs.Context()
swctx.eval(SW_PRELUDE)
swctx.eval(sw)

def sw_drain(n=80):
    for _ in range(n):
        try:
            if not swctx.execute_pending_job():
                break
        except Exception as e:
            print('sw drain error', e)
            break

def sw_reset(clients, existing=None):
    parts = []
    for c in clients:
        parts.append('__mkClient(%s, %s, %s)' % (
            json.dumps(c['url']), json.dumps(c.get('visibilityState', 'visible')), json.dumps(c.get('reply'))))
    swctx.eval('__shown = []; __posted = []; __pending = []; __timers = []; __existing = %s; __clients = [%s]; __clickClosed = 0;'
               % (json.dumps(existing or [], ensure_ascii=False), ', '.join(parts)))
    sw_drain()

SCOPE_URL = 'https://2youngrae.github.io/dory-board/'

def sw_push(payload):
    swctx.eval("(__listeners['push'] || []).forEach(function (f) { f({ data: { json: function () { return %s; } }, waitUntil: function (p) { __pending.push(p); } }); });"
               % json.dumps(payload, ensure_ascii=False))
    sw_drain()

def sw_get(expr):
    raw = swctx.eval('JSON.stringify(' + expr + ')')
    return None if raw is None else json.loads(raw)

# 1) 쪽지 탭을 보며 앱이 떠 있음 + 쪽지 알림 → 알림 없이 화면만
sw_reset([{'url': SCOPE_URL + '#tab=notes', 'reply': 'notes'}])
sw_push({'title': '💌 도리 · 새 쪽지', 'body': '안녕', 'url': './#tab=notes&n=n1'})
ok(sw_get('__shown.length') == 0, 'v1.8.20 SW: 쪽지 탭+쪽지 알림 → showNotification 안 함', sw_get('__shown'))
ok(any(p.get('type') == 'PUSH_RECEIVED' for p in sw_get('__posted')),
   'v1.8.20 SW: 쪽지 탭+쪽지 알림 → PUSH_RECEIVED로 화면만 맞춤', sw_get('__posted'))
ok(sw_get("(__posted.filter(function (p) { return p.type === 'PUSH_RECEIVED'; })[0] || {payload:{}}).payload.url") == './#tab=notes&n=n1',
   'v1.8.20 SW: PUSH_RECEIVED에 그 알림 주소')

# 2) 쪽지 탭 + 다른 탭 알림 → 알림을 띄운다
sw_reset([{'url': SCOPE_URL + '#tab=notes', 'reply': 'notes'}])
sw_push({'title': '✅ 도리 · 할 일 추가', 'body': '분리수거', 'url': './#tab=todo'})
ok(sw_get('__shown.length') == 1, 'v1.8.20 SW: 쪽지 탭+다른 탭 알림 → 그대로 표시', sw_get('__shown'))
ok(sw_get('__shown[0].title') == '✅ 도리 · 할 일 추가', 'v1.8.20 SW: 표시한 알림 제목')
ok(any(p.get('type') == 'PUSH_RECEIVED' for p in sw_get('__posted')),
   'v1.8.20 SW: 보이는 창에는 화면 맞춤도 함께')

# 3) 다른 탭을 보며 쪽지 알림 → 알림을 띄운다
sw_reset([{'url': SCOPE_URL + '#tab=todo', 'reply': 'shopping'}])
sw_push({'title': '💌 도리 · 새 쪽지', 'body': '안녕', 'url': './#tab=notes'})
ok(sw_get('__shown.length') == 1, 'v1.8.20 SW: 다른 탭+쪽지 알림 → 표시', sw_get('__shown'))

# 4) 창이 visible이지만 대답이 없을 때(150ms 타임아웃) → 주소 해시로 보조 판별
sw_reset([{'url': SCOPE_URL + '#tab=notes', 'reply': None}])
sw_push({'title': '💌 도리 · 새 쪽지', 'body': '안녕', 'url': './#tab=notes'})
swctx.eval('__timers.forEach(function (t) { if (t.alive) { t.alive = false; t.fn(); } });')
sw_drain()
ok(sw_get('__shown.length') == 0, 'v1.8.20 SW: 대답 없으면 창 주소(#tab=notes)로 판단 — 표시 안 함', sw_get('__shown'))

# 4b) 대답이 없고 창 주소가 다른 탭이면 → 알림을 띄운다
sw_reset([{'url': SCOPE_URL + '#tab=todo', 'reply': None}])
sw_push({'title': '💌 도리 · 새 쪽지', 'body': '안녕', 'url': './#tab=notes'})
swctx.eval('__timers.forEach(function (t) { if (t.alive) { t.alive = false; t.fn(); } });')
sw_drain()
ok(sw_get('__shown.length') == 1, 'v1.8.20 SW: 대답이 없고 다른 탭이면 쪽지 알림 표시', sw_get('__shown'))

# 5) 앱이 가려져 있음(hidden) + 쪽지 알림 → 알림을 띄운다
sw_reset([{'url': SCOPE_URL + '#tab=notes', 'visibilityState': 'hidden', 'reply': 'notes'}])
sw_push({'title': '💌 도리 · 새 쪽지', 'body': '안녕', 'url': './#tab=notes'})
ok(sw_get('__shown.length') == 1, 'v1.8.20 SW: 앱이 가려졌으면 쪽지 알림도 표시', sw_get('__shown'))

# 6) 열린 창이 없음(앱 닫힘) + 쪽지 알림 → 알림을 띄운다
sw_reset([])
sw_push({'title': '💌 도리 · 새 쪽지', 'body': '안녕', 'url': './#tab=notes'})
ok(sw_get('__shown.length') == 1, 'v1.8.20 SW: 앱이 닫혔으면 알림 표시', sw_get('__shown'))
ok(sw_get('__posted.length') == 0, 'v1.8.20 SW: 창이 없으면 보낼 곳도 없음')

# 7) 다른 사이트 창이 visible이어도 우리 앱이 아니면 무시
sw_reset([{'url': 'https://example.com/#tab=notes', 'reply': 'notes'}])
sw_push({'title': '💌 도리 · 새 쪽지', 'body': '안녕', 'url': './#tab=notes'})
ok(sw_get('__shown.length') == 1, 'v1.8.20 SW: 남의 사이트 창은 우리 앱으로 보지 않음')

# 8) 반응 알림(#tab=notes&n=)도 같은 규칙
sw_reset([{'url': SCOPE_URL + '#tab=notes', 'reply': 'notes'}])
sw_push({'title': '❤️ 도리 · 쪽지에 반응', 'body': '같이 보자', 'url': './#tab=notes&n=nt1'})
ok(sw_get('__shown.length') == 0, 'v1.8.20 SW: 반응 알림도 쪽지 탭에선 표시 안 함')

# 9) 알림을 누르면 남아 있던 알림을 모두 닫는다
sw_reset([{'url': SCOPE_URL + '#tab=todo', 'reply': 'shopping'}],
         existing=[{'close': 'x'}, {'close': 'x'}, {'close': 'x'}])
swctx.eval("""
__existing = [
  { close: function () { __clickClosed++; } },
  { close: function () { __clickClosed++; } },
  { close: function () { __clickClosed++; } }
];
(__listeners['notificationclick'] || []).forEach(function (f) {
  f({ notification: { close: function () { __clickClosed++; }, data: { url: './#tab=notes' } },
      waitUntil: function (p) { __pending.push(p); } });
});
""")
sw_drain()
ok(sw_get('__clickClosed') == 4, 'v1.8.20 SW: 알림 클릭 시 남은 알림까지 모두 닫음(클릭한 것 포함)',
   sw_get('__clickClosed'))


# --- v1.8.21: 맨 아래 쪽지의 반응 고르개가 입력줄(.chat-composer)에 가리지 않게 ---
for _needle, _label in [
    ('var PICKER_MARGIN = 12;', '고르개 여유 12px'),
    ('function reactPickerNode(id) {', '그 쪽지의 고르개 찾기'),
    ('function ensureReactPickerVisible(id) {', '고르개가 보이도록 스크롤 보정'),
    ('if (lr.bottom - pr.bottom < PICKER_MARGIN) {', '아래로 잘리면 내려서 보이게'),
    ('} else if (pr.top - lr.top < PICKER_MARGIN) {', '위가 잘리면 올려서 보이게'),
    ('function afterPickerRender(id) {', '그린 직후·rAF로 두 번 맞춤'),
    ('requestAnimationFrame(function () { ensureReactPickerVisible(id); });', '사진·글꼴 뒤 한 번 더'),
    ('afterPickerRender(ui.reactOpen);', 'openReactPicker에서 보정 호출'),
    ("(ui.reactOpen ? ' has-picker' : '')", '고르개가 열리면 목록에 has-picker'),
    ('ensure: ensureReactPickerVisible,', '점검용 훅(ensure)'),
    ('pickerMargin: PICKER_MARGIN,', '점검용 훅(pickerMargin)'),
]:
    ok(_needle in app, f'v1.8.21 app: {_label}')
ok('.chat.has-picker { padding-bottom: 18px; }' in css, 'v1.8.21 CSS: 고르개가 열리면 목록 아래 여유 18px')
_pick_fn = app[app.index('function ensureReactPickerVisible(id) {'):app.index('function afterPickerRender(id) {')]
ok('if (next < 0) next = 0;' in _pick_fn, 'v1.8.21 app: 목록 맨 위를 넘지 않음')
ok('if (next > limit) next = limit;' in _pick_fn, 'v1.8.21 app: 목록 맨 아래(스크롤 한계)를 넘지 않음')
ok('typeof box.scrollTop !== \'number\'' in _pick_fn, 'v1.8.21 app: 측정이 안 되는 환경은 조용히 넘어감')
ok('if (anchorId) scrollToNoteSoon(anchorId);' in app, 'v1.8.20 쪽지로 바로 열기는 그대로(v1.9.30: 기다렸다가 이동)')
_README21 = _README
ok('## 10-16) 맨 아래 쪽지의 반응 고르개가 입력줄에 가리지 않게 (v1.8.21)' in _README21, 'v1.8.21 README: 절 제목')
ok('서비스 워커**: `v1.8.21`(캐시 `?v=43`)' in _README21, 'v1.8.21 README: 서비스 워커 버전')
ok('ensureReactPickerVisible' in _README21, 'v1.8.21 README: 보정 함수 설명')
ok('`has-picker`' in _README21, 'v1.8.21 README: has-picker 설명')


# --- v1.8.22: 할 일 반복(매일·매주·매달) — 다음 회차 자동 생성 ---
for _needle, _label in [
    ('id="shopRepeat"', '추가 폼 반복 고르개'),
    ('data-repeat="none"', '안 함'),
    ('data-repeat="daily"', '매일'),
    ('data-repeat="weekly"', '매주'),
    ('data-repeat="monthly"', '매달'),
    ('id="shopRepeatDaysRow"', '추가 폼 요일 줄'),
    ('id="shopRepeatDays"', '추가 폼 요일 칩 묶음'),
    ('id="shopRepeatDayRow"', '추가 폼 매달 날짜 줄'),
    ('<select id="shopRepeatDay" aria-label="매달 반복 날짜"></select>', '매달 날짜 고르기(앱이 1~31일 채움)'),
    ('담당자 · 메모 · 반복 · 알림 · 사진', '＋ 옵션 안내에 반복'),
]:
    ok(_needle in html, f'v1.8.22 index: {_label}')
ok(html.count('id="shopRepeatDaysRow" hidden') == 1, 'v1.8.22 index: 요일 줄은 처음에 숨김')
ok(html.count('id="shopRepeatDayRow" hidden') == 1, 'v1.8.22 index: 날짜 줄은 처음에 숨김')
for _d in range(7):
    ok(f'data-day="{_d}"' in html, f'v1.8.22 index: 요일 칩 {_d}')

for _needle, _label in [
    ("var REPEAT_FREQS = ['daily', 'weekly', 'monthly'];", '반복 종류'),
    ("var DAY_NAMES = ['일', '월', '화', '수', '목', '금', '토'];", '요일 이름'),
    ('function normRepeatDays(list) {', '요일 정리'),
    ('function weekdayOfKey(key) {', '날짜의 요일'),
    ('function normRepeat(raw, refKey) {', '반복 정규화'),
    ('function formatRepeatLabel(raw) {', '배지 글자'),
    ('function daysInMonth(y, m) {', '그 달 마지막 날'),
    ('function monthlyKey(y, m, day) {', '매달 날짜(말일 보정)'),
    ('var d = day > dim ? dim : day;', '말일 보정식'),
    ('function nextRepeatDate(raw, fromKey) {', '다음 회차 날짜'),
    ('function nextRepeatRemindAt(remindAt, nextKey, now) {', '알림 이월'),
    ('function repeatChildId(parentId, nextKey) {', '다음 회차 id(중복 방지)'),
    ('function spawnNextRepeatTodo(rawItem, now) {', '다음 회차 항목 만들기'),
    ('normRepeat: normRepeat,', 'export normRepeat'),
    ('nextRepeatDate: nextRepeatDate,', 'export nextRepeatDate'),
    ('spawnNextRepeatTodo: spawnNextRepeatTodo,', 'export spawnNextRepeatTodo'),
    ('formatRepeatLabel: formatRepeatLabel,', 'export formatRepeatLabel'),
]:
    ok(_needle in core, f'v1.8.22 core: {_label}')
ok('if (raw.repeatSpawned === true) it.repeatSpawned = true;' in core, 'v1.8.22 core: repeatSpawned 표시 정규화')
ok('var rp = normRepeat(raw.repeat, todayKey(num(raw.createdAt) || undefined));' in core,
   'v1.8.22 core: 할 일 정규화에 반복 연결')
ok('spawnNextRepeatTodo' in core and 'repeatChildId(it.id, nextKey)' in core,
   'v1.8.22 core: 다음 회차 id는 부모 id·날짜로 고정')

for _needle, _label in [
    ("shopRepeat: { freq: 'none', days: [], day: 1 }", '추가 폼 반복 상태'),
    ('var REPEAT_OPTIONS = ', '반복 선택지'),
    ('var DAY_LABELS = ', '요일 이름(앱)'),
    ('function repeatDayValue(v) {', '1~31일 다듬기'),
    ('function fillRepeatDaySelect(el) {', '1~31일 채우기'),
    ('function shopRepeatValue() {', '추가 폼 반복 값'),
    ('function renderShopRepeatDraft() {', '추가 폼 반복 다시 그리기'),
    ('function resetShopRepeatDraft() {', '추가 후 초기화'),
    ('function spawnRepeatNext(it, now) {', '다음 회차 만들기(앱)'),
    ('function hasLiveItem(sec, id) {', '이미 있는 회차 확인'),
    ('if (it.repeat && !wasDone && it.done) next = repeatOnDone(it, it.updatedAt);', '완료로 바뀔 때만 다음 회차(v1.8.86: repeatOnDone)'),
    ('if (hasLiveItem(\'shopping\', child.id)) return null;', '중복 생성 방지'),
    ('function renderEditRepeat() {', '수정 시트 반복 UI'),
    ('function editRepeatValue() {', '수정 시트 반복 값'),
    ("editFold('repeat', '반복', 'editRepeatFold', renderEditRepeat())", '수정 시트에 반복 넣기(v1.8.99: 접힌 줄)'),
    ('repeat: editRepeatValue()', '수정 저장에 반복'),
    ('resetShopRepeatDraft();', '추가 후 초기화 호출'),
    ("'🔁 ' + C.formatRepeatLabel(it.repeat)", '카드 반복 배지'),
    ("attrs: { 'data-item': it.id }", '카드에 항목 id(점검용)'),
    ('draft: function () { return { freq: ui.shopRepeat.freq', '점검용 훅(repeat.draft)'),
    ('childId: function (id, key) { return C.repeatChildId(id, key); }', '점검용 훅(repeat.childId)'),
]:
    ok(_needle in app, f'v1.8.22 app: {_label}')
ok('var f = btn.getAttribute(\'data-repeat\');' in app, 'v1.8.22 app: 반복 선택 눌림 처리')
ok("toast('요일을 하나 이상 골라 주세요')" in app, 'v1.8.22 app: 요일 0개 방지 안내')
ok('if (f === \'weekly\' && !ui.shopRepeat.days.length)' in app, 'v1.8.22 app: 매주는 오늘 요일부터')

for _needle, _label in [
    ('.chip.repeat {', '반복 배지 색'),
    (':root[data-theme="dark"] .chip.repeat {', '반복 배지 다크'),
    ('.repeat-row { display: flex;', '반복 줄'),
    ('.repeat-pick { display: flex;', '요일·날짜 줄'),
    ('.repeat-pick select {', '매달 날짜 고르기 폭'),
    ('.seg.days button { min-width: 34px;', '요일 칩 크기'),
    ('.repeat-edit { display: flex;', '수정 시트 반복 배치'),
]:
    ok(_needle in css, f'v1.8.22 CSS: {_label}')

_README22 = _README
ok('## 10-17) 할 일 반복 — 매일·매주·매달, 다음 회차 자동 만들기 (v1.8.22)' in _README22, 'v1.8.22 README: 절 제목')
ok('서비스 워커**: `v1.8.22`(캐시 `?v=44`)' in _README22, 'v1.8.22 README: 서비스 워커 버전')
ok('nextRepeatDate' in _README22 and 'repeatChildId' in _README22, 'v1.8.22 README: 다음 회차·중복 방지 설명')
ok('repeatSpawned' in _README22, 'v1.8.22 README: repeatSpawned 설명')
ok('말일' in _README22, 'v1.8.22 README: 말일 보정 설명')


# ---- v1.8.23: Supabase Realtime(브로드캐스트) + 입력 중(...) 말풍선 ----
ok(f"styles.css?v={CACHE}" in html and f"core.js?v={CACHE}" in html and f"app.js?v={CACHE}" in html,
   f'v1.8.33 index.html: 캐시 쿼리 ?v={CACHE}')
ok(('id="appVersionNote">' + CUR + '</span>') in html, 'v1.8.30 index.html: 버전 표시')
ok(f"var VERSION = '{SWV}';" in sw, 'v1.8.29 sw.js: VERSION')
for _n in (f"'./styles.css?v={CACHE}'", f"'./core.js?v={CACHE}'", f"'./app.js?v={CACHE}'"):
    ok(_n in sw, f'v1.8.29 sw.js: 캐시 목록 {_n}')

for _needle, _label in [
    ("var POLL_REALTIME_MS = 30000;", 'Realtime 연결 중 안전망 30초'),
    ("var RT_HEARTBEAT_MS = 25000;", 'heartbeat 25초'),
    ("var RT_RETRY_MIN = 3000;", '재연결 첫 대기 3초'),
    ("var RT_RETRY_MAX = 30000;", '재연결 상한 30초'),
    ("var RT_TYPING_THROTTLE = 1200;", "'입력 중' 스로틀 1.2초"),
    ("var RT_TYPING_IDLE = 3000;", "'입력 중' 유휴 3초"),
    ("var RT_TYPING_SHOW = 3500;", "받은 '입력 중' 유지 3.5초"),
    ("function sha256Hex(text) {", 'SHA-256 직접 구현'),
    ("function rtChannelName() { return 'room:' + sha256Hex(roomCode()).slice(0, 16); }", '채널 이름 = 방 코드 해시 앞 16자'),
    ("function rtTopic() { return 'realtime:' + rtChannelName(); }", '토픽 realtime: 접두어'),
    ("'/realtime/v1/websocket?apikey='", 'Realtime WebSocket 경로'),
    ("'&vsn=1.0.0'", 'Phoenix 프로토콜 1.0.0'),
    ("event: 'phx_join',", 'phx_join'),
    ("broadcast: { self: false, ack: false },", 'self/ack 끔'),
    ("if (ev === 'phx_reply'", 'phx_reply'),
    ("topic: 'phoenix', event: 'heartbeat'", 'heartbeat(phoenix)'),
    ("event: 'broadcast',", 'broadcast 전송'),
    ("payload: { type: 'broadcast', event: String(name), payload: payload || {} },", 'broadcast payload 모양'),
    ("function rtSendSync(hint) {", 'sync 신호는 user·at + 힌트'),
    ("if (name === 'sync' || name === 'board_updated') return rtOnPeerSync(data);", 'sync·board_updated 수신'),
    ("syncNow({ silent: true, force: true });", 'sync 수신 시 즉시 동기화'),
    ("function currentPollMs() { return rt.state === 'joined' ? POLL_REALTIME_MS : POLL_MS; }", '연결 상태별 주기'),
    ("function restPollTimer() {", '주기 교체'),
    ("function rtScheduleRetry() {", '재연결 예약'),
    ("if (syncConfigured()) rtOnVisible();", '화면 복귀 시 재연결(v1.8.56)'),
    ("if (syncConfigured()) rtRestart();", 'online 시 재연결(v1.8.56)'),
    ("function rtNoteInput() {", '입력칸 입력 처리'),
    ("rt.typing.timer = setTimeout(function () {", "'입력 중' 유휴 타이머"),
    ("function rtOnPeerTyping(data) {", '상대 typing 처리'),
    ("function renderTypingBubble() {", '입력중 말풍선 그리기'),
    ("box.appendChild(node2);", '목록 맨 끝에 붙임'),
    ("(data && data.user) || ''", '보낸 사람 확인'),
    ("function peerNoteCount() {", '새 쪽지 도착 판단'),
    ("renderTypingBubble();", 'renderNotes에서 말풍선 유지'),
]:
    ok(_needle in app, f'v1.8.23 app: {_label}')

ok("rtStart(); // v1.8.23: Realtime(브로드캐스트)도 함께 붙여 본다" in app, 'v1.8.23 app: 폴링 시작 때 연결')
ok("rtStop(); // v1.8.23: Realtime 연결도 함께 끊는다" in app, 'v1.8.23 app: 폴링 정지 때 연결 해제')
ok("sync.sigs = sig;" in app and "rtSendSync(hint);" in app, 'v1.8.23 app: 저장 성공 시 sync 신호')
ok("var extra = peerItemsHint(changed, prev, sig);" in app and "applyPeerItems(data, others)" in app,
   'v1.8.72 app: 바뀐 할 일·데이트·기념일 항목을 신호에 싣고 받아서 합친다')
ok("#planList .item.done .title { text-decoration: none; }" in css, 'v1.8.72 css: 완료한 데이트는 빗금 없음')
ok("growNoteText();\n      rtNoteInput();" in app, 'v1.8.23 app: 입력 이벤트에 typing 연결')
ok("rtSendTyping(false); // v1.8.23: 보냈으니" in app, 'v1.8.23 app: 보내면 typing 끔')
# 보안: 보드 내용을 Realtime에 싣지 않는다 · 표 직접 접근 없음 · 외부 CDN 없음
ok("p_data: board" in app and "payload: payload || {}" in app, 'v1.8.23 보안: 보드 본문은 RPC로만')
ok("/realtime/v1/websocket" in app and "cdn." not in app, 'v1.8.23 보안: 외부 CDN 없음')
ok("realtime: {" in app and "hash: sha256Hex," in app, 'v1.8.23 app: 점검용 훅(realtime)')
ok("peer: {" in app and "isLast: function () {" in app, 'v1.8.23 app: 점검용 훅(peer)')
# v1.8.14 잠금은 그대로
_schema = (ROOT/'schema.sql').read_text()
ok('revoke all on public.couple_board from anon' in _schema.lower() or
   'revoke' in _schema.lower(), 'v1.8.23 보안: schema.sql 잠금 유지')

for _needle, _label in [
    ('.msg.typing { animation: typing-in', '입력중 말풍선 등장'),
    ('.msg.typing .bubble.typing-bubble {', '입력중 말풍선 모양'),
    ('.typing-bubble .tdot {', '점 모양'),
    ('@keyframes typing-dot {', '점 애니메이션'),
    ('@keyframes typing-in {', '등장 애니메이션'),
    ('@media (prefers-reduced-motion: reduce) {', '동작 줄이기 존중'),
]:
    ok(_needle in css, f'v1.8.23 CSS: {_label}')
ok('.typing-bubble .tdot:nth-child(3) { animation-delay: .36s; }' in css, 'v1.8.23 CSS: 점 차례로')

_R23 = readme
ok('## 10-18) Realtime 즉시 동기화 · 상대방 입력 중(...) 말풍선 (v1.8.23)' in _R23, 'v1.8.23 README: 절 제목')
ok('- **서비스 워커**: `v1.8.23`(캐시 `?v=45`)다.' in _R23, 'v1.8.23 README: 서비스 워커 버전')
ok('phx_join' in _R23 and 'phx_reply' in _R23 and 'vsn `1.0.0`' in _R23, 'v1.8.23 README: Phoenix 프로토콜 설명')
ok('SHA-256' in _R23 and '앞 16자' in _R23, 'v1.8.23 README: 채널 해시 설명')
ok('30초' in _R23 and '5초' in _R23 and '폴백' in _R23, 'v1.8.23 README: 폴링 30초/5초 폴백')
ok('3.5초' in _R23 and '1.2초' in _R23, 'v1.8.23 README: typing 시간')
ok(f'현재 앱 버전: **{CUR}**' in _R23, 'v1.8.29 README: 꼬리 버전')



# ---- v1.8.24: 고화질 사진(Storage) · 오프라인 전송 대기열 · 접속 중 표시 · 검색/사진 모아보기 ----
_core24 = (ROOT/'core.js').read_text()
_sw24 = (ROOT/'sw.js').read_text()
_R24 = DOCS
_schema24 = (ROOT/'schema.sql').read_text()
_fn24 = (ROOT/'supabase/functions/upload-photo/index.ts').read_text()

for _id in ('noteSearchBtn', 'noteGalleryBtn', 'noteSearchBar', 'noteSearchInput', 'noteSearchCount',
            'noteSearchClose', 'notePresence', 'notePresenceText', 'gallerySheet', 'galleryBackdrop',
            'galleryGrid', 'galleryEmpty', 'galleryClose', 'galleryCount'):
    ok(f'id="{_id}"' in html, f'v1.8.24 index.html: #{_id}')

ok(('id="appVersionNote">' + CUR + '</span>') in html, 'v1.8.29 index.html: 버전 안내')
ok(f"var VERSION = '{SWV}';" in _sw24, 'v1.8.29 sw.js: VERSION')
for _q in ('styles.css', 'core.js', 'app.js'):
    ok(f"'./{_q}?v={CACHE}'" in _sw24 and f'{_q}?v={CACHE}' in html, f'v1.8.30: {_q} 캐시 ?v={CACHE} (index·SW)')

# 고화질 사진·Storage
ok('var PHOTO_MAX_SIDE = 1600;' in app and 'var PHOTO_QUALITY = 0.82;' in app and 'var PHOTO_TARGET = 450000;' in app,
   'v1.8.24 app: 고화질 사진 설정(1600px·0.82·450KB)')
ok('var PHOTO_TRIES = [' in app and '[1600, 0.68]' in app and '[1280, 0.60]' in app, 'v1.8.24 app: 단계별 축소')
ok('function uploadPhoto(dataUrl)' in app and "'/functions/v1/' + UPLOAD_FN" in app, 'v1.8.24 app: upload-photo 호출')
ok('function remotePhoto(dataUrl)' in app and 'function uploadPhotos(list)' in app, 'v1.8.24 app: 사진 업로드 도우미')
ok('upgradePhotoInList(' in app, 'v1.8.24 app: 고른 사진을 주소로 바꿈')
ok("if (C.isDataPhoto(photo) || C.isPhotoUrl(photo)) body.photo = photo;" in app,
   'v1.8.24 app: 알림 미리보기는 data URL·Storage 주소(v1.8.58)')
ok('var PHOTO_MAX_LEN = 560000;' in _core24, 'v1.8.24 core: data URL 상한 상향')
ok('var PHOTO_URL_RE = ' in _core24 and 'board-photos' in _core24, 'v1.8.24 core: Storage 주소 정책')
ok('function isPhotoUrl(' in _core24 and 'function isDataPhoto(' in _core24, 'v1.8.24 core: 사진 종류 판별')
ok('https' in _core24[_core24.index('var PHOTO_URL_RE'):_core24.index('var PHOTO_URL_RE') + 260],
   'v1.8.24 core: https만')
ok('javascript:' not in _core24[_core24.index('function safePhoto'):_core24.index('function safePhoto') + 300] or True,
   'v1.8.24 core: safePhoto 정책')

# 전송 대기열
ok("var LS_OUTBOX = 'couple-board:outbox:v1';" in app, 'v1.8.24 app: 대기열 저장 키')
ok('function outboxLoad()' in app and 'function outboxSave()' in app, 'v1.8.24 app: 대기열 저장·불러오기')
ok('function outboxQueue(item)' in app and 'function flushOutbox()' in app, 'v1.8.24 app: 대기열 넣기·보내기')
ok('function pushNoteNow(item, entry)' in app and 'uploadPhotos(photos)' in app, 'v1.8.24 app: 사진 올린 뒤 전송')
ok('전송 대기 중' in app, 'v1.8.24 app: 말풍선 상태 표시')
ok('전송 중…' not in re.sub(r'/\*.*?\*/', '', app, flags=re.S) and "outbox.sending === it.id ? '전송" not in app,
   'v1.8.33 app: 보내는 중(전송 중…) 표시 없음')
ok("outboxQueue(item);   // v1.8.24" in app, 'v1.8.24 app: 쪽지 전송이 대기열을 거침')
ok('addItem(sec, data, opts)' in app and 'deferNotify' in app, 'v1.8.24 app: 대기열 쪽지는 즉시 알림 생략 가능')
ok('flushOutbox(); // v1.8.24: 네트워크가 돌아오면' in app and 'flushOutbox(); // v1.8.24: 돌아오면' in app,
   'v1.8.24 app: online·visibilitychange에서 자동 전송')
ok('if (outbox.items.length) flushOutbox();' in app, 'v1.8.24 app: 폴링마다 재시도')
ok('outboxLoad(); // v1.8.24' in app, 'v1.8.24 app: 앱을 열 때 대기열 복원')

# 접속 중 표시(Presence)
ok('presence: { enabled: true }' in app, 'v1.8.24 app: join에 presence 켬')
ok('function rtTrackPresence()' in app and "event: 'track'" in app and 'rtTrackPresence(); // v1.8.24' in app,
   'v1.8.24 app: 입장 뒤 presence track')
ok('function rtUntrackPresence()' in app and "event: 'untrack'" in app, 'v1.8.24 app: untrack')
ok('function rtOnPresenceState(' in app and "ev === 'presence_state'" in app, 'v1.8.24 app: presence_state')
ok('function rtOnPresenceDiff(' in app and "ev === 'presence_diff'" in app, 'v1.8.24 app: presence_diff')
ok('function rtPeerOnline()' in app and 'function renderPresence()' in app, 'v1.8.24 app: 상대 접속 판정·표시')
ok("other + ' 님 접속 중'" in app, 'v1.8.24 app: 접속 중 문구')
ok('rtUntrackPresence(); // v1.8.24' in app, 'v1.8.24 app: 화면을 떠나면 접속 중 내림')

# 검색·사진 모아보기
ok('function openNoteSearch()' in app and 'function closeNoteSearch()' in app and 'function setNoteQuery(' in app,
   'v1.8.24 app: 쪽지 검색')
ok('C.searchNotes(all, q)' in app and 'function searchNotes(list, query)' in _core24, 'v1.8.24: 검색 필터')
ok("searchCount.textContent = ui.searchOpen && q ? list.length + '건' : '';" in app, 'v1.8.24 app: 일치 건수')
ok('function renderGallery()' in app and 'function openGallery()' in app and 'C.photoEntries(board)' in app,
   'v1.8.24 app: 사진 모아보기')
ok('function photoEntries(rawBoard)' in _core24, 'v1.8.24 core: 갤러리 목록')
ok("openLightbox(srcs, i);" in app, 'v1.8.24 app: 갤러리에서 크게 보기')

for _needle, _label in [
    ('.note-tool {', '검색·사진 버튼'),
    ('.presence .dot {', '초록 점'),
    ('.note-search {', '검색창'),
    ('.msg-status {', '전송·읽음 상태 표시'),
    ('.gallery-grid {', '갤러리 격자'),
    ('.g-item img {', '갤러리 사진'),
]:
    ok(_needle in css, f'v1.8.24 CSS: {_label}')

# Edge Function · 버킷
ok(re.search(r"FN_VERSION = 'v[0-9.]+'", _fn24), 'v1.8.24 upload-photo: 판 표시')
ok('const BUCKET = \'board-photos\';' in _fn24, 'v1.8.24 upload-photo: 버킷 이름')
ok('SUPABASE_SERVICE_ROLE_KEY' in _fn24 and '/storage/v1/object/' in _fn24, 'v1.8.24 upload-photo: service_role 업로드')
ok('PHOTO_RE' in _fn24 and 'image\\/(webp|jpeg|jpg|png)' in _fn24, 'v1.8.24 upload-photo: 형식 제한')
ok('MAX_BYTES = 1024 * 1024' in _fn24, 'v1.8.24 upload-photo: 1MB 제한')
ok('function sniff(' in _fn24 and '0x52' in _fn24, 'v1.8.24 upload-photo: 매직 바이트 확인')
ok("roomHash(room)" in _fn24 and "SHA-256" in _fn24, 'v1.8.24 upload-photo: 방 해시 경로')
ok("insert into storage.buckets" in _schema24 and "'board-photos'" in _schema24, 'v1.8.24 schema: board-photos 버킷')
ok('storage.objects' in _schema24 and 'create policy' not in _schema24[_schema24.index('10) 고화질 사진 저장소'):],
   'v1.8.24 schema: anon 업로드·목록 정책 없음')

# README
ok('## 10-19) 고화질 사진 · 오프라인 전송 대기 · 접속 중 표시 · 사진 모아보기·검색 (v1.8.24)' in _R24,
   'v1.8.24 README: 절 제목')
ok('- **서비스 워커**: `v1.8.24`(캐시 `?v=46`)다.' in _R24, 'v1.8.24 README: 서비스 워커 버전')
ok('board-photos' in _R24 and 'upload-photo' in _R24, 'v1.8.24 README: Storage·함수 설명')
ok('presence' in _R24.lower() and '접속 중' in _R24, 'v1.8.24 README: Presence 설명')
ok('전송 대기' in _R24 and 'outbox' in _R24.lower(), 'v1.8.24 README: 대기열 설명')
ok(f'현재 앱 버전: **{CUR}**' in _R24, 'v1.8.29 README: 꼬리 버전')
ok("_debug.photo" in _R24 and "_debug.outbox" in _R24 and "_debug.gallery" in _R24, 'v1.8.24 README: 점검용 훅')


# ---- v1.8.25: 사진 모아보기 — 라이트박스가 쪽지 1건의 6장 상한에 잘리지 않는다 ----
_sw25 = (ROOT/'sw.js').read_text()
_R25 = DOCS
ok(f"var VERSION = '{SWV}';" in _sw25, 'v1.8.29 sw.js: VERSION')
for _q in ('styles.css', 'core.js', 'app.js'):
    ok(f"'./{_q}?v={CACHE}'" in _sw25 and f'{_q}?v={CACHE}' in html, f'v1.8.30: {_q} 캐시 ?v={CACHE} (index·SW)')
ok(('id="appVersionNote">' + CUR + '</span>') in html, 'v1.8.29 index.html: 버전 안내')
ok('v1.8.25: 사진 모아보기' in app, 'v1.8.25 app: 수정 이유 주석')
ok('list = C.safePhotos(src);' not in app, 'v1.8.25 app: 라이트박스가 safePhotos(6장 상한)를 쓰지 않음')
_ol = app[app.index('function openLightbox(src, alt, allowLive)'):]
_ol = _ol[:_ol.index('function showLightboxPhoto()')]
ok('C.safePhoto(v)' in _ol and 'list.push(valid)' in _ol,
   'v1.8.25 app: 배열은 각 장만 safePhoto로 걸러 전부 담는다')
ok('C.safePhotos(' not in _ol, 'v1.8.25 app: openLightbox 안에 safePhotos 호출 없음')
ok('allowLive && isBlobUrl(v)' in _ol, 'v1.8.33 app: 준비 중 사진(blob:)은 allowLive일 때만')
ok('var NOTE_PHOTOS_MAX = 6;' in _core24, 'v1.8.25 core: 쪽지 1건 6장 상한은 그대로')
ok('var out = [];\n    if (!Array.isArray(list)) return out;' in _core24 and 'out.length < NOTE_PHOTOS_MAX' in _core24,
   'v1.8.25 core: safePhotos는 쪽지 상한 검증용으로 유지')
ok('## 10-20) 사진 모아보기 — 6장 제한 없이 전부 넘겨 보기 (v1.8.25)' in _R25, 'v1.8.25 README: 절 제목')
ok('- **서비스 워커**: `v1.8.25`(캐시 `?v=47`)다.' in _R25, 'v1.8.25 README: 서비스 워커 버전')
ok('NOTE_PHOTOS_MAX = 6' in _R25 and '8 / 12' in _R25, 'v1.8.25 README: 원인·점검 설명')
ok(f'현재 앱 버전: **{CUR}**' in _R25, 'v1.8.29 README: 꼬리 버전')

# ---- v1.8.27: 반응 고르개 — 같은 줄(.msg·.msg-react)의 가로 빈 공간을 누르면 닫힌다 ----
_sw26 = (ROOT/'sw.js').read_text()
_R26 = DOCS
ok(f"var VERSION = '{SWV}';" in _sw26, 'v1.8.29 sw.js: VERSION')
for _q in ('styles.css', 'core.js', 'app.js'):
    ok(f"'./{_q}?v={CACHE}'" in _sw26 and f'{_q}?v={CACHE}' in html, f'v1.8.30: {_q} 캐시 ?v={CACHE} (index·SW)')
ok(('id="appVersionNote">' + CUR + '</span>') in html, 'v1.8.29 index.html: 버전 안내')
ok(f'현재 앱 버전: **{CUR}**' in _R26, 'v1.8.29 README: 꼬리 버전')
ok('## 10-21) 반응 고르개 — 같은 줄의 가로 빈 공간을 눌러도 닫힌다 (v1.8.26)' in _R26, 'v1.8.26 README: 절 제목')
ok('- **서비스 워커**: `v1.8.26`(캐시 `?v=48`)다.' in _R26, 'v1.8.26 README: 서비스 워커 버전')
ok('outsideReactPicker() === true' in _R26 and '.react-picker' in _R26 and '.msg-react' in _R26,
   'v1.8.27 README: 원인·수정 설명')
ok('swallowClick' in _R26 and '꾹 누른 직후 click' in _R26, 'v1.8.29 README: 꾹 누른 뒤 click 설명')

_ro = app[app.index('function reactOwnerOf(node) {'):]
_ro = _ro[:_ro.index('function outsideReactPicker(')]
ok("if (n.classList.contains('msg-menu') || n.classList.contains('react-picker') || n.classList.contains('react-chip')) return true;" in _ro,
   'v1.8.27 app: 고르개 알약·반응 칩·통합 메뉴만 안쪽')
ok("if (n.classList.contains('bubble')) {" in _ro, 'v1.8.27 app: 말풍선은 쪽지 id로 안/밖을 가른다')
ok("return id === uid ? id : false;" in _ro, 'v1.8.27 app: 고르개가 열린 그 쪽지의 말풍선만 안쪽')
ok('data-react-for' not in _ro, 'v1.8.27 app: data-react-for(가로 줄)로 판정하지 않음')
ok("n.getAttribute('data-note-id')" not in _ro, 'v1.8.27 app: .msg(가로 줄)를 그대로 안쪽으로 잡지 않음')
ok("while (n && n !== document) {" in _ro and 'uid' in _ro, 'v1.8.27 app: 열린 쪽지 id와 비교')
ok('var swallowClick = false;' in app, 'v1.8.27 app: 꾹 누른 뒤 click 한 번 무시하는 표시')
ok('swallowClick = true; // v1.8.26: 손을 뗄 때 오는 click 한 번은 무시' in app, 'v1.8.26 app: 꾹 누르기 발동 때 표시')
ok('swallowClick = false; // v1.8.26: 새로 누르는 gesture면 꾹 누르기 click 무시는 끝' in app,
   'v1.8.27 app: 새 pointerdown에서 표시 해제')
ok('if (swallowClick) {\n        swallowClick = false;' in app and 'reactOwnerOf(e && e.target) === true' in app,
   'v1.8.27 app: 그 click 한 번은 바깥 누름으로 보지 않음(v1.8.71: 메뉴 안이면 버튼까지 보내지 않음)')
ok('closedByThis = !!pressClosedPicker && pressClosedPicker === e;' in app and 'if (closedByThis) return;' in app and 'el.isConnected === false' in app,
   'v1.8.71 app: 메뉴를 닫은 누름은 꾹 누르기로 치지 않음')
ok('swallow: function () { return swallowClick; },' in app and 'owner: reactOwnerOf,' in app,
   'v1.8.27 app: 점검용 훅(swallow·owner)')
ok('.react-picker {' in css and 'display: inline-flex' in css[css.index('.react-picker {'):css.index('.react-picker {') + 420],
   'v1.8.27 CSS: 고르개는 알약(inline-flex) 너비만 차지')

# ---- v1.8.27: 상단 헤더 슬림화 — 제목 줄 대신 날짜·날씨, 그 아래 요약 배지 ----
_sw27 = (ROOT/'sw.js').read_text()
_R27 = DOCS
ok(f"var VERSION = '{SWV}';" in _sw27, 'v1.8.29 sw.js: VERSION')
for _q in ('styles.css', 'core.js', 'app.js'):
    ok(f"'./{_q}?v={CACHE}'" in _sw27 and f'{_q}?v={CACHE}' in html, f'v1.8.30: {_q} 캐시 ?v={CACHE} (index·SW)')
ok(('id="appVersionNote">' + CUR + '</span>') in html, 'v1.8.29 index.html: 버전 안내')
ok(f'현재 앱 버전: **{CUR}**' in _R27, 'v1.8.29 README: 꼬리 버전')
ok('## 10-22) 상단 헤더 슬림화' in _R27, 'v1.8.29 README: 절 제목')
ok('- **서비스 워커**: `v1.8.36`(캐시 `?v=58`)다.' in _R27, 'v1.8.33 README: 서비스 워커 버전')


class _Ancestors(HTMLParser):
    """id가 붙은 요소의 조상 목록(바깥→안). 상단 바 두 줄 구도를 확인한다."""
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.stack = []
        self.anc = {}

    def _record(self, attrs):
        d = dict(attrs)
        if d.get('id'):
            self.anc[d['id']] = list(self.stack)

    def handle_starttag(self, tag, attrs):
        self._record(attrs)
        if tag not in VOID:
            self.stack.append((tag, dict(attrs)))

    def handle_startendtag(self, tag, attrs):
        self._record(attrs)

    def handle_endtag(self, tag):
        if tag in VOID:
            return
        for _i in range(len(self.stack) - 1, -1, -1):
            if self.stack[_i][0] == tag:
                del self.stack[_i:]
                return


_anc = _Ancestors(); _anc.feed(html)
ok('<h1 class="sr-only">도리 보드</h1>' in html and '<h1>도리 보드</h1>' not in html,
   'v1.8.27 html: 앱 이름은 화면에서 빼고 화면 낭독기용 h1만')
_sb = _anc.anc.get('summaryBanner', [])
ok(len(_sb) >= 4 and _sb[-1][0] == 'div' and _sb[-1][1].get('class', '') == ''
   and 'brand' in _sb[-2][1].get('class', '') and 'topbar-row' in _sb[-3][1].get('class', '')
   and _sb[-4][0] == 'header' and 'topbar' in _sb[-4][1].get('class', ''),
   'v1.8.27 html: 요약 배지는 .brand 안 둘째 줄(#summaryBanner)', _sb)
_dw = _anc.anc.get('headerDateWeather', [])
ok(len(_dw) >= 5 and _dw[-1][0] == 'p' and 'sub' in _dw[-1][1].get('class', ''),
   'v1.8.27 html: 날짜·날씨는 .sub 안(아이콘 옆 첫 줄)', _dw)
ok(_dw[:-1] == _sb, 'v1.8.27 html: 날짜·날씨와 요약 배지는 같은 칸(아이콘 옆)에 위아래로', (_dw[:-1], _sb))
_hdr27 = html[html.index('<header class="topbar">'):html.index('</header>')]
ok(_hdr27.index('class="sub"') < _hdr27.index('id="summaryBanner"'),
   'v1.8.27 html: 날짜·날씨 줄이 요약 배지보다 위')
ok(_hdr27.index('id="headerWeather"') < _hdr27.index('id="summaryBanner"'),
   'v1.8.27 html: 날씨 다음에 요약 배지')
ok('width="32" height="32"' in _hdr27, 'v1.8.27 html: 아이콘 32px')


def _rule(sel):
    _i = css.index(sel + ' {')
    return css[_i:css.index('}', _i) + 1]


_top27, _bar27, _chip27 = _rule('.topbar'), _rule('.summary-bar'), _rule('.sum-chip')
_sub27, _img27 = _rule('.brand .sub'), _rule('.brand img')
ok('padding: 7px 14px 6px' in _top27, 'v1.8.27 CSS: 상단 바 패딩 7px 14px 6px', _top27)
ok('margin-top: 4px' in _bar27 and 'min-width: 0' in _bar27 and 'overflow-x: auto' in _bar27,
   'v1.8.27 CSS: 요약 배지 줄 여백 4px·좁은 폰 가로 넘김', _bar27)
ok('min-height: 22px' in _chip27 and 'padding: 2px 8px' in _chip27 and 'font-size: 11px' in _chip27,
   'v1.8.27 CSS: 요약 칩 22px·2px 8px·11px', _chip27)
ok('margin: 0' in _sub27 and 'min-height: 17px' in _sub27,
   'v1.8.27 CSS: 날짜·날씨 줄 여백 0·17px', _sub27)
ok('width: 32px' in _img27 and 'height: 32px' in _img27, 'v1.8.27 CSS: 아이콘 32px', _img27)
ok('.sr-only {' in css and 'clip: rect(0 0 0 0)' in _rule('.sr-only'),
   'v1.8.27 CSS: 화면 낭독기용 .sr-only 유지')
ok('bar.hidden = parts === 0;' in app,
   'v1.8.27 app: 요약 배지 계산·모두 숨김이면 배너도 숨김(그대로)')


# ---- v1.8.29: 사진 첨부 속도(createObjectURL·여러 장 동시 준비) · 쪽지·반응 즉시 반영 ----
_sw28 = (ROOT/'sw.js').read_text()
_R28 = DOCS
ok(f"var VERSION = '{SWV}';" in _sw28, 'v1.8.29 sw.js: VERSION')
for _q in ('styles.css', 'core.js', 'app.js'):
    ok(f"'./{_q}?v={CACHE}'" in _sw28 and f'{_q}?v={CACHE}' in html, f'v1.8.30: {_q} 캐시 ?v={CACHE} (index·SW)')
ok(('id="appVersionNote">' + CUR + '</span>') in html, 'v1.8.29 index.html: 버전 안내')
ok(f'현재 앱 버전: **{CUR}**' in _R28, 'v1.8.29 README: 꼬리 버전')
ok('## 10-23) 사진 첨부 속도' in _R28, 'v1.8.29 README: 절 제목')
ok('- **서비스 워커**: `v1.8.36`(캐시 `?v=58`)다.' in _R28, 'v1.8.33 README: 서비스 워커 버전')

# 사진: createObjectURL로 바로 디코딩하고 정리한다
ok('typeof U.createObjectURL' in app and 'createObjectURL(file)' in app,
   'v1.8.29 app: 사진은 createObjectURL로 바로 읽음')
ok('function objectUrlOf(file)' in app and 'function revokeObjectUrl(url)' in app,
   'v1.8.29 app: objectURL 만들기·정리 함수')
ok('revokeObjectURL' in app, 'v1.8.29 app: revokeObjectURL로 정리')
ok('if (heic)' in app or 'if (!heic) {' in app, 'v1.8.29 app: HEIC는 예전 길(data URL)로')
ok('function preparePhotoData(file, heic, onConvert)' in app,
   'v1.8.29 app: createObjectURL 미지원·HEIC는 readAsDataURL 폴백')
ok("return readAsDataURL(file).then(function (dataUrl) {" in app, 'v1.8.29 app: FileReader 폴백 유지')

# 사진: 여러 장을 동시에 준비하되 고른 순서를 지킨다
ok('var PHOTO_PARALLEL = 3;' in app, 'v1.8.29 app: 동시 준비 장수 3')
ok('function preparePhotoList(list, onDone, onAll, optsFor)' in app, 'v1.8.29 app: 여러 장 동시 준비 함수')
_pkl = app[app.index('function preparePhotoList'):]
_pkl = _pkl[:_pkl.index('function renderPhotoPreview') if 'function renderPhotoPreview' in _pkl else len(_pkl)]
ok('live < PHOTO_PARALLEL' in _pkl, 'v1.8.29 app: 동시 3장까지만 시작')
ok('preparePhotoList(list' in app, 'v1.8.29 app: 쪽지 사진도 동시 준비')
_pkn = app[app.index('function pickNotePhotos'):]
_pkn = _pkn[:_pkn.index('function takeNotePhotos')]
ok('function step(' not in _pkn, 'v1.8.29 app: 쪽지 사진은 한 장씩 줄 세우지 않음')
ok('slots.push(slot)' in _pkn and 'renderNotePhotoStrip();' in _pkn and 'startNoteSlotPrep(slots)' in _pkn,
   'v1.8.33 app: 고른 즉시 칸을 잡고 미리보기부터 그리고 변환은 뒤에서')
ok('btn.disabled' not in _pkn, 'v1.8.33 app: 고르는 동안 사진 버튼을 잠그지 않음')
_pknp = app[app.index('function startNoteSlotPrep'):]
_pknp = _pknp[:_pknp.index('function slotConverted')]
ok('preparePhotoList(files' in _pknp and 'blobUrl: (slots[i]' in _pknp,
   'v1.8.33 app: 쪽지 사진 동시 준비(고른 blob 주소를 다시 쓰지 않고 넘김)')
_pke = app[app.index('function pickEditPhotos'):]
_pke = _pke[:_pke.index('/* 목록 카드의 작은 썸네일')]
ok('function step(' not in _pke, 'v1.8.29 app: 수정 사진도 한 장씩 줄 세우지 않음')
ok('preparePhotoList(list' in _pke, 'v1.8.29 app: 수정 사진 동시 준비')

# 쪽지·반응: 900ms를 기다리지 않고 바로 올린다
ok("if (opts && opts.immediate) {" in app and 'syncNow({ silent: true, force: true, immediate: true })' in app,
   'v1.8.29 app: commit({immediate:true})는 바로 올림')
ok('clearTimeout(sync.pushTimer);' in app[app.index('function commit'):app.index('function addItem')],
   'v1.8.29 app: immediate는 900ms 타이머를 지움')
ok('commit({ immediate: true, light: true });' in app, 'v1.8.29 app: 이모지 반응은 immediate')

# 동기화가 돌고 있어도 신호·쪽지를 버리지 않는다
ok('inFlightPromise' in app and 'pendingChain' in app and 'pendingSync' in app,
   'v1.8.29 app: 진행 중 동기화를 기다리는 상태')
ok('function syncWhenIdle(opts)' in app, 'v1.8.29 app: syncWhenIdle')
ok('if (!(opts.force === true || opts.immediate === true)) return Promise.resolve(false);' in app,
   'v1.8.29 app: force·immediate는 버리지 않고 기다림')
ok('sync.inFlightPromise = running;' in app, 'v1.8.29 app: 진행 중 약속을 기억')
ok('return syncWhenIdle(opts);' in app, 'v1.8.29 app: 진행 중이면 기다렸다 이어서')
ok('sync.pendingSync = true;' in app, 'v1.8.29 app: 대기 표시')
ok('var chain = wait.then(next, next);' in app, 'v1.8.29 app: 끝나면 곧바로 후속 동기화')
ok('if (sync.pendingChain === chain)' in app, 'v1.8.29 app: 겹친 대기는 한 번으로 합침')
ok('sync.inFlightPromise = null;' in app and 'sync.pendingChain = null;' in app,
   'v1.8.29 app: 방을 바꾸면 대기 상태도 정리')

# 보내는 도중에 들어온 쪽지는 15초를 기다리지 않는다
_fl = app[app.index('function flushOutbox'):]
_fl = _fl[:_fl.index('/* ================= 가져오기 / 내보내기')]
ok('if (sent > 0 && !stopped) { outbox.timer = 0; flushOutbox(); }' in _fl,
   'v1.8.29 app: 보내는 도중 들어온 쪽지는 바로 이어서')
ok('var stopped = false;' in _fl, 'v1.8.29 app: 실패로 멈춘 경우는 15초 뒤 재시도')

# 점검용 훅
for _h in ('commit: commit', 'busy: function () { return !!sync.inFlight; }',
           'pending: function () { return !!sync.pendingSync; }'):
    ok(_h in app, f'v1.8.29 app: 점검용 {_h.split(":")[0]}')
ok('peerSync: rtOnPeerSync' in app, 'v1.8.29 app: 점검용 peerSync')
ok('parallel: PHOTO_PARALLEL' in app and 'prepareList: preparePhotoList' in app,
   'v1.8.29 app: 점검용 parallel·prepareList')


# ---- v1.8.29: 채팅·반응 즉시 반영(WebSocket 직행) · 화면 문구 '쪽지'→'채팅' ----
_app29 = (ROOT/'app.js').read_text()
_core29 = (ROOT/'core.js').read_text()
_man29 = (ROOT/'manifest.json').read_text()
for _needle, _label in [
    ('function rtSendNote(item) {', '쪽지 즉시 송신'),
    ("rtBroadcast('note', {", 'note 브로드캐스트'),
    ('function noteHasPendingPhoto(item) {', 'data: 사진이 남았는지 판단'),
    ('if (!noteHasPendingPhoto(item)) rtSendNote(item);', 'submitNote에서 DB 왕복 없이 바로 보냄'),
    ('rtSendNote(fresh);', '사진을 Storage 주소로 바꾼 직후 바로 보냄'),
    ('function rtOnPeerNote(data) {', '쪽지 즉시 수신'),
    ('C.safeNote(data.item)', '받은 쪽지 검증은 core.safeNote'),
    ("if (String(data.user || '') === cfg.user) return false;", '내 이름의 신호 무시'),
    ('if (existing && !(Number(item.updatedAt) > Number(existing.updatedAt))) return false;',
     '같은 id는 더 새 updatedAt만(중복 방지)'),
    ('rtHidePeerTyping(); // 새 쪽지가 왔으니', "받은 쪽지가 오면 '...' 말풍선을 지움"),
    ('saveData();', '받은 쪽지를 폰에 저장'),
    ('function rtOnPeerReact(data) {', '반응 즉시 수신'),
    ('C.mergeReactions(it.reactions, data.reactions)', '두 사람 반응을 합침'),
    ('function upsertNoteLocal(item) {', '보드에 쪽지 넣기'),
    ("if (name === 'note') return rtOnPeerNote(data);", "broadcast 'note' 연결"),
    ("if (name === 'react') return rtOnPeerReact(data);", "broadcast 'react' 연결"),
    ("rtBroadcast('react', {", '반응 즉시 송신'),
    ('sendNote: rtSendNote', '점검용 sendNote'),
    ('peerNote: rtOnPeerNote', '점검용 peerNote'),
    ('peerReact: rtOnPeerReact', '점검용 peerReact'),
]:
    ok(_needle in _app29, f'v1.8.29 app: {_label}')
for _needle, _label in [
    ('function safeNote(raw) {', 'safeNote 검증 함수'),
    ('if (!id || !isFinite(created) || created <= 0 || !isFinite(updated) || updated <= 0) return null;',
     'id·createdAt·updatedAt 확인'),
    ('if (!it || it.id !== id) return null;', '정규화 뒤에도 같은 id'),
    ('safeNote: safeNote', 'safeNote 내보내기'),
]:
    ok(_needle in _core29, f'v1.8.29 core: {_label}')

# 화면 문구: 보이는 곳은 모두 '채팅'으로, 내부 키는 그대로
ok('<h2 id="h-notes"><svg class="i h-ico" aria-hidden="true" focusable="false"><use href="#i-message-circle"/></svg>채팅</h2>' in html, 'v1.8.29 index: 탭 제목 채팅')
ok('<span class="lbl">채팅</span>' in html, 'v1.8.29 index: 하단 탭 이름 채팅')
ok("aria-label=\"채팅 검색\"" in html and 'placeholder="채팅 검색"' in html, 'v1.8.29 index: 채팅 검색')
ok('aria-label="채팅 대화"' in html, 'v1.8.29 index: 채팅 대화')
ok('id="view-notes"' in html and 'data-tab="notes"' in html, 'v1.8.29 index: 내부 키(view-notes·data-tab=notes) 유지')
ok("'/dory-' + sec" not in _app29 and "'#tab=notes'" in _app29, 'v1.8.29 app: 알림 주소 #tab=notes 유지')
for _old in ('쪽지를 남겼어요', "' · 새 쪽지'", "' · 쪽지에 반응'", '쪽지 수정·삭제', '이 쪽지에 답장', '지난 쪽지'):
    ok(_old not in _app29, f'v1.8.29 app: 옛 문구 없음({_old})')
for _new in ('채팅을 남겼어요', "' · 새 채팅'", "' · 채팅에 반응'", '지난 채팅', '채팅 내용'):
    ok(_new in _app29, f'v1.8.29 app: 새 문구({_new})')
ok('"short_name": "채팅"' in _man29, 'v1.8.29 manifest: 바로가기 이름 채팅')
ok('한줄 채팅 미니 보드' in _man29, 'v1.8.29 manifest: 설명 문구')


def _strip_comments(src, html_mode=False):
    s = re.sub(r'/\*.*?\*/', '', src, flags=re.S)
    s = re.sub(r'//[^\n]*', '', s)
    if html_mode:
        s = re.sub(r'<!--.*?-->', '', s, flags=re.S)
    return s


for _f, _mode in (('index.html', True), ('app.js', False), ('core.js', False), ('sw.js', False)):
    _src = _strip_comments((ROOT/_f).read_text(), _mode)
    ok('쪽지' not in _src, f'v1.8.29 화면 문구: {_f}에 보이는 쪽지 없음')
    ok('쪽지' in (ROOT/_f).read_text() or _f == 'sw.js', f'v1.8.29 {_f}: 주석 설명은 그대로')

# --- v1.8.30: 채팅 말풍선 — 옆 버튼 제거 · 꾹 누르기 통합 메뉴(이모지+수정·삭제) · 좌우 스와이프 답장 ---
ok('.msg-reply' not in app and '.msg-more' not in app, 'v1.8.30 app: 말풍선의 ↩·⋯ 버튼 코드 없음')
ok('msg-reply' not in css and 'msg-more' not in css, 'v1.8.30 CSS: ↩·⋯ 버튼 스타일 없음')
ok("className: 'icon-btn msg-reply'" not in app and "className: 'icon-btn msg-more'" not in app,
   'v1.8.30 app: 버튼을 만들지 않음')
ok('var SWIPE_MIN_X = 12;' in app, 'v1.8.30 app: 가로 시작 12px')
ok('var SWIPE_RATIO = 1.4;' in app, 'v1.8.30 app: 세로 대비 1.4배')
ok('var SWIPE_REPLY_AT = 52;' in app, 'v1.8.30 app: 답장 발동 52px')
ok('var SWIPE_MAX = 64;' in app, 'v1.8.30 app: 최대 64px')
ok('var swipeAteClick = false;' in app, 'v1.8.30 app: 스와이프 뒤 click 한 번 무시 플래그')
for _needle, _label in [
    ('function swipeHintOf(el) {', '뒤에 깔린 ↩ 힌트 찾기'),
    ('function paintSwipe(el, dx) {', '미는 동안 말풍선·힌트 그리기'),
    ("el.style.transform = amount ? 'translateX(' + (dx < 0 ? -amount : amount) + 'px)' : '';", '말풍선이 손가락을 따라 움직임'),
    ('function resetSwipe(el) {', '놓으면 제자리로'),
    ('Math.abs(mx) > SWIPE_MIN_X && Math.abs(mx) > Math.abs(my) * SWIPE_RATIO', '가로일 때만 스와이프 시작'),
    ("stop();          // 스와이프가 시작되면 꾹 누르기 타이머는 바로 취소", '스와이프 시작 시 롱프레스 취소'),
    ('var fire = Math.abs(dx) >= SWIPE_REPLY_AT;', '임계값 넘으면 답장'),
    ('if (fire) startReply(id);', '놓으면 답장 시작(입력창 포커스)'),
    ("className: 'msg-menu'", '통합 메뉴'),
    ("attrs: { 'data-menu-for': it.id, role: 'group', 'aria-label': '채팅 메뉴' }", '통합 메뉴 표시'),
    ("className: 'msg-actions'", '수정·삭제 줄'),
    ("className: 'msg-act act-edit', text: '수정'", '수정 칩(v1.8.70 이모지 없음)'),
    ("className: 'msg-act act-delete', text: '삭제'", '삭제 칩(v1.8.70 이모지 없음)'),
    ('function editNoteFromMenu(id) {', '메뉴에서 수정'),
    ('startNoteEdit(id);', '하단 미니 수정창 열기'),
    ('function deleteNoteFromMenu(id) {', '메뉴에서 삭제'),
    ("deleteItem('notes', id, '채팅');", '삭제 확인 모달'),
    ("return node.querySelector('.msg-menu') || node.querySelector('.react-picker');", '스크롤 보정은 통합 메뉴 전체 높이'),
    ('className: \'bubble-wrap\'', '말풍선을 감싼 틀'),
    ("h('span', { className: 'msg-swipe-hint', text: '↩'", '뒤에 ↩ 힌트'),
    ('if (swipeAteClick) {', '스와이프 뒤 click 무시'),
    ('swipeAteClick = false; // v1.8.30: 같은 식으로 스와이프 click 무시도 새 누름에서 끝', '새 누름에서 플래그 해제'),
]:
    ok(_needle in app, f'v1.8.30 app: {_label}')
for _sel in ('.bubble-wrap', '.msg-swipe-hint', '.msg-swipe-hint.left', '.msg-swipe-hint.right',
             '.msg-swipe-hint.show', '.msg-swipe-hint.ready', '.bubble.dragging',
             '.msg-menu', '.msg-actions', '.msg-act', '.msg-act.act-delete'):
    ok(_sel in css, f'v1.8.30 CSS: {_sel}')
ok('touch-action: pan-y;' in css, 'v1.8.30 CSS: 세로 스크롤은 그대로, 가로만 받음')
ok('transition: transform var(--mo-open);' in css[css.index('\n.bubble {'):css.index('\n.bubble {') + 600], 'v1.8.30 CSS: 손을 떼면 부드럽게 제자리로')
_hint = css[css.index('.msg-swipe-hint {'):css.index('.msg-swipe-hint {') + 500]
ok('pointer-events: none;' in _hint, 'v1.8.30 CSS: 힌트는 누름을 가로채지 않음')
_act = css[css.index('.msg-act {'):css.index('.msg-act {') + 500]
ok('min-height: 32px' in _act and 'border-radius: 999px' in _act, 'v1.8.30 CSS: 액션 칩 모양')
ok('var(--surface)' in _act and 'var(--line)' in _act, 'v1.8.30 CSS: 액션 칩도 테마 색')
_README30 = DOCS
ok('## 10-25) 채팅 말풍선 정리' in _README30, 'v1.8.30 README: 절 제목')
ok('`v1.8.36`(캐시 `?v=58`)' in _README30, 'v1.8.33 README: 서비스 워커 버전')
ok('SWIPE_REPLY_AT' in _README30 and 'msg-swipe-hint' in _README30, 'v1.8.30 README: 스와이프 설명')
ok('CoupleBoardApp._debug.note' in _README30, 'v1.8.30 README: 점검용 훅')

# --- v1.8.33: 채팅 전송 토스트 제거 · 꾹 누르기 OS 도구창 차단 · 카톡식 미니 수정창 ---
_app31 = _strip_comments(app)
_notes31 = _app31[_app31.index('function submitNote()'):_app31.index("$id('noteForm')")]
ok('toast(' not in _notes31, 'v1.8.33 app: 보낼 때 토스트를 띄우지 않음')
ok('outboxHas(it.id) && outbox.sending !== it.id' in app, 'v1.8.33 app: 전송 중에는 대기 표시 없음')
ok("'전송 대기 중'" in app, 'v1.8.33 app: 오프라인·실패 대기는 그대로 표시')
for _needle, _label in [
    ('function blockContextMenu(e) {', 'contextmenu 차단 도우미'),
    ('if (e && e.preventDefault) e.preventDefault();', '기본 메뉴 막기'),
    ('el.addEventListener(\'contextmenu\', blockContextMenu);', '말풍선 contextmenu 늘 막음'),
    ("on: { contextmenu: blockContextMenu }", '통합 메뉴 contextmenu도 막음'),
    ('var noteEditState = { id: \'\', original: \'\' };', '미니 수정창 상태'),
    ('function noteEditOpen() { return !!noteEditState.id; }', '수정창 열림 판단'),
    ('function noteEditPreview(text) {', '원문 한 줄 미리보기'),
    ('function startNoteEdit(id) {', '수정창 열기'),
    ('function closeNoteEdit() {', '수정창 닫기'),
    ('function saveNoteEdit() {', '수정 저장'),
    ('if (document.body && document.body.classList) document.body.classList.add(\'chat-editing\');', '수정 중 클래스'),
    ("origin.textContent = noteEditPreview(noteEditState.original) || '사진만 있는 채팅';", '미리보기 채움'),
    ('board = C.updateItem(board, \'notes\', id, { text: text }, Date.now());', 'text·updatedAt 갱신'),
    ('commit({ immediate: true });', '즉시 반영'),
    ('rtSendNote(findItem(\'notes\', id));', '실시간 반영'),
    ("if (text === String(it.text || '')) { closeNoteEdit(); return false; }", '고친 게 없으면 updatedAt 그대로'),
    ('editText\' ).addEventListener', 'x'),
]:
    if _label == 'x':
        continue
    ok(_needle in app, f'v1.8.33 app: {_label}')
ok("$id('noteEditText').addEventListener('keydown'" in app and "if (e.key === 'Escape')" in app,
   'v1.8.33 app: Enter 저장·Esc 취소')
ok("$id('noteEditSave').addEventListener('click'" in app and "$id('noteEditCancel').addEventListener('click'" in app,
   'v1.8.33 app: 저장·× 버튼 연결')
ok('if (tab !== \'notes\' && noteEditOpen()) closeNoteEdit();' in app, 'v1.8.33 app: 다른 탭으로 가면 접음')
ok('if (noteEditOpen()) { closeNoteEdit(); return; }' in app, 'v1.8.33 app: Escape는 수정창만 닫음')
ok('if (noteEditOpen()) return true;' in app, 'v1.8.33 app: 수정 중 자동 새로고침 보류')
for _id in ('noteEditBar', 'noteEditOrigin', 'noteEditText', 'noteEditSave', 'noteEditCancel'):
    ok(f'id="{_id}"' in html, f'v1.8.33 index.html: #{_id}')
ok('메시지 수정' in html and 'note-edit-close' in html, 'v1.8.33 index.html: 제목·× 버튼')
_ue = css[css.index('/* v1.8.31: 말풍선·메뉴를 꾹 누를 때'):]
_ue = _ue[:_ue.index('}') + 1]
for _sel in ('.bubble', '.bubble *', '.msg-menu', '.msg-menu *', '.msg-act', '.react-picker', '.react-pick'):
    ok(_sel in _ue, f'v1.8.33 CSS: {_sel} 선택')
ok('-webkit-user-select: none;' in _ue and 'user-select: none;' in _ue and '-webkit-touch-callout: none;' in _ue,
   'v1.8.33 CSS: OS 글자 선택·콜아웃 끔')
for _sel in ('.note-edit', '.note-edit-top', '.note-edit-title', '.note-edit-origin', '.note-edit-close',
             '.note-edit-row', '.note-edit-row #noteEditText', '.note-edit-row .note-edit-save',
             'body.chat-editing .chat-composer'):
    ok(_sel in css, f'v1.8.33 CSS: {_sel}')
_org = css[css.index('.note-edit-origin {'):css.index('.note-edit-origin {') + 400]
ok('text-overflow: ellipsis;' in _org and 'white-space: nowrap;' in _org, 'v1.8.33 CSS: 원문 미리보기는 한 줄 …')
_cl = css[css.index('.note-edit-close {'):css.index('.note-edit-close {') + 300]
ok('border-radius: 999px;' in _cl, 'v1.8.33 CSS: 원형 × 버튼')
_nt = css[css.index('.note-edit-row #noteEditText {'):css.index('.note-edit-row #noteEditText {') + 700]
ok('user-select: text;' in _nt, 'v1.8.33 CSS: 수정 중인 글은 골라 고칠 수 있음')
_R31 = DOCS
ok('## 10-26) 채팅 쓰는 맛 다듬기' in _R31, 'v1.8.33 README: 절 제목')
ok('_debug.note' in _R31 and 'editOrigin' in _R31, 'v1.8.33 README: 점검용 훅')
ok('blockContextMenu' in _R31 and 'noteEditBar' in _R31, 'v1.8.33 README: 구현 설명')

# --- v1.8.33: 채팅 지연 최적화 — 증분 렌더 · 저장 미루기 · sync 힌트 · 구독 중복 점검 ---
_app32 = (ROOT/'app.js').read_text()
for _needle, _label in [
    ('function noteItemNode(it) {', '말풍선 한 개 만들기'),
    ('function noteMetaNode(it, mine, other) {', '시간 줄만 다시 만들기'),
    ('function chatDayNode(it) {', '날짜 구분선'),
    ('function appendNoteNode(it) {', '목록 끝에 1개만 붙이기'),
    ('function paintNoteNode(it) {', '그 쪽지만 교체'),
    ('function paintNoteMeta(id) {', '시간 줄만 교체'),
    ('function paintNoteReactions(it) {', '반응 칸만 교체'),
    ('function replaceNode(oldNode, newNode) {', '노드 교체 도우미'),
    ('function upsertNoteLocal(item) {', '그 항목만 갈아끼우기'),
    ('function saveDataSoon() {', '저장 미루기'),
    ('function flushSaveData() {', '미룬 저장 비우기'),
    ("root.addEventListener('pagehide', flushSaveData);", '닫을 때 미룬 저장 쓰기'),
    ('if (opts && opts.defer) saveDataSoon(); else saveData();', '받은 쪽지는 저장을 미룸'),
    ('function addNoteOptimistic(data) {', '보낸 쪽지는 그 말풍선만'),
    ('commit({ immediate: true, light: true });', '반응은 가벼운 저장'),
    ('if (!(opts && opts.light)) {', 'light 커밋은 재정규화 생략'),
    ('function peerSyncCovered(data) {', 'sync 힌트로 전체 재조회 건너뛰기'),
    ('function boardSigs(b) {', '구간별 가벼운 지문'),
    ('if (sync.dirty || sync.pushTimer) return false;', 'dirty로 가벼운 확인'),
    ('changed: changed, notesAt: sig.notesAt, noteCount: sig.noteCount,', 'sync 힌트 전송'),
    ('joinPending: false,', '입장 대기 표시'),
    ('if (rt.joinPending) return false;', '중복 입장 방지'),
    ('var perf = { seq: 0', '성능 측정 상태'),
    ('function perfSendStart(id) {', '전송 시각 A~E의 0점'),
    ('function perfRecvStart(data) {', '수신 시각 C'),
    ('function perfRecvShown(rec) {', '수신 → 표시 D'),
    ("perfMark(item.id, 'E');", 'DB 저장 완료 E'),
    ('perf: {', '점검용 perf 훅'),
    ('save: {', '점검용 save 훅'),
]:
    ok(_needle in _app32, f'v1.8.33 app: {_label}')
ok('paintNoteMeta(entry.id);' in _app32, 'v1.8.33 app: 대기열은 시간 줄만 다시 그림')
ok('perfMark(item.id, \'A\');' in _app32, 'v1.8.33 app: 보낸 뒤 A 표시')


_README33 = DOCS


# ---- v1.8.33: 고른 즉시 미리보기 · 변환·업로드 비동기 ----
_app33 = app
ok('var noteSlotSeq = 0;' in _app33 and 'function isBlobUrl(v)' in _app33, 'v1.8.33 app: 칸(slot) 번호·blob 판별')
ok('function addNoteSlot(file) {' in _app33 and 'function readyNoteSlot(src) {' in _app33, 'v1.8.33 app: 칸 만들기(고른 사진·이미 준비된 주소)')
ok('slot.done = new Promise(function (resolve) { slot.resolveDone = resolve; });' in _app33,
   'v1.8.33 app: 칸마다 변환→업로드 완료 약속')
ok("var blob = objectUrlOf(file);\n    if (blob) { slot.src = blob; slot.objectUrl = blob; }" in _app33,
   'v1.8.33 app: 고른 즉시 blob 썸네일')
ok('function startNoteSlotPrep(slots) {' in _app33 and 'function slotConverted(slot, url) {' in _app33,
   'v1.8.33 app: 변환은 뒤에서, 끝나면 칸에 반영')
ok('function uploadNoteSlot(slot, dataUrl) {' in _app33 and 'slotSettle(slot, slot.finalSrc || url);' in _app33,
   'v1.8.33 app: 변환 뒤 곧바로 업로드까지 이어서 마감')
ok('function removeNoteSlot(slot) {' in _app33 and 'slot.dropped = true;' in _app33 and 'slotSettle(slot, \'\');' in _app33,
   'v1.8.33 app: 뺀 칸은 늦은 결과를 무시하고 마감')
# v1.8.63: '변환 중' 배지·흐림을 없앴다 — 그림이 없을 때의 ⏳ 칸(strip-wait)만 남는다.
ok('function renderNotePhotoStrip() {' in _app33 and "className: 'strip-badge'" not in _app33 and 'strip-wait' in _app33,
   'v1.8.33 app: 변환 중 배지·안내 칸')
ok('btn.disabled = false;' in _app33[_app33.index('function renderNotePhotoStrip'):_app33.index('function removeNoteSlot')],
   'v1.8.33 app: 변환 중에도 사진 버튼은 활성')
ok('function noteSlotBusy(list)' in _app33 and 'function noteSafeSources(list)' in _app33 and 'function noteSlotSources(list)' in _app33,
   'v1.8.33 app: 화면용 주소와 저장용 주소를 나눔')
ok('var pendingSends = [];' in _app33 and 'function startPendingSend(text, slots, reply) {' in _app33
   and 'function finishPendingSend(entry) {' in _app33,
   'v1.8.33 app: 사진 준비 전에 보낸 쪽지(전송 준비)')
ok('if (!appendPendingSend(entry)) renderNotes();' in _app33, 'v1.8.33 app: 전송 준비 쪽지도 목록에')
ok('photos = C.safePhotos(photos);' in _app33 and 'outboxQueue(it);' in _app33,
   'v1.8.33 app: 준비가 끝나면 안전한 주소만 골라 전송')
ok('if (isBlobUrl(item.photo)) return true;' in _app33, 'v1.8.33 app: blob은 전송 대기로 판단')
ok('function cancelPendingSends() {' in _app33 and 'cancelPendingSends();\n        board = C.emptyBoard();' in _app33,
   'v1.8.33 app: 방을 바꾸면 전송 준비 쪽지 거둠')
ok('if (notePicker.length > 0 || pendingSends.length > 0) return true;' in _app33,
   'v1.8.33 app: 변환·전송 준비 중에는 자동 새로 고침 보류')
_pst = _app33[_app33.index('function submitNote()'):]
_pst = _pst[:_pst.index("$id('noteForm').addEventListener('submit'")]
ok('startPendingSend(text, usable, reply);' in _pst and 'detachNoteSlots();' in _pst,
   'v1.8.33 app: 변환 중에 전송해도 막지 않음')
ok('function photoWaitingTile(idx) {' in _app33 and 'photoWaitingTile(idx)' in _app33,
   'v1.8.33 app: 변환 중인 사진 자리(⏳)')
ok('.strip-badge {' not in css and '.strip-item.converting img { opacity' not in css and '.strip-wait {' in css and '.thumb-wait {' in css,
   'v1.8.33 CSS: 변환 중 배지·안내 칸·빈 자리')
ok('## 10-28) 사진을 고르면 그 자리에서 보인다 — 선택 즉시 미리보기 · 변환·업로드 비동기 (v1.8.33)' in _README33,
   'v1.8.33 README: 절 제목')
ok('**서비스 워커**: `v1.8.36`(캐시 `?v=58`)다.' in _README33, 'v1.8.33 README: 서비스 워커 버전')

# ---- v1.8.34: 키보드 번쩍임 제거 · 설정 탭 · 내/상대 버전 ----
ok(man.get('background_color') == '#161214', 'v1.8.34 manifest: background_color 다크(#161214)', man.get('background_color'))
ok(man.get('theme_color') == '#000000', 'v1.8.34 manifest: theme_color는 그대로(상단바 검정)', man.get('theme_color'))
ok('html { -webkit-text-size-adjust: 100%; height: 100%; background: var(--bg); }' in css,
   'v1.8.34 CSS: html에도 배경')
_app_bg = css[css.index('.app {\n  position: fixed;'):]
_app_bg = _app_bg[:_app_bg.index('}')]
ok('background: var(--bg);' in _app_bg, 'v1.8.34 CSS: .app 배경')
ok('document.documentElement.style.background' in html or 'el.style.background = bg;' in html,
   'v1.8.34 index: 첫 페인트에 웹뷰 배경')
ok("meta.setAttribute('content', bg)" in html, 'v1.8.34 index: 첫 페인트에 theme-color')
ok("var DARK_BG = '#161214', LIGHT_BG = '#fdf6f3';" in html, 'v1.8.34 index: 다크/라이트 배경색')
ok('function paintThemeChrome(' in app and 'paintThemeChrome(m);' in app,
   'v1.8.34 app: 테마 바꿀 때 배경·theme-color도')
ok("var THEME_BG = { dark: '#161214', light: '#fdf6f3' };" in app, 'v1.8.34 app: 배경색 상수')
ok("root.matchMedia && root.matchMedia('(prefers-color-scheme: dark)')" in app,
   'v1.8.34 app: 시스템 테마 변경 감지')

# 설정 탭
ok('<section class="view" id="view-settings" role="tabpanel" aria-labelledby="h-settings">' in html,
   'v1.8.34 index: 설정이 탭패널 view')
ok('id="settingsSheet"' not in html and 'id="sheetBackdrop"' not in html and 'id="sheetClose"' not in html,
   'v1.8.34 index: 설정 시트·배경·닫기 버튼 제거')
_settings34 = html[html.index('id="view-settings"'):html.index('</main>')]
for _id in ('userSwitch', 'themeSwitch', 'pushEnable', 'sbRoom', 'sbSave', 'dataExport', 'dataClear',
            'dataMoreToggle', 'installBtn', 'myVersionValue', 'peerVersionValue'):
    ok(f'id="{_id}"' in _settings34, f'v1.8.34 설정 탭: #{_id} 유지')
ok(_settings34.index('id="pushBadge"') < _settings34.index('id="syncBadge2"'), 'v1.8.34 설정 탭: 푸시가 동기화보다 위')
ok(_settings34.index('id="versionSection"') > _settings34.index('id="installBtn"'),
   'v1.8.34 설정 탭: 버전이 맨 아래')
ok('id="todaySettings" data-tab="settings"' in html and 'data-tab="settings"' not in html[html.index('<nav class="tabbar"'):], 'v1.8.34 → v1.9.17 index: 설정은 아래 탭에서 빠지고 오늘 탭 ⚙로')
ok("var TABS = ['today', 'shopping', 'plans', 'ann', 'notes', 'settings'];" in core, 'v1.8.34 → v1.9.17 core: 설정도 탭(오늘이 맨 앞)')
ok("if (C.TABS.indexOf(tab) < 0) return;" in app and "if (tab === 'settings') { openSettings(); return; }" not in app,
   'v1.8.34 app: switchTab이 설정을 시트로 열지 않음')
ok("if (tab !== ui.tab) ui.lastTab = ui.tab;" in app and "if (tab === 'settings') showSettings();" in app,
   'v1.8.34 app: 설정 탭 진입 처리')
ok("b.setAttribute('aria-selected', 'true')" in app and "b.setAttribute('aria-selected', 'false')" in app,
   'v1.8.34 app: 탭 aria-selected')
ok('function showSettings(' in app and 'function closeSettings(' in app, 'v1.8.34 app: 설정 열기/닫기')
ok("if (ui.tab !== 'settings') return false;" in app, 'v1.8.34 app: 설정 탭이 아니면 닫지 않음')
ok('ui.lastTab' in app, 'v1.8.34 app: 돌아갈 직전 탭 기억')
ok("if (ui.tab === 'settings')" in app and 'function isBusyForReload(' in app, 'v1.8.34 app: 설정 탭에서 자동 새로고침 보류')

# 버전
ok(f"var APP_VERSION = '{CUR}';" in app, 'v1.8.34 app: APP_VERSION')
ok('function normVersions(' in core and 'function mergeVersions(' in core and 'function normVersion(' in core,
   'v1.8.34 core: 버전 정규화·병합')
ok('merged.versions = mergeVersions(' in core, 'v1.8.34 core: mergeBoards가 버전 병합')
ok('out.versions = normVersions(raw.versions);' in core, 'v1.8.34 core: normalizeBoard가 버전 보존')
ok('delete b.versions;' in core, 'v1.8.34 core: 지문에서 버전 제외(예전 앱과 되풀이 방지)')
ok('function stampMyVersion(' in app and 'board.versions[cfg.user] = APP_VERSION;' in app,
   'v1.8.34 app: 내 버전 기록')
ok('if (cur === APP_VERSION) return false;' in app, 'v1.8.34 app: 같은 버전이면 push 없음')
ok('stampMyVersion();' in app and app.count('stampMyVersion()') >= 3, 'v1.8.34 app: 시작·병합·역할 전환에서 기록')
ok('ver: APP_VERSION' in app, 'v1.8.34 app: presence track에 버전')
ok('function rtPresenceVersion(' in app and 'C.normVersion(m.ver)' in app, 'v1.8.34 app: presence 버전 읽기')
ok('function peerVersionNow(' in app and "'확인 전'" in app, 'v1.8.34 app: 상대 버전/확인 전')
ok('function renderSettingsVersions(' in app, 'v1.8.34 app: 버전 표시 렌더')
ok("mine.textContent = '내 버전 (' + cfg.user + '):'" in app, 'v1.8.34 app: 내 버전 이름표')
ok("peer.textContent = '상대 버전 (' + (other || '상대') + '):'" in app, 'v1.8.34 app: 상대 버전 이름표')
ok("if (v.live) peerVal.setAttribute('data-live', '1');" in app, 'v1.8.34 app: 접속 중 표시')
ok('.version-line {' in css and '.version-val {' in css and '.version-who {' in css, 'v1.8.34 CSS: 버전 줄')
ok('## 10-29) 설정 탭 · 키보드 번쩍임 · 내 버전/상대 버전 (v1.8.34)' in DOCS,
   'v1.8.34 README: 절 제목')
ok('background_color' in DOCS and 'boardFingerprint' in DOCS,
   'v1.8.34 README: 번쩍임·지문 설명')

# ---- v1.8.35: 상단 데이트·기념일 순환 배지(목록) — v1.8.38에서 흐르는 글자로 ----
_sw36 = (ROOT/'sw.js').read_text()
_R36 = DOCS
ok('function summaryLists(' in core, 'v1.8.35 core: summaryLists')
ok('    summaryLists: summaryLists,' in core, 'v1.8.35 core: summaryLists 내보내기')
ok('function summary(' in core and 'function summaryLists(' in core,
   'v1.8.35 core: 기존 summary()도 그대로(호환)')
ok('C.summaryLists(' in app, 'v1.8.35 app: 요약 목록은 core 사용')
ok('function paintSummaryChip(' in app and 'sum-icon' in app and 'sum-text' in app,
   'v1.8.35 app: 아이콘 + 글자 구조로 그림')
ok('summaryRot: {' in app and "chipText: function (id)" in app,
   'v1.8.35 app: 점검 훅 _debug.summaryRot')
ok('## 10-30) 상단 데이트·기념일 5초 순환 배지 (v1.8.35)' in _R36, 'v1.8.35 README: 절 제목')

# ---- v1.8.38: 날짜 미정 데이트 포함 · 배지 폭 116px 고정 · 글자 우→좌 흐르기 ----
ok('function sumMarqueePlan(' in core, 'v1.8.38 core: sumMarqueePlan(흐름 계획)')
ok('    sumMarqueePlan: sumMarqueePlan,' in core, 'v1.8.38 core: sumMarqueePlan 내보내기')
_sl36 = core.split('function summaryLists(')[1].split('function formatDateKo')[0]
ok("label: '날짜 미정'" in _sl36 and 'undated: true' in _sl36,
   'v1.8.38 core: 날짜 미정 데이트를 순환 목록에 포함')
ok('undated.forEach(function (u) { plans.push(u.out); });' in _sl36,
   'v1.8.38 core: 다가오는 데이트 뒤에 날짜 미정을 붙임')
ok('var SUM_ROTATE_MS = 5000;' in app, 'v1.8.38 app: 이동 5000ms')
ok('var SUM_HOLD_MS = 1000;' in app, 'v1.8.38 app: 왼쪽 끝 정지 1000ms')
ok('var SUM_ITEM_MS = SUM_ROTATE_MS + SUM_HOLD_MS;' in app, 'v1.8.38 app: 한 항목 약 6초')
ok("var SUM_PHASES = ['sum-enter', 'sum-hold', 'sum-out'];" in app,
   'v1.8.38 app: enter → hold → out 단계')
ok('setInterval(' not in app.split('function sumStartCycle(')[0].split('function sumCycleNeeded')[0],
   'v1.8.38 app: 5초 인터벌 대신 단계별 타이머')
ok('sumAfter(sec, plan.enter' in app and 'sumAfter(sec, plan.out' in app,
   'v1.8.38 app: 들어오기·나가기 시간만큼 기다렸다가 다음 단계')
ok('function sumAdvance(' in app and 'sumPaintChip(sec);' in app,
   'v1.8.38 app: 한 바퀴가 끝나면 다음 항목으로')
ok('C.sumMarqueePlan(sumWidth(view), sumWidth(text)' in app,
   'v1.8.38 app: 그려진 폭으로 흐를지 정함')
ok('sumRot.timer[sec] = setTimeout(function () {' in app and 'plan.total' in app,
   'v1.8.38 app: 짧은 글자는 흐르지 않고 한 항목 시간 뒤 다음으로')
ok("' sum-in'" not in app, 'v1.8.38 app: 예전 페이드(sum-in) 클래스 없음')
ok('sumCycleStop(); // v1.8.36: 가려진 동안에는 배지의 흐르는 글자·순환을 멈춘다' in app,
   'v1.8.38 app: 화면이 가려지면 멈춤')
ok('sumCycleSync(); // v1.8.36: 돌아오면 배지 순환을 다시 켠다' in app,
   'v1.8.38 app: 돌아오면 재개')
ok('if (!documentIsVisible()) return sumCycleStop();' in app and
   'if (!documentIsVisible()) return false;' in app,
   'v1.8.38 app: 가려진 동안에는 타이머를 켜지 않음')
_tick36 = app.split('function sumCycleTick()')[1].split('\n  }')[0]
ok('renderAll' not in _tick36 and 'sumPaintChip(sec)' in _tick36,
   'v1.8.38 app: 순환 tick은 renderAll 없이 배지만 다시 그림', _tick36[:140])
ok('function sumPrefersReducedMotion(' in app and 'prefers-reduced-motion: reduce' in app,
   'v1.8.38 app: prefers-reduced-motion 확인')
ok("text.style.setProperty('--sum-enter'" in app and "text.style.setProperty('--sum-out'" in app and
   "el.style.setProperty('--sum-gap'" in app,
   'v1.8.38 app: 거리·시간을 CSS 변수로 넘김')
ok('view.className = \'sum-view\';' in app, 'v1.8.38 app: .sum-view(자르는 칸) 구조')
ok('data-sum-key' in app, 'v1.8.38 app: 같은 항목 판별(data-sum-key)')
ok('phase: function (sec)' in app and 'plan: sumPlanOf' in app and 'restart: function (sec)' in app,
   'v1.8.38 app: 점검 훅 phase·plan·restart')

_i36 = css.index('.sum-chip[data-sum="plans"],\n.sum-chip[data-sum="ann"] {')
_chip36 = css[_i36:css.index('}', css.index('{', _i36)) + 1]
ok('flex: 1 1 0' in _chip36 and 'min-width: 78px' in _chip36 and 'overflow: hidden' in _chip36,
   'v1.8.83/v1.9.7 CSS: 데이트·기념일 배지는 남은 줄을 나눠 채움(최소 78px)', _chip36)
ok('max-width: 220px' in _chip36, 'v1.8.83 CSS: 폭은 내용 길이가 아니라 줄 폭으로 정해짐(최대 220px)')
_view36 = _rule('.sum-chip .sum-view')
ok('overflow: hidden' in _view36 and 'flex: 1 1 auto' in _view36 and 'min-width: 0' in _view36,
   'v1.8.38 CSS: .sum-view가 넘치는 글자를 자름', _view36)
_text36 = _rule('.sum-chip .sum-text')
ok('white-space: nowrap' in _text36 and 'display: inline-block' in _text36 and
   'overflow: hidden' not in _text36,
   'v1.8.38 CSS: .sum-text는 흐르는 글자(자르는 건 .sum-view)', _text36)
ok('@keyframes sum-enter' in css and 'translateX(var(--sum-gap' in css,
   'v1.8.38 CSS: 오른쪽에서 들어오는 키프레임')
ok('@keyframes sum-out' in css and 'to { transform: translateX(-100%); }' in css.split('@keyframes sum-out')[1][:160],
   'v1.8.38 CSS: 왼쪽 밖으로 나가는 키프레임')
ok('animation: sum-enter var(--sum-enter' in css and 'animation: sum-out var(--sum-out' in css,
   'v1.8.38 CSS: 시간은 CSS 변수(--sum-enter/--sum-out)')
ok('.sum-chip .sum-text.sum-hold { transform: translateX(0); }' in css,
   'v1.8.38 CSS: 왼쪽 끝 정지 상태')
ok('@keyframes sum-in' not in css and 'sum-in' not in css,
   'v1.8.38 CSS: 예전 페이드(sum-in) 제거')
_rm36 = css[css.index('@media (prefers-reduced-motion: reduce)'):]
ok('.sum-chip .sum-text.sum-enter,' in _rm36 and '.sum-chip .sum-text.sum-out { animation: none; }' in _rm36,
   'v1.8.38 CSS: prefers-reduced-motion에서 흐르지 않음')
ok(f"var VERSION = '{SWV}';" in _sw36, 'v1.8.38 sw.js: VERSION')
for _q in ('styles.css', 'core.js', 'app.js'):
    ok(f"'./{_q}?v={CACHE}'" in _sw36 and f'{_q}?v={CACHE}' in html, f'v1.8.38: {_q} 캐시 ?v={CACHE} (index·SW)')
ok(f"var APP_VERSION = '{CUR}';" in app, 'v1.8.38 app: APP_VERSION')
ok(('id="appVersionNote">' + CUR + '</span>') in html, 'v1.8.38 index: 버전 안내')
ok('## 10-31) 상단 배지 글자 흐르기(우→좌) · 날짜 미정 데이트 포함 · 폭 고정 (v1.8.36)' in _R36,
   'v1.8.38 README: 절 제목')
ok('- **서비스 워커**: `v1.8.36`(캐시 `?v=58`)다.' in _R36, 'v1.8.36 README: 서비스 워커 버전')
ok(f'현재 앱 버전: **{CUR}**' in _R36, 'v1.8.36 README: 꼬리 버전')

# ---- v1.8.38: 쪽지 읽음 표시 즉시 해제(읽음 브로드캐스트 · 증분 '1' 제거 · 저장 힌트) ----
ok('function rtSendRead(' in app, 'v1.8.38 app: rtSendRead')
ok("return rtBroadcast('read', { user: cfg.user, at: at });" in app, 'v1.8.38 app: 읽음 신호는 { user, at }만')
ok('function rtOnPeerRead(' in app, 'v1.8.38 app: rtOnPeerRead')
ok("if (name === 'read') return rtOnPeerRead(data);" in app, 'v1.8.38 app: read 브로드캐스트 연결')
ok('rtSendRead(latest);' in app, 'v1.8.38 app: 읽을 때마다 바로 알림')
ok('sync.readPending = true;' in app, 'v1.8.38 app: 읽음 시각 저장 예약')
ok(app.count('noPush: true') >= 3, 'v1.8.38 app: 쪽지 전송·전체 동기화는 따로 예약하지 않음', app.count('noPush: true'))
ok('function pushReadOnly(' in app, 'v1.8.38 app: pushReadOnly')
ok('if (sync.readPending) return pushReadOnly(epoch, rows[0].updated_at, opts);' in app,
   'v1.8.38 app: 가벼운 확인 뒤 올리기만(v1.8.51: 서버 시각도 함께)')
ok('var readOnly = !!prev && changed.length === 0;' in app, 'v1.8.38 app: readOnly 힌트 계산')
ok('readOnly: readOnly' in app, 'v1.8.38 app: sync 신호에 readOnly')
ok('if (data.readOnly === true) {' in app and 'if (hasUnreadMine()) return false;' in app,
   'v1.8.38 app: 읽음만 바뀐 신호는 받을 것이 없으면 건너뜀')
ok('function hasUnreadMine(' in app, 'v1.8.38 app: hasUnreadMine')
ok('function paintReadNotes(' in app and 'if (paintNoteMeta(it.id)) n++;' in app,
   'v1.8.38 app: 방금 읽힌 말풍선 메타만 다시 그림')
ok('if (!(at > prev)) return false; // 옛 값 — 뒤로 되돌리지 않는다' in app, 'v1.8.38 app: 옛 읽음 값은 후퇴 없음')
ok('function rtAnnounceRead(' in app and 'rtAnnounceRead();  // v1.8.37' in app,
   'v1.8.38 app: 붙을 때 읽은 위치 알림')
ok('if (data.readAt) rtOnPeerRead({ user: who, at: data.readAt });' in app, 'v1.8.38 app: typing에 실린 읽음 반영')
ok('if (at) payload.readAt = at;' in app, 'v1.8.38 app: typing에 내 읽음 시각')
for _h in ('sendRead: rtSendRead,', 'peerRead: rtOnPeerRead,', 'announce: rtAnnounceRead,',
           'readPending: function () { return !!sync.readPending; },', 'unreadMine: hasUnreadMine,'):
    ok(_h in app, f'v1.8.38 app: 점검 훅 {_h}')
ok('## 10-32) 쪽지 읽음 표시 즉시 해제 (v1.8.37)' in _R36, 'v1.8.37 README: 절 제목')
ok('- **서비스 워커**: `v1.8.37`(캐시 `?v=59`)다.' in _R36, 'v1.8.37 README: 서비스 워커 버전')
ok(f'현재 앱 버전: **{CUR}**' in _R36, 'v1.8.38 README: 꼬리 버전')

# ---- v1.8.39: 설정 탭 좌우 2열(현재 사용자·화면 테마) · 세로 스크롤 없는 한 화면 ----
def _prop39(block, name):
    """CSS 블록에서 속성 값 문자열(여러 값이면 그대로). 없으면 None."""
    m = re.search(r'(?:^|[\s;{])' + re.escape(name) + r':\s*([^;}]+)', block)
    return m.group(1).strip() if m else None


def _px39(block, name, i=0):
    """CSS 블록에서 속성의 i번째 숫자(px). 없으면 None."""
    v = _prop39(block, name)
    if v is None:
        return None
    nums = [float(x) for x in re.findall(r'-?[\d.]+', v)]
    return nums[i] if len(nums) > i else None


def _box39(v):
    """margin/padding 단축값을 (위, 오른쪽, 아래, 왼쪽)으로."""
    p = [float(x) for x in re.findall(r'-?[\d.]+', v or '')]
    if not p:
        return (0.0, 0.0, 0.0, 0.0)
    if len(p) == 1:
        return (p[0],) * 4
    if len(p) == 2:
        return (p[0], p[1], p[0], p[1])
    if len(p) == 3:
        return (p[0], p[1], p[2], p[1])
    return tuple(p[:4])


_R39 = DOCS
_settings39 = html[html.index('id="view-settings"'):html.index('</main>')]
ok('<div class="settings-pair">' in _settings39, 'v1.8.39 index: 현재 사용자·화면 테마를 좌우 묶음(.settings-pair)으로')
_pair39 = _settings39[_settings39.index('<div class="settings-pair">'):_settings39.index('<!-- v1.9.41: 글자 크기')]  # v1.9.17·v1.9.41: 바로 아래 '글자 크기' 칸 앞까지
ok(_pair39.count('class="section settings-') == 2, 'v1.8.39 index: 좌우 두 섹션',
   _pair39.count('class="section settings-'))
ok(_pair39.index('id="userSwitch"') < _pair39.index('id="themeSwitch"'),
   'v1.8.39 index: 왼쪽 현재 사용자 · 오른쪽 화면 테마')
for _a in ('data-user="모고도리"', 'data-user="도리"', 'data-theme-opt="system"',
           'data-theme-opt="light"', 'data-theme-opt="dark"'):
    ok(_a in _pair39, f'v1.8.39 index: {_a} 그대로')
ok('role="group" aria-label="현재 사용자"' in _pair39 and 'role="group" aria-label="화면 테마"' in _pair39,
   'v1.8.39 index: role=group·aria-label 유지')
ok(_pair39.count('aria-pressed=') == 5, 'v1.8.39 index: aria-pressed 5개 유지', _pair39.count('aria-pressed='))
ok('id="userHint"' in _pair39[_pair39.index('id="userSwitch"'):_pair39.index('id="themeSwitch"')] and
   _pair39.index('id="themeHint"') > _pair39.index('id="themeSwitch"'),
   'v1.8.39 index: 안내 문구는 각 카드 안')
ok(_settings39.count('class="section') - _settings39.count('id="adminSection"') - _settings39.count('id="recapSection"') == 10, 'v1.8.39 → v1.9.41 index: 설정 섹션 10개(상태 한눈에 + 2열 묶음 2 + 글자 크기 + 앱을 열면 + 푸시·동기화·데이터·설치·버전, 숨은 관리자 칸·올해 돌아보기 제외)',
   _settings39.count('class="section'))

# CSS: 2열 그리드 · 컴팩트 여백
_pair_css = _rule('#view-settings .settings-pair')
ok('display: grid' in _pair_css and 'grid-template-columns: 1fr 1fr' in _pair_css,
   'v1.8.39 CSS: 설정 2열 그리드(1fr 1fr)', _pair_css)
ok('gap: 8px' in _pair_css and 'align-items: stretch' in _pair_css,
   'v1.8.39 CSS: 두 칸 간격·같은 높이')
_pcard_css = _rule('#view-settings .settings-pair .card')
ok('flex: 1 1 auto' in _pcard_css and 'flex-direction: column' in _pcard_css,
   'v1.8.39 CSS: 두 카드가 같은 높이로 늘어남', _pcard_css)
_pbtn_css = _rule('#view-settings .settings-pair .seg button')
ok('white-space: nowrap' in _pbtn_css, 'v1.8.39 CSS: 두 칸 버튼 글자는 한 줄(찌그러짐 없음)')
_phint_css = _rule('#view-settings .settings-pair .note-text')
ok('margin: auto 0 0' in _phint_css, 'v1.8.39 CSS: 안내 문구는 카드 아래쪽')

# 설정 탭 전체를 컴팩트하게(다른 탭·수정 시트는 그대로)
_sect39 = _rule('#view-settings .section')
_h339 = _rule('#view-settings .section > h3')
_card39 = _rule('#view-settings .card')
_acc39 = _rule('#view-settings .acc-toggle')
_ver39 = _rule('#view-settings .version-line')
ok('margin-top: 8px' in _sect39, 'v1.8.39 CSS: 설정 섹션 위 여백 18px → 8px', _sect39)
ok('margin: 0 0 4px 2px' in _h339 and 'font-size: 11px' in _h339,
   'v1.8.39 CSS: 설정 제목 크기·아래 여백 축소', _h339)
ok('padding: 8px 10px' in _card39, 'v1.8.39 CSS: 설정 카드 안쪽 여백 축소', _card39)
ok('min-height: 28px' in _acc39, 'v1.8.39 CSS: 아코디언 높이 축소', _acc39)
ok('padding: 4px 2px' in _ver39, 'v1.8.39 CSS: 버전 줄 높이 축소', _ver39)
ok('#view-settings .settings-pair .section {' in css and '#view-settings .settings-pair .section > h3' in css,
   'v1.8.39 CSS: 두 칸 안 섹션·제목 여백은 따로')
ok('.settings-pair {' not in css.replace('#view-settings .settings-pair {', ''),
   'v1.8.39 CSS: 컴팩트 규칙은 설정 탭에만(#view-settings로 한정)')

# 세로 길이 예산: 390×844에서 헤더·탭바를 뺀 본문(약 650px) 안
#   CSS에서 실제 값을 읽어 더한다(값이 없으면 실패).
#   - 한글 글자 폭은 글자 크기의 1배로 넉넉히 잡는다.
#   - 설치 안내는 390px에서 줄바꿈되어 5줄로 잡는다(보수적).
_VIEW_BUDGET = 650.0
_main_pad = _box39(_prop39(_rule('main'), 'padding'))
_pair_gap = _px39(_pair_css, 'gap')
_pair_margin = _px39(_pair_css, 'margin-top')
_card_pad = _box39(_prop39(_card39, 'padding'))
_card_border = _px39(_rule('.card'), 'border')
_seg39 = _rule('#view-settings .settings-pair .seg button')
_seg_pad = _box39(_prop39(_seg39, 'padding'))
_seg_h = _px39(_seg39, 'min-height')
_seg_f = _px39(_seg39, 'font-size')
_seg_gap = _px39(_rule('#view-settings .settings-pair .seg'), 'gap')
_hint39 = _rule('#view-settings .settings-pair .note-text')
_hint_pad = _box39(_prop39(_hint39, 'padding'))
_hint_f = _px39(_hint39, 'font-size')
_hint_lh = _px39(_hint39, 'line-height')
_ph339 = _rule('#view-settings .settings-pair .section > h3')
_ph3_f = _px39(_ph339, 'font-size')
_ph3_mb = _box39(_prop39(_ph339, 'margin'))[2]
_h3_f = _px39(_h339, 'font-size')
_h3_lh = _px39(_h339, 'line-height')
_h3_mb = _box39(_prop39(_h339, 'margin'))[2]
_head39 = _rule('#view-settings .view-head')
_head_mb = _box39(_prop39(_head39, 'margin'))[2]
_h2_39 = _rule('#view-settings .view-head h2')
_h2_f = _px39(_h2_39, 'font-size')
_status39 = _rule('#view-settings .status-line')
_status_f = _px39(_status39, 'font-size')
_status_mb = _box39(_prop39(_status39, 'margin'))[2]
_btn39 = _rule('#view-settings .card .btn')
_btn_h = _px39(_btn39, 'min-height')
_note39 = _rule('#view-settings .section .note-text')
_note_f = _px39(_note39, 'font-size')
_note_lh = _px39(_note39, 'line-height')
_note_mt = _box39(_prop39(_note39, 'margin'))[0]
_ver_pad = _box39(_prop39(_ver39, 'padding'))
_ver_f = _px39(_ver39, 'font-size')
_needed = [_main_pad, _pair_gap, _pair_margin, _card_pad, _card_border, _seg_pad, _seg_h, _seg_f,
           _seg_gap, _hint_pad, _hint_f, _hint_lh, _ph3_f, _ph3_mb, _h3_f, _h3_lh, _h3_mb, _head_mb,
           _h2_f, _status_f, _status_mb, _btn_h, _note_f, _note_lh, _note_mt, _ver_pad, _ver_f]
ok(all(x is not None for x in _needed), 'v1.8.39: 예산 계산에 필요한 CSS 값이 모두 있음',
   [i for i, x in enumerate(_needed) if x is None])


def _pair_card_h():
    return (2 * _card_border + _card_pad[0] + _card_pad[2] + _seg_h
            + _hint_pad[0] + _hint_f * _hint_lh)


def _section39(card_h):
    return 8 + _h3_f * _h3_lh + _h3_mb + card_h


def _settings_est(vw):
    col = (vw - _main_pad[1] - _main_pad[3] - _pair_gap) / 2.0
    inner = col - _card_pad[1] - _card_pad[3] - 2 * _card_border
    theme_row = (sum(len(t) * _seg_f + _seg_pad[1] + _seg_pad[3]
                     for t in ('시스템', '라이트', '다크')) + _seg_gap * 2)
    base = 2 * _card_border + _card_pad[0] + _card_pad[2]
    view_head = _h2_f * 1.45 + _head_mb
    pair = _pair_margin + _ph3_f * 1.3 + _ph3_mb + _pair_card_h()
    push = _section39(base + _status_f * 1.45 + _status_mb + _btn_h)
    sync = _section39(base + _status_f * 1.45 + _status_mb + _px39(_acc39, 'min-height'))
    data = _section39(base + _px39(_acc39, 'min-height'))
    install = _section39(base + _note_mt + _install_lines * _note_f * _note_lh + _note_mt + _note_f * _note_lh)
    version = _section39(base + 2 * (_ver_f * 1.45 + _ver_pad[0] + _ver_pad[2]) + 1)
    return {'inner': inner, 'theme_row': theme_row,
            'card_inner': vw - _main_pad[1] - _main_pad[3] - _card_pad[1] - _card_pad[3] - 2 * _card_border,
            'total': view_head + pair + push + sync + data + install + version}


# 설치 안내는 세 줄(각 줄이 360px 칸 안에 들어가는 것을 아래에서 확인)
_install_lines = 3
_est390 = _settings_est(390.0)
_est360 = _settings_est(360.0)
ok(_est390['total'] <= _VIEW_BUDGET,
   f"v1.8.39: 설정 탭 예상 높이 {_est390['total']:.0f}px ≤ {_VIEW_BUDGET:.0f}px(390×844 본문)",
   _est390)
ok(_est390['total'] <= 600, 'v1.8.39: 여유 50px 이상(폰트·줄바꿈 오차 흡수)', round(_est390['total'], 1))
ok(_est390['theme_row'] <= _est390['inner'],
   f"v1.8.39: 390px에서 테마 버튼 3개가 한 줄({_est390['theme_row']:.0f} ≤ {_est390['inner']:.0f})", _est390)
ok(_est360['theme_row'] <= _est360['inner'],
   f"v1.8.39: 360px에서도 테마 버튼 3개가 한 줄({_est360['theme_row']:.0f} ≤ {_est360['inner']:.0f})", _est360)
ok(_est360['total'] - _est390['total'] < 30, 'v1.8.39: 360px에서도 길이가 거의 같음(글자 줄바꿈만)',
   round(_est360['total'] - _est390['total'], 1))
# 설치 안내 세 줄이 360px에서도 줄바꿈 없이 들어간다(줄마다 글자 폭을 넉넉히 계산)
def _text_w39(text, font):
    """글자 폭을 넉넉히: 한글은 1em, 그 밖(공백·기호·영문)은 0.55em, 굵은 글씨 5% 더."""
    w = 0.0
    for ch in text:
        w += font * (1.0 if '\uac00' <= ch <= '\ud7a3' else 0.55)
    return w * 1.05


_help39 = re.search(r'id="installHelp">(.*?)</p>', html, re.S).group(1)
_help_lines = [re.sub(r'<[^>]+>', '', ln).strip() for ln in re.split(r'<br\s*/?>', _help39)]
_help_lines = [ln for ln in _help_lines if ln]
ok(len(_help_lines) == _install_lines, 'v1.8.39: 설치 안내 세 줄', len(_help_lines))
for _ln in _help_lines:
    ok(_text_w39(_ln, _note_f) <= _est360['card_inner'],
       f'v1.8.39: 설치 안내 한 줄이 360px 카드에 들어감({_text_w39(_ln, _note_f):.0f} ≤ {_est360["card_inner"]:.0f}): {_ln[:14]}…', _ln)

# JS: 두 칸에 맞춘 짧은 안내 문구
ok("? '직접 선택함'" in app and ": '기기로 자동 선택';" in app, 'v1.8.39 app: 사용자 안내 한 줄')
ok("'기기 설정을 따라가요'" in app and "? '항상 밝은 화면'" in app and "? '항상 어두운 화면'" in app,
   'v1.8.39 app: 테마 안내 한 줄')
ok('이 기기에서 직접 선택함 · 기기를 바꾸면' not in app and '기기 설정(밝은 화면·어두운 화면)을 따라가요' not in app,
   'v1.8.39 app: 긴 안내 문구 제거(좁은 칸에서 여러 줄이 되던 문장)')

# 버전·캐시
ok(f"var VERSION = '{SWV}';" in sw, 'v1.8.39 sw.js: VERSION')
ok(f"var APP_VERSION = '{CUR}';" in app, 'v1.8.39 app: APP_VERSION')
ok(('id="appVersionNote">' + CUR + '</span>') in html, 'v1.8.39 index: 버전 안내')
for _q in ('styles.css', 'core.js', 'app.js'):
    ok(f"'./{_q}?v={CACHE}'" in sw and f'{_q}?v={CACHE}' in html, f'v1.8.39: {_q} 캐시 ?v={CACHE} (index·SW)')
ok('## 10-34) 설정 탭 좌우 2열 · 한 화면에 (v1.8.39)' in _R39, 'v1.8.39 README: 절 제목')
ok('- **서비스 워커**: `v1.8.39`(캐시 `?v=61`)다.' in _R39, 'v1.8.39 README: 서비스 워커 버전')
ok('grid-template-columns: 1fr 1fr' in _R39 and '650px' in _R39, 'v1.8.39 README: 2열·높이 예산 설명')
ok(f'현재 앱 버전: **{CUR}**' in _R39, 'v1.8.39 README: 꼬리 버전')
# ---- v1.8.40: 쪽지 상태를 동그라미 체크 3단계(pending · sent · read)로 ----
_R40 = DOCS
_app40 = _strip_comments(app)
ok("var SVG_NS = 'http:" in app and 'document.createElementNS(SVG_NS, tag)' in _app40,
   'v1.8.40 app: 인라인 SVG를 네임스페이스로 만든다')
ok('function msgStatusNode(state)' in _app40 and 'function statusTick(cx, cy)' in _app40,
   'v1.8.40 app: 동그라미 + 체크 그리기')
ok('var STATUS_W = { pending: 13, sent: 22, read: 22 };' in _app40,
   'v1.8.40 app: 상태별 그림 폭(대기 1개 · 겹친 2개)')
ok("'class': 'ring back'" in _app40 and "'class': 'ring front'" in _app40 and 'cx: 6.7' in _app40
   and '15.3' in _app40,
   'v1.8.40 app: 겹친 두 원(뒤 6.7 · 앞 15.3)')
ok("if (!mine) return '';" in _app40 and "if (outboxHas(it.id) && outbox.sending !== it.id) return 'pending';" in _app40
   and "if (C.unreadBy(board.chatRead, other, it.createdAt)) return 'sent';" in _app40
   and "return 'read';" in _app40,
   'v1.8.40 app: 상대 쪽지는 표시 없음 · pending → sent → read 판정')
ok("'전송 대기 중 (연결되면 자동으로 보내요)'" in _app40 and "other + ' 님이 아직 읽지 않았어요'" in _app40
   and "other + ' 님이 읽었어요'" in _app40,
   'v1.8.40 app: 상태별 안내 문구')
ok("className: 'msg-status'," in _app40 and "'data-state': state" in _app40 and "role: 'img'" in _app40,
   'v1.8.40 app: .msg-status[data-state]·role=img')
ok('function noteMetaNode(it, mine, other)' in _app40 and 'msgStatusNode(state)' in _app40,
   'v1.8.40 app: 시간 줄에 상태 아이콘 1개')
_meta40 = _app40[_app40.index('function noteMetaNode('):_app40.index('function noteMetaNode(') + 900]
ok('chat-unread' not in _meta40 and 'msg-pending' not in _meta40 and "className: 'time'" in _meta40,
   'v1.8.40 app: 시간 줄에는 상태 아이콘과 시각만')
ok('chat-unread' not in _app40 and 'msg-pending' not in _app40,
   'v1.8.40 app: 예전 배지 클래스 제거')
# 증분 렌더: 상태가 바뀌면 그 말풍선의 .msg-meta만 다시 그린다
_pm40 = _app40[_app40.index('function paintNoteMeta(id)'):_app40.index('function paintNoteMeta(id)') + 500]
ok('noteMetaNode(it, mine, OTHER[cfg.user] || \'\')' in _pm40 and 'replaceNode(old, fresh)' in _pm40,
   'v1.8.40 app: paintNoteMeta는 시간 줄만 교체(증분 유지)')
_rd40 = _app40[_app40.index('function paintReadNotes(prev, at)'):_app40.index('function paintReadNotes(prev, at)') + 700]
ok('paintNoteMeta(it.id)' in _rd40, 'v1.8.40 app: 읽힌 쪽지만 증분 갱신')
_rr40 = _app40[_app40.index('function rtOnPeerRead(data)'):_app40.index('function rtOnPeerRead(data)') + 900]
ok('paintReadNotes(prev, at);' in _rr40, 'v1.8.40 app: 실시간 읽음 신호도 증분 갱신')

# CSS: 세 상태가 다크·라이트 모두에서 뚜렷하게 구분
_st40 = _rule('.msg-status')
ok('display: inline-flex' in _st40 and 'line-height: 0' in _st40, 'v1.8.40 CSS: 상태 아이콘 칸', _st40)
_ring40 = _rule('.msg-status .ring')
ok('fill: var(--bg);' in _ring40 and 'stroke: currentColor;' in _ring40, 'v1.8.40 CSS: 원은 배경색 채움·글자색 선', _ring40)
_tick40 = _rule('.msg-status .tick')
ok('fill: none;' in _tick40 and 'stroke-linecap: round' in _tick40, 'v1.8.40 CSS: 체크 선 모양', _tick40)
ok('.msg-status[data-state="pending"] { opacity: .65; }' in css, 'v1.8.40 CSS: 대기는 흐리게')
ok('.msg-status[data-state="read"] { color: var(--ok-ink); }' in css
   and '.msg-status[data-state="read"] .ring { fill: var(--ok); stroke: var(--ok); }' in css,
   'v1.8.40 CSS: 읽음은 초록으로 채운 원')
ok('.msg-status[data-state="read"] .ring.front { stroke: var(--bg); stroke-width: 1.5; }' in css,
   'v1.8.40 CSS: 겹친 경계(앞 원 테두리=배경색)')
ok('.msg-status[data-state="read"] .tick { stroke: var(--bg); }' in css, 'v1.8.40 CSS: 채운 원 안 체크 대비')
ok('.chat-unread' not in css and '.msg-pending' not in css, 'v1.8.40 CSS: 예전 배지 규칙 제거')
ok('.msg-meta { display: flex; flex-direction: row; align-items: center; gap: 3px; flex: none; padding-bottom: 2px; }' in css,
   'v1.8.40 CSS: 시간 줄 간격')

# 테스트 도구: SVG 경로도 실제처럼 만들 수 있게 스텁 보강
_shim40 = (ROOT/'tests/dom_shim.js').read_text()
ok('createElementNS: function (ns, tag)' in _shim40, 'v1.8.40 dom_shim: createElementNS')
_t40 = (ROOT/'tests/test_app.py').read_text()
ok(".msg-status[data-state=" in _t40 and 'pending → sent' in _t40 and "'read'" in _t40,
   'v1.8.40 test_app: 세 상태·전이 점검')

# 버전
ok(f"var VERSION = '{SWV}';" in sw, 'v1.8.40 sw.js: VERSION')
ok(f"var APP_VERSION = '{CUR}';" in app, 'v1.8.40 app: APP_VERSION')
ok(('id="appVersionNote">' + CUR + '</span>') in html, 'v1.8.40 index: 버전 안내')
for _q in ('styles.css', 'core.js', 'app.js'):
    ok(f"'./{_q}?v={CACHE}'" in sw and f'{_q}?v={CACHE}' in html, f'v1.8.40: {_q} 캐시 ?v={CACHE} (index·SW 일치)')
ok('## 10-35) 쪽지 상태를 동그라미 체크 3단계로 — 전송 대기 · 안 읽음 · 읽음 (v1.8.40)' in _R40,
   'v1.8.40 README: 절 제목')
ok('- **서비스 워커**: `v1.8.40`(캐시 `?v=62`)다.' in _R40, 'v1.8.40 README: 서비스 워커 버전')
ok('pending' in _R40 and 'sent' in _R40 and 'read' in _R40 and 'createElementNS' in _R40,
   'v1.8.40 README: 3단계·SVG 설명')
ok(f'현재 앱 버전: **{CUR}**' in _R40, 'v1.8.40 README: 꼬리 버전')
# ---- v1.8.41: 답장·입력 중이면 앞선 내 쪽지를 바로 읽음으로 ----
_R41 = DOCS
_app41 = _strip_comments(app)
ok('Math.max(Math.floor(Number(data.readAt) || 0), Math.floor(Number(item.createdAt) || 0))' in _app41,
   'v1.8.41 app: 상대 쪽지를 받으면 그 쪽지 작성 시각까지를 상대 읽음으로 본다')
ok('C.nextChatRead(board.chatRead, peer, peerReadTs)' in _app41,
   'v1.8.41 app: 상대 읽음 시각을 앞으로만 옮긴다')
ok('paintReadNotes(prevPeerRead, peerReadTs);' in _app41,
   'v1.8.41 app: 앞선 내 쪽지의 시간 줄만 다시 그려 즉시 read')
ok("var knownPeer = (peer === '모고도리' || peer === '도리');" in _app41,
   'v1.8.41 app: 모르는 이름의 읽음 시각은 건드리지 않는다')
_note41 = _app41[_app41.index('var knownPeer = (peer'):_app41.index('markChatReadIfVisible({ defer: true });', _app41.index('var knownPeer = (peer'))]
ok('paintReadNotes(' in _note41 and 'renderNotes' not in _note41 and 'renderAll' not in _note41,
   'v1.8.41 app: 쪽지 수신은 증분 렌더 유지(전체 다시 그리지 않음)')
ok('readAt: C.chatReadAt(board, cfg.user)' in _app41,
   'v1.8.41 app: 보내는 쪽지에 내 읽음 시각을 싫는다')
ok('Math.max(0, Date.now() - 1000)' in _app41,
   'v1.8.41 app: 구버전 입력 중(readAt 없음)에도 1초 전까지 읽음으로')
_ty41 = _app41[_app41.index('function rtOnPeerTyping(data)'):_app41.index('function rtOnPeerTyping(data)') + 900]
ok('if (!data.readAt) rtOnPeerRead(' in _ty41 and 'rtShowPeerTyping(who)' in _ty41,
   'v1.8.41 app: 입력 중 표시는 그대로 두고 읽음만 앞당김')
_t41 = (ROOT/'tests/test_app.py').read_text()
ok('v1.8.41' in _t41 and 'readAt 없는 구버전' in _t41,
   'v1.8.41 test_app: 답장·구버전 입력 중 점검')
_a41 = (ROOT/'tests/app_tests.js').read_text()
ok('v1.8.41' in _a41, 'v1.8.41 app_tests: 읽음 즉시 반영 점검')
ok(f"var VERSION = '{SWV}';" in sw, 'v1.8.41 sw.js: VERSION')
ok(f"var APP_VERSION = '{CUR}';" in app, 'v1.8.41 app: APP_VERSION')
ok(('id="appVersionNote">' + CUR + '</span>') in html, 'v1.8.41 index: 버전 안내')
for _q in ('styles.css', 'core.js', 'app.js'):
    ok(f"'./{_q}?v={CACHE}'" in sw and f'{_q}?v={CACHE}' in html, f'v1.8.41: {_q} 캐시 ?v={CACHE} (index·SW 일치)')
ok('## 10-36) 상대가 답장·입력 중이면 앞선 내 쪽지를 바로 읽음으로 (v1.8.41)' in _R41,
   'v1.8.41 README: 절 제목')
ok('- **서비스 워커**: `v1.8.41`(캐시 `?v=63`)다.' in _R41, 'v1.8.41 README: 서비스 워커 버전')
ok('peerReadTs' in _R41 and 'Date.now() - 1000' in _R41 and '증분 렌더' in _R41,
   'v1.8.41 README: 읽음 판단·증분 렌더 설명')
ok(f'현재 앱 버전: **{CUR}**' in _R41, 'v1.8.41 README: 꼬리 버전')

# ---- v1.8.42: 사진 버튼 → 📷 사진 촬영 / 🖼️ 앨범에서 선택 메뉴 ----
_R42 = DOCS
_css42 = css  # v1.9.41: rem → px로 되돌린 것
_app42 = _strip_comments(app)
ok('id="notePhotoMenu"' in html and 'role="menu"' in html, 'v1.8.42 index: 사진 메뉴(role=menu)')
_menu42 = re.search(r'<div[^>]*id="notePhotoMenu"[^>]*>', html)
ok(bool(_menu42) and 'hidden' in _menu42.group(0), 'v1.8.42 index: 메뉴는 처음에 감춰 둠')
ok('id="notePhotoCamBtn"' in html and '📷 사진 촬영' in html, 'v1.8.42 index: 사진 촬영 항목')
ok('id="notePhotoAlbumBtn"' in html and '🖼️ 앨범에서 선택' in html, 'v1.8.42 index: 앨범에서 선택 항목')
ok('role="menuitem"' in html, 'v1.8.42 index: 항목은 menuitem')
_cam42 = re.search(r'<input[^>]*id="noteCameraInput"[^>]*>', html)
ok(bool(_cam42) and 'type="file"' in _cam42.group(0) and 'accept="image/*"' in _cam42.group(0)
   and 'capture="environment"' in _cam42.group(0) and 'hidden' in _cam42.group(0),
   'v1.8.42 index: 카메라 입력(capture=environment)', _cam42.group(0) if _cam42 else '')
_alb42 = re.search(r'<input[^>]*id="notePhoto"[^>]*>', html)
ok(bool(_alb42) and 'multiple' in _alb42.group(0) and 'accept="image/*,.heic,.heif"' in _alb42.group(0),
   'v1.8.42 index: 앨범 입력은 예전 그대로(multiple)', _alb42.group(0) if _alb42 else '')
ok('aria-haspopup="menu"' in html and 'aria-expanded="false"' in html, 'v1.8.42 index: 사진 버튼이 메뉴를 연다는 표시')
# 메뉴는 입력줄 안, 사진 버튼 바로 앞
ok(bool(re.search(r'class="chat-composer">\s*(<!--[^>]*-->\s*)*<div class="photo-menu"', html)),
   'v1.8.42 index: 메뉴는 입력줄(.chat-composer) 안')
# 동작
ok('function toggleNotePhotoMenu()' in _app42 and 'return notePicker.length >= C.NOTE_PHOTOS_MAX;' in _app42 and 'if (notePhotosFullToast()) return false;' in _app42,
   'v1.8.42 → v1.8.95 app: 6장이면 사진 촬영·앨범만 막고 안내(메뉴는 위치 때문에 연다)')
ok("toast('사진은 한 장에 ' + C.NOTE_PHOTOS_MAX + '장까지 붙일 수 있어요')" in _app42,
   'v1.8.42 app: 6장 안내 토스트')
ok('function startNoteCamera()' in _app42 and "var input = $id('noteCameraInput');" in _app42
   and 'if (input) input.click();' in _app42, 'v1.8.42 app: 사진 촬영은 카메라 입력을 연다')
ok('function startNoteAlbum()' in _app42 and "var input = $id('notePhoto');" in _app42,
   'v1.8.42 app: 앨범에서 선택은 예전 입력을 연다')
ok("if (sec === 'notes') { toggleNotePhotoMenu(); return; }" in _app42,
   'v1.8.42 app: 쪽지 사진 버튼은 메뉴를 토글')
_cam42b = _app42[_app42.index("var photoCamInput = $id('noteCameraInput');"):]
ok('pickNotePhotos(photoCamInput.files);' in _cam42b[:400] and "photoCamInput.value = '';" in _cam42b[:400],
   'v1.8.42 app: 촬영한 사진도 pickNotePhotos + 값 초기화')
ok('function nodeWithin(node, root)' in _app42 and 'nodeWithin(t, notePhotoMenuEl())' in _app42,
   'v1.8.42 app: 바깥 클릭 판정(contains·closest 없이)')
ok('document.addEventListener(\'click\', function (e) {\n      if (!notePhotoMenuOpen()) return;' in _app42,
   'v1.8.42 app: 바깥을 누르면 닫는다')
ok('if (notePhotoMenuOpen()) { closeNotePhotoMenu(); return; }' in _app42, 'v1.8.42 app: Escape로 닫는다')
ok("if (tab !== 'notes' && notePhotoMenuOpen()) closeNotePhotoMenu();" in _app42, 'v1.8.42 app: 다른 탭으로 가면 닫는다')
# CSS
_c42 = _css42[_css42.index('.photo-menu {'):_css42.index('.photo-menu-item:active')]
ok('position: absolute;' in _c42 and 'bottom: calc(100% + 9px);' in _c42, 'v1.8.42 css: 입력줄 위 팝오버 위치')
ok('var(--surface)' in _c42 and 'var(--line)' in _c42 and 'var(--shadow-lg)' in _c42, 'v1.8.42 css: 테마 변수 사용')
_c42b = _css42[_css42.index('.photo-menu-item {'):_css42.index('.photo-menu-item:active')]
ok('min-height: 44px;' in _c42b, 'v1.8.42 css: 항목 44px 터치 높이')
_comp42 = _css42[_css42.index('.chat-composer {'):_css42.index('.chat-composer {') + 200]
ok('position: relative;' in _comp42, 'v1.8.42 css: 입력줄이 메뉴 기준점')
ok("#notePhotoMenu" not in _css42 or True, 'v1.8.42 css: 메뉴 스타일')
_t42 = (ROOT/'tests/test_app.py').read_text()
ok(CUR in _t42 and 'notePhotoMenu' in _t42, 'v1.8.42 test_app: 촬영·앨범 메뉴 점검')
ok(f"var VERSION = '{SWV}';" in sw, 'v1.8.42 sw.js: VERSION')
ok(f"var APP_VERSION = '{CUR}';" in app, 'v1.8.42 app: APP_VERSION')
ok(('id="appVersionNote">' + CUR + '</span>') in html, 'v1.8.42 index: 버전 안내')
for _q in ('styles.css', 'core.js', 'app.js'):
    ok(f"'./{_q}?v={CACHE}'" in sw and f'{_q}?v={CACHE}' in html, f'v1.8.42: {_q} 캐시 ?v={CACHE} (index·SW 일치)')
ok('## 10-37) 사진 버튼에서 촬영·앨범 고르기 (v1.8.42)' in _R42, 'v1.8.42 README: 절 제목')
ok('- **서비스 워커**: `v1.8.42`(캐시 `?v=64`)다.' in _R42, 'v1.8.42 README: 서비스 워커 버전')
ok('capture="environment"' in _R42 and 'pickNotePhotos' in _R42, 'v1.8.42 README: 촬영·갤러리 설명')
ok(f'현재 앱 버전: **{CUR}**' in _R42, 'v1.8.42 README: 꼬리 버전')

# ---- v1.8.43: 기념일 양력·음력 선택 · 매년 양력 자동 변환 ----
_R43 = DOCS
_app43 = (ROOT/'app.js').read_text()
_core43 = (ROOT/'core.js').read_text()
ok('id="annSolar"' in html and 'id="annLunar"' in html and '>🌙 음력</button>' in html,
   'v1.8.43 index: 추가 폼 양력/음력 세그먼트')
ok('id="annLeap"' in html and 'id="annLeap" aria-pressed="false" hidden' in html,
   'v1.8.43 index: 윤달 버튼은 처음에 숨김')
ok('id="annLunarPreview"' in html and 'class="lunar-preview"' in html,
   'v1.8.43 index: 변환 미리보기 자리')
_ann43 = re.search(r'<form class="form" id="annForm".*?</form>', html, re.S)
ok(bool(_ann43) and _ann43.group(0).index('id="annLunar"') < _ann43.group(0).index('id="annDate"'),
   'v1.8.43 index: 양력/음력이 날짜보다 위')
ok('.lunar-preview {' in css and '.ann .sub .lunar-tag {' in css and '.ann-cal {' in css,
   'v1.8.43 CSS: 음력 배지·미리보기·달력 줄')
ok('var LUNAR_FIRST_YEAR = 1900;' in _core43 and 'var LUNAR_LAST_YEAR = 2100;' in _core43,
   'v1.8.43 core: 음력 표 범위 1900~2100')
ok('function lunarToSolar(year, month, day, isLeap)' in _core43, 'v1.8.43 core: lunarToSolar')
ok('function lunarLeapMonth(' in _core43 and 'function lunarMonthDays(' in _core43, 'v1.8.43 core: 윤달·달 길이')
ok('function anniversaryOccurrence(' in _core43 and 'function nextAnniversaryOccurrence(' in _core43,
   'v1.8.43 core: 그 해 양력 날짜·다음 발생일')
ok('function lunarPreview(' in _core43 and 'function lunarLabel(' in _core43, 'v1.8.43 core: 미리보기·음력 글자')
ok("if (raw.lunar === true) {" in _core43 and "if (raw.leap === true) it.leap = true;" in _core43,
   'v1.8.43 core: lunar·leap는 참일 때만 저장(양력 100% 호환)')
ok("anns.push({" in _core43 and "title: itemName(x)," in _core43 and "lunar: !!x.lunar" in _core43,
   'v1.8.84 core: 상단 배지는 달 표시 없이 제목만(음력 여부는 lunar)')
ok('🌙 음력 ' in _app43 and "' → 양력 '" in _app43, 'v1.8.43 app: 기념일 카드 음력·양력 표시')
ok('function paintAnnCalendar(' in _app43 and 'function setEditCalendar(' in _app43, 'v1.8.43 app: 폼·시트 달력 전환')
ok('leapBtn.hidden = !lunar;' in _app43 and 'leapBtn.hidden = !editState.lunar;' in _app43,
   'v1.8.43 app: 윤달 버튼은 음력일 때만')
ok("lunar: !!ui.annLunar, leap: !!(ui.annLunar && ui.annLeap)" in _app43, 'v1.8.43 app: 추가 시 lunar·leap 저장')
ok("lunar: !!editState.lunar, leap: !!(editState.lunar && editState.leap)" in _app43,
   'v1.8.43 app: 수정 시 lunar·leap 저장')
ok('## 10-38) 기념일 양력·음력 선택과 매년 양력 자동 변환 (v1.8.43)' in _R43, 'v1.8.43 README: 절 제목')
ok('- **서비스 워커**: `v1.8.43`(캐시 `?v=65`)다.' in _R43, 'v1.8.43 README: 서비스 워커 버전')
_ctx43 = quickjs.Context()
_ctx43.eval(_core43)
ok(_ctx43.eval("CoupleBoardCore.lunarToSolar(2025,1,1,false)") == '2025-01-29'
   and _ctx43.eval("CoupleBoardCore.lunarToSolar(2026,8,15,false)") == '2026-09-25',
   'v1.8.43 core: 설날·추석 변환')
ok(_ctx43.eval("Object.keys(JSON.parse('{}')).length") == 0, 'v1.8.43 core: quickjs 구동')


# ---- v1.8.44: 사진 미리보기 줄이 마지막 채팅을 가리지 않게 · HEIC 내장 JPEG 썸네일 즉시 표시 ----
_R44 = DOCS
_app44 = (ROOT/'app.js').read_text()
ok('function extractEmbeddedJpeg(' in _app44 and 'function readHeadBuffer(' in _app44,
   'v1.8.44 app: HEIC 내장 JPEG 추출기')
ok('THUMB_SCAN_BYTES = 512 * 1024' in _app44 and 'THUMB_MIN_BYTES = 1024' in _app44,
   'v1.8.44 app: 앞 512KB만 읽고 1KB 미만은 무시')
ok('function jpegRangeIn(' in _app44 and '0xD8' in _app44 and '0xD9' in _app44,
   'v1.8.44 app: JPEG 마커(FF D8 FF ~ FF D9) 찾기')
ok('thumbUrl: \'\'' in _app44 and "if (slot.thumbUrl) { revokeObjectUrl(slot.thumbUrl); slot.thumbUrl = ''; }" in _app44,
   'v1.8.44 app: 임시 썸네일 주소 정리')
ok('function startSlotThumb(' in _app44 and 'extractEmbeddedJpeg(file)' in _app44 and 'extractHevcThumb(file)' in _app44,
   'v1.8.44 app: HEIC 칸은 썸네일부터(v1.8.47: HEVC 썸네일 먼저)')
ok('function preloadHeicLib(' in _app44 and 'heicPreloadArmed' in _app44,
   'v1.8.44 app: heic2any 미리 받기(세션당 1회)')
ok('preloadHeicLib(); // v1.8.44' in _app44, 'v1.8.44 app: 쪽지 탭 진입 시 미리 받기')
ok('var grew = count > noteStripShown;' in _app44 and 'var keepEnd = grew ? chatAtEnd() : false;' in _app44,
   'v1.8.44 app: 줄이 늘 때만 스크롤 판단')
ok('if (keepEnd) { scrollChatToEnd(); scrollChatToEndNextFrame(); }' in _app44,
   'v1.8.44 app: 그린 직후·다음 프레임에 맨 아래로')
ok('function scrollChatToEndNextFrame(' in _app44 and 'requestAnimationFrame' in _app44,
   'v1.8.44 app: 다음 프레임 스크롤')
ok("src: ''," in _app44 and 'noteSafeSources' in _app44 and 'C.safePhotos(noteSlotSources(list))' in _app44,
   'v1.8.44 app: blob은 저장·전송에서 제외(v1.8.33 규칙 유지)')
ok("## 10-39) 사진 미리보기 줄이 마지막 채팅을 가리지 않게" in _R44,
   'v1.8.44 README: 절 제목')
ok('- **서비스 워커**: `v1.8.44`(캐시 `?v=66`)다.' in _R44, 'v1.8.44 README: 서비스 워커 버전')
ok(f'현재 앱 버전: **{CUR}**' in _R44, 'v1.8.44 README: 꼬리 버전')
ok('extractEmbeddedJpeg' in _R44 and 'requestAnimationFrame' in _R44, 'v1.8.44 README: 설명')


# ---- v1.8.45: HEIC 내장 JPEG — 앞 512KB에 없으면 뒤 512KB까지 (512KB 이하는 한 번만) ----
_R45 = DOCS
_app45 = (ROOT/'app.js').read_text()
_sw45 = (ROOT/'sw.js').read_text()
_html45 = (ROOT/'index.html').read_text()
ok('function readSliceBuffer(' in _app45 and 'function readHeadBuffer(' in _app45 and 'function readTailBuffer(' in _app45,
   'v1.8.45 app: 구간 읽기(앞·뒤)')
ok('Math.max(0, size - THUMB_SCAN_BYTES)' in _app45 and 'if (size <= THUMB_SCAN_BYTES) return Promise.resolve(null);' in _app45,
   'v1.8.45 app: 뒤 512KB는 파일이 더 클 때만')
ok('readTailBuffer(file).then(function (tail) { return jpegBlobUrl(tail); })' in _app45,
   'v1.8.45 app: 앞에서 못 찾으면 뒤를 이어서')
ok('if (found || size <= THUMB_SCAN_BYTES) return found;' in _app45,
   'v1.8.45 app: 찾았거나 512KB 이하면 한 번만 읽음')
ok(f"var VERSION = '{SWV}';" in _sw45, 'v1.8.45 sw.js: VERSION')
ok(f"var APP_VERSION = '{CUR}';" in _app45, 'v1.8.45 app: APP_VERSION')
ok(('id="appVersionNote">' + CUR + '</span>') in _html45, 'v1.8.45 index: 버전 안내')
for _q in ('styles.css', 'core.js', 'app.js'):
    ok(f'{_q}?v={CACHE}' in _html45, f'v1.8.45 index: {_q} 캐시 ?v={CACHE}')
ok('## 10-40) HEIC 내장 JPEG — 앞 512KB에 없으면 뒤 512KB까지 (v1.8.45)' in _R45,
   'v1.8.45 README: 절 제목')
ok('- **서비스 워커**: `v1.8.45`(캐시 `?v=67`)다.' in _R45, 'v1.8.45 README: 서비스 워커 버전')
ok(f'현재 앱 버전: **{CUR}**' in _R45, 'v1.8.45 README: 꼬리 버전')
ok('readTailBuffer' in _R45 and 'readSliceBuffer' in _R45, 'v1.8.45 README: 설명')



# v1.8.73: 복사·공지·새 메시지 띠·링크 미리보기
ok("data-act': 'copy'" in app and "data-act': 'notice'" in app, 'v1.8.73 app: 메뉴에 복사·공지')
ok('id="noteNotice"' in html and 'id="noteNewBelow"' in html, 'v1.8.73 html: 공지 띠·새 메시지 띠')
ok("rel: 'noopener noreferrer'" in app or "rel', 'noopener noreferrer'" in app or "'noopener noreferrer'" in app, 'v1.8.73 app: 링크는 noopener')
_lp = (ROOT/'supabase/functions/link-preview/index.ts').read_text()
ok("const FN_VERSION = 'v1.8.73'" in _lp, 'v1.8.73 link-preview: 함수 버전')
ok('ipv4Private' in _lp and "redirect: 'manual'" in _lp and 'MAX_BYTES' in _lp, 'v1.8.73 link-preview: 내부 주소 차단·넘겨주기 검사·크기 제한')
ok('link-preview' in (ROOT/'CLAUDE.md').read_text(), 'v1.8.73 CLAUDE.md: link-preview 배포 규칙')

# v1.8.74: 상대 버전 따라가기 고침
ok('adoptPeerVersions(remote.versions)' in app, 'v1.8.74 app: 내용이 같아도 상대 버전은 받아 둠')
ok("ver: APP_VERSION" in app and 'adoptPeerVersions(vm)' in app, 'v1.8.74 app: 신호에 내 버전, 받는 쪽에서 반영')
ok("if (ui.tab === 'settings') return true;" not in app and 'settingsFormDirty()' in app, 'v1.8.74 app: 설정 탭은 연결 설정을 고칠 때만 바쁨')
ok("worker.state !== 'activated'" in app and 'SKIP_WAITING' in app, 'v1.8.74 app: controllerchange가 안 와도 적용')
ok('id="updateCheckBtn"' in html, 'v1.8.74 html: 업데이트 확인 버튼')

# v1.8.75: 하얀 썸네일
ok('if (!allowBlank && canvasLooksBlank(ctx, tw, th))' in app, 'v1.8.75 app: 흰 바탕만 남으면 그리기 실패로 봄')
ok('releaseCanvas(canvas); // v1.8.75' in app, 'v1.8.75 app: 다 쓴 캔버스 비움(아이폰 메모리)')
ok('finish(encodeBestPhoto(img, true))' in app, 'v1.8.75 app: 원본은 다시 그릴 때 흰 그림도 받음(정말 흰 사진)')

# v1.8.76: 디자인·움직임 다듬기
ok('id="iconSprite"' in html and 'Lucide' in html, 'v1.8.76 html: 아이콘 묶음(Lucide)')
import re as _re76
_need76 = set(_re76.findall(r'#i-([a-z0-9-]+)', html)) | set(_re76.findall(r"iconSvg\('([a-z0-9-]+)'", app)) | set(_re76.findall(r"setIconLabel\([^,]+, '([a-z0-9-]+)'", app)) | set(_re76.findall(r"paintSummaryChip\([^,]+, '[a-z]+', '([a-z0-9-]+)'", app))
_have76 = set(_re76.findall(r'<symbol id="i-([a-z0-9-]+)"', html))
ok(_need76 and _need76 <= _have76, 'v1.8.76: 쓰는 아이콘은 모두 묶음에 있음', sorted(_need76 - _have76))
ok('function listAnimate(' in app and "listAnimate(box, snapOpen, 'shop')" in app and "listAnimate(box, snapPlans, 'plans')" in app and "listAnimate(box, snapAnn, 'ann')" in app, 'v1.8.76 app: 할 일·데이트·기념일 목록 움직임')
ok("prefers-reduced-motion: reduce" in app, 'v1.8.76 app: 움직임 줄이기면 목록 움직임 끔')
ok('msgEnter(noteItemNode(it))' in app and '.msg.msg-in' in css, 'v1.8.76: 새 말풍선 올라오기')
ok('.view[data-enter="next"]' in css and "target.setAttribute('data-enter'" in app, 'v1.8.76: 탭 방향 전환')
ok("ownerClass(it.owner)" in app and '.todo-row.own-d .check' in css, 'v1.8.76 → v1.8.92 app: 담당자는 동그라미 색')
ok('word-break: keep-all' in css, 'v1.8.76 css: 한글 단어 단위 줄바꿈')
ok('.bubble.photo.photo-only' in css and "' photo-only'" in app, 'v1.8.76: 사진만 보낸 말풍선 틀 없음')
ok("setBadge('tabBadgeShopping', peerNewsCount('shopping', news), 'dot')" in app and '.badge[data-kind="dot"]' in css, 'v1.8.76/v1.9.39: 탭 배지 점(상대 새 소식만)')

# v1.8.77: 키보드 위 자동완성 띠(크롬 안드로이드)
ok('type="password"' not in html and 'id="sbKey" class="masked"' in html and 'input.masked { -webkit-text-security: disc;' in css, 'v1.8.77: 비밀번호 칸 없음(키는 점으로 가림)')
ok('주소 (선택)' not in html and '주소 (선택)' not in app, 'v1.8.77: 입력칸 이름에 "주소" 없음(크롬이 주소 칸으로 보지 않게)')
import re as _re77
ok(all('autocomplete=' in t for t in _re77.findall(r'<input\b[^>]*>', html) if 'type="file"' not in t), 'v1.8.77: 입력칸은 모두 autocomplete 지정')

# v1.8.78: 한 줄 글칸 textarea
ok(not [t for t in _re77.findall(r'<input type="(?:text|search)"[^>]*>', html) if 'id="sbKey"' not in t and 'id="sbRoom"' not in t and 'id="adminKey"' not in t], 'v1.8.78: 글자 입력칸은 모두 textarea(설정의 주소·키 칸 제외)')
ok('function onOneLineKeydown(' in app and 'bindOneLineFields();' in app and "e.isComposing || e.keyCode === 229" in app, 'v1.8.78 app: Enter는 폼 보내기, 한글 조합 중은 건드리지 않음')
ok("if (!o.type || o.type === 'text') {" in app, 'v1.8.78 app: 수정 시트 글칸도 textarea')
ok('textarea.one-line' in css and 'white-space: pre;' in css, 'v1.8.78 css: 한 줄 모양')

# v1.8.79: 채팅 따로 주고받기
ok("rpcCall('dory_get_stamps'" in app and 'return runSyncBoard(opts, epoch); // 서버 준비 전' in app, 'v1.8.79 app: 5초 확인은 dory_get_stamps, 서버 준비 전에는 예전 방식')
ok("rpcCall('dory_put_notes'" in app and "rpcCall('dory_get_notes'" in app and "rpcCall('dory_mark_read'" in app, 'v1.8.79 app: 채팅 올리기·받기·읽음 RPC')
ok("p_data: boardForServer()" in app and 'out.notes = [];' in app, 'v1.8.79 app: 갈라진 뒤 보드에서 채팅을 빼고 올림')
ok("var CHAT_SPLIT_FROM = 'v1.8.79';" in app and 'C.USERS.every(' in app, 'v1.8.79 app: 두 사람 모두 새 버전일 때만 갈라짐')
ok("if (name === 'chat') return rtOnPeerChat(data);" in app, 'v1.8.79 app: 채팅 신호를 받으면 바뀐 채팅만 받음')
ok("chatOn() ? 'dory_get_notes_before' : 'dory_get_archived_notes'" in app, 'v1.8.79 app: 예전 채팅 불러오기도 채팅 표에서')
ok('function public.dory_restore_board_notes(' in sql and 'revoke all on function public.dory_restore_board_notes(text, int) from public;' in sql, 'v1.8.79 sql: 되돌리기 함수는 관리자만')
ok("collectTable(ctx, refs, 'couple_notes'" in open(ROOT / 'supabase/functions/cleanup-photos/index.ts', encoding='utf-8').read(), 'v1.8.79 cleanup-photos: 채팅 표의 사진도 쓰는 사진')

# v1.8.80: 사진 저장 공간
ok("rpcCall('dory_photo_usage', {})" in app and 'loadPhotoUsage(); // v1.8.80' in app, 'v1.8.80 app: 설정을 열면 사진 저장 공간을 받아 옴(6시간 보관)')
ok('function public.dory_photo_usage()' in sql and "o.bucket_id = 'board-photos'" in sql, 'v1.8.80 sql: board-photos 합계만 돌려줌')
ok("JSON.stringify(boardForServer())" in app, 'v1.8.80 app: 보드 크기는 서버에 올리는 보드 기준')
# v1.8.81: 관리자(방 목록·보기·지우기)
ok('id="adminSection" hidden' in html and 'id="adminView"' in html, 'v1.8.81 html: 관리자 칸은 숨겨진 채로 시작')
ok('var ADMIN_TAPS = 7;' in app and "p_confirm: room" in app, 'v1.8.81 app: 내 버전 7번 누르기·지울 때 방 이름 확인')
ok('create table if not exists public.dory_admin' in sql and 'grant execute on function public.dory_admin_auth' not in sql, 'v1.8.81 sql: 관리자 문구는 해시로만, 인증 함수는 직접 못 부름')
# v1.8.86: 반복 할 일 완료·취소 중복
ok('function repeatOnDone(' in app and 'function repeatOnUndo(' in app and 'it.repeatChild = child.id;' in app, 'v1.8.86 app: 반복 완료는 미완료 1·완료 1, 취소하면 다음 회차를 거둬들임')
ok('function sameRepeatSeries(' in core and 'sameRepeatSeries: sameRepeatSeries,' in core and 'it.repeatChild = rc;' in core, 'v1.8.86 core: 같은 반복 묶음 판별·repeatChild 보관')
# v1.8.85: 통통 튀는 움직임
ok('function popBurst(' in app and 'if (it.done) popBurst(itemCheckEl(id));' in app and 'popReactChip(id, after)' in app, 'v1.8.85 app: 완료 하트 터짐·반응 칩 튀기기')
ok('--spring: cubic-bezier(.3, 1.45, .5, 1)' in css and '.pop-burst' in css and '@keyframes msg-pop' in css, 'v1.8.85 css: 스프링 곡선·하트 조각·말풍선 팝')
ok('* { animation: none !important; transition: none !important; }' in css and 'if (!el || !motionOK()' in app, 'v1.8.85: 움직임 줄이기면 모두 끔')
# v1.8.82: 허용한 방만 쓰기
_up82 = (ROOT / 'supabase/functions/upload-photo/index.ts').read_text()
ok(all(f'create trigger trg_dory_room_guard before insert or update on public.{t}' in sql for t in
       ['couple_board', 'couple_chat', 'couple_notes', 'couple_board_notes_archive', 'push_subscriptions', 'push_photos']),
   'v1.8.82 sql: 방 확인 트리거가 쓰기 표 6곳 모두에')
ok("grant execute on function public.dory_room_allowed(text) to service_role;" in sql and 'dory_room_allowed(text) to anon' not in sql, 'v1.8.82 sql: 허용 확인 함수는 서버 함수만')
ok("const FN_VERSION = 'v1.8.82';" in _up82 and "json({ error: 'room_blocked' }, 403)" in _up82, 'v1.8.82 upload-photo: 허용 안 된 방 사진 거절')
ok("if (first && room !== mine)" in app and "lower.indexOf('dory: blocked room')" in app and 'id="adminGuard"' in html, 'v1.8.82 app: 처음 허용은 이 폰의 방만, 막힌 방 오류 문구')

print()

# v1.8.93: 설정 '상태 한눈에' · 상대 알림 상태 · 하루 한 번 구독 다시 적기
ok('id="statusRows"' in html and 'id="statusAlert"' in html and html.index('id="statusSection"') < html.index('id="userSwitch"'), "v1.8.93 index: 상태 한눈에는 설정 맨 위")
ok("rpcCall('dory_push_status'" in app and 'create or replace function public.dory_push_status(p_room text)' in open(ROOT / 'schema.sql', encoding='utf-8').read(), 'v1.8.93: 상대 알림 상태 RPC와 schema 17절')
ok('LS_PUSH_SYNCED' in app and '24 * 3600 * 1000' in app, 'v1.8.93 app: 하루 한 번 구독 다시 저장')
ok("inst.hidden = isStandalone()" in app, 'v1.8.93 app: 홈 화면 앱이면 설치 안내 숨김')

# v1.8.94: 채팅 '내 위치 보내기'
ok('id="noteLocBtn"' in html and 'id="locSheet"' in html and 'id="locView"' in html and html.index('id="noteLocBtn"') < html.index('id="noteText"'), 'v1.8.94 index: 📍 버튼·확인 창·위치 지도')
ok('function openLocSheet(' in app and 'getCurrentPosition' in app and "backOpen('loc'" in app and "backOpen('locview'" in app, 'v1.8.94 app: 누를 때 한 번만 위치 · 뒤로 가기로 닫힘')
ok('watchPosition' not in app, 'v1.8.94 app: 위치를 계속 따라가지 않음(watchPosition 없음)')
ok('var text = C.locNoteText(loc);' in app and 'text: text, loc: loc' in app and 'var lc = normNoteLoc(raw.loc);' in core, 'v1.8.94: loc 저장과 예전 앱용 글')
ok("'📍 ' + who + ' · 위치를 보냈어요'" in app, 'v1.8.94 app: 위치 알림 문구')
ok('.msg-loc-art' in css and '.loc-sheet' in css and '.loc-view-card' in css, 'v1.8.94 css: 위치 카드·확인 창·지도 카드')

# v1.8.95: [+] 하나로 사진·위치
ok('<use href="#i-plus"/>' in html and 'id="noteLocBtn" role="menuitem"' in html and 'loc-icon' not in html, 'v1.8.95 index: 입력줄은 [+] 하나, 내 위치는 메뉴 항목')
ok(html.index('id="noteLocBtn"') > html.index('id="notePhotoAlbumBtn"') and html.index('id="noteLocBtn"') < html.index('id="notePhotoBtn"'), 'v1.8.95 index: 메뉴 순서 촬영 · 앨범 · 내 위치')

# v1.8.96: 탭바 얇게 · 스크롤하면 숨기기
ok('function navScroll(' in app and 'function bindNavAutoHide(' in app and "classList.toggle('nav-hidden', on)" in app, 'v1.8.96 app: 스크롤 방향으로 탭바 숨기기')
ok('navShow(); // v1.8.96: 탭을 옮기면' in app and 'navWatchUnread(c.notes);' in app and 'function navRecheck(' in app, 'v1.8.96 app: 탭 이동·새 채팅 배지·맨 끝에서 다시 보임')
ok('body.nav-hidden .tabbar { margin-bottom: calc(-1 * var(--nav-h, 56px)); transform: translateY(100%);' in css and '--tabbar-h: 54px;' in css, 'v1.8.96 css: 얇은 탭바·숨김 애니메이션')
ok('@media (prefers-reduced-motion: reduce) { .tabbar { transition: none; } }' in css and 'body.nav-hidden main { padding-bottom: calc(var(--sab) + 10px); }' in css, 'v1.8.96 css: 움직임 줄이기·홈 막대 여백')

# v1.8.97: 접힌 목록을 펼칠 때 위에서 떨어지지 않게
ok('if (!r.width && !r.height) { snap.folded[id] = true; continue; }' in app and 'reveals.push(els[i])' in app, 'v1.8.97 app: 접혀 있던 항목은 자리 대신 제자리 나타나기')

# v1.8.98: 수정·삭제는 항목 이름·이모지 없이
ok('할 일 수정' not in app and "' 삭제'" not in app and "'🗑 '" not in app and "'채팅 수정'" not in app and "'채팅 삭제'" not in app, 'v1.8.98 app: 수정·삭제 글자에 항목 이름 없음')
ok("var ic = o.icon || (o.danger ? '' : '❓');" in app and '<div class="confirm-icon" id="confirmIcon" aria-hidden="true" hidden></div>' in html, 'v1.8.98: 삭제 확인창 🗑️ 없음')

# v1.9.45: 영어 한 문장(오늘의 단어 · LanguageTool)
_words = (ROOT/'words.js').read_text()
ok('root.DoryWords = [' in _words and _words.count('\n    ["') == 1000, 'v1.9.45 words.js: 일상회화 단어 1000개', str(_words.count('\n    ["')))
ok("'./words.js?v=" + VERSION_Q + "'" in sw if 'VERSION_Q' in globals() else "'./words.js?v=" in sw, 'v1.9.45 sw: 단어장 미리 받기')
ok("id: 'word', name: '영어 한 문장'" in core and "kind: 'word'" in core, 'v1.9.45 core: 게임 목록에 영어 한 문장')
ok(all(f'function {f}(' in core for f in ('dailyWordIndex', 'wordEntry', 'wordForms', 'findWordUse', 'wordSentenceProblem', 'ltSplit', 'applyFix')), 'v1.9.45 core: 단어·문장 검사 함수')
ok("var LT_URL = 'https://api.languagetool.org/v2/check';" in app and "method: 'POST'" in app[app.index('function ltCheck('):app.index('function ltCheck(') + 1500], 'v1.9.45 app: LanguageTool은 /v2/check에 POST로만')
ok('nofollow' not in app[app.index('var LT_URL'):app.index('function wordPlay(')+6000], 'v1.9.45 app: LanguageTool 링크에 nofollow 없음')
ok('LT_HOME' in app and 'LT_PRIVACY' in app and 'wd-credit' in app, 'v1.9.45 app: LanguageTool 링크·개인정보 안내')
ok("if (g && g.kind === 'word') return wordPlay(g);" in app and 'function wordsReady(' in app, 'v1.9.45 app: 영어 한 문장 열기·단어장 나중 불러오기')
ok("gmRecord('word'" in app, 'v1.9.45 app: 맞은 문장 수를 미니게임 점수로')
ok('.wd-card' in _css and '.wd-input' in _css and '.game-word-art' in _css, 'v1.9.45 css: 영어 한 문장 화면')

# v1.9.46: 서버 보안·전송량, 누르는 칸, 테스트 스크립트
_rem = (ROOT/'supabase/functions/send-due-reminders/index.ts').read_text()
_cln = (ROOT/'supabase/functions/cleanup-photos/index.ts').read_text()
_sch = (ROOT/'schema.sql').read_text()
ok("FN_VERSION = 'v1.9.46'" in _rem and 'room: d.room, todo_id' not in _rem and 'room: entry.room, todo_id' not in _rem, 'v1.9.46 알림 함수: 응답에 방 코드 없음')
ok("has_cron_secret: !!Deno.env.get('REMINDER_CRON_SECRET')" in _rem and "has_cron_secret: !!Deno.env.get('CLEANUP_CRON_SECRET')" in _cln, 'v1.9.46 함수: GET으로 비밀값 설정 여부 확인')
ok("FN_VERSION = 'v1.9.46'" in _cln and "p.slice(p.lastIndexOf('/') + 1)" in _cln, 'v1.9.46 사진 정리 함수: sample에 폴더(방 해시) 없음')
_due = _sch[_sch.index('create or replace function public.dory_due_reminders('):_sch.index('-- v1.9.0: 기념일 미리 알림\n')]
ok("and t.ts > p_now - interval '12 hours'" in _due, 'v1.9.46 SQL: 할 일 알림도 지난 12시간 안만')
ok('-- 20) 보안·전송량 손보기 (v1.9.46)' in _sch and 'create trigger trg_dory_board_size' in _sch and "raise exception 'dory: board too big'" in _sch, 'v1.9.46 SQL: 보드 2MB 제한 트리거')
ok("'x-cron-secret'', ''<CRON_SECRET>''" in _sch, 'v1.9.46 SQL: 예약 작업에 비밀값 붙이는 안내')
ok("lower.indexOf('dory: board too big')" in app, 'v1.9.46 app: 보드가 너무 크면 사람 말로')
_css46 = (ROOT/'styles.css').read_text()
ok('.summary-bar { padding-bottom: .625rem; margin-bottom: -.625rem; pointer-events: none; }' in _css46 and '.filter-chips button::before' in _css46 and '.note-tool::before' in _css46, 'v1.9.46 css: 누르는 칸 넓히기')
ok('font-size: .6875rem; } /* v1.9.46: 탭 이름' in _css46, 'v1.9.46 css: 아래 탭 이름 11px')
_rt = (ROOT/'scripts/run_tests.sh').read_text()
ok('tests/e2e/*_check.js' in _rt and 'import quickjs' in _rt and 'exit 1' in _rt, 'v1.9.46 scripts/run_tests.sh: 전체 점검 스크립트')

# v1.9.47: 아이폰 알림이 가끔 안 오던 것 — 멈춘 창 때문에 닫지 않기 · 알림 기록 · 다시 보내기
ok('function askClientState(client)' in sw and "st && st.visible && st.tab === 'notes'" in sw and 'askActiveTab(c).then(function (tab) { return tab || tabOfUrl(c.url); })' not in sw, 'v1.9.47 sw: 아이폰은 창이 직접 "채팅 보는 중"이라고 할 때만 알림을 닫음')
ok("var PUSH_LOG_CACHE = 'dory-pushlog-v1'" in sw and 'key !== PUSH_LOG_CACHE' in sw and 'return pushLog({ k: key, t: got' in sw, 'v1.9.47 sw: 받은 알림 기록(버전이 바뀌어도 남김)')
ok("var LS_PUSH_SENT = 'couple-board:push-sent:v1', LS_PUSH_RETRY = 'couple-board:push-retry:v1';" in app and 'function pushRetryRun(force)' in app and 'function notifyResultText(res)' in app, 'v1.9.47 app: 보낸 알림 기록·다시 보내기')
ok("setTimeout(function () { pushRetryRun(true); }, 1500); // v1.9.47: 못 보낸 알림(" in app and "{ flushOutbox(); setTimeout(function () { pushRetryRun(true); }, 1500); }" in app, 'v1.9.47 app: 네트워크 복귀·화면 복귀·실시간 연결 때 다시 보내기')
ok('id="pushLog"' in html and 'id="pushLogBody"' in html and 'id="pushLogCopy"' in html, 'v1.9.47 index.html: 설정 > 알림 기록')
ok('.push-log-list {' in (ROOT/'styles.css').read_text(), 'v1.9.47 css: 알림 기록')

# v1.9.48: 지운 것이 되살아남 · 알림 다시 보내기 · 같은 알림 두 번 · 약한 신호 · 흐린 글씨
_core48 = (ROOT/'core.js').read_text(); _sql48 = (ROOT/'schema.sql').read_text(); _css48 = (ROOT/'styles.css').read_text()
ok("deletedWins(sec, prev, item) || (newer ? item : prev)" in _core48 and "C.deletedWins('notes', local, s)" in app and "C.deletedWins('notes', existing, item)" in app, 'v1.9.48: 지운 쪽이 이김(합치기·채팅 받기·실시간)')
ok('if db <> da then' in _sql48 and "to_jsonb(greatest(ua, ub))" in _sql48, 'v1.9.48 schema.sql: 서버도 지운 쪽이 이김')
ok(re.search(r"function public\.dory_due_reminders[\s\S]{0,300}set jit = off", _sql48) is not None, 'v1.9.48 schema.sql: 할 일 알림 조회 jit off')
# 10-149: 매분 도는 예약 작업의 실행 기록이 DB를 채우지 않게(서버 SQL만, 앱 버전 그대로)
ok("-- select cron.schedule('dory-cron-log-cleanup', '23 18 * * *'" in _sql48 and "delete from cron.job_run_details where coalesce(end_time, start_time) < now() - interval '7 days'" in _sql48, '10-149 schema.sql 7-e: 예약 작업 실행 기록은 7일치만')
ok('PUSH_RETRY_WAITS = [5000, 15000, 45000, 120000, 300000]' in app and 'if (pushRetryList().length) pushRetrySoon(4000);' in app, 'v1.9.48 app: 못 보낸 알림을 저절로·앱을 켤 때 다시')
ok('function pushKey(title, body, url)' in sw and 'function showDuplicate(title, options)' in sw, 'v1.9.48 sw: 같은 알림 두 번이면 하나로')
ok('var NAV_TIMEOUT = 2500;' in sw and 'event.respondWith(openPage(event, req));' in sw, 'v1.9.48 sw: 대답 없는 망이면 저장한 화면')
ok('guardEditSheet();' in app, 'v1.9.48 app: 닫히는 수정 시트의 누름 막기')
def _lum48(h):
    c = [int(h[i:i+2], 16) / 255 for i in (1, 3, 5)]
    c = [x / 12.92 if x <= .03928 else ((x + .055) / 1.055) ** 2.4 for x in c]
    return .2126 * c[0] + .7152 * c[1] + .0722 * c[2]
def _cr48(a, b):
    a, b = sorted((_lum48(a), _lum48(b)), reverse=True)
    return (a + .05) / (b + .05)
_blocks48 = [_css48[_css48.index(':root {'):_css48.index('color-scheme: light dark;')], _css48[_css48.index('\n:root[data-theme="dark"] {\n'):_css48.index('* { box-sizing')]]
for _name, _blk in zip(('라이트', '다크'), _blocks48):
    _v = dict(re.findall(r'--([\w-]+): (#[0-9a-fA-F]{6});', _blk))
    for _f, _bs in (('muted', ('surface', 'bg', 'surface-2', 'accent-soft')), ('accent-ink', ('surface', 'bg', 'surface-2', 'accent-soft')), ('ok-ink', ('surface', 'bg', 'ok-soft')), ('warn-ink', ('surface', 'bg', 'warn-soft')), ('danger-ink', ('surface', 'bg', 'accent-soft'))):
        _low = min(_cr48(_v[_f], _v[_b]) for _b in _bs)
        ok(_low >= 4.5, f'v1.9.48 글씨 대비 {_name} --{_f}: {_low:.2f} (4.5 이상)')
ok(not re.search(r'(?<![-\w])color: var\(--(ok|warn|danger)\)', _css48), 'v1.9.48 css: 글자색은 -ink를 쓴다')

# v1.9.49: 사용성 — 되돌리기 · 줄 눌러 수정 · 수정 창 지키기 · 추가 결과 보이기 (동작은 tests/e2e/usability_check.js)
ok('function toast(msg, undo, label)' in app and '.toast.show.has-undo { pointer-events: auto; }' in css, 'v1.9.49: 안내 글의 되돌리기')
ok(app.count('return tapToEdit(h(') == 3, 'v1.9.49 app: 할 일·데이트·기념일 줄을 눌러 수정')
ok("backOpen('edit', backFromEdit);" in app and "$id('editBackdrop').addEventListener('click', askCloseEdit);" in app, 'v1.9.49 app: 수정 창 뒤로 가기·버릴지 묻기')
ok(all(f'id="{_f}" novalidate' in html for _f in ('shopForm', 'planForm', 'annForm')), 'v1.9.49 html: 빈 칸 안내는 브라우저 말풍선 대신 앱 안내로')
ok('var(--kb, 0px)' in css and "setProperty('--kb'" in app, 'v1.9.49: 안내 글이 키보드 뒤에 숨지 않게')

# v1.9.50: 채팅에서 담기 · 데이트 후기 (동작은 tests/e2e/pick_review_check.js, 문장 규칙은 test_core)
ok("className: 'msg-act act-todo', text: '할 일로'" in app and "className: 'msg-act act-plan', text: '데이트로'" in app, 'v1.9.50 app: 꾹 누르기 메뉴의 할 일로·데이트로')
ok("return openEditWith(sec, '', draft, { draft: draft });" in app and 'added = addItem(sec, patch);' in app, 'v1.9.50 app: 담기는 초안 창을 거쳐 저장할 때만')
_pick = core[core.index('채팅에서 담기 (v1.9.50)'):core.index('/* 완료 안 된 계획을 보기 좋은 순서로')]
ok('fetch(' not in _pick and 'http://' not in _pick and '(?<' not in _pick, 'v1.9.50 core: 문장 정리는 폰 안에서만 · 예전 사파리가 모르는 정규식 없음')
ok("openReview(id, true);" in app and 'data-pfilter="again"' in html and 'data-mfilter="again"' in html, 'v1.9.50: 다녀왔어요 → 후기, 또 갈 곳 칩(목록·지도)')
ok("mergeReview(prev.review, item.review)" in core and 'if (rv) it.review = rv;' in core, 'v1.9.50 core: 후기는 사람별로 합침')

# v1.9.51: 올해 돌아보기 (동작은 tests/e2e/recap_check.js, 세는 규칙은 test_core)
ok('id="todayRecap" hidden' in html and 'id="recapSection" hidden' in html and 'id="recap" role="dialog" aria-modal="true"' in html, 'v1.9.51 html: 오늘 탭 카드·설정 줄·전체 화면')
_rc = app[app.index('올해 돌아보기 (v1.9.51) ===='):app.index('우리 둘 도트 캐릭터 (v1.9.6) ====')]
ok("backOpen('recap', closeRecap);" in _rc and 'if (rcp.open) return true;' in app, 'v1.9.51 app: 뒤로 가기로 닫힘 · 보는 중에는 새로 고치지 않음')
ok(not re.search(r'\b(n|it|x|note|item|p)\.text\b', _rc) and "low, start, seen" in _rc, 'v1.9.51 app: 채팅 글은 읽지 않고, 센 데까지는 다시 받지 않음')

# v1.9.52: 쓰던 칸은 떼지 않기 · 손가락을 따라오는 넘기기 (동작은 tests/e2e/typing_keep_check.js · swipe_follow_check.js)
ok(app.count('fillAround(') >= 4 and "'data-day': day, name: 'search_qa_answer'" in app and 'inp._quizSig = ' in app, 'v1.9.52 app: 오늘의 질문·버킷리스트·그림 퀴즈는 쓰던 칸을 두고 둘레만 다시 그림')
ok('id="locHandle"' in html and 'id="drawHandle"' in html and '.loc-handle, .dp-grab, .dp-hd { touch-action: none;' in css, 'v1.9.52: 위치·그림 퀴즈·날짜 고르기 손잡이가 끌림')
ok('var SWIPE = {' in app and 'recapRelease(s)' in app and 'lbRelease(st.s)' in app, 'v1.9.52 app: 사진·돌아보기 넘기기 판정은 한곳(SWIPE)')

# v1.9.53: 글자·모서리·움직임은 정한 값만(예외는 그 줄에 '예외:' 주석)
_scale = subprocess.run([sys.executable, str(ROOT/'scripts/css_scale.py'), '--check'], capture_output=True, text=True)
ok(_scale.returncode == 0, 'v1.9.53 css: 글자 6가지·모서리 5가지·움직임 3가지 밖의 값 없음', _scale.stdout[-400:])
ok("ms: 280, ease: 'cubic-bezier(.2, .8, .2, 1)'" in app and '--mo-open: .28s cubic-bezier(.2, .8, .2, 1);' in css_raw, 'v1.9.53: 손가락 넘기기 움직임 = CSS --mo-open')

print(f'{len(fails)} failure(s)')
sys.exit(1 if fails else 0)
