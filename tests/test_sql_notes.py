"""채팅 분리(schema.sql 13절) 로컬 PostgreSQL 점검.

실행: DORY_PG='-h <소켓 폴더> -p <포트> -U postgres' python3 tests/test_sql_notes.py
  · 빈 DB에 anon/authenticated/service_role 롤과 storage.buckets 표를 만든 뒤 schema.sql 전체를 넣는다.
  · DORY_PG가 없으면 건너뛴다(0으로 끝남).
"""
import json, os, pathlib, shlex, subprocess, sys, threading, time

ROOT = pathlib.Path(__file__).resolve().parent.parent
PG = os.environ.get('DORY_PG')
if not PG:
    print('DORY_PG 없음 — 건너뜀')
    sys.exit(0)
BASE = ['psql'] + shlex.split(PG)
DB = 'dory_notes_test'

def run(sql, db=DB, role=None, check=True):
    if role:
        sql = f'set role {role};\n' + sql
    p = subprocess.run(BASE + ['-d', db, '-v', 'ON_ERROR_STOP=1', '-qtAX', '-F', '\t'],
                       input=sql, capture_output=True, text=True)
    if check and p.returncode != 0:
        raise RuntimeError(p.stderr)
    return p.stdout.strip() if p.returncode == 0 else ('ERR:' + p.stderr.strip())

def one(sql, **kw):
    return run(sql, **kw).split('\n')[0]

results = []
def ok(cond, name):
    results.append((bool(cond), name))
    print(('ok   ' if cond else 'FAIL ') + name)

# --- 준비 ---
run(f'drop database if exists {DB};', db='postgres')
run(f'create database {DB};', db='postgres')
run("""do $$ begin
  if not exists (select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role nologin bypassrls; end if;
end $$;
create schema if not exists storage;
create table if not exists storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table if not exists storage.objects(id bigserial primary key, bucket_id text, name text, metadata jsonb);""")
run(ROOT.joinpath('schema.sql').read_text())
run(ROOT.joinpath('schema.sql').read_text())   # 두 번 실행해도 되는지
ok(True, '13절 포함 schema.sql을 두 번 넣어도 오류 없음')

NOW = int(time.time() * 1000)
def note(i, text='안녕', upd=None, **extra):
    n = {'id': f'n{i}', 'text': text, 'author': '도리', 'createdAt': NOW - 100000 + i, 'updatedAt': upd or (NOW - 100000 + i)}
    n.update(extra)
    return n
def J(v):
    return "'" + json.dumps(v, ensure_ascii=False).replace("'", "''") + "'::jsonb"

# --- 옮기기 ---
board = {'shopping': [], 'plans': [], 'anniversaries': [],
         'notes': [note(i) for i in range(1, 6)] + [{'id': 'old', 'text': '보관된', 'createdAt': NOW - 900000, 'updatedAt': NOW - 900000}],
         'notesArchive': {'before': NOW - 500000},
         'chatRead': {'도리': NOW - 5000, '모고도리': NOW - 7000}}
run(f"insert into couple_board(room, data) values ('r1', {J(board)});")
ok(run("select count(*) from dory_get_notes('r1', 0, 10)", role='anon') == '0', '옮기기 전: 채팅 표가 없으면 행 0개')
imp = one("select changed || ',' || head from dory_import_board_notes('r1')", role='anon')
ok(imp.startswith('5,'), f'옮기기: 보관 기준보다 새 채팅 5건만 들어감 ({imp})')
head1 = int(imp.split(',')[1])
ok(head1 == 7, f'옮기기: 읽음 시각 2명까지 head 7 ({head1})')
imp2 = one("select changed || ',' || head from dory_import_board_notes('r1')", role='anon')
ok(imp2 == f'0,{head1}', f'옮기기를 다시 불러도 바뀌는 것 없음 ({imp2})')
cr = json.loads(one("select chat_read from dory_get_notes('r1', 0, 1)"))
ok(cr == board['chatRead'], '옮기기: 읽음 시각도 옮겨짐')

# --- 받기 ---
rows = run("select id, seq, head from dory_get_notes('r1', 0, 300)", role='anon').split('\n')
ok(len(rows) == 5 and rows[0].startswith('n1\t') and rows[-1].startswith('n5\t'), '처음 받기: 최근 채팅을 오래된 순으로')
ok(run(f"select coalesce(id,'-') || ',' || head from dory_get_notes('r1', {head1}, 300)", role='anon') == f'-,{head1}', '바뀐 것 없으면 id 없는 한 행(head만)')
ok(run("select count(*) from dory_get_notes('r1', 0, 2)") == '2', '처음 받기 개수 제한')

# --- 올리기 ---
r = one(f"select id || ',' || seq || ',' || head from dory_put_notes('r1', {J([note(6, '새 채팅')])})", role='anon')
ok(r == f'n6,{head1+1},{head1+1}', f'새 채팅은 다음 번호 ({r})')
got = run(f"select id from dory_get_notes('r1', {head1}, 300)", role='anon')
ok(got == 'n6', '이후 변경만 받으면 새 채팅 한 건')
stamp = one("select chat_head from dory_get_stamps('r1')", role='anon')
ok(stamp == str(head1 + 1), '가벼운 확인에 채팅 head가 나옴')

