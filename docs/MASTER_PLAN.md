# CodeMap — plan directeur (missions 003 à 007)

Ce document est le registre de livraison du programme en cours. Il consigne ce
qui a réellement été implémenté, comment cela a été vérifié, et ce qui reste
volontairement hors périmètre. Il ne remplace ni `ROADMAP.md` (direction
produit) ni `API.md` (contrat).

## État des missions

| Mission | Périmètre | État | Preuves |
| --- | --- | --- | --- |
| 003 | 100k+ : layout incrémental, Web Worker, rendu différentiel | Terminée | `docs/PERFORMANCE.md`, `docs/img/mission3-*.png` |
| 004 | Recherche de contenu FTS5, extraits, statut/reconstruction | Terminée | `docs/SEARCH.md`, tests backend et API |
| 005 | Symboles et dépendances, AST Go + fournisseurs lexicaux | Terminée (v1) | `docs/CODE_INTELLIGENCE.md`, tests `internal/intel` |
| 006 | Packaging et automatisation de build | Terminée (voir réserves) | `docs/BUILD.md`, `.github/workflows/build.yml` |
| 007 | QA et durcissement sécurité | Terminée | `docs/SECURITY.md`, tests de sécurité |

## Mission 003 — très grandes cartes

- `IncrementalTreemapLayoutStrategy` : mise à jour valide et stable du treemap.
  Les dossiers inchangés conservent leurs rectangles ; seuls les sous-arbres
  modifiés sont re-placés dans leur rectangle de contenu existant.
- Web Worker de layout dédié, messages versionnés, `LayoutRunner`, garde anti-
  obsolescence et annulation par terminaison/recréation du worker.
- Intégration asynchrone dans `MapEngine` avec `layoutSource`/`layoutMode` et un
  état de layout affiché dans l'interface.
- Rendu différentiel : les chunks de fichiers sont mis en cache et seuls les
  chunks affectés sont reconstruits ; la géométrie des dossiers reste légère.
- Générateur de démonstration porté à 500 000 fichiers, sélecteur `?demo=N`.

Mesures (dataset synthétique) :

| Fichiers | Génération | Layout (worker) | Index | Ajout incrémental | Tas |
| --- | --- | --- | --- | --- | --- |
| 100k | 192 ms | 127 ms | 8,4 ms | 26,9 ms | 128 Mo |
| 250k | 638 ms | 416 ms | 15,0 ms | 124,7 ms | 229 Mo |
| 500k | 1711 ms | 645 ms | 21,2 ms | 320,5 ms | 707 Mo |

Navigateur (Chromium, pan à zoom intermédiaire, budget 60 Hz) :

| Fichiers | Prêt | Layout worker | Construction chunks | p95 frame | Frames >20 ms | Tas |
| --- | --- | --- | --- | --- | --- | --- |
| 100k | 1,886 s | 180 ms | 116 ms | 16,8 ms | 0 | 112 Mo |
| 500k | 7,409 s | 1014 ms | 697 ms | 16,8 ms | 0 | 410 Mo |

Limite assumée : à 500k, la carte s'ouvre au zoom minimal (0,008) ; il faut
zoomer avant de distinguer les tuiles individuelles.

## Mission 004 — recherche de contenu

- Index FTS5 dans une base séparée (`<données>/codemap-index.db`) : les écritures
  d'index ne bloquent jamais les préférences ni `/api/health`.
- Indexation asynchrone bornée : plafond par fichier, budget total d'octets,
  contrôle incrémental taille + mtime nanoseconde, transactions par lots,
  élagage des fichiers supprimés/exclus.
- Recherche par tokens, phrase ou expression régulière, filtres extension,
  langage et dossier, extraits avec marqueurs `[[…]]`, numéros de ligne 1-based.
- API : `GET /api/v1/search/content` (aussi `?scope=content`),
  `GET /api/v1/index/status`, `POST /api/v1/index/rebuild`.
- Interface : sélecteur de portée (noms/contenu), bascule regex, extraits,
  badge de ligne, progression d'index, navigation vers la ligne CodeMirror.

## Mission 005 — intelligence de code

- Extraction Go exacte via `go/parser` + `go/ast` (fonctions, méthodes,
  structures, interfaces, types, constantes, variables, imports), marquée
  `method: "go-ast"` avec une confiance ≥ 0,95.
- Fournisseurs lexicaux pour TypeScript/JavaScript, Python, PHP, C#, Java, Rust,
  C, C++, SQL et PowerShell. Chaque résultat lexical porte `method` et une
  confiance plus basse : l'interface n'implique jamais une résolution de types.
- Stockage persistant des symboles/imports dans la base d'index, par projet et
  par fichier, invalidé par hash de contenu + version d'analyseur.
