create table public.ideas (
  id uuid primary key default gen_random_uuid(),
  text text not null check (char_length(text) between 3 and 140),
  author text check (char_length(author) <= 40),
  votes integer not null default 0,
  created_at timestamptz not null default now()
);
alter table public.ideas enable row level security;
create policy "ideas readable by all" on public.ideas for select to anon, authenticated using (true);
create policy "anyone can post ideas" on public.ideas for insert to anon, authenticated with check (votes = 0);

create or replace function public.vote_idea(idea_id uuid)
returns integer
language sql
security definer
set search_path = ''
as $$
  update public.ideas set votes = votes + 1 where id = idea_id returning votes;
$$;
revoke all on function public.vote_idea(uuid) from public;
grant execute on function public.vote_idea(uuid) to anon, authenticated;

alter publication supabase_realtime add table public.ideas;
