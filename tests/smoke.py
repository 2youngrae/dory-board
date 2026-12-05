"""스모크 점검 — 앱을 한 번 띄워 핵심 흐름이 살아 있는지 빠르게 봅니다.

    python3 tests/smoke.py

빌드 도구 없이 quickjs와 가짜 DOM으로 초기 화면·쪽지·사진·설정 흐름을 훑습니다.
무엇이든 하나라도 깨지면 AssertionError로 멈춥니다(exit code 1).
"""
import os as _os, time as _time
# 점검은 한국 시간 기준이다(알림 시각·다음 회차 계산). 실행 환경이 UTC여도 같은 결과가 나오게 맞춘다.
_os.environ['TZ'] = 'Asia/Seoul'
if hasattr(_time, 'tzset'):
    _time.tzset()
import json, pathlib, quickjs, re
import common

ROOT = pathlib.Path(__file__).resolve().parent.parent

ctx = quickjs.Context()
ctx.eval("""
var __doc = %s;
globalThis.__DOC__ = __doc;
globalThis.localStorage = (function(){
  var s = {};
  return {
    getItem: function(k){ return Object.prototype.hasOwnProperty.call(s,k)? s[k] : null; },
    setItem: function(k,v){ s[k] = String(v); },
    removeItem: function(k){ delete s[k]; },
    clear: function(){ s = {}; },
    _dump: function(){ return s; }
  };
})();
globalThis.location = { origin:'https://example.github.io', pathname:'/couple-board/', search:'', hash:'', protocol:'https:', href:'https://example.github.io/couple-board/' };
globalThis.history = { replaceState: function(){}, pushState: function(){} };
globalThis.navigator = { userAgent:'quickjs-test' };
globalThis.confirm = function(){ return true; };
globalThis.prompt = function(){ return null; };
var __timers = [];
globalThis.setTimeout = function(fn, ms){ __timers.push(fn); return __timers.length; };
globalThis.clearTimeout = function(){};
globalThis.setInterval = function(){ return 0; };
globalThis.clearInterval = function(){};
globalThis.scrollTo = function(){};
globalThis.addEventListener = function(){};
globalThis.fetch = function(){ return Promise.reject(new Error('no network in test')); };
""" % json.dumps(common.dom_tree(), ensure_ascii=False))

ctx.eval((ROOT/'tests/dom_shim.js').read_text())
ctx.eval((ROOT/'core.js').read_text())
ctx.eval((ROOT/'app.js').read_text())
print("init ok")
print(ctx.eval("document.getElementById('shopList').textContent"))
print(ctx.eval("document.getElementById('noteList').textContent"))
print(ctx.eval("document.getElementById('syncText2').textContent"))
print(ctx.eval("CoupleBoardApp._debug.cfg().user"))
print(ctx.eval("document.querySelectorAll('[data-user]').length"))

# ---- v1.6: 카카오맵 장소 검색·지도 UI가 화면에 있고 place 정규화가 동작하는지 ----
for _id in ('planPlaceQuery', 'planPlaceSearch', 'planPlaceNote', 'planPlaceResults',
            'planPlaceChip', 'planMapToggle', 'planMapWrap', 'planMap', 'planMapStatus', 'planMapCard',
            'summaryBanner', 'sumShopping', 'sumPlans', 'sumAnn', 'shopFilter', 'planFilter',
            'shopDoneToggle', 'shopDoneList', 'tabBadgeShopping', 'tabBadgePlans', 'tabBadgeAnn', 'tabBadgeNotes',
            'shopOptToggle', 'shopOptions',
            'editSheet', 'editBody', 'editClose', 'editBackdrop'):
    assert ctx.eval(f"!!document.getElementById('{_id}')"), 'missing #' + _id
assert ctx.eval("CoupleBoardCore.normPlace({name:'카페', address:'서울 성동구', lat:37.5, lng:127, url:'http://place.map.kakao.com/1'}).lat === 37.5")
assert ctx.eval("CoupleBoardCore.normPlace({name:'카페', lat:999, lng:127}) === null")
assert ctx.eval("Object.prototype.hasOwnProperty.call(CoupleBoardCore.normalizeBoard({plans:[{id:'p',title:'t',place:{name:'카페',lat:37.5,lng:127}}]}).plans[0], 'place')")
assert ctx.eval("CoupleBoardApp._debug.place.status() === 'idle'")
print('v1.6 place/map ui ok')

# ---- v1.7: 슬림 폼 · 필터 · 배지 · 요약 · 수정 시트가 실제로 동작하는지 ----
assert ctx.eval("document.getElementById('shopOptions').hidden === true")
assert ctx.eval("document.getElementById('planLink') === null"), 'v1.7.1: 계획 지도 링크 입력칸 없음'
assert ctx.eval("document.getElementById('planOptions') === null"), 'v1.7.1: 계획 세부 영역 없음'
assert ctx.eval("document.getElementById('planPhotoBtn') !== null"), 'v1.7.1: 계획 사진 버튼은 유지'
ctx.eval("""
CoupleBoardApp._debug.setBoard({
  shopping:[{id:'s1', name:'우유', owner:'아무나', memo:'', done:false, createdAt:1, updatedAt:1}],
  plans:[{id:'p1', title:'남산 산책', when:'2026-11-30', memo:'', link:'', done:false, createdAt:2, updatedAt:2}],
  anniversaries:[{id:'a1', title:'결혼기념일', date:'2024-05-20', yearly:true, createdAt:3, updatedAt:3}],
  notes:[]
});
""")
assert ctx.eval("document.getElementById('summaryBanner').hidden === false"), 'summary hidden'
assert ctx.eval("document.getElementById('sumShopping').textContent.indexOf('1') >= 0")
assert ctx.eval("document.getElementById('tabBadgeShopping').textContent === '1'")
assert ctx.eval("document.getElementById('shopDoneWrap').hidden === true"), 'done wrap'
assert ctx.eval("document.getElementById('shopDoneToggle').textContent.indexOf('✓ 완료 0') === 0")  # v1.8.92부터 '✓ 완료 N'
ctx.eval("CoupleBoardApp._debug.edit.open('shopping','s1')")
assert ctx.eval("document.getElementById('editSheet').classList.contains('open')")
assert ctx.eval("document.getElementById('editName').value === '우유'")
ctx.eval("document.getElementById('editName').value = '우유 2L'; document.getElementById('editSave').click();")
assert ctx.eval("CoupleBoardApp._debug.board().shopping[0].name === '우유 2L'")
assert ctx.eval("CoupleBoardApp._debug.board().shopping[0].updatedAt > 1")
ctx.eval("CoupleBoardApp._debug.edit.open('notes','x')")
assert ctx.eval("document.getElementById('editSheet').classList.contains('open') === false")
print('v1.7 slim/filter/badge/summary/edit ui ok')

# ---- v1.8.5: 설정창의 🔔 내 폰 알림 테스트 버튼 (기기 자체 알림 진단) ----
assert ctx.eval("!!document.getElementById('pushTest')"), 'missing #pushTest'
assert ctx.eval("document.getElementById('pushTest').textContent === '🔔 내 폰 알림 테스트'")
assert ctx.eval("document.getElementById('pushTest').hidden === true"), 'test button hidden by default'
assert ctx.eval("CoupleBoardApp._debug.pushState() !== 'on'")
ctx.eval("""
globalThis.PushManager = function(){};
globalThis.Notification = { permission: 'denied', requestPermission: function(){ return Promise.resolve('denied'); } };
navigator.serviceWorker = {};
CoupleBoardApp._debug.setPushSub({ endpoint: 'https://push.example.test/send/device-a' });
""")
assert ctx.eval("document.getElementById('pushTest').hidden === false"), 'test button appears when on'
assert ctx.eval("document.getElementById('pushDetail').textContent.indexOf('⚠️ 브라우저 알림 권한이 아직 꺼져 있어요(상태: denied)') === 0")
ctx.eval("document.getElementById('pushTest').click()")
assert ctx.eval("document.getElementById('pushDetail').textContent.indexOf('알림이 차단돼 있어요') >= 0")
assert ctx.eval("document.getElementById('toast').textContent.indexOf('알림이 차단돼 있어요') >= 0")
print('v1.8.5 push test button ok')

# ---- v1.8.8: 앱 테마 커스텀 확인 모달 ----
assert ctx.eval("!!document.getElementById('confirmDialog')"), 'missing #confirmDialog'
assert ctx.eval("document.getElementById('confirmDialog').hidden === true"), 'confirm hidden by default'
assert ctx.eval("document.getElementById('confirmDialog').getAttribute('role') === 'alertdialog'")
assert ctx.eval("CoupleBoardApp._debug.josa('할 일') === '을'")
assert ctx.eval("CoupleBoardApp._debug.josa('데이트') === '를'")
ctx.eval("""
CoupleBoardApp._debug.setBoard({ shopping: [{ id: 'c1', name: '정장보러가기(어디로?)', owner: '아무나', memo: '', done: false, createdAt: 1, updatedAt: 1 }], plans: [], anniversaries: [], notes: [] });
CoupleBoardApp._debug.edit.open('shopping', 'c1');
document.getElementById('editDelete').click();
""")
assert ctx.eval("document.getElementById('confirmDialog').hidden === false"), 'confirm not shown'
assert ctx.eval("document.getElementById('confirmTitle').textContent === '할 일 「정장보러가기(어디로?)」를 지울까요?'"), ctx.eval("document.getElementById('confirmTitle').textContent")
assert ctx.eval("document.getElementById('confirmOk').textContent === '지우기'")
assert ctx.eval("document.getElementById('confirmOk').className.indexOf('danger') >= 0")
assert ctx.eval("document.getElementById('confirmCancel').textContent === '취소'")
assert ctx.eval("document.getElementById('confirmDialog').textContent.indexOf('github.io') < 0")
ctx.eval("document.getElementById('confirmCancel').click()")
assert ctx.eval("document.getElementById('confirmDialog').hidden === true"), 'confirm not closed'
assert ctx.eval("document.getElementById('editSheet').classList.contains('open')"), 'edit sheet closed on cancel'
assert ctx.eval("!CoupleBoardApp._debug.board().shopping[0].deleted"), 'cancel deleted the item'
print('v1.8.8 confirm modal ok')

# ---- v1.8.11: 상단 날짜·날씨 / 기기별 사용자 / 쪽지 대화창 ----
assert ctx.eval("document.getElementById('syncBadge') === null"), 'top sync badge still there'
assert ctx.eval("!!document.getElementById('syncBadge2')"), 'settings sync badge missing'
assert ctx.eval("!!document.getElementById('headerDateWeather')"), 'header date/weather missing'
date_text = ctx.eval("document.getElementById('headerDate').textContent")
assert ctx.eval("/^\\d{1,2}월 \\d{1,2}일 \\([일월화수목금토]\\)$/.test(document.getElementById('headerDate').textContent)"), date_text
assert ctx.eval("document.getElementById('headerWeather').hidden === true"), 'weather should start hidden'
assert ctx.eval("!!document.querySelector('#userSwitch [data-user=\"도리\"]')"), 'settings user switch missing'
assert ctx.eval("CoupleBoardApp._debug.user.who() === '모고도리'"), ctx.eval("CoupleBoardApp._debug.user.who()")
assert ctx.eval("document.getElementById('noteList').className.indexOf('chat') >= 0"), 'chat list missing'
ctx.eval("""
CoupleBoardApp._debug.setBoard({ shopping: [], plans: [], anniversaries: [],
  notes: [{ id: 'm1', author: '도리', text: '안녕', createdAt: Date.now() - 1000, updatedAt: Date.now() - 1000 }] });
document.querySelector('[data-tab="notes"]').click();
""")
assert ctx.eval("document.querySelectorAll('#noteList .msg.theirs').length === 1"), 'theirs bubble missing'
assert ctx.eval("document.querySelectorAll('#noteList .chat-day').length === 1"), 'day divider missing'
assert ctx.eval("document.getElementById('noteText').getAttribute('placeholder') === '메시지 입력…'")
print('v1.8.11 header weather / device user / chat ok')

# ---- v1.8.12: 화면 테마(시스템·라이트·다크) · 쪽지 안 읽음 1 ----
assert ctx.eval("!!document.getElementById('themeSwitch')"), 'missing #themeSwitch'
assert ctx.eval("!!document.getElementById('themeHint')"), 'missing #themeHint'
assert ctx.eval("document.querySelectorAll('[data-theme-opt]').length === 3")
assert ctx.eval("CoupleBoardApp._debug.theme.current() === 'system'"), ctx.eval("CoupleBoardApp._debug.theme.current()")
assert ctx.eval("CoupleBoardApp._debug.theme.attr() === ''")
assert ctx.eval("CoupleBoardApp._debug.theme.scheme() === 'light dark'")
ctx.eval("document.querySelector('[data-theme-opt=\"dark\"]').click()")
assert ctx.eval("CoupleBoardApp._debug.theme.attr() === 'dark'"), ctx.eval("CoupleBoardApp._debug.theme.attr()")
assert ctx.eval("document.documentElement.style.colorScheme === 'dark'")
assert ctx.eval("localStorage.getItem('couple-board:theme:v1') === 'dark'")
assert ctx.eval("document.querySelector('[data-theme-opt=\"light\"]').getAttribute('aria-pressed') === 'false'")
ctx.eval("document.querySelector('[data-theme-opt=\"system\"]').click()")
assert ctx.eval("CoupleBoardApp._debug.theme.attr() === ''"), 'system did not clear data-theme'

