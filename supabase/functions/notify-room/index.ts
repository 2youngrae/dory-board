/* ==========================================================================
   도리 보드 — Supabase Edge Function: notify-room
   같은 방(room)의 "다른 기기"로 Web Push(aes128gcm) 알림을 보냅니다.

   필요한 시크릿 (Project Settings → Edge Functions → Secrets)
     · VAPID_PUBLIC_KEY  : 앱에도 들어 있는 공개 키(65바이트, base64url)
     · VAPID_PRIVATE_KEY : 이 함수에만 있는 개인 키(32바이트, base64url)  ← 절대 공개 금지
     · VAPID_SUBJECT     : 연락처 (mailto:... 또는 https://...)
   SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY 는 런타임이 자동으로 넣어 줍니다.

   요청 (POST /functions/v1/notify-room)
     { "room": "mogo-dori-12", "exclude_endpoint": "<보낸 기기 endpoint>",
       "title": "✅ 모고도리 · 할 일 추가", "body": "우유",
       "tag": "dory-shopping", "url": "./#tab=todo",
       "photo": "data:image/webp;base64,..." }   ← 선택(v1.8.9 사진 미리보기)

   v1.8.9
     · url은 앱의 탭 주소(./#tab=todo·date·ann·note)만 통과시킵니다.
     · photo가 있으면 push_photos 표에 1시간짜리 임의 토큰으로 잠깐 보관하고,
       그 토큰으로만 열리는 짧은 주소(push-photo)를 payload의 image로 보냅니다.
       (Web Push payload는 4KB 제한이라 사진 data URL을 직접 넣을 수 없습니다)

   v1.8.19 (쪽지 이모지 반응·답장)
     · url에 쪽지 하나로 바로 가는 주소 './#tab=notes&n=<쪽지 id>'를 허용합니다
       (id는 영숫자·-·_ 1~40자만, 그 밖의 값·다른 주소는 './'로 떨어뜨립니다).
       반응·답장 알림을 누르면 그 쪽지까지 열려 어떤 쪽지인지 바로 보입니다.
     · GET 응답에 version을 넣어 배포된 판을 확인할 수 있습니다.
   ========================================================================== */

const corsHeaders: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const enc = new TextEncoder();

/* v1.8.9: 알림을 누르면 열 탭. 앱이 보내는 짧은 탭 주소만 허용한다(임의 주소 차단). */
const ALLOWED_URLS = new Set([
  './',
  './#tab=todo', './#tab=date', './#tab=ann', './#tab=note',
  './#tab=todos', './#tab=plans', './#tab=notes',
]);

const FN_VERSION = 'v1.8.58';

/* v1.8.19: 쪽지 하나로 바로 가는 주소 — ./#tab=notes&n=<쪽지 id>
   쪽지 id는 앱이 만드는 영숫자·-·_ 1~40자만 통과시킨다(주소 조작 차단). */
const NOTE_URL_RE = /^\.\/#tab=(?:notes|note)(?:&n=([A-Za-z0-9_-]{1,40}))?$/;

function safeUrl(v: unknown): string {
  const s = String(v || '').trim();
  if (ALLOWED_URLS.has(s)) return s;
  const m = NOTE_URL_RE.exec(s);
  if (m) return './#tab=notes' + (m[1] ? '&n=' + m[1] : '');
  return './';
}

/* 사진: 래스터 data URL 1장만(앱 core.safePhoto와 같은 정책). 400KB 상한. */
const PHOTO_RE = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/;
const PHOTO_MAX_LEN = 400000;
const PHOTO_TTL_MS = 60 * 60 * 1000; // 알림이 뜨는 동안만 쓰면 되므로 1시간이면 충분

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8' },
  });
}

/* ---------- 요청 크기 · 시간 제한 (v1.8.10) ----------
   본문은 앱이 보내는 최대치(사진 400KB + 여유)보다 넉넉한 1MB까지만 받는다.
   메모리 제한이 있는 엣지 런타임에서 거대한 본문을 JSON으로 파싱하다 죽지 않게 한다. */
const MAX_BODY_BYTES = 1024 * 1024;
const FETCH_TIMEOUT_MS = 10000;

/* 푸시 서비스도 응답하지 않을 수 있다. 한 기기가 멈춰도 전체가 끝날 수 있도록 시간을 건다. */
function fetchT(url: string, init: RequestInit = {}, ms = FETCH_TIMEOUT_MS): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => { try { ctrl.abort(); } catch (_) { /* 무시 */ } }, ms);
  return fetch(url, { ...init, signal: ctrl.signal }).finally(() => { clearTimeout(timer); });
}

