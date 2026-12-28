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
--
-- 7-e) 예약 작업 실행 기록 정리 -------------------------
--  pg_cron 은 작업이 돌 때마다 cron.job_run_details 에 한 줄씩 남기고 스스로 지우지 않습니다.
--  매분 도는 dory-todo-reminders 하나로 하루 1,440줄(실제 서버에서 한 달에 약 80MB) → 다섯 달쯤이면 무료 DB 500MB가 찹니다.
--  매일 한 번 7일 지난 기록만 지웁니다. 보드·채팅·사진과는 상관없는, 언제 돌았는지 적은 기록뿐입니다.
--  이름이 같은 작업이 있으면 바뀌기만 하므로 두 번 실행해도 됩니다.
--
--  지금 크기(읽기만):
--    select pg_size_pretty(pg_database_size(current_database())) as db_all,
--           pg_size_pretty(pg_total_relation_size('cron.job_run_details')) as run_log,
--           (select count(*) from cron.job_run_details) as run_rows,
--           (select min(start_time) from cron.job_run_details) as oldest;
--
-- select cron.schedule('dory-cron-log-cleanup', '23 18 * * *', $cron$   -- 매일 03:23 KST(18:23 UTC)
--   delete from cron.job_run_details where coalesce(end_time, start_time) < now() - interval '7 days'
-- $cron$);
--
--  확인: select jobname, schedule, active from cron.job;   -- dory-cron-log-cleanup 이 보이면 됨
--  지운 자리는 새 기록이 다시 쓰므로 표가 더 커지지 않습니다(이미 커진 파일 크기는 그대로일 수 있음).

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
--  · v1.8.89: 담당 '둘 다' 할 일은 사람별 완료(doneBy)를 보고, 이미 끝낸 사람은 빼고 보냅니다.
--    (이 함수만 다시 실행하면 됩니다 — 모양이 같아 create or replace 로 바뀝니다)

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

--  · v1.9.0: 기념일 미리 알림도 함께 돌려줍니다(todo_id가 'ann:<기념일 id>:<며칠 전>').
--    앱이 기념일 항목에 앞으로의 양력 날짜(annDates)와 설정(remind: 며칠 전·몇 시·받을 사람)을
--    적어 두면, 여기서 '날짜 - 며칠 + 몇 시(한국 시각)'로 알림 시각을 만듭니다(음력 계산은 앱이 함).
--    remind가 없으면 7일 전·하루 전·당일 오전 9시, 둘 다. days가 빈 배열이면 끔.
--    기념일은 지난 12시간 안의 알림만 봅니다(예전 해의 지난 알림이 한꺼번에 나오지 않게).
--  · v1.9.46: 할 일 알림도 지난 12시간 안의 것만 봅니다. 알림 시각이 60일 넘게 지난 안 한 할 일이 있으면
--    기록(60일 뒤 정리)이 지워진 뒤 매분 '보낼 알림'으로 다시 잡혀 함수가 하루 1,440번 불리던 것을 막습니다.
--    memo 칸에는 알림 글을 만들 재료('양력날짜|원래 날짜|매년|음력|윤달')를 담습니다.
--    (이 절만 다시 실행하면 됩니다 — 돌려주는 모양이 같아 create or replace 로 바뀝니다)

create or replace function public.dory_ann_remind_at(p_date text, p_days text, p_hour text)
returns timestamptz
language plpgsql
stable
set search_path = public
as $fn$
declare d int; h int;
begin
  if p_date is null or p_date !~ '^\d{4}-\d{2}-\d{2}$' then return null; end if;
  if p_days is null or p_days !~ '^\d{1,2}$' then return null; end if;
  d := p_days::int;
  h := case when p_hour ~ '^\d{1,2}$' then p_hour::int else 9 end;
  if d > 60 then return null; end if;
  if h > 23 then h := 9; end if;
  return ((p_date::date - d) + make_time(h, 0, 0)) at time zone 'Asia/Seoul';
exception when others then
  return null;   -- 깨진 날짜는 알림 대상이 아니다
end;
$fn$;

