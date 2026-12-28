"""core.js(순수 로직) 점검 — quickjs에서 실제로 돌려 봅니다.

    python3 tests/test_core.py

D-Day·정렬·병합·사진 정책·반복·읽음·음력 등 화면 없이 확인할 수 있는 규칙을 봅니다.
저장소 루트 기준 상대 경로를 쓰므로 어디서 실행해도 됩니다.
"""
import os as _os, time as _time
# 점검은 한국 시간 기준이다(알림 시각·다음 회차 계산). 실행 환경이 UTC여도 같은 결과가 나오게 맞춘다.
_os.environ['TZ'] = 'Asia/Seoul'
if hasattr(_time, 'tzset'):
    _time.tzset()
import json, quickjs, pathlib, sys

ROOT = pathlib.Path(__file__).resolve().parent.parent

ctx = quickjs.Context()
src = (ROOT / 'core.js').read_text()
ctx.eval(src)
run = lambda js: ctx.eval(js)

fails = []
def check(name, actual, expected):
    if actual != expected:
        fails.append((name, actual, expected))
        print(f"FAIL {name}: got {actual!r}, want {expected!r}")
    else:
        print(f"ok   {name}: {actual!r}")

# --- D-Day ---
check('D-12', run("CoupleBoardCore.computeDday('2026-12-09', false, '2026-11-27').label"), 'D-12')
check('D-DAY', run("CoupleBoardCore.computeDday('2026-11-27', false, '2026-11-27').label"), 'D-DAY')
check('D+100', run("CoupleBoardCore.computeDday('2026-08-19', false, '2026-11-27').label"), 'D+100')
check('D+100 days', run("CoupleBoardCore.computeDday('2026-08-19', false, '2026-11-27').days"), -100)
check('yearly next', run("CoupleBoardCore.computeDday('2024-05-20', true, '2026-11-27').label"), 'D-174')
check('yearly today', run("CoupleBoardCore.computeDday('2020-11-27', true, '2026-11-27').label"), 'D-DAY')
check('yearly today days', run("CoupleBoardCore.computeDday('2020-11-27', true, '2026-11-27').days"), 0)
check('yearly target year', run("CoupleBoardCore.computeDday('2024-05-20', true, '2026-11-27').targetKey"), '2027-05-20')
check('leap feb29 -> mar1', run("CoupleBoardCore.computeDday('2024-02-29', true, '2027-02-01').targetKey"), '2027-03-01')
check('leap feb29 days', run("CoupleBoardCore.computeDday('2024-02-29', true, '2027-02-01').days"), 28)
check('year boundary', run("CoupleBoardCore.computeDday('2027-01-01', false, '2026-12-31').label"), 'D-1')
check('invalid date', run("CoupleBoardCore.computeDday('2026-13-45', false, '2026-11-27')"), None)
check('bad input', run("CoupleBoardCore.computeDday('', false, '2026-11-27')"), None)

# --- sorting ---
sort_out = json.loads(run("""
JSON.stringify((function(){
 var l=[{id:'a8',title:'지난',date:'2026-08-19',yearly:false,updatedAt:1,createdAt:1},
        {id:'b1',title:'가까운',date:'2026-11-30',yearly:false,updatedAt:1,createdAt:1},
        {id:'c1',title:'매년',date:'2024-05-20',yearly:true,updatedAt:1,createdAt:1},
        {id:'d1',title:'지난2',date:'2026-11-01',yearly:false,updatedAt:1,createdAt:1}];
 return CoupleBoardCore.sortAnniversaries(l,'2026-11-27').map(function(x){return x.title;});
})())
"""))
check('sort near first', sort_out, ['가까운','매년','지난2','지난'])

# --- normalize / merge ---
check('normalize empty', run("JSON.stringify(CoupleBoardCore.normalizeBoard(null))"), '{"shopping":[],"plans":[],"anniversaries":[],"notes":[],"versions":{},"chatRead":{}}')
run("""
var A = CoupleBoardCore.normalizeBoard({
  shopping:[{id:'s1',name:'우유',owner:'모고도리',memo:'',done:false,createdAt:1000,updatedAt:1000}],
  plans:[], anniversaries:[], notes:[{id:'n1',author:'도리',text:'안녕',createdAt:1000,updatedAt:1000}]
});
var B = CoupleBoardCore.normalizeBoard({
  shopping:[{id:'s1',name:'우유 1L',owner:'모고도리',memo:'',done:true,createdAt:1000,updatedAt:2000},
            {id:'s2',name:'계란',owner:'아무나',memo:'',done:false,createdAt:1500,updatedAt:1500}],
  plans:[], anniversaries:[], notes:[{id:'n1',author:'도리',text:'안녕',createdAt:1000,updatedAt:1000, deleted:true}]
});
var M1 = CoupleBoardCore.mergeBoards(A,B);
var M2 = CoupleBoardCore.mergeBoards(B,A);
""")
check('merge newer name', run("M1.shopping.filter(function(x){return x.id==='s1'})[0].name"), '우유 1L')
check('merge keeps both', run("M1.shopping.length"), 2)
check('merge prunes old tombstone', run("M1.notes.length"), 0)
run("""
var NV = Date.now();
var C = CoupleBoardCore.normalizeBoard({notes:[{id:'n2',author:'모고도리',text:'지울 쪽지',createdAt:NV,updatedAt:NV}]});
var D = CoupleBoardCore.normalizeBoard({notes:[{id:'n2',author:'모고도리',text:'지울 쪽지',createdAt:NV,updatedAt:NV+5,deleted:true}]});
var MD = CoupleBoardCore.mergeBoards(C,D);
""")
check('merge keeps fresh tombstone', run("MD.notes.length"), 1)
check('merge tombstone flagged', run("MD.notes[0].deleted"), True)
check('merge symmetric fingerprint', run("CoupleBoardCore.boardFingerprint(M1)===CoupleBoardCore.boardFingerprint(M2)"), True)

# --- share code roundtrip (Korean, emoji) ---
check('share roundtrip', run("""
(function(){
 var b = CoupleBoardCore.normalizeBoard({shopping:[{id:'s1',name:'우유 🥛',owner:'도리',memo:'한글 메모',done:false}],plans:[],anniversaries:[{id:'a1',title:'결혼기념일',date:'2024-05-20',yearly:true}],notes:[]});
 var code = CoupleBoardCore.encodeShare(b);
 var back = CoupleBoardCore.decodeShare(code);
 return back.shopping[0].name + '|' + back.shopping[0].owner + '|' + back.anniversaries[0].title;
})()
"""), '우유 🥛|도리|결혼기념일')
check('share invalid', run("CoupleBoardCore.decodeShare('not-a-real-code')"), None)

# --- export/import ---
check('export/import roundtrip', run("""
(function(){
 var b = CoupleBoardCore.sampleBoard('2026-11-27');
 var o = CoupleBoardCore.exportObject(b);
 var back = CoupleBoardCore.importObject(JSON.parse(JSON.stringify(o)));
 return CoupleBoardCore.boardFingerprint(b) === CoupleBoardCore.boardFingerprint(back);
})()
"""), True)
check('import rejects junk', run("CoupleBoardCore.importObject({foo:1})"), None)
check('sample counts', run("""
(function(){var b=CoupleBoardCore.sampleBoard('2026-11-27');
 return b.shopping.length + '/' + b.plans.length + '/' + b.anniversaries.length + '/' + b.notes.length;})()
"""), '3/2/1/1')
check('remaining', run("CoupleBoardCore.remainingCount([{done:false},{done:true},{done:false,deleted:true}])"), 1)

# --- bad links rejected ---
check('link sanitize', run("CoupleBoardCore.normalizeBoard({plans:[{id:'p',title:'t',link:'javascript:alert(1)'}]}).plans[0].link"), '')
check('link ok', run("CoupleBoardCore.normalizeBoard({plans:[{id:'p',title:'t',link:'https://map.naver.com/x'}]}).plans[0].link"), 'https://map.naver.com/x')

# --- 사진(photo) 검증 ---
check('photo: jpeg 통과', run("CoupleBoardCore.safePhoto('data:image/jpeg;base64,'+'A'.repeat(120)).indexOf('data:image/jpeg;base64,')"), 0)
check('photo: png 통과', run("CoupleBoardCore.safePhoto('data:image/png;base64,AAA=').length>0"), True)
check('photo: webp 통과', run("CoupleBoardCore.safePhoto('data:image/webp;base64,AAAA').length>0"), True)
check('photo: javascript: 거부', run("CoupleBoardCore.safePhoto('javascript:alert(1)')"), '')
check('photo: http 거부', run("CoupleBoardCore.safePhoto('https://evil.test/x.jpg')"), '')
check('photo: svg 거부', run("CoupleBoardCore.safePhoto('data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=')"), '')
check('photo: heic data URL은 저장 안 함(변환 후 webp/jpeg만)', run("CoupleBoardCore.safePhoto('data:image/heic;base64,AAAA')"), '')
check('photo: heif data URL은 저장 안 함', run("CoupleBoardCore.safePhoto('data:image/heif;base64,AAAA')"), '')
check('photo: 따옴표 섞인 가짜 data URL 거부', run('CoupleBoardCore.safePhoto(\'data:image/jpeg;base64,AAA\" onerror=alert(1)\')'), '')
check('photo: 빈 값 거부', run("CoupleBoardCore.safePhoto('')"), '')
check('photo: 상한 초과 거부', run("CoupleBoardCore.safePhoto('data:image/jpeg;base64,'+'A'.repeat(CoupleBoardCore.PHOTO_MAX_LEN)).length"), 0)
check('photo: 상한 이내 통과', run("CoupleBoardCore.safePhoto('data:image/jpeg;base64,'+'A'.repeat(1000)).length>0"), True)

ctx.eval("""
var PH = 'data:image/jpeg;base64,' + 'A'.repeat(200);
var PB = CoupleBoardCore.normalizeBoard({
  shopping: [{ id:'ps1', name:'우유', owner:'아무나', memo:'', done:false, photo: PH, createdAt:1, updatedAt:1 },
             { id:'ps2', name:'계란', owner:'아무나', memo:'', done:false, photo:'javascript:alert(1)', createdAt:1, updatedAt:1 }],
  plans: [{ id:'pp1', title:'산책', when:'', memo:'', link:'', done:false, photo: PH, createdAt:1, updatedAt:1 }],
  anniversaries: [{ id:'pa1', title:'생일', date:'2026-12-25', yearly:false, photo: PH, createdAt:1, updatedAt:1 }],
  notes: [{ id:'pn1', author:'도리', text:'안녕', photo: PH, createdAt:1, updatedAt:1 }]
});
var PHOTO_MERGE;
(function(){
  var now = Date.now();
  var A = CoupleBoardCore.normalizeBoard({ shopping:[{ id:'pm1', name:'우유', owner:'아무나', memo:'', done:false, createdAt:now, updatedAt:now }] });
  var B = CoupleBoardCore.normalizeBoard({ shopping:[{ id:'pm1', name:'우유', owner:'아무나', memo:'', done:false, photo:PH, createdAt:now, updatedAt:now+10 }] });
  PHOTO_MERGE = { newer: CoupleBoardCore.mergeBoards(A,B).shopping[0].photo ? 'photo' : 'none',
                  reversed: CoupleBoardCore.mergeBoards(B,A).shopping[0].photo ? 'photo' : 'none' };
})();
var SHARE_PHOTO = (function(){
  var b = CoupleBoardCore.normalizeBoard({ shopping:[{ id:'ps1', name:'우유', owner:'도리', memo:'', done:false, photo: PH, createdAt:1, updatedAt:1 }] });
  var back = CoupleBoardCore.decodeShare(CoupleBoardCore.encodeShare(b));
  return back.shopping[0].photo === PH;
})();
var EXPORT_PHOTO = (function(){
  var b = CoupleBoardCore.normalizeBoard({ notes:[{ id:'pn9', author:'도리', text:'사진', photo: PH, createdAt:1, updatedAt:1 }] });
  var back = CoupleBoardCore.importObject(CoupleBoardCore.exportObject(b));
  return back.notes[0].photo === PH;
})();
var FP_NO = CoupleBoardCore.boardFingerprint(CoupleBoardCore.normalizeBoard({ notes:[{ id:'pn9', author:'도리', text:'사진', createdAt:1, updatedAt:1 }] }));
var FP_YES = CoupleBoardCore.boardFingerprint(CoupleBoardCore.normalizeBoard({ notes:[{ id:'pn9', author:'도리', text:'사진', photo: PH, createdAt:1, updatedAt:1 }] }));
""")
check('photo: 장보기 보존', run("PB.shopping[0].photo === PH"), True)
check('photo: 위험한 값은 버림', run("Object.prototype.hasOwnProperty.call(PB.shopping[1],'photo')"), False)
check('photo: 계획 보존', run("PB.plans[0].photo === PH"), True)
check('photo: 쪽지 보존', run("PB.notes[0].photo === PH"), True)
check('photo: 기념일에는 담지 않음', run("Object.prototype.hasOwnProperty.call(PB.anniversaries[0],'photo')"), False)
check('photo: 사진 없는 기존 항목 호환', run("Object.prototype.hasOwnProperty.call(CoupleBoardCore.normalizeBoard({shopping:[{id:'x',name:'a',owner:'아무나',memo:'',done:false}]}).shopping[0],'photo')"), False)
check('photo: 병합 시 최신 사진 유지', run("PHOTO_MERGE.newer + '/' + PHOTO_MERGE.reversed"), 'photo/photo')
check('photo: 공유 링크 왕복', run("SHARE_PHOTO"), True)
check('photo: 내보내기/가져오기 왕복', run("EXPORT_PHOTO"), True)
check('photo: 사진이 바뀌면 지문도 바뀜', run("FP_NO !== FP_YES"), True)
check('photo: 지운 항목은 사진을 버림', run("Object.prototype.hasOwnProperty.call(CoupleBoardCore.normalizeBoard({notes:[{id:'pd',author:'도리',text:'지움',photo:PH,deleted:true}]}).notes[0],'photo')"), False)
ctx.eval("var PTS = Date.now(); var PM = CoupleBoardCore.mergeBoards(PB, CoupleBoardCore.normalizeBoard({notes:[{id:'pn1',author:'도리',text:'안녕',photo:PH,createdAt:PTS,updatedAt:PTS+5,deleted:true}]}));")
check('photo: 병합된 삭제 기록은 남고 사진은 없음', run("PM.notes.filter(function(x){return x.id==='pn1'} ).length === 1 && !Object.prototype.hasOwnProperty.call(PM.notes.filter(function(x){return x.id==='pn1'})[0],'photo')"), True)

# --- 보던 탭 기억 ---
check('tab: 기본 탭', run("CoupleBoardCore.DEFAULT_TAB"), 'shopping')
check('tab: 탭 목록', run("CoupleBoardCore.TABS.join(',')"), 'today,shopping,plans,ann,notes,settings')  # v1.9.17: 오늘
check('tab: #tab= 해시', run("CoupleBoardCore.parseTabHash('#tab=notes')"), 'notes')
check('tab: 해시 공백/# 여럿', run("CoupleBoardCore.parseTabHash('#/x&tab=ann')"), 'ann')
check('tab: 짧은 해시', run("CoupleBoardCore.parseTabHash('#plans')"), 'plans')
check('tab: 공유 코드 해시는 탭 아님', run("CoupleBoardCore.parseTabHash('#d=ABCdef123')"), '')
check('tab: 모르는 해시', run("CoupleBoardCore.parseTabHash('#tab=bogus')"), '')
check('tab: 빈 해시', run("CoupleBoardCore.parseTabHash('')"), '')
check('tab: 대소문자', run("CoupleBoardCore.parseTabHash('#TAB=Plans')"), 'plans')
check('tab: 쿼리', run("CoupleBoardCore.parseTabQuery('?tab=notes')"), 'notes')
check('tab: 쿼리 여러 개', run("CoupleBoardCore.parseTabQuery('?a=1&tab=ann')"), 'ann')
check('tab: 쿼리 없음', run("CoupleBoardCore.parseTabQuery('')"), '')
check('tab: 해시 만들기', run("CoupleBoardCore.tabHash('notes')"), '#tab=notes')
check('tab: 잘못된 해시 만들기', run("CoupleBoardCore.tabHash('bogus')"), '')
check('tab: 해시 우선', run("CoupleBoardCore.resolveInitialTab({hash:'#tab=ann', search:'?tab=plans', saved:'notes'})"), 'ann')
check('tab: 해시 없으면 쿼리', run("CoupleBoardCore.resolveInitialTab({hash:'', search:'?tab=plans', saved:'notes'})"), 'plans')
check('tab: 둘 다 없으면 저장 탭', run("CoupleBoardCore.resolveInitialTab({saved:'notes'})"), 'notes')
check('tab: 다 없으면 기본', run("CoupleBoardCore.resolveInitialTab({})"), 'shopping')
check('tab: 다 깨졌으면 기본', run("CoupleBoardCore.resolveInitialTab({hash:'#tab=x', search:'?tab=y', saved:'z'})"), 'shopping')
check('tab: 해시에 공유 코드가 있으면 저장 탭', run("CoupleBoardCore.resolveInitialTab({hash:'#d=ABC', saved:'ann'})"), 'ann')
# v1.8.9: 알림이 넘기는 짧은 탭 이름
check('tab: 알림 #tab=todo → 할 일', run("CoupleBoardCore.parseTabHash('#tab=todo')"), 'shopping')
check('tab: 알림 #tab=date → 데이트', run("CoupleBoardCore.parseTabHash('#tab=date')"), 'plans')
check('tab: 알림 #tab=note → 쪽지', run("CoupleBoardCore.parseTabHash('#tab=note')"), 'notes')
check('tab: 알림 #tab=ann → 기념일', run("CoupleBoardCore.parseTabHash('#tab=ann')"), 'ann')
check('tab: 쿼리 #?tab=date도 데이트', run("CoupleBoardCore.parseTabQuery('?tab=date')"), 'plans')
check('tab: 알 수 없는 짧은 이름은 무시', run("CoupleBoardCore.parseTabHash('#tab=money')"), '')
check('tab: #tab=todos도 첫 탭(할 일)', run("CoupleBoardCore.parseTabHash('#tab=todos')"), 'shopping')
check('tab: ?tab=todos도 첫 탭', run("CoupleBoardCore.parseTabQuery('?tab=todos')"), 'shopping')
check('tab: 저장된 todos도 첫 탭', run("CoupleBoardCore.resolveInitialTab({saved:'todos'})"), 'shopping')
check('tab: 모르는 이름은 여전히 버림', run("CoupleBoardCore.parseTabHash('#tab=pantry')"), '')

# ================= v1.8: 예약 알림(remindAt / remindTo) =================
ctx.eval("""
var RM = CoupleBoardCore.normalizeBoard({
  shopping: [
    { id:'r1', name:'분리수거', owner:'아무나', memo:'', done:false, remindAt:'2026-11-29T21:00:00+09:00', remindTo:'도리' },
    { id:'r2', name:'택배 부치기', owner:'아무나', memo:'', done:false, remindAt:'말도 안 되는 값', remindTo:'도리' },
    { id:'r3', name:'욕실 청소', owner:'도리', memo:'', done:false, remindAt:'2026-11-30T08:30:00+09:00' },
    { id:'r4', name:'빨래', owner:'도리', memo:'', done:false }
  ],
  plans: [{ id:'p1', title:'남산', when:'2026-12-05', remindAt:'2026-11-29T21:00:00+09:00', remindTo:'도리' }]
});
var RM_DONE = CoupleBoardCore.normalizeBoard({ shopping:[{ id:'r5', name:'완료한 일', owner:'아무나', memo:'', done:true, remindAt:'2026-11-29T21:00:00+09:00' }] });
var RM_KEY = Object.keys(RM.shopping[3]).join(',');
var RM_UPDATE = CoupleBoardCore.updateItem(RM, 'shopping', 'r1', { remindAt:'2026-12-01T07:15:00+09:00', remindTo:'모고도리' }, 9000).shopping[0];
var RM_CLEAR = CoupleBoardCore.updateItem(RM, 'shopping', 'r1', { remindAt:'' }, 9100).shopping[0];
var RM_SHARE = (function(){ var back = CoupleBoardCore.decodeShare(CoupleBoardCore.encodeShare(RM)); return back.shopping[0].remindAt + '|' + back.shopping[0].remindTo; })();
var RM_MERGE = (function(){
  var A = CoupleBoardCore.normalizeBoard({ shopping:[{ id:'rm1', name:'a', owner:'아무나', memo:'', done:false, remindAt:'2026-11-29T21:00:00+09:00', createdAt:1, updatedAt:1 }] });
  var B = CoupleBoardCore.normalizeBoard({ shopping:[{ id:'rm1', name:'a', owner:'아무나', memo:'', done:false, remindAt:'2026-11-29T22:00:00+09:00', createdAt:1, updatedAt:2 }] });
  return CoupleBoardCore.mergeBoards(A,B).shopping[0].remindAt + '/' + CoupleBoardCore.mergeBoards(B,A).shopping[0].remindAt;
})();
""")
check('remind: UTC ISO로 저장', run("RM.shopping[0].remindAt"), '2026-11-29T12:00:00.000Z')
check('remind: 받을 사람', run("RM.shopping[0].remindTo"), '도리')
check('remind: 깨진 시각은 버림', run("Object.prototype.hasOwnProperty.call(RM.shopping[1],'remindAt')"), False)
check('remind: 깨진 시각은 받을 사람도 버림', run("Object.prototype.hasOwnProperty.call(RM.shopping[1],'remindTo')"), False)
check('remind: 받을 사람 기본 모두', run("RM.shopping[2].remindTo"), '모두')
check('remind: 시각 없는 항목은 키 없음', run("Object.prototype.hasOwnProperty.call(RM.shopping[3],'remindAt')"), False)
check('remind: 시각 없는 항목 키 모양 그대로', run("RM_KEY"), 'id,name,owner,memo,done,createdAt,updatedAt')
check('remind: 완료한 항목도 값은 보존(발송은 서버가 done 보고 건너뜀)', run("RM_DONE.shopping[0].remindAt"), '2026-11-29T12:00:00.000Z')
check('remind: 다른 탭(계획)에는 담지 않음', run("Object.prototype.hasOwnProperty.call(RM.plans[0],'remindAt')"), False)
check('remind: updateItem으로 시각·대상 변경', run("RM_UPDATE.remindAt + '|' + RM_UPDATE.remindTo"), '2026-11-30T22:15:00.000Z|모고도리')
check('remind: updateItem에서 비우면 키 제거', run("Object.prototype.hasOwnProperty.call(RM_CLEAR,'remindAt')"), False)
check('remind: 공유 링크 왕복', run("RM_SHARE"), '2026-11-29T12:00:00.000Z|도리')
check('remind: 병합은 최신 시각', run("RM_MERGE"), '2026-11-29T13:00:00.000Z/2026-11-29T13:00:00.000Z')
check('remind: normRemindAt 범위 밖 거부', run("CoupleBoardCore.normRemindAt('1899-01-01T00:00:00Z')"), '')
check('remind: normRemindTo 모르는 값은 모두', run("CoupleBoardCore.normRemindTo('아무개')"), '모두')

# --- 카카오맵 장소(place) 정규화 ---
check('place: 정상 통과', run("JSON.stringify(CoupleBoardCore.normPlace({name:'성수 카페', address:'서울 성동구 성수동 1가', lat:37.5445, lng:127.0559, url:'https://place.map.kakao.com/123'}))"),
      '{"name":"성수 카페","address":"서울 성동구 성수동 1가","lat":37.5445,"lng":127.0559,"url":"https://place.map.kakao.com/123"}')
