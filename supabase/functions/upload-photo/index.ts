/* ==========================================================================
   도리 보드 — Supabase Edge Function: upload-photo
   앱이 줄인 고화질 사진(최대 1600px · WebP · 450KB)을 Storage의 board-photos
   버킷에 올리고, 어디서나 열 수 있는 공개 주소를 돌려줍니다. (v1.8.24)

   왜 필요한가
     사진을 보드 JSON(couple_board.data) 안에 base64로 넣으면 보드가 금방 커져
     무료 한도(500MB)를 넘기고, 두 폰이 확인할 때마다 사진 바이트를 다시 받습니다.
     사진만 Storage(무료 1GB)에 두고 보드에는 주소만 남기면 보드는 가볍고,
     앱은 화면에 보이는 사진만(loading=lazy) 받습니다.

   요청 (POST /functions/v1/upload-photo)
     headers: apikey: <anon key>, Authorization: Bearer <anon key>
     { "room": "mogo-dori-12", "photo": "data:image/webp;base64,..." }
   응답 200 { url, path, mime, size }
     400 형식이 틀림 / 401 apikey 없음·불일치 / 403 허용 안 된 방 / 413 사진이 큼 / 502 저장 실패

   보안
     · 방 코드는 SHA-256 앞 16자로 해시해 경로에 쓴다(방 코드 평문이 남지 않는다).
       같은 방의 사진끼리만 같은 폴더에 모인다.
     · 파일 이름은 crypto.randomUUID()다(주소를 모르면 열 수 없다).
     · 버킷은 public read — 주소를 아는 사람은 볼 수 있지만, 목록(list)은 열지 않고
       anon 키로 올리지도 못한다(올리기는 이 함수가 service_role로만 한다).
     · 래스터(webp/jpeg/png)만, 매직 바이트까지 확인한다(SVG·HTML 위장 차단).
     · 본문 1.5MB·사진 1MB로 제한한다.
     · 이 함수는 앱이 anon 키로 부르므로 verify_jwt = false 로 배포한다.
     · v1.8.82: schema.sql 16절의 '허용한 방' 목록에 없는 방은 403으로 거절한다
       (목록이 비어 있거나 16절을 아직 실행하지 않았으면 지금처럼 받는다).
   ========================================================================== */

const corsHeaders: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
};

const FN_VERSION = 'v1.8.82';
const BUCKET = 'board-photos';
const ROOM_RE = /^[a-z0-9][a-z0-9_-]{0,39}$/;
const ROOM_HASH_RE = /^[a-f0-9]{16}$/;
/* 앱 core.safePhoto와 같은 정책 — data URL 1장, 래스터 3종. */
const PHOTO_RE = /^data:image\/(webp|jpeg|jpg|png);base64,([A-Za-z0-9+/]+={0,2})$/;
const MAX_BODY_BYTES = 1536 * 1024;  // 본문(base64 포함) 1.5MB
const MAX_PHOTO_LEN = 1400 * 1024;   // data URL 길이
const MAX_BYTES = 1024 * 1024;       // 원본 바이트 1MB
const MAX_THUMB_BYTES = 200 * 1024;  // v1.8.58: 썸네일 바이트 200KB
const MIME_EXT: Record<string, string> = { webp: 'webp', jpeg: 'jpg', jpg: 'jpg', png: 'png' };
const EXT_MIME: Record<string, string> = { webp: 'image/webp', jpg: 'image/jpeg', png: 'image/png' };

const enc = new TextEncoder();

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

function b64ToBytes(b64: string): Uint8Array | null {
  try {
    const raw = atob(String(b64 || ''));
    const out = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return out;
  } catch (_) {
    return null;
  }
}

/* 매직 바이트로 진짜 그림인지 확인한다(Content-Type만 믿지 않는다). */
function sniff(bytes: Uint8Array): string {
  if (bytes.length >= 12 &&
    bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
    bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) return 'webp';
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpg';
  if (bytes.length >= 8 &&
    bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
    bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) return 'png';
  return '';
}

function hex(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += bytes[i].toString(16).padStart(2, '0');
  return s;
}

/* 앱의 Realtime 채널 이름과 같은 규칙: 방 코드 SHA-256 앞 16자 */
async function roomHash(room: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', enc.encode(room));
  return hex(new Uint8Array(digest)).slice(0, 16);
}