/* ---------- 푸시 구독 주소 검사 (SSRF 차단, v1.8.10) ----------
   endpoint는 push_subscriptions 표에서 읽는다. 그 표는 anon 키로도 한 줄 넣을 수 있어,
   누군가 endpoint를 사내망·메타데이터 주소(예: 169.254.169.254)로 바꿔 두면 이 함수가
   그 주소로 요청을 보내는 통로가 된다. 실제 푸시 서비스가 쓰는 모양만 통과시킨다.
     · https + 기본 포트(443)만, 사용자 정보(user@) 없음
     · IP 리터럴·localhost·내부 도메인 이름은 제외 */
function isPushEndpoint(v: unknown): boolean {
  const s = String(v || '').trim();
  if (!s || s.length > 1200) return false;
  let u: URL;
  try { u = new URL(s); } catch (_) { return false; }
  if (u.protocol !== 'https:') return false;
  if (u.username || u.password) return false;
  if (u.port && u.port !== '443') return false;
  const host = u.hostname.toLowerCase();
  if (!host) return false;
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) return false;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.indexOf('[') >= 0 || host.indexOf(':') >= 0) return false;
  return true;
}

/* ---------- base64url ---------- */
function b64uToBytes(input: string): Uint8Array {
  const s = String(input || '').replace(/-/g, '+').replace(/_/g, '/');
  const pad = s.length % 4 === 0 ? '' : '='.repeat(4 - (s.length % 4));
  const raw = atob(s + pad);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

function bytesToB64u(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function concat(...arrs: Uint8Array[]): Uint8Array {
  const total = arrs.reduce((n, a) => n + a.length, 0);
  const out = new Uint8Array(total);
  let at = 0;
  for (const a of arrs) {
    out.set(a, at);
    at += a.length;
  }
  return out;
}

/* ---------- HKDF (HMAC-SHA256) ---------- */
async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, length: number): Promise<Uint8Array> {
  const saltKey = await crypto.subtle.importKey('raw', salt, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const prk = new Uint8Array(await crypto.subtle.sign('HMAC', saltKey, ikm));
  const prkKey = await crypto.subtle.importKey('raw', prk, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const t = new Uint8Array(await crypto.subtle.sign('HMAC', prkKey, concat(info, new Uint8Array([1]))));
  return t.slice(0, length);
}

/* ---------- VAPID (ES256 JWT) ---------- */
function vapidPublicKey(): Uint8Array {
  const pub = b64uToBytes(Deno.env.get('VAPID_PUBLIC_KEY') || '');
  if (pub.length !== 65 || pub[0] !== 4) throw new Error('VAPID_PUBLIC_KEY 형식이 올바르지 않습니다');
  return pub;
}

async function vapidSigningKey(): Promise<CryptoKey> {
  const pub = vapidPublicKey();
  const priv = b64uToBytes(Deno.env.get('VAPID_PRIVATE_KEY') || '');
  if (priv.length !== 32) throw new Error('VAPID_PRIVATE_KEY 형식이 올바르지 않습니다');
  const jwk: JsonWebKey = {
    kty: 'EC',
    crv: 'P-256',
    d: bytesToB64u(priv),
    x: bytesToB64u(pub.slice(1, 33)),
    y: bytesToB64u(pub.slice(33, 65)),
  };
  return await crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
}

async function vapidAuthorization(endpoint: string): Promise<string> {
  const aud = new URL(endpoint).origin;
  const header = bytesToB64u(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const payload = bytesToB64u(
    enc.encode(
      JSON.stringify({
        aud,
        exp: Math.floor(Date.now() / 1000) + 12 * 3600,
        sub: Deno.env.get('VAPID_SUBJECT') || 'mailto:noreply@example.com',
      }),
    ),
  );
  const input = `${header}.${payload}`;
  const key = await vapidSigningKey();
  const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(input)));
  return `vapid t=${input}.${bytesToB64u(sig)}, k=${bytesToB64u(vapidPublicKey())}`;
}

/* ---------- aes128gcm 본문 암호화 (RFC 8291) ---------- */
async function encryptPayload(payload: Uint8Array, p256dh: Uint8Array, authSecret: Uint8Array): Promise<Uint8Array> {
  const uaPublic = p256dh;
  const asPair = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair;
  const asPublic = new Uint8Array(await crypto.subtle.exportKey('raw', asPair.publicKey));

  const uaKey = await crypto.subtle.importKey('raw', uaPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const ecdhSecret = new Uint8Array(
    await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, asPair.privateKey, 256),
  );

  // IKM = HKDF(auth_secret, ecdh_secret, "WebPush: info" || 0x00 || ua_public || as_public)
  const keyInfo = concat(enc.encode('WebPush: info\0'), uaPublic, asPublic);
  const ikm = await hkdf(authSecret, ecdhSecret, keyInfo, 32);

  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12);

  // aes128gcm 단일 레코드: 내용 + 0x02(마지막 레코드 표시)
  const plaintext = concat(payload, new Uint8Array([2]));
  const aesKey = await crypto.subtle.importKey('raw', cek, { name: 'AES-GCM' }, false, ['encrypt']);
  const cipher = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce, tagLength: 128 }, aesKey, plaintext),
  );

  const rs = new Uint8Array(4);
  new DataView(rs.buffer).setUint32(0, 4096);
  return concat(salt, rs, new Uint8Array([asPublic.length]), asPublic, cipher);
}

