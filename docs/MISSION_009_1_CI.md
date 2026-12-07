# Mission 009.1 — rétablissement de la CI

Statut : **en cours de validation sur GitHub Actions**.

Les trois derniers runs (`04bd7b6`, `411541a`, `e4a1f5a`) échouaient tous dans
l'étape **Go tests** sur `ubuntu-latest`, `windows-latest` et `macos-latest`.
Le job `build` était systématiquement ignoré (`needs: test`). Les logs ont été
récupérés via l'API GitHub Actions, pas déduits des tests locaux.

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
   ce qui tentait d'écrire `dist/dist/...`. Le répertoire `dist/` n'était pas
   créé avant `go build`, et `GITHUB_REF_NAME` d'une PR contient un `/`.

## 3. Correctifs

- `.github/workflows/ci.yml`
  - ordre : `npm ci` → typecheck → tests frontend → `npm run build` → Go tests ;
  - ajout de `go vet ./...` (vérification absente) et conservation de
    `go test -race ./...` sous Linux ;
  - `mkdir -p ../dist` avant la compilation du binaire ;
  - normalisation de `GITHUB_REF_NAME` (`/` → `-`) ;
  - archives créées depuis `dist/` avec le seul nom de base ;
  - `persist-credentials: false` sur les checkouts.
- `backend/internal/project/security.go`
  - rejet des chemins `X:` sur toutes les plateformes ;
  - `SecureResolve` ne compare plus `EvalSymlinks` au chemin non résolu ; la
    boucle `Lstat` reste la barrière, et les lectures passent par
    `os.OpenRoot` + `os.SameFile`.
- `backend/internal/project/project_test.go`
  - cas ajoutés : `C:relative`, `c:/tmp/x`, racine symbolique valide.
- `docs/BUILD.md`
  - ordre de validation documenté, commandes de clone propre corrigées.

## 4. Validation locale (Windows, commit `51e4f37`)

- `go test -count=1 ./...` : tous les paquets passent, y compris
  `internal/webui` après compilation de l'interface.
- `go vet ./...` : OK.
- Frontend : `npm ci` reproductible, `tsc` OK, 64 tests verts, 1 stress ignoré.
- Build Windows et cross-build Linux OK ; archive Linux simulée avec la même
  séquence que le workflow.
- `actionlint` sur `ci.yml` : OK.
- `go test -race` non exécutable localement (CGO indisponible) : validation
  déléguée au runner Linux.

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

Le run de clôture, après consolidation des audits (règle POSIX, verrous de
test, scripts et documentation), est consigné ci-dessous.

<!-- FINAL_RUN -->

## 6. Limites

- Les actions sont épinglées par tag majeur (`@v4`, `@v5`), pas par SHA.
- Node 22 est demandé en version flottante (`22`), pour suivre les correctifs.
- La CI ne couvre pas macOS Intel ni Windows ARM.