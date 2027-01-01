#!/bin/bash
# Compiles the Swift rules for both kinds of iPhone without building or signing an app, then runs them
# in an iPhone simulator, because they need UIKit. Needs only Xcode with a simulator.
# TextInsertionModule.swift needs Expo, so only a build of the app compiles it.
set -euo pipefail
cd "$(dirname "$0")/.."
out=$(mktemp -d)
booted=
trap '[ -z "$booted" ] || xcrun simctl shutdown "$booted"; rm -rf -- "${out:?}"' EXIT

for version in 16.4 26.0; do
  xcrun swiftc -swift-version 6 -warnings-as-errors -typecheck \
    -sdk "$(xcrun --sdk iphoneos --show-sdk-path)" -target "arm64-apple-ios$version" ios/FieldEdit.swift
  echo "Compiled for iOS $version with SDK $(xcrun --sdk iphoneos --show-sdk-version)"
done

# Separate files, as in the app: joined into one, an import of the first would count for all.
xcrun swiftc -swift-version 6 -warnings-as-errors -o "$out/rules" \
  -sdk "$(xcrun --sdk iphonesimulator --show-sdk-path)" -target "$(uname -m)-apple-ios16.4-simulator" \
  ios/FieldEdit.swift tests/FieldEditTest.swift

phones() { xcrun simctl list devices "$1" | sed -nE 's/^ +iPhone.*\(([0-9A-F-]{36})\).*/\1/p'; }
phone=$(phones booted | sed -n 1p)
if [ -z "$phone" ]; then
  phone=$(phones available | sed -n 1p)
  [ -n "$phone" ] || { echo "Xcode has no iPhone simulator" >&2; exit 1; }
  xcrun simctl boot "$phone"
  booted=$phone
  xcrun simctl bootstatus "$phone"
fi
xcrun simctl spawn "$phone" "$out/rules"
