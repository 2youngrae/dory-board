const { chromium, devices } = require('playwright'); const http = require('http'), fs = require('fs'), path = require('path');
// 알림 기록·못 보낸 알림 다시 보내기 점검(v1.9.47). 보내는 폰 = 갤럭시(모고도리), 서버 notify-room은 가짜.
//   · 보낸 알림마다 한 줄: 어떻게(바로·미룬 뒤·다시 보냄) → 서버 결과(보냄 n/m대 · 실패 코드 · 받을 기기 없음 · 네트워크 실패)
//   · 네트워크 실패·서버 5xx면 폰에 적어 두었다가 다시 보냄(저절로도), 하루 지난 것은 보내지 않음(v1.9.48)
//   · 설정 > 상태 한눈에 > 알림 기록: 보낸 알림 · 받은 알림(서비스 워커가 남긴 것) · 기록 복사
// node tests/e2e/push_log_check.js <저장소> <스크린샷 경로 앞부분>
const ROOT = process.argv[2], OUT = process.argv[3];
const srv = http.createServer((q, r) => { const u = q.url.split('?')[0]; const p = path.join(ROOT, decodeURIComponent(u)) + (u.endsWith('/') ? 'index.html' : '');
  fs.readFile(p, (e, d) => { if (e) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'content-type': p.endsWith('.js') ? 'text/javascript' : p.endsWith('.css') ? 'text/css' : p.endsWith('.svg') ? 'image/svg+xml' : 'text/html' }); r.end(d); }); }).listen(8836);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const res = []; const ok = (c, n, x) => { res.push(c); console.log((c ? 'ok   ' : 'FAIL ') + n + (x ? '  ' + x : '')); };
const T = Date.now();

