# Roadmap

## Mission 001 — moteur de cartographie (terminée)

- [x] Canvas PixiJS infini, caméra indépendante, pan, zoom curseur, redimensionnement.
- [x] Double-clic de cadrage, recentrage, animations.
- [x] Placement treemap déterministe, dossiers/fichiers, LOD à trois niveaux.
- [x] Culling spatial, chunks graphiques, pools de labels, mini-carte.
- [x] Générateur 10 000 fichiers, tests et documentation.

## Mission 002 — scanner réel et lecture (terminée)

- [x] Scanner Go récursif, lecture seule, limites et erreurs de permission.
- [x] Identifiants stables par projet et chemin.
- [x] Statistiques de dossiers, types et langages.
- [x] Exclusions par défaut et personnalisées persistées.
- [x] Sécurité des chemins, symlinks, traversées et remplacements de fichiers.
- [x] API v1 typée : projets, arbre paginé, fichiers, contenu, recherche, refresh.
- [x] Sélecteur natif Windows/Linux/macOS + jetons à usage unique, pas de chemin navigateur.
- [x] Contenu UTF-8 dans CodeMirror 6, numéros de ligne, recherche, binaires, gros fichiers par blocs.
- [x] Recherche nom/chemin avec filtre d'extension et cadrage caméra.
- [x] fsnotify groupé, mise à jour de métadonnées sans rechargement, réconciliation.
- [x] Persistance SQLite des projets, exclusions, caméra et panneau.
- [x] Frontend embarqué dans le binaire Go via embed.FS, serveur loopback.
- [x] Tests scan/sécurité/contenu/recherche/watcher/API/persistance/embed.

## Mission 003 — layout incrémental et très grandes cartes (terminée)

- Cache de layout par sous-arbre, conservation des rectangles inchangés.
- Calcul du layout en Web Worker, hors thread principal.
- Adaptation du rendu aux projets de 100 000+ fichiers (instancing, compression de géométrie, budgets).
- Mise à jour incrémentale de la scène PixiJS après création/suppression, sans refetch complet de l'arbre.
- APIs d'arbre différentiel ou streamé.
- Mesures navigateur automatisées (CDP), budgets CPU/GPU et tests de régression.
- Optimisation du scan et de la sérialisation pour les arborescences de plus de 100 000 nœuds.

## Mission 004 — recherche de contenu (terminée)

- [x] Index FTS5 local, base dédiée, indexation asynchrone et incrémentale.
- [x] Recherche tokens/phrase/regex, filtres, extraits, navigation à la ligne.
- [x] Statut d'index, reconstruction, progression dans l'interface.

## Mission 005 — intelligence de code (terminée, v1)

- [x] AST Go exact ; fournisseurs lexicaux pour TS/JS, Python, PHP, C#, Java, Rust, C/C++, SQL, PowerShell.
- [x] Stockage persistant des symboles/imports, invalidation par hash et version.
- [x] Résolution best-effort des imports avec états résolu/externe/non résolu.
- [x] API symboles/dépendances/graphe borné et panneau d'intelligence.

## Mission 006 — packaging et CI (terminée)

- [x] Scripts de build Windows/Linux, UI embarquée, archives portables.
- [x] CI GitHub Actions multi-OS et multi-architectures.
- [ ] Installeurs natifs signés (recettes documentées, non produits ici).

## Mission 007 — QA et sécurité (terminée)

- [x] Tests de sécurité (traversée, symlink, lecture seule, bornes de requête).
- [x] Tests backend avec `-race`, régression complète frontend/backend.
- [x] Documentation du modèle de menace et des risques résiduels.

## Mission 008 — code dans la carte (terminée)

- [x] Surfaces de code DOM synchronisées avec la caméra PixiJS.
- [x] LOD progressif : noms, snippets, numéros de ligne, lecture CodeMirror.
- [x] Virtualisation : 36 surfaces, un seul éditeur, caches LRU, budget de rendu.
- [x] Coloration syntaxique par les parseurs Lezer de CodeMirror.
- [x] Endpoint batch de contenu et générateur de contenu de démonstration.
- [x] Panneau latéral limité aux métadonnées, symboles et dépendances.
- [x] Validation navigateur 100/1 000/20 000 lignes, binaire, lignes longues,
      redimensionnement, 100k et 500k expérimental, captures et mesures.

## Mission 009.1 — rétablissement de la CI (terminée)

- [x] Logs GitHub Actions analysés sur trois runs.
- [x] Interface compilée avant les tests Go (503), chemins Windows rejetés sur tout OS, résolution de racine tolérante aux symlinks légitimes.
- [x] Archivage corrigé (`dist/dist`), `dist/` créé, refs de PR assainies, `go vet` ajouté, checkouts sans credentials persistés.
- [x] Rapport : `docs/MISSION_009_1_CI.md`.

## Mission 010 — Git Intelligence (v1 implémentée)

- [x] Design documenté : `docs/GIT_INTEGRATION_DESIGN.md`.
- [x] Détection du dépôt, statut porcelain v2, diff borné, commits récents.
- [x] Routes `/api/v1/git/*`, panneau latéral et mode de couleur Git.
- [x] Comparaison de deux fichiers (diff MergeView, ajouts/suppressions).
- [ ] Blame et historique par ligne.

## Mission 011 — Release engineering (terminée)

