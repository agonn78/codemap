#!/usr/bin/env bash
# Generate readable GitHub Release notes from the commits since the previous
# tag. The workflow validates the tag and the build before calling this script.
#
# Usage: scripts/release-notes.sh <tag> [output]
set -euo pipefail

tag="${1:?usage: release-notes.sh <tag> [output] [version]}"
out="${2:-RELEASE_NOTES.md}"
version="${3:-}"
if [ "$tag" = "dry-run" ]; then
  commit="$(git rev-parse HEAD)"
  short="$(git rev-parse --short HEAD)"
  previous="$(git describe --tags --abbrev=0 HEAD 2>/dev/null || true)"
  if [ -n "$previous" ]; then
    range="$previous..HEAD"
  else
    range="HEAD"
  fi
  title="CodeMap ${version:-dry-run}"
else
  if ! [[ "$tag" =~ ^v(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$ ]]; then
    echo "release-notes: invalid tag $tag" >&2
    exit 1
  fi
  version="${version:-${tag#v}}"
  commit="$(git rev-parse --verify "$tag^{commit}")"
  short="$(git rev-parse --short "$tag^{commit}")"
  previous="$(git describe --tags --abbrev=0 "$tag^" 2>/dev/null || true)"
  if [ -n "$previous" ]; then
    range="$previous..$tag"
  else
    range="$tag"
  fi
  title="CodeMap $tag"
fi
build_date="${BUILD_DATE:-$(date -u +%Y-%m-%dT%H:%M:%SZ)}"

{
  printf '# %s\n\n' "$title"
  printf '**Commit source :** `%s`  \n' "$short"
  printf '**Date de compilation :** %s\n\n' "$build_date"
  printf '## Changements\n\n'
  if [ -f "docs/releases/$tag.md" ]; then
    cat "docs/releases/$tag.md"
    printf '\n'
  else
    git log "$range" --no-merges --max-count=200 --pretty=format:'- %s (`%h`)'
    printf '\n\n'
  fi
  printf '## Plateformes publiées\n\n'
  printf '| Plateforme | Archive |\n| --- | --- |\n'
  printf '| Windows AMD64 | `codemap-windows-amd64.zip` |\n'
  printf '| Linux AMD64 | `codemap-linux-amd64.tar.gz` |\n\n'
  printf 'Linux ARM64, macOS ARM64 et macOS AMD64 sont compilés par la CI mais ne\n'
  printf 'sont pas publiés : leur fonctionnement n'"'"'est pas validé sur un runner\n'
  printf 'natif et macOS n'"'"'est pas signé/notarisé.\n\n'
  printf '## Installation\n\n'
  printf 'Instructions détaillées : `INSTALLATION.md` dans chaque archive.\n\n'
  printf '1. Télécharger l'"'"'archive de votre plateforme.\n'
  printf '2. Vérifier son empreinte avec `SHA256SUMS`.\n'
  printf '3. Extraire l'"'"'archive et lancer `codemap.exe` (Windows) ou `codemap` (Linux).\n'
  printf '4. L'"'"'interface locale s'"'"'ouvre sur `http://127.0.0.1:8080`.\n\n'
  printf '## Vérification\n\n'
  printf 'Le fichier `SHA256SUMS` accompagne les archives. Exemple Linux :\n\n'
  printf '```bash\nsha256sum -c SHA256SUMS\n```\n\n'
  printf 'Windows (PowerShell) :\n\n'
  printf '```powershell\nGet-FileHash .\\codemap-windows-amd64.zip -Algorithm SHA256\n```\n\n'
  printf '## Limitations connues\n\n'
  printf -- '- Binaires non signés : SmartScreen peut demander une confirmation ; aucun\n'
  printf '  mécanisme de mise à jour automatique.\n'
  printf -- '- Pas de publication macOS (non notarisée) ni Linux ARM64 (non exécuté).\n'
  printf -- '- CodeMap reste local, mono-utilisateur, sans authentification ; ne pas\n'
  printf '  exposer le serveur au réseau.\n'
  printf -- '- L'"'"'index FTS local peut contenir des extraits de fichiers sensibles ; il\n'
  printf '  reste dans le répertoire de données et est reconstructible.\n'
  printf -- '- Les cartes de 500 000 fichiers restent expérimentales.\n'
  printf -- '- Pas de Docker, GitHub Packages, MSI/NSIS, deb/rpm, AppImage ni DMG.\n\n'
  printf '## Licence\n\n'
  printf 'CodeMap est distribué sous la licence du fichier `LICENSE`. Les composants\n'
  printf 'tiers sont détaillés dans `THIRD_PARTY_NOTICES.md`.\n'
} > "$out"

echo "release notes: $out"