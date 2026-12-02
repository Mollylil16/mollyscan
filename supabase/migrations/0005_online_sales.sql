-- MollyScan — 0005 : vente en ligne (paiement Wave manuel vérifié par l'organisateur).
--
-- À coller dans le SQL Editor (une transaction, rejouable). Aucune donnée supprimée.
--  * tickets.origin accepte 'online' ; tickets.order_id relie un billet à sa commande.
--  * ticket_types.online_quantity : quota en ligne séparé des billets imprimés (0 pour une invitation),
--    seule colonne modifiable après publication (déclencheur de gel assoupli pour elle seule).
--  * events.online_sales_enabled, events.slug (page publique /e/:slug), généré à l'insertion + rattrapage.
--  * table orders ; une réf. Wave ne sert qu'une fois par événement, en ligne (commande non rejetée)
--    comme au portail (sales) : vérifié dans create_order ET sell_ticket, sous le verrou de l'événement.
--  * fonctions : create_order, confirm_order, reject_order, set_online_sales, online_availability ;
--    create_event / replace_ticket_types (online_quantity), sell_ticket (réf. des commandes),
--    event_stats (bloc « online »).
--  * ticket_types.poster_path / ticket_bg_path / bg_aspect : créa facultative par catégorie.
--  * correctif de données : « DEMAIN Y’A PAS COURS » / VIP → payant 5000 (voir fin de fichier).

begin;

-- ============================================================================
-- Schéma
-- ============================================================================

-- tickets.origin : 'online'
alter table public.tickets drop constraint if exists tickets_origin_check;
alter table public.tickets add constraint tickets_origin_check check (origin in ('batch', 'resale', 'online'));

-- quota en ligne par catégorie
alter table public.ticket_types add column if not exists online_quantity integer not null default 0;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'ticket_types_online_quantity_check' and conrelid = 'public.ticket_types'::regclass) then
    alter table public.ticket_types add constraint ticket_types_online_quantity_check
      check (online_quantity between 0 and 5000 and (kind = 'paid' or online_quantity = 0));
  end if;
end;
$$;

-- créa facultative par catégorie (fond composé côté client ; bg_aspect = largeur/hauteur de la créa).
-- Modifiable après publication : le déclencheur de gel ne fige que nom, type, prix, quantité, couleur, ordre.
alter table public.ticket_types add column if not exists poster_path text;
alter table public.ticket_types add column if not exists ticket_bg_path text;
alter table public.ticket_types add column if not exists bg_aspect numeric;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'ticket_types_crea_check' and conrelid = 'public.ticket_types'::regclass) then
    alter table public.ticket_types add constraint ticket_types_crea_check check (
      (poster_path is null or char_length(poster_path) <= 512)
      and (ticket_bg_path is null or char_length(ticket_bg_path) <= 512)
      and (bg_aspect is null or bg_aspect between 0.5 and 10)
      and ((ticket_bg_path is null) = (bg_aspect is null))
    );
  end if;
end;
$$;

-- vente en ligne + slug public
alter table public.events add column if not exists online_sales_enabled boolean not null default false;
alter table public.events add column if not exists slug text;

-- slug : nom normalisé (sans accents, minuscules, tirets, 40 car.) + suffixe aléatoire de 5 caractères
create or replace function public.make_event_slug(p_name text)
returns text
language sql
volatile
set search_path = ''
as $$
  select coalesce(nullif(left(trim(both '-' from regexp_replace(
           lower(translate(coalesce(p_name, ''),
             'ÀÁÂÃÄÅàáâãäåÇçÈÉÊËèéêëÌÍÎÏìíîïÑñÒÓÔÕÖòóôõöÙÚÛÜùúûüÝýÿŒœÆæ’''',
             'AAAAAAaaaaaaCcEEEEeeeeIIIIiiiiNnOOOOOoooooUUUUuuuuYyyOoAa  ')),
           '[^a-z0-9]+', '-', 'g')), 40), ''), 'evenement')
         || '-' || substr(md5(random()::text || clock_timestamp()::text), 1, 5);
$$;

