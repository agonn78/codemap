# Intégration Git — design pour la mission 010

Objectif : montrer l'état Git d'un dépôt **sur la carte**, sans remplacer le
moteur de carte et sans dégrader les performances des missions 003–009.

> **État v1 (implémentée)** : package `backend/internal/gitinfo`, routes
> `/api/v1/git/status`, `/file?path=` et `/commits`, panneau latéral, diff
> index/travail, mode de couleur Git et légende. Restent hors périmètre : blame,
> historique par ligne et comparaison de deux fichiers.

## 1. Contraintes

- Lecture seule, local uniquement, aucune télémétrie.
- Aucune dépendance lourde : ne pas embarquer libgit2/go-git pour la v1 si le
  binaire `git` local suffit.
- Le dépôt peut être immense : le statut Git doit être **incrémental** et borné.
- Le code reste lisible dans les tuiles ; les changements Git sont une couche
  visuelle supplémentaire, pas un nouvel écran.
- Ne pas bloquer le scan/index/layout : Git s'exécute en dehors du manager lock.

## 2. Détection

- Après `OpenPath`, chercher `.git` en remontant depuis la racine (ou
  `git -C <root> rev-parse --show-toplevel`).
- Si la racine est un sous-répertoire du dépôt, ne pas exposer les fichiers
  hors projet : les chemins Git sont convertis en relatifs à la racine CodeMap
  et filtrés.
- Résultat : `GitRepository{root, gitDir, worktree, branch, head, detached,
  bare, shallow}` ; `Detected:false` si absent ou si `git` est indisponible.

## 3. Exécution

Service Go `internal/gitinfo` :

- Processus `git` avec `-C <repo>`, `--no-optional-locks`, `-c core.quotepath=false`.
- Timeouts (2–10 s), budget de sortie (par ex. 8 Mio), `LC_ALL=C`.
- Jamais de commandes d'écriture : `status`, `diff`, `log`, `rev-parse`,
  `for-each-ref`.
- Une seule exécution Git à la fois par dépôt (mutex + coalescing) ; les
  requêtes HTTP lisent un snapshot en mémoire.
- Rafraîchissement : fsnotify sur `.git/HEAD`, `.git/refs`, `.git/index`,
  plus un debounce de 300–600 ms ; rafraîchissement complet sur `git status`
  toutes les N secondes si le watcher ne couvre pas.
- Cache par `(repo, HEAD, index mtime, worktree revision)`.

## 4. Contrats

```go
type GitStatus string // "clean" | "modified" | "added" | "deleted" | "renamed" | "untracked" | "conflicted" | "ignored" | "unknown"

type GitFile struct {
    Path      string    `json:"path"`      // relatif à la racine CodeMap, slash
    OldPath   string    `json:"oldPath,omitempty"`
    Status    GitStatus `json:"status"`
    Staged    bool      `json:"staged"`
    Additions int       `json:"additions,omitempty"`
    Deletions int       `json:"deletions,omitempty"`
    Binary    bool      `json:"binary,omitempty"`
}

type GitRepository struct {
    Detected  bool   `json:"detected"`
    Root      string `json:"root"`      // racine du worktree, jamais exposée au client si hors projet
    Branch    string `json:"branch"`
    Head      string `json:"head"`
    Detached  bool   `json:"detached"`
    Shallow   bool   `json:"shallow"`
    Ahead     int    `json:"ahead"`
    Behind    int    `json:"behind"`
    Dirty     bool   `json:"dirty"`
    UpdatedAt string `json:"updatedAt"`
}

type GitSnapshot struct {
    Repository GitRepository `json:"repository"`
    Files      []GitFile     `json:"files"`
    Truncated  bool          `json:"truncated"`
    Revision   uint64        `json:"revision"`
}
```

Endpoints proposés (additifs) :

| Méthode | Route | Rôle |
| --- | --- | --- |
| GET | `/api/v1/git` | dépôt, branche, HEAD, ahead/behind |
| GET | `/api/v1/git/status` | fichiers modifiés/ajoutés/supprimés, pagination |
| GET | `/api/v1/git/diff?path=&context=` | hunks bornés d'un fichier |
| GET | `/api/v1/git/log?limit=` | commits récents (optionnel) |

`git status --porcelain=v2 -z` est la source de vérité pour le statut ;
`git diff --numstat -z` fournit additions/suppressions ; `git diff --unified=0`
est converti en hunks (début, fin, lignes).

## 5. Rendu sur la carte

- Couche de couleur **non destructive** : teinte/bordure des tuiles selon le
  statut, sans remplacer la couleur de langage ni le code.
  - modifié : ambre, ajouté : vert, supprimé : rouge barré, non suivi : point
    pointillé, conflit : rayures.
- Le code inline reste visible ; un badge discret (`M`, `A`, `D`, `?`) dans
  l'en-tête de surface.
- Panneau : section Git pour le fichier sélectionné (statut, staged, diff court).
- Mode « changements » optionnel : atténuer les fichiers propres et garder les
  fichiers modifiés en pleine couleur. Pas de deuxième carte.
- Diff intégré : remplacer la surface de lecture par un CodeMirror en lecture
  seule avec décorations de lignes ajoutées/supprimées (`@codemirror/merge` si
  disponible, sinon décorations maison). Une seule instance, comme aujourd'hui.

## 6. Performance

- `git status` sur un dépôt de 100k fichiers peut coûter 1–5 s : exécution
  asynchrone, snapshot précédent conservé, indicateur « actualisation ».
- Filtrer aux chemins du snapshot CodeMap ; borner à 20 000 entrées et
  `truncated:true`.
- Ne jamais appeler Git depuis `CodeOverlayController` par frame : uniquement
  sur événements/rafraîchissements.
- Les tuiles sans changement ne reçoivent aucune donnée Git individuelle :
  bitset/index par `fileId` pour limiter la mémoire.
- Les diffs ne sont chargés qu'à la demande, avec budget d'octets.

## 7. Sécurité

- Arguments Git construits en tableau, jamais via shell.
- Refuser les chemins absolus/`..` ; valider avec `ValidateRelative`.
- Ne pas exécuter de hooks, filtres, pager ou external diff : `--no-pager`,
  `GIT_EXTERNAL_DIFF=`, `core.fsmonitor=false` si nécessaire.
- Ne pas exposer la racine absolue hors du résumé projet.
- Timeout + kill du process ; pas de processus orphelin.

## 8. Phasage mission 010

1. Détection + `GET /api/v1/git` + badge branche/HEAD.
2. `git status` asynchrone + couleurs de tuiles + panneau fichier.
3. Diff par fichier dans la carte de lecture.
4. Mode changements + historique de commits.
5. Tests : dépôt propre, modifié, renommé, binaire, sous-répertoire, dépôt
   absent, dépôt sale massif (truncated), changement de projet.