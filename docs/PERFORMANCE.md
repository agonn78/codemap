# Performances

## Objectif et périmètre

La mission 001 visait 10 000 fichiers fictifs et une navigation fluide. La mission 002 ajoute un scanner réel, le contenu, la recherche et le temps réel. Ce document décrit la méthodologie, les mesures des deux missions et les limites observées.

Les chiffres sont des mesures locales, pas des garanties multi-plateformes.

## Environnement

| Élément | Valeur |
| --- | --- |
| Machine | Intel Core Ultra 5 125U, 12 cœurs / 14 threads |
| GPU | Intel Graphics (intégré) |
| RAM | 31,5 Go |
| OS | Windows 11, build 10.0.26300 |
| Node.js | 26.13.0 |
| npm | 11.20 |
| Go | 1.27.3 |
| Chrome | 158.0.8127.108 |
| Affichage navigateur | 818 × 650 et 1440 × 900 selon les captures |
| Dataset | 10 000 fichiers, 440 dossiers, graine 20260117 |

## Méthodologie

### 1. Benchmark Node

**frontend/src/canvas/performance.test.ts** exécute, dans Vitest :

1. génération du dataset ;
2. placement treemap ;
3. construction de l'index spatial ;
4. 1 000 requêtes de culling sur une fenêtre de 15 % × 15 % de la carte.

Le test imprime les résultats et applique des seuils larges (5 s layout, 2 s index, 2 s requêtes) pour détecter les régressions majeures sans être dépendant de la machine.

Commande :

~~~bash
cd frontend
npx vitest run src/canvas/performance.test.ts
~~~

### 2. Mesure navigateur

Le build de production a été servi par vite preview, puis testé dans Chrome. La mesure de fluidité enregistre les intervalles requestAnimationFrame pendant 150 déplacements de caméra simulés (~2,8 s) à zoom 25 %, soit le profil intermédiaire le plus dense. Le panneau était masqué et 485–493 fichiers étaient visibles.

Commande indicative :

~~~bash
cd frontend
npm run build
npm run preview -- --host 127.0.0.1
# puis mesurer dans le navigateur
~~~

## Résultats

### Chaîne de calcul

| Étape | Résultat observé |
| --- | --- |
| Génération de 10 000 fichiers | 26,5 – 57,2 ms |
| Placement treemap | 22,0 – 60,2 ms |
| Construction index spatial | 1,9 – 6,4 ms |
| 1 000 requêtes de culling | 15,7 – 32,7 ms |
| Coût moyen d'une requête | ≈ 0,016 – 0,033 ms |
| Tuile moyenne | 14 072 unités² |
| Tuiles < 20 unités | 1 sur 10 000 |
| Bounds monde | 18 150 × 12 142 unités (ratio 1,49) |

Les valeurs varient avec la charge de la machine (navigateur, serveurs de développement, collecteur de traces). Le placement navigateur observé sur le build de production était de **21,9 ms**, pour une construction GPU de **13,0 ms**.

### Navigation

Mesure de pan à 25 % de zoom (profil mid), 10 000 fichiers :

| Métrique | Valeur |
| --- | --- |
| Durée | 2,81 s |
| Images | 268 |
| Images/s moyenne | **95,1** |
| Intervalle moyen | 10,52 ms |
| p95 | 16,7 ms |
| p99 | 16,8 ms |
| Maximum | 16,8 ms |
| Frames > 20 ms | **0 %** |
| Frames > 33 ms | **0 %** |
| Fichiers visibles | 485 – 493 |
| Chunks visibles | 9 / 99 |
| Heap JS (production) | 20,2 – 27,7 Mo |

La mesure en mode développement, plus lourde (React dev, source maps, instrumentation), donnait 100,3 images/s et les mêmes p95/max à 16,7/16,8 ms. Les deux profils restent sous 20 ms par frame.

### Chargement et bundle

| Élément | Valeur |
| --- | --- |
| DOMContentLoaded / load local | 162 ms (headless Chrome, preview local) |
| JS initial | ≈ 601 Ko minifié, 186,5 Ko gzip |
| FileViewer + langages (lazy) | ≈ 407 Ko, 149 Ko gzip |
| MetadataView (lazy) | ≈ 1,3 Ko, 0,7 Ko gzip |
| CSS | ≈ 24,8 Ko, 6,0 Ko gzip |
| Canvas | 818 × 650 dans le navigateur intégré |