ctx.eval("""
(function(){
  var now = Date.now();
  CoupleBoardApp._debug.setBoard({ shopping: [], plans: [], anniversaries: [],
    notes: [
      { id: 'k1', author: '도리', text: '잘 자', createdAt: now - 2000, updatedAt: now - 2000 },
      { id: 'k2', author: '모고도리', text: '응', createdAt: now - 1000, updatedAt: now - 1000 }
    ], chatRead: {} });
  document.querySelector('[data-tab="notes"]').click();
})()
""")
assert ctx.eval("document.querySelectorAll('#noteList .msg-status[data-state=\"sent\"]').length === 1"), 'unread mark missing'
assert ctx.eval("document.querySelector('#noteList .msg-status').querySelectorAll('circle').length === 2"), 'v1.8.40: sent는 빈 동그라미 2개'
assert ctx.eval("document.querySelector('#noteList .msg-status').getAttribute('aria-label')").endswith('님이 아직 읽지 않았어요'), 'v1.8.40: sent 안내 문구'
assert ctx.eval("CoupleBoardApp._debug.chat.readAt('모고도리') === (function(){ var m=0; CoupleBoardApp._debug.board().notes.forEach(function(n){ if (n.createdAt > m) m = n.createdAt; }); return m; })()")
assert ctx.eval("CoupleBoardApp._debug.board().chatRead['도리'] === undefined"), 'partner read should stay untouched'
print('v1.8.12 theme / chat unread ok')

# ---- v1.8.20: ＋ 없이 꾹 눌러 반응 · ⋯ 메뉴 경로 · 쪽지 알림 주소 ----
ctx.eval("""
CoupleBoardApp._debug.setBoard({ shopping: [], plans: [], anniversaries: [],
  notes: [{ id: 'z1', author: '모고도리', text: '꾹 눌러 봐', createdAt: Date.now() - 1000, updatedAt: Date.now() - 1000 }] });
document.querySelector('[data-tab="notes"]').click();
""")
assert ctx.eval("document.querySelectorAll('#noteList .react-add').length === 0"), 'v1.8.20: ＋ 버튼이 남아 있음'
assert ctx.eval("document.querySelectorAll('#noteList .msg-react').length === 0"), 'v1.8.20: 반응 없는 쪽지에 빈 줄'
assert ctx.eval("CoupleBoardApp._debug.note.longPressMs === 450"), 'v1.8.20: 꾹 누르기 0.45초'
ctx.eval("(function () { var b = document.querySelector('#noteList .msg[data-note-id=\\\"z1\\\"] .bubble');"
         " b.dispatchEvent({ type: 'pointerdown', pointerId: 1, clientX: 5, clientY: 5 }); })()")
ctx.eval("__timers.forEach(function (f) { f(); }); __timers.length = 0;")
assert ctx.eval("CoupleBoardApp._debug.note.pickerOpen() === 'z1'"), ctx.eval("CoupleBoardApp._debug.note.pickerOpen()")
assert ctx.eval("document.querySelectorAll('#noteList .react-pick').length === 5"), 'v1.8.20: 고르개 이모지 다섯'
ctx.eval("document.dispatchEvent({ type: 'pointerdown', target: document.getElementById('shopName') })")
assert ctx.eval("CoupleBoardApp._debug.note.pickerOpen() === ''"), 'v1.8.20: 바깥 클릭으로 닫히지 않음'
# v1.8.31: 메뉴의 ✏️ 수정은 전체 시트가 아니라 하단 미니 수정창을 연다
ctx.eval("CoupleBoardApp._debug.note.openPicker('z1')")
ctx.eval("document.querySelector('#noteList .msg[data-note-id=\\\"z1\\\"] [data-act=\\\"edit\\\"]').click()")
assert ctx.eval("CoupleBoardApp._debug.note.editBar() === true"), 'v1.8.31: 미니 수정창이 안 열림'
assert ctx.eval("CoupleBoardApp._debug.edit.isOpen() === false"), 'v1.8.31: 수정 시트가 함께 열림'
assert ctx.eval("CoupleBoardApp._debug.note.editOrigin() === '꾹 눌러 봐'"), 'v1.8.31: 원문 미리보기'
assert ctx.eval("CoupleBoardApp._debug.note.editDraft() === '꾹 눌러 봐'"), 'v1.8.31: 입력칸에 원문'
assert ctx.eval("CoupleBoardApp._debug.note.editing() === true"), 'v1.8.31: 원래 입력줄 감춤'
ctx.eval("CoupleBoardApp._debug.note.editText('꾹 눌러 봐!'); CoupleBoardApp._debug.note.editSave()")
assert ctx.eval("CoupleBoardApp._debug.board().notes[0].text === '꾹 눌러 봐!'"), 'v1.8.31: 수정 저장'
assert ctx.eval("CoupleBoardApp._debug.board().notes[0].updatedAt > 1000"), 'v1.8.31: updatedAt 갱신'
assert ctx.eval("CoupleBoardApp._debug.note.editBar() === false"), 'v1.8.31: 저장하면 수정창 닫힘'
# 전체 수정 시트(😊 반응 달기)는 점검 훅으로 직접 연다
ctx.eval("CoupleBoardApp._debug.edit.open('notes','z1')")
assert ctx.eval("!!document.getElementById('editReact')"), 'v1.8.20: 수정 시트에 반응 달기 없음'
ctx.eval("document.getElementById('editReact').click()")
assert ctx.eval("CoupleBoardApp._debug.edit.isOpen() === false"), 'v1.8.20: 메뉴에서 고르개 열 때 시트가 안 닫힘'
assert ctx.eval("CoupleBoardApp._debug.note.pickerOpen() === 'z1'"), 'v1.8.20: 메뉴에서 고르개가 안 열림'
ctx.eval("CoupleBoardApp._debug.note.closePicker()")
# v1.8.31: 꾹 누르기 도구창(contextmenu)은 시간 조건 없이 늘 막는다
assert ctx.eval("(function(){var ev={type:'contextmenu'}; document.querySelector('#noteList .bubble').dispatchEvent(ev); return ev.defaultPrevented === true;})()"), 'v1.8.31: 말풍선 contextmenu'
assert ctx.eval("CoupleBoardApp._debug.note.blockMenu({preventDefault:function(){this.blocked=true;}}).blocked !== true"), 'v1.8.31: blockMenu 반환값'
ctx.eval("CoupleBoardApp._debug.note.openPicker('z1')")
assert ctx.eval("(function(){var ev={type:'contextmenu'}; document.querySelector('#noteList .msg-menu').dispatchEvent(ev); return ev.defaultPrevented === true;})()"), 'v1.8.31: 메뉴 contextmenu'
ctx.eval("CoupleBoardApp._debug.note.closePicker()")
# v1.8.31: 보낼 때 토스트가 뜨지 않는다
ctx.eval("document.getElementById('toast').textContent = ''")
ctx.eval("document.getElementById('noteText').value = '스모크 전송'; document.getElementById('noteForm').dispatchEvent({type:'submit'})")
assert ctx.eval("document.getElementById('toast').textContent === ''"), 'v1.8.31: 전송 토스트 없음'
assert ctx.eval("CoupleBoardApp._debug.note.url('') === './#tab=notes'"), 'v1.8.20: 쪽지 알림 주소(#tab=notes)'
assert ctx.eval("CoupleBoardApp._debug.pushMessageFor('notes', { id: 'z2', text: '안녕' }).url === './#tab=notes'")
assert ctx.eval("CoupleBoardApp._debug.notify.tab() === 'notes'"), 'v1.8.20: 지금 탭 점검'
print('v1.8.20 long press picker / menu / note url ok')

# ---- v1.8.21: 맨 아래 쪽지의 반응 고르개가 입력줄에 가리지 않게 ----
assert ctx.eval("CoupleBoardApp._debug.note.pickerMargin === 12"), 'v1.8.21: 고르개 여유 12px'
ctx.eval("CoupleBoardApp._debug.note.closePicker()")
ctx.eval("""
CoupleBoardApp._debug.setBoard({ shopping: [], plans: [], anniversaries: [],
  notes: [{ id: 'y1', author: '도리', text: '맨 아래 쪽지', createdAt: Date.now() - 2000, updatedAt: Date.now() - 2000 },
          { id: 'y2', author: '모고도리', text: '마지막', createdAt: Date.now() - 1000, updatedAt: Date.now() - 1000 }] });
document.querySelector('[data-tab=\"notes\"]').click();
""")
assert ctx.eval("document.getElementById('noteList').className.indexOf('has-picker') < 0"), 'v1.8.21: 열기 전 has-picker'
ctx.eval("CoupleBoardApp._debug.note.picker('y2')")
assert ctx.eval("document.getElementById('noteList').className.indexOf('has-picker') >= 0"), 'v1.8.21: 고르개가 열리면 has-picker'
assert ctx.eval("document.querySelectorAll('#noteList .msg[data-note-id=\"y2\"] .react-pick').length === 5"), 'v1.8.21: 맨 아래 쪽지 고르개'
# 화면 배치를 못 재는 스텁에서는 스크롤을 건드리지 않고 조용히 끝난다
ctx.eval("var __box = document.getElementById('noteList'); __box.scrollTop = 42;")
assert ctx.eval("CoupleBoardApp._debug.note.ensure('y2') === false"), 'v1.8.21: rect 없으면 보정 안 함'
assert ctx.eval("document.getElementById('noteList').scrollTop === 42"), 'v1.8.21: 스크롤 그대로'
ctx.eval("CoupleBoardApp._debug.note.picker('y2')")
assert ctx.eval("document.getElementById('noteList').className.indexOf('has-picker') < 0"), 'v1.8.21: 닫으면 has-picker 없음'
print('v1.8.21 picker above composer ok')

# ---- v1.8.22: 할 일 반복 — 매주 고르고 추가한 뒤 완료하면 다음 회차가 생기는지 ----
ctx.eval("""
CoupleBoardApp._debug.setBoard({ shopping: [], plans: [], anniversaries: [], notes: [] });
document.querySelector('[data-tab="shopping"]').click();
(function () {
  var opts = document.getElementById('shopOptions');
  if (opts.hidden) document.getElementById('shopOptToggle').click();
  document.querySelector('#shopRepeat [data-repeat="weekly"]').click();
  // 오늘 요일은 처음부터 골라져 있으니(누르면 꺼짐) 오늘과 다른 두 요일을 고른다.
  var td = new Date().getDay(); globalThis.__D1 = (td + 3) % 7; globalThis.__D2 = (td + 5) % 7;
  document.querySelector('#shopRepeatDays [data-day="' + __D1 + '"]').click();
  document.querySelector('#shopRepeatDays [data-day="' + __D2 + '"]').click();
  document.getElementById('shopName').value = '쓰레기 버리기';
  document.getElementById('shopMemo').value = '현관 앞';
  document.getElementById('shopForm').dispatchEvent({ type: 'submit' });
})();
""")
assert ctx.eval("CoupleBoardCore.formatRepeatLabel(CoupleBoardApp._debug.board().shopping[0].repeat).indexOf('매주 ') === 0"), \
    ctx.eval("CoupleBoardCore.formatRepeatLabel(CoupleBoardApp._debug.board().shopping[0].repeat)")
assert ctx.eval("CoupleBoardApp._debug.board().shopping[0].repeat.days.indexOf(__D1) >= 0 && CoupleBoardApp._debug.board().shopping[0].repeat.days.indexOf(__D2) >= 0")
assert ctx.eval("document.getElementById('shopList').textContent.indexOf('매주') >= 0"), 'v1.8.22: 반복 배지가 카드에 없음'
assert ctx.eval("CoupleBoardApp._debug.repeat.draft().freq === 'none'"), 'v1.8.22: 추가 후 반복 초기화 안 됨'
ctx.eval("""
(function () {
  var card = document.getElementById('shopList').childNodes[0];
  card.querySelector('.check').click();
})();
""")
assert ctx.eval("CoupleBoardApp._debug.board().shopping.length === 2"), 'v1.8.22: 다음 회차가 생기지 않음'
assert ctx.eval("CoupleBoardApp._debug.board().shopping.filter(function (x) { return !x.done; }).length === 1"), 'v1.8.22: 다음 회차가 미완료가 아님'
assert ctx.eval("CoupleBoardApp._debug.board().shopping.filter(function (x) { return x.done; })[0].repeatSpawned === true"), 'v1.8.22: repeatSpawned 표시 없음'
assert ctx.eval("!!CoupleBoardCore.nextRepeatDate({freq:'monthly',day:31},'2026-01-31')"), 'v1.8.22: 매달 말일 보정'
assert ctx.eval("CoupleBoardCore.nextRepeatDate({freq:'monthly',day:31},'2026-01-31') === '2026-02-28'"), 'v1.8.22: 매달 31일 → 2월 28일'
print('v1.8.22 repeat todo next occurrence ok')

# ---- v1.8.23: Realtime 채널 이름(해시) · 입력 중(...) 말풍선 ----
assert ctx.eval("CoupleBoardApp._debug.realtime.hash('abc')") == 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad', 'v1.8.23: SHA-256(abc)'
assert ctx.eval("CoupleBoardApp._debug.realtime.channel().indexOf('room:') === 0"), 'v1.8.23: 채널 이름 접두어'
assert ctx.eval("CoupleBoardApp._debug.realtime.topic() === 'realtime:' + CoupleBoardApp._debug.realtime.channel()"), 'v1.8.23: 토픽'
# WebSocket이 없는 환경(테스트 스텁)에서는 조용히 예전 5초 폴링으로 남는다
assert ctx.eval("CoupleBoardApp._debug.realtime.start() === false"), 'v1.8.23: WebSocket 없으면 시작 안 함'
assert ctx.eval("CoupleBoardApp._debug.realtime.state() === 'off'"), 'v1.8.23: 상태 off'
assert ctx.eval("CoupleBoardApp._debug.realtime.pollMs() === 5000"), 'v1.8.23: 폴백 5초'
# 상대의 typing:true → 목록 맨 끝에 이름 + 점 세 개 말풍선
ctx.eval("""
CoupleBoardApp._debug.setBoard({ shopping: [], plans: [], anniversaries: [],
  notes: [{ id: 'r1', author: '도리', text: '오늘 뭐 해?', createdAt: Date.now() - 1000, updatedAt: Date.now() - 1000 }] });
document.querySelector('[data-tab="notes"]').click();
""")
assert ctx.eval("""CoupleBoardApp._debug.realtime.raw(JSON.stringify({ topic: 't', event: 'broadcast',
  payload: { type: 'broadcast', event: 'typing', payload: { user: '모고도리', typing: true } } }))""") is False, 'v1.8.23: 내 이름 typing은 무시'
