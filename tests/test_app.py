"""app.js(화면·동작) 점검 — DOM 스텁(dom_shim.js) 위에서 실제로 눌러 봅니다.

    python3 tests/test_app.py

버전별 기능(쪽지·사진·동기화·실시간·푸시·설정)을 순서대로 재현합니다.
앱 코드는 건드리지 않고, 기대값만 현재 버전에 맞춥니다.
"""
import os as _os, time as _time
# 점검은 한국 시간 기준이다(알림 시각·다음 회차 계산). 실행 환경이 UTC여도 같은 결과가 나오게 맞춘다.
_os.environ['TZ'] = 'Asia/Seoul'
if hasattr(_time, 'tzset'):
    _time.tzset()
import json, pathlib, sys, quickjs

ROOT = pathlib.Path(__file__).resolve().parent.parent
ctx = quickjs.Context()

import common
import re
doc = common.dom_tree()
APP_VER = re.search(r"var APP_VERSION = '(v[0-9.]+)'", (ROOT / 'app.js').read_text()).group(1)
setup = """
globalThis.__DOC__ = %s;
globalThis.localStorage = (function(){
  var s = {};
  return { getItem: function(k){ return Object.prototype.hasOwnProperty.call(s,k)? s[k] : null; },
           setItem: function(k,v){ s[k] = String(v); },
           removeItem: function(k){ delete s[k]; },
           clear: function(){ s = {}; } };
})();
globalThis.location = { origin:'https://example.github.io', pathname:'/couple-board/', search:'', hash:'', protocol:'https:', href:'https://example.github.io/couple-board/' };
globalThis.history = { replaceState: function(s,t,u){
  if (typeof u === 'string') {
    var q = u.indexOf('?'), h = u.indexOf('#');
    globalThis.location.search = q >= 0 ? u.slice(q, (h > q ? h : u.length)) : '';
    globalThis.location.hash = h >= 0 ? u.slice(h) : '';
  }
}, pushState: function(){} };
globalThis.navigator = { userAgent:'quickjs-test', maxTouchPoints:0 };
globalThis.__NATIVE_CONFIRM__ = 0;
globalThis.confirm = function(){ globalThis.__NATIVE_CONFIRM__++; return true; };
globalThis.prompt = function(){ return null; };
globalThis.setTimeout = function(){ return 0; };
globalThis.clearTimeout = function(){};
globalThis.setInterval = function(){ return 0; };
globalThis.clearInterval = function(){};
globalThis.scrollTo = function(){};
globalThis.__WIN_LISTENERS = {};
globalThis.addEventListener = function(type, fn){ (globalThis.__WIN_LISTENERS[type] = globalThis.__WIN_LISTENERS[type] || []).push(fn); };
globalThis.document_hidden = false;
globalThis.innerWidth = 360;
globalThis.innerHeight = 640;
globalThis.atob = function (b64) {
  var chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  var s = String(b64).replace(/=+$/, ''), out = '', buf = 0, bits = 0;
  for (var i = 0; i < s.length; i++) {
    var idx = chars.indexOf(s[i]);
    if (idx < 0) continue;
    buf = (buf << 6) | idx; bits += 6;
    if (bits >= 8) { bits -= 8; out += String.fromCharCode((buf >> bits) & 0xff); }
  }
  return out;
};
""" % json.dumps(doc, ensure_ascii=False)

ctx.eval(setup)
ctx.eval((ROOT/'tests/dom_shim.js').read_text())
ctx.eval((ROOT/'core.js').read_text())
ctx.eval((ROOT/'app.js').read_text())
ctx.eval((ROOT/'tests/app_tests.js').read_text())
ctx.eval((ROOT/'tests/heic_tests.js').read_text())

def drain(c=None, n=60):
    c = c or ctx
    ok = hasattr(c, 'execute_pending_job')
    for _ in range(n):
        try:
            if ok:
                if not c.execute_pending_job():
                    break
            else:
                c.eval('0')
        except Exception as e:
            print('drain error', e)
            break

results = []
def collect(js, c=None):
    c = c or ctx
    drain(c)
    raw = c.eval(js)
    data = json.loads(raw)
    if isinstance(data, dict):
        if 'name' in data:
            results.append(data)
        else:
            return data
    else:
        results.extend(data)
    return None

# phase1
collect('JSON.stringify(runPhase1())')
collect('JSON.stringify(checkPhase1b())')
collect('JSON.stringify(checkPhase1c())')
collect('JSON.stringify(checkPhase1d())')
# phase2
collect('JSON.stringify(runPhase2())')
collect('JSON.stringify(checkPhase2a())')
collect('JSON.stringify(runPhase2b())')
collect('JSON.stringify(checkPhase2b())')
collect('JSON.stringify(checkPhase2c())')
collect('JSON.stringify(checkPhase2d())')
collect('JSON.stringify(checkPhase2d2())')
collect('JSON.stringify(checkPhase2d3())')
# phase3: 푸시 알림
collect('JSON.stringify(runPhase3())')
collect('JSON.stringify(runPhase3b())')
collect('JSON.stringify(checkPhase3())')
collect('JSON.stringify(checkPhase3b())')
collect('JSON.stringify(runPhase3c())')
collect('JSON.stringify(checkPhase3c())')
# phase3d~3g: v1.8.3 푸시 준비 단계 시간 제한(멈춤 방지)
collect('JSON.stringify(runPhase3d())')
collect('JSON.stringify(checkPhase3d())')
collect('JSON.stringify(checkPhase3d2())')
collect('JSON.stringify(runPhase3e())')
collect('JSON.stringify(checkPhase3e())')
collect('JSON.stringify(checkPhase3e2())')
collect('JSON.stringify(runPhase3f())')
collect('JSON.stringify(checkPhase3f())')
collect('JSON.stringify(checkPhase3f2())')
collect('JSON.stringify(runPhase3g())')
collect('JSON.stringify(checkPhase3g())')
collect('JSON.stringify(runPhase3h())')
collect('JSON.stringify(runPhase3i())')
collect('JSON.stringify(checkPhase3i())')
# phase3j~3n: v1.8.4 삼성 인터넷 권한 무응답 → 구독 폴백 · iOS 동기 호출
collect('JSON.stringify(runPhase3j())')
collect('JSON.stringify(checkPhase3j())')
collect('JSON.stringify(checkPhase3j2())')
collect('JSON.stringify(runPhase3k())')
collect('JSON.stringify(checkPhase3k())')
collect('JSON.stringify(runPhase3l())')
collect('JSON.stringify(checkPhase3l())')
collect('JSON.stringify(runPhase3m())')
collect('JSON.stringify(checkPhase3m())')
collect('JSON.stringify(runPhase3n())')
collect('JSON.stringify(checkPhase3n())')
# phase3o~3s: v1.8.5 내 폰 알림 테스트 버튼 · 권한 경고
collect('JSON.stringify(runPhase3o())')
collect('JSON.stringify(checkPhase3o())')
collect('JSON.stringify(runPhase3p())')
collect('JSON.stringify(checkPhase3p())')
collect('JSON.stringify(runPhase3q())')
collect('JSON.stringify(checkPhase3q())')
collect('JSON.stringify(runPhase3r())')
collect('JSON.stringify(checkPhase3r())')
collect('JSON.stringify(runPhase3s())')
collect('JSON.stringify(checkPhase3s())')
collect('JSON.stringify(runPhase3t())')
collect('JSON.stringify(checkPhase3t())')
# phase4: 사진 1장 첨부
collect('JSON.stringify(runPhase4())')
collect('JSON.stringify(runPhase4b())')
collect('JSON.stringify(checkPhase4b())')
collect('JSON.stringify(checkPhase4b2())')
collect('JSON.stringify(checkPhase4b3())')
collect('JSON.stringify(checkPhase4c())')
collect('JSON.stringify(runPhase4d())')
collect('JSON.stringify(checkPhase4d())')

# phase5: HEIC/HEIF 사진
collect('JSON.stringify(runPhase5a())')
collect('JSON.stringify(runPhase5b())')
collect('JSON.stringify(checkPhase5b())')
collect('JSON.stringify(checkPhase5b2())')
collect('JSON.stringify(runPhase5c())')
collect('JSON.stringify(checkPhase5c())')
collect('JSON.stringify(checkPhase5c2())')
# (5e는 아래 5d와 함께 새 화면에서 본다 — 빠른 변환기를 한 번 쓰면 앱이 그 약속을 기억하기 때문)

# phase6: 보던 탭 기억
collect('JSON.stringify(runPhase6())')
collect('JSON.stringify(checkPhase6())')

# phase7: 카카오맵 장소 검색 · 지도 보기
collect('JSON.stringify(runPhase7())')
collect('JSON.stringify(checkPhase7())')
collect('JSON.stringify(runPhase7a())')
collect('JSON.stringify(checkPhase7a())')
collect('JSON.stringify(checkPhase7a2())')
collect('JSON.stringify(checkPhase7a3())')
collect('JSON.stringify(runPhase7b())')
collect('JSON.stringify(checkPhase7b1())')
collect('JSON.stringify(checkPhase7b2())')
collect('JSON.stringify(checkPhase7b())')
collect('JSON.stringify(runPhase7c())')
collect('JSON.stringify(checkPhase7c())')
collect('JSON.stringify(runPhase7d())')
collect('JSON.stringify(checkPhase7d())')
collect('JSON.stringify(runPhase7e())')
collect('JSON.stringify(checkPhase7e())')
collect('JSON.stringify(runPhase7f())')
collect('JSON.stringify(checkPhase7f())')
collect('JSON.stringify(runPhase7g())')
collect('JSON.stringify(checkPhase7g())')
collect('JSON.stringify(runPhase7h())')
collect('JSON.stringify(checkPhase7h())')

# phase8~12: v1.7 UI/UX 개편(슬림폼·필터·배지·요약·수정)
collect('JSON.stringify(runPhase8())')
collect('JSON.stringify(runPhase9())')
collect('JSON.stringify(checkPhase9b())')
collect('JSON.stringify(runPhase10())')
collect('JSON.stringify(runPhase11())')
collect('JSON.stringify(checkPhase11b())')
collect('JSON.stringify(runPhase12())')

# phase13: v1.8 할 일 탭 + 예약 알림
collect('JSON.stringify(runPhase13())')
collect('JSON.stringify(checkPhase13b())')

# phase14: v1.8.4 '주말·데이트' → '데이트' 표기
collect('JSON.stringify(runPhase14())')

# phase15: v1.8.8 커스텀 확인 모달(취소·Escape·배경·중복 호출)
collect('JSON.stringify(runPhase15())')
collect('JSON.stringify(checkPhase15b())')
collect('JSON.stringify(checkPhase15c())')
collect('JSON.stringify(checkPhase15d())')
collect('JSON.stringify(checkPhase15e())')
collect('JSON.stringify(checkPhase15f())')

# phase16: v1.8.9 알림 문구·탭 바로가기·사진 미리보기
collect('JSON.stringify(runPhase16())')
collect('JSON.stringify(runPhase16b())')
collect('JSON.stringify(checkPhase16b())')

# phase17: v1.8.11 호환성·안정성(datetime-local · Escape · 동기화 경합 · 사진 버튼 · 메모리 · 클립보드)
collect('JSON.stringify(runPhase17a())')
collect('JSON.stringify(runPhase17b())')
collect('JSON.stringify(runPhase17c())')
collect('JSON.stringify(checkPhase17c())')
collect('JSON.stringify(runPhase17d())')
collect('JSON.stringify(checkPhase17d())')
collect('JSON.stringify(runPhase17e())')
collect('JSON.stringify(checkPhase17e())')
collect('JSON.stringify(runPhase17f())')
collect('JSON.stringify(checkPhase17f())')

# phase18: v1.8.11 헤더 날짜·위치 날씨
collect('JSON.stringify(runPhase18())')
collect('JSON.stringify(checkPhase18())')
collect('JSON.stringify(runPhase18b())')
collect('JSON.stringify(checkPhase18b())')
collect('JSON.stringify(runPhase18c())')
collect('JSON.stringify(checkPhase18c())')
collect('JSON.stringify(runPhase18d())')
collect('JSON.stringify(checkPhase18d())')
collect('JSON.stringify(runPhase18e())')
collect('JSON.stringify(checkPhase18e())')
collect('JSON.stringify(runPhase18f())')
collect('JSON.stringify(checkPhase18f())')
collect('JSON.stringify(runPhase18w())')
collect('JSON.stringify(checkPhase18w())')

# phase19: v1.8.11 쪽지 = 카톡 대화창
collect('JSON.stringify(runPhase19())')
collect('JSON.stringify(checkPhase19())')
collect('JSON.stringify(runPhase19b())')
collect('JSON.stringify(checkPhase19b())')
collect('JSON.stringify(runPhase19c())')
collect('JSON.stringify(checkPhase19c())')

# phase20: v1.8.12 화면 테마(시스템·라이트·다크)
collect('JSON.stringify(runPhase20())')
collect('JSON.stringify(checkPhase20b())')

# phase21: v1.8.12 쪽지 안 읽음 '1'
collect('JSON.stringify(runPhase21())')
collect('JSON.stringify(checkPhase21())')
collect('JSON.stringify(runPhase21b())')
collect('JSON.stringify(runPhase21c())')
collect('JSON.stringify(checkPhase21c())')
collect('JSON.stringify(runPhase21d())')
collect('JSON.stringify(checkPhase21d())')

# phase24: v1.8.13 쪽지 사진 여러 장
collect('JSON.stringify(runPhase24())')
collect('JSON.stringify(runPhase24b())')
collect('JSON.stringify(checkPhase24b())')
collect('JSON.stringify(runPhase24c())')
collect('JSON.stringify(checkPhase24c())')
collect('JSON.stringify(runPhase24d())')
collect('JSON.stringify(checkPhase24d())')

# phase25~27: v1.8.14 여러 장 사진 넘기기 · 사진만 쪽지 / v1.8.15 확대·끌기
collect('JSON.stringify(runPhase25())')
collect('JSON.stringify(runPhase26())')
collect('JSON.stringify(runPhase27())')

# phase28: v1.8.16 키보드 공간·입력창(textarea·Enter 전송·탭바 감춤)
collect('JSON.stringify(runPhase28())')
collect('JSON.stringify(checkPhase28())')

# phase29: v1.8.18 키보드에 가려진 높이(--vvh) 반영
collect('JSON.stringify(runPhase29())')

# phase30: v1.8.19 쪽지 이모지 반응 · 답장(인용)
collect('JSON.stringify(runPhase30())')
collect('JSON.stringify(checkPhase30b())')
collect('JSON.stringify(runPhase30c())')
collect('JSON.stringify(checkPhase30d())')

# phase31: v1.8.20 말풍선 꾹 누르기·⋯ 메뉴 반응·탭별 알림·알림 정리
collect('JSON.stringify(runPhase31())')
collect('JSON.stringify(checkPhase31a())')
collect('JSON.stringify(checkPhase31b())')
collect('JSON.stringify(checkPhase31c())')
collect('JSON.stringify(runPhase31d())')
collect('JSON.stringify(checkPhase31d())')
collect('JSON.stringify(runPhase31e())')
collect('JSON.stringify(checkPhase31e())')

# phase32: v1.8.21 반응 고르개가 입력줄에 가리지 않게(스크롤 보정)
collect('JSON.stringify(runPhase32())')

# phase33: v1.8.22 할 일 반복(매일·매주·매달) · 다음 회차 자동 생성
collect('JSON.stringify(runPhase33())')

# phase23: v1.8.13 방 코드를 바꾸면 빈 보드로 시작
collect('JSON.stringify(runPhase23())')
collect('JSON.stringify(checkPhase23())')
collect('JSON.stringify(runPhase23b())')
collect('JSON.stringify(checkPhase23b())')
collect('JSON.stringify(runPhase23c())')
collect('JSON.stringify(checkPhase23c())')
collect('JSON.stringify(runPhase23d())')
collect('JSON.stringify(checkPhase23d())')
collect('JSON.stringify(runPhase23e())')
collect('JSON.stringify(checkPhase23e())')
collect('JSON.stringify(runPhase23f())')
collect('JSON.stringify(checkPhase23f())')
collect('JSON.stringify(runPhase23g())')
collect('JSON.stringify(checkPhase23g())')

# phase22: v1.8.12 동기화 통신량(updated_at만 먼저 확인)
collect('JSON.stringify(runPhase22())')
collect('JSON.stringify(checkPhase22())')
collect('JSON.stringify(runPhase22b())')
collect('JSON.stringify(checkPhase22b())')
collect('JSON.stringify(runPhase22c())')
collect('JSON.stringify(checkPhase22c())')
collect('JSON.stringify(runPhase22d())')
collect('JSON.stringify(checkPhase22d())')
collect('JSON.stringify(runPhase22e())')
collect('JSON.stringify(checkPhase22e())')
collect('JSON.stringify(runPhase22f())')
collect('JSON.stringify(checkPhase22f())')
collect('JSON.stringify(runPhase22g())')
collect('JSON.stringify(checkPhase22g())')

# phase34: v1.8.24 고화질 사진(Storage) · 오프라인 전송 대기열 · 쪽지 검색 · 사진 모아보기
collect('JSON.stringify(runPhase34())')
collect('JSON.stringify(checkPhase34())')
collect('JSON.stringify(checkPhase34f2())')
collect('JSON.stringify(checkPhase34f1())')
collect('JSON.stringify(runPhase34b())')
collect('JSON.stringify(checkPhase34b())')
collect('JSON.stringify(runPhase34c())')
collect('JSON.stringify(checkPhase34c())')
collect('JSON.stringify(runPhase34d())')
collect('JSON.stringify(checkPhase34d())')
collect('JSON.stringify(checkPhase34d2())')
collect('JSON.stringify(checkPhase34d3())')
collect('JSON.stringify(runPhase34e())')
collect('JSON.stringify(checkPhase34e())')
collect('JSON.stringify(runPhase34f())')
collect('JSON.stringify(checkPhase34f())')

# phase35: v1.8.25 사진 모아보기 — 12장을 넘겨도 라이트박스가 6장에서 잘리지 않는다
collect('JSON.stringify(runPhase35())')

# phaseV1828: v1.8.28 사진 첨부 속도(createObjectURL·여러 장 동시 준비, 순서 유지)
collect('JSON.stringify(runPhaseV1828a())')
collect('JSON.stringify(checkPhaseV1828a())')
collect('JSON.stringify(runPhaseV1828b())')
collect('JSON.stringify(checkPhaseV1828b())')
collect('JSON.stringify(runPhaseV1828c())')
collect('JSON.stringify(checkPhaseV1828c())')
collect('JSON.stringify(runPhaseV1828d())')
collect('JSON.stringify(checkPhaseV1828d())')
collect('JSON.stringify(runPhaseV1828e())')
collect('JSON.stringify(checkPhaseV1828e())')
collect('JSON.stringify(runPhaseV1828f())')
collect('JSON.stringify(checkPhaseV1828f())')
collect('JSON.stringify(runPhaseV1828g())')
collect('JSON.stringify(checkPhaseV1828g())')
collect('JSON.stringify(runPhaseV1828h())')
collect('JSON.stringify(checkPhaseV1828h())')
collect('JSON.stringify(runPhaseV1828h2())')
collect('JSON.stringify(checkPhaseV1828h2())')

# phaseV1828b: 쪽지·반응 즉시 반영(900ms 대기 없앰) · 진행 중 동기화와 겹쳐도 신호·쪽지를 버리지 않음
collect('JSON.stringify(runPhaseV1828i())')
collect('JSON.stringify(checkPhaseV1828i())')
collect('JSON.stringify(runPhaseV1828j())')
collect('JSON.stringify(checkPhaseV1828j())')
collect('JSON.stringify(runPhaseV1828k())')
collect('JSON.stringify(checkPhaseV1828k())')
collect('JSON.stringify(runPhaseV1828l())')
collect('JSON.stringify(checkPhaseV1828l())')
collect('JSON.stringify(runPhaseV1828m())')
collect('JSON.stringify(checkPhaseV1828m())')
collect('JSON.stringify(runPhaseV1828n())')
collect('JSON.stringify(checkPhaseV1828n())')
collect('JSON.stringify(runPhaseV1828o())')
collect('JSON.stringify(checkPhaseV1828o())')
collect('JSON.stringify(runPhaseV1828p())')
collect('JSON.stringify(checkPhaseV1828p())')
collect('JSON.stringify(runPhaseV1828q())')
collect('JSON.stringify(checkPhaseV1828q())')
collect('JSON.stringify(runPhaseV1828r())')
collect('JSON.stringify(checkPhaseV1828r())')
collect('JSON.stringify(runPhaseV1828s())')
collect('JSON.stringify(checkPhaseV1828s())')
collect('JSON.stringify(runPhaseV1828t())')
collect('JSON.stringify(checkPhaseV1828t())')
collect('JSON.stringify(runPhaseV1828u())')
collect('JSON.stringify(checkPhaseV1828u())')
collect('JSON.stringify(runPhaseV1828v())')
collect('JSON.stringify(checkPhaseV1828v())')
collect('JSON.stringify(runPhaseV1828w())')
collect('JSON.stringify(checkPhaseV1828w())')

# phaseV1830: v1.8.30 채팅 말풍선 — 옆 버튼 제거 · 꾹 누르기 통합 메뉴(이모지+수정·삭제) · 좌우 스와이프 답장
collect('JSON.stringify(runPhaseV1830a())')
collect('JSON.stringify(runPhaseV1830b())')
collect('JSON.stringify(checkPhaseV1830b1())')
collect('JSON.stringify(checkPhaseV1830b2())')
collect('JSON.stringify(runPhaseV1830c())')

# phaseV1831: v1.8.31 전송 토스트 제거 · 꾹 누르기 OS 도구창 차단 · 하단 미니 수정창
collect('JSON.stringify(runPhaseV1831a())')
collect('JSON.stringify(runPhaseV1831b())')
collect('JSON.stringify(runPhaseV1831c())')
collect('JSON.stringify(checkPhaseV1831c())')
collect('JSON.stringify(checkPhaseV1831d())')

# phase41: v1.8.41 상대 답장·입력 중이면 앞선 내 쪽지가 바로 read(증분 렌더 유지)
collect('JSON.stringify(runPhase41())')

# phase43: v1.8.44 기념일 양력·음력 선택 · 매년 양력 자동 변환
collect('JSON.stringify(runPhaseV1843())')
collect('JSON.stringify(checkPhaseV1843b())')

# phase44: v1.8.44 사진 미리보기 줄 스크롤 · HEIC 내장 JPEG 썸네일 즉시 표시 · heic2any 미리 받기
collect('JSON.stringify(runPhaseV1844a())')
collect('JSON.stringify(checkPhaseV1844a())')
collect('JSON.stringify(runPhaseV1844b())')
collect('JSON.stringify(checkPhaseV1844b())')
collect('JSON.stringify(runPhaseV1844c())')
collect('JSON.stringify(checkPhaseV1844c())')
collect('JSON.stringify(runPhaseV1844d())')
collect('JSON.stringify(checkPhaseV1844d())')
collect('JSON.stringify(runPhaseV1844e())')
collect('JSON.stringify(checkPhaseV1844e())')
collect('JSON.stringify(checkPhaseV1844e2())')
collect('JSON.stringify(runPhaseV1844f())')
collect('JSON.stringify(checkPhaseV1844f())')
collect('JSON.stringify(runPhaseV1844g())')
collect('JSON.stringify(checkPhaseV1844g())')
collect('JSON.stringify(checkPhaseV1844g2())')
collect('JSON.stringify(runPhaseV1844h())')
collect('JSON.stringify(checkPhaseV1844h())')

# phase45: v1.8.45 HEIC 내장 JPEG — 앞 512KB에 없으면 뒤 512KB까지 (512KB 이하는 한 번만)
collect('JSON.stringify(runPhaseV1845a())')
collect('JSON.stringify(checkPhaseV1845a())')
collect('JSON.stringify(runPhaseV1845b())')
collect('JSON.stringify(checkPhaseV1845b())')
collect('JSON.stringify(runPhaseV1845c())')
collect('JSON.stringify(checkPhaseV1845c())')
collect('JSON.stringify(runPhaseV1845d())')
collect('JSON.stringify(checkPhaseV1845d())')
collect('JSON.stringify(runPhaseV1845e())')
collect('JSON.stringify(checkPhaseV1845e())')

# phase6b: 새로고침 시뮬레이션 — 저장된 탭/주소만 있는 새 컨텍스트로 앱을 다시 띄운다
BOOT = """
globalThis.__DOC__ = $DOC$;
globalThis.__SEED__ = $SEED$;
globalThis.localStorage = (function(){
  var s = {};
  for (var k in __SEED__) if (Object.prototype.hasOwnProperty.call(__SEED__, k)) s[k] = String(__SEED__[k]);
  return { getItem: function(k){ return Object.prototype.hasOwnProperty.call(s,k)? s[k] : null; },
           setItem: function(k,v){ s[k] = String(v); },
           removeItem: function(k){ delete s[k]; },
           clear: function(){ s = {}; } };
})();
globalThis.location = { origin:'https://example.github.io', pathname:'/couple-board/', search:$SEARCH$, hash:$HASH$, protocol:'https:', href:'https://example.github.io/couple-board/' + ($SEARCH$ + $HASH$) };
globalThis.history = { replaceState: function(s,t,u){ globalThis.__LAST_URL__ = u; }, pushState: function(){} };
globalThis.navigator = { userAgent:$UA$, maxTouchPoints:$TOUCH$ };
globalThis.__NATIVE_CONFIRM__ = 0;
globalThis.confirm = function(){ globalThis.__NATIVE_CONFIRM__++; return true; };
globalThis.prompt = function(){ return null; };
globalThis.setTimeout = function(){ return 0; };
globalThis.clearTimeout = function(){};
globalThis.setInterval = function(){ return 0; };
globalThis.clearInterval = function(){};
globalThis.scrollTo = function(){};
globalThis.__WIN_LISTENERS = {};
globalThis.addEventListener = function(type, fn){ (globalThis.__WIN_LISTENERS[type] = globalThis.__WIN_LISTENERS[type] || []).push(fn); };
globalThis.document_hidden = false;
"""

DOC_JSON = json.dumps(doc, ensure_ascii=False)
CORE_SRC = (ROOT/'core.js').read_text()
APP_SRC = (ROOT/'app.js').read_text()
SHIM_SRC = (ROOT/'tests/dom_shim.js').read_text()

ANDROID_UA = 'Mozilla/5.0 (Linux; Android 14; SM-S918N) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36'
IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1'
MAC_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/120 Safari/537.36'

def boot(seed=None, search='', hash_='', ua='quickjs-test', touch=0):
    """새로고침 = 앱을 처음부터 다시 띄운다(저장소/주소만 이어짐)."""
    c = quickjs.Context()
    src = (BOOT
           .replace('$DOC$', DOC_JSON)
           .replace('$SEED$', json.dumps(seed or {}, ensure_ascii=False))
           .replace('$SEARCH$', json.dumps(search))
           .replace('$HASH$', json.dumps(hash_))
           .replace('$UA$', json.dumps(ua))
           .replace('$TOUCH$', json.dumps(int(touch))))
    c.eval(src)
    c.eval(SHIM_SRC)
    c.eval(CORE_SRC)
    c.eval(APP_SRC)
    drain(c)
    return c

def boot_state(c):
    active = c.eval("(function(){var v=document.querySelector('.view.active'); return v? v.id : '';})()")
    tab = c.eval("CoupleBoardApp._debug.tab()")
    saved = c.eval("localStorage.getItem('couple-board:tab:v1')")
    cur = c.eval("location.hash || ''")
    return {'view': active, 'tab': tab, 'saved': saved, 'hash': cur}

def check_boot(name, state, view, tab, saved=None, hash_=None):
    okv = state['view'] == view and state['tab'] == tab
    info = json.dumps(state, ensure_ascii=False)
    if saved is not None and state['saved'] != saved:
        okv = False
        info += ' saved want ' + repr(saved)
    if hash_ is not None and state['hash'] != hash_:
        okv = False
        info += ' hash want ' + repr(hash_)
    results.append({'name': name, 'ok': bool(okv), 'info': '' if okv else info})

DATA_SAVED = {'couple-board:data:v1': json.dumps({'shopping': [], 'plans': [], 'anniversaries': [], 'notes': []})}

# 저장된 탭만 있고 주소에 아무것도 없음 → 저장된 탭
s = boot_state(boot(dict(DATA_SAVED, **{'couple-board:start-tab:v1': 'last', 'couple-board:tab:v1': 'notes'})))
check_boot('새로고침: 저장된 탭(쪽지) 복원', s, 'view-notes', 'notes', saved='notes', hash_='#tab=notes')

# 저장된 탭 + 유효한 hash → hash 우선
s = boot_state(boot(dict(DATA_SAVED, **{'couple-board:start-tab:v1': 'last', 'couple-board:tab:v1': 'notes'}), hash_='#tab=ann'))
check_boot('새로고침: 주소 hash가 저장 탭보다 우선', s, 'view-ann', 'ann', saved='ann')

# 저장된 탭 + 앱 바로가기 ?tab=plans → query 우선
s = boot_state(boot(dict(DATA_SAVED, **{'couple-board:start-tab:v1': 'last', 'couple-board:tab:v1': 'notes'}), search='?tab=plans'))
check_boot('새로고침: 바로가기 ?tab= 적용', s, 'view-plans', 'plans', saved='plans')

# 잘못된 hash + 저장된 탭 → 저장된 탭
s = boot_state(boot(dict(DATA_SAVED, **{'couple-board:start-tab:v1': 'last', 'couple-board:tab:v1': 'notes'}), hash_='#tab=nope'))
check_boot('새로고침: 잘못된 hash면 저장 탭', s, 'view-notes', 'notes')

# 공유 코드 hash(#d=)만 있으면 저장 탭 유지
s = boot_state(boot(dict(DATA_SAVED, **{'couple-board:start-tab:v1': 'last', 'couple-board:tab:v1': 'ann'}), hash_='#d=NOTAREALCODE'))
check_boot('새로고침: 공유 코드 열어도 보던 탭', s, 'view-ann', 'ann')

# 아무것도 없음 → v1.9.17: 오늘 탭부터
s = boot_state(boot(dict(DATA_SAVED)))
check_boot('v1.9.17 새로고침: 처음에는 오늘', s, 'view-today', 'today', hash_='#tab=today')
# v1.9.17: 저장된 탭이 있어도 기본 설정이면 오늘부터
s = boot_state(boot(dict(DATA_SAVED, **{'couple-board:tab:v1': 'notes'})))
check_boot('v1.9.17 새로고침: 기본 설정이면 마지막 탭 대신 오늘', s, 'view-today', 'today')
# '마지막에 본 탭'인데 저장값이 없으면 예전 기본(장보기)
s = boot_state(boot(dict(DATA_SAVED, **{'couple-board:start-tab:v1': 'last'})))
check_boot('새로고침: 마지막 탭 설정 + 저장 없음은 장보기', s, 'view-shopping', 'shopping', hash_='')

# 저장된 탭이 깨진 값이면 기본
s = boot_state(boot(dict(DATA_SAVED, **{'couple-board:start-tab:v1': 'last', 'couple-board:tab:v1': 'bogus'})))
check_boot('새로고침: 깨진 저장값은 기본 탭', s, 'view-shopping', 'shopping')

# ---- v1.8.11: 기기 OS로 현재 사용자 고르기 ----
def boot_user(seed, ua, touch=0):
    c = boot(seed, ua=ua, touch=touch)
    return c.eval("CoupleBoardApp._debug.user.who()"), c.eval("CoupleBoardApp._debug.user.manual()"), c.eval("CoupleBoardApp._debug.user.hint()")

def check_user(name, seed, ua, want, want_manual, touch=0):
    who, manual, hint = boot_user(seed, ua, touch)
    okv = who == want and manual == want_manual
    results.append({'name': name, 'ok': bool(okv),
                    'info': '' if okv else '%s/%s' % (who, manual)})

check_user('v1.8.11: 안드로이드면 모고도리', dict(DATA_SAVED), ANDROID_UA, '모고도리', False)
check_user('v1.8.11: 아이폰이면 도리', dict(DATA_SAVED), IPHONE_UA, '도리', False)
check_user('v1.8.11: 맥(터치 없음)이면 모고도리', dict(DATA_SAVED), MAC_UA, '모고도리', False)
check_user('v1.8.11: 아이패드OS(Mac+터치)면 도리', dict(DATA_SAVED), MAC_UA, '도리', False, touch=5)

# 예전에 저장된 user:모고도리(직접 고른 적 없음)라도 아이폰이면 도리로 바뀐다
LEGACY_CFG = {'couple-board:config:v1': json.dumps({'user': '모고도리', 'supa': {'url': '', 'key': '', 'room': 'test-room'}})}
check_user('v1.8.11: 예전 저장값(자동)은 기기를 따른다', dict(DATA_SAVED, **LEGACY_CFG), IPHONE_UA, '도리', False)
check_user('v1.8.11: 예전 저장값(안드로이드)', dict(DATA_SAVED, **LEGACY_CFG), ANDROID_UA, '모고도리', False)

# 직접 고른 값(userManual)은 기기 판별보다 우선
MANUAL_CFG = {'couple-board:config:v1': json.dumps({'user': '모고도리', 'userManual': True, 'supa': {'url': '', 'key': '', 'room': 'test-room'}})}
check_user('v1.8.11: 직접 고른 사용자는 그대로', dict(DATA_SAVED, **MANUAL_CFG), IPHONE_UA, '모고도리', True)
MANUAL_CFG2 = {'couple-board:config:v1': json.dumps({'user': '도리', 'userManual': True, 'supa': {'url': '', 'key': '', 'room': 'test-room'}})}
check_user('v1.8.11: 안드로이드에서 직접 도리를 골라도 유지', dict(DATA_SAVED, **MANUAL_CFG2), ANDROID_UA, '도리', True)

