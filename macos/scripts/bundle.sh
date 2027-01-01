#!/bin/bash
# Builds Glassine.app (Apple silicon and Intel) and a disk image in macos/build. Needs Xcode 26 or later.
set -euo pipefail
cd "$(dirname "$0")/.."
version=${VERSION:-0.6.0}
rm -rf build
app=build/Glassine.app
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources/fonts"

binaries=()
for arch in arm64 x86_64; do
  swift build -c release --triple "$arch-apple-macosx13.0"
  binaries+=("$(swift build -c release --triple "$arch-apple-macosx13.0" --show-bin-path)/Glassine")
done
lipo -create "${binaries[@]}" -output "$app/Contents/MacOS/Glassine"
strip -x "$app/Contents/MacOS/Glassine"

cp ../assets/fonts/*.ttf ../assets/fonts/OFL.txt "$app/Contents/Resources/fonts/"
mkdir build/icon.iconset
for size in 16 32 128 256 512; do
  sips -z $size $size ../assets/icon-mac.png --out "build/icon.iconset/icon_${size}x${size}.png" >/dev/null
  sips -z $((size * 2)) $((size * 2)) ../assets/icon-mac.png --out "build/icon.iconset/icon_${size}x${size}@2x.png" >/dev/null
done
iconutil -c icns build/icon.iconset -o "$app/Contents/Resources/icon.icns"

# A different identifier from the Electron app, so that both can be installed side by side.
cat > "$app/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleName</key><string>Glassine Native</string>
  <key>CFBundleDisplayName</key><string>Glassine Native</string>
  <key>CFBundleIdentifier</key><string>dev.glassine.terminal.native</string>
  <key>CFBundleExecutable</key><string>Glassine</string>
  <key>CFBundleIconFile</key><string>icon</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>$version</string>
  <key>CFBundleVersion</key><string>$version</string>
  <key>LSMinimumSystemVersion</key><string>13.0</string>
  <key>LSApplicationCategoryType</key><string>public.app-category.developer-tools</string>
  <key>NSHighResolutionCapable</key><true/>
</dict></plist>
PLIST

# No Developer ID: an ad hoc signature, which Apple silicon needs to run the app at all.
codesign --force --sign - "$app"
codesign --verify --strict --verbose=2 "$app"

mkdir build/dmg
cp -R "$app" "build/dmg/Glassine Native.app"
ln -s /Applications build/dmg/Applications
hdiutil create -volname "Glassine Native" -srcfolder build/dmg -ov -format UDZO "build/Glassine-Native-$version-mac-universal.dmg"
du -sh "$app" build/*.dmg
