-- ============================================================
--  우리 보드 (couple-board) · Supabase 스키마 v1.8.48
--
--  사용법
--   1) https://supabase.com 에서 무료 프로젝트를 만든다 (2분)
--   2) 왼쪽 메뉴 SQL Editor → New query
--   3) 이 파일 내용을 통째로 붙여넣고 [Run] (1분)
--   4) Project Settings → API 에서 Project URL 과 anon public 키를 복사해
--      앱의 ⚙️ 설정 → 실시간 동기화에 붙여넣는다 (두 분 폰에 같은 값)
--
--  구조: 방(room) 하나 = 보드 한 벌(JSON). 앱이 5초마다 이 표를 읽고,
--  바뀐 항목이 있으면 항목 단위로 합쳐서 다시 저장합니다.
-- ============================================================

-- 1) 보드 표 -------------------------------------------------
create table if not exists public.couple_board (
  room       text        primary key,
  data       jsonb       not null default '{"shopping":[],"plans":[],"anniversaries":[],"notes":[]}'::jsonb,
  updated_at timestamptz not null default now(),
  updated_by text
);

comment on table  public.couple_board            is '우리 보드: 방(room) 하나에 보드 JSON 한 벌';
comment on column public.couple_board.data       is '{"shopping":[],"plans":[],"anniversaries":[],"notes":[]}';
comment on column public.couple_board.updated_by is '마지막으로 저장한 사람(모고도리/도리)';

-- 2) 수정 시각 자동 갱신 -------------------------------------
create or replace function public.couple_board_touch()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_couple_board_touch on public.couple_board;
create trigger trg_couple_board_touch
  before insert or update on public.couple_board
  for each row execute function public.couple_board_touch();

-- 3) RLS (행 수준 보안) --------------------------------------
--  앱은 로그인 없이 anon 키로 접근합니다. v1.8.14부터는 anon이 이 표를
--  직접 읽거나 쓰지 못하고, 아래 9)의 함수(RPC) dory_*만 부를 수 있습니다.
--  (표를 직접 열어 두면 anon 키와 방 코드를 아는 누구나 보드를 읽고 덮을 수 있었습니다)
alter table public.couple_board enable row level security;

-- v1.8.14: anon·authenticated용 직접 접근 정책은 만들지 않습니다(= 모두 막힘).
-- 예전 버전을 먼저 실행해 정책이 남아 있다면 지웁니다.
drop policy if exists couple_board_read   on public.couple_board;
drop policy if exists couple_board_insert on public.couple_board;
drop policy if exists couple_board_update on public.couple_board;
drop policy if exists couple_board_delete on public.couple_board;

-- 4) 권한 ----------------------------------------------------
grant usage on schema public to anon, authenticated;
-- v1.8.14: 표 권한은 회수하고 함수 실행 권한만 남깁니다(9) 참고).
revoke all on public.couple_board from anon, authenticated;
-- Edge Function(예약 알림·푸시)이 보드를 읽고 써야 하므로 service_role 은 그대로 둡니다.
grant usage on schema public to service_role;
grant select, insert, update, delete on public.couple_board to service_role;

-- 5) 실시간(Realtime) 발행 — 선택 사항 -----------------------
--  앱은 5초 폴링으로도 동작합니다. 나중에 실시간 구독을 붙일 때 사용하세요.
do $$
begin
  alter publication supabase_realtime add table public.couple_board;
exception
  when duplicate_object then null;
  when undefined_object then null;
  when others then null;
end;
$$;

-- 7) 푸시 알림 구독 표 ---------------------------------------
--  기기마다 하나씩 들어가는 Web Push 구독 정보입니다. 알림 내용은 저장하지 않고,
--  Edge Function(notify-room)이 보낼 때만 읽습니다.
create table if not exists public.push_subscriptions (
  id         uuid        primary key default gen_random_uuid(),
  room       text        not null,
  endpoint   text        not null unique,
  p256dh     text        not null,
  auth       text        not null,
  user_name  text,
  updated_at timestamptz not null default now()
);

comment on table  public.push_subscriptions           is '우리 보드: 기기별 Web Push 구독(방 코드별)';
comment on column public.push_subscriptions.endpoint is '푸시 서비스의 구독 주소 (한 기기 = 한 행)';
comment on column public.push_subscriptions.p256dh   is '기기 공개 키 (브라우저가 만든 값)';
comment on column public.push_subscriptions.auth     is '기기 인증 시크릿 (브라우저가 만든 값)';

