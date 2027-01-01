#!/bin/bash
# Builds Glassine.app (Apple silicon and Intel) and a disk image in build. Needs Xcode 26 or later.
set -euo pipefail
cd "$(dirname "$0")/.."
version=$(cat VERSION)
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

cp assets/fonts/*.ttf assets/fonts/OFL.txt "$app/Contents/Resources/fonts/"
cp assets/glassine.icns "$app/Contents/Resources/icon.icns"

# The same identifier as the Electron versions, so that this one replaces them.
cat > "$app/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleName</key><string>Glassine</string>
  <key>CFBundleDisplayName</key><string>Glassine</string>
  <key>CFBundleIdentifier</key><string>dev.glassine.terminal</string>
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
cp -R "$app" build/dmg/Glassine.app
ln -s /Applications build/dmg/Applications
hdiutil create -volname Glassine -srcfolder build/dmg -ov -format UDZO "build/Glassine-$version-mac-universal.dmg"
du -sh "$app" build/*.dmg
