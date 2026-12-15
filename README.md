# Third Culture Kid — le site de recettes de la famille

Un site où ta mère écrit ses recettes, ajoute des photos, importe une fiche manuscrite en la prenant en photo, et où chaque recette s'affiche au choix en mesures **telles qu'écrites**, **françaises** (g, ml, °C) ou **américaines** (cups, °F).

**Ce que voit la famille** : les recettes, la recherche, les catégories, le réglage du nombre de personnes, l'impression. Pas besoin de compte pour lire.
**Ce que peut faire ta mère une fois connectée** : écrire, modifier, supprimer, importer par photo ou texte, télécharger une sauvegarde.

```
 Navigateur ──► GitHub Pages (les fichiers du dossier site/)
     │
     └──────► Supabase : base de données, comptes, photos
                  └──► fonction « claude » ──► API Anthropic (import + conversions)
```

Pas de framework, pas d'étape de build, pas de `npm install` : rien à mettre à jour régulièrement.

---

## Ce qu'il y a dans le dossier

| Fichier | À quoi il sert |
|---|---|
| `site/config.js` | **Le seul fichier à toucher au quotidien** : nom, textes, couleurs, polices, catégories, connexion Supabase |
| `site/index.html`, `site/css/`, `site/js/` | Le site lui-même |
| `supabase/schema.sql` | La base de données et les règles d'accès (à coller une fois dans Supabase) |
| `supabase/functions/claude/index.ts` | La fonction serveur qui appelle Claude (ta clé API reste côté serveur) |
| `.github/workflows/publier.yml` | Remet le site en ligne à chaque modification |
| `.github/workflows/reveil-supabase.yml` | Empêche Supabase de mettre le projet en pause (voir plus bas) |
| `tests/` | Tests automatiques (pour les curieux) |

---

## Étape 0 — Essayer tout de suite sur ton ordinateur (5 min)

Sans rien configurer, le site tourne en **mode démo** : trois recettes d'exemple, tout reste dans ton navigateur.

```bash
cd site
python3 -m http.server 8000
```

Puis ouvre <http://localhost:8000>. (Ouvrir `index.html` en double-cliquant ne marche pas : les navigateurs bloquent les modules JavaScript en `file://`.)

En démo, tout fonctionne sauf l'import par photo et le calcul des conversions, qui ont besoin de la fonction serveur.

---

## Étape 1 — Supabase : la base de données (≈ 20 min)

> Les noms de menus de Supabase changent parfois un peu ; s'il en manque un, cherche le mot-clé dans la barre de recherche du tableau de bord.

1. Crée un compte sur <https://supabase.com> puis **New project**. Choisis une région en Europe (Paris ou Francfort) et garde le mot de passe de la base quelque part (tu n'en auras normalement pas besoin).
2. **SQL Editor → New query** : colle tout le contenu de `supabase/schema.sql`, clique **Run**. Tu dois voir « Success ». (Tu peux le relancer sans risque.)
3. **Authentication → Sign In / Providers** : **désactive « Allow new users to sign up »**. Comme ça, personne ne peut se créer de compte tout seul : c'est toi qui crées les comptes.
4. **Authentication → Users → Add user → Create new user** : crée **ton** compte (e-mail + mot de passe, coche « Auto Confirm User »). Tu feras pareil pour ta mère à l'étape 4.
5. Retourne dans **SQL Editor** et donne-toi le droit d'écrire :
   ```sql
   insert into public.editors (email) values ('ton.adresse@exemple.fr') on conflict do nothing;
   ```
   (l'adresse **en minuscules**)
6. **Project Settings → API Keys** : copie l'**URL du projet** et la clé **publishable** (ou « anon » dans l'onglet *Legacy*). Colle-les dans `site/config.js` :
   ```js
   supabase: {
     url: "https://abcdefghijkl.supabase.co",
     cle: "sb_publishable_…",
   },
   ```
   ⚠️ Jamais la clé **secret** / **service_role** : elle donne tous les droits et ne doit jamais se retrouver sur le site.

Relance le site en local : le bandeau « Mode démo » disparaît, et le carnet est vide. Clique **Connexion** en bas de page, connecte-toi, et écris une première recette pour vérifier.

---

## Étape 2 — La fonction Claude : import par photo et conversions (≈ 15 min)

1. **Clé Anthropic** : sur <https://console.anthropic.com>, ajoute un peu de crédit (Billing), crée une clé (**API Keys → Create Key**) et, par sécurité, fixe une **limite de dépense mensuelle** (Limits), par exemple 5 €.
2. Dans Supabase : **Edge Functions → Deploy a new function → Via Editor**.
   - Nom : `claude` (exactement)
   - Colle tout le contenu de `supabase/functions/claude/index.ts`, puis **Deploy**.
