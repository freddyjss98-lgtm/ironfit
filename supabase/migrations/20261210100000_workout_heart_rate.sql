-- =============================================================================
-- Pulso y calorías del Apple Watch
-- =============================================================================
-- Al terminar un WOD (cronómetro) o una sesión de fuerza en el reloj, la app
-- del Apple Watch guarda el pulso promedio, el máximo y las calorías activas
-- junto con el resultado. Son opcionales: lo que se registra desde el iPhone o
-- el panel los deja en null.
--
-- No hacen falta políticas nuevas: el RLS de wod_results y workout_sessions ya
-- cubre las filas completas (el socio escribe las suyas). El upsert del iPhone
-- no manda estas columnas, así que corregir un resultado no las borra.
-- =============================================================================

alter table public.wod_results
  add column if not exists avg_hr smallint,
  add column if not exists max_hr smallint,
  add column if not exists kcal smallint;

alter table public.workout_sessions
  add column if not exists avg_hr smallint,
  add column if not exists max_hr smallint,
  add column if not exists kcal smallint;

alter table public.wod_results
  drop constraint if exists wod_results_heart_check;
alter table public.wod_results
  add constraint wod_results_heart_check check (
    (avg_hr is null or avg_hr between 30 and 250)
    and (max_hr is null or max_hr between 30 and 250)
    and (kcal is null or kcal between 0 and 5000)
  );

alter table public.workout_sessions
  drop constraint if exists workout_sessions_heart_check;
alter table public.workout_sessions
  add constraint workout_sessions_heart_check check (
    (avg_hr is null or avg_hr between 30 and 250)
    and (max_hr is null or max_hr between 30 and 250)
    and (kcal is null or kcal between 0 and 5000)
  );

comment on column public.wod_results.avg_hr is 'Pulso promedio (lpm) medido por el Apple Watch.';
comment on column public.wod_results.max_hr is 'Pulso máximo (lpm) medido por el Apple Watch.';
comment on column public.wod_results.kcal is 'Calorías activas medidas por el Apple Watch.';
comment on column public.workout_sessions.avg_hr is 'Pulso promedio (lpm) medido por el Apple Watch.';
comment on column public.workout_sessions.max_hr is 'Pulso máximo (lpm) medido por el Apple Watch.';
comment on column public.workout_sessions.kcal is 'Calorías activas medidas por el Apple Watch.';
