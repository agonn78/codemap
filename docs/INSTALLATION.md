# Installation et mise à jour

CodeMap est distribué sous forme d'**archive portable**. Il n'y a ni installateur
MSI/NSIS, ni paquet deb/rpm, ni image Docker. Le binaire est autonome : le
frontend est embarqué et aucun serveur web externe n'est requis. Depuis cette
version, l'archive contient aussi le runtime `llama-server` (llama.cpp) utilisé
par AI Explain : **aucune installation de llama.cpp ou d'Ollama n'est
nécessaire**.

## Plateformes publiées

| Plateforme | Archive | Validation |
| --- | --- | --- |
| Windows AMD64 | `codemap-windows-amd64.zip` | construite et démarrée sur un runner Windows |
| Linux AMD64 | `codemap-linux-amd64.tar.gz` | construite et démarrée sur un runner Ubuntu |

Linux ARM64, macOS ARM64 et macOS AMD64 sont compilés par la CI, mais **ne sont
pas publiés** : ils ne sont pas exécutés sur un runner natif, et macOS n'est pas
signé/notarisé. Les binaires macOS non signés peuvent être bloqués par Gatekeeper.
Le runtime macOS est signé ad hoc en amont (arm64) ou non signé (x64) ; une
re-signature Developer ID et une notarisation seraient nécessaires.

## Télécharger

Depuis la page **Releases** du dépôt GitHub, télécharger l'archive de votre
plateforme et le fichier `SHA256SUMS`. Les archives contiennent :

- `codemap.exe` (Windows) ou `codemap` (Linux) ;
- `runtime/cpu/`, `runtime/vulkan/`, `runtime/cuda/` : `llama-server` et ses
  bibliothèques partagées (le backend CUDA inclut `cudart`, `cublas` et
  `cublasLt`) ;