check('place: 문자열 좌표도 숫자로', run("CoupleBoardCore.normPlace({name:'x',lat:'37.5',lng:'127.0'}).lat"), 37.5)
check('place: null은 버림', run("CoupleBoardCore.normPlace(null)"), None)
check('place: 좌표 없으면 버림', run("CoupleBoardCore.normPlace({name:'x'})"), None)
check('place: 위도 90 초과 거부', run("CoupleBoardCore.normPlace({name:'x',lat:91,lng:127})"), None)
check('place: 경도 180 초과 거부', run("CoupleBoardCore.normPlace({name:'x',lat:37,lng:181})"), None)
check('place: 숫자가 아닌 좌표 거부', run("CoupleBoardCore.normPlace({name:'x',lat:'abc',lng:127})"), None)
check('place: Infinity 거부', run("CoupleBoardCore.normPlace({name:'x',lat:1/0,lng:127})"), None)
check('place: 이름 없으면 주소로', run("CoupleBoardCore.normPlace({name:'',address:'서울 중구',lat:37.5,lng:127}).name"), '서울 중구')
check('place: 이름·주소 둘 다 없으면 버림', run("CoupleBoardCore.normPlace({name:'',address:'',lat:37.5,lng:127})"), None)
check('place: javascript: url 거부', run("CoupleBoardCore.normPlace({name:'x',lat:37.5,lng:127,url:'javascript:alert(1)'}).url"), '')
check('place: http url 유지', run("CoupleBoardCore.normPlace({name:'x',lat:37.5,lng:127,url:'http://place.map.kakao.com/1'}).url"), 'http://place.map.kakao.com/1')
check('place: 좌표 소수 6자리로 고정', run("CoupleBoardCore.normPlace({name:'x',lat:37.123456789,lng:127.987654321}).lat"), 37.123457)
check('place: 이름 80자 제한', run("CoupleBoardCore.normPlace({name:new Array(200).join('가'),lat:37.5,lng:127}).name.length"), 80)
check('place: placeLink url 우선', run("CoupleBoardCore.placeLink({name:'성수 카페',lat:37.5445,lng:127.0559,url:'https://place.map.kakao.com/123'})"), 'https://place.map.kakao.com/123')
check('place: placeLink url 없으면 카카오맵 링크', run("CoupleBoardCore.placeLink({name:'a b',lat:37.5,lng:127})"), 'https://map.kakao.com/link/map/a%20b,37.5,127')
check('place: placeLink 잘못된 장소는 빈 값', run("CoupleBoardCore.placeLink({name:'x',lat:999,lng:127})"), '')

ctx.eval("""
var PL = CoupleBoardCore.normalizeBoard({
  plans: [
    { id:'pl1', title:'성수 카페', when:'2026-11-29', memo:'', link:'', done:false, place:{name:'성수 카페',address:'서울 성동구',lat:37.5445,lng:127.0559,url:'https://place.map.kakao.com/123'}, createdAt:1, updatedAt:1 },
    { id:'pl2', title:'장소 없음', when:'', memo:'', link:'', done:false, createdAt:1, updatedAt:1 },
    { id:'pl3', title:'깨진 장소', when:'', memo:'', link:'', done:false, place:{name:'x',lat:'nope',lng:1}, createdAt:1, updatedAt:1 }
  ],
  shopping: [{ id:'sp1', name:'우유', owner:'아무나', memo:'', done:false, place:{name:'편의점',lat:37.5,lng:127}, createdAt:1, updatedAt:1 }]
});
var PL_SHARE = (function(){ var back = CoupleBoardCore.decodeShare(CoupleBoardCore.encodeShare(PL)); return back.plans[0].place.name + '/' + back.plans[0].place.lat; })();
var PL_EXPORT = (function(){ var back = CoupleBoardCore.importObject(CoupleBoardCore.exportObject(PL)); return !!back.plans[0].place; })();
var PL_MERGE = (function(){
  var now = Date.now();
  var A = CoupleBoardCore.normalizeBoard({ plans:[{ id:'pm1', title:'t', createdAt:now, updatedAt:now }] });
  var B = CoupleBoardCore.normalizeBoard({ plans:[{ id:'pm1', title:'t', createdAt:now, updatedAt:now+5, place:{name:'카페',lat:37.5,lng:127} }] });
  return { newer: !!CoupleBoardCore.mergeBoards(A,B).plans[0].place, reversed: !!CoupleBoardCore.mergeBoards(B,A).plans[0].place };
})();
var PL_KEYS = Object.keys(CoupleBoardCore.normalizeBoard({ plans:[{id:'k',title:'t',when:'2026-11-29'}] }).plans[0]).join(',');
var PL_DELETED = Object.prototype.hasOwnProperty.call(CoupleBoardCore.normalizeBoard({ plans:[{id:'pd',title:'t',deleted:true,place:{name:'카페',lat:37.5,lng:127}}] }).plans[0], 'place');
""")
check('place: 계획 항목에 저장', run("PL.plans[0].place.address"), '서울 성동구')
check('place: 장소 없는 항목은 키 없음', run("Object.prototype.hasOwnProperty.call(PL.plans[1],'place')"), False)
check('place: 깨진 장소는 버림', run("Object.prototype.hasOwnProperty.call(PL.plans[2],'place')"), False)
check('place: 장보기 항목에는 담지 않음', run("Object.prototype.hasOwnProperty.call(PL.shopping[0],'place')"), False)
check('place: 공유 링크 왕복', run("PL_SHARE"), '성수 카페/37.5445')
check('place: 내보내기/가져오기 왕복', run("PL_EXPORT"), True)
check('place: 병합 시 최신 장소 유지', run("PL_MERGE.newer + '/' + PL_MERGE.reversed"), 'true/true')
check('place: 기존 데이터 키 모양 유지', run("PL_KEYS"), 'id,title,when,memo,link,done,createdAt,updatedAt')

# ================= v1.7: 항목 수정(core.updateItem) =================
ctx.eval("""
var ED0 = CoupleBoardCore.normalizeBoard({
  shopping: [{ id:'s1', name:'우유', owner:'모고도리', memo:'', done:false, createdAt:1000, updatedAt:1000 }],
  plans: [{ id:'p1', title:'남산', when:'2026-12-05', memo:'', link:'', done:false, createdAt:1100, updatedAt:1100 }],
  anniversaries: [{ id:'a1', title:'결혼기념일', date:'2024-05-20', yearly:true, createdAt:1200, updatedAt:1200 }],
  notes: [{ id:'n1', author:'도리', text:'고마워', createdAt:1300, updatedAt:1300 }]
});
var ED0_FP = CoupleBoardCore.boardFingerprint(ED0);
var ED1 = CoupleBoardCore.updateItem(ED0, 'shopping', 's1', { name:'우유 2L', owner:'도리', memo:'저지방' }, 9999);
var ED_ITEM = ED1.shopping[0];
var ED_PLAN = CoupleBoardCore.updateItem(ED0, 'plans', 'p1', { place: { name:'카페', address:'서울 성동구', lat:37.5, lng:127 } }, 5000);
var ED_PLAN_NO = CoupleBoardCore.updateItem(ED_PLAN, 'plans', 'p1', { place: null }, 6000).plans[0];
var ED_EMPTY = CoupleBoardCore.updateItem(ED0, 'shopping', 's1', { name:'   ' }, 7000);
var ED_MISS = CoupleBoardCore.updateItem(ED0, 'shopping', 'nope', { name:'x' }, 7000);
var ED_ANN = CoupleBoardCore.updateItem(ED0, 'anniversaries', 'a1', { title:'첫 만남', date:'2023-03-14', yearly:false }, 8000).anniversaries[0];
var ED_NOTE = CoupleBoardCore.updateItem(ED0, 'notes', 'n1', { text:'<script>alert(1)</script> 고마워' }, 8000).notes[0];
var ED_LINK = CoupleBoardCore.updateItem(ED0, 'plans', 'p1', { link:'javascript:alert(1)' }, 9000).plans[0];
var ED_LONG = CoupleBoardCore.updateItem(ED0, 'shopping', 's1', { name: new Array(200).join('가') }, 9000).shopping[0];
var ED_MERGE = CoupleBoardCore.mergeBoards(
  CoupleBoardCore.normalizeBoard({ shopping:[{ id:'s1', name:'우유', owner:'모고도리', memo:'', done:false, createdAt:1000, updatedAt:1000 }] }),
  ED1
);
""")
check('update: 이름이 바뀜', run("ED_ITEM.name"), '우유 2L')
check('update: 담당자·메모', run("ED_ITEM.owner + '/' + ED_ITEM.memo"), '도리/저지방')
check('update: id 유지', run("ED_ITEM.id"), 's1')
check('update: createdAt 유지', run("ED_ITEM.createdAt"), 1000)
check('update: updatedAt만 새 시각', run("ED_ITEM.updatedAt"), 9999)
check('update: 원본 보드는 그대로(불변)', run("ED0.shopping[0].name + '/' + ED0.shopping[0].updatedAt"), '우유/1000')
check('update: 원본 지문 그대로', run("CoupleBoardCore.boardFingerprint(ED0) === ED0_FP"), True)
check('update: 항목 수 그대로', run("ED1.shopping.length"), 1)
check('update: 삭제 표시가 새로 붙지 않음', run("Object.prototype.hasOwnProperty.call(ED_ITEM,'deleted')"), False)
check('update: 장소 추가', run("ED_PLAN.plans[0].place.name"), '카페')
check('update: 장소 해제(키 제거)', run("Object.prototype.hasOwnProperty.call(ED_PLAN_NO,'place')"), False)
check('update: 빈 필수값은 무시', run("ED_EMPTY.shopping[0].name + '/' + ED_EMPTY.shopping[0].updatedAt"), '우유/1000')
check('update: 없는 id는 그대로', run("CoupleBoardCore.boardFingerprint(ED_MISS) === ED0_FP"), True)
check('update: 기념일 날짜·매년', run("ED_ANN.title + '/' + ED_ANN.date + '/' + ED_ANN.yearly"), '첫 만남/2023-03-14/false')
check('update: 쪽지 글자는 그대로(이스케이프는 화면 몫)', run("ED_NOTE.text.indexOf('<script>') === 0"), True)
check('update: 위험한 링크는 버림', run("ED_LINK.link"), '')
check('update: 긴 이름은 80자로 자름', run("ED_LONG.name.length"), 80)
check('update: 병합에서 수정본이 이김', run("ED_MERGE.shopping[0].name"), '우유 2L')
check('update: 수정 후에도 공유/내보내기 호환', run("""
(function(){
  var back = CoupleBoardCore.decodeShare(CoupleBoardCore.encodeShare(ED1));
  var imp = CoupleBoardCore.importObject(CoupleBoardCore.exportObject(ED1));
  return back.shopping[0].name === '우유 2L' && imp.shopping[0].memo === '저지방';
})()
"""), True)

# ================= v1.7.1: 지도 링크 입력 제거 후 데이터 호환 =================
ctx.eval("""
var LK0 = CoupleBoardCore.normalizeBoard({
  plans: [
    { id:'lp1', title:'예전 계획', when:'2026-12-01', memo:'', link:'https://map.naver.com/p/entry/place/12345', done:false, createdAt:1, updatedAt:2 },
    { id:'lp2', title:'장소 계획', when:'', memo:'', place:{ name:'카페', address:'서울', lat:37.5, lng:127, url:'' }, done:false, createdAt:1, updatedAt:2 }
  ]
});
/* 새 UI의 수정 저장처럼 patch에 link를 넣지 않는다 */
var LK_OLD = (function(){ var l = CoupleBoardCore.updateItem(LK0, 'plans', 'lp1', { title:'예전 계획(수정)', when:'2026-12-01', memo:'', place:null }, 3000).plans; for (var i=0;i<l.length;i++) if (l[i].id==='lp1') return l[i]; return null; })();
var LK_PLACE = (function(){ var l = CoupleBoardCore.updateItem(LK0, 'plans', 'lp2', { title:'장소 계획', when:'', memo:'', place:{ name:'카페', lat:37.5, lng:127 } }, 3000).plans; for (var i=0;i<l.length;i++) if (l[i].id==='lp2') return l[i]; return null; })();
var LK_PLACELINK = CoupleBoardCore.placeLink(LK_PLACE.place);
var LK_KEYS = Object.keys(CoupleBoardCore.normalizeBoard({ plans:[{ id:'z', title:'t', when:'', memo:'', done:false }] }).plans[0]).join(',');
""")
check('v1.7.1: 링크를 건드리지 않는 수정은 예전 링크 유지', run("LK_OLD.link"), 'https://map.naver.com/p/entry/place/12345')
check('v1.7.1: 예전 링크 데이터도 그대로 읽음', run("LK0.plans[0].link"), 'https://map.naver.com/p/entry/place/12345')
check('v1.7.1: 새로 만드는 계획은 링크 빈 값', run("LK_PLACE.link"), '')
check('v1.7.1: 새 계획 데이터 키 모양 유지(link 포함)', run("LK_KEYS"), 'id,title,when,memo,link,done,createdAt,updatedAt')
check('v1.7.1: placeLink는 place.url 없으면 카카오맵 주소', run("LK_PLACELINK.indexOf('https://map.kakao.com/link/map/') === 0"), True)
check('v1.7.1: 링크 없는 계획도 merge/share 정상', run("""
(function(){
  var m = CoupleBoardCore.mergeBoards(LK0, CoupleBoardCore.normalizeBoard({ plans:[LK_PLACE] }));
  var back = CoupleBoardCore.decodeShare(CoupleBoardCore.encodeShare(m));
  return m.plans.length === 2 && back.plans.length === 2;
})()
"""), True)

# ================= v1.7: 필터·완료 접기·요약·배지 =================
ctx.eval("""
var T17 = '2026-11-28';
var D5 = CoupleBoardCore.addDaysKey(T17, 5);
var D100 = CoupleBoardCore.addDaysKey(T17, 100);
var V17 = CoupleBoardCore.normalizeBoard({
  shopping: [
    { id:'f1', name:'아무나', owner:'아무나', memo:'', done:false, createdAt:1, updatedAt:1 },
    { id:'f2', name:'내것', owner:'도리', memo:'', done:false, createdAt:2, updatedAt:2 },
    { id:'f3', name:'상대', owner:'모고도리', memo:'', done:false, createdAt:3, updatedAt:3 },
    { id:'f4', name:'끝', owner:'아무나', memo:'', done:true, createdAt:4, updatedAt:4 }
  ],
  plans: [
    { id:'g1', title:'지난', when:'2026-11-01', memo:'', link:'', done:false, createdAt:1, updatedAt:1 },
    { id:'g2', title:'가까운', when:'2026-11-29', memo:'', link:'', done:false, createdAt:2, updatedAt:2 },
    { id:'g3', title:'먼', when:'2027-03-01', memo:'', link:'', done:false, createdAt:3, updatedAt:3 },
    { id:'g4', title:'미정', when:'', memo:'', link:'', done:false, createdAt:4, updatedAt:4 },
    { id:'g5', title:'다녀옴', when:'2026-11-20', memo:'', link:'', done:true, createdAt:5, updatedAt:5 }
  ],
  anniversaries: [
    { id:'h1', title:'D-5', date:D5, yearly:false, createdAt:1, updatedAt:1 },
    { id:'h2', title:'D-100', date:D100, yearly:false, createdAt:2, updatedAt:2 },
    { id:'h3', title:'지난', date:'2026-01-01', yearly:false, createdAt:3, updatedAt:3 }
  ],
  notes: [
    { id:'i1', author:'모고도리', text:'내 것', createdAt:9000, updatedAt:9000 },
    { id:'i2', author:'도리', text:'상대 것', createdAt:8000, updatedAt:8000 }
  ]
});
var VF_OPEN_ALL = CoupleBoardCore.filterShopping(V17.shopping.filter(function(x){return !x.done;}), 'all', '도리').length;
var VF_MINE = CoupleBoardCore.filterShopping(V17.shopping.filter(function(x){return !x.done;}), 'mine', '도리').map(function(x){return x.id;}).join(',');
var VF_ANY = CoupleBoardCore.filterShopping(V17.shopping.filter(function(x){return !x.done;}), 'anyone', '도리').map(function(x){return x.id;}).join(',');
var VF_BAD = CoupleBoardCore.filterShopping([{id:'x',name:'x',owner:'아무나',done:false,deleted:true}], 'all', '도리').length;
var PF_TODO = CoupleBoardCore.filterPlans(V17.plans, 'todo').map(function(x){return x.title;}).join(',');
var PF_DONE = CoupleBoardCore.filterPlans(V17.plans, 'done').map(function(x){return x.title;}).join(',');
var UP = CoupleBoardCore.upcomingPlans(V17.plans, T17).map(function(x){return x.title;}).join(',');
var NP = CoupleBoardCore.nearestPlan(V17.plans, T17);
var NA = CoupleBoardCore.nearestAnniversary(V17.anniversaries, T17);
var A30 = CoupleBoardCore.anniversariesWithin(V17.anniversaries, T17, 30).length;
var UNREAD = CoupleBoardCore.unreadNotes(V17.notes, 1000, '모고도리').map(function(x){return x.id;}).join(',');
var UNREAD_SELF = CoupleBoardCore.unreadNotes(V17.notes, 1000, '도리').map(function(x){return x.id;}).join(',');
var TC = CoupleBoardCore.tabCounts(V17, T17, { user:'모고도리', notesSeenAt:1000 });
var TC_EMPTY = CoupleBoardCore.tabCounts(CoupleBoardCore.emptyBoard(), T17, { user:'모고도리', notesSeenAt:0 });
var SM = CoupleBoardCore.summary(V17, { today:T17 });
var SM_EMPTY = CoupleBoardCore.summary(CoupleBoardCore.emptyBoard(), { today:T17 });
""")
check('filter: 전체 = 완료 제외 전부', run("VF_OPEN_ALL"), 3)
check('filter: 내 담당', run("VF_MINE"), 'f2')
check('filter: 아무나', run("VF_ANY"), 'f1')
check('filter: 삭제 표시는 제외', run("VF_BAD"), 0)
check('filter: 계획 갈 곳', run("PF_TODO"), '지난,가까운,먼,미정')
check('filter: 계획 다녀온 곳', run("PF_DONE"), '다녀옴')
check('order: 다가오는 → 지난 → 날짜 미정', run("UP"), '가까운,먼,지난,미정')
check('nearest: 가장 가까운 계획', run("NP.title + '/' + NP.label"), '가까운/D-1')
check('nearest: 가장 가까운 기념일', run("NA.title + '/' + NA.label"), 'D-5/D-5')
check('nearest: 계획 없으면 null', run("CoupleBoardCore.nearestPlan([], T17)"), None)
check('ann: 30일 안 기념일 수', run("A30"), 1)
check('notes: 상대가 남긴 안 읽은 쪽지', run("UNREAD"), 'i2')
check('notes: 내가 쓴 쪽지는 빼고', run("UNREAD_SELF"), 'i1')
check('counts: 탭 배지 숫자', run("TC.shopping + '/' + TC.plans + '/' + TC.ann + '/' + TC.notes"), '3/4/1/1')
check('counts: 빈 보드는 모두 0', run("TC_EMPTY.shopping + TC_EMPTY.plans + TC_EMPTY.ann + TC_EMPTY.notes"), 0)
check('summary: 장보기 남은 수', run("SM.shopping"), 3)
check('summary: 계획 D-day', run("SM.plan.title + '/' + SM.plan.label"), '가까운/D-1')
check('summary: 기념일 D-day', run("SM.ann.title + '/' + SM.ann.label"), 'D-5/D-5')
check('summary: 빈 보드는 null', run("SM_EMPTY.shopping + '/' + (SM_EMPTY.plan === null) + '/' + (SM_EMPTY.ann === null)"), '0/true/true')

# --- v1.8.35 → v1.8.36: 상단 배지 순환용 목록(summaryLists, 날짜 미정 데이트 포함) ---
ctx.eval("""
var SL = CoupleBoardCore.summaryLists(V17, { today:T17 });
var SL_EMPTY = CoupleBoardCore.summaryLists(CoupleBoardCore.emptyBoard(), { today:T17 });
var SL_PAST = CoupleBoardCore.summaryLists({ plans:[{ id:'x1', title:'지난것', when:'2026-01-01', done:false, createdAt:1, updatedAt:1 }],
  anniversaries:[] }, { today:T17 });
var SL_UNDATED = CoupleBoardCore.summaryLists({ plans:[{ id:'x2', title:'미정것', when:'', done:false, createdAt:1, updatedAt:1 }],
  anniversaries:[] }, { today:T17 });
var SL_UNDATED2 = CoupleBoardCore.summaryLists({ plans:[
    { id:'y1', title:'먼저 담은 미정', when:'', done:false, createdAt:1, updatedAt:1 },
    { id:'y2', title:'나중에 담은 미정', when:'', done:false, createdAt:9, updatedAt:9 },
    { id:'y3', title:'끝난 미정', when:'', done:true, createdAt:5, updatedAt:5 }
  ], anniversaries:[] }, { today:T17 });
""")
check('summaryLists: 다가오는 데이트 D-day 순 → 날짜 미정',
      run("SL.plans.map(function(x){return x.title;}).join(',')"), '가까운,먼,미정')
check('summaryLists: 데이트 D-day 라벨', run("SL.plans[0].title + '/' + SL.plans[0].label"), '가까운/D-1')
check('summaryLists: 데이트 id·when도 보존',
      run("SL.plans[0].id + '/' + SL.plans[0].when"), 'g2/2026-11-29')
check('summaryLists: 날짜 미정 데이트는 날짜 미정 라벨',
      run("SL.plans[2].title + '/' + SL.plans[2].label + '/' + SL.plans[2].when + '/' + SL.plans[2].undated"),
      '미정/날짜 미정//true')
check('summaryLists: 날짜 미정은 days 없음(null)',
      run("SL.plans[2].days === null"), True)
check('summaryLists: 지난 날짜 계획은 여전히 빠짐', run("SL_PAST.plans.length"), 0)
check('summaryLists: 날짜 미정 계획만 있어도 순환 목록에 들어감', run("SL_UNDATED.plans.length"), 1)
check('summaryLists: 완료한 날짜 미정은 빠짐', run("SL_UNDATED2.plans.length"), 2)
check('summaryLists: 날짜 미정끼리는 새로 담은 것부터',
      run("SL_UNDATED2.plans.map(function(x){return x.title;}).join(',')"), '나중에 담은 미정,먼저 담은 미정')
check('summaryLists: 기념일 전체 D-day 순',
      run("SL.anns.map(function(x){return x.title;}).join(',')"), 'D-5,D-100,지난')
check('summaryLists: 지난 기념일도 뒤에 포함', run("SL.anns[2].label.indexOf('D+') === 0"), True)
check('summaryLists: 기념일 D-day 라벨', run("SL.anns[0].title + '/' + SL.anns[0].label"), 'D-5/D-5')
check('summaryLists: 장보기 남은 수 유지', run("SL.shopping"), 3)
check('summaryLists: 빈 보드는 빈 목록',
      run("SL_EMPTY.shopping + '/' + SL_EMPTY.plans.length + '/' + SL_EMPTY.anns.length"), '0/0/0')
check('summaryLists: 기존 summary는 그대로(한 건)',
      run("SM.plan.title + '/' + SM.ann.title"), '가까운/D-5')

