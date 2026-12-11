-- Santiago Vota leftovers: SiembraChile no longer reads or writes these objects.
drop function if exists public.vote_idea(uuid);
drop table if exists public.ideas;
drop table if exists public.consultas;