- les fichiers `LICENSE` / `LICENSE-LLVM-OpenMP` fournis par llama.cpp ;
- `README.md` ;
- `LICENSE` ;
- `THIRD_PARTY_NOTICES.md` ;
- `INSTALLATION.md` ;
- `VERSION` (version, commit source, date de compilation, plateforme) ;
- `docs/` (documentation et captures d'écran).

Aucun code source, `node_modules`, modèle GGUF ou fichier temporaire n'est
inclus. Le modèle Qwen est téléchargé séparément au premier usage d'AI Explain.

Les archives sont devenues volumineuses : comptez plusieurs centaines de Mio
avec CUDA. Une archive Linux AMD64 complète (cpu + vulkan + cuda) mesure environ
742 Mio compressée. Si vous ne voulez pas de CUDA, un build depuis les sources
avec `CODEMAP_AI_RUNTIME_DIR` et `--backend cpu` produit une archive légère.

## Vérifier l'empreinte SHA256

Toujours vérifier l'archive avant de la lancer.

Linux :

~~~bash
sha256sum -c SHA256SUMS
~~~

Windows PowerShell :

~~~powershell
Get-FileHash .\codemap-windows-amd64.zip -Algorithm SHA256
Get-Content .\SHA256SUMS
~~~

Comparer la valeur affichée avec la ligne correspondante de `SHA256SUMS`. Si les
valeurs diffèrent, ne pas exécuter le binaire et retélécharger l'archive.

## Windows

1. Extraire le ZIP :

   ~~~powershell
   Expand-Archive .\codemap-windows-amd64.zip -DestinationPath .\codemap
   ~~~

2. Lancer `.codemapcodemap-windows-amd64codemap.exe`
   (ou se placer dans le dossier extrait). Le navigateur s'ouvre sur
   `http://127.0.0.1:8080`.

Le binaire n'est pas signé Authenticode. Windows SmartScreen peut afficher
« Windows a protégé votre ordinateur » : vérifier l'empreinte SHA256, puis
utiliser **Informations complémentaires → Exécuter quand même**. Ne jamais
désactiver SmartScreen globalement.

Les binaires Windows de llama.cpp importent `VCRUNTIME140*.dll` et
`MSVCP140.dll` mais ne les livrent pas. Le **Microsoft Visual C++
Redistributable** doit être installé (il l'est souvent déjà via Windows Update
ou une autre application). CodeMap ne redistribue pas ces DLL Microsoft ; si
`llama-server.exe` refuse de démarrer avec une erreur de DLL manquante,
installer le redistributable officiel. Ce point est documenté comme contrainte
connue, non validée sur une installation Windows minimale.

## Linux

~~~bash
tar -xzf codemap-linux-amd64.tar.gz
cd codemap-linux-amd64
chmod +x codemap
./codemap
~~~

Le serveur n'écoute que sur la loopback. Le navigateur s'ouvre sur
`http://127.0.0.1:8080`. Aucun paquet système supplémentaire n'est requis pour
le binaire ; le sélecteur de dossier natif utilise PowerShell/WinForms sous
Windows, `zenity` ou `kdialog` sous Linux, et AppleScript (`osascript`) sous
macOS. S'il n'est pas disponible, utiliser `--root`.

Le runtime CPU fonctionne sans dépendance supplémentaire. Le backend Vulkan
utilise le loader et le pilote Vulkan du système. Le backend CUDA nécessite un
pilote NVIDIA compatible ; le pack Linux embarque CUDA 13.5 (GPU Turing ou plus
récent), tandis que Windows utilise CUDA 12.4 pour une meilleure compatibilité.
Aucun de ces deux backends GPU n'est validé de bout en bout dans cet
environnement : le CPU reste le choix sûr.

### AI Explain

AI Explain démarre automatiquement `runtime/<backend>/llama-server` depuis le
dossier de CodeMap. Le modèle Qwen3.5-2B Q5_K_M (1,34 Gio) est ensuite
téléchargé à la demande depuis Hugging Face, vérifié par SHA-256 et stocké dans
le dossier de données. Après ce téléchargement, l'explication fonctionne
**hors ligne**. Le runtime est déjà présent : ne pas installer llama.cpp,
Ollama ou un autre serveur.

Pour un build depuis les sources, voir `docs/BUILD.md` :
`CODEMAP_AI_RUNTIME_DIR` au moment de l'empaquetage, ou
`codemap --ai-runtime=/chemin/vers/llama-server`.

### Installation comme application (PWA)

Ouvrir `http://127.0.0.1:8080` une fois le binaire lancé :

- **Safari** : Partager → **Ajouter au Dock** ;
- **Chrome** : icône d'installation dans la barre d'adresse.

Le service worker met en cache l'interface ; le backend local reste nécessaire
pour scanner un dossier. Aucun installeur signé ni DMG n'est produit.

## Options utiles

~~~bash
./codemap --root "/chemin/vers/un/projet"
./codemap --open=false --addr 127.0.0.1:8090
./codemap --resume=false
./codemap --data "/chemin/vers/codemap.db"
./codemap --ai-runtime="/chemin/vers/runtime/cpu/llama-server"
~~~

- `--addr` doit rester une adresse loopback (`127.0.0.1`, `::1`, `localhost`).
- `--data` désigne un **fichier** SQLite, pas un dossier. L'index est créé à côté
  sous le nom `codemap-index.db`.
- `--version` est une valeur de version rapportée, pas une commande qui affiche
  puis quitte. Utiliser `GET /api/health` ou le journal de démarrage.
- `--ai-runtime` force le chemin de `llama-server` ; il est utile pour les
  builds source ou un runtime placé ailleurs. Dans une archive de release, le
  runtime est trouvé automatiquement sous `runtime/`.

## Données locales

Par défaut :

- Windows : `%APPDATA%\CodeMap\codemap.db` et `codemap-index.db` ;
- Linux : `${XDG_CONFIG_HOME:-~/.config}/CodeMap/` ;
- macOS : `~/Library/Application Support/CodeMap/`.

Ces fichiers contiennent les préférences, les projets récents, la caméra et
l'index de recherche. L'index peut contenir des extraits de fichiers sensibles :
il reste local, n'est jamais transmis et peut être supprimé/reconstruit. Le
modèle téléchargé est stocké dans `<dossier de données>/models/` ; il peut être
supprimé depuis le panneau AI Explain ou manuellement. Le runtime
`llama-server` reste dans le dossier extrait de CodeMap (`runtime/`), pas dans
le dossier de données.

## Mettre à jour

1. Arrêter CodeMap.
2. Conserver le répertoire de données et le modèle téléchargé.
3. Télécharger et vérifier la nouvelle archive.
4. Remplacer le dossier extrait (binaire **et** `runtime/`) par celui de la
   nouvelle archive.

Les préférences, projets récents et le modèle sont conservés. Le runtime est
versionné avec CodeMap ; ne pas mélanger un ancien `runtime/` avec un nouveau
binaire. En cas de changement de schéma SQLite, faire une sauvegarde du
répertoire de données avant la mise à jour.

## Revenir à une version précédente

Conserver les anciennes archives. Pour revenir en arrière :

1. Arrêter CodeMap.
2. Sauvegarder le répertoire de données.
3. Relancer le binaire de la version précédente.

Si la version plus récente a migré le schéma SQLite et que l'ancienne version
refuse la base, restaurer la sauvegarde ou déplacer le répertoire de données
pour repartir d'une base neuve. Aucun outil de migration descendante n'est
fourni.

## Désinstaller

Supprimer le binaire/le dossier extrait. Supprimer éventuellement le répertoire
de données pour effacer préférences et index. Aucun service ni entrée de
registre n'est installé.

## Notes de sécurité

- Binaires non signés : pas d'Authenticode, pas de notarisation macOS, pas de
  signature GPG/cosign pour l'instant.
- Le runtime llama.cpp est téléchargé depuis une URL HTTPS fixe et vérifié par
  SHA-256 avant d'être empaqueté. L'archive finale est vérifiable via
  `SHA256SUMS`. Voir `docs/SECURITY.md`.
- Sous Windows, le runtime dépend du Visual C++ Redistributable Microsoft, non
  embarqué.
- Pas de mise à jour automatique.
- Aucune télémétrie, aucun appel réseau sortant hors téléchargement explicite
  du modèle (et, pour les mainteneurs, des assets runtime au moment du build).
- CodeMap ne modifie jamais le projet analysé ; il est strictement en lecture
  seule.
- Ne pas exposer `--addr` sur une interface réseau : le modèle est local,
  mono-utilisateur, sans authentification.

## En cas de problème

- Vérifier que le port 8080 est libre, ou utiliser `--addr 127.0.0.1:8090`.
- Vérifier que le binaire est exécutable (`chmod +x` sous Linux).
- Consulter le journal de démarrage ; la version et l'adresse y sont affichées.
- Vérifier `GET http://127.0.0.1:8080/api/health`.
- Si SmartScreen bloque, vérifier l'empreinte avant d'autoriser l'exécution.
