# Code dans la carte (mission 008)

## Objectif atteint

Le code source est lu directement dans les rectangles de la carte. Le panneau
latéral ne contient plus de visionneuse : il conserve les métadonnées, les
symboles et les dépendances. Un fichier peut être lu, défilé et sélectionné sans
quitter la cartographie.

## Architecture

Trois couches, un seul moteur de carte :

1. **PixiJS** — grille, dossiers, rectangles de fichiers, sélection, caméra,
   culling, chunks et interactions. Inchangé sur le fond.
2. **Couche DOM `CodeOverlay`** — surfaces de code positionnées en pixels écran,
   au-dessus du canvas, avec `pointer-events: none`.
3. **Une seule instance CodeMirror** — la « surface de lecture » interactive du
   fichier sélectionné/activé, avec numéros de ligne, sélection et défilement
   vertical/horizontal.

Aucun texte de code n'est dessiné avec PixiJS. Aucune instance CodeMirror n'est
créée par tuile.

### Synchronisation caméra

`MapEngine` expose `onFrame(listener)` : les abonnés sont appelés après le rendu
PixiJS, dans la même frame, uniquement quand la scène a été mise à jour. Le
contrôleur projette chaque rectangle monde avec la formule exacte de la caméra :

```
screenX = (worldX - camera.x) * zoom + viewportWidth / 2
screenY = (worldY - camera.y) * zoom + viewportHeight / 2
width   = worldWidth * zoom
height  = worldHeight * zoom
```

Les positions sont arrondies au demi-pixel au moment de la peinture. Mesure
d'alignement sur 36 surfaces : écart maximal **0,25 px** en X/Y et **0,21 px** en
taille, y compris après redimensionnement (829 → 620 → 829 px) et ouverture du
panneau.

## LOD et rendu progressif

Le LOD est piloté par la **taille écran** du rectangle, pas seulement par le zoom :
un petit écran affiche moins de fichiers au même zoom. Seuils actuels
(`codeLod.ts`) :

| Taille écran | Mode | Contenu |
| --- | --- | --- |
| < 24 × 10 px | aucun | Le nom reste dessiné par PixiJS |
| ≥ 24 × 10 px | `micro` | 1 à 4 lignes à 5–6 px, sans en-tête |
| ≥ 96 × 34 px | `snippet` | Nom + 2 à 10 lignes, sans numéros |
| ≥ 150 × 56 px | `lines` | Nom + 3 à 18 lignes, numéros si largeur ≥ 240 |
| ≥ 340 × 150 px | `lines` | Jusqu'à 56 lignes, numéros |
| fichier sélectionné et ≥ 460 × 300 px | `read` | CodeMirror, lecture complète |
| double-clic (activation explicite) | `read` | Carte agrandie, même si la tuile est petite |

En mode normal, la carte de lecture remplit la **tuile bleue sélectionnée** avec
2 px de marge et se limite à la partie visible de l'écran. Le mode agrandi
remplit l'espace de travail disponible (8 px de marge).

À la vue éloignée, les fichiers ne sont même pas rendus par le moteur PixiJS
(`showFiles: false` sous zoom 0,22) : aucune surface DOM n'existe. Le rendu
intermédiaire affiche les premières lignes colorées ; la vue rapprochée ajoute
les numéros de ligne ; la sélection ou le double-clic ouvre la lecture.

## Coloration syntaxique

- Le texte est tokenisé par le **même parseur Lezer que CodeMirror** :
  `Language.parser.parse()` puis `highlightTree` avec `tagHighlighter`.
- Classes stables (`tok-keyword`, `tok-string`, `tok-comment`, `tok-number`,
  `tok-function`, `tok-type`, etc.) définies dans `codeTheme.css`.
- Langages : TypeScript, JavaScript, Python, PHP, JSON, HTML, CSS, Markdown, SQL,
  Go, C#, Java, Rust, C, C++, PowerShell, Shell, YAML.
- Le HTML est échappé (`&`, `<`, `>`), aucun extrait de code ne peut injecter de
  balise.
- Seules les lignes réellement visibles sont tokenisées (`rows + 2`).

## Virtualisation, cache et budget

