#!/usr/bin/env bash
set -euo pipefail

version="${1:?usage: smoke-test-published-crate.sh VERSION}"
install_root="$(mktemp -d)"
trap 'rm -rf "$install_root"' EXIT

# Install from the registry, never from the checkout, so this proves the exact
# artifact users receive can compile and start. `wait-for-crate.rs` runs first
# and handles registry-index propagation.
cargo install formal-ai \
  --version "=${version}" \
  --locked \
  --root "$install_root"
export PATH="$install_root/bin:$PATH"
for cli in formal-ai with-formal-ai; do
  install_path="$install_root/bin/$cli"
  if [[ ! -x "$install_path" || "$(command -v "$cli")" != "$install_path" ]]; then
    printf 'Cargo install did not provide an executable %s on PATH at %s\n' "$cli" "$install_path" >&2
    exit 1
  fi
  "$cli" --version
done
"$install_root/bin/formal-ai" --help >/dev/null
