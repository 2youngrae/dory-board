-- ============================================================
--  우리 보드 (couple-board) · Supabase 스키마 v1.8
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
--  앱은 로그인 없이 anon 키로 접근합니다. 그래서 "이 표에 한해" 읽기/쓰기를
--  허용하고, 나머지 데이터는 건드릴 수 없게 합니다.
alter table public.couple_board enable row level security;

drop policy if exists couple_board_read   on public.couple_board;
drop policy if exists couple_board_insert on public.couple_board;
drop policy if exists couple_board_update on public.couple_board;

create policy couple_board_read
  on public.couple_board for select
  to anon, authenticated
  using (true);

create policy couple_board_insert
  on public.couple_board for insert
  to anon, authenticated
  with check (true);

create policy couple_board_update
  on public.couple_board for update
  to anon, authenticated
  using (true)
  with check (true);

-- 삭제는 앱에서 쓰지 않습니다(항목 삭제는 deleted 표시). 필요하면 아래 주석 해제.
-- create policy couple_board_delete
--   on public.couple_board for delete
--   to anon, authenticated
--   using (true);

-- 4) 권한 ----------------------------------------------------
grant usage on schema public to anon, authenticated;
grant select, insert, update on public.couple_board to anon, authenticated;
-- Edge Function(예약 알림)이 보드를 읽어야 하므로 service_role 도 읽게 둡니다.
grant usage on schema public to service_role;
grant select on public.couple_board to service_role;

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

drop policy if exists push_subscriptions_read   on public.push_subscriptions;
drop policy if exists push_subscriptions_insert on public.push_subscriptions;
drop policy if exists push_subscriptions_update on public.push_subscriptions;
drop policy if exists push_subscriptions_delete on public.push_subscriptions;

create policy push_subscriptions_read
  on public.push_subscriptions for select
  to anon, authenticated
  using (true);

create policy push_subscriptions_insert
  on public.push_subscriptions for insert
  to anon, authenticated
  with check (true);

create policy push_subscriptions_update
  on public.push_subscriptions for update
  to anon, authenticated
  using (true)
  with check (true);

-- 알림 끄기는 이 기기 행을 지우는 일이라 삭제를 허용합니다(구독 정보만 들어 있음).
create policy push_subscriptions_delete
  on public.push_subscriptions for delete
  to anon, authenticated
  using (true);

grant select, insert, update, delete on public.push_subscriptions to anon, authenticated, service_role;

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
--  보안 참고 (꼭 읽어 주세요)
--  · anon 키는 공개 키입니다. 위 정책은 "couple_board 표만" 열어 두지만,
--    URL + anon 키 + 방 코드를 아는 사람은 이 보드를 읽고 쓸 수 있습니다.
--  · 그래서 방 코드는 추측하기 어렵게 만드세요.
--    예: mogo-dori → mogo-dori-7f3k9q
--    (두 분 폰의 ⚙️ 설정에 같은 값을 넣으면 됩니다.)
--  · 카드번호·비밀번호·주민번호 같은 민감 정보는 이 보드에 적지 마세요.
--  · push_subscriptions 에는 기기 구독 주소·공개 키만 들어갑니다(알림 내용·비밀번호 없음).
--  · push_photos 에는 알림에 붙일 사진 한 장이 1시간만 머물고, 32바이트 난수 토큰을
--    아는 쪽(푸시 서비스가 가져간 주소)만 볼 수 있습니다. anon 키로는 읽을 수 없습니다.
--  · 더 엄격하게 하려면 Supabase Auth 로 로그인을 붙이고 정책을
--    auth.uid() 기준으로 바꾸면 됩니다. (앱은 anon 키 방식만 지원)
-- ============================================================
