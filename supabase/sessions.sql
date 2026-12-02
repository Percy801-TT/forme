-- For Me：会话记录。请在 Supabase SQL Editor 中执行。
-- 对象存储桶 session-audio 由服务端在首次写入时创建。
-- 音频对象保留 90 天，过期后记录仍在，audio_url 清空。

create table if not exists public.sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  prompt text,
  script text,
  category_id text,
  scene_id text,
  duration_sec integer,
  voice_id text,
  music_id text,
  audio_url text,
  audio_bytes integer,
  saved_at timestamptz,
  downloaded_at timestamptz,
  play_position_sec integer default 0,
  created_at timestamptz not null default now()
);

create index if not exists sessions_user_created_idx
  on public.sessions (user_id, created_at desc);

alter table public.sessions enable row level security;

drop policy if exists "Users can view own sessions" on public.sessions;
create policy "Users can view own sessions"
  on public.sessions for select
  using (auth.uid() = user_id);

drop policy if exists "Users can insert own sessions" on public.sessions;
create policy "Users can insert own sessions"
  on public.sessions for insert
  with check (auth.uid() = user_id);

drop policy if exists "Users can update own sessions" on public.sessions;
create policy "Users can update own sessions"
  on public.sessions for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users can delete own sessions" on public.sessions;
create policy "Users can delete own sessions"
  on public.sessions for delete
  using (auth.uid() = user_id);