| Mécanisme | Limite |
| --- | --- |
| Surfaces DOM simultanées | 36, réduites à 18 au-delà de 40 fichiers visibles |
| Instances CodeMirror | 1 (surface de lecture), détruite à la fermeture |
| Prévisualisation par fichier | 48 lignes (endpoint batch), 96 Kio/fichier |
| Cache de prévisualisations | 240 entrées LRU |
| Cache de surlignage | 200 entrées (fichier + nombre de lignes) |
| Rendu de nouveaux contenus | budget de 3 surfaces par frame |
| Requêtes batch | 24 identifiants par appel (serveur : 40 max) |
| Redimensionnement du panneau | surface de lecture repositionnée dans la tuile visible |
| Poignées de redimensionnement | quatre coins, taille minimale 280 × 200 px, limitée à la zone visible |
| En-tête de la lecture | glisser pour déplacer la carte dans la zone visible |
| Double-clic sur l'en-tête | réinitialiser taille et position, revenir à la tuile |
| Bouton « Ajuster à la tuile » | oublier la taille mémorisée et remplir la tuile |
| Taille mémorisée | largeur/hauteur conservées pour les prochaines lectures |
| Voile de lecture | opacité réglable dans les préférences (0–80 %) |
| Favoris | épingler un fichier/dossier ; visible dans la palette ⌘K |
| Notes locales | note libre par fichier/dossier, stockée hors projet |
| Fenêtres de lecture | 4 visibles / 8 ouvertes, dock de réduction, restauration, côte à côte |
| Session de lecture | fichiers ouverts, géométrie et état réduit restaurés par projet |
| Fenêtre minimisée | vue CodeMirror libérée, texte conservé, recréation à la restauration |
| Comparaison | diff ligne à ligne MergeView entre deux fenêtres, ajouts/suppressions surlignés, 512 Kio par fichier |
| Configuration | 14 interrupteurs de fonctionnalités + profils Tout activer / Mode épuré, persistés dans `ui.features` |
| Voile de lecture | fond semi-transparent derrière la carte, sans bloquer la carte |

Quand le budget est épuisé, les tuiles affichent un en-tête et un corps vide ;
une frame suivante (rAF) complète le rendu. Le survol de la carte n'entre jamais
dans React : le contrôleur écrit directement les styles.

### Endpoint batch

`POST /api/v1/files/content` avec `{ "ids": ["f_…"], "maxLines": 48 }` renvoie
les premières lignes de plusieurs fichiers en une requête : 40 fichiers, 400
lignes, 96 Kio par fichier et 1,5 Mio au total, 8 s de délai. Les erreurs sont
par fichier (`not_found`, `forbidden`, `budget`). Les fichiers binaires sont
signalés sans contenu.

### Démonstration

Les datasets de démonstration ne contiennent que des métadonnées. Un générateur
déterministe (`features/demo/demoCode.ts`) produit un contenu synthétique
crédible par langage, sans disque ni backend. La carte de démonstration affiche
donc aussi du code (TS, Python, Go, YAML, SQL, etc.), et les tailles 100k/500k
restent mesurables.

## Interactions

| Action | Comportement |
| --- | --- |
| Clic | Sélectionne le fichier, met en évidence son rectangle |
| Double-clic | Zoome et ouvre la surface de lecture, même sur une petite tuile |
| Molette sur la carte | Zoome la carte |
| Molette dans la carte de lecture | Défile le code, ne zoome pas la carte |
| Déplacement | Panoramique de la caméra ; le code suit |
| CodeMirror | Sélection de texte, défilement vertical et horizontal, numéros |
| Échap / × | Ferme la lecture sans perdre la sélection de la carte |
| Recherche | Cadre le fichier et ouvre la lecture ; la ligne trouvée est révélée |
| Panneau latéral | Métadonnées, symboles, dépendances uniquement |

La carte de lecture est plafonnée à ~82 % de la zone carte et décalée pour rester
visible ; le contexte géographique (tuiles voisines) reste affiché autour.

## Performances mesurées

Machine : Intel Core Ultra 5 125U, 32 Go, Windows 11, Chrome 158, fenêtre
829 × 636, pan simulé en rAF (déplacement de 4 à 7 px/frame), zoom 0,5 à 1,2.

| Scénario | Surfaces | Frame p95 | Frames > 33 ms | Tick overlay p95 | Tas |
| --- | ---: | ---: | ---: | ---: | ---: |
| Fixture 246 fichiers, vue éloignée | 0 | 16,7 ms | 0 / 120 | 0,1 ms | — |
| Fixture, zoom 0,5 (code + snippets) | 36 | 16,7 ms | 0 / 150 | 0,8 ms | — |
| Fixture, zoom 1,2 (numéros) | 12 | 16,7 ms | 0 / 180 | 0,5 ms | — |
| Fixture, zoom rapide (30 surfaces) | 30 | 16,8 ms | 0 / 90 | — | — |
| Démo 100 000 fichiers, zoom 1 | 36 | 16,7 ms | 1 / 150 | 4,1 ms | ~292 Mo* |
| Démo 500 000 fichiers (expérimental), zoom 1 | 32 | 16,7 ms | 1 / 90 | 3,4 ms | ~449 Mo |

