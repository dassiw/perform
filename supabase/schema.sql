-- ============================================================================
-- Perform: Focus Timelapse — Supabase Database Schema, Storage & Realtime
-- Run this in your Supabase SQL Editor to provision all tables, RLS & buckets.
-- ============================================================================

create extension if not exists "pgcrypto";

-- 1. User Profiles
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text unique not null,
  display_name text not null,
  avatar_url text,
  bio text default '',
  weekly_goal_days int not null default 3,
  streak_weeks int not null default 0,
  longest_session_sec int not null default 0,
  total_study_sec int not null default 0,
  is_studying_live boolean not null default false,
  live_subject_name text,
  live_subject_color text,
  live_started_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. Custom Subject Tags
create table if not exists public.subject_tags (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  name_en text not null,
  name_ko text not null,
  color text not null default '#8CB369',
  created_at timestamptz not null default now()
);

-- 3. Study Sessions (Private by default unless visibility = 'friends' or 'public')
create table if not exists public.study_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  subject_id text not null,
  subject_name_en text not null,
  subject_name_ko text not null,
  subject_color text not null,
  note text default '',
  timer_mode text not null check (timer_mode in ('stopwatch', 'goal', 'pomodoro')),
  goal_duration_sec int,
  duration_sec int not null check (duration_sec >= 0),
  started_at timestamptz not null,
  ended_at timestamptz not null,
  camera_off boolean not null default false,
  pause_count int not null default 0,
  visibility text not null default 'private' check (visibility in ('private', 'friends', 'public', 'group')),
  group_id uuid,
  is_draft boolean not null default false,
  tagged_friend_ids text[] not null default '{}',
  edits jsonb not null default '{}'::jsonb,
  caption text default '',
  frame_urls text[] not null default '{}',
  video_url text,
  thumbnail_url text,
  created_at timestamptz not null default now()
);

create index if not exists idx_study_sessions_user_started
  on public.study_sessions(user_id, started_at desc);

create index if not exists idx_study_sessions_feed
  on public.study_sessions(visibility, created_at desc);

-- 4. Friendships
create table if not exists public.friendships (
  id uuid primary key default gen_random_uuid(),
  requester_id uuid not null references public.profiles(id) on delete cascade,
  addressee_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'accepted' check (status in ('pending', 'accepted')),
  created_at timestamptz not null default now(),
  unique (requester_id, addressee_id)
);