create or replace function public.push_subscriptions_touch()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_push_subscriptions_touch on public.push_subscriptions;
create trigger trg_push_subscriptions_touch
  before insert or update on public.push_subscriptions
  for each row execute function public.push_subscriptions_touch();

create index if not exists push_subscriptions_room_idx on public.push_subscriptions (room);

alter table public.push_subscriptions enable row level security;

-- v1.8.14: anon의 직접 읽기·쓰기·삭제 정책을 두지 않습니다(9)의 함수만 사용).
drop policy if exists push_subscriptions_read   on public.push_subscriptions;
drop policy if exists push_subscriptions_insert on public.push_subscriptions;
drop policy if exists push_subscriptions_update on public.push_subscriptions;
drop policy if exists push_subscriptions_delete on public.push_subscriptions;

-- 표 권한도 회수합니다(함수는 SECURITY DEFINER라 영향 없음).
revoke all on public.push_subscriptions from anon, authenticated;
-- Edge Function(notify-room·send-due-reminders)은 service_role 키로 읽습니다.
grant select, insert, update, delete on public.push_subscriptions to service_role;

-- 기존에 만든 표에도 안전하게 열을 더한다(있으면 그대로). 개인 알림(모고도리/도리)이
-- 이 열로 '누구 기기인지'를 찾는다. 앱은 사용자를 바꾸거나 알림을 켤 때 이 값을 맞춘다.
alter table public.push_subscriptions add column if not exists user_name text;

-- 7-b) 예약 알림 발송 기록 표 (v1.8) -------------------------
--  '할 일'에 건 예약 알림을 Edge Function(send-due-reminders)이 보낼 때, 같은 알림을
--  두 번 보내지 않도록 한 줄씩 남깁니다. 앱은 이 표를 읽거나 쓰지 않습니다
--  (service_role 전용). 알림 시각·받을 사람은 couple_board 의 항목(remindAt/remindTo)이 기준입니다.
create table if not exists public.todo_reminder_log (
  id          uuid        primary key default gen_random_uuid(),
  room        text        not null,
  todo_id     text        not null,
  remind_at   timestamptz not null,
  target_user text,
  title       text,
  devices     int         not null default 0,
  sent_at     timestamptz not null default now(),
  unique (room, todo_id, remind_at)
);

comment on table  public.todo_reminder_log             is '우리 보드: 예약 알림을 이미 보냈는지 남기는 기록';
comment on column public.todo_reminder_log.remind_at   is '보낸 알림의 예약 시각(같은 항목·같은 시각은 한 번만)';
comment on column public.todo_reminder_log.target_user is '모두/모고도리/도리';

create index if not exists todo_reminder_log_room_idx on public.todo_reminder_log (room, remind_at);

-- 앱(anon)에는 열지 않는다. 함수(service_role)만 읽고 쓴다.
alter table public.todo_reminder_log enable row level security;
grant select, insert, delete on public.todo_reminder_log to service_role;

-- 7-b-2) 푸시 알림 사진 미리보기 표 (v1.8.9) ------------------
--  Web Push payload는 4KB 제한이라 사진 data URL을 알림에 직접 넣을 수 없습니다.
--  그래서 notify-room 이 사진을 1시간짜리 난수 토큰과 함께 여기에만 넣고,
--  push-photo 가 ?t=<토큰> 으로만 그 바이트를 돌려줍니다.
--  · 행은 notify-room 이 만료분을 지우고, push-photo 는 만료된 토큰에 아무것도 주지 않습니다.
--  · anon/authenticated 에게는 열지 않습니다(RLS + 정책 없음 = service_role 전용).
create table if not exists public.push_photos (
  token       text        primary key,
  room        text        not null,
  mime        text        not null default 'image/jpeg',
  data_base64 text        not null,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null default now() + interval '1 hour'
);

comment on table  public.push_photos             is '우리 보드: 푸시 알림 사진 미리보기(1시간 임시 보관)';
comment on column public.push_photos.token       is '추측 불가 난수 토큰(32바이트 base64url) — 이 토큰으로만 열림';
comment on column public.push_photos.data_base64 is 'data:image/...;base64, 뒤의 본문';
comment on column public.push_photos.expires_at  is '이 시각이 지나면 push-photo가 404';

create index if not exists push_photos_expires_idx on public.push_photos (expires_at);

