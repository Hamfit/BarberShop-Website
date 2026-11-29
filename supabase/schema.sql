-- Fade Society — multi-salon schema.
-- Paste into the Supabase SQL editor once, on a fresh project.
--
-- Isolation rule: every salon-owned row carries salon_id, RLS is enabled on
-- every table, and membership is checked by a security-definer function so
-- policies never recurse through salon_members.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------- salons

create table if not exists public.salons (
  id          uuid primary key default gen_random_uuid(),
  slug        text not null unique check (slug ~ '^[a-z0-9](?:[a-z0-9-]{1,28})[a-z0-9]$'),
  name        text not null check (char_length(name) between 1 and 60),
  phone       text,
  currency    text not null default '₦' check (char_length(currency) between 1 and 4),
  open_hours  int not null default 8 check (open_hours between 1 and 24),
  owner_id    uuid not null references auth.users (id) on delete cascade,
  created_at  timestamptz not null default now()
);

create table if not exists public.salon_members (
  salon_id uuid not null references public.salons (id) on delete cascade,
  user_id  uuid not null references auth.users (id) on delete cascade,
  role     text not null default 'barber' check (role in ('owner', 'barber')),
  created_at timestamptz not null default now(),
  primary key (salon_id, user_id)
);

-- Membership lookup that bypasses RLS (owner = postgres). Stable so the
-- planner can cache it inside a single statement.
create or replace function public.is_salon_member(target_salon uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.salon_members m
    where m.salon_id = target_salon and m.user_id = auth.uid()
  );
$$;

create or replace function public.owns_salon(target_salon uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.salon_members m
    where m.salon_id = target_salon and m.user_id = auth.uid() and m.role = 'owner'
  );
$$;

revoke all on function public.is_salon_member(uuid) from public;
revoke all on function public.owns_salon(uuid) from public;
grant execute on function public.is_salon_member(uuid) to authenticated, anon;
grant execute on function public.owns_salon(uuid) to authenticated;

-- ---------------------------------------------------------------- stations