create or replace function public.dory_due_reminders(p_now timestamptz default now(), p_limit int default 500)
returns table (room text, todo_id text, title text, memo text, remind_at timestamptz, target_user text)
language sql
stable
security definer
set search_path = public
set jit = off   -- v1.9.48: 1분마다 도는 가벼운 조회인데 JIT 컴파일에만 0.35초가 들었다(끄면 약 0.001초)
as $fn$
  select q.r_room, q.r_id, q.r_title, q.r_memo, q.r_ts, q.r_to
    from (
  select cb.room as r_room,
         coalesce(x->>'id', '') as r_id,
         left(coalesce(x->>'name', ''), 80) as r_title,
         left(coalesce(x->>'memo', ''), 120) as r_memo,
         t.ts as r_ts,
         -- v1.8.89: '둘 다' 할 일에서 한 사람이 이미 끝냈으면 남은 사람에게만 보낸다.
         case when w.rt = '모두' and w.m_done then '도리'
              when w.rt = '모두' and w.d_done then '모고도리'
              else w.rt end as r_to
    from public.couple_board cb
    cross join lateral jsonb_array_elements(
      case when jsonb_typeof(cb.data->'shopping') = 'array' then cb.data->'shopping' else '[]'::jsonb end) x
    cross join lateral (select public.dory_try_timestamptz(x->>'remindAt') as ts) t
    cross join lateral (
      select left(coalesce(nullif(x->>'remindTo', ''), '모두'), 20) as rt,
             coalesce(x->>'owner' = '둘 다' and x #>> '{doneBy,모고도리,d}' = 'true', false) as m_done,
             coalesce(x->>'owner' = '둘 다' and x #>> '{doneBy,도리,d}' = 'true', false) as d_done) w
   where jsonb_typeof(x) = 'object'
     and coalesce(x->>'deleted', '') in ('', 'false', '0')
     and coalesce(x->>'done', '') in ('', 'false', '0')
     and not ((w.rt = '모고도리' and w.m_done) or (w.rt = '도리' and w.d_done))  -- 받을 사람이 이미 끝냄
     and t.ts is not null
     and t.ts <= p_now
     and t.ts > p_now - interval '12 hours'   -- v1.9.46: 오래 지난 할 일 알림은 보지 않는다(60일 지난 기록이 지워지면 매분 다시 잡히던 것)
     and not exists (
       select 1 from public.todo_reminder_log l
        where l.room = cb.room and l.todo_id = coalesce(x->>'id', '') and l.remind_at = t.ts)
  union all
  -- v1.9.0: 기념일 미리 알림
  select cb.room,
         'ann:' || coalesce(x->>'id', '') || ':' || dd.d,
         left(coalesce(x->>'title', ''), 80),
         left(ad.dk || '|' || coalesce(x->>'date', '') || '|' ||
              case when x->>'yearly' = 'true' then '1' else '0' end || '|' ||
              case when x->>'lunar' = 'true' then '1' else '0' end || '|' ||
              case when x->>'leap' = 'true' then '1' else '0' end, 120),
         t.ts,
         case when rr.r->>'to' in ('모고도리', '도리') then rr.r->>'to' else '모두' end
    from public.couple_board cb
    cross join lateral jsonb_array_elements(
      case when jsonb_typeof(cb.data->'anniversaries') = 'array' then cb.data->'anniversaries' else '[]'::jsonb end) x
    cross join lateral (
      select case when jsonb_typeof(x->'remind') = 'object' then x->'remind'
                  else '{"days":[7,1,0],"hour":9,"to":"모두"}'::jsonb end as r) rr
    cross join lateral jsonb_array_elements_text(
      case when jsonb_typeof(x->'annDates') = 'array' then x->'annDates' else '[]'::jsonb end) ad(dk)
    cross join lateral jsonb_array_elements_text(
      case when jsonb_typeof(rr.r->'days') = 'array' then rr.r->'days' else '[]'::jsonb end) dd(d)
    cross join lateral (select public.dory_ann_remind_at(ad.dk, dd.d, rr.r->>'hour') as ts) t
   where jsonb_typeof(x) = 'object'
     and coalesce(x->>'deleted', '') in ('', 'false', '0')
     and t.ts is not null
     and t.ts <= p_now
     and t.ts > p_now - interval '12 hours'
     and not exists (
       select 1 from public.todo_reminder_log l
        where l.room = cb.room and l.todo_id = 'ann:' || coalesce(x->>'id', '') || ':' || dd.d and l.remind_at = t.ts)
    ) q
   order by q.r_ts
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
revoke all on function public.dory_ann_remind_at(text, text, text) from public;
revoke all on function public.dory_due_reminders(timestamptz, int) from public, anon, authenticated;
grant execute on function public.dory_try_timestamptz(text) to service_role;
grant execute on function public.dory_ann_remind_at(text, text, text) to service_role;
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

-- ============================================================
-- 13) 채팅 따로 주고받기 (채팅 분리 1단계 — 서버) ----------------
--  지금은 채팅 한 개가 오갈 때마다 상대 폰이 채팅 수백 개가 든 보드 JSON 전체를 받습니다.
--  이 절은 채팅을 한 행씩 따로 두고, 폰이 '마지막으로 받은 번호 이후에 바뀐 행'만 받게 합니다.
--  · couple_chat  : 방마다 한 행. head = 이 방 채팅의 마지막 변경 번호, chat_read = 읽음 시각.
--  · couple_notes : 채팅 한 건 = 한 행. seq = 그 행이 마지막으로 바뀐 번호(방 안에서 늘기만 함).
--  · 쓰기는 couple_chat 행을 잠근 채 번호를 매기므로, 같은 방의 번호는 커밋 순서와 같습니다
--    (먼저 받은 번호가 나중에 커밋되어 '이후 변경'에서 빠지는 일이 없습니다).
--  · 같은 채팅이 두 폰에서 바뀌면 보드 합치기(core.js mergeBoards)와 같은 규칙으로 고릅니다:
--    updatedAt이 늦은 쪽 → 같으면 삭제 우선 → 그래도 같으면 서버 판단. 반응은 사용자별 t로 따로 합칩니다.
--    서버 결과가 최종이며 앱은 돌려받은 행을 그대로 씁니다.
--  · 보드 JSON의 notes는 2·4단계 앱이 나올 때까지 그대로 둡니다(이 절만 실행해도 지금 앱은 그대로 동작).
--  · 앱(anon)은 표에 직접 접근하지 못하고 아래 dory_* 함수만 부릅니다.
--  · 사진 data URL이 든 채팅, 16KB가 넘는 채팅은 받지 않습니다(전송량 보호).

create table if not exists public.couple_chat (
  room        text        primary key,
  head        bigint      not null default 0,
  chat_read   jsonb       not null default '{}'::jsonb,
  migrated_at timestamptz,
  updated_at  timestamptz not null default now()
);

create table if not exists public.couple_notes (
  room        text    not null,
  id          text    not null,
  seq         bigint  not null,
  created_at  bigint  not null,   -- 채팅 createdAt(ms)
  updated_at  bigint  not null,   -- 채팅 updatedAt(ms)
  deleted     boolean not null default false,
  data        jsonb   not null,   -- 채팅 한 건(앱 형식 그대로)
  primary key (room, id)
);

comment on table public.couple_chat  is '우리 보드: 방별 채팅 변경 번호·읽음 시각';
comment on table public.couple_notes is '우리 보드: 채팅 한 건 = 한 행(seq = 마지막 변경 번호)';

create index if not exists couple_notes_room_seq_idx  on public.couple_notes (room, seq);
create index if not exists couple_notes_room_time_idx on public.couple_notes (room, created_at desc);

alter table public.couple_chat  enable row level security;
alter table public.couple_notes enable row level security;
revoke all on public.couple_chat  from anon, authenticated;
revoke all on public.couple_notes from anon, authenticated;
grant select, insert, update, delete on public.couple_chat  to service_role;
grant select, insert, update, delete on public.couple_notes to service_role;

-- jsonb 숫자만 numeric으로(그 밖은 null)
create or replace function public.dory_jnum(v jsonb)
returns numeric
language sql
immutable
set search_path = public
as $fn$
  select case when jsonb_typeof(v) = 'number' then (v #>> '{}')::numeric else null end;
$fn$;

-- 반응 한 건을 {e, t} 모양으로(예전 문자열 형식도 받는다)
create or replace function public.dory_reaction(v jsonb)
returns jsonb
language sql
immutable
set search_path = public
as $fn$
  -- 글자도 시각도 없는 값은 반응이 아니다(앱 normReactions와 같게 버린다)
  select case when r is null or ((r->>'e') = '' and (r->>'t')::numeric = 0) then null else r end
  from (select case
    when jsonb_typeof(v) = 'string' then jsonb_build_object('e', v #>> '{}', 't', 0)
    when jsonb_typeof(v) = 'object' then jsonb_build_object(
      'e', case when jsonb_typeof(v->'e') = 'string' then v->>'e' else '' end,
      't', coalesce(floor(public.dory_jnum(v->'t')), 0))
    else null end as r) q;
$fn$;

-- 채팅 한 건의 두 판을 합친다(core.js mergeBoards의 notes 규칙과 같음)
create or replace function public.dory_note_merge(p_old jsonb, p_new jsonb)
returns jsonb
language plpgsql
immutable
set search_path = public
as $fn$
declare
  ua numeric; ub numeric;
  da boolean; db boolean;
  win jsonb;
  rx jsonb := '{}'::jsonb;
  k text; x jsonb; y jsonb;
begin
  if p_old is null then return p_new; end if;
  if p_new is null then return p_old; end if;
  ua := coalesce(public.dory_jnum(p_old->'updatedAt'), 0);
  ub := coalesce(public.dory_jnum(p_new->'updatedAt'), 0);
  da := coalesce((p_old->'deleted') = 'true'::jsonb, false);
  db := coalesce((p_new->'deleted') = 'true'::jsonb, false);
  -- v1.9.48: 한쪽만 지웠으면 시각과 상관없이 지운 쪽이 이긴다(지운 채팅에 상대가 늦게 반응하면 되살아나던 것).
  --          시각은 늦은 값으로 맞춰, 살아 있는 판을 가진 폰도 이 지운 판을 받아들이게 한다. (core.js deletedWins와 같은 규칙)
  if db <> da then
    win := jsonb_set(case when db then p_new else p_old end, '{updatedAt}', to_jsonb(greatest(ua, ub)));
  elsif ub > ua then win := p_new;
  elsif ub < ua then win := p_old;
  else win := case when p_new::text > p_old::text then p_new else p_old end;
  end if;

  for k in
    select key from jsonb_each(case when jsonb_typeof(p_old->'reactions') = 'object' then p_old->'reactions' else '{}'::jsonb end)
    union
    select key from jsonb_each(case when jsonb_typeof(p_new->'reactions') = 'object' then p_new->'reactions' else '{}'::jsonb end)
  loop
    x := public.dory_reaction(p_old->'reactions'->k);
    y := public.dory_reaction(p_new->'reactions'->k);
    if x is null then x := y;
    elsif y is not null then
      if (y->>'t')::numeric > (x->>'t')::numeric then x := y;
      elsif (y->>'t')::numeric = (x->>'t')::numeric and (y->>'e') = '' then x := y;  -- 같은 시각이면 취소 우선
      end if;
    end if;
    if x is not null then
      rx := rx || jsonb_build_object(k, x);
    end if;
  end loop;

  if rx = '{}'::jsonb then return win - 'reactions'; end if;
  return jsonb_set(win, '{reactions}', rx);
end;
$fn$;

-- 채팅 여러 건을 합쳐 넣는다(앱·옮기기가 함께 쓰는 내부 함수 — anon은 직접 못 부름).
-- 바뀐 행만 새 번호를 받는다. 받지 않은 채팅은 seq·data를 null로 돌려준다.
create or replace function public.dory_notes_apply(p_room text, p_notes jsonb)
returns table (id text, seq bigint, data jsonb, head bigint)
language plpgsql
security definer
set search_path = public
as $fn$
#variable_conflict use_column
declare
  v_head bigint;
  n      jsonb;
  v_id   text;
  v_old  jsonb;
  v_new  jsonb;
  v_seq  bigint;
  v_ids  text[] := '{}';
  v_seqs bigint[] := '{}';
  v_data jsonb[] := '{}';
begin
  if p_room is null or btrim(p_room) = '' then
    raise exception 'dory: room is required' using errcode = '22023';
  end if;
  if p_notes is null or jsonb_typeof(p_notes) <> 'array' then
    raise exception 'dory: notes array is required' using errcode = '22023';
  end if;
  if jsonb_array_length(p_notes) > 600 then
    raise exception 'dory: too many notes' using errcode = '22023';
  end if;

  insert into public.couple_chat (room) values (p_room) on conflict (room) do nothing;
  select c.head into v_head from public.couple_chat c where c.room = p_room for update;

  for n in select value from jsonb_array_elements(p_notes) loop
    v_id := case when jsonb_typeof(n) = 'object' and jsonb_typeof(n->'id') = 'string' then n->>'id' else null end;
    if v_id is null or btrim(v_id) = '' or length(v_id) > 40
       or coalesce(public.dory_jnum(n->'createdAt'), 0) <= 0
       or coalesce(public.dory_jnum(n->'updatedAt'), 0) <= 0
       or octet_length(n::text) > 16384
       or position('"data:' in n::text) > 0 then
      v_ids := v_ids || coalesce(v_id, ''); v_seqs := v_seqs || null::bigint; v_data := v_data || null::jsonb;
      continue;
    end if;

    select cn.data, cn.seq into v_old, v_seq from public.couple_notes cn where cn.room = p_room and cn.id = v_id;
    v_new := public.dory_note_merge(v_old, n);
    if v_old is null or v_new <> v_old then
      v_head := v_head + 1;
      v_seq := v_head;
      insert into public.couple_notes as cn (room, id, seq, created_at, updated_at, deleted, data)
      values (p_room, v_id, v_seq,
              floor(public.dory_jnum(v_new->'createdAt'))::bigint,
              floor(public.dory_jnum(v_new->'updatedAt'))::bigint,
              coalesce((v_new->'deleted') = 'true'::jsonb, false), v_new)
      on conflict (room, id) do update
        set seq = excluded.seq, created_at = excluded.created_at, updated_at = excluded.updated_at,
            deleted = excluded.deleted, data = excluded.data;
    end if;
    v_ids := v_ids || v_id; v_seqs := v_seqs || v_seq; v_data := v_data || v_new;
  end loop;

  update public.couple_chat c set head = v_head, updated_at = now() where c.room = p_room and c.head <> v_head;

  return query select u.i, u.s, u.d, v_head from unnest(v_ids, v_seqs, v_data) as u(i, s, d);
end;
$fn$;

-- 앱: 채팅 올리기(한 번에 100건까지)
create or replace function public.dory_put_notes(p_room text, p_notes jsonb)
returns table (id text, seq bigint, data jsonb, head bigint)
language plpgsql
security definer
set search_path = public
as $fn$
begin
  if p_notes is not null and jsonb_typeof(p_notes) = 'array' and jsonb_array_length(p_notes) > 100 then
    raise exception 'dory: too many notes' using errcode = '22023';
  end if;
  return query select * from public.dory_notes_apply(p_room, p_notes);
end;
$fn$;

-- 앱: 채팅 받기
--  · p_after > 0 : 그 번호 이후에 바뀐 행만 번호 순으로(최대 p_limit). 다 못 받았으면 마지막 seq로 다시 부른다.
--  · p_after = 0 : 처음 받기 — 최근 채팅 p_limit건(지운 기록 포함)과 지금 head.
--  · 행이 하나도 없으면 이 방은 아직 채팅 표가 없다(옮기기 전). 바뀐 것이 없으면 id가 null인 한 행
--    (head·chat_read만)을 돌려준다. 한 문장이라 head와 행은 같은 시점의 값이다.
create or replace function public.dory_get_notes(p_room text, p_after bigint default 0, p_limit int default 300)
returns table (id text, seq bigint, data jsonb, head bigint, chat_read jsonb)
language plpgsql
stable
security definer
set search_path = public
as $fn$
#variable_conflict use_column
declare
  v_lim int := least(greatest(coalesce(p_limit, 300), 1), 600);
begin
  if p_room is null or btrim(p_room) = '' then
    raise exception 'dory: room is required' using errcode = '22023';
  end if;
  return query
    with c as (
      select ch.head, ch.chat_read from public.couple_chat ch where ch.room = p_room
    ), r as (
      (select cn.id, cn.seq, cn.data, cn.seq as ord
         from public.couple_notes cn
        where coalesce(p_after, 0) > 0 and cn.room = p_room and cn.seq > p_after
        order by cn.seq asc
        limit v_lim)
      union all
      (select cn.id, cn.seq, cn.data, cn.created_at as ord
         from public.couple_notes cn
        where coalesce(p_after, 0) <= 0 and cn.room = p_room
        order by cn.created_at desc
        limit v_lim)
    )
    select r.id, r.seq, r.data, c.head, c.chat_read
      from c left join r on true
     order by r.ord asc nulls last;
end;
$fn$;

-- 앱: 위로 올려 예전 채팅 더 보기(채팅 표 + 예전 보관함, 지운 것은 빼고 최신순)
create or replace function public.dory_get_notes_before(p_room text, p_before bigint, p_limit int default 100)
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
    select u.data from (
      select cn.data, cn.created_at
        from public.couple_notes cn
       where cn.room = p_room and not cn.deleted
         and cn.created_at < coalesce(p_before, 9223372036854775807)
      union all
      select a.data, a.created_at
        from public.couple_board_notes_archive a
       where a.room = p_room
         and a.created_at < coalesce(p_before, 9223372036854775807)
         and not exists (select 1 from public.couple_notes cn2 where cn2.room = a.room and cn2.id = a.id)
    ) u
    order by u.created_at desc
    limit least(greatest(coalesce(p_limit, 100), 1), 200);
end;
$fn$;

-- 앱: 읽음 표시(앞으로만 옮긴다). 바뀌면 head를 올려 상대 폰이 가볍게 알아챈다.
create or replace function public.dory_mark_read(p_room text, p_user text, p_at bigint)
returns table (head bigint, chat_read jsonb)
language plpgsql
security definer
set search_path = public
as $fn$
#variable_conflict use_column
declare
  v_head bigint;
  v_read jsonb;
  v_max  bigint := (extract(epoch from now()) * 1000)::bigint + 86400000;
begin
  if p_room is null or btrim(p_room) = '' then
    raise exception 'dory: room is required' using errcode = '22023';
  end if;
  if p_user is null or btrim(p_user) = '' or length(p_user) > 20 then
    raise exception 'dory: user is required' using errcode = '22023';
  end if;
  insert into public.couple_chat (room) values (p_room) on conflict (room) do nothing;
  select c.head, c.chat_read into v_head, v_read from public.couple_chat c where c.room = p_room for update;
  if p_at is not null and p_at > 0 and p_at <= v_max
     and p_at > coalesce(public.dory_jnum(v_read->p_user), 0) then
    v_head := v_head + 1;
    v_read := v_read || jsonb_build_object(p_user, p_at);
    update public.couple_chat c set head = v_head, chat_read = v_read, updated_at = now() where c.room = p_room;
  end if;
  return query select v_head, v_read;
end;
$fn$;

-- 앱: 5초마다 하는 가벼운 확인을 한 번에(보드 시각 + 채팅 head). 약 100바이트.
create or replace function public.dory_get_stamps(p_room text)
returns table (updated_at timestamptz, chat_head bigint)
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
    select (select cb.updated_at from public.couple_board cb where cb.room = p_room),
           (select ch.head from public.couple_chat ch where ch.room = p_room);
end;
$fn$;

-- 옮기기: 보드 JSON의 채팅과 읽음 시각을 채팅 표로 합쳐 넣는다. 여러 번 불러도 안전하다
-- (이미 같은 채팅은 번호가 바뀌지 않는다). 앱이 처음 새 방식으로 켜질 때 부른다.
create or replace function public.dory_import_board_notes(p_room text)
returns table (changed int, head bigint)
language plpgsql
security definer
set search_path = public
as $fn$
#variable_conflict use_column
declare
  v_data    jsonb;
  v_before  bigint;
  v_notes   jsonb;
  v_changed int := 0;
  v_head    bigint;
  v_start   bigint;
  k text; v jsonb;
begin
  if p_room is null or btrim(p_room) = '' then
    raise exception 'dory: room is required' using errcode = '22023';
  end if;
  select cb.data into v_data from public.couple_board cb where cb.room = p_room;
  insert into public.couple_chat (room) values (p_room) on conflict (room) do nothing;
  select c.head into v_start from public.couple_chat c where c.room = p_room for update;
  if v_data is null then
    return query select 0, v_start;
    return;
  end if;

  v_before := case when jsonb_typeof(v_data->'notesArchive'->'before') = 'number'
                   then floor((v_data->'notesArchive'->>'before')::numeric)::bigint else 0 end;
  select coalesce(jsonb_agg(n), '[]'::jsonb) into v_notes
    from jsonb_array_elements(case when jsonb_typeof(v_data->'notes') = 'array' then v_data->'notes' else '[]'::jsonb end) n
   where jsonb_typeof(n) = 'object'
     and coalesce(public.dory_jnum(n->'createdAt'), 0) >= v_before;

  select max(a.head) into v_head from public.dory_notes_apply(p_room, v_notes) a;
  v_head := coalesce(v_head, v_start);
  v_changed := (v_head - v_start)::int;

  -- 보드의 읽음 시각도 사용자별로 더 늦은 값으로
  if jsonb_typeof(v_data->'chatRead') = 'object' then
    for k, v in select key, value from jsonb_each(v_data->'chatRead') loop
      if public.dory_jnum(v) > 0 and length(k) <= 20 then
        perform public.dory_mark_read(p_room, k, floor(public.dory_jnum(v))::bigint);
      end if;
    end loop;
  end if;

  update public.couple_chat c set migrated_at = coalesce(c.migrated_at, now()) where c.room = p_room
  returning c.head into v_head;
  return query select v_changed, v_head;
end;
$fn$;

-- 되돌리기(관리자용, SQL Editor에서만): 앱을 v1.8.78 이하로 되돌렸을 때 채팅 표의 최근 채팅과 읽음 시각을
-- 보드 JSON으로 다시 넣는다. 앱(anon)은 부를 수 없다.
--    select * from public.dory_restore_board_notes('방코드');
create or replace function public.dory_restore_board_notes(p_room text, p_keep int default 500)
returns table (restored int, updated_at timestamptz)
language plpgsql
security definer
set search_path = public
as $fn$
#variable_conflict use_column
declare
  v_notes jsonb;
  v_read  jsonb;
  v_n     int;
  v_stamp timestamptz;
begin
  if p_room is null or btrim(p_room) = '' then
    raise exception 'dory: room is required' using errcode = '22023';
  end if;
  select coalesce(jsonb_agg(t.data order by t.created_at), '[]'::jsonb), count(*)
    into v_notes, v_n
    from (select cn.data, cn.created_at from public.couple_notes cn
           where cn.room = p_room
           order by cn.created_at desc
           limit greatest(coalesce(p_keep, 500), 1)) t;
  select coalesce(c.chat_read, '{}'::jsonb) into v_read from public.couple_chat c where c.room = p_room;
  update public.couple_board as cb
     set data = jsonb_set(jsonb_set(cb.data, '{notes}', v_notes), '{chatRead}',
                          coalesce(cb.data->'chatRead', '{}'::jsonb) || coalesce(v_read, '{}'::jsonb)),
         updated_at = now()
   where cb.room = p_room
  returning cb.updated_at into v_stamp;
  return query select v_n, v_stamp;
end;
$fn$;

revoke all on function public.dory_jnum(jsonb) from public;
revoke all on function public.dory_reaction(jsonb) from public;
revoke all on function public.dory_note_merge(jsonb, jsonb) from public;
revoke all on function public.dory_notes_apply(text, jsonb) from public;
revoke all on function public.dory_put_notes(text, jsonb) from public;
revoke all on function public.dory_get_notes(text, bigint, int) from public;
revoke all on function public.dory_get_notes_before(text, bigint, int) from public;
revoke all on function public.dory_mark_read(text, text, bigint) from public;
revoke all on function public.dory_get_stamps(text) from public;
revoke all on function public.dory_import_board_notes(text) from public;
revoke all on function public.dory_restore_board_notes(text, int) from public;

grant execute on function public.dory_put_notes(text, jsonb) to anon, authenticated;
grant execute on function public.dory_get_notes(text, bigint, int) to anon, authenticated;
grant execute on function public.dory_get_notes_before(text, bigint, int) to anon, authenticated;
grant execute on function public.dory_mark_read(text, text, bigint) to anon, authenticated;
grant execute on function public.dory_get_stamps(text) to anon, authenticated;
grant execute on function public.dory_import_board_notes(text) to anon, authenticated;
grant execute on function public.dory_notes_apply(text, jsonb) to service_role;

--  확인:
--    select * from public.dory_import_board_notes('테스트-방');
--    select id, seq, head from public.dory_get_notes('테스트-방', 0, 5);
--    select * from public.dory_get_stamps('테스트-방');

-- ============================================================
-- 14) 사진 저장 공간 사용량 (v1.8.80) ---------------------------
--  설정 화면에 '사진 저장 공간 120MB / 1GB'를 보여 주려고, board-photos 버킷의 합계만 돌려줍니다.
--  · 파일 목록·이름은 돌려주지 않습니다(합계 크기와 개수만).
--  · storage.objects의 metadata.size(바이트)를 더합니다. 무료 플랜 저장 공간은 1GB입니다.
create or replace function public.dory_photo_usage()
returns table (bytes bigint, files bigint)
language sql
stable
security definer
set search_path = public, storage
as $fn$
  select coalesce(sum(case when (o.metadata->>'size') ~ '^[0-9]+$' then (o.metadata->>'size')::bigint else 0 end), 0)::bigint,
         count(*)::bigint
    from storage.objects o
   where o.bucket_id = 'board-photos';
$fn$;

revoke all on function public.dory_photo_usage() from public;
grant execute on function public.dory_photo_usage() to anon, authenticated;

--  확인: select * from public.dory_photo_usage();

-- ============================================================
-- 15) 관리자: 방 목록·보기·삭제 (v1.8.81) ------------------------
--  설정 화면의 '관리자' 칸이 부르는 함수들입니다. anon 키만으로는 아무것도 할 수 없고,
--  관리자 비밀 문구가 맞을 때만 동작합니다(서버에는 문구의 SHA-256만 저장).
--  · 비밀 문구 정하기(한 번, SQL Editor에서 직접 — 문구는 채팅·파일에 남기지 마세요):
--      insert into public.dory_admin (id, key_hash)
--      values (1, encode(sha256(convert_to('여기에-긴-비밀-문구', 'UTF8')), 'hex'))
--      on conflict (id) do update set key_hash = excluded.key_hash, fails = 0, locked_until = null;
--  · 10번 틀리면 15분 동안 잠깁니다(맞는 문구도 거절).
--  · 방을 지우면 그 방의 보드·채팅·보관함·푸시 구독·알림 기록이 지워집니다.
--    사진 파일은 cleanup-photos가 7일 뒤 '안 쓰는 사진'으로 정리합니다.
--    그 방을 쓰던 폰이 다시 열리면 그 폰에 남은 내용으로 방이 다시 생길 수 있습니다.

create table if not exists public.dory_admin (
  id           int         primary key check (id = 1),
  key_hash     text        not null,
  fails        int         not null default 0,
  locked_until timestamptz
);
alter table public.dory_admin enable row level security;
revoke all on public.dory_admin from anon, authenticated;

-- 비밀 문구 확인(내부용). 틀린 횟수를 남겨야 하므로 예외를 던지지 않고 true/false로 돌려준다.
create or replace function public.dory_admin_auth(p_key text)
returns boolean
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_row public.dory_admin%rowtype;
begin
  select * into v_row from public.dory_admin where id = 1 for update;
  if not found or p_key is null or length(p_key) < 8 or length(p_key) > 200 then
    return false;
  end if;
  if v_row.locked_until is not null and v_row.locked_until > now() then
    return false;
  end if;
  if encode(sha256(convert_to(p_key, 'UTF8')), 'hex') = v_row.key_hash then
    if v_row.fails <> 0 or v_row.locked_until is not null then
      update public.dory_admin set fails = 0, locked_until = null where id = 1;
    end if;
    return true;
  end if;
  update public.dory_admin
     set fails = case when v_row.fails + 1 >= 10 then 0 else v_row.fails + 1 end,
         locked_until = case when v_row.fails + 1 >= 10 then now() + interval '15 minutes' else null end
   where id = 1;
  return false;
end;
$fn$;

-- 앱: 비밀 문구 확인(설정의 관리자 칸 열기)
create or replace function public.dory_admin_login(p_key text)
returns table (ok boolean, locked boolean)
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_ok boolean;
begin
  v_ok := public.dory_admin_auth(p_key);
  return query select v_ok,
    coalesce((select a.locked_until > now() from public.dory_admin a where a.id = 1), false);
end;
$fn$;

-- 앱: 방 목록(보드가 있는 방 + 채팅만 있는 방). 문구가 틀리면 행이 없다.
create or replace function public.dory_admin_rooms(p_key text)
returns table (room text, updated_at timestamptz, updated_by text, versions jsonb, board_bytes int,
               todos int, plans int, anniversaries int, chats bigint, last_chat_at bigint, devices bigint)
language plpgsql
security definer
set search_path = public
as $fn$
#variable_conflict use_column
begin
  if not public.dory_admin_auth(p_key) then
    return;
  end if;
  return query
    with r as (
      select cb.room from public.couple_board cb
      union select ch.room from public.couple_chat ch
    )
    select r.room, cb.updated_at, cb.updated_by,
           coalesce(cb.data->'versions', '{}'::jsonb),
           coalesce(octet_length(cb.data::text), 0),
           coalesce((select count(*) from jsonb_array_elements(case when jsonb_typeof(cb.data->'shopping') = 'array' then cb.data->'shopping' else '[]'::jsonb end) x
                      where coalesce((x->'deleted') = 'true'::jsonb, false) = false), 0)::int,
           coalesce((select count(*) from jsonb_array_elements(case when jsonb_typeof(cb.data->'plans') = 'array' then cb.data->'plans' else '[]'::jsonb end) x
                      where coalesce((x->'deleted') = 'true'::jsonb, false) = false), 0)::int,
           coalesce((select count(*) from jsonb_array_elements(case when jsonb_typeof(cb.data->'anniversaries') = 'array' then cb.data->'anniversaries' else '[]'::jsonb end) x
                      where coalesce((x->'deleted') = 'true'::jsonb, false) = false), 0)::int,
           (select count(*) from public.couple_notes cn where cn.room = r.room and not cn.deleted)
             + coalesce((select count(*) from jsonb_array_elements(case when jsonb_typeof(cb.data->'notes') = 'array' then cb.data->'notes' else '[]'::jsonb end) x
                          where coalesce((x->'deleted') = 'true'::jsonb, false) = false
                            and not exists (select 1 from public.couple_notes cn2 where cn2.room = r.room and cn2.id = x->>'id')), 0),
           greatest((select max(cn.created_at) from public.couple_notes cn where cn.room = r.room and not cn.deleted),
                    (select max(floor(public.dory_jnum(x->'createdAt'))::bigint)
                       from jsonb_array_elements(case when jsonb_typeof(cb.data->'notes') = 'array' then cb.data->'notes' else '[]'::jsonb end) x)),
           (select count(*) from public.push_subscriptions ps where ps.room = r.room)
      from r left join public.couple_board cb on cb.room = r.room
     order by cb.updated_at desc nulls last, r.room;
end;
$fn$;

-- 앱: 방 하나 보기(읽기 전용) — 보드 JSON과 최근 채팅 p_limit개(채팅 표 + 보드에 남은 채팅)
create or replace function public.dory_admin_room(p_key text, p_room text, p_limit int default 50)
returns table (data jsonb, notes jsonb)
language plpgsql
security definer
set search_path = public
as $fn$
#variable_conflict use_column
begin
  if not public.dory_admin_auth(p_key) then
    return;
  end if;
  return query
    select coalesce((select cb.data - 'notes' from public.couple_board cb where cb.room = p_room), '{}'::jsonb),
           coalesce((
             select jsonb_agg(u.d order by u.t)
               from (select n.d, n.t from (
                       select cn.data as d, cn.created_at as t from public.couple_notes cn
                        where cn.room = p_room and not cn.deleted
                       union all
                       select x as d, floor(public.dory_jnum(x->'createdAt'))::bigint as t
                         from public.couple_board cb2,
                              jsonb_array_elements(case when jsonb_typeof(cb2.data->'notes') = 'array' then cb2.data->'notes' else '[]'::jsonb end) x
                        where cb2.room = p_room
                          and coalesce((x->'deleted') = 'true'::jsonb, false) = false
                          and not exists (select 1 from public.couple_notes cn3 where cn3.room = p_room and cn3.id = x->>'id')
                     ) n
                     order by n.t desc nulls last
                     limit least(greatest(coalesce(p_limit, 50), 1), 200)) u
           ), '[]'::jsonb);
end;
$fn$;

-- 앱: 방 지우기. p_confirm에 방 코드를 한 번 더 넣어야 한다. 문구가 틀리면 ok = false.
create or replace function public.dory_admin_delete_room(p_key text, p_room text, p_confirm text)
returns table (ok boolean, deleted jsonb)
language plpgsql
security definer
set search_path = public
as $fn$
#variable_conflict use_column
declare
  n_board int; n_chat int; n_notes int; n_arch int; n_push int; n_log int; n_pp int;
begin
  if p_room is null or btrim(p_room) = '' or p_confirm is distinct from p_room then
    return query select false, '{}'::jsonb;
    return;
  end if;
  if not public.dory_admin_auth(p_key) then
    return query select false, '{}'::jsonb;
    return;
  end if;
  delete from public.couple_notes where room = p_room;               get diagnostics n_notes = row_count;
  delete from public.couple_chat where room = p_room;                get diagnostics n_chat = row_count;
  delete from public.couple_board_notes_archive where room = p_room; get diagnostics n_arch = row_count;
  delete from public.push_subscriptions where room = p_room;         get diagnostics n_push = row_count;
  delete from public.todo_reminder_log where room = p_room;          get diagnostics n_log = row_count;
  delete from public.push_photos where room = p_room;                get diagnostics n_pp = row_count;
  delete from public.couple_board where room = p_room;               get diagnostics n_board = row_count;
  return query select true, jsonb_build_object('board', n_board, 'chat', n_chat, 'notes', n_notes, 'archive', n_arch,
                                                'push', n_push, 'reminders', n_log, 'push_photos', n_pp);
end;
$fn$;

revoke all on function public.dory_admin_auth(text) from public;
revoke all on function public.dory_admin_login(text) from public;
revoke all on function public.dory_admin_rooms(text) from public;
revoke all on function public.dory_admin_room(text, text, int) from public;
revoke all on function public.dory_admin_delete_room(text, text, text) from public;
grant execute on function public.dory_admin_login(text) to anon, authenticated;
grant execute on function public.dory_admin_rooms(text) to anon, authenticated;
grant execute on function public.dory_admin_room(text, text, int) to anon, authenticated;
grant execute on function public.dory_admin_delete_room(text, text, text) to anon, authenticated;

-- 16) 허용한 방만 쓰기 (v1.8.82) -----------------------------------
--  앱 안에 주소와 공개 키가 들어 있어 누구든 새 방 이름으로 저장할 수 있습니다.
--  이 절을 실행하면 '허용한 방' 목록에 있는 방만 저장(보드·채팅·보관함·알림 구독·사진 알림)할 수 있습니다.
--  · 목록이 비어 있는 동안에는 지금처럼 모든 방이 열려 있습니다(실행만 해서는 아무것도 막히지 않음).
--  · 설정 > 관리자 칸에서 지금 쓰는 방의 '이 방만 허용'을 누르면 그때부터 다른 방은 저장이 거절됩니다.
--  · 사진 파일 올리기(upload-photo, FN_VERSION v1.8.82)도 같은 목록으로 거절합니다.
--  · 읽기·지우기는 막지 않습니다(관리자 삭제, 정리 작업은 그대로).

create table if not exists public.dory_allowed_rooms (
  room       text        primary key,
  created_at timestamptz not null default now()
);
alter table public.dory_allowed_rooms enable row level security;
revoke all on public.dory_allowed_rooms from anon, authenticated;
grant select on public.dory_allowed_rooms to service_role;

-- 목록이 비어 있으면 모두 허용, 아니면 목록에 있는 방만 허용
create or replace function public.dory_room_allowed(p_room text)
returns boolean
language sql
stable
security definer
set search_path = public
as $fn$
  select not exists (select 1 from public.dory_allowed_rooms)
      or exists (select 1 from public.dory_allowed_rooms a where a.room = p_room);
$fn$;

-- 표에 새 행을 넣거나 고칠 때 방을 확인한다(모든 쓰기 함수가 이 표들을 지나간다)
create or replace function public.dory_room_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $fn$
begin
  if not public.dory_room_allowed(new.room) then
    raise exception 'dory: blocked room' using errcode = 'P0001', hint = 'room is not on the allowed list';
  end if;
  return new;
end;
$fn$;

drop trigger if exists trg_dory_room_guard on public.couple_board;
create trigger trg_dory_room_guard before insert or update on public.couple_board
  for each row execute function public.dory_room_guard();
drop trigger if exists trg_dory_room_guard on public.couple_chat;
create trigger trg_dory_room_guard before insert or update on public.couple_chat
  for each row execute function public.dory_room_guard();
drop trigger if exists trg_dory_room_guard on public.couple_notes;
create trigger trg_dory_room_guard before insert or update on public.couple_notes
  for each row execute function public.dory_room_guard();
drop trigger if exists trg_dory_room_guard on public.couple_board_notes_archive;
create trigger trg_dory_room_guard before insert or update on public.couple_board_notes_archive
  for each row execute function public.dory_room_guard();
drop trigger if exists trg_dory_room_guard on public.push_subscriptions;
create trigger trg_dory_room_guard before insert or update on public.push_subscriptions
  for each row execute function public.dory_room_guard();
drop trigger if exists trg_dory_room_guard on public.push_photos;
create trigger trg_dory_room_guard before insert or update on public.push_photos
  for each row execute function public.dory_room_guard();

-- 앱(관리자): 허용한 방 목록. 문구가 틀리면 ok = false.
create or replace function public.dory_admin_allowed(p_key text)
returns table (ok boolean, rooms jsonb)
language plpgsql
security definer
set search_path = public
as $fn$
#variable_conflict use_column
begin
  if not public.dory_admin_auth(p_key) then
    return query select false, '[]'::jsonb;
    return;
  end if;
  return query select true, coalesce((select jsonb_agg(a.room order by a.created_at, a.room) from public.dory_allowed_rooms a), '[]'::jsonb);
end;
$fn$;

-- 앱(관리자): 방 허용/해제. 목록이 비면 다시 모든 방이 열린다.
-- (우리 방이 막히지 않게, 처음 허용은 앱에서 '지금 쓰는 방'만 누를 수 있다)
create or replace function public.dory_admin_allow_room(p_key text, p_room text, p_allow boolean)
returns table (ok boolean, rooms jsonb)
language plpgsql
security definer
set search_path = public
as $fn$
#variable_conflict use_column
begin
  if p_room is null or btrim(p_room) = '' or length(p_room) > 40 then
    return query select false, '[]'::jsonb;
    return;
  end if;
  if not public.dory_admin_auth(p_key) then
    return query select false, '[]'::jsonb;
    return;
  end if;
  if p_allow then
    insert into public.dory_allowed_rooms (room) values (p_room) on conflict (room) do nothing;
  else
    delete from public.dory_allowed_rooms where room = p_room;
  end if;
  return query select true, coalesce((select jsonb_agg(a.room order by a.created_at, a.room) from public.dory_allowed_rooms a), '[]'::jsonb);
end;
$fn$;

revoke all on function public.dory_room_allowed(text) from public;
revoke all on function public.dory_room_guard() from public;
revoke all on function public.dory_admin_allowed(text) from public;
revoke all on function public.dory_admin_allow_room(text, text, boolean) from public;
grant execute on function public.dory_room_allowed(text) to service_role;
grant execute on function public.dory_admin_allowed(text) to anon, authenticated;
grant execute on function public.dory_admin_allow_room(text, text, boolean) to anon, authenticated;

-- ============================================================
-- 17) 두 사람의 알림 등록 상태 (v1.8.93) ----------------------------
--  설정 > '상태 한눈에'의 '상대 알림' 줄이 부릅니다.
--  · 이 방에 사람별로 알림 받는 기기가 몇 대이고, 가장 최근에 언제 확인됐는지만 돌려줍니다.
--  · 기기 주소(endpoint)·키는 돌려주지 않습니다.
--  · 앱은 켤 때 하루 한 번 자기 구독을 다시 저장(dory_upsert_push_sub)하므로 updated_at이 '마지막 확인'입니다.
--    알림 발송이 410(만료)로 실패해 구독이 지워지면 기기 수가 0이 됩니다.
create or replace function public.dory_push_status(p_room text)
returns table (user_name text, devices integer, last_at timestamptz)
language sql
stable
security definer
set search_path = public
as $fn$
  select coalesce(ps.user_name, '') as user_name,
         count(*)::integer as devices,
         max(ps.updated_at) as last_at
    from public.push_subscriptions ps
   where p_room is not null and btrim(p_room) <> '' and ps.room = p_room
   group by coalesce(ps.user_name, '')
   order by 1;
