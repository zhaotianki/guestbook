-- 第三步：昵称不能重复
-- 在 Supabase 后台 → SQL Editor 里粘贴并运行（Run）这一整段

-- 1. 用户资料表：每个用户一个昵称，昵称不分大小写不能重复
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  nickname text not null,
  created_at timestamptz not null default now()
);
create unique index if not exists profiles_nickname_unique on public.profiles (lower(nickname));

alter table public.profiles enable row level security;
drop policy if exists "logged in can read profiles" on public.profiles;
create policy "logged in can read profiles" on public.profiles
  for select to authenticated using (true);
grant select on public.profiles to authenticated;

-- 2. 把已经注册的用户补进资料表（重复的会自动跳过）
insert into public.profiles (id, nickname)
select id, coalesce(nullif(trim(raw_user_meta_data->>'nickname'), ''), split_part(email, '@', 1))
from auth.users
on conflict do nothing;

-- 3. 新用户注册时，自动把昵称写进资料表；昵称重复则注册失败
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, nickname)
  values (new.id, coalesce(nullif(trim(new.raw_user_meta_data->>'nickname'), ''), split_part(new.email, '@', 1)));
  return new;
end;
$$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- 4. 让注册页面可以提前检查"这个昵称能不能用"（只返回能/不能，不泄露别的信息）
create or replace function public.nickname_available(name text)
returns boolean language sql stable security definer set search_path = '' as $$
  select not exists (select 1 from public.profiles where lower(nickname) = lower(trim(name)));
$$;
revoke all on function public.nickname_available(text) from public;
grant execute on function public.nickname_available(text) to anon, authenticated;
