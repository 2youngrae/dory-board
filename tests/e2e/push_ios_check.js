/* v1.9.19: 아이폰 알림이 끊기던 문제 점검
   1) sw.js(가짜 서비스 워커 환경, node vm): 애플이면 채팅 탭을 보고 있어도 알림을 꼭 띄운다(띄운 뒤 닫음),
      안드로이드는 예전처럼 띄우지 않음, 꾸밈 옵션이 거절되면 꼭 필요한 것만으로 다시 띄움.
   2) app.js(헤드리스 크로미움 + 가짜 서비스 워커·푸시): 켜 둔 기기인데 구독이 사라졌으면
      권한이 있으면 조용히 다시 구독해 서버에 적고 옛 주소는 지움, 권한이 없으면 '다시 켜 주세요' 안내,
      일부러 끈 기기는 건드리지 않음, 구독 주소가 바뀌었으면 바로 다시 적음.
   node tests/e2e/push_ios_check.js <저장소> <스크린샷 접두사> */
const { chromium } = require('playwright'); const http = require('http'), fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = process.argv[2] || '.', OUT = process.argv[3] || '/tmp/push';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const res = []; const ok = (c, n, x) => { res.push(!!c); console.log((c ? 'ok   ' : 'FAIL ') + n + (x ? '  ' + x : '')); };

const IPHONE_APP = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';
const MAC_SAFARI = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15';
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; SM-S921N) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
const MAC_CHROME = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

/* ---------- 1) sw.js ---------- */
async function swPush(ua, opts) {
  opts = opts || {};
  const shown = [], closed = [], posted = [];
  const listeners = {};
  const clientWin = {
    url: 'https://app.test/#tab=' + (opts.tab || 'notes'), visibilityState: opts.visible === false ? 'hidden' : 'visible',
    postMessage(msg, ports) {
      posted.push(msg && msg.type);
      // 앱(replyActiveTab)처럼 { visible, tab }으로 대답. noReply면 아이폰이 멈춰 둔 창처럼 대답하지 않는다(v1.9.47)
      if (msg && msg.type === 'QUERY_ACTIVE_TAB' && ports && ports[0] && !opts.noReply) setTimeout(() => ports[0].postMessage({ visible: opts.replyVisible !== false, tab: opts.tab || 'notes' }), 5);
    }
  };
  let failFirst = !!opts.failRich;
  const notes = [];
  const store = opts.store || {}; // v1.9.47: 받은 알림 기록(Cache Storage 흉내)
  const self = {
    navigator: { userAgent: ua }, location: { origin: 'https://app.test' },
    registration: {
      scope: 'https://app.test/',
      showNotification(title, o) {
        if (failFirst && o && o.actions) { failFirst = false; return Promise.reject(new TypeError('bad option')); }
        shown.push({ title, o }); const n = { tag: o && o.tag, close() { closed.push(this.tag); } }; notes.push(n); return Promise.resolve();
      },
      getNotifications(f) { return Promise.resolve(notes.filter(n => !f || !f.tag || n.tag === f.tag)); }
    },
    clients: { matchAll: () => Promise.resolve(opts.noClient ? [] : [clientWin]), claim: () => Promise.resolve() },
    addEventListener(t, fn) { listeners[t] = fn; }, skipWaiting() {}, caches: {}
  };
  const ctx = { self, setTimeout, clearTimeout, MessageChannel, URL, Promise, console, Response, caches: { open: (name) => Promise.resolve({ addAll: () => Promise.resolve(), put(k, resp) { return resp.text().then(t => { store[name + '|' + k] = t; }); }, match: (k) => Promise.resolve(store[name + '|' + k] ? new Response(store[name + '|' + k]) : null) }), keys: () => Promise.resolve([]), match: () => Promise.resolve(null) }, fetch: () => Promise.reject(new Error('x')) };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8'), ctx);
  let wait = null;
  listeners.push({ data: { json: () => ({ title: '도리', body: '안녕', tag: 'dory-note', url: opts.url || './#tab=notes&n=1' }) }, waitUntil(p) { wait = p; } });
  await wait; await sleep(30);
  return { shown, closed, posted, store };
}

