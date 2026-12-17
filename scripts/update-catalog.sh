#!/usr/bin/env bash
# Updates payloads.json (the Payload Manager custom repository, see CUSTOM_REPOSITORIES.md of itsPLK/ps5-payload-manager)
# for the release that was just built: version, file name, download URL, date and SHA-256.
#   scripts/update-catalog.sh <repo owner/name> [<date YYYY-MM-DD>]
# Run by the Release workflow after the release is published; the checksum is read from build/Transmission-<version>.elf.sha256.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"
REPO="${1:?usage: update-catalog.sh <owner/name> [date]}"
DATE="${2:-$(date -u +%F)}"
VERSION="${CATALOG_VERSION:-$(tr -d '[:space:]' <"$ROOT/VERSION")}"   # the Release workflow passes the tag
SHA="$(cut -d' ' -f1 "$ROOT/build/Transmission-$VERSION.elf.sha256")"
python3 -I - "$ROOT/payloads.json" "$REPO" "$VERSION" "$DATE" "$SHA" <<'PY'
import json, re, sys
path, repo, version, date, sha = sys.argv[1:6]
if not re.fullmatch(r"[0-9a-f]{64}", sha): sys.exit("bad SHA-256: " + sha)
with open(path, encoding="utf-8") as f: cat = json.load(f)
p = next(x for x in cat["payloads"] if x["id"] == "transmission-ps5")
name = "Transmission-%s.elf" % version
p.update(filename=name, version=version, last_update=date, checksum=sha,
         url="https://github.com/%s/releases/download/%s/%s" % (repo, version, name),
         source="https://github.com/%s/releases" % repo,
         details_url="https://raw.githubusercontent.com/%s/main/README.md" % repo)
with open(path, "w", encoding="utf-8") as f: json.dump(cat, f, indent=2, ensure_ascii=False); f.write("\n")
PY