alter table public.push_photos enable row level security;
-- 정책을 만들지 않는다 → anon·authenticated 는 읽고 쓸 수 없다.
revoke all on public.push_photos from anon, authenticated;
grant select, insert, delete on public.push_photos to service_role;

-- 7-c) 예약 알림을 정시에 보내기 (pg_cron + pg_net) ---------
--  Supabase 무료 플랜에서도 pg_cron·pg_net 을 쓸 수 있습니다(아래 8) 참고).
--  아래 두 줄은 프로젝트마다 값이 달라서 주석으로 두었습니다. SQL Editor 에서
--  <PROJECT_REF>·<ANON_KEY> 를 바꿔 한 번만 실행하면 1분마다 확인합니다.
--
-- create extension if not exists pg_cron;
-- create extension if not exists pg_net;
-- select cron.unschedule('dory-todo-reminders')
--   where exists (select 1 from cron.job where jobname = 'dory-todo-reminders');
-- select cron.schedule('dory-todo-reminders', '* * * * *', $cron$
--   select net.http_post(
--     url     := 'https://<PROJECT_REF>.supabase.co/functions/v1/send-due-reminders',
--     headers := jsonb_build_object(
--       'Content-Type', 'application/json',
--       'Authorization', 'Bearer <ANON_KEY>'
--     ),
--     body    := '{}'::jsonb,
--     timeout_milliseconds := 10000
--   );
-- $cron$);
--
-- 7-d) 안 쓰는 사진 정리 (v1.8.49) -------------------------
--  지운 항목·바꾼 사진처럼 보드 어디에서도 쓰지 않는 board-photos 파일을
--  Edge Function cleanup-photos 가 하루 한 번 지웁니다(올린 지 7일 지난 것만).
--  먼저 한 번 dry_run 으로 지울 목록을 확인해 보세요:
--    select net.http_post(url := 'https://<PROJECT_REF>.supabase.co/functions/v1/cleanup-photos',
--      headers := jsonb_build_object('Content-Type','application/json','Authorization','Bearer <ANON_KEY>'),
--      body := '{"dry_run":true}'::jsonb);
--    select status_code, content from net._http_response order by created desc limit 1;
--
-- select cron.unschedule('dory-photo-cleanup')
--   where exists (select 1 from cron.job where jobname = 'dory-photo-cleanup');
-- select cron.schedule('dory-photo-cleanup', '17 19 * * *', $cron$   -- 매일 04:17 KST(19:17 UTC)
--   select net.http_post(
--     url     := 'https://<PROJECT_REF>.supabase.co/functions/v1/cleanup-photos',
--     headers := jsonb_build_object(
--       'Content-Type', 'application/json',
--       'Authorization', 'Bearer <ANON_KEY>'
--     ),
--     body    := '{}'::jsonb,
--     timeout_milliseconds := 30000
--   );
-- $cron$);
--
--  확인: select jobname, schedule, active from cron.job;
--       select status, return_message, start_time from cron.job_run_details order by start_time desc limit 5;
-- 9) 앱이 쓰는 함수(RPC) — v1.8.14 보안 잠금 ----------------
--  anon 키는 이제 표에 직접 접근하지 못합니다. 앱의 모든 읽기·쓰기는 아래
--  SECURITY DEFINER 함수를 지나갑니다(표 소유자 권한으로 실행되어 RLS를 통과).
--  · search_path를 public으로 고정해 검색 경로를 통한 함수 바꿔치기를 막습니다.
--  · PUBLIC(모든 롤)의 실행 권한을 회수하고 anon·authenticated에만 줍니다.
--  · 빈 방 코드는 22023 예외로 거절합니다.
--  이미 예전 schema.sql로 만든 프로젝트라면 이 9) 부분만 따로 실행해도 됩니다.

create or replace function public.dory_get_board_stamp(p_room text)
returns table (updated_at timestamptz)
language plpgsql
stable
security definer
set search_path = public
as $fn$
#variable_conflict use_column
begin
  if p_room is null or btrim(p_room) = '' then
    raise exception 'dory: room is required' using errcode = '22023';
  end if;
  return query select cb.updated_at from public.couple_board cb where cb.room = p_room;
end;
$fn$;