assert ctx.eval("CoupleBoardApp._debug.realtime.peer.on() === false"), 'v1.8.23: 내 이름 typing이 말풍선을 띄움'
assert ctx.eval("""CoupleBoardApp._debug.realtime.raw(JSON.stringify({ topic: 't', event: 'broadcast',
  payload: { type: 'broadcast', event: 'typing', payload: { user: '도리', typing: true } } }))""") is True, 'v1.8.23: typing 수신 처리'
assert ctx.eval("CoupleBoardApp._debug.realtime.peer.on() === true"), 'v1.8.23: 입력중 말풍선이 안 뜸'
assert ctx.eval("CoupleBoardApp._debug.realtime.peer.user()") == '도리', 'v1.8.23: 입력중 이름'
assert ctx.eval("CoupleBoardApp._debug.realtime.peer.dots() === 3"), 'v1.8.23: 점 3개'
assert ctx.eval("CoupleBoardApp._debug.realtime.peer.text().replace(/\\s/g,'') === '도리•••'"), \
    ctx.eval("CoupleBoardApp._debug.realtime.peer.text()")
assert ctx.eval("CoupleBoardApp._debug.realtime.peer.isLast() === true"), 'v1.8.23: 목록 맨 끝에 붙지 않음'
assert ctx.eval("""CoupleBoardApp._debug.realtime.raw(JSON.stringify({ topic: 't', event: 'broadcast',
  payload: { type: 'broadcast', event: 'typing', payload: { user: '도리', typing: false } } }))""") is True, 'v1.8.23: typing:false 수신'
assert ctx.eval("CoupleBoardApp._debug.realtime.peer.on() === false"), 'v1.8.23: typing:false에도 말풍선이 남음'
assert ctx.eval("document.getElementById('noteList').querySelectorAll('.msg.typing').length === 0"), 'v1.8.23: 말풍선 DOM이 남음'
print('v1.8.23 realtime typing bubble ok')

# ---- v1.8.24: 고화질 사진 · 전송 대기열 · 접속 중 표시 · 쪽지 검색/사진 모아보기 ----
assert ctx.eval("CoupleBoardApp._debug.photo.maxSide === 1600"), 'v1.8.24: 사진 최대 1600px'
assert ctx.eval("CoupleBoardApp._debug.photo.quality === 0.82"), 'v1.8.24: 사진 품질 0.82'
assert ctx.eval("CoupleBoardApp._debug.photo.target === 450000"), 'v1.8.24: 사진 목표 450KB'
assert ctx.eval("CoupleBoardApp._debug.photo.maxLen >= 450000"), 'v1.8.24: data URL 상한'
assert ctx.eval("CoupleBoardApp._debug.photo.isUrl('https://testproj.supabase.co/storage/v1/object/public/board-photos/aa/bb.webp') === true"), 'v1.8.24: Storage 주소 허용'
assert ctx.eval("CoupleBoardApp._debug.photo.safe('https://evil.test/storage/v1/object/public/board-photos/aa/bb.webp') === ''"), 'v1.8.24: 다른 호스트 거부'
assert ctx.eval("CoupleBoardApp._debug.photo.uploadUrl().indexOf('/functions/v1/upload-photo') >= 0"), 'v1.8.24: 업로드 함수 주소'
assert ctx.eval("!!document.getElementById('noteSearchBtn') && !!document.getElementById('noteGalleryBtn')"), 'v1.8.24: 검색·사진 버튼'
assert ctx.eval("!!document.getElementById('notePresence') && !!document.getElementById('gallerySheet')"), 'v1.8.24: 접속 중·갤러리 UI'

URL24 = 'https://testproj.supabase.co/storage/v1/object/public/board-photos/aabbccdd11223344/photo-1.webp'
ctx.eval("""
CoupleBoardApp._debug.setBoard({
  shopping: [{ id: 'h1', name: '장보기', photo: '%s', createdAt: 100, updatedAt: 100 }],
  plans: [],
  anniversaries: [],
  notes: [
    { id: 'q1', author: '도리', text: '오늘 저녁 김치찌개 어때', createdAt: 1000, updatedAt: 1000 },
    { id: 'q2', author: '모고도리', text: '좋아', photos: ['%s', '%s'], createdAt: 2000, updatedAt: 2000 }
  ]
});
document.querySelector('[data-tab="notes"]').click();
""" % (URL24, URL24, URL24))
assert ctx.eval("CoupleBoardApp._debug.gallery.entries().length === 3"), 'v1.8.24: 갤러리 사진 수'
assert ctx.eval("CoupleBoardApp._debug.search.listIds().join(',') === 'q1,q2'"), 'v1.8.24: 쪽지 목록'
ctx.eval("CoupleBoardApp._debug.search.open();")
assert ctx.eval("CoupleBoardApp._debug.search.barShown() === true"), 'v1.8.24: 검색창이 안 열림'
ctx.eval("CoupleBoardApp._debug.search.set('김치');")
assert ctx.eval("CoupleBoardApp._debug.search.listIds().join(',') === 'q1'"), 'v1.8.24: 검색 필터'
assert ctx.eval("CoupleBoardApp._debug.search.countText() === '1건'"), 'v1.8.24: 검색 건수'
ctx.eval("CoupleBoardApp._debug.search.close();")
assert ctx.eval("CoupleBoardApp._debug.search.barShown() === false"), 'v1.8.24: 검색 닫기'
assert ctx.eval("CoupleBoardApp._debug.search.listIds().join(',') === 'q1,q2'"), 'v1.8.24: 닫으면 전체 복귀'
ctx.eval("CoupleBoardApp._debug.gallery.open();")
assert ctx.eval("CoupleBoardApp._debug.gallery.items() === 3"), 'v1.8.24: 갤러리 칸 수'
assert ctx.eval("CoupleBoardApp._debug.gallery.count() === '3장'"), 'v1.8.24: 갤러리 장수'
ctx.eval("CoupleBoardApp._debug.gallery.close();")
assert ctx.eval("CoupleBoardApp._debug.presence.on() === false"), 'v1.8.24: 접속 중 없음'
assert ctx.eval("CoupleBoardApp._debug.presence.hidden() === true"), 'v1.8.24: 접속 중 숨김'
assert ctx.eval("CoupleBoardApp._debug.outbox.count() === 0"), 'v1.8.24: 로컬 모드 대기열 없음'
assert ctx.eval("CoupleBoardApp._debug.outbox.storageKey === 'couple-board:outbox:v1'"), 'v1.8.24: 대기열 저장 키'
print('v1.8.24 photo storage / outbox / presence / search / gallery ok')

# ---- v1.8.25: 사진 모아보기 12장 — 라이트박스가 6장에서 잘리지 않는다 ----
ctx.eval("""
(function () {
  var notes = [];
  for (var i = 0; i < 12; i++) {
    notes.push({ id: 's25-' + i, author: '도리', text: '사진 ' + (i + 1),
                 photo: 'data:image/webp;base64,UklGR25QAAB' + (10 + i) + 'Q==',
                 createdAt: 1000 * (i + 1), updatedAt: 1000 * (i + 1) });
  }
  CoupleBoardApp._debug.setBoard({ shopping: [], plans: [], anniversaries: [], notes: notes, chatRead: {} });
  document.querySelector('[data-tab="notes"]').click();
  CoupleBoardApp._debug.gallery.open();
})();
""")
assert ctx.eval("CoupleBoardApp._debug.gallery.items() === 12"), 'v1.8.25: 갤러리 12칸'
assert ctx.eval("CoupleBoardApp._debug.gallery.count() === '12장'"), 'v1.8.25: 갤러리 12장'
ctx.eval("document.getElementById('galleryGrid').querySelectorAll('.g-item')[7].click();")
assert ctx.eval("CoupleBoardApp._debug.lightbox.state().total === 12"), 'v1.8.25: 라이트박스 목록 12장'
assert ctx.eval("CoupleBoardApp._debug.lightbox.state().count === '8 / 12'"), 'v1.8.25: 8번째를 누르면 8 / 12'
assert ctx.eval("(function(){ var s = CoupleBoardApp._debug.lightbox.state();"
                " return s.src === CoupleBoardApp._debug.gallery.entries()[7].src; })()"), \
    'v1.8.25: 누른 사진이 열림'
ctx.eval("for (var _s = 0; _s < 4; _s++) CoupleBoardApp._debug.lightbox.step(1);")
assert ctx.eval("CoupleBoardApp._debug.lightbox.state().count === '12 / 12'"), 'v1.8.25: 끝까지 12 / 12'
ctx.eval("CoupleBoardApp._debug.closeLightbox(); CoupleBoardApp._debug.gallery.close();")
print('v1.8.25 gallery lightbox 12 photos ok')

# ---- v1.8.26: 반응 고르개 — 같은 줄(.msg·.msg-react)의 가로 빈 공간을 누르면 닫힌다 ----
ctx.eval("""
(function () {
  var now = Date.now();
  CoupleBoardApp._debug.setBoard({ shopping: [], plans: [], anniversaries: [],
    notes: [
      { id: 'w1', author: '도리', text: '첫 쪽지', createdAt: now - 2000, updatedAt: now - 2000 },
      { id: 'w2', author: '모고도리', text: '둘째 쪽지', createdAt: now - 1000, updatedAt: now - 1000 }
    ], chatRead: {} });
  document.querySelector('[data-tab="notes"]').click();
})()
""")
_MSG1 = '#noteList .msg[data-note-id=\\"w1\\"]'
_REACT1 = _MSG1 + ' .msg-react'
_PICKER1 = _MSG1 + ' .react-picker'
_PICK1 = _MSG1 + ' .react-pick'
_BUBBLE1 = _MSG1 + ' .bubble'
_BUBBLE2 = '#noteList .msg[data-note-id=\\"w2\\"] .bubble'
ctx.eval("CoupleBoardApp._debug.note.openPicker('w1')")
assert ctx.eval("CoupleBoardApp._debug.note.pickerOpen() === 'w1'")
for _css, _want, _label in ((_MSG1, True, '.msg 가로 빈 공간은 바깥'),
                            (_REACT1, True, '.msg-react 가로 빈 공간은 바깥'),
                            (_PICKER1, False, '고르개 알약은 안'),
                            (_PICK1, False, '고르개 이모지 버튼은 안'),
                            (_BUBBLE1, False, '열린 쪽지의 말풍선은 안'),
                            (_BUBBLE2, True, '다른 쪽지의 말풍선은 바깥')):
    assert ctx.eval("CoupleBoardApp._debug.note.outside(document.querySelector('%s'))" % _css) is _want, \
        'v1.8.26: ' + _label
# .msg 가로 빈 공간 click → 바로 닫힘
ctx.eval("document.dispatchEvent({ type: 'click', target: document.querySelector('%s') })" % _MSG1)
assert ctx.eval("CoupleBoardApp._debug.note.pickerOpen() === ''"), 'v1.8.26: .msg 빈 공간 click으로 안 닫힘'
# .msg-react 가로 빈 공간 pointerdown → 바로 닫힘
ctx.eval("CoupleBoardApp._debug.note.openPicker('w1')")
ctx.eval("document.dispatchEvent({ type: 'pointerdown', target: document.querySelector('%s') })" % _REACT1)
assert ctx.eval("CoupleBoardApp._debug.note.pickerOpen() === ''"), 'v1.8.26: .msg-react 빈 공간으로 안 닫힘'
# 고르개 안(.react-picker·.react-pick) click → 열린 채 유지
ctx.eval("CoupleBoardApp._debug.note.openPicker('w1')")
ctx.eval("document.dispatchEvent({ type: 'click', target: document.querySelector('%s') })" % _PICKER1)
assert ctx.eval("CoupleBoardApp._debug.note.pickerOpen() === 'w1'"), 'v1.8.26: 고르개 안 click에 닫힘'
ctx.eval("document.dispatchEvent({ type: 'click', target: document.querySelector('%s') })" % _PICK1)
assert ctx.eval("CoupleBoardApp._debug.note.pickerOpen() === 'w1'"), 'v1.8.26: 이모지 버튼 click에 닫힘'
# 꾹 눌러 연 뒤 손을 뗄 때 오는 click(.msg 빈 공간)은 그 한 번만 무시한다
ctx.eval("CoupleBoardApp._debug.note.closePicker()")
assert ctx.eval("CoupleBoardApp._debug.note.swallow() === false"), 'v1.8.26: 꾹 누르기 전 click 무시 표시'
ctx.eval("(function () { var b = document.querySelector('%s');"
         " b.dispatchEvent({ type: 'pointerdown', pointerId: 1, clientX: 5, clientY: 5 }); })()" % _BUBBLE1)
