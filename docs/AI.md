# AI Explain — explication locale du code

**Statut : expérimental.** Fonctionnalité locale, désactivable dans la
configuration. Elle ne modifie jamais le projet et n'exécute jamais son code.

## Objectif

Depuis un fichier sélectionné, CodeMap peut produire une explication structurée
en français : résumé, fonctionnement, responsabilités, dépendances,
architecture et points importants. Le modèle est un petit modèle local, choisi
pour rester utilisable sur un ordinateur de développement sans GPU dédié.

## Modèle

- Dépôt : `unsloth/Qwen3.5-2B-GGUF`
- Fichier : `Qwen3.5-2B-Q5_K_M.gguf`
- Taille : **1 435 238 656 octets** (environ 1,34 Gio)
- SHA-256 : `1885b3a9195f8cc09da9a7a7a75afdc1e8d5cbf9fc4a499c3961dddea37098ac`
- Licence : Apache-2.0 (voir la carte du modèle)

Le modèle est téléchargé à la demande depuis Hugging Face, une seule fois. Le
téléchargement est repris si un fichier `.part` existe déjà, puis vérifié par
taille et SHA-256 avant installation. Il est stocké hors du dépôt, dans le
dossier de données de CodeMap :

~~~text
<dossier de données>/models/Qwen3.5-2B-Q5_K_M.gguf
<dossier de données>/models/Qwen3.5-2B-Q5_K_M.gguf.sha256
~~~

Une fois présent, le modèle fonctionne sans Internet. Le modèle n'est **pas**
inclus dans les archives de release : seuls le binaire `llama-server` et ses
bibliothèques le sont.

## Runtime d'inférence embarqué

CodeMap ne lie pas llama.cpp en CGO. Les archives de release contiennent un
binaire **`llama-server`** (llama.cpp) et ses bibliothèques partagées, exécuté
comme processus enfant. Le runtime est rangé dans l'archive sous
`runtime/<backend>/` :

~~~text
codemap-linux-amd64/
├── codemap
└── runtime/
    ├── cpu/      llama-server, libggml*, libllama*, LICENSE
    ├── vulkan/   llama-server, libggml-vulkan.so, ...
    └── cuda/     llama-server, libggml-cuda.so, libcudart.so.13,
                  libcublas.so.13, libcublasLt.so.13, ...
~~~

Le backend CUDA est livré en **deux assets upstream fusionnés** : le pack
`llama-b13083-bin-*-cuda-*` (serveur et noyaux `libggml-cuda`) et le pack
`cudart-llama-*` (`cudart`, `cublas`, `cublasLt`). Sans le second, le backend
CUDA ne peut pas se charger ; `scripts/fetch-llama-runtime.mjs` refuse donc de
produire un dossier CUDA sans ces bibliothèques.

### Recherche du binaire

L'ordre effectif est celui de `backend/internal/ai/runtime.go` :

1. chemin configuré dans le panneau IA (`settings.RuntimePath`), puis
   `--ai-runtime` ;
2. `<données>/runtime/<backend>/llama-server` ;
3. `<données>/runtime/llama-server` ;
4. `<dossier du binaire codemap>/runtime/<backend>/llama-server` — c'est
   l'emplacement des archives de release ;
5. `<dossier du binaire codemap>/runtime/llama-server` ;
6. `llama-server` trouvé dans le `PATH` (compatibilité avec une installation
   existante).

En mode `auto`, le backend recommandé par la détection matérielle est essayé
d'abord, puis `cpu`. Le dossier du runtime est ajouté à `LD_LIBRARY_PATH`
(Linux), `DYLD_LIBRARY_PATH` (macOS) ou `PATH` (Windows) pour que les
bibliothèques voisines soient trouvées. Aucun chemin absolu du navigateur n'est
accepté.

Le serveur est démarré à la demande avec un port loopback libre, le modèle, la
taille de contexte et éventuellement le nombre de threads. CodeMap attend
`/health`, puis interroge l'API OpenAI locale `/v1/chat/completions` en
streaming. Le modèle est déchargé automatiquement après une période d'inactivité
(300 s par défaut, réglable, 0 = jamais), ou manuellement depuis le panneau.

### Version upstream épinglée

Le runtime est épinglé sur la pré-release nightly **`b13083`** de
`ggml-org/llama.cpp` (vérifiée le 2026-12-08). Ce n'est pas la dernière version
stable : le tag semver `v1.1.1` pointe sur `b12977`, qui ne publie pas de
binaires. CodeMap choisit donc un build nightly précis, reproductible et vérifié
par empreinte. Le manifeste `scripts/llama-runtime.json` est la source de vérité
des assets, tailles et SHA-256.

### Assets par plateforme et backend