# --- v1.8.36: 흐르는 글자 계획(sumMarqueePlan) ---
ctx.eval("""
var MP_FIT = CoupleBoardCore.sumMarqueePlan(84, 60, { move: 5000, hold: 1000 });
var MP_LONG = CoupleBoardCore.sumMarqueePlan(84, 240, { move: 5000, hold: 1000 });
var MP_ZERO = CoupleBoardCore.sumMarqueePlan(0, 240, { move: 5000, hold: 1000 });
var MP_EDGE = CoupleBoardCore.sumMarqueePlan(84, 85, { move: 5000, hold: 1000 });
""")
check('v1.8.87 marquee: 다 들어가는 짧은 글자도 흐른다', run("MP_FIT.scroll + '|' + MP_FIT.fit"), 'true|true')
check('v1.8.87 marquee: 짧은 글자는 빨리 들어와(약 60px/초) 오래 멈춤', run("[MP_FIT.enter + MP_FIT.out, MP_FIT.hold].join(',')"), '2400,3600')
check('marquee: 다 들어가면 다음 항목까지 이동+정지', run("MP_FIT.total"), 6000)
check('marquee: 넘치면 흐른다', run("MP_LONG.scroll"), True)
check('marquee: 들어오는 시간 = 이동×보이는 폭/전체 폭',
      run("MP_LONG.enter"), round(5000 * 84 / (84 + 240)))
check('marquee: 나가는 시간 = 이동×글자 폭/전체 폭',
      run("MP_LONG.out"), round(5000 * 240 / (84 + 240)))
check('marquee: 왼쪽 끝 정지 1초', run("MP_LONG.hold"), 1000)
check('marquee: 한 바퀴 약 6초(이동 5초 + 정지 1초)', run("MP_LONG.total"), 6000)
check('marquee: 들어오기 시작 거리 = 보이는 폭', run("MP_LONG.gap"), 84)
check('marquee: 폭을 못 재면 흐르지 않음', run("MP_ZERO.scroll"), False)
check('v1.8.87 marquee: 1px 차이는 짧은 글자처럼(빨리 들어와 오래 멈춤)', run("MP_EDGE.scroll + '|' + MP_EDGE.fit"), 'true|true')
check('marquee: 이동 시간 기본 5초·정지 1초', run("CoupleBoardCore.sumMarqueePlan(80, 400).total"), 6000)

# --- v1.8.10: datetime-local(초 없는 값) 해석 + 날짜 키 정규화 ---
# 사파리는 'YYYY-MM-DDTHH:mm'(초 없음)을 Date.parse가 실패할 수 있어 연·월·일·시·분을 직접 읽는다.
def local_iso(y, mo, d, h, mi, s=0):
    import datetime
    return datetime.datetime(y, mo, d, h, mi, s).astimezone().astimezone(datetime.timezone.utc).strftime('%Y-%m-%dT%H:%M:%S.000Z')
check('remind: datetime-local 초 없이도 저장',
      run("CoupleBoardCore.normRemindAt('2026-12-01T07:15')"), local_iso(2026, 12, 1, 7, 15))
check('remind: 초까지 있는 값',
      run("CoupleBoardCore.normRemindAt('2026-12-01T07:15:30')"), local_iso(2026, 12, 1, 7, 15, 30))
check('remind: 공백 구분도 읽음',
      run("CoupleBoardCore.normRemindAt('2026-12-01 07:15')"), local_iso(2026, 12, 1, 7, 15))
check('remind: 이미 UTC ISO면 그대로',
      run("CoupleBoardCore.normRemindAt('2026-12-01T07:15:00.000Z')"), '2026-12-01T07:15:00.000Z')
check('remind: 13월은 버림', run("CoupleBoardCore.normRemindAt('2026-13-01T10:00')"), '')
check('remind: 32일은 버림', run("CoupleBoardCore.normRemindAt('2026-12-32T10:00')"), '')
check('remind: 2000년 이전은 버림', run("CoupleBoardCore.normRemindAt('1999-12-01T10:00')"), '')
check('remind: parseLocalDateTime 자체',
      run("isFinite(CoupleBoardCore.parseLocalDateTime('2026-12-01T07:15'))"), True)
check('remind: parseLocalDateTime 13월은 NaN',
      run("isFinite(CoupleBoardCore.parseLocalDateTime('2026-13-01T07:15'))"), False)
check('date: when 앞뒤 공백 정규화',
      run("CoupleBoardCore.normalizeBoard({plans:[{id:'p1',title:'t',when:' 2026-12-09 '}]}).plans[0].when"), '2026-12-09')
check('date: anniversary 공백 정규화',
      run("CoupleBoardCore.normalizeBoard({anniversaries:[{id:'a1',title:'t',date:'2026-05-20 '}]}).anniversaries[0].date"), '2026-05-20')
check('date: 공백 낀 날짜도 미래로 정렬',
      run("CoupleBoardCore.upcomingPlans(CoupleBoardCore.normalizeBoard({plans:[{id:'p1',title:'t',when:' 2026-12-09 '}]}).plans, '2026-11-30').length"), 1)
check('date: 깨진 날짜는 빈 값',
      run("CoupleBoardCore.normalizeBoard({plans:[{id:'p1',title:'t',when:'2026-13-01'}]}).plans[0].when"), '')

# --- v1.8.11: 헤더 날짜·날씨 ---
check('header: 11월 30일 (월)', run("CoupleBoardCore.headerDateKo(new Date(2026, 10, 30, 9, 5))"), '11월 30일 (월)')
check('header: 1월 1일 (목)', run("CoupleBoardCore.headerDateKo(new Date(2026, 0, 1, 0, 0))"), '1월 1일 (목)')
check('header: 2027년 2월 7일 (일)', run("CoupleBoardCore.headerDateKo(new Date(2027, 1, 7))"), '2월 7일 (일)')
check('header: 잘못된 값이면 오늘',
      run("(function(){var s=CoupleBoardCore.headerDateKo('nope'); return /^\\d{1,2}월 \\d{1,2}일 \\([일월화수목금토]\\)$/.test(s);})()"), True)

check('weather: 0 맑음 ☀️', run("CoupleBoardCore.weatherEmoji(0)"), '☀️')
check('weather: 0 설명', run("CoupleBoardCore.weatherText(0)"), '맑음')
check('weather: 1 대체로 맑음 ⛅', run("CoupleBoardCore.weatherEmoji(1)"), '⛅')
check('weather: 2 구름 조금 ⛅', run("CoupleBoardCore.weatherEmoji(2)"), '⛅')
check('weather: 3 흐림 ☁️', run("CoupleBoardCore.weatherEmoji(3)"), '☁️')
check('weather: 45 안개 🌫️', run("CoupleBoardCore.weatherEmoji(45)"), '🌫️')
check('weather: 51 이슬비 🌦️', run("CoupleBoardCore.weatherEmoji(51)"), '🌦️')
check('weather: 61 비 🌧️', run("CoupleBoardCore.weatherEmoji(61)"), '🌧️')
check('weather: 71 눈 ❄️', run("CoupleBoardCore.weatherEmoji(71)"), '❄️')
check('weather: 80 소나기 🌦️', run("CoupleBoardCore.weatherEmoji(80)"), '🌦️')
check('weather: 95 천둥번개 ⛈️', run("CoupleBoardCore.weatherEmoji(95)"), '⛈️')
check('weather: 모르는 코드도 이모지', run("CoupleBoardCore.weatherEmoji(97)"), '⛈️')
check('weather: 빈 코드는 빈 값', run("CoupleBoardCore.weatherEmoji('')"), '')
check('weather: 61 설명', run("CoupleBoardCore.weatherText(61)"), '약한 비')
check('weather: 온도 반올림 8.6', run("CoupleBoardCore.fmtTemp(8.6)"), '9°C')
check('weather: 온도 반올림 -3.4', run("CoupleBoardCore.fmtTemp(-3.4)"), '-3°C')
check('weather: 온도 0', run("CoupleBoardCore.fmtTemp(0)"), '0°C')
check('weather: 온도 빈 값', run("CoupleBoardCore.fmtTemp(null)"), '')

# --- v1.8.11: 기기 OS로 사용자 고르기 ---
check('user: 아이폰 → 도리', run("CoupleBoardCore.detectDeviceUser('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)', 5)"), '도리')
check('user: 아이패드 → 도리', run("CoupleBoardCore.detectDeviceUser('Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)', 5)"), '도리')
check('user: 아이패드OS(Macintosh+터치) → 도리', run("CoupleBoardCore.detectDeviceUser('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 5)"), '도리')
check('user: 맥(터치 0) → 모고도리', run("CoupleBoardCore.detectDeviceUser('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 0)"), '모고도리')
check('user: 안드로이드 → 모고도리', run("CoupleBoardCore.detectDeviceUser('Mozilla/5.0 (Linux; Android 14; SM-S918N)', 5)"), '모고도리')
check('user: 삼성 인터넷 안드로이드 → 모고도리', run("CoupleBoardCore.detectDeviceUser('Mozilla/5.0 (Linux; Android 13; SM-G991N) AppleWebKit SAMSUNG S Browser', 5)"), '모고도리')
check('user: 빈 UA → 모고도리', run("CoupleBoardCore.detectDeviceUser('', 0)"), '모고도리')


# --- v1.8.12: 쪽지 읽음 시각(chatRead) ---
check('chatRead: 예전 데이터에는 없어도 빈 값',
      run("JSON.stringify(CoupleBoardCore.normalizeBoard({notes:[]}).chatRead)"), '{}')
check('chatRead: null 보드도 빈 값',
      run("JSON.stringify(CoupleBoardCore.normalizeBoard(null).chatRead)"), '{}')
check('chatRead: 값이 있으면 사용자별로 보존',
      run("JSON.stringify(CoupleBoardCore.normalizeBoard({chatRead:{'모고도리':100,'도리':200}}).chatRead)"),
      '{"모고도리":100,"도리":200}')
check('chatRead: 모르는 사용자·깨진 값은 버림',
      run("JSON.stringify(CoupleBoardCore.normalizeBoard({chatRead:{'모고도리':'x','도리':-5,'다른사람':300}}).chatRead)"),
      '{}')
check('chatRead: 소수는 내림',
      run("CoupleBoardCore.normalizeBoard({chatRead:{'도리':123.9}}).chatRead['도리']"), 123)
run("""
var CR_A = CoupleBoardCore.normalizeBoard({chatRead:{'모고도리':100,'도리':0}});
var CR_B = CoupleBoardCore.normalizeBoard({chatRead:{'모고도리':50,'도리':70}});
var CR_M1 = CoupleBoardCore.mergeBoards(CR_A, CR_B);
var CR_M2 = CoupleBoardCore.mergeBoards(CR_B, CR_A);
""")
check('chatRead 병합: 사용자별 더 늦은 값(모고도리)', run("CR_M1.chatRead['모고도리']"), 100)
check('chatRead 병합: 사용자별 더 늦은 값(도리)', run("CR_M1.chatRead['도리']"), 70)
check('chatRead 병합: 순서를 바꿔도 같음',
      run("CoupleBoardCore.boardFingerprint(CR_M1)===CoupleBoardCore.boardFingerprint(CR_M2)"), True)
check('chatRead 병합: 한쪽에 없으면 있는 쪽 유지',
      run("JSON.stringify(CoupleBoardCore.mergeBoards({chatRead:{'도리':9}},{}).chatRead)"), '{"도리":9}')
check('chatRead 병합: 오래된 기기가 새 읽음을 되돌리지 못함',
      run("CoupleBoardCore.mergeBoards({chatRead:{'도리':900}},{chatRead:{'도리':100}}).chatRead['도리']"), 900)
check('chatRead: 엉뚱한 값(문자열)은 되돌리지 않음',
      run("CoupleBoardCore.mergeBoards({chatRead:{'도리':900}},{chatRead:{'도리':'최신'}}).chatRead['도리']"), 900)
check('chatRead: chatRead만 달라도 바뀐 것으로 봄(동기화 감지)',
      run("CoupleBoardCore.boardFingerprint({chatRead:{'도리':1}}) !== CoupleBoardCore.boardFingerprint({chatRead:{'도리':2}})"), True)
check('chatRead: 읽음 시각 없으면 0', run("CoupleBoardCore.chatReadAt({},'도리')"), 0)
check('chatRead: 읽음 시각 읽기', run("CoupleBoardCore.chatReadAt({chatRead:{'도리':55}},'도리')"), 55)
check('chatRead: nextChatRead는 앞으로만', run("JSON.stringify(CoupleBoardCore.nextChatRead({'도리':50},'도리',10))"), '{"도리":50}')
check('chatRead: nextChatRead 새 시각', run("JSON.stringify(CoupleBoardCore.nextChatRead({'도리':50},'도리',80))"), '{"도리":80}')
check('chatRead: 최신 쪽지 시각(지운 것 제외)',
      run("CoupleBoardCore.latestNoteTs([{createdAt:5},{createdAt:99,deleted:true},{createdAt:7}])"), 7)
check('chatRead: 쪽지가 없으면 0', run("CoupleBoardCore.latestNoteTs([])"), 0)
check('chatRead: 읽은 뒤 쪽지는 안 읽음 아님', run("CoupleBoardCore.unreadBy({'도리':100},'도리',100)"), False)
check('chatRead: 더 나중 쪽지는 안 읽음', run("CoupleBoardCore.unreadBy({'도리':100},'도리',101)"), True)
check('chatRead: 읽음 시각이 없으면 안 읽음', run("CoupleBoardCore.unreadBy({},'도리',1)"), True)
check('chatRead: 백업 내보내기/가져오기에도 들어감',
      run("CoupleBoardCore.importObject(CoupleBoardCore.exportObject({chatRead:{'도리':321}})).chatRead['도리']"), 321)
check('chatRead: 공유 링크에도 그대로',
      run("CoupleBoardCore.decodeShare(CoupleBoardCore.encodeShare({chatRead:{'도리':77}})).chatRead['도리']"), 77)
check('chatRead: 쪽지 저장 형식은 그대로(새 키 없음)',
      run("(function(){var b=CoupleBoardCore.normalizeBoard({notes:[{id:'n1',author:'도리',text:'안녕',createdAt:5,updatedAt:5}]}); var k=Object.keys(b.notes[0]).sort().join(','); return k;})()"),
      'author,createdAt,id,text,updatedAt')

# --- v1.8.13: 쪽지 사진 여러 장(photos) · 예전 photo 한 장 호환 ---
PA = "data:image/jpeg;base64,AAAA"
PB = "data:image/webp;base64,BBBB"
PC = "data:image/png;base64,CCCC"

check('사진여러장: 예전 photo 한 장을 목록으로',
      run("JSON.stringify(CoupleBoardCore.notePhotos({photo:'%s'}))" % PA), json.dumps([PA], ensure_ascii=False, separators=(',', ':')))
check('사진여러장: photos 배열 그대로',
      run("JSON.stringify(CoupleBoardCore.notePhotos({photos:['%s','%s']}))" % (PA, PB)), json.dumps([PA, PB], ensure_ascii=False, separators=(',', ':')))
check('사진여러장: 빈 photos 배열이면 사진 없음(photo보다 우선)',
      run("CoupleBoardCore.notePhotos({photos:[], photo:'%s'}).length" % PA), 0)
check('사진여러장: 사진 없는 쪽지', run("CoupleBoardCore.notePhotos({text:'안녕'}).length"), 0)
check('사진여러장: null', run("CoupleBoardCore.notePhotos(null).length"), 0)
check('사진여러장: 위험한 값은 버림',
      run("CoupleBoardCore.notePhotos({photos:['javascript:alert(1)','https://evil.test/a.jpg','data:image/svg+xml;base64,PHN2Zz4=','%s']}).length" % PA), 1)
check('사진여러장: 최대 6장까지만',
      run("CoupleBoardCore.notePhotos({photos:[%s]}).length" % ','.join(["'"+PA+"'"]*8)), 6)
check('사진여러장: 상한 상수 6', run("CoupleBoardCore.NOTE_PHOTOS_MAX"), 6)
check('사진여러장: safePhotos 상한 초과 무시',
      run("CoupleBoardCore.safePhotos([%s]).length" % ','.join(["'"+PB+"'"]*7)), 6)

check('사진여러장: 정규화하면 첫 장은 photo에도 남음',
      run("(function(){var n=CoupleBoardCore.normalizeBoard({notes:[{id:'n1',author:'도리',text:'안녕',photos:['%s','%s'],createdAt:5,updatedAt:5}]}).notes[0]; return n.photo;})()" % (PA, PB)), PA)
check('사진여러장: 정규화 후 photos 목록',
      run("(function(){var n=CoupleBoardCore.normalizeBoard({notes:[{id:'n1',author:'도리',text:'안녕',photos:['%s','%s'],createdAt:5,updatedAt:5}]}).notes[0]; return JSON.stringify(n.photos);})()" % (PA, PB)),
      json.dumps([PA, PB], ensure_ascii=False, separators=(',', ':')))
check('사진여러장: 한 장이면 photos 키를 만들지 않음(예전 형식 그대로)',
      run("(function(){var n=CoupleBoardCore.normalizeBoard({notes:[{id:'n1',author:'도리',text:'안녕',photos:['%s'],createdAt:5,updatedAt:5}]}).notes[0]; return Object.keys(n).sort().join(',');})()" % PA),
      'author,createdAt,id,photo,text,updatedAt')
check('사진여러장: 예전 photo 쪽지는 그대로',
      run("(function(){var n=CoupleBoardCore.normalizeBoard({notes:[{id:'n1',author:'도리',text:'안녕',photo:'%s',createdAt:5,updatedAt:5}]}).notes[0]; return n.photo + '|' + (n.photos===undefined);})()" % PA),
      PA + '|true')

check('사진여러장: 수정으로 모두 빼면 photo·photos 모두 없음',
      run("(function(){var b=CoupleBoardCore.normalizeBoard({notes:[{id:'n1',author:'도리',text:'안녕',photos:['%s','%s'],createdAt:5,updatedAt:5}]}); var n=CoupleBoardCore.updateItem(b,'notes','n1',{photos:[],photo:''},9).notes[0]; return (n.photo===undefined) + '|' + (n.photos===undefined);})()" % (PA, PB)),
      'true|true')
check('사진여러장: 수정으로 한 장만 남기면 photos 키가 사라짐',
      run("(function(){var b=CoupleBoardCore.normalizeBoard({notes:[{id:'n1',author:'도리',text:'안녕',photos:['%s','%s'],createdAt:5,updatedAt:5}]}); var n=CoupleBoardCore.updateItem(b,'notes','n1',{photos:['%s'],photo:'%s'},9).notes[0]; return n.photo + '|' + (n.photos===undefined);})()" % (PA, PB, PB, PB)),
      PB + '|true')
check('사진여러장: 예전 쪽지에 사진을 더하면 목록이 기준',
      run("(function(){var b=CoupleBoardCore.normalizeBoard({notes:[{id:'n1',author:'도리',text:'안녕',photo:'%s',createdAt:5,updatedAt:5}]}); var n=CoupleBoardCore.updateItem(b,'notes','n1',{photos:['%s','%s'],photo:'%s'},9).notes[0]; return JSON.stringify(CoupleBoardCore.notePhotos(n));})()" % (PA, PA, PC, PA)),
      json.dumps([PA, PC], ensure_ascii=False, separators=(',', ':')))

run("""
var NOW = Date.now();
var LEG = {notes:[{id:'n1',author:'도리',text:'예전',photo:'%s',createdAt:NOW-1000,updatedAt:NOW-1000}]};
var MULTI = {notes:[{id:'n1',author:'도리',text:'여러장',photos:['%s','%s'],photo:'%s',createdAt:NOW-1000,updatedAt:NOW-500}]};
var MM = CoupleBoardCore.mergeBoards(LEG, MULTI);
var MD = CoupleBoardCore.mergeBoards({notes:[{id:'n1',author:'도리',text:'지움',photos:['%s','%s'],createdAt:NOW-1000,updatedAt:NOW,deleted:true}]}, MULTI);
""" % (PB, PA, PB, PA, PA, PB))
check('사진여러장: 병합은 새 쪽지의 여러 장을 살림',
      run("JSON.stringify(CoupleBoardCore.notePhotos(MM.notes[0]))"), json.dumps([PA, PB], ensure_ascii=False, separators=(',', ':')))
check('사진여러장: 지운 쪽지의 사진은 무덤에 남기지 않음',
      run("(function(){var n=MD.notes[0]; return (n.deleted===true) + '|' + (n.photo===undefined) + '|' + (n.photos===undefined);})()"),
      'true|true|true')
check('사진여러장: 백업 내보내기/가져오기에도 photos',
      run("JSON.stringify(CoupleBoardCore.notePhotos(CoupleBoardCore.importObject(CoupleBoardCore.exportObject({notes:[{id:'n1',author:'도리',text:'안녕',photos:['%s','%s'],createdAt:5,updatedAt:5}]})).notes[0]))" % (PA, PB)),
      json.dumps([PA, PB], ensure_ascii=False, separators=(',', ':')))
check('사진여러장: 공유 링크에도 photos',
      run("JSON.stringify(CoupleBoardCore.notePhotos(CoupleBoardCore.decodeShare(CoupleBoardCore.encodeShare({notes:[{id:'n1',author:'도리',text:'안녕',photos:['%s','%s'],createdAt:5,updatedAt:5}]})).notes[0]))" % (PA, PB)),
      json.dumps([PA, PB], ensure_ascii=False, separators=(',', ':')))
check('사진여러장: 할 일 사진은 예전처럼 한 장',
      run("(function(){var s=CoupleBoardCore.normalizeBoard({shopping:[{id:'s1',name:'우유',photo:'%s',createdAt:1,updatedAt:1}]}).shopping[0]; return s.photo + '|' + (s.photos===undefined);})()" % PA),
      PA + '|true')

# --- v1.8.14: 사진만 있는 쪽지(빈 글) ---
check('사진만쪽지: 정규화에서 살아남음',
      run("(function(){var n=CoupleBoardCore.normalizeBoard({notes:[{id:'p1',author:'모고도리',text:'',photos:['%s','%s'],createdAt:1,updatedAt:1}]}).notes[0]; return n ? (n.text === '') + '|' + CoupleBoardCore.notePhotos(n).length : 'dropped';})()" % (PA, PB)),
      'true|2')
check('사진만쪽지: 예전 photo 한 장짜리도 살아남음',
      run("(function(){var n=CoupleBoardCore.normalizeBoard({notes:[{id:'p2',author:'도리',text:'  ',photo:'%s',createdAt:1,updatedAt:1}]}).notes[0]; return n ? CoupleBoardCore.notePhotos(n).length : 'dropped';})()" % PA),
      1)
check('사진만쪽지: 글도 사진도 없으면은 버림',
      run("CoupleBoardCore.normalizeBoard({notes:[{id:'p3',author:'도리',text:'   ',createdAt:1,updatedAt:1}]}).notes.length"),
      0)
check('사진만쪽지: 수정으로 사진만 남겨도 반영',
      run("(function(){var b=CoupleBoardCore.normalizeBoard({notes:[{id:'p4',author:'도리',text:'처음',photos:['%s'],createdAt:1,updatedAt:1}]}); var out=CoupleBoardCore.updateItem(b,'notes','p4',{text:'',photos:['%s','%s']},9); return out.notes[0] ? (out.notes[0].text === '') + '|' + CoupleBoardCore.notePhotos(out.notes[0]).length : 'missing';})()" % (PA, PA, PB)),
      'true|2')
check('사진만쪽지: 병합도 빈 글을 유지',
      run("(function(){var m=CoupleBoardCore.mergeBoards({notes:[]},{notes:[{id:'p5',author:'도리',text:'',photos:['%s'],createdAt:1,updatedAt:1}]}); return m.notes.length ? CoupleBoardCore.notePhotos(m.notes[0]).length : 'dropped';})()" % PA),
      1)

