-- ============================================================
--  우리 보드 (couple-board) · Supabase 스키마 v1.8.14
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

revoke all on function public.dory_get_board_stamp(text) from public;
revoke all on function public.dory_get_board(text) from public;
revoke all on function public.dory_upsert_board(text, jsonb, text) from public;
revoke all on function public.dory_upsert_push_sub(text, text, text, text, text) from public;
revoke all on function public.dory_delete_push_sub(text, text) from public;

grant execute on function public.dory_get_board_stamp(text) to anon, authenticated;
grant execute on function public.dory_get_board(text) to anon, authenticated;
grant execute on function public.dory_upsert_board(text, jsonb, text) to anon, authenticated;
grant execute on function public.dory_upsert_push_sub(text, text, text, text, text) to anon, authenticated;
grant execute on function public.dory_delete_push_sub(text, text) to anon, authenticated;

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
