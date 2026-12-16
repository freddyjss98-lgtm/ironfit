-- =============================================================================
-- Aviso diario "Revisa la planificación de hoy" (lunes a viernes, 5:00 Ecuador)
-- =============================================================================
-- 1) app_settings: ajustes sueltos del gimnasio. El primero es el interruptor del
--    aviso, que el admin prende o apaga en /admin/recordatorios.
-- 2) check_cron_token: el endpoint /api/cron/wod-dia compara la clave que le
--    llega con la guardada en Vault (nombre 'cron_wod_token'). La clave se
--    guarda aparte, a mano, y nunca en el repositorio:
--      select vault.create_secret('<clave>', 'cron_wod_token');
-- 3) pg_cron dispara el aviso a las 10:00 UTC = 5:00 en Ecuador (UTC-5 todo el
--    año). El cron de Vercel del plan gratis sale en cualquier minuto de la
--    hora (el de recordatorios, puesto a las 14:00, sale a las 14:25), por eso
--    este va por Supabase.
-- =============================================================================

-- 1) Ajustes -------------------------------------------------------------------

create table if not exists public.app_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null
);

insert into public.app_settings (key, value) values
  ('wod_daily_push', '{"on": true}'::jsonb)
on conflict (key) do nothing;

alter table public.app_settings enable row level security;

drop policy if exists app_settings_staff_read on public.app_settings;
create policy app_settings_staff_read on public.app_settings
  for select to authenticated using ((select public.is_staff()));

drop policy if exists app_settings_admin_update on public.app_settings;
create policy app_settings_admin_update on public.app_settings
  for update to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

revoke all on public.app_settings from anon, authenticated;
grant select on public.app_settings to authenticated;
grant update (value, updated_at, updated_by) on public.app_settings to authenticated;

-- 2) Clave del cron --------------------------------------------------------------

create or replace function public.check_cron_token(p_token text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(p_token, '') <> '' and exists (
    select 1 from vault.decrypted_secrets
    where name = 'cron_wod_token' and decrypted_secret = p_token
  );
$$;

revoke execute on function public.check_cron_token(text) from public, anon, authenticated;
grant execute on function public.check_cron_token(text) to service_role;

-- 3) La tarea de las 5:00 ------------------------------------------------------------

create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

select cron.unschedule('aviso-wod-dia')
where exists (select 1 from cron.job where jobname = 'aviso-wod-dia');

select cron.schedule(
  'aviso-wod-dia',
  '0 10 * * 1-5',
  $job$
    select net.http_get(
      url := 'https://www.ironfitclub.org/api/cron/wod-dia',
      headers := jsonb_build_object(
        'Authorization',
        'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'cron_wod_token')
      ),
      timeout_milliseconds := 30000
    );
  $job$
);
