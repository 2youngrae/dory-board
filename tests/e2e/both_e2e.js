// 실행: node tests/e2e/chat_e2e_trim.js <저장소 폴더> <v1.8.78 폴더(git archive e45a766)>
// 필요: 로컬 PostgreSQL 16(소켓 /var/lib/postgresql/dorytest, 포트 55432), Playwright 크로미움
// 담당 '둘 다'(사람별 완료) 두 폰 E2E — 서버 다리는 채팅 분리 E2E와 같다
// 채팅 분리 E2E: 진짜 PostgreSQL + RPC 다리 + 브라우저 두 개(도리=새 앱, 모고도리=예전 앱 → 새 앱)
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const ROOT = process.argv[2], OLD = process.argv[3], PGH = '/var/lib/postgresql/dorytest', DB = 'dory_e2e6';
const PORT = 8776, BASE = `http://127.0.0.1:${PORT}`;
const psql = (sql, db = DB) => execFileSync('psql', ['-h', PGH, '-p', '55432', '-U', 'postgres', '-d', db, '-qtAX', '-v', 'ON_ERROR_STOP=1'], { input: sql, encoding: 'utf8' }).trim();
const lit = v => v === null || v === undefined ? 'NULL' : typeof v === 'number' ? String(v) : typeof v === 'boolean' ? String(v)
  : typeof v === 'object' ? `'${JSON.stringify(v).replace(/'/g, "''")}'::jsonb` : `'${String(v).replace(/'/g, "''")}'`;
// --- DB 준비 ---
psql(`drop database if exists ${DB}; create database ${DB};`, 'postgres');
psql(`do $$ begin if not exists (select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
 if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
 if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role nologin bypassrls; end if; end $$;
 create schema storage; create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
 create table storage.objects(id bigserial primary key, bucket_id text, name text, metadata jsonb);`);
psql(fs.readFileSync(path.join(ROOT, 'schema.sql'), 'utf8'));
const T0 = Date.now() - 3600e3;
const seed = { shopping: [{ id: 's1', name: '우유', createdAt: T0, updatedAt: T0 }], plans: [], anniversaries: [],
  notes: Array.from({length: 3}, (_, k) => k + 1).map(i => ({ id: 'seed' + i, text: '예전 채팅 ' + i, author: i % 2 ? '도리' : '모고도리', createdAt: T0 + i * 1000, updatedAt: T0 + i * 1000 })),
  versions: { '도리': 'v1.8.79', '모고도리': 'v1.8.79' }, chatRead: { '도리': T0 + 3000, '모고도리': T0 + 3000 } };