/* 본문을 스트림으로 읽으며 1.5MB를 넘으면 중단한다(거대한 본문으로 메모리를 쓰지 않게). */
async function readBody(req: Request): Promise<string | null> {
  const len = Number(req.headers.get('content-length') || 0);
  if (len && len > MAX_BODY_BYTES) return null;
  if (!req.body) return '';
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.length;
      if (total > MAX_BODY_BYTES) {
        try { await reader.cancel(); } catch (_) { /* 무시 */ }
        return null;
      }
      chunks.push(value);
    }
  } catch (_) {
    return null;
  }
  const all = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) { all.set(c, at); at += c.length; }
  return new TextDecoder().decode(all);
}

/* v1.8.82: 허용한 방인지 서버(dory_room_allowed)에 묻는다.
   함수가 없거나(16절 실행 전) 서버 오류면 막지 않는다 — 사진 올리기를 멈추지 않으려고. */
async function roomAllowed(base: string, serviceKey: string, room: string): Promise<boolean> {
  try {
    const res = await fetch(`${base}/rest/v1/rpc/dory_room_allowed`, {
      method: 'POST',
      headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_room: room }),
    });
    if (!res.ok) { try { await res.body?.cancel(); } catch (_) { /* 무시 */ } return true; }
    return (await res.json()) !== false;
  } catch (_) {
    return true;
  }
}

