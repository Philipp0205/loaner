#!/usr/bin/env bash
# Full scripts/check.sh in the Playwright container on a clean export of HEAD (same Chrome every time).
# usage: scripts/check-container.sh [out-file]   (default /tmp/check-container-<dir>.out)
# Takes about 7 minutes. Run it in the foreground with a timeout; it prints the four ok lines and "exit N".
set -u
src=$(git rev-parse --show-toplevel) || exit 2
name=$(basename "$src")
out=${1:-/tmp/check-container-$name.out}
work=$(mktemp -d "/tmp/ccheck-$name-XXXX")
git -C "$src" archive HEAD | tar -x -C "$work"
( cd "$work" && git init -q && git add -A && git -c user.name=c -c user.email=c@c commit -qm snap )
docker run --rm --ipc=host -v "$work":/work -w /work mcr.microsoft.com/playwright:v1.64.1-noble \
  bash -c 'npx -y playwright@1.64.1 install chrome >/tmp/ci.log 2>&1 || echo "chrome install failed"; bash scripts/check.sh' > "$out" 2>&1
status=$?
echo "exit $status" >> "$out"
rm -rf "$work"
cat "$out" | grep -E '^(ok|FAIL|exit)' 
exit $status
