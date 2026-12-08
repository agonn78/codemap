# Architecture

Ce document décrit le prototype des missions 001 et 002. Il couvre le moteur de cartographie, le scanner de fichiers réels, le backend local et les décisions prises pour tenir les contraintes de lecture seule, de déterminisme et de sécurité.

## Vue d'ensemble

~~~text
                    ┌──────────────────────────────┐
                    │ Générateur de démonstration  │
                    │ déterministe (10 000 fichiers)│
                    └──────────────┬───────────────┘
                                   │ CodeMapDataset
                                   ▼
┌───────────────┐   options   ┌──────────────────┐   LayoutResult   ┌────────────────┐
│ LayoutStrategy│◄────────────│   MapEngine      │─────────────────►│ FileSpatialIndex│
│ treemap-v1    │             │  cycle de vie    │                  └────────────────┘
└───────────────┘             │  LOD + culling   │
                              └───────┬──────────┘
                                      │ visibleFolders / visibleFiles
                                      ▼
                              ┌──────────────────┐
                              │   MapRenderer    │
                              │ PixiJS + labels  │
                              └──────────────────┘

React ──snapshots throttlés──► TopBar / SidePanel / Minimap / ZoomHud
~~~

La caméra est au centre de la navigation mais reste indépendante du renderer :

~~~text
Camera (x, y, zoom, viewport)
   │  screenToWorld / worldToScreen / zoomAt / fitRect
   ├── CameraController (pointer, wheel, pinch, double-clic)
   ├── CameraAnimation (tweens de cadrage)
   └── MapEngine (culling, LOD, HUD)
~~~

## Responsabilités

### canvas/camera/

- **Camera.ts** : projection monde ↔ écran, pan, zoom ancré, cadrage, zoom minimal/maximal. Aucune dépendance à PixiJS ou au DOM.
- **CameraController.ts** : adaptateur des événements pointeur/molette/pincement. Il ne dessine rien et ne connaît pas les éléments de la carte. Le défilement à deux doigts déplace ou zoome selon la préférence ; les gestes Safari (`gesturechange`) et le pincement Chromium (`ctrl+wheel`) sont pris en charge.
- **CameraAnimation.ts** : interpolation ease-out utilisée par recentrage, double-clic et boutons de zoom.

Convention : x et y représentent le centre du monde visible, zoom le nombre de pixels écran par unité monde. panByScreen(dx, dy) déplace le contenu de (dx, dy) pixels.

### canvas/layout/

Le layout est une phase pure et déterministe, séparée du rendu.

- **TreemapLayoutStrategy.ts** implémente LayoutStrategy (treemap-v1).
- **squarify.ts** implémente le treemap squarifié (Bruls, Huizing, van Wijk) et normalise les poids à la surface du rectangle.
- **SpatialIndex.ts** est une grille uniforme sur les boîtes de fichiers, avec tampons de visite pour éviter les doublons et les allocations à chaque requête.
- **compare.ts** impose une comparaison de chaînes indépendante de la locale.

#### Algorithme de placement

1. Chaque fichier reçoit un poids de surface basé sur sa taille, borné pour éviter les extrêmes.
2. Chaque dossier reçoit récursivement la somme des poids de ses enfants, multipliée par un facteur de chrome (en-tête, padding), avec un minimum.
3. Le rectangle racine est calculé à partir du poids total et d'un ratio d'aspect cible de 1,5.
4. Dans chaque dossier, les enfants sont répartis en deux zones : sous-dossiers et fichiers directs. Chaque zone reçoit une fraction proportionnelle de la surface, puis est remplie par squarify.
5. Les rectangles subissent un gutter visuel adaptatif : jamais plus de 20 % d'une dimension, afin que les très petites tuiles ne disparaissent pas.
6. L'en-tête (16 à 34 unités) et le padding (4 à 14 unités) d'un dossier sont adaptatifs, pour garder du contenu lisible dans les petits conteneurs.

Propriétés garanties :

