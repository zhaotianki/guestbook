-- 用户资料表：记录 邮箱 + 昵称；注册时可分步检查邮箱、昵称是否已被使用
-- 在 Supabase 后台 → SQL Editor 里粘贴并运行（Run）这一整段（重复运行也没关系）

-- 1. 资料表（已经有的话只补上 email 列）
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  nickname text not null,
  email text,
  created_at timestamptz not null default now()
);
alter table public.profiles add column if not exists email text;
create unique index if not exists profiles_nickname_unique on public.profiles (lower(nickname));

-- 2. 把已经注册的用户补进来，并填上邮箱
insert into public.profiles (id, nickname, email)
select id, coalesce(nullif(trim(raw_user_meta_data->>'nickname'), ''), split_part(email, '@', 1)), email
from auth.users
on conflict do nothing;
update public.profiles p set email = u.email from auth.users u where u.id = p.id and p.email is distinct from u.email;
create unique index if not exists profiles_email_unique on public.profiles (lower(email));

-- 3. 安全规则：每个人只能看到自己的资料（别人的邮箱看不到）
alter table public.profiles enable row level security;
drop policy if exists "logged in can read profiles" on public.profiles;
drop policy if exists "read own profile" on public.profiles;
create policy "read own profile" on public.profiles
  for select to authenticated using (id = auth.uid());
grant select on public.profiles to authenticated;

-- 4. 新用户注册时，自动写入 昵称 + 邮箱；昵称重复则注册失败
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, nickname, email)
  values (new.id, coalesce(nullif(trim(new.raw_user_meta_data->>'nickname'), ''), split_part(new.email, '@', 1)), new.email);
  return new;
end;
$$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- 5. 注册页面用的两个检查：昵称能不能用、邮箱有没有注册过（只回答能/不能）
create or replace function public.nickname_available(name text)
returns boolean language sql stable security definer set search_path = '' as $$
  select not exists (select 1 from public.profiles where lower(nickname) = lower(trim(name)));
$$;
revoke all on function public.nickname_available(text) from public;
grant execute on function public.nickname_available(text) to anon, authenticated;

create or replace function public.email_available(addr text)
returns boolean language sql stable security definer set search_path = '' as $$
  select not exists (select 1 from auth.users where lower(email) = lower(trim(addr)));
$$;
revoke all on function public.email_available(text) from public;
grant execute on function public.email_available(text) to anon, authenticated;
