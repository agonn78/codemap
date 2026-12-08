# Tests bout en bout et accessibilité — CodeMap

Ce document décrit la base Playwright (Chromium + WebKit) ajoutée pour CodeMap :
installation, commandes, structure, politique axe, captures de régression
visuelle, limites et vérifications manuelles VoiceOver.

Les tests unitaires restent la base principale : Vitest côté frontend et
`go test` côté backend. Playwright couvre ce que les tests unitaires ne peuvent
pas voir : le vrai binaire Go, l'interface embarquée, PixiJS/CodeMirror, les
fenêtres de lecture, la comparaison MergeView, la configuration des
fonctionnalités et le panneau Git.

## 1. Prérequis

- Node 22.12 ou plus récent (le même que la CI) ;
- Go 1.27 pour compiler le binaire de test ;
- Git pour le dépôt fixture du test Git (sinon l'assertion devient souple) ;
- les navigateurs Playwright.

~~~bash
cd frontend
npm ci
npx playwright install chromium webkit
~~~

Télécharger WebKit n'est pas nécessaire pour lancer uniquement Chromium :
`npm run test:e2e:chromium`.

## 2. Commandes

~~~bash
cd frontend

# Vérifications rapides habituelles
npm run typecheck
npm run typecheck:e2e
npm test

# Prépare l'interface embarquée et le binaire Go de test
npm run test:e2e:build

# Toute la suite (Chromium + WebKit, fonctionnel + axe + visuel)
npm run test:e2e

# Chromium seul (le plus rapide en local)
npm run test:e2e:chromium

# Fonctionnel + axe sur Chromium, sans comparaison de pixels
npm run test:e2e:smoke

# Mesures de performance (Chromium, 10k/100k + fenêtres de lecture)
npm run test:perf

# Test extrême 500k, optionnel et plus long
CODEMAP_PERF_EXTREME=1 npx playwright test e2e/perf.spec.ts --project=chromium -g "500k"

# Rendu instancié (défaut) et fallback Graphics
npx playwright test e2e/app.spec.ts --project=chromium -g "instancié|graphique"

# AI Live Observatory, Relations et AI Explain (fixture Git/C sur 8092)
npx playwright test e2e/observatory.spec.ts e2e/relations.spec.ts e2e/ai.spec.ts

# Comme la CI optionnelle : Chromium + WebKit, sans @visual ni @perf
npm run test:e2e:ci

# Régénérer les captures après un changement visuel volontaire
npm run test:e2e:update

# Un fichier, un test ou un grep
npx playwright test e2e/app.spec.ts --project=chromium
npx playwright test -g "côte à côte"
npx playwright test --project=webkit --grep-invert @visual

# Rapport HTML et trace d'un échec
npx playwright show-report
npx playwright show-trace test-results/<dossier>/trace.zip
~~~

Ne jamais lancer les tests E2E sur le port 8080 : c'est le port de
développement normal. Playwright démarre ses propres serveurs sur **8091** et
**8092**.

### Audit axe strict

Par défaut, le helper n'échoue que sur les violations `critical` et
`serious`, avec une liste d'exclusions **vide**. Pour vérifier aussi que les
exclusions documentées resteraient inutiles :

~~~bash
CODEMAP_A11Y_STRICT=1 npx playwright test e2e/a11y.spec.ts --project=chromium
~~~

La variable ignore toute exclusion déclarée dans `e2e/support/a11y.ts`. Les
exclusions éventuelles doivent rester exceptionnelles, motivées et suivies.

## 3. Serveurs de test et données

`playwright.config.ts` démarre deux instances du **vrai binaire Go** via
`frontend/e2e/support/backend.mjs` :

| Port | Mode | Usage |
| --- | --- | --- |
| 8091 | démonstration, sans `--root` | accueil, recherche, lecture, comparaison, configuration, légende, palette, axe |
| 8092 | projet réel, `--root` sur un dépôt fixture | panneau Git, diff, mode projet |

Chaque instance reçoit :

- `--open=false` (aucun navigateur système) ;
- `--resume=false` ;
- `--addr=127.0.0.1:<port>` ;
- `--data=<répertoire temporaire>/codemap.db`.

Le répertoire de données est créé par `mkdtemp` et n'est jamais celui de
l'utilisateur. Le dépôt fixture est généré à la volée avec un auteur, une date
et un contenu fixes, puis un fichier est modifié pour produire un statut Git
stable. Aucune donnée personnelle, aucun horodatage absolu et aucun chemin du
dépôt utilisateur n'entrent dans les assertions.

Les préférences UI sont persistées côté backend (SQLite). Le fixture
`e2e/support/fixtures.ts` remet donc les préférences par défaut avant chaque
test (mode couleur, légende, panneau, vitesses, voile de lecture). Sans ce
reset, un test pourrait hériter de l'état laissé par le précédent.

La démonstration est déterministe : `?demo=1200` et la graine par défaut
`20260117`. Les tests ne dépendent ni de la taille de l'écran au-delà du
viewport fixé (1440 × 900), ni de la locale système (locale `fr-FR` imposée).

## 4. Structure

~~~text
frontend/
├── playwright.config.ts          serveurs, projets Chromium/WebKit, seuils
└── e2e/
    ├── app.spec.ts               démarrage, recherche/lecture, multi-fenêtres,
    │                             dock, côte à côte, comparaison, configuration,
    │                             typographie du code, légende, Git, rendu
    │                             instancié et fallback Graphics
    ├── a11y.spec.ts              audit axe des onze surfaces
    ├── perf.spec.ts              mesures @perf : démarrage, pan, mémoire,
    │                             Graphics vs instancié, 500k
    ├── observatory.spec.ts       AI Live Observatory : session, agents,
    │                             timeline, pause, diff, création/suppression
    ├── relations.spec.ts         Relations : overview, sélection C,
    │                             inclusion, panneau et désactivation
    ├── ai.spec.ts                AI Explain : faits, streaming, cache et relance
    ├── visual.spec.ts            captures @visual carte + lecture
    └── support/
        ├── backend.mjs           instance Go + données temporaires + faux llama-server
        ├── build-backend.mjs     compile le binaire de test
        ├── fixtures.ts           reset des préférences, export de test/expect
        ├── a11y.ts               scan axe, seuils, exclusions, rapports
        └── ui.ts                 helpers démo, recherche, lecture, légende
~~~

Les sélecteurs privilégient les rôles et libellés accessibles
(`getByRole`, `aria-label`, `aria-pressed`, `aria-expanded`). Les tests
n'utilisent pas les classes CSS Modules hachées. L'ouverture d'un fichier passe
par la vraie barre de recherche plutôt que par des coordonnées PixiJS, afin de
ne pas dépendre de la géométrie du treemap.

## 5. Couverture fonctionnelle

`app.spec.ts` vérifie :

1. chargement de l'interface et de la démonstration, canvas PixiJS, mini-carte,
   HUD et badge de fichiers ;
2. recherche d'un fichier, ouverture de sa fenêtre de lecture CodeMirror,
   contenu, statut et lecture seule ;
3. ouverture de deux fichiers, réduction dans le dock, restauration depuis
   l'onglet et disposition « Côte à côte » (deux fenêtres réellement côte à
   côte, largeurs minimales et même ligne) ;