# --- v1.8.19: 쪽지 이모지 반응 · 답장(인용) ---
check('반응: 허용 이모지 다섯', run("CoupleBoardCore.REACTIONS.join('')"), '❤️👍😂😮😢')
check('반응: 사용자별 맵 정규화',
      run("JSON.stringify(CoupleBoardCore.normReactions({'모고도리':{e:'❤️',t:100},'도리':{e:'😂',t:200}}))")
      , '{"모고도리":{"e":"❤️","t":100},"도리":{"e":"😂","t":200}}')
check('반응: 예전 문자열 형태도 읽음',
      run("JSON.stringify(CoupleBoardCore.normReactions({'도리':'👍'}))"),
      '{"도리":{"e":"👍","t":0}}')
check('반응: 모르는 이모지·없는 사용자는 버림',
      run("JSON.stringify(CoupleBoardCore.normReactions({'모고도리':{e:'🍕',t:5},'지나가는사람':{e:'❤️',t:5}}))"),
      '{}')
check('반응: 깨진 값은 빈 맵',
      run("JSON.stringify([CoupleBoardCore.normReactions(null),CoupleBoardCore.normReactions([1,2]),CoupleBoardCore.normReactions('x')])"),
      '[{},{},{}]')
check('반응: 예전 쪽지에는 키가 생기지 않음(하위 호환)',
      run("CoupleBoardCore.normalizeBoard({notes:[{id:'r0',author:'도리',text:'예전 쪽지',createdAt:1,updatedAt:1}]}).notes[0].reactions === undefined"),
      True)
check('반응: 쪽지에 담겨 저장·다시 읽기',
      run("(function(){var n=CoupleBoardCore.normalizeBoard({notes:[{id:'r1',author:'도리',text:'안녕',reactions:{'모고도리':{e:'❤️',t:9}},createdAt:1,updatedAt:1}]}).notes[0]; return CoupleBoardCore.reactionOf(n,'모고도리') + '|' + CoupleBoardCore.reactionOf(n,'도리');})()"),
      '❤️|')
check('반응: 취소(e 빈 값)는 시각과 함께 남음',
      run("JSON.stringify(CoupleBoardCore.normReactions({'도리':{e:'',t:77}}))"),
      '{"도리":{"e":"","t":77}}')
# 두 기기가 동시에 서로 다른 반응을 달아도 둘 다 남는다(항목 전체 최신 우선의 한계 보완)
run("""
var RA = CoupleBoardCore.normalizeBoard({notes:[{id:'r2',author:'도리',text:'같이 보자',createdAt:1000,updatedAt:2000,reactions:{'모고도리':{e:'❤️',t:2000}}}]});
var RB = CoupleBoardCore.normalizeBoard({notes:[{id:'r2',author:'도리',text:'같이 보자',createdAt:1000,updatedAt:3000,reactions:{'도리':{e:'😂',t:3000}}}]});
var RM = CoupleBoardCore.mergeBoards(RA, RB);
var RM2 = CoupleBoardCore.mergeBoards(RB, RA);
""")
check('반응 병합: 두 사람 반응이 모두 남음',
      run("JSON.stringify(CoupleBoardCore.reactionSummary(RM.notes[0],'모고도리'))"),
      '[{"e":"❤️","n":1,"mine":true},{"e":"😂","n":1,"mine":false}]')
check('반응 병합: 순서를 바꿔도 같은 결과',
      run("CoupleBoardCore.boardFingerprint(RM) === CoupleBoardCore.boardFingerprint(RM2)"),
      True)
run("""
var RC = CoupleBoardCore.mergeBoards(
  CoupleBoardCore.normalizeBoard({notes:[{id:'r3',author:'도리',text:'취소했어',createdAt:1,updatedAt:50,reactions:{'모고도리':{e:'',t:50}}}]}),
  CoupleBoardCore.normalizeBoard({notes:[{id:'r3',author:'도리',text:'취소했어',createdAt:1,updatedAt:20,reactions:{'모고도리':{e:'❤️',t:20}}}]}));
var RD = CoupleBoardCore.mergeBoards(
  CoupleBoardCore.normalizeBoard({notes:[{id:'r4',author:'도리',text:'바꿈',createdAt:1,updatedAt:50,reactions:{'도리':{e:'😢',t:50}}}]}),
  CoupleBoardCore.normalizeBoard({notes:[{id:'r4',author:'도리',text:'바꿈',createdAt:1,updatedAt:20,reactions:{'도리':{e:'😮',t:20}}}]}));
var RE = CoupleBoardCore.normalizeBoard({notes:[{id:'r5',author:'도리',text:'같은 시각',createdAt:1,updatedAt:60,reactions:{'도리':{e:'',t:60}}}]});
var RF = CoupleBoardCore.mergeBoards(RE, CoupleBoardCore.normalizeBoard({notes:[{id:'r5',author:'도리',text:'같은 시각',createdAt:1,updatedAt:60,reactions:{'도리':{e:'👍',t:60}}}]}));
""")
check('반응 병합: 늦은 취소가 오래된 반응을 되살리지 않음',
      run("CoupleBoardCore.reactionOf(RC.notes[0],'모고도리') + '|' + JSON.stringify(CoupleBoardCore.reactionSummary(RC.notes[0],'도리'))"),
      '|[]')
check('반응 병합: 다른 이모지로 바꾸면 늦은 쪽이 이김',
      run("CoupleBoardCore.reactionOf(RD.notes[0],'도리')"), '😢')
check('반응 병합: 같은 시각이면 취소 우선',
      run("CoupleBoardCore.reactionOf(RF.notes[0],'도리')"), '')
check('반응: 같은 이모지 다시 누르면 취소',
      run("CoupleBoardCore.reactionOf({reactions:CoupleBoardCore.nextReactions({'도리':{e:'❤️',t:5}},'도리','❤️',9)},'도리') + '|' + JSON.stringify(CoupleBoardCore.nextReactions({'도리':{e:'❤️',t:5}},'도리','❤️',9))")
      , '|{"도리":{"e":"","t":9}}')
check('반응: 다른 이모지로 바꾸고 상대 반응은 그대로',
      run("(function(){var n=CoupleBoardCore.nextReactions({'모고도리':{e:'❤️',t:5},'도리':{e:'😂',t:6}},'도리','👍',9); return JSON.stringify(n);})()"),
      '{"모고도리":{"e":"❤️","t":5},"도리":{"e":"👍","t":9}}')
check('반응: 내 것 숫자·개수·내 반응 표시',
      run("JSON.stringify(CoupleBoardCore.reactionSummary({reactions:{'모고도리':{e:'👍',t:1},'도리':{e:'👍',t:2}}},'모고도리'))"),
      '[{"e":"👍","n":2,"mine":true}]')
check('반응: 취소한 사람은 개수에서 빠짐',
      run("JSON.stringify(CoupleBoardCore.reactionSummary({reactions:{'모고도리':{e:'👍',t:1},'도리':{e:'',t:2}}},'도리'))"),
      '[{"e":"👍","n":1,"mine":false}]')
check('반응: updateItem으로 달아도 유지',
      run("(function(){var b=CoupleBoardCore.normalizeBoard({notes:[{id:'r6',author:'도리',text:'반응',createdAt:1,updatedAt:1}]}); var o=CoupleBoardCore.updateItem(b,'notes','r6',{reactions:CoupleBoardCore.nextReactions(null,'모고도리','😂',8)},8); return CoupleBoardCore.reactionOf(o.notes[0],'모고도리');})()"),
      '😂')
# 답장(인용) 스냅샷
check('답장: 스냅샷은 글·사진 장수만 담음',
      run("JSON.stringify(CoupleBoardCore.replySnapshot({id:'n7',author:'도리',text:'  같이   보자 ',photos:['%s','%s']}))" % (PA, PB)),
      '{"id":"n7","author":"도리","text":"같이 보자","photoCount":2}')
check('답장: 사진만 있던 쪽지도 답장 가능',
      run("JSON.stringify(CoupleBoardCore.replySnapshot({id:'n8',author:'모고도리',text:'',photos:['%s']}))" % PA),
      '{"id":"n8","author":"모고도리","text":"","photoCount":1}')
check('답장: 글이 120자로 잘림',
      run("CoupleBoardCore.normReplyTo({id:'n9',author:'도리',text:new Array(200).join('가'),photoCount:0}).text.length"),
      120)
check('답장: 사진 장수는 6장 상한',
      run("CoupleBoardCore.normReplyTo({id:'n10',author:'도리',text:'',photoCount:99}).photoCount"),
      6)
check('답장: id가 없거나 내용이 없으면 버림',
      run("JSON.stringify([CoupleBoardCore.normReplyTo({author:'도리',text:'x'}),CoupleBoardCore.normReplyTo({id:'n',text:'   ',photoCount:0}),CoupleBoardCore.normReplyTo(null)])"),
      '[null,null,null]')
check('답장: 예전 쪽지에는 키 없음(하위 호환)',
      run("CoupleBoardCore.normalizeBoard({notes:[{id:'n11',author:'도리',text:'예전',createdAt:1,updatedAt:1}]}).notes[0].replyTo === undefined"),
      True)
run("""
var RP = CoupleBoardCore.normalizeBoard({notes:[{id:'n12',author:'모고도리',text:'답장이야',replyTo:{id:'n7',author:'도리',text:'같이 보자',photoCount:2},createdAt:10,updatedAt:10}]});
var RPM = CoupleBoardCore.mergeBoards({notes:[{id:'n12',author:'모고도리',text:'답장이야',createdAt:10,updatedAt:10}]}, RP);
""")
check('답장: 정규화에서 스냅샷 유지',
      run("JSON.stringify(RP.notes[0].replyTo)"),
      '{"id":"n7","author":"도리","text":"같이 보자","photoCount":2}')
check('답장: 병합해도 인용이 남음(원본이 지워져도 맥락)',
      run("RPM.notes[0].replyTo && RPM.notes[0].replyTo.id + '|' + RPM.notes[0].replyTo.photoCount"),
      'n7|2')
check('답장: 내보내기/가져오기에도 유지',
      run("(function(){var b=CoupleBoardCore.importObject(CoupleBoardCore.exportObject(RP)); return b.notes[0].replyTo.text;})()"),
      '같이 보자')
check('답장: 공유 링크에도 유지',
      run("(function(){var b=CoupleBoardCore.decodeShare(CoupleBoardCore.encodeShare(RP)); return b.notes[0].replyTo.author;})()"),
      '도리')
check('반응·답장: 지문은 같은 보드면 같음',
      run("CoupleBoardCore.boardFingerprint(RP) === CoupleBoardCore.boardFingerprint(CoupleBoardCore.normalizeBoard(JSON.parse(JSON.stringify(RP))))"),
      True)

# --- v1.8.22: 반복 할 일(매일·매주·매달) ---
check('반복: 없거나 잘못된 값은 null',
      run("JSON.stringify([CoupleBoardCore.normRepeat(null), CoupleBoardCore.normRepeat({}), "
          "CoupleBoardCore.normRepeat({freq:'yearly'}), CoupleBoardCore.normRepeat('daily'), "
          "CoupleBoardCore.normRepeat({freq:'monthly',day:0}), CoupleBoardCore.normRepeat({freq:'monthly',day:32})])"),
      '[null,null,null,null,null,null]')
check('반복: 매일', run("JSON.stringify(CoupleBoardCore.normRepeat({freq:'daily'}))"), '{"freq":"daily"}')
check('반복: 매주 요일 정리(중복·범위·정렬)',
      run("JSON.stringify(CoupleBoardCore.normRepeat({freq:'weekly',days:[6,3,3,9,-1,'2']}))"),
      '{"freq":"weekly","days":[2,3,6]}')
check('반복: 매주 요일이 비면 기준일 요일(수)',
      run("JSON.stringify(CoupleBoardCore.normRepeat({freq:'weekly',days:[]},'2026-12-02'))"),
      '{"freq":"weekly","days":[3]}')
check('반복: 매달 날짜', run("JSON.stringify(CoupleBoardCore.normRepeat({freq:'monthly',day:'15'}))"),
      '{"freq":"monthly","day":15}')

check('반복 배지: 매일', run("CoupleBoardCore.formatRepeatLabel({freq:'daily'})"), '매일')
check('반복 배지: 매주 수·토', run("CoupleBoardCore.formatRepeatLabel({freq:'weekly',days:[6,3]})"), '매주 수·토')
check('반복 배지: 매달 15일', run("CoupleBoardCore.formatRepeatLabel({freq:'monthly',day:15})"), '매달 15일')
check('반복 배지: 요일 7개는 매일', run("CoupleBoardCore.formatRepeatLabel({freq:'weekly',days:[0,1,2,3,4,5,6]})"), '매일')
check('반복 배지: 반복 없으면 빈 글자', run("CoupleBoardCore.formatRepeatLabel(null)"), '')

# 다음 회차 날짜
check('다음 회차: 매일 → 다음 날', run("CoupleBoardCore.nextRepeatDate({freq:'daily'},'2026-12-01')"), '2026-12-02')
check('다음 회차: 매일 → 월말 넘김', run("CoupleBoardCore.nextRepeatDate({freq:'daily'},'2026-12-31')"), '2027-01-01')
check('다음 회차: 매주 수·토, 화요일 완료 → 수요일',
      run("CoupleBoardCore.nextRepeatDate({freq:'weekly',days:[3,6]},'2026-12-01')"), '2026-12-02')
check('다음 회차: 매주 수·토, 수요일 완료 → 토요일',
      run("CoupleBoardCore.nextRepeatDate({freq:'weekly',days:[3,6]},'2026-12-02')"), '2026-12-05')
check('다음 회차: 매주 수, 토요일 완료 → 다음 주 수요일',
      run("CoupleBoardCore.nextRepeatDate({freq:'weekly',days:[3]},'2026-12-05')"), '2026-12-09')
check('다음 회차: 매주 일, 토요일 완료 → 다음 날(일)',
      run("CoupleBoardCore.nextRepeatDate({freq:'weekly',days:[0]},'2026-12-05')"), '2026-12-06')
check('다음 회차: 매달 15일, 12월 1일 → 이번 달 15일',
      run("CoupleBoardCore.nextRepeatDate({freq:'monthly',day:15},'2026-12-01')"), '2026-12-15')
check('다음 회차: 매달 15일, 12월 20일 → 다음 달 15일',
      run("CoupleBoardCore.nextRepeatDate({freq:'monthly',day:15},'2026-12-20')"), '2027-01-15')
check('다음 회차: 매달 31일, 1월 31일 → 2월 말일(28일) 보정',
      run("CoupleBoardCore.nextRepeatDate({freq:'monthly',day:31},'2026-01-31')"), '2026-02-28')
check('다음 회차: 매달 31일, 2월 28일 → 3월 31일',
      run("CoupleBoardCore.nextRepeatDate({freq:'monthly',day:31},'2026-02-28')"), '2026-03-31')
check('다음 회차: 매달 30일, 1월 30일 → 다음 달 말일(2월 28일)',
      run("CoupleBoardCore.nextRepeatDate({freq:'monthly',day:30},'2026-01-30')"), '2026-02-28')
check('다음 회차: 매달 15일, 2026년 12월 → 2027년 1월(해 넘김)',
      run("CoupleBoardCore.nextRepeatDate({freq:'monthly',day:15},'2027-01-01')"), '2027-01-15')
check('다음 회차: 잘못된 날짜면 빈 글자', run("CoupleBoardCore.nextRepeatDate({freq:'daily'},'2026-13-40')"), '')

# 다음 회차 항목 만들기
run("""
var RPHOTO = 'data:image/jpeg;base64,' + new Array(40).join('A');
var RPARENT = {
  id: 'p1', name: '쓰레기 버리기', owner: '도리', memo: '현관 앞', done: true,
  repeat: {freq: 'weekly', days: [3, 6]}, photo: RPHOTO,
  remindAt: '2026-12-02T00:00:00.000Z', remindTo: '모고도리',
  createdAt: Date.UTC(2026, 11, 1, 0, 0, 0), updatedAt: Date.UTC(2026, 11, 1, 0, 0, 0)
};
var RNOW = Date.UTC(2026, 11, 1, 3, 0, 0); // 2026-12-01 12:00 KST
var RC = CoupleBoardCore.spawnNextRepeatTodo(RPARENT, RNOW);
var RC2 = CoupleBoardCore.spawnNextRepeatTodo(RPARENT, RNOW);
var RC3 = CoupleBoardCore.spawnNextRepeatTodo(RPARENT, RNOW + 86400000);
""")
check('다음 회차: 반복 없으면 만들지 않음',
      run("CoupleBoardCore.spawnNextRepeatTodo({id:'q1',name:'우유',repeat:null}, RNOW)"), None)
check('다음 회차: 완료 풀린 새 항목', run("RC.done"), False)
check('다음 회차: 새 id(부모와 다름)', run("RC.id !== 'p1'"), True)
check('다음 회차: 이름·담당자·메모 유지', run("RC.name + '|' + RC.owner + '|' + RC.memo"), '쓰레기 버리기|도리|현관 앞')
check('다음 회차: 반복 규칙 유지', run("JSON.stringify(RC.repeat)"), '{"freq":"weekly","days":[3,6]}')
check('다음 회차: 사진 유지', run("RC.photo === RPHOTO"), True)
check('다음 회차: 만든 시각', run("RC.createdAt === RNOW && RC.updatedAt === RNOW"), True)
check('다음 회차: 알림 이월 시각이 다음 회차 날짜(12/2) 09:00 KST',
      run("RC.remindAt"), '2026-12-02T00:00:00.000Z')
check('다음 회차: 알림 받을 사람도 이월', run("RC.remindTo"), '모고도리')
check('다음 회차: 같은 부모·같은 날은 같은 id(중복 방지)', run("RC.id === RC2.id"), True)
check('다음 회차: 다음 날 완료하면 다른 id', run("RC.id !== RC3.id"), True)
check('다음 회차 id: 부모 id와 날짜로 결정',
      run("CoupleBoardCore.repeatChildId('p1','2026-12-02') === RC.id"), True)

check('다음 회차: 매달 31일 알림은 말일로 보정된 날에',
      run("""(function(){
        var it = CoupleBoardCore.spawnNextRepeatTodo({
          id:'m1', name:'월말 정리', repeat:{freq:'monthly', day:31}, done:true,
          remindAt:'2026-01-31T00:00:00.000Z'
        }, Date.UTC(2026, 0, 31, 3, 0, 0));
        var d = new Date(it.remindAt);
        return d.getMonth() + 1 + '/' + d.getDate() + ' ' + d.getHours() + ':' + d.getMinutes();
      })()"""),
      '2/28 9:0')
check('다음 회차 알림: 옮긴 시각이 지났으면 하루 미룸',
      run("""(function(){
        var t = CoupleBoardCore.nextRepeatRemindAt('2026-11-30T23:00:00.000Z', '2026-12-01', Date.UTC(2026, 11, 1, 4, 0, 0));
        var d = new Date(t);
        return d.getMonth() + 1 + '/' + d.getDate() + ' ' + d.getHours() + ':' + d.getMinutes();
      })()"""),
      '12/2 8:0')

# 저장 모양·하위 호환·병합
check('반복: 반복 없는 항목에는 repeat 키가 없음',
      run("Object.prototype.hasOwnProperty.call(CoupleBoardCore.normalizeBoard({shopping:[{id:'s1',name:'우유',createdAt:1,updatedAt:1}]}).shopping[0], 'repeat')"),
      False)
check('반복: 정규화에서 반복 유지',
      run("JSON.stringify(CoupleBoardCore.normalizeBoard({shopping:[{id:'s2',name:'분리수거',repeat:{freq:'weekly',days:[1,4]},createdAt:1,updatedAt:1}]}).shopping[0].repeat)"),
      '{"freq":"weekly","days":[1,4]}')
check('반복: 잘못된 반복은 버림',
      run("Object.prototype.hasOwnProperty.call(CoupleBoardCore.normalizeBoard({shopping:[{id:'s3',name:'x',repeat:{freq:'hourly'},createdAt:1,updatedAt:1}]}).shopping[0], 'repeat')"),
      False)
check('반복: repeatSpawned는 반복이 있을 때만',
      run("JSON.stringify([!!CoupleBoardCore.normalizeBoard({shopping:[{id:'s4',name:'x',repeat:{freq:'daily'},repeatSpawned:true,createdAt:1,updatedAt:1}]}).shopping[0].repeatSpawned, !!CoupleBoardCore.normalizeBoard({shopping:[{id:'s5',name:'x',repeatSpawned:true,createdAt:1,updatedAt:1}]}).shopping[0].repeatSpawned])"),
      '[true,false]')
check('반복: repeatSpawned는 true만 인정',
      run("!!CoupleBoardCore.normalizeBoard({shopping:[{id:'s6',name:'x',repeat:{freq:'daily'},repeatSpawned:'yes',createdAt:1,updatedAt:1}]}).shopping[0].repeatSpawned"),
      False)
run("""
var RB = CoupleBoardCore.normalizeBoard({shopping:[{id:'s7',name:'영양제',repeat:{freq:'daily'},createdAt:1,updatedAt:1}]});
var RB2 = CoupleBoardCore.normalizeBoard({shopping:[{id:'s7',name:'영양제',repeat:{freq:'daily'},repeatSpawned:true,done:true,createdAt:1,updatedAt:5}]});
var RBM = CoupleBoardCore.mergeBoards(RB, RB2);
""")
check('반복: 병합에서도 반복 유지', run("JSON.stringify(RBM.shopping[0].repeat)"), '{"freq":"daily"}')
check('반복: 병합은 늦은 쪽(완료·생성 표시)을 따름',
      run("RBM.shopping[0].done === true && RBM.shopping[0].repeatSpawned === true"), True)
check('반복: 내보내기/가져오기에도 유지',
      run("(function(){var b=CoupleBoardCore.importObject(CoupleBoardCore.exportObject(RB)); return JSON.stringify(b.shopping[0].repeat);})()"),
      '{"freq":"daily"}')
check('반복: 공유 링크에도 유지',
      run("(function(){var b=CoupleBoardCore.decodeShare(CoupleBoardCore.encodeShare(RB)); return CoupleBoardCore.formatRepeatLabel(b.shopping[0].repeat);})()"),
      '매일')
check('반복: 지운 항목은 사진은 버리되 반복은 기록에 남김',
      run("(function(){var b=CoupleBoardCore.normalizeBoard({shopping:[{id:'s8',name:'x',repeat:{freq:'daily'},photo:RPHOTO,deleted:true,createdAt:1,updatedAt:1}]}); return JSON.stringify([!!b.shopping[0].repeat, Object.prototype.hasOwnProperty.call(b.shopping[0],'photo')]);})()"),
      '[true,false]')

