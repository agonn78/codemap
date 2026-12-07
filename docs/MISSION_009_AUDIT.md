# Mission 009 — audit produit, technique et sécurité

Date : 2026-12-07. Commit de départ : `411541a` (mission 008).  
Périmètre : dépôt local `codemap`, application locale loopback, backend Go +
SQLite + fsnotify, frontend React/PixiJS/CodeMirror.

## 1. État mesuré au départ

### 1.1 Tests

- Frontend : 64 tests verts à la fin de l'audit initial (hors stress `CODEMAP_STRESS=1`).
- Backend : `go test ./...` vert, `go vet ./...` vert.
- CI : Windows/Linux/macOS pour les tests, `-race` Linux uniquement, builds portables.
- Aucun test navigateur automatisé, aucun test DOM (Vitest en environnement node),
  aucun test de soak mémoire, aucun test de tempête fsnotify.

### 1.2 Mémoire navigateur reproduite

Fenêtre 829 × 636, Chrome 158, mesure `performance.memory.usedJSHeapSize`
(GC non forcé sauf mention), après stabilisation de l'index et du layout.

| Scénario | Tas | DOM | Surfaces |
| --- | ---: | ---: | ---: |
| Démo 100 000, fraîche | 145–153 Mo | 1 295 | 36 |
| Démo 100 000, après 20 cycles zoom/sélection | 164–171 Mo | 801–1 739 | 13–15 |
| Démo 100 000, après `HeapProfiler` (GC) | 163 Mo | — | — |
| Démo 500 000, fraîche | 458–496 Mo | 1 436–1 460 | 33 |
| Projet réel had-hermes (830 fichiers) | 49–63 Mo | 326–336 | 11 |

Les chiffres de la mission 008 (292 Mo à 100k, 449 Mo à 500k) étaient mesurés
après plusieurs rechargements de démos et en mode développement (StrictMode
double le montage et la génération initiale). La mesure fraîche est plus basse ;
le plancher après GC reste ~10–20 Mo au-dessus de la mesure initiale à 100k,
ce qui correspond aux caches bornés (240 prévisualisations, 200 surlignages) et
aux pools Pixi.

### 1.3 Projets réels mesurés

Backend lancé sur un port isolé avec un fichier de données temporaire, projet
ouvert, index attendu jusqu'à `ready`, requêtes API mesurées à chaud.

| Projet | Fichiers | Scan | Indexés | Arbre | Recherche nom | Recherche contenu | Fichier | Symbole | Dépendances | Pic RSS |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| codemap (Go/TS) | 183 | 9,6 ms | 166 | 18,4 ms | 35,5 ms | 17,2 ms | 8,2 ms | 5,4 ms | 7,2 ms | 33,6 Mo |
| athena (Python/JS) | 110 | 13,3 ms | 101 | 12,6 ms | 5,6 ms | 84,8 ms | 5,8 ms | 4,9 ms | 5,4 ms | 34,0 Mo |
| had-hermes (Go/C/C++/TS) | 830 | 36,8 ms | 818 | 76,9 ms | 9,5 ms | 40,1 ms | 8,5 ms | 6,3 ms | 8,5 ms | 59,3 Mo |
| mobile (Kotlin/.NET, binaires) | 1 725 | 45,2 ms | 60 (1 665 ignorés) | 69,1 ms | 6,1 ms | 24,9 ms | 93,1 ms | 5,4 ms | 6,6 ms | 55,1 Mo |

Aucun code n'est envoyé à un service externe. Les fichiers binaires et les
grosses DLL sont ignorés par l'indexeur, ce qui explique 60 fichiers indexés
sur 1 725 pour `mobile`.

## 2. Points forts confirmés

- Séparation nette caméra / layout / renderer / DOM overlay ; la synchronisation
  caméra ↔ surfaces est mesurée à ≤ 0,25 px.
- Layout incrémental stable et worker dédié ; annulation et protocole versionné.
- Lecture seule réelle : aucun `WriteFile`/`Create`/`Remove` dans l'arbre exploré.
- `ValidateRelative` + `SecureResolve` + `SameFile`, refus des traversées, des
  liens symboliques et des chemins absolus.
- FTS5 échappé, SQL paramétré, regex RE2 bornée, extraits HTML échappés.
- Endpoint batch de contenu borné (40 fichiers, 96 Kio/fichier, 1,5 Mio).
- UI de carte cohérente, recherche, symboles, dépendances, mini-carte.

## 3. Problèmes et dette technique (priorisés)

### P0 — corrigés pendant la mission