Vite signale le chunk initial > 500 Ko (PixiJS inclus). Le découpage de CodeMirror est déjà effectué ; un découpage plus fin de PixiJS n'apporterait pas grand-chose à une application locale embarquée.

## Ce qui est optimisé

- **Géométrie immuable** : dossiers et fichiers ne sont construits qu'au chargement d'un dataset.
- **Chunks spatiaux** : 99 chunks pour la carte de démonstration ; seuls les chunks intersectant la vue sont rendus.
- **Index spatial** : grille de fichiers avec tableau de tampons pour éviter les doublons et les objets temporaires.
- **Culling uniquement sur changement** : la boucle ne refait le culling que si la caméra ou l'état change.
- **Labels en espace écran** : pools de textes Pixi, taille constante, aucune régénération de texture pendant le déplacement.
- **Collisions de labels** : priorité aux dossiers parents pour garder une lecture stable.
- **HUD throttlé** : React ne reçoit un snapshot que toutes les ~120 ms, pas à chaque frame.
- **LOD** : les 10 000 tuiles sont complètement masquées en vue d'ensemble, ce qui rend l'ouverture instantanée.
- **Mini-carte 2D** : pas de second renderer Pixi, dessin uniquement à la demande.

## Limites observées

1. **Placement synchrone** : 22–41 ms sur le thread principal pour 10 000 fichiers. Acceptable au chargement, insuffisant pour des mises à jour continues.
2. **Pas de layout incrémental** : ajouter un fichier remesure et repacke les ancêtres. La carte reste déterministe mais les rectangles de certains frères changent.
3. **Tuiles résiduelles minuscules** : 1 tuile sur 10 000 est sous 20 unités dans le dataset de démonstration. Elle reste représentée mais n'affiche pas de label.
4. **Mémoire GPU** : une géométrie par chunk et par dossier. À 100 000 fichiers, le nombre de quads et le coût de construction augmenteraient fortement.
5. **Labels** : les collisions masquent volontairement certains labels imbriqués. À très forte densité, une stratégie de priorité plus fine ou un rendu SDF serait nécessaire.
6. **Pas de test multi-GPU** : les mesures ont été réalisées sur un GPU intégré Intel avec Chrome. WebGPU/WebGL, SwiftShader et matériels discrets peuvent varier.
7. **Pas de test 100 000** : l'objectif initial était 10 000. Le générateur accepte jusqu'à 50 000 entrées, mais le rendu n'a pas été validé à cette échelle.
8. **Backend embarqué** : le frontend compilé est désormais inclus dans le binaire Go (mission 002).

## Optimisations envisagées

- Layout par sous-arbre dans un Web Worker et cache incrémental.
- Instancing GPU (quads) ou géométrie compressée pour les fichiers.
- Budget de labels par niveau et occlusion par zone.
- Rendu des fichiers par lots statiques de plus grande taille si le GPU le permet.
- Mesures automatisées via Chrome DevTools Protocol et seuils CI.
- Profilage mémoire du dataset, des chaînes de noms et des textures de labels.

## Reproduire

~~~bash
# Tests + benchmark Node
cd frontend
npm test

# Build et preview
npm run build
npm run preview -- --host 127.0.0.1

# Tests backend
cd ../backend
go test ./...
~~~

Les captures de ce dépôt ont été réalisées avec le dataset de démonstration par défaut, sans accélération matérielle forcée dans le navigateur intégré.


## Mission 002 — projets réels

### Environnement et jeux de données

| Jeu | Contenu | Usage |
| --- | --- | --- |
| Démonstration | 10 000 fichiers, 440 dossiers, 5 niveaux | moteur, LOD, layout, navigation |
| Dépôt codemap | 114 fichiers, 35 dossiers, ~26 Mo | tests UI, contenu réel, recherche |
| Grand dossier | 37 992 fichiers, 4 066 dossiers, 2,2 Go, profondeur 15 | scanner, pagination, recherche backend |

Le grand dossier est un répertoire de travail local réel. Les exclusions par défaut (node_modules, dist, build, bin, obj, .git, etc.) sont actives.

### Scan et API

