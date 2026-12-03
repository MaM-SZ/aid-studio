#!/usr/bin/env bash
set -euo pipefail
root=$(cd "$(dirname "$0")/../.." && pwd)
scratch=$(mktemp -d)
trap 'rm -rf -- "$scratch"' EXIT
export AID_DATA_ROOT="$scratch/data" AID_SH_LIBRARY_MODE=1
source "$root/deploy/aid.sh"
for version in 3.0.1 3.0.3 3.0.4; do
 printf '{\n  "schemaVersion": 1,\n  "productVersion": "%s",\n  "signature": {}\n}\n' "$version" > "$scratch/$version"
done
verify_manifest_signature(){ [[ "$2" != 3.0.4 ]]; }
try_download(){ [[ -f "$1" ]] && cp "$1" "$2"; }
MANIFEST_PRIMARY_URL="$scratch/unavailable"
MANIFEST_CDN_URL="$scratch/3.0.1"
MANIFEST_FALLBACK_URL="$scratch/3.0.3"
fetch_release_manifest
cmp "$RESOLVED_MANIFEST_PATH" "$scratch/3.0.3"
MANIFEST_PRIMARY_URL="$scratch/3.0.4"
fetch_release_manifest
cmp "$RESOLVED_MANIFEST_PATH" "$scratch/3.0.3"
MANIFEST_FALLBACK_URL="$scratch/3.0.1"
if (fetch_release_manifest); then exit 1; fi
echo "PASS unavailable, stale, bad signature and all-stale sources"
