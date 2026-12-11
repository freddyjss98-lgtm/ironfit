-- =============================================================================
-- El staff usa la app sin membresía
-- =============================================================================
-- Un admin o coach (fila en `profiles`) puede usar todo lo del socio con su
-- ficha de atleta aunque no tenga una membresía activa: entrenamiento,
-- comunidad, retos, reservas y entrada.
--
-- No se crea ninguna membresía, así que no cuenta como socio activo, ni entra
-- en contabilidad, ni recibe avisos de vencimiento. `member_is_active` sigue
-- significando "tiene membresía".
--
-- Requiere 20261210210000_seguridad_perfiles: sin ella cualquiera podría
-- volverse staff.
-- =============================================================================

-- 1) La regla de acceso, en un solo lugar --------------------------------------

create or replace function public.current_member_active()
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $$
  select coalesce(public.member_is_active(public.current_member_id()), false) or public.is_staff()
$$;

create or replace function public._require_active_member()
returns uuid
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare v_member uuid := public.current_member_id();
begin
  if v_member is null then raise exception 'Perfil de miembro no encontrado'; end if;
  if not public.current_member_active() then
    raise exception 'Necesitas una membresía activa para usar esta función.';
  end if;
  return v_member;
end;
$$;

-- Lo que preguntan la app y el reloj al abrir.
--   access: puede usar las herramientas · gym: tiene membresía activa
--   role:   'admin' | 'coach' | … si es staff; null si es socio
create or replace function public.my_app_access()
returns jsonb
language sql
stable
security definer
set search_path to 'public'
as $$
  select jsonb_build_object(
    'access', public.current_member_active(),
    'gym', coalesce(public.member_is_active(public.current_member_id()), false),
    'role', (select p.role from public.profiles p where p.id = (select auth.uid()))
  )
$$;

revoke execute on function public.my_app_access() from public, anon;
grant execute on function public.my_app_access() to authenticated;

-- 2) Reservas ------------------------------------------------------------------

create or replace function public.book_class(
  p_schedule_id uuid,
  p_booking_date date,
  p_start_time time without time zone,
  p_end_time time without time zone
)
returns uuid
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_member uuid := public.current_member_id();
  v_capacity int;
  v_existing_id uuid;
  v_existing_status text;
  v_booked int;
  v_id uuid;
begin
  if v_member is null then
    raise exception 'Perfil de miembro no encontrado';
  end if;

  if p_booking_date < public.today_ec() then
    raise exception 'No puedes reservar una fecha que ya pasó';
  end if;

  if not (public.member_is_active(v_member) or public.is_staff()) then
    raise exception 'Necesitas una membresía activa para reservar clases. Renueva tu membresía.';
  end if;

  select max_capacity into v_capacity
  from public.class_schedules
  where id = p_schedule_id and active;
  if v_capacity is null then
    raise exception 'Esa clase no está disponible';
  end if;

  perform pg_advisory_xact_lock(
    hashtextextended(p_schedule_id::text || '|' || p_booking_date::text || '|' || coalesce(p_start_time::text, ''), 0)
  );

  select id, status into v_existing_id, v_existing_status
  from public.class_bookings
  where schedule_id = p_schedule_id
    and member_id = v_member
    and booking_date = p_booking_date
    and start_time is not distinct from p_start_time;

  if v_existing_id is not null and v_existing_status <> 'cancelled' then
    raise exception 'Ya tienes una reserva para ese horario';
  end if;

  select count(*) into v_booked
  from public.class_bookings
  where schedule_id = p_schedule_id
    and booking_date = p_booking_date
    and start_time is not distinct from p_start_time
    and status <> 'cancelled';

  if v_booked >= v_capacity then
    raise exception 'Ese horario ya no tiene cupos disponibles';
  end if;

  if v_existing_id is not null then
    update public.class_bookings
    set status = 'confirmed', end_time = p_end_time
    where id = v_existing_id
    returning id into v_id;
  else
    insert into public.class_bookings
      (schedule_id, member_id, booking_date, start_time, end_time, created_by)
    values
      (p_schedule_id, v_member, p_booking_date, p_start_time, p_end_time, (select auth.uid()))
    returning id into v_id;
  end if;

  return v_id;
end;
$$;

-- 3) Entrada -------------------------------------------------------------------

create or replace function public.member_check_in(p_source text default 'manual')
returns uuid
language plpgsql
security definer
set search_path to 'public'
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

  -- El staff entra sin membresía: la asistencia queda sin membership_id.
  if v_membership is null and not public.is_staff() then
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

create or replace function public.my_checkin_zone()
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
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
    'active', public.current_member_active(),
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

-- 4) Ficha de atleta del staff -------------------------------------------------
-- Para quien tiene acceso al panel pero todavía no tiene ficha (la app lo pide
-- en un botón). Si ya hay una ficha con su correo, la enlaza en vez de duplicarla.

create or replace function public.create_my_staff_member()
returns uuid
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_uid uuid := (select auth.uid());
  v_profile public.profiles%rowtype;
  v_id uuid;
begin
  select * into v_profile from public.profiles where id = v_uid;
  if not found then
    raise exception 'Solo el equipo de Iron Fit puede crear su ficha desde aquí.';
  end if;

  select id into v_id from public.members where user_id = v_uid;
  if v_id is null then
    select id into v_id
    from public.members
    where user_id is null and lower(email) = lower(v_profile.email);
  end if;

  if v_id is not null then
    update public.members set user_id = v_uid, deleted_at = null where id = v_id;
    return v_id;
  end if;

  insert into public.members (full_name, phone, email, user_id)
  values (
    coalesce(nullif(trim(v_profile.full_name), ''), split_part(v_profile.email, '@', 1)),
    coalesce(v_profile.phone, ''),
    v_profile.email,
    v_uid
  )
  returning id into v_id;
  return v_id;
end;
$$;

revoke execute on function public.create_my_staff_member() from public, anon;
grant execute on function public.create_my_staff_member() to authenticated;
