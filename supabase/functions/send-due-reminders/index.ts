/* ==========================================================================
   도리 보드 — Supabase Edge Function: send-due-reminders
   '할 일'에 걸어 둔 예약 알림(remindAt)을 때가 되면 Web Push로 보냅니다.

   부르는 곳
     · Supabase pg_cron (1분마다) → net.http_post
     · 또는 GitHub Actions schedule / 직접 POST (점검·테스트)
   보드 데이터(couple_board)가 기준입니다. 앱이 알림 시각·받을 사람을 항목에 적어
   동기화해 두면, 앱이 꺼져 있어도 이 함수가 대신 보냅니다.
   이미 보낸 알림은 todo_reminder_log 로 걸러 같은 알림을 두 번 보내지 않습니다.
   완료(done)했거나 지운(deleted) 항목, 알림 시각을 지운 항목은 보내지 않습니다.

   필요한 시크릿
     · VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY / VAPID_SUBJECT  (notify-room 과 같은 값)
   SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY 는 런타임이 자동으로 넣어 줍니다.

   v1.8.54: 보드 전체를 받지 않는다
     예전에는 1분마다 모든 방의 보드 JSON(couple_board?select=room,data)을 통째로 받아
     여기서 알림 시각이 지난 할 일을 찾았다(하루 1,440번 × 보드 크기).
     이제 DB 함수 dory_due_reminders(schema.sql 12)가 보낼 차례인 할 일만 몇 줄 돌려준다.
     그 함수가 아직 없으면(SQL 미실행) 예전 방식으로 돌아가 알림이 끊기지 않는다.
     응답의 source 가 'sql'이면 새 방식, 'board'면 예전 방식이다.

   v1.9.0: 기념일 미리 알림
     dory_due_reminders 가 기념일 알림도 돌려준다(todo_id = 'ann:<기념일 id>:<며칠 전>').
     memo 칸의 '양력날짜|원래 날짜|매년|음력|윤달'로 알림 글을 만든다(annPush).
     예전 방식(보드 전체 읽기)에서는 기념일 알림을 보내지 않는다(SQL 12절이 필요).

   요청 (POST /functions/v1/send-due-reminders)
     { }                       정상 발송
     { "dry_run": true }       보내지 않고 무엇이 대상인지만 돌려준다
   ========================================================================== */

const FN_VERSION = 'v1.9.46'; // v1.9.46: 응답에 방 코드를 넣지 않음(공개 키로 부를 수 있는 함수라서)

const corsHeaders: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

/* 너무 늦은 알림은 보내지 않는다(오래 꺼 둔 폰이 켜질 때 밀린 알림이 쏟아지지 않게). */
const MAX_LATE_MS = 12 * 3600 * 1000;
const MAX_ITEMS_PER_RUN = 100;

const enc = new TextEncoder();

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8' },
  });
}

/* ---------- 시간 제한 (v1.8.10) ----------
   푸시 서비스나 DB가 응답하지 않으면 함수가 통째로 끝날 때까지 매달려
   그 회차의 알림을 놓친다. 모든 외부 요청에 시간을 건다. */
const FETCH_TIMEOUT_MS = 10000;

function fetchT(url: string, init: RequestInit = {}, ms = FETCH_TIMEOUT_MS): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => { try { ctrl.abort(); } catch (_) { /* 무시 */ } }, ms);
  return fetch(url, { ...init, signal: ctrl.signal }).finally(() => { clearTimeout(timer); });
}

/* ---------- 푸시 구독 주소 검사 (SSRF 차단, v1.8.10) ----------
   endpoint는 anon 키로도 고칠 수 있는 표에서 읽으므로, 내부 주소로 바꿔 두면
   이 함수가 그 주소로 요청을 보내는 통로가 된다. 실제 푸시 서비스 모양만 통과시킨다. */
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

  const keyInfo = concat(enc.encode('WebPush: info\0'), uaPublic, asPublic);
  const ikm = await hkdf(authSecret, ecdhSecret, keyInfo, 32);

  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12);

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

/* ---------- DB 도우미 ---------- */
type BoardItem = {
  id?: string; name?: string; memo?: string; done?: boolean; deleted?: boolean;
  remindAt?: string; remindTo?: string;
  owner?: string; doneBy?: Record<string, { d?: boolean; t?: number }>;
};
type Due = {
  room: string; todo_id: string; title: string; memo: string;
  remind_at: string; remind_ms: number; target_user: string;
};

