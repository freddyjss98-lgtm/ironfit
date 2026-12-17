-- La racha solo suma entradas hechas en el gimnasio (ver
-- packages/shared/src/portal/stats.ts). El botón "Llegué al gym" ahora mira
-- el GPS y manda p_source = 'ubicacion', también para quien no prendió el
-- registro automático: tocar el botón ya es su decisión. Se quita ese requisito
-- y se mantiene el del horario.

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

  if v_source = 'ubicacion' and not public.gym_open_at() then
    raise exception 'El gimnasio está cerrado a esta hora.';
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
