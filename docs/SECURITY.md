# Sécurité

## Modèle de menace

CodeMap est une application **locale**, mono-utilisateur, sans compte ni réseau
sortant. Le serveur HTTP n'écoute que sur la loopback. Les menaces prises en
compte :

1. un dépôt ou un fichier hostile (chemins, symlinks, noms Unicode, contenu
   piégé) ;
2. une page web ouverte dans le navigateur qui tenterait d'appeler l'API locale ;
3. une requête de recherche ou un filtre destiné à consommer les ressources ou à
   injecter du SQL/FTS ;
4. une fuite d'information via les chemins absolus, les extraits ou les logs.

Hors périmètre : édition de code, exécution de code du dépôt, multi-utilisateur,
synchronisation cloud, plugins.

## Lecture seule

- Le scanner et l'indexeur n'ouvrent les fichiers qu'en lecture.
- Aucune route n'écrit dans le dépôt ouvert.
- Un test vérifie que l'ouverture, l'indexation et la recherche ne modifient pas
  l'arborescence du projet.

## Chemins et liens symboliques

- La racine est canonicalisée (`filepath.EvalSymlinks` + `Abs`).
- Toute lecture repasse par `SecureResolve` : chemin relatif validé, résolution,
  contrôle d'appartenance à la racine, puis `os.SameFile` entre `Lstat` et le
  fichier ouvert pour détecter un remplacement.
- Les traversées (`..`), chemins absolus, lecteurs Windows et composants nuls
  sont rejetés. Les identifiants exposés sont opaques ; aucune route n'accepte de
  chemin absolu.
- Les liens symboliques sortants ne sont pas suivis ; le test API correspondant
  est ignoré sur Windows lorsque la création de symlink exige un privilège.

## Injection et filtres

- Les requêtes FTS sont construites en échappant chaque terme : les opérateurs
  (`OR`, `NEAR`, `*`, `:`, `^`, `-`, parenthèses) sont neutralisés. Les tests
  couvrent ces entrées.
- Le mode regex utilise RE2 (`regexp`), à temps linéaire, avec une longueur de
  requête plafonnée à 256 caractères.
- Les filtres `ext`, `language`, `folder` sont validés ; `folder` passe par
  `ValidateRelative`. Aucune valeur n'est interpolée brute dans le SQL.
- Les extraits sont renvoyés en texte brut avec des marqueurs `[[…]]`, jamais en
  HTML. Le frontend n'utilise pas `dangerouslySetInnerHTML`.

## Ressources

- Requête ≤ 256 caractères, `limit` ≤ 100, `offset` ≤ 1000 pour le contenu.
- Délai serveur de 10 s sur la recherche de contenu, 5 s sur les symboles.
- Graphe : profondeur ≤ 4, 2 000 nœuds, 4 000 arêtes, `truncated` explicite.
- Index : 1 Mio par fichier, budget total paramétrable, contenu plafonné.

## Index local et secrets

L'index FTS stocke une copie plafonnée du contenu texte dans
`<répertoire de données>/codemap-index.db`. Conséquences :

- des secrets présents dans un dépôt (`.env`, clés privées) peuvent être indexés
  localement et apparaître dans la recherche de contenu ;
- l'index n'est jamais envoyé sur le réseau, mais il persiste sur disque ;
- supprimer `codemap-index.db` ou lancer une reconstruction efface ces données ;
- les exclusions par défaut ne couvrent pas tous les fichiers sensibles : il faut
  exclure explicitement les motifs nécessaires dans les projets concernés.

Cette évolution est documentée dans `ARCHITECTURE.md` et `SEARCH.md` ; elle
remplace la promesse antérieure « le contenu n'est jamais stocké ».

## IA locale

- Le modèle est téléchargé depuis une URL HTTPS fixe (Hugging Face) et vérifié
  par taille et SHA-256 avant installation dans le dossier de données CodeMap.
- Le runtime `llama-server` est **fourni avec les archives de release**. Il est
  téléchargé au moment du build depuis les releases officielles
  `ggml-org/llama.cpp`, puis vérifié par taille et SHA-256 avant extraction.
  Le manifeste `scripts/llama-runtime.json` fixe la version (`b13083`), les
  assets et les empreintes ; aucun asset « latest » n'est utilisé.
