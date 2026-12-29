#!/usr/bin/env bash
set -euo pipefail

# Installs node dependencies and classifies npm's stderr so that upstream
# deprecation notices never fail CI, while genuinely unexpected diagnostics
# (network errors, ERESOLVE conflicts, install failures) still do.
#
# Deprecation warnings are matched by PACKAGE NAME, never by exact version.
# Transitive dependencies float without any change on our side, so pinning a
# version here makes CI fail the moment a dependency resolves to a new patch
# (issue #796: glob@7.2.3 was classified, glob@10.5.0 was not, and every
# desktop build plus the .vsix package job failed on a warning we do not own).
#
# npm 11 reports dependencies whose install/postinstall scripts have no
# decision in `allowScripts`. Newer npm calls this warning `install-scripts`.
# Keep both versions actionable so required native and browser installs are
# reviewed before a package or test tries to use them.
#
# Set INSTALL_NODE_DEPENDENCIES_VERBOSE=1 to trace stderr classification and
# capture node-gyp phases in a failed npm lifecycle. Off by default.

directory="${1:?usage: install-node-dependencies.sh DIRECTORY}"
verbose="${INSTALL_NODE_DEPENDENCIES_VERBOSE:-0}"
mode="${INSTALL_NODE_DEPENDENCIES_MODE:-install}"
case "$mode" in
  install|ci) ;;
  *) echo "Unsupported dependency installation mode: $mode" >&2; exit 2 ;;
esac

stderr_log="$(mktemp)"
unexpected="$(mktemp)"
unreviewed_scripts="$(mktemp)"
trap 'rm -f "$stderr_log" "$unexpected" "$unreviewed_scripts"' EXIT

trace() {
  [[ "$verbose" == "1" ]] || return 0
  printf 'install-node-dependencies: %s\n' "$*" >&2
}

trace "installing in '$directory' (npm $(npm --version 2>/dev/null || echo unknown))"

# Opt in only for a host-Node install; later Electron rebuilds keep their own headers.
# node-gyp >= 12 prefers this package-config namespace over deprecated npm config.
# https://github.com/nodejs/node-gyp/blob/v12.4.0/lib/node-gyp.js
install_environment=(env)
case "${INSTALL_NODE_DEPENDENCIES_USE_NODE_HEADERS:-0}" in
  0) ;;
  1)
    effective_config="$(mktemp)"
    trap 'rm -f "$stderr_log" "$unexpected" "$unreviewed_scripts" "$effective_config"' EXIT
    if ! npm --prefix "$directory" config list --json >"$effective_config" 2>>"$stderr_log"; then
      cat "$stderr_log" >&2
      exit 1
    fi
    if ! host_node_headers="$(node - "$effective_config" <<'NODE'
const fs = require('node:fs');
const path = require('node:path');
function installedHeaders() {
  const file = process.argv[2];
  if (fs.statSync(file).size > 1024 * 1024) throw Error('npm configuration exceeds metadata bound');
  const config = JSON.parse(fs.readFileSync(file, 'utf8'));
  const keys = ['nodedir', 'target', 'runtime', 'dist-url', 'disturl', 'devdir'];
  const configured = value => value !== undefined && value !== null && value !== '';
  if (keys.some(key => configured(config[key]))) return null;
  for (const name of Object.keys(process.env)) {
    const option = name.toLowerCase().replace(/^npm_(?:package_config_node_gyp_|config_)/u, '').replaceAll('_', '-');
    if (/^npm_(?:package_config_node_gyp_|config_)/iu.test(name) && keys.includes(option)) return null;
  }
  const prefix = path.dirname(path.dirname(fs.realpathSync(process.execPath)));
  const directory = path.join(prefix, 'include', 'node');
  for (const name of ['node.h', 'config.gypi', 'node_version.h']) {
    const observed = fs.statSync(path.join(directory, name));
    if (!observed.isFile() || observed.size === 0 || observed.size > 8 * 1024 * 1024) {
      throw Error('Installed Node headers are missing or exceed their metadata bound');
    }
  }
  const versionFile = path.join(directory, 'node_version.h');
  if (fs.statSync(versionFile).size > 64 * 1024) throw Error('Node version header exceeds metadata bound');
  const text = fs.readFileSync(versionFile, 'utf8');
  const version = ['MAJOR', 'MINOR', 'PATCH'].map(part => {
    const match = new RegExp('^\\s*#\\s*define\\s+NODE_' + part + '_VERSION\\s+(\\d+)\\s*$', 'm').exec(text);
    if (!match) throw Error('Installed Node version header is incomplete');
    return Number(match[1]);
  }).join('.');
  if (version !== process.versions.node) throw Error('Installed Node headers do not match the executing Node version');
  return prefix;
}
const prefix = installedHeaders();
if (prefix !== null) process.stdout.write(prefix);
NODE
    )"; then
      exit 1
    fi
    if [[ -n "$host_node_headers" ]]; then
      trace "using headers from the installed Node distribution"
      install_environment=(env "npm_package_config_node_gyp_nodedir=$host_node_headers")
    else
      trace "using caller-configured native build headers"
    fi
    ;;
  *) echo "Unsupported installed Node header selection mode" >&2; exit 2 ;;