- aucun chevauchement entre enfants d'un même dossier ;
- tous les enfants restent dans la zone de contenu du parent ;
- surfaces proportionnelles aux poids, sans trous (test de couverture squarify) ;
- ordre stable : dossiers triés par poids puis chemin, fichiers triés par catégorie puis poids puis chemin ;
- aucune position aléatoire, aucune simulation de forces.

Le ratio mesuré sur 10 000 fichiers est de **1,49** (18 150 × 12 142 unités), avec une tuile moyenne de **14 072 unités²**.

#### Stabilité

À dataset constant, les positions sont strictement reproductibles. Lorsqu'un fichier est ajouté, les ancêtres du dossier concerné sont remesurés et repackés ; les dossiers non concernés peuvent changer de rectangle dans leur parent. L'algorithme ne déplace donc pas toute la carte de façon arbitraire, mais il n'est pas encore incrémental. Un cache de layout par sous-arbre et une conservation des rectangles des sous-arbres inchangés sont planifiés en mission 003.

### canvas/lod/

Seuils centralisés dans lod.ts :

| Profil | Zoom | Fichiers | Labels fichiers | Dossiers dessinés | Labels dossiers |
| --- | --- | --- | --- | --- | --- |
| far | < 0,22 | masqués | non | profondeur ≤ 1 | profondeur ≤ 1 + compteur |
| mid | 0,22 – 0,68 | tuiles sans texte | non | tous | profondeur ≤ 3 |
| near | ≥ 0,68 | tuiles + détails | nom, extension, taille | tous | tous, collisions évitées |

Le LOD ne réduit pas seulement l'échelle : il change la nature des objets dessinés (zones seules, tuiles, texte) et les informations affichées.

### canvas/renderer/

Le renderer est le seul module qui connaît PixiJS.