create or replace function public.dory_get_board(p_room text)
returns table (room text, data jsonb, updated_at timestamptz, updated_by text)
language plpgsql
stable
security definer
set search_path = public
as $fn$
#variable_conflict use_column
begin
  if p_room is null or btrim(p_room) = '' then
    raise exception 'dory: room is required' using errcode = '22023';
  end if;
  return query
    select cb.room, cb.data, cb.updated_at, cb.updated_by
    from public.couple_board cb
    where cb.room = p_room;
end;
$fn$;

create or replace function public.dory_upsert_board(p_room text, p_data jsonb, p_updated_by text default null)
returns table (updated_at timestamptz)
language plpgsql
security definer
set search_path = public
as $fn$
#variable_conflict use_column
begin
  if p_room is null or btrim(p_room) = '' then
    raise exception 'dory: room is required' using errcode = '22023';
  end if;
  if p_data is null then
    raise exception 'dory: data is required' using errcode = '22023';
  end if;
  return query
    insert into public.couple_board as cb (room, data, updated_by, updated_at)
    values (p_room, p_data, p_updated_by, now())
    on conflict (room) do update
      set data = excluded.data,
          updated_by = excluded.updated_by,
          updated_at = now()
    returning cb.updated_at;
end;
$fn$;

create or replace function public.dory_upsert_push_sub(
  p_room text, p_user_name text, p_endpoint text, p_p256dh text, p_auth text
)
returns void
language plpgsql
security definer
set search_path = public
as $fn$
begin
  if p_room is null or btrim(p_room) = '' then
    raise exception 'dory: room is required' using errcode = '22023';
  end if;
  if p_endpoint is null or btrim(p_endpoint) = '' then
    raise exception 'dory: endpoint is required' using errcode = '22023';
  end if;
  if p_p256dh is null or p_auth is null then
    raise exception 'dory: subscription keys are required' using errcode = '22023';
  end if;
  insert into public.push_subscriptions (room, user_name, endpoint, p256dh, auth, updated_at)
  values (p_room, p_user_name, p_endpoint, p_p256dh, p_auth, now())
  on conflict (endpoint) do update
    set room = excluded.room,
        user_name = coalesce(excluded.user_name, public.push_subscriptions.user_name),
        p256dh = excluded.p256dh,
        auth = excluded.auth,
        updated_at = now();
end;
$fn$;

create or replace function public.dory_delete_push_sub(p_room text, p_endpoint text)
returns void
language plpgsql
security definer
set search_path = public
as $fn$
begin
  if p_room is null or btrim(p_room) = '' or p_endpoint is null or btrim(p_endpoint) = '' then
    raise exception 'dory: room and endpoint are required' using errcode = '22023';
  end if;
  delete from public.push_subscriptions ps where ps.room = p_room and ps.endpoint = p_endpoint;
end;
$fn$;

-- 9-b) 충돌 감지 저장 (v1.8.48) ------------------------------
--  dory_upsert_board는 무조건 덮어써서, 두 폰이 거의 동시에 저장하면
--  먼저 저장한 쪽의 변경이 사라질 수 있었습니다.
--  이 함수는 '내가 읽었던 updated_at(p_expected)'이 서버 값과 같을 때만 저장합니다.
--  · p_expected가 null이면 방이 아직 없을 때만 새로 만듭니다.
--  · 다르면 저장하지 않고 conflict = true와 서버의 현재 updated_at을 돌려줍니다.
--    앱은 그때 서버 보드를 다시 받아 합친 뒤 다시 저장합니다.
--  · UPDATE ... WHERE updated_at = p_expected 는 행 잠금 뒤 조건을 다시 보므로
--    동시에 들어온 두 저장 중 하나만 성공합니다.
--  예전 앱을 위해 dory_upsert_board는 그대로 둡니다.
create or replace function public.dory_upsert_board_if(
  p_room text, p_data jsonb, p_updated_by text default null, p_expected text default null
)
returns table (updated_at timestamptz, conflict boolean)
language plpgsql
security definer
set search_path = public
as $fn$
#variable_conflict use_column
declare
  v_expected timestamptz;
  v_stamp    timestamptz;
