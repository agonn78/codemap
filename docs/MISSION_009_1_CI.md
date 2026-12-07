# Mission 009.1 — rétablissement de la CI

Statut : **CI rétablie et verte sur GitHub Actions** (runs `47851967561` et
`47854305288`).

Les trois derniers runs avant correctif (`04bd7b6`, `411541a`, `e4a1f5a`)
échouaient tous dans l'étape **Go tests** sur `ubuntu-latest`,
`windows-latest` et `macos-latest`. Le job `build` était systématiquement
ignoré (`needs: test`). Les logs ont été récupérés via l'API GitHub Actions,
pas déduits des tests locaux.

## 1. Échecs constatés

| Run | OS | Test | Message |
| --- | --- | --- | --- |
| 47848735590 | Ubuntu | `TestValidateRelativeRejectsTraversalAndAbsolutePaths` | `project_test.go:165: invalid path accepted "C:/Windows/win.ini"` |
| 47848735590 | macOS | idem | idem |
| 47848735590 | macOS | `TestSecureResolveAndSymlinks` | `project_test.go:181: valid file rejected: forbidden: lien symbolique interdit` |
| 47848735590 | Windows | `TestSecureResolveAndSymlinks` | idem |
| 47848735590 | 3 OS | `TestEmbeddedFrontendFallback` | `webui_test.go:23: index status: 503` |

Le job `build` n'a jamais été exécuté : il dépend du job `test`.

## 2. Causes racines

1. **503 de l'interface embarquée** — le job de test lançait `go test ./...`
   avant toute compilation frontend. Un clone neuf ne contient que
   `backend/internal/webui/dist/.keep` ; `index.html` est absent, donc
   `webui.Handler()` répond 503. Le test est correct : c'est l'ordre du
   workflow qui ne respectait pas le contrat d'embarquement.
2. **`C:/Windows/win.ini` accepté sur Unix** — `ValidateRelative` ne rejetait
   les chemins à lecteur Windows que sous `runtime.GOOS == "windows"`. Sous
   Unix, `C:/...` n'est pas absolu pour `path.IsAbs` et passait la validation.
3. **Fichier valide rejeté sur macOS/Windows** — `SecureResolve` comparait le
   chemin résolu par `EvalSymlinks` au chemin non résolu. La racine elle-même
   peut légitimement se résoudre ailleurs : `/var` → `/private/var` sur macOS,
   noms courts 8.3 ou jonctions sur Windows. La comparaison rejetait donc des
   fichiers valides. Les composants sous la racine étaient déjà vérifiés un par
   un avec `Lstat`.
