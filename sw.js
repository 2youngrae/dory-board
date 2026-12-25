/* 도리 보드 — Service Worker
   앱 껍데기는 캐시 우선(stale-while-revalidate), 화면 이동은 네트워크 우선 후 캐시.
   Supabase API(다른 도메인) 요청은 절대 캐시하지 않습니다.
   푸시(push) 알림 표시와 알림 클릭 시 앱 열기를 담당합니다. */
'use strict';

var VERSION = 'v1.9.50';
var STATIC_CACHE = 'couple-board-static-' + VERSION;
var RUNTIME_CACHE = 'couple-board-runtime-' + VERSION;

var PRECACHE = [
  './',
  './index.html',
  './styles.css?v=167',
  './core.js?v=167',
  './games.js?v=167',
  './couple.js?v=167',
  './stickers.js?v=167',
  './stickers-hog1.webp', // v1.9.29: 고슴도치 이모티콘 그림(약 200KB) — 그림이 바뀌면 파일 이름을 바꾼다
  './picker.js?v=167',
  './words.js?v=167', // v1.9.45: 영어 한 문장 단어장(미니게임에서 불러옴 · 오프라인에서도 단어는 보이게)
  './app.js?v=167',
  './manifest.json',
  './badge-96.png?v=23',
  './logo-72.png?v=18',
  './icon-192.png?v=18',
  './icon-512.png?v=18',
  './icon-maskable-512.png?v=18',
  './apple-touch-icon.png?v=18',
  './favicon-32.png?v=18'
];

