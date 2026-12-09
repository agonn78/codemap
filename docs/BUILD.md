# Build et distribution

## Prérequis

- Go 1.27+ (voir `backend/go.mod`).
- Node.js 22.12+ et npm 10+ (Vitest 5 l'exige).
- Aucun compilateur C pour le binaire de production : SQLite utilise
  `modernc.org/sqlite` (pur Go), le binaire reste unique et se compile en
  cross-compilation.
- `go test -race` sous Linux nécessite en revanche cgo et un compilateur C
  (`gcc`), fourni par le runner GitHub ; ce n'est pas requis pour publier.

## Build portable

Windows (PowerShell 7 `pwsh`, ou `powershell.exe -File` avec Windows PowerShell) :

~~~powershell
pwsh -File scripts/build.ps1
pwsh -File scripts/build.ps1 -Version v0.1.0
pwsh -File scripts/build.ps1 -SkipFrontend -NoArchive
~~~

Linux/macOS :

~~~bash
./scripts/build.sh
./scripts/build.sh v0.1.0
~~~

Les scripts :

1. construisent l'interface (`npm ci`, puis `npm run build`) ;
2. restaurent `backend/internal/webui/dist/.keep` (Vite vide le dossier) ;
3. compilent `backend/cmd/codemap` avec `-trimpath`, `-buildvcs=false` et
   `-ldflags` (version, commit, date de compilation) ;
4. produisent `dist/codemap[-.exe]`, puis une archive portable via
   `backend/cmd/releasepack` : `codemap-windows-amd64.zip` ou
   `codemap-linux-amd64.tar.gz`, avec le binaire, `README.md`, `LICENSE`,
   `THIRD_PARTY_NOTICES.md`, `INSTALLATION.md` et `VERSION`, plus un fichier
   `.sha256` ;
5. si `CODEMAP_AI_RUNTIME_DIR` est défini, ajoutent `-runtime-dir` à
   `releasepack`. Le contenu du dossier est copié sous `runtime/` dans
   l'archive.

L'interface est embarquée via `embed.FS` : le binaire est autonome, écoute
uniquement sur la loopback et ne nécessite aucun serveur web externe.

## Runtime IA embarqué

Les releases publient un runtime `llama-server` (llama.cpp) pour AI Explain.
Le runtime n'est pas compilé par CodeMap : `scripts/fetch-llama-runtime.mjs`
télécharge les assets officiels épinglés dans `scripts/llama-runtime.json`,
vérifie leur taille et leur SHA-256, puis copie le strict nécessaire
(`llama-server`, bibliothèques partagées, runtime CUDA et fichiers de licence)
dans `<out>/<backend>/`.

Prévisualiser sans télécharger :

~~~bash
node scripts/fetch-llama-runtime.mjs \
  --os linux --arch amd64 --all --out dist/ai-runtime --dry-run
~~~

Télécharger un backend ou tous les backends de la plateforme :

~~~bash
# CPU seul (~80 Mio installés), le plus léger et le seul validé de bout en bout
node scripts/fetch-llama-runtime.mjs \
  --os linux --arch amd64 --backend cpu --out dist/ai-runtime

# Tous les backends publiés : cpu + vulkan + cuda (téléchargement important)
node scripts/fetch-llama-runtime.mjs \
  --os linux --arch amd64 --all --out dist/ai-runtime
~~~

Options : `--os`, `--arch`, `--backend cpu|cuda|vulkan|metal`, `--out`,
`--all`, `--dry-run`. `--out` peut désigner directement un dossier de backend
(ex. `dist/ai-runtime/cpu`) ; sinon le script crée `<out>/<backend>/`.

Le backend CUDA fusionne deux assets upstream : le pack `llama-*-cuda-*` et le
pack `cudart-llama-*` (`cudart`, `cublas`, `cublasLt`). Le script échoue si le
pack CUDA ne contient pas ces bibliothèques. Voir `docs/AI.md` pour les tailles
et empreintes.

Construire une archive avec le runtime :

~~~bash
CODEMAP_AI_RUNTIME_DIR="$PWD/dist/ai-runtime" ./scripts/build.sh
~~~

~~~powershell
$env:CODEMAP_AI_RUNTIME_DIR = "$PWD\dist\ai-runtime"
pwsh -File scripts/build.ps1
~~~

Ou directement avec `releasepack` :

~~~bash
cd backend
go run ./cmd/releasepack \
  -root .. -binary ../dist/codemap -outdir ../dist \
  -os linux -arch amd64 -version dev -commit unknown -build-date unknown \
  -runtime-dir ../dist/ai-runtime
~~~

Vérifier le contenu d'une archive :

~~~bash
tar -tzf dist/codemap-linux-amd64.tar.gz | grep 'runtime/cpu/llama-server'
unzip -l dist/codemap-windows-amd64.zip | grep 'runtime/cpu/llama-server.exe'
~~~

Impact sur la taille : une archive linux/amd64 avec cpu + vulkan + cuda mesure
environ **742 Mio** compressée (mesure locale du 2026-12-08, binaire factice,
runtime b13083). Sans CUDA, l'archive reste proche de la taille historique plus
~30 Mio. Les archives Windows avec CUDA sont encore plus lourdes ; voir
`docs/RELEASE.md`.


## Build manuel

~~~bash
cd frontend && npm ci && npm run build
touch ../backend/internal/webui/dist/.keep   # Vite supprime le placeholder
mkdir -p ../dist
cd ../backend && go build -o ../dist/codemap ./cmd/codemap
~~~

## Vérifications avant publication

L'ordre compte : le test d'intégration `internal/webui` vérifie l'interface
réellement embarquée. Un clone neuf ne contient que
`backend/internal/webui/dist/.keep`, donc `go test ./...` doit être exécuté
**après** `npm run build`, sinon le handler répond légitimement 503.

~~~bash
cd frontend
npm ci
npm run typecheck
npm test
npm run build          # écrit dans backend/internal/webui/dist
cd ../backend
go test ./...
go vet ./...
~~~

Sous Linux, la même séquence avec la course :

~~~bash
cd backend && go test -race ./...
~~~

Pour rejouer exactement la CI depuis un clone propre, sans état local :

~~~bash
cd frontend && npm ci && npm run typecheck && npm test && npm run build
cd ../backend && go test ./... && go vet ./...
mkdir -p ../dist
GOOS=linux GOARCH=amd64 CGO_ENABLED=0 go build -trimpath -o ../dist/codemap ./cmd/codemap
~~~

Les tests de stress de la carte sont séparés :

~~~powershell
cd frontend
$env:CODEMAP_STRESS='1'; npx vitest run src/canvas/stress.test.ts
~~~

## Cross-compilation

Le projet n'utilise pas cgo. Exemple Linux depuis Windows :

~~~powershell
$env:GOOS='linux'; $env:GOARCH='amd64'; $env:CGO_ENABLED='0'
cd backend
New-Item -ItemType Directory -Force -Path ../dist | Out-Null
go build -trimpath -buildvcs=false -o ../dist/codemap-linux-amd64 ./cmd/codemap
Remove-Item Env:GOOS,Env:GOARCH,Env:CGO_ENABLED   # releasepack doit tourner sur l'hôte
go run ./cmd/releasepack -root .. -binary ../dist/codemap-linux-amd64 -outdir ../dist \
  -os linux -arch amd64 -version dev -commit unknown -build-date unknown
~~~

L'interface doit avoir été construite avant, car elle est embarquée.

Le runtime IA doit correspondre à la cible : `--os` et `--arch` de
`fetch-llama-runtime.mjs` sont indépendants de l'hôte. Une compilation croisée
`linux/arm64` depuis Windows utilise `--os linux --arch arm64`.

## CI et Release

Deux workflows séparés :

- **CI** (`.github/workflows/ci.yml`) : pull requests, `main` et branches de
  développement. Il installe et teste le frontend, **compile l'interface avant
  les tests Go** (le test `internal/webui` exige `dist/index.html`), exécute
  `go test -count=1`, `go vet` et `go test -race` (Linux), puis compile
  linux/amd64, linux/arm64, windows/amd64, darwin/arm64 et darwin/amd64. Chaque
  cible exécute un `--dry-run` du manifeste runtime (aucun téléchargement) ;
  les cibles natives linux/amd64 et windows/amd64 téléchargent le backend CPU
  pour valider l'empaquetage. Les archives de ces deux cibles doivent contenir
  `runtime/cpu/llama-server[.exe]`. Aucune publication.
- **Release** (`.github/workflows/release.yml`) : tag `vX.Y.Z` uniquement
  (ou dispatch manuel en dry-run). Il revalide le tag, exécute les tests,
  construit **windows/amd64** et **linux/amd64**, télécharge **cpu + vulkan +
  cuda** pour chaque plateforme, vérifie leur démarrage, produit les archives
  et `SHA256SUMS`, puis publie une GitHub Release. Le timeout du job build est
  passé à 90 minutes à cause des téléchargements CUDA. Voir
  `docs/RELEASE.md`.

Le mode manuel de Release ne publie jamais : seul un push de tag peut créer une
Release réelle.

## Installeurs natifs (non produits ici)

Des recettes existent, mais aucun installeur signé n'est généré ni publié depuis
cet environnement :

- **Windows** : MSI via WiX ou NSIS, service optionnel, désinstallation propre,
  signature Authenticode requise avant diffusion.
- **Linux** : paquet `.deb`/`.rpm` (fichier `.desktop`, icône, `codemap` dans
  `/usr/bin`), ou AppImage généré sur une machine Linux avec `appimagetool`.
- **macOS** : bundle `.app` + DMG, signature Developer ID et notarisation.

Tant que ces chaînes ne sont pas exécutées et vérifiées sur leurs plateformes,
l'artefact supporté reste l'archive portable.

## Versionnement

Le tag Git `vX.Y.Z` est la source de vérité d'une release. Le workflow injecte
`internal/config.Version` (sans le `v`), `Commit` et `BuildDate` via
`-ldflags -X`. `GET /api/health` et la barre supérieure de l'interface
exposent la version ; chaque archive contient un fichier `VERSION`.

Sans tag, les scripts utilisent `git describe --tags --always --dirty` et
produisent une version de développement (hash, éventuellement `-dirty`). Ne pas
publier une telle archive comme release stable.

Sémantique : `0.x.0` avant stabilité, `0.1.0` première version distribuable,
`0.2.0` fonctionnalité significative, `0.1.1` correctif, `1.0.0` stable.
Ne jamais inventer un numéro de version pour une release : créer un tag.