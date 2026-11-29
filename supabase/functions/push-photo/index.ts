/* ==========================================================================
   도리 보드 — Supabase Edge Function: push-photo
   푸시 알림의 첨부사진 미리보기(image)를 잠깐 동안만 내보냅니다.

   흐름
     1) notify-room 이 사진 data URL을 push_photos 표에 넣고 임의 토큰을 만든다.
     2) 그 토큰으로만 열리는 주소 /functions/v1/push-photo?t=<토큰> 을 payload.image 로 보낸다.
     3) 이 함수가 토큰으로 행을 찾아 원본 바이트를 올바른 Content-Type 으로 돌려준다.

   보안
     · 토큰은 32바이트 난수(base64url 43자)라 방 코드를 알아도 추측할 수 없다.
     · push_photos 는 RLS가 켜져 있고 anon/authenticated 정책이 없다 → service_role 만 읽는다.
     · 만료(1시간)된 행은 아무것도 돌려주지 않고, notify-room 이 지난 행을 정리한다.
     · 이 함수는 push 서비스가 Authorization 없이 가져가므로 verify_jwt = false 로 배포한다.
       (토큰 자체가 그 사진 1장에 대한 권한이다)

   요청: GET /functions/v1/push-photo?t=<토큰>
   응답: 200 image/webp|jpeg|png, Cache-Control: private, max-age=300
         404 그 외(무엇이 없는지는 알려 주지 않는다)
   ========================================================================== */

const corsHeaders: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
};

const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/; // 32바이트 base64url
const ALLOWED_MIME = new Set(['image/jpeg', 'image/png', 'image/webp']);

function notFound(headers: Record<string, string> = {}): Response {
  return new Response('', {
    status: 404,
    headers: { ...headers, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
  });
}

function base64ToBytes(input: string): Uint8Array | null {
  try {
    const raw = atob(String(input || ''));
    const out = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return out;
  } catch (_) {
    return null;
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return new Response('', { status: 405, headers: { ...corsHeaders, Allow: 'GET, HEAD' } });
  }

  let token = '';
  try {
    token = (new URL(req.url).searchParams.get('t') || '').trim();
  } catch (_) {
    return notFound();
  }
  if (!TOKEN_RE.test(token)) return notFound();

  const supaUrl = (Deno.env.get('SUPABASE_URL') || '').replace(/\/+$/, '');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
  if (!supaUrl || !serviceKey) return notFound();

  const nowIso = encodeURIComponent(new Date().toISOString());
  const listUrl =
    `${supaUrl}/rest/v1/push_photos?select=mime,data_base64` +
    `&token=eq.${encodeURIComponent(token)}&expires_at=gt.${nowIso}&limit=1`;

  let rows: Array<{ mime?: string; data_base64?: string }> = [];
  try {
    const res = await fetch(listUrl, {
      headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, Accept: 'application/json' },
    });
    if (!res.ok) return notFound();
    const data = await res.json();
    rows = Array.isArray(data) ? data : [];
  } catch (_) {
    return notFound();
  }

  const row = rows[0];
  if (!row || !ALLOWED_MIME.has(String(row.mime || ''))) return notFound();
  const bytes = base64ToBytes(String(row.data_base64 || ''));
  if (!bytes || !bytes.length) return notFound();

  const headers: Record<string, string> = {
    'Content-Type': String(row.mime),
    'Content-Length': String(bytes.length),
    'Cache-Control': 'private, max-age=300',
    'X-Content-Type-Options': 'nosniff',
  };
  if (req.method === 'HEAD') return new Response(null, { status: 200, headers });
  return new Response(bytes, { status: 200, headers });
});
