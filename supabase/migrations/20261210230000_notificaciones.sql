-- =============================================================================
-- Avisos de la app (campana + push) e interruptores de WhatsApp
-- =============================================================================
-- 1) notifications: cada aviso que el servidor manda a un usuario. Alimenta la
--    campana de la app y guarda cómo le fue al push. También evita repetirlo
--    (dedupe_key).
-- 2) notice_channels: por cada tipo de aviso, si además sale por WhatsApp. Todo
--    empieza prendido: apagarlo es un interruptor en /admin/recordatorios.
-- =============================================================================

-- 1) Avisos --------------------------------------------------------------------

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  type text not null,
  title text not null,
  body text not null,
  -- Pantalla de la app que abre al tocarlo ('renew', 'comunidad', 'home'…).
  screen text,
  -- Con valor: no se repite para ese usuario (p. ej. 'membership_expiry|2026-12-20').
  dedupe_key text,
  created_at timestamptz not null default now(),
  read_at timestamptz,
  -- no_device: sin la app o sin permiso · sent: Expo lo aceptó ·
  -- delivered: Apple/Google lo aceptó · failed: no salió (ver push_error)
  push_status text not null default 'pending'
    check (push_status in ('pending', 'no_device', 'sent', 'delivered', 'failed')),
  push_error text,
  -- Comprobantes de Expo por revisar (duran 24 h).
  push_tickets text[] not null default '{}'
);

create index if not exists notifications_user_idx on public.notifications (user_id, created_at desc);
create index if not exists notifications_sent_idx on public.notifications (created_at) where push_status = 'sent';
create unique index if not exists notifications_dedupe_idx on public.notifications (user_id, dedupe_key);

alter table public.notifications enable row level security;

-- Cada quien lee los suyos. Crearlos y cambiarlos es solo del servidor; para
-- marcarlos como leídos está mark_my_notifications_read().
drop policy if exists notifications_own_read on public.notifications;
create policy notifications_own_read on public.notifications
  for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_admin()));

revoke all on public.notifications from anon, authenticated;
grant select on public.notifications to authenticated;

create or replace function public.mark_my_notifications_read()
returns void
language sql
security definer
set search_path to 'public'
as $$
  update public.notifications
  set read_at = now()
  where user_id = (select auth.uid()) and read_at is null
$$;

revoke execute on function public.mark_my_notifications_read() from public, anon;
grant execute on function public.mark_my_notifications_read() to authenticated;

-- 2) Interruptores de WhatsApp --------------------------------------------------

create table if not exists public.notice_channels (
  type text primary key,
  label text not null,
  whatsapp boolean not null default true,
  sort_order smallint not null default 0,
  updated_at timestamptz not null default now()
);

insert into public.notice_channels (type, label, sort_order) values
  ('admin_copy',           'Copia de cada aviso al gimnasio', 1),
  ('member_birthday',      'Cumpleaños',                      2),
  ('member_welcome',       'Bienvenida',                      3),
  ('member_winback',       'Reenganche',                      4),
  ('membership_activated', 'Membresía activada',              5),
  ('membership_expired',   'Membresía vencida',               6),
  ('membership_expiry',    'Membresía por vencer',            7),
  ('chatbot',              'Chatbot (responde solo)',         8)
on conflict (type) do nothing;

alter table public.notice_channels enable row level security;

drop policy if exists notice_channels_staff_read on public.notice_channels;
create policy notice_channels_staff_read on public.notice_channels
  for select to authenticated using ((select public.is_staff()));

drop policy if exists notice_channels_admin_update on public.notice_channels;
create policy notice_channels_admin_update on public.notice_channels
  for update to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

revoke all on public.notice_channels from anon, authenticated;
grant select on public.notice_channels to authenticated;
grant update (whatsapp, updated_at) on public.notice_channels to authenticated;

-- 3) ¿Quién tiene push? ---------------------------------------------------------
-- push_tokens solo lo lee su dueño; el panel necesita saber a quién le falta.

create or replace function public.push_adoption()
returns table (member_id uuid, full_name text, phone text, has_push boolean)
language plpgsql
stable
security definer
set search_path to 'public'
as $$
begin
  if not public.is_staff() then
    raise exception 'No autorizado';
  end if;
  return query
    select m.id, m.full_name, m.phone,
      exists (select 1 from public.push_tokens t where t.user_id = m.user_id)
    from public.members m
    where m.deleted_at is null
      and public.member_is_active(m.id)
    order by m.full_name;
end;
$$;

revoke execute on function public.push_adoption() from public, anon;
grant execute on function public.push_adoption() to authenticated;