$fn$;

revoke all on function public.dory_push_status(text) from public;
grant execute on function public.dory_push_status(text) to anon, authenticated;

--  확인: select * from public.dory_push_status('mogo-dori');

-- ============================================================
-- 18) 오늘의 질문 답 (v1.9.1) ------------------------------------
--  채팅 탭 '오늘의 질문'에 두 사람이 쓴 답을 한 행씩 둡니다(방·날짜·사람).
--  · 질문 목록과 '오늘 무슨 질문인지'는 앱(core.js dailyQuestion)이 날짜로 정합니다. 서버는 답만 둡니다.
--  · 내가 그날 답하기 전에는 상대 답 글을 돌려주지 않습니다(answered = true만). 답하면 그날 두 답을 바로 돌려줍니다.
--  · 앱은 '마지막으로 받은 시각 이후에 바뀐 행'만 받습니다(dory_answers_since) — 보드 JSON에 넣지 않아 전송량이 늘지 않습니다.
--  · 앱(anon)은 표에 직접 접근하지 못하고 아래 dory_* 함수만 부릅니다. 허용한 방(16절) 규칙도 그대로 따릅니다.
--  · 방을 지우면(couple_board 행 삭제, 15절 관리자 삭제 포함) 그 방의 답도 함께 지웁니다.

