-- =============================================================================
-- Clase cronometrada por secciones
-- =============================================================================
-- El socio toca "Empezar clase" (en el Apple Watch o en el celular) y va
-- pasando de sección: Calentamiento → Fuerza → WOD → PDA. Cada clase guarda
-- cuánto duró cada sección y, si hubo reloj, el pulso y las calorías.
--
-- Va aparte de wod_results: se puede cronometrar una clase sin anotar
-- resultado, y un mismo día puede tener dos clases (mañana y tarde).
--
-- splits: lista JSON, una entrada por sección, en orden:
--   { "title": "FUERZA", "from": 600, "to": 1900, "seconds": 1260,
--     "avg_hr": 128, "max_hr": 151, "kcal": 140 }
--   from/to: segundos de reloj desde started_at (con pausas), para cruzar con
--   el pulso de la app Salud. seconds: lo que duró sin pausas.
--   avg_hr, max_hr y kcal pueden ser null.
-- hr_series: el pulso cada 5 segundos desde started_at (null donde el sensor
--   no midió). Con eso se dibuja la curva y se calculan las zonas.
-- =============================================================================

create table if not exists public.wod_sessions (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.members(id) on delete cascade,
  workout_date date not null,
  -- Lo pone quien graba ("watch:<uuid>", "phone:<uuid>"): reintentar no duplica.
  external_id text not null,
  -- Dónde se tomaron los tiempos.
  source text not null check (source in ('watch', 'phone')),
  started_at timestamptz not null,
  ended_at timestamptz not null,
  -- Tiempo de clase, sin las pausas.
  duration_seconds integer not null check (duration_seconds between 1 and 21600),
  avg_hr smallint,
  max_hr smallint,
  kcal smallint,
  -- De dónde salió el pulso: el reloj de Iron Fit o la app Salud / Health
  -- Connect (otro reloj, p. ej. Cubitt o Garmin). null = sin pulso.
  hr_source text check (hr_source in ('watch', 'health')),
  splits jsonb not null default '[]'::jsonb,
  hr_series smallint[],
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint wod_sessions_external_unique unique (member_id, external_id),
  constraint wod_sessions_time_check check (ended_at >= started_at),
  constraint wod_sessions_heart_check check (
    (avg_hr is null or avg_hr between 30 and 250)
    and (max_hr is null or max_hr between 30 and 250)
    and (kcal is null or kcal between 0 and 5000)
  ),
  constraint wod_sessions_splits_check check (
    jsonb_typeof(splits) = 'array'
    and jsonb_array_length(splits) <= 12
    and octet_length(splits::text) <= 4000
  ),
  -- 6 h a un punto cada 5 s.
  constraint wod_sessions_series_check check (hr_series is null or cardinality(hr_series) <= 4320)
);

create index if not exists wod_sessions_member_date_idx
  on public.wod_sessions (member_id, workout_date desc, started_at desc);

alter table public.wod_sessions enable row level security;

-- Cada socio lee las suyas; el staff, todas. Escribir: el socio activo las
-- suyas (como workout_sessions). Al terminar la clase se puede corregir para
-- sumarle el pulso de la app Salud.
drop policy if exists wod_sessions_read on public.wod_sessions;
create policy wod_sessions_read on public.wod_sessions
  for select to authenticated
  using (member_id = (select public.current_member_id()) or (select public.is_staff()));

drop policy if exists wod_sessions_insert on public.wod_sessions;
create policy wod_sessions_insert on public.wod_sessions
  for insert to authenticated
  with check (member_id = (select public.current_member_id()) and (select public.current_member_active()));

drop policy if exists wod_sessions_update on public.wod_sessions;
create policy wod_sessions_update on public.wod_sessions
  for update to authenticated
  using (member_id = (select public.current_member_id()))
  with check (member_id = (select public.current_member_id()));

drop policy if exists wod_sessions_delete on public.wod_sessions;
create policy wod_sessions_delete on public.wod_sessions
  for delete to authenticated
  using (member_id = (select public.current_member_id()));

revoke all on public.wod_sessions from anon;
grant select, insert, update, delete on public.wod_sessions to authenticated;

comment on table public.wod_sessions is 'Clases cronometradas por sección (reloj o celular), con pulso y calorías si las hubo.';
comment on column public.wod_sessions.splits is 'Una entrada por sección: {title, from, to, seconds, avg_hr, max_hr, kcal}.';
comment on column public.wod_sessions.hr_series is 'Pulso cada 5 s desde started_at (null donde no hubo lectura).';