create table if not exists public.stations (
  id        uuid primary key default gen_random_uuid(),
  salon_id  uuid not null references public.salons (id) on delete cascade,
  name      text not null check (char_length(name) between 1 and 40),
  sort      int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists stations_salon_idx on public.stations (salon_id, sort);

-- ---------------------------------------------------------------- services

create table if not exists public.services (
  id        uuid primary key default gen_random_uuid(),
  salon_id  uuid not null references public.salons (id) on delete cascade,
  name      text not null check (char_length(name) between 1 and 40),
  minutes   int not null default 30 check (minutes between 5 and 240),
  price     numeric(10, 2) not null default 0 check (price >= 0),
  active    boolean not null default true,
  created_at timestamptz not null default now()
);
create index if not exists services_salon_idx on public.services (salon_id);

-- ---------------------------------------------------------------- clients

create table if not exists public.clients (
  id          uuid primary key default gen_random_uuid(),
  salon_id    uuid not null references public.salons (id) on delete cascade,
  name        text not null check (char_length(name) between 1 and 60),
  phone       text,
  notes       text,
  cadence_days int not null default 21 check (cadence_days between 7 and 120),
  profile     jsonb,
  created_at  timestamptz not null default now()
);
create index if not exists clients_salon_idx on public.clients (salon_id, name);

-- ---------------------------------------------------------------- queue

create table if not exists public.queue_entries (
  id         uuid primary key default gen_random_uuid(),
  salon_id   uuid not null references public.salons (id) on delete cascade,
  client_id  uuid references public.clients (id) on delete set null,
  station_id uuid references public.stations (id) on delete set null,
  name       text not null default '',
  service_id uuid references public.services (id) on delete set null,
  status     text not null default 'waiting' check (status in ('waiting', 'chair')),
  order_index int not null default 0,
  added_at   timestamptz not null default now(),
  started_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists queue_salon_idx on public.queue_entries (salon_id, status, order_index);

-- ---------------------------------------------------------------- visits

create table if not exists public.visits (
  id           uuid primary key default gen_random_uuid(),
  salon_id     uuid not null references public.salons (id) on delete cascade,
  client_id    uuid references public.clients (id) on delete set null,
  station_id   uuid references public.stations (id) on delete set null,
  service_id   uuid references public.services (id) on delete set null,
  name         text not null,
  price        numeric(10, 2) not null default 0,
  tip          numeric(10, 2) not null default 0,
  payment      text not null default 'cash' check (payment in ('cash', 'card', 'transfer')),
  minutes      int not null default 0,
  wait_minutes int,
  profile      jsonb,
  started_at   timestamptz not null default now(),
  done_at      timestamptz not null default now(),
  created_at   timestamptz not null default now()
);
create index if not exists visits_salon_day_idx on public.visits (salon_id, done_at desc);

-- ---------------------------------------------------------------- booking requests

create table if not exists public.booking_requests (
  id         uuid primary key default gen_random_uuid(),
  salon_id   uuid not null references public.salons (id) on delete cascade,
  name       text not null check (char_length(name) between 1 and 60),
  phone      text,
  service_id uuid references public.services (id) on delete set null,
  when_text  text,
  status     text not null default 'new' check (status in ('new', 'confirmed', 'declined', 'done')),
  created_at timestamptz not null default now()
);
create index if not exists requests_salon_idx on public.booking_requests (salon_id, created_at desc);

-- ---------------------------------------------------------------- onboarding RPC

-- One transaction: salon, owner membership, first station, starter menu.
create or replace function public.create_salon(
  p_name text,
  p_slug text,
  p_currency text default '₦',
  p_phone text default null
) returns public.salons
language plpgsql
security definer
set search_path = public
as $$
declare
  created public.salons;
begin
  if auth.uid() is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;
  if p_slug !~ '^[a-z0-9](?:[a-z0-9-]{1,28})[a-z0-9]$' then
    raise exception 'Use 3–30 lowercase letters, numbers or hyphens.';
  end if;
  if exists (select 1 from public.salons s where s.slug = lower(p_slug)) then
    raise exception 'That salon address is taken.' using errcode = '23505';
  end if;

  insert into public.salons (slug, name, currency, phone, owner_id)
  values (lower(p_slug), p_name, coalesce(nullif(p_currency, ''), '₦'), nullif(p_phone, ''), auth.uid())
  returning * into created;

  insert into public.salon_members (salon_id, user_id, role) values (created.id, auth.uid(), 'owner');
  insert into public.stations (salon_id, name, sort) values (created.id, 'Station 1', 0);
  insert into public.services (salon_id, name, minutes, price) values
    (created.id, 'Skin fade', 45, 3500),
    (created.id, 'Adult haircut', 35, 2500),
    (created.id, 'Beard trim', 15, 1000);

  return created;
end;
$$;

revoke all on function public.create_salon(text, text, text, text) from public;
grant execute on function public.create_salon(text, text, text, text) to authenticated;

-- ---------------------------------------------------------------- RLS

alter table public.salons            enable row level security;
alter table public.salon_members     enable row level security;
alter table public.stations          enable row level security;
alter table public.services          enable row level security;
alter table public.clients            enable row level security;
alter table public.queue_entries      enable row level security;
alter table public.visits             enable row level security;
alter table public.booking_requests   enable row level security;

-- salons: members see their own; nobody updates another's.
drop policy if exists salons_read_members on public.salons;
create policy salons_read_members on public.salons
  for select to authenticated using (public.is_salon_member(id));

drop policy if exists salons_update_owner on public.salons;
create policy salons_update_owner on public.salons
  for update to authenticated using (public.owns_salon(id)) with check (public.owns_salon(id));

-- salon_members: see the roster of salons you belong to; only owners add staff.
drop policy if exists members_read_own on public.salon_members;
create policy members_read_own on public.salon_members
  for select to authenticated using (public.is_salon_member(salon_id));

drop policy if exists members_insert_owner on public.salon_members;
create policy members_insert_owner on public.salon_members
  for insert to authenticated with check (public.owns_salon(salon_id));

drop policy if exists members_delete_owner on public.salon_members;
create policy members_delete_owner on public.salon_members
  for delete to authenticated using (public.owns_salon(salon_id) and user_id <> auth.uid());

-- stations and services: public menu reads, member writes.
drop policy if exists stations_read_public on public.stations;
create policy stations_read_public on public.stations
  for select to anon, authenticated using (true);

drop policy if exists stations_write_members on public.stations;
create policy stations_write_members on public.stations
  for all to authenticated using (public.is_salon_member(salon_id)) with check (public.is_salon_member(salon_id));

drop policy if exists services_read_public on public.services;
create policy services_read_public on public.services
  for select to anon, authenticated using (active or public.is_salon_member(salon_id));

drop policy if exists services_write_members on public.services;
create policy services_write_members on public.services
  for all to authenticated using (public.is_salon_member(salon_id)) with check (public.is_salon_member(salon_id));

-- clients, queue and visits: staff only.
drop policy if exists clients_members on public.clients;
create policy clients_members on public.clients
  for all to authenticated using (public.is_salon_member(salon_id)) with check (public.is_salon_member(salon_id));

drop policy if exists queue_members on public.queue_entries;
create policy queue_members on public.queue_entries
  for all to authenticated using (public.is_salon_member(salon_id)) with check (public.is_salon_member(salon_id));

drop policy if exists visits_members on public.visits;
create policy visits_members on public.visits
  for all to authenticated using (public.is_salon_member(salon_id)) with check (public.is_salon_member(salon_id));

-- booking requests: anyone may ask; only staff may read or change.
drop policy if exists requests_insert_public on public.booking_requests;
create policy requests_insert_public on public.booking_requests
  for insert to anon, authenticated with check (true);

drop policy if exists requests_read_members on public.booking_requests;
create policy requests_read_members on public.booking_requests
  for select to authenticated using (public.is_salon_member(salon_id));

drop policy if exists requests_update_members on public.booking_requests;
create policy requests_update_members on public.booking_requests
  for update to authenticated using (public.is_salon_member(salon_id)) with check (public.is_salon_member(salon_id));

-- ---------------------------------------------------------------- public page

-- The public page needs the shop's name and menu, never its phone or owner.
create or replace view public.public_salons
with (security_invoker = false) as
  select id, slug, name, currency, open_hours from public.salons;

grant select on public.public_salons to anon, authenticated;

-- ---------------------------------------------------------------- realtime

-- One queue across every staff phone.
do $$
begin
  begin
    alter publication supabase_realtime add table public.queue_entries;
  exception when duplicate_object then null;
  end;
  begin
    alter publication supabase_realtime add table public.visits;
  exception when duplicate_object then null;
  end;
  begin
    alter publication supabase_realtime add table public.booking_requests;
  exception when duplicate_object then null;
  end;
end $$;

-- Realtime sends the old row only if it is part of the identity; full rows are
-- needed so a second phone can repaint without a refetch.
alter table public.queue_entries replica identity full;
alter table public.visits replica identity full;
