-- 注册信息升级：公司名、姓名、片假名、手机号
-- 在 Supabase 后台 → SQL Editor 里粘贴并运行（Run）这一整段（重复运行也没关系）

-- 1. 资料表加新列
alter table public.profiles add column if not exists company_name text;
alter table public.profiles add column if not exists last_name text;
alter table public.profiles add column if not exists first_name text;
alter table public.profiles add column if not exists last_name_kana text;
alter table public.profiles add column if not exists first_name_kana text;
alter table public.profiles add column if not exists phone text;

-- 2. 手机号不能重复
create unique index if not exists profiles_phone_unique on public.profiles (phone) where phone is not null;

-- 3. 新用户注册时，把所有信息写进资料表
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
declare m jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
begin
  insert into public.profiles (id, nickname, email, company_name, last_name, first_name, last_name_kana, first_name_kana, phone)
  values (
    new.id,
    coalesce(nullif(trim(m->>'nickname'), ''), split_part(new.email, '@', 1)),
    new.email,
    nullif(trim(m->>'company_name'), ''),
    nullif(trim(m->>'last_name'), ''),
    nullif(trim(m->>'first_name'), ''),
    nullif(trim(m->>'last_name_kana'), ''),
    nullif(trim(m->>'first_name_kana'), ''),
    nullif(regexp_replace(coalesce(m->>'phone', ''), '\D', '', 'g'), '')
  );
  return new;
end;
$$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- 4. 注册页面用：检查手机号有没有被注册过（只回答能/不能）
create or replace function public.phone_available(num text)
returns boolean language sql stable security definer set search_path = '' as $$
  select not exists (select 1 from public.profiles where phone = regexp_replace(coalesce(num, ''), '\D', '', 'g'));
$$;
revoke all on function public.phone_available(text) from public;
grant execute on function public.phone_available(text) to anon, authenticated;