- Résolution des imports (chemins relatifs, extensions, `/index.*`, modules
  Python, répertoires de paquets Go) qui expose `resolved`, `external` et une
  `reason` au lieu d'inventer une arête.
- API : `/api/v1/files/{id}/symbols`, `/api/v1/symbols`,
  `/api/v1/files/{id}/dependencies`, `/api/v1/graph/dependencies`.
- Interface : panneau d'intelligence (symboles, dépendances, mini-graphe) ;
  un clic sur un symbole révèle sa ligne.

Non-objectifs explicites : pas d'inférence de types, pas de graphe d'appels,
pas d'expansion de macros, pas de références sémantiques inter-fichiers. En
C/C++, les conditionnelles du préprocesseur rendent même le résultat syntaxique
approximatif.

## Mission 006 — packaging

Livré : `scripts/build.ps1`, `scripts/build.sh`, archives portables, UI embarquée,
CI GitHub Actions (Windows/Linux/macOS, amd64/arm64), `docs/BUILD.md`.

Réserve : les installeurs natifs (MSI/NSIS, AppImage, deb/rpm signés) sont
documentés comme recettes mais ne sont ni produits ni publiés depuis cet
environnement Windows. L'artefact supporté est l'archive portable.

## Mission 007 — QA et sécurité

Livré : tests de traversée de chemin et d'évasion par symlink, vérifications de
lecture seule, bornes de longueur de requête et de regex, échappement des
requêtes FTS, rendu des extraits en texte brut, isolation de l'index, exécution
des tests avec `-race`, et `docs/SECURITY.md` décrivant le modèle de menace.

## Mission 008 — code dans la carte

- Couche DOM au-dessus de PixiJS, alimentée par une frame callback synchrone
  (`MapEngine.onFrame`) : chaque surface suit exactement la caméra (écart
  mesuré ≤ 0,25 px).
- LOD par taille écran : noms seuls, snippets, lignes numérotées, puis surface
  de lecture CodeMirror pour le fichier sélectionné ou activé au double-clic.
- Virtualisation stricte : pool de 36 surfaces, une seule instance CodeMirror,
  caches LRU (240 prévisualisations, 200 surlignages), budget de 3 nouveaux
  contenus par frame, 48 lignes d'aperçu.
- Coloration par les parseurs Lezer de CodeMirror (classes stables, HTML échappé),
  langages existants conservés.
- `POST /api/v1/files/content` fournit les premières lignes de plusieurs fichiers
  avec des budgets stricts ; la lecture complète se fait par blocs.
- Démonstration : générateur déterministe de code synthétique par langage.
- Panneau latéral : uniquement métadonnées, symboles et dépendances ; les
  composants de visionneuse ont été supprimés.
- Validation navigateur : 100/1 000/20 000 lignes, binaire, lignes longues,
  redimensionnement, panneau, zooms rapides, 100k et 500k expérimental avec
  p95 16,7 ms et captures dans `docs/img/mission8-*.png`.

## Mission 009 — qualité, mémoire et validation

- Audit multi-agents : mémoire/Pixi, UX, canvas/navigation, lecteur inline,
  backend/sécurité, QA.
- Mémoire : purge des clés de textures Pixi, reset du cache de layout au
  changement de projet, libération du document CodeMirror à la fermeture,
  caches de prévisualisation bornés en octets (32 Mio), `failedAt` plafonné,
  indexeur à métadonnées légères, suppression des documents obsolètes.
- Mesures : 100k stable à ~126 Mo après 45 s de navigation continue ;
  DOM 791 nœuds (18 surfaces) au lieu de 1 295 ; 500k expérimental 458–496 Mo.
- UX : fil d'Ariane + historique immédiat (Alt+←/→), bouton Lire, panneau
  diagnostics replié, contrastes augmentés, labels contourés, langage visible
  sur les surfaces, densité de code réduite à 18 surfaces.
- Lecteur : thème sombre partagé, recherche dans le fichier, agrandissement,
  fermeture sans perte de sélection, survie au pan/zoom, plafond 4 Mio.
- Sécurité : Host/Origin refusés hors loopback, CSP/nosniff/COOP/CORP, délais
  serveur, `os.OpenRoot` contre les jonctions/symlinks, regex invalide en 400,
  focus/dépenses validés, notices de licences incluses dans les archives.
- Validation : projets réels (codemap, athena, had-hermes, mobile), captures
  `mission9-*`, tests 64 frontend + backend, `go vet`, soak et scénarios de
  fermeture/redimensionnement documentés.
- Mission 010 préparée : `docs/GIT_INTEGRATION_DESIGN.md`.