create table if not exists public.couple_answers (
  room       text        not null,
  day        date        not null,
  user_name  text        not null check (user_name in ('모고도리', '도리')),
  qid        text        not null default '' check (length(qid) <= 20),
  answer     text        not null check (length(answer) between 1 and 500),
  heart      boolean     not null default false,   -- 상대가 이 답에 하트를 눌렀나
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (room, day, user_name)
);
create index if not exists couple_answers_room_updated_idx on public.couple_answers (room, updated_at);

alter table public.couple_answers enable row level security;
revoke all on public.couple_answers from anon, authenticated;
grant select, insert, update, delete on public.couple_answers to service_role;

drop trigger if exists trg_dory_room_guard on public.couple_answers;
create trigger trg_dory_room_guard before insert or update on public.couple_answers
  for each row execute function public.dory_room_guard();

-- 방(보드)을 지우면 답도 지운다
create or replace function public.dory_answers_drop_room()
returns trigger
language plpgsql
security definer
set search_path = public
as $fn$
begin
  delete from public.couple_answers where room = old.room;
  return old;
end;
$fn$;
drop trigger if exists trg_dory_answers_drop_room on public.couple_board;
create trigger trg_dory_answers_drop_room after delete on public.couple_board
  for each row execute function public.dory_answers_drop_room();

