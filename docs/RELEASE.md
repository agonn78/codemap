# Publication d'une version

Ce document décrit la chaîne de publication de CodeMap. Elle est utilisée pour
les releases `v0.1.0`, `v0.1.1`, `v0.1.2`, `v0.1.3` et `v0.1.4`.

## Principe

- **CI** (`.github/workflows/ci.yml`) : validation sur pull requests, `main` et
  branches de développement. Elle teste, construit l'interface et compile les
  binaires ; elle ne publie rien.
- **Release** (`.github/workflows/release.yml`) : déclenchée par un tag
  `vX.Y.Z` (ou manuellement avec un tag explicite). Elle revalide le tag, exécute les
  tests, construit les plateformes publiées, vérifie leur démarrage, produit
  archives et sommes SHA256, puis crée une GitHub Release.

Le tag est la **seule source de vérité** de la version. Les versions de
`frontend/package.json` et les valeurs par défaut du code ne servent pas à
nommer une release.

## Plateformes publiées

| Cible | Archive | Backends IA inclus | Exécution validée |
| --- | --- | --- | --- |
| Windows AMD64 | `codemap-windows-amd64.zip` | cpu, vulkan, cuda 12.4 + cudart | runner `windows-latest` |
| Linux AMD64 | `codemap-linux-amd64.tar.gz` | cpu, vulkan, cuda 13.5 + cudart | runner `ubuntu-latest` |

La CI compile aussi `linux/arm64`, `darwin/arm64` et `darwin/amd64`, mais ces
cibles ne sont pas publiées : elles ne sont pas exécutées sur un runner natif,
et macOS n'est pas signé/notarisé. Ne pas annoncer une plateforme comme
« supportée » sur la seule base d'une compilation croisée.

Le runtime `llama-server` upstream est épinglé sur la pré-release nightly
**`b13083`** de `ggml-org/llama.cpp`. Ce n'est pas la dernière version stable :
`v1.1.1` pointe sur `b12977`, sans binaires. Le manifeste
`scripts/llama-runtime.json` fixe les assets, tailles et SHA-256.

## Métadonnées injectées

Le binaire embarque :

- `Version` : version du tag, sans le `v` (ex. `0.1.0`) ;
- `Commit` : SHA complet du commit source ;
- `BuildDate` : date UTC de compilation.

Elles sont injectées par `-ldflags -X` dans
`backend/internal/config`, exposées par `GET /api/health` et dans le journal de
démarrage. La **version** est affichée dans la barre supérieure de l'interface ;
le commit et la date restent consultables via `/api/health`. Une archive
contient aussi un fichier `VERSION` avec ces informations.

## Runtime IA et taille des archives

Le job `build` télécharge, pour chaque plateforme publiée, tous les backends
déclarés dans le manifeste :

~~~bash
node scripts/fetch-llama-runtime.mjs \
  --os linux --arch amd64 --all --out dist/ai-runtime
~~~

