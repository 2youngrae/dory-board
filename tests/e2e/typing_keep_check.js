const { chromium, devices } = require('playwright'); const http = require('http'), fs = require('fs'), path = require('path');
// 글을 쓰는 중에 새 소식이 와도 키보드가 내려가지 않는지(v1.9.52).
//   폰은 '글을 쓰던 칸이 화면에서 떼어지는 순간' 키보드를 내린다. 그래서 새 소식 뒤에도 같은 칸이 그대로 있고(떼었다 붙이지도 않고) 포커스가 남아 있는지 본다.
// node tests/e2e/typing_keep_check.js <저장소> <스크린샷 경로 앞부분>
const ROOT = process.argv[2], OUT = process.argv[3], PORT = 8824;
http.createServer((q, r) => { const u = q.url.split('?')[0]; const p = path.join(ROOT, decodeURIComponent(u)) + (u.endsWith('/') ? 'index.html' : '');
  fs.readFile(p, (e, d) => { if (e) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'content-type': p.endsWith('.js') ? 'text/javascript' : p.endsWith('.css') ? 'text/css' : p.endsWith('.webp') ? 'image/webp' : 'text/html' }); r.end(d); }); }).listen(PORT);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const res = []; const ok = (c, n, x) => { res.push(!!c); console.log((c ? 'ok   ' : 'FAIL ') + n + (x !== undefined ? '  ' + JSON.stringify(x) : '')); };