-- 바뀐 행 돌려주기(가린 답 포함). p_since가 없으면 처음부터.
create or replace function public.dory_answers_since(p_room text, p_user text, p_since timestamptz default null)
returns table (day date, user_name text, qid text, answer text, answered boolean, heart boolean, updated_at timestamptz)
language sql
stable
security definer
set search_path = public
as $fn$
  select a.day, a.user_name, a.qid,
         case when a.user_name = p_user
                or exists (select 1 from public.couple_answers m
                            where m.room = a.room and m.day = a.day and m.user_name = p_user)
              then a.answer end,
         true, a.heart, a.updated_at
    from public.couple_answers a
   where p_room is not null and btrim(p_room) <> '' and a.room = p_room
     and (p_since is null or a.updated_at > p_since)
   order by a.updated_at, a.day, a.user_name
   limit 1000;
$fn$;

-- 답 쓰기·고치기. 그날의 두 행(이제 가리지 않음)을 돌려준다.
create or replace function public.dory_answer_save(p_room text, p_day date, p_user text, p_qid text, p_answer text)
returns table (day date, user_name text, qid text, answer text, answered boolean, heart boolean, updated_at timestamptz)
language plpgsql
security definer
set search_path = public
as $fn$
#variable_conflict use_column
declare
  v text := btrim(coalesce(p_answer, ''));
  today date := (now() at time zone 'Asia/Seoul')::date;