- [x] Workflows séparés CI / Release, builds natifs Windows/Linux et smoke tests.
- [x] Archives portables, métadonnées version/commit/date, `SHA256SUMS`.
- [x] Release GitHub en brouillon puis publication, notes générées, dry-run manuel.
- [x] Documentation `docs/RELEASE.md`, `docs/INSTALLATION.md`, `README.md`.
- [x] Tags `v0.1.0`, `v0.1.1` et `v0.1.2` publiés avec archives et notes.

## Mission 012 — performances, mémoire et grandes cartes

- [x] Tests de performance navigateur : démarrage, pan, mémoire, 10k/100k/500k.
- [x] Grille spatiale de labels et cache des labels/écran.
- [x] Repeinte différée des chunks hors écran (thème et modes de couleur).
- [x] Index spatial des dossiers pour le culling.
- [x] Suspension des fenêtres CodeMirror minimisées (4 éditeurs vivants max).
- [x] Interrogation Git arrêtée quand le panneau et le mode Git sont inactifs.
- [x] Chargement de l'arbre par pool de 4 pages et préchargement CodeOverlay en idle.
- [x] Micro-optimisations d'allocation (labels, méta-labels, dessin écran).
- [x] Rendu instancié WebGL par défaut (`?renderer=graphics` en fallback), −30 % de heap à 500k.
- [ ] Chemin WebGPU natif et validation visuelle dédiée du rendu instancié.
- [x] Documentation et budgets `docs/PERFORMANCE.md`.

## Mission 013 — AI Live Observatory (v1)

- [x] Session Live manuelle, agents déclarés et identités colorées.
- [x] Capture des modifications, timeline horodatée, pause et replay.
- [x] Impulsions de la carte et diff ligne à ligne (Git initial puis incrémental).
- [x] Détection des créations/suppressions via rafraîchissement structurel.
- [ ] Détection automatique des agents, hooks optionnels et persistance des sessions.
- [ ] Replay complet de l'état historique de la carte et polissage visuel.

## Mission 014 — Relations (v1, expérimentale)

- [x] Résolution des includes C/C++ locaux et chevrons, extensions source/en-tête.
- [x] Appariement heuristique source ↔ en-tête, marqué approximatif.
- [x] Modèle d'arêtes avec nature, certitude, comptage et raison.
- [x] Cache backend par projet/révision/génération d'index.
- [x] API overview agrégée fichiers/dossiers et voisinage profondeur 2.
- [x] Couche Canvas 2D superposée, flèches courbes, certitude et animation.
- [x] Panneau Relations, filtres, dépendances entrantes/sortantes/indirectes.
- [x] Bouton Relations, raccourci R, libellé **Expérimental**.
- [ ] Détection lexicale des appels de fonction et précision inter-modules.
- [ ] Export du graphe et regroupement dynamique selon le zoom.

## Mission 015 — AI Explain (v1, expérimentale)

- [x] Panneau AI Explain, action depuis un fichier, libellé expérimental.
- [x] Modèle Qwen3.5-2B Q5_K_M téléchargé à la demande, SHA-256 vérifié.
- [x] Intégration locale `llama-server` (llama.cpp), démarrage à la demande,
  déchargement après inactivité.
- [x] Streaming SSE, prompt français structuré et faits statiques séparés.
- [x] Cache local invalidé par contenu, taille et date du fichier.
- [x] Réglages d'inférence et chemin du moteur dans le panneau.
- [ ] Téléchargement/installation automatique du binaire llama.cpp.
- [ ] Appels de fonction et contexte multi-fichiers plus riche.

## Mission 016 — typographie du code

- [x] Police locale ou personnalisée, taille, interligne et ligatures.
- [x] Aperçu direct dans la configuration.
- [x] Application aux fenêtres de lecture, diffs et aperçus de code.
- [x] Persistance et réinitialisation.

## Mission 009 — qualité produit, mémoire et validation réelle (terminée)

- [x] Audit multi-agents (mémoire, UX, canvas, lecteur, backend, QA).
- [x] Mémoire : purge des textures Pixi, reset du cache worker, libération CodeMirror, caches bornés en octets, indexeur allégé.
- [x] UX : fil d'Ariane, historique, bouton Lire, panneau dé-dashboardisé, contrastes et labels contourés, densité de code réduite.
- [x] Lecteur : thème sombre, recherche, agrandissement, survie au pan/zoom, plafond 4 Mio.
- [x] Sécurité : Host/Origin, CSP, délais, os.OpenRoot, index obsolète supprimé, notices de licences.
- [x] Validation navigateur, soak 45 s, projets réels, captures et documentation.

## Exploration avancée (suite)

- Recherche dans le contenu, index local sans cloud.
- Graphe de dépendances (imports, modules, services), calques thématiques.
- Filtres par type, taille, date, profondeur ; favoris et annotations locales.
- Analyse AST progressive et optionnelle.
- Export de vue (PNG/SVG) et liens locaux.

## Distribution et finition

- Installeur Windows (MSI ou binaire signé) et paquets Linux.
- Vérification de mise à jour désactivable.
- Documentation utilisateur et guide de contribution.
- Accessibilité clavier complète de la recherche et des dialogues.

## Hors périmètre

Édition de code, authentification, multi-utilisateur, plugins, synchronisation cloud et services SaaS.
