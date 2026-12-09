-- =============================================================================
-- WOD por secciones
-- =============================================================================
-- El coach arma el día en secciones con nombre propio (Calentamiento, Fase 1,
-- WOD, Finalizador…), cada una con su texto y si el atleta anota resultado ahí.
-- daily_workouts.sections guarda esa lista:
--   [{ "title": "Fase 1", "html": "<div>…</div>", "scored": true }, …]
-- content se sigue escribiendo (cada título en naranja y negrita + su texto)
-- para el portal web y las versiones de la app que aún no leen sections.
-- La tabla ya tiene RLS: estas columnas heredan sus reglas.
-- =============================================================================

alter table public.daily_workouts
  add column if not exists sections jsonb;

alter table public.daily_workouts
  drop constraint if exists daily_workouts_sections_array;

alter table public.daily_workouts
  add constraint daily_workouts_sections_array
  check (sections is null or jsonb_typeof(sections) = 'array');

comment on column public.daily_workouts.sections is
  'Secciones del día: [{title, html, scored}]. content es la misma planificación en un solo HTML.';
