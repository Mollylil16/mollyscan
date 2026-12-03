-- MollyScan — 0007 : lien de paiement Wave Business facultatif par événement.
-- Si renseigné, la vitrine et l'écran de vente ouvrent ce lien avec le montant pré-rempli (?amount=).
alter table public.events add column if not exists wave_pay_link text;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'events_wave_pay_link_check' and conrelid = 'public.events'::regclass) then
    alter table public.events add constraint events_wave_pay_link_check check (
      wave_pay_link is null
      or (char_length(wave_pay_link) <= 300 and wave_pay_link ~ '^https://pay\.wave\.com/[A-Za-z0-9_./-]+/?$')
    );
  end if;
end;
$$;
notify pgrst, 'reload schema';
