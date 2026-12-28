#!/usr/bin/env bash
# Build locally. No update manifests, signing keys or publication are needed.
set -euo pipefail
cd "$(dirname "$0")/.."
# Preserve the tool versions selected by the shell or the CI setup actions.
export PATH="$PATH:$HOME/.cargo/bin:$HOME/.bun/bin:/opt/homebrew/bin:/usr/local/bin"
export HUSKY=0
need() {
  command -v "$1" >/dev/null 2>&1 || { printf '缺少 %s，请参阅 docs/desktop.md\n' "$1" >&2; exit 1; }
}
for cmd in node npm bun rustc cargo; do need "$cmd"; done
platform="$(uname -s)"
case "$platform" in
  Darwin)
    need xcrun
    need rustup
    xcrun --sdk macosx --find swiftc
    export MACOSX_DEPLOYMENT_TARGET=13.5
    # Homebrew and rustup can both provide rustc on the same Mac. Cross targets
    # installed by rustup are only available to that toolchain's compiler.
    mac_targets=(aarch64-apple-darwin x86_64-apple-darwin)
    rustup target add "${mac_targets[@]}"
    compiler="$(rustup which rustc)"
    cargo_bin="$(rustup which cargo)"
    export PATH="$(dirname "$cargo_bin"):$PATH" RUSTC="$compiler"
    rustup show active-toolchain
    "$RUSTC" --version --verbose
    "$cargo_bin" --version
    for arch in "${mac_targets[@]}"; do
      echo "检查 $arch 标准库"
      "$RUSTC" --print target-libdir --target "$arch"
      printf '%s\n' 'pub fn check() -> String { String::new() }' |
        "$RUSTC" --target "$arch" --crate-name whoosh_check --crate-type lib --emit=metadata=- - >/dev/null
    done
    # Local ad-hoc signing by default. A distribution build supplies its own identity.
    export APPLE_SIGNING_IDENTITY="${APPLE_SIGNING_IDENTITY:--}"
    ;;
  Linux)
    need pkg-config
    need bsdtar
    pkg-config --exists webkit2gtk-4.1 gtk+-3.0 ayatana-appindicator3-0.1 || {
      echo '请先按 docs/desktop.md 安装 GTK、WebKitGTK 和 AppIndicator 开发库。' >&2
      exit 1
    }
    export APPIMAGE_EXTRACT_AND_RUN=1 NO_STRIP=1
    ;;
  *) echo '请在 macOS 或 Linux 上运行。' >&2; exit 1 ;;
esac
bun install --frozen-lockfile
if [ "$platform" = Darwin ]; then
  bun run tauri:mac
else
  bun run tauri:linux
fi
bash scripts/check-unix-packages.sh