# 설정 안에서 직접 고르면 manual 플래그가 저장된다
c20 = boot(dict(DATA_SAVED), ua=IPHONE_UA)
c20.eval("document.querySelector('[data-tab=\"settings\"]').click()")
c20.eval("document.querySelector('#userSwitch [data-user=\"모고도리\"]').click()")
drain(c20)
saved_cfg = json.loads(c20.eval("localStorage.getItem('couple-board:config:v1')"))
okv = saved_cfg.get('user') == '모고도리' and saved_cfg.get('userManual') is True
results.append({'name': 'v1.8.11: 설정에서 고르면 직접 선택으로 저장', 'ok': bool(okv),
                'info': '' if okv else json.dumps(saved_cfg, ensure_ascii=False)})
hint = c20.eval("CoupleBoardApp._debug.user.hint()")
results.append({'name': 'v1.8.11: 직접 고르면 안내 문구 바뀜', 'ok': '직접 선택' in hint, 'info': hint})
auto_hint_ok = '자동 선택' in boot_user(dict(DATA_SAVED), IPHONE_UA)[2]
results.append({'name': 'v1.8.11: 자동이면 안내 문구', 'ok': auto_hint_ok, 'info': ''})

# ---- v1.8.12: 화면 테마는 새로고침(앱 다시 열기)에도 그대로 ----
def boot_theme(seed):
    c = boot(seed)
    return (c.eval("CoupleBoardApp._debug.theme.current()"),
            c.eval("CoupleBoardApp._debug.theme.attr()"),
            c.eval("CoupleBoardApp._debug.theme.scheme()"),
            c.eval("document.querySelector('[data-theme-opt=\"system\"]').getAttribute('aria-pressed')"),
            c.eval("document.querySelector('[data-theme-opt=\"dark\"]').getAttribute('aria-pressed')"))

def check_theme(name, seed, want):
    got = boot_theme(seed)
    okv = got[:3] == want
    results.append({'name': name, 'ok': bool(okv), 'info': '' if okv else json.dumps(got, ensure_ascii=False)})
    return got

check_theme('v1.8.12 테마: 저장값이 없으면 시스템(기본)', dict(DATA_SAVED), ('system', '', 'light dark'))
got = check_theme('v1.8.12 테마: 다크로 저장했으면 바로 다크',
                  dict(DATA_SAVED, **{'couple-board:theme:v1': 'dark'}), ('dark', 'dark', 'dark'))
results.append({'name': 'v1.8.12 테마: 다크면 설정 버튼도 다크', 'ok': got[3] == 'false' and got[4] == 'true',
                'info': json.dumps(got, ensure_ascii=False)})
check_theme('v1.8.12 테마: 라이트로 저장했으면 바로 라이트',
            dict(DATA_SAVED, **{'couple-board:theme:v1': 'light'}), ('light', 'light', 'light'))
check_theme('v1.8.12 테마: 깨진 저장값은 시스템',
            dict(DATA_SAVED, **{'couple-board:theme:v1': 'violet'}), ('system', '', 'light dark'))

# ---- 5d(이어서): 이 기기가 HEIC를 직접 읽는 경우(아이폰 사파리) ----
# 앞 단계에서 heicNative=false를 기억한 컨텍스트로는 볼 수 없어, 새 화면(새 컨텍스트)을 띄워 확인한다.
def boot_with_tests(ua='quickjs-test'):
    c = boot(ua=ua)
    c.eval((ROOT/'tests/app_tests.js').read_text())
    c.eval((ROOT/'tests/heic_tests.js').read_text())
    return c

c5d = boot_with_tests(IPHONE_UA)
collect('JSON.stringify(runPhase5d())', c5d)
collect('JSON.stringify(checkPhase5d())', c5d)

# v1.8.46: 빠른 변환기(heic-to)가 있으면 그 길로 한 번에 줄인다(예비 heic2any는 부르지 않음)
c5e = boot_with_tests()
collect('JSON.stringify(runPhase5e())', c5e)
collect('JSON.stringify(checkPhase5e())', c5e)

# v1.8.92: 할 일 묶음 · 기념일 날짜 줄 (새 화면에서)
c92 = boot_with_tests()
collect('JSON.stringify(runPhase92())', c92)
collect('JSON.stringify(checkPhase92())', c92)

# v1.8.93: 설정 '상태 한눈에' (새 화면에서)
c93 = boot_with_tests()
for _p in ('runPhase93a', 'checkPhase93a', 'checkPhase93b', 'checkPhase93c', 'checkPhase93d', 'checkPhase93e', 'checkPhase93f'):
    collect('JSON.stringify(' + _p + '())', c93)

# v1.8.94: 채팅 '내 위치 보내기' (새 화면에서)
c94 = boot_with_tests()
for _p in ('runPhase94a', 'checkPhase94a', 'checkPhase94b', 'checkPhase94c'):
    collect('JSON.stringify(' + _p + '())', c94)

# v1.8.96: 스크롤하면 탭바 숨기기 (새 화면에서)
c96 = boot_with_tests()
collect('JSON.stringify(runPhase96())', c96)

# v1.8.97: 접힌 목록('✓ 완료 N'·'나중에'·'지난 날')을 펼칠 때 항목이 화면 맨 위에서 떨어지지 않는지는
#   실제 자리 재기가 필요해 tests/e2e/todo_fold_anim_check.js(크로미움)에서 본다.

# v1.8.99: 수정 창 구성([취소] 수정 [저장]·카드 줄·다녀왔어요·다음 기념일)
c99 = boot_with_tests()
collect('JSON.stringify(runPhase99())', c99)

# v1.8.98: 수정 시트 제목 '수정'·삭제 버튼 '삭제'·삭제 확인창 아이콘 없음은 app_tests.js(수정 시트 단계)에서 본다.

# v1.9.0: 기념일 미리 알림(수정 창 알림 줄·저장·추가·예전 항목 채우기)
c190 = boot_with_tests()
collect('JSON.stringify(runPhase190())', c190)
c190b = boot_with_tests()
collect('JSON.stringify(runPhase190b())', c190b)

# v1.9.1: 오늘의 질문(채팅 탭 띠·잠금·둘 다 답하면 열림)
c191 = boot_with_tests()
collect('JSON.stringify(runPhase191())', c191)

# v1.9.2: 스크롤바 숨기기는 CSS만 바꿔 check_static(styles 규칙)에서 본다.
# v1.9.3: 채팅 입력칸 이름(search_chat_msg)은 아이폰 사파리용이라 check_static에서 본다.

# v1.9.4: 미니게임(기록·상대 점수·🎮 점·시트). 게임 놀이 자체는 tests/e2e/game_check.js
c194 = boot_with_tests()
collect('JSON.stringify(runPhase194())', c194)
# v1.9.11: 키보드만 내려가도 하단 탭바 복귀(tests/e2e/keyboard_back_check.js).
# v1.9.12: 사람 도트도 세밀하고 귀엽게(27×34칸)·둘이 알아서 주고받는 말(tests/e2e/couple_check.js).
# v1.9.13: 말풍선은 빈 곳 쪽으로(얼굴·고슴도치를 가리지 않게, tests/e2e/couple_check.js).
# v1.9.14: 무작위 움직임·고슴도치 몸 말고 가만히/굴러다니기(tests/e2e/couple_check.js).
# v1.9.15: 먼저 말할 사람이 정해진 대화(오늘 예쁘다 → 모고도리 먼저).
# v1.9.16: 날짜 선택기를 직접 만든 시트로(picker.js, tests/e2e/date_picker_check.js).
# v1.9.17: 오늘 탭(오늘 홈 + 놀이: 밸런스 게임·버킷리스트), 설정은 오늘 탭 ⚙ (tests/e2e/today_check.js).
# v1.9.18: 미니게임 셋(고슴도치 날기·풍선 불기·달까지 점프) + 게임 속 고슴도치를 도트 그림으로 (tests/e2e/game_check.js).
# v1.9.19: 아이폰 알림이 끊기던 것(애플은 늘 알림 띄우기·끊긴 구독 되살리기) (tests/e2e/push_ios_check.js).
# v1.9.20: 상대가 앱을 보고 있으면 채팅 알림 미루기·서비스 워커에서도 알림 지우기 (tests/e2e/push_ios_check.js).
# v1.9.21: 채팅 알림을 하나로 합치기(카톡처럼) (tests/e2e/push_ios_check.js).
# v1.9.22: 풍선 10개 · 고슴도치 컬링 · 채팅 그림 퀴즈 (tests/test_core.py · tests/e2e/game_check.js · tests/e2e/quiz_check.js).
# v1.9.23: 보내기 전 사진 편집(자르기·모자이크·그리기) · 채팅 사진 한 장 원래 비율 (tests/e2e/photo_edit_check.js).
# v1.9.24: 버킷리스트 추가·밸런스 게임 선택 알림 (tests/e2e/push_ios_check.js).
# v1.9.25: 채팅 이모티콘 40종(😊 판·미리 보기·말풍선 없는 움직이는 그림) (tests/e2e/sticker_check.js).
# v1.9.26: 이모티콘 미리 보기 중 전송 버튼 · 사진 자르기 틀 선 잡기 (tests/e2e/sticker_check.js · photo_edit_check.js).
# v1.9.28: 캐릭터 무대 배터리 절약(초당 30장 · 안 바뀌면 안 그림) (tests/e2e/couple_check.js).
# v1.9.29: 채팅 이모티콘을 고슴도치 42종(그림 한 장 stickers-hog1.webp · 몸과 장식이 따로 움직임)으로 교체 (tests/e2e/sticker_check.js).
# v1.9.30: 이모티콘 판 스크롤 지킴 · 알림으로 연 쪽지가 아직 없으면 잠깐 기다렸다가 이동 (tests/e2e/sticker_check.js).
# v1.9.31: 폰에 물리 키보드를 이었을 때 화면 키보드가 내려가도 입력칸을 놓지 않음 (tests/e2e/keyboard_back_check.js).
# v1.9.32: 오늘 무대 가로 배치 · 상태 한눈에 두 칸씩 · 그림 퀴즈 글자 수 감춤 (tests/e2e/today_check.js · settings_status_check.js · quiz_check.js).
# v1.9.33: 화면 키보드 Enter는 줄바꿈(물리 키보드만 Enter 전송) · 키보드가 떠 있으면 홈 막대 여백 없앰 (tests/e2e/keyboard_back_check.js).
# v1.9.34: 채팅 입력줄 이모티콘 버튼은 선 아이콘, 전송은 종이비행기 동그란 버튼(40px) (tests/e2e/composer_icons_check.js).
# v1.9.35: 2초 안에 화면으로 돌아와도 '접속 중'을 다시 올림 — 보고 있는 상대에게 채팅 알림 안 감 (tests/e2e/presence_push_check.js).
# v1.9.36: 유튜브 링크 미리보기는 폰이 유튜브 oEmbed로 바로 읽음(서버 함수는 구글 로봇 확인에 막힘) (tests/e2e/youtube_preview_check.js).
# v1.9.37: 미니게임 목록 ▶ 버튼을 카드 흐름 안에(아이폰 스크롤 때 따로 놀던 것) (tests/e2e/game_list_scroll_check.js).
# v1.9.38: 시트 끌어 내려 닫기 · 작은 버튼 누르는 자리 넓힘 · 시트 끝 스크롤 막기 · 오늘 무대 자기 층 (tests/e2e/touch_ux_check.js).
# v1.9.39: 채팅 묶기 · 탭 점(상대 새 소식) · 데이트 다가오는 순 · 오늘 탭 접기 · 질문 띠 칩 · 알림 묻기 (tests/e2e/ux_more_check.js).
# v1.9.40: 사용자 프로필 — 채팅 사진·프로필 시트·상태 메시지·사진(주소만) (tests/e2e/profile_check.js).
# v1.9.41: 글자 크기 조절 — styles.css rem 전환 · 설정 다섯 단계 (tests/e2e/font_scale_check.js).
# v1.9.42: 프로필 사진 위치 맞추기 — 동그라미 미리보기·옮기기·늘리기 (tests/e2e/avatar_crop_check.js).
# v1.9.43: 기념일 탭 우리 달력 — 날짜를 누르면 하트 붙이기·빼기 (tests/e2e/heart_cal_check.js).
# v1.9.44: 미니게임을 탑 쌓기만 남김(runPhase194는 탑 쌓기로 점검).
# v1.9.45: 영어 한 문장 추가(목록은 탑 쌓기·영어 한 문장 — 그림 퀴즈는 따로). 동작은 tests/e2e/word_check.js에서 점검.
# v1.9.46: 서버 보안·전송량(알림 함수 응답에서 방 코드 빼기·할 일 알림 12시간·보드 2MB) · 누르는 칸 넓히기 · 탭 이름 11px · scripts/run_tests.sh.
# v1.9.47: 아이폰 알림이 가끔 안 오던 것 — 멈춘 창 때문에 알림을 닫지 않기 · 알림 기록 · 못 보낸 알림 다시 보내기(e2e push_ios_check·push_log_check).
# v1.9.48: 지운 채팅이 되살아나던 것(아래 realtime 점검) · 알림 저절로 다시 보내기 · 같은 알림 하나로 · 약한 신호 · 글씨 대비(e2e push_log_check·push_ios_check·edit_sheet_check).
# v1.9.53: 글자·모서리·움직임 통일(scripts/css_scale.py --check, check_static).
# v1.9.52: 쓰던 칸은 떼지 않기 · 손가락을 따라오는 넘기기 (tests/e2e/typing_keep_check.js · swipe_follow_check.js).
# v1.9.51: 올해 돌아보기 (tests/e2e/recap_check.js, 세는 규칙은 test_core).
# v1.9.50: 채팅에서 할 일·데이트로 담기 · 데이트 후기 (tests/e2e/pick_review_check.js, 문장 규칙은 test_core).
# v1.9.49: 사용성 — 되돌리기·줄 눌러 수정·수정 창 지키기·추가 결과 보이기 (tests/e2e/usability_check.js).
# v1.9.10: 상대 '입력 중' 말풍선 떨림 없애기(입력 그침 0.8초 유예·부드럽게 자라고 접힘·다시 그릴 때 깜빡임 없음).
# v1.9.9: 고슴도치를 세밀한 도트로 다시 그림(tests/e2e/couple_check.js).
# v1.9.8: 도트 캐릭터가 늘 상대 쪽을 봄·고슴도치 펫(tests/e2e/couple_check.js).
# v1.9.7: 머리줄 할 일 배지 없앰(계획·기념일 배지만).
# v1.9.6: 도트 캐릭터(couple.js)는 tests/e2e/couple_check.js와 check_static에서 본다.
# v1.9.5: 위치 카드 지도 그림(카카오)·미니게임 그림은 tests/e2e(chat_location_check·game_check)와 check_static에서 본다.

# 첫 화면 스크립트(깜박임 방지)가 index.html에 있고 같은 저장 키를 쓴다
_first = (ROOT/'index.html').read_text()
results.append({'name': 'v1.8.12 테마: 첫 화면 스크립트가 테마를 먼저 맞춤',
                'ok': "localStorage.getItem('couple-board:theme:v1')" in _first
                      and _first.index('theme:v1') < _first.index('<div class="app">'),
                'info': ''})

# ---- v1.8.17: 새 버전 자동 적용 · 안전한 새로 고침 ----
# 가짜 navigator.serviceWorker: register/update/controllerchange를 손으로 부를 수 있다.
SW_FAKE = """
(function () {
  var listeners = {};
  var updates = 0;
  var fake = {
    controller: globalThis.__SW_HAS_CONTROLLER__ ? { id: 'old-sw' } : null,
    listeners: listeners,
    addEventListener: function (type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
    update: function () { updates += 1; return Promise.resolve(); },
    updateCalls: function () { return updates; },
    resetUpdates: function () { updates = 0; },
    fire: function (type, ev) {
      (listeners[type] || []).slice().forEach(function (fn) { fn(ev || {}); });
    },
    register: function (url) {
      globalThis.__SW_REGISTER_URL__ = url;
      var reg = { active: { state: 'activated' }, update: function () { updates += 1; return Promise.resolve(reg); } };
      globalThis.__SW_REG__ = reg;
      return Promise.resolve(reg);
    }
  };
  globalThis.__SW__ = fake;
  globalThis.navigator.serviceWorker = fake;
})();
"""


def boot_sw(has_controller=False, seed=None):
    c = quickjs.Context()
    src = (BOOT
           .replace('$DOC$', DOC_JSON)
           .replace('$SEED$', json.dumps(seed or {}, ensure_ascii=False))
           .replace('$SEARCH$', json.dumps(''))
           .replace('$HASH$', json.dumps(''))
           .replace('$UA$', json.dumps('quickjs-test'))
           .replace('$TOUCH$', '0'))
    c.eval(src)
    c.eval('globalThis.__SW_HAS_CONTROLLER__ = %s;' % ('true' if has_controller else 'false'))
    c.eval('globalThis.__RELOADS__ = 0;')
    c.eval('globalThis.location.reload = function () { globalThis.__RELOADS__ = globalThis.__RELOADS__ + 1; };')
    c.eval(SHIM_SRC)
    c.eval(SW_FAKE)
    c.eval(CORE_SRC)
    c.eval(APP_SRC)
    drain(c)
    return c


def rec(name, okv, info=''):
    results.append({'name': name, 'ok': bool(okv), 'info': '' if okv else str(info)})


def js(c, code):
    drain(c)
    return c.eval(code)


# 1) 시작: sw.js 등록 · 모달은 숨김 · 아직 새 버전 확인 안 함
c = boot_sw(has_controller=False)
rec('v1.8.38: sw.js 등록', js(c, "globalThis.__SW_REGISTER_URL__") == 'sw.js',
    js(c, "globalThis.__SW_REGISTER_URL__"))
rec('v1.8.38: 등록 결과(swReg) 보관', js(c, "!!CoupleBoardApp._debug.update.reg()") is True)
rec('v1.8.38: 시작할 때 새 버전 모달은 숨김', js(c, "document.getElementById('updateBanner').hidden") is True)
rec('v1.8.38: 모달 제목', js(c, "document.getElementById('updateTitle').textContent") == '✨ 새 버전이 있어요')
rec('v1.8.38: 모달 안내',
    js(c, "document.getElementById('updateMsg').textContent") == '지금 적용하면 최신 기능으로 바로 새로고침됩니다.')
rec('v1.8.38: "나중에" 버튼', js(c, "document.getElementById('updateDismissBtn').textContent") == '나중에')
rec('v1.8.38: "지금 적용" 버튼', js(c, "document.getElementById('updateApplyBtn').textContent") == '지금 적용')
rec('v1.8.38: 시작할 때는 입력 중 아님', js(c, "CoupleBoardApp._debug.update.busy()") is False)
rec('v1.8.38: 새 버전 확인 간격 30초', js(c, "CoupleBoardApp._debug.update.gap") == 30000)
rec('v1.8.38: 모달까지 12초', js(c, "CoupleBoardApp._debug.update.modalDelay") == 12000)
rec('v1.8.38: 시작할 때는 새 버전을 묻지 않음', js(c, "__SW__.updateCalls()") == 0)
rec('v1.8.38: 시작할 때는 기다리는 새 버전 없음', js(c, "CoupleBoardApp._debug.update.pending()") is False)

# 2) 처음 설치(열 때 조종하던 워커 없음): controllerchange가 와도 새로 고치지 않는다
js(c, "__SW__.fire('controllerchange')")
rec('v1.8.38 첫 설치: 새로 고치지 않음', js(c, "__RELOADS__") == 0)
rec('v1.8.38 첫 설치: 모달도 띄우지 않음', js(c, "CoupleBoardApp._debug.update.bannerShown()") is False)
rec('v1.8.38 첫 설치 뒤: 조종 중으로 기억', js(c, "CoupleBoardApp._debug.update.hadController()") is True)
js(c, "__SW__.fire('controllerchange')")
rec('v1.8.38 다음 controllerchange: 조용히 새로 고침', js(c, "__RELOADS__") == 1)
js(c, "__SW__.fire('controllerchange')")
rec('v1.8.38: 새로 고침은 한 번만(되풀이 없음)', js(c, "__RELOADS__") == 1)
rec('v1.8.38: 새로 고침 잠금 표시', js(c, "CoupleBoardApp._debug.update.reloading()") is True)

# 3) 빈 화면(입력 중 아님)에서 새 워커: 바로 새로 고침
c = boot_sw(has_controller=True)
js(c, "__SW__.fire('controllerchange')")
rec('v1.8.38 빈 화면: 바로 새로 고침', js(c, "__RELOADS__") == 1)
rec('v1.8.38 빈 화면: 모달은 안 띄움', js(c, "CoupleBoardApp._debug.update.bannerShown()") is False)

# 4) 입력 중·창이 열려 있을 때: 새로 고치지도, 바로 모달을 띄우지도 않고 기다린다
def busy_wait_case(name, setup_js):
    c = boot_sw(has_controller=True)
    js(c, setup_js)
    js(c, "__SW__.fire('controllerchange')")
    rec('v1.8.38 입력 중(' + name + '): 새로 고치지 않음', js(c, "__RELOADS__") == 0)
    rec('v1.8.38 입력 중(' + name + '): 바로 모달을 띄우지 않음',
        js(c, "CoupleBoardApp._debug.update.bannerShown()") is False)
    rec('v1.8.38 입력 중(' + name + '): 기다리는 새 버전으로 기억',
        js(c, "CoupleBoardApp._debug.update.pending()") is True)
    return c


busy_wait_case('쪽지에 쓴 글', "document.getElementById('noteText').value = '쓰는 중';")
busy_wait_case('쪽지 입력칸에 포커스', "document.getElementById('noteText').focus();")
busy_wait_case('할 일 입력칸에 포커스', "document.getElementById('shopName').focus();")
busy_wait_case('쪽지에 고른 사진',
                "CoupleBoardApp._debug.setNotePhotos(['data:image/jpeg;base64,AAAAbbbbCCCCdddd']);")
busy_wait_case('수정 시트 열림', "document.getElementById('editSheet').classList.add('open');")
busy_wait_case('설정 탭 열림', "CoupleBoardApp._debug.setTab('settings'); document.getElementById('sbRoom').value = '다른방';")  # v1.8.74: 연결 설정을 고치는 중일 때만
busy_wait_case('사진 크게 보기', "document.getElementById('lightbox').classList.add('open');")
busy_wait_case('한 줄 추가 입력칸에 쓴 글', "document.getElementById('planTitle').value = '남산 산책';")
busy_wait_case('할 일 메모에 쓴 글', "document.getElementById('shopMemo').value = '오늘 밤까지';")
busy_wait_case('장소 검색어에 쓴 글', "document.getElementById('planPlaceQuery').value = '성수 카페';")

# 4-1) 되풀이 controllerchange: 기다리기만 하고 새로 고치지 않는다
c = boot_sw(has_controller=True)
js(c, "document.getElementById('shopName').focus();")
js(c, "__SW__.fire('controllerchange'); __SW__.fire('controllerchange');")
rec('v1.8.38 입력 중 되풀이: 새로 고침 없음', js(c, "__RELOADS__") == 0)
rec('v1.8.38 입력 중 되풀이: 모달도 없음', js(c, "CoupleBoardApp._debug.update.bannerShown()") is False)

# 5) 입력이 끝나는 순간 조용히 새로 고침 — 글을 비우면(input)
c = boot_sw(has_controller=True)
js(c, "document.getElementById('noteText').value = '쓰는 중';")
js(c, "__SW__.fire('controllerchange')")
rec('v1.8.38 글 비우기 전: 새로 고침 없음', js(c, "__RELOADS__") == 0)
js(c, "document.getElementById('noteText').value = ''; document.dispatchEvent({ type: 'input' });")
rec('v1.8.38 글을 비우면: 조용히 새로 고침', js(c, "__RELOADS__") == 1)
rec('v1.8.38 글을 비우면: 모달 없이', js(c, "CoupleBoardApp._debug.update.bannerShown()") is False)

# 5-1) 입력칸에서 손을 떼면(focusout)
c = boot_sw(has_controller=True)
js(c, "document.getElementById('noteText').focus();")
js(c, "__SW__.fire('controllerchange')")
rec('v1.8.38 포커스 중: 새로 고침 없음', js(c, "__RELOADS__") == 0)
js(c, "document.getElementById('noteText').blur(); document.dispatchEvent({ type: 'focusout' });")
rec('v1.8.38 손을 떼면: 조용히 새로 고침', js(c, "__RELOADS__") == 1)

# 5-2) 마지막 입력칸에 글이 남아 있으면 손을 떼도 아직 아니다
c = boot_sw(has_controller=True)
js(c, "document.getElementById('shopMemo').value = '오늘 밤까지'; document.getElementById('shopMemo').focus();")
js(c, "__SW__.fire('controllerchange')")
js(c, "document.getElementById('shopMemo').blur(); document.dispatchEvent({ type: 'focusout' });")
rec('v1.8.38 글 남은 채 손 뗌: 새로 고침 없음', js(c, "__RELOADS__") == 0,
    js(c, "CoupleBoardApp._debug.update.busy()"))
rec('v1.8.38 글 남은 채 손 뗌: 여전히 기다림', js(c, "CoupleBoardApp._debug.update.pending()") is True)
js(c, "document.getElementById('shopMemo').value = ''; document.dispatchEvent({ type: 'input' });")
rec('v1.8.38 글까지 비우면: 조용히 새로 고침', js(c, "__RELOADS__") == 1)

# 5-3) 설정 탭(연결 설정을 고치는 중)에서 다른 탭으로 옮기면
c = boot_sw(has_controller=True)
js(c, "CoupleBoardApp._debug.setTab('settings'); document.getElementById('sbRoom').value = '다른방';")
js(c, "__SW__.fire('controllerchange')")
rec('v1.8.38 설정 탭: 새로 고침 없음', js(c, "__RELOADS__") == 0)
js(c, "CoupleBoardApp._debug.setTab('shopping');")
rec('v1.8.38 설정→다른 탭: 조용히 새로 고침', js(c, "__RELOADS__") == 1)

# 5-4) 창을 닫으면(수정 시트·사진 크게 보기·확인 모달)
c = boot_sw(has_controller=True)
js(c, "document.getElementById('editSheet').classList.add('open');")
js(c, "__SW__.fire('controllerchange')")
js(c, "CoupleBoardApp._debug.edit.close();")
rec('v1.8.38 수정 시트 닫힘: 조용히 새로 고침', js(c, "__RELOADS__") == 1)

c = boot_sw(has_controller=True)
js(c, "document.getElementById('lightbox').classList.add('open');")
js(c, "__SW__.fire('controllerchange')")
js(c, "CoupleBoardApp._debug.closeLightbox();")
rec('v1.8.38 사진 크게 보기 닫힘: 조용히 새로 고침', js(c, "__RELOADS__") == 1)

c = boot_sw(has_controller=True)
js(c, "CoupleBoardApp._debug.showConfirm({ title: '지울까요?' });")
js(c, "__SW__.fire('controllerchange')")
rec('v1.8.38 확인 모달 열림: 새로 고침 없음', js(c, "__RELOADS__") == 0)
js(c, "CoupleBoardApp._debug.confirmAnswer(true);")
rec('v1.8.38 확인 모달 닫힘: 조용히 새로 고침', js(c, "__RELOADS__") == 1)

# 6) 12초 넘게 계속 바쁘면: 화면 정중앙 모달
c = boot_sw(has_controller=True)
js(c, "document.getElementById('noteText').value = '긴 글 쓰는 중';")
js(c, "__SW__.fire('controllerchange')")
rec('v1.8.38 12초 전: 모달 없음', js(c, "CoupleBoardApp._debug.update.bannerShown()") is False)
rec('v1.8.38 12초 타이머: 모달 표시', js(c, "CoupleBoardApp._debug.update.onModalTimer()") is True)
rec('v1.8.38 12초 타이머: 모달이 떠 있음', js(c, "document.getElementById('updateBanner').hidden") is False)
rec('v1.8.38 12초 타이머: 아직 새로 고침 없음', js(c, "__RELOADS__") == 0)
rec('v1.8.38 12초 타이머: 사용자에게 물은 상태', js(c, "CoupleBoardApp._debug.update.modalShown()") is True)

# 6-1) 모달이 떠 있는 동안에는 입력이 끝나도 제멋대로 새로 고치지 않는다
js(c, "document.getElementById('noteText').value = ''; document.dispatchEvent({ type: 'input' });")
rec('v1.8.38 모달 중: 저절로 새로 고침 안 함', js(c, "__RELOADS__") == 0)
rec('v1.8.38 모달 중: 모달은 그대로', js(c, "document.getElementById('updateBanner').hidden") is False)

# 7) '지금 적용' → 바로 새로 고침
js(c, "document.getElementById('updateApplyBtn').click()")
rec('v1.8.38 지금 적용: 새로 고침', js(c, "__RELOADS__") == 1)
rec('v1.8.38 지금 적용: 모달 닫힘', js(c, "document.getElementById('updateBanner').hidden") is True)

# 8) '나중에' → 닫히고, 같은 버전에서는 다시 묻지 않는다
c = boot_sw(has_controller=True)
js(c, "document.getElementById('noteText').value = '긴 글 쓰는 중';")
js(c, "__SW__.fire('controllerchange')")
js(c, "CoupleBoardApp._debug.update.onModalTimer()")
js(c, "document.getElementById('updateDismissBtn').click()")
rec('v1.8.38 나중에: 모달 닫힘', js(c, "document.getElementById('updateBanner').hidden") is True)
rec('v1.8.38 나중에: 새로 고침 없음', js(c, "__RELOADS__") == 0)
rec('v1.8.38 나중에: 다시 묻지 않음으로 기억', js(c, "CoupleBoardApp._debug.update.dismissed()") is True)
rec('v1.8.38 나중에 뒤 12초 타이머: 모달 다시 안 뜸',
    js(c, "CoupleBoardApp._debug.update.onModalTimer()") is False)
rec('v1.8.38 나중에 뒤: 모달은 숨김', js(c, "document.getElementById('updateBanner').hidden") is True)
js(c, "document.getElementById('noteText').value = ''; document.dispatchEvent({ type: 'input' });")
rec('v1.8.38 나중에 뒤 입력 끝: 조용히 새로 고침', js(c, "__RELOADS__") == 1)

# 9) 12초 뒤 이미 입력이 끝나 있었으면 모달 없이 조용히
c = boot_sw(has_controller=True)
js(c, "document.getElementById('noteText').focus();")
js(c, "__SW__.fire('controllerchange')")
js(c, "document.getElementById('noteText').blur();")
js(c, "CoupleBoardApp._debug.update.onModalTimer()")
rec('v1.8.38 12초 뒤 빈틈: 모달 없이 새로 고침', js(c, "__RELOADS__") == 1)
rec('v1.8.38 12초 뒤 빈틈: 모달 안 뜸', js(c, "document.getElementById('updateBanner').hidden") is True)

# 6) 화면으로 돌아올 때 새 버전 확인(30초에 한 번)
c = boot_sw(has_controller=True)
js(c, "document.visibilityState = 'visible';")
js(c, "document.dispatchEvent({type: 'visibilitychange'});")
rec('v1.8.17 화면 복귀: 새 버전 확인', js(c, "__SW__.updateCalls()") == 1)
js(c, "document.dispatchEvent({type: 'visibilitychange'});")
rec('v1.8.17: 30초 안에는 다시 묻지 않음', js(c, "__SW__.updateCalls()") == 1)
rec('v1.8.17: 확인 시각을 기억', js(c, "CoupleBoardApp._debug.update.lastCheck() > 0") is True)
js(c, "CoupleBoardApp._debug.update.setLastCheck(Date.now() - 31000);")
js(c, "document.dispatchEvent({type: 'visibilitychange'});")
rec('v1.8.17: 30초가 지나면 다시 확인', js(c, "__SW__.updateCalls()") == 2)
js(c, "document.hidden = true;")
js(c, "document.dispatchEvent({type: 'visibilitychange'});")
rec('v1.8.17: 화면이 가려졌을 때는 확인 안 함', js(c, "__SW__.updateCalls()") == 2)
js(c, "document.hidden = false; document.visibilityState = 'hidden';")
js(c, "document.dispatchEvent({type: 'visibilitychange'});")
rec('v1.8.17: visibilityState가 hidden이면 확인 안 함', js(c, "__SW__.updateCalls()") == 2)

# 7) pageshow(홈 화면 앱 다시 열기·뒤로 가기)
c = boot_sw(has_controller=True)
js(c, "CoupleBoardApp._debug.update.setLastCheck(0);")
js(c, "(__WIN_LISTENERS['pageshow'] || []).forEach(function (f) { f({ persisted: false }); });")
rec('v1.8.17 pageshow(다시 열기): 새 버전 확인', js(c, "__SW__.updateCalls()") == 1)
js(c, "(__WIN_LISTENERS['pageshow'] || []).forEach(function (f) { f({ persisted: true }); });")
rec('v1.8.17 pageshow(뒤로 가기): 30초 안이면 그대로', js(c, "__SW__.updateCalls()") == 1)

# 8) 확인이 실패해도 조용히 넘어간다
c = boot_sw(has_controller=True)
js(c, "CoupleBoardApp._debug.update.setLastCheck(0);")
js(c, "globalThis.__SW_REG__.update = function () { throw new Error('offline'); };")
rec('v1.8.17: update가 던져도 앱은 그대로', js(c, "CoupleBoardApp._debug.update.check()") is True)
rec('v1.8.17: 실패해도 새로 고침은 없음', js(c, "__RELOADS__") == 0)

# ---------------------------------------------------------------
# v1.8.23: Supabase Realtime(브로드캐스트) · 상대방 입력 중(...) 말풍선
#   가짜 WebSocket으로 Phoenix 메시지(phx_join·phx_reply·broadcast)를 직접 주고받는다.
# ---------------------------------------------------------------
import time

