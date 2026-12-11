-- =============================================================================
-- Seguridad: nadie puede darse a sí mismo acceso al panel
-- =============================================================================
-- Tener una fila en `profiles` es lo que da acceso de staff (is_staff) y su
-- `role` por defecto es 'admin'. Había tres caminos para conseguirla sin permiso:
--
--   1. Crear una cuenta con la clave pública de la app sin los metadatos del
--      registro: handle_new_user le creaba un perfil 'admin'.
--   2. Insertar el propio perfil por la API (policy profiles_insert_self).
--   3. Cambiarse el `role` por la API (un coach podía pasar a admin).
--
-- El panel no usa ninguno: da los accesos con el service role (/admin/coaches y
-- la ficha del socio). En /admin/cuenta cada quien solo edita nombre y teléfono.
-- =============================================================================

-- 1) Una cuenta nueva nunca crea un perfil de staff.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  -- Cuentas creadas desde el panel (is_member): la ficha ya existe.
  if coalesce((new.raw_user_meta_data->>'is_member')::boolean, false) then
    return new;
  end if;

  -- Registro desde la web o la app: crea la ficha del socio, sin membresía.
  if coalesce((new.raw_user_meta_data->>'is_self_register')::boolean, false) then
    insert into public.members (full_name, phone, email, birthday, gender, user_id, reviewed_at)
    values (
      coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email, '@', 1)),
      coalesce(new.raw_user_meta_data->>'phone', ''),
      new.email,
      nullif(new.raw_user_meta_data->>'birthday', '')::date,
      nullif(new.raw_user_meta_data->>'gender', ''),
      new.id,
      null
    )
    on conflict do nothing;
  end if;

  -- Cualquier otra cuenta queda sin permisos hasta que un admin se los dé.
  return new;
end;
$function$;

-- 2) Los perfiles solo los crea el servidor.
drop policy if exists profiles_insert_self on public.profiles;
revoke insert, delete, truncate on public.profiles from anon, authenticated;

-- 3) Del propio perfil solo se editan nombre y teléfono, nunca el rol.
revoke update on public.profiles from anon, authenticated;
grant update (full_name, phone, updated_at) on public.profiles to authenticated;

-- Red extra: si algún día se crea un perfil sin indicar el rol, que falle.
alter table public.profiles alter column role drop default;
