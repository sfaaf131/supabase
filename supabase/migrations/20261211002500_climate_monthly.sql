-- Precomputed monthly climate (last 36 months of Open-Meteo archive) per city, so the app avoids a slow archive call.
create table if not exists public.climate_monthly (
  city_id bigint not null references public.cities (id) on delete cascade,
  month smallint not null check (month between 0 and 11),
  t_min_mean real not null,
  t_max_mean real not null,
  t_mean real not null,
  frost_days real not null,
  rain_mm real not null,
  updated_at timestamptz not null default now(),
  primary key (city_id, month)
);
alter table public.climate_monthly enable row level security;
create policy "climate_monthly is publicly readable" on public.climate_monthly for select to anon, authenticated using (true);
revoke insert, update, delete, truncate, references, trigger on table public.climate_monthly from anon, authenticated;