/* v1.9.48: 같은 알림이 두 번 온 경우·대답 없는 망 */
async function swDup(ua, steps, opts) {
  opts = opts || {};
  const listeners = {}, notes = [], shown = [], store = {};
  const self = { navigator: { userAgent: ua }, location: { origin: 'https://app.test' },
    registration: { scope: 'https://app.test/',
      showNotification(title, o) { shown.push({ title, silent: !!o.silent }); for (let i = notes.length - 1; i >= 0; i--) if (notes[i].tag === o.tag) notes.splice(i, 1); notes.push({ title, body: o.body, tag: o.tag, data: o.data, close() { const k = notes.indexOf(this); if (k >= 0) notes.splice(k, 1); } }); return new Promise(r => setTimeout(r, 10)); },
      getNotifications(f) { return Promise.resolve(notes.filter(n => !f || !f.tag || n.tag === f.tag)); } },
    clients: { matchAll: () => Promise.resolve([]) }, addEventListener(t, fn) { listeners[t] = fn; }, skipWaiting() {}, caches: {} };
  const ctx = { self, setTimeout, clearTimeout, MessageChannel, URL, Promise, console, Response, fetch: opts.fetch || (() => Promise.reject(new Error('x'))),
    caches: { open: n => Promise.resolve({ put(k, r) { return typeof k === 'string' ? r.text().then(t => { store[k] = t; }) : Promise.resolve(); }, match: k => Promise.resolve(store[k] ? new Response(store[k]) : null) }), keys: () => Promise.resolve([]), match: k => Promise.resolve(opts.saved && k === './index.html' ? new Response('저장본') : undefined) } };
  ctx.globalThis = ctx; vm.createContext(ctx); vm.runInContext(fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8'), ctx);
  if (opts.nav) { let out = null; const t0 = Date.now(); listeners.fetch({ request: { method: 'GET', mode: 'navigate', url: 'https://app.test/' }, respondWith(p) { out = p; }, waitUntil() {} });
    try { const r = await out; return { text: await r.text(), ms: Date.now() - t0 }; } catch (e) { return { err: String(e), ms: Date.now() - t0 }; } }
  const waits = [];
  for (const p of steps) {
    if (p === 'READ') { await Promise.all(waits); notes.length = 0; continue; }
    if (p === 'RESTART') { await Promise.all(waits); vm.runInContext('pushSeen = {};', ctx); continue; }
    listeners.push({ data: { json: () => p }, waitUntil(x) { waits.push(x); } }); if (!opts.together) await waits[waits.length - 1];
  }
  await Promise.all(waits);
  return { shown, notes };
}

async function swClear() {
  const listeners = {}, notes = [{ close() { notes.closed = (notes.closed || 0) + 1; } }, { close() { notes.closed = (notes.closed || 0) + 1; } }];
  const self = { navigator: { userAgent: IPHONE_APP }, location: { origin: 'https://app.test' }, registration: { scope: 'https://app.test/', getNotifications: () => Promise.resolve(notes) }, clients: { matchAll: () => Promise.resolve([]) }, addEventListener(t, fn) { listeners[t] = fn; }, skipWaiting() {} };
  const ctx = { self, setTimeout, clearTimeout, MessageChannel, URL, Promise, console, caches: { open: () => Promise.resolve({}), keys: () => Promise.resolve([]) }, fetch: () => Promise.reject(new Error('x')) };
  ctx.globalThis = ctx; vm.createContext(ctx); vm.runInContext(fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8'), ctx);
  let wait = null; listeners.message({ data: { type: 'CLEAR_NOTIFICATIONS' }, waitUntil(p) { wait = p; } }); await wait;
  return notes.closed || 0;
}

async function swSeq(ua, pushes, opts) {
  opts = opts || {};
  const listeners = {}, notes = [], shown = [];
  const self = { navigator: { userAgent: ua }, location: { origin: 'https://app.test' },
    registration: { scope: 'https://app.test/',
      showNotification(title, o) { shown.push({ title, o: JSON.parse(JSON.stringify(o)) }); for (let i = notes.length - 1; i >= 0; i--) if (opts.replace && notes[i].tag === o.tag) notes.splice(i, 1); notes.push({ tag: o.tag, data: JSON.parse(JSON.stringify(o.data || {})), close() { const k = notes.indexOf(this); if (k >= 0 && !opts.sticky) notes.splice(k, 1); } }); return Promise.resolve(); },
      getNotifications(f) { return Promise.resolve(notes.filter(n => !f || !f.tag || n.tag === f.tag)); } },
    clients: { matchAll: () => Promise.resolve([]) }, addEventListener(t, fn) { listeners[t] = fn; }, skipWaiting() {} };
  const ctx = { self, setTimeout, clearTimeout, MessageChannel, URL, Promise, console, caches: { open: () => Promise.resolve({}), keys: () => Promise.resolve([]) }, fetch: () => Promise.reject(new Error('x')) };
  ctx.globalThis = ctx; vm.createContext(ctx); vm.runInContext(fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8'), ctx);
  for (const p of pushes) {
    if (p === 'CLEAR') { let w = null; listeners.message({ data: { type: 'CLEAR_NOTIFICATIONS' }, waitUntil(x) { w = x; } }); await w; continue; }
    let wait = null; listeners.push({ data: { json: () => p }, waitUntil(x) { wait = x; } }); await wait;
  }
  return { shown, notes };
}

/* ---------- 2) app.js: 가짜 서비스 워커·푸시 ---------- */
function initFake(sc) {
  return `(() => {
    const SC = ${JSON.stringify(sc)};
    window.__calls = []; window.__subscribeCalls = 0;
    const mkSub = ep => ({ endpoint: ep, toJSON: () => ({ endpoint: ep, keys: { p256dh: 'BPfake', auth: 'authfake' } }), unsubscribe: () => Promise.resolve(true) });
    let cur = SC.sub ? mkSub(SC.sub) : null;
    const pm = {
      getSubscription: () => Promise.resolve(cur),
      subscribe: () => { window.__subscribeCalls++; if (SC.subscribeFails) return Promise.reject(Object.assign(new Error('gesture'), { name: 'NotAllowedError' })); cur = mkSub(SC.newEp); return Promise.resolve(cur); }
    };
    const reg = { active: { postMessage() {} }, pushManager: pm, update: () => Promise.resolve(), addEventListener() {}, showNotification: () => Promise.resolve(), getNotifications: () => Promise.resolve([]), scope: location.origin + '/' };
    const fakeSW = { register: () => Promise.resolve(reg), ready: Promise.resolve(reg), controller: null, addEventListener() {}, removeEventListener() {}, getRegistration: () => Promise.resolve(reg), getRegistrations: () => Promise.resolve([reg]), startMessages() {} };
    Object.defineProperty(Navigator.prototype, 'serviceWorker', { get: () => fakeSW, configurable: true });
    if (!window.PushManager) window.PushManager = function () {};
    Object.defineProperty(Navigator.prototype, 'standalone', { get: () => true, configurable: true });
    Object.defineProperty(Notification, 'permission', { get: () => SC.perm, configurable: true });
    localStorage.setItem('couple-board:config:v1', JSON.stringify({ user: '모고도리', userManual: true, supa: { url: 'https://fake.supabase.co', key: 'eyJfake', room: 'mogo-dori' } }));
    localStorage.setItem('couple-board:data:v1', JSON.stringify({ shopping: [], plans: [], anniversaries: [], notes: [] }));
    for (const k in SC.ls) { if (SC.ls[k] === null) localStorage.removeItem(k); else localStorage.setItem(k, SC.ls[k]); }
  })();`;
}

(async () => {
  // ---- v1.9.48: 같은 알림 두 번
  { const P = (id, body, x) => Object.assign({ title: '💬 도리 · 새 채팅', body, tag: 'dory-notes', url: './#tab=notes&n=' + id }, x);
    for (const [nm, ua] of [['아이폰', IPHONE_APP], ['갤럭시', ANDROID]]) {
      let d = await swDup(ua, [P('a', '안녕'), 'RESTART', P('a', '안녕')]);
      ok(d.notes.length === 1 && d.notes[0].title === '💬 도리 · 새 채팅' && d.shown.length === 2 && d.shown[1].silent, `sw ${nm}: 같은 알림이 두 번 오면 하나로(소리 없이, 개수 그대로)`, JSON.stringify(d.shown));
      d = await swDup(ua, [P('a', '안녕'), P('a', '안녕')], { together: true });
      ok(d.notes.length === 1 && d.notes[0].title === '💬 도리 · 새 채팅', `sw ${nm}: 두 개가 한꺼번에 와도 하나로`, JSON.stringify(d.notes.map(n => n.title)));
      d = await swDup(ua, [P('a', '안녕'), P('b', '뭐해'), P('a', '안녕')]);
      ok(d.notes.length === 1 && /새 채팅 2개$/.test(d.notes[0].title) && d.notes[0].body === '안녕\n뭐해', `sw ${nm}: 합쳐진 알림 뒤에 앞 것이 또 와도 2개 그대로`, JSON.stringify(d.notes.map(n => [n.title, n.body])));
      d = await swDup(ua, [P('a', '안녕'), 'READ', P('a', '안녕')]);
      ok(d.notes.length === 0 && d.shown.length === 2, `sw ${nm}: 이미 본 뒤 또 오면 띄웠다가 바로 닫음`);
      d = await swDup(ua, [P('a', 'ㅋㅋ'), P('b', 'ㅋㅋ')]);
      ok(/새 채팅 2개$/.test(d.notes[0].title), `sw ${nm}: 글자가 같아도 다른 채팅이면 둘 다 셈`);
      d = await swDup(ua, [P('a', 'ㅋㅋ', { url: './#tab=notes' }), P('b', 'ㅋㅋ', { url: './#tab=notes' })]);
      ok(/새 채팅 2개$/.test(d.notes[0].title), `sw ${nm}: 예전 버전이 보낸(채팅 id 없는) 알림은 가리지 않음`);
    }
    let d = await swDup(ANDROID, [P('a', '안녕')]);
    ok(d.notes[0].data.url === './#tab=notes', 'sw: 보통 새 채팅을 누르면 예전처럼 채팅 맨 아래');
    d = await swDup(ANDROID, [P('a', '그래', { title: '💬 도리 · 답장' })]);
    ok(d.notes[0].data.url === './#tab=notes&n=a', 'sw: 답장을 누르면 그 채팅으로');
    const hang = () => new Promise(() => {});
    let n = await swDup(ANDROID, [], { nav: true, saved: true, fetch: hang });
    ok(n.text === '저장본' && n.ms >= 2400 && n.ms < 3500, 'sw: 대답 없는 망이면 2.5초 뒤 저장한 화면', JSON.stringify(n));
    n = await swDup(ANDROID, [], { nav: true, saved: true, fetch: () => Promise.reject(new Error('off')) });
    ok(n.text === '저장본' && n.ms < 500, 'sw: 끊겼으면 바로 저장한 화면', JSON.stringify(n));
    n = await swDup(ANDROID, [], { nav: true, saved: true, fetch: () => Promise.resolve(new Response('고장', { status: 503 })) });
    ok(n.text === '저장본', 'sw: 서버 고장(503)이면 저장한 화면', JSON.stringify(n));
    n = await swDup(ANDROID, [], { nav: true, saved: true, fetch: () => Promise.resolve(new Response('새 화면')) });
    ok(n.text === '새 화면', 'sw: 잘 되면 새 화면');
    n = await swDup(ANDROID, [], { nav: true, fetch: () => new Promise(r => setTimeout(() => r(new Response('늦은 화면')), 2900)) });
    ok(n.text === '늦은 화면', 'sw: 저장한 화면이 없으면 끝까지 기다림', JSON.stringify(n)); }
  // ---- sw.js
  let r = await swPush(IPHONE_APP, { tab: 'notes' });
  ok(r.shown.length === 1 && r.closed.length === 1, 'sw 아이폰: 채팅 탭을 보고 있어도 알림을 띄우고(구독 유지) 바로 닫음', JSON.stringify({ s: r.shown.length, c: r.closed.length }));
  ok(r.posted.indexOf('PUSH_RECEIVED') >= 0, 'sw 아이폰: 화면에도 알림');
  r = await swPush(IPHONE_APP, { tab: 'shopping' });
  ok(r.shown.length === 1 && r.closed.length === 0, 'sw 아이폰: 다른 탭이면 알림 그대로');
  r = await swPush(IPHONE_APP, { visible: false });
  ok(r.shown.length === 1 && r.closed.length === 0, 'sw 아이폰: 화면이 꺼져 있으면 알림 그대로');
  r = await swPush(MAC_SAFARI, { tab: 'notes' });
  ok(r.shown.length === 1, 'sw 맥 사파리도 애플: 늘 띄움');
  r = await swPush(ANDROID, { tab: 'notes' });
  ok(r.shown.length === 0 && r.posted.indexOf('PUSH_RECEIVED') >= 0, 'sw 안드로이드: 채팅 탭을 보면 예전처럼 화면만(알림 없음)');
  r = await swPush(ANDROID, { tab: 'shopping' });
  ok(r.shown.length === 1, 'sw 안드로이드: 다른 탭이면 알림');
  r = await swPush(MAC_CHROME, { tab: 'notes' });
  ok(r.shown.length === 0, 'sw 맥 크롬은 애플 푸시가 아님');
  r = await swPush(IPHONE_APP, { tab: 'shopping', failRich: true });
  ok(r.shown.length === 1 && !r.shown[0].o.actions && r.shown[0].o.body === '안녕', 'sw: 꾸밈 옵션이 거절되면 꼭 필요한 것만으로 다시 띄움');
  r = await swPush(ANDROID, { tab: 'shopping', failRich: true });
  ok(r.shown.length === 1, 'sw 안드로이드도 다시 띄움');
  // v1.9.47: 아이폰이 멈춰 둔 창(대답 없음 · 주소는 #tab=notes)이면 닫지 않는다 — 예전엔 주소만 보고 닫았다
  r = await swPush(IPHONE_APP, { tab: 'notes', noReply: true });
  ok(r.shown.length === 1 && r.closed.length === 0, 'v1.9.47 sw 아이폰: 창이 대답하지 않으면(멈춘 앱) 알림을 닫지 않음', JSON.stringify({ s: r.shown.length, c: r.closed.length }));
  r = await swPush(IPHONE_APP, { tab: 'notes', replyVisible: false });
  ok(r.shown.length === 1 && r.closed.length === 0, 'v1.9.47 sw 아이폰: 창이 "안 보고 있음"이라고 하면 닫지 않음');
  // 받은 알림 기록
  const st = {};
  await swPush(IPHONE_APP, { tab: 'notes', store: st });
  await swPush(IPHONE_APP, { tab: 'notes', noReply: true, store: st, url: './#tab=notes&n=2' });
  await swPush(ANDROID, { tab: 'shopping', store: st, url: './#tab=notes&n=3' });
  const log = JSON.parse(st['dory-pushlog-v1|./__pushlog'] || '[]');
  ok(log.length === 3 && log[0].act.indexOf('닫음') >= 0 && log[1].act.indexOf('대답 안 함') >= 0 && log[2].act === '띄움' && log.every(e => e.t > 0 && e.title === '도리 "안녕"'),
    'v1.9.47 sw: 받은 알림 기록(띄움 · 띄운 뒤 닫음 · 창이 대답 안 함)', JSON.stringify(log.map(e => e.act)));
  {
    const big = {}; for (let i = 0; i < 33; i++) await swPush(ANDROID, { tab: 'shopping', store: big, url: './#tab=notes&n=b' + i });
    ok(JSON.parse(big['dory-pushlog-v1|./__pushlog']).length === 30, 'v1.9.47 sw: 기록은 최근 30개만');
  }

  {
    const r2 = await swClear();
    ok(r2 === 2, 'sw: 앱이 지우라고 하면 서비스 워커가 남은 알림을 닫음', String(r2));
  }
  // ---- v1.9.21: 채팅 알림 하나로 합치기
  {
    const chat = (b) => ({ title: '💬 모고도리 · 새 채팅', body: b, tag: 'dory-notes', url: './#tab=notes&n=' + b });
    let q = await swSeq(ANDROID, [chat('밥 먹었어?'), chat('나 지금 퇴근'), chat('저녁 뭐 먹지')], { replace: true });
    let last = q.shown[q.shown.length - 1];
    ok(last.title === '💬 모고도리 · 새 채팅 3개' && last.o.body === '밥 먹었어?\n나 지금 퇴근\n저녁 뭐 먹지' && q.notes.length === 1, '합치기 갤럭시: 알림 하나에 채팅 3개', JSON.stringify([last.title, last.o.body, q.notes.length]));
    ok(q.shown[0].title === '💬 모고도리 · 새 채팅' && q.shown[0].o.body === '밥 먹었어?', '합치기: 첫 채팅은 그대로');
    q = await swSeq(IPHONE_APP, [chat('하나'), chat('둘')], {});
    last = q.shown[q.shown.length - 1];
    ok(last.title === '💬 모고도리 · 새 채팅 2개' && q.notes.length === 1, '합치기 아이폰: 앞 알림을 닫고 하나로', JSON.stringify([last.title, q.notes.length]));
    q = await swSeq(IPHONE_APP, [chat('하나'), chat('둘'), chat('셋')], { sticky: true });
    last = q.shown[q.shown.length - 1];
    ok(last.title === '💬 모고도리 · 새 채팅 3개' && last.o.body === '하나\n둘\n셋', '합치기 아이폰: 앞 알림이 안 닫혀도 맨 위 알림에 전부', JSON.stringify([last.title, last.o.body]));
    q = await swSeq(ANDROID, ['1', '2', '3', '4', '5', '6', '7'].map(chat), { replace: true });
    last = q.shown[q.shown.length - 1];
    ok(last.title === '💬 모고도리 · 새 채팅 7개' && last.o.body === '4\n5\n6\n7\n…', '합치기: 최근 4줄만 + …', JSON.stringify(last.o.body));
    q = await swSeq(ANDROID, [chat('앞'), 'CLEAR', chat('새로')], { replace: true });
    last = q.shown[q.shown.length - 1];
    ok(last.title === '💬 모고도리 · 새 채팅' && last.o.body === '새로', '합치기: 앱을 열어 지운 뒤에는 다시 1개부터');
    q = await swSeq(ANDROID, [chat('채팅'), { title: '✅ 모고도리 · 할 일 추가', body: '우유', tag: 'dory-shopping', url: './#tab=todo' }], { replace: true });
    ok(q.notes.length === 2 && q.shown[1].title === '✅ 모고도리 · 할 일 추가', '합치기: 할 일 알림은 채팅과 따로');
    q = await swSeq(ANDROID, [chat('사진 전'), Object.assign(chat('📷 사진'), { title: '💬 모고도리 · 답장' })], { replace: true });
    ok(q.shown[1].title === '💬 모고도리 · 새 채팅 2개', '합치기: 답장도 같은 묶음', q.shown[1].title);
  }
  // ---- app.js
  const srv = http.createServer((q, rs) => { const u = q.url.split('?')[0]; const p = path.join(ROOT, decodeURIComponent(u)) + (u.endsWith('/') ? 'index.html' : '');
    fs.readFile(p, (e, d) => { if (e) { rs.writeHead(404); rs.end(); return; } rs.writeHead(200, { 'content-type': p.endsWith('.js') ? 'text/javascript' : p.endsWith('.css') ? 'text/css' : p.endsWith('.svg') ? 'image/svg+xml' : 'text/html' }); rs.end(d); }); }).listen(8793);
  const b = await chromium.launch();
  const OLD = 'https://web.push.apple.com/OLD', NEW = 'https://web.push.apple.com/NEW';
  async function run(name, sc) {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, serviceWorkers: 'block', timezoneId: 'Asia/Seoul', userAgent: IPHONE_APP });
    const rpc = [];
    await ctx.route(/open-meteo|dapi\.kakao|daumcdn|jsdelivr|unpkg|googleapis/, x => x.abort());
    await ctx.route(/fake\.supabase\.co/, x => {
      const u = x.request().url(); const fn = (u.split('/rpc/')[1] || '').split('?')[0];
      let body = {}; try { body = JSON.parse(x.request().postData() || '{}'); } catch (e) { /* 무시 */ }
      if (fn.indexOf('push') >= 0) rpc.push(fn + ':' + (body.p_endpoint || ''));
      if (fn === 'dory_get_board') return x.fulfill({ contentType: 'application/json', body: JSON.stringify([{ room: 'mogo-dori', data: { shopping: [], plans: [], anniversaries: [], notes: [] }, updated_at: new Date().toISOString() }]) });
      if (fn === 'dory_upsert_board' || fn === 'dory_upsert_board_if') return x.fulfill({ contentType: 'application/json', body: JSON.stringify([{ updated_at: new Date().toISOString(), conflict: false }]) });
      return x.fulfill({ contentType: 'application/json', body: '[]' });
    });
    const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', e => errs.push(String(e)));
    const toasts = [];
    await pg.exposeFunction('__toast', t => toasts.push(t));
    await pg.addInitScript(initFake(sc));
    await pg.addInitScript(() => { new MutationObserver(() => { const t = document.getElementById('toast'); if (t && t.textContent) window.__toast(t.textContent); }).observe(document, { subtree: true, childList: true, characterData: true }); });
    await pg.goto('http://127.0.0.1:8793/#tab=settings'); await sleep(2500);
    const st = await pg.evaluate(() => ({ text: document.getElementById('pushText').textContent, detail: document.getElementById('pushDetail').textContent, subs: window.__subscribeCalls, want: localStorage.getItem('couple-board:push-want:v1'), ep: localStorage.getItem('couple-board:push-endpoint:v1') }));
    await pg.screenshot({ path: OUT + '-' + name + '.png' });
    await ctx.close();
    return { st, rpc, toasts: [...new Set(toasts)], errs };
  }
  // 아이폰이 구독을 끊음 + 권한은 그대로 → 조용히 다시 구독, 새 주소 적고 옛 주소 지움 (예전 버전에서 켠 기기: push-user만 있음)
  let a = await run('recover', { perm: 'granted', sub: null, newEp: NEW, ls: { 'couple-board:push-user:v1': '모고도리', 'couple-board:push-endpoint:v1': OLD } });
  ok(a.st.subs === 1 && a.st.text === '알림 켜짐', '앱: 끊긴 구독을 조용히 다시 구독', JSON.stringify(a.st));
  ok(a.rpc.indexOf('dory_upsert_push_sub:' + NEW) >= 0 && a.rpc.indexOf('dory_delete_push_sub:' + OLD) >= 0, '앱: 새 주소를 서버에 적고 옛 주소는 지움', a.rpc.join(' '));
  ok(a.st.ep === NEW && a.st.want === '1', '앱: 이 기기 주소·켜 둠 기억', JSON.stringify(a.st));
  ok(a.toasts.some(t => /다시 이었어요/.test(t)), '앱: "끊겼던 알림을 다시 이었어요"', a.toasts.join(' | '));
  ok(a.errs.length === 0, '앱: 페이지 오류 없음', a.errs.join(' | '));
  // 권한까지 사라짐 → 다시 켜 달라는 안내(구독 시도 안 함)
  a = await run('lost', { perm: 'default', sub: null, ls: { 'couple-board:push-want:v1': '1' } });
  ok(a.st.subs === 0 && a.st.text === '꺼짐' && /저절로 꺼졌어요/.test(a.st.detail), '앱: 권한이 없으면 "저절로 꺼졌어요" 안내', JSON.stringify(a.st));
  ok(a.toasts.some(t => /알림 켜기/.test(t)), '앱: 다시 켜 달라는 토스트', a.toasts.join(' | '));
  // 손으로 눌러야만 구독되는 경우(subscribe 거절) → 안내
  a = await run('gesture', { perm: 'granted', sub: null, subscribeFails: true, ls: { 'couple-board:push-want:v1': '1' } });
  ok(a.st.subs === 1 && /저절로 꺼졌어요/.test(a.st.detail), '앱: 다시 구독이 막히면 안내로', JSON.stringify(a.st));
  // 일부러 끈 기기 → 건드리지 않음
  a = await run('off', { perm: 'granted', sub: null, newEp: NEW, ls: { 'couple-board:push-want:v1': '0', 'couple-board:push-user:v1': '모고도리' } });
  ok(a.st.subs === 0 && a.st.text === '꺼짐' && !/저절로/.test(a.st.detail) && !a.toasts.some(t => /알림/.test(t)), '앱: 일부러 끈 기기는 되살리지 않음', JSON.stringify(a.st));
  // 한 번도 안 켠 기기 → 아무 일 없음
  a = await run('never', { perm: 'default', sub: null, ls: {} });
  ok(a.st.subs === 0 && !/저절로/.test(a.st.detail), '앱: 안 켠 기기는 그대로');
  // 구독은 있는데 서버에 적은 주소와 다름 → 바로 다시 적음(하루 기다리지 않음)
  a = await run('epchange', { perm: 'granted', sub: NEW, ls: { 'couple-board:push-user:v1': '모고도리', 'couple-board:push-synced:v1': String(Date.now()), 'couple-board:push-endpoint:v1': OLD } });
  ok(a.st.text === '알림 켜짐' && a.rpc.indexOf('dory_upsert_push_sub:' + NEW) >= 0 && a.rpc.indexOf('dory_delete_push_sub:' + OLD) >= 0, '앱: 구독 주소가 바뀌면 바로 다시 적고 옛 주소 지움', a.rpc.join(' '));
  // 같은 주소·오늘 적었음 → 서버에 다시 안 보냄(전송량)
  a = await run('same', { perm: 'granted', sub: NEW, ls: { 'couple-board:push-user:v1': '모고도리', 'couple-board:push-synced:v1': String(Date.now()), 'couple-board:push-endpoint:v1': NEW } });
  ok(a.st.text === '알림 켜짐' && !a.rpc.some(x => /upsert_push_sub/.test(x)), '앱: 바뀐 게 없으면 서버에 다시 안 적음', a.rpc.join(' '));

  // ---- v1.9.20: 상대가 앱을 보고 있으면 채팅 알림을 미룬다
  {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block', timezoneId: 'Asia/Seoul' });
    let sent = [];
    await ctx.route(/open-meteo|dapi\.kakao|daumcdn|jsdelivr|unpkg|googleapis/, x => x.abort());
    await ctx.route(/fake\.supabase\.co/, x => {
      const u = x.request().url();
      if (u.indexOf('/functions/v1/notify-room') >= 0) { try { sent.push(JSON.parse(x.request().postData() || '{}')); } catch (e) { sent.push({}); } return x.fulfill({ contentType: 'application/json', body: '{"sent":1}' }); }
      const fn = (u.split('/rpc/')[1] || '').split('?')[0];
      if (fn === 'dory_get_board') return x.fulfill({ contentType: 'application/json', body: JSON.stringify([{ room: 'mogo-dori', data: { shopping: [], plans: [], anniversaries: [], notes: [] }, updated_at: new Date().toISOString() }]) });
      if (fn === 'dory_upsert_board' || fn === 'dory_upsert_board_if') return x.fulfill({ contentType: 'application/json', body: JSON.stringify([{ updated_at: new Date().toISOString(), conflict: false }]) });
      return x.fulfill({ contentType: 'application/json', body: '[]' });
    });
    const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', e => errs.push(String(e)));
    await pg.addInitScript(() => {
      localStorage.setItem('couple-board:config:v1', JSON.stringify({ user: '모고도리', userManual: true, supa: { url: 'https://fake.supabase.co', key: 'eyJfake', room: 'mogo-dori' } }));
      localStorage.setItem('couple-board:data:v1', JSON.stringify({ shopping: [], plans: [], anniversaries: [], notes: [] }));
    });
    await pg.goto('http://127.0.0.1:8793/#tab=notes'); await sleep(1500);
    const H = (fn, ...a) => pg.evaluate(([f, a]) => { const d = CoupleBoardApp._debug.pushHold; return JSON.parse(JSON.stringify(d[f](...a) === undefined ? null : d[f](...a))); }, [fn, a]);
    const note = (id, t) => ({ id, text: '안녕 ' + id, author: '모고도리', createdAt: t, updatedAt: t });
    const qlen = () => pg.evaluate(() => CoupleBoardApp._debug.pushHold.q().length);
    // 상대가 앱에 있음 → 바로 안 보냄
    await pg.evaluate(() => CoupleBoardApp._debug.pushHold.forceOnline(true));
    let t0 = Date.now();
    await pg.evaluate(n => CoupleBoardApp._debug.pushHold.notify('notes', n), note('n1', t0)); await sleep(300);
    ok(sent.length === 0 && await qlen() === 1, '미루기: 상대가 앱을 보고 있으면 채팅 알림을 바로 안 보냄', String(sent.length));
    // 상대가 읽음 → 안 보냄
    await pg.evaluate(t => CoupleBoardApp._debug.pushHold.peerRead({ user: '도리', at: t + 5 }), t0);
    await pg.evaluate(() => CoupleBoardApp._debug.pushHold.tick()); await sleep(300);
    ok(sent.length === 0 && await qlen() === 0, '미루기: 상대가 읽으면 알림 안 보냄');
    // 상대가 앱을 떠남 → 그때 보냄
    t0 = Date.now() + 1000;
    await pg.evaluate(n => CoupleBoardApp._debug.pushHold.notify('notes', n), note('n2', t0));
    await pg.evaluate(() => { CoupleBoardApp._debug.pushHold.forceOnline(false); CoupleBoardApp._debug.pushHold.tick(); }); await sleep(400);
    ok(sent.length === 1 && /안녕 n2/.test(sent[0].body || ''), '미루기: 상대가 앱을 떠나면 그때 보냄', JSON.stringify(sent.map(x => x.body)));
    // 내가 앱을 내림(화면 숨김) → 들고 있던 것 바로 보냄
    await pg.evaluate(() => CoupleBoardApp._debug.pushHold.forceOnline(true));
    await pg.evaluate(n => CoupleBoardApp._debug.pushHold.notify('notes', n), note('n3', Date.now() + 2000));
    await pg.evaluate(() => { Object.defineProperty(document, 'hidden', { get: () => true, configurable: true }); Object.defineProperty(document, 'visibilityState', { get: () => 'hidden', configurable: true }); document.dispatchEvent(new Event('visibilitychange')); }); await sleep(400);
    ok(sent.length === 2 && /안녕 n3/.test(sent[1].body || '') && await qlen() === 0, '미루기: 내가 앱을 내리면 바로 보냄', String(sent.length));
    await pg.evaluate(() => { Object.defineProperty(document, 'hidden', { get: () => false, configurable: true }); Object.defineProperty(document, 'visibilityState', { get: () => 'visible', configurable: true }); });
    // 2분이 지나도록 안 읽음 → 보냄
    await pg.evaluate(n => CoupleBoardApp._debug.pushHold.notify('notes', n), note('n4', Date.now() + 3000));
    await pg.evaluate(() => { CoupleBoardApp._debug.pushHold.q()[0].queued -= 121000; CoupleBoardApp._debug.pushHold.tick(); }); await sleep(400);
    ok(sent.length === 3 && /안녕 n4/.test(sent[2].body || ''), '미루기: 2분 넘게 안 읽으면 보냄', String(sent.length));
    // 상대가 앱에 있을 때 반응 → 안 보냄 / 할 일 알림은 그대로
    await pg.evaluate(() => CoupleBoardApp._debug.pushHold.react({ id: 'p1', text: '도리 말', author: '도리', createdAt: 1, updatedAt: 1 }, '❤️')); await sleep(300);
    ok(sent.length === 3, '미루기: 상대가 앱에 있으면 반응 알림은 안 보냄');
    await pg.evaluate(() => CoupleBoardApp._debug.pushHold.notify('shopping', { id: 's1', name: '우유', createdAt: Date.now(), updatedAt: Date.now() })); await sleep(300);
    ok(sent.length === 4, '미루기: 할 일 알림은 그대로 바로 보냄', String(sent.length));
    // 상대가 앱에 없으면 채팅도 바로
    await pg.evaluate(() => CoupleBoardApp._debug.pushHold.forceOnline(false));
    await pg.evaluate(n => CoupleBoardApp._debug.pushHold.notify('notes', n), note('n5', Date.now() + 4000)); await sleep(300);
    ok(sent.length === 5 && await qlen() === 0, '미루기: 상대가 앱에 없으면 채팅 알림 바로 보냄', String(sent.length));
    // v1.9.24: 버킷리스트 추가 · 밸런스 게임(그날 처음 고를 때만)
    await pg.evaluate(() => { location.hash = '#tab=today'; }); await sleep(600);
    let n0 = sent.length;
    await pg.fill('#bucketInput', '오로라 보러 가기'); await pg.press('#bucketInput', 'Enter'); await sleep(400);
    let last = sent[sent.length - 1] || {};
    ok(sent.length === n0 + 1 && last.title === '🪣 모고도리 · 버킷리스트 추가' && last.body === '오로라 보러 가기 — 같이 해 봐요!' && last.tag === 'dory-bucket' && last.url === './#tab=today', '버킷리스트: 담으면 알림', JSON.stringify(last));
    n0 = sent.length;
    await pg.click('#todayBalance [data-pick="a"]'); await sleep(400);
    last = sent[sent.length - 1] || {};
    ok(sent.length === n0 + 1 && last.title === '⚖️ 모고도리 · 밸런스 게임 골랐어요' && /^나도 고르면 서로 뭘 골랐는지 보여요 · .+ vs .+/.test(last.body) && /^dory-balance-\d{4}-\d{2}-\d{2}$/.test(last.tag), '밸런스: 처음 고르면 알림(내 답은 안 밝힘)', JSON.stringify(last));
    await pg.click('#todayBalance [data-pick="b"]'); await sleep(400);
    ok(sent.length === n0 + 1, '밸런스: 바꿀 때는 알림 안 보냄', String(sent.length));
    // 상대가 먼저 골랐으면 결과까지 · 상대가 앱에 있으면 안 보냄
    const res2 = await pg.evaluate(() => { const b = CoupleBoardApp._debug.board(); const d = b.balance[0].day; b.balance = [{ id: 'bal-' + d + '-도리', day: d, user: '도리', q: b.balance[0].q, pick: 'a', createdAt: 1, updatedAt: 1 }]; return d; });
    n0 = sent.length;
    await pg.evaluate(() => CoupleBoardApp._debug.renderAll && CoupleBoardApp._debug.renderAll());
    await pg.evaluate(() => { location.hash = '#tab=shopping'; }); await sleep(200); await pg.evaluate(() => { location.hash = '#tab=today'; }); await sleep(400);
    await pg.click('#todayBalance [data-pick="a"]'); await sleep(400);
    last = sent[sent.length - 1] || {};
    ok(sent.length === n0 + 1 && /^통했다! 둘 다 .+ 💕$/.test(last.body), '밸런스: 상대가 먼저 골랐으면 결과(통했다)', JSON.stringify(last));
    await pg.evaluate(() => CoupleBoardApp._debug.pushHold.forceOnline(true));
    n0 = sent.length;
    await pg.fill('#bucketInput', '스카이다이빙'); await pg.press('#bucketInput', 'Enter'); await sleep(400);
    ok(sent.length === n0, '버킷리스트: 상대가 앱을 보고 있으면 알림 안 보냄', String(sent.length));
    await pg.evaluate(() => CoupleBoardApp._debug.pushHold.forceOnline(false));
    ok(errs.length === 0, '미루기: 페이지 오류 없음', errs.join(' | '));
    await ctx.close();
  }
  console.log(res.length + ' checks, ' + res.filter(x => !x).length + ' failure(s)');
  await b.close(); srv.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
