# API locale

Toutes les routes sont servies par le binaire local sur **127.0.0.1:8080** (ou l'adresse loopback configurée). Aucun service cloud, aucune authentification distante. Les erreurs sont retournées en JSON : **{"error":"message"}**.

Les types sont ceux de **backend/internal/project/types.go** et **frontend/src/types/project.ts**.

## Prérequis de sécurité

- L'ouverture d'un nouveau dossier se fait uniquement par **jeton** issu du sélecteur natif, ou par **projectId** d'un projet déjà enregistré.
- Aucun endpoint n'accepte de chemin fourni par le navigateur.
- Les identifiants sont résolus dans le snapshot actif ; un identifiant inconnu retourne 404.
- Les lectures vérifient la racine autorisée, l'absence de symlink et la stabilité du fichier.

## Santé

### GET /api/health

Retourne l'état du serveur, la version du binaire, le commit source, la date de
compilation, l'uptime, le nombre de clients WebSocket, le projet actif, le statut
de l'index et les capacités. Cet endpoint est utile pour vérifier qu'un binaire
provient bien du tag attendu.

~~~json
{
  "status": "ok",
  "version": "0.1.0",
  "commit": "0123456789abcdef0123456789abcdef01234567",
  "buildDate": "2026-12-07T17:00:00Z",
  "uptime": "1m2s",
  "clients": 1,
  "project": { "id": "p_...", "name": "codemap" },
  "search": { "state": "ready" },
  "capabilities": ["projects", "tree", "file-content", "embedded-ui"]
}
~~~

## Projets

### GET /api/v1/projects

Retourne les 20 projets récents et le projet actif.

~~~json
{
  "active": {
    "id": "p_287d59d1e96f23bcf49d47d702b06c98",
    "name": "codemap",
    "root": "C:\\Users\\me\\codemap",
    "files": 114,
    "folders": 35,
    "totalBytes": 26130441,
    "maxDepth": 5,
    "exclusions": [],
    "truncated": false,
    "warnings": [],
    "scanMs": 5.4,
    "revision": 1,
    "openedAt": "2026-12-07T11:16:55Z"
  },
  "projects": [
    {
      "id": "p_287d59d1e96f23bcf49d47d702b06c98",
      "name": "codemap",
      "root": "C:\\Users\\me\\codemap",
      "lastOpenedAt": "2026-12-07T11:16:55Z",
      "exclusions": []
    }
  ]
}
~~~

### POST /api/v1/projects/pick

Lance le sélecteur natif (Windows PowerShell/WinForms, Linux Zenity/KDialog, macOS AppleScript). La requête peut rester ouverte le temps du dialogue.

~~~json
{
  "token": "b4d...",
  "name": "mon-projet",
  "path": "C:\\Users\\me\\mon-projet",
  "expiresAt": "2026-12-07T11:26:55Z"
}
~~~

Le jeton est à usage unique, expire après 10 minutes et ne peut ouvrir que le dossier choisi par l'utilisateur.

### POST /api/v1/projects/open

~~~json
{"token": "b4d..."}
~~~

ou

~~~json
{"projectId": "p_287d..."}
~~~

Réponse :

~~~json
{"project": { "id": "p_...", "name": "codemap", "revision": 1, "...": "..." }}
~~~

Un champ **path** est explicitement refusé (400). Fournir token et projectId ensemble, aucun des deux, ou un jeton invalide produit une erreur.

### PUT /api/v1/projects/{id}/exclusions

Le projet doit être actif. Le scan est refait immédiatement.

~~~json
{"patterns": ["*.log", "src/generated", "tmp-*"]}
~~~

Réponse : **{"project": {...}}** avec les nouvelles statistiques.

### POST /api/v1/refresh

Réconciliation complète synchrone du projet actif, utile après une perte d'événements ou une action manuelle.

~~~json
{"project": {...}}
~~~

## Arbre

### GET /api/v1/tree?offset=0&limit=2000

- **offset** ≥ 0, **limit** entre 1 et 5000 (2000 par défaut).
- Les nœuds sont aplatis en ordre déterministe (racine, dossiers triés puis fichiers triés).
- **total** est le nombre total de nœuds (racine incluse).

~~~json
{
  "project": { "id": "p_...", "name": "codemap", "revision": 1, "...": "..." },
  "revision": 1,
  "total": 149,
  "offset": 0,
  "limit": 2000,
  "nodes": [
    {
      "id": "d_1c10...",
      "type": "folder",
      "name": "src",
      "path": "src",
      "parentId": "d_...",
      "depth": 1,
      "modifiedAt": "2026-12-07T10:00:00Z",
      "stats": {"folders": 2, "files": 10, "totalBytes": 42311}
    },
    {
      "id": "f_3589...",
      "type": "file",
      "name": "main.ts",
      "path": "src/main.ts",
      "parentId": "d_...",
      "depth": 2,
      "extension": ".ts",
      "kind": "typescript",
      "language": "TypeScript",
      "size": 2048,
      "modifiedAt": "2026-12-07T10:00:00Z"
    }
  ]
}
~~~

Le nombre de lignes n'est pas calculé pendant le scan. Il est fourni avec le contenu.

## Fichiers

### GET /api/v1/files/{id}

Métadonnées d'un fichier appartenant au projet actif. Vérifie que le fichier existe encore et n'est pas un symlink ; aucune lecture de contenu.

~~~json
{
  "id": "f_3589...",
  "type": "file",
  "name": "main.ts",
  "path": "src/main.ts",
  "size": 2048,
  "extension": ".ts",
  "kind": "typescript",
  "language": "TypeScript",
  "modifiedAt": "2026-12-07T10:00:00Z"
}
~~~

### GET /api/v1/files/{id}/content?offset=0&limit=524288

- **offset** en octets, ≥ 0.
- **limit** optionnel ; plafonné par **--max-content-bytes** (512 Kio par défaut).
- **nextOffset** permet au frontend de charger la suite.
- **binary: true** et **content: ""** pour un binaire ; **truncated** indique qu'il reste des octets.
- **lineCount** est le nombre de lignes du bloc retourné.

~~~json
{
  "file": { "id": "f_...", "name": "main.ts", "size": 2048, "...": "..." },
  "content": "export const x = 1;\\n",
  "encoding": "utf-8",
  "lineCount": 12,
  "binary": false,
  "truncated": false,
  "offset": 0,
  "bytesRead": 2048,
  "size": 2048
}
~~~

Binaire :

~~~json
{
  "file": { "id": "f_...", "name": "logo.png", "...": "..." },
  "content": "",
  "encoding": "binary",
  "lineCount": 0,
  "binary": true,
  "truncated": false,
  "offset": 0,
  "bytesRead": 0,
  "size": 48321,
  "message": "Fichier binaire : contenu non affiché."
}
~~~

## Recherche

### GET /api/v1/search?q=main&ext=.ts&limit=40&offset=0

- **q** : 1 à 256 caractères, insensible à la casse, cherche dans le nom et le chemin.
- **ext** : extension facultative (avec ou sans point).
- **limit** : 1 à 200 (50 par défaut).

~~~json
{
  "query": "main",
  "ext": ".ts",
  "total": 1,
  "offset": 0,
  "limit": 40,
  "results": [
    {"id": "f_...", "type": "file", "name": "main.ts", "path": "src/main.ts", "...": "..."}
  ]
}
~~~

## Recherche de contenu

### GET /api/v1/search/content?q=needle&ext=.ts&limit=40&offset=0

Également accessible via `GET /api/v1/search?scope=content`.

- **q** : 1 à 256 caractères (obligatoire).
- **ext**, **language**, **folder** : filtres facultatifs ; le dossier est un
  chemin relatif validé.
- **regex=true** ou **mode=regex** : expression RE2, longueur bornée.
- **limit** : 1 à 100 ; **offset** : 0 à 1000.
- Délai serveur : 10 s. Aucun identifiant de projet n'est accepté.

~~~json
{
  "query": "needle",
  "ext": ".ts",
  "language": "",
  "folder": "src",
  "regex": false,
  "total": 2,
  "offset": 0,
  "limit": 40,
  "truncated": false,
  "index": {"projectId": "p_...", "state": "ready", "indexed": 38211, "total": 38211, "skipped": 0, "bytes": 40291334},
  "results": [
    {"file": {"id": "f_...", "type": "file", "name": "main.ts", "path": "src/main.ts"},
     "snippet": "const [[needle]] = 1;", "line": 12, "lineCount": 220, "score": -1.2}
  ]
}
~~~

### GET /api/v1/index/status

Renvoie l'état de l'index du projet actif (voir `SEARCH.md`).

### POST /api/v1/index/rebuild

Vide l'index du projet actif et relance une indexation complète. Réponse 202 avec
l'état `indexing`.

## Contenu groupé pour la carte

### POST /api/v1/files/content

Utilisé par la couche de code de la carte pour afficher les premières lignes de
plusieurs fichiers visibles en une requête.

~~~json
{ "ids": ["f_...", "f_..."], "maxLines": 48 }
~~~

Limites : 40 identifiants, 400 lignes, 96 Kio par fichier, 1,5 Mio par lot,
délai serveur 8 s. Les erreurs sont par fichier, jamais globales :

~~~json
{
  "items": [
    {
      "id": "f_...",
      "path": "src/main.ts",
      "language": "TypeScript",
      "content": "import ...",
      "encoding": "utf-8",
      "binary": false,
      "truncated": true,
      "size": 19204,
      "lines": 48
    },
    { "id": "f_missing", "path": "", "content": "", "encoding": "", "binary": false, "truncated": false, "size": 0, "lines": 0, "error": "not_found" }
  ]
}
~~~

Le contenu est coupé aux limites de lignes, jamais au milieu d'un caractère
UTF-8. Les fichiers binaires renvoient `binary: true` sans contenu. Le mode
lecture utilise `GET /api/v1/files/{id}/content` par blocs de 256 Kio.

## Intelligence de code

### POST /api/v1/files/{id}/reveal

Ouvre le fichier sélectionné dans le gestionnaire de fichiers du système, sans
modifier le projet. Le chemin est résolu et validé côté backend à partir de
l'identifiant opaque.

- **macOS** : `open -R` (Finder) ;
- **Windows** : Explorateur avec `/select,` ;
- **Linux** : `xdg-open` sur le dossier parent.

Réponse : **204 No Content**. Erreurs : 404 si le fichier n'existe plus, 409
sans projet actif, 501 si l'action n'est pas disponible sur la plateforme.

### GET /api/v1/files/{id}/symbols

~~~json
{
  "fileId": "f_...",
  "path": "internal/server.go",
  "language": "Go",
  "symbols": [
    {"name": "Serve", "kind": "method", "language": "Go", "line": 42, "endLine": 58,
     "container": "Server", "signature": "func (s *Server) Serve()", "method": "go-ast", "confidence": 0.98}
  ]
}
~~~

### GET /api/v1/symbols?q=server&limit=50

Recherche insensible à la casse sur le nom des symboles du projet actif
(`limit` 1 à 200).

### GET /api/v1/files/{id}/dependencies

Liste les imports sortants, résolus ou non :

~~~json
{
  "fileId": "f_...",
  "path": "cmd/main.go",
  "dependencies": [
    {"fromFileId": "f_...", "fromPath": "cmd/main.go", "specifier": "internal/project",
     "kind": "import", "line": 7, "targetKind": "package", "toPath": "internal/project",
     "external": false, "resolved": true, "confidence": 0.98, "resolutionConfidence": 0.55, "method": "go-ast"}
  ]
}
~~~

### GET /api/v1/graph/dependencies?focus=f_...&direction=both&depth=2

- **direction** : `out`, `in`, `both` (défaut `both`).
- **depth** : 1 à 4.
- **focus** : identifiant de fichier ou chemin relatif ; par défaut, premier
  fichier du snapshot.

Le graphe est plafonné (2 000 nœuds, 4 000 arêtes) et renvoie `truncated`.
Chaque nœud porte `kind` : `file`, `package` ou `external`.

## Relations (expérimental)

Ces routes alimentent le mode **Relations** de la carte. Elles réutilisent les
imports déjà extraits par l'intelligence de code, ajoutent la résolution des
`#include` C/C++ et l'appariement source/en-tête, puis mettent l'index en cache
par projet, révision et génération d'index. Aucune route ne modifie le projet.

### GET /api/v1/relations/overview?granularity=folder&maxEdges=800

- **granularity** : `file` ou `folder` (défaut) ;
- **maxEdges** : 1 à 2 000, défaut 800.

En granularité `folder`, les arêtes sont agrégées entre dossiers parents :
`count`, nature dominante (`kinds`) et certitude dominante. La réponse est
bornée et renvoie `hiddenEdges`, `truncated`, `external` (paquets hors carte)
et `unresolved` (imports non résolus).

~~~json
{
  "scope": "overview",
  "granularity": "folder",
  "nodes": [{"id": "d_src", "path": "src", "name": "src", "kind": "folder"}],
  "edges": [{"from": "d_src", "to": "d_include", "kind": "include",
             "certainty": "certain", "count": 2, "resolved": true,
             "kinds": {"include": 1, "implementation": 1}}],
  "totalEdges": 1, "hiddenEdges": 0, "files": 0, "folders": 2,
  "external": 0, "unresolved": 0, "truncated": false
}
~~~

### GET /api/v1/relations/neighborhood?focus=f_...&direction=both&depth=2&maxEdges=1200

- **focus** : identifiant de fichier ou chemin relatif (obligatoire) ;
- **direction** : `out`, `in`, `both` (défaut) ;
- **depth** : 1 à 4, défaut 2 ;
- **maxEdges** : 1 à 2 000, défaut 1 200.

Chaque nœud porte `depth` (0 = focus) et `direct` (distance 1). Les arêtes
conservent `fromPath`, `toPath`, `line`, `certainty`, `confidence` et
`resolutionConfidence`. Le parcours est plafonné à 800 nœuds.

## AI Explain (expérimental, local)

Ces routes pilotent l'explication locale d'un fichier. Le moteur est un
`llama-server` local ; le modèle Qwen3.5-2B Q5_K_M est téléchargé à la demande
depuis Hugging Face. Aucun code n'est envoyé à un service externe.

### GET /api/v1/ai/status

Renvoie l'état du moteur, du modèle, des réglages et du cache :

~~~json
{
  "experimental": true,
  "engine": {"available": true, "external": false, "kind": "llama-server",
             "state": "stopped", "modelLoaded": false, "idleUnloadSeconds": 300},
  "model": {"id": "qwen3.5-2b-q5_k_m", "present": true, "verified": true,
            "size": 1435238656, "expectedSize": 1435238656,
            "download": {"state": "idle", "bytes": 0, "total": 1435238656}},
  "settings": {"temperature": 0.2, "topP": 0.9, "maxTokens": 1400,
               "contextSize": 8192, "threads": 0, "idleUnloadSeconds": 300,
               "runtimePath": ""},
  "cache": {"entries": 2},
  "promptVersion": "ai-explain-v2"
}
~~~

### GET/PUT /api/v1/ai/settings

Lit ou remplace les paramètres d'inférence. Les valeurs sont bornées côté
serveur. Modifier le contexte, les threads ou le chemin du moteur décharge le
serveur courant.

### POST /api/v1/ai/model/download

Démarre le téléchargement du modèle (reprise possible, vérification SHA-256).
Réponse **202** avec l'état de téléchargement. Polling via `/ai/status`.

### POST /api/v1/ai/model/cancel · /delete

Annule le téléchargement ou supprime le modèle local.

### POST /api/v1/ai/engine/start · /stop

Charge ou décharge le moteur local. Sans effet de bord sur les fichiers du
projet.

### POST /api/v1/ai/cache/clear

Vide les explications en cache du projet actif.

### POST /api/v1/ai/explain

Corps : `{"fileId":"f_...","force":false}`. Réponse **`text/event-stream`** :

~~~text
event: meta
data: {"fileId":"f_...","path":"src/main.go","cached":false,"model":"Qwen3.5-2B · Q5_K_M","facts":{...}}

event: token
data: {"text":"## Résumé\n"}

event: done
data: {"fileId":"f_...","cached":false,"durationMs":8421}
~~~

En cas d'erreur, un événement `error` porte un message français. Le cache est
invalidé automatiquement par le hash du contenu, la taille et la date du
fichier.

## Git (lecture seule)

Ces routes décrivent le dépôt Git qui contient le projet actif. Elles
n'exécutent que des commandes de lecture (`rev-parse`, `status`, `diff`,
`log`) sur le binaire `git` local, avec des arguments fixes (jamais de
shell), `--no-pager`, `GIT_OPTIONAL_LOCKS=0`, `GIT_TERMINAL_PROMPT=0`,
`LC_ALL=C` et un délai serveur. Aucun fichier du dépôt n'est modifié et aucun
hook, filtre textconv ou diff externe n'est exécuté. Si `git` est absent, les
routes répondent **501** ; si le dossier n'est pas un dépôt, elles répondent
**200** avec `available: false`.

