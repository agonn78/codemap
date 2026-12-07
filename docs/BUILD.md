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
   `.sha256`.

L'interface est embarquée via `embed.FS` : le binaire est autonome, écoute
uniquement sur la loopback et ne nécessite aucun serveur web externe.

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

## CI et Release

Deux workflows séparés :

- **CI** (`.github/workflows/ci.yml`) : pull requests, `main` et branches de
  développement. Il installe et teste le frontend, **compile l'interface avant
  les tests Go** (le test `internal/webui` exige `dist/index.html`), exécute
  `go test -count=1`, `go vet` et `go test -race` (Linux), puis compile
  linux/amd64, linux/arm64, windows/amd64, darwin/arm64 et darwin/amd64. Les
  cibles natives (linux/amd64, windows/amd64) sont réellement démarrées et
  vérifiées ; les cibles croisées sont seulement compilées. Aucune publication.
- **Release** (`.github/workflows/release.yml`) : tag `vX.Y.Z` uniquement
  (ou dispatch manuel en dry-run). Il revalide le tag, exécute les tests,
  construit **windows/amd64** et **linux/amd64**, vérifie leur démarrage,
  produit les archives et `SHA256SUMS`, puis publie une GitHub Release. Voir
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