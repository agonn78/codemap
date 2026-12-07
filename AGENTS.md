# AGENTS.md — guide permanent des agents CodeMap

Ce fichier est la référence de reprise du dépôt **CodeMap**. Il s'adresse aux
agents OpenCode (Tech Lead et subagents) qui travaillent sur le projet sans
accès aux conversations précédentes.

**Règle d'or : le code fait foi.** Les documents de mission racontent l'histoire
du projet ; ils peuvent avoir du retard sur une correction récente. Avant de
conclure qu'une fonctionnalité existe ou qu'une limite subsiste, vérifier le
code, les routes et les tests réels. En cas de contradiction entre un ancien
rapport et le code, documenter l'écart puis suivre le code.

Dépôt : `https://github.com/agonn78/codemap` (privé). Branche de travail :
`main`. Modules : `github.com/codemap-dev/codemap/backend` (Go),
`codemap-frontend` (React/TypeScript).

---

## 1. Présentation du projet

### Vision

CodeMap transforme un dossier réel de l'ordinateur en **carte navigable et
infinie** : chaque dossier devient une zone, chaque fichier un rectangle
proportionnel à sa taille, et le code source est lisible **directement dans les
rectangles**. L'objectif est de comprendre un dépôt inconnu par la géographie
(structure, volumes, proximité) puis par le contenu, sans changer d'outil.

### Problème résolu

Les IDE et explorateurs de fichiers montrent une arborescence linéaire. Sur un
gros dépôt, il est difficile de percevoir les zones denses, les modules
volumineux, les fichiers isolés et les dépendances. CodeMap donne une vue
spatiale stable, zoomable et lisible, complétée par la recherche, l'intelligence
syntaxique et la lecture inline. Aucun code n'est envoyé à un service externe.

### Fonctionnement général

1. L'utilisateur ouvre un dossier via le sélecteur natif, `--root` ou un projet
   récent.
2. Le backend Go scanne l'arborescence (lecture seule), applique les exclusions,
   produit un snapshot et le sert par pages.
3. Le frontend construit un `CodeMapDataset`, calcule un treemap (Web Worker),
   puis PixiJS dessine dossiers, fichiers, grille et labels.
4. La caméra (pan/zoom) pilote le culling et le LOD. Une couche DOM affiche des
   aperçus de code, et une instance CodeMirror sert à la lecture interactive.
5. La recherche (nom ou contenu FTS5) et l'intelligence syntaxique (symboles,
   imports, graphe) permettent de naviguer et d'aller à la ligne.
6. Le backend facultatif fournit aussi le watcher fsnotify, la persistance
   SQLite, les préférences et les WebSockets. Sans backend, la démonstration
   synthétique reste utilisable.

### Public et cas d'utilisation

- Développeurs qui découvrent ou auditent un dépôt volumineux.
- Architectes qui veulent une vue des modules et des dépendances.
- Relecteurs qui cherchent un fichier, un symbole ou un extrait de code.
- Démonstration/formation : carte synthétique de 10 k à 500 k fichiers.
- Contexte contraint : local, hors ligne, code confidentiel, aucun transfert.

---

## 2. Principes fondamentaux

1. **Local et offline-first** — le binaire et l'interface fonctionnent sans
   réseau. Aucune télémétrie, aucun CDN, aucune police distante.
2. **Aucun SaaS ni cloud** — pas de compte, pas de synchronisation, pas de
   service tiers. SQLite, FTS5, le système de fichiers et le navigateur local
   suffisent.
3. **Lecture seule stricte** — CodeMap ne modifie, ne crée et ne supprime aucun
   fichier du projet analysé. Les seules écritures sont les préférences, les
   exclusions et les métadonnées du projet dans le répertoire de données de
   l'application, plus l'index local reconstructible.
4. **Sécurité du système de fichiers** — racine canonique, chemins relatifs
   validés, rejet des traversées, des chemins absolus et des flux Windows,
   vérification de chaque composant, lectures via `os.OpenRoot` + `os.SameFile`.
5. **La carte est l'interface centrale** — pas de dashboard, pas de table
   principale, pas de second écran. La navigation, la sélection et la lecture
   se font sur la carte.
6. **Le code reste visible dans les rectangles** — le code inline est une
   couche au-dessus de PixiJS, pas un remplacement de la carte.
