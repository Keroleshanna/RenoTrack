#!/usr/bin/env bash
# QA-ONLY (Slice 3). Independent look at the package CI produced.
set -euo pipefail
cd "$1"
# `! command` is exempt from `set -e`, so emptiness is checked explicitly.
none() { local found; found=$(cat); if [ -n "$found" ]; then echo "$found"; echo "FAILED: $1"; exit 1; fi; }
echo "== top level"; ls -A
[ "$(ls -A | LC_ALL=C sort | tr '\n' ' ')" = "RUNBOOK.md api migrations provisioning website " ]
echo "== files: $(find . -type f | wc -l); size: $(du -sh . | cut -f1)"; find . -maxdepth 2 -type d | sort
find . -type f | sed 's/.*\.//' | sort | uniq -c | sort -rn
echo "== forbidden names (must be empty)"
{ find . | grep -iE '/(bin|obj|qa|node_modules|\.git|\.github|storage)(/|$)|appsettings\..+\.json|secrets\.json|launchsettings|\.(mdf|ldf|bak|db|pfx|pem|key|env|user|yml|yaml|mjs|sh|ps1|cs|bak)$|mutat|rehearsal|qa-slice' || true; } | none "forbidden file"
echo "== settings are the tracked files"
cmp api/appsettings.json "$GITHUB_WORKSPACE/src/RenoTrack.Api/appsettings.json"
cmp website/appsettings.json "$GITHUB_WORKSPACE/src/RenoTrack.Website/appsettings.json"
cmp RUNBOOK.md "$GITHUB_WORKSPACE/RUNBOOK.md"
echo "== secrets in text files (must be empty)"
{ grep -rInE --include='*.json' --include='*.config' --include='*.html' --include='*.md' -e '-----BEGIN [A-Z ]*PRIVATE KEY|(Password|Pwd) *= *[^;" ]+;|User Id *=|ghp_[A-Za-z0-9]{20}' . || true; grep -rIlE --include='*.js' --include='*.css' -e '-----BEGIN [A-Z ]*PRIVATE KEY|ghp_[A-Za-z0-9]{20}' . || true; } | none "secret-like text"
echo "== bundle manifests (must name no settings, secrets or database file)"
for b in migrations/*; do
  ls -l "$b"
  { grep -aoE 'appsettings[A-Za-z.]*\.json|secrets\.json|launchSettings\.json|[A-Za-z0-9_-]+\.(mdf|ldf|pfx)' "$b" || true; } | sort -u | none "file inside the bundle"
done
echo "PACKAGE AUDIT PASSED"
