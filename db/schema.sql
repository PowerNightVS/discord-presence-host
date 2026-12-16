-- Discord Presence Host: Postgres storage (Supabase, Neon or any Postgres 14+).
-- Run once as the database owner (Supabase: SQL editor, as `postgres`).
-- Then give the app role a password (see README → "Database") and use it in DATABASE_URL.

create schema if not exists dph;

create table if not exists dph.kv (
  key        text primary key,
  value      text not null,
  updated_at timestamptz not null default now()
);

create table if not exists dph.log (
  id         bigint generated always as identity primary key,
  entry      text not null,
  created_at timestamptz not null default now()
);

-- Private schema: not exposed through Supabase's Data API, and no access for API roles.
revoke all on schema dph from public;
do $$ begin
  if exists (select from pg_roles where rolname = 'anon') then
    execute 'revoke all on schema dph from anon, authenticated';
  end if;
end $$;

-- Least-privilege login role for the dashboard and the worker.
do $$ begin
  if not exists (select from pg_roles where rolname = 'dph_app') then
    create role dph_app login noinherit;
  end if;
end $$;

grant usage on schema dph to dph_app;
grant select, insert, update, delete on dph.kv, dph.log to dph_app;
grant usage, select on all sequences in schema dph to dph_app;

-- RLS as defence in depth: only dph_app may touch these rows.
alter table dph.kv  enable row level security;
alter table dph.log enable row level security;

drop policy if exists dph_app_all on dph.kv;
create policy dph_app_all on dph.kv for all to dph_app using (true) with check (true);

drop policy if exists dph_app_all on dph.log;
create policy dph_app_all on dph.log for all to dph_app using (true) with check (true);