create or replace function public.events_set_slug()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_try integer := 0;
begin
  if new.slug is null then
    loop
      new.slug := public.make_event_slug(new.name);
      exit when not exists (select 1 from public.events e where e.slug = new.slug) or v_try >= 5;
      v_try := v_try + 1;
    end loop;
  end if;
  return new;
end;
$$;

drop trigger if exists events_set_slug on public.events;
create trigger events_set_slug
  before insert on public.events
  for each row execute function public.events_set_slug();

update public.events set slug = public.make_event_slug(name) where slug is null;
alter table public.events alter column slug set not null;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'events_slug_key' and conrelid = 'public.events'::regclass) then
    alter table public.events add constraint events_slug_key unique (slug);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'events_slug_format' and conrelid = 'public.events'::regclass) then
    alter table public.events add constraint events_slug_format check (slug ~ '^[a-z0-9-]{3,60}$');
  end if;
end;
$$;

-- commandes en ligne
create table if not exists public.orders (
  id               uuid primary key,
  event_id         uuid not null references public.events (id) on delete cascade,
  ticket_type_id   uuid not null,
  quantity         integer not null check (quantity between 1 and 10),
  amount           integer not null check (amount > 0),
  buyer_name       text not null check (char_length(buyer_name) between 2 and 120),
  buyer_phone      text not null check (buyer_phone ~ '^[0-9]{8,15}$'),
  wave_ref         text not null check (wave_ref ~ '^[A-Z0-9]{4,40}$'),
  status           text not null default 'pending' check (status in ('pending', 'confirmed', 'rejected', 'expired')),
  token_hash       text not null,
  idempotency_key  uuid,
  created_at       timestamptz not null default now(),
  decided_at       timestamptz,
  decided_by       uuid references public.organizers (id) on delete set null,
  constraint orders_token_hash_key unique (token_hash),
  constraint orders_event_idempotency_key unique (event_id, idempotency_key),
  constraint orders_ticket_type_fkey foreign key (ticket_type_id, event_id)
    references public.ticket_types (id, event_id)
);

create index if not exists orders_event_status_idx on public.orders (event_id, status, created_at desc);
create index if not exists orders_type_status_idx on public.orders (ticket_type_id, status);
-- une réf. Wave ne sert qu'une fois par événement parmi les commandes non rejetées
create unique index if not exists orders_event_wave_ref_key on public.orders (event_id, wave_ref) where status <> 'rejected';

alter table public.tickets add column if not exists order_id uuid;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'tickets_order_id_fkey' and conrelid = 'public.tickets'::regclass) then
    alter table public.tickets add constraint tickets_order_id_fkey foreign key (order_id)
      references public.orders (id) on delete set null;
  end if;
end;
$$;
create index if not exists tickets_order_idx on public.tickets (order_id) where order_id is not null;

-- privilèges / RLS : orders lisible par l'organisateur propriétaire, écrite par le serveur uniquement
revoke all on public.orders from anon, authenticated;
grant all on public.orders to service_role;
grant select (id, event_id, ticket_type_id, quantity, amount, buyer_name, buyer_phone, wave_ref, status,
              created_at, decided_at) on public.orders to authenticated;
alter table public.orders enable row level security;
drop policy if exists orders_select_own on public.orders;
create policy orders_select_own on public.orders
  for select to authenticated
  using (event_id in (select e.id from public.events e where e.organizer_id = (select auth.uid())));

-- ============================================================================
-- Gel des catégories : après publication, seule online_quantity peut changer
-- ============================================================================

create or replace function public.ticket_types_freeze()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_status text;
begin
  if tg_op = 'UPDATE' and new.event_id <> old.event_id then
    raise exception 'ticket_types.event_id is immutable' using errcode = 'check_violation';
  end if;

  select e.status into v_status
  from public.events e
  where e.id = case when tg_op = 'DELETE' then old.event_id else new.event_id end;

  if v_status = 'published' then
    if tg_op = 'UPDATE'
       and (new.name, new.kind, new.price, new.quantity, new.color, new.sort)
           is not distinct from (old.name, old.kind, old.price, old.quantity, old.color, old.sort) then
      return new; -- seul le quota en ligne change
    end if;
    raise exception 'ticket_types are frozen once the event is published'
      using errcode = 'check_violation';
  end if;

  return case when tg_op = 'DELETE' then old else new end;