esac

if [[ "$verbose" == "1" ]]; then
  install_environment+=("npm_package_config_node_gyp_loglevel=verbose")
fi

# Published VS Code tags can predate the current lifecycle review. Keep their
# npm diagnostics and exit status while using the same installed headers.
historical_vscode_tag="${INSTALL_NODE_DEPENDENCIES_HISTORICAL_VSCODE_TAG:-}"
if [[ -n "$historical_vscode_tag" ]]; then
  if [[ "$directory" != "vscode" || "$mode" != "ci" || ! "$historical_vscode_tag" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
    echo "Historical VS Code dependencies require a stable tag and the locked vscode install" >&2
    exit 2
  fi
  "${install_environment[@]}" npm ci --prefix "$directory" --no-audit --no-fund
  exit
fi

if ! "${install_environment[@]}" npm --prefix "$directory" "$mode" --no-audit --no-fund 2>>"$stderr_log"; then
  cat "$stderr_log" >&2
  exit 1
fi

trace "npm install succeeded; classifying $(wc -l <"$stderr_log" | tr -d ' ') stderr line(s)"

# Upstream deprecations we have reviewed and cannot fix from this repository.
# Keyed by package name only -- see the note above about version floats.
# "<package>|<title>|<tracking url>". One entry per reviewed package name.
#
# glob is pulled in by two independent chains, so it is attributed to the one
# we can actually act on: @link-assistant/web-capture -> archiver@7.0.1 ->
# archiver-utils@5.0.2 -> glob@10.5.0. (electron-builder separately pulls
# glob@7.2.3.) Upstream deprecated every glob below 12.x, including the very
# releases that fix CVE-2025-64756, so the warning is unavoidable noise rather
# than an actionable vulnerability -- see isaacs/node-glob#644.
reviewed_deprecations=(
  "inflight|electron-builder upstream deprecation|https://github.com/electron-userland/electron-builder/issues/10016"
  "boolean|electron-builder upstream deprecation|https://github.com/electron-userland/electron-builder/issues/10016"
  "glob|archiver/electron-builder upstream deprecation|https://github.com/isaacs/node-glob/issues/644"
)
# The pinned Windows ARM packaging protocol also rebuilds older selected tags.
if [[ "${INSTALL_NODE_DEPENDENCIES_WINDOWS_ARM_PACKAGING:-0}" == "1" && ! -f "$directory/scripts/check-package-dependencies.mjs" ]]; then
  reviewed_deprecations+=(
    "rimraf|legacy Desktop installer|https://github.com/electron/windows-installer/pull/599"
    "lodash.isequal|legacy Desktop updater|https://github.com/electron-userland/electron-builder/issues/10016"
    "whatwg-encoding|legacy Desktop decoder|https://github.com/cheeriojs/cheerio/pull/5157"
    "node-domexception|legacy Desktop fetch-blob|https://github.com/node-fetch/fetch-blob/issues/175"
  )
fi

# Extracts the package name from "npm warn deprecated <name>@<version>: ...".
# Handles scoped packages (@scope/name@version) by stripping the version only
# from the last '@'.
deprecated_package_name() {
  local line="$1" spec name
  spec="${line#*npm warn deprecated }"
  spec="${spec%%:*}"
  # Strip the trailing @version. Removing the *last* '@' preserves a leading
  # @scope, so "@scope/pkg@1.2.3" yields "@scope/pkg" and "glob@10.5.0" yields
  # "glob". Guard the case where npm printed no version at all.
  name="${spec%@*}"
  printf '%s' "${name:-$spec}"
}

# Extracts the package name from an `npm warn allow-scripts` entry such as
# "  @vscode/vsce-sign@2.0.9 (postinstall: node ./src/postinstall.js)". Same
# last-'@' rule as above, so scopes survive and versions never leak into the
# command we suggest.
install_script_package_name() {
  local entry="$1" spec name
  spec="${entry%% *}"
  name="${spec%@*}"
  printf '%s' "${name:-$spec}"
}

while IFS= read -r line; do
  case "$line" in
    "")
      continue
      ;;
    "npm warn install-scripts .npmrc allow-scripts setting is being ignored because package.json declares its own allowScripts field")
      # npm 11 reports the source of the policy even without pending approvals.
      echo "::notice title=Package install policy::${line#npm warn install-scripts }"
      ;;
    *"npm warn allow-scripts"* | *"npm warn install-scripts"*)
      entry="${line#*npm warn }"
      entry="${entry#allow-scripts}"
      entry="${entry#install-scripts}"
      entry="${entry#"${entry%%[![:space:]]*}"}"
      case "$entry" in
        "" | "Run "* | *" install scripts not yet covered by allowScripts:")
          # The banner and the closing advice carry no package of their own.
          trace "allow-scripts banner: ${entry:-<blank>}"
          ;;
        *)
          trace "unreviewed install script: $entry"
          printf '%s\n' "$entry" >>"$unreviewed_scripts"
          ;;
      esac
      ;;
    *"npm warn deprecated "*)
      package="$(deprecated_package_name "$line")"
      classified=0
      for entry in "${reviewed_deprecations[@]}"; do
        if [[ "${entry%%|*}" == "$package" ]]; then
          rest="${entry#*|}"
          trace "classified '$package' as ${rest%%|*}"
          echo "::notice title=${rest%%|*}::${line#npm warn } See ${rest#*|}"
          classified=1
          break
        fi
      done
      if [[ "$classified" == "0" ]]; then
        trace "deprecation for '$package' is not on the reviewed allowlist"
        printf '%s\n' "$line" >>"$unexpected"
      fi
      ;;
    *)
      trace "unrecognized diagnostic: $line"
      printf '%s\n' "$line" >>"$unexpected"
      ;;
  esac
done <"$stderr_log"

status=0

if [[ -s "$unexpected" ]]; then
  echo "Unexpected npm stderr; update dependencies or explicitly classify the diagnostic:" >&2
  cat "$unexpected" >&2
  status=1
fi

if [[ -s "$unreviewed_scripts" ]]; then
  packages=()
  while IFS= read -r entry; do
    packages+=("$(install_script_package_name "$entry")")
  done <"$unreviewed_scripts"
  {
    echo "Unreviewed npm install scripts in '$directory'. Review each package and"
    echo "record its allow or deny decision in package.json. To allow required scripts:"
    sed 's/^/  /' "$unreviewed_scripts"
    echo "  npm --prefix $directory approve-scripts --no-allow-scripts-pin ${packages[*]}"
    echo "--no-allow-scripts-pin records the package NAME only. A pinned version would"
    echo "unreview itself on the next float, which is how issue #796 broke CI."
  } >&2
  status=1
fi

if [[ "$status" != "0" ]]; then
  exit 1
fi

trace "all stderr lines classified as reviewed upstream deprecations"