- Le runtime CUDA fusionne le pack `llama-*-cuda-*` et le pack
  `cudart-llama-*` (NVIDIA CUDA redistributable). Le script échoue si les
  bibliothèques `cudart`/`cublas` manquent : un backend CUDA incomplet n'est
  jamais empaqueté silencieusement.
- L'extraction vérifie qu'aucun chemin d'archive ne sort du dossier temporaire
  (`..`, chemin absolu, lecteur Windows), puis copie uniquement le serveur, les
  bibliothèques partagées et les fichiers de licence. Les liens symboliques sont
  résolus et leur cible doit rester dans l'archive extraite.
- Aucun code du projet n'est envoyé hors de la machine : l'inférence passe par
  un processus `llama-server` lié à `127.0.0.1`. Le runtime ne lit que le modèle
  et le prompt ; il ne reçoit pas le dépôt.
- `--ai-endpoint` n'accepte qu'une URL HTTP loopback ; les URL distantes,
  identifiants, requêtes et fragments sont refusés.
- CodeMap n'exécute **jamais** un binaire, un script ou un hook du projet
  analysé. Le seul binaire lancé est `llama-server`, choisi par la
  configuration, le runtime embarqué ou le `PATH`, jamais par le dépôt.
- Le cache `ai_explanations` stocke le texte des explications et les faits
  statiques dans la base de préférences locale ; il est supprimable et ne
  contient pas une copie complète du fichier.
- Le modèle peut produire des informations fausses. L'interface sépare les
  faits extraits par CodeMap de l'interprétation du modèle et affiche les
  limites de contexte.
- Le modèle Qwen3.5-2B Q5_K_M est distribué sous licence Apache-2.0 ; llama.cpp
  est sous licence MIT. Les fichiers de licence upstream sont inclus dans
  l'archive. Les bibliothèques CUDA sont soumises aux termes de redistribution
  NVIDIA.
- Sous Windows, `llama-server` dépend du Visual C++ Redistributable
  (`VCRUNTIME140*.dll`, `MSVCP140.dll`), non embarqué. macOS n'est pas publié :
  les binaires amont sont signés ad hoc ou non signés et nécessitent une
  re-signature/notarisation avant diffusion.
- Seul linux/amd64 cpu est validé de bout en bout dans l'environnement de
  référence. Les backends GPU, Linux ARM64 et macOS restent **UNVERIFIED**.

## Surface HTTP

- Écoute loopback uniquement, vérification d'origine pour les requêtes mutantes.
- Jetons à usage unique et expiration pour l'ouverture de projet via le sélecteur
  natif ; aucun chemin fourni par le navigateur n'est accepté.
- Corps JSON limités, erreurs stables sans détail SQL.
- Les WebSockets ne diffusent que des métadonnées de projet, jamais de contenu.

## Risques résiduels

- Analyse lexicale non sûre par construction : un fichier peut produire des
  symboles faux, mais cela ne peut pas exécuter de code.
- Déni de service local accidentel possible sur un très gros dépôt (indexation
  initiale) ; l'opération est annulable et reprend par contrôle de mtime.
- Les symlinks ne sont pas testés automatiquement sur Windows sans privilège.
- Le runtime IA est un binaire upstream précompilé : la confiance repose sur
  l'épinglage de version et les SHA-256 du manifeste, pas sur une compilation
  reproductible par CodeMap. Une compromission de l'upstream ou du manifeste se
  propagerait à l'archive.
- Les backends CUDA/Vulkan/Metal et les plateformes non Linux AMD64 n'ont pas
  été exécutés ici ; un défaut de pilote ou de bibliothèque peut apparaître
  chez l'utilisateur.
- Windows exige le Visual C++ Redistributable Microsoft ; macOS nécessiterait
  une signature/notarisation avant publication.
- Pas de signature de code ni de mise à jour automatique.

## Vérifications

Le test d'intégration de l'interface embarquée exige une compilation
frontend préalable (`npm run build`) : un clone neuf ne contient que
`backend/internal/webui/dist/.keep` et le handler répond alors 503.

~~~bash
cd frontend && npm ci && npm run build
cd ../backend
go test ./...
go test -race ./...
go vet ./...
~~~

Les tests de sécurité vivent dans `internal/project/project_test.go`
(`TestValidateRelativeRejectsTraversalAndAbsolutePaths`,
`TestSecureResolveAndSymlinks`) et `internal/httpapi/security_test.go`.
## Mission 009 — durcissement