| Mesure | Résultat |
| --- | --- |
| Scan du dépôt codemap | 4,9 – 8,7 ms (≈ 114 fichiers) |
| Scan du grand dossier | **714,8 ms** (37 992 fichiers, 4 066 dossiers) |
| Page /tree 2 000 nœuds | ≈ 488 ms, ≈ 650 Ko JSON |
| Page /tree 5 000 nœuds | ≈ 1 339 ms, ≈ 1,7 Mo JSON |
| Recherche backend 40 résultats | ≈ 30 ms |
| Contenu | blocs de 512 Kio ; plafond UI 4 Mio |
| CodeMirror | chunk lazy ≈ 407 Ko minifié, 149 Ko gzip |

Le scan reste synchrone, mais il est rapide sur un volume de 38 000 fichiers. Le chargement de l'arbre est paginé ; le frontend affiche la progression. La sérialisation JSON des pages est le principal coût réseau.

### Interface réelle

- Projet codemap : ouverture, layout et sélection en quelques dizaines de millisecondes.
- Recherche « theme.ts » : résultat unique, ouverture du fichier frontend/src/canvas/renderer/theme.ts, 79 lignes, 1,7 Ko, UTF-8, coloration TypeScript.
- Fichier binaire overview.png : 47 Ko, réponse **binary: true**, aucun code affiché.
- Création de fichiers pendant le test : le watcher a déclenché une réconciliation, le compteur est passé de 113 à 114 fichiers avec revision 3, sans perdre la caméra.
- Caméra : sauvegarde des champs x, y, zoom dans SQLite et restauration au rechargement ; l'API de préférences contenait la clé **ui.camera.{projectId}**.
- Exclusions personnalisées : motif *.png accepté par le dialogue, appliqué, puis retiré ; le projet a été resscanné à chaque fois.

### Sécurité testée

- traversées ../, chemins absolus, séparateurs non normalisés et flux Windows refusés ;
- composant symlink refusé à la lecture ;
- fichier supprimé → 404 ;
- identifiant inconnu → 404 ;
- binaire NUL, UTF-16, UTF-8 invalide → aucun texte ;
- BOM UTF-8 supprimé ;
- lecture progressive sans perte d'octet aux frontières UTF-8 ;
- jetons de sélection à usage unique et expiration ;
- absence de champ path accepté par /projects/open ;
- écoute non loopback refusée.

### Limites mission 002

1. Le scan n'est pas streamé : l'ouverture peut attendre la fin du scan initial.
2. L'arbre de 38 000 nœuds nécessite une vingtaine de pages ; le chargement complet n'a pas été mesuré dans le moteur frontend.
3. Le layout reste recalculé après un changement structurel ; seule la caméra est préservée.
4. Une modification de fichier met à jour les métadonnées, mais le poids du fichier dans le treemap n'est pas recalculé avant une réconciliation structurelle.
5. Le contenu est limité à 4 Mio dans l'interface ; au-delà, CodeMap l'indique explicitement.
6. La coloration Terraform est générique (pas de mode dédié).
7. Les sélecteurs natifs dépendent de l'environnement : Zenity/KDialog sous Linux, `osascript` sous macOS.
8. La recherche est limitée aux noms et chemins.
9. Les hard links ne sont pas détectés comme sortant de la racine ; les symlinks le sont.


## Mission 003 — layout incrémental et très grandes cartes

### Dataset de stress

Le générateur accepte désormais `?demo=10000` jusqu'à `?demo=500000`. La suite
`frontend/src/canvas/stress.test.ts` (activée par `CODEMAP_STRESS=1`) mesure la
génération, le layout, l'index spatial, un ajout incrémental et le tas.

Commande :

~~~powershell
cd frontend
$env:CODEMAP_STRESS='1'; npx vitest run src/canvas/stress.test.ts
~~~

| Fichiers | Génération | Layout worker | Index | Ajout incrémental | Tas |
| --- | --- | --- | --- | --- | --- |
| 100 000 | 192,4 ms | 127,3 ms | 8,4 ms | 26,9 ms | 127,6 Mo |
| 250 000 | 637,8 ms | 415,5 ms | 15,0 ms | 124,7 ms | 228,6 Mo |
| 500 000 | 1711,3 ms | 644,8 ms | 21,2 ms | 320,5 ms | 707,2 Mo |

### Mesures navigateur (CDP)

