-- =============================================================================
-- Check-in por ubicación
-- =============================================================================
-- La app (iPhone, Android y Apple Watch) registra la entrada sola cuando el
-- socio la abre dentro del radio del gimnasio y en horario de atención.
--
-- - El punto y el radio viven en gym_settings: se corrigen sin sacar otra
--   versión de la app.
-- - El horario sale de class_schedules (las clases del panel) y de los feriados
--   (gym_closures).
-- - Cada socio lo prende o lo apaga (members.auto_checkin); vale igual para el
--   teléfono y el reloj. null = todavía no ha decidido.
-- - La ubicación del socio NO se guarda: la distancia la calcula el teléfono o
--   el reloj. En attendances solo queda si la entrada fue por ubicación.
-- =============================================================================

-- 1) Punto y radio del gimnasio ----------------------------------------------

alter table public.gym_settings
  add column if not exists gym_lat double precision,
  add column if not exists gym_lng double precision,
  add column if not exists checkin_radius_m integer not null default 100;

alter table public.gym_settings drop constraint if exists gym_settings_checkin_radius_check;
alter table public.gym_settings
  add constraint gym_settings_checkin_radius_check check (checkin_radius_m between 50 and 500);

-- Las mismas coordenadas que muestra la web (apps/web/app/content.ts).
update public.gym_settings
set gym_lat = coalesce(gym_lat, -3.9931676),
    gym_lng = coalesce(gym_lng, -79.2083275)
where id = 1;

comment on column public.gym_settings.checkin_radius_m is 'Radio en metros para el check-in por ubicación.';

-- 2) Preferencia del socio ---------------------------------------------------

alter table public.members add column if not exists auto_checkin boolean;
comment on column public.members.auto_checkin is
  'Check-in por ubicación: true prendido, false apagado, null no ha decidido.';

-- 3) Cómo se registró cada entrada -------------------------------------------

alter table public.attendances add column if not exists source text not null default 'manual';
alter table public.attendances drop constraint if exists attendances_source_check;
alter table public.attendances
  add constraint attendances_source_check check (source in ('manual', 'ubicacion'));
comment on column public.attendances.source is 'manual (botón o recepción) o ubicacion (la app lo detectó).';

-- La columna nueva va al final; security_invoker se repite porque "create or
-- replace view" lo pierde si no se escribe.
create or replace view public.vw_attendance_today
with (security_invoker = true) as
select a.id,
       a.member_id,
       m.full_name,
       m.phone,
       a.checked_in_at,
       extract(epoch from (now() - a.checked_in_at)) / 60::numeric as minutes_since_checkin,
       a.source
from public.attendances a
join public.members m on m.id = a.member_id
where a.checked_in_date = public.today_ec()
order by a.checked_in_at desc;

-- 4) ¿Está abierto? ----------------------------------------------------------

-- Desde 30 minutos antes de cada bloque de clases hasta que termina, si no es
-- feriado. Uso interno de las RPC de abajo.
create or replace function public.gym_open_at(p_at timestamptz default now())
returns boolean
language sql
stable
set search_path = public
as $$
  with n as (select p_at at time zone 'America/Guayaquil' as t)
  select not exists (select 1 from public.gym_closures c, n where c.closure_date = n.t::date)
     and exists (
       select 1
       from public.class_schedules s, n
       where s.active
         and s.day_of_week = extract(dow from n.t)::int
         and n.t::time between (s.start_time - interval '30 minutes') and s.end_time
     )
$$;

-- 5) Lo que necesita la app para decidir -------------------------------------

create or replace function public.my_checkin_zone()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_member uuid := public.current_member_id();
  v_source text;
  v_result jsonb;
begin
  if v_member is null then
    return null;
  end if;

  select a.source into v_source
  from public.attendances a
  where a.member_id = v_member and a.checked_in_date = public.today_ec();

  select jsonb_build_object(
    'auto', m.auto_checkin,
    'active', exists (
      select 1 from public.memberships ms
      where ms.member_id = v_member and ms.status = 'active' and ms.end_date >= public.today_ec()
    ),
    'open', public.gym_open_at(),
    'today_source', v_source,
    'lat', g.gym_lat,
    'lng', g.gym_lng,
    'radius_m', g.checkin_radius_m
  )
  into v_result
  from public.members m
  cross join public.gym_settings g
  where m.id = v_member and g.id = 1 and g.gym_lat is not null and g.gym_lng is not null;

  return v_result;
end;
$$;

create or replace function public.set_auto_checkin(p_on boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_member uuid := public.current_member_id();
begin
  if v_member is null then
    raise exception 'Perfil de miembro no encontrado';
  end if;
  update public.members set auto_checkin = coalesce(p_on, false) where id = v_member;
end;
$$;

-- 6) member_check_in acepta de dónde viene -----------------------------------

-- Se reemplaza la versión sin parámetros (dos versiones a la vez serían
-- ambiguas para PostgREST). Las apps y la web actuales la llaman sin nada y
-- siguen funcionando: queda como 'manual'.
drop function if exists public.member_check_in();

create or replace function public.member_check_in(p_source text default 'manual')
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_member uuid := public.current_member_id();
  v_membership uuid;
  v_source text := case when p_source = 'ubicacion' then 'ubicacion' else 'manual' end;
  v_id uuid;
begin
  if v_member is null then
    raise exception 'Perfil de miembro no encontrado';
  end if;

  select id into v_membership
  from public.memberships
  where member_id = v_member and status = 'active' and end_date >= public.today_ec()
  order by end_date desc
  limit 1;

  if v_membership is null then
    raise exception 'Necesitas una membresía activa para registrar tu asistencia.';
  end if;

  if v_source = 'ubicacion' then
    if not exists (select 1 from public.members where id = v_member and auto_checkin) then
      raise exception 'El registro por ubicación está apagado.';
    end if;
    if not public.gym_open_at() then
      raise exception 'El gimnasio está cerrado a esta hora.';
    end if;
  end if;

  insert into public.attendances (member_id, membership_id, checked_in_by, source)
  values (v_member, v_membership, (select auth.uid()), v_source)
  returning id into v_id;

  return v_id;
exception
  when unique_violation then
    raise exception 'Ya registraste tu asistencia hoy';
end;
$$;

-- 7) Permisos: solo usuarios con sesión --------------------------------------

revoke execute on function public.gym_open_at(timestamptz) from public, anon, authenticated;
revoke execute on function public.my_checkin_zone() from public, anon;
revoke execute on function public.set_auto_checkin(boolean) from public, anon;
revoke execute on function public.member_check_in(text) from public, anon;
grant execute on function public.my_checkin_zone() to authenticated;
grant execute on function public.set_auto_checkin(boolean) to authenticated;
grant execute on function public.member_check_in(text) to authenticated;

notify pgrst, 'reload schema';
