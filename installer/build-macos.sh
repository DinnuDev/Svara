#!/usr/bin/env bash
# Builds the macOS installer (.dmg) for Apple silicon and Intel Macs.
#   bash installer/build-macos.sh          asks before installing any build tool
#   bash installer/build-macos.sh --yes    doesn't ask
. "$(dirname "$0")/common.sh"
[ "$(uname -s)" = Darwin ] || stop "This script only works on a Mac."
if ! xcode-select -p >/dev/null 2>&1; then
  xcode-select --install || true
  stop "Apple's command line tools are needed. Finish the installation in the window that opened, then run this again."
fi
need_node
need_rust
exec node installer/build.mjs
