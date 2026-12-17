-- La cédula del registro no llegaba a la ficha del socio.
--
-- La web y la app la piden y la validan, y la mandan en los metadatos de la
-- cuenta, pero handle_new_user solo copiaba nombre, teléfono, correo,
-- cumpleaños y género. 62 socios quedaron sin cédula en el panel.
--
-- 1. handle_new_user copia la cédula. Si ya la tiene otra ficha (el registro lo
--    revisa antes con cedula_disponible, pero puede haber una carrera) la ficha
--    se crea sin cédula: con "on conflict do nothing" el choque dejaría la
--    cuenta sin ficha.
-- 2. Se recupera la cédula de quienes la escribieron al registrarse.

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_cedula text;
begin
  -- Cuentas creadas desde el panel (is_member): la ficha ya existe.
  if coalesce((new.raw_user_meta_data->>'is_member')::boolean, false) then
    return new;
  end if;

  -- Registro desde la web o la app: crea la ficha del socio, sin membresía.
  if coalesce((new.raw_user_meta_data->>'is_self_register')::boolean, false) then
    v_cedula := nullif(regexp_replace(coalesce(new.raw_user_meta_data->>'cedula', ''), '[^0-9]', '', 'g'), '');
    if v_cedula is not null
       and exists (select 1 from public.members where cedula = v_cedula and deleted_at is null) then
      v_cedula := null;
    end if;

    insert into public.members (full_name, phone, email, birthday, gender, cedula, user_id, reviewed_at)
    values (
      coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email, '@', 1)),
      coalesce(new.raw_user_meta_data->>'phone', ''),
      new.email,
      nullif(new.raw_user_meta_data->>'birthday', '')::date,
      nullif(new.raw_user_meta_data->>'gender', ''),
      v_cedula,
      new.id,
      null
    )
    on conflict do nothing;
  end if;

  -- Cualquier otra cuenta queda sin permisos hasta que un admin se los dé.
  return new;
end;
$$;

-- Recuperar las cédulas del registro (solo fichas vacías y sin chocar con otra).
with registro as (
  select m.id,
         regexp_replace(u.raw_user_meta_data->>'cedula', '[^0-9]', '', 'g') as cedula
  from public.members m
  join auth.users u on u.id = m.user_id
  where m.deleted_at is null
    and coalesce(m.cedula, '') = ''
    and coalesce(u.raw_user_meta_data->>'cedula', '') <> ''
),
unicas as (
  select r.id, r.cedula
  from registro r
  where length(r.cedula) = 10
    and (select count(*) from registro r2 where r2.cedula = r.cedula) = 1
    and not exists (
      select 1 from public.members o
      where o.cedula = r.cedula and o.deleted_at is null
    )
)
update public.members m
set cedula = unicas.cedula
from unicas
where m.id = unicas.id;