ctx.eval("__timers.forEach(function (f) { f(); }); __timers.length = 0;")
assert ctx.eval("CoupleBoardApp._debug.note.pickerOpen() === 'w1'"), 'v1.8.26: 꾹 눌러 고르개가 안 열림'
assert ctx.eval("CoupleBoardApp._debug.note.swallow() === true"), 'v1.8.26: 꾹 누르기 click 무시 표시가 안 켜짐'
ctx.eval("document.dispatchEvent({ type: 'click', target: document.querySelector('%s') })" % _MSG1)
assert ctx.eval("CoupleBoardApp._debug.note.pickerOpen() === 'w1'"), 'v1.8.26: 꾹 누른 직후 click에 닫힘'
assert ctx.eval("CoupleBoardApp._debug.note.swallow() === false"), 'v1.8.26: click 무시 표시가 안 풀림'
# 다음 진짜 누름은 그대로 닫는다
ctx.eval("document.dispatchEvent({ type: 'click', target: document.querySelector('%s') })" % _MSG1)
assert ctx.eval("CoupleBoardApp._debug.note.pickerOpen() === ''"), 'v1.8.26: 꾹 누른 뒤 다음 click이 안 닫힘'
# 꾹 눌러 연 바로 뒤에 바깥을 눌러도(pointerdown) 닫힌다
ctx.eval("(function () { var b = document.querySelector('%s');"
         " b.dispatchEvent({ type: 'pointerdown', pointerId: 2, clientX: 5, clientY: 5 }); })()" % _BUBBLE1)
ctx.eval("__timers.forEach(function (f) { f(); }); __timers.length = 0;")
assert ctx.eval("CoupleBoardApp._debug.note.pickerOpen() === 'w1'"), 'v1.8.26: 두 번째 꾹 누르기'
ctx.eval("document.dispatchEvent({ type: 'pointerdown', target: document.querySelector('%s') })" % _REACT1)
assert ctx.eval("CoupleBoardApp._debug.note.pickerOpen() === ''"), 'v1.8.26: 꾹 누른 뒤 pointerdown으로 안 닫힘'
print('v1.8.26 picker closes on same-row blank space ok')

# ---- v1.8.27: 상단 헤더 슬림화 — 제목 줄 대신 날짜·날씨, 그 아래 요약 배지 ----
ctx.eval("""
(function () {
  var now = Date.now();
  CoupleBoardApp._debug.setBoard({
    shopping: [{ id: 's27', name: '분리수거', done: false, createdAt: now - 2000, updatedAt: now - 2000 }],
    plans: [],
    anniversaries: [{ id: 'a27', title: '우젤귀 도리 생일', date: '2027-06-12', yearly: false, createdAt: now - 1000, updatedAt: now - 1000 }],
    notes: []
  });
})()
""")
assert ctx.eval("document.querySelector('.brand h1').className === 'sr-only'"), 'v1.8.27: 제목이 화면 낭독기용이 아님'
assert ctx.eval("document.querySelector('.brand h1').textContent === '도리 보드'"), 'v1.8.27: h1 글자'
assert ctx.eval("document.querySelector('.brand #summaryBanner') !== null"), 'v1.8.27: 요약 배지가 .brand 안이 아님'
assert ctx.eval("document.getElementById('summaryBanner').parentNode === document.querySelector('.brand .sub').parentNode"), \
    'v1.8.27: 날짜·날씨와 요약 배지가 다른 칸'
assert ctx.eval("(function(){var p=document.getElementById('summaryBanner').parentNode,n=[],k;"
                "for(k=0;k<p.childNodes.length;k++){var c=p.childNodes[k];"
                "if(c.tagName&&c.tagName!=='#TEXT')n.push(c);}"
                "var a=n.indexOf(document.querySelector('.brand .sub')),b=n.indexOf(document.getElementById('summaryBanner'));"
                "return a>=0&&b>=0&&a<b;})()"), 'v1.8.27: 날짜·날씨가 요약 배지 아래'
assert ctx.eval("document.querySelector('.brand .sub #headerDateWeather') !== null"), 'v1.8.27: 날짜·날씨 자리'
assert ctx.eval("document.getElementById('headerDate').textContent.length > 0"), 'v1.8.27: 날짜가 비어 있음'
assert ctx.eval("document.getElementById('summaryBanner').hidden === false"), 'v1.8.27: 배너가 숨겨짐'
assert ctx.eval("document.getElementById('sumShopping').textContent === '할 일 1개'"), 'v1.8.27: 할 일 배지'
assert ctx.eval("document.getElementById('sumAnn').textContent.indexOf('우젤귀 도리 생일') >= 0"), 'v1.8.27: 기념일 배지'
assert ctx.eval("document.querySelector('.brand img').getAttribute('width') === '32'"), 'v1.8.27: 아이콘 32px'
# 모두 숨겨지면 날짜·날씨 한 줄만 남는다
ctx.eval("CoupleBoardApp._debug.setBoard({ shopping: [], plans: [], anniversaries: [], notes: [] })")
assert ctx.eval("document.getElementById('summaryBanner').hidden === true"), 'v1.8.27: 빈 보드에서 배너'
assert ctx.eval("document.getElementById('sumShopping').hidden === true"), 'v1.8.27: 빈 보드에서 할 일 칩'
assert ctx.eval("document.getElementById('headerDate').textContent.length > 0"), 'v1.8.27: 빈 보드에서 날짜'
print('v1.8.27 slim header ok')

# ---- v1.8.28: 사진 첨부 속도(createObjectURL·여러 장 동시 준비) · 쪽지·반응 즉시 반영 ----
def _drain():
    for _ in range(80):
        try:
            if not ctx.execute_pending_job():
                break
        except Exception:
            break

# 사진: 일반 사진은 blob 주소로 바로 디코딩하고, 여러 장은 동시에 준비한다
ctx.eval("""
(function () {
  globalThis.__P28 = { made: 0, revoked: 0, loads: [], lastSrc: '' };
  globalThis.__REAL_CREATE28 = document.createElement;
  globalThis.URL = {
    createObjectURL: function () { __P28.made++; return 'blob:smoke/' + __P28.made; },
    revokeObjectURL: function () { __P28.revoked++; }
  };
  document.createElement = function (tag) {
    if (String(tag).toLowerCase() !== 'canvas') return __REAL_CREATE28.call(document, tag);
    return {
      width: 0, height: 0,
      getContext: function () { return { fillStyle: '', fillRect: function () {}, drawImage: function () {} }; },
      toDataURL: function () {
        var m = /blob:smoke\\/(\\d+)/.exec(String(__P28.lastSrc || ''));
        return 'data:image/webp;base64,QUFB' + (m ? m[1] : '0') + new Array(80).join('A');
      }
    };
  };
  globalThis.Image = function () {
    var self = this;
    self.naturalWidth = 1200; self.naturalHeight = 800;
    var src = '';
    Object.defineProperty(self, 'src', {
      get: function () { return src; },
      set: function (v) {
        src = String(v);
        __P28.loads.push({ src: src, fire: function () { __P28.lastSrc = src; if (self.onload) self.onload(); } });
      }
    });
  };
})();
""")
ctx.eval("CoupleBoardApp._debug.setNotePhotos([]); CoupleBoardApp._debug.pickNotePhotos(["
         "{ type: 'image/jpeg', name: '1.jpg' }, { type: 'image/jpeg', name: '2.jpg' }])")
assert ctx.eval("__P28.made === 2"), 'v1.8.28: 두 장이 동시에 준비되지 않음'
assert ctx.eval("__P28.loads.length === 2"), 'v1.8.28: 이미지 디코딩이 동시에 시작되지 않음'
# v1.8.33: 변환이 끝나기 전에도 두 칸이 이미 서 있다(blob: 썸네일)
assert ctx.eval("CoupleBoardApp._debug.noteStrip().length === 2"), 'v1.8.33: 고른 즉시 미리보기 칸이 없음'
assert ctx.eval("CoupleBoardApp._debug.noteStrip().every(function (s) { return s.blob && s.state === 'converting'; })"), 'v1.8.33: 미리보기가 blob 썸네일이 아님'
assert ctx.eval("document.getElementById('notePhotoPreview').querySelectorAll('img').length === 2"), 'v1.8.33: 미리보기 그림이 바로 안 뜸'
assert ctx.eval("document.getElementById('notePhotoBtn').disabled === false"), 'v1.8.33: 변환 중에 사진 버튼을 잠금'
ctx.eval("__P28.loads[1].fire();")  # 둘째 장이 먼저 끝나도
_drain()
assert ctx.eval("CoupleBoardApp._debug.noteStrip().length === 2"), 'v1.8.33: 순서를 지키지 않음'
assert ctx.eval("CoupleBoardApp._debug.notePhotos().length === 1 && CoupleBoardApp._debug.notePhotos()[0].indexOf('QUFB2') > 0"), 'v1.8.33: 끝난 장이 제 칸에 안 들어감'
ctx.eval("__P28.loads[0].fire();")
_drain()
# 첫 장이 끝나는 순간 이미 끝나 있던 둘째 장까지 한꺼번에 채워진다(고른 순서대로)
assert ctx.eval("CoupleBoardApp._debug.notePhotos().length === 2"), 'v1.8.28: 첫 장이 끝나도 미리보기가 안 뜸'
assert ctx.eval("CoupleBoardApp._debug.notePhotos()[0].indexOf('QUFB1') > 0"), 'v1.8.28: 고른 순서가 뒤바뀜'
assert ctx.eval("__P28.revoked === 2"), 'v1.8.28: blob 주소를 정리하지 않음'
assert ctx.eval("CoupleBoardApp._debug.photo.parallel === 3"), 'v1.8.28: 동시 준비 장수'
ctx.eval("CoupleBoardApp._debug.setNotePhotos([]); globalThis.URL = undefined;")
_drain()
ctx.eval("CoupleBoardApp._debug.preparePhoto({ type: 'image/png', size: 100 })")
_drain()
ctx.eval("(function(){ globalThis.URL = { createObjectURL: function(){ return ''; }, revokeObjectURL: function(){} }; })()")
print('v1.8.28 photo objectURL / parallel prepare ok')

# 쪽지·반응: 진행 중 동기화와 겹쳐도 '전송 대기 중'에 갇히지 않는다
ctx.eval("""
(function () {
  globalThis.__S28 = { pending: [], sent: 0 };
  function reply(status, obj) {
    return { ok: status >= 200 && status < 300, status: status,
             text: function () { return Promise.resolve(obj === undefined ? '' : JSON.stringify(obj)); } };
  }
  globalThis.fetch = function (url, opts) {
    __S28.sent++;
    var u = String(url), body = {};
    try { body = JSON.parse((opts && opts.body) || '{}') || {}; } catch (e) { body = {}; }
    return new Promise(function (resolve) {
      __S28.pending.push(function () {
        if (u.indexOf('/functions/v1/') >= 0) { resolve(reply(200, { ok: true, url: '' })); return; }
        if (u.indexOf('dory_get_board_stamp') >= 0) { resolve(reply(200, [])); return; }
        if (u.indexOf('dory_get_board') >= 0) { resolve(reply(200, [])); return; }
        if (u.indexOf('dory_upsert_board') >= 0) {
          resolve(reply(200, [{ updated_at: new Date().toISOString().replace('Z', '+00:00') }]));
          return;
        }
        resolve(reply(204));
      });
    });
  };
  document.querySelector('[data-tab="settings"]').click();
  document.getElementById('sbUrl').value = 'https://smoke.supabase.co';
  document.getElementById('sbKey').value = 'anon-key-for-test-0123456789abcdef';
  document.getElementById('sbRoom').value = 'smoke-room';
  document.getElementById('sbSave').click();
})();
""")
_drain()
assert ctx.eval("CoupleBoardApp._debug.sync.busy() === true"), 'v1.8.28: 동기화가 진행 중이 아님'
assert ctx.eval("CoupleBoardApp._debug.realtime.peerSync({ user: '도리' }) === true"), 'v1.8.28: 진행 중 상대 신호를 버림'
assert ctx.eval("CoupleBoardApp._debug.sync.pending() === true"), 'v1.8.28: 후속 동기화 대기 표시 없음'
# 진행 중에 일반 쪽지를 보낸다 — 온라인인데 '전송 대기 중'에 갇히면 안 된다
ctx.eval("document.querySelector('[data-tab=\"notes\"]').click();"
         "document.getElementById('noteText').value = '우웅';"
         "document.getElementById('noteForm').dispatchEvent({ type: 'submit' });")
_drain()
assert ctx.eval("CoupleBoardApp._debug.outbox.count() === 1"), 'v1.8.28: 쪽지가 대기열에 안 들어감'
for _ in range(6):
    ctx.eval("__S28.pending.splice(0, __S28.pending.length).forEach(function (f) { f(); });")
    _drain()
assert ctx.eval("CoupleBoardApp._debug.sync.busy() === false"), 'v1.8.28: 동기화가 끝나지 않음'
assert ctx.eval("CoupleBoardApp._debug.sync.pending() === false"), 'v1.8.28: 후속 동기화 표시가 안 풀림'
assert ctx.eval("CoupleBoardApp._debug.outbox.count() === 0"), 'v1.8.28: 쪽지가 전송 대기 중에 갇힘'
ctx.eval("CoupleBoardApp._debug.sync.commit({ immediate: true })")
_drain()
assert ctx.eval("CoupleBoardApp._debug.sync.busy() === true || __S28.sent > 0"), 'v1.8.28: 즉시 반영이 서버로 안 감'
for _ in range(4):
    ctx.eval("__S28.pending.splice(0, __S28.pending.length).forEach(function (f) { f(); });")
    _drain()
print('v1.8.28 instant push / in-flight outbox ok')

