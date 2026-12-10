create table public.cities (
  id serial primary key,
  name text not null,
  region text not null,
  lat double precision not null,
  lon double precision not null
);
create table public.crops (
  id serial primary key,
  name text not null,
  emoji text not null,
  t_min real not null,
  t_max real not null,
  frost_sensitive boolean not null,
  days_to_harvest integer not null
);
create table public.consultas (
  id bigint generated always as identity primary key,
  city_id integer not null references public.cities(id),
  created_at timestamptz not null default now()
);
alter table public.cities enable row level security;
alter table public.crops enable row level security;
alter table public.consultas enable row level security;
create policy "cities readable" on public.cities for select to anon, authenticated using (true);
create policy "crops readable" on public.crops for select to anon, authenticated using (true);
create policy "consultas readable" on public.consultas for select to anon, authenticated using (true);
create policy "consultas insert" on public.consultas for insert to anon, authenticated with check (true);
alter publication supabase_realtime add table public.consultas;

insert into public.cities (name, region, lat, lon) values
('Arica','Arica y Parinacota',-18.48,-70.31),
('Iquique','Tarapacá',-20.21,-70.15),
('Antofagasta','Antofagasta',-23.65,-70.40),
('Copiapó','Atacama',-27.37,-70.33),
('La Serena','Coquimbo',-29.90,-71.25),
('Ovalle','Coquimbo',-30.60,-71.20),
('Valparaíso','Valparaíso',-33.05,-71.62),
('Quillota','Valparaíso',-32.88,-71.25),
('Santiago','Metropolitana',-33.45,-70.67),
('Rancagua','O''Higgins',-34.17,-70.74),
('Talca','Maule',-35.43,-71.66),
('Chillán','Ñuble',-36.61,-72.10),
('Concepción','Biobío',-36.83,-73.05),
('Los Ángeles','Biobío',-37.47,-72.35),
('Temuco','La Araucanía',-38.74,-72.60),
('Valdivia','Los Ríos',-39.81,-73.25),
('Osorno','Los Lagos',-40.57,-73.13),
('Puerto Montt','Los Lagos',-41.47,-72.94),
('Coyhaique','Aysén',-45.57,-72.07),
('Punta Arenas','Magallanes',-53.16,-70.91);

insert into public.crops (name, emoji, t_min, t_max, frost_sensitive, days_to_harvest) values
('Tomate','🍅',12,32,true,120),
('Lechuga','🥬',5,26,false,60),
('Papa','🥔',7,28,true,110),
('Zanahoria','🥕',7,28,false,90),
('Cebolla','🧅',7,30,false,150),
('Zapallo','🎃',13,35,true,120),
('Poroto','🫘',12,32,true,90),
('Choclo','🌽',12,35,true,100),
('Ajo','🧄',3,27,false,210),
('Acelga','🌿',6,28,false,60),
('Zapallo italiano','🥒',13,34,true,60),
('Pimentón','🫑',15,32,true,120),
('Arveja','🫛',5,25,false,90),
('Repollo','🥗',5,26,false,100);