7. **Performance sur les très grands dépôts** — layout incrémental, Web Worker,
   culling, chunks, pools, LOD, caches bornés. Toute nouvelle fonctionnalité doit
   préserver les budgets mémoire et frame.

---

## 3. Architecture technique

### 3.1 Stack

| Couche | Technologies |
| --- | --- |
| Frontend | React 19.3, TypeScript 5.9 strict, Vite 8, PixiJS 8.23, CodeMirror 6, CSS Modules |
| Backend | Go 1.27, `net/http`, `gorilla/websocket`, `fsnotify`, `modernc.org/sqlite` (pur Go), `embed.FS` |
| Données | SQLite préférences/projets + base d'index séparée FTS5/intelligence |
| Tests | Vitest 5, `go test`, `go vet`, `go test -race` (Linux) |
| Build | `npm run build` → `backend/internal/webui/dist`, binaire Go unique |

Pas de routeur frontend, pas de gestionnaire d'état global, pas de framework
CSS, pas de plugin system.

### 3.2 Arborescence

~~~text
codemap/
├── frontend/
│   └── src/
│       ├── app/                 App.tsx, styles globaux
│       ├── canvas/
│       │   ├── camera/          Camera, CameraController, CameraAnimation
│       │   ├── layout/          treemap, squarify, SpatialIndex, worker, protocole
│       │   ├── lod/             seuils far/mid/near
│       │   ├── renderer/        MapRenderer PixiJS, labels, grille, thème
│       │   ├── engine/          MapEngine, FpsMeter
│       │   └── code/            LOD code, overlay, lecture CodeMirror, coloration
│       ├── components/          TopBar, SidePanel, MapCanvas, CodeOverlay, etc.
│       ├── features/            project, search, demo, navigation
│       ├── hooks/               backend status / WebSocket
│       ├── services/            client API REST
│       ├── types/               contrats TypeScript
│       └── utils/
├── backend/
│   ├── cmd/codemap/             main.go
│   └── internal/
│       ├── config/              flags, loopback, limites, version
│       ├── store/               SQLite préférences + projets
│       ├── project/             scan, sécurité, contenu, manager, indexeur
│       ├── search/              index FTS5 et requêtes
│       ├── intel/               symboles, imports, résolution, graphe
│       ├── httpapi/             routes REST, en-têtes, erreurs
│       ├── realtime/            hub WebSocket
│       ├── watcher/             fsnotify récursif
│       ├── localnet/            validation Host/Origin loopback
│       ├── webui/               embed.FS + fallback SPA
│       └── browser/             ouverture du navigateur
├── scripts/                     build.ps1, build.sh
├── docs/                        architecture, API, sécurité, missions
└── .github/workflows/ci.yml
~~~

### 3.3 Cycle frontend

`App` détient le dataset, le layout, la sélection, le panneau et la navigation.
`useProjectWorkspace` gère démo/projet, pagination de l'arbre (2 000 nœuds par
page), refresh, exclusions et événements WebSocket. `MapCanvas` monte
`MapEngine` une seule fois et transmet les datasets suivants. `CodeOverlay`
monte la couche DOM impérative. Les composants React ne dessinent jamais PixiJS ;
les snapshots HUD sont throttlés (120 ms, 200 ms sous Safari) et le ticker
  PixiJS s'arrête après 1,2 s de repos.

### 3.4 Moteur PixiJS

- `MapRenderer` est le seul module qui connaît PixiJS.
- Scène monde : dossiers par profondeur, fichiers regroupés en **chunks de
  1 500 unités**, une `Graphics` par chunk, culling par visibilité.
- Grille et contours de dossiers redessinés en espace écran ; labels en pools
  de `Text` avec anti-collision ; overlay sélection/survol.
- Mini-carte : canvas 2D indépendant, clic/glisser pour recentrer.
- Rendu seulement si la caméra, la sélection, le survol ou la taille changent
  (dirty flag). Pas d'allocation par frame dans le chemin chaud. Le ticker est
  arrêté après 1,2 s d'inactivité ; Safari utilise une résolution 1,5×, sans
  MSAA ni `backdrop-filter` sur les panneaux.

### 3.5 Caméra, treemap et index spatial

- `Camera` : `x`, `y` = centre du monde visible ; `zoom` = pixels écran par unité
  monde. `panByScreen`, `zoomAt`, `fitRect`, projection monde ↔ écran.
