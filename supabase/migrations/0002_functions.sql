-- MollyScan — fonctions métier (service role uniquement)
--
-- Toutes : security definer, search_path vide (noms entièrement qualifiés),
-- EXECUTE retiré à public/anon/authenticated. Appelées par les routes serveur
-- après contrôle des droits (organisateur propriétaire ou session scanneur).
-- Les erreurs métier sont renvoyées dans le JSON ({"error": "..."}), pas en exception,
-- sauf la violation d'unicité sur tickets.code (23505) que le serveur rejoue avec de nouveaux codes.

-- ============================================================================
-- Création d'événement + catégories (atomique)
-- ============================================================================

create or replace function public.create_event(p_organizer_id uuid, p_event jsonb, p_types jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  insert into public.events (organizer_id, name, venue, starts_at, description, allow_resale, resale_limit)
  values (
    p_organizer_id,
    p_event ->> 'name',
    p_event ->> 'venue',
    (p_event ->> 'starts_at')::timestamptz,
    p_event ->> 'description',
    coalesce((p_event ->> 'allow_resale')::boolean, false),
    (p_event ->> 'resale_limit')::integer
  )
  returning id into v_id;

  insert into public.ticket_types (event_id, name, kind, price, quantity, color, sort)
  select v_id, x.name, x.kind, x.price, x.quantity, x.color, x.sort
  from jsonb_to_recordset(p_types) as x(name text, kind text, price integer, quantity integer, color text, sort integer);

  return v_id;
end;
$$;

-- Remplace les catégories d'un événement brouillon. Renvoie false si l'événement est publié.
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

  insert into public.ticket_types (event_id, name, kind, price, quantity, color, sort)
  select p_event_id, x.name, x.kind, x.price, x.quantity, x.color, x.sort
  from jsonb_to_recordset(p_types) as x(name text, kind text, price integer, quantity integer, color text, sort integer);

  return true;
end;
$$;

-- ============================================================================
-- Numéros de série
-- ============================================================================

-- Réserve p_count numéros consécutifs ; renvoie le premier. Le verrou de ligne sur events
-- sérialise les réservations concurrentes.
create or replace function public.next_serials(p_event_id uuid, p_count integer)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_first integer;
begin
  if p_count is null or p_count < 1 or p_count > 10000 then
    raise exception 'invalid serial count' using errcode = 'invalid_parameter_value';
  end if;

  update public.events
     set ticket_seq = ticket_seq + p_count
   where id = p_event_id
  returning ticket_seq - p_count + 1 into v_first;

  if v_first is null then
    raise exception 'event not found' using errcode = 'no_data_found';
  end if;
  return v_first;
end;
$$;

-- ============================================================================
-- Génération des tickets « batch » (opération unique, idempotente)
-- ============================================================================
-- p_codes : exactement un code par ticket (somme des quantités), générés côté serveur
-- (crypto). Ordre d'attribution : catégories triées par sort, puis création.

create or replace function public.generate_tickets(p_event_id uuid, p_codes text[])
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event    public.events%rowtype;
  v_total    integer;
  v_inserted integer;
begin
  select * into v_event from public.events e where e.id = p_event_id for update;
  if not found then
    return jsonb_build_object('error', 'not_found');
  end if;
  if v_event.status <> 'draft' or v_event.generated_at is not null
     or exists (select 1 from public.tickets t where t.event_id = p_event_id) then
    return jsonb_build_object('error', 'already_generated');
  end if;
  if v_event.ticket_bg_path is null then
    return jsonb_build_object('error', 'no_poster');
  end if;

  select coalesce(sum(tt.quantity), 0)::integer into v_total
  from public.ticket_types tt where tt.event_id = p_event_id;

  if v_total = 0 then
    return jsonb_build_object('error', 'no_ticket_types');
  end if;
  if v_total > 10000 then
    return jsonb_build_object('error', 'too_many_tickets');
  end if;
  if coalesce(cardinality(p_codes), 0) <> v_total then
    return jsonb_build_object('error', 'code_count_mismatch', 'expected', v_total);
  end if;

  with tt as (
    select t.id,
           t.quantity,
           (sum(t.quantity) over (order by t.sort, t.created_at, t.id) - t.quantity) as start_offset
    from public.ticket_types t
    where t.event_id = p_event_id
  ),
  slots as (
    select tt.id as ticket_type_id, (tt.start_offset + g.n) as idx
    from tt
    cross join lateral generate_series(1, tt.quantity) as g(n)
  )
  insert into public.tickets (event_id, ticket_type_id, serial, code, status, origin)
  select p_event_id, s.ticket_type_id, (v_event.ticket_seq + s.idx)::integer, c.code, 'valid', 'batch'
  from slots s
  join unnest(p_codes) with ordinality as c(code, ord) on c.ord = s.idx;

  get diagnostics v_inserted = row_count;

  update public.events
     set ticket_seq = ticket_seq + v_inserted,
         status = 'published',
         generated_at = now()
   where id = p_event_id;

  return jsonb_build_object('generated', v_inserted);
end;
$$;

-- ============================================================================
-- Validation d'un scan (premier scan gagnant)
-- ============================================================================
-- p_code null = charge utile rejetée avant la base (QR forgé, format invalide) : on journalise
-- seulement. Sûr en concurrence : l'UPDATE ... WHERE status = 'valid' prend le verrou de ligne ;
-- le second scanneur attend, réévalue la condition sur la version validée (status = 'used')
-- et n'écrit rien, il obtient donc « already_used ».

create or replace function public.redeem_ticket(p_event_id uuid, p_code text, p_scanner_id uuid, p_raw text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ticket        public.tickets%rowtype;
  v_ok            boolean := false;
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

  if p_code is not null then
    update public.tickets t
       set status = 'used', used_at = now(), used_by = p_scanner_id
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
      -- ne rien révéler (ni journaliser) d'un ticket d'un autre événement
      v_result := 'wrong_event';
      v_ticket := null;
    elsif v_ticket.status = 'void' then
      v_result := 'void';
    elsif v_ticket.status = 'used' then
      v_result := 'already_used';
      v_first_used_at := v_ticket.used_at;
      select s.label into v_first_used_by from public.scanners s where s.id = v_ticket.used_by;
    else
      -- statut 'valid' alors que l'UPDATE n'a rien touché : état non attendu, on refuse
      v_result := 'invalid';
    end if;
  end if;

  insert into public.scans (event_id, scanner_id, ticket_id, raw, result)
  values (p_event_id, p_scanner_id, v_ticket.id, left(p_raw, 200), v_result);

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
    'ticket', v_ticket_json,
    'firstUsedAt', v_first_used_at,
    'firstUsedBy', v_first_used_by,
    'progress', jsonb_build_object('issued', v_issued, 'scanned', v_scanned)
  );
end;
$$;

-- ============================================================================
-- Vente sur place (atomique)
-- ============================================================================
-- Le prix vient de la catégorie (jamais du client). Le verrou sur events sérialise les ventes
-- d'un même événement : resale_limit et ticket_seq sont donc respectés en concurrence.
-- Une référence Wave déjà enregistrée avec les mêmes paramètres renvoie la vente existante
-- (rejeu idempotent) ; utilisée pour une autre vente, elle est refusée.

create or replace function public.sell_ticket(
  p_event_id        uuid,
  p_scanner_id      uuid,
  p_ticket_type_id  uuid,
  p_code            text,
  p_buyer_name      text,
  p_buyer_phone     text,
  p_payment_method  text,
  p_payment_ref     text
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

  if p_payment_method = 'wave' then
    select sa.scanner_id, sa.ticket_type_id, sa.buyer_phone, t.code, t.serial
      into v_existing
    from public.sales sa
    join public.tickets t on t.id = sa.ticket_id
    where sa.event_id = p_event_id and sa.payment_method = 'wave' and sa.payment_ref = p_payment_ref;
    if found then
      if v_existing.scanner_id = p_scanner_id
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
                            payment_ref, buyer_name, buyer_phone)
  values (p_event_id, p_scanner_id, v_ticket_id, p_ticket_type_id, v_type.price, p_payment_method,
          p_payment_ref, p_buyer_name, p_buyer_phone);

  update public.scanners set last_seen_at = now() where id = p_scanner_id;

  return jsonb_build_object(
    'replayed', false,
    'ticket', jsonb_build_object('code', p_code, 'serial', v_serial, 'typeName', v_type.name));
end;
$$;

-- ============================================================================
-- Progression (liste d'événements, écran scanneur)
-- ============================================================================

create or replace function public.events_progress(p_event_ids uuid[])
returns table (event_id uuid, issued integer, scanned integer, resold integer)
language sql
stable
security definer
set search_path = ''
as $$
  select t.event_id,
         count(*)::integer,
         (count(*) filter (where t.status = 'used'))::integer,
         (count(*) filter (where t.origin = 'resale'))::integer
  from public.tickets t
  where t.event_id = any (p_event_ids)
  group by t.event_id;
$$;

-- ============================================================================
-- Statistiques agrégées (forme exacte de EventStatsDTO)
-- ============================================================================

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
  where sa.event_id = p_event_id;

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
    where s.event_id = p_event_id and s.result = 'ok'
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
    where sa.event_id = p_event_id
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

-- ============================================================================
-- Droits d'exécution : service role uniquement
-- ============================================================================

revoke execute on function
  public.create_event(uuid, jsonb, jsonb),
  public.replace_ticket_types(uuid, jsonb),
  public.next_serials(uuid, integer),
  public.generate_tickets(uuid, text[]),
  public.redeem_ticket(uuid, text, uuid, text),
  public.sell_ticket(uuid, uuid, uuid, text, text, text, text, text),
  public.events_progress(uuid[]),
  public.event_stats(uuid)
from public, anon, authenticated;

grant execute on function
  public.create_event(uuid, jsonb, jsonb),
  public.replace_ticket_types(uuid, jsonb),
  public.next_serials(uuid, integer),
  public.generate_tickets(uuid, text[]),
  public.redeem_ticket(uuid, text, uuid, text),
  public.sell_ticket(uuid, uuid, uuid, text, text, text, text, text),
  public.events_progress(uuid[]),
  public.event_stats(uuid)
to service_role;
