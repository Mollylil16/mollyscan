-- MollyScan — 0003 : durcissement après recette E2E, audit sécurité et analyse profonde.
--
-- À coller tel quel dans le SQL Editor (une seule transaction ; rejouable : IF NOT EXISTS,
-- CREATE OR REPLACE, contraintes ajoutées seulement si absentes).
-- Aucune donnée supprimée. Changements de signature : redeem_ticket et sell_ticket (anciennes
-- signatures supprimées, les nouvelles les remplacent ; le code serveur livré avec cette migration
-- n'appelle que les nouvelles).
--
--  1. Scan idempotent : tickets.used_attempt, scans.source / attempt_id / replayed.
--  2. Liens imprimeur : print_links.revoked_at / max_downloads, table print_downloads,
--     register_print_download() (révocation, expiration, quota, atomique).
--  3. PDF en parties : print_parts().
--  4. Revente : events.wave_number, sales.idempotency_key, format de la réf. Wave,
--     chiffre d'affaires hors tickets annulés.
--  5. Limitation de débit générique : table rate_hits, rate_limit_hit().
--  6. Connexion scanneur atomique : login_attempt_begin() / login_attempt_succeeded().
--  7. Création d'événement idempotente : events.client_ref.

begin;

-- ============================================================================
-- Colonnes et tables
-- ============================================================================

-- 1. Scan idempotent
alter table public.tickets add column if not exists used_attempt uuid;

alter table public.scans add column if not exists source text;
alter table public.scans add column if not exists attempt_id uuid;
alter table public.scans add column if not exists replayed boolean not null default false;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'scans_source_check' and conrelid = 'public.scans'::regclass) then
    alter table public.scans add constraint scans_source_check check (source is null or source in ('camera', 'manual'));
  end if;
end;
$$;

-- 2. Liens imprimeur
alter table public.print_links add column if not exists revoked_at timestamptz;
alter table public.print_links add column if not exists max_downloads integer not null default 5;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'print_links_max_downloads_check' and conrelid = 'public.print_links'::regclass) then
    alter table public.print_links add constraint print_links_max_downloads_check check (max_downloads between 1 and 1000);
  end if;
end;
$$;

create table if not exists public.print_downloads (
  id          bigint generated always as identity primary key,
  link_id     uuid not null references public.print_links (id) on delete cascade,
  ip          text check (ip is null or char_length(ip) <= 64),
  user_agent  text check (user_agent is null or char_length(user_agent) <= 300),
  layout      text not null check (layout in ('a4', 'single')),
  part        integer not null check (part between 1 and 1000),
  created_at  timestamptz not null default now()
);

create index if not exists print_downloads_link_idx on public.print_downloads (link_id, created_at desc);

-- 4. Revente / numéro Wave / 7. idempotence de création
alter table public.events add column if not exists wave_number text;
alter table public.events add column if not exists client_ref uuid;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'events_wave_number_check' and conrelid = 'public.events'::regclass) then
    alter table public.events add constraint events_wave_number_check check (wave_number is null or wave_number ~ '^[0-9]{8,15}$');
  end if;
  -- NULL n'entre jamais en conflit : seuls les événements créés avec une clé sont concernés
  if not exists (select 1 from pg_constraint where conname = 'events_organizer_client_ref_key' and conrelid = 'public.events'::regclass) then
    alter table public.events add constraint events_organizer_client_ref_key unique (organizer_id, client_ref);
  end if;
end;
$$;

alter table public.sales add column if not exists idempotency_key uuid;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'sales_event_idempotency_key' and conrelid = 'public.sales'::regclass) then
    alter table public.sales add constraint sales_event_idempotency_key unique (event_id, idempotency_key);
  end if;
  -- Réf. Wave normalisée (majuscules, alphanumérique, 4..40). NOT VALID : les ventes antérieures
  -- ne sont pas revérifiées (pas de réécriture de données), seules les nouvelles lignes le sont.
  if not exists (select 1 from pg_constraint where conname = 'sales_wave_ref_format' and conrelid = 'public.sales'::regclass) then
    alter table public.sales add constraint sales_wave_ref_format
      check (payment_method <> 'wave' or payment_ref ~ '^[A-Z0-9]{4,40}$') not valid;
  end if;
end;
$$;

