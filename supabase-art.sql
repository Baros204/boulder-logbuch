-- Update: Art des Boulders + Schreibweise des Benutzernamens
-- Einmal komplett im SQL Editor ausführen.

-- 1) Art des Boulders (Warm-up / Projekt / Wiederholung)
alter table public.entries add column if not exists tag text
  check (tag is null or tag in ('warmup', 'project', 'repeat'));

-- 2) Anzeigename: gleiche Buchstaben wie der Benutzername, nur Groß-/Kleinschreibung frei
--    (Anmeldung und Einladen bleiben unabhängig von Groß-/Kleinschreibung)
alter table public.profiles add column if not exists display_name text
  check (display_name is null or lower(display_name) = username);

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  u text := lower(new.raw_user_meta_data ->> 'username');
  d text := trim(new.raw_user_meta_data ->> 'display_name');
begin
  insert into public.profiles (id, username, display_name)
  values (new.id, u, case when lower(d) = u then d else null end);
  return new;
end;
$$;

create or replace function public.set_display_name(p_name text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.profiles set display_name = trim(p_name)
   where id = auth.uid() and lower(trim(p_name)) = username;
  if not found then
    raise exception 'Nur Groß-/Kleinschreibung des eigenen Benutzernamens kann geändert werden.';
  end if;
end;
$$;
revoke execute on function public.set_display_name(text) from public, anon;
grant execute on function public.set_display_name(text) to authenticated;

-- 3) Deinen Namen gleich groß schreiben
update public.profiles set display_name = 'Basti' where username = 'basti';