# ---- v1.8.29: 채팅·반응이 서버 왕복 없이 바로 보인다 · 화면 문구 '채팅' ----
assert ctx.eval("document.querySelector('[data-tab=\"notes\"] .lbl').textContent === '채팅'"), 'v1.8.29: 탭 이름이 채팅이 아님'
assert ctx.eval("document.getElementById('h-notes').textContent.indexOf('채팅') >= 0"), 'v1.8.29: 탭 제목이 채팅이 아님'
assert ctx.eval("document.getElementById('noteSearchInput').getAttribute('placeholder') === '채팅 검색'"), 'v1.8.29: 검색창 문구'
assert ctx.eval("document.getElementById('noteList').getAttribute('aria-label') === '채팅 대화'"), 'v1.8.29: 목록 이름표'
assert ctx.eval("document.getElementById('noteSearchBtn').getAttribute('aria-label') === '채팅 검색'"), 'v1.8.29: 검색 버튼 이름'
_before29 = ctx.eval("CoupleBoardApp._debug.board().notes.length")
ctx.eval("CoupleBoardApp._debug.realtime.msg({ topic: 'realtime:room:x', event: 'broadcast',"
         " payload: { type: 'broadcast', event: 'note', payload: { user: '도리', item:"
         " { id: 'sm-note-1', author: '도리', text: '바로 와?', createdAt: 9000, updatedAt: 9000 } } } })")
_drain()
assert ctx.eval("CoupleBoardApp._debug.board().notes.length") == _before29 + 1, 'v1.8.29: 받은 채팅이 바로 안 들어옴'
assert '바로 와?' in ctx.eval("document.getElementById('noteList').textContent"), 'v1.8.29: 받은 채팅이 화면에 안 보임'
assert ctx.eval("CoupleBoardApp._debug.realtime.peerNote({ user: '도리', item: { id: 'sm-note-1',"
                " author: '도리', text: '바로 와?', createdAt: 9000, updatedAt: 9000 } }) === false"), 'v1.8.29: 같은 채팅을 두 번 붙임'
ctx.eval("CoupleBoardApp._debug.realtime.msg({ topic: 'realtime:room:x', event: 'broadcast',"
         " payload: { type: 'broadcast', event: 'react', payload: { user: '도리', id: 'sm-note-1',"
         " reactions: { '도리': { e: '❤️', t: 9500 } }, updatedAt: 9500 } } })")
_drain()
assert ctx.eval("CoupleBoardApp._debug.note.reactionOf('sm-note-1', '도리')") == '❤️', 'v1.8.29: 받은 반응이 바로 안 붙음'
assert '❤️' in ctx.eval("document.getElementById('noteList').textContent"), 'v1.8.29: 반응 칩이 화면에 안 보임'
print('v1.8.29 instant note/react + chat wording ok')

# ---- v1.8.30: 말풍선 옆 버튼 없이 · 꾹 누르면 이모지+수정·삭제 · 좌우 스와이프 답장 ----
ctx.eval("""
CoupleBoardApp._debug.note.cancelReply();
CoupleBoardApp._debug.setBoard({ shopping: [], plans: [], anniversaries: [],
  notes: [
    { id: 'sv1', author: '모고도리', text: '같이 보자', createdAt: 1000, updatedAt: 1000 },
    { id: 'sv2', author: '모고도리', text: '내 메시지', createdAt: 2000, updatedAt: 2000 } ] });
document.querySelector('[data-tab="notes"]').click();
""")
assert ctx.eval("document.querySelectorAll('#noteList .msg-reply').length") == 0, 'v1.8.30: ↩ 버튼이 남아 있음'
assert ctx.eval("document.querySelectorAll('#noteList .msg-more').length") == 0, 'v1.8.30: ⋯ 버튼이 남아 있음'
assert ctx.eval("document.querySelectorAll('#noteList .msg-meta button').length") == 0, 'v1.8.30: 말풍선 옆 버튼이 남아 있음'
assert ctx.eval("document.querySelectorAll('#noteList .msg-swipe-hint').length") == 2, 'v1.8.30: 스와이프 힌트가 없음'
ctx.eval("CoupleBoardApp._debug.note.openPicker('sv1')")
assert ctx.eval("document.querySelectorAll('#noteList .msg[data-note-id=\"sv1\"] .msg-menu').length") == 1, 'v1.8.30: 통합 메뉴가 없음'
assert ctx.eval("document.querySelectorAll('#noteList .msg[data-note-id=\"sv1\"] .react-pick').length") == 5, 'v1.8.30: 이모지가 다섯이 아님'
assert ctx.eval("document.querySelectorAll('#noteList .msg[data-note-id=\"sv1\"] [data-act=\"edit\"]').length + document.querySelectorAll('#noteList .msg[data-note-id=\"sv1\"] [data-act=\"delete\"]').length") == 2, 'v1.8.30: 수정·삭제가 없음'
assert ctx.eval("CoupleBoardApp._debug.note.outside(document.querySelector('#noteList .msg[data-note-id=\"sv1\"] .msg-row'))") is True, 'v1.8.30: 같은 줄 빈 공간이 바깥이 아님'
ctx.eval("document.dispatchEvent({ type: 'pointerdown', target: document.querySelector('#noteList .msg[data-note-id=\"sv1\"] .msg-row') })")
assert ctx.eval("CoupleBoardApp._debug.note.pickerOpen() === ''"), 'v1.8.30: 같은 줄 빈 공간을 눌러도 안 닫힘'
ctx.eval("""
(function () {
  var b = document.querySelector('#noteList .msg[data-note-id="sv2"] .bubble');
  b.dispatchEvent({ type: 'pointerdown', pointerId: 1, pointerType: 'touch', clientX: 100, clientY: 300 });
  b.dispatchEvent({ type: 'pointermove', pointerId: 1, pointerType: 'touch', clientX: 130, clientY: 302 });
})()
""")
assert ctx.eval("document.querySelector('#noteList .msg[data-note-id=\"sv2\"] .bubble').style.transform === 'translateX(30px)'"), \
    'v1.8.30: 미는 동안 말풍선이 안 따라옴'
ctx.eval("""
document.querySelector('#noteList .msg[data-note-id="sv2"] .bubble').dispatchEvent(
  { type: 'pointerup', pointerId: 1, pointerType: 'touch', clientX: 130, clientY: 302 })
""")
assert ctx.eval("CoupleBoardApp._debug.note.replyTo() === null"), 'v1.8.30: 30px 밀기로 답장이 걸림'
ctx.eval("""
(function () {
  var b = document.querySelector('#noteList .msg[data-note-id="sv1"] .bubble');
  b.dispatchEvent({ type: 'pointerdown', pointerId: 1, pointerType: 'touch', clientX: 100, clientY: 300 });
  b.dispatchEvent({ type: 'pointermove', pointerId: 1, pointerType: 'touch', clientX: 160, clientY: 302 });
  b.dispatchEvent({ type: 'pointerup', pointerId: 1, pointerType: 'touch', clientX: 160, clientY: 302 });
})()
""")
assert ctx.eval("CoupleBoardApp._debug.note.replyTo() && CoupleBoardApp._debug.note.replyTo().id === 'sv1'"), \
    'v1.8.30: 오른쪽 스와이프로 답장이 안 걸림'
assert ctx.eval("document.getElementById('noteReplyBar').hidden === false"), 'v1.8.30: 인용 줄이 안 보임'
assert ctx.eval("document.getElementById('noteReplyText').textContent === '같이 보자'"), 'v1.8.30: 인용 내용이 다름'
assert ctx.eval("document.activeElement === document.getElementById('noteText')"), 'v1.8.30: 입력창에 포커스가 안 감'
ctx.eval("CoupleBoardApp._debug.note.cancelReply()")
print('v1.8.30 bubble swipe reply / long-press menu ok')

# ---- v1.8.31: 보내기 토스트·전송 중 표시 없음 · 꾹 누르기 도구창 차단 · 하단 미니 수정창 ----
ctx.eval("""
CoupleBoardApp._debug.setBoard({
  shopping: [], plans: [], anniversaries: [],
  notes: [
    { id: 'm1', author: '모고도리', text: '수정 전 글', createdAt: 1000, updatedAt: 1000 },
    { id: 'm2', author: '모고도리', text: '내 글', createdAt: 2000, updatedAt: 2000 }
  ]
});
CoupleBoardApp._debug.setTab('notes');
""")
assert ctx.eval("document.getElementById('noteEditBar').hidden === true"), 'v1.8.31: 미니 수정창이 처음부터 보임'
assert ctx.eval("document.getElementById('toast').textContent = ''; true")
ctx.eval("CoupleBoardApp._debug.note.openPicker('m1')")
ctx.eval("document.querySelector('#noteList .msg[data-note-id=\"m1\"] [data-act=\"edit\"]').click()")
assert ctx.eval("CoupleBoardApp._debug.note.editBar() === true"), 'v1.8.31: 미니 수정창이 안 열림'
assert ctx.eval("CoupleBoardApp._debug.edit.isOpen() === false"), 'v1.8.31: 전체 수정 시트가 열림'
assert ctx.eval("document.getElementById('noteEditOrigin').textContent === '수정 전 글'"), 'v1.8.31: 원문 미리보기'
assert ctx.eval("document.activeElement === document.getElementById('noteEditText')"), 'v1.8.31: 수정칸에 포커스가 안 감'
ctx.eval("""
document.getElementById('noteEditText').value = '수정한 글';
document.getElementById('noteEditText').dispatchEvent({ type: 'keydown', key: 'Enter' });
""")
assert ctx.eval("CoupleBoardApp._debug.board().notes[0].text === '수정한 글'"), 'v1.8.31: Enter 저장이 안 됨'
assert ctx.eval("CoupleBoardApp._debug.board().notes[0].updatedAt > 1000"), 'v1.8.31: updatedAt이 안 올라감'
assert ctx.eval("document.getElementById('noteList').textContent.indexOf('수정한 글') >= 0"), 'v1.8.31: 말풍선이 안 바뀜'
assert ctx.eval("CoupleBoardApp._debug.note.editBar() === false"), 'v1.8.31: 저장 뒤에도 수정창이 남음'
# × / Esc 취소
ctx.eval("CoupleBoardApp._debug.note.editStart('m2'); CoupleBoardApp._debug.note.editText('버릴 글')")
ctx.eval("document.getElementById('noteEditCancel').click()")
assert ctx.eval("CoupleBoardApp._debug.board().notes[1].text === '내 글'"), 'v1.8.31: × 취소가 저장됨'
ctx.eval("CoupleBoardApp._debug.note.editStart('m2'); CoupleBoardApp._debug.note.editText('버릴 글2')")
ctx.eval("document.getElementById('noteEditText').dispatchEvent({ type: 'keydown', key: 'Escape' })")
assert ctx.eval("CoupleBoardApp._debug.board().notes[1].text === '내 글'"), 'v1.8.31: Esc 취소가 저장됨'
assert ctx.eval("CoupleBoardApp._debug.note.editBar() === false"), 'v1.8.31: Esc 뒤에도 수정창이 남음'
# 보내기 토스트 없음
ctx.eval("document.getElementById('noteText').value = '조용히 보내기'; document.getElementById('noteForm').dispatchEvent({type:'submit'})")
assert ctx.eval("document.getElementById('toast').textContent === ''"), 'v1.8.31: 보냈다는 토스트가 뜸'
# contextmenu 는 늘 막힌다
assert ctx.eval("(function(){var ev={type:'contextmenu'}; document.querySelector('#noteList .bubble').dispatchEvent(ev); return ev.defaultPrevented === true;})()"), 'v1.8.31: 말풍선 contextmenu가 안 막힘'
print('v1.8.31 mini chat editor / no toast / contextmenu blocked ok')

# ---- v1.8.32: 받은 채팅·반응은 말풍선 1개·반응 칸만 다시 그린다 · 저장은 다음 차례 ----
ctx.eval("""
(function () {
  var notes = [];
  for (var i = 0; i < 5; i++) {
    notes.push({ id: 'v32-' + i, author: '도리', text: '지난 글 ' + i,
                 createdAt: 1000 + i * 10, updatedAt: 1000 + i * 10 });
  }
  CoupleBoardApp._debug.setBoard({ shopping: [], plans: [], anniversaries: [], notes: notes, chatRead: {} });
  CoupleBoardApp._debug.setTab('notes');
  globalThis.__V32FIRST = document.querySelector('#noteList .msg[data-note-id="v32-0"]');
  globalThis.__V32BUB = document.querySelector('#noteList .msg[data-note-id="v32-2"]');
})()
""")
assert ctx.eval("document.getElementById('noteList').querySelectorAll('.msg').length") == 5, 'v1.8.32: 시작 말풍선 수'
ctx.eval("""CoupleBoardApp._debug.realtime.msg({ topic: 'realtime:room:x', event: 'broadcast',
  payload: { type: 'broadcast', event: 'note',
    payload: { user: '도리', sentAt: Date.now() - 30,
      item: { id: 'v32-new', author: '도리', text: '방금 온 글', createdAt: Date.now(), updatedAt: Date.now() } } } })""")