# ---- v1.8.24: 고화질 사진 정책 · 쪽지 검색 · 사진 모아보기 ----
print()
print('v1.8.24')
URL_OK = 'https://testproj.supabase.co/storage/v1/object/public/board-photos/aabbccdd11223344/photo-1.webp'
check('사진: 상한 상향(450KB 목표)', run('CoupleBoardCore.PHOTO_MAX_LEN >= 450000'), True)
check('사진: Storage 주소 허용', run("CoupleBoardCore.safePhoto(%s)" % json.dumps(URL_OK)), URL_OK)
check('사진: 다른 호스트 거부', run("CoupleBoardCore.safePhoto('https://evil.test/storage/v1/object/public/board-photos/a/b.webp')"), '')
check('사진: 다른 버킷 거부', run("CoupleBoardCore.safePhoto('https://testproj.supabase.co/storage/v1/object/public/other/a/b.webp')"), '')
check('사진: http 거부', run("CoupleBoardCore.safePhoto('http://testproj.supabase.co/storage/v1/object/public/board-photos/a/b.webp')"), '')
check('사진: 경로 조작 거부', run("CoupleBoardCore.safePhoto('https://testproj.supabase.co/storage/v1/object/public/board-photos/../x.webp')"), '')
check('사진: 허용 확장자만', run("CoupleBoardCore.safePhoto('https://testproj.supabase.co/storage/v1/object/public/board-photos/aa/bb.svg')"), '')
check('사진: isPhotoUrl', run("CoupleBoardCore.isPhotoUrl(%s) && !CoupleBoardCore.isPhotoUrl('https://x.test/a.webp')" % json.dumps(URL_OK)), True)
check('사진: isDataPhoto', run("CoupleBoardCore.isDataPhoto(%s) && !CoupleBoardCore.isDataPhoto(%s)" % (json.dumps('data:image/webp;base64,AAAA'), json.dumps(URL_OK))), True)
check('사진: 쪽지 사진 목록에 주소도 유지', run("JSON.stringify(CoupleBoardCore.notePhotos({photos:[%s]}))" % json.dumps(URL_OK)), json.dumps([URL_OK]))
check('사진: 정규화가 주소를 살림', run("JSON.stringify(CoupleBoardCore.normalizeBoard({notes:[{id:'u1',author:'도리',text:'',photos:[%s,%s],createdAt:1,updatedAt:1}]}).notes[0].photos)" % (json.dumps(URL_OK), json.dumps(URL_OK))), json.dumps([URL_OK, URL_OK], separators=(',', ':')))
check('사진: 지운 항목의 주소도 버림', run("(function(){var b=CoupleBoardCore.normalizeBoard({notes:[{id:'u2',author:'도리',text:'x',photo:%s,deleted:true,createdAt:1,updatedAt:1}]}); return Object.prototype.hasOwnProperty.call(b.notes[0],'photo');})()" % json.dumps(URL_OK)), False)

# 쪽지 검색
run("""
var SN = CoupleBoardCore.normalizeBoard({
  notes: [
    {id:'q1', author:'도리', text:'오늘 저녁 김치찌개 어때', createdAt:1, updatedAt:1},
    {id:'q2', author:'모고도리', text:'좋아 사랑해', createdAt:2, updatedAt:2},
    {id:'q3', author:'도리', text:'내일 보자', createdAt:3, updatedAt:3,
      replyTo:{id:'q1', author:'도리', text:'김치찌개 어때', photoCount:0}},
    {id:'q4', author:'도리', text:'지운 쪽지 김치찌개', deleted:true, createdAt:4, updatedAt:4}
  ]
}).notes;
""")
check('검색: 빈 검색어는 전체(지운 것 제외)', run("CoupleBoardCore.searchNotes(SN,'').length"), 3)
check('검색: 글자로 찾기', run("JSON.stringify(CoupleBoardCore.searchNotes(SN,'김치찌개').map(function(n){return n.id;}))"), '["q1","q3"]')
check('검색: 작성자로 찾기', run("JSON.stringify(CoupleBoardCore.searchNotes(SN,'모고도리').map(function(n){return n.id;}))"), '["q2"]')
check('검색: 답장 인용문으로 찾기', run("JSON.stringify(CoupleBoardCore.searchNotes(SN,'어때').map(function(n){return n.id;}))"), '["q1","q3"]')
check('검색: 대소문자 무시', run("CoupleBoardCore.searchNotes([{id:'e1',text:'Hello World',createdAt:1,updatedAt:1}],'hello').length"), 1)
check('검색: 앞뒤 공백 무시', run("CoupleBoardCore.searchNotes(SN,'  김치찌개  ').length"), 2)
check('검색: 순서 유지', run("JSON.stringify(CoupleBoardCore.searchNotes(SN,'').map(function(n){return n.id;}))"), '["q1","q2","q3"]')
check('검색: 맞는 것 없음', run("CoupleBoardCore.searchNotes(SN,'없는말').length"), 0)
check('검색: 지운 쪽지는 안 나옴', run("CoupleBoardCore.searchNotes(SN,'김치찌개').map(function(n){return n.id;}).indexOf('q4')"), -1)

# 사진 모아보기
run("""
var PB = CoupleBoardCore.normalizeBoard({
  shopping: [{id:'ps1', name:'장보기', photo:%s, createdAt:100, updatedAt:100}],
  plans: [{id:'pp1', title:'데이트', photo:%s, createdAt:300, updatedAt:300},
          {id:'pp2', title:'지운 데이트', photo:%s, deleted:true, createdAt:400, updatedAt:400}],
  notes: [{id:'pn1', author:'도리', text:'사진 둘', photos:[%s,%s], createdAt:200, updatedAt:200}]
});
var PE = CoupleBoardCore.photoEntries(PB);
""" % (json.dumps(URL_OK), json.dumps(URL_OK), json.dumps(URL_OK), json.dumps(URL_OK), json.dumps(URL_OK)))
check('갤러리: 사진 수', run("PE.length"), 4)
check('갤러리: 최신순', run("JSON.stringify(PE.map(function(e){return e.id;}))"), '["pp1","pn1","pn1","ps1"]')
check('갤러리: 쪽지 여러 장 순번', run("JSON.stringify(PE.filter(function(e){return e.id==='pn1';}).map(function(e){return e.index;}))"), '[0,1]')
check('갤러리: 출처 표시', run("JSON.stringify(PE.map(function(e){return e.from;}))"), '["plans","notes","notes","shopping"]')
check('갤러리: 지운 항목 제외', run("PE.filter(function(e){return e.id==='pp2';}).length"), 0)
check('갤러리: 빈 보드', run("CoupleBoardCore.photoEntries({}).length"), 0)


# ---- v1.8.29: 실시간으로 받은 쪽지 검증(safeNote) ----
run("var SN29 = CoupleBoardCore.safeNote;")
check('safeNote: 함수 있음', run("typeof SN29"), 'function')
check('safeNote: 정상 쪽지는 통과', run("JSON.stringify(SN29({id:'n1', author:'도리', text:'안녕', createdAt:1700000000000, updatedAt:1700000000001}).text)"), '"안녕"')
check('safeNote: 정상 쪽지 id 그대로', run("SN29({id:'n1', author:'도리', text:'안녕', createdAt:1, updatedAt:1}).id"), 'n1')
check('safeNote: updatedAt 그대로', run("SN29({id:'n1', author:'도리', text:'안녕', createdAt:1, updatedAt:7}).updatedAt"), 7)
check('safeNote: id 없으면 버림', run("SN29({author:'도리', text:'안녕', createdAt:1, updatedAt:1})"), None)
check('safeNote: createdAt 없으면 버림', run("SN29({id:'n1', author:'도리', text:'안녕', updatedAt:1})"), None)
check('safeNote: updatedAt 0이면 버림', run("SN29({id:'n1', author:'도리', text:'안녕', createdAt:1, updatedAt:0})"), None)
check('safeNote: createdAt이 문자열이면 버림', run("SN29({id:'n1', author:'도리', text:'안녕', createdAt:'x', updatedAt:1})"), None)
check('safeNote: 빈 글은 버림', run("SN29({id:'n1', author:'도리', text:'   ', createdAt:1, updatedAt:1})"), None)
check('safeNote: 글도 사진도 없으면 버림', run("SN29({id:'n1', author:'도리', createdAt:1, updatedAt:1})"), None)
check('safeNote: 쪽지가 아니면 null', run("SN29(null)"), None)
check('safeNote: 배열은 null', run("SN29([])"), None)
check('safeNote: 사진만 있는 쪽지도 통과', run("SN29({id:'n2', author:'도리', photo:%s, createdAt:1, updatedAt:1}).photo.length > 0" % json.dumps(URL_OK)), True)
check('safeNote: 지운 쪽지도 통과(삭제 동기화)', run("SN29({id:'n3', author:'도리', text:'', deleted:true, createdAt:1, updatedAt:2}).deleted"), True)
check('safeNote: 위험한 사진 주소는 빗김', run("SN29({id:'n4', author:'도리', text:'', photo:'javascript:alert(1)', createdAt:1, updatedAt:1})"), None)
check('safeNote: 모르는 작성자는 기본 사용자로', run("SN29({id:'n5', author:'아무개', text:'안녕', createdAt:1, updatedAt:1}).author"), '모고도리')
check('safeNote: 반응도 같이 정규화', run("JSON.stringify(SN29({id:'n6', author:'도리', text:'안녕', createdAt:1, updatedAt:1, reactions:{'도리':{e:'❤️',t:5}}}).reactions)"), '{"도리":{"e":"❤️","t":5}}')
check('safeNote: 40자 넘는 id는 잘라 비교', run("SN29({id:'12345678901234567890123456789012345678901234567890', author:'도리', text:'안녕', createdAt:1, updatedAt:1}).id.length"), 40)

# ---- v1.8.34: 역할별 앱 버전(versions) — 정규화·병합·지문 ----
run("var NV = CoupleBoardCore.normVersion, NVs = CoupleBoardCore.normVersions,"
    " MV = CoupleBoardCore.mergeVersions;")
check('버전: 정상 문자열 통과', run("NV('v1.8.34')"), 'v1.8.34')
check('버전: 앞뒤 공백 제거', run("NV('  v1.8.34  ')"), 'v1.8.34')
check('버전: v 없이도 통과', run("NV('1.8.34')"), '1.8.34')
check('버전: 문자열 아니면 빈 값', run("NV(1834)"), '')
check('버전: 이상한 글자 버림', run("NV('v1.8.34<script>')"), '')
check('버전: 20자 넘는 값은 자르고 검사', run("NV('v' + '1'.repeat(30))"), '')
check('버전: 빈 값', run("NV('')"), '')
check('버전들: 두 역할만 남김', run("JSON.stringify(NVs({'모고도리':'v1.8.34','도리':'v1.8.33','아무개':'v9.9.9'}))"),
      '{"모고도리":"v1.8.34","도리":"v1.8.33"}')
check('버전들: 깨진 값 버림', run("JSON.stringify(NVs({'모고도리':'v1.8.34','도리':null}))"), '{"모고도리":"v1.8.34"}')
check('버전들: 객체 아니면 빈 객체', run("JSON.stringify(NVs('v1.8.34'))"), '{}')
check('버전들: normalizeBoard가 보존', run("JSON.stringify(CoupleBoardCore.normalizeBoard({versions:{'모고도리':'v1.8.34x','도리':'v1.8.33'}}).versions)"),
      '{"도리":"v1.8.33"}')
check('버전들: normalizeBoard가 모르는 역할 버림', run("JSON.stringify(CoupleBoardCore.normalizeBoard({versions:{'아무개':'v1.8.34'}}).versions)"), '{}')
check('버전들: 빈 보드에도 versions', run("JSON.stringify(CoupleBoardCore.emptyBoard().versions)"), '{}')
check('버전들: 병합은 역할마다 더 높은 값', run("JSON.stringify(MV({'모고도리':'v1.8.34'},{'모고도리':'v1.8.33','도리':'v1.8.20'}))"),
      '{"모고도리":"v1.8.34","도리":"v1.8.20"}')
check('버전들: 병합 순서가 바뀌어도 같음', run("JSON.stringify(MV({'도리':'v1.8.20'},{'모고도리':'v1.8.34'})) === JSON.stringify(MV({'모고도리':'v1.8.34'},{'도리':'v1.8.20'}))"), True)
check('버전들: 병합은 낮은 값으로 되돌아가지 않음', run("MV({'모고도리':'v1.8.34'},{'모고도리':'v1.8.33'})['모고도리']"), 'v1.8.34')
check('버전들: 열 자리 비교(1.8.9 < 1.8.34)', run("MV({'모고도리':'v1.8.9'},{'모고도리':'v1.8.34'})['모고도리']"), 'v1.8.34')
check('버전들: mergeBoards가 versions를 합침',
      run("JSON.stringify(CoupleBoardCore.mergeBoards({versions:{'모고도리':'v1.8.34'}},{versions:{'도리':'v1.8.33'}}).versions)"),
      '{"모고도리":"v1.8.34","도리":"v1.8.33"}')
check('버전들: 지문은 versions를 보지 않음', run("CoupleBoardCore.boardFingerprint({versions:{'모고도리':'v1.8.34'}}) === CoupleBoardCore.boardFingerprint({versions:{'모고도리':'v1.8.33'}})"), True)
check('버전들: 지문은 빈 보드와 versions만 다른 보드도 같음', run("CoupleBoardCore.boardFingerprint({}) === CoupleBoardCore.boardFingerprint({versions:{'도리':'v1.8.33'}})"), True)
check('버전들: 지문은 다른 내용은 그대로 구분', run("CoupleBoardCore.boardFingerprint({shopping:[{id:'a',name:'우유',createdAt:1,updatedAt:1}]}) === CoupleBoardCore.boardFingerprint({})"), False)
check('버전: 점수 비교용(1.8.34 > 1.8.9)', run("CoupleBoardCore.versionScore('v1.8.34') > CoupleBoardCore.versionScore('v1.8.9')"), True)

# 탭 목록에 설정이 다섯 번째로 들어간다(v1.8.34: 설정 = 탭)
check('탭: 설정 주소 파싱', run("CoupleBoardCore.parseTabHash('#tab=settings')"), 'settings')
check('탭: ?tab=settings 파싱', run("CoupleBoardCore.parseTabQuery('?tab=settings')"), 'settings')
check('탭: 설정 주소 만들기', run("CoupleBoardCore.tabHash('settings')"), '#tab=settings')
check('탭: 처음 탭으로 설정도 열림', run("CoupleBoardCore.resolveInitialTab({hash:'#tab=settings'})"), 'settings')

# ---- v1.8.43: 음력 → 양력 (1900~2100 비트마스크 테이블) ----
check('음력: 2025 설날(음1/1)', run("CoupleBoardCore.lunarToSolar(2025,1,1,false)"), '2025-01-29')
check('음력: 2025 추석(음8/15)', run("CoupleBoardCore.lunarToSolar(2025,8,15,false)"), '2025-10-06')
check('음력: 2026 설날(음1/1)', run("CoupleBoardCore.lunarToSolar(2026,1,1,false)"), '2026-02-17')
check('음력: 2026 추석(음8/15)', run("CoupleBoardCore.lunarToSolar(2026,8,15,false)"), '2026-09-25')
check('음력: 2027 설날(음1/1)', run("CoupleBoardCore.lunarToSolar(2027,1,1,false)"), '2027-02-06')
check('음력: 1992 설날', run("CoupleBoardCore.lunarToSolar(1992,1,1,false)"), '1992-02-04')
check('음력: 1993 추석', run("CoupleBoardCore.lunarToSolar(1993,8,15,false)"), '1993-09-30')
check('음력: 1900 첫날', run("CoupleBoardCore.lunarToSolar(1900,1,1,false)"), '1900-01-31')
check('음력: 2100 첫날', run("CoupleBoardCore.lunarToSolar(2100,1,1,false)"), '2100-02-09')
check('음력: 2025 윤6월 1일', run("CoupleBoardCore.lunarToSolar(2025,6,1,true)"), '2025-07-25')
check('음력: 2025 6월 1일(평달)', run("CoupleBoardCore.lunarToSolar(2025,6,1,false)"), '2025-06-25')
check('음력: 윤달 없는 해는 평달로 폴백', run("CoupleBoardCore.lunarToSolar(2026,6,1,true)"), '2026-07-14')
check('음력: 2028 윤5월 1일', run("CoupleBoardCore.lunarToSolar(2028,5,1,true)"), '2028-06-23')
check('음력: 2028 5월 1일(평달)', run("CoupleBoardCore.lunarToSolar(2028,5,1,false)"), '2028-05-24')
check('음력: 윤달 번호 2025', run("CoupleBoardCore.lunarLeapMonth(2025)"), 6)
check('음력: 윤달 번호 2026(없음)', run("CoupleBoardCore.lunarLeapMonth(2026)"), 0)
check('음력: 2025 6월은 30일', run("CoupleBoardCore.lunarMonthDays(2025,6,false)"), 30)
check('음력: 2025 윤6월은 29일', run("CoupleBoardCore.lunarMonthDays(2025,6,true)"), 29)
check('음력: 한 해 날수(2025)', run("CoupleBoardCore.lunarYearDays(2025)"), 384)
check('음력: 표 범위 밖(1899)', run("CoupleBoardCore.lunarToSolar(1899,12,1,false)"), '')
check('음력: 표 범위 밖(2101)', run("CoupleBoardCore.lunarToSolar(2101,1,1,false)"), '')
check('음력: 13월은 없음', run("CoupleBoardCore.lunarToSolar(2026,13,1,false)"), '')
check('음력: 그 달에 없는 30일', run("CoupleBoardCore.lunarToSolar(2026,12,30,false)"), '')
check('음력: 0일은 없음', run("CoupleBoardCore.lunarToSolar(2026,1,0,false)"), '')

# ---- v1.8.43: 음력 기념일 D-day · 다음 양력 날짜 ----
check('음력 D-day: 올해 아직 안 지남', run("CoupleBoardCore.computeDday('2026-08-15', true, '2026-09-01', true, false).label"), 'D-24')
check('음력 D-day: 그해 양력 날짜', run("CoupleBoardCore.computeDday('2026-08-15', true, '2026-09-01', true, false).targetKey"), '2026-09-25')
check('음력 D-day: 당일', run("CoupleBoardCore.computeDday('2026-08-15', true, '2026-09-25', true, false).label"), 'D-DAY')
check('음력 D-day: 지났으면 내년 양력', run("CoupleBoardCore.computeDday('2026-08-15', true, '2026-12-02', true, false).targetKey"), '2027-09-15')
check('음력 D-day: 내년 표시', run("CoupleBoardCore.computeDday('2026-08-15', true, '2026-12-02', true, false).isNextYear"), True)
check('음력 D-day: 내년 D-day', run("CoupleBoardCore.computeDday('2026-08-15', true, '2026-12-02', true, false).label"), 'D-287')
check('음력 D-day: 반복 아님은 원년 기준 한 번', run("CoupleBoardCore.computeDday('1992-10-01', false, '2026-12-02', true, false).targetKey"), '1992-10-26')
check('음력 D-day: 반복 아님은 지난 날(D+)', run("CoupleBoardCore.computeDday('1992-10-01', false, '2026-12-02', true, false).label"), 'D+12455')
check('음력 D-day: 그 달에 그 날이 없으면 말일로', run("CoupleBoardCore.computeDday('2026-12-30', true, '2026-12-02', true, false).targetKey"), '2027-02-05')
check('음력 D-day: 윤달 없는 해에도 챙김', run("CoupleBoardCore.computeDday('2026-06-01', true, '2026-12-02', true, true).targetKey"), '2027-07-04')
check('음력 D-day: 양력은 그대로(회귀)', run("CoupleBoardCore.computeDday('2026-12-09', true, '2026-12-02').label"), 'D-7')
check('음력 D-day: 양력 2월29일 회귀', run("CoupleBoardCore.computeDday('2024-02-29', true, '2027-02-01').targetKey"), '2027-03-01')
check('음력: 다음 양력 날짜 함수', run("JSON.stringify(CoupleBoardCore.nextAnniversaryOccurrence({date:'2026-08-15',yearly:true,lunar:true},'2026-12-02'))"),
      '{"key":"2027-09-15","year":2027,"isNextYear":true}')
check('음력: 그 해 양력 날짜(anniversaryOccurrence)', run("CoupleBoardCore.anniversaryOccurrence({date:'2026-08-15',lunar:true},2026)"), '2026-09-25')
check('음력: 양력 항목은 그대로(anniversaryOccurrence)', run("CoupleBoardCore.anniversaryOccurrence({date:'2024-02-29'},2027)"), '2027-03-01')

# ---- v1.8.43: 정렬·상단 배지 ----
check('음력: 정렬은 양력으로 바꿔 비교',
      run("JSON.stringify(CoupleBoardCore.sortAnniversaries(["
          "{id:'a',title:'음력추석',date:'2026-08-15',yearly:true,lunar:true},"
          "{id:'b',title:'양력크리스마스',date:'2026-12-25',yearly:true}],'2026-12-02').map(function(x){return x.title;}))"),
      '["양력크리스마스","음력추석"]')
run("var SL43 = CoupleBoardCore.summaryLists({anniversaries:["
    "{id:'a',title:'결혼기념일',date:'2024-05-20',yearly:true},"
    "{id:'b',title:'할머니 생신',date:'1945-08-15',yearly:true,lunar:true}]},{today:'2026-12-02'});")
check('음력: 배지 순서(가까운 순)', run("JSON.stringify(SL43.anns.map(function(x){return x.title;}))"), '["결혼기념일","할머니 생신"]')
check('v1.8.84 음력: 배지에는 달 표시 없이 제목만', run("SL43.anns[1].title + '|' + SL43.anns[1].lunar"), '할머니 생신|true')
check('음력: 배지에 그해 양력 날짜', run("SL43.anns[1].solar"), '2027-09-15')
check('음력: 배지 D-day도 양력 기준', run("SL43.anns[1].label"), 'D-287')
check('음력: 배지에 lunar 표시', run("SL43.anns[1].lunar"), True)
check('음력: 양력 기념일 배지에는 달 없음', run("SL43.anns[0].title"), '결혼기념일')
check('음력: 탭 배지(30일 안)는 양력 날짜 기준', run("CoupleBoardCore.anniversariesWithin([{id:'z',title:'설날',date:'2026-01-01',yearly:true,lunar:true}],'2026-12-02',70).length"), 1)

# ---- v1.8.43: 스키마(하위 호환) ----
check('음력: lunar:true 저장', run("CoupleBoardCore.normalizeBoard({anniversaries:[{id:'a',title:'t',date:'2026-08-15',yearly:true,lunar:true}]}).anniversaries[0].lunar"), True)
check('음력: lunar만 있고 leap는 없음', run("Object.prototype.hasOwnProperty.call(CoupleBoardCore.normalizeBoard({anniversaries:[{id:'a',title:'t',date:'2026-08-15',yearly:true,lunar:true}]}).anniversaries[0],'leap')"), False)
check('음력: leap:true 저장', run("CoupleBoardCore.normalizeBoard({anniversaries:[{id:'a',title:'t',date:'2025-06-01',yearly:true,lunar:true,leap:true}]}).anniversaries[0].leap"), True)
check('음력: 양력이면 lunar 키 없음', run("Object.prototype.hasOwnProperty.call(CoupleBoardCore.normalizeBoard({anniversaries:[{id:'a',title:'t',date:'2026-01-01',yearly:true}]}).anniversaries[0],'lunar')"), False)
check('음력: lunar:false도 키를 만들지 않음', run("Object.prototype.hasOwnProperty.call(CoupleBoardCore.normalizeBoard({anniversaries:[{id:'a',title:'t',date:'2026-01-01',yearly:true,lunar:false,leap:true}]}).anniversaries[0],'lunar')"), False)
check('음력: lunar:false면 leap도 없음', run("Object.prototype.hasOwnProperty.call(CoupleBoardCore.normalizeBoard({anniversaries:[{id:'a',title:'t',date:'2026-01-01',yearly:true,lunar:false,leap:true}]}).anniversaries[0],'leap')"), False)
check('음력: 병합해도 lunar 유지',
      run("CoupleBoardCore.mergeBoards({anniversaries:[{id:'a',title:'t',date:'2026-08-15',yearly:true,lunar:true,createdAt:1,updatedAt:1}]},{}).anniversaries[0].lunar"), True)
check('음력: updateItem으로 양력 전환하면 키 제거',
      run("Object.prototype.hasOwnProperty.call(CoupleBoardCore.updateItem({anniversaries:[{id:'a',title:'t',date:'2026-08-15',yearly:true,lunar:true,createdAt:1,updatedAt:1}]},'anniversaries','a',{lunar:false},2).anniversaries[0],'lunar')"), False)

