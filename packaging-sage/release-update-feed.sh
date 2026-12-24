#!/usr/bin/env bash

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd -P)"
# shellcheck source=lib/common.sh
source "$SCRIPT_DIR/lib/common.sh"

usage() {
  cat <<'EOF'
usage: bash packaging-sage/release-update-feed.sh --app <staging/Sage.app> --url <https://.../Sage-<version>-mac.zip> <--plan|--execute> [--notes "..."] [--replace]

--plan records the intended notarized app zip + Squirrel.Mac update feed generation steps without modifying release outputs.
--execute verifies the stapled app notarization receipt and paired release DMG, archives packaging-sage/release/Sage-<version>-mac.zip via ditto, and atomically writes packaging-sage/release/latest-mac.json via scripts/write-update-manifest.mjs.
EOF
}

app=''
release_url=''
notes=''
mode=''
replace=0
while [[ $# -gt 0 ]]; do
  case "$1" in
    --app)
      [[ $# -ge 2 ]] || die '--app requires a path'
      app="$2"
      shift 2
      ;;
    --url)
      [[ $# -ge 2 ]] || die '--url requires an https:// URL'
      release_url="$2"
      shift 2
      ;;
    --notes)
      [[ $# -ge 2 ]] || die '--notes requires a string'
      notes="$2"
      shift 2
      ;;
    --plan)
      [[ -z "$mode" ]] || die 'choose exactly one of --plan or --execute'
      mode='plan'
      shift
      ;;
    --execute)
      [[ -z "$mode" ]] || die 'choose exactly one of --plan or --execute'
      mode='execute'
      shift
      ;;
    --replace)
      replace=1
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      usage >&2
      die "unknown argument: $1"
      ;;
  esac
done

[[ -n "$app" ]] || die '--app is required'
[[ -n "$release_url" ]] || die '--url is required'
[[ -n "$mode" ]] || die 'choose exactly one of --plan or --execute'
[[ "$release_url" =~ ^https://[^/@[:space:]]+/[^[:space:]]+$ ]] || die '--url must be an https:// URL with no embedded credentials'

prepare_output_roots
[[ -d "$app" && ! -L "$app" ]] || die "Sage.app is missing or a symlink: $app"
app="$(canonical_existing_path "$app")"
assert_descendant_path "$app" "$STAGING_ROOT"
[[ "$(basename "$app")" == 'Sage.app' ]] || die 'update archive source must be named Sage.app'

VERSION="$(config_value version)"
DISTRIBUTION="$(config_value distribution)"
NOTARIZED="$(config_value signing.notarized)"
DMG_FILE="$(config_value dmg.fileName)"
[[ "$VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+([-.][A-Za-z0-9.]+)?$ ]] || die "invalid version in product.json: $VERSION"
[[ "$DMG_FILE" == "$(basename "$DMG_FILE")" && "$DMG_FILE" =~ ^[A-Za-z0-9][A-Za-z0-9._-]*\.dmg$ ]] \
  || die 'configured DMG filename must be a safe .dmg basename'

zip_name="Sage-${VERSION}-mac.zip"
zip_out="$RELEASE_ROOT/$zip_name"
feed_out="$RELEASE_ROOT/latest-mac.json"
dmg_in="$RELEASE_ROOT/$DMG_FILE"
plan_out="$app.update-feed-plan.txt"
notarization_receipt="$app.notarization-receipt.json"

assert_descendant_path "$zip_out" "$RELEASE_ROOT"
assert_descendant_path "$feed_out" "$RELEASE_ROOT"
assert_descendant_path "$dmg_in" "$RELEASE_ROOT"
assert_descendant_path "$plan_out" "$STAGING_ROOT"
assert_descendant_path "$notarization_receipt" "$STAGING_ROOT"
[[ ! -L "$plan_out" ]] || die "plan output must not be a symlink: $plan_out"

tmp_plan="$(mktemp "$STAGING_ROOT/.update-feed-plan.XXXXXX")"
cat > "$tmp_plan" <<EOF
schemaVersion=1
product=Sage
version=$VERSION
distribution=$DISTRIBUTION
notarized=$NOTARIZED
source=${app#$REPO_ROOT/}
zipOutput=packaging-sage/release/$zip_name
feedOutput=packaging-sage/release/latest-mac.json
releaseUrl=$release_url
steps=verify-release-distribution,verify-notarization-receipt,codesign-verify,ditto-zip,write-update-manifest,atomic-replace
EOF
mv -f "$tmp_plan" "$plan_out"

if [[ "$mode" == 'plan' ]]; then
  say "update feed plan written without creating zip or manifest: ${plan_out#$REPO_ROOT/}"
  exit 0
fi

[[ "$DISTRIBUTION" == 'release' && "$NOTARIZED" == 'true' ]] \
  || die 'release-update-feed --execute requires product.json distribution=release and signing.notarized=true (ADR-0539)'
[[ -f "$notarization_receipt" && ! -L "$notarization_receipt" ]] \
  || die 'Sage.app.notarization-receipt.json is required; notarize Sage.app first'
[[ -f "$dmg_in" && ! -L "$dmg_in" ]] \
  || die "paired release DMG is required; run dmg.sh first: $dmg_in"
[[ -s "$dmg_in" ]] || die "paired release DMG is empty: $dmg_in"

if [[ -e "$zip_out" || -L "$zip_out" || -e "$feed_out" || -L "$feed_out" ]]; then
  [[ "$replace" -eq 1 ]] || die 'release zip or latest-mac.json already exists; pass --replace to overwrite'
fi

require_command codesign
require_command ditto

node "$PACKAGING_SAGE_ROOT/scripts/verify-bundle.mjs" "$app"
node "$PACKAGING_SAGE_ROOT/scripts/verify-notarization-receipt.mjs" "$app" "$notarization_receipt"
codesign --verify --deep --strict "$app" || die 'Sage.app code signature is invalid'

work="$(mktemp -d "$STAGING_ROOT/.update-feed.XXXXXX")"
chmod 700 "$work"
cleanup_work() {
  local status=$?
  trap - EXIT INT TERM
  if [[ -e "$work" || -L "$work" ]]; then
    remove_owned_path "$work" "$STAGING_ROOT" || true
  fi
  exit "$status"
}
trap cleanup_work EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

staged_zip="$work/$zip_name"
staged_feed="$work/latest-mac.json"
ditto -c -k --keepParent "$app" "$staged_zip" || die 'ditto failed to create Squirrel.Mac zip archive'
chmod 0644 "$staged_zip"

node "$PACKAGING_SAGE_ROOT/scripts/write-update-manifest.mjs" \
  --version "$VERSION" \
  --zip "$staged_zip" \
  --dmg "$dmg_in" \
  --url "$release_url" \
  --receipt "$notarization_receipt" \
  --out "$staged_feed" \
  --notes "$notes"

mv -f "$staged_zip" "$zip_out"
mv -f "$staged_feed" "$feed_out"
say "wrote ${zip_out#$REPO_ROOT/} and ${feed_out#$REPO_ROOT/}"