h = head1 + 1
r = one(f"select seq || ',' || head || ',' || (data->>'text') from dory_put_notes('r1', {J([note(6, '옛 글', upd=NOW-999999)])})")
ok(r == f'{h},{h},새 채팅', f'더 오래된 판은 무시하고 서버 판을 돌려줌 ({r})')
r = one(f"select seq || ',' || (data->>'text') from dory_put_notes('r1', {J([note(6, '새 채팅')])})")
ok(r == f'{h},새 채팅', '같은 내용을 다시 올려도 번호가 안 바뀜')
r = one(f"select seq || ',' || (data->>'text') from dory_put_notes('r1', {J([note(6, '고친 글', upd=NOW+10)])})")
h += 1
ok(r == f'{h},고친 글', '더 늦게 고친 판이 이김')
r = one(f"select (data->>'deleted') from dory_put_notes('r1', {J([note(6, '', upd=NOW+10, deleted=True)])})")
h += 1
ok(r == 'true', '같은 시각이면 삭제가 이김')
r = one(f"select (data->>'deleted') from dory_put_notes('r1', {J([note(6, '되살림', upd=NOW+10)])})")
ok(r == 'true', '같은 시각의 삭제 안 된 판은 삭제를 되돌리지 못함')

# 반응: 사용자별 t로 합치기
run(f"select * from dory_put_notes('r1', {J([note(2, reactions={'도리': {'e': '❤️', 't': 100}})])})")
h += 1
r = one(f"select data->'reactions' from dory_put_notes('r1', {J([note(2, upd=NOW-100000+2, reactions={'모고도리': {'e': '😂', 't': 200}})])})")
h += 1
ok(json.loads(r) == {'도리': {'e': '❤️', 't': 100}, '모고도리': {'e': '😂', 't': 200}}, '두 사람 반응이 둘 다 남음')
r = one(f"select data->'reactions' from dory_put_notes('r1', {J([note(2, reactions={'도리': {'e': '', 't': 100}})])})")
h += 1
ok(json.loads(r)['도리'] == {'e': '', 't': 100}, '같은 시각이면 반응 취소가 이김')
r = one(f"select data->'reactions' from dory_put_notes('r1', {J([note(2, reactions={'도리': {'e': '👍', 't': 50}})])})")
ok(json.loads(r)['도리'] == {'e': '', 't': 100}, '더 오래된 반응은 취소를 되돌리지 못함')
r = one(f"select data->'reactions'->'도리' from dory_put_notes('r1', {J([note(3, reactions={'도리': '❤️'})])})")
h += 1
ok(json.loads(r) == {'e': '❤️', 't': 0}, '예전 문자열 반응도 {e,t}로')

# 거절
bad = [note(7, photos=[{'url': 'data:image/jpeg;base64,AAAA'}]), {'id': 'x', 'text': 'a'}, note(8, text='가' * 6000), {'text': 'id 없음', 'createdAt': 1, 'updatedAt': 1}]
r = run(f"select coalesce(seq::text,'null') from dory_put_notes('r1', {J(bad)})").split('\n')
ok(r == ['null'] * 4, f'사진 data URL·시각 없음·16KB 초과·id 없음은 받지 않음 ({r})')
ok(one("select chat_head from dory_get_stamps('r1')") == str(h), '거절만 있으면 head 그대로')
r = run(f"select 1 from dory_put_notes('r1', {J([note(i) for i in range(100, 202)])})", check=False)
ok(r.startswith('ERR:') and 'too many' in r, '한 번에 100건 넘게는 못 올림')

# 페이지 받기
before_h = h
run(f"select * from dory_put_notes('r1', {J([note(i) for i in range(10, 15)])})")
pg = run(f"select id, seq from dory_get_notes('r1', {before_h}, 2)").split('\n')
ok([x.split('\t')[0] for x in pg] == ['n10', 'n11'], '이후 변경이 많으면 번호 순으로 나눠 받음')
last = int(pg[-1].split('\t')[1])
pg2 = run(f"select id from dory_get_notes('r1', {last}, 300)").split('\n')
ok(pg2 == ['n12', 'n13', 'n14'], '마지막 번호로 다시 부르면 나머지')
h += 5

# 읽음
r = one("select head || ',' || (chat_read->>'도리') from dory_mark_read('r1', '도리', %d)" % (NOW + 1), role='anon')
h += 1
ok(r == f'{h},{NOW+1}', '읽음 시각이 앞으로 가면 head도 오름')
r = one("select head || ',' || (chat_read->>'도리') from dory_mark_read('r1', '도리', %d)" % (NOW - 1))
ok(r == f'{h},{NOW+1}', '읽음 시각은 뒤로 가지 않음')
r = one("select head from dory_mark_read('r1', '도리', %d)" % (NOW + 10 * 86400000))
ok(r == str(h), '너무 먼 미래 시각은 무시')
ok(run(f"select count(*) from dory_get_notes('r1', {h-1}, 300) where id is null") == '1', '읽음만 바뀌면 행 없이 head·읽음만 받음')

# 예전 채팅 더 보기(채팅 표 + 보관함)
run(f"insert into couple_board_notes_archive(room, id, created_at, data) values ('r1','a1',{NOW-800000},{J({'id':'a1','text':'보관','createdAt':NOW-800000,'updatedAt':NOW-800000})}), ('r1','n1',{NOW-100000+1},{J({'id':'n1','text':'중복'})});")
old = run(f"select data->>'id' from dory_get_notes_before('r1', {NOW-100000+4}, 10)", role='anon').split('\n')
ok(old == ['n3', 'n2', 'n1', 'a1'], f'예전 채팅: 표와 보관함을 최신순으로, 겹치면 표 쪽 ({old})')

