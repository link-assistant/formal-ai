#!/usr/bin/env bash
# Replay Cargo's freshness check and zsh startup with a controlled install root.
set -euo pipefail

scratch="$(mktemp -d)"
trap 'rm -rf "$scratch"' EXIT
root="$scratch/install"
mkdir -p "$root/bin"
package='formal-ai 0.359.6 (registry+https://github.com/rust-lang/crates.io-index)'
printf '[v1]\n"%s" = ["formal-ai", "with-formal-ai"]\n' "$package" > "$root/.crates.toml"

# The scripts stand in for registered executables. They prove the shell reaches
# the executable without building Formal AI or opening any client.
for name in formal-ai with-formal-ai; do
  printf '#!/bin/sh\nprintf "fixture started: %%s\\n" "$*"\n' > "$root/bin/$name"
done
chmod 644 "$root/bin/formal-ai"
chmod 755 "$root/bin/with-formal-ai"

# Cargo may ask rustc for its version and host. Stop if Cargo tries to compile.
printf '#!/bin/sh\ncase " $* " in *" --crate-name "*) exit 99;; esac\nexec "$@"\n' > "$scratch/guard"
chmod 755 "$scratch/guard"
export RUSTC_WRAPPER="$scratch/guard"
export CARGO_TARGET_DIR="$scratch/target"
export CARGO_BUILD_JOBS=1

zsh_bin="${ZSH_BIN:-zsh}"
cargo --version
"$zsh_bin" --version
printf '\n$ cargo install formal-ai --version =0.359.6 --root <scratch>/install\n'
cargo_stdout="$scratch/cargo.log"
if ! cargo install formal-ai --version '=0.359.6' --root "$root" > "$cargo_stdout" 2>&1; then
  cat "$cargo_stdout"
  exit 1
fi
# Do not retain installation paths from the test host.
sed "s|$scratch|<scratch>|g" "$cargo_stdout"
grep -q 'Ignored package .*already installed' "$cargo_stdout"

for tool in opencode claude codex; do
  printf '\n$ formal-ai with %s\n' "$tool"
  status=0
  denial="$(PATH="$root/bin" "$zsh_bin" -f -c 'formal-ai with "$1"' zsh "$tool" 2>&1)" || status=$?
  printf '%s\n' "$denial"
  [[ "$status" == 126 && "$denial" == *'permission denied: formal-ai'* ]]
done

printf '\n$ chmod u+x <scratch>/install/bin/formal-ai\n'
chmod u+x "$root/bin/formal-ai"
for tool in opencode claude codex; do
  printf '$ formal-ai with %s\n' "$tool"
  PATH="$root/bin" "$zsh_bin" -f -c 'formal-ai with "$1"' zsh "$tool"
done