SETUP_RT = """
globalThis.__DOC__ = %s;
globalThis.localStorage = (function(){
  var s = {};
  return { getItem: function(k){ return Object.prototype.hasOwnProperty.call(s,k)? s[k] : null; },
           setItem: function(k,v){ s[k] = String(v); },
           removeItem: function(k){ delete s[k]; },
           clear: function(){ s = {}; } };
})();
%s
globalThis.location = { origin:'https://example.github.io', pathname:'/couple-board/', search:'', hash:'', protocol:'https:', href:'https://example.github.io/couple-board/' };
globalThis.history = { replaceState: function(){}, pushState: function(){} };
globalThis.navigator = { userAgent:'quickjs-test', maxTouchPoints:0 };
globalThis.confirm = function(){ return true; };
globalThis.prompt = function(){ return null; };
globalThis.__TIMERS__ = [];
globalThis.setTimeout = function(fn, ms){ globalThis.__TIMERS__.push({ fn:fn, ms:Number(ms)||0 }); return globalThis.__TIMERS__.length; };
globalThis.clearTimeout = function(id){ if (!id) return; var t = globalThis.__TIMERS__[id-1]; if (t) t.canceled = true; };
globalThis.__INTS__ = [];
globalThis.setInterval = function(fn, ms){ globalThis.__INTS__.push({ fn:fn, ms:Number(ms)||0 }); return globalThis.__INTS__.length; };
globalThis.clearInterval = function(id){ if (!id) return; var t = globalThis.__INTS__[id-1]; if (t) t.canceled = true; };
globalThis.scrollTo = function(){};
globalThis.addEventListener = function(){};
globalThis.innerWidth = 390;
globalThis.innerHeight = 844;
globalThis.atob = function (b64) {
  var chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  var s = String(b64).replace(/=+$/, ''), out = '', buf = 0, bits = 0;
  for (var i = 0; i < s.length; i++) {
    var idx = chars.indexOf(s[i]);
    if (idx < 0) continue;
    buf = (buf << 6) | idx; bits += 6;
    if (bits >= 8) { bits -= 8; out += String.fromCharCode((buf >> bits) & 0xff); }
  }
  return out;
};
/* 가짜 WebSocket: 보낸 메시지를 그대로 모아 두고, 테스트가 onopen/onmessage/onclose를 부른다 */
globalThis.__WS__ = [];
globalThis.WebSocket = function (url) {
  this.url = String(url); this.readyState = 0; this.sent = []; this.closed = false;
  globalThis.__WS__.push(this);
};
globalThis.WebSocket.prototype.send = function (t) {
  if (this.readyState !== 1) throw new Error('not open');
  this.sent.push(String(t));
};
globalThis.WebSocket.prototype.close = function () { this.readyState = 3; this.closed = true; };
/* 가짜 fetch: RPC 이름에 따라 정해진 응답을 준다(네트워크 없음) */
globalThis.__FETCH__ = [];
globalThis.__BOARD__ = '[]';
globalThis.__STAMP__ = '[]';
globalThis.fetch = function (url, opts) {
  var u = String(url);
  globalThis.__FETCH__.push({ url: u, body: (opts && opts.body) || '' });
  var txt = '[]';
  if (u.indexOf('dory_upsert_board') >= 0) txt = '[{"updated_at":"2026-12-01T01:00:00.000+00:00"}]';
  else if (u.indexOf('dory_get_board_stamp') >= 0) txt = globalThis.__STAMP__;
  else if (u.indexOf('dory_get_board') >= 0) txt = globalThis.__BOARD__;
  return Promise.resolve({ ok: true, status: 200, text: function () { return Promise.resolve(txt); } });
};
"""


def boot_rt(pre=''):
    c = quickjs.Context()
    c.eval(SETUP_RT % (json.dumps(doc, ensure_ascii=False), pre))
    c.eval((ROOT / 'tests/dom_shim.js').read_text())
    c.eval((ROOT / 'core.js').read_text())
    c.eval((ROOT / 'app.js').read_text())
    drain(c)
    return c


def run(c, code):
    js(c, code)
    drain(c)


def rt_configure(c):
    js(c, "var _cf = CoupleBoardApp._debug.cfg(); _cf.supa.url = 'https://demo.supabase.co';"
          " _cf.supa.key = 'anon-key-for-tests-1234567890'; _cf.supa.room = 'rt-test-room';")
    return c


def sent(c):
    return json.loads(js(c, "JSON.stringify(__WS__[0].sent)"))


def broadcasts(c):
    out = []
    for raw in sent(c):
        m = json.loads(raw)
        if m.get('event') == 'broadcast':
            out.append(m)
    return out


def feed(c, payload, event='broadcast'):
    msg = {'topic': 'realtime:room:test', 'event': event, 'payload': payload}
    js(c, "CoupleBoardApp._debug.realtime.raw(%s)" % json.dumps(json.dumps(msg, ensure_ascii=False)))


def rt_join_msg(c):
    return json.loads(js(c, "__WS__[0].sent[0]"))


def open_ws(c, i=0):
    js(c, "__WS__[%d].readyState = 1; __WS__[%d].onopen();" % (i, i))


def reply_ok(c):
    join = rt_join_msg(c)
    body = {'topic': join['topic'], 'event': 'phx_reply', 'payload': {'status': 'ok', 'response': {}},
            'ref': join['ref'], 'join_ref': join['ref']}
    js(c, "__WS__[0].onmessage({ data: %s });" % json.dumps(json.dumps(body, ensure_ascii=False)))
    return join


def fire_timer(c, ms):
    return js(c, "(function(){ for (var i = __TIMERS__.length - 1; i >= 0; i--) { var t = __TIMERS__[i];"
                 " if (t.ms === %d && !t.canceled && !t.fired) { t.fired = true; t.fn(); return true; } }"
                 " return false; })()" % ms)


# 1) 해시(직접 구현한 SHA-256) — 알려진 값과 맞는지
H = "CoupleBoardApp._debug.realtime.hash"
rec('v1.8.23 해시: SHA-256("abc")', js(c, H + "('abc')") ==
    'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad', js(c, H + "('abc')"))
rec('v1.8.23 해시: SHA-256("")', js(c, H + "('')") ==
    'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855')
rec('v1.8.23 해시: SHA-256(56자, 블록 경계)', js(c, H + "('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq')") ==
    '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1')
rec('v1.8.23 해시: 같은 방 코드는 언제나 같은 값', js(c, H + "('rt-test-room')") == js(c, H + "('rt-test-room')"))

# 2) 채널 이름·토픽 — 방 코드 평문이 드러나지 않는다
c = boot_rt()
rt_configure(c)
chan = js(c, "CoupleBoardApp._debug.realtime.channel()")
rec('v1.8.23 채널: room: + 해시 앞 16자', chan == 'room:' + js(c, H + "('rt-test-room')")[:16], chan)
rec('v1.8.23 채널: 방 코드 평문 없음', 'rt-test-room' not in chan, chan)
rec('v1.8.23 토픽: realtime: 접두어', js(c, "CoupleBoardApp._debug.realtime.topic()") == 'realtime:' + chan)
js(c, "CoupleBoardApp._debug.cfg().supa.room = 'rt-test-room-2'")
rec('v1.8.23 채널: 방 코드가 다르면 다른 채널', js(c, "CoupleBoardApp._debug.realtime.channel()") != chan)
js(c, "CoupleBoardApp._debug.cfg().supa.room = 'rt-test-room'")

# 3) 주소
url = js(c, "CoupleBoardApp._debug.realtime.url()")
rec('v1.8.23 주소: wss:// + realtime 경로', url.startswith('wss://demo.supabase.co/realtime/v1/websocket?apikey='), url)
rec('v1.8.23 주소: vsn=1.0.0', url.endswith('&vsn=1.0.0'), url)

# 4) 붙기 전에는 예전 5초 폴링 그대로
rec('v1.8.23 시작 전: 상태 off', js(c, "CoupleBoardApp._debug.realtime.state()") == 'off')
rec('v1.8.23 시작 전: 주기 5초', js(c, "CoupleBoardApp._debug.realtime.pollMs()") == 5000)
rec('v1.8.23 기준 주기 상수 5초', js(c, "CoupleBoardApp._debug.realtime.basePollMs()") == 5000)

# 5) 연결: 소켓을 열고 phx_join을 보낸다
rec('v1.8.23 start()가 소켓을 연다', js(c, "CoupleBoardApp._debug.realtime.start()") is True)
rec('v1.8.23 소켓 1개', js(c, "__WS__.length") == 1)
rec('v1.8.23 소켓 주소', js(c, "__WS__[0].url") == url)
rec('v1.8.23 붙는 중: connecting', js(c, "CoupleBoardApp._debug.realtime.state()") == 'connecting')
rec('v1.8.23 붙는 중: 아직 5초', js(c, "CoupleBoardApp._debug.realtime.pollMs()") == 5000)
rec('v1.8.23 붙는 중: 아직 아무것도 안 보냄', len(sent(c)) == 0)

open_ws(c)
join = rt_join_msg(c)
rec('v1.8.23 join: phx_join', join.get('event') == 'phx_join', join)
rec('v1.8.23 join: 토픽 realtime:room:<해시>', join.get('topic') == 'realtime:' + chan, join.get('topic'))
rec('v1.8.23 join: broadcast.self=false', join['payload']['config']['broadcast']['self'] is False)
rec('v1.8.23 join: broadcast.ack=false', join['payload']['config']['broadcast']['ack'] is False)
rec('v1.8.23 join: 공개 채널(private=false)', join['payload']['config']['private'] is False)
rec('v1.8.24 join: presence 켬(접속 중 표시)', join['payload']['config']['presence']['enabled'] is True)
rec('v1.8.23 join: ref = join_ref', join['ref'] == join['join_ref'] and join['ref'])
rec('v1.8.23 join: reply 전에는 아직 connecting', js(c, "CoupleBoardApp._debug.realtime.state()") == 'connecting')

# 6) phx_reply(ok) → 연결됨 · 폴링 30초
reply_ok(c)
rec('v1.8.23 reply ok → joined', js(c, "CoupleBoardApp._debug.realtime.state()") == 'joined')
rec('v1.8.23 붙으면 주기 30초', js(c, "CoupleBoardApp._debug.realtime.pollMs()") == 30000)
rec('v1.8.23 안전망 주기 상수 30초', js(c, "CoupleBoardApp._debug.realtime.safeMs()") == 30000)

# 7) heartbeat(25초 주기, phoenix 토픽)
js(c, "CoupleBoardApp._debug.realtime.beat()")
beat = json.loads(js(c, "__WS__[0].sent[__WS__[0].sent.length-1]"))
rec('v1.8.23 heartbeat: phoenix 토픽', beat.get('topic') == 'phoenix' and beat.get('event') == 'heartbeat', beat)
rec('v1.8.23 heartbeat 주기 25초', js(c, "CoupleBoardApp._debug.realtime.timing().heartbeat") == 25000)

# 8) 저장이 성공하면 sync 브로드캐스트(내용 없이 user·at만)
js(c, "__WS__[0].sent = []; __BOARD__ = '[]'; __FETCH__ = [];")
run(c, "CoupleBoardApp._debug.sync.now({ silent: true, force: true })")
up = [x for x in json.loads(js(c, "JSON.stringify(__FETCH__)")) if 'dory_upsert_board' in x['url']]
bc = broadcasts(c)
rec('v1.8.23 저장 성공: upsert 1회', len(up) == 1, up)
rec('v1.8.23 저장 성공: sync 브로드캐스트 1개', len(bc) == 1, bc)
if bc:
    m = bc[0]
    rec('v1.8.23 sync: 토픽·이벤트', m['topic'] == 'realtime:' + chan and m['event'] == 'broadcast', m)
    rec('v1.8.23 sync: type=broadcast, event=sync', m['payload']['type'] == 'broadcast' and m['payload']['event'] == 'sync')
    rec('v1.8.23 sync: join_ref 유지', m.get('join_ref') == join['ref'], m.get('join_ref'))
    rec('v1.8.23 sync: 보낸 사람 = 내 이름', m['payload']['payload'].get('user') == '모고도리')
    _sp = m['payload']['payload']
    rec('v1.8.23 sync: user·at 포함(힌트만 더)', 'user' in _sp and 'at' in _sp and sorted(_sp.keys()) == ['at', 'changed', 'noteCount', 'notesAt', 'readOnly', 'stamp', 'user', 'ver'], sorted(_sp.keys()))
    # v1.8.32: '무엇이 바뀌었는지' 힌트만 더 실린다(보드 내용·쪽지 본문은 여전히 없음)
    rec('v1.8.32 sync: 힌트는 메타뿐(보드 내용 아님)',
        all(k in ('at', 'user', 'changed', 'notesAt', 'noteCount', 'stamp', 'readOnly', 'ver') for k in _sp.keys()), _sp)
    rec('v1.8.23 sync: 보드 내용 없음', 'item' not in json.dumps(m['payload']) and '"data"' not in json.dumps(m['payload']),
        m['payload'])
else:
    for _n in ['v1.8.23 sync: 토픽·이벤트', 'v1.8.23 sync: type=broadcast, event=sync', 'v1.8.23 sync: join_ref 유지',
               'v1.8.23 sync: 보낸 사람 = 내 이름', 'v1.8.23 sync: user·at 포함(힌트만 더)', 'v1.8.32 sync: 힌트는 메타뿐(보드 내용 아님)', 'v1.8.23 sync: 보드 내용 없음']:
        rec(_n, False, '브로드캐스트 없음')

# 9) 상대의 sync를 받으면 5초를 기다리지 않고 바로 내려받는다
js(c, "__WS__[0].sent = []; __FETCH__ = []; __BOARD__ = '[{\"updated_at\":\"2026-12-01T02:00:00.000+00:00\",\"data\":{}}]';")
rec('v1.8.23 sync 수신 처리', js(c, "CoupleBoardApp._debug.realtime.raw(%s)" % json.dumps(json.dumps(
    {'topic': 't', 'event': 'broadcast', 'payload': {'type': 'broadcast', 'event': 'sync', 'payload': {'user': '도리', 'at': 1}}},
    ensure_ascii=False))) is True)
drain(c)
gets = [x for x in json.loads(js(c, "JSON.stringify(__FETCH__)")) if 'dory_get_board' in x['url']]
rec('v1.8.23 sync 수신: 바로 전체 확인 1회', len(gets) == 1 and 'dory_get_board_stamp' not in gets[0]['url'], gets)
rec('v1.8.23 sync 수신: 바뀐 것이 없으면 되쏘지 않음', len([x for x in json.loads(js(c, "JSON.stringify(__FETCH__)")) if 'upsert' in x['url']]) == 0)
rec('v1.8.23 sync 수신: 내 쪽지 화면은 그대로', js(c, "CoupleBoardApp._debug.realtime.peer.on()") is False)

# 9-1) event 이름이 board_updated여도 같은 뜻으로 받는다
js(c, "__FETCH__ = [];")
feed(c, {'type': 'broadcast', 'event': 'board_updated', 'payload': {'user': '도리', 'at': 2}})
drain(c)
rec('v1.8.23 board_updated 수신: 즉시 동기화', len([x for x in json.loads(js(c, "JSON.stringify(__FETCH__)")) if 'dory_get_board' in x['url']]) == 1)

# 9-2) 내 이름의 신호는 무시(다른 기기에서 나에게 돌아온 것)
js(c, "__FETCH__ = [];")
feed(c, {'type': 'broadcast', 'event': 'sync', 'payload': {'user': '모고도리', 'at': 3}})
drain(c)
rec('v1.8.23 내 신호(sync): 무시', json.loads(js(c, "JSON.stringify(__FETCH__)")) == [])

# 10) 내가 보내는 '입력 중' — 1.2초 스로틀 · 3초 유휴 · 비우면 즉시 끔
js(c, "__WS__[0].sent = []; document.getElementById('noteText').value = '안녕';")
run(c, "CoupleBoardApp._debug.realtime.typing.input()")
bc = broadcasts(c)
rec('v1.8.23 typing:true 전송', len(bc) == 1 and bc[0]['payload']['payload'] == {'user': '모고도리', 'typing': True}, bc)
rec('v1.8.23 typing: 내 이름·typing만', bc and sorted(bc[0]['payload']['payload'].keys()) == ['typing', 'user'])
rec('v1.8.23 typing: 스로틀 상수 1.2초', js(c, "CoupleBoardApp._debug.realtime.timing().throttle") == 1200)
rec('v1.8.23 typing: 유휴 3초', js(c, "CoupleBoardApp._debug.realtime.timing().idle") == 3000)
rec('v1.8.23 typing: 보냄 표시', js(c, "CoupleBoardApp._debug.realtime.typing.on()") is True)
rec('v1.8.23 typing: 유휴 타이머 걸림', js(c, "CoupleBoardApp._debug.realtime.typing.pending()") is True)
run(c, "CoupleBoardApp._debug.realtime.typing.input()")
rec('v1.8.23 typing: 1.2초 안의 되풀이는 안 보냄', len(broadcasts(c)) == 1, len(broadcasts(c)))
time.sleep(1.25)
run(c, "CoupleBoardApp._debug.realtime.typing.input()")
rec('v1.8.23 typing: 1.2초가 지나면 다시 보냄', len(broadcasts(c)) == 2, len(broadcasts(c)))
js(c, "__WS__[0].sent = [];")
rec('v1.8.23 typing: 3초 조용하면 끄는 타이머 실행', fire_timer(c, 3000) is True)
bc = broadcasts(c)
rec('v1.8.23 typing: 유휴 뒤 typing:false', len(bc) == 1 and bc[0]['payload']['payload'].get('typing') is False, bc)
rec('v1.8.23 typing: 끄면 표시 해제', js(c, "CoupleBoardApp._debug.realtime.typing.on()") is False)
js(c, "document.getElementById('noteText').value = '안녕';")
run(c, "CoupleBoardApp._debug.realtime.typing.input()")
js(c, "__WS__[0].sent = []; document.getElementById('noteText').value = '';")
run(c, "CoupleBoardApp._debug.realtime.typing.input()")
bc = broadcasts(c)
rec('v1.8.23 typing: 칸을 비우면 바로 typing:false', len(bc) == 1 and bc[0]['payload']['payload'].get('typing') is False, bc)
js(c, "document.getElementById('noteText').value = '안녕';")
run(c, "CoupleBoardApp._debug.realtime.typing.input()")
js(c, "__WS__[0].sent = [];")
js(c, "document.getElementById('noteText').dispatchEvent({ type: 'blur' });")
drain(c)
bc = broadcasts(c)
rec('v1.8.23 typing: 입력칸을 떠나면(blur) typing:false', len(bc) == 1 and bc[0]['payload']['payload'].get('typing') is False, bc)
rec('v1.8.23 typing: 끈 뒤에는 또 보내지 않음', js(c, "CoupleBoardApp._debug.realtime.typing.send(false)") is False)

# 11) 상대의 '입력 중' → 맨 끝에 이름 + 점 세 개 말풍선
js(c, "CoupleBoardApp._debug.setTab('notes')")
js(c, "__WS__[0].sent = [];")
feed(c, {'type': 'broadcast', 'event': 'typing', 'payload': {'user': '도리', 'typing': True}})
rec('v1.8.23 상대 typing: 표시 켜짐', js(c, "CoupleBoardApp._debug.realtime.peer.on()") is True)
rec('v1.8.23 상대 typing: 이름', js(c, "CoupleBoardApp._debug.realtime.peer.user()") == '도리')
rec('v1.8.23 상대 typing: 이름 줄', js(c, "CoupleBoardApp._debug.realtime.peer.who()") == '도리',
    js(c, "CoupleBoardApp._debug.realtime.peer.who()"))
rec('v1.8.23 상대 typing: 점 3개', js(c, "CoupleBoardApp._debug.realtime.peer.dots()") == 3)
rec('v1.8.23 상대 typing: 점 문자(•)', js(c, "CoupleBoardApp._debug.realtime.peer.text()").count('•') == 3,
    js(c, "CoupleBoardApp._debug.realtime.peer.text()"))
rec('v1.8.23 상대 typing: 목록 맨 끝', js(c, "CoupleBoardApp._debug.realtime.peer.isLast()") is True)
rec('v1.8.23 상대 typing: 상대 말풍선 모양(theirs)', js(c,
    "document.getElementById('noteList').querySelector('.msg.typing').className") == 'msg theirs typing',
    js(c, "document.getElementById('noteList').querySelector('.msg.typing').className"))
rec('v1.8.23 상대 typing: 3.5초 유지 타이머', js(c, "CoupleBoardApp._debug.realtime.peer.showMs()") == 3500)
rec('v1.8.23 상대 typing: 내 쪽지는 안 보냄', broadcasts(c) == [])

# 11-1) 3.5초가 지나면 스스로 사라진다
rec('v1.8.23 상대 typing: 3.5초 타이머 실행', fire_timer(c, 3500) is True)
rec('v1.8.23 상대 typing: 3.5초 뒤 사라짐', js(c, "CoupleBoardApp._debug.realtime.peer.on()") is False)
rec('v1.8.23 상대 typing: 말풍선도 지움', js(c, "CoupleBoardApp._debug.realtime.peer.dots()") == 0)

# 11-2) 상대가 typing:false를 보내면 바로 사라진다
feed(c, {'type': 'broadcast', 'event': 'typing', 'payload': {'user': '도리', 'typing': True}})
rec('v1.8.23 상대 typing: 다시 뜸', js(c, "CoupleBoardApp._debug.realtime.peer.on()") is True)
feed(c, {'type': 'broadcast', 'event': 'typing', 'payload': {'user': '도리', 'typing': False}})
# v1.9.10: '입력 그침'은 0.8초 기다렸다 접는다(잠깐 멈췄다 다시 쓰면 떴다 꺼졌다 하지 않게)
rec('v1.9.10 상대 typing:false → 0.8초 동안은 그대로', js(c, "CoupleBoardApp._debug.realtime.peer.on()") is True)
feed(c, {'type': 'broadcast', 'event': 'typing', 'payload': {'user': '도리', 'typing': True}})
rec('v1.9.10 그사이 다시 입력 중 → 말풍선 하나 그대로', js(c, "CoupleBoardApp._debug.realtime.peer.dots()") == 3 and
    js(c, "document.getElementById('noteList').querySelectorAll('.msg.typing').length") == 1)
feed(c, {'type': 'broadcast', 'event': 'typing', 'payload': {'user': '도리', 'typing': False}})
rec('v1.9.10 0.8초 타이머 실행', fire_timer(c, 800) is True)
rec('v1.8.23 상대 typing:false → 사라짐', js(c, "CoupleBoardApp._debug.realtime.peer.on()") is False)
rec('v1.8.23 상대 typing:false → 말풍선 지움', js(c, "CoupleBoardApp._debug.realtime.peer.dots()") == 0)

# 11-3) 상대의 새 쪽지가 도착하면 사라진다
feed(c, {'type': 'broadcast', 'event': 'typing', 'payload': {'user': '도리', 'typing': True}})
rec('v1.8.23 상대 typing: 새 쪽지 전 표시', js(c, "CoupleBoardApp._debug.realtime.peer.on()") is True)
js(c, "CoupleBoardApp._debug.setBoard({ notes: [{ id: 'n1', author: '도리', text: '안녕', createdAt: 1000, updatedAt: 1000 }] })")
rec('v1.8.23 상대 typing: 새 쪽지 도착 → 사라짐', js(c, "CoupleBoardApp._debug.realtime.peer.on()") is False)
rec('v1.8.23 상대 typing: 새 쪽지 뒤 말풍선 없음', js(c, "CoupleBoardApp._debug.realtime.peer.dots()") == 0)
rec('v1.8.23 상대 typing: 새 쪽지는 그대로 보임', js(c, "document.getElementById('noteList').textContent").find('안녕') >= 0)

# 11-4) 내 이름·모르는 이름의 typing은 무시
feed(c, {'type': 'broadcast', 'event': 'typing', 'payload': {'user': '모고도리', 'typing': True}})
rec('v1.8.23 상대 typing: 내 이름은 무시', js(c, "CoupleBoardApp._debug.realtime.peer.on()") is False)
feed(c, {'type': 'broadcast', 'event': 'typing', 'payload': {'user': '아무개', 'typing': True}})
rec('v1.8.23 상대 typing: 모르는 이름은 무시', js(c, "CoupleBoardApp._debug.realtime.peer.on()") is False)
feed(c, {'type': 'broadcast', 'event': 'typing', 'payload': {}})
rec('v1.8.23 상대 typing: 빈 신호는 무시', js(c, "CoupleBoardApp._debug.realtime.peer.on()") is False)

# 12) 끊기면 5초 폴백 + 재연결 예약
js(c, "CoupleBoardApp._debug.realtime.peer.hide(); __WS__[0].readyState = 3; __WS__[0].onclose();")
rec('v1.8.23 끊김: 상태 off', js(c, "CoupleBoardApp._debug.realtime.state()") == 'off')
rec('v1.8.23 끊김: 주기 5초로 폴백', js(c, "CoupleBoardApp._debug.realtime.pollMs()") == 5000)
rec('v1.8.23 끊김: 재연결 예약', js(c, "CoupleBoardApp._debug.realtime.retry().timer") is True)
rec('v1.8.23 끊김: 재시도 횟수 1', js(c, "CoupleBoardApp._debug.realtime.retry().n") == 1)
js(c, "CoupleBoardApp._debug.realtime.start()")
rec('v1.8.23 끊긴 뒤 다시 붙기', js(c, "__WS__.length") == 2)

# 13) 입장이 거절되면(phx_reply error) 조용히 끊고 재연결
open_ws(c, 1)
reply = json.loads(js(c, "__WS__[1].sent[0]"))
js(c, "__WS__[1].onmessage({ data: %s });" % json.dumps(json.dumps(
    {'topic': reply['topic'], 'event': 'phx_reply', 'payload': {'status': 'error', 'response': {'reason': 'unauthorized'}},
     'ref': reply['ref'], 'join_ref': reply['ref']}, ensure_ascii=False)))
rec('v1.8.23 입장 거절: joined 아님', js(c, "CoupleBoardApp._debug.realtime.state()") == 'off')
rec('v1.8.23 입장 거절: 소켓 닫음', js(c, "__WS__[1].closed") is True)
rec('v1.8.23 입장 거절: 이유 기록', js(c, "CoupleBoardApp._debug.realtime.lastError()") == 'join error')

# 14) 화면이 돌아오면 다시 붙는다
js(c, "CoupleBoardApp._debug.realtime.stop(); document.hidden = false; document.visibilityState = 'visible';")
before = js(c, "__WS__.length")
js(c, "document.dispatchEvent({ type: 'visibilitychange' });")
drain(c)
rec('v1.8.23 화면 복귀: 다시 연결 시도', js(c, "__WS__.length") > before, (before, js(c, "__WS__.length")))

# 15) 설정이 없으면(로컬 모드) Realtime도 폴링도 그대로
c2 = boot_rt()
rec('v1.8.23 로컬 모드: start() 무시', js(c2, "CoupleBoardApp._debug.realtime.start()") is False)
rec('v1.8.23 로컬 모드: 소켓 없음', js(c2, "__WS__.length") == 0)
rec('v1.8.23 로컬 모드: 주기 5초', js(c2, "CoupleBoardApp._debug.realtime.pollMs()") == 5000)

# 16) 처음부터 설정이 있으면 앱이 스스로 붙고, 붙은 뒤 폴링 타이머가 30초로 바뀐다
PRE = ("try { localStorage.setItem('couple-board:config:v1', JSON.stringify({ userManual: false, lastSyncAt: 0,"
       " supa: { url: 'https://demo.supabase.co', key: 'anon-key-for-tests-1234567890', room: 'rt-test-room' } })); } catch (e) {}")
c3 = boot_rt(PRE)
rec('v1.8.23 시작: 앱이 스스로 연결', js(c3, "__WS__.length") == 1, js(c3, "__WS__.length"))
rec('v1.8.23 시작: 폴링 5초로 시작', js(c3, "CoupleBoardApp._debug.realtime.pollTimerMs()") == 5000,
    js(c3, "CoupleBoardApp._debug.realtime.pollTimerMs()"))
open_ws(c3)
reply_ok(c3)
rec('v1.8.23 붙은 뒤: 폴링 타이머 30초', js(c3, "CoupleBoardApp._debug.realtime.pollTimerMs()") == 30000,
    js(c3, "CoupleBoardApp._debug.realtime.pollTimerMs()"))
rec('v1.8.23 붙은 뒤: 5초 타이머는 멈춤',
    js(c3, "(function(){ var a=0,b=0; for (var i=0;i<__INTS__.length;i++){ var t=__INTS__[i]; if (t.canceled) continue;"
           " if (t.ms===5000) a++; if (t.ms===30000) b++; } return a + '/' + b; })()") == '0/1',
    js(c3, "(function(){ var a=0,b=0; for (var i=0;i<__INTS__.length;i++){ var t=__INTS__[i]; if (t.canceled) continue;"
           " if (t.ms===5000) a++; if (t.ms===30000) b++; } return a + '/' + b; })()"))
rec('v1.8.23 끊기면 폴링 타이머 5초로 복귀',
    (js(c3, "__WS__[0].readyState = 3; __WS__[0].onclose(); CoupleBoardApp._debug.realtime.pollTimerMs()")) == 5000,
    js(c3, "CoupleBoardApp._debug.realtime.pollTimerMs()"))


# 16-2) v1.8.29: 채팅·반응은 DB 왕복 없이 WebSocket으로 바로 보낸다/받는다
c4 = boot_rt(PRE)
open_ws(c4)
reply_ok(c4)
rec('v1.8.29 시작: Realtime 붙음', js(c4, "CoupleBoardApp._debug.realtime.state()") == 'joined',
    js(c4, "CoupleBoardApp._debug.realtime.state()"))
js(c4, "document.querySelector('[data-tab=\"notes\"]').click()")
js(c4, "CoupleBoardApp._debug.setBoard({ notes: [] })")
js(c4, "document.getElementById('noteText').value = '바로 가는 채팅'")
js(c4, "document.getElementById('noteForm').dispatchEvent({ type: 'submit' });")
drain(c4)
_bc = [m for m in broadcasts(c4) if (m.get('payload') or {}).get('event') == 'note']
rec('v1.8.29 송신: 글만 있는 채팅은 submitNote에서 바로 보냄', len(_bc) >= 1,
    js(c4, "JSON.stringify(__WS__[0].sent.slice(-3))"))
rec('v1.8.29 송신: 보낸 사람 이름을 실음', bool(_bc) and _bc[-1]['payload']['payload'].get('user') == '모고도리',
    _bc[-1]['payload']['payload'] if _bc else '')
rec('v1.8.29 송신: 쪽지를 그대로 실음',
    bool(_bc) and _bc[-1]['payload']['payload'].get('item', {}).get('text') == '바로 가는 채팅',
    _bc[-1]['payload']['payload'] if _bc else '')
rec('v1.8.29 송신: data: 사진이 남은 쪽지는 아직 안 보냄',
    js(c4, "CoupleBoardApp._debug.realtime.sendNote({ id: 'pd1', author: '모고도리', text: '사진',"
           " photo: 'data:image/jpeg;base64,AAAA', createdAt: 1, updatedAt: 1 })") is False)
rec('v1.8.29 송신: data: 사진인지 판단',
    js(c4, "CoupleBoardApp._debug.realtime.pendingPhoto({ photo: 'data:image/jpeg;base64,AAAA' })") is True)
rec('v1.8.29 송신: Storage 주소 사진은 바로 보냄',
    js(c4, "CoupleBoardApp._debug.realtime.sendNote({ id: 'pd2', author: '모고도리', text: '사진',"
           " photos: ['https://demo.supabase.co/storage/v1/object/public/board-photos/abc123/pic.jpg'],"
           " createdAt: 1, updatedAt: 1 })") is True)

# 받기: 서버에서 다시 받지 않고 바로 목록에 붙는다
T29 = 1700000000000
js(c4, "CoupleBoardApp._debug.setBoard({ notes: [] })")
feed(c4, {'type': 'broadcast', 'event': 'note', 'payload':
          {'user': '도리', 'item': {'id': 'rt-note-1', 'author': '도리', 'text': '도착!', 'createdAt': T29, 'updatedAt': T29}}})
rec('v1.8.29 수신: 보드에 바로 들어옴', js(c4, "CoupleBoardApp._debug.board().notes.length") == 1,
    js(c4, "JSON.stringify(CoupleBoardApp._debug.board().notes)"))
rec('v1.8.29 수신: 화면에 바로 보임', '도착!' in js(c4, "document.getElementById('noteList').textContent"),
    js(c4, "document.getElementById('noteList').textContent"))
# v1.8.32: 받은 쪽지는 화면을 먼저 그리고 저장은 다음 차례로 미룬다(그 프레임을 막지 않게)
rec('v1.8.32 수신: 저장을 다음 차례로 미룸', js(c4, "CoupleBoardApp._debug.save.queued()") is True)
js(c4, "CoupleBoardApp._debug.save.flush()")
rec('v1.8.32 수신: 미룬 저장을 마치면 폰에 남음', js(c4, "CoupleBoardApp._debug.save.queued()") is False)
rec('v1.8.29 수신: 폰에도 저장', 'rt-note-1' in (js(c4, "localStorage.getItem('couple-board:data:v1')") or ''),
    js(c4, "localStorage.getItem('couple-board:data:v1')"))
rec('v1.8.29 수신: 같은 쪽지를 또 받으면 무시(중복 방지)',
    js(c4, "CoupleBoardApp._debug.realtime.peerNote({ user: '도리', item: { id: 'rt-note-1',"
           " author: '도리', text: '도착!', createdAt: %d, updatedAt: %d } })" % (T29, T29)) is False)
