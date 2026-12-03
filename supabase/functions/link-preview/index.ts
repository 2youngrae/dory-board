/* ==========================================================================
   도리 보드 — Supabase Edge Function: link-preview (v1.8.73)
   채팅에 보낸 링크의 제목·설명·대표 사진(og:title·og:description·og:image)을 읽어
   앱이 말풍선 아래에 링크 카드를 그릴 수 있게 돌려줍니다.

   요청 (POST /functions/v1/link-preview, Authorization: Bearer <anon key>)
     { "url": "https://blog.naver.com/..." }
   응답
     { "ok": true, "url": "<최종 주소>", "title": "...", "desc": "...", "image": "https://...", "site": "..." }
     { "ok": false, "error": "..." }   ← 읽을 수 없는 주소·오류(앱은 카드 없이 링크만 보여 줌)

   안전장치(이 함수가 '아무 주소나 대신 열어 주는 통로'가 되지 않게)
     · http/https, 기본 포트(80·443)만. 사용자 이름·비밀번호가 든 주소는 거절.
     · localhost·사설/예약 IP(10/8, 172.16/12, 192.168/16, 127/8, 169.254/16, 100.64/10, ::1, fc00::/7, fe80::/10 등)·
       .local/.internal 같은 내부 이름은 거절. 이름이면 DNS로 풀어 본 IP도 같은 기준으로 거른다.
     · 넘겨주기(redirect)는 직접 따라가며 단계마다 같은 검사(최대 4번).
     · 5초 제한, HTML만, 앞 512KB만 읽는다. 돌려주는 글자는 길이를 자르고 태그를 뺀다.
     · 받은 페이지 내용을 그대로 돌려주지 않는다(제목·설명·사진 주소 네 값만).
   보드 데이터·Storage는 읽지도 쓰지도 않습니다. 시크릿이 필요 없습니다.
   배포: supabase functions deploy link-preview   (verify_jwt = true, 기본값)
   ========================================================================== */

const FN_VERSION = 'v1.8.73';

const corsHeaders: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
};

const TIMEOUT_MS = 5000;
const MAX_BYTES = 512 * 1024;
const MAX_REDIRECTS = 4;
const UA = 'Mozilla/5.0 (compatible; DoryBoardLinkPreview/1.0; +https://github.com)';

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

