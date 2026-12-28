#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
target="${CARGO_TARGET_DIR:-src-tauri/target}"
version=$(node -p "require('./src-tauri/tauri.conf.json').version")
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
check_update_info() {
  local info
  info=$("$1" --print-update-info)
  printf '%s reports updater version and format %s\n' "$1" "$info"
  test "$info" = "$version $2"
}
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
    # Tauri strips the first path component. Exercise that layout, including
    # the executable flags and code signature after unpacking the archive.
    archive="$dir/macos/咻咻小火箭.app.tar.gz"
    COPYFILE_DISABLE=1 tar -czf "$archive" -C "$dir/macos" '咻咻小火箭.app'
    restored="$work/咻咻小火箭.app"
    mkdir "$restored"
    tar -xzf "$archive" -C "$restored" --strip-components=1
    diff -qr "$app" "$restored"
    codesign --verify --strict --verbose=2 "$restored"
    test -x "$restored/Contents/Resources/runtime/hevc-alpha"
    check_update_info "$restored/Contents/MacOS/$exe" app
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
      dpkg-deb -x "$pkg" "$work/deb"
      check_update_info "$work/deb/usr/bin/whoosh-rocket" deb
    done
    for pkg in "$dir"/rpm/*.rpm;do
      test -s "$pkg"
      if command -v rpm >/dev/null;then rpm -qp --queryformat '%{NAME} %{VERSION} %{ARCH}\n' "$pkg";fi
      mkdir -p "$work/rpm"
      # Read the payload directly. The rpm2cpio pipeline can exit with status 1
      # on Ubuntu 22.04 even when the RPM header is readable.
      bsdtar -xf "$pkg" -C "$work/rpm" '*usr/bin/whoosh-rocket'
      check_update_info "$work/rpm/usr/bin/whoosh-rocket" rpm
    done
    for pkg in "$dir"/appimage/*.AppImage;do
      test -x "$pkg"
      "$pkg" --appimage-offset
      APPIMAGE_EXTRACT_AND_RUN=1 check_update_info "$pkg" appimage
    done
    ;;
  *) exit 1 ;;
esac
printf '安装包检查通过，输出目录为 %s\n' "$dir"
