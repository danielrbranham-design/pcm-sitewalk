#!/usr/bin/env bash
# Publish the current app (docs/) to the TEST COPY: a second repo whose GitHub Pages site is
#   https://danielrbranham-design.github.io/pcm-sitewalk-test/
# The test copy has its own storage on the phone (separate from the real app), a red "TEST COPY" label,
# and shows as "SiteWalk TEST" on the Home Screen. Try changes there first, then push to main for everyone.
# usage: tools/publish_test.sh [test-repo-url]
set -euo pipefail
REPO="${1:-https://github.com/danielrbranham-design/pcm-sitewalk-test}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
WORK="$(mktemp -d)"
SITE="$WORK/site"
if ! git clone -q --depth 1 "$REPO" "$SITE" 2>/dev/null; then
  mkdir -p "$SITE"; git -C "$SITE" init -q -b main; git -C "$SITE" remote add origin "$REPO"
fi
# replace everything with the current app
if [ -n "$(git -C "$SITE" ls-files)" ]; then git -C "$SITE" rm -rq --cached . && git -C "$SITE" clean -fdxq; fi
cp -R "$ROOT/docs/." "$SITE/"
# test identity
sed -i 's/instance: ""/instance: "test"/' "$SITE/config.js"
sed -i 's/"name": "PCM SiteWalk 360"/"name": "SiteWalk TEST"/; s/"short_name": "SiteWalk 360"/"short_name": "SiteWalk TEST"/' "$SITE/manifest.webmanifest"
grep -q 'instance: "test"' "$SITE/config.js" || { echo "couldn't mark config.js as the test copy"; exit 1; }
VER="$(sed -n 's/.*version: "\([^"]*\)".*/\1/p' "$ROOT/docs/config.js")"
git -C "$SITE" add -A
git -C "$SITE" -c user.name="SiteWalk publisher" -c user.email="noreply@anthropic.com" commit -qm "Test copy of $VER ($(git -C "$ROOT" rev-parse --short HEAD))" || echo "nothing changed"
git -C "$SITE" push -q -u origin main
echo "Published $VER to the test copy: https://danielrbranham-design.github.io/pcm-sitewalk-test/"
