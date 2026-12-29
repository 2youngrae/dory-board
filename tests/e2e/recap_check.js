const { chromium, devices } = require('playwright'); const http = require('http'), fs = require('fs'), path = require('path');
// 올해 돌아보기 점검(v1.9.51): 오늘 탭 카드 → 한 장씩 넘기기 → 예전 채팅까지 세기(가짜 서버) → 이미지 저장·채팅에 보내기 → 1월에 다시 보기
// node tests/e2e/recap_check.js <저장소> <스크린샷 경로 앞부분>
const ROOT = process.argv[2], OUT = process.argv[3], PORT = 8823;
http.createServer((q, r) => { const u = q.url.split('?')[0]; const p = path.join(ROOT, decodeURIComponent(u)) + (u.endsWith('/') ? 'index.html' : '');
  fs.readFile(p, (e, d) => { if (e) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'content-type': p.endsWith('.js') ? 'text/javascript' : p.endsWith('.css') ? 'text/css' : p.endsWith('.webp') ? 'image/webp' : 'text/html' }); r.end(d); }); }).listen(PORT);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const res = []; const ok = (c, n, x) => { res.push(!!c); console.log((c ? 'ok   ' : 'FAIL ') + n + (x !== undefined ? '  ' + JSON.stringify(x) : '')); };
const M = '모고도리', D = '도리', NOW = Date.parse('2026-12-28T15:00:00+09:00'), H = 3600000, DAY = 24 * H;
const SB = 'https://recap-test.supabase.co', URL_OF = i => SB + '/storage/v1/object/public/board-photos/aabbccdd11223344/photo-' + i + '.webp';
/* 채팅 1,400개: 11월 27일부터 하루 44개쯤, 12월 24일은 200개. 100개는 2025년 것(세면 안 됨), 5개는 지운 것 */
function makeNotes() {
  const out = []; let id = 0;
  const add = (at, more) => { id++; out.push(Object.assign({ id: 'c' + id, author: id % 2 ? M : D, text: '채팅 ' + id, createdAt: at, updatedAt: at }, more)); };
  for (let i = 0; i < 100; i++) add(Date.parse('2025-12-31T10:00:00+09:00') + i * 60000);
  const from = Date.parse('2026-11-27T09:00:00+09:00');
  for (let i = 0; i < 1200; i++) add(from + Math.floor(i / 3) * 7 * 60000 * 10.5, i % 40 === 0 ? { stk: 'h.love', text: '[이모티콘] 사랑해' } : i % 60 === 1 ? { photo: URL_OF(i), text: '' } : i % 300 === 2 ? { photo: URL_OF('q' + i), quiz: { a: 'c0c8ac93', cat: '과일' } } : {});
  for (let i = 0; i < 200; i++) add(Date.parse('2026-12-24T20:00:00+09:00') + i * 30000);
  out.slice(700, 705).forEach(n => { n.deleted = true; });
  return out.sort((a, b) => a.createdAt - b.createdAt);
}
const wait = async (f, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await f()) return true; await sleep(100); } return false; };