-- 5. Limitation de débit générique (ticket public, lien imprimeur…)
create table if not exists public.rate_hits (
  id          bigint generated always as identity primary key,
  bucket      text not null check (char_length(bucket) <= 200),
  created_at  timestamptz not null default now()
);

create index if not exists rate_hits_bucket_created_idx on public.rate_hits (bucket, created_at desc);
create index if not exists rate_hits_created_idx on public.rate_hits (created_at);

-- 6. Plafond global d'échecs de connexion : index partiel
create index if not exists login_attempts_failed_created_idx on public.login_attempts (created_at) where not success;

-- ============================================================================
-- Privilèges et RLS des nouveaux objets (Supabase accorde tout à anon/authenticated par défaut)
-- ============================================================================

revoke all on public.print_downloads, public.rate_hits from anon, authenticated;
grant all on public.print_downloads, public.rate_hits to service_role;
grant usage, select on all sequences in schema public to service_role;
alter table public.print_downloads enable row level security;
alter table public.rate_hits enable row level security;
-- aucune politique : service role uniquement

-- l'organisateur peut lire l'état de ses liens (jamais l'empreinte du jeton)
grant select (revoked_at, max_downloads) on public.print_links to authenticated;

-- ============================================================================
-- Fonctions
-- ============================================================================

-- ---------- Création d'événement idempotente (même signature) ----------
-- p_event.client_ref : rejouer avec la même clé renvoie l'événement déjà créé, sans doublon.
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

  insert into public.ticket_types (event_id, name, kind, price, quantity, color, sort)
  select v_id, x.name, x.kind, x.price, x.quantity, x.color, x.sort
  from jsonb_to_recordset(p_types) as x(name text, kind text, price integer, quantity integer, color text, sort integer);

  return v_id;
end;
$$;

-- ---------- Scan idempotent ----------
drop function if exists public.redeem_ticket(uuid, text, uuid, text);

-- p_attempt_id : identifiant d'UNE lecture physique, renvoyé à l'identique par le client lors d'un
-- nouvel essai après erreur réseau. Un ticket déjà utilisé n'est rendu « ok » (replayed) que si c'est
-- ce même essai, par ce même scanneur, qui l'a validé. Tout autre cas reste « already_used ».
create or replace function public.redeem_ticket(
  p_event_id    uuid,
  p_code        text,
  p_scanner_id  uuid,
  p_raw         text,
  p_source      text,
  p_attempt_id  uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ticket        public.tickets%rowtype;
  v_ok            boolean := false;
  v_replayed      boolean := false;
  v_result        text;
  v_first_used_at timestamptz;
  v_first_used_by text;
  v_ticket_json   jsonb;
  v_issued        integer;
  v_scanned       integer;
begin
  perform 1
  from public.scanners s
  where s.id = p_scanner_id and s.event_id = p_event_id and s.active;
  if not found then
    raise exception 'scanner not allowed for this event' using errcode = 'insufficient_privilege';
  end if;

  if p_source is not null and p_source not in ('camera', 'manual') then
    raise exception 'invalid scan source' using errcode = 'invalid_parameter_value';
  end if;

  if p_code is not null then
    update public.tickets t
       set status = 'used', used_at = now(), used_by = p_scanner_id, used_attempt = p_attempt_id
     where t.code = p_code and t.event_id = p_event_id and t.status = 'valid'
    returning t.* into v_ticket;
    v_ok := found;
  end if;

  if v_ok then
    v_result := 'ok';
  elsif p_code is null then
    v_result := 'invalid';
  else
    select t.* into v_ticket from public.tickets t where t.code = p_code;
    if not found then
      v_result := 'invalid';
    elsif v_ticket.event_id <> p_event_id then
      v_result := 'wrong_event';
      v_ticket := null;
    elsif v_ticket.status = 'void' then
      v_result := 'void';
    elsif v_ticket.status = 'used' then
      if p_attempt_id is not null
         and v_ticket.used_attempt = p_attempt_id
         and v_ticket.used_by = p_scanner_id then
        v_result := 'ok';
        v_replayed := true;
      else
        v_result := 'already_used';
        v_first_used_at := v_ticket.used_at;
        select s.label into v_first_used_by from public.scanners s where s.id = v_ticket.used_by;
      end if;
    else
      v_result := 'invalid';
    end if;
  end if;

  insert into public.scans (event_id, scanner_id, ticket_id, raw, result, source, attempt_id, replayed)
  values (p_event_id, p_scanner_id, v_ticket.id, left(p_raw, 200), v_result, p_source, p_attempt_id, v_replayed);

  update public.scanners
     set last_seen_at = now()
   where id = p_scanner_id
     and (last_seen_at is null or last_seen_at < now() - interval '1 minute');

  if v_ticket.id is not null then
    select jsonb_build_object(
             'code', v_ticket.code,
             'serial', v_ticket.serial,
             'typeName', tt.name,
             'kind', tt.kind,
             'color', tt.color,
             'buyerName', v_ticket.buyer_name)
      into v_ticket_json
    from public.ticket_types tt
    where tt.id = v_ticket.ticket_type_id;
  end if;

  select count(*)::integer, (count(*) filter (where t.status = 'used'))::integer
    into v_issued, v_scanned
  from public.tickets t
  where t.event_id = p_event_id;

  return jsonb_build_object(
    'result', v_result,
    'replayed', v_replayed,
    'ticket', v_ticket_json,
    'firstUsedAt', v_first_used_at,
    'firstUsedBy', v_first_used_by,
    'progress', jsonb_build_object('issued', v_issued, 'scanned', v_scanned)
  );
end;
$$;

-- ---------- Vente sur place : clé d'idempotence + réf. Wave normalisée ----------
drop function if exists public.sell_ticket(uuid, uuid, uuid, text, text, text, text, text);

-- p_payment_ref arrive normalisée par le serveur (majuscules, sans séparateurs) ; on la revérifie.
-- p_idempotency_key : un double envoi du même formulaire renvoie la même vente (cash comme Wave).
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

-- ---------- Statistiques : rejeux et ventes annulées exclus ----------
-- entriesTimeline : scans « ok » hors rejeux (une entrée = un ticket).
-- resaleCount / resaleRevenue / byScanner.sales|cash|wave : ventes dont le ticket n'est PAS annulé
-- (un ticket vendu puis annulé est présumé remboursé). byType.resold compte tous les tickets vendus.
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

  return jsonb_build_object(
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

-- ---------- PDF en parties ----------
-- Tickets imprimables : lot initial, statut 'valid' (ni utilisés ni annulés), ordonnés par série,
-- découpés en parties de p_part_size. Même filtre et même ordre que la lecture d'une partie côté serveur.
create or replace function public.print_parts(p_event_id uuid, p_type_id uuid, p_part_size integer)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with printable as (
    select t.serial, row_number() over (order by t.serial) as rn
    from public.tickets t
    where t.event_id = p_event_id
      and t.origin = 'batch'
      and t.status = 'valid'
      and (p_type_id is null or t.ticket_type_id = p_type_id)
  ),
  parts as (
    select ((rn - 1) / p_part_size + 1)::integer as part,
           min(serial) as from_serial,
           max(serial) as to_serial,
           count(*)::integer as n
    from printable
    group by 1
  )
  select jsonb_build_object(
    'totalTickets', (select count(*)::integer from printable),
    'partSize', p_part_size,
    'parts', coalesce((select jsonb_agg(jsonb_build_object(
                'part', p.part, 'fromSerial', p.from_serial, 'toSerial', p.to_serial, 'count', p.n)
              order by p.part) from parts p), '[]'::jsonb)
  );
$$;

-- ---------- Téléchargement via lien imprimeur (atomique) ----------
-- Verrouille le lien, vérifie révocation / expiration / quota, puis enregistre le téléchargement.
create or replace function public.register_print_download(
  p_token_hash  text,
  p_ip          text,
  p_user_agent  text,
  p_layout      text,
  p_part        integer
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_link  public.print_links%rowtype;
  v_count integer;
begin
  select * into v_link from public.print_links pl where pl.token_hash = p_token_hash for update;
  if not found then
    return jsonb_build_object('error', 'not_found');
  end if;
  if v_link.revoked_at is not null then
    return jsonb_build_object('error', 'revoked');
  end if;
  if v_link.expires_at <= now() then
    return jsonb_build_object('error', 'expired');
  end if;

  select count(*)::integer into v_count from public.print_downloads d where d.link_id = v_link.id;
  if v_count >= v_link.max_downloads then
    return jsonb_build_object('error', 'exhausted');
  end if;

  insert into public.print_downloads (link_id, ip, user_agent, layout, part)
  values (v_link.id, left(p_ip, 64), left(p_user_agent, 300), p_layout, p_part);

  return jsonb_build_object('eventId', v_link.event_id, 'downloadsLeft', v_link.max_downloads - v_count - 1);
end;
$$;

-- ---------- Limitation de débit générique ----------
-- Renvoie true si l'appel est autorisé (et le compte), false au-delà de p_max appels sur la fenêtre.
-- Verrou consultatif par seau : comptage + insertion atomiques.
create or replace function public.rate_limit_hit(p_bucket text, p_max integer, p_window_seconds integer)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  perform pg_advisory_xact_lock(hashtextextended('mollyscan:rate:' || p_bucket, 0));

  select count(*)::integer into v_count
  from public.rate_hits r
  where r.bucket = p_bucket and r.created_at > now() - make_interval(secs => p_window_seconds);
  if v_count >= p_max then
    return false;
  end if;

  insert into public.rate_hits (bucket) values (left(p_bucket, 200));

  -- purge opportuniste
  if random() < 0.01 then
    delete from public.rate_hits where created_at < now() - interval '1 day';
  end if;
  return true;
end;
$$;

-- ---------- Connexion scanneur : comptage + enregistrement atomiques ----------
-- Sérialisé par un verrou consultatif global (faible volume) : deux connexions simultanées ne
-- peuvent plus lire le même compteur. La tentative est enregistrée comme échec AVANT la vérification
-- du code ; login_attempt_succeeded() la requalifie. Une tentative refusée (429) n'est pas comptée,
-- pour ne pas prolonger indéfiniment le blocage global.
create or replace function public.login_attempt_begin(
  p_ip               text,
  p_max_per_ip       integer,
  p_max_global       integer,
  p_window_seconds   integer
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ip     integer;
  v_global integer;
  v_id     bigint;
begin
  perform pg_advisory_xact_lock(hashtextextended('mollyscan:scanner_login', 0));

  select count(*)::integer into v_ip
  from public.login_attempts a
  where a.ip = p_ip and not a.success and a.created_at > now() - make_interval(secs => p_window_seconds);
  if v_ip >= p_max_per_ip then
    return jsonb_build_object('allowed', false, 'scope', 'ip');
  end if;

  select count(*)::integer into v_global
  from public.login_attempts a
  where not a.success and a.created_at > now() - make_interval(secs => p_window_seconds);
  if v_global >= p_max_global then
    return jsonb_build_object('allowed', false, 'scope', 'global');
  end if;

  insert into public.login_attempts (ip, success) values (left(p_ip, 64), false) returning id into v_id;

  if random() < 0.05 then
    delete from public.login_attempts where created_at < now() - interval '1 day';
  end if;

  return jsonb_build_object('allowed', true, 'attemptId', v_id);
end;
$$;

create or replace function public.login_attempt_succeeded(p_attempt_id bigint)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.login_attempts set success = true where id = p_attempt_id;
$$;

-- ============================================================================
-- Droits d'exécution : service role uniquement
-- ============================================================================

revoke execute on function
  public.create_event(uuid, jsonb, jsonb),
  public.redeem_ticket(uuid, text, uuid, text, text, uuid),
  public.sell_ticket(uuid, uuid, uuid, text, text, text, text, text, uuid),
  public.event_stats(uuid),
  public.print_parts(uuid, uuid, integer),
  public.register_print_download(text, text, text, text, integer),
  public.rate_limit_hit(text, integer, integer),
  public.login_attempt_begin(text, integer, integer, integer),
  public.login_attempt_succeeded(bigint)
from public, anon, authenticated;

grant execute on function
  public.create_event(uuid, jsonb, jsonb),
  public.redeem_ticket(uuid, text, uuid, text, text, uuid),
  public.sell_ticket(uuid, uuid, uuid, text, text, text, text, text, uuid),
  public.event_stats(uuid),
  public.print_parts(uuid, uuid, integer),
  public.register_print_download(text, text, text, text, integer),
  public.rate_limit_hit(text, integer, integer),
  public.login_attempt_begin(text, integer, integer, integer),
  public.login_attempt_succeeded(bigint)
to service_role;

-- PostgREST : recharger le cache de schéma (nouvelles colonnes et signatures)
notify pgrst, 'reload schema';

commit;