rec('v1.8.29 수신: 중복 뒤에도 한 건', js(c4, "CoupleBoardApp._debug.board().notes.length") == 1)
rec('v1.8.29 수신: 옛 updatedAt은 무시',
    js(c4, "CoupleBoardApp._debug.realtime.peerNote({ user: '도리', item: { id: 'rt-note-1',"
           " author: '도리', text: '옛 글', createdAt: %d, updatedAt: %d } })" % (T29, T29 - 1000)) is False)
rec('v1.8.29 수신: 옛 글은 덮어쓰지 않음',
    js(c4, "CoupleBoardApp._debug.board().notes[0].text") == '도착!')
rec('v1.8.29 수신: 더 새 updatedAt은 반영',
    js(c4, "CoupleBoardApp._debug.realtime.peerNote({ user: '도리', item: { id: 'rt-note-1',"
           " author: '도리', text: '고친 글', createdAt: %d, updatedAt: %d } })" % (T29, T29 + 1000)) is True)
rec('v1.8.29 수신: 고친 글이 화면에', js(c4, "CoupleBoardApp._debug.board().notes[0].text") == '고친 글')
rec('v1.8.29 수신: 내 이름의 신호는 무시',
    js(c4, "CoupleBoardApp._debug.realtime.peerNote({ user: '모고도리', item: { id: 'rt-note-9',"
           " author: '모고도리', text: '내 것', createdAt: %d, updatedAt: %d } })" % (T29, T29)) is False)
rec('v1.8.29 수신: 내 쪽지는 안 들어옴', js(c4, "CoupleBoardApp._debug.board().notes.length") == 1)
rec('v1.8.29 수신: id·createdAt·updatedAt 없는 쪽지는 버림',
    js(c4, "CoupleBoardApp._debug.realtime.peerNote({ user: '도리', item: { id: 'rt-note-x', text: '빈 값' } })") is False)
rec('v1.8.29 수신: 글도 사진도 없는 쪽지는 버림',
    js(c4, "CoupleBoardApp._debug.realtime.peerNote({ user: '도리', item: { id: 'rt-note-y', text: '  ',"
           " createdAt: %d, updatedAt: %d } })" % (T29, T29)) is False)
feed(c4, {'type': 'broadcast', 'event': 'typing', 'payload': {'user': '도리', 'typing': True}})
rec('v1.8.29 수신: 받기 전 상대 입력 중 표시', js(c4, "CoupleBoardApp._debug.realtime.peer.on()") is True)
feed(c4, {'type': 'broadcast', 'event': 'note', 'payload':
          {'user': '도리', 'item': {'id': 'rt-note-2', 'author': '도리', 'text': '두 번째', 'createdAt': T29 + 2000, 'updatedAt': T29 + 2000}}})
rec('v1.8.29 수신: 쪽지가 오면 \'...\' 말풍선을 지움',
    js(c4, "CoupleBoardApp._debug.realtime.peer.on()") is False)
rec('v1.8.29 수신: 두 건 모두 남음', js(c4, "CoupleBoardApp._debug.board().notes.length") == 2)

# 반응: 상대가 누른 이모지가 그 쪽지에 바로 붙는다
feed(c4, {'type': 'broadcast', 'event': 'react', 'payload':
          {'user': '도리', 'id': 'rt-note-1', 'reactions': {'도리': {'e': '❤️', 't': T29 + 2000}}, 'updatedAt': T29 + 2000}})
rec('v1.8.29 반응: 상대 반응이 바로 붙음',
    js(c4, "CoupleBoardApp._debug.note.reactionOf('rt-note-1', '도리')") == '❤️',
    js(c4, "CoupleBoardApp._debug.note.reactionOf('rt-note-1', '도리')"))
rec('v1.8.29 반응: 화면에도 칩', '❤️' in js(c4, "document.getElementById('noteList').textContent"),
    js(c4, "document.getElementById('noteList').textContent"))
BEFORE_RX = [m for m in broadcasts(c4) if (m.get('payload') or {}).get('event') == 'react']
js(c4, "CoupleBoardApp._debug.note.react('rt-note-1', '👍')")
drain(c4)
AFTER_RX = [m for m in broadcasts(c4) if (m.get('payload') or {}).get('event') == 'react']
rec('v1.8.29 반응: 누르면 바로 react 브로드캐스트', len(AFTER_RX) == len(BEFORE_RX) + 1,
    (len(BEFORE_RX), len(AFTER_RX)))
rec('v1.8.29 반응: 보낸 반응에 id·updatedAt',
    bool(AFTER_RX) and AFTER_RX[-1]['payload']['payload'].get('id') == 'rt-note-1'
    and isinstance(AFTER_RX[-1]['payload']['payload'].get('updatedAt'), int),
    AFTER_RX[-1]['payload']['payload'] if AFTER_RX else '')
NOW29 = js(c4, "Date.now()")
feed(c4, {'type': 'broadcast', 'event': 'react', 'payload':
          {'user': '도리', 'id': 'rt-note-1', 'reactions': {'도리': {'e': '😂', 't': NOW29 + 5000}}, 'updatedAt': NOW29 + 5000}})
rec('v1.8.29 반응: 두 사람 반응이 함께 남음',
    js(c4, "CoupleBoardApp._debug.note.reactionOf('rt-note-1', '도리')") == '😂'
    and js(c4, "CoupleBoardApp._debug.note.reactionOf('rt-note-1', '모고도리')") == '👍',
    js(c4, "JSON.stringify(CoupleBoardApp._debug.note.reactions('rt-note-1'))"))
rec('v1.8.29 반응: 옛 반응은 무시',
    js(c4, "CoupleBoardApp._debug.realtime.peerReact({ user: '도리', id: 'rt-note-1',"
           " reactions: { '도리': { e: '😢', t: 1 } }, updatedAt: 1 })") is False)
rec('v1.8.29 반응: 내 이름의 반응은 무시',
    js(c4, "CoupleBoardApp._debug.realtime.peerReact({ user: '모고도리', id: 'rt-note-1',"
           " reactions: { '모고도리': { e: '❤️', t: %d } }, updatedAt: %d })" % (NOW29 + 9000, NOW29 + 9000)) is False)
rec('v1.8.29 반응: 모르는 이모지는 반영 안 함',
    js(c4, "CoupleBoardApp._debug.realtime.peerReact({ user: '도리', id: 'rt-note-1',"
           " reactions: { '도리': { e: '🐱', t: %d } }, updatedAt: %d })" % (NOW29 + 9000, NOW29 + 9000)) is not None)
rec('v1.8.29 반응: 반응은 그대로',
    js(c4, "CoupleBoardApp._debug.note.reactionOf('rt-note-1', '도리')") == '😂')

# v1.9.48: 지운 채팅은 늦게 온 반응·쪽지로 되살아나지 않는다(상대가 지우면 내 늦은 반응보다 지움이 남는다)
js(c4, "CoupleBoardApp._debug.realtime.peerNote({ user: '도리', item: { id: 'del48', author: '도리', text: '지울 말', createdAt: %d, updatedAt: %d } })" % (NOW29, NOW29))
js(c4, "CoupleBoardApp._debug.realtime.peerNote({ user: '도리', item: { id: 'del48', author: '도리', text: '지울 말', createdAt: %d, updatedAt: %d, deleted: true } })" % (NOW29, NOW29 + 1000))
_del48 = "JSON.stringify(CoupleBoardApp._debug.board().notes.filter(function (x) { return x.id === 'del48'; }).map(function (x) { return [!!x.deleted, x.updatedAt - %d]; }))" % NOW29
rec('v1.9.48 지움: 상대가 지우면 지워짐', js(c4, _del48) == '[[true,1000]]', js(c4, _del48))
rec('v1.9.48 지움: 늦은 반응은 받지 않음', js(c4, "CoupleBoardApp._debug.realtime.peerReact({ user: '도리', id: 'del48', reactions: { '도리': { e: '❤️', t: %d } }, updatedAt: %d })" % (NOW29 + 5000, NOW29 + 5000)) is False)
rec('v1.9.48 지움: 늦은 쪽지 신호로도 안 되살아남', js(c4, "CoupleBoardApp._debug.realtime.peerNote({ user: '도리', item: { id: 'del48', author: '도리', text: '고친 말', createdAt: %d, updatedAt: %d } })" % (NOW29, NOW29 + 6000)) is False
    and js(c4, _del48) == '[[true,1000]]', js(c4, _del48))

# 17) v1.8.26: 반응 고르개 — 같은 줄(.msg·.msg-react)의 가로 빈 공간을 누르면 닫힌다
NOTES26 = {'couple-board:data:v1': json.dumps({'shopping': [], 'plans': [], 'anniversaries': [],
           'notes': [{'id': 'w1', 'author': '도리', 'text': '첫 쪽지', 'createdAt': 2000, 'updatedAt': 2000},
                     {'id': 'w2', 'author': '모고도리', 'text': '둘째 쪽지', 'createdAt': 1000, 'updatedAt': 1000}]},
           ensure_ascii=False),
           'couple-board:tab:v1': 'notes'}
c = boot(dict(NOTES26))
rec('v1.8.26: 쪽지 두 개가 그려짐', js(c, "document.querySelectorAll('#noteList .msg').length") == 2,
    js(c, "document.querySelectorAll('#noteList .msg').length"))
js(c, "CoupleBoardApp._debug.note.openPicker('w1')")
rec('v1.8.26: 고르개 열림', js(c, "CoupleBoardApp._debug.note.pickerOpen()") == 'w1')
rec('v1.8.26: 고르개 이모지 5개', js(c, "document.querySelectorAll('#noteList .msg[data-note-id=\"w1\"] .react-pick').length") == 5)

MSG1 = "document.querySelector('#noteList .msg[data-note-id=\"w1\"]')"
REACT1 = "document.querySelector('#noteList .msg[data-note-id=\"w1\"] .msg-react')"
PICKER1 = "document.querySelector('#noteList .msg[data-note-id=\"w1\"] .react-picker')"
PICK1 = "document.querySelector('#noteList .msg[data-note-id=\"w1\"] .react-pick')"
BUBBLE1 = "document.querySelector('#noteList .msg[data-note-id=\"w1\"] .bubble')"
BUBBLE2 = "document.querySelector('#noteList .msg[data-note-id=\"w2\"] .bubble')"

# 판정(안/밖) — 가로 줄(.msg·.msg-react)은 바깥, 알맹이(.react-picker·.react-pick·그 쪽지 .bubble)는 안
rec('v1.8.26: .msg 가로 빈 공간은 바깥', js(c, f"CoupleBoardApp._debug.note.outside({MSG1})") is True)
rec('v1.8.26: .msg-react 가로 빈 공간은 바깥', js(c, f"CoupleBoardApp._debug.note.outside({REACT1})") is True)
rec('v1.8.26: .react-picker는 안', js(c, f"CoupleBoardApp._debug.note.outside({PICKER1})") is False)
rec('v1.8.26: .react-pick 이모지 버튼은 안', js(c, f"CoupleBoardApp._debug.note.outside({PICK1})") is False)
rec('v1.8.26: 열린 쪽지의 .bubble은 안', js(c, f"CoupleBoardApp._debug.note.outside({BUBBLE1})") is False)
rec('v1.8.26: 다른 쪽지의 .bubble은 바깥', js(c, f"CoupleBoardApp._debug.note.outside({BUBBLE2})") is True)
rec('v1.8.26: 화면 밖(설정 입력칸)은 바깥',
    js(c, "CoupleBoardApp._debug.note.outside(document.getElementById('shopName'))") is True)

# 실제 누름 — .msg 빈 공간 click → 즉시 닫힘
js(c, f"document.dispatchEvent({{ type: 'click', target: {MSG1} }});")
rec('v1.8.26: .msg 빈 공간 click이면 닫힘', js(c, "CoupleBoardApp._debug.note.pickerOpen()") == '')
# .msg-react 빈 공간 pointerdown → 즉시 닫힘
js(c, "CoupleBoardApp._debug.note.openPicker('w1')")
js(c, f"document.dispatchEvent({{ type: 'pointerdown', target: {REACT1} }});")
rec('v1.8.26: .msg-react 빈 공간 pointerdown이면 닫힘', js(c, "CoupleBoardApp._debug.note.pickerOpen()") == '')
# .react-picker 안 click → 그대로 열려 있음
js(c, "CoupleBoardApp._debug.note.openPicker('w1')")
js(c, f"document.dispatchEvent({{ type: 'click', target: {PICKER1} }});")
rec('v1.8.26: 고르개 안 click이면 유지', js(c, "CoupleBoardApp._debug.note.pickerOpen()") == 'w1')
# 열린 쪽지의 말풍선 click(꾹 누른 뒤 손을 뗄 때의 click) → 그대로 열려 있음
js(c, f"document.dispatchEvent({{ type: 'click', target: {BUBBLE1} }});")
rec('v1.8.26: 열린 쪽지 말풍선 click이면 유지', js(c, "CoupleBoardApp._debug.note.pickerOpen()") == 'w1')
# 다른 쪽지의 말풍선 click → 닫힘
js(c, f"document.dispatchEvent({{ type: 'click', target: {BUBBLE2} }});")
rec('v1.8.26: 다른 쪽지 말풍선 click이면 닫힘', js(c, "CoupleBoardApp._debug.note.pickerOpen()") == '')
# 진짜 바깥 누름이 꾹 누르기 click 무시에 먹히지 않는다
js(c, "CoupleBoardApp._debug.note.openPicker('w1')")
rec('v1.8.26: openPicker만으로 열면 click 무시는 꺼져 있음', js(c, "CoupleBoardApp._debug.note.swallow()") is False)
js(c, f"document.dispatchEvent({{ type: 'click', target: {MSG1} }});")
rec('v1.8.26: 그 click이 바로 닫는다', js(c, "CoupleBoardApp._debug.note.pickerOpen()") == '')

# 18) v1.8.27: 상단 헤더 슬림화 — 제목 줄 대신 날짜·날씨, 그 아래 요약 배지
SIBLING27 = ("(function(){var p=document.getElementById('summaryBanner').parentNode,n=[],k;"
             "for(k=0;k<p.childNodes.length;k++){var c=p.childNodes[k];"
             "if(c.tagName&&c.tagName!=='#TEXT')n.push(c);}"
             "var a=n.indexOf(document.querySelector('.brand .sub')),b=n.indexOf(document.getElementById('summaryBanner'));"
             "return a>=0&&b>=0&&a<b;})()")
HDR27 = {'couple-board:data:v1': json.dumps({
    'shopping': [{'id': 's1', 'name': '분리수거', 'done': False, 'createdAt': 1000, 'updatedAt': 1000}],
    'plans': [],
    'anniversaries': [{'id': 'a1', 'title': '우젤귀 도리 생일', 'date': '2027-06-12', 'yearly': False,
                       'createdAt': 1000, 'updatedAt': 1000}],
    'notes': []}, ensure_ascii=False)}
c = boot(dict(HDR27))
rec('v1.8.27: 제목은 화면 낭독기용(h1.sr-only)',
    js(c, "document.querySelector('.brand h1').className") == 'sr-only',
    js(c, "document.querySelector('.brand h1').className"))
rec('v1.8.27: h1 글자는 도리 보드',
    js(c, "document.querySelector('.brand h1').textContent") == '도리 보드',
    js(c, "document.querySelector('.brand h1').textContent"))
rec('v1.8.27: 요약 배지는 .brand 안(아이콘 옆)',
    js(c, "document.querySelector('.brand #summaryBanner') !== null") is True)
rec('v1.8.27: 요약 배지의 부모 칸이 .brand',
    js(c, "document.getElementById('summaryBanner').parentNode.parentNode.className") == 'brand',
    js(c, "document.getElementById('summaryBanner').parentNode.parentNode.className"))
rec('v1.8.27: 날짜·날씨와 요약 배지는 같은 칸',
    js(c, "document.getElementById('summaryBanner').parentNode === document.querySelector('.brand .sub').parentNode") is True)
rec('v1.8.27: 날짜·날씨 줄이 요약 배지보다 위(형제 순서)',
    js(c, SIBLING27) is True, js(c, SIBLING27))
rec('v1.8.27: 아이콘 옆 첫 줄에 날짜·날씨',
    js(c, "document.querySelector('.brand .sub #headerDateWeather') !== null") is True)
rec('v1.8.27: 날짜가 채워짐',
    len(js(c, "document.getElementById('headerDate').textContent")) > 0,
    js(c, "document.getElementById('headerDate').textContent"))
rec('v1.8.27: 할 일·기념일이 있으면 배너 보임',
    js(c, "document.getElementById('summaryBanner').hidden") is False)
rec('v1.9.7: 할 일 배지는 없음',
    js(c, "document.getElementById('sumShopping') === null") is True)
rec('v1.8.27: 기념일 배지 문구',
    '우젤귀 도리 생일' in js(c, "document.getElementById('sumAnn').textContent"),
    js(c, "document.getElementById('sumAnn').textContent"))
rec('v1.8.27: 배지 줄을 눌러도 그 화면으로(aria-label 유지)',
    js(c, "document.getElementById('sumAnn').getAttribute('aria-label')") == '기념일 화면 열기')
rec('v1.8.27: 아이콘은 32px',
    js(c, "document.querySelector('.brand img').getAttribute('width')") == '32',
    js(c, "document.querySelector('.brand img').getAttribute('width')"))
c = boot({})
rec('v1.8.27: 빈 보드면 배너 숨김',
    js(c, "document.getElementById('summaryBanner').hidden") is True)
rec('v1.8.27: 빈 보드에서도 날짜 줄은 그대로',
    len(js(c, "document.getElementById('headerDate').textContent")) > 0)
rec('v1.8.27: 배지가 숨겨져도 날짜·날씨와 아이콘은 같은 칸',
    js(c, "document.querySelector('.brand .sub') !== null") is True)

# ---------------------------------------------------------------------------
# v1.8.32: 채팅 지연 최적화 — 증분 렌더 · 저장 미루기 · sync 힌트 · 구독 중복 점검
# ---------------------------------------------------------------------------

def _board32(n=6):
    notes = []
    for i in range(n):
        notes.append({'id': 'i32-%d' % i,
                      'author': '도리' if i % 2 else '모고도리',
                      'text': '지난 채팅 %d' % i,
                      'createdAt': 1000 + i * 10, 'updatedAt': 1000 + i * 10})
    return {'shopping': [], 'plans': [], 'anniversaries': [], 'notes': notes, 'chatRead': {}}


def _ws_last(c):
    return int(js(c, "__WS__.length")) - 1


def _ws_events(c, i, ev):
    out = []
    for raw in json.loads(js(c, "JSON.stringify(__WS__[%d].sent)" % i)):
        m = json.loads(raw)
        if m.get('event') == ev:
            out.append(m)
    return out


c32 = boot_rt()
rt_configure(c32)
js(c32, "CoupleBoardApp._debug.realtime.start()")
open_ws(c32)
reply_ok(c32)
rec('v1.8.32 구독: 처음 붙으면 소켓 1개', js(c32, "__WS__.length") == 1)
rec('v1.8.32 구독: 입장(phx_join) 1회', len(_ws_events(c32, 0, 'phx_join')) == 1)

# 붙은 뒤 다시 start()를 불러도 소켓·구독이 늘지 않는다
js(c32, "CoupleBoardApp._debug.realtime.start(); CoupleBoardApp._debug.realtime.start();")
rec('v1.8.32 구독: 붙은 뒤 start()를 또 불러도 소켓 1개', js(c32, "__WS__.length") == 1)
rec('v1.8.32 구독: start()가 false(이미 붙음)', js(c32, "CoupleBoardApp._debug.realtime.start()") is False)
# 같은 소켓에 onopen이 늦게 한 번 더 와도 두 번 입장하지 않는다
js(c32, "__WS__[0].readyState = 1; __WS__[0].onopen();")
rec('v1.8.32 구독: 늦게 온 onopen에도 phx_join 1회', len(_ws_events(c32, 0, 'phx_join')) == 1,
    len(_ws_events(c32, 0, 'phx_join')))
rec('v1.8.32 구독: 그래도 연결됨(joined) 유지', js(c32, "CoupleBoardApp._debug.realtime.state()") == 'joined')

# 끊기면 재연결 타이머(3초)로 새 소켓 하나만 만든다
js(c32, "__WS__[0].readyState = 3; __WS__[0].onclose();")
rec('v1.8.32 재연결: 끊기면 상태 off·재연결 예약',
    js(c32, "CoupleBoardApp._debug.realtime.state()") == 'off'
    and js(c32, "CoupleBoardApp._debug.realtime.retry().timer") is True)
js(c32, "(function(){ var i, t; for (i = __TIMERS__.length - 1; i >= 0; i--) {"
       " t = __TIMERS__[i]; if (!t.canceled && t.ms === 3000) { t.fn(); return true; } } return false; })()")
rec('v1.8.32 재연결: 끊기면 새 소켓을 하나 만든다', js(c32, "__WS__.length") == 2)
open_ws(c32, 1)
_join2 = json.loads(js(c32, "__WS__[1].sent[0]"))
_reply2 = {'topic': _join2['topic'], 'event': 'phx_reply', 'payload': {'status': 'ok', 'response': {}},
           'ref': _join2['ref'], 'join_ref': _join2['ref']}
js(c32, "__WS__[1].onmessage({ data: %s });" % json.dumps(json.dumps(_reply2, ensure_ascii=False)))
rec('v1.8.32 재연결: 새 소켓에서 한 번만 입장', len(_ws_events(c32, 1, 'phx_join')) == 1)
rec('v1.8.32 재연결: 다시 joined', js(c32, "CoupleBoardApp._debug.realtime.state()") == 'joined')
js(c32, "__WS__[1].sent = []; CoupleBoardApp._debug.realtime.beat();")
rec('v1.8.32 재연결: heartbeat도 새 소켓으로만',
    len(_ws_events(c32, 1, 'heartbeat')) == 1 and len(_ws_events(c32, 0, 'heartbeat')) == 0)

# --- 받은 쪽지: 말풍선 1개만 붙인다(전체 목록 다시 그리기 없음) ---
js(c32, "CoupleBoardApp._debug.perf.reset(); CoupleBoardApp._debug.setBoard(%s); CoupleBoardApp._debug.setTab('notes');"
   % json.dumps(_board32(), ensure_ascii=False))
rec('v1.8.32 증분: 시작 말풍선 6개', js(c32, "document.getElementById('noteList').querySelectorAll('.msg').length") == 6)
js(c32, "globalThis.__FIRST32 = document.querySelector('#noteList .msg[data-note-id=\"i32-0\"]');"
       " globalThis.__BUB32 = document.querySelector('#noteList .msg[data-note-id=\"i32-1\"]');")
js(c32, """(function () {
  var now = Date.now();
  CoupleBoardApp._debug.realtime.msg({ topic: 'realtime:room:x', event: 'broadcast',
    payload: { type: 'broadcast', event: 'note',
      payload: { user: '도리', sentAt: now - 40, clickAt: now - 60,
        item: { id: 'new32', author: '도리', text: '새 채팅', createdAt: 5000, updatedAt: 5000 } } } });
})()""")
rec('v1.8.32 증분: 말풍선이 1개만 늘어난다',
    js(c32, "document.getElementById('noteList').querySelectorAll('.msg').length") == 7,
    js(c32, "document.getElementById('noteList').querySelectorAll('.msg').length"))
rec('v1.8.32 증분: 기존 말풍선 DOM 그대로(전체 다시 그리지 않음)',
    js(c32, "document.querySelector('#noteList .msg[data-note-id=\"i32-0\"]') === __FIRST32") is True)
rec('v1.8.32 증분: 새 쪽지가 맨 끝',
    js(c32, "(function(){var n=document.getElementById('noteList').querySelectorAll('.msg');"
            "return n[n.length-1].getAttribute('data-note-id');})()") == 'new32')
rec('v1.8.32 증분: 보드에도 1건', js(c32, "CoupleBoardApp._debug.board().notes.length") == 7)
rec('v1.8.32 증분: 화면에 글', '새 채팅' in js(c32, "document.getElementById('noteList').textContent"))
rec('v1.8.32 증분: 날짜 구분선은 그날 것만(1개)',
    js(c32, "document.getElementById('noteList').querySelectorAll('.chat-day').length") == 1,
    js(c32, "document.getElementById('noteList').querySelectorAll('.chat-day').length"))
rec('v1.8.32 저장: 받은 쪽지는 화면 먼저·저장은 미룸',
    js(c32, "CoupleBoardApp._debug.save.queued() === true && (localStorage.getItem('couple-board:data:v1') || '').indexOf('새 채팅') < 0"))
js(c32, "CoupleBoardApp._debug.save.flush()")
rec('v1.8.32 저장: flush하면 폰에 남는다',
    js(c32, "(localStorage.getItem('couple-board:data:v1') || '').indexOf('새 채팅') >= 0"))
rec('v1.8.32 증분: 목록은 채워진 상태 그대로', js(c32, "document.getElementById('noteList').className.indexOf('filled') >= 0"))
_recv_perf = json.loads(js(c32, "JSON.stringify(CoupleBoardApp._debug.perf.recv())"))
rec('v1.8.32 측정(C): 상대가 보낸 시각 → 수신', bool(_recv_perf) and 'C' in _recv_perf['at'], _recv_perf)
rec('v1.8.32 측정(D): 수신 → 화면 표시', bool(_recv_perf) and 'D' in _recv_perf['at'], _recv_perf)
rec('v1.8.32 측정(C): 값은 벽시계 차이(0 이상의 정수)',
    bool(_recv_perf) and isinstance(_recv_perf['at'].get('C'), int) and _recv_perf['at']['C'] >= 0, _recv_perf)

# 같은 쪽지를 또 받아도 붙이지 않는다(중복 방지)
rec('v1.8.32 증분: 같은 쪽지 두 번은 무시',
    js(c32, "CoupleBoardApp._debug.realtime.peerNote({ user: '도리', item: { id: 'new32', author: '도리',"
           " text: '새 채팅', createdAt: 5000, updatedAt: 5000 } })") is False)
rec('v1.8.32 증분: 중복 뒤에도 말풍선 7개',
    js(c32, "document.getElementById('noteList').querySelectorAll('.msg').length") == 7)

# --- 받은 반응: 그 쪽지의 반응 칸만 갱신 ---
js(c32, """CoupleBoardApp._debug.realtime.msg({ topic: 'realtime:room:x', event: 'broadcast',
  payload: { type: 'broadcast', event: 'react',
    payload: { user: '도리', id: 'i32-1', reactions: { '도리': { e: '❤️', t: 2005 } },
      updatedAt: 2005, sentAt: Date.now() - 20 } } })""")
rec('v1.8.32 반응: 그 쪽지에 칩 1개',
    js(c32, "document.querySelector('#noteList .msg[data-note-id=\"i32-1\"]').querySelectorAll('.react-chip').length") == 1)
rec('v1.8.32 반응: 그 쪽지 DOM 그대로(전체 다시 그리지 않음)',
    js(c32, "document.querySelector('#noteList .msg[data-note-id=\"i32-1\"]') === __BUB32") is True)
rec('v1.8.32 반응: 말풍선 7개 그대로',
    js(c32, "document.getElementById('noteList').querySelectorAll('.msg').length") == 7)
rec('v1.8.32 반응: 보드에도 반영', js(c32, "CoupleBoardApp._debug.note.reactionOf('i32-1', '도리')") == '❤️')
rec('v1.8.32 반응: 저장은 미룸', js(c32, "CoupleBoardApp._debug.save.queued()") is True)
js(c32, "CoupleBoardApp._debug.save.flush()")

# --- 동시에 단 두 사람 반응은 합쳐서 남는다 ---
js(c32, """CoupleBoardApp._debug.setBoard({ shopping: [], plans: [], anniversaries: [],
  notes: [{ id: 'mr1', author: '도리', text: '같이 보자', createdAt: 1000, updatedAt: 1000,
            reactions: { '모고도리': { e: '❤️', t: 1000 } } }], chatRead: {} });
  CoupleBoardApp._debug.setTab('notes');""")
js(c32, """CoupleBoardApp._debug.realtime.msg({ topic: 'realtime:room:x', event: 'broadcast',
  payload: { type: 'broadcast', event: 'react',
    payload: { user: '도리', id: 'mr1', reactions: { '도리': { e: '👍', t: 2000 } }, updatedAt: 2000 } } })""")
rec('v1.8.32 동시 반응: 두 사람 반응이 함께 남음',
    js(c32, "(function(){var r = CoupleBoardApp._debug.note.reactions('mr1');"
            " return r['도리'].e === '👍' && r['모고도리'].e === '❤️'; })()") is True,
    js(c32, "JSON.stringify(CoupleBoardApp._debug.note.reactions('mr1'))"))
rec('v1.8.32 동시 반응: 칩 2개로 그려짐',
    js(c32, "document.querySelector('#noteList .msg[data-note-id=\"mr1\"]').querySelectorAll('.react-chip').length") == 2)
rec('v1.8.32 동시 반응: 늦게 온 옛 반응은 무시',
    js(c32, "CoupleBoardApp._debug.realtime.peerReact({ user: '도리', id: 'mr1',"
           " reactions: { '도리': { e: '😂', t: 1500 } }, updatedAt: 1500 })") is False)
js(c32, "CoupleBoardApp._debug.save.flush()")

# --- 검색 중·다른 탭에서 받은 쪽지는 목록을 다시 그려 맞춘다 ---
js(c32, "CoupleBoardApp._debug.search.open(); CoupleBoardApp._debug.search.set('없는말');")
js(c32, "CoupleBoardApp._debug.realtime.peerNote({ user: '도리', item: { id: 'sv32', author: '도리',"
       " text: '검색중 도착', createdAt: Date.now(), updatedAt: Date.now() } })")
rec('v1.8.32 검색 중: 보드에는 들어간다', js(c32, "CoupleBoardApp._debug.board().notes.length") == 2,
    js(c32, "CoupleBoardApp._debug.board().notes.length"))
rec('v1.8.32 검색 중: 목록은 검색 결과(없음) 그대로',
    '검색 결과가 없어요' in js(c32, "document.getElementById('noteList').textContent"))
js(c32, "CoupleBoardApp._debug.search.close()")
rec('v1.8.32 검색을 닫으면 받은 쪽지가 보인다',
    '검색중 도착' in js(c32, "document.getElementById('noteList').textContent"))
js(c32, "CoupleBoardApp._debug.setTab('shopping')")
js(c32, "CoupleBoardApp._debug.realtime.peerNote({ user: '도리', item: { id: 'tab32', author: '도리',"
       " text: '다른 탭에서 도착', createdAt: Date.now(), updatedAt: Date.now() } })")
rec('v1.8.32 다른 탭: 보드에 들어간다', js(c32, "CoupleBoardApp._debug.board().notes.length") == 3)
js(c32, "CoupleBoardApp._debug.setTab('notes')")
rec('v1.8.32 다른 탭: 돌아오면 보인다',
    '다른 탭에서 도착' in js(c32, "document.getElementById('noteList').textContent"))

# --- sync 힌트: 이미 받은 쪽지뿐이면 전체 보드를 다시 내려받지 않는다 ---
js(c32, "CoupleBoardApp._debug.setBoard(%s); CoupleBoardApp._debug.setTab('notes');" % json.dumps(_board32(3), ensure_ascii=False))
_stats = json.loads(js(c32, "(function(){var b = CoupleBoardApp._debug.board(), at = 0;"
                          " b.notes.forEach(function(n){ if (n.updatedAt > at) at = n.updatedAt; });"
                          " return JSON.stringify({ at: at, n: b.notes.length }); })()"))
js(c32, "__FETCH__ = []; __WS__[%d].sent = [];" % _ws_last(c32))


def _pulls32(c):
    return [x for x in json.loads(js(c, "JSON.stringify(__FETCH__)")) if 'dory_get_board' in x['url']]


feed(c32, {'type': 'broadcast', 'event': 'sync', 'payload': {
    'user': '도리', 'at': 1, 'changed': ['notes'], 'notesAt': _stats['at'], 'noteCount': _stats['n'],
    'stamp': '2026-12-02T01:00:00.000+00:00'}})
drain(c32)
rec('v1.8.32 sync 힌트: 이미 받은 쪽지뿐이면 전체 재조회 안 함', len(_pulls32(c32)) == 0, _pulls32(c32))
rec('v1.8.32 sync 힌트: 서버 시각은 기억(다음 가벼운 확인용)',
    js(c32, "CoupleBoardApp._debug.sync.lastRemoteAt()") == js(c32, "String(Date.parse('2026-12-02T01:00:00.000+00:00'))"),
    js(c32, "CoupleBoardApp._debug.sync.lastRemoteAt()"))
js(c32, "__FETCH__ = [];")
feed(c32, {'type': 'broadcast', 'event': 'sync', 'payload': {
    'user': '도리', 'at': 1, 'changed': ['notes'], 'notesAt': _stats['at'] + 5000, 'noteCount': _stats['n'],
    'stamp': '2026-12-02T01:00:01.000+00:00'}})
drain(c32)
rec('v1.8.32 sync 힌트: 놓친 쪽지가 있으면(더 새것) 전체 재조회', len(_pulls32(c32)) == 1, _pulls32(c32))
js(c32, "__FETCH__ = [];")
feed(c32, {'type': 'broadcast', 'event': 'sync', 'payload': {
    'user': '도리', 'at': 1, 'changed': ['notes'], 'notesAt': _stats['at'], 'noteCount': _stats['n'] + 1,
    'stamp': '2026-12-02T01:00:02.000+00:00'}})
drain(c32)
rec('v1.8.32 sync 힌트: 쪽지 개수가 다르면(지움·누락) 전체 재조회', len(_pulls32(c32)) == 1, _pulls32(c32))
js(c32, "__FETCH__ = [];")
feed(c32, {'type': 'broadcast', 'event': 'sync', 'payload': {
    'user': '도리', 'at': 1, 'changed': ['notes', 'shopping'], 'notesAt': _stats['at'], 'noteCount': _stats['n'],
    'stamp': '2026-12-02T01:00:03.000+00:00'}})