/* vendor/heic-to.js(약 3.2MB, v1.8.46)와 예비 변환기 vendor/heic2any.min.js(약 1.4MB)는
   HEIC 사진이 필요할 때만 받는다(같은 이유로 PRECACHE에 넣지 않는다).
   vendor/heic2any.min.js(약 1.4MB)는 HEIC 사진을 고를 때만 받는다.
   설치할 때 미리 받으면 쓰지 않는 사람에게도 1.4MB가 나가므로 PRECACHE에는 넣지 않는다.
   대신 같은 도메인 자원이라 아래 fetch 처리(캐시 먼저 + 뒤에서 갱신)로 한 번 받은 뒤엔
   오프라인에서도 다시 쓸 수 있다. */

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(STATIC_CACHE).then(function (cache) {
      // 하나가 실패해도 나머지는 설치되도록 개별 추가
      return Promise.all(PRECACHE.map(function (url) {
        return cache.add(new Request(url, { cache: 'reload' })).catch(function () { return null; });
      }));
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (key) {
        if (key !== STATIC_CACHE && key !== RUNTIME_CACHE && key !== PUSH_LOG_CACHE) return caches.delete(key); // v1.9.47: 알림 기록은 버전이 바뀌어도 남김
        return null;
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

/* v1.9.48: 화면 이동은 네트워크 우선이되, 2.5초 안에 대답이 없으면 저장해 둔 화면을 먼저 연다.
   (지하철·약한 와이파이처럼 '연결은 됐는데 대답이 없는' 곳에서 25초 넘게 흰 화면이던 것)
   네트워크 대답이 늦게라도 오면 다음에 쓰게 저장만 해 둔다. 저장한 화면이 없으면 예전처럼 끝까지 기다린다. */
var NAV_TIMEOUT = 2500;
function savedPage(req) {
  return caches.match(req, { ignoreSearch: true }).then(function (hit) {
    return hit || caches.match('./index.html');
  }).then(function (hit) {
    return hit || caches.match('./');
  }).then(null, function () { return undefined; });
}
function openPage(event, req) {
  var net = fetch(req).then(function (res) {
    if (res && res.ok) {
      var copy = res.clone();
      caches.open(RUNTIME_CACHE).then(function (cache) { return cache.put(req, copy); }).then(null, function () { return null; });
    }
    return res;
  });
  if (event.waitUntil) event.waitUntil(net.then(function () { return null; }, function () { return null; }));
  return new Promise(function (resolve, reject) {
    var timer = setTimeout(function () {
      savedPage(req).then(function (hit) { if (hit) resolve(hit); });
    }, NAV_TIMEOUT);
    net.then(function (res) {
      clearTimeout(timer);
      if (res && res.status >= 500) { savedPage(req).then(function (hit) { resolve(hit || res); }); return; } // 서버가 잠깐 고장
      resolve(res);
    }, function (err) {
      clearTimeout(timer);
      savedPage(req).then(function (hit) { if (hit) resolve(hit); else reject(err); });
    });
  });
}

self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (req.method !== 'GET') return;

  var url;
  try { url = new URL(req.url); } catch (e) { return; }
  if (url.origin !== self.location.origin) return; // Supabase·Open-Meteo(날씨) 등 외부 요청은 그대로 통과(network-only)

  // 화면 이동: 네트워크 우선, 실패하면 캐시된 index.html
  if (req.mode === 'navigate') {
    event.respondWith(openPage(event, req));
    return;
  }

  // 그 외 같은 도메인 자원: 캐시 먼저, 뒤에서 갱신
  //   갱신본은 RUNTIME_CACHE에 넣으므로 그쪽을 먼저 본다.
  //   (설치 때 STATIC_CACHE에 넣은 사본만 보면 같은 VERSION 안의 고친 파일이 영영 옛것으로 남는다)
  event.respondWith(
    caches.open(RUNTIME_CACHE).then(function (runtime) {
      return runtime.match(req).then(function (fresh) {
        if (fresh) return fresh;
        return caches.match(req);
      });
    }).then(function (hit) {
      var network = fetch(req).then(function (res) {
        if (res && res.ok) {
          var copy = res.clone();
          caches.open(RUNTIME_CACHE).then(function (cache) { cache.put(req, copy); });
        }
        return res;
      }).catch(function () { return hit; });
      return hit || network;
    })
  );
});

self.addEventListener('message', function (event) {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
  /* v1.9.20: 앱을 열면 남은 알림 지우기를 서비스 워커 쪽에서도 한 번 더(아이폰은 앱 화면 쪽에서
     지우기가 잘 안 먹는 경우가 있어 둘 다 시도한다) */
  if (event.data && event.data.type === 'CLEAR_NOTIFICATIONS' && event.waitUntil) event.waitUntil(closeAllNotifications());
});

/* ================= 푸시 알림 ================= */

// 알림 내용은 앱이 보낸 JSON: { title, body, tag, url, icon, image }
//   image(v1.8.9): 첨부사진 미리보기 — 서버(push-photo)가 만든 HTTPS 주소만 받는다.
//   url: 알림을 누를 때 열 탭(./#tab=todo 등).
function readPushPayload(event) {
  if (!event.data) return {};
  try {
    var obj = event.data.json();
    return obj && typeof obj === 'object' ? obj : { body: String(obj) };
  } catch (e) {
    try { return { body: event.data.text() }; } catch (e2) { return {}; }
  }
}

/* 미리보기 사진 주소는 https만 허용한다(javascript:·data: 등 차단). */
function safeImageUrl(v) {
  var s = (v === null || v === undefined) ? '' : String(v).trim();
  return /^https:\/\/[^\s]+$/i.test(s) ? s : '';
}

/* ================= 탭별 알림 분기 (v1.8.20) =================
   앱이 알림 주소에 적어 보내는 탭으로 '쪽지·반응 알림'과 '다른 탭 알림'을 가른다.
   - 쪽지·반응 알림: ./#tab=notes, ./#tab=notes&n=<쪽지 id>
   - 그 외: ./#tab=todo, ./#tab=date, ./#tab=ann …
   앱이 쪽지 탭을 보며 화면에 떠 있으면 그 알림은 띄우지 않고 화면만 새로 고친다. */

function isNotesPushUrl(v) {
  return /[#&?]tab=notes(?:[&=]|$)/.test(String(v || ''));
}

/* 창이 대답하지 않아도 보조로 쓸 수 있게, 주소 해시의 탭을 읽는다. */
function tabOfUrl(v) {
  var m = /[#&?]tab=([A-Za-z]+)/.exec(String(v || ''));
  return m ? m[1] : '';
}

function appScope() {
  return (self.registration && self.registration.scope) || (self.location.origin + '/');
}

/* 우리 앱 창인지(주소가 서비스 워커의 범위 안) */
function isAppWindow(client) {
  if (!client || typeof client.url !== 'string' || !client.url) return false;
  return client.url.indexOf(appScope()) === 0;
}

var TAB_QUERY_TIMEOUT = 150; // 앱이 대답하지 않아도 이만큼만 기다린다(알림이 늦지 않게)

/* 열려 있는 창에 '지금 어느 탭을 보나' 묻고 답을 받는다(MessageChannel).
   대답이 없으면 빈 값 — 그러면 주소 해시로 보조 판단한다. */
function askActiveTab(client) {
  return new Promise(function (resolve) {
    var done = false, timer = 0;
    function finish(tab) {
      if (done) return;
      done = true;
      if (timer) { try { clearTimeout(timer); } catch (e) { /* 무시 */ } }
      resolve(tab ? String(tab) : '');
    }
    if (!client || typeof client.postMessage !== 'function' || typeof MessageChannel === 'undefined') {
      finish('');
      return;
    }
    var channel;
    try { channel = new MessageChannel(); } catch (e) { finish(''); return; }
    channel.port1.onmessage = function (ev) {
      var d = ev && ev.data;
      finish(d && d.tab ? d.tab : '');
    };
    timer = setTimeout(function () { finish(''); }, TAB_QUERY_TIMEOUT);
    try { client.postMessage({ type: 'QUERY_ACTIVE_TAB' }, [channel.port2]); }
    catch (e2) { finish(''); }
  });
}

/* v1.9.47: 열린 창에 '보고 있나·어느 탭인가'를 묻고, 대답을 받았을 때만 그 답을 돌려준다(못 받으면 null).
   askActiveTab은 대답이 없으면 주소(#tab=notes)로 짐작하는데, 아이폰이 앱을 멈춰 둔 창은 대답을 못 해서
   '채팅 보는 중'으로 잘못 보고 방금 띄운 알림을 닫아 버릴 수 있었다(알림이 가끔 안 오는 원인 후보). */
function askClientState(client) {
  return new Promise(function (resolve) {
    var done = false, timer = 0;
    function finish(v) {
      if (done) return;
      done = true;
      if (timer) { try { clearTimeout(timer); } catch (e) { /* 무시 */ } }
      resolve(v || null);
    }
    if (!client || typeof client.postMessage !== 'function' || typeof MessageChannel === 'undefined') { finish(null); return; }
    var channel;
    try { channel = new MessageChannel(); } catch (e) { finish(null); return; }
    channel.port1.onmessage = function (ev) {
      var d = ev && ev.data;
      finish(d && typeof d === 'object' ? { tab: String(d.tab || ''), visible: d.visible === true } : null);
    };
    timer = setTimeout(function () { finish(null); }, TAB_QUERY_TIMEOUT);
    try { client.postMessage({ type: 'QUERY_ACTIVE_TAB' }, [channel.port2]); }
    catch (e2) { finish(null); }
  });
}

/* v1.9.47: 받은 알림 기록 — 최근 30개를 Cache Storage 한 칸에(앱 설정 > 알림 기록에서 본다).
   알림을 띄운 뒤에 적으므로 알림이 늦어지지 않는다. 적다가 실패해도 알림과는 상관없다. */
var PUSH_LOG_CACHE = 'dory-pushlog-v1', PUSH_LOG_KEY = './__pushlog', PUSH_LOG_MAX = 30;
function pushLog(entry) {
  if (!self.caches || typeof caches.open !== 'function') return Promise.resolve(null);
  return caches.open(PUSH_LOG_CACHE).then(function (c) {
    return c.match(PUSH_LOG_KEY).then(function (r) { return r ? r.json() : []; }).then(null, function () { return []; }).then(function (list) {
      list = Array.isArray(list) ? list : [];
      list.push(entry);
      return c.put(PUSH_LOG_KEY, new Response(JSON.stringify(list.slice(-PUSH_LOG_MAX)), { headers: { 'Content-Type': 'application/json' } }));
    });
  }).then(null, function () { return null; });
}

/* 알림을 띄운다. options를 모르는 브라우저·권한이 꺼진 기기에서 거절돼도
   처리되지 않은 거절로 남지 않게 조용히 삼킨다(v1.8.10). */
function showBoardNotification(title, options) {
  /* v1.9.19: 꾸밈 옵션 때문에 거절되면(사파리 등) 꼭 필요한 것만 넣어 한 번 더 띄운다.
     아이폰은 알림을 못 띄운 푸시가 몇 번 쌓이면 구독을 끊어 버리므로, 어떻게든 하나는 띄워야 한다. */
  return self.registration.showNotification(title, options).then(null, function () {
    var plain = { body: options && options.body, tag: options && options.tag, data: options && options.data, icon: options && options.icon };
    return self.registration.showNotification(title, plain).then(null, function () { return null; });
  });
}

/* v1.9.19: 애플(아이폰·아이패드·맥 사파리) 푸시인지.
   애플은 '조용한 푸시'를 허락하지 않는다 — 푸시를 받고 알림을 띄우지 않으면(3번쯤) 그 기기의 구독을
   끊어 버리고, 서버에는 계속 '보냈음(201)'처럼 답해서 알 수도 없다. 그래서 애플에서는 늘 알림을 띄운다.
   (홈 화면 앱의 서비스 워커 UA에는 'Safari'가 없을 수 있어 AppleWebKit + 기기 이름으로 본다) */
function isApplePush() {
  var ua = String((self.navigator && self.navigator.userAgent) || '');
  return /iPhone|iPad|iPod|Macintosh/.test(ua) && /AppleWebKit/.test(ua) && !/Chrome|Chromium|CriOS|Edg|OPR|Android|Firefox|FxiOS/.test(ua);
}

/* 애플에서 채팅 탭을 보고 있을 때: 알림은 띄우되(구독 유지) 바로 닫는다. */
function closeTagged(tag) {
  if (!tag || !self.registration || typeof self.registration.getNotifications !== 'function') return Promise.resolve(null);
  return self.registration.getNotifications({ tag: tag }).then(function (list) {
    Array.prototype.forEach.call(list || [], function (n) { try { n.close(); } catch (e) { /* 무시 */ } });
    return null;
  }).then(null, function () { return null; });
}

/* 알림이 왔을 때: 앱 창이 보이고 그 창이 쪽지 탭을 보고 있으면
   (그리고 이 알림도 쪽지·반응 알림이면) 알림을 띄우지 않고 화면만 새로 고친다. */
function deliverPush(title, options, url) {
  var notesPush = isNotesPushUrl(url);
  if (isApplePush()) return deliverPushApple(title, options, url, notesPush);
  return self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (list) {
    var visible = (list || []).filter(function (c) {
      return isAppWindow(c) && c.visibilityState === 'visible';
    });
    if (!visible.length) return showBoardNotification(title, options).then(function () { return { act: '띄움' }; });
    return Promise.all(visible.map(function (c) {
      return askActiveTab(c).then(function (tab) {
        return { client: c, tab: tab || tabOfUrl(c.url) };
      });
    })).then(function (info) {
      var onNotes = false;
      for (var i = 0; i < info.length; i++) if (info[i].tab === 'notes') onNotes = true;
      /* 화면이 떠 있으면 늘 알린다: 폴링(5초)을 기다리지 않고 바로 최신으로. */
      for (var j = 0; j < info.length; j++) {
        try { info[j].client.postMessage({ type: 'PUSH_RECEIVED', url: url }); }
        catch (e) { /* 닫힌 창 */ }
      }
      if (notesPush && onNotes) return { act: '안 띄움(채팅 보는 중)', v: info.length }; // 쪽지 탭을 보고 있음 → 알림 없이 화면만
      return showBoardNotification(title, options).then(function () { return { act: '띄움', v: info.length }; });
    });
  }).then(null, function () { return showBoardNotification(title, options).then(function () { return { act: '띄움(오류 뒤)' }; }); });
}

/* v1.9.19: 애플 — 먼저 알림부터 띄우고(늦지 않게), 그다음 열린 창에 알린다.
   채팅 탭을 보고 있고 이 알림이 채팅 알림이면 띄운 알림을 곧바로 닫는다. */
function deliverPushApple(title, options, url, notesPush) {
  var out = { act: '띄움' };
  return showBoardNotification(title, options).then(function () {
    return self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  }).then(function (list) {
    var visible = (list || []).filter(function (c) { return isAppWindow(c) && c.visibilityState === 'visible'; });
    out.v = visible.length;
    visible.forEach(function (c) { try { c.postMessage({ type: 'PUSH_RECEIVED', url: url }); } catch (e) { /* 닫힌 창 */ } });
    if (!notesPush || !visible.length) return out;
    /* v1.9.47: 창이 '보고 있음 + 채팅 탭'이라고 직접 대답했을 때만 닫는다. 대답이 없으면(멈춘 창) 닫지 않는다. */
    return Promise.all(visible.map(askClientState)).then(function (states) {
      var watching = states.some(function (st) { return st && st.visible && st.tab === 'notes'; });
      if (watching) return closeTagged(options && options.tag).then(function () { out.act = '띄운 뒤 닫음(채팅 보는 중)'; return out; });
      if (states.some(function (st) { return !st; })) out.act = '띄움(창이 대답 안 함 — 예전엔 닫혔을 수 있음)';
      return out;
    });
  }).then(null, function () { return out; });
}

/* v1.9.21: 채팅 알림 하나로 합치기(카톡처럼)
   채팅 알림(tag 'dory-notes')이 아직 떠 있으면 그 내용 뒤에 새 채팅을 붙여 하나로 다시 띄운다.
     제목: '💬 모고도리 · 새 채팅 3개' / 본문: 최근 채팅 4줄(오래된 것부터) / 사진은 마지막 채팅 것만
   같은 tag라 안드로이드는 앞 알림이 새 알림으로 바뀐다. 아이폰은 tag로 바꾸기가 불완전해서
   앞 알림을 직접 닫아 보고(안 닫히면 iOS가 같은 앱 알림으로 묶어 보여 준다), 맨 위 알림에 전부 담긴다.
   앱을 열면 알림을 지우므로 그다음 채팅부터 다시 1개로 시작한다. */
var CHAT_TAG = 'dory-notes', CHAT_KEEP = 6, CHAT_SHOW = 4;
function mergeChat(title, options) {
  if (!options || options.tag !== CHAT_TAG || !self.registration || typeof self.registration.getNotifications !== 'function') return Promise.resolve(title);
  var line = String(options.body || '').replace(/\s+/g, ' ').slice(0, 90);
  var head = String(title || '').replace(/\s*·\s*(새 채팅|답장|위치|사진).*$/, ''); // '💬 모고도리'
  return self.registration.getNotifications({ tag: CHAT_TAG }).then(function (list) {
    var prev = null;
    Array.prototype.forEach.call(list || [], function (n) {
      var d = n && n.data;
      if (d && Array.isArray(d.lines) && (!prev || (d.count || 0) > (prev.count || 0))) prev = d;
    });
    var lines = (prev ? prev.lines.slice() : []).concat([line]).slice(-CHAT_KEEP);
    var count = (prev ? Number(prev.count) || prev.lines.length : 0) + 1;
    options.data = options.data || {};
    options.data.lines = lines;
    options.data.count = count;
    if (count < 2) return title;
    options.body = lines.slice(-CHAT_SHOW).join('\n') + (count > CHAT_SHOW ? '\n…' : '');
    Array.prototype.forEach.call(list || [], function (n) { try { n.close(); } catch (e) { /* 무시 */ } }); // 아이폰 대비
    return (head || '💬 채팅') + ' · 새 채팅 ' + count + '개';
  }).then(null, function () { return title; });
}

/* v1.9.48: 같은 알림이 두 번 온 것인지.
   보낸 폰은 서버 대답을 못 받으면 못 간 줄 알고 다시 보내는데, 실제로는 이미 간 경우가 있다(그러면 같은 알림이 2개).
   · 채팅·반응: 주소의 채팅 id + 제목 + 본문이 같으면 같은 알림(하루 안)
   · 할 일·데이트 등: 제목 + 본문이 같으면 같은 알림(10분 안)
   · 채팅 id가 없는 채팅 알림(예전 버전이 보낸 것)은 'ㅋㅋ' 두 번처럼 진짜 두 번일 수 있어 가리지 않는다 */
var pushSeen = {}; // 열쇠 → 그 알림을 처리한 약속(두 개가 한꺼번에 왔을 때)
function pushKey(title, body, url) {
  var hasId = /[#&?]n=[A-Za-z0-9_-]+/.test(String(url || ''));
  if (isNotesPushUrl(url) && !hasId) return '';
  var s = [url, title, body].join('\n'), h1 = 5381, h2 = 52711;
  for (var i = 0; i < s.length; i++) { var c = s.charCodeAt(i); h1 = ((h1 * 33) ^ c) >>> 0; h2 = ((h2 * 31) + c) >>> 0; }
  return (hasId ? 'n' : 'x') + h1.toString(36) + h2.toString(36);
}
function pushWasShown(key) {
  if (!key || !self.caches || typeof caches.open !== 'function') return Promise.resolve(false);
  var look = caches.open(PUSH_LOG_CACHE).then(function (c) { return c.match(PUSH_LOG_KEY); }).then(function (r) { return r ? r.json() : []; }).then(function (list) {
    var since = Date.now() - (key.charAt(0) === 'n' ? 24 * 3600 * 1000 : 10 * 60 * 1000);
    return Array.isArray(list) && list.some(function (e) { return e && e.k === key && Number(e.t) >= since; });
  }).then(null, function () { return false; });
  // 저장소가 느려도 알림이 늦지 않게 0.3초만 기다린다
  return Promise.race([look, new Promise(function (resolve) { setTimeout(function () { resolve(false); }, 300); })]);
}
/* 두 번째 것도 '띄우기'는 한다(아이폰은 알림 없는 푸시가 쌓이면 구독을 끊고, 크롬은 엉뚱한 기본 알림을 띄운다).
   앞 알림이 떠 있으면 그 내용 그대로 소리 없이 다시, 이미 본 뒤면 띄우자마자 닫는다. */
function showDuplicate(title, options) {
  var has = self.registration && typeof self.registration.getNotifications === 'function';
  return (has ? self.registration.getNotifications({ tag: options.tag }) : Promise.resolve([])).then(null, function () { return []; }).then(function (list) {
    var prev = list && list.length ? list[list.length - 1] : null;
    var o = {};
    Object.keys(options).forEach(function (k) { o[k] = options[k]; });
    o.renotify = false; o.silent = true; delete o.vibrate; // silent와 vibrate를 같이 주면 크롬이 거절한다
    if (prev) {
      o.body = prev.body || o.body;
      o.data = prev.data || o.data;
      title = prev.title || title;
      Array.prototype.forEach.call(list, function (n) { try { n.close(); } catch (e) { /* 무시 */ } });
    }
    return showBoardNotification(title, o).then(function () { return prev ? null : closeTagged(options.tag); });
  }).then(function () { return { act: '두 번째 온 같은 알림(더하지 않음)' }; });
}

self.addEventListener('push', function (event) {
  var data = readPushPayload(event);
  var title = data.title || '도리 보드';
  var body = data.body || '새 소식이 있어요';
  var tag = data.tag || 'dory-board';
  var url = data.url || './';

  var options = {
    body: body,
    icon: data.icon || './icon-192.png?v=18',
    badge: './badge-96.png?v=23',
    tag: tag,
    renotify: true,
    // 보통 새 채팅은 예전처럼 채팅 맨 아래로 연다(채팅 id는 같은 알림인지 볼 때만 쓴다)
    data: { url: isNotesPushUrl(url) && /· 새 채팅$/.test(title) ? './#tab=notes' : url },
    vibrate: [80, 40, 80],
    lang: 'ko',
    /* v1.8.9: 안드로이드 알림의 '열기' 버튼. actions를 모르는 브라우저(iOS 사파리 포함)는
       이 항목을 조용히 무시하므로 알림 자체는 그대로 뜬다. */
    actions: [{ action: 'open', title: '열기' }]
  };

  // 사진이 있는 항목만 미리보기를 붙인다(없으면 image 키 자체를 넣지 않음).
  var image = safeImageUrl(data.image);
  if (image) options.image = image;

  /* v1.8.20: 쪽지 탭을 보고 있으면 쪽지 알림은 띄우지 않고 화면만 맞춘다(deliverPush).
     v1.9.21: 채팅 알림은 아직 안 본 앞 알림과 하나로 합친다(mergeChat). */
  var got = Date.now();
  var key = pushKey(title, body, url); // v1.9.48
  var before = key && pushSeen[key];
  var work = (before ? before.then(function () { return true; }) : pushWasShown(key)).then(function (dup) {
    if (dup) return showDuplicate(title, options);
    return mergeChat(title, options).then(function (t) { return deliverPush(t, options, url); });
  });
  if (key && !before) {
    pushSeen[key] = work.then(null, function () { return null; });
    setTimeout(function () { delete pushSeen[key]; }, 60000); // 그 뒤로는 기록(pushLog)으로 본다
  }
  event.waitUntil(work.then(function (r) {
    return pushLog({ k: key, t: got, title: String(title).slice(0, 40) + (body ? ' "' + String(body).replace(/\s+/g, ' ').slice(0, 20) + '"' : ''), act: (r && r.act) || '띄움', v: (r && r.v) || 0 }); // v1.9.47 (본문은 합치기 전 이번 알림 것)
  }));
});

/* 남아 있던 알림을 모두 닫는다(한 번 보면 이전 알림은 지운다). */
function closeAllNotifications() {
  if (!self.registration || typeof self.registration.getNotifications !== 'function') return Promise.resolve(0);
  return self.registration.getNotifications().then(function (list) {
    var n = 0;
    Array.prototype.forEach.call(list || [], function (item) {
      if (!item || typeof item.close !== 'function') return;
      try { item.close(); n++; } catch (e) { /* 이미 닫힘 */ }
    });
    return n;
  }).then(null, function () { return 0; });
}

self.addEventListener('notificationclick', function (event) {
  event.notification.close();
  // 버튼(actions)을 눌렀는지, 알림 본문을 눌렀는지와 관계없이 같은 탭으로 연다.
  var target = (event.notification.data && event.notification.data.url) || './';

  /* v1.8.10: 알림에 실린 주소는 우리 앱(같은 주소) 안만 연다.
     payload가 이상해도 javascript:·다른 사이트로 넘어가지 않고 앱 첫 화면을 연다. */
  function resolveTarget(raw) {
    var scope = self.registration.scope;
    try {
      var u = new URL(String(raw || './'), scope);
      if (u.origin === self.location.origin) return u.href;
    } catch (e) { /* 아래 기본값 */ }
    return scope;
  }

  function openOrFocus() {
    var absolute = resolveTarget(target);

    return self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (list) {
      for (var i = 0; i < list.length; i++) {
        var client = list[i];
        if (client.url && client.url.indexOf(self.registration.scope) === 0) {
          if ('navigate' in client) {
            client.navigate(absolute).catch(function () { return null; });
          }
          if ('focus' in client) return client.focus();
          return null;
        }
      }
      if (self.clients.openWindow) return self.clients.openWindow(absolute);
      return null;
    });
  }

  event.waitUntil(closeAllNotifications().then(openOrFocus));
});

// 브라우저가 구독을 갱신/폐기했을 때: 열려 있는 앱에 알려 다시 구독하게 합니다.
self.addEventListener('pushsubscriptionchange', function (event) {
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (list) {
      list.forEach(function (client) {
        client.postMessage({ type: 'PUSH_SUBSCRIPTION_CHANGED' });
      });
      return null;
    })
  );
});
