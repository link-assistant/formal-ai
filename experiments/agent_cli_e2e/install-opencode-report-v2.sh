#!/usr/bin/env bash
# The report scenario uses the maintained OpenCode 2 standalone client.
set -euo pipefail

destination="${1:?Pass the directory for the OpenCode 2 binary}"
version=2.4.5
asset=opencode-linux-x64-baseline.tar.gz
sha256=51a439e5522d4dd05c2ac8e97cf3cfddeffdc3d4116f644acb901741d940fdff
if [ "$(uname -sm)" != 'Linux x86_64' ]; then
  echo 'OpenCode 2 report qualification expects a Linux x86_64 runner' >&2
  exit 1
fi
archive="$(mktemp)"
trap 'rm -f -- "$archive"' EXIT
curl --fail --silent --show-error --location --retry 3 --max-time 60 \
  "https://github.com/anomalyco/opencode/releases/download/v$version/$asset" --output "$archive"
printf '%s  %s\n' "$sha256" "$archive" | sha256sum --check
mkdir -p "$destination"
tar -xzf "$archive" -C "$destination" opencode
test "$("$destination/opencode" --version)" = "$version"