# ---- v1.8.43: 미리보기 ----
check('음력 미리보기: 올해', run("JSON.stringify(CoupleBoardCore.lunarPreview('2026-08-15',true,false,'2026-09-01'))"),
      '{"lunar":"8.15","solar":"2026-09-25","year":2026,"offset":0,"days":24}')
check('음력 미리보기: 지났으면 내년', run("JSON.stringify(CoupleBoardCore.lunarPreview('2026-08-15',true,false,'2026-12-02'))"),
      '{"lunar":"8.15","solar":"2027-09-15","year":2027,"offset":1,"days":287}')
check('음력 미리보기: 윤달 글자', run("CoupleBoardCore.lunarPreview('2025-06-01',true,true,'2025-01-01').lunar"), '윤6.1')
check('음력 미리보기: 반복 아님은 그 해', run("JSON.stringify(CoupleBoardCore.lunarPreview('1992-10-01',false,false,'2026-12-02'))"),
      '{"lunar":"10.1","solar":"1992-10-26","year":1992,"offset":-34,"days":-12455}')
check('음력 미리보기: 날짜가 비면 null', run("CoupleBoardCore.lunarPreview('',true,false,'2026-12-02')"), None)
check('음력: 화면 글자', run("CoupleBoardCore.lunarLabel('2025-06-01',true)"), '윤6.1')


# ---- v1.8.88: 반복 할 일 알림 기본 날짜 ----
# 2026-12-07(월) 10:00, 2026-12-11(금) 08:00·10:00 (한국 시각)
_MON = "new Date(2026,11,7,10,0).getTime()"
_FRI8 = "new Date(2026,11,11,8,0).getTime()"
_FRI10 = "new Date(2026,11,11,10,0).getTime()"
check('알림 기본: 월요일에 매주 금 → 이번 주 금 09:00', run("CoupleBoardCore.repeatRemindDefault({freq:'weekly',days:[5]},'',%s)" % _MON), '2026-12-11T09:00')
check('알림 기본: 금요일 8시 → 오늘 09:00', run("CoupleBoardCore.repeatRemindDefault({freq:'weekly',days:[5]},'',%s)" % _FRI8), '2026-12-11T09:00')
check('알림 기본: 금요일 10시 → 다음 주 금', run("CoupleBoardCore.repeatRemindDefault({freq:'weekly',days:[5]},'',%s)" % _FRI10), '2026-12-18T09:00')
check('알림 기본: 시각을 주면 그 시각으로(오늘 안 지났으면 오늘)', run("CoupleBoardCore.repeatRemindDefault({freq:'weekly',days:[5]},'21:30',%s)" % _FRI10), '2026-12-11T21:30')
check('알림 기본: 매주 화·금이면 더 가까운 화', run("CoupleBoardCore.repeatRemindDefault({freq:'weekly',days:[2,5]},'',%s)" % _MON), '2026-12-08T09:00')
check('알림 기본: 매달 15일 → 이번 달 15일', run("CoupleBoardCore.repeatRemindDefault({freq:'monthly',day:15},'',%s)" % _MON), '2026-12-15T09:00')
check('알림 기본: 매달 3일이 지났으면 다음 달', run("CoupleBoardCore.repeatRemindDefault({freq:'monthly',day:3},'',%s)" % _MON), '2027-01-03T09:00')
check('알림 기본: 매달 31일 → 2월은 말일', run("CoupleBoardCore.repeatRemindDefault({freq:'monthly',day:31},'',new Date(2027,1,3).getTime())"), '2027-02-28T09:00')
check('알림 기본: 매일 10시 → 내일 09:00', run("CoupleBoardCore.repeatRemindDefault({freq:'daily'},'',%s)" % _MON), '2026-12-08T09:00')
check('알림 기본: 반복 없으면 빈 값', run("CoupleBoardCore.repeatRemindDefault(null,'',%s)" % _MON), '')

# ---- v1.8.89: 담당 '둘 다' — 사람별 완료 ----
_B = "{ id: 'v1', name: '비타민', owner: '둘 다', createdAt: 1, updatedAt: %d, doneBy: %s }"
check("둘 다: 담당 목록에 있음", run("CoupleBoardCore.OWNERS.indexOf('둘 다') >= 0"), True)
check("둘 다: 한 사람만 끝내면 전체 미완료", run("CoupleBoardCore.normalizeBoard({ shopping: [" + _B % (10, "{ '모고도리': { d: true, t: 10 } }") + "] }).shopping[0].done"), False)
check("둘 다: 두 사람 다 끝내면 전체 완료", run("CoupleBoardCore.normalizeBoard({ shopping: [" + _B % (10, "{ '모고도리': { d: true, t: 10 }, '도리': { d: true, t: 11 } }") + "] }).shopping[0].done"), True)
check("둘 다: 동시에 따로 완료해도 병합하면 둘 다 남아 전체 완료",
      run("(function(){ var a = { shopping: [" + _B % (20, "{ '모고도리': { d: true, t: 20 } }") + "] }, b = { shopping: [" + _B % (21, "{ '도리': { d: true, t: 21 } }") + "] };"
          " var m = CoupleBoardCore.mergeBoards(a, b, 1000).shopping[0]; return m.done + '|' + m.doneBy['모고도리'].d + '|' + m.doneBy['도리'].d; })()"), 'true|true|true')
check("둘 다: 늦게 한 취소가 예전 완료를 이김(되살아나지 않음)",
      run("(function(){ var a = { shopping: [" + _B % (20, "{ '도리': { d: true, t: 20 } }") + "] }, b = { shopping: [" + _B % (30, "{ '도리': { d: false, t: 30 } }") + "] };"
          " return CoupleBoardCore.mergeBoards(b, a, 1000).shopping[0].doneBy['도리'].d; })()"), False)
check("둘 다: 다른 담당으로 바꾸면 사람별 기록은 버림",
      run("'doneBy' in CoupleBoardCore.normalizeBoard({ shopping: [{ id: 'v2', name: 'x', owner: '도리', doneBy: { '도리': { d: true, t: 5 } }, createdAt: 1, updatedAt: 1 }] }).shopping[0]"), False)
check("둘 다: doneFor는 사람 기준",
      run("(function(){ var it = CoupleBoardCore.normalizeBoard({ shopping: [" + _B % (10, "{ '모고도리': { d: true, t: 10 } }") + "] }).shopping[0];"
          " return CoupleBoardCore.doneFor(it, '모고도리') + '|' + CoupleBoardCore.doneFor(it, '도리'); })()"), 'true|false')
check("둘 다: 사람 기준 남은 개수",
      run("(function(){ var b = { shopping: [" + _B % (10, "{ '모고도리': { d: true, t: 10 } }") + "] };"
          " return CoupleBoardCore.tabCounts(b, '2026-12-04', { user: '모고도리' }).shopping + '|' + CoupleBoardCore.tabCounts(b, '2026-12-04', { user: '도리' }).shopping; })()"), '0|1')
check("둘 다: 예전 방식으로 완료된 항목을 한 사람이 취소하면 상대 완료는 남김",
      run("(function(){ var r = CoupleBoardCore.toggleDoneBy({ id: 'v3', owner: '둘 다', done: true, updatedAt: 50 }, '도리', 60);"
          " return r.done + '|' + r.doneBy['모고도리'].d + '|' + r.doneBy['도리'].d; })()"), 'false|true|false')
check("둘 다: 반복 다음 회차에는 사람별 기록을 넘기지 않음",
      run("(function(){ var c = CoupleBoardCore.spawnNextRepeatTodo({ id: 'v4', name: '비타민', owner: '둘 다', repeat: { freq: 'daily' }, done: true,"
          " doneBy: { '모고도리': { d: true, t: 5 }, '도리': { d: true, t: 6 } }, createdAt: 1, updatedAt: 6 }, Date.now());"
          " return c.owner + '|' + ('doneBy' in c) + '|' + c.done; })()"), '둘 다|false|false')

# ---- v1.8.91: 날씨 자세히 ----
_WX = """{ current: { time: '2026-12-04T15:15', temperature_2m: 3.2, weather_code: 0 },
  daily: { temperature_2m_max: [7.4], temperature_2m_min: [-2.2], precipitation_probability_max: [70] },
  hourly: { time: Array.from({ length: 48 }, function (_, i) { return '2026-12-0' + (4 + Math.floor(i / 24)) + 'T' + ('0' + (i % 24)).slice(-2) + ':00'; }),
    temperature_2m: Array.from({ length: 48 }, function (_, i) { return i / 4; }), weather_code: Array(48).fill(61), precipitation_probability: Array(48).fill(40) } }"""
check('날씨 자세히: 최고·최저·비 확률', run("(function(){ var w = CoupleBoardCore.weatherDetail(" + _WX + "); return [w.max, w.min, w.pop].join(','); })()"), '7.4,-2.2,70')
check('날씨 자세히: 지금 시각부터 12시간', run("(function(){ var w = CoupleBoardCore.weatherDetail(" + _WX + "); return w.hours.length + '|' + w.hours[0].h + '|' + w.hours[11].h; })()"), '12|15|2')
check('날씨 자세히: 한 줄 글자', run("CoupleBoardCore.weatherHeadline(CoupleBoardCore.weatherDetail(" + _WX + "))"), '↑7° ↓-2° · ☔ 70%')
check('날씨 자세히: 비 확률 30% 미만이면 ☔ 없음', run("CoupleBoardCore.weatherHeadline({ max: 5.6, min: 0.4, pop: 20 })"), '↑6° ↓0°')
check('날씨 자세히: 값이 없으면 빈 글자', run("CoupleBoardCore.weatherHeadline(CoupleBoardCore.weatherDetail({ current: { temperature_2m: 3 } }))"), '')
check('날씨 자세히: 이상한 값은 버림', run("(function(){ var w = CoupleBoardCore.weatherDetail({ daily: { temperature_2m_max: ['x'], temperature_2m_min: [999], precipitation_probability_max: [150] } }); return [w.max, w.min, w.pop].join(','); })()"), ',,')

# ---- v1.8.92: 할 일 묶음 · 기념일 날짜 줄 ----
_TD = """[{id:'a',name:'우유'},{id:'b',repeat:{freq:'weekly',days:[0,3]},remindAt:new Date(2026,11,6,20).toISOString()},
  {id:'c',remindAt:new Date(2026,11,4,9).toISOString()},{id:'d',remindAt:new Date(2026,11,5,18).toISOString()},
  {id:'e',repeat:{freq:'monthly',day:25}},{id:'f',repeat:{freq:'daily'}},{id:'g',name:'택배'}]"""
check('할 일 묶음: 지났어요·오늘·7일·언제든·나중에', run("(function(){ var g = CoupleBoardCore.groupTodos(" + _TD + ", '2026-12-05'); return ['over','today','soon','any','later'].map(function(k){ return k + '=' + g[k].map(function(x){ return x.id; }).join(''); }).join(' '); })()"), 'over=c today=fd soon=b any=ag later=e')
check('할 일 묶음: 알림 없는 반복은 오늘 포함 가까운 반복 날', run("CoupleBoardCore.todoDue({ repeat: { freq: 'weekly', days: [6] } }, '2026-12-05').key"), '2026-12-05')
check('할 일 묶음: 6일 뒤까지 다가오는 7일', run("CoupleBoardCore.todoGroup({ remindAt: new Date(2026,11,11,9).toISOString() }, '2026-12-05') + ',' + CoupleBoardCore.todoGroup({ remindAt: new Date(2026,11,12,9).toISOString() }, '2026-12-05')"), 'soon,later')
check('할 일 시각 글자: 내일', run("JSON.stringify(CoupleBoardCore.todoDueText({ remindAt: new Date(2026,11,6,20).toISOString() }, '2026-12-05'))"), '{"day":"내일 (일)","time":"20:00"}')
check('할 일 시각 글자: 어제·날짜·시각 없음', run("[CoupleBoardCore.todoDueText({ remindAt: new Date(2026,11,4,9).toISOString() }, '2026-12-05').day, CoupleBoardCore.todoDueText({ repeat: { freq: 'monthly', day: 25 } }, '2026-12-05').day + '|' + CoupleBoardCore.todoDueText({ repeat: { freq: 'monthly', day: 25 } }, '2026-12-05').time, String(CoupleBoardCore.todoDueText({ name: 'x' }, '2026-12-05'))].join(',')"), '어제,12/25 (금)|,null')
_AN = lambda o: run("(function(){ var r = CoupleBoardCore.annLine(" + o + ", '2026-12-05'); return [r.dday.label, r.date, r.nth, r.lunar, r.group].join('|'); })()")
check('기념일 줄: 생신은 몇 번째, 올해 요일', _AN("{ title: '어머니 생신', date: '1965-12-10', yearly: true }"), 'D-5|12월 10일 (목)|61번째||month')
check('기념일 줄: 결혼은 주년, 반년 넘게 남으면 해 표시', _AN("{ title: '결혼기념일', date: '2025-10-18', yearly: true }"), 'D-317|2027년 10월 18일 (월)|2주년||soon')
check('기념일 줄: 올해 처음이면 매년', _AN("{ title: '크리스마스', date: '2026-12-25', yearly: true }"), 'D-20|12월 25일 (금)|매년||month')
check('기념일 줄: 음력 생일(진짜 태어난 해)', _AN("{ title: '도리 생일', date: '1995-11-28', yearly: true, lunar: true }"), 'D-31|1월 5일 (화)|31번째|11.28|soon')
check('기념일 줄: 음력인데 올해로 넣었으면 매년', _AN("{ title: '할머니 생신', date: '2026-08-15', yearly: true, lunar: true }").split('|')[2], '매년')
check('기념일 줄: 한 번짜리', _AN("{ title: '제주', date: '2027-01-16' }"), 'D-42|1월 16일 (토)|한 번||soon')
check('기념일 줄: 지난 날은 past + 해', _AN("{ title: '만난 날', date: '2023-03-14' }"), 'D+1362|2023년 3월 14일 (화)|||past')

# ---- v1.8.93: 설정 상태 도움 함수 ----
for _m in ('TypeError: Failed to fetch', 'Load failed', 'NetworkError when attempting to fetch resource.'):
    check('동기화 오류 사람 말: ' + _m, run("CoupleBoardCore.friendlySyncError(" + json.dumps(_m) + ").indexOf('인터넷이나 서버에 연결하지 못했어요') === 0"), True)
check('동기화 오류 사람 말: 401은 키 확인', run("CoupleBoardCore.friendlySyncError('401 Invalid API key').indexOf('Anon 키') >= 0"), True)
check('동기화 오류 사람 말: 한국어는 그대로', run("CoupleBoardCore.friendlySyncError('서버 응답이 없어요 (시간 초과)')"), '서버 응답이 없어요 (시간 초과)')
check('지난 날 글자: 오늘·어제·N일 전·없음', run("(function(){ var n = new Date(2026, 11, 5, 9).getTime(); var C = CoupleBoardCore; return [C.daysAgoText(n - 3600000, n), C.daysAgoText(new Date(2026, 11, 4, 23).getTime(), n), C.daysAgoText(n - 23 * 86400000, n), C.daysAgoText(0, n)].join(','); })()"), '오늘,어제,23일 전,')

# ---- v1.8.94: 채팅 내 위치 보내기 ----
check('위치: 정리(이름·주소·정확도)', run("JSON.stringify(CoupleBoardCore.normNoteLoc({ lat: '37.5446', lng: 127.0559, name: '  성수동2가 근처 ', addr: '서울 성동구', acc: 18.4, x: 1 }))"), '{"lat":37.5446,"lng":127.0559,"name":"성수동2가 근처","addr":"서울 성동구","acc":18}')
check('위치: 좌표가 이상하면 버림', run("[CoupleBoardCore.normNoteLoc({ lat: 91, lng: 0 }), CoupleBoardCore.normNoteLoc({ lat: 'x', lng: 1 }), CoupleBoardCore.normNoteLoc(null)].join(',')"), ',,')
check('위치: 이름 없으면 보낸 위치', run("CoupleBoardCore.normNoteLoc({ lat: 1, lng: 2 }).name"), '보낸 위치')
check('위치: 예전 앱용 글', run("CoupleBoardCore.locNoteText({ lat: 37.5, lng: 127, name: '성수역 근처', addr: '서울 성동구 아차산로 100' })"), '📍 성수역 근처\n서울 성동구 아차산로 100\nhttps://map.kakao.com/link/map/' + '%EC%84%B1%EC%88%98%EC%97%AD%20%EA%B7%BC%EC%B2%98' + ',37.5,127')
check('위치: 길찾기 링크', run("CoupleBoardCore.locRouteLink({ lat: 37.5, lng: 127, name: 'A' })"), 'https://map.kakao.com/link/to/A,37.5,127')
check('위치: 주소 → 건물 이름 근처', run("JSON.stringify(CoupleBoardCore.locNameFromAddress([{ road_address: { address_name: '서울 성동구 성수이로 113', building_name: '제강빌딩' }, address: { address_name: '서울 성동구 성수동2가 289-10', region_3depth_name: '성수동2가' } }]))"), '{"name":"제강빌딩 근처","addr":"서울 성동구 성수이로 113"}')
check('위치: 주소 → 동 이름 근처', run("CoupleBoardCore.locNameFromAddress([{ road_address: null, address: { address_name: '서울 성동구 성수동2가 289-10', region_3depth_name: '성수동2가' } }]).name"), '성수동2가 근처')
check('위치: 결과 없으면 null', run("String(CoupleBoardCore.locNameFromAddress([]))"), 'null')
check('위치: 거리 글자', run("(function(){ var C = CoupleBoardCore; return [C.fmtDistance(20), C.fmtDistance(123), C.fmtDistance(1234), C.fmtDistance(12345), C.fmtDistance(NaN)].join(','); })()"), '바로 근처,약 120m,약 1.2km,약 12km,')
check('위치: 하버사인(위도 0.01도 ≈ 1.1km)', run("Math.round(CoupleBoardCore.distanceM({ lat: 37.5, lng: 127 }, { lat: 37.51, lng: 127 }))"), 1112)
check('위치: 보드 정리에서 loc 유지·불량은 제거', run("(function(){ var b = CoupleBoardCore.normalizeBoard({ notes: [{ id: 'a', author: '도리', text: 'x', loc: { lat: 1, lng: 2, name: 'n' } }, { id: 'b', author: '도리', text: 'y', loc: { lat: 'q' } }] }); return JSON.stringify(b.notes.map(function (n) { return n.loc || null; })); })()"), '[{"lat":1,"lng":2,"name":"n"},null]')

# ---- v1.9.0: 기념일 미리 알림 ----
check('기념일 알림: 기본값', run("JSON.stringify(CoupleBoardCore.annRemindOf({}))"), '{"days":[7,1,0],"hour":9,"to":"모두"}')
check('기념일 알림: 설정 정리(중복·범위·순서·사람)', run("JSON.stringify(CoupleBoardCore.normAnnRemind({ days: [0, 7, '1', 7, 99, -1, 2.5], hour: 25, to: '누구' }))"), '{"days":[7,1,0],"hour":9,"to":"모두"}')
check('기념일 알림: 빈 days는 끔으로 남음', run("JSON.stringify(CoupleBoardCore.annRemindOf({ remind: { days: [], hour: 20, to: '도리' } }))"), '{"days":[],"hour":20,"to":"도리"}')
check('기념일 알림: 양력 매년 20개, 오늘부터', run("(function(){ var d = CoupleBoardCore.annDates({ date: '2020-03-01', yearly: true }, '2026-12-05'); return d.length + '|' + d[0] + '|' + d[19]; })()"), '20|2027-03-01|2046-03-01')
check('기념일 알림: 오늘이 그날이면 오늘 포함', run("CoupleBoardCore.annDates({ date: '2020-12-05', yearly: true }, '2026-12-05')[0]"), '2026-12-05')
check('기념일 알림: 2월 29일은 평년 3월 1일', run("CoupleBoardCore.annDates({ date: '2020-02-29', yearly: true }, '2026-12-05').slice(0, 2).join(',')"), '2027-03-01,2028-02-29')
check('기념일 알림: 음력(지난해 음력이 올해 1월)', run("CoupleBoardCore.annDates({ date: '1995-11-28', yearly: true, lunar: true }, '2026-01-02').slice(0, 2).join(',')"), '2026-01-16,2027-01-05')
check('기념일 알림: 윤달', run("CoupleBoardCore.annDates({ date: '2023-02-15', yearly: true, lunar: true, leap: true }, '2026-12-05')[0]"), '2027-03-22')
check('기념일 알림: 한 번짜리는 그날 하나', run("CoupleBoardCore.annDates({ date: '2027-05-01' }, '2026-12-05').join(',')"), '2027-05-01')
check('기념일 알림: 목록 없으면 다시 적기', run("CoupleBoardCore.annDatesStale({ date: '2020-03-01', yearly: true }, '2026-12-05')"), True)
check('기념일 알림: 1년 넘게 남으면 그대로', run("CoupleBoardCore.annDatesStale({ date: '2020-03-01', yearly: true, annDates: ['2027-03-01', '2028-03-01'] }, '2026-12-05')"), False)
check('기념일 알림: 1년 안 남으면 다시 적기', run("CoupleBoardCore.annDatesStale({ date: '2020-03-01', yearly: true, annDates: ['2027-03-01'] }, '2026-12-05')"), True)
check('기념일 알림: 지운 항목은 안 적음', run("CoupleBoardCore.annDatesStale({ date: '2020-03-01', yearly: true, deleted: true }, '2026-12-05')"), False)
check('기념일 알림: 보드 정리에서 유지·불량 제거', run("JSON.stringify(CoupleBoardCore.normalizeBoard({ anniversaries: [{ id: 'a', title: 't', date: '2020-03-01', yearly: true, remind: { days: [1], hour: 8, to: '도리' }, annDates: ['2028-03-01', 'x', '2027-03-01'] }] }).anniversaries[0])").replace(r'"createdAt":', '|').split('|')[0], '{"id":"a","title":"t","date":"2020-03-01","yearly":true,"remind":{"days":[1],"hour":8,"to":"도리"},"annDates":["2027-03-01","2028-03-01"],')
_mg = "(function(){ var C = CoupleBoardCore; var A = { id: 'a', title: 't', date: '2020-03-01', yearly: true, createdAt: 1, updatedAt: 5 }; var B = JSON.parse(JSON.stringify(A)); B.annDates = ['2027-03-01']; var D = JSON.parse(JSON.stringify(A)); D.annDates = ['2027-03-01', '2028-03-01']; function m(x, y) { return JSON.stringify(C.mergeBoards({ anniversaries: [x] }, { anniversaries: [y] }).anniversaries[0].annDates || null); } return [m(A, B), m(B, A), m(B, D), m(D, B)].join(' '); })()"
check('기념일 알림: 같은 시각이면 날짜 목록이 있는(더 먼) 쪽으로 모임', run(_mg), '["2027-03-01"] ["2027-03-01"] ["2027-03-01","2028-03-01"] ["2027-03-01","2028-03-01"]')
check('기념일 알림: 날짜를 고친 쪽(더 새것)은 예전 목록을 받지 않음', run("(function(){ var C = CoupleBoardCore; var old = { id: 'a', title: 't', date: '2020-03-01', yearly: true, annDates: ['2027-03-01'], createdAt: 1, updatedAt: 5 }; var nw = { id: 'a', title: 't', date: '2020-04-01', yearly: true, createdAt: 1, updatedAt: 9 }; return JSON.stringify(C.mergeBoards({ anniversaries: [old] }, { anniversaries: [nw] }).anniversaries[0].annDates || null); })()"), 'null')

