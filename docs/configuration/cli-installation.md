# Troubleshoot a Formal AI CLI installation

When Cargo prints `already installed` and zsh prints `permission denied: formal-ai`,
verify the executable before launching Codex, Claude Code or OpenCode. These
clients start after the shell has launched Formal AI.

## Check the shell and the installed file

Run these commands from the shell that fails:

```sh
command -v formal-ai
type -a formal-ai
cargo install --list
root="${CARGO_INSTALL_ROOT:-${CARGO_HOME:-$HOME/.cargo}}"
ls -ld "$root" "$root/bin" "$root/bin/formal-ai"
file -L "$root/bin/formal-ai"
"$root/bin/formal-ai" --version
```

Set `root` to the directory passed to Cargo with `--root` or configured as
`install.root` when you installed the crate. If the Cargo executable starts by
its full path, put its bin directory first on `PATH` and then run `rehash` in
zsh or open a new shell. If `type -a` shows an alias or function first, check
the corresponding definition in your shell configuration.

```sh
export PATH="$root/bin:$PATH"
rehash
formal-ai --version
```

If the file is a regular, user-owned binary that you trust and only its owner
execute bit is missing, restore the bit with `chmod u+x "$root/bin/formal-ai"`.
To replace a damaged binary, reinstall in the same root. Use your original
`--version` option if you pinned it.

```sh
cargo install formal-ai --locked --force --root "$root"
formal-ai --version
```

Use the user account that installed the executable. Running through `sudo`
can use a different search path and omit user-local Cargo binaries.

## Run the installer diagnosis

In a checkout, run `sh scripts/install.sh doctor` on macOS or Linux, or
`./scripts/install.ps1 -Target doctor` in PowerShell. The check reports the
candidate file and the executable selected through `PATH`, then tries
`--version`. It performs no installation and does not contact the release API.
Set `FORMAL_AI_INSTALL_BIN` to inspect another directory, including the `bin`
directory for a configured Cargo `install.root`. In PowerShell, use
`Get-Command formal-ai -All` to see aliases or functions in the calling session.

If a known executable still fails by full path, the version command and file
metadata distinguish a shell lookup problem from a file or OS execution problem.
On macOS, `ls -le "$root/bin/formal-ai"` can reveal an ACL that the mode bits
alone do not show. The same full-path checks apply to Cargo's
`with-formal-ai` executable.