begin
  if p_room is null or btrim(p_room) = '' or length(p_room) > 40 then
    raise exception 'dory: room' using errcode = 'P0001';
  end if;
  if p_user is null or p_user not in ('모고도리', '도리') then
    raise exception 'dory: user' using errcode = 'P0001';
  end if;
  if v = '' or length(v) > 500 then
    raise exception 'dory: answer' using errcode = 'P0001';
  end if;
  if p_day is null or p_day < date '2026-01-01' or p_day > today + 1 then
    raise exception 'dory: day' using errcode = 'P0001';
  end if;
  insert into public.couple_answers as a (room, day, user_name, qid, answer)
  values (p_room, p_day, p_user, left(coalesce(p_qid, ''), 20), v)
  on conflict (room, day, user_name) do update
     set answer = excluded.answer, qid = excluded.qid, updated_at = now();
  return query
    select a.day, a.user_name, a.qid, a.answer, true, a.heart, a.updated_at
      from public.couple_answers a
     where a.room = p_room and a.day = p_day
     order by a.user_name;
end;
$fn$;

-- 상대 답에 하트(켜기·끄기). 자기 답에는 못 누르고, 내가 그날 답한 뒤에만 누를 수 있다.
create or replace function public.dory_answer_heart(p_room text, p_day date, p_user text, p_on boolean)
returns table (day date, user_name text, qid text, answer text, answered boolean, heart boolean, updated_at timestamptz)
language plpgsql
security definer
set search_path = public
as $fn$
#variable_conflict use_column
begin
  if p_user is null or p_user not in ('모고도리', '도리') then
    raise exception 'dory: user' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.couple_answers m where m.room = p_room and m.day = p_day and m.user_name = p_user) then
    return;
  end if;
  update public.couple_answers a
     set heart = coalesce(p_on, false), updated_at = now()
   where a.room = p_room and a.day = p_day and a.user_name <> p_user and a.heart is distinct from coalesce(p_on, false);
  return query
    select a.day, a.user_name, a.qid, a.answer, true, a.heart, a.updated_at
      from public.couple_answers a
     where a.room = p_room and a.day = p_day
     order by a.user_name;
