-- =============================================================================
-- Iron Fit Club — Carreras grabadas con el reloj o el celular
-- =============================================================================
-- Agrega a las actividades el pulso y los tiempos por kilómetro, y una función
-- para guardar lo grabado con GPS que se puede reintentar sin duplicar: cada
-- grabación lleva un id propio (external_id, "watch:…" o "phone:…") y si ya
-- está guardada se devuelve la misma.
--
-- log_activity no cambia: la siguen usando el registro a mano y las versiones
-- de la app ya publicadas.
-- =============================================================================

alter table public.activities
  add column if not exists avg_hr smallint check (avg_hr between 30 and 250),
  add column if not exists max_hr smallint check (max_hr between 30 and 250),
  -- Segundos de cada kilómetro completo, en orden.
  add column if not exists km_splits integer[] check (cardinality(km_splits) <= 1000);

create or replace function public.log_recorded_activity(
  p_external_id text,
  p_sport text,
  p_started_at timestamptz,
  p_duration_seconds integer,
  p_distance_m integer default null,
  p_elevation_m integer default null,
  p_calories integer default null,
  p_calories_estimated boolean default false,
  p_notes text default null,
  p_share boolean default false,
  p_photo_path text default null,
  p_route_polyline text default null,
  p_avg_hr integer default null,
  p_max_hr integer default null,
  p_km_splits integer[] default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_member uuid := public._require_active_member();
  v_external text := nullif(trim(coalesce(p_external_id, '')), '');
  v_id uuid;
  v_result jsonb;
begin
  if v_external is null or char_length(v_external) > 200 then
    raise exception 'La grabación no tiene identificador.';
  end if;

  -- Dos envíos de la misma grabación a la vez (reintento): el segundo espera.
  perform pg_advisory_xact_lock(hashtextextended(v_member::text || v_external, 0));

  select a.id into v_id from public.activities a
  where a.member_id = v_member and a.external_id = v_external;
  if v_id is not null then
    return jsonb_build_object('activity_id', v_id, 'completed', '[]'::jsonb);
  end if;

  v_result := public.log_activity(
    p_sport => p_sport,
    p_started_at => p_started_at,
    p_duration_seconds => p_duration_seconds,
    p_distance_m => p_distance_m,
    p_elevation_m => p_elevation_m,
    p_calories => p_calories,
    p_calories_estimated => p_calories_estimated,
    p_notes => p_notes,
    p_share => p_share,
    p_photo_path => p_photo_path,
    p_source => 'gps',
    p_route_polyline => p_route_polyline
  );

  -- Un valor raro del sensor no debe impedir guardar la carrera.
  update public.activities set
    external_id = v_external,
    avg_hr = case when p_avg_hr between 30 and 250 then p_avg_hr end,
    max_hr = case when p_max_hr between 30 and 250 then p_max_hr end,
    km_splits = case when cardinality(p_km_splits) between 1 and 1000 then p_km_splits end
  where id = (v_result ->> 'activity_id')::uuid;

  return v_result;
end;
$$;

revoke execute on function public.log_recorded_activity(text, text, timestamptz, integer, integer, integer, integer, boolean, text, boolean, text, text, integer, integer, integer[]) from public, anon;
grant execute on function public.log_recorded_activity(text, text, timestamptz, integer, integer, integer, integer, boolean, text, boolean, text, text, integer, integer, integer[]) to authenticated;
