-- =====================================================================
-- Boulder-Logbuch – Erweiterung: gemeinsame Hallen mit Skala + Admin
-- Einmal im Supabase „SQL Editor“ ausführen (nach supabase.sql).
-- VORHER unten bei „Admin festlegen“ deinen Benutzernamen eintragen!
-- =====================================================================

-- ---------- Admin-Vermerk ----------
-- Niemand kann ihn selbst setzen (keine Änderungsrechte auf profiles).
alter table public.profiles add column is_admin boolean not null default false;

create function public.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select is_admin from public.profiles where id = auth.uid()), false);
$$;

-- ---------- Hallen ----------
-- Vergleichsschlüssel: Kleinbuchstaben, nur Buchstaben/Ziffern
-- („Monkey Spot MG“ und „MonkeySpot.mg“ gelten als dieselbe Halle)
create function public.hall_key(n text) returns text
language sql immutable as $$
  select regexp_replace(lower(n), '[^a-z0-9äöüß]', '', 'g');
$$;

create table public.halls (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 2 and 40),
  scale text not null check (scale in ('fb', 'v', 'num', 'color')),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create unique index halls_key on public.halls (public.hall_key(name));

alter table public.halls enable row level security;
create policy "halls: für alle Angemeldeten sichtbar" on public.halls
  for select to authenticated using (true);
grant select on public.halls to authenticated;
-- Anlegen, Ändern, Löschen nur über die Funktionen unten

create function public.create_hall(p_name text, p_scale text) returns public.halls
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
  insert into public.halls (name, scale, created_by)
  values (trim(p_name), p_scale, auth.uid())
  returning * into created;
  return created;
end;
$$;

-- Admin: Name und/oder Skala ändern. Einträge werden mit umbenannt.
create function public.admin_update_hall(p_id uuid, p_name text, p_scale text) returns void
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
  update public.halls set name = trim(p_name), scale = p_scale where id = p_id;
  if old_name <> trim(p_name) then
    update public.entries set hall = trim(p_name) where hall = old_name;
  end if;
end;
$$;

-- Admin: Halle löschen (nur wenn keine Einträge sie verwenden)
create function public.admin_delete_hall(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  hall_name text;
  used int;
begin
  if not public.is_admin() then raise exception 'Nur für Admins.'; end if;
  select name into hall_name from public.halls where id = p_id;
  select count(*) into used from public.entries where hall = hall_name;
  if used > 0 then
    raise exception 'Die Halle wird noch in % Einträgen verwendet. Benenne sie stattdessen um.', used;
  end if;
  delete from public.halls where id = p_id;
end;
$$;

revoke execute on function public.create_hall(text, text) from public, anon;
revoke execute on function public.admin_update_hall(uuid, text, text) from public, anon;
revoke execute on function public.admin_delete_hall(uuid) from public, anon;
grant execute on function public.create_hall(text, text) to authenticated;
grant execute on function public.admin_update_hall(uuid, text, text) to authenticated;
grant execute on function public.admin_delete_hall(uuid) to authenticated;

-- ---------- Admin festlegen ----------
-- DEIN-BENUTZERNAME durch deinen Benutzernamen aus der App ersetzen (klein geschrieben).
update public.profiles set is_admin = true where username = 'basti';
