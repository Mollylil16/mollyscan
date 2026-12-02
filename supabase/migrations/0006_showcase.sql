-- MollyScan — 0006 : vitrine publique (catalogue d'événements, page publique par structure, profil).
-- À coller dans le SQL Editor (une transaction, rejouable). Aucune donnée supprimée.
--  * organizers : slug unique (généré, personnalisable), public_name, bio, city, logo_path, links (clés fixes).
--  * events : city, listed (affiché dans la vitrine, défaut true).
--  * fold_text() : texte sans accents ni casse (recherche) ; catalog_events() / catalog_cities().
-- Téléphone et e-mail de l'organisateur ne sortent jamais de ces fonctions.

begin;

-- ============================================================================
-- Schéma
-- ============================================================================

alter table public.organizers add column if not exists slug text;
alter table public.organizers add column if not exists public_name text;
alter table public.organizers add column if not exists bio text;
alter table public.organizers add column if not exists city text;
alter table public.organizers add column if not exists logo_path text;
alter table public.organizers add column if not exists links jsonb not null default '{}'::jsonb;

alter table public.events add column if not exists city text;
alter table public.events add column if not exists listed boolean not null default true;

-- slug de structure : même règle que make_event_slug (nom normalisé + suffixe court)
create or replace function public.organizers_set_slug()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_try integer := 0;
begin
  if new.slug is null then
    loop
      new.slug := public.make_event_slug(coalesce(nullif(btrim(new.org_name), ''), nullif(btrim(new.full_name), ''), 'structure'));
      exit when not exists (select 1 from public.organizers o where o.slug = new.slug) or v_try >= 5;
      v_try := v_try + 1;
    end loop;
  end if;
  return new;
end;
$$;
revoke execute on function public.organizers_set_slug() from public, anon, authenticated;

drop trigger if exists organizers_set_slug on public.organizers;
create trigger organizers_set_slug
  before insert on public.organizers
  for each row execute function public.organizers_set_slug();

update public.organizers
   set slug = public.make_event_slug(coalesce(nullif(btrim(org_name), ''), nullif(btrim(full_name), ''), 'structure'))
 where slug is null;
alter table public.organizers alter column slug set not null;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'organizers_slug_key' and conrelid = 'public.organizers'::regclass) then
    alter table public.organizers add constraint organizers_slug_key unique (slug);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'organizers_showcase_check' and conrelid = 'public.organizers'::regclass) then
    alter table public.organizers add constraint organizers_showcase_check check (
      slug ~ '^[a-z0-9-]{3,60}$'
      and (public_name is null or char_length(public_name) between 2 and 80)
      and (bio is null or char_length(bio) <= 500)
      and (city is null or char_length(city) <= 60)
      and (logo_path is null or char_length(logo_path) <= 512)
      and jsonb_typeof(links) = 'object'
      -- seules ces clés sont admises
      and (links - array['facebook', 'instagram', 'tiktok', 'whatsapp', 'website']) = '{}'::jsonb
    );
  end if;
  if not exists (select 1 from pg_constraint where conname = 'events_city_check' and conrelid = 'public.events'::regclass) then
    alter table public.events add constraint events_city_check check (city is null or char_length(city) <= 60);
  end if;
end;
$$;

-- catalogue : événements visibles triés par date
create index if not exists events_catalog_idx on public.events (starts_at, id)
  where status = 'published' and online_sales_enabled and listed;
create index if not exists events_organizer_listed_idx on public.events (organizer_id, starts_at desc)
  where status = 'published' and listed;

-- l'organisateur peut modifier son profil public (le serveur passe par le service role de toute façon)
grant update (public_name, bio, city, logo_path, links) on public.organizers to authenticated;

-- ============================================================================
-- Fonctions
-- ============================================================================