begin
  if p_room is null or btrim(p_room) = '' then
    raise exception 'dory: room is required' using errcode = '22023';
  end if;
  if p_data is null then
    raise exception 'dory: data is required' using errcode = '22023';
  end if;
  if p_expected is not null and btrim(p_expected) <> '' then
    v_expected := p_expected::timestamptz;
  end if;

  if v_expected is null then
    insert into public.couple_board as cb (room, data, updated_by, updated_at)
    values (p_room, p_data, p_updated_by, now())
    on conflict (room) do nothing
    returning cb.updated_at into v_stamp;
  else
    update public.couple_board as cb
       set data = p_data, updated_by = p_updated_by, updated_at = now()
     where cb.room = p_room and cb.updated_at = v_expected
    returning cb.updated_at into v_stamp;
  end if;

  if v_stamp is not null then
    return query select v_stamp, false;
    return;
  end if;

  -- 저장하지 않았다: 그 사이 다른 기기가 저장했거나(또는 방이 사라졌다)
  return query
    select cb.updated_at, true from public.couple_board cb where cb.room = p_room;
  if not found then
    return query select null::timestamptz, true;
  end if;
end;
$fn$;

revoke all on function public.dory_get_board_stamp(text) from public;
revoke all on function public.dory_get_board(text) from public;
revoke all on function public.dory_upsert_board(text, jsonb, text) from public;
revoke all on function public.dory_upsert_push_sub(text, text, text, text, text) from public;
revoke all on function public.dory_delete_push_sub(text, text) from public;
revoke all on function public.dory_upsert_board_if(text, jsonb, text, text) from public;

grant execute on function public.dory_get_board_stamp(text) to anon, authenticated;
grant execute on function public.dory_get_board(text) to anon, authenticated;
grant execute on function public.dory_upsert_board(text, jsonb, text) to anon, authenticated;
grant execute on function public.dory_upsert_push_sub(text, text, text, text, text) to anon, authenticated;
grant execute on function public.dory_delete_push_sub(text, text) to anon, authenticated;
grant execute on function public.dory_upsert_board_if(text, jsonb, text, text) to anon, authenticated;

--  확인: anon으로 표를 직접 읽으면 거절되고(빈 결과·권한 오류), 함수는 동작한다.
--    select * from public.dory_get_board('테스트-방');

-- 8) 확인 ----------------------------------------------------
-- 실행 후 아래 결과가 나오면 성공입니다. (아직 비어 있으면 0행)
select room, updated_at, updated_by,
       jsonb_array_length(coalesce(data->'shopping', '[]'::jsonb))       as shopping_items,
       jsonb_array_length(coalesce(data->'plans', '[]'::jsonb))          as plan_items,
       jsonb_array_length(coalesce(data->'anniversaries', '[]'::jsonb))  as anniversary_items,
       jsonb_array_length(coalesce(data->'notes', '[]'::jsonb))          as note_items
from public.couple_board
order by updated_at desc;

-- ============================================================
-- 10) 고화질 사진 저장소 (v1.8.24) -----------------------------
--  사진을 보드 JSON(couple_board.data)에 base64로 넣으면 보드가 금방 커집니다.
--  사진만 Storage(board-photos, 무료 1GB)에 두고 보드에는 공개 주소만 남깁니다.
--  · public = true : 사진 주소를 아는 사람은 볼 수 있습니다(파일 이름이 uuid라 추측 불가).
--  · 목록(list)과 anon 업로드는 열지 않습니다 — 아래에 storage.objects 정책을 만들지 않습니다.
--  · 올리기는 Edge Function upload-photo가 service_role로만 합니다(verify_jwt 끄고 배포).

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('board-photos', 'board-photos', true, 1048576,
        array['image/webp', 'image/jpeg', 'image/png'])
on conflict (id) do update
  set public = true,
      file_size_limit = 1048576,
      allowed_mime_types = array['image/webp', 'image/jpeg', 'image/png'];

-- 확인: 버킷이 생겼는지
select id, name, public, file_size_limit, allowed_mime_types
from storage.buckets where id = 'board-photos';

-- 확인: anon으로 목록을 보려 하면 거절되어야 합니다(빈 결과·권한 오류 모두 정상).
--   select * from storage.objects where bucket_id = 'board-photos' limit 1;

