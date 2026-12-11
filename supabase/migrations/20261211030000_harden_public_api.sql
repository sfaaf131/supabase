-- Retired Santiago Vota data becomes read-only; TRUNCATE bypasses RLS, so revoke it explicitly.
drop policy if exists "anyone can post ideas" on public.ideas;
revoke insert, update, delete, truncate, references, trigger on table public.ideas from anon, authenticated;

-- The app no longer logs queries; past logs are not exposed through the API.
drop policy if exists "consultas insert" on public.consultas;
drop policy if exists "consultas readable" on public.consultas;
revoke all on table public.consultas from anon, authenticated;
create index if not exists consultas_city_id_idx on public.consultas (city_id);

-- New tables in public never hand destructive privileges to API roles by default.
alter default privileges for role postgres in schema public
  revoke truncate, references, trigger on tables from anon, authenticated;