(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ ...devices['Galaxy S9+'], serviceWorkers: 'block', timezoneId: 'Asia/Seoul' });
  await ctx.route(/open-meteo|dapi\.kakao|daumcdn|jsdelivr|unpkg|googleapis/, x => x.abort());
  let mode = 'ok'; const calls = [];
  const OK = { ok: true, room: 'x', total: 1, targeted: 1, sent: 1, failed: 0, removed: 0, image: false, results: [{ id: 1, status: 201, ok: true }] };
  await ctx.route(/fake\.supabase\.co/, x => {
    const u = x.request().url();
    if (u.indexOf('/functions/v1/notify-room') >= 0) {
      let bd = {}; try { bd = JSON.parse(x.request().postData() || '{}'); } catch (e) {}
      calls.push(bd);
      if (mode === 'abort') return x.abort();
      if (mode === '500') return x.fulfill({ status: 500, contentType: 'application/json', body: '{"ok":false}' });
      if (mode === 'none') return x.fulfill({ contentType: 'application/json', body: JSON.stringify(Object.assign({}, OK, { total: 0, targeted: 0, sent: 0, results: [] })) });
      if (mode === 'gone') return x.fulfill({ contentType: 'application/json', body: JSON.stringify(Object.assign({}, OK, { sent: 0, failed: 1, removed: 1, results: [{ id: 1, status: 410, ok: false }] })) });
      return x.fulfill({ contentType: 'application/json', body: JSON.stringify(OK) });
    }
    if (u.indexOf('/realtime/') >= 0) return x.abort();
    const fn = (u.split('/rpc/')[1] || '').split('?')[0];
    if (fn === 'dory_get_board') return x.fulfill({ contentType: 'application/json', body: JSON.stringify([{ room: 'mogo-dori', data: { shopping: [], plans: [], anniversaries: [], notes: [] }, updated_at: new Date(T).toISOString() }]) });
    return x.fulfill({ contentType: 'application/json', body: '[]' });
  });
  const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', e => errs.push(String(e)));
  await pg.addInitScript(() => {
    if (localStorage.getItem('couple-board:config:v1')) return;
    localStorage.setItem('couple-board:config:v1', JSON.stringify({ user: '모고도리', userManual: true, supa: { url: 'https://fake.supabase.co', key: 'eyJfake', room: 'mogo-dori' } }));
    localStorage.setItem('couple-board:data:v1', JSON.stringify({ shopping: [], plans: [], anniversaries: [], notes: [] }));
  });
  await pg.goto('http://127.0.0.1:8836/#tab=notes'); await sleep(1500);
  const D = 'CoupleBoardApp._debug';
  await pg.evaluate(D => eval(D).pushHold.forceOnline(false), D);
  const notify = text => pg.evaluate(([D, text]) => eval(D).pushHold.notify('notes', { id: 'n' + Math.random().toString(36).slice(2, 8), text, author: '모고도리', createdAt: Date.now(), updatedAt: Date.now() }), [D, text]);
  const last = () => pg.evaluate(D => { const l = eval(D).pushLog.sent(); return l[l.length - 1] || {}; }, D);
  const retryQ = () => pg.evaluate(D => eval(D).pushLog.retry(), D);

  // 1) 바로 보냄 → 서버 결과
  await notify('안녕'); await sleep(400);
  let e = await last();
  ok(e.via === '바로' && e.r === '보냄 1/1대' && e.title.indexOf('새 채팅 "안녕"') >= 0, '바로 보냄 → "보냄 1/1대"', JSON.stringify(e));
  mode = 'none'; await notify('둘'); await sleep(400); e = await last();
  ok(e.r === '받을 기기 없음(상대 알림 꺼짐)', '상대 기기가 없으면 "받을 기기 없음"', e.r);
  mode = 'gone'; await notify('셋'); await sleep(400); e = await last();
  ok(e.r === '보냄 0/1대 · 실패 410 · 끊긴 기기 1대 정리', '애플이 기기를 끊었으면(410) 실패 코드·정리', e.r);

  // 2) 네트워크 실패 → 적어 두었다가 다시 보냄
  mode = 'abort'; const n0 = calls.length; await notify('지하철에서'); await sleep(600); e = await last();
  ok(/^네트워크 실패/.test(e.r) && / · 나중에 다시 보냄$/.test(e.r), '네트워크 실패 → "나중에 다시 보냄"', e.r);
  let q = await retryQ();
  ok(q.length === 1 && q[0].tries === 1 && q[0].at > 0 && q[0].body.body.indexOf('지하철에서') >= 0, '다시 보낼 알림을 폰에 적어 둠(채팅 시각 포함)', JSON.stringify(q.map(x => [x.tries, !!x.at])));
  mode = 'ok'; const sentBefore = calls.length;
  await pg.evaluate(D => eval(D).pushLog.run(), D); await sleep(500); e = await last();
  ok(calls.length === sentBefore + 1 && e.via === '다시 보냄(2번째)' && e.r === '보냄 1/1대', '다시 보내기 → 보냄', JSON.stringify(e));
  ok((await retryQ()).length === 0, '보낸 뒤 대기열 비움');
  ok(calls.length - n0 === 2, '서버 호출은 실패 1 + 다시 1번');

  // 3) 서버 5xx도 다시, 8번에서 멈춤(v1.9.48)
  mode = '500'; await notify('서버 오류'); await sleep(400); e = await last();
  ok(e.r === '서버 오류 500 · 나중에 다시 보냄', '서버 5xx → 다시 보내기', e.r);
  for (let i = 0; i < 7; i++) { await pg.evaluate(D => eval(D).pushLog.run(), D); await sleep(250); }
  e = await last();
  ok(e.via === '다시 보냄(8번째)' && / · 그만 시도$/.test(e.r) && (await retryQ()).length === 0, '8번째에도 실패하면 그만', JSON.stringify(e));

  // 4) 하루 지난 것은 보내지 않음 · 상대가 읽은 채팅은 보내지 않음
  mode = 'abort'; await notify('오래된'); await sleep(400);
  await pg.evaluate(() => { const k = 'couple-board:push-retry:v1'; const l = JSON.parse(localStorage.getItem(k)); l[0].first -= 25 * 3600 * 1000; localStorage.setItem(k, JSON.stringify(l)); });
  mode = 'ok'; let c0 = calls.length;
  await pg.evaluate(D => eval(D).pushLog.run(), D); await sleep(300); e = await last();
  ok(calls.length === c0 && e.r === '오래돼서 보내지 않음', '하루 지난 알림은 보내지 않음', e.r);
  mode = 'abort'; await notify('읽은 것'); await sleep(400);
  await pg.evaluate(() => { const k = 'couple-board:push-retry:v1'; const l = JSON.parse(localStorage.getItem(k)); l[0].at = 1; localStorage.setItem(k, JSON.stringify(l)); }); // 아주 옛날 채팅 = 이미 읽음
  await pg.evaluate(D => { const d = eval(D); d.pushHold.peerRead && d.pushHold.peerRead({ user: '도리', at: Date.now() }); }, D); await sleep(200);
  mode = 'ok'; c0 = calls.length;
  await pg.evaluate(D => eval(D).pushLog.run(), D); await sleep(300); e = await last();
  ok(calls.length === c0 && e.r === '상대가 읽어서 보내지 않음', '상대가 읽은 채팅은 다시 보내지 않음', e.r);

  // 4-2) v1.9.48: 아무것도 안 해도 저절로 다시 · 새 실패가 앞 알림을 미루지 않음 · 앱을 다시 켜도 이어서 · 늦은 채팅도 알림
  mode = '500'; c0 = calls.length; await notify('저절로'); await sleep(3000); await notify('뒤이어 실패'); await sleep(400); mode = 'ok'; await sleep(3100);
  ok(calls.slice(c0).filter(c => c.body === '저절로').length === 2, '앱을 켠 채 두면 5초 뒤 저절로 다시 보냄(뒤에 또 실패해도 안 밀림)', String(calls.length - c0));
  await sleep(3500);
  ok(calls.slice(c0).filter(c => c.body === '뒤이어 실패').length === 2 && (await retryQ()).length === 0, '뒤이어 실패한 것도 저절로');
  mode = 'abort'; await notify('꺼지기 전'); await sleep(400);
  await pg.evaluate(() => { const k = 'couple-board:push-retry:v1'; const l = JSON.parse(localStorage.getItem(k)); l[0].first -= 12 * 60 * 1000; localStorage.setItem(k, JSON.stringify(l)); });
  mode = 'ok'; c0 = calls.length; await pg.reload(); await sleep(8500); e = await last();
  ok(calls.slice(c0).filter(c => c.body === '꺼지기 전').length === 1 && e.r === '보냄 1/1대', '앱을 껐다 켜면 12분 전 채팅 알림도 이어서 보냄', JSON.stringify(e));
  ok(/#tab=notes&n=/.test(calls[calls.length - 1].url), '채팅 알림 주소에 채팅 id(같은 알림인지 보기)', calls[calls.length - 1].url);
  await pg.evaluate(D => eval(D).pushHold.forceOnline(false), D);

  // 5) 상대가 앱을 보고 있어 미뤘다가 내가 앱을 내릴 때 보냄
  await pg.evaluate(D => eval(D).pushHold.forceOnline(true), D);
  await notify('미뤄짐'); await sleep(200);
  ok((await pg.evaluate(D => eval(D).pushHold.q().length, D)) === 1, '상대가 앱을 보면 알림을 미룸');
  await pg.evaluate(D => eval(D).pushHold.flush(), D); await sleep(400); e = await last();
  ok(e.via === '미룬 뒤(내가 앱을 내림)' && e.r === '보냄 1/1대', '앱을 내릴 때 보낸 것도 기록', JSON.stringify(e));
  await pg.evaluate(D => eval(D).pushHold.forceOnline(false), D);

  // 6) 설정 > 알림 기록 화면
  await pg.evaluate(() => caches.open('dory-pushlog-v1').then(c => c.put('./__pushlog', new Response(JSON.stringify([{ t: Date.now() - 60000, title: '💬 도리 · 새 채팅', act: '띄움', v: 0 }, { t: Date.now(), title: '💬 도리 · 새 채팅', act: '띄운 뒤 닫음(채팅 보는 중)', v: 1 }]), { headers: { 'Content-Type': 'application/json' } }))));
  await pg.evaluate(() => { location.hash = '#tab=settings'; }); await sleep(600);
  ok(await pg.evaluate(() => { const d = document.getElementById('pushLog'); return !!d && !d.open && d.closest('#statusSection') !== null; }), '알림 기록은 상태 한눈에 아래, 접혀 있음');
  await pg.click('#pushLog summary'); await sleep(500);
  const ui = await pg.evaluate(() => ({ h: [...document.querySelectorAll('#pushLogBody h4')].map(x => x.textContent), first: (document.querySelector('#pushLogBody ol li') || {}).textContent || '', got: (document.querySelectorAll('#pushLogBody ol')[1] || { textContent: '' }).textContent }));
  ok(ui.h.length === 2 && /^보낸 알림 \d+$/.test(ui.h[0]) && ui.h[1] === '받은 알림 2', '보낸 알림 · 받은 알림 두 목록', JSON.stringify(ui.h));
  ok(ui.first.indexOf('미룬 뒤(내가 앱을 내림) → 보냄 1/1대') >= 0, '최근 것이 맨 위', ui.first);
  ok(ui.got.indexOf('띄운 뒤 닫음(채팅 보는 중) · 열린 창 1') >= 0 && ui.got.indexOf('→ 띄움') >= 0, '받은 알림(서비스 워커 기록)도 보임', ui.got.slice(0, 120));
  await pg.evaluate(() => document.getElementById('pushLog').scrollIntoView({ block: 'center' })); await sleep(200);
  await pg.screenshot({ path: OUT + '-settings.png' });
  const txt = await pg.evaluate(D => eval(D).pushLog.copy(), D);
  ok(txt.indexOf('[보낸 알림]') >= 0 && txt.indexOf('[받은 알림]') >= 0 && txt.indexOf('모고도리') >= 0, '기록 복사 글(두 목록 · 버전 · 사용자)', txt.split('\n')[0]);
  mode = 'ok'; await notify('보는 중에'); await sleep(500);
  const live = await pg.evaluate(() => ({ li: document.querySelector('#pushLogBody ol li').textContent, h: document.querySelector('#pushLogBody h4').textContent }));
  ok(live.li.indexOf('"보는 중에"') >= 0 && live.li.indexOf('보냄 1/1대') >= 0 && live.h !== ui.h[0], '펼쳐 둔 동안 새로 보낸 알림이 맨 위에 바로 더해짐(본문 앞부분 포함)', JSON.stringify(live));
  ok(await pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth), '가로 넘침 없음');
  ok(errs.length === 0, '페이지 오류 없음', errs.join(' | '));
  await b.close(); srv.close();
  const f = res.filter(x => !x).length; console.log(res.length + ' checks, ' + f + ' failure(s)'); process.exit(f ? 1 : 0);
})();