Le projet peut être un sous-répertoire d'un dépôt : les chemins renvoyés sont
alors relatifs à la racine CodeMap et les fichiers hors projet sont filtrés.
`subdirectory` indique le préfixe du projet dans le worktree.

### GET /api/v1/git/status

Renvoie la branche, le HEAD court, l'upstream, les compteurs ahead/behind et la
liste des fichiers modifiés. Source de vérité :
`git status --porcelain=v2 -z --branch`.

- `status` : `modified`, `added`, `deleted`, `renamed`, `copied`,
  `typechanged`, `untracked` ou `conflicted` ;
- `staged` / `unstaged` distinguent l'index du worktree ; un conflit est
  marqué dans les deux ;
- `indexStatus` / `worktreeStatus` exposent les codes porcelain bruts
  (`M`, `A`, `D`, `R`, `C`, `T`, `U`, `?`) ;
- `oldPath` est fourni pour les renommages et copies ;
- la liste est plafonnée à **20 000** fichiers (`truncated: true` au-delà).

~~~json
{
  "repository": {
    "available": true,
    "branch": "main",
    "head": "5863118a1b2c",
    "upstream": "origin/main",
    "detached": false,
    "shallow": false,
    "ahead": 1,
    "behind": 0,
    "dirty": true,
    "subdirectory": "",
    "updatedAt": "2026-12-07T10:00:00Z"
  },
  "files": [
    {"path": "src/main.ts", "status": "modified", "staged": false, "unstaged": true,
     "indexStatus": ".", "worktreeStatus": "M"},
    {"path": "src/new.ts", "oldPath": "src/old.ts", "status": "renamed",
     "staged": true, "unstaged": false, "indexStatus": "R", "worktreeStatus": "."},
    {"path": "notes.txt", "status": "untracked", "staged": false, "unstaged": true,
     "indexStatus": "", "worktreeStatus": "?"}
  ],
  "total": 3,
  "truncated": false
}
~~~

