/* ==========================================================================
   우리 보드 — Supabase Edge Function: notify-room
   같은 방(room)의 "다른 기기"로 Web Push(aes128gcm) 알림을 보냅니다.

   필요한 시크릿 (Project Settings → Edge Functions → Secrets)
     · VAPID_PUBLIC_KEY  : 앱에도 들어 있는 공개 키(65바이트, base64url)
     · VAPID_PRIVATE_KEY : 이 함수에만 있는 개인 키(32바이트, base64url)  ← 절대 공개 금지
     · VAPID_SUBJECT     : 연락처 (mailto:... 또는 https://...)
   SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY 는 런타임이 자동으로 넣어 줍니다.

   요청 (POST /functions/v1/notify-room)
     { "room": "mogo-dori-12", "exclude_endpoint": "<보낸 기기 endpoint>",
       "title": "🛒 장보기", "body": "모고도리 님이 '우유' 추가",
       "tag": "dory-shopping", "url": "./" }
   ========================================================================== */

const corsHeaders: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const enc = new TextEncoder();

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8' },
  });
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

/* ---------- 한 기기로 전송 ---------- */
type Sub = { id: string; endpoint: string; p256dh: string; auth: string; user_name?: string | null };

async function sendOne(sub: Sub, payload: string): Promise<{ id: string; status: number; ok: boolean; error?: string }> {
  const body = await encryptPayload(enc.encode(payload), b64uToBytes(sub.p256dh), b64uToBytes(sub.auth));
  const authorization = await vapidAuthorization(sub.endpoint);
  const res = await fetch(sub.endpoint, {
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
      hasVapidPublic: !!Deno.env.get('VAPID_PUBLIC_KEY'),
      hasVapidPrivate: !!Deno.env.get('VAPID_PRIVATE_KEY'),
    });
  }
  if (req.method !== 'POST') return json({ ok: false, error: 'method_not_allowed' }, 405);

  let input: any;
  try {
    input = await req.json();
  } catch (_) {
    return json({ ok: false, error: 'invalid_json' }, 400);
  }

  const room = String(input?.room || '').trim();
  if (!room) return json({ ok: false, error: 'room_required' }, 400);

  const title = String(input?.title || '우리 보드').slice(0, 120);
  const bodyText = String(input?.body || '새 소식이 있어요').slice(0, 400);
  const tag = String(input?.tag || 'dory-board').slice(0, 60);
  const url = String(input?.url || './').slice(0, 200);
  const exclude = String(input?.exclude_endpoint || '');

  const supaUrl = Deno.env.get('SUPABASE_URL') || '';
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
  if (!supaUrl || !serviceKey) return json({ ok: false, error: 'server_misconfigured' }, 500);

  const listUrl =
    `${supaUrl}/rest/v1/push_subscriptions?select=id,endpoint,p256dh,auth,user_name` +
    `&room=eq.${encodeURIComponent(room)}`;
  const listRes = await fetch(listUrl, {
    headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, Accept: 'application/json' },
  });
  if (!listRes.ok) {
    let detail = '';
    try { detail = (await listRes.text()).slice(0, 300); } catch (_) { detail = ''; }
    return json({ ok: false, error: 'db_read_failed', status: listRes.status, detail }, 500);
  }

  const subs = (await listRes.json()) as Sub[];
  const targets = (Array.isArray(subs) ? subs : []).filter((s) => s && s.endpoint && s.endpoint !== exclude);
  const payload = JSON.stringify({ title, body: bodyText, tag, url, icon: './icon-192.png' });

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
    const delRes = await fetch(delUrl, {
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
    results,
  });
});