- `CameraController` traduit pointeur/molette/pincement ; `CameraAnimation`
  interpole les cadrages. `MapEngine` applique culling, LOD et hit testing.
- Treemap squarifié (`squarify.ts`) : poids basés sur la taille, zones
  dossiers/fichiers, chrome adaptatif, ordre stable, aucun chevauchement.
- `IncrementalTreemapLayoutStrategy` conserve les rectangles des sous-arbres
  inchangés ; le calcul lourd tourne dans `layout.worker.ts` via
  `LayoutRunner` (messages versionnés, annulation, réponses obsolètes ignorées).
- `SpatialIndex` : grille uniforme des boîtes de fichiers, requêtes de viewport
  et hit testing avec tampons réutilisés.

### 3.6 LOD

Deux LOD complémentaires :

- **Carte** (`lod.ts`) : `far` < 0,22 (fichiers masqués, dossiers profondeur 1),
  `mid` 0,22–0,68 (tuiles sans labels), `near` ≥ 0,68 (tuiles + labels).
- **Code** (`codeLod.ts`) : décision par taille écran, pas seulement par zoom.
  `< 24 × 10 px` : rien ; `micro` dès 24 × 10 px (1 à 4 lignes à 5–6 px, sans
  en-tête) ; `snippet` ; `lines` ; `read` pour une tuile sélectionnée
  ≥ 460 × 300 px ou un double-clic explicite.

### 3.7 Code inline et lecture

- `CodeOverlayController` projette les rectangles avec la formule exacte de la
  caméra et réutilise un pool de surfaces DOM (`pointer-events: none`).
- Pool : **36 surfaces**, réduit à **18** dès que plus de 40 fichiers sont
  visibles. Budget de 3 nouveaux contenus par frame, complété par rAF.
- Aperçus : 48 lignes, batch de 24 identifiants, 96 Kio/fichier, 1,5 Mio au
  total ; caches 240 prévisualisations et 200 surlignages.
- `ReadingWindowManager` crée jusqu'à **8 surfaces CodeMirror** (4 visibles),
  les réduit dans un dock, restaure leur géométrie et persiste la session par
  projet. Chaque `ReadingSurface` est en lecture seule, avec numéros de ligne,
  recherche `⌘F` (Ctrl+F hors macOS), agrandissement et fermeture sans perdre la
  sélection.
- `CompareDialog` ouvre un **MergeView CodeMirror** entre deux fenêtres : diff
  ligne à ligne, ajouts/suppressions colorés, navigation entre changements,
  plafond de 512 Kio par fichier.
- Lecture par blocs de **256 Kio**, plafond **4 Mio** par fichier. Le contenu
  binaire ou non UTF-8 n'est jamais rendu.
- Coloration par les parseurs Lezer de CodeMirror, HTML échappé, classes stables.

### 3.8 Recherche et intelligence

- Recherche nom/chemin en mémoire sur le snapshot (backend) ou le dataset
  (démo) ; filtre d'extension.
- Recherche de contenu : base SQLite **séparée** (`codemap-index.db`), FTS5,
  indexation asynchrone et incrémentale (taille + mtime ns), 1 Mio/fichier,
  budget total, 4 travailleurs par défaut. Modes tokens, phrase, regex RE2.
  Limites : requête ≤ 256 caractères, `limit` ≤ 100, `offset` ≤ 1000, délai 10 s.
- Intelligence : AST Go exact (`go/parser`/`go/ast`), analyse lexicale ou
  indentation pour TS/JS, Python, PHP, C#, Java, Rust, C/C++, SQL, PowerShell.
  Chaque résultat porte `method` et `confidence`.
- Imports résolus best-effort (`resolved`, `external`, `reason`), stockés avec
  les symboles dans la base d'index. Graphe borné : profondeur ≤ 4, 2 000 nœuds,
  4 000 arêtes.
- API : symboles par fichier, recherche de symboles, dépendances par fichier,
  sous-graphe. Le panneau latéral affiche symboles, imports et mini-graphe.

### 3.9 Communication

- REST JSON sous `/api/v1/*` (détail : `docs/API.md`), plus `/api/health` et
  `/api/preferences`.
- WebSocket `/ws` (protocole 1) : `hello`, `project.opened`,
  `project.refreshing`, `project.refreshed`, `project.files.updated`,
  `project.events`, `project.error`, `project.watch_error`,
  `search.index.progress`, `search.index.ready`.