const M = '모고도리', D = '도리', NOW = Date.parse('2026-12-29T15:00:00+09:00'), TODAY = '2026-12-29';
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ ...devices['iPhone 14 Pro'], serviceWorkers: 'block', timezoneId: 'Asia/Seoul', locale: 'ko-KR' });
  let rows = [], slow = 0, down = false, calls = 0;
  await ctx.route(u => u.hostname !== '127.0.0.1', async r => {
    const u = r.request().url();
    if (!/typing-test\.supabase\.co\/rest\/v1\/rpc\/dory_answer/.test(u)) return r.abort();
    if (down) return r.abort();
    const a = JSON.parse(r.request().postData() || '{}'); calls++;
    if (/answer_save/.test(u)) { rows = rows.filter(x => !(x.day === a.p_day && x.user_name === M)).concat([{ day: a.p_day, user_name: M, qid: a.p_qid, answer: a.p_answer, answered: true, heart: false, updated_at: new Date(NOW + calls * 1000).toISOString() }]); }
    const wait = slow; if (wait) await sleep(wait);
    const mine = rows.some(x => x.user_name === M && x.day === TODAY);
    await r.fulfill({ contentType: 'application/json', body: JSON.stringify(rows.map(x => x.user_name === M || mine ? x : Object.assign({}, x, { answer: null }))) }).catch(() => {});
  });
  const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', e => errs.push(String(e)));
  await pg.clock.install({ time: NOW });
  await pg.addInitScript(([m, d, now]) => {
    localStorage.setItem('couple-board:config:v1', JSON.stringify({ user: m, userManual: true, supa: { url: 'https://typing-test.supabase.co', key: 'anon-key-for-test-0123456789abcdef', room: 'typing-room' } }));
    localStorage.setItem('couple-board:data:v1', JSON.stringify({ shopping: [], anniversaries: [], plans: [], bucket: [{ id: 'b0', title: '제주 한 달', by: d, createdAt: 1, updatedAt: 1 }],
      notes: [{ id: 'q1', author: d, text: '[그림 퀴즈]', photo: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', quiz: { a: 'c0c8ac93', cat: '과일' }, createdAt: now - 6e4, updatedAt: now - 6e4 }] }));
  }, [M, D, NOW]);
  await pg.goto('http://127.0.0.1:' + PORT + '/#tab=notes'); await sleep(900);
  /* 칸을 잡아 두고, 화면에서 한 번이라도 떼어지거나 포커스를 잃으면 적는다 */
  const watch = sel => pg.evaluate(sel => { const el = document.querySelector(sel); el.focus(); window.__w = { el, lost: 0 }; el.addEventListener('blur', () => window.__w.lost++);
    if (window.__mo) window.__mo.disconnect(); window.__mo = new MutationObserver(l => l.forEach(m => m.removedNodes.forEach(n => { if (n === el || (n.contains && n.contains(el))) window.__w.lost++; }))); window.__mo.observe(document.body, { childList: true, subtree: true }); }, sel);
  const state = () => pg.evaluate(() => { const w = window.__w; return { lost: w.lost, focus: document.activeElement === w.el, live: document.contains(w.el), v: w.el.value }; });
  const good = (s, v) => s.lost === 0 && s.focus && s.live && s.v === v;
  let n = 1; const answer = (day, text, more) => { n++; rows = rows.filter(x => !(x.day === day && x.user_name === D)).concat([Object.assign({ day, user_name: D, qid: 'q3', answer: text, answered: true, heart: false, updated_at: new Date(NOW + n * 6e4).toISOString() }, more)]); };
  const fetchNow = async () => { await pg.evaluate(() => CoupleBoardApp._debug.qa.fetch(true)); await sleep(150); };

  // 1) 창을 열자마자 쓰기 시작 — 여는 순간 부른 답이 뒤늦게 도착
  slow = 900; await pg.click('#qaBar'); await sleep(350);
  await watch('#qaInput'); await pg.keyboard.type('오늘은 '); await sleep(1100); slow = 0;
  let s = await state(); ok(good(s, '오늘은 '), '오늘의 질문: 창을 열고 바로 쓰는데 서버 답이 늦게 와도 그대로', s);
  // 2) 상대가 답함(실시간 신호) — 자물쇠 안내는 바뀌고 내 칸은 그대로
  await pg.evaluate(() => { const e = document.getElementById('qaInput'); if (e !== document.activeElement) e.focus(); }); await watch('#qaInput');
  answer(TODAY, '비밀 답'); await fetchNow(); await pg.keyboard.type('둘이');
  s = await state(); ok(good(s, '오늘은 둘이'), '오늘의 질문: 쓰는 중에 상대가 답해도 이어서 써짐', s);
  const look = await pg.evaluate(() => ({ lock: !!document.querySelector('#qaBody .qa-ans.locked'), btn: document.getElementById('qaSubmit').textContent, n: document.querySelectorAll('#qaBody .qa-input').length, leak: document.getElementById('qaBody').textContent.includes('비밀 답'),
    order: [...document.querySelector('#qaBody .qa-card').children].map(e => e.className.split(' ').pop()) }));
  ok(look.lock && look.btn === '답하고 열어보기' && look.n === 1 && !look.leak, '그 사이 화면은 새 소식대로 바뀜(🔒 · 답하고 열어보기)', look);
  ok(JSON.stringify(look.order) === JSON.stringify(['qa-meta', 'qa-q', 'locked', 'qa-hint', 'qa-input', 'qa-actions']), '칸의 차례도 새로 그린 것과 같음', look.order);
  // 3) 한글을 조합하는 중에도(브라우저 조합 입력) 글자가 끊기지 않음
  const cdp = await ctx.newCDPSession(pg); await cdp.send('Input.imeSetComposition', { text: '사라', selectionStart: 2, selectionEnd: 2 });
  answer('2026-12-28', '어제 답'); await fetchNow(); await cdp.send('Input.imeSetComposition', { text: '사랑', selectionStart: 2, selectionEnd: 2 }); await cdp.send('Input.insertText', { text: '사랑' });
  s = await state(); ok(good(s, '오늘은 둘이사랑'), '한글 조합 중에 와도 글자가 겹치거나 끊기지 않음', s);
  // 4) 서버가 안 될 때도
  down = true; await fetchNow(); await sleep(200); down = false;
  s = await state(); ok(good(s, '오늘은 둘이사랑') && await pg.evaluate(() => /연결하지 못했어요/.test(document.getElementById('qaBody').textContent)), '인터넷이 끊겼다는 안내가 떠도 그대로', s); await fetchNow();
  ok(await pg.evaluate(() => !/연결하지 못했어요/.test(document.getElementById('qaBody').textContent)), '다시 연결되면 안내가 사라짐');
  // 5) 스크롤 자리 · 앱 새로 고침은 미룸
  ok(await pg.evaluate(() => (document.activeElement.blur(), CoupleBoardApp._debug.peerUpdate.busy())) === true, '쓰던 답이 있으면 키보드를 내려도 앱이 새로 고침하지 않음');
  // 6) 보내기 → 답이 열리고 입력칸이 사라짐
  await pg.click('#qaSubmit'); await sleep(400);
  ok(await pg.evaluate(() => !document.getElementById('qaInput') && document.getElementById('qaBody').textContent.includes('비밀 답') && document.querySelector('.qa-ans.mine .qa-text').textContent === '오늘은 둘이사랑'), '보내면 두 답이 열림');
  await pg.click('#qaEdit'); await sleep(100); await watch('#qaInput'); await pg.keyboard.press('End'); await pg.keyboard.type('!'); answer(TODAY, '비밀 답', { heart: false }); await fetchNow();
  s = await state(); ok(good(s, '오늘은 둘이사랑!'), '내 답을 고치는 중에도 그대로', s);
  await pg.click('#qaCancel'); await sleep(100); ok(await pg.evaluate(() => !document.getElementById('qaInput') && document.querySelector('.qa-ans.mine .qa-text').textContent === '오늘은 둘이사랑'), '취소하면 원래 답');
  await pg.evaluate(() => { window.__w.el.blur(); CoupleBoardApp._debug.qa.close(); }); await sleep(300);

  // 7) 다른 입력칸: 상대 채팅·할 일이 들어와 화면을 다시 그려도
  const peer = i => pg.evaluate(([i, d]) => { const D0 = CoupleBoardApp._debug, bd = D0.board(), t = Date.now() + i; bd.notes.push({ id: 'peer' + i, author: d, text: '새 채팅 ' + i, createdAt: t, updatedAt: t }); bd.shopping.push({ id: 'ps' + i, name: '새 할 일 ' + i, createdAt: t, updatedAt: t }); bd.bucket.push({ id: 'pb' + i, title: '새 버킷 ' + i, by: d, createdAt: t, updatedAt: t }); D0.render(); }, [i, D]);
  let i = 0;
  for (const [tab, sel, name] of [['notes', '#noteText', '채팅'], ['notes', '.msg-quiz-guess input', '그림 퀴즈 정답'], ['today', '#bucketInput', '버킷리스트'], ['shopping', '#shopName', '할 일 추가']]) {
    await pg.evaluate(t => CoupleBoardApp._debug.setTab(t), tab); await sleep(400);
    if (!(await pg.$(sel)) || !(await pg.isVisible(sel))) { const add = await pg.$('.view.active [data-add], .view.active .add-toggle, #shopAddToggle'); if (add) { await add.click(); await sleep(300); } }
    if (!(await pg.$(sel))) { ok(false, name + ': 칸을 찾지 못함'); continue; }
    await watch(sel); await pg.keyboard.type('쓰는 '); await peer(++i); await sleep(150); await pg.keyboard.type('중');
    s = await state(); ok(good(s, '쓰는 중'), name + ': 새 소식이 와도 그대로', s);
    if (tab === 'today') ok(await pg.evaluate(i => /새 버킷/.test(document.getElementById('todayBucket').textContent) && document.querySelectorAll('#bucketInput').length === 1, i), '버킷리스트: 새 항목은 바로 보임');
    if (/퀴즈/.test(name)) { // 틀린 답을 보내면 새 칸(빈칸) + 땡!
      await pg.keyboard.press('Enter'); await sleep(300);
      ok(await pg.evaluate(() => /땡! 쓰는 중/.test(document.getElementById('noteList').textContent) && document.querySelector('.msg-quiz-guess input').value === '' && document.querySelectorAll('.msg-quiz-guess').length === 1), '그림 퀴즈: 틀리면 땡! 하고 빈칸');
      ok(await pg.evaluate(() => { const l = [...document.querySelectorAll('#noteList .msg')].map(e => e.getAttribute('data-note-id')); return l.join() === 'q1,peer1,peer2' && new Set(l).size === l.length; }), '채팅 순서·개수 그대로', await pg.evaluate(() => [...document.querySelectorAll('#noteList .msg')].map(e => e.getAttribute('data-note-id'))));
    }
    await pg.evaluate(() => { window.__w.el.value = ''; window.__w.el.dispatchEvent(new Event('input', { bubbles: true })); window.__w.el.blur(); });
  }
  if (OUT) await pg.screenshot({ path: OUT + '-end.png' });
  ok(!errs.length, '앱 오류 없음', errs);
  await b.close(); const f = res.filter(x => !x).length; console.log(res.length + ' checks, ' + f + ' failure(s)'); process.exit(f ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