end;
$$;
revoke execute on function public.ticket_types_freeze(), public.events_set_slug() from public, anon, authenticated;

-- ============================================================================
-- Fonctions mises à jour
-- ============================================================================
create or replace function public.create_event(p_organizer_id uuid, p_event jsonb, p_types jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_ref uuid := (p_event ->> 'client_ref')::uuid;
begin
  insert into public.events (organizer_id, name, venue, starts_at, description, allow_resale, resale_limit,
                             wave_number, client_ref)
  values (
    p_organizer_id,
    p_event ->> 'name',
    p_event ->> 'venue',
    (p_event ->> 'starts_at')::timestamptz,
    p_event ->> 'description',
    coalesce((p_event ->> 'allow_resale')::boolean, false),
    (p_event ->> 'resale_limit')::integer,
    p_event ->> 'wave_number',
    v_ref
  )
  on conflict (organizer_id, client_ref) do nothing
  returning id into v_id;

  if v_id is null then
    -- rejeu : l'événement existe déjà pour cette clé
    select e.id into v_id from public.events e where e.organizer_id = p_organizer_id and e.client_ref = v_ref;
    return v_id;
  end if;

  insert into public.ticket_types (event_id, name, kind, price, quantity, online_quantity, color, sort)
  select v_id, x.name, x.kind, x.price, x.quantity, coalesce(x.online_quantity, 0), x.color, x.sort
  from jsonb_to_recordset(p_types) as x(name text, kind text, price integer, quantity integer, online_quantity integer, color text, sort integer);

  return v_id;
end;
$$;

create or replace function public.replace_ticket_types(p_event_id uuid, p_types jsonb)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status text;
begin
  select e.status into v_status from public.events e where e.id = p_event_id for update;
  if v_status is distinct from 'draft' then
    return false;
  end if;

  delete from public.ticket_types where event_id = p_event_id;

  insert into public.ticket_types (event_id, name, kind, price, quantity, online_quantity, color, sort)
  select p_event_id, x.name, x.kind, x.price, x.quantity, coalesce(x.online_quantity, 0), x.color, x.sort
  from jsonb_to_recordset(p_types) as x(name text, kind text, price integer, quantity integer, online_quantity integer, color text, sort integer);

  return true;
end;
$$;

create or replace function public.sell_ticket(
  p_event_id         uuid,
  p_scanner_id       uuid,
  p_ticket_type_id   uuid,
  p_code             text,
  p_buyer_name       text,
  p_buyer_phone      text,
  p_payment_method   text,
  p_payment_ref      text,
  p_idempotency_key  uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event     public.events%rowtype;
  v_scanner   public.scanners%rowtype;
  v_type      public.ticket_types%rowtype;
  v_existing  record;
  v_count     integer;
  v_serial    integer;
  v_ticket_id uuid;
begin
  -- verrou : sérialise les ventes de l'événement (quota, numéros de série, unicité des références)
  select * into v_event from public.events e where e.id = p_event_id for update;
  if not found then
    return jsonb_build_object('error', 'not_found');
  end if;

  select * into v_scanner
  from public.scanners s
  where s.id = p_scanner_id and s.event_id = p_event_id and s.active;
  if not found or not v_scanner.can_resell or not v_event.allow_resale then
    return jsonb_build_object('error', 'forbidden');
  end if;
  if v_event.status <> 'published' then
    return jsonb_build_object('error', 'not_published');
  end if;

  -- rejeu par clé d'idempotence : on renvoie la vente déjà enregistrée
  if p_idempotency_key is not null then
    select sa.scanner_id, t.code, t.serial, tt.name as type_name
      into v_existing
    from public.sales sa
    join public.tickets t on t.id = sa.ticket_id
    join public.ticket_types tt on tt.id = sa.ticket_type_id
    where sa.event_id = p_event_id and sa.idempotency_key = p_idempotency_key;
    if found then
      if v_existing.scanner_id is distinct from p_scanner_id then
        return jsonb_build_object('error', 'idempotency_conflict');
      end if;
      return jsonb_build_object(
        'replayed', true,
        'ticket', jsonb_build_object('code', v_existing.code, 'serial', v_existing.serial, 'typeName', v_existing.type_name));
    end if;
  end if;

  select * into v_type
  from public.ticket_types tt
  where tt.id = p_ticket_type_id and tt.event_id = p_event_id;
  if not found or v_type.kind <> 'paid' then
    return jsonb_build_object('error', 'invalid_type');
  end if;

  if p_payment_method not in ('wave', 'cash') then
    return jsonb_build_object('error', 'invalid_payment_method');
  end if;
  if p_payment_method = 'wave' and p_payment_ref is null then
    return jsonb_build_object('error', 'payment_ref_required');
  end if;
  if p_payment_method = 'wave' and p_payment_ref !~ '^[A-Z0-9]{4,40}$' then
    return jsonb_build_object('error', 'invalid_payment_ref');
  end if;

  if p_payment_method = 'wave' then
    select sa.scanner_id, sa.ticket_type_id, sa.buyer_phone, t.code, t.serial
      into v_existing
    from public.sales sa
    join public.tickets t on t.id = sa.ticket_id
    where sa.event_id = p_event_id and sa.payment_method = 'wave' and sa.payment_ref = p_payment_ref;
    if found then
      -- même formulaire renvoyé sans clé d'idempotence : rejeu ; sinon réutilisation frauduleuse
      if p_idempotency_key is null
         and v_existing.scanner_id = p_scanner_id
         and v_existing.ticket_type_id = p_ticket_type_id
         and v_existing.buyer_phone = p_buyer_phone then
        return jsonb_build_object(
          'replayed', true,
          'ticket', jsonb_build_object('code', v_existing.code, 'serial', v_existing.serial, 'typeName', v_type.name));
      end if;
      return jsonb_build_object('error', 'payment_ref_used');
    end if;
    -- 0005 : la même référence ne peut pas avoir déjà servi à une commande en ligne
    if exists (select 1 from public.orders o
               where o.event_id = p_event_id and o.wave_ref = p_payment_ref and o.status <> 'rejected') then
      return jsonb_build_object('error', 'payment_ref_used');
    end if;
  end if;

  if v_event.resale_limit is not null then
    select count(*)::integer into v_count
    from public.tickets t
    where t.event_id = p_event_id and t.origin = 'resale';
    if v_count >= v_event.resale_limit then
      return jsonb_build_object('error', 'resale_limit_reached');
    end if;
  end if;

  v_serial := v_event.ticket_seq + 1;
  update public.events set ticket_seq = v_serial where id = p_event_id;

  insert into public.tickets (event_id, ticket_type_id, serial, code, status, origin, buyer_name, buyer_phone)
  values (p_event_id, p_ticket_type_id, v_serial, p_code, 'valid', 'resale', p_buyer_name, p_buyer_phone)
  returning id into v_ticket_id;

  insert into public.sales (event_id, scanner_id, ticket_id, ticket_type_id, amount, payment_method,
                            payment_ref, buyer_name, buyer_phone, idempotency_key)
  values (p_event_id, p_scanner_id, v_ticket_id, p_ticket_type_id, v_type.price, p_payment_method,
          case when p_payment_method = 'wave' then p_payment_ref end, p_buyer_name, p_buyer_phone, p_idempotency_key);

  update public.scanners set last_seen_at = now() where id = p_scanner_id;

  return jsonb_build_object(
    'replayed', false,
    'ticket', jsonb_build_object('code', p_code, 'serial', v_serial, 'typeName', v_type.name));
end;
$$;

create or replace function public.event_stats(p_event_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_issued     integer;
  v_scanned    integer;
  v_voided     integer;
  v_sales      integer;
  v_wave       bigint;
  v_cash       bigint;
  v_by_type    jsonb;
  v_timeline   jsonb;
  v_by_scanner jsonb;
  v_online     jsonb;
begin
  select count(*)::integer,
         (count(*) filter (where t.status = 'used'))::integer,
         (count(*) filter (where t.status = 'void'))::integer
    into v_issued, v_scanned, v_voided
  from public.tickets t
  where t.event_id = p_event_id;

  select count(*)::integer,
         coalesce(sum(sa.amount) filter (where sa.payment_method = 'wave'), 0),
         coalesce(sum(sa.amount) filter (where sa.payment_method = 'cash'), 0)
    into v_sales, v_wave, v_cash
  from public.sales sa
  join public.tickets t on t.id = sa.ticket_id
  where sa.event_id = p_event_id and t.status <> 'void';

  select coalesce(jsonb_agg(jsonb_build_object(
           'ticketTypeId', tt.id,
           'name', tt.name,
           'kind', tt.kind,
           'color', tt.color,
           'issued', coalesce(a.issued, 0),
           'resold', coalesce(a.resold, 0),
           'scanned', coalesce(a.scanned, 0),
           'voided', coalesce(a.voided, 0)
         ) order by tt.sort, tt.created_at, tt.id), '[]'::jsonb)
    into v_by_type
  from public.ticket_types tt
  left join (
    select t.ticket_type_id,
           count(*)::integer as issued,
           (count(*) filter (where t.origin = 'resale'))::integer as resold,
           (count(*) filter (where t.status = 'used'))::integer as scanned,
           (count(*) filter (where t.status = 'void'))::integer as voided
    from public.tickets t
    where t.event_id = p_event_id
    group by t.ticket_type_id
  ) a on a.ticket_type_id = tt.id
  where tt.event_id = p_event_id;

  select coalesce(jsonb_agg(jsonb_build_object('bucket', b.bucket, 'count', b.n) order by b.bucket), '[]'::jsonb)
    into v_timeline
  from (
    select date_bin(interval '15 minutes', s.created_at, timestamptz '2000-01-01 00:00:00+00') as bucket,
           count(*)::integer as n
    from public.scans s
    where s.event_id = p_event_id and s.result = 'ok' and not s.replayed
    group by 1
  ) b;

  select coalesce(jsonb_agg(jsonb_build_object(
           'scannerId', sc.id,
           'label', sc.label,
           'scans', coalesce(x.scans, 0),
           'sales', coalesce(y.sales, 0),
           'cash', coalesce(y.cash, 0),
           'wave', coalesce(y.wave, 0)
         ) order by sc.created_at, sc.id), '[]'::jsonb)
    into v_by_scanner
  from public.scanners sc
  left join (
    select s.scanner_id, count(*)::integer as scans
    from public.scans s
    where s.event_id = p_event_id
    group by s.scanner_id
  ) x on x.scanner_id = sc.id
  left join (
    select sa.scanner_id,
           count(*)::integer as sales,
           coalesce(sum(sa.amount) filter (where sa.payment_method = 'cash'), 0) as cash,
           coalesce(sum(sa.amount) filter (where sa.payment_method = 'wave'), 0) as wave
    from public.sales sa
    join public.tickets t on t.id = sa.ticket_id
    where sa.event_id = p_event_id and t.status <> 'void'
    group by sa.scanner_id
  ) y on y.scanner_id = sc.id
  where sc.event_id = p_event_id;

  -- vente en ligne : billets émis (hors annulés), recette des commandes confirmées, commandes en attente
  select jsonb_build_object(
           'count', (select count(*)::integer from public.tickets t
                     where t.event_id = p_event_id and t.origin = 'online' and t.status <> 'void'),
           'revenue', (select coalesce(sum(o.amount), 0) from public.orders o
                       where o.event_id = p_event_id and o.status = 'confirmed'),
           'pending', (select count(*)::integer from public.orders o
                       where o.event_id = p_event_id and o.status = 'pending'
                         and o.created_at > now() - interval '24 hours'))
    into v_online;

  return jsonb_build_object(
    'online', v_online,
    'totalIssued', v_issued,
    'totalScanned', v_scanned,
    'totalVoided', v_voided,
    'resaleCount', v_sales,
    'resaleRevenue', jsonb_build_object('wave', v_wave, 'cash', v_cash, 'total', v_wave + v_cash),
    'byType', v_by_type,
    'entriesTimeline', v_timeline,
    'byScanner', v_by_scanner
  );
end;
$$;

-- ============================================================================
-- Vente en ligne
-- ============================================================================
-- Places en ligne restantes d'une catégorie = online_quantity − billets 'online' émis (tous statuts)
-- − quantités des commandes 'pending' de moins de p_ttl_hours (elles réservent le quota).

create or replace function public.online_availability(p_event_id uuid, p_ttl_hours integer)
returns table (ticket_type_id uuid, remaining integer)
language sql
stable
security definer
set search_path = ''
as $$
  select tt.id,
         greatest(0, tt.online_quantity
           - (select count(*) from public.tickets t where t.ticket_type_id = tt.id and t.origin = 'online')
           - coalesce((select sum(o.quantity) from public.orders o
                       where o.ticket_type_id = tt.id and o.status = 'pending'
                         and o.created_at > now() - make_interval(hours => p_ttl_hours)), 0))::integer
  from public.ticket_types tt
  where tt.event_id = p_event_id and tt.kind = 'paid';
$$;

-- Commande publique. p_order_id et p_token_hash viennent du serveur (jeton = HMAC(secret, order_id)).
create or replace function public.create_order(
  p_order_id         uuid,
  p_event_id         uuid,
  p_ticket_type_id   uuid,
  p_quantity         integer,
  p_buyer_name       text,
  p_buyer_phone      text,
  p_wave_ref         text,
  p_token_hash       text,
  p_idempotency_key  uuid,
  p_ttl_hours        integer
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event     public.events%rowtype;
  v_type      public.ticket_types%rowtype;
  v_existing  uuid;
  v_remaining integer;
begin
  select * into v_event from public.events e where e.id = p_event_id for update;
  if not found then
    return jsonb_build_object('error', 'not_found');
  end if;

  if p_idempotency_key is not null then
    select o.id into v_existing from public.orders o
    where o.event_id = p_event_id and o.idempotency_key = p_idempotency_key;
    if found then
      return jsonb_build_object('orderId', v_existing, 'replayed', true);
    end if;
  end if;

  if not v_event.online_sales_enabled or v_event.status <> 'published' or v_event.starts_at <= now() then
    return jsonb_build_object('error', 'closed');
  end if;

  -- expiration paresseuse : libère le quota des commandes non confirmées à temps
  update public.orders
     set status = 'expired', decided_at = now()
   where event_id = p_event_id and status = 'pending'
     and created_at <= now() - make_interval(hours => p_ttl_hours);

  select * into v_type from public.ticket_types tt where tt.id = p_ticket_type_id and tt.event_id = p_event_id;
  if not found or v_type.kind <> 'paid' or v_type.online_quantity = 0 then
    return jsonb_build_object('error', 'invalid_type');
  end if;
  if p_quantity is null or p_quantity < 1 or p_quantity > 10 then
    return jsonb_build_object('error', 'invalid_quantity');
  end if;
  if p_wave_ref !~ '^[A-Z0-9]{4,40}$' then
    return jsonb_build_object('error', 'invalid_payment_ref');
  end if;

  -- une réf. Wave ne sert qu'une fois : commandes non rejetées ET ventes au portail
  if exists (select 1 from public.orders o
             where o.event_id = p_event_id and o.wave_ref = p_wave_ref and o.status <> 'rejected')
     or exists (select 1 from public.sales sa
                where sa.event_id = p_event_id and sa.payment_method = 'wave' and sa.payment_ref = p_wave_ref) then
    return jsonb_build_object('error', 'wave_ref_used');
  end if;

  select a.remaining into v_remaining
  from public.online_availability(p_event_id, p_ttl_hours) a
  where a.ticket_type_id = p_ticket_type_id;
  if coalesce(v_remaining, 0) < p_quantity then
    return jsonb_build_object('error', 'sold_out', 'remaining', coalesce(v_remaining, 0));
  end if;

  insert into public.orders (id, event_id, ticket_type_id, quantity, amount, buyer_name, buyer_phone, wave_ref,
                             token_hash, idempotency_key)
  values (p_order_id, p_event_id, p_ticket_type_id, p_quantity, v_type.price * p_quantity, p_buyer_name,
          p_buyer_phone, p_wave_ref, p_token_hash, p_idempotency_key);

  return jsonb_build_object('orderId', p_order_id, 'replayed', false);
end;
$$;

-- Confirmation par l'organisateur (idempotente) : crée p_quantity billets 'online'.
-- Une commande expirée peut encore être confirmée (le client a payé) si le quota le permet.
-- p_codes : un code par billet, générés côté serveur ; collision (23505) → le serveur rejoue.
create or replace function public.confirm_order(
  p_order_id    uuid,
  p_event_id    uuid,
  p_decided_by  uuid,
  p_codes       text[],
  p_ttl_hours   integer
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event     public.events%rowtype;
  v_order     public.orders%rowtype;
  v_remaining integer;
  v_live      boolean;
begin
  select * into v_event from public.events e where e.id = p_event_id for update;
  if not found then
    return jsonb_build_object('error', 'not_found');
  end if;
  select * into v_order from public.orders o where o.id = p_order_id and o.event_id = p_event_id for update;
  if not found then
    return jsonb_build_object('error', 'not_found');
  end if;
  if v_order.status = 'confirmed' then
    return jsonb_build_object('replayed', true);
  end if;
  if v_order.status = 'rejected' then
    return jsonb_build_object('error', 'already_rejected');
  end if;

  -- commande expirée (ou en attente hors délai) : elle ne réserve plus rien, on revérifie le quota
  v_live := v_order.status = 'pending' and v_order.created_at > now() - make_interval(hours => p_ttl_hours);
  if not v_live then
    select a.remaining into v_remaining
    from public.online_availability(p_event_id, p_ttl_hours) a
    where a.ticket_type_id = v_order.ticket_type_id;
    if coalesce(v_remaining, 0) < v_order.quantity then
      return jsonb_build_object('error', 'sold_out');
    end if;
  end if;

  if coalesce(cardinality(p_codes), 0) <> v_order.quantity then
    return jsonb_build_object('error', 'code_count_mismatch');
  end if;

  insert into public.tickets (event_id, ticket_type_id, serial, code, status, origin, buyer_name, buyer_phone, order_id)
  select p_event_id, v_order.ticket_type_id, (v_event.ticket_seq + c.ord)::integer, c.code, 'valid', 'online',
         v_order.buyer_name, v_order.buyer_phone, v_order.id
  from unnest(p_codes) with ordinality as c(code, ord);

  update public.events set ticket_seq = ticket_seq + v_order.quantity where id = p_event_id;
  update public.orders
     set status = 'confirmed', decided_at = now(), decided_by = p_decided_by
   where id = p_order_id;

  return jsonb_build_object('replayed', false);
end;
$$;

create or replace function public.reject_order(p_order_id uuid, p_event_id uuid, p_decided_by uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status text;
begin
  select o.status into v_status from public.orders o
  where o.id = p_order_id and o.event_id = p_event_id for update;
  if not found then
    return jsonb_build_object('error', 'not_found');
  end if;
  if v_status = 'confirmed' then
    return jsonb_build_object('error', 'already_confirmed');
  end if;
  if v_status <> 'rejected' then
    update public.orders set status = 'rejected', decided_at = now(), decided_by = p_decided_by where id = p_order_id;
  end if;
  return jsonb_build_object('ok', true);
end;
$$;

-- Activation et quotas en ligne (après publication). Un quota ne descend pas sous le déjà vendu/réservé.
create or replace function public.set_online_sales(p_event_id uuid, p_enabled boolean, p_quotas jsonb, p_ttl_hours integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event public.events%rowtype;
  q       record;
  v_kind  text;
  v_used  integer;
begin
  select * into v_event from public.events e where e.id = p_event_id for update;
  if not found then
    return jsonb_build_object('error', 'not_found');
  end if;
  if p_enabled and v_event.status <> 'published' then
    return jsonb_build_object('error', 'not_published');
  end if;

  for q in select * from jsonb_to_recordset(coalesce(p_quotas, '[]'::jsonb)) as x(ticket_type_id uuid, online_quantity integer)
  loop
    select tt.kind into v_kind from public.ticket_types tt where tt.id = q.ticket_type_id and tt.event_id = p_event_id;
    if v_kind is null then
      return jsonb_build_object('error', 'invalid_type', 'ticketTypeId', q.ticket_type_id);
    end if;
    if q.online_quantity is null or q.online_quantity < 0 or q.online_quantity > 5000
       or (v_kind = 'invite' and q.online_quantity <> 0) then
      return jsonb_build_object('error', 'invalid_quota', 'ticketTypeId', q.ticket_type_id);
    end if;
    select (select count(*) from public.tickets t where t.ticket_type_id = q.ticket_type_id and t.origin = 'online')
           + coalesce((select sum(o.quantity) from public.orders o
                       where o.ticket_type_id = q.ticket_type_id and o.status = 'pending'
                         and o.created_at > now() - make_interval(hours => p_ttl_hours)), 0)
      into v_used;
    if q.online_quantity < v_used then
      return jsonb_build_object('error', 'quota_below_sold', 'ticketTypeId', q.ticket_type_id, 'min', v_used);
    end if;
    update public.ticket_types set online_quantity = q.online_quantity where id = q.ticket_type_id;
    v_kind := null;
  end loop;

  update public.events set online_sales_enabled = p_enabled where id = p_event_id;
  return jsonb_build_object('ok', true);
end;
$$;

-- ============================================================================
-- Droits d'exécution : service role uniquement
-- ============================================================================

revoke execute on function
  public.create_event(uuid, jsonb, jsonb),
  public.replace_ticket_types(uuid, jsonb),
  public.sell_ticket(uuid, uuid, uuid, text, text, text, text, text, uuid),
  public.event_stats(uuid),
  public.online_availability(uuid, integer),
  public.create_order(uuid, uuid, uuid, integer, text, text, text, text, uuid, integer),
  public.confirm_order(uuid, uuid, uuid, text[], integer),
  public.reject_order(uuid, uuid, uuid),
  public.set_online_sales(uuid, boolean, jsonb, integer)
from public, anon, authenticated;

grant execute on function
  public.create_event(uuid, jsonb, jsonb),
  public.replace_ticket_types(uuid, jsonb),
  public.sell_ticket(uuid, uuid, uuid, text, text, text, text, text, uuid),
  public.event_stats(uuid),
  public.online_availability(uuid, integer),
  public.create_order(uuid, uuid, uuid, integer, text, text, text, text, uuid, integer),
  public.confirm_order(uuid, uuid, uuid, text[], integer),
  public.reject_order(uuid, uuid, uuid),
  public.set_online_sales(uuid, boolean, jsonb, integer)
to service_role;

-- ============================================================================
-- Correctif de données demandé par le client :
-- « DEMAIN Y’A PAS COURS » / catégorie « VIP » saisie à tort en invitation → payant 5000 FCFA.
-- Appliqué seulement si aucun billet de la catégorie n'est utilisé/annulé et qu'aucune vente n'existe.
-- Le déclencheur de gel est suspendu le temps de cette seule mise à jour.
-- ============================================================================
do $$
declare
  v_type_id uuid;
  v_n       integer;
begin
  select count(*)::integer, (array_agg(tt.id))[1] into v_n, v_type_id
  from public.ticket_types tt
  join public.events e on e.id = tt.event_id
  where regexp_replace(lower(e.name), '[^a-z]', '', 'g') = 'demainyapascours'
    and lower(btrim(tt.name)) = 'vip'
    and tt.kind = 'invite';

  if v_type_id is null then
    raise notice 'Correctif VIP : catégorie introuvable ou déjà payante, rien à faire.';
  elsif v_n > 1 then
    raise notice 'Correctif VIP : plusieurs catégories correspondent, rien modifié (à traiter à la main).';
  elsif exists (select 1 from public.tickets t where t.ticket_type_id = v_type_id and t.status <> 'valid')
     or exists (select 1 from public.sales sa where sa.ticket_type_id = v_type_id) then
    raise notice 'Correctif VIP : billets déjà utilisés/annulés ou ventes existantes, rien modifié.';
  else
    alter table public.ticket_types disable trigger ticket_types_freeze;
    update public.ticket_types set kind = 'paid', price = 5000 where id = v_type_id;
    alter table public.ticket_types enable trigger ticket_types_freeze;
    raise notice 'Correctif VIP appliqué : catégorie % passée en payant 5000 FCFA.', v_type_id;
  end if;
end;
$$;

notify pgrst, 'reload schema';

commit;