- En développement, Vite (`:5173`) proxifie `/api` et `/ws` vers
  `127.0.0.1:8080`. En production, le frontend compilé est embarqué dans le
  binaire et servi same-origin.
- L'API ne reçoit jamais de chemin absolu : identifiants opaques, jeton natif à
  usage unique, ou identifiant de projet déjà approuvé.

### 3.10 Limites et budgets vérifiés dans le code

| Élément | Valeur |
| --- | --- |
| Scan | 200 000 nœuds, profondeur 64 (`--max-nodes`, `--max-depth`) |
| Contenu API | 512 Kio par requête (`--max-content-bytes`, 16 Kio–16 Mio) |
| Arbre | 2 000 nœuds/page par défaut, 5 000 max |
| Batch contenu | 40 fichiers, 400 lignes, 96 Kio/fichier, 1,5 Mio total |
| Index | 1 Mio/fichier, budget 512 Mio, 4 travailleurs |
| Surfaces code | 36, ou 18 si > 40 fichiers visibles |
| Lecture | 256 Kio/bloc, 4 Mio/fichier |
| Graphe | profondeur 4, 2 000 nœuds, 4 000 arêtes |

---

## 4. État fonctionnel réel

Statut constaté en inspectant le code, les routes, les tests et l'état Git au
commit `c8e9960`. Re-vérifier avant de s'appuyer sur ce tableau.

### Implémenté et validé

- Démonstration déterministe 10 000 / 100 000 fichiers ; `?demo=N` jusqu'à 500 k.
- Scanner réel, exclusions, statistiques, identifiants stables, pagination.
- Carte PixiJS : caméra, pan/zoom, treemap, culling, chunks, labels, mini-carte,
  HUD, redimensionnement.
- Layout incrémental en Web Worker, rendu différentiel.
- LOD carte et LOD code, surfaces inline, lecture CodeMirror, recherche dans le
  fichier, agrandissement, lecture par blocs.
- Recherche nom/chemin (backend et démo) et recherche de contenu FTS5.
- **Git Intelligence** : statut porcelain v2, branche/HEAD, ahead/behind,
  commits récents, diff index/travail borné, panneau latéral, coloration des
  fichiers modifiés et agrégation par dossier.
- **Modes de couleur** : langage, taille, âge, Git ; légende interactive (`L`).
- **Lecture multi-fenêtres** : 4 fenêtres visibles / 8 ouvertes, dock de
  réduction en bas, restauration, disposition côte à côte, glisser/réduire,
  persistance de session par projet.
- **Comparaison** : diff ligne à ligne MergeView entre deux fenêtres, ajouts et
  suppressions surlignés, navigation entre changements.
- **Configuration** : profils Tout activer / Mode épuré et interrupteurs par
  fonctionnalité, persistés dans `ui.features`.
- **Navigation locale** : favoris épinglés, fichiers récents dans `⌘K`, notes
  locales par fichier/dossier.
- **Thème** : Sombre / Clair / Système, tokens CSS centralisés et palette PixiJS
  recolorée sans recalculer le layout.
- **Qualité** : Playwright Chromium + WebKit, audits axe (aucune violation
  critique/sérieuse), captures visuelles de référence et checklist VoiceOver.
- Symboles/imports Go AST et fournisseurs lexicaux, résolution best-effort,
  graphe borné, panneau d'intelligence.
- Fil d'Ariane, historique Alt+←/→ et ⌘[ / ⌘], déplacement clavier
  (flèches/WASD, Maj rapide), zoom clavier (+/−, Page↑↓), bouton Lire,
  restauration caméra.
- Trackpad macOS : défilement à deux doigts en déplacement (réglable), pincement
  et gestes Safari en zoom, vitesses réglables et persistées.
- Raccourcis ⌘F/⌘G/⌘K, aide `?`, palette de commandes, Entrée pour lire,
  piège de focus des dialogues et mini-carte navigable au clavier.
- PWA installable (manifeste, icônes, service worker) et « Révéler dans le
  Finder » via une route backend dédiée.
- Persistance SQLite des projets, exclusions, préférences, caméra.
- Sélecteur de dossier natif Windows/Linux/macOS (PowerShell, Zenity/KDialog,
  AppleScript `osascript`), jetons à usage unique.