# ---- v1.9.1: 오늘의 질문 ----
check('오늘의 질문: 첫날은 #1, 첫 질문', run("(function(){ var q = CoupleBoardCore.dailyQuestion('2026-12-05', []); return q.no + '|' + q.id + '|' + (q.special || ''); })()"), '1|q0|')
check('오늘의 질문: 다음날은 다른 질문', run("CoupleBoardCore.dailyQuestion('2026-12-06', []).id !== 'q0'"), True)
check('오늘의 질문: 같은 날짜는 두 폰에서 같은 질문', run("CoupleBoardCore.dailyQuestion('2027-03-03', []).id === CoupleBoardCore.dailyQuestion('2027-03-03', []).id"), True)
check('오늘의 질문: 순서는 340개 모두 한 번씩', run("(function(){ var C = CoupleBoardCore; var o = C.qaOrder(); var u = {}; o.forEach(function (i) { u[i] = 1; }); return C.QA_LIST.length + '|' + o.length + '|' + Object.keys(u).length; })()"), '340|340|340')
check('오늘의 질문: 340일 동안 겹치지 않음', run("(function(){ var C = CoupleBoardCore; var seen = {}, n = 0, d = new Date(2026, 11, 5); for (var i = 0; i < 340; i++) { var k = d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); var q = C.dailyQuestion(k, []); if (!q.special) { if (seen[q.id]) n++; seen[q.id] = 1; } d.setDate(d.getDate() + 1); } return n; })()"), 0)
check('오늘의 질문: 새해 첫날 특별 질문', run("CoupleBoardCore.dailyQuestion('2027-01-01', []).id"), 's:ny1')
check('오늘의 질문: 설날·추석(음력)', run("CoupleBoardCore.dailyQuestion('2027-02-06', []).id + ',' + CoupleBoardCore.dailyQuestion('2027-09-15', []).id"), 's:seol2,s:chu2')
check('오늘의 질문: 생일 당일·결혼기념일 당일', run("(function(){ var C = CoupleBoardCore; var a = [{ id: 'b', title: '도리 생일', date: '1995-03-10', yearly: true }, { id: 'w', title: '결혼기념일', date: '2024-05-18', yearly: true }]; return C.dailyQuestion('2027-03-10', a).id + ',' + C.dailyQuestion('2027-05-18', a).id; })()"), 's:bd3,s:wed2')
check('오늘의 질문: 지운 기념일은 무시', run("CoupleBoardCore.dailyQuestion('2027-05-18', [{ id: 'w', title: '결혼기념일', date: '2024-05-18', yearly: true, deleted: true }]).special || ''"), '')
check('오늘의 질문: id로 글 찾기', run("CoupleBoardCore.qaQuestionText('q0') === CoupleBoardCore.QA_LIST[0][1] && !!CoupleBoardCore.qaQuestionText('s:ny1') && CoupleBoardCore.qaQuestionText('zz') === ''"), True)
check('오늘의 질문: 연속 일수(둘 다 답한 날만)', run("(function(){ var r = { '2026-12-03': { '도리': {}, '모고도리': {} }, '2026-12-04': { '도리': {}, '모고도리': {} }, '2026-12-05': { '도리': {} } }; return CoupleBoardCore.qaStreak(r, '2026-12-05') + ',' + CoupleBoardCore.qaStreak({}, '2026-12-05'); })()"), '2,0')
check('오늘의 질문: 답 정리(앞뒤 공백·500자)', run("CoupleBoardCore.normQaAnswer('  가  ') + '|' + CoupleBoardCore.normQaAnswer('x'.repeat(600)).length"), '가|500')
check('오늘의 질문: 종교 관련 낱말 없음', run("(function(){ var C = CoupleBoardCore; var t = C.QA_LIST.map(function (q) { return q[1]; }); Object.keys(C.QA_SPECIAL).forEach(function (k) { t.push(C.QA_SPECIAL[k]); }); var re = /크리스마스|성탄|석가|부처|교회|성당|절에|기도|하느님|하나님|신앙|종교|전생|천국|지옥/; return t.filter(function (x) { return re.test(x); }).join(' / '); })()"), '')

# ---- v1.9.4: 미니게임 겨루기 ----
_gr = "{ '2026-12-03': { '모고도리': { stack: { s: 5 } }, '도리': { stack: { s: 7 } } }, '2026-12-04': { '모고도리': { stack: { s: 9 }, jump: { s: 1 } }, '도리': { stack: { s: 2 }, jump: { s: 40 } } }, '2026-12-05': { '모고도리': { stack: { s: 3 } }, '도리': { stack: { s: 3 } } } }"
# v1.9.44: 탑 쌓기만 남김(옛 게임 점수 jump는 세지 않는다)
check('미니게임: 탑 쌓기 + 영어 한 문장(v1.9.45)', run("CoupleBoardCore.GAMES.map(function (g) { return g.id; }).join(',')"), 'stack,word')
check('미니게임: 옛 게임은 모르는 게임', run("[CoupleBoardCore.gameInfo('jump'), CoupleBoardCore.gameInfo('curl'), !!CoupleBoardCore.gameInfo('stack')].join(',')"), ',,true')
check('미니게임: 게임 id는 서버 규칙(영문 소문자 2~12자)', run("CoupleBoardCore.GAMES.every(function (g) { return /^[a-z]{2,12}$/.test(g.id); })"), True)
# v1.9.18: games.js 엔진 규칙(그림 없이 — 캔버스 null)
_g = quickjs.Context()
_g.eval((ROOT / 'games.js').read_text())
_grun = lambda js: _g.eval(js)
check('게임 엔진: 탑 쌓기 하나(v1.9.44)', _grun("DoryGames.ids.join(',')"), 'stack')
check('게임 엔진: 옛 게임은 만들지 않음', _grun("(function(){ try { DoryGames.create('jump', null, { manual: true }); return 'made'; } catch (e) { return 'err'; } })()"), 'err')
check('탑 쌓기: 탭하면 쌓이고 어긋나면 끝', _grun("(function(){ var g = DoryGames.create('stack', null, { manual: true, seed: 3 }); g.tap(); for (var i = 0; i < 40 && g.state() === 'play'; i++) { g.step(400); g.tap(); } return g.state() + ':' + (g.score() >= 1); })()"), 'over:true')
check('탑 쌓기: 꾹 누르기·끌기 입력 없음', _grun("(function(){ var g = DoryGames.create('stack', null, { manual: true }); return [typeof g.release, typeof g.down, typeof g.hold, typeof g.drag].join(','); })()"), 'undefined,undefined,undefined,undefined')
check('미니게임: 점수 정리', run("[CoupleBoardCore.normGameScore('12.9'), CoupleBoardCore.normGameScore(-3), CoupleBoardCore.normGameScore('x'), CoupleBoardCore.normGameScore(5e9)].join(',')"), '12,0,0,1000000')
check('미니게임: 그날 결과(옛 게임 점수는 빼고)', run("(function(){ var r = CoupleBoardCore.gameDayResult(" + _gr + ", '2026-12-04'); return r.wins['모고도리'] + ':' + r.wins['도리'] + '|' + r.games.stack.win + '|' + r.winner + '|' + r.played + '|' + ('jump' in r.games); })()"), '1:0|모고도리|모고도리|1|false')
check('미니게임: 한 사람만 한 게임은 승부 없음', run("(function(){ var r = CoupleBoardCore.gameDayResult({ '2026-12-05': { '도리': { stack: { s: 9 } } } }, '2026-12-05'); return String(r.winner) + '|' + r.played + '|' + r.games.stack['모고도리']; })()"), 'null|0|null')
check('미니게임: 같은 점수는 무승부', run("CoupleBoardCore.gameDayResult(" + _gr + ", '2026-12-05').winner"), '무')
check('미니게임: 전적은 오늘 전 날만', run("JSON.stringify(CoupleBoardCore.gameTally(" + _gr + ", '2026-12-05'))"), '{"무":0,"days":2,"모고도리":1,"도리":1}')
check('미니게임: 역대 최고', run("CoupleBoardCore.gameBest(" + _gr + ", '모고도리', 'stack') + ',' + CoupleBoardCore.gameBest(" + _gr + ", '도리', 'stack') + ',' + CoupleBoardCore.gameBest({}, '도리', 'stack')"), '9,7,0')

# ---- v1.9.45: 영어 한 문장 ----
check('영어: 같은 날 같은 단어', run("CoupleBoardCore.dailyWordIndex(1000, '2026-12-16') === CoupleBoardCore.dailyWordIndex(1000, '2026-12-16')"), True)
check('영어: 1000일 동안 겹치지 않음', run("(function(){ var s = {}; for (var i = 0; i < 1000; i++) s[CoupleBoardCore.dailyWordIndex(1000, CoupleBoardCore.addDaysKey('2026-12-16', i))] = 1; return Object.keys(s).length; })()"), 1000)
check('영어: 다른 단어는 다른 번호', run("CoupleBoardCore.dailyWordIndex(1000, '2026-12-16', 1) !== CoupleBoardCore.dailyWordIndex(1000, '2026-12-16', 0)"), True)
check('영어: 단어장 없으면 -1', run("CoupleBoardCore.dailyWordIndex(0, '2026-12-16')"), -1)
check('영어: 단어 줄 읽기', run("JSON.stringify(CoupleBoardCore.wordEntry(['go', 'v', '가다', 'went|gone', 'I go.', 'Go!']))"), '{"w":"go","p":"v","pos":"동사","k":"가다","f":["went","gone"],"e":["I go.","Go!"]}')
check('영어: 바뀐 꼴도 찾음', run("[CoupleBoardCore.findWordUse('She tries hard', 'try'), CoupleBoardCore.findWordUse('We stopped there', 'stop'), CoupleBoardCore.findWordUse('I went home', 'go', ['went','gone']), CoupleBoardCore.findWordUse('making tea now', 'make')].map(function (x) { return x ? x.at + ':' + x.len : '-'; }).join(',')"), '4:5,3:7,2:4,0:6')
check('영어: 없으면 null·다른 단어 속은 아님', run("[CoupleBoardCore.findWordUse('I like cats', 'dog'), CoupleBoardCore.findWordUse('the category list', 'cat')].join(',')"), ',')
check('영어: 줄임말(it’s)도 찾음', run("CoupleBoardCore.findWordUse('It’s my friend’s car', 'friend').at"), 8)
check('영어: 쓰기 전 확인', run("[CoupleBoardCore.wordSentenceProblem('', 'go'), CoupleBoardCore.wordSentenceProblem('나는 go', 'go'), CoupleBoardCore.wordSentenceProblem('go home', 'go'), CoupleBoardCore.wordSentenceProblem('I like this', 'go'), CoupleBoardCore.wordSentenceProblem('I go home', 'go')].join('|')"), '문장을 써 주세요|영어로만 써 주세요|세 단어 넘게 써 주세요|문장에 오늘의 단어가 없어요: go|')
check('영어: 200자 넘으면 안 됨', run("CoupleBoardCore.wordSentenceProblem('I go ' + new Array(60).join('home '), 'go')"), '200자까지 쓸 수 있어요')
_lt = "{ matches: [{ offset: 2, length: 4, message: 'typo', replacements: [{ value: 'went' }, { value: 'gone' }, { value: 'go' }, { value: 'x' }], rule: { id: 'MORFOLOGIK', category: { id: 'TYPOS' } } }, { offset: 0, length: 1, message: 'q', replacements: [], rule: { id: 'Q', category: { id: 'TYPOGRAPHY' } } }, { offset: 13, length: 1, message: 'end', replacements: [{ value: '.' }], rule: { id: 'PUNCTUATION_PARAGRAPH_END', category: { id: 'PUNCTUATION' } } }, { offset: 99, length: 3, rule: { category: { id: 'GRAMMAR' } } }] }"
check('영어: LT 결과 나누기', run("(function(){ var r = CoupleBoardCore.ltSplit(" + _lt + ", 'I goed home x.'); return r.ok + '|' + r.err.length + ':' + r.err[0].kind + ':' + r.err[0].bad + ':' + r.err[0].reps.join('/') + '|' + r.tip.length + ':' + r.tip[0].kind; })()"), 'false|1:철자:goed:went/gone/go|1:다듬기')
check('영어: 제안만 있으면 맞은 문장', run("CoupleBoardCore.ltSplit({ matches: [{ offset: 0, length: 1, rule: { id: 'X', category: { id: 'STYLE' } } }] }, 'I go home').ok"), True)
check('영어: 이상한 응답도 견딤', run("[CoupleBoardCore.ltSplit(null, 'a').ok, CoupleBoardCore.ltSplit({ matches: 'x' }, 'a').ok].join(',')"), 'true,true')
check('영어: 고칠 말 넣기', run("[CoupleBoardCore.applyFix('I goed home', 2, 4, 'went'), CoupleBoardCore.applyFix('abc', 5, 9, 'd'), CoupleBoardCore.applyFix('abc', -1, 1, '')].join('|')"), 'I went home|abcd|bc')

# --- v1.9.17: 오늘 탭 — 버킷리스트·밸런스 게임 구간, 함께한 날 ---
check('오늘: 빈 보드에는 bucket·balance 키 없음', run("JSON.stringify(Object.keys(CoupleBoardCore.normalizeBoard({ shopping: [], bucket: [], balance: [] })))"), '["shopping","plans","anniversaries","notes","versions","chatRead"]')
check('오늘: 버킷리스트 정리', run("JSON.stringify(CoupleBoardCore.normalizeBoard({ bucket: [{ id: 'k', title: '  오로라  ', done: true, doneAt: 5, by: '도리', createdAt: 1, updatedAt: 2 }, { id: 'e', title: '' }] }).bucket)"), '[{"id":"k","title":"오로라","done":true,"doneAt":5,"by":"도리","createdAt":1,"updatedAt":2}]')
check('오늘: 안 한 버킷은 doneAt 버림', run("JSON.stringify(CoupleBoardCore.normalizeBoard({ bucket: [{ id: 'k', title: 'a', done: false, doneAt: 5, createdAt: 1, updatedAt: 1 }] }).bucket[0])"), '{"id":"k","title":"a","done":false,"by":"모고도리","createdAt":1,"updatedAt":1}')
check('오늘: 밸런스 고른 것 정리(날짜·고른 쪽 없으면 버림)', run("CoupleBoardCore.normalizeBoard({ balance: [{ id: 'bal-2026-12-06-m', day: '2026-12-06', user: '모고도리', q: 'b3', pick: 'a', createdAt: 1, updatedAt: 1 }, { id: 'x', day: '', pick: 'a' }, { id: 'y', day: '2026-12-06', pick: 'c' }] }).balance.length"), 1)
check('오늘: 합치면 한쪽에만 있던 버킷도 남음', run("CoupleBoardCore.mergeBoards({ bucket: [{ id: 'k', title: 'a', createdAt: 1, updatedAt: 1 }] }, { shopping: [] }).bucket.length"), 1)
check('오늘: 합칠 때 늦게 고친 쪽(했어요)', run("CoupleBoardCore.mergeBoards({ bucket: [{ id: 'k', title: 'a', createdAt: 1, updatedAt: 1 }] }, { bucket: [{ id: 'k', title: 'a', done: true, doneAt: 9, createdAt: 1, updatedAt: 9 }] }).bucket[0].done"), True)
check('오늘: 둘 다 없으면 합친 보드에도 키 없음', run("'bucket' in CoupleBoardCore.mergeBoards({}, {})"), False)
check('오늘: 지문에 버킷 포함', run("CoupleBoardCore.boardFingerprint({ bucket: [{ id: 'k', title: 'a', createdAt: 1, updatedAt: 1 }] }) === CoupleBoardCore.boardFingerprint({})"), False)
check('오늘: 밸런스 60문제', run("CoupleBoardCore.BALANCE.length"), 60)
check('오늘: 같은 날 같은 문제', run("CoupleBoardCore.dailyBalance('2026-12-06').id === CoupleBoardCore.dailyBalance('2026-12-06').id"), True)
check('오늘: 60일 동안 겹치지 않음', run("(function(){ var s = {}; for (var i = 0; i < 60; i++) s[CoupleBoardCore.dailyBalance(CoupleBoardCore.addDaysKey('2026-12-06', i)).id] = 1; return Object.keys(s).length; })()"), 60)
check('오늘: 고른 것 읽기', run("JSON.stringify(CoupleBoardCore.balancePicks([{ day: '2026-12-06', user: '도리', pick: 'b' }, { day: '2026-12-05', user: '모고도리', pick: 'a' }, { day: '2026-12-06', user: '모고도리', pick: 'a', deleted: true }], '2026-12-06'))"), '{"모고도리":"","도리":"b"}')
check('오늘: 밸런스 줄 id', run("CoupleBoardCore.balanceId('2026-12-06', '도리') + ',' + CoupleBoardCore.balanceId('2026-12-06', '모고도리')"), 'bal-2026-12-06-d,bal-2026-12-06-m')
check('오늘: 함께한 날(첫날 = 1일째)', run("CoupleBoardCore.togetherSince([{ title: '사귄 날', date: '2026-12-01', yearly: true }], '2026-12-06').days"), 6)
check('오늘: 가장 이른 날·생일·음력·미래는 빼고', run("JSON.stringify(CoupleBoardCore.togetherSince([{ title: '처음 만난 날', date: '2022-03-01' }, { title: '결혼기념일', date: '2025-05-20' }, { title: '도리 생일', date: '1995-01-01' }, { title: '연애 시작(음력)', date: '2020-01-01', lunar: true }, { title: '커플링', date: '2027-01-01' }], '2026-12-06'))"), '{"date":"2022-03-01","title":"처음 만난 날","days":1742}')
check('오늘: 없으면 null', run("CoupleBoardCore.togetherSince([{ title: '도리 생일', date: '1995-01-01' }], '2026-12-06')"), None)
check('오늘: 탭 별명 home', run("CoupleBoardCore.normTab('home')"), 'today')

# v1.9.25: 이모티콘 쪽지
check('이모티콘: 이름만 담음', run("CoupleBoardCore.normalizeBoard({ notes: [{ id: 's', author: '도리', text: '[이모티콘] 사랑해', stk: 'b.love', createdAt: 1, updatedAt: 1 }] }).notes[0].stk"), 'b.love')
check('이모티콘: 모양이 다르면 버림', run("JSON.stringify(CoupleBoardCore.normalizeBoard({ notes: [{ id: 'a', author: '도리', text: 'x', stk: '../x' }, { id: 'b', author: '도리', text: 'x', stk: 'q.love' }, { id: 'c', author: '도리', text: 'x', stk: 'd.LOVE' }, { id: 'e', author: '도리', text: 'x', stk: 5 }] }).notes.map(function (n) { return 'stk' in n; }))"), '[false,false,false,false]')
check('채팅 글: 1000자까지 보관(v1.9.33, 예전 300자)', run("(function(){ var t = new Array(1201).join('가'); var n = CoupleBoardCore.normalizeBoard({ notes: [{ id: 'L', author: '도리', text: t, createdAt: 1, updatedAt: 1 }] }).notes[0]; var s = CoupleBoardCore.safeNote({ id: 'L', author: '도리', text: t, createdAt: 1, updatedAt: 1 }); return n.text.length + '|' + s.text.length; })()"), '1000|1000')
check('이모티콘: 고슴도치 h.* (v1.9.29)', run("CoupleBoardCore.normalizeBoard({ notes: [{ id: 's', author: '도리', text: '[이모티콘] 사랑해', stk: 'h.love', createdAt: 1, updatedAt: 1 }] }).notes[0].stk"), 'h.love')
check('이모티콘: 없으면 키 없음', run("'stk' in CoupleBoardCore.normalizeBoard({ notes: [{ id: 'a', author: '도리', text: 'x' }] }).notes[0]"), False)
check('이모티콘: 예전 앱용 글', run("CoupleBoardCore.stickerNoteText('  사랑해 ') + '|' + CoupleBoardCore.stickerNoteText('')"), '[이모티콘] 사랑해|[이모티콘]')

