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
- [x] Sélecteur natif Windows/Linux + jetons à usage unique, pas de chemin navigateur.
- [x] Contenu UTF-8 dans CodeMirror 6, numéros de ligne, recherche, binaires, gros fichiers par blocs.
- [x] Recherche nom/chemin avec filtre d'extension et cadrage caméra.
- [x] fsnotify groupé, mise à jour de métadonnées sans rechargement, réconciliation.
- [x] Persistance SQLite des projets, exclusions, caméra et panneau.
- [x] Frontend embarqué dans le binaire Go via embed.FS, serveur loopback.
- [x] Tests scan/sécurité/contenu/recherche/watcher/API/persistance/embed.

## Mission 003 — layout incrémental et très grandes cartes

- Cache de layout par sous-arbre, conservation des rectangles inchangés.
- Calcul du layout en Web Worker, hors thread principal.
- Adaptation du rendu aux projets de 100 000+ fichiers (instancing, compression de géométrie, budgets).
- Mise à jour incrémentale de la scène PixiJS après création/suppression, sans refetch complet de l'arbre.
- APIs d'arbre différentiel ou streamé.
- Mesures navigateur automatisées (CDP), budgets CPU/GPU et tests de régression.
- Optimisation du scan et de la sérialisation pour les arborescences de plus de 100 000 nœuds.

## Mission 004 — exploration avancée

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