4. comparaison MergeView de deux fichiers : colonnes originale/comparée,
   surlignage des ajouts et suppressions, compteur de changements, inversion
   et navigation, fermeture par `Échap` ; configuration : profil Mode épuré,
   disparition de la légende, de la mini-carte et du HUD, puis Tout activer ;
5. légende, changement de mode Langage → Taille → Git, explication de l'absence
   de statut Git, fermeture au clavier avec `L` ;
6. panneau Git sur le dépôt fixture : branche `main`, statut modifié, fichier
   `src/main.go`, diff de travail. Si Git est indisponible sur la machine,
   l'assertion devient explicitement souple et vérifie le message « Aucun dépôt
   Git détecté » au lieu d'échouer.
7. AI Live Observatory : démarrage manuel, ajout/sélection de deux agents,
   modification, création et suppression de fichiers, timeline, pause/direct,
   diff Git initial puis MergeView incrémental.
8. Relations : attente de l'index, activation du mode, panneau expérimental,
   overview des inclusions C, sélection de `main.c`, section « Dépend de »
   vers `example.h`, puis désactivation et retour à la carte normale.
9. AI Explain : sélection de `main.go`, action « Expliquer avec l'IA »,
   streaming du faux `llama-server`, sections Markdown, faits statiques,
   réouverture depuis le cache et relance forcée.