~~~powershell
node scripts/fetch-llama-runtime.mjs `
  --os windows --arch amd64 --all --out dist/ai-runtime
~~~

`releasepack` reçoit ensuite `-runtime-dir ../dist/ai-runtime` et copie le
contenu sous `runtime/<backend>/`. Le job a un timeout de **90 minutes** : les
packs CUDA sont lourds et le backend CUDA fusionne deux assets
(`llama-*-cuda-*` + `cudart-llama-*`).

Ordres de grandeur mesurés le 2026-12-08 :

| Cible | Téléchargement runtime | Installé | Archive compressée |
| --- | ---: | ---: | ---: |
| linux/amd64 cpu | 22,7 Mio | 79,9 Mio | ~30 Mio |
| linux/amd64 vulkan | 35,0 Mio | 120,5 Mio | — |
| linux/amd64 cuda | 223,4 + 423,5 Mio | 894,5 Mio | — |
| linux/amd64 complet | ~705 Mio | ~1,1 Gio | **742 Mio** (mesure locale) |
| windows/amd64 cuda | 359,4 + 373,3 Mio | 1,3 Gio | **795 Mio** (cuda seul) |

Les archives de release sont donc passées de quelques dizaines de Mio à
plusieurs centaines de Mio. Une archive Windows complète (cpu + vulkan + cuda)
n'a pas été mesurée ici mais dépasse 800 Mio. Le backend CPU reste la base
légère ; un build local peut utiliser `--backend cpu`. Ne pas retirer
silencieusement `cudart` ou `vulkan` d'une release publiée : si le contenu
change, le documenter et mettre à jour les vérifications.

Vérifications attendues dans les archives :

- `runtime/cpu/llama-server` (ou `.exe`) ;
- `runtime/vulkan/llama-server` et au moins une bibliothèque partagée ;
- `runtime/cuda/llama-server`, `libggml-cuda` / `ggml-cuda.dll`, et
  `libcudart`/`cublas` (Linux) ou `cudart64_*`/`cublas64_*` (Windows) ;
- les fichiers `LICENSE` / `LICENSE-LLVM-OpenMP` copiés par le script.

## Préparer une release

1. Vérifier que `main` est à jour, que l'arbre est propre et que la CI est verte.
2. Exécuter localement la porte de validation :

   ~~~bash
   cd frontend
   npm ci
   npm run typecheck
   npm test
   npm run build
   cd ../backend
   go test -count=1 ./...
   go vet ./...
   ~~~

3. Vérifier que `backend/internal/webui/dist/index.html` existe et que
   `backend/internal/webui/dist/.keep` a été restauré.
4. Choisir une version Semantic Versioning :
   - `0.1.0` : première version distribuable ;
   - `0.2.0` : nouvelle fonctionnalité significative ;
   - `0.1.1` : correctif ;
   - `0.1.2` : nouvelle fonctionnalité rétrocompatible ;
   - `0.1.3` : observatory, relations, IA locale, typographie ;
   - `0.1.4` : moteur IA natif embarqué, UI premium, LOD progressif ;
   - `1.0.0` : première version stable.
5. Créer le tag annoté et le pousser :

   ~~~bash
   git switch main
   git pull --ff-only
   git tag -a v0.1.0 -m "CodeMap 0.1.0"
   git push origin v0.1.0
   ~~~

   Le tag doit pointer sur un commit **atteignable depuis `main`**. Un tag sur
   une branche non fusionnée est refusé par le workflow.

## Dry-run sans publication

Deux possibilités :

1. **Actions → release → Run workflow** :
   - avec un tag existant (`v0.1.1`) : valide le tag, teste, construit et
     **publie** la Release ;
   - **sans tag** (champ vide) : compile et empaquette le commit courant avec
     la version de test `0.0.0-dryrun.<hash>`, sans publier.
   Dans les deux cas, les tests, le build, les archives, les sommes SHA256,
   les notes et l'artefact `release-assets` (archives + `SHA256SUMS` + notes)
   sont produits.
2. En ligne de commande, si GitHub CLI est installé et authentifié :

   ~~~bash
   gh workflow run release.yml -f tag=v0.1.1   # publie la release du tag
   gh workflow run release.yml                  # dry-run sans tag
   gh run list --workflow release.yml
   gh run watch
   ~~~

Un dispatch **sans tag** reste un dry-run. Un dispatch avec un tag explicite,
ou un push de tag `vX.Y.Z`, publie. Le tag doit exister, pointer sur le commit
attendu et être atteignable depuis `main`.

Un dry-run sans tag ne valide pas la règle « tag atteignable depuis main » ;
il sert à tester la compilation, les archives, les sommes et les smoke tests.
Pour tester sans tag en local, utiliser aussi la CI et les scripts :

~~~bash
pwsh -File scripts/build.ps1 -Version dev        # Windows
./scripts/build.sh dev                            # Linux/macOS
~~~

## Ce que fait le workflow Release

1. Checkout exact du tag, avec l'historique complet.
2. Vérification du format `vX.Y.Z`, de l'existence du tag, du commit checkouté
   et de son appartenance à `main`.
3. Refus si la Release existe déjà (sur un push de tag).
4. Tests frontend, build de l'interface, tests Go, `go vet`, `go test -race`.
5. Construction native Windows AMD64 et Linux AMD64 avec le frontend embarqué.
6. Téléchargement et vérification SHA-256 du runtime IA (cpu + vulkan + cuda,
   avec `cudart` pour CUDA) via `scripts/fetch-llama-runtime.mjs --all`.
7. Démarrage réel du binaire sur chaque runner et vérification de
   `/api/health`, de la version, du commit, de la date et de l'interface
   embarquée (pas le fallback 503).
8. Empaquetage avec `-runtime-dir`, création des archives et de leurs sommes
   SHA256, vérification de la présence de `runtime/cpu`, `runtime/vulkan` et
   `runtime/cuda` (dont les bibliothèques CUDA).
9. Vérification des sommes, génération des notes depuis les commits, création
   d'un **brouillon** de Release, upload des assets, puis publication.

Une Release n'est publiée que si toutes les étapes précédentes réussissent.

## Assets d'une Release

- `codemap-windows-amd64.zip`
- `codemap-linux-amd64.tar.gz`
- `SHA256SUMS`

Chaque archive contient le binaire, `README.md`, `LICENSE`,
`THIRD_PARTY_NOTICES.md`, `INSTALLATION.md`, `VERSION`, un dossier `docs/`
avec la documentation et les captures, et un dossier `runtime/` avec les
backends IA (`cpu`, `vulkan`, `cuda`). Le nom de l'archive ne contient pas le
numéro de version : la version est dans le tag, la Release et le fichier
`VERSION`.

Le poids des assets est dominé par CUDA : une archive Linux complète mesure
environ 742 Mio. Prévoir un espace disque suffisant sur le runner et lors du
téléchargement. La limite GitHub par asset de release (2 Gio) reste respectée
pour les mesures connues, mais Windows + CUDA doit être vérifié à chaque
changement majeur de version upstream.

## Runtime IA : licences et limites

- llama.cpp / `llama-server` : MIT ; les fichiers `LICENSE` upstream sont
  copiés dans chaque dossier de backend.
- `LICENSE-LLVM-OpenMP` : Apache-2.0 avec exceptions LLVM, copié s'il est
  présent.
- CUDA Runtime (`cudart`, `cublas`, `cublasLt`) : redistribué par NVIDIA selon
  les termes du CUDA Toolkit EULA / NVIDIA CUDA redistributable, via l'asset
  upstream `cudart-llama-*`.
- Vulkan et Metal utilisent les pilotes/API du système ; aucun runtime complet
  n'est embarqué.
- Le modèle Qwen n'est pas dans l'archive et reste téléchargé à la demande.
- Windows dépend du Microsoft Visual C++ Redistributable
  (`VCRUNTIME140*.dll`, `MSVCP140.dll`), non embarqué pour des raisons de
  licence. Ce point est **non vérifié** sur une installation minimale.
- macOS : binaire arm64 signé ad hoc, x64 non signé, minimum 13.3. Les archives
  CodeMap ne sont ni signées ni notarisées et macOS n'est pas publié.
- Seul linux/amd64 cpu est exécuté et validé dans l'environnement de référence.
  Les backends GPU et les autres plateformes restent **UNVERIFIED**.

## Notes de version

`scripts/release-notes.sh` génère automatiquement :

- le tag et le commit source ;
- la date de compilation ;
- la liste des commits depuis le tag précédent (sans les merges) ;
- les plateformes publiées ;
- les instructions d'installation et de vérification SHA256 ;
- les limitations connues (binaires non signés, pas de macOS publié, etc.).

Les notes ne contiennent ni secret, ni chemin personnel, ni contenu de projet.
Les labels de pull requests ne sont pas utilisés pour catégoriser les notes ;
cette possibilité pourra être ajoutée via `.github/release.yml` si le dépôt
adopte ces labels.

## Vérifier une Release

~~~bash
sha256sum -c SHA256SUMS
~~~

Sous Windows, comparer `Get-FileHash -Algorithm SHA256` avec `SHA256SUMS`.
Voir `docs/INSTALLATION.md` pour l'extraction, le démarrage, la mise à jour et
le retour arrière.

## En cas d'échec

- Le workflow s'arrête avant la publication : corriger la cause et relancer le
  run.
- Si un **brouillon** de Release existe après un échec, le supprimer depuis
  l'interface GitHub ou avec `gh release delete <tag> --yes`, puis relancer.
- Ne jamais déplacer un tag publié ni réécrire l'historique. En cas de défaut
  après publication, livrer une nouvelle version corrective (`vX.Y.Z+1`) et
  documenter la limitation.
- Ne jamais utiliser `continue-on-error`, supprimer un test ou désactiver un job
  pour obtenir une publication.
- `releasepack` fixe les dates des entrées d'archive, mais `BuildDate` est
  l'heure réelle de compilation : deux compilations du même commit ne sont pas
  bit-identiques. Pour des archives strictement reproductibles, il faudrait
  dériver `BuildDate` d'une source figée (`SOURCE_DATE_EPOCH` ou date du
  commit), ce qui n'est pas encore le cas.

## Sécurité

- `permissions: contents: read` au niveau workflow ; seul le job `publish`
  reçoit `contents: write`.
- Aucun PAT : seul `GITHUB_TOKEN` est utilisé.
- Aucune publication depuis une pull request ; le job `publish` exige un push
  de tag.
- Pas de `pull_request_target`.
- Les actions sont épinglées par SHA (avec commentaire de version).
- Les tags sont validés avant tout build.
- Le job de publication utilise l'environnement GitHub `release` ; le
  configurer avec des reviewers obligatoires et une restriction aux tags
  `v*` dans les paramètres du dépôt.
- Les commandes shell utilisent des variables d'environnement citées, jamais
  une interpolation directe de données non fiables.
- Le runtime IA est téléchargé depuis une URL HTTPS fixe, avec taille et
  SHA-256 imposées par `scripts/llama-runtime.json` ; l'extraction valide les
  chemins d'archive et échoue si `llama-server` manque. Aucune commande n'est
  construite par interpolation shell.
- Aucun secret n'est copié dans les archives ou les logs.
- Pas de signature cryptographique pour l'instant. Évolutions possibles :
  Authenticode (Windows), notarisation Apple, signature GPG des sommes, ou
  attestations de provenance GitHub. Ces solutions nécessitent une clé et une
  procédure de rotation maintenables ; elles ne sont pas implémentées.

## GitHub Packages et conteneurs

Hors périmètre de cette version. Évolutions possibles, sans obligation :

- image OCI/Docker publiée dans GitHub Container Registry ;
- paquets `.deb`/`.rpm` ou AppImage ;
- MSI/NSIS Windows, DMG macOS ;
- registre de distribution interne.

Ces ajouts ne doivent pas rendre Docker ou un compte cloud obligatoire pour
l'utilisateur final. CodeMap reste un binaire local, offline-first.

## Retour à une version précédente

Conserver les anciennes archives et le fichier `VERSION`. Remplacer le binaire
par celui d'une release antérieure après avoir sauvegardé le répertoire de
données. Si le schéma SQLite a évolué, restaurer la sauvegarde ou repartir d'une
base neuve ; aucune migration descendante automatique n'est garantie.