\* Tas après plusieurs rechargements de démonstration ; la base 100k mesurée en
mission 003 était de 112 Mo. Nœuds DOM : ~2 000 à 100k, ~990 à 500k.

Coût de l'overlay par frame : sélection des tuiles ~0,1 ms, rendu statique
0,8 ms p95 (36 surfaces déjà en cache), 4 ms p95 quand de nouveaux fichiers
entrent en scène à 100k. Aucune régression de frame par rapport à la carte sans
surfaces (16,7 ms p95 dans les deux cas).

## Validation réelle (navigateur)

- Fichier de **100 lignes** (TypeScript) : lecture complète, 100 lignes.
- Fichier de **1 000 lignes** (Python) : 1 001 lignes affichées (newline final),
  défilement jusqu'à la fin.
- Fichier de **20 000 lignes** (Go, 558 Kio) : chargé en 3 blocs de 256 Kio
  (9 237 → 18 355 → 20 001 lignes), bouton « Charger la suite », puis fichier
  complet ; défilement jusqu'à la dernière ligne.
- **Lignes longues** : `scrollWidth` 2 931 px pour 357 px visibles, défilement
  horizontal effectif.
- **Binaire** : message « Fichier binaire : contenu non affiché », pas d'éditeur.
- **Langages** : TS, JS, Python, Go, PHP, Java, Rust, C, C++, SQL, Markdown,
  JSON, YAML, Shell, PowerShell.
- **Centaines de fichiers visibles** : 115 fichiers visibles à 100k, 47 à 500k ;
  les surfaces sont plafonnées et les tuiles trop petites restent des rectangles.
- **Redimensionnement** : 829 → 620 → 829 px, alignement ≤ 0,25 px.
- **Panneau** : fermeture/ouverture, la carte de lecture passe de 369 à 560 px.
- **Zooms/déplacements rapides** : 90 frames, p95 16,8 ms, aucune frame > 33 ms.

Captures :

- `docs/img/mission8-far.png` — vue éloignée, dossiers seulement.
- `docs/img/mission8-mid.png` — snippets colorés dans les rectangles.
- `docs/img/mission8-near.png` — numéros de ligne et code étendu.
- `docs/img/mission8-reading-1000.png` — lecture d'un fichier de 1 000 lignes.
- `docs/img/mission8-reading-20000.png` — fichier de 20 000 lignes, dernière partie.
- `docs/img/mission8-horizontal.png` — défilement horizontal.
- `docs/img/mission8-demo-100k.png` — démonstration 100k avec contenu synthétique.
- `docs/img/mission8-demo-500k.png` — démonstration 500k expérimentale.
- `docs/img/mission9-map.png`, `mission9-reading.png`, `mission9-demo-100k.png` — itérations mission 009 (fil d'Ariane, thème sombre, densité 18 surfaces).

## Typographie du code

Le panneau **Configuration → Police des fichiers** permet de régler :

- la police parmi des piles locales (Système, SF Mono, Cascadia Code,
  JetBrains Mono, Fira Code, IBM Plex Mono, Menlo, Consolas) ou une police
  personnalisée installée sur la machine ;
- la taille, de **10 à 20 px** (défaut 13 px) ;
- l'interligne, de **1,3 à 2,0** (défaut 1,65) ;
- les ligatures.

Les valeurs sont appliquées via les variables CSS --code-font-family,
--code-font-size, --code-line-height et --code-font-ligatures, donc sans
recréer les éditeurs CodeMirror. Elles concernent les fenêtres de lecture, les
diffs, les aperçus de code et les blocs de code Markdown. Les aperçus miniatures
de la carte utilisent la police choisie mais conservent leur taille adaptative
au LOD, pour ne pas casser le rendu des tuiles. Les réglages sont persistés dans
les préférences ui.codeFont, ui.codeFontSize, ui.codeLineHeight et
ui.codeLigatures, et réinitialisables avec le bouton **Réinitialiser**.

Les polices ne sont pas téléchargées : seules les polices déjà installées sur le
système sont utilisées.

## Limites assumées

- La lecture interactive est ouverte par sélection d'une grande tuile ou par
  double-clic ; les tuiles moyennes restent des aperçus non défilables.
- Le contenu de démonstration est synthétique et ne correspond à aucun fichier.
- Les fichiers binaires et non UTF-8 ne sont jamais rendus comme du texte.
- Les aperçus sont coupés à 48 lignes ; la lecture complète se fait par blocs de
  256 Kio avec « Charger la suite ».
- Le bundle principal augmente (parseurs CodeMirror chargés pour la coloration
  statique) ; le rendu carte reste inchangé.
- Pas d'édition : CodeMirror est en lecture seule, conformément au contrat.