/* ---------- 주소 검사 ---------- */
function ipv4Private(ip: string): boolean {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;   // CGNAT
  if (a === 169 && b === 254) return true;              // 링크 로컬(클라우드 메타데이터 포함)
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 192 && b === 0) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a >= 224) return true;                            // 멀티캐스트·예약
  return false;
}
function ipv6Private(ip: string): boolean {
  const s = ip.toLowerCase().replace(/^\[|\]$/g, '');
  if (s === '::' || s === '::1') return true;
  if (/^f[cd][0-9a-f]{2}:/.test(s)) return true;        // fc00::/7
  if (/^fe[89ab][0-9a-f]:/.test(s)) return true;        // fe80::/10
  const v4 = /::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/.exec(s);
  if (v4) return ipv4Private(v4[1]);
  return false;
}
function isIpLiteral(host: string): boolean {
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(':');
}
function badHostName(host: string): boolean {
  const h = host.toLowerCase().replace(/\.$/, '');
  if (!h || h === 'localhost' || h.endsWith('.localhost')) return true;
  if (/\.(local|internal|lan|home|intranet|corp|arpa)$/.test(h)) return true;
  if (!h.includes('.') && !isIpLiteral(h)) return true;  // 점 없는 내부 이름
  if (isIpLiteral(h)) return ipv4Private(h) || ipv6Private(h);
  return false;
}
async function resolvesPrivate(host: string): Promise<boolean> {
  if (isIpLiteral(host)) return false; // 이미 badHostName에서 봤다
  // deno-lint-ignore no-explicit-any
  const resolve = (Deno as any).resolveDns;
  if (typeof resolve !== 'function') return false;
  const ips: string[] = [];
  for (const type of ['A', 'AAAA']) {
    try { (await resolve(host, type)).forEach((ip: string) => ips.push(ip)); } catch (_e) { /* 그 형식 레코드 없음 */ }
  }
  return ips.some((ip) => ipv4Private(ip) || ipv6Private(ip));
}
async function checkUrl(raw: string): Promise<URL | null> {
  let u: URL;
  try { u = new URL(raw); } catch (_e) { return null; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
  if (u.username || u.password) return null;
  if (u.port && u.port !== '80' && u.port !== '443') return null;
  if (badHostName(u.hostname)) return null;
  if (await resolvesPrivate(u.hostname)) return null;
  return u;
}

/* ---------- HTML 읽기 ---------- */
async function readLimited(res: Response): Promise<Uint8Array> {
  const reader = res.body?.getReader();
  if (!reader) return new Uint8Array();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (total < MAX_BYTES) {
    const { done, value } = await reader.read();
    if (done || !value) break;
    chunks.push(value);
    total += value.length;
  }
  try { await reader.cancel(); } catch (_e) { /* 이미 끝남 */ }
  const out = new Uint8Array(Math.min(total, MAX_BYTES));
  let off = 0;
  for (const c of chunks) {
    const take = Math.min(c.length, out.length - off);
    out.set(c.subarray(0, take), off);
    off += take;
    if (off >= out.length) break;
  }
  return out;
}
function decodeHtml(bytes: Uint8Array, contentType: string): string {
  let charset = (/charset=([\w-]+)/i.exec(contentType) || [])[1] || '';
  if (!charset) {
    const head = new TextDecoder('latin1').decode(bytes.subarray(0, 4096));
    charset = (/<meta[^>]+charset=["']?([\w-]+)/i.exec(head) || [])[1] || 'utf-8';
  }
  try { return new TextDecoder(charset.toLowerCase()).decode(bytes); } catch (_e) { return new TextDecoder('utf-8').decode(bytes); }
}
function unescapeHtml(s: string): string {
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_m, h) => { const n = parseInt(h, 16); return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : ''; })
    .replace(/&#(\d+);/g, (_m, d) => { const n = Number(d); return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : ''; })
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');
}
function clean(s: string | undefined, max: number): string {
  if (!s) return '';
  const t = unescapeHtml(s).replace(/<[^>]*>/g, '').replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim();
  return t.length > max ? t.slice(0, max).trim() + '…' : t;
}
function metaOf(html: string): Record<string, string> {
  const out: Record<string, string> = {};
  const head = html.slice(0, 200000);
  const re = /<meta\b(?:[^>"']|"[^"]*"|'[^']*')*>/gi; // 따옴표 안의 '>'에서 끊기지 않게
  let m: RegExpExecArray | null;
  while ((m = re.exec(head))) {
    const tag = m[0];
    const key = (/\b(?:property|name|itemprop)\s*=\s*["']([^"']+)["']/i.exec(tag) || [])[1];
    const val = (/\bcontent\s*=\s*"([^"]*)"/i.exec(tag) || /\bcontent\s*=\s*'([^']*)'/i.exec(tag) || [])[1];
    if (key && val !== undefined && !(key.toLowerCase() in out)) out[key.toLowerCase()] = val;
  }
  const title = (/<title[^>]*>([\s\S]*?)<\/title>/i.exec(head) || [])[1];
  if (title) out['<title>'] = title;
  return out;
}
function absImage(src: string, base: URL): string {
  if (!src) return '';
  try {
    const u = new URL(unescapeHtml(src.trim()), base);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return '';
    if (badHostName(u.hostname)) return '';
    if (u.protocol === 'http:') u.protocol = 'https:'; // 앱은 https 페이지 — 섞인 콘텐츠 경고를 피한다
    const s = u.toString();
    return s.length > 1000 ? '' : s;
  } catch (_e) { return ''; }
}

async function preview(raw: string) {
  let url = await checkUrl(raw);
  if (!url) return { ok: false, error: 'blocked_url' };
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
    let res: Response;
    try {
      res = await fetch(url.toString(), {
        redirect: 'manual', signal: ctl.signal,
        headers: { 'User-Agent': UA, 'Accept': 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.5', 'Accept-Language': 'ko,en;q=0.8' },
      });
    } catch (_e) { clearTimeout(timer); return { ok: false, error: 'fetch_failed' }; }
    if (res.status >= 300 && res.status < 400) {
      clearTimeout(timer);
      const loc = res.headers.get('location');
      try { await res.body?.cancel(); } catch (_e) { /* 무시 */ }
      if (!loc) return { ok: false, error: 'bad_redirect' };
      const next = await checkUrl(new URL(loc, url).toString());
      if (!next) return { ok: false, error: 'blocked_redirect' };
      url = next;
      continue;
    }
    const type = res.headers.get('content-type') || '';
    if (!res.ok || !/text\/html|application\/xhtml/i.test(type)) {
      clearTimeout(timer);
      try { await res.body?.cancel(); } catch (_e) { /* 무시 */ }
      return { ok: false, error: res.ok ? 'not_html' : 'http_' + res.status };
    }
    let html = '';
    try { html = decodeHtml(await readLimited(res), type); } catch (_e) { clearTimeout(timer); return { ok: false, error: 'read_failed' }; }
    clearTimeout(timer);
    const m = metaOf(html);
    const title = clean(m['og:title'] || m['twitter:title'] || m['<title>'], 120);
    const desc = clean(m['og:description'] || m['twitter:description'] || m['description'], 200);
    const image = absImage(m['og:image'] || m['og:image:url'] || m['twitter:image'] || m['twitter:image:src'] || '', url);
    const site = clean(m['og:site_name'], 60) || url.hostname.replace(/^www\./, '');
    if (!title && !desc && !image) return { ok: false, error: 'no_meta', url: url.toString() };
    return { ok: true, url: url.toString(), title, desc, image, site };
  }
  return { ok: false, error: 'too_many_redirects' };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method === 'GET') return json({ ok: true, fn: 'link-preview', version: FN_VERSION });
  if (req.method !== 'POST') return json({ ok: false, error: 'method' }, 405);
  let body: { url?: unknown } = {};
  try { body = await req.json(); } catch (_e) { return json({ ok: false, error: 'bad_json' }, 400); }
  const raw = String(body.url || '').trim();
  if (!raw || raw.length > 2000) return json({ ok: false, error: 'bad_url' }, 400);
  try {
    return json(await preview(raw));
  } catch (_e) {
    return json({ ok: false, error: 'failed' });
  }
});