-- ============================================================
-- 11) 오래된 쪽지 보관함 (v1.8.51) ----------------------------
--  쪽지가 쌓일수록 보드 JSON이 커져, 저장·동기화마다 통째로 오가는 양이 늘어납니다.
--  최근 쪽지만 보드에 두고 오래된 쪽지는 이 표에 한 행씩 옮겨 둡니다.
--  · 보드에 남기는 것: 최근 p_keep_count개(기본 500) 또는 최근 p_keep_days일(기본 90일) 중 더 많은 쪽.
--  · 보드에는 기준 시각 data.notesArchive.before 만 남고, 앱은 그보다 먼저 쓴 쪽지를
--    보드에서 늘 뺍니다(상대 폰에 남은 쪽지가 합치기로 되살아나지 않게).
--  · 채팅 탭 맨 위 '이전 대화 더 보기'가 dory_get_archived_notes로 100개씩 불러옵니다(읽기 전용).
--  · 옮기기는 보드 행을 잠근 채 한 번에 하므로 중간에 쪽지가 사라지지 않습니다.
--  · 앱(anon)은 표를 직접 읽거나 쓰지 못하고 아래 두 함수만 부릅니다.

create table if not exists public.couple_board_notes_archive (
  room        text        not null,
  id          text        not null,
  created_at  bigint      not null,   -- 쪽지 createdAt(ms)
  data        jsonb       not null,   -- 쪽지 한 건(앱 형식 그대로)
  archived_at timestamptz not null default now(),
  primary key (room, id)
);

comment on table public.couple_board_notes_archive is '우리 보드: 보드에서 옮긴 오래된 쪽지(한 행 = 쪽지 한 건)';

create index if not exists couple_board_notes_archive_room_time_idx
  on public.couple_board_notes_archive (room, created_at desc);

alter table public.couple_board_notes_archive enable row level security;
revoke all on public.couple_board_notes_archive from anon, authenticated;
grant select, insert, update, delete on public.couple_board_notes_archive to service_role;

create or replace function public.dory_archive_notes(
  p_room text, p_keep_count int default 500, p_keep_days int default 90
)
returns table (moved int, archive_before bigint, updated_at timestamptz)
language plpgsql
security definer
set search_path = public
as $fn$
#variable_conflict use_column
declare
  v_data    jsonb;
  v_notes   jsonb;
  v_keep    int := greatest(coalesce(p_keep_count, 500), 100);
  v_days    int := greatest(coalesce(p_keep_days, 90), 30);
  v_since   bigint := (extract(epoch from now()) * 1000)::bigint - v_days::bigint * 86400000;
  v_old     bigint;
  v_cut     bigint;
  v_moved   int := 0;
  v_stale   int := 0;
  v_stamp   timestamptz;
begin
  if p_room is null or btrim(p_room) = '' then
    raise exception 'dory: room is required' using errcode = '22023';
  end if;

  select cb.data, cb.updated_at into v_data, v_stamp
    from public.couple_board cb where cb.room = p_room for update;
  if not found then
    return query select 0, 0::bigint, null::timestamptz;
    return;
  end if;

  v_notes := case when jsonb_typeof(v_data->'notes') = 'array' then v_data->'notes' else '[]'::jsonb end;
  v_old := case when jsonb_typeof(v_data->'notesArchive'->'before') = 'number'
                then floor((v_data->'notesArchive'->>'before')::numeric)::bigint else 0 end;

  -- 남길 쪽지 중 가장 오래된 것의 시각 = 새 기준. (지운 쪽지는 세지 않는다)
  select min(t) into v_cut from (
    select floor((n->>'createdAt')::numeric)::bigint as t,
           row_number() over (order by floor((n->>'createdAt')::numeric)::bigint desc) as rk
      from jsonb_array_elements(v_notes) n
     where jsonb_typeof(n) = 'object'
       and coalesce((n->>'deleted')::boolean, false) = false
       and jsonb_typeof(n->'createdAt') = 'number'
  ) k
  where k.rk <= v_keep or k.t >= v_since;

  -- 쪽지가 기준 개수보다 적으면(모두 남김) 옮길 것이 없다.
  if v_cut is null or (select count(*) from jsonb_array_elements(v_notes) n
                        where jsonb_typeof(n) = 'object'
                          and coalesce((n->>'deleted')::boolean, false) = false) <= v_keep then
    v_cut := v_old;
  end if;
  v_cut := greatest(coalesce(v_cut, 0), v_old);
  if v_cut <= 0 then
    return query select 0, 0::bigint, v_stamp;
    return;
  end if;

  -- 기준보다 먼저 쓴, 지우지 않은 쪽지를 보관함으로(이미 있으면 더 새 것으로)
  with old as (
    select n
      from jsonb_array_elements(v_notes) n
     where jsonb_typeof(n) = 'object'
       and coalesce((n->>'deleted')::boolean, false) = false
       and jsonb_typeof(n->'createdAt') = 'number'
       and floor((n->>'createdAt')::numeric)::bigint < v_cut
       and coalesce(n->>'id', '') <> ''
  ), ins as (
    insert into public.couple_board_notes_archive as a (room, id, created_at, data)
    select p_room, n->>'id', floor((n->>'createdAt')::numeric)::bigint, n from old
    on conflict (room, id) do update
      set data = excluded.data, archived_at = now()
      where coalesce((excluded.data->>'updatedAt')::numeric, 0) >= coalesce((a.data->>'updatedAt')::numeric, 0)
    returning 1
  )
  select count(*) into v_moved from ins;

  -- 아무것도 옮기지 않았으면 기준을 앞당기지 않는다.
  if v_moved = 0 then
    v_cut := v_old;
  end if;
  -- 기준보다 먼저 쓴 쪽지가 보드에 남아 있는지(예전 앱이 되살린 쪽지·오래된 삭제 기록)
  select count(*) into v_stale
    from jsonb_array_elements(v_notes) n
   where jsonb_typeof(n) = 'object'
     and jsonb_typeof(n->'createdAt') = 'number'
     and floor((n->>'createdAt')::numeric)::bigint < v_cut;
  if v_moved = 0 and v_stale = 0 then
    return query select 0, v_old, v_stamp;   -- 바꿀 것이 없으면 보드를 건드리지 않는다
    return;
  end if;

  -- 보드에서 기준보다 먼저 쓴 쪽지(지운 기록 포함)를 빼고 기준을 적는다.
  update public.couple_board as cb
     set data = jsonb_set(
                  jsonb_set(cb.data, '{notes}', coalesce((
                    select jsonb_agg(n order by ord)
                      from jsonb_array_elements(v_notes) with ordinality as e(n, ord)
                     where not (jsonb_typeof(n) = 'object'
                                and jsonb_typeof(n->'createdAt') = 'number'
                                and floor((n->>'createdAt')::numeric)::bigint < v_cut)
                  ), '[]'::jsonb)),
                  '{notesArchive}', jsonb_build_object('before', v_cut)),
         updated_at = now()
   where cb.room = p_room
  returning cb.updated_at into v_stamp;

  return query select v_moved, v_cut, v_stamp;
