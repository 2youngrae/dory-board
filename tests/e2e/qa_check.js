const { chromium } = require('playwright'); const http = require('http'), fs = require('fs'), path = require('path');
// 오늘의 질문 화면 점검(v1.9.1): 가짜 서버(답 표·가림 규칙)로 두 사람이 번갈아 답한다.
// node tests/e2e/qa_check.js <저장소> <스크린샷 경로 앞부분>
const ROOT = process.argv[2], OUT = process.argv[3];
const srv = http.createServer((q, r) => { const u = q.url.split('?')[0]; const p = path.join(ROOT, decodeURIComponent(u)) + (u.endsWith('/') ? 'index.html' : '');
  fs.readFile(p, (e, d) => { if (e) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'content-type': p.endsWith('.js') ? 'text/javascript' : p.endsWith('.css') ? 'text/css' : p.endsWith('.svg') ? 'image/svg+xml' : 'text/html' }); r.end(d); }); }).listen(8793);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const res = []; const ok = (c, n, x) => { res.push(c); console.log((c ? 'ok   ' : 'FAIL ') + n + (x ? '  ' + x : '')); };
// 가짜 서버: schema.sql 18절과 같은 규칙
const DB = []; let clock = Date.parse('2026-12-05T00:00:00Z');
function stamp() { clock += 1000; return new Date(clock).toISOString(); }
function view(row, me) { const mine = DB.some(x => x.day === row.day && x.user_name === me); return { day: row.day, user_name: row.user_name, qid: row.qid, answer: row.user_name === me || mine ? row.answer : null, answered: true, heart: row.heart, updated_at: row.updated_at }; }
function rpc(name, a) {
  if (name === 'dory_answers_since') return DB.filter(x => !a.p_since || x.updated_at > a.p_since).map(x => view(x, a.p_user));
  if (name === 'dory_answer_save') {
    let row = DB.find(x => x.day === a.p_day && x.user_name === a.p_user);
    if (!row) { row = { day: a.p_day, user_name: a.p_user, heart: false }; DB.push(row); }
    row.qid = a.p_qid; row.answer = String(a.p_answer).trim(); row.updated_at = stamp();
    return DB.filter(x => x.day === a.p_day).map(x => view(x, a.p_user));
  }
  if (name === 'dory_answer_heart') {
    DB.filter(x => x.day === a.p_day && x.user_name !== a.p_user).forEach(x => { x.heart = !!a.p_on; x.updated_at = stamp(); });
    return DB.filter(x => x.day === a.p_day).map(x => view(x, a.p_user));
  }
  return null;
}
(async () => {
  const b = await chromium.launch();
  async function phone(user, scheme) {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, serviceWorkers: 'block', colorScheme: scheme, timezoneId: 'Asia/Seoul' });
    await ctx.route(/open-meteo|dapi\.kakao|daumcdn|jsdelivr|unpkg|googleapis/, r => r.abort());
    await ctx.route(/qa-test\.supabase\.co/, async r => {
      const u = r.request().url(); const m = /\/rest\/v1\/rpc\/(dory_answer[a-z_]*)/.exec(u);
      if (m) { const out = rpc(m[1], JSON.parse(r.request().postData() || '{}')); return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(out) }); }
      return r.abort();
    });
    const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', e => errs.push(String(e)));
    await pg.addInitScript(u => {
      localStorage.setItem('couple-board:config:v1', JSON.stringify({ user: u, userManual: true, supa: { url: 'https://qa-test.supabase.co', key: 'anon-key-for-test-0123456789abcdef', room: 'qa-room' } }));
      localStorage.setItem('couple-board:data:v1', JSON.stringify({ shopping: [], plans: [], anniversaries: [], notes: [] }));
    }, user);
    await pg.goto('http://127.0.0.1:8793/#tab=notes'); await sleep(1200);
    return { ctx, pg, errs };
  }
  for (const scheme of ['light', 'dark']) {
    DB.length = 0;
    const A = await phone('모고도리', scheme), B = await phone('도리', scheme);
    const bar = await A.pg.evaluate(() => ({ shown: !!document.getElementById('qaBar').getBoundingClientRect().height, text: document.getElementById('qaBarText').textContent }));
    ok(bar.shown && bar.text.length > 5, scheme + ' 채팅 탭에 오늘의 질문 띠', bar.text);
    await A.pg.screenshot({ path: OUT + '-' + scheme + '-bar.png' });
    // 도리가 먼저 답한다
    await B.pg.click('#qaBar'); await sleep(500);
    ok(await B.pg.evaluate(() => CoupleBoardApp._debug.qa.isOpen()), scheme + ' 띠를 누르면 시트');
    await B.pg.fill('#qaInput', '생각보다 키가 커서 놀랐어'); await B.pg.click('#qaSubmit'); await sleep(500);
    ok(await B.pg.evaluate(() => !document.getElementById('qaInput') && document.querySelector('.qa-ans.mine .qa-text').textContent === '생각보다 키가 커서 놀랐어'), scheme + ' 도리: 답 저장 후 내 답 보임');
    // 모고도리: 상대 답은 잠김
    await A.pg.evaluate(() => CoupleBoardApp._debug.qa.fetch(true)); await sleep(300);
    const pill = await A.pg.evaluate(() => document.getElementById('qaBarPill').textContent);
    ok(pill === '도리 답함', scheme + ' 모고도리: 띠에 "도리 답함"', pill);
    await A.pg.click('#qaBar'); await sleep(500);
    const lock = await A.pg.evaluate(() => ({ locked: !!document.querySelector('.qa-ans.locked'), leak: document.getElementById('qaBody').textContent.indexOf('키가 커서') >= 0, btn: document.getElementById('qaSubmit').textContent }));
    ok(lock.locked && !lock.leak, scheme + ' 모고도리: 답하기 전엔 도리 답이 잠김(글이 화면에 없음)', JSON.stringify(lock));
    ok(lock.btn === '답하고 열어보기', scheme + ' 모고도리: 버튼 "답하고 열어보기"', lock.btn);
    await A.pg.screenshot({ path: OUT + '-' + scheme + '-locked.png' });
    await A.pg.fill('#qaInput', '말 걸까 말까 세 번 고민했어 ㅋㅋ'); await A.pg.click('#qaSubmit'); await sleep(500);
    const open = await A.pg.evaluate(() => document.getElementById('qaBody').textContent);
    ok(open.indexOf('키가 커서 놀랐어') >= 0, scheme + ' 모고도리: 답하면 도리 답이 열림');
    await A.pg.click('#qaHeart'); await sleep(300);
    ok(await A.pg.evaluate(() => document.getElementById('qaHeart').getAttribute('aria-pressed')) === 'true', scheme + ' 하트 누름');
    ok(await A.pg.evaluate(() => document.getElementById('qaStreak').textContent) === '연속 1일 🔥', scheme + ' 연속 1일');
    await A.pg.screenshot({ path: OUT + '-' + scheme + '-open.png' });
    // 도리: 하트 받음
    await B.pg.evaluate(() => CoupleBoardApp._debug.qa.fetch(true)); await sleep(300);
    ok(await B.pg.evaluate(() => !!document.querySelector('.qa-got')), scheme + ' 도리: 받은 하트 보임');
    // 지난 질문 보기(어제 날짜로 시계를 돌릴 수 없어 목록 모양만 본다)
    const w = await A.pg.evaluate(() => document.documentElement.scrollWidth);
    ok(w <= 390, scheme + ' 가로 넘침 없음', String(w));
    await A.pg.click('#qaClose'); await sleep(300);
    ok(!(await A.pg.evaluate(() => CoupleBoardApp._debug.qa.isOpen())), scheme + ' 닫기');
    ok(A.errs.length === 0 && B.errs.length === 0, scheme + ' 페이지 오류 없음', A.errs.concat(B.errs).join(' | '));
    await A.ctx.close(); await B.ctx.close();
  }
  console.log(res.length + ' checks, ' + res.filter(x => !x).length + ' failure(s)');
  await b.close(); srv.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
