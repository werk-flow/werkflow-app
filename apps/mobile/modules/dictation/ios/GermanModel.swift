import Foundation
import Speech

func isGerman(_ locale: Locale) -> Bool {
  locale.identifier.replacingOccurrences(of: "_", with: "-").lowercased() == "de-de"
}

func legacyDictationState(_ locale: Locale, supportsOnDeviceRecognition: Bool) -> String {
  // The recognizer can fall back to the keyboard's language. Even the right
  // recognizer can only establish capability on these iOS versions.
  guard isGerman(locale), supportsOnDeviceRecognition else { return "unsupported" }
  return "indeterminate"
}

@available(iOS 26.0, macOS 26.0, *)
func dictationState(_ status: AssetInventory.Status, _ installed: [Locale]) -> String {
  // The two reads can straddle a change to the installed model.
  guard installed.contains(where: isGerman) == (status == .installed) else {
    return "indeterminate"
  }
  switch status {
  case .installed: return "installed"
  case .downloading: return "pending"
  case .supported: return "missing"
  case .unsupported: return "unsupported"
  @unknown default: return "indeterminate"
  }
}
