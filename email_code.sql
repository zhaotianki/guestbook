-- 邮箱验证码注册
-- 在 Supabase 后台 → SQL Editor 里粘贴并运行（Run）这一整段（重复运行也没关系）

-- 1. 资料表需要的列（上一版的 SQL 没运行过也没关系，这里会补上）
alter table public.profiles add column if not exists company_name text;
alter table public.profiles add column if not exists last_name text;
alter table public.profiles add column if not exists first_name text;
alter table public.profiles add column if not exists last_name_kana text;
alter table public.profiles add column if not exists first_name_kana text;
alter table public.profiles add column if not exists phone text;
create unique index if not exists profiles_phone_unique on public.profiles (phone) where phone is not null;

-- 验证完邮箱时还没有昵称，所以昵称允许先空着
alter table public.profiles alter column nickname drop not null;

-- 2. 新账号创建时（验证码验证成功那一刻），先只记下邮箱
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, email, nickname)
  values (new.id, new.email, nullif(trim(coalesce(new.raw_user_meta_data->>'nickname', '')), ''))
  on conflict (id) do nothing;
  return new;
end;
$$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- 3. 注册最后一步：保存资料（只能改自己的；昵称、手机号重复会报错）
create or replace function public.complete_profile(
  p_company text, p_last text, p_first text,
  p_last_kana text, p_first_kana text, p_phone text, p_nickname text
) returns void language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  ph text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
begin
  if uid is null then raise exception 'NOT_LOGGED_IN'; end if;
  if char_length(trim(coalesce(p_nickname, ''))) not between 2 and 20
     or char_length(trim(coalesce(p_company, ''))) not between 1 and 100
     or trim(coalesce(p_last, '')) = '' or trim(coalesce(p_first, '')) = ''
     or trim(coalesce(p_last_kana, '')) !~ '^[ァ-ヺー・ 　]+$'
     or trim(coalesce(p_first_kana, '')) !~ '^[ァ-ヺー・ 　]+$'
     or ph !~ '^0[0-9]{9,10}$' then
    raise exception 'BAD_INPUT';
  end if;

  begin
    insert into public.profiles (id, email, nickname, company_name, last_name, first_name, last_name_kana, first_name_kana, phone)
    values (uid, (select email from auth.users where id = uid), trim(p_nickname), trim(p_company),
            trim(p_last), trim(p_first), trim(p_last_kana), trim(p_first_kana), ph)
    on conflict (id) do update set
      nickname = excluded.nickname, company_name = excluded.company_name,
      last_name = excluded.last_name, first_name = excluded.first_name,
      last_name_kana = excluded.last_name_kana, first_name_kana = excluded.first_name_kana,
      phone = excluded.phone, email = excluded.email;
  exception when unique_violation then
    if sqlerrm like '%nickname%' then raise exception 'NICK_TAKEN';
    elsif sqlerrm like '%phone%' then raise exception 'PHONE_TAKEN';
    else raise; end if;
  end;
end;
$$;
revoke all on function public.complete_profile(text, text, text, text, text, text, text) from public;
grant execute on function public.complete_profile(text, text, text, text, text, text, text) to authenticated;

-- 4. "邮箱有没有注册过"：只有资料填完的账号才算注册过
--    （验证了邮箱但中途离开的人，可以用同一个邮箱重新完成注册）
create or replace function public.email_available(addr text)
returns boolean language sql stable security definer set search_path = '' as $$
  select not exists (
    select 1 from auth.users u join public.profiles p on p.id = u.id
    where lower(u.email) = lower(trim(addr)) and p.nickname is not null
  );
$$;
revoke all on function public.email_available(text) from public;
grant execute on function public.email_available(text) to anon, authenticated;

-- 5. 手机号有没有被用过
create or replace function public.phone_available(num text)
returns boolean language sql stable security definer set search_path = '' as $$
  select not exists (select 1 from public.profiles where phone = regexp_replace(coalesce(num, ''), '\D', '', 'g'));
$$;
revoke all on function public.phone_available(text) from public;
grant execute on function public.phone_available(text) to anon, authenticated;