end;
$fn$;

create or replace function public.dory_get_archived_notes(p_room text, p_before bigint, p_limit int default 100)
returns table (data jsonb)
language plpgsql
stable
security definer
set search_path = public
as $fn$
#variable_conflict use_column
begin
  if p_room is null or btrim(p_room) = '' then
    raise exception 'dory: room is required' using errcode = '22023';
  end if;
  return query
    select a.data
      from public.couple_board_notes_archive a
     where a.room = p_room and a.created_at < coalesce(p_before, 9223372036854775807)
     order by a.created_at desc
     limit least(greatest(coalesce(p_limit, 100), 1), 200);
end;
$fn$;

revoke all on function public.dory_archive_notes(text, int, int) from public;
revoke all on function public.dory_get_archived_notes(text, bigint, int) from public;
grant execute on function public.dory_archive_notes(text, int, int) to anon, authenticated;
grant execute on function public.dory_get_archived_notes(text, bigint, int) to anon, authenticated;

-- ============================================================
-- 12) 예약 알림 대상만 골라 주는 함수 (v1.8.54) -----------------
--  send-due-reminders 는 1분마다 돌며, 예전에는 모든 방의 보드 JSON을 통째로 받아
--  (하루 1,440번) 함수 안에서 알림 시각이 지난 할 일을 찾았습니다.
--  이 함수는 그 일을 DB 안에서 해서, 보낼 차례인 할 일 몇 줄만 돌려줍니다.
--  · 대상: 할 일(shopping) 중 완료·삭제되지 않았고, remindAt 이 지금 이전이며,
--    todo_reminder_log 에 아직 기록이 없는 것(이미 보냈거나 너무 늦어 기록만 한 것은 제외).
--  · service_role 전용입니다(앱 anon 키로는 부를 수 없음).
--  · 아직 실행하지 않았으면 send-due-reminders 가 예전 방식(보드 전체 읽기)으로 동작합니다.

create or replace function public.dory_try_timestamptz(p text)
returns timestamptz
language plpgsql
stable
set search_path = public
as $fn$
begin
  if p is null or btrim(p) = '' then return null; end if;
  return p::timestamptz;
