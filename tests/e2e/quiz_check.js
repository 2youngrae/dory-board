const { chromium } = require('playwright'); const http = require('http'), fs = require('fs'), path = require('path');
// 그림 퀴즈 점검(v1.9.22): 미니게임 목록 → 채팅 탭 그리기 시트 → 그려서 보내기 → 상대 폰(받은 쪽지)에서 맞히기·포기 → 낸 쪽에 정답 공개
// node tests/e2e/quiz_check.js <저장소> <스크린샷 경로 앞부분>
const ROOT = process.argv[2], OUT = process.argv[3];
const srv = http.createServer((q, r) => { const u = q.url.split('?')[0]; const p = path.join(ROOT, decodeURIComponent(u)) + (u.endsWith('/') ? 'index.html' : '');
  fs.readFile(p, (e, d) => { if (e) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'content-type': p.endsWith('.js') ? 'text/javascript' : p.endsWith('.css') ? 'text/css' : p.endsWith('.svg') ? 'image/svg+xml' : 'text/html' }); r.end(d); }); }).listen(8797);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const res = []; const ok = (c, n, x) => { res.push(c); console.log((c ? 'ok   ' : 'FAIL ') + n + (x ? '  ' + x : '')); };
(async () => {
  const b = await chromium.launch();
  async function phone(user, scheme) {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, serviceWorkers: 'block', colorScheme: scheme, timezoneId: 'Asia/Seoul' });
    await ctx.route(/open-meteo|dapi\.kakao|daumcdn|jsdelivr|unpkg|googleapis|supabase/, r => r.abort());
    const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', e => errs.push(String(e)));
    await pg.addInitScript(u => {
      const t = Date.now();
      localStorage.setItem('couple-board:config:v1', JSON.stringify({ user: u, userManual: true }));
      localStorage.setItem('couple-board:data:v1', JSON.stringify({ shopping: [], plans: [], anniversaries: [], notes: [
        { id: 'n1', author: '도리', text: '오늘 뭐 먹지?', createdAt: t - 300000, updatedAt: t - 300000 },
        { id: 'n2', author: '모고도리', text: '퀴즈 낼게 맞혀 봐 ㅋㅋ', createdAt: t - 200000, updatedAt: t - 200000 }
      ] }));
    }, user);
    await pg.goto('http://127.0.0.1:8797/#tab=today'); await sleep(1200);
    return { ctx, pg, errs };
  }
  const D = () => 'CoupleBoardApp._debug';
  for (const scheme of ['light', 'dark']) {
    const A = await phone('모고도리', scheme), B = await phone('도리', scheme);
    // 오늘 탭 게임 칸에 그림 퀴즈
    ok(await A.pg.evaluate(() => !!document.querySelector('[data-today-game="quiz"]')), scheme + ' 오늘 탭 게임 칸에 그림 퀴즈');
    // 미니게임 목록 → 그림 퀴즈 카드
    await A.pg.evaluate(() => { location.hash = '#tab=notes'; }); await sleep(500);
    await A.pg.click('#noteGameBtn'); await sleep(400);
    const cards = await A.pg.evaluate(() => [...document.querySelectorAll('#gameBody [data-game]')].map(x => x.dataset.game).join(','));
    ok(cards === 'jump,stack,tap,fly,balloon,moon,curl,quiz', scheme + ' 목록: 게임 7개 + 그림 퀴즈', cards);
    ok(await A.pg.evaluate(() => !document.querySelector('#noteForm [aria-label*="그림"]')), scheme + ' 채팅 입력줄에는 그림 버튼 없음');
    await A.pg.screenshot({ path: OUT + '-' + scheme + '-list.png' });
    await A.pg.click('[data-game="quiz"]'); await sleep(500);
    const st = await A.pg.evaluate(() => ({ open: CoupleBoardApp._debug.quiz.isOpen(), game: CoupleBoardApp._debug.game.isOpen(), tab: document.body.dataset.tab || location.hash, back: CoupleBoardApp._debug.quiz.back(), d: CoupleBoardApp._debug.quiz.draw(), word: document.getElementById('drawWord').textContent, cat: document.getElementById('drawWordCat').textContent }));
    ok(st.open && !st.game && st.back.join(',') === 'draw', scheme + ' 누르면 게임 창 닫고 그리기 시트(뒤로 가기 칸 이어받음)', JSON.stringify(st));
    ok(st.word && st.word === st.d.word && st.cat.indexOf(st.d.cat) >= 0 && st.cat.indexOf('도리에겐 안 보여요') >= 0, scheme + ' 제시어·분류 표시', st.word + ' / ' + st.cat);
    ok(await A.pg.isDisabled('#drawSend'), scheme + ' 그리기 전에는 보내기 닫힘');
    await A.pg.click('#drawReroll');
    const w2 = await A.pg.textContent('#drawWord');
    ok(w2 && w2 !== st.word, scheme + ' 🔄 다른 거 → 다른 제시어', st.word + ' → ' + w2);
    // 직접 쓰기
    await A.pg.click('#drawOwn');
    ok(await A.pg.isVisible('#drawWordInput'), scheme + ' ✏️ 직접 → 입력칸');
    await A.pg.fill('#drawWordInput', '붕어빵');
    // 마우스로 그리기: 둥근 몸통 + 꼬리
    const pb = await A.pg.locator('#drawPad').boundingBox();
    ok(pb && pb.width > 300 && pb.height > 200, scheme + ' 그리는 칸 크기', pb && Math.round(pb.width) + 'x' + Math.round(pb.height));
    const cx = pb.x + pb.width * 0.45, cy = pb.y + pb.height * 0.5;
    await A.pg.mouse.move(cx + 80, cy); await A.pg.mouse.down();
    for (let a = 0; a <= 64; a++) { const t = a / 64 * Math.PI * 2; await A.pg.mouse.move(cx + Math.cos(t) * 80, cy + Math.sin(t) * 50); }
    await A.pg.mouse.up();
    await A.pg.click('#drawColors [data-color="#e8556d"]');
    await A.pg.mouse.move(cx + 80, cy); await A.pg.mouse.down(); await A.pg.mouse.move(cx + 130, cy - 35, { steps: 6 }); await A.pg.mouse.move(cx + 130, cy + 35, { steps: 6 }); await A.pg.mouse.move(cx + 80, cy, { steps: 6 }); await A.pg.mouse.up();
    await A.pg.mouse.click(cx - 45, cy - 8); // 눈(점)
    ok(await A.pg.evaluate(() => CoupleBoardApp._debug.quiz.draw().strokes) === 3 && !(await A.pg.isDisabled('#drawSend')), scheme + ' 세 획 그림 → 보내기 열림');
    // 지우개 한 획 → 되돌리기
    await A.pg.click('#drawEraser');
    await A.pg.mouse.move(cx - 60, cy + 60); await A.pg.mouse.down(); await A.pg.mouse.move(cx - 20, cy + 60, { steps: 4 }); await A.pg.mouse.up();
    ok(await A.pg.evaluate(() => CoupleBoardApp._debug.quiz.draw().strokes) === 4, scheme + ' 지우개도 한 획');
    await A.pg.click('#drawUndo');
    ok(await A.pg.evaluate(() => CoupleBoardApp._debug.quiz.draw().strokes) === 3, scheme + ' 되돌리기');
    await A.pg.click('#drawPen');
    await A.pg.screenshot({ path: OUT + '-' + scheme + '-sheet.png' });
    await A.pg.click('#drawSend'); await sleep(600);
    ok(!(await A.pg.evaluate(() => CoupleBoardApp._debug.quiz.isOpen())) && (await A.pg.evaluate(() => CoupleBoardApp._debug.quiz.back().length)) === 0, scheme + ' 보내면 시트 닫힘(뒤로 가기 칸도 걷음)');
    const sent = await A.pg.evaluate(() => { const n = CoupleBoardApp._debug.board().notes.filter(x => x.quiz)[0]; return n; });
    ok(sent && /^data:image\/jpeg;base64,/.test(sent.photo) && sent.text === '🎨 그림 퀴즈' && !('len' in sent.quiz) && JSON.stringify(sent).indexOf('붕어빵') < 0, scheme + ' 쪽지: 그림 + 감춘 정답 + 예전 앱용 글(v1.9.32: 글자 수 없음)', sent && sent.text);
    const mine = await A.pg.evaluate(() => { const m = document.querySelector('.msg.mine .msg-quiz'); return m && { t: m.textContent, img: !!m.querySelector('img'), slots: m.querySelectorAll('.msg-quiz-slots i').length, input: !!m.querySelector('input') }; });
    ok(mine && mine.img && mine.slots === 3 && mine.t.indexOf('정답 붕어빵') >= 0 && !mine.input, scheme + ' 내 말풍선: 그림·글자 칸·정답(나만)·맞히기 칸 없음', mine && mine.t);
    await A.pg.screenshot({ path: OUT + '-' + scheme + '-mine.png' });
    // 도리 폰으로 전달(실시간 쪽지)
    await B.pg.evaluate(() => { location.hash = '#tab=notes'; }); await sleep(400);
    await B.pg.evaluate(item => CoupleBoardApp._debug.quiz.recv({ event: 'note', payload: { user: '모고도리', item: item, sentAt: Date.now() } }), sent); await sleep(400);
    const th = await B.pg.evaluate(() => { const m = document.querySelector('.msg.theirs .msg-quiz'); return m && { t: m.textContent, input: !!m.querySelector('.msg-quiz-guess input'), slots: m.querySelectorAll('.msg-quiz-slots i').length, aria: [...m.querySelectorAll('[aria-label]')].map(e => e.getAttribute('aria-label')).join('|') }; });
    ok(th && th.input && th.t.indexOf('🎨 모고도리의 그림 퀴즈') >= 0 && th.t.indexOf('붕어빵') < 0, scheme + ' 도리: 그림 + 맞히기 칸(정답 안 보임)', th && th.t);
    ok(th && th.slots === 0 && !/글자/.test(th.t) && !/글자/.test(th.aria), scheme + ' 도리: 글자 수(글·글자 칸) 안 보임(v1.9.32)', th && JSON.stringify(th));
    const qp = await B.pg.evaluate(it => CoupleBoardApp._debug.stickers.push(it), sent);
    ok(qp && qp.body === '맞혀 봐요!' && !/글자/.test(qp.body), scheme + ' 알림에도 글자 수 없음', qp && qp.body);
    const qpc = await B.pg.evaluate(it => CoupleBoardApp._debug.stickers.push(Object.assign({}, it, { quiz: Object.assign({}, it.quiz, { cat: '음식' }) })), sent);
    ok(qpc && qpc.body === '음식 — 맞혀 봐요!', scheme + ' 분류가 있으면 분류만 알림', qpc && qpc.body);
    await B.pg.fill('.msg-quiz-guess input', '호떡'); await B.pg.click('.msg-quiz-guess button'); await sleep(400);
    const miss = await B.pg.evaluate(() => ({ m: (document.querySelector('.msg-quiz-miss') || {}).textContent, focus: document.activeElement && document.activeElement.closest && !!document.activeElement.closest('.msg-quiz-guess') }));
    ok(miss.m === '땡! 호떡 아님 (1번째)', scheme + ' 틀리면 땡! (1번째)', JSON.stringify(miss));
    ok(miss.focus, scheme + ' 틀린 뒤에도 맞히기 칸에 그대로');
    await B.pg.screenshot({ path: OUT + '-' + scheme + '-guess.png' });
    // 꾹 누르기 메뉴가 맞히기 칸에서 안 열림
    await B.pg.fill('.msg-quiz-guess input', ' 붕어 빵 '); await B.pg.press('.msg-quiz-guess input', 'Enter'); await sleep(500);
    const solved = await B.pg.evaluate(() => { const m = document.querySelector('.msg.theirs .msg-quiz-solved'); const w = document.querySelector('.msg-quiz-week'); return { s: m && m.textContent, w: w && w.textContent, input: !!document.querySelector('.msg-quiz-guess') }; });
    ok(solved.s && solved.s.indexOf('🎉 내가 2번 만에 맞혔어요!') === 0 && solved.s.indexOf('정답: 붕어빵') >= 0 && !solved.input, scheme + ' 도리: 띄어쓰기 달라도 정답 → 공개', solved.s);
    ok(solved.w === '🎨 그림 퀴즈 · 이번 주 도리 1문제 · 모고도리 0문제 맞힘', scheme + ' 이번 주 맞힌 수', solved.w);
    await B.pg.screenshot({ path: OUT + '-' + scheme + '-solved-b.png' });
    // 모고도리 폰으로 맞힌 상태 전달
    const after = await B.pg.evaluate(() => CoupleBoardApp._debug.board().notes.filter(x => x.quiz)[0]);
    ok(after.text.indexOf('정답: 붕어빵') >= 0 && after.quiz.res.by === '도리' && after.quiz.res.n === 2 && after.updatedAt > sent.updatedAt, scheme + ' 맞힌 쪽지(글에도 정답·updatedAt 올림)', after.text);
    await A.pg.evaluate(item => CoupleBoardApp._debug.quiz.recv({ event: 'note', payload: { user: '도리', item: item, sentAt: Date.now() } }), after); await sleep(400);
    const sa = await A.pg.evaluate(() => { const m = document.querySelector('.msg.mine .msg-quiz-solved'); const w = document.querySelector('.msg-quiz-week'); return { s: m && m.textContent, w: w && w.textContent }; });
    ok(sa.s && sa.s.indexOf('🎉 도리가 2번 만에 맞혔어요!') === 0 && /정답: 붕어빵 · \d/.test(sa.s), scheme + ' 모고도리: 도리가 맞힌 것·걸린 시간', sa.s);
    ok(sa.w === '🎨 그림 퀴즈 · 이번 주 모고도리 0문제 · 도리 1문제 맞힘', scheme + ' 모고도리 쪽 주간 줄', sa.w);
    await A.pg.screenshot({ path: OUT + '-' + scheme + '-solved-a.png' });
    // 메뉴: 퀴즈 쪽지는 수정 없음
    const menuEdit = await A.pg.evaluate(() => { CoupleBoardApp._debug.react && CoupleBoardApp._debug.react.open ? CoupleBoardApp._debug.react.open(document.querySelector('.msg.mine .msg-quiz').closest('.msg').dataset.noteId) : null; return !!document.querySelector('.act-edit'); });
    ok(!menuEdit, scheme + ' 퀴즈 쪽지는 메뉴에 수정 없음');
    // 포기: 두 번째 퀴즈를 도리가 바로 포기
    await A.pg.evaluate(() => CoupleBoardApp._debug.quiz.start()); await sleep(300);
    const word = await A.pg.textContent('#drawWord');
    await A.pg.mouse.move(cx, cy); await A.pg.mouse.down(); await A.pg.mouse.move(cx + 60, cy + 30, { steps: 5 }); await A.pg.mouse.up();
    await A.pg.click('#drawSend'); await sleep(500);
    const q2 = await A.pg.evaluate(() => CoupleBoardApp._debug.board().notes.filter(x => x.quiz && !x.quiz.res)[0]);
    ok(q2 && q2.quiz.cat && q2.text === '🎨 그림 퀴즈 (' + q2.quiz.cat + ')' && !('len' in q2.quiz), scheme + ' 추천 제시어로 낸 퀴즈는 분류 힌트만(글자 수 없음)', q2 && q2.text);
    await B.pg.evaluate(item => CoupleBoardApp._debug.quiz.recv({ event: 'note', payload: { user: '모고도리', item: item, sentAt: Date.now() } }), q2); await sleep(400);
    await B.pg.click('.msg-quiz-give'); await sleep(400);
    const gave = await B.pg.evaluate(() => [...document.querySelectorAll('.msg-quiz-solved.gave')].map(x => x.textContent).join('|'));
    ok(gave.indexOf('🙈 내가 정답을 봤어요') === 0 && gave.indexOf('정답: ' + word) >= 0, scheme + ' 포기 → 정답 공개', gave);
    ok(await B.pg.evaluate(() => document.querySelectorAll('.msg-quiz-week').length) === 1, scheme + ' 포기한 문제는 맞힌 수에 안 셈');
    ok(await A.pg.evaluate(() => document.documentElement.scrollWidth <= 390) && await B.pg.evaluate(() => document.documentElement.scrollWidth <= 390), scheme + ' 가로 넘침 없음');
    ok(!A.errs.length && !B.errs.length, scheme + ' 페이지 오류 없음', A.errs.concat(B.errs).join(' | '));
    await A.ctx.close(); await B.ctx.close();
  }
  await b.close(); srv.close();
  const fail = res.filter(x => !x).length;
  console.log(res.length + ' checks, ' + fail + ' failure(s)');
  process.exit(fail ? 1 : 0);
})();