| Fichiers | Prêt | Layout worker | Construction chunks | Pan p95 | Max | Frames >20 ms | Tas |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 100 000 | 1,886 s | 180 ms | 116 ms | 16,8 ms | 17,0 ms | 0 | 112,5 Mo |
| 500 000 | 7,409 s | 1013,8 ms | 697 ms | 16,8 ms | 17,2 ms | 0 | 409,7 Mo |

Captures : `docs/img/mission3-100k.png`, `docs/img/mission3-500k.png`.

### Interprétation

- Le layout est stable : les dossiers inchangés ne bougent pas lors d'un ajout.
- Le worker supprime les pics sur le thread principal ; le rendu différentiel
  évite de reconstruire tous les chunks.
- À 500k, le coût dominant est la génération du dataset et la mémoire du modèle,
  pas le pan à zoom intermédiaire. Le zoom initial est borné au minimum (0,008).

## Mission 004 — indexation du contenu

L'indexation s'exécute après l'ouverture du projet, sans bloquer le démarrage.
Les mesures ci-dessous proviennent des tests backend sur un petit dépôt et ne
prétendent pas représenter 100k fichiers indexés.

- Écriture par lots de 64 documents : une transaction par lot, ce qui évite un
  fsync par fichier.
- Contrôle incrémental `taille + mtime_ns` : un rafraîchissement sans changement
  ne relit aucun fichier.
- Budget mémoire : contenu plafonné à 1 Mio par fichier, budget total paramétrable.

Une mesure à grande échelle de l'indexation reste à produire séparément ; elle
dépend du disque et du nombre de fichiers texte du dépôt.


## Mission 008 — surfaces de code dans la carte

Méthode : Chrome (OpenCode Browser), fenêtre 829 × 636, pan simulé par
`requestAnimationFrame` (4 à 7 px par frame), mesures `performance.now()`,
compteurs du contrôleur (`window.__codemapOverlay.getStats()`).

### Avant / après (même dataset de 246 fichiers réels)

| Scénario | Surfaces | Frame p95 | Frames > 20 ms | Tick overlay p95 |
| --- | ---: | ---: | ---: | ---: |
| Vue éloignée, aucune surface | 0 | 16,7 ms | 0 / 120 | 0,1 ms |
| Zoom 0,5, snippets + code | 36 | 16,7 ms | 0 / 150 | 0,8 ms |
| Zoom 1,2, numéros de ligne | 12 | 16,7 ms | 0 / 180 | 0,5 ms |
| Zoom rapide (wheel) | 30 | 16,8 ms | 0 / 90 | — |

Le coût de l'overlay est donc absorbé dans le budget 60 Hz : la frame p95 reste
identique avec ou sans code visible. Le rendu statique coûte 0,8 ms p95 lorsque
les contenus sont en cache, et jusqu'à 4 ms p95 quand de nouveaux fichiers
entrent en scène.

### Démonstrations à grande échelle (contenu synthétique)

| Dataset | Surfaces | Frame p95 | Frames > 33 ms | Tick overlay p95 | Tas | Nœuds DOM |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 100 000 | 36 | 16,7 ms | 1 / 150 | 4,1 ms | ~292 Mo* | ~2 058 |
| 500 000 (expérimental) | 32 | 16,7 ms | 1 / 90 | 3,4 ms | ~449 Mo | ~990 |

* Après plusieurs rechargements de la démo ; la base 100k de la mission 003
était de 112,5 Mo. Le budget de 3 nouveaux contenus par frame évite les rafales
de tokenisation ; le reste est complété par des frames rAF successives.

### Lecture et défilement

- 100 lignes : rendu intégral immédiat.
- 1 000 lignes : 1 001 lignes CodeMirror, `scrollHeight` 17 084 px.
- 20 000 lignes (558 Kio) : 3 blocs de 256 Kio, 9 237 → 18 355 → 20 001 lignes,
  puis `fichier complet`.
- Lignes longues : `scrollWidth` 2 931 px pour 357 px visibles, défilement
  horizontal effectif.

### Alignement et redimensionnement

- Écart maximal entre une surface DOM et la projection caméra : 0,25 px
  (36 surfaces).
- Redimensionnement de la zone carte 829 → 620 → 829 px : même écart, recalcul
  immédiat via `ResizeObserver` et `onFrame`.
- Ouverture/fermeture du panneau : la carte de lecture passe de 369 à 560 px et
  reste dans la zone visible.


## Mission 009 — qualité, mémoire et projets réels

