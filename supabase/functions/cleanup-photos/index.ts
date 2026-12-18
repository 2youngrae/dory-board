/* ==========================================================================
   도리 보드 — Supabase Edge Function: cleanup-photos  (v1.8.49)
   지운 할 일·데이트·쪽지의 사진, 바꾼 사진, 고르고 보내지 않은 사진처럼
   보드 어디에서도 쓰지 않는 board-photos 파일을 찾아 지웁니다.

   왜 필요한가
     앱은 사진을 upload-photo로 Storage에 올리고 보드에는 주소만 남깁니다.
     항목을 지우면 보드에서 주소는 빠지지만(삭제 기록에서도 사진은 뺀다),
     앱(anon 키)은 Storage 파일을 지울 수 없어 파일이 계속 남아 무료 1GB를 차지했습니다.

   어떻게 고르나 (모두 만족해야 지움)
     1) couple_board의 모든 방 보드 JSON 어디에도, 그리고 쪽지 보관함
        (couple_board_notes_archive, v1.8.51)에도 그 파일 경로가 없다.
        (v1.9.27: 채팅 표·보관함은 사진이 붙은 행의 photo·photos만 읽는다 — 글·이모티콘만 있는 행은 받지 않음)
        (필드 이름에 기대지 않고 JSON 글자 전체에서 board-photos/<폴더>/<파일> 을 찾는다)
     2) 올린 지 GRACE_DAYS(기본 7일)가 지났다.
        → 막 올렸지만 아직 보드에 저장되지 않은 사진(전송 대기 중인 쪽지·편집 중인 항목)을 지키는 여유.
     3) 한 번에 최대 MAX_DELETE(기본 300)개만 지운다. 남은 것은 다음 실행에 지운다.
     · 보드를 하나도 못 읽었거나 읽기에 실패하면 아무것도 지우지 않는다.

   요청
     POST /functions/v1/cleanup-photos   body: {} 또는 { "dry_run": true }
       dry_run이면 지울 목록만 돌려주고 지우지 않는다(처음에 한 번 확인용).
     GET  배포 확인(아무것도 지우지 않음)
   응답 { ok, dry_run, rooms, objects, referenced, orphans, deleted, kept_recent, sample }

   선택 시크릿
     · CLEANUP_GRACE_DAYS : 유예 일수(1~365, 기본 7)
     · CLEANUP_CRON_SECRET: 넣어 두면 x-cron-secret 헤더가 같을 때만 실행한다.
       (없어도 이 함수는 '이미 아무 데서도 안 쓰는 오래된 파일'만 지우므로 남이 불러도 피해가 없다)

   배포: supabase functions deploy cleanup-photos  (verify_jwt 그대로 true, pg_cron이 anon 키로 부름)
   ========================================================================== */

const corsHeaders: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-cron-secret',
  'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
};

const FN_VERSION = 'v1.9.46'; // v1.9.46: 응답 sample에 폴더(방 해시) 빼고 파일 이름만
const BUCKET = 'board-photos';
const DAY_MS = 24 * 60 * 60 * 1000;
const DEFAULT_GRACE_DAYS = 7;
const MAX_DELETE = 300;
const LIST_PAGE = 1000;
const FETCH_TIMEOUT_MS = 15000;
/* upload-photo가 만드는 경로: <방 해시 16자>/<uuid>.<webp|jpg|png> — 앱 core.js PHOTO_URL_RE와 같은 범위 */
const REF_RE = /\/board-photos\/([A-Za-z0-9_-]{1,40}\/[A-Za-z0-9_-]{1,80}\.(?:webp|jpe?g|png))/gi;
const NAME_RE = /^[A-Za-z0-9_-]{1,80}\.(?:webp|jpe?g|png)$/i;
const FOLDER_RE = /^[A-Za-z0-9_-]{1,40}$/;
/* v1.9.27: 채팅 표·보관함은 사진이 붙은 행만, 사진 칸(photo·photos)만 읽는다.
   쪽지의 사진은 앱 형식(core.js normItem)에서 photo(첫 장)·photos(여러 장)에만 담긴다 — 글·이모티콘·위치만 있는 행은 받지 않아
   매일 읽는 양이 '사진 쪽지 수 × 주소 몇 개'로 줄어든다. 필터가 거부되면(400 등) 예전처럼 전체를 멈춘다(사진을 잘못 지우지 않게). */
const NOTE_PHOTO_SELECT = 'photo:data->photo,photos:data->photos';
const NOTE_PHOTO_FILTER = 'or=(data->photo.not.is.null,data->photos.not.is.null)';

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

function fetchT(url: string, init: RequestInit = {}, ms = FETCH_TIMEOUT_MS): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => { try { ctrl.abort(); } catch (_) { /* 무시 */ } }, ms);
  return fetch(url, { ...init, signal: ctrl.signal }).finally(() => { clearTimeout(timer); });
}

