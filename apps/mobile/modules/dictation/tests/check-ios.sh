#!/bin/bash
# Compiles the Swift part for both kinds of iPhone without building or signing an app, then runs its
# rules on this Mac. Needs Xcode and the installed node_modules (Expo ships its core compiled).
set -euo pipefail
cd "$(dirname "$0")/.."
out=$(mktemp -d)
trap 'rm -rf -- "${out:?}"' EXIT
tar xzf ../../../../node_modules/expo-modules-core/prebuilds/output/release/xcframeworks/ExpoModulesCore.tar.gz -C "$out"
rules=(ios/GermanModel.swift ios/Dictation.swift ios/Microphone.swift ios/LegacyRecognizer.swift ios/AnalyzerRecognizer.swift)

for version in 16.4 26.0; do
  xcrun swiftc -swift-version 6 -warnings-as-errors -Wwarning DeprecatedDeclaration -typecheck \
    -sdk "$(xcrun --sdk iphoneos --show-sdk-path)" -target "arm64-apple-ios$version" \
    -F "$out/ExpoModulesCore.xcframework/ios-arm64" "${rules[@]}" ios/DictationModule.swift
  echo "Compiled for iOS $version with SDK $(xcrun --sdk iphoneos --show-sdk-version)"
done

cat "${rules[@]}" tests/DictationTest.swift |
  xcrun swift -swift-version 6 -warnings-as-errors -Xfrontend -parse-as-library -
