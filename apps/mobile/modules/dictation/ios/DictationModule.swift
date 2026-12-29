import ExpoModulesCore
import Speech

public final class DictationModule: Module {
  public func definition() -> ModuleDefinition {
    Name("WerkFlowDictation")

    AsyncFunction("germanModel") { () async -> [String: Any] in
      let german = Locale(identifier: "de-DE")
      if #available(iOS 26.0, *) {
        guard let locale = await DictationTranscriber.supportedLocales.first(where: {
          $0.identifier(.bcp47) == german.identifier(.bcp47)
        }) else {
          return ["kind": "unsupported"]
        }
        let transcriber = DictationTranscriber(locale: locale, preset: .shortDictation)
        let status: String
        switch await AssetInventory.status(forModules: [transcriber]) {
        case .installed: status = "installed"
        case .downloading: status = "downloading"
        case .supported: status = "supported"
        case .unsupported: status = "unsupported"
        @unknown default: return ["kind": "indeterminate"]
        }
        return [
          "kind": "dictation",
          "locale": locale.identifier(.bcp47),
          "status": status,
          "installedLocales": await DictationTranscriber.installedLocales.map { $0.identifier(.bcp47) }
        ]
      }

      // init(locale:) can fall back to the keyboard's language. Report the actual locale.
      // This API exposes capability only, even when the recognizer is available.
      guard let recognizer = SFSpeechRecognizer(locale: german) else {
        return ["kind": "unsupported"]
      }
      return [
        "kind": "legacy",
        "locale": recognizer.locale.identifier(.bcp47),
        "supportsOnDeviceRecognition": recognizer.supportsOnDeviceRecognition
      ]
    }
  }
}
