#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
target="${CARGO_TARGET_DIR:-src-tauri/target}"
case "$(uname -s)" in
  Darwin)
    dir="$target/universal-apple-darwin/release/bundle"
    app="$dir/macos/咻咻小火箭.app"
    plist="$app/Contents/Info.plist"
    test -s "$plist"
    plutil -lint "$plist"
    /usr/libexec/PlistBuddy -c "Print :NSMicrophoneUsageDescription" "$plist"
    exe=$(/usr/libexec/PlistBuddy -c "Print :CFBundleExecutable" "$plist")
    for binary in "$app/Contents/MacOS/$exe" "$app/Contents/Resources/runtime/hevc-alpha";do
      test -x "$binary"
      # -verify_arch consumes all remaining arguments as architectures.
      xcrun lipo "$binary" -info
      xcrun lipo "$binary" -verify_arch arm64 x86_64
    done
    codesign --verify --strict --verbose=2 "$app"
    test -s "$app/Contents/Resources/voice/server.mjs"
    test -s "$app/Contents/Resources/runtime/pipeline/cli.ts"
    test -s "$app/Contents/Resources/resources/freellmapi/server-dist/index.js"
    for disk in "$dir"/dmg/*.dmg;do test -s "$disk";hdiutil verify "$disk";done
    ;;
  Linux)
    dir="$target/release/bundle"
    for pkg in "$dir"/deb/*.deb; do
      test -s "$pkg"
      dpkg-deb --field "$pkg" Package Version Architecture Depends
      listing=$(dpkg-deb -c "$pkg")
      for file in bin/whoosh-rocket lib/whoosh-rocket/runtime/pipeline/cli.ts lib/whoosh-rocket/voice/server.mjs lib/whoosh-rocket/resources/freellmapi/server-dist/index.js share/applications/whoosh-rocket.desktop;do
        grep -Fq "usr/$file" <<<"$listing"
      done
    done
    for pkg in "$dir"/rpm/*.rpm;do
      test -s "$pkg"
      if command -v rpm >/dev/null;then rpm -qp --queryformat '%{NAME} %{VERSION} %{ARCH}\n' "$pkg";fi
    done
    for pkg in "$dir"/appimage/*.AppImage;do
      test -x "$pkg"
      "$pkg" --appimage-offset
    done
    ;;
  *) exit 1 ;;
esac
printf '安装包检查通过，输出目录为 %s\n' "$dir"
