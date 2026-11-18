#!/bin/sh
# Checks that every commit in a range is signed off by its author under the Developer Certificate
# of Origin (https://developercertificate.org). Usage: scripts/check-dco.sh <base> <head>
# The commit-msg hook adds the line locally; this catches commits made without the hooks.
set -eu

base=$1
head=$2
failed=0

for commit in $(git rev-list --no-merges "$base..$head"); do
  author="$(git log -1 --format='%an <%ae>' "$commit")"
  if ! git log -1 --format=%B "$commit" | grep -qxF "Signed-off-by: $author"; then
    echo "$(git log -1 --format='%h %s' "$commit")"
    echo "  missing: Signed-off-by: $author"
    failed=1
  fi
done

if [ "$failed" -ne 0 ]; then
  echo
  echo "Sign off each commit above, for example: git rebase --signoff $base"
  echo "Running npm install once sets up the hook that signs off new commits automatically."
  exit 1
fi
echo "Every commit in $base..$head is signed off by its author."
