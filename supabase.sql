-- =====================================================================
-- Boulder-Logbuch – Datenbank-Einrichtung für Supabase
-- Einmal komplett im Supabase „SQL Editor“ einfügen und auf „Run“ klicken.
-- =====================================================================

-- ---------- Tabellen ----------

-- Profil mit Benutzername (wird bei der Registrierung automatisch angelegt)
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text not null check (username ~ '^[a-z0-9_.-]{3,20}$'),
  created_at timestamptz not null default now()
);
create unique index profiles_username_key on public.profiles (username);

create table public.groups (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 40),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now()
);

-- status: 'invited' = eingeladen, 'member' = hat angenommen
create table public.group_members (
  group_id uuid not null references public.groups (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  status text not null check (status in ('invited', 'member')),
  invited_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (group_id, user_id)
);

create table public.entries (
  id text primary key,
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  date date not null,
  hall text not null,
  scale text not null,
  grade text not null,
  result text not null check (result in ('flash', 'top', 'fail')),
  attempts int not null check (attempts between 1 and 99),
  styles text[] not null default '{}',
  photo_path text,
  ts bigint not null,
  created_at timestamptz not null default now()
);
create index entries_user_date on public.entries (user_id, date desc);

-- Notizen getrennt, damit nur die eigene Person sie sehen kann
create table public.entry_notes (
  entry_id text primary key references public.entries (id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  note text not null
);

-- ---------- Profil bei Registrierung anlegen ----------
create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, username)
  values (new.id, lower(new.raw_user_meta_data ->> 'username'));
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------- Hilfsfunktionen für die Zugriffsregeln ----------

-- Alle Gruppen, in denen ich bin (auch nur eingeladen)
create function public.my_group_ids() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select group_id from public.group_members where user_id = auth.uid();
$$;

-- Darf ich die Einträge dieser Person sehen? (ich selbst oder beide angenommene Mitglieder derselben Gruppe)
create function public.shares_group(other uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select other = auth.uid() or exists (
    select 1
    from public.group_members a
    join public.group_members b on a.group_id = b.group_id
    where a.user_id = auth.uid() and a.status = 'member'
      and b.user_id = other and b.status = 'member'
  );
$$;

-- Darf ich den Benutzernamen dieser Person sehen? (gemeinsame Gruppe, auch als Eingeladene)
create function public.knows_user(other uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select other = auth.uid() or exists (
    select 1
    from public.group_members a
    join public.group_members b on a.group_id = b.group_id
    where a.user_id = auth.uid() and b.user_id = other
  );
$$;

-- Für Foto-Ordner: Ordnername ist die Benutzer-ID
create function public.can_see_folder(folder text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
begin
  return public.shares_group(folder::uuid);
exception when invalid_text_representation then
  return false;
end;
$$;

-- ---------- Zugriffsregeln (Row Level Security) ----------
alter table public.profiles enable row level security;
alter table public.groups enable row level security;
alter table public.group_members enable row level security;
alter table public.entries enable row level security;
alter table public.entry_notes enable row level security;

create policy "profiles: sichtbar für Gruppen-Kontakte" on public.profiles
  for select to authenticated using (public.knows_user(id));

create policy "groups: sichtbar für Mitglieder und Eingeladene" on public.groups
  for select to authenticated using (id in (select public.my_group_ids()));
create policy "groups: Leitung darf umbenennen" on public.groups
  for update to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy "groups: Leitung darf löschen" on public.groups
  for delete to authenticated using (owner_id = auth.uid());

create policy "group_members: sichtbar innerhalb der Gruppe" on public.group_members
  for select to authenticated using (group_id in (select public.my_group_ids()));
-- Selbst austreten (außer als Leitung) oder als Leitung andere entfernen
create policy "group_members: austreten oder entfernen" on public.group_members
  for delete to authenticated using (
    exists (
      select 1 from public.groups g
      where g.id = group_members.group_id
        and (
          (group_members.user_id = auth.uid() and g.owner_id <> auth.uid())
          or (g.owner_id = auth.uid() and group_members.user_id <> auth.uid())
        )
    )
  );

create policy "entries: eigene und von Gruppenmitgliedern lesen" on public.entries
  for select to authenticated using (public.shares_group(user_id));
create policy "entries: nur eigene anlegen" on public.entries
  for insert to authenticated with check (user_id = auth.uid());
create policy "entries: nur eigene ändern" on public.entries
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "entries: nur eigene löschen" on public.entries
  for delete to authenticated using (user_id = auth.uid());

create policy "entry_notes: nur eigene" on public.entry_notes
  for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

grant select on public.profiles, public.groups, public.group_members to authenticated;
grant update, delete on public.groups to authenticated;
grant delete on public.group_members to authenticated;
grant select, insert, update, delete on public.entries, public.entry_notes to authenticated;

-- ---------- Aktionen (Gruppen anlegen, einladen, antworten) ----------
create function public.create_group(p_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  gid uuid;
begin
  if auth.uid() is null then raise exception 'Nicht angemeldet'; end if;
  insert into public.groups (name, owner_id) values (trim(p_name), auth.uid()) returning id into gid;
  insert into public.group_members (group_id, user_id, status) values (gid, auth.uid(), 'member');
  return gid;
end;
$$;

create function public.invite_user(p_group uuid, p_username text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  target uuid;
begin
  if not exists (select 1 from public.groups where id = p_group and owner_id = auth.uid()) then
    raise exception 'Nur die Gruppenleitung kann einladen.';
  end if;
  select id into target from public.profiles where username = lower(trim(p_username));
  if target is null then
    raise exception 'Benutzer „%“ nicht gefunden.', trim(p_username);
  end if;
  if exists (select 1 from public.group_members where group_id = p_group and user_id = target) then
    raise exception 'Diese Person ist schon in der Gruppe oder eingeladen.';
  end if;
  insert into public.group_members (group_id, user_id, status, invited_by)
  values (p_group, target, 'invited', auth.uid());
end;
$$;

create function public.respond_invite(p_group uuid, p_accept boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_accept then
    update public.group_members set status = 'member'
    where group_id = p_group and user_id = auth.uid() and status = 'invited';
  else
    delete from public.group_members
    where group_id = p_group and user_id = auth.uid() and status = 'invited';
  end if;
end;
$$;

revoke execute on function public.create_group(text) from public, anon;
revoke execute on function public.invite_user(uuid, text) from public, anon;
revoke execute on function public.respond_invite(uuid, boolean) from public, anon;
grant execute on function public.create_group(text) to authenticated;
grant execute on function public.invite_user(uuid, text) to authenticated;
grant execute on function public.respond_invite(uuid, boolean) to authenticated;

-- ---------- Foto-Speicher ----------
-- Privater Bucket, max. 2 MB pro Foto, nur JPEG. Pfad: <benutzer-id>/<eintrag-id>.jpg
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('photos', 'photos', false, 2097152, array['image/jpeg']);

create policy "photos: eigene hochladen" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'photos' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "photos: eigene ersetzen" on storage.objects
  for update to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'photos' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "photos: eigene löschen" on storage.objects
  for delete to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "photos: eigene und von Gruppenmitgliedern ansehen" on storage.objects
  for select to authenticated
  using (bucket_id = 'photos' and public.can_see_folder((storage.foldername(name))[1]));
