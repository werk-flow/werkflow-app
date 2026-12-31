import Foundation
import Speech

/// What the app learns about German on this iPhone. The words are those of src/dictation/engine.ts.
enum ModelState: Equatable {
  case installed, missing, downloading, unsupported
  case unclear(String)

  var answer: [String: String] {
    switch self {
    case .installed: return ["model": "installed"]
    case .missing: return ["model": "missing"]
    case .downloading: return ["model": "downloading"]
    case .unsupported: return ["model": "unsupported"]
    case .unclear(let reason): return ["model": "unclear", "reason": reason]
    }
  }
}

func isGerman(_ locale: Locale) -> Bool {
  locale.identifier.replacingOccurrences(of: "_", with: "-").lowercased() == "de-de"
}

/// Before iOS 26 the phone only says that it is able to, never that German is there. A recognizer can
/// also fall back to the keyboard's language, so its own language counts.
func legacyState(_ locale: Locale, supportsOnDeviceRecognition: Bool) -> ModelState {
  isGerman(locale) && supportsOnDeviceRecognition ? .unclear("capabilityOnly") : .unsupported
}

/// `status` speaks for this app, `installed` for the whole phone. German that the system or another app
/// loaded is listed, but still needs this app's own installation request, which then ends at once
/// (https://developer.apple.com/documentation/speech/assetinventory, step 4).
@available(iOS 26, macOS 26, *)
func analyzerState(_ status: AssetInventory.Status, installed: [Locale]) -> ModelState {
  let listed = installed.contains(where: isGerman)
  switch status {
  case .installed: return listed ? .installed : .unclear("statusDisagrees")
  case .supported: return listed ? .unclear("notAssignedToApp") : .missing
  case .downloading: return listed ? .unclear("statusDisagrees") : .downloading
  case .unsupported: return listed ? .unclear("statusDisagrees") : .unsupported
  @unknown default: return .unclear("unknownStatus")
  }
}
