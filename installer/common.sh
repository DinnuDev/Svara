# Shared by build-macos.sh and build-linux.sh.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
YES=0
if [ "${1:-}" = "--yes" ]; then YES=1; fi

ask() { # yes unless the person says no
  if [ "$YES" = 1 ]; then return 0; fi
  local a
  read -r -p "$1 [Y/n] " a </dev/tty
  case "$a" in [Nn]*) return 1 ;; *) return 0 ;; esac
}
stop() { echo; echo "Stopped: $1" >&2; exit 1; }

node_ok() { command -v node >/dev/null && command -v npm >/dev/null && [ "$(node -p 'process.versions.node.split(".")[0]')" -ge 20 ]; }
need_node() { # keeps its own copy inside this folder, so nothing changes on the rest of the computer
  local tools="$PWD/installer/.tools" arch os file sum base=https://nodejs.org/dist/latest-v22.x
  if [ -x "$tools/node/bin/node" ]; then PATH="$tools/node/bin:$PATH"; fi
  if node_ok && { [ "${SVARA_PRIVATE_NODE:-0}" != 1 ] || [ -x "$tools/node/bin/node" ]; }; then return; fi
  ask "Node.js 20 or newer is needed. Download it into installer/.tools?" || stop "Node.js is needed. Get it from https://nodejs.org."
  case "$(uname -m)" in x86_64) arch=x64 ;; arm64 | aarch64) arch=arm64 ;; *) stop "No ready-made Node.js for $(uname -m). Install it yourself." ;; esac
  if [ "$(uname -s)" = Darwin ]; then os=darwin; else os=linux; fi
  mkdir -p "$tools/node"
  curl -fsSL "$base/SHASUMS256.txt" -o "$tools/node-sums.txt"
  file=$(awk '{print $2}' "$tools/node-sums.txt" | grep -E "^node-v[0-9.]+-$os-$arch\.tar\.gz$") || stop "Couldn't find a Node.js download for this computer."
  curl -fL --progress-bar "$base/$file" -o "$tools/node.tar.gz"
  if command -v sha256sum >/dev/null; then sum=$(sha256sum "$tools/node.tar.gz"); else sum=$(shasum -a 256 "$tools/node.tar.gz"); fi
  [ "${sum%% *}" = "$(grep " $file\$" "$tools/node-sums.txt" | cut -d' ' -f1)" ] || stop "The Node.js download is damaged. Try again."
  tar -xzf "$tools/node.tar.gz" -C "$tools/node" --strip-components 1
  PATH="$tools/node/bin:$PATH"
}
need_rust() {
  local v
  if [ -f "$HOME/.cargo/env" ]; then . "$HOME/.cargo/env"; fi
  if ! command -v cargo >/dev/null; then
    ask "Rust is needed. Install it for your user account from rustup.rs?" || stop "Rust is needed. Get it from https://rustup.rs."
    curl --proto '=https' --tlsv1.2 -fsSL https://sh.rustup.rs | sh -s -- -y --profile minimal
    . "$HOME/.cargo/env"
  fi
  v=$(rustc --version | sed -E 's/^rustc 1\.([0-9]+)\..*/\1/')
  if [ "$v" -lt 97 ] && command -v rustup >/dev/null; then
    ask "Rust 1.$v is too old. Update it?" || stop "Rust 1.97 or newer is needed."
    rustup update stable && rustup default stable
  fi
}
