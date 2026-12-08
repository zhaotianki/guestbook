-- 第二步：只有登录的用户才能看和写留言
-- 在 Supabase 后台 → SQL Editor 里粘贴并运行（Run）这一整段

-- 1. 留言表加两列：是谁写的（user_id）、显示的名字（author）
alter table public.messages add column if not exists user_id uuid references auth.users(id) default auth.uid();
alter table public.messages add column if not exists author text;

-- 2. 删掉原来"任何人都能读写"的规则
drop policy if exists "anyone can read" on public.messages;
drop policy if exists "anyone can write" on public.messages;

-- 3. 新规则：登录用户才能看；只能用自己的身份发留言
drop policy if exists "logged in can read" on public.messages;
create policy "logged in can read" on public.messages
  for select to authenticated using (true);

drop policy if exists "logged in can write" on public.messages;
create policy "logged in can write" on public.messages
  for insert to authenticated with check (user_id = auth.uid());

-- 4. 收回未登录访客的权限
revoke select, insert on public.messages from anon;
grant select, insert on public.messages to authenticated;