assert ctx.eval("document.getElementById('noteList').querySelectorAll('.msg').length") == 6, 'v1.8.32: 말풍선이 1개만 안 늘어남'
assert ctx.eval("document.querySelector('#noteList .msg[data-note-id=\"v32-0\"]') === __V32FIRST"), 'v1.8.32: 기존 말풍선을 다시 그렸음'
assert ctx.eval("(function(){var n=document.getElementById('noteList').querySelectorAll('.msg');return n[n.length-1].getAttribute('data-note-id');})()") == 'v32-new', 'v1.8.32: 새 글/h1이 맨 끝이 아님'
assert ctx.eval("CoupleBoardApp._debug.save.queued() === true"), 'v1.8.32: 받은 글을 화면보다 먼저 저장함'
assert ctx.eval("(localStorage.getItem('couple-board:data:v1') || '').indexOf('방금 온 글') < 0"), 'v1.8.32: 저장을 미루지 않았음'
ctx.eval("CoupleBoardApp._debug.save.flush()")
assert ctx.eval("(localStorage.getItem('couple-board:data:v1') || '').indexOf('방금 온 글') >= 0"), 'v1.8.32: 미룬 저장이 남지 않음'
ctx.eval("""CoupleBoardApp._debug.realtime.msg({ topic: 'realtime:room:x', event: 'broadcast',
  payload: { type: 'broadcast', event: 'react',
    payload: { user: '도리', id: 'v32-2', reactions: { '도리': { e: '👍', t: 1200 } }, updatedAt: 1200 } } })""")
assert ctx.eval("document.querySelector('#noteList .msg[data-note-id=\"v32-2\"]') === __V32BUB"), 'v1.8.32: 반응에 목록을 다시 그렸음'
assert ctx.eval("document.querySelector('#noteList .msg[data-note-id=\"v32-2\"]').querySelectorAll('.react-chip').length") == 1, 'v1.8.32: 반응 칩이 안 붙음'
assert ctx.eval("CoupleBoardApp._debug.note.reactionOf('v32-2', '도리')") == '👍', 'v1.8.32: 반응이 보드에 안 들어감'
assert ctx.eval("CoupleBoardApp._debug.save.queued() === true"), 'v1.8.32: 반응도 저장을 미룸'
ctx.eval("CoupleBoardApp._debug.save.flush()")
# 두 사람 반응은 합쳐서 남는다
ctx.eval("""CoupleBoardApp._debug.setBoard({ shopping: [], plans: [], anniversaries: [],
  notes: [{ id: 'v32-mix', author: '도리', text: '같이', createdAt: 1000, updatedAt: 1000,
            reactions: { '모고도리': { e: '❤️', t: 1000 } } }], chatRead: {} });
  CoupleBoardApp._debug.setTab('notes');
  CoupleBoardApp._debug.realtime.msg({ topic: 'realtime:room:x', event: 'broadcast',
    payload: { type: 'broadcast', event: 'react',
      payload: { user: '도리', id: 'v32-mix', reactions: { '도리': { e: '😂', t: 2000 } }, updatedAt: 2000 } } });""")
assert ctx.eval("(function(){var r=CoupleBoardApp._debug.note.reactions('v32-mix');return r['도리'].e === '😂' && r['모고도리'].e === '❤️';})()"), 'v1.8.32: 두 사람 반응이 함께 안 남음'
# sync 힌트: 이미 받은 쪽지뿐이면 전체 재조회를 건너뛴다
_b32 = ctx.eval("(function(){var b=CoupleBoardApp._debug.board(),at=0;b.notes.forEach(function(n){if(n.updatedAt>at)at=n.updatedAt;});return JSON.stringify({at:at,n:b.notes.length});})()")
_b32 = json.loads(_b32)
ctx.eval("""
globalThis.__S32PULLS = 0;
globalThis.fetch = function (u, o) {
  var url = String(u), txt = '[]';
  if (url.indexOf('dory_get_board_stamp') < 0 && url.indexOf('dory_get_board') >= 0) __S32PULLS++;
  if (url.indexOf('dory_upsert_board') >= 0) txt = '[{"updated_at":"2026-12-02T02:00:00.000+00:00"}]';
  return Promise.resolve({ ok: true, status: 200, text: function () { return Promise.resolve(txt); } });
};
CoupleBoardApp._debug.sync.forget();
""")
ctx.eval("""CoupleBoardApp._debug.realtime.msg({ topic: 't', event: 'broadcast', payload: { type: 'broadcast', event: 'sync',
  payload: { user: '도리', at: 1, changed: ['notes'], notesAt: %d, noteCount: %d, stamp: '2026-12-02T02:00:00.000+00:00' } } })""" % (_b32['at'], _b32['n']))
_drain()
assert ctx.eval("__S32PULLS") == 0, 'v1.8.32: 이미 받은 쪽지인데 전체 보드를 다시 내려받음'
assert ctx.eval("CoupleBoardApp._debug.sync.lastRemoteAt()") == ctx.eval("String(Date.parse('2026-12-02T02:00:00.000+00:00'))"), 'v1.8.32: 서버 시각을 기억하지 않음'
print('v1.8.32 incremental note/react render / deferred save / sync hint ok')

# ---- v1.8.33: 사진 선택 즉시 미리보기 · 변환·업로드 비동기 · 변환 중 전송 ----
ctx.eval("""
(function () {
  globalThis.__P33 = { made: 0, revoked: 0, loads: [] };
  globalThis.__REAL_CREATE33 = document.createElement;
  globalThis.URL = {
    createObjectURL: function () { __P33.made++; return 'blob:p33/' + __P33.made; },
    revokeObjectURL: function () { __P33.revoked++; }
  };
  document.createElement = function (tag) {
    if (String(tag).toLowerCase() !== 'canvas') return __REAL_CREATE33.call(document, tag);
    return {
      width: 0, height: 0,
      getContext: function () { return { fillStyle: '', fillRect: function () {}, drawImage: function () {} }; },
      toDataURL: function () {
        var m = /blob:p33\\/(\\d+)/.exec(String(__P33.lastSrc || ''));
        return 'data:image/webp;base64,QUFB' + (m ? m[1] : '0') + new Array(80).join('A');
      }
    };
  };
  globalThis.Image = function () {
    var self = this;
    self.naturalWidth = 1200; self.naturalHeight = 800;
    var src = '';
    Object.defineProperty(self, 'src', {
      get: function () { return src; },
      set: function (v) {
        src = String(v);
        /* data: URL(이미 풀린 값 — v1.8.58 업로드 때 만드는 썸네일)은 저절로 끝난다 */
        if (src.indexOf('data:') === 0) {
          Promise.resolve().then(function () { __P33.lastSrc = src; if (self.onload) self.onload(); });
          return;
        }
        __P33.loads.push({ src: src, fire: function () { __P33.lastSrc = src; if (self.onload) self.onload(); } });
      }
    });
  };
  CoupleBoardApp._debug.setNotePhotos([]);
  CoupleBoardApp._debug.setBoard({ shopping: [], plans: [], anniversaries: [], chatRead: {}, notes: [] });
  CoupleBoardApp._debug.setTab('notes');
  document.getElementById('noteText').value = '';
})();
""")
ctx.eval("CoupleBoardApp._debug.pickNotePhotos([{ type: 'image/jpeg', name: 'a.jpg' }, { type: 'image/jpeg', name: 'b.jpg' }])")
assert ctx.eval("CoupleBoardApp._debug.noteStrip().length") == 2, 'v1.8.33: 고른 즉시 칸이 안 잡힘'
assert ctx.eval("document.getElementById('notePhotoPreview').querySelectorAll('img').length") == 2, 'v1.8.33: 고른 즉시 그림이 안 뜸'
assert ctx.eval("CoupleBoardApp._debug.noteStrip().every(function (s) { return s.blob && s.state === 'converting'; })"), 'v1.8.33: 미리보기가 blob이 아님'
assert ctx.eval("document.getElementById('notePhotoBtn').disabled === false"), 'v1.8.33: 변환 중 버튼이 잠김'
# 변환이 끝나기 전에 전송 — 막지 않고 내 화면에 먼저 띄운다
ctx.eval("document.getElementById('noteText').value = '사진 먼저'; document.getElementById('noteForm').dispatchEvent({ type: 'submit' });")
_drain()
assert ctx.eval("CoupleBoardApp._debug.pendingSends().length") == 1, 'v1.8.33: 전송 준비 중 쪽지가 없음'
assert '사진 먼저' in ctx.eval("document.getElementById('noteList').textContent"), 'v1.8.33: 말풍선이 바로 안 보임'
assert ctx.eval("CoupleBoardApp._debug.board().notes.length") == 0, 'v1.8.33: 준비 전에 보드에 들어감'
ctx.eval("CoupleBoardApp._debug.save.flush()")
assert 'blob:' not in (ctx.eval("localStorage.getItem('couple-board:data:v1')") or ''), 'v1.8.33: blob이 폰 저장에 들어감'
# 변환이 끝나면 진짜 쪽지로 바뀐다(blob은 저장·전송 값에 남지 않는다)
ctx.eval("__P33.loads[0].fire(); __P33.loads[1].fire();")
_drain()
assert ctx.eval("CoupleBoardApp._debug.pendingSends().length") == 0, 'v1.8.33: 전송 준비가 안 끝남'
assert ctx.eval("CoupleBoardApp._debug.board().notes.length") == 1, 'v1.8.33: 완료 뒤 보드에 안 들어감'
assert ctx.eval("(CoupleBoardApp._debug.board().notes[0].photos || []).every(function (p) { return String(p).indexOf('blob:') !== 0; })"), 'v1.8.33: 보드에 blob이 들어감'
assert 'blob:' not in (ctx.eval("localStorage.getItem('couple-board:data:v1')") or ''), 'v1.8.33: 완료 뒤 blob이 저장됨'
assert ctx.eval("document.getElementById('noteList').querySelectorAll('.msg-photos .thumb').length") == 2, 'v1.8.33: 말풍선 사진 칸'
# ×로 뺀 사진은 변환이 늦게 끝나도 다시 들어오지 않는다
ctx.eval("CoupleBoardApp._debug.setNotePhotos([]); CoupleBoardApp._debug.pickNotePhotos([{ type: 'image/jpeg', name: 'c.jpg' }, { type: 'image/jpeg', name: 'd.jpg' }])")
ctx.eval("document.getElementById('notePhotoPreview').querySelectorAll('.photo-remove')[0].click()")
assert ctx.eval("CoupleBoardApp._debug.noteStrip().length") == 1, 'v1.8.33: ×로 빼지 못함'
ctx.eval("__P33.loads[__P33.loads.length - 2].fire();")
_drain()
assert ctx.eval("CoupleBoardApp._debug.noteStrip().length") == 1, 'v1.8.33: 뺀 사진이 늦게 다시 들어옴'
assert ctx.eval("document.getElementById('notePhotoPreview').querySelectorAll('img').length") == 1, 'v1.8.33: 뺀 사진 그림이 남음'
print('v1.8.33 instant photo preview / async convert+upload / send while converting ok')

# ---- v1.8.34: 설정 탭 · 내/상대 버전 ----
ctx.eval("CoupleBoardApp._debug.setTab('settings');")
assert ctx.eval("document.getElementById('view-settings').classList.contains('active') === true"), 'v1.8.34: 설정 화면 활성'
assert ctx.eval("document.querySelector('[data-tab=\"settings\"]').classList.contains('active') === true"), 'v1.8.34: 설정 탭 active'
assert ctx.eval("document.querySelector('[data-tab=\"settings\"]').getAttribute('aria-selected') === 'true'"), 'v1.8.34: 설정 탭 aria-selected'
assert ctx.eval("CoupleBoardApp._debug.settings.tab() === true"), 'v1.8.34: 설정 점검 훅'
assert ctx.eval("document.getElementById('myVersionValue').textContent === CoupleBoardApp._debug.version.app()"), 'v1.8.34: 내 버전'
assert ctx.eval("document.getElementById('peerVersionValue').textContent === '확인 전'"), 'v1.8.34: 상대 버전 확인 전'
ctx.eval("CoupleBoardApp._debug.setBoard({ versions: { '도리': 'v1.8.33' } }); CoupleBoardApp._debug.version.render();")
assert ctx.eval("document.getElementById('peerVersionValue').textContent === 'v1.8.33'"), 'v1.8.34: 보드의 상대 버전'
assert ctx.eval("CoupleBoardApp._debug.version.stamp() === true"), 'v1.8.34: 내 버전 기록'
assert ctx.eval("CoupleBoardApp._debug.version.stored('모고도리') === CoupleBoardApp._debug.version.app()"), 'v1.8.34: 기록된 내 버전'
assert ctx.eval("CoupleBoardApp._debug.version.stamp() === false"), 'v1.8.34: 같은 버전은 다시 안 적음'
ctx.eval("CoupleBoardApp._debug.setTab('shopping');")
assert ctx.eval("document.getElementById('view-settings').classList.contains('active') === false"), 'v1.8.34: 설정 화면 닫힘'
print('v1.8.34 settings tab / my+peer version ok')