function cronAllowed(req: Request): boolean {
  const want = Deno.env.get('CLEANUP_CRON_SECRET') || '';
  if (!want) return true;
  return (req.headers.get('x-cron-secret') || '') === want;
}

function graceDays(): number {
  const n = Number(Deno.env.get('CLEANUP_GRACE_DAYS') || '');
  if (!isFinite(n) || n < 1 || n > 365) return DEFAULT_GRACE_DAYS;
  return Math.floor(n);
}

type Ctx = { base: string; headers: Record<string, string> };
type StorageEntry = { name?: string; id?: string | null; created_at?: string | null; updated_at?: string | null };

/* 모든 방 보드에서 쓰는 사진 경로(<폴더>/<파일>)를 모은다. 경로는 대소문자를 그대로 비교한다. */
async function collectReferenced(ctx: Ctx): Promise<{ refs: Set<string>; rooms: number }> {
  const res = await fetchT(`${ctx.base}/rest/v1/couple_board?select=room,data`, { headers: ctx.headers });
  if (!res.ok) throw new Error(`board_read_${res.status}`);
  const rows = await res.json();
  if (!Array.isArray(rows)) throw new Error('board_read_shape');
  const refs = new Set<string>();
  for (const row of rows) {
    const text = JSON.stringify(row && row.data ? row.data : {});
    REF_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = REF_RE.exec(text)) !== null) refs.add(m[1]);
  }
  await collectArchived(ctx, refs);
  await collectTable(ctx, refs, 'couple_notes', 'room.asc,id.asc');
  return { refs, rooms: rows.length };
}

function addRefs(refs: Set<string>, value: unknown) {
  const text = JSON.stringify(value ?? {});
  REF_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = REF_RE.exec(text)) !== null) refs.add(m[1]);
}

/* v1.8.51: 보관함으로 옮긴 오래된 쪽지의 사진도 '쓰는 사진'이다.
   표가 아직 없으면(schema.sql 11) 미실행) 404 → 보관함 없음으로 본다. 그 밖의 실패는 전체를 멈춘다. */
async function collectArchived(ctx: Ctx, refs: Set<string>): Promise<void> {
  const PAGE = 1000;
  for (let offset = 0; offset < 1000000; offset += PAGE) {
    const res = await fetchT(
      `${ctx.base}/rest/v1/couple_board_notes_archive?select=${NOTE_PHOTO_SELECT}&${NOTE_PHOTO_FILTER}&order=room.asc,id.asc&limit=${PAGE}&offset=${offset}`,
      { headers: ctx.headers },
    );
    if (res.status === 404) { try { await res.body?.cancel(); } catch (_) { /* 무시 */ } return; }
    if (!res.ok) throw new Error(`archive_read_${res.status}`);
    const rows = await res.json();
    if (!Array.isArray(rows)) throw new Error('archive_read_shape');
    for (const row of rows) addRefs(refs, row);
    if (rows.length < PAGE) return;
  }
}

/* v1.8.79: 채팅 분리(schema.sql 13) — 채팅 표의 사진도 '쓰는 사진'이다.
   표가 아직 없으면 404 → 없음으로 본다. 그 밖의 실패는 전체를 멈춘다(사진을 잘못 지우지 않게). */
async function collectTable(ctx: Ctx, refs: Set<string>, table: string, order: string): Promise<void> {
  const PAGE = 1000;
  for (let offset = 0; offset < 1000000; offset += PAGE) {
    const res = await fetchT(
      `${ctx.base}/rest/v1/${table}?select=${NOTE_PHOTO_SELECT}&${NOTE_PHOTO_FILTER}&order=${order}&limit=${PAGE}&offset=${offset}`,
      { headers: ctx.headers },
    );
    if (res.status === 404) { try { await res.body?.cancel(); } catch (_) { /* 무시 */ } return; }
    if (!res.ok) throw new Error(`${table}_read_${res.status}`);
    const rows = await res.json();
    if (!Array.isArray(rows)) throw new Error(`${table}_read_shape`);
    for (const row of rows) addRefs(refs, row);
    if (rows.length < PAGE) return;
  }
}

/* Storage 목록 API: prefix 아래 한 단계(폴더 또는 파일)를 페이지로 모두 받는다. */
async function listLevel(ctx: Ctx, prefix: string): Promise<StorageEntry[]> {
  const out: StorageEntry[] = [];
  for (let offset = 0; offset < 100000; offset += LIST_PAGE) {
    const res = await fetchT(`${ctx.base}/storage/v1/object/list/${BUCKET}`, {
      method: 'POST',
      headers: ctx.headers,
      body: JSON.stringify({ prefix, limit: LIST_PAGE, offset, sortBy: { column: 'name', order: 'asc' } }),
    });
    if (!res.ok) throw new Error(`list_${res.status}`);
    const page = await res.json();
    if (!Array.isArray(page)) throw new Error('list_shape');
    out.push(...page);
    if (page.length < LIST_PAGE) break;
  }
  return out;
}