/* v1.8.89: 담당 '둘 다' 할 일에서 알림 받을 사람. 받을 사람이 모두 끝냈으면 ''(보내지 않음). */
function bothTarget(raw: BoardItem): string {
  const rt = String(raw.remindTo || '모두').slice(0, 20) || '모두';
  if (raw.owner !== '둘 다') return rt;
  const by = (raw.doneBy && typeof raw.doneBy === 'object') ? raw.doneBy : {};
  const mDone = by['모고도리']?.d === true, dDone = by['도리']?.d === true;
  if (rt === '모두') return mDone && dDone ? '' : mDone ? '도리' : dDone ? '모고도리' : '모두';
  if ((rt === '모고도리' && mDone) || (rt === '도리' && dDone)) return '';
  return rt;
}

function serviceHeaders(extra?: Record<string, string>): Record<string, string> {
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
  return {
    apikey: key,
    Authorization: `Bearer ${key}`,
    'Content-Type': 'application/json',
    Accept: 'application/json',
    ...(extra || {}),
  };
}

/* ---------- 알림 문구 (v1.8.9) ----------
   제목: ⏰ {대상자}님, 할 일 시간이에요 / 모두면 ⏰ 같이 할 일 시간이에요
   본문: {제목} (+ 메모를 ' · '로 이어 붙임) */
function reminderTitle(target: string): string {
  const who = String(target || '').trim();
  if (!who || who === '모두') return '⏰ 같이 할 일 시간이에요';
  return `⏰ ${who}님, 할 일 시간이에요`;
}

function reminderBody(title: string, memo: string): string {
  return [String(title || '').trim(), String(memo || '').trim()]
    .filter((x) => !!x)
    .join(' · ')
    .slice(0, 200) || '할 일 알림';
}

/* ---------- 기념일 알림 글 (v1.9.0) ----------
   제목: 🎂 도리 생일이 일주일 남았어요 / 💕 내일은 처음 만난 날이에요 / 🎉 오늘은 결혼기념일이에요
   본문: 1월 5일 (화) · 음력 11.28 · 32번째 */
const WEEKDAY_KO = ['일', '월', '화', '수', '목', '금', '토'];
const BIRTHDAY_RE = /생일|생신|탄신|birthday/i;

/* 마지막 글자에 받침이 있나(한글·숫자). 영어 등은 받침 없음으로 본다. */
function hasBatchim(word: string): boolean {
  const w = String(word || '').trim();
  if (!w) return false;
  const ch = w.charAt(w.length - 1);
  const code = ch.charCodeAt(0);
  if (code >= 0xac00 && code <= 0xd7a3) return (code - 0xac00) % 28 !== 0;
  if (/[0-9]/.test(ch)) return '0136789'.indexOf(ch) >= 0; // 영·일·삼·육·칠·팔·구
  return false;
}

function isAnnEntry(todoId: string): boolean { return String(todoId || '').indexOf('ann:') === 0; }

function annPush(todoId: string, title: string, memo: string): { title: string; body: string; tag: string } {
  const parts = String(todoId || '').split(':');
  const annId = parts[1] || '';
  const days = Number(parts[2] || 0) || 0;
  const name = String(title || '').trim() || '기념일';
  const [occ, base, yearly, lunar, leap] = String(memo || '').split('|');
  const ic = days === 0 ? '🎉' : BIRTHDAY_RE.test(name) ? '🎂' : '💕';
  const ida = hasBatchim(name) ? '이에요' : '예요';
  const iga = hasBatchim(name) ? '이' : '가';
  let head: string;
  if (days === 0) head = `오늘은 ${name}${ida}`;
  else if (days === 1) head = `내일은 ${name}${ida}`;
  else if (days === 7) head = `${name}${iga} 일주일 남았어요`;
  else if (days === 30) head = `${name}${iga} 한 달 남았어요`;
  else head = `${name}${iga} ${days}일 남았어요`;
  const bits: string[] = [];
  const om = /^(\d{4})-(\d{2})-(\d{2})$/.exec(occ || '');
  const bm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(base || '');
  if (om) {
    const y = Number(om[1]), m = Number(om[2]), d = Number(om[3]);
    bits.push(`${m}월 ${d}일 (${WEEKDAY_KO[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]})`);
    if (lunar === '1' && bm) bits.push(`음력 ${leap === '1' ? '윤' : ''}${Number(bm[2])}.${Number(bm[3])}`);
    if (yearly === '1' && bm) {
      const by = Number(bm[1]);
      // 음력 날짜는 양력으로 늘 20~50일쯤 늦게 온다. 그래서 양력 달이 음력 달보다 앞이면
      // (음력 11·12월 → 이듬해 1·2월) 음력으로는 한 해 앞의 기념일이다(앱 core.annLine과 같은 '몇 번째').
      const ly = lunar === '1' && m < Number(bm[2]) ? y - 1 : y;
      const n = ly - by;
      // 앱과 같이: 음력은 날짜 칸의 해가 최근이면 '몇 번째'를 붙이지 않는다.
      if (n > 0 && !(lunar === '1' && by >= ly - 1)) bits.push(BIRTHDAY_RE.test(name) ? `${n}번째` : `${n}주년`);
    }
  }
  return {
    title: `${ic} ${head}`.slice(0, 80),
    body: bits.join(' · ') || name,
    tag: 'dory-ann-' + annId + '-' + days,
  };
}

