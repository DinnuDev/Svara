#!/usr/bin/env bash
# Builds the Linux installer: .deb on Debian and Ubuntu, .rpm on Fedora and openSUSE, AppImage elsewhere.
#   bash installer/build-linux.sh          asks before installing any build tool
#   bash installer/build-linux.sh --yes    doesn't ask
. "$(dirname "$0")/common.sh"
[ "$(uname -s)" = Linux ] || stop "This script only works on Linux."
ready() { command -v cc && command -v curl && command -v file && command -v patchelf && command -v pkg-config && pkg-config --exists webkit2gtk-4.1 gtk+-3.0 librsvg-2.0; }
if ! ready >/dev/null 2>&1; then
  SUDO=sudo
  if [ "$(id -u)" = 0 ]; then SUDO=""; fi
  ask "System build libraries are missing. Install them with your package manager?" || stop "The build libraries are needed. See https://tauri.app/start/prerequisites."
  if command -v apt-get >/dev/null; then
    $SUDO apt-get update
    $SUDO apt-get install -y build-essential curl file pkg-config patchelf libwebkit2gtk-4.1-dev libgtk-3-dev librsvg2-dev
  elif command -v dnf >/dev/null; then
    $SUDO dnf install -y gcc gcc-c++ make curl file pkgconf-pkg-config patchelf rpm-build webkit2gtk4.1-devel gtk3-devel librsvg2-devel
  elif command -v zypper >/dev/null; then
    $SUDO zypper install -y gcc gcc-c++ make curl file pkg-config patchelf rpm-build webkit2gtk3-devel gtk3-devel librsvg-devel
  elif command -v pacman >/dev/null; then
    $SUDO pacman -S --needed --noconfirm base-devel curl file patchelf webkit2gtk-4.1 gtk3 librsvg
  else
    stop "Your package manager isn't recognised. See https://tauri.app/start/prerequisites."
  fi
fi
need_node
need_rust
exec node installer/build.mjs
