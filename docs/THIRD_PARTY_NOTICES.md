# Third-party notices

CodeMap distributes a Go binary (with embedded frontend assets). The following
third-party components are included or bundled. All are permissive except a
build-only MPL-2.0 tool noted below. Keep this file with every distributed
archive.

## Frontend runtime (bundled)

| Component | Version | License |
| --- | --- | --- |
| React / React DOM | 19.3.1 | MIT |
| PixiJS | 8.23.0 | MIT |
| CodeMirror packages (`@codemirror/*`) | 6.x | MIT |
| Lezer packages (`@lezer/*`) | 1.x | MIT |
| Style-mod, w3c-keyname, crelt, orderedmap, rope-sequence | bundled transitive | MIT |
| Earcut | 3.x | ISC |

## Frontend build/test only (not shipped in the runtime bundle)

| Component | License |
| --- | --- |
| Vite, Vitest, Rolldown bindings | MIT |
| TypeScript | Apache-2.0 |
| Lightning CSS and platform binaries | MPL-2.0 (build-time CSS transform only) |
| `@types/*` | MIT/BSD-3-Clause |

Lightning CSS is a build-time tool. Its MPL-2.0 obligations apply to
modifications/distribution of Lightning CSS itself, not to CodeMap's source or
generated CSS.

## Backend (Go, statically linked)

| Module | Version | License |
| --- | --- | --- |
| `github.com/fsnotify/fsnotify` | 1.9.0 | BSD-3-Clause |
| `github.com/gorilla/websocket` | 1.5.3 | BSD-2-Clause |
| `modernc.org/sqlite` (and modernc.org/libc etc.) | 1.39.1 | BSD-3-Clause |
| SQLite (embedded in modernc.org/sqlite) | 3.50.4 | Public domain |
| `golang.org/x/sys`, `golang.org/x/mod`, `golang.org/x/exp`, `golang.org/x/tools`, `golang.org/x/sync` | pinned | BSD-3-Clause |
| `github.com/google/uuid` | 1.6.0 | BSD-3-Clause |
| `github.com/dustin/go-humanize` | 1.0.1 | MIT |
| `github.com/mattn/go-isatty` | 0.0.20 | MIT |
| `github.com/ncruces/go-strftime` | 0.1.9 | MIT |
| `github.com/remyoudompheng/bigfft` | pinned | BSD-3-Clause |

Full dependency versions are in `backend/go.mod` / `go.sum` and
`frontend/package-lock.json`.

## AI Explain (non embarqué dans le binaire)

| Composant | Rôle | Licence |
| --- | --- | --- |
| Qwen3.5-2B Q5_K_M (unsloth/Qwen3.5-2B-GGUF) | Modèle GGUF téléchargé à la demande | Apache-2.0 |
| llama.cpp / llama-server | Moteur d'inférence local fourni par l'utilisateur | MIT |

Ces composants ne sont pas inclus dans les archives CodeMap. Le modèle est
téléchargé dans le dossier de données de l'application et peut être supprimé
depuis le panneau AI Explain.

## Assets

- `docs/img/*` screenshots are project documentation.
- No third-party fonts are bundled; the UI uses system fonts.
