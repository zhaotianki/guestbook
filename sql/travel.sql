-- 旅游地图：行程表、管理员、我的行程
-- 在 Supabase 后台 → SQL Editor 里粘贴并运行（Run）这一整段（重复运行也没关系）

-- 1. 管理员名单
create table if not exists public.admins (
  user_id uuid primary key references auth.users(id) on delete cascade
);
alter table public.admins enable row level security;   -- 不开放任何读写，只能在后台用 SQL 改

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.admins where user_id = auth.uid());
$$;
revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to anon, authenticated;

-- 2. 精选行程（所有人可看已发布的；只有管理员能增删改）
create table if not exists public.tours (
  id text primary key,
  data jsonb not null,
  published boolean not null default true,
  sort int not null default 1000,
  updated_at timestamptz not null default now()
);
alter table public.tours enable row level security;
drop policy if exists "read published tours" on public.tours;
create policy "read published tours" on public.tours
  for select to anon, authenticated using (published or public.is_admin());
drop policy if exists "admins write tours" on public.tours;
create policy "admins write tours" on public.tours
  for all to authenticated using (public.is_admin()) with check (public.is_admin());
grant select on public.tours to anon, authenticated;
grant insert, update, delete on public.tours to authenticated;

-- 3. 我的行程（每个人只能看、改自己的）
create table if not exists public.trips (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null default '',
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.trips enable row level security;
drop policy if exists "own trips" on public.trips;
create policy "own trips" on public.trips
  for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert, update, delete on public.trips to authenticated;

-- 4. 把你自己设为管理员：把下面的邮箱换成你注册网站时用的邮箱，再运行这一句
-- insert into public.admins (user_id) select id from auth.users where email = '你的邮箱@example.com' on conflict do nothing;