- Watcher fsnotify batché, mises à jour de métadonnées et réconciliation.
- UI embarquée `embed.FS`, serveur loopback, en-têtes de sécurité.
- CI GitHub Actions verte (3 OS, 5 compilations), releases `v0.1.0`, `v0.1.1` et `v0.1.2` publiées, scripts de build portables.
- Tests backend, tests frontend (127 passed, 1 stress skipped), Playwright
  Chromium + WebKit (28 tests fonctionnels/axe + 4 captures), `go vet`.

### Implémenté mais partiellement validé

- **500 000 fichiers** : expérimental ; ~458–496 Mo mesurés avant la réduction
  finale à 18 surfaces, non re-mesuré depuis.
- **Runtime Linux/macOS** : tests et builds CI verts, mais l'interface native
  n'a pas été validée manuellement sur ces OS dans l'environnement de référence.
- **Gestes Safari et PWA** : le pincement WebKit et l'installation au Dock sont
  implémentés, mais restent à valider sur Safari physique.
- **Recherche de contenu** : mesurée sur quatre projets réels ; Python/athena
  ~85 ms sur une requête large, dépend du volume indexé.
- **Watcher** : dépend du système (inotify/kqueue/ReadDirectoryChangesW) ; les
  tests à délais peuvent être sensibles à la charge.
- **Soak** : 45 s de navigation continue + GC forcé, pas de soak de 3 heures.
- **Tests Windows** : les tests de liens symboliques sont ignorés sans privilège.
- **Flake local Windows** : `go test -count=20 ./internal/project` a montré
  environ 3 échecs de nettoyage `TempDir` (`codemap-index.db` encore verrouillé
  par SQLite). Un rerun passe et la CI Windows est verte, mais c'est un point à
  surveiller.

### Non implémenté

- Installeurs natifs signés (MSI/NSIS, deb/rpm, AppImage, DMG) : recettes
  documentées, non produits.
- Édition de code, export PNG/SVG, liens locaux.
- Authentification, multi-utilisateur, plugins, synchronisation cloud.
- Keymap CodeMirror complète (flèches/PageUp) et accessibilité clavier totale
  (VoiceOver, contrastes).

### Problèmes connus vérifiés

| Problème | Référence / portée |
| --- | --- |
| API sans authentification : tout processus local peut l'appeler | Modèle mono-utilisateur loopback |
| CSP avec `'unsafe-eval'` requis par PixiJS | `backend/internal/httpapi/server.go` |
| Barre supérieure dense < 680 px | `TopBar.module.css` |
| Recherche masquée < 760 px | `SearchBar.module.css` |

| CodeMirror sans `defaultKeymap` (flèches/PageUp) | `readingSurface.ts` |
| Graphe de dépendances construit tout le projet par requête | `DependencyGraph` → `AllImports` |
| Aucun tag Git : chaîne Release prête, archives CI hashées | `ci.yml`, `release.yml`, `git tag` vide |
| macOS Intel compilé mais non publié ; Windows ARM absent | matrice CI |
| Documentation parfois en retard sur le code (sécurité, chiffres) | Vérifier le code |

---

## 5. Règles de développement

### Commandes de référence

~~~bash
# Frontend
cd frontend
npm ci
npm run typecheck
npm test
npm run build          # écrit dans backend/internal/webui/dist

# Backend (après le build frontend)
cd ../backend
go test ./...
go vet ./...
go test -race ./...    # Linux, nécessite CGO=1 et gcc
~~~

Build portable :

~~~powershell
# Windows (PowerShell 7 ou powershell.exe -File)
pwsh -File scripts/build.ps1
~~~

~~~bash
# Linux/macOS
./scripts/build.sh
~~~

Développement :

~~~bash
cd backend && go run ./cmd/codemap --open=false
cd frontend && npm ci && npm run dev   # http://localhost:5173
~~~

### Conventions

- TypeScript strict (`strict`, `noUnusedLocals`, `noUncheckedIndexedAccess`,
  `verbatimModuleSyntax`). Pas de `any` gratuit, pas de cast non justifié.
- Composants React en PascalCase, hooks `use*`, helpers en camelCase, types
  exportés depuis `src/types`.
- Styles en CSS Modules ; pas de framework CSS, pas de style global nouveau sans
  nécessité.
- Le chemin chaud (caméra, renderer, overlay) reste **impératif** et hors React.
  Ne jamais déclencher un setState par frame.
- Go : erreurs enveloppées avec `%w`, contextes respectés, pas de panique pour
  une erreur utilisateur, logs via `slog`.
