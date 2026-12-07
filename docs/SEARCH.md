# Recherche de contenu

## Principe

La recherche par nom/chemin existait déjà (`GET /api/v1/search`). La mission 004
ajoute une recherche plein texte dans le **contenu indexé localement**, sans
service externe et sans sortie réseau.

- Moteur : SQLite **FTS5** (`modernc.org/sqlite`, SQLite 3.50.4, FTS5 activé).
- Base dédiée : `<répertoire de données>/codemap-index.db`, donc les écritures
  d'index ne partagent pas la connexion unique des préférences/projets.
- Périmètre : uniquement le projet actif, identifié côté serveur. Le client ne
  fournit jamais d'identifiant de projet pour la recherche de contenu.

## Cycle d'indexation

1. À l'ouverture ou au rafraîchissement d'un projet, le manager publie un
   nouveau snapshot puis planifie une indexation **asynchrone**. Le serveur HTTP
   démarre sans attendre l'index.
2. L'indexeur copie les métadonnées des nœuds hors verrou, puis lit les fichiers
   dans des goroutines ouvrières (1 à 8 selon la configuration).
3. Pour chaque fichier, un contrôle `taille + mtime_ns` évite toute relecture
   inutile. Les fichiers binaires, vides ou trop volumineux sont ignorés.
4. Les documents sont écrits par lots (64) dans une transaction ; les symboles
   et imports associés sont écrits dans la même passe.
5. Les fichiers disparus ou nouvellement exclus sont élagués en début de passe.
6. Une reconstruction manuelle (`POST /api/v1/index/rebuild`) vide le projet puis
   relance une passe complète.

Limites par défaut : 1 Mio par fichier, budget total configurable, nombre de
travailleurs borné, annulation coopérative à chaque fichier.

## Modèle de données

- `search_documents` : projet, fichier, chemin, nom, extension, langage, taille,
  mtime, hash SHA-256 du contenu, nombre de lignes, contenu plafonné.
- Table FTS5 externe synchronisée par triggers (insert/update/delete).
- `intel_*` : métadonnées, symboles et imports de la mission 005 (même base).

Le contenu indexé reste **local**. Il est stocké dans le répertoire de données de
l'application, jamais envoyé sur le réseau. Voir `SECURITY.md` pour la conduite à
tenir sur les secrets présents dans un dépôt.

## Modes de requête

| Mode | Paramètre | Comportement |
| --- | --- | --- |
| Tokens | défaut | Requête FTS5 échappée : chaque terme est entre guillemets, les opérateurs FTS de l'utilisateur sont neutralisés. |
| Phrase | `q="..."` | Phrase entre guillemets. |
| Regex | `regex=true` | Moteur RE2 de Go (`regexp`), temps linéaire, longueur plafonnée. |

Filtres : `ext`, `language`, `folder` (chemin relatif validé). `limit` ≤ 100,
`offset` ≤ 1000. Une requête est plafonnée à 256 caractères et à un délai de
10 secondes.

## Extraits

Les extraits proviennent de `snippet()` : texte brut, jamais de HTML, avec des
marqueurs `[[` `]]` que le frontend transforme en `<mark>`. La ligne retournée
est 1-based et sert à la navigation CodeMirror. Les résultats dont le fichier
n'existe plus dans le snapshot actif sont filtrés avant la réponse.

## Statut et progression

`GET /api/v1/index/status` renvoie :

~~~json
{
  "projectId": "p_...",
  "state": "indexing",
  "indexed": 1204,
  "total": 38211,
  "skipped": 17,
  "bytes": 40291334,
  "startedAt": "2026-12-07T12:00:00Z",
  "current": "src/app/main.ts",
  "truncated": false
}
~~~

États : `idle`, `indexing`, `ready`, `cancelled`. Le frontend interroge ce point
toutes les 2 secondes lorsqu'une recherche de contenu est ouverte, et affiche un
avertissement « résultats partiels » tant que l'état n'est pas `ready`.

## Contraintes et pièges connus

- Le tokenizer `unicode61` traite la ponctuation comme séparateur ; les
  identifiants collés (`getUserName`) restent un seul token. Une expansion
  camelCase/snake_case pourra être ajoutée sans changer l'API.
- Les écritures dans la même seconde sont détectées grâce à `mtime_ns` ; un
  événement `write` force par ailleurs la relecture.
- Un fichier modifié pendant sa lecture peut produire une version transitoire ;
  l'événement suivant rétablit la cohérence. L'index est reconstructible.
- Les fichiers générés/minifiés sont indexés mais peuvent produire des symboles
  lexicaux nombreux et peu utiles.