4. **Archive jamais produite** (latent, révélé par l'audit) — le job `build`
   utilisait `stage="dist/..."` puis `cd dist && tar -czf "${stage}.tar.gz"`,
   ce qui tentait d'écrire `dist/dist/...`. `GITHUB_REF_NAME` d'une PR contient
   aussi un `/`, créant un chemin imbriqué invisible des globs d'upload.
5. **Base d'index encore ouverte au nettoyage des tests** — `Manager.Close`
   fermait l'index avant d'arrêter le watcher et ne waitait pas les
   rafraîchissements ; un goroutine tardif pouvait encore tenir
   `codemap-index.db`, ce qui faisait échouer `TempDir RemoveAll cleanup`.

## 3. Correctifs

- `.github/workflows/ci.yml`
  - ordre : `npm ci` → typecheck → tests frontend → `npm run build` →
    restauration de `.keep` → Go tests ;
  - `go test -count=1`, `go vet ./...`, et `go test -race -count=1` avec
    `CGO_ENABLED=1` sous Linux ;
  - compilation et packaging : `dist/` créé, stage nettoyé, archives créées
    depuis `dist/` avec le seul nom de base, noms assainis ;
  - version issue de `git describe --tags --always` sur `main`, les PR et les
    tags `v*` ; checkouts sans credentials persistés ; `timeout-minutes`.
- `backend/internal/project/security.go`
  - rejet des chemins **drive-absolute** (`C:/…`, `C:\…`) sur toutes les
    plateformes ; les noms POSIX légitimes du type `C:notes.txt` restent
    valides, et Windows continue de refuser tout `:` (ADS, drive-relative) ;
  - `SecureResolve` ne compare plus `EvalSymlinks` au chemin non résolu ; la
    boucle `Lstat` rejette les composants symboliques et les lectures passent
    par `os.OpenRoot` + `os.SameFile`.
- `backend/internal/project/manager.go`
  - `Close` arrête le watcher et le timer d'événements avant l'index, attend
    les goroutines de rafraîchissement (`refreshWG`) et ignore les événements
    tardifs ; les rafraîchissements utilisent le contexte du manager.
- `backend/internal/project/project_test.go`
  - accès à `manager.active` protégés par `RLock`, cas `C:relative` POSIX,
    racine symbolique valide, cas `c:/tmp/x`.
- `.gitignore` : `/dist/` n'occulte plus la négation
  `backend/internal/webui/dist/.keep`.
- `scripts/build.ps1` / `scripts/build.sh` : `npm ci`, versions assainies,
  restauration de `.keep`, ZIP Windows avec dossier racine, avertissement si
  l'UI manque, architecture détectée via `go env GOARCH`.
- `docs/BUILD.md`, `SECURITY.md`, `ARCHITECTURE.md`, `README.md`,
  `ROADMAP.md`, `MASTER_PLAN.md` alignés sur l'ordre réel et les prérequis
  (Node 22.12+, `-race` nécessite cgo/gcc).

## 4. Validation locale (Windows, commit `ee28b1f`)

- `go test -count=1 ./...` : tous les paquets passent, y compris
  `internal/webui` après compilation de l'interface.
- `go test -count=10 ./internal/project` : stable après la correction de
  fermeture du manager (plus de fichier SQLite verrouillé).
- `go vet ./...` : OK.
- Frontend : `npm ci` reproductible (cache vide inclus), `tsc` OK, 64 tests
  verts, 1 stress ignoré, build Vite OK.
- Build Windows, cross-build Linux et archive Linux simulée avec la séquence
  du workflow : OK. `scripts/build.ps1` produit un ZIP avec dossier racine.
- `bash -n scripts/build.sh` et `actionlint` sur `ci.yml` : OK.
- `go test -race` non exécutable localement (CGO/gcc indisponibles) :
  validé par le runner Linux.

## 5. Validation GitHub Actions

Run **47851967561** sur le commit **51e4f37** : **succès complet**.

| Job | Résultat |
| --- | --- |
| test (ubuntu-latest) | succès, dont `go test -race ./...` |
| test (windows-latest) | succès |
| test (macos-latest) | succès |
| build (ubuntu-latest, linux, amd64) | succès |
| build (ubuntu-latest, linux, arm64) | succès |
| build (windows-latest, windows, amd64) | succès |
| build (macos-latest, darwin, arm64) | succès |

Run **47854305288** sur le commit de consolidation **ee28b1f** : **succès
complet** sur les mêmes 7 jobs (3 tests, 4 builds), après ajout des verrous de
test, de l'arrêt propre du manager, de `-count=1`, de `.keep`, de la règle
POSIX et des scripts reproductibles.

Le commit de clôture ne modifie que ce rapport ; son run est le dernier de
l'historique GitHub Actions.

## 6. Limites

- Les actions sont épinglées par tag majeur (`@v4`, `@v5`), pas par SHA.
- Le dépôt n'a pas encore de tag : les builds de `main` sont versionnés par
  leur hash court. Les tags `v*` déclenchent désormais la CI.
- Node 22 est demandé en version flottante (`22`) ; les docs imposent 22.12+.
- La CI ne couvre pas macOS Intel ni Windows ARM.
- `go test -race` n'a pas pu être exécuté sur la machine Windows locale
  (CGO/gcc absents) ; il est validé sur `ubuntu-latest`.