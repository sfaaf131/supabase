-- Public data is read-only: TRUNCATE bypasses RLS, so revoke all writes explicitly.
revoke insert, update, delete, truncate, references, trigger on table public.cities, public.crops, public.consultas from anon, authenticated;
