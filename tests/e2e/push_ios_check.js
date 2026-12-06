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
      if (msg && msg.type === 'QUERY_ACTIVE_TAB' && ports && ports[0]) setTimeout(() => ports[0].postMessage({ tab: opts.tab || 'notes' }), 5);
    }
  };
  let failFirst = !!opts.failRich;
  const notes = [];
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
  const ctx = { self, setTimeout, clearTimeout, MessageChannel, URL, Promise, console, caches: { open: () => Promise.resolve({ addAll: () => Promise.resolve(), put() {}, match: () => Promise.resolve(null) }), keys: () => Promise.resolve([]), match: () => Promise.resolve(null) }, fetch: () => Promise.reject(new Error('x')) };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8'), ctx);
  let wait = null;
  listeners.push({ data: { json: () => ({ title: '도리', body: '안녕', tag: 'dory-note', url: opts.url || './#tab=notes&n=1' }) }, waitUntil(p) { wait = p; } });
  await wait; await sleep(30);
  return { shown, closed, posted };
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

  console.log(res.length + ' checks, ' + res.filter(x => !x).length + ' failure(s)');
  await b.close(); srv.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
