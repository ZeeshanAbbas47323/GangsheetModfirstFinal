-- Gangsheet Builder — AWS RDS / Aurora PostgreSQL schema (start-fresh).
-- Run once against a new cluster:  psql "$ADMIN_URL" -f db/schema.sql
-- Idempotent: safe to re-run.

create extension if not exists pgcrypto;  -- gen_random_uuid()

-- Users (custom email+password auth; password_hash is a bcrypt hash) ----------
create table if not exists public.users (
  id            uuid primary key default gen_random_uuid(),
  email         text not null unique,
  password_hash text not null,
  created_at    timestamptz not null default now()
);

-- Admins (role-based access, manageable from any host) ------------------------
create table if not exists public.admins (
  user_id    uuid primary key references public.users (id) on delete cascade,
  email      text,
  created_at timestamptz not null default now()
);
create index if not exists admins_email_idx on public.admins (lower(email));

-- Gallery assets (bytes live in S3 at s3_key; this row is the durable record) -
create table if not exists public.assets (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references public.users (id) on delete cascade,
  name          text not null,
  s3_key        text not null,
  mime_type     text not null,
  natural_width integer not null default 0,
  natural_height integer not null default 0,
  size_bytes    bigint  not null default 0,
  dpi           integer,
  bg_removed    boolean not null default false,
  upscaled      boolean not null default false,
  cropped       boolean not null default false,
  text_removed  boolean not null default false,
  created_at    timestamptz not null default now()
);
create index if not exists assets_user_created_idx
  on public.assets (user_id, created_at desc);

-- Export history (one row per export, with a unique Order ID) ------------------
create table if not exists public.export_history (
  id                 uuid primary key default gen_random_uuid(),
  user_id            uuid not null references public.users (id) on delete cascade,
  order_id           text not null unique,
  name               text not null,
  created_at         timestamptz not null default now(),
  format             text not null check (format in ('png','pdf')),
  dpi                integer not null,
  include_background boolean not null default false,
  crop_marks         boolean not null default false,
  include_bleed      boolean not null default false,
  width_in           numeric not null default 22.5,
  heights            jsonb   not null default '[]',
  item_count         integer not null default 0,
  sheet_count        integer not null default 0,
  storage_prefix     text,                 -- immutable S3 prefix of the exact files
  snapshot           jsonb   not null default '[]'
);
create index if not exists export_history_user_created_idx
  on public.export_history (user_id, created_at desc);

-- ---------------------------------------------------------------------------
-- IAM database authentication (production on EC2/ECS):
-- The master user (postgres) uses a password and CANNOT use IAM auth. Create a
-- dedicated app user granted rds_iam, then point DB_USER at it.
--
--   CREATE USER gangsheet_app LOGIN;
--   GRANT rds_iam TO gangsheet_app;
--   GRANT ALL ON SCHEMA public TO gangsheet_app;
--   GRANT ALL ON ALL TABLES IN SCHEMA public TO gangsheet_app;
--   ALTER DEFAULT PRIVILEGES IN SCHEMA public
--     GRANT ALL ON TABLES TO gangsheet_app;
--
-- The EC2/ECS role also needs the rds-db:connect IAM action (see aws/DEPLOY.md).
-- ---------------------------------------------------------------------------