10. Typographie du code : choix d'une police, taille et interligne, aperçu,
    application réelle à CodeMirror dans une fenêtre de lecture.

## 6. Audit axe

`a11y.spec.ts` exécute axe-core avec les tags WCAG 2.1 A/AA sur :

| Surface | Portée |
| --- | --- |
| Accueil de la carte | page entière |
| Dialogue projet | `[aria-labelledby="project-dialog-title"]` |
| Configuration | `[aria-labelledby="settings-title"]` |
| Palette de commandes | `[aria-labelledby="palette-title"]` |
| Légende | `section[aria-label="Légende des couleurs de la carte"]` |
| Comparaison | `[role="dialog"][aria-labelledby="compare-title"]` |
| Fenêtre de lecture | `[role="dialog"][aria-label^="Lecture de "]` |
| AI Live Observatory | `aside[aria-label="AI Live Observatory"]` |
| Relations | `aside[aria-label="Relations entre fichiers"]` |
| AI Explain | `aside[aria-label="AI Explain"]` |

Le test échoue sur les impacts `critical` et `serious`. Les violations
détectées (même exclues) sont attachées au rapport HTML sous forme de JSON
`axe-<surface>.json`, avec cible et résumé d'échec. La liste d'exclusions est
vide à ce jour.

Corrections d'accessibilité faites avec cette base, sans refonte :

- la liste défilante de la légende est focusable au clavier
  (`tabIndex=0`) ;
- la zone de défilement CodeMirror en lecture seule est focusable et porte un
  rôle `region` avec le chemin du fichier ;
- chaque éditeur du diff reçoit un nom accessible (chemin du fichier) et le
  conteneur `.cm-mergeView` est focusable avec un rôle `region` ;
- les jetons de texte discret du thème sombre (`--muted`, `--muted-2`,
  `--faint`) ont été remontés pour respecter 4,5:1 sur les surfaces utilisées.

Le canvas PixiJS n'est pas inspectable par axe (texte dessiné hors DOM). La
navigation clavier de la carte, la mini-carte et les raccourcis sont couverts
par les tests Vitest existants et doivent être vérifiés manuellement.

## 7. Captures de régression visuelle

`visual.spec.ts` produit deux captures :

- `demo-map.png` : le canvas PixiJS seul, après stabilisation du ticker ;
- `demo-reading.png` : la fenêtre de lecture CodeMirror.

Les seuils sont volontairement tolérants (`maxDiffPixelRatio: 0.03`), les
animations sont désactivées et le curseur est masqué. Les textes dynamiques ne
sont pas capturés pour la carte, puisque seule la surface canvas l'est. Pour la
lecture, le fichier est fixe (`CanvasView.tsx`, graine de démo par défaut), donc
le contenu, le chemin et le nombre de lignes sont stables.

Les captures sont **propres à la plateforme et au projet** : Playwright écrit
par exemple `demo-map-chromium-darwin.png` et `demo-map-webkit-darwin.png`.
Elles sont versionnées pour macOS (environnement de référence). Les tests
visuels portent le tag `@visual` et sont exclus de la CI optionnelle, car les
polices et le rendu GPU diffèrent sur Linux. Après un changement visuel
volontaire :

~~~bash
cd frontend
npx playwright test e2e/visual.spec.ts --project=chromium --update-snapshots
npx playwright test e2e/visual.spec.ts --project=webkit --update-snapshots
~~~