(async () => {
  const b = await chromium.launch();
  for (const [name, scheme] of [['iPhone 14 Pro', 'light'], ['Galaxy S9+', 'dark']]) {
    const T = s => name + ': ' + s;
    const srv = { notes: makeNotes(), calls: [], fail: false, puts: [], uploads: 0 };
    const want = srv.notes.filter(n => !n.deleted && n.createdAt >= Date.parse('2026-01-01T00:00:00+09:00'));
    const perDay = {}; want.forEach(n => { const k = new Date(n.createdAt + 9 * H).toISOString().slice(0, 10); perDay[k] = (perDay[k] || 0) + 1; });
    const board = { versions: { [M]: 'v1.9.51', [D]: 'v1.9.51' },
      anniversaries: [{ id: 'a1', title: '사귄 날', date: '2024-03-02', createdAt: NOW - 30 * DAY, updatedAt: 1 }],
      shopping: [{ id: 's1', name: '분리수거', done: true, createdAt: NOW - 9 * DAY, updatedAt: NOW - 8 * DAY }, { id: 's2', name: '택배', done: true, deleted: true, createdAt: NOW - 9 * DAY, updatedAt: NOW - 7 * DAY }, { id: 's3', name: '장보기', createdAt: NOW - DAY, updatedAt: NOW - DAY }],
      plans: [{ id: 'p1', title: '성수 산책', when: '2026-12-05', done: true, createdAt: NOW - 25 * DAY, updatedAt: 5, review: { [M]: { text: '노을이 예뻤어', again: true, t: 5 }, [D]: { text: '다리 아팠지만 최고', again: true, t: 6 } } },
        { id: 'p2', title: '을지로 노포', when: '2026-12-13', done: true, createdAt: NOW - 20 * DAY, updatedAt: 6, review: { [D]: { text: '국물이 끝내줬어', t: 7 } } },
        { id: 'p3', title: '작년에 간 부산', when: '2025-08-01', done: true, createdAt: NOW - 20 * DAY, updatedAt: 6 }, { id: 'p4', title: '제주도', createdAt: NOW - 3 * DAY, updatedAt: 6 }],
      bucket: [{ id: 'b1', title: '같이 김장하기', done: true, doneAt: NOW - 5 * DAY, by: D, createdAt: NOW - 20 * DAY, updatedAt: NOW - 5 * DAY }],
      hearts: ['2026-12-05', '2026-12-24', '2026-12-25'].map(k => ({ id: 'heart-' + k, date: k, by: M, createdAt: 1, updatedAt: 1 })) };
    const qa = []; [['2026-12-08', true], ['2026-12-09', true], ['2026-12-10', false]].forEach(([day, both], i) => { [M, D].slice(0, both ? 2 : 1).forEach(u => qa.push({ day, user_name: u, qid: 'q3', answer: u + '의 답 ' + i, answered: true, heart: u === D && i === 1, updated_at: day + 'T12:00:00Z' })); });
    const ctx = await b.newContext({ ...devices[name], serviceWorkers: 'block', colorScheme: scheme, timezoneId: 'Asia/Seoul', locale: 'ko-KR', acceptDownloads: true });
    await ctx.route(u => !/^(127\.0\.0\.1|localhost)$/.test(u.hostname), async r => {
      const q = r.request(), u = q.url();
      if (!u.startsWith(SB) || u.includes('/realtime/')) return r.abort();
      const J = o => r.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(o) });
      if (q.method() === 'OPTIONS') return r.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
      if (u.includes('/storage/')) return /photo-61(_t)?\./.test(u) ? r.fulfill({ status: 404, body: '' }) : r.fulfill({ contentType: 'image/png', body: fs.readFileSync(path.join(ROOT, 'icon-192.png')) });
      if (u.includes('/functions/v1/upload-photo')) { srv.uploads++; return J({ url: URL_OF('up' + srv.uploads), thumb: '' }); }
      if (u.includes('/functions/')) return J({ ok: true, total: 0, targeted: 0, sent: 0, results: [] });
      const fn = (u.split('/rpc/')[1] || '').split('?')[0]; let a = {}; try { a = JSON.parse(q.postData() || '{}'); } catch (e) {}
      const head = srv.notes.length, stamp = '2026-12-28T00:00:00+00:00';
      if (fn === 'dory_get_stamps') return J([{ updated_at: stamp, chat_head: head }]);
      if (fn === 'dory_get_board') return J([{ room: 'recap-room', data: board, updated_at: stamp }]);
      if (fn === 'dory_get_board_stamp') return J([{ updated_at: stamp }]);
      if (fn === 'dory_get_notes') { const l = a.p_after > 0 ? srv.notes.slice(a.p_after) : srv.notes.slice(-a.p_limit); return J(l.length ? l.map(n => ({ id: n.id, seq: srv.notes.indexOf(n) + 1, data: n, head, chat_read: {} })) : [{ id: null, seq: null, data: null, head, chat_read: {} }]); }
      if (fn === 'dory_get_notes_before') {
        srv.calls.push(a.p_before); await sleep(srv.slow || 0);
        if (srv.fail) return r.fulfill({ status: 500, contentType: 'application/json', body: '{}' });
        return J(srv.notes.filter(n => !n.deleted && n.createdAt < a.p_before).sort((x, y) => y.createdAt - x.createdAt).slice(0, a.p_limit).map(data => ({ data })));
      }
      if (fn === 'dory_put_notes') { a.p_notes.forEach(n => { srv.puts.push(n); srv.notes.push(n); }); return J([{ head: srv.notes.length, rejected: [] }]); }
      if (fn === 'dory_answers_since') return J(a.p_since ? [] : qa);
      if (/upsert_board/.test(fn)) return J([{ updated_at: stamp, conflict: false }]);
      return J([]);
    });
    const pg = await ctx.newPage(); pg.setDefaultTimeout(6000); const errs = []; pg.on('pageerror', e => errs.push(String(e)));
    await pg.clock.install({ time: NOW });
    await pg.addInitScript(([u, m]) => { if (localStorage.getItem('couple-board:config:v1')) return;
      localStorage.setItem('couple-board:config:v1', JSON.stringify({ user: m, userManual: true, supa: { url: u, key: 'anon-key-for-test-0123456789abcdef', room: 'recap-room' } })); }, [SB, M]);
    await pg.goto('http://127.0.0.1:' + PORT + '/#tab=today');
    const st = () => pg.evaluate(() => CoupleBoardApp._debug.recap.state());
    const open = () => pg.evaluate(() => CoupleBoardApp._debug.recap.isOpen());
    const card = async () => { const s = await st(); return s.cards[s.i]; };
    const txt = s => pg.textContent(s);
    const shot = async s => { await sleep(650); if (OUT) await pg.screenshot({ path: OUT + '-' + s + '-' + scheme + '.png' }); };
    const fits = () => pg.evaluate(() => { const s = document.getElementById('recapStage'), w = innerWidth; return { over: s.scrollHeight - s.clientHeight, wide: [...s.querySelectorAll('*')].filter(e => { const r = e.getBoundingClientRect(); return r.width && (r.left < -1 || r.right > w + 1); }).map(e => e.className) }; });
    const tapAt = async x => { const v = pg.viewportSize(); await pg.touchscreen.tap(v.width * x, v.height * .16); await sleep(150); };

    // --- 오늘 탭 카드
    ok(await wait(() => pg.isVisible('#todayRecapOpen')), T('12월 28일: 오늘 탭 맨 위에 카드'), await txt('#todayRecap'));
    ok(await pg.evaluate(() => { const a = document.getElementById('todayRecap').getBoundingClientRect(), h = document.getElementById('todayHero').getBoundingClientRect(); return a.bottom <= h.top; }), T('두 사람 무대보다 위'));
    await wait(() => pg.evaluate(() => CoupleBoardApp._debug.board().notes.length >= 400));
    await shot('today');
    await pg.tap('#todayRecapHide'); await sleep(200);
    ok(!(await pg.isVisible('#todayRecap')) && (await txt('#toast')).includes('설정에서'), T('✕ → 숨기고 어디서 다시 보는지 알려 줌'));
    await pg.tap('#toast .toast-undo'); await sleep(200);
    ok(await pg.isVisible('#todayRecap'), T('되돌리기'));

    // --- 세는 동안 · 다 센 뒤
    srv.slow = 250;
    await pg.tap('#todayRecapOpen'); await sleep(200);
    ok(await open() && (await card()) === 'cover' && (await txt('.rc-title')).includes('2026') && (await txt('#recapStage')).includes('함께한 지 1,032일째'), T('표지'), await txt('#recapStage'));
    ok((await txt('.rc-eyebrow')) === '도리보드에 담은 32일' || (await st()).count.state === 'busy', T('담은 기간'), await txt('.rc-eyebrow'));
    await tapAt(.8);
    ok((await card()) === 'chat' && (await txt('#recapStage')).includes('세는 중'), T('오른쪽을 누르면 다음 · 세는 동안은 그렇다고 알려 줌'), await txt('#recapStage'));
    await shot('counting');
    ok(await wait(async () => (await st()).count.state === 'ok'), T('예전 채팅까지 다 셈'));
    let s = await st();
    ok(s.st.chat.n === want.length, T('채팅 수 = 서버의 올해 채팅(작년·지운 것 빼고)'), [s.st.chat.n, want.length]);
    const topDay = Object.keys(perDay).sort((x, y) => perDay[y] - perDay[x])[0];
    ok(s.st.chat.day === topDay && s.st.chat.dayN === perDay[topDay] && (await txt('#recapStage')).includes('12월 24일'), T('가장 수다스러웠던 날'), [s.st.chat.day, s.st.chat.dayN]);
    ok((await txt('#recapStage')).includes('사랑해') && s.st.chat.stickers[0].n === want.filter(n => n.stk).length, T('가장 많이 쓴 이모티콘'), s.st.chat.stickers);
    ok(!/채팅 \d+/.test(await txt('#recapStage')), T('채팅 글은 꺼내지 않음'));
    ok(srv.calls.length <= 6 && s.st.first === '2026-11-27' && s.st.span === 32, T('몇 번만 받음 · 기간 32일'), [srv.calls.length, s.st.first, s.st.span]);
    const saved = await pg.evaluate(() => localStorage.getItem('couple-board:recap:v1'));
    ok(!/채팅 \d/.test(saved) && saved.length < 20000, T('폰에는 숫자와 사진 주소만'), saved.length);
    const seen = {}; await pg.evaluate(() => CoupleBoardApp._debug.recap.go(-9)); await sleep(100);
    for (let i = 0; i < 7; i++) {
      const k = await card(); await sleep(500); const f = await fits(); seen[k] = await txt('#recapStage');
      ok(!f.wide.length && f.over <= 2, T(k + ' 카드가 화면 안에 다 보임'), f); await shot(k);
      if (k === 'dates') { await pg.keyboard.press('ArrowLeft'); await sleep(100); ok((await card()) === 'chat', T('← 키로 앞 장')); await pg.keyboard.press('ArrowRight'); await sleep(100); }
      if (k === 'end') break;
      await pg.tap('#recapNext'); await sleep(100);
    }
    ok((await st()).cards.join() === 'cover,chat,dates,photos,qa,did,end', T('카드 7장'), (await st()).cards);
    ok(/2곳/.test(seen.dates) && seen.dates.includes('노을이 예뻤어') && seen.dates.includes('다리 아팠지만 최고') && seen.dates.includes('또 가고 싶은 곳 1곳') && !seen.dates.includes('부산') && !seen.dates.includes('제주'), T('데이트: 올해 다녀온 곳과 두 사람 후기'), seen.dates);
    ok(/2일/.test(seen.qa) && seen.qa.includes('도리의 답 1'), T('질문: 둘 다 답한 날 · 하트 받은 답'), seen.qa);
    ok(/할 일2개/.test(seen.did) && seen.did.includes('김장하기') && /하트3개/.test(seen.did), T('같이 해낸 것(비운 할 일도 셈)'), seen.did);
    // --- 사진: 고르게 9장, 못 받는 사진은 칸째 뺌, 퀴즈 그림은 아님
    const ph = (await st()).st.photos;
    await pg.evaluate(() => CoupleBoardApp._debug.recap.go(-3)); await sleep(700);
    const g = await pg.evaluate(() => { const g = document.querySelector('.rc-photos'), r = g.getBoundingClientRect(); return { n: g.children.length, wide: r.width / g.closest('.rc-stage').clientWidth }; });
    ok(g.n >= 8 && g.n <= 9 && g.wide > .85, T('사진 모음이 화면 폭에 꽉 참(못 받는 사진은 칸째 뺌)'), g); await pg.evaluate(() => CoupleBoardApp._debug.recap.go(9)); await sleep(100);
    ok(ph.n === want.filter(n => n.photo && !n.quiz).length && !ph.list.some(p => p.u.includes('photo-q')), T('사진 수(퀴즈 그림 빼고)'), ph.n);
    // --- 앞 장: 왼쪽 누르기 · 밀기
    await tapAt(.1); ok((await card()) === 'did', T('왼쪽을 누르면 앞 장'));
    const swipe = dx => pg.evaluate(dx => { const el = document.getElementById('recapStage'); const t = x => new Touch({ identifier: 1, target: el, clientX: x, clientY: 300 }); el.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, touches: [t(200)] })); el.dispatchEvent(new TouchEvent('touchend', { bubbles: true, changedTouches: [t(200 + dx)] })); }, dx);
    await swipe(130); ok((await card()) === 'qa', T('오른쪽으로 밀면 앞 장')); await sleep(450); await swipe(-130); await sleep(450); await swipe(-130);
    ok((await card()) === 'end', T('왼쪽으로 밀면 다음 장')); await sleep(450);
    await tapAt(.8); ok(await open() && (await card()) === 'end', T('마지막 장에서 눌러도 닫히지 않음'));

    // --- 이미지
    ok(await wait(async () => (await st()).blob > 10000), T('이미지가 만들어짐'), (await st()).blob);
    const label = await pg.getAttribute('.rc-image', 'aria-label');
    ok(label.includes('함께한 날 1,032일') && label.includes('주고받은 채팅 ' + want.length.toLocaleString('ko-KR') + '개') && label.includes('다녀온 데이트 2곳') && !/예뻤어/.test(label), T('대표 숫자 4개'), label);
    if (name === 'iPhone 14 Pro') {
      await pg.evaluate(() => { window.__sh = []; navigator.canShare = d => !!(d && d.files); navigator.share = d => { window.__sh.push([d.files[0].name, d.files[0].type, d.files[0].size > 10000]); return Promise.resolve(); }; });
      await pg.tap('#recapSave'); await sleep(200);
      ok(JSON.stringify(await pg.evaluate(() => window.__sh)) === '[["dory-2026.png","image/png",true]]', T('아이폰은 공유 창(이미지 저장)'), await pg.evaluate(() => window.__sh));
    } else {
      const [dl] = await Promise.all([pg.waitForEvent('download'), pg.tap('#recapSave')]);
      ok(dl.suggestedFilename() === 'dory-2026.png', T('갤럭시는 바로 내려받기'), dl.suggestedFilename());
      if (OUT) await dl.saveAs(OUT + '-image.png');
    }
    const n0 = srv.puts.length;
    await pg.tap('#recapSend'); await sleep(150);
    ok((await txt('#recapSend')) === '보냈어요 ✓' && await pg.isDisabled('#recapSend'), T('채팅에 보내기는 한 번만'));
    ok(await wait(() => srv.puts.length > n0), T('서버로 올라감'));
    const sent = srv.puts[srv.puts.length - 1] || {};
    ok(srv.uploads === 1 && sent.text === '우리의 2026' && /^https:/.test(sent.photo || '') && sent.author === M, T('사진은 Storage 주소로'), sent);
    await shot('sent');
    if (await pg.isVisible('#toast .toast-undo')) await pg.tap('#toast .toast-undo'); else await pg.evaluate(() => { CoupleBoardApp._debug.recap.close(); CoupleBoardApp._debug.setTab('notes'); });
    await sleep(500);
    ok(!(await open()) && await pg.evaluate(() => document.querySelector('.view.active').id) === 'view-notes' && await pg.evaluate(() => /우리의 2026/.test([...document.querySelectorAll('#noteList .msg')].pop().textContent)), T('보기 → 채팅에 그 그림'));

    // --- 다시 열기: 늘어난 만큼만 · 뒤로 가기
    await pg.tap('.tabbar [data-tab="today"]'); await sleep(400);
    const c0 = srv.calls.length;
    await pg.tap('#todayRecapOpen'); await sleep(700);
    s = await st();
    ok(s.count.state === 'ok' && srv.calls.length - c0 <= 1 && s.st.chat.n === want.length + 1, T('다시 열면 처음부터 받지 않고 숫자도 맞음'), [srv.calls.length - c0, s.st.chat.n]);
    await pg.goBack(); await sleep(400);
    ok(!(await open()) && await pg.evaluate(() => document.querySelector('.view.active').id) === 'view-today' && await pg.evaluate(() => document.body.style.overflow) === '', T('뒤로 가기는 돌아보기만 닫음'));

    // --- 보는 중에 알림(주소)으로 들어오면 가리지 않게 닫힘
    await pg.tap('#todayRecapOpen'); await sleep(300);
    await pg.evaluate(() => { location.hash = '#tab=notes'; }); await sleep(500);
    ok(!(await open()) && await pg.evaluate(() => document.querySelector('.view.active').id) === 'view-notes', T('알림으로 채팅을 열면 돌아보기는 닫힘'));
    await pg.tap('.tabbar [data-tab="today"]'); await sleep(400);
    await pg.evaluate(() => CoupleBoardApp._debug.setTab('today')); await sleep(300);
    await pg.evaluate(() => CoupleBoardApp._debug.qa.open()); await sleep(300);
    await pg.evaluate(() => { location.hash = '#tab=notes'; }); await sleep(500);
    ok(!(await pg.evaluate(() => CoupleBoardApp._debug.qa.isOpen())) && await pg.evaluate(() => document.querySelector('.view.active').id) === 'view-notes', T('다른 창(오늘의 질문)도 마찬가지'));
    await pg.evaluate(() => CoupleBoardApp._debug.setTab('today')); await sleep(300);
    // --- 폰 저장 공간이 꽉 차도 다 센 숫자 그대로
    await pg.evaluate(() => { localStorage.removeItem('couple-board:recap:v1'); const o = Storage.prototype.setItem; window.__set = o; Storage.prototype.setItem = function (k, v) { if (k === 'couple-board:recap:v1') throw new Error('QuotaExceededError'); return o.call(this, k, v); }; });
    await pg.tap('#todayRecapOpen'); await sleep(150); await wait(async () => (await st()).count.state === 'ok'); await sleep(150);
    ok((await st()).st.chat.n === want.length + 1, T('저장 공간이 꽉 차도 숫자가 줄지 않음'), (await st()).st.chat.n);
    await pg.evaluate(() => { Storage.prototype.setItem = window.__set; CoupleBoardApp._debug.recap.close(); }); await sleep(300);
    await pg.goto('http://127.0.0.1:' + PORT + '/?r=0#tab=today'); await wait(() => pg.isVisible('#todayRecapOpen')); await sleep(800);
    // --- 서버가 안 되면: 최근 것만 셌다고 알리고 다시 세기
    await pg.evaluate(() => localStorage.removeItem('couple-board:recap:v1')); srv.fail = true; srv.slow = 0;
    await pg.tap('#todayRecapOpen'); await wait(async () => (await st()).count.state === 'fail'); await pg.tap('#recapNext'); await sleep(200);
    ok((await txt('#recapStage')).includes('최근 채팅만 센 숫자') && (await st()).st.chat.n < want.length, T('못 받으면 최근 것만 셌다고 알림'), await txt('#recapStage'));
    await pg.evaluate(() => CoupleBoardApp._debug.recap.go(9)); await sleep(200);
    ok(!(await pg.getAttribute('.rc-image', 'aria-label')).includes('채팅'), T('덜 센 수는 이미지에 넣지 않음'), await pg.getAttribute('.rc-image', 'aria-label'));
    await pg.evaluate(() => CoupleBoardApp._debug.recap.go(-5)); await sleep(150); srv.fail = false;
    await pg.tap('#recapRetry'); await wait(async () => (await st()).count.state === 'ok'); await sleep(150);
    ok((await card()) === 'chat' && (await st()).st.chat.n === want.length + 1, T('다시 세기'), (await st()).st.chat.n);
    // 글자를 가장 크게 해도 넘치지 않고(세로는 스크롤) 닫기·넘기기가 눌린다
    await pg.evaluate(() => document.documentElement.style.fontSize = '19.2px');
    for (const k of (await st()).cards) { await pg.evaluate(k => { const r = CoupleBoardApp._debug.recap, s = r.state(); r.go(s.cards.indexOf(k) - s.i); }, k); await sleep(500); const f = await fits(); ok(!f.wide.length, T('글자 아주 크게: ' + k), f); }
    ok(await pg.evaluate(() => ['recapPrev', 'recapClose'].every(id => { const r = document.getElementById(id).getBoundingClientRect(); return r.width >= 44 && r.height >= 44 && r.bottom <= innerHeight && r.top >= 0; })), T('닫기·넘기기 단추는 손가락 크기'));
    await shot('big'); await pg.tap('#recapClose'); await sleep(300);

    // --- 설정에서 · 1월
    await pg.evaluate(() => CoupleBoardApp._debug.setTab('settings')); await sleep(300);
    ok(await pg.isVisible('#recapOpen') && (await txt('#recapOpen')).includes('우리의 2026'), T('설정에 다시 보기'), await txt('#recapOpen'));
    await pg.evaluate(() => document.getElementById('recapOpen').scrollIntoView({ block: 'center' })); await shot('settings');
    await pg.clock.setFixedTime(Date.parse('2027-01-03T12:00:00+09:00')); await pg.goto('http://127.0.0.1:' + PORT + '/?r=1#tab=today'); await sleep(900);
    ok(await pg.isVisible('#todayRecap') && (await txt('#todayRecap')).includes('2026'), T('1월 3일에도 2026년 카드'));
    await pg.tap('#todayRecapOpen'); await sleep(500);
    ok((await txt('#recapStage')).includes('이날까지 1,035일') && (await st()).st.asof === '2026-12-31', T('해가 바뀌면 12월 31일까지'), await txt('#recapStage'));
    await pg.clock.setFixedTime(Date.parse('2027-01-08T12:00:00+09:00')); await pg.goto('http://127.0.0.1:' + PORT + '/?r=2#tab=today'); await sleep(900);
    ok(!(await pg.isVisible('#todayRecap')), T('1월 8일부터는 오늘 탭에서 사라짐'));
    await pg.evaluate(() => CoupleBoardApp._debug.setTab('settings')); await sleep(300);
    ok(await pg.isVisible('#recapOpen'), T('설정에는 남음')); await pg.tap('#recapOpen'); await sleep(300); ok(await open(), T('설정에서 열림'));
    ok(!errs.length, T('앱 오류 없음'), errs);
    await ctx.close();
  }
  // --- 기록이 거의 없는 보드: 빈 카드는 빼고, 아무것도 없으면 안 뜸
  for (const [label, data, want] of [['빈 보드', {}, null], ['데이트 하나뿐', { plans: [{ id: 'p', title: '한강', done: true, createdAt: NOW - DAY, updatedAt: 1 }] }, 'cover,dates,end']]) {
    const ctx = await b.newContext({ ...devices['iPhone 14 Pro'], serviceWorkers: 'block', timezoneId: 'Asia/Seoul' });
    await ctx.route(u => !/^(127\.0\.0\.1)$/.test(u.hostname), r => r.abort());
    const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', e => errs.push(String(e))); await pg.clock.install({ time: NOW });
    await pg.addInitScript(d => { localStorage.setItem('couple-board:config:v1', JSON.stringify({ user: '도리', userManual: true })); localStorage.setItem('couple-board:data:v1', JSON.stringify(Object.assign({ shopping: [], plans: [], anniversaries: [], notes: [] }, d))); }, data);
    await pg.goto('http://127.0.0.1:' + PORT + '/#tab=today'); await sleep(800);
    const vis = await pg.isVisible('#todayRecap');
    if (!want) ok(!vis, label + ': 카드가 안 뜸');
    else { await pg.tap('#todayRecapOpen'); await sleep(300); ok((await pg.evaluate(() => CoupleBoardApp._debug.recap.state().cards.join())) === want, label + ': 있는 카드만', want); await pg.evaluate(() => CoupleBoardApp._debug.recap.go(9)); await sleep(700); if (OUT) await pg.screenshot({ path: OUT + '-few.png' }); }
    ok(!errs.length, label + ': 앱 오류 없음', errs); await ctx.close();
  }
  await b.close();
  const f = res.filter(x => !x).length;
  console.log(res.length + ' checks, ' + f + ' failure(s)'); process.exit(f ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
