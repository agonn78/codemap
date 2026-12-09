# Third-party notices

CodeMap distributes a Go binary (with embedded frontend assets) and, in release
archives, a bundled llama.cpp runtime. The following third-party components are
included or bundled. Most are permissive; the CUDA runtime follows NVIDIA's
redistribution terms and one build-only tool is MPL-2.0. Keep this file with
every distributed archive.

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

## AI Explain (runtime embarqué, modèle téléchargé)

Les archives CodeMap contiennent un runtime `llama-server` précompilé pour AI
Explain. Les assets proviennent de la release nightly `b13083` de
`ggml-org/llama.cpp`, épinglée dans `scripts/llama-runtime.json`.

| Composant | Rôle | Licence | Inclus dans l'archive |
| --- | --- | --- | --- |
| llama.cpp / `llama-server` (`b13083`) | Moteur d'inférence local | MIT | Oui, `runtime/<backend>/` |
| LLVM OpenMP runtime (`LICENSE-LLVM-OpenMP`) | Runtime OpenMP des builds Windows | Apache-2.0 WITH LLVM-exception | Oui, certains assets Windows |
| NVIDIA CUDA Runtime (`cudart`, `cublas`, `cublasLt`) | Dépendances du backend CUDA | CUDA Toolkit EULA / NVIDIA CUDA redistributable | Oui, `runtime/cuda/` |
| Qwen3.5-2B Q5_K_M (`unsloth/Qwen3.5-2B-GGUF`) | Modèle GGUF | Apache-2.0 (carte du modèle) | Non, téléchargé à la demande |
| Vulkan loader / pilote | Backend Vulkan | Fourni par le système | Non |
| Metal | Backend macOS | Fourni par macOS | Non |

Le backend CUDA fusionne deux assets upstream : `llama-b13083-bin-*-cuda-*`
(serveur et `libggml-cuda`) et `cudart-llama-*` (`cudart`, `cublas`,
`cublasLt`). Les fichiers de licence fournis par ces assets (`LICENSE`,
`LICENSE-LLVM-OpenMP`) sont copiés dans le dossier du backend.

Les binaires Windows de llama.cpp importent `VCRUNTIME140*.dll` et
`MSVCP140.dll` mais ne les livrent pas. CodeMap ne redistribue pas ces DLL
Microsoft ; le **Microsoft Visual C++ Redistributable** doit être installé par
l'utilisateur. Cette dépendance n'est pas incluse dans les notices ci-dessus
car elle n'est pas bundlée.

Le modèle Qwen est stocké dans le dossier de données de l'application
(`models/`) et peut être supprimé depuis le panneau AI Explain. Il n'est pas
inclus dans les archives CodeMap.

## Assets

- `docs/img/*` screenshots are project documentation.
- No third-party fonts are bundled; the UI uses system fonts.