- **Host allowlist** : toute requête dont le `Host` n'est pas `localhost`,
  `127.0.0.1` ou `[::1]` est refusée (403), ce qui bloque le DNS rebinding
  malgré l'écoute loopback.
- **Origine** : une `Origin` non loopback est refusée (403), y compris pour les
  POST sans corps (`/refresh`, `/index/rebuild`) qui étaient CSRF-ables.
- **En-têtes** : CSP, `X-Content-Type-Options: nosniff`, `Referrer-Policy:
  no-referrer`, `Cross-Origin-Opener-Policy`, `Cross-Origin-Resource-Policy`.
  La CSP autorise `'unsafe-eval'` pour PixiJS ; tous les scripts restent servis
  localement et aucun contenu de projet n'est exécuté comme script.
- **Corps JSON** : `Content-Type` doit être `application/json` pour les routes
  qui décodent un corps ; les POST simples cross-origin sont déjà bloqués par
  l'origine.
- **Délais serveur** : `ReadTimeout` 30 s, `WriteTimeout` 6 min (ouverture de
  projet), `MaxHeaderBytes` 64 Kio, en plus de `ReadHeaderTimeout` et
  `IdleTimeout`.
- **TOCTOU symlink/jonction** : les lectures passent par `os.OpenRoot`, qui
  ouvre le fichier via un handle racine et refuse les évasions, puis
  `os.SameFile` vérifie que le fichier ouvert est celui inspecté.
- **Indexeur** : métadonnées légères, envois ctx-aware (pas de goroutines
  bloquées à l'annulation), arrêt propre, suppression des documents de recherche
  et des symboles quand un fichier devient binaire, vide, trop gros ou illisible.
- **Analyse** : contenu limité à 20 000 lignes, 2 000 symboles et 2 000 imports
  par fichier ; `braceEnd` borné.
- **Recherche** : erreurs de regex renvoyées en 400 ; filtres `folder` échappés
  pour `LIKE` ; recherche de symboles échappée.
- **Graphe** : `focus` borné à 256 caractères et validé ; focus inconnu → 404.
- **Dépendances** : `docs/THIRD_PARTY_NOTICES.md` ajouté et inclus dans les
  archives ; aucune licence GPL/AGPL. `lightningcss` (MPL-2.0) reste un outil de
  build, non lié au runtime.

### Risques résiduels

- Aucune authentification : un processus local peut appeler l'API. Le modèle
  reste « application locale mono-utilisateur ».
- `'unsafe-eval'` est nécessaire à PixiJS ; la CSP ne protège donc pas contre
  une exécution de script injecté si le HTML embarqué était compromis, mais
  aucun contenu utilisateur n'est injecté comme HTML.
- Les tests de liens symboliques Windows restent ignorés sans privilège ; la
  protection repose sur `os.OpenRoot` + `SameFile` et les tests unitaires de
  traversée.
- Les journaux d'indexation peuvent contenir des chemins relatifs, jamais le
  contenu des fichiers.

## Publication des binaires

- La CI ne dispose que de `contents: read`. Seul le job de publication de
  `.github/workflows/release.yml` reçoit `contents: write`, après validation
  du tag et des tests.
- Seul `GITHUB_TOKEN` est utilisé ; aucun token personnel n'est stocké.
- Un tag `vX.Y.Z` doit être atteignable depuis `main` ; le workflow vérifie le
  commit exact et refuse une Release déjà existante.
- Les archives sont construites par un outil local (`backend/cmd/releasepack`)
  à partir d'une liste blanche de fichiers ; aucun source, `node_modules`,
  fichier temporaire ou secret n'est inclus.
- Le runtime IA est récupéré par `scripts/fetch-llama-runtime.mjs` depuis une
  URL HTTPS fixe. Version, assets, tailles et SHA-256 sont figés dans
  `scripts/llama-runtime.json` ; le script vérifie chaque empreinte, refuse une
  archive suspecte ou un `llama-server` manquant, et n'utilise jamais de shell
  interpolé.
- Un fichier `SHA256SUMS` est généré et vérifié avant publication.
- Aucune publication depuis une pull request ; pas de `pull_request_target`.
- Les actions sont épinglées par SHA.
- La signature Authenticode/macOS, la signature GPG/cosign et les attestations
  de provenance ne sont pas implémentées. Voir `docs/RELEASE.md` pour les
  évolutions possibles et la nécessité d'une gestion de clés maintenable.
