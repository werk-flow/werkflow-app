#!/bin/bash
# Compiles the Swift rules for both kinds of iPhone without building or signing an app, then runs them
# on this Mac. Needs only Xcode. DictationModule.swift needs Expo, so only a build of the app compiles it.
set -euo pipefail
cd "$(dirname "$0")/.."
out=$(mktemp -d)
trap 'rm -rf -- "${out:?}"' EXIT
rules=(ios/GermanModel.swift ios/Dictation.swift ios/Microphone.swift ios/LegacyRecognizer.swift ios/AnalyzerRecognizer.swift)

for version in 16.4 26.0; do
  xcrun swiftc -swift-version 6 -warnings-as-errors -Wwarning DeprecatedDeclaration -typecheck \
    -sdk "$(xcrun --sdk iphoneos --show-sdk-path)" -target "arm64-apple-ios$version" \
    "${rules[@]}"
  echo "Compiled for iOS $version with SDK $(xcrun --sdk iphoneos --show-sdk-version)"
done

# Separate files, as in the app: joined into one, an import of the first would count for all.
xcrun swiftc -swift-version 6 -warnings-as-errors -o "$out/rules" "${rules[@]}" tests/DictationTest.swift
"$out/rules"