/* ---------- 사진 미리보기 보관 (push_photos) ---------- */
function randomToken(): string {
  return bytesToB64u(crypto.getRandomValues(new Uint8Array(32))); // 43자, 추측 불가
}

/* v1.8.58: 이 프로젝트 Storage의 board-photos 공개 주소만 받는다(다른 사이트 주소는 알림 사진으로 쓰지 않는다).
   썸네일(<이름>_t.<확장자>)이 있으면 그 주소를, 없으면 원본 주소를 돌려준다. */
const STORAGE_PATH_RE = /^\/storage\/v1\/object\/public\/board-photos\/[A-Za-z0-9_-]{1,40}\/[A-Za-z0-9_-]{1,80}\.(?:webp|jpe?g|png)$/i;
async function storageImage(photo: unknown, supaUrl: string): Promise<string> {
  const s = String(photo || '').trim();
  if (!s || s.length > 400 || s.indexOf('https://') !== 0) return '';
  let u: URL, base: URL;
  try { u = new URL(s); base = new URL(supaUrl); } catch (_) { return ''; }
  if (u.protocol !== 'https:' || u.host !== base.host || u.search || u.hash) return '';
  if (!STORAGE_PATH_RE.test(u.pathname)) return '';
  if (/_t\.(?:webp|jpe?g|png)$/i.test(u.pathname)) return u.href;
  const thumb = u.href.replace(/\.(webp|jpe?g|png)$/i, '_t.$1');
  try {
    const res = await fetchT(thumb, { method: 'HEAD' }, 4000);
    if (res.ok) return thumb;
  } catch (_) { /* 썸네일이 없으면 원본 */ }
  return u.href;
}

async function storePhoto(room: string, dataUrl: unknown, supaUrl: string, serviceKey: string): Promise<string> {
  const src = String(dataUrl || '');
  if (!src || src.length > PHOTO_MAX_LEN) return '';
  const m = PHOTO_RE.exec(src);
  if (!m) return '';
  const token = randomToken();
  const now = Date.now();
  const body = [{
    token,
    room,
    mime: 'image/' + m[1],
    data_base64: m[2],
    expires_at: new Date(now + PHOTO_TTL_MS).toISOString(),
  }];
  const res = await fetchT(`${supaUrl}/rest/v1/push_photos`, {
    method: 'POST',
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      'Content-Type': 'application/json',
      Prefer: 'return=minimal',
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    try { await res.body?.cancel(); } catch (_) { /* 무시 */ }
    return '';
  }
  // 지난 사진은 이 기회에 정리한다(실패해도 알림 발송은 계속).
  try {
    await fetchT(`${supaUrl}/rest/v1/push_photos?expires_at=lt.${encodeURIComponent(new Date(now).toISOString())}`, {
      method: 'DELETE',
      headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, Prefer: 'return=minimal' },
    });
  } catch (_) { /* 무시 */ }
  return token;
}

/* ---------- 한 기기로 전송 ---------- */
type Sub = { id: string; endpoint: string; p256dh: string; auth: string; user_name?: string | null };

async function sendOne(sub: Sub, payload: string): Promise<{ id: string; status: number; ok: boolean; error?: string }> {
  if (!isPushEndpoint(sub.endpoint)) return { id: sub.id, status: 0, ok: false, error: 'invalid_endpoint' };
  const body = await encryptPayload(enc.encode(payload), b64uToBytes(sub.p256dh), b64uToBytes(sub.auth));
  const authorization = await vapidAuthorization(sub.endpoint);
  const res = await fetchT(sub.endpoint, {
    method: 'POST',
    headers: {
      Authorization: authorization,
      TTL: '86400',
      Urgency: 'high',
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
    },
    body,
  });
  if (res.ok) {
    try { await res.body?.cancel(); } catch (_) { /* 무시 */ }
    return { id: sub.id, status: res.status, ok: true };
  }
  let detail = '';
  try { detail = (await res.text()).slice(0, 300); } catch (_) { detail = ''; }
  return { id: sub.id, status: res.status, ok: false, error: detail };
}