drain(c32)
rec('v1.8.32 sync 힌트: 할 일도 바뀌었으면 전체 재조회', len(_pulls32(c32)) == 1, _pulls32(c32))
js(c32, "__FETCH__ = [];")
feed(c32, {'type': 'broadcast', 'event': 'sync', 'payload': {'user': '도리', 'at': 1}})
drain(c32)
rec('v1.8.32 sync 힌트: 힌트 없는 예전 신호는 그대로 전체 재조회', len(_pulls32(c32)) == 1, _pulls32(c32))

# --- 성능 측정 A~E ---
js(c32, "CoupleBoardApp._debug.perf.reset(); CoupleBoardApp._debug.setTab('notes');"
       " document.getElementById('noteText').value = '측정';"
       " document.getElementById('noteForm').dispatchEvent({ type: 'submit' });")
for _ in range(8):
    drain(c32)
_send = json.loads(js(c32, "JSON.stringify(CoupleBoardApp._debug.perf.last())"))
rec('v1.8.32 측정(A): 전송 → 내 화면 표시', 'A' in _send['at'], _send)
rec('v1.8.32 측정(B): 전송 → 브로드캐스트', 'B' in _send['at'], _send)
rec('v1.8.32 측정(E): 전송 → DB 저장 완료', 'E' in _send['at'], _send)
rec('v1.8.32 측정: A는 B보다 늦지 않다', _send['at'].get('A', 9) <= _send['at'].get('B', 0), _send['at'])
rec('v1.8.32 측정: 최근 8건만 보관', js(c32, "CoupleBoardApp._debug.perf.keep") == 8)

# --- v1.8.33: 사진 선택 즉시 미리보기 · 변환·업로드 비동기 ---
# 앞선 시험들이 남긴 동기화 약속과 섞이지 않게, 이 절은 새 컨텍스트에서 돌린다(Realtime까지 확인).
PRE33 = ("try { localStorage.setItem('couple-board:config:v1', JSON.stringify({ userManual: true, user: '모고도리',"
         " lastSyncAt: 0, supa: { url: 'https://testproj.supabase.co',"
         " key: 'anon-key-for-test-0123456789abcdef', room: 'test-room-24' } })); } catch (e) {}")
c33 = boot_rt(PRE33)
open_ws(c33)
reply_ok(c33)
c33.eval((ROOT / 'tests/app_tests.js').read_text())
rec('v1.8.33 준비: Realtime 붙음', js(c33, "CoupleBoardApp._debug.realtime.state()") == 'joined',
    js(c33, "CoupleBoardApp._debug.realtime.state()"))
for _name in ('a', 'b', 'b2', 'b3', 'c', 'c2', 'c3', 'd'):
    collect('JSON.stringify(runPhaseV1833%s())' % _name, c33)
    if _name == 'c':
        _bc33 = [m for m in broadcasts(c33) if (m.get('payload') or {}).get('event') == 'note']
        rec('v1.8.33 전송: 사진이 준비되기 전에는 상대에게 안 보냄', len(_bc33) == 0, _bc33)
        rec('v1.8.33 전송: 보낸 메시지에 blob 없음',
            js(c33, "__WS__[0].sent.filter(function (s) { return String(s).indexOf('blob:') >= 0; }).length") == 0,
            js(c33, "JSON.stringify(__WS__[0].sent.slice(-2))"))
    collect('JSON.stringify(checkPhaseV1833%s())' % _name, c33)
    if _name == 'c3':
        _bc33 = [m for m in broadcasts(c33) if (m.get('payload') or {}).get('event') == 'note']
        _item33 = (_bc33[-1]['payload']['payload'].get('item') if _bc33 else {}) or {}
        rec('v1.8.33 완료: 상대에게 실제 주소로 보냄(rtSendNote)', bool(_bc33) and
            all(str(x).startswith('https://testproj') for x in (_item33.get('photos') or [])),
            _item33.get('photos'))
        rec('v1.8.33 완료: 보낸 메시지 어디에도 blob 없음',
            js(c33, "__WS__[0].sent.filter(function (s) { return String(s).indexOf('blob:') >= 0; }).length") == 0,
            js(c33, "JSON.stringify(__WS__[0].sent.slice(-2))"))

# --- v1.8.34: 설정 탭 · 내/상대 버전 ---
PRE34 = ("try { localStorage.setItem('couple-board:config:v1', JSON.stringify({ userManual: true, user: '모고도리',"
         " lastSyncAt: 0, supa: { url: 'https://testproj.supabase.co',"
         " key: 'anon-key-for-test-0123456789abcdef', room: 'test-room-34' } })); } catch (e) {}")
c34 = boot_rt(PRE34)
c34.eval((ROOT / 'tests/app_tests.js').read_text())
# 앱을 켠 직후: 내 역할의 버전이 보드·폰 저장에 적힌다(한 번만)
rec('v1.8.34 시작: 앱 버전', js(c34, "CoupleBoardApp._debug.version.app()") == APP_VER,
    js(c34, "CoupleBoardApp._debug.version.app()"))
rec('v1.8.34 시작: 보드에 내 버전', js(c34, "CoupleBoardApp._debug.version.stored('모고도리')") == APP_VER,
    js(c34, "JSON.stringify(CoupleBoardApp._debug.version.all())"))
rec('v1.8.34 시작: 폰 저장에 내 버전',
    APP_VER in (js(c34, "localStorage.getItem('couple-board:data:v1')") or ''))
rec('v1.8.34 시작: 설정의 내 버전 칸',
    js(c34, "document.getElementById('myVersionValue').textContent") == APP_VER,
    js(c34, "document.getElementById('myVersionValue').textContent"))
rec('v1.8.34 시작: 상대는 아직 확인 전',
    js(c34, "document.getElementById('peerVersionValue').textContent") == '확인 전',
    js(c34, "document.getElementById('peerVersionValue').textContent"))
# 앱을 켜면 내 버전이 서버로도 한 번 올라간다
drain(c34)
_ups34 = [x for x in json.loads(js(c34, "JSON.stringify(__FETCH__)")) if 'dory_upsert_board' in x['url']]
rec('v1.8.34 시작: 내 버전을 서버로 올림', len(_ups34) >= 1 and APP_VER in _ups34[-1]['body'],
    len(_ups34))

# Realtime Presence: 붙은 뒤 내 track에 ver가 실린다
open_ws(c34)
reply_ok(c34)
_pres34 = [json.loads(x) for x in sent(c34)
           if json.loads(x).get('event') == 'presence']
_track34 = [m for m in _pres34 if (m.get('payload') or {}).get('event') == 'track']
rec('v1.8.34 presence: 내가 접속을 알림', len(_track34) == 1, _pres34)
rec('v1.8.34 presence: track에 버전', bool(_track34) and
    _track34[0]['payload']['payload'].get('ver') == APP_VER,
    _track34[0]['payload'] if _track34 else None)
rec('v1.8.34 presence: track에 이름·시각도 그대로', bool(_track34) and
    _track34[0]['payload']['payload'].get('user') == '모고도리' and
    isinstance(_track34[0]['payload']['payload'].get('at'), int),
    _track34[0]['payload'] if _track34 else None)

for _name in ('a', 'b', 'c', 'd'):
    collect('JSON.stringify(runPhaseV1834%s())' % _name, c34)

# 이미 내 버전이 같으면 다시 켜도 또 올리지 않는다(매번 push 금지)
c34b = boot_rt(PRE34)
js(c34b, "CoupleBoardApp._debug.setBoard({ versions: { '모고도리': '%s' } }); __FETCH__ = [];" % APP_VER)
rec('v1.8.34 재시작: 이미 같으면 기록 안 함',
    js(c34b, "CoupleBoardApp._debug.version.stamp()") is False)
drain(c34b)
rec('v1.8.34 재시작: 그래서 다시 올리지 않음',
    len([x for x in json.loads(js(c34b, "JSON.stringify(__FETCH__)")) if 'dory_upsert_board' in x['url']]) == 0,
    js(c34b, "JSON.stringify(__FETCH__)"))

# 예전 앱(v1.8.33 이하)이 versions를 지우고 올려도 두 기기가 서로 올리는 되풀이는 없다
js(c34, "CoupleBoardApp._debug.setBoard({ shopping: [{ id: 's34', name: '두부', createdAt: 1, updatedAt: 1 }],"
       " versions: { '모고도리': '%s' } });" % APP_VER)
js(c34, "CoupleBoardApp._debug.sync.forget(); __FETCH__ = [];")
js(c34, "__BOARD__ = %s;" % json.dumps(json.dumps(
    [{'updated_at': '2026-12-02T03:00:00.000+00:00',
      'data': {'shopping': [{'id': 's34', 'name': '두부', 'createdAt': 1, 'updatedAt': 1}]}}], ensure_ascii=False)))
run(c34, "CoupleBoardApp._debug.sync.now({ silent: true, force: true })")
_ups34b = [x for x in json.loads(js(c34, "JSON.stringify(__FETCH__)")) if 'dory_upsert_board' in x['url']]
rec('v1.8.34 예전 앱 호환: 내 버전이 서버에 없으면 한 번만 올림', len(_ups34b) <= 1, len(_ups34b))
js(c34, "__FETCH__ = [];")
run(c34, "CoupleBoardApp._debug.sync.now({ silent: true, force: true })")
_ups34c = [x for x in json.loads(js(c34, "JSON.stringify(__FETCH__)")) if 'dory_upsert_board' in x['url']]
rec('v1.8.34 예전 앱 호환: 같은 상태로 또 올리지 않음(되풀이 없음)', len(_ups34c) == 0, len(_ups34c))
rec('v1.8.34 예전 앱 호환: 병합해도 내 버전은 남음',
    js(c34, "CoupleBoardApp._debug.version.stored('모고도리')") == APP_VER,
    js(c34, "JSON.stringify(CoupleBoardApp._debug.version.all())"))

# 설정 탭으로 앱을 열 수 있다(#tab=settings · ?tab=settings)
s34 = boot_state(boot(dict(DATA_SAVED), hash_='#tab=settings'))
check_boot('v1.8.34 시작: #tab=settings로 설정 화면', s34, 'view-settings', 'settings',
           saved='settings', hash_='#tab=settings')
s34b = boot_state(boot(dict(DATA_SAVED), search='?tab=settings'))
check_boot('v1.8.34 시작: ?tab=settings 바로가기', s34b, 'view-settings', 'settings',
           saved='settings', hash_='#tab=settings')

# ---------------------------------------------------------------------------
# v1.8.35 → v1.8.36: 상단 데이트·기념일 배지 — 날짜 미정 포함·폭 고정·글자 우→좌 흐름
# ---------------------------------------------------------------------------
ROT_SETUP = """(function () {
  var t = CoupleBoardCore.todayKey();
  function d(n) { return CoupleBoardCore.addDaysKey(t, n); }
  CoupleBoardApp._debug.setBoard({
    shopping: [{ id: 's1', name: '우유', owner: '아무나', memo: '', done: false, createdAt: 1, updatedAt: 1 }],
    plans: [
      { id: 'p1', title: '영화 보기', when: d(1), memo: '', link: '', done: false, createdAt: 1, updatedAt: 1 },
      { id: 'p2', title: '한강 산책', when: d(3), memo: '', link: '', done: false, createdAt: 2, updatedAt: 2 },
      { id: 'p3', title: '지난 데이트', when: d(-2), memo: '', link: '', done: false, createdAt: 3, updatedAt: 3 },
      { id: 'p4', title: '바다 보기', when: '', memo: '', link: '', done: false, createdAt: 4, updatedAt: 4 }
    ],
    anniversaries: [
      { id: 'a1', title: '결혼기념일', date: d(10), yearly: false, createdAt: 1, updatedAt: 1 },
      { id: 'a2', title: '첫 만남', date: d(20), yearly: false, createdAt: 2, updatedAt: 2 }
    ],
    notes: []
  });
})()"""

c = boot(dict(DATA_SAVED))
js(c, ROT_SETUP)
rec('v1.8.36: 데이트 목록은 지난 날짜 빼고 3개(날짜 미정 포함)',
    js(c, "CoupleBoardApp._debug.summaryRot.len('plans')") == 3,
    js(c, "CoupleBoardApp._debug.summaryRot.len('plans')"))
rec('v1.8.36: 목록 순서는 다가오는 날 → 날짜 미정',
    js(c, "CoupleBoardApp._debug.summaryRot.lists().plans.map(function(x){return x.title;}).join(',')") == '영화 보기,한강 산책,바다 보기',
    js(c, "CoupleBoardApp._debug.summaryRot.lists().plans.map(function(x){return x.title;}).join(',')"))
rec('v1.8.36: 기념일 목록 2개', js(c, "CoupleBoardApp._debug.summaryRot.len('ann')") == 2)
rec('v1.8.36: 첫 화면은 가장 가까운 데이트',
    js(c, "CoupleBoardApp._debug.summaryRot.chipText('sumPlans')") == '영화 보기 D-1',
    js(c, "CoupleBoardApp._debug.summaryRot.chipText('sumPlans')"))
rec('v1.8.36: 첫 화면은 가장 가까운 기념일',
    js(c, "CoupleBoardApp._debug.summaryRot.chipText('sumAnn')") == '결혼기념일 D-10',
    js(c, "CoupleBoardApp._debug.summaryRot.chipText('sumAnn')"))
rec('v1.8.36: 배지는 아이콘 + .sum-view > .sum-text 구조',
    js(c, "document.querySelector('#sumPlans .sum-icon').firstChild.firstChild.getAttribute('href')") == '#i-calendar-heart' and
    js(c, "document.querySelector('#sumAnn .sum-icon').firstChild.firstChild.getAttribute('href')") == '#i-party-popper' and
    js(c, "document.querySelector('#sumPlans .sum-text').parentNode.className") == 'sum-view')
rec('v1.8.36: 항목이 여러 개면 순환이 켜짐', js(c, "CoupleBoardApp._debug.summaryRot.on()") is True)
rec('v1.8.36: 이동 5초·정지 1초(한 항목 6초)',
    js(c, "CoupleBoardApp._debug.summaryRot.ms") == 5000 and
    js(c, "CoupleBoardApp._debug.summaryRot.holdMs") == 1000 and
    js(c, "CoupleBoardApp._debug.summaryRot.itemMs") == 6000)
rec('v1.8.36/v1.9.7: 배너는 그대로 한 줄(칩 2개: 계획·기념일)',
    js(c, "document.querySelectorAll('#summaryBanner .sum-chip').length") == 2)
rec('v1.8.36: 배지 aria-label 유지',
    js(c, "document.getElementById('sumPlans').getAttribute('aria-label')") == '데이트 화면 열기')

# 순환은 배지 안쪽만 다시 그리고, 다른 목록(계획 화면)은 건드리지 않는다
PROBE = js(c, "(function () { var ch = document.getElementById('planList').firstChild;"
              " if (!ch || !ch.setAttribute) return false; ch.setAttribute('data-probe', '1'); return true; })()")
rec('v1.8.36: (준비) 계획 목록에 표시를 달았다', PROBE is True)
js(c, "CoupleBoardApp._debug.summaryRot.tick()")
rec('v1.8.36: 한 바퀴 뒤 다음 데이트로',
    js(c, "CoupleBoardApp._debug.summaryRot.chipText('sumPlans')") == '한강 산책 D-3',
    js(c, "CoupleBoardApp._debug.summaryRot.chipText('sumPlans')"))
rec('v1.8.36: 기념일도 함께 다음으로',
    js(c, "CoupleBoardApp._debug.summaryRot.chipText('sumAnn')") == '첫 만남 D-20',
    js(c, "CoupleBoardApp._debug.summaryRot.chipText('sumAnn')"))
rec('v1.8.86: 같은 반복 묶음 판별(이름·반복 규칙)', js(c, "JSON.stringify([CoupleBoardCore.sameRepeatSeries({name:'빨래',repeat:{freq:'weekly',days:[5]}},{name:' 빨래 ',repeat:{freq:'weekly',days:[5]}}), CoupleBoardCore.sameRepeatSeries({name:'빨래',repeat:{freq:'weekly',days:[5]}},{name:'빨래',repeat:{freq:'weekly',days:[6]}}), CoupleBoardCore.sameRepeatSeries({name:'빨래'},{name:'빨래'})])") == '[true,false,false]')
rec('v1.8.85: 움직임 도우미는 레이아웃이 없어도 조용히 넘어감', js(c, "JSON.stringify([CoupleBoardApp._debug.motion.burst(null), CoupleBoardApp._debug.motion.boing(null), CoupleBoardApp._debug.motion.react('none', '❤️')])") == '[false,false,false]')
rec('v1.8.84: 상단 기념일 배지 글자에 달 표시 없음', '🌙' not in (js(c, "CoupleBoardApp._debug.summaryRot.chipText('sumAnn')") or ''))
rec('v1.8.83: 순환한 뒤에도 배지 아이콘이 그대로(이모지 이름으로 빈칸 되던 문제)',
    js(c, "document.querySelector('#sumPlans .sum-icon use').getAttribute('href') + ' ' + document.querySelector('#sumAnn .sum-icon use').getAttribute('href')") == '#i-calendar-heart #i-party-popper',
    js(c, "document.querySelector('#sumPlans .sum-icon').innerHTML"))
rec('v1.8.36: 순환은 renderAll을 부르지 않음(계획 목록 그대로)',
    js(c, "!!document.querySelector('#planList [data-probe]')") is True)
rec('v1.8.36: 배지에 지금 항목 표시(data-sum-key)',
    len(js(c, "document.getElementById('sumPlans').getAttribute('data-sum-key')") or '') > 0)
js(c, "CoupleBoardApp._debug.summaryRot.tick()")
rec('v1.8.36·v1.8.61: 날짜 미정 데이트도 순환에 나오고 제목만 보여 줌',
    js(c, "CoupleBoardApp._debug.summaryRot.chipText('sumPlans')") == '바다 보기',
    js(c, "CoupleBoardApp._debug.summaryRot.chipText('sumPlans')"))
js(c, "CoupleBoardApp._debug.summaryRot.tick()")
rec('v1.8.36: 끝까지 가면 처음 항목으로',
    js(c, "CoupleBoardApp._debug.summaryRot.chipText('sumPlans')") == '영화 보기 D-1',
    js(c, "CoupleBoardApp._debug.summaryRot.chipText('sumPlans')"))

# 재어 보기 전(테스트 스텁)에는 폭이 0이라 흐르지 않고, 같은 항목이면 DOM을 그대로 둔다
rec('v1.8.36: 폭을 못 재면 흐르지 않음(scroll:false)',
    js(c, "CoupleBoardApp._debug.summaryRot.plan('plans').scroll") is False)
SAME = js(c, "(function () { var a = document.querySelector('#sumPlans .sum-text');"
              " CoupleBoardApp._debug.summaryRot.render();"
              " return document.querySelector('#sumPlans .sum-text') === a; })()")
rec('v1.8.36: 같은 항목이면 다시 그리지 않음', SAME is True)
rec('v1.8.36: 다시 그려도 순환은 계속', js(c, "CoupleBoardApp._debug.summaryRot.on()") is True)

# 화면이 가려지면 멈추고, 돌아오면 다시 켠다
js(c, "document.hidden = true; document.dispatchEvent({ type: 'visibilitychange' });")
rec('v1.8.36: 화면이 가려지면 순환 멈춤', js(c, "CoupleBoardApp._debug.summaryRot.on()") is False)
rec('v1.8.36: 가려진 동안에는 sync해도 안 켜짐',
    js(c, "CoupleBoardApp._debug.summaryRot.sync()") is False)
js(c, "document.hidden = false; document.visibilityState = 'visible';"
      " document.dispatchEvent({ type: 'visibilitychange' });")
rec('v1.8.36: 돌아오면 순환 다시 켜짐', js(c, "CoupleBoardApp._debug.summaryRot.on()") is True)
rec('v1.8.36: 돌아오면 두 배지 모두 타이머가 걸림',
    js(c, "JSON.stringify(CoupleBoardApp._debug.summaryRot.timers())") == '{"plans":true,"ann":true}',
    js(c, "JSON.stringify(CoupleBoardApp._debug.summaryRot.timers())"))

# 항목이 1개인 배지는 그대로 두고, 다른 배지만 돈다
js(c, "(function () { var t = CoupleBoardCore.todayKey();"
       " CoupleBoardApp._debug.setBoard({"
       "  plans: [{ id: 'q1', title: '영화 보기', when: CoupleBoardCore.addDaysKey(t, 1), createdAt: 1, updatedAt: 1 }],"
       "  anniversaries: [{ id: 'b1', title: '결혼기념일', date: CoupleBoardCore.addDaysKey(t, 10), createdAt: 1, updatedAt: 1 },"
       "                  { id: 'b2', title: '첫 만남', date: CoupleBoardCore.addDaysKey(t, 20), createdAt: 2, updatedAt: 2 }],"
       "  notes: [] }); })()")
rec('v1.8.36: 1개 + 2개면 순환은 켜짐', js(c, "CoupleBoardApp._debug.summaryRot.on()") is True)
ANN_BEFORE = js(c, "CoupleBoardApp._debug.summaryRot.chipText('sumAnn')")
js(c, "globalThis.__SUM_NODE__ = document.querySelector('#sumPlans .sum-text');")
js(c, "CoupleBoardApp._debug.summaryRot.tick()")
rec('v1.8.36: 1개짜리 데이트 배지는 고정',
    js(c, "CoupleBoardApp._debug.summaryRot.chipText('sumPlans')") == '영화 보기 D-1',
    js(c, "CoupleBoardApp._debug.summaryRot.chipText('sumPlans')"))
rec('v1.8.36: 1개짜리 배지는 아예 다시 그리지 않음(깜빡임 없음)',
    js(c, "document.querySelector('#sumPlans .sum-text') === globalThis.__SUM_NODE__") is True)
rec('v1.8.36: 다른 배지는 다음 항목으로',
    js(c, "CoupleBoardApp._debug.summaryRot.chipText('sumAnn')") != ANN_BEFORE,
    js(c, "CoupleBoardApp._debug.summaryRot.chipText('sumAnn')"))

# 모두 1개 이하면 타이머를 끈다
js(c, "(function () { var t = CoupleBoardCore.todayKey();"
       " CoupleBoardApp._debug.setBoard({"
       "  plans: [{ id: 'q1', title: '영화 보기', when: CoupleBoardCore.addDaysKey(t, 1), createdAt: 1, updatedAt: 1 }],"
       "  anniversaries: [{ id: 'b1', title: '결혼기념일', date: CoupleBoardCore.addDaysKey(t, 10), createdAt: 1, updatedAt: 1 }],"
       "  notes: [] }); })()")
rec('v1.8.36: 모두 1개면 순환 없음',
    js(c, "CoupleBoardApp._debug.summaryRot.needed()") is False and
    js(c, "CoupleBoardApp._debug.summaryRot.on()") is False)
js(c, "CoupleBoardApp._debug.summaryRot.tick()")
rec('v1.8.36: 모두 1개면 tick해도 그대로',
    js(c, "CoupleBoardApp._debug.summaryRot.chipText('sumPlans')") == '영화 보기 D-1' and
    js(c, "CoupleBoardApp._debug.summaryRot.chipText('sumAnn')") == '결혼기념일 D-10')

# 목록이 줄면 지금 차례가 어긋나지 않는다
c2 = boot(dict(DATA_SAVED))
js(c2, ROT_SETUP)
js(c2, "CoupleBoardApp._debug.summaryRot.tick()")
js(c2, "(function () { var t = CoupleBoardCore.todayKey();"
        " CoupleBoardApp._debug.setBoard({ plans: [{ id: 'p2', title: '한강 산책', when: CoupleBoardCore.addDaysKey(t, 3), createdAt: 2, updatedAt: 2 }],"
        " anniversaries: [], notes: [] }); })()")
rec('v1.8.36: 목록이 줄면 차례를 다시 맞춤',
    js(c2, "CoupleBoardApp._debug.summaryRot.chipText('sumPlans')") == '한강 산책 D-3',
    js(c2, "CoupleBoardApp._debug.summaryRot.chipText('sumPlans')"))
rec('v1.8.36: 1개가 되면 순환을 끔', js(c2, "CoupleBoardApp._debug.summaryRot.on()") is False)
rec('v1.8.36: 기념일이 없으면 기념일 배지 숨김',
    js(c2, "document.getElementById('sumAnn').hidden") is True)

# 날짜 미정 계획만 있으면 그 제목이 순환한다(개수 칩이 아니라)
c3 = boot(dict(DATA_SAVED))
js(c3, "(function () {"
        " CoupleBoardApp._debug.setBoard({ plans: ["
        "  { id: 'u1', title: '날짜 미정 하나', when: '', createdAt: 1, updatedAt: 1 },"
        "  { id: 'u2', title: '날짜 미정 둘', when: '', createdAt: 2, updatedAt: 2 }],"
        "  notes: [] }); })()")
rec('v1.8.36·v1.8.61: 날짜 미정만 있으면 제목만 보여 줌',
    js(c3, "CoupleBoardApp._debug.summaryRot.chipText('sumPlans')") == '날짜 미정 둘',
    js(c3, "CoupleBoardApp._debug.summaryRot.chipText('sumPlans')"))
rec('v1.8.36: 날짜 미정 둘이면 순환함', js(c3, "CoupleBoardApp._debug.summaryRot.on()") is True)
js(c3, "CoupleBoardApp._debug.summaryRot.tick()")
rec('v1.8.36·v1.8.61: 날짜 미정끼리도 다음 항목으로',
    js(c3, "CoupleBoardApp._debug.summaryRot.chipText('sumPlans')") == '날짜 미정 하나',
    js(c3, "CoupleBoardApp._debug.summaryRot.chipText('sumPlans')"))

# ---- 흐르는 글자: 측정 폭을 흉내 내 단계(enter→hold→out→다음)와 시간을 확인 ----
FAKE_SIZE = """(function () {
  var proto = document.getElementById('sumPlans').constructor.prototype;
  globalThis.__OLD_GBR__ = proto.getBoundingClientRect;
  proto.getBoundingClientRect = function () {
    var cls = String(this.className || '');
    if (cls.indexOf('sum-view') >= 0) return { width: 84, height: 20, top: 0, left: 0, right: 84, bottom: 20 };
    if (cls.indexOf('sum-text') >= 0) return { width: 240, height: 20, top: 0, left: 0, right: 240, bottom: 20 };
    return { width: 0, height: 0, top: 0, left: 0, right: 0, bottom: 0 };
  };
  globalThis.__Q__ = [];
  globalThis.__OLD_ST__ = globalThis.setTimeout;
  globalThis.setTimeout = function (fn, ms) { __Q__.push({ fn: fn, ms: Number(ms) || 0 }); return __Q__.length; };
})()"""
RESTORE_SIZE = """(function () {
  var proto = document.getElementById('sumPlans').constructor.prototype;
  proto.getBoundingClientRect = globalThis.__OLD_GBR__;
  globalThis.setTimeout = globalThis.__OLD_ST__;
  delete globalThis.matchMedia;
})()"""

c4 = boot(dict(DATA_SAVED))
js(c4, ROT_SETUP)
js(c4, FAKE_SIZE)
js(c4, "CoupleBoardApp._debug.summaryRot.restart('plans')")
PLAN4 = js(c4, "JSON.stringify(CoupleBoardApp._debug.summaryRot.plan('plans'))")
rec('v1.8.36: 넘치는 글자는 흐르도록 계획', js(c4, "CoupleBoardApp._debug.summaryRot.plan('plans').scroll") is True, PLAN4)
rec('v1.8.36: 들어오기·나가기 시간 배분(84px·240px)',
    js(c4, "CoupleBoardApp._debug.summaryRot.plan('plans').enter") == 1296 and
    js(c4, "CoupleBoardApp._debug.summaryRot.plan('plans').out") == 3704 and
    js(c4, "CoupleBoardApp._debug.summaryRot.plan('plans').hold") == 1000, PLAN4)
rec('v1.8.36: 들어오기 시작 거리 = 보이는 폭(84px)',
    js(c4, "CoupleBoardApp._debug.summaryRot.plan('plans').gap") == 84)
rec('v1.8.36: 첫 단계는 오른쪽에서 들어오기',
    js(c4, "CoupleBoardApp._debug.summaryRot.phase('plans')") == 'sum-enter',
    js(c4, "CoupleBoardApp._debug.summaryRot.phase('plans')"))
rec('v1.8.36: 글자에 시간 변수(--sum-enter/--sum-out)를 넣음',
    js(c4, "document.querySelector('#sumPlans .sum-text').style.getPropertyValue('--sum-enter')") == '1296ms' and
    js(c4, "document.querySelector('#sumPlans .sum-text').style.getPropertyValue('--sum-out')") == '3704ms')
rec('v1.8.36: 배지에 들어오기 거리 변수(--sum-gap)',
    js(c4, "document.getElementById('sumPlans').style.getPropertyValue('--sum-gap')") == '84px')
rec('v1.8.36: 들어오기 시간만큼 기다림', js(c4, "globalThis.__Q__[0].ms") == 1296,
    js(c4, "JSON.stringify(globalThis.__Q__)"))
js(c4, "globalThis.__Q__[0].fn()")
rec('v1.8.36: 다음 단계는 왼쪽 끝 정지',
    js(c4, "CoupleBoardApp._debug.summaryRot.phase('plans')") == 'sum-hold',
    js(c4, "CoupleBoardApp._debug.summaryRot.phase('plans')"))
rec('v1.8.36: 왼쪽 끝에서 1초', js(c4, "globalThis.__Q__[1].ms") == 1000)
js(c4, "globalThis.__Q__[1].fn()")
rec('v1.8.36: 그다음 왼쪽 밖으로 나가기',
    js(c4, "CoupleBoardApp._debug.summaryRot.phase('plans')") == 'sum-out',
    js(c4, "CoupleBoardApp._debug.summaryRot.phase('plans')"))
rec('v1.8.36: 나가기 시간만큼 기다림', js(c4, "globalThis.__Q__[2].ms") == 3704)
js(c4, "globalThis.__Q__[2].fn()")
rec('v1.8.36: 글자가 완전히 사라지면 다음 항목',
    js(c4, "CoupleBoardApp._debug.summaryRot.chipText('sumPlans')") == '한강 산책 D-3',
    js(c4, "CoupleBoardApp._debug.summaryRot.chipText('sumPlans')"))
rec('v1.8.36: 다음 항목도 오른쪽에서 다시 들어옴',
    js(c4, "CoupleBoardApp._debug.summaryRot.phase('plans')") == 'sum-enter',
    js(c4, "CoupleBoardApp._debug.summaryRot.phase('plans')"))
rec('v1.8.36: 한 바퀴 합이 약 6초(1296+1000+3704)',
    1296 + js(c4, "globalThis.__Q__[1].ms") + js(c4, "globalThis.__Q__[2].ms") == 6000)

# 짧은 글자는 흐르지 않고, 한 항목 시간(6초) 뒤에 다음으로 넘어간다
js(c4, "CoupleBoardApp._debug.setBoard({ plans: [{ id: 'z1', title: '짧음', when: CoupleBoardCore.addDaysKey(CoupleBoardCore.todayKey(), 1), createdAt: 1, updatedAt: 1 }], anniversaries: [], notes: [] });")
js(c4, "document.querySelector('#sumPlans .sum-text').style.setProperty('--sum-enter', '')")
js(c4, "globalThis.__Q__.length = 0")
js(c4, "(function () { var proto = document.getElementById('sumPlans').constructor.prototype;"
        " globalThis.__WIDE__ = proto.getBoundingClientRect;"
        " proto.getBoundingClientRect = function () {"
        "  var cls = String(this.className || '');"
        "  if (cls.indexOf('sum-text') >= 0) return { width: 40 };"
        "  return { width: 84 }; }; })()")
js(c4, "CoupleBoardApp._debug.summaryRot.restart('plans')")
rec('v1.8.87: 짧은 글자도 흐름(scroll:true, fit:true)',
    js(c4, "CoupleBoardApp._debug.summaryRot.plan('plans').scroll") is True and
    js(c4, "CoupleBoardApp._debug.summaryRot.plan('plans').fit") is True)
rec('v1.8.87: 짧은 글자도 오른쪽에서 들어옴(sum-enter)',
    js(c4, "CoupleBoardApp._debug.summaryRot.phase('plans')") == 'sum-enter')
rec('v1.8.87: 1개뿐인 짧은 글자도 순환이 켜짐',
    js(c4, "CoupleBoardApp._debug.summaryRot.needed()") is True and js(c4, "CoupleBoardApp._debug.summaryRot.on()") is True)
rec('v1.8.87: 짧은 글자 한 바퀴도 6초', js(c4, "CoupleBoardApp._debug.summaryRot.plan('plans').total") == 6000)

# 모션 줄이기(prefers-reduced-motion)에서는 단계 없이 항목만 바뀐다
js(c4, "(function () { var proto = document.getElementById('sumPlans').constructor.prototype;"
        " proto.getBoundingClientRect = globalThis.__WIDE__;"
        " proto.getBoundingClientRect = function () {"
        "  var cls = String(this.className || '');"
        "  if (cls.indexOf('sum-text') >= 0) return { width: 240 };"
        "  return { width: 84 }; };"
        " globalThis.matchMedia = function () { return { matches: true }; }; })()")
js(c4, "globalThis.__Q__.length = 0")
js(c4, "CoupleBoardApp._debug.summaryRot.restart('plans')")
rec('v1.8.36: 모션 줄이기면 흐르지 않음',
    js(c4, "CoupleBoardApp._debug.summaryRot.plan('plans').scroll") is True and
    js(c4, "CoupleBoardApp._debug.summaryRot.phase('plans')") == '')
rec('v1.8.36: 모션 줄이기면 6초 타이머로만 전환', js(c4, "globalThis.__Q__[0].ms") == 6000)