Ne jamais régénérer une capture pour faire passer un échec sans avoir compris
la différence : lire l'image de diff produite dans `test-results/`.

## 8. CI optionnelle

Le job `e2e` de `.github/workflows/ci.yml` est conditionnel :

1. ouvrir **Actions → ci → Run workflow** ;
2. cocher `run_e2e` ;
3. le job installe Chromium et WebKit, construit l'interface et le binaire Go,
   puis exécute `npm run test:e2e:ci` (fonctionnel + axe, sans `@visual` ni
   `@perf`) ;
4. en cas d'échec, le rapport Playwright est publié comme artefact.

Il ne s'exécute pas sur les pull requests pour ne pas alourdir la CI existante.
La matrice `test` (3 OS) et le job `build` (5 compilations) restent inchangés.

## 9. Limites : WebKit Playwright n'est pas Safari

Playwright WebKit est un moteur WebKit de test, pas Safari :

- il ne reproduit pas exactement le moteur JavaScript de Safari, ses correctifs
  de version, ses réglages GPU/Metal ni son comportement de pincement ;
- il ne teste pas le sélecteur natif macOS (`osascript`), le Finder, le Dock,
  l'installation PWA, VoiceOver/Safari, la barre de menus ou les gestes
  trackpad réels ;
- le rendu WebGL peut différer de Safari (résolution 1,5×, absence de MSAA,
  désactivation de `backdrop-filter` sur les panneaux) ;
- les captures WebKit sont utiles comme garde-fou de régression, pas comme
  preuve de conformité Safari.

À valider manuellement sur Safari physique : pincement et défilement à deux
doigts, zoom, ouverture de la lecture, redimensionnement aux quatre coins,
installation PWA, service worker hors ligne et « Révéler dans le Finder ».

## 10. Vérifications manuelles VoiceOver (macOS)

À refaire après tout changement de dialogue, de focus, de lecture ou de carte :

1. **Accueil** : VoiceOver annonce le titre CodeMap, la carte interactive
   (rôle application) et la mini-carte ; les boutons du HUD ont un nom.
2. **Ordre de tabulation** : barre supérieure → recherche → actions → carte →
   HUD → légende → mini-carte ; aucun piège involontaire, focus visible.
3. **Dialogue projet** (`Projet`) : focus initial sur « Choisir un dossier… »,
   Tab reste dans le dialogue, Échap ferme et rend le focus au bouton.
4. **Configuration** : les profils Tout activer / Mode épuré et chaque
   interrupteur annoncent leur état ; les curseurs annoncent leur nom et leur
   valeur ; les cases HUD et mini-carte sont annoncées cochées/décochées ;
   « Terminé » ferme.
5. **Palette** (`⌘K`) : saisie, flèches, Entrée ouvre l'élément actif, Échap
   ferme ; le nombre de résultats est compréhensible.
6. **Légende** : la liste défilante est atteignable au clavier et défile avec les
   flèches ; les boutons de mode annoncent leur état (`aria-pressed`).
7. **Recherche** : résultats annoncés comme options, flèches et Entrée
   fonctionnent, le focus revient à la carte après ouverture.
8. **Lecture** : le dialogue annonce « Lecture de <fichier> », la zone de code est
   focusable et défile au clavier, Échap ferme sans perdre la sélection.
9. **Dock de lecture** : chaque onglet annonce son nom, « réduit » le cas
   échéant ; réduction, restauration et « Côte à côte » restent utilisables au
   clavier.
10. **Comparaison** : chaque sélecteur annonce son fichier, le diff est
    atteignable au clavier, les boutons précédent/suivant sont nommés et Échap
    ferme le dialogue.
11. **Annonces dynamiques** : chargement de la carte, erreur locale et statut de
    lecture ne doivent pas voler le focus ; vérifier qu'ils sont compréhensibles
    sans dépendre uniquement de la couleur.
12. **Contraste** : vérifier le thème sombre et, si activé, le thème clair, avec
    le zoom texte macOS et un écran externe.

VoiceOver reste la référence : axe et Playwright ne remplacent pas un parcours
réel au lecteur d'écran.