-- 5. Kudos (Likes on Study Sessions)
create table if not exists public.session_kudos (
  session_id uuid not null references public.study_sessions(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (session_id, user_id)
);

-- 6. Comments on Study Sessions
create table if not exists public.session_comments (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.study_sessions(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  body text not null,
  created_at timestamptz not null default now()
);

-- 7. Friend Nudges ("Remind friends to log a session")
create table if not exists public.nudges (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references public.profiles(id) on delete cascade,
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  message text not null default 'Time to lock in and film a session!',
  read_at timestamptz,
  created_at timestamptz not null default now()
);

-- 8. Public Subject Groups & Group Chat Messages
create table if not exists public.subject_groups (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null,
  name_en text not null,
  name_ko text not null,
  description_en text not null,
  description_ko text not null,
  color text not null default '#DFC467',
  active_count int not null default 0,
  member_count int not null default 1,
  created_at timestamptz not null default now()
);

create table if not exists public.group_members (
  group_id uuid not null references public.subject_groups(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (group_id, user_id)
);

create table if not exists public.group_messages (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.subject_groups(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  body text not null,
  created_at timestamptz not null default now()
);

-- ============================================================================
-- Row-Level Security (RLS)
-- ============================================================================
alter table public.profiles enable row level security;
alter table public.subject_tags enable row level security;
alter table public.study_sessions enable row level security;
alter table public.friendships enable row level security;
alter table public.session_kudos enable row level security;
alter table public.session_comments enable row level security;
alter table public.nudges enable row level security;
alter table public.subject_groups enable row level security;
alter table public.group_members enable row level security;
alter table public.group_messages enable row level security;

-- Profiles: readable by authenticated users, writable by owner
create policy "Profiles readable by everyone"
  on public.profiles for select using (true);
create policy "Users can insert own profile"
  on public.profiles for insert with check (auth.uid() = id);
create policy "Users can update own profile"
  on public.profiles for update using (auth.uid() = id);

-- Subject tags: owner access
create policy "Users manage own tags"
  on public.subject_tags for all using (auth.uid() = user_id);

-- Study sessions: owner sees all; others see non-private posts
create policy "View own or shared sessions"
  on public.study_sessions for select
  using (auth.uid() = user_id or visibility in ('friends', 'public'));
create policy "Insert own sessions"
  on public.study_sessions for insert with check (auth.uid() = user_id);
create policy "Update own sessions"
  on public.study_sessions for update using (auth.uid() = user_id);
create policy "Delete own sessions"
  on public.study_sessions for delete using (auth.uid() = user_id);

-- Friendships
create policy "View friendships"
  on public.friendships for select
  using (auth.uid() = requester_id or auth.uid() = addressee_id);
create policy "Create friendships"
  on public.friendships for insert with check (auth.uid() = requester_id);
create policy "Update friendships"
  on public.friendships for update
  using (auth.uid() = requester_id or auth.uid() = addressee_id);

-- Kudos & Comments
create policy "Read kudos" on public.session_kudos for select using (true);
create policy "Toggle own kudos" on public.session_kudos for all using (auth.uid() = user_id);

create policy "Read comments" on public.session_comments for select using (true);
create policy "Insert own comments" on public.session_comments for insert with check (auth.uid() = user_id);
create policy "Delete own comments" on public.session_comments for delete using (auth.uid() = user_id);

-- Nudges
create policy "Read own nudges"
  on public.nudges for select using (auth.uid() = recipient_id or auth.uid() = sender_id);
create policy "Send nudges"
  on public.nudges for insert with check (auth.uid() = sender_id);
create policy "Mark nudges read"
  on public.nudges for update using (auth.uid() = recipient_id);

-- Groups & Messages
create policy "Read subject groups" on public.subject_groups for select using (true);
create policy "Create subject groups" on public.subject_groups for insert with check (auth.role() = 'authenticated');
create policy "Manage own group membership" on public.group_members for all using (auth.uid() = user_id);
create policy "Read group members" on public.group_members for select using (true);
create policy "Read group messages" on public.group_messages for select using (true);
create policy "Post group messages" on public.group_messages for insert with check (auth.uid() = user_id);

-- ============================================================================
-- Storage Buckets (timelapses & avatars — keeps clips off phone camera roll!)
-- ============================================================================
insert into storage.buckets (id, name, public)
values ('timelapses', 'timelapses', true),
       ('avatars', 'avatars', true)
on conflict (id) do nothing;

create policy "Authenticated users upload timelapses"
  on storage.objects for insert
  with check (bucket_id = 'timelapses' and auth.role() = 'authenticated');

create policy "Public read timelapses"
  on storage.objects for select
  using (bucket_id in ('timelapses', 'avatars'));

create policy "Authenticated users upload avatars"
  on storage.objects for insert
  with check (bucket_id = 'avatars' and auth.role() = 'authenticated');

-- ============================================================================
-- Realtime Publication for Live Studying Status & Group Chats
-- ============================================================================
alter table public.profiles add column if not exists share_usage_data boolean not null default true;
alter table public.profiles add column if not exists invite_code text;
alter table public.profiles add column if not exists zen_mode boolean not null default false;
alter table public.study_sessions add column if not exists outcome text check (outcome in ('completed', 'progress', 'blocked'));

create table if not exists public.chat_threads (
  id uuid primary key default gen_random_uuid(),
  is_group boolean not null default false,
  group_id uuid references public.subject_groups(id) on delete set null,
  title text not null,
  participant_ids uuid[] not null default '{}',
  last_message_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create table if not exists public.chat_messages (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references public.chat_threads(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  body text not null default '',
  reactions jsonb not null default '{}'::jsonb,
  reply_to_message_id uuid,
  gif_label text,
  forwarded_session_id uuid,
  unsent boolean not null default false,
  created_at timestamptz not null default now()
);

alter publication supabase_realtime add table public.profiles;
alter publication supabase_realtime add table public.study_sessions;
alter publication supabase_realtime add table public.group_messages;
alter publication supabase_realtime add table public.chat_messages;
alter publication supabase_realtime add table public.nudges;