function supaRest(path: string): string {
  const base = (Deno.env.get('SUPABASE_URL') || '').replace(/\/+$/, '');
  return `${base}/rest/v1/${path}`;
}

/* 부른 서버만 통과시키는 문지기: 시크릿이 있으면 헤더의 값을 본다.
   (시크릿이 없으면 그냥 통과 — schema.sql 20-b로 예약 작업에 헤더를 붙인 뒤 시크릿을 저장하세요)
   v1.9.46: 이 함수는 앱의 공개 키로도 부를 수 있으므로 응답에 방 코드(보드를 여는 열쇠)를 넣지 않는다. */
function cronAllowed(req: Request): boolean {
  const want = Deno.env.get('REMINDER_CRON_SECRET') || '';
  if (!want) return true;
  return (req.headers.get('x-cron-secret') || '') === want;
}

type Scan = { due: Due[]; rooms: number | null; items: number | null; skipped: number; source: 'sql' | 'board' };

/* v1.8.54: DB가 고른 '보낼 차례인 할 일'만 받는다. 함수가 없으면 null(예전 방식으로). */
async function collectDueSql(): Promise<Scan | null> {
  const res = await fetchT(supaRest('rpc/dory_due_reminders'), {
    method: 'POST',
    headers: serviceHeaders(),
    body: JSON.stringify({ p_limit: 500 }),
  });
  if (!res.ok) {
    let body: any = null;
    try { body = await res.json(); } catch (_) { body = null; }
    const msg = String((body && (body.message || body.hint)) || '').toLowerCase();
    if (res.status === 404 || body?.code === 'PGRST202' || msg.indexOf('could not find the function') >= 0) return null;
    throw new Error('due_read_failed:' + res.status);
  }
  const rows = (await res.json()) as Array<Record<string, unknown>>;
  const due: Due[] = [];
  let skipped = 0;
  const now = Date.now();
  for (const r of Array.isArray(rows) ? rows : []) {
    const ms = Date.parse(String(r?.remind_at || ''));
    if (!isFinite(ms)) continue;
    if (now - ms > MAX_LATE_MS) skipped++;
    due.push({
      room: String(r.room || ''),
      todo_id: String(r.todo_id || ''),
      title: String(r.title || '').slice(0, 80),
      memo: String(r.memo || '').slice(0, 120),
      remind_at: new Date(ms).toISOString(),
      remind_ms: ms,
      target_user: String(r.target_user || '모두').slice(0, 20),
    });
  }
  // 보드 수·알림 걸린 할 일 수는 이 방식에서는 세지 않는다(점검용 숫자일 뿐).
  return { due, rooms: null, items: null, skipped, source: 'sql' };
}

async function collectDue(): Promise<Scan> {
  const fast = await collectDueSql();
  if (fast) return fast;
  return collectDueFromBoards();
}

/* 예전 방식: 모든 방의 보드를 통째로 받아 찾는다(dory_due_reminders가 없을 때만). */
async function collectDueFromBoards(): Promise<Scan> {
  const res = await fetchT(supaRest('couple_board?select=room,data'), { headers: serviceHeaders() });
  if (!res.ok) throw new Error('board_read_failed:' + res.status);
  const rows = (await res.json()) as Array<{ room: string; data: any }>;

  const now = Date.now();
  const due: Due[] = [];
  let items = 0;
  let skipped = 0;

  for (const row of Array.isArray(rows) ? rows : []) {
    const room = String(row?.room || '');
    const list = Array.isArray(row?.data?.shopping) ? row.data.shopping : [];
    for (const raw of list as BoardItem[]) {
      if (!raw || typeof raw !== 'object') continue;
      if (raw.deleted || raw.done) continue;
      // v1.8.89: '둘 다' 할 일은 이미 끝낸 사람을 빼고 보낸다(SQL dory_due_reminders 와 같은 규칙).
      const target = bothTarget(raw);
      if (!target) continue;
      const at = String(raw.remindAt || '').trim();
      if (!at) continue;
      const ms = Date.parse(at);
      if (!isFinite(ms)) continue;
      items++;
      if (ms > now) continue;                    // 아직 이르다
      if (now - ms > MAX_LATE_MS) skipped++;     // 너무 늦었다(오래 꺼 둔 기기)
      due.push({
        room,
        todo_id: String(raw.id || ''),
        title: String(raw.name || '').slice(0, 80),
        memo: String(raw.memo || '').slice(0, 120),
        remind_at: new Date(ms).toISOString(),
        remind_ms: ms,
        // 알림 제목에 그대로 들어가므로 길이를 막아 둔다( payload가 커지지 않게).
        target_user: target,
      });
    }
  }
  return { due, rooms: Array.isArray(rows) ? rows.length : 0, items, skipped, source: 'board' };
}

