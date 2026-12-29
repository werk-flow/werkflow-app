import Foundation
import Speech

// From the module root: out=$(mktemp -d) && swiftc ios/GermanModel.swift tests/GermanModelTest.swift -o "$out/check" && "$out/check"
@main
struct GermanModelTest {
  static func main() {
    let german = Locale(identifier: "DE_de")
    let other = ["de", "de-AT", "de-CH", "de-DE-x-test", "en-DE"].map { Locale(identifier: $0) }
    let requested = Locale(identifier: "de-DE")
    let fallback = Locale(identifier: "en-US")
    precondition(isGerman(german) && isGerman(requested))
    precondition(!other.contains(where: isGerman))
    precondition(
      legacyDictationState(requested, supportsOnDeviceRecognition: true) == "indeterminate",
      "Legacy German capability cannot prove installation"
    )
    precondition(
      legacyDictationState(requested, supportsOnDeviceRecognition: false) == "unsupported",
      "German without on-device recognition is unsupported"
    )
    precondition(
      legacyDictationState(fallback, supportsOnDeviceRecognition: true) == "unsupported",
      "A capable fallback recognizer does not support the requested German locale"
    )
    precondition(dictationState(.installed, other + [german]) == "installed")
    precondition(dictationState(.installed, other) == "indeterminate")
    precondition(dictationState(.supported, [german]) == "indeterminate")
    precondition(dictationState(.supported, other) == "missing")
    precondition(dictationState(.downloading, other) == "pending")
    precondition(dictationState(.unsupported, other) == "unsupported")
  }
}
