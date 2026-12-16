-- Update: Projekte über mehrere Tage + „Boulder abgebaut“
-- Einmal komplett im SQL Editor ausführen.
alter table public.entries add column if not exists pid text;            -- ID des ersten Projekt-Eintrags
alter table public.entries add column if not exists gone boolean not null default false;  -- Boulder abgebaut
