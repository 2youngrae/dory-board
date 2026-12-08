const { chromium } = require('playwright'); const http = require('http'), fs = require('fs'), path = require('path');
// 접속 중이면 채팅 알림 안 보냄 점검(v1.9.35): 가짜 실시간 서버(Phoenix 흉내)로 두 폰을 잇는다.
//   A = 모고도리(보내는 쪽), B = 도리(아이폰처럼 받는 쪽).
//   B가 잠깐(2초 안) 가려졌다 돌아온 뒤에도 '접속 중'이 다시 켜져 A가 알림을 보내지 않아야 한다.
// node tests/e2e/presence_push_check.js <저장소> <스크린샷 경로 앞부분>
const ROOT = process.argv[2];
const srv = http.createServer((q, r) => { const u = q.url.split('?')[0]; const p = path.join(ROOT, decodeURIComponent(u)) + (u.endsWith('/') ? 'index.html' : '');
  fs.readFile(p, (e, d) => { if (e) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'content-type': p.endsWith('.js') ? 'text/javascript' : p.endsWith('.css') ? 'text/css' : p.endsWith('.webp') ? 'image/webp' : p.endsWith('.svg') ? 'image/svg+xml' : 'text/html' }); r.end(d); }); }).listen(8798);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const res = []; const ok = (c, n, x) => { res.push(c); console.log((c ? 'ok   ' : 'FAIL ') + n + (x ? '  ' + x : '')); };

// ---- 가짜 실시간 서버 ----
const socks = {}; let seq = 0;   // id → { pg, topic, joinRef, meta }
function deliver(id, msg) { const s = socks[id]; if (!s || s.closed) return; s.pg.evaluate(([i, d]) => window.__wsIn && window.__wsIn(i, d), [id, JSON.stringify(msg)]).catch(() => {}); }
function presenceDiff(key, meta, kind) {
  Object.keys(socks).forEach(id => { const s = socks[id]; if (s.closed || !s.joined) return;
    deliver(id, { topic: s.topic, event: 'presence_diff', payload: { joins: kind === 'join' ? { [key]: { metas: [meta] } } : {}, leaves: kind === 'leave' ? { [key]: { metas: [meta] } } : {} }, ref: null }); });
}
function onSend(pg, id, raw) {
  const s = socks[id]; if (!s || s.closed) return; const m = JSON.parse(raw);
  if (m.event === 'phx_join') {
    s.topic = m.topic; s.joined = true;
    deliver(id, { topic: m.topic, event: 'phx_reply', payload: { status: 'ok', response: {} }, ref: m.ref });
    const st = {}; Object.keys(socks).forEach(k => { if (socks[k].meta && !socks[k].closed) st['k' + k] = { metas: [socks[k].meta] }; });
    deliver(id, { topic: m.topic, event: 'presence_state', payload: st, ref: null });
  } else if (m.event === 'heartbeat') {
    deliver(id, { topic: 'phoenix', event: 'phx_reply', payload: { status: 'ok', response: {} }, ref: m.ref });
  } else if (m.event === 'presence') {
    if (m.payload.event === 'track') { if (s.meta) presenceDiff('k' + id, s.meta, 'leave'); s.meta = Object.assign({ phx_ref: 'p' + (++seq) }, m.payload.payload); presenceDiff('k' + id, s.meta, 'join'); }
    else if (m.payload.event === 'untrack' && s.meta) { const old = s.meta; s.meta = null; presenceDiff('k' + id, old, 'leave'); }
  } else if (m.event === 'broadcast') {
    Object.keys(socks).forEach(k => { if (k !== String(id) && socks[k].joined && !socks[k].closed) deliver(k, { topic: m.topic, event: 'broadcast', payload: m.payload, ref: null }); });
  }
}
function onClose(id) { const s = socks[id]; if (!s || s.closed) return; s.closed = true; if (s.meta) { const old = s.meta; s.meta = null; presenceDiff('k' + id, old, 'leave'); } }

const FAKE_WS = () => {
  const out = {}; window.__wsIn = (id, d) => { const w = out[id]; if (w && w.readyState === 1 && w.onmessage) w.onmessage({ data: d }); };
  window.WebSocket = class { constructor(url) { this.url = url; this.readyState = 0; window.__wsOpen().then(id => { this.id = id; out[id] = this; this.readyState = 1; this.onopen && this.onopen({}); }); }
    send(d) { if (this.readyState === 1) window.__wsSend(this.id, d); }
    close() { if (this.readyState === 3) return; this.readyState = 3; window.__wsClose(this.id); setTimeout(() => this.onclose && this.onclose({}), 0); } };
  window.WebSocket.OPEN = 1;
};