Téléchargements officiels :
`https://github.com/ggml-org/llama.cpp/releases/download/b13083/<asset>`.

| Plateforme | Backend | Asset | Octets | SHA-256 |
| --- | --- | --- | ---: | --- |
| windows/amd64 | cpu | `llama-b13083-bin-win-cpu-x64.zip` | 25 643 868 | `0401bb6f108bbeec905d55883cf9406cf2407edbb7220ed6f8f74811388b304c` |
| windows/amd64 | vulkan | `llama-b13083-bin-win-vulkan-x64.zip` | 38 726 315 | `2481f9c9d63a03bbc9c0a116843f3e1ba5e4fb27472464f43def80b871728755` |
| windows/amd64 | cuda | `llama-b13083-bin-win-cuda-12.4-x64.zip` | 376 892 152 | `ff1ba7047d7f8ddb5202994015cbc740a64d1b2d17bca96d945b732a0020f4ab` |
| windows/amd64 | cuda (runtime) | `cudart-llama-bin-win-cuda-12.4-x64.zip` | 391 443 627 | `8c79a9b226de4b3cacfd1f83d24f962d0773be79f1e7b75c6af4ded7e32ae1d6` |
| linux/amd64 | cpu | `llama-b13083-bin-ubuntu-x64.tar.gz` | 23 838 355 | `2616602ba94944dd0e00bcf740cea3ab6547a2dcc60879168c27993e64caf78d` |
| linux/amd64 | vulkan | `llama-b13083-bin-ubuntu-vulkan-x64.tar.gz` | 36 648 062 | `ca9377735a47468e48e623e1ad3f7c5c87fb19f22884d73f75d131591e118a64` |
| linux/amd64 | cuda | `llama-b13083-bin-ubuntu-cuda-13.5-x64.tar.gz` | 234 231 721 | `5e387655642c9fba9d7c3b54931aaf9f5db0f92b6a3063338bba5831234956bf` |
| linux/amd64 | cuda (runtime) | `cudart-llama-b13083-bin-ubuntu-cuda-13.5-x64.tar.gz` | 444 078 819 | `1dc1e65067f663dcfe8d20a75d72eb23504ccde8064da67d1c980a910725a242` |
| linux/arm64 | cpu | `llama-b13083-bin-ubuntu-arm64.tar.gz` | 19 373 432 | `758c671e27382365b5aeaf48861043a2e3ad7b7d5c3c254ba595d8a2a75d62a7` |
| linux/arm64 | vulkan | `llama-b13083-bin-ubuntu-vulkan-arm64.tar.gz` | 29 399 287 | `5c63889f097140caba725eac73a248c5832efaae0e44689950eb37d53065ec70` |
| darwin/arm64 | metal | `llama-b13083-bin-macos-arm64.tar.gz` | 17 239 474 | `b80b74810e85e8164d528191fe5e9f0ea1dc2763e4dedd7baed7887219254f09` |
| darwin/amd64 | cpu | `llama-b13083-bin-macos-x64.tar.gz` | 12 818 078 | `06327c7060f187ee591919c2081d2a4840bf589af25f7480bdeb5bf49cf89486` |

Les empreintes `cudart` et `llama-b13083-bin-ubuntu-vulkan-arm64` proviennent de
l'API GitHub des releases. Tous les assets téléchargés dans cet environnement
ont été vérifiés octet par octet (taille et SHA-256) : linux/amd64
cpu/vulkan/cuda, windows/amd64 cuda et darwin/arm64 metal.

Tailles installées mesurées (fichiers copiés, non compressés) :

| Cible | Backend | Fichiers | Taille |
| --- | --- | ---: | ---: |
| linux/amd64 | cpu | 40 | 79,9 Mio |
| linux/amd64 | vulkan | 41 | 120,5 Mio |
| linux/amd64 | cuda (avec cudart) | 44 | 894,5 Mio |
| windows/amd64 | cuda (avec cudart) | 35 | 1,3 Gio |
| darwin/arm64 | metal | 37 | 79,1 Mio |

L'archive `codemap-linux-amd64.tar.gz` complète (cpu + vulkan + cuda, binaire
factice) mesure **742 Mio** compressée. Une archive Windows avec CUDA seul
mesure **795 Mio** ; l'archive Windows complète (cpu + vulkan + cuda) n'a pas
été mesurée ici mais dépassera 800 Mio. Les archives de release deviennent donc
beaucoup plus lourdes qu'avant ; voir `docs/RELEASE.md`. Le backend CPU reste la
base légère (~80 Mio installés). Pour un build local sans CUDA, utiliser
`--backend cpu` ou `CODEMAP_AI_RUNTIME_DIR` avec un seul backend.

### Licences et contraintes plateforme