### Mémoire navigateur (après optimisations)

Fenêtre 829 × 636, Chrome 158, démo chargée via l'interface, mesures
`performance.memory`, GC forcé quand indiqué.

| Scénario | Tas | DOM | Surfaces visibles |
| --- | ---: | ---: | ---: |
| Démo 100k, fraîche, zoom 1 | 127,6 Mo | 791 | 18 |
| Démo 100k, 45 s de pan/zoom/sélection continus | 126,1 Mo | 1 218 | 18 |
| Démo 100k, après GC forcé | 126,5 Mo | 1 218 | 18 |
| Démo 500k, fraîche, zoom 1 | 458–496 Mo | 1 436–1 460 | 33 |

Sur 45 s de navigation continue (2 714 frames, ~60 fps), le tas et le DOM sont
restés plats, aucun éditeur CodeMirror orphelin, 240 prévisualisations (plafond),
36 enfants de pool (dont 18 visibles). Les mesures de la mission 008 (292 Mo)
incluaient des rechargements répétés de démo et le double montage StrictMode de
développement.

### Réduction de charge

- Nombre de surfaces reduit de 36 à **18** dès que plus de 40 fichiers sont
  visibles : DOM 100k 1 295 → 791 nœuds (`mission9-demo-100k.png`).
- Caches bornés en octets (32 Mio prévisualisations) + 200 surlignages.
- Carte de lecture détruite à la fermeture et plafonnée à 4 Mio.
- Indexeur : métadonnées légères au lieu de copies complètes de tous les nœuds ;
  suppression des documents obsolètes quand un fichier devient binaire/trop gros.
- Worker de layout : cache libéré au changement de projet (`layout.reset`).
- Pixi : purge des clés de textures de labels libérées.

### Safari et charge au repos

- Le ticker PixiJS est arrêté après **1,2 s** sans interaction ; toute entrée
  (pointeur, molette, clavier, sélection, redimensionnement) le relance.
- Les snapshots React ne sont plus émis toutes les 600 ms au repos : seulement
  après un rendu ou une dernière image en attente. L'intervalle passe à 200 ms
  sous Safari.
- Safari : `antialias` désactivé (rectangles alignés sur la grille), résolution
  plafonnée à **1,5×** au lieu de 2×, et `backdrop-filter` remplacé par des
  fonds opaques sur le HUD, la mini-carte, la navigation et les résultats.
- Ces réglages n'ont pas encore été mesurés sur un Safari physique ; le profil
  Chromium au repos ne montre plus de travail de rendu continu.

### Projets réels (backend isolé, index prêt)

| Projet | Fichiers | Scan | Indexés | Arbre | Recherche nom | Recherche contenu | Fichier | Symbole | Dépendances | Pic RSS |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| codemap | 183 | 9,6 ms | 166 | 18,4 ms | 35,5 ms | 17,2 ms | 8,2 ms | 5,4 ms | 7,2 ms | 33,6 Mo |
| athena | 110 | 13,3 ms | 101 | 12,6 ms | 5,6 ms | 84,8 ms | 5,8 ms | 4,9 ms | 5,4 ms | 34,0 Mo |
| had-hermes | 830 | 36,8 ms | 818 | 76,9 ms | 9,5 ms | 40,1 ms | 8,5 ms | 6,3 ms | 8,5 ms | 59,3 Mo |
| mobile (binaires) | 1 725 | 45,2 ms | 60 | 69,1 ms | 6,1 ms | 24,9 ms | 93,1 ms | 5,4 ms | 6,6 ms | 55,1 Mo |

La recherche de contenu Python (athena) est plus lente (84,8 ms) à cause du
volume de texte indexé et de la requête large ; had-hermes reste sous 41 ms.
Le pic RSS inclut le binaire, l'index SQLite et le cache.

### Lecture et redimensionnement

- 20 000 lignes : 3 blocs de 256 Kio, plafond 4 Mio, défilement complet.
- Lignes longues : défilement horizontal (2 931 px de contenu pour 357 px).
- Alignement DOM ↔ caméra : ≤ 0,25 px sur 36 surfaces, y compris après
  redimensionnement 829 → 620 → 829 px.
- Carte de lecture : police 12,5 px, thème sombre, recherche intégrée.

## Mission 012 — fluidité, mémoire et grandes cartes

### Optimisations livrées

