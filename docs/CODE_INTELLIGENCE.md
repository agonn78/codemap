# Intelligence de code

## Portée

La mission 005 fournit une intelligence **syntaxique** : déclarations (symboles)
et imports, avec résolution best-effort vers les fichiers du projet. Elle ne fait
ni inférence de types, ni résolution de surcharge, ni graphe d'appels.

Chaque résultat porte deux informations de provenance :

- `method` : `go-ast`, `lexical`, `indentation` ;
- `confidence` : confiance dans l'extraction (pas dans la résolution).

Les arêtes de dépendance ajoutent `resolutionConfidence`, `resolved`, `external`
et, en cas d'échec, `reason` (`missing`, `unsupported`, `package`, `empty`).

## Fournisseurs

| Langage | Méthode | Confiance | Remarques |
| --- | --- | --- | --- |
| Go | `go/parser` + `go/ast` | 0,95–0,98 | Exact syntaxiquement ; imports au niveau paquet |
| TypeScript / JavaScript | lexical | 0,52–0,62 | Imports `from`, `require`, `import()` |
| Python | indentation | 0,80 | Classes, méthodes, fonctions, imports relatifs |
| PHP | lexical | 0,70 | `namespace`, `use`, classes, fonctions |
| C# | lexical | 0,55–0,75 | `using`, classes/records, méthodes |
| Java | lexical | 0,55–0,78 | `package`, `import`, types, méthodes |
| Rust | lexical | 0,70–0,72 | `use`, `fn`, `struct`, `enum`, `trait`, `mod` |
| C / C++ | lexical | 0,50–0,82 | `#include`, classes/structures, définitions |
| SQL | lexical | 0,65 | `CREATE TABLE/VIEW/FUNCTION/...` |
| PowerShell | lexical | 0,65–0,72 | `function`, `class` |

En C/C++, les macros et conditionnelles du préprocesseur rendent l'extraction
approximative ; c'est pourquoi la confiance reste ≤ 0,6 pour les fonctions.

## Résolution des imports

- **Go** : l'import désigne un paquet. Le résolveur cherche le répertoire dont le
  chemin est un suffixe du chemin d'import et renvoie un nœud `package`. Le
  module standard et les modules externes restent `external`.
- **TypeScript/JavaScript** : chemins relatifs, extensions usuelles, puis
  `/index.*`. Les paquets nus sont externes.
- **Python** : chemins relatifs en points, modules absolus, `__init__.py`.
- **PHP/C#/Java/Rust** : résolution best-effort par répertoire/paquet ; sinon
  externe ou non résolu, sans invention d'arête.
- **C/C++** : les includes sont résolus selon les règles du compilateur. Un
  include entre guillemets est d'abord cherché à côté du source, puis dans les
  répertoires parents et les racines usuelles (`include`, `src`, `inc`,
  `headers`). Un include entre chevrons suit le même parcours. Les extensions
  `.h/.hpp/.hh/.hxx` et `.c/.cc/.cpp/.cxx` sont prises en compte. Un en-tête
  système non trouvé reste `external` (`reason: system`). Un appariement par
  nom de base est conservé comme `probable`, jamais comme certain.

## Relations

Le mode Relations agrège les imports résolus du projet et ajoute une relation
heuristique `implementation` entre un fichier source C/C++ et son en-tête
homonyme (même dossier prioritaire, puis racines `include/`). Chaque arête
porte :

- `kind` : `include`, `import`, `using`, `namespace`, `module`,
  `implementation` ou `dependency` ;
- `certainty` : `certain` (extraction et résolution ≥ 0,80), `probable`
  (≥ 0,55) ou `approximate` (en dessous, et toujours pour l'appariement
  source/en-tête) ;
- `count` : imports identiques fusionnés ;
- `resolved`, `external`, `reason`, `confidence`,
  `resolutionConfidence` et `line`.

L'index complet est construit une fois par projet, révision et génération
d'index, puis mis en cache en mémoire. Les vues `overview` et
`neighborhood` sont bornées sans recalculer tout le projet à chaque requête.

## Stockage

Même base que la recherche (`codemap-index.db`) :

- `intel_meta` : hash du contenu, version d'analyseur, date ;
- `intel_symbols` : nom, type, langue, ligne, fin, conteneur, signature, méthode,
  confiance ;
- `intel_imports` : spécificateur, type, ligne, méthode, confiance.

L'invalidation se fait par hash de contenu et `ParserVersion`. Une modification
de l'analyseur provoque donc une ré-analyse, sans migration destructive.

## API

| Méthode | Route | Rôle |
| --- | --- | --- |
| GET | `/api/v1/files/{id}/symbols` | Symboles d'un fichier |
| GET | `/api/v1/symbols?q=&limit=` | Recherche de symboles par nom |
| GET | `/api/v1/files/{id}/dependencies` | Imports sortants d'un fichier |
| GET | `/api/v1/graph/dependencies?focus=&direction=&depth=` | Sous-graphe borné |
| GET | `/api/v1/relations/overview?granularity=&maxEdges=` | Relations agrégées fichiers/dossiers |
| GET | `/api/v1/relations/neighborhood?focus=&direction=&depth=` | Voisinage direct et indirect |

`depth` est limité à 4, `direction` vaut `out`, `in` ou `both`. Le graphe est
plafonné à 2 000 nœuds et 4 000 arêtes, avec `truncated: true` le cas échéant.
Les identifiants de nœuds sont `file:<id>`, `pkg:<chemin>` ou `ext:<specifier>`.

## Interface

Le panneau latéral affiche, pour un fichier réel :

- la liste des symboles avec type et ligne ; un clic révèle la ligne dans
  l'éditeur ;
- la liste des imports avec état résolu/externe et ligne ;
- un mini-graphe SVG (focus + voisins, profondeur 1) indiquant la nature
  syntaxique de l'analyse.

Le bouton **Relations** (barre supérieure, touche `R`) superpose une couche
Canvas 2D à la carte, sans remplacer le moteur PixiJS. La granularité automatique
passe en dossiers au-delà de 500 fichiers. Un fichier sélectionné charge son
voisinage de profondeur 2 : dépendances sortantes, entrantes et indirectes. Le
panneau latéral liste les dépendances sortantes, entrantes, indirectes et les
modules liés, filtre par nature/certitude et permet d'ouvrir le fichier ou le
dossier cible à la ligne concernée. Les traits pleins sont certains,
les tirets probables et les pointillés approximatifs. Fonctionnalité
**expérimentale** : l'analyse reste syntaxique, sans exécution ni résolution de
build.

## Limites assumées

- Pas de références croisées entre symboles, pas d'appels.
- Les positions de colonne ne sont pas exposées : seule la ligne est garantie.
- Les fichiers générés ou minifiés ne sont pas exclus automatiquement.
- La résolution de paquets dépend de la structure du dépôt, pas d'un modèle de
  build (pas d'exécution de `go list`, `npm`, `composer`).