- **llama.cpp / llama-server** : MIT. Les fichiers `LICENSE` / `NOTICE`
  présents dans les assets upstream sont copiés à côté du binaire.
- **LLVM OpenMP** : `LICENSE-LLVM-OpenMP` est fourni par certains assets
  Windows (Apache-2.0 avec exceptions LLVM) et copié tel quel.
- **CUDA Runtime** (`cudart`, `cublas`, `cublasLt`) : redistribués par NVIDIA
  sous les termes du CUDA Toolkit EULA / NVIDIA CUDA redistributable. Ils sont
  issus du pack upstream `cudart-llama-*`, pas d'une installation locale.
- **Vulkan** : `libggml-vulkan.so` / `ggml-vulkan.dll` charge le loader et le
  pilote Vulkan du système ; aucun runtime Vulkan complet n'est embarqué.
- **Metal** : fourni par macOS ; le build macOS de llama.cpp l'inclut.
- **Modèle Qwen3.5-2B** : Apache-2.0 selon la carte du modèle, téléchargé
  séparément, non inclus dans l'archive.

Contraintes connues :

- **Windows** : les binaires officiels importent `VCRUNTIME140*.dll` et
  `MSVCP140.dll` mais ne les livrent pas. Le runtime Microsoft Visual C++
  Redistributable doit être présent (souvent déjà installé). CodeMap ne
  redistribue pas ces DLL Microsoft ; ce point est **non vérifié** sur une
  installation Windows minimale.
- **CUDA** : un pilote NVIDIA compatible est requis. Le pack Linux utilise
  CUDA 13.5, qui abandonne les GPU antérieurs à Turing. Le pack Windows utilise
  CUDA 12.4 pour une meilleure compatibilité pilote/GPU. Aucun de ces backends
  n'a été exécuté sur GPU dans cet environnement.
- **macOS** : le binaire arm64 upstream est signé ad hoc et le binaire x64 est
  non signé ; macOS 13.3 minimum pour arm64. Les archives CodeMap ne sont ni
  signées ni notarisées. macOS n'est pas publié ; une re-signature Developer ID
  et une notarisation sont nécessaires avant diffusion.
- **Linux ARM64** : compilé et empaqueté en CI, non publié et non exécuté ici.

### Backends vérifiés

| Backend | Téléchargé et SHA-256 vérifié | Exécuté |
| --- | --- | --- |
| linux/amd64 cpu | oui | oui (`llama-server --version`) |
| linux/amd64 vulkan | oui | non (pas de GPU Vulkan testé) |
| linux/amd64 cuda | oui (runtime + cudart fusionnés) | non (pas de GPU CUDA) |
| windows/amd64 cuda | oui (runtime + cudart fusionnés) | non (pas de runner Windows ici) |
| darwin/arm64 metal | oui | non (binaire Mach-O arm64 inspecté, pas exécuté) |
| linux/arm64, darwin/amd64, windows cpu/vulkan | non | non |

Seul **linux/amd64 cpu** est validé de bout en bout dans cet environnement. Les
autres entrées restent **UNVERIFIED** jusqu'à un test sur matériel natif.

### Développement et builds source

Un build depuis les sources peut pointer vers un runtime déjà extrait :

~~~bash
# Archive de release ou dossier produit par le script de fetch
codemap --ai-runtime=/chemin/vers/runtime/cpu/llama-server
codemap --ai-model=/chemin/vers/modele.gguf
codemap --ai-idle=10m
# Serveur déjà lancé, pour utilisateurs avancés et tests :
codemap --ai-endpoint=http://127.0.0.1:8081
~~~

`CODEMAP_AI_RUNTIME_DIR` est transmis à `releasepack` par `scripts/build.sh` et
`scripts/build.ps1` ; il doit pointer vers le dossier qui contient les
sous-dossiers `cpu/`, `vulkan/`, `cuda/` ou `metal/`. Voir `docs/BUILD.md`.

`--ai-endpoint` est refusé s'il ne s'agit pas d'une URL HTTP loopback.

## Flux d'une explication

1. CodeMap lit le fichier via le lecteur sécurisé existant (24 Kio maximum),
   sans écriture ni exécution.
2. Il rassemble les faits statiques déjà indexés : langage, taille, symboles,
   imports, dépendances et projet.
3. Il cherche dans le cache local une réponse pour le même contenu, le même
   modèle et la même version de prompt.
4. En cas de miss, il démarre le moteur si nécessaire, envoie le prompt et
   relaie les tokens en SSE jusqu'à l'interface.
5. Le résultat final est mis en cache. Toute modification du fichier change la
   clé de contenu et invalide donc automatiquement l'ancienne réponse.

