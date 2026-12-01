-- MollyScan — 0004 : la fonction de déclencheur handle_new_user ne doit pas être appelable en RPC
-- (conseiller de sécurité Supabase 0028/0029). Appliquée le 2026-12-01.
revoke execute on function public.handle_new_user() from public, anon, authenticated;
