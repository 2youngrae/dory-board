// cleanup-photos(Edge Function) 점검 — 가짜 Supabase(REST·Storage)로 돌려 본다. (v1.9.27)
//   node tests/cleanup_photos_check.mjs
//   · 채팅 표·보관함은 사진이 붙은 행의 photo·photos만 요청하는지(글·이모티콘 행은 받지 않음)
//   · 그래도 쓰는 사진은 지키고, 안 쓰는 7일 지난 사진만 지우는지
//   · 필터가 거부되면(400) 아무것도 지우지 않는지
import { pathToFileURL } from 'node:url';
import path from 'node:path';
const FN = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../supabase/functions/cleanup-photos/index.ts');
const res = []; const ok = (c, n, x) => { res.push(!!c); console.log((c ? 'ok   ' : 'FAIL ') + n + (x ? '  ' + x : '')); };
const BASE = 'https://proj.supabase.co', U = f => BASE + '/storage/v1/object/public/board-photos/' + f;
const OLD = new Date(Date.now() - 30 * 864e5).toISOString(), NEW = new Date().toISOString();
const notes = [
  { room: 'r1', id: 'a', data: { id: 'a', text: '안녕', author: '도리' } },
  { room: 'r1', id: 'b', data: { id: 'b', text: '[이모티콘] 좋아해', stk: 'p.love' } },
  { room: 'r1', id: 'c', data: { id: 'c', text: '', photo: U('f1/one.webp') } },
  { room: 'r1', id: 'd', data: { id: 'd', text: '여러 장', photo: U('f1/m1.webp'), photos: [U('f1/m1.webp'), U('f1/m2.jpg')] } },
  { room: 'r1', id: 'e', data: { id: 'e', text: '🎨 그림 퀴즈', photo: U('f1/quiz.jpg'), quiz: { a: 'x' } } }
];
const archive = [
  { room: 'r1', id: 'z1', data: { id: 'z1', text: '옛날 글' } },
  { room: 'r1', id: 'z2', data: { id: 'z2', photo: U('f1/archived.webp') } }
];
const files = ['one.webp', 'one_t.webp', 'm1.webp', 'm2.jpg', 'quiz.jpg', 'archived.webp', 'board.webp', 'orphan.webp', 'fresh.webp'];
let log = [], deleted = [], rejectFilter = false;
function rest(url) {
  const u = new URL(url), table = u.pathname.split('/').pop(), sel = u.searchParams.get('select'), or = u.searchParams.get('or');
  log.push({ table, sel, or });
  if (table === 'couple_board') return [{ room: 'r1', data: { shopping: [{ id: 's', photo: U('f1/board.webp') }] } }];
  const rows = table === 'couple_notes' ? notes : table === 'couple_board_notes_archive' ? archive : null;
  if (!rows) return null;
  if (rejectFilter && or) return 400;
  const lim = +u.searchParams.get('limit'), off = +u.searchParams.get('offset');
  let out = rows;
  if (or === '(data->photo.not.is.null,data->photos.not.is.null)') out = rows.filter(r => r.data.photo != null || r.data.photos != null);
  else if (or) return 400;
  out = out.slice(off, off + lim);
  if (sel === 'data') return out.map(r => ({ data: r.data }));
  if (sel === 'photo:data->photo,photos:data->photos') return out.map(r => ({ photo: r.data.photo ?? null, photos: r.data.photos ?? null }));
  return 400;
}
globalThis.fetch = async (url, init = {}) => {
  const J = (b, s = 200) => new Response(typeof b === 'number' ? '{"message":"bad"}' : JSON.stringify(b), { status: typeof b === 'number' ? b : s, headers: { 'content-type': 'application/json' } });
  if (url.includes('/rest/v1/')) { const r = rest(url); return r === null ? J(404) : J(r); }
  if (url.includes('/storage/v1/object/list/')) {
    const b = JSON.parse(init.body);
    if (b.prefix === '') return J([{ name: 'f1', id: null }]);
    return J(files.map(n => ({ name: n, id: 'id-' + n, created_at: n === 'fresh.webp' ? NEW : OLD })));
  }
  if (init.method === 'DELETE') { const b = JSON.parse(init.body); deleted.push(...b.prefixes); return J(b.prefixes.map(p => ({ name: p }))); }
  return J(404);
};
let handler = null;
globalThis.Deno = { env: { get: k => ({ SUPABASE_URL: BASE, SUPABASE_SERVICE_ROLE_KEY: 'svc' })[k] }, serve: h => { handler = h; } };
await import(pathToFileURL(FN).href);
const call = async body => (await handler(new Request('https://x/functions/v1/cleanup-photos', { method: 'POST', body: JSON.stringify(body) }))).json();

let r = await call({});
const notesReq = log.filter(l => l.table === 'couple_notes'), arcReq = log.filter(l => l.table === 'couple_board_notes_archive');
ok(r.ok && r.version === 'v1.9.46', '버전·성공', JSON.stringify({ ok: r.ok, v: r.version, err: r.error, d: r.detail }));
ok(notesReq.length && notesReq.every(l => l.sel === 'photo:data->photo,photos:data->photos' && l.or === '(data->photo.not.is.null,data->photos.not.is.null)'), '채팅 표: 사진 칸만 · 사진 있는 행만 요청', JSON.stringify(notesReq[0]));
ok(arcReq.length && arcReq.every(l => l.sel === 'photo:data->photo,photos:data->photos' && l.or), '보관함: 사진 칸만 · 사진 있는 행만 요청', JSON.stringify(arcReq[0]));
ok(deleted.slice().sort().join(',') === 'f1/orphan.webp', '안 쓰는 7일 지난 사진만 지움(한 장·여러 장·퀴즈·썸네일·보관함·보드 사진·새 사진은 지킴)', deleted.join(','));
ok(r.referenced === 6, '쓰는 사진 6개(채팅 4 · 보관함 1 · 보드 1)', r.referenced);
// 읽는 양: 예전(전체 data) vs 지금
const before = JSON.stringify(notes.map(n => ({ data: n.data }))).length + JSON.stringify(archive.map(n => ({ data: n.data }))).length;
const after = JSON.stringify(notes.filter(n => n.data.photo || n.data.photos).map(n => ({ photo: n.data.photo ?? null, photos: n.data.photos ?? null }))).length + JSON.stringify(archive.filter(n => n.data.photo).map(n => ({ photo: n.data.photo, photos: null }))).length;
ok(after < before, '읽는 양이 줄어듦(이 예시)', before + 'B → ' + after + 'B');
// dry_run
deleted = []; r = await call({ dry_run: true });
ok(r.ok && r.dry_run && !deleted.length && r.to_delete === 1, 'dry_run은 지우지 않고 목록만');
ok(JSON.stringify(r.sample) === '["orphan.webp"]', 'v1.9.46 sample에는 폴더(방 해시) 없이 파일 이름만', JSON.stringify(r.sample));
// 필터가 거부되면 아무것도 지우지 않음
deleted = []; rejectFilter = true; r = await call({});
ok(!r.ok && r.error === 'scan_failed' && !deleted.length, '필터가 거부되면(400) 아무것도 지우지 않음', r.detail);
const f = res.filter(x => !x).length; console.log(res.length + ' checks, ' + f + ' failure(s)'); process.exit(f ? 1 : 0);
