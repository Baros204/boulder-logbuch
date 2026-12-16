-- Update: Passwort vergessen / zurücksetzen (Admin vergibt ein vorläufiges Passwort)
-- Einmal komplett im SQL Editor ausführen.

create extension if not exists pgcrypto with schema extensions;

-- Nach dem Zurücksetzen muss die Person ein eigenes Passwort festlegen
alter table public.profiles add column if not exists must_change_pw boolean not null default false;

-- Offene Anfragen „Passwort vergessen“ (nur über die Funktionen unten erreichbar)
create table if not exists public.password_requests (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.password_requests enable row level security;

-- Anfrage stellen (auch ohne Anmeldung). Verrät nicht, ob es den Namen gibt.
create or replace function public.request_password_reset(p_username text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  target uuid;
begin
  select id into target from public.profiles where username = lower(trim(p_username));
  if target is not null then
    insert into public.password_requests (user_id) values (target)
    on conflict (user_id) do update set created_at = now();
  end if;
end;
$$;
revoke execute on function public.request_password_reset(text) from public;
grant execute on function public.request_password_reset(text) to anon, authenticated;

-- Admin: offene Anfragen anzeigen
create or replace function public.admin_password_requests()
returns table (username text, display_name text, requested_at timestamptz)
language sql security definer set search_path = '' as $$
  select p.username, p.display_name, r.created_at
    from public.password_requests r
    join public.profiles p on p.id = r.user_id
   where public.is_admin()
   order by r.created_at desc;
$$;
revoke execute on function public.admin_password_requests() from public, anon;
grant execute on function public.admin_password_requests() to authenticated;

-- Admin: vorläufiges Passwort vergeben. Gibt das neue Passwort zurück (wird nirgends gespeichert).
create or replace function public.admin_reset_password(p_username text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  target uuid;
  pw text;
begin
  if not public.is_admin() then
    raise exception 'Nur für Admins.';
  end if;
  select id into target from public.profiles where username = lower(trim(p_username));
  if target is null then
    raise exception 'Benutzer „%“ nicht gefunden.', trim(p_username);
  end if;
  pw := 'boulder-' || encode(extensions.gen_random_bytes(4), 'hex');
  update auth.users
     set encrypted_password = extensions.crypt(pw, extensions.gen_salt('bf')), updated_at = now()
   where id = target;
  -- bisherige Anmeldungen der Person beenden (falls erlaubt)
  begin
    delete from auth.sessions where user_id = target;
  exception when others then null;
  end;
  update public.profiles set must_change_pw = true where id = target;
  delete from public.password_requests where user_id = target;
  return pw;
end;
$$;
revoke execute on function public.admin_reset_password(text) from public, anon;
grant execute on function public.admin_reset_password(text) to authenticated;

-- Eigenes Passwort wurde geändert → Hinweis „bitte ändern“ entfernen
create or replace function public.password_changed() returns void
language sql security definer set search_path = '' as $$
  update public.profiles set must_change_pw = false where id = auth.uid();
$$;
revoke execute on function public.password_changed() from public, anon;
grant execute on function public.password_changed() to authenticated;