3. **Edge Functions → Secrets** : ajoute `ANTHROPIC_API_KEY` avec ta clé.
   Facultatif : `CLAUDE_MODEL` = `claude-haiku-5-5` pour payer moins cher (un peu moins bon sur l'écriture manuscrite). Par défaut : `claude-sonnet-5-5`.

<details>
<summary>Variante en ligne de commande</summary>

```bash
npx supabase login
npx supabase functions deploy claude --project-ref abcdefghijkl
npx supabase secrets set ANTHROPIC_API_KEY=sk-ant-… --project-ref abcdefghijkl
```
</details>

Teste : page **Importer** → colle un texte de recette → **Lire la recette**. Ouvre ensuite une recette enregistrée : les boutons *Telles qu'écrites / Françaises / Américaines* apparaissent après quelques secondes (les conversions sont calculées une fois, puis gardées pour tout le monde).

---

## Étape 3 — Mettre en ligne avec GitHub Pages (≈ 15 min)

1. Crée un dépôt sur GitHub (par exemple `third-culture-kid`) et envoie tout le dossier dedans :
   ```bash
   git init && git add . && git commit -m "Third Culture Kid"
   git branch -M main
   git remote add origin git@github.com:TON-COMPTE/third-culture-kid.git
   git push -u origin main
   ```
   Le dépôt peut être public : il ne contient aucune recette ni aucun secret (la clé publishable est faite pour être publique ; les règles de `schema.sql` protègent les données).
2. **Settings → Pages → Source : GitHub Actions**.
3. **Actions → Publier le site → Run workflow**. Une minute plus tard, le site est sur `https://TON-COMPTE.github.io/third-culture-kid/`.
4. Dans Supabase, **Authentication → URL Configuration** : mets cette adresse dans **Site URL** (et dans **Redirect URLs**).
5. **Garder Supabase éveillé** : l'offre gratuite met en pause un projet sans activité pendant environ une semaine (les données sont gardées, il faut le relancer à la main). Pour l'éviter : **Settings → Secrets and variables → Actions → New repository secret**, ajoute `SUPABASE_URL` et `SUPABASE_CLE` (la même clé que dans `config.js`), puis lance une fois **Actions → Garder Supabase éveillé → Run workflow** : il doit finir en vert. Ensuite il tourne tout seul deux fois par jour.
   - Si un jour le site affiche « Impossible de charger les recettes » : ouvre le projet dans Supabase et clique **Resume project**.
   - GitHub met en veille les tâches planifiées d'un dépôt sans aucun commit depuis 60 jours et prévient par e-mail : un clic pour les réactiver.

**Nom de domaine (facultatif)** : achète par exemple `thirdculturekid.fr` chez un registrar, puis **Settings → Pages → Custom domain** et suis les instructions DNS de GitHub. Pense à mettre la nouvelle adresse dans Supabase (étape 3.4).

---

## Étape 4 — Donner l'accès à ta mère

1. Supabase → **Authentication → Users → Add user → Create new user** avec son adresse et un mot de passe provisoire (coche « Auto Confirm User »).
2. **SQL Editor** :
   ```sql
   insert into public.editors (email) values ('adresse.de.maman@exemple.fr') on conflict do nothing;
   ```
3. Envoie-lui le lien du site, son adresse et le mot de passe. Elle clique **Connexion** tout en bas de la page. Elle reste connectée ensuite sur ce téléphone ou cet ordinateur.
4. Elle peut changer son mot de passe elle-même : **Mon compte** (en bas de page) → **Changer de mot de passe**.

**Elle a oublié son mot de passe ?** Remets-en un depuis le SQL Editor :
```sql
update auth.users
set encrypted_password = extensions.crypt('NouveauMotDePasse', extensions.gen_salt('bf'))
where email = 'adresse.de.maman@exemple.fr';
```
(Le bouton « Mot de passe oublié ? » envoie un e-mail seulement si tu configures un service d'envoi : Supabase **Authentication → Emails → SMTP Settings**, avec un service comme Brevo ou Resend, puis `emailsMotDePasse: true` dans `config.js`. Sans ça, Supabase n'envoie des e-mails qu'aux membres de ton équipe Supabase.)

**Ajouter quelqu'un d'autre qui écrit** : mêmes étapes 1 et 2. **Retirer quelqu'un** :
```sql
delete from public.editors where email = 'adresse@exemple.fr';
```

---

## Au quotidien

### Navigation
- **Barre des rubriques** sous le titre : Toutes · Entrées · Plats · Desserts… (seules les catégories qui ont des recettes apparaissent).
- **Accueil** : tuiles « Par catégorie », puis toutes les recettes avec recherche et filtres par tag.
- **Page d'une catégorie** (`#/categorie/plat`) : recherche et filtres par tag limités à cette catégorie.
- **Page d'un tag** (`#/tag/vegetarien`) : toutes les recettes avec ce tag, filtrables par catégorie. On y arrive en touchant un tag sur une recette.
- **Fil d'Ariane** sur chaque recette : Accueil › Plats › Tajine.

### Tags
Ta mère coche les tags dans le formulaire (ceux de `config.js`, plus tous ceux déjà utilisés) et peut en écrire de nouveaux. L'import par photo propose aussi des tags. Pour changer la liste proposée : `tags` dans `site/config.js`.

> Base créée avant l'arrivée des tags ? Relance une fois `supabase/schema.sql` dans le SQL Editor (ou seulement : `alter table public.recipes add column if not exists tags text[] not null default '{}';`). Pour que l'import propose des tags, recopie aussi `supabase/functions/claude/index.ts` dans la fonction `claude` et redéploie-la.

### Changer le nom, les textes, les couleurs, les catégories
Tout est dans **`site/config.js`**, avec des commentaires. Le plus simple : sur GitHub, ouvre le fichier, clique sur le crayon ✏️, modifie, puis **Commit changes**. Le site se met à jour tout seul en une minute environ.

- **Couleurs** : codes `#rrggbb`, une série pour le mode clair, une pour le mode sombre. La cocotte de l'accueil prend la couleur `accent`.
- **Polices** : n'importe quel nom de <https://fonts.google.com>, écrit exactement.
- **Nom du site** : `nom` dans `config.js`. Pour les aperçus de lien (WhatsApp, Messenger…), change aussi les deux lignes indiquées en haut de `site/index.html`.
- **Catégories** : renommer une catégorie ne renomme pas celles des recettes déjà écrites ; les recettes concernées gardent l'ancien nom jusqu'à ce qu'on les modifie.

### Sauvegardes
Page **Sauvegarde** (en bas du site, une fois connecté) :
- **Télécharger la sauvegarde** : un seul fichier HTML avec toutes les recettes et les photos, lisible dans n'importe quel navigateur, même sans internet. À faire de temps en temps.
- **Réimporter une sauvegarde** : accepte les sauvegardes de ce site **et celles de l'ancien carnet sur Claude** (bouton « Sauvegarder tout le carnet »). Les recettes dont le nom existe déjà sont ignorées.

### Impression
Sur une recette, **Imprimer** : la mise en page enlève les menus et boutons.

---

## Combien ça coûte

| Service | Prix |
|---|---|
| GitHub Pages | Gratuit |
| Supabase (offre gratuite) | Gratuit : 500 Mo de base de données et 1 Go de photos, largement de quoi tenir des milliers de recettes (les photos sont réduites avant l'envoi) |
| API Anthropic | Au fil de l'eau : quelques centimes par recette importée en photo, moins pour les conversions. La limite de dépense de l'étape 2 protège des surprises |
| Nom de domaine | Facultatif, environ 10 à 15 € par an |

---

## Si quelque chose ne marche pas

| Symptôme | Piste |
|---|---|
| Le bandeau « Mode démo » reste affiché | `url` ou `cle` est vide dans `config.js` |
| « Impossible de charger les recettes » | Projet Supabase en pause (**Resume project**), ou mauvaise URL/clé dans `config.js` |
| Connexion refusée | Le compte existe-t-il dans **Authentication → Users**, est-il confirmé ? |
| Connecté mais pas de bouton « Écrire » | L'adresse n'est pas dans la table `editors` (en minuscules) |
| L'import dit « clé Anthropic pas configurée » | Secret `ANTHROPIC_API_KEY` manquant dans **Edge Functions → Secrets** |
| L'import échoue avec une erreur 401 / « Invalid JWT » | Dans les réglages de la fonction `claude`, désactive **Verify JWT** : la fonction vérifie déjà elle-même que la personne est éditrice |
| Les boutons de mesures n'apparaissent pas | Ils sont calculés quand une personne connectée ouvre la recette ; regarde **Edge Functions → claude → Logs** en cas d'erreur |
| Une modification de `config.js` ne se voit pas | Attends la fin de **Actions → Publier le site**, puis recharge la page (Ctrl+Maj+R) |

---

## Pour les curieux

- `site/js/app.js` : les pages (navigation par `#/…` dans l'adresse, donc aucun réglage de serveur nécessaire).
- `site/js/stockage.js` : deux implémentations avec les mêmes fonctions, Supabase et démo.
- `site/js/recettes.js` : la logique pure (portions et fractions, empreinte des conversions, sauvegardes), testée.
- Sécurité : les règles Postgres (RLS) de `schema.sql` font foi. Le site masque les boutons, mais c'est la base qui refuse toute écriture d'un compte qui n'est pas dans `editors`.
- Les conversions sont stockées avec une empreinte des ingrédients et des étapes : si la recette change, elles sont recalculées automatiquement.

Tests :
```bash
node --test tests/recettes.test.mjs        # logique
python3 tests/parcours.py                  # parcours complet en mode démo (Playwright)
```