exception when others then
  return null;   -- 깨진 시각은 알림 대상이 아니다(예전 함수의 Date.parse 실패와 같음)
end;
$fn$;

create or replace function public.dory_due_reminders(p_now timestamptz default now(), p_limit int default 500)
returns table (room text, todo_id text, title text, memo text, remind_at timestamptz, target_user text)
language sql
stable
security definer
set search_path = public
as $fn$
  select cb.room,
         coalesce(x->>'id', ''),
         left(coalesce(x->>'name', ''), 80),
         left(coalesce(x->>'memo', ''), 120),
         t.ts,
         left(coalesce(nullif(x->>'remindTo', ''), '모두'), 20)
    from public.couple_board cb
    cross join lateral jsonb_array_elements(
      case when jsonb_typeof(cb.data->'shopping') = 'array' then cb.data->'shopping' else '[]'::jsonb end) x
    cross join lateral (select public.dory_try_timestamptz(x->>'remindAt') as ts) t
   where jsonb_typeof(x) = 'object'
     and coalesce(x->>'deleted', '') in ('', 'false', '0')
     and coalesce(x->>'done', '') in ('', 'false', '0')
     and t.ts is not null
     and t.ts <= p_now
     and not exists (
       select 1 from public.todo_reminder_log l
        where l.room = cb.room and l.todo_id = coalesce(x->>'id', '') and l.remind_at = t.ts)
   order by t.ts
   limit greatest(1, least(coalesce(p_limit, 500), 2000));
$fn$;

--  12-b) 예약 알림을 '보낼 것이 있을 때만' 부르기 (v1.8.59)
--  pg_cron 은 1분마다 돌지만, DB 안에서 먼저 dory_due_reminders 로 '지금 보낼 알림이 있나'를 보고
--  있을 때만 send-due-reminders 를 부른다(없으면 함수 호출·전송량 0). 만료된 알림 사진(push_photos)은
--  함수 대신 여기서 바로 지운다. 이미 걸어 둔 dory-todo-reminders 작업을 한 번만 바꾼다(두 번 실행해도 안전).
--
-- select cron.alter_job(
--          job_id  := jobid,
--          command := 'delete from public.push_photos where expires_at < now(); '
--                     || regexp_replace(command, ';\s*$',
--                          ' where exists (select 1 from public.dory_due_reminders(now(), 1));'))
--   from cron.job
--  where jobname = 'dory-todo-reminders' and position('dory_due_reminders' in command) = 0;

revoke all on function public.dory_try_timestamptz(text) from public;
revoke all on function public.dory_due_reminders(timestamptz, int) from public, anon, authenticated;
grant execute on function public.dory_try_timestamptz(text) to service_role;
grant execute on function public.dory_due_reminders(timestamptz, int) to service_role;

-- ============================================================
--  보안 참고 (꼭 읽어 주세요)
--  · v1.8.14부터 anon 키로는 couple_board·push_subscriptions 표를 직접 읽고 쓸 수 없습니다.
--    앱은 9)의 함수 dory_*로만 읽고 씁니다(표 정책·표 권한 없음).
--  · 그래도 URL + anon 키 + 방 코드를 아는 사람은 그 방의 보드를 함수로 읽을 수 있으니,
--    방 코드는 추측하기 어렵게 유지하세요.  예: mogo-dori → mogo-dori-7f3k9q
--    (두 분 폰의 ⚙️ 설정에 같은 값을 넣으면 됩니다.)
--  · 카드번호·비밀번호·주민번호 같은 민감 정보는 이 보드에 적지 마세요.
--  · push_subscriptions 에는 기기 구독 주소·공개 키만 들어갑니다(알림 내용·비밀번호 없음).
--  · push_photos 에는 알림에 붙일 사진 한 장이 1시간만 머물고, 32바이트 난수 토큰을
--    아는 쪽(푸시 서비스가 가져간 주소)만 볼 수 있습니다. anon 키로는 읽을 수 없습니다.
--  · board-photos(v1.8.24)는 공개 읽기 버킷입니다. 사진 주소(프로젝트·방해시·uuid)를
--    아는 사람은 그 사진 한 장을 볼 수 있지만 목록은 볼 수 없고, anon 키로 올릴 수도 없습니다.
--  · 더 엄격하게 하려면 Supabase Auth 로 로그인을 붙이고 함수 안에서 auth.uid()를
--    확인하면 됩니다. (앱은 anon 키 방식만 지원)
-- ============================================================