- Ne jamais lire le disque, l'index ou un fichier sous le verrou du manager ;
  copier les données puis relâcher. Respecter l'ordre des verrous existant.
- Séparer métadonnées et contenu : un changement de taille/date ne doit pas
  reconstruire la carte ni recharger le layout.
- Pas de nouvelle dépendance sans justification. Mettre à jour lockfile,
  `go.mod`/`go.sum` et `docs/THIRD_PARTY_NOTICES.md` pour toute dépendance
  runtime.

### Tests et validation

- Toute correction de bug ou fonctionnalité ajoute un test de régression.
- Ne jamais supprimer, désactiver ou affaiblir un test pour faire passer la CI.
- Les tests de stress frontend sont volontairement ignorés par défaut :
  `CODEMAP_STRESS=1 npx vitest run src/canvas/stress.test.ts`.
- Avant d'intégrer : typecheck, tests frontend, build UI, `go test`, `go vet`,
  et `go test -race` si Linux est disponible.
- Vérifier aussi le comportement manuel dans le navigateur pour les changements
  de caméra, overlay, lecture et redimensionnement.
- Un test Windows qui échoue une fois sur un nettoyage SQLite doit être relancé
  avant diagnostic ; ne pas masquer une vraie régression.

### Documentation à maintenir

Selon le changement : `README.md`, `docs/ARCHITECTURE.md`, `API.md`,
`SECURITY.md`, `PERFORMANCE.md`, `BUILD.md`, `SEARCH.md`,
`CODE_INTELLIGENCE.md`, `INLINE_CODE.md`, `TESTING.md`, `ROADMAP.md`, `MASTER_PLAN.md`.
Mettre aussi à jour `AGENTS.md` si l'architecture, l'état fonctionnel, les
limites ou la roadmap changent. Les mesures doivent préciser l'environnement,
le commit et la méthode. Pour une release, maintenir `docs/RELEASE.md` et
`docs/INSTALLATION.md`.

---

## 6. Utilisation des subagents OpenCode

Organisation recommandée pour une mission :

1. **Tech Lead** — possède l'objectif, le périmètre, les décisions finales,
   l'intégration, les commits et la validation. Il découpe le travail et
   attribue des fichiers précis.
2. **Audits parallèles en lecture seule** — par exemple mémoire/PixiJS, UX,
   canvas/navigation, lecteur inline, backend/sécurité, QA/CI. Les agents
   produisent des constats avec références `fichier:ligne`, sans modifier.
3. **Implémentation** — un seul agent écrit dans un fichier donné à un instant
   donné. Si deux périmètres se touchent, le Tech Lead séquence ou fusionne.
4. **Intégration** — le Tech Lead relit le diff, vérifie les invariants, exécute
   les tests complets et corrige les conflits.
5. **Clôture** — rapport, état Git, CI, documentation.

Règles :

- Donner à chaque agent la liste exacte des fichiers qu'il peut modifier.
- Interdire les modifications concurrentes des mêmes fichiers.
- Les subagents d'audit ne modifient rien ; ils rendent des constats vérifiables.
- Ne jamais intégrer un résultat sans relire le diff et relancer les tests.
- Un agent qui découvre un problème hors périmètre le signale, sans le corriger
  silencieusement.
- Les tests complets sont exécutés par le Tech Lead avant validation finale.

---

## 7. Règles Git

- Toujours vérifier `git status` et `git log` avant d'intervenir.
- Ne jamais réécrire l'historique (`rebase` destructif, `commit --amend` poussé,
  `push --force`).
- Ne jamais faire `git reset --hard`, `git clean -fd` ou `git checkout -- .`
  sans confirmation explicite : cela détruirait des modifications utilisateur.
- Ne jamais supprimer ou écraser des changements non commités d'un utilisateur.
- Ne pas pousser sans validation explicite de la mission.
- Respecter la branche et les commits existants ; ne pas créer de branche
  parallèle sans nécessité.
- Les artefacts générés (`backend/internal/webui/dist/*`, `dist/`, `.tsbuildinfo`,
  `node_modules`) sont ignorés. Restaurer `backend/internal/webui/dist/.keep`
  après un build local.
- Messages de commit : impératif, périmètre clair, détails utiles, pas de
  secrets ni de chemins personnels.

---

## 8. CI/CD

