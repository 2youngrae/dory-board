const { chromium, devices } = require('playwright'); const http = require('http'), fs = require('fs'), path = require('path');
// 영어 한 문장 점검(v1.9.45): 가짜 LanguageTool(api.languagetool.org/v2/check)·가짜 점수 서버로
//   · 목록 카드 · words.js를 열 때 불러옴 · 오늘의 단어(둘이 같음, core.dailyWordIndex) · 뜻·품사
//   · 보내기 전 확인(빈칸·한글·세 단어·그 단어 없음 → 서버에 안 보냄) · 보내는 모양(POST form, en-US, picky)
//   · 맞음 → 점수(couple_scores 'word') · 입력칸 비움 · 오늘 쓴 문장 · 예문(단어 굵게)
//   · 고칠 곳 → 밑줄·고칠 말 누르면 입력칸이 고쳐짐 → 다시 검사 → 맞음 2문장 · 같은 문장은 점수 그대로
//   · 다듬기 제안만 → 맞음 · 429·연결 끊김·오프라인 안내 · 너무 빨리 누르면 기다림 · 다른 단어(다시 열어도)
//   · LanguageTool 링크(nofollow 없음)·개인정보 안내 · Enter로 검사 · 가로 넘침·오류 없음
// node tests/e2e/word_check.js <저장소> <스크린샷 경로 앞부분>
const ROOT = process.argv[2], OUT = process.argv[3];
let wordsHits = 0;
const srv = http.createServer((q, r) => { const u = q.url.split('?')[0]; if (u === '/words.js') wordsHits++; const p = path.join(ROOT, decodeURIComponent(u)) + (u.endsWith('/') ? 'index.html' : '');
  fs.readFile(p, (e, d) => { if (e) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'content-type': p.endsWith('.js') ? 'text/javascript' : p.endsWith('.css') ? 'text/css' : p.endsWith('.svg') ? 'image/svg+xml' : 'text/html' }); r.end(d); }); }).listen(8819);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const res = []; const ok = (c, n, x) => { res.push(c); console.log((c ? 'ok   ' : 'FAIL ') + n + (x ? '  ' + x : '')); };
const DB = []; let clock = Date.parse('2026-12-05T00:00:00Z');
function rpc(name, a) {
  if (name === 'dory_scores_since') return DB.filter(x => !a.p_since || x.updated_at > a.p_since);
  if (name === 'dory_score_save') {
    let row = DB.find(x => x.day === a.p_day && x.user_name === a.p_user && x.game === a.p_game);
    clock += 1000;
    if (!row) { row = { day: a.p_day, user_name: a.p_user, game: a.p_game, score: a.p_score, updated_at: new Date(clock).toISOString() }; DB.push(row); }
    else if (a.p_score > row.score) { row.score = a.p_score; row.updated_at = new Date(clock).toISOString(); }
    return DB.filter(x => x.day === a.p_day && x.game === a.p_game);
  }
  return [];
}
// 가짜 LanguageTool: 다음 응답을 정해 둔다
const LT = { calls: [], next: [] };
function ltMatch(text, bad, rep, cat, msg, rule) {
  const at = text.indexOf(bad);
  return { message: msg || 'Possible mistake.', offset: at, length: bad.length, replacements: rep.map(v => ({ value: v })), rule: { id: rule || 'X_RULE', category: { id: cat } } };
}

