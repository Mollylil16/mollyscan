-- Retour arrière de 0002_functions puis 0001_init.
-- ATTENTION : DESTRUCTEUR (supprime toutes les données MollyScan). À n'utiliser que sur une base
-- de test ou juste après une première installation ratée. Exécuter dans le SQL Editor.
-- Les fichiers du bucket « posters » doivent être vidés depuis le dashboard avant la suppression du bucket.

begin;

-- 0002
drop function if exists public.event_stats(uuid);
drop function if exists public.events_progress(uuid[]);
drop function if exists public.sell_ticket(uuid, uuid, uuid, text, text, text, text, text);
drop function if exists public.redeem_ticket(uuid, text, uuid, text);
drop function if exists public.generate_tickets(uuid, text[]);
drop function if exists public.next_serials(uuid, integer);
drop function if exists public.replace_ticket_types(uuid, jsonb);
drop function if exists public.create_event(uuid, jsonb, jsonb);

-- 0001
drop policy if exists posters_insert_own_prefix on storage.objects;
drop policy if exists posters_select_own_prefix on storage.objects;
drop policy if exists posters_update_own_prefix on storage.objects;
delete from storage.buckets where id = 'posters';

drop trigger if exists on_auth_user_created on auth.users;
drop function if exists public.handle_new_user();

drop table if exists public.login_attempts;
drop table if exists public.print_links;
drop table if exists public.sales;
drop table if exists public.scans;
drop table if exists public.tickets;
drop table if exists public.scanners;
drop table if exists public.ticket_types;
drop table if exists public.events;
drop table if exists public.organizers;

drop function if exists public.ticket_types_freeze();
drop function if exists public.set_updated_at();

commit;