- **Scène monde** : un Container porte les dossiers et les fichiers. La caméra met à jour sa position et son échelle ; rien n'est recréé.
- **Dossiers** : une Graphics par profondeur, construite une fois par layout. Les rectangles, en-têtes et contours sont statiques.
- **Fichiers** : les tuiles sont regroupées en chunks spatiaux de 1 500 unités, une Graphics par chunk, colorées par langage, taille, âge ou statut Git. Le culling active/désactive les chunks visibles ; la géométrie reste en cache.
- **Grille** : dessinée en espace écran, avec un pas adaptatif (cible ≈ 64 px) et des lignes majeures.
- **Contours de dossiers** : redessinés en espace écran pour garder une épaisseur lisible à tous les zooms.
- **Labels** : pools de Text Pixi réutilisés, positionnés en pixels écran. La taille reste constante et les collisions sont filtrées par ordre de priorité (dossiers peu profonds d'abord).
- **Overlay** : sélection et survol dessinés en espace écran.
- **Mini-carte** : canvas 2D indépendant de Pixi, dessiné à la demande à partir du layout et du snapshot caméra. Le clic/glisser recentre la caméra.
- **Modes de couleur** : `MapRenderer.setColorMode` repeint les chunks sans recalculer le treemap ; le mode Git agrège le statut le plus sévère par dossier.

### Thèmes

Le thème est piloté par `ui.theme` (`dark`, `light`, `system`). Les CSS Modules
utilisent des tokens sémantiques définis dans `app.css` ; `html[data-theme]`
sélectionne la palette. `prefers-color-scheme` résout le mode système. Le
renderer PixiJS reçoit la palette correspondante via `setTheme` et repeint fond,
grille, labels, dossiers et sélection sans recalculer le treemap.

### Git Intelligence

Le package **gitinfo** exécute uniquement des commandes Git de lecture (`status --porcelain=v2`, `diff`, `log`) avec arguments fixes, délais et budgets de sortie. Les routes `/api/v1/git/*` alimentent le panneau latéral, la légende et le mode de couleur Git. Aucun fichier du dépôt analysé n'est modifié.

Le rendu ne se produit que lorsque la caméra, la sélection, le survol ou le redimensionnement changent (dirty flag). Les allocations par image sont limitées aux tableaux de culling réutilisés.

### canvas/engine/

MapEngine orchestre :

- initialisation asynchrone de l'Application PixiJS et injection du canvas ;
- ResizeObserver et redimensionnement du renderer ;
- chargement d'un dataset, calcul du layout et de l'index ;
- boucle ticker : animation caméra, culling, mise à jour du renderer, FPS ;
- hit testing en coordonnées monde et sélection ;
- raccourcis clavier et navigation mini-carte ;
- snapshots de HUD throttlés (120 ms minimum) vers React ;
- destruction complète : contrôleurs, observateurs, ticker, renderer, textures, application.

Le canvas est créé une seule fois. Charger un nouveau dataset remplace la scène et la caméra est recadrée, sans recharger la page ni recréer l'application Pixi.

## Modèle de données

CodeMapDataset contient des dossiers et fichiers immuables, indexés par identifiant :

- **FolderNode** : nom, chemin, parent, profondeur, listes d'enfants, statistiques agrégées ;
- **FileNode** : nom, chemin, extension, catégorie, langage, taille, parent ;
- **byId** : Map pour les recherches O(1) ;
- **stats** : nombre de fichiers/dossiers, volume, profondeur maximale.

Les identifiants (d0, f42) sont stables pour une génération donnée. Les chemins utilisent des séparateurs /.

## Interface React

- **App** détient le dataset, le layout actif, la sélection et les préférences.
- **MapCanvas** monte MapEngine une seule fois et transmet les datasets suivants.
- **TopBar**, **Minimap**, **ZoomHud** et **SidePanel** sont des composants sans logique de rendu PixiJS.
- Les snapshots React sont throttlés ; le canvas reste à la fréquence du ticker.
- **ProjectFileContent** et **FileViewer** affichent le contenu réel via CodeMirror, chargé en lazy et en lecture seule.
- **SearchBar** et **useSearch** implémentent la recherche réelle nom/chemin, avec filtre d'extension.

## Backend Go

Le backend est requis pour cartographier un projet réel ; la démonstration de 10 000 fichiers reste utilisable sans lui.

~~~text
cmd/codemap/main.go
  ├── config      flags, chemins, version
  ├── store       SQLite (modernc.org/sqlite, sans CGO)
  ├── realtime    hub WebSocket gorilla
  ├── watcher     fsnotify récursif (optionnel)
  └── httpapi     routes REST, CORS loopback, validation
~~~

### API

| Méthode | Route | Rôle |
| --- | --- | --- |
| GET | /api/health | état, version, commit, date de compilation, uptime, clients WebSocket |
| GET | /api/preferences | objet clé/valeur JSON |
| PUT | /api/preferences | fusion, corps limité à 64 Kio et 64 clés |
| GET | /ws | handshake WebSocket, hello, événements fs.event |

CORS accepte uniquement une origine vide ou loopback (localhost, 127.0.0.1, ::1). Aucune exposition réseau distante n'est requise. SQLite utilise une table preferences(key, value, updated_at) et un upsert transactionnel.

Le watcher fsnotify est détaillé dans la section Mission 002 : il alimente désormais la carte, regroupe les événements et déclenche une réconciliation complète en cas de perte.

## Cycle de vie et erreurs

- L'échec d'initialisation PixiJS est remonté à React et affiché dans le canvas.
- Le backend est facultatif : toute erreur HTTP/WebSocket est silencieuse côté interface, avec un indicateur « hors ligne ».
- Les préférences sont sauvegardées au mieux ; un backend absent ne bloque jamais la carte.
- Les opérations asynchrones de montage vérifient l'état destroyed avant d'utiliser PixiJS.
- Les ressources Pixi (conteneurs, textes, textures, ticker, renderer) sont détruites au démontage.

## Écarts par rapport à la structure indicative

La structure proposée a été enrichie, sans changer les frontières principales :

- **hooks/** et **services/** pour l'API locale et l'état backend ;
- **utils/** pour le formatage partagé ;
- **features/demo/** pour le générateur ;
- **public/** pour le favicon ;
- **docs/img/** pour les captures ;
- **backend/internal/localnet/** pour la politique d'origine loopback partagée HTTP/WebSocket.

Aucun routeur, gestionnaire d'état global, framework CSS ou abstraction de plugins n'a été ajouté.


## Mission 002 — projets réels

### Vue d'ensemble

~~~text
Sélecteur natif / --root / projet récent
                │ jeton ou identifiant (jamais un chemin client)
                ▼
        project.Manager ── scanner sécurisé ── SQLite (projets, exclusions)
                │                    │
                │ snapshot immuable  └── watcher fsnotify (batché)
                ▼
   /api/v1/tree paginé ──► ProjectWorkspace (React)
                                │ CodeMapDataset
                                ▼
                    MapEngine / PixiJS (inchangé)
                                │ sélection
                                ▼
             /api/v1/files/{id}/content ──► CodeMirror 6
~~~

Le moteur PixiJS, la caméra, le LOD et le layout de la mission 001 sont réutilisés sans fork. La nouveauté est une couche de source de données : la démo et un projet réel produisent le même **CodeMapDataset**.

### Backend : packages

~~~text
backend/
  cmd/codemap/            flags, serveur, arrêt propre, reprise
  internal/
    browser/              ouverture du navigateur par OS
    config/               loopback, limites, version
    httpapi/              REST v1, préférences, WebSocket, erreurs
    localnet/             validation d'origine loopback
    project/
      scan.go             arbre récursif, métadonnées, stats
      security.go         racine canonique, chemins, symlinks
      exclusions.go       règles par défaut et personnalisées
      filetype.go         extension → catégorie/langage
      manager.go          état, snapshots, refresh, watcher batché
      content.go          lecture UTF-8, binaires, troncature
      search.go           nom/chemin, extension
      tokens.go           sélection native à usage unique
      picker_*.go         dialogues Windows/Linux/macOS
    gitinfo/              statut Git, diff et commits (lecture seule)
    intel/                symboles, imports, graphe
    realtime/             hub WebSocket
    search/               index FTS5 et requêtes
    store/                SQLite préférences + projets
    watcher/              fsnotify récursif avec exclusions
    webui/                embed.FS + fallback SPA
~~~

### Scanner

- Parcours **filepath.WalkDir**, sans suivre les liens symboliques.
- Nœuds dossiers et fichiers avec identifiant, chemin relatif, profondeur, extension, catégorie, langage, taille, date de modification et statistiques agrégées.
- Chemins normalisés en **/** ; le nom de fichier est conservé tel quel.
- Les enfants sont triés par nom (minuscules puis nom exact) pour un arbre stable entre systèmes.
- Identifiants stables : SHA-256 du triplet **projectID + chemin relatif + type**, préfixé **d_** ou **f_** ; le projectID est le hash du dossier canonique. Un renommage change l'identifiant, ce qui est attendu.
- Limites de sécurité : 200 000 nœuds et profondeur 64 par défaut, configurables. Un dépassement marque le scan comme tronqué.
- Aucun contenu de fichier n'est lu pendant le scan initial.
- Les erreurs de permission sont collectées et n'arrêtent pas le scan.
- Les statistiques de dossier sont calculées après le parcours (fichiers, sous-dossiers, octets).

### Exclusions

Deux niveaux : dossiers par défaut et motifs personnalisés.

- Dossiers par défaut : .git, node_modules, vendor, dist, build, .next, .nuxt, coverage, __pycache__, .venv, bin, obj.
- Fichiers temporaires : *.tmp, *.temp, *.swp, *.swo, *~, .DS_Store, Thumbs.db, desktop.ini, ~$*, .~lock.*.
- Les motifs personnalisés acceptent un nom de base ou un motif avec **/** (path.Match), sont validés (relatifs, sans traversée, 100 max) et stockés en SQLite.
- Les exclusions sont appliquées au scan, au watcher et aux nouvelles arborescences.

### Sécurité de lecture

1. La racine est résolue avec **filepath.Abs** puis **EvalSymlinks**, et doit être un dossier.
2. Les chemins de projet sont validés : pas de chemin absolu, pas de volume Windows, pas de segment **..**, pas de séparateur non normalisé, pas de flux NTFS (colon sous Windows).
3. À chaque lecture, **SecureResolve** vérifie chaque composant avec **Lstat**. Tout composant symlink est refusé.
4. **EvalSymlinks** du chemin final doit être identique au chemin attendu et rester sous la racine.
5. Le fichier est ouvert puis comparé au FileInfo inspecté via **os.SameFile** pour limiter les courses de remplacement.
6. L'API ne reçoit que des identifiants. Les identifiants sont résolus dans le snapshot actif du projet.
7. Un jeton de sélection native, à durée limitée et usage unique, est le seul mécanisme d'ouverture d'un nouveau dossier. Les projets déjà enregistrés peuvent être rouverts par identifiant.
8. Aucun endpoint d'écriture de fichier n'existe. Les seules écritures sont les préférences, les exclusions et les métadonnées de projet.

### Contenu et fichiers volumineux

- Lecture par blocs ; taille de bloc configurable (512 Kio par défaut).
- Détection binaire : extensions connues, présence de NUL, BOM UTF-16, UTF-8 invalide (avec gestion d'un caractère multi-octets coupé en fin de bloc).
- BOM UTF-8 supprimé du texte affiché.
- Réponse : contenu, encodage, nombre de lignes, taille, offset, octets consommés, **nextOffset** et indicateur de troncature.
- Le frontend charge le bloc initial, puis **Charger la suite** jusqu'à un plafond de 4 Mio. Au-delà, un message explicite invite à ouvrir le fichier dans un éditeur.
- Les binaires ne sont jamais envoyés dans **content**.
- La réponse **GET /files/{id}** vérifie l'existence et l'absence de symlink, mais ne lit pas le fichier.

### Recherche

- Recherche en mémoire sur le snapshot : nom et chemin, insensible à la casse.
- Score : nom exact, préfixe, sous-chaîne du nom, sous-chaîne du chemin ; dossiers légèrement prioritaires.
- Filtre d'extension, pagination et limite de 200 résultats.
- Aucune recherche dans le contenu.
- Côté démonstration, la même sémantique est appliquée localement au dataset fictif.

### Surveillance et réconciliation

- Le watcher est démarré pour le projet actif, avec les mêmes exclusions.
- Les événements sont regroupés pendant 300 ms.
- **write/chmod** sur un fichier existant : mise à jour de la taille/date et des stats ancêtres, sans re-scanner l'arbre ni recharger le layout. Événement **project.files.updated**.
- **create/remove/rename**, dossier modifié ou fichier inconnu : événement **project.refreshing**, scan complet en arrière-plan, remplacement atomique du snapshot, événement **project.refreshed**.
- Le frontend recharge l'arbre paginé en préservant la caméra et la sélection. Une modification de fichier ne déplace donc pas la carte.
- Une perte d'événements ou une erreur watcher déclenche une réconciliation complète.
- À la reconnexion WebSocket, le frontend demande aussi une réconciliation.

### Pagination et chargement

- **GET /api/v1/tree?offset=&limit=** renvoie 2 000 nœuds par défaut et un total.
- Le frontend enchaîne les pages avec une barre de progression, puis construit le dataset une seule fois.
- Un projet de 38 000 fichiers génère une vingtaine de requêtes ; le scan initial reste la partie la plus coûteuse.

### Persistance

- Table **projects** : id, racine, nom, exclusions JSON, dernière ouverture.
- Table **preferences** : panneau, caméra/zoom par projet, autres préférences UI.
- La caméra est sauvegardée au plus toutes les 2,5 s et restaurée après rechargement du projet.
- Au démarrage sans **--root**, le backend reprend le dernier projet si **--resume** est actif (par défaut).
- Le contenu des fichiers n'est pas stocké dans la base des préférences.
- Depuis la mission 004, un index de recherche local (`codemap-index.db`) stocke
  une copie plafonnée du contenu texte et des symboles extraits. Cet index reste
  dans le répertoire de données de l'application, est reconstructible et n'est
  jamais transmis sur le réseau.

### Distribution

- Vite compile vers **backend/internal/webui/dist**.
- **embed.FS** embarque le dossier ; le serveur sert les assets hashés avec cache immuable et renvoie index.html pour les routes SPA.
- Un placeholder **.keep** permet à **go build** de fonctionner sans build frontend ; l'interface affiche alors les instructions de build. En revanche, `go test ./...` échoue sur `internal/webui` (503) tant que l'interface n'a pas été compilée : lancer `npm run build` avant les tests Go.
- Le serveur refuse toute adresse d'écoute non loopback.
- Le mode développement Vite reste disponible et proxifie l'API.

### Interface

- **useProjectWorkspace** gère démo/projet, sélection native, pagination, refresh, exclusions et événements.
- **SearchBar** + **useSearch** : debounce, résultats, filtre d'extension, clavier.
- **ProjectDialog** : dossier natif, projets récents, statistiques, avertissements, exclusions.
- **ProjectFileContent** + **FileViewer** : chargement à la demande, binaires, troncature, CodeMirror lazy.
- **App** restaure/sauvegarde la caméra et applique les événements WebSocket.
- Le dataset affiché et le dataset rendu sont séparés : une mise à jour de métadonnées n'entraîne pas de rechargement PixiJS.

### Limites et évolutions

- Le layout reste non incrémental (mission 003).
- Le scan est synchrone côté backend ; le chargement de l'arbre est paginé, pas le scan lui-même.
- l'API n'a pas d'authentification : elle est strictement loopback.
- Les hard links sont indistinguables d'un fichier ordinaire.
- Le frontend n'a pas été validé au-delà de plusieurs dizaines de milliers de nœuds ; le rendu 10 000 reste la cible de référence.


## Mission 003 — layout incrémental et rendu différentiel

- `IncrementalTreemapLayoutStrategy` conserve les rectangles des sous-arbres
  inchangés et ne re-place que les sous-arbres modifiés, dans leur rectangle de
  contenu existant. Le layout reste donc stable visuellement entre deux mises à
  jour.
- Le calcul s'exécute dans un Web Worker dédié (`layout.worker.ts`) avec des
  messages versionnés (`layoutProtocol.ts`). `LayoutRunner` gère le cycle de vie,
  ignore les réponses obsolètes et annule un calcul en terminant puis recréant le
  worker.
- `MapEngine` applique le résultat de façon asynchrone et expose `layoutSource`
  (`sync`/`worker`) et `layoutMode` (`full`/`incremental`) pour le diagnostic.
- `MapRenderer` cache les chunks de fichiers : seuls les chunks dont la
  géométrie a changé sont reconstruits ; les dossiers sont reconstruits à moindre
  coût.
- Le générateur de démonstration et les tests de stress couvrent 10k à 500k
  fichiers.

## Mission 004 — index de recherche

- Nouveau paquet `backend/internal/search` : schéma FTS5, documents, recherche
  tokens/phrase/regex, extraits, élagage.
- L'index vit dans une base SQLite distincte pour ne pas sérialiser les écritures
  avec les préférences et `/api/health`.
- `backend/internal/project/indexer.go` planifie l'indexation après publication
  du snapshot. Il copie les métadonnées hors verrou, lit les fichiers dans des
  goroutines ouvrières et écrit par lots.
- L'indexation est incrémentale : contrôle `taille + mtime_ns`, relecture forcée
  sur événement `write`, élagage des fichiers disparus ou nouvellement exclus.
- Le manager expose `SearchContent`, `SearchStatus` et `RebuildSearch` ; le
  serveur HTTP ajoute les routes correspondantes et un champ `search` dans
  `/api/health`.

## Mission 005 — intelligence de code

- `backend/internal/intel` contient les contrats (symboles, imports, graphe), le
  stockage SQLite, les analyseurs et le résolveur d'imports.
- L'analyseur Go utilise `go/parser`/`go/ast` (exactitude syntaxique) ; les
  autres langages utilisent des analyseurs lexicaux ou basés sur l'indentation,
  avec une confiance déclarée.
- Les résultats sont stockés dans la même base que l'index de recherche et
  invalidés par hash de contenu + version d'analyseur.
- La résolution d'imports produit des arêtes explicites : fichier, paquet,
  externe ou non résolu, avec raison et confiance de résolution.
- L'API expose symboles par fichier, recherche de symboles, dépendances par
  fichier et sous-graphe borné ; le panneau latéral affiche ces informations.

## Isolation et ordre des verrous

- Les verrous du manager (`mu`, `scanMu`) et l'index ne sont jamais imbriqués :
  le manager copie les données nécessaires puis relâche ses verrous avant toute
  lecture disque ou requête d'index.
- Les résultats d'index sont revalidés contre le snapshot actif (identifiant et
  chemin) avant d'être renvoyés au client.
- L'index est reconstructible : une base supprimée ou corrompue est recréée sans
  toucher aux projets ni aux préférences.


## Mission 008 — code dans la carte

- `MapEngine.onFrame` publie une frame après le rendu PixiJS, uniquement quand la
  scène change. Aucun état React n'intervient dans l'animation.
- `CodeOverlayController` (DOM impératif) projette les rectangles fichiers avec
  la formule exacte de la caméra, réutilise un pool de 36 surfaces et applique un
  LOD par taille écran.
- `highlight.ts` tokenise avec le parseur Lezer de CodeMirror et produit du HTML
  échappé avec des classes stables ; `languages.ts` centralise la correspondance
  langage → parseur pour la carte et l'éditeur.
- `ReadingWindowManager` gère jusqu'à 8 `ReadingSurface` (4 visibles), le dock
  de réduction, la géométrie et la session par projet. Chaque surface est en
  lecture seule, avec numéros de ligne, défilement et révélation de ligne.
- `CompareDialog` monte un `MergeView` CodeMirror entre deux fichiers ouverts :
  diff ligne à ligne, surlignage des ajouts/suppressions et navigation entre
  changements. Le contenu comparé est plafonné à 512 Kio par fichier.
- `features.ts` centralise les 14 interrupteurs de la **Configuration**
  (`ui.features`), avec les profils Tout activer et Mode épuré. Les composants
  masquent leurs surfaces ; le gestionnaire de lecture repasse à une seule
  fenêtre quand le mode multi-fenêtres est désactivé.
- `POST /api/v1/files/content` fournit les premières lignes de plusieurs fichiers
  avec des budgets stricts ; le mode lecture charge la suite par blocs.
- Les datasets de démonstration utilisent `demoCode.ts`, un générateur
  déterministe de contenu synthétique par langage.
- Le panneau latéral ne rend plus le contenu : métadonnées, symboles et
  dépendances. Les composants de visionneuse ont été retirés.
- Le budget de rendu (3 nouveaux contenus par frame) et les caches LRU bornent à
  la fois les nœuds DOM, la mémoire et le coût par frame.

## Mission 012 — performances et mémoire

- `LabelGrid` remplace le parcours linéaire des labels par une grille spatiale.
- `MapRenderer` cache la grille, les contours de dossiers et les labels tant que
  la caméra, le profil LOD et la révision d'écran ne changent pas.
- Les chunks dont la couleur change hors écran sont marqués sales et repeints à
  leur entrée dans le viewport ; un changement de thème ne bloque plus la carte.
- `BoxSpatialIndex` indexe les dossiers pour le culling, comme les fichiers.
- `ReadingSurface.suspend()` libère la vue CodeMirror d'une fenêtre minimisée en
  conservant le texte ; `resume()` la reconstruit. Le nombre d'éditeurs vivants
  reste borné par les fenêtres visibles.
- `useGit` ne sonde le dépôt que si le panneau Git ou le mode couleur Git est
  actif.
- `useProjectWorkspace` charge l'arbre par un pool de 4 pages
  (`treeLoader.ts`), puis réassemble les nœuds dans l'ordre.
- `InstancedFiles` (défaut sur WebGL) dessine les fichiers avec un quad
  partagé et un buffer d'instances par chunk. Le shader WebGL applique origine,
  taille et couleur côté GPU. `?renderer=graphics` et les renderers non-WebGL
  utilisent l'ancien `Graphics` en fallback.
- Les méta-labels, la découpe des labels et les états écran sont mis en cache
  sans allocation de chaîne par frame.
- `e2e/perf.spec.ts` fournit un budget reproductible : démarrage, pan p95,
  mémoire après GC et fenêtres de lecture.

## AI Live Observatory (v1)

- **Manuel par conception** : aucun scan de processus ni hook d'agent.
  L'utilisateur démarre une session et déclare un ou plusieurs agents
  (nom + couleur).
- `useObservatory` écoute le bus temps réel, capture les fichiers modifiés et
  construit les événements en mémoire. `lineDiff` est chargé à la demande et
  utilise le diff ligne de `@codemirror/merge`.
- Le premier passage sur un fichier utilise `git diff` comme base ; les passages
  suivants comparent contenu précédent et courant. Les créations/suppressions
  sont détectées via le rafraîchissement structurel et les IDs de fichiers.
- La timeline permet pause, précédent/suivant, replay, retour au direct et
  ouverture d'un diff. Les impulsions de carte passent par
  `MapRenderer.pulseFile`.
- `ObservatoryPanel` et `LiveDiffDialog` sont lazy-loadés ; le bundle initial
  reste inchangé. Aucune écriture projet, aucun réseau, aucun stockage distant.
- **Expérimental** : libellé visible dans la barre supérieure et le panneau.

## Relations (v1, expérimental)

- Le backend résout les imports existants et met l'index de relations en cache
  par projet, révision et génération d'index (`intelEpoch`). Aucun graphe
  complet n'est reconstruit à chaque requête.
- `intel.BuildRelations` fusionne les imports par `from|to|kind`, calcule la
  certitude, résout les includes C/C++ et ajoute l'appariement
  source/en-tête (approx.). `RelationsOverview` agrège fichiers ou dossiers ;
  `RelationsNeighborhood` parcourt le graphe orienté jusqu'à profondeur 4
  (2 par défaut), avec plafonds 800 nœuds et 2 000 arêtes.
- Le frontend ne touche pas à PixiJS : `RelationsOverlay` est un Canvas 2D
  superposé, sous les fenêtres de lecture et au-dessus de la carte. Il se
  synchronise avec `MapEngine.onFrame`, projette les rectangles du layout et
  ne redessine que les arêtes visibles. L'animation (pointillés qui défilent)
  est limitée aux arêtes du fichier sélectionné et respecte
  `prefers-reduced-motion`.
- `useRelations` charge l'overview et le voisinage, retente pendant
  l'indexation initiale et ne fait aucun polling hors du mode Relations.
- `RelationsPanel` liste les relations, filtre par nature/certitude, distingue
  dépendances sortantes, entrantes et indirectes, et ouvre la cible à la ligne.
- Granularité : `auto` passe en dossiers au-delà de 500 fichiers ; l'utilisateur
  peut forcer fichiers ou dossiers. Les routes sont décrites dans
  `docs/API.md`.

## AI Explain (v1, expérimental)

- Action dans le panneau d'un fichier et panneau flottant `AiExplainPanel`.
  `useAI` ne poll l'état que panneau ouvert et consomme le flux SSE
  `/api/v1/ai/explain`.
- Backend `internal/ai` : modèle GGUF téléchargé à la demande (URL fixe,
  reprise, SHA-256), cache SQLite local invalidé par contenu/taille/date,
  prompt français structuré, faits CodeMap séparés de l'interprétation.
- `llama-server` est un processus externe (llama.cpp), démarré à la demande sur
  un port loopback et arrêté après inactivité. Aucun CGO, aucun binaire
  embarqué. `--ai-endpoint` permet un serveur local déjà lancé.
- Contenu plafonné à 24 Kio, une inférence à la fois, streaming SSE relayé.
  Aucune écriture dans le projet, aucune exécution du code analysé.
- `AiMarkdown` rend un sous-ensemble Markdown sans dépendance ; les faits
  statiques (symboles, imports, dépendances) sont affichés dans un bloc
  distinct.