psql(`insert into couple_board(room, data) values ('e2e', ${lit(seed)});`);
// --- 서버: 정적 파일 + RPC 다리 ---
const log = [];
const srv = http.createServer((q, r) => {
  const url = q.url.split('?')[0];
  if (q.method === 'POST' && url.startsWith('/rest/v1/rpc/')) {
    let body = ''; q.on('data', d => body += d); q.on('end', () => {
      const fn = url.slice('/rest/v1/rpc/'.length), args = body ? JSON.parse(body) : {};
      const who = q.headers['x-who'] || '?';
      if (['dory_upsert_push_sub', 'dory_delete_push_sub'].includes(fn)) { r.writeHead(204); return r.end(); }
      const call = `public.${fn}(${Object.keys(args).map(k => `${k} => ${lit(args[k])}`).join(', ')})`;
      let status = 200, out;
      try { out = psql(`set role anon; select coalesce(json_agg(t), '[]'::json) from ${call} t;`); }
      catch (e) {
        const msg = String(e.stderr || e.message);
        if (/does not exist/.test(msg) && /function/.test(msg)) { status = 404; out = JSON.stringify({ code: 'PGRST202', message: 'Could not find the function public.' + fn }); }
        else { status = 400; out = JSON.stringify({ message: msg.split('\n')[0] }); }
      }
      log.push({ fn, bytes: Buffer.byteLength(out), status, ref: q.headers.referer || '' });
      r.writeHead(status, { 'content-type': 'application/json', 'access-control-allow-origin': '*' }); r.end(out);
    }); return;
  }
  if (url.startsWith('/functions/')) { r.writeHead(200, { 'content-type': 'application/json' }); return r.end('{}'); }
  let p = url.startsWith('/old/') ? path.join(OLD, url.slice(5)) : path.join(ROOT, url);
  if (p.endsWith('/')) p += 'index.html';
  fs.readFile(p, (e, d) => { if (e) { r.writeHead(404); return r.end(); }
    r.writeHead(200, { 'content-type': { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' }[path.extname(p)] || 'application/octet-stream' }); r.end(d); });
}).listen(PORT);

const results = []; const ok = (c, n) => { results.push([!!c, n]); console.log((c ? 'ok   ' : 'FAIL ') + n); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function until(fn, ms = 20000) { const t = Date.now(); while (Date.now() - t < ms) { try { if (await fn()) return true; } catch (e) {} await sleep(250); } return false; }
async function device(b, user, sub) {
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  await ctx.addInitScript(([u]) => {
    if (!localStorage.getItem('couple-board:config:v1'))
      localStorage.setItem('couple-board:config:v1', JSON.stringify({ userManual: true, user: u, supa: { url: location.origin, key: 'anon-key', room: 'e2e' } }));
  }, [user]);
  await ctx.route(/open-meteo|kakao|daumcdn|jsdelivr|unpkg|googleapis/, r => r.abort());
  const pg = await ctx.newPage();
  pg.on('pageerror', e => console.log('PAGEERR', user, String(e)));
  await pg.goto(`${BASE}/${sub}index.html#notes`);
  return pg;
}
const texts = pg => pg.evaluate(() => Array.from(document.querySelectorAll('#noteList .msg[data-note-id] .bubble')).map(x => x.textContent));
async function send(pg, text) { if (!(await pg.isVisible('#noteText'))) await pg.click('[data-tab=notes]'); await pg.fill('#noteText', text); await pg.press('#noteText', 'Enter'); }
const count = (fn, from = 0) => log.slice(from).filter(x => x.fn === fn).length;
const bytes = (fns, from = 0) => log.slice(from).filter(x => fns.includes(x.fn)).reduce((a, x) => a + x.bytes, 0);
const srvBoard = () => JSON.parse(psql(`select data from couple_board where room='e2e'`));
const chatRows = () => Number(psql(`select count(*) from couple_notes where room='e2e'`));

(async () => {
  const b = await chromium.launch();
  const mogo = await device(b, '모고도리', ''), dori = await device(b, '도리', '');
  for (const pg of [mogo, dori]) await until(async () => (await pg.evaluate(() => CoupleBoardApp._debug.chatSplit.info().state)) === 'on');
  // 두 폰 모두 새 버전으로 켜졌으니 서로의 버전을 안다 → '둘 다' 선택 가능
  for (const pg of [mogo, dori]) await pg.click('[data-tab=shopping]');
  ok(await until(async () => await mogo.evaluate(() => (CoupleBoardApp._debug.board().versions || {})['도리'] === CoupleBoardApp._debug.version.app())), '모고도리 폰이 도리 버전을 앎');
  await mogo.click('#shopOptToggle');
  await mogo.click('#shopOwner [data-owner="둘 다"]');
  ok((await mogo.getAttribute('#shopOwner [data-owner="둘 다"]', 'aria-pressed')) === 'true', "'둘 다' 선택됨");
  await mogo.fill('#shopName', '비타민 먹기'); await mogo.press('#shopName', 'Enter');
  const idOf = async pg => pg.evaluate(() => (CoupleBoardApp._debug.board().shopping.find(x => x.name === '비타민 먹기' && !x.deleted) || {}).id);
  ok(await until(async () => !!(await idOf(dori))), '도리 폰에 새 할 일 도착');
  const id = await idOf(mogo);
  await mogo.evaluate(() => document.activeElement && document.activeElement.blur());
  await mogo.click(`#shopList [data-item="${id}"] .check`);
  ok(await until(async () => !!(await mogo.$(`#shopDoneList [data-item="${id}"]`))), '모고도리 폰: 내 완료 목록으로');
  ok(await until(async () => await dori.evaluate(i => { const e = document.querySelector(`#shopList [data-item="${i}"]`); return !!e && e.querySelector('.check').getAttribute('aria-pressed') === 'false' && !!e.querySelector('[data-both="모고도리"]'); }, id)),
    '도리 폰: 아직 할 일 목록, 체크 안 됨, ✅ 모고도리 칩');
  ok(srvBoard().shopping.find(x => x.id === id).done === false, '서버: 전체는 아직 미완료');
  if (process.env.SHOT) { await sleep(1500); await dori.screenshot({ path: process.env.SHOT + '-dori1.png' }); await mogo.click('#shopDoneToggle'); await sleep(1500); await mogo.screenshot({ path: process.env.SHOT + '-mogo1.png' }); }
  await dori.click(`#shopList [data-item="${id}"] .check`);
  ok(await until(() => srvBoard().shopping.find(x => x.id === id).done === true), '도리도 완료 → 서버에서 전체 완료');
  ok(await until(async () => await mogo.evaluate(i => { const e = document.querySelector(`#shopDoneList [data-item="${i}"]`); return !!e && e.querySelectorAll('.both-done').length === 2; }, id)), '모고도리 폰: 두 사람 완료 칩');
  if (process.env.SHOT) { await dori.click('#shopDoneToggle'); await sleep(1500); await dori.screenshot({ path: process.env.SHOT + '-dori2.png' }); }
  // 동시에 체크: 새 항목을 두 폰이 거의 같이 완료해도 두 기록이 모두 남는다
  await mogo.fill('#shopName', '스트레칭'); await mogo.press('#shopName', 'Enter');
  const id2 = await until(async () => !!(await dori.evaluate(() => (CoupleBoardApp._debug.board().shopping.find(x => x.name === '스트레칭') || {}).id))) &&
    await dori.evaluate(() => CoupleBoardApp._debug.board().shopping.find(x => x.name === '스트레칭').id);
  ok(await mogo.evaluate(i => CoupleBoardApp._debug.board().shopping.find(x => x.id === i).owner, id2) === '둘 다', '두 번째도 둘 다(선택 유지)');
  await mogo.evaluate(() => document.activeElement && document.activeElement.blur());
  await Promise.all([mogo.evaluate(i => CoupleBoardApp._debug.both.toggle(i), id2), dori.evaluate(i => CoupleBoardApp._debug.both.toggle(i), id2)]);
  ok(await until(() => { const x = srvBoard().shopping.find(y => y.id === id2); return x && x.done === true && x.doneBy['모고도리'].d && x.doneBy['도리'].d; }), '동시에 체크해도 서버에 두 사람 기록이 모두 남음');
  ok(await until(async () => (await mogo.evaluate(i => CoupleBoardApp._debug.board().shopping.find(x => x.id === i).done, id2)) && (await dori.evaluate(i => CoupleBoardApp._debug.board().shopping.find(x => x.id === i).done, id2))), '두 폰 모두 전체 완료로 맞춰짐');
  console.log('\n' + results.length + ' checks, ' + results.filter(x => !x[0]).length + ' failure(s)');
  await b.close(); srv.close();
  process.exit(results.some(x => !x[0]) ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
