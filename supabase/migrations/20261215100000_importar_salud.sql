-- =============================================================================
-- Iron Fit Club — Importar entrenamientos de Apple Salud
-- =============================================================================
-- El socio trae a Deportes lo que grabó con otro reloj (Garmin, Cubitt,
-- Huawei, Amazfit…) que escribe en Apple Salud. Cada entrenamiento de Salud
-- tiene un UUID propio: external_id = "health:<uuid>". Importar dos veces no
-- duplica, igual que las carreras del reloj ("watch:…").
--
-- source_name guarda de qué app vino ("Garmin Connect", "Cubitt") para
-- mostrarlo en la lista.
--
-- log_activity no cambia (sigue rechazando 'health' desde la app): esta
-- función la llama como 'manual' y después marca la fila como importada, así
-- los retos se cumplen con la misma regla que todo lo demás. Lo importado no
-- se publica en la comunidad: eso lo decide el socio después, si quiere.
-- =============================================================================

alter table public.activities
  add column if not exists source_name text check (char_length(source_name) <= 60);

create or replace function public.log_health_activity(
  p_external_id text,
  p_sport text,
  p_started_at timestamptz,
  p_duration_seconds integer,
  p_distance_m integer default null,
  p_elevation_m integer default null,
  p_calories integer default null,
  p_avg_hr integer default null,
  p_max_hr integer default null,
  p_route_polyline text default null,
  p_km_splits integer[] default null,
  p_source_name text default null,
  p_title text default null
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
  if v_external is null or v_external not like 'health:%' or char_length(v_external) > 200 then
    raise exception 'El entrenamiento no tiene identificador de Salud.';
  end if;

  -- Dos envíos del mismo entrenamiento a la vez (reintento): el segundo espera.
  perform pg_advisory_xact_lock(hashtextextended(v_member::text || v_external, 0));

  select a.id into v_id from public.activities a
  where a.member_id = v_member and a.external_id = v_external;
  if v_id is not null then
    return jsonb_build_object('activity_id', v_id, 'completed', '[]'::jsonb, 'existed', true);
  end if;

  v_result := public.log_activity(
    p_sport => p_sport,
    p_started_at => p_started_at,
    p_duration_seconds => p_duration_seconds,
    -- Un valor raro del reloj no debe impedir importar el entrenamiento.
    p_distance_m => case when p_distance_m between 0 and 1000000 then p_distance_m end,
    p_elevation_m => case when p_elevation_m between 0 and 10000 then p_elevation_m end,
    p_calories => case when p_calories between 0 and 20000 then p_calories end,
    p_calories_estimated => false,
    p_title => left(nullif(trim(coalesce(p_title, '')), ''), 80),
    p_notes => null,
    p_share => false,
    p_photo_path => null,
    p_source => 'manual',
    p_route_polyline => case when char_length(p_route_polyline) <= 60000 then p_route_polyline end
  );

  update public.activities set
    source = 'health',
    source_name = left(nullif(trim(coalesce(p_source_name, '')), ''), 60),
    external_id = v_external,
    avg_hr = case when p_avg_hr between 30 and 250 then p_avg_hr end,
    max_hr = case when p_max_hr between 30 and 250 then p_max_hr end,
    km_splits = case when cardinality(p_km_splits) between 1 and 1000 then p_km_splits end
  where id = (v_result ->> 'activity_id')::uuid;

  return v_result || jsonb_build_object('existed', false);
end;
$$;

revoke execute on function public.log_health_activity(text, text, timestamptz, integer, integer, integer, integer, integer, integer, text, integer[], text, text) from public, anon;
grant execute on function public.log_health_activity(text, text, timestamptz, integer, integer, integer, integer, integer, integer, text, integer[], text, text) to authenticated;