# ---- v1.8.35 → v1.8.36: 상단 데이트·기념일 배지(날짜 미정 포함·흐르는 글자) ----
ctx.eval("""(function () {
  var t = CoupleBoardCore.todayKey();
  function d(n) { return CoupleBoardCore.addDaysKey(t, n); }
  CoupleBoardApp._debug.setBoard({
    plans: [
      { id: 'r1', title: '영화 보기', when: d(1), createdAt: 1, updatedAt: 1 },
      { id: 'r2', title: '한강 산책', when: d(4), createdAt: 2, updatedAt: 2 },
      { id: 'r5', title: '바다 보기', when: '', createdAt: 5, updatedAt: 5 }
    ],
    anniversaries: [
      { id: 'r3', title: '결혼기념일', date: d(9), createdAt: 3, updatedAt: 3 },
      { id: 'r4', title: '첫 만남', date: d(30), createdAt: 4, updatedAt: 4 }
    ],
    notes: []
  });
})()""")
assert ctx.eval("CoupleBoardApp._debug.summaryRot.len('plans')") == 3, 'v1.8.36: 데이트 목록(날짜 미정 포함)'
assert ctx.eval("CoupleBoardApp._debug.summaryRot.len('ann')") == 2, 'v1.8.36: 기념일 목록'
assert ctx.eval("document.querySelector('#sumPlans .sum-text').textContent === '영화 보기 D-1'"), 'v1.8.36: 첫 데이트'
assert ctx.eval("document.querySelector('#sumAnn .sum-text').textContent === '결혼기념일 D-9'"), 'v1.8.36: 첫 기념일'
assert ctx.eval("document.getElementById('sumPlans').getAttribute('aria-label') === '데이트 화면 열기'"), 'v1.8.36: 배지 aria-label'
assert ctx.eval("CoupleBoardApp._debug.summaryRot.on() === true"), 'v1.8.36: 순환 켜짐'
assert ctx.eval("CoupleBoardApp._debug.summaryRot.ms === 5000"), 'v1.8.36: 이동 5초'
assert ctx.eval("CoupleBoardApp._debug.summaryRot.holdMs === 1000"), 'v1.8.36: 정지 1초'
assert ctx.eval("CoupleBoardApp._debug.summaryRot.itemMs === 6000"), 'v1.8.36: 한 항목 6초'
ctx.eval("globalThis.__SMOKE_PLAN_NODE__ = document.querySelector('#sumPlans .sum-text'); CoupleBoardApp._debug.summaryRot.tick();")
assert ctx.eval("document.querySelector('#sumPlans .sum-text').textContent === '한강 산책 D-4'"), 'v1.8.36: 다음 데이트'
assert ctx.eval("document.querySelector('#sumAnn .sum-text').textContent === '첫 만남 D-30'"), 'v1.8.36: 기념일도 다음으로'
assert ctx.eval("document.querySelector('#sumPlans .sum-text') !== __SMOKE_PLAN_NODE__"), 'v1.8.36: 항목이 바뀌면 새로 그리기'
assert ctx.eval("document.querySelector('#sumPlans .sum-text').parentNode.className === 'sum-view'"), 'v1.8.36: 자르는 칸(.sum-view)'
ctx.eval("CoupleBoardApp._debug.summaryRot.tick();")
assert ctx.eval("CoupleBoardApp._debug.summaryRot.chipText('sumPlans') === '바다 보기'"), 'v1.8.36: 날짜 미정 데이트도 순환(v1.8.61: 제목만)'
ctx.eval("CoupleBoardApp._debug.summaryRot.paint();")
assert ctx.eval("document.querySelectorAll('#summaryBanner .sum-chip').length") == 3, 'v1.8.36: 칩 3개'
# 모두 1개면 타이머를 끈다
ctx.eval("""(function () {
  var t = CoupleBoardCore.todayKey();
  CoupleBoardApp._debug.setBoard({
    plans: [{ id: 'r1', title: '영화 보기', when: CoupleBoardCore.addDaysKey(t, 1), createdAt: 1, updatedAt: 1 }],
    anniversaries: [{ id: 'r3', title: '결혼기념일', date: CoupleBoardCore.addDaysKey(t, 9), createdAt: 3, updatedAt: 3 }],
    notes: []
  });
})()""")
assert ctx.eval("CoupleBoardApp._debug.summaryRot.on() === false"), 'v1.8.36: 1개면 순환 없음'
assert ctx.eval("document.querySelectorAll('#sumPlans .sum-text').length === 1"), 'v1.8.36: 글자 칸 구조'
print('v1.8.36 rotating summary badges ok')

# ---- v1.8.37: 쪽지 읽음 표시 즉시 해제(읽음 신호 · 증분 '1' 제거 · 저장 예약) ----
ctx.eval("var _cf37 = CoupleBoardApp._debug.cfg(); _cf37.supa.url = 'https://smoke.supabase.co';"
         " _cf37.supa.key = 'anon-key-for-smoke-1234567890'; _cf37.supa.room = 'smoke-read-37';")
T37 = 1700000000000
BOARD37 = ("CoupleBoardApp._debug.setBoard({ shopping: [], plans: [], anniversaries: [],"
           " notes: [{ id: 'sm37', author: '모고도리', text: '내 쪽지', createdAt: %d, updatedAt: %d },"
           " { id: 'sd37', author: '도리', text: '도리 쪽지', createdAt: %d, updatedAt: %d }],"
           " chatRead: {} });" % (T37, T37, T37 - 1000, T37 - 1000))
ctx.eval("CoupleBoardApp._debug.setTab('notes');")
ctx.eval(BOARD37)
assert ctx.eval("document.querySelectorAll('#noteList .msg-status[data-state=\"sent\"]').length") == 1, 'v1.8.40: 내 쪽지 sent'
ctx.eval("globalThis.__SM37 = CoupleBoardApp._debug.note.node('sm37');"
         " globalThis.__SM37META = __SM37.querySelector('.msg-meta');")
assert ctx.eval("CoupleBoardApp._debug.realtime.peerRead({ user: '도리', at: %d })" % T37) is True, 'v1.8.37: 읽음 신호 처리'
assert ctx.eval("CoupleBoardApp._debug.chat.readAt('도리')") == T37, 'v1.8.37: 읽음 시각 반영'
assert ctx.eval("document.querySelectorAll('#noteList .msg-status[data-state=\"sent\"]').length") == 0, 'v1.8.40: sent 즉시 사라짐'
assert ctx.eval("document.querySelectorAll('#noteList .msg-status[data-state=\"read\"]').length") == 1, 'v1.8.40: read 표시'
assert ctx.eval("document.querySelector('#noteList .msg-status[data-state=\"read\"]').querySelectorAll('circle').length === 2"), 'v1.8.40: read는 채운 원 2개'
assert ctx.eval("CoupleBoardApp._debug.note.node('sm37') === __SM37"), 'v1.8.37: 전체 다시 그리지 않음(말풍선 그대로)'
assert ctx.eval("CoupleBoardApp._debug.note.node('sm37').querySelector('.msg-meta') !== __SM37META"), 'v1.8.37: 시간 줄만 다시 그림'
assert ctx.eval("document.querySelectorAll('#noteList .msg').length") == 2, 'v1.8.37: 말풍선 수 그대로'
assert ctx.eval("CoupleBoardApp._debug.save.queued() === true"), 'v1.8.37: 저장은 다음 차례'
ctx.eval("CoupleBoardApp._debug.save.flush();")
assert ctx.eval("(localStorage.getItem('couple-board:data:v1') || '').indexOf('chatRead') >= 0"), 'v1.8.37: 폰에 저장'
assert ctx.eval("CoupleBoardApp._debug.realtime.peerRead({ user: '도리', at: %d })" % (T37 - 3000)) is False, 'v1.8.37: 옛 값은 무시'
assert ctx.eval("CoupleBoardApp._debug.chat.readAt('도리')") == T37, 'v1.8.37: 옛 값으로 후퇴 없음'
assert ctx.eval("CoupleBoardApp._debug.realtime.peerRead({ user: '모고도리', at: %d })" % (T37 + 5000)) is False, 'v1.8.37: 내 이름은 무시'
assert ctx.eval("CoupleBoardApp._debug.realtime.peerRead({ user: '아무개', at: %d })" % (T37 + 5000)) is False, 'v1.8.37: 모르는 이름은 무시'
ctx.eval("CoupleBoardApp._debug.setBoard({ shopping: [], plans: [], anniversaries: [],"
         " notes: [{ id: 'sm38', author: '도리', text: '새 글', createdAt: %d, updatedAt: %d }],"
         " chatRead: { '모고도리': %d } });" % (T37 + 1000, T37 + 1000, T37))
assert ctx.eval("CoupleBoardApp._debug.chat.mark()") is True, 'v1.8.37: 보고 있으면 읽음 처리'
assert ctx.eval("CoupleBoardApp._debug.chat.readAt('모고도리')") == T37 + 1000, 'v1.8.37: 새 쪽지까지 읽음'
assert ctx.eval("CoupleBoardApp._debug.chat.readPending() === true"), 'v1.8.37: 읽음 시각 저장 예약'
assert ctx.eval("CoupleBoardApp._debug.chat.unreadMine() === false"), 'v1.8.37: 내 쪽지에 1 없음'
assert ctx.eval("CoupleBoardApp._debug.sync.readPending() === true"), 'v1.8.37: sync 점검 훅'
print('v1.8.37 instant read receipt / incremental 1 clear ok')

# ---- v1.8.38: 새 버전 안내 — 화면 정중앙 최상단 모달 · 입력 끝나면 자동 적용 ----
assert ctx.eval("document.getElementById('updateBanner').className") == 'update-modal', 'v1.8.38: 모달 클래스'
assert ctx.eval("document.getElementById('updateBanner').parentNode === document.body"), 'v1.8.38: body 직하위 최상위'
assert ctx.eval("document.getElementById('updateBanner').hidden === true"), 'v1.8.38: 처음엔 숨김'
assert ctx.eval("document.getElementById('updateBanner').getAttribute('role')") == 'dialog', 'v1.8.38: role=dialog'
assert ctx.eval("document.getElementById('updateBanner').getAttribute('aria-modal')") == 'true', 'v1.8.38: aria-modal'
assert ctx.eval("document.getElementById('updateTitle').textContent") == '✨ 새 버전이 있어요', 'v1.8.38: 제목'
assert ctx.eval("document.getElementById('updateMsg').textContent") == '지금 적용하면 최신 기능으로 바로 새로고침됩니다.', 'v1.8.38: 안내'
assert ctx.eval("document.getElementById('updateDismissBtn').textContent") == '나중에', 'v1.8.38: 나중에 버튼'
assert ctx.eval("document.getElementById('updateApplyBtn').textContent") == '지금 적용', 'v1.8.38: 지금 적용 버튼'
assert ctx.eval("CoupleBoardApp._debug.update.modalDelay") == 12000, 'v1.8.38: 모달까지 12초'
assert ctx.eval("CoupleBoardApp._debug.update.pending() === false"), 'v1.8.38: 시작엔 기다리는 새 버전 없음'
assert ctx.eval("CoupleBoardApp._debug.update.onModalTimer() === false"), 'v1.8.38: 기다릴 게 없으면 타이머는 아무 일도 안 함'
assert ctx.eval("document.getElementById('updateBanner').hidden === true"), 'v1.8.38: 모달 그대로 숨김'
assert ctx.eval("CoupleBoardApp._debug.update.maybeApply() === false"), 'v1.8.38: 기다릴 게 없으면 자동 적용 안 함'
print('v1.8.38 center update modal / wait-then-apply ok')

# ---- v1.8.39: 설정 탭 좌우 2열(현재 사용자·화면 테마) · 한 화면 ----
ctx.eval("CoupleBoardApp._debug.setTab('settings');")
assert ctx.eval("!!document.querySelector('#view-settings .settings-pair')"), 'v1.8.39: 두 칸 묶음이 없음'
assert ctx.eval("document.querySelectorAll('#view-settings .settings-pair .section').length === 2"), 'v1.8.39: 두 칸 섹션 수'
assert ctx.eval("""(function () {
  var s = document.querySelectorAll('#view-settings .settings-pair .section');
  return !!s[0].querySelector('#userSwitch') && !s[0].querySelector('#themeSwitch')
    && !!s[1].querySelector('#themeSwitch') && !s[1].querySelector('#userSwitch');
})()"""), 'v1.8.39: 왼쪽 사용자·오른쪽 테마 순서'
assert ctx.eval("document.querySelectorAll('#view-settings .settings-pair [data-user]').length === 2"), 'v1.8.39: data-user'
assert ctx.eval("document.querySelectorAll('#view-settings .settings-pair [data-theme-opt]').length === 3"), 'v1.8.39: data-theme-opt'
assert ctx.eval("document.getElementById('userSwitch').getAttribute('aria-label') === '현재 사용자'"), 'v1.8.39: 사용자 그룹 이름'
assert ctx.eval("document.getElementById('themeSwitch').getAttribute('aria-label') === '화면 테마'"), 'v1.8.39: 테마 그룹 이름'
assert ctx.eval("document.getElementById('userHint').textContent === '기기로 자동 선택'"), 'v1.8.39: 사용자 안내 한 줄'
assert ctx.eval("document.getElementById('themeHint').textContent === '기기 설정을 따라가요'"), 'v1.8.39: 테마 안내 한 줄'
ctx.eval("document.querySelector('#themeSwitch [data-theme-opt=\"dark\"]').click()")
_drain()
assert ctx.eval("document.documentElement.getAttribute('data-theme') === 'dark'"), 'v1.8.39: 두 칸에서도 테마 바뀜'
assert ctx.eval("document.getElementById('themeHint').textContent === '항상 어두운 화면'"), 'v1.8.39: 테마 안내 갱신'
assert ctx.eval("document.getElementById('themeSwitch').querySelector('[data-theme-opt=\"dark\"]').getAttribute('aria-pressed') === 'true'"), 'v1.8.39: 테마 aria-pressed'
assert ctx.eval("document.getElementById('myVersionValue').textContent === CoupleBoardApp._debug.version.app()"), 'v1.8.39: 버전 칸'
print('v1.8.39 settings two-column layout / compact one-screen ok')

# ---- v1.8.40: 쪽지 상태를 동그라미 체크 3단계(pending · sent · read)로 ----
T40 = 1700000900000
ctx.eval("""
CoupleBoardApp._debug.setTab('notes');
CoupleBoardApp._debug.setBoard({ shopping: [], plans: [], anniversaries: [],
  notes: [
    { id: 'st40a', author: '모고도리', text: '안 읽힌 내 쪽지', createdAt: %d, updatedAt: %d },
    { id: 'st40b', author: '도리', text: '도리 쪽지', createdAt: %d, updatedAt: %d }
  ], chatRead: {} });
""" % (T40, T40, T40 - 1000, T40 - 1000))


