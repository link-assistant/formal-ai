#!/usr/bin/env bash
# Reproduce a successful partial fetch followed by one failed lazy blob fetch.
set -euo pipefail

scratch=$(mktemp -d "${TMPDIR:-/tmp}/formal-ai-sparse-checkout.XXXXXX")
trap 'rm -rf -- "$scratch"' EXIT
remote="$scratch/remote"
checkout="$scratch/checkout"
git init -q -b main "$remote"
git -C "$remote" config uploadpack.allowFilter true
git -C "$remote" config uploadpack.allowAnySHA1InWant true
mkdir "$remote/source"
printf 'sparse checkout fixture\n' > "$remote/source/required.txt"
git -C "$remote" add source/required.txt
git -C "$remote" -c user.name='CI fixture' -c user.email=fixture@example.invalid \
  -c commit.gpgsign=false commit -qm 'Add a required sparse input'

git clone --quiet --depth=1 --filter=blob:none --no-checkout "file://$remote" "$checkout"
printf 'Fetched the shallow ref without materializing its blobs.\n'
git -C "$checkout" config core.sparseCheckout true
printf '/source/\n' > "$checkout/.git/info/sparse-checkout"

# Only the first materialization attempts to use this unavailable promisor.
git -C "$checkout" remote set-url origin "file://$scratch/unavailable"
if git -C "$checkout" checkout --force main > "$scratch/first.log" 2>&1; then
  echo 'The first checkout should fail while fetching its blob.' >&2
  exit 1
fi
cat "$scratch/first.log"
grep -q 'from promisor remote' "$scratch/first.log"

git -C "$checkout" remote set-url origin "file://$remote"
git -C "$checkout" checkout --quiet --force main
git -C "$checkout" diff --exit-code origin/main -- source/required.txt
test "$(cat "$checkout/source/required.txt")" = 'sparse checkout fixture'
test "$(git -C "$checkout" rev-parse HEAD)" = "$(git -C "$remote" rev-parse HEAD)"
printf 'The second checkout materialized the required blob at the exact same commit.\n'
