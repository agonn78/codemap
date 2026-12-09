# Mission 009 — raffinement UX/UI

Cette mission ne change pas le concept : une carte infinie dans laquelle le code
est directement lisible. Elle rend l'existant plus calme, plus lisible et plus
prévisible.

## 1. Ce qui a changé

### Navigation et repères

- **Fil d'Ariane flottant** (`MapNavigation`) : racine du projet → dossiers →
  fichier, cliquable, avec `aria-current="location"`.
- **Historique de navigation** : précédent/suivant + accueil, borné à 80 entrées,
  avec `Alt+←` / `Alt+→`. Les cibles sont retournées immédiatement par le moteur
  (avant l'animation), ce qui évite les entrées manquées lors de navigations
  rapides.
- L'historique est **réinitialisé et réamorcé** au changement de projet/démo
  (`openEpoch`), et efface la sélection/lecture périmée.
- La restauration de caméra par projet existait déjà ; le fil d'Ariane et
  l'historique la complètent sans la dupliquer.
- Le panneau latéral conserve la sélection après fermeture de la carte de
  lecture, et un bouton **Lire** la rouvre explicitement.

### Lecture inline

- **Thème sombre CodeMirror dédié** (`highlightStyle.ts`) : mots-clés, chaînes,
  nombres et commentaires respectent la palette de `codeTheme.css`. Le style
  clair par défaut (contraste 1,5–3:1) est supprimé.
- Police de lecture portée à **12,5 px**, interligne 1,65, gouttière plus claire.
- **Recherche dans le fichier** : bouton dédié + `Ctrl+F`, panneau CodeMirror,
  fermeture Échap qui ne ferme pas la carte.
- **Agrandir/réduire** la carte de lecture sans quitter la carte ; la surface
  reste dans une zone sûre (fil d'Ariane en haut, HUD/minimap en bas).
- La carte de lecture **survit au déplacement/zoom** tant que le fichier reste
  sélectionné ; elle n'est détruite qu'à la fermeture ou au changement de projet.
- **Plafond de lecture 4 Mio** appliqué au chargement progressif.
- Ligne révélée par recherche/symbole : sélection + défilement (le caret reste
  invisible, mais la ligne est centrée) ; les chunks supplémentaires sont chargés
  à la demande pour atteindre la ligne.

### Carte

- **Langage visible sur les surfaces de code** : liseré et point colorés par
  `kind` (le corps reste sombre pour la lisibilité).
- **Densité maîtrisée** : au-delà de 40 fichiers visibles, le nombre de surfaces
  passe de 36 à **18** ; les autres tuiles restent colorées avec leurs noms.
- **Labels Pixi avec contour** (`stroke` 3 px couleur fond) : lisibles sur les
  aplats de couleur, y compris les métadonnées.
- Noms de surface à 9–10 px (au lieu de 8–8,5), métadonnées 8,5 px.
- **HUD, minimap et badge au-dessus du code** (`z-index` 7/6) : ils ne
  disparaissent plus sous une surface.
- Carte de lecture décalée sous le fil d'Ariane et au-dessus du HUD.

### Panneau

- Le bloc **Diagnostics** (FPS, chunks, temps de layout, stratégie) est replié
  par défaut dans `<details>`.
- Le bloc « Système » et l'étiquette de build obsolète `mission 002` ont été
  supprimés de l'affichage principal.
- **Copier** le chemin relatif, avec retour « Copié ».
- **Lire** à côté de Cadrer.
- Compteurs de symboles plafonnés (80, puis +200 par clic) et imports plafonnés
  (60, puis +200), pour éviter des milliers de lignes DOM.
- **Dépendances résolues cliquables** : un clic cadre le fichier cible sur la
  carte (les imports externes/non résolus restent inertes).
- Pluralisation française corrigée sur les compteurs principaux
  (`1 fichier`, `0 import`, etc.).
- Recherche dans le fichier accessible depuis la carte de lecture, pas depuis le
  panneau.

## 2. Contrastes et typographie

Améliorations mesurables appliquées :

| Élément | Avant | Après |
| --- | --- | --- |
| Commentaire de code | `#5f7186` (3,84:1) | `#8296ad` (~5,7:1) |
| Gouttière de code | `#3f4f63` (2,34:1) | `#6f8095` (~4,6:1) |
| Gouttière CodeMirror | `#46566c` (2,60:1) | `#667a92` (~4,4:1) |
| Métadonnées de surface | 7,5 px, 3,16:1 | 8,5 px, ~5:1 |
| Nom de fichier de surface | 8–8,5 px | 9–10 px, semi-gras |
| Statut de lecture | 8,5 px, 4:1 | 9,5 px, ~5,7:1 |
| Style de lecture | clair CodeMirror (1,5–3:1) | thème sombre partagé (≥4,5:1) |

Le contour des labels de carte améliore les noms/metas sur les aplats
JavaScript/JSON/Go, où le texte clair tombait sous 2:1.

## 3. Captures

- `docs/img/mission9-map.png` — fil d'Ariane, surfaces colorées par langage,
  labels contourés, panneau replié.
- `docs/img/mission9-reading.png` — carte de lecture sombre, minimap au-dessus,
  boutons rechercher/agrandir/fermer.
- `docs/img/mission9-demo-100k.png` — démonstration 100k avec 18 surfaces et
  structure lisible.

Comparer avec les captures de la mission 008 (`mission8-*.png`) pour le avant /
après.

## 4. Reste à faire (hors périmètre de cette mission)

- Barre supérieure < 680 px encore dense ; recherche masquée < 760 px sans
  remplacement mobile.
- Piège de focus complet du dialogue projet.
- Mini-carte non accessible au clavier et sans marqueur de sélection.
- Raccourcis CodeMirror standards (flèches/PageUp) absents du lecteur.
- Palette de langages proche pour certains kinds (PHP/CSS/Terraform).
- Diagnostic de rendu encore présent (replié) pour les développeurs.
## Mission 018 — interface premium et LOD progressif (décembre 2026)

Cette passe conserve la carte comme écran principal. Elle raffine les tokens, la
hiérarchie et la lisibilité sans ajouter de tableau de bord ni d'effet décoratif.

### Identité visuelle

- Palette sombre légèrement bleutée, surfaces hiérarchisées, bordures plus fines,
  ombres discrètes et rayonnements internes (`--shadow-*`, `--radius-*`).
- Thème clair aligné sur les mêmes niveaux de surface et de contraste.
- Typographie UI resserrée, titres de section avec repère accentué, boutons et
  champs avec états hover/actif/focus cohérents.
- Transitions courtes sur menus, panneaux et dialogues, désactivées par
  `prefers-reduced-motion`.

### Carte

- Dossiers plus lisibles : en-têtes renforcés, opacité dégressive avec la
  profondeur, contours adaptés au zoom.
- Survol : voile accentué + contour ; sélection : liseré accent 2 px + halo.
- Couleurs de langage rééquilibrées, labels de fichiers légèrement agrandis.
- **LOD progressif par taille écran** : un dossier assez grand révèle ses
  enfants avant le seuil global de zoom ; quand il devient vraiment lisible, ses
  fichiers apparaissent aussi. Les grands dossiers ne sont donc plus des zones
  vides qu'il faut zoomer « encore un cran ».
- **Labels ancrés au monde** : ils sont reprojetés chaque frame depuis leur
  ancre, restent collés aux dossiers pendant le pan et le zoom, et ne
  régénèrent leurs textures qu'au repos ou à basse fréquence.
- Metadata de dossier affichée seulement si l'en-tête a la place nécessaire,
  pour ne pas recouvrir les fichiers.

### Panneau et barre supérieure

- Panneau : hiérarchie Projet / statistiques / Git / diagnostics / légende,
  espacements et séparateurs revus, actions qui passent à la ligne.
- Barre supérieure : marque et projet mieux séparés, menus plus sobres, état
  actif accentué, accès **AI Explain** compact avec état du moteur.
- Recherche, légende, HUD, mini-carte et dialogues alignés sur les mêmes
  surfaces, rayons et ombres.