Deux workflows : `.github/workflows/ci.yml` (validation) et
`.github/workflows/release.yml` (publication sur tag).

### CI — job `test` (matrice ubuntu-latest, windows-latest, macos-latest)

1. checkout sans credentials persistés ;
2. setup Go depuis `backend/go.mod` (Go 1.27) ;
3. setup Node 22 (minimum réel 22.12 pour Vitest 5) ;
4. `npm ci`, `npm run typecheck`, `npm test` ;
5. `npm run build` — **obligatoire avant les tests Go** ;
6. `touch backend/internal/webui/dist/.keep` ;
7. `go test -count=1 ./...`, `go vet ./...` ;
8. Linux : `CGO_ENABLED=1 go test -race -count=1 ./...`.

Le test `internal/webui` vérifie l'interface réellement embarquée. Sans build
frontend, `index.html` est absent et le handler répond **503** : ce n'est pas un
test à assouplir, c'est l'ordre du workflow qui doit rester correct.

### CI — job `e2e` (manuel)

Déclenché par `workflow_dispatch` avec `run_e2e=true`. Installe Playwright
Chromium + WebKit, construit l'interface et le binaire, exécute les tests
fonctionnels et axe (captures `@visual` exclues), puis publie le rapport en
artefact. Le job régulier `test`/`build` reste inchangé.

### CI — job `build` (5 compilations)

linux/amd64, linux/arm64, windows/amd64, darwin/arm64, darwin/amd64. Chaque job
reconstruit l'UI, compile avec `-trimpath`, `-buildvcs=false` et
`CGO_ENABLED=0`, puis empaquette via `backend/cmd/releasepack`. Seules les
cibles natives linux/amd64 et windows/amd64 sont démarrées et vérifiées par
`scripts/smoke-test.sh` ; les cibles croisées sont compilées seulement.

### Release — tag `vX.Y.Z`

Le workflow `release.yml` valide le tag (format, commit exact, appartenance à
`main`), exécute les tests, construit windows/amd64 et linux/amd64, vérifie leur
démarrage, produit les archives et `SHA256SUMS`, puis publie une GitHub Release.
Un dispatch **sans tag** est un dry-run et ne publie jamais. Un dispatch avec un
tag explicite, ou un push de tag, publie après validation. Tags créés : `v0.1.0`,
`v0.1.1` et `v0.1.2` ; voir `docs/RELEASE.md`.

### Commandes locales équivalentes

~~~bash
cd frontend && npm ci && npm run typecheck && npm test && npm run build
cd ../backend && go test -count=1 ./... && go vet ./...
CGO_ENABLED=1 go test -race -count=1 ./...   # Linux
~~~

### Problèmes CI connus

- Le job de test supprime puis restaure `.keep` ; ne pas committer les assets
  générés.
- Flake Windows local possible au nettoyage `TempDir` de `codemap-index.db`
  (voir section 4) ; la CI Windows est verte mais reste à surveiller.
- Actions épinglées par SHA (commentaire de version à maintenir).
- Aucun tag publié à ce jour ; la chaîne Release est prête.
- Pas de publication macOS Intel/ARM ni Linux ARM64 (compilation seulement).
- Ne jamais utiliser `continue-on-error`, supprimer un test ou désactiver une
  vérification pour obtenir une CI verte.

---

## 9. Sécurité

Invariants non négociables :

1. **Lecture seule** : aucune route ni fonction ne modifie le dépôt analysé.
2. **Aucune exécution de code du projet** : pas de `go run`, `npm`, scripts,
   hooks, macros ou binaires du dépôt. L'analyse est syntaxique/lexicale.
3. **Aucune commande shell construite à partir de données utilisateur** : args
   en tableau, chemins validés, pas d'interpolation shell.
4. **Pas d'accès réseau non nécessaire** : serveur loopback uniquement, aucune
   sortie vers Internet, aucun SaaS.
5. **Pas de modification des dépôts analysés** : ni écriture, ni correction, ni
   formatage.
6. **Chemins** : `ValidateRelative` rejette vide, `..`, absolus, lecteurs
   Windows (`C:/…` sur tout OS), séparateurs inverses, flux `:`. `SecureResolve`
   vérifie chaque composant avec `Lstat` ; les lectures utilisent `os.OpenRoot`
   et `os.SameFile`.
