# MollyScan — Billetterie événementielle

Plateforme pour structures événementielles et particuliers : création d'événement, génération de
tickets QR à partir de l'affiche (rendue en 9:16), PDF pour l'imprimeur, contrôle d'accès au
portail par des scanneurs, revente sur place (Wave / espèces) avec envoi WhatsApp.

Langue de l'interface : **français**. Monnaie : **FCFA** (entiers, pas de décimales).
Hébergement : **Vercel**. Données : **Supabase (plan gratuit)** — Postgres + Auth + Storage.

## Stack

- Next.js (App Router, TypeScript, `src/`), Tailwind CSS v4
- `@supabase/ssr` + `@supabase/supabase-js`
- `zod` (validation de toutes les entrées d'API)
- `qrcode` (génération QR, serveur et navigateur), `pdf-lib` + `@pdf-lib/fontkit` (PDF imprimeur)
- `qr-scanner` (caméra du scanneur), `jose` (session scanneur signée)
- `motion` (animations), `lucide-react` (icônes)

## Parcours

1. **Organisateur** s'inscrit (nom, téléphone, e-mail, nom de structure optionnel) — Supabase Auth e-mail + mot de passe.
2. Crée un événement : nom, lieu, date/heure, description, **catégories de tickets** :
   - `paid` : nom (Standard, VIP…), prix FCFA, quantité — plusieurs tarifs possibles ;
   - `invite` : invités spéciaux, **pas de prix**, quantité.
   Un événement peut mélanger tarif unique, tarifs multiples et invités.
3. Joint l'affiche. Le navigateur compose un **fond de ticket 1080×1920 (9:16)** : affiche
   « contain » en haut sur un fond flou étendu de la même affiche (voir `src/lib/ticket-layout.ts`).
   Upload direct vers Supabase Storage (bucket privé `posters`, chemin `{organizer_id}/{event_id}/…`).
4. « Générer » : le serveur crée N lignes `tickets` (une par ticket, toutes catégories confondues),
   chacune avec un code unique et un QR signé. Opération unique et idempotente.
5. PDF imprimeur : A4 (2 tickets par page avec traits de coupe) ou unitaire 9:16. Lien imprimeur
   partageable sans compte (`/print/{token}`, expirant).
6. Scanneurs : l'organisateur crée des accès (libellé « Portail A », droit de revente oui/non).
   Un **code d'accès** est affiché une seule fois, l'organisateur le transmet au scanneur.
7. Scanneur : se connecte avec le code → voit l'événement, la progression (scannés / total),
   scanne en continu. Le serveur valide chaque scan ; tout est historisé.
8. Revente (si autorisée) : catégorie payante, nom/téléphone de l'acheteur, paiement Wave (réf.) ou
   espèces → ticket créé (origin `resale`) → bouton WhatsApp `wa.me` avec lien du ticket numérique `/t/{code}`.

## Anti-fraude

- **Code ticket** : 10 caractères base32 Crockford aléatoires (crypto), unique global. Imprimé sous le QR
  (saisie manuelle si QR abîmé).
- **Charge utile QR** : `MS1.{code}.{sig}` où `sig = base64url(HMAC-SHA256(TICKET_SIGNING_SECRET, "{event_id}.{code}"))`
  tronquée à 16 caractères. Un QR forgé est rejeté sans même toucher la base.
- **Premier scan gagnant** : validation par une fonction Postgres `redeem_ticket` qui fait en une
  transaction `UPDATE … SET status='used' WHERE status='valid' RETURNING` + insertion dans `scans`.
  Une photocopie scannée ensuite affiche « DÉJÀ UTILISÉ — 21:04 — Portail A ».
- Chaque tentative (valide ou non) est journalisée dans `scans` (résultat, scanneur, horodatage).
- Tickets annulables (`void`) par l'organisateur (ticket perdu / volé).
- Code d'accès scanneur : stocké en HMAC (jamais en clair), révocable, connexion limitée en débit.
- Session scanneur : cookie httpOnly signé (`jose`, HS256, `SCANNER_SESSION_SECRET`), portée = un événement.
- RLS activée sur **toutes** les tables. Aucune écriture sensible depuis le client : génération,
  scans, ventes et accès scanneur passent par les routes serveur (clé service role, jamais exposée).

## Modèle de données (Supabase / Postgres)

| Table | Rôle |
|---|---|
| `organizers` | profil (id = auth.users.id), full_name, phone, email, org_name |
| `events` | organizer_id, name, venue, starts_at, description, poster_path, ticket_bg_path, status (`draft`/`published`), allow_resale, resale_limit (null = illimité), ticket_seq |
| `ticket_types` | event_id, name, kind (`paid`/`invite`), price (int, null si invite), quantity, color, sort |
| `tickets` | event_id, ticket_type_id, serial (int, par événement), code (unique), status (`valid`/`used`/`void`), origin (`batch`/`resale`), buyer_name, buyer_phone, used_at, used_by |
| `scanners` | event_id, label, access_code_hmac (unique), can_resell, active, last_seen_at |
| `scans` | event_id, scanner_id, ticket_id (nullable), raw (tronqué), result (`ok`/`already_used`/`invalid`/`wrong_event`/`void`), created_at |
| `sales` | event_id, scanner_id, ticket_id, ticket_type_id, amount, payment_method (`wave`/`cash`), payment_ref, buyer_name, buyer_phone |
| `print_links` | event_id, token_hash, expires_at |
| `login_attempts` | ip, created_at, success — limitation de débit connexion scanneur |

## Répartition du code (propriété des dossiers)

| Dossier | Propriétaire |
|---|---|
| `supabase/**`, `src/server/**`, `src/app/api/**`, `src/middleware.ts` | Backend (Christ) |
| `src/app/**` (hors `api`), `src/components/**`, `src/lib/client/**`, `src/app/globals.css` | Frontend (Roxane) |
| `src/types/contracts.ts`, `src/lib/ticket-layout.ts`, `src/lib/supabase/**`, `src/lib/format.ts` | Partagé — modifier seulement en coordination |

## Variables d'environnement

Voir `.env.example`.