async function listObjects(ctx: Ctx): Promise<Array<{ path: string; createdMs: number }>> {
  const top = await listLevel(ctx, '');
  const objects: Array<{ path: string; createdMs: number }> = [];
  for (const entry of top) {
    const folder = String(entry.name || '');
    // 폴더는 id가 null로 온다. upload-photo는 늘 <폴더>/<파일>로 올리므로 맨 위 파일은 건드리지 않는다.
    if (entry.id || !FOLDER_RE.test(folder)) continue;
    const files = await listLevel(ctx, `${folder}/`);
    for (const f of files) {
      const name = String(f.name || '');
      if (!f.id || !NAME_RE.test(name)) continue;
      const created = Date.parse(String(f.created_at || f.updated_at || ''));
      // 만든 시각을 모르면 '방금 만든 것'으로 보고 지키지 않게(지우지 않게) 한다.
      objects.push({ path: `${folder}/${name}`, createdMs: isFinite(created) ? created : Date.now() });
    }
  }
  return objects;
}

async function removeObjects(ctx: Ctx, paths: string[]): Promise<number> {
  let removed = 0;
  for (let i = 0; i < paths.length; i += 100) {
    const chunk = paths.slice(i, i + 100);
    const res = await fetchT(`${ctx.base}/storage/v1/object/${BUCKET}`, {
      method: 'DELETE',
      headers: ctx.headers,
      body: JSON.stringify({ prefixes: chunk }),
    });
    if (!res.ok) {
      let text = '';
      try { text = (await res.text()).slice(0, 200); } catch (_) { /* 무시 */ }
      console.error('cleanup-photos delete', res.status, text);
      break;
    }
    try {
      const done = await res.json();
      removed += Array.isArray(done) ? done.length : chunk.length;
    } catch (_) {
      removed += chunk.length;
    }
  }
  return removed;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method === 'GET') return json({ ok: true, fn: 'cleanup-photos', version: FN_VERSION, grace_days: graceDays(), has_cron_secret: !!Deno.env.get('CLEANUP_CRON_SECRET') });
  if (req.method !== 'POST') return json({ ok: false, error: 'method_not_allowed' }, 405);
  if (!cronAllowed(req)) return json({ ok: false, error: 'forbidden' }, 403);

  let input: Record<string, unknown> = {};
  try { input = await req.json(); } catch (_) { input = {}; }
  const dryRun = input?.dry_run === true;

  const base = (Deno.env.get('SUPABASE_URL') || '').replace(/\/+$/, '');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
  if (!base || !serviceKey) return json({ ok: false, error: 'server_misconfigured' }, 500);
  const ctx: Ctx = {
    base,
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
  };

  let refs: Set<string>;
  let rooms = 0;
  let objects: Array<{ path: string; createdMs: number }>;
  try {
    const r = await collectReferenced(ctx);
    refs = r.refs;
    rooms = r.rooms;
    objects = await listObjects(ctx);
  } catch (e) {
    // 보드나 목록을 제대로 못 읽었으면 아무것도 지우지 않는다.
    return json({ ok: false, error: 'scan_failed', detail: String(e).slice(0, 200) }, 500);
  }
  if (rooms === 0) return json({ ok: true, dry_run: dryRun, rooms, objects: objects.length, deleted: 0, note: 'no_boards' });

  const cutoff = Date.now() - graceDays() * DAY_MS;
  // v1.8.58: 썸네일(<이름>_t.<확장자>)은 원본(<이름>.<확장자>)을 쓰고 있으면 함께 쓰는 것으로 본다.
  const isUsed = (path: string) => refs.has(path) || refs.has(path.replace(/_t\.(webp|jpe?g|png)$/i, '.$1'));
  const orphans = objects.filter((o) => !isUsed(o.path));
  const old = orphans.filter((o) => o.createdMs < cutoff).map((o) => o.path);
  const target = old.slice(0, MAX_DELETE);

  const deleted = dryRun || !target.length ? 0 : await removeObjects(ctx, target);
  return json({
    ok: true,
    version: FN_VERSION,
    dry_run: dryRun,
    rooms,
    objects: objects.length,
    referenced: refs.size,
    orphans: orphans.length,
    kept_recent: orphans.length - old.length,
    to_delete: target.length,
    remaining: old.length - target.length,
    deleted,
    // v1.9.46: 폴더 이름(방 코드 해시 = 실시간 채널 이름)은 알려 주지 않는다
    sample: target.slice(0, 10).map((p) => p.slice(p.lastIndexOf('/') + 1)),
  });
});
