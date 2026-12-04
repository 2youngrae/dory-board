// 실행: node tests/e2e/chat_e2e_trim.js <저장소 폴더> <v1.8.78 폴더(git archive e45a766)>
// 필요: 로컬 PostgreSQL 16(소켓 /var/lib/postgresql/dorytest, 포트 55432), Playwright 크로미움
// 관리자(방 목록·보기·지우기) E2E — 서버 다리는 채팅 분리 E2E와 같다
// 채팅 분리 E2E: 진짜 PostgreSQL + RPC 다리 + 브라우저 두 개(도리=새 앱, 모고도리=예전 앱 → 새 앱)
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const ROOT = process.argv[2], OLD = process.argv[3], PGH = '/var/lib/postgresql/dorytest', DB = 'dory_e2e4';
const PORT = 8774, BASE = `http://127.0.0.1:${PORT}`;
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
  const KEY = 'e2e-admin-secret-phrase-42';
  psql(`insert into dory_admin(id, key_hash) values (1, encode(sha256(convert_to('${KEY}', 'UTF8')), 'hex'))`);
  const other = { shopping: [{ id: 'o1', name: '남의 할 일', createdAt: T0, updatedAt: T0 }], plans: [{ id: 'p1', title: '남의 데이트', date: '2026-12-25', createdAt: T0, updatedAt: T0 }],
    anniversaries: [], notes: [{ id: 'on1', text: '남의 방 채팅', author: '도리', createdAt: T0, updatedAt: T0 }], versions: { '도리': 'v1.8.70' } };
  psql(`insert into couple_board(room, data) values ('other-room', ${lit(other)}); insert into push_subscriptions(room, endpoint, p256dh, auth) values ('other-room','https://push/x','k','a');`);
  const b = await chromium.launch();
  const dori = await device(b, '도리', '');
  await until(async () => (await dori.evaluate(() => CoupleBoardApp._debug.chatSplit.info().state)) === 'on');
  await dori.click('[data-tab=settings]');
  ok(await dori.isHidden('#adminSection'), '관리자 칸은 처음엔 안 보임');
  for (let i = 0; i < 6; i++) await dori.click('#myVersionValue');
  ok(await dori.isHidden('#adminSection'), '6번 눌러서는 안 열림');
  await dori.click('#myVersionValue');
  ok(await dori.isVisible('#adminSection'), '7번 누르면 관리자 칸이 열림');
  await dori.fill('#adminKey', 'wrong-phrase-123');
  await dori.click('#adminLoginBtn');
  ok(await until(async () => (await dori.textContent('#adminMsg')).includes('맞지 않아요')), '틀린 문구는 거절');
  await dori.fill('#adminKey', KEY);
  await dori.press('#adminKey', 'Enter');
  ok(await until(async () => (await dori.$$('[data-admin-room]')).length === 2), '맞는 문구면 방 2개 목록');
  ok(await dori.evaluate(() => document.querySelector('[data-admin-del="e2e"]').disabled), '이 폰의 방은 삭제 버튼이 꺼져 있음');
  const line = await dori.textContent('[data-admin-room="other-room"]');
  ok(line.includes('할 일 1') && line.includes('채팅 1') && line.includes('알림 기기 1'), '방 요약: 할 일·채팅·알림 기기 수');
  if (process.env.SHOT) { await dori.evaluate(() => document.getElementById('adminSection').scrollIntoView({ block: 'start' })); await dori.screenshot({ path: process.env.SHOT + '-list.png' }); }
  await dori.click('[data-admin-view="other-room"]');
  ok(await until(async () => { const t = await dori.textContent('#adminViewBody'); return t.includes('남의 할 일') && t.includes('남의 데이트') && t.includes('남의 방 채팅'); }), '보기: 그 방의 할 일·데이트·채팅이 보임');
  if (process.env.SHOT) await dori.screenshot({ path: process.env.SHOT + '-view.png' });
  ok(JSON.parse(psql("select data->'versions' from couple_board where room='other-room'"))['도리'] === 'v1.8.70', '보기는 읽기 전용(그 방에 내 버전을 적지 않음)');
  await dori.keyboard.press('Escape');
  ok(await dori.isHidden('#adminView'), 'Esc로 보기 닫힘');
  // v1.8.82: 허용한 방만 쓰기
  ok((await dori.textContent('#adminGuard')).includes('누구나 새 방'), '허용 목록이 비면 경고 문구');
  ok(!(await dori.$('[data-admin-allow="other-room"]')) && !!(await dori.$('[data-admin-allow="e2e"]')), '처음에는 이 폰의 방에만 \'이 방만 허용\'');
  await dori.click('[data-admin-allow="e2e"]');
  ok(await dori.isVisible('#confirmDialog'), '허용 전 확인 창');
  await dori.click('#confirmOk');
  ok(await until(async () => (await dori.textContent('#adminGuard')).includes('허용한 방만 저장돼요: e2e')), '허용 켬: 안내가 바뀜');
  ok(psql('select room from dory_allowed_rooms') === 'e2e', '서버 허용 목록 = e2e');
  ok(await dori.evaluate(() => document.querySelector('[data-admin-room="other-room"]').getAttribute('data-blocked') === 'true' && document.querySelector('[data-admin-del="e2e"]').disabled),
    '다른 방은 막힘 표시, 허용한 방은 삭제 버튼 꺼짐');
  let blocked = '';
  try { psql("set role anon; select * from dory_upsert_board('other-room', '{}'::jsonb, 'x');"); } catch (e) { blocked = String(e.stderr || e.message); }
  ok(blocked.includes('dory: blocked room'), '허용 안 된 방(other-room)의 저장은 서버가 거절');
  const before = chatRows();
  await send(dori, '허용 뒤에도 우리 방은 잘 됨');
  ok(await until(() => chatRows() === before + 1), '우리 방은 허용 뒤에도 채팅 저장됨');
  await dori.evaluate(() => document.activeElement && document.activeElement.blur());
  await dori.click('[data-tab=settings]');
  if (process.env.SHOT) { await dori.evaluate(() => document.getElementById('adminSection').scrollIntoView({ block: 'start' })); await dori.screenshot({ path: process.env.SHOT + '-allow.png' }); }
  await dori.click('[data-admin-del="other-room"]');
  ok(await dori.isVisible('#confirmDialog') && (await dori.textContent('#confirmDialog')).includes('다시 만들어지지 않아요'), '지우기 전 확인 창(허용 켠 뒤 안내)');
  await dori.click('#confirmOk');
  ok(await until(() => psql("select count(*) from couple_board where room='other-room'") === '0' && psql("select count(*) from push_subscriptions where room='other-room'") === '0'), '지우기: 서버에서 그 방이 사라짐');
  ok(await until(async () => (await dori.$$('[data-admin-room]')).length === 1), '목록에서도 빠짐');
  ok(psql("select count(*) from couple_board where room='e2e'") === '1', '내 방은 그대로');
  await dori.click('[data-admin-deny="e2e"]');
  await dori.click('#confirmOk');
  ok(await until(() => psql('select count(*) from dory_allowed_rooms') === '0'), '허용 끄기: 목록이 비면 다시 모두 열림');
  await dori.click('#adminLock');
  ok(await dori.isHidden('#adminSection') && (await dori.evaluate(() => !CoupleBoardApp._debug.admin.state().hasKey)), '잠그기: 칸이 닫히고 문구를 지움');
  console.log('\n' + results.length + ' checks, ' + results.filter(x => !x[0]).length + ' failure(s)');
  await b.close(); srv.close();
  process.exit(results.some(x => !x[0]) ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