7. **Surface HTTP** : `Host` et `Origin` loopback, CSP, `nosniff`,
   `Referrer-Policy`, COOP/CORP, corps JSON bornés, délais serveur, erreurs sans
   détail SQL. La CSP autorise `'unsafe-eval'` pour PixiJS : risque résiduel
   documenté.
8. **Jetons** : l'ouverture de projet passe par un jeton natif à usage unique et
   expirant ; l'API n'accepte pas de chemin absolu du navigateur.
9. **Index local** : l'index FTS contient une copie plafonnée du texte, donc des
   secrets éventuels du dépôt. Il reste local et reconstructible ; documenter
   cette conséquence pour toute nouvelle fonctionnalité.
10. **Authentification absente** : le modèle est « application locale
    mono-utilisateur ». Ne pas exposer le serveur au réseau.

Toute nouvelle fonctionnalité doit être relue contre ces dix points avant
validation.

---

## 10. Roadmap et historique

### Missions livrées

| Mission | Contenu | État |
| --- | --- | --- |
| 001 | Moteur de cartographie PixiJS, caméra, treemap, LOD, culling, mini-carte, démo 10 k | Terminée |
| 002 | Scanner réel, sécurité, exclusions, contenu CodeMirror, API v1, watcher, SQLite, embed | Terminée |
| 003 | Layout incrémental, Web Worker, rendu différentiel, 100k+ | Terminée |
| 004 | Recherche FTS5, index asynchrone, extraits, statut/reconstruction | Terminée |
| 005 | Symboles/imports Go AST + lexicaux, résolution, graphe, panneau | Terminée (v1) |
| 006 | Packaging, archives, CI multi-OS, UI embarquée | Terminée (installateurs natifs non produits) |
| 007 | QA et durcissement sécurité, tests de traversée/symlink, docs | Terminée |
| 008 | Code inline dans les rectangles, LOD code, CodeMirror, batch contenu | Terminée |
| 009 | Qualité, mémoire, UX, lecture, sécurité, projets réels | Terminée |
| 009.1 | Rétablissement CI : ordre build/tests, chemins, arrêt manager, archives | Terminée, CI verte |
| 011 | Release engineering : CI/Release, archives, SHA256, docs | Infrastructure posée, aucun tag |

Commits de référence : `80e0107` (001–002), `9265313` (003–005), `e4a1f5a`
(006–007), `411541a` (008), `04bd7b6` (009), `51e4f37`/`ee28b1f`/`c8e9960`
(009.1). Runs GitHub Actions verts : `47851967561`, `47854305288`,
`47855296140`.

### Mission 010 — Git Intelligence

**Implémentée (v1, backend + interface).** Package `backend/internal/gitinfo`,
routes `GET /api/v1/git/status`, `/file?path=`, `/commits`, panneau Git, diff
index/travail, statuts sur la carte et mode de couleur Git. La comparaison de
deux fichiers est fournie par `CompareDialog` (MergeView), pas par Git. Restent
hors périmètre : blame et historique par ligne.

### Suites documentées (non planifiées précisément)

- Installeurs natifs signés et paquets Linux/macOS.
- Accessibilité clavier complète (dialogue, mini-carte, CodeMirror).
- Filtres avancés, export PNG/SVG, liens locaux.
- Extensions du graphe de dépendances / calques thématiques.
- Optimisations de recherche et de rendu à très grande échelle.

### Hors périmètre explicite

Édition de code, authentification, multi-utilisateur, plugins, synchronisation
cloud, services SaaS, exécution de code du dépôt.

---

## 11. Démarrage rapide pour un nouvel agent

1. Lire dans cet ordre : ce fichier, `README.md`, `docs/ARCHITECTURE.md`,
   `docs/MASTER_PLAN.md`, `docs/ROADMAP.md`, `docs/SECURITY.md`, `docs/API.md`.
2. Vérifier l'état réel : `git status`, `git log -8`, `git tag`, puis les routes
   dans `backend/internal/httpapi/server.go` et les composants dans
   `frontend/src`.
3. Pour toute affirmation sur une mission, vérifier le code et les tests ; ne
   pas se contenter d'un rapport.
4. Avant de coder : identifier les fichiers propriétaires, les invariants
   mémoire/perf, les tests à ajouter.
5. Après avoir codé : typecheck, tests, build UI, tests Go, vet, build portable
   si concerné, vérification navigateur pour l'UI, documentation et état Git.
6. Ne jamais pousser sans validation explicite de la mission.