/* ---------- 엔트리 ---------- */
Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  if (req.method === 'GET') {
    return json({
      ok: true,
      function: 'notify-room',
      version: FN_VERSION,
      hasVapidPublic: !!Deno.env.get('VAPID_PUBLIC_KEY'),
      hasVapidPrivate: !!Deno.env.get('VAPID_PRIVATE_KEY'),
    });
  }
  if (req.method !== 'POST') return json({ ok: false, error: 'method_not_allowed' }, 405);

  const contentLength = Number(req.headers.get('content-length') || 0);
  if (isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
    return json({ ok: false, error: 'payload_too_large' }, 413);
  }

  let input: any;
  try {
    input = await req.json();
  } catch (_) {
    return json({ ok: false, error: 'invalid_json' }, 400);
  }

  const room = String(input?.room || '').trim();
  if (!room) return json({ ok: false, error: 'room_required' }, 400);

  const title = String(input?.title || '도리 보드').slice(0, 120);
  const bodyText = String(input?.body || '새 소식이 있어요').slice(0, 400);
  const tag = String(input?.tag || 'dory-board').slice(0, 60);
  const url = safeUrl(input?.url);
  const exclude = String(input?.exclude_endpoint || '');
  const photo = input?.photo;

  const supaUrl = Deno.env.get('SUPABASE_URL') || '';
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
  if (!supaUrl || !serviceKey) return json({ ok: false, error: 'server_misconfigured' }, 500);

  const listUrl =
    `${supaUrl}/rest/v1/push_subscriptions?select=id,endpoint,p256dh,auth,user_name` +
    `&room=eq.${encodeURIComponent(room)}`;
  const listRes = await fetchT(listUrl, {
    headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, Accept: 'application/json' },
  });
  if (!listRes.ok) {
    let detail = '';
    try { detail = (await listRes.text()).slice(0, 300); } catch (_) { detail = ''; }
    return json({ ok: false, error: 'db_read_failed', status: listRes.status, detail }, 500);
  }

  const subs = (await listRes.json()) as Sub[];
  const targets = (Array.isArray(subs) ? subs : [])
    .filter((s) => s && s.endpoint && s.endpoint !== exclude && isPushEndpoint(s.endpoint));

  // 사진이 있으면 보낼 기기가 있을 때만 짧은 주소로 만들어 둔다.
  // v1.8.58: 사진이 이미 이 프로젝트의 Storage(board-photos)에 올라가 있으면 그 공개 주소를 그대로 쓴다
  //   (push_photos에 바이트를 다시 넣지 않는다). 작은 썸네일(_t)이 있으면 그쪽을 쓴다.
  let image = '';
  if (targets.length) image = await storageImage(photo, supaUrl);
  const photoToken = !image && photo && targets.length ? await storePhoto(room, photo, supaUrl, serviceKey) : '';
  if (photoToken) image = `${supaUrl.replace(/\/+$/, '')}/functions/v1/push-photo?t=${photoToken}`;

  const payloadObj: Record<string, unknown> = { title, body: bodyText, tag, url, icon: './icon-192.png' };
  if (image) payloadObj.image = image; // 사진이 없으면 image 키 자체를 넣지 않는다
  const payload = JSON.stringify(payloadObj);

  const results = await Promise.all(
    targets.map(async (sub) => {
      try {
        return await sendOne(sub, payload);
      } catch (e) {
        return { id: sub.id, status: 0, ok: false, error: String(e).slice(0, 200) };
      }
    }),
  );

  // 404/410 = 더 이상 없는 기기 → 구독 정리
  const staleIds = results.filter((r) => r.status === 404 || r.status === 410).map((r) => r.id);
  let removed = 0;
  if (staleIds.length) {
    const delUrl = `${supaUrl}/rest/v1/push_subscriptions?id=in.(${staleIds.join(',')})`;
    const delRes = await fetchT(delUrl, {
      method: 'DELETE',
      headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, Prefer: 'return=minimal' },
    });
    if (delRes.ok) removed = staleIds.length;
  }

  return json({
    ok: true,
    room,
    total: Array.isArray(subs) ? subs.length : 0,
    targeted: targets.length,
    sent: results.filter((r) => r.ok).length,
    failed: results.filter((r) => !r.ok).length,
    removed,
    image: !!image,
    results,
  });
});
