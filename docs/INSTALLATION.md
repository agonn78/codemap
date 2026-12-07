# Installation et mise à jour

CodeMap est distribué sous forme d'**archive portable**. Il n'y a ni installateur
MSI/NSIS, ni paquet deb/rpm, ni image Docker. Le binaire est autonome : le
frontend est embarqué et aucun serveur web externe n'est requis.

## Plateformes publiées

| Plateforme | Archive | Validation |
| --- | --- | --- |
| Windows AMD64 | `codemap-windows-amd64.zip` | construite et démarrée sur un runner Windows |
| Linux AMD64 | `codemap-linux-amd64.tar.gz` | construite et démarrée sur un runner Ubuntu |

Linux ARM64, macOS ARM64 et macOS AMD64 sont compilés par la CI, mais **ne sont
pas publiés** : ils ne sont pas exécutés sur un runner natif, et macOS n'est pas
signé/notarisé. Les binaires macOS non signés peuvent être bloqués par Gatekeeper.

## Télécharger

Depuis la page **Releases** du dépôt GitHub, télécharger l'archive de votre
plateforme et le fichier `SHA256SUMS`. Les archives contiennent :

- `codemap.exe` (Windows) ou `codemap` (Linux) ;
- `README.md` ;
- `LICENSE` ;
- `THIRD_PARTY_NOTICES.md` ;
- `INSTALLATION.md` ;
- `VERSION` (version, commit source, date de compilation, plateforme) ;
- `docs/` (documentation et captures d'écran).

Aucun code source, `node_modules` ou fichier temporaire n'est inclus.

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
~~~

- `--addr` doit rester une adresse loopback (`127.0.0.1`, `::1`, `localhost`).
- `--data` désigne un **fichier** SQLite, pas un dossier. L'index est créé à côté
  sous le nom `codemap-index.db`.
- `--version` est une valeur de version rapportée, pas une commande qui affiche
  puis quitte. Utiliser `GET /api/health` ou le journal de démarrage.

## Données locales

Par défaut :

- Windows : `%APPDATA%\CodeMap\codemap.db` et `codemap-index.db` ;
- Linux : `${XDG_CONFIG_HOME:-~/.config}/CodeMap/` ;
- macOS : `~/Library/Application Support/CodeMap/`.

Ces fichiers contiennent les préférences, les projets récents, la caméra et
l'index de recherche. L'index peut contenir des extraits de fichiers sensibles :
il reste local, n'est jamais transmis et peut être supprimé/reconstruit.

## Mettre à jour

1. Arrêter CodeMap.
2. Conserver le répertoire de données.
3. Télécharger et vérifier la nouvelle archive.
4. Remplacer le binaire par celui de la nouvelle archive.

Les préférences et projets récents sont conservés. En cas de changement de
schéma SQLite, faire une sauvegarde du répertoire de données avant la mise à
jour.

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
- Pas de mise à jour automatique.
- Aucune télémétrie, aucun appel réseau sortant.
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