def _stat40(nid):
    return ctx.eval("(function(){var n=document.querySelector('#noteList .msg[data-note-id=\"%s\"] .msg-status');"
                    "return n? n.getAttribute('data-state'):'';})()" % nid)


def _shape40(nid):
    return ctx.eval("(function(){var n=document.querySelector('#noteList .msg[data-note-id=\"%s\"] .msg-status');"
                    "if(!n) return ''; return n.querySelectorAll('circle').length+'/'+"
                    "n.querySelectorAll('path').length;})()" % nid)


# ① 상대가 아직 안 읽은 내 쪽지 = 빈 원 2개 + 체크 2개
assert ctx.eval("document.querySelectorAll('#noteList .msg-status').length") == 1, 'v1.8.40: 상대 쪽지에는 표시 없음'
assert _stat40('st40a') == 'sent', 'v1.8.40: 안 읽힌 내 쪽지는 sent'
assert _shape40('st40a') == '2/2', 'v1.8.40: sent는 빈 원 2개·체크 2개'
assert ctx.eval("document.querySelector('#noteList .msg-status').getAttribute('aria-label')") == '도리 님이 아직 읽지 않았어요', 'v1.8.40: sent 안내 문구'
assert ctx.eval("document.querySelector('#noteList .msg-status').getAttribute('role') === 'img'"), 'v1.8.40: role=img'
assert ctx.eval("document.querySelector('#noteList .msg-status svg').namespaceURI === 'http://www.w3.org/2000/svg'"), 'v1.8.40: 인라인 SVG'

# ② 전송 대기(대기열에 남은 내 쪽지) = 빈 원 1개 + 체크 1개
ctx.eval("var _cf40 = CoupleBoardApp._debug.cfg();"
         " _cf40.supa.url = 'https://smoke.supabase.co';"
         " _cf40.supa.key = 'anon-key-for-smoke-1234567890'; _cf40.supa.room = 'smoke-status-40';"
         " CoupleBoardApp._debug.outbox.add('st40a');")
_drain()
assert _stat40('st40a') == 'pending', 'v1.8.40: 대기열에 있으면 pending'
assert _shape40('st40a') == '1/1', 'v1.8.40: pending은 빈 원 1개·체크 1개'
assert ctx.eval("(function(){var n=document.querySelector('#noteList .msg[data-note-id=\"st40a\"] .msg-status');"
                "return n.getAttribute('aria-label');})()") == '전송 대기 중 (연결되면 자동으로 보내요)', 'v1.8.40: pending 안내 문구'
assert ctx.eval("document.querySelectorAll('#noteList .chat-unread').length === 0"), 'v1.8.40: 예전 노란 1 없음'
assert ctx.eval("document.querySelectorAll('#noteList .msg-pending').length === 0"), 'v1.8.40: 예전 대기 글자 없음'

# ③ 저장되면(pending 해제) 다시 빈 원 2개 = sent
ctx.eval("CoupleBoardApp._debug.outbox.drop('st40a');")
_drain()
assert _stat40('st40a') == 'sent', 'v1.8.40: 대기열에서 빠지면 sent'

# ④ 상대가 읽었다는 실시간 신호 = 채운 원 2개 + 체크 2개
ctx.eval("globalThis.__NODE40 = document.querySelector('#noteList .msg[data-note-id=\"st40a\"]');"
         " globalThis.__META40 = __NODE40.querySelector('.msg-meta');")
assert ctx.eval("CoupleBoardApp._debug.realtime.peerRead({ user: '도리', at: %d })" % T40) is True, 'v1.8.40: 읽음 신호'
assert _stat40('st40a') == 'read', 'v1.8.40: 읽으면 read'
assert _shape40('st40a') == '2/2', 'v1.8.40: read도 원 2개·체크 2개'
assert ctx.eval("(function(){var n=document.querySelector('#noteList .msg[data-note-id=\"st40a\"] .msg-status');"
                "return n.getAttribute('aria-label');})()") == '도리 님이 읽었어요', 'v1.8.40: read 안내 문구'
assert ctx.eval("document.querySelector('#noteList .msg[data-note-id=\"st40a\"]') === __NODE40"), 'v1.8.40: 말풍선은 그대로'
assert ctx.eval("__NODE40.querySelector('.msg-meta') !== __META40"), 'v1.8.40: 시간 줄만 다시 그림'
print('v1.8.40 circle-check status icon (pending / sent / read) ok')

# ---- v1.8.41: 상대가 답장·입력 중이면 앞선 내 쪽지를 바로 읽음으로 ----
#   read 브로드캐스트가 없어도(상대 폰이 예전 버전) 쪽지·입력 중 신호만으로 read가 된다.
T41 = 1700001000000
ctx.eval("""
CoupleBoardApp._debug.setTab('notes');
CoupleBoardApp._debug.setBoard({ shopping: [], plans: [], anniversaries: [],
  notes: [
    { id: 'rp41a', author: '모고도리', text: '먼저 보낸 쪽지', createdAt: %d, updatedAt: %d },
    { id: 'rp41b', author: '모고도리', text: '그다음 쪽지', createdAt: %d, updatedAt: %d }
  ], chatRead: {} });
""" % (T41, T41, T41 + 1000, T41 + 1000))
assert _stat40('rp41a') == 'sent' and _stat40('rp41b') == 'sent', 'v1.8.41: 답장 전 둘 다 sent'
ctx.eval("globalThis.__N41 = document.querySelector('#noteList .msg[data-note-id=\\\"rp41a\\\"]');"
         " globalThis.__META41 = __N41.querySelector('.msg-meta');")

# ① 읽음 신호 없이 상대 쪽지만 도착 → 앞선 내 쪽지가 바로 read
assert ctx.eval("CoupleBoardApp._debug.realtime.peerNote({ user: '도리', item: {"
                " id: 'rp41c', author: '도리', text: '왔어?', createdAt: %d, updatedAt: %d } })"
                % (T41 + 2000, T41 + 2000)) is True, 'v1.8.41: 상대 쪽지 도착'
assert ctx.eval("CoupleBoardApp._debug.chat.readAt('도리')") == T41 + 2000, 'v1.8.41: 상대 읽음 시각이 쪽지 시각까지'
assert _stat40('rp41a') == 'read' and _stat40('rp41b') == 'read', 'v1.8.41: 앞선 내 쪽지 둘 다 read'
assert _shape40('rp41a') == '2/2', 'v1.8.41: read는 채운 원 2개·체크 2개'
assert ctx.eval("document.querySelectorAll('#noteList .msg-status[data-state=\\\"sent\\\"]').length === 0"), 'v1.8.41: sent 표시 사라짐'
assert ctx.eval("document.querySelector('#noteList .msg[data-note-id=\\\"rp41a\\\"]') === __N41"), 'v1.8.41: 말풍선은 그대로'
assert ctx.eval("__N41.querySelector('.msg-meta') !== __META41"), 'v1.8.41: 시간 줄만 다시 그림'
assert ctx.eval("document.querySelectorAll('#noteList .msg').length") == 3, 'v1.8.41: 새 쪽지도 붙음'

# ② readAt 없는 구버전 '입력 중' → 1초 전까지 읽음, 방금 보낸 쪽지는 그대로 sent
ctx.eval("globalThis.__NOW41 = %d; globalThis.__REALNOW41 = Date.now;"
         " Date.now = function () { return globalThis.__NOW41; };" % (T41 + 100000))
ctx.eval("""
CoupleBoardApp._debug.setBoard({ shopping: [], plans: [], anniversaries: [],
  notes: [
    { id: 'rp41d', author: '모고도리', text: '조금 전에 보냈어', createdAt: %d, updatedAt: %d },
    { id: 'rp41e', author: '모고도리', text: '방금 보냈어', createdAt: %d, updatedAt: %d }
  ], chatRead: {} });
""" % (T41 + 95000, T41 + 95000, T41 + 99900, T41 + 99900))
assert _stat40('rp41d') == 'sent' and _stat40('rp41e') == 'sent', 'v1.8.41: 입력 중 전 둘 다 sent'
assert ctx.eval("CoupleBoardApp._debug.realtime.peerTyping({ user: '도리', typing: true })") is True, 'v1.8.41: 입력 중 신호'
assert ctx.eval("CoupleBoardApp._debug.chat.readAt('도리')") == T41 + 99000, 'v1.8.41: 1초 전까지 읽음으로 올림'
assert _stat40('rp41d') == 'read', 'v1.8.41: 조금 전 내 쪽지는 read'
assert _stat40('rp41e') == 'sent', 'v1.8.41: 방금 보낸 쪽지는 그대로 sent'
assert ctx.eval("CoupleBoardApp._debug.realtime.peer.on()") is True, 'v1.8.41: 입력 중 표시는 그대로'
ctx.eval("Date.now = globalThis.__REALNOW41;")
ctx.eval("CoupleBoardApp._debug.realtime.peerTyping({ user: '도리', typing: false })")
assert ctx.eval("CoupleBoardApp._debug.chat.readAt('도리')") == T41 + 99000, 'v1.8.41: 입력 그침에도 읽음 시각 그대로'

print('v1.8.41 read receipt on reply / typing (no read broadcast) ok')

# ---- v1.8.42: 사진 버튼 → 📷 사진 촬영 / 🖼️ 앨범에서 선택 메뉴 ----
assert ctx.eval("var m = document.getElementById('notePhotoMenu'); !!(m && m.hidden)"), 'v1.8.42: 메뉴는 처음엔 닫힘'
assert ctx.eval("document.getElementById('notePhotoMenu').getAttribute('role')") == 'menu', 'v1.8.42: 메뉴 role'
assert ctx.eval("document.getElementById('noteCameraInput').getAttribute('capture')") == 'environment', 'v1.8.42: 카메라 입력'
ctx.eval("CoupleBoardApp._debug.setTab('notes'); document.getElementById('notePhotoBtn').click();")
assert ctx.eval("document.getElementById('notePhotoMenu').hidden") is False, 'v1.8.42: 📷 → 메뉴 열림'
assert ctx.eval("document.getElementById('notePhotoBtn').getAttribute('aria-expanded')") == 'true', 'v1.8.42: aria-expanded'
ctx.eval("document.dispatchEvent({ type: 'click', target: document.getElementById('noteList') });")
assert ctx.eval("document.getElementById('notePhotoMenu').hidden") is True, 'v1.8.42: 바깥 클릭 → 닫힘'
ctx.eval("document.getElementById('notePhotoBtn').click();"
         " document.dispatchEvent({ type: 'keydown', key: 'Escape' });")
assert ctx.eval("document.getElementById('notePhotoMenu').hidden") is True, 'v1.8.42: Escape → 닫힘'
assert ctx.eval("document.querySelectorAll('#notePhotoMenu [role=\"menuitem\"]').length") == 3, 'v1.8.42 → v1.8.95: 항목 셋(촬영·앨범·내 위치)'
print('v1.8.42 photo menu / camera vs album pick ok')

# ---- v1.8.44: 기념일 양력·음력 선택 · 매년 양력 자동 변환 ----
for _y, _m, _d, _exp in [(2025, 1, 1, '2025-01-29'), (2025, 8, 15, '2025-10-06'),
                         (2026, 1, 1, '2026-02-17'), (2026, 8, 15, '2026-09-25'),
                         (2027, 1, 1, '2027-02-06')]:
    assert ctx.eval(f"CoupleBoardCore.lunarToSolar({_y},{_m},{_d},false)") == _exp, f'v1.8.44: 음력 {_y}-{_m}-{_d} 변환'
assert ctx.eval("CoupleBoardCore.lunarToSolar(2025,6,1,true)") == '2025-07-25', 'v1.8.44: 윤6월'
assert ctx.eval("CoupleBoardCore.lunarToSolar(2026,6,1,true)") == '2026-07-14', 'v1.8.44: 윤달 없는 해 폴백'
ctx.eval("CoupleBoardApp._debug.setBoard({ shopping: [], plans: [], anniversaries: [], notes: [], chatRead: {} });"
         " CoupleBoardApp._debug.setTab('ann');"
         " var _af43 = document.getElementById('annForm'); if (_af43.hidden) document.getElementById('annToggle').click();")
assert ctx.eval("document.getElementById('annSolar').getAttribute('aria-pressed')") == 'true', 'v1.8.44: 처음엔 양력'
assert ctx.eval("document.getElementById('annLeap').hidden") is True, 'v1.8.44: 윤달 버튼 숨김'
ctx.eval("document.getElementById('annLunar').click();")
assert ctx.eval("document.getElementById('annLeap').hidden") is False, 'v1.8.44: 음력이면 윤달 버튼'
ctx.eval("document.getElementById('annTitle').value = '할머니 생신';"
         " document.getElementById('annDate').value = '2026-08-15';"
         " document.getElementById('annDate').dispatchEvent({ type: 'input' });")
assert ctx.eval("document.getElementById('annLunarPreview').hidden") is False, 'v1.8.44: 미리보기 보임'
assert '변환된 양력' in ctx.eval("document.getElementById('annLunarPreview').textContent"), 'v1.8.44: 미리보기 글자'
ctx.eval("document.getElementById('annForm').dispatchEvent({ type: 'submit' });")
assert ctx.eval("CoupleBoardApp._debug.board().anniversaries[0].lunar") is True, 'v1.8.44: lunar 저장'
assert '🌙 음력 8.15' in ctx.eval("document.getElementById('annList').textContent"), 'v1.8.44: 카드 음력 배지'
assert re.search(r'\d+월 \d+일 \(.\)', ctx.eval("document.getElementById('annList').textContent")), 'v1.8.44 → v1.8.92: 카드 양력 날짜(M월 D일 (요일))'
print('v1.8.44 lunar anniversary (solar/lunar pick, preview, yearly auto conversion) ok')