- **Labels** : grille spatiale `LabelGrid` au lieu du parcours linéaire de tous
  les rectangles ; seuls les labels dont la caméra ou le layout change sont
  recalculés.
- **Rendu** : la grille, les contours de dossiers et les labels ne sont plus
  redessinés à chaque frame si la caméra et la révision d'écran n'ont pas changé.
- **Couleurs et thème** : les chunks visibles sont repeints immédiatement ; les
  chunks hors écran sont marqués sales et repeints à leur entrée dans le
  viewport. Un changement de thème ou de mode Git ne bloque plus toute la carte.
- **Culling des dossiers** : `BoxSpatialIndex` indexe aussi les dossiers, ce qui
  évite de parcourir toute la hiérarchie à chaque frame.
- **Fenêtres de lecture** : les fenêtres minimisées libèrent leur instance
  CodeMirror et conservent le texte en mémoire ; elles sont reconstruites à la
  restauration. Maximum 4 éditeurs vivants pour 8 fenêtres ouvertes.
- **Git** : interrogation periodique arrêtée quand le panneau est fermé et que
  la carte n'est pas colorée par Git.
- **Chargement de l'arbre** : les pages sont récupérées par un pool de 4
  requêtes, puis réassemblées dans l'ordre. Le test unitaire vérifie la
  concurrence et la cancellation.
- **Micro-optimisations** : caches de méta-labels et de découpe de texte,
  comparaison d'état sans allocation de chaînes par frame, suppression des
  allocations par dossier dans le dessin écran.
- **Préchargement** : CodeOverlay est préchargé pendant un `requestIdleCallback`
  au lieu d'un timeout fixe de 1,5 s.
- **Tests** : nouveau `e2e/perf.spec.ts` (démarrage, pan, mémoire, 100k, 500k)
  et commande `npm run test:perf`.

### Mesures locales (8 décembre 2026)

Environnement : macOS, Playwright Chromium headless, viewport 1440 × 900,
build de production embarqué, préférences par défaut. Les valeurs "pan" sont
mesurées par une boucle `requestAnimationFrame` interne à la page, une touche
de déplacement par frame.

| Dataset | Prêt | Heap après GC | Pan p95 | Pan max | Frames > 20 ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| 10 000 | 0,885–1,016 s | 17–21 Mo | **17,3–18,4 ms** | 21,8 ms | 0–1 / 115 |
| 100 000 | 1,340–1,415 s | 73–82 Mo | **18,3–18,7 ms** | 23,9 ms | 1–2 / 115 |
| 500 000 | 3,8–3,9 s | 326 Mo | **17,2–18,5 ms** | 27,6 ms | 4 / 115 |