-- Texte replié pour la recherche : minuscules, sans accents (unaccent n'est pas supposé installé).
create or replace function public.fold_text(p text)
returns text
language sql
immutable
parallel safe
set search_path = ''
as $$
  select lower(translate(coalesce(p, ''),
    'ÀÁÂÃÄÅàáâãäåÇçÈÉÊËèéêëÌÍÎÏìíîïÑñÒÓÔÕÖòóôõöÙÚÛÜùúûüÝýÿŒœÆæ’',
    'AAAAAAaaaaaaCcEEEEeeeeIIIIiiiiNnOOOOOoooooUUUUuuuuYyyOoAa'''));
$$;

-- Cartes d'événements de la vitrine.
--  p_past = false : à venir, publiés, vente en ligne activée, listés ; tri (starts_at, id) croissant,
--                   pagination par curseur (p_cursor_starts, p_cursor_id) ;
--  p_past = true  : terminés, publiés, listés (page d'une structure) ; tri décroissant.
-- p_q : recherche dans nom, lieu, ville, nom de structure ; p_city : ville exacte (repliée) ;
-- p_from / p_to : fenêtre de dates (calculée par le serveur pour « ce week-end » / « 30 jours »).
-- fromPrice : plus petit prix d'une catégorie en ligne ayant encore des places ; soldOut sinon.
create or replace function public.catalog_events(
  p_q              text,
  p_city           text,
  p_from           timestamptz,
  p_to             timestamptz,
  p_organizer_id   uuid,
  p_past           boolean,
  p_cursor_starts  timestamptz,
  p_cursor_id      uuid,
  p_limit          integer,
  p_ttl_hours      integer
)
returns table (
  id             uuid,
  slug           text,
  name           text,
  venue          text,
  city           text,
  starts_at      timestamptz,
  poster_path    text,
  org_slug       text,
  org_name       text,
  org_logo_path  text,
  from_price     integer,
  sold_out       boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  with q as (
    select '%' || replace(replace(replace(public.fold_text(btrim(coalesce(p_q, ''))), '\', '\\'), '%', '\%'), '_', '\_') || '%' as pattern
  )
  select e.id, e.slug, e.name, e.venue, e.city, e.starts_at, e.poster_path,
         o.slug, coalesce(nullif(btrim(o.public_name), ''), nullif(btrim(o.org_name), ''), o.full_name), o.logo_path,
         x.from_price, coalesce(x.sold_out, true)
  from public.events e
  join public.organizers o on o.id = e.organizer_id
  cross join q
  left join lateral (
    select (min(tt.price) filter (where a.remaining > 0))::integer as from_price,
           bool_and(a.remaining <= 0) as sold_out
    from public.online_availability(e.id, p_ttl_hours) a
    join public.ticket_types tt on tt.id = a.ticket_type_id
    where tt.online_quantity > 0
  ) x on true
  where e.status = 'published'
    and e.listed
    and (p_organizer_id is null or e.organizer_id = p_organizer_id)
    and (case when coalesce(p_past, false) then e.starts_at <= now()
              else e.online_sales_enabled and e.starts_at > now() end)
    and (p_from is null or e.starts_at >= p_from)
    and (p_to is null or e.starts_at < p_to)
    and (p_city is null or btrim(p_city) = '' or public.fold_text(btrim(e.city)) = public.fold_text(btrim(p_city)))
    and (p_q is null or btrim(p_q) = ''
         or public.fold_text(e.name || ' ' || e.venue || ' ' || coalesce(e.city, '') || ' '
                             || coalesce(o.public_name, '') || ' ' || coalesce(o.org_name, '') || ' ' || o.full_name)
            like q.pattern)
    and (p_cursor_starts is null
         or (case when coalesce(p_past, false) then (e.starts_at, e.id) < (p_cursor_starts, p_cursor_id)
                  else (e.starts_at, e.id) > (p_cursor_starts, p_cursor_id) end))
  order by case when coalesce(p_past, false) then null else e.starts_at end asc,
           case when coalesce(p_past, false) then e.starts_at end desc,
           e.id
  limit least(greatest(coalesce(p_limit, 24), 1), 100);
$$;

-- Villes des événements visibles à venir (une orthographe par ville repliée).
create or replace function public.catalog_cities()
returns table (city text)
language sql
stable
security definer
set search_path = ''
as $$
  select min(btrim(e.city))
  from public.events e
  where e.status = 'published' and e.online_sales_enabled and e.listed and e.starts_at > now()
    and e.city is not null and btrim(e.city) <> ''
  group by public.fold_text(btrim(e.city))
  order by 1
  limit 200;
$$;

revoke execute on function
  public.catalog_events(text, text, timestamptz, timestamptz, uuid, boolean, timestamptz, uuid, integer, integer),
  public.catalog_cities()
from public, anon, authenticated;

grant execute on function
  public.catalog_events(text, text, timestamptz, timestamptz, uuid, boolean, timestamptz, uuid, integer, integer),
  public.catalog_cities()
to service_role;

notify pgrst, 'reload schema';

commit;