(async () => {
  const b = await chromium.launch();
  const sent = []; // A가 notify-room으로 보낸 알림
  async function phone(user) {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block', timezoneId: 'Asia/Seoul' });
    await ctx.route(/open-meteo|dapi\.kakao|daumcdn|jsdelivr|unpkg|googleapis/, x => x.abort());
    await ctx.route(/fake\.supabase\.co/, x => {
      const u = x.request().url();
      if (u.indexOf('/functions/v1/notify-room') >= 0) { let bd = {}; try { bd = JSON.parse(x.request().postData() || '{}'); } catch (e) {} sent.push({ from: user, body: bd.body || '' }); return x.fulfill({ contentType: 'application/json', body: '{"sent":1}' }); }
      const fn = (u.split('/rpc/')[1] || '').split('?')[0];
      if (fn === 'dory_get_board') return x.fulfill({ contentType: 'application/json', body: JSON.stringify([{ room: 'mogo-dori', data: { shopping: [], plans: [], anniversaries: [], notes: [] }, updated_at: new Date().toISOString() }]) });
      if (fn === 'dory_upsert_board' || fn === 'dory_upsert_board_if') return x.fulfill({ contentType: 'application/json', body: JSON.stringify([{ updated_at: new Date().toISOString(), conflict: false }]) });
      return x.fulfill({ contentType: 'application/json', body: '[]' });
    });
    const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', e => errs.push(String(e)));
    await pg.exposeFunction('__wsOpen', () => { const id = ++seq; socks[id] = { pg, closed: false }; return id; });
    await pg.exposeFunction('__wsSend', (id, d) => onSend(pg, id, d));
    await pg.exposeFunction('__wsClose', id => onClose(id));
    await pg.addInitScript(FAKE_WS);
    await pg.addInitScript(u => {
      localStorage.setItem('couple-board:config:v1', JSON.stringify({ user: u, userManual: true, supa: { url: 'https://fake.supabase.co', key: 'eyJfake', room: 'mogo-dori' } }));
      localStorage.setItem('couple-board:data:v1', JSON.stringify({ shopping: [], plans: [], anniversaries: [], notes: [] }));
    }, user);
    await pg.goto('http://127.0.0.1:8798/#tab=notes');
    return { ctx, pg, errs };
  }
  const A = await phone('모고도리'); await sleep(800);
  const B = await phone('도리'); await sleep(1500);
  const peerOn = P => P.pg.evaluate(() => CoupleBoardApp._debug.pushHold.online());
  const say = async (P, text) => { await P.pg.fill('#noteText', text); await P.pg.click('#noteForm .btn.send'); await sleep(2200); };
  const hide = (P, ms) => P.pg.evaluate(async ms => {
    const set = h => { Object.defineProperty(document, 'hidden', { get: () => h, configurable: true }); Object.defineProperty(document, 'visibilityState', { get: () => h ? 'hidden' : 'visible', configurable: true }); document.dispatchEvent(new Event('visibilitychange')); };
    set(true); await new Promise(r => setTimeout(r, ms)); set(false);
  }, ms);

  ok(await peerOn(A) && await peerOn(B), '처음: 둘 다 서로 접속 중으로 봄');
  await say(A, '첫 번째');
  ok(sent.length === 0, '보고 있는 상대(B)에게는 채팅 알림 안 보냄', JSON.stringify(sent));
  ok((await B.pg.textContent('#noteList')).indexOf('첫 번째') >= 0, 'B 화면에 채팅 도착');

  // B가 잠깐(0.5초) 가려졌다 돌아옴 — 아이폰에서 알림 센터를 내렸다 올리거나 앱 전환을 살짝 했을 때
  await hide(B, 500); await sleep(1500);
  ok(await peerOn(A), 'B가 0.5초 가려졌다 돌아온 뒤에도 A는 B를 접속 중으로 봄');
  ok(await peerOn(B), 'B도 A를 접속 중으로 다시 봄');
  const n0 = sent.length;
  await say(A, '두 번째');
  ok(sent.length === n0, '잠깐 가려졌다 돌아온 B에게도 채팅 알림 안 보냄', JSON.stringify(sent.slice(n0)));
  await say(B, '답장');
  ok(sent.length === n0, 'B가 보내도 보고 있는 A에게 알림 안 보냄', JSON.stringify(sent.slice(n0)));

  // 오래(3초) 가려졌다 돌아와도 마찬가지
  await hide(B, 3000); await sleep(2000);
  ok(await peerOn(A), 'B가 3초 가려졌다 돌아온 뒤에도 접속 중');
  const n1 = sent.length;
  await say(A, '세 번째');
  ok(sent.length === n1, '3초 가려졌다 돌아온 B에게도 알림 안 보냄', JSON.stringify(sent.slice(n1)));

  // B가 가려져 있는 동안 보낸 채팅은 알림이 간다
  const n2 = sent.length;
  await B.pg.evaluate(() => { Object.defineProperty(document, 'hidden', { get: () => true, configurable: true }); Object.defineProperty(document, 'visibilityState', { get: () => 'hidden', configurable: true }); document.dispatchEvent(new Event('visibilitychange')); });
  await sleep(800);
  ok(!(await peerOn(A)), 'B가 앱을 내리면 A는 접속 끊김으로 봄');
  await say(A, '네 번째');
  ok(sent.length === n2 + 1 && /네 번째/.test(sent[n2].body), 'B가 앱을 내렸으면 알림 보냄', JSON.stringify(sent.slice(n2)));

  ok(A.errs.length === 0 && B.errs.length === 0, '페이지 오류 없음', A.errs.concat(B.errs).join(' | '));
  await A.ctx.close(); await B.ctx.close(); await b.close(); srv.close();
  const f = res.filter(x => !x).length; console.log(res.length + ' checks, ' + f + ' failure(s)'); process.exit(f ? 1 : 0);
})();