Le prompt système interdit d'inventer des fichiers, symboles ou comportements,
demande de signaler les limites du contexte, et impose une structure en
sections. Le raisonnement interne de Qwen est désactivé
(`enable_thinking: false`) pour éviter qu'il consomme le budget de tokens et
coupe la réponse visible. Si la limite est atteinte malgré tout, une note
l'indique explicitement dans le résultat. Les faits statiques sont affichés
séparément dans l'interface sous « Faits détectés par CodeMap » ; le texte du
modèle est présenté comme une interprétation.

## API

| Méthode | Route | Rôle |
| --- | --- | --- |
| GET | `/api/v1/ai/status` | Modèle, moteur, réglages, cache |
| GET/PUT | `/api/v1/ai/settings` | Paramètres d'inférence |
| POST | `/api/v1/ai/model/download` | Téléchargement du modèle |
| POST | `/api/v1/ai/model/cancel` | Annulation |
| POST | `/api/v1/ai/model/delete` | Suppression locale |
| POST | `/api/v1/ai/engine/start` | Chargement du moteur |
| POST | `/api/v1/ai/engine/stop` | Déchargement |
| POST | `/api/v1/ai/cache/clear` | Vidage du cache du projet |
| POST | `/api/v1/ai/explain` | Flux SSE : meta, token, done, error |

Le cache est stocké dans la base de préférences locale, table
`ai_explanations`. La clé inclut projet, fichier, hash du contenu, taille,
date, modèle et version de prompt.

## Réglages

- backend (`auto`, `cpu`, `cuda`, `vulkan`, `metal`) ;
- température (0 à 2, défaut 0,2) ;
- top-p (0,05 à 1, défaut 0,9) ;
- tokens maximum (128 à 2 048, défaut 1 400) ;
- taille de contexte (2 048 à 32 768, défaut 8 192) ;
- threads (0 = automatique) ;
- déchargement automatique après inactivité ;
- chemin de `llama-server`.

Modifier le backend, le contexte, les threads ou le chemin du moteur arrête le
serveur courant ; il sera relancé à la prochaine analyse.

## Sécurité et vie privée

- Aucun code n'est envoyé à un service externe.
- Aucune télémétrie.
- Le téléchargement du modèle utilise une URL HTTPS fixe et vérifie le
  SHA-256 attendu.
- Le runtime est téléchargé depuis une URL HTTPS fixe, vérifié par taille et
  SHA-256, puis extrait avec des contrôles de chemins. Voir
  `docs/SECURITY.md`.
- Les fichiers sont lus via la couche sécurisée du projet, en lecture seule.
- Le serveur d'inférence est un processus local sur `127.0.0.1` uniquement.
- Aucune exécution du code analysé.
- Le cache peut contenir le texte des explications (pas le code complet) et
  reste local, reconstructible et supprimable.

## Limites assumées

- Le modèle peut se tromper ou rester superficiel ; l'interface distingue les
  faits statiques de l'interprétation.
- Le contexte envoyé est plafonné à 24 Kio de fichier ; les gros fichiers sont
  tronqués et signalés.
- Aucun graphe d'appels de fonctions n'est encore fourni.
- La précision dépend de l'indexation CodeMap (symboles/imports) et du bon
  fonctionnement de `llama-server`.
- Le runtime est fourni par CodeMap, mais son exécution dépend du système :
  pilote NVIDIA pour CUDA, pilote Vulkan pour Vulkan, version macOS récente pour
  Metal, runtime Visual C++ sous Windows.
- Les backends autres que linux/amd64 cpu ne sont pas validés de bout en bout
  dans cet environnement.
- Les archives de release sont volumineuses à cause des packs CUDA
  (plusieurs centaines de Mio compressés).
- Une seule analyse est générée à la fois par instance.
- Les temps de réponse dépendent du CPU/GPU et de la taille du modèle.

## Validation

- tests backend : prompt, faits, cache, invalidation, réglages, streaming avec
  un faux serveur OpenAI local ;
- tests frontend : parseur SSE, rendu Markdown ;
- test E2E : sélection d'un fichier, panneau, faits, cache, relance ;
- audit axe du panneau AI Explain ;
- serveur llama-server factice pour les tests E2E, sans modèle de 1,34 Gio ;
- `scripts/fetch-llama-runtime.mjs --dry-run` pour chaque cible CI ;
- téléchargement réel linux/amd64 cpu, vérification SHA-256 et exécution de
  `llama-server --version` ;
- **inférence réelle** linux/amd64 CPU avec le modèle Qwen3.5-2B Q5_K_M :
  chargement ≈ 0,59 s, prompt ≈ 185 tokens/s, génération ≈ 24,4 tokens/s,
  TTFT ≈ 14,5 s pour ≈ 2 000 tokens de prompt, RSS ≈ 1,73 Go ;
- `go test ./cmd/releasepack` et archive de test contenant
  `runtime/cpu/llama-server`.