1. **Mémoire Pixi** : Pixi conserve une clé de texture par texte de label jamais
   réutilisé (`_activeTextures`). Croissance non bornée sur une session longue.
   → purge des entrées nulles au changement de layout et périodiquement.
2. **Cache worker** : la stratégie incrémentale retenait un dataset + layout
   complets après chaque calcul, y compris lors d'un changement de projet.
   → message `layout.reset`, reset de la stratégie de secours, nouveau worker
   possible.
3. **Document CodeMirror retenu après fermeture** : la carte de lecture cachait
   l'éditeur au lieu de le détruire. → `release()` + destruction à la fermeture.
4. **Caches non bornés en octets** : prévisualisations 240 entrées sans plafond
   d'octets ; `failedAt` sans limite. → plafond 32 Mio, purge, comptabilité.
5. **Indexeur** : copies complètes de tous les nœuds, goroutines bloquées à
   l'annulation, contenu obsolète conservé pour les fichiers devenus binaires ou
   trop gros. → métadonnées légères, envois ctx-aware, `keep` limité aux
   candidats, suppression search + intel des fichiers ignorés.
6. **Sécurité HTTP** : aucune validation du `Host` (DNS rebinding), origine non
   refusée, aucun en-tête de sécurité. → garde `Host`, refus d'origine non
   locale, CSP, nosniff, Referrer-Policy, COOP/CORP, limite d'en-têtes et délais
   serveur.
7. **TOCTOU de lien symbolique** : résolution de chemin puis `Open` pouvaient
   être séparés par un remplacement de dossier/jonction. → ouverture via
   `os.OpenRoot` (handle) après validation, en plus de `SameFile`.
8. **Historique de navigation fragile** : enregistrement différé, pas de reset
   au changement de projet, incohérence lecture/selection. → cibles immédiates
   retournées par le moteur, reset + seed par projet/epoch, restauration
   `activatedId`/ligne.
9. **Lisibilité** : la carte de lecture utilisait le style clair CodeMirror sur
   fond sombre (contraste 1,5–3:1) ; labels de carte sans contour. → style
   sombre partagé, contours de labels, contrastes augmentés, taille de police
   12,5 px.

### P1 — documentés, partiellement traités

- Barre supérieure encore dense à ≤ 680 px ; recherche masquée sous 760 px.
- `ProjectDialog` n'a pas de véritable piège de focus.
- Mini-carte non accessible au clavier.
- Recherche fichier (nom) scanne tous les nœuds sans annulation.
- Graphe de dépendances construit tout le projet par requête (borné en sortie).
- `Manager.Close` ne suit pas encore formellement la goroutine de refresh.
- Tests Windows symlink souvent ignorés sans privilège.
- `defaultKeymap` CodeMirror absent (flèches/PageUp dans la carte de lecture).
- 4 Mio de lecture : plafond désormais appliqué côté contrôleur, mais sans
  reprise/recherche au-delà des chunks chargés.

### P2 — polish

- Palette de langages trop proche pour certains kinds ; légende longue.
- Diagnostic de rendu encore visible (replié) dans le panneau.
- Pluralisation française corrigée sur les compteurs principaux.
- `INLINE_CODE.md` / README à réaligner sur les seuils et la fermeture.

## 4. Risques résiduels

| Risque | Sévérité | État |
| --- | --- | --- |
| API locale sans authentification | Moyen | Loopback + Host/Origin + CSP réduisent le risque navigateur ; un processus local peut toujours appeler l'API |
| Symlink/jonction Windows | Moyen | `os.OpenRoot` + `SameFile` ; tests réels limités sans privilège |
| Croissance DB d'index | Moyen | Budgets par fichier/total ; pas de VACUUM/optimize automatique |
| Fichiers générés gigantesques | Moyen | Index cap 1 Mio, analyse 20 000 lignes, 2 000 symboles/imports |
| Soak multi-heures | Faible/Moyen | Cycles accélérés + GC forcé mesurés ; pas de test de 3 heures |
| Builds natifs signés | Faible | Non produits (recettes seulement) |

## 5. Décisions d'architecture

- Conserver PixiJS comme moteur de carte et le DOM comme couche de texte.
- Une seule instance CodeMirror, pool de 36 surfaces réutilisées, plafond réduit
  à 18 surfaces quand plus de 40 fichiers sont visibles.
- Budget de rendu par frame conservé (3 nouveaux contenus), mais une génération
  de démo ne consomme plus deux unités.
- Ne pas ajouter de dépendance lourde (pas de Playwright/jsdom) : tests purs +
  validation navigateur OpenCode.
- Ne pas implémenter Git dans cette mission : contrat et design seulement.