end;
$fn$;

revoke all on function public.dory_answers_drop_room() from public;
revoke all on function public.dory_answers_since(text, text, timestamptz) from public;
revoke all on function public.dory_answer_save(text, date, text, text, text) from public;
revoke all on function public.dory_answer_heart(text, date, text, boolean) from public;
grant execute on function public.dory_answers_since(text, text, timestamptz) to anon, authenticated;
grant execute on function public.dory_answer_save(text, date, text, text, text) to anon, authenticated;
grant execute on function public.dory_answer_heart(text, date, text, boolean) to anon, authenticated;

--  확인: select * from public.dory_answers_since('mogo-dori', '모고도리', null);

-- 19) 미니게임 점수 (v1.9.4) ------------------------------------
--  채팅 탭 '미니게임'에서 두 사람이 날마다 게임별 최고 점수를 겨룹니다.
--  · 한 행 = 방·날짜·사람·게임의 그날 최고 점수. 더 높을 때만 바뀝니다(앱도 최고 기록을 넘을 때만 보냅니다).
--  · 게임 규칙·누가 이겼는지·전적은 앱(core.js)이 이 행들로 셉니다. 서버는 점수만 둡니다.
--  · 앱은 '마지막으로 받은 시각 이후에 바뀐 행'만 받습니다(dory_scores_since) — 보드 JSON에 넣지 않아 전송량이 늘지 않습니다.
--  · 앱(anon)은 표에 직접 접근하지 못하고 아래 dory_* 함수만 부릅니다. 허용한 방(16절) 규칙도 그대로 따릅니다.
--  · 방을 지우면(couple_board 행 삭제) 그 방의 점수도 함께 지웁니다.