/* 한 번 확인한 프로젝트 키를 기억한다(엣지 인스턴스가 살아 있는 동안). */
const keyCache = new Map<string, boolean>();

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method === 'GET' || req.method === 'HEAD') {
    // 배포 확인용(사진은 담지 않는다)
    return json({ ok: true, fn: 'upload-photo', version: FN_VERSION, bucket: BUCKET });
  }
  if (req.method !== 'POST') return json({ error: 'method' }, 405);

  const supaUrl = (Deno.env.get('SUPABASE_URL') || '').replace(/\/+$/, '');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY') || '';
  if (!supaUrl || !serviceKey) return json({ error: 'server' }, 500);

  /* 앱이 보내는 key가 이 프로젝트의 공개 키인지 확인한다.
     · 프로젝트 키는 두 모양이 있다 — 예전 anon JWT(eyJ…), 새 publishable 키(sb_publishable_…).
       어느 쪽이든 앱 설정에 들어 있는 그 키를 그대로 받아 준다(런타임 env가 어느 쪽을 주든 상관없게).
     · 키 자체는 공개 값이라 비밀은 아니고, 무작위 호출을 조금 줄이는 용도다.
     · 검사는 프로젝트 Auth 설정 주소(/auth/v1/settings)에 그 키로 한 번 물어보는 방식이라 키를 코드에 박지 않는다.
       진짜 공개 키(예전 anon JWT·새 publishable)는 200, 아니면 401이다.
       한 번 확인한 키는 메모리에 기억해 매 업로드마다 묻지 않는다(엣지 인스턴스가 열려 있는 동안).
     · v1.8.57: 예전에는 REST 루트(/rest/v1/)에 물었는데, Supabase가 그 주소를 공개 키에 막아
       (어떤 공개 키든 401) 환경 변수와 똑같은 키가 아니면 모두 거절했다. 그래서 예전 anon 키를 쓰는
       앱의 사진이 Storage에 올라가지 못하고 보드 JSON 안에 data URL로 들어갔다. */
  async function keyIsProjectKey(key: string, base: string): Promise<boolean> {
    if (!key) return false;
    if (anonKey && key === anonKey) return true;
    const hit = keyCache.get(key);
    if (hit !== undefined) return hit;
    let ok = false;
    try {
      const res = await fetch(`${base}/auth/v1/settings`, {
        headers: { apikey: key, Accept: 'application/json' },
      });
      try { await res.body?.cancel(); } catch (_) { /* 무시 */ }
      ok = res.ok; // 진짜 공개 키만 200
      // 네트워크·서버 오류(5xx)는 '키가 틀림'이 아니므로 기억하지 않고 다음에 다시 묻는다.
      if (!ok && res.status >= 500) return false;
    } catch (_) {
      ok = false;
    }
    keyCache.set(key, ok);
    if (keyCache.size > 50) {
      const first = keyCache.keys().next();
      if (!first.done) keyCache.delete(first.value);
    }
    return ok;
  }

  const key = String(req.headers.get('apikey') || '').trim();
  if (!(await keyIsProjectKey(key, supaUrl))) return json({ error: 'unauthorized' }, 401);

  const raw = await readBody(req);
  if (raw === null) return json({ error: 'too_large' }, 413);

  let body: Record<string, unknown> = {};
  try { body = JSON.parse(raw || '{}'); } catch (_) { return json({ error: 'json' }, 400); }

  const room = String(body.room || '').trim().toLowerCase();
  if (!ROOM_RE.test(room)) return json({ error: 'room' }, 400);
  if (!(await roomAllowed(supaUrl, serviceKey, room))) return json({ error: 'room_blocked' }, 403);

  const photo = String(body.photo || '');
  if (photo.length > MAX_PHOTO_LEN) return json({ error: 'too_large' }, 413);
  const m = PHOTO_RE.exec(photo);
  if (!m) return json({ error: 'photo' }, 400);

  const declared = m[1].toLowerCase();
  const bytes = b64ToBytes(m[2]);
  if (!bytes || !bytes.length) return json({ error: 'photo' }, 400);
  if (bytes.length > MAX_BYTES) return json({ error: 'too_large' }, 413);

  const kind = sniff(bytes);
  if (!kind) return json({ error: 'photo' }, 400);
  // 선언한 형식과 실제 바이트가 다르면 받지 않는다(위장 파일 차단).
  const expected = declared === 'jpeg' ? 'jpg' : declared;
  if (kind !== expected) return json({ error: 'photo' }, 400);

  const hash = await roomHash(room);
  if (!ROOM_HASH_RE.test(hash)) return json({ error: 'room' }, 400);
  const ext = MIME_EXT[declared] || 'webp';
  const name = `${crypto.randomUUID()}.${ext}`;
  const objectPath = `${hash}/${name}`;
  const mime = EXT_MIME[ext] || 'image/webp';

  const uploadUrl = `${supaUrl}/storage/v1/object/${BUCKET}/${objectPath}`;
  let uploaded = false;
  try {
    const res = await fetch(uploadUrl, {
      method: 'POST',
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        'Content-Type': mime,
        'x-upsert': 'false',
        'Cache-Control': 'max-age=31536000',
      },
      body: bytes,
    });
    uploaded = res.ok;
    if (!uploaded) {
      let text = '';
      try { text = (await res.text()).slice(0, 200); } catch (_) { /* 무시 */ }
      console.error('upload-photo storage', res.status, text);
    }
  } catch (e) {
    console.error('upload-photo fetch', String(e));
    uploaded = false;
  }
  if (!uploaded) return json({ error: 'storage' }, 502);

  const url = `${supaUrl}/storage/v1/object/public/${BUCKET}/${objectPath}`;

  /* v1.8.58: 목록·채팅에 쓰는 작은 썸네일(앱이 만든 긴 변 480px)을 같은 이름 + '_t'로 함께 올린다.
     앱은 원본 주소에서 썸네일 주소를 계산하고(없으면 원본으로), 보드에는 원본 주소만 남는다.
     썸네일은 선택이라 실패해도 원본 결과는 그대로 돌려준다. */
  let thumbUrl = '';
  const thumb = String(body.thumb || '');
  const tm = thumb && thumb.length <= MAX_PHOTO_LEN ? PHOTO_RE.exec(thumb) : null;
  if (tm && tm[1].toLowerCase().replace('jpg', 'jpeg') === declared.replace('jpg', 'jpeg')) {
    const tbytes = b64ToBytes(tm[2]);
    if (tbytes && tbytes.length && tbytes.length <= MAX_THUMB_BYTES && sniff(tbytes) === kind) {
      const thumbPath = `${hash}/${name.replace(/\.(\w+)$/, '_t.$1')}`;
      try {
        const tres = await fetch(`${supaUrl}/storage/v1/object/${BUCKET}/${thumbPath}`, {
          method: 'POST',
          headers: {
            apikey: serviceKey,
            Authorization: `Bearer ${serviceKey}`,
            'Content-Type': mime,
            'x-upsert': 'false',
            'Cache-Control': 'max-age=31536000',
          },
          body: tbytes,
        });
        if (tres.ok) thumbUrl = `${supaUrl}/storage/v1/object/public/${BUCKET}/${thumbPath}`;
        else { try { await tres.body?.cancel(); } catch (_) { /* 무시 */ } }
      } catch (e) {
        console.error('upload-photo thumb', String(e));
      }
    }
  }
  return json({ url, path: objectPath, mime, size: bytes.length, thumb: thumbUrl }, 200);
});
