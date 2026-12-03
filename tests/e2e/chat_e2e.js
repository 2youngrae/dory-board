// 실행: node tests/e2e/chat_e2e.js <저장소 폴더> <v1.8.78 폴더(git archive e45a766)>
// 필요: 로컬 PostgreSQL 16(소켓 /var/lib/postgresql/dorytest, 포트 55432), Playwright 크로미움
// 채팅 분리 E2E: 진짜 PostgreSQL + RPC 다리 + 브라우저 두 개(도리=새 앱, 모고도리=예전 앱 → 새 앱)
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const ROOT = process.argv[2], OLD = process.argv[3], PGH = '/var/lib/postgresql/dorytest', DB = 'dory_e2e';
const PORT = 8771, BASE = `http://127.0.0.1:${PORT}`;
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
  notes: [1, 2, 3].map(i => ({ id: 'seed' + i, text: '예전 채팅 ' + i, author: i % 2 ? '도리' : '모고도리', createdAt: T0 + i * 1000, updatedAt: T0 + i * 1000 })),
  versions: { '도리': 'v1.8.78', '모고도리': 'v1.8.78' }, chatRead: { '도리': T0 + 3000, '모고도리': T0 + 3000 } };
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
  // --- 1) 섞인 상태: 도리 새 앱, 모고도리 예전 앱 ---
  const dori = await device(b, '도리', '');
  const mogo = await device(b, '모고도리', 'old/');
  ok(await until(async () => (await dori.evaluate(() => CoupleBoardApp._debug.chatSplit.info().state)) === 'on'), '새 앱: 채팅 표를 찾아 켬');
  ok(await until(() => chatRows() === 3), '새 앱이 처음 켜지며 보드의 채팅 3개를 채팅 표로 옮김');
  ok(!(await dori.evaluate(() => CoupleBoardApp._debug.chatSplit.split())), '상대가 예전 앱이면 갈라지지 않음');
  await send(mogo, '예전 앱에서 보냄');
  ok(await until(async () => (await texts(dori)).some(t => t.includes('예전 앱에서 보냄'))), '예전 앱 채팅 → 새 앱에 보임(보드로)');
  ok(await until(() => psql(`select count(*) from couple_notes where data->>'text'='예전 앱에서 보냄'`) === '1'), '새 앱이 그 채팅을 채팅 표에도 넣음');
  await send(dori, '새 앱에서 보냄');
  ok(await until(async () => (await texts(mogo)).some(t => t.includes('새 앱에서 보냄'))), '새 앱 채팅 → 예전 앱에 보임(보드에도 씀)');
  ok(srvBoard().notes.length === 5, '섞인 동안 서버 보드에 채팅이 그대로 있음');
  // --- 2) 모고도리도 새 앱으로 ---
  await mogo.goto(`${BASE}/index.html#notes`);
  ok(await until(async () => (await mogo.evaluate(() => CoupleBoardApp._debug.chatSplit.split())) && (await dori.evaluate(() => CoupleBoardApp._debug.chatSplit.split()))), '둘 다 새 앱이 되면 두 폰 모두 갈라짐');
  ok(await until(() => srvBoard().notes.length === 0), '서버 보드 JSON에서 채팅이 빠짐');
  ok((await texts(mogo)).length === 5 && (await texts(dori)).length === 5, '두 폰 모두 채팅 5개 그대로');
  await sleep(6000);
  // --- 3) 갈라진 뒤: 채팅만 오가고 보드는 안 받음 ---
  const mark = log.length;
  await send(mogo, '갈라진 뒤 첫 채팅');
  ok(await until(async () => (await texts(dori)).some(t => t.includes('갈라진 뒤 첫 채팅'))), '갈라진 뒤 채팅이 상대에게 감');
  await send(dori, '답장');
  ok(await until(async () => (await texts(mogo)).some(t => t.includes('답장'))), '반대 방향도 감');
  await sleep(6000);
  const pulls = count('dory_get_board', mark), puts = count('dory_upsert_board_if', mark);
  ok(pulls === 0 && puts === 0, `채팅만 오갈 때 보드를 받거나 올리지 않음 (받기 ${pulls}, 올리기 ${puts})`);
  ok(srvBoard().notes.length === 0, '서버 보드에 채팅이 다시 들어가지 않음');
  const chatBytes = bytes(['dory_get_notes', 'dory_put_notes', 'dory_mark_read', 'dory_get_stamps'], mark);
  console.log('  채팅 2개 주고받는 동안 받은 양:', chatBytes, 'bytes', JSON.stringify(log.slice(mark).reduce((m, x) => (m[x.fn] = (m[x.fn] || 0) + 1, m), {})));
  // --- 4) 읽음 표시 ---
  const readMark = log.length;
  ok(await until(() => { const r = JSON.parse(psql(`select chat_read from couple_chat where room='e2e'`)); return r['도리'] > T0 + 10000 && r['모고도리'] > T0 + 10000; }), '읽음 시각이 채팅 상태 표에 올라감(둘 다 채팅 탭을 보고 있음)');
  ok(count('dory_get_board', readMark) === 0, '읽음 표시도 보드를 받지 않음');
  // --- 5) 할 일은 보드로 ---
  await dori.evaluate(() => document.activeElement && document.activeElement.blur()); await dori.click('[data-tab=shopping]'); await dori.fill('#shopName', '계란'); await dori.press('#shopName', 'Enter');
  await mogo.evaluate(() => document.activeElement && document.activeElement.blur()); await mogo.click('[data-tab=shopping]');
  ok(await until(async () => (await mogo.evaluate(() => document.body.innerText)).includes('계란')), '할 일은 예전처럼 보드로 감');
  ok(await until(() => srvBoard().shopping.some(x => x.name === '계란') && srvBoard().notes.length === 0), '서버 보드에 할 일만 있고 채팅은 없음');
  // --- 6) 새로 고침 뒤에도 채팅이 그대로, 다시 올리지 않음 ---
  const rl = log.length;
  await dori.reload(); await dori.click('[data-tab=notes]');
  await sleep(4000);
  ok((await texts(dori)).length === 7, '새로 고침 뒤 채팅 7개');
  ok(count('dory_put_notes', rl) === 0, '새로 고침 뒤 이미 올린 채팅을 다시 올리지 않음');
  // --- 6b) 반응·삭제도 채팅 표로 ---
  const m6 = log.length;
  const rid = await dori.evaluate(() => CoupleBoardApp._debug.board().notes.find(n => n.text === '답장').id);
  await mogo.click('[data-tab=notes]');
  await mogo.evaluate(id => CoupleBoardApp._debug.note.react(id, '❤️'), rid);
  ok(await until(async () => (await dori.evaluate(id => JSON.stringify((CoupleBoardApp._debug.board().notes.find(n => n.id === id) || {}).reactions || {}), rid)).includes('❤️')), '반응이 상대에게 감');
  ok(await until(() => psql(`select data->'reactions'->'모고도리'->>'e' from couple_notes where id='${rid}'`) === '❤️'), '반응이 채팅 표에 저장됨');
  await dori.evaluate(id => CoupleBoardApp._debug.note.delMenu(id), rid);
  await dori.click('#confirmOk');
  ok(await until(async () => !(await texts(mogo)).some(t => t === '답장')), '지운 채팅이 상대 화면에서 사라짐');
  ok(await until(() => psql(`select deleted from couple_notes where id='${rid}'`) === 't'), '채팅 표에 지움 표시');
  await sleep(5500);
  ok(count('dory_get_board', m6) === 0, '반응·삭제도 보드를 받지 않음');
  // --- 6c) 예전 앱이 보드에 채팅을 다시 넣어도 잃지 않고 다시 뺌 ---
  const inj = { id: 'oldinj1', text: '예전 기기가 넣은 채팅', author: '모고도리', createdAt: Date.now() - 1000, updatedAt: Date.now() - 1000 };
  psql(`update couple_board set data = jsonb_set(data, '{notes}', ${lit([inj])}) where room='e2e'`);
  await dori.evaluate(() => CoupleBoardApp._debug.sync.now({ silent: true, force: true }));
  ok(await until(async () => (await texts(dori)).some(t => t.includes('예전 기기가 넣은 채팅'))), '예전 기기가 보드에 넣은 채팅도 보임');
  ok(await until(() => psql("select count(*) from couple_notes where id='oldinj1'") === '1'), '그 채팅을 채팅 표로 옮김');
  ok(await until(() => srvBoard().notes.length === 0), '서버 보드에서 다시 뺌');
  ok(await until(async () => (await texts(mogo)).some(t => t.includes('예전 기기가 넣은 채팅'))), '다른 새 앱 폰도 채팅 표로 받음');
  // --- 6d) 설정: 보드 크기(채팅 제외)·사진 저장 공간 (v1.8.80) ---
  psql(`insert into storage.objects(bucket_id, name, metadata) values ('board-photos','a/1.webp','{"size": 125000000}'), ('board-photos','a/1_t.webp','{"size": 829120}')`);
  await dori.evaluate(() => document.activeElement && document.activeElement.blur());
  await dori.click('[data-tab=settings]');
  ok(await until(async () => (await dori.evaluate(() => document.getElementById('syncHealth').textContent)).includes('사진 저장 공간 120MB / 1GB (12%) · 2개 파일')), '설정: 사진 저장 공간 120MB / 1GB (12%)');
  const health = await dori.evaluate(() => document.getElementById('syncHealth').textContent);
  const kb = Number((/보드 크기 (\d+)KB \(채팅 제외\)/.exec(health) || [])[1]);
  const real = Math.ceil(Number(psql("select octet_length(data::text) from couple_board where room='e2e'")) / 1024);
  ok(kb > 0 && Math.abs(kb - real) <= 1, `설정: 보드 크기는 서버 보드 기준(채팅 제외) ${kb}KB ≈ 서버 ${real}KB`);
  if (process.env.SHOT) { await dori.evaluate(() => document.getElementById('syncHealth').scrollIntoView({ block: 'center' })); await dori.screenshot({ path: process.env.SHOT }); }
  // --- 7) 되돌리기 함수 ---
  psql(`select * from dory_restore_board_notes('e2e')`);
  ok(srvBoard().notes.length === 8, '되돌리기 SQL: 채팅 표의 채팅이 보드로 돌아감');
  console.log('\n' + results.length + ' checks, ' + results.filter(x => !x[0]).length + ' failure(s)');
  await b.close(); srv.close();
  process.exit(results.some(x => !x[0]) ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
