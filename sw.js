/* 도리 보드 — Service Worker
   앱 껍데기는 캐시 우선(stale-while-revalidate), 화면 이동은 네트워크 우선 후 캐시.
   Supabase API(다른 도메인) 요청은 절대 캐시하지 않습니다.
   푸시(push) 알림 표시와 알림 클릭 시 앱 열기를 담당합니다. */
'use strict';

var VERSION = 'v1.8.12';
var STATIC_CACHE = 'couple-board-static-' + VERSION;
var RUNTIME_CACHE = 'couple-board-runtime-' + VERSION;

var PRECACHE = [
  './',
  './index.html',
  './styles.css?v=31',
  './core.js?v=31',
  './app.js?v=31',
  './manifest.json',
  './badge-96.png?v=23',
  './logo-72.png?v=18',
  './icon-192.png?v=18',
  './icon-512.png?v=18',
  './icon-maskable-512.png?v=18',
  './apple-touch-icon.png?v=18',
  './favicon-32.png?v=18'
];

/* vendor/heic2any.min.js(약 1.4MB)는 HEIC 사진을 고를 때만 받는다.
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
        if (key !== STATIC_CACHE && key !== RUNTIME_CACHE) return caches.delete(key);
        return null;
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (req.method !== 'GET') return;

  var url;
  try { url = new URL(req.url); } catch (e) { return; }
  if (url.origin !== self.location.origin) return; // Supabase·Open-Meteo(날씨) 등 외부 요청은 그대로 통과(network-only)

  // 화면 이동: 네트워크 우선, 실패하면 캐시된 index.html
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req).then(function (res) {
        var copy = res.clone();
        caches.open(RUNTIME_CACHE).then(function (cache) { cache.put(req, copy); });
        return res;
      }).catch(function () {
        return caches.match(req).then(function (hit) {
          return hit || caches.match('./index.html') || caches.match('./');
        });
      })
    );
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
    data: { url: url },
    vibrate: [80, 40, 80],
    lang: 'ko',
    /* v1.8.9: 안드로이드 알림의 '열기' 버튼. actions를 모르는 브라우저(iOS 사파리 포함)는
       이 항목을 조용히 무시하므로 알림 자체는 그대로 뜬다. */
    actions: [{ action: 'open', title: '열기' }]
  };

  // 사진이 있는 항목만 미리보기를 붙인다(없으면 image 키 자체를 넣지 않음).
  var image = safeImageUrl(data.image);
  if (image) options.image = image;

  /* v1.8.10: options(actions·vibrate·image)를 받지 못하는 브라우저나 권한이 꺼진 기기에서
     showNotification이 거절되면 핸들러가 처리되지 않은 거절로 남는다. 알림만 못 뜨고
     서비스 워커는 계속 살아 있도록 조용히 끝낸다. */
  event.waitUntil(
    self.registration.showNotification(title, options).then(null, function () {
      return null;
    })
  );
});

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

  event.waitUntil(openOrFocus());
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
