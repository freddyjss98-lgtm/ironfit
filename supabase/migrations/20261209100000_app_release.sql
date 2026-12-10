-- =============================================================================
-- Versión de la app en las tiendas (aviso "hay una versión nueva")
-- =============================================================================
-- Una sola fila. La app compara su versión instalada con estas:
--   - menor que *_min    → pantalla obligatoria "Actualiza para seguir".
--   - menor que *_latest → aviso que se puede cerrar (una vez por versión).
-- Se edita a mano (Supabase → Table editor → app_release) cuando una versión
-- nueva ya está aprobada y publicada en la tienda. Las versiones van como
-- "1.0.0" (mismo formato que "version" en apps/mobile/app.json).
-- =============================================================================

create table if not exists public.app_release (
  id smallint primary key default 1 constraint app_release_single_row check (id = 1),
  ios_latest text not null default '1.0.0',
  ios_min text not null default '1.0.0',
  android_latest text not null default '1.0.0',
  android_min text not null default '1.0.0',
  ios_url text not null default 'https://apps.apple.com/app/id6832740348',
  android_url text not null default 'https://play.google.com/store/apps/details?id=org.ironfitclub.app',
  -- Texto opcional del aviso ("Ahora con la membresía digital…").
  message text,
  updated_at timestamptz not null default now()
);

comment on table public.app_release is
  'Versión publicada y mínima de la app por tienda. Una fila; se edita a mano al publicar una versión nueva.';

insert into public.app_release (id) values (1) on conflict (id) do nothing;

alter table public.app_release enable row level security;

-- La lee cualquiera (también antes de iniciar sesión); nadie la escribe desde
-- la app: se cambia desde el panel de Supabase.
drop policy if exists app_release_read on public.app_release;
create policy app_release_read on public.app_release
  for select to anon, authenticated
  using (true);

revoke insert, update, delete on public.app_release from anon, authenticated;