Le repos mesure environ 22 ms en headless (ordonnancement de l'onglet), tandis
que le pan continu reste sous 24 ms. Le basculement de thème sur 100k prend
**58–60 ms** dans ce même profil. Le test 500k est volontairement optionnel :

~~~bash
cd frontend
npm run test:perf
CODEMAP_PERF_EXTREME=1 npx playwright test e2e/perf.spec.ts --project=chromium -g "500k"
~~~

### Rendu instancié expérimental

Le renderer de fichiers `InstancedFiles` remplace les `Graphics` par un quad
unique et un buffer d'instances par chunk (origine, taille, couleur). Il est le
**rendu par défaut** sur WebGL. `?renderer=graphics` force l'ancien rendu ;
WebGPU/canvas retombent automatiquement sur `Graphics`.

| Scénario | Prêt | Heap après GC | Pan p95 | Pan max | Frames > 20 ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| 100k Graphics | 1,34–2,00 s | 73 Mo | 17,3–26,0 ms | 34,1 ms | 1–9 / 115 |
| 100k instancié | 1,35–1,38 s | **54 Mo** | **17,4–17,6 ms** | 22,2 ms | 1 / 115 |
| 500k Graphics | 3,81–3,83 s | 326 Mo | 17,7–18,6 ms | 28,0 ms | 3–5 / 115 |
| 500k instancié | 3,77–3,84 s | **228 Mo** | **17,4–17,9 ms** | 25,0 ms | 3 / 115 |

Gain principal : **−30 % de heap à 500k** et un pan légèrement plus stable.
Le coût de démarrage est identique ; le changement de thème reste autour de
60–78 ms car tous les buffers de couleur sont réécrits. Les mises à jour
incrémentales ne reconstruisent que les chunks affectés.

Test dédié : `npx playwright test e2e/perf.spec.ts --project=chromium -g "instancié"`.

### AI Live Observatory

Le mode Live reste hors du chemin chaud de la carte :

- événements en mémoire, 200 maximum ;
- cache de contenu borné à 200 fichiers et 256 Kio par capture ;
- `lineDiff` (et MergeView) chargés à la demande, jamais dans le bundle initial ;
- panneau et diff lazy-loadés ;
- impulsions de carte limitées à 900 ms et déclenchées uniquement par un
  événement sélectionné.

Aucune mesure de coût du watcher Live n'est encore publiée ; le mode est
manuel et n'altère pas les budgets de pan mesurés.

### Chargement de l'arbre

Mesure locale sur un projet synthétique de **6 061 nœuds** (6 000 fichiers,
61 dossiers), backend réel, page de 2 000 nœuds, 4 pages :

| Mode | Temps médian | Octets |
| --- | ---: | ---: |
| Séquentiel | 12,7–15,0 ms | 1,65 Mo |
| Pool de 4 | **4,1–6,9 ms** | 1,65 Mo |

Le gain augmente avec le nombre de pages : un projet de 38 000 nœuds nécessite
19 pages. La mesure end-to-end 38k reste à faire sur le Mac de référence.

### Fenêtres de lecture

- 8 fichiers ouverts : **4 éditeurs CodeMirror vivants** (4 fenêtres visibles).
- Les 4 fenêtres visibles minimisées : **0 éditeur vivant**.
- Restauration d'une fenêtre : **1 éditeur** recréé depuis le texte conservé.
- Le heap de la démo 1 200 fichiers reste autour de 23 Mo ; le gain principal
  est le DOM/état CodeMirror libéré, mesuré par le nombre d'éditeurs.

### Stress Node (500k)

`CODEMAP_STRESS=1 npx vitest run src/canvas/stress.test.ts` :

| Fichiers | Génération | Layout | Index | 1 000 requêtes | Ajout incrémental | Heap Node |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 500 000 | 877,8 ms | 324,0 ms | 11,7 ms | 40,3 ms | 97,0 ms | 707,2 Mo |

Le layout et l'index restent linéaires et stables. La mémoire du dataset Node
reste le prochain chantier structurel pour 500k (représentation compacte),
même si le navigateur reste sous 350 Mo après GC dans ce profil.

### Relations

- Coût nul quand le mode est désactivé : aucun chargement de données, aucune
  couche Canvas, aucun ticker supplémentaire.
- Backend : index complet construit une fois par projet, révision et génération
  d'index, puis cache mémoire. Les réponses sont plafonnées à 2 000 arêtes et
  800 nœuds de voisinage ; la granularité dossiers est la vue par défaut au-delà
  de 500 fichiers.
- Rendu : couche Canvas 2D séparée, culling par boîte englobante, culling des
  arêtes hors viewport, pas de state React par frame. L'animation est limitée
  aux 180 arêtes du fichier sélectionné et respecte
  `prefers-reduced-motion` ; la vue d'ensemble reste statique.
- Aucun budget `@perf` dédié n'est publié pour ce mode en v1. Les tests de
  performance existants (10k/100k/500k) s'exécutent mode Relations désactivé et
  restent la référence des budgets de carte.

### AI Explain

- Aucun coût quand la fonctionnalité n'est pas utilisée : le modèle n'est pas
  chargé et aucun processus llama.cpp ne tourne.
- Le modèle Qwen3.5-2B Q5_K_M occupe **1,34 Gio sur disque**. La mémoire RAM
  dépend de llama.cpp et de la taille de contexte ; elle n'est engagée que
  pendant une explication, puis libérée après le délai d'inactivité (300 s par
  défaut).
- L'état du moteur est interrogé toutes les 1,5 s uniquement lorsque le panneau
  AI Explain est ouvert.
- Le contenu envoyé au modèle est plafonné à **24 Kio** ; le cache évite de
  relancer une inférence sur un fichier inchangé.
- Une seule inférence à la fois. Aucun budget CPU publié à ce jour : les temps
  dépendent du processeur, du modèle et du nombre de tokens.

## Mission 017 — navigation 60 fps (décembre 2026)

Objectif : supprimer les micro-saccades pendant le pan et le zoom, pas seulement
améliorer une moyenne.