async function sentLog(room: string, ids: string[]): Promise<Set<string>> {
  const out = new Set<string>();
  if (!ids.length) return out;
  const filter = ids.map((id) => `"${id.replace(/"/g, '')}"`).join(',');
  const url = supaRest(
    'todo_reminder_log?select=todo_id,remind_at&room=eq.' + encodeURIComponent(room) +
    '&todo_id=in.(' + filter + ')',
  );
  const res = await fetchT(url, { headers: serviceHeaders() });
  if (!res.ok) return out; // 표가 아직 없어도 발송은 계속(중복 방지는 다음 기회에)
  const rows = (await res.json()) as Array<{ todo_id: string; remind_at: string }>;
  for (const r of Array.isArray(rows) ? rows : []) {
    out.add(`${r.todo_id}|${new Date(r.remind_at).getTime()}`);
  }
  return out;
}

async function logSent(entry: Due, devices: number): Promise<boolean> {
  const res = await fetchT(supaRest('todo_reminder_log?on_conflict=room,todo_id,remind_at'), {
    method: 'POST',
    headers: serviceHeaders({ Prefer: 'resolution=ignore-duplicates,return=minimal' }),
    body: JSON.stringify([{
      room: entry.room,
      todo_id: entry.todo_id,
      remind_at: entry.remind_at,
      target_user: entry.target_user,
      devices,
      title: entry.title,
    }]),
  });
  return res.ok;
}

async function subsForRoom(room: string): Promise<Sub[]> {
  const res = await fetchT(
    supaRest('push_subscriptions?select=id,endpoint,p256dh,auth,user_name&room=eq.' + encodeURIComponent(room)),
    { headers: serviceHeaders() },
  );
  if (!res.ok) return [];
  const rows = (await res.json()) as Sub[];
  return Array.isArray(rows) ? rows : [];
}

async function dropStale(ids: string[]): Promise<number> {
  if (!ids.length) return 0;
  const res = await fetchT(supaRest('push_subscriptions?id=in.(' + ids.join(',') + ')'), {
    method: 'DELETE',
    headers: serviceHeaders({ Prefer: 'return=minimal' }),
  });
  return res.ok ? ids.length : 0;
}

