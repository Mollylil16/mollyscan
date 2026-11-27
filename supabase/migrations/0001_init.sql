-- MollyScan — schéma initial (Postgres 17 / Supabase)
--
-- Principes :
--  * RLS activée sur toutes les tables. L'organisateur ne voit que ses données.
--  * Toutes les écritures sensibles (génération, scans, ventes, accès scanneur, liens imprimeur)
--    passent par les routes serveur avec la clé service role et les fonctions ci-dessous,
--    dont l'EXECUTE est retiré à anon/authenticated.
--  * Montants en FCFA, entiers.

-- ============================================================================
-- Utilitaires
-- ============================================================================

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ============================================================================
-- Tables
-- ============================================================================

create table public.organizers (
  id          uuid primary key references auth.users (id) on delete cascade,
  full_name   text not null default '' check (char_length(full_name) <= 120),
  phone       text check (phone is null or char_length(phone) <= 32),
  email       text check (email is null or char_length(email) <= 320),
  org_name    text check (org_name is null or char_length(org_name) <= 120),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table public.events (
  id              uuid primary key default gen_random_uuid(),
  organizer_id    uuid not null references public.organizers (id) on delete cascade,
  name            text not null check (char_length(name) between 2 and 120),
  venue           text not null check (char_length(venue) between 2 and 160),
  starts_at       timestamptz not null,
  description     text check (description is null or char_length(description) <= 2000),
  poster_path     text check (poster_path is null or char_length(poster_path) <= 512),
  ticket_bg_path  text check (ticket_bg_path is null or char_length(ticket_bg_path) <= 512),
  status          text not null default 'draft' check (status in ('draft', 'published')),
  allow_resale    boolean not null default false,
  resale_limit    integer check (resale_limit is null or resale_limit between 0 and 100000),
  ticket_seq      integer not null default 0 check (ticket_seq >= 0),
  generated_at    timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  -- publié <=> tickets générés
  constraint events_published_generated check ((status = 'published') = (generated_at is not null))
);

create index events_organizer_idx on public.events (organizer_id, created_at desc);

create table public.ticket_types (
  id          uuid primary key default gen_random_uuid(),
  event_id    uuid not null references public.events (id) on delete cascade,
  name        text not null check (char_length(name) between 1 and 40),
  kind        text not null check (kind in ('paid', 'invite')),
  price       integer,
  quantity    integer not null check (quantity between 1 and 5000),
  color       text not null default '#7C5CFF' check (color ~ '^#[0-9A-Fa-f]{6}$'),
  sort        integer not null default 0,
  created_at  timestamptz not null default now(),
  -- prix null si et seulement si invitation ; sinon entier strictement positif
  constraint ticket_types_price_kind check (
    (kind = 'invite' and price is null) or (kind = 'paid' and price is not null and price > 0)
  ),
  -- cible des clés étrangères composites (garantit que ticket et catégorie sont du même événement)
  constraint ticket_types_id_event_key unique (id, event_id)
);

create index ticket_types_event_idx on public.ticket_types (event_id, sort);

create table public.scanners (
  id                uuid primary key default gen_random_uuid(),
  event_id          uuid not null references public.events (id) on delete cascade,
  label             text not null check (char_length(label) between 1 and 60),
  access_code_hmac  text not null,
  can_resell        boolean not null default false,
  active            boolean not null default true,
  last_seen_at      timestamptz,
  created_at        timestamptz not null default now(),
  constraint scanners_access_code_hmac_key unique (access_code_hmac)
);

create index scanners_event_idx on public.scanners (event_id, created_at);

create table public.tickets (
  id              uuid primary key default gen_random_uuid(),
  event_id        uuid not null references public.events (id) on delete cascade,
  ticket_type_id  uuid not null,
  serial          integer not null check (serial > 0),
  -- base32 Crockford, 10 caractères
  code            text not null check (code ~ '^[0-9A-HJKMNP-TV-Z]{10}$'),
  status          text not null default 'valid' check (status in ('valid', 'used', 'void')),
  origin          text not null default 'batch' check (origin in ('batch', 'resale')),
  buyer_name      text check (buyer_name is null or char_length(buyer_name) <= 120),
  buyer_phone     text check (buyer_phone is null or char_length(buyer_phone) <= 32),
  used_at         timestamptz,
  used_by         uuid,
  created_at      timestamptz not null default now(),
  constraint tickets_code_key unique (code),
  constraint tickets_event_serial_key unique (event_id, serial),
  constraint tickets_ticket_type_fkey foreign key (ticket_type_id, event_id)
    references public.ticket_types (id, event_id),
  constraint tickets_used_by_fkey foreign key (used_by)
    references public.scanners (id) on delete set null,
  constraint tickets_used_consistency check ((status = 'used') = (used_at is not null))
);

create index tickets_event_status_idx on public.tickets (event_id, status);
create index tickets_type_status_idx on public.tickets (ticket_type_id, status);
create index tickets_event_used_at_idx on public.tickets (event_id, used_at) where used_at is not null;
create index tickets_used_by_idx on public.tickets (used_by) where used_by is not null;

create table public.scans (
  id          bigint generated always as identity primary key,
  event_id    uuid not null references public.events (id) on delete cascade,
  scanner_id  uuid,
  ticket_id   uuid,
  raw         text check (raw is null or char_length(raw) <= 200),
  result      text not null check (result in ('ok', 'already_used', 'invalid', 'wrong_event', 'void')),
  created_at  timestamptz not null default now(),
  constraint scans_scanner_id_fkey foreign key (scanner_id)
    references public.scanners (id) on delete set null,
  constraint scans_ticket_id_fkey foreign key (ticket_id)
    references public.tickets (id) on delete set null
);

create index scans_event_created_idx on public.scans (event_id, created_at desc);
create index scans_event_id_idx on public.scans (event_id, id desc);
create index scans_scanner_idx on public.scans (scanner_id, id desc);
create index scans_ticket_idx on public.scans (ticket_id) where ticket_id is not null;

create table public.sales (
  id              uuid primary key default gen_random_uuid(),
  event_id        uuid not null references public.events (id) on delete cascade,
  scanner_id      uuid,
  ticket_id       uuid not null,
  ticket_type_id  uuid not null,
  amount          integer not null check (amount > 0),
  payment_method  text not null check (payment_method in ('wave', 'cash')),
  payment_ref     text check (payment_ref is null or char_length(payment_ref) between 1 and 80),
  buyer_name      text check (buyer_name is null or char_length(buyer_name) <= 120),
  buyer_phone     text not null check (char_length(buyer_phone) between 6 and 32),
  created_at      timestamptz not null default now(),
  constraint sales_scanner_id_fkey foreign key (scanner_id)
    references public.scanners (id) on delete set null,
  constraint sales_ticket_id_fkey foreign key (ticket_id)
    references public.tickets (id) on delete cascade,
  constraint sales_ticket_type_id_fkey foreign key (ticket_type_id)
    references public.ticket_types (id),
  constraint sales_ticket_key unique (ticket_id),
  constraint sales_wave_ref check (payment_method <> 'wave' or payment_ref is not null)
);

create index sales_event_idx on public.sales (event_id, created_at desc);
create index sales_scanner_idx on public.sales (scanner_id);
create index sales_ticket_type_idx on public.sales (ticket_type_id);
-- une référence Wave ne sert qu'une fois par événement (anti double-encaissement)
create unique index sales_event_wave_ref_key on public.sales (event_id, payment_ref)
  where payment_method = 'wave';

create table public.print_links (
  id          uuid primary key default gen_random_uuid(),
  event_id    uuid not null references public.events (id) on delete cascade,
  token_hash  text not null,
  expires_at  timestamptz not null,
  created_at  timestamptz not null default now(),
  constraint print_links_token_hash_key unique (token_hash)
);

create index print_links_event_idx on public.print_links (event_id);

create table public.login_attempts (
  id          bigint generated always as identity primary key,
  ip          text not null check (char_length(ip) <= 64),
  success     boolean not null,
  created_at  timestamptz not null default now()
);

create index login_attempts_ip_created_idx on public.login_attempts (ip, created_at desc);
create index login_attempts_created_idx on public.login_attempts (created_at);

-- ============================================================================
-- Déclencheurs
-- ============================================================================

create trigger organizers_set_updated_at
  before update on public.organizers
  for each row execute function public.set_updated_at();

create trigger events_set_updated_at
  before update on public.events
  for each row execute function public.set_updated_at();

-- Profil organisateur créé à l'inscription (Supabase Auth)
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.organizers (id, email, full_name, phone, org_name)
  values (
    new.id,
    new.email,
    left(coalesce(nullif(btrim(new.raw_user_meta_data ->> 'full_name'), ''), ''), 120),
    left(nullif(btrim(new.raw_user_meta_data ->> 'phone'), ''), 32),
    left(nullif(btrim(new.raw_user_meta_data ->> 'org_name'), ''), 120)
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

-- (fonction « returns trigger » : non appelable en RPC, aucun EXECUTE à retirer)

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Catégories figées une fois l'événement publié (tickets générés).
-- Lors d'une suppression en cascade de l'événement, la ligne parente n'est plus visible : on laisse passer.
create or replace function public.ticket_types_freeze()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_status text;
begin
  select e.status into v_status
  from public.events e
  where e.id = case when tg_op = 'DELETE' then old.event_id else new.event_id end;

  if v_status = 'published' then
    raise exception 'ticket_types are frozen once the event is published'
      using errcode = 'check_violation';
  end if;

  if tg_op = 'UPDATE' and new.event_id <> old.event_id then
    raise exception 'ticket_types.event_id is immutable' using errcode = 'check_violation';
  end if;

  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

create trigger ticket_types_freeze
  before insert or update or delete on public.ticket_types
  for each row execute function public.ticket_types_freeze();

-- ============================================================================
-- Privilèges et RLS
-- ============================================================================
-- Supabase accorde par défaut tous les droits à anon/authenticated : on repart de zéro
-- et on n'accorde à authenticated que le strict nécessaire, colonne par colonne.

revoke all on public.organizers, public.events, public.ticket_types, public.scanners, public.tickets,
  public.scans, public.sales, public.print_links, public.login_attempts
  from anon, authenticated;

-- Le serveur (service role) garde un accès complet, même si les privilèges par défaut du projet changent.
grant all on public.organizers, public.events, public.ticket_types, public.scanners, public.tickets,
  public.scans, public.sales, public.print_links, public.login_attempts
  to service_role;
grant usage, select on all sequences in schema public to service_role;

alter table public.organizers     enable row level security;
alter table public.events         enable row level security;
alter table public.ticket_types   enable row level security;
alter table public.scanners       enable row level security;
alter table public.tickets        enable row level security;
alter table public.scans          enable row level security;
alter table public.sales          enable row level security;
alter table public.print_links    enable row level security;
alter table public.login_attempts enable row level security;

-- organizers : lecture / modification de son propre profil
grant select on public.organizers to authenticated;
grant update (full_name, phone, org_name) on public.organizers to authenticated;

create policy organizers_select_own on public.organizers
  for select to authenticated
  using (id = (select auth.uid()));

create policy organizers_update_own on public.organizers
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

-- events : l'organisateur gère ses événements. Statut, chemins d'affiche et compteur de série
-- ne sont modifiables que par le serveur (pas de privilège de colonne).
grant select on public.events to authenticated;
grant insert (organizer_id, name, venue, starts_at, description, allow_resale, resale_limit)
  on public.events to authenticated;
grant update (name, venue, starts_at, description, allow_resale, resale_limit)
  on public.events to authenticated;
grant delete on public.events to authenticated;

create policy events_select_own on public.events
  for select to authenticated
  using (organizer_id = (select auth.uid()));

create policy events_insert_own on public.events
  for insert to authenticated
  with check (organizer_id = (select auth.uid()));

create policy events_update_own on public.events
  for update to authenticated
  using (organizer_id = (select auth.uid()))
  with check (organizer_id = (select auth.uid()));

create policy events_delete_own_draft on public.events
  for delete to authenticated
  using (organizer_id = (select auth.uid()) and status = 'draft');

-- ticket_types : lecture ; écriture tant que l'événement est en brouillon
grant select on public.ticket_types to authenticated;
grant insert (event_id, name, kind, price, quantity, color, sort) on public.ticket_types to authenticated;
grant update (name, kind, price, quantity, color, sort) on public.ticket_types to authenticated;
grant delete on public.ticket_types to authenticated;

create policy ticket_types_select_own on public.ticket_types
  for select to authenticated
  using (event_id in (select e.id from public.events e where e.organizer_id = (select auth.uid())));

create policy ticket_types_insert_own_draft on public.ticket_types
  for insert to authenticated
  with check (event_id in (
    select e.id from public.events e where e.organizer_id = (select auth.uid()) and e.status = 'draft'
  ));

create policy ticket_types_update_own_draft on public.ticket_types
  for update to authenticated
  using (event_id in (
    select e.id from public.events e where e.organizer_id = (select auth.uid()) and e.status = 'draft'
  ))
  with check (event_id in (
    select e.id from public.events e where e.organizer_id = (select auth.uid()) and e.status = 'draft'
  ));

create policy ticket_types_delete_own_draft on public.ticket_types
  for delete to authenticated
  using (event_id in (
    select e.id from public.events e where e.organizer_id = (select auth.uid()) and e.status = 'draft'
  ));

-- Lecture seule pour les tables opérationnelles (écritures : serveur uniquement)
grant select on public.tickets, public.scans, public.sales to authenticated;
-- secrets hachés jamais exposés, même à leur propriétaire
grant select (id, event_id, label, can_resell, active, last_seen_at, created_at)
  on public.scanners to authenticated;
grant select (id, event_id, expires_at, created_at) on public.print_links to authenticated;

create policy tickets_select_own on public.tickets
  for select to authenticated
  using (event_id in (select e.id from public.events e where e.organizer_id = (select auth.uid())));

create policy scans_select_own on public.scans
  for select to authenticated
  using (event_id in (select e.id from public.events e where e.organizer_id = (select auth.uid())));

create policy sales_select_own on public.sales
  for select to authenticated
  using (event_id in (select e.id from public.events e where e.organizer_id = (select auth.uid())));

create policy scanners_select_own on public.scanners
  for select to authenticated
  using (event_id in (select e.id from public.events e where e.organizer_id = (select auth.uid())));

create policy print_links_select_own on public.print_links
  for select to authenticated
  using (event_id in (select e.id from public.events e where e.organizer_id = (select auth.uid())));

-- login_attempts : aucune politique, aucun privilège (service role uniquement)

-- ============================================================================
-- Storage : bucket privé « posters »
-- ============================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('posters', 'posters', false, 10485760, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Chemin attendu : {auth.uid()}/{event_id}/fichier
create policy posters_insert_own_prefix on storage.objects
  for insert to authenticated
  with check (bucket_id = 'posters' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy posters_select_own_prefix on storage.objects
  for select to authenticated
  using (bucket_id = 'posters' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy posters_update_own_prefix on storage.objects
  for update to authenticated
  using (bucket_id = 'posters' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'posters' and (storage.foldername(name))[1] = (select auth.uid())::text);