### Changements structurants

- **Espace monde** : la grille, les contours de dossiers et les remplissages
  vivent désormais dans le conteneur monde. Un pan ne reconstruit plus aucune
  géométrie, il ne fait que déplacer le conteneur.
- **Labels** : ancrés à l'écran, ils sont translatés avec la caméra pendant un
  pan. La passe de collision/rastérisation ne s'exécute qu'au repos, ou à 5 Hz
  pendant un zoom (les labels sont masqués entre deux passes).
- **Overlay de code** : le choix et le tri des tuiles lisibles sont mis en cache
  (8 Hz ou 140 px de déplacement) ; entre deux scans, les surfaces DOM sont
  translatées. Les allocations et le tri par frame disparaissent.
- **Snapshots hors React** : `MapSnapshotStore` + `useSyncExternalStore` ;
  seuls le HUD, la mini-carte, le badge et les diagnostics se re-rendent à
  4 Hz. L'application entière n'est plus re-rendue pendant la navigation.
- **Entrées** : `offsetX/offsetY` pour les événements fiables, rectangle mesuré
  une fois par drag, survol limité à un hit-test par frame. Plus de
  `getBoundingClientRect` ni de layout forcé au rythme des événements.
- **Composition** : `backdrop-filter` désactivé pendant le mouvement et restauré
  220 ms après l'arrêt ; MSAA désactivé ; textures de labels à la densité réelle
  de l'écran.
- **Résolution adaptative** : sur un écran HiDPI, une série de frames > 18,5 ms
  réduit la résolution de rendu par paliers de 0,25 (plancher 1×). La densité
  native revient au repos.
- **Diagnostics** : `?perf=1` affiche p99, max, frames > 16,7/33 ms, long tasks,
  résolution et coût par phase (`cull`, `screen`, `labels`, `overlay`, code,
  snapshot).

### Mesures (Playwright Chromium headless, 1440 × 900, DPR 1)

| Dataset | Pan p95 | Pan p99 | Pan max | Frames > 20 ms |
| --- | ---: | ---: | ---: | ---: |
| 10 000 | 17,1 ms | 17,7 ms | 17,9 ms | 0 / 115 |
| 100 000 instancié | 17,2 ms | 18,4 ms | 18,5 ms | 0 / 115 |
| 500 000 instancié | 17,8 ms | 19,7 ms | 20,8 ms | 1 / 115 |

La mesure de drag pointeur du test 10k donne p99 17,8 ms. Le repos headless
mesure 19–24 ms de p99 (ordonnancement de l'onglet) : il ne représente pas la
fluidité perçue sur un écran réel. Les mesures sont très sensibles à la charge de
la machine : des séries ultérieures avec plusieurs serveurs et un Chromium réel
ouverts ont donné p99 24–28 ms à 100k, avec p95 17–21 ms et **toujours 0 frame
> 33 ms**. Les phases JS mesurées (cull, screen, labels, overlay) restent sous
1 ms ; l’essentiel de l’écart vient de l’ordonnancement/compositeur headless.
Le budget cible à vérifier sur la machine de référence est **p99 ≤ 16,7 ms et
zéro frame > 33 ms** avec `?perf=1`.

## Moteur IA local — première validation CPU

Mesure locale Linux amd64 (Intel Core i5-13500T, AVX2, 15 Go de RAM), runtime
officiel llama.cpp `b13083` (build 13083, commit `866dc60a3`), modèle
`Qwen3.5-2B-Q5_K_M.gguf` (1,34 Gio), contexte 8192, `-np 1`, 6 threads, sans GPU.

| Métrique | Valeur |
| --- | ---: |
| Chargement du modèle jusqu'à `/health` | **0,59 s** |
| Prompt processing (≈2 010 tokens) | **185 tokens/s** |
| Génération | **24,4 tokens/s** |
| Premier token, prompt de ≈2 000 tokens | **14,5 s** (TTFT) |
| RSS du processus llama-server | **1,73 Go** |
| VRAM | 0 (backend CPU, aucun GPU détecté) |

Ces chiffres valident le chemin CPU uniquement. **Aucune accélération CUDA,
Vulkan ou Metal n'est déclarée validée** : elle dépend du GPU, du pilote et du
runtime packagé. Le HUD AI affiche le backend *sélectionné* et le matériel
détecté, pas une promesse de performance.