/* ---------- 엔트리 ---------- */
Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  if (req.method === 'GET') {
    return json({
      ok: true,
      function: 'send-due-reminders',
      version: FN_VERSION,
      hasVapidPublic: !!Deno.env.get('VAPID_PUBLIC_KEY'),
      hasVapidPrivate: !!Deno.env.get('VAPID_PRIVATE_KEY'),
      has_cron_secret: !!Deno.env.get('REMINDER_CRON_SECRET'),
    });
  }
  if (req.method !== 'POST') return json({ ok: false, error: 'method_not_allowed' }, 405);
  if (!cronAllowed(req)) return json({ ok: false, error: 'forbidden' }, 403);

  let input: any = {};
  try {
    input = await req.json();
  } catch (_) { input = {}; }
  const dryRun = input?.dry_run === true;

  const supaUrl = Deno.env.get('SUPABASE_URL') || '';
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
  if (!supaUrl || !serviceKey) return json({ ok: false, error: 'server_misconfigured' }, 500);

  let scan: Scan;
  try {
    scan = await collectDue();
  } catch (e) {
    return json({ ok: false, error: 'scan_failed', detail: String(e).slice(0, 200) }, 500);
  }

  const now = Date.now();
  // 발송 대상: 아직 이르지 않은 것·너무 늦은 것은 제외(늦은 것은 기록만 하고 보내지 않는다)
  const candidates = scan.due.filter((d) => d.remind_ms <= now && now - d.remind_ms <= MAX_LATE_MS);
  const tooLate = scan.due.filter((d) => now - d.remind_ms > MAX_LATE_MS);
  const rooms = Array.from(new Set(candidates.map((d) => d.room)));

  const already = new Set<string>();
  for (const room of rooms) {
    const ids = Array.from(new Set(candidates.filter((d) => d.room === room).map((d) => d.todo_id)));
    const set = await sentLog(room, ids);
    set.forEach((k) => already.add(room + '|' + k));
  }

  const pending = candidates.filter((d) => !already.has(d.room + '|' + d.todo_id + '|' + d.remind_ms)).slice(0, MAX_ITEMS_PER_RUN);

  if (dryRun) {
    return json({
      ok: true,
      dry_run: true,
      source: scan.source,
      rooms: scan.rooms,
      todo_with_reminder: scan.items,
      due_total: candidates.length + tooLate.length,
      pending: pending.map((d) => ({
        todo_id: d.todo_id, remind_at: d.remind_at, target_user: d.target_user,
      })),
      already_sent: already.size,
      too_late: tooLate.length,
    });
  }

  const subsCache = new Map<string, Sub[]>();
  const results: any[] = [];
  const staleIds: string[] = [];

  for (const entry of pending) {
    if (!subsCache.has(entry.room)) subsCache.set(entry.room, await subsForRoom(entry.room));
    const all = subsCache.get(entry.room) || [];
    const target = entry.target_user && entry.target_user !== '모두' ? entry.target_user : '';
    const targets = all.filter((s) => s && s.endpoint && isPushEndpoint(s.endpoint) && (!target || s.user_name === target));

    // v1.9.0: 기념일 알림은 글·주소가 다르다
    const ann = isAnnEntry(entry.todo_id) ? annPush(entry.todo_id, entry.title, entry.memo) : null;
    const payload = JSON.stringify(ann ? {
      title: ann.title,
      body: ann.body,
      tag: ann.tag,
      url: './#tab=ann',
      icon: './icon-192.png',
    } : {
      title: reminderTitle(entry.target_user),
      body: reminderBody(entry.title, entry.memo),
      tag: 'dory-remind-' + entry.todo_id,
      url: './#tab=todo',
      icon: './icon-192.png',
    });

    const sent = await Promise.all(targets.map(async (sub) => {
      try {
        return await sendOne(sub, payload);
      } catch (e) {
        return { id: sub.id, status: 0, ok: false, error: String(e).slice(0, 200) };
      }
    }));
    for (const r of sent) if (r.status === 404 || r.status === 410) staleIds.push(r.id);

    const delivered = sent.filter((r) => r.ok).length;
    // 받을 기기가 없으면 기록을 남기지 않는다(나중에 알림을 켜면 그때 보낼 수 있게).
    if (targets.length > 0) await logSent(entry, delivered);

    results.push({
      todo_id: entry.todo_id, target_user: entry.target_user,
      devices: targets.length, sent: delivered, failed: sent.filter((r) => !r.ok).length,
    });
  }

  // 너무 늦은 알림은 다시 시도하지 않도록 '보냄'으로 기록만 한다.
  for (const entry of tooLate.slice(0, MAX_ITEMS_PER_RUN)) {
    await logSent(entry, 0);
  }

  const removed = await dropStale(staleIds);
  // 오래된 기록 정리(60일). 표가 없거나 권한이 없으면 조용히 넘어간다.
  try {
    const cutoff = new Date(Date.now() - 60 * 24 * 3600 * 1000).toISOString();
    await fetchT(supaRest('todo_reminder_log?remind_at=lt.' + encodeURIComponent(cutoff)), {
      method: 'DELETE',
      headers: serviceHeaders({ Prefer: 'return=minimal' }),
    });
  } catch (_) { /* 무시 */ }
  // 푸시 사진(push_photos)의 만료분도 이 회차에 함께 정리한다(v1.8.10).
  // 사진을 보낸 기기가 사라져 notify-room의 정리가 멈춰도 표가 무한정 커지지 않게,
  // 1분마다 도는 이 함수가 맡는다. 실패해도 알림 발송에는 영향이 없다.
  try {
    const nowIso = new Date().toISOString();
    await fetchT(supaRest('push_photos?expires_at=lt.' + encodeURIComponent(nowIso)), {
      method: 'DELETE',
      headers: serviceHeaders({ Prefer: 'return=minimal' }),
    });
  } catch (_) { /* 무시 */ }

  return json({
    ok: true,
    source: scan.source,
    rooms: scan.rooms,
    todo_with_reminder: scan.items,
    due: candidates.length + tooLate.length,
    pending: pending.length,
    already_sent: already.size,
    too_late: tooLate.length,
    delivered: results.reduce((n, r) => n + (r.sent || 0), 0),
    failed: results.reduce((n, r) => n + (r.failed || 0), 0),
    removed,
    results,
  });
});