Dépôt absent :

~~~json
{
  "repository": {"available": false, "detached": false, "shallow": false, "ahead": 0, "behind": 0, "dirty": false, "updatedAt": "2026-12-07T10:00:00Z"},
  "files": [],
  "total": 0,
  "truncated": false
}
~~~

### GET /api/v1/git/file?path=src/main.ts

Diff borné d'un fichier, séparé en worktree (`unstaged`) et index
(`staged`). `path` est obligatoire et doit être un chemin relatif normalisé :
les chemins absolus, `..`, les séparateurs inverses, les lecteurs Windows et
tout `:` (flux/pathspec magic) sont refusés en **400**.

Chaque diff utilise `git diff --no-ext-diff --no-textconv --no-color
--unified=3` (plus `--cached` pour l'index) et est plafonné à **512 Kio** ;
`truncated` indique une coupure. Un fichier non suivi renvoie des diffs
vides. Si `git` est absent : **501**.

~~~json
{
  "available": true,
  "path": "src/main.ts",
  "staged": {"text": "", "bytes": 0, "truncated": false},
  "unstaged": {"text": "diff --git a/src/main.ts b/src/main.ts\n@@ -1,3 +1,4 @@\n-old\n+new\n", "bytes": 83, "truncated": false}
}
~~~

### GET /api/v1/git/commits?limit=20

Derniers commits (du plus récent au plus ancien), avec hash complet, hash
court, sujet, auteur et date ISO 8601. `limit` va de 1 à 50 (20 par défaut).
Un dépôt sans commit renvoie une liste vide, sans erreur.

~~~json
{
  "available": true,
  "limit": 20,
  "commits": [
    {"hash": "5863118a1b2c3d4e5f60718293a4b5c6d7e8f901", "shortHash": "5863118",
     "subject": "fix(release): checkout the tag before creating the release",
     "author": "A. Gonn", "date": "2026-12-06T18:24:11+01:00"}
  ]
}
~~~

## Préférences

### GET /api/preferences
### PUT /api/preferences

Objet clé/valeur JSON, 64 Kio et 64 clés maximum. Utilisé pour **ui.panelOpen** et **ui.camera.{projectId}**. Les valeurs sont fusionnées, jamais remplacées en bloc. Aucun contenu de fichier n'y est stocké.

~~~json
{
  "ui.panelOpen": true,
  "ui.camera.p_287d...": {"x": 9074.7, "y": 6071.1, "zoom": 0.0516}
}
~~~

## WebSocket

**GET /ws** (handshake WebSocket).

Le serveur envoie :

- **hello** : protocole ;
- **project.opened** : résumé du projet ;
- **project.refreshing** : début de réconciliation ;
- **project.refreshed** : nouveau résumé avec revision ;
- **project.files.updated** : **{projectId, revision, nodes}** après write/chmod, sans rechargement de la carte ;
- **project.events** : lot d'événements fsnotify ; 
- **project.error**, **project.watch_error**.

Le frontend recharge l'arbre sur **refreshed**, fusionne les métadonnées sur **files.updated** et réconcilie après reconnexion.

## Codes d'erreur

| Code | Cas |
| --- | --- |
| 400 | paramètre invalide, corps JSON invalide, chemin interdit, exclusions invalides |
| 403 | traversée/symlink refusé, jeton invalide/expiré |
| 404 | projet, nœud ou fichier introuvable/supprimé |
| 409 | aucun projet actif, opération impossible |
| 413 | corps trop volumineux |
| 501 | binaire `git` indisponible sur la machine |
| 503 | base SQLite indisponible |
| 504 | opération expirée |

## Limites de configuration

- **--max-nodes** : 200 000 par défaut (100 à 1 000 000).
- **--max-depth** : 64 par défaut.
- **--max-content-bytes** : 512 Kio par défaut (16 Kio à 16 Mio).
- **--resume** : reprend le dernier projet au démarrage.
- **--open** : ouverture du navigateur.
- L'écoute est refusée hors loopback.