# 1개뿐이어도 긴 글자는 한 바퀴씩 흘려 끝까지 보여 준다
js(c4, "delete globalThis.matchMedia;")
js(c4, "CoupleBoardApp._debug.setBoard({ plans: [{ id: 'z2', title: '아주 긴 데이트 이름 하나', when: CoupleBoardCore.addDaysKey(CoupleBoardCore.todayKey(), 2), createdAt: 1, updatedAt: 1 }], anniversaries: [], notes: [] });")
js(c4, "globalThis.__Q__.length = 0")
js(c4, "CoupleBoardApp._debug.summaryRot.restart('plans')")
rec('v1.8.36: 1개여도 길면 흐른다',
    js(c4, "CoupleBoardApp._debug.summaryRot.plan('plans').scroll") is True and
    js(c4, "CoupleBoardApp._debug.summaryRot.phase('plans')") == 'sum-enter')
rec('v1.8.36: 1개여도 순환이 켜짐',
    js(c4, "CoupleBoardApp._debug.summaryRot.needed()") is True and
    js(c4, "CoupleBoardApp._debug.summaryRot.on()") is True)
js(c4, "globalThis.__Q__[0].fn(); globalThis.__Q__[1].fn(); globalThis.__Q__[2].fn();")
rec('v1.8.36: 1개는 같은 항목을 다시 흘린다',
    js(c4, "CoupleBoardApp._debug.summaryRot.chipText('sumPlans')") == '아주 긴 데이트 이름 하나 D-2' and
    js(c4, "CoupleBoardApp._debug.summaryRot.phase('plans')") == 'sum-enter')
js(c4, RESTORE_SIZE)


# ---------------------------------------------------------------------------
# v1.8.37: 쪽지 읽음 표시 즉시 해제 — 읽음 신호(WebSocket) · 증분 '1' 제거 · 저장 힌트
# ---------------------------------------------------------------------------
PRE37 = ("try { localStorage.setItem('couple-board:config:v1', JSON.stringify({ userManual: true, user: '모고도리',"
         " lastSyncAt: 0, supa: { url: 'https://testproj.supabase.co',"
         " key: 'anon-key-for-test-0123456789abcdef', room: 'read-room-37' } })); } catch (e) {}")
c37 = boot_rt(PRE37)
open_ws(c37)
reply_ok(c37)
rec('v1.8.37 준비: Realtime 붙음', js(c37, "CoupleBoardApp._debug.realtime.state()") == 'joined',
    js(c37, "CoupleBoardApp._debug.realtime.state()"))

T37 = 1700000000000
M37 = "document.querySelector('#noteList .msg[data-note-id=\\\"m37\\\"]')"
D37 = "document.querySelector('#noteList .msg[data-note-id=\\\"d37\\\"]')"


def _count37(c, sel):
    return js(c, "document.querySelectorAll('%s').length" % sel)


def _pulls37(c):
    return [x for x in json.loads(js(c, "JSON.stringify(__FETCH__)"))
            if 'dory_get_board' in x['url'] and 'dory_get_board_stamp' not in x['url']]


def _ups37(c):
    return [x for x in json.loads(js(c, "JSON.stringify(__FETCH__)")) if 'dory_upsert_board' in x['url']]


def _reads37(c, i=0):
    out = []
    for raw in json.loads(js(c, "JSON.stringify(__WS__[%d].sent)" % i)):
        m = json.loads(raw)
        if m.get('event') == 'broadcast' and (m.get('payload') or {}).get('event') == 'read':
            out.append(m['payload']['payload'])
    return out


# --- 내 쪽지에 '1'이 있고, 상대가 읽었다고 알려 오면 그 자리에서 지운다 ---
js(c37, "CoupleBoardApp._debug.setTab('notes')")
js(c37, "CoupleBoardApp._debug.setBoard({ notes: ["
        "{ id: 'm37', author: '모고도리', text: '내 쪽지', createdAt: %d, updatedAt: %d },"
        "{ id: 'd37', author: '도리', text: '도리 쪽지', createdAt: %d, updatedAt: %d }"
        "], chatRead: {} });" % (T37, T37, T37 - 1000, T37 - 1000))
rec('v1.8.37 시작: 내 쪽지에 sent 표시', _count37(c37, '#noteList .msg-status[data-state=\"sent\"]') == 1,
    js(c37, "document.getElementById('noteList').textContent"))
rec('v1.8.37 시작: 상대 쪽지에는 1 배지 없음', js(c37, "CoupleBoardApp._debug.chat.unreadCount()") == 1)
js(c37, "__M37 = %s; __D37 = %s; __META37 = %s.querySelector('.msg-meta');" % (M37, D37, M37))
js(c37, "__FETCH__ = []; __WS__[0].sent = [];")
feed(c37, {'type': 'broadcast', 'event': 'read', 'payload': {'user': '도리', 'at': T37}})
rec('v1.8.37 수신: 상대 읽음 시각이 보드에 들어옴',
    js(c37, "CoupleBoardApp._debug.chat.readAt('도리')") == T37,
    js(c37, "CoupleBoardApp._debug.chat.readAt('도리')"))
rec('v1.8.37 수신: sent 표시가 즉시 사라지고 read로', _count37(c37, '#noteList .msg-status[data-state=\"sent\"]') == 0 and _count37(c37, '#noteList .msg-status[data-state=\"read\"]') == 1,
    js(c37, "document.getElementById('noteList').textContent"))
rec('v1.8.37 수신: 내 말풍선 DOM 그대로(전체 다시 그리지 않음)', js(c37, "%s === __M37" % M37) is True)
rec('v1.8.37 수신: 상대 말풍선 DOM도 그대로', js(c37, "%s === __D37" % D37) is True)
rec('v1.8.37 수신: 시간 줄(.msg-meta)만 다시 그림', js(c37, "%s.querySelector('.msg-meta') !== __META37" % M37) is True)
rec('v1.8.37 수신: 말풍선 수 그대로', _count37(c37, '#noteList .msg') == 2)
rec('v1.8.37 수신: 서버에서 다시 받지 않음(브로드캐스트만으로)', _pulls37(c37) == [], _pulls37(c37))
rec('v1.8.37 수신: 저장은 다음 차례로 미룸', js(c37, "CoupleBoardApp._debug.save.queued()") is True)
js(c37, "CoupleBoardApp._debug.save.flush()")
rec('v1.8.37 수신: flush하면 폰에도 남음',
    js(c37, "(localStorage.getItem('couple-board:data:v1') || '').replace(/ /g, '').indexOf('\"도리\":%d') >= 0" % T37) is True,
    js(c37, "localStorage.getItem('couple-board:data:v1')"))
rec('v1.8.37 수신: 폰 저장값으로도 읽음 확인',
    js(c37, "CoupleBoardApp._debug.chat.readAt('도리')") == T37)

# --- 옛 값은 후퇴시키지 않는다 · 내 이름·모르는 이름은 무시 ---
rec('v1.8.37 옛 값: 처리하지 않음',
    js(c37, "CoupleBoardApp._debug.realtime.peerRead({ user: '도리', at: %d })" % (T37 - 5000)) is False)
rec('v1.8.37 옛 값: 읽음 시각 그대로',
    js(c37, "CoupleBoardApp._debug.chat.readAt('도리')") == T37)
rec('v1.8.37 옛 값: 같은 값도 되풀이하지 않음',
    js(c37, "CoupleBoardApp._debug.realtime.peerRead({ user: '도리', at: %d })" % T37) is False)
rec('v1.8.37 이름: 내 이름(다른 기기)은 무시',
    js(c37, "CoupleBoardApp._debug.realtime.peerRead({ user: '모고도리', at: %d })" % (T37 + 9000)) is False)
rec('v1.8.37 이름: 모르는 이름은 무시',
    js(c37, "CoupleBoardApp._debug.realtime.peerRead({ user: '아무개', at: %d })" % (T37 + 9000)) is False)
rec('v1.8.37 값: 0·빈 값은 무시',
    js(c37, "CoupleBoardApp._debug.realtime.peerRead({ user: '도리', at: 0 })") is False
    and js(c37, "CoupleBoardApp._debug.realtime.peerRead({})") is False
    and js(c37, "CoupleBoardApp._debug.realtime.peerRead(null)") is False)
rec('v1.8.37 값: 내 이름 값은 안 바뀜', js(c37, "CoupleBoardApp._debug.chat.readAt('모고도리')") == 0)

# --- 채팅을 보고 있는 중에 상대 쪽지를 받으면 'read'를 바로 보낸다 ---
js(c37, "CoupleBoardApp._debug.setBoard({ notes: [{ id: 'd38', author: '도리', text: '먼저 온 글',"
        " createdAt: %d, updatedAt: %d }], chatRead: {} });" % (T37, T37))
js(c37, "__WS__[0].sent = [];")
feed(c37, {'type': 'broadcast', 'event': 'note', 'payload':
          {'user': '도리', 'sentAt': T37 + 1000, 'clickAt': T37 + 900,
           'item': {'id': 'd39', 'author': '도리', 'text': '보고 있는 중에 온 글',
                    'createdAt': T37 + 2000, 'updatedAt': T37 + 2000}}})
_reads = _reads37(c37)
rec('v1.8.37 송신: 보고 있는 중 받은 쪽지는 바로 읽음 처리',
    js(c37, "CoupleBoardApp._debug.chat.readAt('모고도리')") == T37 + 2000,
    js(c37, "CoupleBoardApp._debug.chat.readAt('모고도리')"))
rec('v1.8.37 송신: read 브로드캐스트가 바로 나감', len(_reads) == 1, _reads)
rec('v1.8.37 송신: 값은 내 이름 + 읽은 쪽지 시각', bool(_reads) and
    _reads[0].get('user') == '모고도리' and _reads[0].get('at') == T37 + 2000, _reads)
rec('v1.8.37 송신: 보드 내용은 싣지 않음(user·at만)', bool(_reads) and sorted(_reads[0].keys()) == ['at', 'user'],
    _reads)
rec('v1.8.37 송신: 읽음 시각 저장도 예약', js(c37, "CoupleBoardApp._debug.chat.readPending()") is True)

# --- 읽음 시각만 바뀌었으면 내려받지 않고 올리기만 한다 ---
# 지금 보드를 서버에 한 번 올려 구간 지문(sigs)을 맞춰 둔다(이후에는 읽음 시각만 바뀐다).
js(c37, "CoupleBoardApp._debug.setBoard({ notes: [{ id: 'd40', author: '도리', text: '새 글',"
        " createdAt: %d, updatedAt: %d }], chatRead: { '모고도리': %d } });"
   % (T37 + 4000, T37 + 4000, T37 + 2000))
js(c37, "__STAMP__ = '[{\"updated_at\":\"2026-12-01T01:00:00.000+00:00\"}]';"
        " __BOARD__ = '[{\"updated_at\":\"2026-12-01T01:00:00.000+00:00\",\"data\":{}}]';")
run(c37, "CoupleBoardApp._debug.sync.now({ silent: true, force: true })")
rec('v1.8.37 저장 준비: 서버와 보드를 맞춤(구간 지문 기록)',
    js(c37, "JSON.stringify(CoupleBoardApp._debug.sync.sigs())") != 'null',
    js(c37, "JSON.stringify(CoupleBoardApp._debug.sync.sigs())"))
js(c37, "CoupleBoardApp._debug.chat.mark();")
rec('v1.8.37 저장: 새 쪽지가 없으면 예약하지 않음',
    js(c37, "CoupleBoardApp._debug.chat.readPending()") is False)
# 새 쪽지를 읽으면 읽음 시각만 앞으로 가고, 저장은 뒤에서 조용히
js(c37, "CoupleBoardApp._debug.setBoard({ notes: [{ id: 'd40', author: '도리', text: '새 글',"
        " createdAt: %d, updatedAt: %d }], chatRead: { '모고도리': %d } }); __FETCH__ = []; __WS__[0].sent = [];"
   % (T37 + 4000, T37 + 4000, T37 + 2000))
js(c37, "CoupleBoardApp._debug.chat.mark();")
rec('v1.8.37 저장: 읽으면 읽음 시각이 앞으로', js(c37, "CoupleBoardApp._debug.chat.readAt('모고도리')") == T37 + 4000)
rec('v1.8.37 저장: 저장 예약(readPending)', js(c37, "CoupleBoardApp._debug.chat.readPending()") is True)
rec('v1.8.37 저장: 예약 중에는 확인을 미룸(전체 재조회 아님)',
    js(c37, "CoupleBoardApp._debug.sync.light({ silent: true })") is False)
fire_timer(c37, 900)  # schedulePush 타이머
for _ in range(6):
    drain(c37)
_calls37 = json.loads(js(c37, "JSON.stringify(__FETCH__)"))
rec('v1.8.37 저장: 서버 시각만 확인(전체 보드 내려받지 않음)',
    len([x for x in _calls37 if 'dory_get_board_stamp' in x['url']]) == 1 and _pulls37(c37) == [],
    _calls37)
rec('v1.8.37 저장: 읽음 시각을 서버에 올림(upsert 1회)', len(_ups37(c37)) == 1, _ups37(c37))
rec('v1.8.37 저장: 올린 보드에 읽음 시각', bool(_ups37(c37)) and
    ('\"모고도리\":%d' % (T37 + 4000)) in _ups37(c37)[0]['body'].replace(' ', ''), _ups37(c37)[:1])
rec('v1.8.37 저장: 올린 뒤 예약이 풀림', js(c37, "CoupleBoardApp._debug.chat.readPending()") is False)
rec('v1.8.37 저장: 상태 live', js(c37, "CoupleBoardApp._debug.syncState()") == 'live',
    js(c37, "CoupleBoardApp._debug.syncState()"))

# --- 읽음(네 구간 그대로)만 바뀐 저장은 readOnly 힌트 → 상대는 받지 않는다 ---
_sync37 = [m['payload']['payload'] for m in broadcasts(c37)
           if (m.get('payload') or {}).get('event') == 'sync']
rec('v1.8.37 힌트: 읽음만 바뀐 저장은 changed 없음·readOnly', bool(_sync37) and
    _sync37[-1].get('changed') == [] and _sync37[-1].get('readOnly') is True, _sync37[-1] if _sync37 else '')


def _syncsig37(c):
    return json.loads(js(c, "(function(){ var b = CoupleBoardApp._debug.board(), at = 0;"
                           " b.notes.forEach(function(n){ if (n.updatedAt > at) at = n.updatedAt; });"
                           " return JSON.stringify({ at: at, n: b.notes.length }); })()"))


_sig37 = _syncsig37(c37)
rec('v1.8.37 힌트: 지울 1이 없으면 상대 신호를 건너뛴다(전체 재조회 없음)',
    js(c37, "CoupleBoardApp._debug.sync.covered({ readOnly: true, notesAt: %d, noteCount: %d })"
       % (_sig37['at'], _sig37['n'])) is True)
js(c37, "CoupleBoardApp._debug.setBoard({ notes: [{ id: 'm41', author: '모고도리', text: '안 읽힌 글',"
        " createdAt: %d, updatedAt: %d }], chatRead: {} });" % (T37 + 6000, T37 + 6000))
rec('v1.8.37 힌트: 내 쪽지에 1이 남아 있으면 받아 본다(전체 확인)',
    js(c37, "CoupleBoardApp._debug.sync.covered({ readOnly: true, notesAt: %d, noteCount: %d })"
       % (T37 + 6000, 1)) is False)
js(c37, "__FETCH__ = [];")
feed(c37, {'type': 'broadcast', 'event': 'sync', 'payload': {
    'user': '도리', 'at': 1, 'changed': [], 'readOnly': True, 'notesAt': T37 + 6000, 'noteCount': 1,
    'stamp': '2026-12-02T06:00:00.000+00:00'}})
drain(c37)
rec('v1.8.37 힌트: 1이 남아 있으면 상대 신호에 전체 확인 1회', len(_pulls37(c37)) == 1, _pulls37(c37))
rec('v1.8.37 힌트: 예전 신호(힌트 없음)는 그대로 전체 확인',
    js(c37, "CoupleBoardApp._debug.sync.covered({ user: '도리' })") is False)

# --- 쪽지를 보내면 읽음 저장을 겸한다(따로 예약하지 않음) ---
js(c37, "CoupleBoardApp._debug.setTab('notes'); __WS__[0].sent = [];")
js(c37, "CoupleBoardApp._debug.setBoard({ notes: [{ id: 'd42', author: '도리', text: '답장할 글',"
        " createdAt: %d, updatedAt: %d }], chatRead: { '모고도리': %d } });" % (T37 + 8000, T37 + 8000, T37 + 8000))
js(c37, "document.getElementById('noteText').value = '보낸다';"
        " document.getElementById('noteForm').dispatchEvent({ type: 'submit' });")
drain(c37)
rec('v1.8.37 보내기: 읽음 시각은 내 쪽지까지 앞으로',
    js(c37, "CoupleBoardApp._debug.chat.readAt('모고도리')") >= T37 + 8000)
rec('v1.8.37 보내기: 읽음 저장을 따로 예약하지 않음(쪽지 저장이 겸함)',
    js(c37, "CoupleBoardApp._debug.chat.readPending()") is False)
_reads42 = _reads37(c37)
rec('v1.8.37 보내기: 읽음 신호도 함께 나감(상대 1 정리)', len(_reads42) >= 1, _reads42)

# --- typing에 실린 readAt도 읽음으로 반영한다 ---
js(c37, "CoupleBoardApp._debug.setBoard({ notes: [{ id: 'm43', author: '모고도리', text: '안 읽힌 글',"
        " createdAt: %d, updatedAt: %d }], chatRead: { '모고도리': %d, '도리': 0 } });"
   % (T37 + 9000, T37 + 9000, T37 + 9000))
js(c37, "CoupleBoardApp._debug.setTab('notes');")
rec('v1.8.37 typing 준비: sent 1개', _count37(c37, '#noteList .msg-status[data-state=\"sent\"]') == 1)
feed(c37, {'type': 'broadcast', 'event': 'typing', 'payload':
          {'user': '도리', 'typing': True, 'readAt': T37 + 9000}})
rec('v1.8.37 typing: 실린 읽음 시각도 반영', js(c37, "CoupleBoardApp._debug.chat.readAt('도리')") == T37 + 9000,
    js(c37, "CoupleBoardApp._debug.chat.readAt('도리')"))
rec('v1.8.37 typing: sent 표시도 함께 사라짐', _count37(c37, '#noteList .msg-status[data-state=\"sent\"]') == 0)
rec('v1.8.37 typing: 입력 중 표시도 그대로', js(c37, "CoupleBoardApp._debug.realtime.peer.on()") is True)
feed(c37, {'type': 'broadcast', 'event': 'typing', 'payload': {'user': '도리', 'typing': False}})
rec('v1.8.37 typing: 끄는 신호에는 읽음 없음(그대로)',
    js(c37, "CoupleBoardApp._debug.chat.readAt('도리')") == T37 + 9000)
js(c37, "__WS__[0].sent = []; document.getElementById('noteText').value = '답장 중';"
        " CoupleBoardApp._debug.realtime.typing.input();")
_ty37 = [m['payload']['payload'] for m in broadcasts(c37)
         if (m.get('payload') or {}).get('event') == 'typing']
rec('v1.8.37 typing 송신: 내 읽음 시각을 함께 실음', bool(_ty37) and _ty37[-1].get('readAt') == T37 + 9000,
    _ty37)
rec('v1.8.37 typing 송신: 이름·입력 중도 그대로', bool(_ty37) and _ty37[-1].get('user') == '모고도리'
    and _ty37[-1].get('typing') is True, _ty37)

# --- 붙을 때: 쪽지 화면을 보고 있으면 읽은 위치를 한 번 알린다 ---
PRE37B = ("try { localStorage.setItem('couple-board:config:v1', JSON.stringify({ userManual: true, user: '모고도리',"
          " lastSyncAt: 0, supa: { url: 'https://testproj.supabase.co',"
          " key: 'anon-key-for-test-0123456789abcdef', room: 'read-room-37b' } }));"
          " localStorage.setItem('couple-board:data:v1', JSON.stringify({ shopping: [], plans: [],"
          " anniversaries: [], notes: [{ id: 'd44', author: '도리', text: '지난 글', createdAt: %d,"
          " updatedAt: %d }], chatRead: { '모고도리': %d } }));"
          " localStorage.setItem('couple-board:start-tab:v1', 'last'); localStorage.setItem('couple-board:tab:v1', 'notes'); } catch (e) {}" % (T37, T37, T37))
c37b = boot_rt(PRE37B)
open_ws(c37b)
reply_ok(c37b)
_ann37 = _reads37(c37b)
rec('v1.8.37 붙을 때: 읽은 위치를 한 번 알림', len(_ann37) >= 1 and _ann37[0].get('at') >= T37,
    _ann37)
rec('v1.8.37 붙을 때: 내 이름으로 보냄', bool(_ann37) and _ann37[0].get('user') == '모고도리', _ann37)
rec('v1.8.37 붙을 때: 보드 내용 없음', bool(_ann37) and sorted(_ann37[0].keys()) == ['at', 'user'], _ann37)
PRE37C = ("try { localStorage.setItem('couple-board:config:v1', JSON.stringify({ userManual: true, user: '모고도리',"
          " lastSyncAt: 0, supa: { url: 'https://testproj.supabase.co',"
          " key: 'anon-key-for-test-0123456789abcdef', room: 'read-room-37c' } }));"
          " localStorage.setItem('couple-board:start-tab:v1', 'last'); localStorage.setItem('couple-board:tab:v1', 'shopping'); } catch (e) {}")
c37c = boot_rt(PRE37C)
open_ws(c37c)
reply_ok(c37c)
rec('v1.8.37 붙을 때: 쪽지 화면이 아니면 알리지 않음', _reads37(c37c) == [], _reads37(c37c))

# ---------------------------------------------------------------------------
# v1.8.39: 설정 탭 좌우 2열(현재 사용자·화면 테마) · 한 화면 배치
# ---------------------------------------------------------------------------
c39 = boot(dict(DATA_SAVED), hash_='#tab=settings')
rec('v1.8.39 설정: 두 칸 묶음(.settings-pair)',
    js(c39, "!!document.querySelector('#view-settings .settings-pair')") is True)
rec('v1.8.39 설정: 정확히 두 섹션',
    js(c39, "document.querySelectorAll('#view-settings .settings-pair .section').length") == 2,
    js(c39, "document.querySelectorAll('#view-settings .settings-pair .section').length"))
rec('v1.8.39 설정: 왼쪽 현재 사용자 · 오른쪽 화면 테마',
    js(c39, "(function(){var s=document.querySelectorAll('#view-settings .settings-pair .section');"
           " return s.length === 2 && !!s[0].querySelector('#userSwitch') && !s[0].querySelector('#themeSwitch')"
           " && !!s[1].querySelector('#themeSwitch') && !s[1].querySelector('#userSwitch');})()") is True)
rec('v1.8.39 설정: data-user 2개·data-theme-opt 3개 그대로',
    js(c39, "document.querySelectorAll('#view-settings .settings-pair [data-user]').length") == 2 and
    js(c39, "document.querySelectorAll('#view-settings .settings-pair [data-theme-opt]').length") == 3)
rec('v1.8.39 설정: role=group·aria-label 유지',
    js(c39, "document.getElementById('userSwitch').getAttribute('role')") == 'group' and
    js(c39, "document.getElementById('userSwitch').getAttribute('aria-label')") == '현재 사용자' and
    js(c39, "document.getElementById('themeSwitch').getAttribute('aria-label')") == '화면 테마')
rec('v1.8.39 설정: 처음 안내는 두 칸에 맞는 짧은 문구',
    js(c39, "document.getElementById('userHint').textContent") == '기기로 자동 선택' and
    js(c39, "document.getElementById('themeHint').textContent") == '기기 설정을 따라가요',
    js(c39, "document.getElementById('userHint').textContent") + ' / ' +
    js(c39, "document.getElementById('themeHint').textContent"))

# 두 칸에서도 선택은 예전 그대로 동작한다
c39.eval("document.querySelector('#userSwitch [data-user=\"도리\"]').click()")
drain(c39)
rec('v1.8.39 설정: 사용자를 도리로 바꾸면 aria-pressed',
    js(c39, "document.querySelector('#userSwitch [data-user=\"도리\"]').getAttribute('aria-pressed')") == 'true'
    and js(c39, "document.querySelector('#userSwitch [data-user=\"모고도리\"]').getAttribute('aria-pressed')") == 'false')
_cfg39 = json.loads(js(c39, "localStorage.getItem('couple-board:config:v1')") or '{}')
rec('v1.8.39 설정: 사용자 선택이 저장됨', _cfg39.get('user') == '도리' and _cfg39.get('userManual') is True, _cfg39)
rec('v1.8.39 설정: 안내도 짧은 직접 선택으로',
    js(c39, "document.getElementById('userHint').textContent") == '직접 선택함',
    js(c39, "document.getElementById('userHint').textContent"))
c39.eval("document.querySelector('#themeSwitch [data-theme-opt=\"dark\"]').click()")
drain(c39)
rec('v1.8.39 설정: 다크 테마 적용',
    js(c39, "document.documentElement.getAttribute('data-theme')") == 'dark',
    js(c39, "document.documentElement.getAttribute('data-theme')"))
rec('v1.8.39 설정: 테마 안내도 짧은 한 줄',
    js(c39, "document.getElementById('themeHint').textContent") == '항상 어두운 화면',
    js(c39, "document.getElementById('themeHint').textContent"))
rec('v1.8.39 설정: 버전 칸은 맨 아래 그대로',
    js(c39, "document.getElementById('myVersionValue').textContent") == APP_VER and
    js(c39, "!!document.querySelector('#versionSection')") is True)

# ---------------------------------------------------------------------------
# v1.8.40: 쪽지 상태를 동그라미 체크 3단계로 — pending → sent → read
#   (구글 메시지식: 빈 원 1개 + ✓ / 빈 원 2개 + ✓✓ / 채운 원 2개 + ✓✓)
# ---------------------------------------------------------------------------
PRE40 = ("try { localStorage.setItem('couple-board:config:v1', JSON.stringify({ userManual: true, user: '모고도리',"
         " lastSyncAt: 0, supa: { url: 'https://testproj.supabase.co',"
         " key: 'anon-key-for-test-0123456789abcdef', room: 'status-room-40' } }));"
         " localStorage.setItem('couple-board:start-tab:v1', 'last'); localStorage.setItem('couple-board:tab:v1', 'notes'); } catch (e) {}")


def status40(c, nid):
    """말풍선 하나의 .msg-status 상태(pending·sent·read, 없으면 '')."""
    return js(c, "(function(){var n=document.querySelector('#noteList .msg[data-note-id=\"%s\"]');"
                 "var s=n&&n.querySelector('.msg-status'); return s? s.getAttribute('data-state'):'';})()" % nid)


def shape40(c, nid):
    """상태 아이콘의 (동그라미 수, 체크 수, 앞/뒤 원 수)."""
    return js(c, "(function(){var n=document.querySelector('#noteList .msg[data-note-id=\"%s\"] .msg-status');"
                 "if(!n) return ''; return n.querySelectorAll('circle').length+'/'+"
                 "n.querySelectorAll('path').length+'/'+n.querySelectorAll('circle.front').length;})()" % nid)


def label40(c, nid):
    return js(c, "(function(){var n=document.querySelector('#noteList .msg[data-note-id=\"%s\"] .msg-status');"
                 "return n? n.getAttribute('aria-label'):'';})()" % nid)


c40 = boot_rt(PRE40)
open_ws(c40)
reply_ok(c40)
T40 = 1700000500000
js(c40, "CoupleBoardApp._debug.setBoard({ notes: ["
        "{ id: 's40', author: '모고도리', text: '내 쪽지', createdAt: %d, updatedAt: %d },"
        "{ id: 't40', author: '도리', text: '도리 쪽지', createdAt: %d, updatedAt: %d }"
        "], chatRead: {} });" % (T40, T40, T40 - 1000, T40 - 1000))

# ① 상대가 아직 안 읽은 내 쪽지 → 빈 원 2개 겹침 + ✓✓
rec('v1.8.40 sent: 내 쪽지 상태', status40(c40, 's40') == 'sent', status40(c40, 's40'))
rec('v1.8.40 sent: 빈 동그라미 2개·체크 2개·겹친 앞뒤 원', shape40(c40, 's40') == '2/2/1', shape40(c40, 's40'))
rec('v1.8.40 sent: 안내 문구', label40(c40, 's40') == '도리 님이 아직 읽지 않았어요', label40(c40, 's40'))
rec('v1.8.40 sent: title도 같은 문구',
    js(c40, "document.querySelector('#noteList .msg[data-note-id=\"s40\"] .msg-status').getAttribute('title')")
    == '도리 님이 아직 읽지 않았어요')
rec('v1.8.40 sent: role=img', js(c40, "document.querySelector('#noteList .msg-status').getAttribute('role')") == 'img')
rec('v1.8.40 sent: 인라인 SVG(네임스페이스)',
    js(c40, "document.querySelector('#noteList .msg-status svg').namespaceURI") == 'http://www.w3.org/2000/svg')
rec('v1.8.40 sent: 상대 쪽지에는 표시 없음', status40(c40, 't40') == '' and _count37(c40, '#noteList .msg-status') == 1,
    _count37(c40, '#noteList .msg-status'))
rec('v1.8.40 sent: 예전 노란 1·대기 글자 없음',
    _count37(c40, '#noteList .chat-unread') == 0 and _count37(c40, '#noteList .msg-pending') == 0)
rec('v1.8.40 sent: 시간은 그대로 남음', _count37(c40, '#noteList .msg-meta .time') == 2)

# ② 오프라인에서 보낸 쪽지 → 빈 원 1개 + ✓ (아직 서버 저장 전)
js(c40, "globalThis.navigator.onLine = false;")
js(c40, "document.getElementById('noteText').value = '연결되면 보내요';"
        " document.getElementById('noteForm').dispatchEvent({ type: 'submit' });")
drain(c40)
ID40 = js(c40, "(function(){var a=CoupleBoardApp._debug.board().notes; return a[a.length-1].id;})()")
AT40 = js(c40, "(function(){var a=CoupleBoardApp._debug.board().notes; return a[a.length-1].createdAt;})()")
rec('v1.8.40 대기: 대기열에 남음', js(c40, "CoupleBoardApp._debug.outbox.count()") == 1)
rec('v1.8.40 대기: pending 아이콘', status40(c40, ID40) == 'pending', status40(c40, ID40))
rec('v1.8.40 대기: 빈 동그라미 1개·체크 1개', shape40(c40, ID40) == '1/1/1', shape40(c40, ID40))
rec('v1.8.40 대기: 안내 문구',
    label40(c40, ID40) == '전송 대기 중 (연결되면 자동으로 보내요)', label40(c40, ID40))
rec('v1.8.40 대기: 다른 쪽지는 그대로 sent', status40(c40, 's40') == 'sent')

# ③ 연결되면 자동 전송 → 빈 원 2개(sent)로
js(c40, "globalThis.navigator.onLine = true; CoupleBoardApp._debug.outbox.flush();")
drain(c40)
rec('v1.8.40 전이: 대기열 비움', js(c40, "CoupleBoardApp._debug.outbox.count()") == 0)
rec('v1.8.40 전이: pending → sent', status40(c40, ID40) == 'sent', status40(c40, ID40))
rec('v1.8.40 전이: 동그라미 2개·체크 2개', shape40(c40, ID40) == '2/2/1', shape40(c40, ID40))
rec('v1.8.40 전이: 안내 문구', label40(c40, ID40) == '도리 님이 아직 읽지 않았어요', label40(c40, ID40))

# ④ 상대가 읽었다는 실시간 신호 → 채운 원 2개(read), 말풍선은 그대로 두고 시간 줄만 교체
js(c40, "__NODE40 = document.querySelector('#noteList .msg[data-note-id=\"%s\"]');"
        " __META40 = __NODE40.querySelector('.msg-meta');" % ID40)
feed(c40, {'type': 'broadcast', 'event': 'read', 'payload': {'user': '도리', 'at': AT40}})
rec('v1.8.40 읽음: 읽음 시각 반영', js(c40, "CoupleBoardApp._debug.chat.readAt('도리')") == AT40)
rec('v1.8.40 읽음: sent → read', status40(c40, ID40) == 'read', status40(c40, ID40))
rec('v1.8.40 읽음: 채운 원 2개·체크 2개·앞뒤 원', shape40(c40, ID40) == '2/2/1', shape40(c40, ID40))
rec('v1.8.40 읽음: 안내 문구', label40(c40, ID40) == '도리 님이 읽었어요', label40(c40, ID40))
rec('v1.8.40 읽음: 말풍선 DOM 그대로(전체 다시 그리지 않음)',
    js(c40, "document.querySelector('#noteList .msg[data-note-id=\"%s\"]') === __NODE40" % ID40) is True)
rec('v1.8.40 읽음: 시간 줄만 다시 그림',
    js(c40, "__NODE40.querySelector('.msg-meta') !== __META40") is True)
rec('v1.8.40 읽음: 말풍선 수 그대로', _count37(c40, '#noteList .msg') == 3)
# 다시 그려도 같은 상태
js(c40, "CoupleBoardApp._debug.setTab('shopping'); CoupleBoardApp._debug.setTab('notes');")
rec('v1.8.40 읽음: 다시 그려도 read', status40(c40, ID40) == 'read', status40(c40, ID40))
rec('v1.8.40 표시: 페이지 어디에도 예전 1·대기 글자 없음',
    _count37(c40, '.chat-unread') == 0 and _count37(c40, '.msg-pending') == 0)


# ---------------------------------------------------------------------------
# v1.8.41: 상대가 답장·입력 중이면 앞선 내 쪽지를 바로 읽음으로
#   read 브로드캐스트가 없어도 쪽지(note)·입력 중(typing) 신호만으로 read가 된다
# ---------------------------------------------------------------------------
PRE41 = ("try { localStorage.setItem('couple-board:config:v1', JSON.stringify({ userManual: true, user: '모고도리',"
         " lastSyncAt: 0, supa: { url: 'https://testproj.supabase.co',"
         " key: 'anon-key-for-test-0123456789abcdef', room: 'read-reply-room-41' } }));"
         " localStorage.setItem('couple-board:start-tab:v1', 'last'); localStorage.setItem('couple-board:tab:v1', 'notes'); } catch (e) {}")
