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
pwsh -File scripts/build.ps1 -Version 0.2.0
pwsh -File scripts/build.ps1 -SkipFrontend -NoArchive
~~~

Linux/macOS :

~~~bash
./scripts/build.sh
./scripts/build.sh 0.2.0
~~~

Les scripts :

1. construisent l'interface (`npm ci`, puis `npm run build`) ;
2. restaurent `backend/internal/webui/dist/.keep` (Vite vide le dossier) ;
3. compilent `backend/cmd/codemap` avec `-trimpath` et `-ldflags "-s -w -X ...Version=..."` ;
4. produisent `dist/codemap[-.exe]` et une archive portable contenant le binaire,
   `README.md`, `LICENSE`, `docs/THIRD_PARTY_NOTICES.md` et `docs/BUILD.md`.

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
go build -trimpath -o ../dist/codemap-linux-amd64 ./cmd/codemap
~~~

L'interface doit avoir été construite avant, car elle est embarquée.

## CI

`.github/workflows/ci.yml` (push sur `main`, pull requests et tags `v*`) :

- frontend installé et testé, puis **interface compilée avant les tests Go**
  (le test d'intégration `internal/webui` exige `dist/index.html`) ;
- `go test ./...`, `go vet ./...` et `go test -race ./...` (Linux) sur
  Windows, Linux et macOS ;
- build et archives pour linux/amd64, linux/arm64, windows/amd64 et darwin/arm64,
  avec le binaire, `README.md`, `LICENSE`, `docs/THIRD_PARTY_NOTICES.md` et
  `docs/BUILD.md` ;
- version issue de `git describe --tags --always` (tag sur un build de tag, hash sinon), identique aux scripts locaux ;
- artefacts téléchargeables, sans publication automatique.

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

`internal/config.Version` est une variable, remplacée à la compilation. Sans
`-Version`, le script utilise `git describe --tags --always --dirty`. Ne pas
publier un binaire dont la version est vide ou `dirty` sans le mentionner.