create table if not exists public.couple_scores (
  room       text        not null,
  day        date        not null,
  user_name  text        not null check (user_name in ('모고도리', '도리')),
  game       text        not null check (game ~ '^[a-z]{2,12}$'),
  score      integer     not null check (score between 0 and 1000000),
  updated_at timestamptz not null default now(),
  primary key (room, day, user_name, game)
);
create index if not exists couple_scores_room_updated_idx on public.couple_scores (room, updated_at);

alter table public.couple_scores enable row level security;
revoke all on public.couple_scores from anon, authenticated;
grant select, insert, update, delete on public.couple_scores to service_role;

drop trigger if exists trg_dory_room_guard on public.couple_scores;
create trigger trg_dory_room_guard before insert or update on public.couple_scores
  for each row execute function public.dory_room_guard();

create or replace function public.dory_scores_drop_room()
returns trigger
language plpgsql
security definer
set search_path = public
as $fn$
begin
  delete from public.couple_scores where room = old.room;
  return old;
end;
$fn$;
drop trigger if exists trg_dory_scores_drop_room on public.couple_board;
create trigger trg_dory_scores_drop_room after delete on public.couple_board
  for each row execute function public.dory_scores_drop_room();

-- 바뀐 행 돌려주기. p_since가 없으면 처음부터.
create or replace function public.dory_scores_since(p_room text, p_since timestamptz default null)
returns table (day date, user_name text, game text, score integer, updated_at timestamptz)
language sql
stable
security definer
set search_path = public
as $fn$
  select s.day, s.user_name, s.game, s.score, s.updated_at
    from public.couple_scores s
   where p_room is not null and btrim(p_room) <> '' and s.room = p_room
     and (p_since is null or s.updated_at > p_since)
   order by s.updated_at, s.day, s.user_name, s.game
   limit 2000;
$fn$;

-- 점수 올리기. 그날 기록보다 높을 때만 바꾸고, 그날 그 게임의 두 행을 돌려준다.
-- 날짜는 한국 시각 어제~내일만(자정 무렵 폰 시계 차이 허용, 지난 날 기록 고치기 막기).
create or replace function public.dory_score_save(p_room text, p_day date, p_user text, p_game text, p_score integer)
returns table (day date, user_name text, game text, score integer, updated_at timestamptz)
language plpgsql
security definer
set search_path = public
as $fn$
#variable_conflict use_column
declare
  today date := (now() at time zone 'Asia/Seoul')::date;
begin
  if p_room is null or btrim(p_room) = '' or length(p_room) > 40 then
    raise exception 'dory: room' using errcode = 'P0001';
  end if;
  if p_user is null or p_user not in ('모고도리', '도리') then
    raise exception 'dory: user' using errcode = 'P0001';
  end if;
  if p_game is null or p_game !~ '^[a-z]{2,12}$' then
    raise exception 'dory: game' using errcode = 'P0001';
  end if;
  if p_score is null or p_score < 0 or p_score > 1000000 then
    raise exception 'dory: score' using errcode = 'P0001';
  end if;
  if p_day is null or p_day < today - 1 or p_day > today + 1 then
    raise exception 'dory: day' using errcode = 'P0001';
  end if;
  insert into public.couple_scores as s (room, day, user_name, game, score)
  values (p_room, p_day, p_user, p_game, p_score)
  on conflict (room, day, user_name, game) do update
     set score = excluded.score, updated_at = now()
   where s.score < excluded.score;
  return query
    select s.day, s.user_name, s.game, s.score, s.updated_at
      from public.couple_scores s
     where s.room = p_room and s.day = p_day and s.game = p_game
     order by s.user_name;
end;
$fn$;

revoke all on function public.dory_scores_drop_room() from public;
revoke all on function public.dory_scores_since(text, timestamptz) from public;
revoke all on function public.dory_score_save(text, date, text, text, integer) from public;
grant execute on function public.dory_scores_since(text, timestamptz) to anon, authenticated;
grant execute on function public.dory_score_save(text, date, text, text, integer) to anon, authenticated;

--  확인: select * from public.dory_scores_since('mogo-dori', null);


-- ============================================================
-- 20) 보안·전송량 손보기 (v1.9.46) ---------------------------------
--  · 할 일 알림 매분 반복 막기 → 위 12) 절을 다시 실행하세요(할 일도 지난 12시간 안의 알림만 봄).
--  · 보드 크기 제한: 보드 JSON이 2MB를 넘게 커지는 저장은 거절합니다.
--    이미 2MB가 넘는 방도 줄이거나 같은 크기로 저장하는 것은 됩니다(동기화가 멈추지 않게).
--    먼저 지금 크기를 보세요:  select room, pg_size_pretty(octet_length(data::text)::bigint) from public.couple_board;
--  · 허용한 방 확인(16절)을 오늘의 질문 답·게임 점수 표에도 겁니다(16절을 실행한 경우만).
--  이 절은 두 번 실행해도 됩니다.

create or replace function public.dory_board_size_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_new bigint := octet_length(coalesce(new.data, '{}'::jsonb)::text);
  v_old bigint := 0;
begin
  if v_new <= 2097152 then return new; end if;
  -- insert ... on conflict do update 는 insert 트리거부터 지나가므로, 그 방의 지금 크기와 비교한다
  if tg_op = 'UPDATE' then
    v_old := octet_length(coalesce(old.data, '{}'::jsonb)::text);
  else
    select octet_length(cb.data::text) into v_old from public.couple_board cb where cb.room = new.room;
  end if;
  if v_new > coalesce(v_old, 0) then
    raise exception 'dory: board too big' using errcode = 'P0001', hint = 'board json over 2MB';
  end if;
  return new;
end;
$fn$;
revoke all on function public.dory_board_size_guard() from public, anon, authenticated;

drop trigger if exists trg_dory_board_size on public.couple_board;
create trigger trg_dory_board_size before insert or update of data on public.couple_board
  for each row execute function public.dory_board_size_guard();

do $do$
begin
  if to_regprocedure('public.dory_room_guard()') is not null then
    if to_regclass('public.couple_answers') is not null then
      execute 'drop trigger if exists trg_dory_room_guard on public.couple_answers';
      execute 'create trigger trg_dory_room_guard before insert or update on public.couple_answers for each row execute function public.dory_room_guard()';
    end if;
    if to_regclass('public.couple_scores') is not null then
      execute 'drop trigger if exists trg_dory_room_guard on public.couple_scores';
      execute 'create trigger trg_dory_room_guard before insert or update on public.couple_scores for each row execute function public.dory_room_guard()';
    end if;
  end if;
end;
$do$;

--  20-b) 예약 작업에 비밀값 붙이기 (손으로 한 번, 비밀값은 저장소에 적지 마세요) ------
--  알림(send-due-reminders)·사진 정리(cleanup-photos) 함수는 앱의 공개 키로도 부를 수 있습니다.
--  v1.9.46 함수는 응답에 방 코드를 넣지 않지만, 예약 작업만 부를 수 있게 비밀값을 거는 것이 좋습니다.
--  순서(중간에 알림이 끊기지 않게):
--   ① 아래 SQL의 <CRON_SECRET>을 길고 무작위인 값으로 바꿔 실행(예약 작업이 헤더를 보내기 시작 — 함수는 아직 안 봄)
--   ② Supabase 대시보드 > Edge Functions > Secrets 에 REMINDER_CRON_SECRET, CLEANUP_CRON_SECRET 을 같은 값으로 저장
--   ③ 확인: 함수 주소를 GET으로 열면 has_cron_secret: true
--
-- select cron.alter_job(
--          job_id  := jobid,
--          command := replace(command, '''Authorization'',', '''x-cron-secret'', ''<CRON_SECRET>'', ''Authorization'','))
--   from cron.job
--  where jobname in ('dory-todo-reminders', 'dory-photo-cleanup')
--    and position('x-cron-secret' in command) = 0;
-- select jobname, position('x-cron-secret' in command) > 0 as has_secret from cron.job;