c41 = boot_rt(PRE41)
open_ws(c41)
reply_ok(c41)
rec('v1.8.41 준비: Realtime 붙음', js(c41, "CoupleBoardApp._debug.realtime.state()") == 'joined',
    js(c41, "CoupleBoardApp._debug.realtime.state()"))

T41 = 1700000900000
js(c41, "CoupleBoardApp._debug.setTab('notes')")
js(c41, "CoupleBoardApp._debug.setBoard({ notes: ["
        "{ id: 'm41', author: '모고도리', text: '먼저 보낸 쪽지', createdAt: %d, updatedAt: %d },"
        "{ id: 'm41b', author: '모고도리', text: '그다음 쪽지', createdAt: %d, updatedAt: %d }"
        "], chatRead: {} });" % (T41, T41, T41 + 1000, T41 + 1000))
rec('v1.8.41 시작: 내 쪽지 둘 다 안 읽음(sent)',
    _count37(c41, '#noteList .msg-status[data-state=\"sent\"]') == 2,
    js(c41, "document.getElementById('noteList').textContent"))
rec('v1.8.41 시작: 상대 읽음 시각 0', js(c41, "CoupleBoardApp._debug.chat.readAt('도리')") == 0)
js(c41, "__N41 = document.querySelector('#noteList .msg[data-note-id=\"m41\"]');"
        " __META41 = __N41.querySelector('.msg-meta'); __FETCH__ = [];")

# --- ① 상대 쪽지 하나만 도착(읽음 신호 없음) → 앞선 내 쪽지가 바로 read ---
REPLY41 = T41 + 2000
feed(c41, {'type': 'broadcast', 'event': 'note', 'payload': {'user': '도리', 'item': {
    'id': 'd41', 'author': '도리', 'text': '왔어?', 'createdAt': REPLY41, 'updatedAt': REPLY41}}})
rec('v1.8.41 답장: 상대 읽음 시각이 그 쪽지 작성 시각까지 올라감',
    js(c41, "CoupleBoardApp._debug.chat.readAt('도리')") == REPLY41,
    js(c41, "CoupleBoardApp._debug.chat.readAt('도리')"))
rec('v1.8.41 답장: 앞선 내 쪽지 둘 다 read(채운 원 2개)',
    _count37(c41, '#noteList .msg-status[data-state=\"read\"]') == 2
    and _count37(c41, '#noteList .msg-status[data-state=\"sent\"]') == 0,
    js(c41, "document.getElementById('noteList').textContent"))
rec('v1.8.41 답장: 읽음 아이콘은 채운 원 2개·체크',
    js(c41, "(function(){var n=document.querySelector('#noteList .msg[data-note-id=\"m41\"] .msg-status');"
            "return n? n.querySelectorAll('circle').length+'/'+n.querySelectorAll('path').length:'';})()") == '2/2')
rec('v1.8.41 답장: 말풍선 DOM 그대로(전체 다시 그리지 않음)',
    js(c41, "document.querySelector('#noteList .msg[data-note-id=\"m41\"]') === __N41") is True)
rec('v1.8.41 답장: 시간 줄(.msg-meta)만 다시 그림',
    js(c41, "__N41.querySelector('.msg-meta') !== __META41") is True)
rec('v1.8.41 답장: 새 쪽지도 바로 붙음(말풍선 3개)', _count37(c41, '#noteList .msg') == 3)
rec('v1.8.41 답장: 서버에서 다시 받지 않음(브로드캐스트만으로)', _pulls37(c41) == [], _pulls37(c41))
rec('v1.8.41 답장: 저장은 다음 차례로 미룸', js(c41, "CoupleBoardApp._debug.save.queued()") is True)
js(c41, "CoupleBoardApp._debug.save.flush()")
rec('v1.8.41 답장: 폰 저장에도 상대 읽음 시각이 남음',
    js(c41, "(localStorage.getItem('couple-board:data:v1') || '').replace(/ /g, '')"
            ".indexOf('\"도리\":%d') >= 0" % REPLY41) is True,
    js(c41, "localStorage.getItem('couple-board:data:v1')"))

# --- ② 쪽지에 readAt이 실려 오면 더 큰 쪽을 쓴다 ---
js(c41, "CoupleBoardApp._debug.setBoard({ notes: ["
        "{ id: 'm41c', author: '모고도리', text: '또 보냄', createdAt: %d, updatedAt: %d }"
        "], chatRead: { '도리': 0 } });" % (T41 + 3000, T41 + 3000))
feed(c41, {'type': 'broadcast', 'event': 'note', 'payload': {'user': '도리', 'readAt': T41 + 9000, 'item': {
    'id': 'd41b', 'author': '도리', 'text': '읽고 씀', 'createdAt': T41 + 4000, 'updatedAt': T41 + 4000}}})
rec('v1.8.41 readAt: 쪽지에 실린 읽음 시각이 더 크면 그 값을 쓴다',
    js(c41, "CoupleBoardApp._debug.chat.readAt('도리')") == T41 + 9000,
    js(c41, "CoupleBoardApp._debug.chat.readAt('도리')"))
rec('v1.8.41 readAt: 내 쪽지도 read', status40(c41, 'm41c') == 'read', status40(c41, 'm41c'))

# --- ③ 모르는 이름의 쪽지는 읽음 시각을 건드리지 않는다 ---
feed(c41, {'type': 'broadcast', 'event': 'note', 'payload': {'user': '아무개', 'item': {
    'id': 'd41c', 'author': '아무개', 'text': '몰라', 'createdAt': T41 + 99000, 'updatedAt': T41 + 99000}}})
rec('v1.8.41 이름: 모르는 이름은 상대 읽음 시각 그대로',
    js(c41, "CoupleBoardApp._debug.chat.readAt('도리')") == T41 + 9000,
    js(c41, "CoupleBoardApp._debug.chat.readAt('도리')"))
rec('v1.8.41 이름: 읽음 시각에 모르는 이름의 키가 생기지 않음',
    sorted(json.loads(js(c41, "JSON.stringify(Object.keys(CoupleBoardApp._debug.board().chatRead || {}))")))
    == ['도리', '모고도리'],
    js(c41, "JSON.stringify(Object.keys(CoupleBoardApp._debug.board().chatRead || {}))"))

# --- ④ readAt 없는 구버전 입력 중 → 1초 전까지 읽음 / 방금 보낸 것은 그대로 ---
js(c41, "globalThis.__NOW41 = %d; globalThis.__realNow41 = Date.now;"
        " Date.now = function () { return globalThis.__NOW41; };" % (T41 + 100000))
js(c41, "CoupleBoardApp._debug.setBoard({ notes: ["
        "{ id: 'old41', author: '모고도리', text: '조금 전에 보냄', createdAt: %d, updatedAt: %d },"
        "{ id: 'new41', author: '모고도리', text: '방금 보냄', createdAt: %d, updatedAt: %d }"
        "], chatRead: {} });" % (T41 + 95000, T41 + 95000, T41 + 99900, T41 + 99900))
rec('v1.8.41 입력 중 준비: 둘 다 sent',
    _count37(c41, '#noteList .msg-status[data-state=\"sent\"]') == 2,
    _count37(c41, '#noteList .msg-status[data-state=\"sent\"]'))
feed(c41, {'type': 'broadcast', 'event': 'typing', 'payload': {'user': '도리', 'typing': True}})
rec('v1.8.41 readAt 없는 구버전 입력 중: 1초 전까지 읽음으로 올림',
    js(c41, "CoupleBoardApp._debug.chat.readAt('도리')") == T41 + 99000,
    js(c41, "CoupleBoardApp._debug.chat.readAt('도리')"))
rec('v1.8.41 readAt 없는 구버전 입력 중: 조금 전 내 쪽지는 read',
    status40(c41, 'old41') == 'read', status40(c41, 'old41'))
rec('v1.8.41 readAt 없는 구버전 입력 중: 방금 보낸 쪽지는 그대로 sent',
    status40(c41, 'new41') == 'sent', status40(c41, 'new41'))
rec('v1.8.41 입력 중: \'…\' 말풍선은 그대로', js(c41, "CoupleBoardApp._debug.realtime.peer.on()") is True)
js(c41, "Date.now = globalThis.__realNow41;")
feed(c41, {'type': 'broadcast', 'event': 'typing', 'payload': {'user': '도리', 'typing': False}})
fire_timer(c41, 800)  # v1.9.10: 0.8초 뒤 접힘
rec('v1.8.41 입력 그침: 읽음 시각은 그대로',
    js(c41, "CoupleBoardApp._debug.chat.readAt('도리')") == T41 + 99000)
rec('v1.8.41 입력 그침: 말풍선도 사라짐', js(c41, "CoupleBoardApp._debug.realtime.peer.on()") is False)

# --- ⑤ 보낼 때 내 읽음 시각(readAt)을 함께 싣는다 ---
js(c41, "CoupleBoardApp._debug.setBoard({ notes: [], chatRead: { '모고도리': %d } });" % (T41 + 88000))
js(c41, "__WS__[0].sent = [];"
        " CoupleBoardApp._debug.realtime.sendNote({ id: 'x41', author: '모고도리', text: '보냄',"
        " createdAt: %d, updatedAt: %d });" % (T41 + 200000, T41 + 200000))
_note41 = [m['payload']['payload'] for m in broadcasts(c41)
           if (m.get('payload') or {}).get('event') == 'note']
rec('v1.8.41 보내기: 내 읽음 시각을 readAt으로 함께 실음',
    bool(_note41) and _note41[-1].get('readAt') == T41 + 88000, _note41)
rec('v1.8.41 보내기: 쪽지·보낸 사람은 그대로',
    bool(_note41) and _note41[-1].get('user') == '모고도리'
    and (_note41[-1].get('item') or {}).get('id') == 'x41', _note41)


# ---------------------------------------------------------------------------
# v1.8.42: 사진 버튼 → 📷 사진 촬영 / 🖼️ 앨범에서 선택 메뉴
#   · 📷을 누르면 입력줄 위에 메뉴가 뜨고, 바깥 클릭·Escape·탭 이동·항목 선택에 닫힌다
#   · 촬영은 #noteCameraInput(capture=environment), 앨범은 #notePhoto(multiple)를 연다
#   · 촬영한 사진도 pickNotePhotos()를 타서 고른 즉시 미리보기 칸이 생긴다
#   · 6장이 차 있으면 메뉴를 열지 않고 안내 토스트만 띄운다
# ---------------------------------------------------------------------------
PRE42 = ("try { localStorage.setItem('couple-board:config:v1', JSON.stringify({ userManual: true, user: '모고도리',"
         " lastSyncAt: 0, supa: { url: 'https://testproj.supabase.co',"
         " key: 'anon-key-for-test-0123456789abcdef', room: 'photo-menu-room-42' } }));"
         " localStorage.setItem('couple-board:start-tab:v1', 'last'); localStorage.setItem('couple-board:tab:v1', 'notes'); } catch (e) {}")
c42 = boot_rt(PRE42)
run(c42, "CoupleBoardApp._debug.setTab('notes')")


def menu42(c=None):
    c = c or c42
    return js(c, "(function(){var m=document.getElementById('notePhotoMenu'); return !!m && !m.hidden;})()")


def aria42(attr, c=None):
    c = c or c42
    return js(c, "document.getElementById('notePhotoBtn').getAttribute('%s')" % attr)


rec('v1.8.42 준비: 쪽지 탭', js(c42, "CoupleBoardApp._debug.tab()") == 'notes')
rec('v1.8.42 준비: 메뉴는 처음엔 닫혀 있음', menu42() is False)
rec('v1.8.42 준비: 메뉴는 role=menu',
    js(c42, "document.getElementById('notePhotoMenu').getAttribute('role')") == 'menu')
rec('v1.8.42 준비: 사진 버튼이 메뉴를 연다는 표시', aria42('aria-haspopup') == 'menu')
rec('v1.8.42 준비: 사진 버튼 aria-expanded=false', aria42('aria-expanded') == 'false')
rec('v1.8.42 → v1.8.95 준비: 메뉴 항목 셋(촬영·앨범·내 위치)',
    js(c42, "document.getElementById('notePhotoMenu').querySelectorAll('[role=\"menuitem\"]').length") == 3)
rec('v1.8.95 준비: 세 번째 항목은 내 위치 보내기',
    js(c42, "document.getElementById('notePhotoMenu').querySelectorAll('[role=\"menuitem\"]')[2].id + '|' + document.getElementById('noteLocBtn').textContent") == 'noteLocBtn|내 위치 보내기')
rec('v1.8.95 준비: 내 위치는 메뉴 항목, 입력줄 버튼 이름은 사진·위치',
    js(c42, "document.getElementById('noteLocBtn').className + '|' + document.getElementById('notePhotoBtn').getAttribute('aria-label')") == 'photo-menu-item|사진·위치 붙이기')
rec('v1.8.42 준비: 촬영 항목 글자',
    js(c42, "document.getElementById('notePhotoCamBtn').textContent") == '사진 촬영')
rec('v1.8.42 준비: 앨범 항목 글자',
    js(c42, "document.getElementById('notePhotoAlbumBtn').textContent") == '앨범에서 선택')
rec('v1.8.42 준비: 카메라 입력은 capture=environment',
    js(c42, "document.getElementById('noteCameraInput').getAttribute('capture')") == 'environment')
rec('v1.8.42 준비: 카메라 입력은 file·image/*',
    js(c42, "document.getElementById('noteCameraInput').getAttribute('type')") == 'file'
    and js(c42, "document.getElementById('noteCameraInput').getAttribute('accept')") == 'image/*')
rec('v1.8.42 준비: 앨범 입력은 여러 장', js(c42, "document.getElementById('notePhoto').hasAttribute('multiple')") is True)
rec('v1.8.42 준비: 앨범 입력에는 capture 없음',
    js(c42, "document.getElementById('notePhoto').hasAttribute('capture')") is False)

# --- ① 📷을 누르면 메뉴가 열리고, 다시 누르면 닫힌다 ---
js(c42, "document.getElementById('notePhotoBtn').click()")
rec('v1.8.42 열기: 📷을 누르면 메뉴가 뜬다', menu42() is True)
rec('v1.8.42 열기: aria-expanded=true', aria42('aria-expanded') == 'true')
js(c42, "document.getElementById('notePhotoBtn').click()")
rec('v1.8.42 열기: 다시 누르면 닫힌다', menu42() is False)
rec('v1.8.42 열기: aria-expanded=false로 돌아옴', aria42('aria-expanded') == 'false')

# --- ② 바깥(대화 목록)을 누르면 닫힌다 / 메뉴 안을 눌러도 그대로 ---
js(c42, "document.getElementById('notePhotoBtn').click();"
        " document.dispatchEvent({ type: 'click', target: document.getElementById('noteList') });")
rec('v1.8.42 바깥: 대화 목록을 누르면 닫힌다', menu42() is False)
js(c42, "document.getElementById('notePhotoBtn').click();"
        " document.dispatchEvent({ type: 'click', target: document.getElementById('notePhotoMenu') });")
rec('v1.8.42 바깥: 메뉴 안을 누르면 닫히지 않는다', menu42() is True)
js(c42, "document.dispatchEvent({ type: 'click', target: document.getElementById('noteText') });")
rec('v1.8.42 바깥: 입력칸을 눌러도 닫힌다', menu42() is False)

# --- ③ Escape ---
js(c42, "document.getElementById('notePhotoBtn').click();"
        " document.dispatchEvent({ type: 'keydown', key: 'Escape' });")
rec('v1.8.42 Escape: 메뉴가 닫힌다', menu42() is False)
rec('v1.8.42 Escape: 쪽지 탭은 그대로', js(c42, "CoupleBoardApp._debug.tab()") == 'notes')

# --- ④ 다른 탭으로 가면 닫힌다 ---
js(c42, "document.getElementById('notePhotoBtn').click()")
rec('v1.8.42 탭: 옮기기 전에는 열려 있음', menu42() is True)
js(c42, "CoupleBoardApp._debug.setTab('shopping')")
rec('v1.8.42 탭: 다른 탭으로 가면 닫힌다', menu42() is False)
rec('v1.8.42 탭: 이동한 탭은 할 일', js(c42, "CoupleBoardApp._debug.tab()") == 'shopping')
run(c42, "CoupleBoardApp._debug.setTab('notes')")

# --- ⑤ 📷 사진 촬영 → 카메라 입력 / 🖼️ 앨범에서 선택 → 앨범 입력 ---
js(c42, "globalThis.__CAM42 = 0; globalThis.__ALB42 = 0;"
        " document.getElementById('noteCameraInput').addEventListener('click', function () { globalThis.__CAM42++; });"
        " document.getElementById('notePhoto').addEventListener('click', function () { globalThis.__ALB42++; });"
        " document.getElementById('notePhotoBtn').click();"
        " document.getElementById('notePhotoCamBtn').click();")
rec('v1.8.42 촬영: 카메라 입력을 연다', js(c42, "globalThis.__CAM42") == 1, js(c42, "globalThis.__CAM42"))
rec('v1.8.42 촬영: 앨범 입력은 열지 않는다', js(c42, "globalThis.__ALB42") == 0)
rec('v1.8.42 촬영: 메뉴는 닫힌다', menu42() is False)
js(c42, "document.getElementById('notePhotoBtn').click();"
        " document.getElementById('notePhotoAlbumBtn').click();")
rec('v1.8.42 앨범: 앨범 입력을 연다', js(c42, "globalThis.__ALB42") == 1, js(c42, "globalThis.__ALB42"))
rec('v1.8.42 앨범: 카메라 입력은 그대로', js(c42, "globalThis.__CAM42") == 1)
rec('v1.8.42 앨범: 메뉴는 닫힌다', menu42() is False)

# --- ⑥ 촬영한 사진도 pickNotePhotos()를 탄다(고른 즉시 미리보기 칸) ---
js(c42, "document.getElementById('noteCameraInput').files = [{ type: 'image/jpeg', size: 1200 }];"
        " document.getElementById('noteCameraInput').dispatchEvent({ type: 'change' });")
rec('v1.8.42 촬영 사진: 고른 즉시 미리보기 칸이 생긴다',
    js(c42, "document.querySelectorAll('#notePhotoPreview .strip-item').length") == 1,
    js(c42, "document.getElementById('notePhotoPreview').textContent"))
rec('v1.8.42 촬영 사진: 미리보기 줄이 보인다', js(c42, "document.getElementById('notePhotoPreview').hidden") is False)
rec('v1.8.42 촬영 사진: 처리 뒤 입력값을 비운다', js(c42, "document.getElementById('noteCameraInput').value") == '')
rec('v1.8.42 촬영 사진: 같은 길이라 사진 버튼 이름에 장수',
    js(c42, "document.getElementById('notePhotoBtn').getAttribute('aria-label')") == '사진 더 붙이기 (1/6)')
js(c42, "document.querySelectorAll('#notePhotoPreview .photo-remove')[0].click()")
rec('v1.8.42 촬영 사진: ×로 빼면 빈 줄로 돌아감',
    js(c42, "document.querySelectorAll('#notePhotoPreview .strip-item').length") == 0)

# --- ⑦ 6장이 차 있으면: v1.8.95부터 메뉴는 열고(위치는 보낼 수 있게) 사진 두 줄만 흐리게, 누르면 안내 ---
c42.eval("CoupleBoardApp._debug.pickNotePhotos([1,2,3,4,5,6].map(function (i) {"
         " return { type: 'image/jpeg', size: 1000 + i }; }));")
rec('v1.8.42 6장: 붙인 사진 6장(v1.8.64: 그림이 없는 칸은 화면에 숨기므로 붙인 수로 셈)',
    c42.eval("CoupleBoardApp._debug.noteStrip().length") == 6)
c42.eval("document.getElementById('toast').textContent = ''; document.getElementById('notePhotoBtn').click();")
rec('v1.8.95 6장: 메뉴는 열린다(위치 보내기용)', c42.eval("document.getElementById('notePhotoMenu').hidden") is False)
rec('v1.8.95 6장: 사진 두 줄은 흐리게, 위치는 그대로',
    c42.eval("[document.getElementById('notePhotoCamBtn').getAttribute('aria-disabled'), document.getElementById('notePhotoAlbumBtn').getAttribute('aria-disabled'), String(document.getElementById('noteLocBtn').getAttribute('aria-disabled'))].join('|')") == 'true|true|null')
c42.eval("document.getElementById('notePhotoCamBtn').click();")
rec('v1.8.42 6장: 촬영을 누르면 안내 토스트',
    c42.eval("document.getElementById('toast').textContent") == '사진은 한 장에 6장까지 붙일 수 있어요',
    c42.eval("document.getElementById('toast').textContent"))
rec('v1.8.42 6장: 누른 뒤 메뉴는 닫힘',
    c42.eval("document.getElementById('notePhotoBtn').getAttribute('aria-expanded')") == 'false')
rec('v1.8.42 6장: 카메라 입력은 열지 않는다', c42.eval("globalThis.__CAM42") == 1)
js(c42, "")

# --- v1.8.62: 사진 미리보기 칸이 업로드 뒤에 깜빡이지 않게 ---
def strip62(slot_js):
    return c42.eval("(function () { var s = " + slot_js + "; var r = CoupleBoardApp._debug.strip.showSrc(s);"
                    " return JSON.stringify({ r: r, shown: s.shown || '' }); })()")
_s62 = json.loads(strip62("{ src: 'data:image/webp;base64,AAA' }"))
rec('v1.8.62 미리보기 칸: 처음에는 지금 그림을 그대로', _s62['r'] == 'data:image/webp;base64,AAA', _s62)
_s62 = json.loads(strip62("{ src: 'https://x.supabase.co/storage/v1/object/public/board-photos/a/b.webp', shown: 'data:image/webp;base64,AAA' }"))
rec('v1.8.62 미리보기 칸: 업로드 뒤(https)에도 폰에 있는 그림을 계속 보여 줌(다시 받지 않음)',
    _s62['r'] == 'data:image/webp;base64,AAA', _s62)
_s62 = json.loads(strip62("{ src: 'data:image/webp;base64,BBB', shown: 'blob:thumb' }"))
rec('v1.8.62 미리보기 칸: 썸네일 → 고화질은 새 그림을 다 읽기 전까지 지난 그림 유지',
    _s62['r'] == 'blob:thumb', _s62)
_s62 = json.loads(strip62("{ src: 'data:image/webp;base64,AAA', shown: 'data:image/webp;base64,AAA', broken: true }"))
rec('v1.8.62 미리보기 칸: 못 그리는 사진은 그림 없음(대기 칸)', _s62['r'] == '', _s62)

# --- v1.8.63: 미리보기 칸에 '변환 중' 배지·흐림 없음 ---
c42.eval("CoupleBoardApp._debug.pickNotePhotos([{ type: 'image/jpeg', size: 2048 }]);")
rec('v1.8.63 미리보기 칸: 변환 중에도 \'변환 중\' 배지가 없다',
    c42.eval("document.querySelectorAll('#notePhotoPreview .strip-badge').length") == 0,
    c42.eval("document.getElementById('notePhotoPreview').textContent"))
rec('v1.8.63 미리보기 칸: 글자로 \'변환 중\'을 보여 주지 않는다',
    '변환 중' not in c42.eval("document.getElementById('notePhotoPreview').textContent"))

# --- v1.8.64: 그림이 아직 없는 칸은 숨기고, 모래시계도 없다 ---
c42.eval("CoupleBoardApp._debug.setNotePhotos([]);")
c42.eval("CoupleBoardApp._debug.pickNotePhotos([{ type: 'image/jpeg', size: 4096 }]);")
rec('v1.8.64 미리보기 줄: 그림이 아직 없는 칸은 그리지 않는다',
    c42.eval("document.querySelectorAll('#notePhotoPreview .strip-item').length") == 0)
rec('v1.8.64 미리보기 줄: 보이는 칸이 없으면 줄도 숨긴다',
    c42.eval("document.getElementById('notePhotoPreview').hidden") is True)
rec('v1.8.64 미리보기 줄: 모래시계(⏳)를 그리지 않는다',
    '⏳' not in c42.eval("document.getElementById('notePhotoPreview').textContent"))
rec('v1.8.64 붙인 사진 수는 그대로 1장', c42.eval("CoupleBoardApp._debug.noteStrip().length") == 1)

# --- v1.8.65: 데이트 2열 타일 ---
c42.eval("(function () { var b = CoupleBoardApp._debug.board(); b.plans = ["
         " { id: 'p1', title: '톤쇼우', when: '', memo: '부산 금정구 금강로 247-10', done: false, createdAt: 3, updatedAt: 3,"
         "   place: { name: '톤쇼우', address: '부산 금정구 금강로 247-10', lat: 35.2, lng: 129.1 } },"
         " { id: 'p2', title: '순두부', when: '2099-12-20', memo: '아침 일찍', done: false, createdAt: 2, updatedAt: 2,"
         "   place: { name: '순두부', address: '강원특별자치도 강릉시 초당순두부길 96', lat: 37.8, lng: 128.9 } },"
         " { id: 'p3', title: '산책', when: '', memo: '', done: false, createdAt: 1, updatedAt: 1, place: null }];"
         " CoupleBoardApp._debug.setBoard(b); CoupleBoardApp._debug.setTab('plans'); })();")
_pl = "document.getElementById('planList')"
rec('v1.8.65 데이트: 목록이 2열 타일(plan-tiles)', c42.eval(_pl + ".classList.contains('plan-tiles')") is True)
rec('v1.8.65 데이트: 타일 3개', c42.eval(_pl + ".querySelectorAll('.plan-tile').length") == 3)
rec('v1.8.65 데이트: 날짜 미정 칩을 붙이지 않는다', '날짜 미정' not in c42.eval(_pl + ".textContent"))
rec('v1.8.65 데이트: 주소와 같은 메모는 다시 쓰지 않는다', c42.eval(_pl + ".querySelectorAll('.memo-line').length") == 1,
    c42.eval(_pl + ".textContent"))
rec('v1.8.65 데이트: 직접 쓴 메모는 보인다', '아침 일찍' in c42.eval(_pl + ".textContent"))
rec('v1.8.65 데이트: 짧은 주소(광역시)', '부산 금정구' in c42.eval(_pl + ".textContent"))
rec('v1.8.65 데이트: 짧은 주소(도 아래 시)', '강릉시' in c42.eval(_pl + ".textContent"))
rec('v1.8.65 데이트: 📍 칩이 지도 버튼(따로 된 🗺️ 버튼 없음)',
    c42.eval(_pl + ".querySelectorAll('.map-link').length") == 2 and c42.eval(_pl + ".querySelectorAll('.mini-btn').length") == 0)
rec('v1.8.65 데이트: 추가·지도 버튼이 한 줄에',
    c42.eval("!!document.querySelector('.plan-actions #planToggle') && !!document.querySelector('.plan-actions #planMapToggle')") is True)

# --- v1.8.66: 화면 속 카메라 ---
rec('v1.8.66 카메라 창: 처음에는 닫혀 있다', c42.eval("document.getElementById('noteCamSheet').hidden") is True)
rec('v1.8.66 카메라 창: 셔터·닫기·앞뒤 버튼', c42.eval("!!document.getElementById('noteCamShutter') && !!document.getElementById('noteCamClose') && !!document.getElementById('noteCamFlip')") is True)
# getUserMedia가 없으면(이 점검 환경) 예전처럼 카메라 앱 입력으로 넘어간다
c42.eval("globalThis.__CAM66 = 0; document.getElementById('noteCameraInput').click = function () { globalThis.__CAM66++; };"
         " CoupleBoardApp._debug.setTab('notes'); CoupleBoardApp._debug.setNotePhotos([]);")
c42.eval("document.getElementById('notePhotoBtn').click(); document.getElementById('notePhotoCamBtn').click();")
rec('v1.8.66 카메라 기능이 없으면 카메라 앱으로', c42.eval("globalThis.__CAM66") == 1 and c42.eval("document.getElementById('noteCamSheet').hidden") is True)
# getUserMedia가 있으면 창을 열고, 닫으면 스트림을 멈춘다
c42.eval("globalThis.__STOP66 = 0; globalThis.navigator = globalThis.navigator || {};"
         " navigator.mediaDevices = { getUserMedia: function () { return Promise.resolve({ getTracks: function () { return [{ stop: function () { globalThis.__STOP66++; } }]; },"
         "   getVideoTracks: function () { return []; } }); } };")
c42.eval("document.getElementById('notePhotoBtn').click(); document.getElementById('notePhotoCamBtn').click();")
rec('v1.8.66 카메라 창이 열린다', c42.eval("document.getElementById('noteCamSheet').hidden") is False)
rec('v1.8.66 카메라 창이 열리면 입력줄을 숨긴다(body.cam-open)', c42.eval("document.body.classList.contains('cam-open')") is True)
rec('v1.8.66 열린 동안 카메라 앱 입력은 쓰지 않는다', c42.eval("globalThis.__CAM66") == 1)
c42.eval("CoupleBoardApp._debug.setTab('plans');")
rec('v1.8.66 다른 탭으로 가면 창이 닫힌다', c42.eval("document.getElementById('noteCamSheet').hidden") is True)
rec('v1.8.66 닫히면 입력줄이 돌아온다', c42.eval("document.body.classList.contains('cam-open')") is False)

# --- v1.8.67: 사진 크게 보기 — 바깥 탭·뒤로 가기 ---
c42.eval("document.getElementById('lightboxImg').getBoundingClientRect = function () {"
         " return { left: 50, right: 340, top: 200, bottom: 500, width: 290, height: 300 }; };")
rec('v1.8.67 바깥 판정: 사진 그림 밖(어두운 배경)은 바깥',
    c42.eval("CoupleBoardApp._debug.back.tapOutside(document.getElementById('lightbox'), 195, 700)") is True)
rec('v1.8.67 바깥 판정: 사진 그림 안은 바깥이 아님',
    c42.eval("CoupleBoardApp._debug.back.tapOutside(document.getElementById('lightbox'), 195, 320)") is False)
c42.eval("delete document.getElementById('lightboxImg').getBoundingClientRect;")
rec('v1.8.67 바깥 판정: 사진 위치를 잴 수 없으면 닫지 않는다',
    c42.eval("CoupleBoardApp._debug.back.tapOutside(document.getElementById('lightbox'), 5, 5)") is False)
rec('v1.8.67 바깥 판정: ✕ 버튼은 바깥이 아님(버튼이 처리)',
    c42.eval("CoupleBoardApp._debug.back.tapOutside(document.getElementById('lightboxClose'), 5, 5)") is False)
rec('v1.8.67 바깥 판정: ‹ › 버튼도 바깥이 아님',
    c42.eval("CoupleBoardApp._debug.back.tapOutside(document.getElementById('lightboxNext'), 5, 5)") is False)
rec('v1.8.67 뒤로 가기 기록: 처음에는 비어 있다', c42.eval("CoupleBoardApp._debug.back.stack().length") == 0)
rec('v1.8.67 뒤로 가기: 쌓인 창이 없으면 아무 일도 하지 않는다', c42.eval("CoupleBoardApp._debug.back.pop()") is False)

# --- v1.8.68: 방금 올린 사진은 폰에 있는 그림으로 보여 준다(업로드 뒤 깜빡임 없음) ---
_R68 = "https://testproj68.supabase.co/storage/v1/object/public/board-photos/aaaaaaaaaaaaaaaa/t68.webp"
_L68 = "data:image/webp;base64,UklGRg=="
c42.eval("CoupleBoardApp._debug.localView.remember('" + _R68 + "', '" + _L68 + "');")
rec('v1.8.68 업로드한 사진: https 주소로 폰 쪽 그림을 찾는다', c42.eval("CoupleBoardApp._debug.localView.of('" + _R68 + "')") == _L68)
rec('v1.8.68 모르는 주소는 그대로(빈 값)', c42.eval("CoupleBoardApp._debug.localView.of('https://x.supabase.co/a.webp')") == '')
c42.eval("CoupleBoardApp._debug.setPendingPhoto('shopping', '" + _R68 + "');")
rec('v1.8.68 할 일 사진 미리보기: 저장 값은 https, 그림은 폰 쪽 data:',
    c42.eval("CoupleBoardApp._debug.pendingPhoto('shopping')") == _R68 and
    c42.eval("document.querySelector('#shopPhotoPreview img').getAttribute('src')") == _L68)
c42.eval("CoupleBoardApp._debug.setPendingPhoto('shopping', '');")
for _i in range(14):
    c42.eval("CoupleBoardApp._debug.localView.remember('https://x.supabase.co/storage/v1/object/public/board-photos/a/k%d.webp', 'data:image/webp;base64,AA%d=');" % (_i, _i))
rec('v1.8.68 폰 쪽 그림은 최근 12장만 기억(메모리)', c42.eval("CoupleBoardApp._debug.localView.size()") == 12)

# --- v1.8.69: 채팅 수정·삭제는 내가 보낸 쪽지에만 ---
c42.eval("""(function () { var me = CoupleBoardApp._debug.cfg().user; var other = me === '도리' ? '모고도리' : '도리';
  CoupleBoardApp._debug.setBoard({ shopping: [], plans: [], anniversaries: [], notes: [
    { id: 'o69', author: other, text: '상대 글', createdAt: 1000, updatedAt: 1000 },
    { id: 'm69', author: me, text: '내 글', createdAt: 2000, updatedAt: 2000 } ] });
  CoupleBoardApp._debug.setTab('notes'); })();""")