# ---- v1.9.40: 사용자 프로필(profile 구간) ----
check('프로필: 없으면 키 없음', run("'profile' in CoupleBoardCore.normalizeBoard({ notes: [] })"), False)
check('프로필: id', run("CoupleBoardCore.profileId('도리') + '|' + CoupleBoardCore.profileId('모고도리')"), 'prof-d|prof-m')
check('프로필: 상태 메시지 정리(줄바꿈·40자)', run("CoupleBoardCore.normalizeBoard({ profile: [{ id: 'prof-d', user: '도리', status: ' 야근\\n중 ' + 'ㄱ'.repeat(50) }] }).profile[0].status.length"), 40)
check('프로필: 사진은 Storage 주소만', run("CoupleBoardCore.normalizeBoard({ profile: [{ id: 'prof-m', user: '모고도리', photo: %s }] }).profile[0].photo" % json.dumps(URL_OK)), URL_OK)
check('프로필: data URL 사진은 버림', run("'photo' in CoupleBoardCore.normalizeBoard({ profile: [{ id: 'prof-m', user: '모고도리', photo: 'data:image/png;base64,iVBORw0KGgo=' }] }).profile[0]"), False)
check('프로필: id와 사람이 안 맞으면 버림', run("(CoupleBoardCore.normalizeBoard({ profile: [{ id: 'prof-m', user: '도리' }, { id: 'zz', user: '도리' }, { id: 'prof-d', user: '도리' }] }).profile || []).map(function (p) { return p.id; }).join(',')"), 'prof-d')
check('프로필: 합치기는 나중 것', run("CoupleBoardCore.mergeBoards({ profile: [{ id: 'prof-d', user: '도리', status: 'a', updatedAt: 1 }] }, { profile: [{ id: 'prof-d', user: '도리', status: 'b', updatedAt: 2 }] }).profile[0].status"), 'b')
# v1.9.48: 한쪽만 지웠으면 시각과 상관없이 지운 쪽이 남는다
check("지움이 이김: notes(나중에 고쳐도, 어느 쪽에서 합쳐도, 시각은 늦은 값)", run("(function(){ var m = CoupleBoardCore.mergeBoards({ notes: [{ id: 'x', author: '도리', text: 'a', createdAt: 100, deleted: true, updatedAt: 200 }] }, { notes: [{ id: 'x', author: '도리', text: 'a', createdAt: 100, updatedAt: 300 }] }, 1000).notes[0]; return [!!m.deleted, m.updatedAt].join(); })() + '/' + (function(){ var m = CoupleBoardCore.mergeBoards({ notes: [{ id: 'x', author: '도리', text: 'a', createdAt: 100, updatedAt: 300 }] }, { notes: [{ id: 'x', author: '도리', text: 'a', createdAt: 100, deleted: true, updatedAt: 200 }] }, 1000).notes[0]; return [!!m.deleted, m.updatedAt].join(); })()"), 'true,300/true,300')
check("지움이 이김: shopping(나중에 고쳐도, 어느 쪽에서 합쳐도, 시각은 늦은 값)", run("(function(){ var m = CoupleBoardCore.mergeBoards({ shopping: [{ id: 'x', name: 'a', owner: '아무나', createdAt: 100, deleted: true, updatedAt: 200 }] }, { shopping: [{ id: 'x', name: 'a', owner: '아무나', createdAt: 100, updatedAt: 300 }] }, 1000).shopping[0]; return [!!m.deleted, m.updatedAt].join(); })() + '/' + (function(){ var m = CoupleBoardCore.mergeBoards({ shopping: [{ id: 'x', name: 'a', owner: '아무나', createdAt: 100, updatedAt: 300 }] }, { shopping: [{ id: 'x', name: 'a', owner: '아무나', createdAt: 100, deleted: true, updatedAt: 200 }] }, 1000).shopping[0]; return [!!m.deleted, m.updatedAt].join(); })()"), 'true,300/true,300')
check("지움이 이김: plans(나중에 고쳐도, 어느 쪽에서 합쳐도, 시각은 늦은 값)", run("(function(){ var m = CoupleBoardCore.mergeBoards({ plans: [{ id: 'x', title: 'a', createdAt: 100, deleted: true, updatedAt: 200 }] }, { plans: [{ id: 'x', title: 'a', createdAt: 100, updatedAt: 300 }] }, 1000).plans[0]; return [!!m.deleted, m.updatedAt].join(); })() + '/' + (function(){ var m = CoupleBoardCore.mergeBoards({ plans: [{ id: 'x', title: 'a', createdAt: 100, updatedAt: 300 }] }, { plans: [{ id: 'x', title: 'a', createdAt: 100, deleted: true, updatedAt: 200 }] }, 1000).plans[0]; return [!!m.deleted, m.updatedAt].join(); })()"), 'true,300/true,300')
check("지움이 이김: anniversaries(나중에 고쳐도, 어느 쪽에서 합쳐도, 시각은 늦은 값)", run("(function(){ var m = CoupleBoardCore.mergeBoards({ anniversaries: [{ id: 'x', title: 'a', date: '2020-01-01', createdAt: 100, deleted: true, updatedAt: 200 }] }, { anniversaries: [{ id: 'x', title: 'a', date: '2020-01-01', createdAt: 100, updatedAt: 300 }] }, 1000).anniversaries[0]; return [!!m.deleted, m.updatedAt].join(); })() + '/' + (function(){ var m = CoupleBoardCore.mergeBoards({ anniversaries: [{ id: 'x', title: 'a', date: '2020-01-01', createdAt: 100, updatedAt: 300 }] }, { anniversaries: [{ id: 'x', title: 'a', date: '2020-01-01', createdAt: 100, deleted: true, updatedAt: 200 }] }, 1000).anniversaries[0]; return [!!m.deleted, m.updatedAt].join(); })()"), 'true,300/true,300')
check("지움이 이김: bucket(나중에 고쳐도, 어느 쪽에서 합쳐도, 시각은 늦은 값)", run("(function(){ var m = CoupleBoardCore.mergeBoards({ bucket: [{ id: 'x', title: 'a', createdAt: 100, deleted: true, updatedAt: 200 }] }, { bucket: [{ id: 'x', title: 'a', createdAt: 100, updatedAt: 300 }] }, 1000).bucket[0]; return [!!m.deleted, m.updatedAt].join(); })() + '/' + (function(){ var m = CoupleBoardCore.mergeBoards({ bucket: [{ id: 'x', title: 'a', createdAt: 100, updatedAt: 300 }] }, { bucket: [{ id: 'x', title: 'a', createdAt: 100, deleted: true, updatedAt: 200 }] }, 1000).bucket[0]; return [!!m.deleted, m.updatedAt].join(); })()"), 'true,300/true,300')
check("지움이 이김: 반복 할 일의 같은 회차를 새로 만든 것은 되살아남", run("(function(){ var m = CoupleBoardCore.mergeBoards({ shopping: [{ id: 'r', name: 'a', owner: '아무나', createdAt: 100, deleted: true, updatedAt: 200 }] }, { shopping: [{ id: 'r', name: 'a', owner: '아무나', createdAt: 250, updatedAt: 250 }] }, 1000).shopping[0]; return !!m.deleted; })()"), False)
check("지움이 이김: 하트는 껐다 켜는 자료라 예전대로 늦은 쪽", run("(function(){ var C = CoupleBoardCore; var i = C.heartId('2026-01-02'); var m = C.mergeBoards({ hearts: [{ id: i, date: '2026-01-02', by: '도리', createdAt: 100, deleted: true, updatedAt: 200 }] }, { hearts: [{ id: i, date: '2026-01-02', by: '도리', createdAt: 100, updatedAt: 300 }] }).hearts[0]; return !!m.deleted; })()"), False)
check('프로필: 없으면 빈 프로필', run("JSON.stringify(CoupleBoardCore.profileOf([], '도리'))"), '{"user":"도리","status":"","photo":"","updatedAt":0}')
check('프로필: 지운 것은 없는 것으로', run("CoupleBoardCore.profileOf([{ id: 'prof-d', user: '도리', status: 'x', deleted: true }], '도리').status"), '')
check('프로필: 사진 모아보기에 안 들어감', run("CoupleBoardCore.photoEntries({ profile: [{ id: 'prof-m', user: '모고도리', photo: %s }] }).length" % json.dumps(URL_OK)), 0)

# ---- v1.9.50: 채팅에서 담기 — 문장 정리 (보낸 때: 2026-12-25 금 10:00, 기기 시간대와 상관없음) ----
run("var AT = new Date(2026, 11, 25, 10, 0).getTime();"
    "function todo(who, text, at, now) { var r = CoupleBoardCore.chatToTodo(text, who, at || AT, now || at || AT); return r.name + '|' + r.owner + '|' + r.remind + (r.memo ? '|메모' : ''); }"
    "function plan(text, link, at, now) { var r = CoupleBoardCore.chatToPlan(text, at || AT, now || at || AT, link || ''); return r.title + '|' + r.when; } 0")
for _who, _text, _want in (
    ('도리', '내일 세탁소에서 코트 찾아와줘 ㅠㅠ', '세탁소에서 코트 찾아와줘|모고도리|2026-12-26T09:00'),
    ('도리', '아 맞다 관리비 월요일까지 내야 돼!!', '관리비 내야 돼|아무나|2026-12-28T09:00'),
    ('도리', '오늘 너무 추웠지ㅠㅠ 감기약 좀 사와줄래?', '감기약 좀 사와줄래|모고도리|'),
    ('도리', '우리 여행 가기 전에 숙소 예약하자', '여행 가기 전에 숙소 예약하자|둘 다|'),
    ('모고도리', '내가 이따 택배 부칠게', '이따 택배 부칠게|모고도리|'),
    ('도리', '12월 30일 오후 3시에 치과 예약 있어', '치과 예약 있어|아무나|2026-12-30T15:00'),
    ('모고도리', '올 때 우유 좀 사다줘', '올 때 우유 좀 사다줘|도리|'),
    ('모고도리', '공기청정기 필터 갈아줘', '공기청정기 필터 갈아줘|도리|'),
    ('도리', '내일 아침 7시에 깨워줘', '깨워줘|모고도리|2026-12-26T07:00'),
    ('도리', '7시에 깨워줘', '깨워줘|모고도리|2026-12-26T07:00'),
    ('도리', '7시에 전화해줘', '전화해줘|모고도리|2026-12-25T19:00'),
    ('도리', '다음 주 수요일 오전 10시 반에 은행 가야 돼', '은행 가야 돼|아무나|2026-12-30T10:30'),
    ('모고도리', '오늘 저녁 8시까지 서류 보내야 해', '서류 보내야 해|아무나|2026-12-25T20:00'),
    ('도리', '오늘 관리비 내야 돼', '관리비 내야 돼|아무나|2026-12-25T18:00'),
    ('도리', '엄마 생신 선물 12월 29일(화)까지 골라줘', '엄마 생신 선물 골라줘|모고도리|2026-12-29T09:00'),
    ('도리', '콘서트 티켓팅 1/3 20:00', '콘서트 티켓팅|아무나|2027-01-03T20:00'),
    ('도리', '밤 12시에 전화할게', '전화할게|도리|2026-12-26T00:00'),
    ('도리', '매주 화요일 분리수거 해야 돼', '매주 화요일 분리수거 해야 돼|아무나|'),
    ('도리', '3시간 뒤에 전화해줘', '3시간 뒤에 전화해줘|모고도리|'),
    ('모고도리', '지난주 토요일에 산 거 환불하자', '지난주 토요일에 산 거 환불하자|둘 다|'),
    ('모고도리', '오늘의 추천 메뉴 봐줘', '오늘의 추천 메뉴 봐줘|도리|'),
    ('도리', '피자', '피자|아무나|'),
    ('도리', '주말에 청소하자', '주말에 청소하자|둘 다|'),
    ('모고도리', 'https://a.com/x 이거 주문해줘', '이거 주문해줘|도리||메모'),
    ('도리', '내일 병원 가야 돼. 보험증도 챙겨줘', '병원 가야 돼|아무나|2026-12-26T09:00|메모'),
    ('도리', '자기 전에 가스 확인해', '자기 전에 가스 확인해|아무나|'),
    ('도리', '3일 뒤에 반납해야 해', '반납해야 해|아무나|2026-12-28T09:00'),
    ('도리', '다음달 3일 엄마 생신', '엄마 생신|아무나|2027-01-03T09:00'),
    ('도리', '일요일에 대청소 하자 우리', '대청소 하자 우리|둘 다|2026-12-27T09:00'),
    ('도리', 'ㅋㅋㅋㅋ', '|아무나|'),
    ('도리', '', '|아무나|'),
):
    check('할 일로: ' + (_text or '빈 글'), run('todo(%s, %s)' % (json.dumps(_who), json.dumps(_text))), _want)
check("할 일로: '내일'은 보낸 날 기준 — 지난 날짜면 알림 없음", run("todo('도리', '내일 코트 찾아와줘', AT - 5 * 864e5, AT)"), '코트 찾아와줘|모고도리|')
check("할 일로: 어제 보낸 '내일' = 오늘", run("todo('도리', '내일 저녁 7시에 코트 찾아와줘', AT - 864e5, AT)"), '코트 찾아와줘|모고도리|2026-12-25T19:00')
check("할 일로: 오늘 것인데 시각이 지났으면 '오늘'을 이름에 남김", run("todo('도리', '오늘 관리비 내야 돼', new Date(2026, 11, 25, 21, 0).getTime())"), '오늘 관리비 내야 돼|아무나|')
check('할 일로: 이름은 80자까지, 긴 글은 메모에도', run("(function(){ var r = CoupleBoardCore.chatToTodo(new Array(200).join('가 '), '도리', AT, AT); return (r.name.length <= 80) + '|' + (r.memo.length > 100); })()"), 'true|true')
for _text, _link, _want in (
    ('다음 주 토요일에 성수 가자', '', '성수|2027-01-02'),
    ('연남동 새로 생긴 파스타집 가볼까?', '', '연남동 새로 생긴 파스타집|'),
    ('토요일 7시에 영화 보러 갈까', '', '영화 보기|2026-12-26'),
    ('주말에 스키장 갈래?', '', '스키장|'),
    ('여기 가보고 싶다 https://a.com/x', '', '|'),
    ('여기 가보고 싶다 https://a.com/x', '어니언 성수 | 카카오맵', '어니언 성수|'),
    ('여기 가보고 싶다 https://a.com/x', '네이버 지도', '|'),
    ('https://a.com/x', '성수 핫플 - YouTube', '성수 핫플|'),
    ('담주 금요일 저녁 6시 반에 고기 먹으러 가자 ㅎㅎ', '', '고기 먹기|2027-01-01'),
    ('1월 3일에 강릉 가자!', '', '강릉|2027-01-03'),
    ('한강에 놀러 가자', '', '한강|'),
    ('우리 다음에 제주도 꼭 가자', '', '제주도|'),
    ('전시회 같이 보러 갈래?', '', '전시회 보기|'),
    ('이번 주말에 여의도로 벚꽃 보러 가요', '', '여의도로 벚꽃 보기|'),
    ('내일 시간 돼? 영화 보러 가자', '', '영화 보기|2026-12-26'),
    ('케이크 만들자', '', '케이크 만들기|'),
    ('라멘 먹을까', '', '라멘 먹기|'),
    ('카페 갈까 말까', '', '카페|'),
    ('홍대 방탈출 하러 가자', '', '홍대 방탈출|'),
    ('이번엔 바다 보러 가자', '', '바다 보기|'),
    ('스키장 언제 가?', '', '스키장|'),
    ('남산타워', '', '남산타워|'),
    ('거기 또 가자', '', '|'),
    ('', '', '|'),
):
    check('데이트로: ' + (_text or '빈 글') + (' + ' + _link if _link else ''), run('plan(%s, %s)' % (json.dumps(_text), json.dumps(_link))), _want)
check('데이트로: 메모는 원래 글, 제목과 같으면 비움', run("CoupleBoardCore.chatToPlan('토요일 7시에 영화 보러 갈까', AT, AT, '').memo + '|' + CoupleBoardCore.chatToPlan('남산타워', AT, AT, '').memo"), '토요일 7시에 영화 보러 갈까|')
check('데이트로: 긴 글이어도 메모의 주소는 온전히', run("(function(){ var m = CoupleBoardCore.chatToPlan(new Array(150).join('가 ') + 'https://a.com/abcdef', AT, AT, '').memo; return (m.length <= 200) + '|' + /https:\/\/a\.com\/abcdef$/.test(m); })()"), 'true|true')

# ---- v1.9.50: 데이트 후기 ----
run("var RV = function (r, more) { return Object.assign({ id: 'p', title: 'a', done: true, createdAt: 1, updatedAt: 1, review: r }, more); };"
    "var N1 = function (p) { return CoupleBoardCore.normalizeBoard({ plans: [p] }).plans[0]; }; 0")
check('후기: 없으면 키 없음', run("['review' in N1({ id: 'p', title: 'a' }), 'review' in N1(RV({})), 'review' in N1(RV('x')), 'review' in N1(RV({ 남: { text: 'x', t: 1 } }))].join()"), 'false,false,false,false')
check('후기: 60자·모양 정리', run("N1(RV({ '도리': { text: new Array(100).join('가'), again: 'y', t: 5 } })).review['도리'].text.length + '|' + JSON.stringify(N1(RV({ '도리': { text: ' 좋아 ', again: true, t: 5, x: 1 } })).review)"), '60|{"도리":{"text":"좋아","again":true,"t":5}}')
check('후기: 두 폰에서 따로 적어도 둘 다 남음', run("(function(){ var a = { plans: [RV({ '도리': { text: '맛있어', again: true, t: 5 } }, { updatedAt: 5 })] }, b = { plans: [RV({ '모고도리': { text: '또 가자', again: false, t: 9 } }, { updatedAt: 9 })] }; var f = function (x, y) { var r = CoupleBoardCore.mergeBoards(x, y, 1000).plans[0]; return r.review['도리'].text + '+' + r.review['모고도리'].text; }; return f(a, b) + '|' + f(b, a) + '|' + (JSON.stringify(CoupleBoardCore.mergeBoards(a, b, 1000)) === JSON.stringify(CoupleBoardCore.mergeBoards(b, a, 1000))); })()"), '맛있어+또 가자|맛있어+또 가자|true')
check('후기: 상대가 제목을 고쳐도(후기 모르는 예전 앱) 남음', run("CoupleBoardCore.mergeBoards({ plans: [RV({ '도리': { text: '맛있어', t: 5 } }, { updatedAt: 5 })] }, { plans: [{ id: 'p', title: '새 제목', done: true, createdAt: 1, updatedAt: 9 }] }, 1000).plans.map(function (p) { return p.title + '|' + p.review['도리'].text; })[0]"), '새 제목|맛있어')
check('후기: 고친 것·지운 것은 늦은 쪽', run("(function(){ var r = CoupleBoardCore.mergeReview({ '도리': { text: '맛있어', again: true, t: 5 } }, { '도리': { text: '', again: false, t: 9 } }); return r['도리'].text + '|' + r['도리'].again; })()"), '|false')
check('후기: 화면에는 다녀온 곳에서 적은 사람만', run("[CoupleBoardCore.planReviews(RV({ '도리': { text: '', again: false, t: 1 }, '모고도리': { text: 'x', t: 1 } })).length, CoupleBoardCore.planReviews(RV({ '도리': { text: 'x', t: 1 } }, { done: false })).length].join()"), '1,0')
check('후기: 또 갈 곳 필터', run("CoupleBoardCore.filterPlans([RV({ '도리': { again: true, t: 1 } }, { id: 'a' }), RV({ '도리': { text: 'x', t: 1 } }, { id: 'b' }), RV({ '도리': { again: true, t: 1 } }, { id: 'c', done: false })], 'again').map(function (p) { return p.id; }).join()"), 'a')
check('후기: 지운 데이트에는 남기지 않음', run("'review' in N1(RV({ '도리': { text: 'x', t: 1 } }, { deleted: true }))"), False)

# ---- v1.9.51: 올해 돌아보기 ----
check('돌아보기: 띄우는 때(12/20~1/7)', run("['2026-12-19','2026-12-20','2026-12-31','2027-01-01','2027-01-07','2027-01-08'].map(function (d) { var w = CoupleBoardCore.recapWhen(d); return w.year + (w.season ? '+' : '-'); }).join()"), '2025-,2026+,2026+,2026+,2026+,2026-')
run("var RC = CoupleBoardCore, RR = RC.recapRange(2026), AT2 = function (m, d, h) { return new Date(2026, m - 1, d, h || 12).getTime(); };"
    "var NT = function (id, at, more) { return Object.assign({ id: id, author: '도리', text: 'x', createdAt: at, updatedAt: at }, more); };"
    "var U = function (n) { return 'https://recap-test.supabase.co/storage/v1/object/public/board-photos/aabbccdd11223344/p-' + n + '.webp'; }; 0")
check('돌아보기: 올해 것만, 같은 채팅은 한 번, 지운 것 빼고', run("(function(){ var t = RC.recapTally(), seen = {}; var a = [NT('a', AT2(12, 1)), NT('b', AT2(12, 1)), NT('c', AT2(12, 2)), NT('old', RR.from - 1), NT('new', RR.to), NT('d', AT2(12, 2), { deleted: true })]; return [RC.recapAdd(t, a, RR.from, RR.to, seen), RC.recapAdd(t, a, RR.from, RR.to, seen), t.n, JSON.stringify(t.days)].join('|'); })()"), '3|0|3|{"2026-12-01":2,"2026-12-02":1}')
check('돌아보기: 이어서 세도 한꺼번에 센 것과 같음', run("(function(){ var all = []; for (var i = 0; i < 90; i++) all.push(NT('n' + i, AT2(12, 1 + i % 20, i % 24), i % 9 ? (i % 7 ? {} : { photo: U(i) }) : { stk: 'h.love' })); var one = RC.recapTally(); RC.recapAdd(one, all, RR.from, RR.to, {}); var cut = AT2(12, 9, 5), a = RC.recapTally(); RC.recapAdd(a, all, RR.from, cut, {}); var b = RC.recapTally(JSON.parse(JSON.stringify(a))); RC.recapAdd(b, all, cut, RR.to, {}); return [one.n === b.n, one.photoN > 0 && one.photoN === b.photoN, one.stk['h.love'] === b.stk['h.love'], one.first === b.first, Object.keys(one.days).every(function (d) { return one.days[d] === b.days[d]; })].join(); })()"), 'true,true,true,true,true')
check('돌아보기: 퀴즈 그림은 사진이 아니고, 맞힌 것만 셈', run("(function(){ var t = RC.recapTally(); RC.recapAdd(t, [NT('a', AT2(12, 1), { photo: U(1), quiz: { a: 'x', res: { by: '도리', n: 1 } } }), NT('b', AT2(12, 1), { photo: U(2), quiz: { a: 'x', res: { by: '도리', n: 1, gave: true } } }), NT('c', AT2(12, 1), { photo: U(3) })], RR.from, RR.to, {}); return t.quiz + '|' + t.photoN + '|' + t.photos.map(function (p) { return p.id; }); })()"), '1|1|c')
check('돌아보기: 숫자 말고 글은 남기지 않음', run("(function(){ var t = RC.recapTally(); RC.recapAdd(t, [NT('a', AT2(12, 1), { text: '비밀 이야기', photo: U(1) })], RR.from, RR.to, {}); return JSON.stringify(t).indexOf('비밀') < 0 && JSON.stringify(t).indexOf('도리') < 0; })()"), True)
check('돌아보기: 사진은 처음부터 끝까지 고르게', run("(function(){ var l = []; for (var i = 0; i < 33; i++) l.push({ u: 'u' + i, t: 33 - i }); return RC.recapPick(l, 5).map(function (p) { return p.t; }).join() + '|' + RC.recapPick(l.slice(0, 3), 9).length + '|' + RC.recapPick([], 9).length + '|' + RC.recapPick(l, 1)[0].t; })()"), '1,9,17,25,33|3|0|33')
run("var RS = function (b, o) { return RC.recapStats(b, Object.assign({ year: 2026, today: '2026-12-28' }, o)); }; 0")
check('돌아보기: 데이트는 올해 다녀온 것만(날짜 없으면 적은 해)', run("RS({ plans: [{ id: 'a', title: '올해', when: '2026-05-01', done: true, createdAt: 1 }, { id: 'b', title: '작년', when: '2025-05-01', done: true, createdAt: AT2(5, 1) }, { id: 'c', title: '날짜 없음', done: true, createdAt: AT2(6, 1) }, { id: 'd', title: '갈 곳', when: '2026-12-30', createdAt: AT2(6, 1) }, { id: 'e', title: '지움', when: '2026-05-01', done: true, deleted: true }] }).dates.titles.join()"), '올해,날짜 없음')
check('돌아보기: 두 사람 다 적은 후기를 먼저, 같으면 최근', run("(function(){ var p = function (id, when, r) { return { id: id, title: id, when: when, done: true, createdAt: 1, review: r }; }, x = { text: '좋아', t: 1 }; return [RS({ plans: [p('둘', '2026-03-01', { '도리': x, '모고도리': x }), p('하나', '2026-09-01', { '도리': x })] }).dates.best.id, RS({ plans: [p('앞', '2026-03-01', { '도리': x }), p('뒤', '2026-09-01', { '모고도리': x })] }).dates.best.id, String(RS({ plans: [p('없음', '2026-03-01')] }).dates.best)].join(); })()"), '둘,뒤,null')
check('돌아보기: 질문은 둘 다 답한 날, 하트 받은 최근 답', run("(function(){ var a = function (t, h) { return { a: t, h: h, q: 'q1' }; }; var s = RS({}, { qa: { '2026-12-01': { '모고도리': a('가', true), '도리': a('나') }, '2026-12-05': { '모고도리': a('다'), '도리': a('라', true) }, '2026-12-06': { '도리': a(null, true) }, '2025-12-05': { '모고도리': a('마', true), '도리': a('바') } } }); return s.qa.n + '|' + s.qa.loved.user + s.qa.loved.text + '|' + s.first + '|' + s.span; })()"), '2|도리라|2026-12-01|28')
check('돌아보기: 비운 할 일도 세고, 하트는 올해 것만', run("(function(){ var s = RS({ shopping: [{ id: 'a', done: true, updatedAt: AT2(12, 1) }, { id: 'b', done: true, deleted: true, updatedAt: AT2(12, 2) }, { id: 'c', updatedAt: AT2(12, 2) }, { id: 'd', done: true, updatedAt: RR.from - 1 }], hearts: [{ id: 'heart-2026-12-01', date: '2026-12-01' }, { id: 'heart-2027-01-01', date: '2027-01-01' }] }); return s.did.todos + '|' + s.did.hearts; })()"), '2|1')
check('돌아보기: 해가 바뀌어도 12월 31일까지', run("(function(){ var s = RS({ anniversaries: [{ id: 'a', title: '사귄 날', date: '2026-12-01', createdAt: AT2(12, 10) }] }, { today: '2027-01-05' }); return s.asof + '|' + s.together.days + '|' + s.span; })()"), '2026-12-31|31|22')
check('돌아보기: 빈 보드·깨진 값에도 오류 없음', run("[RS(null).chat.n, RS({ plans: 'x', shopping: [null, {}], hearts: 3 }, { tally: { days: null, photos: 'x' }, qa: { '2026-12-01': null } }).qa.n, RC.recapAdd(RC.recapTally(null), null, 0, 1, {})].join()"), '0,0,0')

print()
print(f"{len(fails)} failure(s)")
sys.exit(1 if fails else 0)
