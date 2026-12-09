# CodeMap

**CodeMap** cartographie un dossier réel de votre ordinateur comme une carte navigable : dossiers, fichiers, contenu et recherche, sans quitter le local. L'application est strictement en lecture seule.

Missions 003 à 009.1 terminées : cartes de 100 000+ fichiers, recherche plein
texte locale (FTS5), intelligence syntaxique et **code affiché directement dans
les rectangles de la carte**, avec une surface de lecture CodeMirror intégrée.

![CodeMap avec un vrai fichier sélectionné](docs/img/mission2-file.png)

![Code affiché directement dans la carte](docs/img/mission8-mid.png)

## Fonctionnalités disponibles

- **Scanner réel** : exploration récursive, métadonnées, identifiants stables, progression par pages.
- **Sécurité du système de fichiers** : racine canonique, rejet des traversées et liens symboliques, validation à chaque lecture, aucune API de chemin absolu.
- **Exclusions** : dossiers par défaut (node_modules, .git, dist…), motifs personnalisés persistés.
- **Contenu réel** : lecture UTF-8 dans CodeMirror 6, numéros de ligne, coloration syntaxique, sélection, recherche dans le fichier.
- **Binaires** : détection par extension, NUL, UTF-16 ou UTF-8 invalide ; jamais interprétés comme du texte.
- **Typographie du code** : police locale ou personnalisée, taille, interligne et ligatures configurables avec aperçu. S'applique aux fenêtres de lecture, aux diffs et aux aperçus.
- **Fichiers volumineux** : lecture par blocs de 256 Kio, aperçu plafonné à 4 Mio avec bouton **Charger la suite**.
- **Recherche** : par nom et chemin, ou dans le contenu indexé (tokens, phrase, regex), extraits et navigation à la ligne.
- **Intelligence de code** : symboles et imports par fichier, recherche de symboles, mini-graphe de dépendances ; AST Go exact, analyse lexicale déclarée pour les autres langages. **Expérimental.**
- **Relations** : mode superposé à la carte pour voir inclusions, imports, using, implémentations source/en-tête et dépendances entre fichiers ou modules, avec voisinage direct/indirect, certitude et filtres. **Expérimental.**
- **Git Intelligence** : branche/HEAD, ahead/behind, fichiers modifiés/ajoutés/supprimés/non suivis, commits récents et diff index/travail dans le panneau. La carte peut être colorée par état Git.
- **Couleurs et légende** : modes langage, taille, âge et Git, légende interactive (`L`).
- **Notes et favoris** : épingler un fichier/dossier, notes locales par élément et fichiers récents dans la palette `⌘K`.
- **AI Explain (expérimental)** : explication locale d'un fichier en français (résumé, fonctionnement, responsabilités, dépendances, architecture, points importants) avec Qwen3.5-2B Q5_K_M. Le moteur llama.cpp est **fourni avec CodeMap** (runtime embarqué par plateforme/backend), détecte le matériel, sélectionne CPU/CUDA/Vulkan/Metal, gère plusieurs GGUF locaux et affiche latence, tokens/s, RAM/VRAM. Le modèle se télécharge à la demande avec SHA-256 ; cache invalidé au moindre changement ; faits statiques séparés de l'interprétation. Aucun envoi de code.
- **AI Live Observatory (v1)** : démarrer une session Live, déclarer manuellement un ou plusieurs agents (OpenCode, Claude, Codex…), suivre les fichiers modifiés, les impulsions de la carte, la timeline horodatée, les diffs ajout/suppression, la pause et le replay. Aucune détection automatique, aucune télémétrie, aucune modification du projet. **Expérimental.**
- **Très grandes cartes** : 100 000 à 500 000 fichiers, layout incrémental stable, calcul en Web Worker, rendu différentiel.
- **Code dans la carte** : snippets colorés par langage dès que la tuile est lisible, numéros de ligne au zoom, et **micro-aperçus** (1 à 4 lignes à 5–6 px) sur les tuiles trop petites pour un snippet normal. Fenêtres de lecture indépendantes (4 visibles, 8 ouvertes) avec défilement, recherche dans le fichier, redimensionnement par les quatre coins, déplacement par l'en-tête, minimisation dans un dock, restauration, disposition côte à côte, **comparaison ligne à ligne** (MergeView, ajouts/suppressions surlignés), persistance de session, taille mémorisée, bouton « Ajuster à la tuile », double-clic de l'en-tête pour réinitialiser, voile arrière réglable et agrandissement. Un double-clic ouvre la lecture ; fermer la carte conserve la sélection.
- **Focus au zoom** : lorsqu'un fichier devient lisible à l'écran (≈ 420 × 300 px), il est sélectionné et une fenêtre de lecture éphémère s'ouvre après un court maintien ; elle se scrolle immédiatement et se referme en dézoomant. Les fenêtres ouvertes manuellement sont conservées.
- **Navigation** : fil d'Ariane cliquable, historique précédent/suivant (Alt+←/→ ou ⌘[ / ⌘]), déplacement clavier (flèches ou WASD/ZQSD, Maj pour accélérer), zoom clavier (+/− ou Page↑/↓), accueil, restauration de caméra par projet.
- **macOS et trackpad** : deux doigts déplacent la carte, le pincement zoome ; comportement réglable, gestes Safari pris en charge. Mini-carte utilisable au clavier.
- **Raccourcis et découverte** : ⌘F recherche, ⌘G résultat suivant, ⌘K palette de commandes avec favoris et fichiers récents, `?` affiche l'aide des raccourcis, Entrée lit le fichier sélectionné. Les fichiers et dossiers peuvent être épinglés depuis le panneau.
- **Application installable** : manifeste PWA et service worker ; ajout au Dock macOS depuis Safari ou Chrome.
- **Confort** : **Configuration** avec profils Tout activer / Mode épuré et 14 interrupteurs (Git, intelligence, dock, favoris, notes, légende, mini-carte, HUD, diagnostics, métadonnées…), thème **Sombre / Clair / Système** (persisté), panneau de diagnostics replié, dépendances résolues cliquables, chemin copiable, « Révéler dans le Finder », compteurs de symboles/imports plafonnés, vitesses de zoom et de déplacement réglables (25–400 %), persistées, réinitialisables. Le **HUD de zoom** et la **mini-carte** se masquent avec les boutons dédiés ou `H` / `M`, et leur visibilité est persistée.
- **Temps réel** : fsnotify ; une modification de fichier met à jour les métadonnées sans reconstruire la carte, une création/suppression déclenche une réconciliation ciblée et un rafraîchissement de l'arbre.
- **Persistance SQLite** : dernier projet, projets récents, exclusions, caméra, zoom, panneau.
- **Distribution unique** : frontend compilé embarqué dans le binaire Go via embed.FS ; un seul exécutable local, loopback uniquement.

