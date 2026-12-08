-- 在 Supabase 后台 → SQL Editor 里粘贴并运行（Run）这一整段
create table if not exists public.messages (
  id bigint generated always as identity primary key,
  content text not null check (char_length(content) between 1 and 500),
  created_at timestamptz not null default now()
);

alter table public.messages enable row level security;

drop policy if exists "anyone can read" on public.messages;
create policy "anyone can read" on public.messages
  for select to anon, authenticated using (true);

drop policy if exists "anyone can write" on public.messages;
create policy "anyone can write" on public.messages
  for insert to anon, authenticated with check (true);

grant select, insert on public.messages to anon, authenticated;
