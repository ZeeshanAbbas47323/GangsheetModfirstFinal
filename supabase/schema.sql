-- Gangsheet Builder — Supabase schema for multi-user export history.
-- Run this in the Supabase SQL editor (Dashboard → SQL → New query).
--
-- Auth is handled by Supabase Auth (email magic-link is enabled by default).
-- Each row is owned by a user; row-level security ensures users only ever see
-- their own export history.

create table if not exists public.export_history (
  id                 uuid primary key default gen_random_uuid(),
  user_id            uuid not null references auth.users (id) on delete cascade,
  user_email         text,                       -- denormalized for the admin view
  order_id           text,                       -- unique human-readable order id (GS-YYYYMMDD-XXXX)
  name               text not null,
  created_at         timestamptz not null default now(),
  format             text not null check (format in ('png', 'pdf')),
  dpi                integer not null,
  include_background boolean not null default false,
  crop_marks         boolean not null default false,
  include_bleed      boolean not null default false,
  width_in           numeric not null default 22.5,
  heights            jsonb   not null default '[]',
  item_count         integer not null default 0,
  sheet_count        integer not null default 0,
  storage_path       text,                       -- folder in the "exports" bucket (if files were stored)
  snapshot           jsonb   not null default '[]'
);

-- For tables created before order_id existed: add it without data loss.
alter table public.export_history add column if not exists order_id text;

create index if not exists export_history_user_created_idx
  on public.export_history (user_id, created_at desc);

alter table public.export_history enable row level security;

-- Users can only read/insert/update/delete their own rows.
create policy "own rows - select" on public.export_history
  for select using (auth.uid() = user_id);
create policy "own rows - insert" on public.export_history
  for insert with check (auth.uid() = user_id);
create policy "own rows - delete" on public.export_history
  for delete using (auth.uid() = user_id);

-- Optional: auto-purge records older than 7 days (the UI also filters to 7 days).
-- Schedule with pg_cron if desired:
--   select cron.schedule('purge-export-history', '0 3 * * *',
--     $$ delete from public.export_history where created_at < now() - interval '7 days' $$);

-- ---------------------------------------------------------------------------
-- Storage bucket for the actual exported files (so the owner AND admins can
-- re-download the exact PNG/PDF). Files are stored at  {user_id}/{folder}/file.
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public)
  values ('exports', 'exports', false)
  on conflict (id) do nothing;

-- Users may write to / read their own folder (folder name = their user id).
create policy "exports - own files write" on storage.objects
  for insert with check (
    bucket_id = 'exports' and (storage.foldername(name))[1] = auth.uid()::text
  );
create policy "exports - own files read" on storage.objects
  for select using (
    bucket_id = 'exports' and (storage.foldername(name))[1] = auth.uid()::text
  );
-- Admins read all files via the service-role key (bypasses these policies).

-- ---------------------------------------------------------------------------
-- ADMIN ROLES (Supabase-managed). A user is an admin if they appear in this
-- table OR (as a bootstrap fallback) their email is in NEXT_PUBLIC_ADMIN_EMAILS.
-- Admin API routes read this table with the service key (bypasses RLS), so an
-- admin can sign in from ANY computer and download every user's files.
-- ---------------------------------------------------------------------------
create table if not exists public.admins (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  email      text,
  created_at timestamptz not null default now()
);
alter table public.admins enable row level security;
-- No public policies: only the service-role key (server) reads this table.

-- Seed your admin AFTER they have signed up once (so the auth user exists):
--   insert into public.admins (user_id, email)
--   select id, email from auth.users where email = 'shanimughalx342@gmail.com'
--   on conflict (user_id) do nothing;

-- ---------------------------------------------------------------------------
-- USER GALLERY (per-user image library). Bytes live in the private "gallery"
-- bucket at  {user_id}/{asset_id}; this table holds the metadata the builder
-- needs. RLS + the storage policies keep each gallery private to its owner.
-- ---------------------------------------------------------------------------
create table if not exists public.gallery_assets (
  id             text primary key,            -- client-generated asset id
  user_id        uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name           text not null,
  mime_type      text not null,
  natural_width  integer not null default 0,
  natural_height integer not null default 0,
  size_bytes     bigint  not null default 0,
  dpi            integer,
  bg_removed     boolean not null default false,
  upscaled       boolean not null default false,
  cropped        boolean not null default false,
  text_removed   boolean not null default false,
  storage_path   text not null,
  created_at     timestamptz not null default now()
);
create index if not exists gallery_assets_user_created_idx
  on public.gallery_assets (user_id, created_at);

alter table public.gallery_assets enable row level security;

drop policy if exists "gallery rows - select" on public.gallery_assets;
drop policy if exists "gallery rows - insert" on public.gallery_assets;
drop policy if exists "gallery rows - update" on public.gallery_assets;
drop policy if exists "gallery rows - delete" on public.gallery_assets;
create policy "gallery rows - select" on public.gallery_assets
  for select using (auth.uid() = user_id);
create policy "gallery rows - insert" on public.gallery_assets
  for insert with check (auth.uid() = user_id);
create policy "gallery rows - update" on public.gallery_assets
  for update using (auth.uid() = user_id);
create policy "gallery rows - delete" on public.gallery_assets
  for delete using (auth.uid() = user_id);

-- Private storage bucket for the gallery image bytes.
insert into storage.buckets (id, name, public)
  values ('gallery', 'gallery', false)
  on conflict (id) do nothing;

drop policy if exists "gallery files - select" on storage.objects;
drop policy if exists "gallery files - insert" on storage.objects;
drop policy if exists "gallery files - update" on storage.objects;
drop policy if exists "gallery files - delete" on storage.objects;
create policy "gallery files - select" on storage.objects
  for select using (
    bucket_id = 'gallery' and (storage.foldername(name))[1] = auth.uid()::text
  );
create policy "gallery files - insert" on storage.objects
  for insert with check (
    bucket_id = 'gallery' and (storage.foldername(name))[1] = auth.uid()::text
  );
create policy "gallery files - update" on storage.objects
  for update using (
    bucket_id = 'gallery' and (storage.foldername(name))[1] = auth.uid()::text
  );
create policy "gallery files - delete" on storage.objects
  for delete using (
    bucket_id = 'gallery' and (storage.foldername(name))[1] = auth.uid()::text
  );