La démonstration reste disponible via **Démo 10 000** ; le paramètre
`?demo=500000` charge une carte de stress.

## Télécharger et installer

Les versions distribuables sont publiées dans les **GitHub Releases** :

- **Windows AMD64** : `codemap-windows-amd64.zip` ;
- **Linux AMD64** : `codemap-linux-amd64.tar.gz` ;
- `SHA256SUMS` pour vérifier les archives.

Télécharger la dernière version depuis
[Releases](https://github.com/agonn78/codemap/releases), vérifier l'empreinte,
puis suivre [docs/INSTALLATION.md](docs/INSTALLATION.md). Les archives incluent
le runtime **llama.cpp** (`runtime/cpu`, `runtime/vulkan`, `runtime/cuda`) et
sont donc volumineuses ; le modèle Qwen se télécharge ensuite depuis l'interface.
Les binaires sont portables, non signés et sans mise à jour automatique. Windows
peut nécessiter le **Microsoft Visual C++ Redistributable** pour le runtime
llama.cpp. Linux ARM64 et macOS sont compilés par la CI mais ne sont pas publiés
(pas de validation native macOS ni de notarisation).

## Démarrer depuis les sources

Prérequis : **Node.js 22.12+**, **npm 10+**, **Go 1.27+**. Pour la publication,
voir [docs/RELEASE.md](docs/RELEASE.md).

### Exécutable unique (recommandé)

Le build frontend écrit directement dans le dossier embarqué du backend.

~~~bash
cd frontend
npm ci
npm run build

cd ../backend
go build -o codemap.exe ./cmd/codemap
./codemap.exe
~~~

Sous Linux :

~~~bash
go build -o codemap ./cmd/codemap
./codemap
~~~

Le binaire écoute uniquement sur **127.0.0.1:8080**, sert l'interface embarquée et ouvre le navigateur (--open=false pour désactiver).

Options principales :

~~~bash
./codemap.exe --root "C:\chemin\vers\un\projet"
./codemap.exe --open=false --addr 127.0.0.1:8080
./codemap.exe --resume=false
./codemap.exe --max-content-bytes 262144
~~~

Si aucun dossier n'est fourni via --root, CodeMap reprend le dernier projet enregistré. Le bouton **Projet** permet ensuite de choisir un dossier via le sélecteur natif ou de reprendre un projet récent.

### Mode développement

~~~bash
# Terminal 1
cd backend
go run ./cmd/codemap --open=false

# Terminal 2
cd frontend
npm ci
npm run dev
~~~

Ouvrir <http://localhost:5173>. Vite proxifie **/api** et **/ws** vers le backend local. Le mode démo fonctionne même sans backend.

### Installer comme application (PWA)

Une fois le backend lancé, ouvrir <http://127.0.0.1:8080>, puis :

- **Safari** : Partager → **Ajouter au Dock** ;
- **Chrome** : icône d'installation dans la barre d'adresse.

L'application s'ouvre alors dans une fenêtre autonome, avec son icône. Le service
worker met en cache l'interface ; le backend local reste nécessaire pour scanner
un dossier.

### Sélecteur de dossier natif

- **Windows** : boîte de dialogue PowerShell/WinForms.
- **Linux** : Zenity, puis KDialog.
- **macOS** : dialogue natif AppleScript (`choose folder`) via `osascript`.
- Si aucun sélecteur graphique n'est disponible, lancer avec --root ou rouvrir un projet récent.

L'API n'accepte jamais un chemin absolu envoyé par le navigateur : elle remet un jeton à usage unique après sélection native, et n'ouvre que ce jeton ou un identifiant de projet déjà approuvé.


## Lecture et sécurité

Le détail complet est dans [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) et [docs/API.md](docs/API.md).

- Racine canonisée avec filepath.EvalSymlinks et vérifiée comme dossier.
- Aucun lien symbolique suivi pendant le scan.
- Chaque lecture valide le chemin, rejette les liens, ouvre via `os.OpenRoot` (handle) et compare le fichier ouvert au fichier inspecté. L'API locale refuse un `Host` ou une `Origin` non loopback et applique une CSP.
- L'API expose uniquement des identifiants stables ; aucun endpoint n'accepte un chemin fourni par le client.
- Le scan est strictement en lecture seule.
- Les fichiers binaires ne sont jamais décodés.
- Les erreurs de permission sont signalées et n'interrompent pas le reste du scan.

## Exclusions par défaut

Dossiers : .git, node_modules, vendor, dist, build, .next, .nuxt, coverage, __pycache__, .venv, bin, obj.

Fichiers temporaires : *.tmp, *.temp, *.swp, *.swo, *~, .DS_Store, Thumbs.db, desktop.ini, ~$*, .~lock.*.

Les motifs personnalisés s'ajoutent aux règles par défaut, un par ligne, depuis le dialogue **Projet**. Ils sont enregistrés en SQLite et réappliqués au redémarrage.

## API locale

| Méthode | Route | Rôle |
| --- | --- | --- |
| GET | /api/health | état, version, commit, date de compilation, projet actif |
| GET | /api/v1/projects | projets récents + projet actif |
| POST | /api/v1/projects/pick | sélecteur natif, retourne un jeton |
| POST | /api/v1/projects/open | ouverture par jeton ou identifiant |
| GET | /api/v1/tree | arbre paginé |
| GET | /api/v1/files/{id} | métadonnées d'un fichier |
| GET | /api/v1/files/{id}/content | contenu, encodage, binaires, troncature |
| POST | /api/v1/files/{id}/reveal | révéler le fichier dans le Finder / l'Explorateur |
| GET | /api/v1/git/status | branche, HEAD, ahead/behind et fichiers modifiés |
| GET | /api/v1/git/file?path= | diff index/travail borné d'un fichier |
| GET | /api/v1/git/commits?limit= | commits récents |
| GET | /api/v1/search | recherche nom/chemin + extension |
| POST | /api/v1/refresh | réconciliation complète |
| PUT | /api/v1/projects/{id}/exclusions | exclusions personnalisées |
| GET/PUT | /api/preferences | préférences UI/caméra |
| WS | /ws | événements projet et fichiers |

Les réponses sont documentées dans [docs/API.md](docs/API.md).

## Tests

~~~bash
cd frontend
npm ci
npm run typecheck
npm test
npm run build          # interface embarquée, requise par le test Go internal/webui

cd ../backend
go vet ./...
go test ./...
~~~

La suite couvre le scan, les exclusions, les identifiants stables, les traversées, les liens symboliques, les fichiers supprimés/modifiés/binaires/volumineux, le contenu progressif, la recherche, le watcher fsnotify, la persistance SQLite, l'API v1, les jetons et l'interface embarquée.

Tests bout en bout Playwright (Chromium + WebKit), audit axe et captures de
régression visuelle :

~~~bash
cd frontend
npx playwright install chromium webkit
npm run test:e2e            # toute la suite
npm run test:e2e:chromium   # Chromium seul, plus rapide
~~~

Les serveurs de test utilisent les ports 8091/8092 et un répertoire de données
temporaire ; le port 8080 reste réservé au développement. Détails, limites
WebKit/Safari, CI optionnelle et vérifications VoiceOver :
[docs/TESTING.md](docs/TESTING.md).

## Performances

Mesures locales (Intel Core Ultra 5 125U, 31,5 Go, Windows 11, Chrome 158) :

- démonstration 10 000 fichiers : placement ~25–60 ms, navigation ~95 images/s, p95 frame 16,7 ms ;
- projet réel **codemap** (114 fichiers, 35 dossiers) : scan ~5–9 ms, ouverture instantanée ;
- grand dossier réel (**37 992 fichiers**, 4 066 dossiers, 2,2 Go) : scan **~715 ms**, page de 2 000 nœuds ~488 ms, recherche ~30 ms ;
- contenu : blocs de 256 Kio, plafond de 4 Mio côté interface (512 Kio maximum par requête API), CodeMirror chargé à la demande.
- **Safari** : rendu WebGL sans MSAA, résolution plafonnée à 1,5×, `backdrop-filter` désactivé sur les panneaux, ticker arrêté après 1,2 s d'inactivité et snapshots React limités. À valider sur Safari physique.
- **Rendu instancié** : le rendu par défaut utilise un shader WebGL et des buffers d'instances par chunk ; environ −30 % de heap à 500k. `?renderer=graphics` force l'ancien rendu Graphics (fallback WebGPU/canvas). Détails : [docs/PERFORMANCE.md](docs/PERFORMANCE.md).

Diagnostics de fluidité : ouvrir `http://127.0.0.1:8080/?perf=1` pour afficher
p99, frames manquées, long tasks et coût par phase pendant un pan réel.

Détails, limites et méthodologie : [docs/PERFORMANCE.md](docs/PERFORMANCE.md).

## Limites connues

- **500 000 fichiers** reste expérimental ; les mesures de mémoire après la
  réduction finale des surfaces ne sont pas rejouées.
- **macOS** : le sélecteur natif s'appuie sur `osascript` et nécessite une
  session graphique ; sinon, utiliser `--root` ou un projet récent. Aucun
  binaire macOS n'est publié (non notarié).
- **Linux ARM64, macOS ARM64/AMD64** : compilés en CI mais non exécutés sur un
  runner natif, donc non publiés.
- Binaires **non signés** : SmartScreen peut demander une confirmation ; pas de
  mise à jour automatique.
- **Pas d'authentification** : serveur loopback, mono-utilisateur ; ne pas
  l'exposer sur le réseau. Le serveur IA local utilise une clé API aléatoire et
  CORS localhost, mais reste un processus local.
- **AI Explain** : le backend CPU Linux a été validé ; CUDA, Vulkan, Metal,
  Windows et macOS ne sont pas déclarés validés sans matériel réel. Windows
  dépend du runtime MSVC, macOS n'est pas signé/notarisé. Le modèle pèse 1,34 Gio
  et le runtime CUDA plusieurs centaines de Mio.
- L'index FTS local peut contenir des extraits de fichiers sensibles ; il est
  reconstructible et ne quitte jamais la machine.
- Coloration Terraform générique ; liens durs indistinguables d'un fichier
  ordinaire ; liens symboliques refusés.
- Le sélecteur Linux dépend de Zenity/KDialog.
- Le tri local de la démonstration dépend de la locale, pas le layout.

## Documentation

- [Installation](docs/INSTALLATION.md)
- [Publication et releases](docs/RELEASE.md)
- [Build](docs/BUILD.md)
- [Architecture](docs/ARCHITECTURE.md)
- [API](docs/API.md)
- [Sécurité](docs/SECURITY.md)
- [Roadmap](docs/ROADMAP.md)
- [Performances](docs/PERFORMANCE.md)
- [Tests E2E, axe et accessibilité](docs/TESTING.md)
- [Licences tierces](docs/THIRD_PARTY_NOTICES.md)

## Licence

[MIT](LICENSE) — CodeMap contributors, 2026.
