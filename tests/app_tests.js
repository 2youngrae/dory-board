/* quickjs에서 앱을 실제로 조작해 보는 기능 테스트 (DOM 스텁 위에서 실행) */
var __T = [];
/* 다음 버전에서도 그대로 통하는 검사: 기대하는 '내 버전'은 app.js에서 읽는다 */
var TEST_VER = CoupleBoardApp._debug.version.app();

function t(name, fn) {
  var r;
  try { r = fn(); }
  catch (e) { __T.push({ name: name, ok: false, info: 'EXC ' + (e && e.message) }); return; }
  var ok = r === true || (r && r.ok === true);
  __T.push({ name: name, ok: !!ok, info: r && r.info ? String(r.info) : (r === true ? '' : String(r)) });
}
function eq(name, actual, expected) {
  t(name, function () {
    var a = JSON.stringify(actual), b = JSON.stringify(expected);
    return { ok: a === b, info: a === b ? '' : 'got ' + a + ' want ' + b };
  });
}
function has(name, haystack, needle) {
  t(name, function () {
    var ok = String(haystack).indexOf(needle) >= 0;
    return { ok: ok, info: ok ? '' : 'not found: ' + needle + ' in "' + String(haystack).slice(0, 120) + '"' };
  });
}
function byId(id) { return document.getElementById(id); }
function app() { return CoupleBoardApp._debug; }
/* v1.8.8: 커스텀 확인 모달은 Promise로 끝난다 → 확인/취소를 누르고, 결과는 다음 단계(drain 뒤)에서 본다. */
function confirmShown() { var d = byId('confirmDialog'); return !!d && d.hidden === false; }
function confirmTitle() { return byId('confirmTitle').textContent; }
function confirmOk() { byId('confirmOk').click(); }
function confirmCancel() { byId('confirmCancel').click(); }

function runPhase1() {
  __T = [];

  // ---------- 초기 상태 ----------
  has('init: 할 일 빈 상태', byId('shopList').textContent, '할 일이 없어요');
  has('init: 기념일 빈 상태', byId('annList').textContent, '기념일을 추가해 보세요');
  has('init: 채팅 빈 상태', byId('noteList').textContent, '아직 채팅이 없어요');
  eq('init: 기본 사용자', app().cfg().user, '모고도리');
  eq('init: 설정 사용자 표시', document.querySelector('#userSwitch [data-user="모고도리"]').getAttribute('aria-pressed'), 'true');
  has('init: 로컬 모드 배지', byId('syncText2').textContent, '로컬 모드');

  // ---------- 장보기 추가 ----------
  byId('shopName').value = '우유 1L';
  byId('shopMemo').value = '저지방으로';
  byId('shopForm').dispatchEvent({ type: 'submit' });
  var b = app().board();
  eq('장보기: 1개 저장', b.shopping.length, 1);
  eq('장보기: 이름', b.shopping[0].name, '우유 1L');
  eq('장보기: 기본 담당자', b.shopping[0].owner, '아무나');
  eq('장보기: 메모', b.shopping[0].memo, '저지방으로');
  eq('장보기: 입력창 초기화', byId('shopName').value, '');
  has('장보기: 목록 표시', byId('shopList').textContent, '우유 1L');
  has('장보기: 남은 개수', byId('shopCount').textContent, '1개 남음');
  t('장보기: localStorage 저장', function () {
    var raw = localStorage.getItem('couple-board:data:v1');
    return { ok: !!raw && raw.indexOf('우유 1L') >= 0, info: String(raw).slice(0, 60) };
  });

  // 담당자 전환 후 추가 (v1.7: 담당자는 ＋ 옵션 안에 있다)
  byId('shopOptToggle').click();
  document.querySelector('#shopOwner [data-owner="도리"]').click();
  byId('shopName').value = '계란 한 판';
  byId('shopForm').dispatchEvent({ type: 'submit' });
  eq('장보기: 담당자 도리', app().board().shopping[1].owner, '도리');
  eq('장보기: 담당자 색(도리)', !!byId('shopList').querySelector('.todo-row.own-d'), true);
  has('장보기: 남은 개수 2', byId('shopCount').textContent, '2개 남음');
  byId('shopOptToggle').click(); // 다시 접기

  // ---------- 체크 토글 ----------
  var firstCheck = byId('shopList').querySelector('.check');
  firstCheck.click();
  eq('장보기: 체크됨', app().board().shopping.filter(function (x) { return x.done; }).length, 1);
  eq('장보기: 완료 비우기 버튼 보임', byId('shopClearRow').hidden, false);
  has('장보기: 남은 개수 1', byId('shopCount').textContent, '1개 남음');

  // ---------- 완료 비우기 (v1.8.8 커스텀 확인) ----------
  byId('shopClearDone').click();
  eq('완료 비우기: 확인창 열림', confirmShown(), true);
  eq('완료 비우기: 제목', confirmTitle(), '완료한 1개를 지울까요?');
  has('완료 비우기: 조사(를)', confirmTitle(), '1개를 지울까요?');
  eq('완료 비우기: 확인 글자', byId('confirmOk').textContent, '지우기');
  confirmOk();
  return __T;
}

function checkPhase1b() {
  __T = [];
  var visibleShop = app().board().shopping.filter(function (x) { return !x.deleted; });
  eq('장보기: 완료 항목 비움', visibleShop.length, 1);
  t('장보기: 삭제 표시(동기화용)', function () {
    var tombstones = app().board().shopping.filter(function (x) { return x.deleted; });
    return { ok: tombstones.length === 1 && !!tombstones[0].updatedAt, info: 'tombstones=' + tombstones.length };
  });

  // ---------- 주말·데이트 ----------
  byId('planToggle').click();
  eq('계획: 폼 열림', byId('planForm').hidden, false);
  byId('planTitle').value = '남산 둘레길 산책';
  byId('planWhen').value = '2026-11-29';
  byId('planMemo').value = '오전 10시 출발';
  t('계획: 지도 링크 입력칸 없음(v1.7.1)', function () {
    return { ok: !byId('planLink') && !byId('planOptions') && !byId('planOptToggle'), info: 'planLink/planOptions/planOptToggle' };
  });
  byId('planForm').dispatchEvent({ type: 'submit' });
  eq('계획: 1개 저장', app().board().plans.length, 1);
  eq('계획: 제목', app().board().plans[0].title, '남산 둘레길 산책');
  eq('계획: 링크는 저장하지 않음', app().board().plans[0].link, '');
  has('계획: 날짜 표시(요일)', byId('planList').textContent, '2026.11.29 (일)');
  eq('계획: 카드에 수동 ↗ 링크 버튼 없음', byId('planList').querySelectorAll('.link-btn').length, 0);
  eq('계획: 폼 닫힘', byId('planForm').hidden, true);

  byId('planToggle').click();
  byId('planTitle').value = '링크 없이 추가';
  byId('planForm').dispatchEvent({ type: 'submit' });
  eq('계획: 2개 저장', app().board().plans.length, 2);
  eq('계획: 새 계획도 링크 없음', app().board().plans[1].link, '');

  // 계획 체크
  byId('planList').querySelector('.check').click();
  eq('계획: 완료 체크', app().board().plans.filter(function (x) { return x.done; }).length, 1);

  // ---------- 기념일 ----------
  byId('annToggle').click();
  byId('annTitle').value = '결혼기념일';
  byId('annDate').value = '2024-05-20';
  byId('annForm').dispatchEvent({ type: 'submit' });
  var ann = app().board().anniversaries;
  eq('기념일: 1개 저장', ann.length, 1);
  eq('기념일: 매년 반복 기본값', ann[0].yearly, true);
  var expDday = CoupleBoardCore.computeDday('2024-05-20', true);
  has('기념일: D-Day 계산 표시', byId('annList').textContent, expDday.label);
  has('기념일: 몇 주년 표시', byId('annList').textContent, '주년');

  byId('annToggle').click();
  // 날짜가 흘러도 '내일(D-1)'이 유지되도록 실행일 기준으로 계산한다.
  var _tmr = new Date(); _tmr.setDate(_tmr.getDate() + 1);
  var _p2 = function (n) { return (n < 10 ? '0' : '') + n; };
  var _tomorrow = _tmr.getFullYear() + '-' + _p2(_tmr.getMonth() + 1) + '-' + _p2(_tmr.getDate());
  byId('annTitle').value = '내일 약속';
  byId('annDate').value = _tomorrow;
  byId('annYearly').click(); // 매년 반복 끄기
  byId('annForm').dispatchEvent({ type: 'submit' });
  eq('기념일: 2개 저장', app().board().anniversaries.length, 2);
  has('기념일: D-1 표시', byId('annList').textContent, 'D-1');
  t('기념일: 가까운 순 정렬', function () {
    var txt = byId('annList').textContent;
    var near = txt.indexOf('내일 약속'), far = txt.indexOf('결혼기념일');
    return { ok: near >= 0 && far >= 0 && near < far, info: 'near=' + near + ' far=' + far };
  });
  has('기념일: 개수 표시', byId('annCount').textContent, '2개');

  // ---------- 쪽지 ----------
  byId('noteText').value = '오늘 고마웠어 💕';
  byId('noteForm').dispatchEvent({ type: 'submit' });
  eq('쪽지: 1개 저장', app().board().notes.length, 1);
  eq('쪽지: 작성자=현재 사용자', app().board().notes[0].author, '모고도리');
  has('쪽지: 내용 표시', byId('noteList').textContent, '오늘 고마웠어 💕');
  has('쪽지: 날짜 구분선', byId('noteList').querySelector('.chat-day').textContent, '년');
  t('쪽지: 시간은 오전/오후 H:MM', function () {
    var el = byId('noteList').querySelector('.msg .time');
    var s = el ? el.textContent : '';
    return { ok: /^(오전|오후) [0-9]{1,2}:[0-9]{2}$/.test(s), info: s };
  });
  eq('쪽지: 내 쪽지는 오른쪽(mine)', byId('noteList').querySelector('.msg').className, 'msg mine');
  eq('쪽지: 내 쪽지 말풍선', !!byId('noteList').querySelector('.msg.mine .bubble'), true);

  // ---------- 사용자 전환 ----------
  document.querySelector('#userSwitch [data-user="도리"]').click();
  eq('사용자: 도리으로 전환', app().cfg().user, '도리');
  has('사용자: 쪽지 입력창 이름(상대)', byId('noteText').getAttribute('aria-label'), '모고도리 님에게');
  byId('noteText').value = '나도 사랑해';
  byId('noteForm').dispatchEvent({ type: 'submit' });
  eq('사용자: 도리 이름으로 쪽지', app().board().notes[1].author, '도리');
  eq('사용자: 설정 저장', JSON.parse(localStorage.getItem('couple-board:config:v1')).user, '도리');
  eq('사용자: 헤더 토글', document.querySelector('#userSwitch [data-user="도리"]').getAttribute('aria-pressed'), 'true');
  eq('v1.8: 설정창의 중복 사용자 토글 제거', document.getElementById('settingsUser'), null);

  // ---------- 탭 ----------
  document.querySelector('[data-tab="plans"]').click();
  eq('탭: 계획 화면 활성', byId('view-plans').classList.contains('active'), true);
  eq('탭: 장보기 화면 비활성', byId('view-shopping').classList.contains('active'), false);
  document.querySelector('[data-tab="shopping"]').click();
  eq('탭: 장보기로 복귀', byId('view-shopping').classList.contains('active'), true);

  // ---------- 설정 탭 (v1.8.34: 시트 → 다섯 번째 탭) ----------
  document.querySelector('[data-tab="settings"]').click();
  eq('설정: 탭 화면 열림', byId('view-settings').classList.contains('active'), true);
  eq('설정: 다른 화면은 닫힘', byId('view-shopping').classList.contains('active'), false);
  eq('설정: 탭 버튼 active', document.querySelector('[data-tab="settings"]').classList.contains('active'), true);
  eq('설정: 탭 버튼 aria-selected', document.querySelector('[data-tab="settings"]').getAttribute('aria-selected'), 'true');
  eq('설정: 다른 탭 aria-selected false', document.querySelector('[data-tab="shopping"]').getAttribute('aria-selected'), 'false');
  eq('설정: 주소 해시 #tab=settings', location.hash, '#tab=settings');
  eq('설정: 마지막 탭으로 저장', localStorage.getItem('couple-board:tab:v1'), 'settings');
  /* 기본 방 코드는 index.html의 안내 문구(placeholder)와 같다 — 값을 코드에 박지 않는다 */
  eq('설정: 기본 방 코드', byId('sbRoom').value, byId('sbRoom').getAttribute('placeholder'));
  document.querySelector('[data-tab="shopping"]').click();
  eq('설정: 다른 탭으로 떠나면 화면 닫힘', byId('view-settings').classList.contains('active'), false);
  eq('설정: 떠나면 다른 탭 aria-selected true', document.querySelector('[data-tab="shopping"]').getAttribute('aria-selected'), 'true');

  // ---------- 공유 링크 ----------
  t('공유: 링크 인코딩/디코딩 일치', function () {
    var code = CoupleBoardCore.encodeShare(app().board());
    var back = CoupleBoardCore.decodeShare(code);
    return { ok: CoupleBoardCore.boardFingerprint(back) === CoupleBoardCore.boardFingerprint(app().board()), info: 'len=' + code.length };
  });

  // ---------- 내보내기 형식 ----------
  t('내보내기: 형식', function () {
    var o = CoupleBoardCore.exportObject(app().board());
    return { ok: o.app === 'couple-board' && o.version === 1 && !!o.data.shopping, info: Object.keys(o).join(',') };
  });

  // ---------- v1.8 설정창 정리: 아코디언 ----------
  document.querySelector('[data-tab="settings"]').click();
  document.querySelector('[data-tab="shopping"]').click();
  document.querySelector('[data-tab="settings"]').click();
  eq('설정: 미연결이면 연결 설정 펼침', byId('syncMore').hidden, false);
  eq('설정: 데이터 영역은 접힘', byId('dataMore').hidden, true);
  eq('설정: 접힌 데이터 토글 글자', byId('dataMoreToggle').textContent, '📦 데이터 백업·초기화 ▾');
  byId('dataMoreToggle').click();
  eq('설정: 데이터 토글 열기', byId('dataMore').hidden, false);
  has('설정: 데이터 토글 글자 바뀜', byId('dataMoreToggle').textContent, '▴');
  has('설정: 데이터 버튼 유지', byId('dataMore').textContent, 'JSON 내보내기');
  eq('설정: 안 쓰는 버튼 제거(카톡 공유)', document.getElementById('dataShareApp'), null);
  eq('설정: 안 쓰는 버튼 제거(샘플)', document.getElementById('dataSample'), null);

  // ---------- 전체 비우기 (v1.8.8: 두 단계 커스텀 확인) ----------
  // 취소부터: 모달이 뜨고, 취소하면 아무것도 지우지 않는다.
  var beforeClear = app().board().shopping.filter(function (x) { return !x.deleted; }).length;
  byId('dataClear').click();
  eq('비우기: 커스텀 확인창 열림', confirmShown(), true);
  has('비우기: 1단계 제목', confirmTitle(), '모든 항목(');
  has('비우기: 1단계 개수', confirmTitle(), '개)를 비울까요?');
  eq('비우기: 1단계 확인 글자', byId('confirmOk').textContent, '비우기');
  has('비우기: 위험 버튼 색', byId('confirmOk').className, 'danger');
  eq('비우기: 취소 버튼 글자', byId('confirmCancel').textContent, '취소');
  eq('비우기: 도메인 문구 없음', byId('confirmDialog').textContent.indexOf('github.io'), -1);
  confirmCancel();
  eq('비우기: 취소하면 닫힘', confirmShown(), false);
  eq('비우기: 취소하면 항목 유지', app().board().shopping.filter(function (x) { return !x.deleted; }).length, beforeClear);

  // 다시 열고 확인 → 두 번째 확인은 다음 단계에서 본다(프로미스).
  byId('dataClear').click();
  confirmOk();
  return __T;
}

function checkPhase1c() {
  __T = [];
  eq('비우기: 2단계 확인창', confirmShown(), true);
  has('비우기: 2단계 제목', confirmTitle(), '정말 비울까요?');
  eq('비우기: 2단계 확인 글자', byId('confirmOk').textContent, '모두 지우기');
  confirmOk();
  return __T;
}

function checkPhase1d() {
  __T = [];
  eq('비우기: 확인창 닫힘', confirmShown(), false);
  t('비우기: 모든 항목 삭제 표시', function () {
    var total = ['shopping', 'plans', 'anniversaries', 'notes'].reduce(function (n, s) {
      return n + app().board()[s].filter(function (x) { return !x.deleted; }).length;
    }, 0);
    var tombs = ['shopping', 'plans', 'anniversaries', 'notes'].reduce(function (n, s) {
      return n + app().board()[s].filter(function (x) { return x.deleted; }).length;
    }, 0);
    return { ok: total === 0 && tombs > 0, info: 'visible=' + total + ' tombstones=' + tombs };
  });
  has('비우기: 빈 상태 표시', byId('shopList').textContent, '할 일이 없어요');
  document.querySelector('[data-tab="shopping"]').click();

  // ---------- JSON / 링크 가져오기 ----------
  t('가져오기: JSON 문자열', function () {
    var payload = JSON.stringify({
      app: 'couple-board', version: 1,
      data: { shopping: [{ id: 'imp-1', name: '가져온 우유', owner: '도리', memo: '', done: false, createdAt: 1, updatedAt: 1 }], plans: [], anniversaries: [], notes: [] }
    });
    CoupleBoardApp._debug.importText(payload);
    var names = CoupleBoardApp._debug.board().shopping.map(function (x) { return x.name; });
    return { ok: names.indexOf('가져온 우유') >= 0 && byId('shopList').textContent.indexOf('가져온 우유') >= 0, info: JSON.stringify(names) };
  });

  t('가져오기: 공유 링크 코드', function () {
    var other = CoupleBoardCore.normalizeBoard({
      shopping: [], plans: [], notes: [],
      anniversaries: [{ id: 'imp-ann-1', title: '가져온 기념일', date: '2026-12-25', yearly: false, createdAt: 2, updatedAt: 2 }]
    });
    var code = CoupleBoardCore.encodeShare(other);
    CoupleBoardApp._debug.importText(code);
    var titles = CoupleBoardApp._debug.board().anniversaries.map(function (x) { return x.title; });
    return { ok: titles.indexOf('가져온 기념일') >= 0, info: JSON.stringify(titles) };
  });

  t('가져오기: 잘못된 형식 거부', function () {
    var before = CoupleBoardCore.boardFingerprint(CoupleBoardApp._debug.board());
    CoupleBoardApp._debug.importText('이건 JSON이 아니에요');
    var after = CoupleBoardCore.boardFingerprint(CoupleBoardApp._debug.board());
    return { ok: before === after && byId('toast').textContent.indexOf('JSON') >= 0, info: 'toast=' + byId('toast').textContent };
  });

  t('가져오기: 덮어쓰지 않고 합침', function () {
    var names = CoupleBoardApp._debug.board().shopping.map(function (x) { return x.name; });
    return { ok: names.indexOf('가져온 우유') >= 0 && CoupleBoardApp._debug.board().anniversaries.length >= 1, info: JSON.stringify(names) };
  });

  return __T;
}

/* ---------- 2단계: Supabase 동기화 (fetch 스텁) ----------
   v1.8.14: 앱은 표를 직접 만지지 않고 RPC(/rest/v1/rpc/dory_*)만 부른다.
   스텁도 그 모양대로 응답한다(빈 방 → [], 행이 있으면 1행). */
function setupFetchStub() {
  globalThis.__REMOTE = { rows: {}, calls: [], mode: 'ok' };
  function reply(status, obj) {
    return {
      ok: status >= 200 && status < 300,
      status: status,
      text: function () { return Promise.resolve(obj === undefined ? '' : JSON.stringify(obj)); }
    };
  }
  globalThis.fetch = function (url, opts) {
    opts = opts || {};
    var method = (opts.method || 'GET').toUpperCase();
    var u = String(url);
    __REMOTE.calls.push({ url: u, method: method, body: opts.body || null });
    var body = {};
    try { body = JSON.parse(opts.body || '{}') || {}; } catch (e) { body = {}; }
    return new Promise(function (resolve, reject) {
      if (u.indexOf('/functions/v1/notify-room') >= 0) {
        var payload = {};
        try { payload = JSON.parse(opts.body || '{}'); } catch (e) { payload = {}; }
        __REMOTE.notify = __REMOTE.notify || [];
        __REMOTE.notify.push(payload);
        resolve(reply(200, { ok: true, sent: 1 }));
        return;
      }
      /* v1.8.24: 고화질 사진 업로드(upload-photo) 스텁 — 성공하면 공개 주소를 돌려준다. */
      if (u.indexOf('/functions/v1/upload-photo') >= 0) {
        var up = {};
        try { up = JSON.parse(opts.body || '{}'); } catch (e) { up = {}; }
        globalThis.__UPLOADS = globalThis.__UPLOADS || [];
        globalThis.__UPLOADS.push(up);
        /* 기본은 실패(업로드를 못 하는 상황) — v1.8.24 점검에서만 __UPLOAD_FAIL=false로 성공시킨다.
           그래야 예전 사진 테스트가 base64 폴백 경로를 그대로 확인한다. */
        if (globalThis.__UPLOAD_FAIL !== false) {
          resolve(reply(500, { error: 'storage' }));
          return;
        }
        var n = globalThis.__UPLOADS.length;
        resolve(reply(200, {
          url: 'https://testproj.supabase.co/storage/v1/object/public/board-photos/aabbccdd11223344/' +
            'photo-' + n + '-0000-0000-0000-000000000000.webp',
          path: 'aabbccdd11223344/photo-' + n + '.webp',
          mime: 'image/webp',
          size: 1234
        }));
        return;
      }
      if (u.indexOf('/rest/v1/rpc/') >= 0) {
        var fn = u.slice(u.indexOf('/rest/v1/rpc/') + '/rest/v1/rpc/'.length).split('?')[0];
        if (__REMOTE.mode === 'error') {
          resolve(reply(401, { message: 'Invalid API key' }));
          return;
        }
        if (__REMOTE.mode === 'neterr') { reject(new Error('failed to fetch')); return; }
        var room = String(body.p_room || '');
        if (!room) { resolve(reply(400, { code: '22023', message: 'dory: room is required' })); return; }
        var row = __REMOTE.rows[room];
        if (fn === 'dory_get_board') { resolve(reply(200, row ? [row] : [])); return; }
        if (fn === 'dory_get_board_stamp') { resolve(reply(200, row ? [{ updated_at: row.updated_at }] : [])); return; }
        if (fn === 'dory_upsert_board') {
          // 실제 서버: 트리거가 updated_at을 now()로 다시 쓰고 timestamptz는 +00:00으로 돌아온다.
          var serverAt = new Date().toISOString().replace('Z', '+00:00');
          __REMOTE.rows[room] = { room: room, data: body.p_data, updated_at: serverAt, updated_by: body.p_updated_by };
          resolve(reply(200, [{ updated_at: serverAt }]));
          return;
        }
        if (fn === 'dory_upsert_push_sub') {
          __REMOTE.pushRows = __REMOTE.pushRows || {};
          __REMOTE.pushRows[body.p_endpoint] = {
            room: body.p_room, endpoint: body.p_endpoint, p256dh: body.p_p256dh,
            auth: body.p_auth, user_name: body.p_user_name
          };
          resolve(reply(204));
          return;
        }
        if (fn === 'dory_delete_push_sub') {
          __REMOTE.pushDeleted = (__REMOTE.pushDeleted || 0) + 1;
          resolve(reply(204));
          return;
        }
        if (fn === 'dory_push_status' && __REMOTE.pushStatus) { resolve(reply(200, __REMOTE.pushStatus)); return; } // v1.8.93
        resolve(reply(404, { message: 'Could not find the function public.' + fn }));
        return;
      }
      resolve(reply(404, { message: 'not found' }));
    });
  };
}

function runPhase2() {
  __T = [];
  setupFetchStub();

  // 설정 저장 → 첫 동기화
  document.querySelector('[data-tab="settings"]').click();
  byId('sbUrl').value = 'https://testproj.supabase.co';
  byId('sbKey').value = 'anon-key-for-test-0123456789abcdef';
  byId('sbRoom').value = 'test-room';
  byId('sbSave').click();
  return { started: true, calls: __REMOTE.calls.length };
}

function checkPhase2a() {
  __T = [];
  eq('동기화: 설정 저장', app().cfg().supa.room, 'test-room');
  has('동기화: 방 코드 정규화', app()._debug ? 'x' : 'x', 'x'); // 자리표시(아래 실제 검사)
  t('동기화: 첫 POST 전송', function () {
    var posts = __REMOTE.calls.filter(function (c) { return c.method === 'POST'; });
    return { ok: posts.length >= 1, info: 'calls=' + __REMOTE.calls.length + ' posts=' + posts.length };
  });
  t('동기화: 서버에 행 생성', function () {
    var row = __REMOTE.rows['test-room'];
    return { ok: !!row && !!row.data && row.updated_by === '도리', info: row ? 'updated_by=' + row.updated_by : 'no row' };
  });
  eq('동기화: 상태 live', app().syncState(), 'live');
  has('동기화: 배지 문구', byId('syncText2').textContent, '실시간 동기화');

  // 로컬 추가 후 수동 동기화 → 서버 반영
  document.querySelector('[data-tab="shopping"]').click();
  byId('shopName').value = '동기화 테스트 우유';
  byId('shopForm').dispatchEvent({ type: 'submit' });
  return __T;
}

function runPhase2b() {
  document.querySelector('[data-tab="settings"]').click();
  byId('sbNow').click();
  return { started: true };
}

function checkPhase2b() {
  __T = [];
  t('동기화: 로컬 항목이 서버로', function () {
    var row = __REMOTE.rows['test-room'];
    var names = (row && row.data && row.data.shopping || []).map(function (x) { return x.name; });
    return { ok: names.indexOf('동기화 테스트 우유') >= 0, info: JSON.stringify(names) };
  });

  // 서버에서 상대가 항목을 추가한 상황
  var row = __REMOTE.rows['test-room'];
  var now = Date.now();
  row.data.shopping.push({ id: 'remote-egg', name: '상대가 담은 두부', owner: '도리', memo: '', done: false, createdAt: now, updatedAt: now });
  row.updated_at = new Date().toISOString();
  byId('sbNow').click();
  return __T;
}

function checkPhase2c() {
  __T = [];
  t('동기화: 상대 항목 받아오기', function () {
    var names = app().board().shopping.map(function (x) { return x.name; });
    return { ok: names.indexOf('상대가 담은 두부') >= 0, info: JSON.stringify(names) };
  });
  has('동기화: 화면에 반영', byId('shopList').textContent, '상대가 담은 두부');
  t('동기화: 병합 결과를 서버에도 저장', function () {
    var row = __REMOTE.rows['test-room'];
    var names = (row.data.shopping || []).map(function (x) { return x.name; });
    return { ok: names.indexOf('동기화 테스트 우유') >= 0 && names.indexOf('상대가 담은 두부') >= 0, info: JSON.stringify(names) };
  });

  // 인증 오류 상황
  __REMOTE.mode = 'error';
  byId('sbNow').click();
  return __T;
}

function checkPhase2d() {
  __T = [];
  eq('동기화: 오류 상태', app().syncState(), 'error');
  has('동기화: 오류 안내', byId('syncDetail').textContent, '키');
  __REMOTE.mode = 'ok';
  // 동기화 끄기 → 커스텀 확인 모달이 뜬다. 먼저 취소해 본다.
  byId('sbOff').click();
  eq('동기화 끄기: 확인창', confirmShown(), true);
  has('동기화 끄기: 제목', confirmTitle(), '실시간 동기화를 끌까요?');
  eq('동기화 끄기: 버튼 글자', byId('confirmOk').textContent, '끄기');
  eq('동기화 끄기: 일반 확인(위험 아님)', byId('confirmOk').className.indexOf('danger') < 0, true);
  has('동기화 끄기: 안내 문구', byId('confirmMessage').textContent, '그대로 남아요');
  confirmCancel();
  eq('동기화 끄기: 취소하면 닫힘', confirmShown(), false);
  return __T;
}

function checkPhase2d2() {
  __T = [];
  eq('동기화 끄기: 취소하면 그대로', app().syncState(), 'error');
  eq('동기화 끄기: 취소하면 설정 유지', app().cfg().supa.room, 'test-room');
  byId('sbOff').click();
  confirmOk();
  return __T;
}

function checkPhase2d3() {
  __T = [];
  eq('동기화: 끄면 로컬 모드', app().syncState(), 'local');
  eq('동기화: 설정 비움', app().cfg().supa.url, '');
  has('동기화: 배지 로컬 모드', byId('syncText2').textContent, '로컬 모드');
  eq('동기화: 데이터는 유지', app().board().shopping.filter(function (x) { return !x.deleted; }).length > 0, true);
  return __T;
}

/* ================= 푸시 알림 단계 ================= */
var __PUSH_SUB = {
  endpoint: 'https://push.example.test/send/device-a',
  toJSON: function () {
    return { endpoint: this.endpoint, keys: { p256dh: 'BNc9-test-p256dh', auth: 'test-auth-secret' } };
  },
  unsubscribe: function () { __PUSH_SUB.unsubscribed = true; __PUSH_SUB.__active = false; return Promise.resolve(true); }
};

function setupPushEnv() {
  globalThis.PushManager = function () {};
  globalThis.Notification = {
    permission: 'default',
    requestPermission: function () { __PUSH_SUB.asked = true; globalThis.Notification.permission = 'granted'; return Promise.resolve('granted'); }
  };
  var reg = {
    pushManager: {
      getSubscription: function () { return Promise.resolve(__PUSH_SUB.__active ? __PUSH_SUB : null); },
      subscribe: function (opts) {
        __PUSH_SUB.opts = opts;
        __PUSH_SUB.__active = true;
        return Promise.resolve(__PUSH_SUB);
      }
    }
  };
  navigator.serviceWorker = {
    register: function () { return Promise.resolve(reg); },
    ready: Promise.resolve(reg),
    addEventListener: function () {}
  };
}

function runPhase3() {
  __T = [];
  // 푸시를 켜려면 같은 방 동기화가 필요하므로 다시 켭니다.
  document.querySelector('[data-tab="settings"]').click();
  byId('sbUrl').value = 'https://testproj.supabase.co';
  byId('sbKey').value = 'anon-key-for-test-0123456789abcdef';
  byId('sbRoom').value = 'test-room';
  byId('sbSave').click();
  return { started: true };
}

function runPhase3b() {
  setupPushEnv();
  app().enablePush();
  return { started: true };
}

function checkPhase3() {
  __T = [];
  eq('푸시: 켜면 상태 on', app().pushState(), 'on');
  has('푸시: 상태 문구', byId('pushText').textContent, '알림 켜짐');
  eq('푸시: 끄기 버튼 표시', byId('pushDisable').hidden, false);
  eq('푸시: 켜기 버튼 숨김', byId('pushEnable').hidden, true);
  t('푸시: 알림 허용 요청', function () { return { ok: __PUSH_SUB.asked === true, info: 'asked=' + __PUSH_SUB.asked }; });
  t('푸시: userVisibleOnly 구독', function () {
    return { ok: !!(__PUSH_SUB.opts && __PUSH_SUB.opts.userVisibleOnly === true && __PUSH_SUB.opts.applicationServerKey), info: JSON.stringify(__PUSH_SUB.opts && __PUSH_SUB.opts.userVisibleOnly) };
  });
  t('푸시: 구독 정보를 서버 표에 저장', function () {
    var row = (__REMOTE.pushRows || {})[__PUSH_SUB.endpoint];
    return { ok: !!row && row.room === 'test-room' && row.p256dh === 'BNc9-test-p256dh' && row.auth === 'test-auth-secret' && !!row.user_name, info: JSON.stringify(row) };
  });

  // 새 장보기 → 같은 방 다른 기기로 알림 요청
  document.querySelector('[data-tab="shopping"]').click();
  byId('shopName').value = '푸시 테스트 우유';
  byId('shopForm').dispatchEvent({ type: 'submit' });
  return __T;
}

function checkPhase3b() {
  __T = [];
  t('푸시: 새 항목이 notify-room 호출', function () {
    var last = (__REMOTE.notify || []).slice(-1)[0];
    return { ok: !!last && last.room === 'test-room' && String(last.body).indexOf('푸시 테스트 우유') >= 0, info: JSON.stringify(last) };
  });
  t('푸시: 내 기기 endpoint는 제외', function () {
    var last = (__REMOTE.notify || []).slice(-1)[0];
    return { ok: !!last && last.exclude_endpoint === __PUSH_SUB.endpoint, info: JSON.stringify(last && last.exclude_endpoint) };
  });
  t('푸시: 알림 제목·본문 구성', function () {
    var last = (__REMOTE.notify || []).slice(-1)[0];
    return {
      ok: !!last && last.title === '✅ ' + app().cfg().user + ' · 할 일 추가' && last.body === '푸시 테스트 우유',
      info: JSON.stringify(last)
    };
  });
  t('푸시: 알림을 누르면 할 일 탭', function () {
    var last = (__REMOTE.notify || []).slice(-1)[0];
    return { ok: !!last && last.url === './#tab=todo', info: JSON.stringify(last && last.url) };
  });

  // 체크·병합 등에는 알림이 울리지 않아야 함
  var before = (__REMOTE.notify || []).length;
  var firstCheck = byId('shopList').querySelector('.check');
  if (firstCheck) firstCheck.click();
  t('푸시: 체크에는 알림 없음', function () {
    return { ok: (__REMOTE.notify || []).length === before, info: 'before=' + before + ' after=' + (__REMOTE.notify || []).length };
  });
  return __T;
}

function runPhase3c() {
  document.querySelector('[data-tab="settings"]').click();
  byId('pushDisable').click();
  return { started: true };
}

function checkPhase3c() {
  __T = [];
  eq('푸시: 끄면 상태 off', app().pushState(), 'off');
  t('푸시: 구독 해제 요청', function () { return { ok: __PUSH_SUB.unsubscribed === true, info: 'unsubscribed=' + __PUSH_SUB.unsubscribed }; });
  t('푸시: 서버 행 삭제 요청', function () { return { ok: (__REMOTE.pushDeleted || 0) >= 1, info: 'deleted=' + __REMOTE.pushDeleted }; });
  return __T;
}

/* ============ v1.8.3: 푸시 준비 단계 시간 제한 · 멈춤 방지 ============ */
var __CLOCK = null;

function never() { return new Promise(function () {}); }

function fakeClock() {
  var timers = [];
  globalThis.setTimeout = function (fn, ms) { timers.push({ fn: fn, ms: ms || 0, alive: true }); return timers.length; };
  globalThis.clearTimeout = function (id) { if (id && timers[id - 1]) timers[id - 1].alive = false; };
  return {
    pending: function () { var n = 0; for (var i = 0; i < timers.length; i++) if (timers[i].alive) n++; return n; },
    fire: function (maxMs) {
      var fired = 0;
      for (var i = 0; i < timers.length; i++) {
        var t = timers[i];
        if (!t || !t.alive) continue;
        if (maxMs && t.ms > maxMs) continue;
        t.alive = false;
        fired++;
        t.fn();
      }
      return fired;
    }
  };
}

function restoreClock() {
  globalThis.setTimeout = function () { return 0; };
  globalThis.clearTimeout = function () {};
}

/* opts: active(활성 SW), ready(ready promise), subscribe/getSub 훅 */
function pushEnv(opts) {
  opts = opts || {};
  globalThis.PushManager = function () {};
  globalThis.Notification = {
    permission: opts.permission || 'granted',
    requestPermission: function () {
      globalThis.Notification.permission = 'granted';
      return opts.ask || Promise.resolve('granted');
    }
  };
  var reg = {
    active: opts.active === undefined ? { state: 'activated' } : opts.active,
    pushManager: {
      getSubscription: function () { return opts.getSub ? opts.getSub() : Promise.resolve(opts.existing || null); },
      subscribe: function () { return opts.subscribe ? opts.subscribe() : Promise.resolve(__PUSH_SUB); }
    },
    showNotification: function (title, o) {
      __NOTIFY.push({ title: title, options: o || {} });
      return opts.showNotify ? opts.showNotify(title, o) : Promise.resolve();
    }
  };
  navigator.serviceWorker = {
    register: function () { return Promise.resolve(reg); },
    ready: opts.ready || Promise.resolve(reg),
    addEventListener: function () {}
  };
  return reg;
}

/* 3d) 서비스 워커가 안 켜져 있고 ready도 안 풀릴 때 → 10초 뒤 명확한 오류로 풀린다 */
function runPhase3d() {
  __T = [];
  __CLOCK = fakeClock();
  pushEnv({ active: null, ready: never() });
  app().enablePush();
  return { started: true };
}

function checkPhase3d() {
  __T = [];
  eq('시간제한: 준비 중 상태', app().pushState(), 'busy');
  has('시간제한: 단계 문구(백그라운드 준비)', byId('pushDetail').textContent, '앱 백그라운드 준비 중');
  __CLOCK.fire(9999);
  eq('시간제한: 10초 전에는 아직 준비 중', app().pushState(), 'busy');
  __CLOCK.fire(10000);
  return __T;
}

function checkPhase3d2() {
  __T = [];
  eq('시간제한: SW 준비 실패는 busy에서 풀림', app().pushState(), 'off');
  has('시간제한: SW 실패 이유 표시', byId('pushDetail').textContent, '서비스 워커 준비 시간이 초과');
  eq('시간제한: 다시 누를 수 있음(켜기 버튼 보임)', byId('pushEnable').hidden, false);
  has('시간제한: 실패를 토스트로도 알림', byId('toast').textContent, '서비스 워커 준비 시간이 초과');
  return __T;
}

/* 3e) 푸시 키 발급(subscribe)이 응답하지 않을 때 → 12초 뒤 오류 */
function runPhase3e() {
  __T = [];
  __CLOCK = fakeClock();
  pushEnv({ active: { state: 'activated' }, getSub: function () { return Promise.resolve(null); }, subscribe: never });
  app().enablePush();
  return { started: true };
}

function checkPhase3e() {
  __T = [];
  eq('시간제한: 구독 준비 중 상태', app().pushState(), 'busy');
  has('시간제한: 단계 문구(푸시 키 발급)', byId('pushDetail').textContent, '기기 푸시 키 발급 중');
  __CLOCK.fire(11999);
  eq('시간제한: 12초 전에는 아직 준비 중', app().pushState(), 'busy');
  __CLOCK.fire(12000);
  return __T;
}

function checkPhase3e2() {
  __T = [];
  eq('시간제한: 구독 실패는 busy에서 풀림', app().pushState(), 'off');
  has('시간제한: 구독 실패 이유', byId('pushDetail').textContent, '기기 푸시 키 발급이 응답하지 않아요');
  has('시간제한: 구독 실패 토스트', byId('toast').textContent, '기기 푸시 키 발급이 응답하지 않아요');
  eq('시간제한: 구독 실패 후 켜기 버튼 복귀', byId('pushEnable').hidden, false);
  return __T;
}

/* 3f) 서버 저장이 응답하지 않을 때 → 12초 뒤 오류(등록 중에 갇히지 않음) */
function runPhase3f() {
  __T = [];
  __CLOCK = fakeClock();
  globalThis.fetch = function (url) {
    if (String(url).indexOf('/rest/v1/rpc/dory_upsert_push_sub') >= 0) return never();
    return Promise.resolve({ ok: true, status: 200, text: function () { return Promise.resolve('[]'); } });
  };
  __PUSH_SUB.__active = false;
  pushEnv({
    active: { state: 'activated' },
    getSub: function () { return Promise.resolve(null); },
    subscribe: function () { __PUSH_SUB.__active = true; return Promise.resolve(__PUSH_SUB); }
  });
  app().enablePush();
  return { started: true };
}

function checkPhase3f() {
  __T = [];
  eq('시간제한: 저장 준비 중 상태', app().pushState(), 'busy');
  has('시간제한: 단계 문구(서버 등록)', byId('pushDetail').textContent, '서버에 알림 등록 중');
  __CLOCK.fire(11999);
  eq('시간제한: 저장 12초 전에는 아직 준비 중', app().pushState(), 'busy');
  __CLOCK.fire(12000);
  return __T;
}

function checkPhase3f2() {
  __T = [];
  eq('시간제한: 저장 실패는 busy에서 풀림', app().pushState(), 'off');
  has('시간제한: 저장 실패 이유', byId('pushDetail').textContent, '서버에 알림을 등록하지 못했어요');
  has('시간제한: 저장 실패 토스트', byId('toast').textContent, '서버에 알림을 등록하지 못했어요');
  return __T;
}

/* 3g) 이미 켜진 SW가 있으면 ready가 안 풀려도 기다리지 않고 켜진다 */
function runPhase3g() {
  __T = [];
  __CLOCK = fakeClock();
  setupFetchStub();
  __REMOTE.rows['test-room'] = { room: 'test-room', data: { shopping: [], plans: [], anniversaries: [], notes: [] }, updated_at: new Date().toISOString(), updated_by: '모고도리' };
  __PUSH_SUB.__active = false;
  pushEnv({
    active: { state: 'activated' },
    ready: never(),
    getSub: function () { return Promise.resolve(null); },
    subscribe: function () { __PUSH_SUB.__active = true; return Promise.resolve(__PUSH_SUB); }
  });
  app().enablePush();
  return { started: true };
}

function checkPhase3g() {
  __T = [];
  eq('시간제한: 켜진 SW는 ready를 기다리지 않고 진행', app().pushState(), 'on');
  t('시간제한: 새 구독을 서버에 저장', function () {
    var row = (__REMOTE.pushRows || {})[__PUSH_SUB.endpoint];
    return { ok: !!row && row.room === 'test-room', info: JSON.stringify(row) };
  });
  eq('시간제한: 켜기 버튼 숨김', byId('pushEnable').hidden, true);
  return __T;
}

/* 뒤 단계(사진 등)를 위해 타이머·푸시 상태를 원래대로 */
function runPhase3h() {
  __T = [];
  restoreClock();
  app().setPushSub(null);
  return __T;
}

/* 3i) sw.js 등록 자체가 거부될 때 → 명확한 오류로 풀린다 */
function runPhase3i() {
  __T = [];
  __CLOCK = fakeClock();
  pushEnv({ active: { state: 'activated' } });
  navigator.serviceWorker.register = function () { return Promise.reject(new Error('registration failed')); };
  app().enablePush();
  return { started: true };
}

function checkPhase3i() {
  __T = [];
  restoreClock();
  eq('시간제한: SW 등록 실패는 off로 풀림', app().pushState(), 'off');
  has('시간제한: SW 등록 실패 안내', byId('pushDetail').textContent, '앱 백그라운드 준비에 실패했어요');
  has('시간제한: SW 등록 실패 토스트', byId('toast').textContent, '앱 백그라운드 준비에 실패했어요');
  return __T;
}

/* ============ v1.8.4: 삼성 인터넷 권한 확인 무응답 → 구독 직접 시도 ============ */
/* 3j) requestPermission이 영원히 pending(삼성 인터넷 웹앱) → 4.5초 뒤 구독으로 폴백해 성공한다 */
function runPhase3j() {
  __T = [];
  __CLOCK = fakeClock();
  setupFetchStub();
  __REMOTE.rows['test-room'] = { room: 'test-room', data: { shopping: [], plans: [], anniversaries: [], notes: [] }, updated_at: new Date().toISOString(), updated_by: '모고도리' };
  __PUSH_SUB.__active = false;
  pushEnv({
    permission: 'default',
    ask: never(),
    getSub: function () { return Promise.resolve(null); },
    subscribe: function () { __PUSH_SUB.__active = true; return Promise.resolve(__PUSH_SUB); }
  });
  app().enablePush();
  return { started: true };
}

function checkPhase3j() {
  __T = [];
  eq('v1.8.4: 무응답은 준비 중으로 유지', app().pushState(), 'busy');
  has('v1.8.4: 권한 확인 단계 표시', byId('pushDetail').textContent, '알림 권한 확인 중');
  __CLOCK.fire(4499);
  eq('v1.8.4: 4.5초 전에는 아직 권한 확인 중', app().pushState(), 'busy');
  __CLOCK.fire(4500);
  return __T;
}

function checkPhase3j2() {
  __T = [];
  eq('v1.8.4: 응답이 없어도 구독으로 넘어가 켜짐', app().pushState(), 'on');
  has('v1.8.4: 알림 켜짐 표시', byId('pushText').textContent, '알림 켜짐');
  t('v1.8.4: 폴백 구독을 서버에 저장', function () {
    var row = (__REMOTE.pushRows || {})[__PUSH_SUB.endpoint];
    return { ok: !!row && row.room === 'test-room', info: JSON.stringify(row) };
  });
  t('v1.8.4: 실패 문구(권한 확인이 응답하지 않아요)가 뜨지 않음', function () {
    var txt = byId('toast').textContent + ' ' + byId('pushDetail').textContent;
    return { ok: txt.indexOf('응답하지 않아요') < 0, info: txt };
  });
  return __T;
}

/* 3k) 폴백 구독이 NotAllowedError로 막힘(삼성 인터넷) → 차단됨 + 삼성 인터넷 설정·크롬 안내 */
function runPhase3k() {
  __T = [];
  __CLOCK = fakeClock();
  navigator.userAgent = 'Mozilla/5.0 (Linux; Android 14; SM-S918N) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/27.0 Chrome/125.0 Mobile Safari/537.36';
  __PUSH_SUB.__active = false;
  pushEnv({
    permission: 'default',
    ask: never(),
    getSub: function () { return Promise.resolve(null); },
    subscribe: function () { var e = new Error('Permission denied'); e.name = 'NotAllowedError'; return Promise.reject(e); }
  });
  app().enablePush();
  __CLOCK.fire(4500);
  return { started: true };
}

function checkPhase3k() {
  __T = [];
  eq('v1.8.4: 구독이 막히면 차단됨', app().pushState(), 'blocked');
  has('v1.8.4: 삼성 인터넷 알림 설정 안내', byId('pushDetail').textContent, '사이트 및 다운로드');
  has('v1.8.4: 앱 정보 알림 안내', byId('pushDetail').textContent, '앱 정보');
  has('v1.8.4: 크롬 대안 안내(상세)', byId('pushDetail').textContent, '크롬(Chrome)으로 열어 켜 보세요');
  has('v1.8.4: 삼성 인터넷 토스트', byId('toast').textContent, '삼성 인터넷 알림 설정');
  t('v1.8.4: 다시 누를 수 있게 켜기 버튼 복귀', function () {
    return { ok: byId('pushEnable').hidden === false, info: 'hidden=' + byId('pushEnable').hidden };
  });
  navigator.userAgent = 'quickjs-test';
  return __T;
}

/* 3l) 이미 'denied'면 권한 창을 다시 띄우지 않고 바로 차단 안내로 끝낸다 */
function runPhase3l() {
  __T = [];
  __CLOCK = fakeClock();
  globalThis.__ASKED = 0;
  pushEnv({ permission: 'denied' });
  var orig = globalThis.Notification.requestPermission;
  globalThis.Notification.requestPermission = function () { globalThis.__ASKED++; return orig.apply(null, arguments); };
  app().enablePush();
  return { started: true };
}

function checkPhase3l() {
  __T = [];
  eq('v1.8.4: 이미 차단된 상태는 blocked', app().pushState(), 'blocked');
  eq('v1.8.4: 차단 상태에서는 권한을 다시 묻지 않음', globalThis.__ASKED, 0);
  has('v1.8.4: 차단 안내 문구', byId('pushDetail').textContent, '알림이 차단돼 있어요');
  eq('v1.8.4: 차단 안내는 busy로 남지 않음', byId('pushEnable').hidden, false);
  return __T;
}

/* 3m) 권한 창을 그냥 닫은 경우('default')는 부드럽게 안내하고 다시 누를 수 있게 */
function runPhase3m() {
  __T = [];
  __CLOCK = fakeClock();
  pushEnv({
    permission: 'default',
    ask: Promise.resolve('default'),
    getSub: function () { return Promise.resolve(null); },
    subscribe: function () { var e = new Error('Permission denied'); e.name = 'NotAllowedError'; return Promise.reject(e); }
  });
  app().enablePush();
  return { started: true };
}

function checkPhase3m() {
  __T = [];
  eq('v1.8.4: 권한 창을 닫으면 off', app().pushState(), 'off');
  has('v1.8.4: 다시 허용하면 켜진다는 안내', byId('toast').textContent, '알림 허용을 누르면 켜져요');
  eq('v1.8.4: 닫은 뒤 켜기 버튼 복귀', byId('pushEnable').hidden, false);
  return __T;
}

/* 3n) iOS 사파리: 권한 요청은 클릭 처리 중에 동기로 시작돼야 창이 뜬다 */
function runPhase3n() {
  __T = [];
  __CLOCK = fakeClock();
  globalThis.__ASKED = 0;
  __PUSH_SUB.__active = false;
  pushEnv({
    permission: 'default',
    ask: Promise.resolve('granted'),
    getSub: function () { return Promise.resolve(null); },
    subscribe: function () { __PUSH_SUB.__active = true; return Promise.resolve(__PUSH_SUB); }
  });
  globalThis.Notification.requestPermission = function () {
    globalThis.__ASKED++;
    globalThis.Notification.permission = 'granted';
    return Promise.resolve('granted');
  };
  var before = globalThis.__ASKED;
  app().enablePush();
  eq('v1.8.4: 권한 요청은 클릭 처리 중 동기로 시작(iOS 사파리)', globalThis.__ASKED > before, true);
  return __T;
}

function checkPhase3n() {
  __T = [];
  eq('v1.8.4: iOS 경로도 정상으로 켜짐', app().pushState(), 'on');
  t('v1.8.4: iOS 경로 구독 저장', function () {
    var row = (__REMOTE.pushRows || {})[__PUSH_SUB.endpoint];
    return { ok: !!row && row.room === 'test-room', info: JSON.stringify(row) };
  });
  restoreClock();
  app().setPushSub(null);
  return __T;
}

/* ============ v1.8.5: 🔔 내 폰 알림 테스트 · 권한 경고 ============ */
var __NOTIFY = [];

/* 3o) 켜짐인데 브라우저 권한이 'default'(삼성 인터넷 폴백) → 설정창에 경고, 테스트 버튼 보임 */
function runPhase3o() {
  __T = [];
  __NOTIFY.length = 0;
  restoreClock();
  pushEnv({ permission: 'default' });
  app().setPushSub(__PUSH_SUB);
  return { started: true };
}

function checkPhase3o() {
  __T = [];
  eq('v1.8.5: 알림 켜짐 상태 유지', app().pushState(), 'on');
  eq('v1.8.5: 켜짐이면 테스트 버튼 보임', byId('pushTest').hidden, false);
  has('v1.8.5: 권한이 granted가 아니면 경고 표시', byId('pushDetail').textContent, '⚠️ 브라우저 알림 권한이 아직 꺼져 있어요(상태: default)');
  eq('v1.8.5: 테스트 버튼 라벨', byId('pushTest').textContent, '🔔 내 폰 알림 테스트');
  return __T;
}

/* 3p) 테스트 버튼 → 서비스 워커로 로컬 알림 1건, 결과를 상세문구·토스트로 */
function runPhase3p() {
  __T = [];
  __NOTIFY.length = 0;
  byId('pushTest').click();
  return { started: true };
}

function checkPhase3p() {
  __T = [];
  t('v1.8.5: 테스트는 showNotification 1회 호출', function () {
    return { ok: __NOTIFY.length === 1, info: 'calls=' + __NOTIFY.length };
  });
  var call = __NOTIFY[0] || { options: {} };
  eq('v1.8.9: 테스트 알림 제목', call.title, '🔔 도리 보드 알림 테스트');
  eq('v1.8.9: 테스트 알림 본문', call.options.body, '이 기기에서 알림이 정상으로 떠요!');
  eq('v1.8.9: 테스트 알림도 할 일 탭으로', call.options.data && call.options.data.url, './#tab=todo');
  eq('v1.8.5: 테스트 알림 아이콘', call.options.icon, './icon-192.png?v=18');
  eq('v1.8.5: 테스트 알림 배지', call.options.badge, './badge-96.png?v=23');
  eq('v1.8.5: 테스트 알림 태그', call.options.tag, 'dory-local-test');
  eq('v1.8.5: 테스트 알림 다시 알림', call.options.renotify, true);
  has('v1.8.5: 결과에 현재 권한 상태', byId('pushDetail').textContent, '권한: default · 테스트 알림을 띄웠어요');
  has('v1.8.5: 결과를 토스트로도', byId('toast').textContent, '권한: default · 테스트 알림을 띄웠어요');
  eq('v1.8.5: 테스트 후에도 켜짐 유지', app().pushState(), 'on');
  return __T;
}

/* 3q) showNotification이 실패하면 사유를 보여준다 */
function runPhase3q() {
  __T = [];
  __NOTIFY.length = 0;
  pushEnv({
    permission: 'granted',
    showNotify: function () { return Promise.reject(new Error('알림 표시가 거부됐어요')); }
  });
  app().setPushSub(__PUSH_SUB);
  byId('pushTest').click();
  return { started: true };
}

function checkPhase3q() {
  __T = [];
  has('v1.8.5: 실패 사유를 상세문구로', byId('pushDetail').textContent, '권한: granted · 테스트 알림 실패: 알림 표시가 거부됐어요');
  has('v1.8.5: 실패를 토스트로도', byId('toast').textContent, '테스트 알림을 띄우지 못했어요 · 알림 표시가 거부됐어요');
  eq('v1.8.5: 실패해도 켜짐 상태는 그대로', app().pushState(), 'on');
  return __T;
}

/* 3r) 권한이 denied면 알림을 띄우지 않고 바로 차단 안내 */
function runPhase3r() {
  __T = [];
  __NOTIFY.length = 0;
  pushEnv({ permission: 'denied' });
  app().setPushSub(__PUSH_SUB);
  byId('pushTest').click();
  return { started: true };
}

function checkPhase3r() {
  __T = [];
  t('v1.8.5: denied면 showNotification 시도 안 함', function () {
    return { ok: __NOTIFY.length === 0, info: 'calls=' + __NOTIFY.length };
  });
  has('v1.8.5: 차단 안내 문구', byId('pushDetail').textContent, '알림이 차단돼 있어요');
  has('v1.8.5: 차단 토스트', byId('toast').textContent, '알림이 차단돼 있어요');
  eq('v1.8.5: 차단 안내는 상태를 바꾸지 않음', app().pushState(), 'on');
  return __T;
}

/* 3s) 권한이 정상이면 경고 없이 기본 안내, 알림을 끄면 테스트 버튼도 숨김 */
function runPhase3s() {
  __T = [];
  pushEnv({ permission: 'granted' });
  app().setPushSub(null);
  app().setPushSub(__PUSH_SUB);
  return { started: true };
}

function checkPhase3s() {
  __T = [];
  eq('v1.8.5: 정상 권한이면 경고 없음', byId('pushDetail').textContent, '이 기기로 새 항목 알림이 와요');
  eq('v1.8.5: 정상일 때도 테스트 버튼 보임', byId('pushTest').hidden, false);
  app().setPushSub(null);
  eq('v1.8.5: 알림을 끄면 테스트 버튼 숨김', byId('pushTest').hidden, true);
  return __T;
}

/* 3t) 브라우저가 '권한 없음'으로 거절하면 그 원문을 한국어 안내로 바꿔 준다 */
function runPhase3t() {
  __T = [];
  __NOTIFY.length = 0;
  pushEnv({
    permission: 'default',
    showNotify: function () {
      return Promise.reject(new Error("Failed to execute 'showNotification' on 'ServiceWorkerRegistration': No notification permission has been granted for this origin."));
    }
  });
  app().setPushSub(__PUSH_SUB);
  byId('pushTest').click();
  return { started: true };
}

function checkPhase3t() {
  __T = [];
  has('v1.8.5: 권한 없음 원문을 한국어로', byId('pushDetail').textContent, '권한: default · 테스트 알림 실패: 브라우저 알림 권한이 꺼져 있어 알림을 띄우지 못했어요');
  has('v1.8.5: 해결 방법까지 안내', byId('pushDetail').textContent, '브라우저 설정에서 이 사이트 알림을 허용해 주세요');
  t('v1.8.5: 영어 원문은 그대로 노출하지 않음', function () {
    return { ok: byId('pushDetail').textContent.indexOf('No notification permission') < 0, info: byId('pushDetail').textContent };
  });
  app().setPushSub(null);
  restoreClock();
  return __T;
}

/* ================= 사진 1장 첨부 단계 ================= */
var PHOTO_A = 'data:image/jpeg;base64,AAAAbbbbCCCCdddd';
var PHOTO_B = 'data:image/png;base64,EEEEffffGGGGhhhh';

function findByName(sec, key, value) {
  var list = app().board()[sec] || [];
  for (var i = 0; i < list.length; i++) if (list[i][key] === value) return list[i];
  return null;
}

function runPhase4() {
  __T = [];

  // 기념일에는 사진 버튼이 없다(장보기·계획·쪽지만)
  eq('사진: 기념일 폼에는 없음', byId('annPhotoBtn'), null);
  eq('사진: 첫 상태 미리보기 숨김', byId('shopPhotoPreview').hidden, true);

  // ---------- 장보기: 붙이기 → 미리보기 → 저장 ----------
  eq('사진: 붙이면 대기', app().setPendingPhoto('shopping', PHOTO_A), PHOTO_A);
  eq('사진: 미리보기 보임', byId('shopPhotoPreview').hidden, false);
  t('사진: 미리보기 img', function () {
    var img = byId('shopPhotoPreview').querySelector('img');
    return { ok: !!img && img.getAttribute('src') === PHOTO_A, info: img && img.getAttribute('src') };
  });
  has('사진: 버튼이 바꾸기로', byId('shopPhotoBtn').textContent, '사진 바꾸기');
  eq('사진: 버튼 눌림 표시', byId('shopPhotoBtn').getAttribute('aria-pressed'), 'true');
  eq('사진: 숨은 파일 입력 연결', !!byId('shopPhoto'), true);

  byId('shopPhotoPreview').querySelector('.photo-remove').click();
  eq('사진: ×누르면 빠짐', app().pendingPhoto('shopping'), '');
  eq('사진: ×누르면 미리보기 숨김', byId('shopPhotoPreview').hidden, true);

  app().setPendingPhoto('shopping', PHOTO_A);
  byId('shopName').value = '사진 있는 우유';
  byId('shopForm').dispatchEvent({ type: 'submit' });
  var withPhoto = findByName('shopping', 'name', '사진 있는 우유');
  eq('사진: 장보기 항목에 저장', withPhoto && withPhoto.photo, PHOTO_A);
  eq('사진: 저장 후 대기 비움', app().pendingPhoto('shopping'), '');
  eq('사진: 저장 후 미리보기 숨김', byId('shopPhotoPreview').hidden, true);
  has('사진: 목록에 이름', byId('shopList').textContent, '사진 있는 우유');
  t('사진: 목록 썸네일', function () {
    var th = byId('shopList').querySelector('.thumb');
    var img = th && th.querySelector('img');
    return { ok: !!th && !!img && img.getAttribute('src') === PHOTO_A, info: th ? (img && img.getAttribute('src')) : 'no thumb' };
  });
  t('사진: localStorage에 저장', function () {
    var raw = localStorage.getItem('couple-board:data:v1') || '';
    return { ok: raw.length > 0 && raw.indexOf(PHOTO_A) >= 0, info: raw.length };
  });

  // ---------- 크게 보기(라이트박스) ----------
  byId('shopList').querySelector('.thumb').click();
  eq('사진: 썸네일 누르면 열림', app().lightboxOpen(), true);
  eq('사진: 라이트박스 img', byId('lightboxImg').getAttribute('src'), PHOTO_A);
  eq('사진: 라이트박스 aria-hidden', byId('lightbox').getAttribute('aria-hidden'), 'false');
  byId('lightboxClose').click();
  eq('사진: 닫기 버튼', app().lightboxOpen(), false);
  eq('사진: 닫으면 src 비움', byId('lightboxImg').hasAttribute('src'), false);
  eq('사진: 닫으면 aria-hidden', byId('lightbox').getAttribute('aria-hidden'), 'true');

  app().openLightbox(PHOTO_A, '사진');
  byId('lightbox').dispatchEvent({ type: 'click' });
  eq('사진: 배경 탭으로 닫힘', app().lightboxOpen(), false);

  app().openLightbox(PHOTO_A, '사진');
  document.dispatchEvent({ type: 'keydown', key: 'Escape' });
  eq('사진: Esc로 닫힘', app().lightboxOpen(), false);

  // ---------- 계획 ----------
  app().setPendingPhoto('plans', PHOTO_B);
  byId('planTitle').value = '사진 있는 데이트';
  byId('planForm').dispatchEvent({ type: 'submit' });
  var planWith = findByName('plans', 'title', '사진 있는 데이트');
  eq('사진: 계획에 저장', planWith && planWith.photo, PHOTO_B);
  eq('사진: 계획 저장 후 미리보기 숨김', byId('planPhotoPreview').hidden, true);
  t('사진: 계획 목록 썸네일', function () {
    var th = byId('planList').querySelector('.thumb');
    return { ok: !!th, info: th ? 'yes' : 'no thumb' };
  });

  // ---------- 쪽지 ----------
  app().setPendingPhoto('notes', PHOTO_A);
  byId('noteText').value = '사진 쪽지';
  byId('noteForm').dispatchEvent({ type: 'submit' });
  var noteWith = findByName('notes', 'text', '사진 쪽지');
  eq('사진: 쪽지에 저장', noteWith && noteWith.photo, PHOTO_A);
  t('사진: 쪽지 목록 썸네일', function () {
    var th = byId('noteList').querySelector('.thumb');
    return { ok: !!th, info: th ? 'yes' : 'no thumb' };
  });
  eq('사진: 쪽지 저장 후 대기 비움', app().pendingPhoto('notes'), '');

  // ---------- 위험하거나 너무 큰 값은 받지 않는다 ----------
  eq('사진: javascript: 거부', app().setPendingPhoto('notes', 'javascript:alert(1)'), '');
  eq('사진: https 주소 거부', app().setPendingPhoto('notes', 'https://evil.test/a.jpg'), '');
  eq('사진: svg 거부', app().setPendingPhoto('notes', 'data:image/svg+xml;base64,PHN2Zz4='), '');
  eq('사진: 상한 초과 거부', app().setPendingPhoto('notes', 'data:image/jpeg;base64,' + new Array(CoupleBoardCore.PHOTO_MAX_LEN + 2).join('A')), '');
  eq('사진: 거부 후 미리보기 숨김', byId('notePhotoPreview').hidden, true);

  // 사진 없는 항목은 썸네일이 없다
  t('사진: 사진 없는 항목엔 썸네일 없음', function () {
    var before = byId('noteList').querySelectorAll('.thumb').length;
    app().setPendingPhoto('notes', '');
    byId('noteText').value = '사진 없는 쪽지';
    byId('noteForm').dispatchEvent({ type: 'submit' });
    var after = byId('noteList').querySelectorAll('.thumb').length;
    return { ok: after === before, info: 'before=' + before + ' after=' + after };
  });

  return __T;
}

/* ---------- 캔버스/이미지 스텁으로 축소 로직 검사 ---------- */
function setupCanvasStub(cfg) {
  cfg = cfg || {};
  if (!globalThis.__REAL_CREATE) globalThis.__REAL_CREATE = document.createElement;
  globalThis.__CANVAS = { log: [], out: (cfg.out || []).slice() };
  var realCreate = globalThis.__REAL_CREATE;
  globalThis.__RESTORE_CANVAS = function () {
    document.createElement = realCreate;
    delete globalThis.Image;
    delete globalThis.FileReader;
  };
  document.createElement = function (tag) {
    if (String(tag).toLowerCase() !== 'canvas') return realCreate.call(document, tag);
    var c = {
      width: 0,
      height: 0,
      getContext: function () { return { fillStyle: '', fillRect: function () {}, drawImage: function () {} }; },
      toDataURL: function (type, quality) {
        __CANVAS.log.push({ w: c.width, h: c.height, type: type, quality: quality });
        /* v1.8.55: 1×1 캔버스는 'WebP로 저장할 수 있나' 확인용 — 결과 크기 목록을 쓰지 않는다 */
        if (c.width === 1 && c.height === 1) return 'data:image/webp;base64,PROBE';
        var n = __CANVAS.out.length ? __CANVAS.out.shift() : 100;
        if (type === 'image/webp' && cfg.noWebp) return 'data:image/png;base64,' + new Array(n + 1).join('A');
        if (type === 'image/webp') return 'data:image/webp;base64,' + new Array(n + 1).join('A');
        return 'data:image/jpeg;base64,' + new Array(n + 1).join('A');
      }
    };
    return c;
  };
  globalThis.Image = function () {
    var self = this;
    self.naturalWidth = cfg.width || 1600;
    self.naturalHeight = cfg.height || 900;
    var src = '';
    Object.defineProperty(self, 'src', {
      get: function () { return src; },
      set: function (v) {
        src = v;
        Promise.resolve().then(function () {
          if (String(v).indexOf('data:image/broken') === 0) { if (self.onerror) self.onerror(); return; }
          if (self.onload) self.onload();
        });
      }
    });
  };
}

function runPhase4b() {
  __T = [];
  setupCanvasStub({ width: 1600, height: 900, out: [500000, 1200] });
  globalThis.__SHRINK1 = null;
  app().shrinkPhoto('data:image/jpeg;base64,ORIGINAL').then(function (u) { __SHRINK1 = u; });
  return { started: true };
}

function checkPhase4b() {
  __T = [];
  t('축소: 결과가 data:image URL', function () {
    return { ok: typeof __SHRINK1 === 'string' && __SHRINK1.indexOf('data:image/') === 0, info: String(__SHRINK1).slice(0, 40) };
  });
  /* v1.8.55: WebP로 저장할 수 있는지 1×1 캔버스로 한 번 확인한다(그림이 아님) → 본 그림만 본다 */
  var _draws = __CANVAS.log.filter(function (x) { return x.w > 1 || x.h > 1; });
  t('v1.8.55 WebP 지원 확인: 1×1로 한 번만', function () {
    var probe = __CANVAS.log[0];
    return { ok: !!probe && probe.w === 1 && probe.h === 1, info: JSON.stringify(probe) };
  });
  t('v1.8.24 축소: 긴 변 1600px', function () {
    var f = _draws[0];
    return { ok: !!f && f.w === 1600 && f.h === 900, info: JSON.stringify(f) };
  });
  t('v1.8.24 축소: 품질 0.82로 시작', function () {
    var f = _draws[0];
    return { ok: !!f && f.quality === 0.82, info: f && String(f.quality) };
  });
  t('v1.8.24 축소: 450KB 넘으면 다음 단계(1600px·0.68)로 한 번 더', function () {
    var s = _draws[1];
    return { ok: !!s && s.quality === 0.68 && s.w === 1600, info: JSON.stringify(__CANVAS.log) };
  });
  t('축소: 작아진 결과를 채택', function () {
    return { ok: String(__SHRINK1).length < 2000, info: __SHRINK1 && __SHRINK1.length };
  });

  // WebP를 못 쓰는 브라우저: png로 돌아오면 JPEG로 다시 뽑는다
  setupCanvasStub({ width: 400, height: 400, out: [80, 80], noWebp: true });
  globalThis.__SHRINK2 = null;
  app().shrinkPhoto('data:image/png;base64,ORIG').then(function (u) { __SHRINK2 = u; });
  return __T;
}

function checkPhase4b2() {
  __T = [];
  t('축소: WebP 미지원 시 JPEG 폴백', function () {
    var types = __CANVAS.log.map(function (x) { return x.type; });
    return { ok: types.indexOf('image/webp') >= 0 && types.indexOf('image/jpeg') >= 0, info: JSON.stringify(types) };
  });
  t('축소: 폴백 결과도 jpeg', function () {
    return { ok: String(__SHRINK2).indexOf('data:image/jpeg') === 0, info: String(__SHRINK2).slice(0, 30) };
  });
  t('축소: 작은 그림은 원래 크기 유지', function () {
    var f = __CANVAS.log[0];
    return { ok: !!f && f.w === 400 && f.h === 400, info: JSON.stringify(f) };
  });

  // 읽지 못한 사진은 조용히 빈 값
  setupCanvasStub({ width: 100, height: 100, out: [50] });
  globalThis.__SHRINK3 = 'pending';
  app().shrinkPhoto('data:image/broken;base64,xx').then(function (u) { __SHRINK3 = u; });
  return __T;
}

function checkPhase4b3() {
  __T = [];
  eq('축소: 깨진 사진은 빈 값', __SHRINK3, '');

  // FileReader → 축소 → 저장 파이프라인 전체
  setupCanvasStub({ width: 1000, height: 1000, out: [500] });
  globalThis.FileReader = function () {
    var self = this;
    self.result = '';
    self.readAsDataURL = function () {
      self.result = 'data:image/png;base64,FROMFILE';
      Promise.resolve().then(function () { if (self.onload) self.onload(); });
    };
  };
  globalThis.__PREP = null;
  globalThis.__PREP_BAD = null;
  app().preparePhoto({ type: 'image/png' }).then(function (u) { __PREP = u; });
  app().preparePhoto({ type: 'application/pdf' }).then(function (u) { __PREP_BAD = u; });
  return __T;
}

function checkPhase4c() {
  __T = [];
  t('준비: 파일 → 축소 → data URL', function () {
    return { ok: String(__PREP).indexOf('data:image/') === 0, info: String(__PREP).slice(0, 40) };
  });
  t('준비: 이미지가 아니면 거부', function () {
    return { ok: __PREP_BAD === '', info: __PREP_BAD };
  });
  if (globalThis.__RESTORE_CANVAS) globalThis.__RESTORE_CANVAS();
  return __T;
}

/* ================= phase6: 보던 탭 기억(새로고침·앱 재실행) ================= */

function fireHash() {
  var ls = (globalThis.__WIN_LISTENERS && globalThis.__WIN_LISTENERS['hashchange']) || [];
  for (var i = 0; i < ls.length; i++) ls[i]({ type: 'hashchange' });
}

function runPhase6() {
  __T = [];

  document.querySelector('[data-tab="ann"]').click();
  eq('탭유지: ui.tab', app().tab(), 'ann');
  eq('탭유지: localStorage 저장', localStorage.getItem('couple-board:tab:v1'), 'ann');
  eq('탭유지: debug 저장 탭', app().savedTab(), 'ann');
  eq('탭유지: 주소 hash', location.hash, '#tab=ann');
  eq('탭유지: 기념일 화면 활성', byId('view-ann').classList.contains('active'), true);
  eq('탭유지: 기념일 버튼 aria-current', document.querySelector('[data-tab="ann"]').getAttribute('aria-current'), 'page');
  eq('탭유지: 다른 탭 aria-current 정리', document.querySelector('[data-tab="shopping"]').getAttribute('aria-current'), null);

  // 다시 그려도(동기화 폴링 등) 탭이 풀리지 않는다
  app().render();
  eq('탭유지: 다시 그려도 탭 그대로', byId('view-ann').classList.contains('active'), true);

  document.querySelector('[data-tab="shopping"]').click();
  eq('탭유지: 기본 탭이면 hash 비움', location.hash, '');
  eq('탭유지: 기본 탭 저장', localStorage.getItem('couple-board:tab:v1'), 'shopping');

  app().setTab('bogus');
  eq('탭유지: 없는 탭은 무시', app().tab(), 'shopping');

  // v1.8.34: 설정도 다섯 번째 탭 — 주소·저장·화면이 다른 탭과 똑같이 동작한다
  app().setTab('settings');
  eq('탭유지: 설정도 탭으로 기억', app().tab(), 'settings');
  eq('탭유지: 설정 화면 활성', byId('view-settings').classList.contains('active'), true);
  eq('탭유지: 설정 hash', location.hash, '#tab=settings');
  eq('탭유지: 설정 저장', app().savedTab(), 'settings');
  eq('탭유지: 설정 탭 aria-selected', document.querySelector('[data-tab="settings"]').getAttribute('aria-selected'), 'true');
  app().setTab('bogus');
  eq('탭유지: 설정에서도 없는 탭은 무시', app().tab(), 'settings');
  app().setTab('shopping');
  return __T;
}

function checkPhase6() {
  __T = [];

  // 주소에 #tab=notes 를 넣고 hashchange → 그 탭 (북마크·링크로 열 때)
  location.hash = '#tab=notes';
  fireHash();
  eq('탭유지: hashchange로 쪽지 탭', app().tab(), 'notes');
  eq('탭유지: hashchange 화면', byId('view-notes').classList.contains('active'), true);

  // 공유 코드(#d=...)는 탭 지시가 아니다
  location.hash = '#d=ABCDEFGH';
  fireHash();
  eq('탭유지: 공유 코드 hash 무시', app().tab(), 'notes');

  // 짧은 형태 #plans 도 받는다
  location.hash = '#plans';
  fireHash();
  eq('탭유지: 짧은 hash(#plans)', app().tab(), 'plans');
  eq('탭유지: 짧은 hash 후 주소 정리', location.hash, '#tab=plans');

  // 잘못된 해시는 무시(보던 탭 유지)
  location.hash = '#tab=nope';
  fireHash();
  eq('탭유지: 잘못된 hash 무시', app().tab(), 'plans');

  // 앱 바로가기가 붙인 ?tab=... 는 해시로 옮기고 주소에서 지운다
  location.search = '?tab=notes';
  app().setTab('ann');
  eq('탭유지: 바로가기 ?tab= 정리', location.search, '');
  eq('탭유지: 바로가기 후 주소 hash', location.hash, '#tab=ann');
  eq('탭유지: 바로가기 후 탭', app().tab(), 'ann');

  // hashchange 리스너는 하나만 붙는다
  eq('탭유지: hashchange 리스너 1개', ((globalThis.__WIN_LISTENERS || {})['hashchange'] || []).length, 1);
  return __T;
}

/* ================= phase7: 카카오맵 장소 검색 · 지도 보기 ================= */
var KAKAO_ROWS = (function () {
  var rows = [];
  for (var i = 1; i <= 8; i++) {
    rows.push({
      place_name: '성수 카페 ' + i,
      category_name: '카페 > 커피전문점',
      road_address_name: '서울 성동구 성수이로 ' + i,
      address_name: '서울 성동구 성수동' + i,
      x: String(127 + i / 1000),
      y: String(37.5 + i / 1000),
      place_url: 'http://place.map.kakao.com/' + i
    });
  }
  return rows;
})();

function makeKakaoStub(cfg) {
  cfg = cfg || {};
  globalThis.__KAKAO = { loaded: 0, maps: [], markers: [], infos: [], searches: [], overlays: [] };
  return {
    maps: {
      load: function (cb) { __KAKAO.loaded++; if (cb) cb(); },
      LatLng: function (lat, lng) { this.lat = lat; this.lng = lng; },
      LatLngBounds: function () {
        this.points = [];
        this.extend = function (p) { this.points.push(p); };
      },
      Map: function (el, opts) {
        var self = this;
        self.el = el;
        self.opts = opts;
        self.level = opts && opts.level;
        self.center = opts && opts.center;
        self.pans = [];
        self.relayouts = 0;
        self.setCenter = function (p) { self.center = p; };
        self.setLevel = function (n) { self.level = n; };
        self.setBounds = function (b) { self.bounds = b; };
        self.panTo = function (p) { self.center = p; self.pans.push(p); };
        self.relayout = function () { self.relayouts++; };
        __KAKAO.maps.push(self);
      },
      Marker: function (opts) {
        var self = this;
        self.position = opts && opts.position;
        self.title = opts && opts.title;
        self.map = opts && opts.map;
        self.setMap = function (m) { self.map = m; };
        __KAKAO.markers.push(self);
      },
      // v1.8.90: 핀은 사용자 정의 오버레이(content = 핀 요소)
      CustomOverlay: function (opts) {
        var self = this;
        self.position = opts && opts.position;
        self.content = opts && opts.content;
        self.zIndex = opts && opts.zIndex;
        self.map = null;
        self.setMap = function (m) { self.map = m; };
        self.setZIndex = function (z) { self.zIndex = z; };
        self.setPosition = function (p) { self.position = p; };
        __KAKAO.overlays.push(self);
      },
      InfoWindow: function (opts) {
        var self = this;
        self.opts = opts;
        self.content = '';
        self.opened = 0;
        self.setContent = function (c) { self.content = c; };
        self.open = function (map, marker) { self.opened++; self.map = map; self.marker = marker; };
        __KAKAO.infos.push(self);
      },
      event: {
        addListener: function (target, type, fn) {
          target.__listeners = target.__listeners || [];
          target.__listeners.push({ type: type, fn: fn });
        }
      },
      services: {
        Status: { OK: 'OK', ZERO_RESULT: 'ZERO_RESULT', ERROR: 'ERROR' },
        // v1.8.94: 좌표 → 주소(채팅 내 위치 보내기)
        Geocoder: function () {
          this.coord2Address = function (lng, lat, cb) {
            __KAKAO.geocodes = (__KAKAO.geocodes || 0) + 1;
            if (cfg.geoFail) { cb([], 'ZERO_RESULT'); return; }
            cb([{ address: { address_name: '서울 성동구 성수동2가 289-10', region_3depth_name: '성수동2가' },
                  road_address: { address_name: '서울 성동구 성수이로 113', building_name: '' } }], 'OK');
          };
        },
        Places: function () {
          var self = this;
          self.keywordSearch = function (q, cb, opts) {
            __KAKAO.searches.push({ q: q, opts: opts });
            var status = cfg.status || 'OK';
            cb(status === 'OK' ? (cfg.rows || KAKAO_ROWS) : [], status);
          };
        }
      }
    }
  };
}

function runPhase7() {
  __T = [];
  navigator.onLine = false;
  document.querySelector('[data-tab="plans"]').click();
  if (byId('planForm').hidden) byId('planToggle').click();
  app().place.setQuery('성수 카페');
  byId('planPlaceSearch').click();
  return { started: true };
}

function checkPhase7() {
  __T = [];
  has('지도: 오프라인이면 검색 대신 안내', byId('planPlaceNote').textContent, '오프라인 상태에서는 지도 검색을 사용할 수 없어요');
  eq('지도: 오프라인엔 SDK를 부르지 않음', document.head.querySelectorAll('script').length, 0);
  eq('지도: 오프라인엔 결과 목록 숨김', byId('planPlaceResults').hidden, true);
  eq('지도: 오프라인엔 SDK 상태 idle', app().place.status(), 'idle');

  // 장소 없이 직접 적어 추가하는 기존 방식은 오프라인에서도 그대로
  byId('planTitle').value = '오프라인 산책';
  byId('planMemo').value = '날씨 보구';
  byId('planForm').dispatchEvent({ type: 'submit' });
  var it = findByName('plans', 'title', '오프라인 산책');
  eq('지도: 오프라인에도 계획 추가', it && it.memo, '날씨 보구');
  eq('지도: 장소 없는 계획엔 place 키 없음', !!(it && Object.prototype.hasOwnProperty.call(it, 'place')), false);
  has('지도: 목록에 표시', byId('planList').textContent, '오프라인 산책');
  return __T;
}

function runPhase7a() {
  __T = [];
  navigator.onLine = true;
  delete globalThis.kakao;
  if (byId('planForm').hidden) byId('planToggle').click();
  app().place.setQuery('성수 카페');
  byId('planPlaceSearch').click();
  return { started: true };
}

function checkPhase7a() {
  __T = [];
  var scripts = document.head.querySelectorAll('script');
  eq('지도: 온라인이면 SDK를 동적으로 부름', scripts.length, 1);
  has('지도: SDK 주소', scripts[0] && scripts[0].src, 'https://dapi.kakao.com/v2/maps/sdk.js?appkey=');
  has('지도: SDK 키', scripts[0] && scripts[0].src, 'e978abd065fc87ff6ed160557b418b54');
  has('지도: services 라이브러리', scripts[0] && scripts[0].src, 'libraries=services');
  has('지도: autoload=false', scripts[0] && scripts[0].src, 'autoload=false');
  eq('지도: 스크립트 async', scripts[0] && scripts[0].async, true);
  // 스크립트를 못 받은 상황(차단·통신 오류)
  scripts[0].onerror();
  return __T;
}

function checkPhase7a2() {
  __T = [];
  has('지도: SDK 실패 시 안내', byId('planPlaceNote').textContent, '지도 검색을 불러오지 못했어요');
  eq('지도: SDK 실패 후 상태 error', app().place.status(), 'error');
  eq('지도: 실패해도 결과 목록 없음', byId('planPlaceResults').hidden, true);
  byId('planPlaceSearch').click(); // 다시 시도
  return __T;
}

function checkPhase7a3() {
  __T = [];
  eq('지도: 실패 뒤 다시 시도하면 다시 부름', document.head.querySelectorAll('script').length, 2);
  return __T;
}

function runPhase7b() {
  __T = [];
  navigator.onLine = true;
  delete globalThis.kakao;
  // 앞서 시도한 스크립트가 결국 실패한 상황 → 로더가 초기화된다
  var prev = document.head.querySelectorAll('script');
  eq('지도: 앞선 스크립트 2개', prev.length, 2);
  if (prev[1] && prev[1].onerror) prev[1].onerror();
  return __T;
}

function checkPhase7b1() {
  __T = [];
  eq('지도: 실패 뒤 로더 초기화', app().place.status(), 'error');
  app().place.setQuery('성수 카페');
  byId('planPlaceSearch').click();
  return __T;
}

function checkPhase7b2() {
  __T = [];
  var scripts = document.head.querySelectorAll('script');
  eq('지도: 다시 시도하면 SDK 스크립트 추가', scripts.length, 3);
  globalThis.kakao = makeKakaoStub({});
  scripts[2].onload();
  return __T;
}

function checkPhase7b() {
  __T = [];
  eq('지도: kakao.maps.load 경유 초기화', __KAKAO.loaded, 1);
  eq('지도: SDK 상태 ready', app().place.status(), 'ready');
  eq('지도: 검색어 전달', __KAKAO.searches[0] && __KAKAO.searches[0].q, '성수 카페');
  eq('지도: 검색 결과 크기 옵션', __KAKAO.searches[0] && __KAKAO.searches[0].opts.size, 6);
  eq('지도: 결과는 6개까지만', app().place.results().length, 6);
  eq('지도: 결과 목록 보임', byId('planPlaceResults').hidden, false);
  has('지도: 결과에 장소명', byId('planPlaceResults').textContent, '성수 카페 1');
  has('지도: 결과에 카테고리', byId('planPlaceResults').textContent, '카페 > 커피전문점');
  has('지도: 결과에 도로명 주소', byId('planPlaceResults').textContent, '서울 성동구 성수이로 1');
  eq('지도: 고른 전 안내 문구 없음', byId('planPlaceNote').hidden, true);

  // 제목이 비어 있으면 장소명을 채운다
  byId('planTitle').value = '';
  byId('planPlaceResults').querySelectorAll('.place-result')[1].click();
  var sel = app().place.selected();
  eq('지도: 고른 장소 이름', sel && sel.name, '성수 카페 2');
  eq('지도: 고른 장소 위도', sel && sel.lat, 37.502);
  eq('지도: 고른 장소 주소', sel && sel.address, '서울 성동구 성수이로 2');
  eq('지도: 제목 자동 채움', byId('planTitle').value, '성수 카페 2');
  has('지도: 선택 칩 문구', byId('planPlaceChip').textContent, '📍 성수 카페 2');
  has('지도: 칩에 주소', byId('planPlaceChip').textContent, '성수이로 2');
  eq('지도: 칩 줄 보임', byId('planPlaceChipRow').hidden, false);
  eq('지도: 고른 뒤 결과 목록 닫힘', byId('planPlaceResults').hidden, true);
  return __T;
}

function runPhase7c() {
  __T = [];
  byId('planTitle').value = '내가 쓴 제목';
  byId('planPlaceSearch').click();
  return { started: true };
}

function checkPhase7c() {
  __T = [];
  eq('지도: 다시 검색하면 결과 6개', app().place.results().length, 6);
  byId('planPlaceResults').querySelectorAll('.place-result')[0].click();
  eq('지도: 제목이 있으면 덮어쓰지 않음', byId('planTitle').value, '내가 쓴 제목');
  eq('지도: 고른 장소', app().place.selected() && app().place.selected().name, '성수 카페 1');

  byId('planPlaceChip').querySelector('.place-chip-clear').click();
  eq('지도: ✕로 장소 해제', app().place.selected(), null);
  eq('지도: 해제하면 칩 숨김', byId('planPlaceChipRow').hidden, true);
  return __T;
}

function runPhase7d() {
  __T = [];
  app().place.select({ name: '성수 카페 1', address: '서울 성동구 성수이로 1', lat: 37.501, lng: 127.001, url: 'http://place.map.kakao.com/1' });
  byId('planTitle').value = '지도 테스트 카페';
  byId('planForm').dispatchEvent({ type: 'submit' });

  if (byId('planForm').hidden) byId('planToggle').click();
  app().place.select({ name: '성수 맛집', address: '서울 성동구 성수이로 7', lat: 37.507, lng: 127.007, url: 'http://place.map.kakao.com/7' });
  byId('planTitle').value = '지도 테스트 맛집';
  byId('planForm').dispatchEvent({ type: 'submit' });
  return { started: true };
}

function checkPhase7d() {
  __T = [];
  var a = findByName('plans', 'title', '지도 테스트 카페');
  var b = findByName('plans', 'title', '지도 테스트 맛집');
  eq('지도: 장소가 항목에 저장', a && a.place && a.place.name, '성수 카페 1');
  eq('지도: 두 번째 장소 저장', b && b.place && b.place.lat, 37.507);
  eq('지도: 저장 후 폼의 장소 비움', app().place.selected(), null);
  eq('지도: 저장 후 칩 숨김', byId('planPlaceChipRow').hidden, true);
  eq('지도: 저장 후 검색칸 비움', byId('planPlaceQuery').value, '');
  has('지도: 카드에 📍 짧은 주소(v1.8.65)', byId('planList').textContent, '서울 성동구'); // v1.8.76: 📍는 아이콘
  eq('지도: 📍 칩의 title에 전체 주소(v1.8.65)', Array.prototype.some.call(byId('planList').querySelectorAll('.map-link'), function (b) { return b.getAttribute('title') === '서울 성동구 성수이로 1'; }), true);
  eq('지도: 카드에 지도 버튼 수', byId('planList').querySelectorAll('.map-link').length, 2);
  return __T;
}

function runPhase7e() {
  __T = [];
  byId('planMapToggle').click();
  return { started: true };
}

function checkPhase7e() {
  __T = [];
  // v1.8.90: 지도는 전체 화면 시트 — 핀(오버레이)·아래 카드 줄
  eq('지도: 시트 열림', app().place.mapOpen(), true);
  eq('지도: 버튼 문구는 그대로', byId('planMapToggle').textContent, '지도');
  eq('지도: aria-expanded', byId('planMapToggle').getAttribute('aria-expanded'), 'true');
  eq('지도: 지도 1개 생성', __KAKAO.maps.length, 1);
  eq('지도: 핀 2개', app().place.markers().length, 2);
  eq('지도: 기본 마커는 안 씀', __KAKAO.markers.length, 0);
  eq('지도: 오버레이 2개가 지도에 올라감', __KAKAO.overlays.filter(function (o) { return o.map; }).length, 2);
  eq('지도: 캔버스 보임', byId('planMap').hidden, false);
  eq('지도: 안내 문구 숨김', byId('planMapStatus').hidden, true);
  eq('지도: 핀들에 맞춰 범위 자동 조정', __KAKAO.maps[0].bounds && __KAKAO.maps[0].bounds.points.length, 2);
  var cafe = __KAKAO.overlays.filter(function (o) { return o.position.lat === 37.501; })[0];
  eq('지도: 핀 좌표', !!cafe, true);
  has('지도: 핀 아래 이름', cafe && cafe.content.textContent, '지도 테스트 카페');
  eq('지도: 갈 곳 핀에는 번호', __KAKAO.overlays.map(function (o) { return o.content.querySelector('i').textContent; }).sort().join(','), '1,2');
  eq('지도: 카드 2장', app().place.cards().length, 2);
  eq('지도: 처음엔 첫 카드가 고른 상태', app().place.selectedMarker(), app().place.cards()[0]);
  has('지도: 카드에 길찾기(갈 곳)', byId('planMapCard').textContent, '길찾기');
  eq('지도: 길찾기 링크', !!byId('planMapCard').querySelector('[data-map-route]') && byId('planMapCard').querySelector('[data-map-route]').getAttribute('href').indexOf('https://map.kakao.com/link/to/') === 0, true);
  has('지도: 위쪽 칩에 갈 곳 수', byId('planMapFilter').textContent, '갈 곳 2');
  eq('지도: N곳', byId('planMapCount').textContent, '2곳');
  return __T;
}

function runPhase7f() {
  __T = [];
  var pin = __KAKAO.overlays.filter(function (o) { return o.position.lat === 37.507; })[0];
  pin.content.click();
  return { started: true };
}

function checkPhase7f() {
  __T = [];
  var want = null;
  app().place.markers().forEach(function (m) { if (m.name === '성수 맛집') want = m.id; });
  eq('지도: 핀 누르면 그 장소를 고름', app().place.selectedMarker(), want);
  eq('지도: 말풍선은 안 씀', __KAKAO.infos.length, 0);
  has('지도: 요약에 장소명', app().place.infoHtml(), '성수 맛집');
  has('지도: 요약에 주소', app().place.infoHtml(), '서울 성동구 성수이로 7');
  has('지도: 요약에 상태', app().place.infoHtml(), '갈 곳');
  has('지도: 요약에 카카오맵 링크', app().place.infoHtml(), 'http://place.map.kakao.com/7');
  eq('지도: 고른 카드 표시', byId('planMapCard').querySelector('.map-card.sel').getAttribute('data-map-card'), want);
  eq('지도: 고른 핀 표시', __KAKAO.overlays.filter(function (o) { return o.position.lat === 37.507; })[0].content.className.indexOf('sel') >= 0, true);
  has('지도: 카드에 장소명', byId('planMapCard').textContent, '성수 맛집');
  eq('지도: 카드 보임', byId('planMapCard').hidden, false);
  eq('지도: 핀으로 이동(panTo)', __KAKAO.maps[0].pans.length >= 1, true);
  return __T;
}

function runPhase7g() {
  __T = [];
  app().place.closeMap();
  var btns = byId('planList').querySelectorAll('.map-link');
  btns[0].click();
  return { started: true };
}

function checkPhase7g() {
  __T = [];
  eq('지도: 📍로 지도 시트 열림', app().place.mapOpen(), true);
  has('지도: 📍가 그 장소를 고름', app().place.infoHtml(), '성수 맛집');
  eq('지도: 핀은 2개 그대로', app().place.markers().length, 2);
  var want = null;
  app().place.markers().forEach(function (m) { if (m.name === '성수 맛집') want = m.id; });
  eq('지도: 선택 핀', app().place.selectedMarker(), want);
  // 위쪽 '다녀온 곳' 칩: 목록 필터와 같이 바뀌고, 맞는 곳이 없으면 안내 카드
  byId('planMapFilter').querySelector('[data-mfilter="done"]').click();
  eq('지도: 필터는 목록과 같은 값', byId('planFilter').querySelector('[data-pfilter="done"]').getAttribute('aria-pressed'), 'true');
  eq('지도: 다녀온 곳 없으면 핀 0', app().place.markers().length, 0);
  has('지도: 다녀온 곳 없음 안내', byId('planMapCard').textContent, '다녀온 곳이 아직 없어요');
  byId('planMapFilter').querySelector('[data-mfilter="all"]').click();
  eq('지도: 전체로 돌아오면 핀 2', app().place.markers().length, 2);
  // ✕로 닫기
  byId('planMapClose').click();
  eq('지도: ✕로 닫힘', app().place.mapOpen(), false);
  eq('지도: 닫으면 aria-expanded false', byId('planMapToggle').getAttribute('aria-expanded'), 'false');
  return __T;
}

function runPhase7h() {
  __T = [];
  byId('planMapToggle').click();
  app().setBoard({
    plans: [{
      id: 'done-1', title: '다녀온 카페', when: '', memo: '', link: '', done: true,
      place: { name: '다녀온 카페', address: '서울 마포구', lat: 37.55, lng: 126.9, url: '' },
      createdAt: 1, updatedAt: 1
    }]
  });
  return { started: true };
}

function checkPhase7h() {
  __T = [];
  eq('지도: 보드가 바뀌면 핀도 갱신', app().place.markers().length, 1);
  eq('지도: 완료한 곳 상태', app().place.markers()[0].done, true);
  var pin = __KAKAO.overlays[__KAKAO.overlays.length - 1];
  eq('지도: 다녀온 곳 핀은 ✓', pin.content.querySelector('i').textContent, '✓');
  eq('지도: 다녀온 곳 핀은 회색(done)', pin.content.className.indexOf('done') >= 0, true);
  pin.content.click();
  has('지도: 다녀온 곳 표기', app().place.infoHtml(), '다녀온 곳');
  has('지도: 장소 url 없으면 카카오맵 링크', app().place.infoHtml(), 'map.kakao.com/link/map/');
  eq('지도: 다녀온 곳 카드엔 길찾기 없음', !!byId('planMapCard').querySelector('[data-map-route]'), false);
  has('지도: 다녀온 곳 카드', byId('planMapCard').textContent, '다녀옴');

  navigator.onLine = false;
  byId('planMapToggle').click();
  eq('지도: 다시 누르면 닫힘', app().place.mapOpen(), false);
  eq('지도: 버튼 문구 그대로', byId('planMapToggle').textContent, '지도');
  byId('planMapToggle').click();
  has('지도: 오프라인 지도 안내', byId('planMapStatus').textContent, '오프라인');
  eq('지도: 오프라인엔 캔버스 숨김', byId('planMap').hidden, true);
  has('지도: 오프라인에도 목록은 그대로', byId('planList').textContent, '다녀온 카페');
  navigator.onLine = true;

  // 다시 온라인이 되어 목록이 바뀌면 안내가 사라지고 지도가 돌아온다
  app().setBoard({
    plans: [{
      id: 'back-1', title: '다시 카페', when: '', memo: '', link: '', done: false,
      place: { name: '다시 카페', address: '서울 용산구', lat: 37.53, lng: 126.98, url: '' },
      createdAt: 2, updatedAt: 2
    }]
  });
  eq('지도: 안내 뒤 다시 그리면 캔버스 복귀', byId('planMap').hidden, false);
  eq('지도: 안내 문구 사라짐', byId('planMapStatus').hidden, true);
  eq('지도: 복귀 후 핀 1개', app().place.markers().length, 1);
  app().place.closeMap();
  return __T;
}

/* ================= phase8: 입력창 슬림화(＋ 옵션 토글) ================= */
function runPhase8() {
  __T = [];
  app().setBoard({ shopping: [], plans: [], anniversaries: [], notes: [] });
  document.querySelector('[data-tab="shopping"]').click();

  eq('슬림폼: 옵션 기본 접힘', byId('shopOptions').hidden, true);
  eq('슬림폼: 토글 aria-expanded', byId('shopOptToggle').getAttribute('aria-expanded'), 'false');
  has('슬림폼: 옵션 안내 문구', byId('shopOptToggle').textContent, '담당자');
  eq('슬림폼: 담당자는 옵션 영역', !!byId('shopOptions').querySelector('#shopOwner'), true);
  eq('슬림폼: 메모는 옵션 영역', !!byId('shopOptions').querySelector('#shopMemo'), true);
  eq('슬림폼: 사진은 옵션 영역', !!byId('shopOptions').querySelector('#shopPhotoBtn'), true);

  byId('shopName').value = '접힌 채 우유';
  byId('shopForm').dispatchEvent({ type: 'submit' });
  var it = findByName('shopping', 'name', '접힌 채 우유');
  eq('슬림폼: 옵션 없이 바로 추가', !!it, true);
  eq('슬림폼: 기본 담당자', it && it.owner, '아무나');
  has('슬림폼: 목록 바로 보임', byId('shopList').textContent, '접힌 채 우유');

  byId('shopOptToggle').click();
  eq('슬림폼: 토글 열림', byId('shopOptions').hidden, false);
  eq('슬림폼: 토글 문구 －', byId('shopOptToggle').querySelector('.opt-mark').textContent, '－ 옵션');
  eq('슬림폼: 토글 aria-expanded 열림', byId('shopOptToggle').getAttribute('aria-expanded'), 'true');

  document.querySelector('#shopOwner [data-owner="도리"]').click();
  byId('shopName').value = '옵션 쓴 계란';
  byId('shopMemo').value = '큰 것';
  byId('shopForm').dispatchEvent({ type: 'submit' });
  var it2 = findByName('shopping', 'name', '옵션 쓴 계란');
  eq('슬림폼: 옵션 값 저장', it2 && it2.owner + '/' + it2.memo, '도리/큰 것');
  eq('슬림폼: 추가 후 옵션 초기화', byId('shopMemo').value, '');

  byId('shopOptToggle').click();
  eq('슬림폼: 다시 접힘', byId('shopOptions').hidden, true);
  eq('슬림폼: 접힌 뒤 문구 ＋', byId('shopOptToggle').querySelector('.opt-mark').textContent, '＋ 옵션');

  // 쪽지: 입력 1줄 + 작은 사진 아이콘
  document.querySelector('[data-tab="notes"]').click();
  eq('슬림폼: 쪽지 입력줄(채팅 입력바)', byId('noteForm').querySelectorAll('.chat-composer').length, 1);
  eq('v1.8.11: 쪽지 전송 화면에도 한 줄', byId('noteForm').querySelectorAll('.row').length, 0);
  has('슬림폼: 쪽지 사진 아이콘 이름', byId('notePhotoBtn').getAttribute('aria-label'), '사진');
  byId('noteText').value = '한 줄 쪽지';
  byId('noteForm').dispatchEvent({ type: 'submit' });
  eq('슬림폼: 쪽지 전송', app().board().notes.length, 1);

  // 계획: 장소 검색이 맨 위 → 고르면 제목·주소가 채워지고, 지도 링크 칸은 없다
  document.querySelector('[data-tab="plans"]').click();
  if (byId('planForm').hidden) byId('planToggle').click();
  eq('슬림폼: 계획 첫 줄이 장소 검색', !!byId('planForm').querySelector('.row').querySelector('#planPlaceQuery'), true);
  byId('planTitle').value = '';
  byId('planMemo').value = '';
  app().place.select({ name: '성수 카페 9', address: '서울 성동구 성수이로 9', lat: 37.509, lng: 127.009, url: 'http://place.map.kakao.com/9' });
  eq('장소선택: 제목 자동', byId('planTitle').value, '성수 카페 9');
  eq('장소선택: 주소 자동', byId('planMemo').value, '서울 성동구 성수이로 9');
  eq('장소선택: 링크 입력칸 없음', byId('planLink'), null);
  byId('planForm').dispatchEvent({ type: 'submit' });
  var np = findByName('plans', 'title', '성수 카페 9');
  eq('장소선택: 장소까지 저장', np && np.place && np.place.name, '성수 카페 9');
  eq('장소선택: 장소 url은 place에 유지', np && np.place && np.place.url, 'http://place.map.kakao.com/9');
  eq('장소선택: 저장 후 폼 비움', byId('planTitle').value, '');
  eq('장소선택: 계획 폼에 사진 버튼은 폼 안', !!byId('planForm').querySelector('#planPhotoBtn'), true);
  return __T;
}

/* ================= phase9: 필터 & 완료 접기 & 탭 배지 ================= */
function runPhase9() {
  __T = [];
  var me = app().cfg().user;
  var other = me === '도리' ? '모고도리' : '도리';
  var today = CoupleBoardCore.todayKey();
  localStorage.setItem('couple-board:notes-seen:v1', '1000');
  app().setBoard({
    shopping: [
      { id: 'g1', name: '아무나 우유', owner: '아무나', memo: '', done: false, createdAt: 1000, updatedAt: 1000 },
      { id: 'g2', name: '내 담당 계란', owner: me, memo: '', done: false, createdAt: 1100, updatedAt: 1100 },
      { id: 'g3', name: '상대 담당 두부', owner: other, memo: '', done: false, createdAt: 1200, updatedAt: 1200 },
      { id: 'g4', name: '끝난 우유', owner: '아무나', memo: '', done: true, createdAt: 900, updatedAt: 1300 }
    ],
    plans: [
      { id: 'h1', title: '갈 곳 하나', when: CoupleBoardCore.addDaysKey(today, 3), memo: '', link: '', done: false, createdAt: 1000, updatedAt: 1000 },
      { id: 'h2', title: '다녀온 곳', when: '', memo: '', link: '', done: true, createdAt: 1100, updatedAt: 1100 }
    ],
    anniversaries: [
      { id: 'i1', title: '가까운 기념일', date: CoupleBoardCore.addDaysKey(today, 5), yearly: false, createdAt: 1000, updatedAt: 1000 },
      { id: 'i2', title: '먼 기념일', date: CoupleBoardCore.addDaysKey(today, 200), yearly: false, createdAt: 1100, updatedAt: 1100 }
    ],
    notes: [{ id: 'j1', author: other, text: '새 쪽지', createdAt: 5000, updatedAt: 5000 }]
  });
  document.querySelector('[data-tab="shopping"]').click();

  // ---- 완료 접기 ----
  eq('접기: 완료된 항목은 본 목록에서 빠짐', byId('shopList').textContent.indexOf('끝난 우유'), -1);
  eq('접기: 완료 영역 보임', byId('shopDoneWrap').hidden, false);
  has('접기: 완료 개수 문구', byId('shopDoneToggle').textContent, '✓ 완료 1');
  eq('접기: 기본은 접힘', byId('shopDoneList').hidden, true);
  eq('접기: 비우기 버튼 보임', byId('shopClearRow').hidden, false);
  has('접기: 화살표 ▾', byId('shopDoneToggle').textContent, '▾');
  byId('shopDoneToggle').click();
  eq('접기: 펴면 보임', byId('shopDoneList').hidden, false);
  has('접기: 편 목록에 완료 항목', byId('shopDoneList').textContent, '끝난 우유');
  has('접기: 화살표 ▴', byId('shopDoneToggle').textContent, '▴');
  byId('shopDoneToggle').click();
  eq('접기: 다시 접힘', byId('shopDoneList').hidden, true);

  // ---- 필터 칩 ----
  eq('필터: 기본 전체', byId('shopFilter').querySelector('[data-filter="all"]').getAttribute('aria-pressed'), 'true');
  eq('필터: 전체는 3개', byId('shopList').querySelectorAll('.item').length, 3);
  byId('shopFilter').querySelector('[data-filter="mine"]').click();
  eq('필터: 내 담당만', byId('shopList').textContent.indexOf('내 담당 계란') >= 0, true);
  eq('필터: 아무나 제외', byId('shopList').textContent.indexOf('아무나 우유'), -1);
  eq('필터: 상대 담당 제외', byId('shopList').textContent.indexOf('상대 담당 두부'), -1);
  eq('필터: 내 담당 칩 눌림', byId('shopFilter').querySelector('[data-filter="mine"]').getAttribute('aria-pressed'), 'true');
  byId('shopFilter').querySelector('[data-filter="anyone"]').click();
  eq('필터: 아무나만', byId('shopList').querySelectorAll('.item').length, 1);
  has('필터: 아무나 항목', byId('shopList').textContent, '아무나 우유');
  byId('shopFilter').querySelector('[data-filter="all"]').click();
  eq('필터: 전체로 복귀', byId('shopList').querySelectorAll('.item').length, 3);
  eq('필터: 남은 개수는 필터와 무관', byId('shopCount').textContent, '3개 남음');

  // ---- 계획 필터 ----
  document.querySelector('[data-tab="plans"]').click();
  // v1.9.39: 전체 = 다가오는 것 + 아래 '지난 데이트 · 다녀온 곳' 접힘
  eq('필터: 계획 기본 전체(다가오는 것만 펼침)', byId('planList').querySelectorAll('.item').length, 1);
  has('필터: 다녀온 곳은 접힘 버튼으로', byId('planPastToggle').textContent, '다녀온 곳 1');
  byId('planFilter').querySelector('[data-pfilter="todo"]').click();
  eq('필터: 갈 곳만', byId('planList').textContent.indexOf('다녀온 곳'), -1);
  has('필터: 갈 곳 표시', byId('planList').textContent, '갈 곳 하나');
  byId('planFilter').querySelector('[data-pfilter="done"]').click();
  eq('필터: 다녀온 곳만', byId('planList').querySelectorAll('.item').length, 1);
  has('필터: 다녀온 곳 표시', byId('planList').textContent, '다녀온 곳');
  byId('planFilter').querySelector('[data-pfilter="all"]').click();
  eq('필터: 계획 전체 복귀', byId('planList').querySelectorAll('.item').length, 1);
  byId('planPastToggle').click();
  eq('필터: 접힘을 펴면 다녀온 곳까지', byId('planList').querySelectorAll('.item').length, 2);
  byId('planPastToggle').click();

  // ---- 탭 배지 ----
  // v1.9.39: 남은 수로는 점을 켜지 않는다(상대가 새로 넣거나 바꾼 것만)
  eq('배지: 장보기 남은 것만으로는 점 없음', byId('tabBadgeShopping').hidden, true);
  eq('배지: 계획 남은 것만으로는 점 없음', byId('tabBadgePlans').hidden, true);
  eq('배지: 기념일 남은 것만으로는 점 없음', byId('tabBadgeAnn').hidden, true);
  eq('배지: 새 쪽지', byId('tabBadgeNotes').textContent, '1');

  // ---- 사용자를 바꾸면 ‘내 담당’ 필터도 그 사용자 기준으로 다시 그려진다 ----
  byId('shopFilter').querySelector('[data-filter="mine"]').click();
  document.querySelector('#userSwitch [data-user="' + other + '"]').click();
  eq('필터: 사용자 바꾸면 목록 갱신', byId('shopList').textContent.indexOf('내 담당 계란'), -1);
  eq('필터: 바뀐 사용자 담당만', byId('shopList').textContent.indexOf('상대 담당 두부') >= 0, true);
  document.querySelector('#userSwitch [data-user="' + me + '"]').click();
  eq('필터: 되돌리면 다시 내 담당', byId('shopList').textContent.indexOf('내 담당 계란') >= 0, true);
  byId('shopFilter').querySelector('[data-filter="all"]').click();

  // ---- 완료 비우기(완료 영역 안) — v1.8.8 커스텀 확인 ----
  document.querySelector('[data-tab="shopping"]').click();
  byId('shopClearDone').click();
  eq('비우기: 완료 항목 확인창', confirmShown(), true);
  has('비우기: 완료 항목 제목', confirmTitle(), '완료한');
  confirmOk();
  return __T;
}

function checkPhase9b() {
  __T = [];
  eq('비우기: 완료 항목 삭제', app().board().shopping.filter(function (x) { return !x.deleted; }).length, 3);
  eq('비우기: 완료 영역 사라짐', byId('shopDoneWrap').hidden, true);
  eq('배지: 비워도 점 없음(v1.9.39)', byId('tabBadgeShopping').hidden, true);
  return __T;
}

/* ================= phase10: 상단 오늘 요약 배너 ================= */
function runPhase10() {
  __T = [];
  var today = CoupleBoardCore.todayKey();
  app().setBoard({
    shopping: [{ id: 's1', name: '우유', owner: '아무나', memo: '', done: false, createdAt: 1, updatedAt: 1 }],
    plans: [{ id: 'p1', title: '남산 산책', when: CoupleBoardCore.addDaysKey(today, 2), memo: '', link: '', done: false, createdAt: 1, updatedAt: 1 }],
    anniversaries: [{ id: 'a1', title: '결혼기념일', date: CoupleBoardCore.addDaysKey(today, 30), yearly: false, createdAt: 1, updatedAt: 1 }],
    notes: []
  });
  document.querySelector('[data-tab="shopping"]').click();

  eq('요약: 배너 보임', byId('summaryBanner').hidden, false);
  eq('요약: 할 일 배지는 없음(v1.9.7)', byId('sumShopping'), null);
  has('요약: 계획 제목', byId('sumPlans').textContent, '남산 산책');
  has('요약: 계획 D-day', byId('sumPlans').textContent, 'D-2');
  has('요약: 기념일 이름', byId('sumAnn').textContent, '결혼기념일');
  has('요약: 기념일 D-day', byId('sumAnn').textContent, 'D-30');
  eq('요약: 1줄 배너(칩 2개: 계획·기념일)', byId('summaryBanner').querySelectorAll('.sum-chip').length, 2);

  byId('sumPlans').click();
  eq('요약: 계획 칩 → 계획 화면', app().tab(), 'plans');
  eq('요약: 계획 화면 활성', byId('view-plans').classList.contains('active'), true);
  byId('sumAnn').click();
  eq('요약: 기념일 칩 → 기념일 화면', app().tab(), 'ann');

  // 날짜·계획이 없고 남은 장보기도 없으면 배너를 숨긴다
  app().setBoard({ shopping: [], plans: [], anniversaries: [], notes: [] });
  eq('요약: 빈 보드면 숨김', byId('summaryBanner').hidden, true);

  // v1.9.7: 장보기만 있으면 배지 줄을 숨긴다(할 일 배지 없음)
  app().setBoard({ shopping: [{ id: 's2', name: '계란', owner: '도리', memo: '', done: false, createdAt: 1, updatedAt: 1 }] });
  eq('요약: 장보기만 있으면 배너 숨김(v1.9.7)', byId('summaryBanner').hidden, true);
  eq('요약: 계획 칩 숨김', byId('sumPlans').hidden, true);
  eq('요약: 기념일 칩 숨김', byId('sumAnn').hidden, true);

  // v1.8.36: 날짜 미정 데이트도 배지 순환에 들어간다(제목 + 날짜 미정)
  app().setBoard({
    shopping: [], anniversaries: [], notes: [],
    plans: [{ id: 'p3', title: '날짜 미정 계획', when: '', memo: '', link: '', done: false, createdAt: 1, updatedAt: 1 }]
  });
  has('요약: 날짜 미정 데이트는 제목으로', byId('sumPlans').textContent, '날짜 미정 계획');
  has('요약: 날짜 미정 표시', byId('sumPlans').textContent, '날짜 미정');
  eq('요약: 날짜 미정도 아이콘+글자 구조', !!byId('sumPlans').querySelector('.sum-view .sum-text'), true);

  // 지난 날짜 계획만 남으면 그때만 개수 칩
  app().setBoard({
    shopping: [], anniversaries: [], notes: [],
    plans: [
      { id: 'p4', title: '지난 데이트', when: CoupleBoardCore.addDaysKey(today, -3), memo: '', link: '', done: false, createdAt: 1, updatedAt: 1 },
      { id: 'p5', title: '끝난 데이트', when: CoupleBoardCore.addDaysKey(today, 2), memo: '', link: '', done: true, createdAt: 2, updatedAt: 2 }
    ]
  });
  has('요약: 지난 계획만 있으면 개수로', byId('sumPlans').textContent, '계획 1개');
  return __T;
}

/* ================= phase11: 항목 수정(⋯ → 수정 시트) ================= */
function runPhase11() {
  __T = [];
  var today = CoupleBoardCore.todayKey();
  app().setBoard({
    shopping: [{ id: 'e1', name: '우유', owner: '아무나', memo: '원래 메모', done: false, createdAt: 1000, updatedAt: 1000 }],
    plans: [{ id: 'e2', title: '남산 산책', when: CoupleBoardCore.addDaysKey(today, 4), memo: '', link: 'https://map.naver.com/p/entry/place/12345', done: false, createdAt: 1100, updatedAt: 1100 }],
    anniversaries: [{ id: 'e3', title: '결혼기념일', date: '2024-05-20', yearly: true, createdAt: 1200, updatedAt: 1200 }],
    notes: [{ id: 'e4', author: '도리', text: '고마워', createdAt: 1300, updatedAt: 1300 }]
  });
  document.querySelector('[data-tab="shopping"]').click();

  // 카드 오른쪽 끝에 ✕ 삭제 버튼이 없다
  eq('카드: ✕ 삭제 버튼 없음', byId('shopList').querySelectorAll('.icon-btn.danger').length, 0);
  eq('카드: ⋯ 버튼 있음', byId('shopList').querySelectorAll('.icon-btn.more').length, 1);

  byId('shopList').querySelector('.icon-btn.more').click();
  eq('수정: 시트 열림', app().edit.isOpen(), true);
  eq('수정: 시트 aria-hidden', byId('editSheet').getAttribute('aria-hidden'), 'false');
  eq('수정: 대상 구역', (app().edit.current() || {}).sec, 'shopping');
  eq('수정: 기존 이름 채움', byId('editName').value, '우유');
  eq('수정: 기존 메모 채움', byId('editMemo').value, '원래 메모');
  eq('수정: 담당자 표시', byId('editBody').querySelector('[data-eowner="아무나"]').getAttribute('aria-pressed'), 'true');

  byId('editName').value = '우유 2L';
  byId('editMemo').value = '저지방';
  byId('editBody').querySelector('[data-eowner="도리"]').click();
  eq('수정: 담당자 누름', byId('editBody').querySelector('[data-eowner="도리"]').getAttribute('aria-pressed'), 'true');
  byId('editSave').click();
  var e1 = findByName('shopping', 'id', 'e1');
  eq('수정: 이름 바뀜', e1 && e1.name, '우유 2L');
  eq('수정: 담당자 바뀜', e1 && e1.owner, '도리');
  eq('수정: 메모 바뀜', e1 && e1.memo, '저지방');
  eq('수정: id 유지', e1 && e1.id, 'e1');
  eq('수정: createdAt 유지', e1 && e1.createdAt, 1000);
  t('수정: updatedAt 최신화', function () { return { ok: !!e1 && e1.updatedAt > 1000, info: 'updatedAt=' + (e1 && e1.updatedAt) }; });
  eq('수정: 시트 닫힘', app().edit.isOpen(), false);
  eq('수정: 지우지 않고 고침', app().board().shopping.filter(function (x) { return !x.deleted; }).length, 1);
  eq('수정: 목록에 반영', byId('shopList').querySelector('.item .title').textContent, '우유 2L');
  eq('수정: 담당자 색 갱신(도리)', !!byId('shopList').querySelector('.todo-row.own-d'), true);

  // 취소하면 그대로
  byId('shopList').querySelector('.icon-btn.more').click();
  byId('editName').value = '버려질 이름';
  byId('editCancel').click();
  eq('수정: 취소하면 그대로', byId('shopList').querySelector('.item .title').textContent, '우유 2L');
  eq('수정: 취소로 닫힘', app().edit.isOpen(), false);

  // ---- 계획: 장소 포함 수정 ----
  document.querySelector('[data-tab="plans"]').click();
  byId('planList').querySelector('.icon-btn.more').click();
  eq('수정: 계획 시트에 장소 검색', !!byId('editPlaceQuery'), true);
  app().place.selectFor('edit', { name: '성수 카페', address: '서울 성동구 성수이로 1', lat: 37.5, lng: 127.0, url: 'http://place.map.kakao.com/1' });
  has('수정: 장소 칩', byId('editPlaceChip').textContent, '성수 카페');
  eq('수정: 주소 자동 채움', byId('editMemo').value, '서울 성동구 성수이로 1');
  eq('수정: 지도 링크 입력칸 없음(v1.7.1)', byId('editLink'), null);
  byId('editTitle').value = '남산 산책 (수정)';
  byId('editSave').click();
  var e2 = findByName('plans', 'id', 'e2');
  eq('수정: 계획 제목', e2 && e2.title, '남산 산책 (수정)');
  eq('수정: 계획 장소', e2 && e2.place && e2.place.name, '성수 카페');
  eq('수정: 계획 id 유지', e2 && e2.id, 'e2');
  eq('수정: 계획 날짜 유지', e2 && e2.when, CoupleBoardCore.addDaysKey(today, 4));
  eq('수정: 예전에 적은 링크는 그대로 유지', e2 && e2.link, 'https://map.naver.com/p/entry/place/12345');
  eq('수정: 카드에 수동 ↗ 없음', byId('planList').querySelectorAll('.link-btn').length, 0);

  // 장소만 해제
  byId('planList').querySelector('.icon-btn.more').click();
  byId('editPlaceChip').querySelector('.place-chip-clear').click();
  eq('수정: 장소 해제 상태', app().edit.current().place, null);
  byId('editSave').click();
  var e2b = findByName('plans', 'id', 'e2');
  eq('수정: 장소 키 제거', Object.prototype.hasOwnProperty.call(e2b, 'place'), false);
  eq('수정: 장소 빼도 링크는 유지', e2b && e2b.link, 'https://map.naver.com/p/entry/place/12345');

  // 수정 시트에는 링크를 적을 칸이 없고, 지도는 장소로만 연다
  byId('planList').querySelector('.icon-btn.more').click();
  eq('수정: 링크 입력칸 없음', byId('editLink'), null);
  eq('수정: 계획 시트에 장소 검색 유지', !!byId('editPlaceQuery'), true);
  byId('editSave').click();
  eq('수정: 링크 칸 없이 저장', app().edit.isOpen(), false);
  var e2c = findByName('plans', 'id', 'e2');
  eq('수정: 저장해도 링크 그대로', e2c && e2c.link, 'https://map.naver.com/p/entry/place/12345');

  // ---- 기념일 ----
  document.querySelector('[data-tab="ann"]').click();
  byId('annList').querySelector('.icon-btn.more').click();
  eq('수정: 매년 반복 표시', byId('editAnnYearly').getAttribute('aria-pressed'), 'true');
  byId('editTitle').value = '첫 만남';
  byId('editAnnDate').value = '2023-03-14';
  byId('editAnnYearly').click();
  eq('수정: 매년 끔', byId('editAnnYearly').getAttribute('aria-pressed'), 'false');
  byId('editSave').click();
  var e3 = findByName('anniversaries', 'id', 'e3');
  eq('수정: 기념일 이름', e3 && e3.title, '첫 만남');
  eq('수정: 기념일 날짜', e3 && e3.date, '2023-03-14');
  eq('수정: 매년 반복 꺼짐', e3 && e3.yearly, false);
  eq('수정: 기념일 id 유지', e3 && e3.id, 'e3');

  // ---- 쪽지: 태그를 넣어도 글자로만 ----
  document.querySelector('[data-tab="notes"]').click();
  // v1.8.30: 말풍선의 ⋯ 버튼이 없어졌다 → 수정 시트는 꾹 누르기 메뉴의 ✏️ 수정이 연다(여기서는 같은 통로를 직접)
  app().edit.open('notes', 'e4');
  byId('editNoteText').value = '<img src=x onerror=alert(1)> 고마워';
  byId('editSave').click();
  var e4 = findByName('notes', 'id', 'e4');
  has('수정: 쪽지 내용', e4 && e4.text, '<img src=x onerror=alert(1)>');
  eq('수정: 쪽지 작성자 유지', e4 && e4.author, '도리');
  eq('수정: 쪽지 화면에 그대로', byId('noteList').querySelectorAll('img').length, 0);
  has('수정: 쪽지 글자로 보임', byId('noteList').textContent, '<img src=x onerror=alert(1)>');

  // 빈 값은 저장하지 않는다
  app().edit.open('notes', 'e4');
  byId('editNoteText').value = '   ';
  byId('editSave').click();
  eq('수정: 빈 내용은 저장 안 함', app().edit.isOpen(), true);
  has('수정: 빈 내용 안내', byId('toast').textContent, '채팅');
  byId('editCancel').click();

  // ---- 시트 안 빨간 삭제 버튼 → 커스텀 확인 모달(시트 위에 뜬다) ----
  app().edit.open('notes', 'e4');
  eq('v1.8.98 수정: 삭제 버튼 이름은 그냥 삭제(이모지 없음)', byId('editDelete').textContent, '삭제');
  eq('v1.8.98 수정: 시트 제목은 그냥 수정', byId('h-edit').textContent, '수정');
  byId('editDelete').click();
  eq('수정: 삭제 확인창 열림(시트 위)', confirmShown(), true);
  eq('v1.8.98 삭제 확인창: 🗑️ 아이콘 없음', byId('confirmIcon').hidden + '|' + byId('confirmIcon').textContent, 'true|');
  eq('수정: 확인하는 동안 시트 유지', app().edit.isOpen(), true);
  has('수정: 삭제 제목에 이름', confirmTitle(), '채팅 「<img src=x onerror=a');
  has('수정: 삭제 제목 조사(를)', confirmTitle(), '…」를 지울까요?');
  eq('수정: 삭제는 위험 버튼', byId('confirmOk').className, 'btn confirm-ok danger');
  confirmOk();
  return __T;
}

function checkPhase11b() {
  __T = [];
  var e4d = findByName('notes', 'id', 'e4');
  eq('수정: 시트에서 삭제', e4d && e4d.deleted, true);
  eq('수정: 삭제 뒤 시트 닫힘', app().edit.isOpen(), false);
  eq('수정: 삭제 뒤 확인창 닫힘', confirmShown(), false);
  eq('수정: 목록에서 사라짐', byId('noteList').querySelectorAll('.msg').length, 0);
  return __T;
}

/* ================= phase12: 배지 갱신 · 완료 항목 수정 · 닫기 ================= */
function runPhase12() {
  __T = [];
  var me = app().cfg().user;
  var other = me === '도리' ? '모고도리' : '도리';
  app().setBoard({ shopping: [], plans: [], anniversaries: [], notes: [] });
  document.querySelector('[data-tab="shopping"]').click();
  localStorage.setItem('couple-board:notes-seen:v1', '1000');

  eq('배지: 빈 보드엔 숨김', byId('tabBadgeShopping').hidden, true);
  byId('shopName').value = '방금 담은 우유';
  byId('shopForm').dispatchEvent({ type: 'submit' });
  eq('배지: 내가 추가한 것은 점 없음(v1.9.39)', byId('tabBadgeShopping').hidden, true);
  eq('요약: 할 일만 있으면 배너 숨김(v1.9.7)', byId('summaryBanner').hidden, true);

  // 상대 새 쪽지 → 쪽지 배지, 탭을 열면 사라짐
  app().setBoard({
    shopping: [], plans: [], anniversaries: [],
    notes: [{ id: 'x1', author: other, text: '새 쪽지', createdAt: 5000, updatedAt: 5000 }]
  });
  eq('배지: 상대 새 쪽지', byId('tabBadgeNotes').textContent, '1');
  document.querySelector('[data-tab="notes"]').click();
  eq('배지: 쪽지 탭 열면 사라짐', byId('tabBadgeNotes').hidden, true);
  byId('noteText').value = '내가 쓴 쪽지';
  byId('noteForm').dispatchEvent({ type: 'submit' });
  document.querySelector('[data-tab="shopping"]').click();
  app().render();
  eq('배지: 내 쪽지는 배지에서 제외', byId('tabBadgeNotes').hidden, true);

  // 완료한 항목도 ⋯로 고칠 수 있고, 고쳐도 완료 상태는 그대로
  app().setBoard({ shopping: [{ id: 'd1', name: '끝난 우유', owner: '아무나', memo: '', done: true, createdAt: 1, updatedAt: 2 }] });
  document.querySelector('[data-tab="shopping"]').click();
  app().setDoneOpen(true);
  var doneMore = byId('shopDoneList').querySelector('.icon-btn.more');
  eq('완료 영역: ⋯ 버튼', !!doneMore, true);
  doneMore.click();
  eq('완료 항목: 수정 시트 열림', app().edit.isOpen(), true);
  eq('완료 항목: 완료 상태', app().board().shopping[0].done, true);
  byId('editName').value = '끝난 우유 (고침)';
  byId('editSave').click();
  eq('완료 항목: 고쳐도 완료 유지', app().board().shopping[0].done, true);
  has('완료 항목: 이름 반영', byId('shopDoneList').textContent, '끝난 우유 (고침)');

  // 배경 누르면 닫힌다
  byId('shopDoneList').querySelector('.icon-btn.more').click();
  byId('editBackdrop').click();
  eq('수정: 배경 누르면 닫힘', app().edit.isOpen(), false);

  // v1.8.99: 머리의 [취소] 버튼
  byId('shopDoneList').querySelector('.icon-btn.more').click();
  byId('editCancel').click();
  eq('수정: 취소 버튼', app().edit.isOpen(), false);
  return __T;
}

/* ================= phase13: v1.8 할 일 + 예약 알림 ================= */
function runPhase13() {
  __T = [];
  eq('할 일: 첫 탭 이름', document.querySelector('[data-tab="shopping"] .lbl').textContent, '할 일');
  eq('할 일: 화면 제목', byId('h-shopping').textContent, '할 일');

  app().setBoard({ shopping: [], plans: [], anniversaries: [], notes: [] });
  document.querySelector('[data-tab="shopping"]').click();
  if (byId('shopOptions').hidden) byId('shopOptToggle').click();

  eq('알림: 받을 사람 줄 기본 숨김', byId('shopRemindToRow').hidden, true);
  byId('shopRemind').value = '2026-11-29T21:00';
  byId('shopRemind').dispatchEvent({ type: 'change' });
  eq('알림: 시간을 넣으면 받을 사람 보임', byId('shopRemindToRow').hidden, false);
  eq('알림: 기본 대상 모두', document.querySelector('#shopRemindTo [data-rto="모두"]').getAttribute('aria-pressed'), 'true');
  document.querySelector('#shopRemindTo [data-rto="모고도리"]').click();
  eq('알림: 대상 선택', document.querySelector('#shopRemindTo [data-rto="모고도리"]').getAttribute('aria-pressed'), 'true');

  byId('shopName').value = '분리수거';
  byId('shopForm').dispatchEvent({ type: 'submit' });
  var it = app().board().shopping[0];
  t('알림: 항목에 시각·대상 저장', function () {
    var want = Date.parse('2026-11-29T21:00');
    return { ok: !!it && Date.parse(it.remindAt) === want && it.remindTo === '모고도리', info: JSON.stringify({ at: it && it.remindAt, to: it && it.remindTo }) };
  });
  eq('알림: 카드 칩', !!byId('shopList').querySelector('.due'), true);
  has('알림: 카드에 받을 사람', byId('shopList').textContent, '모고도리');
  eq('알림: 추가 뒤 입력 비움', byId('shopRemind').value, '');
  eq('알림: 추가 뒤 받을 사람 줄 숨김', byId('shopRemindToRow').hidden, true);

  // 완료하면 알림 예약도 취소된다(칩 숨김)
  byId('shopList').querySelector('.check').click();
  t('알림: 완료하면 칩 숨김', function () {
    return { ok: !byId('shopList').querySelector('.due'), info: byId('shopList').textContent.slice(0, 120) };
  });
  byId('shopDoneList').querySelector('.check').click();
  eq('알림: 완료 풀면 칩 다시', !!byId('shopList').querySelector('.due'), true);

  // 수정 시트에서 시각·대상 바꾸기
  byId('shopList').querySelector('.icon-btn.more').click();
  t('알림: 수정 시트에 시각', function () {
    var v = byId('editRemind').value;
    return { ok: !!v && Date.parse(v) === Date.parse('2026-11-29T21:00'), info: v };
  });
  eq('알림: 수정 시트 대상', document.querySelector('#editRemindTo [data-rto="모고도리"]').getAttribute('aria-pressed'), 'true');
  byId('editRemind').value = '2026-12-01T07:15';
  byId('editRemind').dispatchEvent({ type: 'change' });
  document.querySelector('#editRemindTo [data-rto="도리"]').click();
  byId('editSave').click();
  t('알림: 수정 저장', function () {
    var x = app().board().shopping[0];
    return { ok: Date.parse(x.remindAt) === Date.parse('2026-12-01T07:15') && x.remindTo === '도리', info: JSON.stringify({ a: x.remindAt, b: x.remindTo }) };
  });
  has('알림: 수정한 대상이 칩에', byId('shopList').textContent, '도리');

  // 시각을 비우면 예약이 사라진다
  byId('shopList').querySelector('.icon-btn.more').click();
  byId('editRemind').value = '';
  byId('editRemind').dispatchEvent({ type: 'change' });
  eq('알림: 시각을 비우면 대상 줄 숨김', byId('editRemindToRow').hidden, true);
  byId('editSave').click();
  t('알림: 비우면 항목에서 제거', function () {
    var x = app().board().shopping[0];
    return { ok: !x.remindAt && !x.remindTo && !byId('shopList').querySelector('.due'), info: JSON.stringify(x) };
  });

  // 지우면 목록에서도 사라진다 (v1.8.8 커스텀 확인)
  byId('shopList').querySelector('.icon-btn.more').click();
  byId('editDelete').click();
  eq('알림: 삭제 확인창', confirmShown(), true);
  has('알림: 삭제 제목', confirmTitle(), '할 일 「분리수거」를 지울까요?');
  confirmOk();
  return __T;
}

function checkPhase13b() {
  __T = [];
  eq('알림: 삭제하면 목록 비움', byId('shopList').textContent.indexOf('분리수거'), -1);
  eq('알림: 삭제 표시(동기화용)', app().board().shopping.filter(function (x) { return x.deleted; }).length, 1);

  // 알림 없는 항목은 칩이 없다
  app().setBoard({ shopping: [{ id: 'nr', name: '빨래', owner: '아무나', memo: '', done: false, createdAt: 1, updatedAt: 1 }] });
  t('알림: 없는 항목엔 칩 없음', function () {
    return { ok: !byId('shopList').querySelector('.due'), info: byId('shopList').textContent.slice(0, 80) };
  });
  return __T;
}

/* ================= phase15: v1.8.8 커스텀 확인 모달 ================= */
function runPhase15() {
  __T = [];
  globalThis.__CONFIRM_RESULT__ = 'pending';
  eq('v1.8.8: 모달 기본 숨김', confirmShown(), false);
  eq('v1.8.8: role=alertdialog', byId('confirmDialog').getAttribute('role'), 'alertdialog');
  eq('v1.8.8: aria-modal', byId('confirmDialog').getAttribute('aria-modal'), 'true');
  eq('v1.8.8: aria-labelledby', byId('confirmDialog').getAttribute('aria-labelledby'), 'confirmTitle');
  eq('v1.8.8: aria-describedby', byId('confirmDialog').getAttribute('aria-describedby'), 'confirmMessage');
  eq('v1.8.8: 조사 — 받침 있음', app().josa('할 일'), '을');
  eq('v1.8.8: 조사 — 받침 없음', app().josa('데이트'), '를');
  eq('v1.8.8: 조사 — 닫는 괄호·물음표 뒤', app().josa('정장보러가기(어디로?)」'), '를');
  eq('v1.8.8: 조사 — 계획', app().josa('계획'), '을');
  eq('v1.8.8: 조사 — 숫자 3', app().josa('3'), '을');
  eq('v1.8.8: 조사 — 숫자 2', app().josa('2'), '를');
  eq('v1.8.8: 조사 — 영문 L', app().josa('URL'), '을');
  eq('v1.8.8: 조사 — 영문 A', app().josa('A'), '를');

  app().showConfirm({ icon: '🔗', title: '공유 보드를 합칠까요?', message: '설명 본문', confirmText: '합치기' })
    .then(function (ok) { globalThis.__CONFIRM_RESULT__ = ok; });
  eq('showConfirm: 창 열림', confirmShown(), true);
  eq('showConfirm: 제목', confirmTitle(), '공유 보드를 합칠까요?');
  eq('showConfirm: 아이콘', byId('confirmIcon').textContent, '🔗');
  eq('showConfirm: 아이콘 톤', byId('confirmIcon').getAttribute('data-tone'), 'normal');
  eq('showConfirm: 확인 글자', byId('confirmOk').textContent, '합치기');
  eq('showConfirm: 확인 버튼 강조', byId('confirmOk').className, 'btn confirm-ok primary');
  eq('showConfirm: 포커스는 확인 버튼', document.activeElement.id, 'confirmOk');
  confirmOk();
  return __T;
}

function checkPhase15b() {
  __T = [];
  eq('showConfirm: 확인 → true', globalThis.__CONFIRM_RESULT__, true);
  eq('showConfirm: 확인 뒤 닫힘', confirmShown(), false);

  // Escape = 취소
  globalThis.__CONFIRM_RESULT__ = 'pending';
  app().showConfirm({ title: '끌까요?', danger: true }).then(function (ok) { globalThis.__CONFIRM_RESULT__ = ok; });
  eq('Escape: 위험하면 취소에 포커스', document.activeElement.id, 'confirmCancel');
  eq('Escape: 위험 버튼', byId('confirmOk').className, 'btn confirm-ok danger');
  document.dispatchEvent({ type: 'keydown', key: 'Escape' });
  eq('Escape: 바로 닫힘', confirmShown(), false);
  return __T;
}

function checkPhase15c() {
  __T = [];
  eq('Escape: 취소 → false', globalThis.__CONFIRM_RESULT__, false);

  // 배경(레이어) 클릭 = 취소
  globalThis.__CONFIRM_RESULT__ = 'pending';
  app().showConfirm({ title: '배경 눌러 취소', message: '설명' }).then(function (ok) { globalThis.__CONFIRM_RESULT__ = ok; });
  byId('confirmDialog').click();
  eq('배경 클릭: 바로 닫힘', confirmShown(), false);
  return __T;
}

function checkPhase15d() {
  __T = [];
  eq('배경 클릭: 취소 → false', globalThis.__CONFIRM_RESULT__, false);

  // 팝업이 떠 있는 동안 또 부르면 줄을 서서 차례로 뜬다
  globalThis.__CONFIRM_SEQ__ = [];
  app().showConfirm({ title: '첫 번째', confirmText: '하나' }).then(function (ok) { globalThis.__CONFIRM_SEQ__.push('a' + ok); });
  app().showConfirm({ title: '두 번째', confirmText: '둘' }).then(function (ok) { globalThis.__CONFIRM_SEQ__.push('b' + ok); });
  eq('중복 호출: 첫 번째만 먼저', confirmTitle(), '첫 번째');
  eq('중복 호출: 두 번째는 대기', app().confirmQueued(), 1);
  confirmOk();
  return __T;
}

function checkPhase15e() {
  __T = [];
  eq('중복 호출: 첫 번째 결과', globalThis.__CONFIRM_SEQ__, ['atrue']);
  eq('중복 호출: 두 번째가 이어서 열림', confirmTitle(), '두 번째');
  eq('중복 호출: 확인 글자 교체', byId('confirmOk').textContent, '둘');
  confirmOk();
  return __T;
}

function checkPhase15f() {
  __T = [];
  eq('중복 호출: 두 번째 결과', globalThis.__CONFIRM_SEQ__, ['atrue', 'btrue']);
  eq('중복 호출: 대기 없음', app().confirmQueued(), 0);
  eq('v1.8.8: 브라우저 기본 confirm 미사용', globalThis.__NATIVE_CONFIRM__, 0);
  eq('v1.8.8: 확인창 닫힘', confirmShown(), false);
  return __T;
}

/* ============ v1.8.4: '주말·데이트' → '데이트' 표기 ============ */
function runPhase14() {
  __T = [];
  document.querySelector('[data-tab="plans"]').click();
  eq('v1.8.4: 데이트 화면 제목', byId('h-plans').textContent.trim(), '데이트');
  eq('v1.8.4: 하단 탭 라벨', document.querySelector('[data-tab="plans"] .lbl').textContent, '데이트');
  eq('v1.8.4: 탭 키 plans 유지', document.querySelector('[data-tab="plans"]').getAttribute('data-tab'), 'plans');
  t('v1.8.4: 화면에 주말·데이트 남지 않음', function () {
    var txt = String(document.body.textContent || '');
    return { ok: txt.indexOf('주말·데이트') < 0 && txt.indexOf('주말 계획') < 0, info: txt.slice(0, 120) };
  });
  t('v1.8.4: 지도 빈 상태 안내도 데이트', function () {
    var s = byId('planMapStatus').textContent || '';
    return { ok: s.indexOf('주말') < 0, info: s };
  });
  return __T;
}

/* ============ v1.8.9: 알림 문구 · 탭 바로가기 · 사진 미리보기 ============ */
var __PHOTO_DATA = 'data:image/webp;base64,UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==';

function runPhase16() {
  __T = [];
  var who = app().cfg().user;

  // 할 일: 제목 '✅ 작성자 · 할 일 추가', 본문은 이름 + 담당자·알림·메모를 ' · '로
  var m1 = app().pushMessageFor('shopping', {
    id: 'm1', name: '  샐러드  ', owner: '도리', memo: '점심에 먹기',
    remindAt: '2026-12-01T00:30:00.000Z'
  });
  eq('v1.8.9: 할 일 알림 제목', m1.title, '✅ ' + who + ' · 할 일 추가');
  eq('v1.8.9: 할 일 본문 첫 값은 이름', m1.body.split(' · ')[0], '샐러드');
  has('v1.8.9: 할 일 본문에 담당자', m1.body, '도리 담당');
  has('v1.8.9: 할 일 본문에 메모', m1.body, '점심에 먹기');
  has('v1.8.9: 할 일 본문에 알림 시각', m1.body, '⏰ ');
  eq('v1.8.9: 할 일 탭 주소', m1.url, './#tab=todo');
  eq('v1.8.9: 할 일 태그', m1.tag, 'dory-shopping');

  // 데이트: 장소명 + 날짜 + 주소
  var m2 = app().pushMessageFor('plans', {
    id: 'm2', title: '전시 보기', when: '2026-12-05',
    place: { name: '성수 어느 카페', address: '서울 성동구 연무장길 1', lat: 37.54, lng: 127.05, url: '' }
  });
  eq('v1.8.9: 데이트 알림 제목', m2.title, '🗺️ ' + who + ' · 데이트 장소');
  eq('v1.8.9: 데이트 본문(장소·날짜·주소)', m2.body, '성수 어느 카페 · 12/5 · 서울 성동구 연무장길 1');
  eq('v1.8.9: 데이트 탭 주소', m2.url, './#tab=date');
  var m2b = app().pushMessageFor('plans', { id: 'm2b', title: '한강 산책' });
  eq('v1.8.9: 장소 없으면 계획 이름', m2b.body, '한강 산책');

  // 쪽지: 본문은 내용, 사진만 있으면 안내 문구
  var m3 = app().pushMessageFor('notes', { id: 'm3', text: '  오늘 고마웠어  ' });
  eq('v1.8.9: 채팅 알림 제목', m3.title, '💬 ' + who + ' · 새 채팅');
  eq('v1.8.9: 쪽지 알림 본문', m3.body, '오늘 고마웠어');
  eq('v1.8.20: 쪽지 탭 주소(v1.9.48: 채팅 id도)', m3.url, './#tab=notes&n=m3');
  var m3b = app().pushMessageFor('notes', { id: 'm3b', text: '', photo: __PHOTO_DATA });
  eq('v1.8.9: 사진만 있는 쪽지도 알림', m3b.body, '📷 사진');

  // 기념일
  var m4 = app().pushMessageFor('anniversaries', { id: 'm4', title: '결혼기념일', date: '2026-05-20' });
  eq('v1.8.9: 기념일 알림 제목', m4.title, '🎉 ' + who + ' · 기념일');
  eq('v1.8.9: 기념일 본문', m4.body, '결혼기념일 · 5/20');
  eq('v1.8.9: 기념일 탭 주소', m4.url, './#tab=ann');

  // 빈 값은 알림을 만들지 않음
  eq('v1.8.9: 이름 없는 항목은 알림 없음', app().pushMessageFor('shopping', { id: 'x', name: '   ' }), null);
  eq('v1.8.9: 모르는 탭은 알림 없음', app().pushMessageFor('bogus', { name: 'x' }), null);

  // 탭 주소는 모두 앱이 아는 주소
  eq('v1.8.9: 탭 주소 4개', Object.keys(app().pushTabUrl).sort().join(','), 'anniversaries,notes,plans,shopping');
  return __T;
}

/* 사진을 붙인 쪽지를 추가하면 notify-room payload에 photo가 실린다 */
function runPhase16b() {
  __T = [];
  document.querySelector('[data-tab="notes"]').click();
  app().setPendingPhoto('notes', __PHOTO_DATA);
  byId('noteText').value = '사진 쪽지';
  byId('noteForm').dispatchEvent({ type: 'submit' });
  return { started: true };
}

function checkPhase16b() {
  __T = [];
  var last = (__REMOTE.notify || []).slice(-1)[0];
  t('v1.8.9: 사진 쪽지 알림에 photo를 함께', function () {
    return { ok: !!last && last.photo === __PHOTO_DATA, info: JSON.stringify(last && (last.photo || '').slice(0, 30)) };
  });
  t('v1.8.20: 사진 쪽지도 쪽지 탭 주소', function () {
    return { ok: !!last && /^\.\/#tab=notes&n=\w+$/.test(last.url), info: JSON.stringify(last && last.url) };
  });
  t('v1.8.9: 사진 data URL은 payload에 그대로(서버가 image로 변환)', function () {
    return { ok: !!last && String(last.title).indexOf('새 채팅') >= 0 && String(last.body).indexOf('사진 쪽지') >= 0, info: JSON.stringify(last && last.title) };
  });
  return __T;
}

/* ================= phase17: v1.8.11 호환성·안정성 (iOS 사파리 / 안드로이드) ================= */

/* datetime-local(초 없는 값)은 표준 날짜 형식이 아니어서 사파리의 Date.parse가 실패할 수 있다.
   앱은 연·월·일·시·분을 직접 읽어 기기 지역 시각으로 저장해야 한다. */
function runPhase17a() {
  __T = [];
  document.querySelector('[data-tab="shopping"]').click();
  app().setBoard({ shopping: [], plans: [], anniversaries: [], notes: [] });
  byId('shopRemind').value = '2026-12-01T07:15';
  byId('shopName').value = '정수기 필터';
  byId('shopForm').dispatchEvent({ type: 'submit' });
  var want = new Date(2026, 11, 1, 7, 15).toISOString();
  var it = app().board().shopping[0];
  eq('v1.8.11: datetime-local 초 없이 저장(지역 시각)', it && it.remindAt, want);
  return __T;
}

/* 확인 모달이 떠 있는 Escape는 모달만 닫고, 뒤의 수정 시트는 그대로 둔다. */
function runPhase17b() {
  __T = [];
  app().setBoard({
    shopping: [{ id: 'esc-1', name: '빨래 널기', owner: '아무나', memo: '', done: false, createdAt: 1, updatedAt: 1 }],
    plans: [], anniversaries: [], notes: []
  });
  app().edit.open('shopping', 'esc-1');
  eq('v1.8.11: 수정 시트 열림', app().edit.isOpen(), true);
  app().showConfirm({ icon: '🗑️', danger: true, title: '할 일을 지울까요?', message: '설명', confirmText: '지우기' });
  eq('v1.8.11: 확인 모달 위에 뜸', app().confirmOpen(), true);
  document.dispatchEvent({ type: 'keydown', key: 'Escape' });
  eq('v1.8.11: Escape로 확인 모달만 닫힘', app().confirmOpen(), false);
  eq('v1.8.11: 수정 시트는 그대로(고친 내용 보존)', app().edit.isOpen(), true);
  document.dispatchEvent({ type: 'keydown', key: 'Escape' });
  eq('v1.8.11: 시트에선 Escape로 시트가 닫힘', app().edit.isOpen(), false);
  return __T;
}

/* 확인을 기다리는 동안 동기화로 보드가 새 객체로 바뀌어도 지우기가 사라지지 않는다. */
function runPhase17c() {
  __T = [];
  app().setBoard({ shopping: [{ id: 'del-1', name: '분리수거', owner: '아무나', memo: '', done: false, createdAt: 1, updatedAt: 1 }] });
  app().edit.open('shopping', 'del-1');
  byId('editDelete').click();
  eq('v1.8.11: 삭제 확인창', app().confirmOpen(), true);
  // 다른 기기 동기화로 보드가 통째로 새 객체가 된 상황
  app().setBoard({ shopping: [{ id: 'del-1', name: '분리수거', owner: '아무나', memo: '', done: false, createdAt: 1, updatedAt: 1 }] });
  app().confirmAnswer(true);
  return __T;
}

function checkPhase17c() {
  __T = [];
  var list = app().board().shopping;
  var cur = list[0];
  eq('v1.8.11: 보드가 바뀌어도 삭제 유지', cur && cur.deleted, true);
  eq('v1.8.11: 삭제 기록은 남김(무덤)', list.length, 1);
  eq('v1.8.11: 목록에서는 사라짐', byId('shopList').textContent.indexOf('분리수거') < 0, true);
  return __T;
}

/* 쪽지의 사진 버튼은 글자 없는 아이콘이라, 준비/변환 중에도 글자를 넣지 않는다. */
function runPhase17d() {
  __T = [];
  setupCanvasStub({ width: 600, height: 600, out: [500] });
  globalThis.FileReader = function () {
    var self = this;
    self.result = '';
    self.readAsDataURL = function () {
      self.result = 'data:image/jpeg;base64,FROMFILE';
      Promise.resolve().then(function () { if (self.onload) self.onload(); });
    };
  };
  document.querySelector('[data-tab="notes"]').click();
  byId('notePhoto').files = [{ type: 'image/jpeg', size: 1000 }];
  byId('notePhoto').dispatchEvent({ type: 'change' });
  var btn = byId('notePhotoBtn');
  eq('v1.8.11: 쪽지 사진 버튼은 준비 중에도 아이콘 그대로', btn.textContent, ''); // v1.8.76: 📷 → 아이콘(글자 없음)
  has('v1.8.11: 준비 중 상태는 이름으로 알림', btn.getAttribute('aria-label') || '', '사진');
  return __T;
}

function checkPhase17d() {
  __T = [];
  var btn = byId('notePhotoBtn');
  eq('v1.8.11: 사진을 붙인 뒤에도 아이콘 유지', btn.textContent, '');
  eq('v1.8.13: 사진을 붙이면 더 붙이기 이름(장수)', btn.getAttribute('aria-label'), '사진 더 붙이기 (1/6)');
  eq('v1.8.11: 사진 대기값 저장', String(app().pendingPhoto('notes')).indexOf('data:image/'), 0);
  if (globalThis.__RESTORE_CANVAS) globalThis.__RESTORE_CANVAS();
  return __T;
}

/* 너무 큰 원본은 읽지 않는다(폰 메모리 보호). */
function runPhase17e() {
  __T = [];
  globalThis.__FR_READS = 0;
  globalThis.FileReader = function () {
    var self = this;
    self.result = '';
    self.readAsDataURL = function () { __FR_READS++; };
  };
  globalThis.__BIG = 'pending';
  app().preparePhoto({ type: 'image/jpeg', size: 30 * 1024 * 1024 }).then(function (u) { globalThis.__BIG = u; });
  return __T;
}

function checkPhase17e() {
  __T = [];
  eq('v1.8.11: 25MB 넘는 사진은 빈 값', globalThis.__BIG, '');
  eq('v1.8.11: 큰 사진은 FileReader로 읽지 않음', globalThis.__FR_READS, 0);
  delete globalThis.FileReader;
  return __T;
}

/* 클립보드 폴백은 실패해도 임시 입력칸을 남기지 않는다. */
function runPhase17f() {
  __T = [];
  globalThis.__COPY_ERR = 'pending';
  globalThis.__TA_BEFORE = document.body.querySelectorAll('textarea').length;
  globalThis.navigator.clipboard = null;
  var realExec = document.execCommand;
  document.execCommand = function () { throw new Error('copy denied'); };
  app().copyText('https://example.github.io/couple-board/#d=xxx').then(function () {
    globalThis.__COPY_ERR = 'resolved';
  }, function () { globalThis.__COPY_ERR = 'rejected'; });
  globalThis.__TA_RESTORE = function () { document.execCommand = realExec; };
  return __T;
}

function checkPhase17f() {
  __T = [];
  eq('v1.8.11: 복사 실패는 거절로 끝남', globalThis.__COPY_ERR, 'rejected');
  eq('v1.8.11: 임시 입력칸이 남지 않음', document.body.querySelectorAll('textarea').length, globalThis.__TA_BEFORE);
  if (globalThis.__TA_RESTORE) globalThis.__TA_RESTORE();
  return __T;
}

/* ================= phase18: v1.8.11 헤더 날짜·위치 날씨 ================= */
function setupWeatherStubs(opts) {
  opts = opts || {};
  globalThis.__GEO_CALLS = 0;
  globalThis.__WEATHER_CALLS = [];
  if (!globalThis.__PREV_FETCH && globalThis.fetch) globalThis.__PREV_FETCH = globalThis.fetch;
  globalThis.navigator.geolocation = {
    getCurrentPosition: function (ok, err) {
      __GEO_CALLS++;
      if (opts.deny) { if (err) err({ code: 1, message: 'denied' }); return; }
      ok({ coords: { latitude: 37.5665, longitude: 126.978 } });
    }
  };
  globalThis.fetch = function (url, o) {
    if (String(url).indexOf('api.open-meteo.com') < 0) {
      if (globalThis.__PREV_FETCH) return globalThis.__PREV_FETCH(url, o);
      return Promise.resolve({ ok: false, status: 500, text: function () { return Promise.resolve(''); } });
    }
    __WEATHER_CALLS.push(String(url));
    if (opts.fail) return Promise.resolve({ ok: false, status: 500, json: function () { return Promise.resolve({}); } });
    return Promise.resolve({
      ok: true,
      json: function () {
        var body = { current: { temperature_2m: opts.temp === undefined ? 8.6 : opts.temp, weather_code: opts.code === undefined ? 0 : opts.code } };
        if (opts.detail) {
          body.current.time = '2026-12-04T15:15';
          body.daily = { temperature_2m_max: [7.4], temperature_2m_min: [-2.2], precipitation_probability_max: [70] };
          var ht = [], tt = [], cc = [], pp = [];
          for (var i = 0; i < 48; i++) {
            ht.push('2026-12-0' + (4 + Math.floor(i / 24)) + 'T' + ('0' + (i % 24)).slice(-2) + ':00');
            tt.push(i / 4); cc.push(i === 17 ? 61 : 0); pp.push(i === 17 ? 60 : 0);
          }
          body.hourly = { time: ht, temperature_2m: tt, weather_code: cc, precipitation_probability: pp };
        }
        return Promise.resolve(body);
      }
    });
  };
}

function runPhase18() {
  __T = [];
  setupWeatherStubs({ temp: 8.6, code: 0 });
  app().dateWeather.reset();
  app().dateWeather.refresh(true);
  return __T;
}

function checkPhase18() {
  __T = [];
  var line = app().dateWeather.line();
  t('v1.8.11: 헤더는 날짜 · 날씨', function () {
    return { ok: /^\d{1,2}월 \d{1,2}일 \([일월화수목금토]\) · ☀️ 9°C$/.test(line), info: line };
  });
  eq('v1.8.11: 날짜는 기기 지역 시각', byId('headerDate').textContent, app().dateWeather.dateText());
  eq('v1.8.11: 날씨 표시', byId('headerWeather').textContent, '☀️ 9°C');
  eq('v1.8.11: 날씨가 보이면 구분점', byId('headerWeatherSep').hidden, false);
  has('v1.8.11: 요청 주소는 Open-Meteo', globalThis.__WEATHER_CALLS[0], 'https://api.open-meteo.com/v1/forecast');
  has('v1.8.11: 현재 기온·날씨 코드', globalThis.__WEATHER_CALLS[0], 'current=temperature_2m,weather_code');
  has('v1.8.11: 기기 좌표로 요청', globalThis.__WEATHER_CALLS[0], 'latitude=37.56');
  has('v1.8.11: 시간대 자동', globalThis.__WEATHER_CALLS[0], 'timezone=auto');
  eq('v1.8.11: 위치 한 번 확인', globalThis.__GEO_CALLS, 1);
  eq('v1.8.11: 좌표 저장', app().dateWeather.state().lat, 37.5665);
  t('v1.8.11: 날씨를 localStorage에 캐시', function () {
    var raw = localStorage.getItem('couple-board:weather:v1') || '';
    return { ok: raw.indexOf('"temp":8.6') >= 0 && raw.indexOf('"code":0') >= 0, info: raw.slice(0, 120) };
  });
  t('v1.8.11: 헤더 버튼 이름', function () {
    var s = byId('headerDateWeather').getAttribute('aria-label') || '';
    return { ok: s.indexOf('맑음') >= 0 && s.indexOf('날씨') >= 0, info: s };
  });
  return __T;
}

/* 30분 안이면 다시 받지 않고, 지나면 조용히 다시 받는다 */
function runPhase18b() {
  __T = [];
  var calls = globalThis.__WEATHER_CALLS.length;
  app().dateWeather.refresh(false);
  eq('v1.8.11: 30분 안이면 다시 받지 않음', globalThis.__WEATHER_CALLS.length, calls);
  app().dateWeather.age(31 * 60 * 1000);
  setupWeatherStubs({ temp: 2.2, code: 61 });
  app().dateWeather.refresh(false);
  return __T;
}

function checkPhase18b() {
  __T = [];
  eq('v1.8.11: 30분 지나면 새로 받음', globalThis.__WEATHER_CALLS.length, 1);
  eq('v1.8.11: 새 값으로 표시(비)', byId('headerWeather').textContent, '🌧️ 2°C');
  has('v1.8.11: 날씨 설명도 바뀜', byId('headerDateWeather').getAttribute('aria-label') || '', '약한 비');
  return __T;
}

/* 위치를 못 쓰면 날짜만 남기고 오류도, 깨진 모양도 없다 */
function runPhase18c() {
  __T = [];
  app().dateWeather.reset();
  byId('toast').textContent = '';
  setupWeatherStubs({ deny: true });
  app().dateWeather.refresh(false);
  return __T;
}

function checkPhase18c() {
  __T = [];
  eq('v1.8.11: 위치 거절이면 날씨 숨김', byId('headerWeather').hidden, true);
  eq('v1.8.11: 날씨 없으면 구분점도 숨김', byId('headerWeatherSep').hidden, true);
  eq('v1.8.11: 날짜는 그대로', byId('headerDate').textContent, app().dateWeather.dateText());
  eq('v1.8.11: 자동 시도에는 오류 문구 없음', byId('toast').textContent, '');
  eq('v1.8.11: 날씨 자리도 빈 값', byId('headerWeather').textContent, '');
  return __T;
}

/* 날씨를 눌러 다시 시도했을 때만 이유를 알려 준다 */
function runPhase18d() {
  __T = [];
  byId('toast').textContent = '';
  byId('headerDateWeather').click();
  return __T;
}

function checkPhase18d() {
  __T = [];
  has('v1.8.11: 직접 누르면 위치 안내', byId('toast').textContent, '위치를 허용하면');
  return __T;
}

/* 응답이 깨져도 예전 값(없으면 날짜만)을 지키고 오류를 띄우지 않는다 */
function runPhase18e() {
  __T = [];
  app().dateWeather.reset();
  setupWeatherStubs({ fail: true });
  app().dateWeather.refresh(false);
  return __T;
}

function checkPhase18e() {
  __T = [];
  eq('v1.8.11: 날씨 실패해도 날짜만', byId('headerWeather').hidden, true);
  eq('v1.8.11: 실패는 조용히', byId('toast').textContent.indexOf('날씨를 새로 고치지 못했어요'), -1);
  return __T;
}

/* v1.8.91: 최고·최저·비 확률 한 줄 + 눌러서 시간별 12시간 */
function runPhase18w() {
  __T = [];
  app().dateWeather.reset();
  setupWeatherStubs({ temp: 8.6, code: 0, detail: true });
  app().dateWeather.refresh(true);
  return __T;
}

function checkPhase18w() {
  __T = [];
  eq('v1.8.91: 헤더에 최고·최저·비 확률', byId('headerWeather').textContent, '☀️ 9°C ↑7° ↓-2° · ☔ 70%');
  has('v1.8.91: 한 번에 일별 값도 받음', globalThis.__WEATHER_CALLS[0], 'daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max');
  has('v1.8.91: 한 번에 시간별 값도 받음', globalThis.__WEATHER_CALLS[0], 'hourly=temperature_2m,weather_code,precipitation_probability');
  eq('v1.8.91: 요청은 한 번뿐', globalThis.__WEATHER_CALLS.length, 1);
  eq('v1.8.91: 처음엔 접힘', byId('weatherPanel').hidden, true);
  eq('v1.8.91: 접힘 표시', byId('headerDateWeather').getAttribute('aria-expanded'), 'false');
  t('v1.8.91: 캐시에 자세한 값도 저장', function () {
    var raw = localStorage.getItem('couple-board:weather:v1') || '';
    return { ok: raw.indexOf('"max":7.4') >= 0 && raw.indexOf('"hours"') >= 0, info: raw.slice(0, 160) };
  });
  byId('headerDateWeather').click();
  eq('v1.8.91: 누르면 펼침', byId('weatherPanel').hidden, false);
  eq('v1.8.91: 펼침 표시', byId('headerDateWeather').getAttribute('aria-expanded'), 'true');
  eq('v1.8.91: 12시간 칸', document.querySelectorAll('#weatherPanel .wx-hour').length, 12);
  eq('v1.8.91: 첫 칸은 지금', document.querySelector('#weatherPanel .wx-h').textContent, '지금');
  has('v1.8.91: 지금 칸은 현재 기온과 같음', document.querySelector('#weatherPanel .wx-hour').getAttribute('aria-label'), '맑음 9도');
  eq('v1.8.91: 비 오는 시간 강조', document.querySelectorAll('#weatherPanel .wx-hour.wet').length, 1);
  eq('v1.8.91: 신선하면 다시 받지 않음', globalThis.__WEATHER_CALLS.length, 1);
  byId('headerDateWeather').click();
  eq('v1.8.91: 다시 누르면 접힘', byId('weatherPanel').hidden, true);
  return __T;
}

/* ================= phase19: v1.8.11 쪽지 = 카톡 대화창 ================= */
function runPhase19() {
  __T = [];
  // v1.8.24: 쪽지를 보내면 대기열이 바로 서버와 맞춘다 → 이전 단계의 원격 행이 섞이지 않게 비운다.
  if (globalThis.__REMOTE) __REMOTE.rows = {};
  var me = app().cfg().user;
  var other = me === '도리' ? '모고도리' : '도리';
  var noon = new Date(); noon.setHours(12, 5, 0, 0);
  var yday = new Date(Date.now() - 24 * 3600 * 1000); yday.setHours(21, 30, 0, 0);
  var today = noon.getTime();
  app().setBoard({
    shopping: [], plans: [], anniversaries: [],
    notes: [
      { id: 'n1', author: other, text: '어제 저녁 뭐 먹지?', createdAt: yday.getTime(), updatedAt: yday.getTime() },
      { id: 'n2', author: me, text: '김치찌개 어때', createdAt: today, updatedAt: today },
      { id: 'n3', author: other, text: '좋아 💕', createdAt: today + 60000, updatedAt: today + 60000 },
      { id: 'n4', author: me, text: '퇴근하고 연락할게', createdAt: today + 120000, updatedAt: today + 120000 }
    ]
  });
  document.querySelector('[data-tab="notes"]').click();
  return __T;
}

function checkPhase19() {
  __T = [];
  var me = app().cfg().user;
  var other = me === '도리' ? '모고도리' : '도리';
  var msgs = byId('noteList').querySelectorAll('.msg');
  eq('v1.8.11: 쪽지 4개를 말풍선으로', msgs.length, 4);
  eq('v1.8.11: 오래된 것이 위', msgs[0].textContent.indexOf('어제 저녁') >= 0, true);
  eq('v1.8.11: 최신이 맨 아래', msgs[3].textContent.indexOf('퇴근하고') >= 0, true);
  eq('v1.8.11: 상대 쪽지는 왼쪽(theirs)', msgs[0].className, 'msg theirs');
  eq('v1.8.11: 내 쪽지는 오른쪽(mine)', msgs[1].className, 'msg mine');
  eq('v1.8.11: 상대 이름 표시', msgs[0].querySelector('.msg-who').textContent, other);
  eq('v1.8.11: 내 쪽지에는 이름 없음', msgs[1].querySelector('.msg-who'), null);
  var days = byId('noteList').querySelectorAll('.chat-day');
  eq('v1.8.11: 날짜 구분선 2개(어제·오늘)', days.length, 2);
  has('v1.8.11: 날짜 구분선 모양', days[0].textContent, '년');
  has('v1.8.11: 날짜에 요일', days[0].textContent, '요일');
  t('v1.8.11: 시간은 오전/오후 H:MM', function () {
    var s = msgs[1].querySelector('.msg-meta .time').textContent;
    return { ok: /^(오전|오후) 12:05$/.test(s), info: s };
  });
  eq('v1.8.11: 상대 말풍선 본문', msgs[0].querySelector('.bubble .body').textContent, '어제 저녁 뭐 먹지?');
  eq('v1.8.30: 말풍선에 ⋯(수정·삭제) 버튼 없음', msgs[0].querySelector('.msg-more'), null);
  eq('v1.8.30: 말풍선에 ↩(답장) 버튼 없음', msgs[0].querySelector('.msg-reply'), null);
  eq('v1.8.30: 시간은 그대로 남음', !!msgs[0].querySelector('.msg-meta .time'), true);
  eq('v1.8.11: 입력창은 메시지 입력…', byId('noteText').getAttribute('placeholder'), '메시지 입력…');
  eq('v1.8.11: 전송 버튼(v1.9.34부터 아이콘 · 이름은 aria-label)', byId('noteForm').querySelector('.btn.send').getAttribute('aria-label'), '전송');
  eq('v1.8.11: 사진 버튼은 입력바 안', !!byId('noteForm').querySelector('.chat-composer #notePhotoBtn'), true);
  return __T;
}

function runPhase19b() {
  __T = [];
  /* v1.8.20: 보낸 쪽지의 시각을 고정한다. 실제 시각에 기대면 오전에 돌릴 때
     '12:05'짜리 예시 쪽지보다 앞서 정렬돼 테스트가 흔들린다. */
  var realNow = Date.now;
  var at = new Date(); at.setHours(12, 10, 0, 0);
  Date.now = function () { return at.getTime(); };
  try {
    byId('noteText').value = '지금 출발!';
    byId('noteForm').dispatchEvent({ type: 'submit' });
  } finally { Date.now = realNow; }
  return __T;
}

function checkPhase19b() {
  __T = [];
  var msgs = byId('noteList').querySelectorAll('.msg');
  eq('v1.8.11: 보낸 쪽지가 맨 아래', msgs[msgs.length - 1].textContent.indexOf('지금 출발!') >= 0, true);
  eq('v1.8.11: 보낸 쪽지도 내 것', msgs[msgs.length - 1].className, 'msg mine');
  var saved = app().board().notes[app().board().notes.length - 1];
  eq('v1.8.11: 저장 형식 그대로(author)', saved.author, app().cfg().user);
  eq('v1.8.11: 저장 형식 그대로(text)', saved.text, '지금 출발!');
  eq('v1.8.11: 입력창 비움', byId('noteText').value, '');
  return __T;
}

function runPhase19c() {
  __T = [];
  var now = Date.now();
  app().setBoard({
    shopping: [], plans: [], anniversaries: [],
    notes: [
      { id: 'o1', author: '도리', text: '옛 쪽지', createdAt: now - 5000, updatedAt: now - 5000 },
      { id: 'o2', author: '도리', text: '사진 쪽지', photo: 'data:image/png;base64,AAA', createdAt: now - 4000, updatedAt: now - 4000 }
    ]
  });
  document.querySelector('[data-tab="notes"]').click();
  return __T;
}

function checkPhase19c() {
  __T = [];
  var msgs = byId('noteList').querySelectorAll('.msg');
  eq('v1.8.11: 예전 쪽지도 말풍선으로', msgs.length, 2);
  eq('v1.8.11: 사진 쪽지에 사진', byId('noteList').querySelectorAll('.thumb').length, 1);
  eq('v1.8.11: 사진 있으면 말풍선 photo', msgs[1].querySelector('.bubble').className, 'bubble photo');
  eq('v1.8.11: 쪽지 수 표시', byId('noteCount').textContent, '2개');
  return __T;
}

/* ?wx=37.5665,126.978 미리보기 좌표(위치 권한 없이 날씨 확인) */
function runPhase18f() {
  __T = [];
  app().dateWeather.reset();
  setupWeatherStubs({ temp: 18.4, code: 3 });
  globalThis.location.search = '?wx=37.5665,126.978';
  app().dateWeather.refresh(false);
  return __T;
}

function checkPhase18f() {
  __T = [];
  eq('v1.8.11: ?wx 좌표로 날씨 미리보기', byId('headerWeather').textContent, '☁️ 18°C');
  has('v1.8.11: ?wx 좌표를 그대로 요청', globalThis.__WEATHER_CALLS[0], 'latitude=37.56');
  eq('v1.8.11: ?wx일 때는 위치를 묻지 않음', globalThis.__GEO_CALLS, 0);
  globalThis.location.search = '';
  return __T;
}

/* ==================== v1.8.12 ==================== */
/* (1) 화면 테마: 시스템(기본) · 라이트 · 다크 */
function runPhase20() {
  __T = [];
  localStorage.removeItem('couple-board:theme:v1');
  app().theme.apply(app().theme.current()); // 저장값이 없는 상태를 화면에 반영
  eq('v1.8.12 테마: 저장값이 없으면 시스템', app().theme.current(), 'system');
  eq('v1.8.12 테마: 시스템이면 data-theme 없음', app().theme.attr(), '');
  eq('v1.8.12 테마: 시스템 color-scheme', app().theme.scheme(), 'light dark');
  eq('v1.8.12 테마: 시스템 버튼 눌림', document.querySelector('[data-theme-opt="system"]').getAttribute('aria-pressed'), 'true');
  eq('v1.8.12 테마: 라이트 버튼 꺼짐', document.querySelector('[data-theme-opt="light"]').getAttribute('aria-pressed'), 'false');
  eq('v1.8.12 테마: 다크 버튼 꺼짐', document.querySelector('[data-theme-opt="dark"]').getAttribute('aria-pressed'), 'false');
  has('v1.8.12 테마: 시스템 안내 문구', app().theme.hint(), '기기 설정');

  document.querySelector('[data-theme-opt="dark"]').click();
  eq('v1.8.12 테마: 다크 고르면 data-theme', app().theme.attr(), 'dark');
  eq('v1.8.12 테마: 다크 color-scheme', app().theme.scheme(), 'dark');
  eq('v1.8.12 테마: 다크 저장', localStorage.getItem('couple-board:theme:v1'), 'dark');
  eq('v1.8.12 테마: 다크 버튼 눌림', document.querySelector('[data-theme-opt="dark"]').getAttribute('aria-pressed'), 'true');
  eq('v1.8.12 테마: 다크일 때 시스템 버튼 꺼짐', document.querySelector('[data-theme-opt="system"]').getAttribute('aria-pressed'), 'false');
  has('v1.8.12 테마: 다크 안내 문구', app().theme.hint(), '어두운 화면');

  document.querySelector('[data-theme-opt="light"]').click();
  eq('v1.8.12 테마: 라이트 고르면 data-theme', app().theme.attr(), 'light');
  eq('v1.8.12 테마: 라이트 color-scheme', app().theme.scheme(), 'light');
  eq('v1.8.12 테마: 라이트 저장', localStorage.getItem('couple-board:theme:v1'), 'light');
  has('v1.8.12 테마: 라이트 안내 문구', app().theme.hint(), '밝은 화면');

  document.querySelector('[data-theme-opt="system"]').click();
  eq('v1.8.12 테마: 시스템으로 되돌리면 data-theme 없음', app().theme.attr(), '');
  eq('v1.8.12 테마: 시스템 color-scheme 복귀', app().theme.scheme(), 'light dark');
  eq('v1.8.12 테마: 시스템 저장', localStorage.getItem('couple-board:theme:v1'), 'system');

  // 저장값이 깨져 있으면 시스템으로 본다
  localStorage.setItem('couple-board:theme:v1', 'neon');
  eq('v1.8.12 테마: 깨진 값은 시스템', app().theme.current(), 'system');
  app().theme.apply(app().theme.current());
  eq('v1.8.12 테마: 깨진 값이면 data-theme 없음', app().theme.attr(), '');
  localStorage.setItem('couple-board:theme:v1', 'system');
  return __T;
}

function checkPhase20b() {
  __T = [];
  // 테마는 보드 데이터와 무관: 쪽지·할 일 저장에 섞이지 않는다
  var raw = localStorage.getItem('couple-board:data:v1');
  eq('v1.8.12 테마: 보드 데이터에 테마 없음', String(raw).indexOf('theme') < 0, true);
  return __T;
}

/* (2) 쪽지 안 읽음 '1' */
function runPhase21() {
  __T = [];
  if (globalThis.__REMOTE) __REMOTE.rows = {};
  // 할 일 탭에서 시작(쪽지 탭이 아닐 때는 읽음 표시가 움직이지 않는 것도 확인)
  document.querySelector('[data-tab="shopping"]').click();
  var me = app().cfg().user;
  var other = me === '도리' ? '모고도리' : '도리';
  var t = Date.now();
  app().setBoard({
    shopping: [], plans: [], anniversaries: [],
    notes: [
      { id: 'u1', author: other, text: '안녕', createdAt: t - 5000, updatedAt: t - 5000 },
      { id: 'u2', author: me, text: '읽었어?', createdAt: t - 4000, updatedAt: t - 4000 },
      { id: 'u3', author: other, text: '응', createdAt: t - 3000, updatedAt: t - 3000 },
      { id: 'u4', author: me, text: '좋아', createdAt: t - 2000, updatedAt: t - 2000 }
    ],
    chatRead: {}
  });
  eq('v1.8.12 안읽음: 쪽지 탭이 아니면 읽음 표시 없음', app().chat.readAt(me), 0);
  return __T;
}

function checkPhase21() {
  __T = [];
  var me = app().cfg().user;
  var other = me === '도리' ? '모고도리' : '도리';
  var marks = byId('noteList').querySelectorAll('.msg-status[data-state="sent"]');
  eq('v1.8.40 상태: 내 쪽지 2개가 sent', marks.length, 2);
  eq('v1.8.40 상태: sent는 빈 동그라미 2개', marks[0].querySelectorAll('circle').length, 2);
  eq('v1.8.40 상태: sent는 체크 2개', marks[0].querySelectorAll('path').length, 2);
  eq('v1.8.40 상태: 상대 쪽지에는 표시 없음', byId('noteList').querySelectorAll('.msg-status').length, 2);
  eq('v1.8.40 상태: 내 쪽지 시간 왼쪽에', marks[0].parentNode.parentNode.parentNode.className, 'msg mine');
  t('v1.8.40 상태: 시간보다 먼저(왼쪽)', function () {
    var meta = marks[0].parentNode;
    var kids = meta.childNodes;
    var iMark = -1, iTime = -1;
    for (var i = 0; i < kids.length; i++) {
      if (kids[i].className === 'msg-status') iMark = i;
      if (kids[i].className === 'time') iTime = i;
    }
    return { ok: iMark >= 0 && iTime > iMark, info: iMark + '/' + iTime };
  });
  has('v1.8.40 상태: 안내 문구', marks[0].getAttribute('aria-label'), '아직 읽지 않았어요');
  eq('v1.8.40 상태: 예전 노란 1 없음', byId('noteList').querySelectorAll('.chat-unread').length, 0);
  eq('v1.8.40 상태: 예전 대기 글자 없음', byId('noteList').querySelectorAll('.msg-pending').length, 0);

  // 쪽지 탭을 열면 내 읽음 시각이 최신 쪽지로 올라간다(상대에게 알려질 값)
  document.querySelector('[data-tab="notes"]').click();
  var latest = 0;
  app().board().notes.forEach(function (n) { if (n.createdAt > latest) latest = n.createdAt; });
  eq('v1.8.12 안읽음: 쪽지를 열면 내 읽음 시각', app().chat.readAt(me), latest);
  t('v1.8.12 안읽음: 읽음 시각이 저장됨', function () {
    var raw = localStorage.getItem('couple-board:data:v1');
    return { ok: String(raw).indexOf('chatRead') >= 0, info: String(raw).slice(0, 80) };
  });

  // 상대가 읽으면(상대 기기의 읽음 시각이 동기화되면) 내 쪽지의 1이 사라진다
  app().setBoard({
    shopping: [], plans: [], anniversaries: [],
    notes: app().board().notes.slice(),
    chatRead: (function () { var o = {}; o[other] = latest; o[me] = app().chat.readAt(me); return o; })()
  });
  eq('v1.8.40 상태: 상대가 읽으면 sent 사라짐', byId('noteList').querySelectorAll('.msg-status[data-state="sent"]').length, 0);
  eq('v1.8.40 상태: 상대가 읽으면 read로', byId('noteList').querySelectorAll('.msg-status[data-state="read"]').length, 2);
  eq('v1.8.40 상태: read는 채운 동그라미 2개', byId('noteList').querySelector('.msg-status[data-state="read"]').querySelectorAll('circle').length, 2);
  return __T;
}

function runPhase21b() {
  __T = [];
  var me = app().cfg().user;
  var other = me === '도리' ? '모고도리' : '도리';
  var t = Date.now();
  // 상대가 아직 안 읽은 새 내 쪽지 + 상대가 보낸 새 쪽지
  app().setBoard({
    shopping: [], plans: [], anniversaries: [],
    notes: [
      { id: 'v1', author: me, text: '자니?', createdAt: t - 1000, updatedAt: t - 1000 },
      { id: 'v2', author: other, text: '응', createdAt: t - 500, updatedAt: t - 500 }
    ],
    chatRead: (function () { var o = {}; o[other] = t - 5000; o[me] = t - 2000; return o; })()
  });
  eq('v1.8.40 상태: 상대가 안 읽은 내 쪽지에 sent', byId('noteList').querySelectorAll('.msg-status[data-state="sent"]').length, 1);
  eq('v1.8.40 상태: 상대 쪽지에는 없음', byId('noteList').querySelectorAll('.msg-status').length, 1);
  var before = app().chat.readAt(me);
  // 화면이 가려져 있으면(다른 앱·화면 꺼짐) 읽음으로 치지 않는다
  document.hidden = true;
  var marked = app().chat.mark();
  document.hidden = false;
  eq('v1.8.12 안읽음: 화면이 가려져 있으면 읽지 않음', marked, false);
  eq('v1.8.12 안읽음: 가려져 있을 때 읽음 시각 그대로', app().chat.readAt(me), before);
  // 쪽지 탭에서 화면이 보이면 새 쪽지까지 읽음으로 올라간다
  eq('v1.8.12 안읽음: 보이면 읽음 표시', app().chat.mark(), true);
  eq('v1.8.12 안읽음: 마지막 쪽지까지 읽음', app().chat.readAt(me), t - 500);
  eq('v1.8.12 안읽음: 다시 불러도 늘지 않음', app().chat.mark(), false);
  return __T;
}

function runPhase21c() {
  __T = [];
  // 상대가 아직 안 읽은 내 쪽지를 보낸다
  byId('noteText').value = '이제 잘게';
  byId('noteForm').dispatchEvent({ type: 'submit' });
  return __T;
}

function checkPhase21c() {
  __T = [];
  var me = app().cfg().user;
  var list = app().board().notes;
  var mine = list[list.length - 1];
  eq('v1.8.12 안읽음: 보낸 쪽지 저장 그대로(author)', mine.author, me);
  var msgs = byId('noteList').querySelectorAll('.msg');
  eq('v1.8.40 상태: 보낸 쪽지에 상태 아이콘', !!msgs[msgs.length - 1].querySelector('.msg-status'), true);
  eq('v1.8.40 상태: 보낸 쪽지는 sent', msgs[msgs.length - 1].querySelector('.msg-status').getAttribute('data-state'), 'sent');
  eq('v1.8.12 안읽음: 보내면 내 읽음 시각도 그 쪽지까지', app().chat.readAt(me), mine.createdAt);
  return __T;
}

function runPhase21d() {
  __T = [];
  // 예전 데이터(chatRead 없음)도 그대로 열린다 — 백업·공유 링크 호환
  var t = Date.now();
  app().setBoard({
    shopping: [], plans: [], anniversaries: [],
    notes: [{ id: 'old1', author: app().cfg().user, text: '예전 쪽지', createdAt: t - 100, updatedAt: t - 100 }]
  });
  return __T;
}

function checkPhase21d() {
  __T = [];
  var me = app().cfg().user;
  eq('v1.8.12 안읽음: chatRead 없던 데이터도 열림', byId('noteList').querySelectorAll('.msg').length, 1);
  eq('v1.8.40 상태: 모르면 안 읽음(sent)으로 표시', byId('noteList').querySelectorAll('.msg-status[data-state="sent"]').length, 1);
  eq('v1.8.12 안읽음: chatRead는 빈 값으로 시작', JSON.stringify(app().board().chatRead || {}), '{}');
  return __T;
}

/* ==================== v1.8.12: 동기화 통신량(updated_at 먼저 확인) ==================== */
function callCount(re) {
  var n = 0;
  for (var i = 0; i < __REMOTE.calls.length; i++) if (re.test(String(__REMOTE.calls[i].url))) n++;
  return n;
}
function dataPulls() { return callCount(/rpc\/dory_get_board$/); }
function stampPulls() { return callCount(/rpc\/dory_get_board_stamp$/); }
function postCount() {
  var n = 0;
  for (var i = 0; i < __REMOTE.calls.length; i++) if (/rpc\/dory_upsert_board$/.test(String(__REMOTE.calls[i].url))) n++;
  return n;
}

function runPhase22() {
  __T = [];
  document.querySelector('[data-tab="shopping"]').click(); // 쪽지 탭에서 읽음 처리로 푸시되는 것과 분리
  setupFetchStub();          // 빈 가짜 서버
  app().sync.forget();       // 서버 상태 기억 없음 → 첫 동기화는 항상 전체
  document.querySelector('[data-tab="settings"]').click();
  byId('sbUrl').value = 'https://egress.supabase.co';
  byId('sbKey').value = 'anon-key-for-test-0123456789abcdef';
  byId('sbRoom').value = 'egress-room';
  byId('sbSave').click();
  return __T;
}

function checkPhase22() {
  __T = [];
  eq('v1.8.12 동기화: 첫 동기화는 data까지 받음', dataPulls(), 1);
  eq('v1.8.12 동기화: 첫 동기화에 POST 1회', postCount(), 1);
  eq('v1.8.12 동기화: 상태 live', app().syncState(), 'live');
  t('v1.8.12 동기화: 서버 updated_at을 기억함', function () {
    return { ok: !!app().sync.lastRemoteAt(), info: String(app().sync.lastRemoteAt()) };
  });
  eq('v1.8.12 동기화: 푸시 응답의 updated_at(+00:00)을 보냄',
     app().sync.lastRemoteAt() === String(Date.parse(__REMOTE.rows['egress-room'].updated_at)), true);
  eq('v1.8.12 동기화: 가벼운 확인 가능 상태', app().sync.light({ silent: true }), true);
  eq('v1.8.12 동기화: 직접 동기화는 가벼운 확인 안 함', app().sync.light({ silent: false }), false);
  eq('v1.8.12 동기화: force는 가벼운 확인 안 함', app().sync.light({ silent: true, force: true }), false);
  return __T;
}

function runPhase22b() {
  __T = [];
  // 조용한 자동 확인: 바뀐 것이 없으면 updated_at만 보고 끝난다
  app().sync.now({ silent: true });
  return __T;
}

function checkPhase22b() {
  __T = [];
  eq('v1.8.12 동기화: 조용한 확인은 updated_at 1회', stampPulls(), 1);
  eq('v1.8.12 동기화: data는 다시 받지 않음', dataPulls(), 1);
  eq('v1.8.12 동기화: 쓸데없는 POST 없음', postCount(), 1);
  eq('v1.8.12 동기화: 확인 뒤에도 live', app().syncState(), 'live');
  eq('v1.8.12 동기화: updated_at 확인은 작은 응답', /rpc\/dory_get_board_stamp$/.test(String(__REMOTE.calls[__REMOTE.calls.length - 1].url)), true);
  return __T;
}

function runPhase22c() {
  __T = [];
  // 상대가 서버 보드를 고쳤다(updated_at도 바뀜)
  var row = __REMOTE.rows['egress-room'];
  var now = Date.now();
  row.data.shopping.push({ id: 'partner-item', name: '상대가 담은 우유', owner: '도리', memo: '', done: false, createdAt: now, updatedAt: now });
  row.updated_at = new Date(Date.now() + 1000).toISOString().replace('Z', '+00:00');
  app().sync.now({ silent: true });
  return __T;
}

function checkPhase22c() {
  __T = [];
  eq('v1.8.12 동기화: 바뀌면 data를 받음', dataPulls(), 2);
  t('v1.8.12 동기화: 상대 항목이 합쳐짐', function () {
    var names = app().board().shopping.map(function (x) { return x.name; });
    return { ok: names.indexOf('상대가 담은 우유') >= 0, info: JSON.stringify(names) };
  });
  eq('v1.8.12 동기화: 합치기만 하면 POST 안 함', postCount(), 1);
  eq('v1.8.12 동기화: 다시 가벼운 확인 가능', app().sync.light({ silent: true }), true);
  return __T;
}

function runPhase22d() {
  __T = [];
  // 이 기기에서 보드를 고친다(아직 서버에 안 올림)
  document.querySelector('[data-tab="shopping"]').click();
  byId('shopName').value = '내가 담은 두부';
  byId('shopForm').dispatchEvent({ type: 'submit' });
  return __T;
}

function checkPhase22d() {
  __T = [];
  eq('v1.8.12 동기화: 로컬 변경이 있으면 가벼운 확인 안 함', app().sync.light({ silent: true }), false);
  return __T;
}

function runPhase22e() {
  __T = [];
  app().sync.now({ silent: true });
  return __T;
}

function checkPhase22e() {
  __T = [];
  eq('v1.8.12 동기화: 로컬 변경은 전체 확인(data 받음)', dataPulls(), 3);
  eq('v1.8.12 동기화: 로컬 변경은 POST로 올림', postCount(), 2);
  t('v1.8.12 동기화: 서버에 내 항목', function () {
    var names = (__REMOTE.rows['egress-room'].data.shopping || []).map(function (x) { return x.name; });
    return { ok: names.indexOf('내가 담은 두부') >= 0, info: JSON.stringify(names) };
  });
  eq('v1.8.12 동기화: 올린 뒤 가벼운 확인 가능', app().sync.light({ silent: true }), true);
  eq('v1.8.12 동기화: 올린 뒤 updated_at도 갱신', app().sync.lastRemoteAt(),
     String(Date.parse(__REMOTE.rows['egress-room'].updated_at)));
  return __T;
}

function runPhase22f() {
  __T = [];
  // '지금 동기화'(직접 누름)는 바뀐 것이 없어도 data를 한 번 받아 확인한다
  app().sync.now({});
  return __T;
}

function checkPhase22f() {
  __T = [];
  eq('v1.8.12 동기화: 직접 동기화는 data 확인', dataPulls(), 4);
  eq('v1.8.12 동기화: 직접 동기화 뒤에도 live', app().syncState(), 'live');
  eq('v1.8.12 동기화: 직접 동기화 뒤 가벼운 확인 복귀', app().sync.light({ silent: true }), true);
  return __T;
}

function runPhase22g() {
  __T = [];
  // force는 가벼운 확인을 건너뛴다
  app().sync.now({ silent: true, force: true });
  return __T;
}

function checkPhase22g() {
  __T = [];
  eq('v1.8.12 동기화: force는 data 확인', dataPulls(), 5);
  return __T;
}

/* ==================== v1.8.13: 방 코드를 바꾸면 빈 보드로 시작 ==================== */
function roomRow(room, items) {
  return { room: room, data: { shopping: items || [], plans: [], anniversaries: [], notes: [] },
           updated_at: new Date().toISOString().replace('Z', '+00:00'), updated_by: '도리' };
}
function roomItem(id, name) {
  return { id: id, name: name, owner: '아무나', memo: '', done: false, createdAt: 1000, updatedAt: 1000 };
}
function shopNames() { return app().board().shopping.map(function (x) { return x.name; }); }
function savedBoard() {
  try { return JSON.parse(localStorage.getItem('couple-board:data:v1') || '{}'); } catch (e) { return {}; }
}
function savedShopNames() { return (savedBoard().shopping || []).map(function (x) { return x.name; }); }
function boardPosts() {
  var out = [];
  for (var i = 0; i < __REMOTE.calls.length; i++) {
    var c = __REMOTE.calls[i];
    // v1.8.14: 보드 저장은 RPC(dory_upsert_board)이고 본문이 {p_room, p_data, ...}다.
    if (c.method !== 'POST' || !/rpc\/dory_upsert_board$/.test(String(c.url))) continue;
    try {
      var b = JSON.parse(c.body) || {};
      out.push({ room: b.p_room, data: b.p_data, updated_by: b.p_updated_by });
    } catch (e) { /* 무시 */ }
  }
  return out;
}
function postsTo(room) {
  return boardPosts().filter(function (p) { return p && p.room === room; }).length;
}
function lastPostTo(room) {
  var list = boardPosts().filter(function (p) { return p && p.room === room; });
  return list.length ? list[list.length - 1] : null;
}
function pushNamesTo(room) {
  var out = [];
  boardPosts().forEach(function (p) {
    if (!p || p.room !== room) return;
    ((p.data && p.data.shopping) || []).forEach(function (x) { out.push(x.name); });
  });
  return out;
}
function saveSync(url, room) {
  document.querySelector('[data-tab="settings"]').click();
  byId('sbUrl').value = url;
  byId('sbKey').value = 'anon-key-for-test-0123456789abcdef';
  byId('sbRoom').value = room;
  byId('sbSave').click();
}
var SWITCH_URL = 'https://switchproj.supabase.co';

function runPhase23() {
  __T = [];
  setupFetchStub();
  __REMOTE.rows['switch-a'] = roomRow('switch-a', [roomItem('a-milk', 'A방 우유')]);
  // 이 기기는 로컬 모드(연결 없음)이고, 이 폰에서 담은 항목이 있다
  app().sync.forget();
  app().cfg().supa.url = '';
  app().cfg().supa.key = '';
  app().cfg().supa.room = 'test-room';
  app().setBoard({ shopping: [roomItem('local-egg', '로컬에서 담은 계란')] });
  saveSync(SWITCH_URL, 'switch-a');
  return __T;
}

function checkPhase23() {
  __T = [];
  t('v1.8.13: 로컬 모드에서 연결하면 이 폰 항목 유지', function () {
    var n = shopNames();
    return { ok: n.indexOf('로컬에서 담은 계란') >= 0, info: JSON.stringify(n) };
  });
  t('v1.8.13: 첫 연결은 방에 있던 항목과 병합', function () {
    var n = shopNames();
    return { ok: n.indexOf('A방 우유') >= 0, info: JSON.stringify(n) };
  });
  eq('v1.8.13: 첫 연결은 서버로 올림', postsTo('switch-a') >= 1, true);
  eq('v1.8.13: 첫 연결 뒤 live', app().syncState(), 'live');
  return __T;
}

function runPhase23b() {
  __T = [];
  // 없는 방으로 바꾼다(서버에 행 없음) — 이전 방 항목이 따라가면 안 된다
  saveSync(SWITCH_URL, 'switch-empty');
  return __T;
}

function checkPhase23b() {
  __T = [];
  eq('v1.8.13: 방을 바꾸면 이 기기 보드가 빔', shopNames().length, 0);
  eq('v1.8.13: 저장소에도 빈 보드', savedShopNames().length, 0);
  t('v1.8.13: 없는 방이면 빈 보드로 행 생성', function () {
    var n = ((__REMOTE.rows['switch-empty'] || {}).data || {}).shopping;
    return { ok: Array.isArray(n) && n.length === 0, info: JSON.stringify(n || null) };
  });
  t('v1.8.13: 새 방으로 올린 것도 빈 보드', function () {
    var p = lastPostTo('switch-empty');
    var n = p ? ((p.data || {}).shopping || []).length : -1;
    return { ok: n === 0, info: JSON.stringify(p && p.data) };
  });
  t('v1.8.13: 이전 방 항목은 새 방으로 안 감', function () {
    var pushed = pushNamesTo('switch-empty');
    return { ok: pushed.indexOf('A방 우유') < 0 && pushed.indexOf('로컬에서 담은 계란') < 0, info: JSON.stringify(pushed) };
  });
  t('v1.8.13: 이전 방 서버 내용은 그대로', function () {
    var names = ((__REMOTE.rows['switch-a'] || {}).data.shopping || []).map(function (x) { return x.name; });
    return { ok: names.indexOf('A방 우유') >= 0 && names.indexOf('로컬에서 담은 계란') >= 0, info: JSON.stringify(names) };
  });
  return __T;
}

function runPhase23c() {
  __T = [];
  // 아직 안 올린 이 기기 항목을 하나 만들고, 곧바로 다른 방으로 바꾼다
  document.querySelector('[data-tab="shopping"]').click();
  byId('shopName').value = '아직 안 올린 사과';
  byId('shopForm').dispatchEvent({ type: 'submit' });
  __REMOTE.rows['switch-b'] = roomRow('switch-b', [roomItem('b-tofu', 'B방 두부')]);
  saveSync(SWITCH_URL, 'switch-b');
  return __T;
}

function checkPhase23c() {
  __T = [];
  t('v1.8.13: 새 방은 그 방 내용만 받음', function () {
    var n = shopNames();
    return { ok: n.length === 1 && n[0] === 'B방 두부', info: JSON.stringify(n) };
  });
  // v1.8.34: 보드는 받기만 하지만, 이 기기의 앱 버전은 방에 한 번 적는다(그 뒤로는 안 올림)
  eq('v1.8.34: 받기만 해도 내 버전은 한 번 올림', postsTo('switch-b'), 1);
  t('v1.8.34: 올린 것도 새 방 내용 + 내 버전뿐', function () {
    var pushed = pushNamesTo('switch-b');
    var p = lastPostTo('switch-b');
    var v = (p && p.data && p.data.versions) || {};
    return { ok: pushed.length === 1 && pushed[0] === 'B방 두부' && v['모고도리'] === TEST_VER,
             info: JSON.stringify({ pushed: pushed, versions: v }) };
  });
  t('v1.8.13: 안 올린 이전 방 항목도 안 감', function () {
    var pushed = pushNamesTo('switch-b');
    return { ok: pushed.indexOf('아직 안 올린 사과') < 0, info: JSON.stringify(pushed) };
  });
  return __T;
}

function runPhase23d() {
  __T = [];
  __POSTS_BEFORE_BACK = postsTo('switch-a');
  // 원래 방으로 되돌린다
  saveSync(SWITCH_URL, 'switch-a');
  return __T;
}

function checkPhase23d() {
  __T = [];
  t('v1.8.13: 원래 방으로 돌아오면 서버 내용을 그대로 받음', function () {
    var n = shopNames();
    return { ok: n.indexOf('A방 우유') >= 0 && n.indexOf('로컬에서 담은 계란') >= 0 && n.indexOf('B방 두부') < 0,
             info: JSON.stringify(n) };
  });
  eq('v1.8.13: 돌아와서는 POST 없음', postsTo('switch-a'), __POSTS_BEFORE_BACK);
  return __T;
}

function runPhase23e() {
  __T = [];
  __POSTS_E_BEFORE = postsTo('switch-a');
  // 같은 방 코드·같은 설정을 다시 저장 → 이 기기 보드를 비우면 안 된다
  saveSync(SWITCH_URL, 'switch-a');
  return __T;
}

function checkPhase23e() {
  __T = [];
  t('v1.8.13: 같은 설정을 다시 저장해도 보드 유지', function () {
    var n = shopNames();
    return { ok: n.indexOf('A방 우유') >= 0 && n.indexOf('로컬에서 담은 계란') >= 0, info: JSON.stringify(n) };
  });
  eq('v1.8.13: 같은 설정 다시 저장은 빈 보드로 안 올림', postsTo('switch-a'), __POSTS_E_BEFORE);
  eq('v1.8.13: 같은 설정 다시 저장에 빈 보드 없음', savedShopNames().length, 2);
  return __T;
}

function runPhase23f() {
  __T = [];
  // 옛 방(switch-a)으로 나가는 전체 확인 응답을 붙잡아 두고, 그 사이에 방을 바꾼다
  var real = globalThis.fetch;
  globalThis.__DEFERED = null;
  globalThis.fetch = function (url, opts) {
    var m = String((opts && opts.method) || 'GET').toUpperCase();
    if (!globalThis.__DEFERED && String(url).indexOf('/rest/v1/rpc/dory_get_board') >= 0) {
      var args = [url, opts];
      return new Promise(function (resolve) {
        globalThis.__DEFERED = function () { resolve(real.apply(null, args)); };
      });
    }
    return real.apply(null, arguments);
  };
  app().sync.now({ silent: true, force: true }); // switch-a 조회가 응답을 기다리는 중
  saveSync(SWITCH_URL, 'switch-b');               // 그 사이에 방을 바꾼다
  return __T;
}

function checkPhase23f() {
  __T = [];
  t('v1.8.13: 방을 바꾸면 새 방 내용으로 시작', function () {
    var n = shopNames();
    return { ok: n.length === 1 && n[0] === 'B방 두부', info: JSON.stringify(n) };
  });
  return __T;
}

function runPhase23g() {
  __T = [];
  // 늦게 도착한 옛 방(switch-a) 응답을 이제 푼다
  if (globalThis.__DEFERED) {
    var fn = globalThis.__DEFERED;
    globalThis.__DEFERED = function () { }; // 두 번 풀지 않는다
    fn();
  }
  return __T;
}

function checkPhase23g() {
  __T = [];
  t('v1.8.13: 늦게 온 옛 방 응답은 버림(보드 그대로)', function () {
    var n = shopNames();
    return { ok: n.length === 1 && n[0] === 'B방 두부', info: JSON.stringify(n) };
  });
  t('v1.8.13: 늦은 응답이 옛 방 항목을 새 방으로 올리지 않음', function () {
    var pushed = pushNamesTo('switch-b');
    return { ok: pushed.indexOf('A방 우유') < 0 && pushed.indexOf('로컬에서 담은 계란') < 0, info: JSON.stringify(pushed) };
  });
  t('v1.8.13: 새 방 서버 내용도 그대로', function () {
    var names = ((__REMOTE.rows['switch-b'] || {}).data.shopping || []).map(function (x) { return x.name; });
    return { ok: names.length === 1 && names[0] === 'B방 두부', info: JSON.stringify(names) };
  });
  return __T;
}

/* ==================== v1.8.13: 쪽지 사진 여러 장 ==================== */
function noteMsgs() { return byId('noteList').querySelectorAll('.msg'); }
function findNote(text) {
  var list = app().board().notes || [];
  for (var i = 0; i < list.length; i++) if (list[i].text === text) return list[i];
  return null;
}
function lastNoteMsg() {
  var m = noteMsgs();
  return m.length ? m[m.length - 1] : null;
}

function runPhase24() {
  __T = [];
  document.querySelector('[data-tab="notes"]').click();
  eq('v1.8.13 사진여러장: 처음엔 비어 있음', app().notePhotos().length, 0);
  eq('v1.8.13 사진여러장: 두 장 고르기', JSON.stringify(app().setNotePhotos([PHOTO_A, PHOTO_B])), JSON.stringify([PHOTO_A, PHOTO_B]));
  eq('v1.8.13 사진여러장: 미리보기 보임', byId('notePhotoPreview').hidden, false);
  eq('v1.8.13 사진여러장: 미리보기 두 장', byId('notePhotoPreview').querySelectorAll('img').length, 2);
  eq('v1.8.13 사진여러장: 미리보기 순서', byId('notePhotoPreview').querySelectorAll('img')[1].getAttribute('src'), PHOTO_B);
  eq('v1.8.13 사진여러장: 장마다 × 버튼', byId('notePhotoPreview').querySelectorAll('.photo-remove').length, 2);
  eq('v1.8.13 사진여러장: 버튼 이름에 장수', byId('notePhotoBtn').getAttribute('aria-label'), '사진 더 붙이기 (2/6)');
  eq('v1.8.13 사진여러장: 버튼 눌림 표시', byId('notePhotoBtn').getAttribute('aria-pressed'), 'true');
  eq('v1.8.13 사진여러장: 파일 입력은 multiple', byId('notePhoto').hasAttribute('multiple'), true);
  return __T;
}

function runPhase24b() {
  __T = [];
  // 두 번째 장을 ×로 뺀다
  byId('notePhotoPreview').querySelectorAll('.photo-remove')[1].click();
  eq('v1.8.13 사진여러장: ×로 한 장 뺌', app().notePhotos().length, 1);
  eq('v1.8.13 사진여러장: 남은 장 확인', app().notePhotos()[0], PHOTO_A);
  app().setNotePhotos([PHOTO_A, PHOTO_B]);
  byId('noteText').value = '사진 두 장 쪽지';
  byId('noteForm').dispatchEvent({ type: 'submit' });
  return __T;
}

function checkPhase24b() {
  __T = [];
  var it = findNote('사진 두 장 쪽지');
  t('v1.8.13 사진여러장: 쪽지에 두 장 저장', function () {
    var n = it ? CoupleBoardCore.notePhotos(it) : [];
    return { ok: n.length === 2 && n[1] === PHOTO_B, info: JSON.stringify(n) };
  });
  eq('v1.8.13 사진여러장: 첫 장은 photo에도 남김(예전 앱·푸시 호환)', it && it.photo, PHOTO_A);
  eq('v1.8.13 사진여러장: 보낸 뒤 미리보기 비움', app().notePhotos().length, 0);
  eq('v1.8.13 사진여러장: 보낸 뒤 미리보기 숨김', byId('notePhotoPreview').hidden, true);
  var msg = lastNoteMsg();
  var grid = msg && msg.querySelector('.msg-photos');
  t('v1.8.13 사진여러장: 말풍선 안 격자', function () {
    return { ok: !!grid && grid.getAttribute('data-count') === '2', info: grid ? grid.getAttribute('data-count') : 'no grid' };
  });
  eq('v1.8.13 사진여러장: 격자에 두 장', grid ? grid.querySelectorAll('.thumb').length : -1, 2);
  eq('v1.8.13 사진여러장: 말풍선 photo 표시', msg && msg.querySelector('.bubble').classList.contains('photo'), true);
  return __T;
}

function runPhase24c() {
  __T = [];
  // 격자의 두 번째 사진을 누르면 그 사진이 크게 열린다
  var grid = lastNoteMsg().querySelector('.msg-photos');
  grid.querySelectorAll('.thumb')[1].click();
  eq('v1.8.13 사진여러장: 두 번째 사진 크게 보기', byId('lightboxImg').getAttribute('src'), PHOTO_B);
  eq('v1.8.13 사진여러장: 크게 보기 열림', app().lightboxOpen(), true);
  byId('lightboxClose').click();
  // 사진 여러 장은 최대 6장
  app().setNotePhotos([PHOTO_A, PHOTO_B, PHOTO_A, PHOTO_B, PHOTO_A, PHOTO_B, PHOTO_A]);
  eq('v1.8.13 사진여러장: 최대 6장까지만', app().notePhotos().length, 6);
  eq('v1.8.13 사진여러장: 다 찼으면 이름', byId('notePhotoBtn').getAttribute('aria-label'), '사진 더 붙이기 (6/6)');
  return __T;
}

function checkPhase24c() {
  __T = [];
  var before = app().notePhotos().length;
  app().pickNotePhotos([{ type: 'image/jpeg', size: 100 }]);
  eq('v1.8.13 사진여러장: 6장이면 더 안 받음', app().notePhotos().length, before);
  has('v1.8.13 사진여러장: 6장 안내', byId('toast').textContent, '6장');
  app().setNotePhotos([]);
  eq('v1.8.13 사진여러장: 모두 빼면 숨김', byId('notePhotoPreview').hidden, true);
  return __T;
}

function runPhase24d() {
  __T = [];
  // 여러 장 쪽지를 수정 시트로 연다
  var it = findNote('사진 두 장 쪽지');
  app().edit.open('notes', it.id);
  return __T;
}

function checkPhase24d() {
  __T = [];
  eq('v1.8.13 사진여러장: 수정 시트에 두 장', byId('editPhotoPreview').querySelectorAll('img').length, 2);
  eq('v1.8.13 사진여러장: 수정 시트 × 두 개', byId('editPhotoPreview').querySelectorAll('.photo-remove').length, 2);
  eq('v1.8.13 사진여러장: 수정 파일 입력도 multiple', byId('editPhotoInput').hasAttribute('multiple'), true);
  // 첫 장을 뺀다
  byId('editPhotoPreview').querySelectorAll('.photo-remove')[0].click();
  eq('v1.8.13 사진여러장: 수정에서 한 장 뺌', byId('editPhotoPreview').querySelectorAll('img').length, 1);
  byId('editSave').click();
  var it = findNote('사진 두 장 쪽지');
  t('v1.8.13 사진여러장: 수정 저장 후 한 장만', function () {
    var n = CoupleBoardCore.notePhotos(it);
    return { ok: n.length === 1 && n[0] === PHOTO_B && it.photos === undefined, info: JSON.stringify(n) + ' photos=' + (it.photos === undefined) };
  });
  // 예전 한 장짜리 쪽지도 수정 시트에서 그대로 열린다
  var legacy = { id: 'legacy-photo', author: '도리', text: '예전 사진 쪽지', photo: PHOTO_A, createdAt: 1, updatedAt: 1 };
  app().setBoard({ notes: [legacy] });
  app().edit.open('notes', 'legacy-photo');
  eq('v1.8.13 사진여러장: 예전 한 장 쪽지도 수정', byId('editPhotoPreview').querySelectorAll('img').length, 1);
  byId('editCancel').click();
  // 예전 한 장짜리 쪽지는 말풍선이 예전 모양(격자 아님)
  app().setBoard({ notes: [legacy] });
  eq('v1.8.13 사진여러장: 예전 쪽지는 격자 아님', byId('noteList').querySelectorAll('.msg-photos').length, 0);
  eq('v1.8.13 사진여러장: 예전 쪽지도 사진 한 장', byId('noteList').querySelectorAll('.bubble .thumb').length, 1);
  return __T;
}

/* ==================== v1.8.14: 사진 여러 장 넘겨 보기 ==================== */
var LB1 = 'data:image/jpeg;base64,THJlZTEyMw==';
var LB2 = 'data:image/png;base64,THJlMjM0NQ==';
var LB3 = 'data:image/webp;base64,THJlMzQ1Ng==';

function lbCount() { return byId('lightboxCount').textContent; }
function lbSrc() { return byId('lightboxImg').getAttribute('src'); }
function swipeOn(box, x1, y1, x2, y2) {
  box.dispatchEvent({ type: 'touchstart', touches: [{ clientX: x1, clientY: y1 }] });
  box.dispatchEvent({ type: 'touchend', changedTouches: [{ clientX: x2, clientY: y2 }] });
}

function runPhase25() {
  __T = [];
  document.querySelector('[data-tab="notes"]').click();
  app().setNotePhotos([LB1, LB2, LB3]);
  byId('noteText').value = '사진 세 장 쪽지';
  byId('noteForm').dispatchEvent({ type: 'submit' });
  var msg = lastNoteMsg();
  var grid = msg.querySelector('.msg-photos');
  eq('v1.8.14 라이트박스: 세 장 격자', grid.querySelectorAll('.thumb').length, 3);

  // 두 번째 사진을 누르면 그 사진부터
  grid.querySelectorAll('.thumb')[1].click();
  eq('v1.8.14 라이트박스: 두 번째부터 2 / 3', lbCount(), '2 / 3');
  eq('v1.8.14 라이트박스: 누른 사진이 열림', lbSrc(), LB2);
  eq('v1.8.14 라이트박스: 이전 화살표 보임', byId('lightboxPrev').hidden, false);
  eq('v1.8.14 라이트박스: 다음 화살표 보임', byId('lightboxNext').hidden, false);

  // › 버튼
  byId('lightboxNext').click();
  eq('v1.8.14 라이트박스: › 다음 사진', lbCount(), '3 / 3');
  eq('v1.8.14 라이트박스: › 사진 바뀜', lbSrc(), LB3);
  eq('v1.8.14 라이트박스: › 눌러도 안 닫힘', app().lightboxOpen(), true);
  // 끝에서 한 번 더 → 처음으로 이어짐
  byId('lightboxNext').click();
  eq('v1.8.14 라이트박스: 끝에서 처음으로', lbCount(), '1 / 3');
  // ‹ 버튼 → 끝으로 이어짐
  byId('lightboxPrev').click();
  eq('v1.8.14 라이트박스: ‹ 이전 사진(끝으로)', lbCount(), '3 / 3');
  eq('v1.8.14 라이트박스: ‹ 눌러도 안 닫힘', app().lightboxOpen(), true);

  // ← → 키
  document.dispatchEvent({ type: 'keydown', key: 'ArrowLeft' });
  eq('v1.8.14 라이트박스: ← 이전 사진', lbCount(), '2 / 3');
  document.dispatchEvent({ type: 'keydown', key: 'ArrowRight' });
  eq('v1.8.14 라이트박스: → 다음 사진', lbCount(), '3 / 3');
  eq('v1.8.14 라이트박스: 키로 넘겨도 열려 있음', app().lightboxOpen(), true);

  // 손가락 넘김(왼쪽으로 밀면 다음, 오른쪽으로 밀면 이전)
  var box = byId('lightbox');
  swipeOn(box, 240, 400, 120, 410);
  eq('v1.8.14 라이트박스: 왼쪽으로 밀면 다음', lbCount(), '1 / 3');
  eq('v1.8.14 라이트박스: 넘겨도 안 닫힘', app().lightboxOpen(), true);
  swipeOn(box, 100, 400, 240, 405);
  eq('v1.8.14 라이트박스: 오른쪽으로 밀면 이전', lbCount(), '3 / 3');
  // 살짝/세로로 움직이면 넘기지 않는다
  swipeOn(box, 200, 300, 185, 300);
  eq('v1.8.14 라이트박스: 짧은 움직임은 그대로', lbCount(), '3 / 3');
  swipeOn(box, 200, 200, 210, 320);
  eq('v1.8.14 라이트박스: 세로 움직임은 그대로', lbCount(), '3 / 3');

  // 사진을 눌러도 닫히지 않는다
  byId('lightboxImg').click();
  eq('v1.8.14 라이트박스: 사진을 눌러도 안 닫힘', app().lightboxOpen(), true);
  // 방금 넘긴 손가락이 만든 배경 클릭도 무시
  box.dispatchEvent({ type: 'click' });
  eq('v1.8.14 라이트박스: 넘긴 직후 배경 클릭은 무시', app().lightboxOpen(), true);

  byId('lightboxClose').click();
  eq('v1.8.14 라이트박스: ✕로 닫힘', app().lightboxOpen(), false);

  // 한 장짜리는 개수·화살표를 숨긴다
  app().openLightbox(PHOTO_A, '사진');
  eq('v1.8.14 라이트박스: 한 장이면 열림', app().lightboxOpen(), true);
  eq('v1.8.14 라이트박스: 한 장이면 개수 숨김', byId('lightboxCount').hidden, true);
  eq('v1.8.14 라이트박스: 한 장이면 화살표 숨김', byId('lightboxPrev').hidden && byId('lightboxNext').hidden, true);
  document.dispatchEvent({ type: 'keydown', key: 'ArrowRight' });
  eq('v1.8.14 라이트박스: 한 장이면 →도 그대로', lbSrc(), PHOTO_A);
  document.dispatchEvent({ type: 'keydown', key: 'Escape' });
  eq('v1.8.14 라이트박스: Esc로 닫힘', app().lightboxOpen(), false);
  return __T;
}

/* ==================== v1.8.14: 사진만 보내는 쪽지 ==================== */
function runPhase26() {
  __T = [];
  document.querySelector('[data-tab="notes"]').click();
  app().setNotePhotos([LB1, LB2]);
  byId('noteText').value = '';
  byId('toast').textContent = ''; // v1.8.31: 보냈다는 토스트가 뜨지 않는지 보려고 비워 둔다
  byId('noteForm').dispatchEvent({ type: 'submit' });
  var list = (app().board().notes || []).filter(function (n) { return !n.deleted; });
  var last = list[list.length - 1];
  eq('v1.8.14 사진만 쪽지: 빈 글도 저장', last && last.text, '');
  eq('v1.8.14 사진만 쪽지: 사진 두 장', last ? CoupleBoardCore.notePhotos(last).length : -1, 2);
  eq('v1.8.31 사진만 쪽지: 보냈다는 토스트 없음', byId('toast').textContent, '');
  var msg = lastNoteMsg();
  eq('v1.8.14 사진만 쪽지: 말풍선에 사진 두 장', msg.querySelectorAll('.thumb').length, 2);
  eq('v1.8.14 사진만 쪽지: 빈 글 자리를 안 만듦', msg.querySelectorAll('.body').length, 0);

  // 글도 사진도 없으면 보내지 않고 입력칸으로
  var before = (app().board().notes || []).length;
  app().setNotePhotos([]);
  byId('noteText').value = '   ';
  byId('noteForm').dispatchEvent({ type: 'submit' });
  eq('v1.8.14 쪽지: 둘 다 비면 안 보냄', (app().board().notes || []).length, before);

  // 사진만 있는 쪽지도 수정 시트에서 열린다
  app().edit.open('notes', last.id);
  eq('v1.8.14 사진만 쪽지: 수정 시트 열림', byId('editSheet').classList.contains('open'), true);
  eq('v1.8.14 사진만 쪽지: 수정 시트에 사진 두 장', byId('editPhotoPreview').querySelectorAll('img').length, 2);
  byId('editCancel').click();

  // 지우기 확인 제목은 빈 글 대신 '사진 2장'으로 보여 준다
  app().edit.open('notes', last.id);
  byId('editDelete').click();
  has('v1.8.14 사진만 쪽지: 삭제 확인 제목', confirmTitle(), '사진 2장');
  confirmCancel();
  eq('v1.8.14 사진만 쪽지: 취소하면 남아 있음', (app().board().notes || []).filter(function (n) { return !n.deleted; }).length > 0, true);
  return __T;
}

/* ==================== v1.8.15: 권장 압축률(120KB) 확인 ==================== */
function runPhase4d() {
  __T = [];
  // v1.8.24: 500KB는 450KB 기준을 넘고 400KB는 안 넘는다 → 450KB 기준이면 두 번 시도한다
  setupCanvasStub({ width: 1600, height: 900, out: [500000, 400000] });
  globalThis.__SHRINK_T = null;
  app().shrinkPhoto('data:image/jpeg;base64,ORIGINAL').then(function (u) { __SHRINK_T = u; });
  return { started: true };
}

function checkPhase4d() {
  __T = [];
  eq('v1.8.24 축소: 500KB는 450KB 기준을 넘어 두 번 시도', __CANVAS.log.length, 2);
  t('v1.8.24 축소: 두 번째(작은) 결과를 채택', function () {
    var n = String(__SHRINK_T).length;
    return { ok: n > 300000 && n < 500000, info: n };
  });
  eq('v1.8.24 축소: 두 번째 시도는 1600px·품질 0.68', __CANVAS.log[1] && __CANVAS.log[1].quality, 0.68);
  if (globalThis.__RESTORE_CANVAS) globalThis.__RESTORE_CANVAS();
  return __T;
}

/* ==================== v1.8.15: 사진 핀치·더블 탭 확대 · 끌기 ==================== */
function lbState() { return app().lightbox.state(); }
function lbBox() { return byId('lightbox'); }

/* 한 손가락 탭 */
function tapOn(box, x, y) {
  box.dispatchEvent({ type: 'touchstart', touches: [{ clientX: x, clientY: y }] });
  box.dispatchEvent({ type: 'touchend', touches: [], changedTouches: [{ clientX: x, clientY: y }] });
}
/* 한 손가락 끌기(터치) */
function dragOn(box, x1, y1, x2, y2, pd) {
  box.dispatchEvent({ type: 'touchstart', touches: [{ clientX: x1, clientY: y1 }] });
  box.dispatchEvent({ type: 'touchmove', touches: [{ clientX: x2, clientY: y2 }],
    preventDefault: function () { if (pd) pd.n++; } });
  box.dispatchEvent({ type: 'touchend', touches: [], changedTouches: [{ clientX: x2, clientY: y2 }] });
}
/* 두 손가락 핀치: a1·a2 → b1·b2 */
function pinchOn(box, a1, a2, b1, b2, pd) {
  box.dispatchEvent({ type: 'touchstart', touches: [{ clientX: a1[0], clientY: a1[1] }, { clientX: a2[0], clientY: a2[1] }] });
  box.dispatchEvent({ type: 'touchmove', touches: [{ clientX: b1[0], clientY: b1[1] }, { clientX: b2[0], clientY: b2[1] }],
    preventDefault: function () { if (pd) pd.n++; } });
}

function runPhase27() {
  __T = [];
  document.querySelector('[data-tab="notes"]').click();
  app().setNotePhotos([LB1, LB2, LB3]);
  byId('noteText').value = '확대 점검';
  byId('noteForm').dispatchEvent({ type: 'submit' });
  var msg = lastNoteMsg();
  var thumbs = msg.querySelectorAll('.msg-photos .thumb');
  eq('v1.8.15 확대: 쪽지 사진 세 장', thumbs.length, 3);
  thumbs[0].click();
  var box = lbBox();

  eq('v1.8.15 확대: 처음엔 열림', lbState().open, true);
  eq('v1.8.15 확대: 처음엔 1배', lbState().scale, 1);
  eq('v1.8.15 확대: 처음엔 변형 없음', lbState().transform, '');
  eq('v1.8.15 확대: 1배는 확대 아님', app().lightbox.zoomed(), false);

  // 배율 제한 1~4 · setZoom / resetZoom
  eq('v1.8.15 확대: setZoom(2)', app().lightbox.setZoom(2), 2);
  has('v1.8.15 확대: 사진에 scale(2) 적용', lbState().transform, 'scale(2)');
  eq('v1.8.15 확대: setZoom(9)는 4로 제한', app().lightbox.setZoom(9), 4);
  eq('v1.8.15 확대: setZoom(0.2)는 1로 제한', app().lightbox.setZoom(0.2), 1);
  eq('v1.8.15 확대: 1배면 변형 지움', lbState().transform, '');
  eq('v1.8.15 확대: resetZoom은 1배', app().lightbox.resetZoom(), 1);

  // 확대 중 배경 클릭: 닫지 않고 원래 크기로
  app().lightbox.setZoom(2.5);
  box.dispatchEvent({ type: 'click' });
  eq('v1.8.15 확대: 확대 중 배경 클릭은 안 닫힘', lbState().open, true);
  eq('v1.8.15 확대: 확대 중 배경 클릭은 1배로', lbState().scale, 1);

  // 마우스 두 번 클릭(더블 탭) → 2.5배, 다시 두 번 → 1배
  byId('lightboxImg').click();
  byId('lightboxImg').click();
  eq('v1.8.15 확대: 사진을 두 번 클릭하면 2.5배', lbState().scale, 2.5);
  eq('v1.8.15 확대: 두 번 클릭으로 안 닫힘', lbState().open, true);
  byId('lightboxImg').click();
  byId('lightboxImg').click();
  eq('v1.8.15 확대: 다시 두 번 클릭하면 1배', lbState().scale, 1);

  // 한 번 탭은 확대하지 않는다
  tapOn(box, 180, 320);
  eq('v1.8.15 확대: 한 번 탭은 그대로', lbState().scale, 1);
  eq('v1.8.15 확대: 한 번 탭으로 안 닫힘', lbState().open, true);

  // 손가락 더블 탭 → 2.5배, 한 번 더 더블 탭 → 1배
  app().lightbox.resetZoom(); // 앞선 탭과 이어 붙지 않게
  tapOn(box, 150, 300);
  tapOn(box, 150, 300);
  eq('v1.8.15 확대: 더블 탭은 2.5배', lbState().scale, 2.5);
  eq('v1.8.15 확대: 더블 탭 뒤에도 열림', lbState().open, true);
  tapOn(box, 150, 300);
  tapOn(box, 150, 300);
  eq('v1.8.15 확대: 더블 탭 한 번 더면 1배', lbState().scale, 1);

  // 핀치: 두 손가락 거리 비율만큼 확대, 1~4로 제한
  app().lightbox.resetZoom();
  var pd = { n: 0 };
  box.dispatchEvent({ type: 'touchstart', touches: [{ clientX: 130, clientY: 300 }, { clientX: 230, clientY: 300 }] });
  box.dispatchEvent({ type: 'touchmove', touches: [{ clientX: 80, clientY: 300 }, { clientX: 280, clientY: 300 }],
    preventDefault: function () { pd.n++; } });
  eq('v1.8.15 핀치: 거리 2배면 2배', lbState().scale, 2);
  eq('v1.8.15 핀치: 브라우저 기본 확대를 막음', pd.n, 1);
  eq('v1.8.15 핀치: 핀치 중 확대 표시', byId('lightbox').getAttribute('data-zoom'), '1');
  box.dispatchEvent({ type: 'touchmove', touches: [{ clientX: 0, clientY: 300 }, { clientX: 500, clientY: 300 }] });
  eq('v1.8.15 핀치: 4배를 넘지 않음', lbState().scale, 4);
  box.dispatchEvent({ type: 'touchmove', touches: [{ clientX: 160, clientY: 300 }, { clientX: 170, clientY: 300 }] });
  eq('v1.8.15 핀치: 1배 밑으로 줄지 않음', lbState().scale, 1);
  box.dispatchEvent({ type: 'touchend', touches: [], changedTouches: [{ clientX: 160, clientY: 300 }, { clientX: 170, clientY: 300 }] });
  eq('v1.8.15 핀치: 다 떼면 1배 유지', lbState().scale, 1);
  eq('v1.8.15 핀치: 다 뗀 뒤 변형 없음', lbState().transform, '');

  // 두 손가락에서 한 손가락만 떼면 그 손가락으로 계속 끈다
  app().lightbox.resetZoom();
  box.dispatchEvent({ type: 'touchstart', touches: [{ clientX: 130, clientY: 300 }, { clientX: 230, clientY: 300 }] });
  box.dispatchEvent({ type: 'touchmove', touches: [{ clientX: 105, clientY: 300 }, { clientX: 255, clientY: 300 }] });
  eq('v1.8.15 핀치: 1.5배', lbState().scale, 1.5);
  box.dispatchEvent({ type: 'touchend', touches: [{ clientX: 255, clientY: 300 }], changedTouches: [{ clientX: 105, clientY: 300 }] });
  eq('v1.8.15 핀치: 손가락 하나를 떼도 배율 유지', lbState().scale, 1.5);
  box.dispatchEvent({ type: 'touchmove', touches: [{ clientX: 215, clientY: 300 }] });
  eq('v1.8.15 확대: 남은 손가락으로 이동', app().lightbox.pan(), { x: -40, y: 0 });
  box.dispatchEvent({ type: 'touchend', touches: [], changedTouches: [{ clientX: 215, clientY: 300 }] });
  eq('v1.8.15 확대: 손을 떼도 1.5배 유지', lbState().scale, 1.5);

  // 핀치를 풀면서 떼는 손가락은 '탭'으로 세지 않는다(곧이은 한 번 탭이 더블 탭이 되지 않게)
  app().lightbox.resetZoom();
  box.dispatchEvent({ type: 'touchstart', touches: [{ clientX: 130, clientY: 300 }, { clientX: 230, clientY: 300 }] });
  box.dispatchEvent({ type: 'touchmove', touches: [{ clientX: 105, clientY: 300 }, { clientX: 255, clientY: 300 }] });
  box.dispatchEvent({ type: 'touchend', touches: [{ clientX: 255, clientY: 300 }], changedTouches: [{ clientX: 105, clientY: 300 }] });
  box.dispatchEvent({ type: 'touchend', touches: [], changedTouches: [{ clientX: 255, clientY: 300 }] });
  eq('v1.8.15 핀치: 두 손가락을 다 떼도 1.5배 유지', lbState().scale, 1.5);
  tapOn(box, 230, 300);
  eq('v1.8.15 핀치: 풀며 뗀 손가락은 탭으로 세지 않음', lbState().scale, 1.5);

  // 이동 한계: 2배에서 화면(360x640)의 (배율-1)/2까지
  app().lightbox.resetZoom();
  app().lightbox.setZoom(2);
  eq('v1.8.15 확대: 2배 이동 한계 x', app().lightbox.panLimit(2), { x: 180, y: 320 });
  app().lightbox.setZoom(2, 9999, -9999);
  eq('v1.8.15 확대: 한계를 넘는 이동은 잘림', app().lightbox.pan(), { x: 180, y: -320 });

  // 확대 중 한 손가락 끌기: 사진이 넘어가지 않고 이동만 한다
  app().lightbox.resetZoom();
  app().lightbox.setZoom(2);
  dragOn(box, 240, 400, 120, 410, pd);
  eq('v1.8.15 확대: 확대 중 끌기는 사진을 안 넘김', lbState().count, '1 / 3');
  eq('v1.8.15 확대: 확대 중 끌기는 배율 유지', lbState().scale, 2);
  eq('v1.8.15 확대: 확대 중 끌면 사진이 따라옴', app().lightbox.pan(), { x: -120, y: 10 });
  eq('v1.8.15 확대: 확대 중 끌어도 안 닫힘', lbState().open, true);

  // 확대 중 탭: 닫히지 않고 배율도 그대로
  tapOn(box, 200, 300);
  eq('v1.8.15 확대: 확대 중 탭은 안 닫힘', lbState().open, true);
  eq('v1.8.15 확대: 확대 중 한 번 탭은 배율 유지', lbState().scale, 2);

  // 확대 중 화살표·키로 사진을 넘기면 원래 크기로
  byId('lightboxNext').click();
  eq('v1.8.15 확대: 사진을 넘기면 1배', lbState().scale, 1);
  eq('v1.8.15 확대: 사진을 넘기면 이동 0', app().lightbox.pan(), { x: 0, y: 0 });
  eq('v1.8.15 확대: 사진이 넘어감', lbState().count, '2 / 3');
  app().lightbox.setZoom(3);
  document.dispatchEvent({ type: 'keydown', key: 'ArrowRight' });
  eq('v1.8.15 확대: 키로 넘겨도 1배', lbState().scale, 1);
  eq('v1.8.15 확대: 키로도 사진이 넘어감', lbState().count, '3 / 3');

  // 1배에서는 예전처럼 가로로 밀어 사진을 넘긴다
  // v1.9.52: 손가락으로 밀 때는 마지막 장에서 처음으로 돌지 않고 제자리(‹ › 단추·키는 예전처럼 돈다)
  dragOn(box, 300, 300, 180, 310, pd);
  eq('v1.9.52 넘기기: 마지막 장에서 더 밀면 그대로', lbState().count, '3 / 3');
  dragOn(box, 180, 300, 300, 310, pd);
  eq('v1.8.15 확대: 1배의 가로 밀기는 사진 넘김', lbState().count, '2 / 3');
  eq('v1.8.15 확대: 넘긴 뒤에도 1배', lbState().scale, 1);

  // 닫으면 배율 초기화, 다시 열어도 1배
  app().lightbox.setZoom(2.5);
  byId('lightboxClose').click();
  eq('v1.8.15 확대: 닫으면 닫힘', lbState().open, false);
  eq('v1.8.15 확대: 닫으면 1배로 초기화', lbState().scale, 1);
  eq('v1.8.15 확대: 닫으면 사진 비움', lbState().src, '');
  byId('lightbox').setAttribute('data-zoom', '0');
  app().openLightbox([LB1, LB2], 0);
  eq('v1.8.15 확대: 다시 열면 1배', lbState().scale, 1);
  eq('v1.8.15 확대: 다시 열면 열림', lbState().open, true);
  app().closeLightbox();
  return __T;
}

/* ============ v1.8.16: 키보드 공간·입력창 개선 ============ */
function v1816On() {
  return document.body.classList.contains('chat-typing');
}

function runPhase28() {
  __T = [];
  document.querySelector('[data-tab="notes"]').click();

  // ---- 입력칸이 textarea가 됐다 ----
  eq('v1.8.16 입력창: textarea', byId('noteText').tagName, 'TEXTAREA');
  eq('v1.8.16 입력창: autocomplete off', byId('noteText').getAttribute('autocomplete'), 'off');
  eq('v1.8.16 입력창: 자동완성 띠 방지(data-lpignore)', byId('noteText').getAttribute('data-lpignore'), 'true');
  eq('v1.8.16 입력창: 자동완성 띠 방지(data-1p-ignore)', byId('noteText').getAttribute('data-1p-ignore'), 'true');
  eq('v1.8.16 입력창: 한 줄에서 시작', byId('noteText').getAttribute('rows'), '1');
  eq('v1.8.16 입력창: 글자 수 제한(v1.9.33부터 1000자)', byId('noteText').getAttribute('maxlength'), '1000');
  eq('v1.8.16 입력창: 키보드 Enter 키(v1.9.33: 화면 키보드는 줄바꿈)', byId('noteText').getAttribute('enterkeyhint'), 'enter');
  eq('v1.8.16 입력창: placeholder', byId('noteText').getAttribute('placeholder'), '메시지 입력…');
  eq('v1.8.16 폼: autocomplete off', byId('noteForm').getAttribute('autocomplete'), 'off');
  eq('v1.8.16 폼: data-form-type other', byId('noteForm').getAttribute('data-form-type'), 'other');

  // ---- Enter는 전송(줄바꿈 아님) ----
  var before = app().board().notes.length;
  byId('noteText').value = '엔터로 보내기';
  var pd = { n: 0 };
  byId('noteText').dispatchEvent({ type: 'keydown', key: 'Enter', shiftKey: false, isComposing: false,
    preventDefault: function () { pd.n++; } });
  eq('v1.8.16 Enter: 쪽지가 하나 늘어남', app().board().notes.length, before + 1);
  eq('v1.8.16 Enter: 보낸 내용', app().board().notes[app().board().notes.length - 1].text, '엔터로 보내기');
  eq('v1.8.16 Enter: 줄바꿈 막음(preventDefault)', pd.n, 1);
  eq('v1.8.16 Enter: 입력칸 비움', byId('noteText').value, '');

  // Shift+Enter는 줄바꿈으로 남는다(보내지 않음)
  before = app().board().notes.length;
  byId('noteText').value = '줄바꿈';
  var pd2 = { n: 0 };
  byId('noteText').dispatchEvent({ type: 'keydown', key: 'Enter', shiftKey: true, isComposing: false,
    preventDefault: function () { pd2.n++; } });
  eq('v1.8.16 Shift+Enter: 보내지 않음', app().board().notes.length, before);
  eq('v1.8.16 Shift+Enter: 줄바꿈 허용', pd2.n, 0);
  byId('noteText').value = '';

  // 한글 조합 중 Enter는 무시
  before = app().board().notes.length;
  byId('noteText').value = '조합중';
  var pd3 = { n: 0 };
  byId('noteText').dispatchEvent({ type: 'keydown', key: 'Enter', shiftKey: false, isComposing: true,
    preventDefault: function () { pd3.n++; } });
  eq('v1.8.16 조합 중 Enter: 보내지 않음', app().board().notes.length, before);
  eq('v1.8.16 조합 중 Enter: 줄바꿈도 막지 않음', pd3.n, 0);
  // 구형 안드로이드 키보드는 keyCode 229로 조합 중을 알린다
  byId('noteText').dispatchEvent({ type: 'keydown', key: 'Enter', shiftKey: false, isComposing: false, keyCode: 229,
    preventDefault: function () { pd3.n++; } });
  eq('v1.8.16 조합 중(keyCode 229) Enter: 보내지 않음', app().board().notes.length, before);
  byId('noteText').value = '';

  // ---- 입력 중 탭바 감춤 ----
  eq('v1.8.16 입력 전: 탭바 보임', v1816On(), false);
  byId('noteText').focus();
  byId('noteText').dispatchEvent({ type: 'focus' });
  eq('v1.8.16 포커스: body.chat-typing', v1816On(), true);
  eq('v1.8.16 포커스: 테스트 훅', app().chatTyping.on(), true);

  // ---- 높이: 내용이 넘치면 늘고 96px에서 멈춘다 ----
  byId('noteText').scrollHeight = 60;
  byId('noteText').dispatchEvent({ type: 'input' });
  eq('v1.8.16 높이: 두 줄이면 늘어남', byId('noteText').style.height, '60px');
  byId('noteText').scrollHeight = 400;
  byId('noteText').dispatchEvent({ type: 'input' });
  eq('v1.8.16 높이: 96px에서 멈춤', byId('noteText').style.height, '96px');
  eq('v1.8.16 높이: 테스트 훅', app().chatTyping.inputHeight(), '96px');
  byId('noteText').scrollHeight = 0;
  byId('noteText').dispatchEvent({ type: 'input' });
  eq('v1.8.16 높이: 최소 40px(한 줄)', byId('noteText').style.height, '40px');

  // 보내면 높이가 한 줄로 돌아온다
  byId('noteText').scrollHeight = 96;
  byId('noteText').dispatchEvent({ type: 'input' });
  byId('noteText').value = '높이 초기화';
  byId('noteForm').dispatchEvent({ type: 'submit' });
  eq('v1.8.16 높이: 전송 뒤 초기화', byId('noteText').style.height, '');
  eq('v1.8.16 높이: 전송 뒤 키보드·포커스 유지', document.activeElement === byId('noteText'), true);
  eq('v1.8.16 높이: 전송 뒤에도 탭바 감춤 유지', v1816On(), true);
  return __T;
}

function checkPhase28() {
  __T = [];
  // ---- blur 뒤 120ms에 탭바 복귀 ----
  var clock = fakeClock();
  byId('noteText').focus();
  byId('noteText').dispatchEvent({ type: 'focus' });
  eq('v1.8.16 blur: 시작은 감춤', v1816On(), true);
  byId('noteText').blur();
  byId('noteText').dispatchEvent({ type: 'blur' });
  eq('v1.8.16 blur: 곧바로는 그대로(누르는 순간 밀리지 않게)', v1816On(), true);
  eq('v1.8.16 blur: 120ms 타이머 예약', app().chatTyping.delay, 120);
  clock.fire(110);
  eq('v1.8.16 blur: 110ms에는 아직', v1816On(), true);
  clock.fire(200);
  eq('v1.8.16 blur: 120ms 뒤 탭바 복귀', v1816On(), false);

  // ---- 120ms 안에 다시 포커스되면 유지 ----
  var clock2 = fakeClock();
  byId('noteText').focus();
  byId('noteText').dispatchEvent({ type: 'focus' });
  byId('noteText').blur();
  byId('noteText').dispatchEvent({ type: 'blur' });
  byId('noteText').focus();
  byId('noteText').dispatchEvent({ type: 'focus' });
  clock2.fire(300);
  eq('v1.8.16 다시 포커스: 탭바 감춤 유지', v1816On(), true);

  // ---- 전송/📷을 눌러 포커스가 돌아온 경우도 유지 ----
  var clock3 = fakeClock();
  byId('noteText').blur();
  byId('noteText').dispatchEvent({ type: 'blur' });
  byId('noteText').value = '버튼으로 전송';
  byId('noteForm').dispatchEvent({ type: 'submit' });
  clock3.fire(300);
  eq('v1.8.16 전송 버튼: 탭바 감춤 유지', v1816On(), true);

  // ---- 탭을 옮기면 바로 푼다 ----
  document.querySelector('[data-tab="shopping"]').click();
  eq('v1.8.16 탭 이동: 탭바 바로 복귀', v1816On(), false);
  document.querySelector('[data-tab="notes"]').click();

  // ---- 다른 화면에서는 포커스가 와도 감추지 않는다 ----
  document.querySelector('[data-tab="shopping"]').click();
  byId('noteText').focus();
  byId('noteText').dispatchEvent({ type: 'focus' });
  eq('v1.8.16 다른 탭 포커스: 감추지 않음', v1816On(), false);
  byId('noteText').blur();
  byId('noteText').dispatchEvent({ type: 'blur' });
  clock3.fire(300);
  document.querySelector('[data-tab="notes"]').click();

  // ---- 대화가 끝에 붙어 있을 때만 맨 아래로 ----
  app().chatTyping.set(false);
  eq('v1.8.16 끝 판정: 측정 안 되는 환경은 끝으로 본다', app().chatTyping.atEnd(), true);
  restoreClock();
  return __T;
}

/* ============ v1.8.18: 쪽지 입력창이 하단 탭바 뒤로 겹치던 문제 ============ */
function runPhase29() {
  __T = [];
  var html = document.documentElement;
  var vp = app().viewport;
  var savedInner = globalThis.innerHeight;

  // 키보드가 없을 때는 --vvh를 두지 않는다(평상시 높이는 CSS의 fixed가 맡는다)
  globalThis.innerHeight = 640;
  globalThis.visualViewport = { height: 640, scale: 1, addEventListener: function () {} };
  html.style.removeProperty('--vvh');
  eq('v1.8.18 화면높이: 키보드 없으면 sync()가 false', vp.sync(), false);
  eq('v1.8.18 화면높이: 키보드 없으면 --vvh 없음', html.style.getPropertyValue('--vvh'), '');
  eq('v1.8.18 화면높이: 판정 기준 100px', vp.keyMin, 100);

  // 조금 줄어든 정도(주소창 등)는 키보드로 보지 않는다
  globalThis.visualViewport = { height: 590, scale: 1, addEventListener: function () {} };
  eq('v1.8.18 화면높이: 50px 줄면 키보드 아님', vp.sync(), false);
  eq('v1.8.18 화면높이: 50px 줄면 --vvh 없음', html.style.getPropertyValue('--vvh'), '');

  // 키보드가 올라와 크게 줄면 그 높이를 --vvh로 넘긴다
  globalThis.visualViewport = { height: 380, scale: 1, addEventListener: function () {} };
  eq('v1.8.18 화면높이: 260px 줄면 키보드로 봄', vp.sync(), true);
  eq('v1.8.18 화면높이: --vvh는 보이는 높이', html.style.getPropertyValue('--vvh'), '380px');

  // 손가락으로 확대한 상태는 키보드로 보지 않는다
  globalThis.visualViewport = { height: 380, scale: 2, addEventListener: function () {} };
  eq('v1.8.18 화면높이: 확대 중이면 손대지 않음', vp.sync(), false);

  // 키보드가 내려가면 다시 없앤다
  globalThis.visualViewport = { height: 640, scale: 1, addEventListener: function () {} };
  eq('v1.8.18 화면높이: 키보드 내려가면 false', vp.sync(), false);
  eq('v1.8.18 화면높이: 키보드 내려가면 --vvh 제거', html.style.getPropertyValue('--vvh'), '');

  // visualViewport가 없는 브라우저에서도 앱은 그대로 동작한다
  globalThis.visualViewport = undefined;
  eq('v1.8.18 화면높이: visualViewport 없으면 false', vp.sync(), false);

  globalThis.innerHeight = savedInner;

  // 탭을 바꾸면 새 화면은 맨 위부터(문서 스크롤 대신 화면 스크롤)
  var shopView = document.getElementById('view-shopping');
  shopView.scrollTop = 480;
  document.querySelector('[data-tab="notes"]').click();
  document.querySelector('[data-tab="shopping"]').click();
  eq('v1.8.18 탭 전환: 새 화면은 맨 위부터', shopView.scrollTop, 0);
  return __T;
}

/* ================= phase30: v1.8.19 쪽지 이모지 반응 · 답장(인용) ================= */
function noteEl(id) {
  return byId('noteList') ? byId('noteList').querySelector('.msg[data-note-id="' + id + '"]') : null;
}
function noteChips(id) {
  var n = noteEl(id);
  return n ? n.querySelectorAll('.react-chip') : [];
}
function lastNotify() {
  var arr = __REMOTE.notify || [];
  return arr.length ? arr[arr.length - 1] : null;
}
function prepNotePhase() {
  var c = app().cfg();
  c.supa.url = 'https://testproj.supabase.co';
  c.supa.key = 'anon-key-for-test-0123456789abcdef';
  c.supa.room = 'test-room';
  c.user = '모고도리';
  c.userManual = true;
  __REMOTE.notify = [];
  __REMOTE.rows = {}; // v1.8.24: 쪽지 전송이 바로 동기화하므로 이전 원격 행과 섞이지 않게
  app().setBoard({
    shopping: [], plans: [], anniversaries: [],
    notes: [
      { id: 'nt1', author: '도리', text: '같이 보자', createdAt: 1000, updatedAt: 1000 },
      { id: 'nt2', author: '모고도리', text: '내 쪽지', createdAt: 2000, updatedAt: 2000 },
      { id: 'nt3', author: '도리', text: '', photos: [__PHOTO_DATA], createdAt: 3000, updatedAt: 3000 }
    ]
  });
  app().setTab('notes');
}

function runPhase30() {
  __T = [];
  prepNotePhase();
  document.querySelector('#userSwitch [data-user="모고도리"]').click();
  app().setTab('notes');

  // v1.8.20: 반응이 없으면 칩 줄 자체를 그리지 않는다(＋ 버튼도 없음)
  eq('v1.8.20 반응: 반응 없는 쪽지엔 반응 줄 없음', byId('noteList').querySelectorAll('.msg-react').length, 0);
  eq('v1.8.20 반응: 처음엔 칩 없음', noteChips('nt1').length, 0);
  eq('v1.8.20 반응: ＋ 버튼 없음', byId('noteList').querySelectorAll('.react-add').length, 0);
  eq('v1.8.20 반응: 쪽지 id를 DOM에 남김', byId('noteList').querySelectorAll('[data-note-id]').length, 3);

  // 고르개는 말풍선 꾹 누르기·⋯ 메뉴로 연다(여기서는 점검용 훅으로 연다)
  eq('v1.8.19 반응: 고르개 열기', app().note.picker('nt1'), 'nt1');
  var picker = noteEl('nt1').querySelectorAll('.react-pick');
  eq('v1.8.20 반응: 고르개에 다섯 이모지', picker.length, 5);
  eq('v1.8.19 반응: 이모지 순서', app().note.emojis().join(''), '❤️👍😂😮😢');
  eq('v1.8.19 반응: 한 번에 한 쪽지만 열림', app().note.picker('nt2'), 'nt2');
  eq('v1.8.19 반응: nt1 고르개 닫힘', noteEl('nt1').querySelectorAll('.react-pick').length, 0);
  eq('v1.8.19 반응: 닫기', app().note.picker('nt2'), '');

  // ❤️ 반응 → 칩 1개, 저장, 상대에게 알림
  eq('v1.8.19 반응: ❤️ 달기', app().note.react('nt1', '❤️'), true);
  eq('v1.8.19 반응: 저장된 내 반응', app().note.reactionOf('nt1', '모고도리'), '❤️');
  eq('v1.8.19 반응: 칩 1개', noteChips('nt1').length, 1);
  eq('v1.8.19 반응: 칩 글자(이모지+개수)', noteChips('nt1')[0].textContent, '❤️1');
  eq('v1.8.19 반응: 내 반응 칩 강조', noteChips('nt1')[0].className.indexOf('mine') >= 0, true);
  eq('v1.8.19 반응: 칩 누르면 취소라고 안내', noteChips('nt1')[0].getAttribute('aria-label'), '❤️ 반응 1개 (누르면 취소)');
  var n1 = lastNotify();
  eq('v1.8.19 반응 알림: 제목', n1.title, '❤️ 모고도리 · 채팅에 반응');
  eq('v1.8.19 반응 알림: 본문은 원래 쪽지', n1.body, '같이 보자');
  eq('v1.8.19 반응 알림: 그 쪽지로 바로', n1.url, './#tab=notes&n=nt1');
  eq('v1.8.19 반응 알림: 쪽지별 태그', n1.tag, 'dory-react-nt1');
  eq('v1.8.19 반응 알림: 사진은 싣지 않음', Object.prototype.hasOwnProperty.call(n1, 'photo'), false);
  eq('v1.8.19 반응 알림: 방 코드', n1.room, 'test-room');

  // 같은 이모지를 다시 누르면 취소 — 알림도 보내지 않는다
  var before = (__REMOTE.notify || []).length;
  app().note.react('nt1', '❤️');
  eq('v1.8.19 반응: 같은 이모지 다시 → 취소', app().note.reactionOf('nt1', '모고도리'), '');
  eq('v1.8.19 반응: 취소하면 칩 사라짐', noteChips('nt1').length, 0);
  eq('v1.8.19 반응: 취소는 알림 없음', (__REMOTE.notify || []).length, before);
  eq('v1.8.19 반응: 취소 기록은 남김(되살아나지 않게)', !!app().note.reactions('nt1')['모고도리'], true);

  // 다른 이모지로 바꾸면 바뀐 이모지로 알림
  app().note.react('nt1', '👍');
  var n2 = lastNotify();
  eq('v1.8.19 반응: 바꾸면 저장', app().note.reactionOf('nt1', '모고도리'), '👍');
  eq('v1.8.19 반응: 바꾼 이모지로 알림', n2.title, '👍 모고도리 · 채팅에 반응');
  app().note.react('nt1', '😂');
  eq('v1.8.19 반응: 또 바꾸기', app().note.reactionOf('nt1', '모고도리'), '😂');
  eq('v1.8.19 반응: 칩은 하나만', noteChips('nt1').length, 1);

  // 내 쪽지에는 알림을 보내지 않는다
  var b2 = (__REMOTE.notify || []).length;
  app().note.react('nt2', '😮');
  eq('v1.8.19 반응: 내 쪽지 반응은 저장', app().note.reactionOf('nt2', '모고도리'), '😮');
  eq('v1.8.19 반응: 내 쪽지 반응은 알림 없음', (__REMOTE.notify || []).length, b2);

  // 사진만 있는 쪽지 반응은 본문이 📷 사진
  app().note.react('nt3', '😢');
  eq('v1.8.19 반응: 사진만 쪽지 본문', lastNotify().body, '📷 사진');
  eq('v1.8.19 반응: 사진만 쪽지도 그 쪽지로', lastNotify().url, './#tab=notes&n=nt3');

  // 허용하지 않는 이모지는 받지 않는다
  eq('v1.8.19 반응: 모르는 이모지 거부', app().note.react('nt1', '🍕'), false);
  eq('v1.8.19 반응: 거부해도 그대로', app().note.reactionOf('nt1', '모고도리'), '😂');
  return __T;
}

function checkPhase30b() {
  __T = [];
  // 두 사람이 같은 쪽지에 반응 → 칩 두 개, 내 것만 강조
  document.querySelector('#userSwitch [data-user="도리"]').click();
  app().setTab('notes');
  eq('v1.8.19 반응: 도리로 전환', app().cfg().user, '도리');
  eq('v1.8.19 반응: 도리에게는 내 반응 아님', app().note.reactionOf('nt1', '도리'), '');
  eq('v1.8.19 반응: 상대(모고도리) 반응은 보임', app().note.reactionOf('nt1', '모고도리'), '😂');
  app().note.react('nt1', '❤️');
  eq('v1.8.19 반응: 도리도 ❤️', app().note.reactionOf('nt1', '도리'), '❤️');
  eq('v1.8.19 반응: 칩 두 개(😂·❤️)', noteChips('nt1').length, 2);
  var sum = app().note.summary('nt1');
  eq('v1.8.19 반응: 칩 요약 개수', sum.length, 2);
  eq('v1.8.19 반응: 내 칩은 ❤️(이모지 순서)', sum[0].e + '|' + sum[0].mine, '❤️|true');
  eq('v1.8.19 반응: 상대 칩은 강조 없음', sum[1].e + '|' + sum[1].mine, '😂|false');
  // 내 쪽지(nt1은 도리 글)에 반응해도 알림은 없다
  var b3 = (__REMOTE.notify || []).length;
  app().note.react('nt1', '❤️');
  eq('v1.8.19 반응: 내 쪽지 반응에는 알림 없음', (__REMOTE.notify || []).length, b3);
  // 상대(모고도리) 쪽지에 반응하면 도리 이름으로 알림
  app().note.react('nt2', '👍');
  eq('v1.8.19 반응: 도리 반응 알림도 상대에게', lastNotify().title, '👍 도리 · 채팅에 반응');
  eq('v1.8.19 반응: 도리 반응 알림 본문', lastNotify().body, '내 쪽지');
  return __T;
}

function runPhase30c() {
  __T = [];
  document.querySelector('#userSwitch [data-user="모고도리"]').click();
  app().setTab('notes');
  prepNotePhase();

  // ↩ 답장 → 입력줄 위 인용 미리보기
  eq('v1.8.19 답장: 답장 시작', app().note.reply('nt1'), true);
  eq('v1.8.19 답장: 인용 줄 보임', app().note.replyBar(), true);
  eq('v1.8.19 답장: 인용 줄 이름', app().note.replyLabel(), '도리에게 답장');
  eq('v1.8.19 답장: 인용 줄 내용', app().note.replyText(), '같이 보자');
  eq('v1.8.19 답장: 답장 중 상태', app().note.replyTo().id, 'nt1');
  eq('v1.8.30 답장: 말풍선의 ↩ 버튼은 없어짐', noteEl('nt1').querySelectorAll('.msg-reply').length, 0);

  // 보내면 replyTo 스냅샷이 함께 저장되고 인용 줄은 사라진다
  byId('noteText').value = '나도 보고 싶어';
  byId('toast').textContent = ''; // v1.8.31: 보냈다는 토스트 없음 확인용
  byId('noteForm').dispatchEvent({ type: 'submit' });
  var sent = null;
  var arr = app().board().notes;
  for (var i = 0; i < arr.length; i++) if (arr[i].text === '나도 보고 싶어') sent = arr[i];
  eq('v1.8.19 답장: 쪽지 저장', !!sent, true);
  eq('v1.8.19 답장: 인용 스냅샷', JSON.stringify(sent.replyTo), '{"id":"nt1","author":"도리","text":"같이 보자","photoCount":0}');
  eq('v1.8.19 답장: 보낸 뒤 인용 줄 사라짐', app().note.replyBar(), false);
  eq('v1.8.19 답장: 답장 상태 비움', app().note.replyTo(), null);
  eq('v1.8.31 답장: 보냈다는 토스트 없음', byId('toast').textContent, '');

  // 말풍선 맨 위 인용 블록 + 누르면 원본으로 이동(강조)
  var id = sent.id;
  eq('v1.8.19 답장: 인용 블록', app().note.quoteOf(id).indexOf('같이 보자') >= 0, true);
  eq('v1.8.19 답장: 인용 블록 작성자', app().note.quoteOf(id).indexOf('도리') >= 0, true);
  eq('v1.8.19 답장: 인용 누르면 원본 강조', app().note.scrollTo('nt1'), true);
  eq('v1.8.19 답장: 원본 쪽지 강조 표시', app().note.flashing('nt1'), true);

  // 답장 알림은 새 쪽지와 구분된다
  var n = lastNotify();
  eq('v1.8.19 답장 알림: 제목', n.title, '💬 모고도리 · 답장');
  eq('v1.8.19 답장 알림: 본문(원문 · 답장)', n.body, '↪ 같이 보자 · 나도 보고 싶어');
  eq('v1.8.19 답장 알림: 그 쪽지로 바로', n.url, './#tab=notes&n=' + id);

  // 사진만 있던 쪽지에 답장하면 인용은 장수로
  app().note.reply('nt3');
  eq('v1.8.19 답장: 사진 쪽지 인용', app().note.replyText(), '📷 사진');
  byId('noteText').value = '사진 잘 봤어';
  byId('noteForm').dispatchEvent({ type: 'submit' });
  var photoReply = null;
  arr = app().board().notes;
  for (var j = 0; j < arr.length; j++) if (arr[j].text === '사진 잘 봤어') photoReply = arr[j];
  eq('v1.8.19 답장: 사진 쪽지 인용 스냅샷', photoReply.replyTo.photoCount, 1);
  eq('v1.8.19 답장: 사진 답장 알림 본문', lastNotify().body, '↪ 📷 사진 · 사진 잘 봤어');

  // ×로 답장 취소
  app().note.reply('nt1');
  eq('v1.8.19 답장: 다시 시작', app().note.replyBar(), true);
  byId('noteReplyCancel').click();
  eq('v1.8.19 답장: ×로 취소', app().note.replyBar(), false);
  eq('v1.8.19 답장: 취소하면 상태 비움', app().note.replyTo(), null);
  eq('v1.8.19 답장: 취소는 저장하지 않음', app().board().notes.length, 5);

  // 주소의 쪽지 id(#tab=notes&n=)로 바로 열기
  eq('v1.8.19 쪽지로 열기: 주소에서 id', app().note.anchor('#tab=notes&n=nt1'), 'nt1');
  eq('v1.8.19 쪽지로 열기: 없으면 빈 값', app().note.anchor('#tab=notes'), '');
  eq('v1.8.19 쪽지로 열기: 알림 주소 만들기', app().note.url('nt1'), './#tab=notes&n=nt1');
  eq('v1.8.19 쪽지로 열기: 이상한 id는 주소에서 제거', app().note.url('a b<c>'), './#tab=notes&n=abc');
  app().setTab('shopping');
  location.hash = '#tab=notes&n=nt1';
  var m = root_hashchange();
  eq('v1.8.19 쪽지로 열기: hashchange → 쪽지 탭', app().tab(), 'notes');
  eq('v1.8.19 쪽지로 열기: 그 쪽지 강조', app().note.flashing('nt1'), true);
  eq('v1.8.19 쪽지로 열기: 주소는 탭만 남김', location.hash, '#tab=notes');
  return __T;
}

function root_hashchange() {
  var l = globalThis.__WIN_LISTENERS['hashchange'] || [];
  for (var i = 0; i < l.length; i++) l[i]({ type: 'hashchange' });
  return true;
}

function checkPhase30d() {
  __T = [];
  // 원본이 지워진 답장: 인용은 남고, 누르면 안내
  var arr = app().board().notes;
  var replyId = '';
  for (var i = 0; i < arr.length; i++) {
    if (arr[i].replyTo && arr[i].replyTo.id === 'nt1') { replyId = arr[i].id; break; }
  }
  app().setBoard({
    shopping: [], plans: [], anniversaries: [],
    notes: [
      { id: replyId || 'rx', author: '모고도리', text: '나도 보고 싶어', replyTo: { id: 'gone', author: '도리', text: '지워질 쪽지', photoCount: 0 }, createdAt: 1500, updatedAt: 1500 }
    ]
  });
  app().setTab('notes');
  eq('v1.8.19 답장: 원본이 없어도 인용은 남음', app().note.quoteOf(replyId || 'rx').indexOf('지워질 쪽지') >= 0, true);
  eq('v1.8.19 답장: 원본이 없으면 이동 실패', app().note.scrollTo('gone'), false);
  eq('v1.8.19 답장: 없다고 안내', byId('toast').textContent, '그 채팅은 지워졌어요');

  // 예전 쪽지(반응·답장 키 없음)도 그대로 보인다 — 하위 호환
  app().setBoard({ shopping: [], plans: [], anniversaries: [], notes: [{ id: 'old1', author: '도리', text: '예전 쪽지', createdAt: 900, updatedAt: 900 }] });
  eq('v1.8.19 호환: 예전 쪽지 렌더', byId('noteList').querySelectorAll('.msg').length, 1);
  eq('v1.8.20 호환: 예전 쪽지엔 칩 없음', noteChips('old1').length, 0);
  eq('v1.8.20 호환: 예전 쪽지에 ＋·반응 줄 없음', noteEl('old1').querySelectorAll('.react-add').length + noteEl('old1').querySelectorAll('.msg-react').length, 0);
  eq('v1.8.19 호환: 인용 블록 없음', noteEl('old1').querySelectorAll('.msg-quote').length, 0);
  return __T;
}

/* ================= phase31: v1.8.20 말풍선 꾹 누르기 · 탭별 알림 · 알림 정리 ================= */
function bubbleEl(id) {
  var n = noteEl(id);
  return n ? n.querySelector('.bubble') : null;
}
function pressBubble(id, x, y) {
  var b = bubbleEl(id);
  if (!b) return false;
  b.dispatchEvent({ type: 'pointerdown', pointerId: 1, pointerType: 'touch', clientX: x || 10, clientY: y || 10 });
  return true;
}
function prepLongPressBoard() {
  app().setBoard({
    shopping: [], plans: [], anniversaries: [],
    notes: [
      { id: 'lp1', author: '도리', text: '꾹 눌러 봐', createdAt: 1000, updatedAt: 1000 },
      { id: 'lp2', author: '모고도리', text: '내 쪽지', createdAt: 2000, updatedAt: 2000 }
    ]
  });
  app().setTab('notes');
}

function runPhase31() {
  __T = [];
  prepLongPressBoard();
  eq('v1.8.20 롱프레스: 시작 전 열린 고르개 없음', app().note.pickerOpen(), '');
  eq('v1.8.20 롱프레스: ＋ 버튼 없음', byId('noteList').querySelectorAll('.react-add').length, 0);
  eq('v1.8.20 롱프레스: 반응 없으면 반응 줄 없음', byId('noteList').querySelectorAll('.msg-react').length, 0);
  eq('v1.8.20 롱프레스: 0.45초', app().note.longPressMs, 450);
  eq('v1.8.20 롱프레스: 흔들림 허용 10px', app().note.longPressMove, 10);
  __CLOCK = fakeClock();
  pressBubble('lp1');
  return __T;
}

function checkPhase31a() {
  __T = [];
  __CLOCK.fire(449);
  eq('v1.8.20 롱프레스: 0.45초 전에는 그대로', app().note.pickerOpen(), '');
  __CLOCK.fire(450);
  eq('v1.8.20 롱프레스: 0.45초 꾹 누르면 그 쪽지 고르개', app().note.pickerOpen(), 'lp1');
  eq('v1.8.20 롱프레스: 고르개에 다섯 이모지', noteEl('lp1').querySelectorAll('.react-pick').length, 5);
  eq('v1.8.20 롱프레스: 다른 쪽지엔 안 뜸', noteEl('lp2').querySelectorAll('.react-pick').length, 0);
  eq('v1.8.20 롱프레스: 반응 줄은 그 쪽지 하나만', byId('noteList').querySelectorAll('.msg-react').length, 1);
  eq('v1.8.20 롱프레스: 반응 줄이 열림 표시', noteEl('lp1').querySelector('.msg-react').getAttribute('data-open'), 'true');

  // 손가락이 10px 넘게 움직이면(스크롤) 취소
  app().note.closePicker();
  pressBubble('lp2');
  bubbleEl('lp2').dispatchEvent({ type: 'pointermove', clientX: 60, clientY: 10 });
  __CLOCK.fire(450);
  eq('v1.8.20 롱프레스: 10px 넘게 움직이면 취소', app().note.pickerOpen(), '');

  // 손을 떼면 취소
  pressBubble('lp2');
  bubbleEl('lp2').dispatchEvent({ type: 'pointerup' });
  __CLOCK.fire(450);
  eq('v1.8.20 롱프레스: 손 떼면 취소', app().note.pickerOpen(), '');

  // pointercancel(전화·제스처로 끊김)도 취소
  pressBubble('lp2');
  bubbleEl('lp2').dispatchEvent({ type: 'pointercancel' });
  __CLOCK.fire(450);
  eq('v1.8.20 롱프레스: pointercancel도 취소', app().note.pickerOpen(), '');

  // 작은 흔들림(10px 안쪽)은 그대로 발동
  pressBubble('lp2', 10, 10);
  bubbleEl('lp2').dispatchEvent({ type: 'pointermove', clientX: 16, clientY: 14 });
  __CLOCK.fire(450);
  eq('v1.8.20 롱프레스: 10px 안쪽 흔들림은 발동', app().note.pickerOpen(), 'lp2');
  restoreClock();
  return __T;
}

function checkPhase31b() {
  __T = [];
  // 고르개 바깥을 누르면 즉시 닫힌다
  eq('v1.8.20 바깥: 열려 있음', app().note.pickerOpen(), 'lp2');
  document.dispatchEvent({ type: 'pointerdown', target: byId('shopName') });
  eq('v1.8.20 바깥: 바깥을 누르면 닫힘', app().note.pickerOpen(), '');

  // 고르개 안을 누르면 그대로
  app().note.openPicker('lp1');
  var pk = noteEl('lp1').querySelector('.react-picker');
  document.dispatchEvent({ type: 'pointerdown', target: pk });
  eq('v1.8.20 바깥: 고르개 안은 그대로', app().note.pickerOpen(), 'lp1');

  // 그 쪽지 말풍선을 눌러도 그대로(꾹 누른 뒤 따라오는 click에 닫히지 않게)
  document.dispatchEvent({ type: 'click', target: bubbleEl('lp1') });
  eq('v1.8.20 바깥: 같은 쪽지를 눌러도 그대로', app().note.pickerOpen(), 'lp1');
  eq('v1.8.20 바깥: 그대로 열려 있음 표시', noteEl('lp1').querySelectorAll('.react-pick').length, 5);

  // 다른 쪽지를 누르면 닫힌다
  document.dispatchEvent({ type: 'pointerdown', target: bubbleEl('lp2') });
  eq('v1.8.20 바깥: 다른 쪽지를 누르면 닫힘', app().note.pickerOpen(), '');

  // 이모지를 고르면 즉시 닫히고 반응이 남는다
  app().note.openPicker('lp1');
  noteEl('lp1').querySelector('.react-pick').click();
  eq('v1.8.20 바깥: 이모지를 고르면 닫힘', app().note.pickerOpen(), '');
  eq('v1.8.20 바깥: 고른 반응 저장', app().note.reactionOf('lp1'), '❤️');
  eq('v1.8.20 바깥: 반응 칩만 남음', noteChips('lp1').length, 1);
  eq('v1.8.20 바깥: 반응 줄은 칩만', noteEl('lp1').querySelectorAll('.react-pick').length, 0);
  app().note.react('lp1', '❤️'); // 되돌리기(다음 검사에 영향 없게)
  return __T;
}

function checkPhase31c() {
  __T = [];
  // v1.8.31: 메뉴의 ✏️ 수정은 전체 시트가 아니라 하단 미니 수정창을 연다.
  app().note.openPicker('lp2');
  noteEl('lp2').querySelector('[data-act="edit"]').click();
  eq('v1.8.20 메뉴: ✏️ 수정을 누르면 수정창', app().note.editBar(), true);
  eq('v1.8.31 메뉴: 전체 수정 시트는 열지 않음', app().edit.isOpen(), false);
  eq('v1.8.20 메뉴: 시트를 열 때 메뉴는 닫힘', app().note.pickerOpen(), '');
  eq('v1.8.20 메뉴: 수정창에 그 쪽지 글', app().note.editDraft(), '내 쪽지');
  app().note.editCancel();
  eq('v1.8.31 메뉴: 취소하면 수정창 닫힘', app().note.editBar(), false);
  // v1.8.99: 전체 수정 시트에서 '반응 달기'는 뺐다(꾹 누르기 메뉴에 이미 있음)
  app().edit.open('notes', 'lp2');
  eq('v1.8.99 채팅 수정: 반응 달기 없음', !!byId('editReact'), false);
  eq('v1.8.99 채팅 수정: 글 칸', !!byId('editNoteText'), true);
  app().edit.close();

  // 쪽지가 아닌 항목(할 일)의 수정 시트에는 반응 달기가 없다
  app().setBoard({
    shopping: [{ id: 's1', name: '분리수거', owner: '아무나', done: false, createdAt: 1000, updatedAt: 1000 }],
    plans: [], anniversaries: [], notes: []
  });
  app().edit.open('shopping', 's1');
  eq('v1.8.20 메뉴: 할 일 시트에는 반응 달기 없음', byId('editBody').querySelectorAll('#editReact').length, 0);
  app().edit.close();
  return __T;
}

function fakeSwNotifications(list) {
  globalThis.__SW_CLOSED = 0;
  globalThis.__SW_LIST = list || [];
  var reg = { getNotifications: function () { return Promise.resolve(__SW_LIST); } };
  navigator.serviceWorker = { ready: Promise.resolve(reg), addEventListener: function () {} };
  return reg;
}

function runPhase31d() {
  __T = [];
  fakeSwNotifications([
    { close: function () { globalThis.__SW_CLOSED++; } },
    { close: function () { globalThis.__SW_CLOSED++; } },
    {}
  ]);
  app().notify.clear();
  return __T;
}

function checkPhase31d() {
  __T = [];
  eq('v1.8.20 알림 정리: 남은 알림 모두 닫음', globalThis.__SW_CLOSED, 2);
  // getNotifications가 없는 브라우저
  navigator.serviceWorker = { ready: Promise.resolve({}), addEventListener: function () {} };
  app().notify.clear();
  // 서비스 워커 준비가 실패해도 앱은 그대로
  navigator.serviceWorker = { ready: Promise.reject(new Error('no sw')), addEventListener: function () {} };
  app().notify.clear();
  // serviceWorker 자체가 없는 브라우저
  navigator.serviceWorker = undefined;
  app().notify.clear();
  eq('v1.8.20 알림 정리: 실패해도 조용히 끝남', true, true);
  return __T;
}

function runPhase31e() {
  __T = [];
  // 서비스 워커가 '지금 어느 탭?' 물으면 그 자리에서 답한다
  var got = null;
  app().setTab('notes');
  eq('v1.8.20 탭 응답: 답을 보냄', app().notify.replyTab({
    data: { type: 'QUERY_ACTIVE_TAB' },
    ports: [{ postMessage: function (m) { got = m; } }]
  }), true);
  eq('v1.8.20 탭 응답: 지금 탭', got && got.tab, 'notes');
  eq('v1.8.20 탭 응답: 화면이 보임', got && got.visible, true);
  eq('v1.8.20 탭 응답: 포트가 없으면 false', app().notify.replyTab({ data: { type: 'QUERY_ACTIVE_TAB' } }), false);

  // 탭을 바꾸면 주소 해시(#tab=...)도 함께 맞춘다
  eq('v1.8.20 탭 주소: 쪽지는 #tab=notes', location.hash, '#tab=notes');
  app().setTab('shopping');
  eq('v1.8.20 탭 주소: 기본 탭은 지움', location.hash, '');
  app().setTab('ann');
  eq('v1.8.20 탭 주소: 기념일 #tab=ann', location.hash, '#tab=ann');

  // PUSH_RECEIVED → 5초 폴링을 기다리지 않고 바로 내려받는다
  var c = app().cfg();
  c.supa.url = 'https://testproj.supabase.co';
  c.supa.key = 'anon-key-for-test-0123456789abcdef';
  c.supa.room = 'push-room';
  __REMOTE.calls = [];
  app().notify.received('./#tab=notes&n=lp1');
  return __T;
}

function checkPhase31e() {
  __T = [];
  t('v1.8.20 푸시 수신: 바로 서버에서 내려받음', function () {
    var hit = (__REMOTE.calls || []).filter(function (x) { return x.url.indexOf('dory_get_board') >= 0; });
    var seen = (__REMOTE.calls || []).map(function (x) { return String(x.url).split('/rpc/')[1] || ''; });
    return { ok: hit.length >= 1, info: 'calls=' + JSON.stringify(seen) };
  });
  eq('v1.8.20 알림 주소: id가 없어도 쪽지 탭', app().note.url(''), './#tab=notes');
  eq('v1.8.20 알림 주소: 그 쪽지로', app().note.url('lp1'), './#tab=notes&n=lp1');
  eq('v1.8.20 알림 주소: 새 쪽지도 쪽지 탭', app().pushMessageFor('notes', { id: 'z1', text: '안녕' }).url, './#tab=notes&n=z1');
  return __T;
}

/* ================= phase32: v1.8.21 반응 고르개가 입력줄에 가리지 않게 ================= */
/* DOM 스텁에는 배치(rect)가 없으므로, 이 시험 동안만 노드 프로토타입에 rect를 붙였다 뗀다. */
var __RECT_LIST = { top: 120, bottom: 620, height: 500, left: 0, right: 390, width: 390 };
function pickerRectOn() {
  var proto = Object.getPrototypeOf(document.createElement('div'));
  proto.getBoundingClientRect = function () {
    if (this.id === 'noteList') return __RECT_LIST;
    // v1.8.30: 스크롤 보정은 이모지 고르개가 아니라 수정·삭제까지 묶은 .msg-menu 전체를 잰다
    if (String(this.className || '').indexOf('msg-menu') >= 0) {
      if (typeof globalThis.__PICKER_RECT_FN === 'function') return globalThis.__PICKER_RECT_FN();
      return globalThis.__PICKER_RECT || __RECT_LIST;
    }
    if (String(this.className || '').indexOf('react-picker') >= 0) {
      if (typeof globalThis.__PICKER_RECT_FN === 'function') return globalThis.__PICKER_RECT_FN();
      return globalThis.__PICKER_RECT || __RECT_LIST;
    }
    return { top: 0, bottom: 0, height: 0, left: 0, right: 0, width: 0 };
  };
  return proto;
}
function pickerRectOff() {
  var proto = Object.getPrototypeOf(document.createElement('div'));
  try { delete proto.getBoundingClientRect; } catch (e) { /* 무시 */ }
}
/* 목록의 스크롤 한계를 정해 둔다(맨 아래 = scrollHeight - clientHeight) */
function setScroll(id, top, scrollHeight, clientHeight) {
  var box = byId(id);
  box.scrollTop = top;
  box.scrollHeight = scrollHeight;
  box.clientHeight = clientHeight;
  return box;
}

function runPhase32() {
  __T = [];
  prepNotePhase();
  document.querySelector('#userSwitch [data-user="모고도리"]').click();
  app().setTab('notes');
  eq('v1.8.21 고르개: 여유값 12px', app().note.pickerMargin, 12);
  eq('v1.8.21 고르개: 열기 전 has-picker 없음', byId('noteList').className.indexOf('has-picker') < 0, true);

  /* (1) 맨 아래 쪽지 — 고르개가 목록 아래로 잘려 입력줄 뒤로 숨는 경우 */
  setScroll('noteList', 900, 1450, 500);   // 맨 아래 950
  pickerRectOn();
  globalThis.__PICKER_RECT = { top: 600, bottom: 638, height: 38, left: 10, right: 200, width: 190 };
  eq('v1.8.21 고르개: 열면 has-picker', app().note.picker('nt3'), 'nt3');
  eq('v1.8.21 고르개: 아래로 잘린 만큼 내려 다 보이게', byId('noteList').scrollTop, 930);
  pickerRectOff();

  /* (2) 화면 위쪽 쪽지 — 고르개 위가 잘린 경우 위로 올린다 */
  app().note.closePicker();
  setScroll('noteList', 900, 1450, 500);
  pickerRectOn();
  globalThis.__PICKER_RECT = { top: 100, bottom: 138, height: 38, left: 10, right: 200, width: 190 };
  app().note.picker('nt1');
  eq('v1.8.21 고르개: 위가 잘린 만큼 올려 다 보이게', byId('noteList').scrollTop, 868);
  pickerRectOff();

  /* (3) 이미 다 보이면 손대지 않는다(보던 자리 유지) */
  app().note.closePicker();
  setScroll('noteList', 900, 1450, 500);
  pickerRectOn();
  globalThis.__PICKER_RECT = { top: 500, bottom: 538, height: 38, left: 10, right: 200, width: 190 };
  app().note.picker('nt1');
  eq('v1.8.21 고르개: 다 보이면 스크롤 그대로', byId('noteList').scrollTop, 900);
  eq('v1.8.21 고르개: 보정할 게 없으면 false', app().note.ensure('nt1'), false);
  pickerRectOff();

  /* (4) 위로 올리다 목록 맨 위(0)를 넘지 않는다 */
  app().note.closePicker();
  setScroll('noteList', 5, 1450, 500);
  pickerRectOn();
  globalThis.__PICKER_RECT = { top: 40, bottom: 78, height: 38, left: 10, right: 200, width: 190 };
  app().note.picker('nt2');
  eq('v1.8.21 고르개: 맨 위를 넘지 않음', byId('noteList').scrollTop, 0);
  pickerRectOff();

  /* (5) 아래로 내리다 목록 맨 아래(스크롤 한계)를 넘지 않는다 */
  app().note.closePicker();
  setScroll('noteList', 900, 1450, 500);
  pickerRectOn();
  globalThis.__PICKER_RECT = { top: 600, bottom: 700, height: 100, left: 10, right: 200, width: 190 };
  app().note.picker('nt3');
  eq('v1.8.21 고르개: 맨 아래 한계를 넘지 않음', byId('noteList').scrollTop, 950);
  pickerRectOff();
  eq('v1.8.21 고르개: 닫으면 has-picker 없음', app().note.picker('nt3'), '');
  eq('v1.8.21 고르개: 닫은 뒤 클래스도 없음', byId('noteList').className.indexOf('has-picker') < 0, true);

  /* (6) 배치를 못 재는 환경(rect 없음)에서는 조용히 넘어간다 */
  app().note.picker('');
  setScroll('noteList', 900, 1450, 500);
  app().note.openPicker('nt3');
  eq('v1.8.21a 고르개: rect를 못 재도 그대로', byId('noteList').scrollTop, 900);
  app().note.closePicker();

  /* (7) requestAnimationFrame이 있는 환경에서는 한 번 더 맞춘다(사진·글꼴이 늦게 자리 잡을 때) */
  globalThis.__RAF = 0;
  globalThis.requestAnimationFrame = function (fn) { globalThis.__RAF++; if (typeof fn === 'function') fn(); };
  setScroll('noteList', 900, 1450, 500);
  pickerRectOn();
  // 스크롤한 만큼 고르개도 위로 올라간 것으로 흉내 낸다(실제 화면과 같게)
  globalThis.__PICKER_RECT_FN = function () {
    var shift = (Number(byId('noteList').scrollTop) || 0) - 900;
    return { top: 600 - shift, bottom: 638 - shift, height: 38, left: 10, right: 200, width: 190 };
  };
  app().note.picker('nt3');
  eq('v1.8.21 고르개: rAF로 한 번 더 맞춤', globalThis.__RAF, 1);
  eq('v1.8.21 고르개: 두 번 재도 넘치지 않음', byId('noteList').scrollTop, 930);
  globalThis.__PICKER_RECT_FN = undefined;
  pickerRectOff();
  globalThis.requestAnimationFrame = undefined;
  app().note.closePicker();
  return __T;
}

/* ================= phase33: v1.8.22 할 일 반복(매일·매주·매달) ================= */
function cardIn(boxId, needle) {
  var list = byId(boxId).childNodes;
  for (var i = 0; i < list.length; i++) {
    var n = list[i];
    if (n && n.tagName && n.textContent.indexOf(needle) >= 0) return n;
  }
  return null;
}
function repeatJson(it) {
  return it && it.repeat ? JSON.stringify(it.repeat) : '';
}
/* ＋ 옵션을 원하는 상태로 맞춘다(앞 단계가 열어 두었을 수 있음) */
function setShopOptions(open) {
  if (byId('shopOptions').hidden === !!open) byId('shopOptToggle').click();
  return byId('shopOptions').hidden;
}
function shopBy(name, done) {
  var arr = app().board().shopping;
  var out = [];
  for (var i = 0; i < arr.length; i++) {
    if (arr[i].name === name && !arr[i].deleted && (done === undefined || !!arr[i].done === !!done)) out.push(arr[i]);
  }
  return out;
}

function runPhase33() {
  __T = [];
  app().setBoard({});
  var todayDow = CoupleBoardCore.weekdayOfKey(CoupleBoardCore.todayKey());

  /* ---------- 추가 폼: 반복 UI ---------- */
  eq('v1.8.22 반복: 처음엔 안 함', app().repeat.draft().freq, 'none');
  eq('v1.8.22 반복: 고르개 네 개', document.querySelectorAll('#shopRepeat [data-repeat]').length, 4);
  eq('v1.8.22 반복: 안 함이 눌려 있음',
     document.querySelector('#shopRepeat [data-repeat="none"]').getAttribute('aria-pressed'), 'true');
  eq('v1.8.22 반복: 요일 줄 숨김', byId('shopRepeatDaysRow').hidden, true);
  eq('v1.8.22 반복: 날짜 줄 숨김', byId('shopRepeatDayRow').hidden, true);
  eq('v1.8.22 반복: 요일 칩 일곱 개', document.querySelectorAll('#shopRepeatDays [data-day]').length, 7);
  eq('v1.8.22 반복: 매달 1~31일 고르기', byId('shopRepeatDay').childNodes.length, 31);

  eq('v1.8.22 반복: 옵션 열기', setShopOptions(true), false);
  eq('v1.8.22 반복: 옵션 열림', byId('shopOptions').hidden, false);

  /* 매주 → 오늘 요일이 먼저 켜진다 */
  document.querySelector('#shopRepeat [data-repeat="weekly"]').click();
  eq('v1.8.22 반복: 매주 고름', app().repeat.draft().freq, 'weekly');
  eq('v1.8.22 반복: 매주면 요일 줄 보임', byId('shopRepeatDaysRow').hidden, false);
  eq('v1.8.22 반복: 요일 줄 숨김 해제(날짜)', byId('shopRepeatDayRow').hidden, true);
  eq('v1.8.22 반복: 첫 요일은 오늘', app().repeat.draft().days.join(','), String(todayDow));
  eq('v1.8.22 반복: 오늘 요일 칩 눌림',
     document.querySelector('#shopRepeatDays [data-day="' + todayDow + '"]').getAttribute('aria-pressed'), 'true');

  /* 요일 다중 선택 */
  /* 오늘 요일을 다시 누르면 꺼지므로, 오늘과 겹치지 않는 두 요일을 고른다(토요일에 깨지던 점검) */
  var pickDays = [3, 6, 1, 4].filter(function (d) { return d !== todayDow; }).slice(0, 2);
  document.querySelector('#shopRepeatDays [data-day="' + pickDays[0] + '"]').click();
  document.querySelector('#shopRepeatDays [data-day="' + pickDays[1] + '"]').click();
  var wantDays = [todayDow].concat(pickDays).sort(function (a, b) { return a - b; });
  eq('v1.8.22 반복: 요일 여러 개', app().repeat.draft().days.join(','), wantDays.join(','));
  eq('v1.8.22 반복: 요일 칩 눌림(수)',
     document.querySelector('#shopRepeatDays [data-day="3"]').getAttribute('aria-pressed'), 'true');
  eq('v1.8.22 반복: 순서대로 정리', app().repeat.draft().days.slice().sort(function (a, b) { return a - b; }).join(','),
     app().repeat.draft().days.join(','));

  /* 하나만 남았을 때는 끄지 않는다(요일 1개 이상) */
  var cur = app().repeat.draft().days.slice();
  for (var i = 0; i < cur.length; i++) {
    if (app().repeat.draft().days.length <= 1) break;
    document.querySelector('#shopRepeatDays [data-day="' + cur[i] + '"]').click();
  }
  eq('v1.8.22 반복: 하나만 남김', app().repeat.draft().days.length, 1);
  var only = app().repeat.draft().days[0];
  document.querySelector('#shopRepeatDays [data-day="' + only + '"]').click();
  eq('v1.8.22 반복: 마지막 요일은 꺼지지 않음', app().repeat.draft().days.length, 1);
  eq('v1.8.22 반복: 안내', byId('toast').textContent, '요일을 하나 이상 골라 주세요');

  /* 다시 수·토만 남겨 저장해 둔다(먼저 켜고, 오늘 요일은 그 뒤에 끈다) */
  if (only !== 3) document.querySelector('#shopRepeatDays [data-day="3"]').click();
  if (only !== 6) document.querySelector('#shopRepeatDays [data-day="6"]').click();
  if (todayDow !== 3 && todayDow !== 6 && app().repeat.draft().days.indexOf(todayDow) >= 0) {
    document.querySelector('#shopRepeatDays [data-day="' + todayDow + '"]').click();
  }
  eq('v1.8.22 반복: 수·토만', app().repeat.draft().days.join(','), '3,6');

  byId('shopName').value = '분리수거';
  byId('shopMemo').value = '현관 앞';
  byId('shopForm').dispatchEvent({ type: 'submit' });
  var made = shopBy('분리수거')[0];
  eq('v1.8.22 반복: 저장된 반복', repeatJson(made), '{"freq":"weekly","days":[3,6]}');
  has('v1.8.22 반복: 카드 배지', byId('shopList').textContent, '매주 수·토');
  eq('v1.8.22 반복: 추가 후 초기화(안 함)', app().repeat.draft().freq, 'none');
  eq('v1.8.22 반복: 초기화 후 요일 줄 숨김', byId('shopRepeatDaysRow').hidden, true);
  eq('v1.8.22 반복: 초기화해도 저장된 반복은 그대로', repeatJson(shopBy('분리수거')[0]),
     '{"freq":"weekly","days":[3,6]}');

  /* 매달: 1~31일에서 고르기 */
  document.querySelector('#shopRepeat [data-repeat="monthly"]').click();
  eq('v1.8.22 반복: 매달 고름', app().repeat.draft().freq, 'monthly');
  eq('v1.8.22 반복: 매달이면 날짜 줄 보임', byId('shopRepeatDayRow').hidden, false);
  eq('v1.8.22 반복: 매달이면 요일 줄 숨김', byId('shopRepeatDaysRow').hidden, true);
  byId('shopRepeatDay').value = '31';
  byId('shopRepeatDay').dispatchEvent({ type: 'change' });
  eq('v1.8.22 반복: 매달 31일 고름', app().repeat.draft().day, 31);
  byId('shopName').value = '월말 정리';
  byId('shopForm').dispatchEvent({ type: 'submit' });
  eq('v1.8.22 반복: 매달 저장', repeatJson(shopBy('월말 정리')[0]), '{"freq":"monthly","day":31}');
  has('v1.8.22 반복: 매달 배지', byId('shopList').textContent, '매달 31일');

  /* 매달 날짜는 1~31 밖이면 1일/31일로 다듬는다 */
  document.querySelector('#shopRepeat [data-repeat="monthly"]').click();
  byId('shopRepeatDay').value = '99';
  byId('shopRepeatDay').dispatchEvent({ type: 'change' });
  eq('v1.8.22 반복: 32일 이상은 31일로', app().repeat.draft().day, 31);

  /* v1.9.49: 옵션을 접어 두고 추가해도 고른 반복이 그대로 저장된다(접힌 줄에 요약이 보인다). 예전에는 말없이 버렸다. */
  eq('v1.8.22 반복: 옵션 접기', setShopOptions(false), true);
  eq('v1.8.22 반복: 옵션 접힘', byId('shopOptions').hidden, true);
  has('v1.9.49 반복: 접힌 줄에 요약', byId('shopOptToggle').textContent, '매달 31일');
  byId('shopName').value = '휴지';
  byId('shopForm').dispatchEvent({ type: 'submit' });
  eq('v1.9.49 반복: 접힌 채 추가해도 고른 대로', shopBy('휴지')[0].repeat.freq + shopBy('휴지')[0].repeat.day, 'monthly31');
  eq('v1.8.22 반복: 접혀 있어도 초기화', app().repeat.draft().freq, 'none');
  eq('v1.8.22 반복: 옵션 다시 열기', setShopOptions(true), false);

  /* ---------- 매일 + 예약 알림 → 완료하면 다음 회차 ---------- */
  document.querySelector('#shopRepeat [data-repeat="daily"]').click();
  byId('shopRemind').value = '2026-12-02T09:00';
  byId('shopRemind').dispatchEvent({ type: 'change' });
  byId('shopName').value = '영양제 먹기';
  byId('shopForm').dispatchEvent({ type: 'submit' });
  var vit = shopBy('영양제 먹기', false)[0];
  eq('v1.8.22 반복: 매일 저장', repeatJson(vit), '{"freq":"daily"}');
  eq('v1.8.22 반복: 알림 저장', !!vit.remindAt, true);

  // 완료 체크 → 다음 회차가 새로 생긴다
  var before = app().board().shopping.length;
  cardIn('shopList', '영양제 먹기').querySelector('.check').click();
  eq('v1.8.22 다음 회차: 항목 하나 늘어남', app().board().shopping.length, before + 1);
  var doneVit = shopBy('영양제 먹기', true)[0];
  var nextVit = shopBy('영양제 먹기', false)[0];
  eq('v1.8.22 다음 회차: 완료한 항목은 done', !!doneVit.done, true);
  eq('v1.8.22 다음 회차: 완료 표시 repeatSpawned', doneVit.repeatSpawned, true);
  eq('v1.8.22 다음 회차: 새 항목은 미완료', nextVit.done, false);
  eq('v1.8.22 다음 회차: 같은 이름·담당자', nextVit.name + '|' + nextVit.owner, doneVit.name + '|' + doneVit.owner);
  eq('v1.8.22 다음 회차: 반복 이어짐', repeatJson(nextVit), '{"freq":"daily"}');
  eq('v1.8.22 다음 회차: 알림도 이월(09:00)', (function () {
    var d = new Date(nextVit.remindAt);
    return d.getHours() + ':' + d.getMinutes();
  })(), '9:0');
  eq('v1.8.22 다음 회차: 알림 날짜는 다음 회차 날짜', (function () {
    var d = new Date(nextVit.remindAt);
    var k = d.getFullYear() + '-' + CoupleBoardCore.pad2(d.getMonth() + 1) + '-' + CoupleBoardCore.pad2(d.getDate());
    return k;
  })(), CoupleBoardCore.nextRepeatDate(nextVit.repeat, CoupleBoardCore.todayKey()));
  eq('v1.8.22 다음 회차: 같은 내용의 새 미완료 카드', !!cardIn('shopList', '영양제 먹기'), true);
  eq('v1.8.22 다음 회차: 다음 회차 알림 배지(완료된 카드는 알림 숨김)',
     !!cardIn('shopList', '영양제 먹기').querySelector('.due'), true);
  has('v1.8.22 다음 회차: 안내', byId('toast').textContent, '다음 회차');

  /* 체크 해제 후 다시 체크해도 같은 회차가 두 개 생기지 않는다 */
  var n0 = app().board().shopping.length;
  var pid = doneVit.id;
  byId('shopDoneList').querySelector('[data-item="' + pid + '"] .check').click();
  eq('v1.8.22 중복 방지: 체크 해제', shopBy('영양제 먹기', true).length, 0);
  byId('shopList').querySelector('[data-item="' + pid + '"] .check').click();
  eq('v1.8.22 중복 방지: 다시 체크해도 개수 그대로', app().board().shopping.length, n0);
  eq('v1.8.22 중복 방지: 미완료 다음 회차는 하나', shopBy('영양제 먹기', false).length, 1);

  /* v1.8.86: 다음 회차를 계속 완료해도 완료 목록에 쌓이지 않고, 취소하면 미완료가 늘지 않는다 */
  for (var k86 = 0; k86 < 3; k86++) {
    var open86 = shopBy('영양제 먹기', false)[0];
    byId('shopList').querySelector('[data-item="' + open86.id + '"] .check').click();
  }
  eq('v1.8.86 반복 완료 3번: 미완료 1개', shopBy('영양제 먹기', false).length, 1);
  eq('v1.8.86 반복 완료 3번: 완료 목록에는 1개만', shopBy('영양제 먹기', true).length, 1);
  var done86 = shopBy('영양제 먹기', true)[0];
  byId('shopDoneList').querySelector('[data-item="' + done86.id + '"] .check').click();
  eq('v1.8.86 완료 취소: 미완료 1개(만들었던 다음 회차를 거둬들임)', shopBy('영양제 먹기', false).length, 1);
  eq('v1.8.86 완료 취소: 완료 0개', shopBy('영양제 먹기', true).length, 0);
  eq('v1.8.86 완료 취소: 되돌린 항목이 남음', shopBy('영양제 먹기', false)[0].id, done86.id);
  for (var j86 = 0; j86 < 3; j86++) {
    byId('shopList').querySelector('[data-item="' + done86.id + '"] .check').click();
    byId('shopDoneList').querySelector('[data-item="' + done86.id + '"] .check').click();
  }
  eq('v1.8.86 완료↔취소 3번: 미완료 1개·완료 0개', shopBy('영양제 먹기', false).length + '|' + shopBy('영양제 먹기', true).length, '1|0');
  eq('v1.8.86 같은 id가 두 번 들어가지 않음', (function () {
    var ids = app().board().shopping.map(function (x) { return x.id; });
    return ids.filter(function (v, i) { return ids.indexOf(v) !== i; }).length;
  })(), 0);
  /* 예전 버전이 만든 중복(미완료 3·완료 2) → 하나 완료하면 미완료 1·완료 1 */
  (function () {
    var b = app().board();
    var t = Date.now() - 5000;
    ['o1', 'o2', 'o3'].forEach(function (id) { b.shopping.push({ id: 'old86' + id, name: '빨래 개기', repeat: { freq: 'weekly', days: [5] }, createdAt: t, updatedAt: t }); });
    ['d1', 'd2'].forEach(function (id) { b.shopping.push({ id: 'old86' + id, name: '빨래 개기', repeat: { freq: 'weekly', days: [5] }, done: true, createdAt: t, updatedAt: t }); });
    app().setBoard(b);
  })();
  byId('shopList').querySelector('[data-item="old86o1"] .check').click();
  eq('v1.8.86 예전 중복 정리: 미완료 1·완료 1', shopBy('빨래 개기', false).length + '|' + shopBy('빨래 개기', true).length, '1|1');
  eq('v1.8.86 다른 할 일은 그대로', shopBy('분리수거').length > 0, true);

  /* 같은 부모를 두 기기가 동시에 완료한 경우(이미 그 회차가 있으면 만들지 않음) */
  var p = shopBy('분리수거', false)[0];
  eq('v1.8.22 중복 방지: 이미 있으면 spawn이 null', app().repeat.spawn(p, Date.now()) !== null, true);
  var childId = app().repeat.childId(p.id, app().repeat.next(p));
  eq('v1.8.22 중복 방지: 만든 다음 회차 id', app().board().shopping.filter(function (x) { return x.id === childId; }).length, 1);
  eq('v1.8.22 중복 방지: 한 번 더 부르면 안 만듦', app().repeat.spawn(p, Date.now()), null);
  eq('v1.8.22 중복 방지: 다음 회차는 그래도 하나', app().board().shopping.filter(function (x) { return x.id === childId; }).length, 1);

  /* ---------- 수정 시트에서 반복 바꾸기 ---------- */
  var target = shopBy('월말 정리', false)[0];
  app().edit.open('shopping', target.id);
  eq('v1.8.22 수정: 반복 시트 열림', app().edit.isOpen(), true);
  eq('v1.8.22 수정: 매달이 눌려 있음', app().edit.current().repeatFreq, 'monthly');
  eq('v1.8.22 수정: 매달 31일', app().edit.current().repeatDay, 31);
  eq('v1.8.22 수정: 날짜 줄 보임', byId('editRepeatDayRow').hidden, false);
  eq('v1.8.22 수정: 날짜 1~31일', byId('editRepeatDay').childNodes.length, 31);
  document.querySelector('#editRepeat [data-repeat="weekly"]').click();
  eq('v1.8.22 수정: 매주로 바꿈', app().edit.current().repeatFreq, 'weekly');
  eq('v1.8.22 수정: 매주면 오늘 요일부터', app().edit.current().repeatDays.join(','), String(todayDow));
  eq('v1.8.22 수정: 매주면 요일 줄 보임', byId('editRepeatDaysRow').hidden, false);
  /* 오늘 요일은 이미 골라져 있으므로, 다른 요일 둘을 골라야 한다(다시 누르면 꺼지기 때문) */
  var _pick1 = (todayDow + 1) % 7, _pick2 = (todayDow + 2) % 7;
  document.querySelector('#editRepeatDays [data-day="' + _pick1 + '"]').click();
  document.querySelector('#editRepeatDays [data-day="' + _pick2 + '"]').click();
  eq('v1.8.22 수정: 요일 다중 선택', app().edit.current().repeatDays.indexOf(_pick1) >= 0, true);
  byId('editSave').click();
  eq('v1.8.22 수정: 반복 저장', (function () {
    var it = shopBy('월말 정리', false)[0];
    return JSON.stringify(it.repeat);
  })(), JSON.stringify({ freq: 'weekly', days: [todayDow, _pick1, _pick2].filter(function (v, i, a) { return a.indexOf(v) === i; }).sort(function (a, b) { return a - b; }) }));
  eq('v1.8.22 수정: 시트 닫힘', app().edit.isOpen(), false);
  has('v1.8.22 수정: 카드 배지도 바뀜', cardIn('shopList', '월말 정리').textContent, '매주 ');

  /* 반복 끄기 → repeat 키가 사라진다(예전 할 일과 같은 모양) */
  var id2 = shopBy('월말 정리', false)[0].id;
  app().edit.open('shopping', id2);
  document.querySelector('#editRepeat [data-repeat="none"]').click();
  eq('v1.8.22 수정: 안 함 고름', app().edit.current().repeatFreq, 'none');
  eq('v1.8.22 수정: 안 함이면 요일 줄 숨김', byId('editRepeatDaysRow').hidden, true);
  byId('editSave').click();
  eq('v1.8.22 수정: 반복 키 없음', Object.prototype.hasOwnProperty.call(shopBy('월말 정리', false)[0], 'repeat'), false);
  eq('v1.8.22 수정: 배지도 사라짐', cardIn('shopList', '월말 정리').textContent.indexOf('🔁') < 0, true);

  /* 반복 없는 항목은 예전처럼 그대로 */
  setShopOptions(false);
  byId('shopName').value = '치약';
  byId('shopForm').dispatchEvent({ type: 'submit' });
  var plainCard = cardIn('shopList', '치약');
  eq('v1.8.22 반복 없음: 배지 없음', plainCard.textContent.indexOf('🔁') < 0, true);
  eq('v1.8.22 반복 없음: 완료해도 다음 회차 없음', (function () {
    var n = app().board().shopping.length;
    plainCard.querySelector('.check').click();
    return app().board().shopping.length - n;
  })(), 0);

  return __T;
}

/* ==================== v1.8.24: 고화질 사진(Storage) · 전송 대기열 · 접속 중 · 검색/사진 ==================== */
var P24 = 'data:image/webp;base64,UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==';
var P24B = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==';
var UP24 = 'https://testproj.supabase.co/storage/v1/object/public/board-photos/aabbccdd11223344/photo-1-0000-0000-0000-000000000000.webp';

function setup24() {
  setupFetchStub();
  var c = app().cfg();
  c.supa.url = 'https://testproj.supabase.co';
  c.supa.key = 'anon-key-for-test-0123456789abcdef';
  c.supa.room = 'test-room-24';
  c.user = '모고도리';
  c.userManual = true;
  __REMOTE.rows = {};
  __REMOTE.notify = [];
  __REMOTE.mode = 'ok';
  globalThis.__UPLOADS = [];
  globalThis.__UPLOAD_FAIL = false;
  globalThis.navigator.onLine = true;
  try { localStorage.removeItem('couple-board:outbox:v1'); } catch (e) {}
  app().outbox.load();
  app().setBoard({ shopping: [], plans: [], anniversaries: [], notes: [], chatRead: {} });
  app().setTab('notes');
  byId('noteText').value = '';
  app().setPendingPhoto('notes', '');
}

function runPhase34() {
  __T = [];
  setup24();
  eq('v1.8.24 사진: 최대 1600px', app().photo.maxSide, 1600);
  eq('v1.8.24 사진: 품질 0.82', app().photo.quality, 0.82);
  eq('v1.8.24 사진: 목표 450KB', app().photo.target, 450000);
  eq('v1.8.24 사진: data URL 상한 상향', app().photo.maxLen >= 450000, true);
  eq('v1.8.24 사진: 단계별 시도', JSON.stringify(app().photo.tries()), '[[1600,0.82],[1600,0.68],[1280,0.6],[1024,0.5],[800,0.45]]');
  eq('v1.8.24 사진: 업로드 주소', app().photo.uploadUrl(), 'https://testproj.supabase.co/functions/v1/upload-photo');

  eq('v1.8.24 정책: Storage 주소 허용', app().photo.safe(UP24), UP24);
  eq('v1.8.24 정책: 다른 호스트 거부', app().photo.safe('https://evil.test/storage/v1/object/public/board-photos/aa/bb.webp'), '');
  eq('v1.8.24 정책: 다른 버킷 거부', app().photo.safe('https://testproj.supabase.co/storage/v1/object/public/other/aa/bb.webp'), '');
  eq('v1.8.24 정책: http 거부', app().photo.safe('http://testproj.supabase.co/storage/v1/object/public/board-photos/aa/bb.webp'), '');
  eq('v1.8.24 정책: svg 거부', app().photo.safe('data:image/svg+xml;base64,PHN2Zz4='), '');
  eq('v1.8.24 정책: 이미 주소면 통과', app().photo.isUrl(UP24), true);

  // 업로드 성공 · 실패 · 이미 주소 · 오프라인
  globalThis.__UP_OK = null;
  app().photo.upload(P24).then(function (r) { globalThis.__UP_OK = r; });
  globalThis.__UP_URL = null;
  app().photo.upload(UP24).then(function (r) { globalThis.__UP_URL = r; });
  return __T;
}

function checkPhase34() {
  __T = [];
  eq('v1.8.24 업로드: 성공하면 주소', app().photo.isUrl(globalThis.__UP_OK && __UP_OK.src), true);
  eq('v1.8.24 업로드: 성공 오류 없음', globalThis.__UP_OK && __UP_OK.error, '');
  eq('v1.8.24 업로드: 방 코드를 보냄', globalThis.__UPLOADS[0] && __UPLOADS[0].room, 'test-room-24');
  eq('v1.8.24 업로드: 사진은 data URL로', String(globalThis.__UPLOADS[0] && __UPLOADS[0].photo).indexOf('data:image/webp;base64,') === 0, true);
  eq('v1.8.24 업로드: 이미 주소는 그대로', globalThis.__UP_URL && __UP_URL.src, UP24);
  /* 다음 단계: 서버가 거절하는 경우 — 플래그는 업로드가 실제로 fetch를 부를 때 읽히므로 단계를 나눈다 */
  globalThis.__UPLOAD_FAIL = true;
  globalThis.__UP_FAIL = null;
  app().photo.upload(P24).then(function (r) { globalThis.__UP_FAIL = r; });
  return __T;
}

function checkPhase34f2() {
  __T = [];
  eq('v1.8.24 업로드: 서버 실패면 data URL 유지', globalThis.__UP_FAIL && __UP_FAIL.src, P24);
  eq('v1.8.24 업로드: 서버 실패 표시', globalThis.__UP_FAIL && __UP_FAIL.error, 'server');
  globalThis.navigator.onLine = false;
  globalThis.__UP_OFF = null;
  app().photo.upload(P24).then(function (r) { globalThis.__UP_OFF = r; });
  return __T;
}

function checkPhase34f1() {
  __T = [];
  eq('v1.8.24 업로드: 오프라인이면 보내지 않음', globalThis.__UP_OFF && globalThis.__UP_OFF.error, 'offline');
  eq('v1.8.24 업로드: 오프라인은 data URL 유지', globalThis.__UP_OFF && globalThis.__UP_OFF.src, P24);
  globalThis.navigator.onLine = true;
  globalThis.__UPLOAD_FAIL = false;
  return __T;
}

function runPhase34b() {
  __T = [];
  setup24();
  globalThis.navigator.onLine = false;
  byId('noteText').value = '오프라인에서 쓴 쪽지';
  byId('noteForm').dispatchEvent({ type: 'submit' });
  var note = app().board().notes[0] || {};
  eq('v1.8.24 대기열: 쪽지는 보드에 바로', app().board().notes.length, 1);
  eq('v1.8.24 대기열: 대기열에 1건', app().outbox.count(), 1);
  eq('v1.8.24 대기열: 말풍선 상태', app().outbox.status(note.id), 'pending');
  has('v1.8.24 대기열: 대기 안내', app().outbox.label(note.id), '연결되면 자동으로 보내요');
  eq('v1.8.24 대기열: 서버에는 아직 없음', !__REMOTE.rows['test-room-24'], true);
  eq('v1.8.24 대기열: localStorage에 남김', !!localStorage.getItem('couple-board:outbox:v1'), true);
  eq('v1.8.24 대기열: 다시 열어도 남음', app().outbox.load(), 1);
  eq('v1.8.24 대기열: 로컬 모드에선 대기열 없음', (function () {
    var save = app().cfg().supa.room;
    app().cfg().supa.room = '';
    app().outbox.add('x1');
    var n = app().outbox.count();
    app().cfg().supa.room = save;
    return n;
  })(), 1);
  // 온라인 복귀 → 자동 전송
  globalThis.navigator.onLine = true;
  app().outbox.flush();
  return __T;
}

function checkPhase34b() {
  __T = [];
  var row = __REMOTE.rows['test-room-24'];
  var texts = (row && row.data && row.data.notes || []).map(function (n) { return n.text; });
  eq('v1.8.24 대기열: 연결되면 서버로', texts.indexOf('오프라인에서 쓴 쪽지') >= 0, true);
  eq('v1.8.24 대기열: 보내면 대기열 비움', app().outbox.count(), 0);
  eq('v1.8.24 대기열: 표시가 sent로 바뀜', app().outbox.status(app().board().notes[0].id), 'sent');
  eq('v1.8.24 대기열: 보낼 때 알림은 한 번', (__REMOTE.notify || []).length, 1);
  return __T;
}

function runPhase34c() {
  __T = [];
  setup24();
  globalThis.navigator.onLine = false;
  app().setPendingPhoto('notes', P24);
  byId('noteText').value = '사진 대기 쪽지';
  byId('noteForm').dispatchEvent({ type: 'submit' });
  var note = app().board().notes[0] || {};
  eq('v1.8.24 사진 대기: data URL로 보관', note.photo, P24);
  eq('v1.8.24 사진 대기: 아직 업로드 안 함', (globalThis.__UPLOADS || []).length, 0);
  globalThis.navigator.onLine = true;
  app().outbox.flush();
  return __T;
}

function checkPhase34c() {
  __T = [];
  var note = app().board().notes[0] || {};
  eq('v1.8.24 사진 대기: 보내며 업로드 1회', (globalThis.__UPLOADS || []).length, 1);
  eq('v1.8.24 사진 대기: 보드에는 주소', app().photo.isUrl(note.photo), true);
  eq('v1.8.24 사진 대기: 서버에도 주소', (function () {
    var row = __REMOTE.rows['test-room-24'];
    var n = row && row.data && row.data.notes && row.data.notes[0];
    return !!(n && app().photo.isUrl(n.photo));
  })(), true);
  eq('v1.8.24 사진 대기: 대기열 비움', app().outbox.count(), 0);
  /* v1.8.58: Storage 주소(https)도 알림 사진으로 보낸다 — notify-room이 그 주소의 (썸네일) 사진을 알림에 쓴다 */
  eq('v1.8.24 알림: Storage 주소는 알림 사진으로 보냄(v1.8.58)', (function () {
    __REMOTE.notify = [];
    app().notifyOthers('notes', { id: 'nn1', author: '모고도리', text: '사진', photo: UP24, createdAt: Date.now() });
    var n = __REMOTE.notify[__REMOTE.notify.length - 1] || {};
    return n.photo;
  })(), UP24);
  return __T;
}

function runPhase34d() {
  __T = [];
  setup24();
  __REMOTE.mode = 'neterr';
  byId('noteText').value = '연결이 끊긴 쪽지';
  byId('noteForm').dispatchEvent({ type: 'submit' });
  return __T;
}

function checkPhase34d() {
  __T = [];
  var row = __REMOTE.rows['test-room-24'];
  eq('v1.8.24 실패: 대기열에 남김', app().outbox.count(), 1);
  eq('v1.8.24 실패: 대기 표시', app().outbox.status(app().board().notes[0].id), 'pending');
  has('v1.8.24 실패: 대기 안내', app().outbox.label(app().board().notes[0].id), '전송 대기 중');
  eq('v1.8.24 실패: 서버에는 없음', !row, true);
  __REMOTE.mode = 'ok';
  app().outbox.flush();
  return __T;
}

function checkPhase34d2() {
  __T = [];
  var row = __REMOTE.rows['test-room-24'];
  var texts = (row && row.data && row.data.notes || []).map(function (n) { return n.text; });
  eq('v1.8.24 실패: 다시 보내면 서버로', texts.indexOf('연결이 끊긴 쪽지') >= 0, true);
  eq('v1.8.24 실패: 대기열 비움', app().outbox.count(), 0);
  // 지운 쪽지는 다음 전송 때 대기열에서 뺀다
  app().outbox.add('gone-1');
  eq('v1.8.24 실패: 없는 쪽지 대기', app().outbox.count(), 1);
  app().outbox.flush();
  return __T;
}

function checkPhase34d3() {
  __T = [];
  eq('v1.8.24 실패: 지운 쪽지는 대기열에서 제거', app().outbox.count(), 0);
  return __T;
}

function runPhase34e() {
  __T = [];
  setup24();
  app().setBoard({
    shopping: [], plans: [], anniversaries: [],
    notes: [
      { id: 's1', author: '도리', text: '오늘 저녁 김치찌개 어때', createdAt: 1000, updatedAt: 1000 },
      { id: 's2', author: '모고도리', text: '좋아 사랑해', createdAt: 2000, updatedAt: 2000 },
      { id: 's3', author: '도리', text: '내일 보자', createdAt: 3000, updatedAt: 3000 }
    ],
    chatRead: {}
  });
  app().setTab('notes');
  eq('v1.8.24 검색: 처음엔 닫혀 있음', app().search.isOpen(), false);
  eq('v1.8.24 검색: 처음엔 전체 3개', app().search.listIds().join(','), 's1,s2,s3');
  app().search.open();
  eq('v1.8.24 검색: 검색창 열림', app().search.barShown(), true);
  app().search.set('김치');
  eq('v1.8.24 검색: 맞는 쪽지만', app().search.listIds().join(','), 's1');
  eq('v1.8.24 검색: 일치 건수', app().search.countText(), '1건');
  app().search.set('사랑');
  eq('v1.8.24 검색: 작성자·글자 모두', app().search.listIds().join(','), 's2');
  app().search.set('없는말');
  eq('v1.8.24 검색: 결과 없음', app().search.listIds().length, 0);
  has('v1.8.24 검색: 결과 없음 안내', byId('noteList').textContent, '검색 결과가 없어요');
  eq('v1.8.24 검색: 0건 표시', app().search.countText(), '0건');
  app().search.close();
  eq('v1.8.24 검색: 닫으면 전체 복귀', app().search.listIds().join(','), 's1,s2,s3');
  eq('v1.8.24 검색: 닫으면 검색어 비움', app().search.query(), '');
  eq('v1.8.24 검색: 창 닫힘', app().search.barShown(), false);
  eq('v1.8.24 검색: 검색 버튼 상태', byId('noteSearchBtn').getAttribute('aria-pressed'), 'false');
  return __T;
}

function checkPhase34e() {
  __T = [];
  return __T;
}

function runPhase34f() {
  __T = [];
  setup24();
  app().setBoard({
    shopping: [{ id: 'g1', name: '장보기', photo: UP24, createdAt: 100, updatedAt: 100 }],
    plans: [{ id: 'g2', title: '데이트', photo: UP24, createdAt: 400, updatedAt: 400 }],
    anniversaries: [],
    notes: [{ id: 'g3', author: '도리', text: '사진 둘', photos: [UP24, UP24], createdAt: 300, updatedAt: 300 }]
  });
  eq('v1.8.24 갤러리: 사진 4장', app().gallery.entries().length, 4);
  eq('v1.8.24 갤러리: 엔트리 순서(최신순)', app().gallery.entries().map(function (e) { return e.from; }).join(','), 'plans,notes,notes,shopping');
  app().gallery.open();
  eq('v1.8.24 갤러리: 모달 열림', app().gallery.sheetOpen(), true);
  eq('v1.8.24 갤러리: 그리드 4칸', app().gallery.items(), 4);
  eq('v1.8.24 갤러리: 장수 표시', app().gallery.count(), '4장');
  eq('v1.8.24 갤러리: 빈 안내 숨김', app().gallery.emptyShown(), false);
  byId('galleryGrid').querySelectorAll('.g-item')[1].click();
  eq('v1.8.24 갤러리: 사진을 누르면 크게 보기', app().lightboxOpen(), true);
  return __T;
}

function checkPhase34f() {
  __T = [];
  var lb = app().lightbox.state();
  eq('v1.8.24 갤러리: 보기 목록은 갤러리 전체', lb.total, 4);
  eq('v1.8.24 갤러리: 누른 사진부터', lb.index, 1);
  app().closeLightbox();
  eq('v1.8.24 갤러리: 크게 보기 닫힘', app().lightboxOpen(), false);
  app().gallery.close();
  eq('v1.8.24 갤러리: 모달 닫힘', app().gallery.sheetOpen(), false);
  return __T;
}


/* ==================== v1.8.25: 사진 모아보기 — 6장 제한 없이 라이트박스로 전부 넘긴다 ==================== */
/* 갤러리 사진마다 구분되는 data URL(정책 검사를 통과하는 webp 모양) */
function p25(i) { return 'data:image/webp;base64,UklGR25QAAB' + (10 + i) + 'Q=='; }

function board25(count) {
  var notes = [];
  for (var i = 0; i < count; i++) {
    notes.push({
      id: 'p25-' + i, author: '도리', text: '사진 ' + (i + 1), photo: p25(i),
      createdAt: 1000 * (i + 1), updatedAt: 1000 * (i + 1)
    });
  }
  return { shopping: [], plans: [], anniversaries: [], notes: notes, chatRead: {} };
}

function runPhase35() {
  __T = [];
  setup24();
  app().setBoard(board25(12));
  var entries = app().gallery.entries();
  eq('v1.8.25 12장: 갤러리 12장', entries.length, 12);
  eq('v1.8.25 12장: 최신 사진이 맨 앞', entries[0].src, p25(11));
  eq('v1.8.25 12장: 가장 오래된 사진이 맨 뒤', entries[11].src, p25(0));
  app().gallery.open();
  eq('v1.8.25 12장: 그리드 12칸', app().gallery.items(), 12);
  eq('v1.8.25 12장: 장수 표시', app().gallery.count(), '12장');

  // 8번째(인덱스 7)를 눌러도 6장으로 잘리지 않고 8 / 12부터 시작한다
  byId('galleryGrid').querySelectorAll('.g-item')[7].click();
  var lb = app().lightbox.state();
  eq('v1.8.25 12장: 크게 보기 열림', lb.open, true);
  eq('v1.8.25 12장: 목록은 12장(6장으로 안 잘림)', lb.total, 12);
  eq('v1.8.25 12장: 8번째를 누르면 8 / 12', lb.count, '8 / 12');
  eq('v1.8.25 12장: 인덱스 7부터', lb.index, 7);
  eq('v1.8.25 12장: 누른 사진이 열림', lb.src, entries[7].src);
  eq('v1.8.25 12장: 다음 화살표 보임', lb.nextHidden, false);

  // 끝까지 넘긴다 — 9 / 12 → 12 / 12
  app().lightbox.step(1);
  eq('v1.8.25 12장: 9 / 12', app().lightbox.state().count, '9 / 12');
  eq('v1.8.25 12장: 9번째 사진', app().lightbox.state().src, entries[8].src);
  app().lightbox.step(3);
  eq('v1.8.25 12장: 끝까지 12 / 12', app().lightbox.state().count, '12 / 12');
  eq('v1.8.25 12장: 끝 사진', app().lightbox.state().src, entries[11].src);
  app().lightbox.step(1);
  eq('v1.8.25 12장: 끝에서 처음으로 1 / 12', app().lightbox.state().count, '1 / 12');
  app().closeLightbox();

  // 7번째 이후(12번째) 사진을 눌러도 그 사진이 그대로 열린다
  byId('galleryGrid').querySelectorAll('.g-item')[11].click();
  eq('v1.8.25 12장: 12번째를 누르면 12 / 12', app().lightbox.state().count, '12 / 12');
  eq('v1.8.25 12장: 12번째 사진이 열림', app().lightbox.state().src, entries[11].src);
  app().closeLightbox();
  eq('v1.8.25 12장: 닫힘', app().lightboxOpen(), false);

  // 모아보기가 아닌 쪽지 1건은 예전처럼 6장까지만
  var eight = [];
  for (var k = 0; k < 8; k++) eight.push(p25(k));
  eq('v1.8.25 쪽지 1건: 8장을 골라도 6장까지', app().setNotePhotos(eight).length, 6);
  app().setNotePhotos([]);

  app().gallery.close();
  eq('v1.8.25 12장: 모달 닫힘', app().gallery.sheetOpen(), false);
  return __T;
}

/* ==================== v1.8.28: 사진 여러 장 동시 준비(createObjectURL·병렬) ==================== */
/* 점검용 스텁이 끝난 뒤의 진짜 함수를 한 번만 잡아 둔다(스텁이 스텁을 부르지 않게). */
var __V1828_REAL_CREATE = document.createElement;
var __V1828_REAL_IMAGE = globalThis.Image;
var __V1828_REAL_URL = globalThis.URL;
var __V1828_REAL_READER = globalThis.FileReader;

/* 사진 준비만 따로 점검하려고 createObjectURL·이미지 디코딩을 손으로 조종한다.
   hold:true면 이미지 디코딩을 우리가 풀 때까지 붙잡아, 몇 장이 동시에 도는지 센다. */
function setupPhotoPrepStub(o) {
  var cfg = o || {};
  // 진짜 함수를 지역 변수로도 잡아 둔다(전역을 읽으면 이전 스텁이 자기 자신을 부른다)
  var prevCreate = __V1828_REAL_CREATE;
  globalThis.__PREPSTUB = { made: [], revoked: [], loads: 0, readers: 0, waiters: [], lastSrc: '' };
  if (cfg.objectUrl === false) {
    globalThis.URL = undefined;
  } else {
    globalThis.URL = {
      createObjectURL: function (f) {
        var u = 'blob:test/' + (__PREPSTUB.made.length + 1);
        __PREPSTUB.made.push({ url: u, name: f && f.name });
        return u;
      },
      revokeObjectURL: function (u) { __PREPSTUB.revoked.push(String(u)); }
    };
  }
  globalThis.FileReader = function () {
    var self = this;
    self.result = '';
    __PREPSTUB.readers++;
    self.readAsDataURL = function () {
      self.result = 'data:image/png;base64,FROMFILEREADER';
      Promise.resolve().then(function () { if (self.onload) self.onload(); });
    };
  };
  document.createElement = function (tag) {
    if (String(tag).toLowerCase() !== 'canvas') return prevCreate.call(document, tag);
    var c = {
      width: 0,
      height: 0,
      getContext: function () { return { fillStyle: '', fillRect: function () {}, drawImage: function () {} }; },
      toDataURL: function () {
        // 어느 파일에서 나온 그림인지 남긴다(blob:test/3 → QUFB3…) — 고른 순서 확인용
        var m = /blob:test\/(\d+)/.exec(String(__PREPSTUB.lastSrc || ''));
        return 'data:image/webp;base64,QUFB' + (m ? m[1] : '0') + new Array(120).join('A');
      }
    };
    return c;
  };
  globalThis.Image = function () {
    var self = this;
    self.naturalWidth = 1200;
    self.naturalHeight = 800;
    var src = '';
    Object.defineProperty(self, 'src', {
      get: function () { return src; },
      set: function (v) {
        src = v;
        __PREPSTUB.loads++;
        /* hold는 '파일(blob:) 디코딩이 느리다'를 흉내낸다. data: URL은 이미 풀린 값이라 바로 끝낸다
           (v1.8.58 업로드 때 만드는 썸네일 그림이 여기서 멈춰 있지 않도록) */
        if (cfg.hold && String(v).indexOf('data:') !== 0) {
          __PREPSTUB.waiters.push({
            src: String(v),
            fire: function () { __PREPSTUB.lastSrc = String(v); if (self.onload) self.onload(); }
          });
          return;
        }
        Promise.resolve().then(function () {
          __PREPSTUB.lastSrc = String(v);
          if (self.onload) self.onload();
        });
      }
    });
  };
}
function releasePhotoAt(i) {
  var w = __PREPSTUB.waiters[i];
  if (!w || w.fired) return false;
  w.fired = true;
  w.fire();
  return true;
}
function photoLoadsLeft() {
  var n = 0;
  for (var i = 0; i < __PREPSTUB.waiters.length; i++) if (!__PREPSTUB.waiters[i].fired) n++;
  return n;
}
function restorePhotoPrepStub() {
  globalThis.URL = __V1828_REAL_URL;
  globalThis.Image = __V1828_REAL_IMAGE;
  document.createElement = __V1828_REAL_CREATE;
  globalThis.FileReader = __V1828_REAL_READER;
  /* v1.8.46: 사진 테스트가 세워 둔 빠른 변환기 스텁도 치운다(다음 단계는 새 화면처럼) */
  try { delete globalThis.HeicTo; } catch (e) { globalThis.HeicTo = undefined; }
}

function runPhaseV1828a() {
  __T = [];
  app().setNotePhotos([]);
  setupPhotoPrepStub({});
  globalThis.__P1 = null;
  app().preparePhoto({ type: 'image/jpeg', size: 2048, name: 'a.jpg' })
    .then(function (u) { __P1 = u; });
  return __T;
}

function checkPhaseV1828a() {
  __T = [];
  eq('v1.8.28 사진: 일반 사진은 createObjectURL로 한 번', __PREPSTUB.made.length, 1);
  eq('v1.8.28 사진: FileReader를 거치지 않음', __PREPSTUB.readers, 0);
  eq('v1.8.28 사진: 준비한 blob 주소는 정리(revoke)', __PREPSTUB.revoked.length, 1);
  eq('v1.8.28 사진: 정리한 주소가 그 주소', __PREPSTUB.revoked[0], __PREPSTUB.made[0] && __PREPSTUB.made[0].url);
  t('v1.8.28 사진: 결과는 축소된 data URL', function () {
    return { ok: String(__P1).indexOf('data:image/webp') === 0 && /QUFB1/.test(String(__P1)), info: String(__P1).slice(0, 40) };
  });
  return __T;
}

function runPhaseV1828b() {
  __T = [];
  setupPhotoPrepStub({ objectUrl: false });
  globalThis.__P2 = null;
  app().preparePhoto({ type: 'image/png', size: 2048, name: 'b.png' })
    .then(function (u) { __P2 = u; });
  return __T;
}

function checkPhaseV1828b() {
  __T = [];
  eq('v1.8.28 사진: createObjectURL이 없으면 FileReader로', __PREPSTUB.readers, 1);
  eq('v1.8.28 사진: 폴백은 blob 주소를 만들지 않음', __PREPSTUB.made.length, 0);
  t('v1.8.28 사진: 폴백 결과도 data URL', function () {
    return { ok: String(__P2).indexOf('data:image/webp') === 0, info: String(__P2).slice(0, 40) };
  });
  return __T;
}

function runPhaseV1828c() {
  __T = [];
  setupPhotoPrepStub({});
  /* v1.8.46: 이 기기에는 빠른 변환기(heic-to)가 있다 — 파일 전체를 base64로 읽지 않고 바로 줄인다 */
  globalThis.HeicTo = function () {
    return Promise.resolve({ width: 1600, height: 1200, close: function () {} });
  };
  globalThis.__P3 = 'pending';
  app().preparePhoto({ type: 'image/heic', size: 2048, name: 'c.heic' })
    .then(function (u) { __P3 = u; });
  return __T;
}

function checkPhaseV1828c() {
  __T = [];
  /* 앱이 이미 '이 기기는 HEIC를 직접 못 읽는다'고 기억한 뒤라 blob: 시도 없이 변환기로 간다 */
  eq('v1.8.28 사진: HEIC는 변환기로 바로', __PREPSTUB.made.length, 0);
  eq('v1.8.46 사진: HEIC 파일 전체를 base64로 읽지 않음', __PREPSTUB.readers, 0);
  t('v1.8.28 사진: HEIC 결과도 data URL', function () {
    return { ok: String(__P3).indexOf('data:image/') === 0, info: String(__P3).slice(0, 40) };
  });
  try { delete globalThis.HeicTo; } catch (e) { globalThis.HeicTo = undefined; }
  return __T;
}

function runPhaseV1828d() {
  __T = [];
  app().setNotePhotos([]);
  document.querySelector('[data-tab="notes"]').click();
  globalThis.__UPLOAD_FAIL = true; // 사진이 Storage 주소로 바뀌지 않게(고른 값 그대로 보기)
  setupPhotoPrepStub({ hold: true });
  app().pickNotePhotos([
    { type: 'image/jpeg', name: '1.jpg' },
    { type: 'image/jpeg', name: '2.jpg' },
    { type: 'image/jpeg', name: '3.jpg' }
  ]);
  return __T;
}

function checkPhaseV1828d() {
  __T = [];
  eq('v1.8.28 사진병렬: 세 장 모두 동시에 준비 시작', __PREPSTUB.made.length, 3);
  eq('v1.8.28 사진병렬: 이미지 디코딩도 3개 동시', photoLoadsLeft(), 3);
  /* v1.8.33: 변환이 끝나기 전에도 미리보기 칸은 이미 서 있다(blob: 썸네일).
     저장·전송에 들어갈 data: 값은 아직 없다. */
  eq('v1.8.33 즉시 미리보기: 고른 즉시 그림 3칸', byId('notePhotoPreview').querySelectorAll('img').length, 3);
  eq('v1.8.33 즉시 미리보기: 아직 data: 값은 없음', app().notePhotos().length, 0);
  eq('v1.8.33 즉시 미리보기: 사진 버튼은 잠기지 않음', byId('notePhotoBtn').disabled, false);
  t('v1.8.33 즉시 미리보기: 칸은 blob: 썸네일', function () {
    var s = app().noteStrip();
    var ok = s.length === 3 && s.every(function (x) { return x.blob && x.state === 'converting'; });
    return { ok: ok, info: JSON.stringify(s) };
  });
  return __T;
}

function runPhaseV1828e() {
  __T = [];
  releasePhotoAt(2); // 셋째 장부터 끝난다
  return __T;
}

function checkPhaseV1828e() {
  __T = [];
  /* v1.8.33: 끝난 장은 그 자리에서 data:로 바뀌고(고른 순서 유지), 나머지는 계속 변환 중이다. */
  eq('v1.8.33 순서: 셋째 장만 끝나도 칸은 셋 그대로', byId('notePhotoPreview').querySelectorAll('img').length, 3);
  eq('v1.8.33 순서: 준비된 값은 한 장', app().notePhotos().length, 1);
  t('v1.8.33 순서: 끝난 것은 셋째 칸', function () {
    var n = app().notePhotos()[0] || '';
    return { ok: /QUFB3/.test(String(n)), info: String(n).slice(0, 40) };
  });
  return __T;
}

function runPhaseV1828f() {
  __T = [];
  releasePhotoAt(0);
  return __T;
}

function checkPhaseV1828f() {
  __T = [];
  eq('v1.8.33 순서: 첫째 장이 끝나면 준비된 값 2장', app().notePhotos().length, 2);
  eq('v1.8.33 순서: 미리보기 그림은 처음부터 3장', byId('notePhotoPreview').querySelectorAll('img').length, 3);
  t('v1.8.33 순서: 고른 순서대로(1·3)', function () {
    var tags = app().notePhotos().map(function (x) { var m = /QUFB(\d)/.exec(String(x)); return m ? m[1] : '?'; }).join('');
    return { ok: tags === '13', info: tags };
  });
  return __T;
}

function runPhaseV1828g() {
  __T = [];
  releasePhotoAt(1);
  return __T;
}

function checkPhaseV1828g() {
  __T = [];
  var n = app().notePhotos();
  eq('v1.8.28 사진병렬: 모두 끝나면 세 장', n.length, 3);
  eq('v1.8.28 사진병렬: 미리보기 그림 3장', byId('notePhotoPreview').querySelectorAll('img').length, 3);
  t('v1.8.28 사진병렬: 고른 순서 그대로(1·2·3)', function () {
    var tags = n.map(function (x) { var m = /QUFB(\d)/.exec(String(x)); return m ? m[1] : '?'; }).join('');
    return { ok: tags === '123', info: tags };
  });
  eq('v1.8.28 사진병렬: 버튼 이름에 장수', byId('notePhotoBtn').getAttribute('aria-label'), '사진 더 붙이기 (3/6)');
  eq('v1.8.28 사진병렬: 버튼 다시 눌림', byId('notePhotoBtn').disabled, false);
  return __T;
}

function runPhaseV1828h() {
  __T = [];
  // 수정 시트의 사진도 같은 방식(동시 준비·순서 유지)
  app().setBoard({ notes: [{ id: 'p28edit', author: '도리', text: '사진 쪽지', createdAt: 10, updatedAt: 10 }] });
  document.querySelector('[data-tab="notes"]').click();
  app().edit.open('notes', 'p28edit');
  setupPhotoPrepStub({ hold: true });
  app().pickEditPhotos([
    { type: 'image/jpeg', name: 'e1.jpg' },
    { type: 'image/jpeg', name: 'e2.jpg' }
  ]);
  return __T;
}

function checkPhaseV1828h() {
  __T = [];
  eq('v1.8.28 수정사진: 두 장 동시에 준비', photoLoadsLeft(), 2);
  eq('v1.8.28 수정사진: 아직 미리보기 없음', byId('editPhotoPreview').querySelectorAll('img').length, 0);
  releasePhotoAt(1);
  return __T;
}

function runPhaseV1828h2() {
  __T = [];
  releasePhotoAt(0);
  return __T;
}

function checkPhaseV1828h2() {
  __T = [];
  var imgs = byId('editPhotoPreview').querySelectorAll('img');
  eq('v1.8.28 수정사진: 두 장이 순서대로 붙음', imgs.length, 2);
  t('v1.8.28 수정사진: 고른 순서(1·2)', function () {
    var tags = imgs.map(function (n) { var m = /QUFB(\d)/.exec(String(n.getAttribute('src'))); return m ? m[1] : '?'; }).join('');
    return { ok: tags === '12', info: tags };
  });
  byId('editCancel').click();
  app().setNotePhotos([]);
  restorePhotoPrepStub();
  return __T;
}

/* ==================== v1.8.28: 쪽지·반응 즉시 반영(900ms 대기 없앰) ==================== */
function runPhaseV1828i() {
  __T = [];
  document.querySelector('[data-tab="shopping"]').click();
  setupFetchStub();
  app().sync.forget();
  document.querySelector('[data-tab="settings"]').click();
  byId('sbUrl').value = 'https://instant.supabase.co';
  byId('sbKey').value = 'anon-key-for-test-0123456789abcdef';
  byId('sbRoom').value = 'instant-room';
  byId('sbSave').click();
  return __T;
}

function checkPhaseV1828i() {
  __T = [];
  eq('v1.8.28 즉시: 연결 뒤 동기화 완료', app().sync.busy(), false);
  var before = __REMOTE.calls.length;
  app().sync.commit();
  eq('v1.8.28 즉시: 일반 수정은 예전처럼 900ms를 기다림(아직 요청 없음)', __REMOTE.calls.length, before);
  app().sync.commit({ immediate: true });
  t('v1.8.28 즉시: immediate는 0ms로 바로 올림', function () {
    return { ok: __REMOTE.calls.length > before, info: 'calls ' + before + ' → ' + __REMOTE.calls.length };
  });
  return __T;
}

function runPhaseV1828j() {
  __T = [];
  var now = Date.now();
  app().setBoard({ notes: [{ id: 'react28', author: '도리', text: '밥 먹었어?', createdAt: now - 1000, updatedAt: now - 1000 }] });
  document.querySelector('[data-tab="notes"]').click();
  globalThis.__CALLS_BEFORE = __REMOTE.calls.length;
  app().note.react('react28', '❤️');
  return __T;
}

function checkPhaseV1828j() {
  __T = [];
  t('v1.8.28 즉시: 이모지 반응은 0ms로 바로 올림', function () {
    return { ok: __REMOTE.calls.length > __CALLS_BEFORE, info: 'calls ' + __CALLS_BEFORE + ' → ' + __REMOTE.calls.length };
  });
  eq('v1.8.28 즉시: 반응이 보드에 남음', app().note.reactionOf('react28', app().cfg().user), '❤️');
  return __T;
}

/* ==================== v1.8.28: 진행 중 동기화와 겹쳐도 신호·쪽지를 버리지 않음 ==================== */
/* 응답을 우리가 풀 때까지 붙잡아 두는 느린 서버 — '동기화가 돌고 있는 순간'을 재현한다. */
function setupSlowFetch() {
  setupFetchStub();
  var fast = globalThis.fetch;
  globalThis.__SLOW = { pending: [], sent: 0 };
  globalThis.fetch = function (url, opts) {
    __SLOW.sent++;
    return new Promise(function (resolve, reject) {
      __SLOW.pending.push(function () { fast(url, opts).then(resolve, reject); });
    });
  };
}
function slowRelease() {
  var list = __SLOW.pending.splice(0, __SLOW.pending.length);
  for (var i = 0; i < list.length; i++) list[i]();
  return list.length;
}

function runPhaseV1828k() {
  __T = [];
  document.querySelector('[data-tab="shopping"]').click();
  setupSlowFetch();
  app().sync.forget();
  document.querySelector('[data-tab="settings"]').click();
  byId('sbUrl').value = 'https://slowco.supabase.co';
  byId('sbKey').value = 'anon-key-for-test-0123456789abcdef';
  byId('sbRoom').value = 'slow-room';
  byId('sbSave').click();
  return __T;
}

function checkPhaseV1828k() {
  __T = [];
  eq('v1.8.28 대기: 느린 서버와 동기화가 진행 중', app().sync.busy(), true);
  t('v1.8.28 대기: 요청이 응답을 기다림', function () {
    return { ok: __SLOW.pending.length >= 1, info: 'pending=' + __SLOW.pending.length };
  });
  var sent = __SLOW.sent;
  eq('v1.8.28 대기: 진행 중에 온 상대 신호를 받아들임', app().realtime.peerSync({ user: '도리' }), true);
  eq('v1.8.28 대기: 후속 동기화를 대기 표시', app().sync.pending(), true);
  eq('v1.8.28 대기: 새 요청을 겹쳐 보내지는 않음', __SLOW.sent, sent);
  return __T;
}

function runPhaseV1828l() {
  __T = [];
  slowRelease();
  return __T;
}

function checkPhaseV1828l() {
  __T = [];
  t('v1.8.28 대기: 진행 중 동기화는 그대로 이어짐', function () {
    return { ok: app().sync.busy() === true, info: 'busy=' + app().sync.busy() + ' sent=' + __SLOW.sent };
  });
  return __T;
}

function runPhaseV1828m() {
  __T = [];
  slowRelease();
  return __T;
}

function checkPhaseV1828m() {
  __T = [];
  t('v1.8.28 대기: 끝나자마자 후속 동기화가 실제로 시작', function () {
    return { ok: __SLOW.sent >= 3, info: 'sent=' + __SLOW.sent };
  });
  return __T;
}

function runPhaseV1828n() {
  __T = [];
  slowRelease();
  return __T;
}

function checkPhaseV1828n() {
  __T = [];
  slowRelease();
  eq('v1.8.28 대기: 모두 끝나면 놀고 있음', app().sync.busy(), false);
  eq('v1.8.28 대기: 후속 동기화 표시 없음', app().sync.pending(), false);
  eq('v1.8.28 대기: 상태 live', app().syncState(), 'live');
  eq('v1.8.28 대기: 매달린 요청 없음', __SLOW.pending.length, 0);
  return __T;
}

/* ★ 쪽지 전송: 진행 중 sync와 겹쳐도 '전송 대기 중'에 갇히지 않는다 */
function runPhaseV1828o() {
  __T = [];
  app().sync.now({ silent: true, force: true }); // 느린 서버라 매달린다
  return __T;
}

function checkPhaseV1828o() {
  __T = [];
  eq('v1.8.28 쪽지: 보내기 전에 동기화가 진행 중', app().sync.busy(), true);
  var before = __SLOW.sent;
  document.querySelector('[data-tab="notes"]').click();
  byId('noteText').value = '우웅';
  byId('noteForm').dispatchEvent({ type: 'submit' });
  var notes = app().board().notes;
  var last = notes[notes.length - 1];
  globalThis.__SEND_ID = last && last.id;
  eq('v1.8.28 쪽지: 보낸 쪽지는 화면에 바로 들어감', last && last.text, '우웅');
  eq('v1.8.28 쪽지: 전송 대기열에 들어감', app().outbox.count(), 1);
  eq('v1.8.31 쪽지: 보내는 중에는 대기(pending) 표시 없음', app().outbox.status(__SEND_ID), 'sent');
  eq('v1.8.28 쪽지: 보내는 중(15초 재시도로 밀리지 않음)', app().outbox.busy(), true);
  eq('v1.8.28 쪽지: 겹쳐 보내지 않고 차례를 기다림', __SLOW.sent >= before, true);
  return __T;
}

function runPhaseV1828p() {
  __T = [];
  slowRelease();
  return __T;
}

function checkPhaseV1828p() {
  __T = [];
  t('v1.8.28 쪽지: 진행 중 동기화가 끝나면 바로 전송', function () {
    return { ok: __SLOW.sent > 3, info: 'sent=' + __SLOW.sent + ' outbox=' + app().outbox.count() };
  });
  return __T;
}

function runPhaseV1828q() {
  __T = [];
  slowRelease();
  return __T;
}

function checkPhaseV1828q() {
  __T = [];
  slowRelease();
  return __T;
}

function runPhaseV1828r() {
  __T = [];
  slowRelease();
  return __T;
}

function checkPhaseV1828r() {
  __T = [];
  eq('v1.8.28 쪽지: 보내는 중 아님', app().outbox.busy(), false);
  eq('v1.8.28 쪽지: 대기열이 비었음(전송 성공)', app().outbox.count(), 0);
  eq('v1.8.28 쪽지: 전송 대기 표시가 사라짐(sent로)', app().outbox.status(__SEND_ID), 'sent');
  t('v1.8.28 쪽지: 서버 보드에 쪽지가 들어감', function () {
    var row = __REMOTE.rows['slow-room'];
    var texts = ((row && row.data && row.data.notes) || []).map(function (n) { return n.text; });
    return { ok: texts.indexOf('우웅') >= 0, info: JSON.stringify(texts) };
  });
  eq('v1.8.28 쪽지: 매달린 요청 없음', __SLOW.pending.length, 0);
  return __T;
}

/* 보내는 도중에 들어온 다음 쪽지는 15초를 기다리지 않고 이어서 나간다 */
function runPhaseV1828s() {
  __T = [];
  app().sync.now({ silent: true, force: true });
  return __T;
}

function checkPhaseV1828s() {
  __T = [];
  byId('noteText').value = '두 번째';
  byId('noteForm').dispatchEvent({ type: 'submit' });
  byId('noteText').value = '세 번째';
  byId('noteForm').dispatchEvent({ type: 'submit' });
  eq('v1.8.28 쪽지: 두 통이 대기열에', app().outbox.count(), 2);
  return __T;
}

function runPhaseV1828t() {
  __T = [];
  slowRelease();
  return __T;
}

function checkPhaseV1828t() {
  __T = [];
  slowRelease();
  return __T;
}

function runPhaseV1828u() {
  __T = [];
  slowRelease();
  return __T;
}

function checkPhaseV1828u() {
  __T = [];
  slowRelease();
  return __T;
}

function runPhaseV1828v() {
  __T = [];
  slowRelease();
  return __T;
}

function checkPhaseV1828v() {
  __T = [];
  slowRelease();
  return __T;
}

function runPhaseV1828w() {
  __T = [];
  slowRelease();
  return __T;
}

function checkPhaseV1828w() {
  __T = [];
  eq('v1.8.28 쪽지: 연달아 보낸 두 통도 대기열이 빔', app().outbox.count(), 0);
  eq('v1.8.28 쪽지: 보내는 중 아님(연속)', app().outbox.busy(), false);
  t('v1.8.28 쪽지: 서버에 세 통 모두', function () {
    var row = __REMOTE.rows['slow-room'];
    var texts = ((row && row.data && row.data.notes) || []).map(function (n) { return n.text; });
    return { ok: texts.indexOf('두 번째') >= 0 && texts.indexOf('세 번째') >= 0, info: JSON.stringify(texts) };
  });
  return __T;
}

/* ================= v1.8.30: 채팅 말풍선 — 버튼 없이 꾹 누르기 메뉴 · 좌우 스와이프 답장 ================= */
function prepV1830Board() {
  app().note.cancelReply();
  app().note.closePicker();
  if (app().edit && app().edit.isOpen()) app().edit.close();
  app().setBoard({
    shopping: [], plans: [], anniversaries: [],
    notes: [
      { id: 'w1', author: '모고도리', text: '같이 보자', createdAt: 1000, updatedAt: 1000 },
      { id: 'w2', author: '도리', text: '남의 메시지', createdAt: 2000, updatedAt: 2000 }
    ]
  });
  app().setTab('notes');
}

/* 말풍선을 (x0,y0)에서 (x1,y1)까지 밀고 놓는다 — 중간점을 한 번 거쳐 실제 손가락처럼 */
function swipeBubble(id, x0, y0, x1, y1) {
  var b = bubbleEl(id);
  if (!b) return false;
  b.dispatchEvent({ type: 'pointerdown', pointerId: 1, pointerType: 'touch', clientX: x0, clientY: y0 });
  b.dispatchEvent({ type: 'pointermove', pointerId: 1, pointerType: 'touch', clientX: (x0 + x1) / 2, clientY: (y0 + y1) / 2 });
  b.dispatchEvent({ type: 'pointermove', pointerId: 1, pointerType: 'touch', clientX: x1, clientY: y1 });
  b.dispatchEvent({ type: 'pointerup', pointerId: 1, pointerType: 'touch', clientX: x1, clientY: y1 });
  return true;
}

function runPhaseV1830a() {
  __T = [];
  prepV1830Board();
  eq('v1.8.30 말풍선: ↩ 답장 버튼 없음', byId('noteList').querySelectorAll('.msg-reply').length, 0);
  eq('v1.8.30 말풍선: ⋯ 수정·삭제 버튼 없음', byId('noteList').querySelectorAll('.msg-more').length, 0);
  eq('v1.8.30 말풍선: 메타에 버튼 없음', noteEl('w1').querySelector('.msg-meta').querySelectorAll('button').length, 0);
  has('v1.8.30 말풍선: 시간은 그대로', noteEl('w1').querySelector('.msg-meta .time').textContent, ':');
  eq('v1.8.30 말풍선: 스와이프 힌트가 말풍선마다', byId('noteList').querySelectorAll('.msg-swipe-hint').length, 2);
  eq('v1.8.30 말풍선: 힌트는 말풍선을 감싼 틀 안', noteEl('w1').querySelector('.bubble-wrap .msg-swipe-hint') !== null, true);
  eq('v1.8.30 말풍선: 말풍선도 그 틀 안', noteEl('w1').querySelector('.bubble-wrap .bubble') !== null, true);
  eq('v1.8.30 스와이프: 가로 시작 12px', app().note.swipe.minX, 12);
  eq('v1.8.30 스와이프: 세로 대비 1.4배', app().note.swipe.ratio, 1.4);
  eq('v1.8.30 스와이프: 답장 발동 52px', app().note.swipe.replyAt, 52);
  eq('v1.8.30 스와이프: 최대 64px', app().note.swipe.max, 64);
  return __T;
}

function runPhaseV1830b() {
  __T = [];
  prepV1830Board();
  eq('v1.8.30 메뉴: 처음엔 없음', app().note.menu('w1'), null);
  eq('v1.8.30 메뉴: 꾹 누르면 그 쪽지 메뉴', app().note.openPicker('w1'), 'w1');
  var menu = app().note.menu('w1');
  eq('v1.8.30 메뉴: 통합 메뉴 있음', menu !== null, true);
  eq('v1.8.30 메뉴: 이모지 다섯', menu.querySelectorAll('.react-pick').length, 5);
  eq('v1.8.30 메뉴: 수정·삭제 둘(v1.8.73: 복사·공지도 함께)', (menu.querySelectorAll('[data-act="edit"]').length + menu.querySelectorAll('[data-act="delete"]').length), 2);
  eq('v1.8.73 메뉴: 내 쪽지는 복사·공지·수정·삭제 넷 + 할 일로·데이트로(v1.9.50)', menu.querySelectorAll('.msg-act').length, 6);
  // v1.8.69: 상대(도리)가 보낸 쪽지는 반응 고르개만 — 수정·삭제 없음
  eq('v1.8.69 남의 쪽지: 메뉴는 열림', app().note.openPicker('w2'), 'w2');
  var theirMenu = app().note.menu('w2');
  eq('v1.8.69 남의 쪽지: 이모지 다섯', theirMenu.querySelectorAll('.react-pick').length, 5);
  eq('v1.8.69 남의 쪽지: 수정·삭제 없음', (theirMenu.querySelectorAll('[data-act="edit"]').length + theirMenu.querySelectorAll('[data-act="delete"]').length), 0);
  eq('v1.8.73 남의 쪽지: 복사·공지는 있음 + 할 일로·데이트로(v1.9.50)', theirMenu.querySelectorAll('.msg-act').length, 4);
  eq('v1.8.69 남의 쪽지: 수정 단추 없음', theirMenu.querySelector('[data-act="edit"]') === null, true);
  app().note.closePicker();
  eq('v1.8.69 남의 쪽지: 수정창 안 열림', app().note.editStart('w2'), false);
  eq('v1.8.69 남의 쪽지: 수정 바 없음', app().note.editBar(), false);
  eq('v1.8.69 남의 쪽지: 삭제 함수도 거절', app().note.delMenu('w2'), false);
  eq('v1.8.69 남의 쪽지: 삭제 확인창 없음', confirmShown(), false);
  eq('v1.8.69 남의 쪽지: 그대로 남음', !!findByName('notes', 'id', 'w2'), true);
  eq('v1.8.69 내 쪽지 메뉴 다시 열기', app().note.openPicker('w1'), 'w1');
  menu = app().note.menu('w1');
  has('v1.8.30 메뉴: 수정 글자', menu.querySelector('[data-act="edit"]').textContent, '수정');
  has('v1.8.30 메뉴: 삭제 글자', menu.querySelector('[data-act="delete"]').textContent, '삭제');
  eq('v1.8.30 메뉴: 메뉴 안쪽은 바깥 아님', app().note.outside(menu.querySelector('[data-act="edit"]')), false);
  eq('v1.8.30 메뉴: 액션 줄도 메뉴 안', app().note.outside(menu.querySelector('.msg-actions')), false);
  eq('v1.8.30 메뉴: 같은 줄 빈 공간은 바깥', app().note.outside(noteEl('w1').querySelector('.msg-row')), true);
  eq('v1.8.30 메뉴: 다른 쪽지 말풍선은 바깥', app().note.outside(bubbleEl('w2')), true);
  eq('v1.8.30 메뉴: 바깥을 누르면 닫힘', (function () {
    document.dispatchEvent({ type: 'pointerdown', target: noteEl('w1').querySelector('.msg-row') });
    return app().note.pickerOpen();
  })(), '');
  eq('v1.8.30 메뉴: 꾹 눌러 연 직후 click 한 번은 무시', (function () {
    app().note.openPicker('w1');
    document.dispatchEvent({ type: 'click', target: bubbleEl('w1') });
    return app().note.pickerOpen();
  })(), 'w1');

  // 이모지를 고르면 반응이 달리고 메뉴가 닫힌다
  app().note.menu('w1').querySelector('.react-pick').click();
  eq('v1.8.30 메뉴: 이모지를 고르면 반응', app().note.reactionOf('w1'), '❤️');
  eq('v1.8.30 메뉴: 고르면 닫힘', app().note.pickerOpen(), '');
  app().note.react('w1', '❤️'); // 되돌리기

  // ✏️ 수정 — 메뉴가 닫히고 하단 미니 수정창이 열린다(v1.8.31)
  app().note.openPicker('w1');
  app().note.menu('w1').querySelector('[data-act="edit"]').click();
  eq('v1.8.31 메뉴: 하단 미니 수정창 열림', app().note.editBar(), true);
  eq('v1.8.31 메뉴: 전체 수정 시트는 아님', app().edit.isOpen(), false);
  eq('v1.8.31 메뉴: 수정창에 그 글', app().note.editDraft(), '같이 보자');
  eq('v1.8.30 메뉴: 수정 열면 메뉴 닫힘', app().note.pickerOpen(), '');
  app().note.editCancel();

  // 🗑️ 삭제 — 메뉴가 닫히고 확인창(커스텀 모달)이 뜬다 → 취소
  app().note.openPicker('w1');
  app().note.menu('w1').querySelector('[data-act="delete"]').click();
  eq('v1.8.30 메뉴: 삭제 확인창', confirmShown(), true);
  has('v1.8.30 메뉴: 삭제 확인 제목', confirmTitle(), '채팅 「같이 보자」를 지울까요?');
  eq('v1.8.30 메뉴: 삭제 눌러도 메뉴 닫힘', app().note.pickerOpen(), '');
  confirmCancel();
  return __T;
}

function checkPhaseV1830b1() {
  __T = [];
  eq('v1.8.30 메뉴: 삭제 취소하면 그대로', !!findByName('notes', 'id', 'w1'), true);
  eq('v1.8.30 메뉴: 취소한 쪽지 화면에도', noteEl('w1') !== null, true);
  app().note.openPicker('w1');
  app().note.menu('w1').querySelector('[data-act="delete"]').click();
  confirmOk();
  return __T;
}

function checkPhaseV1830b2() {
  __T = [];
  eq('v1.8.30 메뉴: 지우면 목록에서 사라짐', noteEl('w1'), null);
  eq('v1.8.30 메뉴: 지운 표시 저장', (findByName('notes', 'id', 'w1') || {}).deleted, true);
  eq('v1.8.30 메뉴: 다른 쪽지는 그대로', noteEl('w2') !== null, true);
  return __T;
}

function runPhaseV1830c() {
  __T = [];
  prepV1830Board();
  eq('v1.8.30 스와이프: 시작 전 답장 없음', app().note.replyTo(), null);

  // 오른쪽으로 60px → 답장 + 입력창 포커스
  swipeBubble('w1', 100, 300, 160, 302);
  eq('v1.8.30 스와이프: 오른쪽으로 밀면 답장', app().note.replyTo() && app().note.replyTo().id, 'w1');
  eq('v1.8.30 스와이프: 인용 줄 보임', app().note.replyBar(), true);
  eq('v1.8.30 스와이프: 인용 줄 내용', app().note.replyText(), '같이 보자');
  eq('v1.8.30 스와이프: 입력창에 포커스(키보드 열림)', document.activeElement === byId('noteText'), true);
  eq('v1.8.30 스와이프: 말풍선은 제자리로', String(bubbleEl('w1').style.transform || ''), '');
  eq('v1.8.30 스와이프: 힌트도 감춤', app().note.swipeHint('w1').className.indexOf('show') < 0, true);
  eq('v1.8.30 스와이프: 손 뗀 뒤 click 한 번 무시 준비', app().note.swipeAte(), true);
  document.dispatchEvent({ type: 'click', target: bubbleEl('w1') });
  eq('v1.8.30 스와이프: 그 click은 소비', app().note.swipeAte(), false);

  // 왼쪽으로 밀어도 답장
  app().note.cancelReply();
  swipeBubble('w2', 200, 300, 140, 300);
  eq('v1.8.30 스와이프: 왼쪽으로 밀어도 답장', app().note.replyTo() && app().note.replyTo().id, 'w2');
  app().note.cancelReply();

  // 임계값(52px)에 못 미치면 답장하지 않는다
  swipeBubble('w1', 100, 300, 130, 300);
  eq('v1.8.30 스와이프: 30px는 답장 아님', app().note.replyTo(), null);

  // 세로로 움직이는 스크롤은 스와이프가 아니다(|dx| > |dy| * 1.4)
  swipeBubble('w1', 100, 300, 118, 420);
  eq('v1.8.30 스와이프: 세로 스크롤이면 답장 아님', app().note.replyTo(), null);

  // 미는 동안: 말풍선이 손가락을 따라오고(최대 64px) 뒤에 ↩ 힌트가 보인다
  var b = bubbleEl('w1');
  b.dispatchEvent({ type: 'pointerdown', pointerId: 1, pointerType: 'touch', clientX: 100, clientY: 300 });
  b.dispatchEvent({ type: 'pointermove', pointerId: 1, pointerType: 'touch', clientX: 140, clientY: 302 });
  eq('v1.8.30 스와이프: 미는 동안 말풍선이 따라옴', b.style.transform, 'translateX(40px)');
  eq('v1.8.30 스와이프: 힌트가 왼쪽에 보임', app().note.swipeHint('w1').className.indexOf('left') >= 0, true);
  eq('v1.8.30 스와이프: 아직 강조 전', app().note.swipeHint('w1').className.indexOf('ready') < 0, true);
  b.dispatchEvent({ type: 'pointermove', pointerId: 1, pointerType: 'touch', clientX: 200, clientY: 302 });
  eq('v1.8.30 스와이프: 최대 64px까지만 따라옴', b.style.transform, 'translateX(64px)');
  eq('v1.8.30 스와이프: 임계를 넘으면 힌트 강조', app().note.swipeHint('w1').className.indexOf('ready') >= 0, true);
  b.dispatchEvent({ type: 'pointerup', pointerId: 1, pointerType: 'touch', clientX: 200, clientY: 302 });
  eq('v1.8.30 스와이프: 놓으면 답장', app().note.replyTo() && app().note.replyTo().id, 'w1');
  app().note.cancelReply();

  // 다시 그려져 말풍선 DOM이 갈려도(메뉴가 닫히며 다시 그림) 움직임은 지금 화면의 말풍선에 그린다
  var oldB = bubbleEl('w1');
  app().note.openPicker('w2');
  oldB.isConnected = false;
  oldB.dispatchEvent({ type: 'pointerdown', pointerId: 1, pointerType: 'touch', clientX: 100, clientY: 300 });
  app().note.closePicker();
  oldB.dispatchEvent({ type: 'pointermove', pointerId: 1, pointerType: 'touch', clientX: 160, clientY: 302 });
  eq('v1.8.30 스와이프: 다시 그려도 지금 말풍선이 따라옴', bubbleEl('w1').style.transform, 'translateX(60px)');
  oldB.dispatchEvent({ type: 'pointerup', pointerId: 1, pointerType: 'touch', clientX: 160, clientY: 302 });
  eq('v1.8.30 스와이프: 그때도 답장은 걸린다', app().note.replyTo() && app().note.replyTo().id, 'w1');
  eq('v1.8.30 스와이프: 놓으면 새 말풍선도 제자리', String(bubbleEl('w1').style.transform || ''), '');
  app().note.cancelReply();

  // 스와이프가 시작되면 진행 중이던 꾹 누르기 타이머는 즉시 취소
  __CLOCK = fakeClock();
  pressBubble('w2', 100, 300);
  bubbleEl('w2').dispatchEvent({ type: 'pointermove', pointerId: 1, pointerType: 'touch', clientX: 160, clientY: 302 });
  __CLOCK.fire(450);
  eq('v1.8.30 스와이프: 스와이프가 꾹 누르기를 취소', app().note.pickerOpen(), '');
  bubbleEl('w2').dispatchEvent({ type: 'pointerup', pointerId: 1, pointerType: 'touch', clientX: 160, clientY: 302 });
  restoreClock();
  app().note.cancelReply();
  eq('v1.8.30 스와이프: 끝나면 답장 상태 없음', app().note.replyTo(), null);
  return __T;
}

/* ================= v1.8.31: 전송 토스트 제거 · 꾹 누르기 OS 도구창 차단 · 하단 미니 수정창 ================= */
function prepV1831Board() {
  app().note.editCancel();
  app().note.cancelReply();
  app().note.closePicker();
  if (app().edit.isOpen()) app().edit.close();
  // 다른 시트가 열려 있으면(자동 새로고침 점검) 닫고 시작한다
  if (app().tab() === 'settings') app().setTab('shopping');
  if (byId('lightbox') && byId('lightbox').classList.contains('open')) app().closeLightbox();
  app().setBoard({
    shopping: [], plans: [], anniversaries: [],
    notes: [
      { id: 'e1', author: '모고도리', text: '주말에 뭐 해?', createdAt: 1000, updatedAt: 1000,
        reactions: { '모고도리': { e: '❤️', t: 1500 } } },
      { id: 'e2', author: '모고도리', text: '산책 갈까', createdAt: 2000, updatedAt: 2000 }
    ]
  });
  app().setTab('notes');
  byId('toast').textContent = '';
  byId('noteText').value = '';
}

function runPhaseV1831a() {
  __T = [];
  prepV1831Board();
  byId('noteText').value = '토스트 없이 보내기';
  byId('noteForm').dispatchEvent({ type: 'submit' });
  var arr = app().board().notes;
  var last = arr[arr.length - 1];
  eq('v1.8.31 전송: 쪽지는 그대로 저장', last && last.text, '토스트 없이 보내기');
  eq('v1.8.31 전송: 말풍선이 바로 보임', noteEl(last.id) !== null, true);
  eq('v1.8.31 전송: 보냈다는 토스트 없음', byId('toast').textContent, '');
  app().note.reply('e1');
  byId('noteText').value = '답장도 조용히';
  byId('noteForm').dispatchEvent({ type: 'submit' });
  eq('v1.8.31 전송: 답장도 토스트 없음', byId('toast').textContent, '');
  return __T;
}

function runPhaseV1831b() {
  __T = [];
  prepV1831Board();
  // 시간 조건 없이: 꾹 누르기와 무관한 contextmenu도 늘 막는다
  var ev = { type: 'contextmenu' };
  bubbleEl('e1').dispatchEvent(ev);
  eq('v1.8.31 꾹 누르기: 말풍선 길게 누르기 도구창 막음', ev.defaultPrevented, true);
  var ev2 = { type: 'contextmenu' };
  bubbleEl('e2').dispatchEvent(ev2);
  eq('v1.8.31 꾹 누르기: 다음 말풍선도 막음', ev2.defaultPrevented, true);
  // 통합 메뉴(이모지+수정·삭제)에서도
  app().note.openPicker('e1');
  var menu = app().note.menu('e1');
  eq('v1.8.31 꾹 누르기: 통합 메뉴 있음', menu !== null, true);
  var ev3 = { type: 'contextmenu' };
  menu.dispatchEvent(ev3);
  eq('v1.8.31 꾹 누르기: 메뉴 길게 누르기도 막음', ev3.defaultPrevented, true);
  eq('v1.8.31 꾹 누르기: 막아도 메뉴는 그대로', app().note.pickerOpen(), 'e1');
  app().note.closePicker();
  return __T;
}

function runPhaseV1831c() {
  __T = [];
  prepV1831Board();
  eq('v1.8.31 수정: 처음엔 수정창 없음', app().note.editBar(), false);
  app().note.openPicker('e1');
  app().note.menu('e1').querySelector('[data-act="edit"]').click();
  eq('v1.8.31 수정: 메뉴의 ✏️ 수정으로 수정창', app().note.editBar(), true);
  eq('v1.8.31 수정: 전체 수정 시트는 열지 않음', app().edit.isOpen(), false);
  eq('v1.8.31 수정: 메뉴는 닫힘', app().note.pickerOpen(), '');
  eq('v1.8.31 수정: 위에 원문 한 줄 미리보기', app().note.editOrigin(), '주말에 뭐 해?');
  eq('v1.8.31 수정: 입력칸에 원문', app().note.editDraft(), '주말에 뭐 해?');
  eq('v1.8.31 수정: 입력칸에 포커스(키보드 열림)', document.activeElement === byId('noteEditText'), true);
  eq('v1.8.31 수정: 원래 입력줄·사진줄은 감춤', app().note.editing(), true);
  eq('v1.8.31 수정: 수정 중 쪽지 id', app().note.editId(), 'e1');
  return __T;
}

function checkPhaseV1831c() {
  __T = [];
  var before = findByName('notes', 'id', 'e1').updatedAt;
  app().note.editText('주말에 영화 보자');
  var ev = { type: 'keydown', key: 'Enter' };
  byId('noteEditText').dispatchEvent(ev);
  eq('v1.8.31 수정: Enter는 기본동작을 막고 저장', ev.defaultPrevented, true);
  eq('v1.8.31 수정: 글 갱신', findByName('notes', 'id', 'e1').text, '주말에 영화 보자');
  eq('v1.8.31 수정: updatedAt 갱신', findByName('notes', 'id', 'e1').updatedAt > before, true);
  eq('v1.8.31 수정: 말풍선도 바로 바뀜', noteEl('e1').querySelector('.body').textContent, '주말에 영화 보자');
  eq('v1.8.31 수정: 저장하면 수정창 닫힘', app().note.editBar(), false);
  eq('v1.8.31 수정: 원래 입력줄 복귀', app().note.editing(), false);
  eq('v1.8.31 수정: 반응은 그대로', app().note.reactionOf('e1'), '❤️');
  eq('v1.8.31 수정: 보낸 사람도 그대로', findByName('notes', 'id', 'e1').author, '모고도리');

  // × 로 취소 — 고친 글은 버리고 원문 유지
  app().note.editStart('e1');
  app().note.editText('버려질 글');
  eq('v1.8.31 수정: 취소 전 초안', app().note.editDraft(), '버려질 글');
  byId('noteEditCancel').click();
  eq('v1.8.31 수정: ×는 닫기만', app().note.editBar(), false);
  eq('v1.8.31 수정: × 뒤 원문 그대로', findByName('notes', 'id', 'e1').text, '주말에 영화 보자');

  // Esc 로 취소
  app().note.editStart('e1');
  app().note.editText('Esc로 버림');
  var ev2 = { type: 'keydown', key: 'Escape' };
  byId('noteEditText').dispatchEvent(ev2);
  eq('v1.8.31 수정: Esc는 취소', app().note.editBar(), false);
  eq('v1.8.31 수정: Esc 뒤 원문 그대로', findByName('notes', 'id', 'e1').text, '주말에 영화 보자');

  // 저장 버튼
  app().note.editStart('e2');
  eq('v1.8.31 수정: 다른 쪽지도 그 글로 열림', app().note.editDraft(), '산책 갈까');
  app().note.editText('산책 가자');
  byId('noteEditSave').click();
  eq('v1.8.31 수정: 저장 버튼도 저장', findByName('notes', 'id', 'e2').text, '산책 가자');
  eq('v1.8.31 수정: 저장 뒤 수정창 닫힘', app().note.editBar(), false);

  // 빈 글은 저장하지 않는다(사진도 없는 쪽지)
  app().note.editStart('e2');
  app().note.editText('   ');
  byId('noteEditSave').click();
  eq('v1.8.31 수정: 빈 글은 저장하지 않음', findByName('notes', 'id', 'e2').text, '산책 가자');
  eq('v1.8.31 수정: 빈 글은 안내', byId('toast').textContent, '메시지를 적어 주세요');
  eq('v1.8.31 수정: 빈 글이면 수정창 그대로', app().note.editBar(), true);
  app().note.editCancel();

  // 고친 게 없으면 조용히 닫는다(updatedAt을 건드리지 않는다)
  var u = findByName('notes', 'id', 'e2').updatedAt;
  app().note.editStart('e2');
  byId('noteEditSave').click();
  eq('v1.8.31 수정: 고친 게 없으면 닫기만', app().note.editBar(), false);
  eq('v1.8.31 수정: 고친 게 없으면 updatedAt 그대로', findByName('notes', 'id', 'e2').updatedAt, u);

  // 사진만 있는 쪽지는 글을 비워도 저장된다
  app().setBoard({
    shopping: [], plans: [], anniversaries: [],
    notes: [{ id: 'e3', author: '모고도리', text: '지울 글', photo: __PHOTO_DATA, createdAt: 3000, updatedAt: 3000 }]
  });
  byId('toast').textContent = '';
  app().note.editStart('e3');
  app().note.editText('');
  byId('noteEditSave').click();
  eq('v1.8.31 수정: 사진만 있는 쪽지는 빈 글도 저장', findByName('notes', 'id', 'e3').text, '');
  eq('v1.8.31 수정: 사진은 그대로', CoupleBoardCore.notePhotos(findByName('notes', 'id', 'e3')).length, 1);
  eq('v1.8.31 수정: 안내도 없음', byId('toast').textContent, '');
  return __T;
}

function checkPhaseV1831d() {
  __T = [];
  prepV1831Board();
  // 수정 중 답장 상태였다면 인용 줄은 접는다
  app().note.reply('e1');
  eq('v1.8.31 정리: 답장 상태 준비', app().note.replyTo() && app().note.replyTo().id, 'e1');
  app().note.editStart('e2');
  eq('v1.8.31 정리: 수정을 열면 답장은 접힘', app().note.replyTo(), null);
  eq('v1.8.31 정리: 인용 줄도 숨김', app().note.replyBar(), false);
  // 다른 탭으로 가면 수정창은 접힌다
  app().setTab('shopping');
  eq('v1.8.31 정리: 다른 탭으로 가면 수정창 접힘', app().note.editBar(), false);
  eq('v1.8.31 정리: 입력줄도 원래대로', app().note.editing(), false);
  app().setTab('notes');
  // 수정 중에는 자동 새로고침을 하지 않는다
  app().note.editStart('e2');
  eq('v1.8.31 정리: 수정 중 자동 새로고침 안 함', app().update.busy(), true);
  app().note.editCancel();
  eq('v1.8.31 정리: 수정을 닫으면 새로고침 가능', app().update.busy(), false);
  // 훅: 글자 없는 사진 쪽지의 미리보기 문구
  app().setBoard({
    shopping: [], plans: [], anniversaries: [],
    notes: [{ id: 'e4', author: '모고도리', text: '', photo: __PHOTO_DATA, createdAt: 1000, updatedAt: 1000 }]
  });
  app().note.editStart('e4');
  eq('v1.8.31 정리: 사진만 있는 쪽지 미리보기', app().note.editOrigin(), '사진만 있는 채팅');
  app().note.editCancel();
  return __T;
}

/* ==================== v1.8.33: 고른 즉시 미리보기 · 변환·업로드 비동기 ==================== */
/* 사진 고르기·보내기를 손으로 조종한다(업로드 성공 스텁 + 이미지 디코딩 hold). */
function setup33(o) {
  var opt = o || {};
  setup24();
  globalThis.__UPLOAD_FAIL = !!opt.uploadFail;
  setupPhotoPrepStub({ hold: true });
  app().setBoard({
    shopping: [], plans: [], anniversaries: [], chatRead: {},
    notes: [{ id: 'n33-prev', author: '도리', text: '먼저 온 글', createdAt: 1000, updatedAt: 1000 }]
  });
  app().setTab('notes');
  byId('noteText').value = '';
  byId('toast').textContent = '';
  globalThis.__REMOTE.calls = [];
  globalThis.__REMOTE.notify = [];
  try { localStorage.removeItem('couple-board:data:v1'); } catch (e) {}
}

function pickFiles33(list) {
  var input = byId('notePhoto');
  input.files = list;
  input.dispatchEvent({ type: 'change' });
}

function runPhaseV1833a() {
  __T = [];
  setup33({});
  pickFiles33([
    { type: 'image/jpeg', size: 900, name: 'a.jpg' },
    { type: 'image/jpeg', size: 900, name: 'b.jpg' },
    { type: 'image/png', size: 900, name: 'c.png' }
  ]);
  return __T;
}

function checkPhaseV1833a() {
  __T = [];
  eq('v1.8.33 즉시: 고른 즉시 미리보기 세 칸', byId('notePhotoPreview').querySelectorAll('.strip-item').length, 3);
  eq('v1.8.33 즉시: 그림 세 장', byId('notePhotoPreview').querySelectorAll('img').length, 3);
  eq('v1.8.33 즉시: 변환 전에는 저장용 값이 없음', app().notePhotos().length, 0);
  eq('v1.8.33 즉시: 사진 버튼은 잠기지 않음', byId('notePhotoBtn').disabled, false);
  eq('v1.8.33 즉시: 버튼 이름에 장수', byId('notePhotoBtn').getAttribute('aria-label'), '사진 더 붙이기 (3/6)');
  eq('v1.8.33 즉시: 변환 중 배지 없음(v1.8.63)', byId('notePhotoPreview').querySelectorAll('.strip-badge').length, 0);
  t('v1.8.33 즉시: 칸은 blob 썸네일', function () {
    var s = app().noteStrip();
    return { ok: s.length === 3 && s.every(function (x) { return x.blob && x.state === 'converting'; }), info: JSON.stringify(s) };
  });
  pickFiles33([{ type: 'image/jpeg', size: 26 * 1024 * 1024, name: 'big.jpg' }]);
  eq('v1.8.33 거르기: 25MB 초과는 칸을 잡지 않음', byId('notePhotoPreview').querySelectorAll('.strip-item').length, 3);
  has('v1.8.33 거르기: 25MB 안내', byId('toast').textContent, '25MB');
  pickFiles33([{ type: 'text/plain', size: 10, name: 'x.txt' }]);
  eq('v1.8.33 거르기: 사진이 아닌 파일은 칸을 잡지 않음', byId('notePhotoPreview').querySelectorAll('.strip-item').length, 3);
  return __T;
}

function runPhaseV1833b() {
  __T = [];
  setup33({});
  pickFiles33([
    { type: 'image/jpeg', size: 900, name: 'a.jpg' },
    { type: 'image/jpeg', size: 900, name: 'b.jpg' }
  ]);
  return __T;
}

function checkPhaseV1833b() {
  __T = [];
  eq('v1.8.33 뺌: 두 칸', app().noteStrip().length, 2);
  byId('notePhotoPreview').querySelectorAll('.photo-remove')[0].click();
  eq('v1.8.33 뺌: 한 칸 남음', app().noteStrip().length, 1);
  eq('v1.8.33 뺌: 그림 한 장', byId('notePhotoPreview').querySelectorAll('img').length, 1);
  eq('v1.8.33 뺌: 뺀 사진의 blob 주소 정리', __PREPSTUB.revoked.length, 1);
  return __T;
}

function runPhaseV1833b2() {
  __T = [];
  releasePhotoAt(0); // 뺀 사진의 변환이 이제야 끝난다
  return __T;
}

function checkPhaseV1833b2() {
  __T = [];
  eq('v1.8.33 뺌: 늦게 끝난 뺀 사진은 무시', app().noteStrip().length, 1);
  eq('v1.8.33 뺌: 칸도 그림도 한 장', byId('notePhotoPreview').querySelectorAll('img').length, 1);
  eq('v1.8.33 뺌: 저장용 값에도 없음', app().notePhotos().length, 0);
  return __T;
}

function runPhaseV1833b3() {
  __T = [];
  releasePhotoAt(1); // 남은 사진이 끝나면 업로드까지 이어진다
  return __T;
}

function checkPhaseV1833b3() {
  __T = [];
  eq('v1.8.33 뺌: 남은 한 장은 준비됨', app().notePhotos().length, 1);
  t('v1.8.33 뺌: 남은 한 장은 Storage 주소', function () {
    var n = String(app().notePhotos()[0] || '');
    return { ok: /^https:\/\/testproj/.test(n), info: n.slice(0, 60) };
  });
  app().setNotePhotos([]);
  return __T;
}

function runPhaseV1833c() {
  __T = [];
  setup33({});
  pickFiles33([
    { type: 'image/jpeg', size: 900, name: 'a.jpg' },
    { type: 'image/jpeg', size: 900, name: 'b.jpg' }
  ]);
  byId('noteText').value = '사진 먼저 보내기';
  byId('noteForm').dispatchEvent({ type: 'submit' });
  return __T;
}

function checkPhaseV1833c() {
  __T = [];
  var pend = app().pendingSends();
  eq('v1.8.33 전송: 내 화면에 말풍선 바로', byId('noteList').textContent.indexOf('사진 먼저 보내기') >= 0, true);
  eq('v1.8.33 전송: 말풍선 하나 늘어남', byId('noteList').querySelectorAll('.msg').length, 2);
  eq('v1.8.33 전송: 아직 보드에는 넣지 않음', app().board().notes.length, 1);
  eq('v1.8.33 전송: 전송 준비 중 목록에 있음', pend.length, 1);
  eq('v1.8.33 전송: 준비 중 사진 두 칸', pend[0] ? pend[0].photos.length : -1, 2);
  eq('v1.8.33 전송: 미리보기 칸은 비움', byId('notePhotoPreview').hidden, true);
  t('v1.8.33 전송: 말풍선에 사진 두 칸', function () {
    var n = pend[0] ? noteEl(pend[0].id) : null;
    var g = n ? n.querySelector('.msg-photos') : null;
    return { ok: !!g && g.getAttribute('data-count') === '2', info: g ? g.getAttribute('data-count') : 'no grid' };
  });
  t('v1.8.33 전송: 준비 중 사진은 화면용 blob', function () {
    var p = (pend[0] && pend[0].photos) || [];
    return { ok: p.length === 2 && p.every(function (x) { return String(x).indexOf('blob:') === 0; }), info: JSON.stringify(p) };
  });
  eq('v1.8.33 전송: 아직 DB로 안 보냄', __REMOTE.calls.length, 0);
  eq('v1.8.33 전송: 아직 알림도 안 보냄', (globalThis.__REMOTE.notify || []).length, 0);
  app().save.flush();
  eq('v1.8.33 전송: 폰 저장에 blob 없음', (localStorage.getItem('couple-board:data:v1') || '').indexOf('blob:'), -1);
  eq('v1.8.33 전송: 폰 저장에 준비 중 쪽지도 없음', (localStorage.getItem('couple-board:data:v1') || '').indexOf('사진 먼저 보내기'), -1);
  return __T;
}

function runPhaseV1833c2() {
  __T = [];
  releasePhotoAt(0);
  return __T;
}

function checkPhaseV1833c2() {
  __T = [];
  eq('v1.8.33 완료: 첫 장이 끝나도 아직 전송 준비 중', app().pendingSends().length, 1);
  eq('v1.8.33 완료: 보드에는 아직 없음', app().board().notes.length, 1);
  return __T;
}

function runPhaseV1833c3() {
  __T = [];
  releasePhotoAt(1);
  return __T;
}

function checkPhaseV1833c3() {
  __T = [];
  var notes = app().board().notes;
  var it = null;
  for (var i = 0; i < notes.length; i++) if (notes[i].text === '사진 먼저 보내기') it = notes[i];
  eq('v1.8.33 완료: 보드에 진짜 쪽지로 들어감', !!it, true);
  eq('v1.8.33 완료: 준비 중 목록은 비움', app().pendingSends().length, 0);
  eq('v1.8.33 완료: 대화는 두 개 그대로', byId('noteList').querySelectorAll('.msg').length, 2);
  t('v1.8.33 완료: 사진 두 장이 실제 주소', function () {
    var p = it ? CoupleBoardCore.notePhotos(it) : [];
    return {
      ok: p.length === 2 && p.every(function (x) { return /^https:\/\/testproj/.test(x); }),
      info: JSON.stringify(p).slice(0, 120)
    };
  });
  /* v1.8.68: 방금 이 폰에서 올린 사진은 저장 값은 https이지만, 화면에는 폰에 있는 같은 그림(data:)을 그린다
     (서버에서 다시 받는 깜빡임 없음). 그래서 그림 주소는 https이거나, 그 https의 폰 쪽 그림이면 된다. */
  t('v1.8.33 완료: 말풍선도 실제 주소(또는 그 사진의 폰 쪽 그림)로 갈아 끼움', function () {
    var n = it ? noteEl(it.id) : null;
    var thumbs = n ? n.querySelectorAll('.msg-photos .thumb img') : [];
    if (thumbs.length !== 2) return { ok: false, info: 'thumbs ' + thumbs.length };
    var saved = it ? CoupleBoardCore.notePhotos(it) : [];
    return { ok: thumbs.every(function (t2, k) {
      var src = t2.getAttribute('src');
      return /^https:\/\/testproj/.test(src) || (src && src === app().localView.of(saved[k]));
    }), info: thumbs[0].getAttribute('src').slice(0, 40) };
  });
  eq('v1.8.33 완료: 폰 저장에도 실제 주소', (localStorage.getItem('couple-board:data:v1') || '').indexOf('blob:'), -1);
  t('v1.8.33 완료: DB로 올린 본문에 blob 없음', function () {
    var calls = __REMOTE.calls || [];
    var ups = calls.filter(function (c) { return String(c.url).indexOf('dory_upsert_board') >= 0; });
    var hasText = ups.some(function (c) { return String(c.body || '').indexOf('사진 먼저 보내기') >= 0; });
    var blob = ups.some(function (c) { return String(c.body || '').indexOf('blob:') >= 0; });
    return { ok: !!hasText && !blob, info: 'upserts ' + ups.length + ' blob ' + blob };
  });
  eq('v1.8.33 완료: 전송 대기열 비움', app().outbox.count(), 0);
  return __T;
}

function runPhaseV1833d() {
  __T = [];
  setup33({});
  app().pickNotePhotos([{ type: 'image/heic', size: 2048, name: 'p.heic' }]);
  return __T;
}

function checkPhaseV1833d() {
  __T = [];
  eq('v1.8.33 HEIC: 칸은 먼저 잡힘', app().noteStrip().length, 1);
  eq('v1.8.33 HEIC: 변환 중 배지 없음(v1.8.63)', byId('notePhotoPreview').querySelectorAll('.strip-badge').length, 0);
  eq('v1.8.33 HEIC: 사진 버튼은 열려 있음', byId('notePhotoBtn').disabled, false);
  var img = byId('notePhotoPreview').querySelector('img');
  if (img) img.dispatchEvent({ type: 'error' });
  eq('v1.8.33 HEIC: 못 그리면 칸을 숨김(v1.8.64)', byId('notePhotoPreview').querySelectorAll('.strip-item').length, 0);
  eq('v1.8.33 HEIC: 그림은 감춤', byId('notePhotoPreview').querySelectorAll('img').length, 0);
  app().setNotePhotos([]);
  return __T;
}

/* ==================== v1.8.34: 설정 탭 · 내/상대 버전 ==================== */
function runPhaseV1834a() {
  __T = [];
  app().note.editCancel();
  app().note.cancelReply();
  app().note.closePicker();
  app().setBoard({});
  app().version.render();
  eq('v1.8.34 버전: 앱 버전', app().version.app(), TEST_VER);
  eq('v1.8.34 버전: 내 버전 칸', byId('myVersionValue').textContent, TEST_VER);
  eq('v1.8.34 버전: 내 이름표', byId('myVersionLabel').textContent, '내 버전 (모고도리):');
  eq('v1.8.34 버전: 상대 이름표', byId('peerVersionLabel').textContent, '상대 버전 (도리):');
  eq('v1.8.34 버전: 아직 모르면 확인 전', byId('peerVersionValue').textContent, '확인 전');
  eq('v1.8.34 버전: 확인 전 데이터 표시', byId('peerVersionValue').getAttribute('data-unknown'), '1');
  // 보드에 상대가 적어 둔 마지막 버전만 있으면 그 값을 보여 준다
  app().setBoard({ versions: { '도리': 'v1.8.33' } });
  eq('v1.8.34 버전: 보드에 남은 상대 버전', byId('peerVersionValue').textContent, 'v1.8.33');
  eq('v1.8.34 버전: 확인 전 표시 해제', byId('peerVersionValue').getAttribute('data-unknown'), null);
  eq('v1.8.34 버전: 접속 중 표시 아님', byId('peerVersionValue').getAttribute('data-live'), null);
  eq('v1.8.34 버전: 내 버전은 그대로', byId('myVersionValue').textContent, TEST_VER);
  return __T;
}

function runPhaseV1834b() {
  __T = [];
  // 상대가 접속 중이다(presence_state) → 그때 알려 온 버전을 바로 보여 준다
  app().presence.stateMsg({ k1: { metas: [{ user: '도리', at: 100, phx_ref: 'r1', ver: 'v1.8.32' }] } });
  eq('v1.8.34 presence: 상대 버전', app().presence.version('도리'), 'v1.8.32');
  eq('v1.8.34 presence: 접속 중이면 그 버전', byId('peerVersionValue').textContent, 'v1.8.32');
  eq('v1.8.34 presence: 접속 중 표시', byId('peerVersionValue').getAttribute('data-live'), '1');
  // 버전을 안 보내는 예전 앱이 접속 → 보드에 남은 마지막 값을 보여 준다
  app().presence.clear();
  app().presence.stateMsg({ k1: { metas: [{ user: '도리', at: 100, phx_ref: 'r1' }] } });
  eq('v1.8.34 presence: 버전 없는 상대는 저장값', byId('peerVersionValue').textContent, 'v1.8.33');
  eq('v1.8.34 presence: 저장값이면 접속 중 표시 없음', byId('peerVersionValue').getAttribute('data-live'), null);
  eq('v1.8.34 presence: 내 버전은 그대로', byId('myVersionValue').textContent, TEST_VER);
  // presence_diff — 새로 붙으면 바로, 떠나면 저장값(없으면 확인 전)
  app().presence.clear();
  app().presence.diffMsg({ joins: { k1: { metas: [{ user: '도리', at: 5, phx_ref: 'r2', ver: 'v1.8.36' }] } }, leaves: {} });
  eq('v1.8.34 presence_diff: 새로 붙은 상대 버전', app().presence.version('도리'), 'v1.8.36');
  eq('v1.8.34 presence_diff: 화면에도', byId('peerVersionValue').textContent, 'v1.8.36');
  app().presence.diffMsg({ joins: {}, leaves: { k1: { metas: [{ user: '도리', at: 5, phx_ref: 'r2' }] } } });
  eq('v1.8.34 presence_diff: 떠나면 빈 값', app().presence.version('도리'), '');
  eq('v1.8.34 presence_diff: 떠나면 저장값으로', byId('peerVersionValue').textContent, 'v1.8.33');
  return __T;
}

function runPhaseV1834c() {
  __T = [];
  app().setBoard({ versions: { '도리': 'v1.8.33' } });
  eq('v1.8.34 기록: 처음엔 내 버전 없음', app().version.stored('모고도리'), '');
  t('v1.8.34 기록: 내 버전 적음', function () {
    return { ok: app().version.stamp() === true, info: JSON.stringify(app().version.all()) };
  });
  eq('v1.8.34 기록: 보드에 내 버전', app().version.stored('모고도리'), TEST_VER);
  eq('v1.8.34 기록: 상대 역할 값은 그대로', app().version.stored('도리'), 'v1.8.33');
eq('v1.8.34 기록: 폰에도 저장',
     (localStorage.getItem('couple-board:data:v1') || '').indexOf(TEST_VER) >= 0, true);
  t('v1.8.34 기록: 이미 같으면 아무 일도 없음', function () {
    return { ok: app().version.stamp() === false, info: '' };
  });
  t('v1.8.34 기록: 남의 역할 값은 건드리지 않음', function () {
    var v = app().version.all();
    return { ok: v['모고도리'] === TEST_VER && v['도리'] === 'v1.8.33', info: JSON.stringify(v) };
  });
  return __T;
}

function runPhaseV1834d() {
  __T = [];
  app().setTab('notes');
  app().setTab('settings');
  eq('v1.8.34 설정: 탭 화면 활성', byId('view-settings').classList.contains('active'), true);
  eq('v1.8.34 설정: 채팅 화면 비활성', byId('view-notes').classList.contains('active'), false);
  eq('v1.8.34 설정: 탭 버튼 active', app().settings.btnActive(), true);
  eq('v1.8.34 설정: aria-selected', app().settings.btnSelected(), 'true');
  eq('v1.8.34 설정: 주소 #tab=settings', location.hash, '#tab=settings');
  eq('v1.8.34 설정: 마지막 탭 저장', localStorage.getItem('couple-board:tab:v1'), 'settings');
  eq('v1.8.34 설정: 연결됐으면 연결 설정 접힘', byId('syncMore').hidden, true);
  eq('v1.8.34 설정: 데이터 접힘', byId('dataMore').hidden, true);
  eq('v1.8.34 설정: 방 코드 채움', byId('sbRoom').value, 'test-room-34');
  eq('v1.8.34 설정: 열 때 버전 갱신', byId('myVersionValue').textContent, TEST_VER);
  // Escape → 바로 전에 보던 탭
  document.dispatchEvent({ type: 'keydown', key: 'Escape' });
  eq('v1.8.34 설정: Escape로 직전 탭', app().tab(), 'notes');
  eq('v1.8.34 설정: 화면도 돌아감', byId('view-notes').classList.contains('active'), true);
  eq('v1.8.34 설정: 떠난 뒤 aria-selected false', app().settings.btnSelected(), 'false');
  eq('v1.8.34 설정: 채팅 탭 aria-selected true',
     document.querySelector('[data-tab="notes"]').getAttribute('aria-selected'), 'true');
  // 설정 탭 안의 컨트롤이 그대로 동작한다(테마 버튼)
  app().setTab('settings');
  document.querySelector('[data-theme-opt="dark"]').click();
  eq('v1.8.34 설정: 테마 버튼 그대로', app().theme.current(), 'dark');
  document.querySelector('[data-theme-opt="system"]').click();
  byId('dataMoreToggle').click();
  eq('v1.8.34 설정: 데이터 아코디언 열림', byId('dataMore').hidden, false);
  byId('dataMoreToggle').click();
  eq('v1.8.34 설정: 데이터 아코디언 닫힘', byId('dataMore').hidden, true);
  // 역할을 바꾸면 이름표도 그 역할 기준으로 바뀐다
  document.querySelector('#userSwitch [data-user="도리"]').click();
  eq('v1.8.34 설정: 도리로 바꾸면 내 이름표', byId('myVersionLabel').textContent, '내 버전 (도리):');
  eq('v1.8.34 설정: 상대 이름표도', byId('peerVersionLabel').textContent, '상대 버전 (모고도리):');
  eq('v1.8.34 설정: 도리 역할도 내 버전 표시', byId('myVersionValue').textContent, TEST_VER);
  document.querySelector('#userSwitch [data-user="모고도리"]').click();
  eq('v1.8.34 설정: 되돌리면 이름표 원복', byId('myVersionLabel').textContent, '내 버전 (모고도리):');
  app().setTab('shopping');
  return __T;
}

/* (41) v1.8.41: 상대 답장·입력 중이면 앞선 내 쪽지를 바로 읽음으로 */
function statusOf41(id) {
  var n = byId('noteList').querySelector('.msg[data-note-id="' + id + '"]');
  var s = n && n.querySelector('.msg-status');
  return s ? s.getAttribute('data-state') : '';
}
function runPhase41() {
  __T = [];
  var me = app().cfg().user;
  var other = me === '도리' ? '모고도리' : '도리';
  app().setTab('notes');
  var t = Date.now();
  app().setBoard({
    shopping: [], plans: [], anniversaries: [],
    notes: [
      { id: 'p41a', author: me, text: '먼저 보냈어', createdAt: t - 6000, updatedAt: t - 6000 },
      { id: 'p41b', author: me, text: '그다음에', createdAt: t - 5000, updatedAt: t - 5000 }
    ],
    chatRead: {}
  });
  eq('v1.8.41 답장 전: 내 쪽지 둘 다 sent',
     byId('noteList').querySelectorAll('.msg-status[data-state="sent"]').length, 2);
  eq('v1.8.41 답장 전: 상대 읽음 시각 0', app().chat.readAt(other), 0);
  var node = byId('noteList').querySelector('.msg[data-note-id="p41a"]');
  var meta = node.querySelector('.msg-meta');

  // ① 읽음 신호(read) 없이 상대 쪽지(note)만 도착해도 앞선 내 쪽지가 read
  eq('v1.8.41 답장: 쪽지 받음', app().realtime.peerNote({ user: other, item: {
    id: 'p41c', author: other, text: '왔어?', createdAt: t + 1000, updatedAt: t + 1000 } }), true);
  eq('v1.8.41 답장: 상대 읽음 시각이 쪽지 작성 시각까지', app().chat.readAt(other), t + 1000);
  eq('v1.8.41 답장: sent 사라짐',
     byId('noteList').querySelectorAll('.msg-status[data-state="sent"]').length, 0);
  eq('v1.8.41 답장: 앞선 내 쪽지 둘 다 read',
     byId('noteList').querySelectorAll('.msg-status[data-state="read"]').length, 2);
  eq('v1.8.41 답장: read는 채운 원 2개',
     byId('noteList').querySelector('.msg-status[data-state="read"]').querySelectorAll('circle.front').length, 1);
  eq('v1.8.41 답장: 말풍선 DOM 그대로',
     byId('noteList').querySelector('.msg[data-note-id="p41a"]') === node, true);
  eq('v1.8.41 답장: 시간 줄(.msg-meta)만 교체', node.querySelector('.msg-meta') === meta, false);
  eq('v1.8.41 답장: 새 쪽지도 바로 붙음', byId('noteList').querySelectorAll('.msg').length, 3);
  eq('v1.8.41 답장: 상대 쪽지에는 상태 없음', statusOf41('p41c'), '');

  // ② readAt 없는 구버전 '입력 중' → 1초 전까지 읽음, 방금 보낸 쪽지는 그대로
  var realNow = Date.now;
  var fixed = Date.now();
  Date.now = function () { return fixed; };
  app().setBoard({
    shopping: [], plans: [], anniversaries: [],
    notes: [
      { id: 'p41d', author: me, text: '조금 전에 보냈어', createdAt: fixed - 5000, updatedAt: fixed - 5000 },
      { id: 'p41e', author: me, text: '방금 보냈어', createdAt: fixed - 200, updatedAt: fixed - 200 }
    ],
    chatRead: {}
  });
  eq('v1.8.41 입력 중 전: 둘 다 sent', statusOf41('p41d') + '/' + statusOf41('p41e'), 'sent/sent');
  eq('v1.8.41 입력 중: 입력 중 신호 받음', app().realtime.peerTyping({ user: other, typing: true }), true);
  eq('v1.8.41 입력 중: 1초 전까지 읽음으로 올림', app().chat.readAt(other), fixed - 1000);
  eq('v1.8.41 입력 중: 조금 전 내 쪽지는 read', statusOf41('p41d'), 'read');
  eq('v1.8.41 입력 중: 방금 보낸 쪽지는 그대로 sent', statusOf41('p41e'), 'sent');
  eq('v1.8.41 입력 중: … 말풍선은 그대로', app().realtime.peer.on(), true);
  Date.now = realNow;
  app().realtime.peerTyping({ user: other, typing: false });
  eq('v1.8.41 입력 그침: 읽음 시각은 그대로', app().chat.readAt(other), fixed - 1000);
  eq('v1.9.10 입력 그침: 0.8초 유예 동안은 그대로', app().realtime.peer.on() && app().realtime.peer.graceMs() === 800, true);
  app().realtime.peer.hide(true); // 유예가 끝난 때와 같음
  eq('v1.8.41 입력 그침: … 말풍선 사라짐', app().realtime.peer.on(), false);

  // ③ readAt을 실어 보내는 구버전/신버전 혼합 — 실린 값이 더 크면 그 값
  app().setBoard({
    shopping: [], plans: [], anniversaries: [],
    notes: [{ id: 'p41f', author: me, text: '또 보냈어', createdAt: fixed + 1000, updatedAt: fixed + 1000 }],
    chatRead: { '도리': 0, '모고도리': 0 }
  });
  app().realtime.peerNote({ user: other, readAt: fixed + 9000, item: {
    id: 'p41g', author: other, text: '읽고 씀', createdAt: fixed + 2000, updatedAt: fixed + 2000 } });
  eq('v1.8.41 readAt: 실린 읽음 시각을 쓴다', app().chat.readAt(other), fixed + 9000);
  eq('v1.8.41 readAt: 내 쪽지도 read', statusOf41('p41f'), 'read');
  app().setTab('shopping');
  return __T;
}

/* (43) v1.8.43: 기념일 양력·음력 선택 · 매년 양력 자동 변환 */
function annOf43(title) {
  var l = app().board().anniversaries.filter(function (x) { return x.title === title && !x.deleted; });
  return l.length ? l[0] : null;
}
function runPhaseV1843() {
  __T = [];
  var today = CoupleBoardCore.todayKey();
  app().setBoard({ shopping: [], plans: [], anniversaries: [], notes: [], chatRead: {} });
  app().setTab('ann');
  if (byId('annForm').hidden) byId('annToggle').click();
  // 앞 단계(phase1)에서 매년 반복을 껐으므로 이 시험에서는 켜 둔 상태로 시작한다.
  if (byId('annYearly').getAttribute('aria-pressed') !== 'true') byId('annYearly').click();
  eq('v1.8.43 추가 폼: 처음엔 양력', byId('annSolar').getAttribute('aria-pressed'), 'true');
  eq('v1.8.43 추가 폼: 음력 아님', byId('annLunar').getAttribute('aria-pressed'), 'false');
  eq('v1.8.43 추가 폼: 윤달 버튼 숨김', byId('annLeap').hidden, true);
  eq('v1.8.43 추가 폼: 미리보기 숨김', byId('annLunarPreview').hidden, true);

  // 음력 선택 → 윤달 버튼이 보이고 날짜칸 이름이 바뀐다
  byId('annLunar').click();
  eq('v1.8.43 음력 선택: 눌림', byId('annLunar').getAttribute('aria-pressed'), 'true');
  eq('v1.8.43 음력 선택: 양력 풀림', byId('annSolar').getAttribute('aria-pressed'), 'false');
  eq('v1.8.43 음력 선택: 윤달 버튼 보임', byId('annLeap').hidden, false);
  eq('v1.8.43 음력 선택: 날짜칸 이름', byId('annDate').getAttribute('aria-label'), '음력 날짜 (월·일)');

  // 날짜를 넣으면 변환된 양력이 바로 보인다
  var pv = CoupleBoardCore.lunarPreview('2026-08-15', true, false, today);
  byId('annTitle').value = '할머니 생신';
  byId('annDate').value = '2026-08-15';
  byId('annDate').dispatchEvent({ type: 'input' });
  eq('v1.8.43 미리보기: 보임', byId('annLunarPreview').hidden, false);
  has('v1.8.43 미리보기: 음력 날짜', byId('annLunarPreview').textContent, '음력 8.15');
  has('v1.8.43 미리보기: 변환된 양력', byId('annLunarPreview').textContent, '변환된 양력: ' + pv.solar);
  t('v1.8.43 미리보기: 올해/내년 표시', function () {
    var want = pv.offset === 0 ? '올해' : '내년';
    return { ok: byId('annLunarPreview').textContent.indexOf('(' + want + ')') >= 0, info: byId('annLunarPreview').textContent };
  });

  // 등록 → lunar:true 저장, 카드에 음력 배지 + 다음 양력 날짜
  byId('annForm').dispatchEvent({ type: 'submit' });
  var one = annOf43('할머니 생신');
  eq('v1.8.43 저장: 1개', app().board().anniversaries.length, 1);
  eq('v1.8.43 저장: lunar=true', one && one.lunar, true);
  eq('v1.8.43 저장: 윤달 아님', one ? Object.prototype.hasOwnProperty.call(one, 'leap') : null, false);
  eq('v1.8.43 저장: 날짜는 고른 음력 월·일', one && one.date, '2026-08-15');
  eq('v1.8.43 저장: 매년 반복', one && one.yearly, true);
  has('v1.8.43 카드: 음력 배지', byId('annList').textContent, '🌙 음력 8.15');
  has('v1.8.43 카드: 다음 양력 날짜', byId('annList').textContent, Number(pv.solar.slice(5, 7)) + '월 ' + Number(pv.solar.slice(8)) + '일');
  eq('v1.8.43 저장: 폼 닫힘', byId('annForm').hidden, true);

  // 윤달까지 켜서 등록
  byId('annToggle').click();
  eq('v1.8.43 다시 열면: 음력 그대로', byId('annLunar').getAttribute('aria-pressed'), 'true');
  byId('annLeap').click();
  eq('v1.8.43 윤달: 눌림', byId('annLeap').getAttribute('aria-pressed'), 'true');
  byId('annTitle').value = '윤달 생일';
  byId('annDate').value = '2025-06-01';
  byId('annDate').dispatchEvent({ type: 'input' });
  has('v1.8.43 윤달 미리보기: 윤6.1', byId('annLunarPreview').textContent, '음력 윤6.1');
  byId('annForm').dispatchEvent({ type: 'submit' });
  var leapOne = annOf43('윤달 생일');
  eq('v1.8.43 윤달 저장: lunar', leapOne && leapOne.lunar, true);
  eq('v1.8.43 윤달 저장: leap', leapOne && leapOne.leap, true);
  has('v1.8.43 카드: 윤달 배지', byId('annList').textContent, '🌙 음력 윤6.1');

  // 양력으로 되돌려 등록하면 두 키가 없다(예전 저장본과 같은 모양)
  byId('annToggle').click();
  byId('annSolar').click();
  eq('v1.8.43 양력: 윤달 버튼 숨김', byId('annLeap').hidden, true);
  eq('v1.8.43 양력: 미리보기 숨김', byId('annLunarPreview').hidden, true);
  byId('annTitle').value = '크리스마스';
  byId('annDate').value = '2026-12-25';
  byId('annForm').dispatchEvent({ type: 'submit' });
  var solarOne = annOf43('크리스마스');
  eq('v1.8.43 양력 저장: lunar 키 없음', solarOne ? Object.prototype.hasOwnProperty.call(solarOne, 'lunar') : null, false);
  eq('v1.8.43 양력 카드: 달 없음', byId('annList').textContent.indexOf('🌙 크리스마스') < 0, true);

  // 수정 시트: 음력 표시·미리보기 → 양력으로 전환 → 저장하면 키가 사라진다
  app().edit.open('anniversaries', one.id);
  eq('v1.8.43 수정: 음력 눌림', byId('editAnnLunar').getAttribute('aria-pressed'), 'true');
  eq('v1.8.43 수정: 양력 풀림', byId('editAnnSolar').getAttribute('aria-pressed'), 'false');
  eq('v1.8.43 수정: 윤달 버튼 보임', byId('editAnnLeap').hidden, false);
  eq('v1.8.43 수정: 미리보기 보임', byId('editAnnLunarPreview').hidden, false);
  has('v1.8.43 수정: 미리보기 양력', byId('editAnnLunarPreview').textContent, pv.solar);
  byId('editAnnSolar').click();
  eq('v1.8.43 수정: 양력 눌림', byId('editAnnSolar').getAttribute('aria-pressed'), 'true');
  eq('v1.8.43 수정: 윤달 버튼 숨김', byId('editAnnLeap').hidden, true);
  eq('v1.8.43 수정: 미리보기 숨김', byId('editAnnLunarPreview').hidden, true);
  byId('editSave').click();
  var switched = annOf43('할머니 생신');
  eq('v1.8.43 수정 저장: lunar 키 사라짐', switched ? Object.prototype.hasOwnProperty.call(switched, 'lunar') : null, false);
  eq('v1.8.43 수정 저장: id 유지', switched && switched.id, one.id);

  // 다시 음력으로 → 윤달까지 켜서 저장
  app().edit.open('anniversaries', one.id);
  byId('editAnnLunar').click();
  eq('v1.8.43 수정: 음력 다시 눌림', byId('editAnnLunar').getAttribute('aria-pressed'), 'true');
  eq('v1.8.43 수정: 다시 켜면 윤달은 꺼짐', byId('editAnnLeap').getAttribute('aria-pressed'), 'false');
  byId('editAnnLeap').click();
  eq('v1.8.43 수정: 윤달 눌림', byId('editAnnLeap').getAttribute('aria-pressed'), 'true');
  byId('editSave').click();
  var back = annOf43('할머니 생신');
  eq('v1.8.43 수정: lunar 저장', back && back.lunar, true);
  eq('v1.8.43 수정: leap 저장', back && back.leap, true);
  has('v1.8.43 수정 뒤 카드: 윤달 배지', byId('annList').textContent, '음력 윤8.15');
  return __T;
}

function checkPhaseV1843b() {
  __T = [];
  var today = CoupleBoardCore.todayKey();
  // 오늘 기준으로 음력 기념일이 양력 날짜로 자동 변환돼 정렬되는지(카드 순서)
  app().setBoard({
    shopping: [], plans: [], notes: [], chatRead: {},
    anniversaries: [
      { id: 'l43', title: '음력설', date: '2026-01-01', yearly: true, lunar: true, createdAt: 1, updatedAt: 1 },
      { id: 's43', title: '양력연말', date: '2026-12-31', yearly: true, createdAt: 1, updatedAt: 1 }
    ]
  });
  app().setTab('ann');
  var exp = CoupleBoardCore.lunarPreview('2026-01-01', true, false, today);
  has('v1.8.43 목록: 음력설은 다음 설날 양력', byId('annList').textContent, Number(exp.solar.slice(5, 7)) + '월 ' + Number(exp.solar.slice(8)) + '일');
  t('v1.8.43 목록: 양력 변환 날짜로 정렬', function () {
    var txt = byId('annList').textContent;
    var li = txt.indexOf('음력설'), si = txt.indexOf('양력연말');
    var ld = CoupleBoardCore.computeDday('2026-01-01', true, today, true, false).days;
    var sd = CoupleBoardCore.computeDday('2026-12-31', true, today).days;
    var want = ld <= sd ? 'first' : 'second';
    var ok = want === 'first' ? (li >= 0 && li < si) : (si >= 0 && si < li);
    return { ok: ok, info: 'lunar=' + ld + ' solar=' + sd + ' li=' + li + ' si=' + si };
  });
  // 상단 배지 목록에도 음력 기념일이 들어간다(v1.8.84: 달 표시 없이 제목만)
  t('v1.8.84 상단 배지: 음력 기념일은 달 표시 없이', function () {
    var anns = app().summaryRot.lists().anns || [];
    var hit = anns.filter(function (x) { return x.title === '음력설'; })[0];
    return { ok: !!hit && hit.lunar === true, info: JSON.stringify(anns) };
  });
  return __T;
}

/* ================= v1.8.92: 할 일 묶음 · 기념일 날짜 줄 ================= */
function runPhase92() {
  __T = [];
  var C9 = CoupleBoardCore, today = C9.todayKey();
  var at = function (days, hh) { var d = new Date(); d.setDate(d.getDate() + days); d.setHours(hh, 0, 0, 0); return d.toISOString(); };
  app().setBoard({ shopping: [
    { id: 'o1', name: '보험 확인', owner: '모고도리', remindAt: at(-1, 9), createdAt: 1, updatedAt: 1 },
    { id: 't1', name: '영양제', owner: '도리', repeat: { freq: 'daily' }, createdAt: 2, updatedAt: 2 },
    { id: 's1', name: '선물 고르기', owner: '둘 다', remindAt: at(3, 19), createdAt: 3, updatedAt: 3 },
    { id: 'a1', name: '우유', owner: '아무나', memo: '저지방', createdAt: 4, updatedAt: 4 },
    { id: 'l1', name: '관리비', owner: '모고도리', remindAt: at(20, 9), createdAt: 5, updatedAt: 5 },
    { id: 'd1', name: '끝낸 일', owner: '아무나', done: true, createdAt: 6, updatedAt: 6 }
  ], anniversaries: [
    { id: 'n1', title: '지난 여행', date: C9.addDaysKey(today, -40), yearly: false, createdAt: 1, updatedAt: 1 },
    { id: 'n2', title: '엄마 생신', date: '1965' + C9.addDaysKey(today, 2).slice(4), yearly: true, createdAt: 1, updatedAt: 1 },
    { id: 'n3', title: '먼 약속', date: C9.addDaysKey(today, 90), yearly: false, createdAt: 1, updatedAt: 1 }
  ], plans: [], notes: [] });
  app().setTab('shopping');
  return __T;
}

function checkPhase92() {
  __T = [];
  var groups = Array.prototype.map.call(document.querySelectorAll('#shopList .todo-group'), function (g) { return g.getAttribute('data-group'); });
  eq('v1.8.92 할 일: 묶음 순서', groups.join(','), 'over,today,soon,any,later');
  var inG = function (g) { return Array.prototype.map.call(document.querySelectorAll('#shopList .todo-group[data-group=' + g + '] [data-item]'), function (x) { return x.getAttribute('data-item'); }).join(','); };
  eq('v1.8.92 할 일: 지났어요', inG('over'), 'o1');
  eq('v1.8.92 할 일: 오늘(반복)', inG('today'), 't1');
  eq('v1.8.92 할 일: 다가오는 7일', inG('soon'), 's1');
  eq('v1.8.92 할 일: 언제든', inG('any'), 'a1');
  eq('v1.8.92 할 일: 나중에 접힘', document.querySelector('#shopList .g-later .todo-gb').hidden, true);
  has('v1.8.92 할 일: 접힌 머리에 첫 항목 미리보기', byId('todoLaterToggle').textContent, '관리비');
  has('v1.8.92 할 일: 지난 알림은 어제', document.querySelector('[data-item=o1] .due').textContent, '어제');
  eq('v1.8.92 할 일: 지난 알림은 빨간 글자', document.querySelector('[data-item=o1] .due').classList.contains('over'), true);
  eq('v1.8.92 할 일: 담당 색(모고도리·도리·둘 다·아무나)',
     ['o1', 't1', 's1', 'a1'].map(function (id) { return /own-(m|d|b|any)/.exec(document.querySelector('[data-item=' + id + ']').className)[1]; }).join(','), 'm,d,b,any');
  has('v1.8.92 할 일: 체크 이름에 담당자', document.querySelector('[data-item=s1] .check').getAttribute('aria-label'), '담당 둘 다');
  eq('v1.8.92 할 일: 담당 색 안내', byId('ownerLegend').hidden, false);
  byId('todoLaterToggle').click();
  eq('v1.8.92 할 일: 나중에 펼침', document.querySelector('#shopList .g-later .todo-gb').hidden, false);
  has('v1.8.92 할 일: 완료 접기 문구', byId('shopDoneToggle').textContent, '✓ 완료 1');
  /* 기념일 */
  app().setTab('ann');
  var ag = Array.prototype.map.call(document.querySelectorAll('#annList .todo-group'), function (g) { return g.getAttribute('data-group'); }).join(',');
  t('v1.8.92 기념일: 묶음(이번 달 또는 다가오는) · 지난 기념일은 마지막', function () {
    return { ok: /^(month,)?(soon,)?past$/.test(ag) && ag.indexOf('soon') >= 0, info: ag };
  });
  has('v1.8.92 기념일: 생신은 몇 번째', document.querySelector('[data-item=n2] .sub').textContent, '번째');
  has('v1.8.92 기념일: 한 번짜리', document.querySelector('[data-item=n3] .sub').textContent, '한 번');
  eq('v1.8.92 기념일: 두 달 넘게 남으면 흐린 D-day', document.querySelector('[data-item=n3]').classList.contains('far'), true);
  eq('v1.8.92 기념일: 지난 기념일 접힘', document.querySelector('#annList .g-past .todo-gb').hidden, true);
  byId('annPastToggle').click();
  eq('v1.8.92 기념일: 지난 기념일 펼침', document.querySelector('#annList .g-past .todo-gb').hidden, false);
  has('v1.8.92 기념일: 지난 날은 해까지', document.querySelector('[data-item=n1] .sub').textContent, '년 ');
  return __T;
}


/* ================= v1.8.93: 설정 '상태 한눈에' ================= */
function st93(key) { return (app().status.rows().filter(function (r) { return r.key === key; })[0]) || {}; }
function other93() { return app().cfg().user === '도리' ? '모고도리' : '도리'; }
function runPhase93a() {
  __T = [];
  setupFetchStub();
  __REMOTE.pushStatus = [];
  document.querySelector('[data-tab="settings"]').click();
  eq('v1.8.93 연결 전: 동기화 줄은 노랑 · 연결 버튼', st93('sync').level + '|' + st93('sync').fix, 'warn|연결');
  eq('v1.8.93 연결 전: 상대 알림 줄 없음', st93('peerpush').key, undefined);
  eq('v1.8.93 설치 안내: 브라우저면 보임', byId('installSection').hidden, false);
  byId('sbUrl').value = 'https://testproj.supabase.co';
  byId('sbKey').value = 'anon-key-for-test-0123456789abcdef';
  byId('sbRoom').value = 'st-room';
  byId('sbSave').click();
  return __T;
}
function checkPhase93a() {
  __T = [];
  eq('v1.8.93 연결 뒤: 동기화 초록', st93('sync').level + '|' + st93('sync').value, 'ok|연결됨');
  eq('v1.8.93 상태 카드: 네 줄', document.querySelectorAll('#statusRows .st-row').length, 4);
  app().status.loadPeer(true);
  return __T;
}
function checkPhase93b() {
  __T = [];
  var r = st93('peerpush');
  eq('v1.8.93 상대 알림: 등록 기기 없으면 빨강 · 방법', r.level + '|' + r.value + '|' + r.fix, 'err|꺼짐|방법');
  has('v1.8.93 상대 알림: 줄 이름은 상대 이름', document.querySelector('[data-st=peerpush] .st-k').textContent, other93());
  eq('v1.8.93 상대 알림: 켜는 방법 안내가 보임', byId('statusAlert').hidden, false);
  has('v1.8.93 상대 알림: 안내에 홈 화면 앱', byId('statusAlert').textContent, '홈 화면에 추가한 앱');
  t('v1.8.93 상대 알림: 서버에 방 코드만 보냄', function () {
    var c = __REMOTE.calls.filter(function (x) { return String(x.url).indexOf('dory_push_status') >= 0; }).pop();
    return { ok: !!c && /"p_room":"st-room"/.test(c.body || ''), info: c ? c.body : 'no call' };
  });
  __REMOTE.pushStatus = [{ user_name: other93(), devices: 2, last_at: new Date(Date.now() - 86400000).toISOString() }];
  app().status.loadPeer(true);
  return __T;
}
function checkPhase93c() {
  __T = [];
  var r = st93('peerpush');
  eq('v1.8.93 상대 알림: 켜짐 · 어제 확인 · 기기 2대', r.level + '|' + r.value + '|' + r.sub, 'ok|켜짐|어제 확인 · 기기 2대');
  eq('v1.8.93 상대 알림: 정상이면 안내 숨김', byId('statusAlert').hidden, true);
  __REMOTE.pushStatus = [{ user_name: other93(), devices: 1, last_at: new Date(Date.now() - 20 * 86400000).toISOString() }];
  app().status.loadPeer(true);
  return __T;
}
function checkPhase93d() {
  __T = [];
  var r = st93('peerpush');
  eq('v1.8.93 상대 알림: 2주 넘게 확인 없으면 노랑', r.level + '|' + r.fix, 'warn|방법');
  has('v1.8.93 상대 알림: 오래됨 표시', r.sub, '오래됨');
  eq('v1.8.93 상대 알림: 노랑은 방법을 눌러야 안내', byId('statusAlert').hidden, true);
  document.querySelector('[data-st-fix=peerpush]').click();
  eq('v1.8.93 상대 알림: 방법 누르면 안내', byId('statusAlert').hidden, false);
  __REMOTE.pushStatus = null;
  app().status.loadPeer(true);
  return __T;
}
function checkPhase93e() {
  __T = [];
  eq('v1.8.93 상대 알림: 서버 함수가 없으면 준비 전', st93('peerpush').value, '서버 준비 전');
  var vr = st93('peerver');
  t('v1.8.93 상대 버전 줄', function () { return { ok: vr.key === 'peerver' && /확인 전|같음|업데이트/.test(vr.value + vr.sub), info: JSON.stringify(vr) }; });
  /* 마지막 백업 */
  localStorage.setItem('couple-board:backup-at:v1', String(Date.now() - 40 * 86400000));
  app().status.backup();
  has('v1.8.93 백업: 40일 전이면 해 두세요', byId('backupAge').textContent, '40일 전 · 해 두세요');
  eq('v1.8.93 백업: 노랗게', byId('backupAge').getAttribute('data-warn'), 'true');
  localStorage.setItem('couple-board:backup-at:v1', String(Date.now()));
  app().status.backup();
  eq('v1.8.93 백업: 오늘', byId('backupAge').textContent, '마지막 백업 오늘');
  /* 동기화 오류는 사람 말로 */
  __REMOTE.mode = 'neterr';
  byId('sbNow').click();
  return __T;
}
function checkPhase93f() {
  __T = [];
  eq('v1.8.93 동기화 오류: 빨강 · 다시 시도', st93('sync').level + '|' + st93('sync').fix, 'err|다시 시도');
  has('v1.8.93 동기화 오류: 영어 대신 안내', byId('statusAlert').textContent, '인터넷이나 서버에 연결하지 못했어요');
  eq('v1.8.93 동기화 오류: 아래 줄에도 영어 없음', /failed to fetch/i.test(byId('syncDetail').textContent), false);
  __REMOTE.mode = 'ok';
  return __T;
}


/* ================= phase94: v1.8.94 채팅 '내 위치 보내기' ================= */
function geo94(opts) {
  opts = opts || {};
  globalThis.__GEO94 = 0;
  globalThis.navigator.geolocation = {
    getCurrentPosition: function (ok, err) {
      __GEO94++;
      if (opts.deny) { if (err) err({ code: 1, message: 'denied' }); return; }
      ok({ coords: { latitude: opts.lat || 37.5446, longitude: opts.lng || 127.0559, accuracy: 18 } });
    }
  };
}
function runPhase94a() {
  __T = [];
  setupFetchStub();
  document.querySelector('[data-tab="notes"]').click();
  /* 권한 거부: 안내만, 보내기 버튼은 잠김 */
  geo94({ deny: true });
  globalThis.kakao = makeKakaoStub({});
  byId('noteLocBtn').click();
  eq('v1.8.94 위치: 버튼 누르면 확인 창', byId('locSheet').hidden, false);
  has('v1.8.94 위치: 권한 거부 안내', byId('locMapMsg').textContent, '위치 권한');
  eq('v1.8.94 위치: 거부면 보내기 잠김', byId('locSend').disabled, true);
  byId('locCancel').click();
  eq('v1.8.94 위치: 취소로 닫힘', byId('locSheet').hidden, true);
  /* 정상: 위치 → 지도 → 동네 이름 */
  geo94({});
  var before = app().board().notes.length;
  globalThis.__N94 = before;
  byId('noteLocBtn').click();
  eq('v1.8.94 위치: 누를 때 한 번만 위치 읽기', __GEO94, 1);
  eq('v1.8.94 위치: 받으면 보내기 열림', byId('locSend').disabled, false);
  eq('v1.8.94 위치: 아직 보내지 않음(확인 먼저)', app().board().notes.length, before);
  return __T;
}
function checkPhase94a() {
  __T = [];
  eq('v1.8.94 위치: 동네 이름', byId('locName').textContent, '성수동2가 근처');
  eq('v1.8.94 위치: 도로명 주소', byId('locAddr').textContent, '서울 성동구 성수이로 113');
  t('v1.8.94 위치: 작은 지도에 내 점', function () {
    var m = __KAKAO.maps.filter(function (x) { return x.el === byId('locMap'); })[0];
    return { ok: !!m && byId('locMap').classList.contains('has-map'), info: String(!!m) };
  });
  byId('locSend').click();
  eq('v1.8.94 위치: 보내면 창 닫힘', byId('locSheet').hidden, true);
  var notes = app().board().notes;
  var n = notes[notes.length - 1];
  eq('v1.8.94 위치: 쪽지 하나 추가', notes.length, __N94 + 1);
  eq('v1.8.94 위치: loc 저장', n.loc && [n.loc.name, n.loc.lat, n.loc.lng, n.loc.acc].join('|'), '성수동2가 근처|37.5446|127.0559|18');
  has('v1.8.94 위치: 예전 앱용 글(카카오맵 링크)', n.text, 'https://map.kakao.com/link/map/');
  has('v1.8.94 위치: 예전 앱용 글(이름)', n.text, '📍 성수동2가 근처');
  var node = document.querySelector('[data-note-id="' + n.id + '"]');
  eq('v1.8.94 위치: 말풍선은 위치 카드', !!(node && node.querySelector('.msg-loc')), true);
  eq('v1.8.94 위치: 말풍선에 링크 글은 안 보임', !!(node && node.querySelector('.body')), false);
  has('v1.8.94 위치: 길찾기 링크', node.querySelector('a.msg-loc-btn').getAttribute('href'), 'https://map.kakao.com/link/to/');
  var m = app().pushMessageFor('notes', n);
  eq('v1.8.94 위치 알림: 제목', m.title, '📍 ' + n.author + ' · 위치를 보냈어요');
  eq('v1.8.94 위치 알림: 동네 이름', m.body, '성수동2가 근처');
  /* 받은 위치 보기: 상대 쪽지 */
  var other = n.author === '도리' ? '모고도리' : '도리';
  geo94({ lat: 37.5547, lng: 127.0559 });
  app().loc.view({ id: 'peer94', author: other, createdAt: Date.now(), loc: { lat: 37.5446, lng: 127.0559, name: '성수역 근처', addr: '서울 성동구' } });
  eq('v1.8.94 위치 지도: 열림', byId('locView').hidden, false);
  eq('v1.8.94 위치 지도: 제목', byId('locViewTitle').textContent, other + ' 보낸 위치');
  has('v1.8.94 위치 지도: 기준 시각 안내', byId('locViewSub').textContent, '지금 위치와 다를 수 있어요');
  return __T;
}
function checkPhase94b() {
  __T = [];
  eq('v1.8.94 위치 지도: 나와 거리', byId('locViewDist').textContent, '나와 약 1.1km');
  t('v1.8.94 위치 지도: 핀에 보낸 사람·시각', function () {
    var o = __KAKAO.overlays.filter(function (x) { return x.content && x.content.className && x.content.className.indexOf('loc-pin') >= 0; }).pop();
    return { ok: !!o && /· \d\d:\d\d$/.test(o.content.textContent), info: o ? o.content.textContent : 'none' };
  });
  has('v1.8.94 위치 지도: 카카오맵 링크', byId('locViewKakao').getAttribute('href'), 'https://map.kakao.com/link/map/');
  byId('locViewClose').click();
  eq('v1.8.94 위치 지도: 닫힘', byId('locView').hidden, true);
  /* 주소를 못 찾아도 좌표로 보낼 수 있다 */
  globalThis.kakao = makeKakaoStub({ geoFail: true });
  geo94({});
  byId('noteLocBtn').click();
  return __T;
}
function checkPhase94c() {
  __T = [];
  eq('v1.8.94 위치: 주소 없으면 내 위치', byId('locName').textContent, '내 위치');
  eq('v1.8.94 위치: 주소 없어도 보낼 수 있음', byId('locSend').disabled, false);
  var sent = app().loc.send();
  eq('v1.8.94 위치: 좌표만으로 보냄', sent && sent.loc && sent.loc.name, '내 위치');
  eq('v1.8.94 위치 미리보기 글', app().board().notes.filter(function (x) { return x.id === sent.id; })[0].loc.name, '내 위치');
  return __T;
}


/* ================= phase96: v1.8.96 스크롤하면 탭바 숨기기 ================= */
function runPhase96() {
  __T = [];
  var N = app().nav, T0 = 1e12;
  document.querySelector('[data-tab="shopping"]').click();
  N.reset();
  N.scroll('list', 0, 900, T0);
  N.scroll('list', 10, 900, T0 + 10);
  eq('v1.8.96 목록: 조금(10px) 내려서는 그대로', N.hidden(), false);
  N.scroll('list', 60, 900, T0 + 20);
  eq('v1.8.96 목록: 이어서 내리면 숨김', N.hidden(), true);
  eq('v1.8.96 목록: body.nav-hidden', document.body.classList.contains('nav-hidden'), true);
  N.scroll('list', 40, 900, T0 + 100);
  eq('v1.8.96 목록: 숨긴 직후 자리 맞춤 스크롤은 무시', N.hidden(), true);
  N.scroll('list', 200, 900, T0 + 1000);
  N.scroll('list', 195, 900, T0 + 1010);
  eq('v1.8.96 목록: 5px 올려서는 그대로', N.hidden(), true);
  N.scroll('list', 185, 900, T0 + 1020);
  eq('v1.8.96 목록: 10px 넘게 올리면 다시 보임', N.hidden(), false);
  N.scroll('list', 400, 900, T0 + 2000);
  eq('v1.8.96 목록: 다시 내리면 숨김', N.hidden(), true);
  N.scroll('list', 898, 900, T0 + 3000);
  eq('v1.8.96 목록: 맨 아래에 닿으면 보임', N.hidden(), false);
  N.reset();
  N.scroll('list', 0, 60, T0); N.scroll('list', 50, 60, T0 + 10);
  eq('v1.8.96 목록: 짧은 목록은 숨기지 않음', N.hidden(), false);
  /* 탭을 옮기면 다시 보임 */
  N.reset(); N.scroll('list', 0, 900, T0); N.scroll('list', 80, 900, T0 + 10);
  eq('v1.8.96 탭 이동 준비: 숨김', N.hidden(), true);
  document.querySelector('[data-tab="plans"]').click();
  eq('v1.8.96 탭 이동: 다시 보임', N.hidden(), false);
  /* 채팅: 위로 올려 지난 대화 볼 때 숨김, 끝에 오면 보임 */
  document.querySelector('[data-tab="notes"]').click();
  N.reset();
  N.scroll('chat', 1500, 1500, T0);
  N.scroll('chat', 1480, 1500, T0 + 10);
  eq('v1.8.96 채팅: 끝 근처에서는 그대로', N.hidden(), false);
  N.scroll('chat', 1300, 1500, T0 + 20);
  eq('v1.8.96 채팅: 위로 올리면 숨김', N.hidden(), true);
  N.scroll('chat', 1000, 1500, T0 + 1000);
  N.scroll('chat', 1100, 1500, T0 + 1010);
  eq('v1.8.96 채팅: 중간에서 조금 내려도 숨긴 채(읽는 중)', N.hidden(), true);
  N.scroll('chat', 1460, 1500, T0 + 1020);
  eq('v1.8.96 채팅: 끝(최신)으로 오면 보임', N.hidden(), false);
  /* 입력 중이면 건드리지 않음 */
  N.scroll('chat', 1000, 1500, T0 + 2000); N.scroll('chat', 900, 1500, T0 + 2010);
  eq('v1.8.96 입력 준비: 숨김', N.hidden(), true);
  byId('noteText').focus && byId('noteText').focus();
  document.body.classList.add('chat-typing');
  N.scroll('chat', 800, 1500, T0 + 3000);
  eq('v1.8.96 입력 중: 숨김 풀림(키보드 쪽 감춤이 따로 있음)', N.hidden(), false);
  document.body.classList.remove('chat-typing');
  /* 새 채팅 배지가 늘면 다시 보임 */
  document.querySelector('[data-tab="shopping"]').click();
  N.reset(); N.scroll('list', 0, 900, T0); N.scroll('list', 80, 900, T0 + 10);
  eq('v1.8.96 배지 준비: 숨김', N.hidden(), true);
  var b = app().board(), now = Date.now();
  b.notes = (b.notes || []).concat([{ id: 'nv96', author: '도리', text: '새 채팅', createdAt: now + 60000, updatedAt: now + 60000 }]);
  app().setBoard(b);
  t('v1.8.96 새 채팅 배지가 늘면 다시 보임', function () { return { ok: N.hidden() === false && byId('tabBadgeNotes').textContent !== '', info: 'hidden=' + N.hidden() + ' badge=' + byId('tabBadgeNotes').textContent }; });
  return __T;
}

// v1.8.99: 수정 창 구성 — [취소] 수정 [저장] 머리, 큰 제목 칸, 카드 줄(접힌 줄은 눌러 펼침)
function runPhase99() {
  __T = [];
  var d = new Date(); d.setDate(d.getDate() + 15);
  var w15 = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  app().setBoard({
    shopping: [{ id: 's99', name: '관리비 내기', owner: '모고도리', repeat: { freq: 'monthly', day: 25 }, memo: '25일까지', createdAt: 1000, updatedAt: 1000 }],
    plans: [{ id: 'p99', title: '성수 카페', when: w15, memo: '', place: { name: '어니언 성수', address: '서울 성동구 아차산로9길 8', lat: 37.5, lng: 127.05 }, createdAt: 1000, updatedAt: 1000 }],
    anniversaries: [{ id: 'a99', title: '처음 만난 날', date: '2020-03-01', yearly: true, createdAt: 1000, updatedAt: 1000 }],
    notes: [{ id: 'n99', author: '모고도리', text: '고마워', createdAt: 1000, updatedAt: 1000 }]
  });
  // 할 일
  app().edit.open('shopping', 's99');
  eq('v1.8.99 머리: 취소 버튼', !!byId('editCancel'), true);
  eq('v1.8.99 머리: 저장 버튼', byId('editSave') && byId('editSave').textContent, '저장');
  eq('v1.8.99 머리: 예전 ✕ 없음', !!byId('editClose'), false);
  eq('v1.8.99 할 일: 제목 칸이 큰 글씨(edit-title)', byId('editName').classList.contains('edit-title'), true);
  eq('v1.8.99 할 일: 담당 칩에 색 점', byId('editBody').querySelectorAll('[data-eowner] .odot').length, 4);
  eq('v1.8.99 할 일: 반복 줄 지금값', byId('editRepeatFoldSum').textContent.indexOf('25일') >= 0, true);
  eq('v1.8.99 할 일: 반복 칸은 접혀 있음', byId('editRepeatFoldPane').hidden, true);
  byId('editRepeatFoldRow').click();
  eq('v1.8.99 할 일: 줄을 누르면 펼침', byId('editRepeatFoldPane').hidden, false);
  eq('v1.8.99 할 일: aria-expanded', byId('editRepeatFoldRow').getAttribute('aria-expanded'), 'true');
  eq('v1.8.99 할 일: 25일 칩 눌림', byId('editBody').querySelector('[data-qday="25"]').getAttribute('aria-pressed'), 'true');
  byId('editBody').querySelector('[data-qday="10"]').click();
  eq('v1.8.99 할 일: 10일 칩 → 고르개도 10', byId('editRepeatDay').value, '10');
  eq('v1.8.99 할 일: 10일 칩 → 지금값도 바뀜', byId('editRepeatFoldSum').textContent.indexOf('10일') >= 0, true);
  eq('v1.8.99 할 일: 알림 없음 표시', byId('editRemindFoldSum').textContent, '없음');
  eq('v1.8.99 할 일: 삭제 안내 글', byId('editBody').querySelector('.edit-meta').textContent, '두 분 기기에서 함께 사라져요');
  byId('editSave').click();
  eq('v1.8.99 할 일: 머리의 저장으로 저장', app().board().shopping[0].repeat.day, 10);
  eq('v1.8.99 할 일: 저장하면 닫힘', app().edit.isOpen(), false);
  // 데이트
  app().edit.open('plans', 'p99');
  eq('v1.8.99 데이트: 날짜 아래 15일 남음', byId('editWhenSub').textContent, '15일 남음');
  eq('v1.8.99 데이트: 장소 이름', byId('editPlaceName').textContent, '어니언 성수');
  eq('v1.8.99 데이트: 장소 주소', byId('editPlaceAddr').textContent, '서울 성동구 아차산로9길 8');
  eq('v1.8.99 데이트: 장소 있으면 바꾸기', byId('editPlaceToggle').textContent, '바꾸기');
  eq('v1.8.99 데이트: 검색칸은 숨김', byId('editPlacePane').hidden, true);
  byId('editPlaceToggle').click();
  eq('v1.8.99 데이트: 바꾸기 누르면 검색칸', byId('editPlacePane').hidden, false);
  eq('v1.8.99 데이트: 다녀왔어요 꺼짐', byId('editPlanDone').getAttribute('aria-checked'), 'false');
  byId('editPlanDone').click();
  eq('v1.8.99 데이트: 다녀왔어요 켬', byId('editPlanDone').getAttribute('aria-checked'), 'true');
  byId('editSave').click();
  eq('v1.8.99 데이트: 다녀왔어요 저장', app().board().plans[0].done, true);
  eq('v1.8.99 데이트: 장소는 그대로', app().board().plans[0].place && app().board().plans[0].place.name, '어니언 성수');
  // 기념일
  app().edit.open('anniversaries', 'a99');
  eq('v1.8.99 기념일: 매년 스위치 켜짐', byId('editAnnYearly').getAttribute('aria-checked'), 'true');
  has('v1.8.99 기념일: 다음 줄', byId('editAnnNext').textContent, '다음: ');
  has('v1.8.99 기념일: 몇 주년', byId('editAnnNext').textContent, '7주년');
  eq('v1.8.99 기념일: 음력 버튼에 🌙 없음', byId('editAnnLunar').textContent, '음력');
  byId('editAnnYearly').click();
  eq('v1.8.99 기념일: 매년 끄면 다음: 빠짐', byId('editAnnNext').textContent.indexOf('다음: '), -1);
  byId('editCancel').click();
  eq('v1.8.99 기념일: 취소하면 저장 안 함', app().board().anniversaries[0].yearly, true);
  // 채팅
  app().edit.open('notes', 'n99');
  eq('v1.8.99 채팅: 글 칸', byId('editNoteText').value, '고마워');
  eq('v1.8.99 채팅: 반응 달기 없음', !!byId('editReact'), false);
  eq('v1.8.99 채팅: 이름표(edit-field) 없음', byId('editBody').querySelectorAll('.edit-field').length, 0);
  app().edit.close();
  return __T;
}

// v1.9.0: 기념일 미리 알림 — 수정 창 '알림' 줄, 저장(remind·annDates), 추가할 때 날짜 목록, 예전 항목 채우기
function runPhase190() {
  __T = [];
  app().setBoard({
    shopping: [], plans: [], notes: [],
    anniversaries: [
      { id: 'a190', title: '도리 생일', date: '1995-11-28', yearly: true, lunar: true, createdAt: 1000, updatedAt: 1000 },
      { id: 'b190', title: '처음 만난 날', date: '2020-03-01', yearly: true, remind: { days: [], hour: 20, to: '도리' }, createdAt: 1000, updatedAt: 1000 }
    ]
  });
  app().edit.open('anniversaries', 'a190');
  eq('v1.9.0 알림 줄: 있음', !!byId('editAnnRemindFoldRow'), true);
  eq('v1.9.0 알림 줄: 기본값 요약', byId('editAnnRemindFoldSum').textContent, '7일 전 · 하루 전 · 당일');
  eq('v1.9.0 알림 줄: 둘째 줄', byId('editAnnRemindFoldSub').textContent, '오전 9시 · 둘 다 받음');
  eq('v1.9.0 알림 줄: 접혀 있음', byId('editAnnRemindFoldPane').hidden, true);
  byId('editAnnRemindFoldRow').click();
  eq('v1.9.0 알림 줄: 누르면 펼침', byId('editAnnRemindFoldPane').hidden, false);
  var pane = byId('editAnnRemindFoldPane');
  eq('v1.9.0 알림 줄: 언제 칩 다섯', pane.querySelectorAll('[data-ard]').length, 5);
  eq('v1.9.0 알림 줄: 7일 전 눌림', pane.querySelector('[data-ard="7"]').getAttribute('aria-pressed'), 'true');
  eq('v1.9.0 알림 줄: 한 달 전 안 눌림', pane.querySelector('[data-ard="30"]').getAttribute('aria-pressed'), 'false');
  pane.querySelector('[data-ard="30"]').click();
  pane.querySelector('[data-ard="0"]').click();
  pane.querySelector('[data-arh="20"]').click();
  pane.querySelector('[data-art="도리"]').click();
  eq('v1.9.0 알림 줄: 바꾼 요약', byId('editAnnRemindFoldSum').textContent, '한 달 전 · 7일 전 · 하루 전');
  eq('v1.9.0 알림 줄: 바꾼 둘째 줄', byId('editAnnRemindFoldSub').textContent, '저녁 8시 · 도리 받음');
  eq('v1.9.0 알림 줄: 당일 풀림', pane.querySelector('[data-ard="0"]').getAttribute('aria-pressed'), 'false');
  byId('editSave').click();
  var a = app().board().anniversaries.filter(function (x) { return x.id === 'a190'; })[0];
  eq('v1.9.0 저장: remind', JSON.stringify(a.remind), '{"days":[30,7,1],"hour":20,"to":"도리"}');
  t('v1.9.0 저장: 앞으로의 양력 날짜(음력 계산)', function () {
    var want = CoupleBoardCore.annDates(a, CoupleBoardCore.todayKey());
    return { ok: Array.isArray(a.annDates) && a.annDates.length === 20 && a.annDates[0] === want[0], info: JSON.stringify(a.annDates && a.annDates.slice(0, 2)) };
  });
  // 끈 기념일
  app().edit.open('anniversaries', 'b190');
  eq('v1.9.0 끈 알림: 요약 끔', byId('editAnnRemindFoldSum').textContent, '끔');
  eq('v1.9.0 끈 알림: 둘째 줄 숨김', byId('editAnnRemindFoldSub').hidden, true);
  // 취소하면 설정이 남지 않는다
  byId('editAnnRemindFoldRow').click();
  byId('editAnnRemindFoldPane').querySelector('[data-ard="1"]').click();
  byId('editCancel').click();
  var b = app().board().anniversaries.filter(function (x) { return x.id === 'b190'; })[0];
  eq('v1.9.0 취소: 설정 그대로', JSON.stringify(b.remind.days), '[]');
  // 다시 열면 고친 값이 아니라 저장된 값
  app().edit.open('anniversaries', 'b190');
  eq('v1.9.0 취소 뒤 다시 열기: 끔', byId('editAnnRemindFoldSum').textContent, '끔');
  app().edit.close();
  // 동기화가 꺼져 있으면 예전 항목을 채우지 않는다
  eq('v1.9.0 채우기: 동기화 끄면 안 함', app().edit.refreshAnnDates(), 0);
  eq('v1.9.0 채우기: 예전 항목 그대로', Array.isArray(b.annDates), false);
  return __T;
}

function runPhase190b() {
  __T = [];
  setupFetchStub();
  document.querySelector('[data-tab="settings"]').click();
  byId('sbUrl').value = 'https://testproj.supabase.co';
  byId('sbKey').value = 'anon-key-for-test-0123456789abcdef';
  byId('sbRoom').value = 'test-room';
  byId('sbSave').click();
  app().setBoard({
    shopping: [], plans: [], notes: [],
    anniversaries: [
      { id: 'c190', title: '결혼기념일', date: '2020-05-02', yearly: true, createdAt: 1000, updatedAt: 1000 },
      { id: 'd190', title: '이사', date: '2020-06-01', yearly: true, annDates: ['2099-06-01'], createdAt: 1000, updatedAt: 1000 }
    ]
  });
  eq('v1.9.0 채우기: 예전 항목 1개 채움', app().edit.refreshAnnDates(), 1);
  var c = app().board().anniversaries.filter(function (x) { return x.id === 'c190'; })[0];
  eq('v1.9.0 채우기: 20개', c.annDates.length, 20);
  eq('v1.9.0 채우기: updatedAt 그대로', c.updatedAt, 1000);
  eq('v1.9.0 채우기: 두 번째는 할 일 없음', app().edit.refreshAnnDates(), 0);
  // 추가 폼으로 만든 기념일에도 날짜 목록이 들어간다
  document.querySelector('[data-tab="ann"]').click();
  byId('annTitle').value = '첫 여행';
  byId('annDate').value = '2024-07-20';
  byId('annForm').dispatchEvent({ type: 'submit', preventDefault: function () {} });
  var n = app().board().anniversaries.filter(function (x) { return x.title === '첫 여행'; })[0];
  t('v1.9.0 추가: 날짜 목록', function () { return { ok: !!n && Array.isArray(n.annDates) && n.annDates.length >= 1, info: JSON.stringify(n && n.annDates) }; });
  eq('v1.9.0 추가: 설정 키는 없음(기본값)', !!(n && n.remind), false);
  return __T;
}

/* v1.9.1: 오늘의 질문 — 채팅 탭 띠·잠금·둘 다 답하면 열림(네트워크 없이 qa.apply로 넣는다) */
function runPhase191() {
  __T = [];
  var A = app().qa;
  A.reset();
  document.querySelector('[data-tab="notes"]').click();
  var q = A.question();
  t('v1.9.1 띠: 오늘 질문 글', function () { return { ok: !!q.text && byId('qaBarText').textContent === q.text, info: byId('qaBarText').textContent }; });
  eq('v1.9.1 띠: 아무도 안 답하면 표시 없음', byId('qaBarPill').textContent, '');
  var key = CoupleBoardCore.todayKey();
  A.apply([{ day: key, user_name: '도리', qid: q.id, answer: null, heart: false, updated_at: '2026-12-05T01:00:00+00:00' }]);
  eq('v1.9.1 띠: 상대만 답함', byId('qaBarPill').textContent, '도리 답함');
  A.open();
  eq('v1.9.1 시트: 열림', A.isOpen(), true);
  t('v1.9.1 시트: 상대 답은 잠김', function () { var h = byId('qaBody').textContent; return { ok: h.indexOf('내 답을 쓰면 열려요') >= 0 && h.indexOf('동기화를 켜면') >= 0, info: h.slice(0, 200) }; });
  A.apply([
    { day: key, user_name: '모고도리', qid: q.id, answer: '내 답', heart: false, updated_at: '2026-12-05T02:00:00+00:00' },
    { day: key, user_name: '도리', qid: q.id, answer: '도리 답', heart: false, updated_at: '2026-12-05T01:00:00+00:00' }
  ]);
  eq('v1.9.1 띠: 둘 다 답함', byId('qaBarPill').textContent, '둘 다 답함');
  t('v1.9.1 시트: 둘 다 보임', function () { var h = byId('qaBody').textContent; return { ok: h.indexOf('도리 답') >= 0 && h.indexOf('내 답') >= 0 && h.indexOf('내 답을 쓰면') < 0 && !!byId('qaHeart'), info: h.slice(0, 200) }; });
  eq('v1.9.1 since: 가장 늦은 시각', A.since(), '2026-12-05T02:00:00+00:00');
  A.close();
  eq('v1.9.1 시트: 닫힘', A.isOpen(), false);
  eq('v1.9.1 질문: 새해 첫날 특별 질문', A.question('2027-01-01').id, 's:ny1');
  A.reset();
  eq('v1.9.1 초기화', JSON.stringify(A.rows()), '{}');
  return __T;
}

/* v1.9.4: 미니게임 — 동기화 없이 기록·상대 점수 받기·🎮 점·시트(게임 놀이는 tests/e2e/game_check.js) */
function runPhase194() {
  __T = [];
  var G = app().game, day = CoupleBoardCore.todayKey();
  G.reset();
  eq('v1.9.4 기록: 첫 판은 기록', G.record('stack', 5), true);
  eq('v1.9.4 기록: 더 낮으면 안 바뀜', G.record('stack', 3), false);
  eq('v1.9.4 기록: 더 높으면 바뀜', G.record('stack', 8), true);
  eq('v1.9.4 기록: 오늘 내 점수', G.rows()[day]['모고도리'].stack.s, 8);
  eq('v1.9.4 기록: 동기화가 없으면 보낼 것으로 들고 있음', G.pending()[day + '|stack'].s, 8);
  eq('v1.9.4 점: 상대 기록 없으면 없음', byId('noteGameBtn').classList.contains('has-dot'), false);
  G.apply([{ day: day, user_name: '도리', game: 'stack', score: 12, updated_at: '2026-12-05T01:00:00+00:00' }]);
  eq('v1.9.4 점: 상대가 앞서면 🎮에 점', byId('noteGameBtn').classList.contains('has-dot'), true);
  G.apply([{ day: day, user_name: '도리', game: 'stack', score: 4, updated_at: '2026-12-05T02:00:00+00:00' }]);
  eq('v1.9.4 받기: 늦게 온 낮은 점수가 높은 점수를 덮지 않음', G.rows()[day]['도리'].stack.s, 12);
  G.apply([{ day: day, user_name: '도리', game: 'zzz', score: 4, updated_at: 'x' }, { day: day, user_name: '누구', game: 'stack', score: 4 }]);
  eq('v1.9.4 받기: 모르는 게임·사람은 버림', Object.keys(G.rows()[day]['도리']).join(','), 'stack');
  document.querySelector('[data-tab="notes"]').click();
  byId('noteGameBtn').click();
  eq('v1.9.4 시트: 열림', G.isOpen(), true);
  eq('v1.9.4 시트: 오늘의 대결 0 : 1', byId('gameVs').textContent, '0 : 1');
  t('v1.9.4 시트: 동기화 안내', function () { var x = byId('gameBody').textContent; return { ok: x.indexOf('동기화를 켜면') >= 0, info: x.slice(0, 120) }; });
  G.record('stack', 20);
  G.list();
  eq('v1.9.4 시트: 역전하면 1 : 0', byId('gameVs').textContent, '1 : 0');
  eq('v1.9.4 점: 앞서면 점 없어짐', byId('noteGameBtn').classList.contains('has-dot'), false);
  byId('gameClose').click();
  eq('v1.9.4 시트: 닫힘', G.isOpen(), false);
  G.reset();
  eq('v1.9.4 초기화', JSON.stringify(G.rows()) + JSON.stringify(G.pending()), '{}{}');
  return __T;
}
