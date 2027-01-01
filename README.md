# Budget : comptes et enveloppes sur vos téléphones

Budget récupère automatiquement les opérations de vos comptes bancaires (via Enable Banking) et les affiche sur vos téléphones :

- **Comptes** (page d’ouverture) : chaque budget est présenté comme un compte, rechargé le 1er du mois et débité à chaque dépense : Quotidien (dépenses courantes) et ses sous-comptes, Charges fixes, Projets du mois, Livret projets, et le compte joint réel. Toucher un compte ouvre son relevé, avec le solde après chaque opération.
- **Pilotage** : « comment je serai au 10 ? ». Solde prévu au repère (le 10 qui vient, réglable sur chaque téléphone), creux d’ici là face à l’objectif et au découvert autorisé, marge (ce qu’on peut encore dépenser en plus du rythme habituel), règle des cartes à débit différé (avant ou après l’arrêté), puis le **calendrier du solde** (chaque case = solde du soir, réel puis prévu, en couleur selon l’objectif et le découvert ; toucher un jour montre ses opérations, celles à venir se corrigent ; la courbe reste disponible, repliée), puis la chronologie en paquets : avant le salaire, le salaire, la vague qui suit (prêt, factures, cartes). Chaque échéance se modifie « cette fois seulement » (autre montant, autre date, pas cette fois). **Mon échéancier** : la liste figée de ce qui revient (chaque mois, une fois par an, chaque semaine), avec date de fin facultative ; seule elle compte dans la prévision, chaque échéance est cochée toute seule quand l’opération passe en banque (à quelques jours près), la détection automatique ne fait que suggérer, et le montant mensuel des cartes est proposé puis validé à la main.
- **Opérations** : liste du mois (vue par défaut, avec les flèches), recherche et filtres combinables.
  - Recherche : mot (libellé, commentaire, tag), montant (« 45 » = de 45,00 à 45,99 €), exclusion avec un moins (« #italie -airbnb »).
  - Bouton **Filtres** : période (automatique, ce mois-ci, mois dernier, 3 ou 12 derniers mois, cette année, tout l’historique, dates précises), à classer, sens, catégories (plusieurs), projets (hors projets, dans un projet, un ou plusieurs projets), tags, cartes (achats, à débiter). Entre sections : ET ; dans une section : OU. Le nombre de résultats s’affiche avant d’appliquer ; les filtres actifs se retirent d’un toucher.
  - Résultats regroupés par mois avec sous-totaux et total ; **Exporter (CSV)** les opérations retenues.
  - L’app charge les 12 derniers mois ; une période plus ancienne charge le reste à la demande. Le serveur garde tout l’historique, même si une banque est retirée (une nouvelle connexion le reprend).
  - Fiche d’une opération : catégorie, commentaire, tags ; « faire de même… » crée une règle (catégorie, commentaire et, sur demande, tags) appliquée aussi au passé. Projet et opération récurrente sous « Projet, opération récurrente… ».
  - Actions en masse : appui long (ou « Sélectionner »), puis catégorie, projet, ajout ou retrait d’un tag, commentaire.
- **Projets** : solde du livret projets (saisi à la main), rentrées prévues (13e mois…), plan mois par mois du livret, échéancier facultatif par projet, bilan budget / réel / écart des projets terminés et en cours.
- **Graphiques** (période au choix : 1, 3, 6 ou 12 mois) : atterrissage de chaque mois (revenus − dépenses hors projets, avec la ligne « avec les projets »), dépenses par mois face au budget, projets par mois ; repliables : catégories dans le temps (jusqu’à 4 empilées), budget et réalisé, tags, creux de trésorerie, solde du compte, livret.
- **Réglages** : budgets mensuels, trésorerie (coussin, découvert, objectif de creux), comptes et cartes, banque, famille (invitations par QR code), règles, **sauvegarde** (automatique chaque mois, téléchargeable et restaurable).
- **Analyser avec Claude** : prépare un résumé des comptes (sans IBAN ni noms) à envoyer à l’app Claude.

Le classement se fait sur le téléphone à partir de règles (une liste de départ de commerçants courants, puis les tiennes). Les dépenses rattachées à un projet ne comptent pas dans les budgets du mois. Les comptes d’épargne n’entrent pas dans le budget.

## Comment c’est organisé

Comme pour Forme, un petit serveur gratuit chez Cloudflare garde tes clés secrètes et interroge la banque 2 fois par jour, matin et soir (les banques autorisent 4 consultations par jour sans toi). Les données sont rangées dans une base Cloudflare D1.

```
src/index.js       le serveur : routes, synchronisation, données pour l’app
src/banque.js      le dialogue avec Enable Banking (signature, comptes, opérations)
src/acces.js       qui a le droit d’ouvrir l’app (activation, invitations)
src/schema.js      la structure de la base de données (créée automatiquement)
src/defauts.js     catégories, règles et projets de départ
src/sauvegarde.js  sauvegarde mensuelle et restauration du travail de classement
public/            l’app : page, styles, icônes, mode hors ligne, en-têtes de sécurité (_headers)
public/js/         le code de l’app, un fichier par onglet (outils.js : calculs sans interface)
tests/             tests automatiques (npm test)
wrangler.toml      la configuration Cloudflare
```

**Pas de mot de passe.** Chaque téléphone est activé une seule fois, puis il reste reconnu. Toi, tu actives le tien avec le code d’installation. Ensuite, tu invites les autres depuis Réglages avec un QR code ou un lien.

## Ce qu’il te faut

Rien à installer sur ton ordinateur : tout se fait dans le navigateur.

- Ton **compte Cloudflare** (le même que pour Forme), relié à GitHub.
- Ton application **Enable Banking** : son identifiant (déjà dans `wrangler.toml`) et le fichier `.pem` de sa clé privée.

## Installation (une seule fois, environ 15 minutes)

**1. Créer la base de données**

Sur dash.cloudflare.com : **Stockage et bases de données**, puis **D1**, puis **Créer une base de données**. Nomme-la `budget` et valide. Son **ID** (Database ID) est déjà dans `wrangler.toml` ; si tu recrées la base un jour, remplace-le (sur github.com : ouvre le fichier, crayon ✎, puis « Commit changes »). Cet ID n’est pas secret. Les tables se créent toutes seules au premier lancement.

**2. Brancher le dépôt GitHub**

**Workers et Pages**, puis **Créer**, puis **Importer un dépôt** (Import a repository). Choisis `budget-sandbox`.
- Nom du projet : `budget` (le même que dans `wrangler.toml`).
- Commande de déploiement : laisse `npx wrangler deploy`.

Valide. Cloudflare publie l’app, puis la republie à chaque modification sur GitHub.

**3. Enregistrer les deux secrets**

Dans le Worker `budget` : **Paramètres**, puis **Variables et secrets**, puis **Ajouter**. Choisis le type **Secret** pour les deux.
- `EB_PRIVATE_KEY` : ouvre le fichier `.pem` avec le Bloc-notes (clic droit, Ouvrir avec), sélectionne tout et colle-le. Les retours à la ligne peuvent disparaître, l’app le gère.
- `CODE_INSTALLATION` : invente une longue phrase de passe (au moins 20 caractères). Elle sert seulement à activer un téléphone **administrateur** : le tien. Garde-la dans ton gestionnaire de mots de passe.

**4. Déclarer l’adresse chez Enable Banking**

L’adresse de l’app s’affiche en haut du Worker, du type `https://budget.ton-compte.workers.dev`. Dans le Control Panel Enable Banking, ajoute à ton application la Redirect URL :
```
https://budget.ton-compte.workers.dev/callback
```
(avec ta vraie adresse). Elle doit être identique au caractère près.

## Sur ton téléphone (Android)

1. Ouvre l’adresse dans **Chrome**.
2. Saisis le code d’installation et ton prénom, puis **Activer**.
3. Touche **Installer l’application** (ou menu ⋮, puis « Installer l’application »).
4. Dans **Réglages**, puis **Connecter une banque** : choisis ta banque et donne ton accord sur son site. Tu reviens ensuite dans l’app avec tes comptes.

## Premiers réglages après la connexion de la banque

1. **Réglages, puis Comptes** : indique pour chaque carte « Carte à débit différé » (débitée le 4), et « Épargne » pour les livrets.
2. **Réglages, puis Budgets du mois** et **Projets** : vérifie les montants préremplis.
3. **Opérations, puis À classer** : classe ce qui reste. Coche « toujours classer ainsi » pour que l’app s’en souvienne.

## Inviter ta femme (iPhone)

1. Sur ton téléphone : **Réglages**, puis **Famille**. Tape son prénom, puis **Inviter**.
2. Elle scanne le QR code avec l’**appareil photo** de son iPhone. Le lien s’ouvre dans Safari.
3. Elle touche **Activer ce téléphone**, puis suit les 3 étapes affichées pour mettre Budget sur l’écran d’accueil.

L’invitation reste valable 48 heures. Si l’app installée lui redemande un code, elle saisit le code de secours affiché sous le QR code. Si elle change de téléphone, refais une invitation. Pour couper un accès : Réglages, Famille, **Retirer**.

## Entretien

- **Autorisation bancaire expirée** (tous les 90 à 180 jours, selon la banque) : l’app affiche un bandeau. Touche **Renouveler** et redonne ton accord sur le site de la banque. L’historique est conservé.
- **Voir ce qui se passe sur le serveur** : dans le Worker `budget`, onglet **Journaux** (Logs), puis **Commencer** (Begin log stream), puis touche le bouton de synchronisation dans l’app.
- **Modifier le code** : chaque modification sur GitHub est republiée automatiquement par Cloudflare (onglet **Déploiements** pour suivre).
- **Sauvegarde** : Réglages, Sauvegarde. Une copie automatique par mois (les 12 dernières sont gardées) ; « Télécharger » pour en garder une chez toi, « Restaurer » pour revenir en arrière (l’état actuel est gardé à part avant).
- **Tests automatiques** (pour un développeur) : `npm test`.
- **Tester sur un ordinateur** (facultatif, pour un développeur) : copie `.dev.vars.example` en `.dev.vars`, remplis-le, puis `npm install` et `npm run dev`. L’app tourne alors sur `https://localhost:8787`.

## Limites connues

- Les opérations arrivent avec le délai de la banque : 2 synchros automatiques par jour, plus le bouton de synchronisation quand tu ouvres l’app.
- Le code Enable Banking a été écrit sans pouvoir consulter leur documentation en direct, puis testé contre une imitation de leur service. Le premier essai sur le sandbox réel peut révéler un nom de champ différent : les Journaux du Worker affichent alors la réponse exacte de leur serveur.
- À la première connexion, l’app demande 1 an d’historique. Si la banque refuse, elle se contente de 89 jours.
