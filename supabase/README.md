# Supabase — MollyScan

## Appliquer les migrations

Ordre obligatoire : `migrations/0001_init.sql`, `migrations/0002_functions.sql`, puis
`migrations/0003_hardening.sql` (une transaction, rejouable ; remplace les signatures de
`redeem_ticket` et `sell_ticket` : déployer le code serveur correspondant en même temps).

**Option A — SQL Editor (le plus simple sur le plan gratuit)** : Dashboard → SQL Editor → coller le
contenu de `0001_init.sql` → Run, puis idem pour `0002_functions.sql`.

**Option B — Supabase CLI** :

```bash
npx supabase login
npx supabase link --project-ref <ref-du-projet>
npx supabase db push        # applique supabase/migrations/* dans l'ordre
```

Vérifications après application :

- Database → Tables : 9 tables, toutes avec « RLS enabled ».
- Storage : bucket `posters` **privé**, 10 Mo max, PNG/JPEG/WebP.
- Database → Functions : `redeem_ticket`, `sell_ticket`, `generate_tickets`, `next_serials`,
  `event_stats`, `events_progress`, `create_event`, `replace_ticket_types` et, après 0003,
  `print_parts`, `register_print_download`, `rate_limit_hit`, `login_attempt_begin`,
  `login_attempt_succeeded`.
- Advisors → Security : aucune alerte RLS attendue.

Retour arrière (destructeur, base de test uniquement) : `rollback/down_0002_0001.sql`.

## Réglages Auth (Dashboard → Authentication)

- **Sign In / Providers → Email** : laisser activé ; **désactiver « Confirm email »** au départ.
  Le SMTP intégré du plan gratuit n'envoie que quelques e-mails par heure : avec la confirmation
  activée, les inscriptions resteraient bloquées. À réactiver dès qu'un SMTP (Resend, Brevo…) est branché.
- **URL Configuration** :
  - *Site URL* : l'URL de production Vercel (ex. `https://mollyscan.vercel.app`) ;
  - *Redirect URLs* : ajouter `http://localhost:3000/**` et l'URL de prévisualisation Vercel
    (`https://*-<équipe>.vercel.app/**`).
- Mot de passe : longueur minimale 8 conseillée (Authentication → Policies / Password).

L'inscription doit transmettre `full_name`, `phone`, `org_name` dans `options.data` de
`supabase.auth.signUp()` : le déclencheur `on_auth_user_created` crée alors la ligne `organizers`.

## Variables d'environnement (Vercel → Settings → Environment Variables)

Voir `.env.example`. `SUPABASE_SERVICE_ROLE_KEY`, `TICKET_SIGNING_SECRET`, `SCANNER_SESSION_SECRET`
et `ACCESS_CODE_PEPPER` ne doivent **jamais** être préfixées `NEXT_PUBLIC_`.
Changer `TICKET_SIGNING_SECRET` invalide tous les QR déjà imprimés ; changer `ACCESS_CODE_PEPPER`
invalide tous les codes d'accès scanneur.

## Plan gratuit : points d'attention

- Le projet est mis en pause après 7 jours sans activité : le réveiller avant un événement.
- Pas de sauvegarde automatique téléchargeable : exporter le CSV des tickets avant l'événement.
- `login_attempts` et `rate_hits` sont purgées automatiquement (lignes de plus de 24 h).