# 권한
ok(run('select count(*) from couple_notes', role='anon', check=False).startswith('ERR:'), 'anon은 채팅 표를 직접 못 읽음')
ok(run('select count(*) from couple_chat', role='anon', check=False).startswith('ERR:'), 'anon은 채팅 상태 표를 직접 못 읽음')
ok(run(f"select 1 from dory_notes_apply('r1', '[]'::jsonb)", role='anon', check=False).startswith('ERR:'), 'anon은 내부 함수(600건 허용)를 못 부름')
ok(run("select 1 from dory_put_notes('', '[]'::jsonb)", role='anon', check=False).startswith('ERR:'), '빈 방 코드는 거절')
ok(run("select count(*) from dory_get_notes('r2', 5, 10)", role='anon') == '0', '다른 방 채팅은 안 보임')

# 동시에 쓰기: 먼저 번호를 받은 쪽이 커밋 전이면 다른 쪽은 기다렸다가 다음 번호
start = int(one("select chat_head from dory_get_stamps('r1')"))
holder = subprocess.Popen(BASE + ['-d', DB, '-qtAX'], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
holder.stdin.write(f"begin; select seq from dory_put_notes('r1', {J([note(300)])});\n"); holder.stdin.flush()
time.sleep(0.5)
other = {}
def put_other():
    other['v'] = one(f"select seq from dory_put_notes('r1', {J([note(301)])})")
t = threading.Thread(target=put_other); t.start()
time.sleep(0.8)
mid = run(f"select count(*) from dory_get_notes('r1', {start}, 300) where id is not null")
waited = t.is_alive()
out, _ = holder.communicate('commit;\n', timeout=10)
t.join(5)
a, b = int(out.strip().split('\n')[0]), int(other['v'])
ok(waited and mid == '0', '커밋 전 번호는 남에게 안 보이고, 다른 쓰기는 기다림')
ok(a == start + 1 and b == start + 2, f'번호가 커밋 순서대로 ({a}, {b})')

# 14절: 사진 저장 공간 합계
run("insert into storage.objects(bucket_id, name, metadata) values ('board-photos','a/1.webp','{\"size\": 300000}'), ('board-photos','a/1_t.webp','{\"size\": 30000}'), ('other','x','{\"size\": 999}'), ('board-photos','bad','{\"size\": \"x\"}');")
ok(one("select bytes || ',' || files from dory_photo_usage()", role='anon') == '330000,3', '사진 저장 공간: board-photos만, 깨진 크기는 0으로 합계')
ok(run('select count(*) from storage.objects', role='anon', check=False).startswith('ERR:'), 'anon은 사진 목록을 직접 못 봄')

# 15절: 관리자(방 목록·보기·삭제)
KEY = 'test-admin-key-0123456789'
ok(one(f"select ok from dory_admin_login('{KEY}')", role='anon') == 'f', '관리자: 문구를 정하기 전에는 늘 거절')
run(f"insert into dory_admin(id, key_hash) values (1, encode(sha256(convert_to('{KEY}', 'UTF8')), 'hex')) on conflict (id) do update set key_hash = excluded.key_hash, fails = 0, locked_until = null;")
ok(run('select count(*) from dory_admin', role='anon', check=False).startswith('ERR:'), '관리자: anon은 문구 표를 못 읽음')
ok(run(f"select 1 from dory_admin_auth('{KEY}')", role='anon', check=False).startswith('ERR:'), '관리자: 내부 확인 함수는 anon이 직접 못 부름')
ok(one(f"select ok from dory_admin_login('{KEY}')", role='anon') == 't', '관리자: 맞는 문구면 통과')
ok(run("select count(*) from dory_admin_rooms('wrong-key-xx')", role='anon') == '0', '관리자: 틀린 문구면 방 목록 없음')
rooms = run(f"select room, chats, devices from dory_admin_rooms('{KEY}')", role='anon').split('\n')
ok(any(r.startswith('r1\t') for r in rooms), f'관리자: 방 목록에 r1 ({rooms[:3]})')
r1 = [r for r in rooms if r.startswith('r1\t')][0].split('\t')
ok(int(r1[1]) > 5, f'관리자: r1 채팅 수 ({r1[1]})')
view = json.loads(one(f"select json_build_object('d', data, 'n', notes) from dory_admin_room('{KEY}', 'r1', 3)", role='anon'))
ok(len(view['n']) == 3 and 'notes' not in view['d'] and view['n'][0]['createdAt'] <= view['n'][-1]['createdAt'], '관리자: 방 보기 — 최근 채팅 3개(오래된 순), 보드에서 채팅 뺌')
ok(run(f"select count(*) from dory_admin_room('nope-key-xx', 'r1', 3)", role='anon') == '0', '관리자: 틀린 문구면 방 보기 없음')
run("insert into couple_board(room, data) values ('gone', '{\"notes\":[]}'::jsonb); insert into push_subscriptions(room, endpoint, p256dh, auth) values ('gone','https://e/1','k','a');")
run("select * from dory_put_notes('gone', " + J([note(1)]) + ")")
ok(one(f"select ok from dory_admin_delete_room('{KEY}', 'gone', 'other')", role='anon') == 'f', '관리자: 확인 코드가 다르면 안 지움')
d = one(f"select ok || '|' || deleted::text from dory_admin_delete_room('{KEY}', 'gone', 'gone')", role='anon')
ok(d.startswith('true|') and json.loads(d.split('|', 1)[1]) == {'board': 1, 'chat': 1, 'notes': 1, 'archive': 0, 'push': 1, 'reminders': 0, 'push_photos': 0}, f'관리자: 방 지우기 — 보드·채팅·구독 삭제 ({d})')
ok(run("select (select count(*) from couple_board where room='gone') + (select count(*) from couple_notes where room='gone') + (select count(*) from push_subscriptions where room='gone')") == '0', '관리자: 지운 방 흔적 없음')
ok(run("select count(*) from couple_board where room='r1'") == '1', '관리자: 다른 방은 그대로')
for _ in range(10):
    run("select ok from dory_admin_login('bad-key-bad-key')", role='anon')
ok(one(f"select ok || ',' || locked from dory_admin_login('{KEY}')", role='anon') == 'false,true', '관리자: 10번 틀리면 맞는 문구도 15분 잠금')
run("update dory_admin set locked_until = now() - interval '1 second'")
ok(one(f"select ok from dory_admin_login('{KEY}')", role='anon') == 't', '관리자: 잠금이 풀리면 다시 통과')

# --- v1.8.82: 허용한 방만 쓰기(16절) ---
ok(run("select count(*) from dory_allowed_rooms", role='anon', check=False).startswith('ERR:'), '허용 목록: anon은 표를 직접 못 읽음')
ok(run("select dory_room_allowed('x')", role='anon', check=False).startswith('ERR:'), '허용 목록: 확인 함수는 anon이 직접 못 부름(서버 함수용)')
ok(one("select ok from dory_admin_allowed('wrong-key-xx')", role='anon') == 'f', '허용 목록: 틀린 문구면 거절')
ok(one(f"select rooms::text from dory_admin_allowed('{KEY}')", role='anon') == '[]', '허용 목록: 처음엔 비어 있음')
ok(not run("select * from dory_upsert_board('stranger', '{}'::jsonb, 'x')", role='anon', check=False).startswith('ERR:'), '목록이 비어 있으면 아무 방이나 저장됨(지금과 같음)')
ok(one("select ok from dory_admin_allow_room('wrong-key-xx', 'r1', true)", role='anon') == 'f', '허용: 틀린 문구면 못 바꿈')
ok(one(f"select rooms::text from dory_admin_allow_room('{KEY}', 'r1', true)", role='anon') == '["r1"]', '허용: r1만 허용')
ok(not run("select * from dory_upsert_board('r1', '{\"a\":1}'::jsonb, 'x')", role='anon', check=False).startswith('ERR:'), '허용한 방은 그대로 저장됨')
ok(not run("select * from dory_put_notes('r1', " + J([note(77)]) + ")", role='anon', check=False).startswith('ERR:'), '허용한 방은 채팅도 저장됨')
e = run("select * from dory_upsert_board('stranger', '{\"b\":1}'::jsonb, 'x')", role='anon', check=False)
ok(e.startswith('ERR:') and 'dory: blocked room' in e, '허용 안 된 기존 방: 보드 저장 거절')
ok(run("select * from dory_upsert_board('newbie', '{}'::jsonb, 'x')", role='anon', check=False).startswith('ERR:'), '허용 안 된 새 방: 방을 만들 수 없음')
ok(run("select * from dory_put_notes('newbie', " + J([note(1)]) + ")", role='anon', check=False).startswith('ERR:'), '허용 안 된 방: 채팅 저장 거절')
ok(run("select * from dory_import_board_notes('newbie')", role='anon', check=False).startswith('ERR:'), '허용 안 된 방: 채팅 표 만들기 거절')
ok(run("select dory_upsert_push_sub('newbie', '도리', 'https://push/n', 'k', 'a')", role='anon', check=False).startswith('ERR:'), '허용 안 된 방: 알림 구독 거절')
ok(run("insert into push_photos(token, room, data_base64) values ('t1', 'newbie', 'AA')", check=False).startswith('ERR:'), '허용 안 된 방: 사진 알림 거절')
ok(run("select count(*) from couple_board where room='newbie'") == '0', '허용 안 된 새 방은 서버에 아무것도 남지 않음')
ok(run("select json_agg(t) from dory_get_board('stranger') t", role='anon') != '', '읽기는 막지 않음')
ok(one(f"select ok from dory_admin_delete_room('{KEY}', 'stranger', 'stranger')", role='anon') == 't', '허용 안 된 방도 관리자는 지울 수 있음')
ok(run("select dory_room_allowed('r1')::text || dory_room_allowed('zzz')::text", role='service_role') == 'truefalse', 'upload-photo가 부르는 확인 함수(service_role)')
ok(one(f"select rooms::text from dory_admin_allow_room('{KEY}', 'r1', false)", role='anon') == '[]', '허용 해제: 목록이 비면')
ok(not run("select * from dory_upsert_board('newbie', '{}'::jsonb, 'x')", role='anon', check=False).startswith('ERR:'), '다시 모든 방이 열림')
run("delete from couple_board where room='newbie'")

# 서버 합치기 = 앱 합치기(core.js mergeBoards) — 무작위 비교
try:
    import quickjs, random
    ctx = quickjs.Context()
    ctx.eval(ROOT.joinpath('core.js').read_text())
    rnd = random.Random(7)
    USERS = ['도리', '모고도리']
    def rnote(v):
        n = {'id': 'm', 'author': '도리', 'text': rnd.choice(['가', '나', '다']), 'createdAt': NOW, 'updatedAt': NOW + rnd.choice([1, 2, 3])}
        if rnd.random() < 0.3: n['deleted'] = True; n['text'] = ''
        rx = {}
        for u in USERS:
            if rnd.random() < 0.6: rx[u] = {'e': rnd.choice(['', '❤️', '😂']), 't': rnd.choice([0, 10, 20])}
        if rx: n['reactions'] = rx
        return n
    pairs, bad = [], 0
    for _ in range(300):
        a, b = rnote(0), rnote(1)
        pairs.append((a, b))
    sql = 'select ' + ', '.join(f"dory_note_merge({J(a)}, {J(b)})::text" for a, b in pairs) + ';'
    sres = run(sql).split('\t')
    compared = 0
    for (a, b), sj in zip(pairs, sres):
        same_t = a['updatedAt'] == b['updatedAt'] and bool(a.get('deleted')) == bool(b.get('deleted'))
        js = json.loads(ctx.eval('JSON.stringify(CoupleBoardCore.mergeBoards(CoupleBoardCore.normalizeBoard({notes:[%s]}), CoupleBoardCore.normalizeBoard({notes:[%s]}), %d).notes[0] || null)'
                                 % (json.dumps(a, ensure_ascii=False), json.dumps(b, ensure_ascii=False), NOW)))
        sv = json.loads(sj)
        if js is None: continue
        def rxn(m):
            return {u: v for u, v in (m or {}).items() if not (v.get('e', '') == '' and not v.get('t'))}
        if rxn(js.get('reactions')) != rxn(sv.get('reactions')):
            bad += 1
            continue
        if same_t: continue   # 시각·삭제가 같으면 이긴 쪽은 서버가 정한다(앱은 서버 판을 따름)
        compared += 1
        if bool(js.get('deleted')) != bool(sv.get('deleted')) or (js.get('text') or '') != (sv.get('text') or '') or js.get('updatedAt') != sv.get('updatedAt'):
            bad += 1
    ok(bad == 0 and compared > 100, f'무작위 300쌍: 서버 합치기가 앱 합치기와 같음(본문 {compared}쌍 비교, 반응 전부, 다른 것 {bad})')
except ImportError:
    print('quickjs 없음 — 합치기 비교 건너뜀')

# --- v1.8.89: 담당 '둘 다' 할 일의 예약 알림은 이미 끝낸 사람을 빼고 보낸다 ---
_past = '2026-01-01T00:00:00.000Z'
def _todo(i, **kw):
    t = {'id': i, 'name': '비타민 ' + i, 'remindAt': _past, 'createdAt': NOW, 'updatedAt': NOW}
    t.update(kw)
    return t
due_board = {'shopping': [
    _todo('b1', owner='둘 다', remindTo='모두', doneBy={'모고도리': {'d': True, 't': NOW}}),
    _todo('b2', owner='둘 다', remindTo='도리', doneBy={'도리': {'d': True, 't': NOW}}),
    _todo('b3', owner='둘 다', remindTo='모두'),
    _todo('b4', owner='아무나', remindTo='모두'),
    _todo('b5', owner='둘 다', remindTo='모두', done=True, doneBy={'모고도리': {'d': True, 't': NOW}, '도리': {'d': True, 't': NOW}}),
    _todo('b6', owner='둘 다', remindTo='모두', doneBy={'도리': {'d': False, 't': NOW}, '모고도리': {'d': True, 't': NOW}}),
    _todo('b7', owner='둘 다', remindTo='모고도리', doneBy={'도리': {'d': True, 't': NOW}}),
], 'plans': [], 'anniversaries': [], 'notes': []}
run(f"insert into couple_board(room, data) values ('due-room', {J(due_board)}) on conflict (room) do update set data = excluded.data;")
due = run("select todo_id || '=' || target_user from dory_due_reminders('2026-01-01T01:00:00Z'::timestamptz, 100) where room = 'due-room' order by todo_id;").split('\n')
ok(due == ['b1=도리', 'b3=모두', 'b4=모두', 'b6=도리', 'b7=모고도리'], "v1.8.89 '둘 다' 알림: 끝낸 사람 빼고 남은 사람에게만 " + ','.join(due))
# v1.9.46: 할 일 알림도 지난 12시간 안만(오래 지난 것은 기록이 지워져도 다시 안 잡힘)
ok(run("select count(*) from dory_due_reminders('2026-01-01T11:59:00Z'::timestamptz, 100) where room = 'due-room';") == '5', 'v1.9.46 할 일 알림: 12시간 안이면 나옴')
ok(run("select count(*) from dory_due_reminders('2026-01-01T12:01:00Z'::timestamptz, 100) where room = 'due-room';") == '0', 'v1.9.46 할 일 알림: 12시간 지나면 안 나옴')
ok(run("select count(*) from dory_due_reminders(now(), 100) where room = 'due-room';") == '0', 'v1.9.46 할 일 알림: 한참 지난 알림은 기록 없이도 안 나옴(매분 반복 없음)')

# --- v1.9.0: 기념일 미리 알림(annDates·remind로 알림 시각을 만든다, 지난 12시간 안만) ---
def _ann(i, **kw):
    a = {'id': i, 'title': '기념일 ' + i, 'date': '2020-01-05', 'yearly': True, 'annDates': ['2027-01-05', '2028-01-05'], 'createdAt': NOW, 'updatedAt': NOW}
    a.update(kw)
    return a
ann_board = {'shopping': [], 'plans': [], 'notes': [], 'anniversaries': [
    _ann('a1'),                                                     # 기본값: 7·1·0일 전 9시, 모두
    _ann('a2', remind={'days': [1], 'hour': 9, 'to': '도리'}),       # 도리만
    _ann('a3', remind={'days': [], 'hour': 9, 'to': '모두'}),        # 끔
    _ann('a4', deleted=True),                                       # 지움
    {k: v for k, v in _ann('a5').items() if k != 'annDates'},       # 날짜 목록 없음(예전 앱)
    _ann('a6', remind={'days': [1], 'hour': 20, 'to': '모두'}),      # 저녁 8시 → 아직
    _ann('a7', annDates=['bad', '2027-01-05'], remind={'days': ['1', 99], 'hour': 'x', 'to': '누구'}),
    _ann('a8', date='1995-11-28', lunar=True, leap=True),
]}
run(f"insert into couple_board(room, data) values ('ann-room', {J(ann_board)}) on conflict (room) do update set data = excluded.data;")
AT = "'2027-01-04 09:30+09'::timestamptz"
due = run(f"select todo_id || '=' || target_user from dory_due_reminders({AT}, 100) where room = 'ann-room' order by todo_id;").split('\n')
ok(due == ['ann:a1:1=모두', 'ann:a2:1=도리', 'ann:a7:1=모두', 'ann:a8:1=모두'], 'v1.9.0 기념일 알림: 하루 전 9시(기본·도리만·깨진 값 걸러냄), 끔·지움·목록 없음·저녁 제외 ' + ','.join(due))
ts = run(f"select to_char(remind_at at time zone 'Asia/Seoul', 'YYYY-MM-DD HH24:MI') from dory_due_reminders({AT}, 100) where todo_id = 'ann:a1:1';")
ok(ts == '2027-01-04 09:00', f'v1.9.0 기념일 알림: 한국 시각 오전 9시 ({ts})')
memo = run(f"select memo from dory_due_reminders({AT}, 100) where todo_id = 'ann:a8:1';")
ok(memo == '2027-01-05|1995-11-28|1|1|1', f'v1.9.0 기념일 알림: 알림 글 재료 ({memo})')
late = run("select count(*) from dory_due_reminders('2027-01-04 22:00+09'::timestamptz, 100) where room = 'ann-room' and todo_id like 'ann:a1:%';")
ok(late == '0', 'v1.9.0 기념일 알림: 12시간 지난 알림은 안 나옴')
old = run("select count(*) from dory_due_reminders('2027-01-06 00:00+09'::timestamptz, 100) where room = 'ann-room' and todo_id = 'ann:a1:7';")
ok(old == '0', 'v1.9.0 기념일 알림: 지난 7일 전 알림이 다시 나오지 않음')
d0 = run("select count(*) from dory_due_reminders('2027-01-05 09:01+09'::timestamptz, 100) where room = 'ann-room' and todo_id = 'ann:a1:0';")
ok(d0 == '1', 'v1.9.0 기념일 알림: 당일 9시')
run(f"insert into todo_reminder_log(room, todo_id, remind_at) select room, todo_id, remind_at from dory_due_reminders({AT}, 100) where todo_id = 'ann:a1:1';")
ok(run(f"select count(*) from dory_due_reminders({AT}, 100) where todo_id = 'ann:a1:1';") == '0', 'v1.9.0 기념일 알림: 보낸 기록이 있으면 다시 안 나옴')
ok(run(f"select count(*) from dory_due_reminders({AT}, 1)") == '1', 'v1.9.0 기념일 알림: 개수 제한(pg_cron 확인용)')

# --- v1.9.1: 오늘의 질문 답(내가 답하기 전엔 상대 답 가림, 바뀐 것만 받기, 하트) ---
run("delete from couple_answers where room in ('qa-room','qa-other');")
r1 = run("select user_name || '=' || coalesce(answer, '∅') from dory_answer_save('qa-room', '2026-12-05', '도리', 'q0', '  키가 커서 놀랐어 ');", role='anon')
ok(r1 == '도리=키가 커서 놀랐어', f'v1.9.1 답: 저장하면 그날 행을 돌려줌(앞뒤 공백 정리) ({r1})')
m = run("select user_name || '=' || coalesce(answer, '∅') || '=' || answered from dory_answers_since('qa-room', '모고도리', null);", role='anon')
ok(m == '도리=∅=true', f'v1.9.1 답: 내가 안 썼으면 상대 답은 가림(답했다는 표시만) ({m})')
mine = run("select coalesce(answer, '∅') from dory_answers_since('qa-room', '도리', null);", role='anon')
ok(mine == '키가 커서 놀랐어', 'v1.9.1 답: 내 답은 그대로 보임')
r2 = run("select string_agg(user_name || '=' || coalesce(answer, '∅'), ',' order by user_name) from dory_answer_save('qa-room', '2026-12-05', '모고도리', 'q0', '말 걸까 고민했어');", role='anon')
ok(r2 == '도리=키가 커서 놀랐어,모고도리=말 걸까 고민했어', f'v1.9.1 답: 내가 답하면 그날 두 답을 바로 받음 ({r2})')
m2 = run("select count(*) from dory_answers_since('qa-room', '모고도리', null) where answer is null;", role='anon')
ok(m2 == '0', 'v1.9.1 답: 둘 다 답하면 가린 답 없음')
stamp = run("select max(updated_at) from couple_answers where room = 'qa-room';")
ok(run(f"select count(*) from dory_answers_since('qa-room', '도리', '{stamp}');", role='anon') == '0', 'v1.9.1 답: 그 뒤로 바뀐 게 없으면 0행')
h = run("select string_agg(user_name || '=' || heart, ',' order by user_name) from dory_answer_heart('qa-room', '2026-12-05', '모고도리', true);", role='anon')
ok(h == '도리=true,모고도리=false', f'v1.9.1 하트: 상대 답에만 ({h})')
ok(run(f"select user_name from dory_answers_since('qa-room', '도리', '{stamp}');", role='anon') == '도리', 'v1.9.1 하트: 하트도 바뀐 행으로 받음')
run("select dory_answer_save('qa-room', '2026-12-06', '도리', 'q25', '혼자 답함');", role='anon')
ok(run("select count(*) from dory_answer_heart('qa-room', '2026-12-06', '모고도리', true);", role='anon') == '0', 'v1.9.1 하트: 내가 안 답한 날은 못 누름')
ok(run("select heart from couple_answers where room = 'qa-room' and day = '2026-12-06';") == 'f', 'v1.9.1 하트: 안 바뀜')
for bad, why in [("'qa-room', '2026-12-05', '누구', 'q0', 'x'", '사람'), ("'qa-room', '2026-12-05', '도리', 'q0', '   '", '빈 답'),
                 ("'', '2026-12-05', '도리', 'q0', 'x'", '빈 방'), ("'qa-room', '2099-01-01', '도리', 'q0', 'x'", '먼 미래 날짜'),
                 ("'qa-room', '2026-12-05', '도리', 'q0', repeat('가', 501)", '500자 넘음')]:
    ok(run(f"select dory_answer_save({bad});", role='anon', check=False).startswith('ERR:'), f'v1.9.1 답: 거절 — {why}')
ok(run("select count(*) from dory_answers_since('qa-other', '도리', null);", role='anon') == '0', 'v1.9.1 답: 다른 방 답은 안 보임')
ok(run("select count(*) from couple_answers", role='anon', check=False).startswith('ERR:'), 'v1.9.1 답: 앱(anon)은 표를 직접 못 읽음')
run(f"insert into couple_board(room, data) values ('qa-room', '{{}}'::jsonb) on conflict (room) do nothing;")
run("delete from couple_board where room = 'qa-room';")
ok(run("select count(*) from couple_answers where room = 'qa-room';") == '0', 'v1.9.1 답: 방을 지우면 답도 지움')

# --- v1.9.4: 미니게임 점수(그날 최고 점수만, 바뀐 것만 받기) ---
TD = "(now() at time zone 'Asia/Seoul')::date"
run("delete from couple_scores where room in ('gm-room','gm-other');")
g1 = run(f"select user_name || '=' || score from dory_score_save('gm-room', {TD}, '도리', 'jump', 12);", role='anon')
ok(g1 == '도리=12', f'v1.9.4 점수: 저장하면 그 게임 행을 돌려줌 ({g1})')
g2 = run(f"select string_agg(user_name || '=' || score, ',' order by user_name) from dory_score_save('gm-room', {TD}, '모고도리', 'jump', 30);", role='anon')
ok(g2 == '도리=12,모고도리=30', f'v1.9.4 점수: 그날 그 게임 두 사람 점수를 같이 받음 ({g2})')
stamp = run("select max(updated_at) from couple_scores where room = 'gm-room';")
g3 = run(f"select score from dory_score_save('gm-room', {TD}, '모고도리', 'jump', 20) where user_name = '모고도리';", role='anon')
ok(g3 == '30', f'v1.9.4 점수: 낮은 점수는 덮지 않음 ({g3})')
ok(run(f"select count(*) from dory_scores_since('gm-room', '{stamp}');", role='anon') == '0', 'v1.9.4 점수: 낮은 점수는 바뀐 행이 아님')
run(f"select dory_score_save('gm-room', {TD}, '모고도리', 'jump', 31);", role='anon')
ok(run(f"select user_name || '=' || score from dory_scores_since('gm-room', '{stamp}');", role='anon') == '모고도리=31', 'v1.9.4 점수: 높은 점수는 바뀐 행으로 받음')
run(f"select dory_score_save('gm-room', {TD}, '도리', 'stack', 5);", role='anon')
ok(run("select count(*) from dory_scores_since('gm-room', null);", role='anon') == '3', 'v1.9.4 점수: 게임마다 따로')
ok(run(f"select count(*) from dory_score_save('gm-room', {TD} - 1, '도리', 'tap', 3);", role='anon') == '1', 'v1.9.4 점수: 어제(자정 무렵)는 받음')
for bad, why in [(f"'gm-room', {TD}, '누구', 'jump', 1", '사람'), (f"'gm-room', {TD}, '도리', 'Jump!', 1", '게임 이름'),
                 (f"'gm-room', {TD}, '도리', 'jump', -1", '음수'), (f"'gm-room', {TD}, '도리', 'jump', 1000001", '너무 큰 점수'),
                 (f"'gm-room', {TD} - 2, '도리', 'jump', 1", '지난 날'), (f"'gm-room', {TD} + 2, '도리', 'jump', 1", '먼 미래'),
                 (f"'', {TD}, '도리', 'jump', 1", '빈 방')]:
    ok(run(f"select dory_score_save({bad});", role='anon', check=False).startswith('ERR:'), f'v1.9.4 점수: 거절 — {why}')
ok(run("select count(*) from dory_scores_since('gm-other', null);", role='anon') == '0', 'v1.9.4 점수: 다른 방 점수는 안 보임')
ok(run("select count(*) from couple_scores", role='anon', check=False).startswith('ERR:'), 'v1.9.4 점수: 앱(anon)은 표를 직접 못 읽음')
run("insert into couple_board(room, data) values ('gm-room', '{}'::jsonb) on conflict (room) do nothing;")
run("delete from couple_board where room = 'gm-room';")
ok(run("select count(*) from couple_scores where room = 'gm-room';") == '0', 'v1.9.4 점수: 방을 지우면 점수도 지움')

# --- v1.8.93: 사람별 알림 등록 상태(기기 수·마지막 확인). 주소·키는 돌려주지 않는다 ---
run("delete from push_subscriptions where room in ('ps-room','ps-other');")
run("select dory_upsert_push_sub('ps-room','모고도리','https://push.example/a','k1','a1');", role='anon')
run("select dory_upsert_push_sub('ps-room','모고도리','https://push.example/b','k2','a2');", role='anon')
run("select dory_upsert_push_sub('ps-other','도리','https://push.example/c','k3','a3');", role='anon')
run("update push_subscriptions set updated_at = '2026-11-01T00:00:00Z' where endpoint = 'https://push.example/a';")
st = run("select user_name || '=' || devices || '@' || to_char(last_at at time zone 'UTC','MM-DD') from dory_push_status('ps-room');", role='anon')
ok(st.startswith('모고도리=2@') and '도리' not in st.replace('모고도리', ''), f'v1.8.93 알림 상태: 이 방 사람별 기기 수, 다른 방 제외 ({st})')
ok(run("select count(*) from dory_push_status('')", role='anon') == '0', 'v1.8.93 알림 상태: 빈 방 코드면 행 없음')
ok('endpoint' not in run("select row_to_json(x)::text from dory_push_status('ps-room') x", role='anon'), 'v1.8.93 알림 상태: 주소·키는 안 돌려줌')

# --- v1.9.46: 보드 크기 제한(2MB) · 허용한 방 확인을 답·점수 표에도 ---
_big = "jsonb_build_object('shopping', '[]'::jsonb, 'pad', repeat('x', 2200000))"
r = run(f"select dory_upsert_board('size-room', {_big}, '도리');", role='anon', check=False)
ok(r.startswith('ERR') and 'board too big' in r, 'v1.9.46 보드 크기: 2MB 넘는 새 보드는 거절')
ok(run("select dory_upsert_board('size-room', jsonb_build_object('pad', repeat('x', 1000)), '도리') is not null;", role='anon') == 't', 'v1.9.46 보드 크기: 보통 보드는 저장됨')
run(f"alter table couple_board disable trigger trg_dory_board_size; update couple_board set data = {_big} where room = 'size-room'; alter table couple_board enable trigger trg_dory_board_size;")
r = run("select count(*) from dory_upsert_board('size-room', jsonb_build_object('shopping', '[]'::jsonb, 'pad', repeat('x', 2100000)), '도리');", role='anon', check=False)
ok(r == '1', f'v1.9.46 보드 크기: 이미 큰 방도 줄이는 저장은 됨({r[:80]})')
r = run("select count(*) from dory_upsert_board('size-room', jsonb_build_object('shopping', '[]'::jsonb, 'pad', repeat('x', 2300000)), '도리');", role='anon', check=False)
ok(r.startswith('ERR') and 'board too big' in r, 'v1.9.46 보드 크기: 이미 큰 방도 더 키우는 저장은 거절')
ok(run("select count(*) from pg_trigger where tgname = 'trg_dory_room_guard' and tgrelid in ('public.couple_answers'::regclass, 'public.couple_scores'::regclass);") == '2', 'v1.9.46 허용한 방 확인: 답·점수 표에도 걸림')

# --- v1.9.48: 지운 채팅은 상대가 늦게 반응해도 되살아나지 않음 · 할 일 알림 조회는 JIT 끔 ---
_n = '{"id":"d1","author":"도리","text":"지울 말","createdAt":100,"updatedAt":%d%s}'
_a, _b = _n % (200, ',"deleted":true'), _n % (300, ',"reactions":{"도리":{"e":"❤️","t":300}}')
for x, y, why in ((_a, _b, '지움 → 늦은 반응'), (_b, _a, '반응 → 먼저 지운 것')):
    r = run(f"select (m->>'deleted') || '/' || (m->>'updatedAt') from dory_note_merge('{x}'::jsonb, '{y}'::jsonb) m;")
    ok(r == 'true/300', f'v1.9.48 채팅 합치기: {why} — 지운 채로, 시각은 늦은 값 ({r})')
ok(run("select 'jit=off' = any(proconfig) from pg_proc where oid = 'public.dory_due_reminders(timestamptz,int)'::regprocedure;") == 't', 'v1.9.48 할 일 알림 조회: jit off')

fails = [n for c, n in results if not c]
print(f'\n{len(results)} checks, {len(fails)} failure(s)')
sys.exit(1 if fails else 0)
