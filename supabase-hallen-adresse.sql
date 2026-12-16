-- =====================================================================
-- Boulder-Logbuch – Erweiterung: Adresse und Website für Hallen
-- Einmal im Supabase „SQL Editor“ ausführen (nach supabase-hallen.sql).
-- =====================================================================

alter table public.halls add column address text check (char_length(address) <= 200);
-- Nur echte Web-Adressen zulassen (schützt vor schädlichen Links wie „javascript:“)
alter table public.halls add column website text
  check (char_length(website) <= 200 and website ~* '^https?://[^\s]+$');

-- Anlegen: jetzt optional mit Adresse und Website
drop function public.create_hall(text, text);
create function public.create_hall(p_name text, p_scale text, p_address text default null, p_website text default null)
returns public.halls
language plpgsql security definer set search_path = '' as $$
declare
  existing public.halls;
  created public.halls;
begin
  if auth.uid() is null then raise exception 'Nicht angemeldet'; end if;
  if char_length(public.hall_key(p_name)) < 2 then
    raise exception 'Der Hallenname ist zu kurz.';
  end if;
  select * into existing from public.halls where public.hall_key(name) = public.hall_key(p_name);
  if found then
    raise exception 'Diese Halle gibt es schon als „%“.', existing.name;
  end if;
  insert into public.halls (name, scale, created_by, address, website)
  values (trim(p_name), p_scale, auth.uid(), nullif(trim(p_address), ''), nullif(trim(p_website), ''))
  returning * into created;
  return created;
end;
$$;

-- Adresse/Website ändern: wer die Halle angelegt hat, oder ein Admin
create function public.update_hall_info(p_id uuid, p_address text, p_website text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not (public.is_admin() or exists (
    select 1 from public.halls where id = p_id and created_by = auth.uid()
  )) then
    raise exception 'Nur wer die Halle angelegt hat oder ein Admin kann das ändern.';
  end if;
  update public.halls
  set address = nullif(trim(p_address), ''), website = nullif(trim(p_website), '')
  where id = p_id;
end;
$$;

-- Admin: zusätzlich Adresse und Website
drop function public.admin_update_hall(uuid, text, text);
create function public.admin_update_hall(p_id uuid, p_name text, p_scale text, p_address text, p_website text)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  old_name text;
begin
  if not public.is_admin() then raise exception 'Nur für Admins.'; end if;
  select name into old_name from public.halls where id = p_id;
  if old_name is null then raise exception 'Halle nicht gefunden.'; end if;
  if exists (select 1 from public.halls
             where id <> p_id and public.hall_key(name) = public.hall_key(p_name)) then
    raise exception 'Es gibt schon eine Halle mit diesem Namen.';
  end if;
  update public.halls
  set name = trim(p_name), scale = p_scale,
      address = nullif(trim(p_address), ''), website = nullif(trim(p_website), '')
  where id = p_id;
  if old_name <> trim(p_name) then
    update public.entries set hall = trim(p_name) where hall = old_name;
  end if;
end;
$$;

revoke execute on function public.create_hall(text, text, text, text) from public, anon;
revoke execute on function public.update_hall_info(uuid, text, text) from public, anon;
revoke execute on function public.admin_update_hall(uuid, text, text, text, text) from public, anon;
grant execute on function public.create_hall(text, text, text, text) to authenticated;
grant execute on function public.update_hall_info(uuid, text, text) to authenticated;
grant execute on function public.admin_update_hall(uuid, text, text, text, text) to authenticated;
