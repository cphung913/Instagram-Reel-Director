#!/usr/bin/env bash
# Copies pstack, Lauren Tan's agent skills, into .claude at one exact commit of
# https://github.com/cursor/plugins. Run it again with a newer commit to update.
set -euo pipefail

commit=${1:-}
if ! [[ $commit =~ ^[0-9a-f]{40}$ ]]; then
  echo "Usage: scripts/update-pstack.sh FULL_COMMIT_SHA" >&2
  exit 1
fi
cd "$(dirname "$0")/.."
target=$PWD/.claude
list=$target/pstack-files.txt
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

git init --quiet "$work/repo"
git -C "$work/repo" fetch --quiet --depth 1 https://github.com/cursor/plugins "$commit"
git -C "$work/repo" archive FETCH_HEAD harness/pstack/claude-code | tar -xf - -C "$work"
source=$work/harness/pstack/claude-code

# Not needed to use the skills: pictures, one tool's own tests, and the plugin's manifests.
rm -rf "$source"/docs/guide/images "$source"/skills/*/scripts/test \
  "$source/.claude-plugin" "$source/plugin.json"
mv "$source/LICENSE" "$source/LICENSE-pstack"
(cd "$source" && find . -type f | sed 's|^\./||' | LC_ALL=C sort) > "$work/files"

# Settings and hooks would run by themselves, so they are never taken over unseen.
if grep -E '(^|/)(settings[^/]*\.json|hooks/.*|\.mcp\.json)$' "$work/files" >&2; then
  echo "This version of pstack brings the settings or hooks above. Nothing was changed." >&2
  exit 1
fi

touch "$work/old"
if [ -f "$list" ]; then sed '/^#/d' "$list" > "$work/old"; fi
# Checked before anything is removed, so that a refusal changes nothing.
while IFS= read -r file; do
  if [ -e "$target/$file" ] && ! grep -qxF -- "$file" "$work/old"; then
    echo "$target/$file is not from pstack and would be overwritten. Rename it first." >&2
    exit 1
  fi
done < "$work/files"

write_list() {
  echo "# Written by scripts/update-pstack.sh. cursor/plugins commit:"
  echo "# $commit"
  cat "$@"
}
mkdir -p "$target"
# Names old and new files until the end, so that an interrupted run can be repeated.
write_list "$work/old" "$work/files" > "$list"
# Only what pstack brought last time is removed, so the project's own skills stay.
while IFS= read -r file; do rm -f "$target/$file"; done < "$work/old"
find "$target" -type d -empty -delete
cp -R "$source/." "$target/"
write_list "$work/files" > "$list"
echo "pstack is at $commit"