c42.eval("CoupleBoardApp._debug.note.openPicker('m69');")
rec('v1.8.69 내 쪽지 메뉴: 수정·삭제 두 개', c42.eval("(CoupleBoardApp._debug.note.menu('m69').querySelectorAll('[data-act=\"edit\"]').length + CoupleBoardApp._debug.note.menu('m69').querySelectorAll('[data-act=\"delete\"]').length)") == 2)
c42.eval("CoupleBoardApp._debug.note.openPicker('o69');")
rec('v1.8.69 상대 쪽지 메뉴: 이모지 고르개는 있다', c42.eval("CoupleBoardApp._debug.note.menu('o69').querySelectorAll('.react-pick').length") == 5)
rec('v1.8.69 상대 쪽지 메뉴: 수정·삭제 없음', c42.eval("(CoupleBoardApp._debug.note.menu('o69').querySelectorAll('[data-act=\"edit\"]').length + CoupleBoardApp._debug.note.menu('o69').querySelectorAll('[data-act=\"delete\"]').length)") == 0)
c42.eval("CoupleBoardApp._debug.note.closePicker();")
rec('v1.8.69 상대 쪽지: 수정창을 열 수 없다', c42.eval("CoupleBoardApp._debug.note.editStart('o69')") is False)
rec('v1.8.69 상대 쪽지: 삭제도 거절', c42.eval("CoupleBoardApp._debug.note.delMenu('o69')") is False)
rec('v1.8.69 내 쪽지 판별', c42.eval("CoupleBoardApp._debug.note.isMine('m69') && !CoupleBoardApp._debug.note.isMine('o69')") is True)

# --- v1.8.70: 채팅 메뉴·수정 창 제목에서 이모지 빼기 ---
c42.eval("CoupleBoardApp._debug.note.openPicker('m69');")
rec('v1.8.70 채팅 메뉴: 수정 글자만', c42.eval("CoupleBoardApp._debug.note.menu('m69').querySelector('[data-act=\"edit\"]').textContent") == '수정')
rec('v1.8.70 채팅 메뉴: 삭제 글자만', c42.eval("CoupleBoardApp._debug.note.menu('m69').querySelector('[data-act=\"delete\"]').textContent") == '삭제')
c42.eval("CoupleBoardApp._debug.note.closePicker();")
rec('v1.8.70 수정 창 제목: 이모지 없음', '✏' not in c42.eval("document.getElementById('h-edit').textContent"))

# --- v1.8.71: 메뉴가 열린 채 다른 말풍선을 짧게 누르면 닫히기만 한다(0.45초 뒤 다시 뜨지 않음) ---
_FIRE71 = ("(function(){ var n = 0; for (var i = 0; i < __TIMERS__.length; i++) { var t = __TIMERS__[i];"
           " if (!t.canceled && !t.done && t.ms === %d) { t.done = true; t.fn(); n++; } } return n; })()")
_lp_ms = c42.eval("CoupleBoardApp._debug.note.longPressMs || 450")
c42.eval("CoupleBoardApp._debug.note.openPicker('m69');")
c42.eval("""globalThis.__B71 = document.querySelector('.msg[data-note-id="o69"] .bubble');
  var ev = { type: 'pointerdown', target: __B71, pointerId: 7, pointerType: 'touch', clientX: 10, clientY: 10 };
  document.dispatchEvent(ev); __B71.dispatchEvent(ev);""")
rec('v1.8.71 다른 말풍선 누름: 메뉴가 바로 닫힘', c42.eval("CoupleBoardApp._debug.note.pickerOpen()") == '')
c42.eval(_FIRE71 % _lp_ms)
rec('v1.8.71 다른 말풍선 누름: 손을 못 떼도(옛 노드) 메뉴가 다시 뜨지 않음', c42.eval("CoupleBoardApp._debug.note.pickerOpen()") == '')
c42.eval("""(function(){ var b = document.querySelector('.msg[data-note-id="o69"] .bubble');
  var ev = { type: 'pointerdown', target: b, pointerId: 8, pointerType: 'touch', clientX: 10, clientY: 10 };
  document.dispatchEvent(ev); b.dispatchEvent(ev); })();""")
c42.eval(_FIRE71 % _lp_ms)
rec('v1.8.71 메뉴가 닫힌 상태에서 꾹 누르기는 그대로 열림', c42.eval("CoupleBoardApp._debug.note.pickerOpen()") == 'o69')
c42.eval("CoupleBoardApp._debug.note.closePicker();")

# --- v1.8.72: 할 일·데이트·기념일도 바뀐 항목만 신호에 실어 보내기 ---
c42.eval("""(function(){ CoupleBoardApp._debug.setBoard({ notes: [], anniversaries: [], plans: [],
  shopping: [{ id: 'q1', name: '우유', done: false, createdAt: 1000, updatedAt: 1000 }] }); })();""")
c42.eval("globalThis.__P72 = CoupleBoardApp._debug.peerItems.sigs();")
c42.eval("""(function(){ var b = CoupleBoardApp._debug.board(); b.shopping.push({ id: 'q2', name: '빵', done: false, createdAt: 2000, updatedAt: 2000 });
  CoupleBoardApp._debug.setBoard(b); globalThis.__S72 = CoupleBoardApp._debug.peerItems.sigs(); })();""")
_h72 = json.loads(c42.eval("JSON.stringify(CoupleBoardApp._debug.peerItems.hint(['shopping'], __P72, __S72))"))
rec('v1.8.72 신호: 지난번 올린 뒤 바뀐 항목만 싣는다', _h72 and [x['id'] for x in _h72['items']['shopping']] == ['q2'], _h72)
rec('v1.8.72 신호: 그 구간 지문도 함께', _h72 and _h72['sigs']['shopping'] == c42.eval("__S72.shopping"))
rec('v1.8.72 신호: 처음 올리는 저장(이전 기록 없음)은 싣지 않는다',
    c42.eval("CoupleBoardApp._debug.peerItems.hint(['shopping'], null, __S72)") is None)
rec('v1.8.72 신호: 쪽지만 바뀌면 싣지 않는다', c42.eval("CoupleBoardApp._debug.peerItems.hint(['notes'], __P72, __S72)") is None)
c42.eval("""(function(){ var b = CoupleBoardApp._debug.board(); b.shopping[1].photo = 'data:image/webp;base64,UklGRg=='; b.shopping[1].updatedAt = 3000;
  CoupleBoardApp._debug.setBoard(b); })();""")
rec('v1.8.72 신호: 아직 안 올라간 사진(data:)이 있으면 싣지 않는다(예전처럼 전체 동기화)',
    c42.eval("CoupleBoardApp._debug.peerItems.hint(['shopping'], __P72, CoupleBoardApp._debug.peerItems.sigs())") is None)
c42.eval("""(function(){ var b = CoupleBoardApp._debug.board(); b.shopping[1].photo = ''; var t = 4000;
  for (var i = 0; i < 31; i++) b.shopping.push({ id: 'm' + i, name: '많이' + i, done: false, createdAt: t + i, updatedAt: t + i });
  CoupleBoardApp._debug.setBoard(b); })();""")
rec('v1.8.72 신호: 한 번에 30개가 넘으면 싣지 않는다',
    c42.eval("CoupleBoardApp._debug.peerItems.hint(['shopping'], __P72, CoupleBoardApp._debug.peerItems.sigs())") is None)

# --- v1.8.73: 복사 · 채팅방 공지 · 새 메시지 띠 · 링크 미리보기 ---
_C73 = "CoupleBoardCore"
rec('v1.8.73 공지: 정상 값', json.loads(c42.eval(_C73 + ".normNotice({ id: 'n1', text: '  토요일\\n\\n\\n\\n11시  ', updatedAt: 5 }) && JSON.stringify(" + _C73 + ".normNotice({ id: 'n1', text: '  토요일\\n\\n\\n\\n11시  ', updatedAt: 5 }))")) == {'id': 'n1', 'text': '토요일\n11시', 'updatedAt': 5})
rec('v1.8.73 공지: 시각 없으면 버림', c42.eval(_C73 + ".normNotice({ id: 'n1', text: 'a' })") is None)
rec('v1.8.73 공지: 글 없으면 버림', c42.eval(_C73 + ".normNotice({ id: 'n1', text: ' ', updatedAt: 3 })") is None)
rec('v1.8.73 공지: 내림 표시', c42.eval("JSON.stringify(" + _C73 + ".normNotice({ off: true, id: 'x', updatedAt: 9 }))") == '{"off":true,"updatedAt":9}')
rec('v1.8.73 공지 합치기: 늦은 쪽', c42.eval(_C73 + ".mergeNotice({ id: 'a', text: 'A', updatedAt: 5 }, { id: 'b', text: 'B', updatedAt: 6 }).id") == 'b')
rec('v1.8.73 공지 합치기: 늦게 내렸으면 내림', c42.eval(_C73 + ".mergeNotice({ id: 'a', text: 'A', updatedAt: 5 }, { off: true, updatedAt: 7 }).off") is True)
rec('v1.8.73 공지 합치기: 같은 시각이면 내림 우선', c42.eval(_C73 + ".mergeNotice({ id: 'a', text: 'A', updatedAt: 7 }, { off: true, updatedAt: 7 }).off") is True)
rec('v1.8.73 보드 합치기: 공지가 남는다', c42.eval(_C73 + ".mergeBoards({ notes: [] }, { notes: [], notice: { id: 'a', text: 'A', updatedAt: 5 } }).notice.id") == 'a')
rec('v1.8.73 보드 정리: 공지가 없으면 키도 없음', c42.eval("'notice' in " + _C73 + ".normalizeBoard({ notes: [] })") is False)

c42.eval("""(function(){ var me = CoupleBoardApp._debug.cfg().user; var other = me === '도리' ? '모고도리' : '도리';
  CoupleBoardApp._debug.setBoard({ shopping: [], plans: [], anniversaries: [], notes: [
    { id: 'o73', author: other, text: '상대 글 https://blog.example.com/post 봐', createdAt: 1000, updatedAt: 1000 },
    { id: 'm73', author: me, text: '내 글', createdAt: 2000, updatedAt: 2000 },
    { id: 'p73', author: me, text: '', photo: 'https://testproj68.supabase.co/storage/v1/object/public/board-photos/aaaaaaaaaaaaaaaa/p.webp', createdAt: 3000, updatedAt: 3000 } ] });
  CoupleBoardApp._debug.setTab('notes'); })();""")
c42.eval("CoupleBoardApp._debug.note.openPicker('o73');")
rec('v1.8.73 상대 쪽지 메뉴: 복사·공지', c42.eval("CoupleBoardApp._debug.note.menu('o73').querySelectorAll('[data-act=\"copy\"]').length + CoupleBoardApp._debug.note.menu('o73').querySelectorAll('[data-act=\"notice\"]').length") == 2)
c42.eval("CoupleBoardApp._debug.note.openPicker('p73');")
rec('v1.8.73 사진만 있는 쪽지: 복사 없음', c42.eval("CoupleBoardApp._debug.note.menu('p73').querySelectorAll('[data-act=\"copy\"]').length") == 0)
c42.eval("CoupleBoardApp._debug.note.closePicker();")
rec('v1.8.73 공지 올리기', c42.eval("CoupleBoardApp._debug.chatExtras.noticeFromMenu('m73')") is True)
rec('v1.8.73 공지: 보드에 그 쪽지 id·글', c42.eval("JSON.stringify([CoupleBoardApp._debug.chatExtras.notice().id, CoupleBoardApp._debug.chatExtras.notice().text])") == '["m73","내 글"]')
rec('v1.8.73 공지: 채팅 위 띠가 보임', c42.eval("document.getElementById('noteNotice').hidden") is False
    and c42.eval("document.getElementById('noteNoticeText').textContent") == '내 글')
c42.eval("CoupleBoardApp._debug.note.openPicker('m73');")
rec('v1.8.73 공지인 쪽지 메뉴: 공지 내리기', c42.eval("CoupleBoardApp._debug.note.menu('m73').querySelector('[data-act=\"notice\"]').textContent") == '공지 내리기')
c42.eval("CoupleBoardApp._debug.note.closePicker();")
rec('v1.8.73 공지 신호: 바뀐 구간에 notice', 'notice' in json.loads(c42.eval("JSON.stringify(CoupleBoardApp._debug.peerItems.sigs())")))
rec('v1.8.73 공지 내리기', c42.eval("CoupleBoardApp._debug.chatExtras.clearNotice()") is True
    and c42.eval("CoupleBoardApp._debug.chatExtras.notice()") is None
    and c42.eval("document.getElementById('noteNotice').hidden") is True)
rec('v1.8.73 사진만 있는 쪽지도 공지(사진 글)', c42.eval("CoupleBoardApp._debug.chatExtras.noticeFromMenu('p73')") is True
    and '사진' in c42.eval("CoupleBoardApp._debug.chatExtras.notice().text"))
c42.eval("CoupleBoardApp._debug.chatExtras.clearNotice();")
rec('v1.8.73 링크 찾기: 문장부호·괄호는 빼고', json.loads(c42.eval("JSON.stringify(CoupleBoardApp._debug.chatExtras.links('여기(https://a.example.com/x?y=1). 그리고 https://b.example.com/p!'))")) == ['https://a.example.com/x?y=1', 'https://b.example.com/p'])
rec('v1.8.73 링크 찾기: 괄호가 짝이면 남김', json.loads(c42.eval("JSON.stringify(CoupleBoardApp._debug.chatExtras.links('https://ko.wikipedia.org/wiki/A_(B)'))")) == ['https://ko.wikipedia.org/wiki/A_(B)'])
rec('v1.8.73 링크 찾기: javascript:는 링크 아님', json.loads(c42.eval("JSON.stringify(CoupleBoardApp._debug.chatExtras.links('javascript:alert(1) ftp://x.com'))")) == [])
rec('v1.8.73 말풍선 링크: 누르면 새 창', c42.eval("(function(){ var a = document.querySelector('.msg[data-note-id=\"o73\"] a.msg-link'); return !!a && a.getAttribute('href') === 'https://blog.example.com/post' && a.getAttribute('target') === '_blank' && a.getAttribute('rel') === 'noopener noreferrer'; })()") is True)
rec('v1.8.73 말풍선 글: 링크 앞뒤 글도 그대로', c42.eval("document.querySelector('.msg[data-note-id=\"o73\"] .body').textContent") == '상대 글 https://blog.example.com/post 봐')
rec('v1.8.73 새 메시지 띠: 처음엔 숨김', c42.eval("document.getElementById('noteNewBelow').hidden") is True)


_CUR_APP = re.search(r"var APP_VERSION = '(v[0-9.]+)';", APP_SRC).group(1)
# --- v1.8.74: 상대 버전 따라가기가 실제로 움직이게 ---
c74 = boot_sw(has_controller=True)
_me74 = js(c74, "CoupleBoardApp._debug.cfg().user")
_peer74 = '도리' if _me74 == '모고도리' else '모고도리'
js(c74, "CoupleBoardApp._debug.setTab('settings');")
js(c74, "__SW__.fire('controllerchange')")
rec('v1.8.74 설정 탭만 열려 있으면: 조용히 새로 고침', js(c74, "__RELOADS__") == 1, js(c74, "CoupleBoardApp._debug.peerUpdate.busy()"))

c74 = boot_sw(has_controller=True)
js(c74, "CoupleBoardApp._debug.setTab('settings');")
rec('v1.8.74 연결 설정 그대로면 바쁘지 않음', js(c74, "CoupleBoardApp._debug.peerUpdate.settingsDirty()") is False)
js(c74, "document.getElementById('sbRoom').value = '다른방';")
rec('v1.8.74 방 코드를 고치는 중이면 바쁨', js(c74, "CoupleBoardApp._debug.peerUpdate.busy()") is True)

c74 = boot_sw(has_controller=True)
_u0 = js(c74, "__SW__.updateCalls()")
rec('v1.8.74 상대 버전 받아 두기(더 높음)', js(c74, "CoupleBoardApp._debug.peerUpdate.adopt({ '%s': 'v9.9.9' })" % _peer74) is True
    and js(c74, "CoupleBoardApp._debug.board().versions['%s']" % _peer74) == 'v9.9.9')
rec('v1.8.74 받아 두면 바로 새 버전 확인', js(c74, "__SW__.updateCalls()") > _u0)
rec('v1.8.74 상대 버전: 낮은 값은 무시', js(c74, "CoupleBoardApp._debug.peerUpdate.adopt({ '%s': 'v1.0.0' })" % _peer74) is False
    and js(c74, "CoupleBoardApp._debug.board().versions['%s']" % _peer74) == 'v9.9.9')
rec('v1.8.74 상대 버전: 내 역할 값은 건드리지 않음', js(c74, "CoupleBoardApp._debug.peerUpdate.adopt({ '%s': 'v9.9.9' })" % _me74) is False)
rec('v1.8.74 상대 버전: 이상한 값은 무시', js(c74, "CoupleBoardApp._debug.peerUpdate.adopt({ '%s': '<b>' })" % _peer74) is False)
# 15분 넘게 못 받아 포기한 뒤 → 화면으로 돌아오면 다시 시작
js(c74, "CoupleBoardApp._debug.peerUpdate.setSince(Date.now() - 16 * 60000);")
_u1 = js(c74, "__SW__.updateCalls()")
rec('v1.8.74 포기한 뒤에는 그냥 묻지 않음', js(c74, "CoupleBoardApp._debug.peerUpdate.follow()") is False and js(c74, "__SW__.updateCalls()") == _u1)
js(c74, "CoupleBoardApp._debug.peerUpdate.foreground();")
rec('v1.8.74 화면으로 돌아오면 다시 확인', js(c74, "__SW__.updateCalls()") > _u1)
rec('v1.8.74 다시 시작한 시각', js(c74, "Date.now() - CoupleBoardApp._debug.peerUpdate.state().since") < 5000)
# 업데이트 확인 버튼
rec('v1.8.74 설정에 업데이트 확인 버튼', js(c74, "!!document.getElementById('updateCheckBtn') && !!document.getElementById('updateCheckStatus')") is True)
js(c74, "CoupleBoardApp._debug.peerUpdate.adopt({ '%s': 'v9.9.10' });" % _peer74)
js(c74, "CoupleBoardApp._debug.peerUpdate.manual();")
rec('v1.8.74 업데이트 확인: 상대가 더 높은데 못 받음 → 안내', '아직 v9.9.10' in (js(c74, "CoupleBoardApp._debug.peerUpdate.manualText()") or ''),
    js(c74, "CoupleBoardApp._debug.peerUpdate.manualText()"))
c74b = boot_sw(has_controller=True)
js(c74b, "CoupleBoardApp._debug.peerUpdate.manual();")
rec('v1.8.74 업데이트 확인: 최신이면 그렇게', js(c74b, "CoupleBoardApp._debug.peerUpdate.manualText()") == '최신 버전이에요 (' + _CUR_APP + ').',
    js(c74b, "CoupleBoardApp._debug.peerUpdate.manualText()"))
js(c74b, "CoupleBoardApp._debug.peerUpdate.setReg(null); CoupleBoardApp._debug.peerUpdate.manual();")
rec('v1.8.74 업데이트 확인: 서비스 워커 없으면 안내', '다시 열어' in js(c74b, "CoupleBoardApp._debug.peerUpdate.manualText()"))


# --- v1.8.75: 아이폰에서 하얗게 그려진 사진(썸네일) 거르기 ---
_bc = "CoupleBoardApp._debug.thumbs.blankCheck"
_fake = "(function (fn) { return { getImageData: function (x, y) { return { data: fn(x, y) }; } }; })"
rec('v1.8.75 흰 바탕만 남은 캔버스 → 빈 그림', js(c74b, _bc + "(" + _fake + "(function () { return [255, 255, 255, 255]; }), 480, 360)") is True)
rec('v1.8.75 한 곳이라도 색이 있으면 사진', js(c74b, _bc + "(" + _fake + "(function (x, y) { return x > 300 && y > 200 ? [254, 255, 255, 255] : [255, 255, 255, 255]; }), 480, 360)") is False)
rec('v1.8.75 읽을 수 없는 환경은 판단 안 함', js(c74b, _bc + "({}, 480, 360)") is False)
rec('v1.8.75 읽다 오류(보안 등)면 판단 안 함', js(c74b, _bc + "({ getImageData: function () { throw new Error('x'); } }, 480, 360)") is False)
rec('v1.8.75 점검 통계', js(c74b, "JSON.stringify(CoupleBoardApp._debug.thumbs.drawStats())") == '{"blank":0,"retried":0}')


# --- v1.8.76: 디자인·움직임 다듬기 ---
c76 = boot_sw(has_controller=True)
js(c76, """(function () { var t = Date.now(); var B = CoupleBoardApp._debug.board();
  B.shopping = [{ id: 's76a', name: '아무나 일', owner: '아무나', createdAt: t, updatedAt: t }, { id: 's76b', name: '도리 일', owner: '도리', createdAt: t - 1, updatedAt: t - 1 }];
  B.plans = [{ id: 'p76', title: '전시회', createdAt: t, updatedAt: t }];
  B.anniversaries = [{ id: 'a76', title: '만난 날', date: '2023-03-01', yearly: true, createdAt: t, updatedAt: t }];
  CoupleBoardApp._debug.setBoard(B); })()""")
rec('v1.8.76 아무나 항목엔 담당 칩 없음', js(c76, "CoupleBoardApp._debug.board() && document.querySelector('#shopList [data-item=\"s76a\"]').querySelectorAll('.chip').length") == 0)
rec('v1.8.76 담당자 정한 항목은 칩', '도리' in js(c76, "document.querySelector('#shopList [data-item=\"s76b\"]').textContent"))
rec('v1.8.76 데이트 타일·기념일 카드에 data-item', js(c76, "!!document.querySelector('#planList [data-item=\"p76\"]') && !!document.querySelector('#annList [data-item=\"a76\"]')") is True)
rec('v1.8.76 탭 배지: 할 일은 점(v1.9.39: 남은 수로는 안 켜짐)', js(c76, "document.getElementById('tabBadgeShopping').getAttribute('data-kind')") == 'dot'
    and js(c76, "document.getElementById('tabBadgeShopping').hidden") is True)
rec('v1.8.76 탭 배지: 채팅은 숫자', js(c76, "document.getElementById('tabBadgeNotes').getAttribute('data-kind')") is None)
rec('v1.8.76 ⋯ 버튼은 아이콘(글자 없음)', js(c76, "document.querySelector('#shopList [data-item=\"s76a\"]').querySelector('.more').textContent") == '')
js(c76, "CoupleBoardApp._debug.setTab('plans');")
js(c76, "CoupleBoardApp._debug.setTab('shopping');")
rec('v1.8.76 왼쪽 탭으로 가면 data-enter=prev', js(c76, "document.getElementById('view-shopping').getAttribute('data-enter')") == 'prev')
js(c76, "CoupleBoardApp._debug.setTab('notes');")
rec('v1.8.76 오른쪽 탭으로 가면 data-enter=next', js(c76, "document.getElementById('view-notes').getAttribute('data-enter')") == 'next')

# --- v1.8.77: 자동완성 띠 없애기 ---
rec('v1.8.77 Anon Key 칸은 글자칸(점으로 가림)', js(c76, "document.getElementById('sbKey').getAttribute('type')") == 'text'
    and 'masked' in js(c76, "document.getElementById('sbKey').className"))

# --- v1.8.78: 한 줄 글칸은 textarea(크롬 자동완성 띠 없음) ---
for _id78 in ('shopName', 'shopMemo', 'planPlaceQuery', 'planTitle', 'planMemo', 'annTitle', 'noteSearchInput'):
    rec('v1.8.78 ' + _id78 + ' 는 한 줄 textarea', js(c76, "(function(){ var e = document.getElementById('%s'); return String(e.tagName).toUpperCase() + '|' + e.className; })()" % _id78) == 'TEXTAREA|one-line')

# --- v1.8.79: 채팅 따로 주고받기 — 서버 설정 전·혼자일 때는 예전과 같다 ---
rec('v1.8.79 채팅 분리: 설정 전에는 갈라지지 않음', js(c76, "CoupleBoardApp._debug.chatSplit.split()") is False)
rec('v1.8.79 채팅 분리: 갈라지기 전 서버에 올릴 보드는 채팅을 그대로 담음', js(c76, "CoupleBoardApp._debug.chatSplit.serverBoard() === CoupleBoardApp._debug.board()") is True)
rec('v1.8.79 채팅 분리: 상대 신호는 채팅 표가 꺼져 있으면 무시', js(c76, "CoupleBoardApp._debug.chatSplit.peerChat({ user: '누군가', head: 99 })") is False)

# --- v1.8.80: 사진 저장 공간·보드 크기 표시 ---
rec('v1.8.80 바이트 표시', js(c76, "[CoupleBoardApp._debug.usage.fmt(125829120), CoupleBoardApp._debug.usage.fmt(1536*1024), CoupleBoardApp._debug.usage.fmt(5000), CoupleBoardApp._debug.usage.fmt(1073741824)].join(',')") == '120MB,1.5MB,5KB,1GB')
rec('v1.8.80 UTF-8 바이트(한글 3바이트)', js(c76, "CoupleBoardApp._debug.usage.utf8('가a')") == 4)
# --- v1.8.81: 관리자 칸은 기본으로 숨김 ---
rec('v1.8.82 허용 목록은 관리자 문구 전에는 모름', js(c76, "JSON.stringify(CoupleBoardApp._debug.admin.state().allowed)") == 'null')
rec('v1.8.81 관리자 칸 기본 숨김·문구 없음', js(c76, "JSON.stringify([CoupleBoardApp._debug.admin.state().shown, CoupleBoardApp._debug.admin.state().hasKey])") == '[false,false]')


# --- v1.8.88: 반복 할 일 알림 기본 날짜(추가 폼) ---
js(c76, "CoupleBoardApp._debug.setTab('shopping');")
js(c76, "document.querySelector('#shopRepeat [data-repeat=\"monthly\"]').click();")
js(c76, "(function(){ var s = document.getElementById('shopRepeatDay'); s.value = '28'; s.dispatchEvent({ type: 'change' }); })()")
js(c76, "document.getElementById('shopRemind').value = ''; document.getElementById('shopRemind').dispatchEvent({ type: 'focus' });")
_want88 = js(c76, "CoupleBoardCore.repeatRemindDefault({freq:'monthly',day:28},'',Date.now())")
rec('v1.8.88 반복이 있으면 알림 칸을 누를 때 규칙에 맞는 날 09:00을 채움', js(c76, "document.getElementById('shopRemind').value") == _want88 and _want88.endswith('T09:00'), _want88)
rec('v1.8.88 미리 채우면 빼기 버튼이 보임', js(c76, "document.getElementById('shopRemindClear').hidden") is False)
js(c76, "(function(){ var s = document.getElementById('shopRepeatDay'); s.value = '27'; s.dispatchEvent({ type: 'change' }); })()")
_want88b = js(c76, "CoupleBoardCore.repeatRemindDefault({freq:'monthly',day:27},'',Date.now())")
rec('v1.8.88 반복 날짜를 바꾸면 미리 채운 알림 날짜도 따라감', js(c76, "document.getElementById('shopRemind').value") == _want88b, _want88b)
js(c76, "document.getElementById('shopRemindClear').click();")
rec('v1.8.88 빼기를 누르면 알림이 비고 버튼이 숨음', js(c76, "[document.getElementById('shopRemind').value, document.getElementById('shopRemindClear').hidden].join('|')") == '|true')
js(c76, "document.querySelector('#shopRepeat [data-repeat=\"none\"]').click(); document.getElementById('shopRemind').dispatchEvent({ type: 'focus' });")
rec('v1.8.88 반복이 없으면 알림 칸을 비워 둠(기본 달력은 오늘)', js(c76, "document.getElementById('shopRemind').value") == '')

# --- v1.8.89: 담당 '둘 다' — 사람별 완료 ---
c76.eval("document.querySelector('#userSwitch [data-user=\"모고도리\"]').click()")
js(c76, "CoupleBoardApp._debug.setTab('shopping');")
js(c76, "CoupleBoardApp._debug.setBoard({ shopping: [{ id: 'bb1', name: '비타민', owner: '둘 다', remindAt: '2099-01-01T00:00:00.000Z', remindTo: '모두', createdAt: 1, updatedAt: 1 }], plans: [], anniversaries: [], notes: [], versions: { '도리': 'v1.8.88' } });")
js(c76, "[].filter.call(document.querySelectorAll('#shopOwner [data-owner]'), function (b) { return b.getAttribute('data-owner') === '둘 다'; })[0].click();")
rec("v1.8.89 상대가 옛 버전이면 '둘 다'를 고를 수 없음", js(c76, "[].filter.call(document.querySelectorAll('#shopOwner [data-owner]'), function (b) { return b.getAttribute('data-owner') === '둘 다'; })[0].getAttribute('aria-pressed')") == 'false')
js(c76, "(function(){ var b = CoupleBoardApp._debug.board(); b.versions = { '도리': 'v1.8.89' }; CoupleBoardApp._debug.setBoard(b); })()")
js(c76, "[].filter.call(document.querySelectorAll('#shopOwner [data-owner]'), function (b) { return b.getAttribute('data-owner') === '둘 다'; })[0].click();")
rec("v1.8.89 상대가 v1.8.89 이상이면 '둘 다' 선택됨", js(c76, "[].filter.call(document.querySelectorAll('#shopOwner [data-owner]'), function (b) { return b.getAttribute('data-owner') === '둘 다'; })[0].getAttribute('aria-pressed')") == 'true')
js(c76, "document.querySelector('#shopOwner [data-owner=\"아무나\"]').click();")
js(c76, "CoupleBoardApp._debug.both.toggle('bb1');")
_it = json.loads(js(c76, "JSON.stringify(CoupleBoardApp._debug.board().shopping[0])"))
rec('v1.8.89 모고도리만 완료: 전체는 아직 미완료, 모고도리 기록만', _it['done'] is False and _it['doneBy']['모고도리']['d'] is True and '도리' not in _it['doneBy'], json.dumps(_it, ensure_ascii=False))
rec('v1.8.89 모고도리 폰: 내 완료 목록에 있음', js(c76, "!!document.querySelector('#shopDoneList [data-item=\"bb1\"]') && !document.querySelector('#shopList [data-item=\"bb1\"]')") is True)
rec('v1.8.89 모고도리 폰: 완료 칩 ✅ 모고도리 · 도리 아직', js(c76, "(function(){ var e = document.querySelector('#shopDoneList [data-item=\"bb1\"]'); var a = e.querySelector('[data-both=\"모고도리\"]'), b = e.querySelector('[data-both=\"도리\"]'); return !!a && a.textContent.indexOf('✅ 모고도리') === 0 && !!b && b.textContent === '도리 아직'; })()") is True)
rec('v1.8.89 모고도리 기준 남은 할 일 0', js(c76, "CoupleBoardApp._debug.counts().shopping") == 0)
c76.eval("document.querySelector('#userSwitch [data-user=\"도리\"]').click()")
js(c76, "CoupleBoardApp._debug.setTab('shopping');")
rec('v1.8.89 도리 폰: 아직 할 일 목록에 체크 안 된 채로', js(c76, "(function(){ var e = document.querySelector('#shopList [data-item=\"bb1\"]'); return !!e && e.querySelector('.check').getAttribute('aria-pressed') === 'false' && !!e.querySelector('[data-both=\"모고도리\"]'); })()") is True)
rec('v1.8.89 도리 기준 남은 할 일 1', js(c76, "CoupleBoardApp._debug.counts().shopping") == 1)
js(c76, "CoupleBoardApp._debug.both.toggle('bb1');")
_it = json.loads(js(c76, "JSON.stringify(CoupleBoardApp._debug.board().shopping[0])"))
rec('v1.8.89 도리도 완료하면 전체 완료', _it['done'] is True and _it['doneBy']['도리']['d'] is True and _it['doneBy']['모고도리']['d'] is True)
rec('v1.8.89 둘 다 끝내면 두 사람 완료 칩', js(c76, "(function(){ var e = document.querySelector('#shopDoneList [data-item=\"bb1\"]'); return !!e && e.querySelectorAll('.both-done').length === 2; })()") is True)
js(c76, "CoupleBoardApp._debug.both.toggle('bb1');")
_it = json.loads(js(c76, "JSON.stringify(CoupleBoardApp._debug.board().shopping[0])"))
rec('v1.8.89 도리가 취소하면 도리 것만 풀림(모고도리 완료는 그대로)', _it['done'] is False and _it['doneBy']['도리']['d'] is False and _it['doneBy']['모고도리']['d'] is True)
rec("v1.8.89 '내 담당' 필터에 '둘 다' 포함", js(c76, "CoupleBoardCore.filterShopping([{ id: 'x', owner: '둘 다' }, { id: 'y', owner: '모고도리' }], 'mine', '도리').length") == 1)

# --- v1.8.90: 데이트 지도는 전체 화면 시트(점검은 app_tests.js phase7e~7h) ---
rec('v1.8.90 지도 시트는 처음에 닫혀 있음', js(c76, "document.getElementById('planMapWrap').hidden") is True)

# --- v1.8.91: 날씨 자세히(시간별 펼침) ---
rec('v1.8.91 시간별 날씨 칸은 처음에 닫혀 있음', js(c76, "document.getElementById('weatherPanel').hidden") is True)

fails = [r for r in results if not r['ok']]
native = json.loads(ctx.eval('JSON.stringify(globalThis.__NATIVE_CONFIRM__)'))
if native != 0:
    results.append({'name': 'v1.8.8: 브라우저 기본 confirm 미사용(전체)', 'ok': False, 'info': 'confirm %d회' % native})
else:
    results.append({'name': 'v1.8.8: 브라우저 기본 confirm 미사용(전체)', 'ok': True, 'info': ''})
fails = [r for r in results if not r['ok']]
for r in results:
    print(('ok   ' if r['ok'] else 'FAIL ') + r['name'] + ('' if r['ok'] else '  << ' + r.get('info','')))
print()
print(f'{len(results)} checks, {len(fails)} failure(s)')
sys.exit(1 if fails else 0)