(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ ...devices['iPhone 14 Pro'], serviceWorkers: 'block', timezoneId: 'Asia/Seoul' });
  await ctx.route(/open-meteo|dapi\.kakao|daumcdn|jsdelivr|unpkg|googleapis/, r => r.abort());
  await ctx.route(/wd-test\.supabase\.co/, async r => {
    const u = r.request().url(); const m = /\/rest\/v1\/rpc\/([a-z_]+)/.exec(u);
    if (m && /^dory_score/.test(m[1])) return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(rpc(m[1], JSON.parse(r.request().postData() || '{}'))) });
    if (m) return r.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
    return r.abort();
  });
  await ctx.route(/api\.languagetool\.org/, async r => {
    const q = r.request(); const body = new URLSearchParams(q.postData() || '');
    LT.calls.push({ url: q.url(), method: q.method(), ct: q.headers()['content-type'] || '', text: body.get('text'), language: body.get('language'), level: body.get('level') });
    const nx = LT.next.shift() || { matches: [] };
    if (nx === 'abort') return r.abort();
    if (typeof nx === 'number') return r.fulfill({ status: nx, contentType: 'text/plain', body: 'err' });
    return r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(typeof nx === 'function' ? nx(body.get('text')) : nx) });
  });
  const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', e => errs.push(String(e)));
  await pg.addInitScript(() => {
    if (localStorage.getItem('couple-board:config:v1')) return;
    localStorage.setItem('couple-board:config:v1', JSON.stringify({ user: '모고도리', userManual: true, supa: { url: 'https://wd-test.supabase.co', key: 'anon-key-for-test-0123456789abcdef', room: 'wd-room' } }));
    localStorage.setItem('couple-board:data:v1', JSON.stringify({ shopping: [], plans: [], anniversaries: [], notes: [] }));
  });
  await pg.goto('http://127.0.0.1:8819/#tab=notes'); await sleep(1300);
  const D = 'CoupleBoardApp._debug';
  ok(wordsHits === 0, '앱을 켤 때는 단어장(words.js)을 받지 않음');

  // ---- 목록
  await pg.click('#noteGameBtn'); await sleep(500);
  const cards = await pg.evaluate(() => [...document.querySelectorAll('#gameBody [data-game]')].map(b => b.dataset.game).join(','));
  ok(cards === 'stack,word,quiz', '목록: 탑 쌓기 · 영어 한 문장 · 그림 퀴즈', cards);
  ok(await pg.evaluate(() => !!document.querySelector('[data-game="word"] .game-word-art') && !document.querySelector('[data-game="word"] canvas')), '영어 한 문장 카드는 글자 그림');
  await pg.click('[data-game="word"]'); await sleep(900);
  ok(wordsHits === 1, '열면 단어장을 한 번 불러옴', String(wordsHits));
  const today = await pg.evaluate(() => { const C = CoupleBoardCore, W = window.DoryWords, k = C.todayKey(); return { n: W.length, w: W[C.dailyWordIndex(W.length, k, 0)][0], k: W[C.dailyWordIndex(W.length, k, 0)][2] }; });
  const card = await pg.evaluate(() => ({ word: document.getElementById('wdWord').textContent, label: document.querySelector('.wd-label').textContent, mean: document.querySelector('.wd-mean').textContent, ph: document.getElementById('wdInput').getAttribute('placeholder') }));
  ok(today.n === 1000 && card.word === today.w && card.label === '오늘의 단어' && card.mean.indexOf(today.k) >= 0, '오늘의 단어·뜻(단어장 1000개)', JSON.stringify(card));
  ok(card.ph.indexOf(today.w) >= 0, '입력칸 안내에 그 단어');
  const W = await pg.evaluate(D => eval(D).word.now(), D);
  await pg.screenshot({ path: OUT + '-word-open.png' });
  await pg.evaluate(D => eval(D).word.gap(0), D);

  // ---- 보내기 전 확인
  const local = [['', '문장을 써 주세요'], ['나는 ' + W.w + ' 좋아', '영어로만'], [W.w + ' it', '세 단어'], ['I like this one a lot.', '오늘의 단어가 없어요: ' + W.w]];
  for (const [t, want] of local) {
    await pg.fill('#wdInput', t); await pg.click('#wdCheck'); await sleep(150);
    const msg = await pg.textContent('#wdResult');
    ok(msg.indexOf(want) >= 0, '보내기 전 확인: ' + want, msg);
  }
  ok(LT.calls.length === 0, '확인에 걸리면 LanguageTool에 안 보냄');

  // ---- 맞은 문장
  const s1 = W.e[0];
  await pg.fill('#wdInput', s1); await pg.click('#wdCheck'); await sleep(700);
  const c0 = LT.calls[0] || {};
  ok(c0.url === 'https://api.languagetool.org/v2/check' && c0.method === 'POST' && /x-www-form-urlencoded/.test(c0.ct) && c0.text === s1 && c0.language === 'en-US' && c0.level === 'picky', '보내는 모양: POST form · en-US · picky · 문장 그대로', JSON.stringify(c0));
  let r1 = await pg.evaluate(() => ({ head: document.querySelector('.wd-res-head') && document.querySelector('.wd-res-head').textContent, ok: !!document.querySelector('.wd-res.ok'), input: document.getElementById('wdInput').value, ex: [...document.querySelectorAll('.wd-ex-s')].map(e => ({ t: e.textContent, b: e.querySelector('b') && e.querySelector('b').textContent })), hist: document.querySelectorAll('.wd-hist li.ok').length }));
  ok(r1.ok && /맞았어요! 오늘 1문장/.test(r1.head) && r1.input === '', '맞음 → ✅ 오늘 1문장 · 입력칸 비움', JSON.stringify(r1.head));
  ok(r1.ex.length === 2 && r1.ex.every(x => x.b && x.b.length > 0), '이렇게도 써요: 예문 두 개(단어 굵게)', JSON.stringify(r1.ex));
  ok(r1.hist === 1, '오늘 쓴 문장에 ✅ 한 줄');
  await sleep(800);
  ok(DB.some(x => x.user_name === '모고도리' && x.game === 'word' && x.score === 1), '점수 서버에 game word 1점');
  ok(/나 1문장/.test(await pg.textContent('#gameTopScore')), '위쪽 점수 칩: 나 1문장');
  await pg.screenshot({ path: OUT + '-word-ok.png' });

  // ---- 고칠 곳
  const bad = 'Yesterday I goed to the park and ' + W.w + ' it.';
  LT.next.push(t => ({ matches: [ltMatch(t, 'goed', ['went', 'gone'], 'TYPOS', 'Possible spelling mistake. Did you mean “went”?'), ltMatch(t, 'Yesterday', ['Last night'], 'STYLE', 'Consider a shorter phrase.')] }));
  await pg.fill('#wdInput', bad); await pg.click('#wdCheck'); await sleep(600);
  const r2 = await pg.evaluate(() => ({ head: document.querySelector('.wd-res-head').textContent, bad: [...document.querySelectorAll('.wd-sent .wd-bad')].map(e => e.textContent), tip: [...document.querySelectorAll('.wd-sent .wd-tipmark')].map(e => e.textContent), reps: [...document.querySelectorAll('.wd-issue.err .wd-rep')].map(e => e.textContent), kinds: [...document.querySelectorAll('.wd-kind')].map(e => e.textContent), input: document.getElementById('wdInput').value }));
  ok(/고칠 곳 1개/.test(r2.head) && r2.bad.join() === 'goed' && r2.tip.join() === 'Yesterday', '고칠 곳: 빨간 밑줄 goed · 제안 밑줄', JSON.stringify(r2));
  ok(r2.reps.join() === 'went,gone' && r2.kinds.join() === '철자,다듬기' && r2.input === bad, '고칠 말 버튼 · 종류(철자·다듬기) · 입력칸 그대로', JSON.stringify(r2));
  await pg.screenshot({ path: OUT + '-word-fix.png' });
  await pg.click('.wd-issue.err .wd-rep >> text=went'); await sleep(200);
  ok(await pg.inputValue('#wdInput') === bad.replace('goed', 'went') && /다시 눌러/.test(await pg.textContent('#wdResult')), '고칠 말 누르면 입력칸이 고쳐지고 다시 검사 안내');
  await pg.focus('#wdInput'); await pg.keyboard.press('Enter'); await sleep(600);
  ok(LT.calls[LT.calls.length - 1].text === bad.replace('goed', 'went') && /오늘 2문장/.test(await pg.textContent('.wd-res-head')), 'Enter로 다시 검사 → 맞음 2문장');
  // 같은 문장 다시
  await pg.fill('#wdInput', s1.toLowerCase().replace(/[.!?]$/, '')); await pg.click('#wdCheck'); await sleep(600);
  ok(/이미 맞힌 문장/.test(await pg.textContent('.wd-res-head')) && await pg.evaluate(D => eval(D).word.okCount(), D) === 2, '같은 문장(대소문자·마침표만 다름)은 점수 그대로');
  // 다듬기 제안만
  const s2 = W.e[1];
  LT.next.push(t => ({ matches: [ltMatch(t, s2.split(' ')[0], ['Hmm'], 'STYLE', 'Style.'), ltMatch(t, s2.slice(-1), ['"'], 'TYPOGRAPHY', 'Typo.')] }));
  await pg.fill('#wdInput', s2); await pg.click('#wdCheck'); await sleep(600);
  const r3 = await pg.evaluate(() => ({ head: document.querySelector('.wd-res-head').textContent, tips: document.querySelectorAll('.wd-issue.tip').length, errs: document.querySelectorAll('.wd-issue.err').length }));
  ok(/맞았어요! 오늘 3문장/.test(r3.head) && r3.tips === 1 && r3.errs === 0, '다듬기 제안만 있으면 맞음(따옴표 모양 제안은 버림)', JSON.stringify(r3));

  // ---- 실패 안내
  const sx = 'I want to ' + W.w + ' something new today.';
  LT.next.push(429); await pg.fill('#wdInput', sx); await pg.click('#wdCheck'); await sleep(500);
  ok(/바빠요/.test(await pg.textContent('#wdResult')) && await pg.inputValue('#wdInput') === sx, '429 → 바빠요 · 쓴 문장 그대로');
  LT.next.push('abort'); await pg.click('#wdCheck'); await sleep(500);
  ok(/닿지 못했어요/.test(await pg.textContent('#wdResult')), '연결 끊김 → 닿지 못했어요');
  const before = LT.calls.length;
  await ctx.setOffline(true); await pg.click('#wdCheck'); await sleep(300); await ctx.setOffline(false);
  ok(/인터넷이 연결되면/.test(await pg.textContent('#wdResult')) && LT.calls.length === before, '오프라인 → 안 보내고 안내');
  await pg.evaluate(D => eval(D).word.gap(3000), D);
  await pg.click('#wdCheck'); await sleep(400); await pg.click('#wdCheck'); await sleep(150);
  ok(/천천히/.test(await pg.textContent('#wdResult')), '3초 안에 또 누르면 기다리게 함');
  await pg.evaluate(D => eval(D).word.gap(0), D);

  // ---- 링크·안내
  const links = await pg.evaluate(() => [...document.querySelectorAll('.wd-credit a')].map(a => ({ href: a.getAttribute('href'), rel: a.getAttribute('rel') || '' })));
  ok(links.length === 2 && links[0].href === 'https://languagetool.org' && links.every(l => l.rel.indexOf('nofollow') < 0) && /privacy/.test(links[1].href), 'LanguageTool 링크(nofollow 없음) · 개인정보 처리방침', JSON.stringify(links));
  ok(/LanguageTool 서버로 보내져요/.test(await pg.textContent('.wd-credit')), '문장이 서버로 간다고 안내');

  // ---- 다른 단어 · 다시 열어도
  await pg.click('#wdNext'); await sleep(200);
  const w2 = await pg.evaluate(() => ({ word: document.getElementById('wdWord').textContent, label: document.querySelector('.wd-label').textContent }));
  const exp2 = await pg.evaluate(() => { const C = CoupleBoardCore, W = window.DoryWords; return W[C.dailyWordIndex(W.length, C.todayKey(), 1)][0]; });
  ok(w2.word === exp2 && w2.word !== W.w && w2.label === '연습 단어 2', '다른 단어 → 연습 단어 2', JSON.stringify(w2));
  await pg.reload(); await sleep(1200);
  await pg.evaluate(D => eval(D).game.open('word'), D); await sleep(900);
  ok(await pg.textContent('#wdWord') === exp2 && (await pg.evaluate(D => eval(D).word.okCount(), D)) === 3 && await pg.evaluate(() => document.querySelectorAll('.wd-hist li').length) >= 5, '다시 열어도 그 단어·오늘 쓴 문장 그대로');
  ok(await pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth), '가로 넘침 없음');
  ok(await pg.evaluate(D => [eval(D).word.josa('층'), eval(D).word.josa('문장'), eval(D).word.josa('개'), eval(D).word.josa('줄')].join(','), D) === '으로,으로,로,로', '알림 문구 조사: 층으로·문장으로·개로·줄로');
  // 오늘 탭 게임 칸
  await pg.evaluate(D => eval(D).game.close(), D); await pg.evaluate(() => { location.hash = '#tab=today'; }); await sleep(700);
  ok(await pg.evaluate(() => [...document.querySelectorAll('#todayGames [data-today-game]')].map(e => e.getAttribute('data-today-game')).join(',')) === 'stack,word,quiz', '오늘 탭 게임 칸: 탑 쌓기·영어 한 문장·그림 퀴즈');
  // 다크 모드 그림
  await pg.emulateMedia({ colorScheme: 'dark' });
  await pg.evaluate(D => eval(D).game.open('word'), D); await sleep(600);
  await pg.screenshot({ path: OUT + '-word-dark.png' });
  ok(!errs.length, '페이지 오류 없음', errs.join(' | '));
  await b.close(); srv.close();
  console.log(`\n${res.length} checks, ${res.filter(x => !x).length} failure(s)`);
  process.exit(res.every(Boolean) ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
