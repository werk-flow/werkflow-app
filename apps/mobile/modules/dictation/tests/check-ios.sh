#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."

# Only read SDKs. Interpret the host tests without building or signing an app.
for sdk in iphoneos iphonesimulator; do
  target=arm64-apple-ios16.4
  if [[ $sdk == iphonesimulator ]]; then target+=-simulator; fi
  xcrun swiftc -swift-version 6 -warnings-as-errors -typecheck \
    -sdk "$(xcrun --sdk "$sdk" --show-sdk-path)" -target "$target" \
    ios/GermanModel.swift tests/DictationEngineTest.swift
  echo "Typechecked $target with $sdk $(xcrun --sdk "$sdk" --show-sdk-version)"
done

for test in GermanModelTest DictationEngineTest; do
  cat ios/GermanModel.swift "tests/$test.swift" |
    xcrun swift -swift-version 6 -warnings-as-errors -Xfrontend -parse-as-library -
  echo "$test passed on macOS"
done
